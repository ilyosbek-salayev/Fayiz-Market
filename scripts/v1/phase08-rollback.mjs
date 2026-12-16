// V2.0 Phase 08 — rollback rehearsal on an ISOLATED local D1: the PREVIOUS Worker code (git archive of ROLLBACK_COMMIT,
// default c917b0c) runs on the database that already has migration 0012 and commerce data; then the new code again.
//   node scripts/v1/phase08-rollback.mjs
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), OLD = process.env.ROLLBACK_COMMIT || 'c917b0c';
const PORT = Number(process.env.QA_PORT || 8874), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`); console.log(results.at(-1)); };
const alive = () => fetch(API + '/health').then(r => r.json(), () => null), pause = ms => new Promise(r => setTimeout(r, ms));
if (await alive()) { console.error(`Port ${PORT} is in use`); process.exit(2); }
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p08rb-')), db = path.join(dir, 'db'), old = path.join(dir, 'old'); mkdirSync(old); mkdirSync(db);
execFileSync('bash', ['-c', `git -C "${ROOT}" archive ${OLD} apps/api packages package.json tsconfig.base.json | tar -x -C "${old}"`]);
// Third-party modules are shared; the workspace package must be the OLD one.
mkdirSync(path.join(old, 'node_modules/@fayz'), { recursive: true });
for (const e of readdirSync(path.join(ROOT, 'node_modules'))) if (e !== '@fayz') symlinkSync(path.join(ROOT, 'node_modules', e), path.join(old, 'node_modules', e));
symlinkSync(path.join(old, 'packages/shared'), path.join(old, 'node_modules/@fayz/shared'));
const migrate = () => execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'fayz-market', '--local', '--persist-to', db], { cwd: path.join(ROOT, 'apps/api'), env: { ...process.env, CI: '1' }, stdio: 'ignore' });
let worker;
const start = async root => { worker = spawn('npx', ['wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', '0', '--persist-to', db, ...['ENVIRONMENT:development', 'OTP_DEV_ECHO:1', 'BOOTSTRAP_SECRET:qa-bootstrap', `PUBLIC_BASE_URL:${API}`, `APP_ORIGIN:${API}`, 'FEATURE_PREVIEW:promotions,loyalty'].flatMap(v => ['--var', v])], { cwd: path.join(root, 'apps/api'), stdio: 'ignore', detached: true }); for (let i = 0; i < 120; i++) { const h = await alive(); if (h) return h; await pause(500); } throw new Error('Worker did not start'); };
const stop = async () => { try { process.kill(-worker.pid); } catch { /* gone */ } for (let i = 0; i < 40 && await alive(); i++) await pause(250); };
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
let code = 1;
try {
  migrate(); let h = await start(ROOT); check(h.schema.required >= '0012_commerce_engine.sql' && h.schema.ok, 'new Worker on 0012 or newer');
  const who = { email: 'p08rb@example.invalid', password: 'Phase08Rollback-2026' }; await call('/admin/bootstrap', 'POST', who); const owner = 'Bearer ' + (await call('/admin/login', 'POST', who)).data.token;
  await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'free' }, owner);
  for (const f of ['promotions', 'loyalty']) await call('/admin/features/' + f, 'PUT', { enabled: true }, owner);
  await call('/admin/commerce/policy', 'PUT', { approved: false, baseVersion: 0, config: { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [] } } }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Sinov', slug: 'sinov' }, owner)).data.id, pid = (await call('/admin/products', 'POST', { name: 'Mahsulot', slug: 'mahsulot', description: '', categoryId: cat, price: 100000, stock: 50, active: true, featured: false, images: [] }, owner)).data.id;
  const promo = (await call('/admin/promotions', 'POST', { name: 'Oʻn foiz', kind: 'percent', stackable: true, rules: { value: 1000, scope: { type: 'all', ids: [] } } }, owner)).data.promotion; await call(`/admin/promotions/${promo.id}/state`, 'POST', { action: 'enable', version: 1 }, owner);
  const phone = '+998901230077', otp = (await call('/auth/otp', 'POST', { phone, purpose: 'register' })).data.devCode, reg = (await call('/auth/register', 'POST', { phone, code: otp, password: 'Mijoz-parol-2026', name: 'Sinov Mijoz' })).data, me = 'Customer ' + reg.token;
  await call(`/admin/loyalty/customers/${reg.customer.id}/adjust`, 'POST', { points: 20000, reason: 'Sinov uchun', requestId: randomUUID() }, owner);
  const items = [{ productId: pid, quantity: 1 }], base = { customerName: 'Sinov Mijoz', phone, address: 'Toshkent, 1-uy', note: '', items };
  const buy = async () => { const q = (await call('/pricing/quote', 'POST', { items, phone, bonusPoints: 5000 }, me)).data.quote; return (await call('/orders', 'POST', { ...base, pricing: { quote: q.quote, bonusPoints: 5000 } }, me)).data.order; };
  const a = await buy(), b = await buy(); check(a.total === 85000 && b.total === 85000, 'two orders with a promotion and points (85 000 each)');
  await stop();

  h = await start(old); check(h.schema.required === '0011_analytics.sql' && h.schema.applied >= '0012_commerce_engine.sql' && h.schema.ok, `previous Worker (${OLD}) is healthy on the new schema`, h.schema);
  const plain = await call('/orders', 'POST', base, me); check(plain.status === 201 && plain.data.order.total === 100000, 'previous Worker: ordinary checkout works at the full price', plain.data);
  check((await call('/orders/' + a.id, 'GET', undefined, me)).data.order.total === 85000, 'previous Worker: a discounted order keeps its total');
  const status = (id, s) => call(`/admin/orders/${id}/status`, 'PATCH', { status: s }, owner); check((await status(a.id, 'cancelled')).status === 200, 'previous Worker: cancels a discounted order');
  for (const s of ['confirmed', 'preparing', 'shipped', 'delivered']) await status(b.id, s);
  const paid = await call(`/admin/orders/${b.id}/payment/confirm`, 'POST', {}, owner); check(paid.data.amount === 85000, 'previous Worker: takes exactly the discounted sum as payment', paid.data); await stop();

  await start(ROOT); const l = (await call('/customer/loyalty', 'GET', undefined, me)).data.loyalty;
  check(l.balance === 20000 - 5000 + 850, 'back on the new Worker: cancelled points returned and earned points added while the old code ran', l.balance);
  const p = (await call('/admin/promotions/' + promo.id, 'GET', undefined, owner)).data; check(p.promotion.uses === 1 && p.history.length === 2, 'promotion uses and history survived both switches', p.promotion);
  check((await call('/orders/' + a.id, 'GET', undefined, me)).data.order.pricing.promotions.length === 1, 'price snapshots survived both switches');
} catch (e) { check(false, 'script completed', String(e?.stack || e)); }
finally { await stop(); rmSync(dir, { recursive: true, force: true }); const failed = results.filter(r => r.startsWith('FAIL')).length; console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); code = failed ? 1 : 0; }
process.exit(code);
