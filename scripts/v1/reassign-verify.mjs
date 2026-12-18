import { startWorker, register, PASSWORD } from '../ops/measure/lib.mjs';
import assert from 'node:assert/strict';
const w = await startWorker({ port: 18229, flags: 'none', entry: '' });
const req = (method, p, body, auth) => w.call(p, { method, body, auth }), get = (p, a) => req('GET', p, undefined, a), post = (p, b, a) => req('POST', p, b, a), put = (p, b, a) => req('PUT', p, b, a), patch = (p, b, a) => req('PATCH', p, b, a);
const check = (v, label, data = '') => { assert.ok(v, label); console.log('PASS', label); };
try {
  const acct = n => ({ email: n + '@example.invalid', password: PASSWORD }), login = async (n) => 'Bearer ' + (await post('/admin/login', acct(n))).data.token;
  await post('/admin/bootstrap', acct('testowner'));
  const own = await login('testowner'), staff = async (n) => ({ id: (await post('/admin/users', { ...acct(n), role: 'courier', name: n, phone: '+998901111111' }, own)).data.id, auth: await login(n) });
  const a = await staff('First'), b = await staff('Second'), u = await register(w, '+998900000001'), u2 = await register(w, '+998900000002');
  check((await get('/admin/orders', a.auth)).status === 403, 'courier denied admin orders');
  const flags = (await get('/admin/features', own)).data.features.filter(x => x.enabled).map(x => x.key);
  check(flags.every(f => f === 'analytics'), 'default flags', flags);
  const cat = (await post('/admin/categories', { name: 'QA test', slug: 'test' }, own)).data.id, add = async (slug, stock) => (await post('/admin/products', { name: 'Klassik soat ' + slug, slug, categoryId: cat, price: 120000, stock, description: 'Test', active: true, featured: true, images: [] }, own)).data.id;
  const pid = await add('test', 50);
  const pin = { lat: 41.311123, lng: 69.279789 }, store = { placeName: 'QA Market', address: 'Test markazi', lat: 41.31, lng: 69.28, deliveryAreaKm: 2 };
  await put('/admin/store', store, own);
  await put('/admin/payment-settings', { cash: true, cardTerminal: true, bankTransfer: false, bankTransferDetails: '', pickup: true, deliveryFeeMode: 'fixed', deliveryFee: 15000 }, own);
  const order = (x = {}, cust = u) => post('/orders', { customerName: 'Sinov Mijoz', phone: cust.phone, address: 'Sinov ko‘chasi 1', paymentMethod: 'cash', location: pin, items: [{ productId: pid, quantity: 1 }], ...x }, cust.auth);
  const idof = r => r.data.order?.id, stat = (id, status) => patch('/admin/orders/' + id + '/status', { status }, own), assign = (id, c) => post('/admin/orders/' + id + '/assign', { courierId: c.id }, own), track = async (id, c = u) => (await get('/orders/' + id + '/tracking', c.auth)).data, route = id => '/courier/deliveries/' + id, view = (id, c) => get(route(id), c.auth), step = async (id, c, action) => post(route(id) + '/' + action, { version: (await view(id, c)).data.delivery.version }, c.auth), fix = (id, c, lat) => post(route(id) + '/location', { lat, lng: 69.27, accuracy: 8 }, c.auth);
  const first = await order({ address: 'Xaritada belgilangan nuqta · 41.3111, 69.2798' }), id = idof(first);
  check(first.status === 201 && first.data.order.total === 135000, 'delivery total', first.data.order?.total);
  check((await get('/orders/' + id + '/tracking', u2.auth)).status >= 400, 'other customer denied tracking');
  await stat(id, 'confirmed');
  await assign(id, a);
  await step(id, a, 'accept');
  const old = await fix(id, a, 41.312);
  const re = await assign(id, b);
  check(old.status === 200 && re.status === 200 && (await view(id, a)).status === 404 && (await fix(id, a, 41.313)).status === 404, 'reassign and deny previous courier', [old.status, re.status]);
  const dest = (await view(id, b)).data.order.location, admin = (await get('/admin/orders/' + id, own)).data.order.location;
  check([dest, admin].every(x => x.lat === pin.lat && x.lng === pin.lng), 'exact pin in admin and courier', [dest, admin]);
  await step(id, b, 'accept');
  await step(id, b, 'pickup');
  await step(id, b, 'depart');
  check((await get('/admin/orders/' + id, own)).data.courierLocation === null, 'admin no old location');
  const stale = await track(id);
  check(stale.courier === null, 'no previous courier fix after reassignment', stale.courier);
  await fix(id, b, 41.314);
  const actual = await track(id);
  check(actual.courier?.lat === 41.314 && actual.courier.live, 'new live fix', actual.courier);
}
finally {
  await w.stop();
}
