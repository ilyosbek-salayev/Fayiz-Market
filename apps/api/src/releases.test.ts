import { Hono } from 'hono';
import { expect, it, vi } from 'vitest';
import type { Env } from './lib';
import { registerReleases } from './releases';

const app = new Hono<Env>();
registerReleases(app);
const digest = 'a'.repeat(64);
function storage() {
  const get = vi.fn(async (key: string) => key.endsWith('.sha256')
    ? { text: async () => digest } : { body: 'apk', size: 3 });
  return { get };
}

it.each(['Admin-v1.2.4-18', 'Customer-v1.2.4-18', 'Admin-v2.0.0-19', 'Customer-v2.0.0-19'])(
  'serves signed release and checksum for %s', async suffix => {
    const file = 'FayzMarket-' + suffix + '.apk';
    const IMAGES = storage();
    const r = await app.request('/downloads/' + file, {}, { IMAGES });
    expect(r.status).toBe(200);
    expect(r.headers.get('X-Content-SHA256')).toBe(digest);
    expect(await r.text()).toBe('apk');
    expect(IMAGES.get.mock.calls.flat()).toEqual(['releases/' + file, 'releases/' + file + '.sha256']);
  });

it.each(['Admin-v2.0.1-19.apk', 'Admin-v2x0x0-19.apk', 'Admin-v2.0.0-19.aab', 'Other-v2.0.0-19.apk'])(
  'rejects unsupported download %s before storage', async suffix => {
    const IMAGES = storage();
    expect((await app.request('/downloads/FayzMarket-' + suffix, {}, { IMAGES })).status).toBe(404);
    expect(IMAGES.get).not.toHaveBeenCalled();
  });
