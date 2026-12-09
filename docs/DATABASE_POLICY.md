# Database policy — production D1 `fayz-market`

Rules: [PRODUCTION_RULES.md §4](PRODUCTION_RULES.md). This file is the procedure.

## Protected data

Products, categories, variants, images (R2 keys), stock, customers, admins, password hashes, sessions, orders,
order items, payment ledger and statuses, deliveries, reviews, notifications, push tokens, audit log, settings.

## Forbidden in production

Reset; `DROP TABLE`; `TRUNCATE`; `DELETE`/`UPDATE` without a reviewed `WHERE`; replacing the production DB with a
local one; demo seed; re-seeding or rewriting logins/passwords; editing a migration that has been applied
(guarded by `apps/api/migrations.lock.json` + `apps/api/migrations.test.ts`). Anything that removes or rewrites data
needs the owner's separate approval for that exact statement.

## Writing a migration

1. New file `apps/api/migrations/00NN_name.sql`: `CREATE TABLE/INDEX IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN`
   (nullable or with a default). Old APKs and the previous Worker version must keep working on the new schema.
2. Add its SHA-256 to `apps/api/migrations.lock.json` and set `REQUIRED_MIGRATION` in `apps/api/src/health.ts`.
3. Test on a local/synthetic D1 (the API suites create fresh local D1s).
4. Table rebuilds (SQLite `DROP` + `RENAME`, as in 0005) are destructive: owner approval + manual apply below.

## Applying

- **Automatic (normal):** the deploy gate `scripts/deploy/predeploy.mjs` lists pending migrations, refuses any that
  contain `DROP TABLE|DROP COLUMN|DELETE FROM|TRUNCATE|UPDATE … SET|REPLACE INTO`, records the D1 Time Travel
  bookmark, applies them, re-checks, and only then lets Wrangler upload the Worker.
- **Manual (destructive or emergency), from `apps/api`:**
  1. `npx wrangler d1 time-travel info fayz-market --env production` (note the bookmark)
  2. `npx wrangler d1 export fayz-market --remote --env production --output ~/FayzMarket-Private/backups/fayz-market-before-<NNNN>-<UTC>.sql` and record its SHA-256 (outside the repository and iCloud Documents)
  3. count key tables (admins, products, categories, orders, order_items, settings, notifications, sessions, `SUM(stock)`)
  4. `npx wrangler d1 migrations apply fayz-market --remote --env production`
  5. repeat the counts (allow for legitimate new orders) and `GET /health` → `schema.ok: true`

## Recovery

Code problems are fixed by rolling back the Worker (`scripts/deploy/rollback.mjs`), never by restoring the
database. A Time Travel restore or backup import overwrites orders placed since the restore point, so it needs the
owner's explicit approval and a fresh export taken immediately before.

## History

| Migration | Applied to production | Restore point |
|---|---|---|
| 0001–0006 | 2026-11-22 and earlier | ~/FayzMarket-Private/backups/*pre-0005*, *pre-0006* |
| 0007 | 2026-11-25 | ~/FayzMarket-Private/backups/fayz-market-before-1.2.0-20261125-055823.sql |
| 0008 | 2026-11-25 | ~/FayzMarket-Private/backups/fayz-market-before-1.2.1-20261125-075843.sql |
| 0009 | 2026-11-26 | ~/FayzMarket-Private/backups/fayz-market-before-1.2.2-20261126-210745.sql |
| 0011 | 2026-12-09 16:57Z (manual apply, additive analytics tables; counts unchanged) | ~/FayzMarket-Private/backups/fayz-market-before-0011-20261209-165643.sql (sha256 9e68740b…bd0a7e83); bookmark 000000f0-00000000-0000513c-f95893dc45495fc9c20ce697f5a2924e |
| 0010 | **2026-12-07 11:45Z** (late — see PROJECT_STATE incident) | ~/FayzMarket-Private/backups/fayz-market-before-0010-20261207-114435.sql (sha256 09e4c950…e2be63); bookmark 00000098-00000000-0000513a-5e4a79751d7f0e34d012f3c3debf0fee |
