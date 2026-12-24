// Customer account, delivery location, tracking, confirmation and review screens.
// API calls are passed in from main.tsx; business rules are enforced by the Worker.
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatMoney as money } from '../../../packages/ui/src/i18n';
import { Icon } from '../../../packages/ui/src/Icon';
import { formatDateTime, friendlyError } from '../../../packages/ui/src/format';
import { MapView, currentPosition, directionsLink, formatCoords, formatDistance, mapsLink, useMapsConfig, type LatLng, type MapMarker } from '../../../packages/ui/src/maps';
import { useLiveWatch } from '../../../packages/ui/src/live-watch';
import { openExternal } from '../../../packages/ui/src/native';
import { stageIndex, stageNames, stageSteps } from '../../../packages/ui/src/stages';
import { Field, Sheet, revealOnFocus } from './components';
import { t } from '../../../packages/ui/src/i18n';
import { decodePolyline } from '../../../packages/shared/src/nav/geo';
import { formatClock } from '../../../packages/shared/src/nav/eta';

export type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
export type AuthConfig = { phone: { enabled: boolean; devEcho: boolean; codeLogin?: boolean }; email?: { enabled: boolean; devEcho: boolean }; telegram: { enabled: boolean; botUsername: string | null; botId: string | null }; password: boolean };
export type Customer = { id: number; name: string; phone: string | null; phoneVerified: boolean; email?: string | null; emailVerified?: boolean; telegram: { username: string | null } | null; hasPassword: boolean };
export type DeliveryLocation = LatLng & { accuracy?: number; address?: string };
export type OrderView = {
  id: number; orderNumber: string; status: string; stage: string; total: number; createdAt: string; customerName: string; phone: string; address: string;
  /** `slug` and `variantId` come from servers with V2.0 Phase 03 (repeat order); older servers omit them. */
  items: { productId: number; name: string; price: number; quantity: number; slug?: string | null; variantId?: number | null; variant?: string | null }[];
  location: { lat: number; lng: number; details: string } | null;
  delivery: null | { status: string; courier: { name: string; phone: string | null } | null; pickedUpAt: string | null; arrivedAt: string | null; handedOverAt: string | null };
  canConfirm: boolean; canReview: boolean; reviewed: { products: number[]; courier: boolean; courierRatable: boolean };
  /** Absent on servers older than V1 (then: delivery, cash, no separate fee). */
  fulfillment?: 'delivery' | 'pickup'; deliveryFee?: number; deliveryFeePending?: boolean; discountTotal?: number;
  /** V2.0 Phase 08: what was applied at checkout (line order = items order). */
  pricing?: import('./commerce').Pricing;
  /** V2.0 Phase 10: only with the owner's reservation policy. */
  reservedUntil?: string;
  payment?: { method: string; status: string; paidAt: string | null; note: string; bankTransferDetails: string; canClaimTransfer: boolean; canPayOnline: boolean };
};
const PHONE = /^\+998\d{9}$/;

// ---------------------------------------------------------------- Authentication
type Mode = 'login' | 'register' | 'reset';
type Channel = 'phone' | 'email';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
type Session = { token: string; customer: Customer };
export function AuthSheet({ api, config, initialMode = 'login', onDone, onClose }: { api: Api; config: AuthConfig | null; initialMode?: Mode; onDone: (token: string, customer: Customer) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [channel, setChannel] = useState<Channel>(() => !config?.phone.enabled && config?.email?.enabled ? 'email' : 'phone');
  const [codeLogin, setCodeLogin] = useState(false); // email: sign in with a one-time code instead of a password
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('+998'); const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState(''); const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [info, setInfo] = useState(''); const [devCode, setDevCode] = useState('');
  const [resendAt, setResendAt] = useState(0); const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const isEmail = channel === 'email';
  const emailOffered = !!config?.email; // older Workers do not report email sign-in at all
  const codeReady = isEmail ? !!config?.email?.enabled : !!config?.phone.enabled;
  const usesCode = mode !== 'login' || (isEmail && codeLogin);
  const registrationReady = !!(config?.phone.enabled || config?.email?.enabled);
  const reset = () => { setStep('phone'); setError(''); setInfo(''); setCode(''); setDevCode(''); };
  const switchMode = (next: Mode) => { if (next !== 'login' && !codeReady) { if (config?.email?.enabled) setChannel('email'); else if (config?.phone.enabled) setChannel('phone'); } setMode(next); setCodeLogin(false); reset(); };
  const switchChannel = (next: Channel) => { setChannel(next); setCodeLogin(false); reset(); };
  const run = async (task: () => Promise<void>) => { setBusy(true); setError(''); try { await task(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  const checkIdentifier = () => {
    if (isEmail && !EMAIL.test(email.trim())) throw new Error(t('Email manzilini toʻliq kiriting, masalan: ism@gmail.com'));
    if (!isEmail && !PHONE.test(phone)) throw new Error(t('Raqamni +998 va 9 ta raqam bilan kiriting'));
  };
  const requestCode = () => run(async () => {
    checkIdentifier();
    const purpose = mode === 'reset' ? 'reset' : mode === 'login' ? 'login' : 'register';
    const r = isEmail
      ? await api<{ resendIn: number; devCode?: string }>('/auth/email/otp', { method: 'POST', body: JSON.stringify({ email: email.trim(), purpose }) })
      : await api<{ resendIn: number; devCode?: string }>('/auth/otp', { method: 'POST', body: JSON.stringify({ phone, purpose }) });
    setResendAt(Date.now() + r.resendIn * 1000); setDevCode(r.devCode || ''); setStep('code');
    const to = isEmail ? email.trim() : phone;
    setInfo(mode === 'register' ? (isEmail ? t('{0} manziliga kod yuborildi.', to) : t('{0} raqamiga kod yuborildi.', to)) : t('Agar {0} roʻyxatdan oʻtgan boʻlsa, unga kod yuborildi.', to));
  });
  const finish = () => run(async () => {
    if (!/^\d{6}$/.test(code)) throw new Error(`${isEmail ? t('Xatdagi') : t('SMS dagi')} 6 xonali kodni kiriting`);
    const needsPassword = mode === 'reset' || (mode === 'register' && (!isEmail || password.length > 0));
    if (needsPassword && password.length < 10) throw new Error(t('Parol kamida 10 ta belgidan iborat boʻlsin'));
    const post = (path: string, body: object) => api<Session>(path, { method: 'POST', body: JSON.stringify(body) });
    const id = isEmail ? { email: email.trim() } : { phone };
    const r = mode === 'login' ? await post('/auth/email/login', { email: email.trim(), code })
      : mode === 'register' ? await post(isEmail ? '/auth/email/register' : '/auth/register', { ...id, code, name, ...(password ? { password } : {}) })
      : await post(isEmail ? '/auth/email/reset' : '/auth/password/reset', { ...id, code, password });
    onDone(r.token, r.customer);
  });
  const login = () => run(async () => {
    checkIdentifier();
    const r = await api<Session>('/auth/login', { method: 'POST', body: JSON.stringify(isEmail ? { email: email.trim(), password } : { phone, password }) });
    onDone(r.token, r.customer);
  });
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const title = mode === 'login' ? t('Hisobga kirish') : mode === 'register' ? t('Roʻyxatdan oʻtish') : t('Parolni tiklash');
  const codeName = isEmail ? t('Email kod') : t('SMS kod');
  const identifierField = isEmail
    ? <Field label={t('Email')}><input className="input" type="email" inputMode="email" autoComplete="email" autoCapitalize="off" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} onFocus={revealOnFocus} disabled={step === 'code'} /></Field>
    : <Field label={t('Telefon raqami')} hint={t('Masalan: +998901234567')}><input className="input num" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value.replace(/[^\d+]/g, ''))} onFocus={revealOnFocus} disabled={step === 'code'} /></Field>;
  return <Sheet title={title} onClose={onClose}>
    <div className="form-stack auth-form">
      {mode !== 'reset' && registrationReady && <div className="segmented" role="tablist"><button role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>{t('Kirish')}</button><button role="tab" aria-selected={mode === 'register'} className={mode === 'register' ? 'active' : ''} onClick={() => switchMode('register')}>{t('Roʻyxatdan oʻtish')}</button></div>}
      {emailOffered && <div className="channel-switch" role="radiogroup" aria-label={t('Kirish usuli')}>
        {(config?.phone.enabled || (!usesCode && !config?.email?.enabled)) && <button role="radio" aria-checked={!isEmail} className={!isEmail ? 'active' : ''} onClick={() => switchChannel('phone')}><Icon name="phone" size={16} />{t('Telefon')}</button>}
        {(!usesCode || config?.email?.enabled) && <button role="radio" aria-checked={isEmail} className={isEmail ? 'active' : ''} onClick={() => switchChannel('email')}><Icon name="mail" size={16} />{t('Email')}</button>}
      </div>}
      {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
      {info && !error && <div className="banner banner-info" role="status"><Icon name={isEmail ? 'mail' : 'phone'} size={20} /><div>{info}</div></div>}
      {devCode && <div className="banner banner-warning" role="status"><Icon name="key" size={20} /><div><strong>{t('Lokal sinov rejimi')}</strong>{isEmail ? t('Xat') : t('SMS')} {" "}{t('yuborilmadi, kod:')}{" "}<span className="num">{devCode}</span>{t('. Productionda bu koʻrinmaydi.')}</div></div>}
      {mode === 'login' && !usesCode && <>
        {identifierField}
        <Field label={t('Parol')}><input className="input" type="password" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} onFocus={revealOnFocus} /></Field>
        <button className="btn btn-primary btn-lg btn-block" onClick={login} disabled={busy}>{busy ? <><span className="spinner" />{t('Tekshirilmoqda...')}</> : t('Kirish')}</button>
        {isEmail && codeReady && <button className="btn btn-secondary btn-block" onClick={() => { setCodeLogin(true); reset(); }}><Icon name="key" size={18} />{t('Parolsiz — emailga kod olish')}</button>}
        {codeReady && <button className="link-btn" onClick={() => switchMode('reset')}>{t('Parolni unutdingizmi?')}</button>}
      </>}
      {usesCode && !codeReady && <div className="banner banner-warning"><Icon name="alert" size={20} /><div><strong>{isEmail ? t('Email tasdiqlash hozircha ishlamaydi') : t('SMS tasdiqlash hozircha ishlamaydi')}</strong>{isEmail ? t('Doʻkon email xizmatini ulagach, email orqali kod olish mumkin boʻladi.') : t('Doʻkon SMS xizmatini ulagach, telefon orqali roʻyxatdan oʻtish mumkin boʻladi.')}{config?.telegram.enabled ? t(' Hozir Telegram orqali kirishingiz mumkin.') : ''}</div></div>}
      {usesCode && codeReady && step === 'phone' && <>
        {identifierField}
        <button className="btn btn-primary btn-lg btn-block" onClick={requestCode} disabled={busy}>{busy ? <><span className="spinner" />{t('Yuborilmoqda...')}</> : isEmail ? t('Emailga kod olish') : t('SMS kod olish')}</button>
      </>}
      {usesCode && codeReady && step === 'code' && <>
        {identifierField}
        <Field label={codeName}><input className="input num otp-single" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} onFocus={revealOnFocus} placeholder="••••••" /></Field>
        <div className="resend"><button className="link-btn plain" onClick={() => { setStep('phone'); setInfo(''); }}>{isEmail ? t('Emailni oʻzgartirish') : t('Raqamni oʻzgartirish')}</button>{wait > 0 ? <span className="num">{t('Qayta yuborish:')}{" "}{wait} {" "}{t('s')}</span> : <button className="link-btn plain" onClick={requestCode} disabled={busy}>{t('Kodni qayta yuborish')}</button>}</div>
        {mode === 'register' && <Field label={t('Ismingiz')}><input className="input" autoComplete="name" value={name} onChange={e => setName(e.target.value)} onFocus={revealOnFocus} /></Field>}
        {mode !== 'login' && <Field label={mode === 'register' ? (isEmail ? t('Parol (ixtiyoriy)') : t('Parol')) : t('Yangi parol')} hint={mode === 'register' && isEmail ? t('Kamida 10 ta belgi. Boʻsh qoldirsangiz, har safar emailga kelgan kod bilan kirasiz') : t('Kamida 10 ta belgi')}><input className="input" type="password" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} onFocus={revealOnFocus} /></Field>}
        <button className="btn btn-primary btn-lg btn-block" onClick={finish} disabled={busy || (mode === 'register' && name.trim().length < 2)}>{busy ? <><span className="spinner" />{t('Tekshirilmoqda...')}</> : mode === 'register' ? t('Hisob yaratish') : mode === 'login' ? t('Kirish') : t('Parolni saqlash')}</button>
      </>}
      {mode === 'login' && usesCode && <button className="link-btn" onClick={() => { setCodeLogin(false); reset(); }}>{t('Parol bilan kirish')}</button>}
      {mode === 'reset' && <button className="link-btn" onClick={() => switchMode('login')}>{t('Kirish sahifasiga qaytish')}</button>}
      {config?.telegram.enabled && mode !== 'reset' && <>
        <div className="divider-text">{t('yoki')}</div>
        <button className="btn btn-telegram btn-lg btn-block" onClick={() => startTelegram('login', config)}><Icon name="send" size={20} />{t('Telegram orqali kirish')}</button>
        <p className="t-caption center">{t('Telegram faqat ismingiz va username’ingizni beradi. Telefon raqami alohida SMS bilan tasdiqlanadi.')}</p>
      </>}
    </div>
  </Sheet>;
}

// ---------------------------------------------------------------- Phone + code (main sign-in)
const nine = (phone: string) => phone.replace(/^\+998/, '').replace(/\D/g, '').slice(0, 9);
const prettyNine = (d: string) => [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).map((part, i) => (i === 2 || i === 3 ? '-' : i ? ' ' : '') + part).join('');
/** One field, one code: the number is the account. A new number opens an account; nothing else to remember. */
export function PhoneLoginSheet({ api, config, onDone, onClose, onOther }: { api: Api; config: AuthConfig | null; onDone: (token: string, customer: Customer) => void; onClose: () => void; onOther: () => void }) {
  const [digits, setDigits] = useState(''); const [code, setCode] = useState(''); const [name, setName] = useState('');
  const [step, setStep] = useState<'phone' | 'code' | 'name'>('phone');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [devCode, setDevCode] = useState('');
  const [resendAt, setResendAt] = useState(0); const [now, setNow] = useState(Date.now());
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const phone = '+998' + digits;
  const run = async (task: () => Promise<void>) => { setBusy(true); setError(''); try { await task(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  const requestCode = () => run(async () => {
    if (digits.length !== 9) throw new Error(t('Raqamni toʻliq kiriting: 9 ta raqam'));
    const r = await api<{ resendIn: number; devCode?: string }>('/auth/otp', { method: 'POST', body: JSON.stringify({ phone, purpose: 'login' }) });
    setResendAt(Date.now() + r.resendIn * 1000); setDevCode(r.devCode || ''); setCode(''); setStep('code');
  });
  const verify = (value = code) => run(async () => {
    if (!/^\d{6}$/.test(value)) throw new Error(t('SMS dagi 6 xonali kodni kiriting'));
    const r = await api<Session & { isNew: boolean }>('/auth/phone/login', { method: 'POST', body: JSON.stringify({ phone, code: value }) });
    if (r.isNew || !r.customer.name) { setSession(r); setStep('name'); } else onDone(r.token, r.customer);
  });
  const saveName = (skip: boolean) => run(async () => {
    if (!session) return;
    if (skip || name.trim().length < 2) { onDone(session.token, session.customer); return; }
    const r = await api<{ customer: Customer }>('/auth/me', { method: 'PATCH', headers: { Authorization: `Customer ${session.token}` }, body: JSON.stringify({ name: name.trim() }) });
    onDone(session.token, r.customer);
  });
  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const smsReady = !!config?.phone.enabled;
  return <Sheet title={step === 'name' ? t('Xush kelibsiz!') : t('Fayz Market’ga kirish')} onClose={onClose}>
    <div className="form-stack auth-form quick-login">
      {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
      {devCode && step === 'code' && <div className="banner banner-warning" role="status"><Icon name="key" size={20} /><div><strong>{t('Lokal sinov rejimi')}</strong>{t('SMS yuborilmadi, kod:')}{" "}<span className="num">{devCode}</span>{t('. Productionda bu koʻrinmaydi.')}</div></div>}
      {!smsReady && step === 'phone' && <div className="banner banner-warning"><Icon name="alert" size={20} /><div><strong>{t('SMS orqali kirish hozircha ishlamaydi')}</strong>{t('Doʻkon SMS xizmatini ulagach, raqam va kod bilan kirasiz. Hozircha boshqa usuldan foydalaning yoki hisobsiz buyurtma bering.')}</div></div>}
      {step === 'phone' && <>
        <Field label={t('Telefon raqami')}><span className="phone-field"><span className="phone-prefix num" aria-hidden="true">+998</span><input className="input num" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="90 123-45-67" aria-label={t('Telefon raqami, +998 dan keyin 9 ta raqam')} value={prettyNine(digits)} onChange={e => setDigits(nine(e.target.value))} onFocus={revealOnFocus} disabled={!smsReady} /></span></Field>
        <button className="btn btn-primary btn-lg btn-block" onClick={requestCode} disabled={busy || !smsReady || digits.length !== 9}>{busy ? <><span className="spinner" />{t('Yuborilmoqda...')}</> : t('Kodni olish')}</button>
        <p className="t-caption center">{t('Raqamingizga SMS kod keladi. Raqam yangi boʻlsa, hisob avtomatik ochiladi — parol kerak emas.')}</p>
      </>}
      {step === 'code' && <>
        <p className="t-body"><span className="num">+998 {prettyNine(digits)}</span> {" "}{t('raqamiga 6 xonali kod yuborildi.')}</p>
        <Field label={t('SMS kod')}><input className="input num otp-single" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} autoFocus onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setCode(v); if (v.length === 6) void verify(v); }} onFocus={revealOnFocus} placeholder="••••••" /></Field>
        <button className="btn btn-primary btn-lg btn-block" onClick={() => verify()} disabled={busy || code.length !== 6}>{busy ? <><span className="spinner" />{t('Tekshirilmoqda...')}</> : t('Kirish')}</button>
        <div className="resend"><button className="link-btn plain" onClick={() => { setStep('phone'); setError(''); setDevCode(''); }}>{t('Raqamni oʻzgartirish')}</button>{wait > 0 ? <span className="num">{t('Qayta yuborish:')}{" "}{wait} {" "}{t('s')}</span> : <button className="link-btn plain" onClick={requestCode} disabled={busy}>{t('Kodni qayta yuborish')}</button>}</div>
      </>}
      {step === 'name' && <>
        <p className="t-body">{t('Hisobingiz ochildi. Kuryer va doʻkon sizga qanday murojaat qilsin?')}</p>
        <Field label={t('Ismingiz')}><input className="input" autoComplete="name" value={name} onChange={e => setName(e.target.value)} onFocus={revealOnFocus} autoFocus /></Field>
        <button className="btn btn-primary btn-lg btn-block" onClick={() => saveName(false)} disabled={busy || name.trim().length < 2}>{t('Saqlash')}</button>
        <button className="btn btn-quiet btn-block" onClick={() => saveName(true)} disabled={busy}>{t('Keyinroq')}</button>
      </>}
      {step !== 'name' && <>
        <div className="divider-text">{t('yoki')}</div>
        <button className="btn btn-secondary btn-block" onClick={onOther}><Icon name="key" size={18} />{t('Parol, email yoki Telegram bilan')}</button>
      </>}
    </div>
  </Sheet>;
}

/** Official Telegram OAuth redirect: Telegram signs the result and returns it to this page in #tgAuthResult. */
export function startTelegram(intent: 'login' | 'link', config: AuthConfig) {
  if (!config.telegram.botId) return;
  sessionStorage.setItem('fayz_tg_intent', intent);
  const origin = location.origin, back = origin + location.pathname;
  location.href = `https://oauth.telegram.org/auth?bot_id=${config.telegram.botId}&origin=${encodeURIComponent(origin)}&embed=0&request_access=write&return_to=${encodeURIComponent(back)}`;
}
export function takeTelegramResult(): { intent: string; auth: Record<string, string> } | null {
  const raw = location.hash.match(/tgAuthResult=([A-Za-z0-9_\-+/=%]+)/)?.[1];
  if (!raw) return null;
  history.replaceState(null, '', location.pathname);
  try {
    const json = atob(decodeURIComponent(raw).replace(/-/g, '+').replace(/_/g, '/'));
    const intent = sessionStorage.getItem('fayz_tg_intent') || 'login'; sessionStorage.removeItem('fayz_tg_intent');
    return { intent, auth: JSON.parse(decodeURIComponent(escape(json))) };
  } catch { return null; }
}

/** Telegram-only accounts confirm a phone number with an SMS code before ordering under their account. */
export function LinkPhoneSheet({ api, config, onDone, onClose }: { api: Api; config: AuthConfig | null; onDone: (c: Customer) => void; onClose: () => void }) {
  const [phone, setPhone] = useState('+998'); const [code, setCode] = useState(''); const [sent, setSent] = useState(false); const [devCode, setDevCode] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const run = async (task: () => Promise<void>) => { setBusy(true); setError(''); try { await task(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  return <Sheet title={t('Telefonni tasdiqlash')} onClose={onClose}><div className="form-stack">
    {!config?.phone.enabled && <div className="banner banner-warning"><Icon name="alert" size={20} /><div>{t('SMS tasdiqlash hozircha ishlamaydi.')}</div></div>}
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
    {devCode && <div className="banner banner-warning"><Icon name="key" size={20} /><div>{t('Sinov serveri kodi:')}{" "}<span className="num">{devCode}</span></div></div>}
    <Field label={t('Telefon raqami')}><input className="input num" type="tel" inputMode="tel" value={phone} onChange={e => setPhone(e.target.value.replace(/[^\d+]/g, ''))} disabled={sent} /></Field>
    {sent && <Field label={t('SMS kod')}><input className="input num otp-single" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></Field>}
    {!sent ? <button className="btn btn-primary btn-lg btn-block" disabled={busy || !config?.phone.enabled} onClick={() => run(async () => { if (!PHONE.test(phone)) throw new Error(t('Raqamni +998 va 9 ta raqam bilan kiriting')); const r = await api<{ devCode?: string }>('/auth/otp', { method: 'POST', body: JSON.stringify({ phone, purpose: 'link' }) }); setDevCode(r.devCode || ''); setSent(true); })}>{t('SMS kod olish')}</button>
      : <button className="btn btn-primary btn-lg btn-block" disabled={busy} onClick={() => run(async () => { const r = await api<{ customer: Customer }>('/auth/phone/link', { method: 'POST', body: JSON.stringify({ phone, code }) }); onDone(r.customer); })}>{t('Tasdiqlash')}</button>}
  </div></Sheet>;
}

// ---------------------------------------------------------------- Delivery location
export function LocationSheet({ apiKey, initial, onConfirm, onClose, title = t('Yetkazish joyi'), hint = t('Xaritani suring — qizil pin yetkazish nuqtasini koʻrsatadi. GPS aniqligi har doim ham toʻliq emas, pinni toʻgʻrilab qoʻying.'), notice = '' }: { apiKey?: string; initial: DeliveryLocation | null; onConfirm: (l: DeliveryLocation) => void; onClose: () => void; title?: string; hint?: string; notice?: string }) {
  const [center, setCenter] = useState<LatLng | null>(initial);
  const [picked, setPicked] = useState<DeliveryLocation | null>(initial);
  const [address, setAddress] = useState(initial?.address || ''); const [accuracy, setAccuracy] = useState<number | undefined>(initial?.accuracy);
  const [locating, setLocating] = useState(false); const [error, setError] = useState('');
  const onPick = useCallback((p: LatLng) => { setPicked(old => ({ ...p, accuracy: old && Math.abs(old.lat - p.lat) < 1e-6 && Math.abs(old.lng - p.lng) < 1e-6 ? old.accuracy : undefined })); }, []);
  const locate = async () => {
    setLocating(true); setError('');
    try { const p = await currentPosition(); setCenter({ lat: p.lat, lng: p.lng }); setPicked(p); setAccuracy(p.accuracy); }
    catch (e) { setError(friendlyError(e)); } finally { setLocating(false); }
  };
  return <Sheet title={title} onClose={onClose} footer={<><button className="btn btn-primary btn-lg btn-block" disabled={!picked} onClick={() => picked && onConfirm({ lat: picked.lat, lng: picked.lng, accuracy: picked.accuracy ?? accuracy, address })}><Icon name="check" size={20} />{t('Shu joyni tasdiqlash')}</button><button className="btn btn-quiet btn-block" onClick={onClose}>{t('Bekor qilish')}</button></>}>
    <div className="form-stack">
      <p className="t-caption">{hint}</p>
      {notice && <div className="banner banner-warning" role="alert"><Icon name="alert" size={20} /><div>{notice}</div></div>}
      <MapView apiKey={apiKey} center={center} picker onPick={onPick} onAddress={setAddress} className="tall" />
      <button className="btn btn-secondary btn-block" onClick={locate} disabled={locating}>{locating ? <><span className="spinner" />{t('Aniqlanmoqda...')}</> : <><Icon name="target" size={18} />{t('Joylashuvimni aniqlash')}</>}</button>
      {error && <div className="banner banner-warning" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
      {picked && <div className="loc-summary"><Icon name="pin" size={20} /><div><strong>{address || t('Tanlangan nuqta')}</strong><span className="t-caption num">{formatCoords(picked)}{(picked.accuracy ?? accuracy) ? ` · ±${picked.accuracy ?? accuracy} m` : ''}</span></div></div>}
    </div>
  </Sheet>;
}

// ---------------------------------------------------------------- Tracking
/** Phase 06 (additive): the courier's on-device route and ETA, present only while route_sync is on. */
type RouteView = { version: number; status: 'ROUTE_READY' | 'RECALCULATING' | 'UNAVAILABLE' | 'ARRIVED'; polyline: string; distanceM: number; etaAt: string; etaLowS: number; etaHighS: number; confidence: 'high' | 'medium' | 'low'; updatedAt: string; ageSeconds: number; stale: boolean };
type Tracking = { stage: string; destination: (LatLng & { details: string; address: string }) | null; store: (LatLng & { address: string }) | null; courier: (LatLng & { accuracy: number | null; ageSeconds: number; live: boolean }) | null; route?: RouteView | null };
/**
 * Kuryerni kuzatish (mockups delivery 01 jonli / eski signal / signal kutilmoqda, customer 15). Uses the existing
 * /orders/:id/tracking answer and its freshness rule (`live`, `ageSeconds`). No ETA, no animated or guessed position.
 * Polling stops once the delivery is no longer active; the existing confirmation appears when the courier handed over.
 */
export function TrackingSheet({ api, order, headers, apiKey, onClose, onChanged, onDetails, onConfirm }: { api: Api; order: OrderView; headers: Record<string, string>; apiKey?: string; onClose: () => void; onChanged: () => void; onDetails?: () => void; onConfirm?: () => void }) {
  const [data, setData] = useState<Tracking | null>(null); const [error, setError] = useState('');
  const poll = useRef(0);
  const stageRef = useRef(order.stage);
  const polledStage = data?.stage || order.stage;
  const finished = ['delivered', 'cancelled', 'disputed', 'delivered_pending_confirmation'].includes(polledStage);
  const load = useCallback(async () => {
    const sequence = ++poll.current;
    try { const tr = await api<Tracking>(`/orders/${order.id}/tracking`, { headers }); if (sequence !== poll.current) return; setData(tr); setError(''); if (tr.stage !== stageRef.current) { stageRef.current = tr.stage; onChanged(); } }
    catch (e) { if (sequence === poll.current) setError(friendlyError(e)); }
  }, [order.id]);
  useEffect(() => { void load(); }, [load]);
  // Phase 07: live socket (flag live_delivery). While it is healthy the 10-second poll slows to 60 s (status only);
  // it is the fallback whenever the socket is not connected, and stops when the delivery is finished.
  const maps = useMapsConfig(), liveOn = !!maps.live?.enabled;
  const lw = useLiveWatch(maps.origin, `/orders/${order.id}/live-ticket`, (p, init) => api(p, { ...init, headers }), liveOn && !finished);
  // The socket carries delivery statuses between polls. Terminal order stages come from /tracking.
  const liveStage = lw.status === 'accepted' ? 'courier_accepted' : lw.status;
  const stage = !finished && lw.connected && !lw.revoked && !lw.ended && liveStage &&
    ['assigned', 'courier_accepted', 'picked_up', 'on_the_way', 'arrived'].includes(liveStage) ? liveStage : polledStage;
  const [refit, setRefit] = useState(0);
  // Fit the first fix and the first route, which may arrive separately. Later fixes preserve the user's camera.
  const seenPos = useRef(false);
  useEffect(() => { if (lw.position && !seenPos.current) { seenPos.current = true; setRefit(n => n + 1); } }, [!!lw.position]);
  useEffect(() => { if (lw.route) setRefit(n => n + 1); }, [!!lw.route]);
  useEffect(() => { if (lw.ended) void load(); }, [lw.ended]);
  useEffect(() => { if (finished) return; const timer = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, liveOn && lw.connected ? 60000 : 10000); return () => clearInterval(timer); }, [load, finished, liveOn && lw.connected]);
  const markers: MapMarker[] = [];
  if (data?.destination) markers.push({ ...data.destination, kind: 'destination', title: t('Yetkazish manzili') });
  const livePos = liveOn && !finished ? lw.position : null;
  if (livePos) markers.push({ lat: livePos.lat, lng: livePos.lng, kind: 'courier', title: t('Kuryer') });
  else if (data?.courier) markers.push({ lat: data.courier.lat, lng: data.courier.lng, kind: 'courier', title: t('Kuryer') });
  if (data?.store && !data.courier && !livePos) markers.push({ ...data.store, kind: 'store', title: t('Doʻkon') });
  const at = stageIndex(stage);
  const courier = order.delivery?.courier;
  // Route and ETA come only from the courier's own route (same route version the courier follows); never guessed here.
  const rv = !finished && data?.route && data.route.status !== 'UNAVAILABLE' ? data.route : null;
  const liveRoute = liveOn && !finished && lw.route ? lw.route : null;
  const routeLine = liveRoute ? liveRoute.line.map(([la, ln]) => [ln, la] as [number, number]) : rv?.polyline ? decodePolyline(rv.polyline).map(([la, ln]) => [ln, la] as [number, number]) : null;
  // Live card: real values only (last observation time, accuracy, courier's own ETA). Without a fresh signal the ETA is
  // shown as of the last observation and is not counted down.
  const lp = lw.progress, fresh = ['LIVE', 'LOW_ACCURACY', 'DELAYED'].includes(lw.freshness);
  const liveActive = liveOn && !finished && (lw.connected || !!lw.position || lw.waitingOtherStop);
  const liveCard: [string, string, 'courier' | 'clock' | 'alert'] | null = !liveActive ? null
    : lw.waitingOtherStop ? [t('Kuryer avval boshqa buyurtmani yetkazmoqda'), t('Navbat sizga kelganda kuryer joylashuvi va vaqt koʻrinadi.'), 'clock']
    : !lw.position ? [t('Joylashuv kutilmoqda'), lw.status === 'accepted' || lw.status === 'assigned' ? t('Kuryer mahsulotni olgach, joylashuvi koʻrinadi.') : t('Kuryerdan signal kutilmoqda.'), 'alert']
    : lw.freshness === 'STALE' || lw.freshness === 'OFFLINE' ? [t('Signal vaqtincha yoʻq'), t('Oxirgi maʼlum joy: {0}. Kuryer hozir boshqa joyda boʻlishi mumkin.', formatClock(Date.now() - (lw.ageS ?? 0) * 1000)), 'clock']
    : [stage === 'arrived' ? t('Kuryer manzilga yetib keldi') : stage === 'picked_up' ? stageNames.picked_up : t('Kuryer yoʻlda'), (lw.freshness === 'DELAYED' ? t('Signal kechikmoqda. ') : '') + t('Joylashuv {0} soniya oldin yangilandi', lw.ageS ?? 0) + (lw.freshness === 'LOW_ACCURACY' ? t(' (aniqlik ±{0} m)', lw.position.acc) : ''), 'courier'];
  const liveEta = liveActive && lp && !lw.waitingOtherStop && lp.etaAt ? (fresh && lp.etaLowS != null && lp.etaHighS != null
    ? t('Taxminan {0}–{1} daqiqa', Math.max(1, Math.round(lp.etaLowS / 60)), Math.max(2, Math.round(lp.etaHighS / 60))) : t('ETA yangilanmayapti')) : null;
  const etaLine = rv ? (rv.stale ? t('ETA yangilanmayapti (oxirgi: {0})', formatDateTime(rv.updatedAt)) : rv.status === 'ARRIVED' ? t('Kuryer manzil yonida') : t('Taxminan {0}–{1} daqiqada · kelish ≈ {2}', Math.max(1, Math.round(rv.etaLowS / 60)), Math.max(2, Math.round(rv.etaHighS / 60)), formatClock(Date.parse(rv.etaAt)))) : '';
  const live = !!data?.courier?.live, stale = !!data?.courier && !live;
  const card: [string, string, 'courier' | 'clock' | 'alert' | 'check'] = finished
    ? [stageNames[stage] || stage, stage === 'delivered_pending_confirmation' ? t('Kuryer topshirganini qayd etdi. Mahsulotni olgan boʻlsangiz, tasdiqlang.') : t('Yetkazma faol emas — kuzatuv toʻxtatildi.'), stage === 'delivered' ? 'check' : 'alert']
    : live ? [t('Kuryer yoʻlda'), t('Oxirgi yangilanish: {0}', formatDateTime(new Date(Date.now() - data!.courier!.ageSeconds * 1000).toISOString())), 'courier']
    : stale ? [t('Signal vaqtincha yoʻq'), t('Oxirgi maʼlum joy: {0}. Kuryer hozir boshqa joyda boʻlishi mumkin.', formatDateTime(new Date(Date.now() - data!.courier!.ageSeconds * 1000).toISOString())), 'clock']
    : [t('Joylashuv kutilmoqda'), t('Buyurtma holati yangilanadi. Xarita kuryerdan signal kelganda koʻrinadi.'), 'alert'];
  return <Sheet title={t('Kuryerni kuzatish')} onClose={onClose} footer={<>
    {stage === 'delivered_pending_confirmation' && onConfirm ? <button className="btn btn-primary btn-lg btn-block" onClick={onConfirm}>{t('Qabul qilishni tasdiqlash')}</button>
      : live && courier?.phone ? <button className="btn btn-primary btn-lg btn-block" onClick={() => openExternal(`tel:${courier.phone}`)}><Icon name="phone" size={20} />{t('Kuryer bilan bogʻlanish')}</button>
      : onDetails ? <button className="btn btn-primary btn-lg btn-block" onClick={onDetails}>{t('Buyurtma tafsiloti')}</button> : null}
  </>}>
    <div className="form-stack">
      <p className="t-caption num track-sub">{order.orderNumber} · {stageNames[stage] || stage}</p>
      {error && <div className="banner banner-warning"><Icon name="wifiOff" size={20} /><div>{error}</div></div>}
      {markers.length > 0 && <div className="map-card"><MapView apiKey={apiKey} markers={markers} route={routeLine} fit refit={liveOn ? refit : undefined} className="tall" />{liveOn && <button type="button" className="btn btn-sm btn-secondary map-recenter" onClick={() => setRefit(n => n + 1)}><Icon name="target" size={16} />{t('Markazlash')}</button>}</div>}
      {liveCard && <div className={`status-card live-card${fresh ? '' : ' warn'}`} role="status" aria-live="polite"><span className="row-chip"><Icon name={liveCard[2]} size={20} /></span><div><strong>{liveCard[0]}</strong><span className="t-caption">{liveCard[1]}</span>
        {liveEta && <span className="live-eta"><b>{liveEta}</b>{lp?.remainingM != null && <span>{t('Qolgan masofa: {0}', formatDistance(lp.remainingM))}</span>}{fresh && lp?.etaAt && <span>{t('Taxminiy kelish: {0}', formatClock(lp.etaAt))}</span>}</span>}
        {lp?.routeStatus === 'RECALCULATING' && <span className="t-caption">{t('Marshrut qayta hisoblanmoqda')}</span>}
        {liveEta && <span className="t-caption">{t('Kuryer marshrutidan hisoblangan taxmin, tirbandlik maʼlumotisiz.')}</span>}</div></div>}
      {rv && !liveActive && <div className={`status-card eta-card${rv.stale ? ' warn' : ''}`} role="status"><span className="row-chip"><Icon name="clock" size={20} /></span><div><strong>{etaLine}</strong><span className="t-caption">{t('Kuryer marshrutidan hisoblangan taxmin, tirbandlik maʼlumotisiz. Yangilandi: {0}', formatDateTime(rv.updatedAt))}</span></div></div>}
      {!liveActive && <div className={`status-card${stale ? ' warn' : ''}`}><span className="row-chip"><Icon name={card[2]} size={20} /></span><div><strong>{card[0]}</strong><span className="t-caption">{card[1]}</span></div></div>}
      {markers.length > 0 && <div className="legend">{data?.destination && <span><i className="dot-destination" />{t('Manzil belgisi')}</span>}{(livePos || data?.courier) && <span><i className="dot-courier" />{(livePos ? fresh : live) ? t('Kuryer joylashuvi') : t('Oxirgi maʼlum joy')}</span>}{data?.store && !data.courier && !livePos && <span><i className="dot-store" />{t('Doʻkon')}</span>}</div>}
      {courier && <div className="courier-card"><span className="avatar-sm"><Icon name="courier" size={20} /></span><div><span className="t-caption">{t('Kuryer')}</span><strong>{courier.name}</strong></div>{courier.phone && <button className="btn btn-sm btn-secondary" onClick={() => openExternal(`tel:${courier.phone}`)}><Icon name="phone" size={16} />{t('Qoʻngʻiroq')}</button>}</div>}
      <ol className="timeline">{stageSteps.map(([key, label], i) => <li key={key} className={i < at || stage === 'delivered' ? 'done' : i === at ? 'current' : ''}>{label}</li>)}</ol>
    </div>
  </Sheet>;
}

// ---------------------------------------------------------------- Confirmation & reviews
export function ConfirmDelivery({ busy, onConfirm, onDispute, compact }: { busy: boolean; onConfirm: () => void; onDispute: (reason: string) => void; compact?: boolean }) {
  const [disputing, setDisputing] = useState(false); const [reason, setReason] = useState('');
  return <div className={`confirm-card${compact ? ' compact' : ''}`} role="region" aria-label={t('Qabul qilishni tasdiqlash')}>
    <div className="confirm-head"><span className="confirm-icon"><Icon name="check" size={22} stroke={2.2} /></span><div><strong>{t('Buyurtmani qabul qilganingizni tasdiqlang')}</strong><span className="t-caption">{t('Kuryer topshirganini qayd etdi. Mahsulotni olgan boʻlsangiz, tasdiqlang.')}</span></div></div>
    {!disputing ? <div className="confirm-actions"><button className="btn btn-primary" disabled={busy} onClick={onConfirm}>{busy ? <span className="spinner" /> : <Icon name="check" size={18} />}{t('Ha, qabul qildim')}</button><button className="btn btn-quiet" disabled={busy} onClick={() => setDisputing(true)}>{t('Olmadim')}</button></div>
      : <div className="form-stack"><Field label={t('Nima boʻldi?')}><textarea className="input" value={reason} onChange={e => setReason(e.target.value)} placeholder={t('Masalan: buyurtma menga topshirilmadi')} onFocus={revealOnFocus} /></Field><div className="confirm-actions"><button className="btn btn-danger" disabled={busy || reason.trim().length < 3} onClick={() => onDispute(reason.trim())}>{t('Doʻkonga xabar berish')}</button><button className="btn btn-quiet" onClick={() => setDisputing(false)}>{t('Orqaga')}</button></div></div>}
  </div>;
}

export function StarInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return <div className="stars" role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} yulduz`} className={n <= value ? 'on' : ''} onClick={() => onChange(n)}><Icon name="star" size={28} filled={n <= value} stroke={1.4} /></button>)}</div>;
}
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return <span className="stars-static" aria-label={`${value} / 5`}>{[1, 2, 3, 4, 5].map(n => <span key={n} className={n <= Math.round(value) ? '' : 'off'}><Icon name="star" size={size} filled stroke={1} /></span>)}</span>;
}

export function ReviewSheet({ api, order, headers, onDone, onClose }: { api: Api; order: OrderView; headers: Record<string, string>; onDone: () => void; onClose: () => void }) {
  const products = order.items.filter((item, i, all) => all.findIndex(x => x.productId === item.productId) === i && !order.reviewed.products.includes(item.productId));
  const [ratings, setRatings] = useState<Record<number, { rating: number; body: string }>>({});
  const [courier, setCourier] = useState({ rating: 0, body: '' }); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const rateCourier = order.reviewed.courierRatable && !order.reviewed.courier;
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const payload = { products: Object.entries(ratings).filter(([, r]) => r.rating > 0).map(([id, r]) => ({ productId: Number(id), rating: r.rating, body: r.body.trim() })), ...(rateCourier && courier.rating ? { courier: { rating: courier.rating, body: courier.body.trim() } } : {}) };
      await api(`/orders/${order.id}/reviews`, { method: 'POST', headers, body: JSON.stringify(payload) });
      onDone();
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const any = Object.values(ratings).some(r => r.rating > 0) || courier.rating > 0;
  return <Sheet title={t('Baholash')} onClose={onClose} footer={<><button className="btn btn-primary btn-lg btn-block" disabled={busy || !any} onClick={submit}>{busy ? <><span className="spinner" />{t('Yuborilmoqda...')}</> : t('Bahoni yuborish')}</button><button className="btn btn-quiet btn-block" onClick={onClose}>{t('Keyinroq')}</button></>}>
    <div className="form-stack">
      <p className="t-caption">{t('Bahoyingiz boshqa xaridorlarga yordam beradi. Faqat qabul qilingan buyurtmalar baholanadi.')}</p>
      {error && <div className="banner banner-error"><Icon name="alert" size={20} /><div>{error}</div></div>}
      {products.map(item => { const r = ratings[item.productId] || { rating: 0, body: '' }; return <section key={item.productId} className="review-item">
        <strong>{item.name}</strong>
        <StarInput label={`${item.name} bahosi`} value={r.rating} onChange={n => setRatings({ ...ratings, [item.productId]: { ...r, rating: n } })} />
        {r.rating > 0 && <textarea className="input" rows={2} maxLength={1000} placeholder={t('Fikringiz (ixtiyoriy)')} value={r.body} onChange={e => setRatings({ ...ratings, [item.productId]: { ...r, body: e.target.value } })} onFocus={revealOnFocus} />}
      </section>; })}
      {rateCourier && <section className="review-item"><strong>{t('Kuryer xizmati')}</strong><StarInput label={t('Kuryer bahosi')} value={courier.rating} onChange={n => setCourier({ ...courier, rating: n })} />{courier.rating > 0 && <textarea className="input" rows={2} maxLength={500} placeholder={t('Kuryer haqida (ixtiyoriy)')} value={courier.body} onChange={e => setCourier({ ...courier, body: e.target.value })} onFocus={revealOnFocus} />}</section>}
    </div>
  </Sheet>;
}

type Reviews = { count: number; average: number | null; reviews: { rating: number; body: string; authorName: string; createdAt: string }[] };
export function ProductReviews({ api, slug }: { api: Api; slug: string }) {
  const [data, setData] = useState<Reviews | null>(null);
  useEffect(() => { let live = true; api<Reviews>(`/products/${encodeURIComponent(slug)}/reviews`).then(r => live && setData(r)).catch(() => live && setData(null)); return () => { live = false; }; }, [slug]);
  if (!data) return null;
  return <div className="detail-reviews">
    <div className="reviews-head"><h2 className="t-label">{t('Sharhlar')}</h2>{data.count > 0 && <span className="reviews-avg"><Stars value={data.average || 0} /><strong className="num">{data.average}</strong><span className="t-caption num">({data.count})</span></span>}</div>
    {!data.count ? <p className="t-caption">{t('Hali sharh yoʻq. Sharhni faqat mahsulotni xarid qilib, qabul qilgan mijozlar yoza oladi.')}</p>
      : <ul className="review-list">{data.reviews.map((r, i) => <li key={i}><div className="review-meta"><Stars value={r.rating} size={13} /><span className="t-caption">{r.authorName}</span></div>{r.body && <p className="t-body">{r.body}</p>}</li>)}</ul>}
  </div>;
}

export const orderMoney = money;
export { directionsLink, mapsLink };
