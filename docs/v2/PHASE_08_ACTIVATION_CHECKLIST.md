# Phase 08 activation checklist (owner decision — production unchanged until every line is done)

The 12 commercial decisions are typed in Admin → Aksiyalar → Siyosat. No production default exists: without an
owner-approved policy the engine does nothing.

| # | Decision | Local test value | Owner |
|---|---|---|---|
| 1 | points earned, % of money paid for goods | 1 % | **open** |
| 2 | value of one point | 1 soʻm | **open** |
| 3 | how long points live | 30 days / none | **open** |
| 4 | order state that gives points | delivered and paid | **open** |
| 5 | largest share paid with points | 50 % | **open** |
| 6 | lowest allowed price, % of the product price | 0 % (no floor) | **open** |
| 7 | do promotions combine | yes, if both are marked | **open** |
| 8 | code with promotion · points with promotion | yes · yes | **open** |
| 9 | «first purchase» | no non-cancelled order on the account | **open** |
| 10 | free-delivery sum; before or after discounts | before | **open** |
| 11 | partial return: discount shared in proportion; is the delivery fee returned | proportional · no | **open** |
| 12 | tiers: names, sums, rates | Standard 1 %, Silver from 1 000 000 at 2 % | **open** |

| # | Prerequisite | Status |
|---|---|---|
| A | Owner accepts the report and authorises the push | pending |
| B | Migration 0012 in production: additive; the deploy gate records a restore point and applies it, or stops the build while its token lacks D1:Edit | not applied |
| C | Staging: deploy, `FEATURE_PREVIEW` + the two flags, repeat TEST A–G on real D1 | done 2026-12-16 — 33/33 on `1e8e806` (API; no interface or Payme/Click there) |
| D | Customer apps with the breakdown (PWA by push; Android APK versionCode + 1) | not built |
| E | Who may create promotions: now owner and manager | confirm |
| F | Public rules of the points programme (text for customers), lawyer/accountant view | open |
| G | `ready: true` for `promotions` / `loyalty`, approved policy, then the flags one at a time | not done |

Rollback: switch the flags off (checkout returns to the ordinary price at once, data stays); or roll the Worker back — the
previous version runs on schema 0012 (`scripts/v1/phase08-rollback.mjs`). Ledger rows are never deleted.
