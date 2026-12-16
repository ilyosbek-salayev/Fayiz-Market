# Phase 08 — Android qabul natijasi va push rejasi

**Holat (2026-12-16): pushga tayyor, egasi tasdigʻi kutilmoqda.** Push, deploy, production D1 yozuvi bajarilmagan.

> **Phase 09 dan keyin (2026-12-16):** lokal `main` uchida endi Phase 09 (migratsiya 0013) va Phase 10 (0014) ham bor. Bu reja faqat `14f4600` uchun:
> aynan shu SHA push qilinadi, `git push origin main` ISHLATILMAYDI — u 0013 va 0014 ni ham olib chiqadi.

## 1. Git

| | SHA |
|---|---|
| Sinalgan commit (lokal `main`) | `14f46004dfbc5715db93d7be93967759c08c9727` |
| GitHub `main` (`git ls-remote`) | `38e61cec5c5e2ec0cc2aa483bceb4a2059370532` |
| Production (`/health`) | `38e61ce`, deployment `20a86306`, sxema 0011 |

GitHub main toʻgʻridan-toʻgʻri ajdod: orqada 0, oldinda 13 — fast-forward. **Push Phase 07 ni ham olib chiqadi.**

- Phase 07 (8): `64c2944` `9111932` `cd35dc9` `5cc3fd4` `50ab3d6` `a14572c` `97c1af2` `c917b0c`
- Phase 08 (5): `f4cc877` `33aa276` `c1ee0e7` `1e8e806` `14f4600`

Shu hisobot va emulyator skripti keyingi lokal commitda; ilova kodiga tegmaydi va push uchun shart emas.

## 2. Emulyator sinovi — 42/42 PASS (EMULATOR, telefon emas)

AVD `qa-android16`, Android 16 (API 36), WebView. `scripts/android-qa/phase08-emulator.mjs`; dalil (git’dan tashqarida):
`artifacts/reports/phase08/android/` (`run2.log`, `run/*.png`, `apk-info.txt`).

| APK (debug, `14f4600`) | versionName / versionCode | SHA-256 |
|---|---|---|
| Customer | 1.2.4 / 15 | `a74f5a4c…478862` |
| Admin | 1.2.4 / 14 | `30516bbf…51e870e` |

Izolyatsiya: APK ichidagi server `127.0.0.1:8791`, `workers.dev` manzili yoʻq, Firebase boʻsh, emulyator DNS uzilgan
(jonli va staging serverga ulanib boʻlmaydi), yangi lokal D1. AVD `-read-only`, `dist/` oʻzgarmagan.

| Ssenariy | Natija |
|---|---|
| Flaglarsiz: kirish, savat, buyurtma 215 000, Admin’da shu summa, yangi boʻlimlar yoʻq | PASS |
| Admin ilovasida limiti 1 boʻlgan EMU20 (−20 000) yaratish va tasdiq bilan yoqish | PASS |
| Notoʻgʻri, muddati oʻtgan, limiti tugagan kod rad etiladi, summa oʻzgarmaydi | PASS |
| Toʻgʻri kod + 30 000 ball: savat = checkout = tugma = server = Admin = 165 000; balans 0 | PASS |
| Admin’da bekor qilish: ball 30 000, kod 0/1, qoldiq qaytdi; kod yana ishladi | PASS |
| Checkout paytida aksiya toʻxtasa: 195 000 oʻrniga 215 000 koʻrsatiladi, tasdiqsiz buyurtma yoʻq | PASS |
| Flaglar qayta oʻchirilganda oddiy buyurtma; eski buyurtma tarkibi saqlanadi | PASS |
| Eski Worker `38e61ce` (hozirgi production) 0012 sxemada | PASS 10/10 (lokal API) |
| Haqiqiy telefon, FCM, yangi release APK | NOT TESTED (Phase 15) |

Birinchi yugurtirish 40/42: ikkala FAIL — buyurtmadan keyin shu soniyada oʻldirilgan ilova eski savat bilan ochildi. Tajriba:
flaglarga bogʻliq emas, 12 soniyadan keyin takrorlanmaydi, GitHub main’dagi kodda ham bor (WebView `localStorage` ni
kechikib yozadi) — MOB-001. Ilova kodi oʻzgartirilmadi; skript oʻldirishdan oldin kutadi. Toʻliq qayta yugurtirish 42/42.

Oldingi hujjatlardagi «Android SDK yoʻq» xato edi: toʻliq vositalar `~/.fayz-toolchain` da. Repo ichida yigʻish iCloud
nusxa fayllari (`Push 3.class`) sabab yiqildi; `git archive` dan iCloud’dan tashqarida yigʻildi.

## 3. Push rejasi — faqat egasining alohida ruxsati bilan

**Avval bitta qaror: 0012 migratsiyasi qanday qoʻyiladi.** Hujjatga koʻra Workers Builds tokenida D1 yozish ruxsati yoʻq,
shuning uchun hozir push qilinsa gate toʻxtaydi va production eski versiyada qoladi (token bu safar tekshirilmagan).

- **A (tavsiya):** push’dan oldin qoʻlda: bookmark + eksport + sanoqlar → `wrangler d1 migrations apply` → sanoqlar. Hozirgi
  Worker yangi sxemada ishlashi sinalgan. Production D1 ga yozish — aniq ruxsat kerak.
- **B:** egasi build tokeniga *D1: Edit* beradi; gate 0012 ni oʻzi qoʻyadi.

| # | Qadam | Toʻxtash sharti |
|---|---|---|
| 1 | Toza daraxt; `git ls-remote` hali `38e61ce`; production sogʻlom | farq boʻlsa |
| 2 | A varianti: 0012, `/health` → `applied 0012`, jadval sanoqlari bir xil, eski checkout oʻqish yoʻllari 200 | har qanday xato |
| 3 | `git push origin 14f46004dfbc5715db93d7be93967759c08c9727:refs/heads/main` (force yoʻq) | rad etilsa |
| 4 | Workers Builds: production build natijasi; `/health` commit = `14f4600` | gate toʻxtasa — qayta push yoʻq |
| 5 | GitHub Actions: `verify` va `production-verify` yashil | qizil boʻlsa — sababi aniqlanadi |
| 6 | `EXPECT_COMMIT=<sha> node scripts/deploy/verify-production.mjs`; `/pricing/quote` 404, `/storefront` da `commerce` yoʻq, flaglar oʻzgarmagan | nosogʻlom boʻlsa: `rollback.mjs --previous --yes` (ruxsat bilan), D1 qaytarilmaydi |

`Workers Builds` GitHub belgisi `38e61ce` da ham qizil (preview build, CF-BUILD-002), shuning uchun hukm `/health` va
`production-verify` boʻyicha chiqariladi. Promo/bonus flaglari yoqilmaydi; `ready: false` tufayli yoqib ham boʻlmaydi.

**Ehtiyot:** 0012 kutilayotgan paytda bu Mac’da `npx wrangler deploy --dry-run` (ildiz konfiguratsiya) ishga tushirilmasin —
deploy gate migratsiyani production’ga haqiqatan qoʻyadi.
