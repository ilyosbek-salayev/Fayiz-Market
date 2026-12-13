---
name: fayz-ci-cd
description: Fayz Market deploy pipeline (push main → Workers Builds gate → verify), staging deploys and rollback.
---
# Fayz CI/CD

- Pipeline: docs/DEPLOYMENT.md; V2.0 flow: docs/v2/CONTINUOUS_DEPLOYMENT.md.
- Only `main` exists permanently (PRODUCTION_RULES §11): work locally, prove on isolated local Workers and staging,
  then push one tested checkpoint. No per-phase branches; old work lives in `archive/*` tags.
- Every push to `main` deploys production. Push only with the owner's approval in the current conversation.
- Gate: `scripts/deploy/predeploy.mjs` (typecheck, tests, migration safety, PWA build). Dry run:
  `npx wrangler deploy --dry-run --outdir <tmp>`.
- Verify: `node scripts/deploy/verify-production.mjs` (`EXPECT_COMMIT=<sha>`). Roll back code only:
  `node scripts/deploy/rollback.mjs`. Never click Retry on an old Workers Build.
- Staging first: `node scripts/deploy/staging.mjs` (isolation checks, tests, smoke; `--dry-run`).
