# Fayz Market V1 — doʻkon egasiga topshirish

Bu hujjat doʻkon egasi (super admin) uchun: tizim nimalarni qila oladi, kundalik ish qanday bajariladi va qanday cheklovlar bor.

## 1. Tarkib

| Qism | Kim uchun | Qanday oʻrnatiladi |
|---|---|---|
| **Fayz Market** (Android) | Xaridorlar | `dist/Android/FayzMarket-Customer-v1.2.4.apk` — telefonga yuboring, oching, «Oʻrnatish» (Google Play’ga chiqqach — Play’dan) |
| **Fayz Admin** (Android) | Egasi, menejerlar, kuryerlar | `dist/Android/FayzMarket-Admin-v1.2.4.apk` — xuddi shunday |
| **Fayz Market** (iPhone) | Xaridorlar | Safari’da `…workers.dev/app/` → Ulashish → «Bosh ekranga qoʻshish» |
| **Fayz Admin** (iPhone) | Egasi, menejerlar | Safari’da `…workers.dev/admin-app/` → «Bosh ekranga qoʻshish» (docs/IPHONE_PWA_GUIDE.md) |
| **Fayz Admin** (Windows) | Egasi, menejerlar | `dist/Windows/FayzMarket-Admin-v1.2.4.exe` → «More info → Run anyway» (imzosiz) |
| **Fayz Admin** (macOS) | Egasi, menejerlar | `dist/macOS/FayzMarket-Admin-v1.2.4.dmg` → ilovani Applications’ga torting; birinchi marta oʻng tugma → «Open» |
| Server | — | Cloudflare Worker `fayz-market-api`, D1 `fayz-market`, R2 `fayz-market-images` |

Versiya hamma joyda **V1.2.4**; Android versiya kodi **13** — eski ilova ustidan maʼlumot yoʻqolmasdan oʻrnatiladi.

Android APK’lar endi **release** build:

- doim production serverga ulanadi;
- ilovada server manzili, debug yoki texnik tugmalar yoʻq;
- avval sinov serveriga ulangan telefon yangilangach, avtomatik production’ga oʻtadi.

## 2. Bir hisob — barcha admin ilovalari

- Android Admin, macOS Admin va Windows Admin bitta markaziy serverdan foydalanadi: `https://fayz-market-api.ilyosbeksalayev240.workers.dev`.
- Bitta email va parol uchala ilovada ham ishlaydi.
- Parol bir joyda oʻzgartirilsa, boshqa qurilmalardagi sessiyalar yopiladi va yangi parol hamma joyda amal qiladi.
- Har bir xodim alohida hisob bilan ishlaydi (Sozlamalar → Xodimlar). Umumiy parol ishlatmang.

| Rol | Imkoniyat |
|---|---|
| Super admin (owner) | Hammasi: brend, doʻkon manzili, toʻlov usullari, integratsiya kalitlari, xodimlar, pulni qaytarish |
| Admin (manager) | Mahsulot, kategoriya, buyurtma, toʻlovni qayd etish va holat, bannerlar, sharhlar |
| Kuryer | Faqat oʻziga biriktirilgan yetkazishlar |

**Admin ilovaga kirish** (Android, macOS, Windows — hammasida bir xil):

1. Ilovani oching.
2. Email va parolni kiriting. Koʻz belgisi parolni koʻrsatadi.
3. «Kirish» → Boshqaruv.

## 3. Kundalik ish

**Brend va logotip.** Sozlamalar → Brend va koʻrinish → «Yangi logo» → preview → Saqlash.

- Mijoz ilovasi yangi logoni keyingi ochilishda oladi, APK almashtirish shart emas.
- «Standart logoga qaytarish» va «Avvalgi logotiplar» tugmalari bilan avvalgi holatga qaytiladi.

**Doʻkon manzili.** Sozlamalar → Doʻkon joylashuvi.

- Manzil nomi va toʻliq manzilni kiriting, xaritadagi pin bilan nuqtani aniq belgilang, Saqlang.
- Bu manzil mijozning bosh sahifasida, «Doʻkonga yoʻl» xaritasida, olib ketishda va kuryer marshrutida ishlatiladi.

**Bannerlar.** Bannerlar → Banner qoʻshish.

- Sarlavha, tavsif, tugma (katalog, kategoriya, mahsulot yoki doʻkon xaritasi), rasm va rangni tanlang.
- Telefondagi koʻrinishi preview’da darhol chiqadi.
- «Yashirish» bannerni vaqtincha oʻchiradi, «Oʻchirish» butunlay olib tashlaydi.

**Toʻlov usullari va yetkazish haqi.** Sozlamalar → Toʻlov va qabul qilish.

- Naqd, terminal, bank oʻtkazmasi (rekvizitlar bilan) va «Doʻkondan olib ketish»ni yoqish yoki oʻchirish mumkin.
- **Yetkazib berish narxi** — kuryer xizmati haqi. U buyurtmaga alohida qator boʻlib qoʻshiladi.
- **Bepul yetkazib berish chegarasi** — buyurtma shu summadan oshsa, yetkazish bepul boʻladi.
- Narx maydonlariga raqamni oddiy yozing: 1000000 yozsangiz, oʻzi «1 000 000» koʻrinishiga keladi.

**Toʻlovni tasdiqlash.** Buyurtmalar → buyurtma → Toʻlov.

- Pulni olganingizdan keyin «Toʻlovni qayd etish»ni bosing. Bank yoki terminal uchun hujjat raqamini ham kiriting.
- Summa toʻliq qoplanganda holat avtomatik «Toʻlandi» boʻladi.
- Pul kelmagan boʻlsa: «Muvaffaqiyatsiz» va sababi. Sabab mijozga koʻrinadi.
- Pulni qaytarish (faqat egasi): «Pul qaytarildi deb belgilash» va sababi.

**Olib ketish buyurtmasi.** Holatlar ketma-ketligi: Tasdiqlash → Tayyorlanmoqda → **Olib ketishga tayyor** → **Topshirildi**. Bunday buyurtmaga kuryer kerak emas.

**Koʻrinish.** Sozlamalar → Koʻrinish → Yorugʻ / Qorongʻi / Tizim boʻyicha. Bu sozlama faqat shu qurilmaga tegishli.

**Analitika.** Menyu → Analitika.

- Bugun / Kecha / 7 kun / 30 kun / Shu oy / Shu yil / Oraliq — Toshkent vaqti; har bir raqam oldingi davr bilan taqqoslanadi.
- «Hozir ilovada» — oxirgi 3 daqiqadagi faol foydalanuvchilar (taxminiy).
- Voronka: tashrif → katalog → mahsulot → savat → rasmiylashtirish → buyurtma → tasdiq → toʻlov. Buyurtma va toʻlov raqamlari haqiqiy buyurtmalardan olinadi; kutilayotgan toʻlov tushumga qoʻshilmaydi.
- «Trafik manbalari»: reklama havolasiga `?utm_source=instagram&utm_campaign=aksiya` qoʻshsangiz, oʻsha kampaniya alohida koʻrinadi.
- Pastda: statistikani oʻchirish va menejerlarga ruxsat berish. Shaxsiy maʼlumot (ism, telefon, manzil) yigʻilmaydi.

**Buyurtmalarni vaqtincha toʻxtatish.** Sozlamalar → «Texnik xizmat rejimi» → «Buyurtmalarni toʻxtatish». Katalog ochiq qoladi, yangi buyurtma qabul qilinmaydi (eski ilovalarda ham). Qayta yoqish — shu yerda.

**Admin ilovani yangilash (Android).** Yangi APK’ni (masalan, Google Drive yoki saytga) yuklang → Sozlamalar → «Admin ilova yangilanishi»: versiya kodi, havola va SHA-256 (`artifacts/metadata/SHA256SUMS.txt`) → Saqlash. Xodimlarning ilovasida «Yangi versiya bor → Yuklab olish» chiqadi; Android oʻrnatishdan oldin tasdiq soʻraydi.

**Mijoz hisobini oʻchirish.** Mijoz oʻzi: Profil → Hisobni oʻchirish. Veb yoʻli: `…/account-deletion`. Buyurtmalar tarixi hisob-kitob uchun qoladi. Maxfiylik siyosati: `…/privacy` (aloqa maʼlumotlari Sozlamalardan olinadi — telefon va email’ni toʻldiring).

**Keyingi bosqichlar (sizning qaroringiz kerak):** Google Play — docs/GOOGLE_PLAY_RELEASE.md; Cloudflare’ni mijoz hisobiga koʻchirish va doimiy domen — docs/CLIENT_MIGRATION.md; yangilanishlar — docs/AUTOMATIC_UPDATES.md.

## 4. Cheklovlar (ochiq aytilmoqda)

1. **Onlayn toʻlov (Payme, Click)** kodda tayyor, lekin **ishga tushirilmagan**: merchant shartnomasi va kalitlar yoʻq.
   - Shuning uchun xaridorga koʻrinmaydi.
   - Ishga tushirish: `BANNERS_AND_PAYMENTS.md` §3 (hujjatlar roʻyxati shu yerda).
2. **Marshrut chizigʻi** uchun OpenRouteService kaliti kerak (bepul roʻyxatdan oʻtish).
   - Kalit boʻlmasa, xaritada doʻkon va xaridor koʻrinadi, «Yoʻlga chiqish» esa Google Maps’da haqiqiy yoʻlni ochadi.
3. **Kalitlarni paneldan saqlash** uchun kerak boʻlgan `INTEGRATIONS_MASTER_KEY` production’da oʻrnatilgan (2026-11-25).
4. **Android ikonka, bildirishnoma belgisi va desktop ikonka** faqat yangi APK, DMG yoki EXE bilan oʻzgaradi. Paneldagi logo ilova ichidagi brendingni boshqaradi.
5. **APK’lar debug imzoli.** Google Play uchun release kalit kerak.
   - Release kalit bilan imzolangan ilova hozirgi debug ilova ustidan yangilanmaydi: bir marta qayta oʻrnatish kerak boʻladi.
6. **macOS DMG** Apple Developer ID bilan imzolanmagan: birinchi ochishda «Open anyway» kerak. **Windows EXE** imzosiz: SmartScreen ogohlantiradi.
7. **Haqiqiy telefon (Samsung) va Windows kompyuterda sinov** bu ishda bajarilmagan. Tekshiruv roʻyxati: `TEST_RESULTS.md` §5.
8. **SMS, Email, Telegram, FCM** — ularning maʼlumotlari kiritilmaguncha tegishli funksiyalar oʻchiq turadi.
   - Mijozning «telefon raqam + SMS kod» bilan kirishi uchun SMS (Eskiz) ulangan boʻlishi kerak.
   - Ungacha mijoz hisobsiz buyurtma beradi yoki boshqa usuldan foydalanadi.
9. **Integratsiyalar sahifasida «Ulangan»** faqat haqiqiy tekshiruv oʻtgandan keyin yoziladi.
   - Payme va Click uchun ilova faqat oʻz serveri va kalit mosligini tekshira oladi.
   - Haqiqiy toʻlov provayder kabinetidagi test bilan tasdiqlanadi.
10. **Mahsulot xususiyatlari** (rang, xarakteristika) va aksiyalar `ilova app.pdf` da «ixtiyoriy» deb berilgan. Bu versiyaga kiritilmagan.

## 5. Ishga tushirish tartibi

Bularning hammasi egasining ruxsati bilan bajariladi. **1–5-qadamlar 2026-11-25 da bajarildi.** Server tayyor, endi ilovalarni tarqatish mumkin.

1. **D1 zaxira nusxa** (export).
2. **Migratsiya** `0007_v1_storefront.sql`. U faqat qoʻshimcha jadval va ustunlar yaratadi, mavjud maʼlumotlarni oʻzgartirmaydi.
3. **Worker deploy** (`apps/api` papkasidan, `--env production`).
4. **`INTEGRATIONS_MASTER_KEY`** — bir marta oʻrnatiladi.
5. **Smoke test.** `/health`, `/storefront` va admin panelga kirish.
6. **Ilovalarni tarqatish.** APK, DMG va EXE faqat 1–5-qadamlardan keyin tarqatiladi.

Aniq buyruqlar: `RELEASE_REPORT.md` §4.
