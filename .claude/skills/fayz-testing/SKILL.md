---
name: fayz-testing
description: Which Fayz Market tests to run for a change and how to report them honestly.
---
# Fayz testing

- Commands: docs/CODE_ROADMAP.md "Tests"; baseline: docs/v2/TEST_BASELINE.md (561 checks PASS on 2026-12-13).
- Minimum for an API change: `npm run typecheck`, `npx vitest run`, the matching `scripts/v1/*-verify.mjs` (isolated
  local Worker), `scripts/integration.mjs`. UI change: `scripts/ui-qa/*`. Production: `verify-production.mjs` (read-only).
- Phase 02 suites: `scripts/v1/order-abuse-verify.mjs` (production rate-limit rules locally, ~75 s),
  `scripts/v1/phase02-verify.mjs` (feature flags, search, moved-route contracts). Local QA workers run with relaxed
  order limits unless `QA_ENVIRONMENT=production`.
- Data-changing tests only on local or staging. Never fake orders or pushes in production.
- Report PASS/FAIL/NOT RUN/BLOCKED with the command; emulator results are EMULATOR; never edit a test to make it pass.
