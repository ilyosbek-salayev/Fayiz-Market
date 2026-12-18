// Admin Experience 2.0 screens (V2.0 Phase 04, mockups admin 02, 11, 13, 19, 24). Presentational on top of the
// existing endpoints: nothing here adds a server rule, role or provider.
import { useEffect, useState, type ReactNode } from 'react';
import { money } from '@fayz/shared';
import { Icon, type IconName } from '../../../packages/ui/src/Icon';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { deliveryNames } from '../../../packages/ui/src/stages';
import { EmptyState, Modal } from './components';
import { NotificationSettings, WebPushSettings } from './notification-settings';
import type { Notice, Request } from './expansion';
import { NotificationHistory } from './admin-ops';
import { NoticeCenter } from './notice-center';
import { DispatcherPanel } from './dispatcher';
import { useMapsConfig } from '../../../packages/ui/src/maps';

/** List row from the mockups: icon chip, title, caption, chevron. */
export function NavRow({ icon, title, caption, onClick, end }: { icon: IconName; title: string; caption?: ReactNode; onClick?: () => void; end?: ReactNode }) {
  const inner = <><span className="row-chip" aria-hidden="true"><Icon name={icon} size={20} /></span><span className="row-text"><strong>{title}</strong>{caption && <span className="t-caption">{caption}</span>}</span>{end ?? (onClick ? <Icon name="chevron" size={18} className="row-chev" /> : null)}</>;
  return onClick ? <button type="button" className="nav-row-card" onClick={onClick}>{inner}</button> : <div className="nav-row-card">{inner}</div>;
}

const TZ_MS = 5 * 3600_000;
const tashkentDay = (ms = Date.now()) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
const PERIODS: [string, string, number][] = [['today', 'Bugun', 0], ['7', '7 kun', 6], ['30', '30 kun', 29]];
type Kpi = { orders?: number; logins?: number; pageViews?: number; clicks?: number; sessions?: number };
type MiniOrder = { id: number; orderNumber: string; status: string; total: number; createdAt: string; fulfillment?: string };

/**
 * Panel (mockup admin 02): new orders, customer sign-ins, page views and button taps for the chosen period from the
 * existing analytics endpoint (owner, or a manager the owner allowed). Without permission or data the cards say so —
 * no invented numbers. Recent orders come from the existing order list.
 */
export type Focus = 'new' | 'unpaid' | 'low' | 'out';
export function DashboardOverview({ request, pending, orders, statusNames, onOpenOrder, onAllOrders, onStats, today, stock, awaiting = 0, onFocus }: {
  request: Request; pending: number; orders: MiniOrder[]; statusNames: Record<string, string>;
  onOpenOrder: (id: number) => void; onAllOrders: () => void; onStats?: () => void;
  today?: { orders: number; total: number; received?: number; refunded?: number } | null; stock?: { low?: number; out?: number } | null; awaiting?: number; onFocus?: (f: Focus) => void;
}) {
  const [period, setPeriod] = useState('today');
  const [kpi, setKpi] = useState<Kpi | null>(null); const [state, setState] = useState<'loading' | 'ok' | 'denied' | 'error'>('loading');
  useEffect(() => {
    let live = true; setState('loading');
    const back = PERIODS.find(p => p[0] === period)![2], to = tashkentDay(), from = tashkentDay(Date.now() - back * 86_400_000);
    request<{ kpi: Kpi }>(`/admin/analytics?from=${from}&to=${to}`).then(r => { if (live) { setKpi(r.kpi); setState('ok'); } })
      .catch(e => { if (live) { setKpi(null); setState((e as { status?: number }).status === 403 ? 'denied' : 'error'); } });
    return () => { live = false; };
  }, [period]);
  const stat = (label: string, icon: IconName, value: number | undefined, extra?: string) => <div className="stat-card" key={label}>
    <span className="stat-label">{label}</span><Icon name={icon} size={20} className="stat-ico" />
    {state === 'loading' ? <span className="skeleton" style={{ height: 28, width: 56 }} /> : state === 'ok' && value !== undefined ? <strong className="num">{value}</strong> : <span className="stat-none">{state === 'denied' ? 'Ruxsat yoʻq' : 'Maʼlumot yoʻq'}</span>}
    {extra && <span className="t-caption">{extra}</span>}
  </div>;
  // Phase 04.1: what needs a person now, most urgent first; every item opens the filtered list.
  const attention: [Focus, IconName, string, number, string][] = ([
    ['new', 'receipt', 'Tasdiqlanmagan buyurtmalar', pending, 'Qabul qiling yoki bekor qiling'],
    ['unpaid', 'wallet', 'Toʻlovi tasdiqlanmagan', awaiting, 'Yetkazilgan, pul hali qayd etilmagan'],
    ['out', 'box', 'Tugagan mahsulotlar', stock?.out || 0, 'Faol, lekin sotib boʻlmaydi'],
    ['low', 'alert', 'Kam qolgan mahsulotlar', stock?.low || 0, '1–5 dona qoldi'],
  ] as [Focus, IconName, string, number, string][]).filter(a => a[3] > 0);
  return <>
    {today && <section className="today-card" aria-label="Bugungi buyurtmalar summasi"><span className="row-chip" aria-hidden="true"><Icon name="tag" size={22} /></span><div><span className="t-caption">Bugungi buyurtmalar summasi</span><strong className="num">{money(today.total)}</strong><span className="t-caption"><span className="num">{today.orders}</span> ta buyurtma · bekor qilinganlarsiz, Toshkent vaqti</span>
      {today.received != null && <><span className="t-caption">Bugun tushgan pul</span><strong className="num">{money(today.received)}</strong></>}
      {today.refunded != null && <span className="t-caption">Bugun qaytarilgan pul · {money(today.refunded)}</span>}
    </div></section>}
    {onFocus && <section className="attention" aria-label="Diqqat talab qiladi">
      <h2 className="t-h2">Diqqat talab qiladi</h2>
      {attention.length ? <div className="row-list">{attention.map(([key, icon, title, count, hint]) => <NavRow key={key} icon={icon} title={title} caption={hint} onClick={() => onFocus(key)} end={<span className={`count-badge${key === 'new' || key === 'out' ? ' unread' : ''}`}>{count}</span>} />)}</div>
        : <p className="t-caption stat-note">Hozir shoshilinch ish yoʻq: yangi buyurtma, toʻlovsiz yetkazma va tugagan mahsulot yoʻq.</p>}
    </section>}
    <div className="seg-chips" role="radiogroup" aria-label="Davr">{PERIODS.map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={period === key} className={`chip${period === key ? ' active' : ''}`} onClick={() => setPeriod(key)}>{label}</button>)}</div>
    <div className="stat-grid">
      <div className="stat-card"><span className="stat-label">Yangi buyurtmalar</span><Icon name="receipt" size={20} className="stat-ico" /><strong className="num">{pending}</strong><span className="t-caption">tasdiqlanmagan, hozir</span></div>
      {stat('Mijoz kirishlari', 'user', kpi?.logins)}
      {stat('Sahifa koʻrishlar', 'grid', kpi?.pageViews)}
      {stat('Tugma bosishlar', 'chart', kpi?.clicks)}
    </div>
    {state === 'denied' && <p className="t-caption stat-note">Statistikani doʻkon egasi yoki ruxsat berilgan admin koʻradi.</p>}
    {state === 'ok' && !kpi?.sessions && <p className="t-caption stat-note">Bu davrda mijoz ilovasidan statistika kelmagan (yoki mijozlar uni oʻchirgan).</p>}
    <div className="section-row"><h2 className="t-h2">Soʻnggi buyurtmalar</h2><button type="button" className="link-btn" onClick={onAllOrders}>Barchasi<Icon name="chevron" size={16} /></button></div>
    {orders.length ? <div className="recent-list">{orders.slice(0, 5).map(o => <button key={o.id} type="button" className="recent-card" onClick={() => onOpenOrder(o.id)}>
      <span className="recent-main"><strong className="num">{o.orderNumber}</strong><span className="t-caption num">{money(o.total)} · {formatDateTime(o.createdAt)}</span></span>
      <span className={`badge badge-${o.status}`}>{statusNames[o.status] || o.status}</span>
    </button>)}</div> : <EmptyState icon="receipt" title="Buyurtma yoʻq" text="Mijoz ilovasidan tushgan buyurtmalar shu yerda koʻrinadi." />}
    {onStats && <button type="button" className="link-row" onClick={onStats}><span>Statistikani batafsil koʻrish</span><Icon name="chevron" size={18} /></button>}
  </>;
}

type Courier = { id: number; name: string; phone: string | null; active: number; activeDeliveries: number; rating: number | null };
/** Kuryer (mockup admin 13): couriers with their active deliveries from GET /admin/couriers. Assignment stays in the order. */
export function CouriersView({ request, orders, onOpenOrder }: { request: Request; orders: (MiniOrder & { courierName?: string | null; deliveryStatus?: string | null })[]; onOpenOrder: (id: number) => void }) {
  const [list, setList] = useState<Courier[] | null>(null); const [error, setError] = useState('');
  const [tab, setTab] = useState<'active' | 'done'>('active');
  useEffect(() => { request<{ couriers: Courier[] }>('/admin/couriers').then(r => setList(r.couriers)).catch(e => setError(friendlyError(e))); }, []);
  const ACTIVE = ['assigned', 'accepted', 'picked_up', 'on_the_way', 'arrived', 'handed_over'];
  const deliveries = orders.filter(o => o.deliveryStatus && (tab === 'active' ? ACTIVE.includes(o.deliveryStatus) : !ACTIVE.includes(o.deliveryStatus)));
  const maps = useMapsConfig();
  return <>
    {maps.live?.dispatcher && <><h2 className="t-h2 section-title">Dispetcher</h2><DispatcherPanel request={request} onOpenOrder={onOpenOrder} /></>}
    <div className="seg-chips" role="tablist">{([['active', 'Faol'], ['done', 'Yakunlangan']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={`chip${tab === k ? ' active' : ''}`} onClick={() => setTab(k)}>{l}</button>)}</div>
    {deliveries.length ? <div className="recent-list">{deliveries.map(o => <button key={o.id} type="button" className="recent-card tall" onClick={() => onOpenOrder(o.id)}>
      <span className="recent-main"><strong className="num">{o.orderNumber}</strong><span className="t-caption">{o.courierName || 'Kuryer'} · {formatDateTime(o.createdAt)}</span><span className="recent-link">Yetkazma tafsiloti</span></span>
      <span className="badge badge-shipped">{deliveryNames[o.deliveryStatus || ''] || o.deliveryStatus}</span>
    </button>)}</div> : <p className="t-caption stat-note">{tab === 'active' ? 'Joriy sahifadagi buyurtmalarda faol yetkazma yoʻq.' : 'Joriy sahifada yakunlangan yetkazma yoʻq.'}</p>}
    <h2 className="t-h2 section-title">Kuryerlar</h2>
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
    {!list && !error && <div className="skeleton" style={{ height: 64, borderRadius: 16 }} />}
    {list && !list.length && <EmptyState icon="courier" title="Kuryer yoʻq" text="Kuryer «Xodimlar» boʻlimida qoʻshiladi." />}
    {list && list.length > 0 && <div className="row-list">{list.map(c => <NavRow key={c.id} icon="courier" title={c.name || 'Kuryer'} caption={<>{c.active ? `${c.activeDeliveries} ta faol yetkazma` : 'Oʻchirilgan'}{c.rating ? ` · ★ ${c.rating}` : ''}</>} end={c.active ? <span className="badge badge-ok">Faol</span> : <span className="badge">Nofaol</span>} />)}</div>}
  </>;
}

/** Sozlamalar index (mockup admin 11): rows jump to the existing panels below; nothing is removed. */
export function SettingsIndex({ items }: { items: [string, IconName, string, string][] }) {
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return <div className="row-list settings-index">{items.map(([id, icon, title, caption]) => <NavRow key={id} icon={icon} title={title} caption={caption} onClick={() => go(id)} />)}</div>;
}

/** Bildirishnomalar (mockups admin 19, delivery 09/10): the notices this app already has + device permission. */
export function NotificationsModal({ notices, onOpenOrder, onClear, onClose, webPush, request, staffKey, centre, onOpenCase }: { /** Phase 12: the server keeps the list and the read state; the number changes with every new notice. */ centre?: number; onOpenCase?: (id: number) => void; notices: Notice[]; onOpenOrder: (id: number) => void; onClear: () => void; onClose: () => void; webPush: boolean; request: Request; staffKey: string }) {
  return <Modal title="Bildirishnomalar" subtitle="Yangi xabarlar, tarix va shu qurilmadagi ruxsat" onClose={onClose}>
    <div className="form-stack">
      {centre !== undefined ? <NoticeCenter request={request} tick={centre} onOpen={n => { onClose(); if (n.caseId) onOpenCase?.(n.caseId); else if (n.orderId) onOpenOrder(n.orderId); }} /> : <>{notices.length > 0 && <><h3 className="t-h2">Yangi xabarlar</h3><div className="row-list">{notices.map(n => <NavRow key={n.id} icon="receipt" title={n.title} caption={n.body} onClick={n.orderId ? () => { onClose(); onOpenOrder(n.orderId!); } : undefined} end={<span className="unseen-dot" aria-label="Yangi" />} />)}</div>
        <button type="button" className="btn btn-quiet btn-block" onClick={onClear}>Hammasini oʻqildi deb belgilash</button></>}
      <NotificationHistory request={request} staffKey={staffKey} onOpenOrder={onOpenOrder} onClose={onClose} /></>}
      <NotificationSettings />
      {webPush && <WebPushSettings request={request} />}
    </div>
  </Modal>;
}
