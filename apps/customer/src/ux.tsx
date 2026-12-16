// Customer Experience 2.0 building blocks (V2.0 Phase 03). Presentational only: state lives in main.tsx, storage in
// prefs.ts, rules on the server. Every control is ≥ 48 px tall (Android touch target) and works in both languages.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../../../packages/ui/src/Icon';
import { formatMoney as money, formatTashkent, LANGS, lang, chooseLang, t } from '../../../packages/ui/src/i18n';
import { stageIndex, stageNames, stageSteps } from '../../../packages/ui/src/stages';
import { useBackClose } from '../../../packages/ui/src/back';
import { Sheet } from './components';
import type { Filters, Notice } from './prefs';
import { activeFilterCount, NO_FILTERS } from './prefs';
import type { OrderView } from './account';
import { DiscountLines } from './commerce';

/** Phase 12: offered (and chosen by itself) only while there is a search text. */
export const RELEVANCE: [string, string] = ['relevance', t('Moslik boʻyicha')];
export const SORTS: [string, string][] = [['newest', t('Yangi')], ['price_asc', t('Arzonroq')], ['price_desc', t('Qimmatroq')], ['name', t('Nomi boʻyicha')]];

/** Toolbar under the search field: sort + filter buttons (48 px) and the result count. */
export function CatalogToolbar({ total, loading, sort, filters, onSort, onFilters }: { total: number; loading: boolean; sort: string; filters: Filters; onSort: () => void; onFilters: () => void }) {
  const count = activeFilterCount(filters);
  return <div className="cat-toolbar">
    <span className="t-label num cat-count" aria-live="polite">{loading && !total ? t('Yuklanmoqda...') : t('{0} ta mahsulot', total)}</span>
    <div className="cat-tool-btns">
      <button type="button" className="tool-btn" onClick={onSort} aria-haspopup="dialog"><Icon name="sort" size={18} /><span>{[RELEVANCE, ...SORTS].find(s => s[0] === sort)?.[1] || t('Saralash')}</span></button>
      <button type="button" className={`tool-btn${count ? ' on' : ''}`} onClick={onFilters} aria-haspopup="dialog"><Icon name="filter" size={18} /><span>{t('Filtr')}</span>{count > 0 && <span className="tool-badge num" aria-label={t('{0} ta filtr faol', count)}>{count}</span>}</button>
    </div>
  </div>;
}

export function SortSheet({ sort, relevance, onPick, onClose }: { sort: string; relevance?: boolean; onPick: (s: string) => void; onClose: () => void }) {
  return <Sheet title={t('Saralash')} onClose={onClose}>
    <div className="choice-list" role="radiogroup" aria-label={t('Saralash')}>{(relevance ? [RELEVANCE, ...SORTS] : SORTS).map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={sort === key} className="choice" onClick={() => { onPick(key); onClose(); }}><span className="choice-body"><strong>{label}</strong></span><span className="choice-radio" aria-hidden="true" /></button>)}</div>
  </Sheet>;
}

const digits = (v: string) => Number(v.replace(/\D/g, '').slice(0, 10)) || 0;
export type VariantOptions = { name: string; values: string[] }[];
export function FilterSheet({ filters, onApply, onClose, loadOptions }: { filters: Filters; onApply: (f: Filters) => void; onClose: () => void; loadOptions?: () => Promise<VariantOptions> }) {
  const [draft, setDraft] = useState(filters); const [options, setOptions] = useState<VariantOptions>([]);
  useEffect(() => { if (loadOptions) void loadOptions().then(setOptions).catch(() => undefined); }, []);
  const choose = (name: string, value: string) => setDraft(d => { const next = { ...d.options }; if (next[name] === value) delete next[name]; else next[name] = value; return { ...d, options: next }; });
  const invalid = draft.minPrice > 0 && draft.maxPrice > 0 && draft.maxPrice < draft.minPrice;
  return <Sheet title={t('Filtr')} onClose={onClose} footer={<><button type="button" className="btn btn-primary btn-lg btn-block" disabled={invalid} onClick={() => { onApply(draft); onClose(); }}>{t('Natijalarni koʻrsatish')}</button><button type="button" className="btn btn-quiet btn-block" onClick={() => { onApply(NO_FILTERS); onClose(); }}>{t('Hammasini tozalash')}</button></>}>
    <div className="form-stack">
      <h3 className="t-h2">{t('Narx, soʻm')}</h3>
      <div className="price-range">
        <label className="field"><span className="field-label">{t('Minimal narx')}</span><input className="input num" inputMode="numeric" enterKeyHint="next" value={draft.minPrice ? String(draft.minPrice) : ''} placeholder="0" onChange={e => setDraft({ ...draft, minPrice: digits(e.target.value) })} /></label>
        <label className="field"><span className="field-label">{t('Maksimal narx')}</span><input className="input num" inputMode="numeric" enterKeyHint="done" value={draft.maxPrice ? String(draft.maxPrice) : ''} placeholder="∞" onChange={e => setDraft({ ...draft, maxPrice: digits(e.target.value) })} /></label>
      </div>
      {invalid && <span className="field-error" role="alert">{t('Maksimal narx minimal narxdan kichik boʻlmasin')}</span>}
      <label className="info-row as-btn toggle-row"><Icon name="check" size={20} /><div><span>{t('Faqat sotuvda borlari')}</span><span className="t-caption">{t('Qoldigʻi tugagan mahsulotlarni yashirish')}</span></div><input type="checkbox" checked={draft.inStock} onChange={e => setDraft({ ...draft, inStock: e.target.checked })} /></label>
      {options.map(o => <div key={o.name} className="form-stack filter-options"><h3 className="t-h2">{o.name}</h3><div className="chips-wrap" role="group" aria-label={o.name}>{o.values.map(v => <button key={v} type="button" className={`chip${draft.options?.[o.name] === v ? ' active' : ''}`} aria-pressed={draft.options?.[o.name] === v} onClick={() => choose(o.name, v)}>{v}</button>)}</div></div>)}
    </div>
  </Sheet>;
}

/** Removable chips for every active filter + “clear all”. */
export function ActiveFilters({ category, categoryName, search, filters, onClearCategory, onClearSearch, onChange, onClearAll, onClearFilters }: {
  category: string; categoryName?: string; search: string; filters: Filters;
  onClearCategory: () => void; onClearSearch: () => void; onChange: (f: Filters) => void; onClearAll: () => void; /** Phase 12: removes the filters and keeps the search text. */ onClearFilters?: () => void;
}) {
  const chips: [string, () => void][] = [];
  if (search.trim()) chips.push([`«${search.trim()}»`, onClearSearch]);
  if (category) chips.push([categoryName || category, onClearCategory]);
  if (filters.minPrice) chips.push([t('{0} dan', money(filters.minPrice)), () => onChange({ ...filters, minPrice: 0 })]);
  if (filters.maxPrice) chips.push([t('{0} gacha', money(filters.maxPrice)), () => onChange({ ...filters, maxPrice: 0 })]);
  if (filters.promo) chips.push([t('Aksiyada'), () => onChange({ ...filters, promo: false })]);
  if (filters.inStock) chips.push([t('Sotuvda bor'), () => onChange({ ...filters, inStock: false })]);
  for (const [name, value] of Object.entries(filters.options || {})) chips.push([`${name}: ${value}`, () => { const rest = { ...filters.options }; delete rest[name]; onChange({ ...filters, options: rest }); }]);
  if (!chips.length) return null;
  return <div className="active-filters" role="group" aria-label={t('Faol filtrlar')}>
    {chips.map(([label, remove]) => <button key={label} type="button" className="chip active removable" onClick={remove} aria-label={t('{0} — olib tashlash', label)}><span>{label}</span><Icon name="close" size={14} /></button>)}
    {onClearFilters ? (category || activeFilterCount(filters) > 0) && <button type="button" className="link-btn clear-all" onClick={onClearFilters}>{t('Filtrlarni tozalash')}</button>
      : chips.length > 1 && <button type="button" className="link-btn clear-all" onClick={onClearAll}>{t('Hammasini tozalash')}</button>}
  </div>;
}

/** Under the focused search field: recent searches (removable) and local suggestions. */
export function SearchPanel({ history, suggestions, onPick, onClearHistory }: { history: string[]; suggestions: string[]; onPick: (q: string) => void; onClearHistory: () => void }) {
  if (!history.length && !suggestions.length) return null;
  return <div className="search-panel" role="listbox" aria-label={t('Qidiruv takliflari')}>
    {suggestions.map(s => <button key={'s' + s} type="button" role="option" aria-selected={false} className="search-opt" onMouseDown={e => e.preventDefault()} onClick={() => onPick(s)}><Icon name="search" size={18} /><span>{s}</span></button>)}
    {history.length > 0 && <>
      <div className="search-panel-head"><span className="t-label">{t('Oxirgi qidiruvlar')}</span><button type="button" className="link-btn" onMouseDown={e => e.preventDefault()} onClick={onClearHistory}>{t('Tozalash')}</button></div>
      {history.map(h => <button key={'h' + h} type="button" role="option" aria-selected={false} className="search-opt" onMouseDown={e => e.preventDefault()} onClick={() => onPick(h)}><Icon name="clock" size={18} /><span>{h}</span></button>)}
    </>}
  </div>;
}

/** Heart toggle; announced state for screen readers. */
export function FavButton({ on, onToggle, className = '' }: { on: boolean; onToggle: () => void; className?: string }) {
  return <button type="button" className={`fav-btn${on ? ' on' : ''} ${className}`} aria-pressed={on} aria-label={on ? t('Sevimlilardan olib tashlash') : t('Sevimlilarga qoʻshish')} onClick={e => { e.stopPropagation(); onToggle(); }}><Icon name="heart" size={20} stroke={on ? 2.4 : 1.8} /></button>;
}

/** Full-screen photo viewer: swipe between photos, pinch or double-tap to zoom (native browser zoom on the image). */
export function ImageViewer({ images, start, name, onClose }: { images: string[]; start: number; name: string; onClose: () => void }) {
  const [index, setIndex] = useState(start);
  const [zoom, setZoom] = useState(false);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useBackClose(true, () => closeRef.current());
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); if (e.key === 'ArrowRight') setIndex(i => Math.min(images.length - 1, i + 1)); if (e.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1)); };
    window.addEventListener('keydown', key); document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = ''; };
  }, [images.length]);
  return <div className="viewer" role="dialog" aria-modal="true" aria-label={t('{0} — rasm {1}/{2}', name, index + 1, images.length)}>
    <div className="viewer-bar"><span className="num">{index + 1} / {images.length}</span><button type="button" className="icon-btn" onClick={onClose} aria-label={t('Yopish')}><Icon name="close" /></button></div>
    <div className={`viewer-stage${zoom ? ' zoomed' : ''}`} onDoubleClick={() => setZoom(z => !z)}><img src={images[index]} alt={`${name} ${index + 1}`} /></div>
    {images.length > 1 && <div className="viewer-nav">
      <button type="button" className="icon-btn" disabled={index === 0} onClick={() => { setZoom(false); setIndex(i => i - 1); }} aria-label={t('Oldingi rasm')}><Icon name="back" /></button>
      <button type="button" className="btn btn-quiet" onClick={() => setZoom(z => !z)}>{zoom ? t('Kichraytirish') : t('Kattalashtirish')}</button>
      <button type="button" className="icon-btn flip" disabled={index === images.length - 1} onClick={() => { setZoom(false); setIndex(i => i + 1); }} aria-label={t('Keyingi rasm')}><Icon name="back" /></button>
    </div>}
  </div>;
}

/** Quantity chooser on the product page (1 … stock left for this line). */
export function QtyPicker({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  return <div className="stepper qty-picker" role="group" aria-label={t('Miqdor')}>
    <button type="button" onClick={() => onChange(Math.max(1, value - 1))} disabled={value <= 1} aria-label={t('Kamaytirish')}><Icon name="minus" size={18} /></button>
    <b className="num" aria-live="polite">{value}</b>
    <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={t('Koʻpaytirish')}><Icon name="plus" size={18} /></button>
  </div>;
}

/**
 * Order progress from real data only: the computed stage plus the delivery timestamps the API returns. Steps the
 * order has not reached have no time. Live courier position / ETA is a later phase (feature `live_delivery`).
 */
export function OrderTimeline({ order }: { order: OrderView }) {
  if (order.status === 'cancelled') return <div className="timeline"><div className="tl-step done cancelled"><span className="tl-dot" /><div><strong>{t('Bekor qilindi')}</strong></div></div></div>;
  const pickup = order.fulfillment === 'pickup';
  const steps: [string, string, string | null | undefined][] = pickup
    ? [['pending', t('Buyurtma qabul qilindi'), order.createdAt], ['confirmed', t('Doʻkon tasdiqladi'), null], ['preparing', t('Tayyorlanmoqda'), null], ['shipped', t('Olib ketishga tayyor'), null], ['delivered', t('Topshirildi'), null]]
    : stageSteps.map(([key, label], i) => [key, label, i === 0 ? order.createdAt : key === 'picked_up' ? order.delivery?.pickedUpAt : key === 'arrived' ? order.delivery?.arrivedAt : key === 'delivered' ? order.delivery?.handedOverAt : null]);
  const reached = pickup ? ['new', 'confirmed', 'preparing', 'shipped', 'delivered'].indexOf(order.status) : stageIndex(order.stage);
  return <ol className="timeline" aria-label={t('Buyurtma holati')}>{steps.map(([key, label, at], i) => <li key={key} className={`tl-step${i <= reached ? ' done' : ''}${i === reached ? ' current' : ''}`} aria-current={i === reached ? 'step' : undefined}>
    <span className="tl-dot" aria-hidden="true" /><div><strong>{label}</strong>{at && i <= reached && <span className="t-caption">{formatTashkent(new Date(/Z|T/.test(at) ? at : at.replace(' ', 'T') + 'Z'))}</span>}</div>
  </li>)}</ol>;
}

/** Order details: progress, items, money, delivery and payment — all from the API, nothing estimated. */
export function OrderSheet({ order, onClose, onRepeat, onAsk }: { order: OrderView; onClose: () => void; onRepeat: (o: OrderView) => void; /** Phase 12: write to the shop about this order. */ onAsk?: () => void }) {
  const [busy, setBusy] = useState(false);
  const pickup = order.fulfillment === 'pickup';
  const canRepeat = order.items.some(i => i.slug);
  return <Sheet title={t('Buyurtma {0}', order.orderNumber)} onClose={onClose} footer={canRepeat ? <button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={async () => { setBusy(true); try { await onRepeat(order); } finally { setBusy(false); } }}>{busy ? <span className="spinner" /> : <Icon name="refresh" size={20} />}{t('Qayta buyurtma berish')}</button> : undefined}>
    <p className="t-caption num">{formatTashkent(new Date(/Z|T/.test(order.createdAt) ? order.createdAt : order.createdAt.replace(' ', 'T') + 'Z'))}</p>
    <OrderTimeline order={order} />
    <div className="form-stack"><h3 className="t-h2">{t('Mahsulotlar')}</h3>
      <ul className="order-items">{order.items.map((i, k) => <li key={k}><span>{i.name}{i.variant ? ` · ${i.variant}` : ''}</span><span className="num">{order.pricing?.lines[k]?.gift ? <span className="badge badge-ok">{t('Sovgʻa')} × {i.quantity}</span> : <>{i.quantity} × {money(i.price)}</>}</span></li>)}</ul>
      <OrderDiscounts order={order} />
      {!!order.deliveryFee && <div className="order-fee"><span>{t('Yetkazib berish')}</span><span className="num">{money(order.deliveryFee)}</span></div>}
      {order.deliveryFeePending && order.status !== 'cancelled' && <div className="order-fee"><span>{t('Yetkazib berish')}</span><span className="badge plain badge-new">{t('Doʻkon aniqlaydi')}</span></div>}
      <div className="order-total"><span>{t('Jami')}</span><strong className="num">{money(order.total)}</strong></div>
    </div>
    <div className="form-stack"><h3 className="t-h2">{pickup ? t('Olib ketish manzili') : t('Yetkazish manzili')}</h3><p className="t-body">{order.address}</p>{order.location?.details && <p className="t-caption">{order.location.details}</p>}
      {order.delivery?.courier && <p className="t-caption">{t('Kuryer')}: {order.delivery.courier.name}</p>}
    </div>
    {onAsk && <button type="button" className="btn btn-secondary btn-block" onClick={onAsk}><Icon name="mail" size={20} />{t('Shu buyurtma haqida yozish')}</button>}
  </Sheet>;
}

/** Discounts of a placed order: the full breakdown when it has a price snapshot, otherwise the one former line. */
export function OrderDiscounts({ order }: { order: OrderView }) {
  if (order.pricing) return <DiscountLines pricing={order.pricing} compare={Math.max(0, (order.discountTotal || 0) - order.pricing.discountTotal)} className="order-fee" />;
  return order.discountTotal ? <div className="order-fee discount-line"><span>{t('Chegirma')}</span><span className="num">−{money(order.discountTotal)}</span></div> : null;
}

/** Device-side history of order status notices (what this phone has seen). */
export function NoticeList({ notices, onOpen }: { notices: Notice[]; onOpen: (orderId: number) => void }) {
  if (!notices.length) return null;
  return <section className="panel notices"><h2 className="t-h2">{t('Bildirishnomalar')}</h2><div className="info-rows">
    {notices.slice(0, 10).map(n => <button key={n.orderId + n.stage + n.at} type="button" className="info-row as-btn" onClick={() => onOpen(n.orderId)}><Icon name="bell" size={20} /><div><span>{stageNames[n.stage] || n.stage}</span><span className="t-caption num">{n.orderNumber} · {formatTashkent(new Date(n.at))}</span></div><Icon name="chevron" size={18} /></button>)}
  </div></section>;
}

/** Thin bar while the device is offline; actions that need the server say so themselves. */
export function OfflineBar({ cachedAt }: { cachedAt?: number }) {
  return <div className="offline-bar" role="status"><Icon name="wifiOff" size={18} /><span>{cachedAt ? t('Internet yoʻq — {0} holatidagi katalog koʻrsatilmoqda', formatTashkent(new Date(cachedAt))) : t('Internet yoʻq. Ulanish tiklanganda maʼlumotlar yangilanadi.')}</span></div>;
}

/**
 * Promotion label of the Phase 08 engine. Products carry one only while `promotions` is on and a real rule covers them,
 * so nothing is shown otherwise.
 */
export function PromoBadge({ enabled, label }: { enabled: boolean; label?: string }) {
  if (!enabled || !label) return null;
  return <span className="badge badge-danger promo-badge">{label}</span>;
}

export function LanguagePicker() {
  const current = lang();
  return <div className="lang-pick" role="radiogroup" aria-label={t('Til')}>{LANGS.map(l => <button key={l.code} type="button" role="radio" aria-checked={current === l.code} className={`lang-opt${current === l.code ? ' active' : ''}`} onClick={() => chooseLang(l.code)}><span lang={l.code}>{l.label}</span>{current === l.code && <Icon name="check" size={16} stroke={2.6} />}</button>)}</div>;
}

/** Profile list row (48 px+), used by the new profile entries. */
export function Row({ icon, title, caption, onClick, end }: { icon: IconName; title: string; caption?: string; onClick?: () => void; end?: ReactNode }) {
  const inner = <><Icon name={icon} size={20} /><div><span>{title}</span>{caption && <span className="t-caption">{caption}</span>}</div>{end ?? (onClick ? <Icon name="chevron" size={18} /> : null)}</>;
  return onClick ? <button type="button" className="info-row as-btn" onClick={onClick}>{inner}</button> : <div className="info-row">{inner}</div>;
}
