# Phase 10 preparation — Advanced Inventory

Done locally on 2026-12-16: [PHASE_10_REPORT.md](PHASE_10_REPORT.md). The text below is the starting point of that phase.

| Ready to reuse | Where |
|---|---|
| Stock, variants, negative-stock and price guards | migrations 0002, 0009; `admin-catalog.ts` |
| Adjustments with a reason and author | `inventory_adjustments`, `POST /admin/products/:id/adjust-stock` |
| Returned units of an order | `order_returns`, `order_return_items` (stock is not changed yet: COM-003) |
| Return reasons raised by customers | `crm_cases.kind='return'` (Phase 09) |
| Bulk edits | `POST /admin/products/bulk` (P04-CARRY-3) |

Owner decisions before any code: cost price and who may see it; suppliers; warehouses (one or several); stock count procedure;
low-stock limit; whether returned goods go back to stock; write-off reasons. Flag `inventory` exists, off.
