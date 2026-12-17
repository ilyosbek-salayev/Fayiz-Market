# V2.0 chiqarish, zaxira va orqaga qaytarish rejasi

Har bir qadam egasining **shu qadamga** bergan ruxsatidan keyin. Hozir hech biri bajarilmagan. Jonli holat (2026-12-17 tekshirildi): kod `38e61ce`, sxema 0011.

## Chiqarish tartibi

| # | Qadam | Toʻxtash sharti |
|---|---|---|
| 1 | Zaxira: `bash scripts/ops/backup.sh` (faqat oʻqiydi; checksum va lokal tiklash mashqi ichida) | mashqda bitta FAIL |
| 2 | D1 Time Travel belgisini yozib olish; jadval sanoqlari, summa, qoldiq | — |
| 3 | 0012 → 0017 ni **qoʻlda** qoʻyish ([DATABASE_POLICY.md](../DATABASE_POLICY.md)). Deploy darvozasi 0013–0016 ni avtomatik qoʻymaydi | sanoq yoki summa oʻzgarsa, `/health` sxemasi 0017 boʻlmasa |
| 4 | Jonli eski kod yangi sxemada 10 daqiqa: buyurtma roʻyxati, katalog | xato paydo boʻlsa |
| 5 | `main` ni push (Cloudflare oʻzi deploy qiladi; V2 imkoniyatlari oʻchiq) | darvoza yoki `verify-production.mjs` FAIL |
| 6 | PWA oʻzi yangilanadi; Android, Windows, macOS fayllarini `dist/` ga oʻtkazish va tarqatish | eski ilovada xato |
| 7 | Imkoniyatlarni **bittalab** yoqish: qaror → `ready: true` → bayroq → kuzatish | shu imkoniyat bayrogʻini oʻchirish |

Server va ilovalar bir vaqtda yangilanmaydi: yangi ilova eski serverda, eski ilova yangi serverda ishlashi tekshirilgan (`phase15-compat` 12/12).

Migratsiyalar orasida toʻxtash xavfsiz: jonli kod 0012 … 0017 ning har biridan keyin ishlashi tekshirilgan (`phase15-steps.mjs` 8/8). Tasdiq nuqtalari va
push'dan keyingi tekshiruv: [PUSH_READINESS.md](PUSH_READINESS.md).

## Orqaga qaytarish

| Qism | Yoʻl | Eslatma |
|---|---|---|
| Imkoniyat | bayrogʻini oʻchirish | birinchi tanlov; tarix saqlanadi |
| Worker va PWA | `node scripts/deploy/rollback.mjs --previous --yes` (ruxsat bilan) | PWA shu Worker bilan birga qaytadi |
| D1 | **qaytarilmaydi**: migratsiyalar faqat qoʻshadi, eski kod 0017 da ishlaydi (`phase08…14-rollback`) | Time Travel (Free: 7 kun) faqat falokatda: undan keyingi buyurtmalar yoʻqoladi. Tarixni oʻchirish rollback emas |
| R2 rasmlari | oʻzgarmaydi, nomi takrorlanmaydi | `backup.sh` bazadagi hamma rasmni checksum bilan oladi |
| Xarita paketi | `maps/v1/` dagi `manifest.json` oldingi versiyaga qaytariladi; eski versiya oʻchirilmaydi | fayllar `~/FayzMarket-MapBuild` dan qayta chiqadi, zaxiraga kirmaydi |
| Android | eski APK yangisining ustiga **oʻrnatilmaydi** (Android rad etadi). Yoʻl: eski kodni **kattaroq** versionCode bilan qayta yigʻish (17 / 16) | ilovani oʻchirtirmang: savat va kirish yoʻqoladi |
| Windows / macOS | amaldagi fayl `dist/` da turibdi, ustidan oʻrnatiladi | |

## Lokal isbot (`phase15-restore.mjs`)

| Tekshiruv | Natija |
|---|---|
| Sintetik doʻkon → eksport → boʻsh bazaga tiklash | 74 jadval satrma-satr bir xil, 154 indeks va trigger joyida |
| 12 rasm | checksum 12/12 |
| Tiklangan nusxada server | kirishlar, buyurtma, ball, keyingi raqam, ombor jurnali toʻgʻri |
| Jonli bazaning 2026-12-13 dagi maxfiy nusxasi (avval olingan; faqat sanoqlar oʻqildi) | 0012 → 0017 bittalab: har biridan keyin baza sogʻlom, 36 jadvalning hamma qiymati oʻz joyida, ochilish qoldigʻi tokchaga teng |

Yangi jonli zaxira **olinmadi** (ruxsat yoʻq). Chiqarishdan oldin 1-qadam shart.

Imzo kalitlari `~/FayzMarket-Private/signing/` da, topshiruv paketiga kirmaydi. Shu Mac'dan tashqarida nusxa yoʻq (OPS-002): chiqarishdan oldin shifrlangan ikkinchi
nusxa kerak.
