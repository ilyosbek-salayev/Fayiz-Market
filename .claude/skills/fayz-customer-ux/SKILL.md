---
name: fayz-customer-ux
description: Customer app usability work (catalog, search, cart, checkout, orders, profile, uz/ru localisation) without changing the Fayz brand.
---
# Fayz customer UX

- Code: `apps/customer/src` (`main.tsx` state + screens, `ux.tsx` Phase 03 components, `prefs.ts` device storage,
  `storefront.tsx`, `product.tsx`, `address.tsx`, `account.tsx`), shared UI in `packages/ui`. Brand colours, logo and
  the yellow/black themes never change; usability only.
- Every UI string goes through `t('<Uzbek text>', …args)` from `packages/ui/src/i18n.ts`; add the Russian entry to
  `packages/ui/src/i18n-ru.ts` (array = Russian plural forms). `apps/customer/i18n.test.ts` fails on a missing key.
  Money via `formatMoney`, dates via `formatTashkent` (Asia/Tashkent). Data sent to the server stays Uzbek.
- Targets: 48 px touch targets (`--tap: 48px` in customer CSS), text ≥ 11 px (12.5 px captions), ellipsis instead
  of clipping, no sideways scroll at 320 px, reduced-motion respected, light/dark and uz/ru both checked.
- Never fake data: no invented ETA/GPS, no promotions unless `features.ts` enables them; offline never confirms an
  order. Prices/stock are re-checked by the server at checkout.
- Tests: `node scripts/build-pwa.mjs && node scripts/ui-qa/customer-v2-ui.mjs` (functional + 152-screen matrix),
  `AUDIT_ONLY=customer AUDIT_TAP=48 AUDIT_RAILS_OK=1 node scripts/ui-qa/full-audit.mjs`, perf
  `scripts/ui-qa/customer-perf.mjs`. Native changes ship only in a new APK (customer versionCode ≥ 15).
- Phase 04 (mockups mijoz 01–25, yetkazish 01/07/10/11): glass header card on every tab, page heads, Profil = one
  `.row-cards` list whose rows open sheets (Til va koʻrinish, Bildirishnomalar, Maxfiylik). `TrackingSheet` shows
  three honest states from `/orders/:id/tracking` (live ≤ 120 s, stale = last known place + time, waiting = no
  location) and stops polling at a final stage. Icon-only buttons use `HintButton`. Test: `scripts/ui-qa/phase04-ui.mjs`.
