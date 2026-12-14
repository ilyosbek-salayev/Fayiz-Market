// Fayz Map Engine V1 — search text normalisation shared by the index builder (scripts/maps/build-search.mjs, run by
// Node with type stripping) and the in-app search (map-search.ts). Uzbek Latin, Uzbek/Russian Cyrillic and common
// spelling variants («oʻ / o' / o’», «x / kh», «ko'chasi / kuchasi / улица») all reduce to one comparable form.
const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '',
  э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h', і: 'i', ү: 'u', ә: 'a', ө: 'o', ң: 'n',
};
/** Street-type words that people write in many ways; they still have to match, but in one spelling. */
const SYNONYMS: Record<string, string> = {
  kuchasi: 'kochasi', kocha: 'kochasi', kuch: 'kochasi', ulitsa: 'kochasi', ul: 'kochasi', street: 'kochasi', st: 'kochasi',
  maxalla: 'mahalla', mahallasi: 'mahalla', maxallasi: 'mahalla', mfy: 'mahalla', mahalle: 'mahalla',
  prospekt: 'shohkochasi', prospekti: 'shohkochasi', avenue: 'shohkochasi', shoh: 'shohkochasi',
  tor: 'torkocha', proyezd: 'torkocha', pereulok: 'torkocha', per: 'torkocha',
  gorod: 'shahar', city: 'shahar', tuman: 'tumani', rayon: 'tumani', district: 'tumani',
};

export function normalizeText(input: string): string {
  let s = (input || '').toLowerCase().normalize('NFC');
  s = [...s].map(ch => CYR[ch] ?? ch).join('');
  s = s.replace(/[ʻʼ’‘`´'ʹ]/g, '')           // oʻ / g' apostrophes
    .replace(/[ğ]/g, 'g').replace(/[ş]/g, 'sh').replace(/[ç]/g, 'ch').replace(/[ö]/g, 'o').replace(/[ü]/g, 'u')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/kh/g, 'x').replace(/№/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  return s;
}

/** Normalised tokens with street-type synonyms unified. */
export function tokens(input: string): string[] {
  return normalizeText(input).split(' ').filter(Boolean).map(t => SYNONYMS[t] ?? t);
}

/** House numbers compare without spaces/case («2 A» = «2a», Cyrillic letters transliterated). */
export const normalizeHouse = (s: string) => normalizeText(s).replace(/\s+/g, '');
