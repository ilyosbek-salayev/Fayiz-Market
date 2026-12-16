// Notification centre of the admin and courier apps (V2.0 Phase 12, flag `notification_center`): the server's list in pages,
// with a read state that belongs to the person, not to the device. With the flag off NotificationHistory (admin-ops) stays.
import { useEffect, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { EmptyState } from './components';
import type { Request } from './expansion';
import { KIND_GROUP } from './admin-ops';

type Item = { id: number; kind: string; title: string; body: string; orderId: number | null; caseId: number | null; createdAt: string; read: boolean };
type Page = { notifications: Item[]; total: number; unread: number };
const LIMIT = 20;

export function NoticeCenter({ request, tick, onOpen }: { request: Request; /** changes when the server has something new */ tick: number; onOpen: (n: { orderId: number | null; caseId: number | null }) => void }) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all'), [data, setData] = useState<Page | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const url = (page: number) => `/admin/notifications/feed?limit=${LIMIT}&page=${page}${filter === 'unread' ? '&filter=unread' : ''}`;
  const load = () => request<Page>(url(1)).then(r => { setData(r); setError(''); }).catch(e => setError(friendlyError(e)));
  useEffect(() => { void load(); }, [filter, tick]);
  // Unread rows leave their list when they are opened, so the next page is counted from what is still shown.
  const more = async () => { if (!data) return; setBusy(true); try { const r = await request<Page>(url(Math.floor(data.notifications.length / LIMIT) + 1)); setData({ ...r, notifications: [...data.notifications, ...r.notifications.filter(n => !data.notifications.some(o => o.id === n.id))] }); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  const mark = async (body: { id: number } | { upTo: number }) => {
    try { const { unread } = await request<{ unread: number }>('/admin/notifications/read', { method: 'POST', body: JSON.stringify(body) }); setData(d => d && { ...d, unread, notifications: d.notifications.map(n => (('id' in body ? n.id === body.id : n.id <= body.upTo) ? { ...n, read: true } : n)) }); } catch (e) { setError(friendlyError(e)); }
  };
  const list = data?.notifications;
  return <section className="notice-center" aria-label="Bildirishnomalar">
    <div className="section-row"><h3 className="t-h2">Xabarlar <span className="t-caption num" role="status">{data ? (data.unread ? `${data.unread > 99 ? '99+' : data.unread} ta oʻqilmagan` : 'Hammasi oʻqilgan') : ''}</span></h3>{!!data?.unread && !!list?.length && <button type="button" className="link-btn" onClick={() => void mark({ upTo: list[0].id })}>Hammasi oʻqildi</button>}</div>
    <div className="chips-row" role="group" aria-label="Filtr">{([['all', 'Hammasi'], ['unread', 'Oʻqilmagan']] as const).map(([k, label]) => <button key={k} type="button" className={`chip${filter === k ? ' active' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>)}</div>
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}<div className="banner-actions"><button type="button" className="btn btn-sm btn-secondary" onClick={() => void load()}><Icon name="refresh" size={16} />Qayta urinish</button></div></div></div>}
    {!data && !error && <p className="t-caption" role="status"><span className="spinner" /> Yuklanmoqda…</p>}
    {list && (list.length ? <ul className="row-list notice-list">{list.map(n => <li key={n.id}><button type="button" className={`nav-row-card${n.read ? '' : ' unread'}`} onClick={() => { if (!n.read) void mark({ id: n.id }); if (n.orderId || n.caseId) onOpen(n); }}>
        <span className="row-chip" aria-hidden="true"><Icon name={n.caseId ? 'mail' : KIND_GROUP[n.kind] === 'courier' ? 'courier' : 'receipt'} size={20} /></span>
        <span className="row-text"><strong>{n.title}</strong><span className="t-caption">{n.body}</span><span className="t-caption num">{formatDateTime(n.createdAt)}</span></span>
        {!n.read && <span className="unseen-dot" role="img" aria-label="Oʻqilmagan" />}</button></li>)}</ul>
      : <EmptyState icon="bell" title={filter === 'unread' ? 'Oʻqilmagan xabar yoʻq' : 'Hali xabar yoʻq'} text="Sizga tegishli yangi xabar shu yerda koʻrinadi." />)}
    {list && data.total > list.length && <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => void more()}>Yana koʻrsatish</button>}
  </section>;
}
