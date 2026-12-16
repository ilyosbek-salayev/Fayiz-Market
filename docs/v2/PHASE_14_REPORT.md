# FAYZ MARKET V2.0 — PHASE 14 HISOBOTI (Cloudflare resurslari, tezlik, yuklama, xarajat)

**Sana:** 2026-12-17 · **Muhit:** faqat lokal Worker, sintetik doʻkon · **Kod:** `ead0528` · **Tayanch:** `956dca3` · Production va staging'ga yuklama yuborilmadi

| | Baho |
|---|---|
| Eng katta uchta isrofni kamaytirish | **PASS** (lokal, javoblar eski kod bilan bir xil) |
| Kesh, maxfiylik, narx va qoldiq yangilanishi | **PASS** (lokal) |
| 30 daqiqalik yetkazish, **haqiqiy vaqtda** (tezlashtirilmagan) | **PASS** (lokal, sintetik GPS) |
| Besh ssenariy va xarajat | **hisoblandi**: oʻlchov + rasmiy tarif + taxmin ([RESOURCE_MODEL.md](RESOURCE_MODEL.md)) |
| Haqiqiy D1 hisobi, Worker CPU, DO davomiyligi, production soʻrovlari | **NOT TESTED**: lokal va hozirgi token bilan koʻrinmaydi |

## 1. Egasining savoliga javob

- **Free qachongacha yetadi:** kuniga taxminan **700 faol mijozgacha** (70 % zaxira bilan), oddiy kunda chegaraning oʻzi ≈ 950. Sotuv kuni odatdagidan
  ikki barobar gavjum boʻlsa, ≈ 450. Hozirgi sarf limitning 3 % i atrofida (D1).
- **Birinchi tugaydigan limit:** D1 oʻqilgan satr (kuniga 5 mln), deyarli u bilan birga D1 yozilgan satr va Worker soʻrovlari.
- **Paid qancha turadi:** oyiga **$5** (asosiy toʻlov). 5 000 mijoz / 100 yetkazishda ≈ $5.40, 10 000 / 500 da ≈ $10.55, 20 000 / 1 000 da ≈ $21. SMS, Payme/Click,
  soliq va ilova doʻkonlari bunga kirmaydi.
- Parol bilan kirish stagingda 23–38 ms CPU olgan (2-faza), Free chegarasi 10 ms. Hozirgacha ishlagan, lekin kafolat yoʻq (CF-011). Parol himoyasi
  **zaiflashtirilmadi**.

## 2. Uchta eng katta isrof va natija

Oʻlchov sharti bir xil: 500 mahsulot, 1 000 mijoz, 3 000 buyurtma; 41–81 takror, oxirida 10 ta bir vaqtda. Qavsda bir yillik doʻkon (2 000 mahsulot, 30 000
buyurtma). «Satr» — D1 haq oladigan birlik, lokal D1 dvigatelining oʻz hisoblagichidan. Vaqt — shu Mac'dagi javob vaqti, Worker CPU emas.

### A. Bazani ortiqcha oʻqish

| Amal | Satr: oldin → keyin | Bir yillik doʻkon | p95, 10 ta bir vaqtda (bir yillik) |
|---|---:|---:|---:|
| Katalog sahifasi | 59 226 → **691** | 486 476 → 2 191 | 312 → 13 ms |
| Qidiruv | 6 203 → **579** | 61 021 → 2 313 | 286 → 32 ms |
| Oʻxshash mahsulotlar | 11 041 → **263** | 40 043 → 894 | 42 → 20 ms |
| Panel: «oʻzgarish bormi?» | 9 367 → **394** | 89 347 → 231 | 50 → 11 ms |
| Panel statistikasi (30 kun) | 51 788 → **20 517** | 499 239 → 185 893 | 358 → 201 ms |
| Kuryer roʻyxati | 8 703 → **810** | 87 249 → 810 | 109 → 15 ms |
| Savat hisobi | 2 961 → **65** | 29 143 → 65 | 43 → 18 ms |
| Buyurtma berish | 3 127 → **266** | 29 309 → 274 | 67 → 41 ms |
| «Buyurtmalarim» (50 ta) | 202 ta SQL → **7 ta** | 186 → 7 | 464 → 20 ms |

Sababi: rasmlar jadvalida indeks yoʻq edi va roʻyxatlar butun tarixni oʻqirdi. «Buyurtmalarim» Free'dagi «bitta soʻrovda 50 ta SQL» chegarasidan oʻtib
ketardi: 12 dan koʻp buyurtmasi bor mijozda sahifa ochilmasligi mumkin edi. Migratsiya `0017` — 8 ta indeks, hech narsa oʻchirmaydi. Narxi: yangi buyurtmaga
36 → 38 yozilgan satr. Biroz oshgani: «Buyurtmalarim» 501 → 952 satr (SQL 29 barobar kam), bitta buyurtma 10 → 20, holat oʻzgarishi 136 → 175.

### B. Ilovalarning keraksiz soʻrovlari

| Holat | Soʻrov: oldin → keyin | Oʻqilgan satr |
|---|---:|---:|
| Mehmon, 6 ta tugagan + 1 ta faol buyurtma, ilova 100 s ochiq | 24 → **4** | 325 → 72 |
| Kirgan mijoz, xuddi shunday | 28 → **5** | 532 → 424 |
| Panel ochiq, boshqa xodim 5 ta oʻzgarish qildi | 25 → **15** | 144 771 → 1 044 |
| Panel ochiq, 130 s tinch | 1 → 1 | 9 043 → 134 |
| Kuryer ochiq, BOSHQA buyurtmalarda 5 ta oʻzgarish | 7 → **2** | 69 978 → 888 |
| 5 daqiqalik xarid, buyurtma bilan (rasmsiz) | 56 → **37** | 126 840 → 4 554 |
| Telefon fonidan GPS (30 daqiqa): ilova ochiq / ekran oʻchiq | 205 / 205 → **0 / 106** | — |

Ilova tugagan buyurtmalarni har 30 soniyada bittadan soʻrardi; doʻkondagi har bir oʻzgarish hamma kuryer telefonini uygʻotardi. Endi: mijoz faqat ochiq
buyurtmani kutadi, signal faqat tegishli kuryerga boradi, gavjum paytda signallar birlashadi (koʻpi 10 soniya), yashirin oynada faqat belgi raqami
yangilanadi. Oʻzgargan vaqtlar: mijoz bildirishnomasi 30 → 60 s, statistika 20 → 60 s, «Savdo va tushum» birinchi oʻzgarishdan keyin daqiqada bir marta,
Panelning **butun davr** jamlari 10 daqiqada bir marta (bugungi raqamlar darhol).

### C. Rasmlar (R2)

| | Oldin | Keyin |
|---|---|---|
| Telefonda saqlanishi | 1 kun, keyin hammasi qayta yuklanardi | 1 yil (rasm nomi hech qachon qayta ishlatilmaydi) |
| Qayta soʻralganda | 200, toʻliq rasm, R2 oʻqiladi | 304, 0 bayt, R2 oʻqilmaydi |

Xarita paketi avvaldan toʻgʻri edi: ETag, Range/206, 416 va bir yillik kesh `phase05-verify` da qayta tekshirildi. Eski paket va backup oʻchirilmadi.

## 3. Javoblar oʻzgarmaganining dalili

`scripts/ops/measure/compare.mjs`: bitta bazaning ikki nusxasida eski va yangi kodga bir xil savol berildi — **13/13**: katalogning 70 birikmasi, 68 xil qidiruv matni
(kirill, sinonim, xato yozuv) ×2, 57 ta «oʻxshash» roʻyxati, buyurtmalar, CRM, ombor, moliya, bildirishnomalar, aksiyali savat. Narx, checkout, rezerv,
qaytarim va bonus qoidalariga tegilmadi.

## 4. 30 daqiqalik yetkazish (haqiqiy soat, 29 daqiqa kuzatuv)

281 GPS xabari (oʻrtacha 347 bayt), bittasi ham Worker soʻrovi boʻlmadi; DO hisobida 23 + 281/20 ≈ **38 soʻrov**. Tarmoq 40 s uzildi: mijozga darhol aytildi,
soxta harakat yoʻq, qaytgach raqam va marshrut tiklandi. Marshrut chizigʻi 2 marta yuborildi (2 versiya). Topshirilgach 26 ms da kuzatuv tugadi, hamma
ulanish yopildi, bazada joylashuv yozuvi yoʻq, bir daqiqadan keyin na soʻrov, na xabar. Birinchi urinish **yaroqsiz** deb olib tashlandi: men oʻsha paytda
kodni oʻzgartirib, serverni qayta yuklatgan edim.

## 5. Chegara tugasa nima boʻladi (lokal sinov)

Bazaning har bir amali rad etilganda: buyurtma, toʻlov, holat, kirish — hammasi xato deb javob berdi, hech narsa yozilmadi, mijoz «Buyurtma yuborilmadi» deb
oʻqidi, savat saqlandi, keyin shu tugma **bitta** buyurtma yaratdi. «Buyurtma qabul qilindi» koʻrinmadi.

## 6. Sinovlar (`ead0528`, loglar: `artifacts/reports/phase14/`)

| Toʻplam | Natija | Nimani isbotlaydi |
|---|---|---|
| Typecheck · unit | PASS · 302/302 | narx modeli rasmiy misol bilan ham solishtirilgan |
| `node scripts/v1/phase14-verify.mjs` | 39/39, uch yangi Workerda | satr chegaralari, kesh, maxfiylik, signal, limit tugashi |
| `node scripts/v1/phase14-rollback.mjs` | 13/13 (`956dca3`) · 13/13 (`38e61ce`, production kodi) | oldinga, orqaga, indekslarsiz |
| `node scripts/ops/measure/compare.mjs` | 13/13 | javoblar eski kod bilan bir xil |
| `node scripts/v1/phase14-delivery.mjs` | 14/14, 29 haqiqiy daqiqa (`7b70252`; keyingi ikki tuzatish bu qismga tegmagan) | 4-boʻlim |
| `bash scripts/v1/phase14-android-rule.sh` | PASS + ikkala Android ilova kompilyatsiyasi | qoida, telefon emas |
| `node scripts/ui-qa/phase14-ui.mjs` | 29/29, uch marta | mijoz, panel, kuryer ekranlari |
| 07–13 va undan oldingi API · integratsiya | 1175/1175 (25 ishga tushirish) · 38/38 | tracking, narx/bonus, CRM huquqi, rezerv/qaytarim, tushum, qidiruv, murojaat, kirish, mock toʻlov |
| Avvalgi 21 ekran toʻplami | 854/854 | |
| Ataylab kiritilgan 6 ta nosozlik | 6 tasi ham ushlandi | testlar haqiqatan tekshiradi |
| Haqiqiy telefon, push, staging, production oʻlchovi | **NOT TESTED** | 15-faza |

Oʻzgartirilgan eski test bitta: `analytics-ui` endi 21 emas, 62 soniya kutadi (statistika 60 soniyada ketadi). Bu tuzatish dalili emas.

## 7. Ochiq qolganlar

| ID | Holat |
|---|---|
| QA-002 | **ochiq**. Shu fazada uchinchi marta chiqdi. Bir vaqtda 400 ulanishda xuddi shu xato qaytarildi (macOS navbati 128), lekin 240 tasida qaytmadi; oldingi ikki holat bitta soʻrov edi. Sabab isbotlanmagan |
| QA-003 | ochiq: shu regressiyada qaytmadi (`phase12-ui` 47/47), sababi topilgan emas |
| OPS-003 | ochiq, P1: ildiz sozlamasini tanlagan Wrangler buyrugʻi production deploy skriptini chaqiradi. Bugun yana koʻrindi, **hech narsa bajarilmadi**. Birinchi V2.0 deployidan oldin tuzatilsin |
| CF-005, CF-007, CF-008 | token yoki staging kerak |
| CF-009 | butun davr jamlari tarix bilan oʻsadi (30 000 buyurtmada Panel ochilishi ≈ 92 ming satr) |
| 15-fazaga | haqiqiy telefon (ekran qulflangan GPS, push), Windows/macOS, haqiqiy SMS/Payme/Click, 2FA dan oldin eski admin ilovalarini yangilash |

Staging oʻlchovi uchun izolyatsiya va yuklama chegarasi: [PHASE_15_PREPARATION.md](PHASE_15_PREPARATION.md). Egasining alohida ruxsatini kutadi.

## 8. Orqaga qaytarish

Kod: `git revert ead0528 a946190 7b70252`. Baza: eski kod yangi sxemada ishlaydi; indekslar kerak boʻlmasa `DROP INDEX` (nomlari `0017_read_paths.sql` da). `phase14-rollback`:
oldinga, orqaga, indekslarsiz va yana oldinga — buyurtma, pul va qoldiq bir xil. Production: hali hech narsa chiqmagan, qaytaradigan narsa yoʻq.
