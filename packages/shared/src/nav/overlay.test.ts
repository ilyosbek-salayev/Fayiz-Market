import { describe, expect, it } from 'vitest';
import { at, fixture, type FixWay } from './fixture';
import { Router } from './router';
import { buildSegIndex } from './graph';
import { closedSegments, closureActive, emptyOverlay, validateClosure, type Overlay } from './overlay';
import { routeViolations } from './validate';

const N: Record<number, [number, number]> = { 1: [0, 0], 2: [3, 0], 3: [6, 0], 4: [0, 3], 5: [3, 3], 6: [6, 3] };
const W: FixWay[] = [[1, [1, 2, 3], { highway: 'residential' }], [2, [4, 5, 6], { highway: 'residential' }], [3, [1, 4], { highway: 'residential' }], [4, [2, 5], { highway: 'residential' }], [5, [3, 6], { highway: 'residential' }]];
const T = Date.UTC(2026, 11, 14, 10);
const mid = at(4.5, 0);
const ov = (extra: Partial<Overlay['closures'][0]> = {}): Overlay => ({ ...emptyOverlay(), version: 3, closures: [{ id: 'c1', kind: 'construction', points: [[mid.lat, mid.lng]], radiusM: 15, profiles: ['car', 'moto'], note: '', from: null, until: null, createdAt: '', source: 'admin', ...extra }] });

describe('road intelligence overlay', () => {
  const g = fixture(N, W), ix = buildSegIndex(g), rt = new Router(g);
  it('a closure point closes only the segment it lies on, for the listed profiles', () => {
    const car = closedSegments(g, ix, ov(), 'car', T);
    expect([...car].map(s => g.segWay[s])).toEqual([1]);
    expect(closedSegments(g, ix, ov(), 'foot', T).size).toBe(0);
  });
  it('the route avoids the closure and is still legal; without it the closed road is used', () => {
    const closed = closedSegments(g, ix, ov(), 'car', T);
    const open = rt.route(at(0, 0), at(6, 0), { profile: 'car' }).route!;
    expect(open.distanceM).toBeLessThan(560);
    const r = rt.route(at(0, 0), at(6, 0), { profile: 'car', closedSegments: closed }).route!;
    expect(routeViolations(g, r, 'car', closed)).toEqual([]);
    expect(r.edges.some(e => closed.has(e >> 1))).toBe(false);
    expect(r.distanceM).toBeGreaterThan(open.distanceM + 300);
  });
  it('time window: not yet active and expired closures do not block', () => {
    const c = ov({ from: new Date(T + 3600_000).toISOString() }).closures[0];
    expect(closureActive(c, T)).toBe(false);
    expect(closedSegments(g, ix, ov({ until: new Date(T - 1).toISOString() }), 'car', T).size).toBe(0);
  });
  it('validation rejects points outside the region, bad radius, reversed time window', () => {
    const b = g.meta.bounds;
    expect(validateClosure({ points: [[mid.lat, mid.lng]] }, b).ok).toBe(true);
    expect(validateClosure({ points: [[40, 60]] }, b).ok).toBe(false);
    expect(validateClosure({ points: [[mid.lat, mid.lng]], radiusM: 500 }, b).ok).toBe(false);
    expect(validateClosure({ points: [[mid.lat, mid.lng]], from: '2026-12-15T10:00:00Z', until: '2026-12-15T09:00:00Z' }, b).ok).toBe(false);
    expect(validateClosure({ points: [] }, b).ok).toBe(false);
  });
});
