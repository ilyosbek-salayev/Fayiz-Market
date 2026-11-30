// V1.2.4 browser + real macOS Electron runtime against an isolated local Worker. No production writes.
// Native browser bridge is MOCKED; desktop notify evidence proves the Electron API call, not OS/provider receipt.
import puppeteer from 'puppeteer-core';
import { spawn } from 'node:child_process';
import { createServer, request as proxyRequest } from 'node:http';
import { connect as connectTcp } from 'node:net';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, cpSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../package.json', import.meta.url));
const ROOT = process.cwd(), API = 'http://127.0.0.1:8831';
const out = path.join(ROOT, 'docs/v1/evidence/v1.2.4'); mkdirSync(out, { recursive: true });
const dir = mkdtempSync(path.join(tmpdir(), 'fayz-v124-ui-'));
const webRoot = path.join(dir, 'web'); mkdirSync(webRoot, {recursive:true});
for (const app of ['admin','customer']) cpSync(path.join(ROOT,'apps',app,'dist'),path.join(webRoot,app),{recursive:true});
// Fail before launching a test when packaging left production-targeted bundles in dist.
for (const app of ['admin', 'customer']) {
 const files = await import('node:fs').then(fs => fs.readdirSync(path.join(webRoot, app, 'assets')));
 for (const file of files.filter(f => f.endsWith('.js'))) {
  if (readFileSync(path.join(webRoot, app, 'assets', file), 'utf8').includes('https://fayz-market-api.ilyosbeksalayev240.workers.dev'))
   throw new Error('QA requires local web bundles: rebuild both apps with VITE_API_URL=http://127.0.0.1:8841 before running');
 }
}
const worker = spawn('bash', ['scripts/deploy-qa/local-worker.sh', path.join(dir, 'db')], { env: { ...process.env, QA_PORT: '8831' }, stdio: 'ignore', detached: true });
const pause = ms => new Promise(r => setTimeout(r, ms));
const results = [], check = (ok, text) => { results.push(`${ok ? 'PASS' : 'FAIL'} ${text}`); console.log(results.at(-1)); };
const wait = async (fn, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch {} await pause(150); } return false; };
const call = async (p, method = 'GET', body, token) => {
 const r = await fetch(API + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
 const data = await r.json(); if (!r.ok) throw new Error(p + ' ' + r.status + ' ' + JSON.stringify(data)); return data;
};
// Serve real loopback HTTP responses: CDP-fulfilled HTML has no remote IP and Chromium classifies its
// WebSocket as a public-to-private request. This proxy preserves normal same-origin browser behavior.
const UI = 'http://127.0.0.1:8841';
const ui = createServer(async (req, res) => {
 const match = /^\/__app\/(admin|customer)\/(.+)$/.exec(new URL(req.url, UI).pathname);
 if (match) { const file = path.resolve(webRoot, match[1], match[2]);
  if (!file.startsWith(path.resolve(webRoot,match[1])+path.sep)) { res.writeHead(403); return res.end(); }
  try { const data=await readFile(file); res.writeHead(200,{'Content-Type':mime(file)}); return res.end(data); } catch { res.writeHead(404); return res.end(); }
 }
 const remote=proxyRequest(API+req.url,{method:req.method,headers:req.headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)});
 remote.on('error',()=>{res.writeHead(502);res.end()}); req.pipe(remote);
});
const sockets = new Set();
ui.on('upgrade',(req,socket,head)=>{ const upstream=connectTcp(8831,'127.0.0.1',()=>{upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n`+Object.entries(req.headers).map(([k,v])=>`${k}: ${v}`).join('\r\n')+'\r\n\r\n'); if(head.length)upstream.write(head);socket.pipe(upstream);upstream.pipe(socket)}); sockets.add(socket); socket.on('close',()=>{sockets.delete(socket);upstream.destroy()});upstream.on('error',()=>socket.destroy()); });
await new Promise(r=>ui.listen(8841,'127.0.0.1',r));
let browser, desktop, desktopBrowser, mainSocket;
let logs = '';
const OWNER = { email: 'rc-owner@example.invalid', password: 'Rc124-Owner-Only' }, MANAGER = { email: 'rc-manager@example.invalid', password: 'Rc124-Manager-Only' };
const text = p => p.evaluate(() => document.body.innerText);
const click = (p, label, selector = 'button') => p.evaluate((label, selector) => { const e = [...document.querySelectorAll(selector)].find(e => e.offsetParent && e.textContent.includes(label)); if (!e) throw new Error('Button missing: '+label); e.click(); }, label, selector);
const mime = f => f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.webp') ? 'image/webp' : f.endsWith('.png') ? 'image/png' : f.endsWith('.woff2') ? 'font/woff2' : 'text/html';
async function page(app, token, options = {}) {
 const ctx = await browser.createBrowserContext(), p = await ctx.newPage();
 await p.setViewport({ width: 1280, height: 900 });
 p.on('console', msg => { if (msg.type() === 'error') console.log('CONSOLE',msg.text()); });
 p.on('requestfailed', r => { if (r.url().includes('/admin/')) console.log('REQUEST FAILED',new URL(r.url()).pathname,r.failure()?.errorText); });
 p.on('pageerror', e => check(false, app + ' page error: '+e.message));
 await p.evaluateOnNewDocument((token, options) => {
  if (token) sessionStorage.setItem('fayz_admin_token', token);
  if (options.order) localStorage.setItem('fayz_orders', JSON.stringify([options.order]));
  window.__notices = []; window.__pending = options.pending || '';
  window.FayzNative = { notify: (...args) => window.__notices.push(args), pendingOrder: () => window.__pending, acknowledgeOrder: () => { window.__pending = ''; } };
  if (options.noSocket) window.WebSocket = class { constructor() { throw new Error('transport blocked for fallback test'); } };
 }, token, options);
 await p.goto(UI+'/__app/'+app+'/index.html');
 if (app === 'admin' && token) await p.waitForSelector('.side-nav');
 if (app === 'customer') await p.waitForSelector('nav button');
 return p;
}
try {
 if (!await wait(async () => (await fetch(API+'/health')).ok, 120000)) throw new Error('Worker startup failed');
 await call('/admin/bootstrap','POST',OWNER);
 const a = (await call('/admin/login','POST',OWNER)).token;
 const b = (await call('/admin/login','POST',OWNER)).token;
 await call('/admin/users','POST',{...MANAGER, role:'manager', name:'RC manager'},a);
 const m = (await call('/admin/login','POST',MANAGER)).token;
 const cat = (await call('/admin/categories','POST',{name:'RC soat',slug:'rc-soat'},a)).id;
 const prod = (await call('/admin/products','POST',{name:'RC soat',slug:'rc-soat',categoryId:cat,description:'',price:25000,stock:30,active:true,featured:true,images:[]},a)).id;
 await call('/admin/payment-settings','PUT',{cash:true,cardTerminal:true,bankTransfer:false,bankTransferDetails:'',pickup:false,deliveryFeeMode:'fixed',deliveryFee:5000,deliveryFreeFrom:0},a);
 const order = async () => (await call('/orders','POST',{customerName:'RC synthetic',phone:'+998900000124',address:'Local synthetic address',note:'',items:[{productId:prod,quantity:1}]})).order;
 browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || `${process.env.HOME}/Desktop/Google Chrome.app/Contents/MacOS/Google Chrome`, headless:true, args:['--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding'] });
 const pa = await page('admin',a), pb = await page('admin',b), pm = await page('admin',m);
 await pause(1000); const o = await order();
 check(await wait(async () => (await Promise.all([pa,pb,pm].map(p => p.$eval('.side-nav .count-badge',e=>e.textContent).catch(()=>'')))).every(v=>v==='1')), 'new customer order updates red badge on owner A, owner B and manager without navigation');
 check(await wait(async () => (await text(pa)).includes(o.orderNumber)), 'open dashboard refreshes its order rows automatically');
 check(await wait(() => pa.evaluate(() => window.__notices.length === 1)), 'first order after zero baseline creates one notification (MOCK native bridge)');
 await click(pa,'Buyurtmalar','.side-nav button'); await wait(async () => (await text(pa)).includes(o.orderNumber));
 await pa.evaluate(id => window.dispatchEvent(new CustomEvent('fayz-open-order',{detail:id})),o.id);
 check(await wait(async () => (await text(pa)).includes('Toʻlovni tasdiqlash')), 'notification intent opens authenticated order and separate payment action');
 check(await wait(async () => !(await pb.$('.side-nav .count-badge.unread'))), 'viewing on owner A clears unread on owner B');
 check(!!await pm.$('.side-nav .count-badge.unread'), 'manager unread state remains separate');
 const pc = await page('customer',null,{order:o}); await pc.evaluate(() => window.dispatchEvent(new CustomEvent('fayz-open-order',{detail:1})));
 check(await wait(async () => (await text(pc)).includes('Toʻlov kutilmoqda')), 'customer payment starts pending');
 await click(pa,'Toʻlovni tasdiqlash'); await click(pa,'Ha, qabul qilindi');
 check(await wait(async () => (await call(`/admin/orders/${o.id}`, 'GET', undefined,a)).order.paymentStatus === 'paid'), 'UI payment confirmation records payment');
 const full = await call(`/admin/orders/${o.id}`,'GET',undefined,a);
 check(full.payments.length===1 && full.order.status==='new', 'one ledger row; order confirmation remains separate');
 check(await wait(async () => (await text(pc)).includes('Toʻlandi'), 35000), 'customer payment updates automatically on the already-open order screen');
 await call(`/admin/orders/${o.id}/status`,'PATCH',{status:'confirmed'},a);
 check(await wait(async () => !(await pb.$('.side-nav .count-badge'))), 'order confirmation removes pending badge on another device');
 const cold = await page('admin',b,{pending:String(o.id)});
 check(await wait(async () => await cold.evaluate(() => window.__pending==='') && (await text(cold)).includes('Toʻlandi')), 'cold-start intent survives authentication and opens the paid order');
 const fallback = await page('admin',m,{noSocket:true}); await pause(500); const o2=await order();
 check(await wait(async () => (await text(fallback)).includes(o2.orderNumber),27000), 'blocked WebSocket recovers through authenticated fallback polling');
 await pb.setOfflineMode(true); const o3=await order(); await pb.setOfflineMode(false);
 await pb.evaluate(() => window.dispatchEvent(new Event('online')));
 check(await wait(async () => (await text(pb)).includes(o3.orderNumber)), 'offline then online reconciles missing order');
 await click(pb,'Hisobdan chiqish'); check(await wait(async () => (await text(pb)).includes('Boshqaruv paneliga kirish')), 'logout returns to login and clears live session');
 await pa.screenshot({path:path.join(out,'web-order.png')});
 await browser.close(); browser=null;

 // Copy the current app into an isolated launch folder; keep production bundle and the user's profile untouched.
 const appdir=path.join(dir,'desktop'), profile=path.join(dir,'profile'); mkdirSync(profile,{recursive:true}); mkdirSync(appdir,{recursive:true});
 mkdirSync(path.join(appdir,'build'),{recursive:true});
 for (const file of ['main.cjs','preload.cjs','bridge-policy.cjs','build/icon.png']) cpSync(path.join(ROOT,'apps/desktop',file),path.join(appdir,file),{recursive:true});
 cpSync(path.join(webRoot,'admin'),path.join(appdir,'web'),{recursive:true});
 writeFileSync(path.join(appdir,'api-url.json'),JSON.stringify({apiUrl:API}));
 writeFileSync(path.join(appdir,'package.json'),JSON.stringify({name:'fayz-v124-qa',version:'1.2.4',main:'main.cjs'}));
 writeFileSync(path.join(profile,'desktop-settings.json'),JSON.stringify({background:true,openAtLogin:false}));
 desktop=spawn(require('electron'),[appdir,'--remote-debugging-port=9431','--inspect=9432'],{env:{...process.env,FAYZ_QA_USER_DATA:profile,FAYZ_QA_LOG:'1'},stdio:['ignore','pipe','pipe']});
 desktop.stdout.on('data',d=>{logs+=d}); desktop.stderr.on('data',d=>{logs+=d});
 if(!await wait(async()=> (await fetch('http://127.0.0.1:9431/json/version')).ok,30000))throw new Error('Electron did not start '+logs.slice(-500));
 desktopBrowser=await puppeteer.connect({browserURL:'http://127.0.0.1:9431'}); const dp=(await desktopBrowser.pages())[0];
 await dp.waitForSelector('input[type=email]'); await dp.type('input[type=email]',OWNER.email); await dp.type('input[type=password]',OWNER.password); await click(dp,'Kirish');
 check(await wait(async()=> (await text(dp)).includes('Kunlik savdo')), 'macOS Electron signs in to local Worker');
 check(await wait(()=>logs.includes('[fayz-qa] realtime open')), 'macOS main-process WebSocket connects');
 // The Node inspector is only on this throw-away QA process. It exercises the native Window close and Quit paths.
 const inspector=(await (await fetch('http://127.0.0.1:9432/json/list')).json())[0];
 mainSocket=new WebSocket(inspector.webSocketDebuggerUrl); await new Promise((r,j)=>{mainSocket.onopen=r;mainSocket.onerror=j}); let seq=0;
 const native = expression => new Promise((resolve,reject)=>{const id=++seq;const on=e=>{const v=JSON.parse(e.data);if(v.id!==id)return;mainSocket.removeEventListener('message',on);v.result?.exceptionDetails?reject(new Error(JSON.stringify(v.result.exceptionDetails))):resolve(v.result?.result?.value)};mainSocket.addEventListener('message',on);mainSocket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,returnByValue:true}}))});
 await native("process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].close()");
 check(await wait(()=>logs.includes('hidden-to-tray')), 'macOS window close hides to tray with saved user consent');
 const od=await order();
 check(await wait(()=>logs.includes('"windowVisible":false') && logs.includes(`"orderId":${od.id}`)), 'hidden desktop receives new order and calls native Notification API');
 await native("process.mainModule.require('electron').BrowserWindow.getAllWindows()[0].show()");
 check(await wait(async()=> (await text(dp)).includes(od.orderNumber)), 'restored desktop window contains live order');
 check((await readFile(path.join(profile,'session.bin'))).length>0,'macOS encrypted session persisted in isolated profile');
 await dp.screenshot({path:path.join(out,'desktop-dashboard.png')});
 await desktopBrowser.disconnect(); desktopBrowser=null;
 // Closing the inspector first avoids its debugger shutdown hold. Schedule the same app.quit used by tray Quit.
 await native("setTimeout(() => process.mainModule.require('electron').app.quit(), 300); true"); mainSocket.close();mainSocket=null;
 check(await wait(()=>desktop.exitCode!==null,10000),'explicit Quit terminates the desktop process');
} catch(e) {check(false, String(e.stack||e));}
finally {
 for(const socket of sockets)socket.destroy();ui.close();
 mainSocket?.close(); if(browser)await browser.close(); if(desktopBrowser)await desktopBrowser.disconnect(); desktop?.kill('SIGTERM'); try{process.kill(-worker.pid,'SIGTERM')}catch{}
 const summary=`${results.filter(x=>x.startsWith('PASS')).length} PASS / ${results.filter(x=>x.startsWith('FAIL')).length} FAIL`;
 writeFileSync(path.join(out,'ui-desktop.txt'),`${new Date().toISOString()}\nLocal Worker + Chrome + macOS Electron. Browser native bridge MOCKED; no real FCM.\n${results.join('\n')}\n${summary}\n`);
 console.log(summary); process.exitCode=results.some(x=>x.startsWith('FAIL'))?1:0;
}
