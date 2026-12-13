// Security foundations for staff 2FA and owner recovery (V2.0 Phase 02, docs/v2/SECURITY_FOUNDATIONS.md).
// NOT wired to any route yet: the `admin_2fa` feature is not ready (features.ts), so nothing here changes how anyone
// signs in today. WebCrypto only — no new dependency.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Uint8Array {
  const clean = text.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0, value = 0; const out: number[] = [];
  for (const char of clean) {
    const index = B32.indexOf(char);
    if (index < 0) throw new Error('INVALID_BASE32');
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

/** New random TOTP secret (160 bits, base32) for an authenticator app. */
export const newTotpSecret = () => base32Encode(crypto.getRandomValues(new Uint8Array(20)));

/** RFC 6238 TOTP (HMAC-SHA-1, 30 s step) — the variant every authenticator app supports. */
export async function totp(secret: Uint8Array<ArrayBuffer> | Uint8Array, unixSeconds: number, digits = 6, step = 30): Promise<string> {
  const counter = Math.floor(unixSeconds / step);
  const message = new Uint8Array(8);
  new DataView(message.buffer).setUint32(0, Math.floor(counter / 2 ** 32));
  new DataView(message.buffer).setUint32(4, counter >>> 0);
  const key = await crypto.subtle.importKey('raw', new Uint8Array(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, message));
  const offset = mac[mac.length - 1] & 15;
  const code = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(code % 10 ** digits).padStart(digits, '0');
}

/**
 * Verifies a 6-digit code within ±`window` steps. Returns the matched step so the caller can store it and refuse
 * the same code twice (replay); `lastStep` is the last accepted step for this account.
 */
export async function verifyTotp(secretB32: string, code: string, unixSeconds: number, lastStep = -1, window = 1): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = base32Decode(secretB32), now = Math.floor(unixSeconds / 30);
  let match: number | null = null;
  for (let step = now - window; step <= now + window; step++) {
    // Check every step (no early exit) so timing does not reveal which window matched.
    if (step > lastStep && (await totp(secret, step * 30)) === code) match = step;
  }
  return match;
}

/**
 * One-time owner recovery codes: 10 codes of 10 base32 characters (50 bits each), shown once, stored only as
 * SHA-256 hex (high-entropy random values, so a fast hash is enough). Format XXXXX-XXXXX for reading aloud.
 */
export function newRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const raw = base32Encode(crypto.getRandomValues(new Uint8Array(7))).slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export const normalizeRecoveryCode = (code: string) => code.toUpperCase().replace(/[^A-Z2-7]/g, '');

export async function hashRecoveryCode(code: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fayz-recovery:${normalizeRecoveryCode(code)}`));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
