# FAYZ MARKET V2.0 — PHASE 01 REPORT

**Faza:** 01/15 — Loyiha auditi, tiklash va uzluksiz deploy tekshiruvi · **Sana:** 2026-12-13
**Holat:** PARTIAL — barcha audit ishlari bajarildi; real qurilma, Apple imzosi va egasi qarori talab qiladigan
bandlar BLOCKED deb belgilandi.

| Band | Natija |
|---|---|
| Joriy Git branch | `main` (`origin/main` bilan bir xil) |
| Joriy Git commit | `425a1862d201c5820ade63bbd945df9f434a4169` |
| Production branch | `main` (har bir push → Cloudflare Workers Builds deploy). GitHub default branch esa `feat/v1-complete` |
| Avtomatik deploy | ISHLAYDI: `/health` commiti = `origin/main`, oxirgi 6 ta CI run muvaffaqiyatli; Phase 01 da deploy qilinmadi |
| Avtomatik yangilanish | Backend, server sozlamalari (narx, banner, matn, feature flag, maintenance) va iPhone PWA'lar (`/app/`, `/admin-app/`) Worker deploy bilan yangilanadi |
| Native yangilanish talabi | Android/iOS/desktop ilovalaridagi har qanday UI yoki native oʻzgarish yangi imzolangan build talab qiladi (APK versionCode+1; IPA BLOCKED; EXE/DMG imzosiz) |
| Customer ilova | ISHLAYDI (Android APK 14, PWA); mijoz akkauntlari PARTIAL (production'da 0 mijoz, SMS/email provayder sozlanmagan) |
| Admin ilova | ISHLAYDI (Android APK 14, PWA, desktop); FCM qurilmada sinalmagan |
| Backend | SOGʻLOM: v1.2.4, deployment `7ea30661`, schema 0011, `verify-production` 16/16 |
| D1 | 397 kB, 37 jadval, 11 migratsiya, kutilayotgan migratsiya yoʻq, yaxlitlik OK |
| R2 | `fayz-market-images` — 3 rasm, hammasi yuklab olindi va tekshirildi |
| FCM | Server tomoni PASS (oldingi validate-only); real qurilmada qabul qilish NOT TESTED |

## Funksiyalar

- **Mavjud:** katalog, variantlar, savat, idempotent checkout, yetkazish/olib ketish, toʻlov reyestri (naqd,
  terminal, bank), buyurtma hayot sikli, realtime admin panel, kuryer roli, xarita (MapLibre + OpenFreeMap), sharhlar,
  server boshqaradigan storefront, rollar, audit log, analitika, akkaunt oʻchirish, admin APK yangilanish bildirishi, PWA'lar.
- **Qisman:** mijoz akkauntlari (OTP/Telegram), Payme/Click (oʻchirilgan), marshrut (kalit yoʻq), push (qurilmada
  sinalmagan), iOS (imzosiz), desktop (avto-yangilanishsiz).
- **Yoʻq (V2.0):** rus tili, promo/loyallik, CRM, kengaytirilgan ombor, moliya hisobotlari, oʻz navigatsiya
  dvigateli, offline xarita, jonli GPS va ETA, FTS qidiruv, owner tiklash/2FA.

## Testlar

| Jami | Oʻtdi | Yiqildi | Oʻtkazib yuborildi | Ishga tushirilmadi |
|---|---|---|---|---|
| 561 | 561 | 0 | 1 guruh (owner login — QA paroli berilmagan) | UI/emulator/real qurilma/load/Payme/SMS (sabablari TEST_BASELINE.md da) |

## Zaxira va tiklash

- **Backup:** PASS — `~/FayzMarket-Private/migration/20261213-090824/` (D1 dump SHA-256 `8486cd96…6228e5`,
  Time Travel bookmark, 3 ta R2 rasm). Repozitoriyga kiritilmagan.
- **Tiklash testi:** PASS — alohida lokal SQLite'da 37 jadval soni bir xil, integrity/foreign key toza, 3 admin hash
  saqlangan.
- **Staging:** mavjud va sogʻlom (`fayz-market-api-staging`, alohida D1/R2/DO), lekin qoʻlda deploy qilinadi va
  production bilan bitta kunlik Free kvotani boʻlishadi.

## Cloudflare Free

Hozirgi foydalanish juda kichik (D1: 24 soatda 547 qator oʻqildi, 0 yozildi). Asosiy xavflar: staging/load test
production kvotasini yeydi (CF-001), kelajakdagi jonli GPS D1 yozish limitini (100 k/kun) tez tugatishi mumkin
(CF-002), D1'dagi rate-limit hujumda yozishlarni sarflaydi (CF-003), 10 ms CPU login/analitikada oʻlchanmagan
(CF-004). Cheksiz bepul masshtab yoʻq.

## Xavfsizlik (kritik zaiflik tasdiqlanmadi)

- **High (operatsion):** tarqatilgan Android APK'lar shu Mac'dagi debug sertifikat bilan imzolangan va bu kalitning
  zaxirasi topilmadi — u yoʻqolsa, oʻrnatilgan ilovalarni yangilab boʻlmaydi (SEC-001).
- **Medium:** `POST /orders` da IP limit yoʻq (SEC-002); rate-limit D1'da (SEC-003); build-tool zaifliklari, runtime
  esa 0 (SEC-004); yagona owner tiklash yoʻli yoʻq (SEC-005).
- Toʻliq roʻyxat: [SECURITY_AUDIT.md](SECURITY_AUDIT.md).

## UX

176 ekranli audit asosida: 360 px'da kesilgan yozuvlar, 40 px dan kichik tugmalar (saralash, savat −/+),
admin'da 10.5 px matn, 1024–1280 px'da mahsulot jadvali tugmalari kesilgan, rus tili yoʻq, filtrlar yoʻq.
Brend ranglari oʻzgarmaydi. Backlog: [UX_AUDIT.md](UX_AUDIT.md).

## Texnik qarz

Juda uzun bir qatorli funksiyalar, `index.ts` da aralash mantiq, oʻlik `apps/mobile`, koʻp eski hujjat papkalari,
qoʻlda staging deploy, QA skriptlari evidence fayllarini qayta yozadi.

## Fayllar

- **Yaratildi:** `docs/v2/` (19 fayl), `.claude/skills/fayz-*/SKILL.md` (17 skill).
- **Oʻzgartirildi:** `docs/PROJECT_STATE.md`, `docs/QA_CHECKPOINT.md`, `docs/CHANGELOG.md`, 5 ta evidence fayl
  (`docs/v1/evidence/**/*verify.txt`, faqat vaqt belgisi). Kod oʻzgarmadi.
- **Git commit:** `5ce1f67` + `9b1882f` (yagona `main` siyosati, imzo kaliti strategiyasi) — fast-forward bilan `main` ga
  qoʻshildi va 2026-12-13 da push qilindi. **Production deploy:** Workers Builds avtomatik — deployment `ce84fdfe`,
  `/health.commit` = `9b1882f`, `verify-production` 16/16 HEALTHY, GitHub CI success. Faqat hujjatlar oʻzgargan.
- **Imzo kaliti:** `~/FayzMarket-Private/signing/android-sideload-debug.keystore` (600), sertifikat SHA-256
  `93f0f845…89851` ikkala APK bilan mos (tekshirildi); kalit almashtirilmadi.
- **Branchlar:** `feat/v1-native-apks`, `feat/v1-premium-ui` (lokal + GitHub) va lokal `feat/v1-complete`,
  `v2/phase-01-audit` oʻchirildi — hammasi `main` ichida edi; `archive/*` teglari va maxfiy bundle saqlandi.
  GitHub default branch hali `feat/v1-complete` (avtomatik oʻzgartirish ruxsat bermadi) — egasi oʻzgartiradi.

## Bloklar va qolgan xavflar

Real Android/iPhone testlari, Apple Developer hisobi, desktop imzosi, Payme/Click va SMS provayder kalitlari, Google
Play akkaunti, yuridik xulosa (maʼlumot lokalizatsiyasi, fiskal chek, GPS saqlash muddati) — egasi qarori kerak.

## Phase 02 talablari

[PHASE_02_PREPARATION.md](PHASE_02_PREPARATION.md): skriptlangan staging deploy, buyurtma spam himoyasi, tooling
yangilash, `index.ts` ni modullarga ajratish (xulq oʻzgarmasdan), umumiy domen qatlami, feature-flag yordamchisi,
kvota hisoblagichlari, oʻlik papkani olib tashlash, muntazam backup.

**PHASE 01 UMUMIY NATIJA: PARTIAL** — audit, backup, tiklash testi, testlar va hujjatlar tayyor; production va
maʼlumotlarga zarar yetmadi. Phase 02 avtomatik boshlanmaydi.
