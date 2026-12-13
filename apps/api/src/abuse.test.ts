import { describe, expect, it } from 'vitest';
import { checkOrderLimits, MemoryLimiter, ORDER_RULES, orderRules, RecentTokens } from './abuse';

const fresh = () => ({ memory: new MemoryLimiter(), tokens: new RecentTokens() });
const prod = { ENVIRONMENT: 'production' } as const;
const tok = (n: number) => n.toString(16).padStart(64, '0');

describe('order abuse protection (no D1)', () => {
  it('uses strict rules only in production/staging', () => {
    expect(orderRules(prod)).toBe(ORDER_RULES);
    expect(orderRules({ ENVIRONMENT: 'development' }).phone.limit).toBeGreaterThan(100);
  });

  it('allows 5 new orders per phone per minute, then 429 with a retry time, then recovers', async () => {
    const s = fresh(); const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) expect((await checkOrderLimits(prod, '1.1.1.1', '+998900000001', tok(i), s, t0)).ok).toBe(true);
    const blocked = await checkOrderLimits(prod, '1.1.1.1', '+998900000001', tok(9), s, t0 + 10_000);
    expect(blocked).toEqual({ ok: false, scope: 'phone', retryAfter: 50 });
    expect((await checkOrderLimits(prod, '1.1.1.1', '+998900000001', tok(10), s, t0 + 60_000)).ok).toBe(true);
  });

  it('counts retries of one checkout once', async () => {
    const s = fresh();
    for (let i = 0; i < 20; i++) expect((await checkOrderLimits(prod, '1.1.1.1', '+998900000002', tok(1), s)).ok).toBe(true);
    for (let i = 2; i <= 5; i++) expect((await checkOrderLimits(prod, '1.1.1.1', '+998900000002', tok(i), s)).ok).toBe(true);
  });

  it('gives the slot back when no order was created', async () => {
    const s = fresh();
    for (let i = 0; i < 10; i++) { const r = await checkOrderLimits(prod, '1.1.1.1', '+998900000003', tok(i), s); expect(r.ok).toBe(true); if (r.ok) r.release(); }
  });

  it('keeps a shared IP usable for other phones until the IP rule (30/min)', async () => {
    const s = fresh();
    for (let i = 0; i < 30; i++) expect((await checkOrderLimits(prod, '2.2.2.2', `+9989010000${String(i).padStart(2, '0')}`, tok(i), s)).ok).toBe(true);
    const r = await checkOrderLimits(prod, '2.2.2.2', '+998909999999', tok(99), s);
    expect(r.ok === false && r.scope).toBe('ip');
    expect((await checkOrderLimits(prod, '3.3.3.3', '+998909999999', tok(100), s)).ok).toBe(true);
  });

  it('honours a bound Cloudflare rate limiter and ignores its outages', async () => {
    const s = fresh();
    const deny = { limit: async () => ({ success: false }) }, broken = { limit: async () => { throw new Error('down'); } };
    expect(await checkOrderLimits({ ...prod, ORDER_PHONE_LIMITER: deny }, '4.4.4.4', '+998900000004', tok(1), s)).toEqual({ ok: false, scope: 'phone', retryAfter: 60 });
    expect((await checkOrderLimits({ ...prod, ORDER_PHONE_LIMITER: broken, ORDER_IP_LIMITER: broken }, '4.4.4.4', '+998900000005', tok(2), s)).ok).toBe(true);
  });

  it('keeps memory bounded under a flood of distinct keys', () => {
    const m = new MemoryLimiter(100);
    for (let i = 0; i < 1000; i++) m.hit('k' + i, { limit: 1, windowMs: 60_000 }, 0);
    expect(m.size).toBeLessThanOrEqual(100);
  });
});
