// CSV for Admin export/import (V2.0 Phase 04.1). RFC 4180 quoting, UTF-8 BOM so Excel shows Uzbek letters, and
// formula-injection protection: a text cell that starts with = + - @ (or a tab/CR) is prefixed with an apostrophe.
export type Cell = string | number | boolean | null | undefined;

const RISKY = /^[=+\-@\t\r]/;

export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? '1' : '0';
  let text = String(value);
  if (RISKY.test(text)) text = `'${text}`;
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (rows: Cell[][]): string => '﻿' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

/** Parses CSV text (comma or semicolon — Excel in some locales saves with «;»). Quotes, doubled quotes, CRLF and BOM. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^﻿/, '');
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(c => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(c => c.trim() !== '')) rows.push(row);
  return rows;
}

/** Whole non-negative number from a cell: spaces/non-breaking spaces as thousands separators are allowed. */
export function wholeNumber(raw: string | undefined): number | null {
  const clean = String(raw ?? '').replace(/[\s  ]/g, '').replace(/^'/, '');
  return /^\d{1,10}$/.test(clean) ? Number(clean) : null;
}
