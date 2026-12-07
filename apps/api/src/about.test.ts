import { describe, expect, it } from 'vitest';
import { aboutInput, aboutPublicView, safeHttpsUrl } from './about';

const env = { PUBLIC_BASE_URL: 'https://api.example.uz' } as never;
const base = { name: 'Fayz Market', logo: '', text: 'Aksessuarlar', phone: '', website: '', address: '', hours: '', links: [] as unknown[] };

describe('about: URL safety', () => {
  it('accepts real platform links', () => {
    expect(safeHttpsUrl('https://t.me/fayzmarket', 'telegram')).toBe('https://t.me/fayzmarket');
    expect(safeHttpsUrl('https://www.instagram.com/fayz.market/', 'instagram')).toBe('https://www.instagram.com/fayz.market/');
    expect(safeHttpsUrl('https://fayz.uz', 'website')).toBe('https://fayz.uz/');
  });
  it('rejects unsafe or mismatched links', () => {
    for (const [url, platform] of [
      ['http://t.me/fayz', 'telegram'], ['javascript:alert(1)', 'other'], ['https://evil.com/t.me', 'telegram'],
      ['https://t.me/', 'telegram'], ['https://user:pw@instagram.com/x', 'instagram'], ['https://127.0.0.1/x', 'other'],
      ['https://localhost/x', 'website'], ['tg://resolve?domain=x', 'telegram'], ['https://instagram.com.evil.io/x', 'instagram'],
      ['https://t.me:8443/x', 'telegram'], ['data:text/html,x', 'website'],
    ] as const) expect(safeHttpsUrl(url, platform), url).toBeNull();
  });
});

describe('about: admin input', () => {
  const schema = aboutInput(env);
  it('rejects a bad Instagram URL and a bad phone', () => {
    expect(schema.safeParse({ ...base, links: [{ platform: 'instagram', url: 'https://t.me/x' }] }).success).toBe(false);
    expect(schema.safeParse({ ...base, phone: '12345' }).success).toBe(false);
    expect(schema.safeParse({ ...base, website: 'http://fayz.uz' }).success).toBe(false);
  });
  it('normalizes phone and accepts valid links', () => {
    const r = schema.parse({ ...base, phone: '+998 90 123-45-67', links: [{ platform: 'telegram', label: 'Kanal', url: 'https://t.me/fayz' }] });
    expect(r.phone).toBe('+998901234567');
    expect(r.links[0].active).toBe(true);
  });
  it('rejects unknown fields and foreign logo URLs', () => {
    expect(schema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(schema.safeParse({ ...base, logo: 'https://evil.com/logo.png' }).success).toBe(false);
  });
});

describe('about: public view', () => {
  it('hides empty fields and inactive links, keeps order', () => {
    const links = [
      { id: 'a', platform: 'instagram', label: '', url: 'https://instagram.com/fayz', active: true, position: 1 },
      { id: 'b', platform: 'telegram', label: 'Kanal', url: 'https://t.me/fayz', active: true, position: 0 },
      { id: 'c', platform: 'tiktok', label: '', url: 'https://tiktok.com/@fayz', active: false, position: 2 },
      { id: 'd', platform: 'telegram', label: '', url: 'https://evil.com/x', active: true, position: 3 },
    ];
    const v = aboutPublicView({ about_name: 'Fayz', about_phone: '', about_links: JSON.stringify(links) });
    expect(v).toEqual({ name: 'Fayz', links: [{ platform: 'telegram', label: 'Kanal', url: 'https://t.me/fayz' }, { platform: 'instagram', label: '', url: 'https://instagram.com/fayz' }] });
  });
  it('survives a damaged stored value', () => {
    expect(aboutPublicView({ about_links: '{oops' })).toEqual({ links: [] });
  });
});
