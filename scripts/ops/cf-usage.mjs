#!/usr/bin/env node
// Cloudflare Free-plan usage report for Fayz Market (docs/v2/CLOUDFLARE_RESOURCE_AUDIT.md). Read-only.
//   node scripts/ops/cf-usage.mjs            table + artifacts/reports/usage/<UTC date>.json
//   node scripts/ops/cf-usage.mjs --json     JSON only
// Exit code: 0 ok · 1 a value ≥ 70 % of a Free limit (warning) · 2 ≥ 90 % (critical) · 3 a source could not be read.
//
// MEASURED here (Cloudflare API via the logged-in Wrangler session, a handful of calls per run):
//   D1 rows read/written and queries in the last 24 h (per database; Free limits are per ACCOUNT, so both databases
//   are summed — every database of the account, other projects included), D1 size, R2 object count and size.
// NOT measured here: Worker requests/day and CPU per request (dashboard → Workers & Pages → Metrics, or
//   `npx wrangler tail <worker> --format json` which reports cpuTime per request), R2 Class A/B operations,
//   Durable Object requests/duration (dashboard). They are listed as "dashboard" so nobody mistakes them for zero.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FREE_LIMITS, level } from './free-limits.mjs';

const root = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const api = join(root, 'apps/api');
const jsonOnly = process.argv.includes('--json');
const wrangler = (...args) => {
  const r = spawnSync('npx', ['wrangler', ...args], { cwd: api, encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' } });
  if (r.status !== 0) return null;
  const text = r.stdout.slice(r.stdout.indexOf('{'));
  try { return JSON.parse(text); } catch { return null; }
};
const mb = s => { const m = String(s).match(/([\d.]+)\s*(B|KB|kB|MB|GB)/); return m ? Number(m[1]) * { B: 1e-6, KB: 1e-3, kB: 1e-3, MB: 1, GB: 1e3 }[m[2]] : NaN; };

const sources = {
  production: wrangler('d1', 'info', 'fayz-market', '--env', 'production', '--json'),
  staging: wrangler('d1', 'info', 'fayz-market-staging', '-c', 'wrangler.staging.toml', '--json'),
  r2: wrangler('r2', 'bucket', 'info', 'fayz-market-images', '--json'),
  r2Staging: wrangler('r2', 'bucket', 'info', 'fayz-market-images-staging', '--json'),
};
const missing = Object.entries(sources).filter(([, v]) => !v).map(([k]) => k);
// The Free allowance belongs to the ACCOUNT: databases of other projects in it use up the same 5 M / 100 k rows.
const all = spawnSync('npx', ['wrangler', 'd1', 'list', '--json'], { cwd: api, encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', CI: '1' } });
const others = (() => { try { return JSON.parse(all.stdout.slice(all.stdout.indexOf('['))).map(d => d.name).filter(n => !['fayz-market', 'fayz-market-staging'].includes(n)); } catch { return null; } })();
if (!others) missing.push('other databases of the account');
const foreign = (others || []).map(name => ({ name, ...(wrangler('d1', 'info', name, '--env', 'production', '--json') || {}) }));
const d1 = [sources.production, sources.staging, ...foreign].filter(Boolean);
const sum = key => d1.reduce((a, d) => a + Number(d[key] || 0), 0);

const rows = [
  { metric: 'D1 rows read (24 h, account)', value: sum('rows_read_24h'), limit: FREE_LIMITS.d1RowsReadPerDay, unit: 'rows', source: 'measured' },
  { metric: 'D1 rows written (24 h, account)', value: sum('rows_written_24h'), limit: FREE_LIMITS.d1RowsWrittenPerDay, unit: 'rows', source: 'measured' },
  { metric: 'D1 production size', value: Number(sources.production?.database_size || 0) / 1e6, limit: FREE_LIMITS.d1DatabaseMB, unit: 'MB', source: 'measured' },
  { metric: 'D1 storage (account)', value: sum('database_size') / 1e6, limit: FREE_LIMITS.d1AccountMB, unit: 'MB', source: 'measured' },
  { metric: 'R2 storage (both buckets)', value: (mb(sources.r2?.bucket_size) || 0) + (mb(sources.r2Staging?.bucket_size) || 0), limit: FREE_LIMITS.r2StorageMB, unit: 'MB', source: 'measured' },
  { metric: 'Worker requests (24 h, account)', value: null, limit: FREE_LIMITS.workerRequestsPerDay, unit: 'requests', source: 'dashboard' },
  { metric: 'Worker CPU per request', value: null, limit: FREE_LIMITS.workerCpuMsPerRequest, unit: 'ms', source: 'wrangler tail' },
  { metric: 'Durable Object requests (24 h)', value: null, limit: FREE_LIMITS.doRequestsPerDay, unit: 'requests', source: 'dashboard' },
].map(r => ({ ...r, percent: r.value == null ? null : Math.round((r.value / r.limit) * 1000) / 10, level: r.value == null ? 'n/a' : level(r.value, r.limit) }));

const report = { at: new Date().toISOString(), limitsCheckedOn: FREE_LIMITS.checkedOn, otherDatabases: foreign.map(d => ({ name: d.name, rowsRead24h: d.rows_read_24h ?? null, rowsWritten24h: d.rows_written_24h ?? null, bytes: d.database_size ?? null })), missingSources: missing, d1Queries24h: { read: sum('read_queries_24h'), write: sum('write_queries_24h') }, r2Objects: Number(sources.r2?.object_count || 0), rows };
mkdirSync(join(root, 'artifacts/reports/usage'), { recursive: true });
writeFileSync(join(root, 'artifacts/reports/usage', `${report.at.slice(0, 10)}.json`), JSON.stringify(report, null, 2));
if (jsonOnly) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`Cloudflare Free usage — ${report.at} (limits checked ${FREE_LIMITS.checkedOn})`);
  for (const r of rows) console.log(`${r.level.padEnd(8)} ${r.metric.padEnd(34)} ${r.value == null ? `see ${r.source}` : `${+r.value.toFixed(2)} / ${r.limit} ${r.unit} (${r.percent} %)`}`);
  if (missing.length) console.log(`could not read: ${missing.join(', ')}`);
}
const worst = rows.some(r => r.level === 'CRITICAL') ? 2 : rows.some(r => r.level === 'WARN') ? 1 : 0;
process.exit(missing.length ? 3 : worst);
