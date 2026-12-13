# FAYZ MARKET V2.0 — PHASE 03 HISOBOTI (Customer Experience 2.0)

**Sana:** 2026-12-13 · **Holat:** PASS (mijoz ilovasi), real qurilma va Google Play bandlari NOT TESTED / BLOCKED.

| Band | Natija |
|---|---|
| GitHub branch | BLOCKED — default branch hali `feat/v1-complete` (repo sozlamasini oʻzgartirish ruxsatsiz); `feat/v1-complete` unikal commitsiz (0), CI/deploy unga bogʻliq emas, archive teg va bundle saqlangan |
| Production commit | `8712894` (kod) — Workers Builds deployment `4f0cc114`, `verify-production` 16/16, CI success |
| Staging | `scripts/deploy/staging.mjs` PASS 5/5 (`8712894`), filtrlar staging'da ishlaydi |
| Android | Customer APK **versionCode 15**, versionName 1.2.4, sertifikat `93f0f845…89851` (oʻrnatilganlar bilan bir xil); Admin APK oʻzgarmagan (14, SHA `571e4910…`) |
| Fayllar | `dist/Android/FayzMarket-Customer-v1.2.4.apk` (SHA-256 `f3976671…0d9d`), `artifacts/store/google-play/FayzMarket-Customer-v1.2.4.aab` (upload key `77e9b47c…`, SHA `4ea73f7a…`) |

## Yangi va yaxshilangan funksiyalar

- **Til:** oʻzbek/rus (Profil → Til), 500+ kalit, ruscha koʻplik shakllari, Toshkent vaqti, soʻm/сум; API xabarlari ham tarjima.
- **Katalog:** 48 px «Saralash» va «Filtr» (narx oraligʻi, faqat sotuvda borlari), faol filtr chiplari va «Hammasini
  tozalash», qidiruv tarixi, qurilmadagi maʼlumotdan tavsiyalar, avtomatik keyingi sahifa, mahsulotdan qaytganda joy saqlanadi.
- **Mahsulot:** sevimlilar (yurakcha), rasmni toʻliq ekranda kattalashtirish, miqdor tanlash, mavjud boʻlmagan variant/miqdor bloklangan.
- **Savat/checkout:** olib tashlashni «Qaytarish», saqlangan manzillar chiplari, klaviatura «keyingi» tugmalari,
  internetsiz buyurtma hech qachon «yuborildi» deb koʻrsatilmaydi, katalog offline keshi.
- **Buyurtmalar:** tafsilot oynasi + haqiqiy vaqtlar bilan holat timeline, «Qayta buyurtma berish», bosh sahifada faol
  buyurtma, bildirishnomalar tarixi. Jonli GPS/ETA koʻrsatilmaydi (Phase 07).
- **Profil:** til, sevimlilar, saqlangan manzillar, «Yordam: doʻkonga qoʻngʻiroq», maxfiylik, akkaunt oʻchirish (avvalgidek).
- **Aksiya uchun UI joyi** tayyor, lekin `promotions` yoqib boʻlmaydi — soxta aksiya chiqmaydi.
- **API (additive):** `/products` → `minPrice`, `maxPrice`, `inStock`; buyurtma qatorlariga `slug`.
- Qilinmadi (asosli): subkategoriyalar (sxema kerak, CX-001), sotuvga koʻra «ommabop» (CX-002).

## Responsive va accessibility (oʻlchangan)

| Audit (87 ekran, bir xil skript) | Oldin | Keyin |
|---|---|---|
| Matn < 11 px | 56 | **0** |
| Tugma < 40 px | 50 | **15** (xarita/atribusiya) |
| Tugma < 48 px (qattiq) | 80 | **7** |
| Barcha qattiq topilmalar | 158 | **29** (qolgani: ekran oʻquvchi yorligʻi, ekrandan tashqari banner slaydi, xarita litsenziya havolalari) |

`customer-v2-ui`: 320/360/390/412/820 px × yorugʻ/qorongʻi × uz/ru — 152 ekran, yon tomonga skroll 0, < 11 px matn 0,
44 px dan kichik tugma 0. Emulator: 130 % shrift — skroll yoʻq.

## Unumdorlik (4× CPU sekinlashtirish, 3G, 3 marta mediana)

| Koʻrsatkich | Oldin (`7365eac`) | Keyin |
|---|---|---|
| Birinchi mahsulot kartasi | 3029 ms | 2922 ms |
| Ishga tushishda trafik | 525 KB | 502 KB |
| Asosiy JS | 408 KB | 379 KB |
| Qidiruv / saralash / kategoriya uchun API soʻrovlari | 4 / 4 / 4 | **1 / 1 / 1** |

## Testlar

| Jami | PASS | FAIL | Izoh |
|---|---|---|---|
| 976 | 972 | 4 | 4 ta FAIL oldindan mavjud: `7365eac` da ham aynan shunday (v1-storefront-ui 3, real-device-fixes-ui 1) — eskirgan test matnlari |

Unit 128 · API suitelar 434 · integratsiya 38 · UI suitelar 336 (332 PASS) · emulator 19 (upgrade 14→15: 8, release
check: 11) · production 16 · staging 5. Real Samsung/iPhone, Google Play, FCM qurilmada: **NOT TESTED**.

## Foydalanuvchilarga qanday yetadi

- iPhone Customer PWA (`/app/`) — deploy bilan **allaqachon yangilandi**.
- Android — faqat **yangi APK 15** oʻrnatilganda (sideload havola yoki Play listingdan keyin); eski APK'lar avvalgidek ishlaydi.
- Worker deploy native ilovani yangilamaydi.

## Cloudflare

24 soatda D1: 11 834 qator oʻqildi (5 M dan), 39 yozildi; R2 7.23 MB. Yangi pullik resurs yoʻq.

## Qolgan xavflar va bloklar

CF-008 (Rate Limiting binding cheklashi tasdiqlanmagan), login CPU 23–38 ms (Free nominal 10 ms), 12 ta desktop
build-tool zaifligi (electron-builder 27 kutilmoqda), real qurilma bildirishnomalari, GitHub default branch, Google
Play akkaunti, yuridik xulosa. Server matnlari (banner, eʼlon, «Biz haqimizda») hali bir tilli (CX-003).

## Phase 04

[PHASE_04_PREPARATION.md](PHASE_04_PREPARATION.md) — Admin Experience 2.0. Avtomatik boshlanmaydi.
