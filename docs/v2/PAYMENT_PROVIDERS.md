# Payme and Click: readiness, states, way back (V2.0 Phase 13)

Code: `payments.ts`, `payments-overview.ts`; flag `online_payments` (off). Checked only with a local mock. **No contract, no test keys, no
sandbox run: real integration is BLOCKED.**

## Compared with the official documents (read 2026-12-16)

Payme: developer.help.paycom.uz (Merchant API, sandbox, GET checkout). Click: docs.click.uz (`/shop-api`, `/click-button`, `/merchant-api`).

| Rule | Before | Now |
|---|---|---|
| Payme: another transaction for an order that awaits payment → −31008 | −31051 | −31008 |
| Payme: 12 hours from Payme's own `time` | from our own clock | from `time` |
| Payme: a repeated request gets the first answer, also when it arrives at the same moment | second one got an error | same answer |
| Click: after the card was charged only success, −4 or −9 | the case was lost | −9 and a case for the owner |
| Click: payment link `…/pay/?…&amount=N.NN` | without `/` and cents | as documented |
| Click sends no message about a refund | the screen promised an automatic update | the owner records it with the Click number |
| Simultaneous confirmations | one payment, but two events and notices | one of each |
| Own check before switching on | always failed | works |

## States

| Order payment | Customer sees | Comes from |
|---|---|---|
| `pending` | Toʻlov kutilmoqda | new order |
| `verifying` | Toʻlov tekshirilmoqda | provider started |
| `paid` | Toʻlandi | provider confirmed the exact server total |
| `failed` | Toʻlov muvaffaqiyatsiz + try again | provider cancelled |
| `refunded` | Pul qaytarildi | Payme cancelled after payment; Click recorded by the owner |

`payment_transactions.mode`: `live`, `test` (sandbox, never counted), `unknown` (older code; counted and named). In production the
sandbox is never offered to customers. Amounts: Payme in tiyin, Click in soʻm; both compared with the order total on the server.

## «Tekshirish kerak» (owner only)

| Case | When | Owner does |
|---|---|---|
| Payment after the order was closed | confirmation refused | looks in the provider's cabinet; if money was taken, returns it there |
| Other amount | Click Complete with another sum | same |
| Money returned, order open | refund while the order is not cancelled | decides about the goods (INV-001 unchanged) |
| Unfinished for 12 hours | no answer from the provider | checks the cabinet |

Closing a case writes a note; money and order do not change. Nothing is refunded automatically.

## Owner's list before real money

1. Contracts with Payme and Click. 2. Keys typed by the owner in «Integratsiyalar», never in a chat. 3. Payme sandbox on **staging**: all
cabinet tests. 4. One small real payment and refund per provider. 5. Lawyer / accountant: **fiscal receipts**. The order receipt in the
app is not one. Payme `detail` and Click `ofd_data` need IKPU code, package code and VAT for every product: the catalogue has none of
these fields. Payme `SetFiscalData` is not implemented (its page both demands it and calls it optional: ask Payme).
6. COM-002: both documents describe a whole refund; a partial return of an online payment stays refused in the app.

## Way back

Flag off and the provider switch off: nothing new starts, but a payment already on its way is still confirmed or cancelled. Cash, terminal
and transfer do not depend on any of this. The previous Worker runs on schema 0016 (tested). Never delete `payment_transactions`,
`payment_reviews` or `order_events`.
