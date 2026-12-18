// Admin daily-work tools (V2.0 Phase 04.1): universal search, keyboard shortcuts, notification history, quick price,
// CSV export/import and low-stock helpers. Built on existing endpoints plus the additive Phase 04.1 list parameters;
// every server rule (roles, compare price, variant prices, stock reasons) stays on the server.
import { useEffect, useMemo, useRef, useState, type SyntheticEvent, type KeyboardEvent } from 'react';
import type { Product } from '@fayz/shared';
import { money } from '@fayz/shared';
import { Icon, type IconName } from '../../../packages/ui/src/Icon';
import { NumberInput } from '../../../packages/ui/src/NumberInput';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { EmptyState, Field, Modal } from './components';
import { parseCsv, toCsv, wholeNumber, type Cell } from './csv';
import type { Notice, Request } from './expansion';

/** Same threshold as the API (`LOW_STOCK` in apps/api/src/admin-catalog.ts). */
export const LOW_STOCK = 5;
export type StockState = '' | 'low' | 'out';
export const stockState = (p: Pick<Product, 'active' | 'stock'>): StockState => !p.active ? '' : p.stock <= 0 ? 'out' : p.stock <= LOW_STOCK ? 'low' : '';
export const StockBadge = ({ state }: { state: StockState }) => state ? <span className={`badge plain ${state === 'out' ? 'badge-cancelled' : 'badge-new'}`}>{state === 'out' ? 'Tugagan' : 'Kam qoldi'}</span> : null;

/** Browsers, the PWA and the desktop app save a file; the Android shell has no file saving and opens the share sheet. */
export function saveText(name: string, text: string): 'download' | 'share' {
  const native = (window as unknown as { FayzNative?: { share?: (t: string) => void }; fayzDesktop?: unknown });
  if (native.FayzNative?.share && !native.fayzDesktop) { native.FayzNative.share(text); return 'share'; }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a'); link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'download';
}

/** Every page of an admin list (50 per page). */
export async function fetchAll<T>(request: Request, path: string, key: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; ; page++) {
    const data = await request<Record<string, unknown> & { total: number }>(`${path}${path.includes('?') ? '&' : '?'}page=${page}&limit=50`);
    const rows = (data[key] as T[]) || [];
    if (!rows.length && out.length < data.total) throw new Error('Roʻyxat oʻzgardi. Eksportni takrorlang.');
    out.push(...rows);
    if (out.length >= data.total) break;
  }
  return out;
}

const day = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);

export async function exportProducts(request: Request) {
  const products = await fetchAll<Product>(request, '/admin/products', 'products');
  const rows: Cell[][] = [['id', 'nomi', 'slug', 'kategoriya', 'narx', 'chegirmagacha_narx', 'qoldiq', 'variantlar', 'faol', 'tanlangan']];
  for (const p of products) rows.push([p.id, p.name, p.slug, p.categoryName || '', p.price, p.comparePrice || 0, p.stock, p.variantCount || 0, p.active, p.featured]);
  return { count: products.length, via: saveText(`fayz-mahsulotlar-${day()}.csv`, toCsv(rows)) };
}

type OrderRow = { id: number; orderNumber: string; createdAt: string; customerName: string; phone: string; status: string; paymentStatus?: string; paymentMethod?: string; total: number; fulfillment?: string; courierName?: string | null };
export async function exportOrders(request: Request, query: string, names: { status: Record<string, string>; payment: Record<string, string>; method: Record<string, string> }) {
  // Keyset pagination avoids page ceilings and repeated rows when a new order arrives.
  const params = new URLSearchParams(query), chunks = [toCsv([['raqam', 'sana', 'xaridor', 'telefon', 'holat', 'tolov_holati', 'tolov_usuli', 'jami', 'qabul_qilish', 'kuryer']])];
  const direction = params.get('sort') === 'oldest' ? 1 : -1;
  params.set('limit', '50');
  let count = 0, expected = -1, last = 0;
  do {
    const { orders, total } = await request<{ orders: OrderRow[]; total: number }>('/admin/orders?' + params);
    if (expected < 0) expected = total;
    if (total !== expected || (!orders.length && count < total) || count + orders.length > total)
      throw new Error('Roʻyxat oʻzgardi. Eksportni takrorlang.');
    const rows: Cell[][] = [];
    for (const o of orders) {
      if (!o.id || (last && (o.id - last) * direction <= 0)) throw new Error('Eksportda takroriy buyurtma. Qayta urinib koʻring.');
      last = o.id;
      rows.push([o.orderNumber, formatDateTime(o.createdAt), o.customerName, o.phone, names.status[o.status] || o.status, names.payment[o.paymentStatus || 'pending'] || o.paymentStatus, names.method[o.paymentMethod || 'cash'] || o.paymentMethod, o.total, o.fulfillment === 'pickup' ? 'Olib ketish' : 'Yetkazish', o.courierName || '']);
    }
    if (rows.length) chunks.push(toCsv(rows).slice(1)); // Only the header carries a BOM.
    count += rows.length;
    params.set('afterId', String(last));
  } while (count < expected);
  return { count, via: saveText('fayz-buyurtmalar-' + day() + '.csv', chunks.join('')) };
}

type Plan = { id: number; name: string; price?: [number, number]; stock?: [number, number]; error?: string };
/** CSV import of price and stock (columns: id + narx and/or qoldiq — the export file works as a template). */
export function ImportModal({ request, onClose, onDone }: { request: Request; onClose: () => void; onDone: (text: string) => void }) {
  const [plan, setPlan] = useState<Plan[] | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0); const [failed, setFailed] = useState<string[]>([]); const [done, setDone] = useState(false);
  const read = async (file: File) => {
    setError(''); setPlan(null); setFailed([]); setDone(false);
    if (file.size > 1_000_000) { setError('Fayl 1 MB dan katta. Faqat id, narx va qoldiq ustunlarini qoldiring.'); return; }
    const rows = parseCsv(await file.text());
    const head = (rows[0] || []).map(h => h.trim().toLowerCase());
    const col = (name: string) => head.indexOf(name), idCol = col('id'), priceCol = col('narx'), stockCol = col('qoldiq');
    if (idCol < 0 || (priceCol < 0 && stockCol < 0)) { setError('Birinchi qatorda «id» va «narx» yoki «qoldiq» ustunlari boʻlishi kerak. Eksport qilingan fayldan foydalaning.'); return; }
    if (rows.length > 501) { setError('Bir faylda koʻpi bilan 500 ta mahsulot.'); return; }
    setBusy(true);
    try {
      const current = new Map((await fetchAll<Product>(request, '/admin/products', 'products')).map(p => [p.id, p]));
      const next: Plan[] = [];
      for (const r of rows.slice(1)) {
        const id = wholeNumber(r[idCol]); const p = id ? current.get(id) : undefined;
        if (!p) { next.push({ id: id || 0, name: r[col('nomi')] || '—', error: 'Bunday id li mahsulot yoʻq' }); continue; }
        const price = priceCol >= 0 && r[priceCol]?.trim() ? wholeNumber(r[priceCol]) : undefined, stock = stockCol >= 0 && r[stockCol]?.trim() ? wholeNumber(r[stockCol]) : undefined;
        if (price === null || stock === null) { next.push({ id: p.id, name: p.name, error: 'Narx va qoldiq butun musbat son boʻlishi kerak' }); continue; }
        const item: Plan = { id: p.id, name: p.name };
        if (price !== undefined && price !== p.price) item.price = [p.price, price];
        if (stock !== undefined && stock !== p.stock) item.stock = [p.stock, stock];
        if ((item.price || item.stock) && p.variantCount) { next.push({ id: p.id, name: p.name, error: 'Variantli mahsulot — narx va qoldiq mahsulot formasida, variant boʻyicha oʻzgaradi' }); continue; }
        if (item.price || item.stock) next.push(item);
      }
      setPlan(next);
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const changes = plan?.filter(p => !p.error) || [], errors = plan?.filter(p => p.error) || [];
  const apply = async () => {
    setBusy(true); setProgress(0); const bad: string[] = [];
    for (const [i, p] of changes.entries()) {
      try {
        if (p.price) await request(`/admin/products/${p.id}/price`, { method: 'PATCH', body: JSON.stringify({ price: p.price[1] }) });
        if (p.stock) await request(`/admin/products/${p.id}/adjust-stock`, { method: 'POST', body: JSON.stringify({ delta: p.stock[1] - p.stock[0], reason: 'CSV import' }) });
      } catch (e) { bad.push(`${p.name}: ${friendlyError(e)}`); }
      setProgress(i + 1);
    }
    setFailed(bad); setDone(true); setBusy(false);
    onDone(bad.length ? `${changes.length - bad.length} ta saqlandi, ${bad.length} tasi saqlanmadi` : `${changes.length} ta mahsulot yangilandi`);
  };
  return <Modal title="CSV dan narx va qoldiqni yangilash" subtitle="Eksport qilingan fayldagi «narx» va «qoldiq» ustunlarini oʻzgartirib, shu yerga yuklang" onClose={onClose} size="lg"
    footer={<><button type="button" className="btn btn-quiet" onClick={onClose}>{done ? 'Yopish' : 'Bekor qilish'}</button>{!done && changes.length > 0 && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void apply()}>{busy ? <><span className="spinner" />{progress}/{changes.length}</> : `${changes.length} ta oʻzgarishni qoʻllash`}</button>}</>}>
    <div className="form-stack">
      {!done && <Field label="CSV fayl" hint="Qoldiq farqi «CSV import» sababi bilan ombor tarixiga yoziladi. Variantli mahsulotlar oʻtkazib yuboriladi."><input className="input" type="file" accept=".csv,text/csv" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); }} /></Field>}
      {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
      {busy && !plan && <p className="t-muted"><span className="spinner" /> Joriy mahsulotlar bilan solishtirilmoqda…</p>}
      {plan && !done && <p className="t-body" role="status"><strong>{changes.length}</strong> ta oʻzgarish{errors.length ? <>, <strong className="danger-text">{errors.length}</strong> ta qator qoʻllanmaydi</> : ''}{!plan.length ? ' — fayldagi qiymatlar hozirgisi bilan bir xil.' : '.'}</p>}
      {plan && plan.length > 0 && !done && <div className="table-wrap flush import-preview"><table className="table compact"><thead><tr><th>Mahsulot</th><th className="r">Narx</th><th className="r">Qoldiq</th></tr></thead><tbody>
        {plan.slice(0, 200).map((p, i) => <tr key={i} className={p.error ? 'row-error' : undefined}><td><strong>{p.name}</strong><span className="t-caption num"> #{p.id}</span>{p.error && <span className="t-caption danger-text"> · {p.error}</span>}</td>
          <td className="r num nowrap">{p.price ? <>{money(p.price[0])} → <strong>{money(p.price[1])}</strong></> : '—'}</td><td className="r num nowrap">{p.stock ? <>{p.stock[0]} → <strong>{p.stock[1]}</strong></> : '—'}</td></tr>)}
      </tbody></table></div>}
      {done && <div className={`banner ${failed.length ? 'banner-error' : 'banner-success'}`} role="status"><Icon name={failed.length ? 'alert' : 'check'} size={20} /><div><strong>{changes.length - failed.length} ta mahsulot yangilandi</strong>{failed.length > 0 && <ul className="plain-list">{failed.map((f, i) => <li key={i}>{f}</li>)}</ul>}</div></div>}
    </div>
  </Modal>;
}

/** Quick price of a product without variants; the compare price is edited next to it (server keeps it above the price). */
export function PriceModal({ product, request, onClose, onSaved }: { product: Product; request: Request; onClose: () => void; onSaved: (before: { price: number; comparePrice: number }) => void }) {
  const [price, setPrice] = useState(product.price); const [compare, setCompare] = useState(product.comparePrice || 0);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const save = async (e: SyntheticEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await request(`/admin/products/${product.id}/price`, { method: 'PATCH', body: JSON.stringify({ price, comparePrice: compare }) }); onSaved({ price: product.price, comparePrice: product.comparePrice || 0 }); }
    catch (err) { setError(friendlyError(err)); } finally { setBusy(false); }
  };
  return <Modal as="form" size="sm" title="Narxni oʻzgartirish" subtitle={product.name} onClose={onClose} onSubmit={save}
    footer={<><button type="button" className="btn btn-quiet" onClick={onClose}>Bekor qilish</button><button className="btn btn-primary" disabled={busy || (price === product.price && compare === (product.comparePrice || 0))}>{busy ? <span className="spinner" /> : 'Saqlash'}</button></>}>
    <div className="form-stack">
      {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
      <Field label="Narx" hint={`Hozir: ${money(product.price)}`}><NumberInput value={price} onChange={setPrice} suffix="soʻm" aria-label="Yangi narx, soʻm" autoFocus /></Field>
      <Field label="Chegirmagacha narx" hint="Ixtiyoriy. 0 — chegirma yoʻq. Toʻldirilsa, narxdan katta boʻlishi kerak."><NumberInput value={compare} onChange={setCompare} suffix="soʻm" aria-label="Chegirmagacha narx, soʻm" /></Field>
    </div>
  </Modal>;
}

type SearchHit = { key: string; icon: IconName; title: string; caption: string; run: () => void };
/** Universal search (Ctrl/⌘ K or «/»): sections, orders (number, name, phone) and products (name, slug, id). */
export function GlobalSearch({ request, sections, canOrders, canProducts, onSection, onOrder, onProduct, onClose }: {
  request: Request; sections: [string, string, IconName, string][]; canOrders: boolean; canProducts: boolean;
  onSection: (key: string) => void; onOrder: (id: number) => void; onProduct: (p: Product) => void; onClose: () => void;
}) {
  const [q, setQ] = useState(''); const [orders, setOrders] = useState<{ id: number; orderNumber: string; customerName: string; total: number; status: string }[]>([]);
  const [products, setProducts] = useState<Product[]>([]); const [state, setState] = useState<'' | 'loading' | 'error'>('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const term = q.trim(); setState('');
    if (term.length < 2) { setOrders([]); setProducts([]); return; }
    let stop = false; setState('loading');
    const timer = setTimeout(() => {
      Promise.all([
        canOrders ? request<{ orders: typeof orders }>(`/admin/orders?q=${encodeURIComponent(term)}&limit=5`).then(r => r.orders) : Promise.resolve([]),
        canProducts ? request<{ products: Product[] }>(`/admin/products?q=${encodeURIComponent(term)}&limit=5`).then(r => r.products) : Promise.resolve([]),
      ]).then(([o, p]) => { if (!stop) { setOrders(o); setProducts(p); setState(''); } }).catch(() => { if (!stop) setState('error'); });
    }, 250);
    return () => { stop = true; clearTimeout(timer); };
  }, [q]);
  const term = q.trim().toLowerCase();
  const hits: SearchHit[] = useMemo(() => [
    ...sections.filter(([, label, , hint]) => term && (label.toLowerCase().includes(term) || hint.toLowerCase().includes(term))).map(([key, label, icon, hint]) => ({ key: `s-${key}`, icon, title: label, caption: hint, run: () => onSection(key) })),
    ...orders.map(o => ({ key: `o-${o.id}`, icon: 'receipt' as IconName, title: o.orderNumber, caption: `${o.customerName} · ${money(o.total)}`, run: () => onOrder(o.id) })),
    ...products.map(p => ({ key: `p-${p.id}`, icon: 'box' as IconName, title: p.name, caption: `${money(p.price)} · ${p.stock} dona${p.active ? '' : ' · yashirin'}`, run: () => onProduct(p) })),
  ], [term, orders, products]);
  const move = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>('[data-hit]') ?? []); if (!items.length) return;
    e.preventDefault(); const at = items.indexOf(document.activeElement as HTMLElement);
    items[e.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length - 1 : at - 1)].focus();
  };
  return <Modal title="Qidirish" subtitle="Buyurtma raqami, mijoz, telefon, mahsulot yoki boʻlim" onClose={onClose}>
    <div className="gsearch" ref={box} onKeyDown={move}>
      <label className="gsearch-field"><Icon name="search" size={20} /><input className="input" autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Masalan: FM-12, Dilnoza, 90 123, kabel" aria-label="Qidiruv soʻrovi" onKeyDown={e => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); hits[0].run(); } }} /></label>
      {state === 'loading' && <p className="t-caption" role="status"><span className="spinner" /> Qidirilmoqda…</p>}
      {state === 'error' && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>Qidiruv bajarilmadi. Aloqani tekshirib, qayta yozing.</div></div>}
      {term.length >= 2 && state === '' && !hits.length && <EmptyState icon="search" title="Hech narsa topilmadi" text="Buyurtma raqamining oxirgi belgilarini, mijoz ismini yoki telefonning bir qismini yozib koʻring." />}
      {term.length < 2 && <p className="t-caption">Kamida 2 ta belgi yozing. ↑ ↓ — tanlash, Enter — ochish, Esc — yopish.</p>}
      {hits.length > 0 && <ul className="gsearch-list" role="listbox" aria-label="Natijalar">{hits.map(h => <li key={h.key}><button type="button" data-hit className="nav-row-card" onClick={h.run}><span className="row-chip" aria-hidden="true"><Icon name={h.icon} size={20} /></span><span className="row-text"><strong>{h.title}</strong><span className="t-caption">{h.caption}</span></span><Icon name="chevron" size={18} /></button></li>)}</ul>}
    </div>
  </Modal>;
}

export const SHORTCUTS: [string, string][] = [['Ctrl/⌘ K yoki /', 'Qidirish'], ['G, keyin D', 'Boshqaruv paneli'], ['G, keyin O', 'Buyurtmalar'], ['G, keyin P', 'Mahsulotlar'], ['G, keyin K', 'Kategoriyalar'], ['G, keyin C', 'Kuryerlar'], ['G, keyin S', 'Sozlamalar'], ['N', 'Yangi mahsulot (Mahsulotlar boʻlimida)'], ['R', 'Roʻyxatni yangilash'], ['?', 'Shu roʻyxat'], ['Esc', 'Oynani yopish']];
export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return <Modal title="Klaviatura yorliqlari" subtitle="Kompyuterda: maydonga yozayotganda ishlamaydi" onClose={onClose} size="sm">
    <dl className="shortcut-list">{SHORTCUTS.map(([keys, what]) => <div key={keys}><dt><kbd>{keys}</kbd></dt><dd>{what}</dd></div>)}</dl>
  </Modal>;
}

export const KIND_GROUP: Record<string, 'order' | 'courier' | 'other'> = { new_order: 'order', cancelled: 'order', delivery_confirmed: 'order', delivery_disputed: 'order', courier_declined: 'courier', assigned: 'courier', accepted: 'courier', handed_over: 'courier', courier: 'courier' };
/**
 * Notification history: the last 30 staff notifications kept by the server (`GET /admin/notifications?after=0`),
 * read/unread per person on this device. A server-side read state, search and archive need the future notification
 * engine (Phase 05+); nothing here pretends to have them. Phase 12: shown only while `notification_center` is off.
 */
export function NotificationHistory({ request, staffKey, onOpenOrder, onClose }: { request: Request; staffKey: string; onOpenOrder: (id: number) => void; onClose: () => void }) {
  const storeKey = `fayz_notice_read_${staffKey}`;
  const [items, setItems] = useState<Notice[] | null>(null); const [error, setError] = useState(''); const [filter, setFilter] = useState<'all' | 'unread' | 'order' | 'courier'>('all');
  const [read, setRead] = useState<{ upTo: number; ids: number[] }>(() => { try { return { upTo: 0, ids: [], ...JSON.parse(localStorage.getItem(storeKey) || '{}') }; } catch { return { upTo: 0, ids: [] }; } });
  const load = () => { setError(''); request<{ notifications: Notice[] }>('/admin/notifications?after=0').then(r => setItems(r.notifications)).catch(e => setError(friendlyError(e))); };
  useEffect(load, []);
  const save = (next: typeof read) => { setRead(next); localStorage.setItem(storeKey, JSON.stringify({ upTo: next.upTo, ids: next.ids.slice(-200) })); };
  const isRead = (n: Notice) => n.id <= read.upTo || read.ids.includes(n.id);
  const unread = (items || []).filter(n => !isRead(n)).length;
  const shown = (items || []).filter(n => filter === 'all' || (filter === 'unread' ? !isRead(n) : (KIND_GROUP[n.kind] || 'other') === filter));
  return <section className="notice-center" aria-label="Bildirishnomalar tarixi">
    <div className="section-row"><h3 className="t-h2">Tarix <span className="t-caption num">{unread ? `${unread} ta oʻqilmagan` : ''}</span></h3>{unread > 0 && <button type="button" className="link-btn" onClick={() => save({ upTo: Math.max(...(items || []).map(n => n.id)), ids: [] })}>Hammasi oʻqildi</button>}</div>
    <div className="chips-row" role="group" aria-label="Bildirishnoma turi">{([['all', 'Hammasi'], ['unread', 'Oʻqilmagan'], ['order', 'Buyurtmalar'], ['courier', 'Kuryer']] as const).map(([k, label]) => <button key={k} type="button" className={`chip${filter === k ? ' active' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}</div>
    {error ? <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}<div className="banner-actions"><button type="button" className="btn btn-sm btn-secondary" onClick={load}><Icon name="refresh" size={16} />Qayta urinish</button></div></div></div>
      : items === null ? <p className="t-caption" role="status"><span className="spinner" /> Yuklanmoqda…</p>
      : !shown.length ? <EmptyState icon="bell" title={items.length ? 'Bu boʻlimda xabar yoʻq' : 'Yangi xabar yoʻq'} text={items.length ? 'Boshqa filtrni tanlang.' : 'Yangi buyurtma yoki kuryer xabari tushganda shu yerda koʻrinadi. Server oxirgi 30 ta xabarni saqlaydi.'} />
      : <ul className="row-list notice-list">{shown.map(n => <li key={n.id}><button type="button" className={`nav-row-card${isRead(n) ? '' : ' unread'}`} onClick={() => { if (!isRead(n)) save({ ...read, ids: [...read.ids, n.id] }); if (n.orderId) { onClose(); onOpenOrder(n.orderId); } }}>
        <span className="row-chip" aria-hidden="true"><Icon name={KIND_GROUP[n.kind] === 'courier' ? 'courier' : 'receipt'} size={20} /></span>
        <span className="row-text"><strong>{n.title}</strong><span className="t-caption">{n.body}</span><span className="t-caption num">{formatDateTime(n.createdAt)}</span></span>
        {!isRead(n) && <span className="unseen-dot" aria-label="Oʻqilmagan" />}</button></li>)}</ul>}
  </section>;
}

/** The value after it stopped changing for `ms` (search fields ask the server once per pause, not per key). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setSettled(value), ms); return () => clearTimeout(timer); }, [value, ms]);
  return settled;
}

/** Last section and list filters of each staff member on this device («ish joyi»). Server-side workspaces need the
 * future CRM/staff module; this only restores where the person left off. */
export type Workspace = { view?: string; orderStatus?: string; orderSort?: string; paymentFilter?: string; productFilter?: string; productSort?: string };
export const workspace = {
  read: (id: number): Workspace => { try { return JSON.parse(localStorage.getItem(`fayz_admin_ws_${id}`) || '{}'); } catch { return {}; } },
  write: (id: number, ws: Workspace) => { try { localStorage.setItem(`fayz_admin_ws_${id}`, JSON.stringify(ws)); } catch { /* storage full: not critical */ } },
};
