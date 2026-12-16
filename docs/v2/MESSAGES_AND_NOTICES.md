# Customer messages and the notification centre (V2.0 Phase 12)

## Messages (flag `chat`, needs `crm`, off)

| Rule | How |
|---|---|
| A conversation is a Phase 09 case | `crm_cases.origin='customer'`; messages in `case_messages` |
| The customer sees only cases they opened | internal comments, results, assignment and staff names are never sent to them |
| Staff answer, they do not start | right «cases» (`crm_access`); courier and other managers 403 |
| Closing and reopening | the Phase 09 rule, staff only; a closed case takes no message (trigger) |
| One send = one message | key made on the device; «Qayta urinish» repeats the key |
| Limits | text 1–1000, no card / passport numbers; 5 new cases an hour, 10 open, 20 messages in 10 minutes |
| Read state | one value per case and side: both phones of the customer agree, all operators agree |
| New messages | asked every 8 s while the conversation is on the screen; the dashboards get the existing «sync» signal. OrderHub is unchanged |
| Account deleted | texts and notices erased by a trigger; dates and states of cases stay |

`crm_cases.created_by` cannot be empty (0013), so for these rows it names the responsible owner; `origin` says who really wrote.
Guests without an account cannot write; they call the shop as before.

## Notification centre (flag `notification_center`, off)

Who gets what is unchanged ([DELIVERY_NOTIFICATION_FLOW.md](DELIVERY_NOTIFICATION_FLOW.md)); new are only the two case kinds.

| Person | Sees |
|---|---|
| Owner, manager | shop notices; case notices only with the «cases» right |
| Courier | only rows addressed to them |
| Customer | own order events and answers (`customer_notices`) |

- One business event = one row per recipient. The key is kind + order + the number of that event in `order_events` (or the message).
  The database refuses the second row. Two refusals by two couriers are two events.
- The internal row and the push are separate results: `customer_notices.push` = `sent`, `failed`, `none` (no device or provider),
  `off` (this kind is not pushed). Messages are `off`: the owner has not decided about pushing them.
- A notice holds a title and an order number: no address, position, phone, name or message text. Opening it asks the server again.
- Read state is per person on the server. Nothing is deleted yet: the retention period is an owner decision.
- An internal notice says nothing about a locked phone. Push on real devices: **NOT TESTED** (Phase 15).

Marketing stays apart: no sender exists; a consent withdrawn after queueing blocks the release ([CONSENT_POLICY.md](CONSENT_POLICY.md)).
