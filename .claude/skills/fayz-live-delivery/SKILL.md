---
name: fayz-live-delivery
description: Courier workflow and live delivery tracking — Fayz Live Delivery Engine V1 (Phase 07): OrderHub live sessions, courier WebSocket publisher, customer tickets, dispatcher, multi-stop, Android background service, notifications, calibration.
---
# Fayz live delivery

- Start with docs/v2/FAYZ_LIVE_DELIVERY_ARCHITECTURE.md; contract docs/v2/LIVE_EVENT_CONTRACT.md; budget
  docs/v2/LIVE_DELIVERY_RESOURCE_BUDGET.md; privacy docs/v2/DELIVERY_PRIVACY_RETENTION.md.
- Shared rules: `packages/shared/src/nav/live.ts` (validator, freshness, adaptive publishing, ordering, backoff),
  `calibration.ts`. Server: `apps/api/src/live.ts` (upgrades `/live/courier|watch/:id`, tickets, dispatcher,
  availability, stops, live-fix) and `live-hub.ts` (session logic inside the existing OrderHub class, instance
  `live:<orderId>` — the dashboards stay on instance `store`; never send JSON to `store` sockets).
- Clients: `packages/ui/src/live-courier.ts` (publisher), `live-watch.ts` (subscriber), `nav-client.ts`
  (worker client, routeOnDevice); courier.tsx, account.tsx TrackingSheet, admin dispatcher.tsx.
- Rules: no D1 write per position; no timers in the DO (hibernation); geometry only via route-sync; tracking ends at
  handover (not confirmation); `registerRouteSync`/`registerLiveFix` must precede `/courier/deliveries/:id/:action`;
  `/live/*` upgrades are registered before the /admin and /courier auth middleware; sign-out kicks only that session.
- Lifecycle hooks: `liveAfterTransition` in delivery.ts / admin-orders.ts (status, end, revoke on reassignment).
- Tests: `npx vitest run packages/shared/src/nav`, `node scripts/v1/phase07-verify.mjs`,
  `node scripts/build-pwa.mjs && node scripts/ui-qa/phase07-ui.mjs` (harness tunnels WebSockets). Locally the
  server-initiated close code is not observable (CLOSING); check codes on staging.
- Production: flags `ready: false`; activation follows docs/v2/PHASE_07_ACTIVATION_CHECKLIST.md.
