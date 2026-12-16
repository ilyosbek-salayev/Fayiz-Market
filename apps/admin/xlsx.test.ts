import { execFileSync } from 'node:child_process';
import { deflateRawSync } from 'node:zlib';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseXlsx, toXlsx } from './src/xlsx';

/** A compressed archive as Excel writes it (deflate, shared strings, its own part names). */
function archive(files: Record<string, string>) {
  const parts: Buffer[] = [], central: Buffer[] = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = deflateRawSync(raw), head = Buffer.alloc(30), dir = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(data.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(offset, 42);
    parts.push(head, n, data); central.push(dir, n); offset += 30 + n.length + data.length;
  }
  const c = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(c.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, c, end]));
}
const book = (sheet: string, extra: Record<string, string> = {}) => archive({ 'xl/workbook.xml': '<workbook xmlns:r="x"><sheets><sheet name="A" sheetId="3" r:id="rId9"/><sheet name="B" sheetId="4" r:id="rId1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Target="worksheets/sheet1.xml" Id="rId1"/><Relationship Id="rId9" Target="/xl/worksheets/sheet7.xml"/></Relationships>', 'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1"><v>999</v></c></row></sheetData></worksheet>', 'xl/worksheets/sheet7.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`, ...extra });

describe('xlsx', () => {
  const rows = [['sku', 'nomi', 'narx'], ['A-1', 'Oʻzbekcha & <b> "q"', 32_000], ['=1+1', '+998', 0], ['', '  boʻsh joy  ', 4_780_012_345_678]];
  it('writes and reads back text, numbers and gaps', async () => { expect(await parseXlsx(toXlsx(rows))).toEqual(rows.map(r => r.map(String))); });
  it('text that looks like a formula stays text: no formula element is ever written', () => { const raw = new TextDecoder().decode(toXlsx(rows)); expect(raw).toContain('t="inlineStr"'); expect(raw).not.toMatch(/<f[ >]/); });
  it('is a valid archive for the system unzip', () => { const dir = mkdtempSync(join(tmpdir(), 'xlsx-')), file = join(dir, 'a.xlsx'); writeFileSync(file, toXlsx(rows)); expect(execFileSync('unzip', ['-t', file], { encoding: 'utf8' })).toMatch(/No errors detected/); rmSync(dir, { recursive: true }); });
  it('reads what Excel writes: first sheet by its link, shared strings, skipped cells, rich text', async () => {
    const file = book('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"/><c r="B2"><v>3.2E4</v></c><c r="C2" t="b"><v>1</v></c></row>', { 'xl/sharedStrings.xml': '<sst><si><t>sku</t></si><si><r><t>qol</t></r><r><t xml:space="preserve">diq</t></r></si></sst>' });
    expect(await parseXlsx(file)).toEqual([['sku', '', 'qoldiq'], ['', '32000', '1']]);
  });
  it('a formula is reported as a formula, never as its cached result', async () => { expect(await parseXlsx(book('<row r="1"><c r="A1"><f>SUM(1,2)</f><v>3</v></c><c r="B1" t="str"><f>HYPERLINK("x")</f><v>x</v></c></row>'))).toEqual([['=SUM(1,2)', '=HYPERLINK("x")']]); });
  it('refuses other files and archives that unpack too large', async () => {
    await expect(parseXlsx(new TextEncoder().encode('sku,narx\nA,1'))).rejects.toThrow(/oʻqilmadi/);
    await expect(parseXlsx(book('<row r="1"><c r="A1"><v>1</v></c></row>', { 'xl/sharedStrings.xml': ' '.repeat(13_000_000) }))).rejects.toThrow(/juda katta/);
  });
});
