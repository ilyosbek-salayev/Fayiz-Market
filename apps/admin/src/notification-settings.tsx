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
