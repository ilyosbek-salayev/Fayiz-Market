# Deployment — one pipeline

Rules: [PRODUCTION_RULES.md](PRODUCTION_RULES.md). Older notes in docs/deployment/ and docs/v1/DEPLOYMENT_GUIDE.md
remain as history; this file wins where they differ.

## The pipeline

```
push to main ──► Cloudflare Workers Builds (Git integration, root dir "/", deploy command `npx wrangler deploy`)
                   └─ wrangler runs the custom build from /wrangler.toml: node scripts/deploy/predeploy.mjs
                        1. npm run typecheck + vitest (config drift, migration lock, unit tests)
                        2. production D1: pending migrations? destructive → STOP; else Time Travel bookmark → apply → re-check
                        3. stamp apps/api/src/build-info.ts with WORKERS_CI_COMMIT_SHA
                   └─ any failure → no upload; production keeps the previous Worker version
                   └─ success → new Worker version (bindings DB, IMAGES, HUB, CF_VERSION_METADATA)
             ──► GitHub Actions "Verify V1" (.github/workflows/ci.yml)
                   job verify:            typecheck, admin build, APK build, local D1 migrations, integration, unit tests
                   job production-verify: waits for GET /health commit == pushed SHA, then
                                          scripts/deploy/verify-production.mjs (read-only). Exit 2 = gate stopped the
                                          deploy (no rollback); exit 1 = live but unhealthy → optional auto-rollback
```

- Workers Builds builds one commit per branch at a time and keeps only the newest queued build, so two production
  migrations never run concurrently from the pipeline. Never click **Retry** on an old build: it redeploys old code
  (incident 2026-11-25).
- Every push to `main` is a production deploy. Docs-only pushes redeploy identical code (harmless).

## Commands

| Purpose | Command (repository root) |
|---|---|
| What is live | `curl -s https://fayz-market-api.marketfayz821.workers.dev/health` |
| Verify production (read-only) | `node scripts/deploy/verify-production.mjs` (`EXPECT_COMMIT=<sha>` to wait for a build) |
| Check the gate itself | `node scripts/deploy/gate-check.mjs` (offline, test config). The gate refuses every local command that picks the production config, dry runs included (`scripts/deploy/gate.mjs`, OPS-003) |
| Manual deploy (fallback, owner's approval) | `cd apps/api && FAYZ_PRODUCTION_DEPLOY=fayz-market-api npx wrangler deploy --env production` (same gate; a pending migration stops it, nothing is migrated on the way) |
| List / roll back code | `node scripts/deploy/rollback.mjs` · `--previous --yes` · `<version-id> --yes` |
| Deployments | `cd apps/api && npx wrangler deployments list --env production` |

## Admin PWA

`predeploy.mjs` runs `scripts/build-pwa.mjs` on every production deploy → `build/pwa` (Workers Static Assets,
`/admin-app/`, headers in `build/pwa/_headers`). Wrangler reads the assets after the custom build, so a fresh
Workers Builds checkout works. Installed iPhones pick up the new interface on the next open (network-first HTML).
Web Push key: secret `WEB_PUSH_VAPID_JWK` (P-256 JWK). Replacing it makes every phone re-subscribe automatically
on its next open (the app compares the server key) — no reinstall.

## First V2.0 deploy: migrations 0012–0017 by hand

Production is on 0011 (last seen 2026-12-17). The gate refuses 0013–0016 before the first write: their triggers contain `UPDATE … SET` and
`DELETE FROM`. At apply time they only create tables, indexes, triggers and columns and insert opening rows (0014, 0015); no existing row is
changed. The rule stays strict on purpose, so the order is: owner's approval → backup → `wrangler d1 migrations apply` by hand
([DATABASE_POLICY.md](DATABASE_POLICY.md)) → `/health` shows 0017 → push `main`. The Worker that is live now runs on the new schema
(`phase08…14-rollback.mjs`).

## Rollback

Code only (`wrangler rollback`); the database stays as it is because migrations are additive. `rollback.mjs`
refuses targets older than `4f030d8e` (first version with the OrderHub Durable Object) unless
`--allow-pre-durable-object` is given after reading the Cloudflare DO migration notes in
docs/v1/RELEASE_CANDIDATE-1.2.4.md. Automatic rollback in GitHub Actions runs only if the owner adds the optional
repository secret `FAYZ_OWNER_CLOUDFLARE_API_TOKEN` (Workers Scripts:Edit, Account:Read); without it the job fails loudly and a
human runs `rollback.mjs`. It rolls back only when *this* commit is live and unhealthy (`--only-if-live-commit`), so a
stale job never touches a newer deploy, and a rollback never pushes code, so no deploy/rollback loop is possible.

## Emergency switches (Workers Builds → Settings → Variables, build-time only)

`FAYZ_AUTO_MIGRATE=0` (require manual migration) · `FAYZ_ALLOW_DESTRUCTIVE=<file.sql>` (owner-approved only) ·
`FAYZ_PREDEPLOY_SKIP_TESTS=1` (never for a release). Remove them afterwards.

## Requirements for the gate in Workers Builds

The default Workers Builds token has Workers Scripts/KV/R2 permissions but **no D1** permission. The gate handles
both cases:

- token without D1 → it reads `schema.applied` from production `GET /health`; if nothing is pending the deploy
  continues; if a migration is pending it **stops** (`[predeploy] FAILED: pending migrations but this token cannot
  write D1`). Then either apply the migration by hand ([DATABASE_POLICY.md](DATABASE_POLICY.md)) and retry the
  **latest** build, or give the build token **D1: Edit** (My Profile → API Tokens → the "Workers Builds" token) so
  future migrations apply automatically.
- token with D1: Edit → pending additive migrations are applied automatically before the upload.

**Owner dashboard steps to enable automatic migrations (one time):** Cloudflare dashboard → Workers & Pages →
`fayz-market-api` → Settings → Builds → note the API token name → My Profile → API Tokens → edit that token →
Permissions → add *Account · D1 · Edit* (keep the existing Workers permissions) → Save. No other permission is needed.
Until then, a push that contains a new migration stops at the gate (safe) and the migration is applied by hand.

## Android / desktop

Native builds are not part of this pipeline: `npm run build:apks` (see docs/v1/BUILD_INSTRUCTIONS.md); raise
`versionCode`, keep `versionName 1.2.4`, same signing certificate.
