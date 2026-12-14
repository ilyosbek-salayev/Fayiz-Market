// Fayz Navigation Engine V1 — GPS intelligence: validation of raw observations, filtered movement speed,
// stationary detection, signal quality. Raw coordinates are kept as they are; nothing here invents a position.
import { haversine } from './geo';

export type Observation = { lat: number; lng: number; accuracy: number; at: number; speed?: number | null; heading?: number | null };
export type GpsQuality = 'good' | 'poor' | 'stale' | 'none';
export type GpsState = {
  last: Observation | null; accepted: boolean; reason: string; quality: GpsQuality;
  /** Filtered movement speed (m/s) — median of recent valid values; null until known. Never a road limit. */
  speedMps: number | null; speedSource: 'device' | 'derived' | 'none'; stationary: boolean; stationarySince: number | null;
};
export const GPS_LIMITS = { maxAccuracyM: 500, poorAccuracyM: 60, staleAfterMs: 90_000, maxFutureMs: 30_000 };

export class GpsFilter {
  private history: Observation[] = []; private speeds: { v: number; src: 'device' | 'derived' }[] = []; private jumps: Observation[] = [];
  private stationarySince: number | null = null;
  state: GpsState = { last: null, accepted: false, reason: 'no data', quality: 'none', speedMps: null, speedSource: 'none', stationary: false, stationarySince: null };
  private maxSpeedMps: number;
  constructor(maxSpeedMps = 40) { this.maxSpeedMps = maxSpeedMps; }

  push(o: Observation, now = Date.now()): GpsState {
    const reject = (reason: string) => (this.state = { ...this.state, accepted: false, reason });
    if (!o || !Number.isFinite(o.lat) || !Number.isFinite(o.lng) || Math.abs(o.lat) > 90 || Math.abs(o.lng) > 180 || (o.lat === 0 && o.lng === 0)) return reject('invalid coordinates');
    if (!Number.isFinite(o.accuracy) || o.accuracy <= 0) return reject('missing accuracy');
    if (o.accuracy > GPS_LIMITS.maxAccuracyM) return reject(`accuracy ±${Math.round(o.accuracy)} m too low`);
    if (!Number.isFinite(o.at) || o.at > now + GPS_LIMITS.maxFutureMs) return reject('timestamp in the future');
    const prev = this.history.at(-1);
    if (prev && o.at <= prev.at) return reject('out-of-order or repeated observation');
    if (prev) {
      const d = haversine(prev.lat, prev.lng, o.lat, o.lng), dt = (o.at - prev.at) / 1000, implied = d / dt;
      // A jump: faster than the profile could move and larger than the two accuracy circles. Three consistent
      // positions after a jump are accepted as a genuine relocation (e.g. GPS recovered after a tunnel).
      if (implied > this.maxSpeedMps * 1.6 + 5 && d > prev.accuracy + o.accuracy + 30) {
        this.jumps.push(o);
        const j = this.jumps;
        const consistent = j.length >= 3 && j.slice(-3).every((x, i, a) => i === 0 || haversine(a[i - 1].lat, a[i - 1].lng, x.lat, x.lng) / Math.max(1, (x.at - a[i - 1].at) / 1000) < this.maxSpeedMps * 1.6);
        if (!consistent) return reject('implausible jump');
        this.history = []; this.speeds = []; this.jumps = [];
      } else this.jumps = [];
    }
    // Speed: device value when present and sane; else derived from the previous valid fix (≥ 1 s apart).
    let v: number | null = null, src: 'device' | 'derived' | 'none' = 'none';
    if (typeof o.speed === 'number' && Number.isFinite(o.speed) && o.speed >= 0 && o.speed <= this.maxSpeedMps * 1.6) { v = o.speed; src = 'device'; }
    else if (prev && o.at - prev.at >= 1000) { const d = haversine(prev.lat, prev.lng, o.lat, o.lng); const noise = Math.min(prev.accuracy, o.accuracy) * 0.5; v = Math.max(0, d - noise) / ((o.at - prev.at) / 1000); src = 'derived'; }
    if (v !== null) { this.speeds.push({ v, src: src as 'device' | 'derived' }); if (this.speeds.length > 5) this.speeds.shift(); }
    this.history.push(o); if (this.history.length > 20) this.history.shift();
    const sorted = this.speeds.map(s => s.v).sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
    // Stationary: low speed and the last 30 s stayed within the accuracy circle (GPS drift is not movement).
    const window = this.history.filter(h => o.at - h.at <= 30_000);
    const spread = window.length > 1 ? Math.max(...window.map(h => haversine(h.lat, h.lng, o.lat, o.lng))) : 0;
    const stationary = (median ?? 0) < 0.8 && window.length >= 2 && o.at - window[0].at >= 15_000 && spread <= Math.max(12, o.accuracy);
    if (stationary) this.stationarySince ??= window[0].at; else this.stationarySince = null;
    this.state = { last: o, accepted: true, reason: 'ok', quality: o.accuracy > GPS_LIMITS.poorAccuracyM ? 'poor' : 'good', speedMps: median, speedSource: this.speeds.at(-1)?.src ?? 'none', stationary, stationarySince: this.stationarySince };
    return this.state;
  }
  /** Re-evaluates freshness without a new fix (a stale signal is shown as such, never as movement). */
  tick(now = Date.now()): GpsState {
    if (this.state.last && now - this.state.last.at > GPS_LIMITS.staleAfterMs) this.state = { ...this.state, quality: 'stale' };
    return this.state;
  }
}
