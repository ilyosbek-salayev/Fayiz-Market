import { describe, expect, it } from 'vitest';
import { corrections, editsToStart, foldText, spellings, SYNONYMS, wordsOf } from './search';

describe('search words', () => {
  it('writes every apostrophe, alphabet and case the same way', () => {
    const want = 'telefon gilofi';
    for (const v of ['Telefon gʻilofi', "telefon g'ilofi", 'TELEFON G‘ILOFI', 'Telefon g’ilofi', 'telefon g`ilofi', 'Телефон ғилофи', 'telefon gilofi']) expect(foldText(v)).toBe(want);
    expect(foldText('Чехол')).toBe('chehol'); expect(foldText('Xiaomi')).toBe(foldText('Hiaomi')); expect(foldText('Ўзбекистон')).toBe(foldText('Oʻzbekiston'));
  });
  it('treats %, _, quotes and SQL as separators, never as patterns', () => {
    expect(wordsOf("50% _pax'ta_ \"a\" ; DROP--")).toEqual(['50', 'pahta', 'a', 'drop']);
    expect(wordsOf('%')).toEqual([]); expect(wordsOf('_ _ …')).toEqual([]);
  });
  it('adds the stem and the synonyms, each for its own word', () => {
    const s = spellings(wordsOf('qora chehollar'));
    expect(s.filter(x => x.t === 1).map(x => x.w)).toEqual(expect.arrayContaining(['chehollar', 'chehol', 'gilof']));
    expect(s.filter(x => x.t === 0).map(x => x.w)).toEqual(expect.arrayContaining(['qora', 'chern']));
    expect(s.find(x => x.w === 'oq')).toBeUndefined();
  });
  it('a single letter starts a word only at the end of the text', () => { expect(spellings(['c', 'kabel'])[0].x).toBe(1); expect(spellings(['kabel', 'c']).find(x => x.t === 1)!.x).toBe(0); });
  it('synonyms are already folded, so they can match', () => { for (const w of SYNONYMS.flat()) expect(foldText(w.replace('*', ''))).toBe(w.replace('*', '')); });
  it('counts typing mistakes against the beginning of a word', () => {
    expect(editsToStart('telfon', 'telefon', 1)).toBe(1); expect(editsToStart('qulqochin', 'quloqchin', 2)).toBeLessThanOrEqual(2);
    expect(editsToStart('gliof', 'gilofi', 1)).toBe(1); expect(editsToStart('soat', 'kabel', 1)).toBe(2);
  });
  it('corrects only unknown words and gives up when nothing is near', () => {
    const known = ['telefon', 'gilofi', 'samsung', 'a55'];
    expect(corrections(['telfon', 'samsung'], known)!.map(x => x.w)).toEqual(['telefon', 'samsung']);
    expect(corrections(['telefon', 'zzzzzz'], known)).toBeNull();
    expect(corrections(['a56'], known)).toBeNull(); // a model number is never «corrected»
  });
});
