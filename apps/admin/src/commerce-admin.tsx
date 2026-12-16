// Admin → Aksiyalar (V2.0 Phase 08): promotions and promo codes, customer points, commercial policy, figures; plus the
// price breakdown and partial return inside an order. The server checks every rule and role again; amounts shown in the
// preview come from the same engine that prices real checkouts.
import { useEffect, useRef, useState } from 'react';
import type { Category, Product } from '@fayz/shared';
import { money } from '@fayz/shared';
import type { CommercePolicy, PromoRules } from '@fayz/shared/src/pricing';
import { Icon } from '../../../packages/ui/src/Icon';
import { NumberInput } from '../../../packages/ui/src/NumberInput';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { ConfirmDialog, EmptyState, Field, MetricCard, Modal, Panel, Toggle } from './components';
import type { Request } from './expansion';

type Kind = 'percent' | 'fixed' | 'bxgy' | 'gift' | 'bundle' | 'free_delivery';
type Audience = 'all' | 'customers' | 'first' | 'repeat';
type Draft = { name: string; nameRu: string; code: string | null; kind: Kind; target: 'items' | 'cart'; campaign: 'regular' | 'temporary' | 'seasonal'; audience: Audience; rules: PromoRules; stackable: boolean; priority: number; totalLimit: number | null; customerLimit: number | null; startsAt: string | null; endsAt: string | null };
type Promo = Draft & { id: number; version: number; enabled: boolean; state: 'active' | 'scheduled' | 'ended' | 'disabled' | 'cancelled'; uses: number; discount: number };
type Person = { id: number; name: string; phone: string | null; balance?: number };
type Breakdown = { lines: { name: string; quantity: number; gross: number; net: number; bonus: number; gift: boolean }[]; subtotal: number; productDiscount: number; cartDiscount: number; promoDiscount: number; discountTotal: number; bonus: { points: number; amount: number }; delivery: { base: number; discount: number; fee: number; pending: boolean }; total: number; earnPoints: number; promotions: { id: number; name: string; code: string | null; amount: number; delivery: number }[]; promo?: { status: string; reason: string | null } | null; notices?: { name: string }[] };

const KIND: Record<Kind, string> = { percent: 'Foizli chegirma', fixed: 'Qatʼiy summa', bxgy: 'X olsang Y bepul', gift: 'Sovgʻa', bundle: 'Komplekt', free_delivery: 'Bepul yetkazish' };
const STATE: Record<Promo['state'], [string, string]> = { active: ['Faol', 'badge-ok'], scheduled: ['Rejalashtirilgan', 'badge-confirmed'], ended: ['Tugagan', ''], disabled: ['Oʻchirilgan', ''], cancelled: ['Bekor qilingan', 'badge-cancelled'] };
const AUDIENCE: Record<Audience, string> = { all: 'Barcha mijozlar', customers: 'Tanlangan mijozlar', first: 'Birinchi xarid', repeat: 'Takroriy xarid' };
const ACTION: Record<string, string> = { create: 'Yaratildi', update: 'Tahrirlandi', enable: 'Yoqildi', disable: 'Toʻxtatildi', cancel: 'Bekor qilindi' };
const LEDGER: Record<string, string> = { EARN: 'Xarid uchun', REDEEM: 'Ishlatildi', EXPIRE: 'Muddati tugadi', ADJUST: 'Qoʻlda tuzatish', REVERSE: 'Qaytarish' };
const blank: Draft = { name: '', nameRu: '', code: null, kind: 'percent', target: 'items', campaign: 'regular', audience: 'all', rules: { scope: { type: 'all', ids: [] } }, stackable: false, priority: 0, totalLimit: null, customerLimit: null, startsAt: null, endsAt: null };
// The shop works in Tashkent time (UTC+5, no DST) wherever this browser is.
const toLocal = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 5 * 3600_000).toISOString().slice(0, 16) : '');
const fromLocal = (v: string) => (v ? new Date(v + ':00+05:00').toISOString() : null);
export const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const percent = (bp: number | undefined) => `${(bp || 0) / 100}%`;
const summary = (p: Draft) => p.kind === 'percent' ? `−${percent(p.rules.value)}` : p.kind === 'fixed' ? `−${money(p.rules.value || 0)}${p.target === 'items' ? ' / dona' : ''}` : p.kind === 'bxgy' ? `${p.rules.buy}+${p.rules.get}` : p.kind === 'gift' ? `${p.rules.buy} ta olsa sovgʻa` : p.kind === 'bundle' ? `Komplekt ${money(p.rules.bundle?.price || 0)}` : 'Yetkazish 0 soʻm';
export const post = (body: unknown, method = 'POST') => ({ method, body: JSON.stringify(body) });
export const ErrorBox = ({ text }: { text: string }) => text ? <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{text}</div></div> : null;
export const Loading = () => <div className="skeleton" style={{ height: 120, borderRadius: 16 }} />;

/** Percent field stored in basis points (12,5 % = 1250). */
function PercentInput({ bp, onChange, label }: { bp: number | undefined; onChange: (bp: number) => void; label: string }) {
  const [text, setText] = useState(bp ? String(bp / 100) : '');
  useEffect(() => { if (Math.round(Number(text.replace(',', '.')) * 100) !== (bp || 0)) setText(bp ? String(bp / 100) : ''); }, [bp]);
  return <input className="input num" inputMode="decimal" aria-label={label} placeholder="0" value={text} onChange={e => { const v = e.target.value.replace(/[^\d.,]/g, '').slice(0, 6), n = Math.round(Number(v.replace(',', '.')) * 100); setText(v); if (Number.isFinite(n)) onChange(Math.min(10_000, n)); }} />;
}

type Picked = { productId: number; variantId: number | null; name: string };
/** Product search with variants; `single` replaces the choice instead of adding to it. */
function ProductPicker({ request, label, onPick, variants }: { request: Request; label: string; onPick: (p: Picked) => void; variants: boolean }) {
  const [q, setQ] = useState(''); const [list, setList] = useState<Product[]>([]); const [open, setOpen] = useState<(Product & { variants?: { id: number; label: string }[] }) | null>(null); const [error, setError] = useState('');
  useEffect(() => { if (q.trim().length < 2) { setList([]); return; } let live = true; const timer = setTimeout(() => request<{ products: Product[] }>(`/admin/products?q=${encodeURIComponent(q.trim())}&limit=8`).then(r => { if (live) setList(r.products); }).catch(e => { if (live) setError(friendlyError(e)); }), 300); return () => { live = false; clearTimeout(timer); }; }, [q]);
  const done = (p: Picked) => { onPick(p); setQ(''); setList([]); setOpen(null); };
  const choose = async (p: Product) => {
    if (!variants || !p.variantCount) { done({ productId: p.id, variantId: null, name: p.name }); return; }
    try { setOpen((await request<{ product: Product & { variants: { id: number; label: string }[] } }>(`/admin/products/${p.id}`)).product); } catch (e) { setError(friendlyError(e)); }
  };
  return <div className="picker"><Field label={label}><input className="input" type="search" value={q} placeholder="Nomi boʻyicha qidiring" onChange={e => { setQ(e.target.value); setOpen(null); }} /></Field>
    <ErrorBox text={error} />
    {open ? <div className="picker-list" role="group" aria-label="Variant">{open.variants?.map(v => <button key={v.id} type="button" onClick={() => done({ productId: open.id, variantId: v.id, name: `${open.name} (${v.label})` })}>{open.name} · {v.label}</button>)}</div>
      : list.length > 0 && <div className="picker-list">{list.map(p => <button key={p.id} type="button" onClick={() => void choose(p)}>{p.name}<span className="t-caption num"> · {money(p.price)}</span></button>)}</div>}
  </div>;
}
function PersonPicker({ request, onPick }: { request: Request; onPick: (p: Person) => void }) {
  const [q, setQ] = useState(''); const [list, setList] = useState<Person[] | null>(null); const [error, setError] = useState('');
  useEffect(() => { if (q.trim().length < 2) { setList(null); return; } let live = true; const timer = setTimeout(() => request<{ customers: Person[] }>(`/admin/commerce/customers?q=${encodeURIComponent(q.trim())}`).then(r => { if (live) setList(r.customers); }).catch(e => { if (live) setError(friendlyError(e)); }), 300); return () => { live = false; clearTimeout(timer); }; }, [q]);
  return <div className="picker"><Field label="Mijozni qidirish"><input className="input" type="search" value={q} placeholder="Ism yoki telefon" onChange={e => setQ(e.target.value)} /></Field><ErrorBox text={error} />
    {list && (list.length ? <div className="picker-list">{list.map(p => <button key={p.id} type="button" onClick={() => { onPick(p); setQ(''); setList(null); }}>{p.name || 'Ismsiz'}<span className="t-caption num"> · {p.phone || 'telefonsiz'}{p.balance !== undefined ? ` · ${num(p.balance)} ball` : ''}</span></button>)}</div> : <p className="t-caption">Topilmadi. Faqat hisob ochgan mijozlar chiqadi.</p>)}
  </div>;
}
const Chips = ({ items, onRemove }: { items: { key: string; name: string }[]; onRemove: (key: string) => void }) => items.length ? <div className="pick-chips">{items.map(i => <span key={i.key} className="pick-chip"><span>{i.name}</span><button type="button" aria-label={`${i.name} — olib tashlash`} onClick={() => onRemove(i.key)}><Icon name="close" size={14} /></button></span>)}</div> : null;

export function Lines({ p }: { p: Breakdown }) {
  return <ul className="line-items">
    <li><span className="li-name">Mahsulotlar summasi</span><span className="num">{money(p.subtotal)}</span></li>
    {p.promotions.map(x => <li key={x.id}><span className="li-name">{x.code ? `Promokod ${x.code}` : x.name}{x.delivery ? ' (yetkazish)' : ''}</span><span className="num">−{money(x.amount + x.delivery)}</span></li>)}
    {p.bonus.amount > 0 && <li><span className="li-name">Bonus ball ({num(p.bonus.points)})</span><span className="num">−{money(p.bonus.amount)}</span></li>}
  </ul>;
}

/** A personal offer started in «Mijozlar» (Phase 09): the editor opens with these customers already chosen. */
export type Offer = { people: { id: number; name: string }[]; name: string };
function Editor({ request, categories, initial, people = [], onClose, onSaved }: { request: Request; categories: Category[]; initial: Draft & { id?: number; version?: number }; people?: Offer['people']; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(people.map(p => ['c' + p.id, p.name || `#${p.id}`]))); const [sample, setSample] = useState<(Picked & { quantity: number })[]>([]); const [preview, setPreview] = useState<Breakdown | null>(null);
  const set = (patch: Partial<Draft>) => { setD(o => ({ ...o, ...patch })); setPreview(null); }, rules = (patch: Partial<PromoRules>) => set({ rules: { ...d.rules, ...patch } });
  const scope = d.rules.scope, key = (p: { productId: number; variantId?: number | null }) => `${p.productId}:${p.variantId || 0}`;
  // Names of what an existing promotion refers to.
  useEffect(() => {
    const ids = new Set([...(scope.type === 'products' ? scope.ids : []), ...(d.rules.gift ? [d.rules.gift.productId] : []), ...(d.rules.bundle?.items.map(i => i.productId) || [])]);
    [...ids].slice(0, 30).forEach(pid => void request<{ product: Product & { variants?: { id: number; label: string }[] } }>(`/admin/products/${pid}`).then(r => setNames(o => ({ ...o, [`${pid}:0`]: r.product.name, ...Object.fromEntries((r.product.variants || []).map(v => [`${pid}:${v.id}`, `${r.product.name} (${v.label})`])) }))).catch(() => undefined));
    if (initial.id && d.rules.customers?.length) void request<{ customers: Person[] }>(`/admin/promotions/${initial.id}`).then(r => setNames(o => ({ ...o, ...Object.fromEntries(r.customers.map(c => ['c' + c.id, c.name || c.phone || `#${c.id}`])) }))).catch(() => undefined);
  }, []);
  const remember = (p: Picked) => setNames(o => ({ ...o, [key(p)]: p.name }));
  const body = () => ({ name: d.name, nameRu: d.nameRu, code: d.code?.trim() || null, kind: d.kind, target: d.target, campaign: d.campaign, audience: d.audience, rules: d.rules, stackable: d.stackable, priority: d.priority, totalLimit: d.totalLimit || null, customerLimit: d.customerLimit || null, startsAt: d.startsAt, endsAt: d.endsAt });
  const run = async (task: () => Promise<void>) => { setBusy(true); setError(''); try { await task(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  const save = (e: React.FormEvent) => { e.preventDefault(); void run(async () => { await request(d.id ? `/admin/promotions/${d.id}` : '/admin/promotions', post(d.id ? { ...body(), version: d.version } : body(), d.id ? 'PUT' : 'POST')); onSaved(); }); };
  const tryIt = () => run(async () => setPreview((await request<{ quote: Breakdown }>('/admin/promotions/preview', post({ items: sample.map(s => ({ productId: s.productId, variantId: s.variantId, quantity: s.quantity })), draft: body(), ...(d.id ? { id: d.id } : {}) }))).quote));
  const discount = d.kind === 'percent' || d.kind === 'fixed';
  return <Modal as="form" size="lg" onSubmit={save} title={d.id ? 'Aksiyani tahrirlash' : 'Yangi aksiya'} subtitle="Saqlangach oʻchirilgan holatda turadi — roʻyxatda alohida yoqiladi" onClose={onClose}
    footer={<><button type="button" className="btn btn-quiet" onClick={onClose}>Bekor qilish</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Kuting...' : 'Saqlash'}</button></>}>
    <div className="form-grid promo-form">
      {error && <div className="wide"><ErrorBox text={error} /></div>}
      <Field label="Nomi (oʻzbekcha)"><input className="input" required minLength={2} maxLength={80} value={d.name} onChange={e => set({ name: e.target.value })} /></Field>
      <Field label="Nomi (ruscha)" hint="Boʻsh boʻlsa oʻzbekcha nom koʻrinadi"><input className="input" maxLength={80} value={d.nameRu} onChange={e => set({ nameRu: e.target.value })} /></Field>
      <Field label="Turi"><select className="input" value={d.kind} onChange={e => { const kind = e.target.value as Kind; set({ kind, target: kind === 'free_delivery' ? 'cart' : 'items', rules: { scope: d.rules.scope, minSubtotal: d.rules.minSubtotal, minQuantity: d.rules.minQuantity, customers: d.rules.customers, ...(kind === 'bxgy' ? { buy: 2, get: 1 } : kind === 'gift' ? { buy: 2 } : kind === 'bundle' ? { bundle: { items: [], price: 0 } } : {}) } }); }}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Promokod" hint="Boʻsh boʻlsa aksiya avtomatik qoʻllanadi"><input className="input" maxLength={24} autoCapitalize="characters" value={d.code || ''} placeholder="Masalan: BAHOR10" onChange={e => set({ code: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') || null })} /></Field>
      {d.kind === 'percent' && <Field label="Chegirma, %"><PercentInput label="Chegirma foizi" bp={d.rules.value} onChange={value => rules({ value })} /></Field>}
      {d.kind === 'fixed' && <Field label="Chegirma summasi"><NumberInput value={d.rules.value || 0} onChange={value => rules({ value })} suffix="soʻm" /></Field>}
      {discount && <Field label="Nimaga qoʻllanadi"><select className="input" value={d.target} onChange={e => set({ target: e.target.value as Draft['target'] })}><option value="items">Har bir mahsulotga</option><option value="cart">Savat summasiga</option></select></Field>}
      {(d.kind === 'bxgy' || d.kind === 'gift') && <Field label={d.kind === 'bxgy' ? 'Nechta toʻlanadi (X)' : 'Nechta xaridga bitta sovgʻa'}><NumberInput value={d.rules.buy || 0} max={50} onChange={buy => rules({ buy })} /></Field>}
      {d.kind === 'bxgy' && <Field label="Nechtasi bepul (Y)" hint="Eng arzonlari bepul boʻladi"><NumberInput value={d.rules.get || 0} max={50} onChange={get => rules({ get })} /></Field>}
      {d.kind === 'gift' && <div className="wide"><ProductPicker request={request} variants label="Sovgʻa mahsuloti (ombordan olinadi)" onPick={p => { remember(p); rules({ gift: { productId: p.productId, variantId: p.variantId, quantity: 1 } }); }} /><Chips items={d.rules.gift ? [{ key: 'g', name: names[key(d.rules.gift)] || `#${d.rules.gift.productId}` }] : []} onRemove={() => rules({ gift: undefined })} /></div>}
      {d.kind === 'bundle' && <><Field label="Komplekt narxi"><NumberInput value={d.rules.bundle?.price || 0} onChange={price => rules({ bundle: { items: d.rules.bundle?.items || [], price } })} suffix="soʻm" /></Field>
        <div className="wide"><ProductPicker request={request} variants label="Komplekt tarkibiga qoʻshish" onPick={p => { remember(p); const items = d.rules.bundle?.items || [], at = items.findIndex(i => key(i) === key(p)); rules({ bundle: { price: d.rules.bundle?.price || 0, items: at >= 0 ? items.map((i, n) => n === at ? { ...i, quantity: i.quantity + 1 } : i) : [...items, { productId: p.productId, variantId: p.variantId, quantity: 1 }] } }); }} />
          <Chips items={(d.rules.bundle?.items || []).map(i => ({ key: key(i), name: `${names[key(i)] || '#' + i.productId} × ${i.quantity}` }))} onRemove={k => rules({ bundle: { price: d.rules.bundle!.price, items: d.rules.bundle!.items.filter(i => key(i) !== k) } })} /></div></>}
      {d.kind !== 'bundle' && <><Field label="Qaysi mahsulotlar"><select className="input" value={scope.type} onChange={e => rules({ scope: { type: e.target.value as PromoRules['scope']['type'], ids: [] } })}><option value="all">Hammasi</option><option value="categories">Kategoriyalar</option><option value="products">Tanlangan mahsulotlar</option><option value="variants">Tanlangan variantlar</option></select></Field>
        {scope.type === 'categories' && <div className="wide pick-chips" role="group" aria-label="Kategoriyalar">{categories.map(c => { const on = scope.ids.includes(c.id); return <button key={c.id} type="button" className={`chip${on ? ' active' : ''}`} aria-pressed={on} onClick={() => rules({ scope: { type: 'categories', ids: on ? scope.ids.filter(i => i !== c.id) : [...scope.ids, c.id] } })}>{c.name}</button>; })}</div>}
        {(scope.type === 'products' || scope.type === 'variants') && <div className="wide"><ProductPicker request={request} variants={scope.type === 'variants'} label="Mahsulot qoʻshish" onPick={p => { const id = scope.type === 'variants' ? p.variantId : p.productId; if (!id) { setError('Bu mahsulotda variant yoʻq — «Tanlangan mahsulotlar»ni tanlang'); return; } setNames(o => ({ ...o, [scope.type[0] + id]: p.name })); if (!scope.ids.includes(id)) rules({ scope: { ...scope, ids: [...scope.ids, id] } }); }} />
          <Chips items={scope.ids.map(id => ({ key: String(id), name: names[scope.type[0] + id] || names[`${id}:0`] || `#${id}` }))} onRemove={k => rules({ scope: { ...scope, ids: scope.ids.filter(i => String(i) !== k) } })} /></div>}</>}
      <Field label="Minimal savat summasi"><NumberInput value={d.rules.minSubtotal || 0} onChange={minSubtotal => rules({ minSubtotal })} suffix="soʻm" /></Field>
      <Field label="Minimal mahsulot soni"><NumberInput value={d.rules.minQuantity || 0} max={999} onChange={minQuantity => rules({ minQuantity })} /></Field>
      <Field label="Maksimal chegirma" hint="0 — cheklanmagan"><NumberInput value={d.rules.maxDiscount || 0} onChange={maxDiscount => rules({ maxDiscount })} suffix="soʻm" /></Field>
      <Field label="Kimlar uchun"><select className="input" value={d.audience} onChange={e => set({ audience: e.target.value as Audience })}>{Object.entries(AUDIENCE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      {d.audience === 'customers' && <div className="wide"><PersonPicker request={request} onPick={p => { setNames(o => ({ ...o, ['c' + p.id]: p.name || p.phone || `#${p.id}` })); rules({ customers: [...new Set([...(d.rules.customers || []), p.id])] }); }} /><Chips items={(d.rules.customers || []).map(id => ({ key: String(id), name: names['c' + id] || `#${id}` }))} onRemove={k => rules({ customers: d.rules.customers!.filter(i => String(i) !== k) })} /></div>}
      <Field label="Boshlanishi (Toshkent vaqti)"><input className="input" type="datetime-local" value={toLocal(d.startsAt)} onChange={e => set({ startsAt: fromLocal(e.target.value) })} /></Field>
      <Field label="Tugashi (Toshkent vaqti)"><input className="input" type="datetime-local" value={toLocal(d.endsAt)} onChange={e => set({ endsAt: fromLocal(e.target.value) })} /></Field>
      <Field label="Aksiya davri"><select className="input" value={d.campaign} onChange={e => set({ campaign: e.target.value as Draft['campaign'] })}><option value="regular">Doimiy</option><option value="temporary">Vaqtinchalik</option><option value="seasonal">Mavsumiy</option></select></Field>
      <Field label="Umumiy foydalanish limiti" hint="0 — cheklanmagan"><NumberInput value={d.totalLimit || 0} max={10_000_000} onChange={v => set({ totalLimit: v || null })} /></Field>
      <Field label="Bir mijozga limit" hint="0 — cheklanmagan"><NumberInput value={d.customerLimit || 0} max={10_000} onChange={v => set({ customerLimit: v || null })} /></Field>
      <Field label="Ustuvorlik" hint="Tejash teng boʻlsa, kattasi qoʻllanadi"><NumberInput allowNegative value={d.priority} max={100} onChange={priority => set({ priority })} /></Field>
      <div className="wide"><Toggle label="Boshqa aksiyalar bilan qoʻshiladi" hint="Faqat siyosat aksiyalarni qoʻshishga ruxsat bersa ishlaydi" checked={d.stackable} onChange={stackable => set({ stackable })} /></div>
      <section className="wide promo-preview"><h3 className="t-h2">Oldindan koʻrish</h3>
        <ProductPicker request={request} variants label="Sinov savatiga mahsulot qoʻshish" onPick={p => { setPreview(null); setSample(list => list.some(s => key(s) === key(p)) ? list.map(s => key(s) === key(p) ? { ...s, quantity: s.quantity + 1 } : s) : [...list, { ...p, quantity: 1 }]); }} />
        <Chips items={sample.map(s => ({ key: key(s), name: `${s.name} × ${s.quantity}` }))} onRemove={k => { setPreview(null); setSample(list => list.filter(s => key(s) !== k)); }} />
        {sample.length > 0 && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void tryIt()}>Hisoblash</button>}
        {preview && <div role="status"><Lines p={preview} /><p className="preview-total"><span>Jami (yetkazishsiz)</span><strong className="num">{money(preview.total - preview.delivery.fee)}</strong></p>{!preview.promotions.length && <p className="t-caption">Bu savatga aksiya qoʻllanmaydi — shartlarni tekshiring.</p>}{preview.notices?.map(n => <p key={n.name} className="t-caption">«{n.name}»: sovgʻa omborda yoʻq</p>)}</div>}
      </section>
    </div>
  </Modal>;
}

function Promotions({ request, categories, offer, onOfferDone }: { request: Request; categories: Category[]; offer?: Offer | null; onOfferDone?: () => void }) {
  const [list, setList] = useState<Promo[] | null>(null); const [error, setError] = useState(''); const [edit, setEdit] = useState<(Draft & { id?: number; version?: number }) | null>(() => offer ? { ...blank, name: `Shaxsiy: ${offer.name}`.slice(0, 80), audience: 'customers', target: 'cart', rules: { ...blank.rules, customers: offer.people.map(p => p.id) } } : null);
  const closeEdit = () => { setEdit(null); onOfferDone?.(); };
  const [ask, setAsk] = useState<{ p: Promo; action: 'enable' | 'disable' | 'cancel' } | null>(null); const [busy, setBusy] = useState(false); const [filter, setFilter] = useState('');
  const [detail, setDetail] = useState<{ promotion: Promo; history: { version: number; action: string; createdAt: string; admin: string }[]; orders: { id: number; orderNumber: string; amount: number; status: string; createdAt: string }[] } | null>(null);
  const load = () => request<{ promotions: Promo[] }>('/admin/promotions').then(r => { setList(r.promotions); setError(''); }).catch(e => setError(friendlyError(e)));
  useEffect(() => { void load(); }, []);
  const apply = async () => { if (!ask) return; setBusy(true); try { await request(`/admin/promotions/${ask.p.id}/state`, post({ action: ask.action, version: ask.p.version })); setAsk(null); await load(); } catch (e) { setAsk(null); setError(friendlyError(e)); void request<{ promotions: Promo[] }>('/admin/promotions').then(r => setList(r.promotions)).catch(() => undefined); } finally { setBusy(false); } };
  const texts = { enable: ['Aksiyani yoqish', 'mijozlarga koʻrinadi va yangi buyurtmalar narxiga taʼsir qiladi', 'Ha, yoqish'], disable: ['Aksiyani toʻxtatish', 'yangi buyurtmalarga qoʻllanmaydi. Berilgan buyurtmalar oʻzgarmaydi; keyin qayta yoqish mumkin', 'Toʻxtatish'], cancel: ['Aksiyani bekor qilish', 'butunlay yopiladi va qayta yoqilmaydi. Berilgan buyurtmalar va tarix saqlanadi', 'Ha, bekor qilish'] } as const;
  const shown = list?.filter(p => !filter || (filter === 'code' ? !!p.code : p.state === filter));
  return <>
    <div className="section-row"><div className="seg-chips" role="group" aria-label="Filtr">{[['', 'Hammasi'], ['active', 'Faol'], ['scheduled', 'Rejada'], ['code', 'Promokodlar'], ['ended', 'Tugagan']].map(([k, l]) => <button key={k} type="button" className={`chip${filter === k ? ' active' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div><button type="button" className="btn btn-primary" onClick={() => setEdit(blank)}><Icon name="plus" size={18} />Yangi aksiya</button></div>
    <ErrorBox text={error} />
    {!shown && !error && <Loading />}
    {shown && !shown.length && <EmptyState icon="tag" title="Aksiya yoʻq" text="Chegirma, promokod, sovgʻa yoki komplekt yarating." />}
    {!!shown?.length && <div className="promo-list">{shown.map(p => <article key={p.id} className="panel promo-card">
      <div className="promo-head"><div><strong>{p.name}</strong><span className="t-caption">{KIND[p.kind]} · {summary(p)}{p.code ? <> · <code>{p.code}</code></> : ''}</span></div><span className={`badge ${STATE[p.state][1]}`}>{STATE[p.state][0]}</span></div>
      <div className="t-caption num">{AUDIENCE[p.audience]}{p.startsAt ? ` · ${formatDateTime(p.startsAt)} dan` : ''}{p.endsAt ? ` · ${formatDateTime(p.endsAt)} gacha` : ' · muddatsiz'}</div>
      <div className="t-caption num">Ishlatildi: {p.uses}{p.totalLimit ? ` / ${p.totalLimit}` : ''} · Berilgan chegirma: {money(p.discount)}</div>
      <div className="form-actions promo-actions">
        {(p.state === 'disabled') && <button type="button" className="btn btn-sm btn-primary" onClick={() => setAsk({ p, action: 'enable' })}>Yoqish</button>}
        {(p.state === 'active' || p.state === 'scheduled') && <button type="button" className="btn btn-sm btn-secondary" onClick={() => setAsk({ p, action: 'disable' })}>Toʻxtatish</button>}
        {p.state !== 'cancelled' && <button type="button" className="btn btn-sm btn-secondary" onClick={() => setEdit(p)}>Tahrirlash</button>}
        <button type="button" className="btn btn-sm btn-quiet" onClick={() => void request<typeof detail>(`/admin/promotions/${p.id}`).then(setDetail).catch(e => setError(friendlyError(e)))}>Tarix</button>
        {p.state !== 'cancelled' && <button type="button" className="btn btn-sm btn-quiet danger-text" onClick={() => setAsk({ p, action: 'cancel' })}>Bekor qilish</button>}
      </div>
    </article>)}</div>}
    {edit && <Editor request={request} categories={categories} initial={edit} people={offer?.people} onClose={closeEdit} onSaved={() => { closeEdit(); void load(); }} />}
    {ask && <ConfirmDialog title={texts[ask.action][0]} text={`«${ask.p.name}» (${summary(ask.p)}) ${texts[ask.action][1]}.`} confirmLabel={texts[ask.action][2]} cancelLabel="Orqaga" busy={busy} onConfirm={() => void apply()} onCancel={() => setAsk(null)} />}
    {detail && <Modal title={detail.promotion.name} subtitle={`${detail.promotion.uses} marta ishlatildi · ${money(detail.promotion.discount)}`} onClose={() => setDetail(null)}>
      <h3 className="t-h2">Oʻzgarishlar</h3><ul className="line-items">{detail.history.map(h => <li key={h.version}><span className="li-name">{ACTION[h.action]}<span className="t-caption"> · {h.admin}</span></span><span className="t-caption num">{formatDateTime(h.createdAt)}</span></li>)}</ul>
      <h3 className="t-h2">Soʻnggi buyurtmalar</h3>{detail.orders.length ? <ul className="line-items">{detail.orders.map(o => <li key={o.id}><span className="li-name num">{o.orderNumber}{o.status === 'cancelled' ? ' (bekor)' : ''}</span><span className="num">−{money(o.amount)}</span></li>)}</ul> : <p className="t-caption">Hali ishlatilmagan.</p>}
    </Modal>}
  </>;
}

type PolicyInfo = { policy: { version: number; config: CommercePolicy; source: 'test' | 'owner'; createdAt: string } | null; usable: boolean; canEdit: boolean };
// Zeros, not suggestions: the owner types every value.
const emptyPolicy: CommercePolicy = { stacking: 'best_only', promoWithAuto: false, bonusWithPromotions: false, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 0, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 0, minOrderForRedeem: 0, tiers: [] } };
function Policy({ request }: { request: Request }) {
  const [info, setInfo] = useState<PolicyInfo | null>(null); const [p, setP] = useState(emptyPolicy); const [approved, setApproved] = useState(false); const [error, setError] = useState(''); const [saved, setSaved] = useState(''); const [ask, setAsk] = useState(false); const [busy, setBusy] = useState(false);
  const load = () => request<PolicyInfo>('/admin/commerce/policy').then(r => { setInfo(r); if (r.policy) setP(r.policy.config); setApproved(false); }).catch(e => setError(friendlyError(e)));
  useEffect(() => { void load(); }, []);
  if (!info) return error ? <ErrorBox text={error} /> : <Loading />;
  const set = (patch: Partial<CommercePolicy>) => { setP(o => ({ ...o, ...patch })); setSaved(''); }, loyal = (patch: Partial<CommercePolicy['loyalty']>) => set({ loyalty: { ...p.loyalty, ...patch } }), L = p.loyalty;
  const save = async () => { setBusy(true); setError(''); try { await request('/admin/commerce/policy', post({ config: p, approved, baseVersion: info.policy?.version || 0 }, 'PUT')); setSaved('Siyosat saqlandi'); await load(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); setAsk(false); } };
  return <Panel title="Savdo siyosati" subtitle={info.policy ? `${info.policy.version}-versiya · ${formatDateTime(info.policy.createdAt)} · ${info.policy.source === 'owner' ? 'ega tasdiqlagan' : 'sinov qiymatlari'}` : 'Hali kiritilmagan — aksiya va ballar ishlamaydi'}>
    {info.policy?.source !== 'owner' && <div className="banner banner-warning" role="status"><Icon name="alert" size={20} /><div>Bu qiymatlar doʻkon egasi tomonidan tasdiqlanmagan. Haqiqiy doʻkonda aksiya va ballar faqat tasdiqlangandan keyin ishlaydi.</div></div>}
    <ErrorBox text={error} />
    <fieldset className="form-grid policy-form" disabled={!info.canEdit || busy}>
      <Field label="Aksiyalarni qoʻshish"><select className="input" value={p.stacking} onChange={e => set({ stacking: e.target.value as CommercePolicy['stacking'] })}><option value="best_only">Bitta buyurtmaga bitta aksiya (eng foydalisi)</option><option value="stack">«Qoʻshiladi» belgisi borlari birga ishlaydi</option></select></Field>
      <Field label="Minimal sotuv narxi, %" hint="Aksiya mahsulotni shu ulushdan arzon qilmaydi (sovgʻadan tashqari)"><PercentInput label="Minimal narx foizi" bp={p.floorBp} onChange={floorBp => set({ floorBp })} /></Field>
      <Field label="Bepul yetkazish chegarasi"><select className="input" value={p.freeDeliveryBase} onChange={e => set({ freeDeliveryBase: e.target.value as CommercePolicy['freeDeliveryBase'] })}><option value="before_discounts">Aksiyagacha boʻlgan summa boʻyicha</option><option value="after_discounts">Aksiyadan keyingi summa boʻyicha</option></select></Field>
      <Field label="Birinchi xarid taʼrifi"><select className="input" value={p.firstOrder} onChange={e => set({ firstOrder: e.target.value as CommercePolicy['firstOrder'] })}><option value="not_cancelled">Hisobda bekor qilinmagan buyurtma boʻlmasa</option><option value="delivered">Hisobda yetkazilgan buyurtma boʻlmasa</option></select></Field>
      <div className="wide"><Toggle label="Promokod avtomatik aksiya bilan qoʻshiladi" checked={p.promoWithAuto} onChange={promoWithAuto => set({ promoWithAuto })} /></div>
      <div className="wide"><Toggle label="Ball aksiya bor buyurtmada ham ishlatiladi" checked={p.bonusWithPromotions} onChange={bonusWithPromotions => set({ bonusWithPromotions })} /></div>
      <h3 className="t-h2 wide">Bonus ballar</h3>
      <Field label="1 ball qiymati"><NumberInput value={L.pointValue} max={1_000_000} onChange={v => loyal({ pointValue: Math.max(1, v) })} suffix="soʻm" /></Field>
      <Field label="Yigʻish foizi" hint="Mahsulotga toʻlangan puldan"><PercentInput label="Yigʻish foizi" bp={L.earnBp} onChange={earnBp => loyal({ earnBp })} /></Field>
      <Field label="Ball qachon beriladi"><select className="input" value={L.earnWhen} onChange={e => loyal({ earnWhen: e.target.value as typeof L.earnWhen })}><option value="delivered_paid">Yetkazilgan va toʻlangan</option><option value="delivered">Yetkazilgan</option><option value="paid">Toʻlangan</option></select></Field>
      <Field label="Amal qilish muddati, kun" hint="0 — muddatsiz"><NumberInput value={L.ttlDays} max={3650} onChange={ttlDays => loyal({ ttlDays })} /></Field>
      <Field label="Buyurtmaning eng koʻp qancha qismi ball bilan, %"><PercentInput label="Ball ulushi" bp={L.maxRedeemBp} onChange={maxRedeemBp => loyal({ maxRedeemBp })} /></Field>
      <Field label="Ball ishlatish uchun minimal summa"><NumberInput value={L.minOrderForRedeem} onChange={minOrderForRedeem => loyal({ minOrderForRedeem })} suffix="soʻm" /></Field>
      <div className="wide"><span className="field-label">Mijoz darajalari (xaridlar summasi boʻyicha)</span>
        {L.tiers.map((t, i) => { const tier = (patch: Partial<typeof t>) => loyal({ tiers: L.tiers.map((x, n) => n === i ? { ...x, ...patch } : x) }); return <div key={i} className="tier-row"><input className="input" aria-label="Daraja nomi" value={t.name} maxLength={40} onChange={e => tier({ name: e.target.value })} /><NumberInput aria-label="Xaridlar summasi" value={t.minSpent} onChange={minSpent => tier({ minSpent })} suffix="soʻmdan" /><PercentInput label="Daraja foizi" bp={t.earnBp} onChange={earnBp => tier({ earnBp })} /><button type="button" className="icon-btn" aria-label={`${t.name} — oʻchirish`} onClick={() => loyal({ tiers: L.tiers.filter((_, n) => n !== i) })}><Icon name="trash" size={18} /></button></div>; })}
        {L.tiers.length < 6 && <button type="button" className="btn btn-sm btn-secondary" onClick={() => loyal({ tiers: [...L.tiers, { name: ['Standard', 'Silver', 'Gold', 'VIP'][L.tiers.length] || 'Daraja', minSpent: 0, earnBp: L.earnBp }] })}><Icon name="plus" size={16} />Daraja qoʻshish</button>}</div>
      <div className="wide"><Toggle label="Doʻkon egasi sifatida shu qiymatlarni tasdiqlayman" hint="Belgilanmasa, siyosat faqat sinov muhitida ishlaydi" checked={approved} onChange={setApproved} /></div>
    </fieldset>
    {info.canEdit ? <div className="form-actions"><button type="button" className="btn btn-primary" disabled={busy} onClick={() => setAsk(true)}>Saqlash</button>{saved && <span role="status">{saved}</span>}</div> : <p className="t-caption">Siyosatni faqat doʻkon egasi oʻzgartiradi.</p>}
    {ask && <ConfirmDialog title="Savdo siyosatini saqlash" text={`Yangi qiymatlar keyingi buyurtmalardan boshlab qoʻllanadi. Berilgan buyurtmalar oʻzgarmaydi.${approved ? ' Siyosat doʻkon egasi tasdiqlagan deb belgilanadi.' : ' Siyosat sinov qiymati sifatida saqlanadi.'}`} confirmLabel="Saqlash" cancelLabel="Orqaga" busy={busy} onConfirm={() => void save()} onCancel={() => setAsk(false)} />}
  </Panel>;
}

type LoyaltyInfo = { customer: Person; loyalty: { balance: number; spent: number; tier: { name: string | null; earnPercent: number }; history: { id: number; kind: string; points: number; createdAt: string; orderNumber: string | null }[] } };
function Points({ request, owner }: { request: Request; owner: boolean }) {
  const [data, setData] = useState<LoyaltyInfo | null>(null); const [error, setError] = useState(''); const [points, setPoints] = useState(0); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [ask, setAsk] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const open = (id: number) => request<LoyaltyInfo>(`/admin/loyalty/customers/${id}`).then(r => { setData(r); setError(''); }).catch(e => setError(friendlyError(e)));
  const adjust = async () => { if (!data) return; setBusy(true); try { await request(`/admin/loyalty/customers/${data.customer.id}/adjust`, post({ points, reason, requestId: requestId.current })); requestId.current = crypto.randomUUID(); setPoints(0); setReason(''); await open(data.customer.id); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); setAsk(false); } };
  return <Panel title="Mijoz ballari" subtitle="Balans faqat jurnal yozuvlaridan hisoblanadi">
    <PersonPicker request={request} onPick={p => void open(p.id)} /><ErrorBox text={error} />
    {data && <div className="form-stack">
      <div className="metrics"><MetricCard icon="star" label={data.customer.name || data.customer.phone || 'Mijoz'} value={`${num(data.loyalty.balance)} ball`} caption={data.loyalty.tier.name ? `${data.loyalty.tier.name} · ${data.loyalty.tier.earnPercent}%` : undefined} /><MetricCard icon="receipt" label="Yakunlangan xaridlar" value={money(data.loyalty.spent)} /></div>
      {owner && <form className="form-grid" onSubmit={e => { e.preventDefault(); setAsk(true); }}><Field label="Tuzatish (minus — ayirish)"><NumberInput allowNegative value={points} max={100_000_000} onChange={setPoints} /></Field><Field label="Sabab (kamida 5 belgi)"><input className="input" required minLength={5} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></Field><div className="form-actions"><button className="btn btn-secondary" disabled={busy || !points || reason.trim().length < 5}>Tuzatishni yozish</button></div></form>}
      <ul className="line-items">{data.loyalty.history.map(h => <li key={h.id}><span className="li-name">{LEDGER[h.kind] || h.kind}<span className="t-caption num"> · {formatDateTime(h.createdAt)}{h.orderNumber ? ` · ${h.orderNumber}` : ''}</span></span><span className="num">{h.points > 0 ? '+' : '−'}{num(Math.abs(h.points))}</span></li>)}</ul>
    </div>}
    {ask && data && <ConfirmDialog title="Ballarni tuzatish" text={`${data.customer.name || data.customer.phone}: ${points > 0 ? '+' : '−'}${num(Math.abs(points))} ball. Yozuv jurnaldan oʻchirilmaydi.`} confirmLabel="Tasdiqlash" cancelLabel="Orqaga" busy={busy} onConfirm={() => void adjust()} onCancel={() => setAsk(false)} />}
  </Panel>;
}

type Stats = { orders: number; grossSales: number; netSales: number; returns: number; promoCodeOrders: number; discounts: { total: number; delivery: number; returned: number }; bonus: { earned: number; redeemed: number; redeemedAmount: number; returned: number; expired: number }; promotions: { id: number; name: string; code: string | null; orders: number; discount: number; customers: number }[] };
function Figures({ request }: { request: Request }) {
  const today = toLocal(new Date().toISOString()).slice(0, 10); const [from, setFrom] = useState(today.slice(0, 8) + '01'); const [to, setTo] = useState(today); const [s, setS] = useState<Stats | null>(null); const [error, setError] = useState('');
  useEffect(() => { if (!from || !to) return; let live = true; request<Stats>(`/admin/commerce/stats?from=${from}&to=${to}`).then(r => { if (live) { setS(r); setError(''); } }).catch(e => { if (live) setError(friendlyError(e)); }); return () => { live = false; }; }, [from, to]);
  return <><div className="form-grid"><Field label="Boshlanish kuni"><input className="input" type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></Field><Field label="Tugash kuni"><input className="input" type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></Field></div><ErrorBox text={error} />
    {!s && !error && <Loading />}
    {s && <><div className="metrics">
      <MetricCard icon="chart" label="Yalpi sotuv" value={money(s.grossSales)} caption={`${s.orders} ta buyurtma`} /><MetricCard icon="tag" label="Chegirmalar" value={money(s.discounts.total)} caption={`Promokod bilan: ${s.promoCodeOrders} ta`} />
      <MetricCard icon="star" label="Ball bilan toʻlangan" value={money(s.bonus.redeemedAmount)} caption={`Berildi ${num(s.bonus.earned)} · ishlatildi ${num(s.bonus.redeemed)}`} /><MetricCard icon="refresh" label="Qaytarilgan" value={money(s.returns)} caption={`Undagi chegirma ${money(s.discounts.returned)}`} />
      <MetricCard icon="truck" label="Yetkazish chegirmasi" value={money(s.discounts.delivery)} /><MetricCard icon="cash" label="Sof savdo" value={money(s.netSales)} caption="Yetkazishsiz, foyda emas" /></div>
      <Panel title="Aksiyalar boʻyicha">{s.promotions.length ? <ul className="line-items">{s.promotions.map(p => <li key={p.id}><span className="li-name">{p.name}{p.code ? ` (${p.code})` : ''}<span className="t-caption num"> · {p.orders} buyurtma, {p.customers} mijoz</span></span><span className="num">{money(p.discount)}</span></li>)}</ul> : <p className="t-caption">Bu davrda aksiya ishlatilmagan.</p>}</Panel>
      <p className="t-caption">Bekor qilingan buyurtmalar kirmaydi. Tannarx kiritilmagani uchun foyda hisoblanmaydi.</p></>}
  </>;
}

export function CommerceView({ request, categories, role, loyalty, promotions, offer, onOfferDone }: { request: Request; categories: Category[]; role: string; loyalty: boolean; promotions: boolean; offer?: Offer | null; onOfferDone?: () => void }) {
  const tabs = [...(promotions ? [['promos', 'Aksiyalar']] : []), ...(loyalty ? [['points', 'Ballar']] : []), ['policy', 'Siyosat'], ['stats', 'Hisobot']];
  const [tab, setTab] = useState(tabs[0][0]);
  return <><div className="seg-chips" role="tablist">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
    {tab === 'promos' ? <Promotions request={request} categories={categories} offer={offer} onOfferDone={onOfferDone} /> : tab === 'points' ? <Points request={request} owner={role === 'owner'} /> : tab === 'policy' ? <Policy request={request} /> : <Figures request={request} />}</>;
}

// ---------- Inside an order ----------
export type OrderCommerce = { pricing: Breakdown | null; returns: { id: number; money: number; discount: number; bonusPoints: number; earnReversed: number; reason: string; createdAt: string; items: { orderItemId: number; quantity: number }[] }[] };
export function OrderReturns({ order, data, canReturn, request, onChanged }: { order: { id: number; status: string; paymentStatus?: string; paymentMethod?: string; items: { id?: number; name: string; quantity: number }[] }; data: OrderCommerce; canReturn: boolean; request: Request; onChanged: () => void }) {
  const [open, setOpen] = useState(false); const [count, setCount] = useState<Record<number, number>>({}); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const requestId = useRef(crypto.randomUUID());
  const returned = (id?: number) => data.returns.flatMap(r => r.items).filter(i => i.orderItemId === id).reduce((a, i) => a + i.quantity, 0);
  const can = canReturn && order.status === 'delivered' && order.paymentStatus === 'paid' && !['payme', 'click'].includes(order.paymentMethod || '') && order.items.some(i => returned(i.id) < i.quantity);
  const items = order.items.filter(i => i.id && count[i.id]).map(i => ({ orderItemId: i.id!, quantity: count[i.id!] }));
  const send = async () => { setBusy(true); setError(''); try { await request(`/admin/orders/${order.id}/returns`, post({ requestId: requestId.current, reason, items })); requestId.current = crypto.randomUUID(); setOpen(false); setCount({}); setReason(''); onChanged(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  if (!can && !data.returns.length) return null;
  return <section className="od-block"><h4>Qaytarilgan mahsulotlar</h4>
    {data.returns.length > 0 && <ul className="line-items">{data.returns.map(r => <li key={r.id}><span className="li-name">{r.reason}<span className="t-caption num"> · {formatDateTime(r.createdAt)} · {r.items.reduce((a, i) => a + i.quantity, 0)} dona{r.bonusPoints ? ` · +${num(r.bonusPoints)} ball` : ''}{r.earnReversed ? ` · −${num(r.earnReversed)} ball` : ''}</span></span><span className="num">{money(r.money)}</span></li>)}</ul>}
    {can && <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOpen(true)}>Qisman qaytarish</button>}
    {open && <Modal title="Qisman qaytarish" subtitle="Summa mijoz haqiqatda toʻlagan narxdan hisoblanadi" onClose={() => setOpen(false)} footer={<><button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>Orqaga</button><button type="button" className="btn btn-danger-solid" disabled={busy || !items.length || reason.trim().length < 5} onClick={() => void send()}>Qaytarishni yozish</button></>}>
      <div className="form-stack"><ErrorBox text={error} />
        {order.items.map(i => { const left = i.quantity - returned(i.id); return left > 0 && i.id ? <Field key={i.id} label={`${i.name} — ${left} donagacha`}><NumberInput value={count[i.id] || 0} max={left} onChange={v => setCount(o => ({ ...o, [i.id!]: v }))} /></Field> : null; })}
        <Field label="Sabab (kamida 5 belgi)"><input className="input" maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></Field>
        <p className="t-caption">Pulni mijozga oʻzingiz qaytarasiz. Ombor qoldigʻi avtomatik oʻzgarmaydi — mahsulot sotuvga yaroqli boʻlsa, qoldiqni «Qoldiq» orqali tuzating.</p></div>
    </Modal>}
  </section>;
}
