# Phase 11 preparation — Finance & Analytics

Not started. Starts only after the owner accepts [PHASE_10_REPORT.md](PHASE_10_REPORT.md).

| Ready to reuse | Where |
|---|---|
| Sales, discounts, points, returns | `/admin/commerce/stats`, `order_pricing`, `order_returns` |
| Money received and provider transactions | `payments`, `payment_transactions` |
| Purchase price of every delivery, in order | `stock_movements` kind `RECEIPT` (`unit_cost`), `stock_receipts` |
| Units sold, returned, written off, with dates | `stock_movements` |
| Net purchases | one definition: `goodsSpent` (Phase 08), CRM, [STOCK_CONTRACT](STOCK_CONTRACT.md) |

Owner and accountant before any code: purchase price method; price of the opening stock; whether write-offs and delivery are costs;
who sees profit; closing of a period. Until then no profit figure may be shown. Flag `finance` exists, off.
