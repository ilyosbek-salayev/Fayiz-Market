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
- No paid plan, Queues or new services without the owner. Re-check official limits before infra decisions.
