import type { SessionStore } from './session-store';
// One address picker for the home screen ("Sizning joylashuvingiz"), the profile and checkout:
// GPS, a map pin, a written address, entrance/floor/landmark details, and addresses saved on this phone.
// A GPS point is never used as a delivery point by itself: the customer confirms it, and a fix that is too
// inaccurate must be corrected on the map first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { MapView, currentPosition, distanceMeters, formatCoords, type LatLng } from '../../../packages/ui/src/maps';
import { MapSearchBox, precisionLabel } from '../../../packages/ui/src/map-ui';
import type { Precision } from '../../../packages/ui/src/map-search';
import { Field, Sheet, revealOnFocus } from './components';
import { t } from '../../../packages/ui/src/i18n';

// `confirmed`: a written-only address the customer confirmed in the picker (1.2.3+). The 1.2.2 build promoted the old
// profile text automatically and without it; such an entry is not shown as the home «location».
export type SavedAddress = { id: string; text: string; details: string; lat?: number; lng?: number; accuracy?: number; source: 'gps' | 'map' | 'text'; at: number; confirmed?: boolean };
type Store = { list: SavedAddress[]; currentId: string | null };
const KEY = 'fayz_addresses_v1';
/** GPS fixes worse than this (metres) must be corrected on the map before they can be confirmed. */
export const MAX_GPS_ERROR = 150;
const MAX_SAVED = 6;

const load = (storage: SessionStore): Store => { try { const s = JSON.parse(storage.getItem(KEY) || 'null') as Store | null; if (s && Array.isArray(s.list)) return s; } catch { /* corrupt */ } return { list: [], currentId: null }; };
const sameSpot = (a: SavedAddress, b: SavedAddress) => a.text.trim().toLowerCase() === b.text.trim().toLowerCase() && (a.lat == null || b.lat == null || distanceMeters(a as LatLng, b as LatLng) < 25);
function validPoint({lat, lng}: Partial<LatLng>) {
  return lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}
export const hasPoint = (a: SavedAddress | null | undefined): a is SavedAddress & LatLng =>
  !!a && a.source !== 'text' && validPoint(a) && (a.source !== 'gps' || a.accuracy == null || (a.accuracy >= 0 && a.accuracy <= MAX_GPS_ERROR));
export type LocationFix = LatLng & { accuracy: number };

function usableFix(fix: LocationFix) {
  if (!validPoint(fix) || !Number.isFinite(fix.accuracy) || fix.accuracy < 0)
    throw new Error(t('Joylashuv aniqlanmadi. GPS yoqilganini tekshiring.'));
  return fix;
}

/** An explicit tap can ask for permission. Merely entering checkout can only reuse an existing grant. */
export function useCheckoutLocation(active: boolean, onFix: (fix: LocationFix) => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const generation = useRef(0), attempted = useRef(false);
  const available = window.isSecureContext && !!navigator.geolocation;
  const cancel = useCallback(() => {
    ++generation.current;
    attempted.current = true;
    setBusy(false);
    setMessage('');
  }, []);
  const begin = () => { cancel(); attempted.current = false; };
  const locate = useCallback(async () => {
    if (!active) return;
    const id = ++generation.current;
    attempted.current = true;
    setBusy(true);
    setMessage('');
    try {
      // Call geolocation directly in the click handler, including on Safari without Permissions.query.
      const fix = usableFix(await currentPosition(20000, 0));
      if (id === generation.current) onFix(fix);
    } catch (e) {
      if (id === generation.current) setMessage(friendlyError(e));
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }, [active, onFix]);
  useEffect(() => {
    if (!active) { setBusy(false); setMessage(''); return; }
    const id = ++generation.current;
    if (!available) {
      setMessage(t('Bu qurilmada joylashuvni aniqlab boʻlmaydi'));
    } else if (!attempted.current) {
      void (async () => {
        try {
          const permission = await navigator.permissions?.query({ name: 'geolocation' });
          if (id !== generation.current || attempted.current) return;
          if (permission?.state === 'granted') void locate();
          else if (permission?.state === 'denied') setMessage(t('Joylashuvga ruxsat berilmadi. Pinni xaritada qoʻlda belgilang.'));
        } catch { /* Unsupported permission descriptors must never trigger a prompt. */ }
      })();
    }
    // Ignore late permission and GPS callbacks after pickup, sheet change or account switch.
    return () => { ++generation.current; };
  }, [active, available, locate]);
  return { begin, cancel, locate, available, busy, message };
}

/** Addresses kept only on this phone; `current` is the one checkout and the home screen use. */
export function useAddresses(storage: SessionStore) {
  // The 1.2.1 profile text is NOT promoted to a saved address: on a real phone it surfaced as the home «location»
  // («Data,»). It stays the checkout text, as before; addresses appear here only when the customer confirms one.
  const [store, setStore] = useState<Store>(() => load(storage));
  useEffect(() => { try { storage.setItem(KEY, JSON.stringify(store)); } catch { /* storage full */ } }, [store]);
  const save = useCallback((address: SavedAddress) => setStore(old => {
    const rest = old.list.filter(a => a.id !== address.id && !sameSpot(a, address));
    return { list: [address, ...rest].slice(0, MAX_SAVED), currentId: address.id };
  }), []);
  const remove = useCallback((id: string) => setStore(old => { const list = old.list.filter(a => a.id !== id); return { list, currentId: old.currentId === id ? list[0]?.id ?? null : old.currentId }; }), []);
  const current = store.list.find(a => a.id === store.currentId) ?? null;
  return { list: store.list, current, save, remove };
}

/** What to call an address on screen: its written form, or the map point when only a point was confirmed. */
export function addressTitle(a: SavedAddress) { return a.text || (hasPoint(a) ? t('Xaritada belgilangan nuqta · {0}', formatCoords(a)) : t('Manzil')); }
export function addressLine(a: SavedAddress) { return a.details ? `${addressTitle(a)} (${a.details})` : addressTitle(a); }

/**
 * The picker sheet. `autoLocate` starts GPS on open (the customer tapped "Joylashuvimni aniqlash").
 * If permission is refused, the map and the written address still work.
 */
export function AddressSheet({ apiKey, title = t('Manzil'), saved, initial, suggestion, webDelivery, autoLocate, onConfirm, onRemove, onClose, requireText = false, area = null }: { apiKey?: string; title?: string; saved: SavedAddress[]; initial: SavedAddress | null; suggestion?: LocationFix; webDelivery?: boolean; autoLocate?: boolean; onConfirm: (a: SavedAddress) => void; onRemove?: (id: string) => void; onClose: () => void; requireText?: boolean; area?: { center: LatLng; km: number } | null }) {
  // Independent map (Phase 05): how sure the address text is — from search or the on-device reverse lookup.
  const [precision, setPrecision] = useState<Precision | undefined>();
  const [center, setCenter] = useState<LatLng | null>(suggestion ?? (hasPoint(initial) ? { lat: initial.lat, lng: initial.lng } : null));
  const [point, setPoint] = useState<(LatLng & { accuracy?: number }) | null>(suggestion ?? (hasPoint(initial) ? { lat: initial.lat, lng: initial.lng, accuracy: initial.accuracy } : null));
  const [source, setSource] = useState<SavedAddress['source']>(suggestion ? 'gps' : initial?.source ?? 'map');
  const [text, setText] = useState(initial?.text || ''); const [details, setDetails] = useState(initial?.details || '');
  const typed = useRef(!!initial?.text); // a written address is never overwritten by the map's guess
  const fromSearch = useRef(false);
  const gpsFix = useRef<LocationFix | null>(suggestion ?? (source === 'gps' && hasPoint(initial) ? { lat: initial.lat, lng: initial.lng, accuracy: initial.accuracy ?? 0 } : null));
  const textInput = useRef<HTMLTextAreaElement>(null);
  const mapContainer = useRef<HTMLDivElement>(null);
  const [locating, setLocating] = useState(false); const [error, setError] = useState('');
  const attempt = useRef(0);
  const [textOnly, setTextOnly] = useState(false);
  function useText() {
    ++attempt.current;
    fromSearch.current = false;
    gpsFix.current = null;
    setLocating(false); setPoint(null); setCenter(null); setPrecision(undefined);
    setSource('text'); setTextOnly(true); setError('');
  }
  const locate = useCallback(async () => {
    const id = ++attempt.current;
    setLocating(true); setError('');
    try {
      // A second tap must not return the same cached (possibly inaccurate) reading.
      const p = usableFix(await currentPosition(20000, id > 1 || gpsFix.current ? 0 : 30000));
      if (id !== attempt.current) return;
      setTextOnly(false);
      if (fromSearch.current && !typed.current) setText('');
      fromSearch.current = false;
      gpsFix.current = p; setCenter({ lat: p.lat, lng: p.lng }); setPoint(p); setSource('gps');
    } catch (e) { if (id !== attempt.current) return; useText(); setError(t('{0} Xaritani surib nuqtani tanlang yoki manzilni yozing.', friendlyError(e))); }
    finally { if (id === attempt.current) setLocating(false); }
  }, []);
  useEffect(() => { if (autoLocate) void locate(); }, []);
  // The map reports its centre whenever it stops moving. Moving it away from the GPS fix makes it a map pick.
  const onPick = useCallback((p: LatLng) => {
    if (!validPoint(p)) return;
    if (fromSearch.current && !typed.current) setText('');
    fromSearch.current = false;
    ++attempt.current;
    setLocating(false); setError('');
    if (textOnly) setCenter(p);
    setTextOnly(false);
    const fix = gpsFix.current;
    if (fix && distanceMeters(fix, p) < 3) { setPoint(fix); setSource('gps'); return; }
    setPoint({ lat: p.lat, lng: p.lng }); setSource('map'); setPrecision(undefined);
  }, [textOnly]);
  const onAddress = useCallback((guess: string, how?: Precision) => { if (!typed.current && !fromSearch.current) { if (guess) setText(guess); setPrecision(guess ? how : undefined); } }, []);
  const outside = !!(area && point && distanceMeters(area.center, point) > area.km * 1000);
  const lowAccuracy = source === 'gps' && (point?.accuracy ?? 0) > MAX_GPS_ERROR;
  const textOk = !requireText || text.trim().length >= 5;
  const canConfirm = textOk && !lowAccuracy && (point != null || text.trim().length >= 5);
  const confirm = () => {
    if (!canConfirm) return;
    onConfirm({ id: initial?.id && sameSpot(initial, { ...initial, text, lat: point?.lat, lng: point?.lng }) ? initial.id : 'a' + Date.now().toString(36), text: text.trim(), details: details.trim(), ...(point ? { lat: point.lat, lng: point.lng, ...(source === 'gps' && point.accuracy ? { accuracy: point.accuracy } : {}) } : {}), source: point ? source : 'text', ...(point ? {} : { confirmed: true }), at: Date.now() });
  };
  const others = saved.filter(a => a.id !== initial?.id);
  return <Sheet title={title} onClose={onClose} footer={<>
    <button className="btn btn-primary btn-lg btn-block" disabled={!canConfirm} onClick={confirm}><Icon name="check" size={20} />{t('Shu joyni tasdiqlash')}</button>
    {!canConfirm && <p className="t-caption sheet-why">{lowAccuracy ? t('GPS aniqligi past (±{0} m). Xaritani surib, pinni aniq joyga qoʻying.', point?.accuracy) : t('Xaritada nuqtani belgilang yoki manzilni yozing (koʻcha, uy).')}</p>}
    <button className="btn btn-quiet btn-block" onClick={onClose}>{t('Bekor qilish')}</button>
  </>}>
    <div className="form-stack address-sheet">
      {others.length > 0 && <section className="saved-addresses" aria-label={t('Saqlangan manzillar')}>
        <h3 className="t-label">{t('Saqlangan manzillar')}</h3>
        <ul>{others.map(a => <li key={a.id}>
          <button type="button" className="saved-address" onClick={() => onConfirm({ ...a, at: Date.now() })}><Icon name={hasPoint(a) ? 'pin' : 'home'} size={18} /><span><b>{addressTitle(a)}</b>{a.details && <small>{a.details}</small>}</span></button>
          {onRemove && <button type="button" className="icon-btn" onClick={() => onRemove(a.id)} aria-label={t('{0} manzilini oʻchirish', addressTitle(a))}><Icon name="trash" size={17} /></button>}
        </li>)}</ul>
      </section>}
      <button type="button" className="btn btn-secondary btn-block" onClick={locate} disabled={locating}>{locating ? <><span className="spinner" />{t('Aniqlanmoqda...')}</> : <><Icon name="target" size={18} />{t('Joylashuvimni aniqlash (GPS)')}</>}</button>
      {error && <div className="banner banner-warning" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
      <MapSearchBox near={point || center} onSelect={r => { useText(); fromSearch.current = true; setTextOnly(false); setPoint({lat:r.lat,lng:r.lng}); setSource('map'); setCenter({ lat: r.lat, lng: r.lng }); if (!typed.current) setText(r.kind === 'locality' ? r.label : [r.label, r.detail].filter(Boolean).join(', ')); setPrecision(r.kind); }} />
      <p className="t-caption">{t('Xaritani suring — pin yetkazish nuqtasini koʻrsatadi.')}</p>
      <div ref={mapContainer}><MapView key={textOnly ? "text" : "point"} apiKey={apiKey} center={center} picker onPick={onPick} onAddress={onAddress} className="tall" /></div>
      {outside && <div className="banner banner-warning" role="alert"><Icon name="alert" size={20} /><div>{t('Bu nuqta yetkazib berish hududidan tashqarida (doʻkondan {0} km radius). Doʻkondan olib ketishni tanlang yoki doʻkon bilan bogʻlaning.', area!.km)}</div></div>}
      {point && <div className={`loc-summary${lowAccuracy ? ' warn' : ''}`}><Icon name={lowAccuracy ? 'alert' : 'pin'} size={20} /><div><strong>{source === 'gps' ? t('Joriy joylashuv (GPS)') : t('Xaritada belgilangan nuqta')}</strong><span className="t-caption num">{formatCoords(point)}{source === 'gps' && point.accuracy ? ` · ±${point.accuracy} m` : ''}</span>{text && !typed.current && <span className="t-caption">{precisionLabel(precision)}</span>}</div></div>}
      {webDelivery && (lowAccuracy || error) && <div className="loc-choice">
        <button type="button" className="btn btn-secondary btn-block" onClick={() => mapContainer.current?.scrollIntoView({block:'center'})}>{t('Xaritadan tanlash')}</button>
        <button type="button" className="btn btn-secondary btn-block" onClick={() => { useText(); textInput.current?.focus(); }}>{t('Manzilni yozish')}</button>
      </div>}
      <Field label={t('Manzil')} hint={point && !lowAccuracy ? t('Koʻcha va uy raqami ixtiyoriy') : t('Koʻcha, uy raqami — kuryer va doʻkon shu matnni koʻradi')}><textarea ref={textInput} className="input" rows={2} value={text} maxLength={300} onChange={e => { typed.current = true;
        if (!textOnly && (hasPoint(initial) || locating)) useText();
        setText(e.target.value); }} onFocus={revealOnFocus} placeholder={t('Masalan: Chilonzor 9-kvartal, 12-uy')} /></Field>
      {point && !(webDelivery && lowAccuracy) && <button type="button" className="link-btn" onClick={useText}>{t('Pinni olib tashlab, manzilni yozish')}</button>}
      {textOnly && <p className="t-caption">{t('Faqat yozilgan manzil yuboriladi.')}</p>}
      <Field label={t('Podyezd, qavat, moʻljal')} hint={t('Ixtiyoriy')}><input className="input" value={details} maxLength={200} onChange={e => setDetails(e.target.value)} onFocus={revealOnFocus} placeholder={t('Masalan: 3-podyezd, 5-qavat, doʻkon yonida')} /></Field>
    </div>
  </Sheet>;
}
