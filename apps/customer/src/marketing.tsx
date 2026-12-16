// «Reklama xabarlari» (V2.0 Phase 09): the customer's own marketing consent, channel by channel. Nothing is ticked in
// advance; every change is saved at once and can be taken back here at any time. Order messages are not part of it.
import { useEffect, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { formatTashkent, lang, t } from '../../../packages/ui/src/i18n';
import { Sheet } from './components';
import type { Api } from './account';

type Channel = { channel: 'push' | 'sms' | 'telegram' | 'email'; granted: boolean; outdated: boolean; grantedAt: string | null; revokedAt: string | null; offered: boolean; reachable: boolean };
type Marketing = { available: boolean; text: { version: number; uz: string; ru: string } | null; channels: Channel[] };
const names = { push: t('Ilova bildirishnomasi'), sms: t('SMS'), telegram: t('Telegram'), email: t('Email') };
const missing = { push: '', sms: t('Avval telefon raqamingizni tasdiqlang'), telegram: t('Avval Telegramni bogʻlang'), email: t('Avval emailni tasdiqlang') };

export function MarketingSheet({ api, onClose }: { api: Api; onClose: () => void }) {
  const [m, setM] = useState<Marketing | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(''); const [saved, setSaved] = useState('');
  const load = () => { setError(''); return api<{ marketing: Marketing }>('/customer/marketing').then(r => setM(r.marketing)).catch(e => setError(friendlyError(e))); };
  useEffect(() => { void load(); }, []);
  const change = async (c: Channel) => {
    setBusy(c.channel); setError(''); setSaved('');
    try {
      const granted = !c.granted;
      setM((await api<{ marketing: Marketing }>('/customer/marketing', { method: 'PUT', body: JSON.stringify({ channel: c.channel, granted, ...(granted ? { textVersion: m!.text!.version } : {}) }) })).marketing);
      setSaved(granted ? t('Rozilik saqlandi') : t('Reklama toʻxtatildi'));
    } catch (e) { const text = friendlyError(e); await load(); setError(text); } finally { setBusy(''); }
  };
  const note = (c: Channel) => c.granted ? t('{0} dan beri roziman', formatTashkent(new Date(c.grantedAt!))) : c.outdated ? t('Matn yangilandi — qayta tanlang') : !c.reachable ? missing[c.channel] : c.revokedAt ? t('{0} da toʻxtatilgan', formatTashkent(new Date(c.revokedAt))) : t('Oʻchiq');
  return <Sheet title={t('Reklama xabarlari')} onClose={onClose}>
    <div className="form-stack">
      {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}{!m && <><br /><button type="button" className="btn btn-sm btn-secondary" onClick={() => void load()}>{t('Qayta urinish')}</button></>}</div></div>}
      {!m && !error && <div className="skeleton" style={{ height: 120, borderRadius: 16 }} />}
      {m && <>
        {m.text ? <p className="t-body">{lang() === 'ru' ? m.text.ru : m.text.uz}</p> : <p className="t-body">{t('Doʻkon hozir reklama xabarlari yubormaydi.')}</p>}
        {m.channels.length > 0 && <div className="info-rows marketing-rows">{m.channels.map(c => <label key={c.channel} className="info-row as-btn toggle-row"><Icon name={c.channel === 'push' ? 'bell' : c.channel === 'sms' ? 'phone' : c.channel === 'telegram' ? 'send' : 'mail'} size={20} /><div><span>{names[c.channel]}</span><span className="t-caption">{note(c)}</span></div><input type="checkbox" checked={c.granted} disabled={!!busy || (!c.granted && (!c.reachable || !c.offered))} onChange={() => void change(c)} /></label>)}</div>}
        <p className="t-caption" role="status">{saved}</p>
        <p className="t-caption">{t('Buyurtma holati va yetkazish haqidagi xabarlar bunga bogʻliq emas — ular kelaveradi. Rozilikni istalgan payt shu yerda qaytarib olasiz.')}</p>
      </>}
    </div>
  </Sheet>;
}
