// What one operation costs, measured on an isolated local Worker with a synthetic shop (V2.0 Phase 14).
//   node scripts/ops/measure/operations.mjs --label before [--products 500 --orders 3000 --customers 1000] [--repeat 40]
// Writes artifacts/reports/phase14/operations-<label>-<orders>.json. MEASURE_ROOT=<another checkout> measures that code.
// Rows read/written: the local D1 engine's own cursors (the figure D1 bills). Time: wall clock on this Mac, warm, after three
// requests that are not counted. Worker CPU, billed duration and network are NOT measured here.
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { courierSteps, pause, quantile, register, seedShop, startWorker } from './lib.mjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const label = arg('label', 'run'), size = { products: Number(arg('products', 500)), customers: Number(arg('customers', 1000)), orders: Number(arg('orders', 3000)) }, REPEAT = Number(arg('repeat', 40)), PARALLEL = Number(arg('parallel', 10));
const OUT = path.join(new URL('../../..', import.meta.url).pathname, 'artifacts/reports/phase14'); mkdirSync(OUT, { recursive: true });
const w = await startWorker({ port: Number(process.env.QA_PORT || 8941) });
try {
  const cold = []; for (const p of ['/storefront', '/products?limit=24', '/categories']) { const t = performance.now(); await w.call(p); cold.push(Math.round((performance.now() - t) * 10) / 10); } console.log('first requests after the start, ms:', cold.join(' · '));
  const s = await seedShop(w, size), { call } = w, { owner, manager, courier } = s;
  const ali = await register(w, '+998901234567'), n = { i: 0 }, next = () => ++n.i;
  const items = k => [{ productId: 1 + (k * 37) % size.products, quantity: 1 }, { productId: 1 + (k * 53 + 7) % size.products, quantity: 1 }];
  const order = (k, auth) => call('/orders', { method: 'POST', auth, body: { customerName: 'Sinov Mijoz', phone: '+998901234567', address: 'Urganch, Sinov koʻchasi 1', items: items(k), paymentMethod: 'cash', orderToken: (randomUUID() + randomUUID()).replace(/-/g, '') } });
  const base = []; for (let i = 0; i < 3; i++) { const r = await order(i, ali.auth); if (r.status !== 201) throw new Error('order ' + JSON.stringify(r.data)); base.push(r.data.order); }
  // one order on its way, for the tracking screen
  const way = base[0].id; for (const st of ['confirmed', 'preparing']) await call(`/admin/orders/${way}/status`, { method: 'PATCH', auth: owner, body: { status: st } });
  await call(`/admin/orders/${way}/assign`, { method: 'POST', auth: owner, body: { courierId: s.staffId.courier } });
  await courierSteps(w, courier, way, 3);
  const kase = (await call('/customer/cases', { method: 'POST', auth: ali.auth, body: { kind: 'question', body: 'Qachon keladi?', orderId: base[1].id, sendKey: randomUUID() } })).data;
  const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10), from = new Date(Date.now() - 29 * 86400_000).toISOString().slice(0, 10);
  const img = s.urls[0].replace(/^https?:\/\/[^/]+/, '');
  // A new price floor is a new question for the 15-second copy; a saved setting empties the copy of the home page.
  const clear = () => call('/admin/settings', { method: 'PUT', auth: owner, body: { contact_phone: '+998901112233' } });
  for (let i = 0; i < size.products / 100 + 2; i++) await call('/products?q=soat&minPrice=' + (9000 + i)); // the search index is built before anything is counted
  const ops = [
    // customer: public
    ['storefront', 'Bosh sahifa maʼlumoti', () => call('/storefront'), 0, clear],
    ['storefront-kept', 'Bosh sahifa (15 s nusxa)', () => call('/storefront')],
    ['catalog', 'Katalog sahifasi (24 ta)', () => call('/products?limit=24&minPrice=' + next())],
    ['catalog-kept', 'Katalog (15 s nusxa)', () => call('/products?limit=24')],
    ['category', 'Kategoriya filtri', () => call('/products?limit=24&category=cat-3&minPrice=' + next())],
    ['search', 'Qidiruv', () => call('/products?limit=24&sort=relevance&q=' + encodeURIComponent(['soat', 'sumka samsung', 'quloqchin', 'kabel model'][next() % 4]) + '&minPrice=' + n.i)],
    ['search-typo', 'Qidiruv (xato yozuv)', () => call('/products?limit=24&sort=relevance&q=' + encodeURIComponent(['quloqcin', 'samsng', 'zaryadlovci'][next() % 3]) + '&minPrice=' + n.i)],
    ['product', 'Mahsulot sahifasi', () => call('/products/p-' + (1 + next() % size.products))],
    ['related', 'Oʻxshash mahsulotlar', () => call(`/products/p-${1 + next() % size.products}/related`)],
    ['reviews', 'Sharhlar', () => call(`/products/p-${1 + next() % size.products}/reviews`)],
    ['image', 'Mahsulot rasmi', () => call(img)],
    ['analytics', 'Statistika toʻplami', () => call('/analytics/events', { method: 'POST', body: { session: { id: 'sess' + String(next()).padStart(20, '0'), visitor: 'visitor' + '0'.repeat(16), start: true, platform: 'browser', os: 'android', source: 'direct' }, events: [{ seq: 1, name: 'app_open' }, { seq: 2, name: 'screen_view', screen: 'catalog' }, { seq: 3, name: 'product_view', productId: 5 }] } })],
    // customer: signed in
    ['login', 'Mijoz kirishi (parol)', () => call('/auth/login', { method: 'POST', body: { phone: ali.phone, password: 'Mijoz-parol-2026' } }), 12],
    ['quote', 'Savat hisobi', () => call('/pricing/quote', { method: 'POST', auth: ali.auth, body: { items: items(next()), fulfillment: 'delivery' } })],
    ['checkout', 'Buyurtma berish', () => order(next(), ali.auth)],
    ['my-orders', 'Buyurtmalarim', () => call('/customer/orders', { auth: ali.auth })],
    ['guest-order', 'Bitta buyurtma (mehmon)', () => call('/orders/' + base[1].id, { auth: 'Order ' + base[1].accessToken })],
    ['tracking', 'Kuzatuv soʻrovi', () => call(`/orders/${way}/tracking`, { auth: ali.auth })],
    ['my-notices', 'Mijoz bildirishnomalari', () => call('/customer/notices?limit=20', { auth: ali.auth })],
    ['my-cases', 'Mijoz murojaatlari', () => call('/customer/cases', { auth: ali.auth })],
    // staff
    ['admin-login', 'Xodim kirishi (parol)', () => call('/admin/login', { method: 'POST', body: { email: 'p14-manager@example.invalid', password: 'Phase14Check-2026-local' } }), 12],
    ['sync', 'Panel: «oʻzgarish bormi?»', () => call('/admin/sync', { auth: owner })],
    ['sync-courier', 'Kuryer: «oʻzgarish bormi?»', () => call('/admin/sync', { auth: courier })],
    ['summary', 'Panel hisoboti', () => call('/admin/reports/summary', { auth: owner })],
    ['admin-orders', 'Buyurtmalar roʻyxati', () => call('/admin/orders?page=1', { auth: owner })],
    ['admin-order', 'Buyurtma tafsiloti', () => call('/admin/orders/' + base[1].id, { auth: owner })],
    ['admin-products', 'Mahsulotlar roʻyxati', () => call('/admin/products?page=1', { auth: owner })],
    ['feed', 'Bildirishnomalar markazi', () => call('/admin/notifications/feed', { auth: owner })],
    ['notifications', 'Eski bildirishnoma soʻrovi', () => call('/admin/notifications?after=0', { auth: owner })],
    ['courier-list', 'Kuryer roʻyxati', () => call('/courier/deliveries', { auth: courier })],
    ['dispatcher', 'Dispetcher', () => call('/admin/live/couriers', { auth: owner })],
    ['inventory-items', 'Ombor roʻyxati', () => call('/admin/inventory/items', { auth: owner })],
    ['inventory-moves', 'Ombor harakatlari', () => call('/admin/inventory/movements', { auth: owner })],
    ['crm-customers', 'Mijozlar roʻyxati', () => call('/admin/crm/customers', { auth: owner })],
    ['crm-segment', 'Segment aʼzolari', () => call('/admin/crm/segments/repeat/members', { auth: owner })],
    ['crm-cases', 'Murojaatlar roʻyxati', () => call('/admin/crm/cases', { auth: owner })],
    ['case', 'Murojaat yozishmasi', () => call(`/admin/crm/cases/${kase?.case?.id || 1}/messages`, { auth: owner })],
    ['finance', 'Savdo va tushum (30 kun)', () => call(`/admin/finance/summary?from=${from}&to=${today}`, { auth: owner })],
    ['finance-orders', 'Moliya: buyurtmalar', () => call(`/admin/finance/orders?from=${from}&to=${today}`, { auth: owner })],
    ['analytics-page', 'Analitika sahifasi', () => call(`/admin/analytics?from=${from}&to=${today}`, { auth: owner })],
    ['status', 'Holatni oʻzgartirish', null, 10],
  ];
  const rows = [];
  for (const [key, name, run0, repeat0, prepare] of ops) {
    const repeat = Math.min(repeat0 || REPEAT, REPEAT); let run = run0;
    if (key === 'status') { const ids = []; for (let i = 0; i < repeat + 5; i++) ids.push((await order(next(), ali.auth)).data.order.id); run = () => call(`/admin/orders/${ids.pop()}/status`, { method: 'PATCH', auth: owner, body: { status: 'confirmed' } }); }
    for (let i = 0; i < 2; i++) await run(); await pause(60);
    if (prepare) { await prepare(); await pause(60); } await w.measured(); const one = await run(); await pause(120); const m = await w.measured();
    const times = [], statuses = [one.status]; for (let i = 0; i < repeat; i++) { const t = performance.now(); const r = await run(); times.push(performance.now() - t); statuses.push(r.status); }
    // the same work with PARALLEL callers at once (signing in and status changes stay sequential)
    const busy = []; if (!repeat0) await Promise.all(Array.from({ length: PARALLEL }, async () => { for (let i = 0; i < Math.ceil(repeat / PARALLEL); i++) { const t = performance.now(); const r = await run(); busy.push(performance.now() - t); statuses.push(r.status); } }));
    const bad = statuses.filter(x => x >= 400).length, t = m.total;
    rows.push({ key, name, status: one.status, bytes: one.bytes, sql: t.statements, read: t.read, written: t.written, r2a: t.r2a, r2b: t.r2b, hub: t.hub, p50: quantile(times, .5), p95: quantile(times, .95), busyP50: quantile(busy, .5), busyP95: quantile(busy, .95), requests: statuses.length, errors: bad, top: m.sql.filter(x => x.read + x.written > 20).slice(0, 4) });
    const r = rows.at(-1); console.log(`${key.padEnd(16)} ${String(r.status).padEnd(4)} sql ${String(r.sql).padStart(3)}  read ${String(r.read).padStart(7)}  written ${String(r.written).padStart(4)}  R2 ${r.r2a}/${r.r2b}  hub ${r.hub}  ${String(r.bytes).padStart(7)} B  p50 ${r.p50.toFixed(1).padStart(6)}  p95 ${r.p95.toFixed(1).padStart(6)}  ×${PARALLEL} p95 ${r.busyP95.toFixed(1).padStart(6)}  errors ${r.errors}/${r.requests}`);
  }
  writeFileSync(path.join(OUT, `operations-${label}-${size.orders}.json`), JSON.stringify({ label, at: new Date().toISOString(), size, repeat: REPEAT, parallel: PARALLEL, node: process.version, firstRequestsMs: cold, rows }, null, 1));
} catch (e) { console.error(e); process.exitCode = 1; } finally { await w.stop(); }
