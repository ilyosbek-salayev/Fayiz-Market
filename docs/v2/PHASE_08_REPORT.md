# FAYZ MARKET V2.0 — PHASE 08 HISOBOTI (Fayz Commerce Engine)

**Sana:** 2026-12-16 · **Muhit:** lokal va (egasi ruxsati bilan) ajratilgan staging, sintetik maʼlumot · **Kod:** `33aa276`, staging `1e8e806` (ilova kodi bir xil)

| | Baho |
|---|---|
| Minimum hajm (server narxi, promokod, bonus ledger, snapshot, A–G) | **PASS** (lokal va staging D1) |
| Android emulyator (Customer va Admin APK, `14f4600`) | **PASS** 42/42 — [natija va push rejasi](PHASE_08_PUSH_PLAN.md) |
| Toʻliq hajm | **PARTIAL** — haqiqiy telefon sinalmagan; tijoriy siyosat tasdiqlanmagan |
| Productionda yoqish | **BLOCKED** — egasining siyosati va ruxsati kerak ([roʻyxat](PHASE_08_ACTIVATION_CHECKLIST.md)) |

## Kirish holati

HEAD `c917b0c`, `origin/main` `38e61ce`. Staging commiti `50ab3d6` dan keyin faqat hujjat va bitta UI-test skripti oʻzgargan.
Phase 07 PARTIAL boʻlib qoladi (telefon, GPS, dala, FCM).

## Audit: nima qayta ishlatildi

| Komponent | Fayl | Nima qilindi | API / migratsiya |
|---|---|---|---|
| Checkout, idempotentlik | `apps/api/src/orders.ts` | saqlandi; ixtiyoriy `pricing` qoʻshildi | additive |
| Narx, variant, qoldiq tekshiruvi | `orders.ts` → `cart-lines.ts` | koʻchirildi, quote bilan umumiy | — |
| Ombor va narx triggerlari | migratsiya 0002, 0009 | oʻzgarmadi; sovgʻa ham shu triggerdan oʻtadi | — |
| Yetkazish tarifi, toʻlov jurnali, Payme/Click | `payments.ts` | oʻzgarmadi | — |
| Bekor qilish, qaytarish | `admin-orders.ts`, `payments.ts` | oqim oʻzgarmadi; ball va limitni yangi triggerlar qaytaradi | 0012 |
| Katalog, kesh | `catalog-public.ts`, `microcache.ts` | aksiya narxi va `?promo=1` | additive |
| Flaglar | `features.ts` | mavjud `promotions`, `loyalty`; `ready: false` | — |
| Statistika | `analytics.ts` | tegilmadi; savdo raqamlari `/admin/commerce/stats` da | additive |

## Talablar

| § | Talab | Holat | Dalil |
|---|---|---|---|
| 4 | Chegirma turlari, davr, tarix, Toshkent vaqti | PASS | unit, `phase08-verify` |
| 5 | Promokod, X+Y, sovgʻa, komplekt, bepul yetkazish, mavsumiy | PASS | shu yerda |
| 6 | Append-only ballar, darajalar, muddat | PASS | [LOYALTY_LEDGER](LOYALTY_LEDGER.md) |
| 7 | Siyosat taxmin qilinmagan | BLOCKED (ega) | standart qiymat yoʻq; productionda tasdiqsiz ishlamaydi |
| 8 | Server narxi, atomiklik, snapshot | PASS | [PRICING_CONTRACT](PRICING_CONTRACT.md) |
| 9 | Admin boʻlimi, tasdiq oynasi, audit log | PASS | `phase08-ui` |
| 10 | Mijoz ekranlari uz/ru | PASS (brauzer) | `phase08-ui`, skrinshotlar |
| 10 | Eski ilova | PASS | `pricing` yubormasa narx avvalgidek |
| 11 | Yalpi, chegirma, ball, qaytarish, sof savdo | PASS | foyda hisoblanmaydi (tannarx yoʻq) |
| 14 | Migratsiya va rollback | PASS (lokal) | `phase08-rollback` 10/10 |

## Majburiy testlar

| Test | Natija |
|---|---|
| A | PASS — 420 000; mijoz yuborgan 1 soʻm eʼtiborga olinmaydi |
| B | PASS — oxirgi kod faqat bitta buyurtmaga; 12 parallel soʻrov, 3 limit → 3 ta |
| C | PASS — faqat foydaliroq aksiya; buyurtma = snapshot = qayta hisob |
| D | PASS — 100 balldan bittasi 80 oldi, balans 20 |
| E | PASS — bekor qilish, Payme qaytarishi va qisman qaytarish takrorlansa ham bir marta |
| F | PASS — aksiya va narx oʻzgarsa ham eski buyurtma bir xil |
| G | PASS — mehmon, mijoz 401; kuryer 403; ball va siyosat faqat egada |

## Sinovlar

| Suite | Natija |
|---|---|
| Typecheck · unit | PASS · 245/245 |
| `phase08-verify` (uchta yangi Worker) | 92/92 ×3 |
| `phase08-rollback` (eski `c917b0c` Worker yangi sxemada) | 10/10 |
| Phase 07 · boshqa 11 API suite · integratsiya | 71/71 · 579/579 · 38/38 |
| `phase08-ui` | 48/48 |
| Qolgan 15 UI suite | 583/583, toʻrttasi takrorlangach |

**Takrorlangan toʻrt suite.** `expansion` (Chrome yoʻli va oʻz Workeri berilmagan) va `real-device-fixes` (geolokatsiya «rad
etilgan» qilinmagan) — sinov sharoiti. `v1-storefront` — tashqi OpenFreeMap xaritasi bir marta chizilmadi. `phase05` —
oflayn paket yuklanishi bir marta boshlanmadi, keyin uch marta 42/42; sababi aniqlanmagan (QA-001). Kod va testlar
oʻzgartirilmagan, bu modullarda Phase 08 oʻzgarishi yoʻq.

UI sinovi koʻrinadigan Chrome oynasida, yangi vaqtinchalik profil bilan oʻtdi: macOS fon Chromeʼini ~30 soniyada yopadi.

## Staging (2026-12-16, `1e8e806`, versiya `bc6aa3f8`)

`phase08-staging` **33/33** haqiqiy D1 da, production qoidalari bilan (`ENVIRONMENT=production`):

- tasdiqlanmagan siyosat bilan dvigatel ishlamaydi; tasdiqlangach ishlaydi;
- B — 6 raund (ikki parallel checkout) va 12 parallel soʻrov; D — 5 raund; E — parallel bekor qilish, qaytarish; A, C, F, G;
- bazaning oʻzi snapshot va ledgerni oʻzgartirishni hamda manfiy balansni rad etadi.

Birinchi yugurtirish skriptdagi takroriy kod nomi sabab yarmida toʻxtagan (oʻtgan tekshiruvlar PASS), nom tuzatilib toʻliq
qaytarildi. `phase07-staging` shu versiyada 23/23. Kechikish (Mac → staging, kichik namuna): quote p50 134–401 ms, p95
240–940 ms; buyurtma p50 254–722 ms, p95 394–1 441 ms (parallel yuk bilan).

Tiklash nuqtasi (0012 dan oldin): `0000007b-00000000-00005143-937ed80013db174e20a3c28ad3024a8b`. Sinovdan keyin staging'da
aksiyalar bekor qilingan, flaglar oʻchiq, ustki siyosat tasdiqlanmagan, QA hisoblari yopilgan; ledger va buyurtmalar qolgan.
Staging'da sinalmagan: interfeys (u yerda veb ilova yoʻq) va Payme/Click (kalit yoʻq) — ikkalasi faqat lokal.

## Yoʻlda topilib tuzatilgan xatolar (barchasi shu fazaning yangi kodida)

Foiz belgisi 10 oʻrniga 9 chiqishi (kasr yaxlitlash); qisman qaytarishda chegirma −1 boʻlishi; 320 px da hisob va ball matni
kesilishi; 390 px dan tor ekranda tugmada summa koʻrinmasligi (eski xatti-harakat, yaxshilandi).

## Cheklovlar

- Payme/Click orqali toʻlangan buyurtmani qisman qaytarish yoʻq (COM-002). Qaytgan mahsulot omborga avtomatik qoʻshilmaydi (COM-003).
- Qaytarishda ball olib qoʻyilsa, balans noldan pastga tushmaydi: ball sarflab yuborilgan boʻlsa, farq doʻkon hisobiga.
- Birinchi xarid hisob boʻyicha aniqlanadi; yangi telefon bilan yangi hisob ochish toʻsilmaydi.
- Savat ochiq turganda narx daqiqada bir marta qayta soʻraladi — kunlik 100 ming Worker soʻrovi byudjetiga kiradi (oʻlchanmagan).

## Rollback

Flaglarni oʻchirish yoki eski Worker versiyasiga qaytish; ikkalasi lokal sinaldi. Ledger va snapshot oʻchirilmaydi.

## Tasdiq

Push, merge, production deploy, production D1/R2/DO/flag yozuvi, haqiqiy toʻlov — **bajarilmadi**. `origin/main` = `38e61ce`;
production (faqat oʻqish): `38e61ce`, deployment `20a86306`, sxema 0011, 16/16.
Phase 09 boshlanmadi ([tayyorgarlik](PHASE_09_PREPARATION.md)).
