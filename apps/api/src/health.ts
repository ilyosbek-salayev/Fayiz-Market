// Public, secret-free production health: what is running (version, commit, Worker deployment) and whether the
// database is reachable and on the schema this code needs. Used by scripts/deploy/verify-production.mjs.
import type { App } from './lib';
import { BUILD } from './build-info';
import { storefrontRevision } from './storefront';

/**
 * The newest migration this code relies on. apps/api/migrations.test.ts fails when a newer migration file is added
 * without updating this, so a deploy can never silently run code ahead of its schema (incident 2026-11-30: 1.2.4
 * code went live through a Git build while 0010 was still pending, breaking the admin dashboard after sign-in).
 */
export const REQUIRED_MIGRATION = '0020_manual_refund_cancel.sql';

type VersionMetadata = { id?: string; tag?: string; timestamp?: string };

export function registerHealth(app: App) {
  app.get('/health', async c => {
    const meta = (c.env as unknown as { CF_VERSION_METADATA?: VersionMetadata }).CF_VERSION_METADATA;
    let database: 'ok' | 'error' = 'ok';
    let applied: string | null = null;
    let configRevision: string | null = null;
    try {
      await c.env.DB.prepare('SELECT 1').first();
      try { applied = (await c.env.DB.prepare('SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1').first<{ name: string }>())?.name ?? null; }
      catch { applied = null; } // a database prepared without Wrangler migrations (some local QA seeds)
      configRevision = await storefrontRevision(c.env);
    } catch { database = 'error'; }
    const schemaOk = applied != null && applied >= REQUIRED_MIGRATION;
    c.header('Cache-Control', 'no-store');
    return c.json({
      ok: database === 'ok',
      service: 'Fayz Market API',
      status: database === 'ok' && schemaOk ? 'healthy' : database === 'ok' ? 'degraded' : 'down',
      version: BUILD.version,
      commit: BUILD.commit,
      builtAt: BUILD.builtAt || null,
      deployment: { id: meta?.id || null, tag: meta?.tag || null, timestamp: meta?.timestamp || null },
      environment: c.env.ENVIRONMENT || 'development',
      database,
      schema: { required: REQUIRED_MIGRATION, applied, ok: schemaOk },
      configRevision,
      time: new Date().toISOString(),
    }, database === 'ok' ? 200 : 503);
  });
}
