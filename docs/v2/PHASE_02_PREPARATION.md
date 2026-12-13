# Phase 02 preparation — Independent Core Architecture

Goal: make the existing system safe to grow (modules, staging parity, quotas, guards) **without changing behaviour
for installed apps**. No UI redesign, no new paid service, version stays 1.2.4.

## Entry criteria

- Owner accepted the Phase 01 report.
- Owner answers (can be "later"): CF-001 (separate free account for staging?), CICD-001 (default branch → `main`),
  SEC-001 (back up debug keystore), OPS-002 (off-machine backup location), approval to push the Phase 01 docs commit.

## Scope (proposed, in order)

| # | Item | Backlog | Notes |
|---|---|---|---|
| 1 | Scripted staging deploy + smoke check, staging commit stamped | CICD-002 | staging = place where every V2.0 change is proven first |
| 2 | Order spam guard on `POST /orders` | SEC-002 | per-IP + per-phone, idempotent retries unaffected |
| 3 | Tooling upgrade (wrangler, electron-builder) | SEC-004 | separate commit, full regression, Workers Builds dry run (`wrangler deploy --dry-run`) |
| 4 | Split `apps/api/src/index.ts` into route modules (catalog, orders, admin-auth, images) | ARCH-001 | pure move; identical tests and response shapes |
| 5 | Domain layer in `packages/shared` for prices/stock/fees used by API and apps | — | foundation for Phases 08/10/11 |
| 6 | Feature-flag helper (server + client) with typed keys and defaults | — | dark launch for Phases 03–13 |
| 7 | Free-plan budget helpers: request/write counters per day (sampled), exposed to owner later | CF-005 (start) | no extra writes per request; sample or DO counter |
| 8 | Remove dead `apps/mobile` | SEC-008 | |
| 9 | Backup routine documented + first scheduled run | OPS-001 | |
| 10 | Evidence output to `artifacts/` by default | CICD-003 | |

## Out of scope for Phase 02

UI changes (03/04), maps/routing (05/06), GPS (07), promotions (08), new providers, iOS/desktop signing.

## Acceptance criteria

All existing suites green (≥ 561 checks), staging deploy + smoke PASS, production deploy only after owner approval
and `verify-production.mjs` 16/16, no migration or an additive one with restore point, installed APK code 11–14
unaffected (shape tests), docs updated (CHANGELOG, QA_CHECKPOINT, PROJECT_STATE, DEVELOPMENT_PROGRESS).

## Skills to load

`fayz-project-architect`, `fayz-cloudflare`, `fayz-database`, `fayz-ci-cd`, `fayz-testing`, `fayz-security`.
