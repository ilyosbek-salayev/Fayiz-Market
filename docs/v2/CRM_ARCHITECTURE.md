# CRM architecture (V2.0 Phase 09)

Server: `apps/api/src/crm.ts`. Segment rules: `packages/shared/src/segments.ts` (pure, unit-tested). Tables: migration
`0013_crm.sql`. Screens: `apps/admin/src/crm-admin.tsx`, `apps/customer/src/marketing.tsx`. Flag: `crm` (off, `ready: false`).
Rights: [CRM_PERMISSIONS.md](CRM_PERMISSIONS.md). Consent: [CONSENT_POLICY.md](CONSENT_POLICY.md).

## One customer, one source

| Fact | Stays in | CRM adds |
|---|---|---|
| Person, sign-in, contacts | `customers` | nothing is copied |
| Purchases, returns | `orders`, `order_pricing`, `order_returns` | read only |
| Points and levels | Phase 08 ledger and policy | read only |
| Personal offers | `promotions.audience='customers'` | a fixed list of ids taken from a card or a segment |
| Reviews, disputed deliveries | `product_reviews`, `deliveries` | read only |
| — | `crm_policy`, `crm_access`, `consent_texts`, `marketing_consents`, `marketing_queue`, `crm_notes`, `crm_cases`, `crm_case_events` | new |

The CRM cannot change a price: an offer is an ordinary promotion and goes through the Phase 08 engine at checkout.

## Identity

- A customer is an account. A guest order has no customer and never gets one later: the card only says how many guest orders
  carry the same **verified** number, outside all statistics.
- Nobody is merged, by name, phone or otherwise. There is no merge function. If one is ever needed: verified identifier,
  owner's confirmation, audit, and a decision for orders and the append-only ledger first.

## Numbers

- **Purchase** = delivered, paid, at least one unit kept. Cancelled, unpaid, refunded and completely returned orders never count.
- **Net purchases** = Σ(total − delivery fee − money returned) over purchases. It is the same base as the Phase 08 level
  (`goodsSpent`); the test suite compares both. Money paid with points is not money and is not included.
- Everything is calculated when asked, so a cancel, refund or return is visible at once. No counter can drift.

## Segments

Owner's limits, no defaults: new (days since registration), repeat (purchases), frequent (purchases within days), dormant (days
since the last purchase), named steps by purchases and by net sum («VIP»), Phase 08 levels. `null` or an empty list = the segment
does not exist. One rule object gives both the SQL filter and the label on a card. Only commercial facts of this shop are used;
income, health or other traits are neither stored nor guessed.

A personal offer keeps the ids it was created with (≤ 500): later changes of the segment do not touch it.

## API (all additive; 404 `FEATURE_DISABLED` while the flag is off)

| Call | Right |
|---|---|
| `GET /admin/crm/me` | any owner/manager: own rights |
| `GET /admin/crm/customers?q&segment&sort&page&limit` (≤ 50) | `view` |
| `GET /admin/crm/customers/:id`, `…/orders` | `view` |
| `GET/POST /admin/crm/customers/:id/notes`, `DELETE /admin/crm/notes/:id` | `notes` (others' notes: owner) |
| `POST /admin/crm/customers/:id/consent/revoke` | `view` |
| `GET/POST /admin/crm/cases`, `GET/PATCH /admin/crm/cases/:id` | `cases` |
| `GET /admin/crm/segments/:key/members` | `view` + `offers` |
| `GET /admin/crm/settings`, `PUT …/policy`, `…/consent-text`, `…/access/:id`, `…/marketing/*` | owner |
| `GET/PUT /customer/marketing` | the customer's own session |

Changed while the flag is on (unchanged while it is off): `/admin/commerce/customers`, `/admin/loyalty/customers/:id` and personal
promotions follow the same rights, so Phase 08 is no way around them.

## Cost

List without a filter: index order, purchases of the 20 shown people only. A segment or a sort by purchases reads every purchase
once. Measured locally with 5 000 customers and 20 000 orders: 3–19 ms. Rows read are not reported by local D1. Estimate:
a filtered list reads about customers + orders + returns, ≈ 45 000 rows at that size, ~110 such lists per day of the free
5 million. Backlog CRM-002 (summary table) before that size.

## Rollback

Switch the flag off, or run the previous Worker: both rehearsed (`scripts/v1/phase09-rollback.mjs`, also with the live
`38e61ce`). Data stays. Account deletion by an older Worker still erases staff texts and withdraws consent (trigger).
