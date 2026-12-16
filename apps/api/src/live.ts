// Fayz Live Delivery Engine V1 — Worker side (docs/v2/FAYZ_LIVE_DELIVERY_ARCHITECTURE.md).
// The Worker authorizes; the per-delivery OrderHub instance (`live:<orderId>`, live-hub.ts) validates and fans out.
//   GET  /live/courier/:id        courier WebSocket (session token as 2nd subprotocol) — assigned courier, active delivery
//   GET  /live/watch/:id          subscriber WebSocket (single-use 60 s ticket as 2nd subprotocol) — checked by the DO
//   POST /orders/:id/live-ticket  customer / guest order token → ticket (existing ownership check)
//   POST /admin/orders/:id/live-ticket   owner/manager → ticket
//   GET  /admin/live/couriers     dispatcher: couriers, availability, active deliveries, live summaries
//   PUT  /courier/availability    courier: available | busy | offline (no location involved)
//   GET  /courier/stops · PUT /admin/couriers/:id/stops   multi-stop order (dispatcher-approved)
// Nothing here writes location to D1. Lifecycle hooks end or revoke the live session on every terminal transition.
import { z } from 'zod';
import type { App, Bindings } from './lib';
import { fail, idFrom, parse, putSettings, settingsMap, sha256, staffOnly, audit } from './lib';
import { isFeatureEnabled, type FeatureKey } from './features';
import { onCacheClear } from './microcache';
import { authorizedOrder, getDelivery } from './delivery';
import { ACTIVE, type DeliveryStatus } from './lifecycle';
import { navRegions } from './navigation';
import { LIVE_PROTOCOL } from '@fayz/shared/src/nav/live';

const PROFILES = ['car', 'moto', 'bike', 'foot'] as const;
export const liveHub = (env: Bindings, orderId: number) => env.HUB?.getByName(`live:${orderId}`);
/** Assignment epoch: changes on every (re)assignment, so delayed messages of a previous courier are rejected. */
export const epochOf = (d: { courier_id: number; assigned_at: string }) => `${d.courier_id}-${String(d.assigned_at || '').replace(/\D/g, '')}`;

const flagCache = new Map<FeatureKey, { at: number; on: boolean }>();
onCacheClear(() => flagCache.clear()); // a switch changed here works at once in this isolate, elsewhere within 30 s
export async function liveFlag(env: Bindings, key: FeatureKey = 'live_delivery') {
  const hit = flagCache.get(key);
  if (hit && Date.now() - hit.at < 30_000) return hit.on;
  const on = isFeatureEnabled(await settingsMap(env.DB), key, env);
  flagCache.set(key, { at: Date.now(), on });
  return on;
}
export const resetLiveFlagCache = () => flagCache.clear();

async function openSession(env: Bindings, orderId: number) {
  const d = await getDelivery(env.DB, orderId);
  if (!d || !ACTIVE.includes(d.status)) return null;
  const s = await settingsMap(env.DB), v = s[`courier_transport_${d.courier_id}`];
  const order = await env.DB.prepare('SELECT delivery_lat,delivery_lng FROM orders WHERE id=?').bind(orderId).first<{ delivery_lat: number | null; delivery_lng: number | null }>();
  const regions = await navRegions(env).catch(() => []);
  const region = order?.delivery_lat != null ? regions.find(r => order.delivery_lng! >= r.bounds[0] && order.delivery_lng! <= r.bounds[2] && order.delivery_lat! >= r.bounds[1] && order.delivery_lat! <= r.bounds[3]) : regions[0];
  const hub = liveHub(env, orderId); if (!hub) return null;
  const r = await hub.liveOpen({ orderId, epoch: epochOf(d), courierId: d.courier_id, status: d.status, profile: (PROFILES as readonly string[]).includes(v) ? v as typeof PROFILES[number] : 'moto', bounds: region?.bounds ?? null });
  return { ...r, delivery: d };
}

/** Called after every delivery transition (courier action, assignment, cancellation, resolution, confirmation). */
export async function liveAfterTransition(env: Bindings, orderId: number, event: { status?: DeliveryStatus | 'cancelled'; reassigned?: boolean; ended?: string }) {
  if (!env.HUB || !(await liveFlag(env))) return;
  const hub = liveHub(env, orderId)!;
  try {
    if (event.ended) await hub.liveEnd(event.ended);
    else if (event.reassigned) await hub.liveRevoke('reassigned');
    else if (event.status) await hub.liveStatus(event.status);
  } catch (error) { console.error(JSON.stringify({ event: 'live_transition_failed', orderId, error: String(error) })); }
}
/** Courier sign-out: close its publishing sockets on every active delivery. */
export async function liveSignOut(env: Bindings, courierId: number, sessionHash: string) {
  if (!env.HUB || !(await liveFlag(env))) return;
  const rows = (await env.DB.prepare(`SELECT order_id FROM deliveries WHERE courier_id=? AND status IN (${ACTIVE.map(() => '?').join(',')})`).bind(courierId, ...ACTIVE).all<{ order_id: number }>()).results;
  await Promise.all(rows.map(r => liveHub(env, r.order_id)!.liveKick(courierId, sessionHash.slice(0, 16)).catch(() => undefined)));
}
const protocolSecret = (header: string | null, pattern: RegExp) => { const p = (header || '').split(',').map(x => x.trim()); return p[0] === LIVE_PROTOCOL && pattern.test(p[1] || '') ? p[1] : null; };
const refuse = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });

/** Registered before the /admin and /courier auth middleware (a WebSocket cannot send an Authorization header). */
export function registerLiveUpgrades(app: App) {
  app.get('/live/courier/:id', async c => {
    if (c.req.header('Upgrade') !== 'websocket') return refuse(426, 'UPGRADE_REQUIRED', 'WebSocket kerak');
    if (!c.env.HUB || !(await liveFlag(c.env))) return refuse(404, 'FEATURE_DISABLED', 'Jonli kuzatuv yoqilmagan');
    const id = idFrom(c.req.param('id'));
    const token = protocolSecret(c.req.header('Sec-WebSocket-Protocol') ?? null, /^[a-f0-9]{64}$/);
    const hash = token ? await sha256(token) : '';
    const who = token ? await c.env.DB.prepare('SELECT a.id,a.role FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires_at > CURRENT_TIMESTAMP AND a.active=1').bind(hash).first<{ id: number; role: string }>() : null;
    if (!who) return refuse(401, 'UNAUTHORIZED', 'Sessiya tugagan');
    if (who.role !== 'courier') return refuse(403, 'FORBIDDEN', 'Faqat kuryerlar uchun');
    const d = await getDelivery(c.env.DB, id);
    if (!d || d.courier_id !== who.id || !ACTIVE.includes(d.status)) return refuse(404, 'NOT_FOUND', 'Faol yetkazish topilmadi');
    const s = await openSession(c.env, id);
    if (!s) return refuse(409, 'NOT_ACTIVE', 'Yetkazish faol emas');
    const headers = new Headers(c.req.raw.headers); headers.set('X-Fayz-Live-Courier', `${who.id}|${s.epoch}|${hash.slice(0, 16)}`);
    return liveHub(c.env, id)!.fetch(new Request('https://live/live/courier', { headers }));
  });
  app.get('/live/watch/:id', async c => {
    if (c.req.header('Upgrade') !== 'websocket') return refuse(426, 'UPGRADE_REQUIRED', 'WebSocket kerak');
    if (!c.env.HUB || !(await liveFlag(c.env))) return refuse(404, 'FEATURE_DISABLED', 'Jonli kuzatuv yoqilmagan');
    const id = idFrom(c.req.param('id'));
    if (!protocolSecret(c.req.header('Sec-WebSocket-Protocol') ?? null, /^[A-Za-z0-9_-]{20,400}\.[A-Za-z0-9_-]{40,50}$/)) return refuse(401, 'UNAUTHORIZED', 'Kuzatuv ruxsati kerak');
    return liveHub(c.env, id)!.fetch(new Request('https://live/live/watch', { headers: c.req.raw.headers }));
  });
}

/** POST /courier/deliveries/:id/live-fix — Android background service (flag background_location). Registered by
 *  delivery.ts before the generic `/courier/deliveries/:id/:action` route. Only the latest position, never a batch. */
export function registerLiveFix(app: App) {
  app.post('/courier/deliveries/:id/live-fix', async c => {
    if (!c.env.HUB || !(await liveFlag(c.env)) || !(await liveFlag(c.env, 'background_location'))) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
    const me = c.get('admin'), id = idFrom(c.req.param('id'));
    const body = await parse(c, z.object({ at: z.number(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), acc: z.number().positive().max(500), speed: z.number().min(0).max(100).nullable(), heading: z.number().min(0).max(360).nullable() }).strict());
    const d = await getDelivery(c.env.DB, id);
    if (!d || d.courier_id !== me.id || !ACTIVE.includes(d.status)) fail(404, 'NOT_FOUND', 'Faol yetkazish topilmadi');
    const r = await liveHub(c.env, id)!.liveIngest(me.id, epochOf(d!), body);
    if (!r.ok) fail(r.code === 'EPOCH' ? 409 : 400, r.code || 'INVALID', 'Joylashuv qabul qilinmadi');
    return c.json({ ok: true });
  });
}

export function registerLive(app: App) {
  // ---------- tickets ----------
  const ticket = async (env: Bindings, orderId: number, role: 'customer' | 'staff') => {
    if (!env.HUB || !(await liveFlag(env))) fail(404, 'FEATURE_DISABLED', 'Jonli kuzatuv yoqilmagan');
    const d = await getDelivery(env.DB, orderId);
    if (!d || !ACTIVE.includes(d.status)) fail(409, 'NOT_TRACKABLE', 'Yetkazish faol emas — kuzatuv yoʻq');
    const s = await openSession(env, orderId);
    const t = s ? await liveHub(env, orderId)!.liveTicket(role) : null;
    if (!t) fail(409, 'NOT_TRACKABLE', 'Kuzatuv hali boshlanmagan');
    return { ticket: t, socket: `/live/watch/${orderId}`, protocol: LIVE_PROTOCOL, expiresInS: 60 };
  };
  app.post('/orders/:id/live-ticket', async c => {
    const order = await authorizedOrder(c, idFrom(c.req.param('id'))); // existing ownership rule (session or order token)
    return c.json(await ticket(c.env, order.id, 'customer'));
  });
  app.post('/admin/orders/:id/live-ticket', async c => { staffOnly(c); return c.json(await ticket(c.env, idFrom(c.req.param('id')), 'staff')); });

  // ---------- courier availability and stops ----------
  app.put('/courier/availability', async c => {
    const me = c.get('admin');
    const { status } = await parse(c, z.object({ status: z.enum(['available', 'busy', 'offline']) }).strict());
    await c.env.DB.batch(putSettings(c.env.DB, [[`courier_availability_${me.id}`, status]]));
    return c.json({ status });
  });
  app.get('/courier/stops', async c => {
    const me = c.get('admin'), s = await settingsMap(c.env.DB);
    const multi = isFeatureEnabled(s, 'multi_stop_delivery', c.env);
    let order: number[] = []; try { order = multi ? JSON.parse(s[`courier_stops_${me.id}`] || '[]') : []; } catch { order = []; }
    return c.json({ enabled: multi, order, availability: s[`courier_availability_${me.id}`] || 'available' });
  });
  app.put('/admin/couriers/:id/stops', async c => {
    staffOnly(c);
    if (!isFeatureEnabled(await settingsMap(c.env.DB), 'multi_stop_delivery', c.env)) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
    const courierId = idFrom(c.req.param('id'));
    const { orderIds } = await parse(c, z.object({ orderIds: z.array(z.number().int().positive()).max(20) }).strict());
    if (new Set(orderIds).size !== orderIds.length) fail(400, 'DUPLICATE', 'Takroriy buyurtma');
    const rows = (await c.env.DB.prepare(`SELECT order_id FROM deliveries WHERE courier_id=? AND status IN (${ACTIVE.map(() => '?').join(',')})`).bind(courierId, ...ACTIVE).all<{ order_id: number }>()).results.map(r => r.order_id);
    if (orderIds.some(id => !rows.includes(id))) fail(409, 'NOT_ASSIGNED', 'Roʻyxatda bu kuryerga tegishli boʻlmagan yoki faol boʻlmagan buyurtma bor');
    await c.env.DB.batch(putSettings(c.env.DB, [[`courier_stops_${courierId}`, JSON.stringify(orderIds)]]));
    await audit(c.env.DB, c.get('admin').id, 'courier.stops', `courier:${courierId}`, { stops: orderIds.length });
    return c.json({ courierId, order: orderIds });
  });

  // ---------- dispatcher ----------
  app.get('/admin/live/couriers', async c => {
    staffOnly(c);
    const s = await settingsMap(c.env.DB);
    if (!isFeatureEnabled(s, 'courier_management', c.env)) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
    const live = isFeatureEnabled(s, 'live_delivery', c.env) && !!c.env.HUB;
    const couriers = (await c.env.DB.prepare("SELECT id,name,phone,active FROM admins WHERE role='courier' ORDER BY active DESC, name").all<{ id: number; name: string; phone: string; active: number }>()).results;
    const deliveries = (await c.env.DB.prepare(`SELECT d.order_id AS orderId,d.courier_id AS courierId,d.status,d.assigned_at AS assignedAt,d.updated_at AS updatedAt,o.order_number AS orderNumber,o.address FROM admins a CROSS JOIN deliveries d ON d.courier_id=a.id AND d.status IN (${ACTIVE.map(() => '?').join(',')}) JOIN orders o ON o.id=d.order_id ORDER BY d.assigned_at,d.order_id`).bind(...ACTIVE).all<{ orderId: number; courierId: number; status: string; assignedAt: string; updatedAt: string; orderNumber: string; address: string }>()).results;
    const unassigned = (await c.env.DB.prepare("SELECT o.id,o.order_number AS orderNumber,o.address,o.status,o.created_at AS createdAt FROM orders o LEFT JOIN deliveries d ON d.order_id=o.id WHERE o.status IN ('confirmed','preparing') AND COALESCE(o.fulfillment,'delivery')='delivery' AND (d.order_id IS NULL OR d.status IN ('declined','cancelled')) ORDER BY o.created_at LIMIT 50").all()).results;
    // Live summaries: one DO call per active delivery (Free plan: ≤ 50 subrequests per request → capped at 40).
    const summaries = live ? await Promise.all(deliveries.slice(0, 40).map(d => liveHub(c.env, d.orderId)!.liveSummary().catch(() => null))) : [];
    const byOrder = new Map(summaries.filter(Boolean).map(x => [x!.orderId, x!]));
    return c.json({
      live,
      couriers: couriers.map(k => {
        let stops: number[] = []; try { stops = JSON.parse(s[`courier_stops_${k.id}`] || '[]'); } catch { stops = []; }
        const mine = deliveries.filter(d => d.courierId === k.id).sort((a, b) => (stops.indexOf(a.orderId) + 1 || 99) - (stops.indexOf(b.orderId) + 1 || 99));
        return { id: k.id, name: k.name, active: !!k.active, availability: s[`courier_availability_${k.id}`] || 'available', profile: s[`courier_transport_${k.id}`] || 'moto',
          deliveries: mine.map(d => ({ ...d, live: byOrder.get(d.orderId) ?? null })) };
      }),
      unassigned,
    });
  });
}
