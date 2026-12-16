// Catalogue search (V2.0 Phase 12, flag `smart_search`): Uzbek Latin, Cyrillic and Russian spelling, any apostrophe, word starts,
// simple typos, a small synonym list, SKU and barcode. With the flag off GET /products works as before.
//
//  • `search_docs` holds one row of normalised words per product. Triggers (migration 0015) mark what changed in `search_stale`;
//    the next search writes those rows again. It is an index only: hidden products, prices, stock and promotions are always read
//    from the live tables by the caller, so a product hidden a moment ago can never come back from here.
//  • Why not FTS5: `wrangler d1 export` (the backup in docs/DATABASE_POLICY.md) refuses databases with virtual tables.
//  • Every value is a bound parameter; LIKE is not used, so % and _ are ordinary characters. Numbers: docs/v2/SEARCH.md
import { productOptionValues } from './catalog';

const CYR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h' };
/** One spelling for «Gʻilof», «g'ilof», «ғилоф»; «x» and «h», «ye» and «e» are written interchangeably by customers. */
export const foldText = (raw: string) => raw.toLowerCase().replace(/[ʻʼ‘’`´'ʹ′]/g, '').replace(/[а-яёўқғҳ]/g, ch => CYR[ch] ?? ch)
  .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/x/g, 'h').replace(/ye/g, 'e').replace(/[^a-z0-9]+/g, ' ').trim();
export const wordsOf = (raw: string) => foldText(raw).split(' ').filter(Boolean);

/**
 * Words that mean the same goods. Direct translations only; the list waits for the owner's approval with the flag.
 * `*` = any ending (Russian cases and genders). The Uzbek word comes first.
 */
export const SYNONYMS: string[][] = [
  ['gilof', 'chehol*', 'chehl*', 'case', 'cover'], ['quloqchin', 'naushnik*', 'headphones', 'earphones'], ['quvvatlagich', 'zaryad*', 'charger'],
  ['kabel', 'cable', 'shnur*', 'provod*'], ['oyna', 'stekl*', 'glass'], ['himoya', 'zashitn*', 'protective'], ['ushlagich', 'derjatel*', 'holder'],
  ['soat', 'chasi', 'chasov', 'watch'], ['klaviatura', 'keyboard'], ['sichqoncha', 'mish', 'mishka', 'mouse'], ['kolonka', 'karnay', 'speaker'],
  ['qora', 'chern*', 'chyorn*', 'black'], ['oq', 'beliy', 'belaya', 'beloe', 'white'], ['kok', 'siniy', 'sinyaya', 'sinee', 'blue'], ['qizil', 'krasn*', 'red'], ['shaffof', 'prozrachn*', 'transparent'],
];
const inGroup = (word: string, entry: string) => (entry.endsWith('*') ? word.startsWith(entry.slice(0, -1)) : word === entry);
const ENDING = /(larini|laridan|lariga|larda|larni|larga|lari|lar|ning|dan|ga|da|ni|si|i)$/;

/** One spelling to look for: `p` is what it costs, `x` = only as a whole word. */
export type Spelling = { t: number; w: string; p: number; x: 0 | 1 };
export function spellings(words: string[]): Spelling[] {
  const out: Spelling[] = [];
  words.forEach((word, t) => {
    // A single letter matches a word start only while it is being typed (the last word).
    out.push({ t, w: word, p: 0, x: word.length === 1 && t < words.length - 1 ? 1 : 0 });
    const stem = word.replace(ENDING, ''); const base = stem !== word && stem.length >= 4 ? stem : word;
    if (base !== word) out.push({ t, w: base, p: 10, x: 0 });
    for (const group of SYNONYMS) if (group.some(e => inGroup(word, e) || inGroup(base, e))) for (const e of group) { const w = e.replace('*', ''); if (w !== word && w !== base) out.push({ t, w, p: 15, x: w.length < 4 ? 1 : 0 }); }
  });
  return out;
}

/** Edits (insert, delete, replace, swap) that turn `typed` into some beginning of `word`; stops above `max`. */
export function editsToStart(typed: string, word: string, max: number): number {
  if (word.length < typed.length - max) return max + 1;
  const w = word.slice(0, typed.length + max); let before: number[] = [], prev = Array.from({ length: w.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= w.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (typed[i - 1] === w[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === w[j - 2] && typed[i - 2] === w[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = prev; prev = row;
  }
  return Math.min(...prev);
}
/** Closest words of the catalogue for the typed words it does not know; null when one of them has nothing near it. */
export function corrections(words: string[], known: Iterable<string>): Spelling[] | null {
  const all = [...known], out: Spelling[] = [];
  for (const [t, word] of words.entries()) {
    const own = spellings(words).filter(s => s.t === t);
    if (own.some(s => all.some(k => (s.x ? k === s.w : k.startsWith(s.w))))) { out.push(...own); continue; }
    const max = word.length < 4 || /^\d+$/.test(word) ? 0 : word.length < 8 ? 1 : 2; if (!max) return null;
    const near = all.filter(k => k.length >= 3 && (word.length > 5 || k[0] === word[0])).map(k => ({ k, d: editsToStart(word, k, max) })).filter(x => x.d <= max).sort((a, b) => a.d - b.d || a.k.length - b.k.length).slice(0, 5);
    if (!near.length) return null;
    for (const { k, d } of near) out.push({ t, w: k, p: 20 * d, x: 0 });
  }
  return out;
}

const line = (words: string[]) => (words.length ? ` ${words.join(' ')} ` : ' ');
const unique = (words: string[], max: number) => [...new Set(words)].slice(0, max);
const MAX_WORDS = 6, MAX_FOUND = 500, BATCH = 100;

/** Writes the index rows of products that changed. Returns false while more are waiting than one request should handle. */
export async function refreshIndex(db: D1Database): Promise<boolean> {
  const stale = (await db.prepare('SELECT product_id AS id,mark FROM search_stale LIMIT ?').bind(BATCH + 1).all<{ id: number; mark: number }>()).results;
  if (!stale.length) return true;
  const part = stale.slice(0, BATCH), ids = JSON.stringify(part.map(s => s.id));
  const [products, variants] = await db.batch([
    db.prepare('SELECT p.id,p.name,p.description,p.attributes,c.name AS category FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id IN (SELECT value FROM json_each(?))').bind(ids),
    db.prepare('SELECT product_id AS id,options FROM product_variants WHERE active=1 AND product_id IN (SELECT value FROM json_each(?))').bind(ids),
  ]);
  const values = new Map<number, string[]>();
  for (const v of variants.results as { id: number; options: string }[]) values.set(v.id, [...(values.get(v.id) || []), ...productOptionValues(v.options)]);
  const docs = (products.results as { id: number; name: string; description: string; attributes: string; category: string }[]).map(p => ({
    i: p.id, n: line(wordsOf(p.name).slice(0, 40)),
    g: line(unique([p.category, ...(values.get(p.id) || []), ...productOptionValues(p.attributes)].flatMap(wordsOf), 60)), b: line(unique(wordsOf(p.description.slice(0, 4000)), 120)),
  }));
  await db.batch([
    db.prepare("INSERT INTO search_docs(product_id,name,tags,body) SELECT value->>'i',value->>'n',value->>'g',value->>'b' FROM json_each(?) WHERE EXISTS(SELECT 1 FROM products WHERE id=value->>'i') ON CONFLICT(product_id) DO UPDATE SET name=excluded.name,tags=excluded.tags,body=excluded.body").bind(JSON.stringify(docs)),
    // Only what was read: a product changed again meanwhile has a new mark and stays in the queue.
    db.prepare("DELETE FROM search_stale WHERE EXISTS(SELECT 1 FROM json_each(?) j WHERE j.value->>'id'=product_id AND j.value->>'mark'=mark)").bind(JSON.stringify(part)),
  ]);
  return stale.length <= BATCH;
}

/**
 * Best place of each typed word in a product: whole word in the name, start of a name word, category / variant / characteristic,
 * description, and last any part of the name (what the previous LIKE search also found). All words must be found.
 * The spellings are written into the statement as places in the bound JSON list, so each product is read once. Joining the list
 * as a table read every product once per spelling (5 088 rows for one word in 500 products).
 */
function rankSql(list: Spelling[], words: number): string {
  const place = ({ w, p, x }: Spelling, i: number) => {
    const word = `(?1->>'$[${i}]')`, start = `' '||${word}`, whole = `' '||${word}||' '`, part = w.length > 2, less = Math.trunc(Number(p)), fifth = Math.trunc(less / 5);
    const places = [`WHEN instr(d.name,${whole})>0 THEN ${100 - less}`, x ? '' : `WHEN instr(d.name,${start})>0 THEN ${85 - less}`, `WHEN instr(d.tags,${whole})>0 THEN ${60 - less}`, x ? '' : `WHEN instr(d.tags,${start})>0 THEN ${50 - less}`,
      `WHEN instr(d.body,${whole})>0 THEN ${25 - fifth}`, part ? `WHEN instr(d.body,${start})>0 THEN ${20 - fifth} WHEN instr(d.name,${word})>0 THEN ${15 - fifth}` : ''].join(' ');
    return `(CASE ${places} ELSE 0 END${less === 0 ? `+(instr(d.name,${start})=1)*5` : ''})`;
  };
  const best = Array.from({ length: words }, (_, t) => { const places = list.flatMap((s, i) => (s.t === t ? [place(s, i)] : [])); return places.length > 1 ? `max(${places.join(',')})` : places[0] ?? '0'; });
  return `WITH found AS NOT MATERIALIZED (SELECT d.product_id AS id,d.name=?2 AS same,${best.map((b, t) => `${b} AS s${t}`).join(',')} FROM search_docs d)
    SELECT f.id,${best.map((_, t) => `f.s${t}`).join('+')}+1000*f.same AS score FROM found f CROSS JOIN products p ON p.id=f.id AND p.active=1 WHERE ${best.map((_, t) => `f.s${t}>0`).join(' AND ')} ORDER BY score DESC,f.id DESC LIMIT ${MAX_FOUND}`;
}

export type Found = { ids: number[]; /** nothing matched as typed: these are the nearest words */ approx: boolean };
/** Ranked product ids for a typed text; null = the text has no letters or digits, or the index is still being built. */
export async function searchProducts(db: D1Database, query: string): Promise<Found | null> {
  const words = wordsOf(query).slice(0, MAX_WORDS); if (!words.length) return null;
  if (!await refreshIndex(db)) return null;
  const code = query.trim(), rank = (list: Spelling[]) => db.prepare(rankSql(list, words.length)).bind(JSON.stringify(list.map(x => x.w)), line(words));
  const [exact, ranked] = await db.batch([
    // A whole SKU or barcode of something customers can see. The codes themselves are never part of an answer.
    db.prepare(`SELECT DISTINCT k.product_id AS id FROM (SELECT product_id,variant_id FROM stock_items WHERE sku=?1 UNION ALL SELECT product_id,variant_id FROM stock_barcodes WHERE code=?2) k
      JOIN products p ON p.id=k.product_id AND p.active=1 WHERE k.variant_id=0 OR EXISTS(SELECT 1 FROM product_variants v WHERE v.id=k.variant_id AND v.active=1)`).bind(code.toUpperCase(), code),
    rank(spellings(words)),
  ]);
  const first = (exact.results as { id: number }[]).map(r => r.id), rest = (ranked.results as { id: number }[]).map(r => r.id);
  if (first.length || rest.length) return { ids: [...first, ...rest.filter(id => !first.includes(id))], approx: false };
  const known = new Set((await db.prepare('SELECT d.name||d.tags AS w FROM search_docs d JOIN products p ON p.id=d.product_id AND p.active=1').all<{ w: string }>()).results.flatMap(r => r.w.split(' ')).filter(Boolean));
  const near = corrections(words, known); if (!near) return { ids: [], approx: false };
  const ids = (await rank(near).all<{ id: number }>()).results.map(r => r.id);
  return { ids, approx: ids.length > 0 };
}

/**
 * «Oʻxshash mahsulotlar»: same category, shared characteristics or shared words of the name — active and in stock, each once.
 * No sales statistics and nothing personal. Returns ids in order; the caller reads today's price and stock.
 */
export async function similarIds(db: D1Database, product: { id: number; name: string; categoryId: number }, inStock: string, limit: number): Promise<number[]> {
  await refreshIndex(db);
  const words = unique(wordsOf(product.name).filter(w => w.length > 2 && !/^\d+$/.test(w)), 10);
  const read = async (where: string) => (await db.prepare(`SELECT p.id,(p.category_id=?2)*100+(${words.map((_, i) => `COALESCE(instr(d.name,' '||(?3->>'$[${i}]')||' ')>0,0)`).join('+') || '0'})*20
      +(SELECT COUNT(*) FROM json_each(CASE p.attributes WHEN '[]' THEN NULL ELSE p.attributes END) a JOIN products me ON me.id=?1 JOIN json_each(me.attributes) b ON b.value->>'name'=a.value->>'name' AND b.value->>'value'=a.value->>'value')*10 AS score
    FROM products p LEFT JOIN search_docs d ON d.product_id=p.id WHERE ${where} AND p.active=1 AND p.id!=?1 AND ${inStock}>0 AND score>0 ORDER BY score DESC,p.featured DESC,p.id DESC LIMIT ?4`)
    .bind(product.id, product.categoryId, JSON.stringify(words), limit).all<{ id: number }>()).results.map(r => r.id);
  // The category weighs most, so a full shelf of it is the answer; the whole catalogue is read only when it is not enough.
  const near = await read('p.category_id=?2'); return near.length >= limit ? near : read('1=1');
}
