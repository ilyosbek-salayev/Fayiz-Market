// Fayz Market V2.0 Phase 07 — BOUNDED live-delivery check on the ISOLATED STAGING Worker over the real network
// (≈ 150 requests): WebSocket auth, real latency p50/p95, close codes 4408/4409/4410/4401 seen by a real client,
// cleanup after handover. Refuses any host but staging. Creates synthetic QA accounts/orders in the STAGING D1 only;
// QA admins are deactivated at the end. Never touches production.
//   node scripts/v1/phase07-staging.mjs
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { webcrypto } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { loadNav } from '../maps/navlib.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const API = 'https://fayz-market-api-staging.ilyosbeksalayev240.workers.dev', WS = API.replace(/^https/, 'wss');
if (!/fayz-market-api-staging\./.test(API) || /fayz-market-api\.ilyos/.test(API)) throw new Error('staging only');
const ACCOUNT = '8c9b943ebbbb7bcff4386e624c4482ca';
const cwd = path.join(ROOT, 'apps/api');
if (!execFileSync('npx', ['wrangler', 'whoami'], { cwd, encoding: 'utf8' }).includes(ACCOUNT)) throw new Error('wrong Cloudflare account');
const OUT = path.join(ROOT, 'artifacts/reports/phase07'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const json = async (p, { method = 'GET', body, auth, headers = {} } = {}) => { const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const login = async (email, password) => 'Bearer ' + (await json('/admin/login', { method: 'POST', body: { email, password } })).data?.token;
const flag = (k, enabled, auth) => json(`/admin/features/${k}`, { method: 'PUT', auth, body: { enabled } });
function client(p, protocols) {
  return new Promise(resolve => {
    const ws = new WebSocket(WS + p, protocols); const c = { ws, msgs: [], closed: null, waiters: [] };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { m = e.data; } if (m && typeof m === 'object') m._rx = Date.now(); c.msgs.push(m); c.waiters = c.waiters.filter(w => !w(m)); };
    ws.onclose = e => { c.closed = e.code; c.waiters.forEach(w => w(null)); };
    ws.onopen = () => resolve(c); ws.onerror = () => { if (ws.readyState !== 1) resolve({ ...c, failed: true }); };
  });
}
const waitFor = (c, pred, ms = 8000) => new Promise(resolve => { const f = c.msgs.find(m => m && pred(m)); if (f) return resolve(f); const t = setTimeout(() => resolve(null), ms); c.waiters.push(m => { if (m === null || pred(m)) { clearTimeout(t); resolve(m); return true; } return false; }); });
const diag = c => `code=${c.closed} readyState=${c.ws.readyState} msgs=${c.msgs.map(m => m?.type || m).join(',')}`;
// Exact code from the close event or the server's explicit CLOSE message; also records whether the TCP close completed.
const waitClose = async (c, ms = 8000) => { const code = () => c.closed ?? c.msgs.find(m => m && m.type === 'CLOSE')?.code ?? null; for (let i = 0; i < ms / 100 && code() === null; i++) await pause(100); return code(); };
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function passwordHash(password) { // same scheme as apps/api/src/password.ts (PBKDF2-SHA256, 100 000 iterations)
  const salt = hex(webcrypto.getRandomValues(new Uint8Array(32)));
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100_000 }, key, 256);
  return `${salt}:100000:${hex(bits)}`;
}
const stamp = Date.now().toString(36);
const OWNER = { email: `qa-p07-owner-${stamp}@example.invalid`, password: randomBytes(18).toString('base64url') };
const C1 = { email: `qa-p07-c1-${stamp}@example.invalid`, password: randomBytes(18).toString('base64url') }, C2 = { email: `qa-p07-c2-${stamp}@example.invalid`, password: randomBytes(18).toString('base64url') };
let owner = null; const made = [];
try {
  // Synthetic QA owner in the STAGING D1 (password generated now, kept in memory only).
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market-staging', '--remote', '--config', 'wrangler.staging.toml', '--command', `INSERT INTO admins(email,password_hash,role,name) VALUES('${OWNER.email}','${await passwordHash(OWNER.password)}','owner','QA Phase 07')`], { cwd, stdio: 'ignore' });
  owner = await login(OWNER.email, OWNER.password);
  check(owner.length > 20, 'staging QA owner signs in (synthetic account, staging D1 only)');
  const c1id = (await json('/admin/users', { method: 'POST', auth: owner, body: { ...C1, role: 'courier', name: 'QA Kuryer 1', phone: '+998900000071' } })).data.id;
  const c2id = (await json('/admin/users', { method: 'POST', auth: owner, body: { ...C2, role: 'courier', name: 'QA Kuryer 2', phone: '+998900000072' } })).data.id;
  made.push(c1id, c2id);
  const courier1 = await login(C1.email, C1.password);
  for (const k of ['map_engine', 'navigation', 'navigation_eta', 'route_sync', 'live_delivery', 'courier_management', 'background_location', 'multi_stop_delivery', 'delivery_notifications', 'eta_calibration']) { const r = await flag(k, true, owner); if (process.env.DIAG) console.log('  [diag] flag', k, r.status, JSON.stringify(r.data)); }
  const feats = (await json('/admin/features', { auth: owner })).data.features;
  check(feats.find(f => f.key === 'live_delivery')?.enabled === true, 'staging: live_delivery on (preview list)', JSON.stringify(feats.find(f => f.key === 'live_delivery')));
  await pause(31_000);
  const cat = (await json('/admin/categories', { method: 'POST', auth: owner, body: { name: `QA P07 ${stamp}`, slug: `qa-p07-${stamp}` } })).data.id;
  const productBody = { name: `QA kabel ${stamp}`, slug: `qa-kabel-${stamp}`, description: 'QA Phase 07 staging', categoryId: cat, price: 1000, stock: 10, active: true, featured: false, images: [] };
  const pid = (await json('/admin/products', { method: 'POST', auth: owner, body: productBody })).data.id;
  const place = async phone => (await json('/orders', { method: 'POST', body: { customerName: 'QA Mijoz', phone, address: 'Urganch, QA sinov manzili', note: 'QA Phase 07 staging', items: [{ productId: pid, quantity: 1 }], location: { lat: 41.5432, lng: 60.6201 } } })).data?.order;
  const A = await place('+998900000081'), B = await place('+998900000082');
  check(!!A?.id && !!B?.id, 'two synthetic staging orders', JSON.stringify(A)?.slice(0, 120));
  for (const o of [A, B]) { await json(`/admin/orders/${o.id}/status`, { method: 'PATCH', auth: owner, body: { status: 'confirmed' } }); await json(`/admin/orders/${o.id}/assign`, { method: 'POST', auth: owner, body: { courierId: c1id } }); }
  const act = async (id, a, auth = courier1) => { const v = (await json(`/courier/deliveries/${id}`, { auth })).data.delivery.version; return json(`/courier/deliveries/${id}/${a}`, { method: 'POST', auth, body: { version: v } }); };
  await act(A.id, 'accept'); await act(B.id, 'accept'); await act(A.id, 'pickup'); await act(A.id, 'depart');
  const t = (await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: `Order ${A.accessToken}` } })).data;
  const cust = await client(`/live/watch/${A.id}`, ['fayz.live.v1', t.ticket]);
  check(!cust.failed && !!(await waitFor(cust, m => m.type === 'SNAPSHOT')), 'customer socket on staging → SNAPSHOT');
  let pub = await client(`/live/courier/${A.id}`, ['fayz.live.v1', courier1.slice(7)]);
  const ack = await waitFor(pub, m => m.type === 'ACK');
  check(!!ack, 'courier socket on staging → ACK');
  // real-network latency: courier → Cloudflare → customer (same machine, two connections)
  const lat = []; let seq = 0;
  for (let i = 0; i < 20; i++) {
    await pause(1100); cust.msgs.length = 0; const t0 = Date.now();
    pub.ws.send(JSON.stringify({ v: 1, t: 'fix', seq: ++seq, epoch: ack.epoch, at: Date.now(), lat: 41.5506 - i * 0.00004, lng: 60.6335 - i * 0.00004, acc: 8, speed: 5, heading: 225, moving: true, matched: null, routeVersion: 0, remainingM: 1800 - i * 10, etaAt: Date.now() + 360_000, etaLowS: 300, etaHighS: 480, confidence: 'medium', routeStatus: 'UNAVAILABLE', activeStop: true }));
    const m = await waitFor(cust, x => x.type === 'LOCATION_UPDATE'); if (m) lat.push(m._rx - t0);
  }
  lat.sort((a, b) => a - b); const q = p => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];
  check(lat.length === 20, `staging: 20/20 fixes delivered; latency p50 ${q(0.5)} ms, p95 ${q(0.95)} ms (courier→Cloudflare→customer, one machine, home internet)`, lat.length);
  writeFileSync(path.join(OUT, 'latency-staging.json'), JSON.stringify({ samples: lat.length, p50: q(0.5), p95: q(0.95), max: lat.at(-1), env: 'staging Worker over the public internet; both clients on the developer Mac (Uzbekistan home network)', at: new Date().toISOString() }, null, 1));
  // ---------- module evidence (12 Phase 07 modules, bounded) ----------
  const ev = {};
  // time-based seq like the real app (the background live-fix uses Date.now() too)
  const lastFix = (over = {}) => JSON.stringify({ v: 1, t: 'fix', seq: (seq = Math.max(seq + 1, Date.now())), epoch: ack.epoch, at: Date.now(), lat: 41.5498, lng: 60.6327, acc: 8, speed: 5, heading: 225, moving: true, matched: null, routeVersion: 0, remainingM: 1700, etaAt: Date.now() + 340_000, etaLowS: 280, etaHighS: 450, confidence: 'medium', routeStatus: 'UNAVAILABLE', activeStop: true, ...over });
  // 1 GPS validation over the real network
  pub.msgs.length = 0; pub.ws.send(lastFix({ lat: 41.62, at: Date.now() }));
  ev.gpsJumpRejected = (await waitFor(pub, m => m.type === 'REJECT'))?.code;
  check(ev.gpsJumpRejected === 'JUMP', 'M1 GPS: implausible jump rejected on staging', ev.gpsJumpRejected);
  // 2 route sync with the staging graph (same version the courier follows)
  const man = await (await fetch(API + '/maps/v1/manifest.json')).json(), g = man.regions[0].graph;
  const gzr = gunzipSync(Buffer.from(await (await fetch(`${API}/maps/v1/${g.path}`)).arrayBuffer()));
  const nav = await loadNav(), graph = nav.deserializeGraph(gzr.buffer.slice(gzr.byteOffset, gzr.byteOffset + gzr.byteLength));
  const rr = new nav.Router(graph).route({ lat: 41.5506, lng: 60.6335 }, { lat: 41.5432, lng: 60.6201 }, { profile: 'moto', maxSnapM: 150 }).route;
  cust.msgs.length = 0;
  const rs = await json(`/courier/deliveries/${A.id}/route-sync`, { method: 'POST', auth: courier1, body: { v: 1, routeId: `qa-${stamp}`, version: 1, profile: 'moto', leg: 'to_customer', mapVersion: man.regions[0].version, graphVersion: g.version, overlayVersion: '0', polyline: nav.encodePolyline(rr.geometry), distanceM: rr.distanceM, durationS: rr.durationS, etaAt: new Date(Date.now() + rr.durationS * 1000).toISOString(), etaLowS: Math.round(rr.durationS * 0.8), etaHighS: Math.round(rr.durationS * 1.3), confidence: 'medium', createdAt: new Date().toISOString(), observedAt: new Date().toISOString(), status: 'ROUTE_READY' } });
  const ru = await waitFor(cust, m => m.type === 'ROUTE_UPDATE');
  ev.route = { status: rs.status, version: ru?.route?.version, graph: ru?.route?.graphVersion, bytes: ru ? JSON.stringify(ru).length : null };
  check(rs.status === 200 && ru?.route?.version === 1 && ru.route.graphVersion === g.version, 'M2 route sync: staging graph route validated and pushed to the customer (same version)', JSON.stringify(ev.route));
  // 3 ETA relay (device-computed values reach the customer unchanged)
  cust.msgs.length = 0; pub.ws.send(lastFix({ routeVersion: 1, routeStatus: 'ROUTE_READY', remainingM: 1650 }));
  const eu = await waitFor(cust, m => m.type === 'ETA_UPDATE' || m.type === 'LOCATION_UPDATE');
  check(eu?.progress?.routeVersion === 1 && eu.progress.remainingM === 1650 && eu.progress.etaLowS === 280, 'M3 ETA: courier ETA interval + remaining distance relayed with the route version', JSON.stringify(eu?.progress));
  // 4 background fix endpoint (server side; the Android service itself needs a phone)
  cust.msgs.length = 0;
  const bg = await json(`/courier/deliveries/${A.id}/live-fix`, { method: 'POST', auth: courier1, body: { at: Date.now(), lat: 41.5496, lng: 60.6325, acc: 9, speed: 5, heading: 225 } });
  const bgEv = await waitFor(cust, m => m.type === 'LOCATION_UPDATE');
  check(bg.status === 200 && bgEv?.position && bgEv.progress?.remainingM === null, 'M4 background: live-fix accepted on staging and relayed (ETA minutes cleared)', JSON.stringify({ s: bg.status, p: bgEv?.progress?.remainingM }));
  // 5 notifications: staff notice on accept (de-dup is unit-tested; device push needs FCM on a phone)
  const notes = await json('/admin/notifications', { auth: owner });
  ev.noticeKinds = [...new Set((notes.data?.notifications || notes.data?.items || []).map(n => n.kind))];
  check(ev.noticeKinds.includes('courier_accepted'), 'M5 notifications: staff «kuryer qabul qildi» notice created on staging', JSON.stringify(ev.noticeKinds));
  // 6 + 7 courier management / dispatcher (a normal foreground fix first: background fixes clear ETA minutes)
  pub.ws.send(lastFix({ routeVersion: 1, routeStatus: 'ROUTE_READY' })); await waitFor(cust, m => m.type === 'LOCATION_UPDATE' && m.progress?.remainingM === 1700);
  await json('/courier/availability', { method: 'PUT', auth: courier1, body: { status: 'busy' } });
  const disp = await json('/admin/live/couriers', { auth: owner });
  const k1 = disp.data?.couriers?.find(k => k.id === c1id), dA = k1?.deliveries?.find(d => d.orderId === A.id);
  check(disp.status === 200 && k1?.availability === 'busy', 'M6 courier management: availability visible to staff', JSON.stringify({ s: disp.status, a: k1?.availability }));
  check(dA?.live?.connected === true && dA.live.position && dA.live.remainingM != null, 'M7 dispatcher: live summary (position, freshness, remaining) for the active delivery', JSON.stringify(dA?.live)?.slice(0, 200));
  // 8 multi-stop: order + privacy of the other customer
  const stops = await json(`/admin/couriers/${c1id}/stops`, { method: 'PUT', auth: owner, body: { orderIds: [A.id, B.id] } });
  cust.msgs.length = 0; pub.ws.send(lastFix({ routeVersion: 1, routeStatus: 'ROUTE_READY', activeStop: false }));
  const other = await waitFor(cust, m => m.type === 'LOCATION_UPDATE' || m.type === 'ETA_UPDATE');
  check(stops.status === 200 && other?.position === null && other.waitingOtherStop === true && other.progress === null, 'M8 multi-stop: stop order saved; customer of a non-current stop gets no position/ETA', JSON.stringify({ s: stops.status, p: other?.position, w: other?.waitingOtherStop }));
  pub.ws.send(lastFix({ routeVersion: 1, routeStatus: 'ROUTE_READY' }));
  // 10 calibration (synthetic summary; field calibration not tested)
  const ts = await json('/courier/nav/trip-summary', { method: 'POST', auth: courier1, body: { profile: 'moto', roadClass: 'mixed', period: 'day', expectedS: 600, actualS: 690, stationaryS: 30, distanceM: 2500, graphVersion: g.version } });
  const cal = await json('/courier/nav/calibration', { auth: courier1 });
  check(ts.data?.counted === true && cal.data?.factors?.['moto|mixed|day']?.reliable === false, 'M10 calibration: summary aggregated on staging; 1 sample → not reliable (factor unused)', JSON.stringify({ ts: ts.data, f: cal.data?.factors?.['moto|mixed|day'] }));
  // 11 offline recovery: courier drops → SIGNAL_STALE; customer reconnects → SNAPSHOT with last position + route
  cust.msgs.length = 0; pub.ws.close(); 
  const st = await waitFor(cust, m => m.type === 'SIGNAL_STALE');
  const t2 = (await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: `Order ${A.accessToken}` } })).data;
  const cust2 = await client(`/live/watch/${A.id}`, ['fayz.live.v1', t2.ticket]);
  const snap = await waitFor(cust2, m => m.type === 'SNAPSHOT');
  check(st?.reason === 'courier_offline' && snap?.position && snap.route?.version === 1 && snap.freshness === 'OFFLINE', 'M11 offline recovery: stale signal on disconnect; reconnect restores last position, route v1, honest OFFLINE', JSON.stringify({ r: st?.reason, f: snap?.freshness, route: snap?.route?.version }));
  const pubR = await client(`/live/courier/${A.id}`, ['fayz.live.v1', courier1.slice(7)]);
  const ackR = await waitFor(pubR, m => m.type === 'ACK');
  check(ackR?.lastSeq > 0 && ackR.routeVersion === 1, 'M11 courier reconnect: ACK restores last accepted seq and route version (no history upload)', JSON.stringify(ackR));
  // 12 security negatives on staging
  const neg = { watchNoUpgrade: (await fetch(`${API}/live/watch/${A.id}`)).status,
    ticketOtherOrder: (await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: `Order ${B.accessToken}` } })).status,
    ticketNoAuth: (await json(`/orders/${A.id}/live-ticket`, { method: 'POST' })).status,
    courierDispatcher: (await json('/admin/live/couriers', { auth: courier1 })).status,
    otherCourierFix: (await json(`/courier/deliveries/${A.id}/live-fix`, { method: 'POST', auth: await login(C2.email, C2.password), body: { at: Date.now(), lat: 41.55, lng: 60.63, acc: 9, speed: 1, heading: 0 } })).status };
  check(neg.ticketOtherOrder === 404 && neg.ticketNoAuth === 401 && neg.courierDispatcher === 403 && neg.otherCourierFix === 404 && neg.watchNoUpgrade === 426, 'M12 security: cross-order ticket, no auth, courier→dispatcher, foreign courier fix all refused on staging', JSON.stringify(neg));
  cust2.ws.close();
  writeFileSync(path.join(OUT, 'staging-modules.json'), JSON.stringify({ at: new Date().toISOString(), ...ev, neg }, null, 1));
  pub = pubR; // keep the reconnected publisher for the close-code checks below

  // 4408: second connection replaces the first
  const pub2 = await client(`/live/courier/${A.id}`, ['fayz.live.v1', courier1.slice(7)]); await waitFor(pub2, m => m.type === 'ACK');
  check(await waitClose(pub) === 4408, 'close code 4408 (replaced) observed by a real client', pub.closed);
  // 4409: reassignment of B (accepted)
  const pubB = await client(`/live/courier/${B.id}`, ['fayz.live.v1', courier1.slice(7)]); await waitFor(pubB, m => m.type === 'ACK');
  const ra = await json(`/admin/orders/${B.id}/assign`, { method: 'POST', auth: owner, body: { courierId: c2id } }); if (process.env.DIAG) console.log('  [diag] reassign', ra.status, JSON.stringify(ra.data));
  { const r = await json(`/admin/orders/${B.id}`, { auth: owner }); check(await waitClose(pubB) === 4409, 'close code 4409 (reassigned) observed', diag(pubB) + ' delivery=' + JSON.stringify(r.data?.delivery?.courierId)); }
  // 4401: sign-out of a second courier-1 session
  const c1b = await login(C1.email, C1.password);
  const pubB2 = await client(`/live/courier/${A.id}`, ['fayz.live.v1', c1b.slice(7)]); await waitFor(pubB2, m => m.type === 'ACK');
  await json('/admin/logout', { method: 'POST', auth: c1b });
  check(await waitClose(pubB2) === 4401, 'close code 4401 (signed out) observed', diag(pubB2));
  // 4410: handover ends tracking
  await act(A.id, 'arrive');
  const custEnd = await client(`/live/watch/${A.id}`, ['fayz.live.v1', (await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: `Order ${A.accessToken}` } })).data.ticket]);
  await waitFor(custEnd, m => m.type === 'SNAPSHOT');
  await act(A.id, 'handover');
  check(!!(await waitFor(custEnd, m => m.type === 'DELIVERY_ENDED')) && await waitClose(custEnd) === 4410, 'handover → DELIVERY_ENDED and close code 4410 observed', diag(custEnd));
  check((await json(`/orders/${A.id}/live-ticket`, { method: 'POST', headers: { Authorization: `Order ${A.accessToken}` } })).status === 409, 'no ticket after handover (staging)');
  await pause(3000);
  const tcp = { replaced4408: pub.closed, reassigned4409: pubB.closed, signedOut4401: pubB2.closed, ended4410: custEnd.closed };
  console.log('  [evidence] close event code seen by the client (null = TCP close not completed; the CLOSE message carried the code):', JSON.stringify(tcp));
  writeFileSync(path.join(OUT, 'staging-close-events.json'), JSON.stringify({ at: new Date().toISOString(), tcp }, null, 1));
  await json(`/admin/orders/${B.id}/status`, { method: 'PATCH', auth: owner, body: { status: 'cancelled' } });
  await json(`/admin/products/${pid}`, { method: 'PUT', auth: owner, body: { ...productBody, active: false } }); // hidden again
} catch (e) {
  check(false, 'script completed', e?.stack || e);
} finally {
  // Deactivate the synthetic QA accounts (rows stay for the orders' history in staging).
  try { for (const id of made) await json(`/admin/users/${id}`, { method: 'PATCH', auth: owner, body: { active: false } }); } catch { /* */ }
  try { execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market-staging', '--remote', '--config', 'wrangler.staging.toml', '--command', `UPDATE admins SET active=0 WHERE email='${OWNER.email}'`], { cwd, stdio: 'ignore' }); } catch { /* */ }
  const failed = results.filter(r => r.startsWith('FAIL')).length;
  writeFileSync(path.join(OUT, 'phase07-staging.txt'), results.join('\n') + `\n\nPASS ${results.length - failed} · FAIL ${failed}\n`);
  console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
  process.exit(failed ? 1 : 0);
}
