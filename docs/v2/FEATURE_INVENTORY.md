# Feature inventory — baseline before V2.0 (2026-12-13)

Use this before implementing anything: if a feature is listed in A or B, extend it, do not rebuild it.
Status details per subsystem: [CODE_ARCHITECTURE.md](CODE_ARCHITECTURE.md).

## A. Working (code + tests + production evidence)

Catalogue (categories, products, variants with options/swatches, images in R2, sold-out state, search, sort);
cart; idempotent guest checkout with server-side price/stock checks; delivery or pickup; delivery fee and pending
fee; payment ledger (cash, card terminal, bank transfer) with staff confirmation; order lifecycle and events; admin
dashboard with realtime refresh and sync badges; courier role (deliveries, status machine, last location); store
location map and checkout pin (MapLibre + OpenFreeMap); reviews and courier ratings; server-driven storefront
(brand, banners, texts, theme default, features, maintenance, About us); admin users and roles (owner, manager,
courier), password change, audit log; business analytics with opt-out; customer account deletion, privacy page;
Android Admin update notice + signed APK download; Customer and Admin PWAs (iPhone); integrations screen with
encrypted secrets; health endpoint with build identity; gated deploy with migration safety.

## B. Working but needs improvement

| Feature | Improvement | Backlog |
|---|---|---|
| Search | `LIKE` on name/description, no ranking, no typo tolerance, wildcards unescaped | SRCH-001 (Phase 12) |
| Filters | category + sort only; no price/attribute filters | UX-C05 (Phase 03) |
| Order tracking (customer) | polling of last courier position; no ETA | LIVE-001 (Phase 07) |
| Small-screen layout (360 px) | clipped labels, 24 px banner dots, tiny sort control | UX-C01..C04 |
| Admin product table | action labels clipped at 1024–1280 px | UX-A01 |
| Desktop apps | unsigned, no auto-update | REL-002 |
| Rate limiting | D1-backed counters (each hit = 1 write) | CF-003 |

## Phase 03 additions (2026-12-13)

Customer app: uz/ru language, sort/filter sheets (price range, in stock), active-filter chips, search history and
local suggestions, infinite loading, scroll restoration, favourites, photo viewer with zoom, quantity picker, cart
undo, offline catalogue cache + offline order guard, saved-address chips in checkout, order detail with status
timeline, repeat order, active-order card on home, device notice history, support call entry, 48 px controls.
Not done on purpose: subcategories (schema, CX-001), popular-by-sales (CX-002), live ETA (Phase 07), promotions
(Phase 08; UI slot only, disabled).

## C. Partially implemented

Customer accounts (OTP/Telegram need providers; 0 customers so far); Payme/Click (not enabled, never run
against a real provider); routing (no ORS/Google key configured); Android push (device receipt not tested); Web Push
(real iPhone not tested); Play In-App Updates (only once on Play); iOS native targets (unsigned); discount field
Promotion engine, promo codes and points: built locally in Phase 08, flags off ([PHASE_08_REPORT.md](PHASE_08_REPORT.md)); inventory UI: Phase 10, flag off.

## D. Missing for V2.0

Russian localization; CRM (built locally in Phase 09, flag off — [PHASE_09_REPORT.md](PHASE_09_REPORT.md)); advanced inventory (built locally in Phase 10, flag off — [PHASE_10_REPORT.md](PHASE_10_REPORT.md)); money report (built locally in Phase 11, flag off — [PHASE_11_REPORT.md](PHASE_11_REPORT.md)); ranked search, customer messages, notification centre (built locally in Phase 12, flags off — [PHASE_12_REPORT.md](PHASE_12_REPORT.md)); staff two-step sign-in, safer SMS codes, Payme/Click checks (built locally in Phase 13, flags off — [PHASE_13_REPORT.md](PHASE_13_REPORT.md))
(suppliers, purchase orders, low-stock alerts); finance reports (cash reconciliation, exports); own routing/navigation
engine; offline map packs; live GPS streaming with ETA; full-text search and recommendations; notification center;
owner self-service account recovery / 2FA; staff permissions finer than three roles; automated quota telemetry.

## E. Confirmed bugs

| ID | Bug | Evidence |
|---|---|---|
| BUG-001 | Labels cut off without ellipsis on 360 px (catalog search/sort, admin "Mahsulot qoʻshish") | `docs/v1/evidence/v1.2.4/ui-audit/findings.txt` (28 entries) |
| BUG-002 | Product table action buttons clipped (Tahrirlash/Qoldiq/Oʻchirish) at 1024–1280 px | same file |
| BUG-003 | Search treats `%`/`_` as wildcards | `apps/api/src/index.ts` `/products` |

No functional bug reproduced in the API suites (0 failures).

## F. Technical debt

Very long single-line functions in `index.ts`/`main.tsx` (hard to review); `index.ts` still mixes routing and
business logic; dead `apps/mobile` (with tracked `debug.keystore`); many historical doc folders (`docs/v1*`,
`docs/codex-audit`, `docs/deployment`) that overlap; build-tool advisories (electron-builder, wrangler/miniflare);
staging deployed by hand (commit `local`); evidence files rewritten on every QA run.

## G. Security risks — see [SECURITY_AUDIT.md](SECURITY_AUDIT.md)

## H. External dependencies — see [EXTERNAL_DEPENDENCIES.md](EXTERNAL_DEPENDENCIES.md)
