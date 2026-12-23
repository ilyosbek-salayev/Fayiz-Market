// Owner-only authentication regression: local Worker and synthetic accounts, no production requests.
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const port = Number(process.env.QA_PORT || 8928), api = 'http://127.0.0.1:' + port;
const delay = ms => new Promise(r => setTimeout(r, ms));
if (await fetch(api + '/health').then(() => true, () => false)) throw new Error('QA port busy');
const parent = mkdtempSync(join(tmpdir(), 'fayz-owner-security-'));
const worker = spawn('bash', [join(root,'scripts/deploy-qa/local-worker.sh'), join(parent,'db')], {
 env: {...process.env, QA_PORT: String(port), QA_FEATURE_PREVIEW: 'none', QA_MASTER_KEY: randomBytes(32).toString('base64')},
 detached: true, stdio: 'ignore'
});
let count = 0;
const check = (ok, label) => { assert.ok(ok, label); count++; console.log('PASS '+label); };
const request = async (path, method='GET', body, token) => {
 const r = await fetch(api+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(path==='/admin/bootstrap'?{'X-Bootstrap-Secret':'qa-bootstrap'}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 return {status:r.status,data:await r.json(),cache:r.headers.get('Cache-Control')};
};
const post = (p,b,t)=>request(p,'POST',b,t);
const put = (p,b,t)=>request(p,'PUT',b,t);
const error = r=>r.data?.error?.code;
const totp=(secret,offset=0)=>{
 let bits=''; for(const c of secret) bits+='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0');
 const key=Buffer.from(bits.match(/.{8}/g).map(x=>parseInt(x,2)));
 const message=Buffer.alloc(8);message.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)+offset));
 const h=createHmac('sha1',key).update(message).digest(), o=h[19]&15;
 return String((h.readUInt32BE(o)&0x7fffffff)%1e6).padStart(6,'0');
};
try{
 let health;
 for(let n=0;n<240;n++){health=await request('/health').catch(()=>null);if(health?.status===200&&health.data.schema?.ok)break;await delay(500);}
 check(health?.data?.database==='ok','isolated D1 migrated');
 const email='owner-security@example.invalid', pw='Local-QA-Owner-123456!', next='Local-QA-New-123456!', other='Local-QA-Second-123456!';
 const login=(p=pw)=>post('/admin/login',{email,password:p});
 check((await post('/admin/bootstrap',{email,password:pw})).status===201,'synthetic owner created');
 const original=await login(), token=original.data.token;
 check(original.status===200&&!!token,'password sign-in before enrollment');
 check(original.cache?.includes('no-store'),'login response is not cacheable');
 const second=(await post('/admin/users',{email:'backup@example.invalid',password:other,role:'owner'},token));
 check(second.status===201,'synthetic second owner created');
 const backup=(await post('/admin/login',{email:'backup@example.invalid',password:other})).data.token;
 check((await put('/admin/features/admin_2fa',{enabled:true},token)).status===200,'2FA available for owner controlled opt-in');
 check((await put('/admin/features/owner_recovery',{enabled:true},token)).status===200,'recovery available for owner controlled opt-in');
 const setup=await post('/admin/security/mfa/start',{},token);
 check(setup.status===200&&!!setup.data.secret,'authenticator enrollment starts');
 check((await login()).status===200,'unconfirmed enrollment does not lock owner out');
 const confirm=await post('/admin/security/mfa/confirm',{code:totp(setup.data.secret,-1)},token);
 const codes=confirm.data.recoveryCodes;
 check(confirm.status===200&&codes?.length===10&&new Set(codes).size===10,'ten unique recovery codes issued only after confirmation');
 const challenge=await login();
 check(challenge.status===401&&error(challenge)==='MFA_REQUIRED'&&!challenge.data.token,'confirmed enrollment requires MFA immediately');
 const mfa=await post('/admin/login/mfa',{challenge:challenge.data.challenge,code:codes[0]});
 check(mfa.status===200&&!!mfa.data.token&&mfa.data.recoveryCodesLeft===9,'offline recovery code logs in once');
 const challenge2=await login();
 check(error(await post('/admin/login/mfa',{challenge:challenge2.data.challenge,code:codes[0]}))==='INVALID_CODE','used code refused');
 const invalid=await post('/admin/recover',{email,code:'AAAAA-AAAAA',password:next});
 const unknown=await post('/admin/recover',{email:'unknown@example.invalid',code:'AAAAA-AAAAA',password:next});
 check(invalid.status===401&&unknown.status===401&&JSON.stringify(invalid.data)===JSON.stringify(unknown.data),'reset failure does not reveal owner email');
 const recover={email,code:codes[1],password:next};
 const race=await Promise.all([post('/admin/recover',recover),post('/admin/recover',recover)]);
 check(race.filter(x=>x.status===200).length===1&&race.filter(x=>x.status===401).length===1,'parallel recovery accepts exactly one use');
 check((await request('/admin/me','GET',undefined,mfa.data.token)).status===401,'password recovery revokes old sessions');
 check(error(await login(next))==='MFA_REQUIRED'&&(await login()).status===401,'new password still requires MFA and old password fails');
 check(error(await put('/admin/features/admin_2fa',{enabled:false},backup))==='MFA_ENROLLED','global switch cannot bypass an enrolled account');
 check(error(await login(next))==='MFA_REQUIRED','enrolled owner stays protected');
 const freshChallenge=await login(next), fresh=await post('/admin/login/mfa',{challenge:freshChallenge.data.challenge,code:codes[2]});
 check(fresh.status===200,'owner can regain access with another saved code');
 const final='Local-QA-Final-123456!';
 check((await post('/admin/password',{currentPassword:next,password:final},fresh.data.token)).status===200,'authenticated owner can change own password');
 check(error(await login(final))==='MFA_REQUIRED'&&(await login(next)).status===401,'self-change preserves MFA and rejects previous password');
 console.log(count+' checks PASS');
}finally{
 try{process.kill(-worker.pid);}catch{}
 await delay(300);rmSync(parent,{recursive:true,force:true});
}
