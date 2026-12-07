#!/usr/bin/env node
// Code-only rollback of the production Worker to an earlier version. Never touches D1 or R2: migrations are additive,
// so older code keeps working on the newer schema (docs/DATABASE_POLICY.md). Restoring the database from a backup is
// NOT a rollback step — it would drop orders placed since the backup.
//   node scripts/deploy/rollback.mjs                       list recent versions (no change)
//   node scripts/deploy/rollback.mjs --previous --yes      roll back to the version before the current one
//   node scripts/deploy/rollback.mjs <version-id> --yes    roll back to that version
// Durable Object note: every version since 1.2.4 binds OrderHub; do not roll back past 4f030d8e (first 1.2.4 build)
// without reading docs/DEPLOYMENT.md.
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CONFIG = join(root, 'wrangler.toml');
const args = process.argv.slice(2);
const wr = (a, inherit = false) => spawnSync('npx', ['wrangler', ...a, '--config', CONFIG], { cwd: root, encoding: 'utf8', stdio: inherit ? 'inherit' : 'pipe', env: { ...process.env, CI: '1' } });

const listed = wr(['deployments', 'list', '--json']);
if (listed.status !== 0) { console.error(listed.stderr); process.exit(1); }
const deployments = JSON.parse(listed.stdout.slice(listed.stdout.indexOf('[')));
const versions = deployments.map(d => ({ id: d.versions?.[0]?.version_id, at: d.created_on })).filter(v => v.id);
const current = versions.at(-1)?.id;
console.log('recent production versions (oldest → newest):');
for (const v of versions.slice(-8)) console.log(`  ${v.id}  ${v.at}${v.id === current ? '  ← live' : ''}`);

let target = args.find(a => /^[0-9a-f-]{36}$/.test(a));
if (args.includes('--previous')) target = [...versions].reverse().find(v => v.id !== current)?.id;
if (!target) { console.log('\nno target given — nothing changed'); process.exit(0); }
if (target === current) { console.log('target is already live'); process.exit(0); }
// Versions before the first 1.2.4 build do not export the OrderHub Durable Object class that production now has.
const FIRST_DO = versions.find(v => v.id.startsWith('4f030d8e'));
const targetAt = versions.find(v => v.id === target)?.at;
if (FIRST_DO && targetAt && targetAt < FIRST_DO.at && !args.includes('--allow-pre-durable-object')) {
  console.error(`refusing: ${target} predates the OrderHub Durable Object (4f030d8e). See docs/DEPLOYMENT.md before overriding.`);
  process.exit(1);
}
// Stale-job guard: a CI job may only roll back the build it verified. If production already runs another commit
// (a newer push deployed meanwhile), do nothing.
const onlyIf = args[args.indexOf('--only-if-live-commit') + 1];
if (args.includes('--only-if-live-commit')) {
  const live = await fetch('https://fayz-market-api.ilyosbeksalayev240.workers.dev/health', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}));
  if (live.commit !== onlyIf) { console.log(`live commit ${live.commit ?? '(unknown)'} ≠ ${onlyIf}: a newer build is live — no rollback`); process.exit(0); }
}
if (!args.includes('--yes')) { console.log(`\nwould roll back ${current} → ${target}; re-run with --yes`); process.exit(0); }
const r = wr(['rollback', target, '--message', `rollback via scripts/deploy/rollback.mjs from ${current}`], true);
process.exit(r.status ?? 1);
