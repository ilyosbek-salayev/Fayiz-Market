---
name: fayz-database
description: D1 schema, migrations, backups and restores for Fayz Market — use for any SQL or schema change.
---
# Fayz database

- Policy: `docs/DATABASE_POLICY.md`; inventory: `docs/v2/DATABASE_INVENTORY.md`.
- Additive migrations only (`CREATE … IF NOT EXISTS`, `ADD COLUMN` nullable/default); add SHA-256 to
  `apps/api/migrations.lock.json`, set `REQUIRED_MIGRATION` in `apps/api/src/health.ts`; never edit an applied file.
- Forbidden in production: DROP, TRUNCATE, unreviewed DELETE/UPDATE, reset, seed, credential rewrite.
- Routine: `bash scripts/ops/backup.sh` (snapshot, checksums, rehearsal, retention 8 → Trash).
- Backup + rehearsal: `scripts/migrate/export-source.sh` → `node scripts/migrate/rehearse-import.mjs <dir>`
  (output in `~/FayzMarket-Private/`, never in Git). Production reads only with owner context; no personal data in reports.
- Tests create fresh local D1s; never point tests at production.
