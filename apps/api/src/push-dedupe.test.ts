import { describe, expect, it } from 'vitest';
import { customerDedupeId } from './push';

describe('customer push de-duplication key (Phase 07)', () => {
  it('is stable per (order, kind), negative (never a real notification id) and unique across kinds and orders', () => {
    expect(customerDedupeId(42, 'delivery_depart')).toBe(customerDedupeId(42, 'delivery_depart'));
    expect(customerDedupeId(42, 'delivery_depart')!).toBeLessThan(0);
    const ids = new Set<number>();
    for (let o = 1; o <= 300; o++) for (const k of ['order_confirmed', 'delivery_assigned', 'delivery_depart', 'delivery_handover', 'order_cancelled']) ids.add(customerDedupeId(o, k)!);
    expect(ids.size).toBe(1500);
  });
  it('unknown kinds are not de-duplicated (null → previous behaviour)', () => {
    expect(customerDedupeId(1, 'something_new')).toBeNull();
  });
});
