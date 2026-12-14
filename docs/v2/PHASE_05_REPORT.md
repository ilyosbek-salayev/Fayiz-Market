# FAYZ MARKET V2.0 — PHASE 05 HISOBOTI (Phase 04.1 yopilishi + Fayz Map Engine V1)

**Sana:** 2026-12-14 · **Umumiy holat:** PARTIAL — Fayz Map Engine V1 qurilgan, lokal va staging'da sinalgan, production
kodida bor, lekin production'da **oʻchiq** (flaglar `ready: false`). Real qurilma va native build — BLOCKED.

## 1. Phase 04.1 yopilishi — PASS

| Band | Natija |
|---|---|
| Production | `fb707c2` → keyin hujjatlar `a964395` (deployment `69eda3ba`), `verify-production` 16/16 HEALTHY |
| CI | `fb707c2` va `a964395` — «Verify V1» success (APK build ham); Gradle kesh tuzatishi ikki ketma-ket run'da tasdiqlandi |
| Workers Builds check | har push'da «failure» — bu production build emas, ikkinchi sozlama `npx wrangler preview` (CF-BUILD-002, egasi qarori) |
| Hisobot sanogʻi | tuzatildi: 12 IMPLEMENTED (1, 2, 4, 6, 7, 8, 10, 11, 12, 13, 15, 16), 5 PARTIAL (3, 5, 9, 14, 17) |
| Qolgan talablar | backlog: P04-CARRY-1…6 (Phase 07, 11/13, 10, 10/11, 13, 12/13) |
| Release gate / staging | dry-run gate PASS (134 test, migratsiya yoʻq); staging 5/5 |
| D1 / R2 / OrderHub | `89f6ea76…`, `fayz-market-images`, `OrderHub`/`v1-order-hub` — oʻzgarmagan |

## 2. Tanlangan arxitektura

OSM (Geofabrik, MD5 tekshirilgan) → osmium (hudud + bufer) → Planetiler 0.10.2 oʻz sxemasi `fayz-v1` → PMTiles v3 →
mavjud R2 `fayz-market-images` ichida `maps/v1/` → Worker `/maps/v1` (plitka, Range, ETag) → MapLibre (mavjud) oʻz
light/dark uslubi, oʻz shrifti (Noto Sans glyph) va sprite bilan. Oʻz PMTiles oʻquvchisi (`packages/shared/src/pmtiles.ts`)
Worker'da ham, qurilmada ham. Oflayn: IndexedDB. Yangi server, pullik xizmat yoki npm paket yoʻq.
Batafsil: [FAYZ_MAP_ARCHITECTURE.md](FAYZ_MAP_ARCHITECTURE.md).

## 3. Bogʻliqliklar

| Olib tashlangan (mustaqil rejimda) | Saqlangan |
|---|---|
| OpenFreeMap style/plitka/shrift/sprite | OpenFreeMap — flag oʻchiq paytda (hozirgi production xaritasi) |
| Google Maps JS va geocoder (mustaqil rejimda chaqirilmaydi) | Google kaliti — eski rejimda, egasi tanlovi |
| Tashqi teskari geokodlash | Google Maps havolalari («Doʻkonga navigatsiya» — tashqi ilovani foydalanuvchi ochadi) |
| | OpenRouteService — marshrut chizigʻi/masofa (Phase 06) |

## 4. Geografik maʼlumot

| Band | Qiymat |
|---|---|
| Qamrov | Xorazm: Urganch, Xiva va ~20 km bufer, bbox `59.85,40.80,61.95,42.25` |
| Versiya | OSM 2026-12-13T21:20:59Z; manba MD5 `1a9716ad…c89c` |
| Paket | `khorezm.pmtiles` 10 891 197 bayt, SHA-256 `b0bf7a9c481226591204a63fd92e51fc402c74eb559bec30bc042621acda1788`, z4–14, 10 252 plitka |
| Indeks | 533 aholi punkti, 6 123 koʻcha, 73 049 uy raqami, 5 265 POI; 2.87 MB (gzip 0.77 MB) |
| Toʻliq `maps/v1` | 30 fayl, 15.56 MB; oflayn paket 15.5 MB |
| Litsenziya | ODbL atributsiyasi har xaritada (oflayn ham), `LICENSE.txt`, shrift OFL — [MAP_DATA_LICENSES.md](MAP_DATA_LICENSES.md) |

## 5. Tekshiruvlar

| Tekshiruv | Natija |
|---|---|
| Tarmoq: mustaqil rejimda tashqi soʻrov | **0** — lokal suite (barcha sahifalar) va staging R2 bilan PWA'da (11 xarita soʻrovi, hammasi oʻz serverga) |
| Plitka / Range / 416 / 304 / 204 / checksum / prefiks izolyatsiyasi | PASS (lokal 41/41, staging qoʻlda) |
| Oflayn: yuklash, uzilish, davom ettirish (6 soʻrov / 6 boʻlak), tarmoqsiz chizish, oflayn qidiruv, buzilgan paket, oʻchirish | PASS (Chrome) |
| Manzil qidiruvi: koʻcha, uy raqami (aniq), «Хива» kirill, «Xiva» aholi punkti; teskari: uy ≤40 m, koʻcha ≤120 m, aholi punkti | PASS |
| GPS: rad etildi, past aniqlik (±400 m tasdiqlanmaydi), yozma manzil GPS'siz | PASS |
| Yetkazish hududi: 5/8/12 km, tashqarida 409 + ogohlantirish, nuqtasiz manzil qabul, 0 = cheklovsiz, eski admin radiusni oʻchirmaydi | PASS |
| Mijoz / kuryer / kuzatuv (jonli) / admin doʻkon va Sozlamalar → Xarita | PASS |
| 320/360/390/412/768/1280, light/dark, uz/ru, zoom tugmalari ≥ 44 px, atributsiya koʻrinadi | PASS |
| Flag oʻchiq: eski xarita, `/maps` soʻrovi yoʻq | PASS |
| Ishlash (headless, dasturiy WebGL) | birinchi kadr 2.4 s lokal, 1.6 s staging; staging plitka ~1 s (R2 EEUR) |

## 6. Avtomatlashtirilgan testlar (yangi bundle'lar)

| Suite | Natija |
|---|---|
| typecheck · unit | PASS · 141/141 (PMTiles 7 ta qoʻshildi) |
| API (10 suite) + integration | 517/517 (phase05 41) + 38/38 |
| phase05-ui · phase041-ui · phase04-ui | 42/42 · 78/78 · 51/51 |
| customer-v2 40, customer-pwa 12, admin-pwa 16, pickup 5, analytics 15, real-device-fixes 100, v124 22, about 14, v1-storefront 78, regress 43, expansion 54 | barchasi PASS |
| Vizual audit (176 ekran) | admin 0 kichik matn / 0 kesilish / 0 kichik tugma; qolgan topilmalar Phase 04.1 dagi notoʻgʻri topilmalar bilan bir xil |

## 7. Cloudflare va xarajat

R2 hozir 7.23 MB + xarita 15.56 MB (10 GB bepul). Bitta xarita ochilishi ≈ 15 Worker soʻrovi = R2 B-klass; qayta ochish
qurilma keshidan. 300 ochilish/kun ≈ 4 500 soʻrov/kun (bepulning 4.5 %), B-klass ≈ 135 ming/oy (1.4 %). Tile'lar D1'ga
tegmaydi. **Qoʻshimcha oylik xarajat: 0 USD** — [MAP_RESOURCE_BUDGET.md](MAP_RESOURCE_BUDGET.md).

## 8. Flaglar va deploy

| Flag | Lokal QA | Staging | Production |
|---|---|---|---|
| `map_engine`, `map_offline`, `map_search` | yoqilgan (preview) | yoqilgan (preview, staging D1) | **oʻchiq, yoqib boʻlmaydi** (`ready: false`) |

Commit / push / production — pastdagi «Holat» boʻlimida.

## 9. Real qurilma va native

| Band | Holat |
|---|---|
| Android/iPhone real qurilma, real GPS | NOT TESTED |
| Android APK (yangi bundle bilan) | BLOCKED — Mac'da Android SDK yoʻq (faqat platform-tools); SDK oʻrnatish litsenziya qabulini talab qiladi. OpenJDK 21 endi bor. versionCode: customer 15, admin 14 — oʻzgarmagan |
| Electron desktop, iPhone PWA oflayn | NOT TESTED |

Native ilovalar Cloudflare deploy bilan yangilanmaydi: Admin PWA va mijoz PWA serverdan yangilanadi, APK'lar yangi build talab qiladi.

## 10. Blokerlar va xavflar

- Production'da yoqish (MAP-001): real qurilma sinovi + yangi APK + flagni `ready` qilish — egasi.
- Workers bepul kunlik 100 000 soʻrov API bilan umumiy; juda katta trafikda limit (alternativalar budjetda).
- Staging plitka kechikishi ~1 s (R2 EEUR); kesh `*.workers.dev` da yoʻq — qurilma keshi ishlatiladi.
- Avvalgi xavflar saqlanadi: Workers CPU, rate limiting, build bogʻliqliklari, imzo kaliti, real qurilma QA, CF-BUILD-002.
- Shaxsiy maʼlumot: xarita arxivlariga faqat OSM kiradi; mijoz manzillari qurilmada va buyurtmada (avvalgidek). Oʻzbekiston
  shaxsiy maʼlumotlar qonunchiligi boʻyicha joylashuvni saqlash/lokalizatsiya talablari egasi va yurist bilan tasdiqlanmagan
  (docs/LEGAL_DATA_PROTECTION.md) — production'da yoqishdan oldin koʻrib chiqish kerak.

## 11. Phase 06 tayyorgarligi

[PHASE_06_PREPARATION.md](PHASE_06_PREPARATION.md): oʻz yoʻl grafi, marshrut, burilishma-burilish, ETA, oflayn
marshrut. Phase 06 boshlanmadi.

## Holat

| Band | Natija |
|---|---|
| Git | `e1329d0` (kod) push qilingan `main` ga; tarix qayta yozilmagan |
| Production deploy | Workers Builds → deployment `7cf298cc`, `/health` commit `e1329d0` |
| Production tekshiruvi | `verify-production` 16/16 HEALTHY; Admin va mijoz PWA 200; `/storefront.maps.engine = legacy`; `/maps/v1/*` → 404 FEATURE_DISABLED (xarita oʻchiq) |
| CI | «Verify V1» success (APK build bilan), production-verify success |
| Production R2 | `maps/v1/` ga 30 obyekt yuklandi (15.56 MB); manifest va arxiv qayta oʻqildi, SHA-256 mos; boshqa obyektlarga tegilmadi |
| Staging | deploy 5/5; R2 `maps/v1/` 30 obyekt; flaglar staging D1'da yoqilgan — egasi staging'da sinab koʻrishi mumkin |
| Phase 06 | boshlanmadi |
