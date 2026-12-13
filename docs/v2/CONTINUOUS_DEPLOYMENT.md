# Continuous deployment — audit and V2.0 workflow

The pipeline itself is documented in [DEPLOYMENT.md](../DEPLOYMENT.md) (wins where this file differs). Phase 01 did
**not** trigger a deployment; the findings come from configs, CI history and production `/health`.

## What exists (verified 2026-12-13)

| Item | Finding |
|---|---|
| Production branch | `main` → Cloudflare Workers Builds (Git integration) runs `npx wrangler deploy` at the repo root, using `/wrangler.toml` |
| Gate | `build.command = node scripts/deploy/predeploy.mjs`: typecheck + vitest, destructive-SQL refusal, D1 bookmark + additive migration apply (only if the build token has D1:Edit), PWA build, build stamp |
| Evidence the last push deployed | `/health.commit` = `425a186` = `origin/main`; deployment `7ea30661…` 2026-12-10 10:02Z |
| GitHub Actions | `ci.yml` "Verify V1" on every push/PR: typecheck, admin build, APK build, local D1 migrations, integration, vitest; on `main` push `production-verify` waits for the commit in `/health` then runs `verify-production.mjs`. Last 6 runs success |
| Rollback | `scripts/deploy/rollback.mjs` (manual); automatic rollback BLOCKED until repo secret `CLOUDFLARE_API_TOKEN` exists |
| Windows build | `windows-admin.yml` manual (`workflow_dispatch`), artifact only |
| Secrets referenced | Cloudflare: `BOOTSTRAP_SECRET`, `INTEGRATIONS_MASTER_KEY`, `FCM_SERVICE_ACCOUNT`, `WEB_PUSH_VAPID_JWK` (+ optional provider keys in `secrets.ts`); GitHub: optional `CLOUDFLARE_API_TOKEN`, variable `FAYZ_API_URL` |
| Build-time switches | `FAYZ_AUTO_MIGRATE`, `FAYZ_ALLOW_DESTRUCTIVE`, `FAYZ_PREDEPLOY_SKIP_TESTS` (Workers Builds variables) |
| Config drift guard | `apps/api/deploy-config.test.ts` keeps the three wrangler configs aligned |

### Observations

- Single-branch policy (2026-12-13, [PRODUCTION_RULES.md §11](../PRODUCTION_RULES.md)): `main` is the only permanent
  branch. Former branches `feat/v1-complete`, `feat/v1-native-apks`, `feat/v1-premium-ui` were fully contained in
  `main`; they are preserved as `archive/*` tags and a private bundle (`~/FayzMarket-Private/git/`). No workflow
  references them (`ci.yml` runs on every push; Workers Builds watches `main`).
- Every push to `main`, including docs-only pushes, redeploys identical code (harmless, uses one build).
- Staging is deployed by hand (`commit: local`) — there is no automatic staging deploy (backlog CICD-002).

## V2.0 workflow for every change

```
implement → unit + suite tests (local, isolated D1) → staging deploy + checks (wrangler.staging.toml)
→ local commit → owner approval in chat → push main → Workers Builds gate + deploy → GitHub production-verify
→ verify-production.mjs evidence → docs (QA_CHECKPOINT, CHANGELOG, PROJECT_STATE)
```

- Agents need the owner's explicit approval in the current conversation for `git push` and deploys
  ([PRODUCTION_RULES.md §2](../PRODUCTION_RULES.md)).
- Native (APK/iOS/desktop) changes never reach installed apps through this pipeline — see
  [UPDATE_ARCHITECTURE.md](UPDATE_ARCHITECTURE.md).
- A schema change follows [DATABASE_POLICY.md](../DATABASE_POLICY.md); with the current build token (no D1:Edit)
  a push containing a new migration stops safely at the gate until the migration is applied by hand.
- First real end-to-end validation of the pipeline in V2.0 happens with the first validated Phase 02 release
  (no deploy was made only to test the pipeline).

## Staging validation

`node scripts/deploy/staging.mjs` (Phase 02): checks that the staging config shares no Worker/D1/R2/rate-limit
namespace with production and has no production build hook, checks the Wrangler account, refuses a dirty tree
(`--allow-dirty`), runs typecheck + unit tests, applies only additive staging migrations, stamps the commit into
`/health` (restored afterwards), deploys, then smoke-checks `/health` commit, schema, `/storefront`, `/products` and
admin 401. `--dry-run` uploads nothing. Order flows: `scripts/v1/staging-order.mjs`.
Staging shares the account's daily Free quota (see CLOUDFLARE_RESOURCE_AUDIT CF-001). Never copy production
customer data to staging.
