# Reservation policy (V2.0 Phase 10)

**Today and by default:** an order holds its goods from checkout until it is delivered or somebody cancels it. Nothing expires.

A time limit exists only when the owner enters one (Ombor → Sozlamalar): minutes (5–43 200) and scope — unpaid Payme/Click orders,
or every order the staff has not accepted. In production it works only when marked as approved. **Value and scope: BLOCKED (owner).**

`stock_reservations`: `active` → `committed` (delivered) | `released` (`cancelled` / `expired`). Final states cannot change.

| At the same moment | Who wins |
|---|---|
| Payment **started** (`verifying`) or money recorded, and the time is over | the payment; the order does not expire |
| Time is over first, payment starts after | the expiry; the provider is refused before any money moves |
| Both in the same instant | whichever transaction commits first; the other sees it and stops. Never both |
| Staff accepted the order | the limit is removed for good |
| Two or more expiry runs | the first; the others change nothing |

Expiry is the ordinary cancellation with its conditions inside the `UPDATE`, so stock, promo use and points come back once.

**When it runs:** there is no timer. Overdue reservations are released when the next customer checks out, or by the button in
«Tekshiruv». Until then the catalogue still shows the units as taken. A Cron Trigger would close this gap; it changes the
production configuration and is listed in the activation checklist.

A payment that arrives for a cancelled order is refused by the database. Should a provider still report one, «Tekshiruv» shows
«Toʻlov bor, buyurtma bekor»: refund it or open a new order. Success is never shown for goods that are not held.
