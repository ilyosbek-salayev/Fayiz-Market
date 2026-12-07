# Project state

Update only the lines that change. Last verified: **2026-12-07** (Asia/Tashkent 17:00).

## Live

| Item | State |
|---|---|
| User-facing version | **1.2.4** (version lock — [PRODUCTION_RULES.md](PRODUCTION_RULES.md)) |
| Git | `main` = `origin/main`; recovery commit `aa33858` |
| Production Worker | `fayz-market-api`; `GET /health` shows the exact commit/deployment. 2026-12-07: Workers Builds deployed `aa33858` as version `7155697e` (11:57:30Z); previous `f2c21419` (manual), `4f030d8e` (rollback floor) |
| Production D1 | `fayz-market`, migrations **0001–0010** applied (0010 on 2026-12-07 11:45Z) |
| R2 | `fayz-market-images` — untouched |
| Durable Object | `OrderHub` live since Worker `4f030d8e` (2026-11-30) |
| Secrets | `BOOTSTRAP_SECRET`, `INTEGRATIONS_MASTER_KEY` (FCM_SERVICE_ACCOUNT **not** set in production) |
| Deploy pipeline | push `main` → Workers Builds → `predeploy.mjs` gate → deploy; GitHub Actions verify + production-verify ([DEPLOYMENT.md](DEPLOYMENT.md)) |
| Android | 1.2.4 / versionCode 11 release APKs built 2026-11-30 (dist/apk, not distributed); staging FCM test APKs 2026-12-04 |
| Desktop | 1.2.4 DMG (ad-hoc, Gatekeeper-rejected) / EXE (unsigned) built 2026-11-30 |

## Admin authentication (2026-12-07 diagnosis)

- Accounts preserved: 1 owner (active), 2 couriers (1 active); emails normalized; PBKDF2 hashes intact; no account
  was recreated or reset.
- Root cause of "admin cannot work after login": 1.2.4 code ran without migration 0010 (fixed, see CHANGELOG).
- Also seen in `login_attempts`: 4 wrong-password attempts on the owner email (2026-11-27) and sign-in attempts with
  emails that are not registered (2026-11-26, 2026-12-05). A wrong email or password correctly returns 401; after 5
  misses the email is locked for 15 minutes.
- 2026-12-07 ~12:13Z the owner signed in on the phone and opened orders: owner reported "works"; production shows a new
  owner session and the first `order_views` row (the 0010 path in real use).
- Gap: there is no self-service recovery when the **only owner** forgets the password (owners reset others via
  `/admin/users/:id/password`). Recovery = owner-approved one-off hash update prepared locally, never printed.

## Open / blocked

| Item | Status | Needs |
|---|---|---|
| Owner sign-in on the real phone after the fix | PASS (owner, 2026-12-07) | — |
| Workers Builds token D1 permission | without it pending migrations stop the build (safe) | owner: add D1:Edit (optional) |
| Auto-rollback in GitHub Actions | disabled until repo secret `CLOUDFLARE_API_TOKEN` exists | owner (optional) |
| Production FCM (admin push when app closed) | BLOCKED — no `FCM_SERVICE_ACCOUNT` in production; staging verified on emulator | owner approval + secret |
| Clients reading `features` / `maintenance` | server side only; apps ignore them until the next APK | next native build |
| Samsung A17 acceptance of 1.2.4, Windows runtime | NOT TESTED | owner, docs/v1/V124_OWNER_ACCEPTANCE.md |
| Orders 9/10 payment status | delivered/pending; no payment evidence; not changed | owner's cash/terminal evidence |
| Signing for distribution (Android debug cert, macOS, Windows) | decision pending | owner |
