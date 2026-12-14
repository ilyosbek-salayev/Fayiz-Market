# FAYZ MARKET V2.0 — PHASE 04 HISOBOTI (Admin, Mijoz, Kuryer UI — 62 maket)

**Yangilanish (2026-12-14):** bu ish egasi tomonidan `cae2ec8` sifatida commit va push qilingan, production'da. Davomi va tuzatishlar: [PHASE_04_1_REPORT.md](PHASE_04_1_REPORT.md).

**Sana:** 2026-12-14 · **Holat:** lokal review. **Push yoʻq, deploy yoʻq, commit yoʻq, Google Play yoʻq.**
Backend, auth, toʻlov, rollar, migratsiyalar, provayderlar va production pipeline oʻzgarmagan (`apps/api`,
`packages/shared` diff = 0). Sariq `#FFCC29` va barcha mavzular saqlangan.

Xarita: [PHASE_04_SCREEN_MAP.md](PHASE_04_SCREEN_MAP.md) (62 maket → fayl → mavjud amal → qabul testi).
Rasmlar: [evidence/phase04/](evidence/phase04/) (`before-390-*` / `after-390-*` — bir xil 390×844 viewport).

## Nima oʻzgardi

**Umumiy (`packages/ui`)**
- `hint.tsx` — `HintButton`/`useHint`: kompyuterda ikonka ustida 2 s turish → izoh; telefonda uzoq bosish (0,5 s)
  → izoh, **bosish sodir boʻlmaydi**; qisqa bosish — oddiy amal; klaviatura fokusida izoh, Escape/scroll/blur yopadi.
- `tokens.css` — `.hint-bubble`, `.glass` (faqat sirtlarda; `prefers-reduced-transparency` da oddiy fon).

**Admin (`apps/admin/src`)**
- Telefon: shisha yuqori karta (logo, yangilash, qoʻngʻiroqcha, menyu), sahifa sarlavhasi + izoh + ikonka;
  pastki panel **Panel / Buyurtmalar / Kuryer / Xodimlar** — rolga qarab (menejerda Xodimlar yoʻq, kuryer faqat
  oʻz ilovasini koʻradi); yuqori burchak menyusi = «Barcha boʻlimlar» (Statistika, Mahsulotlar, Kategoriyalar,
  Bannerlar, Sharhlar, Sozlamalar, Integratsiyalar…).
- Kompyuter (≥ 1024 px): ikonka relsi + 2 s izoh.
- Panel (`admin-v2.tsx`): Bugun / 7 kun / 30 kun; «Yangi buyurtmalar», «Mijoz kirishlari», «Sahifa koʻrishlar»,
  «Tugma bosishlar» faqat mavjud `/admin/analytics` dan; ruxsat boʻlmasa «Ruxsat yoʻq», maʼlumot boʻlmasa
  «Maʼlumot yoʻq». Soʻnggi buyurtmalar kartalari yon tomonga siljimaydi.
- Buyurtmalar: kartada holat, summa va keyingi amal («Qabul qilish» faqat yangi buyurtmada — oʻsha
  `PATCH /admin/orders/:id/status`), «Koʻrish».
- Yangi boʻlimlar: Kuryer (`/admin/couriers` + faol/yakunlangan yetkazmalar), Xodimlar (mavjud `StaffPanel`, faqat
  egasi). Sozlamalar indeksi boʻlimlarga olib boradi. Bildirishnomalar oynasi (mavjud ruxsat + bildirishnoma roʻyxati,
  boʻsh holat).

**Kuryer (`courier.tsx`)** — oʻtishlar, versiya tekshiruvi va `act()` mantigʻi oʻzgarmagan.
- 02 «Qabul qilish» asosiy, «Rad etish» (sabab bilan) alohida; avvalgi «Doʻkonga navigatsiya» ham saqlangan (ikkinchi darajali).
- 03 «Doʻkonga navigatsiya» asosiy + «Mahsulotni oldim».
- 04 «Yoʻlga chiqdim» alohida amal; keyin «Mijozga navigatsiya» + «Manzilga yetib keldim». Navigatsiyani ochish
  holatni oʻzgartirmaydi.
- 05 «Mijozga topshirdim»; keyin «mijoz tasdigʻi kutilmoqda» («bajarildi» emas).
- 06 xaritada belgi yoʻq → matnli manzil + «Mijozga qoʻngʻiroq qilish», soxta marshrut yoʻq.
- Xarita ~338 px, holat kartasi va tugmalar ekranda koʻrinadi; ikki marta bosish bitta oʻtish beradi (API versiyasi +1).

**Mijoz (`apps/customer/src`)**
- Har bir tabda shisha sarlavha kartasi, sahifa sarlavhalari, suzuvchi shisha tabbar, sariq faol chiplar.
- Profil: bitta roʻyxat — Sevimlilar, Manzillarim, Til va koʻrinish, Bildirishnomalar, Biz haqimizda, Doʻkon,
  Maxfiylik (statistika kaliti, siyosat, hisobni oʻchirish saqlangan). uz/ru, toʻlov usullari, olib ketish/yetkazish,
  mavzular — oʻzgarmagan.
- Kuzatish (`account.tsx` TrackingSheet): **jonli** (≤ 120 s, oxirgi yangilanish vaqti), **eski signal** (oxirgi
  maʼlum joy + aniq vaqt + ogohlantirish, harakatlanayotgandek koʻrsatilmaydi), **kutilmoqda** (manzil + holat +
  «Buyurtma tafsiloti»). Yakuniy holatda soʻrov (10 s) toʻxtaydi; «Qabul qilishni tasdiqlash» — mavjud tugma.
  Xarita yuklanmasa ham matn holati, manzil va tugmalar oʻqiladi.
- Bildirishnomalar: qurilma tarixi, boʻsh holat «Hali bildirishnoma yoʻq».

## Ekran → fayl → dalil

| Maket | Fayl | Dalil (`scripts/ui-qa/phase04-ui.mjs`) | Natija |
|---|---|---|---|
| admin 01–02 Kirish, Panel (360/390, light/dark) | `main.tsx`, `admin-v2.tsx` | panel statistikasi, yon scroll yoʻq | PASS |
| admin 03 Buyurtmalar, tez «Qabul qilish» | `main.tsx` | holat `confirmed` boʻldi | PASS |
| admin 11 Sozlamalar indeksi | `admin-v2.tsx` | qator boʻlimga olib boradi | PASS |
| admin 13 Kuryer, 15 Xodimlar | `admin-v2.tsx`, `main.tsx` | egasi koʻradi, menejer Xodimlarni koʻrmaydi | PASS |
| admin 19 Bildirishnomalar | `admin-v2.tsx` | oyna ochiladi, boʻsh holat | PASS |
| admin 22 uzoq bosish izohi | `hint.tsx` | izoh chiqadi, bosish sodir boʻlmaydi | PASS |
| admin 23 kompyuter 2 s izoh | `hint.tsx` | 2 s dan keyin izoh, oddiy bosish ishlaydi | PASS |
| admin 24 Barcha boʻlimlar | `main.tsx` | menyu varagʻi | PASS |
| admin 04–10, 12, 14, 16–18, 20–21 | mavjud ekranlar, yangi sarlavha | admin-pwa, regress, v1-storefront suitelari | KEPT / PASS |
| mijoz 01–25 (390/360, light/dark, uz/ru) | `main.tsx`, `account.tsx`, `style.css` | ekranlar, Profil varaqlari | PASS |
| yetkazish 01 jonli / eski signal / kutilmoqda / topshirilgan | `account.tsx` | uchala holat + yakuniy holat | PASS |
| yetkazish 02–06 kuryer | `courier.tsx` | tugma tartibi, ikki marta bosish = 1 oʻtish | PASS (geolokatsiya emulyatsiya) |
| yetkazish 07–11 bildirishnomalar | mavjud bildirishnoma bloklari | ekran holatlari | PASS (faqat UI) |

## Testlar (lokal, 2026-12-14)

| Tekshiruv | Natija |
|---|---|
| `npm run typecheck` | PASS |
| `npx vitest run` | PASS 129/129 (hint test qoʻshildi) |
| `node scripts/build-pwa.mjs`, admin + customer build | PASS |
| `phase04-ui` (eski signal kutish bilan) | PASS 51/51 |
| customer-v2-ui · customer-pwa-ui · admin-pwa-ui · pickup-ui | 40/40 · 11/11 · 16/16 · 5/5 |
| analytics-ui · v124-ui · about-ui · regress | 14/14 · 22/22 · 14/14 · 43/43 |
| real-device-fixes-ui | 99/100 — 1 FAIL Phase 03 dagi bilan bir xil (`7365eac` da ham) |
| v1-storefront-ui | 72/75 — 3 FAIL Phase 03 dagi bilan bir xil (`7365eac` da ham) |
| full-audit oldin/keyin (176 ekran, bir xil skript) | pastda |
| API suitelari, `integration.mjs` | ISHGA TUSHIRILMADI — `apps/api` oʻzgarmagan |
| `expansion-ui` (Android bundle, yangi lokal Worker) | PASS 54/54 |
| `scripts/android-qa/*` | ISHGA TUSHIRILMADI (emulyator) — faqat tugma matni yangilandi («Mahsulotni oldim») |

Testlar yangi joylashuvga moslandi (xatti-harakat emas): «Maxfiylik» va mavzular endi Profil qatoridan ochiladi
(analytics-ui, regress), xodim qoʻshish «Xodimlar» boʻlimida (regress), «Analitika» → «Statistika».

**full-audit (oldin → keyin, bir xil skript; oldin = `b9bec0e` alohida worktree'da):**

| Ilova | 11 px dan kichik matn | oʻng chetda kesilgan | ellipsis'siz kesilgan | 40 px dan kichik tugma |
|---|---|---|---|---|
| Admin (89 ekran) | 48 → **0** | 40 → **18** | 14 → 14 | 9 → **6** |
| Mijoz (87 ekran) | 0 → 0 | 276 → 276 (gorizontal karusellar, oʻzgarmagan) | 14 → 14 | 7 → 7 |

## BLOCKED / NOT TESTED

- Android: bildirishnoma ilova ochiq / fonda / yopiq holatda — NOT TESTED (real qurilma kerak).
- iPhone PWA push — NOT TESTED.
- Real GPS va real yetkazishda jonli kuryer xaritasi — NOT TESTED (test brauzerda emulyatsiya qilingan joylashuv).
- Admin/Mijoz APK qayta yigʻilmagan (native oʻzgarish yoʻq; Admin PWA server orqali yangilanadi — deploydan keyin).
- Real qurilmada 360/390 koʻrinish — NOT TESTED (faqat Chrome emulyatsiyasi).

## Holat

Barcha oʻzgarishlar lokal ishchi daraxtda, commit qilinmagan. Push/deploy egasining aniq ruxsatidan keyingina.
