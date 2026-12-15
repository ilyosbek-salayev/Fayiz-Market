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
  for (const k of ['map_engine', 'navigation', 'navigation_eta', 'route_sync', 'live_delivery', 'courier_management']) { const r = await flag(k, true, owner); if (process.env.DIAG) console.log('  [diag] flag', k, r.status, JSON.stringify(r.data)); }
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
  const pub = await client(`/live/courier/${A.id}`, ['fayz.live.v1', courier1.slice(7)]);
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
