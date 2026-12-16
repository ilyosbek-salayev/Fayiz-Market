import { describe, expect, it } from 'vitest';
import { signalDelay } from './live';

describe('how long a live signal waits (Phase 14)', () => {
  it('a quiet shop sees a change at once', () => { expect(signalDelay(0, 1e9)).toBe(0); expect(signalDelay(1, 600)).toBe(0); });
  it('a busy shop asks at most once in ten seconds', () => { expect(signalDelay(20, 0)).toBe(10_000); expect(signalDelay(500, 4_000)).toBe(6_000); expect(signalDelay(500, 10_000)).toBe(0); });
  it('1 000 orders in ten hours: fewer than 40 % of 11 000 signals become requests', () => {
    let asked = 0, last = -1e9, waiting = -1, seen: number[] = []; const every = 36_000_000 / 11_000;
    for (let i = 0; i < 11_000; i++) { const now = i * every; if (waiting >= 0 && waiting <= now) { asked++; last = waiting; waiting = -1; } seen = seen.filter(t => now - t < 60_000); const d = signalDelay(seen.length, now - last); seen.push(now); if (waiting >= 0) continue; if (d) waiting = now + d; else { asked++; last = now; } }
    expect(asked).toBeLessThan(4400); expect(asked).toBeGreaterThan(2000);
  });
});
