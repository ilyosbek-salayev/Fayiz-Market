import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { allowedPath, trustedSender } = createRequire(import.meta.url)('./bridge-policy.cjs');
describe('Electron IPC origin boundary', () => {
 const frame = { url: 'file:///app/web/index.html' };
 const window = { webContents: { mainFrame: frame } };
 const event = { sender: window.webContents, senderFrame: frame };
 it('accepts bundled main frame', () => expect(trustedSender(event, window, frame.url)).toBe(true));
 it('rejects iframe even on same URL', () => expect(trustedSender({ ...event, senderFrame: { ...frame } }, window, frame.url)).toBe(false));
 it('rejects different window', () => expect(trustedSender({ ...event, sender: {} }, window, frame.url)).toBe(false));
 it('rejects navigated remote content', () => expect(trustedSender(event, window, 'https://evil.example')).toBe(false));
 it('rejects a closed window', () => expect(trustedSender(event, null, frame.url)).toBe(false));
});
describe('server paths of the desktop app', () => {
 it('every path the admin app asks for is allowed (the map settings were refused before)', () => {
  const dirs = ['../admin/src/', '../../packages/ui/src/'].map(d => new URL(d, import.meta.url)), paths = new Set<string>();
  for (const d of dirs) for (const f of readdirSync(d)) if (/\.tsx?$/.test(f) && !/\.test\./.test(f)) for (const m of readFileSync(new URL(f, d), 'utf8').matchAll(/\b(?:request|req\.current|send)(?:<[^(]*>)?\((?:`|')(\/[a-z-]+)/g)) paths.add(m[1]);
  expect(paths.size).toBeGreaterThan(4); expect([...paths].filter(p => !allowedPath(p))).toEqual([]);
 });
 it('nothing else', () => { for (const p of ['/auth/me', '/payments/payme', 'https://evil.example/admin', '//evil.example/admin', '/admin/../auth/me', '/administrator', '', null]) expect(allowedPath(p as string), String(p)).toBe(false); });
});
