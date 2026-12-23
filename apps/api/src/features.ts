// Feature flag engine (V2.0 Phase 02). One registry for every switchable module.
//
// Storage is unchanged: a settings row `feature_<key>` = '1'/'true' (on) or '0'/'false' (off); a missing row means
// the registry default. `/storefront.features` keeps its existing shape (only rows that exist), so installed apps
// see exactly what they saw before.
//
// Rules:
//  • A module whose `ready` is false cannot be switched on (409), so unfinished V2.0 work stays dark in production.
//  • A flag only hides or shows a module. It never replaces authorization: register `requireFeature()` AFTER the
//    route's auth middleware (requireAdmin / customerSession) and keep the role checks inside the handlers.
import { requireFresh } from './security';
import type { Hono, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { audit, fail, parse, putSettings, settingsMap, type Env, ownerOnly } from './lib';

/** requires: modules that must be on for this one to work (it reads as off otherwise, and cannot be switched on). */
export type FeatureDef = { default: boolean; ready: boolean; phase: string; description: string; requires?: readonly string[] };

export const FEATURES = {
  analytics: { default: true, ready: true, phase: '1.2.4', description: 'Biznes analitika (ilovalardan anonim statistika)' },
  map_engine: { default: false, ready: false, phase: 'V2 05', description: 'Mustaqil xarita (Fayz Map Engine: oʻz plitkalar, shrift va uslub)' },
  map_offline: { default: false, ready: false, phase: 'V2 05', description: 'Hudud xaritasini qurilmaga yuklab olish (oflayn koʻrish)' },
  map_search: { default: false, ready: false, phase: 'V2 05', description: 'Mustaqil manzil qidiruvi (OSM indeks, qurilmada)' },
  navigation: { default: false, ready: false, phase: 'V2 06', description: 'Mustaqil marshrut va navigatsiya (qurilmada hisoblanadi)', requires: ['map_engine'] },
  navigation_offline: { default: false, ready: false, phase: 'V2 06', description: 'Oflayn marshrut (yoʻl grafi oflayn paketda)', requires: ['navigation', 'map_offline'] },
  navigation_matching: { default: false, ready: false, phase: 'V2 06', description: 'GPS nuqtasini yoʻlga moslash (map matching)', requires: ['navigation'] },
  navigation_eta: { default: false, ready: false, phase: 'V2 06', description: 'Dinamik yetib kelish vaqti (ETA)', requires: ['navigation'] },
  road_closures: { default: false, ready: false, phase: 'V2 06', description: 'Yopiq yoʻllar va kuryer xabarlari (admin tasdigʻi bilan)', requires: ['navigation'] },
  route_sync: { default: false, ready: false, phase: 'V2 06', description: 'Kuryer marshruti va ETA ni mijozga koʻrsatish', requires: ['navigation', 'navigation_eta'] },
  live_delivery: { default: false, ready: false, phase: 'V2 07', description: 'Jonli yetkazish kuzatuvi va ETA (WebSocket, OrderHub)', requires: ['navigation', 'route_sync'] },
  courier_management: { default: false, ready: true, phase: 'V2 07', description: 'Dispetcher: kuryerlar, holat, tez tayinlash' },
  background_location: { default: false, ready: false, phase: 'V2 07', description: 'Android: ekran oʻchiq paytida faol yetkazish joylashuvi (foreground service)', requires: ['live_delivery'] },
  delivery_notifications: { default: false, ready: false, phase: 'V2 07', description: 'Yetkazish bildirishnomalari (takrorlanmaydi, buyurtmaga havola)' },
  multi_stop_delivery: { default: false, ready: false, phase: 'V2 07', description: 'Bir kuryerda bir nechta manzil (dispetcher tartibi)', requires: ['courier_management'] },
  entrance_intelligence: { default: false, ready: false, phase: 'V2 07', description: 'Kirish joyi: mijoz tasdiqlagan pin, piyoda yakuniy qism', requires: ['navigation'] },
  eta_calibration: { default: false, ready: false, phase: 'V2 07', description: 'ETA kalibrovkasi (yigʻma statistika, shaxsiy izsiz)', requires: ['navigation_eta'] },
  offline_overlay_cache: { default: false, ready: false, phase: 'V2 07', description: 'Yopiq yoʻllar roʻyxatini oflayn saqlash', requires: ['navigation_offline', 'road_closures'] },
  promotions: { default: false, ready: true, phase: 'V2 08', description: 'Aksiya va promo-kodlar' },
  loyalty: { default: false, ready: true, phase: 'V2 08', description: 'Sodiqlik ballari' },
  crm: { default: false, ready: false, phase: 'V2 09', description: 'Mijozlar boshqaruvi (CRM)' },
  inventory: { default: false, ready: true, phase: 'V2 10', description: 'Kengaytirilgan ombor' },
  finance: { default: false, ready: true, phase: 'V2 11', description: 'Moliya hisobotlari' },
  smart_search: { default: false, ready: true, phase: 'V2 12', description: 'Aqlli qidiruv va oʻxshash mahsulotlar' },
  chat: { default: false, ready: false, phase: 'V2 12', description: 'Mijoz murojaatlari (ilovadan yozish va javob)', requires: ['crm'] },
  notification_center: { default: false, ready: true, phase: 'V2 12', description: 'Bildirishnomalar markazi (oʻqilgan holat serverda)' },
  sms_otp: { default: false, ready: false, phase: 'V2 13', description: 'SMS orqali kirish kodi' },
  online_payments: { default: false, ready: false, phase: 'V2 13', description: 'Onlayn toʻlov (Payme/Click) yangi oqimi' },
  admin_2fa: { default: false, ready: true, phase: 'V2 13', description: 'Xodimlar xavfsizligi: ikki bosqichli kirish, seanslar, qayta tasdiqlash' },
  owner_recovery: { default: false, ready: true, phase: 'V2 13', description: 'Egasi parolini tiklash kodi bilan qayta qoʻyishi', requires: ['admin_2fa'] },
  customer_web_push: { default: false, ready: false, phase: 'V2 16', description: 'Mijoz sayti: brauzerga bildirishnoma (Firebase Web Push), faqat «Buyurtma qabul qilindi»' },
} as const satisfies Record<string, FeatureDef>;

export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = Object.keys(FEATURES) as FeatureKey[];
export const isFeatureKey = (key: string): key is FeatureKey => Object.hasOwn(FEATURES, key);

/**
 * Not-ready modules a non-production deployment may switch on for QA: `FEATURE_PREVIEW` (comma list) is set only in
 * the staging config and the isolated local QA Worker — never in /wrangler.toml — so production keeps them dark.
 */
export const previewKeys = (env?: { FEATURE_PREVIEW?: string }) => new Set((env?.FEATURE_PREVIEW || '').split(',').map(s => s.trim()).filter(Boolean));
const allowed = (key: FeatureKey, env?: { FEATURE_PREVIEW?: string }) => FEATURES[key].ready || previewKeys(env).has(key);

/** Stored value wins when it is a clear on/off; otherwise the registry default. Unfinished modules are always off. */
export function isFeatureEnabled(settings: Record<string, string>, key: FeatureKey, env?: { FEATURE_PREVIEW?: string }, depth = 0): boolean {
  const def: FeatureDef = FEATURES[key];
  if (!allowed(key, env)) return false;
  if (depth < 4 && def.requires?.some(r => !isFeatureKey(r) || !isFeatureEnabled(settings, r, env, depth + 1))) return false;
  const raw = settings[`feature_${key}`];
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return def.default;
}

export const featureState = (settings: Record<string, string>, env?: { FEATURE_PREVIEW?: string }) =>
  Object.fromEntries(FEATURE_KEYS.map(key => [key, isFeatureEnabled(settings, key, env)])) as Record<FeatureKey, boolean>;

/** Route guard for future modules: 404 FEATURE_DISABLED while the module is off. Register after the auth middleware. */
export const requireFeature = (key: FeatureKey): MiddlewareHandler<Env> => async (c, next) => {
  if (!isFeatureEnabled(await settingsMap(c.env.DB), key, c.env)) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
  await next();
};

export function registerFeatures(app: Hono<Env>) {
  // Staff (owner, manager) can read the registry; couriers are confined by confineCourier.
  app.get('/admin/features', async c => {
    const s = await settingsMap(c.env.DB);
    return c.json({ features: FEATURE_KEYS.map(key => ({ key, ...FEATURES[key], requires: (FEATURES[key] as FeatureDef).requires ?? [], ready: allowed(key, c.env), enabled: isFeatureEnabled(s, key, c.env), stored: s[`feature_${key}`] ?? null })) });
  });
  app.put('/admin/features/:key', async c => {
    ownerOnly(c); await requireFresh(c);
    const key = c.req.param('key');
    if (!isFeatureKey(key)) fail(404, 'NOT_FOUND', 'Bunday funksiya yoʻq');
    const { enabled } = await parse(c, z.object({ enabled: z.boolean() }));
    if (enabled && !allowed(key as FeatureKey, c.env)) fail(409, 'FEATURE_NOT_READY', 'Bu funksiya hali tayyor emas va yoqib boʻlmaydi');
    if (key === 'admin_2fa' && !enabled && await c.env.DB.prepare('SELECT 1 FROM admin_mfa WHERE enabled_at IS NOT NULL LIMIT 1').first()) {
      fail(409, 'MFA_ENROLLED', 'Ikki bosqichli kirish faol. Hisob himoyasini umumiy tugma bilan oʻchirib boʻlmaydi');
    }
    const current = await settingsMap(c.env.DB);
    const missing = enabled ? ((FEATURES[key as FeatureKey] as FeatureDef).requires ?? []).filter(r => !isFeatureKey(r) || !isFeatureEnabled(current, r, c.env)) : [];
    if (missing.length) fail(409, 'FEATURE_DEPENDENCY', `Avval yoqing: ${missing.join(', ')}`);
    // Same storage as before (analytics.ts reads feature_analytics with a 30 s per-isolate cache).
    await c.env.DB.batch(putSettings(c.env.DB, [[`feature_${key}`, enabled ? '1' : '0']]));
    await audit(c.env.DB, c.get('admin').id, 'feature.set', `feature:${key}`, { enabled });
    return c.json({ key, enabled: isFeatureEnabled(await settingsMap(c.env.DB), key as FeatureKey, c.env) });
  });
}
