import assert from 'node:assert/strict';
import { startWorker, serveApps, PASSWORD, pause } from '../ops/measure/lib.mjs';
import puppeteer from 'puppeteer-core';
const w = await startWorker({ port: 18241, flags: 'none', entry: '' }), web = await serveApps(w.API, 18242);
let b;
try {
  const body = { email: 'admin@example.invalid', password: PASSWORD };
  await w.call('/admin/bootstrap', { method: 'POST', body });
  const t = (await w.call('/admin/login', { method: 'POST', body })).data.token, auth = 'Bearer ' + t;
  w.sql("WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<2004) INSERT INTO orders(order_number,access_hash,customer_name,phone,address,status,total) SELECT 'QA-'||i,lower(hex(randomblob(32))),'QA Test','+998900000001','QA Street',CASE WHEN i>2001 THEN 'confirmed' ELSE 'new' END,CASE WHEN i>2001 THEN 15000 ELSE 10000 END FROM n");
  async function totals(received, refunded) {
    for (const part of ['', '?part=live']) {
      const today = (await w.call('/admin/reports/summary' + part, { auth })).data.today;
      assert.deepEqual(today, { orders: 2004, total: 20055000, received, refunded });
      console.log('PASS today', part || 'full', today);
    }
  }
  await totals(0, 0);
  const change = async (path, body = {}) => {
    const result = await w.call('/admin/orders/2002/' + path, { method: 'POST', auth, body });
    assert.equal(result.status, 200, result.data.error?.message);
  };
  await change('payment/confirm');
  await totals(15000, 0);
  await change('refund', { reason: 'QA synthetic return' });
  await totals(15000, 15000);
  // Money is reported on the day it moved, independently of the order creation date.
  w.sql("UPDATE payments SET created_at=datetime('now','-2 days') WHERE order_id=2002");
  await totals(0, 15000);
  w.sql("UPDATE payments SET created_at=CURRENT_TIMESTAMP WHERE order_id=2002");
  await totals(15000, 15000);
  b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const p = await b.newPage();
  let pages = 0;
  p.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/admin/orders' && url.searchParams.get('afterId')) {
      assert.equal(url.searchParams.get('limit'), '50');
      pages++;
    }
  });
  p.setDefaultTimeout(45000);
  await p.setViewport({ width: 1280, height: 900 });
  await p.evaluateOnNewDocument(token => { sessionStorage.setItem('fayz_admin_token', token); const create = URL.createObjectURL.bind(URL); URL.createObjectURL = x => { if (x.type.includes('csv'))
    x.text().then(s => window.csv = s); return create(x); }; const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download)
    return c.call(this); }; }, t);
  await p.goto(web.UI + '/admin-app/', { waitUntil: 'networkidle0' });
  await pause(800);
  assert.match(await p.$eval('.today-card', e => e.innerText.replace(/\s+/g, ' ')), /Bugungi buyurtmalar summasi.*20 055 000.*Bugun tushgan pul.*15 000.*Bugun qaytarilgan pul.*15 000/);
  console.log('PASS dashboard labels and values');
  await p.evaluate(() => [...document.querySelectorAll('.side-nav button')].find(e => e.ariaLabel?.startsWith('Buyurtmalar')).click());
  await p.waitForSelector('.orders-table tbody tr');
  for (const [status, count, sum] of [['confirmed', 3, 45000], ['new', 2001, 20010000]]) {
    await p.select('.list-tools select', status);
    await pause(1100);
    const total = (await w.call('/admin/orders?status=' + status, { auth })).data.total;
    await p.evaluate(() => { window.csv = null; [...document.querySelectorAll('.tool-acts button')].find(e => e.innerText.includes('Eksport')).click(); });
    await p.waitForFunction(() => !!window.csv);
    await pause(400);
    const result = await p.evaluate(status => {
      const rows = window.csv.trim().split(/\r?\n/).slice(1);
      return [rows.length, rows.reduce((n, r) => n + Number(r.split(",").at(-3).replaceAll("\"", "")), 0), new Set(rows.map(r => r.split(',')[0])).size, rows.every(r => /^QA-\d+,/.test(r) && (Number(r.split(',')[0].slice(3)) <= 2001) === (status === 'new'))]; }, status);
    if (status === 'new') {
      assert.equal(pages, 40);
      console.log('PASS 41 pages including 40 cursor requests, limit 50');
    }
    assert.equal(total, count);
    assert.deepEqual(result, [count, sum, count, true]);
    console.log('PASS', status, JSON.stringify({ total, count, sum, result }));
  }
}
finally {
  await b?.close();
  web.close();
  await w.stop();
}
