---
name: fayz-cloudflare
description: Cloudflare Workers, D1, R2, Durable Objects and Free-plan limits for Fayz Market — use for any infra, wrangler or quota question.
---
# Fayz Cloudflare

- Only account `8c9b943e…82ca` (`npx wrangler whoami`). Production Worker `fayz-market-api`, D1 `fayz-market`, R2
  `fayz-market-images`, DO `OrderHub`; staging = `apps/api/wrangler.staging.toml` only. Never create new production
  resources or deploy from another account.
- Root `wrangler.toml` points at PRODUCTION — never run remote D1/R2 commands from the root by accident.
- Free limits and risks: `docs/v2/CLOUDFLARE_RESOURCE_AUDIT.md` (100 k requests/day per account, 10 ms CPU, D1
  100 k writes/day, DO 20:1 WebSocket messages). Staging shares the account quota.
- Tools: `node scripts/ops/cf-usage.mjs` (D1/R2 usage vs Free limits, WARN 70 %, CRITICAL 90 %),
  `node scripts/ops/cpu-probe.mjs` (CPU per route on staging), `node scripts/deploy/staging.mjs` (isolated staging deploy).
  Rate limiting: Workers Rate Limiting bindings (namespaces 1001/1002 production, 2001/2002 staging), never D1.
- No paid plan, Queues or new services without the owner. Re-check official limits before infra decisions.
