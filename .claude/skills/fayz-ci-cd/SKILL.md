---
name: fayz-ci-cd
description: Fayz Market deploy pipeline (push main → Workers Builds gate → verify), staging deploys and rollback.
---
# Fayz CI/CD

- Pipeline: docs/DEPLOYMENT.md; V2.0 flow: docs/v2/CONTINUOUS_DEPLOYMENT.md.
- Every push to `main` deploys production. Push only with the owner's approval in the current conversation.
- Gate: `scripts/deploy/predeploy.mjs` (typecheck, tests, migration safety, PWA build). Dry run:
  `npx wrangler deploy --dry-run --outdir <tmp>`.
- Verify: `node scripts/deploy/verify-production.mjs` (`EXPECT_COMMIT=<sha>`). Roll back code only:
  `node scripts/deploy/rollback.mjs`. Never click Retry on an old Workers Build.
- Staging first: `cd apps/api && npx wrangler deploy -c wrangler.staging.toml`.
