// Admin → Mijozlar (V2.0 Phase 09): customer list and card, segments, staff notes, cases, consent state and the owner's
// settings. The server checks every right again; this screen only leaves out what would answer 403.
import { useEffect, useState, useRef } from 'react';
import { money } from '@fayz/shared';
import type { CrmPolicy } from '@fayz/shared/src/segments';
import { Icon } from '../../../packages/ui/src/Icon';
import { NumberInput } from '../../../packages/ui/src/NumberInput';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { ConfirmDialog, EmptyState, Field, MetricCard, Modal, Panel, Toggle } from './components';
import { ErrorBox, Loading, num, post } from './commerce-admin';
import type { Request } from './expansion';

export type Cap = 'view' | 'contact' | 'notes' | 'cases' | 'offers';
type Channel = 'push' | 'sms' | 'telegram' | 'email';
type Label = { key: string; name: string };
type Row = { id: number; name: string; phone: string | null; phoneVerified: boolean; registeredAt: string; purchases: number; spent: number; lastPurchaseAt: string | null; segments: Label[]; marketing: Channel[]; openCases: number; balance?: number };
type Person = { id: number; name: string };
type Card = {
  customer: { id: number; name: string; phone: string | null; phoneVerified: boolean; email: string | null; emailVerified: boolean; telegram: string | null; registeredAt: string };
  stats: { purchases: number; spent: number; lastPurchaseAt: string | null; placed: number; cancelled: number; refunded: number; returned: number; unpaid: number; disputes: number };
  segments: Label[]; policyReady: boolean; guestOrders: number; caps: Cap[];
  loyalty: { balance: number; tier: { name: string | null; earnPercent: number }; expiring: { points: number; at: string } | null } | null;
  consents: { channel: Channel; granted: boolean; outdated: boolean; grantedAt: string | null; revokedAt: string | null; textVersion: number | null; source: string }[];
  reviews: { id: number; rating: number; body: string; product: string; createdAt: string }[];
  offers: { id: number; name: string; code: string | null; state: string; endsAt: string | null }[];
};
type Purchase = { id: number; orderNumber: string; status: string; paymentStatus: string; total: number; deliveryFee: number; returned: number; net: number; counted: boolean; createdAt: string; promoCode: string; discount: number; bonusPoints: number; bonusAmount: number };
type Case = { id: number; customerId: number | null; orderId: number | null; orderNumber: string | null; customerName: string; kind: string; subject: string; status: 'open' | 'in_progress' | 'closed'; assignedTo: number | null; assignee: string | null; version: number; createdAt: string; updatedAt: string; /** Phase 12 */ origin?: 'staff' | 'customer'; unread?: number };
type CaseEvent = { id: number; body: string; status: string | null; assignee: string | null; author: string; createdAt: string };

const CHANNEL: Record<Channel, string> = { push: 'Ilova bildirishnomasi', sms: 'SMS', telegram: 'Telegram', email: 'Email' };
const KIND: Record<string, string> = { question: 'Savol', complaint: 'Shikoyat', return: 'Qaytarish', other: 'Boshqa' };
const CASE_STATUS: Record<string, [string, string]> = { open: ['Yangi', 'badge-new'], in_progress: ['Koʻrilmoqda', 'badge-confirmed'], closed: ['Yopilgan', ''] };
const ORDER_STATUS: Record<string, string> = { new: 'Yangi', confirmed: 'Tasdiqlangan', preparing: 'Tayyorlanmoqda', shipped: 'Yoʻlda', delivered: 'Yetkazildi', cancelled: 'Bekor qilingan' };
const CAP: Record<Cap, [string, string]> = {
  view: ['Mijozlarni koʻrish', 'Roʻyxat, karta, xaridlar; raqamlar yashirin'], contact: ['Aloqa maʼlumoti', 'Telefon va email toʻliq koʻrinadi'],
  notes: ['Ichki eslatmalar', 'Oʻqish va yozish'], cases: ['Murojaatlar', 'Ochish, javob yozish, yopish'], offers: ['Shaxsiy takliflar', 'Tanlangan mijozlarga aksiya yaratish'],
};
const SOURCE: Record<string, string> = { customer: 'mijoz oʻzi', staff: 'xodim, mijoz soʻrovi bilan', account_deleted: 'hisob oʻchirilgan' };
const day = (iso: string | null) => (iso ? formatDateTime(iso).split(',')[0] : '—');

// ---------- List ----------
function Customers({ request, caps, promotions, onOpen, onOffer }: { request: Request; caps: Cap[]; promotions: boolean; onOpen: (id: number) => void; onOffer: (people: Person[], name: string) => void }) {
  const [q, setQ] = useState(''), [segment, setSegment] = useState(''), [sort, setSort] = useState('newest'), [page, setPage] = useState(1);
  const [data, setData] = useState<{ customers: Row[]; total: number; limit: number; segments: Label[]; policyReady: boolean } | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => { setBusy(true); request<NonNullable<typeof data>>(`/admin/crm/customers?${new URLSearchParams({ page: String(page), sort, ...(q.trim().length > 1 ? { q: q.trim() } : {}), ...(segment ? { segment } : {}) })}`).then(r => { if (!live) return; if (!r.customers.length && page > 1) setPage(1); else { setData(r); setError(''); } }).catch(e => { if (live) setError(friendlyError(e)); }).finally(() => { if (live) setBusy(false); }); }, q ? 300 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [q, segment, sort, page]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1, current = data?.segments.find(s => s.key === segment);
  const offer = async () => { setBusy(true); setError(''); try { const r = await request<{ customers: Person[] }>(`/admin/crm/segments/${encodeURIComponent(segment)}/members`); onOffer(r.customers, current?.name || ''); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  return <>
    <div className="crm-tools"><Field label="Mijozni qidirish" hint={caps.includes('contact') ? undefined : 'Telefon boʻyicha — raqamni toʻliq yozing'}><input className="input" type="search" value={q} placeholder="Ism yoki telefon" onChange={e => { setQ(e.target.value); setPage(1); }} /></Field>
      <Field label="Saralash"><select className="input" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }}><option value="newest">Yangi mijozlar</option><option value="spent">Xarid summasi boʻyicha</option><option value="orders">Xaridlar soni boʻyicha</option><option value="last">Oxirgi xarid boʻyicha</option></select></Field></div>
    {!!data?.segments.length && <div className="seg-chips crm-segments" role="group" aria-label="Segment">{[{ key: '', name: 'Hammasi' }, ...data.segments].map(s => <button key={s.key} type="button" className={`chip${segment === s.key ? ' active' : ''}`} aria-pressed={segment === s.key} onClick={() => { setSegment(s.key); setPage(1); }}>{s.name}</button>)}</div>}
    {data && !data.policyReady && <p className="t-caption">Segment mezonlari hali belgilanmagan — ularni doʻkon egasi «Sozlamalar»da kiritadi.</p>}
    <ErrorBox text={error} />
    {!data && !error && <Loading />}
    {data && <div className="section-row crm-count"><span className="t-caption num" role="status">{busy ? 'Yuklanmoqda...' : `${num(data.total)} ta mijoz`}</span>{current && promotions && caps.includes('offers') && data.total > 0 && <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => void offer()}><Icon name="tag" size={16} />Segmentga taklif</button>}</div>}
    {data && !data.customers.length && <EmptyState icon="user" title="Mijoz topilmadi" text={q || segment ? 'Qidiruv yoki segmentni oʻzgartiring.' : 'Roʻyxatdan oʻtgan mijozlar shu yerda koʻrinadi. Hisobsiz (mehmon) buyurtmalar «Buyurtmalar»da.'} />}
    {!!data?.customers.length && <div className="crm-list">{data.customers.map(c => <button key={c.id} type="button" className="crm-row" onClick={() => onOpen(c.id)}>
      <span className="crm-who"><strong>{c.name || 'Ismsiz'}</strong><span className="t-caption num">{c.phone || 'telefonsiz'}</span></span>
      <span className="crm-sum"><strong className="num">{money(c.spent)}</strong><span className="t-caption num">{c.purchases} ta xarid{c.lastPurchaseAt ? ` · ${day(c.lastPurchaseAt)}` : ''}</span></span>
      <span className="crm-tags">{c.segments.map(s => <span key={s.key} className="badge">{s.name}</span>)}{c.openCases > 0 && <span className="badge badge-new">{c.openCases} ochiq murojaat</span>}{c.marketing.length > 0 && <span className="badge badge-ok">Reklamaga rozi</span>}{c.balance ? <span className="badge num">{num(c.balance)} ball</span> : null}</span>
    </button>)}</div>}
    {pages > 1 && <div className="crm-pages"><button type="button" className="btn btn-secondary" disabled={page <= 1 || busy} onClick={() => setPage(p => p - 1)}>Oldingi</button><span className="num">{page} / {pages}</span><button type="button" className="btn btn-secondary" disabled={page >= pages || busy} onClick={() => setPage(p => p + 1)}>Keyingi</button></div>}
  </>;
}

// ---------- Card ----------
function CustomerCard({ request, id, promotions, onClose, onOrder, onOffer, onGuests }: { request: Request; id: number; promotions: boolean; onClose: () => void; onOrder: (id: number) => void; onOffer: (people: Person[], name: string) => void; onGuests: (phone: string) => void }) {
  const [d, setD] = useState<Card | null>(null), [orders, setOrders] = useState<Purchase[]>([]), [total, setTotal] = useState(0), [page, setPage] = useState(1);
  const [notes, setNotes] = useState<{ id: number; body: string; author: string; createdAt: string; canErase: boolean }[]>([]), [note, setNote] = useState(''), [cases, setCases] = useState<Case[]>([]);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [ask, setAsk] = useState<{ title: string; text: string; label: string; run: () => Promise<unknown> } | null>(null), [caseOpen, setCaseOpen] = useState<number | 'new' | null>(null);
  const base = `/admin/crm/customers/${id}`;
  const load = async () => {
    const card = await request<Card>(base); setD(card);
    const list = await request<{ orders: Purchase[]; total: number }>(`${base}/orders?limit=10`); setOrders(list.orders); setTotal(list.total); setPage(1);
    if (card.caps.includes('notes')) setNotes((await request<{ notes: typeof notes }>(`${base}/notes`)).notes);
    if (card.caps.includes('cases')) setCases((await request<{ cases: Case[] }>(`/admin/crm/cases?customer=${id}`)).cases);
  };
  const run = async (task: () => Promise<unknown>) => { setBusy(true); setError(''); try { await task(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  useEffect(() => { void run(load); }, [id]);
  const more = () => run(async () => { const r = await request<{ orders: Purchase[] }>(`${base}/orders?limit=10&page=${page + 1}`); setOrders(o => [...o, ...r.orders.filter(x => !o.some(y => y.id === x.id))]); setPage(p => p + 1); });
  const can = (cap: Cap) => !!d?.caps.includes(cap), c = d?.customer, s = d?.stats;
  return <Modal size="lg" title={c ? c.name || 'Ismsiz mijoz' : 'Mijoz'} subtitle={c ? `${day(c.registeredAt)} dan beri mijoz` : undefined} onClose={onClose}
    footer={d && (can('offers') && promotions || can('cases')) ? <>{can('cases') && <button type="button" className="btn btn-secondary" onClick={() => setCaseOpen('new')}>Murojaat</button>}{can('offers') && promotions && <button type="button" className="btn btn-primary" onClick={() => onOffer([{ id, name: c!.name || `#${id}` }], c!.name || `#${id}`)}><Icon name="tag" size={18} />Shaxsiy taklif</button>}</> : undefined}>
    <div className="order-detail crm-card"><ErrorBox text={error} />
      {!d && !error && <Loading />}
      {d && c && s && <>
        <div className="metrics"><MetricCard icon="receipt" label="Sof xaridlar" value={money(s.spent)} caption="Yetkazishsiz, qaytarilganisiz" /><MetricCard icon="box" label="Yakunlangan xaridlar" value={num(s.purchases)} caption={`Jami ${num(s.placed)} ta buyurtma`} /><MetricCard icon="clock" label="Oxirgi xarid" value={day(s.lastPurchaseAt)} />{d.loyalty && <MetricCard icon="star" label="Bonus balans" value={`${num(d.loyalty.balance)} ball`} caption={d.loyalty.tier.name || undefined} />}</div>
        {d.segments.length > 0 && <div className="crm-tags">{d.segments.map(x => <span key={x.key} className="badge">{x.name}</span>)}</div>}
        <section className="od-block"><h4>Aloqa</h4><div className="facts">
          <div><Icon name="phone" size={18} /><span className="num">{c.phone || 'Telefon yoʻq'}{c.phone && !c.phoneVerified ? ' (tasdiqlanmagan)' : ''}</span></div>
          {c.email && <div><Icon name="mail" size={18} /><span>{c.email}{c.emailVerified ? '' : ' (tasdiqlanmagan)'}</span></div>}{c.telegram && <div><Icon name="send" size={18} /><span>Telegram: {c.telegram}</span></div>}</div>
          {!can('contact') && <p className="t-caption">Toʻliq raqamni koʻrish uchun doʻkon egasining ruxsati kerak.</p>}
          {d.guestOrders > 0 && <p className="t-caption">Shu raqam bilan hisobsiz {d.guestOrders} ta buyurtma bor. Ular bu mijozga qoʻshilmagan va summaga kirmaydi. <button type="button" className="link-btn" onClick={() => onGuests(c.phone!)}>Buyurtmalarda koʻrish</button></p>}</section>
        <section className="od-block"><h4>Xaridlar tarixi</h4>
          {orders.length ? <ul className="line-items crm-orders">{orders.map(o => <li key={o.id}><span className="li-name"><button type="button" className="link-btn num" onClick={() => onOrder(o.id)}>{o.orderNumber}</button><span className="t-caption num"> · {formatDateTime(o.createdAt)}</span><br /><span className="t-caption num">{ORDER_STATUS[o.status] || o.status}{o.paymentStatus === 'refunded' ? ' · pul qaytarilgan' : o.status === 'delivered' && o.paymentStatus !== 'paid' ? ' · toʻlanmagan' : ''}{o.promoCode ? ` · promokod ${o.promoCode}` : ''}{o.discount ? ` · chegirma ${money(o.discount)}` : ''}{o.bonusAmount ? ` · ball ${money(o.bonusAmount)}` : ''}{o.returned ? ` · qaytarilgan ${money(o.returned)}` : ''}</span></span><span className="crm-sum"><span className="num">{money(o.total)}</span><span className="t-caption num">{o.counted ? `sof ${money(o.net)}` : 'hisobga kirmaydi'}</span></span></li>)}</ul> : <p className="t-caption">Hali buyurtma bermagan.</p>}
          {orders.length < total && <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => void more()}>Yana koʻrsatish ({total - orders.length})</button>}
          {s.cancelled + s.refunded + s.unpaid + s.disputes > 0 && <p className="t-caption num">{[s.cancelled && `bekor qilingan: ${s.cancelled}`, s.refunded && `puli qaytarilgan: ${s.refunded}`, s.unpaid && `yetkazilgan, toʻlanmagan: ${s.unpaid}`, s.disputes && `nizoli yetkazish: ${s.disputes}`].filter(Boolean).join(' · ')}</p>}</section>
        {d.loyalty?.expiring && <p className="t-caption num">{num(d.loyalty.expiring.points)} ball {formatDateTime(d.loyalty.expiring.at)} gacha amal qiladi.</p>}
        <section className="od-block crm-consent"><h4>Reklama xabarlariga rozilik</h4>
          {d.consents.length ? <ul className="line-items">{d.consents.map(x => <li key={x.channel}><span className="li-name">{CHANNEL[x.channel]}<br /><span className="t-caption num">{x.granted || x.outdated ? `${formatDateTime(x.grantedAt!)} dan, matn ${x.textVersion}-versiya` : `${formatDateTime(x.revokedAt!)} da qaytarib olingan (${SOURCE[x.source]})`}</span></span>{x.granted ? <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => setAsk({ title: 'Rozilikni toʻxtatish', text: `Mijoz soʻragan boʻlsa, ${CHANNEL[x.channel]} orqali reklama toʻxtatiladi. Qayta yoqishni faqat mijozning oʻzi qila oladi. Buyurtma xabarlari kelaveradi.`, label: 'Toʻxtatish', run: () => request(`${base}/consent/revoke`, post({ channel: x.channel })).then(load) })}>Toʻxtatish</button> : <span className="badge">{x.outdated ? 'Matn yangilangan' : 'Rozi emas'}</span>}</li>)}</ul> : <p className="t-caption">Mijoz reklama xabarlariga rozilik bermagan. Buyurtma holati haqidagi xabarlar bunga bogʻliq emas.</p>}</section>
        {d.offers.length > 0 && <section className="od-block"><h4>Shaxsiy takliflar</h4><ul className="line-items">{d.offers.map(o => <li key={o.id}><span className="li-name">{o.name}{o.code ? ` (${o.code})` : ''}</span><span className="t-caption">{o.state === 'active' ? 'Faol' : o.state === 'scheduled' ? 'Rejada' : o.state === 'ended' ? 'Tugagan' : 'Oʻchiq'}</span></li>)}</ul></section>}
        {can('cases') && cases.length > 0 && <section className="od-block"><h4>Murojaatlar</h4><CaseList cases={cases} onOpen={setCaseOpen} /></section>}
        {can('notes') && <section className="od-block"><h4>Ichki eslatmalar</h4>
          <form className="crm-note" onSubmit={e => { e.preventDefault(); void run(async () => { await request(`${base}/notes`, post({ body: note })); setNote(''); setNotes((await request<{ notes: typeof notes }>(`${base}/notes`)).notes); }); }}><Field label="Yangi eslatma" hint="Faqat xodimlar koʻradi. Karta, pasport, sogʻliq kabi maʼlumotlarni yozmang"><textarea className="input" rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></Field><button className="btn btn-sm btn-secondary" disabled={busy || note.trim().length < 2}>Saqlash</button></form>
          {notes.length > 0 && <ul className="line-items">{notes.map(n => <li key={n.id}><span className="li-name">{n.body}<br /><span className="t-caption num">{n.author} · {formatDateTime(n.createdAt)}</span></span>{n.canErase && <button type="button" className="icon-btn" aria-label="Eslatmani oʻchirish" onClick={() => setAsk({ title: 'Eslatmani oʻchirish', text: 'Matn butunlay oʻchadi va qayta tiklanmaydi.', label: 'Oʻchirish', run: () => request(`/admin/crm/notes/${n.id}`, { method: 'DELETE' }).then(load) })}><Icon name="trash" size={18} /></button>}</li>)}</ul>}</section>}
        {d.reviews.length > 0 && <section className="od-block"><h4>Sharhlari</h4><ul className="line-items">{d.reviews.map(r => <li key={r.id}><span className="li-name">{r.product}{r.body ? <><br /><span className="t-caption">{r.body}</span></> : null}</span><span className="num">{r.rating} / 5</span></li>)}</ul></section>}
      </>}
    </div>
    {ask && <ConfirmDialog title={ask.title} text={ask.text} confirmLabel={ask.label} cancelLabel="Orqaga" busy={busy} onCancel={() => setAsk(null)} onConfirm={() => void run(ask.run).then(() => setAsk(null))} />}
    {caseOpen === 'new' && <CaseForm request={request} customerId={id} orders={orders} onClose={() => setCaseOpen(null)} onSaved={k => { setCaseOpen(k); void run(load); }} />}
    {typeof caseOpen === 'number' && <CaseDetail request={request} id={caseOpen} onClose={() => { setCaseOpen(null); void run(load); }} />}
  </Modal>;
}

// ---------- Cases ----------
/** Set by main.tsx from the server flag `chat`: without it a case looks exactly as in Phase 09. */
let chatOn = false; export const setCaseChat = (on: boolean) => { chatOn = on; };
const CaseList = ({ cases, onOpen }: { cases: Case[]; onOpen: (id: number) => void }) => <div className="crm-list">{cases.map(k => <button key={k.id} type="button" className="crm-row crm-case" onClick={() => onOpen(k.id)}>
  <span className="crm-who"><strong>{k.subject || 'Matn oʻchirilgan'}</strong><span className="t-caption num">{KIND[k.kind]} · {k.customerId || k.orderId ? k.customerName || 'mijoz hisobini oʻchirgan' : ''}{k.orderNumber ? ` · ${k.orderNumber}` : ''}{k.customerId ? '' : ' · mehmon'}</span></span>
  <span className="crm-sum">{k.origin === 'customer' && <span className={`badge${k.unread ? ' badge-new' : ''} num`}>{k.unread ? `${k.unread} ta yangi xabar` : 'Mijoz yozgan'}</span>}<span className={`badge ${CASE_STATUS[k.status][1]}`}>{CASE_STATUS[k.status][0]}</span><span className="t-caption num">{k.assignee || 'Masʼul yoʻq'} · {day(k.updatedAt)}</span></span></button>)}</div>;

function CaseForm({ request, customerId, orderId, orders = [], onClose, onSaved }: { request: Request; customerId?: number; orderId?: number; orders?: Purchase[]; onClose: () => void; onSaved: (id: number) => void }) {
  const [kind, setKind] = useState('question'), [subject, setSubject] = useState(''), [body, setBody] = useState(''), [order, setOrder] = useState(orderId || 0), [to, setTo] = useState(0), [staff, setStaff] = useState<{ id: number; name: string }[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { void request<{ staff: typeof staff }>('/admin/crm/cases?limit=1').then(r => setStaff(r.staff)).catch(() => undefined); }, []);
  const save = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { onSaved((await request<{ case: Case }>('/admin/crm/cases', post({ ...(customerId ? { customerId } : {}), ...(order ? { orderId: order } : {}), kind, subject, body, assignedTo: to || null }))).case.id); } catch (x) { setError(friendlyError(x)); setBusy(false); } };
  return <Modal as="form" title="Yangi murojaat" onClose={onClose} onSubmit={e => void save(e)} footer={<><button type="button" className="btn btn-quiet" onClick={onClose}>Bekor qilish</button><button className="btn btn-primary" disabled={busy || subject.trim().length < 3}>Saqlash</button></>}>
    <div className="form-stack"><ErrorBox text={error} />
      <Field label="Turi"><select className="input" value={kind} onChange={e => setKind(e.target.value)}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      {!orderId && orders.length > 0 && <Field label="Buyurtma (ixtiyoriy)"><select className="input" value={order} onChange={e => setOrder(Number(e.target.value))}><option value={0}>Buyurtmaga bogʻlanmagan</option>{orders.map(o => <option key={o.id} value={o.id}>{o.orderNumber} — {money(o.total)}</option>)}</select></Field>}
      <Field label="Mavzu"><input className="input" required minLength={3} maxLength={120} value={subject} onChange={e => setSubject(e.target.value)} /></Field>
      <Field label="Tafsilot" hint="Ish uchun zarur maʼlumotning oʻzi yetarli"><textarea className="input" rows={3} maxLength={1000} value={body} onChange={e => setBody(e.target.value)} /></Field>
      <Field label="Masʼul xodim"><select className="input" value={to} onChange={e => setTo(Number(e.target.value))}><option value={0}>Keyin tanlanadi</option>{staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field></div>
  </Modal>;
}
type CaseMessage = { id: number; author: 'customer' | 'staff'; body: string; createdAt: string; name: string | null };
/** Phase 12: what the customer and the shop wrote to each other. Staff comments below it stay internal. */
function Conversation({ request, id, closed }: { request: Request; id: number; closed: boolean }) {
  const [list, setList] = useState<CaseMessage[] | null>(null), [older, setOlder] = useState(false), [text, setText] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const last = useRef(0), sendKey = useRef(crypto.randomUUID()), path = `/admin/crm/cases/${id}/messages`;
  const add = (rows: CaseMessage[]) => setList(old => [...(old || []), ...rows.filter(m => !(old || []).some(o => o.id === m.id))].sort((a, b) => a.id - b.id));
  const load = async () => {
    const first = !last.current, r = await request<{ messages: CaseMessage[]; more: boolean }>(`${path}${first ? '' : `?after=${last.current}`}`); add(r.messages); if (first) setOlder(r.more); setError(''); if (!r.messages.length) return;
    last.current = Math.max(last.current, r.messages.at(-1)!.id); if (r.messages.some(m => m.author === 'customer') && document.visibilityState === 'visible') await request(`/admin/crm/cases/${id}/read`, post({ upTo: last.current }));
  };
  const refresh = () => load().catch(e => setError(friendlyError(e)));
  useEffect(() => { void refresh(); const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 8000); return () => clearInterval(timer); }, [id, closed]);
  const before = () => request<{ messages: CaseMessage[]; more: boolean }>(`${path}?before=${list![0].id}`).then(r => { add(r.messages); setOlder(r.more); }).catch(e => setError(friendlyError(e)));
  // The key changes only after the server has the answer: «Qayta urinish» can never send it twice.
  const send = async () => { setBusy(true); setError(''); try { await request(path, post({ body: text.trim(), sendKey: sendKey.current })); sendKey.current = crypto.randomUUID(); setText(''); await load(); } catch (e) { setError(`Yuborilmadi: ${friendlyError(e)}`); } finally { setBusy(false); } };
  return <section className="od-block case-chat"><h4>Mijoz bilan yozishma</h4>{!list && !error && <Loading />}
    {older && <button type="button" className="btn btn-sm btn-secondary" onClick={() => void before()}>Oldingi xabarlar</button>}
    {list && <ul className="msg-list" aria-live="polite">{list.map(m => <li key={m.id} className={`msg${m.author === 'staff' ? ' mine' : ''}`}><p>{m.body || 'Matn oʻchirilgan'}</p><span className="t-caption num">{m.author === 'staff' ? m.name || 'Xodim' : 'Mijoz'} · {formatDateTime(m.createdAt)}</span></li>)}</ul>}
    <ErrorBox text={error} />
    {closed ? <p className="t-caption">Murojaat yopilgan. Javob yozish uchun uni qayta oching.</p> : <form className="crm-note" onSubmit={e => { e.preventDefault(); void send(); }}><Field label="Mijozga javob" hint="Mijoz buni ilovasida koʻradi. Ismingiz koʻrsatilmaydi"><textarea className="input" rows={3} maxLength={1000} value={text} onChange={e => setText(e.target.value)} /></Field><button className="btn btn-primary" disabled={busy || !text.trim()}>{error && text.trim() ? 'Qayta urinish' : 'Javob yuborish'}</button></form>}</section>;
}
function CaseDetail({ request, id, onClose }: { request: Request; id: number; onClose: () => void }) {
  const [d, setD] = useState<{ case: Case; events: CaseEvent[]; staff?: { id: number; name: string }[] } | null>(null), [comment, setComment] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const load = () => request<NonNullable<typeof d>>(`/admin/crm/cases/${id}`).then(setD);
  useEffect(() => { load().catch(e => setError(friendlyError(e))); }, [id]);
  const save = async (patch: { status?: string; assignedTo?: number | null }) => { if (!d) return; setBusy(true); setError(''); try { await request(`/admin/crm/cases/${id}`, post({ version: d.case.version, comment, ...patch }, 'PATCH')); setComment(''); await load(); } catch (e) { setError(friendlyError(e)); void load().catch(() => undefined); } finally { setBusy(false); } };
  const k = d?.case;
  return <Modal title={k ? k.subject || 'Matn oʻchirilgan' : 'Murojaat'} badge={k && <span className={`badge ${CASE_STATUS[k.status][1]}`}>{CASE_STATUS[k.status][0]}</span>} subtitle={k ? `${KIND[k.kind]} · ${k.customerName || 'mijoz hisobini oʻchirgan'}${k.orderNumber ? ` · ${k.orderNumber}` : ''}` : undefined} onClose={onClose}>
    <div className="form-stack"><ErrorBox text={error} />{!d && !error && <Loading />}
      {d && k && k.origin === 'customer' && chatOn && <Conversation request={request} id={id} closed={k.status === 'closed'} />}
      {d && k && <>{k.origin === 'customer' && <h4 className="case-inner">Ichki ish (mijoz koʻrmaydi)</h4>}<ul className="line-items">{d.events.map(e => <li key={e.id}><span className="li-name">{e.body || (e.status ? `Holat: ${CASE_STATUS[e.status][0]}` : e.assignee ? `Masʼul: ${e.assignee}` : 'Masʼul olib tashlandi')}<br /><span className="t-caption num">{e.author} · {formatDateTime(e.createdAt)}{e.body && e.status ? ` · ${CASE_STATUS[e.status][0]}` : ''}{e.body && e.assignee ? ` · masʼul: ${e.assignee}` : ''}</span></span></li>)}</ul>
        <Field label="Masʼul xodim"><select className="input" disabled={busy} value={k.assignedTo || 0} onChange={e => void save({ assignedTo: Number(e.target.value) || null })}><option value={0}>Biriktirilmagan</option>{d.staff?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label={k.status === 'closed' ? 'Izoh' : 'Izoh yoki natija'} hint={k.status === 'closed' ? undefined : 'Yopish uchun natijani yozing'}><textarea className="input" rows={3} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} /></Field>
        <div className="form-actions crm-actions"><button type="button" className="btn btn-secondary" disabled={busy || !comment.trim()} onClick={() => void save({})}>Izoh qoʻshish</button>{k.status === 'open' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void save({ status: 'in_progress' })}>Ishga olish</button>}{k.status === 'closed' ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void save({ status: 'in_progress' })}>Qayta ochish</button> : <button type="button" className="btn btn-primary" disabled={busy || comment.trim().length < 3} onClick={() => void save({ status: 'closed' })}>Yopish</button>}</div></>}
    </div>
  </Modal>;
}
function Cases({ request, tick, start }: { request: Request; tick: number; start?: number }) {
  const [filter, setFilter] = useState('active'), [page, setPage] = useState(1), [data, setData] = useState<{ cases: Case[]; total: number; limit: number } | null>(null), [error, setError] = useState(''), [open, setOpen] = useState<number | null>(start ?? null);
  const load = () => request<NonNullable<typeof data>>(`/admin/crm/cases?page=${page}&${filter === 'mine' ? 'status=active&mine=1' : `status=${filter}`}`).then(r => { setData(r); setError(''); }).catch(e => setError(friendlyError(e)));
  useEffect(() => { void load(); }, [filter, page, tick]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return <><div className="seg-chips" role="group" aria-label="Filtr">{[['active', 'Ochiq'], ['mine', 'Menga biriktirilgan'], ['closed', 'Yopilgan']].map(([k, l]) => <button key={k} type="button" className={`chip${filter === k ? ' active' : ''}`} aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(1); }}>{l}</button>)}</div>
    <ErrorBox text={error} />{!data && !error && <Loading />}
    {data && (data.cases.length ? <CaseList cases={data.cases} onOpen={setOpen} /> : <EmptyState icon="check" title="Murojaat yoʻq" text="Murojaat mijoz kartasidan yoki buyurtma ichidan ochiladi." />)}
    {pages > 1 && <div className="crm-pages"><button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Oldingi</button><span className="num">{page} / {pages}</span><button type="button" className="btn btn-secondary" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Keyingi</button></div>}
    {open && <CaseDetail request={request} id={open} onClose={() => { setOpen(null); void load(); }} />}</>;
}
/** Inside an order: the only way to open a case for a guest (it stays with the order and creates no customer). */
export function OrderCase({ request, orderId }: { request: Request; orderId: number }) {
  const [open, setOpen] = useState<number | 'new' | null>(null);
  return <section className="od-block"><h4>Murojaat</h4><button type="button" className="btn btn-sm btn-secondary" onClick={() => setOpen('new')}>Murojaat ochish</button>
    {open === 'new' && <CaseForm request={request} orderId={orderId} onClose={() => setOpen(null)} onSaved={setOpen} />}{typeof open === 'number' && <CaseDetail request={request} id={open} onClose={() => setOpen(null)} />}</section>;
}

// ---------- Owner's settings ----------
type Settings = { policy: { version: number; config: CrmPolicy; source: string; createdAt: string } | null; policyUsable: boolean; text: { version: number; uz: string; ru: string; channels: Channel[]; renew: boolean; source: string; createdAt: string } | null; textUsable: boolean; staff: { id: number; email: string; name: string; caps: Cap[] }[] };
// Nothing suggested: 0 and empty lists mean «this segment does not exist».
const emptyPolicy: CrmPolicy = { newDays: null, repeatOrders: null, frequent: null, dormantDays: null, orderBands: [], spendBands: [] };
const state = (x: { version: number; source: string; createdAt: string } | null) => (x ? `${x.version}-versiya · ${formatDateTime(x.createdAt)} · ${x.source === 'owner' ? 'ega tasdiqlagan' : 'sinov qiymatlari'}` : 'Hali kiritilmagan');
function Bands({ label, suffix, list, onChange }: { label: string; suffix: string; list: CrmPolicy['orderBands']; onChange: (l: CrmPolicy['orderBands']) => void }) {
  return <div className="wide"><span className="field-label">{label}</span>{list.map((b, i) => { const set = (patch: Partial<typeof b>) => onChange(list.map((x, n) => (n === i ? { ...x, ...patch } : x))); return <div key={i} className="crm-band"><input className="input" aria-label={`${label}: nomi`} placeholder="Nomi" maxLength={40} value={b.name} onChange={e => set({ name: e.target.value })} /><NumberInput aria-label={`${label}: chegara`} value={b.min} onChange={min => set({ min })} suffix={suffix} /><button type="button" className="icon-btn" aria-label={`${b.name || label} — oʻchirish`} onClick={() => onChange(list.filter((_, n) => n !== i))}><Icon name="trash" size={18} /></button></div>; })}
    {list.length < 6 && <button type="button" className="btn btn-sm btn-secondary" onClick={() => onChange([...list, { name: '', min: 0 }])}><Icon name="plus" size={16} />Bosqich qoʻshish</button>}</div>;
}
function SettingsView({ request }: { request: Request }) {
  const [s, setS] = useState<Settings | null>(null), [p, setP] = useState(emptyPolicy), [okP, setOkP] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(''), [busy, setBusy] = useState(false), [ask, setAsk] = useState<'policy' | 'text' | null>(null);
  const [uz, setUz] = useState(''), [ru, setRu] = useState(''), [channels, setChannels] = useState<Channel[]>([]), [renew, setRenew] = useState(true), [okT, setOkT] = useState(false);
  const load = () => request<Settings>('/admin/crm/settings').then(r => { setS(r); setP(r.policy?.config || emptyPolicy); setUz(r.text?.uz || ''); setRu(r.text?.ru || ''); setChannels(r.text?.channels || []); setRenew(true); setOkP(false); setOkT(false); });
  useEffect(() => { load().catch(e => setError(friendlyError(e))); }, []);
  if (!s) return error ? <ErrorBox text={error} /> : <Loading />;
  const run = async (task: () => Promise<unknown>, done: string) => { setBusy(true); setError(''); setSaved(''); try { await task(); await load(); setSaved(done); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); setAsk(null); } };
  const set = (patch: Partial<CrmPolicy>) => setP(o => ({ ...o, ...patch })), days = (v: number) => v || null;
  return <><ErrorBox text={error} />{saved && <p role="status" className="t-caption">{saved}</p>}
    <Panel title="Segment mezonlari" subtitle={state(s.policy)}>
      {s.policy?.source !== 'owner' && <div className="banner banner-warning" role="status"><Icon name="alert" size={20} /><div>Mezonlar doʻkon egasi tomonidan tasdiqlanmagan. Haqiqiy doʻkonda segmentlar faqat tasdiqlangandan keyin ishlaydi.</div></div>}
      <fieldset className="form-grid policy-form" disabled={busy}>
        <Field label="Yangi mijoz" hint="Roʻyxatdan oʻtganiga shuncha kun boʻlmagan. 0 — segment yoʻq"><NumberInput value={p.newDays || 0} max={3650} suffix="kun" onChange={v => set({ newDays: days(v) })} /></Field>
        <Field label="Takroriy xaridor" hint="Kamida shuncha yakunlangan xarid (2 dan)"><NumberInput value={p.repeatOrders || 0} max={1000} suffix="xarid" onChange={v => set({ repeatOrders: days(v) })} /></Field>
        <Field label="Tez-tez xarid qiladi: xaridlar" hint="Kamida shuncha xarid (2 dan)"><NumberInput value={p.frequent?.orders || 0} max={1000} suffix="xarid" onChange={v => set({ frequent: v || p.frequent?.days ? { orders: v, days: p.frequent?.days || 0 } : null })} /></Field>
        <Field label="Tez-tez xarid qiladi: davr" hint="Oxirgi shuncha kun ichida"><NumberInput value={p.frequent?.days || 0} max={3650} suffix="kun" onChange={v => set({ frequent: v || p.frequent?.orders ? { orders: p.frequent?.orders || 0, days: v } : null })} /></Field>
        <Field label="Anchadan beri xarid qilmagan" hint="Oxirgi xaridiga shuncha kundan oshgan"><NumberInput value={p.dormantDays || 0} max={3650} suffix="kun" onChange={v => set({ dormantDays: days(v) })} /></Field>
        <Bands label="Xaridlar soni boʻyicha bosqichlar" suffix="xariddan" list={p.orderBands} onChange={orderBands => set({ orderBands })} />
        <Bands label="Sof xarid summasi boʻyicha bosqichlar (masalan, VIP)" suffix="soʻmdan" list={p.spendBands} onChange={spendBands => set({ spendBands })} />
        <p className="t-caption wide">Xarid — yetkazilgan va toʻlangan buyurtma. Bekor qilingan, toʻlanmagan va toʻliq qaytarilgani kirmaydi; summa yetkazish haqisiz va qaytarilgan pul ayirilgan holda olinadi. Sodiqlik darajalari «Aksiyalar → Siyosat»dan keladi.</p>
        <div className="wide"><Toggle label="Doʻkon egasi sifatida mezonlarni tasdiqlayman" hint="Belgilanmasa, faqat sinov muhitida ishlaydi" checked={okP} onChange={setOkP} /></div>
      </fieldset><div className="form-actions"><button type="button" className="btn btn-primary" disabled={busy} onClick={() => setAsk('policy')}>Mezonlarni saqlash</button></div></Panel>
    <Panel title="Menejerlar ruxsati" subtitle="Berilmagan ruxsat — yopiq. Kuryerlar mijozlar roʻyxatini hech qachon koʻrmaydi">
      {s.staff.length ? s.staff.map(m => <fieldset key={m.id} className="crm-access" disabled={busy}><legend>{m.name || m.email}</legend>{(Object.keys(CAP) as Cap[]).map(cap => <Toggle key={cap} label={CAP[cap][0]} hint={CAP[cap][1]} checked={m.caps.includes(cap)} onChange={on => void run(() => request(`/admin/crm/access/${m.id}`, post({ caps: cap === 'view' && !on ? m.caps.filter(x => x === 'cases') : on ? [...new Set<Cap>([...(cap === 'cases' ? [] : ['view' as Cap]), ...m.caps, cap])] : m.caps.filter(x => x !== cap) }, 'PUT')), 'Ruxsat saqlandi')} />)}</fieldset>) : <p className="t-caption">Faol menejer yoʻq. Uni «Xodimlar» boʻlimida qoʻshasiz.</p>}</Panel>
    <Panel title="Reklama roziligi matni" subtitle={state(s.text)}>
      {s.text?.source !== 'owner' && <div className="banner banner-warning" role="status"><Icon name="alert" size={20} /><div>Matn tasdiqlanmagan. Uni yurist bilan koʻrib chiqing — haqiqiy doʻkonda mijozlarga faqat tasdiqlangan matn koʻrinadi.</div></div>}
      <fieldset className="form-grid policy-form" disabled={busy}>
        <Field wide label="Matn (oʻzbekcha)" hint="Kamida 20 belgi: kim, nima haqida va qanday voz kechish"><textarea className="input" rows={3} maxLength={1500} value={uz} onChange={e => setUz(e.target.value)} /></Field>
        <Field wide label="Matn (ruscha)"><textarea className="input" rows={3} maxLength={1500} value={ru} onChange={e => setRu(e.target.value)} /></Field>
        <div className="wide"><span className="field-label">Kanallar</span><div className="pick-chips" role="group" aria-label="Kanallar">{(Object.keys(CHANNEL) as Channel[]).map(ch => { const on = channels.includes(ch); return <button key={ch} type="button" className={`chip${on ? ' active' : ''}`} aria-pressed={on} onClick={() => setChannels(on ? channels.filter(x => x !== ch) : [...channels, ch])}>{CHANNEL[ch]}</button>; })}</div></div>
        {s.text && <div className="wide"><Toggle label="Avvalgi roziliklar bekor boʻlsin" hint="Maqsad yoki shart oʻzgargan boʻlsa, mijozlardan qaytadan soʻraladi" checked={renew} onChange={setRenew} /></div>}
        <div className="wide"><Toggle label="Doʻkon egasi sifatida matnni tasdiqlayman" hint="Belgilanmasa, faqat sinov muhitida koʻrinadi" checked={okT} onChange={setOkT} /></div>
      </fieldset><div className="form-actions"><button type="button" className="btn btn-primary" disabled={busy || uz.trim().length < 20 || ru.trim().length < 20 || !channels.length} onClick={() => setAsk('text')}>Matnni saqlash</button></div>
      <p className="t-caption">Reklama yuborish hozir ulanmagan: bu yerda faqat mijoz tanlovi saqlanadi.</p></Panel>
    {ask === 'policy' && <ConfirmDialog title="Mezonlarni saqlash" text={`Roʻyxat va kartalardagi segmentlar darhol yangi mezon bilan hisoblanadi. Yaratilgan aksiyalar oʻzgarmaydi.${okP ? ' Mezonlar ega tasdiqlagan deb belgilanadi.' : ' Mezonlar sinov qiymati sifatida saqlanadi.'}`} confirmLabel="Saqlash" cancelLabel="Orqaga" busy={busy} onCancel={() => setAsk(null)} onConfirm={() => void run(() => request('/admin/crm/policy', post({ config: p, approved: okP, baseVersion: s.policy?.version || 0 }, 'PUT')), 'Mezonlar saqlandi')} />}
    {ask === 'text' && <ConfirmDialog title="Rozilik matnini saqlash" text={`Mijozlar yangi matnni koʻradi.${s.text && renew ? ' Avval berilgan barcha roziliklar kuchini yoʻqotadi.' : ''}${okT ? ' Matn ega tasdiqlagan deb belgilanadi.' : ' Matn sinov uchun saqlanadi.'}`} confirmLabel="Saqlash" cancelLabel="Orqaga" busy={busy} onCancel={() => setAsk(null)} onConfirm={() => void run(() => request('/admin/crm/consent-text', post({ uz, ru, channels, renew: s.text ? renew : true, approved: okT, baseVersion: s.text?.version || 0 }, 'PUT')), 'Matn saqlandi')} />}
  </>;
}

export function CrmView({ request, role, caps, promotions, onOpenOrder, onOffer, onGuests, tick = 0, startCase }: { /** Phase 12: a new notice refreshes the case list; `startCase` opens the case a notice points to. */ tick?: number; startCase?: number; request: Request; role: string; caps: Cap[]; promotions: boolean; onOpenOrder: (id: number) => void; onOffer: (people: Person[], name: string) => void; onGuests: (phone: string) => void }) {
  const tabs = [...(caps.includes('view') ? [['list', 'Mijozlar']] : []), ...(caps.includes('cases') ? [['cases', 'Murojaatlar']] : []), ...(role === 'owner' ? [['settings', 'Sozlamalar']] : [])];
  const [tab, setTab] = useState(startCase ? 'cases' : tabs[0]?.[0]), [open, setOpen] = useState<number | null>(null);
  return <><div className="seg-chips crm-segments" role="tablist">{tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' active' : ''}`} onClick={() => { setTab(k); window.scrollTo({ top: 0 }); }}>{l}</button>)}</div>
    {tab === 'list' ? <Customers request={request} caps={caps} promotions={promotions} onOpen={setOpen} onOffer={onOffer} /> : tab === 'cases' ? <Cases request={request} tick={tick} start={startCase} /> : tab === 'settings' ? <SettingsView request={request} /> : null}
    {open && <CustomerCard request={request} id={open} promotions={promotions} onClose={() => setOpen(null)} onOrder={onOpenOrder} onOffer={(people, name) => { setOpen(null); onOffer(people, name); }} onGuests={phone => { setOpen(null); onGuests(phone); }} />}</>;
}
