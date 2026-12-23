#!/usr/bin/env node
// Applies pending D1 migrations BY HAND, one file at a time, and looks at the shop after every file (the deploy gate refuses 0013–0016
// on purpose: docs/v2/RELEASE_AND_ROLLBACK_PLAN.md). Stops at the first difference; every step alone is safe for the code that is live.
//   node scripts/deploy/migrate-steps.mjs staging                 applies on fayz-market-staging
//   node scripts/deploy/migrate-steps.mjs staging --look          only looks: pending files, restore point, counts
//   FAYZ_PRODUCTION_MIGRATE=fayz-market node scripts/deploy/migrate-steps.mjs production --backup <folder of scripts/ops/backup.sh>
// Production needs the owner's approval in the conversation, the variable above and a checked backup not older than two hours.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkIsolation } from './staging.mjs';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, ''), api = path.join(ROOT, 'apps/api'), [target, ...rest] = process.argv.slice(2), LOOK = rest.includes('--look');
const die = m => { console.error(`[migrate] STOP: ${m}`); process.exit(1); }, log = m => console.log(`[migrate] ${new Date().toTimeString().slice(0, 8)} ${m}`);
if (!['staging', 'production'].includes(target)) die('name the target: staging or production');
const { staging, production, problems } = checkIsolation(readFileSync(path.join(api, 'wrangler.staging.toml'), 'utf8'), readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8')); const targetProblems = target === 'production' ? problems.filter(p => p !== 'staging account differs from the project account') : problems; if (targetProblems.length) die(targetProblems.join('; '));
const at = target === 'staging' ? staging : production, LIVE = target === 'production' ? 'https://fayz-market-api.marketfayz821.workers.dev' : `https://${at.name}.ilyosbeksalayev240.workers.dev`;
if (target === 'production' && !LOOK) {
  if (process.env.FAYZ_PRODUCTION_MIGRATE !== 'fayz-market') die('production: the owner approves this step in the conversation, then FAYZ_PRODUCTION_MIGRATE=fayz-market');
  const b = rest[rest.indexOf('--backup') + 1], dump = b && path.join(b, 'd1.sql'); if (!rest.includes('--backup') || !existsSync(dump || '')) die('production: --backup <folder with d1.sql>');
  if (Date.now() - statSync(dump).mtimeMs > 2 * 3600_000) die('the backup is older than two hours: make a new one');
  if (!readFileSync(path.join(b, 'SHA256SUMS.txt'), 'utf8').includes(createHash('sha256').update(readFileSync(dump)).digest('hex'))) die('the backup does not match its checksum');
}
const tmp = mkdtempSync(path.join(tmpdir(), 'fayz-migrate-')), config = path.join(tmp, 'wrangler.toml'), dir = path.join(tmp, 'migrations'); mkdirSync(dir);
// A config of its own: one database, no Worker, no build command. The folder holds the files up to the current step only.
writeFileSync(config, `name = "fayz-migrate"\ncompatibility_date = "2025-06-01"\naccount_id = "${at.account}"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "${at.dbName}"\ndatabase_id = "${at.db}"\nmigrations_dir = "migrations"\n`);
const wrangler = (...a) => execFileSync('npx', ['wrangler', ...a, '--config', config], { cwd: api, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1' }, maxBuffer: 1 << 26 });
const q = sql => JSON.parse(wrangler('d1', 'execute', at.dbName, '--remote', '--json', '--command', sql)).at(-1).results;
const health = async () => { for (let i = 0; i < 4; i++) { const h = await fetch(LIVE + '/health').then(r => r.json()).catch(() => null); if (h?.database === 'ok' && h.schema.ok) return h; await new Promise(r => setTimeout(r, 2000)); } return null; };
let failed = '';
try {
  if (!execFileSync('npx', ['wrangler', 'whoami'], { cwd: api, encoding: 'utf8' }).includes(at.account)) die('wrangler is not signed in to the project account');
  const files = readdirSync(path.join(api, 'migrations')).filter(f => f.endsWith('.sql')).sort(), done = new Set(q('SELECT name FROM d1_migrations').map(r => r.name)), pending = files.filter(f => !done.has(f)); for (const f of files.filter(f => done.has(f))) copyFileSync(path.join(api, 'migrations', f), path.join(dir, f));
  log(`${target}: ${at.dbName}, applied up to ${[...done].sort().at(-1)}, pending ${pending.join(', ') || 'nothing'}`); const last = [...done].sort().at(-1); if (pending.some(f => f < last)) die('a pending file is older than an applied one');
  const lock = JSON.parse(readFileSync(path.join(api, 'migrations.lock.json'), 'utf8')), sums = lock.migrations ?? lock; for (const f of pending) { const s = createHash('sha256').update(readFileSync(path.join(api, 'migrations', f))).digest('hex'); if (!JSON.stringify(sums[f] ?? '').includes(s)) die(`${f} differs from migrations.lock.json`); }
  const h0 = await health(); if (!h0) die('the live Worker is not healthy before the start'); log(`live code ${h0.commit.slice(0, 7)}, schema ${h0.schema.applied}`);
  log(`restore point: ${(wrangler('d1', 'time-travel', 'info', at.dbName).match(/[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{32}/) || ['?'])[0]}`);
  // Only what existed at the start is compared: the shop may take an order meanwhile. No row is printed, only counts and sums.
  const max = q('SELECT (SELECT COALESCE(MAX(id),0) FROM orders) AS o,(SELECT COALESCE(MAX(id),0) FROM payments) AS p,(SELECT COALESCE(MAX(id),0) FROM customers) AS c')[0];
  const look = () => q(`SELECT (SELECT COUNT(*) FROM orders WHERE id<=${max.o}) AS orders,(SELECT COALESCE(SUM(total),0) FROM orders WHERE id<=${max.o}) AS total,(SELECT COUNT(*) FROM order_items WHERE order_id<=${max.o}) AS lines,(SELECT COALESCE(SUM(amount),0) FROM payments WHERE id<=${max.p}) AS paid,(SELECT COUNT(*) FROM customers WHERE id<=${max.c}) AS customers,(SELECT COUNT(*) FROM products) AS products,(SELECT COALESCE(SUM(stock),0) FROM products)+(SELECT COALESCE(SUM(stock),0) FROM product_variants) AS stock,(SELECT COUNT(*) FROM admins) AS admins,(SELECT COUNT(*) FROM orders WHERE id>${max.o}) AS newOrders`)[0];
  const before = look(); log(`before: ${JSON.stringify(before)}`); if (LOOK) pending.length = 0;
  for (const f of pending) {
    copyFileSync(path.join(api, 'migrations', f), path.join(dir, f)); const t = performance.now(); try { wrangler('d1', 'migrations', 'apply', at.dbName, '--remote'); } catch (e) { failed = `${f} was refused by D1: ${String(e.stdout || '').concat(e.stderr || '').replace(/\s+/g, ' ').slice(-600)}`; break; } const ms = Math.round(performance.now() - t);
    const now = look(), bad = Object.keys(before).filter(k => !['newOrders', ...(now.newOrders ? ['stock'] : [])].includes(k) && now[k] !== before[k]), fk = q('PRAGMA foreign_key_check').length, recorded = q('SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1')[0].name === f, h = await health();
    const journal = f >= '0014' ? q('SELECT (SELECT COALESCE(SUM(stock),0) FROM products)+(SELECT COALESCE(SUM(stock),0) FROM product_variants) AS shelf,(SELECT COALESCE(SUM(available),0) FROM stock_movements) AS journal')[0] : null;
    if (bad.length || fk || !recorded || !h || (journal && journal.shelf !== journal.journal)) { failed = `after ${f}: ${JSON.stringify({ bad, before, now, fk, recorded, live: !!h, journal })}`; break; }
    log(`PASS ${f} in ${ms} ms: counts, sums and links as before${journal ? `, shelf = journal (${journal.shelf})` : ''}, live code healthy${now.newOrders ? `, ${now.newOrders} new orders meanwhile` : ''}`);
  }
  if (!failed) log(LOOK ? 'looked only, nothing was written' : `done: ${pending.length} applied`);
} finally { rmSync(tmp, { recursive: true, force: true }); }
if (failed) die(`${failed}\n  Nothing is undone by itself: the live code works on every step. Do not deploy; look first.`);
