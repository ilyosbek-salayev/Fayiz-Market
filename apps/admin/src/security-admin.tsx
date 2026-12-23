// «Xavfsizlik» and «Toʻlovlar» in Sozlamalar (V2.0 Phase 13), the second step of sign-in and the password window before sensitive
// actions. The server decides everything; this screen says in plain words what the state is and what to do next.
import { useEffect, useRef, useState } from 'react';
import { money } from '@fayz/shared';
import { Icon, type IconName } from '../../../packages/ui/src/Icon';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { ErrorBox, Loading, post } from './commerce-admin';
import { ConfirmDialog, EmptyState, Field, Modal, Panel } from './components';
import type { Request } from './expansion';
import { canSaveFiles, saveBytes } from './inventory-admin';
import { qrPath } from './qr';

export const codeOf = (e: unknown) => (e as { code?: string } | null)?.code;

// ---------------------------------------------------------------- Second step of sign-in
export function SecondStep({ send, onCancel }: { send: (code: string) => Promise<void>; onCancel: () => void }) {
  const [code, setCode] = useState(''), [recovery, setRecovery] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { await send(code.trim()); } catch (x) { setError(friendlyError(x)); setCode(''); setBusy(false); } };
  return <form className="login-card" onSubmit={e => void submit(e)}>
    <div className="login-brand"><span className="metric-icon"><Icon name="shield" size={24} /></span><div><h1>Ikkinchi bosqich</h1><p>{recovery ? 'Saqlab qoʻygan tiklash kodlaringizdan birini kiriting. Har biri bir marta ishlaydi.' : 'Autentifikator ilovasidagi 6 xonali kodni kiriting.'}</p></div></div>
    <ErrorBox text={error} />
    <Field label={recovery ? 'Tiklash kodi' : 'Kod'}><input key={String(recovery)} className="input num" autoFocus value={code} onChange={e => setCode(recovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode={recovery ? 'text' : 'numeric'} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder={recovery ? 'XXXXX-XXXXX' : '123456'} maxLength={recovery ? 14 : 6} /></Field>
    <button className="btn btn-primary btn-lg btn-block" disabled={busy || code.trim().length < (recovery ? 10 : 6)}>{busy ? <><span className="spinner" />Tekshirilmoqda...</> : 'Kirish'}</button>
    <button type="button" className="btn btn-quiet btn-block" onClick={() => { setRecovery(v => !v); setCode(''); setError(''); }}>{recovery ? 'Ilovadagi kod bilan kirish' : 'Telefon yoʻqolgan: tiklash kodi bilan kirish'}</button>
    <button type="button" className="btn btn-quiet btn-block" onClick={onCancel}>Orqaga</button>
  </form>;
}
/** Only while the owner switched `owner_recovery` on. */
export function RecoverOwner({ request, onBack }: { request: Request; onBack: (message: string) => void }) {
  const [f, setF] = useState({ email: '', code: '', password: '' }), [confirm, setConfirm] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => { e.preventDefault(); if (f.password !== confirm) { setError('Yangi parollar mos kelmadi'); return; } setBusy(true); setError(''); try { const r = await request<{ recoveryCodesLeft: number }>('/admin/recover', post({ ...f, email: f.email.trim().toLowerCase() })); onBack(`Yangi parol saqlandi. ${r.recoveryCodesLeft} ta tiklash kodi qoldi. Endi kiring.`); } catch (x) { setError(friendlyError(x)); setBusy(false); } };
  return <form className="login-card" onSubmit={e => void submit(e)}><div className="login-brand"><span className="metric-icon"><Icon name="key" size={24} /></span><div><h1>Parolni tiklash</h1><p>Faqat doʻkon egasi uchun, saqlangan tiklash kodi bilan.</p></div></div><ErrorBox text={error} />
    <Field label="Email"><input className="input" type="email" required value={f.email} onChange={e => setF({ ...f, email: e.target.value })} autoComplete="username" /></Field><Field label="Tiklash kodi"><input className="input num" required value={f.code} onChange={e => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="XXXXX-XXXXX" maxLength={14} spellCheck={false} /></Field><Field label="Yangi parol" hint="Kamida 10 ta belgi"><input className="input" type="password" required minLength={10} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
    <Field label="Yangi parolni takrorlang"><input className="input" type="password" required value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" /></Field>
    <button className="btn btn-primary btn-lg btn-block" disabled={busy || f.password.length < 10 || f.password !== confirm}>Parolni yangilash</button><button type="button" className="btn btn-quiet btn-block" onClick={() => onBack('')}>Orqaga</button></form>;
}
/** The server asked to prove who is there; after that the interrupted action goes on by itself. */
export function ReauthDialog({ request, onDone }: { request: Request; onDone: (ok: boolean) => void }) {
  const [password, setPassword] = useState(''), [code, setCode] = useState(''), [needCode, setNeedCode] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { await request('/admin/security/verify', post({ password, ...(code ? { code } : {}) })); onDone(true); } catch (x) { if (codeOf(x) === 'CODE_REQUIRED') setNeedCode(true); else setError(friendlyError(x)); setCode(''); setBusy(false); } };
  return <Modal as="form" size="sm" title="Bu sizmisiz?" subtitle="Muhim amaldan oldin parolingizni tasdiqlang. 10 daqiqa qayta soʻralmaydi." onClose={() => onDone(false)} onSubmit={e => void submit(e)} footer={<><button type="button" className="btn btn-quiet" onClick={() => onDone(false)}>Bekor qilish</button><button className="btn btn-primary" disabled={busy || !password || (needCode && code.length < 6)}>Tasdiqlash</button></>}>
    <div className="form-stack"><ErrorBox text={error} /><Field label="Parol"><input className="input" type="password" autoFocus autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
      {needCode && <Field label="6 xonali kod" hint="Autentifikator ilovasidan (yoki tiklash kodi)"><input className="input num" autoFocus autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.trim())} maxLength={14} /></Field>}</div></Modal>;
}

// ---------------------------------------------------------------- «Xavfsizlik»
type Security = { twoStep: { enabled: boolean; since: string | null; recoveryCodesLeft: number; available: boolean }; owners: number; recoveryByCode: boolean; sessions: { id: string; current: boolean; device: string; createdAt: string | null; expiresAt: string }[] };
type Tone = 'ok' | 'todo' | 'check' | 'off';
const TONE: Record<Tone, [string, IconName]> = { ok: ['badge-ok', 'check'], todo: ['badge-preparing', 'settings'], check: ['badge-cancelled', 'alert'], off: ['', 'close'] };
const StateRow = ({ icon, title, hint, tone, label, action }: { icon: IconName; title: string; hint: string; tone: Tone; label: string; action?: React.ReactNode }) => <li className="state-row"><span className="metric-icon"><Icon name={icon} size={20} /></span><div className="state-text"><strong>{title}</strong><span className="t-caption">{hint}</span></div><span className={`badge ${TONE[tone][0]}`}>{label}</span>{action && <div className="state-action">{action}</div>}</li>;

export function SecurityPanel({ request, role, onPassword }: { request: Request; role: string; onPassword: () => void }) {
  const [d, setD] = useState<Security | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null), [codes, setCodes] = useState<string[] | null>(null), [ask, setAsk] = useState<{ title: string; text: string; label: string; run: () => Promise<unknown> } | null>(null);
  const load = () => request<Security>('/admin/security').then(r => { setD(r); setError(''); }).catch(e => setError(friendlyError(e)));
  useEffect(() => { void load(); }, []);
  const run = async (task: () => Promise<unknown>) => { setBusy(true); setError(''); try { await task(); await load(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  const s = d?.twoStep, others = d?.sessions.filter(x => !x.current).length || 0;
  return <Panel title="Xavfsizlik" subtitle="Hisobingizga faqat siz kira olishingiz uchun" className="security-panel"><ErrorBox text={error} />{!d && !error && <Loading />}
    {d && s && <><ul className="state-list">
      <StateRow icon="shield" title="Ikki bosqichli kirish" tone={s.enabled ? 'ok' : 'todo'} label={s.enabled ? 'Yoqilgan' : 'Oʻchiq'} hint={s.enabled ? 'Kirishda paroldan keyin telefoningizdagi kod ham soʻraladi' : 'Parolingizni bilib olgan odam ham kira olmaydi. Yoqish 2 daqiqa oladi'} action={s.enabled ? <button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={() => setAsk({ title: 'Ikki bosqichli kirishni oʻchirish', text: 'Keyin hisobingizga faqat parol bilan kirish mumkin boʻladi. Saqlangan tiklash kodlari ishlamaydi.', label: 'Oʻchirish', run: () => request('/admin/security/mfa/off', post({})) })}>Oʻchirish</button> : <button type="button" className="btn btn-sm btn-primary" disabled={busy || !s.available} onClick={() => void run(async () => setSetup(await request('/admin/security/mfa/start', post({}))))}>Yoqish</button>} />
      {s.enabled && <StateRow icon="key" title="Tiklash kodlari" tone={s.recoveryCodesLeft > 3 ? 'ok' : 'check'} label={`${s.recoveryCodesLeft} ta qoldi`} hint="Telefon yoʻqolsa, shu kodlardan biri bilan kirasiz. Ularni qogʻozda saqlang" action={<button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={() => setAsk({ title: 'Yangi tiklash kodlari', text: 'Eski kodlarning hammasi ishlamay qoladi. Yangilarini yozib oling.', label: 'Yangi kodlar', run: async () => setCodes((await request<{ recoveryCodes: string[] }>('/admin/security/mfa/codes', post({}))).recoveryCodes) })}>Yangilash</button>} />}
      {role === 'owner' && <StateRow icon="users" title="Zaxira egasi" tone={d.owners > 1 ? 'ok' : 'check'} label={d.owners > 1 ? `${d.owners} ta ega` : 'Tekshirish kerak'} hint={d.recoveryByCode && s.enabled ? 'Parolni tiklash kodlari bilan qayta qoʻyish mumkin. Kodlarni xavfsiz joyda saqlang.' : d.owners > 1 ? 'Biringiz parolni unutsangiz, ikkinchingiz tiklab beradi' : 'Ega bitta. Ikki bosqichli kirishni yoqing va tiklash kodlarini xavfsiz joyda saqlang.'} />}
      <StateRow icon="lock" title="Parol" tone="ok" label="Oʻrnatilgan" hint="Kamida 10 ta belgi, boshqa saytlarda ishlatilmagan boʻlsin" action={<button type="button" className="btn btn-sm btn-quiet" onClick={onPassword}>Oʻzgartirish</button>} />
    </ul>
    <div className="section-row"><h4>Qayerdan kirilgan</h4>{others > 0 && <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => setAsk({ title: 'Boshqa qurilmalardan chiqish', text: `${others} ta qurilmada hisobingiz yopiladi. Shu qurilma ochiq qoladi.`, label: 'Hammasidan chiqish', run: () => request('/admin/security/sessions/close-others', post({})) })}>Boshqalaridan chiqish</button>}</div>
    <ul className="line-items">{d.sessions.map(x => <li key={x.id}><span className="li-name">{x.device || 'Nomaʼlum qurilma'}{x.current && <> <span className="badge badge-ok">Shu qurilma</span></>}<br /><span className="t-caption num">{x.createdAt ? `${formatDateTime(x.createdAt)} da kirilgan` : 'Kirish vaqti yozilmagan'} · {formatDateTime(x.expiresAt)} gacha</span></span>{!x.current && <button type="button" className="btn btn-sm btn-quiet" disabled={busy} onClick={() => void run(() => request(`/admin/security/sessions/${x.id}`, { method: 'DELETE' }))}>Yopish</button>}</li>)}</ul></>}
    {setup && <SetupTwoStep request={request} setup={setup} onClose={() => setSetup(null)} onCodes={c => { setSetup(null); setCodes(c); void load(); }} />}
    {codes && <RecoveryCodes codes={codes} onClose={() => setCodes(null)} />}
    {ask && <ConfirmDialog title={ask.title} text={ask.text} confirmLabel={ask.label} cancelLabel="Orqaga" busy={busy} onCancel={() => setAsk(null)} onConfirm={() => void run(ask.run).then(() => setAsk(null))} />}
  </Panel>;
}
function SetupTwoStep({ request, setup, onClose, onCodes }: { request: Request; setup: { secret: string; uri: string }; onClose: () => void; onCodes: (codes: string[]) => void }) {
  const [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), qr = useRef(qrPath(setup.uri)).current;
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { onCodes((await request<{ recoveryCodes: string[] }>('/admin/security/mfa/confirm', post({ code }))).recoveryCodes); } catch (x) { setError(friendlyError(x)); setCode(''); setBusy(false); } };
  return <Modal as="form" title="Ikki bosqichli kirish" subtitle="Hozircha hech narsa oʻzgarmadi: kodni tasdiqlaganingizdan keyin yoqiladi" onClose={onClose} onSubmit={e => void submit(e)} footer={<><button type="button" className="btn btn-quiet" onClick={onClose}>Keyinroq</button><button className="btn btn-primary" disabled={busy || code.length !== 6}>Yoqish</button></>}>
    <div className="form-stack"><ErrorBox text={error} /><ol className="steps"><li>Telefoningizga <b>Google Authenticator</b> yoki shunga oʻxshash ilovani oʻrnating.</li><li>Ilovada «+» ni bosib, bu kodni skanerlang:</li></ol>
      <svg className="qr" viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label="Autentifikator uchun QR kod" shapeRendering="crispEdges"><rect width={qr.size} height={qr.size} fill="#fff" /><path d={qr.d} fill="#000" /></svg>
      <p className="t-caption">Shu telefonning oʻzida boʻlsangiz: <a className="link-btn" href={setup.uri}>ilovada ochish</a> yoki kalitni qoʻlda kiriting: <span className="num secret-key">{setup.secret.match(/.{1,4}/g)!.join(' ')}</span></p>
      <Field label="Ilovada chiqqan 6 xonali kod"><input className="input num" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" /></Field></div></Modal>;
}
function RecoveryCodes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const [kept, setKept] = useState(false), text = `Fayz Market — tiklash kodlari\nHar biri bir marta ishlaydi. Hech kimga bermang.\n\n${codes.join('\n')}\n`;
  return <Modal title="Tiklash kodlarini saqlang" subtitle="Ular faqat hozir koʻrsatiladi. Telefon yoʻqolsa, hisobga shular bilan kirasiz" onClose={() => { if (kept) onClose(); }} footer={<button type="button" className="btn btn-primary" disabled={!kept} onClick={onClose}>Tayyor</button>}>
    <div className="form-stack"><ul className="code-grid num">{codes.map(c => <li key={c}>{c}</li>)}</ul>{canSaveFiles() && <button type="button" className="btn btn-secondary" onClick={() => saveBytes('fayz-tiklash-kodlari.txt', new TextEncoder().encode(text))}>Faylga saqlash</button>}
      <label className="check-row"><input type="checkbox" checked={kept} onChange={e => setKept(e.target.checked)} /><span>Kodlarni qogʻozga yoki xavfsiz joyga yozib oldim</span></label></div></Modal>;
}

// ---------------------------------------------------------------- «Toʻlovlar»
type MethodState = 'on' | 'tested' | 'setup' | 'off' | 'check';
type Review = { id: number | null; kind: 'confirm_refused' | 'amount_mismatch' | 'refunded_open_order' | 'unfinished'; at: string; orderId: number; orderNumber: string; total: number; provider: string; providerTxnId: string | null };
type Overview = { methods: { key: string; label: string; online: boolean; state: MethodState; hint: string }[]; sms: { state: MethodState; hint: string }; reviews: Review[]; test: { n: number; amount: number } };
const STATE: Record<MethodState, [Tone, string]> = { on: ['ok', 'Ishlayapti'], tested: ['todo', 'Lokal sinovdan oʻtdi'], setup: ['todo', 'Sozlash kerak'], off: ['off', 'Oʻchiq'], check: ['check', 'Tekshirish kerak'] };
const ICON: Record<string, IconName> = { cash: 'cash', card_terminal: 'card', bank_transfer: 'bank', payme: 'wallet', click: 'wallet' };
const PROVIDER: Record<string, string> = { payme: 'Payme', click: 'Click' };
const REVIEW: Record<Review['kind'], [string, string]> = {
  confirm_refused: ['Buyurtma yopilgandan keyin toʻlov kelgan', 'Mijozning puli yechilgan boʻlishi mumkin. {0} kabinetida shu toʻlovni toping: pul olingan boʻlsa, oʻsha yerda qaytaring.'],
  amount_mismatch: ['Toʻlov summasi buyurtmaga teng emas', '{0} kabinetida qancha yechilganini koʻring va mijoz bilan gaplashing.'],
  refunded_open_order: ['Pul qaytarilgan, buyurtma esa ochiq', 'Mahsulot yuborilmaganini tekshiring. Kerak boʻlmasa, buyurtmani oʻzingiz yoping.'],
  unfinished: ['Boshlangan toʻlov 12 soatdan beri tugamagan', '{0} kabinetida holatini koʻring. Odatda provayder uni oʻzi bekor qiladi.'],
};
export function PaymentsOverview({ request, tick, onOpenOrder, onIntegrations }: { request: Request; tick: number; onOpenOrder: (id: number) => void; onIntegrations: () => void }) {
  const [d, setD] = useState<Overview | null>(null), [error, setError] = useState(''), [close, setClose] = useState<Review | null>(null), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const load = () => request<Overview>('/admin/payments/overview').then(r => { setD(r); setError(''); }).catch(e => setError(friendlyError(e)));
  useEffect(() => { void load(); }, [tick]);
  const resolve = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setError(''); try { await request(`/admin/payments/reviews/${close!.id}/resolve`, post({ note: note.trim() })); setClose(null); setNote(''); await load(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); } };
  const say = (text: string, r: Review) => text.replace('{0}', PROVIDER[r.provider] || 'Provayder');
  return <Panel title="Toʻlovlar" subtitle="Qaysi usul ishlayapti va nimani tekshirish kerak" className="payments-panel"><ErrorBox text={close ? '' : error} />{!d && !error && <Loading />}
    {d && <>{d.reviews.length > 0 ? <section className="review-box" aria-label="Tekshirish kerak"><h4><Icon name="alert" size={18} />Tekshirish kerak: {d.reviews.length} ta</h4><ul className="state-list">{d.reviews.map(r => <li key={`${r.kind}-${r.id ?? r.providerTxnId}`} className="state-row review"><div className="state-text"><strong>{REVIEW[r.kind][0]}</strong><span className="t-caption num">{r.orderNumber} · {money(r.total)} · {PROVIDER[r.provider] || ''} · {formatDateTime(r.at)}</span><span>{say(REVIEW[r.kind][1], r)}</span></div><div className="state-action"><button type="button" className="btn btn-sm btn-secondary" onClick={() => onOpenOrder(r.orderId)}>Buyurtma</button>{r.id !== null && <button type="button" className="btn btn-sm btn-primary" onClick={() => { setClose(r); setNote(''); setError(''); }}>Tekshirdim</button>}</div></li>)}</ul></section>
      : <p className="t-caption all-clear"><Icon name="check" size={16} />Tekshirilishi kerak boʻlgan toʻlov yoʻq</p>}
      <ul className="state-list">{d.methods.map(m => <StateRow key={m.key} icon={ICON[m.key] || 'wallet'} title={m.label} hint={m.hint} tone={STATE[m.state][0]} label={STATE[m.state][1]} action={m.online && m.state !== 'on' ? <button type="button" className="btn btn-sm btn-quiet" onClick={onIntegrations}>Sozlash</button> : undefined} />)}
        <StateRow icon="phone" title="SMS kod" hint={d.sms.hint} tone={STATE[d.sms.state][0]} label={STATE[d.sms.state][1]} action={d.sms.state !== 'on' ? <button type="button" className="btn btn-sm btn-quiet" onClick={onIntegrations}>Sozlash</button> : undefined} /></ul>
      {d.test.n > 0 && <p className="t-caption num">Sinov toʻlovlari: {d.test.n} ta, {money(d.test.amount)}. Bu haqiqiy pul emas, tushumga qoʻshilmaydi.</p>}
      <p className="t-caption">Ilovadagi buyurtma kvitansiyasi fiskal chek emas.</p></>}
    {close && <Modal as="form" size="sm" title="Nima aniqlandi?" subtitle={close.orderNumber} onClose={() => setClose(null)} onSubmit={e => void resolve(e)} footer={<><button type="button" className="btn btn-quiet" onClick={() => setClose(null)}>Orqaga</button><button className="btn btn-primary" disabled={busy || note.trim().length < 5}>Yopish</button></>}><div className="form-stack"><ErrorBox text={error} /><p className="t-body">Bu yozuv pulni ham, buyurtmani ham oʻzgartirmaydi. Faqat tekshirganingiz saqlanadi.</p><Field label="Izoh" hint="Masalan: Click kabinetida pul mijozga qaytarilgan"><textarea className="input" rows={3} maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></Field></div></Modal>}
    {d && !d.methods.length && <EmptyState icon="wallet" title="Toʻlov usuli yoʻq" />}
  </Panel>;
}
