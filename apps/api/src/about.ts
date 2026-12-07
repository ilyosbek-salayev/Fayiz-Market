// «Biz haqimizda» (About us): company card + social links, managed by the owner, shown in the customer Profile.
// Stored in the existing `settings` table (keys about_*; links as JSON in about_links) — no new table, no new public
// API: the public part travels inside GET /storefront, so its revision/ETag change whenever the owner saves.
import { z } from 'zod';
import type { App, Bindings } from './lib';
import { audit, ownImageUrl, ownerOnly, parse, putSettings, settingsMap, staffOnly } from './lib';

export const SOCIAL_PLATFORMS = ['telegram', 'instagram', 'facebook', 'youtube', 'tiktok', 'whatsapp', 'x', 'website', 'other'] as const;
export type SocialPlatform = typeof SOCIAL_PLATFORMS[number];
export type SocialLink = { id: string; platform: SocialPlatform; label: string; url: string; active: boolean; position: number };

/** Hosts each platform's links must point to (https only). `website`/`other` accept any public https host. */
const PLATFORM_HOSTS: Partial<Record<SocialPlatform, RegExp>> = {
  telegram: /^(t\.me|telegram\.me)$/,
  instagram: /^(www\.)?instagram\.com$/,
  facebook: /^(www\.|m\.)?facebook\.com$|^fb\.com$/,
  youtube: /^(www\.|m\.)?youtube\.com$|^youtu\.be$/,
  tiktok: /^(www\.)?tiktok\.com$/,
  whatsapp: /^wa\.me$|^(api\.)?whatsapp\.com$/,
  x: /^(www\.)?(x|twitter)\.com$/,
};

/** A safe public https URL: no credentials, no IP literals, no localhost, a real dotted host name, optional platform host. */
export function safeHttpsUrl(raw: string, platform?: SocialPlatform): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host)) return null; // rejects IPs, localhost
  const rule = platform && PLATFORM_HOSTS[platform];
  if (rule && !rule.test(host)) return null;
  if (rule && (u.pathname === '/' || u.pathname === '')) return null; // a profile/channel path is required
  return u.toString();
}

const phone = z.string().trim().max(20).refine(v => v === '' || /^\+\d{7,15}$/.test(v.replace(/[\s()-]/g, '')), 'Telefon raqami +998901234567 koʻrinishida boʻlsin')
  .transform(v => v.replace(/[\s()-]/g, ''));
const website = z.string().trim().max(300).refine(v => v === '' || !!safeHttpsUrl(v), 'Veb-sayt https:// bilan boshlanuvchi toʻgʻri manzil boʻlsin')
  .transform(v => (v ? safeHttpsUrl(v)! : ''));
const linkSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9-]{1,40}$/).optional(),
  platform: z.enum(SOCIAL_PLATFORMS),
  label: z.string().trim().max(40).default(''),
  url: z.string().trim().max(300),
  active: z.boolean().default(true),
  position: z.number().int().min(0).max(999).optional(),
}).strict().superRefine((l, ctx) => { if (!safeHttpsUrl(l.url, l.platform)) ctx.addIssue({ code: 'custom', path: ['url'], message: `${l.platform} havolasi notoʻgʻri (https://… va platformaning oʻz manzili boʻlishi kerak)` }); });

export const aboutInput = (env: Bindings) => z.object({
  name: z.string().trim().max(80),
  logo: ownImageUrl(env),
  text: z.string().trim().max(2000),
  phone,
  website,
  address: z.string().trim().max(200),
  hours: z.string().trim().max(200),
  links: z.array(linkSchema).max(20),
}).strict();

const parseLinks = (raw: string | undefined): SocialLink[] => {
  try {
    const list = JSON.parse(raw || '[]') as SocialLink[];
    return Array.isArray(list) ? list.filter(l => l && SOCIAL_PLATFORMS.includes(l.platform) && !!safeHttpsUrl(l.url, l.platform)) : [];
  } catch { return []; } // a damaged value never breaks the storefront
};

/** Full record for the admin editor (including inactive links). */
export function aboutAdminView(s: Record<string, string>) {
  return {
    name: s.about_name || '', logo: s.about_logo || '', text: s.about_text || '', phone: s.about_phone || '', website: s.about_website || '',
    address: s.about_address || '', hours: s.about_hours || '',
    links: parseLinks(s.about_links).sort((a, b) => a.position - b.position),
  };
}

/** What customers may see: empty fields and inactive links are left out entirely. */
export function aboutPublicView(s: Record<string, string>) {
  const a = aboutAdminView(s);
  const out: Record<string, unknown> = {};
  for (const key of ['name', 'logo', 'text', 'phone', 'website', 'address', 'hours'] as const) if (a[key]) out[key] = a[key];
  out.links = a.links.filter(l => l.active).map(({ platform, label, url }) => ({ platform, label, url }));
  return out as Partial<Omit<ReturnType<typeof aboutAdminView>, 'links'>> & { links: { platform: SocialPlatform; label: string; url: string }[] };
}

export function registerAbout(app: App) {
  app.get('/admin/about', async c => { staffOnly(c); return c.json({ about: aboutAdminView(await settingsMap(c.env.DB)) }); });
  app.put('/admin/about', async c => {
    ownerOnly(c);
    const input = await parse(c, aboutInput(c.env));
    const links: SocialLink[] = input.links.map((l, i) => ({
      id: l.id || `${l.platform}-${i + 1}-${Date.now().toString(36)}`,
      platform: l.platform, label: l.label, url: safeHttpsUrl(l.url, l.platform)!, active: l.active, position: i,
    }));
    await c.env.DB.batch(putSettings(c.env.DB, [
      ['about_name', input.name], ['about_logo', input.logo], ['about_text', input.text], ['about_phone', input.phone],
      ['about_website', input.website], ['about_address', input.address], ['about_hours', input.hours], ['about_links', JSON.stringify(links)],
    ]));
    await audit(c.env.DB, c.get('admin').id, 'about.update', 'about', { links: links.length, active: links.filter(l => l.active).length });
    return c.json({ ok: true, about: aboutAdminView(await settingsMap(c.env.DB)) });
  });
}
