import { describe, expect, it } from 'vitest';
import { periodOf, tashkentDay } from './finance';
import { FEATURES, isFeatureEnabled } from './features';

describe('money report', () => {
  it('requires an explicit switch, supports rollback and stays off for unknown values', () => {
    expect(FEATURES.finance).toMatchObject({ ready: true, default: false });
    for (const value of ['', '0', 'false', 'unknown']) expect(isFeatureEnabled({ feature_finance: value }, 'finance', {})).toBe(false);
    expect(isFeatureEnabled({ feature_finance: '1' }, 'finance', {})).toBe(true);
  });
  it('a day begins at midnight in Tashkent, wherever the server is', () => {
    expect(tashkentDay(Date.parse('2026-12-16T18:59:59Z'))).toBe('2026-12-16'); expect(tashkentDay(Date.parse('2026-12-16T19:00:00Z'))).toBe('2026-12-17');
    expect(periodOf('2026-12-16', '2026-12-16')).toMatchObject({ start: '2026-12-15 19:00:00', end: '2026-12-16 19:00:00', days: 1 });
  });
  it('both ends of a period are included, also over months and years', () => { expect(periodOf('2026-12-28', '2027-01-03')).toMatchObject({ days: 7, start: '2026-12-27 19:00:00', end: '2027-01-03 19:00:00' }); });
  it('today is the default', () => { expect(periodOf(undefined, undefined, '2026-12-16')).toMatchObject({ from: '2026-12-16', to: '2026-12-16' }); });
  it('refuses dates that do not exist, a reversed period and more than a year', () => { for (const [a, b] of [['2026-02-30', '2026-03-01'], ['16.12.2026', '2026-12-16'], ['2026-12-16', '2026-12-15'], ['2025-01-01', '2026-12-16']]) expect(() => periodOf(a, b), `${a} ${b}`).toThrow(); });
});
