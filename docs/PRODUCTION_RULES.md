# Fayz Market — production rules (single source of truth)

Adopted 2026-12-07 from the owner's "V1.2.4 Production Recovery & Continuous Development Protocol". AGENTS.md and
CLAUDE.md point here; other docs link here instead of repeating these rules.

## 1. Version lock

- Owner-approved V2 release target is **V2.0.0** (`versionName 2.0.0`, root `package.json` `2.0.0`, `BUILD.version` in
  `apps/api/src/build-info.ts`). Bug fixes, UI changes, features, API changes, migrations, security and performance
  work do **not** change it. Changing the release target needs the owner's explicit permission.
- Internal tracking uses the Git commit SHA, Worker deployment/version ID, build time (all in `GET /health`) and the
  Android `versionCode`, which is raised for every distributed Android build (V2 candidate 19; customer targets API 36).

## 2. Production first

- A backend task is finished only when it is **live and verified in production**:
  code → tests → commit → push `main` → Workers Builds deploy (gated) → `verify-production.mjs` → evidence.
- Tested, non-destructive backend changes do not wait for the owner's phone test. Untested or data-risky changes
  never go to production.
- Agents need the owner's explicit approval in the current conversation for: `git push`, a deploy, a production
  database change, secrets, DNS, real payments/refunds, messages to real people. A standing task brief from the
  owner that orders a deploy counts as that approval for that task only.

## 3. Production infrastructure (never replace without a reason the owner approved)

| Resource | Value |
|---|---|
| Cloudflare account | `8c9b943ebbbb7bcff4386e624c4482ca` (the only authorized account — check `wrangler whoami`) |
| Worker | `fayz-market-api` → https://fayz-market-api.ilyosbeksalayev240.workers.dev |
| D1 | `fayz-market` `89f6ea76-65dd-43ea-a574-6dc17aed1ddd` |
| R2 | `fayz-market-images` |
| Durable Object | `OrderHub` (binding `HUB`, migration tag `v1-order-hub`) |
| Secrets (names only) | `BOOTSTRAP_SECRET`, `INTEGRATIONS_MASTER_KEY`, `FCM_SERVICE_ACCOUNT`, `WEB_PUSH_VAPID_JWK` (never printed, never on disk) |
| Static assets | Admin PWA `build/pwa` → `/admin-app/` (built by the deploy gate; same Worker) |
| Android app IDs / signing | unchanged since 1.2.0; signing key never rotated or committed |
| Firebase | owner's existing project; config files git-ignored (`/google-services.json`, `/FayzMarket secrets/`) |
| Staging | separate `apps/api/wrangler.staging.toml` resources only — never production IDs |

Never create a new production database, Worker or bucket. Never deploy from another account.

## 4. Data (details: [DATABASE_POLICY.md](DATABASE_POLICY.md))

Zero data loss. No reset, DROP, TRUNCATE, uncontrolled DELETE/UPDATE, demo seed, credential re-seed, or editing an
applied migration. Additive, backward-compatible migrations only, with a restore point and before/after counts.

## 5. Authentication and sessions

- Admin accounts and password hashes are never recreated by builds, deploys or migrations. Credentials are never
  hard-coded, printed, committed or written to reports. A forgotten password is reset through the owner flow
  (`/admin/users` by an owner, or `/admin/password` by the user), never by deleting the account.
- Sessions are random tokens stored as SHA-256 in D1 (`sessions`, 7 days); deploys do not sign anyone out. There is
  no JWT secret to rotate. Do not add per-deploy secrets that would invalidate sessions.

## 6. Clients

- Customer and Admin apps always talk to the production API; server-driven data (brand, banners, store, checkout
  rules, prices, delivery fees, feature flags, maintenance notice) comes from the API (`/storefront`, settings).
- Remote configuration is **data only**. Never download executable code or bypass Google Play policy. Native changes
  ship as a new APK/AAB (versionCode + 1, versionName stays 2.0.0).
- Backward compatibility: never remove an endpoint or break a response shape that a shipped APK uses; add fields.

## 7. Security and cost

Cloudflare-first; no external database; no new paid service, subscription or API without the owner's OK. Secrets,
service accounts, keystores and tokens never enter Git (the repository is **public**). Server-side role checks on
every admin route. Never print secrets or personal data in logs or reports.

## 8. QA honesty

Run the relevant regression for every change (see CODE_ROADMAP "Tests"). Production checks are read-only: no fake
orders, no test pushes to real customers. Never write PASS for a check that was not executed; emulator results are
labelled EMULATOR, and real-device or external-service items stay NOT TESTED until really tested.

## 9. Agent working rules

Start-of-task protocol and token economy: [AGENTS.md](../AGENTS.md). Never rewrite working modules or regenerate
working code; keep patches minimal; reuse existing scripts and tests.

## 10. Release folders (permanent)

- `dist/` contains **only finished installers**, exactly:
  `dist/Android/FayzMarket-Customer-v2.0.0.apk`, `dist/Android/FayzMarket-Admin-v2.0.0.apk`,
  `dist/iPhone/FayzMarket-Customer-v2.0.0.ipa`, `dist/iPhone/FayzMarket-Admin-v2.0.0.ipa` (only signed, installable IPAs),
  `dist/Windows/FayzMarket-Admin-v2.0.0.exe`, `dist/macOS/FayzMarket-Admin-v2.0.0.dmg`. One file per app and platform:
  a successful new build replaces the old one; a failed build never removes the working installer.
- Everything else goes to the git-ignored `artifacts/`: `archives/` (xcarchive, worker bundles), `store/` (AAB),
  `metadata/` (BUILD_MANIFEST.json, SHA256SUMS.txt), `reports/` (logs, test reports). Simulator/device builds and
  temporary files stay in `build/`. Database backups and credential notes live outside the repository in
  `~/FayzMarket-Private/` (never in Git, never in iCloud Documents). Nothing technical is deleted outright —
  superseded items go to the Trash.
- Build scripts follow this: `scripts/build-apks.sh`, `scripts/build-ios.sh`, `scripts/package-desktop.sh`,
  `scripts/release/build-manifest.mjs`.

## 11. Single `main` branch (permanent, owner decision 2026-12-13)

- `main` is the only permanent branch: GitHub default branch, development branch, production deployment branch and
  source of truth. Do not create a permanent branch per phase or feature.
- Work happens in the local working tree, local commits, isolated local Workers/D1 and the staging Worker
  (`apps/api/wrangler.staging.toml`). Push to `main` only a coherent, tested, production-ready checkpoint — every push
  deploys production.
- A short-lived local branch is allowed while working; it is fast-forwarded into `main` and deleted. Historical work
  is preserved as `archive/*` tags and a private bundle in `~/FayzMarket-Private/git/`, never as branches.
- Never force-push, never rewrite `main` history.

## 12. Android signing keys

- Sideloaded APKs (both apps) are signed with the original key `~/.android/debug.keystore` (certificate SHA-256
  `93f0f845…89851`); the Play AAB with the upload key. Backups: `~/FayzMarket-Private/signing/` (mode 600, verified
  2026-12-13). Never rotate, regenerate or commit them; a different key makes installed apps impossible to update.
  Migration plan: [docs/v2/SIGNING_STRATEGY.md](v2/SIGNING_STRATEGY.md).
