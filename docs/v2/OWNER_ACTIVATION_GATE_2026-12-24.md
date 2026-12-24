# V2 owner activation gate — 2026-12-24

Baseline: `3a7a37f` on local/main/live before this local patch. Owner Worker and D1 schema 0020 healthy. All 30 V2 switches have default false; 9 are code-reviewed opt-in gates, 2 are live. Do not count a successful preview test as a production-ready switch. Core catalogue/cart/guest checkout are separate from these switches.

| Registry key | Code gate / owner live | Local evidence | Required before production activation |
|---|---|---|---|
| map_engine | blocked / off | Phase 05, 43/43; 25/25 map/graph manifest hashes | Owner R2 map set, supported device map acceptance, lawful source attribution, owner opt-in |
| map_offline | blocked / off | Phase 05 | Offline download/resume, storage and device test |
| map_search | blocked / off | Phase 05 | Actual address search results on target device |
| navigation | blocked / off | Phase 06, 62/62 | Owner R2 graph; 20–30 field routes, route legality |
| navigation_offline | blocked / off | Phase 06 | Offline route on target devices |
| navigation_matching | blocked / off | Phase 06 | Real GPS, wrong-turn and deviation field cases |
| navigation_eta | blocked / off | Phase 06–07 | Field ETA calibration against actual arrival |
| road_closures | blocked / off | Phase 06 | Staff operating rules, field closure reroute |
| route_sync | blocked / off | Phase 06–07 | Field and two-device acceptance, customer/courier privacy |
| live_delivery | blocked / off | Phase 07, 75/75 synthetic | Device/background/reconnect/assignment tests, owner privacy decision |
| courier_management | reviewed / off | Phase 07 and 15 | First safe opt-in via owner UI; verify current owner admin build and courier roles |
| background_location | blocked / off | Phase 07 synthetic | Android permission, locked-screen GPS, battery, retention |
| delivery_notifications | blocked / off | Phase 07 and 12 local | Real device delivery; approved notification rules |
| multi_stop_delivery | blocked / off | Phase 07 | Two real deliveries, stop ordering, customer isolation |
| entrance_intelligence | blocked / off | Phase 06–07 local | Real entrance data and field-route acceptance |
| eta_calibration | blocked / off | Phase 07 synthetic | Enough real trips, no raw private coordinates |
| offline_overlay_cache | blocked / off | Phase 06–07 local | Offline closure update and reconnection on target device |
| promotions | reviewed / off | Phase 15 synthetic | Owner-defined commercial policy; test approved price rules |
| loyalty | reviewed / off | Phase 15 synthetic | Written point value, earn/redeem, expiry, refund and tier rules |
| crm | blocked / off | Phase 12/15 local | Approved privacy, consent and retention; manager rights |
| inventory | reviewed / off | Phase 15 synthetic | Real catalogue stock count, reservation and staff rights |
| finance | reviewed / off | Phase 15 synthetic | Owner-only access, agreed accounting and costing method |
| smart_search | reviewed / off | Phase 12, 63/63 | First safe opt-in, real product search |
| chat | blocked / off | Phase 12 local | CRM, support staffing and retention policy; privacy notice |
| notification_center | reviewed / off | Phase 12/15 local | First safe opt-in, real customer session checks; not equivalent to push receipt |
| sms_otp | blocked / off | Phase 13, 75/75 mock | Approved SMS provider contract and keys, real OTP; explicitly deferred currently |
| online_payments | blocked / off | Phase 13 mock | Payme/Click contracts/keys, sandbox, fiscal requirements, approved real payment/refund |
| admin_2fa | reviewed / on | 22/22 local owner security; enrolled owner | Verify final native admin builds with MFA |
| owner_recovery | reviewed / on | 22/22 local owner security | Verify recovery/backup handling safely, no disclosure |
| customer_web_push | blocked / off | Unit tests only in this audit | Owner project configuration, real browser permission, delivery and revoke test |

## Release order

1. Deploy the tested effective storefront flag fix only after explicit owner approval; validate exact live SHA. No flag changes implicitly.
2. Restore reviewed, non-financial switches individually (smart_search, notification_center, courier_management), only with owner authorization; verify on owners' real catalogue/accounts. Do not change password, access rights or personal information.
3. Real catalogue, stock and support/contact settings: use actual products, prices and images, not demo seed. Owner confirms logistics/payment rules. Then accept promotion, loyalty, inventory and finance policy decisions, privacy/CRM/chat rules.
4. Map package can be prepared locally from verified manifest. Owner R2 upload requires explicit authorization. Physical field routes and two-device GPS/ETA/background work cannot be substituted by synthetic tests. Preserve legacy fallback and independent rollback.
5. External providers and Apple distribution remain gated by provider contracts, credentials, actual receipt/charges, and policy/identity. Do not enable unavailable buttons or claim they work.
6. Rebuild only changed client binaries, preserve upload key/application ID, verify AAB, final listing and reviewer test access. Upload closed test only after Google account verification and truthful declarations; 12 continuous opt-ins for 14 days, production access application, then review.

This is a release acceptance matrix, not authorization for production changes or a promise of store approval.
