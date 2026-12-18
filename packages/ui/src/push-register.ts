// Android push (FCM) registration from the admin and customer web apps. The Android shell (1.2.4+) exposes
// FayzNative.pushToken() when the build carries a Firebase configuration; otherwise this does nothing.
// The server binds the token to the current sign-in: «Hisobdan chiqish» (or an expired session) ends pushes to
// this device without any extra call from the phone.
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type Shell = { pushBinding?: (binding: string) => void; pushToken?: () => string; pushPreviousToken?: () => string; pushRegistered?: (token: string) => void; pushStatus?: () => string; pushSignedIn?: (on: boolean) => void; pendingOrder?: () => string; acknowledgeOrder?: (id: string) => void };
const shell = () => (window as unknown as { FayzNative?: Shell }).FayzNative;

export function pushStatus(): string { try { return shell()?.pushStatus?.() || 'unsupported'; } catch { return 'unsupported'; } }
export function nativePushSignedIn(on: boolean) { try { shell()?.pushSignedIn?.(on); } catch { /* older shell */ } }
export function pendingNativeOrder(): number { try { return Number(shell()?.pendingOrder?.()) || 0; } catch { return 0; } }
export function acknowledgeNativeOrder(id: number) { try { shell()?.acknowledgeOrder?.(String(id)); } catch { /* older shell */ } }

export function registerNativePush(request: Request, audience: 'admin' | 'customer' = 'admin'): () => void {
  let last = '', stopped = false;
  if (audience === 'admin') nativePushSignedIn(true);
  const send = (token: string) => {
    if (stopped || !token || token === last) return;
    last = token;
    const previousToken = shell()?.pushPreviousToken?.() || undefined;
    void request<{binding?: string}>('/' + audience + '/push-token', { method: 'POST', body: JSON.stringify({ token, platform: 'android', previousToken }) }).then(result => {
      if (stopped || last !== token) return;
      if (audience === 'customer') {
        if (!result.binding) { last = ''; return; }
        shell()?.pushBinding?.(result.binding);
      }
      shell()?.pushRegistered?.(token);
    }).catch(() => { if (last === token) last = ''; });
  };
  const retry = () => { try { send(shell()?.pushToken?.() || ''); } catch { /* old shell */ } };
  retry();
  // The shell fires this when Firebase issues a new token (first start, token rotation).
  const refreshed = (e: Event) => send(String((e as CustomEvent).detail || ''));
  window.addEventListener('fayz-push-token', refreshed);
  window.addEventListener('online', retry);
  window.addEventListener('focus', retry);
  const timer = window.setInterval(retry, 30_000);
  // Locking the UI is not a logout. Only explicit logout clears the native signed-in gate.
  return () => { stopped = true; window.clearInterval(timer); window.removeEventListener('fayz-push-token', refreshed); window.removeEventListener('online', retry); window.removeEventListener('focus', retry); };
}
