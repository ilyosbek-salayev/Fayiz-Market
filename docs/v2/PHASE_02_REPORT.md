# FAYZ MARKET V2.0 — PHASE 01 YAKUNI VA PHASE 02 HISOBOTI

**Sana:** 2026-12-13 · **Phase 02 holati:** PARTIAL — barcha 9 vazifa bajarildi va production'da tekshirildi;
Rate Limiting binding'ning amalda cheklashi tasdiqlanmadi, 12 ta build-tool zaifligi qoldi, GitHub default
branch'ni egasi oʻzgartirishi kerak.

## Phase 01 yakuni

| Band | Natija |
|---|---|
| Imzo kaliti zaxirasi | PASS — `~/FayzMarket-Private/signing/android-sideload-debug.keystore` (fayl 600, papka 700), fayl SHA-256 asl nusxa bilan bir xil |
| Sertifikat tekshiruvi | PASS — zaxiradagi sertifikat SHA-256 `93f0f845…89851` = Admin APK = Customer APK; kalit va Gradle oʻzgarmadi |
| Phase 01 sinxronizatsiyasi | PASS — `5ce1f67` + `9b1882f` push, deployment `ce84fdfe`, verify 16/16, CI success |
| Branchlar | `feat/v1-native-apks`, `feat/v1-premium-ui` (GitHub + lokal), lokal `feat/v1-complete`, `v2/phase-01-audit` oʻchirildi; hammasi `main` ichida edi (unikal commit 0) |
| Saqlangan tarix | `archive/feat-v1-complete`, `archive/feat-v1-native-apks`, `archive/feat-v1-premium-ui`, `archive/feat-v1-premium-ui-local` teglari (GitHub'da) + `~/FayzMarket-Private/git/fayz-all-refs-20261213.bundle` |
| GitHub default branch | **BLOCKED** — hali `feat/v1-complete`; repo sozlamasini oʻzgartirish ruxsat berilmadi. PR #1 (`feat/v1-premium-ui` → `feat/v1-complete`) branch oʻchgani uchun yopildi, mazmuni `main` da |

## Phase 02 vazifalari

| Vazifa | Holat | Natija |
|---|---|---|
| 02.01 Staging deploy | PASS | `scripts/deploy/staging.mjs`: resurs izolyatsiyasi (Worker/D1/R2/rate-limit namespace), akkaunt, toza tree, testlar, faqat additive migratsiya, commit stamp, smoke 5/5 |
| 02.02 Buyurtma himoyasi | PASS (xotira qatlami) / UNVERIFIED (binding) | telefon boʻyicha 5/daq, IP boʻyicha 30/daq; rad etilgan soʻrov D1'ga yozmaydi; bir checkout'ning qayta urinishlari bir marta sanaladi; muvaffaqiyatsiz urinish limitni qaytaradi; 429 + Retry-After. Lokal 15/15; staging'da binding 53 urinishda cheklamadi (CF-008) |
| 02.03 Bogʻliqliklar | PARTIAL | critical (`cross-spawn`) va wrangler/miniflare/ws yopildi: 16 → 12 (0 critical, 7 high, 5 moderate), runtime 0. Qolganlari faqat electron-builder 26 zanjirida (tuzatish 27-alpha'da) |
| 02.04 Modulyarizatsiya | PASS | `index.ts` 500 → ~90 qator; 7 modul; 136 marshrut tartibi oʻzgarmagan; javoblar va 403 matnlari bir xil |
| 02.05 Feature flag | PASS | `features.ts` reyestri (14 modul), `/admin/features`, owner almashtiradi + audit; tayyor boʻlmagan modulni yoqib boʻlmaydi; `/storefront.features` shakli oʻzgarmagan |
| 02.06 Monitoring | PASS / qisman | `scripts/ops/cf-usage.mjs` (D1/R2, 70 % WARN, 90 % CRITICAL), `scripts/ops/cpu-probe.mjs`. Worker soʻrovlari va DO faqat dashboard'da |
| 02.07 Backup | PASS | `scripts/ops/backup.sh`: checksum, tiklash repetitsiyasi 6/6, 8 ta saqlash (eski → Trash), production'ga tiklash yoʻq |
| 02.08 Xavfsizlik asoslari | PASS (dizayn + kutubxona) | `SECURITY_FOUNDATIONS.md`; TOTP (RFC test vektorlari) va tiklash kodlari `totp.ts` da — ulanmagan, `admin_2fa` yoqib boʻlmaydi |
| 02.09 Backlog | PASS | qidiruvda `%`/`_` literal (SEC-007); yangi bandlar DEP-001/002, SEC-013, CF-007/008 |

## Oʻlchovlar

- **CPU (staging, `wrangler tail`):** login 23–38 ms (PBKDF2 100 000 — xavfsizlik pasaytirilmadi), katalog
  1–12 ms. Free nominal 10 ms; natijalar `ok`, lekin login xavf sifatida kuzatiladi.
- **D1:** 24 soatda ~3 800 qator oʻqildi (5 M dan), yozuv ~0 (100 k dan); hajm 0.4 MB. **R2:** 7.23 MB (10 GB dan).

## Testlar

| Jami | Oʻtdi | Yiqildi | Ishga tushirilmadi / BLOCKED |
|---|---|---|---|
| 590 | 590 | 0 | UI suitelar va emulator (UI/native oʻzgarmagan), load test; real qurilma, Payme/Click, SMS — BLOCKED |

Qoʻshimcha: production gate dry-run PASS, staging smoke 5/5, desktop `electron-builder --mac dir` PASS.

## Production

| Band | Natija |
|---|---|
| Production commit | `338b716` (+ shu hisobot bilan hujjat commiti) |
| Deploy | Workers Builds avtomatik — deployment `1c32032c`, gate PASS |
| Tekshiruv | `verify-production` 16/16 HEALTHY; `/storefront.features` = `{}` (oʻzgarmagan), `/admin/features` 401, notoʻgʻri buyurtma 400, `/app/` va `/admin-app/` 200, CI success |
| Resurslar | D1 `89f6ea76…`, R2 `fayz-market-images`, DO `OrderHub` — oʻzgarmagan; yangi: 2 ta Rate Limiting binding |
| Native ilovalar | oʻzgarmadi; APK/IPA/EXE/DMG qayta qurilmadi (Worker deploy ularni yangilamaydi) |

## Bloklar va xavflar

- GitHub default branch → `main` (egasi: Settings → General → Default branch), soʻng `feat/v1-complete` ni oʻchirish.
- Rate Limiting binding amalda cheklashi tasdiqlanmagan (CF-008); xotira qatlami bir isolate ichida ishlaydi — global
  limit kerak boʻlsa Durable Object hisoblagichi (Phase 14).
- Login CPU > 10 ms (Free nominal) — `exceededCpu`/1102 xatolari kuzatilsa, chora Phase 14 da.
- 12 ta build-tool zaifligi (electron-builder 27 stable kutilmoqda).
- npm 11 lokal install-script siyosati (workerd/esbuild skriptlari oʻtkazib yuboriladi; hozir hammasi ishlaydi).
- Real qurilma, Apple, Payme/Click, SMS, yuridik xulosa — avvalgidek egasiga bogʻliq.

## Phase 03 tayyorgarligi

[PHASE_03_PREPARATION.md](PHASE_03_PREPARATION.md): 44 px tugmalar, kesilgan yozuvlar, yagona boʻsh/xato/offline
holatlar, filtrlar, rus tili, checkout qadamlari, accessibility. Android foydalanuvchilariga yangi Customer APK
(versionCode 15) kerak boʻladi. Phase 03 avtomatik boshlanmaydi.
