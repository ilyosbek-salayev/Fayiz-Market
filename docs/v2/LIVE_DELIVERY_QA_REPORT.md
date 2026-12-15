# Live delivery QA report (V2.0 Phase 07 acceptance, 2026-12-15)

Labels: PASS = executed and passed · PARTIAL · BLOCKED = could not be executed (missing phone / SDK / staging
component) · NOT TESTED · EMULATION = headless browser with simulated GPS. During acceptance no assertion was removed
from `phase07-verify.mjs`; two became **stricter** (exact close codes; OFFLINE required) and exposed two real bugs. In
`phase07-ui.mjs` two checks could not fail (marker presence accepted any map canvas; «recenter» was `check(true)`), so
its earlier 26/26 really proved 24; they were replaced by measured checks after a screenshot review found bug A3.
The staging script itself had two mistakes that were corrected (small `seq` after a time-based background `seq`; the
dispatcher check ran after a background fix). Earlier, during development, the product flood limit was raised from 40
to 60 messages/min (1 Hz GPS) and test pacing was corrected.

Code under test: local commits `64c2944` → `9111932` → `cd35dc9` → `5cc3fd4` → `50ab3d6` on top of `38e61ce` (not
pushed). Staging Worker `fayz-market-api-staging` version `d7be954a` (commit `50ab3d6`), D1 `fayz-market-staging`, R2
`fayz-market-images-staging`. Production untouched (read-only check: `38e61ce`, deployment `20a86306`, HEALTHY, map
and navigation off, `/live/*` 404).

## 1. Old 7 failures (handoff 19:05)

25/25 positions delivered · event seq increasing · 4408 replace · 4409 reassignment · cancellation cleanup · 4401
sign-out · handover closes every socket — all 7 assertions are still in `scripts/v1/phase07-verify.mjs` and PASS.
Their local "CLOSING" allowance was removed: they now require the exact code.

## 2. Repeated isolated runs

`phase07-verify.mjs` on a fresh isolated Worker each time: before the acceptance fixes 71/71 ×3; on the final code
see §6.

## 3. Bugs found during acceptance (fixed, re-verified)

| # | Found by | Root cause | Fix |
|---|---|---|---|
| A1 | staging close codes 4409/4401/4410 not observed | a close started from an RPC call reaches the client as a close frame (client CLOSING) but the TCP close does not complete within 8 s on staging; a close started inside `fetch()` (4408) completed in the first run but not in the last one, so the RPC/fetch difference is not a proven explanation. Platform-level cause not fully determined | `closeWith()`: explicit `{type:'CLOSE', code}` message before every server close; courier and customer clients stop and never reconnect on it; tests require exact codes (`9111932`) |
| A2 | staging M11 + tightened local check | `freshness()` used the connection state only for stale data → a customer reconnecting seconds after the courier dropped got LIVE while connected customers had OFFLINE | snapshot/summary OFFLINE when no open publisher and no recent background fix (`5cc3fd4`; `cd35dc9` also counts only OPEN sockets) |
| A3 | screenshot review (no test caught it) | every live update without a refit called `jumpTo(first marker)` = the destination: the courier left the visible map ≈ 1 s after opening and «Markazlash» was undone by the next update (reproduced: courier at x = 923 in a 341 px map) | camera rule `packages/ui/src/map-camera.ts` (fit on first draw / refit, otherwise keep), 4 unit tests; also no arrival clock while the signal is lost, courier in the legend, no recenter button over the map fallback (`50ab3d6`) |
| — | regression `v124-ui` 0/1 | environment order: `apps/*/dist` held Android bundles; the suite needs local web bundles | rebuilt with `VITE_API_URL=http://127.0.0.1:8841` → 22/22 (no code change) |

Known limitation (A1): on staging the client's TCP close event did not arrive within the wait for any server-initiated
close (`staging-close-events.json`: null for 4408/4409/4401/4410 in the last run); «close code observed» in the staging
log therefore means the CLOSE message, not the TCP close event; the code arrives through the CLOSE
message and the client closes itself. To be re-checked on a phone browser.

## 4. Twelve modules — isolated staging evidence (`scripts/v1/phase07-staging.mjs`, last run 23/23 on `50ab3d6`)

| # | Module | Staging (isolated) | Real phone / field | Overall |
|---|---|---|---|---|
| 1 | Live GPS Engine | PASS — 20/20 fixes over the internet, jump rejected (M1) | BLOCKED (no test phone) | PARTIAL |
| 2 | Live Route Synchronization | PASS — staging graph `2026-12-13-g1` route validated, same version pushed (M2) | BLOCKED | PARTIAL |
| 3 | Dynamic Live ETA | PASS — device ETA interval/remaining relayed with route version (M3); on-device ETA in browser (EMULATION) | BLOCKED (accuracy needs field data) | PARTIAL |
| 4 | Background Location | server `live-fix` PASS (M4) | BLOCKED (Android SDK/APK, phone) | BLOCKED |
| 5 | Delivery Notifications | PASS — staff «kuryer qabul qildi» (M5); de-dup unit PASS | BLOCKED (FCM on a phone) | PARTIAL |
| 6 | Courier Management | PASS — availability visible (M6) | n/a | PASS (staging) |
| 7 | Dispatcher Engine | PASS — live summary (M7); UI local PASS | n/a | PASS (staging) |
| 8 | Multi-Stop Delivery | PASS — stop order + other-stop privacy (M8) | BLOCKED (field) | PARTIAL (no optimisation / queued ETA by design) |
| 9 | Entrance Intelligence | BLOCKED — no server-side component to observe on staging; V1 rules are client/Phase 06 (walking last leg, barrier snapping) tested locally (EMULATION) | BLOCKED (real entrances, OSM entrances 0.93 %) | BLOCKED (implementation PARTIAL) |
| 10 | ETA Calibration | PASS — aggregation, 1 sample not reliable (M10) | BLOCKED (no field data) | PARTIAL |
| 11 | Offline Recovery | PASS — SIGNAL_STALE, reconnect SNAPSHOT OFFLINE + route v1, courier ACK restores seq (M11) | BLOCKED (airplane mode on a phone) | PARTIAL |
| 12 | Security & Resource Optimization | PASS — cross-order/no-auth/courier→dispatcher/foreign courier refused (M12); exact close codes; no ticket after end | n/a | PASS (staging); quota check in production NOT TESTED |

Staging latency (courier → Cloudflare → customer, both clients on the developer Mac, home internet), seven runs:
p50 107–136 ms, p95 142–1,013 ms (20 samples per run, so p95 is close to the maximum and varies) — within the 5 s
target; not a mobile-network measurement.
First staging run only: the flag read-back after enabling returned not-enabled once (likely read-after-write delay);
not reproduced in six later runs.

Staging clean-up: the script ignores errors while deactivating its accounts; one courier of an earlier run had stayed
active. It was deactivated by hand and re-checked: 0 active `qa-p07-*` accounts. Two older synthetic owners (FCM and load
test, created before Phase 07) are still active on staging and were left unchanged.

## 5. Independence (runtime requests)

Browser suites record every request: 0 requests outside the test origin in phase05/06/07 UI; no `/store/route`, no
legacy `/route`, no Google/ORS/Mapbox/Yandex calls in independent mode; route to store computed on the device.
Remaining external dependencies of the **application** (not of navigation/tracking): FCM + Google OAuth (push), Web
Push, Telegram, Eskiz SMS, Resend email, Payme/Click, external map apps the user opens (Google Maps link),
OpenFreeMap/Google only in legacy mode (flags off), OSM data download at build time, Cloudflare platform.

## 6. Final results by commit

| Commit | Executed | Result |
|---|---|---|
| `64c2944` | full regression: typecheck, unit, 12 API suites, integration, 15 UI suites | all PASS (218 unit; `v124-ui` after a rebuild; `phase04-ui` 51 includes 1 line «skipped — NOT RUN», the 2-minute stale wait) |
| `5cc3fd4` | typecheck, unit 218, `phase07-verify` ×3, `phase07-ui`, `phase06-ui` | 71/71 ×3 · 26/26 (24 meaningful) · 31/31 |
| `50ab3d6` (final) | typecheck, unit 222, `phase07-verify` ×3, 11 other API suites, integration, staging | 71/71 ×3 · 579/579 · 38/38 · staging 23/23 |
| `50ab3d6` (final) | tracking map by hand in the Claude desktop browser, 375 px, isolated Worker, simulated courier | PASS: both markers visible in 8/8 samples over 12 s, pan kept during updates, recenter, OFFLINE card, recovery, no external request; store map and address picker open |
| `97c1af2` (same app code as `50ab3d6`; test-only change) | all 15 UI suites in a **visible** Chrome window, new temporary profile per suite (simulated GPS) | 583 PASS · 0 FAIL · 0 BLOCKED after two reruns (below) |

**UI run of 2026-12-16 (owner-approved visible window).** Headless Chrome is ended by macOS after about 30 s (`loginwindow …
not allowed to run background processes`), also with a blank page; the setting was not changed. Visible windows were
never closed from outside (every exit «closed by the suite», up to 201 s). Suite files and assertions were not changed
for this; only the launch mode was.

- New measured checks in `phase07-ui` (31): route to store (both markers visible, map stays after a pan) and address
  picker (GPS under the pin, a pan picks another point, no jump back). With the old camera behaviour put back on
  purpose the suite fails in exactly three places (28/3), so the checks do detect bug A3.
- First pass: 13 suites PASS, 2 FAIL, both caused by the run set-up and PASS when repeated. `real-device-fixes-ui` 0/1:
  `apps/*/dist` still held the `v124-ui` bundle pointing at port 8841 → 100/100 with the build its header asks for.
  `v1-storefront-ui` 77/78: a visible Chrome shows a permission prompt where headless refuses → 78/78 with the
  ungranted location explicitly «denied», the state the test is about.
- `phase04-ui` ran in full, including the 2-minute stale wait that earlier runs skipped.

Logs: `artifacts/reports/phase07/regression/`, `final/`, `final-50ab3d6/`, `ui-visible-97c1af2/`, `phase07-staging-50ab3d6.txt` (git-ignored).
