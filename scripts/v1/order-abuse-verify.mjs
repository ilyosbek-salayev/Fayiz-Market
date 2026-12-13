// Fayz Market V2.0 Phase 02 — POST /orders abuse protection with the PRODUCTION rules (ENVIRONMENT=production),
// against an ISOLATED local Worker (fresh D1). Production is never contacted.   node scripts/v1/order-abuse-verify.mjs
// Covers: legitimate orders, idempotent duplicates (sequential and simultaneous), failed orders not counted, per-phone
// and per-IP limits with 429 + Retry-After, other customers on a shared IP unaffected, invalid payloads, recovery.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8841), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));

const dir = mkdtempSync(path.join(tmpdir(), 'fayz-abuse-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT), QA_ENVIRONMENT: 'production', QA_OTP_ECHO: '0' }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }

const call = async (p, { method = 'GET', body, auth, ip } = {}) => {
  const headers = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(ip ? { 'CF-Connecting-IP': ip } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) };
  const r = await fetch(API + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, retryAfter: r.headers.get('retry-after'), data: await r.json().catch(() => null) };
};
const token = () => randomBytes(32).toString('hex');
let exitCode = 0;
try {
  const OWNER = { email: 'abuse-owner@example.invalid', password: 'AbuseOwner-2026-check' };
  await call('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = 'Bearer ' + (await call('/admin/login', { method: 'POST', body: OWNER })).data.token;
  const cat = await call('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Sinov', slug: 'sinov' } });
  const prod = await call('/admin/products', { method: 'POST', auth: owner, body: { name: 'Sinov mahsulot', slug: 'sinov-mahsulot', description: 'QA', categoryId: cat.data.id, price: 10000, stock: 500, active: true, featured: false, images: [] } });
  const scarce = await call('/admin/products', { method: 'POST', auth: owner, body: { name: 'Kam qoldiq', slug: 'kam-qoldiq', description: 'QA', categoryId: cat.data.id, price: 10000, stock: 1, active: true, featured: false, images: [] } });
  check(prod.status === 201 && scarce.status === 201, 'setup: owner, category and products created');
  const order = (phone, extra = {}) => ({ customerName: 'Sinov Mijoz', phone, address: 'Toshkent, Chilonzor 1', note: '', items: [{ productId: prod.data.id, quantity: 1 }], orderToken: token(), ...extra });
  const IP_A = '203.0.113.10', IP_B = '203.0.113.20', IP_C = '203.0.113.30';
  const stock = async id => (await call(`/admin/products/${id}`, { auth: owner })).data?.product?.stock;

  // 1. Legitimate orders and idempotent duplicates
  const first = order('+998901000001');
  const a = await call('/orders', { method: 'POST', body: first, ip: IP_A });
  check(a.status === 201, 'legitimate order → 201', a.status + ' ' + JSON.stringify(a.data));
  const again = await call('/orders', { method: 'POST', body: first, ip: IP_A });
  check(again.status === 200 && again.data.order.id === a.data.order.id && again.data.order.duplicate === true, 'same orderToken again → 200 with the same order (idempotent)');
  const sim = order('+998901000002'); const before = await stock(prod.data.id);
  const six = await Promise.all(Array.from({ length: 6 }, () => call('/orders', { method: 'POST', body: sim, ip: IP_A })));
  const ids = new Set(six.filter(r => r.status === 200 || r.status === 201).map(r => r.data.order.id));
  check(six.every(r => r.status === 200 || r.status === 201) && ids.size === 1, '6 simultaneous retries of one checkout → exactly one order, none rate limited', six.map(r => r.status).join(','));
  check(before - (await stock(prod.data.id)) === 1, 'stock decremented once for the simultaneous retries');

  // 2. Failed orders do not use up the customer's limit
  const p3 = '+998901000003';
  for (let i = 0; i < 6; i++) await call('/orders', { method: 'POST', body: order(p3, { items: [{ productId: scarce.data.id, quantity: 5 }] }), ip: IP_B });
  const afterFailures = await call('/orders', { method: 'POST', body: order(p3), ip: IP_B });
  check(afterFailures.status === 201, '6 rejected (out of stock) attempts do not block the next valid order', afterFailures.status);

  // 3. Per-phone limit (5 new orders / 60 s) with 429 + Retry-After; other customers on the same IP keep ordering
  const p4 = '+998901000004'; const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await call('/orders', { method: 'POST', body: order(p4), ip: IP_C })).status);
  check(statuses.slice(0, 5).every(s => s === 201) && statuses[5] === 429, 'per phone: 5 new orders → 201, 6th → 429', statuses.join(','));
  const limited = await call('/orders', { method: 'POST', body: order(p4), ip: IP_C });
  check(limited.status === 429 && limited.data?.error?.code === 'RATE_LIMITED' && Number(limited.retryAfter) >= 1 && Number(limited.retryAfter) <= 60, '429 body code RATE_LIMITED and Retry-After 1–60 s', JSON.stringify(limited));
  const neighbour = await call('/orders', { method: 'POST', body: order('+998901000005'), ip: IP_C });
  check(neighbour.status === 201, 'another customer on the same IP is not blocked by the phone limit');

  // 4. Per-IP limit (30 new orders / 60 s from one IP, many phones) — a NAT shared by many shoppers stays usable
  const ip = '198.51.100.7'; const ipStatuses = [];
  for (let i = 0; i < 31; i++) ipStatuses.push((await call('/orders', { method: 'POST', body: order(`+99890200${String(i).padStart(4, '0')}`), ip })).status);
  check(ipStatuses.slice(0, 30).every(s => s === 201) && ipStatuses[30] === 429, 'per IP: 30 orders from different phones → 201, 31st → 429', ipStatuses.join(','));
  check((await call('/orders', { method: 'POST', body: order('+998903000001'), ip: '198.51.100.8' })).status === 201, 'a different IP is unaffected');

  // 5. Invalid payloads are refused before any limit or database work
  const bad = await call('/orders', { method: 'POST', body: { customerName: 'x', phone: '123', items: [] }, ip: '192.0.2.1' });
  check(bad.status === 400 && bad.data?.error?.code === 'VALIDATION_ERROR', 'invalid payload → 400 VALIDATION_ERROR');
  const junk = await fetch(API + '/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'not json' });
  check(junk.status === 400, 'non-JSON body → 400');
  const huge = await fetch(API + '/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: 'x'.repeat(70_000) }) });
  check(huge.status === 413, 'body over 64 KB → 413');

  // 6. Recovery: after the window the limited phone can order again
  console.log('… waiting 61 s for the rate-limit window to reset');
  await pause(61_000);
  const recovered = await call('/orders', { method: 'POST', body: order(p4), ip: IP_C });
  check(recovered.status === 201, 'after the window the limited phone orders again → 201', recovered.status);
} catch (error) {
  check(false, 'order abuse verification completed', error?.stack || error);
} finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  await pause(500); rmSync(dir, { recursive: true, force: true });
}
const failed = results.filter(r => r.startsWith('FAIL')).length;
console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`);
if (failed) exitCode = 1;
process.exit(exitCode);
