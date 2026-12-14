import { describe, expect, it } from 'vitest';
import { HINT_FOCUS_MS, HINT_MOUSE_MS, HINT_TOUCH_MS } from './hint';

describe('icon hint timing (mockups admin 22/23)', () => {
  it('mouse waits 2 s, touch long-press is shorter than the mouse delay, focus is quick', () => {
    expect(HINT_MOUSE_MS).toBe(2000);
    expect(HINT_TOUCH_MS).toBeLessThan(HINT_MOUSE_MS);
    expect(HINT_FOCUS_MS).toBeLessThan(HINT_MOUSE_MS);
  });
});
