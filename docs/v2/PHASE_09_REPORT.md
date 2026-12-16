# FAYZ MARKET V2.0 — PHASE 09 HISOBOTI (Fayz CRM Engine)

**Sana:** 2026-12-16 · **Muhit:** faqat lokal (MacBook), sintetik mijozlar · **Kod:** `f54ba71` (server), `eb7c91e` (ekranlar)

| | Baho |
|---|---|
| Minimum hajm (mijozlar, xarid tarixi, segment, rozilik, ruxsat, murojaat) | **PASS** (lokal) |
| Toʻliq hajm | **PARTIAL** — siyosatlar tasdiqlanmagan; reklama yuborgich yoʻq (ataylab) |
| Productionda yoqish | **BLOCKED** — [egasi va yurist qarorlari](PHASE_09_ACTIVATION_CHECKLIST.md) |

Kirish: HEAD `99c6961`, `origin/main` `38e61ce`, boshqa yozuvchi yoʻq. MOB-001 va Phase 07 ning ochiq sinovlari oʻz holicha.

## Audit: nima qayta ishlatildi

| Kerak boʻlgan | Bor edi | Qaror |
|---|---|---|
| Mijoz hisobi, sessiya, oʻchirish | `customers.ts`, `customers` | ikkinchi model yaratilmadi |
| Xarid, qaytarish, narx dalili | `orders`, `order_pricing`, `order_returns` | faqat oʻqiladi |
| Sof xarid summasi | Phase 08 `goodsSpent` | bir xil taʼrif, test solishtiradi |
| Ball va daraja | `loyaltyView` | qayta ishlatildi |
| Shaxsiy aksiya | `audience='customers'` | CRM faqat mijozlar roʻyxatini beradi, narxni dvigatel hisoblaydi |
| Sharh, nizo | `product_reviews`, `deliveries` | kartada koʻrinadi |
| Rozilik, eslatma, murojaat | yoʻq edi | yangi jadvallar |

Batafsil: [arxitektura](CRM_ARCHITECTURE.md) · [ruxsatlar](CRM_PERMISSIONS.md) · [rozilik](CONSENT_POLICY.md).

## Majburiy testlar (`scripts/v1/phase09-verify.mjs`)

| Test | Natija |
|---|---|
| A — ruxsat | PASS — 18 marshrut: mehmon va mijoz 401, kuryer 403; ruxsatsiz menejer hech narsa koʻrmaydi; cheklangani yashirin raqam koʻradi |
| B — kam maʼlumot | PASS — roʻyxatda manzil, joylashuv, izoh, eslatma, hash, token yoʻq; bir javobda koʻpi bilan 50 mijoz |
| C — rozilik | PASS — oldindan belgilanmagan; rad etish navbatdagini darhol toʻxtatadi; yuborishdan oldin qayta tekshiriladi; buyurtma xabari baribir yetib boradi (FCM oʻrnida lokal mock) |
| D — hisob | PASS — 100 000 + (300 000 − 100 000) = **300 000**; bekor qilingan 200 000 kirmaydi |
| E — shaxs | PASS — ismdosh ikki mijoz va mehmon buyurtmasi birlashmaydi |
| F — egalik | PASS — ID almashtirib birovning buyurtma va profili olinmaydi |

## Web-ilova sinovi (`scripts/ui-qa/phase09-ui.mjs`, yangi build + lokal Worker)

53/53: egasi mezon, ruxsat va matnni ekrandan kiritadi → mijoz SMS roziligini beradi → CRM20 kodi va 12 000 ball bilan
buyurtma → Admin kartasida **183 000** (200 000 − 20 000 − 12 000 + 15 000 yetkazish) → Admin’da bekor qilish: ball 12 000 qaytdi,
sof xarid 200 000 da qoldi → ikkinchi xarid 400 000 va «VIP», pul qaytarilgach yana 200 000 → segmentga taklif → eslatma, murojaat
→ rozilikni qaytarib olish. Rollar: egasi, ikki xil menejer, kuryer, mijoz, mehmon. Oʻlchamlar: Customer 320–1280, Admin
320–1440, yorugʻ/toʻq, uz/ru.

## Regressiya

| Suite (`eb7c91e`, izolyatsiyalangan Workerlar) | Natija |
|---|---|
| Typecheck · unit | PASS · 256/256 |
| `phase09-verify` | 93/93 — 14 yugurtirishdan 12 tasi toʻliq; birinchisi 91/93 (skriptning ikki xatosi), bittasi uzilish bilan (QA-002) |
| `phase09-rollback` (`99c6961`, `38e61ce`) | 11/11 · 11/11 |
| `phase08-verify` · `phase08-rollback` · `phase07-verify` | 92/92 · 10/10 · 71/71 |
| Boshqa 11 API suite · integratsiya | 579/579 · 38/38 |
| `phase09-ui` | 53/53 |
| Avvalgi 16 UI suite | 631/631, uchtasi takrorlangach |

Takrorlanganlar: `expansion` (Chrome yoʻli va oʻz Workeri kerak) va `real-device-fixes` (geolokatsiya «rad etilgan» boʻlishi kerak) —
sinov sharoiti; `phase06` — QA-001, quyida. Brauzer: koʻrinadigan Chrome, har safar yangi vaqtinchalik profil. Loglar:
`artifacts/reports/phase09/` (git’dan tashqarida).

## Yoʻlda topilganlar

- Telefonda xarid tarixidagi summa qatordan chiqib ketardi — tuzatildi (yangi kod).
- **QA-001 yopildi.** Oflayn xarita testi baʼzan yiqilardi: Chrome tarmoqni «3g» deb baholasa, ilova katta yuklashdan oldin
  toʻgʻri savol beradi, test esa javob bermasdi. Xato «3g» ni ataylab berib aynan takrorlandi. Ilova kodi oʻzgarmadi;
  `phase05-ui` va `phase06-ui` endi savolga javob beradi, tekshiruvlari oʻzgarmagan.
- **QA-002 ochiq.** `phase09-verify` 14 yugurtirishdan birida 85 tekshiruvdan keyin «fetch failed» bilan toʻxtadi (tekshiruv
  yiqilmagan, ulanish uzilgan). Keyingi 8 toʻliq yugurtirish va 122 ta alohida urinishda takrorlanmadi, sababi topilmadi.
  Skript endi uzilish sababini va Worker logini chiqaradi.

Oʻzgartirilgan eski testlar: `phase08-verify`, `phase08-rollback` (sxema «0012» → «0012 yoki yangi»), `phase05-ui`, `phase06-ui`
(yuqorida). Biror tekshiruv olib tashlanmadi va yumshatilmadi.

## Migratsiya va rollback

`0013_crm.sql` — 8 yangi jadval, trigger va indekslar; mavjud jadval qayta qurilmaydi, qator oʻzgarmaydi. Faqat lokal test
bazalarida qoʻllangan. Rollback ikki yoʻl bilan sinaldi: flagni oʻchirish va eski Worker (`99c6961`, jonli `38e61ce`) — 11/11 dan.
Kirish, checkout, profil va hisob oʻchirish ishlaydi, CRM maʼlumoti saqlanadi.

## Cheklovlar

- Menejer «Buyurtmalar» boʻlimida telefon va manzilni avvalgidek koʻradi; CRM faqat mijozlar bazasini himoya qiladi (egasi qarori).
- Segmentli roʻyxat har safar barcha xaridni qoʻshib chiqadi: 5 000 mijoz va 20 000 buyurtmada 19 ms, katta bazada CRM-002.
- Taklif uchun segment 500 mijozgacha. Murojaatni xodim ochadi; mijoz bilan yozishma — Phase 12.

## Holatlar

PASS: yuqoridagi lokal sinovlar. BLOCKED: siyosatlar (10 qaror), `/privacy` matni, retention. NOT TESTED: staging D1, Android APK va
emulyator (topshiriq boʻyicha keyinga qoldirilgan), haqiqiy telefon, haqiqiy FCM/SMS. FAIL: yoʻq; QA-002 sababi nomaʼlum.

## Tasdiq

Push, merge, deploy, staging va production yozuvi, flag, haqiqiy xabar yoki toʻlov — **bajarilmadi**. `origin/main` = `38e61ce`.
Phase 10 boshlanmadi ([tayyorgarlik](PHASE_10_PREPARATION.md)).
