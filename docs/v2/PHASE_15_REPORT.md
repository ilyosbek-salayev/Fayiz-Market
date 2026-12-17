# FAYZ MARKET V2.0 — PHASE 15 HISOBOTI (yakuniy sinov, reliz nomzodi, topshirish)

**Sana:** 2026-12-17 · **Nomzod:** `v2-rc1`, commit `20c4832` · **Tayanch:** `0c3798d` · Faqat lokal. Jonli doʻkon: `38e61ce`, sxema 0011 (bugun `/health` orqali oʻqildi)

> **Yangilandi (2026-12-17, kech):** nomzod endi `v2-rc3` (`fd63733`), toʻliq regressiya PASS. Natijalar va push qarori: [PUSH_READINESS.md](PUSH_READINESS.md). Quyida `v2-rc1` hisoboti.

| Bosqich | Holat |
|---|---|
| Lokal tayyor | **HA** |
| Egasi koʻrib chiqishiga tayyor | **HA** |
| Relizga tayyor | **YOʻQ**: haqiqiy qurilma sinovi ochiq, migratsiyalarga ruxsat yoʻq |
| Mijoz qabul qildi | **YOʻQ**: hech kim tasdiqlamagan ([ACCEPTANCE.md](ACCEPTANCE.md)) |

## 1. OPS-003 (P1): yopildi

**Xavf:** production sozlamasini tanlagan har qanday Wrangler buyrugʻi, hatto `--dry-run` ham, deploy skriptini ishga tushirar va kutilayotgan migratsiyani jonli
bazaga qoʻyishi mumkin edi. **Endi** skript (`gate.mjs`) birinchi qatorda kim chaqirganini tekshiradi:

| Kim chaqirdi | Nima boʻladi |
|---|---|
| Cloudflare, `main` buildi | avvalgidek: testlar, sxema, deploy |
| Cloudflare, boshqa branch · GitHub Actions · shu Mac | darhol rad: test ham, tarmoq ham, fayl ham yoʻq |
| Odam `FAYZ_PRODUCTION_DEPLOY=fayz-market-api` bilan | testlar ishlaydi, migratsiya **hech qachon** qoʻyilmaydi |

Dalil: `gate-check.mjs` 18/18. Xavfli buyruq amaldagi sozlamada takrorlanmadi: haqiqiy Wrangler vaqtinchalik test sozlamasi bilan, tarmoq yopiq, hisobsiz ishga
tushirildi. `main` auto-deploy tartibi oʻzgarmadi.

**Shu tekshiruvda topildi:** darvoza 0013–0016 ni oʻzi qoʻymaydi (trigger matnida `UPDATE`/`DELETE` bor). Yaʼni V2 push qilinsa, deploy xavfsiz toʻxtaydi, jonli
doʻkon eskisida qoladi. Migratsiyalar avval qoʻlda qoʻyiladi: [RELEASE_AND_ROLLBACK_PLAN.md](RELEASE_AND_ROLLBACK_PLAN.md).

## 2. Nomzod

Toza nusxada, `package-lock.json` boʻyicha yigʻildi (`scripts/release/rc.sh`). Fayllar `artifacts/rc/v2-rc1/` da; `dist/` dagi amaldagi fayllarga tegilmadi. Toʻliq
roʻyxat: [RC_MANIFEST.json](evidence/v2-rc1/RC_MANIFEST.json).

| Fayl | Versiya (kod) | Imzo | Sinov |
|---|---|---|---|
| Customer APK | 1.2.4 (16) | avvalgi barcha APK bilan bir xil | emulyator PASS · telefon NOT TESTED |
| Admin APK | 1.2.4 (15) | bir xil | emulyator PASS · telefon NOT TESTED |
| Customer AAB | 1.2.4 (16) | Play yuklash kaliti | yuklanmagan |
| PWA (mijoz va admin) | 1.2.4 | — | brauzer PASS · iPhone NOT TESTED |
| macOS .dmg | 1.2.4 | ad-hoc, Apple tasdigʻi yoʻq | shu Mac'da PASS (lokal manzilli bir xil build) |
| Windows .exe | 1.2.4 | imzosiz | NOT TESTED |
| iPhone native (.ipa) | — | — | **BLOCKED**: Apple Developer hisobi yoʻq |

Koʻrinadigan versiya 1.2.4 qoldi: uni oʻzgartirish alohida ruxsat talab qiladi.

## 3. Shu fazada topilgan va tuzatilgan

| Kamchilik | Endi |
|---|---|
| OPS-003 | 1-boʻlim |
| Windows/macOS admin doʻkonning xarita sozlamasini oʻzi rad etardi: Fayz xaritasi yoqilsa, kompyuterda koʻrinmasdi | ruxsat etilgan; admin ilova soʻraydigan har bir yoʻl testda tekshiriladi |
| `npm run deploy` (`apps/api`) lokal sozlamani jonli server nomi bilan yuklashga urinardi | rad etadi |
| iCloud kutubxona fayllarini diskdan olib qoʻygani uchun build osilib qoldi | nomzod va regressiya iCloud'dan tashqaridagi toza nusxada |

## 4. Sinovlar (loglar: `artifacts/reports/phase15/`)

| Toʻplam | Natija |
|---|---|
| Typecheck · unit | PASS · 307/307 |
| `node scripts/deploy/gate-check.mjs` | PASS 18/18 |
| `node scripts/v1/phase15-verify.mjs` — bitta buyurtma boshidan oxirigacha | PASS 31/31, uch yangi serverda |
| `node scripts/v1/phase15-restore.mjs` — zaxira va tiklash | PASS 10/10 |
| `node scripts/ui-qa/phase15-compat.mjs` — yangi ilova eski serverda va aksincha | PASS 12/12 |
| `node scripts/android-qa/phase15-emulator.mjs` · `phase08-emulator.mjs` | PASS 30/30 · 42/42 (**emulyator**) |
| `node scripts/ui-qa/phase15-desktop.mjs` | PASS 10/10 (macOS) |
| 02–14-fazalar: API · integratsiya · ekranlar | PASS 1240/1240 (28) · 38/38 · 883/883 (22) |

**Bogʻlangan buyurtma:** xato yozilgan qidiruv → aksiya + promokod + ball → 421 000 soʻm → rezerv → mock Payme (besh marta bir vaqtda, bitta toʻlov) → kuryer va jonli
joylashuv → topshirish → ombor, CRM, «Savdo va tushum», xabarlar. Oxirgi dona 20 ta soʻrovda bir marta sotildi. Bekor qilish va qaytarish bir marta hisoblandi.
Ikki mijoz bir-birini koʻrmadi. V2 bayroqlari oʻchiq holda eski buyurtma va naqd toʻlov ishladi.

Yiqilgan urinishlar mening sinov skriptlarimdagi xatolardan edi (maydon nomi, tugma joyi, Android ruxsat oynasi); ilova xulqiga mos tuzatildi, talab yumshatilmadi.

## 5. PASS / PARTIAL / BLOCKED / NOT TESTED

| Holat | Nima |
|---|---|
| PASS (lokal) | buyurtma, narx, qoldiq, ball, tushum, maxfiylik, yangilash, zaxira, orqaga qaytish |
| PARTIAL | bitta admin hamma platformada: Windows yoʻq |
| BLOCKED | jonli SMS (mijoz talabida «shart»), Payme/Click va fiskal chek, iPhone native |
| NOT TESTED | Samsung A17, iPhone, Windows, qulflangan ekranda GPS, haqiqiy push, ikki telefonli yetkazish, 20–30 marshrut, staging, haqiqiy D1/CPU oʻlchovi |

Telefon ulanmagan edi. Egasi uchun aniq qadamlar: [DEVICE_TEST_TABLE.md](DEVICE_TEST_TABLE.md).

## 6. Ochiq xavflar

- **Jonli GPS va navigatsiya tayyor deb belgilanmaydi**: dala sinovi yoʻq.
- 2FA: eski admin ilovada kod maydoni yoʻq. Hamma xodim yangilanmaguncha yoqilmaydi.
- QA-002, QA-003: shu regressiyada chiqmadi, sababi topilmagan, **ochiq**.
- Imzo kalitlari va zaxiralarning shu Mac'dan tashqarida nusxasi yoʻq (OPS-002). Kalit yoʻqolsa, Android ilovani yangilab boʻlmaydi.
- ≈ 700 faol mijoz — 14-faza **modeli**, oʻlchov yoki kafolat emas ([RESOURCE_MODEL.md](RESOURCE_MODEL.md)).
- Staging oʻlchovi chegarasi taklif qilingan ([PHASE_15_PREPARATION.md](PHASE_15_PREPARATION.md)), bajarilmadi.

## 7. Egasidan kerak

1. Samsung A17 ni USB orqali ulash (≈ 40 daqiqa, jonli doʻkonga tegilmaydi).
2. Mijoz bilan A hajmni yozma tasdiqlash; ayniqsa A1 (SMS) va A6 (onlayn toʻlov) boʻyicha kelishuv.
3. Staging'ga ruxsat: ikki telefonli yetkazish, push va iPhone checkout shusiz sinalmaydi.
4. Shundan keyin: zaxira, 0012–0017 va push uchun **alohida** ruxsat.

Qoʻllanma: [OWNER_GUIDE.md](OWNER_GUIDE.md).
