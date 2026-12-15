# FAYZ MARKET V2.0 — PHASE 06 HISOBOTI (Fayz Independent Navigation Engine V1)

**Sana:** 2026-12-14 · **Umumiy holat:** PARTIAL — navigatsiya dvigateli qurilgan, real Xorazm grafida va brauzerda
sinalgan, production kodiga kiradi, lekin production'da **oʻchiq** (barcha navigatsiya flaglari `ready: false`).
Real qurilma, real GPS va dala sinovi — NOT TESTED / BLOCKED.

## 1. Tanlangan arxitektura

Xom OSM ekstrakti → `build-graph.mjs` → `fayz-graph-1` binar graf (gzip, SHA-256, takrorlanuvchi) → R2 `maps/v1/`
(manifestda alohida `graph` yozuvi) → kuryer qurilmasida Web Worker: graf, A* marshrut, manevrlar, GPS filtri, yoʻlga
moslash, ETA, chetlashish va qayta hisoblash. Worker (server) faqat kichik JSON'ni tekshiradi va R2 `nav/` (xususiy)
ichida saqlaydi. Tashqi yoki pullik marshrut API, doim ishlab turadigan server yoʻq.
Batafsil: [FAYZ_NAVIGATION_ARCHITECTURE.md](FAYZ_NAVIGATION_ARCHITECTURE.md).

## 2. Muqobillar va nega oʻz dvigatelimiz

OSRM/Valhalla/GraphHopper — server kerak (Workers'da imkonsiz, pullik hosting); WASM dvigatellar — katta bundle va
past darajali Android uchun xotira xavfi; Google/Mapbox/Yandex/ORS — tashqi pullik bogʻliqlik. Bitta viloyat grafi
6 MB (gzip) va marshrut p50 2.4 ms / p95 23 ms boʻlgani uchun TypeScript dvigatel eng sodda va nazoratli yechim.
GraphHopper 11.1 faqat **mustaqil etalon** sifatida lokal (`localhost`) ishlatildi.

## 3. Ma'lumot sifati (Xorazm, OSM 2026-12-13)

| Band | Qiymat |
|---|---|
| Graf | 83 706 tugun, 107 025 boʻlak, 214 050 yoʻnalishli qirra, 1 711 koʻcha nomi; 6 003 493 bayt; SHA-256 `6b3d05a9…ac3`; versiya `2026-12-13-g1` |
| Burilish cheklovlari | 9 ta relatsiya, 9 tasi qoʻllandi (0 xato, 0 shartli) |
| Toʻsiqlar | 184 tugun (8 tasi nomaʼlum qiymat — avtomobil uchun yopiq deb olinadi), 8 596 ta kanal/devor chizigʻi |
| Bogʻlanganlik | avtomobil tarmogʻining 97.2 % i bitta komponentda |
| Manzillar («73 049» masalasi) | Phase 05 indeksi yopiq yoʻllarni ikki marta sanagan. Toʻgʻrisi: **36 642** manzil yozuvi (36 440 OSM obyekti), 36 581 noyob; koʻcha bilan 26 201 (71.5 %), geometriyali koʻcha bilan 23 933 (65.3 %). «73» degan alohida son repozitoriyda topilmadi |
| Qamrov (yoʻl uzunligidan) | tezlik chegarasi 0.7 %, oneway 2.6 %, access 0.1 %, sirt 13.3 %, nom 7.1 %; binolarning 0.93 % ida kirish (entrance) |

## 4. Asosiy natijalar

| Band | Natija |
|---|---|
| Unit testlar (navigatsiya 56 + flaglar) | PASS |
| Regional 116 marshrut (Urganch, Xiva, qishloqlar, 4 profil, 9 ta real cheklov) | 113 ROUTE_READY + 3 ta kutilgan status; **qonuniylik buzilishi 0**; p50 2.4 ms, p95 22.9 ms |
| GraphHopper bilan solishtirish | 86 tadan 83 tasi ±25 %, 69 tasi ±10 % ichida; farqlar tushuntirilgan (Ichan-qalʼa devori, teng vaqtli yoʻllar, ustma-ust OSM yoʻli) |
| API (`phase06-verify`) | PASS 62/62 |
| Brauzer (`phase06-ui`, simulyatsiya qilingan GPS) | PASS 31/31 (EMULATION) — oflayn marshrut ham |
| Toʻliq regressiya | quyida, §8 |

## 5. Modullar holati

| Modul | Holat |
|---|---|
| Road Graph Engine, Routing Engine (profil, cheklovlar, toʻsiqlar, yopiq yoʻllar) | IMPLEMENTED |
| GPS Intelligence, Map Matching, Dynamic ETA | IMPLEMENTED (dala kalibrovkasi NOT TESTED) |
| Road Intelligence (yopiq yoʻllar, kuryer xabari → admin tasdigʻi) | IMPLEMENTED |
| Turn-by-turn (uz/ru, ixtiyoriy qurilma ovozi, oʻchirish) | IMPLEMENTED (ovoz real qurilmada NOT TESTED) |
| Offline Routing (graf oflayn paketda) | IMPLEMENTED (Chrome'da PASS; Android/iPhone NOT TESTED) |
| Route Sync (versiyali shartnoma, mijozga ETA) | IMPLEMENTED; production'da yoqishdan oldin yuridik koʻrib chiqish kerak |
| Kirish-joyiga (entrance) qarab yoʻnaltirish | PARTIAL — OSM maʼlumoti 0.93 %; Phase 07 (NAV-003) |

## 6. Flaglar

| Flag | Bogʻliqlik | Lokal QA / staging | Production |
|---|---|---|---|
| `navigation` | `map_engine` | preview | oʻchiq, yoqib boʻlmaydi |
| `navigation_offline` | `navigation`, `map_offline` | preview | oʻchiq |
| `navigation_matching` | `navigation` | preview | oʻchiq |
| `navigation_eta` | `navigation` | preview | oʻchiq |
| `road_closures` | `navigation` | preview | oʻchiq |
| `route_sync` | `navigation`, `navigation_eta` | preview | oʻchiq |

## 7. Workers Builds «npx wrangler preview» tekshiruvi

Dashboard faqat koʻrildi (hech narsa oʻzgartirilmadi). Settings → Builds → **Previews Base**: «Builds for Preview
branches» yoqilgan, buyruq `npx wrangler preview` (beta). Build `318b2302` (main, `a721cc3`) logi: «Your Wrangler
configuration needs a `previews` block» + Durable Object preview'da qoʻllab-quvvatlanmaydi → har push'da GitHub'da
qizil check. Production build (`npx wrangler deploy`) alohida va ishlaydi. Yechim (egasi): Previews Base'da «Builds
for Preview branches»ni oʻchirish (yoki koʻrib chiqilgan `previews` konfiguratsiyasi). CF-BUILD-002.

## 8. Regressiya, staging, production

| Band | Natija (dalil) |
|---|---|
| Regressiya | typecheck, unit 198/198, API 579/579, integratsiya 38/38, barcha UI to'plamlari PASS — [TEST_BASELINE.md](TEST_BASELINE.md) «Phase 06 regression» |
| Release gate (dry-run) | PASS — 198 test, migratsiya yoʻq (`artifacts/reports/phase06/gate-dry-run.log`) |
| Staging | deploy 5/5 (Worker versiyasi `3886c5ac`), R2 `maps/v1/` 31 obyekt; graf `2026-12-13-g1` 6 003 493 bayt, SHA-256 `6b3d05a9…` mos (2026-12-15 qayta tekshirildi), Range 206, `nav/` tashqaridan 404; navigatsiya flaglari faqat staging D1'da yoqilgan |
| Production kodi | `38e61ce` push qilindi (2026-12-14, egasi brifidagi ruxsat bilan), deployment `20a86306`, `verify-production` HEALTHY, GitHub `verify` + `production-verify` success |
| Production maʼlumoti | **graf production R2'ga yuklanmagan**; `/maps/v1/manifest.json` 404 (map_engine oʻchiq); `storefront.maps.navigation` — hammasi `false` (2026-12-15 faqat oʻqib tekshirildi) |
| Workers Builds check | qizil — CF-BUILD-002 (§7); production deploy bunga bogʻliq emas |

Muhim: production deploy muvaffaqiyatli boʻlgani navigatsiya yoqilganini **anglatmaydi** — flaglar `ready: false`.
Qolgan talablar (Phase 07 va keyingi bosqichlarga): real qurilma va dala sinovi (NAV-001), Android SDK/APK (MAP-003),
`route_sync` uchun yuridik koʻrib chiqish (NAV-002), grafni production R2'ga yuklash (alohida ruxsat bilan).

## 9. NOT TESTED / BLOCKED

Android APK (SDK yoʻq — litsenziya qabuli egasida), real Android/iPhone/desktop, real GPS va 20–30 dala marshruti
([NAVIGATION_FIELD_TEST_PLAN.md](NAVIGATION_FIELD_TEST_PLAN.md)), qurilma ovozi, batareya, past darajali telefon
tezligi, native bildirishnomalar, production'da yoqish (egasi qarori), `route_sync` yuridik koʻrib chiqish.

Batafsil: [NAVIGATION_QA_REPORT.md](NAVIGATION_QA_REPORT.md), [NAVIGATION_RESOURCE_BUDGET.md](NAVIGATION_RESOURCE_BUDGET.md),
[PHASE_07_PREPARATION.md](PHASE_07_PREPARATION.md).
