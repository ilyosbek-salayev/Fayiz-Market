# Phase 04 preparation — Admin Experience 2.0

Goal: faster daily work for owner, managers and couriers in the Admin app (Android APK, desktop, Admin PWA) —
usability, not rebranding. Inputs: [UX_AUDIT.md](UX_AUDIT.md) (UX-A*), [IMPROVEMENT_BACKLOG.md](IMPROVEMENT_BACKLOG.md).

## Entry criteria

- Owner accepted the Phase 03 report and decided how the Customer APK 15 is distributed (sideload link / Play).
- GitHub default branch switched to `main` by the owner (CICD-001) — still open after Phase 03.

## Reuse from Phase 03

- `packages/ui/src/i18n.ts` (+ `i18n-ru.ts`): the admin app can switch to Russian with the same `t()` keys; shared
  UI files (`stages.ts`, `format.ts`, `maps.tsx`, `storefront.tsx`, `social.tsx`) are already wrapped.
- Patterns: 48 px targets, sheets for sort/filter, active-filter chips, timeline, offline bar, `scripts/ui-qa` audit
  with `AUDIT_TAP=48 AUDIT_RAILS_OK=1`.

## Proposed scope (priority order)

| # | Item | Backlog |
|---|---|---|
| 1 | Product table at 1024–1280 px: icon actions + overflow menu, sticky name column | UX-A01 |
| 2 | Minimum 12 px text everywhere | UX-A02 |
| 3 | Quick actions in the order list (accept, assign courier, mark paid) with the existing server rules | UX-A03 |
| 4 | Two-pane list/detail layout ≥ 1024 px (desktop, tablet) | UX-A05 |
| 5 | Bulk product actions (price, stock, active) — server endpoints with audit log | UX-A04 |
| 6 | Grouped, searchable settings | UX-A06 |
| 7 | Russian for the admin app (optional, owner decision) | UX-C06 follow-up |
| 8 | Courier screen: large status buttons, navigation hand-off, offline queue groundwork (no live GPS yet) | UX-A07 |

Native: Admin APK versionCode 15 (admin is still 14) and new desktop installers; Admin PWA updates from the server.

## Validation

Admin UI audit (phone 360/390, desktop 1024/1280, light/dark), admin PWA suites, emulator regression for the admin
APK, `phase02-verify.mjs` / API suites for new endpoints, staging deploy before production.

## Skills to load

`fayz-admin-ux`, `fayz-commerce`, `fayz-mobile-development`, `fayz-testing`, `fayz-release`, `fayz-documentation`.
