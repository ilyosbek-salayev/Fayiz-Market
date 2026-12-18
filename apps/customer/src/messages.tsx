// «Murojaatlar» and the notification centre of the customer app (V2.0 Phase 12). Both live on the server: what is read on one
// phone is read on the other. Message text is rendered as plain text only. A message that did not go out stays on the screen
// with «Qayta urinish» and keeps its key, so trying again can never send it twice.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { formatTashkent, t } from '../../../packages/ui/src/i18n';
import { EmptyState, revealOnFocus, Sheet } from './components';
import type { Api } from './account';

const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
const when = (iso: string) => formatTashkent(new Date(iso)), visible = () => document.visibilityState === 'visible';
const ErrorLine = ({ text, retry }: { text: string; retry?: () => void }) => <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{text}{retry && <><br /><button type="button" className="btn btn-sm btn-secondary" onClick={retry}>{t('Qayta urinish')}</button></>}</div></div>;

// ---------------------------------------------------------------- Notification centre
export type ServerNotice = { id: number; kind: string; title: string; body: string; orderId: number | null; orderNumber: string | null; caseId: number | null; read: boolean; createdAt: string };
type Page = { notices: ServerNotice[]; total: number; unread: number };
/** The customer's notices; asks again every 30 s while the app is on the screen, and when the customer comes back to it. */
export function useNotices(api: Api, on: boolean, who: number) {
  const [list, setList] = useState<ServerNotice[] | null>(null), [total, setTotal] = useState(0), [unread, setUnread] = useState(0), [error, setError] = useState(''), seq = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try { const r = await api<Page>('/customer/notices?limit=20'); if (mine !== seq.current) return; setList(old => { const fresh = r.notices.at(-1)?.id ?? 0; return [...r.notices, ...(old || []).filter(n => n.id < fresh)]; }); setTotal(r.total); setUnread(r.unread); setError(''); }
    catch (e) { if (mine === seq.current) setError(friendlyError(e)); }
  }, [api]);
  useEffect(() => {
    seq.current++; setList(null); setTotal(0); setUnread(0); setError(''); if (!on) return;
    void refresh(); const tick = () => { if (visible()) void refresh(); }, timer = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick); window.addEventListener('focus', tick);
    return () => { seq.current++; clearInterval(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); };
  }, [on, who, refresh]);
  const more = async () => { const last = list?.length || 0; try { const r = await api<Page>(`/customer/notices?limit=20&page=${Math.floor(last / 20) + 1}`); setList(old => [...(old || []), ...r.notices.filter(n => !(old || []).some(o => o.id === n.id))]); setTotal(r.total); setError(''); } catch (e) { setError(friendlyError(e)); } };
  const mark = async (body: { id: number } | { upTo: number }) => {
    setList(old => old && old.map(n => ('id' in body ? n.id === body.id : n.id <= body.upTo) ? { ...n, read: true } : n));
    try { setUnread((await api<{ unread: number }>('/customer/notices/read', { method: 'POST', body: JSON.stringify(body) })).unread); } catch { void refresh(); }
  };
  return { list, total, unread, error, refresh, more, mark };
}
export type Notices = ReturnType<typeof useNotices>;
export function NoticesSheet({ notices, top, onOpen, onClose }: { notices: Notices; top?: ReactNode; onOpen: (n: ServerNotice) => void; onClose: () => void }) {
  const { list, total, unread, error } = notices, [busy, setBusy] = useState(false);
  useEffect(() => { void notices.refresh(); }, []);
  return <Sheet title={t('Bildirishnomalar')} onClose={onClose}><div className="form-stack">
    {top}
    <div className="notice-bar"><span className="t-caption" role="status">{unread ? t('{0} ta oʻqilmagan', unread > 99 ? '99+' : unread) : t('Hammasi oʻqilgan')}</span>{unread > 0 && list?.length ? <button type="button" className="link-btn" onClick={() => void notices.mark({ upTo: list[0].id })}>{t('Hammasini oʻqilgan qilish')}</button> : null}</div>
    {error && <ErrorLine text={error} retry={() => void notices.refresh()} />}
    {!list && !error && <div className="skeleton" style={{ height: 160, borderRadius: 16 }} />}
    {list && !list.length && <EmptyState icon="bell" title={t('Hali bildirishnoma yoʻq')} text={t('Buyurtma holati oʻzgarsa yoki doʻkon javob yozsa, shu yerda koʻrinadi.')} />}
    {list && list.length > 0 && <ul className="notice-feed">{list.map(n => <li key={n.id}><button type="button" className={`notice-item${n.read ? '' : ' unread'}`} onClick={() => onOpen(n)}>
      <span className="notice-ico" aria-hidden="true"><Icon name={n.caseId ? 'mail' : n.kind.startsWith('delivery') ? 'truck' : n.kind === 'payment_paid' ? 'wallet' : 'receipt'} size={20} /></span>
      <span className="notice-text"><strong>{t(n.title)}</strong><span className="t-caption num">{n.orderNumber ? `${n.orderNumber} · ` : ''}{when(n.createdAt)}</span></span>
      {!n.read && <span className="notice-dot" role="img" aria-label={t('Oʻqilmagan')} />}<Icon name="chevron" size={18} /></button></li>)}</ul>}
    {list && list.length < total && <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => { setBusy(true); void notices.more().finally(() => setBusy(false)); }}>{t('Yana koʻrish')}</button>}
  </div></Sheet>;
}

// ---------------------------------------------------------------- Cases
type Case = { id: number; kind: Kind; subject: string; status: 'open' | 'in_progress' | 'closed'; orderId: number | null; orderNumber: string | null; updatedAt: string; unread: number };
type Message = { id: number; author: 'customer' | 'staff'; body: string; createdAt: string };
type Waiting = { key: string; body: string; failed: string };
type Kind = 'question' | 'complaint' | 'return' | 'other';
const KINDS: Record<Kind, string> = { question: t('Savol'), complaint: t('Shikoyat'), return: t('Qaytarish'), other: t('Boshqa') };
const STATUS: Record<Case['status'], string> = { open: t('Yuborilgan'), in_progress: t('Koʻrib chiqilmoqda'), closed: t('Yopilgan') };
export type CaseTarget = { order?: { id: number; orderNumber: string }; caseId?: number };

export function CasesSheet({ api, target, onClose, onRead }: { api: Api; target: CaseTarget; onClose: () => void; onRead: () => void }) {
  const [open, setOpen] = useState<number | 'new' | null>(target.caseId ?? (target.order ? 'new' : null));
  const [cases, setCases] = useState<Case[] | null>(null), [total, setTotal] = useState(0), [error, setError] = useState('');
  const load = async (page = 1) => { try { const r = await api<{ cases: Case[]; total: number }>(`/customer/cases?limit=20&page=${page}`); setCases(old => (page === 1 ? r.cases : [...(old || []), ...r.cases.filter(c => !(old || []).some(o => o.id === c.id))])); setTotal(r.total); setError(''); } catch (e) { setError(friendlyError(e)); } };
  useEffect(() => { if (open === null) void load(); }, [open]);
  if (open === 'new') return <NewCase api={api} order={target.order} onClose={target.order ? onClose : () => setOpen(null)} onSent={setOpen} />;
  if (open) return <Thread api={api} id={open} onClose={target.caseId || target.order ? onClose : () => setOpen(null)} onRead={onRead} />;
  return <Sheet title={t('Murojaatlar')} onClose={onClose} footer={<button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => setOpen('new')}><Icon name="plus" size={20} />{t('Doʻkonga yozish')}</button>}><div className="form-stack">
    {error && <ErrorLine text={error} retry={() => void load()} />}{!cases && !error && <div className="skeleton" style={{ height: 120, borderRadius: 16 }} />}
    {cases && !cases.length && <EmptyState icon="mail" title={t('Hali murojaat yoʻq')} text={t('Savolingizni yozing — javob shu yerda koʻrinadi.')} />}
    {cases && cases.length > 0 && <ul className="notice-feed">{cases.map(c => <li key={c.id}><button type="button" className={`notice-item${c.unread ? ' unread' : ''}`} onClick={() => setOpen(c.id)}>
      <span className="notice-text"><strong className="one-line">{c.subject || KINDS[c.kind]}</strong><span className="t-caption num">{STATUS[c.status]}{c.orderNumber ? ` · ${c.orderNumber}` : ''} · {when(c.updatedAt)}</span></span>
      {c.unread > 0 && <span className="badge badge-new num" aria-label={t('{0} ta yangi javob', c.unread)}>{c.unread}</span>}<Icon name="chevron" size={18} /></button></li>)}</ul>}
    {cases && cases.length < total && <button type="button" className="btn btn-secondary btn-block" onClick={() => void load(Math.floor(cases.length / 20) + 1)}>{t('Yana koʻrish')}</button>}
  </div></Sheet>;
}

function NewCase({ api, order, onClose, onSent }: { api: Api; order?: CaseTarget['order']; onClose: () => void; onSent: (id: number) => void }) {
  const [kind, setKind] = useState<Kind>('question'), [body, setBody] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), key = useRef(newKey());
  const send = async () => { setBusy(true); setError(''); try { onSent((await api<{ case: Case }>('/customer/cases', { method: 'POST', body: JSON.stringify({ kind, body: body.trim(), sendKey: key.current, ...(order ? { orderId: order.id } : {}) }) })).case.id); } catch (e) { setError(friendlyError(e)); setBusy(false); } };
  return <Sheet title={t('Doʻkonga yozish')} onClose={onClose} footer={<button type="button" className="btn btn-primary btn-lg btn-block" disabled={busy || !body.trim()} onClick={() => void send()}>{busy ? <><span className="spinner" />{t('Yuborilmoqda...')}</> : error ? t('Qayta urinish') : t('Yuborish')}</button>}><div className="form-stack">
    {order && <p className="t-body">{t('Buyurtma {0}', order.orderNumber)}</p>}
    <div className="chips-wrap" role="radiogroup" aria-label={t('Murojaat turi')}>{(Object.keys(KINDS) as Kind[]).map(k => <button key={k} type="button" role="radio" aria-checked={kind === k} className={`chip${kind === k ? ' active' : ''}`} onClick={() => setKind(k)}>{KINDS[k]}</button>)}</div>
    <label className="field"><span className="field-label">{t('Xabaringiz')}</span><textarea className="input" rows={4} maxLength={1000} value={body} onChange={e => setBody(e.target.value)} onFocus={revealOnFocus} /><span className="field-hint">{t('Karta, pasport yoki parol yozmang.')}</span></label>
    {error && <ErrorLine text={t('Yuborilmadi: {0}', error)} />}
  </div></Sheet>;
}

function Thread({ api, id, onClose, onRead }: { api: Api; id: number; onClose: () => void; onRead: () => void }) {
  const [info, setInfo] = useState<Case | null>(null), [list, setList] = useState<Message[]>([]), [older, setOlder] = useState(false), [waiting, setWaiting] = useState<Waiting[]>([]), [text, setText] = useState(''), [error, setError] = useState('');
  const last = useRef(0), end = useRef<HTMLDivElement>(null), path = `/customer/cases/${id}`;
  const add = (rows: Message[]) => setList(old => [...old, ...rows.filter(m => !old.some(o => o.id === m.id))].sort((a, b) => a.id - b.id));
  const load = async () => {
    try {
      const first = !last.current, r = await api<{ case: Case; messages: Message[]; more: boolean }>(`${path}${first ? '' : `?after=${last.current}`}`); setInfo(r.case); setError(''); if (first) setOlder(r.more); if (!r.messages.length) return;
      add(r.messages); last.current = Math.max(last.current, r.messages.at(-1)!.id); requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'end' }));
      if (r.case.unread && visible()) { await api(`${path}/read`, { method: 'POST', body: JSON.stringify({ upTo: last.current }) }); onRead(); }
    } catch (e) { setError(friendlyError(e)); }
  };
  useEffect(() => { void load(); const tick = () => { if (visible()) void load(); }, timer = setInterval(tick, 8000); document.addEventListener('visibilitychange', tick); return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); }; }, [id]);
  const before = async () => { try { const r = await api<{ messages: Message[]; more: boolean }>(`${path}?before=${list[0].id}`); add(r.messages); setOlder(r.more); } catch (e) { setError(friendlyError(e)); } };
  const send = async (w: Waiting) => {
    setWaiting(old => [...old.filter(x => x.key !== w.key), { ...w, failed: '' }]);
    try { await api(`${path}/messages`, { method: 'POST', body: JSON.stringify({ body: w.body, sendKey: w.key }) }); await load(); setWaiting(old => old.filter(x => x.key !== w.key)); }
    catch (e) { setWaiting(old => old.map(x => (x.key === w.key ? { ...x, failed: friendlyError(e) } : x))); }
  };
  const submit = () => { const body = text.trim(); if (!body) return; setText(''); void send({ key: newKey(), body, failed: '' }); requestAnimationFrame(() => end.current?.scrollIntoView({ block: 'end' })); };
  return <Sheet title={info ? KINDS[info.kind] : t('Murojaat')} onClose={onClose} footer={info?.status === 'closed' ? <p className="t-caption">{t('Murojaat yopilgan. Yangi savol boʻlsa, yangi murojaat yozing.')}</p>
    : <form className="msg-form" onSubmit={e => { e.preventDefault(); submit(); }}><label><span className="visually-hidden">{t('Xabar')}</span><textarea className="input" rows={1} maxLength={1000} value={text} placeholder={t('Xabar yozing')} onChange={e => setText(e.target.value)} /></label><button className="btn btn-primary msg-send" disabled={!text.trim() || !info} aria-label={t('Yuborish')}><Icon name="send" size={20} /></button></form>}>
    <div className="form-stack">{info && <p className="t-caption num">{STATUS[info.status]}{info.orderNumber ? ` · ${t('Buyurtma {0}', info.orderNumber)}` : ''}</p>}
      {error && <ErrorLine text={error} retry={() => void load()} />}{!info && !error && <div className="skeleton" style={{ height: 120, borderRadius: 16 }} />}
      {older && <button type="button" className="btn btn-sm btn-secondary" onClick={() => void before()}>{t('Oldingi xabarlar')}</button>}
      <ul className="msg-list" aria-live="polite">{list.map(m => <li key={m.id} className={`msg ${m.author === 'customer' ? 'mine' : ''}`}><span className="visually-hidden">{m.author === 'customer' ? t('Siz') : t('Doʻkon')}: </span><p>{m.body}</p><span className="t-caption num">{m.author === 'customer' ? '' : `${t('Doʻkon')} · `}{when(m.createdAt)}</span></li>)}
        {waiting.map(w => <li key={w.key} className={`msg mine${w.failed ? ' failed' : ' sending'}`}><p>{w.body}</p>{w.failed ? <span className="t-caption" role="alert">{t('Yuborilmadi: {0}', w.failed)} <button type="button" className="link-btn" onClick={() => void send(w)}>{t('Qayta urinish')}</button></span> : <span className="t-caption">{t('Yuborilmoqda...')}</span>}</li>)}</ul>
      <div ref={end} /></div>
  </Sheet>;
}
