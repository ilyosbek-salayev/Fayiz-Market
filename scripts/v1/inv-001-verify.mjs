// INV-001: real local Worker, empty D1, synthetic manual ledger only. Run with Node 22.13+.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startWorker } from '../ops/measure/lib.mjs';

const w = await startWorker({ port: 18765, entry: '', flags: 'inventory,promotions,finance' });
let db, auth, productId;
async function api(method, path, body, status = 200) {
  const r = await w.call(path, { method, body, auth });
  assert.equal(r.status, status, [method, path, r.status, r.data?.error?.code].join(' '));
  return r.data;
}
const post = (path, body, status) => api('POST', path, body, status);
const admin = id => '/admin/orders/' + id;
const cancel = id => w.call(admin(id) + '/status', { method: 'PATCH', auth, body: { status: 'cancelled' } });
const refund = id => post(admin(id) + '/refund', { reason: 'Local fixture' });
const pay = (id, amount = 118000) => post(admin(id) + '/payments', { amount, method: 'bank_transfer' }, 201);
async function order() {
  const { data, status } = await w.call('/orders', { method: 'POST', body: {
    customerName: 'Local test', phone: '+998900000001', fulfillment: 'pickup', address: '', note: '',
    paymentMethod: 'bank_transfer', orderToken: randomBytes(32).toString('hex'), items: [{ productId, quantity: 2 }],
  } });
  assert.equal(status, 201, data?.error?.code);
  assert.equal(data.order.total, 118000);
  return data.order.id;
}
function state(id) {
  return { ...db.prepare(`SELECT o.id,o.status,o.payment_status payment,r.state reservation,p.stock,
    (SELECT count(*) FROM payments WHERE order_id=o.id) payments,
    (SELECT sum(amount) FROM payments WHERE order_id=o.id) amount,
    (SELECT count(*) FROM order_events WHERE order_id=o.id AND event='payment_refunded') refunds,
    (SELECT count(*) FROM audit_log WHERE target='order:'||o.id AND action='payment.refund') audits,
    (SELECT count(*) FROM order_events WHERE order_id=o.id AND event='status_cancelled') cancellations,
    (SELECT count(*) FROM stock_movements WHERE order_id=o.id AND kind='RELEASE') releases,
    (SELECT sum(reserved) FROM stock_movements WHERE order_id=o.id) reserved
    FROM orders o JOIN stock_reservations r ON r.order_id=o.id JOIN products p ON p.id=? WHERE o.id=?`).get(productId, id) };
}
const transition = (id, status) => api('PATCH', admin(id) + '/status', { status });
async function blocked(id, code, label) {
  const snapshot = state(id);
  const r = await cancel(id);
  assert.equal(r.status, 409);
  assert.equal(r.data.error.code, code);
  assert.deepEqual(state(id), snapshot);
  console.log(label, r.status, code, JSON.stringify(snapshot));
}
async function finance(id, amount, goods = 0) {
  const f = await api('GET', '/admin/finance/orders/' + id);
  assert.equal(f.received.amount, 118000);
  assert.equal(f.refunded.amount, amount);
  assert.equal(f.goodsReturned, goods);
  console.log('FINANCE', id, f.received.amount, f.refunded.amount, 'goods', f.goodsReturned);
}
try {
  assert.equal(w.health.environment, 'development');
  assert.equal(w.health.schema.ok, true);
  console.log('LOCAL', w.API, w.health.version, w.health.schema.applied);
  const file = readdirSync(w.db, { recursive: true }).find(f => f.includes('d1') && f.endsWith('.sqlite') && !f.includes('metadata'));
  db = new DatabaseSync(join(w.db, file), { readOnly: true });
  assert.equal(db.prepare('SELECT count(*) n FROM orders').get().n, 0);
  const user = { email: 'owner@example.invalid', password: randomBytes(16).toString('hex') + 'Q9!' };
  await post('/admin/bootstrap', user, 201);
  auth = 'Bearer ' + (await post('/admin/login', user)).token;
  for (const key of ['inventory', 'promotions', 'finance']) await api('PUT', '/admin/features/' + key, { enabled: true });
  await api('PUT', '/admin/store', { placeName: 'QA', address: 'Test store', lat: 1, lng: 1 });
  await api('PUT', '/admin/payment-settings', { cash: true, cardTerminal: false, bankTransfer: true, bankTransferDetails: 'Local fixture', pickup: true, deliveryFeeMode: 'free', deliveryFee: 0 });
  const categoryId = (await post('/admin/categories', { name: 'QA cables', slug: 'qa-cables' }, 201)).id;
  productId = (await post('/admin/products', { name: 'QA cable', slug: 'qa-cable', categoryId, price: 59000, stock: 20, active: true }, 201)).id;

  const id = await order();
  await pay(id);
  await refund(id);
  const before = state(id);
  assert.deepEqual(before, { id, status: 'new', payment: 'refunded', reservation: 'active', stock: 18,
    payments: 1, amount: 118000, refunds: 1, audits: 1, cancellations: 0, releases: 0, reserved: 2 });
  const res = await cancel(id);
  console.log('FULL', res.status, res.data?.error?.code || 'OK', JSON.stringify({ before, after: state(id) }));
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, true);
  const released = { ...before, status: 'cancelled', reservation: 'released', stock: 20, cancellations: 1, releases: 1, reserved: 0 };
  assert.deepEqual(state(id), released);

  await blocked(id, 'INVALID_TRANSITION', 'RETRY');
  await finance(id, 118000);

  const race = await order();
  await transition(race, 'confirmed');
  await transition(race, 'preparing');
  await post(admin(race) + '/payment/confirm', {});
  await refund(race);
  const parallel = await Promise.all([cancel(race), cancel(race)]);
  assert.deepEqual(parallel.map(r => r.status).sort(), [200, 409]);
  assert.equal(parallel.find(r => r.status === 200).data.ok, true);
  assert.equal(parallel.find(r => r.status === 409).data.error.code, 'INVALID_TRANSITION');
  assert.deepEqual(state(race), { ...released, id: race });
  console.log('PARALLEL 200/409', JSON.stringify(state(race)));

  const unpaid = await order();
  assert.equal((await cancel(unpaid)).status, 200);
  assert.deepEqual(state(unpaid), { ...released, id: unpaid, payment: 'cancelled', payments: 0, amount: null, refunds: 0, audits: 0 });
  console.log('UNPAID 200', JSON.stringify(state(unpaid)));
  await blocked(unpaid, 'INVALID_TRANSITION', 'UNPAID RETRY');

  const paid = await order();
  await pay(paid, 59000);
  await blocked(paid, 'PAID_ORDER', 'PART PAID');
  await pay(paid, 59000);
  await blocked(paid, 'PAID_ORDER', 'PAID');
  await transition(paid, 'confirmed');
  await refund(paid);
  await transition(paid, 'cancelled');
  assert.deepEqual(state(paid), { ...released, id: paid, payments: 2 });
  console.log('SPLIT PAYMENT REFUNDED', JSON.stringify(state(paid)));

  // Partial money returns require a delivered order. No unit goes back on
  // the shelf until the warehouse explicitly accepts it.
  const delivered = await order();
  await pay(delivered);
  for (const status of ['confirmed', 'preparing', 'shipped', 'delivered']) await transition(delivered, status);
  const line = (await api('GET', admin(delivered))).order.items[0].id;
  const ret = await post(admin(delivered) + '/returns', { requestId: randomUUID(), reason: 'Local partial',
    items: [{ orderItemId: line, quantity: 1 }] }, 201);
  assert.equal(ret.return.money, 59000);
  await finance(delivered, 59000);
  await blocked(delivered, 'INVALID_TRANSITION', 'PARTIAL REFUND');
  await refund(delivered);
  await blocked(delivered, 'INVALID_TRANSITION', 'DELIVERED REFUND');
  assert.equal(state(delivered).stock, 18);
  assert.equal(state(delivered).reservation, 'committed');
  await finance(delivered, 118000);
  const goods = { requestId: randomUUID(), reason: 'Fixture received', items: [{ orderItemId: line, quantity: 1, condition: 'resell' }] };
  for (let i = 0; i < 2; i++) await post('/admin/inventory/orders/' + delivered + '/goods', goods);
  assert.equal(state(delivered).stock, 19);
  await finance(delivered, 118000, 1);
  const reconcile = await api('GET', '/admin/inventory/reconcile');
  assert.equal(reconcile.ok, true);
  assert.equal(reconcile.refundedHeld.length, 0);
  const journal = db.prepare(`SELECT kind,count(*) n,sum(available) available,sum(reserved) reserved
    FROM stock_movements WHERE order_id IS NOT NULL GROUP BY kind ORDER BY kind`).all().map(r => ({ ...r }));
  console.log('RECONCILE', reconcile.ok, 'JOURNAL', JSON.stringify(journal));
  assert.deepEqual(journal.find(r => r.kind === 'RELEASE'), { kind: 'RELEASE', n: 4, available: 8, reserved: -8 });
  assert.equal(journal.reduce((n, r) => n + r.reserved, 0), 0);

  const shipped = await order();
  await pay(shipped);
  for (const status of ['confirmed', 'preparing', 'shipped']) await transition(shipped, status);
  await refund(shipped);
  await blocked(shipped, 'INVALID_TRANSITION', 'SHIPPED REFUND');

  // Isolated legacy fixture with missing evidence, never a valid refund flow.
  const incomplete = await order();
  await pay(incomplete);
  w.sqlFile(`UPDATE orders SET payment_status='refunded' WHERE id=${incomplete} AND payment_status='paid';`);
  assert.equal(state(incomplete).payment, 'refunded');
  assert.equal(state(incomplete).refunds, 0);
  await blocked(incomplete, 'PAID_ORDER', 'MISSING REFUND EVENT');
} finally {
  db?.close();
  await w.stop();
}
