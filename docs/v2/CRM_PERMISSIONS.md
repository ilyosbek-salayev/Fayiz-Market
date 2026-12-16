# CRM permissions matrix (V2.0 Phase 09)

Checked on the server in every route (`needCap`, `crmGate` in `apps/api/src/crm.ts`); the screens only hide what would answer 403.
Rights are given per manager by the owner in «Mijozlar → Sozlamalar»; **no row = nothing**. Every change is in `audit_log`.

| Data or action | Owner | Manager with the right | Manager without | Courier | Customer | Guest |
|---|---|---|---|---|---|---|
| Customer list, card, purchase history | yes | `view` | 403 | 403 | 401 | 401 |
| Full phone, email, Telegram name | yes | `contact` | masked; a number finds somebody only when typed in full | 403 | own profile | — |
| Staff notes: read, write, erase own | yes (erase any) | `notes` | 403 | 403 | 401 | 401 |
| Cases | yes | `cases` | 403 | 403 | 401 | 401 |
| Personal promotion, segment members | yes | `offers` (+ `view`) | 403 | 403 | 401 | 401 |
| Record a refusal of marketing | yes | `view` | 403 | 403 | own consent | — |
| Give a marketing consent | **no** | **no** | no | no | own only | — |
| Segment limits, consent text, rights, campaign candidates | yes | no | no | 403 | 401 | 401 |
| Points correction | yes (Phase 08) | no | no | 403 | 401 | 401 |
| Contact of a delivery | via the order | via the order | via the order | only the assigned, active one | own order | own order token |

The list never contains an address, location, order note, staff note, email, hash or token.

**Open for the owner:** the «Buyurtmalar» section shows every manager the phone and address of each order, as before: they need it
to deliver. Masking in the CRM therefore protects the customer base as a list, not a single order. If managers should not see
phones in orders either, that is a separate decision.
