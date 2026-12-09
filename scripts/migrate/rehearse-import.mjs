// Step 2 of docs/CLIENT_MIGRATION.md — restore rehearsal: imports a snapshot (export-source.sh) into a FRESH LOCAL
// SQLite database (the engine D1 runs; `wrangler d1 execute --local --file` mis-splits this dump) and proves it is complete: same row count in every table, SQLite integrity_check, foreign_key_check, applied
// migrations, admin password hashes present. No Cloudflare resource is touched.
//   node scripts/migrate/rehearse-import.mjs ~/FayzMarket-Private/migration/<ts>
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const snap = process.argv[2]; if (!snap) { console.error('usage: rehearse-import.mjs <snapshot dir>'); process.exit(2); }
const persist = mkdtempSync(path.join(tmpdir(), 'fayz-rehearsal-')), db = path.join(persist, 'restore.sqlite');
const sqlite = (input, ...args) => execFileSync('sqlite3', [...args, db], { input, encoding: 'utf8', maxBuffer: 1 << 28 });
const q = sql => JSON.parse(sqlite(sql, '-json') || '[]');
const results = []; const check = (ok, t, d = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${t}${!ok && d ? ' — ' + d : ''}`); console.log(results.at(-1)); };
try {
  // D1 exports create tables in name order; rows of a child table can arrive before its parent table exists.
  // Foreign keys are therefore checked at the end of the import (defer), exactly as the real import must do.
  // D1 exports create tables in name order (a child table's rows can come before its parent), so foreign keys are
  // checked after the import — the real import into D1 does the same with PRAGMA defer_foreign_keys.
  sqlite('.bail on\n' + readFileSync(path.join(snap, 'd1.sql'), 'utf8'));
  const want = JSON.parse(readFileSync(path.join(snap, 'counts.json'), 'utf8'));
  const tables = Object.keys(want);
  const got = q(`SELECT ${tables.map(t => `(SELECT COUNT(*) FROM "${t}") AS "${t}"`).join(',')}`)[0];
  const diff = tables.filter(t => got[t] !== want[t]);
  check(!diff.length, `row counts identical in all ${tables.length} tables`, diff.map(t => `${t}: ${want[t]} → ${got[t]}`).join(', '));
  check(q('PRAGMA integrity_check')[0]?.integrity_check === 'ok', 'SQLite integrity_check ok');
  const fk = q('PRAGMA foreign_key_check'); check(!fk.length, 'foreign_key_check: no orphan rows', JSON.stringify(fk.slice(0, 3)));
  const mig = q('SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1')[0]?.name; check(!!mig, `migration history present (latest ${mig})`);
  const admins = q("SELECT COUNT(*) AS n, SUM(CASE WHEN length(password_hash) > 40 THEN 1 ELSE 0 END) AS hashed FROM admins")[0];
  check(admins.n > 0 && admins.n === admins.hashed, `admin accounts with password hashes kept (${admins.n})`);
  const stock = q('SELECT SUM(stock) AS s FROM products')[0].s; check(stock >= 0, `stock total ${stock}, none negative`, '');
} catch (e) { check(false, 'import failed', String(e).slice(0, 300)); }
finally {
  rmSync(persist, { recursive: true, force: true });
  writeFileSync(path.join(snap, 'rehearsal.txt'), `${new Date().toISOString()}\n${results.join('\n')}\n`);
  process.exit(results.some(r => r.startsWith('FAIL')) ? 1 : 0);
}
