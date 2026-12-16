// Fayz CRM — customer segments (V2.0 Phase 09). Pure: one rule gives both the SQL filter and the labels on a card.
// Every number is the owner's decision (Admin → Mijozlar → Sozlamalar); null or an empty list = the segment does not
// exist. Only commercial facts of this shop are used: registration date, completed purchases, their net sum and dates.
import type { LoyaltyTier } from './pricing';

export type Band = { name: string; min: number };
export type CrmPolicy = {
  /** Registered within the last N days. */ newDays: number | null;
  /** At least N completed purchases. */ repeatOrders: number | null;
  /** At least `orders` completed purchases within the last `days` days. */ frequent: { orders: number; days: number } | null;
  /** Bought before, but nothing within the last N days. */ dormantDays: number | null;
  /** Named steps by number of completed purchases / by net sum, soʻm. The highest reached step counts. */
  orderBands: Band[]; spendBands: Band[];
};
/** purchases = delivered, paid and not fully returned; spent = money kept for goods (no delivery fee, minus returns). */
export type CustomerStats = { registeredAt: string; purchases: number; spent: number; lastPurchaseAt: string | null; recent: number };
/** Half-open limits: min ≤ value < max. Dates are 'YYYY-MM-DD HH:MM:SS' UTC like D1 stores them. */
export type SegmentRule = { purchases?: [number, number | null]; spent?: [number, number | null]; recent?: number; registeredFrom?: string; lastBefore?: string };
export type Segment = { key: string; name: string; rule: SegmentRule };

const at = (nowMs: number, days: number) => new Date(nowMs - days * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
const steps = <T extends { name: string }>(list: T[], min: (x: T) => number, prefix: string, rule: (range: [number, number | null]) => SegmentRule): Segment[] => {
  const sorted = [...list].sort((a, b) => min(a) - min(b));
  return sorted.map((b, i) => ({ key: `${prefix}:${i}`, name: b.name, rule: rule([min(b), sorted[i + 1] ? min(sorted[i + 1]) : null]) }));
};

/** Start of the window that `recent` counts in. */
export const recentSince = (p: CrmPolicy | null, nowMs: number) => at(nowMs, p?.frequent?.days ?? 0);
export function segmentsOf(p: CrmPolicy | null, tiers: LoyaltyTier[], nowMs: number): Segment[] {
  return [
    ...(p?.newDays ? [{ key: 'new', name: 'Yangi', rule: { registeredFrom: at(nowMs, p.newDays) } }] : []),
    ...(p?.repeatOrders ? [{ key: 'repeat', name: 'Takroriy xaridor', rule: { purchases: [p.repeatOrders, null] as [number, null] } }] : []),
    ...(p?.frequent ? [{ key: 'frequent', name: 'Tez-tez xarid qiladi', rule: { recent: p.frequent.orders } }] : []),
    ...(p?.dormantDays ? [{ key: 'dormant', name: 'Anchadan beri xarid qilmagan', rule: { purchases: [1, null] as [number, null], lastBefore: at(nowMs, p.dormantDays) } }] : []),
    ...steps(p?.orderBands || [], b => b.min, 'orders', purchases => ({ purchases })),
    ...steps(p?.spendBands || [], b => b.min, 'spend', spent => ({ spent })),
    ...steps(tiers, t => t.minSpent, 'tier', spent => ({ spent })),
  ];
}
const within = (v: number, r?: [number, number | null]) => !r || (v >= r[0] && (r[1] === null || v < r[1]));
export const matches = (s: CustomerStats, r: SegmentRule) => within(s.purchases, r.purchases) && within(s.spent, r.spent)
  && (r.recent === undefined || s.recent >= r.recent) && (!r.registeredFrom || s.registeredAt >= r.registeredFrom) && (!r.lastBefore || (!!s.lastPurchaseAt && s.lastPurchaseAt < r.lastBefore));

/** The same rule as a condition over the columns purchases, spent, recent, last_at and registered_at. */
export function segmentSql(r: SegmentRule): { sql: string; values: (number | string)[] } {
  const parts: string[] = [], values: (number | string)[] = [];
  const add = (sql: string, v: number | string) => { parts.push(sql); values.push(v); };
  for (const [column, range] of [['purchases', r.purchases], ['spent', r.spent]] as const) if (range) { add(`${column}>=?`, range[0]); if (range[1] !== null) add(`${column}<?`, range[1]); }
  if (r.recent !== undefined) add('recent>=?', r.recent);
  if (r.registeredFrom) add('registered_at>=?', r.registeredFrom);
  if (r.lastBefore) add('last_at<?', r.lastBefore);
  return { sql: parts.join(' AND ') || '1=1', values };
}
