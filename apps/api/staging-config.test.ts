import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { unstable_readConfig } from 'wrangler';
it('staging cannot bind production data or its Durable Object namespace', () => {
  const production = unstable_readConfig({ config: resolve('wrangler.toml') });
  const staging = unstable_readConfig({ config: resolve('apps/api/wrangler.staging.toml') });
  expect(staging.name).toBe('fayz-market-api-staging');
  expect(staging.name).not.toBe(production.name);
  expect(staging.vars.ENVIRONMENT).toBe('production');
  expect(staging.vars.PUBLIC_BASE_URL).toBe('https://fayz-market-api-staging.ilyosbeksalayev240.workers.dev');
  expect(staging.vars.OTP_DEV_ECHO).toBeUndefined();
  expect(staging.vars.DEV_MOCK_PROVIDERS).toBeUndefined();
  for (const db of staging.d1_databases) {
    expect(production.d1_databases.some(p => p.database_id === db.database_id || p.database_name === db.database_name)).toBe(false);
  }
  for (const bucket of staging.r2_buckets) expect(production.r2_buckets.some(p => p.bucket_name === bucket.bucket_name)).toBe(false);
  expect(staging.durable_objects.bindings).toEqual([{ name: 'HUB', class_name: 'OrderHub' }]);
});
