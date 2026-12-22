// Fresh local D1. No external providers, no delivery or order writes.
import assert from 'node:assert/strict';
import { startWorker, PASSWORD } from '../ops/measure/lib.mjs';
const w = await startWorker({port: 18981, flags:'none'});
try {
 const path = '/admin/features', call = w.call;
 const request = async (p, auth, body, method = 'POST') => call(p,{auth,method,body});
 const account = role => ({email:role+'@example.invalid',password:PASSWORD});
 const login = async role => {
  const r = await request('/admin/login',null,account(role));
  assert.equal(r.status,200);
  return 'Bearer '+r.data.token;
 };
 await request('/admin/bootstrap',null,account('owner'));
 const owner=await login('owner');
 for (const role of ['manager','courier']) {
  const r=await request('/admin/users',owner,{...account(role),role,name:role,phone:'+998901112233'});
  assert.equal(r.status,201);
 }
 const manager=await login('manager'), courier=await login('courier');
 const flag=(k,enabled,auth=owner)=>request(path+'/'+k,auth,{enabled},'PUT');
 const list=async()=> (await call(path,{auth:owner})).data.features;
 const keys=['smart_search','notification_center','courier_management','finance','inventory','promotions','loyalty'];
 const baseline=await list();
 assert.deepEqual(baseline.filter(x=>x.enabled).map(x=>x.key),['analytics']);
 assert.deepEqual(baseline.filter(x=>x.ready).map(x=>x.key).sort(),['analytics',...keys].sort());
 assert.equal((await call(path,{auth:courier})).status,403);
 for(const k of baseline.filter(x=>!x.ready)) assert.equal((await flag(k.key,true)).status,409);
 assert.equal(baseline.filter(x=>!x.ready).length,23);
 console.log('PASS production defaults, 23 gates closed, no preview');
 const cat=(await request('/admin/categories',owner,{name:'Sinov',slug:'sinov'})).data.id;
 for(const [i,name] of ['Quloqchin','Soat','Soat maxsus','Soat test'].entries()){
  const r=await request('/admin/products',owner,{name,slug:'test-'+i,categoryId:cat,price:100000,description:'',stock:5,active:i<2,featured:false,images:[]});
  assert.equal(r.status,201);
 }
 const notices='/admin/notifications/feed', dispatch='/admin/live/couriers';
 const finance='/admin/finance/summary', stock='/admin/inventory/reconcile', policy='/admin/commerce/policy';
 const guarded=['/search/options',notices,dispatch,finance,stock,policy,'/admin/promotions'];
 for(const p of guarded)assert.equal((await call(p,{auth:owner})).status,404);
 for(const key of keys){
  for(const auth of [manager,courier])assert.equal((await flag(key,true,auth)).status,403);
  const on=await flag(key,true);assert.equal(on.status,200);assert.equal(on.data.enabled,true);
  assert.equal((await call('/storefront')).data.features[key],true);
  if(key==='smart_search'){
   assert.equal((await call('/search/options')).status,200);
   const run=async q=>{const r=await call('/products?q='+encodeURIComponent(q));assert.equal(r.status,200);return r.data.products.map(x=>x.slug)};
   assert.deepEqual(await run('соат'),['test-1']);
   assert.deepEqual(await run('quloqcin'),['test-0']);
   assert.equal((await call('/products?limit=1&sort=newest')).data.products.length,1);
   await w.measured();
   const ms=[];
   for(let n=0;n<15;n++){const t=performance.now();assert.deepEqual(await run('soat'),['test-1']);ms.push(performance.now()-t)}
   const m=await w.measured();console.log('PASS 4 products, 2 active; hidden excluded, Cyrillic, typo, legacy sort; median ms',ms.sort((a,b)=>a-b)[7].toFixed(2),'D1',JSON.stringify(m.total));
  }else if(key==='notification_center'){
   for(const auth of [owner,manager,courier]){
    const r=await call(notices,{auth});assert.equal(r.status,200);assert.equal(r.data.unread,0);
    assert(Array.isArray(r.data.notifications));
   }
   assert.equal((await call('/customer/notices')).status,401);
  }else if(key==='finance'){
   const r=await call(finance,{auth:owner});
   assert.equal(r.status,200);assert.equal(r.data.received.amount,0);
   for(const auth of [manager,courier]) assert.equal((await call(finance,{auth})).status,403);
  }else if(key==='inventory'){
   const r=await call(stock,{auth:owner});
   assert.equal(r.status,200);assert.equal(r.data.ok,true);
   assert.deepEqual(r.data.refundedHeld,[]);
   const settings=(await call('/admin/inventory/settings',{auth:owner})).data;
   assert.equal(settings.policy,null);assert.equal(settings.policyUsable,false);
   for(const auth of [manager,courier]) assert.equal((await call(stock,{auth})).status,403);
  }else if(key==='promotions'||key==='loyalty'){
   const r=await call(policy,{auth:owner});
   assert.equal(r.status,200);assert.equal(r.data.policy,null);assert.equal(r.data.usable,false);
   assert.equal(r.data.features[key],true);assert.equal(r.data.canEdit,true);
   assert.equal((await call(policy,{auth:manager})).data.canEdit,false);
   assert.equal((await call(policy,{auth:courier})).status,403);
   assert.equal((await call('/storefront')).data.commerce,undefined);
   const product=(await call('/products/test-0')).data.product;
   assert.equal(product.price,100000);assert.equal(product.promo,undefined);
   assert.equal((await request('/pricing/quote',null,{items:[{productId:product.id,quantity:1}]})).status,404);
   if(key==='loyalty'){
    const r=await request('/admin/loyalty/customers/1/adjust',owner,{points:1,reason:'Local QA',requestId:crypto.randomUUID()});
    assert.equal(r.data.error.code,'POLICY_REQUIRED');
   }
  }else{
   assert.equal(key,'courier_management');
   for(const auth of [owner,manager]){
    const r=await call(dispatch,{auth});assert.equal(r.status,200);assert.equal(r.data.live,false);
    assert.equal(r.data.couriers.length,1);
   }
   assert.equal((await call(dispatch,{auth:courier})).status,403);
   assert.equal((await call('/storefront')).data.maps.live.dispatcher,true);
  }
  console.log('PASS',key,'owner on, staff mutation denied, functional smoke');
 }
 for(const key of keys.reverse())assert.equal((await flag(key,false)).data.enabled,false);
 for(const p of guarded)assert.equal((await call(p,{auth:owner})).status,404);
 assert.deepEqual((await list()).filter(x=>x.enabled).map(x=>x.key),['analytics']);
 console.log('PASS rollback 7/7; only analytics on');
}finally{await w.stop()}
