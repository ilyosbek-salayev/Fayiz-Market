# Pricing contract (V2.0 Phase 08)

The Worker is the only authority for a price. Engine: `packages/shared/src/pricing.ts` (pure, unit-tested); what enters it:
`apps/api/src/commerce.ts`. Rules for combining: [PROMOTION_RULES.md](PROMOTION_RULES.md). Points: [LOYALTY_LEDGER.md](LOYALTY_LEDGER.md).

## Numbers

- Whole soʻm and whole points only. Percentages are basis points (1000 = 10 %); every discount rounds **down**; no floats.
- A cart-level amount is split over lines in proportion to what is left on them; leftover soʻm go to the first lines, so the
  line amounts always add up to the total.

## Order of calculation

`goods at current price → product promotions → cart promotions → promo code → points → delivery`

`total = subtotal − productDiscount − cartDiscount − promoDiscount − bonusAmount + deliveryFee`, and
`deliveryFee = deliveryBase − deliveryDiscount`. The database repeats both equations (CHECK) and compares the snapshot with
`orders.total` and the sum of `order_items` (trigger `PRICING_MISMATCH`).

Former prices (`compare_price`) are only informational: they never enter the calculation and are never invented.
`order_items.price` stays the list price (existing trigger); discounts live in the snapshot. A gift is a normal, stock-checked
line whose price is discounted in full.

## API

| Call | Contract |
|---|---|
| `POST /pricing/quote` | items, fulfillment, optional phone / promoCode / bonusPoints → full breakdown + `quote` (signature of everything the customer agrees to). Reserves nothing. 404 while the modules are off or no usable policy exists |
| `POST /orders` with `pricing: {quote, promoCode?, bonusPoints?}` | recalculated; a different signature → **409 `QUOTE_CHANGED`** + the new quote, no order. The customer confirms the new sum |
| `POST /orders` without `pricing` (every shipped app) | price exactly as before Phase 08, no promotion. A signed-in customer still earns points when `loyalty` is on |
| `GET /orders/:id`, `/customer/orders` | additive `pricing` (snapshot) for orders that have one; `discountTotal` = former-price saving + promotions |
| `GET /products*` | additive `promo`, `promoLabels`, `variants[].promo`; `?promo=1` filter. `price` stays the real price |
| `GET /storefront` | additive `commerce: {promotions, loyalty}` only while a module is on |

## Atomicity (what D1 really gives)

D1 has no interactive transactions. `DB.batch()` is one transaction and writers are serialised, so order, items, snapshot,
promo uses and point redemption are written in **one batch**, and everything two checkouts can race for is checked by a
trigger inside it (`RAISE(ABORT)` rolls back the whole batch, stock included). The race losers get a fresh quote (409).
Nothing relies on a read made before the batch. Retries are idempotent by `orderToken`.

## Snapshot

`order_pricing` is written once and refuses UPDATE/DELETE. Later edits of a promotion, price or policy never change an
order. A courier fee confirmed later by staff changes `orders.delivery_fee/total` as before, except when a promotion promised
free delivery (409 `FREE_DELIVERY_PROMISED`).
