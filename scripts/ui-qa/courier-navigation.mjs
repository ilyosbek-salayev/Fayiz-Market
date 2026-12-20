// Run after build-pwa.mjs. Local Worker, disposable D1/R2, local road graph and simulated GPS.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { PASSWORD, ROOT, pause, serveApps, startWorker } from '../ops/measure/lib.mjs';

const maps = path.join(process.env.MAP_BUILD || path.join(process.env.HOME, 'FayzMarket-MapBuild'), 'publish/maps/v1');
const region = JSON.parse(readFileSync(path.join(maps, 'manifest.json'), 'utf8')).regions[0];
const store = { lat: 41.5506, lng: 60.6335 }, customer = { lat: 41.5571, lng: 60.6201 };
const features = ['map_engine', 'navigation', 'navigation_eta', 'route_sync'];
const w = await startWorker({ port: 18621, flags: features.join(','), entry: '' });
let site, browser;
try {
  const api = async (url, auth, body, method = body ? 'POST' : 'GET') => {
    // Local R2 provisioning can outlast the Worker's idle connection between setup requests.
    const r = await w.call(url, { method, auth, body, headers: { Connection: 'close' } });
    assert.ok(r.status < 300, `${method} ${url}: ${r.status} ${r.data?.code || ''}`);
    return r.data;
  };
  const user = name => ({ email: name + '@example.invalid', password: PASSWORD });
  const login = async name => 'Bearer ' + (await api('/admin/login', null, user(name))).token;
  await api('/admin/bootstrap', null, user('owner'));
  const owner = await login('owner');
  const { id: courierId } = await api('/admin/users', owner, { ...user('courier'), role: 'courier', name: 'QA Courier', phone: '+998900000021' });
  const courier = await login('courier');
  for (const key of features) await api('/admin/features/' + key, owner, { enabled: true }, 'PUT');
  for (const file of ['manifest.json', region.graph.path, ...region.offline.files.map(f => f.path)]) {
    execFileSync('npx', ['wrangler', 'r2', 'object', 'put', 'fayz-market-images/maps/v1/' + file, '--file', path.join(maps, file), '--local', '--persist-to', w.db], { cwd: path.join(ROOT, 'apps/api'), stdio: 'ignore' });
  }
  await api('/admin/store', owner, { placeName: 'QA', address: 'QA store', ...store }, 'PUT');
  const { id: categoryId } = await api('/admin/categories', owner, { name: 'QA', slug: 'qa' });
  const { id: productId } = await api('/admin/products', owner, { name: 'QA cable', slug: 'qa-cable', categoryId, price: 59000, description: '', stock: 9, images: [], active: true, featured: true });
  const assign = async location => {
    const { order } = await api('/orders', null, { customerName: 'QA Buyer', phone: location ? '+998900000022' : '+998900000023', address: 'QA ko‘chasi 12', items: [{ productId, quantity: 1 }], location });
    await api('/admin/orders/' + order.id + '/status', owner, { status: 'confirmed' }, 'PATCH');
    await api('/admin/orders/' + order.id + '/assign', owner, { courierId });
    return order;
  };
  const order = await assign(customer);
  const status = async () => {
    const d = await api('/courier/deliveries/' + order.id, courier);
    return [d.delivery.status, d.delivery.version, d.order.status];
  };
  const tracking = () => api('/orders/' + order.id + '/tracking', 'Order ' + order.accessToken);
  site = await serveApps(w.API, 18622);
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || path.join(process.env.HOME, 'Desktop/Google Chrome.app/Contents/MacOS/Google Chrome'),
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
  const ctx = await browser.createBrowserContext();
  await ctx.overridePermissions(site.UI, ['geolocation']);
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.setRequestInterception(true);
  p.on('request', r => /^https?:/.test(r.url()) && new URL(r.url()).origin !== site.UI ? r.abort() : r.continue());
  // Record the browser handoff without ever contacting a third-party map.
  await p.evaluateOnNewDocument(() => { window.links = []; window.open = url => { window.links.push(url); return null; }; });
  const links = () => p.evaluate(() => window.links);
  const click = async label => {
    const btn = await p.waitForFunction(text => [...document.querySelectorAll('button')].find(b => b.offsetWidth && !b.disabled && b.textContent.trim() === text), {}, label);
    await btn.click(); await btn.dispose();
  };
  const open = async row => {
    const card = await p.waitForFunction(n => [...document.querySelectorAll('.delivery-card')].find(b => b.textContent.includes(n)), {}, row.orderNumber);
    await card.click(); await card.dispose();
    await p.waitForSelector('.courier-actions');
  };
  const gps = (point, offset = 0) => p.setGeolocation({ latitude: point.lat + offset, longitude: point.lng, accuracy: 9 });
  const external = async point => {
    const count = (await links()).length;
    await click('Tashqi xarita ilovasida ochish');
    const urls = await links();
    assert.equal(urls.length, count + 1);
    assert.equal(new URL(urls.at(-1)).searchParams.get('destination'), point.lat + ',' + point.lng);
  };
  const navigate = async (stage, toStore) => {
    const before = await status(), opened = await links();
    assert.equal(before[0], stage);
    const target = toStore ? 'Doʻkonga' : 'Mijozga';
    const origin = toStore ? customer : store;
    await gps(origin);
    const sync = [];
    const record = r => {
      if (r.url().endsWith('/route-sync')) {
        const { leg, version } = JSON.parse(r.request().postData());
        sync.push({ leg, version, status: r.status() });
      }
    };
    p.on('response', record);
    await click(target + ' navigatsiya');
    await p.waitForFunction(n => document.querySelector('.nav-screen') || window.links.length > n, {}, opened.length);
    assert.deepEqual(await links(), opened, stage + ': primary navigation must stay in the app');
    assert.equal(await p.$eval('.nav-screen .nav-top strong', el => el.textContent), target);
    // Headless Chrome may wait for a changed position before delivering the next synthetic fix.
    for (let i = 1; i <= 30 && !sync.length; i++) { await pause(400); await gps(origin, i % 2 * 0.00001); }
    p.off('response', record);
    await p.waitForSelector('.nav-screen .nav-card.maneuver');
    await p.waitForSelector('.nav-screen .eta > div:nth-child(2) strong');
    assert.deepEqual(await status(), before, stage + ': delivery version and order status');
    assert.equal(sync[0]?.leg, toStore ? 'to_store' : 'to_customer');
    assert.equal(sync[0].status, 200, stage + ': route sync');
    const tr = await tracking();
    if (toStore) { assert.equal(tr.route, null); assert.equal(tr.courier, null); }
    else {
      assert.ok(tr.courier?.live && tr.route?.polyline && tr.route.etaAt, 'customer receives position, route and ETA');
      assert.equal(tr.route.version, sync[0].version);
    }
    await p.click('.nav-screen [aria-label="Navigatsiyani yopish"]');
    await p.waitForSelector('.courier-actions');
    assert.deepEqual(await links(), opened);
    assert.deepEqual(await status(), before);
    await external(toStore ? store : customer);
    console.log('PASS', stage, target, 'route, ETA, unchanged status, explicit external link');
  };
  await gps(customer);
  await p.goto(site.UI + '/admin-app/');
  await p.waitForSelector('input[type=email]');
  await p.type('input[type=email]', user('courier').email);
  await p.type('input[type=password]', PASSWORD);
  await click('Kirish');
  await open(order);
  assert.ok((await p.$eval('.courier-facts', e => e.innerText)).replace(/\D/g, '').includes('998900000022'), 'active courier can read the contact number');
  assert.deepEqual(await links(), []);
  await navigate('assigned', true);
  await p.click('.courier-top .icon-btn');
  // Reset the in-memory counter as a cold app restart would.
  await p.reload({ waitUntil: 'networkidle0' });
  await open(order);
  await click('Qabul qilish'); await p.waitForFunction(() => document.body.innerText.includes('Mahsulotni oldim'));
  await navigate('accepted', true);
  await click('Mahsulotni oldim'); await p.waitForFunction(() => document.body.innerText.includes('Yoʻlga chiqdim'));
  await navigate('picked_up', false);
  await click('Yoʻlga chiqdim'); await p.waitForFunction(() => document.body.innerText.includes('Manzilga yetib keldim'));
  await navigate('on_the_way', false);

  const written = await assign();
  await p.click('.courier-top .icon-btn');
  await open(written);
  await click('Qabul qilish'); await click('Mahsulotni oldim');
  await p.waitForSelector('.text-address-card');
  assert.match(await p.$eval('.text-address-card', el => el.textContent), /QA ko‘chasi 12/);
  assert.doesNotMatch(await p.$eval('.courier-shell', el => el.innerText), /Mijozga navigatsiya|Tashqi xarita ilovasida ochish/);
  console.log('PASS written address without invented destination');

  await api('/admin/features/navigation', owner, { enabled: false }, 'PUT');
  await p.reload({ waitUntil: 'networkidle0' });
  await open(order);
  const text = await p.$eval('.courier-shell', el => el.innerText);
  assert.match(text, /Fayz navigatsiyasi.*yoqilmagan/);
  assert.doesNotMatch(text, /Mijozga navigatsiya/);
  assert.deepEqual(await links(), []);
  await external(customer);
  console.log('PASS navigation disabled: reason and explicit external link');
} finally {
  await browser?.close(); site?.close(); await w.stop();
}
