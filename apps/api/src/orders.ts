// Customer checkout (idempotent, abuse-limited) and order status for the customer.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { z } from 'zod';
import { randomToken } from './password';
import { checkoutSchema, money, variantLabel, type ProductOption } from '@fayz/shared';
import { clientIp, coordinates, distanceKm, fail, idFrom, orderEvent, parse, settingsMap, sha256, storeLocation, type Env } from './lib';
import { authorizedOrder, customerOrderView } from './delivery';
import { notify } from './push';
import { PAYMENT_METHODS, checkoutOptions, deliveryFeeFor } from './payments';
import { SESSION_ID, linkOrder } from './analytics';
import { checkOrderLimits } from './abuse';
import { ctxOf } from './http';

export function registerOrders(app: Hono<Env>) {
  app.post('/orders', async c => {
    // `fulfillment` and `paymentMethod` are optional so the 1.1.x apps keep working (delivery + cash, as before).
    const input = await parse(c, checkoutSchema.extend({
      address: z.string().trim().max(500).default(''),
      location: coordinates.optional(), deliveryDetails: z.string().trim().max(300).default(''),
      fulfillment: z.enum(['delivery', 'pickup']).default('delivery'), paymentMethod: z.enum(PAYMENT_METHODS).optional(),
      // Analytics session of the app (random id). A bad value is dropped, never an order failure.
      analyticsSession: z.string().regex(SESSION_ID).optional().catch(undefined),
      // Idempotency: the app generates this 256-bit value once per checkout and re-sends it on every retry. It becomes
      // the order's access token, so a retry finds the order it already created instead of creating a second one.
      orderToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    }));
    // Abuse guard before any database work (abuse.ts): no D1 write for a rejected request. A retry of an order that
    // already exists is still answered with that order, even when the caller is over the limit.
    const limited = await checkOrderLimits(c.env, clientIp(c), input.phone, input.orderToken);
    if (limited.ok) c.set('releaseOrderLimit', limited.release);
    if (input.orderToken) {
      const existing = await existingOrderFor(c, input.orderToken);
      if (existing) return c.json({ order: existing }, 200);
    }
    if (!limited.ok) {
      c.header('Retry-After', String(limited.retryAfter));
      fail(429, 'RATE_LIMITED', 'Juda koʻp buyurtma yuborildi. Birozdan keyin qayta urinib koʻring.');
    }
    const s = await settingsMap(c.env.DB), store = await storeLocation(c.env.DB), options = checkoutOptions(c.env, s, store);
    // Maintenance / write freeze (e.g. the account move, docs/CLIENT_MIGRATION.md): enforced here too, so apps that do
    // not read the flag (1.2.4 code 11 and older) cannot place an order either.
    if (s.maintenance_mode === '1' || s.maintenance_mode === 'true') fail(503, 'MAINTENANCE', s.maintenance_message || 'Doʻkon vaqtincha buyurtma qabul qilmayapti. Birozdan keyin urinib koʻring.');
    if (input.fulfillment === 'delivery' && input.address.length < 5) fail(400, 'VALIDATION_ERROR', 'Yetkazib berish manzilini toʻliq kiriting');
    if (!(options.fulfillment as readonly string[]).includes(input.fulfillment)) fail(409, 'FULFILLMENT_UNAVAILABLE', 'Doʻkondan olib ketish hozircha mavjud emas');
    const paymentMethod = input.paymentMethod ?? 'cash';
    if (input.paymentMethod && !options.payments.some(p => p.method === input.paymentMethod)) fail(409, 'PAYMENT_METHOD_UNAVAILABLE', 'Bu toʻlov usuli hozircha mavjud emas — boshqasini tanlang');
    const pickup = input.fulfillment === 'pickup';
    const address = pickup ? `Doʻkondan olib ketish: ${store.address}`.slice(0, 500) : input.address;
    const location = pickup ? undefined : input.location;
    // V2.0 Phase 05 delivery-area foundation: only when the owner set a radius and the customer confirmed a map point.
    // A typed address without a point is still accepted (the operator checks it), exactly as before.
    const areaKm = Number(s.delivery_area_km);
    if (location && Number.isFinite(areaKm) && areaKm > 0 && store.lat != null && store.lng != null && distanceKm({ lat: store.lat, lng: store.lng }, location) > areaKm)
      fail(409, 'OUT_OF_DELIVERY_AREA', `Bu manzil yetkazib berish hududidan tashqarida (doʻkondan ${areaKm} km radius). Doʻkondan olib ketishni tanlang yoki doʻkon bilan bogʻlaning.`);
    const customer = c.get('customer');
    // One line per product + variant. Prices, stock and the variant↔product pairing come from D1 only.
    const merged = new Map<string, { productId: number; variantId: number | null; quantity: number }>();
    for (const item of input.items) {
      const key = `${item.productId}:${item.variantId ?? 0}`, line = merged.get(key);
      merged.set(key, { productId: item.productId, variantId: item.variantId ?? null, quantity: (line?.quantity || 0) + item.quantity });
    }
    const lines = [...merged.values()];
    if (lines.some(l => l.quantity > 99)) fail(400, 'INVALID_QUANTITY', 'Miqdor juda koʻp');
    const ids = [...new Set(lines.map(l => l.productId))], variantIds = lines.flatMap(l => l.variantId ? [l.variantId] : []);
    const products = new Map((await c.env.DB.prepare(`SELECT id,name,price,compare_price,stock,active,options,(SELECT COUNT(*) FROM product_variants v WHERE v.product_id=products.id AND v.active=1) AS variant_count FROM products WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ id: number; name: string; price: number; compare_price: number; stock: number; active: number; options: string; variant_count: number }>()).results.map(r => [r.id, r]));
    const variants = new Map(variantIds.length ? (await c.env.DB.prepare(`SELECT id,product_id,options,price,compare_price,stock,active FROM product_variants WHERE id IN (${variantIds.map(() => '?').join(',')})`).bind(...variantIds).all<{ id: number; product_id: number; options: string; price: number; compare_price: number; stock: number; active: number }>()).results.map(r => [r.id, r]) : []);
    const simpleUnits = new Map<number, number>();
    const priced = lines.map(line => {
      const product = products.get(line.productId);
      if (!product || !product.active) fail(409, 'OUT_OF_STOCK', 'Mahsulot sotuvda yoʻq');
      if (line.variantId == null) {
        if (product!.variant_count > 0) fail(409, 'VARIANT_REQUIRED', `«${product!.name}»: variantni (rang, oʻlcham va h.k.) tanlang`);
        simpleUnits.set(product!.id, (simpleUnits.get(product!.id) || 0) + line.quantity);
        if (product!.stock < simpleUnits.get(product!.id)!) fail(409, 'OUT_OF_STOCK', `«${product!.name}» qoldigʻi yetarli emas`);
        return { ...line, name: product!.name, label: '', price: product!.price, compare: product!.compare_price };
      }
      const variant = variants.get(line.variantId);
      if (!variant || variant.product_id !== product!.id) fail(409, 'VARIANT_INVALID', 'Tanlangan variant bu mahsulotga tegishli emas');
      if (!variant!.active || variant!.stock < line.quantity) fail(409, 'OUT_OF_STOCK', `«${product!.name}» — tanlangan variant qoldigʻi yetarli emas`);
      let axes: ProductOption[] = []; try { axes = JSON.parse(product!.options); } catch { /* none */ }
      let options: Record<string, string> = {}; try { options = JSON.parse(variant!.options); } catch { /* none */ }
      const label = variantLabel(options, axes);
      return { ...line, name: label ? `${product!.name} (${label})` : product!.name, label, price: variant!.price, compare: variant!.compare_price };
    });
    // The total is always computed here from current prices — a client-sent amount is never used.
    const itemsTotal = priced.reduce((sum, l) => sum + l.price * l.quantity, 0);
    const discountTotal = priced.reduce((sum, l) => sum + (l.compare > l.price ? (l.compare - l.price) * l.quantity : 0), 0);
    // The courier fee is a separate line added on top of the goods (never taken from the client). Without a tariff
    // the order is accepted with the fee marked "to be confirmed" — never a guessed amount.
    const fee = deliveryFeeFor(s, itemsTotal, input.fulfillment);
    const deliveryFee = fee.amount, deliveryFeePending = fee.pending;
    if (deliveryFeePending && (paymentMethod === 'payme' || paymentMethod === 'click')) fail(409, 'DELIVERY_FEE_PENDING', 'Yetkazish narxi doʻkon tomonidan tasdiqlangach onlayn toʻlash mumkin. Hozir boshqa toʻlov usulini tanlang.');
    const total = itemsTotal + deliveryFee;
    const token = input.orderToken || randomToken(), orderNumber = 'FM-' + Date.now().toString(36).toUpperCase() + '-' + randomToken().slice(0, 6).toUpperCase();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare('INSERT INTO orders(order_number,access_hash,customer_name,phone,address,note,total,customer_id,delivery_lat,delivery_lng,delivery_details,fulfillment,payment_method,delivery_fee,delivery_fee_pending,discount_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(orderNumber, await sha256(token), input.customerName, input.phone, address, input.note, total, customer?.id ?? null, location?.lat ?? null, location?.lng ?? null, pickup ? '' : input.deliveryDetails, input.fulfillment, paymentMethod, deliveryFee, Number(deliveryFeePending), discountTotal),
        ...priced.map(l => c.env.DB.prepare('INSERT INTO order_items(order_id,product_id,name,price,quantity,variant_id,variant_label) VALUES((SELECT id FROM orders WHERE order_number=?),?,?,?,?,?,?)').bind(orderNumber, l.productId, l.name, l.price, l.quantity, l.variantId, l.label))
      ]);
    } catch (error) {
      // Two simultaneous retries of the same checkout: the second one loses the UNIQUE(access_hash) race → same order.
      const existing = input.orderToken && String(error).includes('UNIQUE') ? await existingOrderFor(c, input.orderToken) : null;
      if (existing) return c.json({ order: existing }, 200);
      throw error;
    }
    const order = await c.env.DB.prepare('SELECT id FROM orders WHERE order_number=?').bind(orderNumber).first<{ id: number }>();
    if (!order) fail(500, 'ORDER_FAILED', 'Buyurtma yaratilmadi');
    await orderEvent(c.env.DB, order!.id, 'customer', customer?.id ?? null, 'order_created', { location: !!location, fulfillment: input.fulfillment, payment: paymentMethod });
    // Lock-screen safe: order reference, item count and total only — no name, phone or address.
    linkOrder(c.env, ctxOf(c), order!.id, input.analyticsSession);
    const units = lines.reduce((a, l) => a + l.quantity, 0);
    await notify(c.env, ctxOf(c), { audience: 'staff', orderId: order!.id, kind: 'new_order', title: 'Yangi buyurtma!', body: `Fayz Market'ga yangi buyurtma kelib tushdi. ${orderNumber} · ${units} dona · ${money(total)}${pickup ? ' · olib ketish' : ''}` });
    return c.json({ order: { id: order!.id, orderNumber, total, status: 'new', accessToken: token, fulfillment: input.fulfillment, paymentMethod, paymentStatus: 'pending', deliveryFee, deliveryFeePending, discountTotal } }, 201);
  });
  /** The order an idempotent checkout already created (same token), in the shape POST /orders returns. */
  async function existingOrderFor(c: any, token: string) {
    const row = await c.env.DB.prepare('SELECT id,order_number,total,status,fulfillment,payment_method,payment_status,delivery_fee,delivery_fee_pending,discount_total FROM orders WHERE access_hash=?').bind(await sha256(token)).first();
    return row ? { id: row.id, orderNumber: row.order_number, total: row.total, status: row.status, accessToken: token, fulfillment: row.fulfillment, paymentMethod: row.payment_method, paymentStatus: row.payment_status, deliveryFee: row.delivery_fee, deliveryFeePending: Boolean(row.delivery_fee_pending), discountTotal: row.discount_total, duplicate: true } : null;
  }
  app.get('/orders/:id', async c => {
    const row = await authorizedOrder(c, idFrom(c.req.param('id')));
    return c.json({ order: await customerOrderView(c.env.DB, row) });
  });
}
