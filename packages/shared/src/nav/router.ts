// Fayz Navigation Engine V1 — turn-aware routing on the directed edge graph.
// Search state = directed edge (+ the progress of any multi-edge forbidden sequence it is part of), so forbidden
// turns, mandatory turns (expanded to forbidden ones), via-way restrictions, U-turns, node barriers, transport access,
// direction and closures are checked on every transition. A* with an admissible time heuristic (distance / fastest
// expected speed of the profile). No result is ever invented: failure returns a status, never a straight line.
import { angleDiff, haversine, projectToSegment, segmentsIntersect, turnAngle, bearing, type LL } from './geo';
import { PROFILE_BIT, type Profile } from './profiles';
import { buildSegIndex, edgeAllowed, edgeFrom, edgeGeometry, edgeKmh, edgeTo, segmentsNear, type Graph, type SegIndex } from './graph';

export type RouteStatus = 'ROUTE_READY' | 'NO_ROUTE' | 'OUTSIDE_COVERAGE' | 'INVALID_DESTINATION' | 'RESTRICTED_ACCESS' | 'GRAPH_UNAVAILABLE' | 'GRAPH_VERSION_MISMATCH' | 'LOW_LOCATION_CONFIDENCE' | 'ROUTE_CALCULATION_FAILED';
export type Snap = { seg: number; t: number; lat: number; lng: number; distanceM: number; confidence: 'high' | 'medium' | 'low' };
export type Route = {
  edges: number[]; geometry: [number, number][]; distanceM: number; durationS: number; maneuverDelayS: number;
  edgeDistances: number[]; edgeTimes: number[]; from: Snap; to: Snap; unknownSpeedShare: number; postedShare: number; restrictedUse: boolean;
  finalWalk?: { distanceM: number; durationS: number; geometry: [number, number][] };
};
export type RouteResult = { status: RouteStatus; route?: Route; alternatives?: Route[]; message?: string; ms?: number; explored?: number };
/** walkLastM: when a vehicle cannot reach the destination (pedestrian zone, private yard), park at the nearest
 *  reachable road within this radius and add an explicit walking leg — only if a legal foot path exists. */
/** originHeading: GPS course in degrees (moving courier). Start directions more than 75° off it are not used,
 *  unless nothing else is possible (then the heading is ignored rather than failing). */
export type RouteOptions = { profile: Profile; closedSegments?: Set<number>; maxSnapM?: number; walkLastM?: number; originHeading?: number | null; originAccuracyM?: number; maxOriginAccuracyM?: number; alternatives?: number; penalties?: Map<number, number>; maxExplored?: number };

/** Turn costs in seconds (right-hand traffic: left turns cost more). */
export function turnCost(angle: number, p: Profile): number {
  const a = Math.abs(angle);
  if (p === 'foot') return a > 100 ? 2 : 0;
  if (a < 25) return 0;
  const left = angle < 0;
  if (a > 150) return p === 'bike' ? 10 : 25; // U-turn-like
  if (a > 100) return left ? 14 : 8;
  return left ? 9 : 4;
}
const MAX_KMH: Record<Profile, number> = { car: 85, moto: 55, bike: 16, foot: 4.6 };
/** Route cost = travel time + a small distance term (seconds per metre) for motor vehicles: between two routes of
 *  similar time the shorter one wins (less fuel, fewer surprises), as in common open-source engines. */
export const DISTANCE_COST_S_PER_M: Record<Profile, number> = { car: 0.03, moto: 0.03, bike: 0, foot: 0 };

class Heap { // binary min-heap of [priority, state]
  private p: number[] = []; private s: number[] = [];
  get size() { return this.p.length; }
  push(pr: number, st: number) { const p = this.p, s = this.s; let i = p.length; p.push(pr); s.push(st); while (i > 0) { const j = (i - 1) >> 1; if (p[j] <= pr) break; p[i] = p[j]; s[i] = s[j]; i = j; } p[i] = pr; s[i] = st; }
  pop(): [number, number] { const p = this.p, s = this.s, top: [number, number] = [p[0], s[0]], lp = p.pop()!, ls = s.pop()!; if (p.length) { let i = 0; const n = p.length; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && p[c + 1] < p[c]) c++; if (p[c] >= lp) break; p[i] = p[c]; s[i] = s[c]; i = c; } p[i] = lp; s[i] = ls; } return top; }
}

export class Router {
  readonly g: Graph; private ix: SegIndex | null = null;
  private pairs = new Map<number, number[]>(); private seqByFirst = new Map<number, number[]>();
  constructor(g: Graph) {
    this.g = g;
    for (let q = 0; q < g.seqStart.length - 1; q++) {
      const a = g.seqStart[q], b = g.seqStart[q + 1];
      if (b - a === 2) { const key = g.seqEdges[a]; (this.pairs.get(key) || this.pairs.set(key, []).get(key)!).push(q); }
      else (this.seqByFirst.get(g.seqEdges[a]) || this.seqByFirst.set(g.seqEdges[a], []).get(g.seqEdges[a])!).push(q);
    }
  }
  index() { return this.ix ??= buildSegIndex(this.g); }
  private forbiddenPair(e: number, f: number, bit: number) {
    for (const q of this.pairs.get(e) || []) if (this.g.seqEdges[this.g.seqStart[q] + 1] === f && (this.g.seqMask[q] >> bit & 1)) return true;
    return false;
  }
  inBounds(p: LL) { const b = this.g.meta.bounds; return p.lng >= b[0] && p.lng <= b[2] && p.lat >= b[1] && p.lat <= b[3]; }

  /** Nearest usable segment within maxM that is not behind a canal / wall / fence / river line. */
  /** `ties`: other usable segments as close as the best one (+3 m), e.g. every road meeting at a junction — the search
   *  starts / ends on whichever of them gives the best legal route instead of an arbitrary first one. */
  snap(p: LL, profile: Profile, maxM = 120): { snap: Snap | null; restricted: boolean; ties?: Snap[] } {
    const g = this.g, bit = PROFILE_BIT[profile] * 2;
    const cands: { s: number; t: number; lat: number; lng: number; d: number; ok: boolean }[] = [];
    for (const s of segmentsNear(this.index(), p, maxM)) {
      const a = g.segGeomStart[s], n = g.segGeomCount[s]; let best = { t: 0, lat: 0, lng: 0, dist: Infinity }, along = 0, bestAlong = 0, total = g.segLen[s];
      for (let i = 1; i < n; i++) {
        const aLat = g.geom[(a + i - 1) * 2] / 1e6, aLng = g.geom[(a + i - 1) * 2 + 1] / 1e6, bLat = g.geom[(a + i) * 2] / 1e6, bLng = g.geom[(a + i) * 2 + 1] / 1e6;
        const pr = projectToSegment(p.lat, p.lng, aLat, aLng, bLat, bLng), piece = haversine(aLat, aLng, bLat, bLng);
        if (pr.dist < best.dist) { best = pr; bestAlong = along + pr.t * piece; }
        along += piece;
      }
      if (best.dist <= maxM) cands.push({ s, t: total ? bestAlong / total : 0, lat: best.lat, lng: best.lng, d: best.dist, ok: (g.segAccess[s] >> bit & 3) !== 0 });
    }
    cands.sort((x, y) => x.d - y.d);
    let restricted = false, first: Snap | null = null; const ties: Snap[] = [];
    for (const c of cands) {
      if (first && (c.d > first.distanceM + 3 || ties.length >= 3)) break;
      if (!c.ok) { if (!first) restricted = true; continue; }
      if (this.crossesBarrier(p, c)) continue;
      const sn: Snap = { seg: c.s, t: c.t, lat: c.lat, lng: c.lng, distanceM: Math.round(c.d), confidence: c.d <= 25 ? 'high' : c.d <= 60 ? 'medium' : 'low' };
      if (!first) first = sn; else ties.push(sn);
    }
    if (first) return { snap: first, restricted: false, ties };
    return { snap: null, restricted };
  }
  private bix: Map<number, number[]> | null = null; // grid cell → barrier piece indices (point i of the flat list, piece i-1→i)
  private barrierIndex() {
    if (this.bix) return this.bix;
    const g = this.g, ix = this.index(), m = new Map<number, number[]>();
    for (let l = 0; l < g.barrierStart.length - 1; l++) for (let i = g.barrierStart[l] + 1; i < g.barrierStart[l + 1]; i++) {
      const aLat = g.barrierLines[(i - 1) * 2] / 1e6, aLng = g.barrierLines[(i - 1) * 2 + 1] / 1e6, bLat = g.barrierLines[i * 2] / 1e6, bLng = g.barrierLines[i * 2 + 1] / 1e6;
      const x0 = Math.floor((Math.min(aLng, bLng) - ix.minLng) / ix.cell), x1 = Math.floor((Math.max(aLng, bLng) - ix.minLng) / ix.cell);
      const y0 = Math.floor((Math.min(aLat, bLat) - ix.minLat) / ix.cell), y1 = Math.floor((Math.max(aLat, bLat) - ix.minLat) / ix.cell);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if (x < 0 || y < 0 || x >= ix.cols || y >= ix.rows) continue; const c = x + y * ix.cols; (m.get(c) || m.set(c, []).get(c)!).push(i); }
    }
    return (this.bix = m);
  }
  private crossesBarrier(p: LL, q: LL) {
    const g = this.g, ix = this.index(), m = this.barrierIndex(); if (!m.size) return false;
    const x0 = Math.floor((Math.min(p.lng, q.lng) - ix.minLng) / ix.cell), x1 = Math.floor((Math.max(p.lng, q.lng) - ix.minLng) / ix.cell);
    const y0 = Math.floor((Math.min(p.lat, q.lat) - ix.minLat) / ix.cell), y1 = Math.floor((Math.max(p.lat, q.lat) - ix.minLat) / ix.cell);
    const seen = new Set<number>();
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) for (const i of m.get(x + y * ix.cols) || []) {
      if (seen.has(i)) continue; seen.add(i);
      const a = { lat: g.barrierLines[(i - 1) * 2] / 1e6, lng: g.barrierLines[(i - 1) * 2 + 1] / 1e6 }, b = { lat: g.barrierLines[i * 2] / 1e6, lng: g.barrierLines[i * 2 + 1] / 1e6 };
      if (segmentsIntersect(p, q, a, b)) return true;
    }
    return false;
  }
  /** Travel bearing of directed edge e at the point nearest to p. */
  edgeBearingAt(e: number, p: LL): number {
    const pts = edgeGeometry(this.g, e); let best = Infinity, b = 0;
    for (let i = 1; i < pts.length; i++) { const pr = projectToSegment(p.lat, p.lng, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); if (pr.dist < best) { best = pr.dist; b = bearing(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); } }
    return b;
  }
  edgeCost(e: number, p: Profile) { return this.edgeTime(e, p) + this.g.segLen[e >> 1] * DISTANCE_COST_S_PER_M[p]; }
  edgeTime(e: number, p: Profile) {
    const kmh = edgeKmh(this.g, e, p) || 1;
    return this.g.segLen[e >> 1] / (kmh / 3.6) + (p === 'foot' ? 0 : this.g.segDelay[e >> 1]);
  }
  private turn(e: number, f: number, p: Profile) {
    const g1 = edgeGeometry(this.g, e), g2 = edgeGeometry(this.g, f);
    const a = g1.at(-2)!, b = g1.at(-1)!, c = g2[1];
    return turnCost(turnAngle(bearing(a[0], a[1], b[0], b[1]), bearing(b[0], b[1], c[0], c[1])), p);
  }

  route(from: LL, to: LL, o: RouteOptions): RouteResult {
    const t0 = Date.now();
    try {
      for (const q of [from, to]) if (!Number.isFinite(q?.lat) || !Number.isFinite(q?.lng) || Math.abs(q.lat) > 90 || Math.abs(q.lng) > 180) return { status: 'INVALID_DESTINATION', message: 'invalid coordinates' };
      if (o.originAccuracyM !== undefined && o.originAccuracyM > (o.maxOriginAccuracyM ?? 150)) return { status: 'LOW_LOCATION_CONFIDENCE', message: `origin accuracy ±${Math.round(o.originAccuracyM)} m` };
      if (!this.inBounds(from) || !this.inBounds(to)) return { status: 'OUTSIDE_COVERAGE' };
      const sf = this.snap(from, o.profile, o.maxSnapM);
      let st = this.snap(to, o.profile, o.maxSnapM), walk: Route | null = null;
      if (sf.snap && !st.snap && o.profile !== 'foot' && (o.walkLastM ?? 0) > (o.maxSnapM ?? 120)) {
        const park = this.snap(to, o.profile, o.walkLastM), dest = this.snap(to, 'foot', o.maxSnapM);
        if (park.snap && dest.snap) {
          const sp = park.snap, parkLL = { lat: sp.lat, lng: sp.lng }, fp = this.snap(parkLL, 'foot', 30).snap;
          walk = fp ? this.search(fp, dest.snap, { profile: 'foot', closedSegments: o.closedSegments }) : null;
          if (walk && walk.distanceM <= (o.walkLastM ?? 0) * 2) st = { snap: { ...sp, confidence: 'low' }, restricted: false };
          else walk = null;
        }
      }
      if (!sf.snap || !st.snap) return { status: (!sf.snap && sf.restricted) || (!st.snap && st.restricted) ? 'RESTRICTED_ACCESS' : 'INVALID_DESTINATION', message: !sf.snap ? 'origin not near a usable road' : 'destination not near a usable road' };
      const froms = [sf.snap, ...(sf.ties || [])], tos = walk ? [st.snap] : [st.snap, ...(st.ties || [])];
      const best = this.search(froms, tos, o, o.penalties);
      if (!best) return { status: 'NO_ROUTE', ms: Date.now() - t0 };
      if (walk) best.finalWalk = { distanceM: walk.distanceM, durationS: walk.durationS, geometry: walk.geometry };
      const alternatives: Route[] = [];
      if (o.alternatives) {
        const pen = new Map<number, number>(); for (const e of best.edges) pen.set(e >> 1, 1.5);
        for (let k = 0; k < o.alternatives; k++) {
          const alt = this.search(froms, tos, o, pen);
          if (!alt) break;
          const shared = alt.edges.filter(e => best.edges.includes(e)).reduce((s, e) => s + this.g.segLen[e >> 1], 0);
          if (alt.durationS <= best.durationS * 1.35 && shared / alt.distanceM < 0.7 && !alternatives.some(x => x.edges.join() === alt.edges.join())) alternatives.push(alt);
          for (const e of alt.edges) pen.set(e >> 1, (pen.get(e >> 1) || 1) * 1.5);
        }
      }
      return { status: 'ROUTE_READY', route: best, alternatives, ms: Date.now() - t0 };
    } catch (e) { return { status: 'ROUTE_CALCULATION_FAILED', message: String((e as Error)?.message || e), ms: Date.now() - t0 }; }
  }

  private search(fromIn: Snap | Snap[], toIn: Snap | Snap[], o: RouteOptions, penalties?: Map<number, number>): Route | null {
    const froms = Array.isArray(fromIn) ? fromIn : [fromIn], tos = Array.isArray(toIn) ? toIn : [toIn], to = tos[0];
    const g = this.g, p = o.profile, bit = PROFILE_BIT[p], maxMps = MAX_KMH[p] / 3.6, closed = o.closedSegments;
    const usable = (e: number) => edgeAllowed(g, e, p) && !closed?.has(e >> 1);
    const tLat = to.lat, tLng = to.lng;
    const dc = DISTANCE_COST_S_PER_M[p], h = (node: number) => Math.max(0, haversine(g.nodeLat[node], g.nodeLng[node], tLat, tLng) - 5) * (1 / maxMps + dc); // −5 m: tied target snaps lie within 3 m
    const factor = (e: number) => penalties?.get(e >> 1) || 1;
    // Same segment, reachable directly in an allowed direction.
    let direct: Route | null = null;
    for (const from of froms) for (const tt of tos) if (from.seg === tt.seg) {
      const s = from.seg, e = from.t <= tt.t ? s * 2 : s * 2 + 1;
      if (usable(e)) { const r = this.assemble([e], from, tt, p, true); if (!direct || r.durationS < direct.durationS) direct = r; }
    }
    // States: index into arrays; key = edge (+ sequence progress string when inside a multi-edge forbidden sequence).
    const key: string[] = [], edgeOf: number[] = [], cost: number[] = [], prev: number[] = [], prog: number[][] = [];
    const seen = new Map<string, number>();
    const heap = new Heap();
    const add = (e: number, c: number, pv: number, progress: number[]) => {
      const k = progress.length ? `${e}|${progress.join(',')}` : `${e}`;
      const ex = seen.get(k);
      if (ex !== undefined && cost[ex] <= c) return;
      const id = ex ?? key.length;
      if (ex === undefined) { key.push(k); edgeOf.push(e); cost.push(c); prev.push(pv); prog.push(progress); seen.set(k, id); }
      else { cost[id] = c; prev[id] = pv; prog[id] = progress; }
      heap.push(c + h(edgeTo(g, e)), id);
    };
    const startEdges: [number, number][] = [];
    for (const from of froms) for (const [e, frac] of [[from.seg * 2, 1 - from.t], [from.seg * 2 + 1, from.t]] as [number, number][]) if (usable(e)) startEdges.push([e, this.edgeCost(e, p) * frac * factor(e)]);
    if (o.originHeading != null && Number.isFinite(o.originHeading)) {
      const along = startEdges.filter(([e]) => { const f = froms.find(x => x.seg === e >> 1)!; return angleDiff(this.edgeBearingAt(e, f), o.originHeading!) <= 75; });
      if (along.length) { startEdges.length = 0; startEdges.push(...along); if (direct && !along.some(([e]) => e === direct!.edges[0])) direct = null; }
    }
    if (!startEdges.length) return direct;
    for (const [e, c] of startEdges) add(e, c, -1, []);
    const goal = new Map<number, number>(); // directed edge into target segment → partial time to target point
    for (const tt of tos) for (const [e, frac] of [[tt.seg * 2, tt.t], [tt.seg * 2 + 1, 1 - tt.t]] as [number, number][]) if (usable(e)) goal.set(e, this.edgeCost(e, p) * frac);
    let bestCost = direct ? direct.durationS + direct.distanceM * dc : Infinity, bestState = -1, bestGoalEdge = -1, explored = 0;
    const maxExplored = o.maxExplored ?? 600_000;
    while (heap.size) {
      const [pr, id] = heap.pop();
      if (pr >= bestCost) break;
      if (++explored > maxExplored) break;
      const e = edgeOf[id], c = cost[id], v = edgeTo(g, e);
      if (!(g.nodePass[v] >> bit & 1)) continue; // barrier at the node: cannot pass through
      const degree = g.outStart[v + 1] - g.outStart[v];
      for (let k = g.outStart[v]; k < g.outStart[v + 1]; k++) {
        const f = g.outEdge[k];
        if ((f >> 1) === (e >> 1) && degree > 1) continue; // no U-turn except at dead ends
        if (!usable(f) || this.forbiddenPair(e, f, bit)) continue;
        // Multi-edge forbidden sequences (via-way restrictions). Progress entry = q * 256 + pos, where pos is the index
        // of the edge that must come next for sequence q to continue (edges 0…pos-1 already matched, ending with e).
        const next: number[] = []; let forbidden = false;
        for (const entry of prog[id]) {
          const q = Math.floor(entry / 256), pos = entry % 256, a = g.seqStart[q], len = g.seqStart[q + 1] - a;
          if (g.seqEdges[a + pos] !== f) continue;
          if (pos === len - 1) forbidden = true; else next.push(q * 256 + pos + 1);
        }
        for (const q of this.seqByFirst.get(e) || []) if (g.seqEdges[g.seqStart[q] + 1] === f && (g.seqMask[q] >> bit & 1)) next.push(q * 256 + 2);
        if (forbidden) continue;
        const step = this.turn(e, f, p) + (p === 'foot' ? 0 : g.nodeDelay[v]);
        const gp = goal.get(f);
        if (gp !== undefined) {
          const total = c + step + gp * factor(f);
          if (total < bestCost) { bestCost = total; bestState = id; bestGoalEdge = f; }
        }
        add(f, c + step + this.edgeCost(f, p) * factor(f), id, next);
      }
    }
    if (bestState < 0) return direct;
    const edges = [bestGoalEdge]; for (let s = bestState; s >= 0; s = prev[s]) edges.push(edgeOf[s]);
    edges.reverse();
    const from = froms.find(x => x.seg === edges[0] >> 1)!, toSnap = tos.find(x => x.seg === bestGoalEdge >> 1)!;
    return this.assemble(edges, from, toSnap, p, false);
  }

  /** Geometry, distances and expected times of a found edge list (first/last edges partial). */
  assemble(edges: number[], from: Snap, to: Snap, p: Profile, sameSeg: boolean): Route {
    const g = this.g, geometry: [number, number][] = [], edgeDistances: number[] = [], edgeTimes: number[] = [];
    let distance = 0, time = 0, maneuverDelay = 0, unknown = 0, posted = 0, restrictedUse = false;
    edges.forEach((e, i) => {
      const pts = edgeGeometry(g, e), len = g.segLen[e >> 1];
      let a = 0, b = 1;
      const startT = e & 1 ? 1 - from.t : from.t, endT = e & 1 ? 1 - to.t : to.t;
      if (sameSeg) { a = startT; b = endT; } else { if (i === 0) a = startT; if (i === edges.length - 1) b = endT; }
      const piece = cut(pts, a, b, len);
      if (geometry.length) piece.shift();
      geometry.push(...piece);
      const d = len * Math.max(0, b - a), t = this.edgeTime(e, p) * Math.max(0, b - a);
      if (i > 0) { const dl = this.turn(edges[i - 1], e, p) + (p === 'foot' ? 0 : g.nodeDelay[edgeFrom(g, e)]); maneuverDelay += dl; time += dl; }
      edgeDistances.push(d); edgeTimes.push(t); distance += d; time += t;
      if (g.segPosted[(e >> 1) * 2 + (e & 1)]) posted += d; else unknown += d;
      if ((g.segDest[e >> 1] >> (PROFILE_BIT[p] * 2 + (e & 1))) & 1) restrictedUse = true;
    });
    return { edges, geometry, distanceM: Math.round(distance), durationS: Math.round(time), maneuverDelayS: Math.round(maneuverDelay), edgeDistances, edgeTimes, from, to, unknownSpeedShare: distance ? unknown / distance : 1, postedShare: distance ? posted / distance : 0, restrictedUse };
  }
}

/** Part of a polyline between fractions a and b of its length. */
function cut(pts: [number, number][], a: number, b: number, total: number): [number, number][] {
  if (a <= 0 && b >= 1) return pts.slice();
  const out: [number, number][] = []; let along = 0; const A = a * total, B = b * total;
  for (let i = 1; i < pts.length; i++) {
    const d = haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]), s = along, e = along + d;
    const at = (x: number) => { const f = d ? (x - s) / d : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f] as [number, number]; };
    if (e >= A && s <= B) { if (!out.length) out.push(at(Math.max(A, s))); out.push(at(Math.min(B, e))); }
    along = e;
  }
  return out.length ? out : [pts[0]];
}
