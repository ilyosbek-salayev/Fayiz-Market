// One-time email codes through a real provider (Resend or Brevo HTTP API), configured with managed secrets.
// Without a provider the API answers 503 instead of pretending a code was sent. Local test mode (see lib.ts
// isDevelopment) may echo the code in the response; a deployed Worker never does.
import type { Bindings } from './lib';
import { isDevelopment, providerBase } from './lib';

export type EmailStatus = { configured: boolean; provider: string; devEcho: boolean };
export function emailStatus(env: Bindings): EmailStatus {
  const provider = (env.EMAIL_PROVIDER || '').toLowerCase();
  const configured = !!sender(env.EMAIL_FROM || '') && (provider === 'resend' ? !!env.RESEND_API_KEY : provider === 'brevo' ? !!env.BREVO_API_KEY : false);
  return { configured, provider: provider || 'none', devEcho: isDevelopment(env) && env.OTP_DEV_ECHO === '1' };
}

const base = (env: Bindings) => providerBase(env, 'resend', 'https://api.resend.com');
const brevoBase = (env: Bindings) => providerBase(env, 'brevo', 'https://api.brevo.com/v3');
export function sender(value: string): { name: string; email: string } | null {
  if (/[\r\n]/.test(value)) return null;
  const match = value.trim().match(/^(?:([^<>]+)\s*<([^<>]+)>|([^<>]+))$/);
  if (!match) return null;
  const email = (match[2] || match[3] || '').trim();
  if (!/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(email)) return null;
  return { name: (match[1] || 'Fayz Market').trim(), email };
}
const escape = (s: string) => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

export function codeEmail(code: string, purpose: string) {
  const action = purpose === 'reset' ? 'parolni tiklash' : purpose === 'login' ? 'hisobga kirish' : purpose === 'link' ? 'emailni tasdiqlash' : 'roʻyxatdan oʻtish';
  const subject = `Fayz Market: ${action} kodi ${code}`;
  const text = `Fayz Market — ${action} uchun kod: ${code}\nKod 5 daqiqa amal qiladi. Kodni hech kimga bermang.\nAgar bu siz boʻlmasangiz, xatni eʼtiborsiz qoldiring.`;
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:420px;margin:0 auto;padding:24px;color:#1E1E1E"><p style="margin:0 0 8px;font-size:15px">Fayz Market — ${escape(action)} uchun kod:</p><p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:6px">${escape(code)}</p><p style="margin:0;font-size:13px;color:#6B6B6B">Kod 5 daqiqa amal qiladi. Kodni hech kimga bermang. Agar bu siz boʻlmasangiz, xatni eʼtiborsiz qoldiring.</p></div>`;
  return { subject, text, html };
}

/** Sends one email. Throws when the provider is not configured or refuses the message. */
export async function sendEmail(env: Bindings, to: string, message: { subject: string; text: string; html: string }): Promise<void> {
  if (!emailStatus(env).configured) throw new Error('EMAIL_NOT_CONFIGURED');
  if (emailStatus(env).provider === 'brevo') {
    const res = await fetch(`${brevoBase(env)}/smtp/email`, {
      method: 'POST', headers: { 'api-key': env.BREVO_API_KEY!, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: sender(env.EMAIL_FROM!)!, to: [{ email: to }], subject: message.subject, textContent: message.text, htmlContent: message.html }),
    });
    if (!res.ok) throw new Error(`Email provider refused (${res.status})`);
    return;
  }
  const res = await fetch(`${base(env)}/emails`, {
    method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject: message.subject, text: message.text, html: message.html }),
  });
  if (!res.ok) throw new Error(`Email provider refused (${res.status})`);
}

/** Read-only provider connectivity test; does not claim delivery or request broader provider access. */
export async function testEmail(env: Bindings): Promise<string> {
  if (!emailStatus(env).configured) return 'Sozlanmagan';
  if (emailStatus(env).provider === 'brevo') {
    // A transactional-only key may send but cannot read Account /senders. Use aggregate statistics
    // from the same transactional scope. No message body, addresses, or event records are read.
    const res = await fetch(`${brevoBase(env)}/smtp/statistics/aggregatedReport?days=1`, { headers: { 'api-key': env.BREVO_API_KEY! } });
    if (res.status === 401 || res.status === 403) throw new Error(`Brevo transactional API: HTTP ${res.status}. Kalit ruxsati va IP himoyasini tekshiring.`);
    if (!res.ok) throw new Error(`Brevo transactional API: HTTP ${res.status}`);
    const data = await res.json<{ requests?: number; delivered?: number; range?: string }>().catch(() => null);
    if (!data || (typeof data.requests !== 'number' && typeof data.delivered !== 'number' && typeof data.range !== 'string')) throw new Error('Brevo statistik API javobi kutilgan shaklda emas');
    return 'Brevo transactional API ulanadi. Yuboruvchi tasdigʻi va haqiqiy xat yetib borishi alohida sinov qilinadi.';
  }
  const domain = sender(env.EMAIL_FROM!)!.email.split('@').at(-1)!.toLowerCase();
  const res = await fetch(`${base(env)}/domains`, { headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` } });
  const data = await res.json<any>().catch(() => ({}));
  // A sending-only key cannot list domains. Do not demand a broader credential or claim delivery.
  if ((res.status === 401 || res.status === 403) && data?.name === 'restricted_api_key') return `Kalit faqat yuborish uchun cheklangan. ${domain} domeni Resend’da «verified» ekanini va xat yetib borishini alohida tekshiring.`;
  if (!res.ok) throw new Error(`Resend domen tekshiruvi: HTTP ${res.status}`);
  const found = (data?.data || []).find((d: any) => String(d.name).toLowerCase() === domain);
  if (!found) throw new Error(`${domain || 'EMAIL_FROM'} domeni Resend hisobida topilmadi`);
  if (found.status !== 'verified') throw new Error(`${domain} domeni hali tasdiqlanmagan (holat: ${found.status})`);
  return `${domain} domeni tasdiqlangan`;
}
