# Moving production to the client's Cloudflare account — plan

Status: **prepared and rehearsed, not executed.** The cutover needs (1) the client's account access as below and
(2) the owner's explicit go-ahead in the conversation (PRODUCTION_RULES §2/§3). Nothing in the current account is
deleted until the new system has been verified for at least 14 days.

## 1. Inventory (Fayz Market only — other projects in the account are not touched)

| Resource | Current | Moves how |
|---|---|---|
| Worker | `fayz-market-api` (workers.dev) | deploy the same commit in the new account (Workers Builds connected to the client's GitHub access or `wrangler deploy`) |
| D1 | `fayz-market` 89f6ea76…, 37 tables, ~400 kB, migrations 0001–0011 | SQL export → import (§3); migration history table travels with the data |
| R2 | `fayz-market-images` (3 referenced objects on 2026-12-09) | download by key from the DB (export-source.sh) → `wrangler r2 object put` in the new bucket, SHA-256 compared |
| Durable Object | `OrderHub` (tag `v1-order-hub`) | **no persistent state** (only live WebSockets); recreated by the first deploy; dashboards reconnect |
| Secrets | `BOOTSTRAP_SECRET`, `INTEGRATIONS_MASTER_KEY`, `FCM_SERVICE_ACCOUNT`, `WEB_PUSH_VAPID_JWK` | set again with `wrangler secret put` from the owner's private copies. **`INTEGRATIONS_MASTER_KEY` and `WEB_PUSH_VAPID_JWK` must be the same values** (else stored integration credentials cannot be decrypted and every Admin PWA must re-subscribe) |
| Vars | `ENVIRONMENT`, `APP_ORIGIN`, `PUBLIC_BASE_URL` | new origin (§4) |
| Static assets | `build/pwa` (Customer `/app/`, Admin `/admin-app/`) | built by the deploy gate |
| Firebase FCM | owner's Firebase project | unchanged (not Cloudflare) |
| Web Push subscriptions | rows in D1 `push_tokens` | move with D1; valid only if the PWA origin stays the same (§4) |
| CI/CD | Workers Builds + GitHub Actions (`CLOUDFLARE_API_TOKEN` optional) | reconnect in the new account; update `account_id` in `/wrangler.toml`, `apps/api/wrangler.toml` (deploy-config test keeps them in sync) |
| Monitoring | `GET /health`, `verify-production.mjs`, Workers logs | same scripts with the new URL |
| Backups | `~/FayzMarket-Private/` (outside Git/iCloud) | the client should keep its own copy |

## 2. Access the client gives (no passwords, no full personal access)

- Invite the developer as an **account member** with roles *Workers Admin*, *D1 Admin*, *R2 Admin* (Cloudflare
  dashboard → Manage account → Members) — or an **API token** scoped to that account only: Account · Workers Scripts:
  Edit, Account · D1: Edit, Account · Workers R2 Storage: Edit, Account · Account Settings: Read, and Zone · DNS: Edit
  + Zone · Workers Routes: Edit only for the shop's domain. Token expiry ≤ 30 days, IP filter optional.
- The client keeps ownership, billing and 2FA; the developer's access is removed after handover.
- Plan: the Free plan is enough at today's size; see [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md) before choosing.

## 3. Zero-data-loss procedure (single writer)

1. **Rehearsal (done 2026-12-09):** `scripts/migrate/export-source.sh` (read-only) →
   `node scripts/migrate/rehearse-import.mjs <snapshot>`: 37/37 tables same counts, integrity ok, no FK orphans,
   admin hashes present. Repeat it on the cutover day.
2. **Prepare the target:** create D1 + R2 + Worker in the new account; deploy the current commit with the new
   `account_id`/database id; set secrets (§1). Do not point any app at it yet.
3. **Write freeze (≈10 min, announced):** Admin → Sozlamalar → maintenance mode on (`maintenance_mode=1` blocks new
   orders in every app; browsing works). Wait until no request is in flight (2 min).
4. **Final snapshot:** `export-source.sh` again (bookmark recorded) → import into the target:
   `wrangler d1 execute <new-db> --remote --file d1.sql` (prepend `PRAGMA defer_foreign_keys = true;`), upload
   `r2/*` with `wrangler r2 object put <bucket>/<key> --file …`.
5. **Verify target:** `rehearse-import.mjs`-style counts against the target (`counts.json` vs target), image
   SHA-256, `GET /health` schema ok, sign-in with an existing admin (hashes moved, nobody re-created).
6. **Switch traffic (§4)**, then maintenance off **on the new system only**. From this moment the old D1 is
   read-only by procedure: its Worker is redeployed as a pure proxy (§4), so there is exactly one writer.
7. **Rollback:** before step 6 — just switch maintenance off on the old system (nothing changed). After step 6 —
   never restore an old backup over the new database (it would drop new orders); instead export the *new* D1 and
   import it back into the old account (same procedure, reversed), with a fresh freeze.
8. Keep the old resources 14+ days, then the owner decides on deletion.

## 4. Stable domain (do this first — it makes the account move invisible to apps)

Problem: every client stores the URL. Android APKs have `https://fayz-market-api.ilyosbeksalayev240.workers.dev`
compiled in; desktop builds too; PWAs are installed on that **origin**; image URLs in D1 contain it; Web Push
subscriptions and PWA localStorage (admin session, cart) belong to that origin. A `workers.dev` name is tied to the
account and cannot move.

Plan (domain must be owned by the client and verified first — e.g. `fayzmarket.uz` is only an example):

1. Client adds the domain zone to *their* Cloudflare account. Custom domains on the Worker: `api.<domain>` (API +
   images), `app.<domain>` (Customer PWA), `admin.<domain>` (Admin PWA). HTTPS certificates are automatic.
2. New builds (APK versionCode+1, desktop) use `https://api.<domain>`; `/storefront` keeps everything else dynamic.
3. **Old URL keeps working:** the old `workers.dev` Worker becomes a small proxy that forwards every request
   (method, headers, body, WebSocket upgrade) to `https://api.<domain>` — installed APKs and desktops keep working
   with no reinstall. Cost: one extra Worker request per call; keep it until analytics shows no old versions.
4. CORS/CSP: `APP_ORIGIN` = new app origin; CSP `connect-src` already allows `https:`/`wss:`; image URLs stored in D1
   with the old host keep loading through the proxy; a one-time, owner-approved `UPDATE … SET image_url=replace(…)`
   can rewrite them later (data change → DATABASE_POLICY approval).
5. **PWA origin change is visible to users:** an installed iPhone PWA is bound to its origin. Moving from
   `…workers.dev/app/` to `app.<domain>` means: add the new icon to the Home Screen once, sign in again, allow
   notifications again (Admin), cart/addresses start empty. Orders are on the server and stay. Mitigation: keep the
   old PWA working via the proxy and show a one-time banner «Yangi manzilga oʻting».
6. Cookies: none are used (tokens in storage + Authorization header), so no cookie-domain migration.

## 5. Owner/client actions needed

- Client: create/choose the Cloudflare account, invite the developer (§2), buy/own the domain (no purchase by us).
- Owner: provide the private copies of the four secrets; approve the cutover date and the maintenance window.
