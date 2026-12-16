// Customer checkout (idempotent, abuse-limited) and order status for the customer.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { z } from 'zod';
import { randomToken } from './password';
import { checkoutSchema, money } from '@fayz/shared';
import { clientIp, coordinates, distanceKm, fail, idFrom, orderEvent, parse, settingsMap, sha256, storeLocation, type Env } from './lib';
import { authorizedOrder, customerOrderView } from './delivery';
import { notify } from './push';
import { PAYMENT_METHODS, checkoutOptions, deliveryFeeFor } from './payments';
import { SESSION_ID, linkOrder } from './analytics';
import { checkOrderLimits } from './abuse';
import { ctxOf } from './http';
import { priceLines } from './cart-lines';
import { expireReservations, reserveApplies, reservePolicy, reserveStatement } from './inventory';
import { buildQuote, commerceState, guardCode, isPricingRace, pricingInput, snapshotStatements, type Quote } from './commerce';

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
      // V2.0 Phase 08: sent only by apps that show the price breakdown. Without it no promotion is applied, so an
      // older app is charged exactly the sum it displays.
      pricing: pricingInput.optional(),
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
    // V2.0 Phase 10: only with the owner's reservation policy (null otherwise, and then nothing here changes). Goods held by
    // orders whose time is over are given back first, so this customer can buy them.
    const reserve = await reservePolicy(c.env, s), holds = reserve && reserveApplies(reserve, paymentMethod) ? reserve : null;
    if (reserve) await expireReservations(c.env, ctxOf(c));
    const priced = await priceLines(c.env.DB, input.items);
    // The total is always computed here from current prices — a client-sent amount is never used.
    const itemsTotal = priced.reduce((sum, l) => sum + l.price * l.quantity, 0);
    const discountTotal = priced.reduce((sum, l) => sum + (l.compare > l.price ? (l.compare - l.price) * l.quantity : 0), 0);
    // The courier fee is a separate line added on top of the goods (never taken from the client). Without a tariff
    // the order is accepted with the fee marked "to be confirmed" — never a guessed amount.
    const fee = deliveryFeeFor(s, itemsTotal, input.fulfillment);
    let deliveryFee = fee.amount, deliveryFeePending = fee.pending, total = itemsTotal + fee.amount, savings = discountTotal;
    const commerce = await commerceState(c.env, s);
    let quote: Quote | null = null;
    const requote = () => buildQuote(c.env, s, commerce, { lines: priced, fulfillment: input.fulfillment, customer, phone: input.phone, promoCode: input.pricing?.promoCode, bonusPoints: input.pricing?.bonusPoints });
    const quoteChanged = (fresh: Quote) => c.json({ error: { code: 'QUOTE_CHANGED', message: 'Narx yoki aksiya oʻzgardi. Yangilangan summani tekshirib, qayta tasdiqlang.' }, quote: fresh.view }, 409);
    if (input.pricing) {
      await guardCode(c.env, clientIp(c), input.pricing.promoCode);
      quote = await requote();
      if (quote.view.quote !== input.pricing.quote) return quoteChanged(quote);
      deliveryFee = quote.view.delivery.fee; deliveryFeePending = quote.view.delivery.pending; total = quote.view.total;
      savings += quote.view.discountTotal;
      if (!total && (paymentMethod === 'payme' || paymentMethod === 'click')) fail(409, 'NOTHING_TO_PAY', 'Toʻlanadigan summa yoʻq — boshqa toʻlov usulini tanlang');
    } else if (commerce?.loyalty && customer) {
      // An older app of a signed-in customer: same price as always, but the purchase earns its points.
      quote = await buildQuote(c.env, s, { ...commerce, promotions: false }, { lines: priced, fulfillment: input.fulfillment, customer });
    }
    if (deliveryFeePending && (paymentMethod === 'payme' || paymentMethod === 'click')) fail(409, 'DELIVERY_FEE_PENDING', 'Yetkazish narxi doʻkon tomonidan tasdiqlangach onlayn toʻlash mumkin. Hozir boshqa toʻlov usulini tanlang.');
    const token = input.orderToken || randomToken(), orderNumber = 'FM-' + Date.now().toString(36).toUpperCase() + '-' + randomToken().slice(0, 6).toUpperCase();
    try {
      await c.env.DB.batch([
        c.env.DB.prepare('INSERT INTO orders(order_number,access_hash,customer_name,phone,address,note,total,customer_id,delivery_lat,delivery_lng,delivery_details,fulfillment,payment_method,delivery_fee,delivery_fee_pending,discount_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(orderNumber, await sha256(token), input.customerName, input.phone, address, input.note, total, customer?.id ?? null, location?.lat ?? null, location?.lng ?? null, pickup ? '' : input.deliveryDetails, input.fulfillment, paymentMethod, deliveryFee, Number(deliveryFeePending), savings),
        ...priced.map(l => c.env.DB.prepare('INSERT INTO order_items(order_id,product_id,name,price,quantity,variant_id,variant_label) VALUES((SELECT id FROM orders WHERE order_number=?),?,?,?,?,?,?)').bind(orderNumber, l.productId, l.name, l.price, l.quantity, l.variantId, l.label)),
        // Gifts are ordinary stock-checked lines whose price the snapshot discounts in full.
        ...(quote?.view.lines.filter(l => l.gift) || []).map(l => c.env.DB.prepare('INSERT INTO order_items(order_id,product_id,name,price,quantity,variant_id,variant_label) VALUES((SELECT id FROM orders WHERE order_number=?),?,?,?,?,?,?)').bind(orderNumber, l.productId, l.name, l.price, l.quantity, l.variantId, l.variant)),
        ...(quote && quote.policyVersion ? await snapshotStatements(c.env.DB, orderNumber, quote, customer?.id ?? null, input.phone) : []),
        ...(holds ? [reserveStatement(c.env.DB, orderNumber, holds)] : []),
      ]);
    } catch (error) {
      // Two simultaneous retries of the same checkout: the second one loses the UNIQUE(access_hash) race → same order.
      const existing = input.orderToken && String(error).includes('UNIQUE') ? await existingOrderFor(c, input.orderToken) : null;
      if (existing) return c.json({ order: existing }, 200);
      // The last promo use or the same points went to a simultaneous order: nothing was written — show the new price.
      if (input.pricing && isPricingRace(error)) return quoteChanged(await requote());
      // The last gift left the stock meanwhile: the customer's own goods are checked again, then the new terms are shown.
      if (quote?.view.lines.some(l => l.gift) && String(error).includes('OUT_OF_STOCK')) { await priceLines(c.env.DB, input.items); return quoteChanged(await requote()); }
      throw error;
    }
    const order = await c.env.DB.prepare('SELECT id FROM orders WHERE order_number=?').bind(orderNumber).first<{ id: number }>();
    if (!order) fail(500, 'ORDER_FAILED', 'Buyurtma yaratilmadi');
    await orderEvent(c.env.DB, order!.id, 'customer', customer?.id ?? null, 'order_created', { location: !!location, fulfillment: input.fulfillment, payment: paymentMethod });
    // Lock-screen safe: order reference, item count and total only — no name, phone or address.
    linkOrder(c.env, ctxOf(c), order!.id, input.analyticsSession);
    const units = priced.reduce((a, l) => a + l.quantity, 0);
    await notify(c.env, ctxOf(c), { audience: 'staff', orderId: order!.id, kind: 'new_order', title: 'Yangi buyurtma!', body: `Fayz Market'ga yangi buyurtma kelib tushdi. ${orderNumber} · ${units} dona · ${money(total)}${pickup ? ' · olib ketish' : ''}` });
    return c.json({ order: { id: order!.id, orderNumber, total, status: 'new', accessToken: token, fulfillment: input.fulfillment, paymentMethod, paymentStatus: 'pending', deliveryFee, deliveryFeePending, discountTotal: savings } }, 201);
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
