# Stock contract (V2.0 Phase 10) — what every number means

A **unit** is a product without active variants, or one variant.

| Number | Meaning | Source |
|---|---|---|
| available | can be sold now; `stock` in every API, old and new | `products.stock` / `product_variants.stock` |
| reserved | ordered, not handed over: orders `new`, `confirmed`, `preparing`, `shipped` | orders = journal |
| away | the part of it already with a courier | orders |
| damaged | in the shop, cannot be sold | journal |
| in the shop | available + reserved − away (damaged counted apart) | calculated |

Always true, enforced by the database: available ≥ 0; damaged ≥ 0; SUM(journal.available) = `stock`; goods returned ≤ goods sold; goods
returned to a supplier ≤ received.

| Movement | available | reserved | damaged | Written by |
|---|---|---|---|---|
| OPENING | + | | | start of the journal, new product or variant |
| RESERVE | − | + | | checkout |
| RELEASE | + | − | | cancellation or expiry |
| SALE | | − | | order delivered / picked up |
| RECEIPT · SUPPLIER_RETURN | + · − | | | posted document |
| RETURN · RETURN_DAMAGED | + | | + | staff, for goods in their hands; a delivered order only |
| DAMAGE · REPAIR · WRITE_OFF | − · + | | + · − · − | staff |
| COUNT · ADJUST | ± | | | stock count · quick edit, import |
| REMOVED | − | | − | a never-ordered product or variant deleted |

`opening + receipts − supplier returns − sales + real returns ± corrections = in the shop and in orders` is checked by TEST H.

## Cancel, refund, return

- **Cancel** (before hand-over) gives the units back once, with the promo use and the points (Phase 08 triggers).
- **Refund** moves money only. After delivery somebody must take the goods in: for sale or damaged, unit by unit.
- **Refund before hand-over** keeps the units reserved; «Tekshiruv» lists the order. Online payment: cancel it and the goods are free.
  With migration 0020 (INV-001), a manual payment permits cancellation only in new, confirmed or preparing with an active reservation, before courier pickup.
  The full manual ledger must match the final price, with paid time, refunded status and one admin refund event. Provider transactions, partial returns or missing evidence keep the guard in place.
  Cancellation preserves the payment, refund and audit history. The existing stock triggers release the reservation once.
- Partial money return (`order_returns`) and returned goods are two records on purpose; the order shows both.

## Stock count

`expected` is fixed when a line is saved; posting applies only `counted − expected`. Goods sold in between stay sold.

## Purchase price (for Phase 11)

Every RECEIPT keeps the unit price of that delivery, whole soʻm, unchangeable; «not entered» is empty, never 0. Movements are in
order, so FIFO and weighted average can both be calculated later. **No method is chosen and no profit is shown** — BLOCKED until the
owner and the accountant decide. Opening stock has no purchase price.
