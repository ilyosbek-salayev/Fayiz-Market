# Money report rules (V2.0 Phase 11) — «Savdo va tushum»

Server `apps/api/src/finance.ts` (reads only), screen `apps/admin/src/finance-admin.tsx`, flag `finance` (off, `ready: false`), no
migration. Whole soʻm. Days are Tashkent days (UTC+5), both ends of a period included, at most 366 days.

## The three answers

| On the screen | Counted event | Its day | Not counted |
|---|---|---|---|
| **Pul tushdi** | a row in `payments` (cash, terminal, transfer recorded by staff); a Payme/Click transaction the provider performed | the row's `created_at`; the provider's `performed_ms` | unpaid orders, a transfer the customer only claims, a started online payment, bonus points |
| **Qaytarildi** | partial return (`order_returns.money`); provider refund; whole refund recorded by the owner = received − already given back | the return's day; `cancelled_ms`; the order event `payment_refunded` | goods coming back, cancelled unpaid orders |
| **Hali olinmagan** | order total − money received, for orders `pending`, `verifying`, `failed` that are not cancelled | orders **made** in the period, debt **as of now**; all dates are shown beside it | refunded and cancelled orders |

- A payment that was refunded later stays in «Pul tushdi» on its own day; the refund is a separate event on its own day. A past day
  never changes because of a later refund.
- Repeated confirmations, provider callbacks and return requests cannot add a second event: existing unique keys and triggers.
- Order value is shown only under «Batafsil»: goods − discounts − points + delivery = total.
- The list holds orders made in the period and older ones whose money moved in it; the columns add up to the cards.

## What the records cannot say — and how the screen says it

| Gap | Shown as |
|---|---|
| Courier fee not agreed yet | «yetkazish narxi hali aniqlanmagan», not added |
| Whole refund without a recorded day | apart, in no period |
| Order marked paid without a full payment record | counted orders, no invented sum |
| Sandbox payments | shown apart, never counted (Phase 13, FIN-002); rows older than 0016 are counted and named «mode not recorded» |
| Whether the owner really handed over the cash of a refund | not known: the figure is «recorded as given back» |
| Purchase price method | «Foyda: tannarx usuli tanlangach koʻrinadi» — no cost, margin or profit anywhere |
| Shop expenses | not recorded, so no result is called «sof foyda» |

## Against older figures

`received − refunded` over all dates = «Qabul qilingan toʻlov» on the dashboard (tested). «Tasdiqlangan tushum» in «Statistika» follows an
older rule: it drops a refunded order from the day it was paid and ignores partial returns, so on days with refunds it differs. It was
not changed (FIN-001).

## Access and file

Owner only, checked on the server for every route; everyone else 401/403. No approved right exists for managers. Each export is in
`audit_log` (period, filter, number of rows). The file has no customer name, phone or address; texts cannot become formulas (inline
strings in XLSX, apostrophe in CSV). Up to 5 000 orders per file; more is refused, never cut silently.
