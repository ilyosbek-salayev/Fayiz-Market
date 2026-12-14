// Fayz Map Engine V1 — POI sprite (sprite.png/json and @2x) drawn from the app's own icon set
// (packages/ui/src/Icon.tsx, project artwork). No third-party icon font or sprite is used.
//   node scripts/maps/build-sprite.mjs <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const sharp = createRequire(path.join(ROOT, 'package.json'))('sharp');
const out = process.argv[2] || path.join(process.env.HOME, 'FayzMarket-MapBuild/assets/sprite');
mkdirSync(out, { recursive: true });
const iconSource = readFileSync(path.join(ROOT, 'packages/ui/src/Icon.tsx'), 'utf8');
const pathOf = name => { const m = iconSource.match(new RegExp(`\\n  ${name}: '([^']+)'`)); if (!m) throw new Error(`icon ${name} missing`); return m[1]; };
// sprite name → [icon, circle colour]; the style picks the sprite by POI class (packages/ui/src/map-style.ts).
const ICONS = {
  'poi-shop': ['bag', '#D97706'], 'poi-food': ['store', '#E5484D'], 'poi-health': ['plus', '#16A34A'],
  'poi-education': ['layers', '#2F6FEB'], 'poi-finance': ['bank', '#0E7490'], 'poi-worship': ['star', '#7C3AED'],
  'poi-lodging': ['home', '#9333EA'], 'poi-generic': ['pin', '#57534E'], 'store': ['store', '#1E1E1E'],
};
for (const scale of [1, 2]) {
  const size = 24 * scale, names = Object.keys(ICONS), cols = 4, rows = Math.ceil(names.length / cols);
  const composites = [], json = {};
  for (const [i, name] of names.entries()) {
    const [icon, color] = ICONS[name], x = (i % cols) * size, y = Math.floor(i / cols) * size;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="${color}" stroke="#fff" stroke-width="1.5"/><g transform="translate(5.4 5.4) scale(.55)"><path d="${pathOf(icon)}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
    composites.push({ input: Buffer.from(svg), left: x, top: y });
    json[name] = { x, y, width: size, height: size, pixelRatio: scale };
  }
  const suffix = scale === 2 ? '@2x' : '';
  await sharp({ create: { width: cols * size, height: rows * size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(composites).png().toFile(path.join(out, `sprite${suffix}.png`));
  writeFileSync(path.join(out, `sprite${suffix}.json`), JSON.stringify(json));
}
console.log(`sprite → ${out}`);
