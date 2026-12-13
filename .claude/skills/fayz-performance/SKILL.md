---
name: fayz-performance
description: Performance and Cloudflare Free-plan optimization for Fayz Market (caching, D1 load, CPU, bundle size) — Phase 14 work.
---
# Fayz performance

- Existing: `apps/api/src/microcache.ts` (15 s catalogue cache), ETag/304 on `/storefront`, docs/PERFORMANCE_REPORT.md.
- Measure before claiming a gain (wrangler tail, dashboard metrics, load test on staging only:
  `scripts/load/loadtest.mjs` refuses production).
- Watch the 10 ms CPU and 50 D1 queries per invocation limits; batch D1 statements.
- Load tests share the account's daily quota — run them deliberately (CF-001).
