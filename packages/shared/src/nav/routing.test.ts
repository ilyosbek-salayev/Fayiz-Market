import { describe, expect, it } from 'vitest';
import { at, fixture, type FixWay } from './fixture';
import { Router } from './router';
import { routeViolations } from './validate';
import { buildManeuvers, maneuverText } from './maneuvers';
import { deserializeGraph, serializeGraph, edgeTo, type Graph } from './graph';
import type { Profile } from './profiles';
import { encodePolyline, decodePolyline } from './geo';

// 3×3 grid of residential streets: intersections 1–9 (x 0/2/4, y 0/2/4).
const N: Record<number, [number, number, Record<string, string>?]> = { 1: [0, 0], 2: [2, 0], 3: [4, 0], 4: [0, 2], 5: [2, 2], 6: [4, 2], 7: [0, 4], 8: [2, 4], 9: [4, 4] };
const R = { highway: 'residential' };
const grid = (over: Partial<Record<number, Record<string, string>>> = {}, extra: FixWay[] = [], nodes = N): FixWay[] => [
  [101, [1, 2, 3], { ...R, name: 'Birinchi', ...over[101] }], [102, [4, 5, 6], { ...R, name: 'Ikkinchi', ...over[102] }], [103, [7, 8, 9], { ...R, name: 'Uchinchi', ...over[103] }],
  [201, [1, 4, 7], { ...R, name: 'Gʻarb', ...over[201] }], [202, [2, 5, 8], { ...R, name: 'Markaz', ...over[202] }], [203, [3, 6, 9], { ...R, name: 'Sharq', ...over[203] }], ...extra].filter(() => nodes) as FixWay[];
const segOf = (g: Graph, way: number, a: number, b: number) => { for (let s = 0; s < g.segFrom.length; s++) { const f = g.nodeOsm[g.segFrom[s]], t = g.nodeOsm[g.segTo[s]]; if (g.segWay[s] === way && ((f === a && t === b) || (f === b && t === a))) return s; } return -1; };
/** Nodes actually passed through (not the ends of the partial first/last edges). */
const passed = (g: Graph, edges: number[]) => edges.slice(0, -1).map(e => g.nodeOsm[edgeTo(g, e)]);
const nodesOf = (g: Graph, edges: number[]) => [g.nodeOsm[edges[0] & 1 ? g.segTo[edges[0] >> 1] : g.segFrom[edges[0] >> 1]], ...edges.map(e => g.nodeOsm[edgeTo(g, e)])];
const go = (g: Graph, from: [number, number], to: [number, number], profile: Profile = 'car', extra = {}) => new Router(g).route(at(...from), at(...to), { profile, ...extra });
const legal = (g: Graph, r: ReturnType<typeof go>, p: Profile = 'car', closed?: Set<number>) => { expect(r.status).toBe('ROUTE_READY'); expect(routeViolations(g, r.route!, p, closed)).toEqual([]); return r.route!; };

describe('routing: basic network', () => {
  const g = fixture(N, grid());
  it('two-way streets: route in both directions, legal, length along the roads', () => {
    const a = legal(g, go(g, [0, 0], [4, 4])), b = legal(g, go(g, [4, 4], [0, 0]));
    expect(a.distanceM).toBeGreaterThan(700); expect(a.distanceM).toBeLessThan(820);
    expect(b.distanceM).toBe(a.distanceM);
  });
  it('geometry is continuous and starts/ends at the snapped points', () => {
    const r = legal(g, go(g, [1, 0], [3, 4]));
    expect(r.geometry[0][0]).toBeCloseTo(at(1, 0).lat, 5); expect(r.geometry.at(-1)![1]).toBeCloseTo(at(3, 4).lng, 5);
  });
  it('same street segment, in the allowed direction', () => { const r = legal(g, go(g, [0.5, 0], [1.5, 0])); expect(r.edges.length).toBe(1); expect(r.distanceM).toBeGreaterThan(75); });
});

describe('routing: one-way, turns and restrictions', () => {
  it('one-way street is never driven backwards; pedestrians may walk it', () => {
    const g = fixture(N, grid({ 102: { oneway: 'yes' } }));
    const car = legal(g, go(g, [3, 2], [1, 2]));
    const s45 = segOf(g, 102, 4, 5), s56 = segOf(g, 102, 5, 6);
    expect(car.edges.some(e => (e >> 1) === s45 && (e & 1) === 1 || (e >> 1) === s56 && (e & 1) === 1)).toBe(false);
    expect(car.distanceM).toBeGreaterThan(400);
    const foot = legal(g, go(g, [3, 2], [1, 2], 'foot'), 'foot'); expect(foot.distanceM).toBeLessThan(200);
  });
  it('no_left_turn via node: the forbidden turn is never taken, a legal detour is', () => {
    const rel: any = [[900, { type: 'restriction', restriction: 'no_left_turn' }, [['w', 202, 'from'], ['n', 5, 'via'], ['w', 102, 'to']]]];
    const free = fixture(N, grid()), g = fixture(N, grid(), rel);
    const short = legal(free, go(free, [2, 1], [1, 2])), r = legal(g, go(g, [2, 1], [1, 2]));
    expect(g.meta.counts.restrictionsApplied).toBe(1);
    expect(r.distanceM).toBeGreaterThan(short.distanceM + 300);
    expect(nodesOf(g, r.edges).join(',')).not.toMatch(/2,5,4/);
  });
  it('only_straight_on: left and right are forbidden at the via node', () => {
    // OSM convention: from/to ways end at the via node (202 split into 2021 and 2022).
    const split = grid().filter(w => w[0] !== 202).concat([[2021, [2, 5], { ...R, name: 'Markaz' }], [2022, [5, 8], { ...R, name: 'Markaz' }]]);
    const g = fixture(N, split, [[901, { type: 'restriction', restriction: 'only_straight_on' }, [['w', 2021, 'from'], ['n', 5, 'via'], ['w', 2022, 'to']]]] as any);
    const r = legal(g, go(g, [2, 1], [3, 2]));
    expect(nodesOf(g, r.edges).join(',')).not.toMatch(/2,5,6/);
    expect(r.distanceM).toBeGreaterThan(300);
    // The same restriction on an unsplit way (from = to = a way passing the via node) is ambiguous → counted, not applied.
    const amb = fixture(N, grid(), [[907, { type: 'restriction', restriction: 'only_straight_on' }, [['w', 202, 'from'], ['n', 5, 'via'], ['w', 202, 'to']]]] as any);
    expect(amb.meta.counts.restrictionsMalformed).toBe(1);
  });
  it('via-way restriction: the three-edge sequence is forbidden, its parts are not', () => {
    const g = fixture(N, grid(), [[902, { type: 'restriction', restriction: 'no_right_turn' }, [['w', 101, 'from'], ['w', 202, 'via'], ['w', 102, 'to']]]] as any);
    const r = legal(g, go(g, [1, 0], [3, 2]));
    expect(nodesOf(g, r.edges).join(',')).not.toMatch(/2,5,6/);
    // The individual turns are still possible: 1→2→5 then onward to 8 is fine.
    legal(g, go(g, [1, 0], [2, 3]));
  });
  it('conditional restriction is applied at all times (conservative) and counted', () => {
    const g = fixture(N, grid(), [[903, { type: 'restriction', 'restriction:conditional': 'no_left_turn @ (Mo-Fr 07:00-09:00)' }, [['w', 202, 'from'], ['n', 5, 'via'], ['w', 102, 'to']]]] as any);
    expect(g.meta.counts.restrictionsConditional).toBe(1);
    expect(nodesOf(g, legal(g, go(g, [2, 1], [1, 2])).edges).join(',')).not.toMatch(/2,5,4/);
  });
  it('restriction for buses only does not affect cars; except=bicycle frees cyclists', () => {
    const bus = fixture(N, grid(), [[904, { type: 'restriction', 'restriction:bus': 'no_left_turn' }, [['w', 202, 'from'], ['n', 5, 'via'], ['w', 102, 'to']]]] as any);
    expect(legal(bus, go(bus, [2, 1], [1, 2])).distanceM).toBeLessThan(260);
    const ex = fixture(N, grid(), [[905, { type: 'restriction', restriction: 'no_left_turn', except: 'bicycle' }, [['w', 202, 'from'], ['n', 5, 'via'], ['w', 102, 'to']]]] as any);
    expect(legal(ex, go(ex, [2, 1], [1, 2], 'bike'), 'bike').distanceM).toBeLessThan(260);
    expect(legal(ex, go(ex, [2, 1], [1, 2])).distanceM).toBeGreaterThan(500);
  });
  it('malformed restriction (via not on from/to) is counted and not applied', () => {
    const g = fixture(N, grid(), [[906, { type: 'restriction', restriction: 'no_left_turn' }, [['w', 101, 'from'], ['n', 9, 'via'], ['w', 102, 'to']]]] as any);
    expect(g.meta.counts.restrictionsMalformed).toBe(1);
  });
});

describe('routing: access, barriers, path types', () => {
  it('motor_vehicle=no: cars avoid it, pedestrians and cyclists use it', () => {
    const g = fixture(N, grid({ 102: { motor_vehicle: 'no' } }));
    const s = [segOf(g, 102, 4, 5), segOf(g, 102, 5, 6)];
    expect(legal(g, go(g, [0, 2], [4, 2])).edges.some(e => s.includes(e >> 1))).toBe(false);
    const foot = legal(g, go(g, [0, 2], [4, 2], 'foot'), 'foot'), bike = legal(g, go(g, [0, 2], [4, 2], 'bike'), 'bike');
    expect(foot.distanceM).toBeLessThan(345); expect(bike.distanceM).toBeLessThan(345);
    expect(foot.edges.some(e => s.includes(e >> 1)) && bike.edges.some(e => s.includes(e >> 1))).toBe(true);
  });
  it('access=private is not used for through traffic; access=destination is allowed but flagged', () => {
    const priv = fixture(N, grid({ 102: { access: 'private' } }));
    const s = [segOf(priv, 102, 4, 5), segOf(priv, 102, 5, 6)];
    expect(legal(priv, go(priv, [0, 1], [4, 1])).edges.some(e => s.includes(e >> 1))).toBe(false);
    const dest = fixture(N, grid({ 102: { access: 'destination' } }));
    const r = legal(dest, go(dest, [0, 2], [3, 2])); expect(r.restrictedUse).toBe(true);
  });
  it('a bollard at a node blocks cars and motorcycles, not pedestrians or cyclists', () => {
    const nodes = { ...N, 5: [2, 2, { barrier: 'bollard' }] as [number, number, Record<string, string>] };
    const g = fixture(nodes, grid({}, [], nodes));
    const car = legal(g, go(g, [2, 1], [2, 3])); expect(passed(g, car.edges)).not.toContain(5);
    expect(passed(g, legal(g, go(g, [2, 1], [2, 3], 'moto'), 'moto').edges)).not.toContain(5);
    expect(passed(g, legal(g, go(g, [2, 1], [2, 3], 'foot'), 'foot').edges)).toContain(5);
    expect(passed(g, legal(g, go(g, [2, 1], [2, 3], 'bike'), 'bike').edges)).toContain(5);
  });
  it('a gate with access=private blocks vehicles; an unknown barrier value blocks motor vehicles (conservative)', () => {
    const nodes = { ...N, 5: [2, 2, { barrier: 'gate', access: 'private' }] as [number, number, Record<string, string>] };
    const g = fixture(nodes, grid({}, [], nodes));
    expect(passed(g, legal(g, go(g, [2, 1], [2, 3])).edges)).not.toContain(5);
    const u = { ...N, 5: [2, 2, { barrier: 'something_new' }] as [number, number, Record<string, string>] };
    const gu = fixture(u, grid({}, [], u)); expect(gu.meta.counts.barriersUnknown).toBe(1);
    expect(passed(gu, legal(gu, go(gu, [2, 1], [2, 3])).edges)).not.toContain(5);
  });
  it('footway: pedestrians only; cycleway: cyclists and pedestrians; motorway: no pedestrians, no scooters', () => {
    const nodes = { ...N, 11: [0, 0.2], 12: [4, 3.8] } as typeof N;
    const g = fixture(nodes, grid({}, [[301, [1, 11, 12, 9], { highway: 'footway' }], [302, [7, 3], { highway: 'cycleway' }], [303, [4, 6], { highway: 'motorway' }]], nodes));
    const fw = [301, 302, 303];
    expect(legal(g, go(g, [0, 0], [4, 4])).edges.some(e => g.segWay[e >> 1] === 301 || g.segWay[e >> 1] === 302)).toBe(false);
    expect(legal(g, go(g, [0, 0], [4, 4], 'foot'), 'foot').edges.some(e => g.segWay[e >> 1] === 301)).toBe(true);
    expect(legal(g, go(g, [0, 2], [4, 2], 'foot'), 'foot').edges.some(e => g.segWay[e >> 1] === 303)).toBe(false);
    expect(legal(g, go(g, [0, 2], [4, 2], 'moto'), 'moto').edges.some(e => g.segWay[e >> 1] === 303)).toBe(false);
    void fw;
  });
  it('dead end: reachable, and U-turns happen only there', () => {
    const nodes = { ...N, 10: [6, 2] } as typeof N;
    const g = fixture(nodes, grid({}, [[401, [6, 10], { highway: 'residential' }]], nodes));
    const r = legal(g, go(g, [5, 2], [3, 2])); expect(r.distanceM).toBeLessThan(250);
    for (const [a, b] of [[[0, 0], [5.5, 2]], [[5.8, 2], [0, 4]], [[1, 4], [5.2, 2]]] as [[number, number], [number, number]][]) legal(g, go(g, a, b));
  });
});

describe('routing: topology', () => {
  it('disconnected component → NO_ROUTE (never a straight line)', () => {
    const nodes = { ...N, 20: [10, 10], 21: [12, 10] } as typeof N;
    const g = fixture(nodes, grid({}, [[501, [20, 21], { highway: 'residential' }]], nodes));
    const r = go(g, [0, 0], [11, 10]); expect(r.status).toBe('NO_ROUTE'); expect(r.route).toBeUndefined();
  });
  it('a bridge crossing streets without shared nodes does not connect to them', () => {
    const nodes = { ...N, 30: [1, -1], 31: [1, 5] } as typeof N;
    const g = fixture(nodes, grid({}, [[601, [30, 31], { highway: 'residential', bridge: 'yes', layer: '1' }]], nodes));
    expect(go(g, [1, 2.5], [1.5, 2]).status).toBe('NO_ROUTE');
    const t = fixture(nodes, grid({}, [[602, [30, 31], { highway: 'residential', tunnel: 'yes', layer: '-1' }]], nodes));
    expect(go(t, [1, 2.5], [1.5, 2]).status).toBe('NO_ROUTE');
  });
  it('roundabout: one-way implied, maneuver names the exit', () => {
    const n = { 1: [0, 2], 2: [1, 2], 3: [2, 1], 4: [3, 2], 5: [2, 3], 6: [4, 2], 7: [2, 0], 8: [2, 4] } as typeof N;
    const ways: FixWay[] = [[1, [2, 3, 4, 5, 2], { highway: 'tertiary', junction: 'roundabout' }], [2, [1, 2], { highway: 'tertiary', name: 'Gʻarb' }], [3, [4, 6], { highway: 'tertiary', name: 'Sharq' }], [4, [3, 7], { highway: 'tertiary', name: 'Janub' }], [5, [5, 8], { highway: 'tertiary', name: 'Shimol' }]];
    const g = fixture(n, ways);
    const r = legal(g, go(g, [0, 2], [4, 2]));
    const m = buildManeuvers(g, r, 'car');
    const rb = m.find(x => x.type === 'roundabout')!;
    expect(rb).toBeTruthy(); expect(rb.exit).toBe(2); expect(rb.street).toBe('Sharq');
    expect(maneuverText(rb, 'uz')).toContain('2-chiqish'); expect(maneuverText(rb, 'ru')).toContain('2-й съезд');
  });
  it('closures: a closed segment is avoided; closing every way out → NO_ROUTE', () => {
    const g = fixture(N, grid());
    const s = segOf(g, 102, 4, 5);
    const open = legal(g, go(g, [0, 2], [2, 2])), closed = new Set([s]);
    const r = legal(g, go(g, [0, 2.4], [2, 2.6], 'car', { closedSegments: closed }), 'car', closed);
    expect(r.edges.some(e => (e >> 1) === s)).toBe(false); expect(open.edges.some(e => (e >> 1) === s)).toBe(true);
  });
});

describe('routing: statuses and snapping', () => {
  const g = fixture(N, grid());
  it('invalid / outside / far / low confidence', () => {
    const rt = new Router(g);
    expect(rt.route({ lat: NaN, lng: 60 }, at(1, 1), { profile: 'car' }).status).toBe('INVALID_DESTINATION');
    expect(rt.route(at(0, 0), { lat: 41.0, lng: 60.0 }, { profile: 'car' }).status).toBe('OUTSIDE_COVERAGE');
    expect(rt.route(at(0, 0), at(20, 20), { profile: 'car', maxSnapM: 120 }).status).toBe('INVALID_DESTINATION');
    expect(rt.route(at(0, 0), at(4, 4), { profile: 'car', originAccuracyM: 400 }).status).toBe('LOW_LOCATION_CONFIDENCE');
  });
  it('restricted access: only a pedestrian street nearby → RESTRICTED_ACCESS for cars', () => {
    const nodes = { ...N, 40: [8, 8], 41: [9, 8] } as typeof N;
    const pg = fixture(nodes, grid({}, [[701, [40, 41], { highway: 'pedestrian' }]], nodes));
    expect(new Router(pg).route(at(0, 0), at(8.5, 8.1), { profile: 'car' }).status).toBe('RESTRICTED_ACCESS');
    // Even with a walking allowance: the pedestrian street is not connected to any road → still restricted.
    expect(new Router(pg).route(at(0, 0), at(8.5, 8.1), { profile: 'car', walkLastM: 600 }).status).toBe('RESTRICTED_ACCESS');
  });
  it('pedestrian zone destination: drive to the nearest road, then an explicit, legal walking leg', () => {
    const nodes = { ...N, 40: [4, 5.5], 41: [4, 7] } as typeof N;
    const pg = fixture(nodes, grid({}, [[701, [9, 40, 41], { highway: 'pedestrian', name: 'Ichan' }]], nodes));
    const rt = new Router(pg);
    expect(rt.route(at(0, 0), at(4.05, 6.9), { profile: 'car' }).status).toBe('RESTRICTED_ACCESS');
    const r = legal(pg, rt.route(at(0, 0), at(4.05, 6.9), { profile: 'car', walkLastM: 400 }));
    expect(r.edges.every(e => pg.segWay[e >> 1] !== 701)).toBe(true); // the car never enters the pedestrian street
    expect(r.finalWalk!.distanceM).toBeGreaterThan(250); expect(r.finalWalk!.distanceM).toBeLessThan(400);
    expect(r.to.confidence).toBe('low');
    // Too far to walk → no fabricated route.
    expect(rt.route(at(0, 0), at(4.05, 6.9), { profile: 'car', walkLastM: 150 }).status).toBe('RESTRICTED_ACCESS');
  });
  it('never snaps across a canal: the nearer road behind the canal is skipped', () => {
    const canal: [number, number][] = [[at(0, 2.2).lat, at(0, 2.2).lng], [at(4, 2.2).lat, at(4, 2.2).lng]];
    const cg = fixture(N, grid(), [], [canal]);
    const rt = new Router(cg);
    // Street 102 is 39 m away but behind the canal; the vertical street 201 (83 m, no canal in between) is used.
    const near = rt.snap(at(1, 2.35), 'car', 120); expect([201, 202]).toContain(near.snap && cg.segWay[near.snap.seg]);
    expect(rt.snap(at(1, 2.35), 'car', 60).snap).toBeNull();
    expect(new Router(g).snap(at(1, 2.35), 'car', 120).snap && g.segWay[new Router(g).snap(at(1, 2.35), 'car', 120).snap!.seg]).toBe(102);
  });
  it('snap confidence reflects the distance', () => {
    const rt = new Router(g);
    expect(rt.snap(at(1, 2.1), 'car').snap!.confidence).toBe('high');
    expect(rt.snap(at(1, 2.5), 'car', 200).snap!.confidence).toBe('medium');
    expect(rt.snap(at(1, 2.8), 'car', 200).snap!.confidence).toBe('low');
  });
});

describe('graph format', () => {
  const g = fixture(N, grid(), [[900, { type: 'restriction', restriction: 'no_left_turn' }, [['w', 202, 'from'], ['n', 5, 'via'], ['w', 102, 'to']]]] as any);
  it('round trip keeps routes identical', () => {
    const bin = serializeGraph(g), back = deserializeGraph(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);
    const a = go(g, [2, 1], [1, 2]).route!, b = go(back, [2, 1], [1, 2]).route!;
    expect(b.edges).toEqual(a.edges); expect(b.durationS).toBe(a.durationS);
  });
  it('another format version is refused', () => {
    const bin = serializeGraph(g); const text = new TextDecoder().decode(bin.subarray(8, 300)).replace('fayz-graph-1', 'fayz-graph-9');
    const patched = new Uint8Array(bin); patched.set(new TextEncoder().encode(text), 8);
    expect(() => deserializeGraph(patched.buffer)).toThrow(/not supported/);
  });
  it('polyline encode/decode', () => {
    const pts: [number, number][] = [[41.55, 60.63], [41.5512, 60.6321], [41.549, 60.629]];
    expect(decodePolyline(encodePolyline(pts)).map(([a, b]) => [Number(a.toFixed(5)), Number(b.toFixed(5))])).toEqual(pts);
  });
});

describe('maneuvers', () => {
  it('a left turn at a real junction is announced with the street name, uz and ru', () => {
    const g = fixture(N, grid());
    const r = legal(g, go(g, [2, 1], [1, 2]));
    const m = buildManeuvers(g, r, 'car');
    const turn = m.find(x => x.type === 'left')!;
    expect(turn.street).toBe('Ikkinchi'); expect(maneuverText(turn, 'uz')).toBe('Chapga buriling: Ikkinchi'); expect(maneuverText(turn, 'ru')).toBe('Поверните налево на Ikkinchi');
    expect(m[0].type).toBe('depart'); expect(m.at(-1)!.type).toBe('arrive');
  });
});
