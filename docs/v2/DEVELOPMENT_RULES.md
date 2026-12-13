# V2.0 development rules

Binding rules: [PRODUCTION_RULES.md](../PRODUCTION_RULES.md) and [AGENTS.md](../../AGENTS.md). This file only adds
how the V2.0 program is run.

1. **One phase per assignment.** Stop after the phase report; never start the next phase automatically.
2. **Inventory first.** Before building, check [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) and
   [CODE_ARCHITECTURE.md](CODE_ARCHITECTURE.md); extend existing modules, never duplicate them.
3. **Staging before production.** Every backend change: local isolated tests → staging deploy and checks →
   commit → owner approval → push `main` ([CONTINUOUS_DEPLOYMENT.md](CONTINUOUS_DEPLOYMENT.md)).
4. **Dark launch.** New user-visible behaviour ships behind a `feature_*` setting, off by default, so native builds
   can carry it before it is switched on.
5. **Free-plan budget.** A feature that adds per-request D1 writes or DO messages states its daily budget in its
   design note ([CLOUDFLARE_RESOURCE_AUDIT.md](CLOUDFLARE_RESOURCE_AUDIT.md)).
6. **Independent by default.** Prefer own logic and open-source libraries; a new external API needs a reason, a
   free-tier check and the owner's OK. Record licence/attribution in [EXTERNAL_DEPENDENCIES.md](EXTERNAL_DEPENDENCIES.md).
7. **Backlog discipline.** Small issues found on the way go to [IMPROVEMENT_BACKLOG.md](IMPROVEMENT_BACKLOG.md)
   unless they block the current task.
8. **Evidence.** Results are recorded as PASS/FAIL/NOT RUN/BLOCKED with the command; emulator ≠ real device.
9. **Single `main` branch.** No permanent phase branches; local commits and staging first, then one tested
   checkpoint pushed to `main` ([PRODUCTION_RULES.md §11](../PRODUCTION_RULES.md)).
10. **Skills.** Load only the `.claude/skills/fayz-*` skills that the task needs.
