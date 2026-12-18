import type { SessionStore } from './session-store';
// Customer storefront pieces: storefront config (cached for offline start), the customer's own location (one-shot,
// stored only on this phone), the home location strip and the full-screen "route to the store" map.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { MapView, currentPosition, directionsLink, distanceMeters, formatDistance, formatDuration, useMapsConfig, type LatLng, type MapMarker, type RouteLine } from '../../../packages/ui/src/maps';
import { routeOnDevice } from '../../../packages/ui/src/nav-client';
import { openExternal } from '../../../packages/ui/src/native';
import { useBackClose } from '../../../packages/ui/src/back';
import { storefrontFromSettings, type Storefront } from '../../../packages/ui/src/storefront';
import { t } from '../../../packages/ui/src/i18n';

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
const STOREFRONT_KEY = 'fayz_storefront_v1';
const USER_LOCATION_KEY = 'fayz_user_location_v1';
const read = <T,>(key: string, storage: SessionStore = localStorage): T | null => { try { return JSON.parse(storage.getItem(key) || 'null') as T | null; } catch { return null; } };

/** GET /storefront (or GET /settings on an older server), cached so the home screen renders offline. */
export function useStorefront(api: Api) {
  const [storefront, setStorefront] = useState<Storefront | null>(() => read<Storefront>(STOREFRONT_KEY));
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current) return; busy.current = true;
    const keep = (value: Storefront) => { setStorefront(value); try { localStorage.setItem(STOREFRONT_KEY, JSON.stringify(value)); } catch { /* storage full */ } };
    try { keep(await api<Storefront>('/storefront')); }
    catch { try { keep(storefrontFromSettings((await api<{ settings: Record<string, string> }>('/settings')).settings)); } catch { /* offline: keep the cached copy */ } }
    finally { busy.current = false; }
  }, [api]);
  useEffect(() => {
    void refresh();
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refresh]);
  return { storefront, refresh };
}

export type UserLocation = LatLng & { accuracy?: number; address?: string; source: 'gps' | 'manual'; at: number };
/** The customer's location — only when they ask for it, once, and kept only on this phone (no background tracking). */
export function useUserLocation(storage: SessionStore) {
  const [location, setLocation] = useState<UserLocation | null>(() => read<UserLocation>(USER_LOCATION_KEY, storage));
  const save = useCallback((value: UserLocation | null) => {
    setLocation(value);
    if (value) storage.setItem(USER_LOCATION_KEY, JSON.stringify(value)); else storage.removeItem(USER_LOCATION_KEY);
  }, []);
  return [location, save] as const;
}
export async function detectLocation(): Promise<UserLocation> {
  const p = await currentPosition();
  return { lat: p.lat, lng: p.lng, accuracy: p.accuracy, source: 'gps', at: Date.now() };
}
const shortCoords = (p: LatLng) => `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;

/** Two compact rows under the search field: where the store is, and where the customer is. */
export function LocationStrip({ storefront, user, address, locating, onStore, onUser }: { storefront: Storefront | null; user: UserLocation | null; address?: string; locating: boolean; onStore: () => void; onUser: () => void }) {
  const store = storefront?.store;
  const distance = user && store?.lat != null && store.lng != null ? distanceMeters(user, { lat: store.lat, lng: store.lng }) : null;
  return <div className="loc-strip">
    <button type="button" className="loc-row" onClick={onStore}>
      <span className="loc-ic" aria-hidden="true"><Icon name="store" size={20} /></span>
      <span className="loc-text"><small>{t('Doʻkon manzili')}</small><b>{store?.configured ? store.address || store.name : store ? t('Manzil hali kiritilmagan') : t('Yuklanmoqda...')}</b></span>
      <Icon name="chevron" size={18} />
    </button>
    <button type="button" className="loc-row" onClick={onUser} aria-busy={locating}>
      <span className="loc-ic loc-ic-user" aria-hidden="true">{locating ? <span className="spinner" /> : <Icon name="target" size={20} />}</span>
      <span className="loc-text"><small>{t('Sizning joylashuvingiz')}</small><b className={address || user ? '' : 'loc-action'}>{locating ? t('Aniqlanmoqda...') : address || (user ? user.address || shortCoords(user) : t('Aniqlash'))}</b></span>
      {distance != null && !locating ? <span className="loc-dist num" title={t('Toʻgʻri chiziq boʻyicha')}>~{formatDistance(distance)}</span> : <Icon name="chevron" size={18} />}
    </button>
  </div>;
}

type RouteResult = { coordinates: RouteLine; distanceMeters: number; durationSeconds: number; attribution: string; provider: string };
/**
 * Full-screen map: store pin, customer pin and — when a routing service is connected — the real road route with
 * distance and time. Closes with its back button, the Android Back key or Escape (history entry), keeping the
 * home screen (and its scroll position) mounted underneath.
 */
export function StoreScreen({ api, storefront, user, onUser, mapsKey, onClose }: { api: Api; storefront: Storefront | null; user: UserLocation | null; onUser: (l: UserLocation | null) => void; mapsKey?: string; onClose: () => void }) {
  const store = storefront?.store;
  const target = store?.lat != null && store.lng != null ? { lat: store.lat, lng: store.lng } : null;
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeState, setRouteState] = useState<'idle' | 'loading' | 'ready' | 'unavailable' | 'error'>('idle');
  const [routeError, setRouteError] = useState('');
  const [locating, setLocating] = useState(false); const [locError, setLocError] = useState('');
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const back = () => history.back();
  // Registered as a layer so Back closes the map even when it was opened above a sheet; it closes via its history entry.
  useBackClose(true, back);
  useEffect(() => {
    history.pushState({ fayz: 'store-map' }, '');
    const onPop = () => closeRef.current();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') history.back(); };
    window.addEventListener('popstate', onPop); window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, []);
  const mapsCfg = useMapsConfig(), independent = !!mapsCfg.navigation?.enabled;
  useEffect(() => {
    if (!target || !user) { setRoute(null); setRouteState('idle'); return; }
    // Phase 07: with independent navigation on, the road route is calculated on this device from the Fayz road graph
    // (no /store/route, no provider key). Unsupported coverage or no legal road is said honestly — never a guess.
    if (independent) {
      let cancelled = false; setRouteState('loading'); setRouteError('');
      void routeOnDevice(user, target, 'car').then(r => {
        if (cancelled) return;
        if (r.status === 'ROUTE_READY' && r.route) { setRoute({ coordinates: r.route.geometry.map(([la, ln]) => [ln, la] as [number, number]), distanceMeters: r.route.distanceM, durationSeconds: r.route.durationS, attribution: '© OpenStreetMap', provider: 'fayz' }); setRouteState('ready'); }
        else { setRoute(null); setRouteState('error'); setRouteError(r.status === 'OUTSIDE_COVERAGE' ? t('Joylashuvingiz xarita hududidan tashqarida — yoʻl hisoblanmadi') : r.status === 'NETWORK' || r.status === 'GRAPH_UNAVAILABLE' ? t('Yoʻl maʼlumoti yuklanmadi — internetni tekshiring') : t('Bu yerdan doʻkongacha avtomobil yoʻli topilmadi')); }
      }).catch(() => { if (!cancelled) { setRoute(null); setRouteState('error'); setRouteError(t('Marshrutni hisoblab boʻlmadi')); } });
      return () => { cancelled = true; };
    }
    if (!storefront?.routing.available) { setRoute(null); setRouteState('unavailable'); return; }
    let cancelled = false; setRouteState('loading'); setRouteError('');
    api<{ route: RouteResult }>('/store/route', { method: 'POST', body: JSON.stringify({ lat: user.lat, lng: user.lng }) })
      .then(r => { if (!cancelled) { setRoute(r.route); setRouteState('ready'); } })
      .catch(e => { if (cancelled) return; const message = friendlyError(e); setRoute(null); if (/ulanmagan/.test(message)) setRouteState('unavailable'); else { setRouteState('error'); setRouteError(message); } });
    return () => { cancelled = true; };
  }, [target?.lat, target?.lng, user?.lat, user?.lng, storefront?.routing.available, independent]);
  const locate = async () => {
    setLocating(true); setLocError('');
    try { onUser(await detectLocation()); } catch (e) { setLocError(friendlyError(e)); } finally { setLocating(false); }
  };
  // The map opens with the route right away when the customer already allowed location (no new prompt).
  useEffect(() => {
    if (user || !target) return;
    navigator.permissions?.query({ name: 'geolocation' as PermissionName }).then(s => { if (s.state === 'granted') void locate(); }).catch(() => undefined);
  }, []);
  const markers: MapMarker[] = [];
  if (target) markers.push({ ...target, kind: 'store', title: store!.name });
  if (user) markers.push({ lat: user.lat, lng: user.lng, kind: 'user', title: t('Siz') });
  const straight = target && user ? distanceMeters(user, target) : null;
  const android = !!(window as unknown as { FayzNative?: unknown }).FayzNative;
  return <div className="store-screen" role="dialog" aria-modal="true" aria-label={t('Doʻkonga yoʻl')}>
    <header className="store-top">
      <button type="button" className="icon-btn filled" onClick={back} aria-label={t('Orqaga')}><Icon name="back" /></button>
      <div className="store-top-title"><strong>{store?.name || t('Fayz Market')}</strong><span>{store?.address || t('Doʻkon manzili')}</span></div>
    </header>
    {!target ? <div className="store-empty">
      <div className="empty-icon"><Icon name="store" size={30} stroke={1.6} /></div>
      <h2 className="t-h2">{t('Doʻkon manzili hali kiritilmagan')}</h2>
      <p className="t-body t-muted">{t('Administrator manzilni kiritgach, xarita va yoʻl shu yerda koʻrinadi.')}</p>
      {store?.phone && <a className="btn btn-secondary" href={`tel:${store.phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={18} />{t('Doʻkonga qoʻngʻiroq')}</a>}
    </div> : <>
      <div className="store-map"><MapView apiKey={mapsKey} markers={markers} route={route?.coordinates ?? null} fit={markers.length > 1} center={target} className="full" /></div>
      <section className="store-card" aria-live="polite">
        {routeState === 'ready' && route && <div className="route-stats">
          <div><span className="t-caption">{t('Yoʻl boʻyicha masofa')}</span><strong className="num">{formatDistance(route.distanceMeters)}</strong></div>
          <div><span className="t-caption">{t('Taxminan (avtomobilda)')}</span><strong className="num">{formatDuration(route.durationSeconds)}</strong></div>
        </div>}
        {routeState === 'loading' && <p className="t-caption route-note"><span className="spinner" />{t('Marshrut hisoblanmoqda...')}</p>}
        {routeState === 'unavailable' && <div className="route-off"><Icon name="navigation" size={18} /><p className="t-caption">{t('Ilova ichida yoʻl chizigʻi doʻkon marshrut xizmatini ulaganidan keyin koʻrinadi (Admin → Integratsiyalar → Marshrut).')}{straight != null && <> {" "}{t('Hozircha toʻgʻri chiziq boʻyicha:')}{" "}<b className="num">~{formatDistance(straight)}</b>.</>} {" "}{t('Aniq yoʻlni «Yoʻlga chiqish» tugmasi Google Maps’da ochadi.')}</p></div>}
        {routeState === 'error' && <div className="banner banner-warning" role="alert"><Icon name="alert" size={20} /><div>{routeError}{t('. «Yoʻlga chiqish» baribir ishlaydi.')}</div></div>}
        {!user && !locating && <p className="t-caption route-note">{t('Joylashuvingizni aniqlasangiz, yoʻl va masofa koʻrsatiladi. Ruxsat bermasangiz ham manzil va navigatsiya ishlaydi.')}</p>}
        {locError && <div className="banner banner-warning" role="alert"><Icon name="alert" size={20} /><div>{locError}</div></div>}
        <div className="store-actions">
          <button type="button" className="btn btn-primary btn-lg" onClick={() => openExternal(directionsLink(target, user))}><Icon name="navigation" size={20} />{t('Yoʻlga chiqish')}</button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={locate} disabled={locating}>{locating ? <><span className="spinner" />{t('Aniqlanmoqda...')}</> : <><Icon name="target" size={20} />{user ? t('Qayta aniqlash') : t('Joylashuvimni aniqlash')}</>}</button>
        </div>
        <div className="store-links">
          {android && <button type="button" className="link-btn" onClick={() => openExternal(`geo:${target.lat},${target.lng}?q=${target.lat},${target.lng}(${encodeURIComponent(store!.name)})`)}><Icon name="map" size={16} />{t('Boshqa xarita ilovasida')}</button>}
          {store?.phone && <a className="link-btn" href={`tel:${store.phone.replace(/[^\d+]/g, '')}`}><Icon name="phone" size={16} />{t('Qoʻngʻiroq')}</a>}
          {user && <button type="button" className="link-btn" onClick={() => onUser(null)}><Icon name="close" size={16} />{t('Joylashuvni unutish')}</button>}
        </div>
        {route?.attribution && <p className="t-caption attribution">{t('Marshrut:')}{" "}{route.attribution}</p>}
      </section>
    </>}
  </div>;
}
