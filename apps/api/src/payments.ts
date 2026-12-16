// Checkout payment/fulfilment options, order payment status, and the Payme / Click merchant endpoints.
//
// Rules that hold everywhere (API code + D1 triggers in 0007_v1_storefront.sql):
//  • The amount is always the order total computed by the server; a client-sent amount is never trusted.
//  • An order becomes "paid" only when money is in the ledger (an employee recorded it) or a provider performed
//    the exact total. Creating an order never marks it paid.
//  • Every provider callback is idempotent (UNIQUE(provider, provider_txn_id)); at most one live transaction per order.
//  • Every transaction records whether it came from the provider's sandbox (`mode`): sandbox money is never counted as money.
//  • What the system must not decide alone (money may have been taken but the order is closed) goes to `payment_reviews`
//    («Tekshirish kerak»). Nothing is refunded automatically. Compared with the official documents: docs/v2/PAYMENT_PROVIDERS.md
//  • Payme requests are authenticated with the merchant key (HTTP Basic), Click requests with the MD5 signature.
//  • Card numbers / CVV never reach this server — online payment happens on the provider's own page.
import { z } from 'zod';
import type { App, Bindings } from './lib';
import { audit, fail, idFrom, isDevelopment, isProduction, limitOr429, orderEvent, ownerOnly, parse, putSettings, settingsMap, staffOnly } from './lib';
import { isFeatureEnabled } from './features';
import { safeEqual } from './password';
import { authorizedOrder } from './delivery';
import { notify, pushCustomer } from './push';

export const PAYMENT_METHODS = ['cash', 'card_terminal', 'bank_transfer', 'payme', 'click'] as const;
export type PaymentMethod = typeof PAYMENT_METHODS[number];
export const PAYMENT_LABELS: Record<PaymentMethod, string> = { cash: 'Naqd pul', card_terminal: 'Karta (terminal orqali)', bank_transfer: 'Bank oʻtkazmasi', payme: 'Payme', click: 'Click' };
const OFFLINE = ['cash', 'card_terminal', 'bank_transfer'] as const;
const ONLINE = ['payme', 'click'] as const;
type Store = { address: string; lat: number | null; lng: number | null };
type OrderPayRow = { id: number; order_number: string; total: number; status: string; payment_method: PaymentMethod; payment_status: string; customer_id: number | null; delivery_fee_pending?: number; paid_at?: string | null; payment_note?: string };
const ctxOf = (c: { executionCtx: unknown }) => { try { return c.executionCtx as { waitUntil(p: Promise<unknown>): void }; } catch { return undefined; } };

export const paymeKey = (env: Bindings, s: Record<string, string>) => (s.payme_mode === 'production' ? env.PAYME_KEY : env.PAYME_TEST_KEY) || '';
/**
 * Real customers may pay online only behind the flag `online_payments`. In production the sandbox is never offered: an order could
 * be «paid» with a test card. Sandbox checks belong to staging; local development talks to a mock.
 */
const onlineAllowed = (env: Bindings, s: Record<string, string>) => isDevelopment(env) || isFeatureEnabled(s, 'online_payments', env);
const paymeMode = (s: Record<string, string>) => (s.payme_mode === 'production' ? 'live' : 'test') as 'live' | 'test';
/** An online method is offered only when it is allowed, switched on AND its merchant credentials exist. */
export const onlineReady: Record<'payme' | 'click', (env: Bindings, s: Record<string, string>) => boolean> = {
  payme: (env, s) => onlineAllowed(env, s) && !(isProduction(env) && paymeMode(s) === 'test') && s.payme_enabled === '1' && /^[0-9a-f]{24}$/i.test(s.payme_merchant_id || '') && !!paymeKey(env, s),
  click: (env, s) => onlineAllowed(env, s) && s.click_enabled === '1' && /^\d{1,12}$/.test(s.click_service_id || '') && /^\d{1,12}$/.test(s.click_merchant_id || '') && !!env.CLICK_SECRET_KEY,
};

const wholeSoum = (v: string | undefined) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n > 0 ? n : 0; };
export const DELIVERY_FEE_MODES = ['fixed', 'free', 'quote'] as const;
export type DeliveryFeeMode = typeof DELIVERY_FEE_MODES[number];
/** 'fixed' tariff, 'free' delivery, or 'quote' — no tariff yet: the fee is confirmed by staff, never guessed. */
export function deliveryFeeMode(s: Record<string, string>): DeliveryFeeMode {
  const mode = s.delivery_fee_mode as DeliveryFeeMode;
  if (DELIVERY_FEE_MODES.includes(mode)) return mode;
  return wholeSoum(s.delivery_fee) > 0 ? 'fixed' : 'quote'; // database without migration 0009
}
/** Courier fee added on top of the goods (0 for pickup, free delivery, or above the free-delivery threshold). */
export function deliveryFeeFor(s: Record<string, string>, itemsTotal: number, fulfillment: 'delivery' | 'pickup') {
  if (fulfillment === 'pickup') return { amount: 0, pending: false };
  const mode = deliveryFeeMode(s), fee = wholeSoum(s.delivery_fee), freeFrom = wholeSoum(s.delivery_free_from);
  if (mode === 'free' || (freeFrom > 0 && itemsTotal >= freeFrom)) return { amount: 0, pending: false };
  if (mode === 'quote' || !fee) return { amount: 0, pending: true };
  return { amount: fee, pending: false };
}

export function checkoutOptions(env: Bindings, s: Record<string, string>, store: Store) {
  const offline = OFFLINE.filter(m => (s[`payment_${m}`] ?? (m === 'cash' ? '1' : '0')) === '1');
  const payments: { method: PaymentMethod; label: string; online: boolean }[] = [
    ...offline.map(method => ({ method, label: PAYMENT_LABELS[method], online: false })),
    ...ONLINE.filter(m => onlineReady[m](env, s)).map(method => ({ method, label: PAYMENT_LABELS[method], online: true })),
  ];
  if (!payments.length) payments.push({ method: 'cash', label: PAYMENT_LABELS.cash, online: false }); // checkout is never left without a way to pay
  const pickup = s.fulfillment_pickup === '1' && store.address.trim().length >= 5;
  return {
    deliveryFeeMode: deliveryFeeMode(s), deliveryFee: deliveryFeeMode(s) === 'fixed' ? wholeSoum(s.delivery_fee) : 0, deliveryFreeFrom: wholeSoum(s.delivery_free_from),
    fulfillment: pickup ? ['delivery', 'pickup'] as const : ['delivery'] as const,
    payments,
    bankTransferDetails: offline.includes('bank_transfer') ? s.bank_transfer_details || '' : '',
    pickupAddress: pickup ? store.address : '',
  };
}

/** Payment block of an order, as the customer sees it (no ledger internals). */
export function customerPaymentView(row: OrderPayRow & { fulfillment?: string; delivery_fee_pending?: number }, s: Record<string, string>) {
  const open = ['pending', 'failed', 'verifying'].includes(row.payment_status) && row.status !== 'cancelled';
  return {
    method: row.payment_method, status: row.payment_status, paidAt: row.paid_at ?? null,
    note: row.payment_status === 'failed' ? row.payment_note || '' : '',
    bankTransferDetails: row.payment_method === 'bank_transfer' && open ? s.bank_transfer_details || '' : '',
    canClaimTransfer: row.payment_method === 'bank_transfer' && ['pending', 'failed'].includes(row.payment_status) && row.status !== 'cancelled',
    canPayOnline: (row.payment_method === 'payme' || row.payment_method === 'click') && open && !row.delivery_fee_pending,
  };
}

/** Staff view: status plus manual ledger and provider transactions. */
export async function adminPaymentView(db: D1Database, orderId: number) {
  const txns = (await db.prepare('SELECT id,provider,provider_txn_id AS providerTxnId,amount,state,created_ms AS createdMs,performed_ms AS performedMs,cancelled_ms AS cancelledMs,cancel_reason AS cancelReason,detail,mode FROM payment_transactions WHERE order_id=? ORDER BY id DESC').bind(orderId).all()).results;
  return { transactions: txns };
}

/** Marks an order paid when the manual ledger covers the total (called right after a payment row is inserted). */
export const settleFromLedger = (db: D1Database, orderId: number) => db.prepare(
  "UPDATE orders SET payment_status='paid',paid_at=CURRENT_TIMESTAMP,payment_note='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status IN ('pending','verifying','failed') AND (SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=?) >= total",
).bind(orderId, orderId);

// ======================================================================= Payme (Merchant API, JSON-RPC 2.0)
const PAYME_TIMEOUT_MS = 43_200_000; // 12 h: Payme's limit for an unperformed transaction
type Rpc = { result?: unknown; error?: { code: number; message: { uz: string; ru: string; en: string }; data?: string } };
const rpcError = (code: number, uz: string, ru: string, en: string, data?: string): Rpc => ({ error: { code, message: { uz, ru, en }, ...(data ? { data } : {}) } });
const PE = {
  parse: rpcError(-32700, 'JSON xato', 'Ошибка парсинга JSON', 'Parse error'),
  request: rpcError(-32600, 'Soʻrov notoʻgʻri', 'Неверный запрос', 'Invalid request'),
  auth: rpcError(-32504, 'Ruxsat yoʻq', 'Недостаточно привилегий для выполнения метода', 'Insufficient privileges'),
  method: rpcError(-32601, 'Metod topilmadi', 'Метод не найден', 'Method not found'),
  system: rpcError(-32400, 'Tizim xatosi', 'Системная ошибка', 'System error'),
  amount: rpcError(-31001, 'Summa notoʻgʻri', 'Неверная сумма', 'Invalid amount'),
  txn: rpcError(-31003, 'Tranzaksiya topilmadi', 'Транзакция не найдена', 'Transaction not found'),
  cannotCancel: rpcError(-31007, 'Buyurtma bajarilgan, bekor qilib boʻlmaydi', 'Заказ выполнен. Невозможно отменить транзакцию', 'Order completed, transaction cannot be cancelled'),
  cannotPerform: rpcError(-31008, 'Amalni bajarib boʻlmaydi', 'Невозможно выполнить операцию', 'Unable to perform operation'),
  order: rpcError(-31050, 'Buyurtma topilmadi', 'Заказ не найден', 'Order not found', 'order_id'),
  orderBusy: rpcError(-31051, 'Buyurtma toʻlangan yoki boshqa toʻlovni kutmoqda', 'Заказ оплачен или ожидает другую оплату', 'Order is paid or awaits another payment', 'order_id'),
};
type TxnRow = { id: number; order_id: number; provider: 'payme' | 'click'; provider_txn_id: string; amount: number; state: 'created' | 'performed' | 'cancelled' | 'refunded'; mode: 'live' | 'test' | 'unknown'; provider_time: number | null; created_ms: number; performed_ms: number | null; cancelled_ms: number | null; cancel_reason: number | null };
/** Twelve hours from the moment Payme created the transaction (its own `time`). */
const paymeExpired = (t: Pick<TxnRow, 'provider_time' | 'created_ms'>) => Date.now() - (t.provider_time || t.created_ms) > PAYME_TIMEOUT_MS;
const paymeState = (t: TxnRow) => ({ created: 1, performed: 2, cancelled: -1, refunded: -2 })[t.state];
const txnBy = (db: D1Database, provider: string, providerId: string) => db.prepare('SELECT * FROM payment_transactions WHERE provider=? AND provider_txn_id=?').bind(provider, providerId).first<TxnRow>();
const orderFor = (db: D1Database, id: number) => db.prepare('SELECT id,order_number,total,status,payment_method,payment_status,customer_id,delivery_fee_pending FROM orders WHERE id=?').bind(id).first<OrderPayRow>();

async function paymeOrder(db: D1Database, account: unknown, amount: unknown): Promise<{ order?: OrderPayRow; error?: Rpc }> {
  const orderId = Number((account as { order_id?: unknown } | null)?.order_id);
  if (!Number.isSafeInteger(orderId) || orderId < 1) return { error: PE.order };
  const order = await orderFor(db, orderId);
  if (!order || order.payment_method !== 'payme') return { error: PE.order };
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount !== order.total * 100) return { error: PE.amount };
  // Without the agreed delivery price the total is not final yet: nobody may pay it, however the link was made.
  if (order.status === 'cancelled' || order.delivery_fee_pending || ['paid', 'refunded', 'cancelled'].includes(order.payment_status)) return { error: PE.orderBusy };
  return { order };
}
type Ctx = { waitUntil(p: Promise<unknown>): void } | undefined;
/** The event is written by the same batch, and only when the step before it really changed a row: repeats leave nothing twice. */
const eventIfChanged = (db: D1Database, orderId: number, event: string, detail: unknown) => db.prepare("INSERT INTO order_events(order_id,actor_type,actor_id,event,detail) SELECT ?,'system',NULL,?,? WHERE changes()>0").bind(orderId, event, JSON.stringify(detail));
const txnById = (db: D1Database, id: number) => db.prepare('SELECT * FROM payment_transactions WHERE id=?').bind(id).first<TxnRow>();

export type ReviewKind = 'confirm_refused' | 'amount_mismatch' | 'refunded_open_order';
/** Puts a case in front of the owner, once per event. No money moves and no status changes here. */
async function needsReview(env: Bindings, ctx: Ctx, t: { id: number | null; order_id: number; provider: string }, kind: ReviewKind) {
  const row = await env.DB.prepare('INSERT INTO payment_reviews(order_id,txn_id,kind,event_key) VALUES(?,?,?,?) ON CONFLICT(event_key) DO NOTHING RETURNING id').bind(t.order_id, t.id, kind, `${kind}:${t.provider}:${t.id ?? `order-${t.order_id}`}`).first<{ id: number }>();
  if (!row) return;
  const order = await orderFor(env.DB, t.order_id);
  await notify(env, ctx, { audience: 'staff', orderId: t.order_id, kind: 'payment_review', key: `payment-review:${row.id}`, push: false, title: `Toʻlovni tekshiring ${order?.order_number ?? ''}`.trim(), body: 'Sozlamalar → Toʻlovlar' });
}
async function closeTxn(env: Bindings, ctx: Ctx, t: TxnRow, reason: number, note: string): Promise<{ state: 'cancelled' | 'refunded'; at: number }> {
  const now = Date.now(), db = env.DB, refund = t.state === 'performed';
  const [done] = await db.batch(refund ? [
    db.prepare("UPDATE payment_transactions SET state='refunded',cancelled_ms=?,cancel_reason=? WHERE id=? AND state='performed'").bind(now, reason, t.id),
    eventIfChanged(db, t.order_id, 'payment_refunded', { provider: t.provider, reason }),
    db.prepare("UPDATE orders SET payment_status='refunded',payment_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status='paid' AND EXISTS(SELECT 1 FROM payment_transactions WHERE id=? AND state='refunded')").bind(note, t.order_id, t.id),
  ] : [
    db.prepare("UPDATE payment_transactions SET state='cancelled',cancelled_ms=?,cancel_reason=? WHERE id=? AND state='created'").bind(now, reason, t.id),
    eventIfChanged(db, t.order_id, 'payment_failed', { provider: t.provider, reason }),
    db.prepare("UPDATE orders SET payment_status='failed',payment_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status='verifying' AND NOT EXISTS(SELECT 1 FROM payment_transactions WHERE order_id=? AND state IN ('created','performed'))").bind(note, t.order_id, t.order_id),
    // The provider itself ended a confirmation we had refused: the customer's money is not with the shop, nothing is left to check.
    db.prepare("UPDATE payment_reviews SET resolved_at=CURRENT_TIMESTAMP,note='Provayder toʻlovni oʻzi bekor qildi' WHERE txn_id=? AND kind='confirm_refused' AND resolved_at IS NULL AND ?='payme'").bind(t.id, t.provider),
  ]);
  if (!done.meta.changes) {
    const real = (await txnById(db, t.id))!; // another request was first: its answer is the answer
    if (real.state === 'performed') return closeTxn(env, ctx, real, reason, note); // it was performed a moment ago, so this is a refund
    return { state: real.state === 'refunded' ? 'refunded' : 'cancelled', at: real.cancelled_ms ?? now };
  }
  if (refund && (await orderFor(db, t.order_id))?.status !== 'cancelled') await needsReview(env, ctx, t, 'refunded_open_order'); // the goods are still reserved or on their way
  return { state: refund ? 'refunded' : 'cancelled', at: now };
}
/** Time of the payment, or null when the database refused it (cancelled order, other total, already paid). */
async function performTxn(env: Bindings, ctx: Ctx, t: TxnRow): Promise<number | null> {
  const now = Date.now(), db = env.DB;
  let first: D1Result;
  try {
    [first] = await db.batch([
      db.prepare("UPDATE payment_transactions SET state='performed',performed_ms=? WHERE id=? AND state='created'").bind(now, t.id),
      eventIfChanged(db, t.order_id, 'payment_received', { provider: t.provider, amount: t.amount, ...(t.mode === 'test' ? { test: true } : {}) }),
      db.prepare("UPDATE orders SET payment_status='paid',paid_at=CURRENT_TIMESTAMP,payment_note='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status IN ('pending','verifying','failed') AND EXISTS(SELECT 1 FROM payment_transactions WHERE id=? AND state='performed')").bind(t.order_id, t.id),
    ]);
  } catch (error) { console.error(JSON.stringify({ event: 'payment_perform_refused', provider: t.provider, txn: t.id, error: String(error) })); return null; }
  if (!first.meta.changes) { const real = await txnById(db, t.id); return real?.state === 'performed' ? real.performed_ms : null; } // the same confirmation came twice at once
  const order = (await orderFor(db, t.order_id))!;
  await notify(env, ctx, { audience: 'staff', orderId: t.order_id, kind: 'payment', title: `${t.mode === 'test' ? 'SINOV toʻlovi' : 'Toʻlov qabul qilindi'} ${order.order_number}`, body: `${PAYMENT_LABELS[t.provider]} orqali` });
  await pushCustomer(env, ctx, order.customer_id, { orderId: t.order_id, kind: 'payment_paid', title: 'Toʻlov qabul qilindi', body: order.order_number });
  return now;
}

/** `given` settings: the self-test asks «would it work if it were on?» before the owner switches it on. */
export async function handlePayme(env: Bindings, ctx: Ctx, authorization: string, body: unknown, settings?: Record<string, string>): Promise<{ id: unknown } & Rpc> {
  const req = body as { id?: unknown; method?: string; params?: Record<string, any> } | null;
  const id = req?.id ?? null;
  const s = settings ?? await settingsMap(env.DB), key = paymeKey(env, s);
  let given = '';
  try { given = authorization.startsWith('Basic ') ? atob(authorization.slice(6).trim()) : ''; } catch { given = ''; }
  // Switched off = nothing new may start. A payment already on its way is still confirmed or cancelled: that money must not get lost.
  const starts = req?.method === 'CheckPerformTransaction' || req?.method === 'CreateTransaction';
  if (!key || !safeEqual(given, `Paycom:${key}`) || (s.payme_enabled !== '1' && (starts || !req?.method))) return { id, ...PE.auth };
  if (!req || typeof req.method !== 'string' || typeof req.params !== 'object' || !req.params) return { id, ...PE.request };
  const p = req.params;
  const db = env.DB;
  switch (req.method) {
    case 'CheckPerformTransaction': {
      const check = await paymeOrder(db, p.account, p.amount);
      if (check.error) return { id, ...check.error };
      const live = await db.prepare("SELECT id FROM payment_transactions WHERE order_id=? AND state IN ('created','performed')").bind(check.order!.id).first();
      return live ? { id, ...PE.orderBusy } : { id, result: { allow: true } };
    }
    case 'CreateTransaction': {
      if (typeof p.id !== 'string' || !p.id || p.id.length > 64) return { id, ...PE.request };
      const existing = await txnBy(db, 'payme', p.id);
      if (existing) {
        if (existing.state !== 'created' || String(existing.order_id) !== String(p.account?.order_id) || existing.amount * 100 !== p.amount) return { id, ...PE.cannotPerform };
        if (paymeExpired(existing)) { await closeTxn(env, ctx, existing, 4, 'Payme: muddati oʻtdi'); return { id, ...PE.cannotPerform }; }
        return { id, result: { create_time: existing.created_ms, transaction: String(existing.id), state: 1 } };
      }
      const check = await paymeOrder(db, p.account, p.amount);
      if (check.error) return { id, ...check.error };
      const order = check.order!, now = Date.now();
      if (paymeExpired({ provider_time: Number(p.time) || null, created_ms: now })) return { id, ...PE.cannotPerform };
      try {
        const [inserted] = await db.batch([
          db.prepare("INSERT INTO payment_transactions(order_id,provider,provider_txn_id,amount,state,provider_time,created_ms,mode) VALUES(?,'payme',?,?,'created',?,?,?) RETURNING id").bind(order.id, p.id, order.total, Number(p.time) || now, now, paymeMode(s)),
          db.prepare("UPDATE orders SET payment_status='verifying',payment_note='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status IN ('pending','failed')").bind(order.id),
        ]);
        const txnId = (inserted.results as { id: number }[])[0].id;
        await orderEvent(db, order.id, 'system', null, 'payment_started', { provider: 'payme' });
        return { id, result: { create_time: now, transaction: String(txnId), state: 1 } };
      } catch (error) {
        if (!String(error).includes('UNIQUE')) throw error;
        // The same request twice at once gets the first one's answer; another transaction for an order that already waits for a
        // payment gets -31008 (sandbox rule for one-time accounts).
        const same = await txnBy(db, 'payme', p.id);
        return same?.state === 'created' && same.order_id === order.id ? { id, result: { create_time: same.created_ms, transaction: String(same.id), state: 1 } } : { id, ...PE.cannotPerform };
      }
    }
    case 'PerformTransaction': {
      const t = typeof p.id === 'string' ? await txnBy(db, 'payme', p.id) : null;
      if (!t) return { id, ...PE.txn };
      if (t.state === 'performed') return { id, result: { transaction: String(t.id), perform_time: t.performed_ms, state: 2 } };
      if (t.state !== 'created') return { id, ...PE.cannotPerform };
      if (paymeExpired(t)) { await closeTxn(env, ctx, t, 4, 'Payme: muddati oʻtdi'); return { id, ...PE.cannotPerform }; }
      const at = await performTxn(env, ctx, t);
      if (!at) { await needsReview(env, ctx, t, 'confirm_refused'); return { id, ...PE.cannotPerform }; } // Payme now cancels it; closeTxn then closes the case
      return { id, result: { transaction: String(t.id), perform_time: at, state: 2 } };
    }
    case 'CancelTransaction': {
      const t = typeof p.id === 'string' ? await txnBy(db, 'payme', p.id) : null;
      if (!t) return { id, ...PE.txn };
      const reason = Number.isSafeInteger(p.reason) ? p.reason : 0;
      if (t.state === 'cancelled' || t.state === 'refunded') return { id, result: { transaction: String(t.id), cancel_time: t.cancelled_ms, state: paymeState(t) } };
      if (t.state === 'performed') {
        const order = await orderFor(db, t.order_id);
        if (order?.status === 'delivered') return { id, ...PE.cannotCancel };
      }
      const closed = await closeTxn(env, ctx, t, reason, `Payme bekor qildi (sabab ${reason})`);
      return { id, result: { transaction: String(t.id), cancel_time: closed.at, state: closed.state === 'cancelled' ? -1 : -2 } };
    }
    case 'CheckTransaction': {
      const t = typeof p.id === 'string' ? await txnBy(db, 'payme', p.id) : null;
      if (!t) return { id, ...PE.txn };
      return { id, result: { create_time: t.created_ms, perform_time: t.performed_ms || 0, cancel_time: t.cancelled_ms || 0, transaction: String(t.id), state: paymeState(t), reason: t.cancel_reason ?? null } };
    }
    case 'GetStatement': {
      const from = Number(p.from), to = Number(p.to);
      if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return { id, ...PE.request };
      const rows = (await db.prepare("SELECT * FROM payment_transactions WHERE provider='payme' AND provider_time BETWEEN ? AND ? ORDER BY provider_time LIMIT 1000").bind(from, to).all<TxnRow>()).results;
      return { id, result: { transactions: rows.map(t => ({ id: t.provider_txn_id, time: t.provider_time, amount: t.amount * 100, account: { order_id: String(t.order_id) }, create_time: t.created_ms, perform_time: t.performed_ms || 0, cancel_time: t.cancelled_ms || 0, transaction: String(t.id), state: paymeState(t), reason: t.cancel_reason ?? null, receivers: null })) } };
    }
    default: return { id, ...PE.method };
  }
}

// ======================================================================= Click (SHOP API: prepare / complete)
type ClickReply = Record<string, string | number>;
const md5 = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('MD5', new TextEncoder().encode(value)))).map(b => b.toString(16).padStart(2, '0')).join('');
export const clickSignString = (f: Record<string, string>, key: string) => `${f.click_trans_id ?? ''}${f.service_id ?? ''}${key}${f.merchant_trans_id ?? ''}${f.action === '1' ? f.merchant_prepare_id ?? '' : ''}${f.amount ?? ''}${f.action ?? ''}${f.sign_time ?? ''}`;

export async function handleClick(env: Bindings, ctx: Ctx, action: 0 | 1, f: Record<string, string>, settings?: Record<string, string>): Promise<ClickReply> {
  const base = { click_trans_id: f.click_trans_id ?? '', merchant_trans_id: f.merchant_trans_id ?? '' };
  const err = (error: number, error_note: string): ClickReply => ({ ...base, error, error_note });
  const s = settings ?? await settingsMap(env.DB), key = env.CLICK_SECRET_KEY || '';
  if (!key || (s.click_enabled !== '1' && action === 0)) return err(-8, 'Error in request from click'); // off: no new payment, but a charged one is still taken
  if (!/^[0-9a-f]{32}$/i.test(f.sign_string || '') || !safeEqual((await md5(clickSignString(f, key))).toLowerCase(), f.sign_string.toLowerCase())) return err(-1, 'SIGN CHECK FAILED!');
  if (f.action !== String(action)) return err(-3, 'Action not found');
  if (f.service_id !== s.click_service_id) return err(-8, 'Error in request from click');
  if (!/^\d{1,30}$/.test(f.click_trans_id || '')) return err(-8, 'Error in request from click');
  const orderId = Number(f.merchant_trans_id);
  const order = Number.isSafeInteger(orderId) && orderId > 0 ? await orderFor(env.DB, orderId) : null;
  if (!order || order.payment_method !== 'click') return err(-5, 'User does not exist');
  const db = env.DB;
  if (Math.round(Number(f.amount) * 100) !== order.total * 100) {
    // At Complete the card has been charged already: a difference is for a person to look at.
    if (action === 1 && f.error === '0') await needsReview(env, ctx, { id: (await txnBy(db, 'click', f.click_trans_id))?.id ?? null, order_id: order.id, provider: 'click' }, 'amount_mismatch');
    return err(-2, 'Incorrect parameter amount');
  }
  if (action === 0) {
    if (['paid', 'refunded'].includes(order.payment_status)) return err(-4, 'Already paid');
    if (order.status === 'cancelled' || order.payment_status === 'cancelled') return err(-9, 'Transaction cancelled');
    if (order.delivery_fee_pending) return err(-5, 'User does not exist'); // the total is not final yet
    const existing = await txnBy(db, 'click', f.click_trans_id);
    if (existing && existing.order_id !== order.id) return err(-8, 'Error in request from click');
    if (existing) return existing.state === 'created' ? { ...base, merchant_prepare_id: existing.id, error: 0, error_note: 'Success' } : existing.state === 'performed' ? err(-4, 'Already paid') : err(-9, 'Transaction cancelled');
    // A newer Click attempt supersedes an unfinished older one for the same order.
    await db.prepare("UPDATE payment_transactions SET state='cancelled',cancelled_ms=?,cancel_reason=0 WHERE order_id=? AND provider='click' AND state='created'").bind(Date.now(), order.id).run();
    const now = Date.now();
    try {
      const [inserted] = await db.batch([
        db.prepare("INSERT INTO payment_transactions(order_id,provider,provider_txn_id,amount,state,provider_time,created_ms,mode) VALUES(?,'click',?,?,'created',?,?,'live') RETURNING id").bind(order.id, f.click_trans_id, order.total, now, now),
        db.prepare("UPDATE orders SET payment_status='verifying',payment_note='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status IN ('pending','failed','verifying')").bind(order.id),
      ]);
      await orderEvent(db, order.id, 'system', null, 'payment_started', { provider: 'click' });
      return { ...base, merchant_prepare_id: (inserted.results as { id: number }[])[0].id, error: 0, error_note: 'Success' };
    } catch (error) { if (String(error).includes('UNIQUE')) return err(-4, 'Already paid'); throw error; }
  }
  const t = await db.prepare("SELECT * FROM payment_transactions WHERE id=? AND provider='click' AND provider_txn_id=?").bind(Number(f.merchant_prepare_id) || 0, f.click_trans_id).first<TxnRow>();
  if (!t || t.order_id !== order.id) return err(-6, 'Transaction does not exist');
  if (t.state === 'performed') return err(-4, 'Already paid');
  // error=0 means the card was charged. Click then accepts only success, -4 or -9; when we cannot take the payment, the owner has to
  // check it in the Click cabinet — nothing is refunded from here.
  const charged = f.error === '0';
  if (t.state !== 'created') { if (charged) await needsReview(env, ctx, t, 'confirm_refused'); return err(-9, 'Transaction cancelled'); }
  if (Number(f.error) < 0) { await closeTxn(env, ctx, t, Number(f.error), `Click: ${(f.error_note || 'toʻlov bekor qilindi').slice(0, 120)}`); return err(-9, 'Transaction cancelled'); }
  const at = await performTxn(env, ctx, t);
  if (!at) {
    if (charged) await needsReview(env, ctx, t, 'confirm_refused');
    const closed = order.status === 'cancelled' || (await orderFor(db, order.id))?.status === 'cancelled' || (await txnById(db, t.id))?.state === 'cancelled';
    return closed ? err(-9, 'Transaction cancelled') : err(-7, 'Failed to update user');
  }
  return { ...base, merchant_confirm_id: t.id, error: 0, error_note: 'Success' };
}

// ======================================================================= Self-tests for Admin → Integratsiyalar
/** Calls the real Payme handler with the stored key (and with a wrong one) — proves endpoint + key, not the bank. */
export async function paymeSelfTest(env: Bindings, s: Record<string, string>) {
  const key = paymeKey(env, s);
  const auth = 'Basic ' + btoa(`Paycom:${key}`);
  const ok = await handlePayme(env, undefined, auth, { id: 1, method: 'CheckPerformTransaction', params: { amount: 100, account: { order_id: '0' } } }, s);
  const bad = await handlePayme(env, undefined, 'Basic ' + btoa('Paycom:wrong-key'), { id: 2, method: 'CheckPerformTransaction', params: { amount: 100, account: { order_id: '0' } } }, s);
  if (ok.error?.code !== -31050) throw new Error(`Endpoint kutilgan javob bermadi (${ok.error?.code ?? 'natija'})`);
  if (bad.error?.code !== -32504) throw new Error('Notoʻgʻri kalit rad etilmadi');
  return `Ichki tekshiruv: /payments/payme endpointi ${s.payme_mode === 'production' ? 'production' : 'test (sandbox)'} kaliti bilan ishlaydi, notoʻgʻri kalit rad etiladi. Toʻliq tekshiruv — Payme kabinetidagi sandbox testlari.`;
}
export async function clickSelfTest(env: Bindings, s: Record<string, string>) {
  const f: Record<string, string> = { click_trans_id: '1', service_id: s.click_service_id, click_paydoc_id: '1', merchant_trans_id: '0', amount: '1000', action: '0', error: '0', error_note: 'Success', sign_time: '2026-01-01 00:00:00' };
  const signed = await handleClick(env, undefined, 0, { ...f, sign_string: await md5(clickSignString(f, env.CLICK_SECRET_KEY || '')) }, s);
  const forged = await handleClick(env, undefined, 0, { ...f, sign_string: await md5(clickSignString(f, 'wrong-key')) }, s);
  if (signed.error !== -5) throw new Error(`Endpoint kutilgan javob bermadi (${signed.error})`);
  if (forged.error !== -1) throw new Error('Soxta imzo rad etilmadi');
  return 'Ichki tekshiruv: /payments/click endpointi imzoni secret key bilan tekshiradi, soxta imzo rad etiladi. Toʻliq tekshiruv — Click merchant kabinetidagi test toʻlovi.';
}

// ======================================================================= Routes
export function registerPayments(app: App) {
  // ---------- Provider callbacks (server-to-server) ----------
  app.post('/payments/payme', async c => {
    let body: unknown;
    try { body = await c.req.json(); } catch { return c.json({ jsonrpc: '2.0', id: null, ...PE.parse }); }
    try { return c.json({ jsonrpc: '2.0', ...(await handlePayme(c.env, ctxOf(c), c.req.header('Authorization') || '', body)) }); }
    catch (error) { console.error(JSON.stringify({ event: 'payme_error', error: String(error) })); return c.json({ jsonrpc: '2.0', id: (body as { id?: unknown })?.id ?? null, ...PE.system }); }
  });
  for (const [path, action] of [['/payments/click/prepare', 0], ['/payments/click/complete', 1]] as const) {
    app.post(path, async c => {
      const form = Object.fromEntries(Object.entries(await c.req.parseBody().catch(() => ({}))).map(([k, v]) => [k, String(v)]));
      try { return c.json(await handleClick(c.env, ctxOf(c), action, form)); }
      catch (error) { console.error(JSON.stringify({ event: 'click_error', error: String(error) })); return c.json({ click_trans_id: form.click_trans_id ?? '', merchant_trans_id: form.merchant_trans_id ?? '', error: -7, error_note: 'Failed to update user' }); }
    });
  }

  // ---------- Customer (order token or account; see authorizedOrder) ----------
  app.post('/orders/:id/payment/claim', async c => {
    const row = await authorizedOrder(c, idFrom(c.req.param('id'))) as unknown as OrderPayRow;
    await limitOr429(c.env.DB, `pay-claim:${row.id}`, 5, 3600);
    if (row.payment_method !== 'bank_transfer') fail(409, 'NOT_BANK_TRANSFER', 'Bu buyurtma bank oʻtkazmasi bilan toʻlanmaydi');
    if (row.status === 'cancelled') fail(409, 'CANCELLED_ORDER', 'Buyurtma bekor qilingan');
    const res = await c.env.DB.prepare("UPDATE orders SET payment_status='verifying',payment_note='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status IN ('pending','failed')").bind(row.id).run();
    if (!res.meta.changes) fail(409, 'PAYMENT_STATE', 'Toʻlov holati allaqachon oʻzgargan');
    await orderEvent(c.env.DB, row.id, 'customer', row.customer_id, 'payment_claimed', { method: 'bank_transfer' });
    await notify(c.env, ctxOf(c), { audience: 'staff', orderId: row.id, kind: 'payment_claim', title: `Bank oʻtkazmasini tekshiring ${row.order_number}`, body: 'Mijoz pul oʻtkazganini bildirdi' });
    return c.json({ ok: true, status: 'verifying' });
  });
  /** Provider checkout page for an online-paid order; the amount comes from the order, never from the client. */
  app.get('/orders/:id/payment/link', async c => {
    const row = await authorizedOrder(c, idFrom(c.req.param('id'))) as unknown as OrderPayRow;
    const s = await settingsMap(c.env.DB);
    if (row.status === 'cancelled' || !['pending', 'failed', 'verifying'].includes(row.payment_status)) fail(409, 'PAYMENT_CLOSED', 'Bu buyurtma uchun toʻlov ochiq emas');
    if ((row as unknown as { delivery_fee_pending?: number }).delivery_fee_pending) fail(409, 'DELIVERY_FEE_PENDING', 'Yetkazish narxi hali tasdiqlanmagan — doʻkon narxni belgilagach toʻlay olasiz');
    if (row.payment_method === 'payme' && onlineReady.payme(c.env, s)) {
      const host = s.payme_mode === 'production' ? 'https://checkout.paycom.uz' : 'https://test.paycom.uz';
      return c.json({ provider: 'payme', url: `${host}/${btoa(`m=${s.payme_merchant_id};ac.order_id=${row.id};a=${row.total * 100};l=uz`)}` });
    }
    if (row.payment_method === 'click' && onlineReady.click(c.env, s)) {
      const q = new URLSearchParams({ service_id: s.click_service_id, merchant_id: s.click_merchant_id, amount: row.total.toFixed(2), transaction_param: String(row.id), ...(s.click_merchant_user_id ? { merchant_user_id: s.click_merchant_user_id } : {}) });
      return c.json({ provider: 'click', url: `https://my.click.uz/services/pay/?${q}` });
    }
    fail(409, 'ONLINE_UNAVAILABLE', 'Onlayn toʻlov hozircha mavjud emas — doʻkon bilan bogʻlaning');
  });

  // ---------- Owner: which methods checkout offers ----------
  app.put('/admin/payment-settings', async c => {
    ownerOnly(c);
    const input = await parse(c, z.object({ cash: z.boolean(), cardTerminal: z.boolean(), bankTransfer: z.boolean(), bankTransferDetails: z.string().trim().max(600), pickup: z.boolean(), deliveryFeeMode: z.enum(DELIVERY_FEE_MODES).optional(), deliveryFee: z.number().int().min(0).max(10_000_000).optional(), deliveryFreeFrom: z.number().int().min(0).max(1_000_000_000).optional() }).strict());
    const s = await settingsMap(c.env.DB);
    if (input.bankTransfer && input.bankTransferDetails.length < 10) fail(400, 'BANK_DETAILS', 'Bank oʻtkazmasi uchun rekvizitlarni toʻliq yozing (oluvchi, bank, hisob raqami)');
    // An older admin app sends only the amount: a positive fee means a fixed tariff, 0 means "not set" (unless free).
    const feeMode = input.deliveryFeeMode ?? (input.deliveryFee === undefined ? undefined : input.deliveryFee > 0 ? 'fixed' : deliveryFeeMode(s) === 'free' ? 'free' : 'quote');
    if (feeMode === 'fixed' && !(input.deliveryFee ?? wholeSoum(s.delivery_fee))) fail(400, 'DELIVERY_FEE', 'Belgilangan tarif uchun yetkazish narxini kiriting (yoki «Bepul» / «Operator aniqlaydi» ni tanlang)');
    if (input.pickup && (s.store_address || '').trim().length < 5) fail(400, 'STORE_ADDRESS', 'Olib ketish uchun avval doʻkon manzilini kiriting');
    if (!input.cash && !input.cardTerminal && !input.bankTransfer && !ONLINE.some(m => onlineReady[m](c.env, s))) fail(400, 'NO_METHOD', 'Kamida bitta toʻlov usuli yoqilgan boʻlishi kerak');
    await c.env.DB.batch(putSettings(c.env.DB, [['payment_cash', input.cash ? '1' : '0'], ['payment_card_terminal', input.cardTerminal ? '1' : '0'], ['payment_bank_transfer', input.bankTransfer ? '1' : '0'], ['bank_transfer_details', input.bankTransferDetails], ['fulfillment_pickup', input.pickup ? '1' : '0'], ...(input.deliveryFee !== undefined ? [['delivery_fee', String(input.deliveryFee)] as [string, string]] : []), ...(feeMode ? [['delivery_fee_mode', feeMode] as [string, string]] : []), ...(input.deliveryFreeFrom !== undefined ? [['delivery_free_from', String(input.deliveryFreeFrom)] as [string, string]] : [])]));
    await audit(c.env.DB, c.get('admin').id, 'payment.settings', 'checkout', { ...input, bankTransferDetails: input.bankTransferDetails ? 'set' : '' });
    return c.json({ ok: true });
  });

  // ---------- Staff ----------
  // «Toʻlovni tasdiqlash»: the staff member received the whole remaining amount (cash, terminal or bank transfer).
  // One ledger row for the remainder + paid status in one transaction. Safe to press twice or from two devices: the
  // database refuses a second row (ALREADY_PAID / OVERPAYMENT triggers) and the call answers «already paid».
  // Order status is untouched — confirming the order and receiving the money are separate steps.
  app.post('/admin/orders/:id/payment/confirm', async c => {
    staffOnly(c);
    const id = idFrom(c.req.param('id')), me = c.get('admin'), db = c.env.DB;
    const input = await parse(c, z.object({ reference: z.string().trim().max(120).default(''), note: z.string().trim().max(300).default('') }).strict());
    const read = () => db.prepare("SELECT o.total,o.status,o.payment_method AS method,o.payment_status AS paymentStatus,o.delivery_fee_pending AS feePending,(SELECT COALESCE(SUM(amount),0) FROM payments WHERE order_id=o.id) AS ledger,(SELECT COALESCE(SUM(amount),0) FROM payment_transactions WHERE order_id=o.id AND state='performed') AS online FROM orders o WHERE o.id=?").bind(id).first<{ total: number; status: string; method: string; paymentStatus: string; feePending: number; ledger: number; online: number }>();
    const order = await read();
    if (!order) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    if (order!.paymentStatus === 'paid') return c.json({ ok: true, alreadyPaid: true, paymentStatus: 'paid' });
    if (order!.status === 'cancelled' || !['pending', 'verifying', 'failed'].includes(order!.paymentStatus)) fail(409, 'PAYMENT_CLOSED', 'Bu buyurtma uchun toʻlov tasdiqlanmaydi (bekor qilingan yoki qaytarilgan)');
    if (order!.method === 'payme' || order!.method === 'click') fail(409, 'ONLINE_PAYMENT', `${PAYMENT_LABELS[order!.method as PaymentMethod]} toʻlovi faqat provayder tasdigʻi bilan yopiladi`);
    if (order!.feePending) fail(409, 'DELIVERY_FEE_PENDING', 'Avval yetkazish narxini kiriting — buyurtma summasi hali yakuniy emas');
    const method = (['cash', 'card_terminal', 'bank_transfer'] as const).find(m => m === order!.method) ?? 'cash';
    const amount = order!.total - order!.ledger - order!.online;
    try {
      await db.batch([
        ...(amount > 0 ? [db.prepare('INSERT INTO payments(order_id,amount,method,reference,note,recorded_by) VALUES(?,?,?,?,?,?)').bind(id, amount, method, input.reference, input.note || 'Toʻlov tasdiqlandi', me.id)] : []),
        settleFromLedger(db, id),
      ]);
    } catch (error) {
      // Another device confirmed it a moment earlier: the database refused the second row.
      if (!/ALREADY_PAID|OVERPAYMENT|DUPLICATE_PAYMENT/.test(String(error))) throw error;
      if ((await read())?.paymentStatus === 'paid') return c.json({ ok: true, alreadyPaid: true, paymentStatus: 'paid' });
      fail(409, 'PAYMENT_STATE', String(error).includes('DUPLICATE_PAYMENT') ? 'Bu chek raqami avval qayd etilgan' : 'Toʻlov holati oʻzgargan — sahifani yangilang');
    }
    if ((await read())?.paymentStatus !== 'paid') fail(409, 'PAYMENT_NOT_RECEIVED', 'Toʻlov summasi buyurtma summasiga yetmadi — sahifani yangilang');
    await orderEvent(db, id, 'admin', me.id, 'payment_confirmed', { amount: Math.max(0, amount), method });
    await audit(db, me.id, 'payment.confirm', `order:${id}`, { amount: Math.max(0, amount), method, reference: input.reference ? 'set' : '' });
    return c.json({ ok: true, alreadyPaid: false, paymentStatus: 'paid', amount: Math.max(0, amount), method });
  });
  app.patch('/admin/orders/:id/payment', async c => {
    staffOnly(c);
    const id = idFrom(c.req.param('id')), me = c.get('admin');
    const input = await parse(c, z.object({ from: z.enum(['pending', 'verifying', 'failed']), status: z.enum(['pending', 'verifying', 'failed']), note: z.string().trim().max(300).default('') }).strict());
    if (input.status === 'failed' && input.note.length < 3) fail(400, 'NOTE_REQUIRED', 'Sababini yozing (mijozga koʻrinadi)');
    const res = await c.env.DB.prepare("UPDATE orders SET payment_status=?,payment_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status=? AND status!='cancelled'").bind(input.status, input.note, id, input.from).run();
    if (!res.meta.changes) fail(409, 'PAYMENT_STATE', 'Toʻlov holati boshqa xodim tomonidan oʻzgartirilgan — sahifani yangilang');
    await orderEvent(c.env.DB, id, 'admin', me.id, 'payment_status', { from: input.from, to: input.status, note: input.note });
    await audit(c.env.DB, me.id, 'payment.status', `order:${id}`, { from: input.from, to: input.status });
    return c.json({ ok: true });
  });
  app.post('/admin/orders/:id/refund', async c => {
    ownerOnly(c);
    const id = idFrom(c.req.param('id')), me = c.get('admin');
    const { reason, providerReference } = await parse(c, z.object({ reason: z.string().trim().min(5, 'Sababini yozing').max(300), providerReference: z.string().trim().min(3).max(120).optional() }).strict()), db = c.env.DB;
    const online = await db.prepare("SELECT * FROM payment_transactions WHERE order_id=? AND state='performed'").bind(id).first<TxnRow>();
    if (online?.provider === 'payme') fail(409, 'ONLINE_REFUND', 'Bu buyurtma Payme orqali toʻlangan — pul Payme kabinetida qaytariladi, holat avtomatik yangilanadi');
    if (online) {
      // Click does not tell the shop about a refund: the owner makes it in the cabinet first and then records it here.
      if (!providerReference) fail(409, 'ONLINE_REFUND', 'Bu buyurtma Click orqali toʻlangan. Avval pulni Click kabinetida qaytaring, soʻng qaytarish raqamini shu yerga yozing');
      if ((await closeTxn(c.env, ctxOf(c), online, 5, `${reason} (Click: ${providerReference})`)).state !== 'refunded') fail(409, 'PAYMENT_STATE', 'Toʻlov holati oʻzgargan — sahifani yangilang');
      await audit(db, me.id, 'payment.refund', `order:${id}`, { reason, provider: 'click', reference: 'set' });
      return c.json({ ok: true });
    }
    const [res] = await db.batch([
      db.prepare("UPDATE orders SET payment_status='refunded',payment_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status='paid'").bind(reason, id),
      // The day of the refund is read from this event: both are written, or neither.
      db.prepare("INSERT INTO order_events(order_id,actor_type,actor_id,event,detail) SELECT ?,'admin',?,'payment_refunded',? WHERE changes()>0").bind(id, me.id, JSON.stringify({ reason })),
    ]);
    if (!res.meta.changes) fail(409, 'PAYMENT_STATE', 'Faqat toʻlangan buyurtma qaytarilgan deb belgilanadi');
    await audit(c.env.DB, me.id, 'payment.refund', `order:${id}`, { reason });
    return c.json({ ok: true });
  });
}
