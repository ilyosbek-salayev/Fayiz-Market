// Interactive maps for the WebView/desktop apps.
//  • Fayz Map Engine V1 (V2.0 Phase 05, flag `map_engine`): MapLibre GL + our own regional vector tiles, fonts,
//    sprite and styles served from /maps/v1 (or the offline package on the device). In this mode nothing is fetched
//    from a third-party map service and there is no silent fallback to one — a failure is shown honestly.
//  • Legacy default: MapLibre GL + OpenFreeMap vector tiles — free, no API key, no billing (© OpenStreetMap contributors).
//  • Optional: Google Maps JavaScript API when the owner enters a restricted browser key (adds reverse geocoding).
//  • If neither can draw (no WebGL, offline, provider error) the component degrades to an honest, clearly labelled
//    list of coordinates with links — no fake map is ever drawn.
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import mapWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { cachedBrand, isDarkTheme, markSource } from './brand';
import { lang, t } from './i18n';
import { Archive, decompress } from '../../shared/src/pmtiles';
import { buildMapStyle } from './map-style';
import { anyOfflineFile, offlineFile, packageState, type Manifest, type RegionInfo } from './map-offline';
import { reverseLookup, type Precision } from './map-search';
import { cameraMove, type CameraMove } from './map-camera';

declare global { interface Window { google?: any; __fayzMapsReady?: () => void } }
export type LatLng = { lat: number; lng: number };
export type MapMarker = LatLng & { kind: 'destination' | 'courier' | 'store' | 'user'; title: string };
/** Road geometry from the routing API, as [lng, lat] pairs. */
export type RouteLine = [number, number][];
export type MapProvider = 'google' | 'openfreemap' | 'fayz';
/** Tashkent centre — only the initial view when nothing better is known. */
export const DEFAULT_CENTER: LatLng = { lat: 41.3111, lng: 69.2797 };
export const OPENFREEMAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';

// ---------- Fayz Map Engine configuration (from /storefront.maps) ----------
export type NavigationConfig = { enabled: boolean; offline: boolean; matching: boolean; eta: boolean; closures: boolean; routeSync: boolean };
export const NAV_OFF: NavigationConfig = { enabled: false, offline: false, matching: false, eta: false, closures: false, routeSync: false };
export type LiveConfig = { enabled: boolean; background: boolean; dispatcher: boolean; multiStop: boolean; entrance: boolean; overlayCache: boolean; calibration: boolean; notifications: boolean };
export const LIVE_OFF: LiveConfig = { enabled: false, background: false, dispatcher: false, multiStop: false, entrance: false, overlayCache: false, calibration: false, notifications: false };
export type MapsConfig = { engine: 'fayz' | 'legacy'; base: string | null; offline: boolean; search: boolean; deliveryAreaKm: number | null; navigation?: NavigationConfig; live?: LiveConfig };
let mapsConfig: MapsConfig & { origin: string; navigation: NavigationConfig; live: LiveConfig } = { engine: 'legacy', base: null, offline: false, search: false, deliveryAreaKm: null, navigation: NAV_OFF, live: LIVE_OFF, origin: '' };
const mapListeners = new Set<() => void>();
/** Called by the apps once /storefront arrives. `origin` is the API origin (the apps may run from a file/asset URL). */
export function configureMaps(origin: string, config?: Partial<MapsConfig> | null) {
  // Older API builds send no `navigation`: navigation stays off (never assumed on). It also needs the Fayz engine.
  const next = { ...mapsConfig, engine: 'legacy' as const, base: null, offline: false, search: false, deliveryAreaKm: null, ...(config || {}), origin };
  next.navigation = next.engine === 'fayz' && config?.navigation?.enabled ? { ...NAV_OFF, ...config.navigation } : NAV_OFF;
  // Live delivery needs the independent navigation stack; an older API (no `live`) keeps it off.
  next.live = { ...LIVE_OFF, ...(config?.live || {}) };
  if (!next.navigation.enabled || !config?.live?.enabled) next.live = { ...LIVE_OFF, dispatcher: !!config?.live?.dispatcher, notifications: !!config?.live?.notifications };
  if (JSON.stringify(next) === JSON.stringify(mapsConfig)) return;
  mapsConfig = next; manifestPromise = null; mapListeners.forEach(l => l());
}
export function useMapsConfig() {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force(n => n + 1); mapListeners.add(l); return () => { mapListeners.delete(l); }; }, []);
  return mapsConfig;
}
export const mapsBaseUrl = () => mapsConfig.engine === 'fayz' && mapsConfig.base ? `${mapsConfig.origin}${mapsConfig.base}` : null;
let manifestPromise: Promise<Manifest> | null = null;
const MANIFEST_KEY = 'fayz_map_manifest_v1';
/** The map manifest; the last good copy is kept so a downloaded region opens without internet. */
export function loadManifest(): Promise<Manifest> {
  const base = mapsBaseUrl();
  if (!base) return Promise.reject(new Error(t('Mustaqil xarita yoqilmagan')));
  if (!manifestPromise) manifestPromise = fetch(`${base}/manifest.json`).then(r => { if (!r.ok) throw new Error(t('Xarita maʼlumoti olinmadi ({0})', r.status)); return r.json() as Promise<Manifest>; })
    .then(m => { try { localStorage.setItem(MANIFEST_KEY, JSON.stringify(m)); } catch { /* full */ } return m; })
    .catch(e => { manifestPromise = null; const saved = localStorage.getItem(MANIFEST_KEY); if (saved) return JSON.parse(saved) as Manifest; throw e; });
  return manifestPromise;
}
export function regionFor(m: Manifest, p?: LatLng | null): RegionInfo {
  return (p && m.regions.find(r => p.lng >= r.bounds[0] && p.lng <= r.bounds[2] && p.lat >= r.bounds[1] && p.lat <= r.bounds[3])) || m.regions[0];
}
/** True when the point lies inside a region the map package covers (outside it the map is empty, not broken). */
export const insideRegion = (m: Manifest, p: LatLng) => m.regions.some(r => p.lng >= r.bounds[0] && p.lng <= r.bounds[2] && p.lat >= r.bounds[1] && p.lat <= r.bounds[3]);

// One protocol for every map file: the offline package on the device first, then our own server. Nothing else.
const archives = new Map<string, Promise<Archive | null>>();
function offlineArchive(region: string, version: string, path: string) {
  const key = `${region}@${version}`;
  let hit = archives.get(key);
  if (!hit) {
    hit = (async () => {
      const st = await packageState(region);
      if (!st || st.status !== 'ready' || st.version !== version) return null;
      const blob = await offlineFile(region, version, path);
      return blob ? Archive.open((o, l) => blob.slice(o, o + l).arrayBuffer()) : null;
    })();
    archives.set(key, hit);
  }
  return hit;
}
/** Forget opened offline archives (after a package was downloaded or removed). */
export const resetOfflineMaps = () => archives.clear();
let protocolReady = false;
function registerFayzProtocol(ml: any) {
  if (protocolReady) return; protocolReady = true;
  ml.addProtocol('fayzmap', async (params: { url: string }, abort: AbortController) => {
    const base = mapsBaseUrl(); const rest = decodeURIComponent(params.url.slice('fayzmap://'.length));
    const net = async (path: string) => { if (!base) throw new Error('map disabled'); const r = await fetch(`${base}/${path.split('/').map(encodeURIComponent).join('/')}`, { signal: abort.signal }); if (r.status === 204) return null; if (!r.ok) throw new Error(`${r.status}`); return r; };
    if (rest.startsWith('tile/')) {
      const [, region, version, z, x, y] = rest.split('/');
      const m = await loadManifest().catch(() => null); const info = m?.regions.find(r => r.id === region && r.version === version);
      const local = info ? await offlineArchive(region, version, info.tiles.archive) : null;
      if (local) { const raw = await local.tile(+z, +x, +y); return { data: raw ? await decompress(raw, local.header.tileCompression) : new ArrayBuffer(0) }; }
      const r = await net(`tiles/${region}/${version}/${z}/${x}/${y}.mvt`);
      return { data: r ? await r.arrayBuffer() : new ArrayBuffer(0) };
    }
    const local = await anyOfflineFile(rest);
    if (rest.endsWith('.json')) return { data: JSON.parse(local ? await local.text() : await (await net(rest))!.text()) };
    return { data: local ? await local.arrayBuffer() : await (await net(rest))!.arrayBuffer() };
  });
}

let loading: Promise<any> | null = null;
export function loadGoogleMaps(key: string): Promise<any> {
  if (window.google?.maps) return Promise.resolve(window.google);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    window.__fayzMapsReady = () => resolve(window.google);
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&language=uz&region=UZ&callback=__fayzMapsReady`;
    script.async = true;
    script.onerror = () => { loading = null; reject(new Error(t('Google Maps yuklanmadi'))); };
    document.head.appendChild(script);
    setTimeout(() => { if (!window.google?.maps) { loading = null; reject(new Error(t('Google Maps javob bermadi'))); } }, 15000);
  });
  return loading;
}

/** MapLibre is code-split: it is downloaded only when a map is actually shown. */
let maplibre: Promise<any> | null = null;
function loadMapLibre(): Promise<any> {
  if (!maplibre) maplibre = Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]).then(([m]) => { const ml = (m as any).default ?? m; ml.setWorkerUrl(mapWorkerUrl); return ml; }).catch(e => { maplibre = null; throw e; });
  return maplibre;
}
export function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

export const mapsLink = (p: LatLng) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
export const directionsLink = (to: LatLng, from?: LatLng | null) => `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from.lat},${from.lng}` : ''}&destination=${to.lat},${to.lng}&travelmode=driving`;
export const formatCoords = (p: LatLng) => `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;

const colors = { destination: '#E5484D', courier: '#2F6FEB', store: '#1E1E1E', user: '#2F6FEB' };
const ROUTE_COLOR = '#2F6FEB';
const storeIcon = () => markSource(cachedBrand(), isDarkTheme());
/** Straight-line distance in metres — only ever shown labelled as such, never drawn as a road. */
export function distanceMeters(a: LatLng, b: LatLng) {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const formatDistance = (m: number) => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',')} km`;
export const formatDuration = (s: number) => s < 3600 ? t('{0} daqiqa', Math.max(1, Math.round(s / 60))) : t('{0} soat {1} daqiqa', Math.floor(s / 3600), Math.round((s % 3600) / 60));

/** Common surface both providers implement, so markers/fit/picker logic is written once. */
type Engine = { setMarkers(m: MapMarker[], camera: CameraMove, route: RouteLine | null): void; panTo(p: LatLng): void; destroy(): void };

type PickerMove = (p: LatLng, source: 'pan' | 'center') => void;
function isPanKey(e?: Event) {
  return e instanceof KeyboardEvent && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.startsWith('Arrow');
}

async function googleEngine(el: HTMLElement, key: string, center: LatLng | null | undefined, picker: boolean, onMove: PickerMove, onAddress?: (a: string) => void): Promise<Engine> {
  const google = await loadGoogleMaps(key);
  const map = new google.maps.Map(el, { center: center || DEFAULT_CENTER, zoom: center ? 16 : 12, disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', clickableIcons: false });
  let drawn: any[] = []; let timer: number | undefined; let line: any = null;
  const geocode = (p: LatLng) => {
    if (onAddress) { window.clearTimeout(timer); timer = window.setTimeout(() => new google.maps.Geocoder().geocode({ location: p }).then((r: any) => onAddress(r.results?.[0]?.formatted_address || '')).catch(() => onAddress('')), 700); }
  };
  let panStart: ReturnType<typeof map.getCenter> | undefined;
  const keydown = (e: KeyboardEvent) => { if (isPanKey(e)) panStart = map.getCenter(); };
  if (picker) {
    el.addEventListener('keydown', keydown, true);
    map.addListener('dragstart', () => { panStart = map.getCenter(); });
    map.addListener('zoom_changed', () => { panStart = undefined; });
    map.addListener('idle', () => {
      const from = panStart; panStart = undefined;
      const c = map.getCenter();
      if (!from || from.equals(c)) return;
      const p = { lat: c.lat(), lng: c.lng() };
      onMove(p, 'pan'); geocode(p);
    });
  }
  return {
    setMarkers(markers, camera, route) {
      drawn.forEach(m => m.setMap(null)); line?.setMap(null); line = null;
      if (route?.length) line = new google.maps.Polyline({ map, path: route.map(([lng, lat]) => ({ lat, lng })), strokeColor: ROUTE_COLOR, strokeOpacity: 0.9, strokeWeight: 6 });
      drawn = markers.map(m => new google.maps.Marker({ map, position: m, title: m.title, icon: m.kind === 'store' ? { url: storeIcon(), scaledSize: new google.maps.Size(40, 40), anchor: new google.maps.Point(20, 20) } : { path: google.maps.SymbolPath.CIRCLE, scale: m.kind === 'courier' ? 9 : 8, fillColor: colors[m.kind], fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 } }));
      const points: LatLng[] = [...markers, ...(route || []).map(([lng, lat]) => ({ lat, lng }))];
      if (camera === 'fit') { const b = new google.maps.LatLngBounds(); points.forEach(p => b.extend(p)); map.fitBounds(b, 56); }
      else if (camera === 'center' && markers[0]) map.setCenter(markers[0]);
    },
    panTo: p => { panStart = undefined; map.panTo(p); geocode(p); },
    destroy: () => { el.removeEventListener('keydown', keydown, true); window.clearTimeout(timer); drawn.forEach(m => m.setMap(null)); line?.setMap(null); },
  };
}

async function openFreeMapEngine(el: HTMLElement, center: LatLng | null | undefined, picker: boolean, onMove: PickerMove, independent = false): Promise<Engine> {
  if (!webglAvailable()) throw new Error(t('Bu qurilmada WebGL yoʻq — xarita chizilmaydi'));
  const ml = await loadMapLibre();
  let style: unknown = OPENFREEMAP_STYLE, start = center || DEFAULT_CENTER;
  if (independent) {
    registerFayzProtocol(ml);
    const manifest = await loadManifest(), region = regionFor(manifest, center);
    if (!center) start = { lat: region.center[1], lng: region.center[0] };
    style = buildMapStyle(isDarkTheme() ? 'dark' : 'light', { tiles: `fayzmap://tile/${region.id}/${region.version}/{z}/{x}/{y}`, glyphs: 'fayzmap://fonts/{fontstack}/{range}.pbf', sprite: 'fayzmap://sprite/sprite', bounds: region.bounds, minzoom: region.minzoom, maxzoom: region.maxzoom }, lang());
  }
  const map = new ml.Map({ container: el, style, center: [start.lng, start.lat], zoom: center ? 16 : independent ? 12 : 12, maxZoom: 19, attributionControl: { compact: !independent }, dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: false, fadeDuration: 0 });
  map.touchZoomRotate.disableRotation();
  map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error(t('Xarita serveri javob bermadi'))), 20000);
    map.once('load', () => { window.clearTimeout(timeout); resolve(); });
    map.on('error', (e: any) => { if (!map.loaded() && !map.isStyleLoaded()) { window.clearTimeout(timeout); reject(new Error(e?.error?.message || t('Xarita yuklanmadi'))); } });
  }).catch(e => { map.remove(); throw e; });
  // Prefer Uzbek, then Latin-script names; OSM local names are often Russian/Cyrillic in Tashkent. (The Fayz styles
  // already choose the label language.)
  if (!independent) for (const layer of map.getStyle().layers || []) {
    if (layer.type !== 'symbol') continue;
    const field = map.getLayoutProperty(layer.id, 'text-field');
    if (field && JSON.stringify(field).includes('"name')) map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:uz'], ['get', 'name:latin'], ['get', 'name']]);
  }
  if (picker) {
    // Pinch can drag and zoom in the same gesture. Only a deliberate pan moves the pin.
    let dragged = false, zoomed = false;
    map.on('dragstart', () => { dragged = true; });
    map.on('zoomstart', () => { zoomed = true; });
    map.on('moveend', ({ originalEvent }: { originalEvent?: Event }) => {
      const pick = !zoomed && (dragged || isPanKey(originalEvent));
      dragged = zoomed = false;
      if (!pick) return;
      const c = map.getCenter();
      onMove({ lat: c.lat, lng: c.lng }, 'pan');
    });
  }
  let drawn: any[] = [];
  return {
    setMarkers(markers, camera, route) {
      drawn.forEach(m => m.remove());
      // Road geometry from the routing API only (never a straight line between the points).
      const data = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route || [] } };
      const source = map.getSource('fayz-route');
      if (source) source.setData(data);
      else if (route?.length) {
        map.addSource('fayz-route', { type: 'geojson', data });
        map.addLayer({ id: 'fayz-route-casing', type: 'line', source: 'fayz-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 9 } });
        map.addLayer({ id: 'fayz-route-line', type: 'line', source: 'fayz-route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ROUTE_COLOR, 'line-width': 5 } });
      }
      drawn = markers.map(m => {
        const dot = document.createElement('div');
        dot.className = `map-dot map-dot-${m.kind}`; dot.title = m.title; dot.setAttribute('aria-label', m.title); dot.setAttribute('role', 'img');
        if (m.kind === 'store') { const img = document.createElement('img'); img.src = storeIcon(); img.alt = ''; dot.appendChild(img); }
        else dot.style.background = colors[m.kind];
        return new ml.Marker({ element: dot }).setLngLat([m.lng, m.lat]).addTo(map);
      });
      const points: [number, number][] = [...markers.map(m => [m.lng, m.lat] as [number, number]), ...(route || [])];
      if (camera === 'fit') { const b = new ml.LngLatBounds(); points.forEach(p => b.extend(p)); map.fitBounds(b, { padding: 64, maxZoom: 16, duration: 0 }); }
      else if (camera === 'center' && markers[0]) map.jumpTo({ center: [markers[0].lng, markers[0].lat], zoom: Math.max(map.getZoom(), 15) });
    },
    panTo: p => { map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 16), duration: 400 }); onMove(p, 'center'); },
    destroy: () => map.remove(),
  };
}

/**
 * Map with markers. In picker mode the map moves under a fixed centre pin and `onPick` receives the centre
 * after a drag or keyboard pan. GPS, saved points and search results already belong to the caller.
 * Centering can look up their address without replacing them with the camera position.
 */
export function MapView({ apiKey, center, markers = [], route = null, picker, onPick, onAddress, fit, refit, className = '' }: { refit?: number; apiKey?: string; center?: LatLng | null; markers?: MapMarker[]; route?: RouteLine | null; picker?: boolean; onPick?: (p: LatLng) => void; onAddress?: (address: string, precision?: Precision) => void; fit?: boolean; className?: string }) {
  const maps = useMapsConfig(); const independent = maps.engine === 'fayz' && !!maps.base;
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const callbacks = useRef({ onPick, onAddress }); callbacks.current = { onPick, onAddress };
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [provider, setProvider] = useState<MapProvider>(independent ? 'fayz' : apiKey ? 'google' : 'openfreemap');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false; setState('loading');
    const el = box.current; if (!el) return;
    let lookup: number | undefined;
    const move: PickerMove = (p, source) => {
      if (source === 'pan') callbacks.current.onPick?.(p);
      // Independent mode: the address guess comes from the on-device OSM index (no geocoding API), with its precision.
      if (independent && maps.search && callbacks.current.onAddress) {
        window.clearTimeout(lookup);
        lookup = window.setTimeout(() => { void loadManifest().then(m => reverseLookup(mapsBaseUrl()!, regionFor(m, p), p.lat, p.lng)).then(r => { if (!cancelled) callbacks.current.onAddress?.(r?.text || '', r?.precision); }).catch(() => undefined); }, 450);
      }
    };
    const start = async () => {
      if (independent) { const e = await openFreeMapEngine(el, center, !!picker, move, true); if (!cancelled) setProvider('fayz'); return e; }
      if (apiKey) {
        try { const e = await googleEngine(el, apiKey, center, !!picker, move, a => callbacks.current.onAddress?.(a)); if (!cancelled) setProvider('google'); return e; }
        catch { el.replaceChildren(); /* a broken/restricted key falls back to the free map */ }
      }
      const e = await openFreeMapEngine(el, center, !!picker, move); if (!cancelled) setProvider('openfreemap'); return e;
    };
    start().then(e => { if (cancelled) { e.destroy(); return; } engine.current = e; setState('ready'); })
      .catch(() => { if (!cancelled) setState('failed'); });
    return () => { cancelled = true; window.clearTimeout(lookup); engine.current?.destroy(); engine.current = null; };
  }, [apiKey, independent, maps.base, retry]);

  useEffect(() => {
    if (!(state === 'ready' && center && picker)) return;
    engine.current?.panTo(center);
  }, [state, center?.lat, center?.lng]);
  // `refit` (optional counter): fit only on the first draw and when it changes (a «recenter» tap) — live markers then
  // move without pulling the camera away from where the user is looking. Without it the previous behaviour stays.
  const lastFit = useRef<number | null>(null);
  useEffect(() => {
    if (state !== 'ready') { lastFit.current = null; return; } // a new map engine starts with a first fit
    const camera = cameraMove({ fit, picker, refit, lastFit: lastFit.current, points: markers.length + (route?.length || 0) });
    if (refit !== undefined) lastFit.current = refit;
    engine.current?.setMarkers(markers, camera, route);
  }, [state, JSON.stringify(markers), route, refit]);

  if (state === 'failed') {
    // Every known point is listed with its own link, so courier and destination stay usable without a map.
    const points: { title: string; p: LatLng }[] = markers.length ? markers.map(m => ({ title: m.title, p: m })) : center ? [{ title: t('Tanlangan nuqta'), p: center }] : [];
    return <div className={`map-fallback ${className}`} role="note">
      <Icon name="map" size={26} stroke={1.6} />
      <strong>{t('Xarita yuklanmadi')}</strong>
      <span className="t-caption">{picker ? t('Manzilni aniqlab boʻlmadi. Qayta urinib koʻring yoki manzilni yozing.') : t('Internet aloqasini tekshirib, qayta urinib koʻring.')}</span>
      <button type="button" className="btn btn-sm btn-secondary" onClick={() => { setState('loading'); setRetry(n => n + 1); }}>{t('Qayta urinish')}</button>
      {points.length === 1 && <><span className="num map-coords">{formatCoords(points[0].p)}</span><a className="btn btn-sm btn-secondary" href={mapsLink(points[0].p)} target="_blank" rel="noopener"><Icon name="navigation" size={16} />{t('Google Maps’da ochish')}</a></>}
      {points.length > 1 && <ul className="map-points">{points.map((x, i) => <li key={i}><span>{x.title}</span><a className="num" href={mapsLink(x.p)} target="_blank" rel="noopener">{formatCoords(x.p)}</a></li>)}</ul>}
    </div>;
  }
  return <div className={`map-box ${className}`} data-provider={state === 'ready' ? provider : undefined}>
    <div ref={box} className="map-canvas" aria-label={t('Xarita')} role="application" />
    {state === 'loading' && <div className="map-loading"><span className="spinner" />{t('Xarita yuklanmoqda...')}</div>}
    {picker && <div className="map-pin" aria-hidden="true"><svg width="40" height="52" viewBox="0 0 40 52"><path d="M20 51s17-17.5 17-30A17 17 0 0 0 3 21c0 12.5 17 30 17 30z" fill="#E5484D" stroke="#fff" strokeWidth="3" /><circle cx="20" cy="21" r="6" fill="#fff" /></svg></div>}
  </div>;
}

/** One-shot device location through the WebView/browser geolocation permission. */
/** `maxAge` 0 forces a fresh fix (used when the customer taps "aniqlash" again after an inaccurate one). */
export function currentPosition(timeout = 15000, maxAge = 30000): Promise<LatLng & { accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error(t('Bu qurilmada joylashuvni aniqlab boʻlmaydi'))); return; }
    navigator.geolocation.getCurrentPosition(p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }), e => reject(new Error(e.code === 1 ? t('Joylashuvga ruxsat berilmadi. Pinni xaritada qoʻlda belgilang.') : e.code === 3 ? t('Joylashuv aniqlanmadi (vaqt tugadi). Qayta urinib koʻring.') : t('Joylashuv aniqlanmadi. GPS yoqilganini tekshiring.'))), { enableHighAccuracy: true, timeout, maximumAge: maxAge });
  });
}
