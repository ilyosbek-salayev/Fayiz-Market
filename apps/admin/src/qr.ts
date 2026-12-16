// Small QR encoder for the two-step sign-in key (byte mode, level L, versions 1–10 ≈ 270 bytes). Written here so the secret never
// goes to an image service and no dependency is added. Checked against the browser's own reader in scripts/ui-qa/phase13-ui.mjs.
const EC = [7, 10, 15, 20, 26, 18, 20, 24, 30, 18], BLOCKS: [number, number][][] = [[[1, 19]], [[1, 34]], [[1, 55]], [[1, 80]], [[1, 108]], [[2, 68]], [[2, 78]], [[2, 97]], [[2, 116]], [[2, 68], [2, 69]]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function parity(data: number[], n: number): number[] {
  let g = [1]; for (let i = 0; i < n; i++) { const next = new Array(g.length + 1).fill(0); g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); }); g = next; }
  const rest = [...data, ...new Array(n).fill(0)]; for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) g.forEach((c, j) => { rest[i + j] ^= mul(c, f); }); }
  return rest.slice(data.length);
}
const bch = (value: number, poly: number, bits: number) => { let v = value << bits; for (let i = 31 - Math.clz32(v); i >= bits; i = 31 - Math.clz32(v)) v ^= poly << (i - bits); return (value << bits) | v; };
const MASKS: ((r: number, c: number) => boolean)[] = [(r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (_r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];

/** Rows of dark (true) and light modules, without the quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)], capacity = BLOCKS.map(b => b.reduce((a, [n, k]) => a + n * k, 0));
  const v = capacity.findIndex((c, i) => bytes.length + (i >= 9 ? 3 : 2) <= c); if (v < 0) throw new Error('QR_TOO_LONG');
  const bits: number[] = [], put = (n: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((n >> i) & 1); };
  put(4, 4); put(bytes.length, v >= 9 ? 16 : 8); bytes.forEach(b => put(b, 8)); put(0, Math.min(4, capacity[v] * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const words: number[] = []; for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2)); for (let pad = 0xec; words.length < capacity[v]; pad ^= 0xfd) words.push(pad);
  const blocks: number[][] = []; let at = 0; for (const [n, k] of BLOCKS[v]) for (let i = 0; i < n; i++) { blocks.push(words.slice(at, at + k)); at += k; }
  const ec = blocks.map(b => parity(b, EC[v])), stream: number[] = [], longest = Math.max(...blocks.map(b => b.length));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.length) stream.push(b[i]); for (let i = 0; i < EC[v]; i++) for (const b of ec) stream.push(b[i]);
  const size = v * 4 + 21, grid: (boolean | null)[][] = Array.from({ length: size }, () => new Array(size).fill(null)), set = (r: number, c: number, on: boolean) => { if (r >= 0 && c >= 0 && r < size && c < size) grid[r][c] = on; };
  for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) set(r0 + r, c0 + c, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)));
  for (const r of ALIGN[v]) for (const c of ALIGN[v]) if (!((r < 9 && c < 9) || (r < 9 && c > size - 10) || (r > size - 10 && c < 9))) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(r + y, c + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  for (let i = 8; i < size - 8; i++) { grid[6][i] = i % 2 === 0; grid[i][6] = i % 2 === 0; }
  const format = (mask: number) => { const f = bch((1 << 3) | mask, 0x537, 10) ^ 0x5412; for (let i = 0; i < 15; i++) { const on = ((f >> i) & 1) === 1; if (i < 6) grid[i][8] = on; else if (i < 8) grid[i + 1][8] = on; else grid[size - 15 + i][8] = on; if (i < 8) grid[8][size - 1 - i] = on; else if (i < 9) grid[8][7] = on; else grid[8][14 - i] = on; } grid[size - 8][8] = true; };
  format(0); if (v >= 6) { const f = bch(v + 1, 0x1f25, 12); for (let i = 0; i < 18; i++) { const on = ((f >> i) & 1) === 1; grid[Math.floor(i / 3)][size - 11 + (i % 3)] = on; grid[size - 11 + (i % 3)][Math.floor(i / 3)] = on; } }
  const free: [number, number][] = []; for (let c = size - 1, up = true; c > 0; c -= 2, up = !up) { if (c === 6) c--; for (let i = 0; i < size; i++) { const r = up ? size - 1 - i : i; for (const x of [c, c - 1]) if (grid[r][x] === null) free.push([r, x]); } }
  const data = stream.flatMap(w => [7, 6, 5, 4, 3, 2, 1, 0].map(i => ((w >> i) & 1) === 1));
  const paint = (mask: number) => { format(mask); free.forEach(([r, c], i) => { grid[r][c] = (data[i] ?? false) !== MASKS[mask](r, c); }); return grid as boolean[][]; };
  // The mask with the fewest long runs, solid squares and uneven colour is the easiest to read.
  const penalty = (g: boolean[][]) => { let p = 0, dark = 0; for (let a = 0; a < size; a++) for (const row of [g[a], g.map(r => r[a])]) { let run = 1; for (let i = 1; i <= size; i++) if (i < size && row[i] === row[i - 1]) run++; else { if (run >= 5) p += run - 2; run = 1; } const s = row.map(Number).join(''); for (const pat of ['10111010000', '00001011101']) for (let i = s.indexOf(pat); i >= 0; i = s.indexOf(pat, i + 1)) p += 40; } for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) { if (g[r][c]) dark++; if (r && c && g[r][c] === g[r - 1][c] && g[r][c] === g[r][c - 1] && g[r][c] === g[r - 1][c - 1]) p += 3; } return p + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10; };
  const best = MASKS.map((_, m) => [penalty(paint(m)), m]).sort((a, b) => a[0] - b[0])[0][1]; return paint(best).map(r => [...r]);
}
/** One SVG path over a grid of size n + 8 (four light modules around, as the standard asks). */
export function qrPath(text: string): { size: number; d: string } {
  const m = qrMatrix(text); return { size: m.length + 8, d: m.flatMap((row, r) => row.map((on, c) => (on ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('') };
}
