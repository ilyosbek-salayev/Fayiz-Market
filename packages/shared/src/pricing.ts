// Fayz Commerce Engine — price calculation (V2.0 Phase 08). Pure and deterministic: the same input always gives the
// same breakdown. Whole soʻm only; every percentage is in basis points (1000 = 10 %) and discounts round DOWN, so no
// floating-point amount ever exists. The server is the only authority: apps display what POST /pricing/quote returns.
//
// Order of calculation (docs/v2/PRICING_CONTRACT.md):
//   goods at current prices → product promotions → cart promotions → promo code → bonus points → delivery.
// Contract: docs/v2/PROMOTION_RULES.md (which promotions may combine).

export type PromoKind = 'percent' | 'fixed' | 'bxgy' | 'gift' | 'bundle' | 'free_delivery';
export type PromoTarget = 'items' | 'cart';
export type PromoScope = { type: 'all' | 'products' | 'variants' | 'categories'; ids: number[] };
export type PromoRules = {
  /** percent: basis points; fixed: soʻm (per unit for target `items`, once for target `cart`). */
  value?: number;
  /** Upper limit of the discount of one order, soʻm. */
  maxDiscount?: number;
  /** Conditions on the whole cart (goods at current prices, without gifts). */
  minSubtotal?: number; minQuantity?: number;
  scope: PromoScope;
  /** bxgy: of every buy+get units in scope the `get` cheapest are free. gift: every `buy` units give the gift. */
  buy?: number; get?: number;
  gift?: { productId: number; variantId?: number | null; quantity: number };
  /** bundle: these units together cost `price`. */
  bundle?: { items: { productId: number; variantId?: number | null; quantity: number }[]; price: number };
  /** audience `customers`: the accounts this promotion is assigned to. */
  customers?: number[];
};
export type Promotion = {
  id: number; version: number; name: string; nameRu: string; code: string | null; kind: PromoKind; target: PromoTarget;
  rules: PromoRules; stackable: boolean; priority: number; startsAt: string | null; endsAt: string | null;
  audience: 'all' | 'customers' | 'first' | 'repeat';
};
export type LoyaltyTier = { name: string; minSpent: number; earnBp: number };
/** Commercial policy. Every value is the owner's decision; nothing here has a built-in production default. */
export type CommercePolicy = {
  /** best_only: one promotion per order. stack: promotions marked `stackable` combine, the others stand alone. */
  stacking: 'best_only' | 'stack';
  /** A promo code may combine with automatic promotions (both stackable). */
  promoWithAuto: boolean;
  /** Bonus points may be used on an order that already has a promotion. */
  bonusWithPromotions: boolean;
  /** A unit never sells below this share of its price through promotions (gifts and «free» units are exempt). */
  floorBp: number;
  /** Whether the free-delivery threshold looks at goods before or after promotions. */
  freeDeliveryBase: 'before_discounts' | 'after_discounts';
  /** Which earlier orders make an account «not first». */
  firstOrder: 'not_cancelled' | 'delivered';
  loyalty: {
    /** soʻm value of one point. */ pointValue: number;
    /** Points earned from the money paid for goods. */ earnBp: number;
    earnWhen: 'delivered' | 'paid' | 'delivered_paid';
    /** 0 = points do not expire. */ ttlDays: number;
    /** Largest share of the goods that points may pay. */ maxRedeemBp: number;
    minOrderForRedeem: number;
    /** Highest reached tier wins; its earnBp replaces the base rate. */ tiers: LoyaltyTier[];
  };
};

export type PriceLine = { productId: number; variantId: number | null; categoryId: number; price: number; quantity: number };
export type PricedLine = PriceLine & { gift: boolean; gross: number; product: number; cart: number; promo: number; bonus: number; net: number };
export type AppliedPromotion = { id: number; version: number; name: string; nameRu: string; kind: PromoKind; code: string | null; bucket: 'product' | 'cart' | 'promo'; amount: number; delivery: number };
export type PromoProblem = 'MIN_SUBTOTAL' | 'MIN_QUANTITY' | 'NOT_APPLICABLE' | 'GIFT_OUT_OF_STOCK' | 'NOT_COMBINABLE' | 'NO_DELIVERY';
export type BonusProblem = 'NOT_COMBINABLE' | 'MIN_ORDER' | null;
export type PriceInput = {
  lines: PriceLine[];
  autos: Promotion[];
  code?: Promotion | null;
  policy: CommercePolicy;
  /** Gift lines that are really in stock, by promotion id. A gift missing here cannot be given. */
  gifts?: Map<number, PriceLine>;
  /** Courier fee rule of the shop for a goods amount (pickup → always 0). */
  delivery: (goods: number) => { amount: number; pending: boolean };
  pickup: boolean;
  bonus?: { requested: number; balance: number };
};
export type PriceResult = {
  lines: PricedLine[];
  subtotal: number; productDiscount: number; cartDiscount: number; promoDiscount: number;
  bonusPoints: number; bonusAmount: number; bonusMax: number; bonusProblem: BonusProblem;
  deliveryBase: number; deliveryDiscount: number; deliveryFee: number; deliveryPending: boolean; freeDelivery: boolean;
  total: number;
  applied: AppliedPromotion[];
  /** Why an otherwise valid promotion was not applied (for the promo code: what to tell the customer). */
  problems: { id: number; reason: PromoProblem; need?: number }[];
};

/** floor(a·b/c) without losing precision on large amounts. */
export const mulDiv = (a: number, b: number, c: number) => { const p = a * b; return Number.isSafeInteger(p) ? Math.floor(p / c) : Number(BigInt(a) * BigInt(b) / BigInt(c)); };
const whole = (n: number | undefined) => (Number.isSafeInteger(n) && n! > 0 ? n! : 0);

export const inScope = (scope: PromoScope, l: { productId: number; variantId?: number | null; categoryId: number }) =>
  scope.type === 'all' || (scope.type === 'products' ? scope.ids.includes(l.productId) : scope.type === 'categories' ? scope.ids.includes(l.categoryId) : l.variantId != null && scope.ids.includes(l.variantId));
const sameItem = (a: { productId: number; variantId?: number | null }, l: PriceLine) => a.productId === l.productId && (a.variantId ?? null) === l.variantId;

/** Splits `amount` over lines in proportion to `weights`, never above `caps`; leftover soʻm go to the first lines. */
export function allocate(amount: number, weights: number[], caps: number[]): number[] {
  const out = weights.map(() => 0), sum = weights.reduce((a, b) => a + b, 0);
  let left = Math.min(whole(amount), caps.reduce((a, b) => a + b, 0));
  if (!left || !sum) return out;
  const target = left;
  weights.forEach((w, i) => { out[i] = Math.min(caps[i], mulDiv(target, w, sum)); });
  left -= out.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0 && i < out.length; i++) { const add = Math.min(left, caps[i] - out[i]); out[i] += add; left -= add; }
  return out;
}

type Work = PricedLine & { room: number; claimed: boolean };
type Attempt = { lines: Work[]; applied: AppliedPromotion[]; problems: PriceResult['problems']; deliveryBase: number; deliveryDiscount: number; pending: boolean; free: boolean; value: number };

function attempt(input: PriceInput, promotions: Promotion[]): Attempt {
  const { policy } = input;
  const lines: Work[] = input.lines.map(l => {
    const gross = l.price * l.quantity;
    return { ...l, gift: false, gross, product: 0, cart: 0, promo: 0, bonus: 0, net: gross, room: gross - Math.ceil(gross * policy.floorBp / 10_000), claimed: false };
  });
  const goods = lines.slice(); // the customer's own lines; gifts are appended to `lines` only
  const subtotal = goods.reduce((a, l) => a + l.gross, 0), units = goods.reduce((a, l) => a + l.quantity, 0);
  const applied: AppliedPromotion[] = [], problems: PriceResult['problems'] = [];
  const take = (l: Work, bucket: AppliedPromotion['bucket'], amount: number, exempt = false) => { l[bucket] += amount; l.net -= amount; l.room = Math.max(0, exempt ? Math.min(l.room, l.net) : l.room - amount); };
  const record = (p: Promotion, bucket: AppliedPromotion['bucket'], amount: number, delivery = 0) => applied.push({ id: p.id, version: p.version, name: p.name, nameRu: p.nameRu, kind: p.kind, code: p.code, bucket, amount, delivery });

  const conditions = (p: Promotion): boolean => {
    const r = p.rules;
    if (whole(r.minSubtotal) > subtotal) { problems.push({ id: p.id, reason: 'MIN_SUBTOTAL', need: r.minSubtotal }); return false; }
    if (whole(r.minQuantity) > units) { problems.push({ id: p.id, reason: 'MIN_QUANTITY', need: r.minQuantity }); return false; }
    return true;
  };
  const capped = (p: Promotion, amount: number) => (whole(p.rules.maxDiscount) ? Math.min(amount, p.rules.maxDiscount!) : amount);

  /** Applies one goods promotion; returns false when it changes nothing. */
  const goodsPromotion = (p: Promotion, bucket: AppliedPromotion['bucket']): boolean => {
    const r = p.rules;
    // An automatic product promotion never touches a line another one already discounted; a code or a cart rule may.
    const mine = goods.filter(l => inScope(r.scope, l) && !(bucket === 'product' && l.claimed) && l.net > 0);
    if (p.kind === 'gift') {
      const sets = Math.floor(goods.filter(l => inScope(r.scope, l)).reduce((a, l) => a + l.quantity, 0) / Math.max(1, whole(r.buy)));
      if (!sets || !r.gift) return false;
      const gift = input.gifts?.get(p.id);
      if (!gift) { problems.push({ id: p.id, reason: 'GIFT_OUT_OF_STOCK' }); return false; }
      const gross = gift.price * gift.quantity, line: Work = { ...gift, gift: true, gross, product: 0, cart: 0, promo: 0, bonus: 0, net: gross, room: 0, claimed: true };
      take(line, bucket, gross, true); lines.push(line); record(p, bucket, gross);
      return true;
    }
    const amounts = new Map<Work, number>(); let exempt = false;
    if (p.kind === 'bxgy') {
      const buy = whole(r.buy), get = whole(r.get); if (!buy || !get) return false;
      // Every unit in scope, dearest first: the cheapest units are the free ones.
      const byPrice = mine.slice().sort((a, b) => b.price - a.price || a.productId - b.productId || (a.variantId || 0) - (b.variantId || 0));
      let free = Math.floor(byPrice.reduce((a, l) => a + l.quantity, 0) / (buy + get)) * get;
      for (const l of byPrice.reverse()) { if (!free) break; const n = Math.min(free, l.quantity); free -= n; amounts.set(l, Math.min(l.net, n * l.price)); }
      exempt = true;
    } else if (p.kind === 'bundle') {
      const parts = r.bundle?.items || []; if (!parts.length) return false;
      const found = parts.map(part => ({ part, line: goods.find(l => sameItem(part, l) && !(bucket === 'product' && l.claimed)) }));
      if (found.some(f => !f.line)) return false;
      const sets = Math.min(...found.map(f => Math.floor(f.line!.quantity / Math.max(1, f.part.quantity))));
      const listed = found.reduce((a, f) => a + f.line!.price * f.part.quantity, 0);
      const off = sets * Math.max(0, listed - r.bundle!.price); if (!off) return false;
      allocate(off, found.map(f => f.line!.price * f.part.quantity), found.map(f => f.line!.room)).forEach((n, i) => amounts.set(found[i].line!, (amounts.get(found[i].line!) || 0) + n));
    } else if (p.kind === 'percent') {
      if (p.target === 'cart') allocate(mulDiv(mine.reduce((a, l) => a + l.net, 0), whole(r.value), 10_000), mine.map(l => l.net), mine.map(l => l.room)).forEach((n, i) => amounts.set(mine[i], n));
      else for (const l of mine) amounts.set(l, Math.min(l.room, mulDiv(l.net, whole(r.value), 10_000)));
    } else if (p.kind === 'fixed') {
      if (p.target === 'cart') allocate(whole(r.value), mine.map(l => l.net), mine.map(l => l.room)).forEach((n, i) => amounts.set(mine[i], n));
      else for (const l of mine) amounts.set(l, Math.min(l.room, whole(r.value) * l.quantity));
    }
    const list = [...amounts].filter(([, n]) => n > 0), sum = list.reduce((a, [, n]) => a + n, 0);
    if (!sum) return false;
    const limited = capped(p, sum), parts = limited === sum ? list.map(([, n]) => n) : allocate(limited, list.map(([, n]) => n), list.map(([, n]) => n));
    list.forEach(([l], i) => { take(l, bucket, parts[i], exempt); if (bucket === 'product') l.claimed = true; });
    record(p, bucket, limited);
    return true;
  };

  const order = (a: Promotion, b: Promotion) => b.priority - a.priority || a.id - b.id;
  const bucketOf = (p: Promotion): AppliedPromotion['bucket'] => (p.code ? 'promo' : p.target === 'cart' ? 'cart' : 'product');
  const live = promotions.filter(conditions);
  const goodsRules = live.filter(p => p.kind !== 'free_delivery');
  for (const bucket of ['product', 'cart', 'promo'] as const)
    for (const p of goodsRules.filter(x => bucketOf(x) === bucket).sort(order))
      if (!goodsPromotion(p, bucket) && !problems.some(x => x.id === p.id)) problems.push({ id: p.id, reason: 'NOT_APPLICABLE' });

  const afterDiscounts = goods.reduce((a, l) => a + l.net, 0);
  const fee = input.pickup ? { amount: 0, pending: false } : input.delivery(policy.freeDeliveryBase === 'after_discounts' ? afterDiscounts : subtotal);
  let deliveryDiscount = 0, pending = fee.pending, free = false;
  for (const p of live.filter(x => x.kind === 'free_delivery').sort(order)) {
    if (input.pickup || free || (!fee.amount && !fee.pending)) { problems.push({ id: p.id, reason: 'NO_DELIVERY' }); continue; }
    if (!goods.some(l => inScope(p.rules.scope, l))) { problems.push({ id: p.id, reason: 'NOT_APPLICABLE' }); continue; }
    const off = capped(p, fee.amount);
    deliveryDiscount = off; free = off === fee.amount; if (free) pending = false;
    record(p, bucketOf(p), 0, off);
  }
  return { lines, applied, problems, deliveryBase: fee.amount, deliveryDiscount, pending, free, value: applied.reduce((a, x) => a + x.amount + x.delivery, 0) };
}

/** Which promotions may be tried together under the policy. */
function candidateSets(input: PriceInput): Promotion[][] {
  const { autos, policy } = input, code = input.code || null, all = code ? [...autos, code] : autos;
  const singles = all.map(p => [p]);
  if (policy.stacking === 'best_only') return singles;
  const together = autos.filter(p => p.stackable), withCode = code && code.stackable && policy.promoWithAuto;
  return [withCode ? [...together, code!] : together, ...singles].filter(s => s.length);
}

export function priceCart(input: PriceInput): PriceResult {
  // The set that saves the customer most wins; a tie is settled by priority, then by the older promotion.
  let best = attempt(input, []), bestKey = [0, -Infinity, -Infinity];
  for (const set of candidateSets(input)) {
    const a = attempt(input, set); if (!a.applied.length) continue;
    const used = set.filter(p => a.applied.some(x => x.id === p.id));
    const key = [a.value, Math.max(...used.map(p => p.priority)), -Math.min(...used.map(p => p.id))];
    const at = key.findIndex((k, i) => k !== bestKey[i]);
    if (!best.applied.length || (at >= 0 && key[at] > bestKey[at])) { best = a; bestKey = key; }
  }
  // Reasons are reported for the code (and gifts): checked alone, so the answer does not depend on the winning set.
  const problems = input.autos.flatMap(p => attempt(input, [p]).problems);
  if (input.code && !best.applied.some(a => a.id === input.code!.id)) {
    const alone = attempt(input, [input.code]);
    problems.push(alone.applied.length ? { id: input.code.id, reason: 'NOT_COMBINABLE' } : alone.problems[0] || { id: input.code.id, reason: 'NOT_APPLICABLE' });
  }

  const { lines, applied } = best, loyalty = input.policy.loyalty;
  const sum = (pick: (l: PricedLine) => number) => lines.reduce((a, l) => a + pick(l), 0);
  const payable = sum(l => l.net);
  let bonusMax = 0, bonusProblem: BonusProblem = null;
  const balance = whole(input.bonus?.balance);
  if (balance) {
    if (applied.length && !input.policy.bonusWithPromotions) bonusProblem = 'NOT_COMBINABLE';
    else if (payable < loyalty.minOrderForRedeem) bonusProblem = 'MIN_ORDER';
    else bonusMax = Math.min(balance, Math.floor(mulDiv(payable, loyalty.maxRedeemBp, 10_000) / Math.max(1, loyalty.pointValue)));
  }
  const bonusPoints = Math.min(whole(input.bonus?.requested), bonusMax), bonusAmount = bonusPoints * loyalty.pointValue;
  allocate(bonusAmount, lines.map(l => l.net), lines.map(l => l.net)).forEach((n, i) => { lines[i].bonus = n; lines[i].net -= n; });

  const deliveryFee = best.deliveryBase - best.deliveryDiscount;
  return {
    lines: lines.map(({ room: _room, claimed: _claimed, ...l }) => l),
    subtotal: sum(l => l.gross), productDiscount: sum(l => l.product), cartDiscount: sum(l => l.cart), promoDiscount: sum(l => l.promo),
    bonusPoints, bonusAmount, bonusMax, bonusProblem,
    deliveryBase: best.deliveryBase, deliveryDiscount: best.deliveryDiscount, deliveryFee, deliveryPending: best.pending, freeDelivery: best.free && applied.some(a => a.kind === 'free_delivery'),
    total: payable - bonusAmount + deliveryFee, applied, problems,
  };
}

/** The price tag of one unit: only an automatic percent/fixed product promotion without conditions may change it. */
export function unitPromotion(item: PriceLine, autos: Promotion[], policy: CommercePolicy): { id: number; name: string; nameRu: string; price: number; endsAt: string | null } | null {
  const plain = autos.filter(p => !p.code && p.audience === 'all' && p.target === 'items' && (p.kind === 'percent' || p.kind === 'fixed') && !p.rules.minSubtotal && !p.rules.minQuantity && inScope(p.rules.scope, item));
  if (!plain.length) return null;
  const r = priceCart({ lines: [{ ...item, quantity: 1 }], autos: plain, policy, delivery: () => ({ amount: 0, pending: false }), pickup: true });
  const won = plain.find(p => p.id === r.applied[0]?.id);
  return won && r.total < item.price ? { id: won.id, name: won.name, nameRu: won.nameRu, price: r.total, endsAt: won.endsAt } : null;
}

// ---------- Partial returns ----------
export type ReturnLine = { orderItemId: number; quantity: number; returned: number; net: number; bonus: number; discount: number };
/**
 * Share of a line for units `returned+1 … returned+count`. Cumulative rounding: whatever the split into several returns,
 * the parts always add up to exactly the line amount.
 */
export const shareOf = (amount: number, total: number, returned: number, count: number) => mulDiv(amount, returned + count, total) - mulDiv(amount, returned, total);

// ---------- Loyalty ----------
export type LedgerEntry = { id: number; kind: 'EARN' | 'REDEEM' | 'REVERSE' | 'EXPIRE' | 'ADJUST'; points: number; lotId: number | null; expiresAt: string | null; createdAt: string };
/**
 * Replays the ledger: credits are lots, debits use the lot that expires first (open-ended lots last), EXPIRE closes its own
 * lot. Returns the unspent rest of every lot, so `due` lists exactly what may expire at `now`.
 */
export function replayLedger(entries: LedgerEntry[], now: string) {
  const lots: { id: number; left: number; expiresAt: string | null }[] = [];
  for (const e of entries.slice().sort((a, b) => a.id - b.id)) {
    if (e.points > 0) { lots.push({ id: e.id, left: e.points, expiresAt: e.expiresAt }); continue; }
    let need = -e.points;
    const usable = e.kind === 'EXPIRE' ? lots.filter(l => l.id === e.lotId) : lots.filter(l => l.left > 0).sort((a, b) => (a.expiresAt ?? '9999').localeCompare(b.expiresAt ?? '9999') || a.id - b.id);
    for (const lot of usable) { const n = Math.min(need, lot.left); lot.left -= n; need -= n; if (!need) break; }
  }
  const open = lots.filter(l => l.left > 0), due = open.filter(l => l.expiresAt !== null && l.expiresAt <= now);
  const next = open.filter(l => l.expiresAt !== null && l.expiresAt > now).sort((a, b) => a.expiresAt!.localeCompare(b.expiresAt!))[0] ?? null;
  return { balance: entries.reduce((a, e) => a + e.points, 0), due, next };
}
export function tierFor(tiers: LoyaltyTier[], spent: number): LoyaltyTier | null {
  return tiers.filter(t => spent >= t.minSpent).sort((a, b) => b.minSpent - a.minSpent)[0] ?? null;
}
/** Points for the money paid for goods (after every discount and bonus; delivery never earns). */
export const earnedPoints = (policy: CommercePolicy, goodsPaid: number, spent: number) =>
  Math.floor(mulDiv(whole(goodsPaid), tierFor(policy.loyalty.tiers, spent)?.earnBp ?? policy.loyalty.earnBp, 10_000) / Math.max(1, policy.loyalty.pointValue));
