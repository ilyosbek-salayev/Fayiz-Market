import { describe, expect, it } from 'vitest';
import { CAL_RULES, addTrip, factorFor, periodOf, validTrip, type Calibration, type TripSummary } from './calibration';

// SYNTHETIC data only — deterministic tests of the framework, not field calibration.
const trip = (over: Partial<TripSummary> = {}): TripSummary => ({ profile: 'moto', roadClass: 'residential', period: 'day', expectedS: 600, actualS: 720, stationaryS: 0, distanceM: 3000, graphVersion: 'g1', ...over });
const empty = (): Calibration => ({ version: 1, graphVersion: 'g1', buckets: {}, updatedAt: '' });
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

describe('ETA calibration framework (synthetic)', () => {
  it('rejects short, implausible and foreign-graph trips', () => {
    expect(validTrip(trip(), 'g1')).toBe(true);
    expect(validTrip(trip({ actualS: 60 }), 'g1')).toBe(false);
    expect(validTrip(trip({ distanceM: 100 }), 'g1')).toBe(false);
    expect(validTrip(trip({ actualS: 600 * 4 }), 'g1')).toBe(false);
    expect(validTrip(trip(), 'g2')).toBe(false);
    expect(validTrip(trip({ roadClass: 'DROP TABLE' }), 'g1')).toBe(false);
  });
  it('small samples never change the ETA (factor 1, not reliable)', () => {
    let c = empty(); for (let i = 0; i < CAL_RULES.minSamples - 1; i++) c = addTrip(c, trip());
    expect(factorFor(c, trip())).toEqual({ factor: 1, samples: CAL_RULES.minSamples - 1, reliable: false });
  });
  it('enough consistent samples give a bounded factor ≈ actual / expected', () => {
    let c = empty(); for (let i = 0; i < 60; i++) c = addTrip(c, trip({ actualS: 600 * (1.15 + (rnd() - 0.5) * 0.1) }));
    const f = factorFor(c, trip()); expect(f.reliable).toBe(true); expect(f.factor).toBeGreaterThan(1.1); expect(f.factor).toBeLessThan(1.2);
  });
  it('inconsistent samples (high spread) are not trusted; factors are capped', () => {
    let c = empty(); for (let i = 0; i < 60; i++) c = addTrip(c, trip({ actualS: i % 2 ? 300 : 1500 }));
    expect(factorFor(c, trip()).reliable).toBe(false);
    let d = empty(); for (let i = 0; i < 60; i++) d = addTrip(d, trip({ actualS: 1700 }));
    expect(factorFor(d, trip()).factor).toBe(CAL_RULES.maxFactor);
  });
  it('waiting at the door is excluded up to half the trip; a new graph version starts a new table', () => {
    let c = empty(); for (let i = 0; i < 40; i++) c = addTrip(c, trip({ actualS: 900, stationaryS: 300 }));
    expect(factorFor(c, trip()).factor).toBe(1);
    expect(addTrip(c, trip({ graphVersion: 'g2' })).buckets['moto|residential|day'].n).toBe(1);
  });
  it('time-of-day buckets use Asia/Tashkent', () => {
    expect(periodOf(Date.UTC(2026, 11, 15, 3, 0))).toBe('morning'); // 08:00 Tashkent
    expect(periodOf(Date.UTC(2026, 11, 15, 20, 0))).toBe('night');  // 01:00
  });
});
