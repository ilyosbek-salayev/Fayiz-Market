// Run after build-pwa.mjs. Loopback only, synthetic customers and a temporary TLS identity.
// Chrome uses the real Permissions API and a synthetic sensor. External map requests stay local.
import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { PASSWORD, ROOT, pause, serveApps, startWorker } from '../ops/measure/lib.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'fayz-web-checkout-'));
const origin = 'https://127.0.0.1:18613', pin = {latitude:41.311123,longitude:69.279789,accuracy:12};
let worker, server, site, browser;
try {
  const config = '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1,DNS:localhost\n';
  writeFileSync(path.join(dir,'local.cnf'),config);
  execFileSync('openssl',['req','-new','-x509','-newkey','rsa:2048','-nodes','-keyout','key','-out','cert','-days','1','-config','local.cnf'],{cwd:dir,stdio:'ignore'});
  const cert = readFileSync(path.join(dir,'cert'));
  const spki = createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');
  const headers = readFileSync(path.join(ROOT,'build/pwa/_headers'),'utf8').split('/app/*\n')[1].split('\n/')[0];
  assert.match(headers,/geolocation=\(self\)/);
  worker = await startWorker({port:18611,flags:'none',entry:''});
  const call = async (url,body,auth,method='POST') => {
    const r = await worker.call(url,{method,body,auth});
    assert.ok(r.status<300,url+' '+r.status);
    return r.data;
  };
  const account = {email:'geo@example.invalid',password:PASSWORD};
  await call('/admin/bootstrap',account);
  const admin = 'Bearer ' + (await call('/admin/login',account)).token;
  const categoryId = (await call('/admin/categories',{name:'Test',slug:'test'},admin)).id;
  await call('/admin/products',{name:'QA Watch',slug:'watch',categoryId,price:55000,stock:50,description:'',images:[],featured:true,active:true},admin);
  await call('/admin/store',{placeName:'QA',address:'Test markazi',lat:41.31,lng:69.28},admin,'PUT');
  await call('/admin/payment-settings',{cash:true,cardTerminal:true,bankTransfer:false,bankTransferDetails:'',pickup:true,deliveryFeeMode:'fixed',deliveryFee:15000},admin,'PUT');
  site = await serveApps(worker.API,18612);
  let loseOrderReply = false;
  server = createServer({cert,key:readFileSync(path.join(dir,'key'))},(req,res) => {
    const upstream = request({host:'127.0.0.1',port:18612,path:req.url,method:req.method,headers:req.headers}, r => {
      if (loseOrderReply && req.method==='POST' && req.url==='/orders' && r.statusCode < 300) {
        loseOrderReply = false;
        r.resume(); res.destroy(); return; // The database committed before the connection failed.
      }
      if (req.url.startsWith('/app/')) for (const line of headers.trim().split('\n')) {
        const i=line.indexOf(':'); res.setHeader(line.slice(0,i).trim(),line.slice(i+1).trim());
      }
      res.writeHead(r.statusCode,r.headers); r.pipe(res);
    });
    upstream.on('error',()=>{res.writeHead(502);res.end();}); req.pipe(upstream);
  });
  await new Promise(resolve=>server.listen(18613,'127.0.0.1',resolve));
  browser = await puppeteer.launch({executablePath:process.env.CHROME_PATH || path.join(process.env.HOME,'Desktop/Google Chrome.app/Contents/MacOS/Google Chrome'),headless:true,args:[
    '--ignore-certificate-errors-spki-list='+spki,'--enable-unsafe-swiftshader','--use-angle=swiftshader',
    '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
  ]});
  console.log(await browser.version());
  async function scenario(mode, width, test) {
    const context = await browser.createBrowserContext();
    try {
      if (['denied','manual','zoom','retry'].includes(mode)) await context.overridePermissions(origin,[]);
      else if (mode!=='prompt' && mode!=='allow') await context.overridePermissions(origin,['geolocation']);
      const p = await context.newPage();
      p.setDefaultTimeout(10000);
      await p.setViewport({width,height:850,isMobile:width<700,hasTouch:width<700});
      await p.setGeolocation({...pin,accuracy:mode==='inaccurate'?900:pin.accuracy});
      await p.setRequestInterception(true);
      p.on('request',r=>{
        if (r.url().startsWith('https://tiles.openfreemap.org/styles/')) return r.respond({
          status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},
          body:JSON.stringify({version:8,sources:{},layers:[{id:'local',type:'background',paint:{'background-color':'#e0eadc'}}]}),
        });
        if (/^https?:/.test(r.url()) && new URL(r.url()).origin!==origin) return r.abort();
        return r.continue();
      });
      await p.evaluateOnNewDocument(mode=>{
        localStorage.fayz_profile = JSON.stringify({customerName:'QA Buyer',phone:'+998900000001',address:''});
        window.calls = 0;
        const geo = navigator.geolocation, original = geo.getCurrentPosition.bind(geo);
        geo.getCurrentPosition = (...args)=>{
          window.calls++;
          window.fromGesture = navigator.userActivation.isActive;
          if (mode==='unavailable') return args[1]({code:2});
          if (mode==='late' || mode==='typing') { window.finishGeo=()=>args[0]({coords:{latitude:41,longitude:69,accuracy:12}}); return; }
          return original(...args);
        };
        if (mode==='unsupported') Object.defineProperty(navigator,'permissions',{value:undefined});
      },mode);
      await p.goto(origin+'/app/');
      const click = async (text, selector='button') => {
        const handle = await p.waitForFunction((t,s)=>[...document.querySelectorAll(s)].reverse().find(b=>b.offsetWidth && !b.disabled && b.textContent.includes(t)),{},text,selector);
        await handle.evaluate(b=>b.click()); await handle.dispose();
      };
      const calls = ()=>p.evaluate(()=>window.calls);
      await p.waitForSelector('.pcard-add');
      await click('Katalog','.tabbar button');
      await p.waitForSelector('.pcard-add');
      assert.equal(await p.evaluate(()=>window.isSecureContext),true);
      assert.equal(await calls(),0,'no geolocation on home or catalogue');
      const checkout = async () => {
        await p.waitForSelector('.pcard-add'); await p.click('.pcard-add');
        await click('Savat','.tabbar button');
        await click('Buyurtma berish','.action-bar button');
        await p.waitForSelector('.fulfil-choices');
      };
      const submit = async () => {
        const sent = p.waitForResponse(r=>r.url()===origin+'/orders' && r.request().method()==='POST');
        await click('Buyurtmani yuborish','.sheet-foot button');
        const response=await sent;
        assert.ok(response.ok(),String(response.status()));
        return (await call('/admin/orders/'+(await response.json()).order.id,undefined,admin,'GET')).order;
      };
      await test({p,click,checkout,submit,calls,context});
      console.log('PASS',mode,width);
    } finally { await context.close(); }
  }
  const street = 'QA street 123';
  const textOnly = async submit => {
    const order=await submit();
    assert.equal(order.address,street);
    assert.ok(order.location==null);
  };
  await scenario('zoom',1280,async ({p,checkout,click})=>{
    await checkout();
    await click('Xaritadan tanlash','.loc-choice button');
    const zoom = '.address-sheet .map-box[data-provider] .maplibregl-ctrl-zoom-';
    await p.waitForSelector(zoom+'in',{visible:true});
    const expectNoPick = async () => {
      await pause(900); // Let the camera finish moving before checking the pin.
      assert.deepEqual(await p.evaluate(()=>({
        selected: !!document.querySelector('.address-sheet .loc-summary'),
        disabled: [...document.querySelectorAll('.sheet-foot button')].find(b=>b.textContent.includes('Shu joyni tasdiqlash')).disabled,
      })),{selected:false,disabled:true});
    };
    await expectNoPick();
    await p.click(zoom+'in');
    await expectNoPick();
    await p.click(zoom+'out');
    await expectNoPick();
    await p.setViewport({width:1100,height:700});
    await expectNoPick();
  });
  await scenario('granted',1280,async ({p,checkout,calls,click,submit})=>{
    await checkout();
    await p.waitForSelector('.address-sheet .loc-summary');
    assert.equal(await calls(),1,'already granted: one automatic request');
    assert.equal(await p.evaluate(()=>localStorage.fayz_addresses_v1?.includes('41.311123') || false),false);
    await click('Shu joyni tasdiqlash');
    await click('Kuryer orqali yetkazish');
    assert.equal(await calls(),1);
    const order=await submit();
    assert.equal(order.location.lat,pin.latitude); assert.equal(order.location.lng,pin.longitude);
  });
  await scenario('saved',390,async ({p,checkout,calls,click,submit})=>{
    await click('Profil','.tabbar button');
    await click('Joylashuvimni aniqlash (GPS)','.loc-choice button');
    await p.waitForSelector('.address-sheet .loc-summary');
    await click('Shu joyni tasdiqlash');
    await click('Katalog','.tabbar button');
    await checkout();
    await p.waitForFunction(()=>document.querySelector('.loc-summary')?.textContent.includes('Oʻzgartirish'));
    assert.equal(await p.$('[autocomplete=street-address]'),null);
    await pause(400);
    assert.equal(await calls(),1,'profile only');
    const order=await submit();
    assert.equal(order.location.lat,pin.latitude); assert.equal(order.location.lng,pin.longitude);
  });
  for (const mode of ['prompt','allow','unsupported']) await scenario(mode,390,async ({p,checkout,calls,context})=>{
    await checkout(); await pause(450);
    assert.equal(await calls(),0);
    const button=await p.waitForSelector('.loc-choice button.btn-primary');
    assert.equal((await button.evaluate(b=>b.textContent)).trim(),'Joylashuvimni aniqlash');
    if (mode!=='unsupported') assert.equal(await p.evaluate(async()=> (await navigator.permissions.query({name:'geolocation'})).state),'prompt');
    // DevTools cannot reliably answer an already open browser prompt. Exercise the actual
    // pending request separately from a permission change immediately before the tap.
    if (mode==='allow') await context.overridePermissions(origin,['geolocation']);
    await button.click();
    await p.waitForFunction(()=>window.calls===1);
    assert.equal(await p.evaluate(()=>window.fromGesture),true);
    if (mode==='prompt') {
      assert.equal(await p.evaluate(async()=> (await navigator.permissions.query({name:'geolocation'})).state),'prompt');
      assert.equal(await p.$('.address-sheet .loc-summary'),null);
      return;
    }
    await p.waitForSelector('.address-sheet .loc-summary',{timeout:22000});
    assert.equal(await calls(),1);
  });
  for (const mode of ['denied','unavailable']) await scenario(mode,390,async ({p,checkout,calls,click,submit})=>{
    await checkout();
    await p.waitForSelector('.loc-choice [role=alert]');
    assert.equal(await calls(),mode==='denied'?0:1);
    assert.match(await p.$eval('.loc-choice',b=>b.textContent),/Xaritadan tanlash/);
    await click('Manzilni yozish','.loc-choice button');
    await p.waitForSelector('textarea[autocomplete=street-address]:focus');
    await p.keyboard.type(street);
    await textOnly(submit);
  });
  await scenario('retry',390,async ({p,checkout,click,submit})=>{
    const count = () => worker.sql('SELECT COUNT(*) AS n FROM orders')[0].n;
    const before = count();
    await checkout();
    await click('Manzilni yozish','.loc-choice button');
    await p.type('textarea[autocomplete=street-address]',street);
    const cart = await p.evaluate(()=>localStorage.fayz_cart);
    assert.equal(Object.values(JSON.parse(cart)).length,1);
    await p.setOfflineMode(true);
    await click('Buyurtmani yuborish','.sheet-foot button');
    await p.waitForFunction(()=>document.querySelector('.sheet .banner-error')?.innerText.includes('Internet yoʻq'));
    assert.equal(await p.evaluate(()=>localStorage.fayz_cart),cart);
    assert.equal(count(),before);
    await p.setOfflineMode(false);
    loseOrderReply = true;
    await textOnly(submit);
    assert.equal(loseOrderReply,false);
    assert.equal(count(),before+1);
    await p.waitForFunction(()=>localStorage.fayz_cart==='{}');
  });
  await scenario('inaccurate',390,async ({p,checkout,click,submit})=>{
    await checkout();
    await p.waitForSelector('.address-sheet .loc-summary.warn');
    assert.equal(await p.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Shu joyni tasdiqlash')).disabled),true);
    await click('Manzilni yozish','.address-sheet button');
    await p.type('.address-sheet textarea',street);
    await click('Shu joyni tasdiqlash');
    await textOnly(submit);
  });
  await scenario('late',390,async ({p,checkout,calls,click})=>{
    await checkout(); await p.waitForFunction(()=>!!window.finishGeo);
    await click('Doʻkondan olib ketish','.fulfil-choices button');
    await p.waitForSelector('.loc-choice',{hidden:true});
    await p.evaluate(()=>window.finishGeo());
    await click('Kuryer orqali yetkazish','.fulfil-choices button');
    await pause(350);
    assert.equal(await p.$('.address-sheet'),null);
    assert.equal(await calls(),1);
  });
  await scenario('typing',390,async ({p,checkout,click,submit})=>{
    await checkout(); await p.waitForFunction(()=>!!window.finishGeo);
    await click('Manzilni yozish','.loc-choice button');
    await p.keyboard.type(street);
    await p.evaluate(()=>window.finishGeo());
    await pause(300);
    assert.equal(await p.$('.address-sheet'),null);
    await textOnly(submit);
  });
  for (const mode of ['drag','manual']) await scenario(mode,1280,async ({p,checkout,click,submit,calls})=>{
    await checkout();
    if (mode==='manual') {
      await click('Xaritadan tanlash','.loc-choice button');
      await p.waitForSelector('.address-sheet');
      assert.equal(await p.$('.address-sheet .loc-summary'),null);
    }
    const map=await p.waitForSelector('.address-sheet .map-box[data-provider] canvas');
    await map.evaluate(el=>el.scrollIntoView({block:'center'}));
    await pause(900);
    const box=await map.boundingBox();
    const x=box.x+box.width/2, y=box.y+box.height/2;
    await p.mouse.move(x,y); await p.mouse.down();
    await p.mouse.move(x+75,y,{steps:15}); await pause(250); await p.mouse.up();
    await p.waitForFunction(()=>document.querySelector('.address-sheet .loc-summary')?.textContent.includes('Xaritada belgilangan nuqta'));
    await click('Shu joyni tasdiqlash');
    const order=await submit();
    assert.equal(await calls(),mode==='manual'?0:1);
    assert.ok(Number.isFinite(order.location.lat) && Math.abs(order.location.lng-pin.longitude)>0.00001);
  });
} finally {
  await browser?.close(); server?.close(); site?.close(); await worker?.stop();
  rmSync(dir,{recursive:true,force:true});
}
