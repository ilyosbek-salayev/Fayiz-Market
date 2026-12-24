// Public legal pages required by Google Play / App Store: privacy policy and the web path for account deletion.
// Store name and contacts come from settings (owner edits them in the admin app), so the pages never carry
// invented company details. Plain HTML, no scripts, strict CSP.
import { settingsMap, type App } from './lib';

const esc = (v: string) => v.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const UPDATED = '2026-12-24';

function page(title: string, body: string) {
  return `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:0;color:#1e1e1b;background:#fff}main{max-width:760px;margin:0 auto;padding:24px 18px 48px}
h1{font-size:26px;line-height:1.25;margin:8px 0 4px}h2{font-size:19px;margin:28px 0 6px}p,li{margin:6px 0}ul,ol{padding-left:22px}.muted{color:#6b6b63;font-size:14px}
.box{background:#fff8dc;border:1px solid #ffcc29;border-radius:12px;padding:12px 14px;margin:16px 0}a{color:#1d5fd1}
@media (prefers-color-scheme:dark){body{background:#151513;color:#f2f2ee}.muted{color:#a3a39b}.box{background:#2a2614;border-color:#8a6d00}a{color:#7fb0ff}}</style></head>
<body><main>${body}</main></body></html>`;
}
const contacts = (s: Record<string, string>) => {
  const items = [
    s.contact_phone ? `Telefon: <a href="tel:${esc(s.contact_phone.replace(/[^\d+]/g, ''))}">${esc(s.contact_phone)}</a>` : '',
    s.support_email ? `Email: <a href="mailto:${esc(s.support_email)}">${esc(s.support_email)}</a>` : '',
    s.store_address ? `Manzil: ${esc(s.store_address)}` : '',
  ].filter(Boolean);
  return items.length ? `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>` : '<p>Ilovadagi «Profil → Doʻkon bilan aloqa» boʻlimidagi aloqa maʼlumotlari orqali.</p>';
};

export function registerLegal(app: App) {
  const send = (c: any, html: string) => {
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    c.header('X-Content-Type-Options', 'nosniff'); c.header('Referrer-Policy', 'no-referrer'); c.header('Cache-Control', 'public, max-age=300');
    return c.html(html);
  };

  app.get('/privacy', async c => {
    const s = await settingsMap(c.env.DB), name = esc(s.store_name || 'Fayz Market');
    return send(c, page(`${name} — Maxfiylik siyosati`, `
<h1>Maxfiylik siyosati</h1><p class="muted">${name} ilovalari va veb-ilovasi · Yangilangan: ${UPDATED}</p>
<p>Bu hujjat ${name} mijoz ilovasi (Android, iPhone, veb) qaysi maʼlumotlarni nima uchun yigʻishi, qancha saqlashi va ularni qanday oʻchirish mumkinligini tushuntiradi.</p>
<h2>1. Qanday maʼlumotlar yigʻiladi</h2>
<ul>
<li><b>Buyurtma maʼlumotlari:</b> ism, telefon raqami, yetkazish manzili va izoh, tanlangan mahsulotlar, summa, toʻlov usuli va holati. Maqsad: buyurtmani bajarish va yetkazish.</li>
<li><b>Joylashuv (ixtiyoriy):</b> faqat siz «Joylashuvimni aniqlash» yoki xaritada nuqta tanlaganingizda — yetkazish manzili uchun. Fon rejimida joylashuv olinmaydi.</li>
<li><b>Hisob (ixtiyoriy):</b> ism, telefon, email, Telegram orqali kirsangiz Telegram ID. Parol faqat xeshlangan holda saqlanadi.</li>
<li><b>Toʻlovlar:</b> Payme/Click orqali toʻlovda karta maʼlumoti ularning sahifasida kiritiladi; ilova va doʻkon karta raqamini koʻrmaydi va saqlamaydi.</li>
<li><b>Bildirishnomalar:</b> buyurtma holati haqida xabar uchun qurilma bildirishnoma tokeni (ruxsat bersangiz).</li>
<li><b>Anonim foydalanish statistikasi:</b> qaysi ekran va mahsulotlar ochilgani, savatga qoʻshish, qidiruv natijasi boʻlmagan soʻzlar (telefon, email va raqamli matnlar olib tashlanadi), platforma (Android/iPhone/brauzer), ilova versiyasi va kelgan manba (masalan, Telegram yoki reklama kampaniyasi). Tasodifiy identifikator ishlatiladi; ism, telefon, IP manzil, aniq joylashuv, klaviatura kiritmalari va qurilma «barmoq izi» yigʻilmaydi. Maqsad: ilovani va assortimentni yaxshilash. Oʻchirish: «Profil → Maxfiylik → Anonim statistika».</li>
</ul>
<h2>2. Maʼlumotlar kimga beriladi</h2>
<p>Maʼlumotlar sotilmaydi va reklama uchun uchinchi shaxslarga berilmaydi. Xizmat koʻrsatish uchun quyidagi provayderlar ishlatiladi: Cloudflare (server va maʼlumotlar bazasi), Google Firebase (bildirishnomalar), SMS/email provayderi (tasdiqlash kodlari), Payme/Click (onlayn toʻlov — faqat siz tanlasangiz), xarita xizmatlari (manzil tanlaganda). Qonun talab qilgan hollarda vakolatli organlarga berilishi mumkin.</p>
<h2>3. Maʼlumotlar qayerda saqlanadi</h2><p>Maʼlumotlar Cloudflare xizmatining serverlarida (Yevropa mintaqasi) shifrlangan ulanish orqali saqlanadi, ya’ni Oʻzbekistondan tashqarida — «Shaxsga doir maʼlumotlar toʻgʻrisida»gi Qonunning 27¹-moddasida belgilangan shartlarga muvofiq. Biometrik va genetik maʼlumotlar yigʻilmaydi: barmoq izi bilan kirishda barmoq izi faqat telefonning oʻzida tekshiriladi va serverga yuborilmaydi.</p>
<h2>4. Saqlash muddati</h2>
<ul><li>Buyurtmalar va toʻlov yozuvlari — hisob-kitob, kafolat va nizolar uchun qonunchilikda belgilangan muddat davomida.</li>
<li>Anonim statistika — sessiyalar 400 kungacha, kunlik umumiy hisoblagichlar 2 yilgacha.</li>
<li>Kirish sessiyalari — 7 kungacha (mijoz ilovasida 30 kungacha), tasdiqlash kodlari — bir necha daqiqa.</li></ul>
<h2>5. Xavfsizlik</h2><p>Barcha ulanishlar HTTPS orqali. Parollar PBKDF2 bilan xeshlanadi. Xodimlar faqat oʻz vazifasi uchun kerakli maʼlumotni koʻradi.</p>
<h2>6. Sizning huquqlaringiz</h2><p>Maʼlumotlaringizni koʻrish, tuzatish va hisobingizni oʻchirishni soʻrashingiz mumkin. Hisobni oʻchirish: <a href="/account-deletion">/account-deletion</a>.</p>
<h2>7. Bolalar</h2><p>Ilova 13 yoshgacha boʻlgan bolalarga moʻljallanmagan va ulardan ataylab maʼlumot yigʻmaydi.</p>
<h2>8. Aloqa</h2>${contacts(s)}
<p class="muted">Siyosat oʻzgarsa, shu sahifada yangi sana bilan eʼlon qilinadi.</p>`));
  });

  app.get('/account-deletion', async c => {
    const s = await settingsMap(c.env.DB), name = esc(s.store_name || 'Fayz Market'), base = c.env.PUBLIC_BASE_URL;
    return send(c, page(`${name} — Hisobni oʻchirish`, `
<h1>Hisobni va maʼlumotlarni oʻchirish</h1><p class="muted">${name} mijoz ilovasi</p>
<h2>Ilovada (eng tez yoʻl)</h2>
<ol><li>${name} ilovasini oching va hisobingizga kiring.</li><li><b>Profil</b> boʻlimiga oʻting.</li><li><b>Hisobni oʻchirish</b> → <b>Ha, oʻchirish</b> tugmasini bosing.</li></ol>
<h2>Ilova oʻrnatilmagan boʻlsa — brauzerda</h2>
<ol><li><a href="${esc(base)}/app/">${esc(base)}/app/</a> sahifasini oching.</li><li>Profil → hisobingizga mavjud kirish usuli (masalan, telefon yoki email va parol) orqali kiring. SMS/email kodi faqat tasdiqlash xizmati faol boʻlsa ishlaydi.</li><li>Profil → <b>Hisobni oʻchirish</b>.</li></ol>
<h2>Yordam kerak boʻlsa</h2><p>Quyidagi aloqa orqali murojaat qiling; hisob egasi ekaningiz tasdiqlangach, 30 kun ichida oʻchiriladi. Hisobsiz berilgan buyurtma boʻyicha ham shaxsiy maʼlumotlarni oʻchirishni soʻrashingiz mumkin. Qonuniy hisob-kitob va kafolat yozuvlari saqlanadi.</p>${contacts(s)}
<div class="box"><b>Nima oʻchiriladi:</b> ism, telefon raqami, email, parol, Telegram bogʻlanishi, kirish sessiyalari, bildirishnoma tokenlari; sharhlaringizdagi ism olib tashlanadi.<br>
<b>Nima saqlanadi:</b> berilgan buyurtmalar va toʻlov yozuvlari (hisob-kitob, soliq va kafolat talablari uchun) — ular hisobingizga bogʻlanmagan holda qoladi. Anonim statistika hech kimga bogʻlanmagan va 400 kundan soʻng oʻchadi.</div>`));
  });
}
