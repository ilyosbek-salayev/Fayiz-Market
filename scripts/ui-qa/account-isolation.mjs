// Run after build-pwa.mjs. Synthetic users, isolated D1 and a deliberately late order response.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { PASSWORD, pause, register, serveApps, startWorker } from '../ops/measure/lib.mjs';

const w = await startWorker({ port: 18261, flags: 'none', entry: '' });
let browser, web;
try {
  web = await serveApps(w.API, 18262);
  const post = async (path, body, auth) => (await w.call(path, { method: 'POST', body, auth })).data;
  const owner = { email: 'qa-owner@example.invalid', password: PASSWORD };
  await post('/admin/bootstrap', owner);
  const auth = 'Bearer ' + (await post('/admin/login', owner)).token;
  const categoryId = (await post('/admin/categories', { name: 'Test', slug: 'test' }, auth)).id;
  await post('/admin/products', { name: 'Test watch', slug: 'watch', categoryId, price: 120000, stock: 5, description: '', images: [], active: true, featured: true }, auth);
  const a = await register(w, '+998900000001', 'QA Alpha'), b = await register(w, '+998900000002', 'QA Beta');
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const p = await browser.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument(() => {
    window.FayzNative = {
      pushToken: () => 'synthetic-customer-device-abc',
      pushBinding: value => { window.bound = value; },
      pushSignedIn: on => { if (!on) window.bound = ''; },
      acknowledgeOrder: id => { window.acknowledged = id; },
    };
  });
  await p.goto(web.UI + '/app/');
  const click = async (name, selector = 'button') => {
    const h = await p.waitForFunction((s, n) => [...document.querySelectorAll(s)].find(x => x.offsetWidth && !x.disabled && x.innerText.includes(n)), {}, selector, name);
    await h.evaluate(e => e.click());
    await h.dispose();
  };
  const signIn = async (who, name) => {
    await click('Boshqa usull');
    const phone = '.auth-form input[type=tel]';
    await p.waitForSelector(phone);
    await p.click(phone, { count: 3 }); await p.keyboard.press('Backspace');
    await p.type(phone, who.phone);
    await p.type('.auth-form input[type=password]', 'Mijoz-parol-2026');
    await click('Kirish', '.auth-form .btn-primary');
    await p.waitForFunction(n => document.querySelector('.account-panel .account-row strong')?.innerText === n, {}, name);
  };
  await click('Profil', '.tabbar button');
  await signIn(a, 'QA Alpha');
  await click('Xaritada tanlash yoki yozish');
  await p.waitForSelector('.address-sheet textarea');
  await p.type('.address-sheet textarea', 'QA Alpha street 123');
  await click('Shu joyni tasdiqlash');
  await click('Bosh sahifa', '.tabbar button');
  await p.waitForSelector('.pcard-add');
  await p.$eval('.pcard-add', e => e.click());
  await click('Savat', '.tabbar button');
  await click('Buyurtma berish', '.action-bar button');
  await click('Buyurtmani yuborish', '.sheet button');
  await p.waitForSelector('.order-list > *');
  const order = (await w.call('/customer/orders', { auth: a.auth })).data.orders[0];
  assert.ok(order.id);
  console.log('PASS A order created from checkout');
  await p.waitForFunction(() => !!window.bound);
  const firstBinding = await p.evaluate(() => window.bound);
  await p.evaluate(id => window.dispatchEvent(new CustomEvent('fayz-open-order',{detail:String(id)})),order.id);
  await p.waitForFunction(id => window.acknowledged === String(id) && document.querySelector('.sheet')?.innerText.includes('QA Alpha street 123'),{},order.id);
  console.log('PASS mock native tap opens A order and delivery address');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('.sheet'));
  // Hold the already received response at the browser boundary until B has signed in.
  await p.evaluate(() => {
    const original = window.fetch;
    window.fetch = async (...args) => {
      const r = await original(...args);
      if (String(args[0]).endsWith('/customer/orders') && !window.releaseQA) {
        await new Promise(resolve => { window.releaseQA = resolve; });
      }
      return r;
    };
  });
  await p.$eval('[aria-label="Yangilash"]', e => e.click());
  await p.waitForFunction(() => !!window.releaseQA);
  await click('Profil', '.tabbar button');
  await click('Chiqish');
  await p.waitForFunction(() => !localStorage.fayz_customer_token);
  assert.equal(await p.evaluate(() => document.body.innerText.includes('QA Alpha')), false);
  assert.equal(await p.evaluate(() => window.bound), '');
  await signIn(b, 'QA Beta');
  await p.waitForFunction(old => !!window.bound && window.bound !== old, {},firstBinding);
  console.log('PASS logout disables native push and B binds a different session');
  const bid = (await w.call('/auth/me', {auth:b.auth})).data.customer.id;
  await p.evaluate(() => window.releaseQA());
  await pause(200);
  assert.equal((await w.call('/customer/orders', { auth: b.auth })).data.orders.length, 0);
  console.log('PASS B API excludes A');
  const errors = [];
  const check = (ok, label) => { if (!ok) errors.push(label); console.log(ok ? 'PASS' : 'FAIL', label); };
  check(await p.evaluate(() => !document.body.innerText.includes('QA Alpha') && document.querySelector('input[placeholder="Ismingiz"]')?.value !== 'QA Alpha'), 'B profile has no A address or name');
  check(await p.evaluate((n, id) => Object.keys(localStorage).filter(k => k.startsWith('customer:' + id + ':') || k.startsWith('fayz_')).every(k => !/QA Alpha/.test(localStorage[k]) && !localStorage[k]?.includes(n)), order.orderNumber, bid), 'B active cache is clean');
  const updated = await w.call('/admin/orders/' + order.id + '/status', { method: 'PATCH', auth, body: { status: 'confirmed' } });
  assert.equal(updated.status, 200);
  for (const reload of [false, true]) {
    if (reload) { await p.reload(); await p.waitForFunction(() => !!window.bound); }
    const loaded = p.waitForResponse(r => r.url().endsWith('/customer/orders') && r.status() === 200);
    await click('Buyurtmalar', '.tabbar button'); await loaded; await pause(700);
    check(await p.evaluate(n => !document.body.innerText.includes(n), order.orderNumber), reload ? 'No A order after reload' : 'No A order or delayed reply on B screen');
    check(await p.evaluate((id, b) => !JSON.parse(localStorage['customer:' + b + ':fayz_notice_log'] || '[]').some(x => x.orderId === id), order.id, bid), 'No A notice on B');
  }
  const denied = p.waitForResponse(r => new URL(r.url()).pathname === '/orders/' + order.id);
  await p.evaluate(id => window.dispatchEvent(new CustomEvent('fayz-open-order',{detail:String(id)})),order.id);
  check([403,404].includes((await denied).status()),'B cannot open an old notification for A');
  await p.evaluate(() => document.querySelector('.order-list > *')?.click()); await pause(300);
  check(await p.evaluate(() => !document.body.innerText.includes('QA Alpha street 123')), 'No A order address in detail');
  const other = await browser.newPage();
  await other.goto(web.UI + '/app/');
  await other.evaluate(() => localStorage.removeItem('fayz_customer_token'));
  await p.bringToFront();
  await p.waitForFunction(() => !document.querySelector('.order-list') && !localStorage.fayz_customer_token);
  await click('Profil', '.tabbar button');
  await p.waitForFunction(() => !document.body.innerText.includes('QA Beta') && document.body.innerText.includes('Boshqa usull'));
  check(true, 'Another tab signs out, B disappears here');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close(); web?.close(); await w.stop();
}
