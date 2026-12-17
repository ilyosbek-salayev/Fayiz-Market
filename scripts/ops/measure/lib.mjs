// Shared by the Phase 14 measuring scripts: an isolated local Worker of this run with a synthetic shop. Nothing here can
// reach Cloudflare: the base address is always 127.0.0.1 and the database is a new temporary folder.
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, request as proxyRequest } from 'node:http';
import { connect } from 'node:net';
import { readFile } from 'node:fs/promises';
import { cpSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(process.env.MEASURE_ROOT || new URL('../../..', import.meta.url).pathname);
export const pause = ms => new Promise(r => setTimeout(r, ms));
export const ALL_FLAGS = 'promotions,loyalty,crm,inventory,finance,delivery_notifications,smart_search,chat,notification_center,map_engine,map_offline,map_search,navigation,navigation_offline,navigation_matching,navigation_eta,road_closures,route_sync,live_delivery,courier_management,background_location,multi_stop_delivery,entrance_intelligence,eta_calibration,offline_overlay_cache';
export const quantile = (list, q) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : 0; };

export async function startWorker({ port, flags = ALL_FLAGS, entry = 'scripts/ops/measure/worker.ts', environment = 'development', root = ROOT, from = '' }) {
  const API = `http://127.0.0.1:${port}`;
  if (await fetch(API + '/health').then(() => true, () => false)) { console.error(`Port ${port} is already in use`); process.exit(2); }
  const dir = mkdtempSync(path.join(tmpdir(), 'fayz-p14-')), db = path.join(dir, 'db'), log = path.join(dir, 'worker.log');
  const fd = openSync(log, 'a'); if (from) cpSync(from, db, { recursive: true });
  const child = spawn('bash', [path.join(root, 'scripts/deploy-qa/local-worker.sh'), db], { env: { ...process.env, QA_PORT: String(port), QA_FEATURE_PREVIEW: flags, QA_ENVIRONMENT: environment, ...(entry ? { QA_ENTRY: path.join(root, entry) } : {}), ...(from ? { QA_REUSE_DB: '1' } : {}) }, stdio: ['ignore', fd, fd], detached: true });
  let health = null;
  for (let i = 0; i < 360 && !health; i++) { health = await fetch(API + '/health').then(r => (r.ok ? r.json() : null), () => null); if (!health) { if (child.exitCode !== null) break; await pause(500); } }
  if (!health) { console.error(readFileSync(log, 'utf8').slice(-2000)); process.exit(1); }
  const call = async (p, { method = 'GET', body, auth, headers = {}, raw } = {}) => {
    const r = await fetch(API + p, { method, headers: { ...(raw ? {} : { 'Content-Type': 'application/json' }), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    const buf = Buffer.from(await r.arrayBuffer()); let data = null; try { data = JSON.parse(buf.toString()); } catch { /* not JSON */ }
    return { status: r.status, data, bytes: buf.length, headers: r.headers };
  };
  const execSql = (args) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'fayz-market', '--local', '--persist-to', db, '--json', ...args], { cwd: path.join(ROOT, 'apps/api'), encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1' } });
  const sql = command => JSON.parse(execSql(['--command', command]))[0].results;
  const sqlFile = text => { const f = path.join(dir, `seed-${randomBytes(4).toString('hex')}.sql`); writeFileSync(f, text); execSql(['--file', f, '--yes']); };
  const measured = async (reset = true) => (await call('/__measure' + (reset ? '?reset=1' : ''))).data;
  const stop = async () => { try { process.kill(-child.pid); } catch { /* gone */ } for (let i = 0; i < 50 && child.exitCode === null && child.signalCode === null; i++) await pause(100); if (!process.env.KEEP_DIR) rmSync(dir, { recursive: true, force: true }); };
  return { API, dir, db, log, health, call, sql, sqlFile, measured, stop };
}

const PNG = (seed) => { // a valid small PNG followed by padding, so each picture is distinct and about 60 KB
  const head = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  return Buffer.concat([head, Buffer.from(createHash('sha256').update('p' + seed).digest('hex')), randomBytes(60_000)]);
};
export const PASSWORD = 'Phase14Check-2026-local';
/** Synthetic shop: `products` goods in 12 categories, `customers` accounts, `orders` finished orders over 90 days + 12 open ones. */
export async function seedShop(w, { products = 500, customers = 1000, orders = 3000, pictures = 48 } = {}) {
  const { call, sqlFile } = w, mail = r => `p14-${r}@example.invalid`;
  await call('/admin/bootstrap', { method: 'POST', body: { email: mail('owner'), password: PASSWORD } });
  const login = async r => 'Bearer ' + (await call('/admin/login', { method: 'POST', body: { email: mail(r), password: PASSWORD } })).data?.token;
  const owner = await login('owner');
  for (const [n, role] of [['manager', 'manager'], ['courier', 'courier'], ['courier2', 'courier']]) await call('/admin/users', { method: 'POST', auth: owner, body: { email: mail(n), password: PASSWORD, role, name: n, phone: '+998901112233' } });
  const urls = [];
  for (let i = 0; i < pictures; i++) { const r = await call('/admin/images', { method: 'POST', auth: owner, raw: true, body: PNG(i), headers: { 'Content-Type': 'image/png' } }); if (r.status !== 201 && r.status !== 200) throw new Error('image ' + r.status + JSON.stringify(r.data)); urls.push(r.data.url); }
  const n = k => `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<${k}) `;
  const words = ['Soat', 'Sumka', 'Quloqchin', 'Gʻilof', 'Kabel', 'Koʻzoynak', 'Uzuk', 'Kamar', 'Hamyon', 'Zaryadlovchi', 'Kolonka', 'Himoya oynasi'];
  const pick = (list, expr) => `CASE (${expr})%${list.length} ${list.map((x, i) => `WHEN ${i} THEN '${x.replace(/'/g, "''")}'`).join(' ')} END`;
  sqlFile([
    `${n(12)}INSERT INTO categories(name,slug) SELECT ${pick(words, 'i-1')}||'lar','cat-'||i FROM n;`,
    `${n(products)}INSERT INTO products(name,slug,description,category_id,price,stock,active,featured,created_at) SELECT ${pick(words, 'i')}||' '||${pick(['Samsung', 'Apple', 'Honor', 'Redmi', 'Casio', 'Xiaomi', 'Sony'], 'i/12')}||' model '||i,'p-'||i,'Sinov mahsuloti '||i||'. Haqiqiy katalog emas.',(SELECT id FROM categories WHERE slug='cat-'||(1+i%12)),20000+(i*7919%480)*1000,100000,1,i%25=0,datetime('now','-'||((${products}-i)*200/${products})||' days') FROM n;`,
    `CREATE TABLE seed_urls(i INTEGER PRIMARY KEY,u TEXT);INSERT INTO seed_urls VALUES ${urls.map((u, i) => `(${i},'${u}')`).join(',')};`,
    `INSERT INTO product_images(product_id,url,position) SELECT id,(SELECT u FROM seed_urls WHERE i=id%${urls.length}),0 FROM products;`, 'DROP TABLE seed_urls;',
    `${n(customers)}INSERT INTO customers(phone,phone_verified_at,name,created_at) SELECT '+99893'||printf('%07d',i),CURRENT_TIMESTAMP,'Mijoz '||i,datetime('now','-'||(i%120)||' days') FROM n;`,
    `INSERT INTO customer_sessions(token_hash,customer_id,expires_at) SELECT lower(hex(randomblob(32))),id,datetime('now','+30 days') FROM customers;`,
    `${n(orders)}INSERT INTO orders(order_number,access_hash,customer_name,phone,address,total,created_at,updated_at,customer_id) SELECT 'P14-'||i,lower(hex(randomblob(32))),'Mijoz '||(1+i%${customers}),'+99893'||printf('%07d',1+i%${customers}),'Urganch, sinov koʻchasi '||i,0,datetime('now','-'||((${orders}-i)*90*1440/${orders})||' minutes'),datetime('now','-'||((${orders}-i)*90*1440/${orders})||' minutes'),(SELECT id FROM customers WHERE phone='+99893'||printf('%07d',1+i%${customers})) FROM n;`,
    `INSERT INTO order_items(order_id,product_id,name,price,quantity) SELECT o.id,p.id,p.name,p.price,1+o.id%2 FROM orders o JOIN products p ON p.id=1+(o.id*37)%${products};`,
    `INSERT INTO order_items(order_id,product_id,name,price,quantity) SELECT o.id,p.id,p.name,p.price,1 FROM orders o JOIN products p ON p.id=1+(o.id*53+7)%${products} WHERE o.id%2=0;`,
    `UPDATE orders SET total=(SELECT SUM(price*quantity) FROM order_items i WHERE i.order_id=orders.id);`,
    `INSERT INTO stock_reservations(order_id) SELECT id FROM orders WHERE id NOT IN (SELECT order_id FROM stock_reservations);`,
    `INSERT INTO order_events(order_id,actor_type,event,created_at) SELECT id,'customer','created',created_at FROM orders;`,
    `INSERT INTO notifications(audience,order_id,kind,title,body,created_at) SELECT 'staff',id,'order_new','Yangi buyurtma',order_number,created_at FROM orders;`,
    `UPDATE orders SET status='cancelled',payment_status='cancelled' WHERE id%33=0;`,
    `UPDATE orders SET status='confirmed' WHERE status='new' AND id<=${orders - 12};`, `UPDATE orders SET status='preparing' WHERE status='confirmed';`,
    `UPDATE orders SET status='shipped' WHERE status='preparing';`, `UPDATE orders SET status='delivered' WHERE status='shipped';`,
    `INSERT INTO order_events(order_id,actor_type,event,created_at) SELECT id,'staff','status',datetime(created_at,'+1 hour') FROM orders WHERE status='delivered';`,
    `INSERT INTO order_events(order_id,actor_type,event,created_at) SELECT id,'staff','payment',datetime(created_at,'+2 hours') FROM orders WHERE status='delivered';`,
    `INSERT INTO payments(order_id,amount,method,recorded_by,created_at) SELECT id,total,'cash',1,datetime(created_at,'+2 hours') FROM orders WHERE status='delivered';`,
    `UPDATE orders SET payment_status='paid',paid_at=datetime(created_at,'+2 hours') WHERE status='delivered';`,
    `INSERT INTO deliveries(order_id,courier_id,status,assigned_at,updated_at) SELECT id,(SELECT id FROM admins WHERE email='${mail('courier')}'),'confirmed',created_at,datetime(created_at,'+1 hour') FROM orders WHERE status='delivered' AND id%2=0;`,
    `INSERT INTO deliveries(order_id,courier_id,status,assigned_at,updated_at) SELECT id,(SELECT id FROM admins WHERE email='${mail('courier2')}'),'confirmed',created_at,datetime(created_at,'+1 hour') FROM orders WHERE status='delivered' AND id%2=1;`,
  ].join('\n'));
  for (const f of ALL_FLAGS.split(',')) await call('/admin/features/' + f, { method: 'PUT', auth: owner, body: { enabled: true } });
  const policy = await call('/admin/commerce/policy', { method: 'PUT', auth: owner, body: { approved: false, baseVersion: 0, config: { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [] } } } });
  const crm = await call('/admin/crm/policy', { method: 'PUT', auth: owner, body: { approved: false, baseVersion: 0, config: { newDays: 30, repeatOrders: 4, frequent: { orders: 2, days: 30 }, dormantDays: 90, orderBands: [], spendBands: [] } } });
  if (process.env.MEASURE_DEBUG) console.log('policies', policy.status, crm.status, JSON.stringify(crm.data).slice(0, 300));
  const manager = await login('manager'), courier = await login('courier');
  const staffId = Object.fromEntries((w.sql("SELECT id,email FROM admins")).map(r => [r.email.slice(4).split('@')[0], r.id]));
  return { owner, manager, courier, login, staffId, urls };
}
/** The courier's own buttons, in order: accept, pickup, depart, arrive, handover. */
export async function courierSteps(w, courier, id, count) {
  for (const action of ['accept', 'pickup', 'depart', 'arrive', 'handover'].slice(0, count)) {
    const { version } = (await w.call('/courier/deliveries/' + id, { auth: courier })).data.delivery, r = await w.call(`/courier/deliveries/${id}/${action}`, { method: 'POST', auth: courier, body: { version } });
    if (r.status !== 200) throw new Error(`${action}: ${r.status} ${JSON.stringify(r.data)}`);
  }
}
export async function register(w, phone, name = 'Sinov Mijoz') {
  const otp = await w.call('/auth/otp', { method: 'POST', body: { phone, purpose: 'register' } });
  const r = await w.call('/auth/register', { method: 'POST', body: { phone, code: otp.data?.devCode, password: 'Mijoz-parol-2026', name } });
  if (!r.data?.token) throw new Error('register ' + JSON.stringify([otp.data, r.data])); return { auth: 'Customer ' + r.data.token, id: r.data.customer.id, phone };
}

const MIME = { js: 'text/javascript', css: 'text/css', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', json: 'application/json', webmanifest: 'application/manifest+json', html: 'text/html' };
/** The built apps on one origin with the Worker, as in production: files are served here (static assets never reach the
 *  Worker, as on Cloudflare), everything else — WebSockets too — goes to the Worker. */
export async function serveApps(api, port, root = ROOT) {
  const target = new URL(api), PWA = path.join(root, 'build/pwa');
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (/^\/(admin-app|app)\//.test(p)) { const rel = p.endsWith('/') ? p + 'index.html' : p; try { const data = await readFile(path.join(PWA, path.normalize(rel))); res.writeHead(200, { 'Content-Type': MIME[rel.split('.').pop()] || 'application/octet-stream', 'Cache-Control': /\/assets\//.test(rel) ? 'public, max-age=31536000, immutable' : 'no-cache' }); return res.end(data); } catch { res.writeHead(404); return res.end(); } }
    if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
    const remote = proxyRequest({ host: target.hostname, port: target.port, path: req.url, method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    remote.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(remote);
  });
  server.on('upgrade', (req, socket, head) => {
    const up = connect(Number(target.port), target.hostname, () => { up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + req.rawHeaders.reduce((t, x, i) => t + x + (i % 2 ? '\r\n' : ': '), '') + '\r\n'); up.write(head); up.pipe(socket); socket.pipe(up); });
    up.on('error', () => socket.destroy()); socket.on('error', () => up.destroy()); socket.on('close', () => up.destroy()); up.on('close', () => socket.destroy());
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  return { UI: `http://127.0.0.1:${port}`, close: () => { server.closeAllConnections?.(); server.close(); } };
}
