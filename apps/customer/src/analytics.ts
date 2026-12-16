// First-party, pseudonymous usage statistics (docs/ANALYTICS_PRIVACY.md). Only whitelisted business events are sent,
// in small batches; never keystrokes, form values, phone numbers, addresses or free text other than a search word
// (the server reduces it further). Ids are random values kept on this device. Opt-out: Profil → «Anonim statistika».
// Every failure is swallowed: statistics must never slow down or break shopping.

export type AnalyticsEvent = 'app_open' | 'session_start' | 'session_end' | 'screen_view' | 'catalog_view' | 'category_view' | 'product_view' | 'search' | 'search_no_results' | 'button_click' | 'banner_click' | 'add_to_cart' | 'remove_from_cart' | 'checkout_start' | 'registration_completed' | 'login_success' | 'logout' | 'about_us_view' | 'telegram_click' | 'instagram_click';
type Props = { screen?: string; target?: string; banner?: number; productId?: number; categoryId?: number; term?: string };
type Queued = Props & { seq: number; name: AnalyticsEvent };
type Session = { id: string; seq: number; last: number; started: boolean; source: string; campaign: string };

const OFF = 'fayz_analytics_off', VID = 'fayz_an_vid', SID = 'fayz_an_session';
const IDLE_MS = 30 * 60_000, FLUSH_MS = 20_000, NEXT_FLUSH_MS = 60_000 /* every batch writes about seven rows of D1 */, HEARTBEAT_MS = 120_000 /* «hozir ilovada» counts the last 3 minutes */, MAX_QUEUE = 200;
let base = '', remoteOn = true, queue: Queued[] = [], busy = false, lastSent = 0, timer: ReturnType<typeof setTimeout> | undefined;

const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const randomId = () => { const b = new Uint8Array(16); crypto.getRandomValues(b); return Array.from(b, x => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[x & 63]).join('') + 'fz'; };
export const analyticsOptedOut = () => store.get(OFF) === '1';
const active = () => !!base && remoteOn && !analyticsOptedOut();

function platform(): { platform: string; os: string } {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const os = /Android/.test(ua) ? 'android' : ios ? 'ios' : 'other';
  if (location.protocol === 'fayzapp:') return { platform: 'ios_app', os };
  if (location.pathname.startsWith('/__app/') && window.FayzNative) return { platform: 'android', os };
  const standalone = (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
  if (location.pathname.startsWith('/app/') && ios && standalone) return { platform: 'ios_pwa', os };
  return { platform: 'browser', os };
}
/** Where this visit came from: UTM tags or the referring site. Nothing known → 'direct' (opened directly). */
function attribution(): { source: string; campaign: string } {
  const q = new URLSearchParams(location.search), utm = (q.get('utm_source') || '').toLowerCase(), campaign = (q.get('utm_campaign') || '').slice(0, 60);
  const pick = (v: string) => /telegram|^tg$|t\.me/.test(v) ? 'telegram' : /instagram|^ig$/.test(v) ? 'instagram' : /facebook|^fb$/.test(v) ? 'facebook' : /google/.test(v) ? 'google' : '';
  if (utm) return { source: pick(utm) || 'utm', campaign };
  let host = ''; try { host = document.referrer ? new URL(document.referrer).hostname : ''; } catch { host = ''; }
  if (!host || host === location.hostname) return { source: 'direct', campaign: '' };
  return { source: pick(host) || 'unknown', campaign: '' };
}
const visitor = () => { let v = store.get(VID); if (!v || !/^[A-Za-z0-9_-]{16,40}$/.test(v)) { v = randomId(); store.set(VID, v); } return v; };
let firstSessionOfLoad = true;
function session(now = Date.now()): Session {
  let s = readSession();
  if (!s || now - s.last > IDLE_MS) {
    queue = []; // events of an expired visit (e.g. queued offline) are not moved into the new one
    const a = firstSessionOfLoad ? attribution() : { source: 'direct', campaign: '' };
    s = { id: randomId(), seq: 0, last: now, started: false, ...a };
    firstSessionOfLoad = false;
    store.set(SID, JSON.stringify(s));
    enqueue('session_start', {}, s);
  }
  return s;
}
function enqueue(name: AnalyticsEvent, props: Props, s: Session) {
  s.seq += 1; s.last = Date.now(); store.set(SID, JSON.stringify(s));
  queue.push({ seq: s.seq, name, ...props });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
}

/** Records one business event. Cheap and synchronous; delivery happens later in a batch. */
export function track(name: AnalyticsEvent, props: Props = {}) {
  if (!active()) return;
  try {
    const s = session();
    enqueue(name, props, s);
    if (queue.length >= 15) void flush(); else schedule();
  } catch { /* never break the app */ }
}
/** Random id of the current visit, sent with an order so the funnel can use the server-confirmed order. */
export const analyticsSessionId = (): string | undefined => { if (!active()) return undefined; try { return session().id; } catch { return undefined; } };

function schedule() { if (!timer) timer = setTimeout(() => { timer = undefined; void flush(); }, lastSent ? NEXT_FLUSH_MS : FLUSH_MS); }

async function flush(end = false, beacon = false) {
  // The closing beacon is sent even while a request is in flight: the server drops repeated events by sequence number.
  if (!active() || (busy && !beacon)) return;
  const s = session();
  if (!queue.length && !end && Date.now() - lastSent < HEARTBEAT_MS - 5000) return;
  const events = queue.slice(0, 40), p = platform();
  const body = JSON.stringify({ session: { id: s.id, visitor: visitor(), start: !s.started, end, ...p, appVersion: String(import.meta.env.VITE_APP_VERSION || ''), build: String(import.meta.env.VITE_BUILD_REV || ''), source: s.source, campaign: s.campaign }, events });
  const done = () => { queue = queue.filter(e => !events.includes(e)); const cur = readSession(); if (cur?.id === s.id) store.set(SID, JSON.stringify({ ...cur, started: true })); lastSent = Date.now(); };
  if (beacon && navigator.sendBeacon && location.protocol.startsWith('http')) {
    if (navigator.sendBeacon(base + '/analytics/events', new Blob([body], { type: 'text/plain' }))) done();
    return;
  }
  busy = true;
  try {
    const r = await fetch(base + '/analytics/events', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'application/json' } });
    // 2xx: delivered. 4xx (except 429): the batch is invalid and is dropped instead of being retried forever.
    const restart = r.status === 200 && (await r.json().catch(() => ({})) as { restart?: boolean }).restart;
    if (restart) { const cur = readSession(); if (cur?.id === s.id) store.set(SID, JSON.stringify({ ...cur, started: false })); }
    else if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429)) done();
  } catch { /* offline: keep the queue, retry on the next flush */ } finally { busy = false; }
  if (queue.length) schedule();
}
const readSession = (): Session | null => { try { return JSON.parse(store.get(SID) || 'null'); } catch { return null; } };

/** Starts the module once: app_open, heartbeat while visible, best-effort session end when the app is hidden. */
export function initAnalytics(apiBase: string) {
  base = apiBase;
  if (!active()) return;
  track('app_open');
  setInterval(() => { if (document.visibilityState === 'visible') void flush(); }, HEARTBEAT_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { track('session_end'); void flush(true, true); }
    else void flush();
  });
}
/** Server switch (storefront features.analytics === false turns statistics off for everyone). */
export function setAnalyticsRemote(enabled: boolean) { remoteOn = enabled; if (!enabled) queue = []; }
export function setAnalyticsOptOut(off: boolean) { store.set(OFF, off ? '1' : '0'); if (off) queue = []; }
