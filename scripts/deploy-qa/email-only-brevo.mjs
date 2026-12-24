// Run against an isolated local Worker and fake Brevo API. No real messages or production requests.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const PORT=8967, MPORT=8968, API='http://127.0.0.1:'+PORT, MOCK='http://127.0.0.1:'+MPORT;
const KEY='fake-brevo-qa-api-key-never-real', FROM='owner@example.invalid';
const delivered=[];
const mock=createServer(async(req,res)=>{
  const json=(status,result)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(result));};
  if(req.headers['api-key']!==KEY)return json(401,{});
  if(req.url==='/brevo/senders')return json(403,{code:'permission_denied'});
  if(req.url==='/brevo/smtp/statistics/aggregatedReport?days=1')return json(200,{requests:delivered.length,delivered:delivered.length});
  if(req.url==='/brevo/smtp/email'&&req.method==='POST'){
    let raw='';for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);
    if(body.sender.email!==FROM||body.to?.length!==1)return json(400,{});
    delivered.push(body);return json(201,{messageId:'fake-delivered-'+delivered.length});
  }
  json(404,{});
});
await new Promise(r=>mock.listen(MPORT,'127.0.0.1',r));
const dir=mkdtempSync(join(tmpdir(),'fayz-brevo-email-qa-'));
const env=join(dir,'providers.env');writeFileSync(env,'DEV_MOCK_PROVIDERS='+MOCK+'\n',{mode:0o600});
const child=spawn('bash',[join(dirname(fileURLToPath(import.meta.url)),'local-worker.sh'),join(dir,'db')],{detached:true,env:{...process.env,QA_PORT:String(PORT),QA_ENV_FILE:env,QA_OTP_ECHO:'0',QA_FEATURE_PREVIEW:'map_engine'},stdio:'ignore'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const call=async(path,method='GET',body,auth,headers={})=>{
  const r=await fetch(API+path,{method,headers:{...headers,...(body?{'content-type':'application/json'}:{}),...(auth?{Authorization:auth}:{})},body:body?JSON.stringify(body):undefined});
  return {status:r.status,data:await r.json().catch(()=>({}))};
};
const ok=(condition,label)=>{assert(condition,label);console.log('PASS '+label);};
function code(email){const m=delivered.filter(x=>x.to[0].email===email).at(-1);return /\b(\d{6})\b/.exec(m?.textContent||'')?.[1];}
try{
  let up=false;for(let n=0;n<180;n++){try{up=(await fetch(API+'/health')).ok;if(up)break;}catch{}await wait(500);}
  assert(up,'isolated worker startup');
  let r=await call('/auth/config');ok(!r.data.phone.enabled&&!r.data.email.enabled,'unconfigured SMS/email fail closed');
  const owner={email:'owner-qa@example.invalid',password:'Owner-QA-Only-2026'};
  r=await call('/admin/bootstrap','POST',owner,undefined,{'X-Bootstrap-Secret':'qa-bootstrap'});assert.equal(r.status,201);
  r=await call('/admin/login','POST',owner);assert(r.data.token);
  const auth='Bearer '+r.data.token;
  r=await call('/admin/integrations/email/secrets','PUT',{EMAIL_PROVIDER:'brevo',BREVO_API_KEY:KEY,EMAIL_FROM:'Fayz Market <'+FROM+'>'},auth);ok(r.status===200,'owner saves write-only managed Brevo credentials');
  r=await call('/admin/integrations','GET',undefined,auth);ok(!JSON.stringify(r.data).includes(KEY)&&r.data.integrations.find(i=>i.key==='email')?.configured,'integration status does not expose API key');
  r=await call('/admin/integrations/email/test','POST',undefined,auth);ok(r.status===200&&r.data.ok&&delivered.length===0,'transactional-scope connection check sends no message even with Account /senders forbidden');
  r=await call('/auth/config');ok(r.data.email.enabled&&!r.data.phone.enabled&&!r.data.email.devEcho,'email-only configuration; SMS and echo disabled');
  r=await call('/auth/otp','POST',{phone:'+998901234567',purpose:'register'});ok(r.status===503,'SMS remains unavailable on server');
  const accounts=['first@example.invalid','second@example.invalid'];
  const tokens=[];
  for(const email of accounts){
    r=await call('/auth/email/otp','POST',{email,purpose:'register'});ok(r.status===200&&r.data.devCode===undefined&&!!code(email),'registration sends actual adapter request without echo');
    const otp=code(email);r=await call('/auth/email/register','POST',{email,code:otp,name:'QA Customer',password:'Customer-QA-2026'});
    ok(r.status===201&&r.data.customer.emailVerified,'OTP confirms email and registers customer');tokens.push('Customer '+r.data.token);
    r=await call('/auth/email/register','POST',{email,code:otp,name:'QA Customer',password:'Customer-QA-2026'});ok(r.status===400,'registration code cannot be reused');
  }
  // The real 60-second per-address limit is preserved. Test login and reset after one wait.
  await wait(61000);
  r=await call('/auth/email/otp','POST',{email:accounts[0],purpose:'login'});assert.equal(r.status,200);
  for(let n=0;n<30&&!delivered.at(-1)?.subject.includes('kirish');n++)await wait(100);
  r=await call('/auth/email/login','POST',{email:accounts[0],code:code(accounts[0])});ok(r.status===200&&r.data.customer.emailVerified,'email code login');
  r=await call('/auth/email/otp','POST',{email:accounts[1],purpose:'reset'});assert.equal(r.status,200);
  for(let n=0;n<30&&!delivered.at(-1)?.subject.includes('tiklash');n++)await wait(100);
  r=await call('/auth/email/reset','POST',{email:accounts[1],code:code(accounts[1]),password:'New-Customer-QA-2026'});ok(r.status===200,'password reset through emailed code');
  r=await call('/auth/me','GET',undefined,tokens[1]);ok(r.status===401,'old session revoked after reset');
  r=await call('/auth/login','POST',{email:accounts[1],password:'New-Customer-QA-2026'});assert.equal(r.status,200);
  const customer='Customer '+r.data.token;
  r=await call('/auth/me','DELETE',{confirm:'DELETE'},customer);ok(r.status===200,'account deletion available to authenticated customer');
  r=await call('/auth/me','GET',undefined,customer);ok(r.status===401,'deleted account session revoked');
  console.log('Local mock provider integration complete; real delivery remains NOT TESTED.');
}finally{
  try{process.kill(-child.pid,'SIGTERM');}catch{}
  await new Promise(r=>mock.close(r));
}
