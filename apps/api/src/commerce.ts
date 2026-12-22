// Fayz Commerce Engine — server side (V2.0 Phase 08): policy, live promotions, price quote, order snapshot and points.
// The arithmetic is packages/shared/src/pricing.ts; this file only decides WHAT enters it (from D1, with server time).
//
//  • Flags `promotions` and `loyalty` default to off. While off, without them nothing here changes a price.
//  • No policy → no promotion and no points. Production accepts only a policy the owner approved (source 'owner').
//  • An app that does not send `pricing` (every APK shipped so far) is charged exactly what it shows: no promotion.
//  • A new app sends the signature of the quote it displayed. Anything that changed since → 409 QUOTE_CHANGED with the new
//    quote; an order is never created for a sum the customer has not seen.
//  • Races (last promo use, same points twice) are decided by the D1 triggers of migration 0012 in the order's batch.
import { z } from 'zod';
import type { App, Bindings, Customer } from './lib';
import { clientIp, fail, isProduction, parse, settingsMap, sha256 } from './lib';
import { earnedPoints, inScope, priceCart, replayLedger, tierFor, unitPromotion, type CommercePolicy, type LedgerEntry, type PriceLine, type PriceResult, type PromoRules, type Promotion } from '@fayz/shared/src/pricing';
import { priceLines, type CartLine } from './cart-lines';
import { isFeatureEnabled } from './features';
import { MemoryLimiter } from './abuse';
import { customerSession } from './customers';
import { deliveryFeeFor } from './payments';
import { onCacheClear } from './microcache';

const bp = z.number().int().min(0).max(10_000), soum = z.number().int().min(0).max(10_000_000_000);
export const policySchema = z.object({
  stacking: z.enum(['best_only', 'stack']), promoWithAuto: z.boolean(), bonusWithPromotions: z.boolean(), floorBp: bp,
  freeDeliveryBase: z.enum(['before_discounts', 'after_discounts']), firstOrder: z.enum(['not_cancelled', 'delivered']),
  loyalty: z.object({
    pointValue: z.number().int().min(1).max(1_000_000), earnBp: bp, earnWhen: z.enum(['delivered', 'paid', 'delivered_paid']), ttlDays: z.number().int().min(0).max(3650),
    maxRedeemBp: bp, minOrderForRedeem: soum,
    tiers: z.array(z.object({ name: z.string().trim().min(1).max(40), minSpent: soum, earnBp: bp }).strict()).max(6),
  }).strict(),
}).strict();
/** Used only to add up a cart when no promotion and no points can apply. */
const NEUTRAL: CommercePolicy = { stacking: 'best_only', promoWithAuto: false, bonusWithPromotions: false, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 0, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 0, minOrderForRedeem: 0, tiers: [] } };

export const sqlNow = (at = Date.now()) => new Date(at).toISOString().slice(0, 19).replace('T', ' ');
export type PolicyRow = { version: number; config: CommercePolicy; source: 'test' | 'owner'; createdAt: string };
export async function latestPolicy(db: D1Database): Promise<PolicyRow | null> {
  const row = await db.prepare('SELECT version,config,source,created_at FROM commerce_policy ORDER BY version DESC LIMIT 1').first<{ version: number; config: string; source: 'test' | 'owner'; created_at: string }>();
  return row ? { version: row.version, config: JSON.parse(row.config), source: row.source, createdAt: row.created_at } : null;
}
export const policyUsable = (env: Bindings, p: PolicyRow | null): p is PolicyRow => !!p && (p.source === 'owner' || !isProduction(env));

export type Commerce = { promotions: boolean; loyalty: boolean; policy: PolicyRow };
/** What is really in force; null = the shop works exactly as before Phase 08 (and costs no extra D1 read). */
export async function commerceState(env: Bindings, s: Record<string, string>): Promise<Commerce | null> {
  const promotions = isFeatureEnabled(s, 'promotions', env), loyalty = isFeatureEnabled(s, 'loyalty', env);
  if (!promotions && !loyalty) return null;
  const policy = await latestPolicy(env.DB);
  return policyUsable(env, policy) ? { promotions, loyalty, policy } : null;
}

// ---------- Promotions ----------
export type PromotionRow = { id: number; version: number; name: string; name_ru: string; code: string | null; kind: Promotion['kind']; target: Promotion['target']; campaign: string; audience: Promotion['audience']; rules: string; stackable: number; priority: number; total_limit: number | null; customer_limit: number | null; starts_at: string | null; ends_at: string | null; enabled: number; cancelled_at: string | null; created_at: string; updated_at: string };
export const toPromotion = (r: PromotionRow): Promotion => ({ id: r.id, version: r.version, name: r.name, nameRu: r.name_ru, code: r.code, kind: r.kind, target: r.target, rules: JSON.parse(r.rules) as PromoRules, stackable: r.stackable === 1, priority: r.priority, startsAt: r.starts_at, endsAt: r.ends_at, audience: r.audience });
export const promotionState = (r: PromotionRow, now = sqlNow()): 'cancelled' | 'disabled' | 'ended' | 'scheduled' | 'active' =>
  r.cancelled_at ? 'cancelled' : r.ends_at && r.ends_at <= now ? 'ended' : !r.enabled ? 'disabled' : r.starts_at && r.starts_at > now ? 'scheduled' : 'active';

/** Automatic promotions switched on (running or scheduled), kept 15 s per isolate for the catalogue labels only. */
let shelf: { at: number; state: Commerce | null; rows: PromotionRow[] } | null = null;
onCacheClear(() => { shelf = null; });
const autoRows = (db: D1Database) => db.prepare('SELECT * FROM promotions WHERE enabled=1 AND cancelled_at IS NULL AND code IS NULL AND (ends_at IS NULL OR ends_at>?) ORDER BY priority DESC,id LIMIT 50').bind(sqlNow()).all<PromotionRow>().then(r => r.results);
async function shelfState(env: Bindings) {
  if (!shelf || Date.now() - shelf.at > 15_000) {
    const state = await commerceState(env, await settingsMap(env.DB));
    shelf = { at: Date.now(), state, rows: state?.promotions ? await autoRows(env.DB) : [] };
  }
  const now = sqlNow();
  return { state: shelf.state, live: shelf.rows.filter(r => promotionState(r, now) === 'active') };
}
type ShelfProduct = { id: unknown; categoryId: unknown; price: unknown; variants?: { id: number; price: number }[] };
/** Adds the promotion price/labels to public products (additive fields). The checkout quote stays authoritative. */
export async function withPromotions<T extends ShelfProduct>(env: Bindings, products: T[]): Promise<T[]> {
  const { state, live } = await shelfState(env);
  if (!state || !live.length) return products;
  const autos = live.filter(r => r.audience === 'all').map(toPromotion), policy = state.policy.config;
  const tag = (line: PriceLine) => { const u = unitPromotion(line, autos, policy); return u ? { ...u, endsAt: isoUtc(u.endsAt), percent: Math.floor((line.price - u.price) * 100 / line.price) } : null; };
  return products.map(p => {
    const base = { productId: Number(p.id), categoryId: Number(p.categoryId), quantity: 1 };
    const promo = tag({ ...base, variantId: null, price: Number(p.price) });
    const labels = autos.filter(a => ['bxgy', 'gift', 'bundle'].includes(a.kind) && (inScope(a.rules.scope, { ...base, variantId: null }) || p.variants?.some(v => inScope(a.rules.scope, { ...base, variantId: v.id })))).slice(0, 2).map(a => ({ id: a.id, name: a.name, nameRu: a.nameRu, kind: a.kind, buy: a.rules.buy, get: a.rules.get }));
    const variants = p.variants?.map(v => { const t = tag({ ...base, variantId: v.id, price: v.price }); return t ? { ...v, promo: t } : v; });
    return { ...p, ...(promo ? { promo } : {}), ...(labels.length ? { promoLabels: labels } : {}), ...(variants ? { variants } : {}) };
  });
}
/** SQL condition for «aksiyadagi mahsulotlar» (GET /products?promo=1); matches nothing when no promotion runs. */
export async function promotedWhere(env: Bindings): Promise<{ sql: string; values: number[] }> {
  const scopes = (await shelfState(env)).live.filter(r => r.audience === 'all' && r.kind !== 'free_delivery' && r.target === 'items').map(r => toPromotion(r).rules.scope);
  if (scopes.some(s => s.type === 'all')) return { sql: '1=1', values: [] };
  const ids = (type: string) => [...new Set(scopes.filter(s => s.type === type).flatMap(s => s.ids))].slice(0, 25), marks = (n: number) => Array(n).fill('?').join(',');
  const p = ids('products'), v = ids('variants'), c = ids('categories');
  const parts = [p.length && `p.id IN (${marks(p.length)})`, c.length && `p.category_id IN (${marks(c.length)})`, v.length && `p.id IN (SELECT product_id FROM product_variants WHERE id IN (${marks(v.length)}))`].filter(Boolean);
  return parts.length ? { sql: `(${parts.join(' OR ')})`, values: [...p, ...c, ...v] } : { sql: '1=0', values: [] };
}
export const isoUtc = (v: string | null) => (v ? v.replace(' ', 'T') + 'Z' : null);
/** `/storefront.commerce` — present only while a module is on, so the payload is unchanged otherwise. */
export async function commerceView(env: Bindings, s: Record<string, string>) {
  const state = await commerceState(env, s);
  return state ? { commerce: { promotions: state.promotions, loyalty: state.loyalty } } : {};
}

// ---------- Points ----------
export async function readLedger(db: D1Database, customerId: number): Promise<LedgerEntry[]> {
  return (await db.prepare('SELECT id,kind,points,lot_id AS lotId,expires_at AS expiresAt,created_at AS createdAt FROM loyalty_ledger WHERE customer_id=? ORDER BY id').bind(customerId).all<LedgerEntry>()).results;
}
/**
 * Balance after writing off what has expired. The write-off is skipped when the ledger moved since it was read (the next
 * read repeats it), and each lot can expire only once (unique key).
 */
export async function loyaltyAccount(db: D1Database, customerId: number) {
  let entries = await readLedger(db, customerId), state = replayLedger(entries, sqlNow());
  if (state.due.length) {
    const seen = Math.max(...entries.filter(e => e.kind !== 'EXPIRE').map(e => e.id));
    try {
      await db.batch(state.due.map(lot => db.prepare("INSERT INTO loyalty_ledger(customer_id,kind,points,lot_id,idem_key) SELECT ?,'EXPIRE',?,?,? WHERE (SELECT MAX(id) FROM loyalty_ledger WHERE customer_id=? AND kind!='EXPIRE')=?").bind(customerId, -lot.left, lot.id, `expire:${lot.id}`, customerId, seen)));
    } catch (error) { if (!/UNIQUE|BONUS_INSUFFICIENT/.test(String(error))) throw error; }
    entries = await readLedger(db, customerId); state = replayLedger(entries, sqlNow());
  }
  return { ...state, balance: state.balance - state.due.reduce((a, l) => a + l.left, 0) };
}
/** Money paid for goods in completed orders, minus returns: the base of the customer's tier. */
export async function goodsSpent(db: D1Database, customerId: number) {
  return (await db.prepare("SELECT COALESCE(SUM(o.total-o.delivery_fee-(SELECT COALESCE(SUM(money),0) FROM order_returns r WHERE r.order_id=o.id)),0) AS spent FROM orders o WHERE o.customer_id=? AND +o.status='delivered' AND +o.payment_status='paid'").bind(customerId).first<{ spent: number }>())?.spent || 0;
}

// ---------- Quote ----------
export type CodeProblem = 'NOT_FOUND' | 'NOT_STARTED' | 'ENDED' | 'CANCELLED' | 'LIMIT' | 'CUSTOMER_LIMIT' | 'SIGN_IN' | 'NOT_ASSIGNED' | 'NOT_FIRST' | 'NOT_REPEAT' | PriceResult['problems'][number]['reason'];
export const normalizeCode = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, '');
export const phoneKey = async (phone: string) => (await sha256('promo-phone:' + phone)).slice(0, 32);
export type QuoteRequest = { lines: CartLine[]; fulfillment: 'delivery' | 'pickup'; customer?: Customer; phone?: string; promoCode?: string; bonusPoints?: number; /** Admin preview: an unsaved rule is tried together with the live ones. */ draft?: Promotion };

/** Calculates a cart with everything that is in force right now. Reads only (apart from writing off expired points). */
export async function buildQuote(env: Bindings, s: Record<string, string>, state: Commerce | null, q: QuoteRequest) {
  const db = env.DB, now = sqlNow(), policy = state?.policy.config ?? NEUTRAL, customerId = q.customer?.id ?? null;
  const wantCode = q.promoCode ? normalizeCode(q.promoCode) : '';
  let autos: PromotionRow[] = [], codeRow: PromotionRow | null = null, codeProblem: CodeProblem | null = null;
  if (state?.promotions) {
    autos = (await autoRows(db)).filter(r => promotionState(r, now) === 'active');
    if (wantCode) codeRow = await db.prepare('SELECT * FROM promotions WHERE code=?').bind(wantCode).first<PromotionRow>();
  }
  const limited = [...autos, ...(codeRow ? [codeRow] : [])].filter(r => r.total_limit != null || r.customer_limit != null);
  const usage = new Map<number, { total: number; mine: number }>();
  if (limited.length) {
    const key = q.phone ? await phoneKey(q.phone) : '';
    for (const u of (await db.prepare(`SELECT promotion_id AS id,SUM(CASE kind WHEN 'use' THEN 1 ELSE -1 END) AS total,SUM(CASE WHEN phone_key=? OR customer_id=? THEN (CASE kind WHEN 'use' THEN 1 ELSE -1 END) ELSE 0 END) AS mine FROM promotion_redemptions WHERE promotion_id IN (${limited.map(() => '?').join(',')}) GROUP BY promotion_id`).bind(key, customerId, ...limited.map(r => r.id)).all<{ id: number; total: number; mine: number }>()).results) usage.set(u.id, u);
  }
  let orders = -1;
  if (customerId && [...autos, codeRow].some(r => r && (r.audience === 'first' || r.audience === 'repeat')))
    orders = (await db.prepare(`SELECT COUNT(*) AS n FROM orders WHERE customer_id=? AND ${policy.firstOrder === 'delivered' ? "status='delivered'" : "status!='cancelled'"}`).bind(customerId).first<{ n: number }>())!.n;
  /** Who may use the rule and whether uses are left; null = allowed. */
  const barred = (r: PromotionRow): CodeProblem | null => {
    const u = usage.get(r.id);
    if (r.total_limit != null && (u?.total || 0) >= r.total_limit) return 'LIMIT';
    if (r.customer_limit != null && (u?.mine || 0) >= r.customer_limit) return 'CUSTOMER_LIMIT';
    if (r.audience === 'all') return null;
    if (!customerId) return 'SIGN_IN';
    if (r.audience === 'customers') return (toPromotion(r).rules.customers || []).includes(customerId) ? null : 'NOT_ASSIGNED';
    return r.audience === 'first' ? (orders === 0 ? null : 'NOT_FIRST') : orders > 0 ? null : 'NOT_REPEAT';
  };
  if (wantCode) {
    const st = codeRow ? promotionState(codeRow, now) : null;
    codeProblem = !codeRow ? 'NOT_FOUND' : st === 'active' ? barred(codeRow) : st === 'scheduled' ? 'NOT_STARTED' : st === 'ended' ? 'ENDED' : 'CANCELLED';
  }
  const usable = autos.filter(r => !barred(r)).map(toPromotion), draft = q.draft;
  const autoList = draft && !draft.code ? [...usable.filter(p => p.id !== draft.id), draft] : usable;
  const code = draft?.code ? draft : codeRow && !codeProblem ? toPromotion(codeRow) : null;
  const gifts = await giftLines(db, q.lines, code ? [...autoList, code] : autoList);
  const account = state?.loyalty && customerId ? await loyaltyAccount(db, customerId) : null;
  const result = priceCart({
    lines: q.lines, autos: autoList, code, policy, gifts: new Map([...gifts].map(([id, g]) => [id, g.line])), pickup: q.fulfillment === 'pickup',
    delivery: goods => deliveryFeeFor(s, goods, q.fulfillment), bonus: account ? { requested: q.bonusPoints || 0, balance: account.balance } : undefined,
  });
  const own = code ? result.problems.find(p => p.id === code.id) : undefined;
  if (code && !result.applied.some(a => a.id === code.id)) codeProblem = own?.reason ?? 'NOT_APPLICABLE';
  const goodsPaid = result.total - result.deliveryFee;
  const earn = state?.loyalty && customerId ? earnedPoints(policy, goodsPaid, await goodsSpent(db, customerId)) : 0;
  const giftName = (l: PriceResult['lines'][number]) => [...gifts.values()].find(g => g.line.productId === l.productId && g.line.variantId === l.variantId);
  const lines = result.lines.map((l, i) => { const g = l.gift ? giftName(l) : undefined; return { productId: l.productId, variantId: l.variantId, name: g ? g.name : q.lines[i].name, variant: g ? g.label : q.lines[i].label, quantity: l.quantity, price: l.price, gross: l.gross, product: l.product, cart: l.cart, promo: l.promo, bonus: l.bonus, net: l.net, gift: l.gift }; });
  const view = {
    lines, subtotal: result.subtotal, productDiscount: result.productDiscount, cartDiscount: result.cartDiscount, promoDiscount: result.promoDiscount,
    discountTotal: result.productDiscount + result.cartDiscount + result.promoDiscount,
    bonus: { enabled: !!account, balance: account?.balance ?? 0, max: result.bonusMax, points: result.bonusPoints, amount: result.bonusAmount, pointValue: policy.loyalty.pointValue, problem: result.bonusProblem },
    delivery: { base: result.deliveryBase, discount: result.deliveryDiscount, fee: result.deliveryFee, pending: result.deliveryPending, free: result.freeDelivery },
    total: result.total, earnPoints: earn,
    promotions: result.applied.map(a => ({ id: a.id, version: a.version, name: a.name, nameRu: a.nameRu, kind: a.kind, code: a.code, amount: a.amount, delivery: a.delivery })),
    promo: wantCode || draft?.code ? { code: wantCode || draft!.code!, status: codeProblem ? 'rejected' as const : 'applied' as const, reason: codeProblem, need: own?.need ?? null } : null,
    notices: result.problems.filter(p => p.reason === 'GIFT_OUT_OF_STOCK').map(p => ({ reason: p.reason, name: autoList.find(a => a.id === p.id)?.name || code?.name || '' })),
  };
  // Everything the customer sees and agrees to. Balance, earned points and notices may move without changing the deal.
  const quote = (await sha256(JSON.stringify([lines.map(l => [l.productId, l.variantId, l.quantity, l.price, l.net, l.gift]), view.delivery, view.promotions.map(p => [p.id, p.amount, p.delivery]), view.promo, view.bonus.points, view.bonus.amount, view.total]))).slice(0, 32);
  return { view: { quote, ...view }, policyVersion: state?.policy.version ?? 0, policy };
}
export type Quote = Awaited<ReturnType<typeof buildQuote>>;

/** Gift lines that can really be handed over: active, and enough stock next to what the cart itself takes. */
async function giftLines(db: D1Database, lines: CartLine[], promotions: Promotion[]) {
  const out = new Map<number, { line: PriceLine; name: string; label: string }>();
  for (const p of promotions) {
    const g = p.kind === 'gift' ? p.rules.gift : null; if (!g) continue;
    const sets = Math.floor(lines.filter(l => inScope(p.rules.scope, l)).reduce((a, l) => a + l.quantity, 0) / Math.max(1, p.rules.buy || 1)); if (!sets) continue;
    const item = await db.prepare(`SELECT p.name,p.category_id,p.active AND COALESCE(v.active,1) AS active,COALESCE(v.price,p.price) AS price,COALESCE(v.stock,p.stock) AS stock,v.id AS variant_id,v.options,
      (SELECT COUNT(*) FROM product_variants x WHERE x.product_id=p.id AND x.active=1) AS variants FROM products p LEFT JOIN product_variants v ON v.id=? AND v.product_id=p.id WHERE p.id=?`).bind(g.variantId ?? null, g.productId).first<{ name: string; category_id: number; active: number; price: number; stock: number; variant_id: number | null; options: string | null; variants: number }>();
    const quantity = sets * g.quantity, taken = lines.filter(l => l.productId === g.productId && l.variantId === (g.variantId ?? null)).reduce((a, l) => a + l.quantity, 0);
    if (!item || !item.active || item.variant_id !== (g.variantId ?? null) || (item.variant_id == null && item.variants > 0) || item.stock < quantity + taken || quantity > 99) continue;
    let label = ''; try { label = Object.values(JSON.parse(item.options || '{}')).join(' · '); } catch { /* none */ }
    out.set(p.id, { line: { productId: g.productId, variantId: item.variant_id, categoryId: item.category_id, price: item.price, quantity }, name: label ? `${item.name} (${label})` : item.name, label });
  }
  return out;
}

/** Rows written in the same batch as the order (after its items, so the triggers can check the sums). */
export async function snapshotStatements(db: D1Database, orderNumber: string, quote: Quote, customerId: number | null, phone: string): Promise<D1PreparedStatement[]> {
  const v = quote.view, key = await phoneKey(phone), order = '(SELECT id FROM orders WHERE order_number=?)';
  // The balance of that moment is private bookkeeping, not part of the order.
  const { quote: _signature, bonus, ...rest } = v, detail = { ...rest, bonus: { points: bonus.points, amount: bonus.amount, pointValue: bonus.pointValue } };
  return [
    db.prepare(`INSERT INTO order_pricing(order_id,policy_version,subtotal,product_discount,cart_discount,promo_discount,bonus_points,bonus_amount,delivery_base,delivery_discount,delivery_fee,free_delivery,total,promo_code,earn_points,earn_when,ttl_days,detail) VALUES(${order},?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(orderNumber, quote.policyVersion, v.subtotal, v.productDiscount, v.cartDiscount, v.promoDiscount, v.bonus.points, v.bonus.amount, v.delivery.base, v.delivery.discount, v.delivery.fee, Number(v.delivery.free), v.total, v.promo?.status === 'applied' ? v.promo.code : '', v.earnPoints, quote.policy.loyalty.earnWhen, quote.policy.loyalty.ttlDays, JSON.stringify(detail)),
    ...v.promotions.map(p => db.prepare(`INSERT INTO promotion_redemptions(kind,promotion_id,promotion_version,order_id,customer_id,phone_key,amount) VALUES('use',?,?,${order},?,?,?)`).bind(p.id, p.version, orderNumber, customerId, key, p.amount + p.delivery)),
    ...(v.bonus.points && customerId ? [db.prepare(`INSERT INTO loyalty_ledger(customer_id,kind,points,order_id,idem_key) VALUES(?,'REDEEM',?,${order},'redeem:'||${order})`).bind(customerId, -v.bonus.points, orderNumber, orderNumber)] : []),
  ];
}
/** Trigger codes that mean «the deal changed while you were paying»: answered with a fresh quote. */
export const isPricingRace = (error: unknown) => /PROMO_CHANGED|PROMO_LIMIT|PROMO_CUSTOMER_LIMIT|PROMO_NOT_FIRST|BONUS_INSUFFICIENT/.test(String(error));

// Guessing promo codes: at most 60 code checks per address in 10 minutes (per isolate, no D1 write). Same rule for orders.
const codeChecks = new MemoryLimiter();
export async function guardCode(env: Bindings, ip: string, code?: string) {
  if (code && !codeChecks.hit((await sha256('code:' + ip)).slice(0, 24), { limit: isProduction(env) ? 60 : 5_000, windowMs: 600_000 })) fail(429, 'RATE_LIMITED', 'Juda koʻp urinish. Birozdan keyin qayta urinib koʻring.');
}
export const pricingInput = z.object({ quote: z.string().regex(/^[a-f0-9]{32}$/), promoCode: z.string().trim().max(40).optional(), bonusPoints: z.number().int().min(0).max(1_000_000_000).optional() });
const quoteInput = z.object({
  items: z.array(z.object({ productId: z.number().int().positive(), variantId: z.number().int().positive().optional(), quantity: z.number().int().min(1).max(99) })).min(1).max(50),
  fulfillment: z.enum(['delivery', 'pickup']).default('delivery'), phone: z.string().regex(/^\+998\d{9}$/).optional().catch(undefined),
  promoCode: z.string().trim().max(40).optional(), bonusPoints: z.number().int().min(0).max(1_000_000_000).optional(),
});

export function registerCommerce(app: App) {
  app.use('/pricing/*', customerSession);
  /** What this cart costs right now. Nothing is reserved; POST /orders calculates it again. */
  app.post('/pricing/quote', async c => {
    const input = await parse(c, quoteInput), s = await settingsMap(c.env.DB), state = await commerceState(c.env, s);
    if (!state) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
    await guardCode(c.env, clientIp(c), input.promoCode);
    const { view } = await buildQuote(c.env, s, state, { lines: await priceLines(c.env.DB, input.items), fulfillment: input.fulfillment, customer: c.get('customer'), phone: input.phone, promoCode: input.promoCode, bonusPoints: input.bonusPoints });
    c.header('Cache-Control', 'no-store');
    return c.json({ quote: view });
  });
  /** Running automatic promotions, for the «Aksiyalar» section. Personal rules and codes are never listed. */
  app.get('/promotions', async c => {
    const { live } = await shelfState(c.env);
    return c.json({ promotions: live.filter(r => r.audience === 'all').map(r => { const p = toPromotion(r); return { id: p.id, name: p.name, nameRu: p.nameRu, kind: p.kind, target: p.target, campaign: r.campaign, endsAt: isoUtc(p.endsAt), value: p.rules.value ?? null, buy: p.rules.buy ?? null, get: p.rules.get ?? null, minSubtotal: p.rules.minSubtotal ?? 0, minQuantity: p.rules.minQuantity ?? 0 }; }) });
  });
  app.get('/customer/loyalty', async c => {
    const me = c.get('customer') as Customer | undefined; if (!me) fail(401, 'UNAUTHORIZED', 'Avval tizimga kiring');
    const state = await commerceState(c.env, await settingsMap(c.env.DB));
    if (!state?.loyalty) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
    return c.json({ loyalty: await loyaltyView(c.env.DB, state!.policy.config, me!.id) });
  });
}
/** Points page of one customer (the customer's own and the staff view). */
export async function loyaltyView(db: D1Database, policy: CommercePolicy, customerId: number) {
  const account = await loyaltyAccount(db, customerId), spent = await goodsSpent(db, customerId), tier = tierFor(policy.loyalty.tiers, spent);
  const next = policy.loyalty.tiers.filter(t => t.minSpent > spent).sort((a, b) => a.minSpent - b.minSpent)[0] ?? null;
  const history = (await db.prepare('SELECT l.id,l.kind,l.reverses,l.points,l.expires_at AS expiresAt,l.created_at AS createdAt,l.order_id AS orderId,o.order_number AS orderNumber FROM loyalty_ledger l LEFT JOIN orders o ON o.id=l.order_id WHERE l.customer_id=? ORDER BY l.id DESC LIMIT 50').bind(customerId).all<{ expiresAt: string | null; createdAt: string }>()).results;
  return {
    balance: account.balance, pointValue: policy.loyalty.pointValue, maxRedeemPercent: policy.loyalty.maxRedeemBp / 100, spent,
    tier: tier ? { name: tier.name, earnPercent: tier.earnBp / 100 } : { name: null, earnPercent: policy.loyalty.earnBp / 100 }, nextTier: next ? { name: next.name, left: next.minSpent - spent } : null,
    expiring: account.next ? { points: account.next.left, at: isoUtc(account.next.expiresAt) } : null,
    history: history.map(h => ({ ...h, expiresAt: isoUtc(h.expiresAt), createdAt: isoUtc(h.createdAt) })),
  };
}
