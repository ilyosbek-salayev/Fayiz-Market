// Android Admin update notice (docs/AUTOMATIC_UPDATES.md). The owner publishes the newest signed APK somewhere over
// HTTPS and records its versionCode, URL and SHA-256 here; the admin app compares its own versionCode and offers the
// download. Android itself installs it only with the user's confirmation and only if the signature matches.
import { z } from 'zod';
import { ownerOnly, parse, putSettings, settingsMap, type App } from './lib';

const release = z.object({
  versionCode: z.number().int().min(1).max(2_100_000_000),
  url: z.string().trim().url().max(500).refine(u => u.startsWith('https://'), 'Faqat https havola'),
  sha256: z.string().trim().toLowerCase().regex(/^[a-f0-9]{64}$/, 'SHA-256: 64 ta 16-lik belgi'),
  notes: z.string().trim().max(300).default(''),
});
export function registerReleases(app: App) {
  app.get('/admin/app-release', async c => {
    const raw = (await settingsMap(c.env.DB)).release_admin_android;
    let adminAndroid = null; try { adminAndroid = raw ? release.parse(JSON.parse(raw)) : null; } catch { adminAndroid = null; }
    return c.json({ adminAndroid });
  });
  app.put('/admin/app-release', async c => {
    ownerOnly(c);
    const input = await parse(c, z.object({ adminAndroid: release.nullable() }));
    await c.env.DB.batch(putSettings(c.env.DB, [['release_admin_android', input.adminAndroid ? JSON.stringify(input.adminAndroid) : '']]));
    return c.json({ ok: true });
  });
}
