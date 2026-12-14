// Minimal PMTiles v3 reader (spec: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md) shared by the
// Worker (tiles from R2 with range reads) and the apps (offline packages stored on the device). It returns tile bytes
// exactly as stored (gzip-compressed MVT in Fayz packages), so the Worker never decompresses tiles.
// Written for Fayz Map Engine V1 to avoid a runtime dependency; directories are gzip (DecompressionStream).

export type Header = {
  rootOffset: number; rootLength: number; metadataOffset: number; metadataLength: number; leafOffset: number; leafLength: number;
  dataOffset: number; dataLength: number; addressedTiles: number; tileEntries: number; tileContents: number; clustered: boolean;
  internalCompression: number; tileCompression: number; tileType: number; minZoom: number; maxZoom: number;
  minLon: number; minLat: number; maxLon: number; maxLat: number; centerZoom: number; centerLon: number; centerLat: number;
};
export type Entry = { tileId: number; offset: number; length: number; runLength: number };
/** Reads `length` bytes at `offset` of the archive. */
export type ByteSource = (offset: number, length: number) => Promise<ArrayBuffer>;
export const COMPRESSION = { unknown: 0, none: 1, gzip: 2, brotli: 3, zstd: 4 } as const;
export const HEADER_BYTES = 127;

const u64 = (v: DataView, o: number) => Number(v.getBigUint64(o, true));
export function parseHeader(buf: ArrayBuffer): Header {
  const v = new DataView(buf);
  const magic = new TextDecoder().decode(new Uint8Array(buf, 0, 7));
  if (magic !== 'PMTiles') throw new Error('not a PMTiles archive');
  if (v.getUint8(7) !== 3) throw new Error(`PMTiles version ${v.getUint8(7)} is not supported`);
  return {
    rootOffset: u64(v, 8), rootLength: u64(v, 16), metadataOffset: u64(v, 24), metadataLength: u64(v, 32), leafOffset: u64(v, 40), leafLength: u64(v, 48),
    dataOffset: u64(v, 56), dataLength: u64(v, 64), addressedTiles: u64(v, 72), tileEntries: u64(v, 80), tileContents: u64(v, 88), clustered: v.getUint8(96) === 1,
    internalCompression: v.getUint8(97), tileCompression: v.getUint8(98), tileType: v.getUint8(99), minZoom: v.getUint8(100), maxZoom: v.getUint8(101),
    minLon: v.getInt32(102, true) / 1e7, minLat: v.getInt32(106, true) / 1e7, maxLon: v.getInt32(110, true) / 1e7, maxLat: v.getInt32(114, true) / 1e7,
    centerZoom: v.getUint8(118), centerLon: v.getInt32(119, true) / 1e7, centerLat: v.getInt32(123, true) / 1e7,
  };
}

export async function decompress(buf: ArrayBuffer, compression: number): Promise<ArrayBuffer> {
  if (compression === COMPRESSION.none || compression === COMPRESSION.unknown) return buf;
  if (compression !== COMPRESSION.gzip) throw new Error(`compression ${compression} is not supported`);
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

function readVarint(bytes: Uint8Array, pos: { i: number }): number {
  let result = 0, shift = 1, b: number;
  do { b = bytes[pos.i++]; if (b === undefined) throw new Error('truncated directory'); result += (b & 0x7f) * shift; shift *= 128; } while (b & 0x80);
  return result;
}
export function parseDirectory(buf: ArrayBuffer): Entry[] {
  const bytes = new Uint8Array(buf), pos = { i: 0 }, n = readVarint(bytes, pos);
  const entries: Entry[] = Array.from({ length: n }, () => ({ tileId: 0, offset: 0, length: 0, runLength: 0 }));
  let last = 0;
  for (const e of entries) { last += readVarint(bytes, pos); e.tileId = last; }
  for (const e of entries) e.runLength = readVarint(bytes, pos);
  for (const e of entries) e.length = readVarint(bytes, pos);
  entries.forEach((e, i) => { const v = readVarint(bytes, pos); e.offset = v === 0 && i > 0 ? entries[i - 1].offset + entries[i - 1].length : v - 1; });
  return entries;
}

/** Hilbert tile id of z/x/y (PMTiles v3 ordering). */
export function zxyToTileId(z: number, x: number, y: number): number {
  if (!Number.isInteger(z) || z < 0 || z > 26) throw new Error('zoom out of range');
  const n = 2 ** z;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= n || y >= n) throw new Error('tile out of range');
  let acc = 0; for (let i = 0; i < z; i++) acc += 4 ** i;
  let d = 0; const xy = [x, y];
  for (let s = n / 2; s >= 1; s /= 2) {
    const rx = (xy[0] & s) > 0 ? 1 : 0, ry = (xy[1] & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) { xy[0] = n - 1 - xy[0]; xy[1] = n - 1 - xy[1]; }
      const t = xy[0]; xy[0] = xy[1]; xy[1] = t;
    }
  }
  return acc + d;
}

export function findEntry(entries: Entry[], tileId: number): Entry | null {
  let lo = 0, hi = entries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, cmp = tileId - entries[mid].tileId;
    if (cmp > 0) lo = mid + 1; else if (cmp < 0) hi = mid - 1; else return entries[mid];
  }
  if (hi >= 0) { const e = entries[hi]; if (e.runLength === 0 || tileId - e.tileId < e.runLength) return e; }
  return null;
}

/** An open archive: header + directory cache. One instance per archive version (the cache is keyed by offset). */
export class Archive {
  private directories = new Map<string, Promise<Entry[]>>();
  private read: ByteSource;
  header: Header;
  private constructor(read: ByteSource, header: Header) { this.read = read; this.header = header; }
  static async open(read: ByteSource): Promise<Archive> { return new Archive(read, parseHeader(await read(0, HEADER_BYTES))); }
  private directory(offset: number, length: number): Promise<Entry[]> {
    const key = `${offset}:${length}`;
    let hit = this.directories.get(key);
    if (!hit) {
      hit = this.read(offset, length).then(b => decompress(b, this.header.internalCompression)).then(parseDirectory);
      hit.catch(() => this.directories.delete(key));
      if (this.directories.size > 64) this.directories.clear();
      this.directories.set(key, hit);
    }
    return hit;
  }
  /** Tile bytes as stored (see `header.tileCompression`), or null when the archive has no tile there. */
  async tile(z: number, x: number, y: number): Promise<ArrayBuffer | null> {
    if (z < this.header.minZoom || z > this.header.maxZoom) return null;
    const id = zxyToTileId(z, x, y);
    let offset = this.header.rootOffset, length = this.header.rootLength;
    for (let depth = 0; depth < 4; depth++) {
      const entry = findEntry(await this.directory(offset, length), id);
      if (!entry) return null;
      if (entry.runLength > 0) return this.read(this.header.dataOffset + entry.offset, entry.length);
      offset = this.header.leafOffset + entry.offset; length = entry.length;
    }
    throw new Error('directory too deep');
  }
  async metadata(): Promise<Record<string, unknown>> {
    const raw = await decompress(await this.read(this.header.metadataOffset, this.header.metadataLength), this.header.internalCompression);
    return JSON.parse(new TextDecoder().decode(raw));
  }
}
