import { describe, expect, it } from 'vitest';
import { FREE_LIMITS, PAID, level } from './free-limits.mjs';
import { ASSUMED, MEASURED, SCENARIOS, day, freeShares, paidMonth, report } from './resource-model.mjs';

const quiet = { workerRequests: 0, cpuMs: 0, d1Read: 0, d1Written: 0, doRequests: 0, doGBs: 0, doWritten: 0, r2ClassBMonth: 0, r2ClassAMonth: 0, d1MB: 1 };
describe('resource and cost model (Phase 14)', () => {
  it('the bill follows the examples of the official price page', () => {
    // workers/platform/pricing, example 1: 15 M requests and 7 ms each → $5 + $1.50 + $1.50
    const bill = paidMonth({ ...quiet, workerRequests: 500_000 - 2_000, cpuMs: 3_500_000 }); expect(bill.parts.workerRequests).toBeCloseTo(1.5, 6); expect(bill.parts.workerCpu).toBeCloseTo(1.5, 6); expect(bill.total).toBeCloseTo(8, 6);
    expect(paidMonth(quiet)).toMatchObject({ base: 5, extra: 0, total: 5 });
  });
  it('Durable Objects and R2 round what is over up to a whole million, Workers and D1 do not', () => {
    expect(paidMonth({ ...quiet, doRequests: 1_000_001 / 30 }).parts.doRequests).toBeCloseTo(PAID.doRequests.perMillion, 9); expect(paidMonth({ ...quiet, r2ClassBMonth: 10_000_001 }).parts.r2B).toBeCloseTo(0.36, 9);
    expect(paidMonth({ ...quiet, d1Written: 50_500_000 / 30 - 2_500 }).parts.d1Written).toBeCloseTo(0.5, 6);
  });
  it('a day fits Free only when every allowance does, the other projects of the account included', () => {
    const just = freeShares({ ...quiet, workerRequests: FREE_LIMITS.workerRequestsPerDay - 2_000 - 1 }); expect(just.fits).toBe(true); const over = freeShares({ ...quiet, workerRequests: FREE_LIMITS.workerRequestsPerDay - 2_000 }); expect(over.fits).toBe(false); expect(over.first.key).toBe('workerRequests');
    expect(freeShares({ ...quiet, d1Written: 60_000 }, 2).fits).toBe(false); expect(level(70, 100)).toBe('WARN'); expect(level(90, 100)).toBe('CRITICAL');
  });
  it('every scenario costs less with this phase than before it, and more customers never cost less', () => {
    const days = SCENARIOS.map(s => day(s)), old = SCENARIOS.map(s => day(s, 'before')); for (const k of ['workerRequests', 'd1Read', 'd1Written', 'doRequests'] as const) { days.forEach((d, i) => expect(d[k], `${k} ${i}`).toBeLessThan(old[i][k])); for (let i = 1; i < days.length; i++) expect(days[i][k]).toBeGreaterThan(days[i - 1][k]); }
  });
  it('one modelled visit is near the measured one (8 230 → about 3 000 rows after the last change, 37 requests without pictures)', () => {
    const s = { customers: 1000, deliveries: 0.8, products: 500, dashboards: 1, cache: 0.25 }, d = day(s, 'after', ASSUMED, 1), visits = 1000 * ASSUMED.sessionsPerCustomer; expect((d.asks.shopping + d.asks.statistics + d.asks.waiting) / visits).toBeGreaterThan(22); expect((d.asks.shopping + d.asks.statistics + d.asks.waiting) / visits).toBeLessThan(40); expect(MEASURED.after.analyticsPerSession).toBe(6);
  });
  it('the report names assumptions apart and has all five scenarios', () => { const t = report(); for (const x of ['100 / 10', '1 000 / 50', '5 000 / 100', '10 000 / 500', '20 000 / 1 000', 'Paid: asosiy toʻlov', 'Paid: ortigʻi']) expect(t).toContain(x); });
});
