# Fayz Market — agent instructions (Codex, Claude and any other coding agent)

Fayz Market is a live commercial shop. **Production on Cloudflare is the primary system**; local is for development.
The binding rules live in one place: **[docs/PRODUCTION_RULES.md](docs/PRODUCTION_RULES.md)**. Read it first. Do not copy
its rules into other files — link to it.

## Start of every task (token economy)

1. Read this file and [docs/PRODUCTION_RULES.md](docs/PRODUCTION_RULES.md).
2. Read [docs/PROJECT_STATE.md](docs/PROJECT_STATE.md) — what is live, what is pending, open blockers.
3. Find the module in [docs/CODE_ROADMAP.md](docs/CODE_ROADMAP.md); open only those files.
4. `git status`, `git log -5`, `git diff --stat` — never re-read the whole repository.
5. Make the smallest correct patch; run the tests the roadmap names for that module.
6. Backend change → follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) to production; schema change →
   [docs/DATABASE_POLICY.md](docs/DATABASE_POLICY.md).
7. Update [docs/QA_CHECKPOINT.md](docs/QA_CHECKPOINT.md) (short), [docs/CHANGELOG.md](docs/CHANGELOG.md), and only the
   changed lines of PROJECT_STATE / CODE_ROADMAP.

Skip `node_modules`, `dist`, `build`, `apps/android/*/build`, `apps/desktop/release*`, `apps/mobile` (dead Expo
folder), lockfiles, screenshots, evidence PNGs and large logs unless the task is about them.

## Topic docs (read only when the task needs them)

[ANALYTICS_ARCHITECTURE.md](docs/ANALYTICS_ARCHITECTURE.md) · [ANALYTICS_PRIVACY.md](docs/ANALYTICS_PRIVACY.md) ·
[AUTOMATIC_UPDATES.md](docs/AUTOMATIC_UPDATES.md) · [CLIENT_MIGRATION.md](docs/CLIENT_MIGRATION.md) ·
[PERFORMANCE_REPORT.md](docs/PERFORMANCE_REPORT.md) · [GOOGLE_PLAY_RELEASE.md](docs/GOOGLE_PLAY_RELEASE.md) ·
[LEGAL_DATA_PROTECTION.md](docs/LEGAL_DATA_PROTECTION.md).
Load tests run on staging only (`scripts/load/loadtest.mjs` refuses production).

## Branches

Only `main` is permanent; every push to `main` deploys production — push only tested checkpoints
([PRODUCTION_RULES.md §11](docs/PRODUCTION_RULES.md)).

## Release folders

`dist/` holds only finished installers (`Android/`, `iPhone/`, `Windows/`, `macOS/`); technical output goes to
`artifacts/`, backups to `~/FayzMarket-Private/` — [PRODUCTION_RULES.md §10](docs/PRODUCTION_RULES.md).

## Language

Reports to the owner: Uzbek (Latin). Code, identifiers, commits and comments: English.
