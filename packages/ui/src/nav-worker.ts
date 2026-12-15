/// <reference lib="webworker" />
// Fayz Navigation Engine V1 — on-device routing worker (docs/v2/FAYZ_NAVIGATION_ARCHITECTURE.md).
// The graph (gzip, FZG1) is handed over by the page (from the offline package or /maps/v1) and parsed here, so the
// UI thread never blocks. One navigation session at a time. No network access from this worker.
import { deserializeGraph, type Graph } from '../../shared/src/nav/graph';
import { Router, type RouteResult } from '../../shared/src/nav/router';
import { NavigationSession, type NavState } from '../../shared/src/nav/session';
import { closedSegments, type Overlay } from '../../shared/src/nav/overlay';
import { encodePolyline } from '../../shared/src/nav/geo';
import type { Profile } from '../../shared/src/nav/profiles';
import type { Lang } from '../../shared/src/nav/maneuvers';

export type WorkerIn =
  | { type: 'load'; id: number; sha256: string; gz: ArrayBuffer }
  | { type: 'start'; id: number; profile: Profile; destination: { lat: number; lng: number }; origin: { lat: number; lng: number; accuracy: number }; overlay: Overlay | null; lang: Lang; matching: boolean; dynamicEta: boolean; historicalFactor?: number }
  | { type: 'gps'; id: number; obs: { lat: number; lng: number; accuracy: number; at: number; speed: number | null; heading: number | null } }
  | { type: 'tick'; id: number }
  | { type: 'route'; id: number; profile: Profile; from: { lat: number; lng: number }; to: { lat: number; lng: number }; overlay: Overlay | null }
  | { type: 'stop'; id: number };
/** NavState without the heavy route object: geometry only when the route version changes. */
export type WorkerState = Omit<NavState, 'route'> & { geometry: [number, number][] | null; polyline: string | null; distanceM: number | null; durationS: number | null; unknownSpeedShare: number | null; finalWalkM: number | null };
export type WorkerOut = { id: number; ok: true; result: unknown } | { id: number; ok: false; error: string };

let graph: Graph | null = null, graphSha = '', router: Router | null = null, session: NavigationSession | null = null, sentVersion = -1;

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
function view(st: NavState): WorkerState {
  const { route, ...rest } = st;
  const fresh = !!route && st.routeVersion !== sentVersion;
  if (fresh) sentVersion = st.routeVersion;
  return { ...rest, geometry: fresh ? route!.geometry : null, polyline: fresh ? encodePolyline(route!.geometry) : null, distanceM: route?.distanceM ?? null, durationS: route?.durationS ?? null,
    unknownSpeedShare: route?.unknownSpeedShare ?? null, finalWalkM: route?.finalWalk?.distanceM ?? null };
}
const plain = (r: RouteResult) => ({ status: r.status, message: r.message, ms: r.ms, route: r.route ? { distanceM: r.route.distanceM, durationS: r.route.durationS, geometry: r.route.geometry, unknownSpeedShare: r.route.unknownSpeedShare, finalWalkM: r.route.finalWalk?.distanceM ?? null, from: r.route.from, to: r.route.to } : null });

self.onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const m = ev.data, reply = (result: unknown) => (self as unknown as Worker).postMessage({ id: m.id, ok: true, result } satisfies WorkerOut);
  try {
    if (m.type === 'load') {
      if (graph && graphSha === m.sha256) return reply({ cached: true, meta: graph.meta });
      const t0 = performance.now();
      const raw = await gunzip(m.gz);
      graph = deserializeGraph(raw); graphSha = m.sha256; router = new Router(graph); router.index(); session = null;
      return reply({ cached: false, meta: graph.meta, ms: Math.round(performance.now() - t0) });
    }
    if (!graph || !router) throw new Error('GRAPH_UNAVAILABLE');
    if (m.type === 'route') {
      const closed = closedSegments(graph, router.index(), m.overlay, m.profile, Date.now());
      return reply(plain(router.route(m.from, m.to, { profile: m.profile, closedSegments: closed, maxSnapM: 150, walkLastM: m.profile === 'foot' ? 0 : 400 })));
    }
    if (m.type === 'start') {
      const closed = closedSegments(graph, router.index(), m.overlay, m.profile, Date.now());
      session = new NavigationSession(router, m.profile, m.destination, { closedSegments: closed, lang: m.lang, matching: m.matching, dynamicEta: m.dynamicEta, historicalFactor: m.historicalFactor }); sentVersion = -1;
      const r = session.plan(m.origin, m.origin.accuracy);
      return reply({ status: r.status, message: r.message, state: session.currentRoute ? view(session.update({ ...m.origin, at: Date.now(), speed: null, heading: null }, Date.now())) : null });
    }
    if (!session) throw new Error('NO_SESSION');
    if (m.type === 'gps') return reply(view(session.update(m.obs, Date.now())));
    if (m.type === 'tick') { const st = session.tick(Date.now()); return reply(st ? view(st) : null); }
    if (m.type === 'stop') { session = null; return reply(true); }
  } catch (e) {
    (self as unknown as Worker).postMessage({ id: m.id, ok: false, error: String((e as Error)?.message || e) } satisfies WorkerOut);
  }
};
