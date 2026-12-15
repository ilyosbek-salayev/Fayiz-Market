// Fayz Navigation Engine V1 — one navigation session: route, progress, deviation + recalculation, maneuvers, ETA.
// Opening navigation never changes an order; arriving near the destination is only shown, never confirmed.
import { haversine, projectToSegment, type LL } from './geo';
import { GpsFilter, type GpsState, type Observation } from './gps';
import { MapMatcher, type Match } from './matching';
import { buildManeuvers, type Lang, type Maneuver } from './maneuvers';
import { EtaTracker, type Eta } from './eta';
import type { Profile } from './profiles';
import type { Route, RouteResult, RouteStatus, Router } from './router';

export const NAV_RULES = { offRouteM: 35, offRouteCount: 3, offRouteMinMs: 8000, recalcCooldownMs: 20_000, arriveM: 25 };
export type NavStatus = 'navigating' | 'recalculating' | 'arrived' | 'unavailable' | 'gps_poor' | 'gps_stale' | 'waiting_gps';
export type NavState = {
  status: NavStatus; routeStatus: RouteStatus; route: Route | null; routeVersion: number; maneuvers: Maneuver[];
  next: Maneuver | null; distanceToNextM: number | null; progressM: number; remainingM: number; eta: Eta | null;
  gps: GpsState; match: Match | null; offRoute: boolean; recalculated: boolean; message?: string;
};

export class NavigationSession {
  private gps: GpsFilter; private matcher: MapMatcher; private eta = new EtaTracker();
  private route: Route | null = null; private maneuvers: Maneuver[] = []; private version = 0; private routeStatus: RouteStatus = 'GRAPH_UNAVAILABLE';
  private cumDist: number[] = []; private edgeCumDist: number[] = []; private edgeCumTime: number[] = []; private lastIdx = 0;
  private offSince: number | null = null; private offCount = 0; private lastRecalc = 0; private progressM = 0;
  private router: Router; private profile: Profile; private dest: LL; private closed?: Set<number>; private lang: Lang;
  /** Couriers on a vehicle may finish on foot (pedestrian zone, walled yard) — at most this far. */
  walkLastM = 400;
  /** matching: snap GPS to roads (navigation_matching flag); dynamicEta: adjust ETA by observed pace (navigation_eta). */
  private matching: boolean; private dynamicEta: boolean; private historicalFactor: number | undefined;
  private last: { state: NavState; eta: Parameters<EtaTracker['update']>[0] } | null = null;
  constructor(router: Router, profile: Profile, destination: LL, opts: { closedSegments?: Set<number>; lang?: Lang; matching?: boolean; dynamicEta?: boolean; historicalFactor?: number } = {}) {
    this.router = router; this.profile = profile; this.dest = destination; this.closed = opts.closedSegments; this.lang = opts.lang || 'uz';
    this.matching = opts.matching ?? true; this.dynamicEta = opts.dynamicEta ?? true; this.historicalFactor = opts.historicalFactor;
    this.gps = new GpsFilter(profile === 'car' ? 35 : profile === 'moto' ? 25 : profile === 'bike' ? 12 : 4);
    this.matcher = new MapMatcher(router, profile);
  }
  get currentRoute() { return this.route; }
  get currentVersion() { return this.version; }

  /** First route (or a recalculation) from `from`. Returns the router's status; nothing is drawn on failure. */
  plan(from: LL, accuracyM?: number): RouteResult {
    const r = this.router.route(from, this.dest, { profile: this.profile, closedSegments: this.closed, originAccuracyM: accuracyM, alternatives: 0, walkLastM: this.walkLastM });
    this.routeStatus = r.status;
    if (r.status === 'ROUTE_READY' && r.route) this.setRoute(r.route);
    return r;
  }
  private setRoute(route: Route) {
    this.route = route; this.version++; this.lastIdx = 0; this.progressM = 0; this.offSince = null; this.offCount = 0;
    this.maneuvers = buildManeuvers(this.router.g, route, this.profile, this.lang);
    this.matcher.setRoute(route.edges);
    this.cumDist = [0]; for (let i = 1; i < route.geometry.length; i++) this.cumDist.push(this.cumDist[i - 1] + haversine(route.geometry[i - 1][0], route.geometry[i - 1][1], route.geometry[i][0], route.geometry[i][1]));
    const scale = this.cumDist.at(-1)! / Math.max(1, route.distanceM);
    this.edgeCumDist = [0]; this.edgeCumTime = [0];
    route.edges.forEach((_, i) => { this.edgeCumDist.push(this.edgeCumDist[i] + route.edgeDistances[i] * scale); this.edgeCumTime.push(this.edgeCumTime[i] + route.edgeTimes[i]); });
    const extra = route.durationS - this.edgeCumTime.at(-1)!; // maneuver delays, spread evenly
    if (extra > 0) this.edgeCumTime = this.edgeCumTime.map((t, i) => t + extra * (i / route.edges.length));
  }
  private timeAt(d: number) { // expected seconds from route start to distance d
    const D = this.edgeCumDist, T = this.edgeCumTime; let i = 1; while (i < D.length - 1 && D[i] < d) i++;
    const f = D[i] > D[i - 1] ? (d - D[i - 1]) / (D[i] - D[i - 1]) : 0; return T[i - 1] + (T[i] - T[i - 1]) * Math.max(0, Math.min(1, f));
  }
  private project(p: LL) { // nearest point of the route polyline, searching forward from the last progress
    const g = this.route!.geometry; let best = { d: Infinity, along: this.progressM, idx: this.lastIdx };
    const from = Math.max(1, this.lastIdx - 5), to = Math.min(g.length - 1, this.lastIdx + 400);
    for (let i = from; i <= to; i++) {
      const pr = projectToSegment(p.lat, p.lng, g[i - 1][0], g[i - 1][1], g[i][0], g[i][1]);
      if (pr.dist < best.d) best = { d: pr.dist, along: this.cumDist[i - 1] + pr.t * (this.cumDist[i] - this.cumDist[i - 1]), idx: i - 1 };
    }
    return best;
  }

  update(o: Observation, now = Date.now()): NavState {
    const gps = this.gps.push(o, now);
    const base = { route: this.route, routeVersion: this.version, maneuvers: this.maneuvers, routeStatus: this.routeStatus, gps, recalculated: false };
    if (!gps.accepted && !gps.last) return { ...base, status: 'waiting_gps', next: null, distanceToNextM: null, progressM: 0, remainingM: this.route?.distanceM ?? 0, eta: null, match: null, offRoute: false, message: gps.reason };
    const pos = gps.last!;
    if (!this.route) {
      if (now - this.lastRecalc < NAV_RULES.recalcCooldownMs && this.lastRecalc) return { ...base, status: 'unavailable', next: null, distanceToNextM: null, progressM: 0, remainingM: 0, eta: null, match: null, offRoute: false };
      this.lastRecalc = now; const r = this.plan(pos, pos.accuracy);
      if (r.status !== 'ROUTE_READY') return { ...base, routeStatus: r.status, status: 'unavailable', next: null, distanceToNextM: null, progressM: 0, remainingM: 0, eta: null, match: null, offRoute: false, message: r.message };
    }
    const match = this.matching && gps.accepted && gps.quality !== 'poor' ? this.matcher.match(pos) : null;
    const usePoint = match && match.confidence >= 0.5 ? match : pos;
    const proj = this.project(usePoint);
    const offTolerance = Math.max(NAV_RULES.offRouteM, pos.accuracy * 1.5);
    const off = gps.accepted && gps.quality === 'good' && proj.d > offTolerance && !(match?.onRoute);
    let recalculated = false;
    if (off) { this.offCount++; this.offSince ??= now; } else { this.offCount = 0; this.offSince = null; }
    if (off && this.offCount >= NAV_RULES.offRouteCount && now - (this.offSince ?? now) >= NAV_RULES.offRouteMinMs && now - this.lastRecalc >= NAV_RULES.recalcCooldownMs) {
      this.lastRecalc = now;
      const heading = gps.last?.heading != null && (gps.speedMps ?? 0) > 2 ? gps.last.heading : null; // course only while moving
      const r = this.router.route(usePoint, this.dest, { profile: this.profile, closedSegments: this.closed, originHeading: heading, walkLastM: this.walkLastM });
      if (r.status === 'ROUTE_READY' && r.route) { this.setRoute(r.route); recalculated = true; this.routeStatus = r.status; }
      else return { ...base, routeStatus: r.status, status: 'unavailable', next: null, distanceToNextM: null, progressM: this.progressM, remainingM: 0, eta: null, match, offRoute: true, message: r.message };
    } else if (!off && proj.along >= this.progressM - 15) { this.progressM = Math.max(this.progressM, proj.along); this.lastIdx = proj.idx; }
    const route = this.route!, total = this.cumDist.at(-1)!, remainingM = Math.max(0, total - this.progressM);
    const remainingBaseS = Math.max(0, this.edgeCumTime.at(-1)! - this.timeAt(this.progressM));
    const expectedMps = remainingBaseS > 0 ? remainingM / remainingBaseS : 1;
    const etaInput = { now, remainingBaseS, remainingM, unknownSpeedShare: route.unknownSpeedShare, observedMps: this.dynamicEta ? gps.speedMps : null, expectedMps, moving: !gps.stationary && (gps.speedMps ?? 0) > 1, gpsQuality: gps.quality, observationAt: pos.at, historicalFactor: this.historicalFactor };
    const eta = this.eta.update(etaInput);
    const nextIdx = this.maneuvers.findIndex(m => m.atDistanceM > this.progressM + 5);
    const next = nextIdx >= 0 ? this.maneuvers[nextIdx] : null;
    const arrived = remainingM <= NAV_RULES.arriveM && haversine(pos.lat, pos.lng, route.to.lat, route.to.lng) <= Math.max(NAV_RULES.arriveM, pos.accuracy);
    const status: NavStatus = arrived ? 'arrived' : gps.quality === 'stale' ? 'gps_stale' : gps.quality === 'poor' ? 'gps_poor' : recalculated ? 'recalculating' : 'navigating';
    const state: NavState = { ...base, route, routeVersion: this.version, maneuvers: this.maneuvers, routeStatus: this.routeStatus, status, next, distanceToNextM: next ? Math.max(0, Math.round(next.atDistanceM - this.progressM)) : null, progressM: Math.round(this.progressM), remainingM: Math.round(remainingM), eta, match, offRoute: off, recalculated };
    this.last = { state, eta: etaInput };
    return state;
  }
  /** No new fix: the same position, but GPS age and the ETA advance with the clock (stale after 90 s, never "live"). */
  tick(now = Date.now()): NavState | null {
    const gps = this.gps.tick(now);
    if (!this.last) return null;
    const eta = this.last.state.eta ? this.eta.update({ ...this.last.eta, now, moving: false, observedMps: null, gpsQuality: gps.quality }) : null;
    const status: NavStatus = this.last.state.status === 'arrived' ? 'arrived' : gps.quality === 'stale' ? 'gps_stale' : this.last.state.status === 'recalculating' ? 'navigating' : this.last.state.status;
    return { ...this.last.state, gps, eta, status, recalculated: false };
  }
}
