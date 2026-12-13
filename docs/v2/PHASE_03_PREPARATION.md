# Phase 03 preparation — Customer Experience 2.0

Goal: faster, clearer, more accessible customer app **without changing the brand** (colours, logo, yellow/black
themes). Inputs: [UX_AUDIT.md](UX_AUDIT.md) (UX-C*), [IMPROVEMENT_BACKLOG.md](IMPROVEMENT_BACKLOG.md).

## Entry criteria

- Owner accepted the Phase 02 report.
- Owner decision: when to ship the next Android Customer APK (versionCode 15). UI changes in the customer app reach
  Android users only through a new APK; the iPhone Customer PWA updates from the server
  ([UPDATE_ARCHITECTURE.md](UPDATE_ARCHITECTURE.md)).

## Proposed scope (priority order)

| # | Item | Backlog | Server change? |
|---|---|---|---|
| 1 | 44 px targets: sort control, cart −/+/remove, banner dots | UX-C01, C02, C04 | no |
| 2 | No clipped labels on 360 px (ellipsis, flexible layout) | UX-C03 | no |
| 3 | Unified empty/error/offline states with retry | UX-C09 | no |
| 4 | Filters: price range, in stock, variant option (API backward compatible query params) | UX-C05 | additive `/products` params |
| 5 | Russian language (uz default, ru switch; server texts with `_ru` keys) | UX-C06 | additive settings |
| 6 | Checkout steps + saved addresses on the device | UX-C08 | no |
| 7 | Accessibility pass (aria-labels, contrast, reduced motion) | UX-C11, ANIM-001 | no |

New screens ship behind feature flags where they change flows (register in `features.ts`, `ready: false` until
validated). Order tracking timeline/ETA stays in Phase 07.

## Validation

`node scripts/build-pwa.mjs && node scripts/ui-qa/full-audit.mjs` (176 screens, light/dark, 360–1280 px) with the
targets: 0 tap targets < 40 px, 0 clipped labels, 0 text < 11 px on customer screens; customer PWA suites; Android
emulator regression for the APK; real-device checks stay NOT TESTED until the owner tests.

## Skills to load

`fayz-customer-ux`, `fayz-mobile-development`, `fayz-testing`, `fayz-release` (APK), `fayz-documentation`.
