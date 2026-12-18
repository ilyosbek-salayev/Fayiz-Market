// «Order accepted» on this browser (Firebase Web Push), customer site /app/ only; the Android and desktop shells have their own path.
// Firebase is loaded when it is needed, never at start. The site's own service worker shows the messages (public/sw.js).
import { t } from '../../../packages/ui/src/i18n';
import { firebaseConfig, VAPID_PUBLIC_KEY } from './firebase-config';

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;
/** 'install' = iPhone/iPad in Safari: Apple allows Web Push only to a site on the Home Screen. */
export type Support = 'ok' | 'install' | 'none';
export type PushState = 'off' | 'on' | 'denied';
const KEY = 'fayz_web_push', DAY = 24 * 3600_000;
type Saved = { token: string; at: number };
const saved = (): Saved | null => { try { const s = JSON.parse(localStorage.getItem(KEY) || '') as Saved; return s?.token ? s : null; } catch { return null; } };

export function webPushSupport(): Support {
  if (!import.meta.env.VITE_SITE || !location.pathname.startsWith('/app/') || !('serviceWorker' in navigator)) return 'none';
  if ('PushManager' in window && 'Notification' in window && 'indexedDB' in window) return 'ok';
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'install' : 'none';
}
export const webPushState = (): PushState => (webPushSupport() !== 'ok' || Notification.permission === 'default' ? 'off' : Notification.permission === 'denied' ? 'denied' : saved() ? 'on' : 'off');

async function currentToken(): Promise<string> {
  if (!import.meta.env.VITE_SITE) return '';
  const [{ initializeApp, getApps }, { getMessaging, getToken }] = await Promise.all([import('firebase/app'), import('firebase/messaging')]);
  // The one worker of /app/. Without a registration the SDK would register a second one, so nothing is asked from it then.
  const registration = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error(t('Brauzer bildirishnomani yoqa olmadi. Sahifani yangilab, qayta urinib koʻring.'))), 10_000))]);
  return getToken(getMessaging(getApps()[0] ?? initializeApp(firebaseConfig)), { serviceWorkerRegistration: registration, ...(VAPID_PUBLIC_KEY ? { vapidKey: VAPID_PUBLIC_KEY } : {}) });
}
let revision = 0, cleanup = Promise.resolve();
async function register(api: Api, expected = revision) {
  await cleanup;
  if (expected !== revision) return;
  const before = saved(), token = await currentToken(); if (!token) throw new Error(t('Brauzer bildirishnomani yoqa olmadi. Sahifani yangilab, qayta urinib koʻring.'));
  if (expected !== revision) return;
  await api('/customer/web-push', { method: 'POST', body: JSON.stringify({ token, ...(before && before.token !== token ? { previousToken: before.token } : {}) }) });
  if (expected !== revision) return;
  localStorage.setItem(KEY, JSON.stringify({ token, at: Date.now() }));
}

/** Call it straight from the click: the browser asks for the permission only for a touch of the customer. */
export async function enableWebPush(api: Api): Promise<PushState> {
  const expected = revision;
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return answer === 'denied' ? 'denied' : 'off';
  if (expected !== revision) return 'off';
  try { await register(api, expected); return expected === revision ? 'on' : 'off'; } catch (e) { if (expected === revision) await forgetWebPush(); throw e; }
}
/** Ends the subscription of this browser, also without a network: an ended one is refused by the push service. */
export async function forgetWebPush(): Promise<void> {
  revision++;
  localStorage.removeItem(KEY);
  if (webPushSupport() !== 'ok') return;
  cleanup = cleanup.then(async () => {
    try {
      const registration = await navigator.serviceWorker.getRegistration('/app/');
      if (!registration) return;
      await Promise.allSettled([
        registration.pushManager.getSubscription().then(subscription => subscription?.unsubscribe()),
        registration.getNotifications?.().then(items => items.forEach(item => item.close())),
      ]);
    } catch { /* nothing to end */ }
  });
  await cleanup;
}
export async function disableWebPush(api: Api): Promise<void> {
  const s = saved(); await forgetWebPush();
  if (s) await api('/customer/web-push', { method: 'DELETE', body: JSON.stringify({ token: s.token }) }).catch(() => undefined); // the server drops a dead token by itself
}
/** Tokens change: once a day the server is told the current one. A permission taken back in the browser ends the subscription. */
export async function refreshWebPush(api: Api): Promise<void> {
  const s = saved(); if (!s) return;
  if (webPushSupport() !== 'ok' || Notification.permission !== 'granted') return disableWebPush(api);
  if (Date.now() - s.at > DAY) await register(api).catch(() => undefined);
}
