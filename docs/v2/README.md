# Fayz Market V2.0 — development documentation

V2.0 is a development **program**, not a version number: the user-facing version stays **1.2.4** until the owner
approves a change ([PRODUCTION_RULES.md §1](../PRODUCTION_RULES.md)). The binding rules stay in
[PRODUCTION_RULES.md](../PRODUCTION_RULES.md); these files link to the existing top-level docs instead of copying them.

| File | Purpose |
|---|---|
| [MASTER_ROADMAP.md](MASTER_ROADMAP.md) | 15 phases, scope and order |
| [PHASE_01_REPORT.md](PHASE_01_REPORT.md) | Phase 01 result (Uzbek, owner-facing) |
| [PROJECT_BASELINE.md](PROJECT_BASELINE.md) | Git/Worker/D1 fingerprints at the start of V2.0 |
| [CODE_ARCHITECTURE.md](CODE_ARCHITECTURE.md) | Subsystems, real paths, implementation status |
| [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) | Working / partial / missing features, bugs, debt |
| [DATABASE_INVENTORY.md](DATABASE_INVENTORY.md) | Schema, migrations, row counts, integrity |
| [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md) | Backups, restore rehearsal, rollback |
| [CLOUDFLARE_RESOURCE_AUDIT.md](CLOUDFLARE_RESOURCE_AUDIT.md) | Resources, Free-plan limits, usage, risks |
| [RESOURCE_MODEL.md](RESOURCE_MODEL.md) | Phase 14: official allowances and prices, five scenarios, when Free ends, what Paid costs |
| [PHASE_15_REPORT.md](PHASE_15_REPORT.md) · [ACCEPTANCE.md](ACCEPTANCE.md) · [DEVICE_TEST_TABLE.md](DEVICE_TEST_TABLE.md) | Release candidate, acceptance list, device tests with steps for the owner |
| [PUSH_READINESS.md](PUSH_READINESS.md) | Samsung A17 results, what blocks the push, approval points, checks after the push |
| [RELEASE_AND_ROLLBACK_PLAN.md](RELEASE_AND_ROLLBACK_PLAN.md) · [OWNER_GUIDE.md](OWNER_GUIDE.md) | Order of the first V2.0 release and the way back; short guide for the shop owner |
| [CONTINUOUS_DEPLOYMENT.md](CONTINUOUS_DEPLOYMENT.md) | Push → deploy → verify, staging-first workflow |
| [UPDATE_ARCHITECTURE.md](UPDATE_ARCHITECTURE.md) | What reaches installed apps without a native build |
| [EXTERNAL_DEPENDENCIES.md](EXTERNAL_DEPENDENCIES.md) | Providers, libraries, licences, legal notes |
| [SECURITY_AUDIT.md](SECURITY_AUDIT.md) | Findings with severity and remediation |
| [UX_AUDIT.md](UX_AUDIT.md) | Usability findings for Phases 03/04 |
| [TEST_BASELINE.md](TEST_BASELINE.md) | Test commands and Phase 01 results |
| [IMPROVEMENT_BACKLOG.md](IMPROVEMENT_BACKLOG.md) | Structured backlog (IDs, priority, phase) |
| [DEVELOPMENT_RULES.md](DEVELOPMENT_RULES.md) | V2.0 working rules (links to PRODUCTION_RULES) |
| [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md) | Phase status table |
| [PHASE_02_PREPARATION.md](PHASE_02_PREPARATION.md) | Requirements and entry criteria for Phase 02 |
| [SIGNING_STRATEGY.md](SIGNING_STRATEGY.md) | Android keys, backups, future signing migration |
| [SECURITY_FOUNDATIONS.md](SECURITY_FOUNDATIONS.md) | Recovery, 2FA, sessions, RBAC, audit design (Phase 13 basis) |
| [PHASE_02_REPORT.md](PHASE_02_REPORT.md) | Phase 02 result (Uzbek) |
| [PHASE_03_PREPARATION.md](PHASE_03_PREPARATION.md) | Requirements for Phase 03 |
| [PHASE_03_REPORT.md](PHASE_03_REPORT.md) | Phase 03 result (Uzbek) |
| [PHASE_04_PREPARATION.md](PHASE_04_PREPARATION.md) | Requirements for Phase 04 |

Project-local agent skills: `.claude/skills/fayz-*/SKILL.md` (load only the ones a task needs).
