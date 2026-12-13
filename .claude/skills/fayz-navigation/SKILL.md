---
name: fayz-navigation
description: Routing and navigation for Fayz Market couriers (route lines, ETA, own routing engine) — Phase 06 work.
---
# Fayz navigation

- Current: `apps/api/src/routing.ts` (ORS or Google Routes, optional keys, not configured in production); courier
  route endpoint in `delivery.ts` (20 requests/hour per courier).
- Direction: own routing from OSM data computed offline/precomputed; Worker CPU is 10 ms on Free, so heavy graph
  search cannot run per request in the Worker — precompute or run on device.
- Hand-off to Google Maps/Apple Maps/Yandex apps via intents is allowed (no API key).
