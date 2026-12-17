# Yakuniy buildlar va push oldi holat (2026-12-17, nomzod `v2-rc3`)

| Savol | Javob |
|---|---|
| **Buildlar tayyormi?** | **HA**: 7 ta fayl sinalgan `fd63733` dan yigʻildi. Windows va macOS fayllari imzolanmagan, Windows'da oʻrnatish sinalmagan |
| **`main` ga push xavfsizmi?** | **YOʻQ, hozircha**: jonli baza tayyor emas. Hozir push qilinsa, deploy darvozada toʻxtaydi va doʻkon eski versiyada qoladi |
| **Mijozga topshirish** | **BLOCKED**: SMS kod va onlayn toʻlov ([ACCEPTANCE.md](ACCEPTANCE.md) A1, A6) ishlamaydi yoki yozma ravishda qoldirilmagan |

## Push'dan oldin qolgan ishlar

| # | Ish | Holat |
|---|---|---|
| 1 | Staging'da 0013–0017 va shu kod (haqiqiy Cloudflare D1'da faqat 0012 sinalgan) | bajarilmagan, ✋ ruxsat |
| 2 | Yangi jonli zaxira va tiklash mashqi (oxirgisi 2026-12-13) | bajarilmagan, ✋ ruxsat |
| 3 | Jonli bazaga 0012 → 0017, oldin va keyin sanoq, summa, qoldiq | bajarilmagan, ✋ ruxsat |
| 4 | Push (egasi oʻzi qiladi) | 1–3 dan keyin |

Web-regressiya toʻsigʻi yopildi. Har ✋ alohida ruxsat. Tartib va orqaga qaytarish: [RELEASE_AND_ROLLBACK_PLAN.md](RELEASE_AND_ROLLBACK_PLAN.md).

**Push'dan keyin, faqat oʻqish:** `/health` (`commit` = push qilingan SHA, `healthy`, sxema 0017) → `node scripts/deploy/verify-production.mjs` → katalog, `/app/`, `/admin-app/` ochilishi →
yangi bayroqlar oʻchiq. Sinov buyurtmasi yoʻq. Xato boʻlsa: ✋ `node scripts/deploy/rollback.mjs --previous --yes`; D1 qaytarilmaydi, eski kod 0017 da ishlaydi.

## Offline kirish xatosi

`scripts/ui-qa/phase15-session.mjs`, bir xil sharoit (alohida server, sintetik hisob, vaqtinchalik profil, brauzer har safar toʻliq yopiladi):

| Build | Natija | Nima boʻldi |
|---|---|---|
| Eski `20c4832` | **9 FAIL** | internetsiz, 429 va 503 da sessiya telefondan oʻchadi; serverdagi sessiya tirik edi |
| `v2-rc2` `1a382bf` | **2 FAIL** | kirish saqlanadi, lekin **barmoq izi qulfi** tarmoqsiz ikki marta bosilganda ochilib ketadi |
| Yangi `fd63733` | **PASS 23/23** | ikkalasi ham tuzatildi (`edeeb0d`, `4c551f9`) |

`v2-rc1` va `v2-rc2` **tarqatilmasin**. Eski xato hozir jonli doʻkonda ham bor: tuzatish mijozga push va yangi APK bilan yetadi.

Sessiyani endi faqat serverning 401 javobi yoki mijozning «Chiqish» tugmasi tugatadi. Chiqilgandan keyin «Yetkazish maʼlumotlari» dagi ism va telefon shu qurilmada qoladi (hisob emas,
eski xulq).

## Samsung A17 (SM-A175F, Android 17), alohida `.qa` nusxa, lokal server

| Sinov | Kod | Natija |
|---|---|---|
| Internetsiz yopib ochish, aloqa qaytishi, server toʻxtashi, «Chiqish», 401 | `4c551f9` (ilova kodi `fd63733` bilan bir xil) | PASS 19/19, USB uzilmadi |
| Barmoq izi: yoqish va qulflanish | shu | PASS |
| Barmoq izi: internetsiz qulf yopiq qolishi; internet bilan ochilishi | shu | **NOT TESTED**: datchikka tegilmadi. Chrome'da PASS |
| Yangilash, promokod, ball, buyurtma, qabul, bekor qilish | `edeeb0d` | PASS 41/41 (avvalgi dalil) |
| Eski 12-versiya + yangi server | `5066408` | PASS 9/9 (avvalgi dalil) |
| Haqiqiy ilovalar ustidan oʻrnatish, push, qulflangan ekranda GPS, ikki telefon, iPhone, Windows | | **NOT TESTED** |

Samsung **Auto Blocker** har 30 daqiqada oʻzi yoqilib, USB debugging'ni uzadi. Birinchi yurishning ikki FAIL'i tekshiruv mezonidan edi (manzil formasidagi ismni hisob deb olgan), hisob
panelini tekshiradigan qilib aniqlashtirildi.

## Regressiya, `fd63733` ning toza nusxasi

| Toʻplam | Natija |
|---|---|
| **Web: 22 toʻplam** | **PASS 883/883** |
| Eski va yangi ilova/server birga · offline kirish | PASS 12/12 · 23/23 |
| Typecheck · unit (sessiya testlari bilan) · deploy himoyasi | PASS · 309/309 · 18/18 |
| API 28 toʻplam · integratsiya · bogʻlangan buyurtma · tiklash | PASS 1240/1240 · 38/38 · 31/31 ×3 · 10/10 |
| Jonli kod har migratsiyadan keyin | PASS 8/8 (`1a382bf`; server kodi oʻzgarmagan) |

## Buildlar — `artifacts/rc/v2-rc3/`

Hamma fayl jonli API'ga ulanadi. Toʻliq SHA-256, yoʻl, imzo va sinov holati: [RC_MANIFEST.json](evidence/v2-rc3/RC_MANIFEST.json).

| Fayl | Kod | SHA-256 | Imzo | Faylning oʻzi bilan tekshiruv |
|---|---|---|---|---|
| `FayzMarket-Customer-v1.2.4.apk` | 16 | `6ca4073c538f…` | avvalgilari bilan bir xil | emulyator: amaldagi 15 ustidan oʻrnatildi, ochildi |
| `FayzMarket-Admin-v1.2.4.apk` | 15 | `15f2d0b94107…` | avvalgilari bilan bir xil | emulyator: amaldagi 14 ustidan oʻrnatildi, ochildi |
| `FayzMarket-Customer-v1.2.4.aab` | 16 | `ad23fc33bd9e…` | Play yuklash kaliti | imzo tekshirildi; yuklanmagan |
| `pwa.zip` (mijoz `/app/`, admin `/admin-app/`) | | `b5f6edb3bccc…` | — | mijoz qismi Chrome'da 23/23 |
| `FayzMarket-Admin-v1.2.4.dmg` | | `b34c0b872095…` | **Apple imzosi yoʻq** | ochildi, ichi tekshirildi; lokal nusxasi 10/10 |
| `FayzMarket-Admin-v1.2.4.exe` | | `2a39f320e672…` | **imzosiz** | ichi tekshirildi; Windows'da NOT TESTED |
| `worker/index.js` | | `d52bb295f620…` | — | rc1, rc2 bilan bir xil |

- **Emulyator jami 30/30:** kundalik oqim shu commitning lokal serverga ulangan nusxasida.
- **iPhone .ipa:** BLOCKED, Apple Developer hisobi yoʻq.
- **Play versionCode 16** ilgari yuklanganmi, **tasdiqlab boʻlmadi**: loyihada yuklash yozuvi yoʻq, Play Console'ni koʻrmadim. Band boʻlsa, Play rad etadi; raqam oʻzgartirilmadi.
- **Test manzili:** 127.0.0.1 yoki staging manzili yoʻq. Dasturchi uchun `localhost:8787` satri kodda bor, u faqat sahifa ilovadan tashqarida ochilsa ishlaydi va amaldagi relizda ham bor.
- **Maxfiy kalit** paketlarda topilmadi. `dist/` va eski nomzodlar oʻz joyida.
- **Test APK'lar alohida:** `artifacts/qa-local/v2-rc3/QA-LOCAL-ONLY-…apk`. Mijozga berilmasin.

Loglar: `artifacts/reports/phase15/final2/` (regressiya, emulyator, macOS) va `artifacts/reports/phase15/offline/` (eski, rc2, yangi, A17).
