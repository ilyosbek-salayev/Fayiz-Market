// Fayz Market V2.0 Phase 05 — Fayz Map Engine V1 server side against an ISOLATED local Worker (fresh D1 + local R2):
// feature flag gating, manifest, tiles (gzip, ETag/304, 204 outside data, validation), files with Range/206/416,
// HEAD, checksums, no access outside maps/v1/, storefront.maps, delivery-area rule, backward compatibility.
// Needs the assembled map set: node scripts/maps/publish.mjs --dry-run (it is uploaded to the local R2 here).
//   node scripts/v1/phase05-verify.mjs
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PUBLISH = path.join(process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild'), 'publish/maps/v1');
if (!existsSync(path.join(PUBLISH, 'manifest.json'))) { console.log('SKIP — run node scripts/maps/publish.mjs --dry-run first'); process.exit(2); }
const PORT = Number(process.env.QA_PORT || 8871), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p05-')), db = path.join(dir, 'db');
const manifest = JSON.parse(readFileSync(path.join(PUBLISH, 'manifest.json'), 'utf8'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: ['ignore', 'ignore', process.env.QA_DEBUG ? 'inherit' : 'ignore'], detached: true });
let up = false; const started = Date.now();
for (let i = 0; i < 600; i++) { try { if ((await fetch(API + '/health')).ok) { up = true; break; } } catch { /* starting */ } await pause(500); }
console.log(`worker ${up ? 'up' : 'NOT up'} after ${Math.round((Date.now() - started) / 1000)} s`);
// Upload the map set into the local R2 of the running Worker (same persist dir; local-worker.sh needs a fresh dir).
for (const f of [...manifest.regions[0].offline.files.map(x => x.path), 'manifest.json', 'styles/light.json', 'styles/dark.json', 'LICENSE.txt', 'fonts/OFL.txt']) {
  execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `fayz-market-images/maps/v1/${f}`, '--file', path.join(PUBLISH, f), '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
}
execFileSync('npx', ['wrangler', 'r2', 'object', 'put', 'fayz-market-images/0123456789abcdef0123456789abcdef.png', '--file', path.join(PUBLISH, 'sprite/sprite.png'), '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
const call = async (p, { method = 'GET', body, auth, headers = {} } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return r;
};
const json = async (p, o) => { const r = await call(p, o); return { status: r.status, data: await r.json().catch(() => null), headers: r.headers }; };
const login = async (email, password) => 'Bearer ' + (await json('/admin/login', { method: 'POST', body: { email, password } })).data?.token;
const sha = b => createHash('sha256').update(Buffer.from(b)).digest('hex');
let exitCode = 0;
try {
  const OWNER = { email: 'p05-owner@example.invalid', password: 'Phase05Owner-2026-check' }, MANAGER = { email: 'p05-manager@example.invalid', password: 'Phase05Manager-2026-check' }, COURIER = { email: 'p05-courier@example.invalid', password: 'Phase05Courier-2026-check' };
  await json('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await json('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  await json('/admin/users', { method: 'POST', auth: owner, body: { ...COURIER, role: 'courier', name: 'Kuryer', phone: '+998901112233' } });
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(COURIER.email, COURIER.password);

  // ---------- flag gating ----------
  let sf = await json('/storefront');
  check(sf.status === 200 && sf.data.maps?.engine === 'legacy' && sf.data.maps.base === null && sf.data.maps.offline === false && sf.data.brand && sf.data.checkout, 'storefront.maps: legacy while map_engine is off; previous fields kept', JSON.stringify(sf.data?.maps));
  const off = await json('/maps/v1/manifest.json');
  check(off.status === 404 && off.data?.error?.code === 'FEATURE_DISABLED', '/maps/* answers 404 FEATURE_DISABLED while the flag is off');
  check((await json('/admin/features/map_engine', { method: 'PUT', auth: manager, body: { enabled: true } })).status === 403, 'manager cannot switch the map on → 403');
  check((await json('/admin/features/map_engine', { method: 'PUT', auth: courier, body: { enabled: true } })).status === 403, 'courier cannot switch the map on → 403');
  // Promotions is now reviewed for independent production opt-in; it is no longer an unfinished module.
  const registry = await json('/admin/features', { auth: owner });
  const blocked = registry.data?.features?.find(f => f.key === 'sms_otp' && !f.ready);
  const refused = await json('/admin/features/sms_otp', { method: 'PUT', auth: owner, body: { enabled: true } });
  check(registry.status === 200 && !!blocked && refused.status === 409 && refused.data?.error?.code === 'FEATURE_NOT_READY', 'unfinished SMS outside FEATURE_PREVIEW stays not-ready (409)', JSON.stringify({ status: refused.status, error: refused.data?.error?.code }));
  const reviewed = await json('/admin/features/promotions', { method: 'PUT', auth: owner, body: { enabled: true } });
  check(reviewed.status === 200 && reviewed.data?.enabled === true, 'reviewed promotion module accepts owner opt-in outside map preview');
  const reviewedOff = await json('/admin/features/promotions', { method: 'PUT', auth: owner, body: { enabled: false } });
  check(reviewedOff.status === 200 && reviewedOff.data?.enabled === false, 'reviewed promotion module rolls back to off');
  const on = await json('/admin/features/map_engine', { method: 'PUT', auth: owner, body: { enabled: true } });
  check(on.status === 200 && on.data.enabled === true, 'owner switches map_engine on (preview in QA/staging only)', JSON.stringify(on.data));
  for (const k of ['map_offline', 'map_search']) await json(`/admin/features/${k}`, { method: 'PUT', auth: owner, body: { enabled: true } });
  sf = await json('/storefront');
  check(sf.data.maps?.engine === 'fayz' && sf.data.maps.base === '/maps/v1' && sf.data.maps.offline === true && sf.data.maps.search === true, 'storefront.maps: fayz engine, offline and search on', JSON.stringify(sf.data.maps));
  await pause(10_500); // the "off" answer above is cached for 10 s per isolate

  // ---------- manifest ----------
  const m = await json('/maps/v1/manifest.json');
  check(m.status === 200 && m.data.schema === 'fayz-v1' && m.data.regions[0].id === 'khorezm' && /max-age=300/.test(m.headers.get('cache-control')), 'manifest 200, schema fayz-v1, region khorezm, 5-min cache', m.status + ' ' + m.headers.get('cache-control'));
  const region = m.data.regions[0];
  check(region.bounds[0] < 60.36 && region.bounds[2] > 60.64 && region.bounds[1] < 41.38 && region.bounds[3] > 41.56, 'Khorezm bounds cover Urgench and Khiva');
  // ---------- tiles ----------
  const tileUrl = (z, x, y) => `/maps/v1/tiles/${region.id}/${region.version}/${z}/${x}/${y}.mvt`;
  const t = await call(tileUrl(14, 10951, 6109), { headers: { 'Accept-Encoding': 'gzip' } });
  const raw = Buffer.from(await t.arrayBuffer());
  const body = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
  check(t.status === 200 && t.headers.get('content-type') === 'application/vnd.mapbox-vector-tile' && /immutable/.test(t.headers.get('cache-control')) && !!t.headers.get('etag'), 'Urgench z14 tile: 200, MVT type, immutable cache, ETag', `${t.status} ${t.headers.get('content-type')} ${t.headers.get('cache-control')}`);
  check(body.length > 50_000 && body.includes(Buffer.from('building')) && body.includes(Buffer.from('housenumber')), 'tile contains building and housenumber layers', body.length);
  const again = await call(tileUrl(14, 10951, 6109), { headers: { 'If-None-Match': t.headers.get('etag') } });
  check(again.status === 304, 'same ETag → 304 Not Modified');
  check((await call(tileUrl(14, 0, 0))).status === 204, 'tile outside the data → 204 (empty, cached)');
  check((await call(tileUrl(30, 1, 1))).status === 400 && (await call(tileUrl(5, 40, 1))).status === 400 && (await call(`/maps/v1/tiles/${region.id}/${region.version}/a/b/c.mvt`)).status === 400, 'invalid z/x/y → 400');
  check((await call(`/maps/v1/tiles/nowhere/${region.version}/10/684/381.mvt`)).status === 404, 'unknown region → 404');
  check((await call(`/maps/v1/tiles/${region.id}/1999-01-01/10/684/381.mvt`)).status === 404, 'unknown version → 404');
  // ---------- files, Range, HEAD ----------
  const archivePath = `/maps/v1/${region.tiles.archive}`;
  const head = await call(archivePath, { method: 'HEAD' });
  check(head.status === 200 && Number(head.headers.get('content-length')) === region.tiles.bytes && head.headers.get('accept-ranges') === 'bytes', 'HEAD archive: size and Accept-Ranges', `${head.status} ${head.headers.get('content-length')}`);
  const part = await call(archivePath, { headers: { Range: 'bytes=0-126' } });
  const partBody = Buffer.from(await part.arrayBuffer());
  check(part.status === 206 && part.headers.get('content-range') === `bytes 0-126/${region.tiles.bytes}` && partBody.length === 127 && partBody.subarray(0, 7).toString() === 'PMTiles', 'Range bytes=0-126 → 206, Content-Range, PMTiles header', `${part.status} ${part.headers.get('content-range')} ${partBody.length}`);
  const mid = await call(archivePath, { headers: { Range: 'bytes=1000000-1999999' } });
  check(mid.status === 206 && (await mid.arrayBuffer()).byteLength === 1_000_000 && mid.headers.get('content-range') === `bytes 1000000-1999999/${region.tiles.bytes}`, 'middle range for resumable download → 206, 1 000 000 bytes');
  const suffix = await call(archivePath, { headers: { Range: 'bytes=-100' } });
  check(suffix.status === 206 && (await suffix.arrayBuffer()).byteLength === 100, 'suffix range bytes=-100 → 206, 100 bytes');
  check((await call(archivePath, { headers: { Range: `bytes=${region.tiles.bytes + 10}-` } })).status === 416, 'range beyond the end → 416');
  const full = await call(archivePath);
  check(full.status === 200 && sha(await full.arrayBuffer()) === region.tiles.sha256, 'full archive download matches the manifest sha256');
  const etag = full.headers.get('etag');
  check((await call(archivePath, { headers: { 'If-None-Match': etag } })).status === 304, 'archive If-None-Match → 304');
  const glyph = await call('/maps/v1/fonts/Noto Sans Regular/0-255.pbf');
  check(glyph.status === 200 && glyph.headers.get('content-type') === 'application/x-protobuf' && /max-age=604800/.test(glyph.headers.get('cache-control')), 'font glyph range 200 (protobuf, 7-day cache)');
  const sprite = await json('/maps/v1/sprite/sprite@2x.json');
  check(sprite.status === 200 && sprite.data['poi-shop']?.pixelRatio === 2, 'sprite@2x.json served');
  check((await call('/maps/v1/sprite/sprite@2x.png')).headers.get('content-type') === 'image/png', 'sprite@2x.png served as image/png');
  const style = await json('/maps/v1/styles/dark.json');
  check(style.status === 200 && style.data.version === 8 && style.data.layers.some(l => l.id === 'road-label') && !JSON.stringify(style.data).match(/https?:\/\/(?!www\.openstreetmap\.org)/), 'dark style JSON: no third-party URL except the OSM copyright link');
  const search = await json(`/maps/v1/${region.search.path}`);
  check(search.status === 200 && search.data.counts.houses === region.search.counts.houses && search.data.houses.length > 1000, 'search index served; counts match the manifest', JSON.stringify(search.data?.counts));
  check((await call('/maps/v1/LICENSE.txt')).status === 200 && (await (await call('/maps/v1/LICENSE.txt')).text()).includes('ODbL'), 'LICENSE.txt with ODbL notice is public');
  // ---------- isolation from the rest of the bucket ----------
  check((await call('/maps/v1/../0123456789abcdef0123456789abcdef.png')).status === 404 && (await call('/maps/v1/%2e%2e/0123456789abcdef0123456789abcdef.png')).status === 404, 'path traversal out of maps/v1 → 404');
  check((await call('/maps/v1/%E0%A4%A.json')).status === 404, 'malformed escape in a map path → 404 (not 500)');
  check((await call('/maps/v2/manifest.json')).status === 404 && (await call('/maps/0123456789abcdef0123456789abcdef.png')).status === 404, 'other prefixes are not served');
  check((await call('/images/0123456789abcdef0123456789abcdef.png')).status === 200, 'product image route unchanged');

  // ---------- delivery area ----------
  await json('/admin/store', { method: 'PUT', auth: owner, body: { placeName: 'Fayz Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi 1', lat: 41.5506, lng: 60.6335, deliveryAreaKm: 5 } });
  sf = await json('/storefront');
  check(sf.data.maps.deliveryAreaKm === 5, 'storefront.maps.deliveryAreaKm = 5 after the owner sets it');
  check((await json('/admin/store', { method: 'PUT', auth: manager, body: { placeName: 'x', address: 'Urganch 12345', lat: 41.5, lng: 60.6, deliveryAreaKm: 1 } })).status === 403, 'manager cannot change the store or the area → 403');
  const cat = (await json('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Kabellar', slug: 'kabellar' } })).data.id;
  const pid = (await json('/admin/products', { method: 'POST', auth: owner, body: { name: 'USB-C kabel', slug: 'usb-c', description: '', categoryId: cat, price: 59000, stock: 50, active: true, featured: false, images: [] } })).data.id;
  const order = (phone, extra) => json('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone, address: 'Xiva, Ichan qalʼa yonida, 7-uy', note: '', items: [{ productId: pid, quantity: 1 }], ...extra } });
  const far = await order('+998907770001', { location: { lat: 41.3783, lng: 60.3639 } }); // Khiva ≈ 28 km
  check(far.status === 409 && far.data?.error?.code === 'OUT_OF_DELIVERY_AREA' && /5 km/.test(far.data.error.message), 'map point outside 5 km → 409 OUT_OF_DELIVERY_AREA with a clear message', JSON.stringify(far.data?.error));
  check((await order('+998907770002', { location: { lat: 41.56, lng: 60.62 } })).status === 201, 'map point inside the area → 201');
  check((await order('+998907770003', {})).status === 201, 'typed address without a map point → 201 (operator checks it, as before)');
  await json('/admin/store', { method: 'PUT', auth: owner, body: { placeName: 'Fayz Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi 1', lat: 41.5506, lng: 60.6335 } });
  check((await json('/storefront')).data.maps.deliveryAreaKm === 5, 'an older admin app (no deliveryAreaKm) keeps the stored radius');
  await json('/admin/store', { method: 'PUT', auth: owner, body: { placeName: 'Fayz Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi 1', lat: 41.5506, lng: 60.6335, deliveryAreaKm: 0 } });
  check((await json('/storefront')).data.maps.deliveryAreaKm === null && (await order('+998907770004', { location: { lat: 41.3783, lng: 60.3639 } })).status === 201, 'radius 0 = no limit (default behaviour)');

  // ---------- switching off again ----------
  await json('/admin/features/map_engine', { method: 'PUT', auth: owner, body: { enabled: false } });
  check((await json('/storefront')).data.maps.engine === 'legacy', 'switching map_engine off returns the apps to the existing map at once');
} catch (e) {
  check(false, 'script completed', e?.stack || e);
} finally {
  try { process.kill(-worker.pid); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
  exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
