# Qurilma sinov jadvali — nomzod `v2-rc3`

Fayllar: `artifacts/rc/v2-rc3/` (emulyator 30/30 va macOS 10/10 shu nomzodda qaytarilgan, 42/42 `v2-rc1` da) (SHA-256 `SHA256SUMS.txt` da). Nomzod ilovalar **jonli** serverga ulanadi. Shuning uchun telefonda yozadigan sinov faqat
ikki yoʻldan biri bilan qilinadi: lokal serverga ulangan sinov ilovasi (shu Mac + USB) yoki egasi ruxsat bergan staging. Jonli doʻkonda sinov buyurtmasi
bermang.

## Natijalar

| Qurilma | Nima | Natija | Dalil |
|---|---|---|---|
| Android 16 **emulyatori** | nomzod APK amaldagisining ustidan (15 → 16, 14 → 15), tarmoqsiz ochilish, sessiya, savat, manzil, til saqlanishi, Ortga, klaviatura, UZ/RU, qoldiq, buyurtma, «Qabul qilish» | PASS 30/30, yakuniy fayllar bilan | `phase15-emulator.mjs` |
| Android 16 **emulyatori** | aksiya yaratish, promokod, ball, bekor qilish, limit | PASS 42/42 | `phase08-emulator.mjs` |
| macOS (shu Mac) | .dmg ochish, oʻrnatish, kirish, jonli signal, qabul qilish, qayta ochish | PASS 10/10, lokal serverga ulangan bir xil build; Gatekeeper rad etadi (imzo yoʻq) | `phase15-desktop.mjs` |
| **Samsung A17** (SM-A175F, Android 17), haqiqiy telefon | `edeeb0d` kodi, alohida `.qa` paket: yangilash, offline, promokod, ball, buyurtma, qabul qilish, bekor qilish (S1–S4 asosiy qismi, kuryersiz) | PASS 41/41; eski ilova + yangi server 9/9 | `phase15-a17.mjs`, [PUSH_READINESS.md](PUSH_READINESS.md) |
| Samsung A17 | GPS manzil, kuryer, push, qulflangan ekran (S2 GPS, S3, S4 kuryer, S5 5 daqiqa, S6–S9) | **NOT TESTED** | |
| **iPhone** (Safari, bosh ekran) | hammasi | **NOT TESTED**: telefon ulanmagan | |
| iPhone native ilova | IPA | **BLOCKED**: Apple Developer hisobi yoʻq | |
| **Windows 10/11** | oʻrnatish | **NOT TESTED**: Windows yoʻq. Fayl yigʻildi, bu oʻrnatish sinovi emas | |
| Ikki telefon, haqiqiy yetkazish | GPS, marshrut, ETA, uzilish, topshirish | **NOT TESTED** | |
| 20–30 marshrut | navigatsiya | **NOT TESTED** | [NAVIGATION_FIELD_TEST_PLAN.md](NAVIGATION_FIELD_TEST_PLAN.md) |

## Samsung A17 — egasi uchun qadamlar (≈ 40 daqiqa)

Tayyorgarlik: Sozlamalar → «Telefon haqida» → «Build number» ni 7 marta bosing → «Developer options» → **USB debugging**. Kabelni ulang, «Allow» ni bosing va menga
yozing. Samsung **Auto Blocker** ni sinov vaqtida oʻchiring (har 30 daqiqada oʻzi yoqilib, USB'ni uzadi), keyin qayta yoqing. Lokal server va sinov ilovasini oʻzim tayyorlayman; jonli doʻkonga tegilmaydi.

| # | Qadam | Kutiladi | Natija |
|---|---|---|---|
| S1 | Amaldagi ilova ustidan oʻrnatish (oʻchirmasdan) | savat, kirish, til joyida | |
| S2 | Katalog → savat → buyurtma, manzil GPS bilan | ruxsat soʻraladi, buyurtma qabul qilinadi | |
| S3 | Joylashuvga «Yoʻq» deyish | qoʻlda manzil bilan davom etadi | |
| S4 | Admin: qabul qilish, kuryer biriktirish | kuryer telefonida chiqadi | |
| S5 | Uy tugmasi, 5 daqiqa, qaytish | ilova oʻsha joyda | |
| S6 | Ekranni qulflab yangi buyurtma | bildirishnoma keladimi, soat nechada (push Firebase kaliti va staging bilan) | |
| S7 | Samolyot rejimi → yoqish → oʻchirish | «internet yoʻq» xabari, keyin oʻzi tiklanadi | |
| S8 | Kuryer: yetkazish vaqtida ekranni qulflash 10 daqiqa | GPS davom etadimi (staging, `https` kerak) | |
| S9 | Topshirish | GPS bildirishnomasi yoʻqoladi, kuzatuv yopiladi | |

## iPhone (≈ 20 daqiqa, staging yoki jonli sahifa — faqat koʻrish)

| # | Qadam | Kutiladi | Natija |
|---|---|---|---|
| I1 | Safari → sahifa → Ulashish → «Bosh ekranga qoʻshish» | belgi va nom toʻgʻri | |
| I2 | Belgidan ochish, yopish, qayta ochish | savat va kirish saqlanadi | |
| I3 | Checkout (faqat staging) | klaviatura maydonni yopmaydi, buyurtma ketadi | |
| I4 | Kuzatuv (faqat staging) | xarita va holat yangilanadi | |
| I5 | Admin → Bildirishnomalarni yoqish → «Sinov xabari (faqat menga)» | qulflangan ekranda keladi | |

## Windows (≈ 15 daqiqa)

| # | Qadam | Kutiladi | Natija |
|---|---|---|---|
| W1 | `Get-FileHash .\FayzMarket-Admin-v1.2.4.exe -Algorithm SHA256` | `SHA256SUMS.txt` bilan bir xil | |
| W2 | Amaldagi ilova ustidan oʻrnatish («More info → Run anyway») | 1.2.4, kirish saqlangan | |
| W3 | Yopish, treydan ochish, qayta yoqish | ishlaydi | |

## Ikki telefonli yetkazish (07-faza; staging ruxsatidan keyin)

Mijoz telefoni va kuryer telefoni, sinov hisoblari, haydovchi ekranga qaramaydi (yonida ikkinchi odam).

| # | Qadam | Kutiladi | Natija |
|---|---|---|---|
| D1 | Mijoz buyurtma beradi, admin kuryer biriktiradi | ikkala telefonda chiqadi | |
| D2 | Kuryer yoʻlga chiqadi | mijoz joy, marshrut, qolgan masofa va vaqtni koʻradi | |
| D3 | Kuryer internetini 1 daqiqa oʻchirish | mijozda «aloqa yoʻq», oxirgi joy va vaqti; soxta harakat yoʻq | |
| D4 | Internetni yoqish | kuzatuv oʻzi tiklanadi | |
| D5 | Kuryer ekranini qulflash 5 daqiqa | joy yangilanadi (alohida yozing) | |
| D6 | Mijoz ilovasini yopish | push qurilmaga keladi (alohida yozing) | |
| D7 | Topshirish | ikkala tomonda kuzatuv yopiladi, GPS toʻxtaydi | |

Keyin xavfsiz sharoitda [20–30 marshrut rejasi](NAVIGATION_FIELD_TEST_PLAN.md). Oʻtmaguncha navigatsiya va jonli kuzatuv «tayyor» deyilmaydi.

## Sinov ilovasini yigʻish (dasturchi)

Android: `./gradlew :customer:assembleDebug :admin:assembleDebug -PfayzApiUrl=http://127.0.0.1:8791`, keyin `adb reverse tcp:8791 tcp:8791`. macOS: `VITE_API_URL=http://127.0.0.1:8795
npm run prepare:web`, `electron-builder --mac dmg`. Haqiqiy telefon skriptlari seriya raqamini soʻraydi: `REAL_DEVICE_CONFIRM=<serial>`.
