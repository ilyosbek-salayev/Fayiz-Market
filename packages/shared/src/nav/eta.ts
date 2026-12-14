// Fayz Navigation Engine V1 — dynamic ETA.
//   ETA = Σ expected time of the remaining legal segments (expected speed per profile and road class, never above
//         90 % of an explicit posted limit; surface factor) + maneuver / signal delays
//       × observed-pace factor (filtered GPS speed vs. expected, bounded 0.75–1.10, only while moving)
//       + elapsed stationary time, with an uncertainty interval.
// Legal maximum, expected safe speed, observed speed and historical speed are kept apart. No live traffic data
// exists, so the interval never claims traffic awareness. A faster observed pace can shorten the ETA by at most 10 %.
export type EtaInput = {
  now: number; remainingBaseS: number; remainingM: number; unknownSpeedShare: number;
  observedMps: number | null; expectedMps: number; moving: boolean; gpsQuality: 'good' | 'poor' | 'stale' | 'none'; observationAt: number | null;
  /** Optional ratio from validated historical deliveries for this area/profile (1 = none). */
  historicalFactor?: number;
};
export type Eta = {
  remainingS: number; lowS: number; highS: number; arrivalAt: number; computedAt: number; observationAt: number | null;
  confidence: 'high' | 'medium' | 'low'; stale: boolean; paceFactor: number; source: string;
};
export const ETA_RULES = { minPace: 0.75, maxPace: 1.10, smoothing: 0.25, holdS: 60, staleAfterMs: 90_000 };

export class EtaTracker {
  private pace = 1; private shown: Eta | null = null; private trend = 0;
  update(i: EtaInput): Eta {
    // Pace: only from good, moving observations; an outlier burst moves it at most 25 % of the way.
    if (i.moving && i.gpsQuality === 'good' && i.observedMps !== null && i.expectedMps > 0) {
      const ratio = Math.max(ETA_RULES.minPace, Math.min(ETA_RULES.maxPace, i.observedMps / i.expectedMps));
      this.pace = this.pace + ETA_RULES.smoothing * (ratio - this.pace);
    }
    const hist = i.historicalFactor && i.historicalFactor > 0 ? Math.max(0.8, Math.min(1.5, i.historicalFactor)) : 1;
    const remaining = i.remainingBaseS * hist / this.pace;
    const stale = i.observationAt === null || i.now - i.observationAt > ETA_RULES.staleAfterMs || i.gpsQuality === 'stale';
    // Uncertainty: 10 % + 1 min base, wider for unknown speeds, poor GPS, staleness and longer trips.
    let spread = 0.10 + 0.15 * i.unknownSpeedShare + (i.gpsQuality === 'poor' ? 0.10 : 0) + (stale ? 0.20 : 0) + (i.remainingM > 8000 ? 0.05 : 0);
    if (hist === 1) spread += 0.05; // no validated history yet
    const low = Math.max(0, remaining * (1 - spread * 0.6) - 30), high = remaining * (1 + spread) + 60;
    const confidence: Eta['confidence'] = stale || spread > 0.38 ? 'low' : spread > 0.25 ? 'medium' : 'high';
    const next: Eta = { remainingS: Math.round(remaining), lowS: Math.round(low), highS: Math.round(high), arrivalAt: Math.round(i.now + remaining * 1000), computedAt: i.now, observationAt: i.observationAt, confidence, stale, paceFactor: Math.round(this.pace * 100) / 100, source: hist !== 1 ? 'route+pace+history' : 'route+pace' };
    // Hysteresis: the shown arrival time changes only for a meaningful difference or a consistent trend, so it does not
    // jump around with every fix.
    if (this.shown && !stale) {
      const diff = (next.arrivalAt - this.shown.arrivalAt) / 1000;
      if (Math.abs(diff) < ETA_RULES.holdS) { this.trend = Math.sign(diff) === Math.sign(this.trend) ? this.trend + Math.sign(diff) : Math.sign(diff); if (Math.abs(this.trend) < 3) return (this.shown = { ...this.shown, remainingS: Math.max(0, Math.round((this.shown.arrivalAt - i.now) / 1000)), computedAt: i.now, observationAt: i.observationAt, confidence: next.confidence }); }
      this.trend = 0;
    }
    return (this.shown = next);
  }
}

const TZ = 'Asia/Tashkent';
export function formatClock(ms: number): string {
  return new Intl.DateTimeFormat('uz-UZ', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
}
/** Customer/courier text. Low confidence → an interval; stale → the last estimate labelled as such. */
export function etaText(e: Eta, lang: 'uz' | 'ru' = 'uz', nowMs = Date.now()): { headline: string; arrival: string; note: string } {
  const lo = Math.max(1, Math.round(e.lowS / 60)), hi = Math.max(lo + 1, Math.round(e.highS / 60)), mid = Math.max(1, Math.round(e.remainingS / 60));
  const range = e.confidence === 'high' && hi - lo <= 2 ? (lang === 'ru' ? `≈ ${mid} мин` : `Taxminan ${mid} daqiqa`) : (lang === 'ru' ? `Примерно ${lo}–${hi} мин` : `Taxminan ${lo}–${hi} daqiqada`);
  const arrival = lang === 'ru' ? `Ориентировочное прибытие: ${formatClock(e.arrivalAt)}` : `Taxminiy kelish vaqti: ${formatClock(e.arrivalAt)}`;
  const age = e.observationAt ? Math.round((nowMs - e.observationAt) / 1000) : null;
  const note = e.stale ? (lang === 'ru' ? 'Местоположение временно не обновляется — последняя оценка' : 'Joylashuv maʼlumoti vaqtincha yangilanmayapti — oxirgi hisob')
    : lang === 'ru' ? 'Оценка без данных о пробках' : 'Tirbandlik maʼlumotisiz taxmin';
  return { headline: range, arrival: e.stale ? (lang === 'ru' ? `Было рассчитано: ${formatClock(e.computedAt)}` : `Hisoblangan: ${formatClock(e.computedAt)}`) : arrival, note: age !== null && !e.stale ? `${note} · ${lang === 'ru' ? `обновлено ${age} с назад` : `${age} soniya oldin yangilangan`}` : note };
}
