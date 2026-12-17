# Phase 15 preparation — final acceptance on real devices and services

Local part done: [PHASE_15_REPORT.md](PHASE_15_REPORT.md). OPS-003 is closed. The items below that need devices, services or a permission are still open.

## Carried over, cannot be proved on this Mac

| Item | Needs |
|---|---|
| Courier GPS with the screen locked, app in the background, battery; `LiveSendRule` (posts stop while the app is open, start when it is not) | a real Android phone, new Admin APK (versionCode + 1) |
| Push on Android and iPhone, installed PWA on a real iPhone | real phones |
| Final Windows `.exe` and macOS `.dmg` | a Windows PC; signing decision |
| Real SMS, Payme, Click | contracts, keys, fiscal decision ([PHASE_13_ACTIVATION_CHECKLIST.md](PHASE_13_ACTIVATION_CHECKLIST.md)) |
| Old admin apps must be updated before `admin_2fa` is switched on | the owner |
| QA-002, QA-003 | cause still unknown, keep watching |
| OPS-003 (P1) | `wrangler deploy --dry-run`, or any Wrangler command that picks up the root config, starts the production deploy build from this Mac. Seen again in Phase 14; nothing ran. Fix before the first deploy of V2.0 |

## One staging run, if the owner allows it

Purpose: the four numbers a local Worker cannot give — billed `rows_read`/`rows_written`, Worker CPU (`cpu-probe.mjs`), Durable Object
duration (dashboard), whether the Rate Limiting binding refuses (CF-008).

| Question | Proposal |
|---|---|
| Isolation | `fayz-market-api-staging`, D1 `fayz-market-staging`, R2 `fayz-market-images-staging`, its own OrderHub. The daily allowance is still shared with production: it belongs to the account. A second free account removes that (CF-001, owner) |
| Before | deploy the code and migrations 0012–0017 to staging, synthetic shop of 500 goods and 3 000 orders |
| Load limit | 5 000 requests, 1 M rows read, 20 000 rows written (the synthetic shop included), 1 000 Durable Object requests, 10 callers at once, after 00:00 UTC, once |
| Stop | `cf-usage.mjs` shows 20 % of any daily limit, the first error 1027/1102, or 30 minutes |
| Not allowed | production addresses, real customers' data, switching flags on in production, paid plan |

## Owner decisions

1. Workers Paid ($5 a month): when. Phase 14 proposes: before ≈ 700 active customers a day, or on the day the flags go on for everybody.
2. Warning thresholds 70 % / 90 % of a daily limit: proposed, not approved.
3. Who looks at Cloudflare → Workers & Pages → Metrics and how often (CF-007), or a read-only Analytics token.
4. Staging run: yes or no; second free account: yes or no.
