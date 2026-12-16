# Catalogue search and similar products (V2.0 Phase 12, flag `smart_search`, off)

Code: `apps/api/src/search.ts`, `catalog-public.ts`; data: `search_docs`, `search_stale` (migration 0015). Address search is a
different thing (Phase 05, on the device).

## How an answer is made

| Step | Rule |
|---|---|
| Same spelling for everybody | case, every apostrophe, Cyrillic → Latin, `x` = `h`, `ye` = `e`; `%`, `_`, quotes are separators |
| First | a whole SKU or barcode of a visible product; then the exact name |
| Then | whole word in the name → start of a name word → category, variant, characteristic → description → part of the name |
| All words must be found | each word also in its stem and its synonyms (`SYNONYMS`, 16 short groups, direct translations) |
| Nothing found | the nearest words of the catalogue (1 mistake up to 7 letters, 2 from 8); the app says the answer is approximate; numbers are never corrected |
| Limits | 100 characters, 6 words, 500 products, 50 per page; codes are never part of an answer |
| Always from the live tables | hidden / price / stock / promotion / variant filters. Sold-out products stay in the list as before |

`sort=relevance` is sent only by the new app; `newest` from older apps keeps its meaning. `option=Rang:Qora` filters by variant;
`GET /search/options` lists the values. A typed search is not kept in the Worker's 15 s cache, so a hidden product leaves it at
once. The plain list without a text keeps the existing 15 s cache of other isolates; checkout checks every product again.

## Index: measured, not assumed

| Option | Decision |
|---|---|
| FTS5 | **No.** `wrangler d1 export` (D1 format, the backup in DATABASE_POLICY) fails on a database with a virtual table — tried locally |
| One row per word | no: about 60 rows written per product, the first build of 2 000 products would pass a free day's writes |
| One plain row per product, read whole | **chosen**: one small write per changed product, reads as many rows as the old search |

Triggers mark what changed, whichever Worker version wrote it; the next search writes up to 100 rows again. While more are waiting,
the previous search answers. Deleting both tables loses nothing.

### Local numbers (MacBook, workerd + local D1, synthetic catalogue, 15 calls each, median; **not** a promise for Cloudflare)

| Products | Old search | New, one or two words | New, with typos | First build |
|---|---|---|---|---|
| 500 | 2–3 ms | 4–5 ms | 7 ms | 0,1 s |
| 2 000 | 3–4 ms | 7–16 ms | 26 ms | 0,5 s |
| 5 000 | 5–6 ms | 20–37 ms | 63 ms | 2,7 s |

Since Phase 14 each product is read once per search, not once per spelling: 579 rows for 500 products, 2 313 for 2 000 (before 6 203 and
61 021, pictures included); 2 000 products take 5–10 ms. The order of the answers is the same (`compare.mjs`, 68 texts).

The old search is faster because it finds less: «чехол», «telfon gilof», «telefon g'ilofi samsung» gave 0 products, now 50 / 50 / 17
of 500. SQL statements per search: 2 before, 5 now, 7 with a correction. HTTP: one request per pause in typing (350 ms); suggestions
come from that same answer. Above about 5 000 products measure again on staging.

## Similar products

Same category (100), same words in the name (20 each), same characteristic (10 each); visible, in stock, each once, today's price.
No sales statistics, nothing personal. Nothing similar → the section is not shown.
