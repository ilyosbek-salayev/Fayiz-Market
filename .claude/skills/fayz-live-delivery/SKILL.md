---
name: fayz-live-delivery
description: Courier workflow and live delivery tracking (GPS, realtime, ETA) within Cloudflare Free budgets — Phase 07 work.
---
# Fayz live delivery

- Current: `apps/api/src/delivery.ts` (state machine, last courier location, 30 updates/min limit),
  `apps/admin/src/courier.tsx`, `realtime.ts` (OrderHub DO, hibernating WebSockets).
- Budget rule: D1 writes ≤ a few thousand/day; keep live positions in the DO, persist on state change; ≥ 10 s update
  interval; WebSocket incoming messages cost 1/20 request (docs/v2/CLOUDFLARE_RESOURCE_AUDIT.md CF-002).
- Privacy: courier GPS is personal data — define retention and show tracking only for the active order (LEGAL-001).
- Android background location needs a new APK and Play policy review.
