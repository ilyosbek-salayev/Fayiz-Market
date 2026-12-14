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
import type { WorkerIn, WorkerOut, WorkerState } from './nav-worker';
import { maneuverText, type Lang, type Maneuver } from '../../shared/src/nav/maneuvers';
import { etaText } from '../../shared/src/nav/eta';
import type { Overlay } from '../../shared/src/nav/overlay';
import type { Profile } from '../../shared/src/nav/profiles';
import type { RouteStatus } from '../../shared/src/nav/router';
import { ROUTE_SYNC_VERSION, type RouteSync } from '../../shared/src/nav/routesync';

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

// ---------- worker client ----------
let worker: Worker | null = null; let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
function call<T>(msg: Omit<WorkerIn, 'id'> & { type: WorkerIn['type'] }, transfer: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./nav-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerOut>) => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.ok ? p.resolve(e.data.result) : p.reject(new Error(e.data.error)); };
    worker.onerror = () => { pending.forEach(p => p.reject(new Error('ROUTE_CALCULATION_FAILED'))); pending.clear(); worker = null; };
  }
  const id = ++seq;
  return new Promise<T>((resolve, reject) => { pending.set(id, { resolve: resolve as (v: unknown) => void, reject }); worker!.postMessage({ ...msg, id }, transfer); });
}

/** Loads the region graph into the worker: offline package first (checksummed at download), else /maps/v1. */
export async function loadGraph(near?: LatLng | null): Promise<{ region: RegionInfo; source: 'offline' | 'network'; ms: number }> {
  const manifest = await loadManifest();
  const region = regionFor(manifest, near);
  if (!region.graph) throw new Error('GRAPH_UNAVAILABLE');
  const g = region.graph;
  const st = await packageState(region.id);
  let blob = st?.version === region.version && st.files[g.path]?.sha256 === g.sha256 ? await offlineFile(region.id, region.version, g.path) : null;
  const source = blob ? 'offline' : 'network';
  if (!blob) {
    const base = mapsBaseUrl(); if (!base) throw new Error('GRAPH_UNAVAILABLE');
    const res = await fetch(`${base}/${g.path.split('/').map(encodeURIComponent).join('/')}`);
    if (!res.ok) throw new Error(res.status === 404 ? 'GRAPH_UNAVAILABLE' : 'NETWORK');
    blob = await res.blob();
  }
  const buf = await blob.arrayBuffer();
  if (source === 'network') {
    const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
    if (sum !== g.sha256) throw new Error('GRAPH_VERSION_MISMATCH');
  }
  const r = await call<{ ms?: number }>({ type: 'load', sha256: g.sha256, gz: buf } as never, [buf]);
  return { region, source, ms: r.ms ?? 0 };
}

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

type Props = { request: Request; orderId: number; destination: LatLng; leg: 'to_store' | 'to_customer'; profile: Profile; onClose: () => void; onReport?: () => void; mapsKey?: string };

/** Full-screen in-app navigation for one delivery leg. */
export function NavigationScreen({ request, orderId, destination, leg, profile, onClose, mapsKey }: Props) {
  const maps = useMapsConfig(), nav = maps.navigation!;
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState(''); const [errorCode, setErrorCode] = useState(''); const [info, setInfo] = useState('');
  const [state, setState] = useState<WorkerState | null>(null);
  const [geometry, setGeometry] = useState<[number, number][] | null>(null);
  const [pos, setPos] = useState<(LatLng & { accuracy: number }) | null>(null);
  const [lang, setLang] = useState<Lang>(savedLang);
  const [voice, setVoice] = useState(() => { try { return localStorage.getItem(VOICE_KEY) === '1'; } catch { return false; } });
  const [reporting, setReporting] = useState(false); const [reportNote, setReportNote] = useState(''); const [reportMsg, setReportMsg] = useState('');
  const meta = useRef<{ graphVersion: string; mapVersion: string; overlayVersion: string; routeId: string; syncVersion: number; lastSync: number; lastEtaAt: number; spoken: string }>({ graphVersion: '', mapVersion: '', overlayVersion: '0', routeId: `o${orderId}-${Date.now().toString(36)}`, syncVersion: 0, lastSync: 0, lastEtaAt: 0, spoken: '' });
  const started = useRef(false);

  // Route sync: a new route version, a status change or ≥60 s with a moved ETA → one small POST. Never order status.
  const sync = async (st: WorkerState, polyline: string | null) => {
    if (!nav.routeSync) return;
    const m = meta.current, now = Date.now();
    const status: RouteSync['status'] = st.status === 'arrived' ? 'ARRIVED' : st.status === 'unavailable' ? 'UNAVAILABLE' : st.recalculated ? 'RECALCULATING' : 'ROUTE_READY';
    const etaAt = st.eta ? st.eta.arrivalAt : now + (st.durationS ?? 0) * 1000;
    const changed = !!polyline || Math.abs(etaAt - m.lastEtaAt) > 60_000;
    if (!polyline && (now - m.lastSync < 60_000 || !changed) && status === 'ROUTE_READY') return;
    if (status === 'ROUTE_READY' && !lastPolyline.current) return;
    m.syncVersion++; m.lastSync = now; m.lastEtaAt = etaAt;
    const body: RouteSync = { v: ROUTE_SYNC_VERSION, routeId: m.routeId, version: m.syncVersion, profile, leg, mapVersion: m.mapVersion, graphVersion: m.graphVersion, overlayVersion: m.overlayVersion,
      polyline: lastPolyline.current || '', distanceM: lastDistance.current, durationS: Math.round(st.eta?.remainingS ?? st.durationS ?? 0), etaAt: new Date(etaAt).toISOString(),
      etaLowS: st.eta?.lowS ?? 0, etaHighS: st.eta?.highS ?? 0, confidence: st.eta?.confidence ?? 'low', createdAt: new Date().toISOString(), observedAt: st.gps.last ? new Date(st.gps.last.at).toISOString() : null, status };
    try { await request(`/courier/deliveries/${orderId}/route-sync`, { method: 'POST', body: JSON.stringify(body) }); } catch { /* best effort — the courier's navigation continues */ }
  };
  const lastPolyline = useRef<string | null>(null), lastDistance = useRef(0);

  const apply = (st: WorkerState | null) => {
    if (!st) return;
    if (st.geometry) { setGeometry(st.geometry); lastPolyline.current = st.polyline; lastDistance.current = st.distanceM ?? 0; }
    setState(st);
    void sync(st, st.polyline);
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
        if (nav.closures) { try { overlay = await request<Overlay>('/courier/nav/overlay'); meta.current.overlayVersion = String(overlay.version); } catch { notes.push(t('Yopiq yoʻllar roʻyxati olinmadi — marshrut ularsiz hisoblandi')); } }
        setInfo(notes.join(' · '));
        if (cancelled) return;
        if (!navigator.geolocation) throw new Error('NO_GPS');
        const first = await new Promise<GeolocationPosition>((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }));
        const origin = { lat: first.coords.latitude, lng: first.coords.longitude, accuracy: first.coords.accuracy };
        setPos(origin);
        const r = await call<{ status: RouteStatus; message?: string; state: WorkerState | null }>({ type: 'start', profile, destination, origin, overlay, lang, matching: nav.matching, dynamicEta: nav.eta } as never);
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
    return () => { cancelled = true; if (watch != null) navigator.geolocation.clearWatch(watch); window.clearInterval(timer); if (started.current) void call({ type: 'stop' } as never).catch(() => undefined); if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); };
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
