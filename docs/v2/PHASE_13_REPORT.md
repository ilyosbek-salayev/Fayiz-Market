# FAYZ MARKET V2.0 — PHASE 13 HISOBOTI (SMS kod, hisob xavfsizligi, Payme va Click)

**Sana:** 2026-12-17 · **Muhit:** faqat lokal Worker, sintetik maʼlumot, lokal mock · **Kod:** `83d05bc` · **Tayanch:** `a65c990`

| | Baho |
|---|---|
| SMS kod, kirish, 2FA, tiklash kodlari, seanslar | **PASS** (lokal mock) |
| Payme va Click protokoli | **PASS** (lokal mock, rasmiy hujjat bilan solishtirilgan) |
| Haqiqiy SMS, provayder sandboxi, haqiqiy toʻlov | **BLOCKED**: shartnoma va kalit yoʻq |
| Onlayn toʻlovni yoqish | **BLOCKED**: fiskal talab, staging ([roʻyxat](PHASE_13_ACTIVATION_CHECKLIST.md)) |

## 1. Kim nimani koʻradi

- **Egasi:** Sozlamalar → «Xavfsizlik»: ikki bosqichli kirish (QR kod), tiklash kodlari, kirilgan qurilmalar, ega bitta boʻlsa ogohlantirish.
  Sozlamalar → «Toʻlovlar»: har usul bitta soʻz bilan («Ishlayapti», «Lokal sinovdan oʻtdi», «Sozlash kerak», «Oʻchiq», «Tekshirish
  kerak») va tekshirilishi kerak boʻlgan toʻlovlar, keyingi qadami bilan. Kalitlar hech qayerda chiqmaydi.
- **Menejer:** faqat oʻz xavfsizligi. Toʻlovlar holatini koʻrmaydi. **Kuryer, mijoz, mehmon:** oʻzgarish yoʻq.
- **Mijoz:** toʻlov tasdiqlansa «Toʻlandi», olinmasa sababi va qayta toʻlash tugmasi.

## 2. Auditda topilgan va tuzatilgan (eski kodda ham bor edi)

| Kamchilik | Endi |
|---|---|
| Yangi SMS kod ishlatilgach, undan oldingisi yana ishlardi | yangi kod eskisini butunlay bekor qiladi (bazada) |
| Kod tez topiladigan hash bilan saqlanardi | server kaliti bilan HMAC |
| Parolni tiklashda raqam roʻyxatdan oʻtgani bilinardi | javoblar bir xil |
| Bir vaqtda kelgan ikki toʻlov tasdigʻi ikki voqea va ikki xabar yozardi | bittadan |
| Payme: kutayotgan buyurtmaga −31051 | rasmiy −31008 |
| Click: karta yechilib, buyurtma yopilgan boʻlsa, iz qolmasdi | «Tekshirish kerak» |
| Click qaytarimi «avtomatik yangilanadi» deb yozilgan edi | Click xabar bermaydi; egasi raqami bilan qayd etadi |
| «Tekshirish» tugmasi usul yoqilmaguncha xato berardi | ishlaydi |

## 3. Ochiq masalalar holati

| ID | Holat | Dalil |
|---|---|---|
| FIN-002 | **lokal yopildi**: sinov toʻlovi alohida yoziladi, tushumga kirmaydi | `phase13-verify` |
| FIN-003 | **lokal yopildi**: qaytarish va uning kuni birga yoziladi | `phase13-verify` |
| SEC-005 | lokal tayyor, siyosat egasidan | `phase13-verify`, `phase13-ui` |
| SEC-006 | qaror yozildi; `connect-src` torroq boʻlishi ochiq | `build/pwa/_headers` |
| SEC-013 | bitta isolate ichida yopildi; taqsimlangan hujum va CPU **NOT TESTED** | `phase13-verify` |
| COM-002 | ochiq: ikkala hujjatda faqat toʻliq qaytarish bor | [PAYMENT_PROVIDERS.md](PAYMENT_PROVIDERS.md) |
| P04-CARRY-5 | ochiq, xavfsizlikka aloqasi yoʻq | backlog |
| QA-002 | ochiq: sinovda ikkinchi marta koʻrindi, bitta taxmin 48 urinishda rad etildi | backlog |
| QA-003 | ochiq: shu regressiyada qaytmadi, sababi topilgan emas | `phase12-ui` 47/47 |

## 4. Sinovlar (`83d05bc`, loglar: `artifacts/reports/phase13/final/`)

| Toʻplam | Natija |
|---|---|
| Typecheck · unit | PASS · 286/286 |
| `node scripts/v1/phase13-verify.mjs` | 75/75, uch yangi Workerda |
| `node scripts/v1/phase13-rollback.mjs` | `a65c990` dan 15/15, `38e61ce` (production kodi) dan 14/14 |
| `node scripts/ui-qa/phase13-ui.mjs` | 42/42, uch marta |
| Avvalgi API toʻplamlar · integratsiya | 1071/1071 · 38/38 |
| Avvalgi 20 ekran toʻplami | 812/812 |

Toʻlov bir vaqtda olti marta «bekor qilish» bilan toʻqnashtirildi: har safar bittasi gʻolib, qoldiq toʻgʻri. Bitta buyurtma narx, bonus,
rezerv, hisobot va xabarlarda bittadan yozuv qoldirdi. Worker logida kod, token, kalit va telefon raqami yoʻq.

Qoidalar nusxada buzilganda sinov yiqildi: eski kod, sinov puli. Takroriy voqea buzilishi ikki toʻliq yugurtirishdan birida ushlandi
(vaqtga bogʻliq). TOTP kodining parallel himoyasi alohida sinov bilan ushlanmadi; uni bir martalik kirish chaqirigʻi ham toʻsadi.

**Kutilgani oʻzgargan eski tekshiruvlar:** −31051 → −31008 va Click havolasi (rasmiy hujjat); 11-faza testi sinov rejimidan haqiqiy rejim
mockiga oʻtdi (FIN-002 qoidasi); onlayn usul endi flag talab qiladi. Boshqa tekshiruv yumshatilmadi.

## 5. Ochiq xavflar

- Eski admin ilovada kod maydoni yoʻq: 2FA yoqqan odam u bilan kira olmaydi. Avval ilovalar yangilansin.
- Eski Worker’ga qaytilsa, 2FA vaqtincha soʻralmaydi (hech kim tashqarida qolmaydi).
- Roʻyxatdan oʻtishda band raqam haqida xabar chiqadi (avvalgidek).
- Buyurtma kvitansiyasi fiskal chek emas. Mahsulotlarda IKPU, qadoq kodi va QQS yoʻq.

**NOT TESTED:** staging, haqiqiy SMS, provayder sandboxi, haqiqiy toʻlov, telefon va autentifikator ilovalari, Electron, haqiqiy push, CPU.

## 6. Rollback va tasdiq

Flaglar (`sms_otp`, `admin_2fa`, `owner_recovery`, `online_payments`) oʻchsa, eski kirish va naqd toʻlov ishlaydi; yoʻldagi toʻlov baribir
qabul qilinadi. Moliyaviy tarix oʻchirilmaydi. Push, merge, deploy, staging, sandbox, jonli baza, flag, haqiqiy SMS yoki pul — **bajarilmadi**.
Phase 14 boshlanmadi.
