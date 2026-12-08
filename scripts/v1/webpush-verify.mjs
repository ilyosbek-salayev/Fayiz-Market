// Admin PWA Web Push — ISOLATED local Worker + a local mock push service that verifies the VAPID signature and
// decrypts every message with the subscriber's private key (so the encryption is checked end to end).
// The FCM path runs alongside against a mock (to prove the two never mix). Production is never contacted.
//   node scripts/v1/webpush-verify.mjs
import { createServer } from 'node:http';
import { createDecipheriv, createECDH, createPublicKey, createVerify, generateKeyPairSync, hkdfSync, randomBytes, webcrypto } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8861), MOCK_PORT = Number(process.env.QA_MOCK_PORT || 8862);
const API = `http://127.0.0.1:${PORT}`, MOCK = `http://127.0.0.1:${MOCK_PORT}`;
const RESULTS = path.join(ROOT, process.env.RESULTS || 'docs/v1/evidence/v1.2.4/webpush-verify.txt');
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));
const b64u = b => Buffer.from(b).toString('base64url');

// --- keys: VAPID (server secret) + FCM mock service account
const vapid = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const vapidJwk = await webcrypto.subtle.exportKey('jwk', vapid.privateKey);
const { privateKey: saKey, publicKey: saPub } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = { type: 'service_account', project_id: 'fayz-qa-mock', client_email: 'fcm@fayz-qa-mock.iam.gserviceaccount.com', private_key: saKey.export({ type: 'pkcs8', format: 'pem' }) };

// --- subscribers (each is a "phone/browser" with its own ECDH key + auth secret)
const subscriber = id => { const ecdh = createECDH('prime256v1'); ecdh.generateKeys(); const auth = randomBytes(16); return { id, ecdh, auth, endpoint: `${MOCK}/push/${id}`, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } }; };
const subs = new Map();
const received = []; const fcm = []; let gone = new Set();
function decrypt(sub, body) {
  const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), cipher = body.subarray(21 + idlen);
  const secret = sub.ecdh.computeSecret(asPublic);
  const ikm = Buffer.from(hkdfSync('sha256', secret, sub.auth, Buffer.concat([Buffer.from('WebPush: info\0'), sub.ecdh.getPublicKey(), asPublic]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(cipher.subarray(cipher.length - 16));
  const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
  return JSON.parse(plain.subarray(0, plain.length - 1).toString());
}
function vapidOk(header, endpoint) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(header || ''); if (!m) return false;
  const [h, c, s] = m[1].split('.'); const claims = JSON.parse(Buffer.from(c, 'base64url'));
  const k = Buffer.from(m[2], 'base64url');
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(k.subarray(1, 33)), y: b64u(k.subarray(33)) }, format: 'jwk' });
  const ok = createVerify('SHA256').update(`${h}.${c}`).verify({ key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  return ok && claims.aud === new URL(endpoint).origin && claims.exp > Date.now() / 1000 && /^https?:\/\//.test(claims.sub) /* https in production (PUBLIC_BASE_URL), http only in this local run */ && m[2] === b64u(Buffer.concat([Buffer.from([4]), Buffer.from(vapidJwk.x, 'base64url'), Buffer.from(vapidJwk.y, 'base64url')]));
}
const mock = createServer(async (req, res) => {
  const chunks = []; for await (const ch of req) chunks.push(ch); const raw = Buffer.concat(chunks);
  const json = (s, b) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
  if (req.url === '/google-oauth/token') {
    const [h, c, sig] = (new URLSearchParams(raw.toString()).get('assertion') || '').split('.');
    return createVerify('RSA-SHA256').update(`${h}.${c}`).verify(saPub, Buffer.from(sig || '', 'base64url')) ? json(200, { access_token: 'mock-access', expires_in: 3600 }) : json(400, {});
  }
  if (/^\/fcm\/v1\/projects\/[^/]+\/messages:send$/.test(req.url)) { fcm.push(JSON.parse(raw.toString()).message); return json(200, { name: 'x' }); }
  const pm = /^\/push\/([\w-]+)$/.exec(req.url);
  if (pm && req.method === 'POST') {
    const sub = subs.get(pm[1]);
    if (gone.has(pm[1])) { res.writeHead(410); return res.end(); }
    const entry = { id: pm[1], vapid: vapidOk(req.headers.authorization, sub?.endpoint || ''), enc: req.headers['content-encoding'], ttl: req.headers.ttl, topic: req.headers.topic };
    try { entry.payload = decrypt(sub, raw); } catch (e) { entry.error = String(e); }
    received.push(entry); res.writeHead(201); return res.end();
  }
  json(404, {});
});
await new Promise(r => mock.listen(MOCK_PORT, '127.0.0.1', r));

const dir = mkdtempSync(path.join(tmpdir(), 'fayz-webpush-'));
const envFile = path.join(dir, 'providers.env');
writeFileSync(envFile, `DEV_MOCK_PROVIDERS=${MOCK}\nFCM_SERVICE_ACCOUNT='${JSON.stringify(account)}'\nWEB_PUSH_VAPID_JWK='${JSON.stringify(vapidJwk)}'\n`, { mode: 0o600 });
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT), QA_ENV_FILE: envFile }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }

const call = async (p, { method = 'GET', body, auth } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, cache: r.headers.get('cache-control'), data: await r.json().catch(() => null) };
};
const login = async (email, password) => { const r = await call('/admin/login', { method: 'POST', body: { email, password } }); return r.data?.token ? 'Bearer ' + r.data.token : null; };
const waitFor = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await pause(100); } return false; };
const OWNER = { email: 'wp-owner@example.invalid', password: 'WebPush-Owner-2026' }, MANAGER = { email: 'wp-manager@example.invalid', password: 'WebPush-Manager-2026' }, COURIER = { email: 'wp-courier@example.invalid', password: 'WebPush-Courier-2026' };
let exitCode = 0;
try {
  await call('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...COURIER, role: 'courier', name: 'Kuryer', phone: '+998901112233' } });
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(COURIER.email, COURIER.password);
  const cat = (await call('/admin/categories', { method: 'POST', auth: owner, body: { name: 'Soatlar', slug: 'soatlar' } })).data.id;
  const product = (await call('/admin/products', { method: 'POST', auth: owner, body: { name: 'Klassik soat', slug: 'klassik-soat', description: '', categoryId: cat, price: 245000, stock: 50, active: true, featured: true, images: [] } })).data.id;
  const order = async () => (await call('/orders', { method: 'POST', body: { customerName: 'Sinov Mijoz', phone: '+998907778899', address: 'Toshkent, Chilonzor 9-kvartal', note: '', items: [{ productId: product, quantity: 1 }] } })).data.order;

  // key + auth guards
  const key = await call('/admin/web-push/key', { auth: owner });
  check(key.status === 200 && key.data.publicKey === b64u(Buffer.concat([Buffer.from([4]), Buffer.from(vapidJwk.x, 'base64url'), Buffer.from(vapidJwk.y, 'base64url')])), 'GET /admin/web-push/key returns the public VAPID key (private key never leaves the secret)');
  check(!JSON.stringify(key.data).includes(vapidJwk.d), 'response does not contain the private key');
  check((await call('/admin/web-push/key')).status === 401, 'anonymous key request → 401');
  check(key.cache === 'no-store' && (await call('/admin/me', { auth: owner })).cache === 'no-store', 'admin API responses are Cache-Control: no-store');

  const phone = subscriber('owner-iphone'), mphone = subscriber('manager-iphone'), cphone = subscriber('courier-iphone');
  for (const s of [phone, mphone, cphone]) subs.set(s.id, s);
  check((await call('/admin/web-push', { method: 'POST', body: { endpoint: phone.endpoint, keys: phone.keys } })).status === 401, 'anonymous subscription → 401');
  check((await call('/admin/web-push', { method: 'POST', auth: owner, body: { endpoint: 'https://evil.example/push/x', keys: phone.keys } })).status === 400, 'endpoint outside known push services → 400');
  check((await call('/admin/web-push', { method: 'POST', auth: owner, body: { endpoint: phone.endpoint, keys: { p256dh: 'short', auth: phone.keys.auth } } })).status === 400, 'malformed subscription keys → 400');
  check((await call('/admin/web-push', { method: 'POST', auth: owner, body: { endpoint: phone.endpoint, keys: phone.keys } })).status === 201, 'owner iPhone subscribes');
  check((await call('/admin/web-push', { method: 'POST', auth: owner, body: { endpoint: phone.endpoint, keys: phone.keys } })).status === 201, 'same subscription again (app reopened) → replaced, not duplicated');
  await call('/admin/web-push', { method: 'POST', auth: manager, body: { endpoint: mphone.endpoint, keys: mphone.keys } });
  await call('/admin/web-push', { method: 'POST', auth: courier, body: { endpoint: cphone.endpoint, keys: cphone.keys } });
  await call('/admin/push-token', { method: 'POST', auth: manager, body: { token: 'manager-android-' + 'x'.repeat(30), platform: 'android' } });

  // a real order event → both channels, each exactly once
  const o = await order();
  check(!!o?.id, 'customer places an order (local)');
  await waitFor(() => received.filter(r => r.payload?.orderId === o.id).length >= 2 && fcm.length >= 1);
  await pause(600);
  const forOrder = received.filter(r => r.payload?.orderId === o.id);
  const mine = forOrder.filter(r => r.id === 'owner-iphone');
  check(mine.length === 1, 'owner iPhone gets exactly one Web Push for the new order', JSON.stringify(forOrder.map(r => r.id)));
  check(mine[0]?.vapid === true && mine[0]?.enc === 'aes128gcm' && Number(mine[0]?.ttl) > 0, 'VAPID ES256 signature verified, aes128gcm, TTL set', JSON.stringify(mine[0]));
  check(!!mine[0]?.payload?.title && mine[0].payload.url === `/admin-app/index.html?order=${o.id}`, 'decrypted payload: title + deep link to the order', JSON.stringify(mine[0]?.payload));
  check(mine[0]?.payload?.badge === 1, 'badge = unread new orders for this admin', JSON.stringify(mine[0]?.payload));
  check(forOrder.some(r => r.id === 'manager-iphone') && !forOrder.some(r => r.id === 'courier-iphone'), 'staff (owner+manager) get it; courier does not');
  check(fcm.length === 1 && fcm[0].token.startsWith('manager-android-'), 'FCM got only the Android token — Web Push subscriptions never go to FCM', JSON.stringify(fcm.map(m => m.token.slice(0, 20))));

  // badge counts unread: owner opens the order → next order badge 1 again
  await call(`/admin/orders/${o.id}/view`, { method: 'POST', auth: owner });
  const o2 = await order(); await waitFor(() => ['owner-iphone', 'manager-iphone'].every(id => received.some(r => r.id === id && r.payload?.orderId === o2.id))); await pause(300);
  check(received.find(r => r.id === 'owner-iphone' && r.payload?.orderId === o2.id)?.payload?.badge === 1, 'badge drops after the order is opened (seen) — 1 unread, not 2');
  const o2Mgr = received.find(r => r.id === 'manager-iphone' && r.payload?.orderId === o2.id);
  check(o2Mgr?.payload?.badge === 2, 'badge is per person (manager has 2 unseen)', JSON.stringify(o2Mgr?.payload));

  // test push: only the caller
  const before = received.length;
  const t = await call('/admin/web-push/test', { method: 'POST', auth: owner });
  await waitFor(() => received.length > before); await pause(300);
  const tests = received.slice(before);
  check(t.data?.sent === 1 && tests.length === 1 && tests[0].id === 'owner-iphone' && tests[0].payload.kind === 'test', '«Sinov xabari» reaches only the caller’s own device');

  // dead subscription (410) is removed
  gone.add('manager-iphone');
  const o3 = await order(); await waitFor(() => received.some(r => r.id === 'owner-iphone' && r.payload?.orderId === o3.id)); await pause(500);
  gone = new Set();
  const o4 = await order(); await waitFor(() => received.some(r => r.id === 'owner-iphone' && r.payload?.orderId === o4.id)); await pause(500);
  check(!received.some(r => r.id === 'manager-iphone' && r.payload?.orderId === o4.id), '410 Gone → subscription deleted, no further pushes to it');

  // logout ends pushes for that device
  await call('/admin/logout', { method: 'POST', auth: owner });
  const o5 = await order(); await pause(1500);
  check(!received.some(r => r.id === 'owner-iphone' && r.payload?.orderId === o5.id), 'after sign-out the iPhone gets no more pushes');
  check((await call('/admin/web-push', { method: 'DELETE', auth: owner, body: { endpoint: phone.endpoint } })).status === 401, 'old session token rejected after sign-out');
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  mock.close(); rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  mkdirSync(path.dirname(RESULTS), { recursive: true });
  writeFileSync(RESULTS, `Fayz Market 1.2.4 — Admin PWA Web Push. Isolated local Worker; mock push service verifies VAPID + decrypts (not Apple's real service).\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  exitCode = n('FAIL') ? 1 : 0;
  process.exit(exitCode);
}
