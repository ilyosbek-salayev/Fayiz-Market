// Fayz Navigation Engine V1 — online map matching. A fix is matched to a road only when distance (vs. its accuracy),
// heading, connectivity from the previous match and the active route agree; otherwise the raw position is kept and
// marked unmatched. A match is a best estimate, never a verified physical position.
import { bearing, angleDiff, haversine, projectToSegment } from './geo';
import { edgeAllowed, edgeFrom, edgeTo, segmentsNear, type Graph } from './graph';
import type { Router } from './router';
import type { Profile } from './profiles';
import type { Observation } from './gps';

export type Match = { lat: number; lng: number; edge: number; along: number; distanceM: number; confidence: number; onRoute: boolean };

export class MapMatcher {
  private prev: Match | null = null;
  private routeEdges = new Set<number>();
  private router: Router; private profile: Profile;
  constructor(router: Router, profile: Profile) { this.router = router; this.profile = profile; }
  setRoute(edges: number[]) { this.routeEdges = new Set(edges); }
  reset() { this.prev = null; }

  match(o: Observation): Match | null {
    const g = this.router.g, radius = Math.max(15, Math.min(70, o.accuracy * 2)), sigma = Math.max(5, o.accuracy);
    const scored: (Match & { score: number })[] = [];
    for (const s of segmentsNear(this.router.index(), o, radius)) {
      for (const e of [s * 2, s * 2 + 1]) {
        if (!edgeAllowed(g, e, this.profile)) continue;
        const pts = edgeGeom(g, e); let best = { dist: Infinity, lat: 0, lng: 0, along: 0, hdg: 0 }, along = 0;
        for (let i = 1; i < pts.length; i++) {
          const pr = projectToSegment(o.lat, o.lng, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]), piece = haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
          if (pr.dist < best.dist) best = { dist: pr.dist, lat: pr.lat, lng: pr.lng, along: along + pr.t * piece, hdg: bearing(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) };
          along += piece;
        }
        if (best.dist > radius) continue;
        let score = -(best.dist * best.dist) / (2 * sigma * sigma);
        // Heading only counts when moving (heading of a parked phone is noise).
        if (typeof o.heading === 'number' && Number.isFinite(o.heading) && (o.speed ?? 0) > 2) score -= (angleDiff(o.heading, best.hdg) / 45) ** 2;
        if (this.prev) {
          const same = (e >> 1) === (this.prev.edge >> 1), connected = same || edgeTo(g, this.prev.edge) === edgeFrom(g, e) || edgeFrom(g, this.prev.edge) === edgeFrom(g, e) || edgeTo(g, this.prev.edge) === edgeTo(g, e);
          if (!connected) score -= 1.5; // possible but less likely (a missed intermediate segment or a parallel road)
          if (same && (e & 1) !== (this.prev.edge & 1) && (o.speed ?? 0) > 2) score -= 2; // reversing at speed is unlikely
        }
        if (this.routeEdges.has(e)) score += 0.7;
        scored.push({ lat: best.lat, lng: best.lng, edge: e, along: best.along, distanceM: Math.round(best.dist), confidence: 0, onRoute: this.routeEdges.has(e), score });
      }
    }
    if (!scored.length) { this.prev = null; return null; }
    scored.sort((a, b) => b.score - a.score);
    const top = scored[0], second = scored.find(x => (x.edge >> 1) !== (top.edge >> 1));
    // Confidence: how much better than the best competing road, and how close relative to the accuracy.
    const margin = second ? Math.min(1, (top.score - second.score) / 2) : 1;
    const closeness = Math.exp(-(top.distanceM * top.distanceM) / (2 * sigma * sigma));
    top.confidence = Math.round(Math.max(0, Math.min(1, 0.5 * margin + 0.5 * closeness)) * 100) / 100;
    if (top.confidence < 0.35) { this.prev = null; return { ...top, confidence: top.confidence }; }
    this.prev = top;
    return top;
  }
}
function edgeGeom(g: Graph, e: number): [number, number][] {
  const s = e >> 1, a = g.segGeomStart[s], n = g.segGeomCount[s], pts: [number, number][] = [];
  for (let i = 0; i < n; i++) pts.push([g.geom[(a + i) * 2] / 1e6, g.geom[(a + i) * 2 + 1] / 1e6]);
  return e & 1 ? pts.reverse() : pts;
}
