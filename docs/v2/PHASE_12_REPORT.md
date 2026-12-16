# FAYZ MARKET V2.0 — PHASE 12 HISOBOTI (qidiruv, tavsiya, murojaat, bildirishnoma)

**Sana:** 2026-12-16 · **Muhit:** faqat lokal, sintetik maʼlumot · **Kod:** `90b1e25`, tuzatish `ce8a05b`, test `d1a97b2`

| | Baho |
|---|---|
| Qidiruv va oʻxshash mahsulotlar | **PASS** (lokal) |
| Mijoz murojaatlari | **PASS** (lokal, sintetik) · real yoqish **BLOCKED**: operator, ish vaqti, saqlash muddati |
| Bildirishnomalar markazi | **PASS** (lokal) |
| Productionda yoqish | **BLOCKED** — [roʻyxat](PHASE_12_ACTIVATION_CHECKLIST.md) |

## 1. Kim nimani koʻradi

- **Mijoz:** qidiruv har xil apostrof, kirill va rus yozuvini, oddiy xatoni tushunadi; variant filtri; «Oʻxshash mahsulotlar»; buyurtma
  ichida va profilda «Doʻkonga yozish»; tepada qoʻngʻiroqcha. Bir telefonda oʻqilgan xabar ikkinchisida ham oʻqilgan boʻladi.
- **Egasi va ruxsatli menejer:** Phase 09 «Murojaatlar» ichida yozishma va javob. Ichki izoh va xodim ismi mijozga koʻrinmaydi.
- **Kuryer:** faqat oʻz yetkazmasi haqidagi xabarlar. Ruxsatsiz menejer mijoz murojaatini koʻrmaydi.

## 2. Nima oʻzgardi

| Qism | Fayl |
|---|---|
| Baza | `0015_search_chat_notices.sql` (faqat qoʻshimcha; productionga qoʻllanmagan) |
| Server | `search.ts`, `case-messages.ts`, `notices.ts` (yangi); `push.ts`, `catalog-public.ts`, `sync.ts`, `crm.ts`, `staff.ts` |
| Mijoz ilovasi | `messages.tsx` (yangi); `main.tsx`, `ux.tsx`, `product.tsx`, `prefs.ts` |
| Admin, kuryer | `notice-center.tsx` (yangi); `crm-admin.tsx`, `admin-v2.tsx`, `courier.tsx`, `main.tsx` |

Indeks: oddiy jadval, har mahsulotga bitta qator. FTS5 olinmadi: u `wrangler d1 export` zaxirasini buzishi lokalda tasdiqlandi.
Qoidalar: [SEARCH.md](SEARCH.md), [MESSAGES_AND_NOTICES.md](MESSAGES_AND_NOTICES.md).

## 3. Oʻlchov (lokal; Cloudflare uchun vaʼda emas)

| Mahsulot | Eski | Yangi | Xato yozuv bilan |
|---|---|---|---|
| 500 | 2–3 ms | 4–5 ms | 7 ms |
| 2 000 | 3–4 ms | 7–16 ms | 26 ms |
| 5 000 | 5–6 ms | 20–37 ms | 63 ms |

Yangi qidiruv sekinroq, lekin eski topmaganini topadi: «чехол» 0 → 50, «telfon gilof» 0 → 50 (500 mahsulotda). SQL: 2 → 5 (xato yozuvda 7).
21 harf terilganda serverga koʻpi bilan 3 soʻrov ketadi. D1 oʻqigan qatorlar soni lokalda koʻrinmaydi — **NOT TESTED**.

## 4. Sinovlar

| Toʻplam | Natija |
|---|---|
| Typecheck · unit | PASS · 281/281 |
| `phase12-verify` (API) | 63/63, uch yangi Workerda |
| `phase12-rollback` | `8fb29b7` dan 11/11, `38e61ce` (production kodi) dan 10/10 |
| `phase12-ui` | 47/47, yakuniy holatda ketma-ket 15 marta |
| Boshqa API toʻplamlar · integratsiya | 987/987 · 38/38 (`90b1e25`; keyin API oʻzgarmagan) |
| Avvalgi 19 ekran toʻplami | 765/765 (`ce8a05b`) |

Qoidalar nusxada ataylab buzilganda testlar yiqildi: boshqa mijoz murojaati, takroriy yuborish, ikki hodisani birlashtirish, yashirin
mahsulot, eski javobning yangisini bosishi.

**Yoʻlda topilgan va tuzatilgan:**
- Eski xato, productionda ham bor: 50 baytdan uzun qidiruv matni (taxminan 24 kirill harfi) server xatosi berardi.
- Brauzer va PWA da telefonning «Ortga»si mahsulotdan ilova tashqarisiga chiqarardi; endi roʻyxatning oʻsha joyiga qaytaradi. Birinchi
  yechimim eski `customer-v2` toʻplamini yiqitdi (35/39), qayta yozildi.
- Kuryerga yangi xabar yoʻllari yopiq qolgan edi.

**Ochiq (QA-003):** `phase12-ui` yakuniy kodning oldingi yugurtirishlarida ikki marta yiqildi. Birining sababi isbotlandi: sinov oynasi fokusni
yoʻqotgan. Ikkinchisi («Filtrlarni tozalash») bir marta boʻldi, sababi **isbotlanmagan**; keyingi 15 yugurtirishda qaytmadi, qaytsa holati
logga yoziladi. Undan oldin bir yugurtirishning logi qayta yozilib yoʻqolgan.

## 5. Cheklovlar

- Matnsiz oddiy roʻyxat boshqa serverlarda 15 soniyagacha keshda turishi mumkin (avvalgi qoida); qidiruv va tavsiya keshlanmaydi.
- Telefonga push murojaatlar uchun yuborilmaydi. Hisobsiz mijoz yoza olmaydi.
- Eski Workerga qaytilsa, ruxsatsiz menejer ham «Yangi murojaat» sarlavhasini (matnsiz) koʻradi.
- FIN-001, FIN-002, INV-001, MOB-001, QA-002 ga tegilmadi. Yangi: CHAT-001, SRCH-002, UX-017, QA-003.

**NOT TESTED:** staging, haqiqiy telefon va klaviatura, Android, iPhone, Electron, qulflangan telefonga push, dala sinovi (Phase 15).
**Provayderlar:** yangisi yoʻq. FCM va Web Push oʻzgarmagan, sinovda faqat lokal mock ishlatildi.

## 6. Rollback va tasdiq

Uchala flag (`smart_search`, `chat`, `notification_center`) oʻchsa, eski oqim darhol qaytadi; murojaat tarixi oʻchirilmaydi. Push, merge, deploy,
staging, production yozuvi, flag, haqiqiy xabar — **bajarilmadi**. Phase 13 boshlanmadi.
