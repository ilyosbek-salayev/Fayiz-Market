# Backup and recovery

Procedures: [DATABASE_POLICY.md](../DATABASE_POLICY.md) (migrations, manual restore points),
[CLIENT_MIGRATION.md](../CLIENT_MIGRATION.md) (snapshot + rehearsal), [DEPLOYMENT.md](../DEPLOYMENT.md#rollback)
(code rollback).

## Phase 01 backup — 2026-12-13 09:08 UTC

| Item | Result |
|---|---|
| Command | `scripts/migrate/export-source.sh` (read-only: D1 export, table counts, R2 images via `/images/`) |
| Location | `~/FayzMarket-Private/migration/20261213-090824/` (outside the repository and iCloud Documents, dir mode 700) |
| D1 dump | `d1.sql` 64 kB, SHA-256 `8486cd96c827f8a2…49e6228e5` |
| D1 Time Travel bookmark | `00000154-00000000-00005140-d4e42c8772bc3b9b4c85dcfd3f4c4d67` |
| R2 | 3 referenced images + `r2-SHA256SUMS.txt` |
| Status | **PASS** |

## Restore rehearsal (isolated local SQLite, no Cloudflare resource touched)

`node scripts/migrate/rehearse-import.mjs ~/FayzMarket-Private/migration/20261213-090824` →
row counts identical in all 37 tables · integrity_check ok · foreign_key_check clean · migration history present
(0011) · 3 admin accounts with hashes · stock 20, none negative. **6/6 PASS.**

## Recovery options (in order of preference)

1. **Code problem** → roll back the Worker: `node scripts/deploy/rollback.mjs --previous --yes` (floor `4f030d8e`).
   Database untouched (migrations are additive).
2. **Bad data change** → D1 Time Travel restore to a bookmark (Free: 7 days). Overwrites orders placed since then:
   owner approval + a fresh export immediately before.
3. **Total loss / account move** → import a snapshot into a new D1 (`CLIENT_MIGRATION.md`), owner-approved only.

## Routine (Phase 02)

`bash scripts/ops/backup.sh` (weekly and before every migration): snapshot via `export-source.sh` → files 600 /
dirs 700 → SHA-256 verification of the D1 dump and every R2 image → local restore rehearsal (`rehearsal.txt`) →
retention (newest 8 kept, older moved to the Trash, never deleted) → `~/FayzMarket-Private/migration/LATEST.txt`.
First run 2026-12-13 10:16Z: PASS (37 tables, 3 images, rehearsal 6/6). It has no restore-to-production step.
Git history: all refs bundled in `~/FayzMarket-Private/git/fayz-all-refs-20261213.bundle` (verified).

## Gaps

- Backups are run by hand (the routine is one command; no unattended schedule yet). Phase 14 candidate: a free scheduled export is not available inside a Worker
  cron (D1 export is an API/CLI operation); use a local `launchd`/manual routine or GitHub Actions with a scoped token
  (owner decision: the token would be a repository secret). Backlog OPS-001.
- No off-machine copy of `~/FayzMarket-Private` is documented (single laptop). Backlog OPS-002.
- Never restore over production without the owner's explicit approval.
