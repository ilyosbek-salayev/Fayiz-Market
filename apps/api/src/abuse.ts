// Abuse protection that never writes to D1 (docs/v2/SECURITY_AUDIT.md SEC-002/SEC-003).
//
// Checked before any database work on POST /orders:
//   1. An in-isolate fixed-window counter (always on, also locally). Requests that do not create an order (validation,
//      stock, maintenance, idempotent replay) give their slot back, so a customer fixing a mistake is not punished.
//   2. Cloudflare Workers Rate Limiting bindings ORDER_PHONE_LIMITER / ORDER_IP_LIMITER when bound — approximate,
//      per Cloudflare location, no D1. They cannot give slots back, so their limits are looser (wrangler.toml).
// Retries of one checkout (same orderToken) are counted once. Keys are SHA-256 prefixes: no raw IP or phone is kept.
import { isProduction, sha256, type Bindings } from './lib';

export type RateLimitBinding = { limit(options: { key: string }): Promise<{ success: boolean }> };
export type WindowRule = { limit: number; windowMs: number };

/** Per-isolate fixed-window limiter. `now` is injectable for tests. */
export class MemoryLimiter {
  private hits = new Map<string, { start: number; count: number }>();
  constructor(private readonly maxKeys = 5_000) {}

  hit(key: string, rule: WindowRule, now = Date.now()): boolean {
    const entry = this.hits.get(key);
    if (!entry || now - entry.start >= rule.windowMs) {
      if (!entry && this.hits.size >= this.maxKeys) this.evict(now, rule.windowMs);
      this.hits.set(key, { start: now, count: 1 });
      return true;
    }
    if (entry.count >= rule.limit) return false;
    entry.count++;
    return true;
  }

  /** Gives one slot back (the request did not create anything). */
  release(key: string) {
    const entry = this.hits.get(key);
    if (entry && entry.count > 0) entry.count--;
  }

  /** Remaining wait in whole seconds for a blocked key (≥ 1). */
  retryAfter(key: string, rule: WindowRule, now = Date.now()): number {
    const entry = this.hits.get(key);
    return entry ? Math.max(1, Math.ceil((entry.start + rule.windowMs - now) / 1000)) : 1;
  }

  private evict(now: number, windowMs: number) {
    for (const [key, entry] of this.hits) if (now - entry.start >= windowMs) this.hits.delete(key);
    // Still full (a flood of distinct keys): drop the oldest half instead of growing without bound.
    if (this.hits.size >= this.maxKeys) [...this.hits.keys()].slice(0, Math.ceil(this.maxKeys / 2)).forEach(k => this.hits.delete(k));
  }

  get size() { return this.hits.size; }
}

/** Remembers checkout tokens for a while so retries of the same checkout are not counted again. */
export class RecentTokens {
  private seen = new Map<string, number>();
  constructor(private readonly ttlMs = 10 * 60_000, private readonly maxKeys = 5_000) {}
  has(key: string, now = Date.now()) { const at = this.seen.get(key); return at !== undefined && now - at < this.ttlMs; }
  add(key: string, now = Date.now()) {
    if (this.seen.size >= this.maxKeys) for (const [k, at] of this.seen) if (now - at >= this.ttlMs || this.seen.size >= this.maxKeys) this.seen.delete(k);
    this.seen.set(key, now);
  }
}

/**
 * New-order limits in production (and staging, which runs with ENVIRONMENT=production). A phone is one customer; an
 * IP can be a mobile-carrier NAT shared by many shoppers, so the IP rule is generous. Local development and the QA
 * suites (ENVIRONMENT unset) use very high limits; the dedicated suite scripts/v1/order-abuse-verify.mjs runs the
 * production rules.
 */
export const ORDER_RULES = { phone: { limit: 5, windowMs: 60_000 }, ip: { limit: 30, windowMs: 60_000 } } as const;
const RELAXED_RULES = { phone: { limit: 1_000, windowMs: 60_000 }, ip: { limit: 1_000, windowMs: 60_000 } } as const;
export const orderRules = (env: Pick<Bindings, 'ENVIRONMENT'>) => (isProduction(env as Bindings) ? ORDER_RULES : RELAXED_RULES);

const orderMemory = new MemoryLimiter();
const orderTokens = new RecentTokens();

export type OrderLimitEnv = Pick<Bindings, 'ENVIRONMENT' | 'ORDER_IP_LIMITER' | 'ORDER_PHONE_LIMITER'>;
export type LimitResult = { ok: true; release(): void } | { ok: false; scope: 'phone' | 'ip'; retryAfter: number };
const noop = () => {};

/** Checks the phone rule, then the IP rule. Never touches D1. Call `release()` when no new order was created. */
export async function checkOrderLimits(env: OrderLimitEnv, ip: string, phone: string, orderToken?: string,
  state = { memory: orderMemory, tokens: orderTokens }, now = Date.now()): Promise<LimitResult> {
  const [phoneHash, ipHash, tokenHash] = await Promise.all([sha256(phone), sha256(ip), orderToken ? sha256(orderToken) : '']);
  // Same checkout retried (network drop, double tap): already counted. Synchronous from here to the hits below, so
  // simultaneous retries in one isolate cannot both be counted.
  if (tokenHash && state.tokens.has(tokenHash, now)) return { ok: true, release: noop };
  const rules = orderRules(env);
  const keys = { phone: `order:phone:${phoneHash.slice(0, 24)}`, ip: `order:ip:${ipHash.slice(0, 24)}` };
  if (!state.memory.hit(keys.phone, rules.phone, now)) return { ok: false, scope: 'phone', retryAfter: state.memory.retryAfter(keys.phone, rules.phone, now) };
  if (!state.memory.hit(keys.ip, rules.ip, now)) {
    state.memory.release(keys.phone);
    return { ok: false, scope: 'ip', retryAfter: state.memory.retryAfter(keys.ip, rules.ip, now) };
  }
  if (tokenHash) state.tokens.add(tokenHash, now);
  const release = () => { state.memory.release(keys.phone); state.memory.release(keys.ip); };
  for (const scope of ['phone', 'ip'] as const) {
    const binding = scope === 'phone' ? env.ORDER_PHONE_LIMITER : env.ORDER_IP_LIMITER;
    if (!binding) continue;
    // A binding outage must never block checkout: on error the memory layer remains the guard.
    const passed = await binding.limit({ key: keys[scope] }).then(r => r.success, (error: unknown) => { console.warn(JSON.stringify({ event: 'ratelimit_binding_error', scope, error: String(error).slice(0, 200) })); return true; });
    if (!passed) { release(); return { ok: false, scope, retryAfter: 60 }; }
  }
  return { ok: true, release };
}
