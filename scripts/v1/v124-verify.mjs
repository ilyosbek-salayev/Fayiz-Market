// Fayz Market 1.2.4 — server checks for realtime orders, the order badge, push routing and payment confirmation.
// ISOLATED local Worker (fresh D1) + a local mock of Google OAuth and FCM HTTP v1 (MOCK push — not real FCM).
// Production is never contacted.  node scripts/v1/v124-verify.mjs
import { createServer } from 'node:http';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8821), MOCK_PORT = Number(process.env.QA_MOCK_PORT || 8822);
const API = `http://127.0.0.1:${PORT}`, MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const RESULTS = path.join(ROOT, process.env.RESULTS || 'docs/v1/evidence/v1.2.4/api-verify.txt');
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const info = (name, detail) => { results.push(`INFO ${name} — ${detail}`); console.log(results.at(-1)); };
const pause = ms => new Promise(r => setTimeout(r, ms));

// ---------- mock Google OAuth + FCM (generated key, never real) ----------
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = { type: 'service_account', project_id: 'fayz-qa-mock', client_email: 'fcm@fayz-qa-mock.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const fcm = [];
const b64 = s => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const mock = createServer(async (req, res) => {
  const chunks = []; for await (const ch of req) chunks.push(ch); const raw = Buffer.concat(chunks).toString();
  const json = (s, b) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
  if (req.url === '/google-oauth/token') {
    const [h, c, sig] = (new URLSearchParams(raw).get('assertion') || '').split('.');
    const ok = !!sig && createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, b64(sig));
    return ok ? json(200, { access_token: 'mock-access', expires_in: 3600 }) : json(400, { error: 'invalid_grant' });
  }
  if (/^\/fcm\/v1\/projects\/[^/]+\/messages:send$/.test(req.url)) {
    if (req.headers.authorization !== 'Bearer mock-access') return json(401, {});
    const m = JSON.parse(raw).message; fcm.push({ at: Date.now(), ...m });
    if (m.token.startsWith('dead-')) return json(404, { error: { status: 'NOT_FOUND', message: 'Requested entity was not found.' } });
    return json(200, { name: `projects/x/messages/${fcm.length}` });
  }
  json(404, {});
});
await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---------- isolated Worker ----------
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-v124-'));
const envFile = path.join(dir, 'providers.env');
writeFileSync(envFile, `DEV_MOCK_PROVIDERS=${MOCK}\nFCM_SERVICE_ACCOUNT='${JSON.stringify(account)}'\n`, { mode: 0o600 });
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT), QA_ENV_FILE: envFile }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }

const call = async (p, { method = 'GET', body, auth, headers = {} } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async (email, password) => { const r = await call('/admin/login', { method: 'POST', body: { email, password } }); return r.data?.token ? { token: r.data.token, auth: 'Bearer ' + r.data.token } : null; };
/** A dashboard connection: WebSocket with the session token as subprotocol; records every message with its time. */
function connect(token) {
  return new Promise(resolve => {
    const got = []; let ws;
    try { ws = new WebSocket(`ws://127.0.0.1:${PORT}/admin/realtime`, ['fayz.v1', token]); } catch (e) { return resolve({ ok: false, error: String(e), got, close() {} }); }
    const done = ok => resolve({ ok, protocol: ws.protocol, got, ws, close: () => { try { ws.close(); } catch { /* closed */ } } });
    ws.addEventListener('open', () => done(true), { once: true });
    ws.addEventListener('error', () => done(false), { once: true });
    ws.addEventListener('message', e => got.push({ at: Date.now(), data: String(e.data) }));
    setTimeout(() => done(false), 8000);
  });
}
const waitFor = async (fn, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await pause(100); } return false; };

const OWNER = { email: 'v124-owner@example.invalid', password: 'V124Owner-2026-check' };
const MANAGER = { email: 'v124-manager@example.invalid', password: 'V124Manager-2026-check' };
const COURIER = { email: 'v124-courier@example.invalid', password: 'V124Courier-2026-check' };
let exitCode = 0;
try {
  await call('/admin/bootstrap', { method: 'POST', body: OWNER });
  const ownerA = await login(OWNER.email, OWNER.password), ownerB = await login(OWNER.email, OWNER.password); // two devices of one account
  await call('/admin/users', { method: 'POST', auth: ownerA.auth, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  await call('/admin/users', { method: 'POST', auth: ownerA.auth, body: { ...COURIER, role: 'courier', name: 'Kuryer', phone: '+998901112233' } });
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(COURIER.email, COURIER.password);
  const cat = (await call('/admin/categories', { method: 'POST', auth: ownerA.auth, body: { name: 'Soatlar', slug: 'soatlar' } })).data.id;
  const product = (await call('/admin/products', { method: 'POST', auth: ownerA.auth, body: { name: 'Klassik soat', slug: 'klassik-soat', description: '', categoryId: cat, price: 245000, stock: 50, active: true, featured: true, images: [] } })).data.id;
  await call('/admin/payment-settings', { method: 'PUT', auth: ownerA.auth, body: { cash: true, cardTerminal: true, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'fixed', deliveryFee: 15000, deliveryFreeFrom: 0 } });
  const order = async (extra = {}) => (await call('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: product, quantity: 1 }], ...extra } })).data.order;

  // ---------- realtime transport ----------
  const wsA = await connect(ownerA.token), wsB = await connect(ownerB.token), wsBad = await connect('f'.repeat(64));
  check(wsA.ok && wsA.protocol === 'fayz.v1', 'realtime: dashboard WebSocket opens with the session token as subprotocol', JSON.stringify({ ok: wsA.ok, protocol: wsA.protocol }));
  check(!wsBad.ok, 'realtime: an unknown session token is refused');
  const sync = async who => (await call('/admin/sync', { auth: who.auth })).data;
  const before = await sync(ownerA);
  check(before && typeof before.version === 'number' && before.counters && 'pending' in before.counters && 'unread' in before.counters, 'sync: version + pending/unread counters from the server', JSON.stringify(before));
  const t0 = Date.now(); const o1 = await order();
  const pinged = await waitFor(() => wsA.got.length > 0 && wsB.got.length > 0, 5000);
  const latency = pinged ? Math.max(wsA.got[0].at, wsB.got[0].at) - t0 : -1;
  check(pinged, 'realtime: a new order reaches every open dashboard of the account (both devices)', JSON.stringify({ a: wsA.got.length, b: wsB.got.length }));
  info('realtime latency (order created → dashboards signalled, local)', `${latency} ms`);
  check(wsA.got.every(m => !/Sinov|\+998|Chilonzor/.test(m.data)), 'realtime: signals carry no customer data (dashboards fetch it with their own session)');
  const after = await sync(ownerA);
  check(after.version > before.version && after.counters.pending === before.counters.pending + 1 && after.counters.unread === before.counters.unread + 1, 'sync: new order → version, pending and unread +1', JSON.stringify({ before: before.counters, after: after.counters }));
  // ---------- read state across devices ----------
  wsB.got.length = 0;
  let r = await call(`/admin/orders/${o1.id}/view`, { method: 'POST', auth: ownerA.auth });
  const bAfter = await sync(ownerB);
  check(r.status === 200 && bAfter.counters.unread === after.counters.unread - 1 && bAfter.counters.pending === after.counters.pending, 'badge: viewing the order on device A clears «unread» on device B; «pending» stays until confirmation', JSON.stringify({ status: r.status, counters: bAfter.counters }));
  check(await waitFor(() => wsB.got.length > 0, 4000), 'realtime: device B is told to refresh after device A viewed the order');
  const mSync = await sync(manager);
  check(mSync.counters.unread === after.counters.unread, 'badge: «unread» is per person — the manager has not seen the order yet', JSON.stringify(mSync.counters));
  r = await call(`/admin/orders/${o1.id}/view`, { method: 'POST', auth: courier.auth });
  const cSync = await sync(courier);
  check(r.status === 403 && cSync && !('pending' in (cSync.counters || {})), 'roles: a courier cannot mark shop orders and gets only courier counters', JSON.stringify({ status: r.status, counters: cSync?.counters }));
  await call(`/admin/orders/${o1.id}/status`, { method: 'PATCH', auth: ownerA.auth, body: { status: 'confirmed' } });
  check((await sync(ownerA)).counters.pending === after.counters.pending - 1, 'badge: confirming the order removes it from «pending»');
  // ---------- notification text ----------
  const feed = (await call('/admin/notifications?after=0', { auth: ownerA.auth })).data.notifications.find(n => n.orderId === o1.id && n.kind === 'new_order');
  check(feed?.title === 'Yangi buyurtma!' && feed.body.startsWith("Fayz Market'ga yangi buyurtma kelib tushdi.") && !/Sinov|\+998|Chilonzor/.test(feed.title + feed.body), 'notification: «Yangi buyurtma!» / «Fayz Market\'ga yangi buyurtma kelib tushdi.», no customer data', JSON.stringify(feed));
  // ---------- push routing (MOCK FCM) ----------
  const reg = (who, token) => call('/admin/push-token', { method: 'POST', auth: who.auth, body: { token, platform: 'android' } });
  const staleToken = 'stale-owner-a-' + 'x'.repeat(30);
  await reg(ownerA, staleToken);
  await call('/admin/push-token', { method: 'POST', auth: ownerA.auth, body: { token: 'owner-phone-a-' + 'x'.repeat(30), previousToken: staleToken, platform: 'android' } });
  await reg(ownerB, 'owner-phone-b-' + 'x'.repeat(30));
  await reg(manager, 'manager-phone-' + 'x'.repeat(30)); await reg(courier, 'courier-phone-' + 'x'.repeat(30));
  await reg(manager, 'dead-manager-old-' + 'x'.repeat(30));
  await call('/admin/push-token', { method: 'POST', auth: manager.auth, body: { token: 'manager-phone-' + 'x'.repeat(30), previousToken: 'owner-phone-a-' + 'x'.repeat(30), platform: 'android' } });
  fcm.length = 0; const o2 = await order();
  await waitFor(() => fcm.length >= 4, 6000); await pause(800);
  const to = fcm.map(m => m.token.split('-').slice(0, 3).join('-'));
  check(to.includes('owner-phone-a') && to.includes('owner-phone-b') && to.some(t => t.startsWith('manager-phone')), 'push (mock FCM): new order goes to every staff device — two owner phones and the manager', JSON.stringify(to));
  check(fcm.some(m => m.token === 'owner-phone-a-' + 'x'.repeat(30)), 'push (mock FCM): token rotation cannot delete another principal device');
  check(!fcm.some(m => m.token === staleToken), 'push (mock FCM): authenticated token rotation retires the previous token');
  check(!fcm.some(m => m.token.startsWith('courier-')), 'push (mock FCM): a courier never gets shop-order pushes');
  const msg = fcm.find(m => m.token.startsWith('owner-phone-a'));
  check(!!msg && !msg.notification && msg.data?.kind === 'new_order' && msg.data?.orderId === String(o2.id) && /^\d+$/.test(msg.data?.notificationId || '') && msg.android?.priority === 'high', 'push (mock FCM): data message (app builds the lock-screen-safe notification), high priority, order id + notification id', JSON.stringify(msg));
  const perToken = {}; for (const m of fcm.filter(m => m.data?.orderId === String(o2.id))) perToken[m.token] = (perToken[m.token] || 0) + 1;
  check(Object.values(perToken).every(n => n === 1), 'push (mock FCM): each device gets the notification exactly once', JSON.stringify(perToken));
  fcm.length = 0; await order(); await waitFor(() => fcm.length >= 3, 6000); await pause(800);
  check(!fcm.some(m => m.token.startsWith('dead-')), 'push (mock FCM): a token FCM reported as unregistered is removed and not used again', JSON.stringify(fcm.map(m => m.token.slice(0, 20))));
  await call('/admin/logout', { method: 'POST', auth: ownerB.auth });
  fcm.length = 0; await order(); await waitFor(() => fcm.length >= 2, 6000); await pause(800);
  check(fcm.some(m => m.token.startsWith('owner-phone-a')) && !fcm.some(m => m.token.startsWith('owner-phone-b')), 'push (mock FCM): after «Hisobdan chiqish» on phone B, phone B gets no more pushes; phone A still does', JSON.stringify(fcm.map(m => m.token.slice(0, 14))));
  // ---------- payment confirmation ----------
  const o3 = await order(); await call(`/admin/orders/${o3.id}/status`, { method: 'PATCH', auth: ownerA.auth, body: { status: 'confirmed' } });
  r = await call(`/admin/orders/${o3.id}/payment/confirm`, { method: 'POST', auth: courier.auth, body: {} });
  const r2 = await call(`/admin/orders/${o3.id}/payment/confirm`, { method: 'POST', body: {} });
  check(r.status === 403 && r2.status === 401, 'payment: a courier (403) and an anonymous caller (401) cannot confirm a payment', `${r.status} ${r2.status}`);
  const [c1, c2] = await Promise.all([call(`/admin/orders/${o3.id}/payment/confirm`, { method: 'POST', auth: ownerA.auth, body: {} }), call(`/admin/orders/${o3.id}/payment/confirm`, { method: 'POST', auth: manager.auth, body: {} })]);
  let full = (await call(`/admin/orders/${o3.id}`, { auth: ownerA.auth })).data;
  check([c1.status, c2.status].every(s => s === 200) && full.order.paymentStatus === 'paid' && full.payments.length === 1 && full.payments[0].amount === o3.total, 'payment: two simultaneous «To‘lovni tasdiqlash» → paid once, one ledger row for the whole total', JSON.stringify({ s: [c1.status, c2.status], status: full.order.paymentStatus, rows: full.payments.map(p => p.amount) }));
  r = await call(`/admin/orders/${o3.id}/payment/confirm`, { method: 'POST', auth: ownerA.auth, body: {} });
  full = (await call(`/admin/orders/${o3.id}`, { auth: ownerA.auth })).data;
  check(r.status === 200 && r.data?.alreadyPaid === true && full.payments.length === 1, 'payment: pressing again is harmless (already paid, no second ledger row)', JSON.stringify(r.data));
  check(full.order.status === 'confirmed', 'payment: confirming the payment does not change the order status (separate state)', full.order.status);
  check(Array.isArray(full.events) && full.events.some(e => e.event === 'payment_confirmed'), 'payment: order history records the confirmation', JSON.stringify(full.events?.map(e => e.event)));
  const who = (await call('/admin/audit', { auth: ownerA.auth })).data?.entries?.find(e => e.action === 'payment.confirm' && e.target === `order:${o3.id}`);
  check(!!who && !!who.email && !!who.createdAt, 'payment: audit log keeps who confirmed and when', JSON.stringify(who));
  const cust = (await call(`/orders/${o3.id}`, { headers: { Authorization: `Order ${o3.accessToken}` } })).data;
  check(cust?.order?.payment?.status === 'paid' || cust?.order?.paymentStatus === 'paid', 'payment: the customer’s order view shows «paid» (server state)', JSON.stringify(cust?.order?.payment || cust));
  await call('/admin/payment-settings', { method: 'PUT', auth: ownerA.auth, body: { cash: true, cardTerminal: true, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'quote', deliveryFee: 0, deliveryFreeFrom: 0 } });
  const o4 = await order();
  r = await call(`/admin/orders/${o4.id}/payment/confirm`, { method: 'POST', auth: ownerA.auth, body: {} });
  check(r.status === 409 && r.data?.error?.code === 'DELIVERY_FEE_PENDING', 'payment: cannot confirm while the courier fee is still «Operator aniqlaydi» (total not final)', JSON.stringify(r));
  // Remaining balance and duplicate receipt integrity, with synthetic orders only.
  await call('/admin/payment-settings', { method: 'PUT', auth: ownerA.auth, body: { cash: true, cardTerminal: true, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'fixed', deliveryFee: 15000, deliveryFreeFrom: 0 } });
  const partial = await order();
  await call(`/admin/orders/${partial.id}/payments`, { method: 'POST', auth: ownerA.auth, body: { amount: 10000, method: 'cash', reference: '', note: 'synthetic partial' } });
  r = await call(`/admin/orders/${partial.id}/payment/confirm`, { method: 'POST', auth: manager.auth, body: {} });
  const settled = (await call(`/admin/orders/${partial.id}`, { auth: ownerA.auth })).data;
  check(r.status === 200 && settled.order.paymentStatus === 'paid' && settled.payments.length === 2 && settled.payments.reduce((n,p) => n+p.amount,0) === partial.total, 'payment: partial payment then confirmation records only the exact remainder');
  const terminalA = await order({ paymentMethod: 'card_terminal' }), terminalB = await order({ paymentMethod: 'card_terminal' });
  const receipt = { reference: 'RC124-SYNTHETIC-RECEIPT' };
  const receiptA = await call(`/admin/orders/${terminalA.id}/payment/confirm`, { method: 'POST', auth: ownerA.auth, body: receipt });
  const receiptB = await call(`/admin/orders/${terminalB.id}/payment/confirm`, { method: 'POST', auth: manager.auth, body: receipt });
  const rejected = (await call(`/admin/orders/${terminalB.id}`, { auth: ownerA.auth })).data;
  check(receiptA.status === 200 && receiptB.status === 409 && rejected.payments.length === 0 && rejected.order.paymentStatus === 'pending', 'payment: one terminal receipt cannot pay two orders; rejected batch leaves no ledger row');
  const cancelled = await order(); await call(`/admin/orders/${cancelled.id}/status`, { method: 'PATCH', auth: ownerA.auth, body: { status: 'cancelled' } });
  r = await call(`/admin/orders/${cancelled.id}/payment/confirm`, { method: 'POST', auth: ownerA.auth, body: {} });
  check(r.status === 409 && (await call(`/admin/orders/${cancelled.id}`, { auth: ownerA.auth })).data.payments.length === 0, 'payment: cancelled order cannot be paid by confirmation');
  wsA.close(); wsB.close();
} catch (error) {
  check(false, 'v1.2.4 verify completed', String(error?.stack || error));
} finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  mock.close(); rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  mkdirSync(path.dirname(RESULTS), { recursive: true });
  writeFileSync(RESULTS, `Fayz Market 1.2.4 — server checks. Isolated local Worker; push = MOCK FCM (not real Firebase).\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  exitCode = n('FAIL') ? 1 : 0;
  process.exit(exitCode);
}
