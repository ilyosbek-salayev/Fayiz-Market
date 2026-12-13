import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { formatMoney, formatTashkent, missingRu, ruPlural, setLangForTests, t } from '../../packages/ui/src/i18n';
import { RU } from '../../packages/ui/src/i18n-ru';

/** Every literal key passed to t() in the customer app and the shared UI it renders. */
function sourceKeys(): string[] {
  const dirs = ['apps/customer/src', 'packages/ui/src'], keys = new Set<string>();
  for (const dir of dirs) for (const f of readdirSync(dir)) {
    if (!/\.tsx?$/.test(f) || /\.test\.|i18n-ru/.test(f)) continue;
    const src = ts.createSourceFile(f, readFileSync(join(dir, f), 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node) => { if (ts.isCallExpression(n) && n.expression.getText(src) === 't' && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) keys.add(n.arguments[0].text); ts.forEachChild(n, visit); };
    visit(src);
  }
  return [...keys];
}

describe('customer localisation (uz source, ru translation)', () => {
  afterEach(() => setLangForTests('uz'));
  it('has a Russian entry for every UI string in the source', () => {
    const keys = sourceKeys();
    expect(keys.length).toBeGreaterThan(450);
    expect(missingRu(keys)).toEqual([]);
  });
  it('keeps placeholders in every translation', () => {
    for (const [key, value] of Object.entries(RU)) for (const v of Array.isArray(value) ? value : [value]) {
      for (const p of key.match(/\{\d\}/g) || []) expect(v, key).toContain(p);
    }
  });
  it('returns Uzbek by default and Russian when chosen, with plural forms', () => {
    expect(t('Savat')).toBe('Savat');
    expect(t('{0} ta mahsulot', 5)).toBe('5 ta mahsulot');
    setLangForTests('ru');
    expect(t('Savat')).toBe('Корзина');
    expect([1, 2, 5, 11, 21, 22, 25].map(n => t('{0} ta mahsulot', n))).toEqual(['1 товар', '2 товара', '5 товаров', '11 товаров', '21 товар', '22 товара', '25 товаров']);
    expect(t('Unknown server text')).toBe('Unknown server text');
    expect(ruPlural(112)).toBe(2);
  });
  it('formats money and Tashkent time in both languages', () => {
    const d = new Date('2026-12-13T10:05:00Z');
    expect(formatMoney(1234567)).toBe('1 234 567 soʻm');
    expect(formatTashkent(d)).toBe('13-dekabr 2026, 15:05');
    setLangForTests('ru');
    expect(formatMoney(59000)).toBe('59 000 сум');
    expect(formatTashkent(new Date('2026-12-31T20:30:00Z'))).toBe('1 января 2027, 01:30');
  });
});
