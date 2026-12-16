# Inventory architecture (V2.0 Phase 10)

Server `apps/api/src/inventory.ts`; tables and triggers: migration `0014_inventory.sql`; screens `apps/admin/src/inventory-admin.tsx`;
files `apps/admin/src/xlsx.ts`, `csv.ts`. Flag `inventory` (off, `ready: false`). Numbers: [STOCK_CONTRACT.md](STOCK_CONTRACT.md).
Time limits: [RESERVATION_POLICY.md](RESERVATION_POLICY.md).

## What existed and stays

| Event | Who changes `stock` | Since |
|---|---|---|
| Order created (gifts and bundles included) | trigger on `order_items`, inside the order's batch; refuses `OUT_OF_STOCK` | 0001, 0009 |
| Order cancelled | trigger on `orders.status`, once (the status cannot be cancelled twice) | 0002, 0009 |
| Quick edit, CSV import of Phase 04.1 | trigger on `inventory_adjustments` | 0002, 0009 |
| Refund, partial money return | **nobody** — money and goods were and are separate | 0007, 0012 |

None of these triggers was changed. Goods are therefore taken at checkout, not at payment or delivery.

## What is new

- **Journal** `stock_movements`, append-only. `applied=0`: an older trigger changed the stock, the row records it.
  `applied=1`: inserting the row changes the stock (the only door for this module). Because triggers write it, it is complete
  with the flag off, with any shipped APK and with an older Worker.
- **Documents**: receipts, returns to a supplier, stock counts. A draft moves nothing; posting happens once, then the document is
  final. A mistake is corrected with another document, never by editing.
- **Codes**: one SKU per unit, up to ten barcodes or QR texts, unique in the shop. No outside lookup. A USB/Bluetooth scanner
  works as a keyboard. A camera scanner is **not built** (nothing was tested on a device).
- **Import / bulk edit**: the server plans, the person confirms exactly that plan (signature), all rows go in one transaction.
- **Reconciliation** compares journal, stock, orders, reservations and payments. It reports; it never corrects by itself.

## API (all 404 `FEATURE_DISABLED` while the flag is off)

| Call under `/admin/inventory` | Right |
|---|---|
| `GET items`, `items/:product/:variant`, `movements`, `reservations`, `reconcile`, `orders/:id/goods` | `view` |
| `PUT items/:product/:variant`, `POST damage`, `orders/:id/goods`, `batch/preview`, `batch/apply`, `reservations/expire`, `counts*` | `view` + `adjust` |
| `suppliers*`, `receipts*` | `receipts` |
| `receipts/:id/post`, `counts/:id/post` | also `post` |
| purchase prices in any answer | `cost` |
| `settings`, `policy`, `access/:id` | owner |

A manager has nothing until the owner grants it; couriers and customers never. While the flag is on the old quick edit
(`POST /admin/products/:id/adjust-stock`) needs `adjust` too. Additive elsewhere: `reservedUntil` on a customer's order, only with a
reservation policy.

## Limits

500 rows per import, 200 lines per document, 2 MB per file. Locally with 1 000 units and 20 000 orders: list 5 ms, reconciliation
21 ms, checkout 4 ms, cancel 4 ms. 0014 also adds the missing index on `order_items(order_id)`: every cancellation read the whole
table before. Extra D1 writes per order line: about 5 at checkout and 5 at delivery or cancellation (estimate, indexes included).

## Migration and rollback

0014 starts the journal from the real numbers: today's stock plus what open orders hold, then those reservations. Rehearsed on shops
built with `93d145e` and with the live `38e61ce`: no existing row or stock changes, open orders are cancelled and delivered
correctly afterwards. Rollback = flag off or the previous Worker; nothing is deleted, the journal continues.
