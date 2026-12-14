// Admin → Sozlamalar → Navigatsiya (V2.0 Phase 06): readiness, graph versions, flags, courier transport profiles,
// road closures and courier road reports (approve / reject). Every write is checked again on the server (staff only,
// road_closures flag, audit log). Closure points are placed on the map; nothing is approved automatically.
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { MapView, formatCoords, type LatLng, type MapMarker } from '../../../packages/ui/src/maps';
import { PROFILE_LABEL } from '../../../packages/ui/src/navigation';
import { Field } from './components';
import type { Request } from './expansion';

type Profile = 'car' | 'moto' | 'bike' | 'foot';
type Status = { flags: Record<string, boolean>; regions: { id: string; version: string; ready: boolean; graph: { version: string; bytes: number; sha256: string; format: string; counts?: Record<string, number> } | null }[];
  overlay: { version: number; updatedAt: string; active: number; total: number }; reports: { pending: number }; activeRoutes: number };
type Closure = { id: string; kind: string; points: [number, number][]; radiusM: number; profiles: Profile[]; note: string; from: string | null; until: string | null; createdAt: string; source: string };
type Report = { id: string; courierName: string; lat: number; lng: number; kind: string; note: string; status: string; createdAt: string };
const KIND: Record<string, string> = { closed: 'Yoʻl yopiq', construction: 'Taʼmirlash', flood: 'Suv bosgan', accident: 'Avariya', event: 'Tadbir', wrong_oneway: 'Bir tomonlama yoʻnalish xato', no_entry: 'Kirish taqiqlangan', other: 'Boshqa' };
const FLAG_LABEL: [string, string][] = [['map_engine', 'Mustaqil xarita'], ['navigation', 'Navigatsiya'], ['navigation_offline', 'Oflayn marshrut'], ['navigation_matching', 'GPS → yoʻl moslash'], ['navigation_eta', 'Dinamik ETA'], ['road_closures', 'Yopiq yoʻllar'], ['route_sync', 'Mijozga marshrut/ETA']];

export function NavigationAdminPanel({ request, mapsKey }: { request: Request; mapsKey?: string }) {
  const [status, setStatus] = useState<Status | null>(null); const [error, setError] = useState('');
  const [couriers, setCouriers] = useState<{ id: number; name: string; active: boolean; profile: Profile }[]>([]);
  const [closures, setClosures] = useState<Closure[]>([]); const [reports, setReports] = useState<Report[]>([]);
  const [draft, setDraft] = useState<{ point: LatLng | null; kind: string; until: string; note: string; radiusM: number } | null>(null);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const load = useCallback(async () => {
    try {
      const [s, c, o, r] = await Promise.all([request<Status>('/admin/nav/status'), request<{ couriers: typeof couriers }>('/admin/nav/couriers'), request<{ closures: Closure[] }>('/admin/nav/closures'), request<{ reports: Report[] }>('/admin/nav/reports')]);
      setStatus(s); setCouriers(c.couriers); setClosures(o.closures); setReports(r.reports); setError('');
    } catch (e) { setError(friendlyError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); setMsg(''); try { await fn(); setMsg(done); await load(); } catch (e) { setMsg(friendlyError(e)); } finally { setBusy(false); } };
  if (error) return <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>;
  if (!status) return <div className="skeleton" style={{ height: 120 }} />;
  const closuresOn = status.flags.road_closures;
  const now = Date.now();
  const markers: MapMarker[] = [...closures.flatMap(c => c.points.map(([lat, lng]) => ({ lat, lng, kind: 'destination' as const, title: KIND[c.kind] || c.kind }))), ...reports.filter(r => r.status === 'pending').map(r => ({ lat: r.lat, lng: r.lng, kind: 'courier' as const, title: `${KIND[r.kind] || r.kind} · ${r.courierName}` })), ...(draft?.point ? [{ ...draft.point, kind: 'store' as const, title: 'Yangi yopiq nuqta' }] : [])];
  return <div className="nav-admin-grid">
    <p className="t-caption">Marshrut kuryer qurilmasida hisoblanadi (yoʻl grafi xarita fayllari bilan birga). Tashqi pullik marshrut xizmati ishlatilmaydi.</p>
    <div className="facts">
      {status.regions.map(r => <div key={r.id}><Icon name="map" size={18} /><span>{r.id}: xarita {r.version} · {r.graph ? `yoʻl grafi ${r.graph.version} (${(r.graph.bytes / 1e6).toFixed(1)} MB, ${r.graph.counts?.segments ?? '—'} boʻlak)` : 'yoʻl grafi eʼlon qilinmagan — navigatsiya ishlamaydi'}</span></div>)}
      <div><Icon name="alert" size={18} /><span>Yopiq yoʻllar: {status.overlay.active} faol (versiya {status.overlay.version}) · Kutilayotgan xabarlar: {status.reports.pending}</span></div>
      <div><Icon name="courier" size={18} /><span>Sinxronlangan faol marshrutlar: {status.activeRoutes}</span></div>
    </div>
    <div className="panel"><h3 className="t-h2">Funksiyalar holati</h3>
      {FLAG_LABEL.map(([k, label]) => <div key={k} className="nav-admin-row"><span>{label}</span><span className={`nav-flag${status.flags[k] ? ' on' : ''}`}><i />{status.flags[k] ? 'Yoqilgan' : 'Oʻchiq'}</span></div>)}
      <p className="t-caption">Yoqish/oʻchirish: Sozlamalar → Funksiyalar (faqat ega). Tekshirilmagan funksiyalar productionda yoqilmaydi.</p></div>
    <div className="panel"><h3 className="t-h2">Kuryer transporti</h3>
      <p className="t-caption">Marshrut shu transport uchun ruxsat etilgan yoʻllardan hisoblanadi.</p>
      {couriers.length ? couriers.map(c => <div key={c.id} className="nav-admin-row"><span>{c.name || `Kuryer #${c.id}`}{!c.active && <span className="t-caption"> · nofaol</span>}</span>
        <select className="input" style={{ maxWidth: 220 }} aria-label={`${c.name} transporti`} value={c.profile} disabled={busy} onChange={e => void run(() => request(`/admin/nav/couriers/${c.id}/transport`, { method: 'PUT', body: JSON.stringify({ profile: e.target.value }) }), 'Transport saqlandi')}>
          {(['moto', 'car', 'bike', 'foot'] as Profile[]).map(p => <option key={p} value={p}>{PROFILE_LABEL[p]}</option>)}</select></div>) : <p className="t-caption">Kuryerlar yoʻq</p>}
    </div>
    <div className="panel"><h3 className="t-h2">Yopiq yoʻllar va kuryer xabarlari</h3>
      {!closuresOn && <p className="t-caption">«Yopiq yoʻllar» funksiyasi oʻchiq — roʻyxat faqat koʻrish uchun.</p>}
      <div className="map-card"><MapView apiKey={mapsKey} markers={markers} fit={markers.length > 0} picker={!!draft} onPick={p => setDraft(d => d ? { ...d, point: p } : d)} className="tall" /></div>
      {closuresOn && !draft && <button type="button" className="btn btn-secondary" onClick={() => setDraft({ point: null, kind: 'closed', until: '', note: '', radiusM: 15 })}><Icon name="plus" size={18} />Yopiq yoʻl qoʻshish</button>}
      {draft && <div className="form-stack">
        <p className="t-caption">Xaritada toʻsilgan yoʻlning oʻrtasiga nuqta qoʻying (chorrahadan uzoqroq — aks holda kesishgan koʻchalar ham yopiladi).</p>
        <p className="t-caption num">{draft.point ? formatCoords(draft.point) : 'Nuqta tanlanmagan'}</p>
        <Field label="Sabab"><select className="input" value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value })}>{['closed', 'construction', 'flood', 'accident', 'event', 'other'].map(k => <option key={k} value={k}>{KIND[k]}</option>)}</select></Field>
        <Field label="Tugash vaqti (ixtiyoriy)"><input className="input" type="datetime-local" value={draft.until} onChange={e => setDraft({ ...draft, until: e.target.value })} /></Field>
        <Field label="Izoh"><input className="input" maxLength={200} value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} /></Field>
        <div className="form-actions"><button type="button" className="btn btn-primary" disabled={busy || !draft.point} onClick={() => void run(() => request('/admin/nav/closures', { method: 'POST', body: JSON.stringify({ kind: draft.kind, points: [[draft.point!.lat, draft.point!.lng]], radiusM: draft.radiusM, note: draft.note, until: draft.until ? new Date(draft.until).toISOString() : null }) }).then(() => setDraft(null)), 'Yopiq yoʻl qoʻshildi')}>Saqlash</button><button type="button" className="btn btn-quiet" onClick={() => setDraft(null)}>Bekor qilish</button></div>
      </div>}
      {closures.map(c => { const active = (!c.from || Date.parse(c.from) <= now) && (!c.until || Date.parse(c.until) > now); return <div key={c.id} className="nav-admin-row"><span><strong>{KIND[c.kind] || c.kind}</strong><span className="t-caption"> · {active ? 'faol' : 'muddati tugagan'} · {c.until ? `${formatDateTime(c.until)} gacha` : 'muddatsiz'}{c.source === 'report' ? ' · kuryer xabaridan' : ''}{c.note ? ` · ${c.note}` : ''}</span></span>
        <button type="button" className="btn btn-sm btn-quiet danger-text" disabled={busy} onClick={() => void run(() => request(`/admin/nav/closures/${c.id}`, { method: 'DELETE' }), 'Yopiq yoʻl oʻchirildi')}>Oʻchirish</button></div>; })}
      <h4>Kuryer xabarlari</h4>
      {reports.length ? reports.slice(0, 30).map(r => <div key={r.id} className="nav-admin-row"><span><strong>{KIND[r.kind] || r.kind}</strong><span className="t-caption"> · {r.courierName} · {formatDateTime(r.createdAt)}{r.note ? ` · ${r.note}` : ''} · {r.status === 'pending' ? 'kutilmoqda' : r.status === 'approved' ? 'tasdiqlangan' : 'rad etilgan'}</span></span>
        {r.status === 'pending' && closuresOn && <span className="form-actions"><button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => void run(() => request(`/admin/nav/reports/${r.id}/approve`, { method: 'POST', body: JSON.stringify({}) }), 'Tasdiqlandi — marshrutlarda hisobga olinadi')}>Tasdiqlash</button><button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={() => void run(() => request(`/admin/nav/reports/${r.id}/reject`, { method: 'POST', body: JSON.stringify({}) }), 'Rad etildi')}>Rad etish</button></span>}</div>) : <p className="t-caption">Xabarlar yoʻq</p>}
    </div>
    {msg && <p className="t-caption" role="status">{msg}</p>}
  </div>;
}
