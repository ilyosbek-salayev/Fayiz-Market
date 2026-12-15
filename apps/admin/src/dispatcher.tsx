// Dispetcher (V2.0 Phase 07, flag courier_management): couriers, availability, active deliveries, latest permitted
// position and the courier's own on-device ETA, quick assignment and reassignment through the EXISTING assign API,
// and the multi-stop order (flag multi_stop_delivery). Nothing is assigned automatically; no route is computed here.
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { MapView, formatDistance, useMapsConfig, type MapMarker } from '../../../packages/ui/src/maps';
import { deliveryNames } from '../../../packages/ui/src/stages';
import { formatClock } from '../../../packages/shared/src/nav/eta';
import type { Request } from './expansion';

type Live = { connected: boolean; freshness: string; position: { lat: number; lng: number; acc: number; observedAt: number } | null; remainingM: number | null; etaAt: number | null; etaLowS: number | null; etaHighS: number | null; routeStatus: string | null; activeStop: boolean | null } | null;
type Delivery = { orderId: number; orderNumber: string; status: string; address: string; assignedAt: string; live: Live };
type Courier = { id: number; name: string; active: boolean; availability: 'available' | 'busy' | 'offline'; profile: string; deliveries: Delivery[] };
type Data = { live: boolean; couriers: Courier[]; unassigned: { id: number; orderNumber: string; address: string; status: string; createdAt: string }[] };
const AVAIL: Record<string, [string, string]> = { available: ['Boʻsh', 'badge-delivered'], busy: ['Band', 'badge-shipped'], offline: ['Ishda emas', 'badge-cancelled'] };
const FRESH: Record<string, string> = { LIVE: 'Jonli', LOW_ACCURACY: 'Aniqlik past', DELAYED: 'Kechikmoqda', STALE: 'Signal yoʻq', OFFLINE: 'Oflayn', WAITING_FOR_LOCATION: 'Signal kutilmoqda' };
const REASSIGNABLE = ['assigned', 'accepted'];
const age = (ms: number) => { const s = Math.max(0, Math.round((Date.now() - ms) / 1000)); return s < 60 ? `${s} s oldin` : `${Math.round(s / 60)} daq oldin`; };

export function DispatcherPanel({ request, onOpenOrder }: { request: Request; onOpenOrder: (id: number) => void }) {
  const maps = useMapsConfig();
  const [data, setData] = useState<Data | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const [filter, setFilter] = useState<'all' | 'available' | 'busy' | 'nosignal'>('all');
  const [pick, setPick] = useState<Record<number, number>>({});
  const load = useCallback(async () => { try { setData(await request<Data>('/admin/live/couriers')); setError(''); } catch (e) { setError(friendlyError(e)); } }, []);
  // Budget: each poll costs one DO request per active delivery → 20 s with ≤ 10 active deliveries, 60 s above.
  const active = data ? data.couriers.reduce((n, c) => n + c.deliveries.length, 0) : 0, period = active > 10 ? 60000 : 20000;
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, period); return () => clearInterval(t); }, [load, period]);
  const run = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); setMsg(''); try { await fn(); setMsg(done); await load(); } catch (e) { setMsg(friendlyError(e)); } finally { setBusy(false); } };
  const assign = (orderId: number, courierId: number) => run(() => request(`/admin/orders/${orderId}/assign`, { method: 'POST', body: JSON.stringify({ courierId }) }), 'Kuryer tayinlandi');
  const move = (c: Courier, i: number, dir: -1 | 1) => { const ids = c.deliveries.map(d => d.orderId); const j = i + dir; if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; void run(() => request(`/admin/couriers/${c.id}/stops`, { method: 'PUT', body: JSON.stringify({ orderIds: ids }) }), 'Bekatlar tartibi saqlandi'); };
  if (error) return <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>;
  if (!data) return <div className="skeleton" style={{ height: 120, borderRadius: 16 }} />;
  const working = data.couriers.filter(c => c.active);
  const noSignal = (c: Courier) => c.deliveries.some(d => d.live && ['STALE', 'OFFLINE'].includes(d.live.freshness));
  const shown = working.filter(c => filter === 'all' || (filter === 'nosignal' ? noSignal(c) : c.availability === filter));
  const markers: MapMarker[] = working.flatMap(c => c.deliveries.filter(d => d.live?.position).slice(0, 1).map(d => ({ lat: d.live!.position!.lat, lng: d.live!.position!.lng, kind: 'courier' as const, title: c.name || 'Kuryer' })));
  const options = working.filter(c => c.availability !== 'offline');
  return <section className="dispatcher" aria-label="Dispetcher">
    {!data.live && <p className="t-caption">Jonli kuzatuv oʻchiq — joylashuv va ETA koʻrsatilmaydi; tayinlash ishlaydi.</p>}
    {data.unassigned.length > 0 && <div className="panel"><h3 className="t-h2">Kuryer kutayotgan buyurtmalar ({data.unassigned.length})</h3>
      {data.unassigned.map(o => <div key={o.id} className="nav-admin-row"><span><button type="button" className="link-btn num" onClick={() => onOpenOrder(o.id)}>{o.orderNumber}</button><span className="t-caption"> · {o.address}</span></span>
        <span className="form-actions"><select className="input" aria-label={`${o.orderNumber} uchun kuryer`} value={pick[o.id] || ''} onChange={e => setPick(p => ({ ...p, [o.id]: Number(e.target.value) }))}><option value="">Kuryer…</option>{options.map(c => <option key={c.id} value={c.id}>{c.name || `Kuryer #${c.id}`} · {AVAIL[c.availability][0]} · {c.deliveries.length} ta</option>)}</select>
          <button type="button" className="btn btn-sm btn-primary" disabled={busy || !pick[o.id]} onClick={() => assign(o.id, pick[o.id])}>Tayinlash</button></span></div>)}
    </div>}
    {data.live && markers.length > 0 && <div className="map-card"><MapView markers={markers} fit className="tall" /></div>}
    <div className="seg-chips" role="tablist" aria-label="Kuryer filtri">{([['all', 'Hammasi'], ['available', 'Boʻsh'], ['busy', 'Band'], ['nosignal', 'Signal yoʻq']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={filter === k} className={`chip${filter === k ? ' active' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}</div>
    {shown.length === 0 && <p className="t-caption">Bu filtrda kuryer yoʻq.</p>}
    {shown.map(c => <div key={c.id} className="panel dispatcher-courier">
      <div className="nav-admin-row"><strong>{c.name || `Kuryer #${c.id}`}</strong><span className={`badge ${AVAIL[c.availability][1]}`}>{AVAIL[c.availability][0]}</span></div>
      {c.deliveries.length === 0 && <p className="t-caption">Faol yetkazma yoʻq.</p>}
      {c.deliveries.map((d, i) => <div key={d.orderId} className="nav-admin-row">
        <span>{c.deliveries.length > 1 && maps.live?.multiStop && <b className="num stop-no">{i + 1}.</b>}<button type="button" className="link-btn num" onClick={() => onOpenOrder(d.orderId)}>{d.orderNumber}</button>
          <span className="t-caption"> · {deliveryNames[d.status] || d.status}{d.live ? ` · ${FRESH[d.live.freshness] || d.live.freshness}${d.live.position ? ` (${age(d.live.position.observedAt)})` : ''}` : ''}
            {d.live?.remainingM != null ? ` · ${formatDistance(d.live.remainingM)}` : ''}{d.live?.etaAt ? ` · ≈ ${formatClock(d.live.etaAt)}` : ''}{d.live?.activeStop === false ? ' · navbatda' : ''}</span></span>
        <span className="form-actions">
          {c.deliveries.length > 1 && maps.live?.multiStop && <><button type="button" className="btn btn-sm btn-quiet" aria-label="Yuqoriga" disabled={busy || i === 0} onClick={() => move(c, i, -1)}>↑</button><button type="button" className="btn btn-sm btn-quiet" aria-label="Pastga" disabled={busy || i === c.deliveries.length - 1} onClick={() => move(c, i, 1)}>↓</button></>}
          {REASSIGNABLE.includes(d.status) && <><select className="input" aria-label={`${d.orderNumber} boshqa kuryerga`} value={pick[d.orderId] || ''} onChange={e => setPick(p => ({ ...p, [d.orderId]: Number(e.target.value) }))}><option value="">Boshqa kuryer…</option>{options.filter(x => x.id !== c.id).map(x => <option key={x.id} value={x.id}>{x.name || `Kuryer #${x.id}`}</option>)}</select>
            <button type="button" className="btn btn-sm btn-secondary" disabled={busy || !pick[d.orderId]} onClick={() => assign(d.orderId, pick[d.orderId])}>Oʻtkazish</button></>}
        </span></div>)}
    </div>)}
    {msg && <p className="t-caption" role="status">{msg}</p>}
    <p className="t-caption">ETA va masofa — kuryer qurilmasida hisoblangan taxmin (tirbandliksiz). Faqat faol yetkazmalar joylashuvi koʻrsatiladi; ishda boʻlmagan kuryer kuzatilmaydi.</p>
  </section>;
}
