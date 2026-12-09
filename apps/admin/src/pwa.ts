// Installed iPhone/desktop-browser Admin PWA (served by the production Worker at /admin-app/).
// Only active when the page runs under /admin-app/ — Android, Electron and local builds are untouched.
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

export const PWA = typeof location !== 'undefined' && location.pathname.startsWith('/admin-app/');
/** Native iPhone app (apps/ios, Admin target): same storage rules as the installed PWA, badge through the shell. */
export const IOS_SHELL = typeof window !== 'undefined' && (() => { try { return (window as unknown as { FayzNative?: { platform?: () => string } }).FayzNative?.platform?.() === 'ios'; } catch { return false; } })();
const PERSISTENT = PWA || IOS_SHELL;
const KEY = 'fayz_admin_token', PERSIST = 'fayz_admin_pwa_token';

/**
 * Admin session token. Browsers and the Android/desktop shells keep it per tab (sessionStorage, as before); the
 * installed PWA also keeps it in localStorage so the owner is not signed out each time iOS closes the app.
 * The server still decides validity (7-day sessions, sign-out, deactivation).
 */
export const adminToken = {
  get(): string {
    const now = sessionStorage.getItem(KEY); if (now) return now;
    if (!PERSISTENT) return '';
    try { const kept = localStorage.getItem(PERSIST); if (kept) { sessionStorage.setItem(KEY, kept); return kept; } } catch { /* storage blocked */ }
    return '';
  },
  set(token: string) { sessionStorage.setItem(KEY, token); if (PERSISTENT) try { localStorage.setItem(PERSIST, token); } catch { /* storage full */ } },
  /** Sign-out, expired session or lock: forget the token and every per-account trace kept on this device. */
  clear() {
    sessionStorage.removeItem(KEY);
    try { localStorage.removeItem(PERSIST); Object.keys(localStorage).filter(k => k.startsWith('fayz_notice_seen')).forEach(k => localStorage.removeItem(k)); } catch { /* ignore */ }
    if (PERSISTENT) setBadge(0);
    if (PWA) void unsubscribeWebPush();
  },
};

const base = () => (PWA ? '/admin-app/' : './');

/** Service worker: offline shell + Web Push. Network-first HTML, so a new deploy shows on the next open — never a forced reload. */
export function registerServiceWorker() {
  if (!PWA || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register(`${base()}sw.js`, { scope: base(), updateViaCache: 'none' }).then(reg => {
    // Check for a newer interface whenever the app comes back to the foreground.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void reg.update().catch(() => undefined); });
  }).catch(() => undefined);
  navigator.serviceWorker.addEventListener('message', e => {
    const data = e.data as { type?: string; orderId?: number } | null;
    if (data?.type === 'open-order' && data.orderId) window.dispatchEvent(new CustomEvent('fayz-open-order', { detail: data.orderId }));
  });
}

/** `/admin-app/index.html?order=12` (opened from a notification while the app was closed). Read once. */
export function pendingUrlOrder(): number {
  if (!PWA) return 0;
  const params = new URLSearchParams(location.search); const id = Number(params.get('order'));
  if (!Number.isSafeInteger(id) || id < 1) return 0;
  params.delete('order'); history.replaceState(history.state, '', `${location.pathname}${params.size ? `?${params}` : ''}${location.hash}`);
  return id;
}

export function setBadge(n: number) {
  try { const native = (window as unknown as { FayzNative?: { setBadge?: (n: number) => void } }).FayzNative; if (native?.setBadge) { native.setBadge(n); return; } } catch { /* old shell */ }
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try { if (n > 0) void nav.setAppBadge?.(n).catch(() => undefined); else void nav.clearAppBadge?.().catch(() => undefined); } catch { /* unsupported */ }
}

// ------------------------------------------------------------------ Web Push
export type WebPushState = 'unsupported' | 'install' | 'denied' | 'off' | 'ready' | 'unconfigured';
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

export async function webPushState(): Promise<WebPushState> {
  if (!PWA) return 'unsupported';
  if (isIos() && !standalone()) return 'install'; // iOS allows Web Push only for apps added to the Home Screen
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const reg = await navigator.serviceWorker.getRegistration(base());
  return (await reg?.pushManager.getSubscription()) ? 'ready' : 'off';
}

async function sendSubscription(request: Request, sub: PushSubscription) {
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await request('/admin/web-push', { method: 'POST', body: JSON.stringify({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }) });
}

/** Button press («Bildirishnomalarni yoqish»): iOS asks for permission only from a user gesture. */
export async function enableWebPush(request: Request): Promise<WebPushState> {
  const state = await webPushState(); if (state === 'unsupported' || state === 'install') return state;
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') return Notification.permission === 'denied' ? 'denied' : 'off';
  let publicKey = '';
  try { publicKey = (await request<{ publicKey: string }>('/admin/web-push/key')).publicKey; } catch { return 'unconfigured'; }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options.applicationServerKey && btoaKey(sub.options.applicationServerKey) !== publicKey) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await sendSubscription(request, sub);
  return 'ready';
}
const btoaKey = (k: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(k))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** After every sign-in: bind this phone's existing subscription to the new session (no prompt). */
export async function resyncWebPush(request: Request) {
  if ((await webPushState()) === 'ready' || (PWA && 'Notification' in window && Notification.permission === 'granted')) await enableWebPush(request).catch(() => undefined);
}

async function unsubscribeWebPush() {
  try { const reg = await navigator.serviceWorker?.getRegistration(base()); await (await reg?.pushManager.getSubscription())?.unsubscribe(); } catch { /* offline */ }
}

/** Owner check from Settings: a push to this person's own devices only. */
export const testWebPush = (request: Request) => request<{ sent: number }>('/admin/web-push/test', { method: 'POST' });
