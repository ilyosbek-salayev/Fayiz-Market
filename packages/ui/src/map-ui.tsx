// Fayz Map Engine V1 — shared map controls for the customer, courier and admin apps: on-device address search and
// the regional offline map panel. Visible only when /storefront.maps enables them (feature flags).
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { t } from './i18n';
import { formatDateTime } from './format';
import { loadManifest, mapsBaseUrl, regionFor, resetOfflineMaps, useMapsConfig, type LatLng } from './maps';
import { downloadPackage, meteredConnection, packageFiles, packageState, removePackage, storageEstimate, verifyPackage, type PackageState, type RegionInfo } from './map-offline';
import { searchAddress, type Precision, type SearchResult } from './map-search';

export const precisionLabel = (p?: Precision) => p === 'house' ? t('Aniq uy (xarita maʼlumoti)') : p === 'street' ? t('Koʻcha — uy raqamini tekshiring') : p === 'locality' ? t('Faqat aholi punkti — aniq joyni belgilang') : p === 'poi' ? t('Joy nomi') : t('Qoʻlda belgilangan nuqta');
const sizeMb = (b: number) => `${(b / 1048576).toFixed(b > 10 * 1048576 ? 0 : 1).replace('.', ',')} MB`;

/** Address search over the regional OSM index (no search API). `onSelect` gets the point and what it is. */
export function MapSearchBox({ near, onSelect }: { near?: LatLng | null; onSelect: (r: SearchResult) => void }) {
  const maps = useMapsConfig();
  const [q, setQ] = useState(''); const [results, setResults] = useState<SearchResult[] | null>(null); const [state, setState] = useState<'' | 'loading' | 'error'>('');
  const nearRef = useRef(near); nearRef.current = near;
  useEffect(() => {
    const term = q.trim(); setState(''); if (term.length < 2) { setResults(null); return; }
    let stop = false; setState('loading');
    const timer = setTimeout(() => {
      loadManifest().then(m => searchAddress(mapsBaseUrl()!, regionFor(m, nearRef.current), term, nearRef.current || undefined))
        .then(r => { if (!stop) { setResults(r); setState(''); } }).catch(() => { if (!stop) setState('error'); });
    }, 250);
    return () => { stop = true; clearTimeout(timer); };
  }, [q]);
  if (!(maps.engine === 'fayz' && maps.search)) return null;
  const kindLabel = (k: Precision) => k === 'house' ? t('Uy') : k === 'street' ? t('Koʻcha') : k === 'locality' ? t('Aholi punkti') : t('Joy');
  return <div className="map-search">
    <label className="map-search-field"><Icon name="search" size={18} /><input className="input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Koʻcha, uy raqami, mahalla yoki joy nomi')} aria-label={t('Manzilni qidirish')} enterKeyHint="search" /></label>
    {state === 'loading' && <p className="t-caption" role="status"><span className="spinner" /> {t('Qidirilmoqda…')}</p>}
    {state === 'error' && <p className="t-caption danger-text" role="alert">{t('Manzillar roʻyxati yuklanmadi. Xaritani surib nuqtani tanlang yoki manzilni yozing.')}</p>}
    {results && !results.length && state === '' && <p className="t-caption" role="status">{t('Topilmadi. Xarita maʼlumotida bu manzil boʻlmasligi mumkin — pinni xaritada qoʻying va manzilni yozing.')}</p>}
    {results && results.length > 0 && <ul className="map-search-results" role="listbox" aria-label={t('Qidiruv natijalari')}>{results.map((r, i) => <li key={i}>
      <button type="button" onClick={() => { onSelect(r); setResults(null); setQ(''); }}>
        <Icon name={r.kind === 'house' ? 'home' : r.kind === 'street' ? 'navigation' : r.kind === 'poi' ? 'store' : 'pin'} size={18} />
        <span><b>{r.label}</b><small>{[kindLabel(r.kind), r.detail, r.kind === 'house' && !r.exact ? t('oʻxshash raqam') : ''].filter(Boolean).join(' · ')}</small></span>
      </button></li>)}</ul>}
  </div>;
}

type Row = { region: RegionInfo; state: PackageState | null; progress: number | null; error: string };
/** Regional offline map packages: size, user-started download with progress, cancel/retry/resume, update, removal. */
export function OfflineMapsPanel({ compact = false }: { compact?: boolean }) {
  const maps = useMapsConfig();
  const [rows, setRows] = useState<Row[] | null>(null); const [error, setError] = useState(''); const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [ask, setAsk] = useState<RegionInfo | null>(null);
  const aborts = useRef(new Map<string, AbortController>());
  const refresh = async () => {
    try {
      const m = await loadManifest();
      setRows(await Promise.all(m.regions.map(async region => ({ region, state: await packageState(region.id), progress: null, error: '' }))));
      setStorage(await storageEstimate()); setError('');
    } catch (e) { setError((e as Error).message || t('Xarita maʼlumoti olinmadi')); }
  };
  useEffect(() => { if (maps.engine === 'fayz' && maps.offline) void refresh(); return () => aborts.current.forEach(a => a.abort()); }, [maps.engine, maps.offline, maps.base]);
  if (!(maps.engine === 'fayz' && maps.offline)) return null;
  // Offline routing (navigation_offline): the road graph joins the package; a map-only package then shows «Davom ettirish».
  const withGraph = !!maps.navigation?.offline;
  const sizeOf = (r: RegionInfo) => packageFiles(r, withGraph).reduce((s, f) => s + f.bytes, 0);
  const patch = (id: string, p: Partial<Row>) => setRows(rs => rs?.map(r => r.region.id === id ? { ...r, ...p } : r) ?? rs);
  const start = async (region: RegionInfo) => {
    setAsk(null);
    const ctrl = new AbortController(); aborts.current.set(region.id, ctrl);
    patch(region.id, { progress: 0, error: '' });
    try {
      const st = await downloadPackage(mapsBaseUrl()!, region, p => patch(region.id, { progress: p.done / p.total }), ctrl.signal, withGraph);
      resetOfflineMaps(); patch(region.id, { state: st, progress: null }); setStorage(await storageEstimate());
    } catch (e) {
      const aborted = (e as Error).name === 'AbortError';
      patch(region.id, { progress: null, state: await packageState(region.id), error: aborted ? t('Toʻxtatildi. Yuklangan qism saqlandi — «Davom ettirish» bilan tugating.') : !navigator.onLine ? t('Internet uzildi. Yuklangan qism saqlandi — aloqa tiklanganda davom ettiring.') : (e as Error).message });
    } finally { aborts.current.delete(region.id); }
  };
  const begin = (region: RegionInfo) => { if (meteredConnection()) setAsk(region); else void start(region); };
  return <section className={`offline-maps${compact ? ' compact' : ''}`} aria-label={t('Oflayn xarita')}>
    {!compact && <p className="t-caption">{t('Hudud xaritasini qurilmaga yuklab oling — internet boʻlmasa ham xarita koʻrinadi. Marshrut, kuryerni jonli kuzatish va buyurtma yuborish uchun internet kerak.')}</p>}
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}<div className="banner-actions"><button type="button" className="btn btn-sm btn-secondary" onClick={() => void refresh()}><Icon name="refresh" size={16} />{t('Qayta urinish')}</button></div></div></div>}
    {rows === null && !error && <p className="t-caption" role="status"><span className="spinner" /> {t('Yuklanmoqda…')}</p>}
    {rows?.map(({ region, state, progress, error: rowError }) => {
      const missingGraph = withGraph && !!region.graph && state?.status === 'ready' && state.version === region.version && !state.files[region.graph.path];
      const ready = state?.status === 'ready' && state.version === region.version && !missingGraph, outdated = state?.status === 'ready' && state.version !== region.version, partial = state?.status === 'partial' || missingGraph;
      return <div key={region.id} className="offline-region">
        <div className="offline-head"><span className="row-chip" aria-hidden="true"><Icon name="map" size={20} /></span><div><strong>{region.name.uz}</strong><span className="t-caption">{t('{0} · OSM {1}', sizeMb(sizeOf(region)), region.version)}</span></div>
          <span className={`badge plain ${ready ? 'badge-ok' : outdated ? 'badge-new' : ''}`}>{ready ? t('Yuklangan') : outdated ? t('Yangilanish bor') : partial ? t('Toʻliq emas') : t('Yuklanmagan')}</span></div>
        {progress !== null && <div className="offline-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label={t('Yuklanmoqda')}><span style={{ width: `${Math.round(progress * 100)}%` }} /><b className="num">{Math.round(progress * 100)}%</b></div>}
        {rowError && <p className="t-caption danger-text" role="alert">{rowError}</p>}
        {ready && state && <p className="t-caption">{t('Saqlangan: {0}', formatDateTime(new Date(state.savedAt).toISOString()))}</p>}
        <div className="offline-acts">
          {progress !== null ? <button type="button" className="btn btn-secondary" onClick={() => aborts.current.get(region.id)?.abort()}>{t('Toʻxtatish')}</button>
            : ready ? <><button type="button" className="btn btn-quiet" onClick={async () => { const ok = await verifyPackage(region.id); resetOfflineMaps(); await refresh(); if (!ok) patch(region.id, { error: t('Paket shikastlangan — qayta yuklang.') }); }}>{t('Tekshirish')}</button><button type="button" className="btn btn-quiet danger-text" onClick={async () => { await removePackage(region.id); resetOfflineMaps(); await refresh(); }}>{t('Oʻchirish')}</button></>
            : <button type="button" className="btn btn-primary" onClick={() => begin(region)}><Icon name="download" size={18} />{outdated ? t('Yangilash') : partial ? t('Davom ettirish') : t('Yuklab olish · {0}', sizeMb(sizeOf(region)))}</button>}
          {(outdated || partial) && progress === null && <button type="button" className="btn btn-quiet danger-text" onClick={async () => { await removePackage(region.id); resetOfflineMaps(); await refresh(); }}>{t('Oʻchirish')}</button>}
        </div>
      </div>;
    })}
    {ask && <div className="banner banner-warning" role="alertdialog" aria-label={t('Mobil internet')}><Icon name="alert" size={20} /><div>{t('Mobil internet yoki trafikni tejash rejimi. {0} yuklab olinsinmi?', sizeMb(sizeOf(ask)))}<div className="banner-actions"><button type="button" className="btn btn-sm btn-primary" onClick={() => void start(ask)}>{t('Ha, yuklab olish')}</button><button type="button" className="btn btn-sm btn-secondary" onClick={() => setAsk(null)}>{t('Wi-Fi da yuklayman')}</button></div></div></div>}
    {storage && storage.quota > 0 && <p className="t-caption num">{t('Qurilma xotirasi (ilova uchun): {0} / {1}', sizeMb(storage.usage), sizeMb(storage.quota))}</p>}
    <p className="t-caption">{t('Xarita maʼlumoti © OpenStreetMap hissadorlari (ODbL).')}</p>
  </section>;
}
