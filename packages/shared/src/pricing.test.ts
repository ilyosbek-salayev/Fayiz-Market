import { describe, expect, it } from 'vitest';
import { allocate, earnedPoints, priceCart, replayLedger, shareOf, tierFor, unitPromotion, type CommercePolicy, type LedgerEntry, type PriceInput, type PriceLine, type Promotion } from './pricing';

const policy = (over: Partial<CommercePolicy> = {}): CommercePolicy => ({ stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [] }, ...over });
let next = 1;
const promo = (over: Partial<Promotion> & Pick<Promotion, 'kind'>): Promotion => ({ id: next++, version: 1, name: 'P', nameRu: '', code: null, target: 'items', stackable: true, priority: 0, startsAt: null, endsAt: null, audience: 'all', rules: { scope: { type: 'all', ids: [] } }, ...over });
const all = { type: 'all' as const, ids: [] };
const line = (productId: number, price: number, quantity = 1, over: Partial<PriceLine> = {}): PriceLine => ({ productId, variantId: null, categoryId: 1, price, quantity, ...over });
const run = (over: Partial<PriceInput>) => {
  const r = priceCart({ lines: [line(1, 500_000)], autos: [], policy: policy(), delivery: () => ({ amount: 0, pending: false }), pickup: false, ...over });
  // Invariants of every calculation.
  expect(r.total).toBe(r.subtotal - r.productDiscount - r.cartDiscount - r.promoDiscount - r.bonusAmount + r.deliveryFee);
  expect(r.applied.reduce((a, x) => a + x.amount, 0)).toBe(r.productDiscount + r.cartDiscount + r.promoDiscount);
  for (const l of r.lines) { expect(l.net).toBe(l.gross - l.product - l.cart - l.promo - l.bonus); expect(l.net).toBeGreaterThanOrEqual(0); }
  for (const n of [r.total, r.productDiscount, r.cartDiscount, r.promoDiscount, r.bonusAmount]) expect(Number.isSafeInteger(n)).toBe(true);
  return r;
};

describe('priceCart', () => {
  it('TEST A: 500 000 − 10 % − 20 000 code − 10 000 bonus = 420 000', () => {
    const r = run({ autos: [promo({ kind: 'percent', rules: { value: 1000, scope: all } })], code: promo({ kind: 'fixed', target: 'cart', code: 'MINUS20', rules: { value: 20_000, scope: all } }), bonus: { requested: 10_000, balance: 15_000 } });
    expect([r.productDiscount, r.promoDiscount, r.bonusAmount, r.total]).toEqual([50_000, 20_000, 10_000, 420_000]);
  });
  it('TEST C: two promotions that may not combine → the better one only, whatever their order', () => {
    const a = promo({ kind: 'percent', stackable: false, rules: { value: 1000, scope: all } }), b = promo({ kind: 'fixed', target: 'cart', stackable: false, rules: { value: 70_000, scope: all } });
    for (const autos of [[a, b], [b, a]]) { const r = run({ autos }); expect(r.applied.map(x => x.id)).toEqual([b.id]); expect(r.total).toBe(430_000); }
    expect(run({ policy: policy({ stacking: 'best_only' }), autos: [{ ...a, stackable: true }, { ...b, stackable: true }] }).total).toBe(430_000);
  });
  it('equal savings: higher priority wins, then the older promotion', () => {
    const a = promo({ kind: 'percent', stackable: false, rules: { value: 1000, scope: all } }), b = promo({ kind: 'fixed', target: 'cart', stackable: false, rules: { value: 50_000, scope: all } });
    expect(run({ autos: [b, a] }).applied[0].id).toBe(a.id);
    expect(run({ autos: [a, { ...b, priority: 5 }] }).applied[0].id).toBe(b.id);
  });
  it('a code that cannot combine is refused with a reason when the automatic promotion saves more', () => {
    const auto = promo({ kind: 'percent', rules: { value: 2000, scope: all } }), code = promo({ kind: 'fixed', target: 'cart', code: 'X', rules: { value: 10_000, scope: all } });
    const r = run({ policy: policy({ promoWithAuto: false }), autos: [auto], code });
    expect(r.total).toBe(400_000); expect(r.problems).toContainEqual({ id: code.id, reason: 'NOT_COMBINABLE' });
  });
  it('scopes: product, variant and category', () => {
    const lines = [line(1, 100_000), line(2, 100_000, 1, { variantId: 7, categoryId: 2 }), line(2, 100_000, 1, { variantId: 8, categoryId: 2 })];
    const off = (type: 'products' | 'variants' | 'categories', ids: number[]) => run({ lines, autos: [promo({ kind: 'percent', rules: { value: 1000, scope: { type, ids } } })] }).productDiscount;
    expect([off('products', [1]), off('variants', [8]), off('categories', [2])]).toEqual([10_000, 10_000, 20_000]);
  });
  it('conditions: minimal cart and minimal quantity, with the missing amount reported', () => {
    const p = promo({ kind: 'fixed', target: 'cart', code: 'C', rules: { value: 5000, minSubtotal: 600_000, scope: all } });
    const r = run({ code: p }); expect(r.total).toBe(500_000); expect(r.problems).toEqual([{ id: p.id, reason: 'MIN_SUBTOTAL', need: 600_000 }]);
    const q = promo({ kind: 'fixed', rules: { value: 1000, minQuantity: 3, scope: all } });
    expect(run({ lines: [line(1, 10_000, 2)], autos: [q] }).productDiscount).toBe(0);
    expect(run({ lines: [line(1, 10_000, 3)], autos: [q] }).productDiscount).toBe(3000);
  });
  it('maximum discount, rounding down and proportional split keep the sums exact', () => {
    expect(run({ autos: [promo({ kind: 'percent', rules: { value: 5000, maxDiscount: 33_333, scope: all } })] }).productDiscount).toBe(33_333);
    const r = run({ lines: [line(1, 333), line(2, 333), line(3, 334)], autos: [promo({ kind: 'percent', target: 'cart', rules: { value: 999, scope: all } })] });
    expect(r.cartDiscount).toBe(99); expect(r.total).toBe(901);
  });
  it('never below the floor price and never negative', () => {
    expect(run({ policy: policy({ floorBp: 8000 }), autos: [promo({ kind: 'percent', rules: { value: 5000, scope: all } })] }).total).toBe(400_000);
    const r = run({ lines: [line(1, 5000)], autos: [promo({ kind: 'fixed', target: 'cart', rules: { value: 1_000_000, scope: all } })], bonus: { requested: 500, balance: 500 } });
    expect(r.total).toBe(0); expect(r.bonusPoints).toBe(0);
  });
  it('buy 2 get 1: the cheapest units are free', () => {
    const p = promo({ kind: 'bxgy', rules: { buy: 2, get: 1, scope: all } });
    expect(run({ lines: [line(1, 30_000, 2), line(2, 10_000)], autos: [p] }).total).toBe(60_000);
    expect(run({ lines: [line(1, 30_000, 2)], autos: [p] }).total).toBe(60_000);
    expect(run({ lines: [line(1, 30_000, 7)], autos: [p] }).total).toBe(150_000);
  });
  it('gift: added as a fully discounted line, only when it is really in stock', () => {
    const p = promo({ kind: 'gift', rules: { buy: 2, scope: all, gift: { productId: 9, quantity: 1 } } });
    const lines = [line(1, 50_000, 2)];
    const r = run({ lines, autos: [p], gifts: new Map([[p.id, line(9, 7000)]]) });
    expect(r.total).toBe(100_000); expect(r.subtotal).toBe(107_000); expect(r.lines.at(-1)).toMatchObject({ productId: 9, gift: true, net: 0 });
    const none = run({ lines, autos: [p] }); expect(none.lines).toHaveLength(1); expect(none.problems).toContainEqual({ id: p.id, reason: 'GIFT_OUT_OF_STOCK' });
  });
  it('bundle: the set price, as many complete sets as the cart has', () => {
    const p = promo({ kind: 'bundle', rules: { scope: all, bundle: { price: 80_000, items: [{ productId: 1, quantity: 1 }, { productId: 2, quantity: 2 }] } } });
    expect(run({ lines: [line(1, 50_000, 2), line(2, 25_000, 5)], autos: [p] }).total).toBe(225_000 - 40_000);
    expect(run({ lines: [line(1, 50_000)], autos: [p] }).total).toBe(50_000);
  });
  it('one product promotion per line; different lines may have different ones', () => {
    const a = promo({ kind: 'percent', priority: 1, rules: { value: 1000, scope: { type: 'products', ids: [1] } } }), b = promo({ kind: 'percent', rules: { value: 500, scope: all } });
    expect(run({ lines: [line(1, 100_000), line(2, 100_000)], autos: [a, b] }).productDiscount).toBe(15_000);
    // A single promotion that saves more than the combination wins.
    expect(run({ lines: [line(1, 100_000), line(2, 100_000)], autos: [a, { ...b, rules: { value: 2000, scope: all } }] }).productDiscount).toBe(40_000);
  });
  it('delivery: free-delivery promotion, pending fee and the threshold base', () => {
    const fee = (from: number) => (goods: number) => (goods >= from ? { amount: 0, pending: false } : { amount: 15_000, pending: false });
    const free = promo({ kind: 'free_delivery', rules: { minSubtotal: 400_000, scope: all } });
    const r = run({ autos: [free], delivery: fee(1e9) }); expect([r.deliveryBase, r.deliveryDiscount, r.total, r.freeDelivery]).toEqual([15_000, 15_000, 500_000, true]);
    const p = run({ autos: [free], delivery: () => ({ amount: 0, pending: true }) }); expect([p.deliveryPending, p.freeDelivery]).toEqual([false, true]);
    const ten = promo({ kind: 'percent', rules: { value: 1000, scope: all } });
    expect(run({ autos: [ten], delivery: fee(500_000) }).deliveryFee).toBe(0);
    expect(run({ autos: [ten], delivery: fee(500_000), policy: policy({ freeDeliveryBase: 'after_discounts' }) }).deliveryFee).toBe(15_000);
    expect(run({ autos: [free], delivery: fee(1e9), pickup: true }).applied).toEqual([]);
  });
  it('bonus: balance, share limit, minimal order and «not with promotions»', () => {
    expect(run({ bonus: { requested: 999_999, balance: 400_000 } }).bonusPoints).toBe(250_000);
    expect(run({ bonus: { requested: 999_999, balance: 100 } }).bonusPoints).toBe(100);
    expect(run({ policy: policy({ bonusWithPromotions: false }), autos: [promo({ kind: 'percent', rules: { value: 1000, scope: all } })], bonus: { requested: 100, balance: 100 } })).toMatchObject({ bonusPoints: 0, bonusProblem: 'NOT_COMBINABLE' });
    const p = policy(); p.loyalty = { ...p.loyalty, pointValue: 100, minOrderForRedeem: 600_000 };
    expect(run({ policy: p, bonus: { requested: 5, balance: 5 } }).bonusProblem).toBe('MIN_ORDER');
  });
});

describe('unitPromotion', () => {
  it('shows only unconditional automatic product promotions', () => {
    const ten = promo({ kind: 'percent', rules: { value: 1000, scope: all } });
    expect(unitPromotion(line(1, 100_000), [ten], policy())?.price).toBe(90_000);
    for (const other of [{ ...ten, code: 'A' }, { ...ten, audience: 'first' as const }, { ...ten, target: 'cart' as const }, { ...ten, rules: { ...ten.rules, minQuantity: 2 } }]) expect(unitPromotion(line(1, 100_000), [other], policy())).toBeNull();
  });
});

describe('returns and loyalty', () => {
  it('partial returns add up to the line amount exactly', () => {
    for (const [amount, total] of [[100_000, 3], [99_999, 7], [1, 5]]) { let sum = 0; for (let i = 0; i < total; i++) sum += shareOf(amount, total, i, 1); expect(sum).toBe(amount); }
    expect(allocate(10, [1, 1, 1], [10, 10, 10]).reduce((a, b) => a + b)).toBe(10);
  });
  const e = (id: number, kind: LedgerEntry['kind'], points: number, expiresAt: string | null = null, lotId: number | null = null): LedgerEntry => ({ id, kind, points, expiresAt, lotId, createdAt: '' });
  it('expires only the unspent rest of a lot, first-expiring points are used first', () => {
    const entries = [e(1, 'EARN', 100, '2026-01-01'), e(2, 'ADJUST', 50), e(3, 'REDEEM', -30)];
    expect(replayLedger(entries, '2026-02-01')).toMatchObject({ balance: 120, due: [{ id: 1, left: 70 }] });
    const after = [...entries, e(4, 'EXPIRE', -70, null, 1), e(5, 'REDEEM', -50), e(6, 'EARN', 40, '2026-03-01')];
    expect(replayLedger(after, '2026-03-02')).toMatchObject({ balance: 40, due: [{ id: 6, left: 40 }] });
  });
  it('tiers and earned points', () => {
    const p = policy(); p.loyalty.tiers = [{ name: 'Silver', minSpent: 1_000_000, earnBp: 200 }, { name: 'Gold', minSpent: 5_000_000, earnBp: 300 }];
    expect(tierFor(p.loyalty.tiers, 999_999)).toBeNull(); expect(tierFor(p.loyalty.tiers, 5_000_000)?.name).toBe('Gold');
    expect([earnedPoints(p, 420_000, 0), earnedPoints(p, 420_000, 1_000_000)]).toEqual([4200, 8400]);
  });
});
