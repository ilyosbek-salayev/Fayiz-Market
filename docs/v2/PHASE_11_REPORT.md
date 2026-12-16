# FAYZ MARKET V2.0 — PHASE 11 HISOBOTI («Savdo va tushum»)

**Sana:** 2026-12-16 · **Muhit:** faqat lokal, sintetik maʼlumot · **Kod:** `9fce1de`, boʻlimcha tuzatishi `e5bc1e9`

| | Baho |
|---|---|
| 10-faza: oxirgi dona qayta sinovi | **PASS** |
| Egasi uchun pul hisoboti | **PASS** (lokal) |
| Foyda va marja | **BLOCKED** — tannarx usuli tanlanmagan, ataylab koʻrsatilmaydi |
| Productionda yoqish | **BLOCKED** — [roʻyxat](PHASE_11_ACTIVATION_CHECKLIST.md) |

## 1. 10-faza qayta sinovi

`phase10-ui` toza Worker va bazada toʻrt marta toʻliq **51/51** (keyin regressiyada ham). Test kuchaytirildi: server ikkita **turli
mijozdan** ikkita soʻrov olganini tokenlar boʻyicha tekshiradi; ikkalasida 10 000 ball bor. Natija har safar: bitta buyurtma, qoldiq 0,
ikkinchi mijoz «qoldigʻi yetarli emas» xabarini koʻradi, unda ortiqcha buyurtma ham, toʻlov ham yoʻq, 10 000 balli joyida.
Besh yugurtirishdan bittasi 10-soniyada sinov oynasi yopilgani uchun uzilgan (tekshiruv yiqilmagan), shuning uchun qaytarildi.

## 2. Egasi nimani koʻradi

Uch javob, telefonda (320 px dan) surmasdan: **Pul tushdi · Qaytarildi · Hali olinmagan**. Davr: Bugun, 7 kun, 30 kun, sana tanlash.
Karta bosilsa, roʻyxatda faqat shu pulga tegishli buyurtmalar qoladi. Buyurtma ochilsa: mahsulot, chegirma, bonus, yetkazish, tushgan va
qaytarilgan pul alohida. Bitta tugma — «Hisobotni yuklab olish» (XLSX; CSV «Batafsil» ichida). Boshqaruv sahifasida ham kirish tugmasi bor.
Bu boʻlimda yangi buyurtma bannerlari chiqmaydi (qoʻngʻiroqcha va «Buyurtmalar» belgisi ishlaydi).

| Egasining vazifasi (Boshqaruv sahifasidan, 390 px) | Bosish |
|---|---|
| Bugungi tushumni topish | 1 |
| Qaytaruvga sabab boʻlgan buyurtmani ochish | 3 |
| 7 kunlik hisobotni yuklash | 3 |

Hisob qoidalari: [MONEY_REPORT_RULES.md](MONEY_REPORT_RULES.md). Yangi jadval va migratsiya yoʻq: mavjud `payments`,
`payment_transactions`, `order_returns` yozuvlari oʻqiladi.

## 3. Sinovlar

`scripts/v1/phase11-verify.mjs` — **44/44**, uch yangi Workerda. Kutilgan summalar qoʻlda hisoblangan.

| Holat | Natija |
|---|---|
| Naqd, karta, toʻlanmagan, qisman toʻlangan, mijoz «oʻtkazdim» degan | PASS |
| Promokod + bonus: 200 000 − 20 000 − 10 000 + 15 000 = 185 000; bonus pulga qoʻshilmaydi | PASS |
| Qisman qaytaruv 85 000, keyin toʻliq: yana faqat 100 000 | PASS |
| Takroriy tasdiq, qaytaruv, Payme xabari (3–4 marta) — bir marta | PASS |
| Bekor qilish; qaytaruv boshqa kunda; 23:59:59 / 00:00:00 (toʻlov va qaytaruv) | PASS |
| Egasidan boshqasi: mehmon va mijoz 401, menejer va kuryer 403 (oʻqish ham, eksport ham) | PASS |
| Eksport = ekran, toʻrtta filtrda; mijoz maʼlumoti yoʻq | PASS |
| 08 → 11: bitta buyurtma narxda, CRM’da, omborda va hisobotda bir xil; pul qaytishi qoldiqqa tegmaydi | PASS |
| Tushgan − qaytarilgan = Boshqaruvdagi «Qabul qilingan toʻlov» | PASS |

Uchta hisob qoidasi nusxada ataylab buzilganda testlar yiqildi (6, 11 va 2 ta).

`scripts/ui-qa/phase11-ui.mjs` — **29/29**: uch vazifa, fayl va ekran mosligi (27 buyurtma), yuklanish, xato, boʻsh holat, rollar, 320–1440 px,
yorugʻ va toʻq, kontrast kamida 4,5 : 1.

| Regressiya | Natija |
|---|---|
| Typecheck · unit | PASS · 274/274 |
| Boshqa API toʻplamlar (08–10 va rollback bilan) · integratsiya | 943/943 · 38/38 |
| Avvalgi 18 ekran toʻplami | 736/736, bittasi tuzatishdan keyin |

**Topilgan va tuzatilgan:** `phase09-ui` bir marta toʻxtadi. Sababi ilovada ekan: «Mijozlar» va «Ombor»da uzun boʻlimchadan oʻtilganda sahifa
oʻrtada qolib, roʻyxat yuklanayotganda siljirdi. 60 oʻtishda 15 marta takrorlandi, tuzatilgach 0. Tekshiruv qoʻshildi, Admin toʻplamlari
qayta oʻtdi.

## 4. Cheklovlar

- «Statistika → Tasdiqlangan tushum» eski qoida bilan hisoblaydi: qaytaruv boʻlgan kunlarda yangi boʻlimdan farq qiladi (FIN-001).
- Payme sinov va haqiqiy toʻlovi yozuvda farqlanmaydi; sinov rejimida ekran ogohlantiradi (FIN-002).
- «Qaytarildi» — qaytarilgan deb **yozilgan** pul; naqd pul haqiqatan berilganini tizim bilmaydi.
- INV-001 va 10-faza qoidalariga tegilmadi. QA-002 takrorlanmadi, ochiq. MOB-001 ochiq.

**NOT TESTED:** staging, haqiqiy telefon, Android va iPhone’da fayl yuklash, Electron, Excel (macOS `unzip` va oʻz oʻquvchimiz bilan tekshirildi),
Click toʻlovi.

## 5. Rollback va tasdiq

Flagni oʻchirish yetarli: boʻlim hech narsa saqlamaydi. Push, merge, deploy, staging va production yozuvi, flag, haqiqiy toʻlov —
**bajarilmadi**. `origin/main` = `38e61ce`. Phase 12 boshlanmadi.
