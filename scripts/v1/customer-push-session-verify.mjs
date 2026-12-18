// Customer device rotation, account switch and logout against loopback FCM only.
import { createVerify, generateKeyPairSync, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PASSWORD, pause, register, startWorker } from '../ops/measure/lib.mjs';
const results = [];
const check = (ok, name, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 600)}`); return !!ok; };
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), account = { type: 'service_account', project_id: 'fayz-qa-mock', client_email: 'fcm@fayz-qa-mock.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
const got = [], gone = new Set(), mock = createServer(async (req, res) => {
  const b = [];
  for await (const c of req)
    b.push(c);
  const raw = Buffer.concat(b).toString(), json = (s, x) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
  if (req.url === '/google-oauth/token') {
    const [h, c, s] = (new URLSearchParams(raw).get('assertion') || '').split('.');
    return createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s || '', 'base64url')) ? json(200, { access_token: 'mock', expires_in: 3600 }) : json(400, {});
  }
  if (/messages:send$/.test(req.url)) {
    const m = JSON.parse(raw).message;
    if (gone.has(m.token))
      return json(404, { error: { status: 'NOT_FOUND' } });
    got.push(m);
    return json(200, { name: 'x' });
  }
  json(404, {});
});
await new Promise(r => mock.listen(0, '127.0.0.1', r));
const tmp = mkdtempSync(path.join(tmpdir(), 'fayz-cwp-'));
writeFileSync(path.join(tmp, 'env'), `DEV_MOCK_PROVIDERS=http://127.0.0.1:${mock.address().port}\nFCM_SERVICE_ACCOUNT='${JSON.stringify(account)}'\n`, { mode: 0o600 });
process.env.QA_ENV_FILE = path.join(tmp, 'env');
const w = await startWorker({ port: Number(process.env.QA_PORT || 8976), flags: 'none', entry: '' }), { call, sql } = w;
try {
  const post = (p, b, a) => call(p, { method: 'POST', auth: a, body: b }), put = (p, b, a) => call(p, { method: 'PUT', auth: a, body: b }), del = (p, b, a) => call(p, { method: 'DELETE', auth: a, body: b }), mail = 'cwp@example.invalid';
  await post('/admin/bootstrap', { email: mail, password: PASSWORD });
  const owner = 'Bearer ' + (await post('/admin/login', { email: mail, password: PASSWORD })).data.token;
  const cat = (await post('/admin/categories', { name: 'Audio', slug: 'audio' }, owner)).data.id, pid = (await post('/admin/products', { name: 'Quloqchin', slug: 'quloqchin', description: 'Sinov', categoryId: cat, price: 200000, stock: 500, active: true, featured: false, images: [] }, owner)).data.id;
  const ali = await register(w, '+998901234567', 'Ali Maxfiy'), guli = await register(w, '+998901234568', 'Guli Sinov'), tok = n => `${n}${randomBytes(8).toString('hex')}:APA91b${randomBytes(60).toString('base64url')}`, rows = () => sql('SELECT token,customer_id AS who,session_hash AS s,failures FROM customer_web_push ORDER BY rowid');
  const order = async (who) => (await post('/orders', { customerName: 'Ali Maxfiy', phone: '+998901234567', address: 'Urganch, Maxfiy koʻcha 5', note: 'maxfiy izoh', items: [{ productId: pid, quantity: 1 }], paymentMethod: 'cash' }, who?.auth)).data.order, set = (o, status) => call(`/admin/orders/${o.id}/status`, { method: 'PATCH', auth: owner, body: { status } }), to = async (...t) => { await pause(700); return got.filter(m => t.includes(m.token)); };
  const T = tok('ali'), G = tok('guli'), PHONE = tok('android'), reg = (t, who, x = {}) => post('/customer/web-push', { token: t, ...x }, who?.auth);
  // ---------- off ----------
  check(!('webPush' in (await call('/storefront')).data) && (await reg(T, ali)).status === 404 && rows().length === 0, 'switched off: the site is told nothing, no browser can register');
  await post('/customer/push-token', { token: PHONE, platform: 'android' }, ali.auth);
  const bind = async (token, who) => post('/customer/push-token', { token, platform: 'android' }, who.auth);
  const prior = tok('prior');
  await bind(prior, guli);
  const registration = await post('/customer/push-token', { token: G, previousToken: prior, platform: 'android' }, guli.auth);
  check(registration.status === 200 && !sql("SELECT token FROM push_tokens").some(r => r.token === prior), 'rotation retires prior device token');
  const o = await order(ali);
  const x = await Promise.all([set(o, 'confirmed'), set(o, 'confirmed')]);
  const m = await to(G, PHONE);
  check(x.filter(r => r.status === 200).length === 1 && m.length === 1 && m[0].token === PHONE && m[0].data.orderId === String(o.id) && m[0].android, 'mock FCM customer confirmed once, correct recipient and order id');
  await bind(PHONE, guli);
  const n = await order(ali);
  await set(n, 'confirmed');
  check((await to(PHONE)).length === 1, 'rebound device no longer gets A notices');
  const z = await order(guli);
  await set(z, 'confirmed');
  check((await to(PHONE)).filter(v => v.data.orderId === String(z.id)).length === 1, 'rebound device gets B notice once');
  const second = 'Customer ' + (await post('/auth/login', { phone: guli.phone, password: 'Mijoz-parol-2026' })).data.token;
  const other = tok('second');
  check((await bind(other, { auth: second })).status === 200, 'same customer has another live session');
  const bye = await post('/auth/logout', {}, guli.auth);
  const lost = await call('/auth/me', { auth: guli.auth });
  check(bye.status === 200 && lost.status === 401, 'customer logout HTTP 200 then auth/me HTTP 401');
  await set(z, 'cancelled');
  const after = await to(PHONE, G);
  check(!after.some(v => v.data.orderId === String(z.id) && v.data.title?.includes('bekor')), 'logged out B gets no cancellation on either device');
  check((await to(other)).some(v => v.data.orderId === String(z.id) && v.data.title.includes('bekor')), 'another active session still receives its message');
  await post('/auth/logout', {}, second);
  check(after.some(v => v.data.orderId === String(z.id) && v.data.binding === registration.data.binding && v.data.binding !== m[0].data.binding), 'queued messages identify only the matching session');
  check((await bind(PHONE, guli)).status === 401 && sql("SELECT token FROM push_tokens WHERE audience='customer'").length === 0, 'late registration rejected and no orphan tokens');
}
catch (e) {
  check(false, 'script completed', String(e?.stack || e));
}
finally {
  await w.stop();
  mock.close();
  rmSync(tmp, { recursive: true, force: true });
}
const failed = results.filter(x => !x).length;
console.log(`PASS ${results.length - failed} · FAIL ${failed}`);
process.exit(failed ? 1 : 0);
