# Phase 09 preparation — CRM & customer management

Done locally on 2026-12-16: [PHASE_09_REPORT.md](PHASE_09_REPORT.md). The text below is the starting point of that phase.

| Ready to reuse | Where |
|---|---|
| Customer lookup for staff (name, phone, points) | `GET /admin/commerce/customers`, `GET /admin/loyalty/customers/:id` |
| Spending and tier | `goodsSpent`, `tierFor` (`apps/api/src/commerce.ts`, `packages/shared/src/pricing.ts`) |
| Personal promotions | `promotions.audience='customers'` |
| Orders, reviews, notifications | existing tables; nothing is duplicated |

Owner decisions before any code: consent text and channels (who may be messaged, how to opt out), who on the staff sees
phone numbers and notes, retention of notes, whether guests (phone only) appear as customers. Flag `crm` exists, off.
