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

it('staging deploy script refuses any overlap with production resources', async () => {
  const { readFileSync } = await import('node:fs');
  // @ts-expect-error plain ESM script without types
  const { checkIsolation } = await import('../../scripts/deploy/staging.mjs');
  const production = readFileSync(resolve('wrangler.toml'), 'utf8'), staging = readFileSync(resolve('apps/api/wrangler.staging.toml'), 'utf8');
  // The owner's production account is separate from the developer's old staging account.
  // Keep the guard unchanged: a real staging deploy from this checkout MUST be refused.
  const actual = checkIsolation(staging, production);
  expect(actual.problems).toEqual(['staging account differs from the project account']);
  expect(actual.staging.account).not.toBe(actual.production.account);
  const sameAccountFixture = staging.replace(/account_id = "[^"]+"/, `account_id = "${actual.production.account}"`);
  expect(checkIsolation(sameAccountFixture, production).problems).toEqual([]);
  expect(checkIsolation(production, production).problems.length).toBeGreaterThan(0);
  const sharedDb = sameAccountFixture.replace(/database_id = "[^"]+"/, `database_id = "${actual.production.db}"`);
  expect(checkIsolation(sharedDb, production).problems.join()).toContain('D1');
});

it('staging rate-limit namespaces differ from production', () => {
  const production = unstable_readConfig({ config: resolve('wrangler.toml') });
  const staging = unstable_readConfig({ config: resolve('apps/api/wrangler.staging.toml') });
  const prodIds = new Set((production.ratelimits ?? []).map(r => r.namespace_id));
  for (const r of staging.ratelimits ?? []) expect(prodIds.has(r.namespace_id)).toBe(false);
});
