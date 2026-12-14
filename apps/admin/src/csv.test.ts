import { describe, expect, it } from 'vitest';
import { csvCell, parseCsv, toCsv, wholeNumber } from './csv';

describe('admin CSV', () => {
  it('quotes separators, quotes and line breaks', () => {
    expect(csvCell('oddiy')).toBe('oddiy');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('1\n2')).toBe('"1\n2"');
    expect(csvCell(59000)).toBe('59000');
    expect(csvCell(null)).toBe('');
  });
  it('neutralises spreadsheet formulas in text cells', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+998901112233')).toBe("'+998901112233");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell(-5)).toBe('-5');
  });
  it('round-trips through parseCsv with BOM and CRLF', () => {
    const csv = toCsv([['id', 'nomi', 'narx'], [1, 'Gʻilof, qora', 30000], [2, 'Say "hi"', 1000]]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(parseCsv(csv)).toEqual([['id', 'nomi', 'narx'], ['1', 'Gʻilof, qora', '30000'], ['2', 'Say "hi"', '1000']]);
  });
  it('reads semicolon files saved by Excel and skips empty lines', () => {
    expect(parseCsv('id;narx;qoldiq\n5;"1 000";3\n\n')).toEqual([['id', 'narx', 'qoldiq'], ['5', '1 000', '3']]);
  });
  it('accepts only whole non-negative numbers', () => {
    expect(wholeNumber('1 000 000')).toBe(1000000);
    expect(wholeNumber('59000')).toBe(59000);
    expect(wholeNumber('12.5')).toBeNull();
    expect(wholeNumber('-3')).toBeNull();
    expect(wholeNumber('')).toBeNull();
    expect(wholeNumber('abc')).toBeNull();
  });
});
