# Project baseline — start of V2.0 (verified 2026-12-13 ~09:10 UTC)

No secrets below; fingerprints are the first 16 hex chars of SHA-256.

## Git

| Item | Value |
|---|---|
| Local branch | `main` (tracks `origin/main`, 0 ahead / 0 behind) |
| Commit | `425a1862d201c5820ade63bbd945df9f434a4169` |
| Remote | `github.com/ilyosbek-salayev/Fayiz-Market` (**public**) |
| GitHub default branch (`origin/HEAD`) | `feat/v1-complete` (not the production branch — see [CONTINUOUS_DEPLOYMENT.md](CONTINUOUS_DEPLOYMENT.md)) |
| Production branch | `main` (Workers Builds deploys every push) |
| Other branches | `feat/v1-complete`, `feat/v1-native-apks`, `feat/v1-premium-ui` (history) |
| Working tree before Phase 01 | only `.DS_Store` modified (left untouched, not committed) |
| Last CI runs (GitHub Actions "Verify V1", public API) | 6/6 `success`, newest on `425a186` (2026-12-10) |

## Production (read-only checks)

| Item | Value |
|---|---|
| `GET /health` | `ok`, version 1.2.4, commit `425a186…`, deployment `7ea30661-a4ff-4993-b92b-fb715789cdae` (2026-12-10 10:02Z), schema `0011_analytics.sql` required = applied, configRevision `036a2cf190e2768d` |
| `verify-production.mjs` | 16/16 PASS, HEALTHY (owner-login checks skipped: no QA credentials provided) |
| Wrangler account | `8c9b943e…82ca` (the only authorized account), wrangler 4.166.0 |
| D1 `fayz-market` | 397 kB, 37 tables, 11 migrations applied, none pending; last 24 h: 82 read queries / 547 rows read / 0 writes |
| Staging Worker | `fayz-market-api-staging` healthy, schema 0011, commit `local` (manual deploy) |

## Configuration fingerprints

| File | SHA-256 (16) |
|---|---|
| `wrangler.toml` (Workers Builds entry) | `9f3cbc3ae6413e3c` |
| `apps/api/wrangler.toml` | `22460acd77e3242b` |
| `apps/api/wrangler.staging.toml` | `22e63c1a7f9988eb` |
| `apps/api/migrations.lock.json` | `be49673040102eea` |

## Version identifiers

`versionName`/`package.json`/`BUILD.version` = 1.2.4; Android `versionCode` 14 (customer targetSdk 36, admin 28);
iOS build 62 (unsigned archives only); desktop DMG arm64 / EXE x64 rebuilt 2026-12-09.
