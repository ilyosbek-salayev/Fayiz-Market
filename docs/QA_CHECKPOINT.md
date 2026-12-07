# QA checkpoint

Short, newest first. Each entry: what was verified, how, result, what was NOT verified. Detailed logs stay in the
git-ignored `.local-qa/`.

## 2026-12-07 — production recovery (commit `aa33858`)

| Check | Result | How |
|---|---|---|
| Root cause | FOUND | prod Worker `4f030d8e` (1.2.4) vs D1 without 0010 (`wrangler d1 migrations list --remote`) |
| Backup before migration | PASS | `dist/backups/fayz-market-before-0010-20261207-114435.sql` (50 KB, sha256 09e4c950…e2be63) + Time Travel bookmark `00000098-00000000-0000513a-5e4a79751d7f0e34d012f3c3debf0fee` |
| Migration 0010 on production | PASS | applied 11:45Z; counts before = after (admins 3, products 3, categories 4, orders 6, order_items 9, notifications 9, sessions 6, settings 29, stock 22) |
| Failing admin queries now run | PASS | sync counters, order list with `seen`, live push join executed read-only on prod D1 |
| Admin accounts | PRESERVED | 3 rows, hashes untouched, nothing reset |
| Typecheck + unit tests | PASS 83/83 | `npm run typecheck`, `npx vitest run` |
| API 1.2.4 suite (local isolated Worker) | PASS 31/31 | `scripts/v1/v124-verify.mjs` |
| Storefront/provider suite (local) | PASS 154/154 | `scripts/v1/storefront-verify.mjs` |
| Deploy gate | PASS | dry-run; refused-token test fails closed; real Workers Builds run passed |
| Manual gated deploy | PASS | Worker version `f2c21419` (11:56:04Z) |
| Workers Builds auto-deploy from push | PASS | `aa33858` → version `7155697e-ebc5-48ba-909f-aa5f7d2aa83e` (11:57:30Z), `/health` commit = aa33858… |
| GitHub Actions | PASS | run 47815041668: `verify` success, `production-verify` success |
| Owner sign-in + orders on the real phone | PASS (owner-reported) | new owner session 12:13Z, first `order_views` row in production D1 |
| Production read-only verify | PASS | health/schema/status/storefront ETag 304 (5/5) + contract smoke 16/16 |

NOT verified: Android/desktop UI and emulator suites (no native change in this task; last runs 2026-11-30 / 2026-12-04);
production FCM (not configured); automatic rollback (needs optional GitHub secret).
