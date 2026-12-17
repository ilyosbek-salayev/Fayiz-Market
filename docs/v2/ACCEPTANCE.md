# Qabul roʻyxati

Holat: 2026-12-17, nomzod `v2-rc2`. Bu jadval hech kimning nomidan tasdiqlanmagan: oxirgi ustunni mijoz yoki egasi oʻzi toʻldiradi.

**PASS** lokal yoki emulyatorda isbotlangan · **PARTIAL** bir qismi · **BLOCKED** tashqi narsa yetishmaydi · **NOT TESTED** sinalmagan

## A. Mijoz soʻragan topshiruv hajmi

Manba: `ilova app.pdf` (mijozning yozma talabi) va V1 texnik topshirigʻi ([FAYZ_MARKET_V1_REQUIREMENTS.md](../v1/FAYZ_MARKET_V1_REQUIREMENTS.md)). **Imzolangan
yoki alohida tasdiqlangan hajm hujjati topilmadi**: A ustunni mijoz bilan tasdiqlash egasining vazifasi.

| # | Talab | Manba | Platforma | Dalil | Holat | Tasdiq (ism, sana) |
|---|---|---|---|---|---|---|
| A1 | Telefon raqam va tasdiqlash kodi bilan kirish («shart») | PDF 1-bet | hammasi | `phase13-verify` (mock SMS) | **BLOCKED**: Eskiz shartnomasi va kalit yoʻq. Hozir hisobsiz yoki parol bilan | |
| A2 | GPS yoki xaritadan manzil, ortiqcha yozmasdan | PDF 1 | Android, PWA | `real-device-fixes`, `phase05-ui` | PASS (emulyator, brauzer) · telefonda NOT TESTED | |
| A3 | Kuryer mijoz telefonini koʻradi | PDF 1 | Android | `phase07-ui`, `phase15-compat` | PASS | |
| A4 | Olib ketish, naqd, bank oʻtkazmasi, kuryer | PDF 1 | hammasi | `pickup`, `phase15-verify` | PASS | |
| A5 | Kuryer haqi alohida qoʻshiladi | PDF 1 | hammasi | `phase15-verify` | PASS | |
| A6 | Toʻgʻridan-toʻgʻri onlayn toʻlov | PDF 1 | hammasi | mock: `phase13-verify`, `phase15-verify` | **BLOCKED**: Payme/Click shartnomasi, fiskal talab | |
| A7 | Tushunarli admin, narx «1 000 000» koʻrinishida | PDF 2 | Android, kompyuter | `phase04-ui`, `real-device-fixes` | PASS | |
| A8 | Mahsulot rangi va xususiyatlari | PDF 4 | hammasi | `real-device-fixes` | PASS | |
| A9 | Aksiyalar (PDF'da «ixtiyoriy») | PDF 4 | hammasi | `phase08`, emulyator 42/42 | sinovda, yoqilmagan | |
| A10 | Doʻkon manzili, bannerlar, brend admin'dan | V1 §17 | hammasi | `v1-storefront` | PASS | |
| A11 | Bitta admin hisobi hamma platformada | V1 §17 | Android, macOS, Windows | macOS 10/10, emulyator 30/30 | PARTIAL: Windows NOT TESTED | |
| A12 | Android ilovalar eskisining ustidan yangilanadi | V1 §17 | Android | emulyator 30/30, Samsung A17 41/41 | PASS (A17 da alohida sinov paketi; haqiqiy ilova ustidan hali emas) | |
| A13 | iPhone'da ishlash (bosh ekranga qoʻshiladigan sahifa) | keyingi kelishuv | iPhone | `customer-pwa`, `admin-pwa` (brauzer) | haqiqiy iPhone NOT TESTED; bu App Store ilovasi **emas** | |

## B. Toʻliq V2: tayyorlangan, hali yoqilmagan

| # | Imkoniyat | Lokal | Yoqishdan oldin kerak | Holat |
|---|---|---|---|---|
| B1 | Aksiya, promokod, ball | PASS | 12 ta narx/ball qarori, mijoz uchun qoida matni | yoqilmagan |
| B2 | CRM, rozilik | PASS | huquq va matnlar, yurist | yoqilmagan |
| B3 | Ombor | PASS | mas’ul xodim, rezerv muddati, birinchi sanoq | yoqilmagan |
| B4 | «Savdo va tushum» | PASS | kim koʻradi | yoqilmagan |
| B5 | Aqlli qidiruv, xabarlar markazi, murojaatlar | PASS | murojaatga kim javob beradi, maxfiylik matni | yoqilmagan |
| B6 | Ikki bosqichli kirish, tiklash kodlari | PASS | **hamma** admin ilova yangilangan boʻlsin: eskisida kod maydoni yoʻq | yoqilmagan |
| B7 | SMS, Payme, Click (yangi oqim) | mock PASS | shartnoma, kalit, fiskal chek | jonli BLOCKED |
| B8 | Fayz xaritasi, navigatsiya, jonli kuzatuv, fon GPS | PASS (sintetik GPS) | haqiqiy telefon, 20–30 yoʻnalish, yurist | **tayyor emas**: dala sinovi NOT TESTED |

## C. Reliz toʻsiqlari

| Toʻsiq | Holat |
|---|---|
| Buyurtma yoʻqolishi yoki ikkilanishi | lokal sinovda yoʻq |
| Notoʻgʻri summa, qoldiq, ball | lokal sinovda yoʻq (`phase15-verify`, oxirgi «kitob» tekshiruvi) |
| Boshqa mijoz maʼlumoti koʻrinishi | lokal sinovda yoʻq |
| Imzo, package ID, versionCode | toʻgʻri |
| OPS-003: lokal buyruq production deployni uygʻotishi | **yopildi** (`gate-check` 18/18) |
| Jonli bazaga 0012–0017 | qoʻlda, ruxsat bilan qoʻyiladi: darvoza ularni avtomatik qoʻymaydi |
| Samsung A17: asosiy oqim | oʻtdi ([PUSH_READINESS.md](PUSH_READINESS.md)) |
| iPhone, Windows, haqiqiy push, GPS, ikki telefon | **OCHIQ** ([DEVICE_TEST_TABLE.md](DEVICE_TEST_TABLE.md)) |
| A1 va A6 | **OCHIQ**: shartnoma yoki mijoz bilan yozma kelishuv kerak |

## Qabul

| Rol | Ism | Nimani qabul qildi yoki rad etdi | Sana | Imzo |
|---|---|---|---|---|
| Egasi | | | | |
| Mijoz | | | | |
