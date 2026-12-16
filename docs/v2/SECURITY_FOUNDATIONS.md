# Security foundations (V2.0 Phase 02) — design, nothing enabled in production

**Built locally in Phase 13: [ACCOUNT_SECURITY.md](ACCOUNT_SECURITY.md).** This page is the original design.

Findings: [SECURITY_AUDIT.md](SECURITY_AUDIT.md). Code added in Phase 02 is library-level only; no route, migration
or sign-in change. Implementation is Phase 13, behind the `admin_2fa` feature (registry: `apps/api/src/features.ts`,
`ready: false` → cannot be switched on).

## 1. Owner account recovery (SEC-005)

Never: email/SMS "forgot password" links for staff, deleting/recreating the owner, printing a hash.

| Step | Mechanism | State |
|---|---|---|
| Now (owner action) | create a **second owner** account (Sozlamalar → Xodimlar); either owner can reset the other via `/admin/users/:id/password` | available today |
| Phase 13 | **offline recovery codes**: 10 codes (`newRecoveryCodes()` in `apps/api/src/totp.ts`, 50 bits each), shown once, stored as SHA-256 (`hashRecoveryCode()`), each usable once, use audited and pushed to the other owner | library + tests ready |
| Phase 13 | recovery flow: code + new password → all other sessions revoked → audit `owner.recovered` → rate limit 5/hour per IP and per account | design |
| Emergency | owner-approved one-off hash update prepared locally (PROJECT_STATE), never printed | existing |

## 2. Staff 2FA (TOTP)

- RFC 6238, HMAC-SHA-1, 30 s, 6 digits, ±1 step, replay refused by storing the last accepted step
  (`verifyTotp()`; RFC test vectors pass). Secrets 160-bit base32 (`newTotpSecret()`).
- Storage (Phase 13, additive migration): `admin_mfa(admin_id PK, secret_enc, last_step, enabled_at)`,
  `admin_recovery_codes(admin_id, code_hash, used_at)`; secret encrypted with `INTEGRATIONS_MASTER_KEY` (secrets.ts).
- Login becomes two steps only for accounts that enabled 2FA: password → short-lived challenge token → code. Old
  admin APKs that cannot show the code step keep working for accounts without 2FA; owners are asked to update first.

## 3. Sessions

Existing: random 256-bit tokens, SHA-256 at rest, 7 days, logout revokes push tokens. Phase 13 additions: list and
revoke own sessions ("sign out other devices"), revoke all sessions on password change/recovery, idle timeout for
the Admin PWA (token in localStorage, SEC-006).

## 4. Role-based access

| Area | owner | manager | courier |
|---|---|---|---|
| Staff accounts, releases, about, integrations, feature switches, shop settings, delete category | ✔ | read some | ✘ |
| Products, categories, orders, payments ledger, reports, analytics (if allowed) | ✔ | ✔ | ✘ |
| Own deliveries, own location, own password/notifications | — | — | ✔ (`COURIER_ADMIN_PATHS`, `/courier/*`) |

Rule for new modules: auth middleware → role check in the handler → `requireFeature()`; a flag never grants access.

## 5. Audit log

`audit(db, adminId, action, target, detail)` for every staff write that changes money, stock, staff, settings or
features (`feature.set` added in Phase 02). Never log passwords, tokens, codes, full card or ID numbers; phone
numbers only where the business record needs them.

## 6. Customer data protection

Order access by 64-hex token or owning session; account deletion live; analytics without personal data. Phase 09/13:
consent records, retention per data type (courier GPS: define in Phase 07), export of a customer's own data.

## 7. Input validation and abuse

Zod on every body; 64 KB body limit; checkout guarded by `apps/api/src/abuse.ts` (no D1 writes for rejected
requests). Next: move the remaining D1-backed limiters (login, OTP) to the same pattern (SEC-003).

## 8. Sensitive configuration

Secrets only as Cloudflare secrets or encrypted `integration_secrets`; names listed in `apps/api/src/secrets.ts`;
never in Git (public repository), logs or reports. Signing keys: [SIGNING_STRATEGY.md](SIGNING_STRATEGY.md).
