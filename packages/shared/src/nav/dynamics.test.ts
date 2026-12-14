import { describe, expect, it } from 'vitest';
import { at, fixture, type FixWay } from './fixture';
import { GpsFilter } from './gps';
import { EtaTracker, etaText, formatClock } from './eta';
import { MapMatcher } from './matching';
import { Router } from './router';
import { NavigationSession } from './session';
import { expectedSpeed, postedSpeed, wayAccess } from './profiles';
import { validateRouteSync } from './routesync';
import { encodePolyline } from './geo';

const T0 = Date.UTC(2026, 11, 14, 9, 0, 0);
const obs = (x: number, y: number, s: number, extra: Partial<{ accuracy: number; speed: number | null; heading: number | null }> = {}) => ({ ...at(x, y), accuracy: 8, at: T0 + s * 1000, speed: null, heading: null, ...extra });

describe('speed rules (profiles)', () => {
  it('posted limits are read only from explicit tags, direction-specific first', () => {
    expect(postedSpeed({ maxspeed: '60' }, 'forward')).toBe(60);
    expect(postedSpeed({ maxspeed: '60', 'maxspeed:backward': '40' }, 'backward')).toBe(40);
    expect(postedSpeed({ maxspeed: '30 mph' }, 'forward')).toBe(48);
    expect(postedSpeed({ maxspeed: 'walk' }, 'forward')).toBe(0);
    expect(postedSpeed({}, 'forward')).toBe(0);
  });
  it('expected speed never exceeds 90 % of a posted limit; missing limit → class assumption, labelled as such', () => {
    const v = expectedSpeed({ highway: 'primary', maxspeed: '40' }, 'car', 'forward');
    expect(v.kmh).toBe(36); expect(v.source).toBe('posted-capped');
    const d = expectedSpeed({ highway: 'primary' }, 'car', 'forward'); expect(d.source).toBe('class-default'); expect(d.posted).toBe(0);
    expect(expectedSpeed({ highway: 'residential', surface: 'dirt' }, 'car', 'forward').kmh).toBeLessThan(expectedSpeed({ highway: 'residential' }, 'car', 'forward').kmh);
    expect(expectedSpeed({ highway: 'trunk' }, 'moto', 'forward').kmh).toBeLessThanOrEqual(60);
  });
  it('access hierarchy and direction', () => {
    expect(wayAccess({ highway: 'residential', oneway: 'yes' }, 'car')).toMatchObject({ fwd: true, bwd: false });
    expect(wayAccess({ highway: 'residential', oneway: 'yes' }, 'foot')).toMatchObject({ fwd: true, bwd: true });
    expect(wayAccess({ highway: 'residential', oneway: 'yes', 'oneway:bicycle': 'no' }, 'bike')).toMatchObject({ fwd: true, bwd: true });
    expect(wayAccess({ highway: 'residential', oneway: '-1' }, 'car')).toMatchObject({ fwd: false, bwd: true });
    expect(wayAccess({ highway: 'service', access: 'no', foot: 'yes' }, 'car').fwd).toBe(false);
    expect(wayAccess({ highway: 'service', access: 'no', foot: 'yes' }, 'foot').fwd).toBe(true);
    expect(wayAccess({ highway: 'construction', construction: 'residential' }, 'car').fwd).toBe(false);
    expect(wayAccess({ highway: 'residential', construction: 'yes' }, 'car').fwd).toBe(false);
    expect(wayAccess({ highway: 'motorway' }, 'moto').fwd).toBe(false);
    expect(wayAccess({ highway: 'trunk', sidewalk: 'both' }, 'foot').fwd).toBe(true);
    expect(wayAccess({ highway: 'primary', junction: 'roundabout' }, 'car').bwd).toBe(false);
  });
});

describe('GPS intelligence', () => {
  it('rejects malformed, inaccurate, future and out-of-order observations', () => {
    const f = new GpsFilter(30);
    expect(f.push({ lat: 95, lng: 60, accuracy: 5, at: T0 }, T0).reason).toBe('invalid coordinates');
    expect(f.push({ lat: 0, lng: 0, accuracy: 5, at: T0 }, T0).reason).toBe('invalid coordinates');
    expect(f.push({ ...at(0, 0), accuracy: 900, at: T0 }, T0).accepted).toBe(false);
    expect(f.push({ ...at(0, 0), accuracy: 5, at: T0 + 120_000 }, T0).reason).toBe('timestamp in the future');
    expect(f.push(obs(0, 0, 10), T0 + 10_000).accepted).toBe(true);
    expect(f.push(obs(0, 0.1, 5), T0 + 10_000).reason).toMatch(/out-of-order/);
  });
  it('an impossible jump is rejected; three consistent fixes after it are accepted as a relocation', () => {
    const f = new GpsFilter(15);
    f.push(obs(0, 0, 0), T0); f.push(obs(0, 0.05, 5), T0 + 5000);
    expect(f.push(obs(20, 20, 6), T0 + 6000).reason).toBe('implausible jump');
    expect(f.push(obs(20, 20.02, 8), T0 + 8000).accepted).toBe(false);
    expect(f.push(obs(20, 20.04, 10), T0 + 10_000).accepted).toBe(true);
  });
  it('speed: device value preferred, otherwise derived from fixes; median filters a burst', () => {
    const f = new GpsFilter(30);
    f.push(obs(0, 0, 0, { speed: 8 }), T0); f.push(obs(0, 0.008, 1, { speed: 8.5 }), T0 + 1000); const s = f.push(obs(0, 0.016, 2, { speed: 40 }), T0 + 2000);
    expect(s.speedSource).toBe('device'); expect(s.speedMps).toBeLessThan(10); // median of 8, 8.5, 40
    // An impossible device value (216 km/h) is ignored; the speed is derived from the fixes instead.
    const x = f.push(obs(0, 0.024, 3, { speed: 60 }), T0 + 3000); expect(x.speedSource).toBe('derived');
    const d = new GpsFilter(30); d.push(obs(0, 0, 0), T0); const st = d.push(obs(0, 0.09, 10), T0 + 10_000);
    expect(st.speedSource).toBe('derived'); expect(st.speedMps).toBeGreaterThan(0.6); expect(st.speedMps).toBeLessThan(1.1);
  });
  it('GPS drift inside the accuracy circle is a stationary courier, not movement', () => {
    const f = new GpsFilter(30); let s;
    for (let i = 0; i <= 30; i += 3) s = f.push({ ...at(0.0001 * (i % 2), 0.00005 * (i % 3)), accuracy: 10, at: T0 + i * 1000, speed: null }, T0 + i * 1000);
    expect(s!.stationary).toBe(true); expect(s!.stationarySince).toBe(T0);
  });
  it('no new fix for 90 s → stale (never shown as moving)', () => {
    const f = new GpsFilter(30); f.push(obs(0, 0, 0), T0);
    expect(f.tick(T0 + 60_000).quality).toBe('good'); expect(f.tick(T0 + 95_000).quality).toBe('stale');
  });
});

describe('dynamic ETA', () => {
  const base = { now: T0, remainingBaseS: 600, remainingM: 4000, unknownSpeedShare: 0.2, observedMps: null, expectedMps: 6.67, moving: true, gpsQuality: 'good' as const, observationAt: T0 };
  it('without observations the ETA is the route estimate with an honest interval', () => {
    const e = new EtaTracker().update(base);
    expect(e.remainingS).toBe(600); expect(e.lowS).toBeLessThan(600); expect(e.highS).toBeGreaterThan(600); expect(e.stale).toBe(false);
  });
  it('a fast observed pace shortens the ETA by at most 10 % (no reward for speeding)', () => {
    const t = new EtaTracker(); let e = t.update(base);
    for (let i = 1; i <= 20; i++) e = t.update({ ...base, now: T0 + i * 5000, observationAt: T0 + i * 5000, observedMps: 20 });
    expect(e.paceFactor).toBeLessThanOrEqual(1.1); expect(600 / e.paceFactor).toBeGreaterThanOrEqual(545);
    const fresh = new EtaTracker(); for (let i = 0; i < 30; i++) fresh.update({ ...base, now: T0 + i, observationAt: T0 + i, observedMps: 50 }); expect(fresh.update({ ...base, now: T0 + 31, observationAt: T0 + 31, observedMps: 50 }).paceFactor).toBeLessThanOrEqual(1.1);
  });
  it('a single burst moves the pace only partly (smoothing)', () => {
    const t = new EtaTracker(); t.update(base); const e = t.update({ ...base, now: T0 + 5000, observationAt: T0 + 5000, observedMps: 3 });
    expect(e.paceFactor).toBeGreaterThan(0.85);
  });
  it('a stationary courier: arrival moves later as time passes (remaining unchanged, clock advances)', () => {
    const t = new EtaTracker(); const a = t.update(base);
    let e = a; for (let i = 1; i <= 6; i++) e = t.update({ ...base, now: T0 + i * 60_000, observationAt: T0 + i * 60_000, moving: false, observedMps: 0 });
    expect(e.arrivalAt).toBeGreaterThan(a.arrivalAt + 4 * 60_000);
  });
  it('hysteresis: small changes do not make the shown arrival jump', () => {
    const t = new EtaTracker(); const a = t.update(base);
    const b = t.update({ ...base, now: T0 + 5000, observationAt: T0 + 5000, remainingBaseS: 590 });
    expect(b.arrivalAt).toBe(a.arrivalAt);
  });
  it('unknown speeds, poor GPS or staleness widen the interval and lower confidence', () => {
    const good = new EtaTracker().update({ ...base, unknownSpeedShare: 0 });
    const poor = new EtaTracker().update({ ...base, unknownSpeedShare: 1, gpsQuality: 'poor' });
    expect(poor.highS - poor.lowS).toBeGreaterThan(good.highS - good.lowS); expect(poor.confidence).toBe('low');
    const stale = new EtaTracker().update({ ...base, now: T0 + 200_000 });
    expect(stale.stale).toBe(true); expect(stale.confidence).toBe('low');
  });
  it('texts: interval for low confidence, Tashkent clock, stale label, no traffic claim', () => {
    const e = new EtaTracker().update({ ...base, unknownSpeedShare: 1 });
    const tx = etaText(e, 'uz', T0 + 5000);
    expect(tx.headline).toMatch(/^Taxminan \d+–\d+ daqiqada$/); expect(tx.arrival).toMatch(/^Taxminiy kelish vaqti: \d\d:\d\d$/); expect(tx.note).toMatch(/Tirbandlik maʼlumotisiz/);
    expect(formatClock(Date.UTC(2026, 11, 14, 9, 35))).toBe('14:35');
    const st = etaText(new EtaTracker().update({ ...base, now: T0 + 300_000 }), 'ru', T0 + 300_000);
    expect(st.note).toMatch(/временно не обновляется/);
  });
});

// Parallel streets 40 m apart for map matching.
const PN: Record<number, [number, number]> = { 1: [0, 0], 2: [6, 0], 3: [0, 0.36], 4: [6, 0.36], 5: [0, -3], 6: [6, -3] };
const PW: FixWay[] = [[1, [1, 2], { highway: 'secondary', name: 'Katta', oneway: 'yes' }], [2, [4, 3], { highway: 'service', name: 'Yon yoʻl', oneway: 'yes' }], [3, [5, 1], { highway: 'residential' }], [4, [6, 2], { highway: 'residential' }], [5, [5, 6], { highway: 'residential' }], [6, [3, 5], { highway: 'residential' }], [7, [4, 6], { highway: 'residential' }]];

describe('map matching', () => {
  const g = fixture(PN, PW), router = new Router(g);
  it('parallel roads: heading decides between the main road and the service road', () => {
    const m = new MapMatcher(router, 'car');
    const east = m.match({ ...at(3, 0.18), accuracy: 15, at: T0, speed: 10, heading: 90 })!;
    expect(g.segWay[east.edge >> 1]).toBe(1);
    const m2 = new MapMatcher(router, 'car');
    const west = m2.match({ ...at(3, 0.18), accuracy: 15, at: T0, speed: 10, heading: 270 })!;
    expect(g.segWay[west.edge >> 1]).toBe(2);
  });
  it('poor accuracy far from roads → no match (raw position kept)', () => {
    expect(new MapMatcher(router, 'car').match({ ...at(3, -1.5), accuracy: 15, at: T0, speed: 5, heading: 90 })).toBeNull();
  });
  it('an ambiguous fix exactly between two roads gets low confidence', () => {
    const r = new MapMatcher(router, 'foot').match({ ...at(3, 0.18), accuracy: 30, at: T0, speed: 0, heading: null })!;
    expect(r.confidence).toBeLessThan(0.7);
  });
});

describe('navigation session: deviation, recalculation, arrival', () => {
  const N: Record<number, [number, number]> = { 1: [0, 0], 2: [3, 0], 3: [6, 0], 4: [0, 3], 5: [3, 3], 6: [6, 3] };
  // Shimol is a slow living street, so the planned route is unambiguous: east along Janub, then north on Sharq.
  const W: FixWay[] = [[1, [1, 2, 3], { highway: 'residential', name: 'Janub' }], [2, [4, 5, 6], { highway: 'living_street', name: 'Shimol' }], [3, [1, 4], { highway: 'living_street', name: 'Gʻarb' }], [4, [2, 5], { highway: 'living_street', name: 'Oʻrta' }], [5, [3, 6], { highway: 'residential', name: 'Sharq' }]];
  const g = fixture(N, W), router = new Router(g);
  it('one noisy fix does not trigger a recalculation; a sustained deviation does (new route version)', () => {
    const s = new NavigationSession(router, 'car', at(6, 3)); s.plan(at(0, 0));
    expect(s.currentVersion).toBe(1);
    expect(s.currentRoute!.edges.map(e => g.segWay[e >> 1])).toEqual([1, 1, 5]);
    let st = s.update(obs(0.5, 0, 0, { speed: 6 }), T0);
    st = s.update(obs(1.2, 0.6, 10, { speed: 6 }), T0 + 10_000); // a single fix 66 m north of the route
    expect(st.offRoute).toBe(true); expect(st.routeVersion).toBe(1);
    st = s.update(obs(1.6, 0, 20, { speed: 6 }), T0 + 20_000);
    expect(st.offRoute).toBe(false); expect(st.routeVersion).toBe(1);
    // Sustained: the courier turns north on Oʻrta (x = 3) instead of continuing east.
    const seen: number[] = [];
    for (let i = 0; i < 6; i++) { st = s.update(obs(3, 0.8 + i * 0.3, 40 + i * 5, { speed: 5 }), T0 + (40 + i * 5) * 1000); seen.push(st.routeVersion); }
    expect(seen[0]).toBe(1); // first off-route fix: no reaction yet
    expect(s.currentVersion).toBe(2); // then exactly one recalculation (cooldown prevents a storm)
    expect(s.currentRoute!.edges.map(e => g.segWay[e >> 1])).toEqual([4, 2]); // continues up Oʻrta, then Shimol east
    expect(st.status).toBe('navigating'); expect(st.offRoute).toBe(false);
  });
  it('remaining distance decreases with progress and arrival is only reported near the destination', () => {
    const s = new NavigationSession(router, 'car', at(6, 0)); s.plan(at(0, 0));
    const a = s.update(obs(0.5, 0, 0, { speed: 8 }), T0), b = s.update(obs(3, 0, 30, { speed: 8 }), T0 + 30_000);
    expect(b.remainingM).toBeLessThan(a.remainingM); expect(b.status).toBe('navigating');
    const c = s.update(obs(5.95, 0, 60, { speed: 2 }), T0 + 60_000); expect(c.status).toBe('arrived');
  });
  it('no route → status unavailable, nothing drawn', () => {
    const s = new NavigationSession(router, 'car', { lat: 42.5, lng: 62 });
    const st = s.update(obs(0.5, 0, 0), T0); expect(st.status).toBe('unavailable'); expect(st.route).toBeNull();
  });
});

describe('route sync contract validation', () => {
  const pts: [number, number][] = [[41.55, 60.63], [41.551, 60.631], [41.552, 60.633]];
  const ok = { v: 1, routeId: 'r1', version: 2, profile: 'car', leg: 'to_customer', mapVersion: '2026-12-13', graphVersion: 'g1', overlayVersion: '0', polyline: encodePolyline(pts), distanceM: 0, durationS: 60, etaAt: new Date(T0 + 60_000).toISOString(), etaLowS: 40, etaHighS: 100, confidence: 'medium', observedAt: new Date(T0).toISOString(), status: 'ROUTE_READY' };
  // distance from the geometry
  ok.distanceM = 339;
  const ctx = { now: T0, bounds: [59.85, 40.8, 61.95, 42.25], graphVersion: 'g1', previousVersion: 1, endPoint: { lat: 41.552, lng: 60.633 } };
  it('accepts a consistent route', () => { const r = validateRouteSync(ok, ctx); expect(r.ok).toBe(true); });
  it('rejects outdated versions, other graph versions, wrong distance, implausible speed, wrong end point, outside region', () => {
    expect((validateRouteSync({ ...ok, version: 1 }, ctx) as any).code).toBe('ROUTE_VERSION_OUTDATED');
    expect((validateRouteSync({ ...ok, graphVersion: 'g0' }, ctx) as any).code).toBe('GRAPH_VERSION_MISMATCH');
    expect((validateRouteSync({ ...ok, distanceM: 900 }, ctx) as any).code).toBe('INVALID_ROUTE');
    expect((validateRouteSync({ ...ok, durationS: 5, etaLowS: 1, etaHighS: 9 }, ctx) as any).message).toMatch(/implausible speed/);
    expect((validateRouteSync(ok, { ...ctx, endPoint: { lat: 41.6, lng: 60.7 } }) as any).code).toBe('ROUTE_DESTINATION_MISMATCH');
    expect((validateRouteSync({ ...ok, polyline: encodePolyline([[40.0, 60.0], [40.001, 60.001]]) }, ctx) as any).code).toBe('OUTSIDE_COVERAGE');
    expect((validateRouteSync({ ...ok, polyline: '!!!' }, ctx) as any).code).toBe('INVALID_ROUTE');
  });
});
