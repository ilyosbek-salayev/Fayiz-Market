# iPhone uchun «Fayz Market» va «Fayz Admin» — o‘rnatish yo‘riqnomasi

| Ilova | Kim uchun | Production manzil |
|---|---|---|
| **Fayz Market** (mijoz) | xaridorlar | https://fayz-market-api.ilyosbeksalayev240.workers.dev/app/ |
| **Fayz Admin** | do‘kon egasi va xodimlar | https://fayz-market-api.ilyosbeksalayev240.workers.dev/admin-app/ |

Ikkalasi ham bepul: Apple Developer Program, App Store yoki pullik obuna kerak emas. Ular 7 kundan keyin ishdan
chiqmaydi. Ikkalasi alohida ilova sifatida o‘rnatiladi: har birining o‘z nomi, ikonkasi va ma’lumotlari bor. To‘liq
ekranda ochiladi va Android ilovalari bilan bir xil kod, dizayn hamda production ma’lumotlardan foydalanadi.
Yangilanishlar Cloudflare orqali avtomatik keladi: ilova keyingi ochilishda yangi versiyani oladi, qayta o‘rnatish
kerak emas. Login va parollar o‘zgarmagan.

Native iOS ilovalar (`apps/ios`: FayzCustomer va FayzAdmin) saqlanib qoladi — keyinchalik App Store va IPA uchun.

## O‘rnatish (har bir ilova uchun bir marta, 1 daqiqa)

1. iPhone’da **Safari**ni oching (iOS bosh ekranga o‘rnatishni va bildirishnomalarni Safari orqali beradi).
2. Yuqoridagi manzillardan birini oching.
3. Pastdagi **«Ulashish»** tugmasi (kvadrat va yuqoriga strelka) → **«Bosh ekranga qo‘shish»** («Add to Home Screen»).
4. Nomi o‘zi chiqadi (**Fayz Market** yoki **Fayz Admin**) → **«Qo‘shish»**.
5. Ilovani bosh ekrandagi belgidan oching. Mijoz ilovasi: oq fonli sariq savatcha. Admin: qora fonli «ADMIN» belgisi.
6. Fayz Admin’da email va parolingiz bilan kiring. Ilova sizni eslab qoladi: server sessiyasi 7 kun amal qiladi,
   keyin bir marta qayta kirasiz. «Hisobdan chiqish» bosilsa, telefondagi sessiya va bildirishnoma obunasi o‘chadi.
   Mijoz ilovasida savatcha va profil telefonda saqlanadi.

## Bildirishnomalar (yangi buyurtma)

1. Ilovani **bosh ekrandagi belgidan** oching (Safari sahifasida iOS bildirishnoma bermaydi).
2. **Sozlamalar → «Bildirishnomalar (Fayz Admin ilovasi)» → «Bildirishnomalarni yoqish»** → iOS so‘raganda **«Ruxsat berish»**.
3. **«Sinov xabari (faqat menga)»** tugmasi faqat sizning qurilmangizga sinov xabarini yuboradi (mijozlarga hech narsa ketmaydi).
4. Yangi buyurtma kelganda: xabar keladi (ilova yopiq bo‘lsa ham), belgi ustida qizil son (ko‘rilmagan yangi
   buyurtmalar), xabarni bossangiz o‘sha buyurtma ochiladi. Bir buyurtma uchun bitta xabar.

Talablar: iOS 16.4 yoki yangiroq. Agar xabar kelmasa: iPhone Sozlamalar → Bildirishnomalar → Fayz Admin → ruxsat
yoqilganini, «Diqqat» (Focus) rejimi o‘chiqligini tekshiring.

## Haqiqiy iPhone’da tekshirish ro‘yxati (hali NOT TESTED)

**Fayz Market:** o‘rnatish · katalog va qidiruv · savatcha (yopib-ochganda saqlanishi) · buyurtma berish (yetkazish / olib ketish) ·
buyurtmalar · profil · Biz haqimizda (Telegram/Instagram ilovada yoki Safari’da ochiladi, telefon raqami) · xaritada joylashuv · yorug‘/qorong‘i mavzu.

**Fayz Admin:** o‘rnatish · login · yopib-ochganda sessiya saqlanishi · mahsulot qo‘shish/tahrirlash · rasm yuklash (kamera va galereya) ·
buyurtmani tasdiqlash, to‘lov holati, kuryer · Sozlamalar → Biz haqimizda (Telegram/Instagram) · bildirishnomani yoqish ·
sinov xabari · yangi buyurtma xabari (ilova ochiq / fonda / yopiq) · badge soni · xabarni bosganda buyurtma ochilishi ·
yorug‘/qorong‘i rejim · klaviatura va ekran chetlari (notch, pastki chiziq) · yangi deploydan keyin ilova o‘zi yangilanishi.

## Xavfsizlik

Manzil yashirin emas va bu xavfsizlik vositasi ham emas: har bir amal server tomonda login, rol (ega / menejer / kuryer)
va sessiya bilan tekshiriladi. Login urinishlari cheklangan (15 daqiqada 5 ta xato), admin ma’lumotlari kesh yoki
service worker’da saqlanmaydi, sahifa boshqa saytlar ichiga joylashtirilmaydi (CSP, frame-ancestors 'none').

## Native iOS ilovalar

`apps/ios/FayzMarket.xcodeproj` (FayzCustomer, FayzAdmin) saqlanadi va build bo‘ladi. iPhone’ga `.ipa` o‘rnatish uchun
Apple imzosi kerak. Bepul Apple ID bilan imzolangan ilova 7 kunda ishdan chiqadi. Doimiy o‘rnatish va App Store uchun
pullik Apple Developer Program kerak (docs/IOS_APP_STORE.md). Shuning uchun hozirgi bepul va doimiy yechim — PWA.
