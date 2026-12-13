#!/usr/bin/env node
// Staging deploy for Fayz Market (docs/v2/CONTINUOUS_DEPLOYMENT.md). Deploys apps/api to the STAGING Worker only.
//
//   node scripts/deploy/staging.mjs              tests → staging migrations → deploy → smoke checks
//   node scripts/deploy/staging.mjs --dry-run    everything except the upload and the remote migration apply
//   options: --skip-tests  --allow-dirty  --no-smoke
//
// Safety: the config must be apps/api/wrangler.staging.toml, name "fayz-market-api-staging", and its D1 database,
// R2 bucket and Worker name must all differ from the production values in /wrangler.toml; the logged-in account
// must be the project account. Staging has no build hook, so the production deploy gate (predeploy.mjs) never runs
// and production D1 is never touched. Every staging deploy uses the shared daily Free quota — deploy deliberately.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const api = join(root, 'apps/api');
const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const log = m => console.log(`[staging] ${m}`);
const die = m => { console.error(`[staging] STOP: ${m}`); process.exit(1); };
const run = (cmd, a, cwd = root, quiet = false) => {
  const r = spawnSync(cmd, a, { cwd, encoding: 'utf8', stdio: quiet ? 'pipe' : 'inherit', env: { ...process.env, CI: '1' } });
  if (r.status !== 0) die(`${cmd} ${a.join(' ')} failed${quiet ? `: ${(r.stderr || r.stdout || '').slice(-400)}` : ''}`);
  return r.stdout || '';
};
const field = (toml, key) => toml.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]+)"`, 'm'))?.[1];

// 1. Resource identity — staging and production must never share anything.
export function checkIsolation(stagingToml, productionToml) {
  const s = { name: field(stagingToml, 'name'), db: field(stagingToml, 'database_id'), dbName: field(stagingToml, 'database_name'), bucket: field(stagingToml, 'bucket_name'), account: field(stagingToml, 'account_id') };
  const p = { name: field(productionToml, 'name'), db: field(productionToml, 'database_id'), dbName: field(productionToml, 'database_name'), bucket: field(productionToml, 'bucket_name'), account: field(productionToml, 'account_id') };
  const problems = [];
  if (s.name !== 'fayz-market-api-staging') problems.push(`staging Worker name is "${s.name}"`);
  if (/^\[env\./m.test(stagingToml)) problems.push('staging config must not contain [env.*] sections');
  if (/^\s*build\s*=/m.test(stagingToml)) problems.push('staging config must not run the production deploy gate (build = …)');
  if (!s.db || s.db === p.db || s.dbName === p.dbName) problems.push('staging D1 equals production D1');
  if (!s.bucket || s.bucket === p.bucket || !s.bucket.endsWith('-staging')) problems.push('staging R2 bucket equals production or is not *-staging');
  if (s.name === p.name) problems.push('staging Worker name equals production');
  if (!s.account || s.account !== p.account) problems.push('staging account differs from the project account');
  return { staging: s, production: p, problems };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const stagingToml = readFileSync(join(api, 'wrangler.staging.toml'), 'utf8');
  const { staging, problems } = checkIsolation(stagingToml, readFileSync(join(root, 'wrangler.toml'), 'utf8'));
  if (problems.length) die(problems.join('; '));
  log(`target Worker ${staging.name}, D1 ${staging.dbName}, R2 ${staging.bucket} (isolated from production)`);

  const who = run('npx', ['wrangler', 'whoami'], api, true);
  if (!who.includes(staging.account)) die('wrangler is not logged in to the project account');

  const dirty = run('git', ['status', '--porcelain', '--untracked-files=no'], root, true).split('\n').filter(l => l.trim() && !l.endsWith('.DS_Store'));
  if (dirty.length && !args.has('--allow-dirty')) die(`uncommitted changes (${dirty.length} files); commit first or pass --allow-dirty`);
  const commit = run('git', ['rev-parse', 'HEAD'], root, true).trim() + (dirty.length ? '-dirty' : '');

  if (!args.has('--skip-tests')) { log('typecheck + unit tests'); run('npm', ['run', 'typecheck']); run('npx', ['vitest', 'run']); }

  // 2. Staging migrations (additive only, same rule as production).
  const migrations = readFileSync(join(api, 'migrations.lock.json'), 'utf8');
  const listed = run('npx', ['wrangler', 'd1', 'migrations', 'list', staging.dbName, '--remote', '-c', 'wrangler.staging.toml'], api, true);
  const pending = Object.keys(JSON.parse(migrations).migrations ?? JSON.parse(migrations)).filter(f => listed.includes(f));
  for (const f of pending) {
    const m = readFileSync(join(api, 'migrations', f), 'utf8').match(/\b(DROP\s+TABLE|DROP\s+COLUMN|DELETE\s+FROM|TRUNCATE|UPDATE\s+\w+\s+SET|REPLACE\s+INTO)\b/i);
    if (m) die(`${f} contains "${m[0]}" — not applied automatically, even on staging`);
  }
  log(pending.length ? `pending staging migrations: ${pending.join(', ')}` : 'staging schema up to date');
  if (pending.length && !dryRun) run('npx', ['wrangler', 'd1', 'migrations', 'apply', staging.dbName, '--remote', '-c', 'wrangler.staging.toml'], api);

  // 3. Deploy with the commit stamped into build-info.ts (restored afterwards, never committed).
  const infoPath = join(api, 'src/build-info.ts'), original = readFileSync(infoPath, 'utf8');
  try {
    writeFileSync(infoPath, original.replace(/commit: '[^']*'/, `commit: '${commit}'`).replace(/builtAt: '[^']*'/, `builtAt: '${new Date().toISOString()}'`));
    log(dryRun ? 'wrangler deploy --dry-run' : 'wrangler deploy (staging)');
    run('npx', ['wrangler', 'deploy', '-c', 'wrangler.staging.toml', ...(dryRun ? ['--dry-run', '--outdir', join(root, 'artifacts/archives/worker-staging')] : [])], api);
  } finally { writeFileSync(infoPath, original); }
  if (dryRun || args.has('--no-smoke')) { log('done (no smoke checks)'); process.exit(0); }

  // 4. Smoke checks (read-only).
  const base = `https://${staging.name}.ilyosbeksalayev240.workers.dev`;
  let health;
  for (let i = 0; i < 20; i++) {
    health = await fetch(`${base}/health`).then(r => r.json()).catch(() => null);
    if (health?.commit === commit) break;
    await new Promise(r => setTimeout(r, 3000));
  }
  const checks = [
    [health?.commit === commit, `/health commit = ${commit.slice(0, 12)}`],
    [health?.database === 'ok' && health?.schema?.ok === true, '/health database + schema ok'],
    [(await fetch(`${base}/storefront`)).status === 200, 'GET /storefront 200'],
    [(await fetch(`${base}/products?limit=1`)).status === 200, 'GET /products 200'],
    [(await fetch(`${base}/admin/me`)).status === 401, 'GET /admin/me without session 401'],
  ];
  for (const [ok, name] of checks) console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  process.exit(checks.every(([ok]) => ok) ? 0 : 1);
}
