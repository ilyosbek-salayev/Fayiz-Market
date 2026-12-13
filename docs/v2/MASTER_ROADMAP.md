# V2.0 master roadmap — "Independent Commerce System"

One phase at a time; a phase starts only after the owner accepts the previous report. Every phase follows
[CONTINUOUS_DEPLOYMENT.md](CONTINUOUS_DEPLOYMENT.md) and keeps version 1.2.4 unless the owner approves a bump.

| # | Phase | Goal (short) | Main areas | Depends on |
|---|---|---|---|---|
| 01 | Project Audit & Recovery | Evidence-based baseline, backup, staging, backlog | docs/v2, skills | — |
| 02 | Independent Core Architecture | Module boundaries, feature flags, staging parity, shared domain layer, CI hardening | apps/api, packages/shared, CI | 01 |
| 03 | Customer Experience 2.0 | UX backlog `UX-C*`, Russian locale, search/filters, order tracking | apps/customer, packages/ui | 02 |
| 04 | Admin Experience 2.0 | UX backlog `UX-A*`, bulk actions, desktop layout | apps/admin, apps/desktop | 02 |
| 05 | Fayz Map Engine | MapLibre + self-hosted/OSM tiles, offline region packs, geocoding strategy | packages/ui/maps.tsx | 02 |
| 06 | Independent Navigation Engine | Own routing (OSM graph) replacing ORS/Google where verified | apps/api/routing.ts | 05 |
| 07 | Courier & Live Delivery Engine | Live GPS within Free-plan budgets (DO + throttling) | delivery.ts, realtime.ts, courier.tsx | 05, 06 |
| 08 | Discount, Promotion & Loyalty | Promo codes, rules, points (server-side pricing only) | payments.ts, orders | 02 |
| 09 | CRM & Customer Management | Customer profiles, segments, notes, consent | customers.ts, admin | 02 |
| 10 | Advanced Inventory | Stock movements, suppliers, low-stock alerts | catalog.ts, inventory_adjustments | 02 |
| 11 | Finance & Analytics | Ledger reports, cash reconciliation, exports | payments.ts, analytics.ts | 08, 10 |
| 12 | Search, Recommendations & Communication | FTS5 search, related items, notification center | catalog.ts, push.ts | 02 |
| 13 | Authentication, Payments & Security | SMS OTP live, Payme/Click live, owner recovery, 2FA | customers.ts, payments.ts | 02 |
| 14 | Cloudflare Free Optimization | Quota telemetry, caching, write budgets | microcache.ts, all | all |
| 15 | Final QA, Production & Handover | Full regression, real devices, handover | all | all |

Rules for every phase: no new paid service without the owner, no destructive migration, backward-compatible API
for shipped APKs, native changes only via new signed builds ([UPDATE_ARCHITECTURE.md](UPDATE_ARCHITECTURE.md)).
