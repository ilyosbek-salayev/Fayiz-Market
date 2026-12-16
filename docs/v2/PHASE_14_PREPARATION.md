# Phase 14 preparation — Cloudflare Free optimization

Done locally: [PHASE_14_REPORT.md](PHASE_14_REPORT.md).

| Ready to reuse | Where |
|---|---|
| Usage against the daily limits | `scripts/ops/cf-usage.mjs`, `cpu-probe.mjs` |
| 15 s cache of public lists | `microcache.ts` |
| Limiter without D1 writes (one isolate) | `lib.ts`, `abuse.ts` |

Items: SEC-003, CF-005, CF-007, CF-008, OPS-003, COM-004, CRM-002, SRCH-002, QA-002, UX-017. Suggested first: one staging run with
migrations 0012–0016 and the real catalogue size, because Phases 09–13 have only local numbers.
