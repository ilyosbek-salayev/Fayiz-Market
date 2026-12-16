# Promotion rules (V2.0 Phase 08)

A promotion **with** a code is a promo code; without one it applies by itself. Table `promotions`, every saved state in
`promotion_history`, every use in `promotion_redemptions` (append-only).

| Kind | Effect |
|---|---|
| `percent` / `fixed` | on products, variants, categories or everything; per unit (`items`) or once on the cart (`cart`); optional maximum |
| `bxgy` | of every X+Y units in scope the Y cheapest are free |
| `gift` | every N units add a gift line from real stock; not enough stock → not applied, the customer is told |
| `bundle` | listed units together cost the set price, for as many complete sets as the cart has |
| `free_delivery` | removes the courier fee (also a fee «to be confirmed») |

Conditions: minimal cart, minimal quantity, period, total limit, per-customer limit, audience (everyone, chosen customers,
first purchase, repeat purchase). Personal, first and repeat rules need a signed-in account; a per-customer limit counts the
account **or** the order phone.

## Which promotions combine (deterministic)

1. Policy `best_only`: one promotion per order. Policy `stack`: promotions marked «qoʻshiladi» form one set; every other
   promotion competes alone.
2. A code joins that set only if it is marked «qoʻshiladi» and the policy allows codes with automatic promotions.
3. The candidate that saves the customer most wins; equal → higher priority → older promotion.
4. Inside a set a line gets at most one automatic product promotion (by priority, then age).
5. A refused code always has a reason (`LIMIT`, `ENDED`, `MIN_SUBTOTAL`, `NOT_COMBINABLE`, …).

No promotion sells a unit below the policy floor; gifts and «free» units are exempt on purpose.

## Lifecycle

Created switched off → enabled (confirmation, needs a policy) → `scheduled` / `active` / `ended` by server time → disabled or
cancelled (final). Times are stored in UTC, shown and typed in Asia/Tashkent. Edits carry a version: a stale window gets 409.
Owner and manager manage promotions; couriers and customers have no access. A use is released when the order is cancelled,
not when it is refunded.

Price tags show only automatic percent/fixed product promotions without conditions; others are labels («2+1», «Sovgʻa»).
