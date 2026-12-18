import { describe, expect, it } from 'vitest';
import { FEATURES, isFeatureEnabled } from './features';
import { WEB_KINDS, webTokens } from './customer-web-push';
import { customerDedupeId, pushTargets } from './push';
import type { Bindings } from './lib';

const queries: string[] = [], env = { DB: { prepare: (sql: string) => { queries.push(sql); return { bind: () => ({}) }; } } } as unknown as Bindings;
describe('web push of the customer site', () => {
  it('is dark in production, whatever the settings say', () => { expect(FEATURES.customer_web_push).toMatchObject({ default: false, ready: false }); expect(isFeatureEnabled({ feature_customer_web_push: '1' }, 'customer_web_push', {})).toBe(false); });
  it('speaks only about an accepted order, once per order and browser', () => { expect(WEB_KINDS).toEqual({ order_confirmed: 'Buyurtma qabul qilindi' }); expect(customerDedupeId(12, 'order_confirmed')).toBe(customerDedupeId(12, 'order_confirmed')); expect(customerDedupeId(12, 'order_confirmed')).not.toBe(customerDedupeId(13, 'order_confirmed')); });
  it('keeps the channels apart: Android never takes browser tokens, browsers need a live sign-in', () => {
    queries.length = 0; pushTargets(env, 'customer', 1); pushTargets(env, 'staff', null); webTokens(env, 1);
    expect(queries[0]).toContain("platform<>'webpush'"); expect(queries[1]).toContain("audience='staff'"); expect(queries[2]).toContain('FROM customer_web_push'); expect(queries.slice(0, 2).join()).not.toContain('customer_web_push'); expect(queries[2]).toContain('customer_sessions'); expect(queries[2]).toContain('expires_at>CURRENT_TIMESTAMP');
  });
});
