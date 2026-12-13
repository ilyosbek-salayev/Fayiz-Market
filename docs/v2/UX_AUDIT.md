# UX audit — usability, not rebranding (Phase 01, 2026-12-13)

Brand colours, logos and the yellow/black customer themes stay as they are. Sources: the automated audit of
**176 screenshots** (customer 13 screens, admin 12 screens + courier; phone 360/390, tablet, desktop 1024/1280;
light + dark) in `docs/v1/evidence/v1.2.4/ui-audit/findings.txt` (2026-12-10, same UI as production `425a186`),
plus code reading. Not covered: real-device touch feel, screen readers, slow networks on a real phone — NOT TESTED.

## Automated findings (2026-12-10 run)

| Type | Count | Main cases |
|---|---|---|
| Cut at right edge | 282 | mostly horizontal carousels (expected), but also category chips on 360 px |
| Text < 11 px | 104 | one 10.5 px label repeated on every admin phone screen (badge/caption) |
| Tap target < 40 px | 59 | sort control 89×19, cart −/+ and "Savatdan olib tashlash", banner dots 24×24, map zoom buttons, "Parolni unutdingizmi?", admin "Tahrirlash" |
| Text clipped without ellipsis | 28 | catalog "Mahsulot qidirish"/"Saralash" on 360 px; admin product actions at 1024–1280 px; "Mahsulot qoʻshish" on admin phone |

## Customer app — prioritized

| ID | Priority | Problem | Proposal |
|---|---|---|---|
| UX-C01 | P1 | Sort control is a 19 px high text row | 44 px segmented control or bottom sheet |
| UX-C02 | P1 | Cart −/+ and remove buttons below 40 px | 44×44 hit areas, keep visual size |
| UX-C03 | P1 | Search/sort labels clipped on 360 px | ellipsis + flexible layout |
| UX-C04 | P2 | Banner dots 24 px, act as targets | larger invisible hit area or swipe only |
| UX-C05 | P1 | No price/attribute filters | filter sheet (price range, in stock, variant option) |
| UX-C06 | P1 | Russian language missing | uz/ru switch in Profil; server texts with `_ru` keys |
| UX-C07 | P2 | Order tracking shows last courier position only, no ETA/timeline | status timeline + ETA (Phase 07) |
| UX-C08 | P2 | Checkout: address + pin + details on one long form | step indicator, saved addresses |
| UX-C09 | P2 | Empty/error/offline states exist (search-empty, orders-empty, offline) but wording differs | one component set with retry action |
| UX-C10 | P3 | Map attribution and zoom controls crowd small screens | compact attribution |
| UX-C11 | P2 | Accessibility: icon-only buttons need `aria-label` review; contrast of muted text in black theme | audit with axe in UI QA |

## Admin / courier — prioritized

| ID | Priority | Problem | Proposal |
|---|---|---|---|
| UX-A01 | P1 | Product table action labels clipped at 1024–1280 px | icon buttons + overflow menu, sticky first column |
| UX-A02 | P1 | 10.5 px text on every phone screen | min 12 px |
| UX-A03 | P1 | Order handling needs several screens (list → detail → payment → courier) | quick actions in the list (accept, assign courier, mark paid) |
| UX-A04 | P2 | No bulk actions (stock, price, activate) | multi-select toolbar |
| UX-A05 | P2 | Desktop uses phone layout widened | two-pane list/detail ≥ 1024 px |
| UX-A06 | P2 | Settings is long and mixed (store, payments, about, updates, integrations) | grouped settings with search |
| UX-A07 | P2 | Courier screen: large buttons exist; add navigation hand-off and offline queue | Phase 07 |
| UX-A08 | P3 | Keyboard shortcuts / Enter-to-save on desktop forms | Phase 04 |

## Cross-cutting

Back navigation is handled by `packages/ui/src/back.ts` (Android back) — keep it in every new screen. Loading
skeletons exist for catalogue; extend to admin lists. Animations: keep short (≤ 200 ms) and respect
`prefers-reduced-motion`. Light/dark: admin both, customer yellow/black — every new component must be checked in
both. All UX items are in [IMPROVEMENT_BACKLOG.md](IMPROVEMENT_BACKLOG.md); Phase 01 changed no UI.

## Phase 03 result (2026-12-13)

Same 87-screen audit before/after: text < 11 px 56 → 0; tap targets < 40 px 50 → 15; strict 48 px audit
(`AUDIT_TAP=48 AUDIT_RAILS_OK=1`) 158 → 29 findings, the rest being a screen-reader-only label, an off-screen carousel
slide and the required map attribution links (CX-004). UX-C01–C06, C09 done; C07, C08, C11 partial — statuses in
[IMPROVEMENT_BACKLOG.md](IMPROVEMENT_BACKLOG.md). Screens before/after: [evidence/phase03/](evidence/phase03/).
