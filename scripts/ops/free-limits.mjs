// Cloudflare Workers Free-plan limits used by scripts/ops/cf-usage.mjs. Read from developers.cloudflare.com on the
// date below (workers/platform/limits, d1/platform/limits+pricing, r2/pricing, durable-objects/platform/pricing).
// Re-check the pages before relying on them; update `checkedOn` with any change.
export const FREE_LIMITS = {
  checkedOn: '2026-12-13',
  workerRequestsPerDay: 100_000, // per account, static assets excluded
  workerCpuMsPerRequest: 10,
  d1RowsReadPerDay: 5_000_000, // per account
  d1RowsWrittenPerDay: 100_000, // per account
  d1DatabaseMB: 500,
  d1AccountMB: 5_000,
  r2StorageMB: 10_000, // 10 GB-month
  doRequestsPerDay: 100_000,
};

/** OK below 70 %, WARN from 70 %, CRITICAL from 90 % of a limit. */
export const level = (value, limit) => (value >= limit * 0.9 ? 'CRITICAL' : value >= limit * 0.7 ? 'WARN' : 'OK');
