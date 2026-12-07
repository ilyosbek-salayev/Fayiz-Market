// Real provider acceptance on the explicitly isolated staging Worker and QA emulator only.
// Credentials and device tokens stay in ignored .local-qa/v124-fcm; no values are logged.
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {adb,sh,launch,webview,pause,requireEmulator,tapNode} from './lib.mjs';
requireEmulator('real staging FCM delivery');
const API='https://fayz-market-api-staging.ilyosbeksalayev240.workers.dev',A='uz.fayzmarket.admin';
const creds=JSON.parse(readFileSync('.local-qa/v124-fcm/owner.json','utf8'));
const {productId}=JSON.parse(readFileSync('.local-qa/v124-fcm/fixture.json','utf8'));
const results=[];function check(ok,name){results.push({status:ok?'PASS':'FAIL',name});console.log((ok?'PASS ':'FAIL ')+name);return ok;}
const wait=async(fn,ms=45000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return true;await pause(700);}return false;};
async function call(path,method='GET',body,token){const r=await fetch(API+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});const d=await r.json();return {status:r.status,data:d};}
const sql=q=>{const raw=execFileSync('node_modules/.bin/wrangler',['d1','execute','fayz-market-staging','--config','apps/api/wrangler.staging.toml','--remote','--json','--command',q],{encoding:'utf8',stdio:['ignore','pipe','pipe']});return JSON.parse(raw)[0].results;};
const records=()=>sh('dumpsys notification --noredact').split('NotificationRecord(').filter(r=>r.includes(`pkg=${A}`));
const received=id=>adb('logcat','-d','-s','FayzFcm:I','*:S').includes(`received notice=${id}`);
let p,observer,ws;
try{
 observer=(await call('/admin/login','POST',creds)).data.token;if(!observer)throw new Error('observer login failed');
 check((await call('/admin/push-token','POST',{token:'unauthorized-placeholder-token',platform:'android'})).status===401,'unauthenticated token registration rejected');
 check(sql("SELECT COUNT(*) AS n FROM push_tokens")[0].n===1,'only one explicitly authorized emulator token is registered in isolated staging');
 ws=new WebSocket(API.replace('https:','wss:')+'/admin/realtime',['fayz.v1',observer]);let synced=false;ws.addEventListener('message',e=>{if(e.data==='sync')synced=true});
 check(await wait(()=>ws.readyState===1,10000),'authenticated staging Durable Object WebSocket connected');
 p=await webview(A,9442);
 async function order(){const r=await call('/orders','POST',{customerName:'Authorized FCM QA',phone:'+998900000124',address:'Synthetic staging only',note:'FCM isolated acceptance',items:[{productId,quantity:1}]});if(r.status!==201&&r.status!==200)throw new Error('order HTTP '+r.status);return r.data.order;}
 async function deliver(state){adb('logcat','-c');synced=false;const o=await order();const n=sql(`SELECT id FROM notifications WHERE order_id=${Number(o.id)} AND kind='new_order'`)[0].id;
 const got=await wait(()=>received(n),60000);check(got,`${state}: real Firebase onMessageReceived callback observed on Android 16 emulator`);
 const ledger=sql(`SELECT status,COUNT(*) AS n FROM push_deliveries WHERE notification_id=${Number(n)} GROUP BY status`);
 check(ledger.length===1&&ledger[0].status==='sent'&&ledger[0].n===1,`${state}: provider accepted exactly one send to the authorized device`);
 const active=records().filter(r=>r.includes(o.orderNumber));check(active.length===1,`${state}: exactly one visible notification, no live/FCM duplicate`);
 check(active.some(r=>/operations/.test(r)&&/vis=PRIVATE|visibility=PRIVATE|VISIBILITY_PRIVATE/.test(r)),`${state}: operations channel with private lock-screen visibility`);
 return {o,n};}
 const fg=await deliver('foreground');
 check(await wait(()=>synced,5000),'new order emits realtime sync to second authenticated session');
 check(await p.waitFor(n=>document.body.innerText.includes(n),10000,fg.o.orderNumber),'foreground order data reconciles without navigation');
 const counts=(await call('/admin/sync','GET',undefined,observer)).data.counters;
 check(await p.waitFor(n=>[...document.querySelectorAll('.count-badge')].some(e=>e.textContent.trim()===String(n)),10000,counts.pending),'native dashboard badge equals authenticated server pending count');
 await p.evaluate(()=>{FayzNative.pushSignedIn(false);FayzNative.pushSignedIn(true)});
 sh('input keyevent KEYCODE_HOME');const bg=await deliver('Home/background');
 launch(A);await pause(1200);p.close();p=await webview(A,9442);
 await p.evaluate(()=>{FayzNative.pushSignedIn(false);FayzNative.pushSignedIn(true)});p.close();p=null;
 sh('input keyevent KEYCODE_HOME');sh(`am kill ${A}`);await pause(1500);
 // am kill can refuse a recently bound FCM service; kill only this debug app's own UID process.
 let appPid='';try{appPid=sh(`pidof ${A}`).trim();}catch{}
 if(/^\d+$/.test(appPid)) sh(`run-as ${A} kill -9 ${appPid}`);
 await pause(1000);let dead=false;try{dead=!sh(`pidof ${A}`);}catch{dead=true;}
 check(dead,'process-death precondition: debug app process terminated by its own UID (package not force-stopped)');
 const cold=await deliver('simulated background process death');
 sh('cmd statusbar expand-notifications');await pause(1200);const tap=await tapNode(/Yangi buyurtma/,8000);check(!!tap,'notification tapped through Android accessibility UI');
 p=await webview(A,9442);await p.waitFor(()=>document.readyState==='complete',20000);
 if(await p.evaluate(()=>!!document.querySelector('input[type=email]'))){await p.setValue('input[type=email]',creds.email);await p.setValue('input[type=password]',creds.password);await p.click('Kirish');}
 check(await p.waitFor(n=>!!document.querySelector('.modal')&&document.body.innerText.includes(n),20000,cold.o.orderNumber),'cold notification deep link opens the exact order after authentication');
 await p.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
 await p.click('Hisobdan chiqish');check(await p.waitFor(()=>!!document.querySelector('input[type=email]'),10000),'explicit app logout returns to sign-in');
 await pause(1500);check(sql('SELECT COUNT(*) AS n FROM push_tokens')[0].n===0,'logout removes the registered token server-side');
 adb('logcat','-c');const after=await order();await pause(8000);
 const row=sql(`SELECT COUNT(*) AS n FROM push_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.order_id=${Number(after.id)}`)[0];
 check(row.n===0&&!records().some(r=>r.includes(after.orderNumber)),'after logout: no provider send and no device notification');
}catch(e){check(false,'test completed: '+String(e.message).slice(0,160));process.exitCode=1;}
finally{p?.close();ws?.close();if(observer)await call('/admin/logout','POST',{},observer);const out={date:'2026-12-04',environment:'isolated staging',device:'Android 16 ARM64 Google APIs emulator; NOT Samsung A17',results};writeFileSync('docs/v1/evidence/v1.2.4/fcm/real-delivery.json',JSON.stringify(out,null,2));console.log(results.filter(r=>r.status==='PASS').length+' PASS / '+results.filter(r=>r.status==='FAIL').length+' FAIL');if(results.some(r=>r.status==='FAIL'))process.exitCode=1;}
