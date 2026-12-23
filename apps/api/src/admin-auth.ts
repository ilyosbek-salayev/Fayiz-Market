// Staff authentication, session middleware, role confinement and staff accounts. Must be registered
// before every other /admin route: routes added earlier would skip requireAdmin.
// Extracted unchanged from index.ts (V2.0 Phase 02); registration order is kept by index.ts.
import { Hono } from 'hono';
import { z } from 'zod';
import { DUMMY_PASSWORD_HASH, passwordHash, safeEqual, verifyPassword } from './password';
import { adminLoginSchema } from '@fayz/shared';
import { ownerOnly } from './http';
import { audit, strongPassword, clientIp, limitOr429, fail, parse, sha256, type Env } from './lib';
import { realtimeUpgrade } from './realtime';
import { liveSignOut, registerLiveUpgrades } from './live';
import { loginChallenge, registerSecuritySignIn, requireFresh, startStaffSession } from './security';


export function registerAdminAuth(app: Hono<Env>) {
  async function requireAdmin(c: any, next: () => Promise<void>) {
    const token = c.req.header('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) fail(401, 'UNAUTHORIZED', 'Admin kirishi kerak');
    const row = await c.env.DB.prepare('SELECT a.id,a.role FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires_at > CURRENT_TIMESTAMP AND a.active=1').bind(await sha256(token!)).first();
    if (!row) fail(401, 'UNAUTHORIZED', 'Sessiya tugagan');
    c.set('admin', row); await next();
  }
  /** Couriers share the admin app but may only reach their own account endpoints under /admin. */
  const COURIER_ADMIN_PATHS = new Set(['/admin/me', '/admin/logout', '/admin/password', '/admin/notifications', '/admin/notifications/feed', '/admin/notifications/read', '/admin/push-token', '/admin/sync', '/admin/web-push', '/admin/web-push/key', '/admin/web-push/test', '/admin/app-release']);
  async function confineCourier(c: any, next: () => Promise<void>) {
    if (c.get('admin').role === 'courier' && !COURIER_ADMIN_PATHS.has(c.req.path)) fail(403, 'FORBIDDEN', 'Kuryer uchun ruxsat yoʻq');
    await next();
  }
  async function courierOnly(c: any, next: () => Promise<void>) {
    if (c.get('admin').role !== 'courier') fail(403, 'FORBIDDEN', 'Faqat kuryerlar uchun');
    await next();
  }
  app.post('/admin/bootstrap', async c => {
    if (!c.env.BOOTSTRAP_SECRET || !safeEqual(c.req.header('X-Bootstrap-Secret') || '', c.env.BOOTSTRAP_SECRET)) fail(403, 'FORBIDDEN', 'Ruxsat yoʻq');
    const existing = await c.env.DB.prepare('SELECT id FROM admins LIMIT 1').first();
    if (existing) fail(409, 'ALREADY_INITIALIZED', 'Admin mavjud');
    const input = await parse(c, adminLoginSchema);
    await c.env.DB.prepare('INSERT INTO admins(email,password_hash,role) VALUES(?,?,?)').bind(input.email.toLowerCase(), await passwordHash(input.password), 'owner').run();
    return c.json({ ok: true }, 201);
  });
  app.post('/admin/staff-recovery', async c => {
    c.header('Cache-Control','no-store');
    const db = c.env.DB;
    await limitOr429(db, `staff-recovery:${clientIp(c)}`, 10, 900);
    const input = await parse(c, z.object({ email: z.string().trim().email().max(254), code: z.string().trim().regex(/^[a-f0-9]{32}$/), password: strongPassword }));
    const digest = await sha256(input.code);
    const invalid = () => fail(400,'INVALID_CODE','Kod notoʻgʻri yoki muddati tugagan');
    const row = await db.prepare(`SELECT staff_id FROM staff_reset WHERE digest=? AND expires>CURRENT_TIMESTAMP`).bind(digest).first<{staff_id:number}>();
    if (!row) return invalid();
    // The password update consumes the code via the access-change trigger in this same transaction.
    const result = await db.prepare(`UPDATE admins SET password_hash=? WHERE id=? AND email=? AND active=1 AND role!='owner'
      AND EXISTS(SELECT 1 FROM staff_reset WHERE staff_id=admins.id AND digest=? AND expires>CURRENT_TIMESTAMP)`)
      .bind(await passwordHash(input.password),row.staff_id,input.email.toLowerCase(),digest).run();
    if (!result.meta.changes) return invalid();
    return c.json({ ok:true });
  });
  app.post('/admin/login', async c => {
    c.header('Cache-Control','no-store');
    const input = await parse(c, adminLoginSchema);
    const normalizedEmail = input.email.toLowerCase();
    await limitOr429(c.env.DB, `admin-login-ip:${clientIp(c)}`, 30, 900);
    const attempt = await c.env.DB.prepare("SELECT attempts FROM login_attempts WHERE email=? AND first_attempt>datetime('now','-15 minutes')").bind(normalizedEmail).first<{ attempts: number }>();
    if ((attempt?.attempts || 0) >= 5) fail(429, 'TOO_MANY_ATTEMPTS', 'Juda koʻp notoʻgʻri urinish. Xavfsizlik uchun bu hisobga kirish 15 daqiqaga toʻxtatildi — keyinroq urinib koʻring.');
    const admin = await c.env.DB.prepare('SELECT id,email,password_hash,role,name FROM admins WHERE email=? AND active=1').bind(normalizedEmail).first<{ id: number; email: string; password_hash: string; role: string; name: string }>();
    // An unknown email still runs one key derivation so response time does not reveal which emails exist.
    const valid = await verifyPassword(input.password, admin?.password_hash || DUMMY_PASSWORD_HASH);
    if (!admin || !valid) {
      await c.env.DB.prepare("INSERT INTO login_attempts(email,attempts,first_attempt) VALUES(?,1,CURRENT_TIMESTAMP) ON CONFLICT(email) DO UPDATE SET attempts=CASE WHEN first_attempt<datetime('now','-15 minutes') THEN 1 ELSE attempts+1 END,first_attempt=CASE WHEN first_attempt<datetime('now','-15 minutes') THEN CURRENT_TIMESTAMP ELSE first_attempt END").bind(normalizedEmail).run();
      const left = Math.max(0, 4 - (attempt?.attempts || 0));
      fail(401, 'INVALID_CREDENTIALS', left > 0 ? `Email yoki parol notoʻgʻri. Yana ${left} ta urinish qoldi.` : 'Email yoki parol notoʻgʻri. Keyingi urinishdan oldin 15 daqiqa kuting.');
    }
    await c.env.DB.prepare('DELETE FROM login_attempts WHERE email=?').bind(normalizedEmail).run();
    // Phase 13: an account with two-step sign-in gets no session yet. An older app shows this message as it is.
    const challenge = await loginChallenge(c.env, admin!.id);
    if (challenge) return c.json({ error: { code: 'MFA_REQUIRED', message: 'Bu hisobda ikki bosqichli kirish yoqilgan. Autentifikator ilovasidagi kodni kiriting (kod maydoni boʻlmasa, ilovani yangilang)' }, challenge }, 401);
    const token = await startStaffSession(c, admin!.id);
    return c.json({ token, admin: { id: admin!.id, email: admin!.email, role: admin!.role, name: admin!.name } });
  });
  registerSecuritySignIn(app);
  // WebSocket upgrades cannot send an Authorization header: the session token comes as a subprotocol instead.
  app.get('/admin/realtime', c => realtimeUpgrade(c.req.raw, c.env));
  registerLiveUpgrades(app); // Phase 07: /live/* WebSockets authenticate by subprotocol (session token or ticket)
  // Staff data must never sit in a browser/PWA or shared cache.
  app.use('/admin/*', async (c, next) => { await next(); c.header('Cache-Control', 'no-store'); });
  app.use('/admin/*', requireAdmin);
  app.use('/admin/*', confineCourier);
  app.use('/courier/*', requireAdmin);
  app.use('/courier/*', courierOnly);
  app.post('/admin/logout', async c => { const token = c.req.header('Authorization')!.slice(7), hash = await sha256(token); await c.env.DB.batch([c.env.DB.prepare('DELETE FROM push_tokens WHERE session_hash=?').bind(hash), c.env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(hash)]); if (c.get('admin').role === 'courier') await liveSignOut(c.env, c.get('admin').id, hash); return c.json({ ok: true }); });
  app.get('/admin/me', async c => {
    const me = await c.env.DB.prepare('SELECT id,email,role,name,phone FROM admins WHERE id=?').bind(c.get('admin').id).first();
    return c.json({ admin: me });
  });
  app.get('/admin/users', async c => { ownerOnly(c); const users = await c.env.DB.prepare('SELECT id,email,role,name,phone,active,created_at AS createdAt FROM admins ORDER BY active DESC,id').all(); return c.json({ users: users.results }); });
  app.post('/admin/users', async c => {
    ownerOnly(c); await requireFresh(c);
    const input = await parse(c, adminLoginSchema.extend({ role: z.enum(['manager', 'owner', 'courier']).default('manager'), name: z.string().trim().max(120).default(''), phone: z.string().trim().max(40).default('') }));
    if (input.role === 'courier' && (input.name.length < 2 || !/^\+998\d{9}$/.test(input.phone))) fail(400, 'COURIER_CONTACT', 'Kuryer uchun ism va +998 telefon raqami kerak');
    const row = await c.env.DB.prepare('INSERT INTO admins(email,password_hash,role,name,phone) VALUES(?,?,?,?,?) RETURNING id').bind(input.email.toLowerCase(), await passwordHash(input.password), input.role, input.name, input.phone).first<{ id: number }>();
    await audit(c.env.DB, c.get('admin').id, 'staff.create', `admin:${row?.id}`, { role: input.role });
    return c.json({ id: row?.id }, 201);
  });
}
