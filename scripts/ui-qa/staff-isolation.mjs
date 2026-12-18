// Local PWA + isolated D1. Test a reassignment and a switch between roles on a shared screen.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { PASSWORD, serveApps, startWorker } from '../ops/measure/lib.mjs';

const worker = await startWorker({port: 18361, flags:'none', entry:''});
let browser, web;
try {
  web = await serveApps(worker.API,18362);
  const credentials = name => ({email:name+'@example.invalid',password:PASSWORD});
  const call = async (path,body,auth,method='POST') => {
    const response = await worker.call(path,{method,body,auth});
    assert.ok(response.status < 300, path + ' ' + response.status);
    return response.data;
  };
  const login = async name => 'Bearer ' + (await call('/admin/login',credentials(name))).token;
  await call('/admin/bootstrap',credentials('owner'));
  const admin = await login('owner');
  const add = name => call('/admin/users',{...credentials(name),name,role:'courier',phone:name==='First'?'+998900000011':'+998900000012'},admin);
  const a = await add('First'), b = await add('Second');
  const first = await login('First');
  const categoryId = (await call('/admin/categories',{name:'Local',slug:'local'},admin)).id;
  const productId = (await call('/admin/products',{categoryId,name:'Test watch',slug:'watch',active:true,images:[],price:55000,stock:3,description:''},admin)).id;
  const {order} = await call('/orders',{customerName:'QA Staff',phone:'+998900000006',address:'QA destination 77',items:[{productId,quantity:1}],paymentMethod:'cash',location:{lat:41.31,lng:69.23}});
  const url = '/admin/orders/' + order.id, delivery = '/courier/deliveries/' + order.id;
  await call(url+'/status',{status:'confirmed'},admin,'PATCH');
  await call(url+'/assign',{courierId:a.id},admin);
  const before = await call(delivery,undefined,first,'GET');
  await call(delivery+'/accept',{version:before.delivery.version},first);
  await call(delivery+'/location',{lat:41.39,lng:69.27,accuracy:10},first);
  await call(url+'/assign',{courierId:b.id},admin);

  browser = await puppeteer.launch({executablePath:process.env.CHROME_PATH,headless:true});
  const page = await browser.newPage();
  await page.setViewport({width:1280,height:900});
  await page.goto(web.UI+'/admin-app/');
  const click = async (label,selector='button') => {
    const handle = await page.waitForFunction((text,s) => [...document.querySelectorAll(s)].find(x=>!x.disabled && (x.textContent.includes(text) || x.ariaLabel?.includes(text))),{},label,selector);
    await handle.evaluate(x=>x.click());
    await handle.dispose();
  };
  const enter = async name => {
    await page.waitForSelector('.login-card input[type=email]');
    await page.type('input[type=email]',credentials(name).email);
    await page.type('input[type=password]',PASSWORD);
    await click('Kirish','.login-card button');
  };
  const leave = async () => {
    await click('Hisobdan chiqish','.side-foot button,.courier-list button');
    await page.waitForSelector('.login-card input[type=email]');
    assert.ok(await page.evaluate(()=>!sessionStorage.fayz_admin_token && !localStorage.fayz_admin_pwa_token && !document.querySelector('.courier-shell,.side-nav,.od-block')));
  };
  await enter('owner');
  await page.waitForSelector('.side-nav');
  await page.evaluate(id=>window.dispatchEvent(new CustomEvent('fayz-open-order',{detail:id})),order.id);
  await page.waitForFunction(()=>document.body.innerText.includes('Joylashuv kutilmoqda'));
  assert.ok(await page.evaluate(()=>document.body.innerText.includes('Second') && !document.querySelector('.od-block .live-dot')));
  console.log('PASS Admin sees new courier, waiting for first signal');
  await page.bringToFront();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.modal',{hidden:true});
  await leave();
  await enter('Second');
  await page.waitForFunction(n=>document.querySelector('.courier-list')?.innerText.includes(n),{},order.orderNumber);
  assert.equal(await page.$('.side-nav'),null);
  console.log('PASS Second sees own delivery without Admin controls');
  await click('Profil','.courier-tabs button');
  await leave();
  const loaded = page.waitForResponse(r=>new URL(r.url()).pathname==='/courier/deliveries' && r.status()===200);
  await enter('First');
  await loaded;
  await page.waitForFunction(()=>document.querySelector('.courier-top')?.innerText.includes('First'));
  assert.ok(await page.evaluate(n=>![n,'QA destination 77','Second'].some(x=>document.body.innerText.includes(x)),order.orderNumber));
  console.log('PASS First cannot see Second delivery after shared-device logout/login');
} finally {
  await browser?.close(); web?.close(); await worker.stop();
}
