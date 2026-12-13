---
name: fayz-admin-ux
description: Admin, manager and courier app usability (orders, products, settings, desktop layout) for Fayz Market.
---
# Fayz admin UX

- Code: `apps/admin/src` (`main.tsx`, `courier.tsx`, `expansion.tsx`, `storefront-admin.tsx`, `analytics.tsx`,
  `live.ts`), same bundle in Android admin APK, Electron and the Admin PWA `/admin-app/`.
- Roles: owner, manager, courier (couriers only reach the paths in `COURIER_ADMIN_PATHS`).
- Backlog: `docs/v2/UX_AUDIT.md` (UX-A*): quick actions in lists, bulk actions, two-pane ≥ 1024 px, 12 px minimum.
- Verify phone 390, desktop 1024/1280, light and dark (`scripts/ui-qa/full-audit.mjs`).
