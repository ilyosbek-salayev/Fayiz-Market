// Admin order list/detail, status changes, delivery fee, manual payments, reports and shop settings.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { MONEY_IN, MONEY_OUT } from './finance';
import { Hono } from 'hono';
import { z } from 'zod';
import { paymentSchema, statusSchema, money } from '@fayz/shared';
import { audit, fail, idFrom, orderEvent, parse, type Env } from './lib';
import { adminOrderExtras, getDelivery } from './delivery';
import { notify, pushCustomer } from './push';
import { adminPaymentView, settleFromLedger } from './payments';
import { availableStockSql } from './catalog';
import { LOW_STOCK } from './admin-catalog';
import { ctxOf, limitFrom, pageFrom, ownerOnly } from './http';
import { deleteRoute } from './navigation';
import { liveAfterTransition } from './live';
import { adminPricingView } from './commerce-admin';

// Orders are never deleted, so the number up to a row never changes: each request counts only what is newer.
let counted = { upTo: 0, total: 0 };
async function ordersTotal(db: D1Database): Promise<number> {
  const from = counted, r = (await db.prepare('SELECT COUNT(*) AS n,COALESCE(MAX(id),0) AS upTo FROM orders WHERE id>?').bind(from.upTo).first<{ n: number; upTo: number }>())!;
  const total = from.total + r.n; if (r.upTo > counted.upTo) counted = { upTo: r.upTo, total };
  return total;
}

export function registerAdminOrders(app: Hono<Env>) {
  function orderView(row: Record<string, unknown>, items: unknown[]) { return { id: row.id, orderNumber: row.order_number, customerName: row.customer_name, phone: row.phone, address: row.address, note: row.note, status: row.status, total: row.total, createdAt: row.created_at, items, location: row.delivery_lat != null ? { lat: row.delivery_lat, lng: row.delivery_lng, details: row.delivery_details } : null, deliveryStatus: row.delivery_status ?? null, courierName: row.courier_name ?? null, fulfillment: row.fulfillment ?? 'delivery', paymentMethod: row.payment_method ?? 'cash', paymentStatus: row.payment_status ?? 'pending', paidAt: row.paid_at ?? null, paymentNote: row.payment_note ?? '', deliveryFee: row.delivery_fee ?? 0, deliveryFeePending: Boolean(row.delivery_fee_pending), discountTotal: Number(row.discount_total ?? 0), ...(row.seen !== undefined ? { seen: Boolean(row.seen) } : {}) }; }
  app.get('/admin/orders', async c => {
    const page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')), status = c.req.query('status'), payment = c.req.query('payment');
    if (status && !statusSchema.safeParse({ status }).success) fail(400, 'INVALID_STATUS', 'Holat notoʻgʻri');
    if (payment && !['pending', 'verifying', 'paid', 'failed', 'cancelled', 'refunded'].includes(payment)) fail(400, 'INVALID_STATUS', 'Toʻlov holati notoʻgʻri');
    const where: string[] = [], binds: string[] = [];
    if (status) { where.push('o.status=?'); binds.push(status); }
    if (payment) { where.push('o.payment_status=?'); binds.push(payment); }
    // V2.0 Phase 04.1 (additive): search by order number, customer name or phone; sort=oldest for the queue view.
    const q = (c.req.query('q') || '').trim().slice(0, 80), sort = c.req.query('sort') || 'newest';
    if (!['newest', 'oldest'].includes(sort)) fail(400, 'INVALID_SORT', 'Saralash notoʻgʻri');
    if (q) {
      const like = `%${q.replace(/[\\%_]/g, ch => '\\' + ch)}%`, digits = q.replace(/\D/g, '');
      where.push("(o.order_number LIKE ? ESCAPE '\\' OR o.customer_name LIKE ? ESCAPE '\\'" + (digits.length >= 3 ? " OR replace(replace(o.phone,' ',''),'+','') LIKE ?" : '') + ')');
      binds.push(like, like, ...(digits.length >= 3 ? [`%${digits}%`] : []));
    }
    const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = where.length ? (await c.env.DB.prepare(`SELECT COUNT(*) AS total FROM orders o ${sqlWhere}`).bind(...binds).first<{ total: number }>())?.total || 0 : await ordersTotal(c.env.DB);
    const cursor = c.req.query('afterId');
    if (cursor) {
      where.push(sort === 'oldest' ? 'o.id>?' : 'o.id<?');
      binds.push(String(idFrom(cursor)));
    }
    const pageWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await c.env.DB.prepare(`SELECT o.*,d.status AS delivery_status,a.name AS courier_name,EXISTS(SELECT 1 FROM order_views v WHERE v.admin_id=? AND v.order_id=o.id) AS seen FROM orders o LEFT JOIN deliveries d ON d.order_id=o.id LEFT JOIN admins a ON a.id=d.courier_id ${pageWhere} ORDER BY o.id ${sort === 'oldest' ? 'ASC' : 'DESC'} LIMIT ? OFFSET ?`).bind(c.get('admin').id, ...binds, limit, (page - 1) * limit).all();
    return c.json({ orders: rows.results.map(row => orderView(row, [])), page, total });
  });
  app.get('/admin/orders/:id', async c => { const id = idFrom(c.req.param('id')); const row = await c.env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(id).first(); if (!row) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi'); const items = await c.env.DB.prepare('SELECT id,product_id AS productId,variant_id AS variantId,variant_label AS variant,name,price,quantity FROM order_items WHERE order_id=? ORDER BY id').bind(id).all(); const payments = await c.env.DB.prepare('SELECT p.id,p.amount,p.method,p.reference,p.note,p.created_at AS createdAt,a.name AS recordedByName,a.email AS recordedByEmail FROM payments p LEFT JOIN admins a ON a.id=p.recorded_by WHERE p.order_id=? ORDER BY p.id DESC').bind(id).all(); return c.json({ order: orderView(row!, items.results), payments: payments.results, ...(await adminPaymentView(c.env.DB, id)), ...(await adminOrderExtras(c.env.DB, id)), ...(await adminPricingView(c.env.DB, id)) }); });
  app.patch('/admin/orders/:id/status', async c => {
    const id = idFrom(c.req.param('id')), { status } = await parse(c, statusSchema);
    const row = await c.env.DB.prepare('SELECT status FROM orders WHERE id=?').bind(id).first<{ status: string }>();
    if (!row) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    const transitions: Record<string, string[]> = { new: ['confirmed', 'cancelled'], confirmed: ['preparing', 'cancelled'], preparing: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], cancelled: [] };
    if (!transitions[row!.status]?.includes(status)) fail(409, 'INVALID_TRANSITION', 'Holat oʻtishi mumkin emas');
    const delivery = await getDelivery(c.env.DB, id);
    const courierBusy = delivery && !['declined', 'cancelled'].includes(delivery.status);
    // With a courier on the order, "shipped" is set by the courier's pickup and "delivered" needs the customer's
    // confirmation (or an audited admin resolution) — the plain status buttons cannot skip those steps.
    if (courierBusy && (status === 'shipped' || status === 'delivered')) fail(409, 'DELIVERY_IN_PROGRESS', 'Buyurtma kuryerda — holat kuryer va mijoz tasdigʻi orqali oʻzgaradi');
    const statements = [c.env.DB.prepare('UPDATE orders SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?').bind(status, id, row!.status)];
    if (status === 'cancelled') statements.push(
      c.env.DB.prepare("UPDATE orders SET payment_status='cancelled' WHERE id=? AND status='cancelled' AND payment_status IN ('pending','verifying','failed')").bind(id),
      c.env.DB.prepare("UPDATE deliveries SET status='cancelled',updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE order_id=? AND status NOT IN ('declined','cancelled') AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status='cancelled')").bind(id, id),
      c.env.DB.prepare("DELETE FROM delivery_locations WHERE order_id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status='cancelled')").bind(id, id),
    );
    const [updated] = await c.env.DB.batch(statements);
    if (!updated.meta.changes) fail(409, 'INVALID_TRANSITION', 'Buyurtma holati oʻzgardi');
    const admin = c.get('admin'), ctx = ctxOf(c);
    await orderEvent(c.env.DB, id, 'admin', admin.id, `status_${status}`);
    if (status === 'cancelled') { await deleteRoute(c.env, id); await liveAfterTransition(c.env, id, { ended: 'cancelled' }); } // no route or live state survives a cancelled order
    const order = (await c.env.DB.prepare('SELECT order_number,customer_id FROM orders WHERE id=?').bind(id).first<{ order_number: string; customer_id: number | null }>())!;
    if (status === 'cancelled' && delivery && !['declined', 'cancelled'].includes(delivery.status)) {
      await notify(c.env, ctx, { audience: 'courier', recipientId: delivery.courier_id, orderId: id, kind: 'cancelled', title: `${order.order_number} bekor qilindi`, body: 'Bu yetkazishni bajarish shart emas' });
    }
    const customerText: Record<string, string> = { confirmed: 'Buyurtmangiz tasdiqlandi', cancelled: 'Buyurtmangiz bekor qilindi', delivered: 'Buyurtmangiz yetkazildi' };
    if (customerText[status]) await pushCustomer(c.env, ctx, order.customer_id, { orderId: id, kind: `order_${status}`, title: customerText[status], body: order.order_number });
    return c.json({ ok: true });
  });
  app.patch('/admin/orders/:id/delivery-fee', async c => {
    const id = idFrom(c.req.param('id')), me = c.get('admin');
    const { fee } = await parse(c, z.object({ fee: z.number().int().min(0).max(10_000_000) }));
    const order = await c.env.DB.prepare("SELECT o.*,(SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=o.id) AS paid,(SELECT COUNT(*) FROM payment_transactions WHERE order_id=o.id AND state IN ('created','performed')) AS txns FROM orders o WHERE o.id=?").bind(id).first<{ id: number; status: string; fulfillment: string; delivery_fee: number; total: number; payment_status: string; paid: number; txns: number; customer_id: number | null; order_number: string }>();
    if (!order) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    if (order!.fulfillment !== 'delivery') fail(409, 'NOT_DELIVERY', 'Olib ketish buyurtmasida yetkazish haqi boʻlmaydi');
    if (['shipped', 'delivered', 'cancelled'].includes(order!.status)) fail(409, 'ORDER_CLOSED', 'Yoʻlga chiqqan, yetkazilgan yoki bekor qilingan buyurtmaning narxi oʻzgarmaydi');
    if (order!.paid > 0 || order!.txns > 0 || order!.payment_status !== 'pending') fail(409, 'PAYMENT_STARTED', 'Toʻlov boshlangan buyurtmaning summasi oʻzgarmaydi');
    // A promotion promised free delivery for this order (its price snapshot): the fee cannot come back later.
    if (fee > 0 && (await c.env.DB.prepare('SELECT free_delivery FROM order_pricing WHERE order_id=?').bind(id).first<{ free_delivery: number }>())?.free_delivery) fail(409, 'FREE_DELIVERY_PROMISED', 'Bu buyurtmaga aksiya boʻyicha bepul yetkazish vaʼda qilingan');
    const total = order!.total - order!.delivery_fee + fee;
    const done = await c.env.DB.prepare("UPDATE orders SET delivery_fee=?,total=?,delivery_fee_pending=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND total=? AND payment_status='pending'").bind(fee, total, id, order!.total).run();
    if (!done.meta.changes) fail(409, 'ORDER_CHANGED', 'Buyurtma oʻzgardi, sahifani yangilang');
    await orderEvent(c.env.DB, id, 'admin', me.id, 'delivery_fee_set', { fee });
    await audit(c.env.DB, me.id, 'order.delivery_fee', `order:${id}`, { from: order!.delivery_fee, to: fee });
    await pushCustomer(c.env, ctxOf(c), order!.customer_id, { orderId: id, kind: 'delivery_fee', title: 'Yetkazish narxi belgilandi', body: `${order!.order_number}: ${money(fee)} · jami ${money(total)}` });
    return c.json({ ok: true, deliveryFee: fee, total });
  });
  app.post('/admin/orders/:id/payments', async c => {
    const id = idFrom(c.req.param('id')), input = await parse(c, paymentSchema), me = c.get('admin');
    const order = await c.env.DB.prepare('SELECT total,status,payment_status FROM orders WHERE id=?').bind(id).first<{ total: number; status: string; payment_status: string }>();
    if (!order) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    if (order!.status === 'cancelled') fail(409, 'CANCELLED_ORDER', 'Bekor qilingan buyurtmaga toʻlov yozilmaydi');
    if (['paid', 'refunded'].includes(order!.payment_status)) fail(409, 'ALREADY_PAID', 'Buyurtma allaqachon toʻlangan');
    const paid = await c.env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE order_id=?').bind(id).first<{ paid: number }>();
    if ((paid?.paid || 0) + input.amount > order!.total) fail(409, 'OVERPAYMENT', 'Toʻlov buyurtma summasidan oshadi');
    // Ledger row and (when the total is covered) the "paid" status are written in one transaction.
    const [row] = await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO payments(order_id,amount,method,reference,note,recorded_by) VALUES(?,?,?,?,?,?) RETURNING id').bind(id, input.amount, input.method, input.reference.trim(), input.note, me.id),
      settleFromLedger(c.env.DB, id),
    ]);
    await orderEvent(c.env.DB, id, 'admin', me.id, 'payment_recorded', { amount: input.amount, method: input.method });
    await audit(c.env.DB, me.id, 'payment.record', `order:${id}`, { amount: input.amount, method: input.method, reference: input.reference ? 'set' : '' });
    return c.json({ id: (row.results as { id: number }[])[0]?.id }, 201);
  });
  /**
   * Figures of the dashboard. `?part=live` is what may change with every order (today, waiting for a check) including receipts and refunds on older orders;
   * a screen that is told about a change asks for it and reads the all-time totals again only now and then.
   */
  app.get('/admin/reports/summary', async c => {
    const db = c.env.DB;
    // V2.0 Phase 04.1 (additive fields): today in Tashkent (UTC+5, no DST) and low/out-of-stock counts.
    const start = "datetime('now','+5 hours','start of day','-5 hours')";
    const today = db.prepare(`SELECT COUNT(*) AS orders,COALESCE(SUM(total),0) AS total,
      (SELECT COALESCE(SUM(amount),0) FROM (${MONEY_IN}) WHERE at>=${start} AND at<=CURRENT_TIMESTAMP) AS received,
      (SELECT COALESCE(SUM(amount),0) FROM (${MONEY_OUT}) WHERE at>=${start} AND at<=CURRENT_TIMESTAMP) AS refunded
      FROM orders WHERE +status!='cancelled' AND created_at>=${start} AND created_at<=CURRENT_TIMESTAMP`), verifying = db.prepare("SELECT COUNT(*) AS verifying FROM orders WHERE payment_status='verifying'");
    if (c.req.query('part') === 'live') { const [t, v] = await db.batch([today, verifying]); return c.json({ part: 'live', today: t.results[0], payments: v.results[0] }); }
    const [days, money, stock, t, v] = await db.batch([
      // One pass over the orders gives the totals and the last 30 days.
      db.prepare("SELECT date(created_at) AS day,COUNT(*) AS n,SUM(status!='cancelled') AS orders,SUM(CASE WHEN status!='cancelled' THEN total ELSE 0 END) AS total,SUM(CASE WHEN status='delivered' THEN total ELSE 0 END) AS delivered FROM orders GROUP BY 1 ORDER BY 1 DESC"),
      // Money actually received: manual ledger + provider-performed transactions, minus orders marked refunded and partial returns.
      db.prepare(`SELECT (SELECT COALESCE(SUM(amount),0) FROM payments) - (SELECT COALESCE(SUM(p.amount),0) FROM orders o CROSS JOIN payments p ON p.order_id=o.id WHERE o.payment_status='refunded')
        + (SELECT COALESCE(SUM(amount),0) FROM payment_transactions WHERE state='performed' AND mode!='test') - (SELECT COALESCE(SUM(r.money),0) FROM order_returns r JOIN orders o ON o.id=r.order_id WHERE o.payment_status!='refunded') AS received_total`),
      db.prepare(`SELECT COUNT(*) AS products,COALESCE(SUM(s),0) AS units,COALESCE(SUM(s BETWEEN 1 AND ${LOW_STOCK}),0) AS low,COALESCE(SUM(s<=0),0) AS out FROM (SELECT ${availableStockSql} AS s FROM products p WHERE p.active=1)`),
      today, verifying,
    ]);
    const all = days.results as { day: string; n: number; orders: number; total: number; delivered: number }[], sum = (k: 'n' | 'total' | 'delivered') => all.reduce((x, d) => x + d[k], 0);
    return c.json({
      orders: { orders: sum('n'), ordered_total: sum('total'), delivered_total: sum('delivered') }, payments: { ...(money.results[0] as object), ...(v.results[0] as object) }, inventory: stock.results[0],
      daily: all.filter(d => d.orders).slice(0, 30).map(d => ({ day: d.day, orders: d.orders, total: d.total })), today: t.results[0],
    });
  });
  app.put('/admin/settings', async c => { ownerOnly(c); const input = await parse(c, z.object({ contact_phone: z.string().max(40), delivery_info: z.string().max(500), banner_title: z.string().max(120), banner_subtitle: z.string().max(200), support_email: z.union([z.literal(''), z.string().trim().email().max(120)]), maintenance_mode: z.enum(['0', '1']), maintenance_message: z.string().trim().max(200) }).partial().strip()); await c.env.DB.batch(Object.entries(input).map(([key, value]) => c.env.DB.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key, value))); return c.json({ ok: true }); });
}
