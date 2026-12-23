import { describe, expect, it } from 'vitest';
import { BUILT_IN, DEFAULT_BRAND, markSource } from './brand';

describe('Fayz Market theme branding', () => {
  it('uses the bundled light mark for every normal theme and the dark mark only in dark mode', () => {
    expect(markSource(DEFAULT_BRAND, false)).toBe(BUILT_IN.markLight);
    expect(markSource(DEFAULT_BRAND, true)).toBe(BUILT_IN.markDark);
  });
  it('never falls back to a custom logo from the opposite theme', () => {
    expect(markSource({ ...DEFAULT_BRAND, logoDark: 'https://example.com/dark.png' }, false)).toBe(BUILT_IN.markLight);
    expect(markSource({ ...DEFAULT_BRAND, logoLight: 'https://example.com/light.png' }, true)).toBe(BUILT_IN.markDark);
  });
  it('preserves matching theme custom logos and their offline cache', () => {
    const light = 'https://example.com/light.png', dark = 'https://example.com/dark.png';
    const brand = { ...DEFAULT_BRAND, logoLight: light, logoDark: dark, files: { [dark]: 'data:image/png;base64,dark' } };
    expect(markSource(brand, false)).toBe(light);
    expect(markSource(brand, true)).toBe(brand.files[dark]);
  });
});
