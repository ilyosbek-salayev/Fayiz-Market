---
name: fayz-commerce
description: Catalogue, cart, checkout, orders, payments, promotions and inventory business logic for Fayz Market.
---
# Fayz commerce

- Prices, stock and fees are always computed on the server (`apps/api/src/index.ts` `POST /orders`, `payments.ts`,
  `catalog.ts`, SQL triggers in `0002_invariants.sql`); the client total is never trusted.
- Checkout is idempotent (`orderToken`); keep that for every new checkout path.
- Delivery status ≠ payment status (`payments.ts` ledger). Payme/Click exist but are disabled.
- Promotions (Phase 08) and inventory (Phase 10) extend `orders.discount_total` and `inventory_adjustments`.
- Money helpers in `packages/shared`; amounts are integer soʻm.
