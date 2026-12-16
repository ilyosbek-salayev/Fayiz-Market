# Phase 09 preparation — CRM & customer management

Not started. Starts only after the owner accepts [PHASE_08_REPORT.md](PHASE_08_REPORT.md).

| Ready to reuse | Where |
|---|---|
| Customer lookup for staff (name, phone, points) | `GET /admin/commerce/customers`, `GET /admin/loyalty/customers/:id` |
| Spending and tier | `goodsSpent`, `tierFor` (`apps/api/src/commerce.ts`, `packages/shared/src/pricing.ts`) |
| Personal promotions | `promotions.audience='customers'` |
| Orders, reviews, notifications | existing tables; nothing is duplicated |

Owner decisions before any code: consent text and channels (who may be messaged, how to opt out), who on the staff sees
phone numbers and notes, retention of notes, whether guests (phone only) appear as customers. Flag `crm` exists, off.
