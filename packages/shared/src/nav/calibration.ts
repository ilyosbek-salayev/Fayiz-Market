// Fayz Live Delivery Engine V1 — ETA calibration foundation (docs/v2/LIVE_ETA_CALIBRATION.md). Flag eta_calibration.
// Input: one trip SUMMARY per finished navigation (no coordinates, no order id, no courier id): transport profile,
// dominant road class, time-of-day bucket, expected vs actual seconds, stationary seconds, distance, graph version.
// Output: a bounded per-bucket factor for EtaTracker's existing `historicalFactor`, only from enough consistent data.
export const CAL_RULES = { minSamples: 30, maxCv: 0.5, minFactor: 0.8, maxFactor: 1.5, minTripS: 120, maxTripS: 3 * 3600, minDistanceM: 500, maxRatio: 3 };
export type TripSummary = { profile: 'car' | 'moto' | 'bike' | 'foot'; roadClass: string; period: 'night' | 'morning' | 'day' | 'evening'; expectedS: number; actualS: number; stationaryS: number; distanceM: number; graphVersion: string };
export type Bucket = { n: number; sum: number; sumSq: number };
export type Calibration = { version: 1; graphVersion: string; buckets: Record<string, Bucket>; updatedAt: string };

export const bucketKey = (t: Pick<TripSummary, 'profile' | 'roadClass' | 'period'>) => `${t.profile}|${t.roadClass}|${t.period}`;
export function periodOf(ms: number): TripSummary['period'] {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', hour12: false }).format(new Date(ms))) % 24;
  return h < 6 ? 'night' : h < 10 ? 'morning' : h < 17 ? 'day' : h < 22 ? 'evening' : 'night';
}
/** Rejects summaries that would distort statistics (too short, implausible, foreign graph). */
export function validTrip(t: TripSummary, graphVersion: string): boolean {
  if (t.graphVersion !== graphVersion) return false;
  if (!['car', 'moto', 'bike', 'foot'].includes(t.profile) || !/^[a-z_]{2,20}$/.test(t.roadClass) || !['night', 'morning', 'day', 'evening'].includes(t.period)) return false;
  for (const v of [t.expectedS, t.actualS, t.stationaryS, t.distanceM]) if (!Number.isFinite(v) || v < 0) return false;
  if (t.actualS < CAL_RULES.minTripS || t.actualS > CAL_RULES.maxTripS || t.distanceM < CAL_RULES.minDistanceM || t.expectedS <= 0) return false;
  const ratio = (t.actualS - Math.min(t.stationaryS, t.actualS * 0.5)) / t.expectedS; // long waits (customer at the door) are not road speed
  return ratio > 1 / CAL_RULES.maxRatio && ratio < CAL_RULES.maxRatio;
}
export function addTrip(c: Calibration, t: TripSummary, now = Date.now()): Calibration {
  if (c.graphVersion !== t.graphVersion) c = { version: 1, graphVersion: t.graphVersion, buckets: {}, updatedAt: new Date(now).toISOString() }; // new graph: start over
  const ratio = (t.actualS - Math.min(t.stationaryS, t.actualS * 0.5)) / t.expectedS, k = bucketKey(t), b = c.buckets[k] || { n: 0, sum: 0, sumSq: 0 };
  return { ...c, buckets: { ...c.buckets, [k]: { n: b.n + 1, sum: b.sum + ratio, sumSq: b.sumSq + ratio * ratio } }, updatedAt: new Date(now).toISOString() };
}
/** Factor for EtaTracker (actual / expected). 1 (= no change) unless the bucket has enough, consistent samples. */
export function factorFor(c: Calibration | null, key: Pick<TripSummary, 'profile' | 'roadClass' | 'period'>): { factor: number; samples: number; reliable: boolean } {
  const b = c?.buckets[bucketKey(key)];
  if (!b || b.n < CAL_RULES.minSamples) return { factor: 1, samples: b?.n ?? 0, reliable: false };
  const mean = b.sum / b.n, sd = Math.sqrt(Math.max(0, b.sumSq / b.n - mean * mean));
  if (mean <= 0 || sd / mean > CAL_RULES.maxCv) return { factor: 1, samples: b.n, reliable: false };
  return { factor: Math.round(Math.min(CAL_RULES.maxFactor, Math.max(CAL_RULES.minFactor, mean)) * 100) / 100, samples: b.n, reliable: true };
}
