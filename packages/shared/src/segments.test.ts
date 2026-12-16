import { describe, expect, it } from 'vitest';
import { matches, segmentSql, segmentsOf, type CrmPolicy, type CustomerStats } from './segments';

const NOW = Date.parse('2026-12-16T10:00:00Z');
const policy: CrmPolicy = { newDays: 30, repeatOrders: 2, frequent: { orders: 3, days: 30 }, dormantDays: 60, orderBands: [{ name: '10+', min: 10 }, { name: '5+', min: 5 }], spendBands: [{ name: 'VIP', min: 5_000_000 }, { name: 'Doimiy', min: 1_000_000 }] };
const person = (over: Partial<CustomerStats>): CustomerStats => ({ registeredAt: '2025-01-01 00:00:00', purchases: 0, spent: 0, lastPurchaseAt: null, recent: 0, ...over });
const names = (s: CustomerStats, p: CrmPolicy | null = policy, tiers: Parameters<typeof segmentsOf>[1] = []) => segmentsOf(p, tiers, NOW).filter(x => matches(s, x.rule)).map(x => x.name);

describe('customer segments', () => {
  it('nothing exists until the owner sets a number', () => {
    expect(segmentsOf(null, [], NOW)).toEqual([]);
    expect(segmentsOf({ newDays: null, repeatOrders: null, frequent: null, dormantDays: null, orderBands: [], spendBands: [] }, [], NOW)).toEqual([]);
  });
  it('new, repeat, frequent and dormant follow the owner’s limits, edges included', () => {
    expect(names(person({ registeredAt: '2026-11-16 10:00:00' }))).toEqual(['Yangi']);
    expect(names(person({ registeredAt: '2026-11-16 09:59:59' }))).toEqual([]);
    expect(names(person({ purchases: 2, recent: 2, lastPurchaseAt: '2026-12-10 00:00:00' }))).toEqual(['Takroriy xaridor']);
    expect(names(person({ purchases: 3, recent: 3, lastPurchaseAt: '2026-12-10 00:00:00' }))).toEqual(['Takroriy xaridor', 'Tez-tez xarid qiladi']);
    expect(names(person({ purchases: 1, lastPurchaseAt: '2026-10-01 00:00:00' }))).toEqual(['Anchadan beri xarid qilmagan']);
  });
  it('somebody who never bought is not «dormant»', () => { expect(names(person({}))).toEqual([]); });
  it('only the highest reached step counts, whatever order the steps were typed in', () => {
    expect(names(person({ purchases: 12, spent: 4_999_999, lastPurchaseAt: '2026-12-10 00:00:00' }))).toEqual(['Takroriy xaridor', '10+', 'Doimiy']);
    expect(names(person({ purchases: 5, spent: 5_000_000, lastPurchaseAt: '2026-12-10 00:00:00' }))).toEqual(['Takroriy xaridor', '5+', 'VIP']);
  });
  it('Phase 08 levels become segments by the same net sum', () => {
    const tiers = [{ name: 'Standard', minSpent: 0, earnBp: 100 }, { name: 'Silver', minSpent: 300_000, earnBp: 200 }];
    expect(names(person({ spent: 299_999 }), null, tiers)).toEqual(['Standard']);
    expect(names(person({ spent: 300_000 }), null, tiers)).toEqual(['Silver']);
  });
  it('the SQL filter carries exactly the same limits', () => {
    const rule = (key: string) => segmentSql(segmentsOf(policy, [], NOW).find(s => s.key === key)!.rule);
    expect(rule('spend:0')).toEqual({ sql: 'spent>=? AND spent<?', values: [1_000_000, 5_000_000] });
    expect(rule('spend:1')).toEqual({ sql: 'spent>=?', values: [5_000_000] });
    expect(rule('dormant')).toEqual({ sql: 'purchases>=? AND last_at<?', values: [1, '2026-10-17 10:00:00'] });
    expect(rule('frequent')).toEqual({ sql: 'recent>=?', values: [3] });
  });
});
