// V2.0 Phase 08 — Commerce Engine acceptance in the real Customer and Admin APKs on the Android EMULATOR (not a phone).
// Everything is local: debug APKs built with -PfayzApiUrl=http://127.0.0.1:8791 (no Firebase), an isolated Worker
// (QA_PORT=8791 QA_FEATURE_PREVIEW=promotions,loyalty scripts/deploy-qa/local-worker.sh <new dir>) reached by adb reverse.
// Taps and typing are real Android input events; the WebView is only READ through DevTools to find controls and text.
// The API is used for fixtures, the local flags/policy, a code with a 3-second life, and as the independent witness.
//   ANDROID_SERIAL=emulator-5554 node scripts/android-qa/phase08-emulator.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { adb, launch, pause, requireEmulator, screenshot, sh, tapNode, versionOf, webview } from './lib.mjs';

const device = requireEmulator('phase08-emulator.mjs');
const API = 'http://127.0.0.1:8791', C = 'uz.fayzmarket.customer', A = 'uz.fayzmarket.admin', PORTS = { [C]: 9421, [A]: 9422 };
const OUT = process.env.SHOTS || path.join(new URL('../..', import.meta.url).pathname, 'artifacts/reports/phase08/android/run'); mkdirSync(OUT, { recursive: true });
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) : ''}`); console.log(results.at(-1)); return !!ok; };
const call = async (p, method = 'GET', body, auth) => { const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
/** The version code this checkout builds (it rises with every distributed build). */
const codeOf = app => Number(readFileSync(new URL(`../../apps/android/${app}/build.gradle`, import.meta.url), 'utf8').match(/versionCode (\d+)/)[1]);
let shots = 0; const shot = async name => { await pause(500); writeFileSync(path.join(OUT, `${String(++shots).padStart(2, '0')}-${name}.png`), screenshot()); };
const norm = s => String(s).replace(/[  \s]+/g, ' ');
let w = null, pkg = '', origin = null;
/** Brings an app to the front (fresh = new process) and reads where its WebView sits on the screen. */
async function front(p, fresh = false) {
  w?.close(); w = null;
  // WebView writes localStorage to disk with a delay: a process killed in the same second loses its last change (MOB-001).
  if (fresh) { await pause(12_000); sh(`am force-stop ${p}`); } launch(p); pkg = p; w = await webview(p, PORTS[p]);
  await w.waitFor(() => document.readyState === 'complete' && !!document.querySelector('.tabbar, .login-card, .shell'), 30000);
  sh('uiautomator dump /sdcard/p08.xml >/dev/null 2>&1 || true'); const b = [...sh('cat /sdcard/p08.xml').matchAll(/class="android\.webkit\.WebView"[^>]*?bounds="\[(\d+),(\d+)\]/g)].at(-1); if (!b) throw new Error('WebView not on screen'); origin = { x: Number(b[1]), y: Number(b[2]) }; await pause(600);
}
const text = async (sel = 'body') => norm(await w.evaluate(s => document.querySelector(s)?.innerText || '', sel));
const sees = async (want, sel = 'body', ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await text(sel).catch(() => '')).includes(want)) return true; await pause(300); } return false; };
const keyboard = () => /mInputShown=true/.test(sh('dumpsys input_method'));
const hideKeyboard = async () => { if (keyboard()) { sh('input keyevent KEYCODE_BACK'); await pause(700); } };
/** Finds a visible control, scrolls it into view and touches its centre on the Android screen. */
async function touch(label, sel = 'button', { nth = 0, optional = false } = {}) {
  const end = Date.now() + 9000; let why = 'not found';
  while (Date.now() < end) {
    const at = await w.evaluate((l, s, n) => {
      const clean = v => (v || '').replace(/\s+/g, ' ').trim();
      const el = [...document.querySelectorAll(s)].filter(e => e.offsetParent !== null && !e.disabled && (!l || clean(e.innerText).includes(l) || clean(e.getAttribute('aria-label')).includes(l) || clean(e.textContent) === l))[n]; if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
      return { x: x * devicePixelRatio, y: y * devicePixelRatio, free: !!hit && (el.contains(hit) || hit.contains(el)), over: hit?.className };
    }, label, sel, nth).catch(() => null);
    if (at?.free) { await pause(250); const again = at; sh(`input tap ${Math.round(origin.x + again.x)} ${Math.round(origin.y + again.y)}`); await pause(650); return true; }
    if (at) why = `covered by ${at.over}`; await hideKeyboard(); await pause(400);
  }
  if (optional) return false; throw new Error(`control «${label}» (${sel}) ${why}`);
}
/** Types like a person: touch the field, clear it with the Delete key, type on the keyboard. */
async function type(sel, value, label = '') {
  await touch(label, sel); const have = await w.evaluate(() => document.activeElement?.value?.length ?? -1); if (have < 0) throw new Error(`field ${sel} did not get focus`);
  if (have) { sh('input keyevent KEYCODE_MOVE_END'); sh(`input keyevent ${Array(have + 2).fill('KEYCODE_DEL').join(' ')}`); }
  sh(`input text '${value.replace(/ /g, '%s')}'`); await pause(700);
}
const mark = async (name, sel = 'input') => w.evaluate((n, s) => { document.querySelectorAll('[data-qa]').forEach(e => e.removeAttribute('data-qa')); const f = [...document.querySelectorAll('.field')].filter(x => x.offsetParent !== null).find(x => x.querySelector('.field-label')?.textContent.startsWith(n))?.querySelector(s); if (!f) throw new Error('no field ' + n); f.dataset.qa = '1'; }, name, sel);
const field = async (name, value) => { await mark(name, 'input,textarea'); await type('[data-qa="1"]', value); };
/** Native Android list of a <select>. */
const pick = async (name, option) => { await mark(name, 'select'); await touch('', '[data-qa="1"]'); const n = await tapNode(new RegExp(`^${option}\\|`), 6000); if (!n) throw new Error(`option ${option} not shown`); await pause(600); };
const tab = label => touch(label, '.tabbar button');
const sum = async sel => Number((await text(sel)).match(/(\d[\d ]*) soʻm/g)?.at(-1)?.replace(/\D/g, '') || NaN);
const cartTotal = () => sum('.action-bar .action-meta'), checkoutTotal = () => sum('.sheet-foot'), summaryTotal = () => sum('.co-summary .summary-total');
const settles = async (read, want, ms = 9000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await read().catch(() => NaN); if (v === want) return true; await pause(300); } console.log(`  [value] ${v}, expected ${want}`); return false; };

const pw = 'Phase08Emulator-2026', owner = { email: 'p08-emu@example.invalid', password: pw }, phone = '+998901230808', custPw = 'MijozParol2026'; let auth, me, product;
const adminLogin = async () => { if (await w.evaluate(() => !!document.querySelector('.login-card input[type=email]'))) { await type('input[type=email]', owner.email); await type('input[type=password]', pw); await hideKeyboard(); await touch('Kirish', '.login-card button.btn-primary'); if (!await w.waitFor(() => !!document.querySelector('.shell'), 20000)) throw new Error('admin sign-in failed: ' + (await text()).slice(0, 200)); await pause(1200); } };
const adminMenu = async label => { await touch('', '.menu-btn'); await pause(400); const found = await w.evaluate(l => [...document.querySelectorAll('.side-nav button')].some(b => b.getAttribute('aria-label')?.startsWith(l)), label); if (found) await touch(label, '.side-nav button'); else await touch('Menyuni yopish'); await pause(900); return found; };
const openAdminOrder = async number => { await touch('Buyurtmalar', '.adm-tabs button'); if (!await sees(number)) throw new Error('order is not in the admin list'); const i = await w.evaluate(n => { const cards = [...document.querySelectorAll('.card-acts')].filter(e => e.offsetParent !== null); return cards.findIndex(c => { let e = c; while (e && !e.textContent.includes(n)) e = e.parentElement; return e && e.querySelectorAll('.card-acts').length === 1; }); }, number); if (i < 0) throw new Error('order card not found'); await touch('Koʻrish', '.card-acts button', { nth: i }); if (!await sees(number, '.modal')) throw new Error('order did not open'); };
const server = async id => (await call('/admin/orders/' + id, 'GET', undefined, auth)).data, latest = async () => (await call('/admin/orders?page=1', 'GET', undefined, auth)).data.orders[0], count = async () => (await call('/admin/orders', 'GET', undefined, auth)).data.total;
const balance = async () => (await call('/customer/loyalty', 'GET', undefined, me.auth)).data?.loyalty?.balance, stock = async () => (await call('/products/quloqchin')).data.product.stock;
const addOne = async () => { await tab('Katalog'); await touch('Quloqchin Pro — savatga', '.pcard-add'); await tab('Savat'); await pause(600); };
const applyCode = async code => { if (await w.evaluate(() => [...document.querySelectorAll('.promo-code button')].some(b => b.innerText.includes('Olib tashlash')))) await touch('Olib tashlash', '.promo-code button'); await type('.promo-code input', code); await hideKeyboard(); await touch('Qoʻllash', '.promo-code button'); await pause(900); };
const checkout = async () => { await hideKeyboard(); await touch('Buyurtma berish', '.action-bar button'); if (!await sees('Yakuniy jami', '.sheet')) throw new Error('checkout did not open'); };
const send = () => touch('Buyurtmani yuborish', '.sheet-foot button');
try {
  // ---------- fixtures on the local Worker ----------
  const h = (await call('/health')).data; if (h.environment !== 'development' || h.commit !== 'local') throw new Error('not the local QA Worker');
  await call('/admin/bootstrap', 'POST', owner); auth = 'Bearer ' + (await call('/admin/login', 'POST', owner)).data.token;
  const cat = (await call('/admin/categories', 'POST', { name: 'Sinov', slug: 'sinov' }, auth)).data.id;
  product = (await call('/admin/products', 'POST', { name: 'Quloqchin Pro', slug: 'quloqchin', description: 'Sinov mahsuloti', categoryId: cat, price: 200000, stock: 20, active: true, featured: false, images: [] }, auth)).data.id;
  await call('/admin/payment-settings', 'PUT', { cash: true, cardTerminal: false, bankTransfer: false, bankTransferDetails: '', pickup: false, deliveryFeeMode: 'fixed', deliveryFee: 15000 }, auth);
  const otp = (await call('/auth/otp', 'POST', { phone, purpose: 'register' })).data.devCode, reg = (await call('/auth/register', 'POST', { phone, code: otp, password: custPw, name: 'Dilnoza Sinov' })).data; me = { id: reg.customer.id, auth: 'Customer ' + reg.token };
  const vc = versionOf(C), va = versionOf(A); check(vc.code === codeOf('customer') && va.code === codeOf('admin') && product && me.id, `fixtures ready; ${device.avd || device.model} Android ${device.android} (API ${device.api}), Customer ${vc.name}/${vc.code}, Admin ${va.name}/${va.code}`);

  // ---------- 1. flags off ----------
  await front(C, true); check(await w.evaluate(() => location.origin) === API, 'Customer APK runs against the local Worker', await w.evaluate(() => location.href));
  await tab('Profil'); await touch('Boshqa usull', 'button'); await type('.auth-form input[type=tel]', phone); await type('.auth-form input[type=password]', custPw); await hideKeyboard(); await touch('Kirish', '.auth-form .btn-primary'); check(await sees('Dilnoza Sinov'), 'customer signs in by typing phone and password'); check(!(await text()).includes('Bonus ballar'), 'flags off: no points in the profile');
  await addOne(); check(await settles(cartTotal, 215000) && !(await w.evaluate(() => !!document.querySelector('.promo-code, .bonus-box'))), 'flags off: ordinary cart 200 000 + 15 000, no promo code or points field'); await shot('flags-off-cart');
  await checkout(); await field('Yetkazib berish manzili', 'Toshkent, Chilonzor 9, 12-uy'); await hideKeyboard(); await send(); check(await sees('Buyurtma qabul qilindi'), 'flags off: order placed from the app'); const plain = await latest(); check(plain.total === 215000 && (await server(plain.id)).pricing === null, 'flags off: stored order 215 000, no price snapshot', plain); await shot('flags-off-order');
  await front(A, true); check(await w.evaluate(() => location.origin) === API, 'Admin APK runs against the local Worker'); await adminLogin(); check(!await adminMenu('Aksiyalar'), 'flags off: Admin has no «Aksiyalar»'); await openAdminOrder(plain.orderNumber); check((await text('.modal')).includes('215 000 soʻm'), 'flags off: Admin shows the same order and sum');

  // ---------- 2. local flags, synthetic rules, promotion created in the Admin app ----------
  for (const f of ['promotions', 'loyalty']) await call('/admin/features/' + f, 'PUT', { enabled: true }, auth);
  await call('/admin/commerce/policy', 'PUT', { approved: false, baseVersion: 0, config: { stacking: 'stack', promoWithAuto: true, bonusWithPromotions: true, floorBp: 0, freeDeliveryBase: 'before_discounts', firstOrder: 'not_cancelled', loyalty: { pointValue: 1, earnBp: 100, earnWhen: 'delivered_paid', ttlDays: 0, maxRedeemBp: 5000, minOrderForRedeem: 0, tiers: [] } } }, auth);
  await call(`/admin/loyalty/customers/${me.id}/adjust`, 'POST', { points: 30000, reason: 'Sinov uchun ball', requestId: randomUUID() }, auth);
  await front(A, true); await adminLogin(); check(await adminMenu('Aksiyalar') && await sees('Yangi aksiya'), 'flags on: «Aksiyalar» opens in the Admin app');
  await touch('Yangi aksiya'); await field('Nomi (oʻzbekcha)', 'Emulyator 20 ming'); await hideKeyboard(); await pick('Turi', 'Qatʼiy summa'); await field('Promokod', 'emu20'); await field('Chegirma summasi', '20000'); await hideKeyboard(); await pick('Nimaga qoʻllanadi', 'Savat summasiga'); await field('Umumiy foydalanish limiti', '1'); await hideKeyboard(); await touch('Boshqa aksiyalar bilan', '.modal label.toggle'); await shot('admin-promotion-form');
  await touch('Saqlash', '.modal-foot button'); check(await sees('EMU20', '.promo-list') && await sees('Oʻchirilgan', '.promo-list'), 'Admin: promo code saved, still switched off'); await touch('Yoqish', '.promo-card button'); check(await sees('yangi buyurtmalar narxiga taʼsir qiladi', '.modal'), 'Admin: switching on asks for confirmation'); await touch('Ha, yoqish', '.modal button'); check(await sees('Faol', '.promo-list .badge') && await sees('Ishlatildi: 0 / 1', '.promo-list'), 'Admin: code is live with limit 1'); await shot('admin-promotion-live');
  const made = (await call('/admin/promotions', 'GET', undefined, auth)).data.promotions.find(p => p.code === 'EMU20'); check(made?.kind === 'fixed' && made.target === 'cart' && made.rules.value === 20000 && made.totalLimit === 1 && made.stackable, 'server stored exactly what was typed on the phone screen', made);
  const old = (await call('/admin/promotions', 'POST', { name: 'Qisqa', code: 'ESKI10', kind: 'fixed', target: 'cart', stackable: true, endsAt: new Date(Date.now() + 3000).toISOString(), rules: { value: 10000, scope: { type: 'all', ids: [] } } }, auth)).data.promotion; await call(`/admin/promotions/${old.id}/state`, 'POST', { action: 'enable', version: 1 }, auth); await pause(3500);

  // ---------- 3. customer: wrong, expired and right code; points ----------
  await front(C, true); await addOne(); check(await sees('Balans: 30 000 ball', '.bonus-box') && await settles(cartTotal, 215000), 'Customer: balance 30 000, starting total 215 000');
  await applyCode('YOQKOD'); check(await sees('Bunday promokod topilmadi', '.promo-code') && await settles(cartTotal, 215000), 'wrong code refused, sum unchanged'); await shot('code-wrong');
  await applyCode('ESKI10'); check(await sees('Promokod muddati tugagan', '.promo-code') && await settles(cartTotal, 215000), 'expired code refused, sum unchanged'); await shot('code-expired');
  await applyCode('emu20'); check(await sees('Promokod qoʻllandi', '.promo-code') && await settles(cartTotal, 195000), 'right code (typed in small letters): 195 000');
  await touch('Hammasi', '.bonus-box button'); check(await settles(cartTotal, 165000) && await sees('Bonus ball (30 000)', '.summary'), 'points: 30 000 used, cart total 165 000'); await w.evaluate(() => document.querySelector('.commerce-panel').scrollIntoView()); await shot('cart-code-points');
  const inCart = await cartTotal(); await checkout(); const onButton = await checkoutTotal(), inSummary = await summaryTotal(); await shot('checkout'); check(inCart === 165000 && onButton === inCart && inSummary === inCart, 'cart total = checkout total = sum on the button', [inCart, inSummary, onButton]);
  const s0 = await stock(); await send(); check(await sees('Buyurtma qabul qilindi') && await sees('165 000 soʻm', '.order-card'), 'order placed, the order card shows 165 000'); await shot('order-placed');
  const o = await latest(), full = await server(o.id); check(o.total === inCart && full.pricing?.promoDiscount === 20000 && full.pricing.bonus.points === 30000, 'sum stored on the server equals the checkout sum', [o.total, full.pricing]); check(await balance() === 0 && await stock() === s0 - 1, 'points are 0 and one unit left the stock');
  await tab('Profil'); await touch('Bonus ballar', '.info-row'); check(await sees('Buyurtmada ishlatildi', '.sheet') && norm(await w.evaluate(() => document.querySelector('.bonus-card strong').innerText)) === '0', 'Customer: points page shows balance 0 and the use'); await shot('points-after-order'); await touch('Yopish', '.sheet-head button');
  await front(A); await openAdminOrder(o.orderNumber); let t = await text('.modal'); check(t.includes('165 000 soʻm') && t.includes('Promokod EMU20') && t.includes('Bonus ball (30 000)'), 'Admin app shows the same sum with the code and points', t.slice(0, 400)); await w.evaluate(() => [...document.querySelectorAll('.modal h4')].find(e => e.textContent.includes('Chegirmalar hisobi'))?.scrollIntoView({ block: 'center' })); await shot('admin-order');

  // ---------- 4. limit used up ----------
  await front(C); await addOne(); await applyCode('EMU20'); check(await sees('limiti tugagan', '.promo-code') && await settles(cartTotal, 215000), 'used-up code refused, full price 215 000'); await shot('code-limit');

  // ---------- 5. cancelled in the Admin app ----------
  await front(A); if (!(await text('.modal').catch(() => '')).includes(o.orderNumber)) await openAdminOrder(o.orderNumber); await touch('Bekor qilingan', '.modal .status-actions button'); check(await sees('qaytib boʻlmaydi', '.modal-sm'), 'Admin: cancelling asks for confirmation'); await touch('Ha, bekor qilish', '.modal-sm button'); await pause(1500); const c = await server(o.id); check(c.order.status === 'cancelled', 'Admin: order cancelled', c.order.status); await shot('admin-cancelled');
  check(await balance() === 30000 && await stock() === s0, 'server: 30 000 points and the unit are back', [await balance(), await stock()]); check((await call('/admin/promotions/' + made.id, 'GET', undefined, auth)).data.promotion.uses === 0, 'server: the code use is free again (0 of 1)');
  await front(C, true); await tab('Profil'); await touch('Bonus ballar', '.info-row'); check(await sees('Ishlatilgan ball qaytarildi', '.sheet') && norm(await w.evaluate(() => document.querySelector('.bonus-card strong').innerText)) === '30 000', 'Customer: balance 30 000 again with a «returned» entry'); await shot('points-returned'); await touch('Yopish', '.sheet-head button'); await tab('Buyurtmalar'); check(await sees('Bekor qilin'), 'Customer: order is shown as cancelled');

  // ---------- 6. the code works again; price change while paying ----------
  await tab('Savat'); await applyCode('EMU20'); check(await sees('Promokod qoʻllandi', '.promo-code') && await settles(cartTotal, 195000), 'released code works again: 195 000'); await checkout(); const n0 = await count();
  await call(`/admin/promotions/${made.id}/state`, 'POST', { action: 'disable', version: (await call('/admin/promotions/' + made.id, 'GET', undefined, auth)).data.promotion.version }, auth); await send(); check(await sees('195 000 soʻm oʻrniga 215 000 soʻm', '.sheet') && await count() === n0, 'promotion stopped during checkout: new sum shown, no order made'); await shot('quote-changed'); check(await checkoutTotal() === 215000, 'the button carries the new sum'); await send(); check(await sees('Buyurtma qabul qilindi') && (await latest()).total === 215000 && await count() === n0 + 1, 'after confirming: one order for 215 000');

  // ---------- 7. flags off again ----------
  for (const f of ['promotions', 'loyalty']) await call('/admin/features/' + f, 'PUT', { enabled: false }, auth); await front(C, true); await addOne(); check(await settles(cartTotal, 215000) && !(await w.evaluate(() => !!document.querySelector('.promo-code, .bonus-box'))), 'flags off again: ordinary cart'); await checkout(); await send(); check(await sees('Buyurtma qabul qilindi') && (await latest()).total === 215000, 'flags off again: ordinary order works'); check(await sees('Promokod EMU20', '.order-list'), 'old order keeps its discount lines'); await shot('flags-off-again');
  const foreign = async () => w.evaluate(() => performance.getEntriesByType('resource').map(e => new URL(e.name).origin).filter(x => x !== location.origin && x !== 'null')); const f1 = await foreign(); await front(A); const f2 = await foreign(); check(![...f1, ...f2].some(x => /workers\.dev/.test(x)), 'no request to production or staging from either app', [...new Set([...f1, ...f2])]); console.log('  [info] other origins tried (unreachable here):', [...new Set([...f1, ...f2])].join(', ') || 'none');
  const crash = sh("logcat -d -b crash | grep -c 'uz.fayzmarket' || true"); check(Number(crash) === 0, 'no native crash in either app', crash);
} catch (e) { check(false, 'script completed', e?.stack || String(e)); await shot('FAILED').catch(() => undefined); try { console.log('  [screen]', (await text()).slice(0, 700)); } catch { /* */ } }
const failed = results.filter(r => r.startsWith('FAIL')).length; w?.close(); writeFileSync(path.join(OUT, 'results.txt'), `${device.avd || device.model} Android ${device.android} EMULATOR\n${results.join('\n')}\n\nPASS ${results.length - failed} · FAIL ${failed}\n`); console.log(`\nPASS ${results.length - failed} · FAIL ${failed}`); process.exit(failed ? 1 : 0);
