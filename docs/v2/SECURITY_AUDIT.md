# Security audit — Phase 01 (2026-12-13)

Method: code reading of `apps/api/src`, configs and build scripts; `git grep` secret-pattern scan of all 1 090
tracked files; `npm audit`; read-only production checks. No destructive or live attack testing. Earlier reports:
`docs/codex-audit/SECURITY_REPORT.md`, `docs/v1-expansion/AUTH_SECURITY.md`.

**No critical vulnerability confirmed.** CONFIRMED = seen in code/config; UNVERIFIED = plausible, not proven.

## Controls verified (working)

- Admin sessions: 256-bit random tokens, only SHA-256 stored, 7-day expiry, `active=1` check, logout deletes session
  and its push tokens. PBKDF2-SHA-256 100 000 iterations, per-user salt, constant-time compare, dummy hash for unknown
  emails (no user enumeration by timing).
- Brute force: 5 wrong passwords per email / 15 min, 30 per IP / 15 min; OTP limits per phone/email/IP.
- RBAC: every `/admin/*` route is registered after `requireAdmin` + `confineCourier` (only `/admin/login`,
  `/admin/bootstrap` (secret + only while no admin exists) and `/admin/realtime` (token as subprotocol) come before);
  owner-only checks on users, releases, about, integrations.
- Order ownership: `authorizedOrder` requires either the 64-hex order token (hash compared) or the owning customer
  session.
- SQL: all values bound; every interpolated fragment is a constant or whitelist (sort map, column stamps, table enum).
- Uploads: staff only, MIME whitelist (JPEG/PNG/WebP) + magic-byte check, 5 MB cap, content-hash keys; R2 bucket
  private, served through the Worker.
- Request body limit 64 KB (images 5 MB, logo 1.1 MB); Zod validation on inputs.
- CORS only for `APP_ORIGIN`; admin responses `Cache-Control: no-store`; PWA CSP in `build/pwa/_headers`.
- Payments: Payme HTTP Basic merchant key, Click MD5 signature; card data never reaches the server.
- Integration secrets entered in Admin are encrypted with `INTEGRATIONS_MASTER_KEY`.
- Secret scan: no private keys, Google API keys, Stripe/Resend/GitHub/Slack tokens or service-account JSON in tracked
  files; `google-services.json` and `FayzMarket secrets/` git-ignored; backups outside the repo.
- Runtime dependencies: `npm audit --omit=dev` → 0 vulnerabilities.

## Findings

| ID | Severity | Status | Finding | Affected | Remediation (phase) |
|---|---|---|---|---|---|
| SEC-001 | High (operational) | CONFIRMED | Distributed Android release APKs are signed with the **local debug certificate** (`signingConfig signingConfigs.debug`; customer Play AAB uses the upload key). Losing this Mac's `~/.android/debug.keystore` makes updates of installed APKs impossible; debug keys are not managed as release secrets | `apps/android/*/build.gradle` | **Backup DONE 2026-12-13** (certificate verified, [SIGNING_STRATEGY.md](SIGNING_STRATEGY.md)); remaining: off-machine copy (OPS-002), Play App Signing for the customer app (Phase 13) |
| SEC-002 | Medium | CONFIRMED | `POST /orders` (guest checkout) has no per-IP rate limit; idempotency stops duplicates but not scripted spam that reserves stock, sends staff push notifications and uses D1 writes | `apps/api/src/index.ts` | **DONE Phase 02**: `abuse.ts` — 5 new orders/min per phone, 30/min per IP (in-isolate, slot returned when no order is created) + Workers Rate Limiting bindings 10/60 per location (deployed; enforcement not observed on staging — UNVERIFIED); retries of one checkout counted once; `order-abuse-verify.mjs` 15/15 |
| SEC-003 | Medium | CONFIRMED | Rate limiting is stored in D1: each attempt is a write, so an attack can exhaust the Free 100 k writes/day and take ordering down | `lib.ts` `hit()` | checkout path DONE (no D1 write for rejected orders); login/OTP limiters still D1 — Phase 13/14 **Phase 13 (local):** see [ACCOUNT_SECURITY.md](ACCOUNT_SECURITY.md) |
| SEC-004 | Medium | CONFIRMED | Dev/build tooling advisories: 16 (1 critical `cross-spawn`, high: `wrangler`/`miniflare`, `electron-builder`, `tar`, `ws`) | build machine, CI | **PARTIAL Phase 02**: wrangler 4.166→4.173.1 (miniflare/ws fixed), electron-builder 26.18.0→26.18.1, cross-spawn 7.0.6→7.1.2 (critical fixed): 16 → 12 (0 critical, 7 high, 5 moderate). Remaining all in the electron-builder 26 chain (`app-builder-lib`, `tar` <8, `minimatch`, `glob`); fix only in electron-builder 27 alpha — not adopted for release builds. Exposure: desktop packaging on the owner's Mac only, inputs are our own files + checksum-verified Electron downloads; not in the Worker, APKs or PWAs |
| SEC-005 | Medium | CONFIRMED | Single-owner lockout: no self-service recovery if the only owner forgets the password; no 2FA for owner | admin auth | second owner account (owner action now) + recovery/2FA design — Phase 13 **Phase 13 (local):** see [ACCOUNT_SECURITY.md](ACCOUNT_SECURITY.md) |
| SEC-006 | Low | CONFIRMED | Admin PWA keeps the session token in `localStorage` (readable by any injected script) | `apps/admin/src/pwa.ts` | keep strict CSP; consider shorter PWA sessions — Phase 13 **Phase 13 (local):** see [ACCOUNT_SECURITY.md](ACCOUNT_SECURITY.md) |
| SEC-007 | Low | CONFIRMED | Search uses unescaped `LIKE` wildcards (`%`, `_`) — cost, not injection | `/products` | **DONE Phase 02** (`catalog-public.ts`, `phase02-verify.mjs`) |
| SEC-008 | Low | CONFIRMED | Dead `apps/mobile/android/app/debug.keystore` tracked in the public repo (generic Expo debug key, not used for releases) | `apps/mobile` | remove with the dead folder — Phase 02 |
| SEC-009 | Low | UNVERIFIED | `clientIp()` falls back to `'local'` when `CF-Connecting-IP` is missing; on Cloudflare it is always set | `lib.ts` | none needed in production; keep |
| SEC-010 | Info | UNVERIFIED | Worker CPU 10 ms (Free) vs PBKDF2 100k per login: works in production today, CPU per request not measured | login | **MEASURED 2026-12-13 on staging** (`scripts/ops/cpu-probe.mjs`): failed login 23–38 ms CPU (PBKDF2 100 000), catalogue 1–12 ms; outcome `ok`. Login exceeds the nominal 10 ms Free figure; not weakened (security first). Watch for `exceededCpu` outcomes / Error 1102 — Phase 14 |
| SEC-011 | Info | CONFIRMED | Desktop installers unsigned / ad-hoc → no trustworthy auto-update | `apps/desktop` | owner decision on certificates |
| SEC-012 | Info | CONFIRMED | Automatic rollback disabled (no `CLOUDFLARE_API_TOKEN` repo secret) | CI | owner optional |

Notification authorization: push tokens bound to the admin session (`session_hash`), retired on logout; Web Push
endpoints restricted by an allowlist of push services. Backup security: snapshots outside the repo, dir mode 700,
not encrypted at rest beyond macOS FileVault (owner to confirm FileVault is on).
