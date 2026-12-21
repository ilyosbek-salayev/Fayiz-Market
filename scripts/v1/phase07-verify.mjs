// Fayz Market V2.0 Phase 07 — live delivery backend against an ISOLATED local Worker (fresh D1, local R2 and Durable
// Objects): flag dependencies, WebSocket authentication (courier session, single-use tickets), cross-order isolation,
// event contract and ordering, GPS validation over the socket, visibility rules (not trackable / other stop),
// route versions, disconnect → stale, reconnect → snapshot, reassignment revocation, sign-out, handover/cancel cleanup,
// dispatcher, availability, multi-stop order, no D1 location writes, latency p50/p95. Synthetic data only.
//   node scripts/maps/publish.mjs --dry-run && node scripts/v1/phase07-verify.mjs
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadNav } from '../maps/navlib.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PUBLISH = path.join(process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild'), 'publish/maps/v1');
if (!existsSync(path.join(PUBLISH, 'manifest.json'))) { console.log('SKIP — run node scripts/maps/publish.mjs --dry-run first'); process.exit(2); }
const manifest = JSON.parse(readFileSync(path.join(PUBLISH, 'manifest.json'), 'utf8')), region = manifest.regions[0];
const PORT = Number(process.env.QA_PORT || 8873), API = `http://127.0.0.1:${PORT}`, WS = `ws://127.0.0.1:${PORT}`;
const OUT = path.join(ROOT, 'artifacts/reports/phase07'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const nav = await loadNav();
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p07-')), db = path.join(dir, 'db');
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: ['ignore', 'ignore', process.env.QA_DEBUG ? 'inherit' : 'ignore'], detached: true });
for (let i = 0; i < 600; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
for (const f of [region.graph.path, 'manifest.json']) execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `fayz-market-images/maps/v1/${f}`, '--file', path.join(PUBLISH, f), '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
const json = async (p, { method = 'GET', body, auth, headers = {} } = {}) => { const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const login = async (email, password) => 'Bearer ' + (await json('/admin/login', { method: 'POST', body: { email, password } })).data?.token;
const flag = (k, enabled, auth) => json(`/admin/features/${k}`, { method: 'PUT', auth, body: { enabled } });
/** Raw upgrade attempt: returns the HTTP status (101 = accepted) without keeping the socket. */
const upgradeStatus = (p, protocols) => new Promise(resolve => {
  const req = httpRequest({ host: '127.0.0.1', port: PORT, path: p, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), ...(protocols ? { 'Sec-WebSocket-Protocol': protocols.join(', ') } : {}) } });
  req.on('upgrade', (_res, socket) => { socket.destroy(); resolve(101); });
  req.on('response', res => { res.resume(); resolve(res.statusCode); });
  req.on('error', () => resolve(0)); req.end();
});
/** A WebSocket client that records every message and the close code. */
function client(p, protocols) {
  return new Promise(resolve => {
    const ws = new WebSocket(WS + p, protocols); const c = { ws, msgs: [], closed: null, waiters: [] };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { m = e.data; } m && typeof m === 'object' && (m._rx = Date.now()); c.msgs.push(m); c.waiters = c.waiters.filter(w => !w(m)); };
    ws.onclose = e => { c.closed = e.code; c.waiters.forEach(w => w(null)); };
    ws.onopen = () => resolve(c); ws.onerror = () => { if (ws.readyState !== 1) resolve({ ...c, failed: true }); };
  });
}
const waitFor = (c, pred, ms = 4000) => new Promise(resolve => { const found = c.msgs.find(m => m && pred(m)); if (found) return resolve(found); const t = setTimeout(() => resolve(null), ms); c.waiters.push(m => { if (m === null || pred(m)) { clearTimeout(t); resolve(m); return true; } return false; }); });
const clear = c => { c.msgs.length = 0; };
// Exact close code: from the close event, or from the server's explicit {type:'CLOSE', code} message (sent before
// every server-initiated close — the close handshake is not relied on; see live-hub.ts closeWith). No 'CLOSING' leniency.
const waitClose = async (c, ms = 4000) => { const code = () => c.closed ?? c.msgs.find(m => m && m.type === 'CLOSE')?.code ?? null; for (let i = 0; i < ms / 50 && code() === null; i++) await pause(50); return code(); };
const closedBy = (code, expected) => code === expected;
let exitCode = 0;
try {
  const OWNER = { email: 'p07-owner@example.invalid', password: 'Phase07Owner-2026-check' }, MANAGER = { email: 'p07-manager@example.invalid', password: 'Phase07Manager-2026-check' };
  const C1 = { email: 'p07-c1@example.invalid', password: 'Phase07Courier1-2026-check' }, C2 = { email: 'p07-c2@example.invalid', password: 'Phase07Courier2-2026-check' };
  await json('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await json('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  const c1id = (await json('/admin/users', { method: 'POST', auth: owner, body: { ...C1, role: 'courier', name: 'Kuryer Bir', phone: '+998901110011' } })).data.id;
  const c2id = (await json('/admin/users', { method: 'POST', auth: owner, body: { ...C2, role: 'courier', name: 'Kuryer Ikki', phone: '+998901110012' } })).data.id;
  const manager = await login(MANAGER.email, MANAGER.password), courier1 = await login(C1.email, C1.password), courier2 = await login(C2.email, C2.password);
  const tokenOf = b => b.slice(7);

  // ---------- flags ----------
  let r = await flag('live_delivery', true, owner);
  check(r.status === 409 && /navigation/.test(r.data?.error?.message || ''), 'live_delivery needs navigation + route_sync (409 FEATURE_DEPENDENCY)', JSON.stringify(r.data));
  check((await upgradeStatus('/live/courier/1', ['fayz.live.v1', tokenOf(courier1)])) === 404, 'live sockets answer 404 while live_delivery is off');
  for (const k of ['map_engine', 'navigation', 'navigation_eta', 'route_sync', 'live_delivery', 'courier_management', 'multi_stop_delivery']) await flag(k, true, owner);
  check((await json('/admin/features', { auth: owner })).data.features.find(f => f.key === 'live_delivery')?.enabled === true, 'live_delivery on in the local QA Worker (preview only)');
  await pause(31_000); // per-isolate flag caches (30 s)

  // ---------- orders ----------
  const STORE = { lat: 41.5506, lng: 60.6335 }, DEST = { lat: 41.5432, lng: 60.6201 };
  await json('/admin/store', { method: 'PUT', auth: owner, body: { placeName: 'Fayz Urganch', address: 'Urganch, Al-Xorazmiy koʻchasi 1', lat: STORE.lat, lng: STORE.lng } });
  const cat = (await json('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Kabellar', slug: 'kabellar' } })).data.id;
  const pid = (await json('/admin/products', { method: 'POST', auth: owner, body: { name: 'USB-C kabel', slug: 'usb-c', description: '', categoryId: cat, price: 59000, stock: 80, active: true, featured: false, images: [] } })).data.id;
  const place = async phone => (await json('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone, address: 'Urganch, sinov manzili', note: '', items: [{ productId: pid, quantity: 1 }], location: DEST } })).data.order;
  const A = await place('+998907770201'), B = await place('+998907770202'), C = await place('+998907770203');
  const tokA = `Order ${A.accessToken}`, tokB = `Order ${B.accessToken}`;
  for (const o of [A, B, C]) { await json(`/admin/orders/${o.id}/status`, { method: 'PATCH', auth: owner, body: { status: 'confirmed' } }); await json(`/admin/orders/${o.id}/assign`, { method: 'POST', auth: owner, body: { courierId: c1id } }); }
  const ver = async id => (await json(`/courier/deliveries/${id}`, { auth: courier1 })).data.delivery.version;
  const act = async (id, a, auth = courier1) => json(`/courier/deliveries/${id}/${a}`, { method: 'POST', auth, body: { version: await ver(id) } });
  await act(A.id, 'accept'); await act(B.id, 'accept'); await act(C.id, 'accept');

  // ---------- authentication ----------
  check((await upgradeStatus(`/live/courier/${A.id}`)) === 401, 'courier socket without a session → 401');
  check((await upgradeStatus(`/live/courier/${A.id}`, ['fayz.live.v1', 'f'.repeat(64)])) === 401, 'courier socket with an invalid session → 401');
  check((await upgradeStatus(`/live/courier/${A.id}`, ['fayz.live.v1', tokenOf(courier2)])) === 404, 'courier not assigned to the order → 404');
  check((await upgradeStatus(`/live/courier/${A.id}`, ['fayz.live.v1', tokenOf(manager)])) === 403, 'manager cannot publish courier positions → 403');
  check((await json(`/orders/${A.id}/live-ticket`, { method: 'POST' })).status === 401, 'ticket without order token or session → 401');
  check((await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: tokB } })).status === 404, 'another order\'s token cannot get a ticket for this order → 404');
  check((await json(`/admin/orders/${A.id}/live-ticket`, { method: 'POST', auth: courier1 })).status === 403, 'courier cannot obtain a staff ticket → 403');
  const tA = (await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: tokA } })).data;
  check(tA?.ticket && tA.socket === `/live/watch/${A.id}` && tA.expiresInS === 60 && !JSON.stringify(tA).includes(A.accessToken), 'customer gets a 60 s ticket (no order token in the socket URL)', JSON.stringify(tA));
  check((await upgradeStatus(`/live/watch/${A.id}`)) === 401, 'watch socket without a ticket → 401');
  check((await upgradeStatus(`/live/watch/${B.id}`, ['fayz.live.v1', tA.ticket])) === 401, 'ticket of order A on order B → 401 (cross-order)');
  const forged = tA.ticket.replace(/.$/, c => (c === 'A' ? 'B' : 'A'));
  check((await upgradeStatus(`/live/watch/${A.id}`, ['fayz.live.v1', forged])) === 401, 'forged ticket signature → 401');

  // ---------- connect ----------
  const cust = await client(`/live/watch/${A.id}`, ['fayz.live.v1', tA.ticket]);
  const snap0 = await waitFor(cust, m => m.type === 'SNAPSHOT');
  check(!cust.failed && snap0 && snap0.v === 1 && snap0.orderId === A.id && snap0.status === 'accepted' && snap0.position === null && !('courierId' in snap0), 'customer socket → SNAPSHOT (accepted: no position, no courier id)', JSON.stringify(snap0));
  check((await upgradeStatus(`/live/watch/${A.id}`, ['fayz.live.v1', tA.ticket])) === 401, 'a used ticket cannot be replayed → 401');
  const tS = (await json(`/admin/orders/${A.id}/live-ticket`, { method: 'POST', auth: manager })).data;
  const staff = await client(`/live/watch/${A.id}`, ['fayz.live.v1', tS.ticket]);
  await waitFor(staff, m => m.type === 'SNAPSHOT');
  const pub = await client(`/live/courier/${A.id}`, ['fayz.live.v1', tokenOf(courier1)]);
  const ack = await waitFor(pub, m => m.type === 'ACK');
  check(!pub.failed && ack && typeof ack.epoch === 'string' && ack.epoch.startsWith(`${c1id}-`) && ack.lastSeq === 0, 'assigned courier socket → ACK with assignment epoch', JSON.stringify(ack));
  const epoch = ack.epoch; let seq = 0;
  const gzRaw = gunzipSync(readFileSync(path.join(PUBLISH, region.graph.path)));
  const route = new nav.Router(nav.deserializeGraph(gzRaw.buffer.slice(gzRaw.byteOffset, gzRaw.byteOffset + gzRaw.byteLength)));
  const rr = route.route(STORE, DEST, { profile: 'moto', maxSnapM: 150 }).route;
  const cum = [0]; for (let i = 1; i < rr.geometry.length; i++) cum.push(cum[i - 1] + nav.haversine(rr.geometry[i - 1][0], rr.geometry[i - 1][1], rr.geometry[i][0], rr.geometry[i][1]));
  const along = f => { const g = rr.geometry, want = f * cum.at(-1); let i = 1; while (i < g.length - 1 && cum[i] < want) i++; const t = cum[i] > cum[i - 1] ? (want - cum[i - 1]) / (cum[i] - cum[i - 1]) : 0; return { lat: g[i - 1][0] + (g[i][0] - g[i - 1][0]) * Math.min(1, t), lng: g[i - 1][1] + (g[i][1] - g[i - 1][1]) * Math.min(1, t) }; };
  const fix = (over = {}) => { const p = over.p || along(0.1); return JSON.stringify({ v: 1, t: 'fix', seq: ++seq, epoch, at: Date.now(), lat: p.lat, lng: p.lng, acc: 8, speed: 7, heading: 90, moving: true, matched: null, routeVersion: 1, remainingM: 2000, etaAt: Date.now() + 400_000, etaLowS: 330, etaHighS: 520, confidence: 'medium', routeStatus: 'ROUTE_READY', activeStop: true, ...over, p: undefined }); };

  // accepted (to store): staff see the position, the customer does not
  clear(cust); clear(staff);
  pub.ws.send(fix());
  const sLoc = await waitFor(staff, m => m.type === 'LOCATION_UPDATE'), cLoc = await waitFor(cust, m => m.type === 'LOCATION_UPDATE');
  check(sLoc?.position?.lat && sLoc.progress?.remainingM === 2000 && cLoc?.position === null && cLoc.progress === null && cLoc.route === null, 'before pickup: staff see the position and progress, the customer gets neither the store route nor its ETA');
  await act(A.id, 'pickup'); await act(A.id, 'depart');
  const st = await waitFor(cust, m => m.type === 'DELIVERY_STATUS_UPDATE' && m.status === 'on_the_way');
  check(!!st, 'status changes reach the customer as DELIVERY_STATUS_UPDATE (on_the_way)');

  // route version
  const sync = { v: 1, routeId: 'r-live-1', version: 1, profile: 'moto', leg: 'to_customer', mapVersion: region.version, graphVersion: region.graph.version, overlayVersion: '0', polyline: nav.encodePolyline(rr.geometry), distanceM: rr.distanceM, durationS: rr.durationS, etaAt: new Date(Date.now() + rr.durationS * 1000).toISOString(), etaLowS: Math.round(rr.durationS * 0.8), etaHighS: Math.round(rr.durationS * 1.3), confidence: 'medium', createdAt: new Date().toISOString(), observedAt: new Date().toISOString(), status: 'ROUTE_READY' };
  clear(cust);
  check((await json(`/courier/deliveries/${A.id}/route-sync`, { method: 'POST', auth: courier1, body: sync })).status === 200, 'route version 1 validated by the existing route-sync endpoint');
  const ru = await waitFor(cust, m => m.type === 'ROUTE_UPDATE');
  check(ru?.route?.version === 1 && ru.route.polyline === sync.polyline && ru.route.graphVersion === region.graph.version, 'customer receives the same route version (geometry) the courier follows', JSON.stringify(ru?.route)?.slice(0, 120));

  // live positions + latency
  // Observation times 4 s apart (a realistic pace for a scooter); sent back-to-back to measure delivery latency.
  const lat = []; let lastLoc = null; const seqs = [];
  for (let i = 0; i < 25; i++) {
    await pause(1100); // 1 fix per ~1.1 s with real timestamps (≈ 1 Hz GPS, faster than the 4 s publishing target)
    clear(cust); const t0 = Date.now(); pub.ws.send(fix({ p: along(0.1 + i * 0.01), routeVersion: 1, remainingM: 2000 - i * 40 }));
    const m = await waitFor(cust, x => x.type === 'LOCATION_UPDATE' || x.type === 'ETA_UPDATE');
    if (m) { lat.push(m._rx - t0); lastLoc = m; seqs.push(m.seq); }
  }
  lat.sort((a, b) => a - b);
  const q = p => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];
  check(lat.length === 25, `25/25 positions delivered to the customer (local latency p50 ${q(0.5)} ms, p95 ${q(0.95)} ms)`, lat.length);
  const last = lastLoc || {};
  check(last.position && last.progress?.remainingM === 1040 && !('route' in last && last.route) && JSON.stringify(last).length < 700, 'LOCATION_UPDATE carries position + progress, never route geometry; < 700 bytes', JSON.stringify(last).length);
  check(seqs.length === 25 && seqs.every((x, i) => !i || x > seqs[i - 1]), 'event seq strictly increasing across 25 events', seqs.slice(0, 5).join(','));
  writeFileSync(path.join(OUT, 'latency-local.json'), JSON.stringify({ samples: lat.length, p50: q(0.5), p95: q(0.95), max: lat.at(-1), env: 'wrangler dev (local), same machine' }, null, 1));

  // validation over the socket
  const rejectOf = async raw => { clear(pub); pub.ws.send(raw); return (await waitFor(pub, m => m.type === 'REJECT', 2000))?.code; };
  const dup = fix({ p: along(0.36) }); pub.ws.send(dup); await pause(150);
  check(await rejectOf(dup) === 'REPLAY', 'duplicate seq → REPLAY');
  check(await rejectOf(JSON.stringify({ ...JSON.parse(fix()), seq: 3 })) === 'OUT_OF_ORDER', 'older seq → OUT_OF_ORDER');
  check(await rejectOf(fix({ epoch: 'stale-epoch' })) === 'EPOCH', 'wrong assignment epoch → EPOCH');
  check(await rejectOf(fix({ p: { lat: 41.62, lng: 60.63 } })) === 'JUMP', 'implausible jump → JUMP');
  check(await rejectOf(fix({ acc: 900 })) === 'ACCURACY', 'accuracy 900 m → ACCURACY');
  check(await rejectOf(fix({ p: { lat: 39.65, lng: 66.96 } })) === 'OUTSIDE_COVERAGE', 'outside the region → OUTSIDE_COVERAGE');
  check(await rejectOf(fix({ at: Date.now() + 600_000 })) === 'FUTURE', 'future timestamp → FUTURE');
  check(await rejectOf('{' + 'x'.repeat(3000)) === 'INVALID', 'oversized / malformed message → INVALID');
  check(await rejectOf(fix({ v: 2 })) === 'VERSION', 'unsupported contract version → VERSION');

  // other stop: privacy
  clear(cust); pub.ws.send(fix({ p: along(0.38), activeStop: false }));
  const other = await waitFor(cust, m => m.type === 'LOCATION_UPDATE' || m.type === 'ETA_UPDATE');
  check(other && other.position === null && other.waitingOtherStop === true && other.progress === null, 'courier serving another stop → customer sees no position, no ETA, "waiting" only', JSON.stringify(other));
  pub.ws.send(fix({ p: along(0.40) })); const lastAccepted = seq; await pause(200);

  // disconnect → stale; reconnect → recovered + snapshot
  clear(cust); pub.ws.close(); await waitClose(pub);
  const stale = await waitFor(cust, m => m.type === 'SIGNAL_STALE');
  check(stale?.reason === 'courier_offline' && ['OFFLINE', 'LIVE', 'DELAYED'].includes(stale.freshness), 'courier disconnect → SIGNAL_STALE to the customer (no fabricated movement)', JSON.stringify(stale));
  const tA2 = (await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: tokA } })).data;
  const cust2 = await client(`/live/watch/${A.id}`, ['fayz.live.v1', tA2.ticket]);
  const snap2 = await waitFor(cust2, m => m.type === 'SNAPSHOT');
  check(snap2?.position && snap2.route?.version === 1 && snap2.freshness === 'OFFLINE', 'customer reconnect → SNAPSHOT with the last position, route v1, honest freshness', JSON.stringify({ f: snap2?.freshness, p: !!snap2?.position, r: snap2?.route?.version }));
  const pub2 = await client(`/live/courier/${A.id}`, ['fayz.live.v1', tokenOf(courier1)]);
  const ack2 = await waitFor(pub2, m => m.type === 'ACK');
  check(ack2?.lastSeq === lastAccepted && ack2.routeVersion === 1, 'courier reconnect → ACK restores last seq and route version (no history upload needed)', JSON.stringify(ack2));
  check(!!(await waitFor(cust2, m => m.type === 'SIGNAL_RECOVERED')), 'courier reconnect → SIGNAL_RECOVERED');
  const dupConn = await client(`/live/courier/${A.id}`, ['fayz.live.v1', tokenOf(courier1)]);
  await waitFor(dupConn, m => m.type === 'ACK');
  { const code = await waitClose(pub2); check(closedBy(code, 4408), 'a second courier connection replaces the first (no duplicate publishers)', code); }
  const pubA = dupConn;

  // dispatcher
  const disp = await json('/admin/live/couriers', { auth: manager });
  const k1 = disp.data?.couriers?.find(k => k.id === c1id), dA = k1?.deliveries.find(d => d.orderId === A.id);
  check(disp.status === 200 && disp.data.live && dA?.live?.connected === true && dA.live.position && dA.live.remainingM != null, 'dispatcher: courier, active deliveries and live summary (position, remaining, connection)', JSON.stringify(dA?.live));
  check((await json('/admin/live/couriers', { auth: courier1 })).status === 403, 'courier cannot open the dispatcher → 403');
  check((await json('/courier/availability', { method: 'PUT', auth: courier1, body: { status: 'busy' } })).status === 200 && (await json('/admin/live/couriers', { auth: manager })).data.couriers.find(k => k.id === c1id).availability === 'busy', 'courier availability (busy) visible to the dispatcher');
  check((await json(`/admin/couriers/${c1id}/stops`, { method: 'PUT', auth: manager, body: { orderIds: [B.id, 999] } })).status === 409, 'stop order with an order not assigned to the courier → 409');
  check((await json(`/admin/couriers/${c1id}/stops`, { method: 'PUT', auth: manager, body: { orderIds: [A.id, B.id] } })).status === 200 && JSON.stringify((await json('/courier/stops', { auth: courier1 })).data.order) === JSON.stringify([A.id, B.id]), 'dispatcher sets the stop order; the courier receives it');

  // reassignment of order C (accepted, not picked up) → revoke
  const tC = (await json(`/orders/${C.id}/live-ticket`, { method: 'POST', headers: { Authorization: `Order ${C.accessToken}` } })).data;
  const custC = await client(`/live/watch/${C.id}`, ['fayz.live.v1', tC.ticket]);
  await waitFor(custC, m => m.type === 'SNAPSHOT');
  const pubC = await client(`/live/courier/${C.id}`, ['fayz.live.v1', tokenOf(courier1)]);
  const ackC = await waitFor(pubC, m => m.type === 'ACK');
  check((await json(`/admin/orders/${C.id}/assign`, { method: 'POST', auth: owner, body: { courierId: c2id } })).status === 200, 'order C reassigned to courier 2');
  { const code = await waitClose(pubC); check(closedBy(code, 4409), 'old courier socket closed at once (4409 reassigned)', code); }
  check(!!(await waitFor(custC, m => m.type === 'SESSION_REVOKED')), 'customer told SESSION_REVOKED (old courier data dropped)');
  check((await upgradeStatus(`/live/courier/${C.id}`, ['fayz.live.v1', tokenOf(courier1)])) === 404, 'old courier cannot reconnect to the reassigned order');
  const pubC2 = await client(`/live/courier/${C.id}`, ['fayz.live.v1', tokenOf(courier2)]);
  const ackC2 = await waitFor(pubC2, m => m.type === 'ACK');
  check(ackC2 && ackC2.epoch !== ackC.epoch && ackC2.epoch.startsWith(`${c2id}-`), 'new courier gets a new assignment epoch', JSON.stringify({ old: ackC.epoch, now: ackC2?.epoch }));
  clear(pubC2); pubC2.ws.send(JSON.stringify({ ...JSON.parse(fix()), epoch: ackC.epoch, seq: 1 }));
  check((await waitFor(pubC2, m => m.type === 'REJECT'))?.code === 'EPOCH', 'a delayed message with the old epoch is rejected');

  // cancellation of C → ended, cleaned up
  clear(custC);
  await json(`/admin/orders/${C.id}/status`, { method: 'PATCH', auth: owner, body: { status: 'cancelled' } });
  check((await waitFor(custC, m => m.type === 'DELIVERY_ENDED'))?.reason === 'cancelled' && closedBy(await waitClose(custC), 4410) && closedBy(await waitClose(pubC2), 4410), 'cancellation → DELIVERY_ENDED, all sockets closed');

  // sign-out closes the courier's publishing socket
  const pubB = await client(`/live/courier/${B.id}`, ['fayz.live.v1', tokenOf(courier1)]);
  await waitFor(pubB, m => m.type === 'ACK');
  const c1b = await login(C1.email, C1.password); // second session of courier 1 (the first stays for order A)
  const pubB2 = await client(`/live/courier/${B.id}`, ['fayz.live.v1', tokenOf(c1b)]);
  await waitFor(pubB2, m => m.type === 'ACK');
  await json('/admin/logout', { method: 'POST', auth: c1b });
  check(closedBy(await waitClose(pubB2), 4401), 'courier sign-out closes its live socket (4401)');
  check((await upgradeStatus(`/live/courier/${B.id}`, ['fayz.live.v1', tokenOf(c1b)])) === 401, 'signed-out session cannot reconnect');

  // Android background fixes (HTTP live-fix, flag background_location)
  const bgFix = (auth, id, over = {}) => json(`/courier/deliveries/${id}/live-fix`, { method: 'POST', auth, body: { at: Date.now(), ...along(0.44), acc: 9, speed: 6, heading: 80, ...over } });
  check((await bgFix(courier1, A.id)).status === 404, 'live-fix answers 404 while background_location is off');
  await flag('background_location', true, owner); resetWait: await pause(31_000);
  clear(cust2);
  const bg = await bgFix(courier1, A.id);
  const bgEv = await waitFor(cust2, m => m.type === 'LOCATION_UPDATE');
  check(bg.status === 200 && bgEv?.position && bgEv.progress?.remainingM === null, 'background fix accepted; customer gets the position (ETA minutes cleared — not recomputed natively)', JSON.stringify({ s: bg.status, d: bg.data, p: bgEv?.progress }));
  check((await bgFix(courier2, A.id)).status === 404, 'background fix from a courier not assigned → 404');
  check((await bgFix(courier1, A.id, { lat: 41.70 })).status === 400, 'background fix with an implausible jump → 400');
  check((await json(`/courier/deliveries/${A.id}/live-fix`, { method: 'POST', auth: courier1, body: { at: Date.now(), lat: 41.55, lng: 60.63, acc: 9, speed: null, heading: null, history: [] } })).status === 400, 'background fix rejects extra fields (no history upload)');

  // ETA calibration (aggregated summaries only)
  const sumBody = (over = {}) => ({ profile: 'moto', roadClass: 'mixed', period: 'day', expectedS: 600, actualS: 700, stationaryS: 20, distanceM: 3000, graphVersion: region.graph.version, ...over });
  check((await json('/courier/nav/trip-summary', { method: 'POST', auth: courier1, body: sumBody() })).status === 404, 'trip summaries need eta_calibration (404 while off)');
  await flag('eta_calibration', true, owner);
  check((await json('/courier/nav/trip-summary', { method: 'POST', auth: courier1, body: sumBody() })).data?.counted === true, 'valid trip summary counted');
  check((await json('/courier/nav/trip-summary', { method: 'POST', auth: courier1, body: sumBody({ graphVersion: 'other' }) })).data?.counted === false, 'summary for another graph version not counted');
  check((await json('/courier/nav/trip-summary', { method: 'POST', auth: courier1, body: { ...sumBody(), lat: 41.5 } })).status === 400, 'summary with coordinates rejected (no location in calibration data)');
  const cal = await json('/courier/nav/calibration', { auth: courier1 });
  const f = cal.data?.factors?.['moto|mixed|day'];
  check(f && f.samples === 1 && f.reliable === false && f.factor === 1 && !('sum' in f), 'one sample → factor 1, not reliable; no raw sums exposed', JSON.stringify(cal.data));

  // no D1 location writes
  const extras = await json(`/admin/orders/${A.id}`, { auth: owner });
  check(extras.status === 200 && (extras.data.courierLocation ?? extras.data.extras?.courierLocation ?? null) === null, 'no position written to D1 by live tracking (delivery_locations empty for order A)', JSON.stringify(extras.data?.courierLocation));

  // handover → ended + cleanup
  pubA.ws.send(fix({ p: along(0.98), remainingM: 20 }));
  await act(A.id, 'arrive');
  clear(cust2);
  await act(A.id, 'handover');
  const ended = await waitFor(cust2, m => m.type === 'DELIVERY_ENDED');
  check(ended?.reason === 'handed_over' && ended.position === null, 'handover → DELIVERY_ENDED (tracking stops; confirmation pending is not tracked)', JSON.stringify(ended));
  { const codes = [await waitClose(cust2), await waitClose(pubA), await waitClose(staff), await waitClose(cust)]; check(codes.every(x => x === 4410), 'every socket of the delivery closed (customer, staff, courier)', JSON.stringify(codes)); }
  check((await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: tokA } })).status === 409, 'no new ticket after handover → 409');
  check((await upgradeStatus(`/live/courier/${A.id}`, ['fayz.live.v1', tokenOf(courier1)])) === 404, 'courier cannot publish after handover → 404');
  const after = (await json('/admin/live/couriers', { auth: manager })).data.couriers.find(k => k.id === c1id).deliveries.find(d => d.orderId === A.id);
  check(!after, 'finished delivery no longer in the dispatcher list');
  const confirm = await json(`/orders/${A.id}/confirm-delivery`, { method: 'POST', headers: { Authorization: tokA } });
  check(confirm.status === 200 && confirm.data.stage === 'delivered', 'customer confirmation still works after tracking ended (existing flow)');
  const hist = await json(`/admin/orders/${A.id}`, { auth: owner });
  check(hist.status === 200 && hist.data.order?.status === 'delivered', 'order history correct (delivered)', hist.data?.order?.status);
  // No courier WebSocket while Android publishes over HTTP. Reopening either end must keep the newest fix.
  const bgOrder = await place('+998900000094');
  await json(`/admin/orders/${bgOrder.id}/status`, { method: 'PATCH', auth: owner, body: { status: 'confirmed' } });
  await json(`/admin/orders/${bgOrder.id}/assign`, { method: 'POST', auth: owner, body: { courierId: c1id } });
  for (const step of ['accept', 'pickup', 'depart']) await act(bgOrder.id, step);
  const watchBg = async () => {
    const ticket = (await json(`/orders/${bgOrder.id}/live-ticket`, { method: 'POST', headers: { Authorization: `Order ${bgOrder.accessToken}` } })).data;
    return client(ticket.socket, [ticket.protocol, ticket.ticket]);
  };
  const bgViewer = await watchBg();
  await waitFor(bgViewer, m => m.type === 'SNAPSHOT');
  // 20 s is still live while standing, but delayed while moving. Use observation times, not a wall-clock sleep.
  const firstAt = Date.now() - 20_000;
  const firstBg = await bgFix(courier1, bgOrder.id, { at: firstAt, speed: 0 });
  const liveBg = await waitFor(bgViewer, m => m.type === 'LOCATION_UPDATE');
  const reopened = await watchBg();
  const firstSnap = await waitFor(reopened, m => m.type === 'SNAPSHOT');
  check(firstBg.status === 200 && liveBg?.position?.observedAt === firstAt && liveBg.freshness === 'LIVE' && firstSnap?.position?.observedAt === firstAt && firstSnap.freshness === 'LIVE', 'background-only first fix is live on customer reconnect', JSON.stringify({ event: liveBg?.freshness, snapshot: firstSnap?.freshness }));
  const movingAt = firstAt + 1000;
  const movingBg = await bgFix(courier1, bgOrder.id, { at: movingAt });
  const movingViewer = await watchBg();
  const movingSnap = await waitFor(movingViewer, m => m.type === 'SNAPSHOT');
  check(movingBg.status === 200 && movingSnap?.position?.observedAt === movingAt && movingSnap.freshness === 'DELAYED', 'background reconnect uses the moving delay threshold', movingSnap?.freshness);
  const nextAt = Date.now();
  const nextBg = await bgFix(courier1, bgOrder.id, { at: nextAt });
  const olderBg = await bgFix(courier1, bgOrder.id, { at: firstAt });
  check(olderBg.status === 400 && olderBg.data?.error?.code === 'OUT_OF_ORDER', 'delayed background fix cannot replace a newer unsaved observation', olderBg.status);
  const restart = await client(`/live/courier/${bgOrder.id}`, ['fayz.live.v1', tokenOf(courier1)]);
  const resumed = await waitFor(restart, m => m.type === 'ACK');
  const afterReconnect = await watchBg();
  const nextSnap = await waitFor(afterReconnect, m => m.type === 'SNAPSHOT');
  check(nextBg.status === 200 && resumed?.lastSeq >= nextAt && nextSnap?.position?.observedAt === nextAt, 'courier reconnect preserves the newest background fix and sequence', JSON.stringify({ observed: nextSnap?.position?.observedAt, expected: nextAt, seq: resumed?.lastSeq }));
  for (const c of [bgViewer, reopened, movingViewer, restart, afterReconnect]) c.ws.close();

} catch (e) {
  check(false, 'script completed', e?.stack || e);
} finally {
  try { process.kill(-worker.pid); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  writeFileSync(path.join(OUT, 'phase07-verify.txt'), results.join('\n') + `\n\nPASS ${results.length - failed} · FAIL ${failed}\n`);
  console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
  exitCode = failed ? 1 : 0;
}
process.exit(exitCode);
