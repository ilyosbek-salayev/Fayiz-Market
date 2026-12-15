// Fayz Map Engine V1 — self-hosted map delivery from the existing R2 bucket (binding IMAGES), keys under `maps/v1/`
// only (docs/v2/FAYZ_MAP_ARCHITECTURE.md). Nothing else in the bucket is reachable through these routes.
//
//   GET /maps/v1/manifest.json                                  regions, versions, sizes, checksums (5 min cache)
//   GET /maps/v1/tiles/:region/:version/:z/:x/:y.mvt           one vector tile, gzip as stored, immutable
//   GET|HEAD /maps/v1/<file>                                   styles, fonts, sprite, search index, the .pmtiles
//                                                               archive itself (Range → 206 + Content-Range) for
//                                                               offline downloads that resume after an interruption
// While the `map_engine` flag is off every route answers 404 FEATURE_DISABLED (the flag is read at most once a minute
// per isolate — map panning never touches D1). Tiles never come from D1.
import type { Hono } from 'hono';
import { Archive } from '@fayz/shared/src/pmtiles';
import { fail, settingsMap, type Env, type Bindings } from './lib';
import { isFeatureEnabled } from './features';

const PREFIX = 'maps/v1/';
const SAFE_SEGMENT = /^[a-z0-9][a-z0-9-]{0,40}$/;
const FILE = /^maps\/v1\/(?:[A-Za-z0-9][A-Za-z0-9 ._@-]{0,80}\/){0,4}[A-Za-z0-9][A-Za-z0-9 ._@-]{0,80}$/;
const TYPES: Record<string, string> = { json: 'application/json; charset=utf-8', pbf: 'application/x-protobuf', png: 'image/png', pmtiles: 'application/vnd.pmtiles', gz: 'application/gzip', txt: 'text/plain; charset=utf-8' };
const IMMUTABLE = 'public, max-age=31536000, immutable';
/** Versioned folders (…/2026-12-13/…) never change; fonts and sprite are re-checked weekly; the rest every 5 min. */
const cacheFor = (key: string) => /\/\d{4}-\d{2}-\d{2}[a-z0-9-]*\//.test(key) ? IMMUTABLE : /\/(fonts|sprite)\//.test(key) ? 'public, max-age=604800' : 'public, max-age=300';

let flag: { at: number; on: boolean } | null = null;
async function mapsEnabled(env: Bindings) {
  // On: re-read once a minute; off: every 10 s, so switching the map on takes effect quickly.
  if (!flag || Date.now() - flag.at > (flag.on ? 60_000 : 10_000)) flag = { at: Date.now(), on: isFeatureEnabled(await settingsMap(env.DB), 'map_engine', env) };
  return flag.on;
}
export const resetMapFlagCache = () => { flag = null; };

/** One open archive per R2 object version (etag): header + directories are read once per isolate. */
const archives = new Map<string, Promise<Archive>>();
async function archive(env: Bindings, key: string) {
  const head = await env.IMAGES.head(key);
  if (!head) return null;
  const id = `${key}@${head.etag}`;
  let hit = archives.get(id);
  if (!hit) {
    hit = Archive.open(async (offset, length) => {
      const part = await env.IMAGES.get(key, { range: { offset, length }, onlyIf: { etagMatches: head.etag } });
      if (!part || !('body' in part)) throw new Error('map archive changed while reading');
      return part.arrayBuffer();
    });
    hit.catch(() => archives.delete(id));
    if (archives.size > 8) archives.clear();
    archives.set(id, hit);
  }
  return { archive: await hit, etag: head.etag };
}

export function registerMaps(app: Hono<Env>) {
  app.use('/maps/*', async (c, next) => {
    if (!(await mapsEnabled(c.env))) fail(404, 'FEATURE_DISABLED', 'Mustaqil xarita hozircha yoqilmagan');
    await next();
  });

  app.get('/maps/v1/tiles/:region/:version/:z/:x/:y', async c => {
    const { region, version } = c.req.param();
    const z = Number(c.req.param('z')), x = Number(c.req.param('x')), y = Number(c.req.param('y').replace(/\.mvt$/, ''));
    if (!SAFE_SEGMENT.test(region) || !SAFE_SEGMENT.test(version) || ![z, x, y].every(Number.isInteger) || z < 0 || z > 22 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) fail(400, 'INVALID_TILE', 'Plitka manzili notoʻgʻri');
    const opened = await archive(c.env, `${PREFIX}${region}/${version}/${region}.pmtiles`);
    if (!opened) fail(404, 'NOT_FOUND', 'Bunday xarita paketi yoʻq');
    const tag = `"${opened!.etag}-${z}-${x}-${y}"`;
    if (c.req.header('If-None-Match') === tag) return c.body(null, 304, { ETag: tag, 'Cache-Control': IMMUTABLE });
    const data = await opened!.archive.tile(z, x, y);
    // An empty tile (outside the region, sea, desert) is a normal answer, cached like any other tile.
    if (!data) return c.body(null, 204, { 'Cache-Control': IMMUTABLE, ETag: tag });
    const gzip = opened!.archive.header.tileCompression === 2;
    return new Response(data, { status: 200, encodeBody: gzip ? 'manual' : 'automatic', headers: { 'Content-Type': 'application/vnd.mapbox-vector-tile', ...(gzip ? { 'Content-Encoding': 'gzip' } : {}), 'Cache-Control': IMMUTABLE, ETag: tag, 'Access-Control-Expose-Headers': 'ETag', ...corsOf(c) } } as ResponseInit);
  });

  const serveFile = async (c: any, headOnly: boolean) => {
    let key = ''; try { key = decodeURIComponent(new URL(c.req.url).pathname.slice(1)); } catch { fail(404, 'NOT_FOUND', 'Topilmadi'); }
    if (!FILE.test(key) || key.includes('..') || key.startsWith(`${PREFIX}tiles/`)) fail(404, 'NOT_FOUND', 'Topilmadi');
    const headers: Record<string, string> = { 'Accept-Ranges': 'bytes', 'Cache-Control': cacheFor(key), 'Access-Control-Expose-Headers': 'ETag, Content-Range, Content-Length, Accept-Ranges', ...corsOf(c) };
    const ext = key.split('.').pop() || '';
    headers['Content-Type'] = TYPES[ext] || 'application/octet-stream';
    if (headOnly) {
      const head = await c.env.IMAGES.head(key);
      if (!head) fail(404, 'NOT_FOUND', 'Topilmadi');
      return c.body(null, 200, { ...headers, ETag: head.httpEtag, 'Content-Length': String(head.size) });
    }
    const range = c.req.header('Range');
    if (range) {
      // Parsed here (one range, bytes unit) so an unsatisfiable range is a clean 416, not a storage error.
      const head = await c.env.IMAGES.head(key);
      if (!head) fail(404, 'NOT_FOUND', 'Topilmadi');
      const size = head.size, m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      let offset = -1, end = -1;
      if (m && m[1] !== '') { offset = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
      else if (m && m[2] !== '') { const n = Math.min(Number(m[2]), size); offset = size - n; end = size - 1; }
      if (!m || offset < 0 || offset >= size || end < offset) return c.body(null, 416, { ...headers, ETag: head.httpEtag, 'Content-Range': `bytes */${size}` });
      const part = await c.env.IMAGES.get(key, { range: { offset, length: end - offset + 1 } });
      if (!part) fail(404, 'NOT_FOUND', 'Topilmadi');
      return new Response(part.body, { status: 206, headers: { ...headers, ETag: head.httpEtag, 'Content-Range': `bytes ${offset}-${end}/${size}`, 'Content-Length': String(end - offset + 1) } });
    }
    const obj = await c.env.IMAGES.get(key, { onlyIf: c.req.raw.headers });
    if (!obj) fail(404, 'NOT_FOUND', 'Topilmadi');
    headers.ETag = obj.httpEtag;
    if (!('body' in obj)) return c.body(null, 304, headers);
    return new Response(obj.body, { status: 200, headers: { ...headers, 'Content-Length': String(obj.size) } });
  };
  app.get('/maps/v1/*', c => serveFile(c, false));
  app.on('HEAD', '/maps/v1/*', c => serveFile(c, true));
}

/** Raw Responses bypass Hono's header merge, so the CORS headers of index.ts are repeated for the app origin. */
function corsOf(c: any): Record<string, string> {
  const origin = c.req.header('Origin');
  return origin && origin === c.env.APP_ORIGIN ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
}

/** Map settings for the apps (`/storefront.maps`): which engine to use and where its files are. Data only. */
export function mapsView(env: Bindings, s: Record<string, string>) {
  const engine = isFeatureEnabled(s, 'map_engine', env);
  const radius = Number(s.delivery_area_km);
  return {
    engine: engine ? 'fayz' : 'legacy',
    base: engine ? '/maps/v1' : null,
    offline: engine && isFeatureEnabled(s, 'map_offline', env),
    search: engine && isFeatureEnabled(s, 'map_search', env),
    // Service area (straight-line radius around the store, owner setting; 0/empty = no limit). Not a road distance.
    deliveryAreaKm: Number.isFinite(radius) && radius > 0 ? radius : null,
    // V2.0 Phase 06 (additive): on-device navigation switches. Every value is false while its flag (or a dependency) is off.
    navigation: { enabled: isFeatureEnabled(s, 'navigation', env), offline: isFeatureEnabled(s, 'navigation_offline', env), matching: isFeatureEnabled(s, 'navigation_matching', env),
      eta: isFeatureEnabled(s, 'navigation_eta', env), closures: isFeatureEnabled(s, 'road_closures', env), routeSync: isFeatureEnabled(s, 'route_sync', env) },
    // V2.0 Phase 07 (additive): live delivery switches (all false while off or while a dependency is off).
    live: { enabled: isFeatureEnabled(s, 'live_delivery', env), background: isFeatureEnabled(s, 'background_location', env), dispatcher: isFeatureEnabled(s, 'courier_management', env),
      multiStop: isFeatureEnabled(s, 'multi_stop_delivery', env), entrance: isFeatureEnabled(s, 'entrance_intelligence', env), overlayCache: isFeatureEnabled(s, 'offline_overlay_cache', env), calibration: isFeatureEnabled(s, 'eta_calibration', env), notifications: isFeatureEnabled(s, 'delivery_notifications', env) },
  };
}
