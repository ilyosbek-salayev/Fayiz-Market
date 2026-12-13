import { t } from './i18n';
// Social platforms for «Biz haqimizda»: names and simple line icons shared by the customer page and the admin editor.
export type SocialPlatform = 'telegram' | 'instagram' | 'facebook' | 'youtube' | 'tiktok' | 'whatsapp' | 'x' | 'website' | 'other';
export type PublicLink = { platform: SocialPlatform; label: string; url: string };
export type About = { name?: string; logo?: string; text?: string; phone?: string; website?: string; address?: string; hours?: string; links: PublicLink[] };

export const SOCIAL_PLATFORMS: { id: SocialPlatform; name: string; example: string }[] = [
  { id: 'telegram', name: t('Telegram'), example: 'https://t.me/kanal_nomi' },
  { id: 'instagram', name: t('Instagram'), example: 'https://instagram.com/sahifa' },
  { id: 'facebook', name: t('Facebook'), example: 'https://facebook.com/sahifa' },
  { id: 'youtube', name: t('YouTube'), example: 'https://youtube.com/@kanal' },
  { id: 'tiktok', name: t('TikTok'), example: 'https://tiktok.com/@sahifa' },
  { id: 'whatsapp', name: t('WhatsApp'), example: 'https://wa.me/998901234567' },
  { id: 'x', name: t('X (Twitter)'), example: 'https://x.com/sahifa' },
  { id: 'website', name: t('Veb-sayt'), example: 'https://misol.uz' },
  { id: 'other', name: t('Boshqa'), example: 'https://…' },
];
export const platformName = (p: SocialPlatform) => SOCIAL_PLATFORMS.find(s => s.id === p)?.name || t('Havola');

const paths: Record<SocialPlatform, string> = {
  telegram: 'M21 4 3 11.2l5.6 2.1L19 6.5l-8.3 8.1v4.9l3-3.1 4.3 3.2z',
  instagram: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zm5 5.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6zM17.3 6.4h.01',
  facebook: 'M14 8h3V4h-3a4 4 0 0 0-4 4v2.5H7.5v4H10V21h4v-6.5h3l.5-4H14V8.6a.6.6 0 0 1 .6-.6z',
  youtube: 'M3.5 7.5A2.5 2.5 0 0 1 5.8 5C8 4.8 10 4.7 12 4.7s4 .1 6.2.3a2.5 2.5 0 0 1 2.3 2.5c.2 3 .2 6 0 9a2.5 2.5 0 0 1-2.3 2.5c-2.2.2-4.2.3-6.2.3s-4-.1-6.2-.3a2.5 2.5 0 0 1-2.3-2.5c-.2-3-.2-6 0-9zM10 9v6l5-3z',
  tiktok: 'M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5M14 3c.4 2.6 2.2 4.4 5 4.7',
  whatsapp: 'M4 20l1.3-4A8 8 0 1 1 8 18.8zM9 8.5c0 3.5 3 6.5 6.5 6.5l1-1.6-2-1-1 .9a5 5 0 0 1-2.8-2.8l.9-1-1-2z',
  x: 'M4 4l16 16M20 4 4 20',
  website: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z',
  other: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
};

export function SocialIcon({ platform, size = 22 }: { platform: SocialPlatform; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[platform] || paths.other} /></svg>;
}

/** Client-side mirror of the server rule (defence in depth): only public https links are ever opened. */
export function isSafeLink(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.username && !u.password && /\.[a-z]{2,24}$/i.test(u.hostname); } catch { return false; }
}

const HOSTS: Partial<Record<SocialPlatform, RegExp>> = {
  telegram: /^(t\.me|telegram\.me)$/, instagram: /^(www\.)?instagram\.com$/, facebook: /^(www\.|m\.)?facebook\.com$|^fb\.com$/,
  youtube: /^(www\.|m\.)?youtube\.com$|^youtu\.be$/, tiktok: /^(www\.)?tiktok\.com$/, whatsapp: /^wa\.me$|^(api\.)?whatsapp\.com$/, x: /^(www\.)?(x|twitter)\.com$/,
};
/** Mirror of the API rule (apps/api/src/about.ts) so the editor can say exactly what is wrong before saving. */
export function linkProblem(platform: SocialPlatform, raw: string): string {
  const name = platformName(platform);
  let u: URL; try { u = new URL(raw.trim()); } catch { return t('{0}: toʻliq havola kiriting (https://…)', name); }
  if (u.protocol !== 'https:') return t('{0}: havola https:// bilan boshlanishi kerak', name);
  if (u.username || u.password || u.port || !/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i.test(u.hostname)) return t('{0}: havola manzili notoʻgʻri', name);
  const rule = HOSTS[platform];
  if (rule && !rule.test(u.hostname.toLowerCase())) return t('{0} havolasi {0} manziliga olib borishi kerak', name);
  if (rule && (u.pathname === '/' || !u.pathname)) return t('{0} havolasida sahifa yoki kanal nomi yoʻq', name);
  return '';
}
