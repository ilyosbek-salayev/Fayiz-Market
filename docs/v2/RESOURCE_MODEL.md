# Resurs va xarajat modeli (V2.0, 14-faza)

**Hisoblangan:** 2026-12-17 · **Skript:** `node scripts/ops/resource-model.mjs` (testi `resource-model.test.ts`) · Uch xil raqam aralashtirilmaydi:

| Tur | Qayerdan |
|---|---|
| **Oʻlchangan** | lokal Worker, sintetik doʻkon: `scripts/ops/measure/`, `scripts/ui-qa/phase14-*`, `scripts/v1/phase14-delivery.mjs` |
| **Rasmiy tarif** | developers.cloudflare.com, 2026-12-17 da oʻqilgan (`scripts/ops/free-limits.mjs`) |
| **Taxmin** | mijoz qanday harakat qilishi. Haqiqiy statistika yigʻilgach, avval shularni almashtiring |

## 1. Rasmiy limit va narxlar

Free: har **kun**, 00:00 UTC (Toshkentda 05:00) da yangilanadi, butun **akkaunt** uchun bitta. R2 har **oy**. Paid: oyiga **$5 asosiy toʻlov**, ichida
pastdagi hajm bor; faqat undan ortigʻi alohida toʻlanadi. Soliq, SMS, Payme/Click va ilova doʻkonlari toʻlovi bu yerda **yoʻq**.

| Resurs | Free | Paid ichida (oy) | Ortigʻi | Free tugasa | Manba (sahifa sanasi) |
|---|---|---|---|---|---|
| Worker soʻrovlari | 100 000 / kun | 10 mln | $0.30 / mln | xato 1027 | `/workers/platform/limits` (2026-12-15), `/workers/platform/pricing` (2026-12-08) |
| Worker CPU | 10 ms / soʻrov | 30 mln ms | $0.02 / mln ms | xato 1102 | shu sahifalar |
| D1 oʻqilgan satr | 5 mln / kun | 25 mlrd | $0.001 / mln | soʻrovlar xato beradi | `/d1/platform/pricing` (2026-10-30) |
| D1 yozilgan satr | 100 000 / kun | 50 mln | $1.00 / mln | soʻrovlar xato beradi | shu sahifa |
| D1 hajmi | 500 MB / baza, 5 GB jami | 5 GB | $0.75 / GB | yangi yozuv toʻxtaydi | `/d1/platform/limits` |
| D1 soʻrovlari | 50 / bitta soʻrovda | 1 000 | — | soʻrov xato beradi | shu sahifa |
| R2 hajmi | 10 GB / oy | Free bilan bir xil | $0.0185 / GB (2027 dan) | — | `/r2/pricing` (2026-12-15) |
| R2 Class A (yozish, roʻyxat) | 1 mln / oy | bir xil | $4.50 / mln | — | shu sahifa |
| R2 Class B (oʻqish) | 10 mln / oy | bir xil | $0.36 / mln | — | shu sahifa |
| DO soʻrovlari | 100 000 / kun | 1 mln | $0.15 / mln | amallar xato beradi | `/durable-objects/platform/pricing` (2026-12-11) |
| DO kiruvchi WebSocket xabari | 20 tasi = 1 soʻrov | shu | shu | shu | shu sahifa; chiquvchi xabar va ping bepul |
| DO davomiyligi | 13 000 GB-s / kun | 400 000 GB-s | $12.50 / mln GB-s | amallar xato beradi | shu sahifa; uxlayotgan obyekt bepul |
| DO satr oʻqish / yozish | 5 mln / 100 000 kun | 25 mlrd / 50 mln | D1 bilan bir xil | shu | shu sahifa |
| Worker loglari | 0.5 GB / kun | 50 GB | $0.25 / GB | yangi log yozilmaydi | `/observability/pricing` (2026-12-14); sozlamada loglar yoqilmagan |

Statik fayllar (ilovaning oʻzi) bepul va cheklanmagan. DO va R2 da ortigʻi keyingi millionga **yaxlitlanadi**.

## 2. Akkauntdagi boshqa sarf (2026-12-17, 24 soat, faqat yigʻma raqam)

`node scripts/ops/cf-usage.mjs`: production D1 716 satr, staging 116 435, **`choyxona` 37 984**, `green-retail-preview` 0. Yaʼni boshqa loyiha va staging ham
shu kunlik limitdan yeydi. Model kuniga 160 000 oʻqilgan, 2 500 yozilgan satr va 2 000 soʻrovni **fon** deb qoʻshadi. Worker soʻrovlari, CPU va DO sarfini
hozirgi token koʻrsatmaydi: **NOT TESTED**, faqat Cloudflare panelida koʻrinadi.

## 3. Taxminlar

| Taxmin | 100 / 10 | 1 000 / 50 | 5 000 / 100 | 10 000 / 500 | 20 000 / 1 000 |
|---|---:|---:|---:|---:|---:|
| Sotuvdagi mahsulot | 300 | 500 | 1 000 | 2 000 | 3 000 |
| 15 soniyalik nusxa javob beradi | 10 % | 25 % | 45 % | 55 % | 65 % |
| Doim ochiq admin panel | 1 | 1 | 2 | 3 | 4 |
| Kuryer (25 yetkazish / kuryer) | 1 | 2 | 4 | 20 | 40 |

Hammasi uchun bir xil: mijozga kuniga 1.3 kirish, har biri 5 daqiqa; 3 katalog sahifasi, 3 mahsulot; kirishlarning 35 % da qidiruv (1.3 soʻrov); yangi qurilma
25 % (48 rasm), qolganiga 8 ta yangi rasm; hisobga kirgan 60 %; buyurtmaning 80 % i yetkaziladi; yetkazish 30 daqiqa, 281 GPS xabari, 2 kuzatuvchi, 2 qayta
ulanish, xaritani ochish 15 soʻrov (70 % mijoz); vaqtning yarmida kuryer ekrani oʻchiq; doʻkon 12 soat ishlaydi; dispetcher 8 soat, har 20 soniyada;
buyurtmalar tarixi 365 kun; gavjum kun oddiydan 2 barobar, eng gavjum soat kunning 15 %; OrderHub bir xabarga 30 ms uygʻoq (**oʻlchanmagan**).

## 4. Natija

### Bir kunlik sarf (model, oddiy kun, bir yillik tarix bilan)

| Resurs | Free chegarasi | 100 / 10 | 1 000 / 50 | 5 000 / 100 | 10 000 / 500 | 20 000 / 1 000 |
|---|---:|---:|---:|---:|---:|---:|
| Worker soʻrovlari | 100 000 | 12 111 (12 %) | 75 351 (75 %) | 333 054 (333 %) | 737 436 (737 %) | 1 443 559 (1444 %) |
| D1 oʻqilgan satr | 5 000 000 | 959 071 (19 %) | 5 113 999 (102 %) | 28 669 525 (573 %) | 105 526 698 (2111 %) | 269 316 643 (5386 %) |
| D1 yozilgan satr | 100 000 | 11 452 (11 %) | 80 548 (81 %) | 358 315 (358 %) | 782 980 (783 %) | 1 563 460 (1563 %) |
| DO soʻrovlari | 100 000 | 1 631 (1.6 %) | 8 153 (8.2 %) | 16 305 (16 %) | 81 525 (82 %) | 160 650 (161 %) |
| DO davomiyligi (GB-s) | 13 000 | 15 (0.1 %) | 74 (0.6 %) | 149 (1.1 %) | 743 (5.7 %) | 1 486 (11 %) |
| DO yozilgan satr | 100 000 | 100 (0.1 %) | 500 (0.5 %) | 1 000 (1.0 %) | 5 000 (5.0 %) | 10 000 (10 %) |
| R2 Class B (oy) | 10 000 000 | 74 850 (0.7 %) | 725 250 (7.3 %) | 3 556 500 (36 %) | 7 252 500 (73 %) | 14 505 000 (145 %) |
| R2 Class A (oy) | 1 000 000 | 600 (0.1 %) | 3 000 (0.3 %) | 6 000 (0.6 %) | 30 000 (3.0 %) | 60 000 (6.0 %) |
| D1 baza hajmi (MB) | 500 | 25 (5.1 %) | 190 (38 %) | 775 (155 %) | 1 892 (378 %) | 3 780 (756 %) |

### Xulosa

| Mijoz / yetkazish | 100 / 10 | 1 000 / 50 | 5 000 / 100 | 10 000 / 500 | 20 000 / 1 000 |
|---|---:|---:|---:|---:|---:|
| Birinchi tugaydigan limit | D1 oʻqilgan satr: 19 % | D1 oʻqilgan satr: 102 % | D1 oʻqilgan satr: 573 % | D1 oʻqilgan satr: 2111 % | D1 oʻqilgan satr: 5386 % |
| Gavjum kun (×2) | D1 oʻqilgan satr: 35 % | D1 oʻqilgan satr: 201 % | D1 oʻqilgan satr: 1144 % | D1 oʻqilgan satr: 4218 % | D1 oʻqilgan satr: 10769 % |
| Free yetadimi | ha, gavjum kunda ham | yoʻq | yoʻq | yoʻq | yoʻq |
| Eng gavjum soatda soʻrov/s | 0.8 | 6.1 | 27.6 | 61.3 | 120.1 |
| Paid: asosiy toʻlov | $5.00 | $5.00 | $5.00 | $5.00 | $5.00 |
| Paid: ortigʻi | $0.00 | $0.00 | $0.40 | $5.55 | $16.13 |
| Paid: oyiga jami | $5.00 | $5.00 | $5.40 | $10.55 | $21.13 |

### Bu fazadan oldingi kod bilan (shu taxminlar)

| Resurs | 100 / 10 | 1 000 / 50 | 5 000 / 100 | 10 000 / 500 | 20 000 / 1 000 |
|---|---:|---:|---:|---:|---:|
| Worker soʻrovlari | 18 851 (19 %) | 125 494 (125 %) | 546 361 (546 %) | 1 405 397 (1405 %) | 3 132 186 (3132 %) |
| D1 oʻqilgan satr | 43 163 262 (863 %) | 516 477 078 (10330 %) | 3 309 913 794 (66198 %) | 54 518 823 394 (1090376 %) | 262 885 320 975 (5257706 %) |
| D1 yozilgan satr | 12 961 (13 %) | 97 063 (97 %) | 445 165 (445 %) | 948 130 (948 %) | 1 893 760 (1894 %) |
| DO soʻrovlari | 3 151 (3.2 %) | 15 753 (16 %) | 31 505 (32 %) | 157 525 (158 %) | 312 650 (313 %) |
| Paid: oyiga jami | $5.00 | $5.00 | $82.25 | $1630.87 | $7914.83 |

### Worker soʻrovlari nimaga ketadi (keyin)

| Nima uchun | 100 / 10 | 1 000 / 50 | 5 000 / 100 | 10 000 / 500 | 20 000 / 1 000 |
|---|---:|---:|---:|---:|---:|
| Katalog, qidiruv, mahsulot, buyurtma | 2 424 | 24 116 | 120 207 | 241 165 | 482 330 |
| Rasmlar | 2 340 | 23 400 | 117 000 | 234 000 | 468 000 |
| Statistika | 780 | 7 800 | 39 000 | 78 000 | 156 000 |
| Ochiq buyurtma va bildirishnomani kutish | 746 | 6 460 | 29 300 | 64 600 | 129 200 |
| Admin panellar va dispetcher | 1 914 | 3 461 | 9 202 | 36 531 | 43 749 |
| Kuryer ilovalari | 638 | 1 750 | 3 500 | 17 500 | 35 000 |
| Jonli kuzatuv va xarita | 1 115 | 5 575 | 11 150 | 55 750 | 111 500 |
| Xodim amallari va kirish | 154 | 789 | 1 695 | 7 890 | 15 780 |

### Yangi doʻkon (30 kunlik tarix) bilan solishtirish

| D1 oʻqilgan satr | 100 / 10 | 1 000 / 50 | 5 000 / 100 | 10 000 / 500 | 20 000 / 1 000 |
|---|---:|---:|---:|---:|---:|
| 30 kunlik tarix | 18 % | 95 % | 543 % | 1884 % | 4783 % |
| 365 kunlik tarix | 19 % | 102 % | 573 % | 2111 % | 5386 % |

Free chegarasi (yetkazish = mijozlarning 3 %): oddiy kunda ≈ **950** faol mijoz, ×2 gavjum kun bilan ≈ **450**; taklif qilingan 70 % zaxira bilan oddiy kunda ≈ **700**.

## 5. Qanday oʻqiladi

- **$0 faqat birinchi ssenariyda** toʻliq asosli: hamma limit gavjum kunda ham 35 % dan past. 1 000 mijozda D1 oʻqishi oddiy kunning oʻzida limitga tegadi.
- Eng muhim uchta limit deyarli birga tugaydi: D1 oʻqishi, D1 yozishi, Worker soʻrovlari. Bittasini kamaytirish yetarli emas, shuning uchun yechim Paid.
- Jadvaldagi «oldin» qatorlari **nazariy**: bunday yukni bitta D1 bazasi amalda bajara olmasdi.
- Paid narxida eng katta qism Worker soʻrovlari va CPU. Rasmlar soʻrovlarning uchdan biri; doʻkonning oʻz domeni boʻlsa, ular Worker'siz berilishi mumkin (CF-010).
- 70 % va 90 % ogohlantirish chegaralari **taklif**, egasi hali tasdiqlamagan.

## 6. Limitga yaqinlashganda nima kamaytiriladi (taklif, avtomatik ishlamaydi)

1. Statistika yigʻishni oʻchirish (Analitika → sozlama): soʻrovlarning ~10 %, baza yozuvlarining ~80 % (1 000 mijozda).
2. Dispetcher oynasini yopish, ortiqcha admin oynalarini yopish.
3. Boshqa loyiha va staging sinovlarini toʻxtatish.
4. Workers Paid'ga oʻtish (bir necha daqiqada limitlar ochiladi).

Hech qachon: buyurtma, toʻlov, qoldiq yoki ruxsat tekshiruvini chetlab oʻtish; server yozmagan buyurtmaga «qabul qilindi» deyish.
