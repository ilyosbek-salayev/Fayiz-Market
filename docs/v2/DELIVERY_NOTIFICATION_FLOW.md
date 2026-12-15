# Delivery notification flow (V2.0 Phase 07)

Existing infrastructure (`apps/api/src/push.ts`): staff/courier rows in `notifications` + FCM data messages + Web Push;
customer FCM pushes. Phase 07 adds, behind `delivery_notifications`, de-duplication of customer pushes and two events.
Push payloads never contain coordinates; push is not a tracking channel (no push per GPS update).

| Event | Customer | Courier | Staff | Source |
|---|---|---|---|---|
| Order confirmed | «Buyurtmangiz tasdiqlandi» | — | — | existing (admin status) |
| Courier assigned | «Kuryer tayinlandi» (**new**, flag) | «Yangi yetkazish» (existing) | — | assign |
| Reassigned | — | «…boshqa kuryerga oʻtkazildi» (existing) | — | assign |
| Courier accepted | «Kuryer buyurtmangizni qabul qildi» (existing) | — | «kuryer qabul qildi» (**new**, flag) | courier action |
| Courier declined | — | — | «kuryer rad etdi» (existing) | courier action |
| Pickup | «Buyurtmangiz kuryerda» (existing) | — | — | courier action |
| **Courier starts the customer delivery** | «Buyurtmangiz yoʻlda — Kuryer harakatini xaritada kuzating» (existing) → tap opens Orders and, for a delivery on the way, its **tracking sheet** (**new**) | — | — | courier `depart` |
| Arrived (courier-confirmed) | «Kuryer manzilga yetib keldi» (existing) | — | — | courier action |
| Handed over | «Qabul qilganingizni tasdiqlang» (existing) | — | «topshirildi» (existing) | courier action |
| Cancelled | «Buyurtmangiz bekor qilindi» (existing) | «bekor qilindi» (existing) | — | admin |

De-duplication: a customer push with the flag on gets a stable negative id per (order, kind) in the existing
`push_deliveries` table (no migration), so each device receives it at most once even if the event repeats (e.g. a
second assignment); the app also drops duplicates by notification id. Business transitions are version-checked, so a
retried request cannot repeat a transition.

Verification: unit (`push-dedupe.test.ts`), API flows. Device delivery in foreground / background / closed app:
**NOT TESTED** (needs FCM on a real device; the WebSocket alone does not reach a suspended app).
