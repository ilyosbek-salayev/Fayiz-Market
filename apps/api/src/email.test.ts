import { afterEach, describe, expect, it, vi } from 'vitest';
import { codeEmail, emailStatus, sender, sendEmail, testEmail } from './email';
import type { Bindings } from './lib';
const env = { EMAIL_PROVIDER:'brevo', BREVO_API_KEY:'fake-test-key', EMAIL_FROM:'Fayz Market <owner@example.invalid>' } as Bindings;
const message = codeEmail('123456','register');
afterEach(() => vi.unstubAllGlobals());
describe('Brevo email transport', () => {
  it('requires the selected provider key and valid sender', () => {
    expect(emailStatus(env).configured).toBe(true);
    expect(emailStatus({...env,BREVO_API_KEY:undefined,RESEND_API_KEY:'wrong-provider'}).configured).toBe(false);
    expect(emailStatus({...env,EMAIL_FROM:'bad'}).configured).toBe(false);
    expect(sender('owner@example.invalid')).toEqual({name:'Fayz Market',email:'owner@example.invalid'});
    expect(sender('Bad\r\nHeader <owner@example.invalid>')).toBeNull();
  });
  it('sends one purpose-specific message with a provider-only credential and no customer password', async () => {
    const f=vi.fn(async()=>new Response('{}',{status:201}));vi.stubGlobal('fetch',f);
    await sendEmail(env,'tester@example.invalid',message);
    expect(f).toHaveBeenCalledWith('https://api.brevo.com/v3/smtp/email',expect.objectContaining({method:'POST',headers:{'api-key':'fake-test-key','Content-Type':'application/json'}}));
    const body=JSON.parse((f.mock.calls[0] as unknown as [string,RequestInit])[1].body as string);
    expect(body).toEqual({sender:{name:'Fayz Market',email:'owner@example.invalid'},to:[{email:'tester@example.invalid'}],subject:message.subject,textContent:message.text,htmlContent:message.html});
  });
  it('does not claim a rejected send succeeded', async () => {
    vi.stubGlobal('fetch',vi.fn(async()=>new Response('{}',{status:429})));
    await expect(sendEmail(env,'tester@example.invalid',message)).rejects.toThrow('429');
  });
  it('requires a matching active sender in the read-only connection check', async () => {
    const f=vi.fn(async()=>new Response(JSON.stringify({senders:[{email:'OWNER@example.invalid',active:true}]}),{status:200}));vi.stubGlobal('fetch',f);
    await expect(testEmail(env)).resolves.toContain('alohida sinov');
    expect(f).toHaveBeenCalledWith('https://api.brevo.com/v3/senders',{headers:{'api-key':'fake-test-key'}});
  });
  it('refuses inactive or wrong sender and invalid credentials', async () => {
    for(const [body,status] of [[{senders:[{email:'owner@example.invalid',active:false}]},200],[{senders:[{email:'other@example.invalid',active:true}]},200],[{},401]] as const) {
      vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify(body),{status})));
      await expect(testEmail(env)).rejects.toThrow();
    }
  });
  it('keeps mock provider requests local only in development',async()=>{
    const f=vi.fn(async()=>new Response('{}',{status:201}));vi.stubGlobal('fetch',f);
    await sendEmail({...env,ENVIRONMENT:'development',PUBLIC_BASE_URL:'http://127.0.0.1:8788',DEV_MOCK_PROVIDERS:'http://127.0.0.1:8790'},'tester@example.invalid',message);
    expect(f).toHaveBeenCalledWith('http://127.0.0.1:8790/brevo/smtp/email',expect.anything());
    await sendEmail({...env,ENVIRONMENT:'production',PUBLIC_BASE_URL:'https://example.workers.dev',DEV_MOCK_PROVIDERS:'http://127.0.0.1:8790'},'tester@example.invalid',message);
    expect(f).toHaveBeenCalledWith('https://api.brevo.com/v3/smtp/email',expect.anything());
  });
  it('preserves Resend sending-only credentials without claiming delivery',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({name:'restricted_api_key'}),{status:401})));
    await expect(testEmail({...env,EMAIL_PROVIDER:'resend',RESEND_API_KEY:'fake-resend-key'})).resolves.toContain('alohida tekshiring');
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({name:'invalid_api_key'}),{status:401})));
    await expect(testEmail({...env,EMAIL_PROVIDER:'resend',RESEND_API_KEY:'fake-resend-key'})).rejects.toThrow();
  });
});
