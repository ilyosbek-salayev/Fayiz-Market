// V2.0 Phase 15 — migrations 0012 … newest are applied by hand, one by one, while the LIVE code keeps serving. After every single step the
// live code takes an order, accepts it, cancels another, and the stock stays right: the release may stop at any step.
// Local only, synthetic shop.   LIVE=<checkout of the live commit with node_modules> node scripts/v1/phase15-steps.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { PASSWORD, ROOT, register, startWorker } from '../ops/measure/lib.mjs';

const LIVE = process.env.LIVE; if (!LIVE) { console.error('LIVE=<checkout of the live commit>'); process.exit(2); }
const results = []; const check = (ok, name, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 500)}`); return !!ok; };
const dir = path.join(ROOT, 'apps/api/migrations'), has = new Set(readdirSync(path.join(LIVE, 'apps/api/migrations'))), steps = readdirSync(dir).filter(f => f.endsWith('.sql') && !has.has(f)).sort();
const fileOf = db => path.join(db, execFileSync('bash', ['-c', `cd "${db}" && find . -path "*D1DatabaseObject*" -name "*.sqlite" ! -name "metadata*" | head -1`], { encoding: 'utf8' }).trim()), sqlite = (f, sql) => execFileSync('sqlite3', ['-bail', f], { input: sql, encoding: 'utf8' }).trim();
let w = null, port = 8971, from = ''; const dirs = []; const start = async () => { w = await startWorker({ port: port++, root: LIVE, entry: '', from }); dirs.push(w.dir); }, halt = async () => { process.env.KEEP_DIR = '1'; await w.stop(); delete process.env.KEEP_DIR; from = w.db; w = null; };
const post = (p, body, auth) => w.call(p, { method: 'POST', auth, body });
try {
  await start(); const owner = { email: 'p15s@example.invalid', password: PASSWORD }; await post('/admin/bootstrap', owner); const auth = 'Bearer ' + (await post('/admin/login', owner)).data.token, cat = (await post('/admin/categories', { name: 'Audio', slug: 'audio' }, auth)).data.id, id = (await post('/admin/products', { name: 'Quloqchin', slug: 'quloqchin', description: 'Sinov', categoryId: cat, price: 200_000, stock: 100, active: true, featured: false, images: [] }, auth)).data.id, me = await register(w, '+998901230819', 'Ali Sinov'); let left = 100, total = 0;
  const day = async label => {
    const order = async () => (await post('/orders', { customerName: 'Ali Sinov', phone: me.phone, address: 'Urganch, 1-uy', note: '', items: [{ productId: id, quantity: 1 }], paymentMethod: 'cash' }, me.auth)), set = (o, status) => w.call(`/admin/orders/${o.id}/status`, { method: 'PATCH', auth, body: { status } });
    const a = await order(), b = await order(), x = a.data?.order, y = b.data?.order; if (!x || !y) return check(false, label, [a.status, a.data, b.status]); const s = [(await set(x, 'confirmed')).status, (await set(y, 'cancelled')).status]; left -= 1; total += 2;
    const stock = (await w.call('/products/quloqchin')).data.product.stock, list = (await w.call('/admin/orders?page=1', { auth })), mine = (await w.call('/customer/orders', { auth: me.auth })).data.orders; check(w.health.schema.ok && s.every(v => v === 200) && stock === left && list.data.total === total && mine[0].status === 'cancelled' && mine[1].status === 'confirmed', label, { s, stock, left, total: list.data.total, schema: w.health.schema });
  };
  await day('live code, today’s schema: order, accept, cancel'); await halt();
  for (const f of steps) { const file = fileOf(from); sqlite(file, `${readFileSync(path.join(dir, f), 'utf8')}\nINSERT INTO d1_migrations(name) VALUES('${f}');`); const sound = sqlite(file, 'PRAGMA integrity_check; PRAGMA foreign_key_check;'); if (sound !== 'ok') check(false, `${f}: the database is sound`, sound); await start(); await day(`after ${f.slice(0, 4)}: the live code sells, accepts and cancels, sessions stay`); await halt(); }
  w = await startWorker({ port: port++, entry: '', from }); dirs.push(w.dir); const shop = (await w.call('/admin/orders?page=1', { auth })).data.total === total, j = w.sql('SELECT (SELECT SUM(stock) FROM products) AS shelf,(SELECT SUM(available) FROM stock_movements) AS journal')[0]; check(w.health.schema.ok && shop && j.shelf === left && j.journal === left, 'the new code starts on that database: all orders, shelf = journal', { j, left, total, schema: w.health.schema });
} catch (e) { check(false, 'script completed', String(e?.stack || e)); } finally { await w?.stop(); for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
const failed = results.filter(x => !x).length; console.log(`PASS ${results.length - failed} · FAIL ${failed}`); process.exit(failed ? 1 : 0);
