// Fayz Navigation Engine V1 — courier in-app navigation (docs/v2/FAYZ_NAVIGATION_ARCHITECTURE.md).
//  • Routing runs on the device (nav-worker.ts). The graph comes from the offline package first, then /maps/v1 —
//    never from an external routing service; without a graph the panel says so (GRAPH_UNAVAILABLE) and the existing
//    external-directions button stays available. Independent mode never calls the legacy routing API.
//  • Navigation never changes a delivery: arriving is shown, the courier still presses the step button.
//  • Voice guidance is the device's own speech engine (no network); it is optional and can be muted.
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { t } from './i18n';
import { loadManifest, mapsBaseUrl, regionFor, useMapsConfig, MapView, formatDistance, type LatLng, type MapMarker } from './maps';
import { offlineFile, packageState, type RegionInfo } from './map-offline';
import type { WorkerState } from './nav-worker';
import { call, loadGraph } from './nav-client';
export { loadGraph } from './nav-client';
import { maneuverText, type Lang, type Maneuver } from '../../shared/src/nav/maneuvers';
import { etaText } from '../../shared/src/nav/eta';
import type { Overlay } from '../../shared/src/nav/overlay';
import type { Profile } from '../../shared/src/nav/profiles';
import type { RouteStatus } from '../../shared/src/nav/router';
import { ROUTE_SYNC_VERSION, type RouteSync } from '../../shared/src/nav/routesync';
import { setLiveProgress } from './live-courier';
import { periodOf } from '../../shared/src/nav/calibration';

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

// ---------- offline overlay cache (approved closures only; no positions, no personal data) ----------
const OVERLAY_KEY = 'fayz_nav_overlay_v1', OVERLAY_MAX_AGE = 24 * 3600_000;
function saveOverlay(o: Overlay) { try { localStorage.setItem(OVERLAY_KEY, JSON.stringify({ at: Date.now(), overlay: o })); } catch { /* storage full / private */ } }
export function loadOverlay(now = Date.now()): { at: number; overlay: Overlay } | null {
  try {
    const c = JSON.parse(localStorage.getItem(OVERLAY_KEY) || 'null') as { at: number; overlay: Overlay } | null;
    if (!c || !c.overlay || now - c.at > OVERLAY_MAX_AGE) return null;
    return { at: c.at, overlay: { ...c.overlay, closures: c.overlay.closures.filter(x => !x.until || Date.parse(x.until) > now) } };
  } catch { return null; }
}
const formatClockShort = (ms: number) => new Intl.DateTimeFormat('uz-UZ', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));

// ---------- texts ----------
const STATUS_TEXT: Record<RouteStatus | 'NETWORK' | 'NO_GPS', string> = {
  ROUTE_READY: 'Marshrut tayyor',
  NO_ROUTE: 'Bu transport uchun ruxsat etilgan yoʻl topilmadi',
  OUTSIDE_COVERAGE: 'Nuqta xarita hududidan tashqarida',
  INVALID_DESTINATION: 'Manzil yoʻl tarmogʻiga yaqin emas — xaritadagi nuqtani tekshiring',
  RESTRICTED_ACCESS: 'Manzilga bu transportda kirish cheklangan (piyoda zona yoki yopiq hudud)',
  GRAPH_UNAVAILABLE: 'Yoʻl maʼlumoti yuklanmagan — tashqi navigatsiyadan foydalaning',
  GRAPH_VERSION_MISMATCH: 'Yoʻl maʼlumoti versiyasi mos emas — xaritani yangilang',
  LOW_LOCATION_CONFIDENCE: 'Joylashuv aniqligi past — ochiq joyga chiqing',
  ROUTE_CALCULATION_FAILED: 'Marshrutni hisoblab boʻlmadi',
  NETWORK: 'Internet yoʻq va yoʻl maʼlumoti qurilmada saqlanmagan',
  NO_GPS: 'GPS signali yoʻq',
};
export const navStatusText = (code: string) => t(STATUS_TEXT[code as keyof typeof STATUS_TEXT] || STATUS_TEXT.ROUTE_CALCULATION_FAILED);
export const PROFILE_LABEL: Record<Profile, string> = { car: 'Avtomobil', moto: 'Skuter / mototsikl', bike: 'Velosiped', foot: 'Piyoda' };
const MANEUVER_ICON: Partial<Record<Maneuver['type'], string>> = { left: '↰', sharp_left: '↰', slight_left: '↖', right: '↱', sharp_right: '↱', slight_right: '↗', uturn: '↶', roundabout: '⟳', continue: '↑', depart: '↑', arrive: '⚑' };
const NAV_LANG_KEY = 'fayz_nav_lang', VOICE_KEY = 'fayz_nav_voice';
const savedLang = (): Lang => { try { return localStorage.getItem(NAV_LANG_KEY) === 'ru' ? 'ru' : 'uz'; } catch { return 'uz'; } };

// ---------- voice (device speech engine only) ----------
function voiceFor(lang: Lang): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  return speechSynthesis.getVoices().find(v => v.lang.toLowerCase().startsWith(lang === 'ru' ? 'ru' : 'uz')) || null;
}

type Props = { request: Request; orderId: number; destination: LatLng; leg: 'to_store' | 'to_customer'; nextRouteVersion: () => number; profile: Profile; onClose: () => void; onReport?: () => void; mapsKey?: string };

/** Full-screen in-app navigation for one delivery leg. */
export function NavigationScreen({ request, orderId, destination, leg, nextRouteVersion, profile, onClose, mapsKey }: Props) {
  const maps = useMapsConfig(), nav = maps.navigation!;
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState(''); const [errorCode, setErrorCode] = useState(''); const [info, setInfo] = useState('');
  const [state, setState] = useState<WorkerState | null>(null);
  const [geometry, setGeometry] = useState<[number, number][] | null>(null);
  const [pos, setPos] = useState<(LatLng & { accuracy: number }) | null>(null);
  const [lang, setLang] = useState<Lang>(savedLang);
  const [voice, setVoice] = useState(() => { try { return localStorage.getItem(VOICE_KEY) === '1'; } catch { return false; } });
  const [reporting, setReporting] = useState(false); const [reportNote, setReportNote] = useState(''); const [reportMsg, setReportMsg] = useState('');
  const meta = useRef<{ graphVersion: string; mapVersion: string; overlayVersion: string; routeId: string; liveRouteVersion: number; lastSync: number; lastEtaAt: number; spoken: string }>({ graphVersion: '', mapVersion: '', overlayVersion: '0', routeId: `o${orderId}-${Date.now().toString(36)}`, liveRouteVersion: 0, lastSync: 0, lastEtaAt: 0, spoken: '' });
  const started = useRef(false);

  // Route sync: a new route version, a status change or ≥60 s with a moved ETA → one small POST. Never order status.
  const sync = async (st: WorkerState, polyline: string | null) => {
    if (!nav.routeSync) return;
    // Live mode (Phase 07): ETA and progress travel over the live socket; route-sync carries only new geometry.
    if (liveOn && !polyline) return;
    const m = meta.current, now = Date.now();
    const status: RouteSync['status'] = st.status === 'arrived' ? 'ARRIVED' : st.status === 'unavailable' ? 'UNAVAILABLE' : st.recalculated ? 'RECALCULATING' : 'ROUTE_READY';
    const etaAt = st.eta ? st.eta.arrivalAt : now + (st.durationS ?? 0) * 1000;
    const changed = !!polyline || Math.abs(etaAt - m.lastEtaAt) > 60_000;
    if (!polyline && (now - m.lastSync < 60_000 || !changed) && status === 'ROUTE_READY') return;
    if (status === 'ROUTE_READY' && !lastPolyline.current) return;
    m.lastSync = now; m.lastEtaAt = etaAt;
    const body: RouteSync = { v: ROUTE_SYNC_VERSION, routeId: m.routeId, version: nextRouteVersion(), profile, leg, mapVersion: m.mapVersion, graphVersion: m.graphVersion, overlayVersion: m.overlayVersion,
      polyline: lastPolyline.current || '', distanceM: lastDistance.current, durationS: Math.round(st.eta?.remainingS ?? st.durationS ?? 0), etaAt: new Date(etaAt).toISOString(),
      etaLowS: st.eta?.lowS ?? 0, etaHighS: st.eta?.highS ?? 0, confidence: st.eta?.confidence ?? 'low', createdAt: new Date().toISOString(), observedAt: st.gps.last ? new Date(st.gps.last.at).toISOString() : null, status };
    try { await request(`/courier/deliveries/${orderId}/route-sync`, { method: 'POST', body: JSON.stringify(body) }); if (body.polyline && status === 'ROUTE_READY') m.liveRouteVersion = body.version; } catch { /* best effort — the courier's navigation continues */ }
  };
  const lastPolyline = useRef<string | null>(null), lastDistance = useRef(0);
  /** Trip summary for calibration: totals only — no coordinates, no order or courier id. */
  const trip = useRef({ startedAt: 0, expectedS: 0, distanceM: 0, stationaryS: 0, lastAt: 0, sent: false });
  const recordTrip = (st: WorkerState) => {
    const tr = trip.current, now = Date.now();
    if (!tr.startedAt) return;
    if (!tr.expectedS && st.durationS) { tr.expectedS = st.durationS; tr.distanceM = st.distanceM ?? 0; }
    if (st.gps.stationary) tr.stationaryS += Math.min(30, (now - tr.lastAt) / 1000);
    tr.lastAt = now;
    if (st.status === 'arrived' && !tr.sent && maps.live?.calibration && tr.expectedS) {
      tr.sent = true;
      void request('/courier/nav/trip-summary', { method: 'POST', body: JSON.stringify({ profile, roadClass: 'mixed', period: periodOf(tr.startedAt), expectedS: Math.round(tr.expectedS), actualS: Math.round((now - tr.startedAt) / 1000), stationaryS: Math.round(tr.stationaryS), distanceM: Math.round(tr.distanceM), graphVersion: meta.current.graphVersion }) }).catch(() => undefined);
    }
  };
  const liveOn = !!maps.live?.enabled;
  /** Progress for the live publisher (live-courier.ts): same route version the customer received. */
  const publishProgress = (st: WorkerState) => {
    if (!liveOn) return;
    const routeStatus = st.status === 'arrived' ? 'ARRIVED' : st.status === 'unavailable' ? 'UNAVAILABLE' : st.status === 'recalculating' ? 'RECALCULATING' : meta.current.liveRouteVersion ? 'ROUTE_READY' : 'RECALCULATING';
    setLiveProgress(orderId, { routeVersion: meta.current.liveRouteVersion, remainingM: Math.round(st.remainingM), etaAt: st.eta?.arrivalAt ?? null, etaLowS: st.eta?.lowS ?? null, etaHighS: st.eta?.highS ?? null,
      confidence: st.eta?.confidence ?? null, routeStatus, matched: st.match && st.match.confidence >= 0.5 ? { lat: st.match.lat, lng: st.match.lng, conf: Math.round(st.match.confidence * 100) / 100 } : null });
  };

  const apply = (st: WorkerState | null) => {
    if (!st) return;
    if (st.geometry) { setGeometry(st.geometry); lastPolyline.current = st.polyline; lastDistance.current = st.distanceM ?? 0; }
    setState(st);
    void sync(st, st.polyline).then(() => publishProgress(st));
    recordTrip(st);
    publishProgress(st);
    // Voice: the next maneuver once at ~150 m and once at ~30 m (no repetition), only when not muted.
    if (voice && st.next && st.distanceToNextM != null && typeof speechSynthesis !== 'undefined') {
      const band = st.distanceToNextM <= 40 ? 'near' : st.distanceToNextM <= 160 ? 'far' : '';
      const key = `${st.routeVersion}:${st.next.atDistanceM}:${band}`;
      const v = voiceFor(lang);
      if (band && v && meta.current.spoken !== key) {
        meta.current.spoken = key;
        const u = new SpeechSynthesisUtterance(band === 'far' ? `${formatDistance(st.distanceToNextM)}. ${maneuverText(st.next, lang)}` : maneuverText(st.next, lang));
        u.voice = v; u.lang = v.lang; speechSynthesis.cancel(); speechSynthesis.speak(u);
      }
    }
  };

  useEffect(() => {
    let watch: number | null = null, timer: number | undefined, cancelled = false;
    (async () => {
      try {
        const g = await loadGraph(destination);
        meta.current.graphVersion = g.region.graph!.version; meta.current.mapVersion = g.region.version;
        let overlay: Overlay | null = null;
        const notes: string[] = [];
        if (g.source === 'offline') notes.push(t('Yoʻl maʼlumoti qurilmadan (oflayn)'));
        if (nav.closures) {
          try { overlay = await request<Overlay>('/courier/nav/overlay'); meta.current.overlayVersion = String(overlay.version); if (maps.live?.overlayCache) saveOverlay(overlay); }
          catch {
            // Phase 07 (flag offline_overlay_cache): the last approved list, if fetched within 24 h; expired closures
            // are dropped by their own `until`, and the screen says the list may be outdated.
            const cached = maps.live?.overlayCache ? loadOverlay() : null;
            if (cached) { overlay = cached.overlay; meta.current.overlayVersion = String(cached.overlay.version); notes.push(t('Yopiq yoʻllar: oxirgi saqlangan roʻyxat ({0}) — yangilanmagan boʻlishi mumkin', formatClockShort(cached.at))); }
            else notes.push(t('Yopiq yoʻllar roʻyxati olinmadi — marshrut ularsiz hisoblandi'));
          }
        }
        setInfo(notes.join(' · '));
        // Phase 07 (flag eta_calibration): a reliable aggregated factor for this profile / time of day, else none.
        let calFactor: number | undefined;
        if (maps.live?.calibration) { try { const cal = await request<{ factors: Record<string, { factor: number; reliable: boolean }> }>('/courier/nav/calibration'); const f = cal.factors[`${profile}|mixed|${periodOf(Date.now())}`]; if (f?.reliable) calFactor = f.factor; } catch { /* no calibration: route estimate only */ } }
        trip.current = { startedAt: Date.now(), expectedS: 0, distanceM: 0, stationaryS: 0, lastAt: Date.now(), sent: false };
        if (cancelled) return;
        if (!navigator.geolocation) throw new Error('NO_GPS');
        // First fix through a short-lived watch: works next to the app's live-tracking watch (a one-shot
        // getCurrentPosition can time out while another watch is active on some engines).
        const first = await new Promise<GeolocationPosition>((res, rej) => {
          let done = false; const id = navigator.geolocation.watchPosition(p => { if (done) return; done = true; navigator.geolocation.clearWatch(id); window.clearTimeout(timer); res(p); }, e => { if (done || e.code !== 1) return; done = true; navigator.geolocation.clearWatch(id); window.clearTimeout(timer); rej(e); }, { enableHighAccuracy: true, maximumAge: 10000 });
          const timer = window.setTimeout(() => { if (done) return; done = true; navigator.geolocation.clearWatch(id); rej({ code: 3, message: 'timeout' }); }, 20000);
        });
        const origin = { lat: first.coords.latitude, lng: first.coords.longitude, accuracy: first.coords.accuracy };
        setPos(origin);
        const r = await call<{ status: RouteStatus; message?: string; state: WorkerState | null }>({ type: 'start', profile, destination, origin, overlay, lang, matching: nav.matching, dynamicEta: nav.eta, historicalFactor: calFactor } as never);
        if (cancelled) return;
        if (r.status !== 'ROUTE_READY' || !r.state) { setError(navStatusText(r.status)); setPhase('error'); return; }
        apply(r.state); setPhase('ready'); started.current = true;
        watch = navigator.geolocation.watchPosition(async p => {
          const obs = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: p.timestamp || Date.now(), speed: p.coords.speed, heading: p.coords.heading };
          setPos({ lat: obs.lat, lng: obs.lng, accuracy: obs.accuracy });
          try { apply(await call<WorkerState>({ type: 'gps', obs } as never)); } catch { /* keep the last state */ }
        }, () => setInfo(t('GPS signali yoʻq — oxirgi maʼlum holat koʻrsatilmoqda')), { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
        timer = window.setInterval(async () => { try { apply(await call<WorkerState | null>({ type: 'tick' } as never)); } catch { /* ignore */ } }, 5000);
      } catch (e) {
        const geo = typeof (e as GeolocationPositionError)?.code === 'number' && !(e instanceof Error) ? (e as GeolocationPositionError).code : 0;
        const code = geo === 1 ? 'GPS_DENIED' : geo ? 'NO_GPS' : String((e as Error)?.message || e);
        setErrorCode(code);
        setError(code === 'GPS_DENIED' ? t('Joylashuvga ruxsat berilmagan yoki GPS yoʻq') : navStatusText(code)); setPhase('error');
      }
    })();
    return () => { cancelled = true; setLiveProgress(orderId, null); if (watch != null) navigator.geolocation.clearWatch(watch); window.clearInterval(timer); if (started.current) void call({ type: 'stop' } as never).catch(() => undefined); if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); };
  }, [orderId, destination.lat, destination.lng, profile, leg]);

  const toggleVoice = () => { const next = !voice; setVoice(next); try { localStorage.setItem(VOICE_KEY, next ? '1' : '0'); } catch { /* */ } if (!next && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); };
  const switchLang = (l: Lang) => { setLang(l); try { localStorage.setItem(NAV_LANG_KEY, l); } catch { /* */ } };
  const sendReport = async (kind: string) => {
    if (!pos) { setReportMsg(t('Joylashuv nomaʼlum — xabar yuborilmadi')); return; }
    try { await request('/courier/nav/reports', { method: 'POST', body: JSON.stringify({ lat: pos.lat, lng: pos.lng, kind, note: reportNote.trim() }) }); setReportMsg(t('Xabar yuborildi. Administrator tasdiqlagach marshrutlarda hisobga olinadi.')); setReporting(false); setReportNote(''); }
    catch (e) { setReportMsg((e as Error).message || t('Xabar yuborilmadi')); }
  };

  const markers: MapMarker[] = [{ ...destination, kind: leg === 'to_store' ? 'store' : 'destination', title: leg === 'to_store' ? t('Doʻkon') : t('Mijoz') }];
  if (pos) markers.push({ lat: pos.lat, lng: pos.lng, kind: 'courier', title: t('Siz') });
  const eta = state?.eta ? etaText(state.eta, lang) : null;
  const voiceMissing = voice && !voiceFor(lang);
  const gpsLabel = state?.status === 'gps_stale' ? t('GPS yangilanmayapti') : state?.status === 'gps_poor' ? t('GPS aniqligi past (±{0} m)', Math.round(pos?.accuracy ?? 0)) : state?.status === 'waiting_gps' ? t('GPS kutilmoqda') : '';
  return <div className="nav-screen" role="region" aria-label={t('Navigatsiya')}>
    <header className="nav-top glass">
      <button type="button" className="icon-btn" aria-label={t('Navigatsiyani yopish')} onClick={onClose}><Icon name="close" /></button>
      <div><strong>{leg === 'to_store' ? t('Doʻkonga') : t('Mijozga')}</strong><span className="t-caption">{t(PROFILE_LABEL[profile])} · {t('qurilmada hisoblangan marshrut')}</span></div>
      <button type="button" className={`icon-btn${voice ? ' on' : ''}`} aria-pressed={voice} aria-label={voice ? t('Ovozni oʻchirish') : t('Ovozli yoʻriqnoma')} onClick={toggleVoice}><Icon name="bell" size={20} /></button>
    </header>
    {phase === 'loading' && <div className="nav-card" role="status"><span className="spinner" /> {t('Marshrut hisoblanmoqda…')}</div>}
    {phase === 'error' && <div className="banner banner-error" role="alert" data-code={errorCode}><Icon name="alert" size={20} /><div>{error}<div className="banner-actions"><button type="button" className="btn btn-sm btn-secondary" onClick={onClose}>{t('Yopish')}</button></div></div></div>}
    {phase === 'ready' && state && <>
      <div className={`nav-card maneuver ${state.status}`} aria-live="polite">
        {state.status === 'arrived' ? <><span className="nav-arrow" aria-hidden="true">⚑</span><div><strong>{t('Manzilga yetdingiz')}</strong><span className="t-caption">{t('Bosqichni ilovada oʻzingiz tasdiqlang')}</span></div></>
          : state.next ? <><span className="nav-arrow" aria-hidden="true">{MANEUVER_ICON[state.next.type] || '↑'}</span><div><strong className="num">{state.distanceToNextM != null ? formatDistance(state.distanceToNextM) : ''}</strong><span>{maneuverText(state.next, lang)}</span></div></>
          : <span>{t('Toʻgʻriga yuring')}</span>}
      </div>
      {state.status === 'recalculating' && <p className="nav-note" role="status">{t('Yoʻldan chiqdingiz — marshrut qayta hisoblandi')}</p>}
      {state.status === 'unavailable' && <p className="nav-note bad" role="alert">{navStatusText(state.routeStatus)}</p>}
      {gpsLabel && <p className="nav-note warn" role="status">{gpsLabel}</p>}
      {state.finalWalkM ? <p className="nav-note" role="note">{t('Oxirgi {0} piyoda (transport kira olmaydi)', formatDistance(state.finalWalkM))}</p> : null}
    </>}
    <div className="map-card nav-map"><MapView apiKey={mapsKey} markers={markers} route={geometry ? geometry.map(([la, ln]) => [ln, la] as [number, number]) : null} fit className="tall" /></div>
    {phase === 'ready' && state && <div className="nav-card eta">
      <div><strong className="num">{formatDistance(state.remainingM)}</strong><span className="t-caption">{t('qoldi')}</span></div>
      {eta && <div><strong>{eta.headline}</strong><span className="t-caption">{eta.arrival}</span></div>}
      {eta?.note && <p className="t-caption">{eta.note}</p>}
    </div>}
    {info && <p className="t-caption nav-info">{info}</p>}
    {voiceMissing && <p className="t-caption nav-info">{t('Bu qurilmada tanlangan tilda ovoz yoʻq — yoʻriqnoma faqat matnda')}</p>}
    <div className="nav-actions">
      <div className="seg" role="group" aria-label={t('Yoʻriqnoma tili')}>{(['uz', 'ru'] as Lang[]).map(l => <button key={l} type="button" className={lang === l ? 'active' : ''} aria-pressed={lang === l} onClick={() => switchLang(l)}>{l === 'uz' ? 'Oʻzb' : 'Рус'}</button>)}</div>
      {nav.closures && <button type="button" className="btn btn-secondary" onClick={() => { setReporting(r => !r); setReportMsg(''); }}><Icon name="alert" size={18} />{t('Yoʻl muammosi')}</button>}
    </div>
    {reporting && <div className="panel nav-report"><p className="t-caption">{t('Joriy joylashuvingiz bilan yuboriladi. Administrator tasdiqlamaguncha marshrutlarga taʼsir qilmaydi.')}</p>
      <input className="input" maxLength={200} value={reportNote} onChange={e => setReportNote(e.target.value)} placeholder={t('Izoh (ixtiyoriy)')} aria-label={t('Izoh')} />
      <div className="chips">{([['closed', 'Yoʻl yopiq'], ['construction', 'Taʼmirlash'], ['flood', 'Suv bosgan'], ['accident', 'Avariya'], ['wrong_oneway', 'Bir tomonlama emas/notoʻgʻri'], ['no_entry', 'Kirish taqiqlangan']] as const).map(([k, label]) => <button key={k} type="button" className="chip" onClick={() => void sendReport(k)}>{t(label)}</button>)}</div>
    </div>}
    {reportMsg && <p className="t-caption" role="status">{reportMsg}</p>}
  </div>;
}
