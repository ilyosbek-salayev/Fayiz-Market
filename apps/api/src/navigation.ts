// Fayz Navigation Engine V1 — server side (docs/v2/FAYZ_NAVIGATION_ARCHITECTURE.md).
// Routing itself runs on the device (graph from /maps/v1, Web Worker). The Worker only stores small, validated JSON in
// the existing R2 bucket under the PRIVATE prefix `nav/` (never served by /maps or /images):
//   nav/overlay.json          approved closures (couriers read it through /courier/nav/overlay)
//   nav/reports.json          courier road reports waiting for staff review
//   nav/routes/<orderId>.json the courier's current route summary for one active delivery (deleted when it ends)
// Nothing here touches D1 except settings/audit rows; no GPS trail is stored (route sync keeps only the latest route).
import { z } from 'zod';
import type { App, Bindings } from './lib';
import { audit, fail, idFrom, limitOr429, parse, putSettings, settingsMap, staffOnly } from './lib';
import { isFeatureEnabled, requireFeature, type FeatureKey } from './features';
import { getDelivery } from './delivery';
import { ACTIVE, TRACKABLE } from './lifecycle';
import { liveFlag, liveHub } from './live';
import { validateRouteSync, ROUTE_SYNC_VERSION, type RouteSync } from '@fayz/shared/src/nav/routesync';
import { addTrip, factorFor, validTrip, type Calibration, type TripSummary } from '@fayz/shared/src/nav/calibration';
import { emptyOverlay, validateClosure, closureActive, CLOSURE_KINDS, OVERLAY_LIMITS, type Overlay, type Closure } from '@fayz/shared/src/nav/overlay';

const PROFILES = ['car', 'moto', 'bike', 'foot'] as const;
export const NAV_KEYS = { overlay: 'nav/overlay.json', reports: 'nav/reports.json', calibration: 'nav/calibration.json', route: (id: number) => `nav/routes/${id}.json` };
/** A synced route older than this is shown to the customer as "not updated", never as live. */
export const ROUTE_STALE_SECONDS = 180;
const REPORT_KINDS = ['closed', 'construction', 'flood', 'accident', 'wrong_oneway', 'no_entry', 'other'] as const;
type Report = { id: string; courierId: number; lat: number; lng: number; kind: typeof REPORT_KINDS[number]; note: string; status: 'pending' | 'approved' | 'rejected'; createdAt: string; reviewedAt: string | null; reviewedBy: number | null; closureId: string | null };
type StoredRoute = RouteSync & { orderId: number; courierId: number; receivedAt: string };
type ManifestRegion = { id: string; version: string; bounds: number[]; graph?: { path: string; bytes: number; sha256: string; version: string; format: string } };

// ---------- small helpers ----------
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
let manifestCache: { at: number; regions: ManifestRegion[] } | null = null;
export async function navRegions(env: Bindings): Promise<ManifestRegion[]> {
  if (manifestCache && Date.now() - manifestCache.at < 300_000) return manifestCache.regions;
  const obj = await env.IMAGES.get('maps/v1/manifest.json');
  const regions = obj ? ((await obj.json()) as { regions?: ManifestRegion[] }).regions || [] : [];
  manifestCache = { at: Date.now(), regions };
  return regions;
}
export const resetNavCaches = () => { manifestCache = null; flagCache.clear(); };
const regionAt = (regions: ManifestRegion[], p: { lat: number; lng: number }) => regions.find(r => p.lng >= r.bounds[0] && p.lng <= r.bounds[2] && p.lat >= r.bounds[1] && p.lat <= r.bounds[3]) || null;

/** Per-isolate flag cache (customer tracking is polled; settings are read at most every 30 s per isolate). */
const flagCache = new Map<FeatureKey, { at: number; on: boolean }>();
async function flagOn(env: Bindings, key: FeatureKey) {
  const hit = flagCache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.on;
  const on = isFeatureEnabled(await settingsMap(env.DB), key, env);
  flagCache.set(key, { at: Date.now(), on });
  return on;
}

async function readJson<T>(env: Bindings, key: string, fallback: () => T): Promise<{ data: T; etag: string | null }> {
  const obj = await env.IMAGES.get(key);
  return obj ? { data: await obj.json() as T, etag: obj.etag } : { data: fallback(), etag: null };
}
/** Read-modify-write with an R2 conditional put, so two staff members never overwrite each other's change. */
async function updateJson<T>(env: Bindings, key: string, fallback: () => T, change: (d: T) => T | void): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, etag } = await readJson(env, key, fallback);
    const next = (change(data) ?? data) as T;
    const body = JSON.stringify(next);
    const res = etag ? await env.IMAGES.put(key, body, { onlyIf: { etagMatches: etag }, httpMetadata: { contentType: 'application/json' } })
      : (await env.IMAGES.head(key)) ? null : await env.IMAGES.put(key, body, { httpMetadata: { contentType: 'application/json' } });
    if (res) return next;
  }
  fail(409, 'CONFLICT', 'Maʼlumot bir vaqtda oʻzgartirildi — qayta urinib koʻring');
  throw new Error('unreachable');
}

const transportOf = (s: Record<string, string>, courierId: number) => { const v = s[`courier_transport_${courierId}`]; return (PROFILES as readonly string[]).includes(v) ? v as typeof PROFILES[number] : 'moto'; };

/** Resume sync after a restart. A different courier's version must not follow a reassignment. */
export async function courierRouteVersion(env: Bindings, orderId: number, courierId: number) {
  if (!(await flagOn(env, 'route_sync'))) return 0;
  const { data } = await readJson<StoredRoute | null>(env, NAV_KEYS.route(orderId), () => null);
  return data?.orderId === orderId && data.courierId === courierId ? data.version : 0;
}

/** Customer-facing route summary (no courier identity, no raw positions). Null when off, absent, finished or stale-ended. */
export async function customerRouteView(env: Bindings, orderId: number, deliveryStatus: string | undefined) {
  if (!deliveryStatus || !TRACKABLE.includes(deliveryStatus as never) || !(await flagOn(env, 'route_sync'))) return null;
  const obj = await env.IMAGES.get(NAV_KEYS.route(orderId));
  if (!obj) return null;
  const r = await obj.json() as StoredRoute;
  if (r.orderId !== orderId || r.leg !== 'to_customer') return null;
  const age = Math.max(0, Math.round((Date.now() - Date.parse(r.receivedAt)) / 1000));
  return { v: r.v, version: r.version, status: r.status, polyline: r.polyline, distanceM: r.distanceM, durationS: r.durationS, etaAt: r.etaAt, etaLowS: r.etaLowS, etaHighS: r.etaHighS,
    confidence: r.confidence, profile: r.profile, graphVersion: r.graphVersion, updatedAt: r.receivedAt, ageSeconds: age, stale: age > ROUTE_STALE_SECONDS };
}
/** Called when a delivery ends (handover, decline, confirmation, cancellation): the route is not kept. */
export const deleteRoute = (env: Bindings, orderId: number) => env.IMAGES.delete(NAV_KEYS.route(orderId)).catch(() => undefined);

/** Registered by delivery.ts BEFORE the generic `/courier/deliveries/:id/:action` route, which would otherwise match. */
export function registerRouteSync(app: App) {
  app.post('/courier/deliveries/:id/route-sync', requireFeature('route_sync'), async c => {
    const me = c.get('admin'), id = idFrom(c.req.param('id'));
    const delivery = await getDelivery(c.env.DB, id);
    if (!delivery || delivery.courier_id !== me.id || !ACTIVE.includes(delivery.status)) fail(404, 'NOT_FOUND', 'Faol yetkazish topilmadi');
    await limitOr429(c.env.DB, `routesync:${me.id}`, 60, 600, 'Marshrut juda tez-tez yuborilmoqda');
    const body = await c.req.json().catch(() => null);
    const order = (await c.env.DB.prepare('SELECT delivery_lat,delivery_lng,status FROM orders WHERE id=?').bind(id).first<{ delivery_lat: number | null; delivery_lng: number | null; status: string }>())!;
    if (order.status === 'cancelled') fail(409, 'CANCELLED_ORDER', 'Buyurtma bekor qilingan');
    const s = await settingsMap(c.env.DB);
    const leg = (body as { leg?: string } | null)?.leg;
    const end = leg === 'to_store' ? (s.store_lat && s.store_lng ? { lat: Number(s.store_lat), lng: Number(s.store_lng) } : null) : order.delivery_lat != null ? { lat: order.delivery_lat, lng: order.delivery_lng! } : null;
    const regions = await navRegions(c.env), region = end ? regionAt(regions, end) : regions[0];
    if (!region?.graph) fail(503, 'GRAPH_UNAVAILABLE', 'Yoʻl grafi eʼlon qilinmagan');
    const prev = await c.env.IMAGES.get(NAV_KEYS.route(id)).then(o => o ? o.json() as Promise<StoredRoute> : null);
    const v = validateRouteSync(body, { now: Date.now(), bounds: region!.bounds, graphVersion: region!.graph!.version, previousVersion: prev && prev.courierId === me.id ? prev.version : 0, endPoint: end });
    if (!v.ok) fail(v.code === 'ROUTE_VERSION_OUTDATED' ? 409 : 400, v.code, v.message);
    const value = (v as { value: RouteSync }).value;
    const stored: StoredRoute = { ...value, orderId: id, courierId: me.id, receivedAt: new Date().toISOString() };
    await c.env.IMAGES.put(NAV_KEYS.route(id), JSON.stringify(stored), { httpMetadata: { contentType: 'application/json' } });
    // Phase 07: the same validated route version goes to the live session (geometry only on a new route).
    if (value.status === 'ROUTE_READY' && value.polyline && (await liveFlag(c.env))) {
      await liveHub(c.env, id)?.liveRoute({ version: value.version, polyline: value.polyline, distanceM: value.distanceM, durationS: value.durationS, graphVersion: value.graphVersion, profile: value.profile }).catch(() => undefined);
    }
    return c.json({ ok: true, version: stored.version });
  });

}

export function registerNavigation(app: App) {
  // ---------- ETA calibration (Phase 07, flag eta_calibration): aggregated summaries only ----------
  app.post('/courier/nav/trip-summary', requireFeature('eta_calibration'), async c => {
    const me = c.get('admin');
    const t = await parse(c, z.object({ profile: z.enum(PROFILES), roadClass: z.string().regex(/^[a-z_]{2,20}$/), period: z.enum(['night', 'morning', 'day', 'evening']), expectedS: z.number(), actualS: z.number(), stationaryS: z.number(), distanceM: z.number(), graphVersion: z.string().max(40) }).strict());
    await limitOr429(c.env.DB, `tripsum:${me.id}`, 30, 3600, 'Juda koʻp');
    const regions = await navRegions(c.env), gv = regions[0]?.graph?.version || '';
    if (!validTrip(t, gv)) return c.json({ ok: true, counted: false }); // filtered out, nothing stored
    await updateJson<Calibration>(c.env, NAV_KEYS.calibration, () => ({ version: 1, graphVersion: gv, buckets: {}, updatedAt: new Date().toISOString() }), cal => addTrip(cal, t));
    return c.json({ ok: true, counted: true });
  });
  app.get('/courier/nav/calibration', requireFeature('eta_calibration'), async c => {
    const { data } = await readJson<Calibration | null>(c.env, NAV_KEYS.calibration, () => null);
    // Factors only (no raw sums): couriers apply them as EtaTracker's historicalFactor when reliable.
    const factors = data ? Object.fromEntries(Object.keys(data.buckets).map(k => { const [profile, roadClass, period] = k.split('|') as [TripSummary['profile'], string, TripSummary['period']]; return [k, factorFor(data, { profile, roadClass, period })]; })) : {};
    return c.json({ graphVersion: data?.graphVersion ?? null, factors });
  });

  // ---------- Courier ----------
  app.get('/courier/nav/config', requireFeature('navigation'), async c => {
    const me = c.get('admin'), s = await settingsMap(c.env.DB);
    const regions = await navRegions(c.env);
    const flag = (k: FeatureKey) => isFeatureEnabled(s, k, c.env);
    return c.json({ profile: transportOf(s, me.id), regions: regions.map(r => ({ id: r.id, version: r.version, graph: r.graph ?? null })),
      features: { offline: flag('navigation_offline'), matching: flag('navigation_matching'), eta: flag('navigation_eta'), closures: flag('road_closures'), routeSync: flag('route_sync') },
      routeSyncVersion: ROUTE_SYNC_VERSION });
  });
  app.get('/courier/nav/overlay', requireFeature('road_closures'), async c => {
    const { data } = await readJson<Overlay>(c.env, NAV_KEYS.overlay, emptyOverlay);
    const now = Date.now();
    // Couriers get active and upcoming closures only, without staff notes about who created them.
    return c.json({ ...data, closures: data.closures.filter(x => !x.until || Date.parse(x.until) > now) });
  });
  app.post('/courier/nav/reports', requireFeature('road_closures'), async c => {
    const me = c.get('admin');
    const input = await parse(c, z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), kind: z.enum(REPORT_KINDS), note: z.string().trim().max(200).default('') }).strict());
    await limitOr429(c.env.DB, `navreport:${me.id}`, 10, 3600, 'Xabarlar limiti tugadi — keyinroq yuboring');
    const regions = await navRegions(c.env);
    if (!regionAt(regions, input)) fail(400, 'OUTSIDE_COVERAGE', 'Nuqta xarita hududidan tashqarida');
    const report: Report = { id: newId(), courierId: me.id, lat: Math.round(input.lat * 1e6) / 1e6, lng: Math.round(input.lng * 1e6) / 1e6, kind: input.kind, note: input.note, status: 'pending', createdAt: new Date().toISOString(), reviewedAt: null, reviewedBy: null, closureId: null };
    await updateJson<{ reports: Report[] }>(c.env, NAV_KEYS.reports, () => ({ reports: [] }), d => {
      // Keep every pending report; trim reviewed ones beyond 200.
      const reviewed = d.reports.filter(r => r.status !== 'pending').slice(-200);
      const pending = d.reports.filter(r => r.status === 'pending');
      if (pending.length >= 300) fail(429, 'TOO_MANY_REPORTS', 'Koʻrib chiqilmagan xabarlar juda koʻp');
      return { reports: [...reviewed, ...pending, report] };
    });
    return c.json({ ok: true, id: report.id, status: 'pending' }, 201);
  });
  // ---------- Staff ----------
  app.get('/admin/nav/status', async c => {
    staffOnly(c);
    const s = await settingsMap(c.env.DB);
    const [regions, overlay, reports, routes] = await Promise.all([
      navRegions(c.env), readJson<Overlay>(c.env, NAV_KEYS.overlay, emptyOverlay), readJson<{ reports: Report[] }>(c.env, NAV_KEYS.reports, () => ({ reports: [] })),
      c.env.IMAGES.list({ prefix: 'nav/routes/', limit: 100 }),
    ]);
    const now = Date.now();
    const flags = Object.fromEntries((['map_engine', 'map_offline', 'navigation', 'navigation_offline', 'navigation_matching', 'navigation_eta', 'road_closures', 'route_sync'] as FeatureKey[]).map(k => [k, isFeatureEnabled(s, k, c.env)]));
    return c.json({
      flags,
      regions: regions.map(r => ({ id: r.id, version: r.version, bounds: r.bounds, graph: r.graph ?? null, ready: !!r.graph })),
      overlay: { version: overlay.data.version, updatedAt: overlay.data.updatedAt, active: overlay.data.closures.filter(x => closureActive(x, now)).length, total: overlay.data.closures.length },
      reports: { pending: reports.data.reports.filter(r => r.status === 'pending').length },
      activeRoutes: routes.objects.length,
      profiles: PROFILES,
    });
  });
  app.get('/admin/nav/couriers', async c => {
    staffOnly(c);
    const s = await settingsMap(c.env.DB);
    const rows = (await c.env.DB.prepare("SELECT id,name,active FROM admins WHERE role='courier' ORDER BY name").all<{ id: number; name: string; active: number }>()).results;
    return c.json({ couriers: rows.map(r => ({ id: r.id, name: r.name, active: !!r.active, profile: transportOf(s, r.id) })) });
  });
  app.put('/admin/nav/couriers/:id/transport', async c => {
    staffOnly(c);
    const id = idFrom(c.req.param('id'));
    const { profile } = await parse(c, z.object({ profile: z.enum(PROFILES) }).strict());
    const courier = await c.env.DB.prepare("SELECT id FROM admins WHERE id=? AND role='courier'").bind(id).first();
    if (!courier) fail(404, 'NOT_FOUND', 'Kuryer topilmadi');
    await c.env.DB.batch(putSettings(c.env.DB, [[`courier_transport_${id}`, profile]]));
    await audit(c.env.DB, c.get('admin').id, 'nav.transport', `courier:${id}`, { profile });
    return c.json({ id, profile });
  });
  app.get('/admin/nav/closures', async c => {
    staffOnly(c);
    return c.json((await readJson<Overlay>(c.env, NAV_KEYS.overlay, emptyOverlay)).data);
  });
  app.post('/admin/nav/closures', requireFeature('road_closures'), async c => {
    staffOnly(c);
    const body = await c.req.json().catch(() => null) as Partial<Closure> | null;
    const closure = await addClosure(c.env, body || {}, 'admin');
    await audit(c.env.DB, c.get('admin').id, 'nav.closure.create', `closure:${closure.id}`, { kind: closure.kind, points: closure.points.length, until: closure.until });
    return c.json(closure, 201);
  });
  app.delete('/admin/nav/closures/:cid', async c => {
    staffOnly(c);
    const cid = c.req.param('cid');
    let found = false;
    await updateJson<Overlay>(c.env, NAV_KEYS.overlay, emptyOverlay, o => { const before = o.closures.length; o.closures = o.closures.filter(x => x.id !== cid); found = o.closures.length < before; if (found) { o.version++; o.updatedAt = new Date().toISOString(); } });
    if (!found) fail(404, 'NOT_FOUND', 'Yopiq yoʻl topilmadi');
    await audit(c.env.DB, c.get('admin').id, 'nav.closure.delete', `closure:${cid}`);
    return c.json({ ok: true });
  });
  app.get('/admin/nav/reports', async c => {
    staffOnly(c);
    const { data } = await readJson<{ reports: Report[] }>(c.env, NAV_KEYS.reports, () => ({ reports: [] }));
    const names = new Map((await c.env.DB.prepare("SELECT id,name FROM admins WHERE role='courier'").all<{ id: number; name: string }>()).results.map(r => [r.id, r.name]));
    return c.json({ reports: [...data.reports].reverse().slice(0, 200).map(r => ({ ...r, courierName: names.get(r.courierId) || 'Kuryer' })) });
  });
  app.post('/admin/nav/reports/:rid/:action', requireFeature('road_closures'), async c => {
    staffOnly(c);
    const rid = c.req.param('rid'), action = c.req.param('action');
    if (action !== 'approve' && action !== 'reject') fail(404, 'NOT_FOUND', 'Amal topilmadi');
    const input = await parse(c, z.object({ radiusM: z.number().optional(), profiles: z.array(z.enum(PROFILES)).optional(), until: z.string().nullable().optional(), kind: z.enum(CLOSURE_KINDS).optional() }).strict().default({}));
    const me = c.get('admin');
    let report: Report | undefined;
    const { data } = await readJson<{ reports: Report[] }>(c.env, NAV_KEYS.reports, () => ({ reports: [] }));
    report = data.reports.find(r => r.id === rid);
    if (!report) fail(404, 'NOT_FOUND', 'Xabar topilmadi');
    if (report!.status !== 'pending') fail(409, 'ALREADY_REVIEWED', 'Xabar allaqachon koʻrib chiqilgan');
    let closureId: string | null = null;
    if (action === 'approve') {
      const kind = input.kind ?? (CLOSURE_KINDS.includes(report!.kind as never) ? report!.kind as Closure['kind'] : 'closed');
      closureId = (await addClosure(c.env, { kind, points: [[report!.lat, report!.lng]], radiusM: input.radiusM, profiles: input.profiles, until: input.until ?? null, note: report!.note }, 'report')).id;
    }
    await updateJson<{ reports: Report[] }>(c.env, NAV_KEYS.reports, () => ({ reports: [] }), d => {
      const r = d.reports.find(x => x.id === rid);
      if (r && r.status === 'pending') Object.assign(r, { status: action === 'approve' ? 'approved' : 'rejected', reviewedAt: new Date().toISOString(), reviewedBy: me.id, closureId });
    });
    await audit(c.env.DB, me.id, `nav.report.${action}`, `report:${rid}`, { closureId });
    return c.json({ ok: true, status: action === 'approve' ? 'approved' : 'rejected', closureId });
  });
}

async function addClosure(env: Bindings, body: Partial<Closure>, source: Closure['source']): Promise<Closure> {
  const regions = await navRegions(env), first = body.points?.[0];
  const region = Array.isArray(first) ? regionAt(regions, { lat: first[0], lng: first[1] }) : null;
  if (!region) fail(400, 'OUTSIDE_COVERAGE', 'Nuqta xarita hududidan tashqarida');
  const v = validateClosure(body, region!.bounds);
  if (!v.ok) fail(400, 'INVALID_CLOSURE', `Yopiq yoʻl maʼlumoti notoʻgʻri: ${(v as { message: string }).message}`);
  const closure: Closure = { id: newId(), ...(v as { value: Omit<Closure, 'id' | 'createdAt' | 'source'> }).value, createdAt: new Date().toISOString(), source };
  await updateJson<Overlay>(env, NAV_KEYS.overlay, emptyOverlay, o => {
    const now = Date.now();
    o.closures = o.closures.filter(x => !x.until || Date.parse(x.until) > now - 7 * 86400_000); // expired > 7 days: dropped
    if (o.closures.length >= OVERLAY_LIMITS.maxClosures) fail(409, 'TOO_MANY_CLOSURES', 'Yopiq yoʻllar soni chegarada');
    o.closures.push(closure); o.version++; o.updatedAt = new Date().toISOString();
  });
  return closure;
}
