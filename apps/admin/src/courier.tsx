// Courier interface inside the admin app (role "courier"). Mobile-first; the API only returns the courier's
// own deliveries, and contact/destination only while the delivery is active.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { IconName } from '../../../packages/ui/src/Icon';
import { HintButton } from '../../../packages/ui/src/hint';
import { NotificationSettings } from './notification-settings';
import { NoticeCenter } from './notice-center';
import { Modal } from './components';
import { money } from '@fayz/shared';
import { BrandMark, Icon } from '../../../packages/ui/src/Icon';
import { NETWORK_MESSAGE, formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { MapView, directionsLink, formatCoords, useMapsConfig, type LatLng, type MapMarker } from '../../../packages/ui/src/maps';
import { OfflineMapsPanel } from '../../../packages/ui/src/map-ui';
import { NavigationScreen } from '../../../packages/ui/src/navigation';
import { useLiveCourier } from '../../../packages/ui/src/live-courier';
import { keepScreenOn, openExternal } from '../../../packages/ui/src/native';
import { agoText, deliveryNames } from '../../../packages/ui/src/stages';
import { pendingNativeOrder, acknowledgeNativeOrder } from './push-register';
import { useBackClose } from '../../../packages/ui/src/back';
import { EmptyState, Field } from './components';
import { PasswordPanel, useNotifications, type Request } from './expansion';

type Row = { id: number; status: string; version: number; assignedAt: string; updatedAt: string; orderNumber: string; total: number; address: string; itemCount: number };
type Detail = {
  routeVersion?: number;
  delivery: { id: number; status: string; version: number; assignedAt: string; acceptedAt: string | null; pickedUpAt: string | null; arrivedAt: string | null; handedOverAt: string | null; confirmedAt: string | null };
  order: { orderNumber: string; total: number; status: string; createdAt: string; items: { name: string; quantity: number; price: number }[]; customerName: string; phone: string | null; address: string | null; details: string | null; note: string | null; location: LatLng | null };
  pickup: { address: string; lat: number | null; lng: number | null };
};
const ACTIVE = ['assigned', 'accepted', 'picked_up', 'on_the_way', 'arrived'];
const SHARE = ['accepted', 'picked_up', 'on_the_way', 'arrived'];
const actions: Record<string, [string, string, 'navigation' | 'box' | 'pin' | 'check' | 'courier'][]> = {
  assigned: [['accept', 'Qabul qilish', 'check']], accepted: [['pickup', 'Mahsulotni oldim', 'box']],
  picked_up: [['depart', 'Yoʻlga chiqdim', 'courier']], on_the_way: [['arrive', 'Manzilga yetib keldim', 'pin']], arrived: [['handover', 'Mijozga topshirdim', 'check']],
};
/** Status card per step (mockups delivery 02–05). Text only describes the real state; it never promises a time. */
const stepCards: Record<string, [string, string, IconName]> = {
  assigned: ['Yangi yetkazma', 'Buyurtma sizga biriktirildi.', 'courier'],
  accepted: ['Buyurtma qabul qilindi', 'Avval mahsulotni doʻkondan oling.', 'box'],
  picked_up: ['Mahsulot olindi', 'Yoʻlga chiqqaningizda «Yoʻlga chiqdim» ni bosing.', 'courier'],
  on_the_way: ['Yoʻldaman', 'Mijoz manzili sari.', 'courier'],
  arrived: ['Manzilga yetib keldingiz', 'Buyurtmani mijozga topshiring.', 'pin'],
  handed_over: ['Topshirildi', 'Mijoz ilovada tasdiqlashi kutilmoqda — yetkazma hali yakunlanmagan.', 'clock'],
};

export function CourierApp({ connected, request, me, onLogout, onLock, mapsKey, securityPanel, syncVersion, latestNotice, liveAuth, unreadNotices }: { /** Phase 12: unread number from the server; absent while the notification centre is off. */ unreadNotices?: number; /** The live socket is up: changes arrive as signals, the clock is only a safety net. */ connected?: boolean; request: Request; me: { name: string; email: string }; onLogout: () => void; onLock?: () => void; mapsKey?: string; securityPanel?: React.ReactNode; liveAuth?: { api: string; token: string }; syncVersion?: number; latestNotice?: number }) {
  const mapsCfg = useMapsConfig();
  // Never share an offline destination with another sign-in, even after a late response.
  const detailCache = useRef(new Map<number, Detail>()).current;
  // Route sync versions belong to a delivery, even when its navigation screen is closed between legs.
  const routeVersions = useRef(new Map<number, number>()).current;
  const [tab, setTab] = useState<'active' | 'history' | 'profile'>('active');
  const [rows, setRows] = useState<Row[] | null>(null); const [openId, setOpenId] = useState(0); const [error, setError] = useState('');
  const [banner, setBanner] = useState(''); const [bellOpen, setBellOpen] = useState(false);
  const load = useCallback(async () => { try { const r = await request<{ deliveries: Row[] }>('/courier/deliveries'); setRows(r.deliveries); setError(''); } catch (e) { setError(friendlyError(e)); } }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setInterval(() => document.visibilityState === 'visible' && load(), connected ? 120_000 : 30_000); return () => clearInterval(t); }, [load, connected]);
  useNotifications(request, 'courier', latestNotice, fresh => { setBanner(fresh[0].title); void load(); });
  // Live: a new assignment or a change by the shop refreshes the list without pulling down to refresh.
  useEffect(() => { if (syncVersion !== undefined) void load(); }, [syncVersion]);
  useEffect(() => { const open = (e: Event) => { const id = Number((e as CustomEvent).detail); if (Number.isSafeInteger(id) && id > 0) { acknowledgeNativeOrder(id); setTab('active'); setOpenId(id); } }; window.addEventListener('fayz-open-order', open); const pending = pendingNativeOrder(); if (pending) open(new CustomEvent('fayz-open-order', { detail: pending })); return () => window.removeEventListener('fayz-open-order', open); }, []);
  const sharing = (rows || []).filter(r => SHARE.includes(r.status));
  // Phase 07: live publishing over WebSocket (no D1 write per position) when live_delivery is on; otherwise the
  // existing location sharing, unchanged. Exactly one of the two runs.
  const liveOn = !!mapsCfg.live?.enabled && !!liveAuth?.token;
  const [stops, setStops] = useState<number[]>([]);
  useEffect(() => { if (liveOn && mapsCfg.live?.multiStop) request<{ order: number[] }>('/courier/stops').then(r => setStops(r.order)).catch(() => undefined); }, [liveOn, mapsCfg.live?.multiStop, syncVersion]);
  const legacy = useLocationSharing(request, liveOn ? [] : sharing.map(r => r.id));
  const live = useLiveCourier(liveAuth?.api || '', liveAuth?.token || '', liveOn ? sharing : [], currentStop(sharing, stops), liveOn, () => void load(), !!mapsCfg.live?.background);
  const tracker: Tracker = liveOn ? { state: live.state === 'paused' ? 'off' : live.state, last: live.last, sentAt: live.sentAt, message: live.paused ? 'Kuzatuv toʻxtatilgan — mijoz joylashuvingizni koʻrmaydi.' : live.message, live } : legacy;
  const list = (rows || []).filter(r => tab === 'active' ? ACTIVE.includes(r.status) || r.status === 'handed_over' : !ACTIVE.includes(r.status) && r.status !== 'handed_over')
    // Multi-stop (dispatcher-approved order): active deliveries follow the stop sequence.
    .sort((x, y) => tab === 'active' && stops.length ? (stops.indexOf(x.id) + 1 || 99) - (stops.indexOf(y.id) + 1 || 99) : 0);
  useBackClose(!!openId, () => { setOpenId(0); void load(); });
  const nextRouteVersion = () => {
    const version = Math.max(routeVersions.get(openId) ?? 0, detailCache.get(openId)?.routeVersion ?? 0) + 1;
    routeVersions.set(openId, version);
    return version;
  };
  if (openId) return <CourierDetail key={openId} detailCache={detailCache} id={openId} request={request} mapsKey={mapsKey} tracker={tracker} nextRouteVersion={nextRouteVersion} onChanged={load} onBack={() => { setOpenId(0); void load(); }} />;
  return <div className="courier-shell">
    <header className="courier-top glass"><BrandMark size={40} /><div><strong>Fayz Market</strong><span className="t-caption">Kuryer paneli · {me.name || me.email}</span></div>
      <HintButton hint="Yangilash" hintText="Yetkazmalar roʻyxatini qayta oladi" className="icon-btn" onClick={load}><Icon name="refresh" size={20} /></HintButton>
      <HintButton hint="Bildirishnomalar" hintText="Biriktirilgan yetkazma xabarlari va qurilma ruxsati" className="icon-btn bell-btn" onClick={() => setBellOpen(true)}><Icon name="bell" size={22} />{unreadNotices !== undefined ? unreadNotices > 0 && <span className="count-badge on-icon unread" aria-hidden="true">{unreadNotices > 99 ? '99+' : unreadNotices}</span> : banner && <span className="count-badge on-icon unread" aria-hidden="true">1</span>}</HintButton></header>
    <div className="page-head courier-head"><div className="topbar-title"><h1>{tab === 'active' ? 'Faol yetkazmalar' : tab === 'history' ? 'Tarix' : 'Profil'}</h1><p>{tab === 'profile' ? 'Hisob va xavfsizlik' : 'Faqat sizga biriktirilgan yetkazmalar'}</p></div></div>
    {sharing.length > 0 && <TrackerStrip tracker={tracker} />}
    {banner && <div className="banner banner-info" role="status"><Icon name="bell" size={20} /><div>{banner}<div className="banner-actions"><button className="btn btn-sm btn-secondary" onClick={() => setBanner('')}>Yopish</button></div></div></div>}
    {bellOpen && <Modal title="Bildirishnomalar" subtitle="Kuryer · shu qurilma" onClose={() => setBellOpen(false)}><div className="form-stack">{unreadNotices !== undefined && <NoticeCenter request={request} tick={latestNotice || 0} onOpen={n => { const row = (rows || []).find(r => r.id === n.orderId); setBellOpen(false); setBanner(''); if (row) { setTab(ACTIVE.includes(row.status) || row.status === 'handed_over' ? 'active' : 'history'); setOpenId(row.id); } else { setTab('active'); void load(); } }} />}<NotificationSettings />{unreadNotices !== undefined ? null : banner ? <button type="button" className="nav-row-card" onClick={() => { setBellOpen(false); setBanner(''); setTab('active'); }}><span className="row-chip"><Icon name="courier" size={20} /></span><span className="row-text"><strong>{banner}</strong><span className="t-caption">Faol yetkazmalarni ochish</span></span><span className="unseen-dot" aria-label="Yangi" /></button> : <EmptyState icon="bell" title="Yangi xabar yoʻq" text="Sizga yetkazma biriktirilganda shu yerda va qurilma bildirishnomasida koʻrinadi." />}</div></Modal>}
    {error && <div className="banner banner-error" role="alert"><Icon name="wifiOff" size={20} /><div>{error}</div></div>}
    {/* Bottom bar (mockups delivery 02–08): Faol / Tarix / Profil — no owner menu for couriers. */}
    <nav className="adm-tabs courier-tabs glass" role="tablist" aria-label="Kuryer boʻlimlari">{([['active', 'Faol', 'courier'], ['history', 'Tarix', 'clock'], ['profile', 'Profil', 'user']] as const).map(([key, label, icon]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active current' : ''} onClick={() => setTab(key)}><span className="tab-ico"><Icon name={icon} size={22} /></span><span className="tab-label">{label}{key === 'active' && rows ? ` (${rows.filter(r => ACTIVE.includes(r.status) || r.status === 'handed_over').length})` : ''}</span></button>)}</nav>
    {tab === 'profile' ? <div className="courier-list">
      <div className="panel"><div className="courier-me"><span className="avatar-sm"><Icon name="courier" size={20} /></span><div><strong>{me.name || 'Kuryer'}</strong><span className="t-caption">{me.email}</span></div></div></div>
      {securityPanel}
      {mapsCfg.live?.dispatcher && <AvailabilityPanel request={request} />}
      {mapsCfg.engine === 'fayz' && mapsCfg.offline && <div className="panel courier-offline-maps"><h3 className="t-h2">Oflayn xarita</h3><OfflineMapsPanel /></div>}
      <PasswordPanel request={request} />
      {onLock && <button className="btn btn-secondary btn-block" onClick={onLock}><Icon name="lock" size={18} />Ilovani qulflash</button>}<button className="btn btn-quiet btn-block" onClick={onLogout}><Icon name="logout" size={18} />Hisobdan chiqish</button>
    </div> : <div className="courier-list">
      {!rows && [0, 1].map(i => <div key={i} className="m-card"><div className="skeleton" style={{ height: 72 }} /></div>)}
      {rows && !list.length && <EmptyState icon={tab === 'active' ? 'courier' : 'history'} title={tab === 'active' ? 'Hozir yetkazish yoʻq' : 'Tarix boʻsh'} text={tab === 'active' ? 'Administrator buyurtma tayinlaganda shu yerda va bildirishnomada koʻrinadi.' : 'Yakunlangan yetkazishlar shu yerda saqlanadi.'} />}
      {list.map(r => <button key={r.id} className="m-card delivery-card" onClick={() => setOpenId(r.id)}>
        <div className="m-card-row"><strong className="num">{r.orderNumber}</strong><span className={`badge ${r.status === 'assigned' ? 'badge-confirmed' : ['confirmed', 'resolved'].includes(r.status) ? 'badge-delivered' : ['declined', 'cancelled', 'disputed'].includes(r.status) ? 'badge-cancelled' : 'badge-shipped'}`}>{deliveryNames[r.status] || r.status}</span></div>
        {r.address && <span className="delivery-address"><Icon name="pin" size={16} />{r.address}</span>}
        <span className="t-caption num">{r.itemCount} ta mahsulot · {money(r.total)} · {formatDateTime(r.updatedAt)}</span>
      </button>)}
    </div>}
  </div>;
}

function CourierDetail({ detailCache, id, request, mapsKey, tracker, nextRouteVersion, onBack, onChanged }: { detailCache: Map<number, Detail>; id: number; request: Request; mapsKey?: string; tracker: Tracker; nextRouteVersion: () => number; onBack: () => void; onChanged: () => Promise<void> }) {
  const [data, setData] = useState<Detail | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false); const [reason, setReason] = useState('');
  const [route, setRoute] = useState<{ text: string; ok: boolean } | null>(null);
  // Phase 06: in-app navigation (flag `navigation`). The courier's transport profile is set by staff.
  const mapsCfg = useMapsConfig(), navOn = !!mapsCfg.navigation?.enabled;
  const [navOpen, setNavOpen] = useState(false); const [profile, setProfile] = useState<'car' | 'moto' | 'bike' | 'foot'>('moto');
  useEffect(() => { if (navOn) request<{ profile: 'car' | 'moto' | 'bike' | 'foot' }>('/courier/nav/config').then(r => setProfile(r.profile)).catch(() => undefined); }, [navOn]);
  useBackClose(navOpen, () => setNavOpen(false));
  const [cached, setCached] = useState(false);
  const load = useCallback(async () => {
    try { const d = await request<Detail>(`/courier/deliveries/${id}`); detailCache.set(id, d); setData(d); setCached(false); setError(''); }
    catch (e) { const c = detailCache.get(id); if (c && (!navigator.onLine || (e as Error).message === NETWORK_MESSAGE)) { setData(c); setCached(true); setError(''); } else setError(friendlyError(e)); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  const act = async (action: string, extra: Record<string, string> = {}) => {
    if (!data) return; setBusy(true); setError('');
    // The parent list drives location sharing, so it is refreshed after every step.
    try { await request(`/courier/deliveries/${id}/${action}`, { method: 'POST', body: JSON.stringify({ version: data.delivery.version, ...extra }) }); setDeclining(false); await Promise.all([load(), onChanged()]); if (action === 'decline') onBack(); }
    catch (e) { setError(friendlyError(e)); await load(); } finally { setBusy(false); }
  };
  const loadRoute = async () => {
    setRoute(null);
    try { const r = await request<{ distanceMeters: number; durationSeconds: number }>(`/courier/deliveries/${id}/route`); setRoute({ ok: true, text: `${(r.distanceMeters / 1000).toFixed(1)} km · ${Math.round(r.durationSeconds / 60)} daqiqa (Google Routes, tirbandlik bilan)` }); }
    catch (e) { setRoute({ ok: false, text: friendlyError(e) }); }
  };
  if (!data) return <div className="courier-shell"><button className="btn btn-quiet" onClick={onBack}><Icon name="back" size={18} />Orqaga</button>{error ? <div className="banner banner-error"><Icon name="alert" size={20} /><div>{error}</div></div> : <div className="skeleton" style={{ height: 260, borderRadius: 16 }} />}</div>;
  const { delivery: d, order: o, pickup } = data;
  const store = pickup.lat != null && pickup.lng != null ? { lat: pickup.lat, lng: pickup.lng } : null;
  const beforePickup = ['assigned', 'accepted'].includes(d.status);
  const routeStage = beforePickup || d.status === 'picked_up' || d.status === 'on_the_way';
  const target = beforePickup ? store : o.location;
  const markers: MapMarker[] = [];
  if (o.location) markers.push({ ...o.location, kind: 'destination', title: 'Mijoz' });
  if (store) markers.push({ ...store, kind: 'store', title: 'Doʻkon' });
  if (tracker.last) markers.push({ lat: tracker.last.lat, lng: tracker.last.lng, kind: 'courier', title: 'Siz' });
  const card = !o.location && ACTIVE.includes(d.status) && !beforePickup
    ? (['Xaritada manzil belgilanmagan', 'Matnli manzilni tekshiring yoki mijozga qoʻngʻiroq qiling.', 'pin'] as [string, string, IconName])
    : stepCards[d.status] || [deliveryNames[d.status] || d.status, '', 'courier' as IconName];
  const call = o.phone ? () => openExternal(`tel:${o.phone}`) : null;
  // Only explicit delivery actions advance the order. Both store stages use the same in-app route.
  const state = actions[d.status]?.[0];
  const stateBtn = (primary: boolean) => state && <button key={state[0]} className={`btn ${primary ? 'btn-primary' : 'btn-secondary'} btn-lg btn-block`} disabled={busy} onClick={() => act(state[0])}>{busy ? <span className="spinner" /> : <Icon name={state[2]} size={20} />}{state[1]}</button>;
  if (navOpen && navOn && routeStage && target) return <div className="courier-shell"><NavigationScreen request={request} orderId={id} destination={target} leg={beforePickup ? 'to_store' : 'to_customer'} nextRouteVersion={nextRouteVersion} profile={profile} mapsKey={mapsKey} onClose={() => setNavOpen(false)} /></div>;
  const navBtn = target && navOn
    ? <button key="nav" className={d.status === 'assigned' ? 'btn btn-secondary' : 'btn btn-primary btn-lg btn-block'} onClick={() => setNavOpen(true)}><Icon name="navigation" size={20} />{beforePickup ? 'Doʻkonga navigatsiya' : 'Mijozga navigatsiya'}</button>
    : !target && !beforePickup && call ? <button key="call" className="btn btn-primary btn-lg btn-block" onClick={call}><Icon name="phone" size={20} />Mijozga qoʻngʻiroq qilish</button> : null;
  const buttons = d.status === 'assigned' ? (declining ? [] : [<button key="decline" className="btn btn-secondary btn-lg btn-block" onClick={() => setDeclining(true)}>Rad etish</button>, stateBtn(true)])
    : d.status === 'arrived' ? [call && <button key="call2" className="btn btn-secondary btn-lg btn-block" onClick={call}><Icon name="phone" size={20} />Qoʻngʻiroq</button>, stateBtn(true)]
    : routeStage ? (navBtn ? [stateBtn(false), navBtn] : [stateBtn(true)]) : [];
  return <div className="courier-shell">
    <header className="courier-top glass"><HintButton hint="Orqaga" hintText="Yetkazmalar roʻyxatiga qaytish" className="icon-btn" onClick={onBack}><Icon name="back" /></HintButton><div><strong>Fayz Market</strong><span className="t-caption">Kuryer paneli</span></div></header>
    <div className="page-head courier-head"><div className="topbar-title"><h1>Kuryer · <span className="num">{o.orderNumber}</span></h1><p>Yetkazma tafsiloti · {deliveryNames[d.status] || d.status}</p></div></div>
    {SHARE.includes(d.status) && <TrackerStrip tracker={tracker} />}
    {cached && <div className="banner banner-warning" role="status"><Icon name="wifiOff" size={20} /><div>Internet yoʻq — oxirgi yuklangan maʼlumot koʻrsatilmoqda. Bosqich tugmalari aloqa tiklanganda ishlaydi.</div></div>}
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
    {markers.length > 0 && (o.location || beforePickup) ? <div className="map-card"><MapView apiKey={mapsKey} markers={markers} fit={markers.length > 1} className="tall" /></div>
      : ACTIVE.includes(d.status) && <div className="text-address-card"><span className="row-chip"><Icon name="pin" size={20} /></span><h3>Matnli manzil</h3><p>{o.address || 'Manzil kiritilmagan'}</p>{o.details && <p className="t-caption">{o.details}</p>}</div>}
    {markers.length > 0 && (o.location || beforePickup) && <div className="legend"><span><i className="dot-destination" />Mijoz</span>{store && <span><i className="dot-store" />Doʻkon</span>}{tracker.last && <span><i className="dot-courier" />Siz</span>}</div>}
    <div className="status-card"><span className="row-chip"><Icon name={card[2]} size={20} /></span><div><strong>{card[0]}</strong>{card[1] && <span className="t-caption">{card[1]}{d.status === 'on_the_way' && tracker.sentAt ? ` GPS: oxirgi yuborish ${agoText(Math.round((Date.now() - tracker.sentAt) / 1000))}.` : ''}</span>}</div></div>
    {(buttons.filter(Boolean).length > 0 || declining) && <div className="courier-actions">
      {buttons}
      {d.status === 'assigned' && declining && <div className="form-stack"><Field label="Rad etish sababi"><textarea className="input" rows={2} value={reason} onChange={e => setReason(e.target.value)} placeholder="Masalan: mashina buzildi" /></Field><div className="form-actions"><button className="btn btn-danger" disabled={busy || reason.trim().length < 3} onClick={() => act('decline', { reason: reason.trim() })}>Rad etish</button><button className="btn btn-quiet" onClick={() => setDeclining(false)}>Orqaga</button></div></div>}
    </div>}
    {beforePickup && !store && <p className="t-caption" role="status">Doʻkon xaritada belgilanmagan. {pickup.address}</p>}
    {routeStage && target && <>
      {d.status === 'assigned' && navBtn}
      {!navOn && <p className="t-caption" role="status">Fayz navigatsiyasi yoqilmagan. Xohlasangiz, tashqi xaritadan foydalaning.</p>}
      <div className="nav-row"><button className="btn btn-quiet" onClick={() => openExternal(directionsLink(target, tracker.last))}><Icon name="directions" size={18} />Tashqi xarita ilovasida ochish</button></div>
    </>}
    {target && !beforePickup && !navOn && <div className="nav-row"><button className="btn btn-quiet" onClick={loadRoute}><Icon name="map" size={18} />Masofa va vaqt</button></div>}
    {route && <p className={`t-caption route-line ${route.ok ? '' : 'bad'}`}>{route.text}</p>}
    <section className="panel courier-facts">
      {o.address && <div className="info-line"><Icon name="pin" size={18} /><div><strong>{o.address}</strong>{o.details && <span className="t-caption">{o.details}</span>}{o.location && <span className="t-caption num">{formatCoords(o.location)}</span>}</div></div>}
      <div className="info-line"><Icon name="user" size={18} /><div><strong>{o.customerName}</strong>{o.phone && ACTIVE.includes(d.status) && <span className="num">{o.phone}</span>}{o.note && <span className="t-caption">Izoh: {o.note}</span>}</div>{o.phone && <button className="btn btn-sm btn-secondary" onClick={() => openExternal(`tel:${o.phone}`)}><Icon name="phone" size={16} />Qoʻngʻiroq</button>}</div>
      {store && beforePickup && <div className="info-line"><Icon name="box" size={18} /><div><strong>Olib ketish: doʻkon</strong><span className="t-caption">{pickup.address || formatCoords(store)}</span></div></div>}
      <ul className="line-items">{o.items.map((item, i) => <li key={i}><span className="li-name">{item.name}<span className="t-caption num"> × {item.quantity}</span></span><span className="num">{money(item.price * item.quantity)}</span></li>)}</ul>
      <div className="li-total"><span>Buyurtma summasi</span><strong className="num">{money(o.total)}</strong></div>
    </section>
  </div>;
}

// ---------------------------------------------------------------- Location sharing (foreground)
type Tracker = { state: 'off' | 'starting' | 'on' | 'denied' | 'error'; last: (LatLng & { accuracy: number }) | null; sentAt: number; message: string; live?: ReturnType<typeof useLiveCourier> };
/** Multi-stop privacy: with several deliveries on the road only the current stop's customer may follow the courier
 *  (dispatcher order first, else the first one on the way). One delivery → no restriction (null). */
function currentStop(rows: { id: number; status: string }[], order: number[]): number | null {
  const road = rows.filter(r => ['picked_up', 'on_the_way', 'arrived'].includes(r.status));
  if (road.length <= 1) return null;
  const byOrder = order.find(id => road.some(r => r.id === id));
  if (byOrder) return byOrder;
  return (road.find(r => r.status === 'arrived') || road.find(r => r.status === 'on_the_way') || road[0]).id;
}
/** Shares the device position for the given active deliveries while the app is open (every ≥15 s or ≥30 m). */
function useLocationSharing(request: Request, ids: number[]): Tracker {
  const [tracker, setTracker] = useState<Tracker>({ state: 'off', last: null, sentAt: 0, message: '' });
  const lastSent = useRef<{ at: number; lat: number; lng: number } | null>(null);
  const key = ids.join(',');
  useEffect(() => {
    if (!ids.length || !navigator.geolocation) { setTracker(t => ({ ...t, state: navigator.geolocation ? 'off' : 'error', message: navigator.geolocation ? '' : 'Qurilmada GPS yoʻq' })); return; }
    setTracker(t => ({ ...t, state: 'starting' })); keepScreenOn(true);
    const watch = navigator.geolocation.watchPosition(async pos => {
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) };
      setTracker(t => ({ ...t, state: 'on', last: p, message: '' }));
      const prev = lastSent.current, now = Date.now();
      const moved = prev ? Math.hypot((p.lat - prev.lat) * 111000, (p.lng - prev.lng) * 111000 * Math.cos(p.lat * Math.PI / 180)) : Infinity;
      if (prev && now - prev.at < 15000 && moved < 30) return;
      lastSent.current = { at: now, lat: p.lat, lng: p.lng };
      try { await Promise.all(ids.map(id => request(`/courier/deliveries/${id}/location`, { method: 'POST', body: JSON.stringify(p) }))); setTracker(t => ({ ...t, sentAt: Date.now() })); }
      catch (e) { setTracker(t => ({ ...t, message: friendlyError(e) })); }
    }, err => setTracker(t => ({ ...t, state: err.code === 1 ? 'denied' : 'error', message: err.code === 1 ? 'Joylashuvga ruxsat berilmagan. Mijoz sizni xaritada koʻrmaydi.' : 'GPS signali yoʻq — joylashuv yangilanmayapti.' })), { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    return () => { navigator.geolocation.clearWatch(watch); keepScreenOn(false); setTracker(t => ({ ...t, state: 'off' })); };
  }, [key]);
  return tracker;
}
/** Courier availability for the dispatcher (no location involved; «Ishda emas» never shares a position). */
function AvailabilityPanel({ request }: { request: Request }) {
  const [v, setV] = useState<string | null>(null); const [err, setErr] = useState('');
  useEffect(() => { request<{ availability: string }>('/courier/stops').then(r => setV(r.availability)).catch(() => setV('available')); }, []);
  const set = async (s: string) => { setErr(''); try { await request('/courier/availability', { method: 'PUT', body: JSON.stringify({ status: s }) }); setV(s); } catch (e) { setErr(friendlyError(e)); } };
  return <div className="panel"><h3 className="t-h2">Ish holati</h3>
    <div className="seg-chips" role="radiogroup" aria-label="Ish holati">{([['available', 'Boʻshman'], ['busy', 'Bandman'], ['offline', 'Ishda emasman']] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={v === k} className={`chip${v === k ? ' active' : ''}`} onClick={() => void set(k)}>{l}</button>)}</div>
    <p className="t-caption">Dispetcher yangi buyurtma tayinlashda koʻradi. Joylashuv faqat faol yetkazish vaqtida yuboriladi.</p>
    {err && <p className="t-caption danger-text" role="alert">{err}</p>}</div>;
}
function TrackerStrip({ tracker }: { tracker: Tracker }) {
  const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick(n => n + 1), 5000); return () => clearInterval(t); }, []);
  const live = tracker.live, conns = live ? Object.values(live.connections) : [];
  const linked = !live || conns.some(s => s === 'open'), reconnecting = !!live && !linked && conns.some(s => s === 'connecting' || s === 'closed');
  const ok = tracker.state === 'on' && !tracker.message && linked;
  const title = live?.paused ? 'Kuzatuv toʻxtatilgan' : ok ? (live ? 'Jonli kuzatuv yoqilgan' : 'Joylashuv ulashilmoqda') : reconnecting ? 'Aloqa tiklanmoqda…' : tracker.state === 'starting' ? 'Joylashuv aniqlanmoqda…' : 'Joylashuv ulashilmayapti';
  const scope = live ? 'Faqat faol yetkazish vaqtida; topshirilgach avtomatik toʻxtaydi.' : 'Faqat faol yetkazish vaqtida, ilova ochiq turganda.';
  return <div className={`tracker-strip ${ok ? 'on' : 'warn'}`} role="status">
    <span className={`live-dot${ok ? '' : ' stale'}`} />
    <div><strong>{title}</strong>
      <span className="t-caption">{tracker.message || (tracker.sentAt ? `Oxirgi yuborish: ${agoText(Math.round((Date.now() - tracker.sentAt) / 1000))}. ${scope}` : scope)}{live && live.quality === 'poor' ? ' GPS aniqligi past.' : ''}</span></div>
    {live && (live.paused ? <button type="button" className="btn btn-sm btn-primary" onClick={live.resume}>Davom ettirish</button>
      : <button type="button" className="btn btn-sm btn-secondary" onClick={live.pause} aria-label="Joylashuv yuborishni toʻxtatish">Toʻxtatish</button>)}
  </div>;
}
