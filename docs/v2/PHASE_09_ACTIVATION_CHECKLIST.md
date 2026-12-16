# Phase 09 activation checklist (owner decision — nothing is live)

| # | Decision | Local test value | Owner |
|---|---|---|---|
| 1 | «new», «repeat», «frequent», «dormant» limits | 30 days · 2 · 2 in 30 days · 60–90 days | **open** |
| 2 | VIP and regular customer: names and sums | VIP from 300 000 (synthetic) | **open** |
| 3 | What counts as a purchase: delivered and paid, net of returns, without delivery | built so (same as Phase 08 level) | confirm |
| 4 | Which manager gets which right | none by default | **open** |
| 5 | Staff notes: allowed at all, what may be written, how long kept | 500 characters, card/passport/PINFL refused, no expiry | **open** |
| 6 | Marketing channels | push, SMS, email | **open** |
| 7 | Consent text uz/ru | synthetic | **open** (lawyer) |
| 8 | Retention of CRM data and consent journal | no automatic deletion | **open** (lawyer) |
| 9 | Account deletion: what stays with the order records | orders, payments, ledger, dates | **open** (lawyer) |
| 10 | Who may create personal offers | `offers` right | **open** |

| # | Prerequisite | Status |
|---|---|---|
| A | Phase 08 pushed and migration 0012 applied (0013 follows it) | pending |
| B | Migration 0013 in production with a restore point ([DATABASE_POLICY](../DATABASE_POLICY.md)) | not applied |
| C | Staging run on real D1: add `crm` to `FEATURE_PREVIEW`, repeat `phase09-verify` scenarios | NOT TESTED |
| D | `/privacy` and `/account-deletion` texts extended | not done (needs 5, 7, 8, 9) |
| E | Phones, APKs | Phase 15 |
| F | `ready: true` for `crm`, approved values, then the flag | not done |

Rollback: flag off, or the previous Worker. Never delete customer rows as a rollback.
