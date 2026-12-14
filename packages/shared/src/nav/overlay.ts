// Fayz Navigation Engine V1 — road-intelligence overlay (closures approved by staff). docs/v2/ROAD_INTELLIGENCE.md.
// The overlay is small JSON (never inside the graph): a closure is a set of points placed on the blocked road; every
// segment within `radiusM` of a point is closed for the listed profiles while the closure is active.
import { haversine, projectToSegment } from './geo';
import type { Profile } from './profiles';
import { segmentGeometry, segmentsNear, type Graph, type SegIndex } from './graph';

export const OVERLAY_FORMAT = 'fayz-overlay-1';
export const CLOSURE_KINDS = ['closed', 'construction', 'flood', 'accident', 'event', 'other'] as const;
export type ClosureKind = typeof CLOSURE_KINDS[number];
export type Closure = { id: string; kind: ClosureKind; points: [number, number][]; radiusM: number; profiles: Profile[]; note: string;
  from: string | null; until: string | null; createdAt: string; source: 'admin' | 'report' };
export type Overlay = { format: typeof OVERLAY_FORMAT; version: number; updatedAt: string; closures: Closure[] };
export const emptyOverlay = (): Overlay => ({ format: OVERLAY_FORMAT, version: 0, updatedAt: new Date(0).toISOString(), closures: [] });
export const OVERLAY_LIMITS = { maxClosures: 200, maxPoints: 20, minRadiusM: 5, maxRadiusM: 60 };

/** A closure is active between `from` and `until` (both optional). Expired closures never block a route. */
export const closureActive = (c: Closure, now: number) => (!c.from || Date.parse(c.from) <= now) && (!c.until || Date.parse(c.until) > now);

/** Segment ids closed for `profile` at `now`. */
export function closedSegments(g: Graph, ix: SegIndex, overlay: Overlay | null, profile: Profile, now: number): Set<number> {
  const out = new Set<number>();
  if (!overlay) return out;
  for (const c of overlay.closures) {
    if (!c.profiles.includes(profile) || !closureActive(c, now)) continue;
    for (const [lat, lng] of c.points) for (const s of segmentsNear(ix, { lat, lng }, c.radiusM + 20)) {
      const geo = segmentGeometry(g, s);
      for (let i = 1; i < geo.length; i++) if (projectToSegment(lat, lng, geo[i - 1][0], geo[i - 1][1], geo[i][0], geo[i][1]).dist <= c.radiusM) { out.add(s); break; }
    }
  }
  return out;
}

/** Server-side validation of a closure (admin input). Returns a cleaned closure or an error message. */
export function validateClosure(x: Partial<Closure>, bounds: number[]): { ok: true; value: Omit<Closure, 'id' | 'createdAt' | 'source'> } | { ok: false; message: string } {
  const pts = Array.isArray(x.points) ? x.points : [];
  if (!pts.length || pts.length > OVERLAY_LIMITS.maxPoints) return { ok: false, message: 'points' };
  const [w, s, e, n] = bounds;
  for (const p of pts) if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || p[1] < w || p[1] > e || p[0] < s || p[0] > n) return { ok: false, message: 'point outside the region' };
  for (let i = 1; i < pts.length; i++) if (haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) > 3000) return { ok: false, message: 'points too far apart' };
  const radiusM = x.radiusM ?? 15;
  if (!Number.isFinite(radiusM) || radiusM < OVERLAY_LIMITS.minRadiusM || radiusM > OVERLAY_LIMITS.maxRadiusM) return { ok: false, message: 'radius' };
  const kind = (x.kind ?? 'closed') as ClosureKind; if (!CLOSURE_KINDS.includes(kind)) return { ok: false, message: 'kind' };
  const profiles = (x.profiles?.length ? x.profiles : ['car', 'moto', 'bike', 'foot']) as Profile[];
  if (!profiles.every(p => ['car', 'moto', 'bike', 'foot'].includes(p))) return { ok: false, message: 'profiles' };
  const time = (v: unknown) => v == null || v === '' ? null : typeof v === 'string' && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : undefined;
  const from = time(x.from), until = time(x.until);
  if (from === undefined || until === undefined) return { ok: false, message: 'time' };
  if (from && until && Date.parse(until) <= Date.parse(from)) return { ok: false, message: 'until before from' };
  return { ok: true, value: { kind, points: pts.map(([a, b]) => [Math.round(a * 1e6) / 1e6, Math.round(b * 1e6) / 1e6]), radiusM: Math.round(radiusM), profiles: [...new Set(profiles)], note: String(x.note ?? '').slice(0, 200), from, until } };
}
