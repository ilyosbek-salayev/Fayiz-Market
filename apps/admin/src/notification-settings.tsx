import { useEffect, useState } from 'react';
import { Panel } from './components';
import { pushStatus } from './push-register';

export function NotificationSettings() {
  const [status, setStatus] = useState(pushStatus);
  useEffect(() => {
    const refresh = () => setStatus(pushStatus());
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', refresh);
    window.addEventListener('fayz-push-token', refresh);
    return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); window.removeEventListener('fayz-push-token', refresh); };
  }, []);
  if (status === 'unsupported') return null;
  const labels: Record<string, string> = {
    denied: 'Bildirishnomalar oʻchirilgan. Telefon sozlamalarida ruxsat bering.',
    unconfigured: 'Bu versiyada xabarlar ilova ochiq paytda keladi. Ilova yopiq paytda xabar olish hali yoqilmagan.',
    pending: 'Bildirishnomalar xizmati ulanmoqda. Internet aloqasini tekshiring.',
    ready: 'Bildirishnomalar yoqilgan. Telefonning quvvat tejash sozlamalari yetkazilishiga taʼsir qilishi mumkin.',
  };
  return <Panel title="Bildirishnomalar"><p>{labels[status] || labels.pending}</p><button type="button" className="btn btn-secondary" onClick={() => {
    (window as unknown as { FayzNative?: { openNotificationSettings?: () => void } }).FayzNative?.openNotificationSettings?.();
  }}>Telefon sozlamalarini ochish</button></Panel>;
}

// ------------------------------------------------------------------ installed PWA (iPhone «Fayz Admin»)
import { enableWebPush, testWebPush, webPushState, type WebPushState } from './pwa';
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const WEB_LABELS: Record<WebPushState, string> = {
  unsupported: '',
  install: 'iPhone’da bildirishnoma olish uchun avval Safari → «Ulashish» → «Bosh ekranga qoʻshish» orqali Fayz Admin’ni oʻrnating va uni bosh ekrandagi belgidan oching.',
  denied: 'Bildirishnomalar taqiqlangan. iPhone Sozlamalar → Bildirishnomalar → Fayz Admin boʻlimida ruxsat bering.',
  off: 'Yangi buyurtmalar haqida ilova yopiq paytda ham xabar olish uchun yoqing.',
  ready: 'Bildirishnomalar yoqilgan: yangi buyurtma kelganda shu qurilmaga xabar va belgi (badge) keladi.',
  unconfigured: 'Server bildirishnoma xizmati hali sozlanmagan. Administratorga xabar bering.',
};
export function WebPushSettings({ request }: { request: Request }) {
  const [state, setState] = useState<WebPushState>('unsupported');
  const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  useEffect(() => { void webPushState().then(setState); }, []);
  if (state === 'unsupported') return null;
  const enable = async () => { setBusy(true); setNote(''); try { setState(await enableWebPush(request)); } catch { setNote('Yoqib boʻlmadi. Internetni tekshirib qayta urinib koʻring.'); } finally { setBusy(false); } };
  const test = async () => { setBusy(true); setNote(''); try { const r = await testWebPush(request); setNote(r.sent ? 'Sinov xabari yuborildi — bir necha soniyada keladi.' : 'Bu qurilma roʻyxatda topilmadi. «Yoqish»ni qayta bosing.'); } catch { setNote('Sinov xabarini yuborib boʻlmadi.'); } finally { setBusy(false); } };
  return <Panel title="Bildirishnomalar (Fayz Admin ilovasi)"><p>{WEB_LABELS[state]}</p>
    {note && <p className="t-caption" role="status">{note}</p>}
    <div className="form-actions">
      {state === 'off' && <button type="button" className="btn btn-primary" disabled={busy} onClick={enable}>Bildirishnomalarni yoqish</button>}
      {state === 'ready' && <button type="button" className="btn btn-secondary" disabled={busy} onClick={test}>Sinov xabari (faqat menga)</button>}
    </div>
  </Panel>;
}
