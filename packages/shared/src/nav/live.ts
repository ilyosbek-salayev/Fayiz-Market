// Fayz Live Delivery Engine V1 — versioned live event contract, courier fix validation, freshness and the adaptive
// publishing policy (docs/v2/LIVE_EVENT_CONTRACT.md). Shared by the courier app (publisher), the OrderHub Durable
// Object (validator + fan-out) and the customer / dispatcher apps (subscribers). Pure functions: no I/O, no timers.
import { haversine, angleDiff } from './geo';

export const LIVE_VERSION = 1;
export const LIVE_PROTOCOL = 'fayz.live.v1';
export type LiveProfile = 'car' | 'moto' | 'bike' | 'foot';
export type LiveFreshness = 'LIVE' | 'DELAYED' | 'STALE' | 'LOW_ACCURACY' | 'WAITING_FOR_LOCATION' | 'OFFLINE' | 'DELIVERY_ENDED';
export type LiveEventType = 'SNAPSHOT' | 'LOCATION_UPDATE' | 'ROUTE_UPDATE' | 'ETA_UPDATE' | 'DELIVERY_STATUS_UPDATE' | 'SIGNAL_STALE' | 'SIGNAL_RECOVERED' | 'SESSION_REVOKED' | 'DELIVERY_ENDED';

/** Engineering defaults for staging — validated in docs/v2/LIVE_GPS_ENGINE.md, not production guarantees. */
export const LIVE_RULES = {
  // freshness (moving courier; a courier that reported "stationary" gets the longer pair)
  delayedMs: 15_000, staleMs: 30_000, stationaryDelayedMs: 45_000, stationaryStaleMs: 75_000,
  lowAccuracyM: 60, maxAccuracyM: 500, maxFutureMs: 30_000, maxAgeMs: 120_000,
  // publishing (separate from GPS sampling, which the device does at its own rate)
  movingMs: 4_000, slowMs: 8_000, stationaryMs: 25_000, minMoveM: 5, headingChangeDeg: 45, etaChangeS: 30,
  // abuse / size
  maxMessageBytes: 2_048, maxFixesPerMinute: 60, maxSubscribers: 12,
  maxSpeedMps: { car: 45, moto: 30, bike: 15, foot: 7 } as Record<LiveProfile, number>,
  ticketTtlMs: 60_000, sessionMaxMs: 6 * 3_600_000,
};

/** Courier → server: one validated position with the courier's own route progress and ETA (never route geometry). */
export type CourierFix = {
  v: 1; t: 'fix'; seq: number; epoch: string; at: number;
  lat: number; lng: number; acc: number; speed: number | null; heading: number | null; moving: boolean;
  matched: { lat: number; lng: number; conf: number } | null;
  routeVersion: number; remainingM: number | null; etaAt: number | null; etaLowS: number | null; etaHighS: number | null;
  confidence: 'high' | 'medium' | 'low' | null; routeStatus: 'ROUTE_READY' | 'RECALCULATING' | 'UNAVAILABLE' | 'ARRIVED' | 'NO_ROUTE';
  /** false while the courier is driving to another customer's stop: the server then publishes no position to this customer. */
  activeStop: boolean;
};
/** Courier → server: the device lost GPS / paused tracking (shown to subscribers, no coordinates). */
export type CourierSignal = { v: 1; t: 'signal'; seq: number; epoch: string; at: number; state: 'gps_lost' | 'paused' | 'resumed' };
export type CourierMessage = CourierFix | CourierSignal;

/** Server → subscribers. `seq` is monotonic per delivery session; `serverAt` is the receive time. */
export type LiveEvent = {
  v: 1; type: LiveEventType; orderId: number; session: string; epoch: string; seq: number; serverAt: number;
  status?: string;
  position?: { lat: number; lng: number; acc: number; observedAt: number; matched: boolean; heading: number | null; moving: boolean } | null;
  progress?: { routeVersion: number; remainingM: number | null; etaAt: number | null; etaLowS: number | null; etaHighS: number | null; confidence: string | null; routeStatus: string } | null;
  route?: { version: number; polyline: string; distanceM: number; durationS: number; graphVersion: string; profile: string } | null;
  freshness?: LiveFreshness; waitingOtherStop?: boolean; reason?: string;
};

export type FixCheck = { ok: true; fix: CourierFix } | { ok: false; code: 'INVALID' | 'VERSION' | 'EPOCH' | 'REPLAY' | 'OUT_OF_ORDER' | 'FUTURE' | 'TOO_OLD' | 'ACCURACY' | 'JUMP' | 'OUTSIDE_COVERAGE'; message: string };
const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
const optNum = (x: unknown) => x === null || num(x);

/** Server-side validation of a courier message against the session state (epoch, last seq, last fix). */
export function validateCourierMessage(raw: string, ctx: { epoch: string; lastSeq: number; last: CourierFix | null; profile: LiveProfile; now: number; bounds: number[] | null }):
  { ok: true; msg: CourierMessage } | Exclude<FixCheck, { ok: true }> {
  const bad = (code: Exclude<FixCheck, { ok: true }>['code'], message: string) => ({ ok: false as const, code, message });
  if (raw.length > LIVE_RULES.maxMessageBytes) return bad('INVALID', 'message too large');
  let m: Record<string, unknown>;
  try { m = JSON.parse(raw); } catch { return bad('INVALID', 'not JSON'); }
  if (!m || typeof m !== 'object') return bad('INVALID', 'not an object');
  if (m.v !== LIVE_VERSION) return bad('VERSION', 'unsupported contract version');
  if (m.epoch !== ctx.epoch) return bad('EPOCH', 'assignment epoch does not match');
  if (!Number.isSafeInteger(m.seq) || (m.seq as number) < 1) return bad('INVALID', 'seq');
  if ((m.seq as number) === ctx.lastSeq) return bad('REPLAY', 'duplicate seq');
  if ((m.seq as number) < ctx.lastSeq) return bad('OUT_OF_ORDER', 'older seq');
  if (!num(m.at)) return bad('INVALID', 'at');
  if ((m.at as number) > ctx.now + LIVE_RULES.maxFutureMs) return bad('FUTURE', 'timestamp in the future');
  if ((m.at as number) < ctx.now - LIVE_RULES.maxAgeMs) return bad('TOO_OLD', 'observation too old');
  if (m.t === 'signal') {
    if (!['gps_lost', 'paused', 'resumed'].includes(m.state as string)) return bad('INVALID', 'state');
    return { ok: true, msg: { v: 1, t: 'signal', seq: m.seq as number, epoch: ctx.epoch, at: m.at as number, state: m.state as CourierSignal['state'] } };
  }
  if (m.t !== 'fix') return bad('INVALID', 'type');
  const lat = m.lat as number, lng = m.lng as number;
  if (!num(lat) || !num(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return bad('INVALID', 'coordinates');
  if (ctx.bounds) { const [w, s, e, n] = ctx.bounds; if (lng < w - 0.05 || lng > e + 0.05 || lat < s - 0.05 || lat > n + 0.05) return bad('OUTSIDE_COVERAGE', 'outside the region'); }
  if (!num(m.acc) || (m.acc as number) <= 0 || (m.acc as number) > LIVE_RULES.maxAccuracyM) return bad('ACCURACY', 'accuracy');
  if (!optNum(m.speed) || !optNum(m.heading) || typeof m.moving !== 'boolean' || typeof m.activeStop !== 'boolean') return bad('INVALID', 'speed/heading/moving/activeStop');
  if (!Number.isSafeInteger(m.routeVersion) || (m.routeVersion as number) < 0) return bad('INVALID', 'routeVersion');
  for (const k of ['remainingM', 'etaAt', 'etaLowS', 'etaHighS']) if (!optNum(m[k]) || (num(m[k]) && (m[k] as number) < 0)) return bad('INVALID', k);
  if (num(m.remainingM) && (m.remainingM as number) > 300_000) return bad('INVALID', 'remainingM');
  if (num(m.etaAt) && ((m.etaAt as number) < ctx.now - 3_600_000 || (m.etaAt as number) > ctx.now + 8 * 3_600_000)) return bad('INVALID', 'etaAt');
  if (num(m.etaLowS) && num(m.etaHighS) && (m.etaLowS as number) > (m.etaHighS as number)) return bad('INVALID', 'eta interval');
  if (!['high', 'medium', 'low', null].includes(m.confidence as string | null)) return bad('INVALID', 'confidence');
  if (!['ROUTE_READY', 'RECALCULATING', 'UNAVAILABLE', 'ARRIVED', 'NO_ROUTE'].includes(m.routeStatus as string)) return bad('INVALID', 'routeStatus');
  let matched: CourierFix['matched'] = null;
  if (m.matched != null) {
    const mm = m.matched as Record<string, unknown>;
    if (!num(mm.lat) || !num(mm.lng) || !num(mm.conf) || (mm.conf as number) < 0 || (mm.conf as number) > 1 || haversine(lat, lng, mm.lat as number, mm.lng as number) > 100) return bad('INVALID', 'matched');
    matched = { lat: mm.lat as number, lng: mm.lng as number, conf: mm.conf as number };
  }
  // Implausible jump against the last accepted fix (accuracy-aware).
  if (ctx.last) {
    const dt = Math.max(1, ((m.at as number) - ctx.last.at) / 1000), d = haversine(ctx.last.lat, ctx.last.lng, lat, lng);
    if ((m.at as number) < ctx.last.at) return bad('OUT_OF_ORDER', 'observation older than the last one');
    if (d - (m.acc as number) - ctx.last.acc > LIVE_RULES.maxSpeedMps[ctx.profile] * 1.5 * dt + 50) return bad('JUMP', 'implausible jump');
  }
  const fix: CourierFix = { v: 1, t: 'fix', seq: m.seq as number, epoch: ctx.epoch, at: m.at as number, lat, lng, acc: m.acc as number,
    speed: m.speed as number | null, heading: m.heading as number | null, moving: m.moving as boolean, matched,
    routeVersion: m.routeVersion as number, remainingM: m.remainingM as number | null, etaAt: m.etaAt as number | null,
    etaLowS: m.etaLowS as number | null, etaHighS: m.etaHighS as number | null, confidence: m.confidence as CourierFix['confidence'],
    routeStatus: m.routeStatus as CourierFix['routeStatus'], activeStop: m.activeStop as boolean };
  return { ok: true, msg: fix };
}

/** Freshness of the latest position for a subscriber (computed on demand — the server needs no timer for it). */
export function freshness(last: { at: number; acc: number; moving: boolean } | null, now: number, opts: { ended?: boolean; courierConnected?: boolean } = {}): LiveFreshness {
  if (opts.ended) return 'DELIVERY_ENDED';
  if (!last) return opts.courierConnected === false ? 'OFFLINE' : 'WAITING_FOR_LOCATION';
  const age = now - last.at;
  const [delayed, stale] = last.moving ? [LIVE_RULES.delayedMs, LIVE_RULES.staleMs] : [LIVE_RULES.stationaryDelayedMs, LIVE_RULES.stationaryStaleMs];
  if (age > stale) return opts.courierConnected === false ? 'OFFLINE' : 'STALE';
  if (age > delayed) return 'DELAYED';
  if (last.acc > LIVE_RULES.lowAccuracyM) return 'LOW_ACCURACY';
  return 'LIVE';
}

/** Adaptive publishing interval from the movement state (ms). */
export function publishInterval(speedMps: number | null, moving: boolean): number {
  if (!moving || speedMps === null || speedMps < 0.8) return LIVE_RULES.stationaryMs;
  return speedMps < 3 ? LIVE_RULES.slowMs : LIVE_RULES.movingMs;
}
/**
 * Whether a new fix should be published now. Immediate for a new route version, a route status change or the first
 * fix; otherwise only after the adaptive interval AND a meaningful change (position, heading or ETA). Never sends an
 * identical position again except as a slow keep-alive (3 × interval), so subscribers can tell "stationary" from "lost".
 */
export function shouldPublish(prev: CourierFix | null, next: Omit<CourierFix, 'seq' | 'epoch' | 'v' | 't'>, now: number, lastSentAt: number): boolean {
  if (!prev) return true;
  if (next.routeVersion !== prev.routeVersion || next.routeStatus !== prev.routeStatus || next.activeStop !== prev.activeStop) return true;
  const interval = publishInterval(next.speed, next.moving), elapsed = now - lastSentAt;
  if (elapsed < interval) return false;
  const moved = haversine(prev.lat, prev.lng, next.lat, next.lng);
  const turned = next.heading !== null && prev.heading !== null && angleDiff(next.heading, prev.heading) >= LIVE_RULES.headingChangeDeg;
  const etaMoved = next.etaAt !== null && prev.etaAt !== null && Math.abs(next.etaAt - prev.etaAt) >= LIVE_RULES.etaChangeS * 1000;
  if (moved >= LIVE_RULES.minMoveM || turned || etaMoved || next.moving !== prev.moving) return true;
  return elapsed >= interval * 3;
}

/** Subscriber-side guard: apply an event only if it is newer than what is shown (seq) and from the current epoch. */
export function acceptEvent(state: { seq: number; epoch: string | null }, e: LiveEvent): boolean {
  if (e.v !== LIVE_VERSION) return false;
  if (e.type === 'SNAPSHOT' || e.type === 'SESSION_REVOKED' || e.type === 'DELIVERY_ENDED') return true;
  if (state.epoch && e.epoch !== state.epoch) return false;
  return e.seq > state.seq;
}

/** Bounded reconnect delay with full jitter (no reconnect storms). */
export function backoffMs(attempt: number, rnd = Math.random()): number {
  const cap = Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
  return Math.round(500 + rnd * (cap - 500));
}
