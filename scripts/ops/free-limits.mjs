// Cloudflare allowances and prices used by scripts/ops/cf-usage.mjs and resource-model.mjs. Read from developers.cloudflare.com
// on the date below. Re-check the pages before relying on them; update `checkedOn` with any change. Page → date of that page:
//   /workers/platform/limits 2026-12-15 · /workers/platform/pricing 2026-12-08 · /d1/platform/pricing 2026-10-30 · /r2/pricing
//   2026-12-15 · /durable-objects/platform/pricing 2026-12-11 · /observability/pricing 2026-12-14
export const FREE_LIMITS = {
  checkedOn: '2026-12-17',
  // per ACCOUNT and UTC day (reset 00:00 UTC): production, staging and every other project of the account share them
  workerRequestsPerDay: 100_000, // static assets excluded; over it: error 1027
  workerCpuMsPerRequest: 10, // per request, not shared; over it: error 1102
  d1RowsReadPerDay: 5_000_000, // over it: queries fail until 00:00 UTC
  d1RowsWrittenPerDay: 100_000,
  d1DatabaseMB: 500,
  d1AccountMB: 5_000,
  d1QueriesPerRequest: 50,
  doRequestsPerDay: 100_000, // RPC calls, upgrades, alarms; incoming WebSocket messages 20:1, outgoing free
  doGBsPerDay: 13_000, // 0.128 GB × seconds awake; hibernating sockets are free
  doRowsReadPerDay: 5_000_000,
  doRowsWrittenPerDay: 100_000,
  // per account and MONTH; R2 has the same free tier on both plans
  r2StorageMB: 10_000,
  r2ClassAPerMonth: 1_000_000,
  r2ClassBPerMonth: 10_000_000,
};
/** Workers Paid: a base fee with monthly allowances; only what exceeds them costs extra (USD, without tax). */
export const PAID = {
  baseUsd: 5,
  workerRequests: { included: 10_000_000, perMillion: 0.30 },
  workerCpuMs: { included: 30_000_000, perMillion: 0.02 },
  d1RowsRead: { included: 25_000_000_000, perMillion: 0.001 },
  d1RowsWritten: { included: 50_000_000, perMillion: 1.00 },
  d1StorageGB: { included: 5, perGB: 0.75 },
  // Durable Objects and R2 round what is over the allowance up to the next million (GB-month)
  doRequests: { included: 1_000_000, perMillion: 0.15, round: true },
  doGBs: { included: 400_000, perMillion: 12.50, round: true },
  doRowsRead: { included: 25_000_000_000, perMillion: 0.001 },
  doRowsWritten: { included: 50_000_000, perMillion: 1.00 },
  r2ClassA: { included: 1_000_000, perMillion: 4.50, round: true },
  r2ClassB: { included: 10_000_000, perMillion: 0.36, round: true },
  r2StorageGB: { included: 10, perGB: 0.0185, round: true }, // the price of new subscriptions from 2027-01-01
};

/** OK below 70 %, WARN from 70 %, CRITICAL from 90 % of a limit: proposed thresholds, not yet approved by the owner. */
export const level = (value, limit) => (value >= limit * 0.9 ? 'CRITICAL' : value >= limit * 0.7 ? 'WARN' : 'OK');
