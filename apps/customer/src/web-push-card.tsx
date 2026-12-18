import { useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { t } from '../../../packages/ui/src/i18n';
import { friendlyError } from '../../../packages/ui/src/format';
import { disableWebPush, enableWebPush, webPushState, webPushSupport, type PushState } from './web-push';

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
/** Top of «Bildirishnomalar» on the customer site. The browser's question appears only after the touch on «Yoqish». */
export function WebPushCard({ api, signedIn, onSignIn }: { api: Api; signedIn: boolean; onSignIn: () => void }) {
  const support = webPushSupport(), [state, setState] = useState<PushState>(webPushState), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (support === 'none') return null;
  const run = (job: () => Promise<PushState>) => { setBusy(true); setError(''); void job().then(setState, e => { setState(webPushState()); setError(friendlyError(e)); }).finally(() => setBusy(false)); };
  const text = support === 'install' ? t('iPhone’da avval saytni bosh ekranga qoʻshing: Ulashish → «Bosh ekranga qoʻshish». Keyin shu belgidan ochib, yoqing.')
    : state === 'denied' ? t('Bu sayt uchun bildirishnomalar taqiqlangan. Brauzer sozlamalarida ruxsat bering, keyin sahifani qayta oching.')
    : state === 'on' ? t('Doʻkon buyurtmangizni qabul qilganda shu qurilmaga xabar keladi.')
    : signedIn ? t('Doʻkon buyurtmangizni qabul qilganda xabar olasiz. Reklama yuborilmaydi.') : t('Xabar olish uchun avval hisobingizga kiring.');
  return <section className="panel web-push" aria-label={t('Qurilmaga bildirishnoma')}>
    <div className="web-push-row"><Icon name="bell" size={22} /><div><strong>{state === 'on' ? t('Bildirishnomalar yoqilgan') : t('Buyurtma xabarlari')}</strong><span className="t-caption">{text}</span></div></div>
    {error && <p className="field-error" role="alert">{error}</p>}
    {support === 'ok' && state !== 'denied' && (!signedIn ? <button type="button" className="btn btn-secondary btn-block" onClick={onSignIn}>{t('Kirish')}</button>
      : state === 'on' ? <button type="button" className="btn btn-secondary btn-block" disabled={busy} onClick={() => run(async () => { await disableWebPush(api); return webPushState(); })}>{busy ? <span className="spinner" /> : t('Oʻchirib qoʻyish')}</button>
      : <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => run(() => enableWebPush(api))}>{busy ? <span className="spinner" /> : t('Yoqish')}</button>)}
  </section>;
}
