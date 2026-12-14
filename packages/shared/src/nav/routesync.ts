// Fayz Navigation Engine V1 — versioned route contract shared by courier (writer), customer and admin (readers).
// docs/v2/ROUTE_SYNC_CONTRACT.md. The server validates everything a client sends; it is never trusted as is.
import { decodePolyline, haversine } from './geo';

export const ROUTE_SYNC_VERSION = 1;
export const ROUTE_LIMITS = { maxPolylineChars: 24_000, maxPoints: 3000, maxDistanceM: 200_000, maxDurationS: 6 * 3600, maxEtaAheadMs: 8 * 3600_000, lengthTolerance: 0.12, endToleranceM: 400 };
export type RouteSyncStatus = 'ROUTE_READY' | 'RECALCULATING' | 'UNAVAILABLE' | 'ARRIVED';
export type RouteSync = {
  v: number; routeId: string; version: number; profile: 'car' | 'moto' | 'bike' | 'foot'; leg: 'to_store' | 'to_customer';
  mapVersion: string; graphVersion: string; overlayVersion: string;
  polyline: string; distanceM: number; durationS: number; etaAt: string; etaLowS: number; etaHighS: number; confidence: 'high' | 'medium' | 'low';
  createdAt: string; observedAt: string | null; status: RouteSyncStatus;
};

/** Validates a client route against the region and the order/store point. Returns the cleaned record or an error. */
export function validateRouteSync(x: unknown, ctx: { now: number; bounds: number[]; graphVersion: string; previousVersion: number; endPoint: { lat: number; lng: number } | null }):
  { ok: true; value: RouteSync; points: [number, number][] } | { ok: false; code: string; message: string } {
  const bad = (code: string, message: string) => ({ ok: false as const, code, message });
  if (!x || typeof x !== 'object') return bad('INVALID_ROUTE', 'route body missing');
  const r = x as Record<string, unknown>;
  const str = (k: string, max: number) => typeof r[k] === 'string' && (r[k] as string).length > 0 && (r[k] as string).length <= max;
  const int = (k: string, lo: number, hi: number) => Number.isInteger(r[k]) && (r[k] as number) >= lo && (r[k] as number) <= hi;
  if (r.v !== ROUTE_SYNC_VERSION) return bad('ROUTE_CONTRACT_VERSION', 'unsupported route contract version');
  if (!str('routeId', 64) || !/^[A-Za-z0-9_-]+$/.test(r.routeId as string)) return bad('INVALID_ROUTE', 'routeId');
  if (!int('version', 1, 100_000)) return bad('INVALID_ROUTE', 'version');
  if ((r.version as number) <= ctx.previousVersion) return bad('ROUTE_VERSION_OUTDATED', `route version ${r.version} is not newer than ${ctx.previousVersion}`);
  if (!['car', 'moto', 'bike', 'foot'].includes(r.profile as string) || !['to_store', 'to_customer'].includes(r.leg as string)) return bad('INVALID_ROUTE', 'profile/leg');
  if (!['ROUTE_READY', 'RECALCULATING', 'UNAVAILABLE', 'ARRIVED'].includes(r.status as string)) return bad('INVALID_ROUTE', 'status');
  for (const k of ['mapVersion', 'graphVersion', 'overlayVersion']) if (!str(k, 40)) return bad('INVALID_ROUTE', k);
  if (r.graphVersion !== ctx.graphVersion) return bad('GRAPH_VERSION_MISMATCH', 'route was calculated on another graph version');
  if (r.status !== 'ROUTE_READY') {
    // Status-only updates carry no geometry.
    return { ok: true, value: { ...(r as unknown as RouteSync), polyline: '', distanceM: 0, durationS: 0, etaLowS: 0, etaHighS: 0 }, points: [] };
  }
  if (!str('polyline', ROUTE_LIMITS.maxPolylineChars)) return bad('INVALID_ROUTE', 'polyline');
  let points: [number, number][];
  try { points = decodePolyline(r.polyline as string); } catch { return bad('INVALID_ROUTE', 'polyline does not decode'); }
  if (points.length < 2 || points.length > ROUTE_LIMITS.maxPoints) return bad('INVALID_ROUTE', 'point count');
  const [w, s, e, n] = ctx.bounds;
  if (!points.every(([lat, lng]) => lng >= w - 0.01 && lng <= e + 0.01 && lat >= s - 0.01 && lat <= n + 0.01)) return bad('OUTSIDE_COVERAGE', 'route leaves the map region');
  let len = 0; for (let i = 1; i < points.length; i++) len += haversine(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  if (!int('distanceM', 1, ROUTE_LIMITS.maxDistanceM) || Math.abs(len - (r.distanceM as number)) > Math.max(30, len * ROUTE_LIMITS.lengthTolerance)) return bad('INVALID_ROUTE', 'distance does not match the geometry');
  if (!int('durationS', 1, ROUTE_LIMITS.maxDurationS) || !int('etaLowS', 0, ROUTE_LIMITS.maxDurationS) || !int('etaHighS', 0, ROUTE_LIMITS.maxDurationS * 2) || (r.etaLowS as number) > (r.durationS as number) || (r.etaHighS as number) < (r.durationS as number)) return bad('INVALID_ROUTE', 'duration / interval');
  // Plausibility: average speed of the plan must be lawful-looking for the profile (no 300 km/h "routes").
  const maxKmh = { car: 90, moto: 60, bike: 20, foot: 6 }[r.profile as string]!;
  if ((r.distanceM as number) / (r.durationS as number) * 3.6 > maxKmh) return bad('INVALID_ROUTE', 'implausible speed');
  const eta = Date.parse(r.etaAt as string);
  if (!Number.isFinite(eta) || eta < ctx.now - 60_000 || eta > ctx.now + ROUTE_LIMITS.maxEtaAheadMs) return bad('INVALID_ROUTE', 'etaAt');
  if (!['high', 'medium', 'low'].includes(r.confidence as string)) return bad('INVALID_ROUTE', 'confidence');
  if (ctx.endPoint) { const last = points.at(-1)!; if (haversine(last[0], last[1], ctx.endPoint.lat, ctx.endPoint.lng) > ROUTE_LIMITS.endToleranceM) return bad('ROUTE_DESTINATION_MISMATCH', 'route does not end at the delivery point'); }
  const clean: RouteSync = { v: 1, routeId: r.routeId as string, version: r.version as number, profile: r.profile as RouteSync['profile'], leg: r.leg as RouteSync['leg'], mapVersion: r.mapVersion as string, graphVersion: r.graphVersion as string, overlayVersion: r.overlayVersion as string,
    polyline: r.polyline as string, distanceM: r.distanceM as number, durationS: r.durationS as number, etaAt: new Date(eta).toISOString(), etaLowS: r.etaLowS as number, etaHighS: r.etaHighS as number, confidence: r.confidence as RouteSync['confidence'],
    createdAt: new Date(ctx.now).toISOString(), observedAt: typeof r.observedAt === 'string' && Number.isFinite(Date.parse(r.observedAt)) ? new Date(Date.parse(r.observedAt)).toISOString() : null, status: 'ROUTE_READY' };
  return { ok: true, value: clean, points };
}
