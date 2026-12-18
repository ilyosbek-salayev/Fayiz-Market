// «Savdo va tushum» (V2.0 Phase 11): money received, money given back, money not received yet — for the shop owner.
// Reads only; it owns no table and writes nothing but the audit line of an export. Rules: docs/v2/MONEY_REPORT_RULES.md
//
//  • Every sum comes from a recorded money event and belongs to the day of that event (Tashkent time), not of the order.
//  • An order's value is never shown as money received; bonus points are never money.
//  • What the records cannot answer is said (notices, undated refunds), never replaced by a zero or a guess.
//  • No cost, margin or profit: the purchase price method is not chosen.
//  • Owner only, flag `finance` (off, not ready). No other role has an approved right to these figures.
import { z } from 'zod';
import type { App } from './lib';
import { audit, fail, idFrom, ownerOnly } from './lib';
import { limitFrom, pageFrom } from './http';
import { requireFeature } from './features';
import { isoUtc } from './commerce';

// ---------- Period: whole Tashkent days (UTC+5, no daylight saving) ----------
const DAY = /^\d{4}-\d{2}-\d{2}$/, MAX_DAYS = 366;
export const tashkentDay = (ms = Date.now()) => new Date(ms + 5 * 3_600_000).toISOString().slice(0, 10);
const realDay = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString().slice(0, 10) === v;
export function periodOf(rawFrom: string | undefined, rawTo: string | undefined, today = tashkentDay()) {
  const from = rawFrom || today, to = rawTo || from;
  if (!realDay(from) || !realDay(to)) fail(400, 'INVALID_DATE', 'Sanani toʻliq kiriting');
  if (from > to) fail(400, 'INVALID_DATE', 'Boshlanish sanasi tugash sanasidan keyin boʻlmasin');
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days > MAX_DAYS) fail(400, 'PERIOD_TOO_LONG', 'Koʻpi bilan bir yillik davrni tanlang');
  // First moment of `from` and first moment after `to`, as D1 stores time (UTC).
  const utc = (day: string, plus = 0) => new Date(Date.parse(day) + plus * 86_400_000 - 5 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
  return { from, to, days, start: utc(from), end: utc(to, 1) };
}

// ---------- Money events ----------
/** Money that really came in: what staff recorded, and what a provider performed (also when it was given back later). */
export const MONEY_IN = `SELECT order_id,amount,method,created_at AS at,reference!='' AS has_reference FROM payments
  UNION ALL SELECT order_id,amount,provider,datetime(performed_ms/1000,'unixepoch'),1 FROM payment_transactions WHERE state IN ('performed','refunded') AND performed_ms IS NOT NULL AND mode!='test'`;
/**
 * Money given back. Partial returns on their own day; a provider's refund on the day the provider reported it; a whole refund
 * recorded by the owner = what was received minus what had gone back before. `at` is NULL when the day was not recorded.
 */
export const MONEY_OUT = `SELECT order_id,money AS amount,'partial' AS kind,created_at AS at,reason FROM order_returns WHERE money>0
  UNION ALL SELECT order_id,amount,provider,datetime(cancelled_ms/1000,'unixepoch'),'' FROM payment_transactions WHERE state='refunded' AND mode!='test'
  UNION ALL SELECT id,amount,'full',at,payment_note FROM (SELECT o.id,o.payment_note,(SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.order_id=o.id)-(SELECT COALESCE(SUM(money),0) FROM order_returns r WHERE r.order_id=o.id) AS amount,
    (SELECT MIN(e.created_at) FROM order_events e WHERE e.order_id=o.id AND e.event='payment_refunded') AS at FROM orders o WHERE o.payment_status='refunded' AND NOT EXISTS(SELECT 1 FROM payment_transactions t WHERE t.order_id=o.id AND t.state='refunded')) WHERE amount>0`;
/** Sandbox payments: shown apart, never counted (FIN-002). 'unknown' = written before the mode was recorded; counted, and named. */
const MODES = "SELECT COALESCE(SUM(CASE WHEN mode='test' THEN amount END),0) AS test,COALESCE(SUM(mode='test'),0) AS testCount,COALESCE(SUM(mode='unknown'),0) AS unknownCount FROM payment_transactions WHERE state='performed' AND datetime(performed_ms/1000,'unixepoch')>=? AND datetime(performed_ms/1000,'unixepoch')<?";
/** An order still owes money: not cancelled, not paid, not refunded. A started or claimed payment is not money yet. */
const OPEN = "o.status!='cancelled' AND o.payment_status IN ('pending','verifying','failed')";
const DUE = `MAX(0,o.total-(SELECT COALESCE(SUM(m.amount),0) FROM (${MONEY_IN}) m WHERE m.order_id=o.id))`;

type Period = ReturnType<typeof periodOf>;
const within = (column: string) => `${column}>=? AND ${column}<?`;
const FILTERS = ['all', 'received', 'refunded', 'outstanding'] as const;
export type Filter = typeof FILTERS[number];
type Row = { id: number; orderNumber: string; createdAt: string; total: number; status: string; fulfillment: string; paymentStatus: string; paymentMethod: string; feePending: number; received: number; refunded: number; due: number; inPeriod: number; refundedAt: string | null };

async function summary(db: D1Database, p: Period) {
  const range = [p.start, p.end];
  const [received, refunded, undated, due, dueAll, value, unmatched] = await Promise.all([
    db.prepare(`SELECT method,SUM(amount) AS amount,COUNT(*) AS events,COUNT(DISTINCT order_id) AS orders FROM (${MONEY_IN}) WHERE ${within('at')} GROUP BY method ORDER BY amount DESC`).bind(...range).all<{ method: string; amount: number; events: number; orders: number }>().then(r => r.results),
    db.prepare(`SELECT COALESCE(SUM(amount),0) AS amount,COUNT(DISTINCT order_id) AS orders FROM (${MONEY_OUT}) WHERE ${within('at')}`).bind(...range).first<{ amount: number; orders: number }>(),
    db.prepare(`SELECT COALESCE(SUM(amount),0) AS amount,COUNT(DISTINCT order_id) AS orders FROM (${MONEY_OUT}) WHERE at IS NULL`).first<{ amount: number; orders: number }>(),
    db.prepare(`SELECT COALESCE(SUM(due),0) AS amount,COALESCE(SUM(due>0),0) AS orders,COALESCE(SUM(fee),0) AS feePending,COALESCE(SUM(checking AND due>0),0) AS checking FROM (SELECT ${DUE} AS due,o.delivery_fee_pending AS fee,o.payment_status='verifying' AS checking FROM orders o WHERE ${OPEN} AND ${within('o.created_at')})`).bind(...range).first<{ amount: number; orders: number; feePending: number; checking: number }>(),
    db.prepare(`SELECT COALESCE(SUM(due),0) AS amount,COALESCE(SUM(due>0),0) AS orders FROM (SELECT ${DUE} AS due FROM orders o WHERE ${OPEN})`).first<{ amount: number; orders: number }>(),
    // What customers ordered in the period (not money): goods − discounts − points + delivery = total.
    db.prepare(`SELECT COUNT(*) AS orders,COALESCE(SUM(total),0) AS total,COALESCE(SUM(goods),0) AS goods,COALESCE(SUM(discount),0) AS discount,COALESCE(SUM(bonus),0) AS bonus,COALESCE(SUM(delivery_fee),0) AS delivery FROM (SELECT o.total,o.delivery_fee,(SELECT COALESCE(SUM(price*quantity),0) FROM order_items i WHERE i.order_id=o.id) AS goods,COALESCE(x.product_discount+x.cart_discount+x.promo_discount,0) AS discount,COALESCE(x.bonus_amount,0) AS bonus
      FROM orders o LEFT JOIN order_pricing x ON x.order_id=o.id WHERE o.status!='cancelled' AND ${within('o.created_at')})`).bind(...range).first<Record<'orders' | 'total' | 'goods' | 'discount' | 'bonus' | 'delivery', number>>(),
    db.prepare(`SELECT COUNT(*) AS n FROM orders o WHERE +o.payment_status='paid' AND ${within('o.created_at')} AND ${DUE}>0`).bind(...range).first<{ n: number }>(),
  ]);
  const modes = await db.prepare(MODES).bind(...range).first<{ test: number; testCount: number; unknownCount: number }>();
  const sum = received.reduce((a, r) => a + r.amount, 0), orders = (await db.prepare(`SELECT COUNT(DISTINCT order_id) AS n FROM (${MONEY_IN}) WHERE ${within('at')}`).bind(...range).first<{ n: number }>())!.n;
  return {
    period: { from: p.from, to: p.to, days: p.days },
    received: { amount: sum, orders, methods: received.map(({ method, amount, events }) => ({ method, amount, events })) },
    refunded: refunded!, outstanding: { ...due!, all: dueAll! }, ordered: value!,
    undatedRefunds: undated!, paidWithoutRecord: unmatched!.n, testPayments: { amount: modes!.test, count: modes!.testCount }, unknownMode: modes!.unknownCount,
  };
}

/** Orders made in the period or with money moving in it; the sums of the rows add up to the cards. */
async function rowsOf(db: D1Database, p: Period, filter: Filter, limit: number, offset: number) {
  const range = [p.start, p.end], order = filter === 'refunded' ? 'refundedAt DESC,id DESC' : 'createdAt DESC,id DESC';
  const where = { all: 'inPeriod=1 OR received>0 OR refunded>0', received: 'received>0', refunded: 'refunded>0', outstanding: 'inPeriod=1 AND due>0' }[filter];
  const rows = (await db.prepare(`SELECT *,COUNT(*) OVER() AS n FROM (SELECT o.id,o.order_number AS orderNumber,o.created_at AS createdAt,o.total,o.status,COALESCE(o.fulfillment,'delivery') AS fulfillment,o.payment_status AS paymentStatus,o.payment_method AS paymentMethod,o.delivery_fee_pending AS feePending,
      COALESCE(i.amount,0) AS received,COALESCE(b.amount,0) AS refunded,b.at AS refundedAt,CASE WHEN ${OPEN} THEN ${DUE} ELSE 0 END AS due,(${within('o.created_at')}) AS inPeriod FROM orders o
      LEFT JOIN (SELECT order_id,SUM(amount) AS amount FROM (${MONEY_IN}) WHERE ${within('at')} GROUP BY order_id) i ON i.order_id=o.id
      LEFT JOIN (SELECT order_id,SUM(amount) AS amount,MAX(at) AS at FROM (${MONEY_OUT}) WHERE ${within('at')} GROUP BY order_id) b ON b.order_id=o.id
      WHERE (${within('o.created_at')}) OR i.order_id IS NOT NULL OR b.order_id IS NOT NULL) WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...range, ...range, ...range, ...range, limit, offset).all<Row & { n: number }>()).results;
  return { total: rows[0]?.n || 0, rows: rows.map(({ n: _n, ...r }) => ({ ...r, createdAt: isoUtc(r.createdAt), refundedAt: isoUtc(r.refundedAt), feePending: !!r.feePending, inPeriod: !!r.inPeriod })) };
}

const MAX_EXPORT = 5_000;
export function registerFinance(app: App) {
  app.use('/admin/finance/*', requireFeature('finance'), async (c, next) => { ownerOnly(c); await next(); });
  const query = (c: { req: { query: (k: string) => string | undefined } }) => { const filter = z.enum(FILTERS).safeParse(c.req.query('filter') || 'all'); if (!filter.success) fail(400, 'INVALID_FILTER', 'Filtr notoʻgʻri'); return { period: periodOf(c.req.query('from'), c.req.query('to')), filter: filter.data! }; };
  /** A Payme sandbox payment looks exactly like a real one in the records: while the sandbox is on, say so. */
  const notices = async (db: D1Database, s: Awaited<ReturnType<typeof summary>>) => ({ paymeTest: s.testPayments.count > 0 });

  app.get('/admin/finance/summary', async c => { const { period } = query(c), s = await summary(c.env.DB, period); return c.json({ ...s, ...(await notices(c.env.DB, s)) }); });
  app.get('/admin/finance/orders', async c => { const { period, filter } = query(c), page = pageFrom(c.req.query('page')), limit = limitFrom(c.req.query('limit')); return c.json({ ...(await rowsOf(c.env.DB, period, filter, limit, (page - 1) * limit)), page, limit }); });
  /** The same figures and rows as on the screen, in one answer. No name, phone or address. */
  app.get('/admin/finance/export', async c => {
    const { period, filter } = query(c), [s, list] = await Promise.all([summary(c.env.DB, period), rowsOf(c.env.DB, period, filter, MAX_EXPORT + 1, 0)]);
    if (list.rows.length > MAX_EXPORT) fail(409, 'EXPORT_TOO_LARGE', 'Bu davrda buyurtmalar juda koʻp. Qisqaroq davrni tanlang');
    await audit(c.env.DB, c.get('admin').id, 'finance.export', `${period.from}..${period.to}`, { filter, rows: list.rows.length });
    return c.json({ ...s, ...(await notices(c.env.DB, s)), filter, rows: list.rows });
  });
  app.get('/admin/finance/orders/:id', async c => {
    const db = c.env.DB, id = idFrom(c.req.param('id'));
    const o = await db.prepare(`SELECT o.id,o.order_number AS orderNumber,o.created_at AS createdAt,o.total,o.status,COALESCE(o.fulfillment,'delivery') AS fulfillment,o.payment_status AS paymentStatus,o.payment_method AS paymentMethod,o.delivery_fee AS delivery,o.delivery_fee_pending AS feePending,(SELECT COALESCE(SUM(price*quantity),0) FROM order_items i WHERE i.order_id=o.id) AS goods,
      COALESCE(x.product_discount+x.cart_discount+x.promo_discount,0) AS discount,COALESCE(x.promo_code,'') AS promoCode,COALESCE(x.bonus_amount,0) AS bonus,COALESCE(x.bonus_points,0) AS bonusPoints,CASE WHEN ${OPEN} THEN ${DUE} ELSE 0 END AS due FROM orders o LEFT JOIN order_pricing x ON x.order_id=o.id WHERE o.id=?`).bind(id).first<{ createdAt: string; feePending: number }>();
    if (!o) fail(404, 'NOT_FOUND', 'Buyurtma topilmadi');
    const [paid, back, goods] = await Promise.all([
      db.prepare(`SELECT amount,method,at FROM (${MONEY_IN}) WHERE order_id=? ORDER BY at`).bind(id).all<{ amount: number; method: string; at: string }>(), db.prepare(`SELECT amount,kind,at,reason FROM (${MONEY_OUT}) WHERE order_id=? ORDER BY at IS NULL,at`).bind(id).all<{ amount: number; kind: string; at: string | null; reason: string }>(),
      // Goods are a separate fact: money may go back without them (docs/v2/STOCK_CONTRACT.md).
      db.prepare("SELECT COALESCE(SUM(available+damaged),0) AS n FROM stock_movements WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=?) AND kind IN ('RETURN','RETURN_DAMAGED')").bind(id).first<{ n: number }>(),
    ]);
    const sum = (l: { amount: number }[]) => l.reduce((a, x) => a + x.amount, 0);
    return c.json({ order: { ...o!, createdAt: isoUtc(o!.createdAt), feePending: !!o!.feePending }, received: { amount: sum(paid.results), events: paid.results.map(e => ({ ...e, at: isoUtc(e.at) })) }, refunded: { amount: sum(back.results), events: back.results.map(e => ({ ...e, at: isoUtc(e.at) })) }, goodsReturned: goods!.n });
  });
}
