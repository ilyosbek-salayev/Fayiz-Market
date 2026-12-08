// Standard Web Push for the installed Admin PWA (iPhone Safari «Add to Home Screen», desktop browsers).
// Separate from the Android FCM path: subscriptions live in push_tokens with platform='webpush' (token = JSON
// {endpoint,p256dh,auth}); FCM never selects them and this module never selects FCM tokens.
//   • VAPID (RFC 8292, ES256) — the private key exists only in the Worker secret WEB_PUSH_VAPID_JWK
//   • payload encryption aes128gcm (RFC 8291) with WebCrypto
//   • endpoints only on known push services (no request forgery to arbitrary hosts)
import { z } from 'zod';
import type { App, Bindings } from './lib';
import { fail, parse, sha256 } from './lib';

type Audience = 'staff' | 'courier';
export type WebPushNotice = { kind: string; title: string; body: string; orderId?: number | null };
type Sub = { endpoint: string; p256dh: string; auth: string };

const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
const enc = { encode: (t: string): Bytes => new TextEncoder().encode(t) as Bytes };
type Bytes = Uint8Array<ArrayBuffer>;
export const b64u = (bytes: ArrayBuffer | Bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64u = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const concat = (...parts: Bytes[]): Bytes => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** A push endpoint we may call: https on a known push service, or the local mock in development. */
export function allowedEndpoint(env: Bindings, endpoint: string): boolean {
  let u: URL; try { u = new URL(endpoint); } catch { return false; }
  const dev = env.ENVIRONMENT === 'development' && env.DEV_MOCK_PROVIDERS;
  if (dev && endpoint.startsWith(env.DEV_MOCK_PROVIDERS!.replace(/\/+$/, '') + '/')) return true;
  return u.protocol === 'https:' && !u.username && !u.password && PUSH_HOSTS.some(rule => rule.test(u.hostname));
}

function vapidJwk(env: Bindings): JsonWebKey | null {
  try { const k = JSON.parse(env.WEB_PUSH_VAPID_JWK || '') as JsonWebKey; return k.kty === 'EC' && k.crv === 'P-256' && k.d && k.x && k.y ? k : null; } catch { return null; }
}
/** Application server key for PushManager.subscribe (uncompressed P-256 point, base64url). */
export function vapidPublicKey(env: Bindings): string | null {
  const k = vapidJwk(env); return k ? b64u(concat(new Uint8Array([4]), fromB64u(k.x!), fromB64u(k.y!))) : null;
}

async function vapidHeader(env: Bindings, endpoint: string): Promise<string> {
  const jwk = vapidJwk(env)!;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.PUBLIC_BASE_URL.replace(/\/+$/, '') })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`)); // raw r||s = JWS ES256
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${vapidPublicKey(env)}`;
}

const hkdf = async (salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> =>
  new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bytes * 8));

/** RFC 8291 «aes128gcm» body for one subscription (single record). */
export async function encryptPayload(payload: Bytes, p256dh: string, authSecret: string, salt: Bytes = crypto.getRandomValues(new Uint8Array(16))): Promise<Bytes> {
  const uaPublic = fromB64u(p256dh), auth = fromB64u(authSecret);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as EcdhKeyDeriveParams, local.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt); new DataView(header.buffer).setUint32(16, 4096); header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

/** Subscriptions of signed-in staff (or one courier), same rules as the FCM targets. */
function webTargets(env: Bindings, audience: Audience, recipientId: number | null) {
  const live = 'JOIN sessions s ON s.token_hash=p.session_hash AND s.expires_at > CURRENT_TIMESTAMP';
  return audience === 'staff'
    ? env.DB.prepare(`SELECT p.token, p.principal_id AS adminId FROM push_tokens p JOIN admins a ON a.id=p.principal_id ${live} WHERE p.platform='webpush' AND p.audience='staff' AND a.active=1 AND a.role IN ('owner','manager') AND p.failures<5`)
    : env.DB.prepare(`SELECT p.token, p.principal_id AS adminId FROM push_tokens p JOIN admins a ON a.id=p.principal_id ${live} WHERE p.platform='webpush' AND p.audience='courier' AND p.principal_id=? AND a.active=1 AND a.role='courier' AND p.failures<5`).bind(recipientId);
}

async function unreadFor(env: Bindings, adminId: number): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders o WHERE o.status='new' AND NOT EXISTS (SELECT 1 FROM order_views v WHERE v.admin_id=? AND v.order_id=o.id)").bind(adminId).first<{ n: number }>();
  return r?.n || 0;
}

/** One push per (notification, device) — shares push_deliveries with FCM; dead subscriptions (404/410) are removed. */
export async function webPushTo(env: Bindings, audience: Audience, recipientId: number | null, notice: WebPushNotice, notificationId: number | null, only?: { adminId: number }) {
  if (!vapidJwk(env)) return { sent: 0 };
  let rows = (await webTargets(env, audience, recipientId).all<{ token: string; adminId: number }>()).results;
  if (only) rows = rows.filter(r => r.adminId === only.adminId);
  let sent = 0;
  const badges = new Map<number, number>();
  for (const row of rows) {
    let sub: Sub; try { sub = JSON.parse(row.token); } catch { continue; }
    if (!allowedEndpoint(env, sub.endpoint)) continue;
    const tokenHash = await sha256(sub.endpoint);
    if (notificationId != null) {
      const claimed = await env.DB.prepare('INSERT INTO push_deliveries(notification_id,token_hash) VALUES(?,?) ON CONFLICT DO NOTHING').bind(notificationId, tokenHash).run();
      if (!claimed.meta.changes) continue;
    }
    if (!badges.has(row.adminId)) badges.set(row.adminId, audience === 'staff' ? await unreadFor(env, row.adminId) : 0);
    const message = { kind: notice.kind, title: notice.title, body: notice.body, orderId: notice.orderId ?? null, notificationId, badge: badges.get(row.adminId), url: notice.orderId ? `/admin-app/index.html?order=${notice.orderId}` : '/admin-app/index.html' };
    let res: Response | null = null;
    try {
      const body = await encryptPayload(enc.encode(JSON.stringify(message)), sub.p256dh, sub.auth);
      res = await fetch(sub.endpoint, { method: 'POST', headers: { Authorization: await vapidHeader(env, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high', ...(notice.orderId ? { Topic: `order${notice.orderId}` } : {}) }, body });
    } catch { res = null; }
    const status = res?.ok ? 'sent' : res && [404, 410].includes(res.status) ? 'invalid' : 'failed';
    if (notificationId != null) await env.DB.prepare('UPDATE push_deliveries SET status=?,attempts=attempts+1,updated_at=CURRENT_TIMESTAMP WHERE notification_id=? AND token_hash=?').bind(status, notificationId, tokenHash).run();
    if (res?.ok) { sent++; await env.DB.prepare('UPDATE push_tokens SET failures=0,last_seen_at=CURRENT_TIMESTAMP WHERE token=?').bind(row.token).run(); }
    else if (status === 'invalid') await env.DB.prepare('DELETE FROM push_tokens WHERE token=?').bind(row.token).run();
    else await env.DB.prepare('UPDATE push_tokens SET failures=failures+1 WHERE token=?').bind(row.token).run();
  }
  return { sent };
}

const subscription = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/) }).strict(),
}).strict();

export function registerWebPush(app: App) {
  app.get('/admin/web-push/key', c => {
    const publicKey = vapidPublicKey(c.env);
    if (!publicKey) fail(503, 'WEB_PUSH_NOT_CONFIGURED', 'Bildirishnoma xizmati hali sozlanmagan');
    c.header('Cache-Control', 'no-store');
    return c.json({ publicKey });
  });
  app.post('/admin/web-push', async c => {
    const me = c.get('admin');
    const input = await parse(c, subscription);
    if (!allowedEndpoint(c.env, input.endpoint)) fail(400, 'PUSH_ENDPOINT', 'Bildirishnoma manzili qabul qilinmadi');
    if (fromB64u(input.keys.p256dh).length !== 65 || fromB64u(input.keys.auth).length !== 16) fail(400, 'PUSH_KEYS', 'Bildirishnoma kalitlari notoʻgʻri');
    const token = JSON.stringify({ endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth });
    const session = await sha256(c.req.header('Authorization')!.slice(7));
    const audience = me.role === 'courier' ? 'courier' : 'staff';
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM push_tokens WHERE platform='webpush' AND json_extract(token,'$.endpoint')=?").bind(input.endpoint),
      c.env.DB.prepare("INSERT INTO push_tokens(token,platform,audience,principal_id,session_hash) VALUES(?,'webpush',?,?,?)").bind(token, audience, me.id, session),
      // at most 10 browsers/phones per person: the oldest subscription goes first
      c.env.DB.prepare("DELETE FROM push_tokens WHERE platform='webpush' AND principal_id=? AND token NOT IN (SELECT token FROM push_tokens WHERE platform='webpush' AND principal_id=? ORDER BY last_seen_at DESC, created_at DESC LIMIT 10)").bind(me.id, me.id),
    ]);
    return c.json({ ok: true }, 201);
  });
  app.delete('/admin/web-push', async c => {
    const { endpoint } = await parse(c, z.object({ endpoint: z.string().url().max(1000) }).strict());
    await c.env.DB.prepare("DELETE FROM push_tokens WHERE platform='webpush' AND principal_id=? AND json_extract(token,'$.endpoint')=?").bind(c.get('admin').id, endpoint).run();
    return c.json({ ok: true });
  });
  /** «Sinov bildirishnomasi»: only to the caller's own devices — never to other people. */
  app.post('/admin/web-push/test', async c => {
    const me = c.get('admin');
    const r = await webPushTo(c.env, me.role === 'courier' ? 'courier' : 'staff', me.id, { kind: 'test', title: 'Fayz Admin', body: 'Sinov bildirishnomasi: bildirishnomalar ishlayapti.' }, null, { adminId: me.id });
    return c.json({ ok: true, sent: r.sent });
  });
}
