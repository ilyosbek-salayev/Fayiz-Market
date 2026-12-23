import { describe, expect, it, vi } from 'vitest';
import type { Bindings } from './lib';
import { commerceState, isPricingRace, normalizeCode, policySchema, policyUsable, promotionState, type PolicyRow, type PromotionRow } from './commerce';
import { FEATURES, isFeatureEnabled } from './features';

const production = { ENVIRONMENT: 'production' } as Bindings, local = { ENVIRONMENT: 'development' } as Bindings;
const config = { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [] } } as const;

describe('activation guards', () => {
  it('production never uses a policy the owner has not approved', () => {
    const row = (source: 'test' | 'owner') => ({ version: 1, config, source, createdAt: '' }) as unknown as PolicyRow;
    expect([policyUsable(production, null), policyUsable(production, row('test')), policyUsable(production, row('owner')), policyUsable(local, row('test'))]).toEqual([false, false, true, true]);
  });
  it('reviewed commerce switches default to off and require an explicit stored on', () => {
    for (const key of ['promotions', 'loyalty'] as const) {
      expect(FEATURES[key].ready).toBe(true);
      expect(FEATURES[key].default).toBe(false);
      expect(isFeatureEnabled({}, key, production)).toBe(false);
      expect(isFeatureEnabled({ [`feature_${key}`]: '0' }, key, production)).toBe(false);
      expect(isFeatureEnabled({ [`feature_${key}`]: '1' }, key, production)).toBe(true);
    }
  });
  it('production commerce remains inactive until a persisted owner-approved policy exists', async () => {
    const first = vi.fn();
    const prepare = vi.fn(() => ({ first }));
    const env = { ...production, DB: { prepare } } as unknown as Bindings;
    const on = { feature_promotions: '1', feature_loyalty: '1' };
    expect(await commerceState(env, {})).toBeNull();
    expect(prepare).not.toHaveBeenCalled();
    first.mockResolvedValueOnce(null);
    expect(await commerceState(env, on)).toBeNull();
    const row = { version: 1, config: JSON.stringify(config), created_at: '' };
    first.mockResolvedValueOnce({ ...row, source: 'test' });
    expect(await commerceState(env, on)).toBeNull();
    first.mockResolvedValueOnce({ ...row, source: 'owner' });
    expect(await commerceState(env, on)).toMatchObject({ promotions: true, loyalty: true, policy: { source: 'owner' } });
    first.mockResolvedValueOnce({ ...row, source: 'owner' });
    expect(await commerceState(env, { ...on, feature_loyalty: '0' })).toMatchObject({ promotions: true, loyalty: false });
    first.mockResolvedValueOnce({ ...row, source: 'owner' });
    expect(await commerceState(env, { ...on, feature_promotions: '0' })).toMatchObject({ promotions: false, loyalty: true });
  });
  it('a policy has no silent defaults: every value must be given, whole numbers only', () => {
    expect(policySchema.safeParse(config).success).toBe(true);
    expect(policySchema.safeParse({ ...config, floorBp: undefined }).success).toBe(false);
    expect(policySchema.safeParse({ ...config, loyalty: { ...config.loyalty, earnBp: 0.5 } }).success).toBe(false);
  });
});
describe('promotion state', () => {
  const row = (over: Partial<PromotionRow>) => ({ enabled: 1, cancelled_at: null, starts_at: null, ends_at: null, ...over }) as PromotionRow, now = '2026-12-16 10:00:00';
  it('follows server time; the end moment itself is already over', () => {
    expect([row({}), row({ starts_at: '2026-12-16 10:00:01' }), row({ ends_at: now }), row({ enabled: 0 }), row({ cancelled_at: now })].map(r => promotionState(r, now))).toEqual(['active', 'scheduled', 'ended', 'disabled', 'cancelled']);
  });
  it('normalises codes and recognises race errors', () => {
    expect(normalizeCode(' bahor 20 ')).toBe('BAHOR20');
    expect([isPricingRace(new Error('D1_ERROR: PROMO_LIMIT')), isPricingRace(new Error('D1_ERROR: BONUS_INSUFFICIENT')), isPricingRace(new Error('OUT_OF_STOCK'))]).toEqual([true, true, false]);
  });
});
