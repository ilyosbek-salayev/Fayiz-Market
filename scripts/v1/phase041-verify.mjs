// Fayz Market V2.0 Phase 04.1 — admin product search/filter/sort, bulk show/hide/featured, quick price, order
// search/sort and the summary fields (today, low/out of stock) against an ISOLATED local Worker (fresh D1).
// Production is never contacted.   node scripts/v1/phase041-verify.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8861), API = `http://127.0.0.1:${PORT}`;
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p041-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }
const call = async (p, { method = 'GET', body, auth } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
};
const login = async (email, password) => 'Bearer ' + (await call('/admin/login', { method: 'POST', body: { email, password } })).data?.token;
const names = r => (r.data?.products || []).map(p => p.name);
let exitCode = 0;
try {
  const OWNER = { email: 'p041-owner@example.invalid', password: 'Phase041Owner-2026-check' };
  const MANAGER = { email: 'p041-manager@example.invalid', password: 'Phase041Manager-2026-check' };
  const COURIER = { email: 'p041-courier@example.invalid', password: 'Phase041Courier-2026-check' };
  await call('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...COURIER, role: 'courier', name: 'Kuryer', phone: '+998901112233' } });
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(COURIER.email, COURIER.password);

  const cat = (await call('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Kabellar', slug: 'kabellar' } })).data.id;
  const add = async (name, slug, price, stock, extra = {}) => (await call('/admin/products', { method: 'POST', auth: owner, body: { name, slug, description: '', categoryId: cat, price, stock, active: true, featured: false, images: [], ...extra } })).data?.id;
  const usb = await add('USB-C kabel', 'usb-c', 59000, 50), light = await add('Lightning 100%_kabel', 'lightning', 49000, 3);
  const zero = await add('Zaryadlovchi', 'zaryad', 99000, 0), hidden = await add('Eski quloqchin', 'eski', 10000, 9, { active: false });
  const variant = await add('Gʻilof', 'gilof', 30000, 0, { options: [{ name: 'Rang', values: ['Qora', 'Oq'] }], variants: [{ options: { Rang: 'Qora' }, price: 30000, comparePrice: 0, stock: 2, image: '', active: true }, { options: { Rang: 'Oq' }, price: 32000, comparePrice: 0, stock: 0, image: '', active: true }] });
  check([usb, light, zero, hidden, variant].every(Boolean), 'fixtures: five products created', JSON.stringify([usb, light, zero, hidden, variant]));

  // Unchanged contract without parameters.
  const all = await call('/admin/products', { auth: owner });
  check(all.status === 200 && all.data.total === 5 && all.data.products[0].id === variant, 'GET /admin/products without params: all 5, newest first (unchanged)', JSON.stringify(names(all)));
  // Search
  check(names(await call('/admin/products?q=usb', { auth: owner })).join() === 'USB-C kabel', 'q=usb finds by name (case-insensitive)');
  check(names(await call('/admin/products?q=lightning', { auth: owner })).join() === 'Lightning 100%_kabel', 'q matches the slug');
  const pct = await call('/admin/products?q=' + encodeURIComponent('100%_'), { auth: owner });
  check(names(pct).join() === 'Lightning 100%_kabel', 'q with % and _ is literal (escaped)', JSON.stringify(names(pct)));
  check(names(await call('/admin/products?q=' + usb, { auth: owner })).includes('USB-C kabel'), 'numeric q also matches the product id');
  // Filters
  check(names(await call('/admin/products?filter=hidden', { auth: owner })).join() === 'Eski quloqchin', 'filter=hidden: only hidden products');
  const low = names(await call('/admin/products?filter=low', { auth: owner }));
  check(low.length === 2 && low.includes('Lightning 100%_kabel') && low.includes('Gʻilof'), 'filter=low: active products with 1–5 units (variant stock summed)', JSON.stringify(low));
  check(names(await call('/admin/products?filter=out', { auth: owner })).join() === 'Zaryadlovchi', 'filter=out: active products with 0 units');
  check((await call('/admin/products?filter=nope', { auth: owner })).status === 400, 'unknown filter → 400');
  check((await call('/admin/products?sort=nope', { auth: owner })).status === 400, 'unknown sort → 400');
  const byStock = names(await call('/admin/products?sort=stock&filter=active', { auth: owner }));
  check(byStock[0] === 'Zaryadlovchi' && byStock.at(-1) === 'USB-C kabel', 'sort=stock: fewest units first', JSON.stringify(byStock));
  check(names(await call('/admin/products?sort=name', { auth: owner }))[0] === 'Eski quloqchin', 'sort=name: alphabetical');
  const count = await call('/admin/products?filter=low&limit=1', { auth: owner });
  check(count.data.total === 2 && count.data.products.length === 1, 'total counts the filtered set, not the page');

  // Bulk
  check((await call('/admin/products/bulk', { method: 'POST', auth: courier, body: { ids: [usb], action: 'hide' } })).status === 403, 'courier cannot use bulk → 403');
  check((await call('/admin/products/bulk', { method: 'POST', auth: owner, body: { ids: [], action: 'hide' } })).status === 400, 'bulk with no ids → 400');
  check((await call('/admin/products/bulk', { method: 'POST', auth: owner, body: { ids: Array.from({ length: 51 }, (_, i) => i + 1), action: 'hide' } })).status === 400, 'bulk with 51 ids → 400');
  check((await call('/admin/products/bulk', { method: 'POST', auth: owner, body: { ids: [usb], action: 'delete' } })).status === 400, 'bulk unknown action → 400');
  const hide = await call('/admin/products/bulk', { method: 'POST', auth: manager, body: { ids: [usb, light, usb], action: 'hide' } });
  check(hide.status === 200 && hide.data.changed === 2, 'manager bulk hide: 2 products (duplicates ignored)', JSON.stringify(hide));
  check(names(await call('/admin/products?filter=hidden', { auth: owner })).length === 3, 'hidden list now has 3');
  const pub = await call('/products?limit=50');
  check(!(pub.data?.products || []).some(p => p.id === usb), 'customer catalogue no longer lists the hidden product');
  const undo = await call('/admin/products/bulk', { method: 'POST', auth: manager, body: { ids: [usb, light], action: 'activate' } });
  check(undo.status === 200 && undo.data.changed === 2 && names(await call('/admin/products?filter=hidden', { auth: owner })).join() === 'Eski quloqchin', 'undo = bulk activate restores both');
  await call('/admin/products/bulk', { method: 'POST', auth: owner, body: { ids: [zero], action: 'feature' } });
  check((await call(`/admin/products/${zero}`, { auth: owner })).data.product.featured === true, 'bulk feature sets «Tanlangan»');

  // Quick price
  check((await call(`/admin/products/${usb}/price`, { method: 'PATCH', auth: courier, body: { price: 1 } })).status === 403, 'courier cannot change price → 403');
  const vp = await call(`/admin/products/${variant}/price`, { method: 'PATCH', auth: owner, body: { price: 1000 } });
  check(vp.status === 409 && vp.data?.error?.code === 'VARIANT_PRICE', 'variant product → 409 VARIANT_PRICE');
  check((await call(`/admin/products/${usb}/price`, { method: 'PATCH', auth: owner, body: { price: -5 } })).status === 400, 'negative price → 400');
  check((await call(`/admin/products/${usb}/price`, { method: 'PATCH', auth: owner, body: { price: 60000, comparePrice: 60000 } })).data?.error?.code === 'COMPARE_PRICE', 'compare price not above price → 400 COMPARE_PRICE');
  const qp = await call(`/admin/products/${usb}/price`, { method: 'PATCH', auth: manager, body: { price: 55000, comparePrice: 59000 } });
  const after = (await call(`/admin/products/${usb}`, { auth: owner })).data.product;
  check(qp.status === 200 && after.price === 55000 && after.comparePrice === 59000 && after.stock === 50 && after.name === 'USB-C kabel', 'manager quick price: price + compare price saved, rest unchanged', JSON.stringify(after).slice(0, 200));
  check((await call(`/admin/products/${usb}/price`, { method: 'PATCH', auth: owner, body: { price: 60000 } })).data?.error?.code === 'COMPARE_PRICE', 'raising price above the kept compare price is refused');
  check((await call(`/admin/products/${usb}/price`, { method: 'PATCH', auth: owner, body: { price: 60000, comparePrice: 0 } })).status === 200 && (await call(`/admin/products/${usb}`, { auth: owner })).data.product.comparePrice === 0, 'comparePrice 0 clears the discount');
  check((await call('/admin/products/99999/price', { method: 'PATCH', auth: owner, body: { price: 1 } })).status === 404, 'unknown product → 404');

  // Orders: search and sort
  const order = async (name, phone) => (await call('/orders', { method: 'POST', body: { customerName: name, phone, address: 'Toshkent, Chilonzor 9', note: '', items: [{ productId: usb, quantity: 1 }] } })).data?.order;
  const o1 = await order('Dilnoza Karimova', '+998907778899'), o2 = await order('Sardor Aliyev', '+998901234567');
  check(!!o1 && !!o2, 'two orders placed', JSON.stringify([o1?.id, o2?.id]));
  const nums = r => (r.data?.orders || []).map(o => o.orderNumber);
  check(nums(await call('/admin/orders?q=sardor', { auth: owner })).join() === o2.orderNumber, 'orders q=name');
  check(nums(await call('/admin/orders?q=' + encodeURIComponent('90 123 45'), { auth: owner })).join() === o2.orderNumber, 'orders q=phone digits with spaces');
  check(nums(await call('/admin/orders?q=' + o1.orderNumber.slice(-6), { auth: owner })).join() === o1.orderNumber, 'orders q=part of the order number');
  const oldest = nums(await call('/admin/orders?sort=oldest', { auth: owner }));
  check(oldest[0] === o1.orderNumber && nums(await call('/admin/orders', { auth: owner }))[0] === o2.orderNumber, 'sort=oldest vs default newest');
  check((await call('/admin/orders?sort=x', { auth: owner })).status === 400, 'orders unknown sort → 400');
  check((await call('/admin/orders?q=sardor', { auth: courier })).status === 403, 'courier cannot search orders → 403');
  check(nums(await call('/admin/orders?status=new&q=dilnoza', { auth: owner })).join() === o1.orderNumber, 'q combines with the status filter');

  // Summary
  const sum = await call('/admin/reports/summary', { auth: manager });
  check(sum.status === 200 && sum.data.today?.orders === 2 && sum.data.today?.total === o1.total + o2.total, 'summary.today: orders and total since Tashkent midnight', JSON.stringify(sum.data?.today));
  check(sum.data.inventory?.low === 2 && sum.data.inventory?.out === 1 && typeof sum.data.inventory.products === 'number', 'summary.inventory: low 2, out 1, old fields kept', JSON.stringify(sum.data?.inventory));
  check(Array.isArray(sum.data.daily) && sum.data.orders && sum.data.payments, 'summary: previous fields unchanged');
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
