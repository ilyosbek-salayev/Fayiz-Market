---
name: fayz-security
description: Authentication, authorization, secrets, uploads and payment security for Fayz Market — use for any auth or security-sensitive change.
---
# Fayz security

- Findings and controls: `docs/v2/SECURITY_AUDIT.md`. Rules: `docs/PRODUCTION_RULES.md` §5, §7.
- Admin routes: register after `requireAdmin` + `confineCourier`; owner-only checks with `ownerOnly`.
- Sessions: random token, SHA-256 in D1; never JWT secrets that invalidate sessions on deploy.
- SQL: bind every value; interpolate only constants/whitelists.
- Repository is PUBLIC: no secrets, keystores, service accounts, real phone screenshots or backups in Git; refer to
  secrets by name. Do not print personal data in logs or reports.
- Foundations: docs/v2/SECURITY_FOUNDATIONS.md (recovery codes, TOTP in `apps/api/src/totp.ts`, not wired yet).
- Abuse limits without D1 writes: follow `apps/api/src/abuse.ts`.
- No destructive or live attack testing against production.
