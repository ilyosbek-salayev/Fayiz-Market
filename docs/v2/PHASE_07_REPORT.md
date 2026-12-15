# FAYZ MARKET V2.0 — PHASE 07 YAKUNIY HISOBOTI (Fayz Live Delivery Engine V1)

**Sana:** 2026-12-15 · Belgilar: PASS, PARTIAL, BLOCKED (bajarib boʻlmadi), NOT TESTED, EMULATION (simulyatsiya qilingan GPS).

| | Holat |
|---|---|
| Kod tayyorligi | **PARTIAL** — server va veb qismlar ishlaydi; Android xizmati yozilgan, yigʻilmagan; yakuniy commitda UI suite'lari oʻtmagan |
| Production'ga chiqarishga tayyorlik | **TAYYOR EMAS** — telefon, dala, yuridik va UI tekshiruvlari ochiq |

## 12 modul bahosi

| # | Modul | Isbotlangan staging | Telefon / dala | Baho |
|---|---|---|---|---|
| 1 | Live GPS | PASS (20/20 nuqta, sakrash rad etildi) | BLOCKED | PARTIAL |
| 2 | Marshrut sinxroni | PASS (bir xil versiya) | BLOCKED | PARTIAL |
| 3 | Dinamik ETA | PASS (oraliq va masofa uzatildi) | BLOCKED (aniqlik) | PARTIAL |
| 4 | Fon joylashuvi | faqat server qismi PASS | BLOCKED (SDK, APK, telefon) | **BLOCKED** |
| 5 | Bildirishnomalar | PASS (xodimga yozuv) | BLOCKED (FCM) | PARTIAL |
| 6 | Kuryer boshqaruvi | PASS | — | PASS (staging) |
| 7 | Dispetcher | PASS | — | PASS (staging) |
| 8 | Koʻp manzilli yetkazish | PASS (tartib, maxfiylik) | BLOCKED | PARTIAL |
| 9 | Kirish joyi | BLOCKED (staging'da kuzatiladigan qismi yoʻq) | BLOCKED | **BLOCKED** (lokal qoidalar bor) |
| 10 | ETA kalibrovkasi | PASS (yigʻish; 1 namuna ishonchsiz) | BLOCKED (dala maʼlumoti) | PARTIAL |
| 11 | Oflayn tiklanish | PASS | BLOCKED | PARTIAL |
| 12 | Xavfsizlik va resurs | PASS (ruxsatsiz soʻrovlar rad) | — | PASS (staging); production kvotasi NOT TESTED |

## 46 band

1. **Umumiy holat:** PARTIAL.
2. **Boshlangʻich nuqta:** `38e61ce` = `origin/main`, production deployment `20a86306`, navigatsiya flaglari oʻchiq.
3. **Phase 06 qoldigʻi:** dala sinovi (NAV-001), yuridik koʻrik (NAV-002), kirish joyi (NAV-003), Android SDK (MAP-003), graf production R2'da yoʻq.
4. **Yoʻl xaritasi:** 12 modul [MASTER_ROADMAP](MASTER_ROADMAP.md) bilan solishtirildi; Phase 08 — aksiyalar va sodiqlik.
5. **Yangi:** jonli WebSocket kuzatuv, mijoz jonli kartasi, dispetcher, kuryer mavjudligi, manzillar tartibi, ETA kalibrovkasi, push takrorini oldini olish, Android xizmati (manba kodi).
6. **Qayta ishlatilgan:** `OrderHub`, tayinlash oqimi, `route-sync`, Phase 05 xaritasi, Phase 06 navigatsiyasi, push.
7. **GPS arxitekturasi:** kuryer → WebSocket → buyurtma DO'si → mijoz/xodim. D1'ga joylashuv yozilmaydi.
8. **Yangilanish chastotasi:** harakatda 4 s, sekin 8 s, turganda 25 s; chegara 60 xabar/daqiqa.
9. **WebSocket/OrderHub:** `live:<orderId>` nusxasi, hibernatsiya, taymersiz, 6 soatlik muddat; yangi DO migratsiyasi yoʻq.
10. **Marshrut sinxroni:** mijoz kuryer marshrutining aynan oʻsha versiyasini koʻradi.
11. **Dinamik ETA:** kuryer qurilmasida, oraliq bilan, tirbandliksiz. Signal yoʻqolsa daqiqa ham, kelish vaqti ham koʻrsatilmaydi.
12. **Kalibrovka:** mexanizm PASS; koeffitsiyent kamida 30 namunasiz ishlatilmaydi; real maʼlumot yoʻq.
13. **Fon joylashuvi:** Android — kod bor, BLOCKED; iPhone PWA — faqat ochiq ekranda; iOS native — yoʻq; veb — kafolat yoʻq.
14. **Mijoz kuzatuvi:** PASS (EMULATION). Qabulda kuryer xaritadan chiqib ketishi topildi va tuzatildi (A3).
15. **Kuryer tajribasi:** koʻrinadigan kuzatuv belgisi, pauza, «Ishda / Ishda emas»; `5cc3fd4` da EMULATION.
16. **Bildirishnomalar:** takrorsiz; telefonda qabul qilish NOT TESTED.
17. **Dispetcher:** filtr, tez tayinlash, jonli xulosa; 320–1280 oraligʻidan 412, 768, 1280 px sinalgan.
18. **Tayinlash/qayta tayinlash:** eski kuryer darhol uziladi (4409) — PASS.
19. **Koʻp manzil:** tartib va navbat maxfiyligi PASS; marshrutni optimallashtirish va navbatdagi ETA yoʻq (ataylab).
20. **Kirish joyi:** piyoda oxirgi qism va toʻsiqlar qoidasi; OSM'da kirishlar 0.93 % — BLOCKED.
21. **Oflayn tiklanish:** qayta ulanganda oxirgi holat qaytadi, eski nuqtalar yuborilmaydi.
22. **Eskirgan GPS:** DELAYED 15 s, STALE 30 s, uzilganda darhol OFFLINE.
23. **Tashqi bogʻliqliklar:** navigatsiya va kuzatuvda tashqi API yoʻq (brauzer testlarida 0 ta tashqi soʻrov). Ilovaning oʻzida: FCM, Web Push, Telegram, Eskiz, Resend, Payme/Click, foydalanuvchi ochadigan xarita ilovalari; flaglar oʻchiqligida eski xarita yoʻli.
24. **Doʻkongacha yoʻl:** qurilmada hisoblanadi, `/store/route` chaqirilmaydi — PASS (EMULATION).
25. **Avtorizatsiya:** begona buyurtma, soxta/ishlatilgan chipta, begona kuryer, rol — hammasi rad (lokal va staging PASS).
26. **Maxfiylik:** mijoz kuryerni faqat mahsulot olingach koʻradi; topshirilganda oʻchiriladi; GPS tarixi yoʻq. [Siyosat](DELIVERY_PRIVACY_RETENTION.md) — taklif, tasdiqlanmagan.
27. **Cloudflare oʻlchovi:** lokal p50 2 ms / p95 3 ms; staging p50 107–136 ms, p95 142–1 013 ms (Mac, uy interneti). Kvota sarfi — hisob, oʻlchov emas.
28. **Sigʻim (hisob):** kuniga 100 yetkazmada ≈ 4,8 ming, 1 000 tada ≈ 35 ming Worker soʻrovi; birinchi chegara — umumiy 100 ming/kun. Bepul tarif cheksiz kuzatuvni kafolatlamaydi. [Byudjet](LIVE_DELIVERY_RESOURCE_BUDGET.md).
29. **Qoʻshimcha oylik xarajat:** 0 (kvota ichida); pullik xizmat yoqilmagan.
30. **Avtomatik testlar (`50ab3d6`):** unit 222/222, `phase07-verify` 71/71 ×3, boshqa API 579/579, integratsiya 38/38. UI suite'lari — **NOT RUN** (§ pastda).
31. **Boshidan oxirigacha:** `5cc3fd4` da 26/26 (24 tasi mazmunli); yakuniy commitda kuzatuv xaritasi qoʻlda PASS.
32. **Vizual audit:** PARTIAL — 5 skrinshot koʻrildi, 1 jiddiy va 3 mayda nuqson topilib tuzatildi.
33. **Real qurilma:** BLOCKED.
34. **Dala sinovi:** NOT TESTED.
35. **APK:** BLOCKED — Android SDK yoʻq.
36. **Cheklovlar:** server yopganda TCP yopilishi mijozga kelmaydi (kod CLOSE xabari bilan yetadi, sababi toʻliq aniqlanmagan); p95 oʻzgaruvchan; telefon va mobil tarmoq sinalmagan.
37. **Yuridik:** kuryer roziligi, mijoz ogohlantirishi, saqlash muddatlari, chegaradan tashqari qayta ishlash — ochiq.
38. **Fayllar:** `git diff --stat 38e61ce` — asosiylari `apps/api/src/live*.ts`, `packages/shared/src/nav/`, `packages/ui/src/live-*.ts`, `maps.tsx`, `dispatcher.tsx`.
39. **Lokal commitlar:** `64c2944`, `9111932`, `cd35dc9`, `5cc3fd4`, `50ab3d6` va shu hujjat commiti.
40. **Staging:** `50ab3d6`, versiya `d7be954a`, 23/23; alohida D1 va R2; sinov akkauntlari oxirida oʻchirib qoʻyiladi.
41. **Production (faqat oʻqish):** HEALTHY, `38e61ce`, `20a86306`, sxema 0011.
42. **Production flaglari:** xarita `legacy`, navigatsiya hammasi `false`, `/live/*` 404.
43. **Push:** qilinmadi — `origin/main` = `38e61ce`.
44. **Production yozuvi:** yoʻq (deploy, D1, R2, flag, sozlama).
45. **Yoqishdan oldin:** [tekshiruv roʻyxati](PHASE_07_ACTIVATION_CHECKLIST.md); egasining alohida ruxsati shart.
46. **Phase 08:** boshlanmadi; faqat [tayyorgarlik hujjati](PHASE_08_PREPARATION.md).

## UI suite'lari nega yakuniy commitda oʻtmagan

macOS fondagi Google Chrome'ni ≈ 30 soniyada yopadi (tizim jurnali: «not allowed to run background processes»). Boʻsh
sahifada ham shunday, ilova kodiga bogʻliq emas. Bu egasining tizim sozlamasi — oʻzgartirilmadi. Ruxsat berilgach
suite'lar `50ab3d6` da yurgiziladi (LIVE-006); ungacha push tavsiya etilmaydi.

Dalillar: [LIVE_DELIVERY_QA_REPORT.md](LIVE_DELIVERY_QA_REPORT.md), [TEST_BASELINE.md](TEST_BASELINE.md).
