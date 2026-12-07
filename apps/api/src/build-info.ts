// Build identity reported by GET /health. The committed values are placeholders for local runs;
// scripts/deploy/predeploy.mjs rewrites this file inside the Cloudflare Workers Builds checkout (never in a
// developer's working tree) so the deployed Worker reports the exact Git commit it was built from.
export const BUILD = {
  version: '1.2.4',
  commit: 'local',
  builtAt: '',
} as const;
