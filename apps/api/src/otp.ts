// One-time SMS codes. Codes are 6 random digits, valid for 5 minutes, at most 5 guesses each; a new code ends the earlier ones
// (trigger in 0016). Only a keyed HMAC is stored: six digits behind a plain hash could be guessed from a copy of the database. Sending goes through a real provider (Eskiz.uz) configured with Cloudflare
// secrets; without one the API answers 503 instead of pretending a code was sent.
import type { Bindings } from './lib';
import { isDevelopment, providerBase } from './lib';
import { liveFlag } from './live';
import { masterKey } from './secrets';

export const OTP_TTL_SECONDS = 300;
export const OTP_MAX_ATTEMPTS = 5;

export function generateCode(): string {
  let n: number; do n = crypto.getRandomValues(new Uint32Array(1))[0]; while (n >= 4_294_000_000); // no value is more likely than another
  return String(n % 1_000_000).padStart(6, '0');
}
const bytes = new TextEncoder();
const hmac = async (key: Uint8Array<ArrayBuffer>, text: string) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), bytes.encode(text)));
/** The key lives in a Cloudflare secret, never in D1. Without it no code can be issued outside local development. */
async function codeKey(env: Bindings) {
  const key = masterKey(env) ?? (isDevelopment(env) ? bytes.encode('local-development-only') : null);
  if (!key) throw new Error('OTP_KEY_MISSING');
  return hmac(new Uint8Array(key), 'fayz-otp-v1'); // its own key: never the one that seals credentials
}
export const otpKeyReady = (env: Bindings) => !!masterKey(env) || isDevelopment(env);
/** Bound to the number (or address), the purpose and a random salt. */
export const hashCode = async (env: Bindings, code: string, to: string, purpose: string, salt: string) => Array.from(await hmac(await codeKey(env), `${salt}:${purpose}:${to}:${code}`)).map(x => x.toString(16).padStart(2, '0')).join('');

export type SmsStatus = { configured: boolean; provider: string; devEcho: boolean };
export function smsStatus(env: Bindings): SmsStatus {
  const provider = (env.SMS_PROVIDER || '').toLowerCase();
  const configured = provider === 'eskiz' && !!env.ESKIZ_EMAIL && !!env.ESKIZ_PASSWORD;
  return { configured, provider: provider || 'none', devEcho: isDevelopment(env) && env.OTP_DEV_ECHO === '1' };
}

/**
 * May SMS codes be asked for right now? Local development shows the code or uses a mock. Anywhere else a real message costs money,
 * so besides the Eskiz account it needs the flag `sms_otp`.
 */
export async function smsReady(env: Bindings) {
  const s = smsStatus(env);
  return s.devEcho || (s.configured && otpKeyReady(env) && (isDevelopment(env) || await liveFlag(env, 'sms_otp')));
}

let eskizToken: { value: string; until: number } | null = null;
async function eskizLogin(env: Bindings): Promise<string> {
  if (eskizToken && eskizToken.until > Date.now()) return eskizToken.value;
  const form = new FormData(); form.set('email', env.ESKIZ_EMAIL!); form.set('password', env.ESKIZ_PASSWORD!);
  const res = await fetch(`${providerBase(env, 'eskiz', 'https://notify.eskiz.uz')}/api/auth/login`, { method: 'POST', body: form });
  const data = await res.json<any>().catch(() => ({}));
  const token = data?.data?.token;
  if (!res.ok || !token) throw new Error(`SMS provider login failed (${res.status})`);
  eskizToken = { value: token, until: Date.now() + 20 * 24 * 3600 * 1000 };
  return token;
}

/** Sends an SMS through the configured provider. Throws when it is not configured or the provider refuses. */
export async function sendSms(env: Bindings, phone: string, text: string): Promise<void> {
  const status = smsStatus(env);
  if (!status.configured) throw new Error('SMS_NOT_CONFIGURED');
  const token = await eskizLogin(env);
  const form = new FormData(); form.set('mobile_phone', phone.replace(/^\+/, '')); form.set('message', text); form.set('from', env.ESKIZ_FROM || '4546');
  const res = await fetch(`${providerBase(env, 'eskiz', 'https://notify.eskiz.uz')}/api/message/sms/send`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  if (res.status === 401) eskizToken = null;
  if (!res.ok) throw new Error(`SMS provider refused (${res.status})`);
}

/** Connection test for the integrations screen: only authenticates, sends nothing. */
export async function testSms(env: Bindings): Promise<string> {
  if (!smsStatus(env).configured) return 'Sozlanmagan';
  eskizToken = null; await eskizLogin(env); return 'Eskiz hisobiga ulanish muvaffaqiyatli';
}
