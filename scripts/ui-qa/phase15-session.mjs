// V2.0 Phase 15 — a customer opens the app without a network (found on the owner's Samsung A17): the sign-in must stay. Real Chrome,
// isolated local Worker.   UI_ROOT=<built checkout, default this one> node scripts/ui-qa/phase15-session.mjs
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';
import { ROOT, pause, register, serveApps, startWorker } from '../ops/measure/lib.mjs';

const results = []; const check = (ok, name, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 400)}`); };
const w = await startWorker({ port: 8761, entry: '' }), web = await serveApps(w.API, 8762, process.env.UI_ROOT || ROOT); let b;
try {
  const me = await register(w, '+998901230818', 'Dilnoza Sinov'), token = me.auth.slice(9);
  b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || [`${process.env.HOME}/Desktop/Google Chrome.app`, '/Applications/Google Chrome.app'].find(existsSync) + '/Contents/MacOS/Google Chrome', headless: true, args: ['--no-first-run'] });
  const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true }); let mode = 'ok', asked = 0;
  const cdp = await p.createCDPSession(); await cdp.send('Network.setBypassServiceWorker', { bypass: true }); await p.setRequestInterception(true);
  p.on('request', q => { const api = !/\/app\//.test(new URL(q.url()).pathname); if (/\/auth\/me$/.test(q.url())) asked++; if (!api || mode === 'ok') return void q.continue(); if (mode === 'down') return void q.abort('internetdisconnected'); if (/\/auth\/me$/.test(q.url())) return void q.respond({ status: mode, contentType: 'application/json', body: JSON.stringify({ error: { code: 'X', message: 'Server band' } }) }); q.continue(); });
  const url = 'http://127.0.0.1:8762/app/', open = async m => { mode = m; asked = 0; await p.goto(url, { waitUntil: 'load' }); await p.waitForSelector('.tabbar'); for (let i = 0; i < 60 && !asked; i++) await pause(100); await pause(m === 'down' ? 4000 : 1200); await p.evaluate(() => [...document.querySelectorAll('.tabbar button')].find(x => x.innerText.includes('Profil') || x.innerText.includes('Профиль')).click()); await pause(600); };
  const state = () => p.evaluate(() => ({ token: localStorage.getItem('fayz_customer_token'), text: document.body.innerText.replace(/\s+/g, ' ') })), until = async (f, ms) => { for (let t = 0; t < ms; t += 300) { if (await f()) return true; await pause(300); } return false; };
  await open('ok'); await p.evaluate(t => localStorage.setItem('fayz_customer_token', t), token); await open('ok'); let s = await state(); check(s.token === token && s.text.includes('Dilnoza Sinov'), 'with a network: signed in');
  await open('down'); s = await state(); check(s.token === token, 'opened without a network: the sign-in is kept'); check(s.text.includes('Hisobingiz saqlangan'), 'the profile says that the account opens by itself', s.text.slice(0, 200));
  mode = 'ok'; check(await until(async () => (await state()).text.includes('Dilnoza Sinov'), 25_000), 'network back: signed in again without typing anything');
  for (const code of [503, 429]) { await open(code); s = await state(); check(s.token === token, `server answers ${code}: the sign-in is kept`); }
  mode = 'ok'; await w.call('/auth/logout', { method: 'POST', auth: me.auth }); await open('ok'); s = await state(); check(s.token === null && !s.text.includes('Dilnoza Sinov') && !s.text.includes('Hisobingiz saqlangan'), 'session ended on the server: signed out as before', s.text.slice(0, 200));
} catch (e) { check(false, 'script completed', String(e?.stack || e)); } finally { await b?.close(); web.close(); await w.stop(); }
const failed = results.filter(x => !x).length; console.log(`PASS ${results.length - failed} · FAIL ${failed}`); process.exit(failed ? 1 : 0);
