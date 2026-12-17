# Push oldi holat — Samsung A17 va D1 (2026-12-17)

## Qaror: **PUSH BLOKLANGAN**

Kod tomonidan toʻsiq topilmadi. Push'ni quyidagilar ushlab turibdi:

| # | Toʻsiq | Kim ochadi |
|---|---|---|
| 1 | Jonli bazada 0012–0017 yoʻq. Ularsiz push qilinsa, deploy darvozada toʻxtaydi (doʻkon eskisida ishlayveradi) | egasi: zaxira va migratsiyaga ruxsat |
| 2 | Yangi jonli zaxira yoʻq (oxirgisi 2026-12-13) | egasi: ruxsat |
| 3 | 22 ta brauzer toʻplami `20c4832` da oʻtgan, mijoz ilovasi tuzatilgandan keyin takrorlanmagan | dasturchi, ≈ 45 daqiqa |
| 4 | 0013–0017 haqiqiy Cloudflare D1'da hech qachon ishlatilmagan (staging'da faqat 0012) | egasi: staging'ga ruxsat (tavsiya) |

Uch alohida qaror: **push** (shu hujjat) · **imkoniyatlarni yoqish** (hammasi oʻchiq qoladi) · **mijoz qabuli** — **BLOCKED**: SMS kod va onlayn toʻlov
mijoz talabida bor, jonli ishlamaydi; yozma ravishda keyinga qoldirilmagan ([ACCEPTANCE.md](ACCEPTANCE.md) A1, A6).

## Nomzod `v2-rc2`

| | |
|---|---|
| Yigʻilgan commit | `1a382bf` (ilova kodi `edeeb0d` bilan bir xil). Undan keyin faqat hujjatlar |
| GitHub `main` va jonli | `38e61ce`, sxema 0011. `main` oldinda emas, begona commit yoʻq |
| Fayllar | `FayzMarket-Customer-v1.2.4.apk` (16) `f104f7ee16e3…`, `FayzMarket-Admin-v1.2.4.apk` (15) `577e0e697a6f…`; qolgani [RC_MANIFEST.json](evidence/v2-rc2/RC_MANIFEST.json) |
| Server | `v2-rc1` bilan bitma-bit bir xil |
| `v2-rc1` | **eskirgan**: quyidagi kirish xatosi bor. Tarqatilmasin |

## Samsung A17 (SM-A175F, Android 17, haqiqiy telefon)

Nomzod kodining `uz.fayzmarket.*.qa` nomli alohida nusxasi, shu Mac'dagi server, sintetik baza. Telefondagi ikki haqiqiy ilovaga (versionCode 12) tegilmadi;
sinov ilovalari olib tashlandi.

| Sinov | Natija |
|---|---|
| 12 → 16 / 12 → 15 ustidan yangilash: kirish, savat, buyurtma, manzil, rang joyida | PASS |
| Faqat lokal server; server oʻchsa production'ga oʻtmaydi | PASS |
| Katalog, klaviatura, Ortga, ruscha, fonga oʻtib qaytish | PASS |
| Bayroqlar oʻchiq: 215 000 · promokod + ball: 165 000 (savat = tugma = server) | PASS |
| Admin qabul qildi → mijozda koʻrindi; bekor qilindi → qoldiq, ball, promokod qaytdi | PASS |
| **Jami, yakuniy yurish** (`phase15-a17.mjs`) | **PASS 41/41** |
| Eski ilova (12) + yangi server: buyurtma, «Yangi buyurtma!» xabari, qabul qilish | PASS 9/9 |
| Nomzod APK'ni haqiqiy ilovalaringiz ustidan oʻrnatish | **BLOCKED**: ruxsat kerak. Imzo mos; ortga (12 ga) qaytib boʻlmaydi |
| Haqiqiy push, qulflangan ekranda GPS, ikki telefonli yetkazish, dala marshrutlari, iPhone, Windows | **NOT TESTED** |

**USB:** ikki marta telefonning oʻzi uzdi (11:08:49 va 11:39). Sabab kabel emas: Samsung **Auto Blocker** har 30 daqiqada oʻzi yoqilib, USB debugging'ni oʻchiradi.
Birinchi uzilishga tushgan yurish BLOCKED deb yozildi va boshidan takrorlandi. Yakuniy yurishda 345 ta tekshiruvning hammasida aloqa bor edi.

**Topilgan va tuzatilgan xato** (`edeeb0d`): mijoz ilovani internetsiz ochsa, hisobidan chiqib qolardi. 2026-11-22 dan beri bor, **hozir jonli doʻkonda ham bor**. Endi
faqat server sessiyani tugatsa chiqaradi. Tekshiruv (`phase15-session.mjs`): eski kod 5 ta FAIL, yangisi 7/7.

Oraliq yurishlardagi boshqa toʻxtashlar sinov skriptidan edi: Android'ning bildirishnoma va «Parolni saqlaysizmi?» oynalari, rad etilgan kodni olib tashlash tugmasi.

## D1 repetitsiyasi (lokal)

| Tekshiruv | Natija |
|---|---|
| Zaxira → tiklash; maxfiy nusxada 0012–0017 bittalab | PASS 10/10 |
| **Jonli kod har bir migratsiyadan keyin** sotadi, qabul qiladi, bekor qiladi (`phase15-steps.mjs`) | PASS 8/8 |
| Jonli kod 0017 sxemada | PASS 13/13 |
| OPS-003 himoyasi, izolyatsiyada | PASS 18/18 |
| Unit · bogʻlangan buyurtma · aksiya · qurilma tuzatishlari | 309/309 · 31/31 · 92/92 · 85/85 |

**Nega 0013–0016 avtomatik qoʻyilmaydi:** darvoza matnda `UPDATE … SET` yoki `DELETE FROM` koʻrsa toʻxtaydi. Bu yerda ularning hammasi (21 ta) trigger ichida, mavjud
qatorlarga tegmaydi. Himoya yumshatilmadi: migratsiyalar qoʻlda qoʻyiladi. Darvoza roʻyxatni oldindan toʻliq tekshiradi, yaʼni yarim qoʻyilgan holat boʻlmaydi.

## Tartib va tasdiq nuqtalari

Batafsil: [RELEASE_AND_ROLLBACK_PLAN.md](RELEASE_AND_ROLLBACK_PLAN.md). Har ✋ da egasining alohida «ha»si kerak.

1. 22 ta brauzer toʻplami toza nusxada.
2. ✋ (tavsiya) staging: 0013–0017 va shu kod, sintetik doʻkon. Bir yoʻla push, iPhone va ikki telefon sinovi.
3. ✋ **Jonli zaxira** va tiklash mashqi. Bitta FAIL → toʻxtash.
4. ✋ **Jonli migratsiya** 0012 → 0017. Oldin va keyin: buyurtmalar soni, summa, qoldiq. Farq boʻlsa yoki `/health` sxemasi 0017 boʻlmasa → push yoʻq, jonli kod ishlayveradi.
5. ✋ **Push** `main` → Cloudflare oʻzi deploy qiladi.
6. Push'dan keyin, faqat oʻqish: `/health` (`commit` = push qilingan SHA, `status: healthy`, sxema 0017), `node scripts/deploy/verify-production.mjs`, katalog, `/app/` va `/admin-app/`
   ochilishi, admin buyurtmalar roʻyxati, hamma yangi bayroq oʻchiq. Sinov buyurtmasi yoʻq.
7. ✋ APK tarqatish, keyin ✋ har bir imkoniyatni alohida yoqish.

**Qaytarish:** ✋ `node scripts/deploy/rollback.mjs --previous --yes` (server va PWA). D1 qaytarilmaydi: eski kod 0017 da ishlaydi. Android eski APK'ga qaytmaydi; eski kod
kattaroq versionCode bilan qayta yigʻiladi. Tarixni oʻchirish rollback emas.
