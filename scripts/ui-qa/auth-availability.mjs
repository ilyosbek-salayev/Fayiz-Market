// Exercise the compiled customer UI across available/unavailable authentication methods without contacting production.
import puppeteer from 'puppeteer-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = path.resolve('apps/customer/dist');
const scenarios = [{phone:false,email:false},{phone:false,email:true},{phone:true,email:false},{phone:true,email:true}];
const serve = createServer(async (req,res) => {
  const u = new URL(req.url,'http://127.0.0.1');
  if (u.pathname.startsWith('/__app/')) {
    const rel = u.pathname.slice('/__app/'.length)||'index.html';
    try {
      const file = path.resolve(root,rel);
      if(!file.startsWith(root+path.sep)) throw Error('bad path');
      const mime = {'.js':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
      res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});
      return res.end(await readFile(file));
    } catch { return res.end(); }
  }
  res.writeHead(503,{'Content-Type':'application/json'});res.end('{}');
});
await new Promise(resolve=>serve.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+serve.address().port;
let browser;
try {
  browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||path.join(process.env.HOME,'Desktop/Google Chrome.app/Contents/MacOS/Google Chrome'),headless:true,args:['--no-first-run']});
  const tap=async(page,selector,label)=> {const clicked=await page.evaluate((s,l)=>{const e=[...document.querySelectorAll(s)].find(x=>x.textContent.trim().includes(l)); if(e){e.click();return true}return false},selector,label); assert(clicked,label);};
  for(const state of scenarios){
    const ctx=await browser.createBrowserContext(), page=await ctx.newPage();
    await page.setViewport({width:390,height:844});
    await page.setRequestInterception(true);
    page.on('request',r=>{
      if(r.url()===base+'/auth/config') return r.respond({status:200,contentType:'application/json',body:JSON.stringify({phone:{enabled:state.phone,devEcho:false,codeLogin:true},email:{enabled:state.email,devEcho:false},telegram:{enabled:false,botUsername:null,botId:null},password:true})});
      if(r.url().startsWith(base+'/')||r.url().startsWith('data:')) return r.continue();
      return r.abort();
    });
    await page.goto(base+'/__app/',{waitUntil:'networkidle2'});
    await page.waitForSelector('.tabbar button');
    await tap(page,'.tabbar button','Profil');
    await page.waitForSelector('.account-cta');
    const account=await page.$eval('.account-cta',el=>el.textContent);
    assert.equal(account.includes('Telefon raqam bilan kirish'),state.phone);
    assert(account.includes('Hisobsiz ham buyurtma berishingiz mumkin.'));
    await tap(page,'.account-cta button',state.phone?'Boshqa usullar':state.email?'Email orqali kirish':'Parol bilan kirish');
    await page.waitForSelector('.auth-form');
    const auth=await page.$eval('.auth-form',el=>el.textContent);
    assert.equal(auth.includes('Roʻyxatdan oʻtish'),state.phone||state.email);
    assert.equal(auth.includes('Parolni unutdingizmi?'),state.phone||state.email);
    if (state.email && !state.phone) { assert.equal(await page.$$eval('.auth-form [role=radio]',el=>el.some(x=>x.textContent.includes('Telefon'))),false); }
    await tap(page,'.auth-form [role=radio]','Email');
    await page.waitForSelector('.auth-form input[type=email]');
    const email=await page.$eval('.auth-form',el=>el.textContent);
    assert.equal(email.includes('Parolsiz — emailga kod olish'),state.email);
    assert.equal(email.includes('Parolni unutdingizmi?'),state.email);
    if(state.phone||state.email) {
      await tap(page,'.auth-form [role=tab]','Roʻyxatdan oʻtish');
      await page.waitForFunction(()=>document.querySelector('.auth-form').textContent.includes('kod olish'));
      const method=await page.$eval('.auth-form',el=>el.textContent);
      assert.equal(method.includes('Emailga kod olish'),state.email);
      assert(!method.includes('tasdiqlash hozircha ishlamaydi'));
    }
    console.log('PASS customer UI: phone='+state.phone+' email='+state.email+'; guest + actual login methods');
    await ctx.close();
  }
} finally { await browser?.close(); await new Promise(r=>serve.close(r)); }
