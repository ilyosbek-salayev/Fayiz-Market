---
name: fayz-project-architect
description: Fayz Market architecture decisions and V2.0 phase planning — use before designing a module, splitting code, or deciding where a feature belongs.
---
# Fayz project architect

Read first: `AGENTS.md`, `docs/PRODUCTION_RULES.md`, `docs/v2/CODE_ARCHITECTURE.md`, `docs/v2/FEATURE_INVENTORY.md`.

- One Worker (`apps/api`, Hono + Zod) serves every client; clients are React bundles inside native shells (Android
  WebView, Electron, iOS WKWebView) and PWAs. Shared logic goes to `packages/shared`, shared UI to `packages/ui`.
- Extend existing modules (see CODE_ROADMAP); never duplicate a subsystem marked IMPLEMENTED or PARTIAL.
- Backward compatibility: never remove endpoints or response fields used by shipped APKs (versionCode 11+).
- New modules register in `apps/api/src/features.ts` (`ready: false` until validated) and guard routes with
  `requireFeature()` after auth. Route groups in `apps/api/src/index.ts` keep a fixed order (admin auth first).
  Version stays 1.2.4.
- State the Cloudflare Free budget (requests, D1 writes, DO messages) of every design.
- Work one V2.0 phase at a time (`docs/v2/MASTER_ROADMAP.md`); put side findings in `docs/v2/IMPROVEMENT_BACKLOG.md`.
