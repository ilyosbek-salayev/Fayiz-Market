# Phase 04 — screen → file → existing action → acceptance test

Source: 62 mockups (`materials/01-admin` 24, `02-mijoz` 25, `03-yetkazish` 13) + START-HERE + delivery brief.
Rule: layout, text, state and next action follow the mockup; sample numbers, map outlines and demo data are not
copied. No backend, auth, payment, role, migration or provider change. Local only — no push, no deploy.
Status words: DONE (implemented + automated check), PARTIAL, KEPT (existing screen, restyled only), BLOCKED.
Result per screen and test evidence: [PHASE_04_REPORT.md](PHASE_04_REPORT.md) (2026-12-14: phase04-ui 51/51).

## Shared

| Mockup | File | Existing action kept | Acceptance |
|---|---|---|---|
| admin 22 icon hint (phone long-press), admin 23 desktop hint (2 s hover) | `packages/ui/src/hint.tsx`, `tokens.css` (`.hint-bubble`, `.glass`) | every icon button keeps its click | hover 2 s shows hint; long-press shows hint and does **not** click; Escape/blur hides (`phase04-ui.mjs`) |

## Admin (`apps/admin/src`)

| # | Mockup | File / component | Existing action | Acceptance |
|---|---|---|---|---|
| 01 | Kirish | `main.tsx` login form | email + password login, biometric unlock | login works, 360/390 no overflow |
| 02 | Panel | `main.tsx` dashboard: period chips, 4 stat cards, recent orders, link to Statistika | `/admin/analytics` (role-gated), `/admin/sync`, `/admin/orders` | stats from real sources, «maʼlumot yoʻq / ruxsat yoʻq» state, recent orders no sideways scroll |
| 03 | Buyurtmalar | orders view: status chips (single API status), cards with badge, sum, next action | `PATCH /admin/orders/:id/status` (same rules) | «Qabul qilish» on new orders = confirm; others «Tafsilot» |
| 04 | Buyurtma tafsiloti | order modal (existing) | status, courier, payment blocks | unchanged flows (admin suites) |
| 05–07, 09–10 | Mahsulotlar, forma, Kategoriyalar, Bannerlar, Sharhlar | existing views, new page head | CRUD unchanged | KEPT — v1-storefront / regress suites |
| 08 | Statistika | `analytics.tsx` | unchanged | KEPT |
| 11 | Sozlamalar | settings index rows → sections | all panels kept | rows scroll to the section |
| 12 | Integratsiyalar | `expansion.tsx` IntegrationsView | unchanged, owner only | KEPT |
| 13 | Kuryer | new view `couriers`: couriers + active delivery counts | `GET /admin/couriers` | owner/manager only |
| 14 | Kuryer tafsiloti | order modal delivery block | assign/reassign unchanged | KEPT |
| 15 | Xodimlar | new view `staff` = existing `StaffPanel` | owner only | manager/courier never see it |
| 16–18, 20–21 | Brend, Toʻlov, Doʻkon, Xavfsizlik, Ilova yangilanishi | existing settings panels | unchanged | reachable from settings index |
| 19 | Bildirishnomalar | bell sheet: in-app notices + device permission (`NotificationSettings`, `WebPushSettings`) | existing notice mechanism | no new archive promised |
| 24 | Barcha boʻlimlar | top-right menu sheet (former sidebar) | all role-permitted views | courier never sees owner menu |
| nav | bottom bar Panel / Buyurtmalar / Kuryer / Xodimlar | `main.tsx` | role filter | 360/390 + desktop icon rail with hints |

## Customer (`apps/customer/src`)

| # | Mockup | File | Existing action | Acceptance |
|---|---|---|---|---|
| 01–02 | Bosh, Katalog | `main.tsx` header card + page heads | catalogue, banners | uz/ru, light/dark |
| 03–04 | Qidiruv, Filtr | Phase 03 search panel / filter sheet | unchanged | KEPT (customer-v2-ui) |
| 05–07 | Mahsulot, Rasm, Sevimlilar | `product.tsx`, `ux.tsx` | unchanged | KEPT |
| 08–12 | Savat, Yetkazish, Olib ketish, Xarita, Buyurtma tayyor | `main.tsx` cart + checkout sheet (segmented fulfilment) | same order/payment rules | double submit = 1 order (customer-v2-ui) |
| 13–14 | Buyurtmalar, holati | orders tab + `OrderSheet` timeline | unchanged | KEPT |
| 15 | Kuzatish | `account.tsx` TrackingSheet | `/orders/:id/tracking` | see delivery 01 |
| 16 | Sharh | `account.tsx` ReviewSheet | unchanged | KEPT |
| 17 | Profil | profile list rows | all previous entries kept | rows open sub-screens |
| 18–20 | Manzillar, Til, Koʻrinish | address sheet, language + theme sheet | unchanged storage | language reload, theme saved |
| 21 | Bildirishnomalar | notices sheet + empty state | device history only | «Hali bildirishnoma yoʻq» |
| 22–24 | Doʻkon, Biz haqimizda, Maxfiylik | StoreScreen, AboutScreen, privacy sheet | policy link, analytics toggle, account deletion | unchanged behaviour |
| 25 | Kirish | auth sheets | unchanged | KEPT |

## Delivery, courier, notifications (`03-yetkazish`)

| PNG | File | Existing logic | Acceptance / status |
|---|---|---|---|
| 01 jonli / eski signal / kutilmoqda | `account.tsx` TrackingSheet | `live` + `ageSeconds` from API (fresh ≤ 120 s), 10 s polling | three states with honest text; polling stops at a final stage; confirm button when handed over; map failure still shows text |
| 02 qabul qilish | `courier.tsx` CourierDetail | `accept` / `decline` + reason | primary «Qabul qilish», secondary «Rad etish» |
| 03 doʻkonga navigatsiya | same | `pickup`, directions link | primary «Doʻkonga navigatsiya», secondary «Mahsulotni oldim» |
| 04 mijozga navigatsiya | same | `depart` (separate), `arrive` | picked up: «Yoʻlga chiqdim»; on the way: «Manzilga yetib keldim»; primary «Mijozga navigatsiya» |
| 05 topshirish | same | `handover` | «Mijozga topshirdim»; after it «mijoz tasdigʻi kutilmoqda» (not «done») |
| 06 manzil belgisi yoʻq | same | no `location` | text address card, call if phone, no fake route |
| 07 mijoz bildirishnoma | customer notices sheet | device history (`prefs.ts`) | tap opens the order |
| 08 kuryer bildirishnoma | courier bell sheet | `useNotifications` + device permission | only own deliveries |
| 09 admin bildirishnoma | admin bell sheet | notices + badge (existing) | tap opens order |
| 10 ruxsat yoʻq | permission blocks | `NotificationSettings` | «Sozlamalarni ochish» only where the platform offers it |
| 11 boʻsh tarix | customer notices sheet | — | empty state |

BLOCKED (not verifiable here): Android notification receipt app open/background/closed, iPhone PWA push, real GPS on
a phone, live courier map on a real delivery — device tests by the owner.
