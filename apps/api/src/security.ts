// Staff account security (V2.0 Phase 13, flag `admin_2fa`): two-step sign-in with an authenticator app, one-time recovery codes,
// own sessions, and «prove it is you» before sensitive actions. Docs: docs/v2/ACCOUNT_SECURITY.md
//
//  • Nobody is forced: a person switches it on for themselves, and only after a code from their app was accepted.
//  • The way back in is ten recovery codes (shown once, stored as hashes, each works once) or another owner. There is no master
//    password and no reset without one of them.
//  • Enrollment is never bypassed by a feature switch. The global switch cannot be disabled while an account is enrolled.
//  • `owner_recovery` (a separate flag): an owner who forgot the password sets a new one with a recovery code. Who may recover the
//    owner is an owner decision that has not been made, so it stays off.
import { z } from 'zod';
import type { App, Bindings, Staff } from './lib';
import { audit, clientIp, fail, idFrom, limitOr429, ownerOnly, parse, sha256, staffOnly, strongPassword, settingsMap } from './lib';
import { isoUtc } from './commerce';
import { isFeatureEnabled, requireFeature } from './features';
import { ctxOf } from './http';
import { notify } from './push';
import { DUMMY_PASSWORD_HASH, passwordHash, randomToken, verifyPassword } from './password';
import { keyId, masterKey, seal, unseal } from './secrets';
import { hashRecoveryCode, newRecoveryCodes, newTotpSecret, normalizeRecoveryCode, verifyTotp } from './totp';

const FRESH_MINUTES = 10, CHALLENGE_MINUTES = 5, CHALLENGE_ATTEMPTS = 5;
type Ctx = { env: Bindings; req: { header: (n: string) => string | undefined }; get: (k: 'admin') => Staff };
const securityFlag = async (env: Bindings, key: 'admin_2fa' | 'owner_recovery') => isFeatureEnabled(await settingsMap(env.DB), key, env);
const on2fa = (env: Bindings) => securityFlag(env, 'admin_2fa');
/** Open dashboards of this person reconnect with their token; a closed session cannot. (realtime.ts is not imported: unit tests run without it.) */
const closeSockets = async (env: Bindings, id: number) => { await env.HUB?.getByName('store').disconnect(id).catch(() => undefined); };
const tokenHash = (c: Ctx) => sha256(c.req.header('Authorization')!.slice(7));

/** «Chrome · Mac», «Android ilova»: enough to recognise an own device, nothing that identifies a person. */
export function deviceLabel(ua = ''): string {
  if (/FayzAdmin|; wv\)/.test(ua)) return 'Android ilova';
  if (/Electron/i.test(ua)) return 'Kompyuter ilovasi';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const app = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [app, os].filter(Boolean).join(' · ') || 'Nomaʼlum qurilma';
}
export async function startStaffSession(c: { env: Bindings; req: { header: (n: string) => string | undefined } }, adminId: number): Promise<string> {
  const token = randomToken();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO sessions(token_hash,admin_id,expires_at,created_at,verified_at,device) VALUES(?,?,datetime('now','+7 days'),CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,?)").bind(await sha256(token), adminId, deviceLabel(c.req.header('User-Agent'))),
    c.env.DB.prepare('DELETE FROM sessions WHERE admin_id=? AND expires_at<=CURRENT_TIMESTAMP').bind(adminId),
  ]);
  return token;
}

type Mfa = { ciphertext: string; iv: string; key_id: string; enabled_at: string | null; last_step: number };
const mfaOf = (db: D1Database, id: number) => db.prepare('SELECT ciphertext,iv,key_id,enabled_at,last_step FROM admin_mfa WHERE admin_id=?').bind(id).first<Mfa>();
const codesLeft = async (db: D1Database, id: number) => (await db.prepare('SELECT COUNT(*) AS n FROM admin_recovery_codes WHERE admin_id=? AND used_at IS NULL').bind(id).first<{ n: number }>())!.n;
/** Accepts a code from the app once: the same code, or two requests with it at the same time, pass only one time. */
async function useTotp(env: Bindings, id: number, mfa: Mfa, code: string): Promise<boolean> {
  const key = masterKey(env); if (!key || mfa.key_id !== await keyId(key)) return false; // the sealing key changed: recovery codes still work
  const step = await verifyTotp(await unseal(key, `mfa:${id}`, mfa), code, Date.now() / 1000, mfa.last_step); if (step === null) return false;
  return (await env.DB.prepare('UPDATE admin_mfa SET last_step=? WHERE admin_id=? AND last_step<?').bind(step, id, step).run()).meta.changes > 0;
}
const useRecovery = async (db: D1Database, id: number, code: string) => normalizeRecoveryCode(code).length === 10 && (await db.prepare('UPDATE admin_recovery_codes SET used_at=CURRENT_TIMESTAMP WHERE admin_id=? AND code_hash=? AND used_at IS NULL').bind(id, await hashRecoveryCode(code)).run()).meta.changes > 0;
/** The second step: a six-digit code or a recovery code. */
async function secondStep(env: Bindings, id: number, mfa: Mfa, code: string): Promise<'app' | 'recovery' | null> {
  if (/^\d{6}$/.test(code)) return await useTotp(env, id, mfa, code) ? 'app' : null;
  return await useRecovery(env.DB, id, code) ? 'recovery' : null;
}
async function recoveryUsed(c: Ctx & { executionCtx?: unknown }, id: number, how: string) {
  const left = await codesLeft(c.env.DB, id); await audit(c.env.DB, id, 'security.recovery_code_used', `admin:${id}`, { how, left });
  return left;
}

/** After a correct password: null = go on as before; otherwise the second step that is still missing. */
export async function loginChallenge(env: Bindings, adminId: number): Promise<string | null> {
  // Enrolled accounts fail closed even if a stale/misconfigured rollout flag is off.
  if (!(await mfaOf(env.DB, adminId))?.enabled_at) return null;
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM admin_login_challenges WHERE admin_id=? OR expires_at<=CURRENT_TIMESTAMP').bind(adminId), // only the newest attempt counts
    env.DB.prepare(`INSERT INTO admin_login_challenges(token_hash,admin_id,expires_at) VALUES(?,?,datetime('now','+${CHALLENGE_MINUTES} minutes'))`).bind(await sha256(token), adminId),
  ]);
  return token;
}

/**
 * Sensitive actions (keys, staff accounts, switches, 2FA itself) need a password given in this session during the last ten
 * minutes. The app shows the password window on REAUTH_REQUIRED and repeats the request.
 */
export async function requireFresh(c: Ctx) {
  if (!await on2fa(c.env)) return;
  const ok = await c.env.DB.prepare(`SELECT 1 FROM sessions WHERE token_hash=? AND verified_at>datetime('now','-${FRESH_MINUTES} minutes')`).bind(await tokenHash(c)).first();
  if (!ok) fail(403, 'REAUTH_REQUIRED', 'Davom etish uchun parolingizni tasdiqlang: Sozlamalar → Xavfsizlik');
}

/** Sign-in steps that run before requireAdmin. */
export function registerSecuritySignIn(app: App) {
  app.post('/admin/login/mfa', async c => {
    c.header('Cache-Control', 'no-store');
    // Existing enrolled users must still be able to complete a legitimate challenge if the rollout flag drifts.
    if (!await on2fa(c.env) && !await c.env.DB.prepare('SELECT 1 FROM admin_mfa WHERE enabled_at IS NOT NULL LIMIT 1').first()) fail(404, 'FEATURE_DISABLED', 'Bu boʻlim hozircha yoqilmagan');
    const { challenge, code } = await parse(c, z.object({ challenge: z.string().regex(/^[a-f0-9]{64}$/), code: z.string().trim().min(6).max(20) }).strict()), db = c.env.DB;
    await limitOr429(db, `admin-mfa-ip:${clientIp(c)}`, 30, 900);
    const hash = await sha256(challenge);
    const row = await db.prepare(`UPDATE admin_login_challenges SET attempts=attempts+1 WHERE token_hash=? AND attempts<${CHALLENGE_ATTEMPTS} AND expires_at>CURRENT_TIMESTAMP RETURNING admin_id AS id`).bind(hash).first<{ id: number }>();
    if (!row) fail(401, 'CHALLENGE_EXPIRED', 'Vaqt tugadi yoki urinishlar koʻpaydi. Parol bilan qayta kiring');
    const id = row!.id, admin = await db.prepare('SELECT id,email,role,name FROM admins WHERE id=? AND active=1').bind(id).first<{ id: number; email: string; role: string; name: string }>(), mfa = await mfaOf(db, id);
    if (!admin || !mfa?.enabled_at) fail(401, 'CHALLENGE_EXPIRED', 'Parol bilan qayta kiring');
    await limitOr429(db, `admin-mfa:${id}`, 10, 900, 'Juda koʻp notoʻgʻri kod. 15 daqiqadan keyin urinib koʻring'); // across challenges: knowing the password does not give endless guesses
    const how = await secondStep(c.env, id, mfa!, code); if (!how) fail(401, 'INVALID_CODE', 'Kod notoʻgʻri yoki ishlatilgan. Ilovadagi yangi kodni kiriting');
    const once = await db.prepare('DELETE FROM admin_login_challenges WHERE token_hash=?').bind(hash).run(); if (!once.meta.changes) fail(401, 'CHALLENGE_EXPIRED', 'Parol bilan qayta kiring');
    await db.prepare('DELETE FROM rate_limits WHERE key=?').bind(`admin-mfa:${id}`).run();
    const left = how === 'recovery' ? await recoveryUsed(c as never, id, 'login') : undefined, token = await startStaffSession(c, id);
    return c.json({ token, admin, ...(left === undefined ? {} : { recoveryCodesLeft: left }) });
  });
  app.post('/admin/recover', requireFeature('owner_recovery'), async c => {
    c.header('Cache-Control','no-store');
    const input = await parse(c, z.object({ email: z.string().trim().toLowerCase().email().max(254), code: z.string().trim().min(10).max(20), password: strongPassword }).strict()), db = c.env.DB;
    await limitOr429(db, `recover-ip:${clientIp(c)}`, 5, 3600); await limitOr429(db, `recover:${input.email}`, 5, 3600);
    const owner = await db.prepare("SELECT id FROM admins WHERE email=? AND role='owner' AND active=1").bind(input.email).first<{ id: number }>();
    const hashed = await passwordHash(input.password); // the same work for an unknown address
    if (!owner || normalizeRecoveryCode(input.code).length !== 10) fail(401, 'RECOVERY_FAILED', 'Email yoki tiklash kodi notoʻgʻri');
    const id = owner!.id, digest = await hashRecoveryCode(input.code);
    // D1 batch is atomic: conditional password update, consume this code, revoke sessions. A unique salted hash
    // guards the later statements so a failed or concurrent replay cannot revoke another successful session.
    const [changed, consumed] = await db.batch([
      db.prepare(`UPDATE admins SET password_hash=? WHERE id=? AND email=? AND role='owner' AND active=1
        AND EXISTS(SELECT 1 FROM admin_recovery_codes WHERE admin_id=admins.id AND code_hash=? AND used_at IS NULL)
        AND EXISTS(SELECT 1 FROM admin_mfa WHERE admin_id=admins.id AND enabled_at IS NOT NULL)`).bind(hashed, id, input.email, digest),
      db.prepare('UPDATE admin_recovery_codes SET used_at=CURRENT_TIMESTAMP WHERE admin_id=? AND code_hash=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM admins WHERE id=? AND password_hash=?)').bind(id,digest,id,hashed),
      db.prepare('DELETE FROM push_tokens WHERE session_hash IN (SELECT token_hash FROM sessions WHERE admin_id=?) AND EXISTS(SELECT 1 FROM admins WHERE id=? AND password_hash=?)').bind(id,id,hashed),
      db.prepare('DELETE FROM sessions WHERE admin_id=? AND EXISTS(SELECT 1 FROM admins WHERE id=? AND password_hash=?)').bind(id,id,hashed),
    ]);
    if (!changed.meta.changes || !consumed.meta.changes) fail(401, 'RECOVERY_FAILED', 'Email yoki tiklash kodi notoʻgʻri');
    await closeSockets(c.env, id);
    const left = await recoveryUsed(c as never, owner!.id, 'password');
    await notify(c.env, ctxOf(c), { audience: 'staff', kind: 'owner_recovered', orderId: null, key: `owner-recovered:${owner!.id}:${left}:${Date.now()}`, push: false, title: 'Egasi paroli tiklandi', body: 'Tiklash kodi bilan yangi parol qoʻyildi. Siz boʻlmasangiz, darhol tekshiring' });
    return c.json({ ok: true, recoveryCodesLeft: left }); // no session: the next step is an ordinary sign-in, with the second step if it is on
  });
}

export function registerSecurity(app: App) {
  const on = requireFeature('admin_2fa');
  app.use('/admin/security/*', on, async (c, next) => { staffOnly(c); await next(); }); app.use('/admin/security', on, async (c, next) => { staffOnly(c); await next(); });
  const me = (c: Ctx) => c.get('admin').id;

  app.get('/admin/security', async c => {
    const id = me(c), db = c.env.DB, hash = await tokenHash(c), mfa = await mfaOf(db, id);
    const rows = (await db.prepare("SELECT substr(token_hash,1,16) AS id,token_hash=? AS current,device,created_at AS createdAt,expires_at AS expiresAt FROM sessions WHERE admin_id=? AND expires_at>CURRENT_TIMESTAMP ORDER BY current DESC,created_at DESC LIMIT 50").bind(hash, id).all<{ id: string; current: number; device: string; createdAt: string | null; expiresAt: string }>()).results;
    const owners = (await db.prepare("SELECT COUNT(*) AS n FROM admins WHERE role='owner' AND active=1").first<{ n: number }>())!.n;
    return c.json({ twoStep: { enabled: !!mfa?.enabled_at, since: isoUtc(mfa?.enabled_at ?? null), recoveryCodesLeft: mfa?.enabled_at ? await codesLeft(db, id) : 0, available: !!masterKey(c.env) }, owners, recoveryByCode: await securityFlag(c.env, 'owner_recovery'), sessions: rows.map(r => ({ ...r, current: !!r.current, createdAt: isoUtc(r.createdAt), expiresAt: isoUtc(r.expiresAt) })) });
  });
  /** Password (and the second step, if it is on) again: opens ten minutes of sensitive actions for this session only. */
  app.post('/admin/security/verify', async c => {
    const id = me(c), db = c.env.DB, { password, code } = await parse(c, z.object({ password: z.string().min(1).max(200), code: z.string().trim().max(20).optional() }).strict());
    await limitOr429(db, `staff-verify:${id}`, 5, 900);
    const row = await db.prepare('SELECT password_hash FROM admins WHERE id=?').bind(id).first<{ password_hash: string }>(), mfa = await mfaOf(db, id);
    if (!await verifyPassword(password, row?.password_hash || DUMMY_PASSWORD_HASH)) fail(401, 'INVALID_CREDENTIALS', 'Parol notoʻgʻri');
    if (mfa?.enabled_at) {
      if (!code) fail(401, 'CODE_REQUIRED', 'Autentifikator ilovasidagi 6 xonali kodni ham kiriting');
      const how = await secondStep(c.env, id, mfa, code!); if (!how) fail(401, 'INVALID_CODE', 'Kod notoʻgʻri yoki ishlatilgan. Yangi kodni kiriting');
      if (how === 'recovery') await recoveryUsed(c as never, id, 'verify');
    }
    await db.batch([db.prepare('UPDATE sessions SET verified_at=CURRENT_TIMESTAMP WHERE token_hash=?').bind(await tokenHash(c)), db.prepare('DELETE FROM rate_limits WHERE key=?').bind(`staff-verify:${id}`)]);
    return c.json({ ok: true });
  });

  // ---------- Two-step sign-in ----------
  app.post('/admin/security/mfa/start', async c => {
    await requireFresh(c);
    const id = me(c), db = c.env.DB, key = masterKey(c.env);
    if (!key) fail(409, 'MASTER_KEY_MISSING', 'Serverda himoya kaliti oʻrnatilmagan. Dasturchiga murojaat qiling');
    if ((await mfaOf(db, id))?.enabled_at) fail(409, 'MFA_ENABLED', 'Ikki bosqichli kirish allaqachon yoqilgan');
    const secret = newTotpSecret(), sealed = await seal(key!, `mfa:${id}`, secret), who = (await db.prepare('SELECT email FROM admins WHERE id=?').bind(id).first<{ email: string }>())!.email;
    await db.prepare('INSERT INTO admin_mfa(admin_id,ciphertext,iv,key_id) VALUES(?,?,?,?) ON CONFLICT(admin_id) DO UPDATE SET ciphertext=excluded.ciphertext,iv=excluded.iv,key_id=excluded.key_id,last_step=-1,created_at=CURRENT_TIMESTAMP WHERE admin_mfa.enabled_at IS NULL').bind(id, sealed.ciphertext, sealed.iv, sealed.keyId).run();
    // Shown once, to this person only; never logged.
    return c.json({ secret, uri: `otpauth://totp/${encodeURIComponent(`Fayz Market:${who}`)}?secret=${secret}&issuer=${encodeURIComponent('Fayz Market')}` });
  });
  const freshCodes = async (db: D1Database, id: number) => {
    const codes = newRecoveryCodes(), hashes = await Promise.all(codes.map(hashRecoveryCode));
    return { codes, statements: [db.prepare('DELETE FROM admin_recovery_codes WHERE admin_id=?').bind(id), db.prepare('INSERT INTO admin_recovery_codes(admin_id,code_hash) SELECT ?,value FROM json_each(?)').bind(id, JSON.stringify(hashes))] };
  };
  app.post('/admin/security/mfa/confirm', async c => {
    await requireFresh(c);
    const id = me(c), db = c.env.DB, { code } = await parse(c, z.object({ code: z.string().trim().regex(/^\d{6}$/, '6 xonali kod') }).strict());
    await limitOr429(db, `admin-mfa-confirm:${id}`, 10, 900);
    const mfa = await mfaOf(db, id); if (!mfa || mfa.enabled_at) fail(409, 'MFA_NOT_STARTED', 'Avval sozlashni boshlang');
    if (!await useTotp(c.env, id, mfa!, code)) fail(400, 'INVALID_CODE', 'Kod mos kelmadi. Telefon vaqti avtomatik sozlanganini tekshirib, yangi kodni kiriting');
    const { codes, statements } = await freshCodes(db, id);
    await db.batch([db.prepare('UPDATE admin_mfa SET enabled_at=CURRENT_TIMESTAMP WHERE admin_id=? AND enabled_at IS NULL').bind(id), ...statements, ...closeOthers(db, id, await tokenHash(c))]);
    await audit(db, id, 'security.mfa_on', `admin:${id}`); await closeSockets(c.env, id);
    return c.json({ recoveryCodes: codes });
  });
  app.post('/admin/security/mfa/codes', async c => {
    await requireFresh(c);
    const id = me(c), db = c.env.DB; if (!(await mfaOf(db, id))?.enabled_at) fail(409, 'MFA_OFF', 'Avval ikki bosqichli kirishni yoqing');
    const { codes, statements } = await freshCodes(db, id); await db.batch(statements); await audit(db, id, 'security.recovery_codes_new', `admin:${id}`);
    return c.json({ recoveryCodes: codes });
  });
  app.post('/admin/security/mfa/off', async c => {
    await requireFresh(c); // with 2FA on, «fresh» already means password + code
    const id = me(c), db = c.env.DB; await db.batch([db.prepare('DELETE FROM admin_mfa WHERE admin_id=?').bind(id), db.prepare('DELETE FROM admin_recovery_codes WHERE admin_id=?').bind(id)]); await audit(db, id, 'security.mfa_off', `admin:${id}`);
    return c.json({ ok: true });
  });
  /** A colleague lost the phone and the codes: an owner removes the second step; the password stays. Never for oneself. */
  app.post('/admin/users/:id/mfa/reset', on, async c => {
    ownerOnly(c); await requireFresh(c);
    const id = idFrom(c.req.param('id')), by = me(c), db = c.env.DB; if (id === by) fail(409, 'SELF_RESET', 'Oʻzingiz uchun tiklash kodidan foydalaning yoki boshqa egadan soʻrang');
    const [gone] = await db.batch([db.prepare('DELETE FROM admin_mfa WHERE admin_id=?').bind(id), db.prepare('DELETE FROM admin_recovery_codes WHERE admin_id=?').bind(id), ...closeOthers(db, id, '')]);
    if (!gone.meta.changes) fail(404, 'NOT_FOUND', 'Bu xodimda ikki bosqichli kirish yoqilmagan');
    await audit(db, by, 'security.mfa_reset', `admin:${id}`); await closeSockets(c.env, id);
    return c.json({ ok: true });
  });

  // ---------- Own sessions ----------
  app.delete('/admin/security/sessions/:id', async c => {
    const id = me(c), db = c.env.DB, part = c.req.param('id'); if (!/^[a-f0-9]{16}$/.test(part)) fail(400, 'INVALID_ID', 'Seans topilmadi');
    const row = await db.prepare('SELECT token_hash AS hash FROM sessions WHERE admin_id=? AND substr(token_hash,1,16)=?').bind(id, part).first<{ hash: string }>(); if (!row) fail(404, 'NOT_FOUND', 'Seans topilmadi yoki yopilgan');
    if (row!.hash === await tokenHash(c)) fail(409, 'CURRENT_SESSION', 'Bu qurilmadan chiqish uchun «Hisobdan chiqish»ni bosing');
    await db.batch([db.prepare('DELETE FROM push_tokens WHERE session_hash=?').bind(row!.hash), db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(row!.hash)]);
    await audit(db, id, 'security.session_closed', `admin:${id}`, { count: 1 }); await closeSockets(c.env, id); // open dashboards reconnect; the closed one cannot
    return c.json({ ok: true });
  });
  app.post('/admin/security/sessions/close-others', async c => {
    const id = me(c), db = c.env.DB, done = await db.batch(closeOthers(db, id, await tokenHash(c))), count = done[1].meta.changes;
    if (count) { await audit(db, id, 'security.session_closed', `admin:${id}`, { count }); await closeSockets(c.env, id); }
    return c.json({ ok: true, closed: count });
  });
}
/** Ends every other session of a person together with the pushes to those devices. */
export const closeOthers = (db: D1Database, id: number, keep: string) => [
  db.prepare('DELETE FROM push_tokens WHERE session_hash IN (SELECT token_hash FROM sessions WHERE admin_id=? AND token_hash!=?)').bind(id, keep),
  db.prepare('DELETE FROM sessions WHERE admin_id=? AND token_hash!=?').bind(id, keep),
];
