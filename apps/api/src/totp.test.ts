import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hashRecoveryCode, newRecoveryCodes, newTotpSecret, totp, verifyTotp } from './totp';

// RFC 6238 Appendix B (SHA-1 secret "12345678901234567890", 8 digits).
const rfcSecret = new TextEncoder().encode('12345678901234567890');
const vectors: [number, string][] = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']];

describe('TOTP foundation (not wired to sign-in)', () => {
  it('matches the RFC 6238 test vectors', async () => {
    for (const [t, code] of vectors) expect(await totp(rfcSecret, t, 8)).toBe(code);
  });
  it('round-trips base32 and creates 160-bit secrets', () => {
    expect(base32Decode(base32Encode(rfcSecret))).toEqual(rfcSecret);
    expect(base32Decode(newTotpSecret())).toHaveLength(20);
  });
  it('accepts ±1 step, refuses replays and malformed codes', async () => {
    const secret = base32Encode(rfcSecret), t = 1111111111;
    const code = (await totp(rfcSecret, t)).slice(-6);
    const step = await verifyTotp(secret, code, t);
    expect(step).toBe(Math.floor(t / 30));
    expect(await verifyTotp(secret, code, t + 30)).toBe(step);
    expect(await verifyTotp(secret, code, t + 90)).toBeNull();
    expect(await verifyTotp(secret, code, t, step!)).toBeNull();
    expect(await verifyTotp(secret, '12345', t)).toBeNull();
  });
  it('creates distinct recovery codes and hashes them format-independently', async () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    expect(await hashRecoveryCode(codes[0])).toBe(await hashRecoveryCode(codes[0].toLowerCase().replace('-', ' ')));
    expect(await hashRecoveryCode(codes[0])).not.toBe(await hashRecoveryCode(codes[1]));
  });
});
