# FAYZ MARKET V2.0 — PHASE 10 HISOBOTI (Fayz Inventory Engine)

**Sana:** 2026-12-16 · **Muhit:** faqat lokal (MacBook), sintetik maʼlumot · **Kod:** `c1b99be` (server), `df77af1` (ekranlar)

| | Baho |
|---|---|
| Minimum hajm (jurnal, rezerv, bekor/qaytish, kirim, Admin ombori) | **PASS** (lokal) |
| Toʻliq hajm | **PARTIAL** — siyosatlar tasdiqlanmagan; kamera skaneri va Android’da fayl saqlash yoʻq |
| Productionda yoqish | **BLOCKED** — [egasi qarorlari](PHASE_10_ACTIVATION_CHECKLIST.md) |

Kirish: HEAD `93d145e`, `origin/main` `38e61ce`, boshqa yozuvchi yoʻq.

## Audit: qoldiq hozir qanday ishlaydi

`stock` — **hozir sotish mumkin boʻlgan son**. U buyurtma yaratilganda (toʻlovda emas) D1 triggeri bilan atomik kamayadi, bekor
qilinganda bir marta qaytadi. Pul qaytarish qoldiqqa tegmaydi. Bu triggerlar va `inventory_adjustments` oʻzgartirilmadi; yangi jurnal
ularning yoniga qoʻyildi. Batafsil: [qoldiq shartnomasi](STOCK_CONTRACT.md), [arxitektura](INVENTORY_ARCHITECTURE.md),
[rezerv siyosati](RESERVATION_POLICY.md).

## Majburiy testlar (`scripts/v1/phase10-verify.mjs`, 75/75)

| Test | Natija |
|---|---|
| A — oxirgi dona | PASS — 10 raundda doim bittasi; 12 parallel buyurtma, 10 donadan 3 tadan → 3 ta buyurtma, 1 dona qoldi |
| B — rezerv muddati | PASS — uch parallel va takroriy ishga tushirishda 3 dona bir marta boʻshaydi |
| C — toʻlov va muddat | PASS — 12 raund: 6 tasi toʻlandi va band qoldi, 6 tasi tugadi va pul olinmadi, oraliq holat yoʻq |
| D — takroriy bekor | PASS — 5 marta bekor qilishda 3 dona qaytdi |
| E — pul va mahsulot | PASS — pul qaytsa qoldiq oshmaydi; yaroqli 1 dona bir marta qoʻshiladi; shikastlangani sotilmaydi |
| F — sovgʻa | PASS — oxirgi sovgʻa bittaga; ikkinchi mijozga yangi shart koʻrsatiladi |
| G — import | PASS — nomaʼlum SKU, manfiy, takror, formula, kasr; oldindan koʻrish hech narsa yozmaydi; uch marta yuborilsa ham bir marta |
| H — jurnal | PASS — hamma harakatdan keyin jurnal = qoldiq; jurnalsiz oʻzgarish topiladi |

Testlar himoyani haqiqatan sinashi tekshirildi: alohida nusxada uchta himoya navbat bilan olib tashlanganda tegishli testlar yiqildi.

## Web-ilova sinovi (`scripts/ui-qa/phase10-ui.mjs`, yangi build + lokal Worker): 50/50

Variantga kirim (5 qora, 1 oq) → OMBOR20 va 10 000 ball bilan buyurtma **85 000** → 4 sotuvda, 1 band → CRM tarixida shu summa →
bekor qilish va yana uch marta: 5 dona (6 yoki 8 emas), ball 10 000, sof xarid oʻzgarmadi → oxirgi oq gʻilof ikki seansda bir paytda:
bitta buyurtma, qoldiq 0, ikkinchi mijozga sabab koʻrsatiladi → qaytish, XLSX/CSV import, ommaviy tahrir, sanoq, sozlamalar.
Rollar: egasi, ikki xil menejer, kuryer. Admin 320–1440 px, Customer 320–1280 px, yorugʻ/toʻq, uz/ru.

## Regressiya (`df77af1`)

| Suite | Natija |
|---|---|
| Typecheck · unit | PASS · 269/269 |
| `phase10-verify` (uch yangi Worker) · `phase10-rollback` (`93d145e`, `38e61ce`) | 75/75 ×3 · 12/12 ×2 |
| `phase09-verify` (×3) · `phase09-rollback` | 93/93 ×3 · 11/11 |
| `phase08-verify` · `phase08-rollback` · `phase07-verify` | 92/92 · 10/10 · 71/71 |
| Boshqa 11 API suite · integratsiya | 579/579 · 38/38 |
| `phase10-ui` | regressiyada 47/48; test tuzatilgach 50/50 ×2 |
| Avvalgi 17 UI suite | 684/684, hammasi birinchi yugurtirishda |

**47/48 sababi — test xatosi.** Narx hisoblanayotganda «Buyurtma berish» tugmasi faol emas; test shu payt bosib, oyna ochilmaganini
sezmagan. Yaʼni oʻsha yugurtirishda poyga boʻlmagan. Endi ikkala oyna ochilgani tekshiriladi va server ikkala soʻrovni birga oladi.
Ilova kodi oʻzgarmadi. Eski testlarda oʻzgargani: `phase09-verify/rollback` sxema «0013» → «0013 yoki yangi».

## Schema, import, tannarx, native

- `0014_inventory.sql`: 11 jadval, trigger va indekslar; mavjud qator oʻzgarmaydi. `order_items(order_id)` indeksi ilgari yoʻq edi.
- Import va ommaviy tahrir: server reja tuzadi, odam aynan shuni tasdiqlaydi, hammasi bitta tranzaksiyada. `.xlsx` haqiqiy fayl:
  `unzip` va macOS Quick Look ochdi; Excel’da ochib koʻrilmagan.
- Kirim narxi har partiya uchun oʻzgarmas saqlanadi. FIFO yoki oʻrtacha usul tanlanmagan, foyda koʻrsatilmaydi.
- Android ilovasi faylni saqlay olmaydi: XLSX tugmasi yashirin, CSV matn sifatida ulashiladi. USB/Bluetooth skaner klaviatura kabi
  ishlaydi (haqiqiy skaner sinalmagan).

## Cheklovlar

- Rezerv muddati uchun taymer yoʻq: muddati oʻtgani keyingi buyurtmada yoki tugma bilan boʻshaydi (INV-003). Siyosatsiz muddat yoʻq.
- INV-001: qoʻlda qayd etilgan toʻlov qaytarilsa, yetkazilmagan buyurtmani bekor qilib boʻlmaydi (eski qoida) va mahsulot band qoladi;
  «Tekshiruv» koʻrsatadi.
- Flag yoqilganda «Qoldiq» tugmasi ham ruxsat soʻraydi: ruxsatsiz menejer uni ishlata olmaydi.
- QA-002 (ulanish uzilishi) bu fazada takrorlanmadi, sababi nomaʼlumligicha ochiq. MOB-001 ochiq.

## Rollback

Flagni oʻchirish yoki oldingi Worker. Ikkalasi sinaldi: eski kod 0014 da buyurtma, bekor qilish, yetkazish, tez tahrir va variant
oʻchirishni bajaradi, jurnal uzilmaydi va qaytganda qoldiqqa mos. Jurnal hech qachon oʻchirilmaydi.

## Holatlar

PASS: yuqoridagi lokal sinovlar. FAIL: yoʻq. BLOCKED: [11 qaror](PHASE_10_ACTIVATION_CHECKLIST.md). NOT TESTED: staging D1, Android APK va
emulyator, haqiqiy telefon va skaner, Excel, desktop ilova (Electron), Click poygasi (Payme bilan sinaldi).

## Tasdiq

Push, merge, deploy, staging va production yozuvi, flag, haqiqiy toʻlov — **bajarilmadi**. `origin/main` = `38e61ce`.
Phase 11 boshlanmadi ([tayyorgarlik](PHASE_11_PREPARATION.md)).
