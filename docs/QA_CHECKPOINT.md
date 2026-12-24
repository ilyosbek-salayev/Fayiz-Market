# QA checkpoint

Short, newest first. Each entry: what was verified, how, result, what was NOT verified. Detailed logs stay in the
git-ignored `.local-qa/`.

## 2026-12-24 — V2 activation audit and storefront gate (local)

Baseline local/main/live 3a7a37f: schema 0020 healthy; owner storefront has only admin_2fa and owner_recovery active, 9/30 V2 flags ready for opt-in. Public catalogue has zero products/categories; privacy and account deletion HTTP 200. No production writes. Baseline typecheck, 335/335 unit, 18/18 gate, phase15 synthetic combined commerce 31/31 PASS. Map manifest and graph 25/25 hashes match. Phase 05 first run 40/41: stale test assumed promotions not ready; corrected test separately verifies a genuine blocked module (SMS 409), reviewed promo opt-in and rollback; rerun 43/43 PASS. Phase 06 navigation 62/62, Phase 07 synthetic live delivery 75/75, Phase 12 search/chat/notices 63/63, Phase 13 mock SMS/payments 75/75, owner security 22/22, local mock Brevo 17/17 PASS. New test reproduced storefront falsely advertising known blocked stale rows; fixed effective projection, shape preserved. Typecheck, 336/336 unit and isolated API stale rows / ETag 304 PASS; final patched deploy gate 18/18 and phase15 synthetic combined commerce 31/31 rerun PASS. Not deployed. Real provider contracts, catalog, business policies, real devices/field routes, production opt-in and Play review remain open.

## 2026-12-24 — Brevo restricted-key connection check (local)

Owner confirmed actual registration email arrived in Gmail at 05:21 Tashkent; recipient/OTP not recorded here. Prior admin /senders check returned HTTP 403 because separate Account scope may be denied. Use aggregate transactional statistics (no recipient or messages exposed) instead; connection is not delivery proof. Unit 335/335, typecheck, gate 18/18 and isolated mock integration 17/17 PASS (Account /senders explicitly returns 403). Updated production smoke preserves no OTP echo, no real test delivery or fake customer creation when email is enabled; owner live config and invalid-address probe 17/17 PASS. No expanded credentials, IP changes or native client changes. Owner authorized deployment.

## 2026-12-24 — Email-only (Brevo / Resend) candidate (local)

335/335 unit tests, typecheck, 4/4 compiled UI configurations, 17/17 isolated Worker/Brevo mock checks (owner-managed encrypted credential, no echo, SMS unavailable, register, one-time code, login, reset, session revocation and deletion). Both PWAs compiled; signed Android candidate 23 validated via bundletool, all compiled assets byte-matched. Old build 22 retained. Provider signup, active sender and real email delivery remain NOT TESTED; no production changes. Resend sending-only key handling corrected without demanding full access. OTP quota below free provider limits. Read-only connection test is not delivery proof.

## 2026-12-24 — Guest-first closed-test readiness (local)

Provider-dependent registration, code login, password reset and phone-link UI now follow the server's actual authentication availability; existing password login and guest checkout are preserved. The web deletion instructions no longer require unavailable SMS. Typecheck, 328/328 unit tests and 4/4 compiled customer UI provider-availability configurations PASS (local mock config, no provider send or production write). No real SMS/email, production deploy, Play upload or physical-device verification. Closed testing can use guest checkout; before public release verify real catalog, abuse guard, contact/support and account-deletion flow. Never attach guest orders by raw telephone number. Owner credentials and existing data unchanged.

## 2026-12-24 — Owner authentication and recovery (local)

Owner-security regression against isolated D1: 22/22, 328/328 unit tests, typecheck, 18/18 deploy gate and targeted browser UI 25/25 PASS; both PWAs built. Broad phase13 UI ran 30 checks before an unrelated detached-frame failure in payment screens; no full payment QA claim. Auth endpoints no-store; enrolled MFA cannot be bypassed by a global flag; recovery code and password update atomic; concurrent reuse refused, sessions revoked; password confirmation required. Security flags reviewed but default off, no production changes. Actual owner enrollment/password and email provider remain pending.

## 2026-12-24 — Unified launcher brand (local only)

Approved light cart artwork is visually identical to the supplied reference. Both Android launchers, PWA icons, iOS app/launch icons, desktop and Play listing use the same light master. In-app dark mark only uses the active dark theme; no cross-theme logo fallback. 17/17 asset checks, typecheck, 328/328 unit tests and customer/admin PWA builds PASS. Final native rebuild, device checks, GitHub push and production deploy pending.

## 2026-12-24 — Owner account cutover and automatic build check

Owner Worker live on new account, 20/20 D1 migrations, clean data, four encrypted secrets, owner login PASS. Android 21 signed AAB and two APKs: new endpoint and checksums PASS. `f129f24` main config and verification scripts moved to the owner account; typecheck, 325/325 unit tests, 18/18 deploy gate checks PASS. Old Worker auto-build disabled but old service/data unchanged. New Worker Git repository linked, production branch `main`, automatic builds enabled. This documentation checkpoint triggers and verifies the first owner-side automated deployment. Live result pending; do not infer from this commit alone. Real-device, push receipt, real SMS/payment, email recovery, desktop packaging and Play review remain open.

## 2026-12-23 — Cloudflare build failure regression

Cloudflare and GitHub failed at 81772d2: commerce.test.ts:15 expected reviewed switches to remain not-ready. Corrected the test for explicit stored opt-in and added commerceState checks with no policy, test policy, owner policy and independent rollback. No runtime code, migrations, live flags or permissions changed. Local typecheck, 325/325 unit tests (48 files), 18/18 deploy gate checks PASS. Production health before push: 86adf70, schema 0020. New deployment verification pending.

## 2026-12-22 — Owner-controlled rollout

Isolated D1 without preview. Four products, two visible. Search, internal notices and dispatch enabled independently, manager/courier writes denied, rollback passed. Phase 12 63/63, gate 324/324. See `artifacts/rc/2.0.0-rc1-f24b536/activation-20261222/` for actual live state.

## 2026-12-22 — V2.0.0 RC1 (local only)

HEAD f24b536 plus local diff. Android 19, iOS 145. Typecheck, 322 unit tests, local API phases and 18→19 emulator installation passed. Public release NO-GO. See `artifacts/rc/2.0.0-rc1-f24b536/HISOBOT.md`.

## 2026-12-21 — INV-001, lokal

`47da736` ustida 0019 bilan 409 PAID_ORDER takrorlandi. 0020 bilan 200, rezerv bir marta boʻshadi. Parallel 200/409, qisman refund va dalilsiz holat himoyasi PASS. `node scripts/v1/inv-001-verify.mjs`, typecheck va 62 test PASS. [Dalil](../artifacts/inv-001-lICGyD/HISOBOT.md). Qurilma, brauzer, provayder va production NOT TESTED.

## 2026-12-21 — A17 QA kuryer va Mac xaridor xaritasi, lokal

`main` `7668891`, A17 QA 1.2.4 (17), Chrome, ajratilgan 0019. `FM-MXWV05GC-1CB4D5` xaritasida 18 yangilanish, jumladan tuzatishdan oldin qulfda ikkita. HTTP orqali kelgan oxirgi nuqta va uning yangiligini qayta ulanishda aniqlash tuzatildi. Yakuniy kodda 22 soniyalik nuqta qayta ochilganda to‘g‘ri ko‘rindi. Topshirilgach 102 soniya yangi nuqta yo‘q. Typecheck, unit 76/76, API 75/75, Chrome 37/37 PASS.

Qulfdagi ikki nuqta oralig‘i 7 m, aniqligi 24 va 14 m. Yakuniy kodda qulf bilan aniqlik chegarasidan katta jismoniy siljish ochiq. [Lokal dalillar](../artifacts/a17-map-BR4nLa/HISOBOT.md). Push va deploy qilinmadi.

## 2026-12-20 — V2 qabul regressiyasi, lokal 1A/1B/1C

`main` `cceb12a` + ishchi o‘zgarishlar, 1.2.4 / Android QA 17. Ochiq kuzatuvdagi kechikkan holat, asossiz ETA izohi va manzil belgisi tuzatildi. Typecheck, ikkala PWA va Android debug, Vitest 314/314, integration 38/38, jonli kuzatuv UI 37/37 PASS. [Hisobot va loglar](../artifacts/v2-accept-x6I75F/HISOBOT.md) faqat lokal.

iPhone 17e Simulator, Chrome Owner/Manager va Pixel 7 AVD. Yakuniy uchta buyurtma PASS, 86,394 s uzilishdan so‘ng signal tiklandi. Dublikat, HTTP 409, topshirilgach GPS so‘rovi va Android qulashlari kuzatilmadi. Ikki haqiqiy telefon, yopiq push, SMS, to‘lov va fiskal tasdiq ochiq. [Qabul](v2/ACCEPTANCE.md) imzolanmagan.

Push va reliz NO-GO. Jonli `9c6d6b4` / 0018. Lokal himoya 0019 ni yozishdan oldin to‘xtatdi. [D1](DATABASE_POLICY.md) va [reliz](DEPLOYMENT.md) uchun alohida ruxsat kerak. Commit, push va deploy bajarilmadi.

## 2026-12-20 — 1C, mahalliy topshiruv tekshiruvi

`main`, `cceb12a67a09` + saqlangan 1A/1B va lokal 1C, 1.2.4 (Android QA debug, versionCode 17). Toshkent vaqti 05:50–06:17 va 13:31–14:00. Dalillar `artifacts/qa-1c-i3hSw9/` ichida, qurilma loglari UTC, `exits.txt` vaqtlari UTC+5. Quyidagi PASS faqat yozilgan lokal muhitga tegishli. [Qabul roʻyxati](v2/ACCEPTANCE.md) imzolanmagan.

**21-dekabr uchun xulosa.** Asosiy oqim lokal namoyishdan o‘tdi. Ikki virtual qurilma va vaqtinchalik serverlar sinovdan so‘ng to‘xtatildi. Kelishilgan hajmni topshirish va to‘liq V2 uchun ruxsat berishga dalil yetarli emas. A1, A6 va qurilma sinovlari ochiq. Hech bir talab yozma roziliksiz keyinga qoldirilmadi.

- Joriy manba bilan `npm run typecheck`, `node scripts/build-pwa.mjs` (ikkala PWA), ikkala Android web build va Gradle `--offline :customer:assembleDebug :admin:assembleDebug` PASS. Vaqtinchalik debug nusxada faqat loopback TLS sertifikati va `.qa` paketlari ishlatildi. `bash scripts/codex-audit/location-consent-test.sh` 30/30 + 9/9 (JVM).
- `npm test -- --maxWorkers=1` vaqtinchalik nusxada asosiy `wrangler.toml` yetishmagani uchun FAIL. Shu buyruq asl ishchi nusxada 47 fayl, 314/314 PASS. `node scripts/integration.mjs` vaqtinchalik Worker bilan 38/38 PASS. Dalil `unit-final.log`, `integration.log`, `ts.log`, `pwa-1c.log`, `apk-final.log`.
- A — iPhone 17e, iOS 27.3 Simulator, Safari 390×699, lokal PWA sahifasi ichki test oynasida. B — Pixel 7 AVD, Android 16 / API 36, 1080×2400, WebView 133, mahalliy admin QA. Owner va Manager alohida Chrome 158 sessiyalarida. Sintetik mehmon xaridor va alohida kuryer, lokal Worker/D1/R2, Xorazm yoʻl paketi. Tashqi xarita havolasi ushlab qolindi.
- `node scripts/v1/phaseNN-verify.mjs` (`api06.log`–`api13.log`, `api15.log`) PASS — 06 62/62, 07 71/71, 08 92/92, 09 93/93, 10 75/75, 11 44/44, 12 63/63, 13 75/75, 15 31/31.
- `node scripts/ui-qa/checkout-location.mjs` 14/14 PASS. Zoom, o‘lcham, saqlangan nuqta, yozma manzil va GPS rad etilishi tekshirildi. Oflayn savat saqlandi. Server yozgandan so‘ng javobni uzish va qayta yuborish natijasida bitta buyurtma qoldi. `1a-final.log`.
- Shu PWA buildda `node scripts/ui-qa/courier-navigation.mjs` 6/6 PASS. Lokal sinovda HTTP aloqasi uzildi (`1b-final.log`, ECONNRESET). Har bir test API soʻrovi yangi ulanishda oʻtdi (`1b-recheck.log`). Tayinlangan va qabul qilingan holatda doʻkon, olingach mijoz, holat oʻzgarmadi. Yozma manzil, oʻchiq navigatsiya sababi va alohida tashqi tugma ham tekshirildi.
- `node scripts/ui-qa/phase05-ui.mjs` 43/43 va `node scripts/ui-qa/phase06-ui.mjs` 32/32 PASS (`phase05-ui-1c.log`, `phase06-strict.log`). Qidirilgan joy nomi saqlanishi, tirbandlik izohi, keshlangan buyurtma ogohlantirishi va tashqi havola manzili tekshirildi. 06 da oldingi ikkita shartsiz muvaffaqiyat olib tashlandi.
- `node scripts/v1/storefront-verify.mjs` 154/154, `node scripts/v1/real-device-fixes-verify.mjs` 85/85 PASS. `customer-pwa-ui` 11/11 va `admin-pwa-ui` 15/15 PASS — Chrome, 390 px, lokal xavfsizlik sarlavhalari va service worker. [Oqim skrinshotlari](../artifacts/qa-1c-i3hSw9/E2E.md) lokal, Git’ga kiritilmagan.
- `node scripts/ui-qa/real-device-fixes-ui.mjs` Chrome’da 109/109 PASS. `node scripts/ui-qa/v1-storefront-ui.mjs` tashqi xarita uslubi yopiq muhitda 77/78. `QA_LOCAL_MAP_STYLE=1 node scripts/ui-qa/v1-storefront-ui.mjs` lokal uslub va haqiqiy MapLibre bilan 78/78 PASS. Canvas ko‘rinishi ham tekshirildi. Internetdagi OpenFreeMap NOT TESTED.
- `checked.txt` — oxirgi 31 ta lokal API, integratsiya va UI sinov loglari. `exits.txt` dastlabki xatolarni ham saqlaydi. Asl papkada oxirgi TypeScript va Vitest 314/314 PASS (`ts-end.log`, `unit-end.log`). `working-tree.txt` — 1A/1B ham kirgan diff ro‘yxati. Sinovdagi o‘zgargan manbalar asl fayllar bilan bir xil. `git diff --check` PASS. Jonli versiya va sxema tekshirilmadi.

### Ikki profil bilan yakuniy oqim

13:34–13:40, bir xil PWA va QA manbasi. iOS Safari test sahifasi oddiy UI tugmalarini bosdi. Android WebView’da ham UI orqali bosildi. GPS nuqtalarini ADB orqali yo‘l bo‘ylab uzatdik. `resume.log` da oldingi Safari oynalari ham bor. Oxirgi marshrut uchun UTC 08:36:01 dan keyingi kuryer belgisi bor kuzatuvlar olindi.

| Band | Holat | Dalil va cheklov |
|---|---|---|
| Katalog → savat → yetkazish, +/−, qidiruv, tasdiq | PASS | `resume.log`, `manager3.log`. Dastlab qidiruvdagi joy nomini yaqin uy almashtirgan. Tuzatishdan keyin nom va koordinata Owner va Manager’da mos. |
| Tayinlash va ilova ochiqligida xabar | PASS | Manager HTTP 200, B’da yangi topshiriq xabari. `finals2.log`, `alertB3.png`. Bu ilova ichidagi xabar. |
| Tayinlash → qabul → olish → yo‘lga chiqish | PASS | `finals2.log`, `finals2go.log`, `tls-resume.log` — 4/4 route-sync HTTP 200. Oldin qayta ochishda 409, endi serverdagi versiyadan davom etadi. Qayta ishga tushirish ham PASS (`bcold.log`, `restart2.log`). |
| A’da xarita va ETA | PASS | Ilk nuqta marshrutdan oldin kelganda kuryer ekrandan tashqarida qolgan. Birinchi yo‘l ham sig‘dirilgach 69/69 kuzatuvda belgi xarita ichida. 2,2 km, 4–8 daqiqadan qayta ulangach 680 m, 1–3 daqiqaga. `final-a-foreground.png`, `final-a-reconnected.png`. Olishdan oldin do‘kon ETA’si yashirildi (`api07.log`). |
| B fonda va ekran o‘chiq | PASS | Dastlab HTTP QA muhitida Android xizmatni ishga tushirishda qulagan (`android-crash-before.txt`). Oldindan ruxsat va HTTPS tekshiruvidan keyin HTTP’da xizmat ishga tushmadi, ilova qoldi (`bafter.log`). Lokal TLS’da Home va Dozing holatlarida live-fix 200 (`ride3.log`, `tls-resume.log`). |
| Aloqa uzilishi va qaytishi | PASS | B ilovasining lokal TLS ulanishi 81 soniyaga uzildi. A’da «Signal vaqtincha yoʻq», «ETA yangilanmayapti», keyin WebSocket 101 va yangi nuqta. `final-a-outage.png`. Qurilmaning butun radiosi o‘chirilmadi. |
| Topshirish va tasdiq | PASS | `finalend2.log` — handed_over, xizmat o‘chiq. `final-a-handover.png` — kuryer va ETA yo‘q. `resume.log` — A tasdiqladi. `check3.log` — Manager delivered, xizmat o‘chiq. |
| Himoyalangan ekran qulfi, haqiqiy fon GPS | NOT TESTED | Ekranni o‘chirish Dozing holatini berdi. PIN/biometriya bilan qulflangan ikkita haqiqiy telefonda takrorlash kerak. |
| Fon bildirishnomasi | NOT TESTED | GPS xizmati ilova xabari o‘rnini bosmaydi. Ruxsatli push bilan qurilmada tekshirish kerak. |
| Ilova yopiq paytda bildirishnoma | NOT TESTED | FCM, Web Push qurilmaga kelishi va xabardan to‘g‘ri buyurtma ochilishi tekshirilishi kerak. |

Mahalliy push taqlidi PASS. `node scripts/v1/webpush-verify.mjs` 22/22. `node scripts/v1/customer-web-push-verify.mjs` avval 23 PASS, 1 FAIL — brauzer va Android bir sessiyaga ulangan, logout ikkalasini ham uzgan. Bitta hisobning ikki mustaqil sessiyasi bilan 25/25 PASS (`customer-web-push-recheck.log`). `node scripts/v1/customer-push-session-verify.mjs` 11/11 — chiqilgan sessiya xabar olmadi, boshqa faol sessiya oldi. Serverning logout qoidasi o‘zgarmadi.

### Qabul mezonlari

`node scripts/ui-qa/<nom>.mjs` nomlari va dalillar quyida. 08/09/10/14 uchun eski umumiy profil va savat kalitlari o‘rniga hisobga tegishli yozuvlar va tasdiqlangan manzil ishlatildi. 08’da Chrome 768 px kontekstini ochishda boshqaruv sessiyasini yo‘qotdi. Puppeteer pipe rejimida barcha o‘lchamlar o‘tdi. `pipe08.log` sinov nusxasi `phase08-ui.mjs` bilan baytma-bayt solishtirildi.

| Band | Holat | Muhit, dalil, qolgan ish |
|---|---|---|
| A1 Telefon va kod | BLOCKED | API 13 mock SMS PASS. Haqiqiy Eskiz shartnomasi, kalit va ruxsatli SMS qabul sinovi kerak. |
| A2 GPS yoki xarita | PASS | Chrome 1A 14/14, Safari Simulator qidiruvdan aniq nuqta. Haqiqiy GPS va brauzer ruxsatlari dala sinovida qoladi. |
| A3 Kuryerga telefon | PASS | B’da avval faqat qo‘ng‘iroq tugmasi edi. Raqam faol topshiriqda ko‘rinadi (`bassign.log`, `bafter.log`, 1B). |
| A4 Olib ketish, naqd, o‘tkazma, kuryer | PASS | `pickup-ui` 4/4, API 15 naqd, `storefront.log` o‘tkazma rekvizitlari va qayta bildirish nazorati, ikki profilli kuryer. Haqiqiy pul ishlatilmadi. |
| A5 Alohida yetkazish haqi | PASS | `phase10-ui-after.log` — 100 000 − 20 000 − 10 000 + 15 000 = 85 000. Olib ketishda haq yo‘q. |
| A6 Onlayn to‘lov | BLOCKED | API 13, 15 Payme va Click mock. Haqiqiy shartnoma, fiskal talablar va provayder tasdig‘i kerak. |
| A7 Admin va narx formati | PASS | Chrome, `v1-storefront-ui.log`. «1 000 000» kiritildi va 1000000 bo‘lib saqlandi, 390 px sozlamalar oynasida gorizontal toshish yo‘q. Qulaylikni mijoz qabul qilishi qoladi. |
| A8 Rang va xususiyat | PASS | API 85/85, `real-device-fixes-ui.log` Chrome. Rang va xotira tanlanganda narx, surat, qoldiq yangilandi. Variant va jami buyurtmaga yozildi. |
| A9 Aksiya | PASS | API 08 va `phase08-ui` 48/48, faqat lokal. Tashqi yoqish va qoidalar bo‘yicha qaror alohida. |
| A10 Manzil, banner, brend | PASS | Chrome `phase05-ui-1c.log`, `v1-storefront-ui.log`, lokal R2. Admin sozlamalari, manzil, bannerlar va yuklangan belgi xaridorda ko‘rindi. Tashqi xarita xizmati sinalmagan. |
| A11 Bitta xodim hisobi | NOT TESTED | Bir Manager bilan macOS Chrome va Android PASS (`manager3.log`, `manager-android.log`). Windows va macOS uchun o‘rnatiladigan ilovalar qolgan. |
| A12 Android yangilanishi | NOT TESTED | `qa-install.log` — ikki debug imzo tekshirildi, 17→17 qayta o‘rnatish PASS. META-INF haqida apksigner ogohlantirishlari bor. Avvalgi release ustidan versiya ortishi va ma’lumotlar saqlanishi sinalmagan. |
| A13 iPhone PWA | NOT TESTED | Safari Simulator xaridor oqimi PASS. Haqiqiy iPhone’da ikkala PWA’ni bosh ekranga qo‘shish, ochish va yangilash qolgan. |
| B1 Aksiya, promo, ball | PASS | API 08, 15, Chrome 08. Tarif, chegirma va ball qoidalarini tasdiqlash kerak. |
| B2 CRM, rozilik | PASS | API 09 va `phase09-ui-after.log` 54/54. Ruxsat va matnlarni kelishish kerak. |
| B3 Ombor | PASS | API 10 oxirgi dona uchun 10 raund, har safar bitta g‘olib. `phase10-ui-after.log` 51/51 — parallel ikki xaridor, qayta bekor qilish va ball qaytishi. Sanoq va rezerv muddatini tasdiqlash kerak. |
| B4 Savdo va tushum | PASS | API 11. Filtrlar, eksport qatorlari, jami va rollar tekshirildi. Kimga ko‘rsatishni kelishish kerak. |
| B5 Qidiruv, xabarlar, murojaatlar | PASS | API 12, Chrome `customer-v2-ui` 39/39. Mas’ul va maxfiylik matni kerak. |
| B6 Ikki bosqichli kirish | PASS | API 13 va tiklash kodlari. `staff-reset` 5, `staff-isolation` 3 sinov PASS. Yoqishdan oldin admin ilovalarining kod ekranini tekshirish kerak. |
| B7 SMS, Payme, Click | BLOCKED | Mock PASS, haqiqiy provayder uchun A1/A6 ochiq. |
| B8 Navigatsiya va kuzatuv | PASS | Faqat yuqoridagi ikkita virtual profil va Worker. Haqiqiy ikki telefon, 20–30 yo‘nalish, fon GPS roziligi va huquqiy tekshiruv qolgan. |

### C. Reliz to‘siqlari

| Band | Holat | Dalil va qolgan ish |
|---|---|---|
| Buyurtma yo‘qolishi yoki ikkilanishi | PASS | Chrome 1A, `customer-v2-ui`, `phase14-ui-final.log` 29/29. Oflayn, ikki bosish, yo‘qolgan javob va vaqtincha rad etgan sintetik D1 tekshirildi. |
| Summa, qoldiq va ball | PASS | API 08, 10, 11, 15. Takroriy to‘lov taqlidi, rezerv, qaytarish va yakuniy hisoblar mos. |
| Begona mijoz ma’lumoti | PASS | Lokal API 07, 09, 15, `staff-isolation`. Boshqa buyurtma, bir xil ism, qayta tayinlash va umumiy ekranda sessiya almashishi sinovlari. |
| Android imzo, ID, versionCode | NOT TESTED | Faqat `uz.fayzmarket.customer.qa` va `uz.fayzmarket.admin.qa` 1.2.4 / 17. Reliz imzosi va oldingi tarqatilgan paketlar bilan moslikni alohida tekshirish kerak. |
| OPS-003 | NOT TESTED | [Qabul ro‘yxati](v2/ACCEPTANCE.md)dagi 18/18 avvalgi dalil. Bu ishda deploy buyruqlarini sinaydigan gate-check qayta bajarilmadi. Himoya o‘zgartirilmadi. |
| Jonli migratsiyalar | BLOCKED | Haqiqiy joriy ro‘yxat tekshirilmadi. 0019 triggeridagi `DELETE FROM` oldingi predeploy tekshiruvini to‘xtatgan. SQL, himoya va migratsiya tarixi o‘zgartirilmadi. |
| Samsung A17 | NOT TESTED | Eski sinov shu build uchun dalil emas. Alohida ruxsatli telefonda takrorlash kerak. |
| iPhone, Windows, push, GPS, ikki telefon | NOT TESTED | Virtual A+B oqimi yuqorida. Haqiqiy qurilmalar va xizmatlar bo‘yicha dalil kerak. |
| A1 va A6 | BLOCKED | SMS va to‘lov shartnomalari, fiskal talablar, haqiqiy sinov yoki mijoz bilan yozma doira qarori kerak. Kechiktirish tasdiqlanmagan. |

**Reliz bajarilmadi.** Avval ochiq talablar va egasi bilan doirani tasdiqlash kerak. Alohida ruxsatdan so‘ng [ishlab chiqarish qoidalari](PRODUCTION_RULES.md), [baza siyosati](DATABASE_POLICY.md) va [deploy tartibi](DEPLOYMENT.md) bo‘yicha jonli SHA, D1 bog‘lanishi va kutilayotgan migratsiyalarni qayta tekshirish kerak. 0019 kutilayotgan bo‘lsa, aynan shu SQL uchun rozilik, Time Travel nuqtasi, tekshirilgan zaxira va oldingi nazorat sonlari talab etiladi. Faqat tasdiqlangan migratsiyalardan so‘ng sonlar, sxema va health tekshiriladi. Farq, xato yoki noma’lum holatda reliz to‘xtaydi. Keyin alohida ruxsat bilan himoyalangan deploy va tekshiruv. Zarur bo‘lsa mos avvalgi Worker’ga qaytish, bazani tiklash uchun yangi eksport va alohida rozilik olish kerak.

## 2026-12-20 — 1B courier navigation (local cceb12a + edits)

- `courier-navigation.mjs` reproduced the assigned external handoff, then a 409 on reopening. After both fixes, all four route stages passed with unchanged order and delivery status, explicit external links, written address and navigation disabled. PWA build, focused typecheck and 23 navigation tests passed.
- Separate local Chrome checks covered GPS denial, customer markers and ETA, and tracking removal at handover. Simulated GPS, isolated D1/R2. Physical phones, lock screen, real external apps and production untested.

## 2026-12-20 — 1A address picker (local cceb12a + edits)

- Chrome 158, isolated HTTPS Worker and synthetic data. `checkout-location.mjs` failed after zoom-in selected the default centre. After the fix 13/13 passed, plus 4/4 camera tests and a map-only typecheck.
- Separate local checks passed for arrow pan, wheel zoom, cancelling a changed pin and synthetic POI selection. Google Maps used a test double. No physical device, live provider or deployment checks.

## 2026-12-18 — Staff recovery (local only)

Local 9c6d6b4 + edits. Typecheck, 314 unit checks, staff recovery race, APK signature/update and isolated biometric component checks passed. Expansion 129/130 (phone normalization). Admin upload signing and Play verification blocked. See artifacts/reports/owner-9c6d6b4/HISOBOT.md.

## 2026-12-18 — Web checkout location (local 7203e71 + edits)

- Typecheck, PWA, 314 unit, 12 HTTPS location, 109 UI, 39 Customer v2, 11 PWA and 13 account checks passed.
- Android 14 emulator Chrome showed the site prompt on tap and reused the grant. Synthetic positions only.
- Mac Safari localhost and iOS simulator Safari HTTPS used mock permissions and GPS. Windows, physical phones,
  production and live map tiles unverified. See local `artifacts/reports/web-geo-vYORpw/HISOBOT.md`.

## 2026-12-18 — Pre-handoff repairs, local only (c540a3e plus preserved edits)

- QA-01 account switch, delayed reply, cache isolation, staff and courier sessions PASS on local Chrome and D1.
- Typecheck, 314 unit tests, 39 JVM checks, 413 API checks and 2 APK builds PASS. External map render failed offline.
- Release blocked on Customer Firebase configuration, cancellation policy and Developer ID / notarization.
  See local `artifacts/reports/qa-repair-20261218-L9A4eO/HISOBOT.md`. No live or physical device tests.

## 2026-12-17 — Android foreground location consent (isolated c540a3e snapshot; uncommitted)

- Scope: shared native `MainActivity` + `LocationConsent`, both Android dependencies, JVM regression only.
  No web/push/backend, manifest/permissions, version/signing, release or acceptance-marker changes.
- PASS: `JAVA_HOME=<installed JDK> bash scripts/codex-audit/location-consent-test.sh` — 30/30 coordinator
  regressions with fake Android boundaries + 9/9 existing origin checks. Covers enabled/off/permission denied,
  accept/decline, coarse permission, fallback, canceled/stale/overlapping requests and background/lifecycle cleanup.
- PASS (source inspection only): home «Aniqlash» → `AddressSheet` / checkout GPS → `currentPosition()` →
  `navigator.geolocation.getCurrentPosition()` → shared WebChromeClient; Admin store-location uses the same helper.
  Both Gradle modules include `../shared/java` and pin `play-services-location:21.3.0` from Google Maven.
- PASS: `./gradlew --offline --no-daemon :customer:assembleDebug :admin:assembleDebug -PfayzApiUrl=http://127.0.0.1:8791`
  in an isolated checkout after the final code change. These are debug builds, not distribution installers.
- NOT TESTED: actual «Aniqlash»/checkout UI → native Play consent → returned position,
  emulator/system fallback UI, physical devices, production. No device installation or deploy.
- Next: test the GPS action with location off + accept (one tap), decline, app permission denial, and fallback,
  manual pin, repeated request after toggling location off again, navigation/destruction while waiting.

## 2026-12-17 — Final packages `v2-rc3` (local `fd63733`; not pushed)

| Check | Result | How |
|---|---|---|
| Sign-in without a network: old / rc2 / new | 9 FAIL / 2 FAIL / 23 of 23 | scripts/ui-qa/phase15-session.mjs |
| Web regression, 22 suites | 883/883 | clean clone |
| API · integration · unit · gate | 1240 · 38 · 309 · 18 | clean clone |
| The release APKs on the EMULATOR · same commit as a dmg on this Mac | 30/30 · 10/10 | phase15-emulator.mjs, phase15-desktop.mjs |
| REAL Samsung A17, offline sign-in | 19/19, 2 fingerprint steps NOT TESTED | phase15-a17.mjs `--offline` |

## 2026-12-17 — Samsung A17 and push preparation, candidate `v2-rc2` (local `1a382bf`; not pushed)

| Check | Result | How |
|---|---|---|
| REAL Samsung A17: update 12 → 16/15, offline, code + points, accept, cancel | 41/41 | scripts/android-qa/phase15-a17.mjs |
| REAL Samsung A17: installed version 12 on the new server | 9/9 | the same with `--installed-version` |
| Sign-in kept without a network | 7/7 (old code 5 FAIL) | scripts/ui-qa/phase15-session.mjs |
| Live code after each of 0012–0017 | 8/8 | scripts/v1/phase15-steps.mjs |
| Unit · gate · connected order · restore · rollback 38e61ce | 309 · 18 · 31 · 10 · 13 | — |
| NOT repeated on this commit | — | the 22 browser suites (last on `20c4832`) |

## 2026-12-17 — V2.0 Phase 15 release candidate `v2-rc1` (local `20c4832`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit · gate | PASS · 307/307 · 18/18 | vitest, scripts/deploy/gate-check.mjs |
| One connected order, refunds, last piece, flags off | 31/31 ×3 | scripts/v1/phase15-verify.mjs |
| Backup → restore; 0012–0017 on the private snapshot | 10/10 | scripts/v1/phase15-restore.mjs |
| New apps on the old server and the other way round | 12/12 | scripts/ui-qa/phase15-compat.mjs |
| Android 16 EMULATOR · macOS package | 30/30 + 42/42 · 10/10 | scripts/android-qa/phase15-emulator.mjs, phase08-emulator.mjs, scripts/ui-qa/phase15-desktop.mjs |
| Phases 02–14: API · integration · UI | 1240/1240 · 38/38 · 883/883 | clean clone outside iCloud |
| NOT verified | — | real phones, Windows, push, locked-screen GPS, field routes, staging, real SMS and payments |

## 2026-12-17 — V2.0 Phase 14 Cloudflare resources, speed, cost (local `ead0528`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 302/302 | vitest |
| Row limits, caches, private answers, signals, used-up D1 | 39/39 ×3 | scripts/v1/phase14-verify.mjs |
| Old and new code give the same answers | 13/13 | scripts/ops/measure/compare.mjs |
| One delivery, 29 real minutes | 14/14 | scripts/v1/phase14-delivery.mjs |
| Migration 0017, back and forward, without its indexes | 13/13 ×2 | scripts/v1/phase14-rollback.mjs |
| Customer, dashboard, courier screens | 29/29 ×3 | scripts/ui-qa/phase14-ui.mjs |
| Other API + integration · other UI | 1175/1175 + 38/38 · 854/854 | scripts/v1/*, scripts/ui-qa/* |
| NOT verified | — | billed D1 rows, Worker CPU, DO duration, staging, phones |

## 2026-12-17 — V2.0 Phase 13 sign-in codes, staff security, Payme, Click (local `83d05bc`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 286/286 | vitest |
| Codes, 2FA, sessions, provider callbacks, races, sandbox money, log without secrets | 75/75 ×3 (local mock) | scripts/v1/phase13-verify.mjs |
| Migration 0016 and the previous Worker on it | 15/15 · 14/14 | scripts/v1/phase13-rollback.mjs |
| Owner and customer screens, QR read back | 42/42 ×3 | scripts/ui-qa/phase13-ui.mjs |
| Other API + integration · other UI | 1071/1071 + 38/38 · 812/812 | scripts/v1/*, scripts/ui-qa/* |
| NOT verified | — | real SMS, provider sandbox, real payment, staging, phones, CPU |

## 2026-12-16 — V2.0 Phase 12 search, messages, notices (local; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 281/281 | vitest |
| Spelling, typos, hidden goods, rights, repeats, read state, consent, 08–12 chain | 63/63 ×3; fails when a rule is broken | scripts/v1/phase12-verify.mjs |
| Migration 0015 and the previous Worker on it | 11/11 · 10/10 | scripts/v1/phase12-rollback.mjs |
| Customer, operator, courier screens | 47/47 ×15 | scripts/ui-qa/phase12-ui.mjs |
| Other API + integration · other UI | 987/987 + 38/38 · 765/765 | scripts/v1/*, scripts/ui-qa/* |
| NOT verified | — | staging, phones, real push, D1 rows read |

## 2026-12-16 — V2.0 Phase 11 money report (local `e5bc1e9`; not pushed)

| Check | Result | How |
|---|---|---|
| Phase 10 last unit, two real requests | 51/51, six full runs | scripts/ui-qa/phase10-ui.mjs |
| Typecheck · unit | PASS · 274/274 | vitest |
| Money events, days, refunds, rights, export, 08–11 chain | 44/44 ×3; fails when a rule is broken | scripts/v1/phase11-verify.mjs |
| Other API suites + integration | 943/943 + 38/38 | scripts/v1/*, integration.mjs |
| `phase11-ui` + 18 earlier UI suites | 29/29 + 736/736 (one after an app fix) | visible Chrome, temporary profiles |
| NOT verified | — | staging, phones, native downloads, Electron, Excel, Click |

## 2026-12-16 — V2.0 Phase 10 inventory (local `df77af1`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 269/269 | vitest |
| TEST A–H, receipts, counts, rights, flag off/on | 75/75 ×3; fails when a protection is removed | scripts/v1/phase10-verify.mjs |
| Migration of a working shop and rollback: `93d145e`, live `38e61ce` | 12/12 each | scripts/v1/phase10-rollback.mjs |
| Other API suites + integration | 856/856 + 38/38 | scripts/v1/*, integration.mjs |
| `phase10-ui` + 17 earlier UI suites | 50/50 (after a test fix) + 684/684 | visible Chrome, temporary profiles |
| NOT verified | — | staging, Android, phones, scanners, Excel, Electron |

## 2026-12-16 — V2.0 Phase 09 CRM (local `eb7c91e`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 256/256 | vitest |
| TEST A–F, segments, promo order, cancel/refund, deletion, flag off/on | 93/93 (one of 14 runs stopped by a dropped connection, QA-002) | scripts/v1/phase09-verify.mjs |
| Rollback: `99c6961` and live `38e61ce` on schema 0013 | 11/11 each | scripts/v1/phase09-rollback.mjs |
| Other API suites + integration | 752/752 + 38/38 | scripts/v1/*, integration.mjs |
| `phase09-ui` + 16 earlier UI suites | 53/53 + 631/631 (three repeated, see TEST_BASELINE) | visible Chrome, temporary profiles |
| NOT verified | — | staging, Android, phones, real FCM/SMS |

## 2026-12-16 — V2.0 Phase 08 Commerce Engine (local `33aa276`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 245/245 | vitest |
| TEST A–G, limits, races, returns, flags off/on | 92/92 ×3 fresh Workers | scripts/v1/phase08-verify.mjs |
| Rollback: previous Worker on schema 0012 | 10/10 | scripts/v1/phase08-rollback.mjs |
| Other API suites (12) + integration | 650/650 + 38/38 | scripts/v1/*, integration.mjs |
| `phase08-ui` + 15 earlier UI suites | 48/48 + 583/583 (four repeated, see TEST_BASELINE) | visible Chrome, temporary profiles |
| Isolated staging `1e8e806`, real D1 | 33/33; `phase07-staging` 23/23 | scripts/v1/phase08-staging.mjs |
| Customer + Admin APK on the Android 16 EMULATOR, local Worker, `14f4600` | 42/42 (first run 40/42: MOB-001, not Phase 08) | scripts/android-qa/phase08-emulator.mjs, docs/v2/PHASE_08_PUSH_PLAN.md |
| NOT verified | — | phones, interface and Payme/Click on staging |

## 2026-12-15 — V2.0 Phase 07 acceptance (local `50ab3d6` + staging `d7be954a`; not pushed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 222/222 | vitest |
| `phase07-verify` ×3 on fresh isolated Workers | 71/71 ×3 | scripts/v1/phase07-verify.mjs |
| Other API suites (11) + integration | 579/579 + 38/38 | scripts/v1/*, integration.mjs |
| Isolated staging, module checks | 23/23 (entrance intelligence not covered) | scripts/v1/phase07-staging.mjs |
| Tracking map on the final commit | PASS by hand (simulated courier) | desktop browser pane, 375 px |
| All 15 UI suites on `97c1af2` (2026-12-16) | 583/583 (two suites repeated after a set-up error) | visible Chrome windows, temporary profiles, simulated GPS |
| NOT verified | — | phones, real GPS, background location on a device, FCM receipt, field ETA, battery |

## 2026-12-14 (night) — V2.0 Phase 06 Fayz Navigation Engine V1 (flags off in production)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 198/198 | vitest (navigation 56) |
| API suites (11) + integration | 579/579 + 38/38 | scripts/v1/* (phase06 62), integration.mjs |
| Regional routes on the Khorezm graph | 113/116 ROUTE_READY (3 expected statuses), 0 legality violations, p50 2.4 ms / p95 22.9 ms | `scripts/maps/validate-routes.mjs` |
| Independent reference (GraphHopper 11.1, localhost) | 83/86 within ±25 %, differences explained | `--gh` |
| Navigation UI (courier nav, offline route, deviation, reports, customer ETA, admin panel, flags off, own origin only) | PASS 31/31 (EMULATION) | `scripts/ui-qa/phase06-ui.mjs` |
| All other UI suites | all PASS | ui-qa suites |
| Workers Builds preview check | cause found (Previews Base `npx wrangler preview`, needs `previews` block); dashboard not changed | dashboard read-only, build 318b2302 log |
| NOT verified | — | real devices/GPS/field routes, Android APK (SDK), device voices, battery |

## 2026-12-14 (evening) — V2.0 Phase 05 Fayz Map Engine V1 (flags off in production)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 141/141 | vitest (+ PMTiles reader 7) |
| API suites (10) + integration | 517/517 + 38/38 | scripts/v1/* (phase05 41), integration.mjs |
| Phase 05 map UI (own tiles, search, GPS, area, offline download/cut/resume/offline render/corruption, courier, tracking, admin, 320–1280, uz/ru, light/dark, network = own origin only) | PASS 42/42 | `scripts/ui-qa/phase05-ui.mjs` |
| All other UI suites + audit (176 screens) | all PASS; audit unchanged | ui-qa suites |
| Staging (real R2) | manifest, tile 200/204, Range 206/416, traversal 404, sha256; PWA map 1.6 s, 0 external requests | curl + puppeteer through a local proxy |
| NOT verified | — | real Android/iPhone, real GPS, Android APK with the new bundle (SDK missing), Electron offline |

## 2026-12-14 (later) — V2.0 Phase 04.1 admin completion (live: `fb707c2`, deployment b12f40c5, verify 16/16, CI success)

| Check | Result | How |
|---|---|---|
| Typecheck · unit | PASS · 134/134 | npm run typecheck, vitest (csv tests added) |
| API suites (9) + integration | 476/476 + 38/38 | scripts/v1/*-verify.mjs (phase041 42), integration.mjs |
| Phase 04.1 admin tools UI | PASS 78/78 | `scripts/ui-qa/phase041-ui.mjs` |
| All other UI suites | all PASS (real-device-fixes 100/100, v1-storefront 78/78, phase04 51/51) | ui-qa suites |
| CI on `cae2ec8` | FAIL — Maven Central 429 during Gradle resolution (external) | GitHub job log; `cache: gradle` added |
| NOT verified | — | native builds (no JDK/SDK on this Mac), real devices, desktop CSV save dialog |

## 2026-12-14 — V2.0 Phase 04 UI (local only, not committed, not deployed)

| Check | Result | How |
|---|---|---|
| Typecheck · unit · builds | PASS · 129/129 · PASS | npm run typecheck, vitest, build-pwa |
| Phase 04 UI (admin roles, hints, courier 02–06, tracking live/stale/waiting, customer uz/ru light/dark 360/390) | PASS 51/51 | `scripts/ui-qa/phase04-ui.mjs` |
| Other UI suites | 340/344 — 4 FAIL pre-existing (same as Phase 03) | customer-v2, customer-pwa, admin-pwa, pickup, analytics, v124, about, regress, expansion 54/54, real-device-fixes, v1-storefront |
| Admin full-audit before → after | text < 11 px 48 → 0, cut right 40 → 18, tap < 40 px 9 → 6 | `full-audit.mjs` on `b9bec0e` vs working tree |
| NOT run | — | API suites/integration (API unchanged), android-qa (emulator; label-only change) |
| NOT verified | — | Android notifications open/background/closed, iPhone PWA push, real GPS, real devices |

## 2026-12-13 (evening) — V2.0 Phase 03 Customer Experience 2.0

| Check | Result | How |
|---|---|---|
| Unit + API + integration | PASS 128 + 434 + 38 | vitest, scripts/v1/*, integration.mjs |
| Customer v2 UI (152 screens, uz/ru, light/dark, 320–820 px) | PASS 39/39 | `scripts/ui-qa/customer-v2-ui.mjs` |
| Other UI suites | 332/336 — 4 FAIL pre-existing (same on 7365eac) | ui-qa suites |
| Customer APK 14 → 15 update, release check | PASS 8/8, 11/11 EMULATOR | upgrade15-check, release-apk-check |
| Production | PASS 16/16, CI success | `8712894`, deployment 4f0cc114 |
| NOT verified | — | real Samsung/iPhone, Play internal test, FCM on device |

## 2026-12-13 (later) — V2.0 Phase 02 core architecture

| Check | Result | How |
|---|---|---|
| Unit | PASS 118/118 | `npx vitest run` (abuse, features, totp, staging isolation added) |
| API suites after the `index.ts` split | PASS 400/400 | v124, storefront, real-device-fixes, about, analytics, webpush |
| Order abuse (production rules) | PASS 15/15 | `scripts/v1/order-abuse-verify.mjs` |
| Feature flags / search / contracts | PASS 19/19 | `scripts/v1/phase02-verify.mjs` |
| Integration | PASS 38/38 | `scripts/integration.mjs` |
| Route order (136 routes) | PASS | temporary vitest comparison old vs new index.ts |
| Production gate dry-run | PASS | `wrangler deploy --dry-run` (no upload) |
| Staging deploy + smoke | PASS 5/5 | `scripts/deploy/staging.mjs` |
| Worker CPU (staging) | MEASURED | login 23–38 ms, catalogue 1–12 ms (`scripts/ops/cpu-probe.mjs`) |
| Backup routine | PASS | `scripts/ops/backup.sh`: checksums + rehearsal 6/6 |
| NOT verified | — | UI suites (no UI change), emulator, real devices, load test, Workers rate-limit binding behaviour under real abuse |

## 2026-12-13 — V2.0 Phase 01 audit (no code change, no deploy)

| Check | Result | How |
|---|---|---|
| Typecheck + unit | PASS 101/101 | `npm run typecheck`, `npx vitest run` |
| API suites (isolated local Workers) | PASS 400/400 | v124 31, storefront 154, real-device-fixes 85, about 26, analytics 82, webpush 22 |
| Integration | PASS 38/38 | `scripts/integration.mjs` on local `wrangler dev` |
| Production read-only | PASS 16/16 | `verify-production.mjs` (owner-login group skipped) |
| D1 backup + restore rehearsal | PASS 6/6 | `export-source.sh` → `~/FayzMarket-Private/migration/20261213-090824`, `rehearse-import.mjs` |
| NOT verified | — | UI/emulator suites (UI unchanged), real devices, load test, Payme/SMS — docs/v2/TEST_BASELINE.md |

## 2026-12-10 (later) — versionCode 14 release

| Check | Result | How |
|---|---|---|
| APKs | PASS | code 14, versionName 1.2.4, customer targetSdk 36, same certificate 93f0f845… |
| Play AAB | PASS | re-signed with the existing upload key (77:E9:B4:7C…), jarsigner verified, versionCode 14 |
| Update 13 → 14 (both apps) | PASS 10/10 EMULATOR (debug twins) | `upgrade14-check.mjs`: in place, first install time kept; customer token, cart, orders, profile, theme kept; admin server session valid |
| Pickup in checkout | PASS 4/4 | `pickup-ui.mjs`: shown when on, order created as pickup without courier fee; production `/storefront` offers pickup |
| Admin APK download + notice | PASS | `publish-apk.sh admin`: downloaded SHA-256 = header = 571e4910…e923; notice row code 14 (bookmark 000000fb…ee2c3) |

## 2026-12-10 — upload key, idempotency, UI audit, updates, legal

| Check | Result | How |
|---|---|---|
| Signed Play AAB | PASS | `build-play-aab.sh`: jarsigner verified, cert = upload key, no debug cert |
| Idempotent checkout | PASS | local: same token ×6 parallel → 1 order, stock −1; staging `stock-race.mjs` 150 / 400 vs stock 100 → 100 accepted, 0 errors, 0 duplicates |
| API extension suite | PASS 82/82 | `scripts/v1/analytics-verify.mjs` (+ idempotency, metrics, download route) |
| UI/UX audit | PASS after fixes | 176 screens × (360/390/430/820 customer; 1280/1024/390/360 admin; light+dark): 0 horizontal scroll; screenshots `docs/v1/evidence/v1.2.4/ui-audit/` |
| Regression | PASS | unit 101; API 31 + 154 + 85 + 26 + 22; UI 11 + 15 + 14 + 13 + 22 |
| Android API 36 (final APK) | PASS 12/12 EMULATOR | `target36-check.mjs`, no crash in logcat |
| Production deploy | PASS | `675cb47` → `27e7ae25`, smoke 16/16 |
| Admin APK download | PASS | `publish-apk.sh admin`: downloaded file and `X-Content-SHA256` = b9dc1045…7275; unknown names → 404 |

NOT TESTED: overload retry end-to-end (overload not reproducible on demand), Play In-App Updates (needs Play install),
real iPhone Safari/PWA, Windows runtime, physical phones.

## 2026-12-09 (night) — performance, Android API 36, updates, migration rehearsal

| Check | Result | How |
|---|---|---|
| Load test (staging, 3–7 s think time) | PASS up to 1 000 VUs after fix | `scripts/load/loadtest.mjs`: 50/100/250/500 p95 ≤ 295 ms 0 %; 1 000: 29 % D1 overload → micro cache → p95 167 ms 0 %; 2 500+ NOT TESTED (quota) |
| Stock consistency under concurrency | PASS (every run) | 150 parallel orders vs stock 100 → 100 accepted, stock 0, never negative |
| Android customer API 36 | PASS 12/12 EMULATOR (Android 16) | `scripts/android-qa/target36-check.mjs`: edge-to-edge, IME, Back, notification permission once, analytics platform android |
| API (analytics + deletion + legal + cache + release + maintenance) | PASS 70/70 | `scripts/v1/analytics-verify.mjs` |
| Regression | PASS | unit 100; API 31 + 154 + 85 + 26 + 22; UI 11 + 15 + 14 + 13 + 22 |
| Restore rehearsal from a production snapshot | PASS 6/6 | `export-source.sh` (read-only) + `rehearse-import.mjs`: 37 tables same counts, integrity, FK, hashes |
| APK signing | PASS | code 13, cert SHA-256 93f0f845… = 1.2.3/12 |

NOT TESTED: real phones, signed AAB, Windows runtime, desktop auto-update (blocked by signing).

## 2026-12-09 (evening) — Business Analytics, account deletion, legal pages

| Check | Result | How |
|---|---|---|
| Unit | PASS 100/100 | incl. 7 analytics (privacy filters, whitelist, Tashkent days) |
| Analytics + deletion + legal API (local Worker) | PASS 54/54 | `scripts/v1/analytics-verify.mjs`: access by role, server-only events rejected, retry dedupe, funnel, revenue = received only, sources/UTM, no PII in response, kill switch, order never blocked, account deletion keeps orders |
| Analytics UI (Chrome, local) | PASS 12/12 | `scripts/ui-qa/analytics-ui.mjs`: real customer PWA events (campaign, product, cart, search, end beacon), opt-out stops sending, admin page desktop/phone light/dark, no overflow |
| Regression | PASS | API 31 + 154 + 85 + 26 + 22; UI 11 + 15 + 13 + 22 |
| Migration 0011 production | PASS | backup + bookmark, counts before = after, health ok |

NOT TESTED: analytics from the Android APK / real iPhone (needs the next build / device).

## 2026-12-09 (later) — iPhone Customer PWA

| Check | Result | How |
|---|---|---|
| Customer PWA UI (local, Chrome 390×844) | PASS 11/11 | `scripts/ui-qa/customer-pwa-ui.mjs`: CSP/frame denial, manifest «Fayz Market» id /app/, iOS tags + icon, SW scope, catalog, Biz haqimizda, no overflow, data kept on reopen, offline shell, SW cache = interface only, 0 CSP violations |
| Regression | PASS | typecheck, unit 93, browser+Electron 22, Admin PWA 15, About UI 13 |
| Production deploy | PASS | `16d6bdb` → `28c6e342`; verify incl. `/app/` + `/admin-app/` (CSP, manifests), smoke 16/16 |
| iOS Simulator Safari (production /app/) | PASS (simulator) | real store, categories, tab bar render in WebKit (`ios-sim/customer-pwa-safari.png`); Add to Home Screen needs a real tap |

NOT TESTED: real iPhone (Add to Home Screen, ordering, push) for either PWA.

## 2026-12-09 — native iPhone apps (Customer + Admin), dist cleanup

| Check | Result | How |
|---|---|---|
| Build: simulator, device arm64 (unsigned), Release archive — both apps | PASS (build) | `scripts/build-ios.sh all …`, build 62, bundle ids `uz.fayzmarket.customer` / `uz.fayzmarket.admin`, version 1.2.4 |
| Simulator smoke (iPhone 18 Pro, iOS 27.2, DEBUG, local Worker) | PASS 4/4 SIMULATOR | `scripts/ios-qa/simulator-smoke.mjs`: Admin dashboard with real data, order opened via notification-style deep link (server marked it seen), Customer catalog |
| Code signing / provisioning / IPA | BLOCKED | no Apple account, certificate, profile or device on this Mac |
| Typecheck + unit | PASS 93/93 | after admin web changes |
| dist checksums after the move | PASS 4/4 | identical to the previous manifest |

NOT TESTED: physical iPhone (install, login, uploads, keyboard, notifications), APNs push (blocked), IPA validity.

## 2026-12-08 — iPhone Admin PWA + Web Push

| Check | Result | How |
|---|---|---|
| Typecheck + unit | PASS 93/93 | incl. RFC 8291 encryption decrypted by an independent node:crypto decoder |
| Web Push E2E (local Worker + mock push service) | PASS 22/22 | `scripts/v1/webpush-verify.mjs`: VAPID ES256 verified, payload decrypted, one push per order per device, badge per admin, courier excluded, FCM gets only Android tokens, 410 cleanup, sign-out stops pushes, self-only test push, auth guards, no-store |
| Admin PWA UI (local, Chrome 390×844) | PASS 15/15 | `scripts/ui-qa/admin-pwa-ui.mjs`: headers, manifest, iOS tags, SW scope, login, persisted session, `?order=` deep link, Biz haqimizda, no overflow, offline shell, 0 CSP violations, sign-out clears token, SW cache = interface only |
| Regression | PASS | API 31 + 154 + 85 + 26; browser+Electron 22; About UI 13 |
| Production deploy | PASS | `2dfb153` → `5ab10ebb`; verify: `/admin-app/` 200 + CSP, manifest, sw.js, web-push key 401 no-store; smoke 16/16 |
| iOS Simulator (iPhone 18 Pro, iOS 27.2) | PASS (simulator) | customer app build 61 launched: production store, categories, products via `fayzapp://` proxy, safe areas OK (`ios-sim/customer-home.png`); production Admin PWA opened in iOS Safari → login screen (`ios-sim/admin-pwa-safari.png`). Not done in the simulator: Add to Home Screen, sign-in, push (needs taps / production credentials) |
| Production PWA (read-only, Chrome 390 px) | PASS | loads, SW registered at /admin-app/, login screen, no CSP errors (only /favicon.ico 404 → icon link added) |

NOT TESTED: real iPhone (install, iOS Web Push delivery, badge, background/closed). Apple's push service was replaced by a local mock that follows the same protocol.

## 2026-12-07 (later) — About us, FCM, multiplatform builds

| Check | Result | How |
|---|---|---|
| Typecheck + unit | PASS 90/90 | incl. 7 About URL/validation tests |
| About API (isolated local Worker) | PASS 26/26 | `scripts/v1/about-verify.mjs`: add/edit/enable/disable/reorder/delete, owner-only (manager/courier 403, anonymous 401), bad URLs rejected, revision/ETag change, inactive hidden, audit |
| About UI (headless Chrome, local) | PASS 13/13 | `scripts/ui-qa/about-ui.mjs`: admin editor, clear URL error, customer page light/dark, Telegram/Instagram via openExternal, tel:, no overflow at 384 px, new link after foreground sync, offline notice with cache |
| Regression API | PASS 31 + 154 + 85 | v124, storefront/providers, real-device fixes |
| Regression browser + Electron | PASS 22/22 | `scripts/ui-qa/v124-ui.mjs` |
| Production deploy | PASS | `8a9461f` → `07339871` (Workers Builds), health/schema/ETag + smoke 16/16; About endpoints 401 without session |
| FCM credential | PASS (server) | OAuth 200 + `validate_only` send (no delivery); secret set → deploy `263e04fc`, smoke 16/16 |
| Secret scan | PASS | tracked tree + all 57 commits: no private keys, Google/GitHub/Slack/Stripe/Resend/Telegram tokens |
| Android APKs code 12 | PASS (build) | badging, same certificate as 1.2.3, not debuggable, production API, admin Firebase config without private key |
| Android upgrade 11→12 | PASS 12/12 EMULATOR | `upgrade.mjs` (debug twins): in place, data and first-install time kept |
| macOS DMG / Windows EXE | PASS (build) / NOT TESTED (Windows runtime) | arm64 1.2.4, production API and About panel inside; Gatekeeper rejects (ad-hoc) |
| iOS simulator + device + archive builds | PASS (build) | arm64 Release, bundle web app, privacy manifest; unsigned |
| iOS Simulator smoke | BLOCKED | simulator runtime download not finished |

NOT verified: physical iPhone, Samsung phone with the new APKs, FCM delivery to a real device, Windows runtime,
App Store/TestFlight, AAB (no Google Play upload key — only the debug certificate exists).

## 2026-12-07 — production recovery (commit `aa33858`)

| Check | Result | How |
|---|---|---|
| Root cause | FOUND | prod Worker `4f030d8e` (1.2.4) vs D1 without 0010 (`wrangler d1 migrations list --remote`) |
| Backup before migration | PASS | `~/FayzMarket-Private/backups/fayz-market-before-0010-20261207-114435.sql` (50 KB, sha256 09e4c950…e2be63) + Time Travel bookmark `00000098-00000000-0000513a-5e4a79751d7f0e34d012f3c3debf0fee` |
| Migration 0010 on production | PASS | applied 11:45Z; counts before = after (admins 3, products 3, categories 4, orders 6, order_items 9, notifications 9, sessions 6, settings 29, stock 22) |
| Failing admin queries now run | PASS | sync counters, order list with `seen`, live push join executed read-only on prod D1 |
| Admin accounts | PRESERVED | 3 rows, hashes untouched, nothing reset |
| Typecheck + unit tests | PASS 83/83 | `npm run typecheck`, `npx vitest run` |
| API 1.2.4 suite (local isolated Worker) | PASS 31/31 | `scripts/v1/v124-verify.mjs` |
| Storefront/provider suite (local) | PASS 154/154 | `scripts/v1/storefront-verify.mjs` |
| Deploy gate | PASS | dry-run; refused-token test fails closed; real Workers Builds run passed |
| Manual gated deploy | PASS | Worker version `f2c21419` (11:56:04Z) |
| Workers Builds auto-deploy from push | PASS | `aa33858` → version `7155697e-ebc5-48ba-909f-aa5f7d2aa83e` (11:57:30Z), `/health` commit = aa33858… |
| GitHub Actions | PASS | run 47815041668: `verify` success, `production-verify` success |
| Owner sign-in + orders on the real phone | PASS (owner-reported) | new owner session 12:13Z, first `order_views` row in production D1 |
| Production read-only verify | PASS | health/schema/status/storefront ETag 304 (5/5) + contract smoke 16/16 |

NOT verified: Android/desktop UI and emulator suites (no native change in this task; last runs 2026-11-30 / 2026-12-04);
production FCM (not configured); automatic rollback (needs optional GitHub secret).

## 2026-12-17 — Saved delivery pin at checkout (local)
- The checkout previously accepted the saved pin on screen but separately required a written street address. A confirmed saved pin now supplies the order's location and a readable coordinate label if no street label exists. No API change.
- Local mobile-sized Chrome + isolated Worker: 4/4 PASS (save through Profile, one address display, successful order, exact pin in the admin order). Customer and Admin web builds and working-tree Customer type-check passed. Physical APK retest and production release were not performed.
