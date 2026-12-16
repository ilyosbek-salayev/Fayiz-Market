// Real .xlsx files without a library (V2.0 Phase 10): one sheet of text and numbers. Writing: every text is an inline string,
// so nothing typed by a person can become a formula. Reading: the first sheet only, formulas are never evaluated — a cell with
// one comes back as «=…», which the server refuses. Limits protect the browser from broken or hostile archives.
import type { Cell } from './csv';

const enc = new TextEncoder(), dec = new TextDecoder();
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const column = (i: number): string => (i >= 26 ? column(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/** ZIP with stored (uncompressed) entries: enough for a price list and readable by every spreadsheet program. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [], central: Uint8Array[] = []; let offset = 0;
  for (const [name, content] of files) {
    const n = enc.encode(name), data = enc.encode(content), crc = crc32(data), head = new DataView(new ArrayBuffer(30)), dir = new DataView(new ArrayBuffer(46));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true); head.setUint16(12, 0x21, true); head.setUint32(14, crc, true); head.setUint32(18, data.length, true); head.setUint32(22, data.length, true); head.setUint16(26, n.length, true);
    dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true); dir.setUint16(6, 20, true); dir.setUint16(8, 0x0800, true); dir.setUint16(14, 0x21, true); dir.setUint32(16, crc, true); dir.setUint32(20, data.length, true); dir.setUint32(24, data.length, true); dir.setUint16(28, n.length, true); dir.setUint32(42, offset, true);
    parts.push(new Uint8Array(head.buffer), n, data); central.push(new Uint8Array(dir.buffer), n); offset += 30 + n.length + data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0), end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(offset + size + 22); let at = 0; for (const b of all) { out.set(b, at); at += b.length; }
  return out;
}
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org';
/** `widths`: column widths in characters, so long numbers are not shown as «####». */
export function toXlsx(rows: Cell[][], sheet = 'Ombor', widths: number[] = []): Uint8Array<ArrayBuffer> {
  const cell = (v: Cell, r: number, c: number) => {
    if (v === null || v === undefined || v === '') return '';
    const ref = `${column(c)}${r + 1}`;
    return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(typeof v === 'boolean' ? (v ? '1' : '0') : String(v))}</t></is></c>`;
  };
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="${xml(sheet.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`],
    ['xl/worksheets/sheet1.xml', `${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main">${widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`],
  ]);
}

const MAX_PART = 12_000_000, MAX_ROWS = 2_001, MAX_COLUMNS = 60, BAD = 'Fayl oʻqilmadi. Uni Excel’da .xlsx sifatida qayta saqlang yoki CSV ishlating.';
async function unzip(file: Uint8Array, wanted: (name: string) => boolean): Promise<Map<string, string>> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength); let end = file.length - 22; while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(BAD);
  const out = new Map<string, string>(), count = view.getUint16(end + 10, true); let at = view.getUint32(end + 16, true);
  for (let i = 0; i < count && i < 500; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error(BAD);
    const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true), nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true), name = dec.decode(file.subarray(at + 46, at + 46 + nameLength)).replace(/^\//, '');
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (!wanted(name)) continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true), data = file.slice(start, start + size);
    if (method !== 0 && method !== 8) throw new Error(BAD);
    const stream = new Blob([data]).stream(), reader = (method === 8 ? stream.pipeThrough(new DecompressionStream('deflate-raw')) : stream).getReader(), chunks: Uint8Array[] = []; let total = 0;
    // A small archive can unpack to gigabytes: stop instead of filling the memory.
    for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > MAX_PART) { await reader.cancel(); throw new Error('Fayl juda katta. Faqat SKU, narx va qoldiq ustunlarini qoldiring.'); } chunks.push(value); }
    const all = new Uint8Array(total); let p = 0; for (const b of chunks) { all.set(b, p); p += b.length; } out.set(name, dec.decode(all));
  }
  return out;
}
const unxml = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, h, d, n) => (n ? ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[n.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, parseInt(h || d, h ? 16 : 10)))));
const texts = (s: string) => [...s.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => unxml(m[1])).join('');
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
export async function parseXlsx(file: Uint8Array): Promise<string[][]> {
  const parts = await unzip(file, n => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const first = /<(?:\w+:)?sheet\s([^>]*)>/.exec(parts.get('xl/workbook.xml') || '')?.[1] || '', rel = [...(parts.get('xl/_rels/workbook.xml.rels') || '').matchAll(/<(?:\w+:)?Relationship\s([^>]*)>/g)].map(m => m[1]).find(r => attr(r, 'Id') === attr(first, '(?:\\w+:)?id'));
  const target = rel ? attr(rel, 'Target').replace(/^\/?(?:xl\/)?/, 'xl/') : 'xl/worksheets/sheet1.xml', sheet = parts.get(target); if (!sheet) throw new Error(BAD);
  const shared = [...(parts.get('xl/sharedStrings.xml') || '').matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1].replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '')));
  const rows: string[][] = [];
  for (const r of sheet.matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const row: string[] = []; let next = 0;
    for (const c of r[1].matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const letters = /^[A-Z]+/.exec(attr(c[1] || '', 'r'))?.[0], index = letters ? [...letters].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : next; next = index + 1; if (index >= MAX_COLUMNS) continue;
      const body = c[2] || '', type = attr(c[1] || '', 't'), formula = /<(?:\w+:)?f(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?f>)/.exec(body), value = unxml(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(body)?.[1] || '');
      while (row.length < index) row.push('');
      row[index] = formula ? `=${unxml(formula[1] || '')}` : type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? texts(body) : !type || type === 'n' ? (value && Number.isFinite(Number(value)) ? String(Number(value)) : value) : value;
    }
    if (row.some(x => x?.trim())) rows.push(row);
    if (rows.length > MAX_ROWS) throw new Error('Faylda 2 000 dan koʻp satr bor. Uni boʻlib yuklang.');
  }
  return rows;
}
