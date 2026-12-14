import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Archive, findEntry, parseHeader, zxyToTileId } from './pmtiles';

const file = readFileSync(new URL('../fixtures/urgench-z8.pmtiles', import.meta.url));
const read = async (offset: number, length: number) => file.buffer.slice(file.byteOffset + offset, file.byteOffset + offset + length) as ArrayBuffer;
const sha = (b: ArrayBuffer) => createHash('sha256').update(Buffer.from(b)).digest('hex').slice(0, 16);

describe('PMTiles v3 reader (Fayz Map Engine)', () => {
  it('Hilbert tile ids follow the v3 spec', () => {
    expect(zxyToTileId(0, 0, 0)).toBe(0);
    expect(zxyToTileId(1, 0, 0)).toBe(1);
    expect(zxyToTileId(1, 0, 1)).toBe(2);
    expect(zxyToTileId(1, 1, 1)).toBe(3);
    expect(zxyToTileId(1, 1, 0)).toBe(4);
    expect(zxyToTileId(2, 0, 0)).toBe(5);
    expect(() => zxyToTileId(3, 8, 0)).toThrow();
    expect(() => zxyToTileId(27, 0, 0)).toThrow();
  });
  it('reads the header of the fixture (Urgench, z4–8, gzip)', async () => {
    const h = parseHeader(await read(0, 127));
    expect([h.minZoom, h.maxZoom, h.tileCompression, h.internalCompression]).toEqual([4, 8, 2, 2]);
    expect(h.minLon).toBeGreaterThan(59); expect(h.maxLat).toBeLessThan(43);
  });
  it('returns the same bytes as the official pmtiles CLI', async () => {
    const a = await Archive.open(read);
    // sha256 prefixes recorded with `pmtiles tile urgench-z8.pmtiles z x y` (go-pmtiles 1.31).
    expect(sha((await a.tile(8, 171, 95))!)).toBe('be3ddfbf7bee863a');
    expect(sha((await a.tile(7, 85, 47))!)).toBe('c7b64698fea2cbeb');
    expect(sha((await a.tile(4, 10, 5))!)).toBe('4ab2526b309c776b');
  });
  it('null outside the archive (zoom range or no tile)', async () => {
    const a = await Archive.open(read);
    expect(await a.tile(9, 342, 190)).toBeNull();
    expect(await a.tile(8, 0, 0)).toBeNull();
  });
  it('rejects non-PMTiles data', () => {
    expect(() => parseHeader(new ArrayBuffer(127))).toThrow(/not a PMTiles/);
  });
  it('run-length entries cover following ids', () => {
    expect(findEntry([{ tileId: 10, offset: 0, length: 5, runLength: 3 }], 12)?.tileId).toBe(10);
    expect(findEntry([{ tileId: 10, offset: 0, length: 5, runLength: 3 }], 13)).toBeNull();
  });
  it('metadata names the Fayz schema layers', async () => {
    const md = await (await Archive.open(read)).metadata() as { vector_layers: { id: string }[] };
    expect(md.vector_layers.map(l => l.id)).toEqual(expect.arrayContaining(['road', 'building', 'housenumber', 'place', 'poi', 'water']));
  });
});
