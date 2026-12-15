import { describe, expect, it } from 'vitest';
import { LIVE_RULES, acceptEvent, backoffMs, freshness, publishInterval, shouldPublish, validateCourierMessage, type CourierFix, type LiveEvent } from './live';

const T = Date.UTC(2026, 11, 15, 9, 0, 0);
const base = { v: 1, t: 'fix', seq: 1, epoch: 'e1', at: T, lat: 41.55, lng: 60.63, acc: 8, speed: 8, heading: 90, moving: true, matched: null,
  routeVersion: 1, remainingM: 2400, etaAt: T + 480_000, etaLowS: 420, etaHighS: 600, confidence: 'medium', routeStatus: 'ROUTE_READY', activeStop: true };
const ctx = (over = {}) => ({ epoch: 'e1', lastSeq: 0, last: null as CourierFix | null, profile: 'moto' as const, now: T + 1000, bounds: [59.85, 40.8, 61.95, 42.25], ...over });
const check = (m: object, c = ctx()) => validateCourierMessage(JSON.stringify(m), c);

describe('live contract: courier message validation', () => {
  it('accepts a valid fix and a valid signal', () => {
    expect(check(base).ok).toBe(true);
    expect(check({ v: 1, t: 'signal', seq: 2, epoch: 'e1', at: T, state: 'gps_lost' }).ok).toBe(true);
  });
  it('rejects wrong version, wrong epoch (reassigned courier), replay and out-of-order', () => {
    expect((check({ ...base, v: 2 }) as any).code).toBe('VERSION');
    expect((check({ ...base, epoch: 'old' }) as any).code).toBe('EPOCH');
    expect((check(base, ctx({ lastSeq: 1 })) as any).code).toBe('REPLAY');
    expect((check(base, ctx({ lastSeq: 5 })) as any).code).toBe('OUT_OF_ORDER');
  });
  it('rejects invalid coordinates, outside the region, low accuracy, future and stale timestamps', () => {
    expect((check({ ...base, lat: 91 }) as any).code).toBe('INVALID');
    expect((check({ ...base, lat: 0, lng: 0 }) as any).code).toBe('INVALID');
    expect((check({ ...base, lat: 39.65, lng: 66.96 }) as any).code).toBe('OUTSIDE_COVERAGE');
    expect((check({ ...base, acc: 900 }) as any).code).toBe('ACCURACY');
    expect((check({ ...base, at: T + 120_000 }) as any).code).toBe('FUTURE');
    expect((check({ ...base, at: T - 300_000 }) as any).code).toBe('TOO_OLD');
  });
  it('rejects implausible jumps against the last fix but accepts realistic movement', () => {
    const last = { ...base } as CourierFix;
    expect((check({ ...base, seq: 2, at: T + 4000, lat: 41.60 }, ctx({ lastSeq: 1, last, now: T + 4000 })) as any).code).toBe('JUMP');
    expect(check({ ...base, seq: 2, at: T + 4000, lng: 60.6303 }, ctx({ lastSeq: 1, last, now: T + 4000 })).ok).toBe(true);
    expect((check({ ...base, seq: 2, at: T - 1000 }, ctx({ lastSeq: 1, last, now: T + 4000 })) as any).code).toBe('OUT_OF_ORDER');
  });
  it('rejects oversized and malformed messages and invalid ETA values', () => {
    expect((validateCourierMessage('x'.repeat(LIVE_RULES.maxMessageBytes + 1), ctx()) as any).code).toBe('INVALID');
    expect((validateCourierMessage('{bad', ctx()) as any).code).toBe('INVALID');
    expect((check({ ...base, etaLowS: 700, etaHighS: 600 }) as any).message).toBe('eta interval');
    expect((check({ ...base, remainingM: -5 }) as any).code).toBe('INVALID');
    expect((check({ ...base, etaAt: T + 20 * 3_600_000 }) as any).code).toBe('INVALID');
    expect((check({ ...base, matched: { lat: 41.56, lng: 60.63, conf: 0.9 } }) as any).message).toBe('matched');
  });
});

describe('live freshness (no fabricated "live")', () => {
  const fix = { at: T, acc: 10, moving: true };
  it('LIVE → DELAYED → STALE for a moving courier; longer for a stationary one', () => {
    expect(freshness(fix, T + 3000)).toBe('LIVE');
    expect(freshness(fix, T + 20_000)).toBe('DELAYED');
    expect(freshness(fix, T + 40_000)).toBe('STALE');
    expect(freshness({ ...fix, moving: false }, T + 40_000)).toBe('LIVE');
    expect(freshness({ ...fix, moving: false }, T + 50_000)).toBe('DELAYED');
    expect(freshness({ ...fix, moving: false }, T + 80_000)).toBe('STALE');
  });
  it('low accuracy, waiting, offline and ended states', () => {
    expect(freshness({ ...fix, acc: 120 }, T + 1000)).toBe('LOW_ACCURACY');
    expect(freshness(null, T)).toBe('WAITING_FOR_LOCATION');
    expect(freshness(null, T, { courierConnected: false })).toBe('OFFLINE');
    expect(freshness(fix, T + 40_000, { courierConnected: false })).toBe('OFFLINE');
    expect(freshness(fix, T, { ended: true })).toBe('DELIVERY_ENDED');
  });
});

describe('adaptive publishing', () => {
  const prev = { ...base } as CourierFix;
  it('interval by movement: moving ≈ 4 s, slow ≈ 8 s, stationary ≈ 25 s', () => {
    expect(publishInterval(9, true)).toBe(LIVE_RULES.movingMs);
    expect(publishInterval(2, true)).toBe(LIVE_RULES.slowMs);
    expect(publishInterval(0.2, false)).toBe(LIVE_RULES.stationaryMs);
  });
  it('first fix and a new route version are sent immediately', () => {
    expect(shouldPublish(null, base as CourierFix, T, 0)).toBe(true);
    expect(shouldPublish(prev, { ...prev, routeVersion: 2 }, T + 100, T)).toBe(true);
  });
  it('identical positions are not resent before 3 × interval; real movement is sent after the interval', () => {
    expect(shouldPublish(prev, prev, T + 5000, T)).toBe(false);
    expect(shouldPublish(prev, prev, T + 13_000, T)).toBe(true);
    expect(shouldPublish(prev, { ...prev, lng: prev.lng + 0.0004 }, T + 2000, T)).toBe(false);
    expect(shouldPublish(prev, { ...prev, lng: prev.lng + 0.0004 }, T + 4500, T)).toBe(true);
  });
});

describe('subscriber event ordering and reconnect backoff', () => {
  const e = (over: Partial<LiveEvent>): LiveEvent => ({ v: 1, type: 'LOCATION_UPDATE', orderId: 1, session: 's', epoch: 'e1', seq: 10, serverAt: T, ...over });
  it('drops older, duplicate and other-epoch events; snapshots always apply', () => {
    expect(acceptEvent({ seq: 9, epoch: 'e1' }, e({}))).toBe(true);
    expect(acceptEvent({ seq: 10, epoch: 'e1' }, e({}))).toBe(false);
    expect(acceptEvent({ seq: 1, epoch: 'e1' }, e({ epoch: 'e0' }))).toBe(false);
    expect(acceptEvent({ seq: 99, epoch: 'e0' }, e({ type: 'SNAPSHOT', epoch: 'e1' }))).toBe(true);
    expect(acceptEvent({ seq: 1, epoch: 'e1' }, e({ v: 2 as 1 }))).toBe(false);
  });
  it('backoff grows with jitter and is capped at 30 s', () => {
    expect(backoffMs(0, 0)).toBe(500);
    expect(backoffMs(10, 1)).toBe(30_000);
    expect(backoffMs(2, 0.5)).toBeLessThan(backoffMs(4, 0.5));
  });
});
