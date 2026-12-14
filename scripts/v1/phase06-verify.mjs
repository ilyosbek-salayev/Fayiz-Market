// Fayz Market V2.0 Phase 06 — Fayz Navigation Engine V1 server side against an ISOLATED local Worker (fresh D1 +
// local R2): flag dependencies, graph publication (manifest entry, checksum, gzip, Range), on-device routing on the
// served graph, courier navigation config, transport profiles, closures and reports (roles, validation, approval),
// route sync (ownership, validation, versions, customer view, deletion when the delivery ends), legacy routing kept.
// Needs the assembled map set incl. the graph: node scripts/maps/build-graph.mjs && node scripts/maps/publish.mjs --dry-run
//   node scripts/v1/phase06-verify.mjs
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadNav } from '../maps/navlib.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PUBLISH = path.join(process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild'), 'publish/maps/v1');
if (!existsSync(path.join(PUBLISH, 'manifest.json'))) { console.log('SKIP — run node scripts/maps/publish.mjs --dry-run first'); process.exit(2); }
const manifest = JSON.parse(readFileSync(path.join(PUBLISH, 'manifest.json'), 'utf8'));
if (!manifest.regions[0].graph) { console.log('SKIP — the assembled map set has no graph (run build-graph.mjs, then publish --dry-run)'); process.exit(2); }
const PORT = Number(process.env.QA_PORT || 8872), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const nav = await loadNav();
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p06-')), db = path.join(dir, 'db');
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: ['ignore', 'ignore', process.env.QA_DEBUG ? 'inherit' : 'ignore'], detached: true });
let up = false; const started = Date.now();
for (let i = 0; i < 600; i++) { try { if ((await fetch(API + '/health')).ok) { up = true; break; } } catch { /* starting */ } await pause(500); }
console.log(`worker ${up ? 'up' : 'NOT up'} after ${Math.round((Date.now() - started) / 1000)} s`);
const region = manifest.regions[0], G = region.graph;
for (const f of [region.tiles.archive, region.search.path, G.path, 'manifest.json']) execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `fayz-market-images/maps/v1/${f}`, '--file', path.join(PUBLISH, f), '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
const call = (p, { method = 'GET', body, auth, headers = {} } = {}) => fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
const json = async (p, o) => { const r = await call(p, o); return { status: r.status, data: await r.json().catch(() => null), headers: r.headers }; };
const login = async (email, password) => 'Bearer ' + (await json('/admin/login', { method: 'POST', body: { email, password } })).data?.token;
const flag = (k, enabled, auth) => json(`/admin/features/${k}`, { method: 'PUT', auth, body: { enabled } });
let exitCode = 0;
try {
  const OWNER = { email: 'p06-owner@example.invalid', password: 'Phase06Owner-2026-check' }, MANAGER = { email: 'p06-manager@example.invalid', password: 'Phase06Manager-2026-check' };
  const C1 = { email: 'p06-courier1@example.invalid', password: 'Phase06Courier1-2026-check' }, C2 = { email: 'p06-courier2@example.invalid', password: 'Phase06Courier2-2026-check' };
  await json('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await json('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  const c1id = (await json('/admin/users', { method: 'POST', auth: owner, body: { ...C1, role: 'courier', name: 'Kuryer Bir', phone: '+998901110001' } })).data?.id;
  await json('/admin/users', { method: 'POST', auth: owner, body: { ...C2, role: 'courier', name: 'Kuryer Ikki', phone: '+998901110002' } });
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(C1.email, C1.password), courier2 = await login(C2.email, C2.password);

  // ---------- flags and dependencies ----------
  let sf = await json('/storefront');
  check(sf.status === 200 && sf.data.maps?.navigation && Object.values(sf.data.maps.navigation).every(v => v === false) && sf.data.maps.engine === 'legacy', 'storefront.maps.navigation: every switch false while off; Phase 05 fields kept', JSON.stringify(sf.data?.maps));
  check((await json('/courier/nav/config', { auth: courier })).status === 404, '/courier/nav/config → 404 FEATURE_DISABLED while navigation is off');
  let r = await flag('navigation', true, owner);
  check(r.status === 409 && r.data?.error?.code === 'FEATURE_DEPENDENCY' && /map_engine/.test(r.data.error.message), 'navigation cannot be switched on before map_engine (409 FEATURE_DEPENDENCY)', JSON.stringify(r.data));
  check((await flag('navigation', true, manager)).status === 403, 'manager cannot switch navigation flags → 403');
  await flag('map_engine', true, owner);
  check((await flag('navigation', true, owner)).status === 200, 'owner switches navigation on after map_engine');
  r = await flag('route_sync', true, owner);
  check(r.status === 409 && /navigation_eta/.test(r.data?.error?.message || ''), 'route_sync needs navigation_eta (409)', JSON.stringify(r.data));
  check((await flag('navigation_offline', true, owner)).status === 409, 'navigation_offline needs map_offline (409)');
  for (const k of ['map_offline', 'navigation_offline', 'navigation_matching', 'navigation_eta', 'route_sync']) await flag(k, true, owner);
  sf = await json('/storefront');
  check(Object.entries(sf.data.maps.navigation).every(([k, v]) => k === 'closures' ? v === false : v === true), 'storefront.maps.navigation reflects switched flags (closures still off)', JSON.stringify(sf.data.maps.navigation));
  const feats = await json('/admin/features', { auth: owner });
  check(feats.data.features.find(f => f.key === 'route_sync')?.requires?.join() === 'navigation,navigation_eta', '/admin/features lists dependencies (additive field)');
  await pause(10_500); // the cached "map off" answer of /maps/*

  // ---------- graph publication ----------
  const m = await json('/maps/v1/manifest.json');
  const mg = m.data?.regions?.[0]?.graph;
  check(m.status === 200 && mg && mg.format === 'fayz-graph-1' && mg.compression === 'gzip' && /^[0-9a-f]{64}$/.test(mg.sha256) && mg.version.startsWith(region.version), 'manifest has the graph entry (format, gzip, sha256, version)', JSON.stringify(mg));
  check(JSON.stringify(m.data.regions[0].offline.files).indexOf(G.path) === -1, 'Phase 05 offline file list unchanged (graph is a separate entry)');
  const gr = await call(`/maps/v1/${G.path}`);
  const gz = Buffer.from(await gr.arrayBuffer());
  check(gr.status === 200 && gr.headers.get('content-type') === 'application/gzip' && /immutable/.test(gr.headers.get('cache-control') || '') && gz[0] === 0x1f && gz[1] === 0x8b, 'graph file 200, application/gzip, immutable, gzip magic', `${gr.status} ${gr.headers.get('content-type')} ${gr.headers.get('cache-control')}`);
  check(createHash('sha256').update(gz).digest('hex') === G.sha256 && gz.length === G.bytes, 'graph bytes and SHA-256 match the manifest');
  const part = await call(`/maps/v1/${G.path}`, { headers: { Range: 'bytes=0-2097151' } });
  check(part.status === 206 && (await part.arrayBuffer()).byteLength === 2097152, 'graph supports Range (resumable offline download)');
  const raw = gunzipSync(gz);
  const g = nav.deserializeGraph(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  check(g.meta.format === 'fayz-graph-1' && g.meta.version === G.version && g.segFrom.length > 100_000, 'served graph deserializes (format, version, > 100k segments)', JSON.stringify({ v: g.meta.version, s: g.segFrom.length }));
  const router = new nav.Router(g);
  const STORE = { lat: 41.5506, lng: 60.6335 }, DEST = { lat: 41.5432, lng: 60.6201 };
  const rr = router.route(STORE, DEST, { profile: 'moto', maxSnapM: 150 });
  check(rr.status === 'ROUTE_READY' && nav.routeViolations(g, rr.route, 'moto').length === 0, 'route on the served graph: Urgench store → customer, legal for a scooter', rr.status);
  // A broken/foreign graph is refused, never half-used.
  let refused = false; try { nav.deserializeGraph(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer); } catch { refused = true; }
  check(refused, 'a corrupt graph file is refused (GRAPH_UNAVAILABLE on the device)');

  // ---------- courier config and transport profile ----------
  let cfg = await json('/courier/nav/config', { auth: courier });
  check(cfg.status === 200 && cfg.data.profile === 'moto' && cfg.data.regions[0].graph?.sha256 === G.sha256 && cfg.data.features.routeSync === true, 'courier nav config: default profile moto, graph, features', JSON.stringify(cfg.data));
  check((await json('/courier/nav/config', { auth: owner })).status === 403, 'courier-only endpoint refuses the owner (403)');
  check((await json('/admin/nav/status', { auth: courier })).status === 403, 'courier cannot read /admin/nav/status (403)');
  check((await json(`/admin/nav/couriers/${c1id}/transport`, { method: 'PUT', auth: manager, body: { profile: 'car' } })).status === 200, 'manager sets courier transport → car');
  check((await json(`/admin/nav/couriers/${c1id}/transport`, { method: 'PUT', auth: manager, body: { profile: 'tank' } })).status === 400, 'unknown transport profile → 400');
  check((await json(`/admin/nav/couriers/1/transport`, { method: 'PUT', auth: manager, body: { profile: 'car' } })).status === 404, 'transport for a non-courier account → 404');
  cfg = await json('/courier/nav/config', { auth: courier });
  check(cfg.data.profile === 'car', 'courier sees the new profile');
  const st = await json('/admin/nav/status', { auth: manager });
  check(st.status === 200 && st.data.regions[0].ready === true && st.data.flags.navigation === true && st.data.overlay.version === 0, 'admin nav status: region ready, flags, empty overlay', JSON.stringify(st.data));

  // ---------- closures and reports ----------
  const P = { lat: 41.5520, lng: 60.6300 };
  check((await json('/admin/nav/closures', { method: 'POST', auth: manager, body: { points: [[P.lat, P.lng]] } })).status === 404, 'closures need the road_closures flag (404 while off)');
  check((await json('/courier/nav/reports', { method: 'POST', auth: courier, body: { lat: P.lat, lng: P.lng, kind: 'closed' } })).status === 404, 'courier reports need the road_closures flag');
  await flag('road_closures', true, owner);
  r = await json('/admin/nav/closures', { method: 'POST', auth: manager, body: { kind: 'construction', points: [[P.lat, P.lng]], radiusM: 15, note: 'Taʼmir', until: new Date(Date.now() + 86400_000).toISOString() } });
  check(r.status === 201 && /^[0-9a-f]{16}$/.test(r.data.id) && r.data.profiles.length === 4, 'manager adds a closure → 201', JSON.stringify(r.data));
  const cid = r.data.id;
  check((await json('/admin/nav/closures', { method: 'POST', auth: manager, body: { points: [[40.0, 60.0]] } })).status === 400, 'closure outside the region → 400');
  check((await json('/admin/nav/closures', { method: 'POST', auth: manager, body: { points: [[P.lat, P.lng]], radiusM: 900 } })).status === 400, 'closure radius beyond limits → 400');
  check((await json('/admin/nav/closures', { method: 'POST', auth: courier, body: { points: [[P.lat, P.lng]] } })).status === 403, 'courier cannot create closures (403)');
  let ov = await json('/courier/nav/overlay', { auth: courier });
  check(ov.status === 200 && ov.data.version === 1 && ov.data.closures.some(c => c.id === cid), 'courier overlay: version 1 with the closure');
  const closed = nav.closedSegments(g, router.index(), ov.data, 'car', Date.now());
  check(closed.size >= 1, 'the closure maps to road segments on the graph', closed.size);
  r = await json('/courier/nav/reports', { method: 'POST', auth: courier, body: { lat: 41.5480, lng: 60.6250, kind: 'flood', note: 'Suv bosgan' } });
  check(r.status === 201 && r.data.status === 'pending', 'courier sends a road report → 201 pending');
  const rid = r.data.id;
  check((await json('/courier/nav/reports', { method: 'POST', auth: courier, body: { lat: 39.6, lng: 66.9, kind: 'flood' } })).status === 400, 'report outside the region → 400');
  check((await json('/courier/nav/reports', { method: 'POST', auth: courier, body: { lat: 41.548, lng: 60.625, kind: 'bomb' } })).status === 400, 'unknown report kind → 400');
  ov = await json('/courier/nav/overlay', { auth: courier });
  check(ov.data.version === 1, 'a pending report does not change routing (overlay unchanged)');
  const reps = await json('/admin/nav/reports', { auth: manager });
  check(reps.status === 200 && reps.data.reports[0].id === rid && reps.data.reports[0].courierName === 'Kuryer Bir', 'staff see the report with the courier name');
  r = await json(`/admin/nav/reports/${rid}/approve`, { method: 'POST', auth: manager, body: {} });
  check(r.status === 200 && r.data.closureId, 'approving a report creates a closure');
  check((await json(`/admin/nav/reports/${rid}/approve`, { method: 'POST', auth: manager, body: {} })).status === 409, 'a report cannot be approved twice (409)');
  ov = await json('/courier/nav/overlay', { auth: courier });
  check(ov.data.version === 2 && ov.data.closures.length === 2, 'overlay version 2 after the approval');
  check((await json(`/admin/nav/closures/${cid}`, { method: 'DELETE', auth: manager })).status === 200 && (await json('/courier/nav/overlay', { auth: courier })).data.closures.length === 1, 'deleting a closure → overlay shrinks');
  const audit = await json('/admin/audit?limit=50', { auth: owner });
  if (audit.status === 200) check(JSON.stringify(audit.data).includes('nav.report.approve') && JSON.stringify(audit.data).includes('nav.closure.create'), 'closure and report actions are in the audit log');

  // ---------- route sync ----------
  await json('/admin/store', { method: 'PUT', auth: owner, body: { placeName: 'Fayz Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi 1', lat: STORE.lat, lng: STORE.lng } });
  const cat = (await json('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Kabellar', slug: 'kabellar' } })).data.id;
  const pid = (await json('/admin/products', { method: 'POST', auth: owner, body: { name: 'USB-C kabel', slug: 'usb-c', description: '', categoryId: cat, price: 59000, stock: 50, active: true, featured: false, images: [] } })).data.id;
  const placed = (await json('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone: '+998907770101', address: 'Urganch, sinov manzili 5', note: '', items: [{ productId: pid, quantity: 1 }], location: DEST } })).data.order;
  const other = (await json('/orders', { method: 'POST', body: { customerName: 'Boshqa Mijoz', phone: '+998907770102', address: 'Urganch, sinov manzili 9', note: '', items: [{ productId: pid, quantity: 1 }], location: DEST } })).data.order;
  const oid = placed.id, tok = { Authorization: `Order ${placed.accessToken}` };
  await json(`/admin/orders/${oid}/status`, { method: 'PATCH', auth: owner, body: { status: 'confirmed' } });
  const assigned = await json(`/admin/orders/${oid}/assign`, { method: 'POST', auth: owner, body: { courierId: c1id } });
  check(placed.id && assigned.status === 200, 'order placed, confirmed and assigned to courier 1', JSON.stringify({ placed: placed?.id ? 'ok' : placed, assigned: assigned.data }));
  let ver = (await json(`/courier/deliveries/${oid}`, { auth: courier })).data.delivery.version;
  const act = async a => { const x = await json(`/courier/deliveries/${oid}/${a}`, { method: 'POST', auth: courier, body: { version: ver } }); ver = (await json(`/courier/deliveries/${oid}`, { auth: courier })).data.delivery.version; return x; };
  const route = router.route(STORE, DEST, { profile: 'car', maxSnapM: 150 }).route;
  const sync = (version, extra = {}) => ({ v: 1, routeId: 'r-test-1', version, profile: 'car', leg: 'to_customer', mapVersion: region.version, graphVersion: G.version, overlayVersion: '2', polyline: nav.encodePolyline(route.geometry), distanceM: route.distanceM, durationS: route.durationS,
    etaAt: new Date(Date.now() + route.durationS * 1000).toISOString(), etaLowS: Math.round(route.durationS * 0.85), etaHighS: Math.round(route.durationS * 1.3), confidence: 'medium', createdAt: new Date().toISOString(), observedAt: new Date().toISOString(), status: 'ROUTE_READY', ...extra });
  await act('accept');
  r = await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(1) });
  check(r.status === 200 && r.data.version === 1, 'courier syncs route version 1 → 200', JSON.stringify(r.data));
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier2, body: sync(2) })).status === 404, 'another courier cannot sync this delivery (404)');
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(1) })).data?.error?.code === 'ROUTE_VERSION_OUTDATED', 'same/older version → 409 ROUTE_VERSION_OUTDATED');
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(2, { graphVersion: 'other-g9' }) })).data?.error?.code === 'GRAPH_VERSION_MISMATCH', 'other graph version → GRAPH_VERSION_MISMATCH');
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(2, { distanceM: route.distanceM * 3 }) })).data?.error?.code === 'INVALID_ROUTE', 'distance not matching the geometry → INVALID_ROUTE');
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(2, { polyline: nav.encodePolyline([[41.40, 60.36], [41.401, 60.361]]), distanceM: 140 }) })).data?.error?.code === 'ROUTE_DESTINATION_MISMATCH', 'route that ends elsewhere → ROUTE_DESTINATION_MISMATCH');
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(2, { v: 9 }) })).data?.error?.code === 'ROUTE_CONTRACT_VERSION', 'unknown contract version → ROUTE_CONTRACT_VERSION');
  let tr = await json(`/orders/${oid}/tracking`, { headers: tok });
  check(tr.status === 200 && tr.data.route === null, 'customer sees no route before pickup (not trackable yet)', JSON.stringify(tr.data?.route));
  await act('pickup'); await act('depart');
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(2) })).status === 200, 'route version 2 after departure → 200');
  tr = await json(`/orders/${oid}/tracking`, { headers: tok });
  const rv = tr.data?.route;
  check(rv && rv.version === 2 && rv.polyline && rv.etaLowS > 0 && rv.stale === false && !('courierId' in rv) && !('orderId' in rv), 'customer tracking shows route v2 + ETA interval, no courier identity', JSON.stringify(rv)?.slice(0, 200));
  check((await json(`/orders/${oid}/tracking`, { headers: { Authorization: `Order ${other.accessToken}` } })).status === 404, 'another order token cannot read this tracking (404)');
  await flag('route_sync', false, owner); await pause(31_000);
  check((await json(`/orders/${oid}/tracking`, { headers: tok })).data.route === null, 'route_sync off → customer route null (flag cache ≤ 30 s)');
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(3) })).status === 404, 'route_sync off → courier sync 404');
  await flag('route_sync', true, owner); await pause(31_000);
  check((await json(`/courier/deliveries/${oid}/route-sync`, { method: 'POST', auth: courier, body: sync(3, { status: 'ARRIVED' }) })).status === 200, 'status-only update (ARRIVED) accepted');
  const legacy = await json(`/courier/deliveries/${oid}/route`, { auth: courier });
  check(legacy.status === 503 && legacy.data?.error?.code === 'ROUTES_NOT_CONFIGURED', 'legacy route endpoint unchanged (no provider configured → 503)');
  const delivery = (await json(`/courier/deliveries/${oid}`, { auth: courier })).data.delivery;
  check(delivery.status === 'on_the_way', 'route sync never changed the delivery status (still on_the_way)', delivery.status);
  await act('arrive'); await act('handover');
  tr = await json(`/orders/${oid}/tracking`, { headers: tok });
  check(tr.data.route === null, 'after handover the synced route is gone');
  check((await json('/admin/nav/status', { auth: owner })).data.activeRoutes === 0, 'no route object left in R2 after the delivery ended');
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
