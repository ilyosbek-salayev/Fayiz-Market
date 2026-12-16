# Phase 11 preparation — Finance & Analytics

Done locally on 2026-12-16 as a simple money report: [PHASE_11_REPORT.md](PHASE_11_REPORT.md). Profit stays blocked. The text below is the starting point.

| Ready to reuse | Where |
|---|---|
| Sales, discounts, points, returns | `/admin/commerce/stats`, `order_pricing`, `order_returns` |
| Money received and provider transactions | `payments`, `payment_transactions` |
| Purchase price of every delivery, in order | `stock_movements` kind `RECEIPT` (`unit_cost`), `stock_receipts` |
| Units sold, returned, written off, with dates | `stock_movements` |
| Net purchases | one definition: `goodsSpent` (Phase 08), CRM, [STOCK_CONTRACT](STOCK_CONTRACT.md) |

Owner and accountant before any code: purchase price method; price of the opening stock; whether write-offs and delivery are costs;
who sees profit; closing of a period. Until then no profit figure may be shown. Flag `finance` exists, off.
