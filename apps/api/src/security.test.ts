import { describe, expect, it } from 'vitest';
import { normalizePhone, uzPhone } from './lib';
import { deviceLabel } from './security';
import { hashCode, otpKeyReady, smsReady } from './otp';
import { onlineState } from './payments-overview';

const local = { ENVIRONMENT: 'development', PUBLIC_BASE_URL: 'http://127.0.0.1:8787' } as never;
describe('account security', () => {
  it('writes a phone number one way however it was typed', () => {
    for (const v of ['+998901234567', '998901234567', '901234567', '90 123-45-67', '+998 (90) 123 45 67']) expect(normalizePhone(v)).toBe('+998901234567');
    for (const v of ['+79001234567', '12345', '+9989012345678', 'abc']) expect(uzPhone.safeParse(v).success).toBe(false);
  });
  it('binds a code to the number, the purpose and the server key', async () => {
    const a = await hashCode(local, '123456', '+998901234567', 'login', 's'), key = btoa('k'.repeat(32));
    expect(a).not.toBe(await hashCode(local, '123456', '+998901234567', 'reset', 's'));
    expect(a).not.toBe(await hashCode(local, '123456', '+998901234568', 'login', 's'));
    expect(a).not.toBe(await hashCode({ ...(local as object), INTEGRATIONS_MASTER_KEY: key } as never, '123456', '+998901234567', 'login', 's'));
    const deployed = { ENVIRONMENT: 'production', PUBLIC_BASE_URL: 'https://shop.example' } as never;
    expect(otpKeyReady(deployed)).toBe(false); await expect(hashCode(deployed, '1', '2', 'login', 's')).rejects.toThrow('OTP_KEY_MISSING');
  });
  it('a deployed Worker sends real SMS only behind the flag', async () => {
    const env = (settings: object[], x = {}) => ({ ENVIRONMENT: 'production', PUBLIC_BASE_URL: 'https://shop.example', SMS_PROVIDER: 'eskiz', ESKIZ_EMAIL: 'a@b.c', ESKIZ_PASSWORD: 'x', INTEGRATIONS_MASTER_KEY: btoa('k'.repeat(32)), DB: { prepare: () => ({ all: async () => ({ results: settings }) }) }, ...x }) as never;
    expect(await smsReady(env([{ key: 'feature_sms_otp', value: '1' }]))).toBe(false); // not ready: no row can switch it on
  });
  it('names a device without identifying a person', () => {
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0 Safari/537.36')).toBe('Chrome · Mac');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 16; Pixel 9 Build/AP; wv) AppleWebKit/537.36 Chrome/158 Mobile Safari/537.36')).toBe('Android ilova');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26.0 Mobile/15E148 Safari/604.1')).toBe('Safari · iPhone'); expect(deviceLabel('')).toBe('Nomaʼlum qurilma');
  });
  it('never calls a sandbox or an own check a working payment', () => {
    const ok = { ok: true, at: 'x' };
    expect(onlineState(false, false, false, false, null).state).toBe('setup'); expect(onlineState(true, false, false, true, null).state).toBe('off'); expect(onlineState(true, false, false, true, ok).state).toBe('tested');
    expect(onlineState(true, true, true, false, ok).state).toBe('tested'); expect(onlineState(true, true, false, true, ok).state).toBe('off'); expect(onlineState(true, true, true, true, ok).state).toBe('on');
    expect(onlineState(true, true, true, true, { ok: false, at: 'x' }).state).toBe('check');
  });
});
