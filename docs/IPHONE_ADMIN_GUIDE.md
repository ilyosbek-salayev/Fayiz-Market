# iPhone uchun «Fayz Admin» — o‘rnatish yo‘riqnomasi

**Manzil (production):** https://fayz-market-api.ilyosbeksalayev240.workers.dev/admin-app/

Bu App Store ilovasi emas. Fayz Market admin paneli Safari orqali iPhone bosh ekraniga o‘rnatiladi va oddiy ilovadek
ochiladi. Muddati tugamaydi, har 7 kunda qayta o‘rnatish kerak emas. Yangilanishlar avtomatik keladi: ilova keyingi
marta ochilganda yangi versiya yuklanadi. Login va parollar Android va kompyuterdagi admin bilan bir xil.

## O‘rnatish (bir marta, 1 daqiqa)

1. iPhone’da **Safari**ni oching (Chrome emas — iOS bosh ekranga o‘rnatishni va bildirishnomalarni Safari orqali beradi).
2. Yuqoridagi manzilni oching.
3. Pastdagi **«Ulashish»** tugmasi (kvadrat va yuqoriga strelka) → **«Bosh ekranga qo‘shish»** («Add to Home Screen»).
4. Nomi **Fayz Admin** bo‘lib turadi → **«Qo‘shish»**.
5. Bosh ekrandagi qora **Fayz Admin (ADMIN)** belgisidan oching va email/parol bilan kiring.
   Ilova sizni eslab qoladi: yopib ochganingizda qayta parol so‘ramaydi (server sessiyasi 7 kun amal qiladi,
   keyin bir marta qayta kirasiz). «Hisobdan chiqish» bosilsa, telefondagi sessiya va bildirishnoma obunasi o‘chadi.

## Bildirishnomalar (yangi buyurtma)

1. Ilovani **bosh ekrandagi belgidan** oching (Safari sahifasida iOS bildirishnoma bermaydi).
2. **Sozlamalar → «Bildirishnomalar (Fayz Admin ilovasi)» → «Bildirishnomalarni yoqish»** → iOS so‘raganda **«Ruxsat berish»**.
3. **«Sinov xabari (faqat menga)»** tugmasi faqat sizning qurilmangizga sinov xabarini yuboradi (mijozlarga hech narsa ketmaydi).
4. Yangi buyurtma kelganda: xabar keladi (ilova yopiq bo‘lsa ham), belgi ustida qizil son (ko‘rilmagan yangi
   buyurtmalar), xabarni bossangiz o‘sha buyurtma ochiladi. Bir buyurtma uchun bitta xabar.

Talablar: iOS 16.4 yoki yangiroq. Agar xabar kelmasa: iPhone Sozlamalar → Bildirishnomalar → Fayz Admin → ruxsat
yoqilganini, «Diqqat» (Focus) rejimi o‘chiqligini tekshiring.

## Haqiqiy iPhone’da tekshirish ro‘yxati (hali NOT TESTED)

O‘rnatish · login · yopib-ochganda sessiya saqlanishi · mahsulot qo‘shish/tahrirlash · rasm yuklash (kamera va galereya) ·
buyurtmani tasdiqlash, to‘lov holati, kuryer · Sozlamalar → Biz haqimizda (Telegram/Instagram) · bildirishnomani yoqish ·
sinov xabari · yangi buyurtma xabari (ilova ochiq / fonda / yopiq) · badge soni · xabarni bosganda buyurtma ochilishi ·
yorug‘/qorong‘i rejim · klaviatura va ekran chetlari (notch, pastki chiziq) · yangi deploydan keyin ilova o‘zi yangilanishi.

## Xavfsizlik

Manzil yashirin emas va bu xavfsizlik vositasi ham emas: har bir amal server tomonda login, rol (ega / menejer / kuryer)
va sessiya bilan tekshiriladi. Login urinishlari cheklangan (15 daqiqada 5 ta xato), admin ma’lumotlari kesh yoki
service worker’da saqlanmaydi, sahifa boshqa saytlar ichiga joylashtirilmaydi (CSP, frame-ancestors 'none').

## Native iOS Admin ilovasi kerakmi?

Hozircha kerak emas. PWA barcha admin funksiyalarini bajaradi: bu Android va kompyuterdagi admin bilan bir xil kod,
Web Push va badge bilan. Native ilova faqat iOS PWA yetmaydigan narsa uchun kerak bo‘ladi (masalan, Face ID bilan
ochish yoki chuqurroq fon ishlari). Unda quyidagilar talab qilinadi:

- Apple Developer Program a’zoligi (yillik to‘lovli; bepul Apple ID bilan o‘rnatilgan ilova 7 kunda ishlamay qoladi).
- Egasining iPhone UDID’ini developer hisobiga ro‘yxatdan o‘tkazish.
- **Ad Hoc** provisioning profile va Apple Distribution sertifikati (1 yil amal qiladi), APNs kaliti hamda Firebase’da iOS ilovasi.
- `apps/ios` ga ikkinchi target (Customer target asosida), Ad Hoc `.ipa` va iPhone’ga o‘rnatish.

Pullik a’zolik ruxsatingizsiz sotib olinmaydi.
