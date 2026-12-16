// V2.0 Phase 10 — migration and rollback rehearsal on an ISOLATED local D1: a shop that already works on the PREVIOUS code and
// schema (git archive of ROLLBACK_COMMIT, default 93d145e) gets migration 0014, then the previous Worker runs on it, then the
// new one again. The journal must agree with the stock after every step.      node scripts/v1/phase10-rollback.mjs
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), OLD = process.env.ROLLBACK_COMMIT || '93d145e';
const PORT = Number(process.env.QA_PORT || 8894), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`); console.log(results.at(-1)); };
const alive = () => fetch(API + '/health').then(r => r.json(), () => null), pause = ms => new Promise(r => setTimeout(r, ms));
if (await alive()) { console.error(`Port ${PORT} is in use`); process.exit(2); }
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p10rb-')), db = path.join(dir, 'db'), old = path.join(dir, 'old'); mkdirSync(old); mkdirSync(db);
execFileSync('bash', ['-c', `git -C "${ROOT}" archive ${OLD} apps/api packages package.json tsconfig.base.json | tar -x -C "${old}"`]);
// Third-party modules are shared; the workspace package must be the OLD one.
mkdirSync(path.join(old, 'node_modules/@fayz'), { recursive: true });
for (const e of readdirSync(path.join(ROOT, 'node_modules'))) if (e !== '@fayz') symlinkSync(path.join(ROOT, 'node_modules', e), path.join(old, 'node_modules', e));
symlinkSync(path.join(old, 'packages/shared'), path.join(old, 'node_modules/@fayz/shared'));
const migrate = root => execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'fayz-market', '--local', '--persist-to', db], { cwd: path.join(root, 'apps/api'), env: { ...process.env, CI: '1' }, stdio: 'ignore' });
let worker;
const start = async root => { worker = spawn('npx', ['wrangler', 'dev', '--local', '--ip', '127.0.0.1', '--port', String(PORT), '--inspector-port', '0', '--persist-to', db, ...['ENVIRONMENT:development', 'OTP_DEV_ECHO:1', 'BOOTSTRAP_SECRET:qa-bootstrap', `PUBLIC_BASE_URL:${API}`, `APP_ORIGIN:${API}`, 'FEATURE_PREVIEW:promotions,loyalty,crm,inventory'].flatMap(v => ['--var', v])], { cwd: path.join(root, 'apps/api'), stdio: 'ignore', detached: true }); for (let i = 0; i < 120; i++) { const h = await alive(); if (h) return h; await pause(500); } throw new Error('Worker did not start'); };
const stop = async () => { try { process.kill(-worker.pid); } catch { /* gone */ } for (let i = 0; i < 40 && await alive(); i++) await pause(250); };
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, data: await r.json().catch(() => null) }; };
const sql = command => JSON.parse(execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market', '--local', '--persist-to', db, '--json', '--command', command], { cwd: path.join(ROOT, 'apps/api'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))[0].results;
let code = 1;
try {
  // ---------- A working shop before Phase 10 ----------
  migrate(old); let h = await start(old); check(h.schema.ok && h.schema.applied < '0014', `previous Worker (${OLD}) on its own schema ${h.schema.applied}`, h.schema);
  const who = { email: 'p10rb@example.invalid', password: 'Phase10Rollback-2026' }; await call('/admin/bootstrap', 'POST', who); const owner = 'Bearer ' + (await call('/admin/login', 'POST', who)).data.token;
  await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'free' }, owner);
  const cat = (await call('/admin/categories', 'POST', { name: 'Sinov', slug: 'sinov' }, owner)).data.id, base = { description: '', categoryId: cat, price: 100000, active: true, featured: false, images: [] }, v = (c, stock) => ({ options: { Rang: c }, price: 100000, comparePrice: 0, stock, image: '', active: true });
  const simple = (await call('/admin/products', 'POST', { ...base, name: 'Oddiy', slug: 'oddiy', stock: 50 }, owner)).data.id, shirt = (await call('/admin/products', 'POST', { ...base, name: 'Koʻylak', slug: 'koylak', stock: 0, options: [{ name: 'Rang', values: ['Qora', 'Oq', 'Koʻk'] }], variants: [v('Qora', 10), v('Oq', 6), v('Koʻk', 4)] }, owner)).data.id;
  const variants = async () => Object.fromEntries((await call(`/admin/products/${shirt}`, 'GET', undefined, owner)).data.product.variants.map(x => [x.label, x])), V = await variants();
  let n = 0; const buy = async items => (await call('/orders', 'POST', { customerName: 'Sinov Mijoz', phone: '+9989012300' + String(10 + n++), address: 'Toshkent, 1-uy', note: '', items })).data.order, to = async (id, ...list) => { for (const s of list) await call(`/admin/orders/${id}/status`, 'PATCH', { status: s }, owner); };
  const mix = [{ productId: simple, quantity: 3 }, { productId: shirt, variantId: V.Qora.id, quantity: 2 }], fresh = await buy(mix), shipped = await buy(mix), done = await buy(mix), gone = await buy(mix); await to(shipped.id, 'confirmed', 'preparing', 'shipped'); await to(done.id, 'confirmed', 'preparing', 'shipped', 'delivered'); await to(gone.id, 'cancelled');
  await call(`/admin/products/${simple}/adjust-stock`, 'POST', { delta: -1, reason: 'Eski tuzatish' }, owner);
  const numbers = async () => [(await call('/products/oddiy')).data.product.stock, ...Object.values(await variants()).map(x => x.stock)].join(); const was = await numbers(); check(was === '40,4,6,4', 'shop before the migration: 40 simple, 4 / 6 / 4 by variant', was); await stop();

  // ---------- Migration on real data ----------
  const rowsBefore = sql('SELECT (SELECT COUNT(*) FROM orders) AS o,(SELECT COUNT(*) FROM order_items) AS i,(SELECT COUNT(*) FROM inventory_adjustments) AS a,(SELECT SUM(stock) FROM products) AS p,(SELECT SUM(stock) FROM product_variants) AS v')[0]; migrate(ROOT);
  const rowsAfter = sql('SELECT (SELECT COUNT(*) FROM orders) AS o,(SELECT COUNT(*) FROM order_items) AS i,(SELECT COUNT(*) FROM inventory_adjustments) AS a,(SELECT SUM(stock) FROM products) AS p,(SELECT SUM(stock) FROM product_variants) AS v')[0]; check(JSON.stringify(rowsBefore) === JSON.stringify(rowsAfter), 'migration 0014 changes no existing row and no stock', { rowsBefore, rowsAfter });
  h = await start(ROOT); check(h.schema.applied === '0014_inventory.sql' && h.schema.ok, 'new Worker on 0014', h.schema); await call('/admin/features/inventory', 'PUT', { enabled: true }, owner); const rec = async () => (await call('/admin/inventory/reconcile', 'GET', undefined, owner)).data, unit = async (p, x = 0) => (await call(`/admin/inventory/items/${p}/${x}`, 'GET', undefined, owner)).data.item;
  let r = await rec(); const s0 = await unit(simple), q0 = await unit(shirt, V.Qora.id); check(r.ok && await numbers() === was && s0.reserved === 6 && s0.away === 3 && q0.reserved === 4, 'the journal starts from the real stock and the open orders', { r, s0, q0 });
  await to(fresh.id, 'cancelled'); await to(shipped.id, 'delivered'); r = await rec(); check(r.ok && await numbers() === '43,6,6,4', 'orders made before the migration are cancelled and delivered correctly after it', r);
  const draft = (await call('/admin/inventory/receipts', 'POST', { receivedOn: '2026-12-16', requestId: '7b0c1b0e-6f2a-4a57-9b39-2a4f8d0f1a11', items: [{ productId: simple, quantity: 7, unitCost: 60000 }] }, owner)).data.receipt; await call(`/admin/inventory/receipts/${draft.id}/post`, 'POST', { version: 1 }, owner); await stop();

  // ---------- The previous Worker on the new schema ----------
  h = await start(old); check(h.schema.applied === '0014_inventory.sql' && h.schema.ok, `previous Worker (${OLD}) is healthy on the new schema`, h.schema); check((await call('/admin/inventory/items', 'GET', undefined, owner)).status === 404 && await numbers() === '50,6,6,4', 'previous Worker: no warehouse screen, the same stock including the receipt', await numbers());
  const a = await buy(mix), b = await buy(mix); await to(a.id, 'cancelled'); await to(a.id, 'cancelled'); await to(b.id, 'confirmed', 'preparing', 'shipped', 'delivered'); await call(`/admin/products/${shirt}/adjust-stock`, 'POST', { delta: 2, reason: 'Eski ilova', variantId: V.Oq.id }, owner); check(a?.id && b?.id && await numbers() === '47,4,8,4', 'previous Worker: checkout, repeated cancel, delivery and quick stock edit work', await numbers());
  const full = (await call(`/admin/products/${shirt}`, 'GET', undefined, owner)).data.product, keep = full.variants.filter(x => x.label !== 'Koʻk').map(({ label, ...x }) => x); const del = await call(`/admin/products/${shirt}`, 'PUT', { ...base, name: 'Koʻylak', slug: 'koylak', stock: 0, options: [{ name: 'Rang', values: ['Qora', 'Oq'] }], variants: keep }, owner); check(del.status === 200 && !(await variants())['Koʻk'], 'previous Worker: deleting an unused variant still works', del.data); await stop();

  await start(ROOT); r = await rec(); const m = sql('SELECT kind,COUNT(*) AS n FROM stock_movements GROUP BY kind ORDER BY kind'); check(r.ok, 'back on the new Worker: everything the old code did is in the journal and agrees with the stock', { r, m });
  check((await call('/admin/inventory/receipts/' + draft.id, 'GET', undefined, owner)).data.items[0].unitCost === 60000 && m.find(x => x.kind === 'REMOVED')?.n === 1, 'documents survived both switches; the deleted variant left the journal openly', m);
} catch (e) { check(false, 'script completed', String(e?.stack || e)); }
finally { await stop(); rmSync(dir, { recursive: true, force: true }); const failed = results.filter(r => r.startsWith('FAIL')).length; console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); code = failed ? 1 : 0; }
process.exit(code);
