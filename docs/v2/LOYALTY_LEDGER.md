# Loyalty ledger (V2.0 Phase 08)

`loyalty_ledger` is append-only (UPDATE/DELETE abort). **Balance = SUM(points)**; no stored balance exists.

| Kind | Sign | Written by | Once because |
|---|---|---|---|
| `EARN` | + | trigger on `orders` when the state in the snapshot (`earn_when`) is reached | key `earn:<order>` |
| `REDEEM` | − | the order's own batch | key `redeem:<order>` |
| `REVERSE` of `REDEEM` | + | trigger on cancel / full refund, or a partial return | `cancel:` / `refund:` / `return:<order>:<seq>` |
| `REVERSE` of `EARN` | − | same | same |
| `EXPIRE` | − | when the account is next read | `expire:<lot>` |
| `ADJUST` | ± | owner, with a reason | `adjust:<requestId>` |

- A debit that would make the balance negative aborts (`BONUS_INSUFFICIENT`), so parallel checkouts cannot overspend.
  RESERVE/RELEASE are not needed: points are redeemed in the order's transaction and come back by `REVERSE`.
- The points an order will earn are fixed in its snapshot at checkout; later policy changes do not touch it. Delivery never
  earns. The rules are triggers, so they also hold while the flags are off or an older Worker version runs.
- Expiry: the lot that expires first is spent first; only the unspent rest expires. Returned points start a new period.
- Taking back earned points stops at a zero balance: a customer who already spent them is not put into debt.
- Partial return (`order_returns`, owner only): money = paid share of the returned units, points back as points, cumulative
  rounding — several returns add up to exactly the order. Stock and the cash itself are handled by staff.
- Not built on purpose: cash-out, transfer to another customer, wallet.
- Account deletion keeps the ledger on the anonymous customer row (like orders).
