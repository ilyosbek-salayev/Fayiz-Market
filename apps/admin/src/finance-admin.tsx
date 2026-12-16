// Admin → Savdo va tushum (V2.0 Phase 11): three answers for the shop owner — how much money came in, how much was given back,
// how much is still to be received. Every sum is the server's; this screen adds nothing up and explains in plain words.
import { useEffect, useRef, useState } from 'react';
import { money } from '@fayz/shared';
import { Icon, type IconName } from '../../../packages/ui/src/Icon';
import { formatDateTime, formatDay, friendlyError } from '../../../packages/ui/src/format';
import { saveText } from './admin-ops';
import { EmptyState, Field, Modal } from './components';
import { ErrorBox, num } from './commerce-admin';
import { toCsv, type Cell } from './csv';
import type { Request } from './expansion';
import { useCalm } from './live';
import { canSaveFiles, saveBytes } from './inventory-admin';
import { toXlsx } from './xlsx';

export type Filter = 'all' | 'received' | 'refunded' | 'outstanding';
type Sum = { amount: number; orders: number };
export type Summary = {
  period: { from: string; to: string; days: number }; received: Sum & { methods: { method: string; amount: number; events: number }[] }; refunded: Sum; undatedRefunds: Sum;
  outstanding: Sum & { feePending: number; checking: number; all: Sum }; ordered: { orders: number; total: number; goods: number; discount: number; bonus: number; delivery: number }; paidWithoutRecord: number; testPayments?: { amount: number; count: number }; unknownMode?: number; paymeTest: boolean;
};
export type Row = { id: number; orderNumber: string; createdAt: string; total: number; status: string; fulfillment: string; paymentStatus: string; paymentMethod: string; feePending: boolean; received: number; refunded: number; due: number; inPeriod: boolean; refundedAt: string | null };
type Detail = { order: { id: number; orderNumber: string; createdAt: string; total: number; status: string; fulfillment: string; paymentStatus: string; goods: number; discount: number; promoCode: string; bonus: number; bonusPoints: number; delivery: number; feePending: boolean; due: number }; received: { amount: number; events: { amount: number; method: string; at: string }[] }; refunded: { amount: number; events: { amount: number; kind: string; at: string | null; reason: string }[] }; goodsReturned: number };

const METHOD: Record<string, string> = { cash: 'Naqd pul', card_terminal: 'Karta (terminal)', bank_transfer: 'Bank oʻtkazmasi', payme: 'Payme', click: 'Click' };
const STATUS: Record<string, string> = { new: 'Yangi', confirmed: 'Tasdiqlangan', preparing: 'Tayyorlanmoqda', shipped: 'Yoʻlda', delivered: 'Yetkazildi', cancelled: 'Bekor qilingan' }, PICKUP: Record<string, string> = { shipped: 'Olib ketishga tayyor', delivered: 'Topshirildi' };
const statusName = (r: { status: string; fulfillment: string }) => (r.fulfillment === 'pickup' && PICKUP[r.status]) || STATUS[r.status] || r.status;
/** One word about the money of an order, from what is recorded. */
const paymentName = (r: { status: string; paymentStatus: string; due: number; total: number }) => r.paymentStatus === 'refunded' ? 'Pul qaytarilgan' : r.paymentStatus === 'paid' ? 'Toʻlangan' : r.status === 'cancelled' ? 'Toʻlov kutilmaydi' : r.due > 0 && r.due < r.total ? 'Qisman toʻlangan' : r.paymentStatus === 'verifying' ? 'Tekshirilmoqda' : r.paymentStatus === 'failed' ? 'Toʻlov oʻtmadi' : 'Toʻlanmagan';
const FILTER: Record<Filter, string> = { all: 'Barcha buyurtmalar', received: 'Puli tushgan buyurtmalar', refunded: 'Puli qaytarilgan buyurtmalar', outstanding: 'Puli hali olinmagan buyurtmalar' };
const today = () => new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10), back = (days: number) => new Date(Date.parse(today()) - days * 86_400_000).toISOString().slice(0, 10);
const dayName = (d: string, year = true) => `${formatDay(d)}${year ? ` ${d.slice(0, 4)}` : ''}`;
export const periodName = (p: { from: string; to: string }) => (p.from === p.to ? dayName(p.from) : `${dayName(p.from, p.from.slice(0, 4) !== p.to.slice(0, 4))} – ${dayName(p.to)}`);

/** The file repeats the screen: the same period, filter, three sums and rows. No customer name, phone or address goes into it. */
export function reportRows(s: Summary, rows: Row[], filter: Filter, madeAt: string): Cell[][] {
  const total = (pick: (r: Row) => number) => rows.reduce((a, r) => a + pick(r), 0), due = (r: Row) => (r.inPeriod ? r.due : 0);
  return [
    ['Savdo va tushum'], ['Davr', periodName(s.period)], ['Roʻyxat', FILTER[filter]], ['Tayyorlandi', madeAt], [],
    ['Pul tushdi, soʻm', s.received.amount], ['Qaytarildi, soʻm', s.refunded.amount], ['Hali olinmagan, soʻm', s.outstanding.amount],
    ...(s.undatedRefunds.amount ? [['Sanasi yozilmagan qaytaruv, soʻm', s.undatedRefunds.amount] as Cell[]] : []), [],
    ['Buyurtma', 'Buyurtma sanasi', 'Holat', 'Toʻlov', 'Toʻlov usuli', 'Buyurtma summasi', 'Shu davrda tushgan', 'Shu davrda qaytarilgan', 'Hali olinmagan', 'Izoh'],
    ...rows.map(r => [r.orderNumber, formatDateTime(r.createdAt), statusName(r), paymentName(r), METHOD[r.paymentMethod] || r.paymentMethod, r.total, r.received, r.refunded, r.inPeriod ? r.due : null,
      [!r.inPeriod && `Oldingi davr buyurtmasi${r.due ? `, hozirgi qarzi ${money(r.due)}` : ''}`, r.feePending && 'Yetkazish narxi hali aniqlanmagan'].filter(Boolean).join('; ')] as Cell[]),
    ['Roʻyxat jami', null, null, null, null, null, total(r => r.received), total(r => r.refunded), total(due)],
  ];
}

function Card({ icon, title, value, note, extra, active, tone, onClick }: { icon: IconName; title: string; value: string | null; note: string; extra?: string; active: boolean; tone: string; onClick: () => void }) {
  return <button type="button" className={`fin-card ${tone}${active ? ' active' : ''}`} aria-pressed={active} onClick={onClick}><span className="fin-title"><Icon name={icon} size={20} />{title}</span>{value === null ? <span className="skeleton" style={{ height: 34, width: '70%' }} /> : <strong className="num">{value}</strong>}<span className="fin-note">{note}</span>{extra && <span className="fin-note">{extra}</span>}</button>;
}

export function FinanceView({ request, version: newest, onOpenOrder }: { request: Request; version?: unknown; onOpenOrder: (id: number) => void }) {
  // Every figure here is a pass over the period's orders: the first change while the section is open shows at once, then once a minute.
  const version = useCalm(newest, 60_000);
  const [preset, setPreset] = useState<'today' | 'week' | 'month' | 'custom'>('today'), [from, setFrom] = useState(today()), [to, setTo] = useState(today()), [filter, setFilter] = useState<Filter>('all'), [page, setPage] = useState(1), [tick, setTick] = useState(0);
  const [s, setS] = useState<Summary | null>(null), [list, setList] = useState<{ key: string; rows: Row[]; total: number } | null>(null), [error, setError] = useState(''), [listError, setListError] = useState(''), [open, setOpen] = useState<number | null>(null), [saving, setSaving] = useState(false), [saved, setSaved] = useState('');
  const ready = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to, period = `from=${from}&to=${to}`, key = `${period}&filter=${filter}`;
  // Figures of another period are never left under the new dates: they go before the new ones come.
  const shown = s && s.period.from === from && s.period.to === to ? s : null, rows = list?.key === key ? list : null;
  useEffect(() => { if (!ready) return; let live = true; request<Summary>(`/admin/finance/summary?${period}`).then(r => { if (live) { setS(r); setError(''); } }).catch(e => { if (live) { setS(null); setError(friendlyError(e)); } }); return () => { live = false; }; }, [period, ready, tick, version]);
  const loadRows = async (upTo: number) => { const all: Row[] = []; let total = 0; for (let p = 1; p <= upTo; p++) { const r = await request<{ rows: Row[]; total: number }>(`/admin/finance/orders?${key}&limit=20&page=${p}`); total = r.total; all.push(...r.rows.filter(x => !all.some(y => y.id === x.id))); if (all.length >= total) break; } return { key, rows: all, total }; };
  useEffect(() => { if (!ready) return; let live = true; loadRows(page).then(r => { if (live) { setList(r); setListError(''); } }).catch(e => { if (live) { setList(null); setListError(friendlyError(e)); } }); return () => { live = false; }; }, [key, ready, page, tick, version]);
  const choose = (p: typeof preset) => { setPreset(p); setPage(1); setSaved(''); if (p === 'custom') return; setTo(today()); setFrom(p === 'today' ? today() : back(p === 'week' ? 6 : 29)); };
  const pick = (f: Filter) => { setFilter(o => (o === f ? 'all' : f)); setPage(1); setSaved(''); }, retry = () => setTick(t => t + 1);
  const download = async (type: 'xlsx' | 'csv') => {
    setSaving(true); setSaved('');
    try {
      const r = await request<Summary & { rows: Row[] }>(`/admin/finance/export?${key}`), cells = reportRows(r, r.rows, filter, formatDateTime(new Date().toISOString())), name = `savdo-va-tushum-${from}${from === to ? '' : `_${to}`}`;
      if (type === 'xlsx' && canSaveFiles()) { saveBytes(`${name}.xlsx`, toXlsx(cells, 'Savdo va tushum', [34, 24, 18, 18, 18, 18, 20, 22, 18, 44])); setSaved('Hisobot yuklab olindi'); }
      else setSaved(saveText(`${name}.csv`, toCsv(cells)) === 'share' ? 'Bu ilova fayl saqlay olmaydi — hisobot matn koʻrinishida ulashildi' : 'Hisobot yuklab olindi');
    } catch (e) { setSaved(friendlyError(e)); } finally { setSaving(false); }
  };
  const sum = (x: Sum | undefined) => (error ? 'Maʼlumot yoʻq' : x ? money(x.amount) : null), count = (n: number) => `${num(n)} ta buyurtma`, o = shown?.outstanding;
  return <div className="finance">
    <div className="fin-head"><div className="seg-chips fin-presets" role="group" aria-label="Davr">{([['today', 'Bugun'], ['week', '7 kun'], ['month', '30 kun'], ['custom', 'Sana tanlash']] as const).map(([k, l]) => <button key={k} type="button" className={`chip${preset === k ? ' active' : ''}`} aria-pressed={preset === k} onClick={() => choose(k)}>{l}</button>)}</div>
      <button type="button" className="btn btn-secondary fin-save" disabled={saving || !shown} onClick={() => void download('xlsx')}><Icon name="download" size={18} />{saving ? 'Tayyorlanmoqda...' : 'Hisobotni yuklab olish'}</button></div>
    {preset === 'custom' && <div className="form-grid fin-dates"><Field label="Qaysi kundan"><input className="input" type="date" value={from} max={to || today()} onChange={e => { setFrom(e.target.value); setPage(1); }} /></Field><Field label="Qaysi kungacha"><input className="input" type="date" value={to} min={from} max={today()} onChange={e => { setTo(e.target.value); setPage(1); }} /></Field></div>}
    <p className="fin-period" role="status"><strong>{ready ? periodName({ from, to }) : 'Sanani toʻliq tanlang'}</strong>{saved && <span> · {saved}</span>}</p>
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}<div className="banner-actions"><button type="button" className="btn btn-sm btn-secondary" onClick={retry}>Qayta urinish</button></div></div></div>}
    <div className="fin-cards">
      <Card icon="wallet" tone="in" title="Pul tushdi" value={sum(shown?.received)} note="Haqiqatan kelib tushgan toʻlovlar" extra={shown ? count(shown.received.orders) : undefined} active={filter === 'received'} onClick={() => pick('received')} />
      <Card icon="refresh" tone="out" title="Qaytarildi" value={sum(shown?.refunded)} note="Mijozlarga qaytarilgan pul" extra={shown ? count(shown.refunded.orders) : undefined} active={filter === 'refunded'} onClick={() => pick('refunded')} />
      <Card icon="clock" tone="due" title="Hali olinmagan" value={sum(o)} note={`Shu davrda berilgan, hozirgacha toʻlanmagan${o ? `: ${count(o.orders)}` : ''}`} extra={o && o.all.amount !== o.amount ? `Barcha sanalar boʻyicha: ${money(o.all.amount)} (${num(o.all.orders)} ta)` : undefined} active={filter === 'outstanding'} onClick={() => pick('outstanding')} />
    </div>
    {shown && (shown.outstanding.feePending > 0 || shown.undatedRefunds.amount > 0 || shown.paidWithoutRecord > 0 || shown.paymeTest || !!shown.unknownMode) && <ul className="fin-notes">
      {shown.outstanding.feePending > 0 && <li>{count(shown.outstanding.feePending)}da yetkazish narxi hali aniqlanmagan: u «Hali olinmagan»ga qoʻshilmagan.</li>}
      {shown.undatedRefunds.amount > 0 && <li>{money(shown.undatedRefunds.amount)} qaytaruvning sanasi yozilmagan. U hech bir davrga qoʻshilmagan.</li>}
      {shown.paidWithoutRecord > 0 && <li>{count(shown.paidWithoutRecord)} «Toʻlangan» deb belgilangan, lekin toʻlov yozuvi toʻliq emas. Yetishmagan summa hisoblanmagan.</li>}
      {shown.paymeTest && <li>Sinov toʻlovlari: {money(shown.testPayments?.amount || 0)}. Bu haqiqiy pul emas va tushumga qoʻshilmagan.</li>}{!!shown.unknownMode && <li>{num(shown.unknownMode)} ta onlayn toʻlovda sinov yoki haqiqiy ekani yozilmagan. Provayder kabinetida tekshiring.</li>}</ul>}
    <section className="panel fin-orders"><div className="panel-head"><div><h3>{filter === 'all' ? 'Buyurtmalar' : FILTER[filter]}</h3><p>{filter === 'all' ? 'Shu davrdagi buyurtma, toʻlov va qaytaruvlar' : ''}{rows ? `${filter === 'all' ? ' · ' : ''}${num(rows.total)} ta` : ''}</p></div>{filter !== 'all' && <button type="button" className="btn btn-sm btn-secondary" onClick={() => pick('all')}>Hammasini koʻrsatish</button>}</div>
      {listError && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{listError}<div className="banner-actions"><button type="button" className="btn btn-sm btn-secondary" onClick={retry}>Qayta urinish</button></div></div></div>}
      {!rows && !listError && ready && <div className="skeleton" style={{ height: 160, borderRadius: 16 }} aria-label="Yuklanmoqda" />}
      {rows && !rows.rows.length && <EmptyState icon="wallet" title={filter === 'refunded' ? 'Qaytarilgan pul yoʻq' : filter === 'outstanding' ? 'Olinmagan pul yoʻq' : 'Hozircha toʻlovlar yoʻq'} text={filter === 'all' ? 'Bu davrda buyurtma ham, toʻlov ham boʻlmagan.' : 'Boshqa davrni tanlab koʻring.'} />}
      {!!rows?.rows.length && <div className="fin-list">{rows.rows.map(r => <button key={r.id} type="button" className="fin-row" onClick={() => setOpen(r.id)}><span className="fin-who"><strong className="num">{r.orderNumber}</strong><span className="t-caption num">{formatDateTime(r.createdAt)}{r.inPeriod ? '' : ' · oldingi davr'}</span></span>
        <span className="fin-tags"><span className={`badge ${r.paymentStatus === 'paid' ? 'badge-ok' : r.paymentStatus === 'refunded' ? 'badge-cancelled' : r.status === 'cancelled' ? 'plain' : 'badge-new'}`}>{paymentName(r)}</span><span className="badge plain">{statusName(r)}</span></span>
        <span className="fin-sum"><strong className="num">{money(r.total)}</strong>{r.received > 0 && r.received !== r.total && <span className="t-caption num">tushdi {money(r.received)}</span>}{r.refunded > 0 && <span className="t-caption num">qaytarildi {money(r.refunded)}</span>}{r.due > 0 && r.due !== r.total && <span className="t-caption num">qoldi {money(r.due)}</span>}</span></button>)}</div>}
      {rows && rows.rows.length < rows.total && <button type="button" className="btn btn-secondary btn-block" onClick={() => setPage(p => p + 1)}>Yana koʻrsatish ({num(rows.total - rows.rows.length)})</button>}</section>
    {shown && <details className="panel fin-more"><summary>Batafsil</summary>
      <h4>Pul qanday tushdi</h4>{shown.received.methods.length ? <dl>{shown.received.methods.map(m => <div key={m.method}><dt>{METHOD[m.method] || m.method}</dt><dd className="num">{money(m.amount)}</dd></div>)}<div className="total"><dt>Tushgan puldan qaytarilgani ayirilsa</dt><dd className="num">{money(shown.received.amount - shown.refunded.amount)}</dd></div></dl> : <p className="t-caption">Bu davrda pul tushmagan.</p>}
      <h4>Shu davrda berilgan buyurtmalar qiymati</h4><dl><div><dt>Mahsulotlar</dt><dd className="num">{money(shown.ordered.goods)}</dd></div><div><dt>Chegirmalar</dt><dd className="num">−{money(shown.ordered.discount)}</dd></div><div><dt>Bonus ball bilan toʻlangan (pul emas)</dt><dd className="num">−{money(shown.ordered.bonus)}</dd></div><div><dt>Yetkazish haqi</dt><dd className="num">{money(shown.ordered.delivery)}</dd></div><div className="total"><dt>{count(shown.ordered.orders)}, bekor qilinganlarsiz</dt><dd className="num">{money(shown.ordered.total)}</dd></div></dl>
      <p className="t-caption">Buyurtma qiymati — tushgan pul emas. Pul toʻlov qilingan kunda «Pul tushdi»ga qoʻshiladi.</p><p className="t-caption">Foyda: tannarx usuli tanlangach koʻrinadi.</p>
      <button type="button" className="btn btn-quiet" disabled={saving} onClick={() => void download('csv')}>CSV koʻrinishida olish</button></details>}
    {open && <OrderMoney request={request} id={open} onClose={() => setOpen(null)} onOrder={id => { setOpen(null); onOpenOrder(id); }} />}
  </div>;
}

function OrderMoney({ request, id, onClose, onOrder }: { request: Request; id: number; onClose: () => void; onOrder: (id: number) => void }) {
  const [d, setD] = useState<Detail | null>(null), [error, setError] = useState(''), load = () => { setError(''); request<Detail>(`/admin/finance/orders/${id}`).then(setD).catch(e => setError(friendlyError(e))); }, once = useRef(false); useEffect(() => { if (!once.current) { once.current = true; load(); } }, []);
  const o = d?.order, line = (label: string, value: string, cls = '') => <div className={cls}><dt>{label}</dt><dd className="num">{value}</dd></div>;
  return <Modal title={o?.orderNumber || 'Buyurtma hisobi'} subtitle={o ? `${formatDateTime(o.createdAt)} · ${statusName(o)} · ${paymentName(o)}` : undefined} onClose={onClose} footer={o && <button type="button" className="btn btn-secondary" onClick={() => onOrder(o.id)}>Buyurtmani ochish</button>}>
    <div className="fin-more"><ErrorBox text={error} />{error && <button type="button" className="btn btn-sm btn-secondary" onClick={load}>Qayta urinish</button>}{!d && !error && <div className="skeleton" style={{ height: 180, borderRadius: 16 }} />}
      {d && o && <><dl>{line('Mahsulotlar summasi', money(o.goods))}{line(o.promoCode ? `Chegirma (${o.promoCode})` : 'Chegirma', o.discount ? `−${money(o.discount)}` : money(0))}{line(o.bonusPoints ? `Ishlatilgan bonus (${num(o.bonusPoints)} ball)` : 'Ishlatilgan bonus', o.bonus ? `−${money(o.bonus)}` : money(0))}{line('Yetkazish haqi', o.feePending ? 'Hisoblanmagan' : money(o.delivery))}{line('Buyurtma summasi', money(o.total), 'total')}</dl>
        <dl>{line('Tushgan pul', money(d.received.amount), 'total')}{d.received.events.map((e, i) => <div key={i} className="sub"><dt>{METHOD[e.method] || e.method} · {formatDateTime(e.at)}</dt><dd className="num">{money(e.amount)}</dd></div>)}
          {line('Qaytarilgan pul', money(d.refunded.amount), 'total')}{d.refunded.events.map((e, i) => <div key={i} className="sub"><dt>{e.kind === 'partial' ? 'Qisman qaytarildi' : 'Toʻliq qaytarildi'} · {e.at ? formatDateTime(e.at) : 'sanasi yozilmagan'}{e.reason ? ` · ${e.reason}` : ''}</dt><dd className="num">{money(e.amount)}</dd></div>)}
          {o.due > 0 && line('Hali olinmagan', money(o.due), 'total')}</dl>
        {d.refunded.amount > 0 && <p className="t-caption">Mahsulotning omborga qaytishi alohida yoziladi: {d.goodsReturned ? `${num(d.goodsReturned)} dona qaytgan` : 'hali qaytgani yozilmagan'}.</p>}</>}</div></Modal>;
}
