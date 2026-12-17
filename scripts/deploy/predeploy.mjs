#!/usr/bin/env node
// Production deploy gate. Wrangler runs this as the custom `build` command of the production config
// (/wrangler.toml and apps/api/wrangler.toml [env.production]) BEFORE it bundles and uploads the Worker, so it runs on
// every Cloudflare Workers Builds deploy (push to `main`) and on every manual production deploy. Any failure here
// stops the deploy and production keeps serving the previous Worker version. Everybody else is refused at once (gate.mjs).
//
//   1. typecheck + unit tests (incl. config drift and migration-lock tests)
//   2. production D1 schema: list pending migrations; refuse destructive ones; otherwise record the D1 Time Travel
//      bookmark and apply them — so new code can never go live ahead of its schema (incident 2026-11-30)
//   3. in Workers Builds only: stamp apps/api/src/build-info.ts with the commit SHA and build time (GET /health)
//
// Environment switches (set in the Workers Builds dashboard only in an emergency, see docs/DEPLOYMENT.md):
//   FAYZ_PRODUCTION_DEPLOY=fayz-market-api   a manual deploy by a person; pending migrations are never applied in this mode
//   FAYZ_AUTO_MIGRATE=0             fail instead of applying pending migrations (apply them by hand first)
//   FAYZ_ALLOW_DESTRUCTIVE=<file>   allow exactly this pending migration although it drops/deletes/updates data
//   FAYZ_PREDEPLOY_SKIP_TESTS=1     skip step 1 (never for a normal release)
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateMode, mayMigrate, refusal } from './gate.mjs';

// Before anything else: a local command that merely picked the production config stops here (OPS-003).
const gate = gateMode(process.env);
if (gate.mode === 'refuse') { console.error(`[predeploy] ${refusal(gate.why)}`); process.exit(1); }

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CONFIG = join(root, 'wrangler.toml'); // top level = production resources (kept identical by deploy-config.test.ts)
const DB = 'fayz-market';
const MIGRATIONS = join(root, 'apps/api/migrations');
const inCI = gate.mode === 'ci';
const log = msg => console.log(`[predeploy] ${msg}`);
const die = msg => { console.error(`[predeploy] FAILED: ${msg}`); process.exit(1); };

function run(cmd, args, extraEnv = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) die(`${cmd} ${args.join(' ')} exited with ${r.status}`);
}
function capture(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1' } });
  if (r.status !== 0) die(`${cmd} ${args.slice(0, 4).join(' ')} … failed:\n${(r.stderr || r.stdout || '').split('\n').slice(-15).join('\n')}`);
  return r.stdout;
}
const wrangler = args => capture('npx', ['wrangler', ...args, '--config', CONFIG]);

/** Strip SQL comments so a word in a comment never trips the destructive-statement check. */
const sqlBody = sql => sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const DESTRUCTIVE = /\b(DROP\s+TABLE|DROP\s+COLUMN|DELETE\s+FROM|TRUNCATE|UPDATE\s+[A-Za-z_"]+\s+SET|REPLACE\s+INTO)\b/i;

const PROD_HEALTH = 'https://fayz-market-api.ilyosbeksalayev240.workers.dev/health';

/** Applied migrations read straight from production D1 (needs a token with D1 access), or null when refused. */
function appliedFromD1() {
  const r = spawnSync('npx', ['wrangler', 'd1', 'execute', DB, '--remote', '--json', '--command', 'SELECT name FROM d1_migrations ORDER BY id', '--config', CONFIG], { cwd: root, encoding: 'utf8', env: { ...process.env, CI: '1' } });
  if (r.status !== 0) { log(`D1 not readable with this token (${(r.stderr || r.stdout || '').split('\n').find(l => /error|auth|permission/i.test(l)) || 'exit ' + r.status})`); return null; }
  return new Set(JSON.parse(r.stdout.slice(r.stdout.indexOf('[')))[0].results.map(x => x.name));
}
/**
 * Fallback when the build token has no D1 permission (the Workers Builds default): the live Worker's public /health
 * reports the newest applied migration. Enough to prove "nothing pending"; applying still needs D1 access.
 */
async function appliedFromHealth(files) {
  try {
    const h = await (await fetch(PROD_HEALTH, { headers: { 'Cache-Control': 'no-cache' } })).json();
    const latest = h?.schema?.applied;
    if (!latest || h.database !== 'ok') return null;
    log(`schema read from production /health: ${latest}`);
    return new Set(files.filter(f => f <= latest));
  } catch { return null; }
}

// 1. Tests
if (process.env.FAYZ_PREDEPLOY_SKIP_TESTS === '1') log('tests SKIPPED by FAYZ_PREDEPLOY_SKIP_TESTS=1');
else { log('typecheck'); run('npm', ['run', 'typecheck', '--silent']); log('unit tests'); run('npx', ['vitest', 'run']); }

// 1b. Admin PWA static files (served by this Worker at /admin-app/)
log('admin PWA build'); run('node', ['scripts/build-pwa.mjs']);

// 2. Schema
const files = readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort();
let applied = appliedFromD1() ?? await appliedFromHealth(files);
if (!applied) die('cannot read the production schema (no D1 access and /health has no schema info). Give the Workers Builds token "D1: Edit" or deploy once manually — docs/DEPLOYMENT.md');
const pending = files.filter(f => !applied.has(f));
if (!pending.length) log(`production schema up to date (${files.at(-1)})`);
else {
  log(`pending migrations: ${pending.join(', ')}`);
  if (!appliedFromD1()) die('pending migrations but this token cannot write D1 — give the Workers Builds token "D1: Edit" (docs/DEPLOYMENT.md) or apply them manually (docs/DATABASE_POLICY.md); production keeps the previous version');
  if (!mayMigrate(gate.mode, process.env)) die(inCI ? 'FAYZ_AUTO_MIGRATE=0 — apply these migrations manually (docs/DATABASE_POLICY.md), then redeploy' : 'a manual deploy (or its dry run) never applies migrations — apply these migrations manually (docs/DATABASE_POLICY.md), then redeploy');
  for (const f of pending) {
    const m = sqlBody(readFileSync(join(MIGRATIONS, f), 'utf8')).match(DESTRUCTIVE);
    if (m && process.env.FAYZ_ALLOW_DESTRUCTIVE !== f) die(`${f} contains "${m[0]}" — data-changing migrations need the owner's approval and a manual, backed-up apply (docs/DATABASE_POLICY.md)`);
  }
  // Time Travel keeps 30 days of point-in-time history; the bookmark printed here is the exact pre-migration restore point.
  const info = wrangler(['d1', 'time-travel', 'info', DB]);
  log(`pre-migration ${(info.match(/bookmark is '([^']+)'/) || [])[0] || 'bookmark: see D1 Time Travel'}`);
  run('npx', ['wrangler', 'd1', 'migrations', 'apply', DB, '--remote', '--config', CONFIG], { CI: '1' });
  applied = appliedFromD1() ?? new Set();
  const still = files.filter(f => !applied.has(f));
  if (still.length) die(`migrations still pending after apply: ${still.join(', ')}`);
  log('migrations applied');
}

// 3. Build identity (only inside the disposable Workers Builds checkout — never dirty a developer's tree)
if (inCI) {
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  const commit = (process.env.WORKERS_CI_COMMIT_SHA || 'unknown').slice(0, 40);
  writeFileSync(join(root, 'apps/api/src/build-info.ts'), `// Generated by scripts/deploy/predeploy.mjs in Cloudflare Workers Builds.\nexport const BUILD = {\n  version: ${JSON.stringify(version)},\n  commit: ${JSON.stringify(commit)},\n  builtAt: ${JSON.stringify(new Date().toISOString())},\n} as const;\n`);
  log(`build-info: ${version} ${commit}`);
}
log('gate passed');
