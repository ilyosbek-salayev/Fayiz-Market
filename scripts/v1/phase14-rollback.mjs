// V2.0 Phase 14 — going forward and back on an ISOLATED local D1: a shop made by the PREVIOUS code (git archive of ROLLBACK_COMMIT,
// default 956dca3) gets migration 0017, the new Worker works on it, the previous Worker works on the new schema, the new indexes are
// dropped under the new Worker and come back. Orders, money and stock stay the same on the way.   node scripts/v1/phase14-rollback.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PASSWORD, startWorker } from '../ops/measure/lib.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), OLD = process.env.ROLLBACK_COMMIT || '956dca3', dir = mkdtempSync(path.join(tmpdir(), 'fayz-p14rb-')), old = path.join(dir, 'old'); mkdirSync(old);
const results = []; const check = (ok, name, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' — ' + JSON.stringify(detail).slice(0, 500)}`); }, same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
execFileSync('bash', ['-c', `git -C "${ROOT}" archive ${OLD} apps/api packages package.json tsconfig.base.json | tar -x -C "${old}"`]); mkdirSync(path.join(old, 'node_modules/@fayz'), { recursive: true });
for (const e of readdirSync(path.join(ROOT, 'node_modules'))) if (e !== '@fayz') symlinkSync(path.join(ROOT, 'node_modules', e), path.join(old, 'node_modules', e)); symlinkSync(path.join(old, 'packages/shared'), path.join(old, 'node_modules/@fayz/shared'));
mkdirSync(path.join(old, 'scripts/deploy-qa'), { recursive: true }); execFileSync('cp', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(old, 'scripts/deploy-qa/')]);
const PORT = Number(process.env.QA_PORT || 8949); let w, dirs = [];
/** Stops the running Worker and starts `root` on a copy of its database (the copy of the step before stays untouched). */
const next = async (root, change = '') => { const from = w?.db; if (w) { process.env.KEEP_DIR = '1'; await w.stop(); delete process.env.KEEP_DIR; } const n = await startWorker({ port: PORT, root, from, entry: '' }); if (from) dirs.push(n.dir); else dirs = [n.dir]; w = n; if (change) w.sqlFile(change); return n; };
const COUNT = "SELECT (SELECT COUNT(*) FROM orders) AS orders,(SELECT SUM(total) FROM orders) AS total,(SELECT COUNT(*) FROM order_items) AS items,(SELECT SUM(amount) FROM payments) AS paid,(SELECT SUM(stock) FROM products) AS stock,(SELECT COUNT(*) FROM order_events) AS events,(SELECT COUNT(*) FROM sessions) AS sessions,(SELECT COUNT(*) FROM customer_sessions) AS customers";
const INDEXES = ['idx_product_images_product', 'idx_products_newest', 'idx_notifications_created', 'idx_deliveries_courier_updated', 'idx_orders_created', 'idx_orders_paid_at', 'idx_payments_created', 'idx_customers_created'], have = () => w.sql(`SELECT name FROM sqlite_master WHERE type='index' AND name IN (${INDEXES.map(x => `'${x}'`).join(',')})`).length;
try {
  await next(old); check(w.health.schema.ok && w.health.schema.applied < '0017', `previous code (${OLD}) on its own schema ${w.health.schema.applied}`, w.health.schema);
  const who = { email: 'p14rb@example.invalid', password: PASSWORD }, post = (p, body, auth) => w.call(p, { method: 'POST', auth, body }); await post('/admin/bootstrap', who); const owner = 'Bearer ' + (await post('/admin/login', who)).data.token, o = { auth: owner };
  const cat = (await post('/admin/categories', { name: 'Sinov', slug: 'sinov' }, owner)).data.id, P = []; for (let i = 0; i < 30; i++) P.push((await post('/admin/products', { name: 'Mahsulot ' + i, slug: 'm-' + i, description: '', categoryId: cat, price: 10_000 + i * 1000, stock: 50, active: true, featured: false, images: [`https://example.invalid/${i}.png`] }, owner)).data.id);
  const otp = await post('/auth/otp', { phone: '+998905000001', purpose: 'login' }), ali = 'Customer ' + (await post('/auth/phone/login', { phone: '+998905000001', code: otp.data.devCode, name: 'Ali Sinov' })).data.token;
  const buy = async i => (await post('/orders', { customerName: 'Ali Sinov', phone: '+998905000001', address: 'Toshkent, 1-uy', note: '', items: [{ productId: P[i], quantity: 1 }], paymentMethod: 'cash' }, ali)).data.order, pay = (id, amount) => post(`/admin/orders/${id}/payments`, { amount, method: 'cash', reference: '', note: '' }, owner);
  const a = await buy(1), b = await buy(2); check((await pay(a.id, a.total)).status < 300 && b, 'before: two orders, one of them paid');
  const view = async () => { const l = (await w.call('/products?limit=50')).data, m = (await w.call('/customer/orders', { auth: ali })).data.orders, s = (await w.call('/admin/reports/summary', o)).data; return { list: l.products.map(x => [x.id, x.price, x.stock, x.images]), total: l.total, mine: m.map(x => [x.id, x.total, x.status, x.items.length]), orders: s.orders, paid: s.payments.received_total, daily: s.daily, stock: [s.inventory.products, s.inventory.units] }; };
  const v0 = await view(), c0 = w.sql(COUNT)[0];

  await next(ROOT); check(w.health.schema.applied === '0017_read_paths.sql' && w.health.schema.ok && have() === INDEXES.length, 'new code: schema 0017, its eight indexes', w.health.schema); check(same(w.sql(COUNT)[0], c0), 'the migration changed no row', [c0, w.sql(COUNT)[0]]); check(same(await view(), v0), 'catalogue, «Buyurtmalarim» and the dashboard show the same as before', [v0, await view()]);
  check((await w.call('/admin/me', o)).status === 200, 'nobody is signed out'); const c = await buy(3); check(c?.id && (await pay(b.id, b.total)).status < 300, 'new code: a new order, a payment for an old one'); const v1 = await view(), c1 = w.sql(COUNT)[0];

  await next(old); check(w.health.schema.ok && w.health.schema.applied === '0017_read_paths.sql', `back: previous code (${OLD}) is healthy on the new schema`, w.health.schema); check(same(w.sql(COUNT)[0], c1) && same(await view(), v1), 'back: nothing lost, the same figures'); const d = await buy(4); check(d?.id && (await w.call(`/admin/orders/${d.id}/status`, { method: 'PATCH', auth: owner, body: { status: 'confirmed' } })).status === 200, 'back: an order is placed and confirmed'); const v2 = await view(), c2 = w.sql(COUNT)[0];

  await next(ROOT, INDEXES.map(x => `DROP INDEX ${x};`).join('\n')); check(have() === 0 && w.health.schema.ok && same(await view(), v2) && same(w.sql(COUNT)[0], c2), 'the eight indexes dropped: the new code gives the same answers (only slower)', [have(), v2, await view()]); check((await buy(5))?.id, 'without the indexes: an order is placed');
  const { readFileSync } = await import('node:fs'); w.sqlFile(readFileSync(path.join(ROOT, 'apps/api/migrations/0017_read_paths.sql'), 'utf8')); w.sqlFile(readFileSync(path.join(ROOT, 'apps/api/migrations/0017_read_paths.sql'), 'utf8')); check(have() === INDEXES.length && w.sql('SELECT COUNT(*) AS n FROM orders')[0].n === c2.orders + 1, 'the indexes are back; applying the file twice is harmless');
} catch (e) { check(false, 'script completed', String(e?.stack || e)); } finally { await w?.stop(); for (const d of [...dirs, dir]) rmSync(d, { recursive: true, force: true }); }
const failed = results.filter(x => !x).length; console.log(`PASS ${results.length - failed} · FAIL ${failed}`); process.exit(failed ? 1 : 0);
