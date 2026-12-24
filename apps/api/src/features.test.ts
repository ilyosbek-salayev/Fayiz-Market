import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { FEATURES, FEATURE_KEYS, featureState, isFeatureEnabled, requireFeature } from './features';
import { featureFlags } from './storefront';

describe('feature flag engine', () => {
  it('keeps analytics on by default and honours the stored switch (existing behaviour)', () => {
    expect(isFeatureEnabled({}, 'analytics')).toBe(true);
    expect(isFeatureEnabled({ feature_analytics: '0' }, 'analytics')).toBe(false);
    expect(isFeatureEnabled({ feature_analytics: '1' }, 'analytics')).toBe(true);
  });
  it('keeps every unfinished V2.0 module off, even if a row says on', () => {
    for (const key of FEATURE_KEYS.filter(k => !(FEATURES[k] as { ready: boolean }).ready)) {
      expect(isFeatureEnabled({ [`feature_${key}`]: '1' }, key)).toBe(false);
    }
    expect(Object.values(featureState({})).filter(Boolean)).toEqual([true]); // only analytics
  });
  it('only exposes reviewed switches to production and rolls each stage back independently', () => {
    // A later activation must add its reviewed key here and keep the default off.
    const reviewed = ['analytics', 'courier_management', 'promotions', 'loyalty', 'inventory', 'finance', 'smart_search', 'notification_center', 'admin_2fa', 'owner_recovery'];
    const all = Object.fromEntries(FEATURE_KEYS.map(k => [`feature_${k}`, '1']));
    expect(FEATURE_KEYS.filter(k => FEATURES[k].ready)).toEqual(reviewed);
    expect(FEATURE_KEYS.filter(k => isFeatureEnabled(all, k))).toEqual(reviewed);
    const baseline = featureState({});
    const preview = { FEATURE_PREVIEW: FEATURE_KEYS.join(',') };
    const rows: Record<string, string> = {};
    for (const key of FEATURE_KEYS.filter(k => !baseline[k])) {
      const before = featureState(rows, preview);
      rows[`feature_${key}`] = '1';
      expect(featureState(rows, preview)).toEqual({ ...before, [key]: true });
      rows[`feature_${key}`] = '0';
      expect(featureState(rows, preview)).toEqual(before);
      rows[`feature_${key}`] = '1';
    }
  });
  it('stages search, internal notices and dispatcher without GPS, chat, payment or new push triggers', () => {
    const rows: Record<string, string> = {};
    const enabled = () => FEATURE_KEYS.filter(k => isFeatureEnabled(rows, k)).sort();
    const expected = ['analytics'];
    for (const key of ['smart_search', 'notification_center', 'courier_management']) {
      expect(enabled()).toEqual([...expected].sort());
      rows[`feature_${key}`] = '1';
      expect(enabled()).toEqual([...expected, key].sort());
      rows[`feature_${key}`] = '0';
      expect(enabled()).toEqual([...expected].sort());
      rows[`feature_${key}`] = '1';
      expected.push(key);
    }
  });
  it('navigation flags respect their dependencies (preview environments only) and stay off in production', () => {
    const preview = { FEATURE_PREVIEW: 'map_engine,map_offline,navigation,navigation_offline,navigation_eta,route_sync,road_closures,navigation_matching' };
    const on = (keys: string[]) => Object.fromEntries(keys.map(k => [`feature_${k}`, '1']));
    expect(isFeatureEnabled(on(['navigation']), 'navigation', preview)).toBe(false); // map_engine off
    expect(isFeatureEnabled(on(['map_engine', 'navigation']), 'navigation', preview)).toBe(true);
    expect(isFeatureEnabled(on(['map_engine', 'navigation', 'route_sync']), 'route_sync', preview)).toBe(false); // needs navigation_eta
    expect(isFeatureEnabled(on(['map_engine', 'navigation', 'navigation_eta', 'route_sync']), 'route_sync', preview)).toBe(true);
    expect(isFeatureEnabled(on(['map_engine', 'navigation_offline', 'map_offline']), 'navigation_offline', preview)).toBe(false); // navigation off
    // Production (no preview list): every navigation flag is off whatever the stored rows say.
    const all = on(['map_engine', 'map_offline', 'navigation', 'navigation_offline', 'navigation_eta', 'route_sync', 'road_closures', 'navigation_matching']);
    for (const k of ['navigation', 'navigation_offline', 'navigation_matching', 'navigation_eta', 'road_closures', 'route_sync'] as const) expect(isFeatureEnabled(all, k)).toBe(false);
  });
  it('does not change the /storefront.features shape', () => {
    expect(featureFlags({ feature_analytics: '0', store_name: 'x' })).toEqual({ analytics: false });
    expect(featureFlags({})).toEqual({});
  });
  it('does not advertise blocked or dependency-disabled modules to installed clients', () => {
    const stored = { feature_crm: '1', feature_chat: 'true', feature_sms_otp: '1', feature_smart_search: '1', feature_analytics: '0', feature_legacy_setting: '1' };
    expect(featureFlags(stored)).toEqual({ crm: false, chat: false, sms_otp: false, smart_search: true, analytics: false, legacy_setting: true });
    expect(featureFlags({ feature_chat: '1' }, { FEATURE_PREVIEW: 'chat' })).toEqual({ chat: false });
    expect(featureFlags({ feature_crm: '1', feature_chat: '1' }, { FEATURE_PREVIEW: 'crm,chat' })).toEqual({ crm: true, chat: true });
  });
  it('requireFeature answers 404 FEATURE_DISABLED for a module that is off', async () => {
    const app = new Hono<any>();
    app.onError((e: any, c) => c.json({ error: JSON.parse(e.message) }, e.status));
    const db = { prepare: () => ({ all: async () => ({ results: [] }) }) };
    app.get('/x', requireFeature('promotions'), c => c.text('ok'));
    app.get('/y', requireFeature('analytics'), c => c.text('ok'));
    const x = await app.request('/x', {}, { DB: db });
    expect(x.status).toBe(404);
    expect(((await x.json()) as { error: { code: string } }).error.code).toBe('FEATURE_DISABLED');
    expect((await app.request('/y', {}, { DB: db })).status).toBe(200);
  });
});
