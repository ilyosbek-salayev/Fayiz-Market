// READ-ONLY production check of the Admin PWA at iPhone size: loads /admin-app/, service worker, login screen,
// console/CSP errors. Never signs in.   node scripts/ui-qa/admin-pwa-production.mjs <screenshot.png>
import puppeteer from 'puppeteer-core';
const URL_ = 'https://fayz-market-api.ilyosbeksalayev240.workers.dev/admin-app/';
const b = await puppeteer.launch({ executablePath: `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless: true });
const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const errs = []; p.on('response', res => { if (res.status() >= 400) errs.push(res.status() + ' ' + res.url()); }); p.on('console', m => { if (m.type() === 'error' || /Content Security Policy|Refused/.test(m.text())) errs.push(m.text().slice(0, 160)); }); p.on('pageerror', e => errs.push('pageerror ' + e.message));
const r = await p.goto(URL_, { waitUntil: 'networkidle0' });
await p.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.ready, { timeout: 15000 });
const sw = await p.evaluate(async () => (await navigator.serviceWorker.ready).scope);
const login = await p.evaluate(() => !!document.querySelector('input[type=password]'));
await p.screenshot({ path: process.argv[2] });
console.log(JSON.stringify({ status: r.status(), sw, loginForm: login, errors: errs }));
await b.close();
