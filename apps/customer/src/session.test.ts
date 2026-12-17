import { describe, expect, it } from 'vitest';
import { sessionOver } from './session';

describe('a saved sign-in', () => {
  it('ends when the server answers 401', () => expect(sessionOver(Object.assign(new Error('Avval tizimga kiring'), { status: 401 }))).toBe(true));
  it('survives no network, an unreadable answer and a busy server', () => {
    for (const e of [new TypeError('Failed to fetch'), new Error('Server javobi oʻqilmadi'), ...[408, 429, 500, 502, 503, 504].map(status => Object.assign(new Error('x'), { status })), null]) expect(sessionOver(e)).toBe(false);
  });
});
