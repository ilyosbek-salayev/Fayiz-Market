import { describe, expect, it } from 'vitest';
import { isDbBusy } from './lib';
import { batchSchema, cleanCampaign, cleanTerm, dailyRows, tashkentDay, utcRange } from './analytics';

const session = { id: 'aaaaaaaaaaaaaaaaaaaa', visitor: 'bbbbbbbbbbbbbbbbbbbb', platform: 'android', appVersion: '1.2.4', build: '12', os: 'android', source: 'direct', campaign: '' };

describe('analytics privacy', () => {
  it('drops search text that can carry personal data', () => {
    expect(cleanTerm('+998 90 123 45 67')).toBe('');
    expect(cleanTerm('8600 1234 5678 9012')).toBe('');
    expect(cleanTerm('ali@mail.uz')).toBe('');
    expect(cleanTerm('menga juda kerak qizil sumka bor')).toBe('');
    expect(cleanTerm('   ')).toBe('');
  });
  it('normalizes ordinary product searches', () => {
    expect(cleanTerm('Qizil  Sumka!')).toBe('qizil sumka');
    expect(cleanTerm("Oʻyinchoq 2")).toBe('oʻyinchoq 2');
    expect(cleanTerm("o'yinchoq")).toBe('oʻyinchoq');
    expect(cleanTerm('x'.repeat(80))).toHaveLength(40);
  });
  it('keeps only safe campaign names', () => {
    expect(cleanCampaign('Yangi Yil 2027!')).toBe('yangi_yil_2027');
    expect(cleanCampaign('<script>alert(1)</script>')).toBe('script_alert_1_script');
  });
  it('rejects server-only and unknown events, accepts whitelisted ones', () => {
    expect(batchSchema.safeParse({ session, events: [{ seq: 1, name: 'order_created' }] }).success).toBe(false);
    expect(batchSchema.safeParse({ session, events: [{ seq: 1, name: 'payment_confirmed' }] }).success).toBe(false);
    expect(batchSchema.safeParse({ session, events: [{ seq: 1, name: 'keypress' }] }).success).toBe(false);
    expect(batchSchema.safeParse({ session, events: [{ seq: 1, name: 'add_to_cart', productId: 5 }] }).success).toBe(true);
  });
  it('unknown button targets and screens are not counted per item', () => {
    const parsed = batchSchema.parse({ session: { ...session, platform: 'tv', source: 'tiktok' }, events: [{ seq: 1, name: 'button_click', target: 'random_div' }, { seq: 2, name: 'screen_view', screen: 'secret' }] });
    expect(parsed.session.platform).toBe('unknown');
    expect(parsed.session.source).toBe('unknown');
    expect(parsed.events[0].target).toBeUndefined();
    expect(parsed.events[1].screen).toBeUndefined();
  });
});

describe('analytics aggregation', () => {
  it('produces a total plus per-item keys', () => {
    const rows = dailyRows([{ seq: 1, name: 'product_view', productId: 7 }, { seq: 2, name: 'search_no_results', term: '+998901234567' }, { seq: 3, name: 'search_no_results', term: 'soat' }] as never);
    expect(rows).toEqual([{ s: 1, m: 'product_view', k: '' }, { s: 1, m: 'product_view', k: 'p:7' }, { s: 2, m: 'search_no_results', k: '' }, { s: 3, m: 'search_no_results', k: '' }, { s: 3, m: 'search_no_results', k: 'q:soat' }]);
  });
  it('uses Asia/Tashkent days with UTC storage', () => {
    expect(tashkentDay(Date.parse('2026-12-09T18:59:59Z'))).toBe('2026-12-09');
    expect(tashkentDay(Date.parse('2026-12-09T19:00:00Z'))).toBe('2026-12-10');
    expect(utcRange('2026-12-10', '2026-12-10')).toMatchObject({ start: '2026-12-09 19:00:00', end: '2026-12-10 19:00:00' });
  });
});

describe('database overload', () => {
  it('recognises D1 overload errors as retryable', () => {
    expect(isDbBusy(new Error('D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.'))).toBe(true);
    expect(isDbBusy(new Error('D1_ERROR: Network connection lost.'))).toBe(true);
    expect(isDbBusy(new Error('OUT_OF_STOCK'))).toBe(false);
    expect(isDbBusy(new Error('UNIQUE constraint failed: orders.access_hash'))).toBe(false);
  });
});
