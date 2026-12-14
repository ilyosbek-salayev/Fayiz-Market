---
name: fayz-admin-ux
description: Admin, manager and courier app usability (phone-first shell, orders, couriers, staff, settings, desktop rail, icon hints) for Fayz Market.
---
# Fayz admin UX

- Shell (Phase 04, mockups admin 01–24): `apps/admin/src/main.tsx` — glass top card (brand, refresh, bell, menu),
  page head (title + subtitle + icon), phone bottom bar `TABS` filtered by `allowedView(view, role)`, «Barcha
  boʻlimlar» = the `.sidebar` sheet (still `.side-nav` buttons with text — tests rely on it), desktop ≥ 1024 px icon
  rail with `HintButton` hints. Screens: `admin-v2.tsx` (Panel stats from `/admin/analytics` only, «Ruxsat yoʻq» /
  «Maʼlumot yoʻq» states; Kuryer from `/admin/couriers`; settings index; notifications modal).
- Roles: owner sees everything; manager no Xodimlar/Integratsiyalar; courier gets `CourierApp` only (no owner menu).
  Hiding is cosmetic — the server checks every route.
- Courier (`courier.tsx`): state → actions table; navigation opens a link and never changes state; no map pin →
  text address + call; after hand-over show «mijoz tasdigʻi kutilmoqda». Keep `.courier-actions` and labels in tests.
- Icon-only buttons use `HintButton` (`packages/ui/src/hint.tsx`). Yellow `#FFCC29` (`--accent`) and dark theme stay.
- Tests: `node scripts/build-pwa.mjs && node scripts/ui-qa/phase04-ui.mjs`, admin suites in docs/CODE_ROADMAP.md.
