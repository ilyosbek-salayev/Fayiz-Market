// Promotions, promo code, bonus points and the price breakdown (V2.0 Phase 08). Everything shown here is the answer of
// POST /pricing/quote — this app never calculates a discount. The order is sent with the signature of the displayed
// quote, so the customer is charged exactly the sum on the button or is asked again (409 QUOTE_CHANGED).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Product } from '@fayz/shared';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { formatMoney as money, formatTashkent, lang, t } from '../../../packages/ui/src/i18n';
import { EmptyState, Sheet } from './components';
import type { Api } from './account';

type QuoteLine = { productId: number; variantId: number | null; name: string; variant: string; quantity: number; price: number; gross: number; product: number; cart: number; promo: number; bonus: number; net: number; gift: boolean };
type QuotePromotion = { id: number; name: string; nameRu: string; kind: string; code: string | null; amount: number; delivery: number };
/** Stored with the order; the live quote adds its signature, the balance and the promo code state. */
export type Pricing = {
  lines: QuoteLine[]; subtotal: number; productDiscount: number; cartDiscount: number; promoDiscount: number; discountTotal: number;
  bonus: { points: number; amount: number; pointValue: number }; delivery: { base: number; discount: number; fee: number; pending: boolean; free: boolean };
  total: number; earnPoints: number; promotions: QuotePromotion[];
};
export type Quote = Pricing & {
  quote: string; bonus: Pricing['bonus'] & { enabled: boolean; balance: number; max: number; problem: 'NOT_COMBINABLE' | 'MIN_ORDER' | null };
  promo: { code: string; status: 'applied' | 'rejected'; reason: string | null; need: number | null } | null;
  notices: { reason: string; name: string }[];
};
export type CommerceFlags = { promotions: boolean; loyalty: boolean };
export const promoName = (p: { name: string; nameRu?: string }) => (lang() === 'ru' && p.nameRu) || p.name;
/** The price tag: with a running product promotion the real price is the struck-through one. */
export function priceTag(p: { price: number; comparePrice?: number; promo?: Product['promo'] }) {
  if (p.promo) return { price: p.promo.price, old: p.price, percent: p.promo.percent };
  const compare = p.comparePrice || 0, sale = compare > p.price;
  return { price: p.price, old: sale ? compare : 0, percent: sale ? Math.round((1 - p.price / compare) * 100) : 0 };
}
export function promoLabel(l: NonNullable<Product['promoLabels']>[number]) {
  return l.kind === 'bxgy' ? `${l.buy}+${l.get}` : l.kind === 'gift' ? t('Sovgʻa') : l.kind === 'bundle' ? t('Komplekt') : promoName(l);
}

export function promoProblem(p: NonNullable<Quote['promo']>): string {
  switch (p.reason) {
    case 'NOT_STARTED': return t('Bu promokod hali boshlanmagan');
    case 'ENDED': return t('Promokod muddati tugagan');
    case 'CANCELLED': return t('Bu promokod endi ishlamaydi');
    case 'LIMIT': return t('Promokoddan foydalanish limiti tugagan');
    case 'CUSTOMER_LIMIT': return t('Siz bu promokoddan foydalanib boʻlgansiz');
    case 'SIGN_IN': return t('Bu promokod uchun hisobingizga kiring');
    case 'NOT_ASSIGNED': return t('Bu promokod sizga biriktirilmagan');
    case 'NOT_FIRST': return t('Bu promokod faqat birinchi xarid uchun');
    case 'NOT_REPEAT': return t('Bu promokod faqat takroriy xarid uchun');
    case 'MIN_SUBTOTAL': return t('Promokod {0} dan boshlab ishlaydi', money(p.need || 0));
    case 'MIN_QUANTITY': return t('Promokod kamida {0} dona mahsulotga ishlaydi', p.need);
    case 'NOT_COMBINABLE': return t('Promokod amaldagi aksiya bilan qoʻshilmaydi — siz uchun foydaliroq aksiya qoʻllandi');
    case 'GIFT_OUT_OF_STOCK': return t('Sovgʻa mahsuloti tugagan');
    case 'NO_DELIVERY': return t('Bu promokod faqat pullik yetkazib berishga ishlaydi');
    case 'NOT_APPLICABLE': return t('Promokod savatdagi mahsulotlarga tegishli emas');
    default: return t('Bunday promokod topilmadi');
  }
}

type Item = { productId: number; variantId?: number; quantity: number };
/**
 * Keeps the quote of the current cart. `ready` is true only when the quote on screen belongs to exactly this cart,
 * code, points and fulfilment — the order button waits for it.
 */
export function useQuote(api: Api, enabled: boolean, items: Item[], fulfillment: 'delivery' | 'pickup', phone: string, account: number) {
  const [state, setState] = useState<{ key: string; quote: Quote | null; error: string }>({ key: '', quote: null, error: '' });
  const [code, setCode] = useState(''); const [points, setPoints] = useState(0); const [nonce, setNonce] = useState(0); const [off, setOff] = useState(false);
  const okPhone = /^\+998\d{9}$/.test(phone) ? phone : undefined;
  const body = JSON.stringify({ items, fulfillment, ...(okPhone ? { phone: okPhone } : {}), ...(code ? { promoCode: code } : {}), ...(points ? { bonusPoints: points } : {}) });
  const key = `${account}:${nonce}:${body}`, active = enabled && !off && items.length > 0, seq = useRef(0), first = useRef(true);
  useEffect(() => { setOff(false); }, [enabled]);
  useEffect(() => { if (!items.length) { setCode(''); setPoints(0); first.current = true; } }, [items.length]);
  useEffect(() => { setPoints(0); }, [account]);
  useEffect(() => {
    if (!active) return;
    const mine = ++seq.current;
    const timer = setTimeout(() => {
      api<{ quote: Quote }>('/pricing/quote', { method: 'POST', body }).then(r => { if (mine === seq.current) setState({ key, quote: r.quote, error: '' }); })
        // The engine was switched off meanwhile: the app goes on with the ordinary price, which the server charges too.
        .catch(e => { if (mine !== seq.current) return; if ((e as { code?: string }).code === 'FEATURE_DISABLED') setOff(true); else setState({ key, quote: null, error: friendlyError(e) }); });
    }, first.current ? 0 : 300);
    first.current = false;
    return () => clearTimeout(timer);
  }, [active, key]);
  // Promotions start and end by the server clock: an open cart is checked again every minute.
  useEffect(() => { if (!active) return; const timer = setInterval(() => { if (document.visibilityState === 'visible') setNonce(n => n + 1); }, 60_000); return () => clearInterval(timer); }, [active]);
  const current = state.key === key;
  return {
    active, ready: current && !!state.quote, quote: active ? state.quote : null, error: current ? state.error : '', code, setCode, points, setPoints,
    refresh: useCallback(() => setNonce(n => n + 1), []),
    /** The server answered an order with a newer quote: show it as the current one. */
    accept: (quote: Quote) => { seq.current++; setState({ key, quote, error: '' }); },
    reset: () => { setCode(''); setPoints(0); },
    pricing: current && state.quote ? { quote: state.quote.quote, ...(code ? { promoCode: code } : {}), ...(points ? { bonusPoints: points } : {}) } : null,
  };
}
export type QuoteState = ReturnType<typeof useQuote>;

export function PromoCodeField({ state }: { state: QuoteState }) {
  const [draft, setDraft] = useState(state.code); const promo = state.quote?.promo;
  useEffect(() => { setDraft(state.code); }, [state.code]);
  const apply = () => state.setCode(draft.trim().toUpperCase().replace(/\s+/g, '').slice(0, 40));
  const shown = promo && state.code && promo.code === state.code ? promo : null;
  return <div className="promo-code">
    <label className="field"><span className="field-label">{t('Promokod')}</span><span className="promo-row">
      <input className="input" value={draft} maxLength={40} autoCapitalize="characters" autoCorrect="off" autoComplete="off" spellCheck={false} enterKeyHint="done" placeholder={t('Kodni kiriting')} aria-invalid={shown?.status === 'rejected'} aria-describedby="promo-state" onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } }} />
      {state.code ? <button type="button" className="btn btn-secondary" onClick={() => { state.setCode(''); setDraft(''); }}>{t('Olib tashlash')}</button> : <button type="button" className="btn btn-secondary" disabled={!draft.trim()} onClick={apply}>{t('Qoʻllash')}</button>}
    </span></label>
    <span id="promo-state" role="status">{shown && (shown.status === 'applied' ? <span className="promo-ok"><Icon name="check" size={16} stroke={2.4} />{t('Promokod qoʻllandi')}</span> : <span className="field-error">{promoProblem(shown)}</span>)}</span>
  </div>;
}

export function BonusField({ state }: { state: QuoteState }) {
  const b = state.quote?.bonus; if (!b?.enabled) return null;
  const note = b.problem === 'NOT_COMBINABLE' ? t('Aksiya bilan birga ball ishlatilmaydi') : b.problem === 'MIN_ORDER' ? t('Bu summada ball ishlatib boʻlmaydi') : '';
  return <div className="bonus-box">
    <div className="bonus-head"><Icon name="star" size={20} /><div><strong>{t('Bonus ballar')}</strong><span className="t-caption num">{t('Balans: {0} ball', num(b.balance))}</span></div></div>
    {!b.balance ? <p className="t-caption">{t('Hozircha ball yoʻq. Xaridlar uchun ball yigʻiladi.')}</p> : note ? <p className="t-caption">{note}</p> : b.max > 0 && <>
      <div className="promo-row"><label className="visually-hidden" htmlFor="bonus-points">{t('Ishlatiladigan ball')}</label>
        <input id="bonus-points" className="input num" inputMode="numeric" enterKeyHint="done" value={state.points ? String(state.points) : ''} placeholder="0" onChange={e => state.setPoints(Math.min(b.max, Number(e.target.value.replace(/\D/g, '').slice(0, 9)) || 0))} />
        <button type="button" className="btn btn-secondary" onClick={() => state.setPoints(state.points ? 0 : b.max)}>{state.points ? t('Bekor qilish') : t('Hammasi')}</button></div>
      <span className="t-caption num">{t('Bu buyurtmada {0} ballgacha · 1 ball = {1}', num(b.max), money(b.pointValue))}</span></>}
  </div>;
}
const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

/** Discount rows of a quote or of a stored order. `compare` = saving against the shop's own former prices. */
export function DiscountLines({ pricing: p, compare = 0, className = '' }: { pricing: Pricing; compare?: number; className?: string }) {
  const row = (key: string, label: string, amount: number) => <div key={key} className={`discount-line ${className}`}><span>{label}</span><span className="num">−{money(amount)}</span></div>;
  return <>
    {compare > 0 && row('compare', t('Chegirma'), compare)}
    {p.promotions.filter(x => x.amount > 0).map(x => row('p' + x.id, x.code ? t('Promokod {0}', x.code) : promoName(x), x.amount))}
    {p.bonus.amount > 0 && row('bonus', t('Bonus ball ({0})', num(p.bonus.points)), p.bonus.amount)}
  </>;
}
const deliveryText = (d: Pricing['delivery'], pickup: boolean) => (pickup ? t('Qoʻshilmaydi') : d.pending ? t('Operator aniqlaydi') : d.fee ? money(d.fee) : t('Bepul'));

/** Full checkout account: goods, every discount, delivery, total, what was saved and what will be earned. */
export function QuoteSummary({ state, compare, pickup }: { state: QuoteState; compare: number; pickup: boolean }) {
  const q = state.quote;
  if (!q) return state.error ? <div className="quote-wait"><p className="field-error" role="alert">{state.error}</p><button type="button" className="btn btn-sm btn-secondary" onClick={state.refresh}>{t('Qayta urinish')}</button></div> : <div className="quote-wait" role="status"><span className="spinner" />{t('Narx hisoblanmoqda...')}</div>;
  const saved = q.discountTotal + compare + q.delivery.discount;
  return <div className={`quote-lines${state.ready ? '' : ' is-stale'}`} aria-busy={!state.ready}>
    <div><span>{t('Mahsulotlar summasi')}</span><span className="num">{money(q.subtotal + compare)}</span></div>
    <DiscountLines pricing={q} compare={compare} />
    <div><span>{t('Yetkazib berish (kuryer)')}</span><span className="num">{q.delivery.discount > 0 && <s className="old-price">{money(q.delivery.base)}</s>} {deliveryText(q.delivery, pickup)}</span></div>
    {q.notices.map(n => <p key={n.name} className="t-caption" role="status">{t('«{0}»: sovgʻa mahsuloti tugagan, aksiya qoʻllanmadi', n.name)}</p>)}
    {state.error && <p className="field-error" role="alert">{state.error}</p>}
    <div className="summary-total"><span>{t('Yakuniy jami')}</span><strong className="num">{money(q.total)}{q.delivery.pending ? <small> {t('+ yetkazish')}</small> : null}</strong></div>
    {saved > 0 && <p className="saved-line"><Icon name="tag" size={16} />{t('Siz {0} tejadingiz', money(saved))}</p>}
    {q.earnPoints > 0 && <p className="t-caption num">{t('Xarid yakunlangach +{0} ball beriladi', num(q.earnPoints))}</p>}
  </div>;
}

type Loyalty = { balance: number; pointValue: number; maxRedeemPercent: number; tier: { name: string | null; earnPercent: number }; nextTier: { name: string; left: number } | null; expiring: { points: number; at: string } | null;
  history: { id: number; kind: string; reverses: string | null; points: number; expiresAt: string | null; createdAt: string; orderNumber: string | null }[] };
const ledgerName = (h: Loyalty['history'][number]) => h.kind === 'EARN' ? t('Xarid uchun ball') : h.kind === 'REDEEM' ? t('Buyurtmada ishlatildi') : h.kind === 'EXPIRE' ? t('Muddati tugadi') : h.kind === 'ADJUST' ? t('Doʻkon tuzatishi') : h.reverses === 'REDEEM' ? t('Ishlatilgan ball qaytarildi') : t('Berilgan ball qaytarib olindi');
export function LoyaltySheet({ api, onClose }: { api: Api; onClose: () => void }) {
  const [data, setData] = useState<Loyalty | null>(null); const [error, setError] = useState('');
  const load = () => { setError(''); api<{ loyalty: Loyalty }>('/customer/loyalty').then(r => setData(r.loyalty)).catch(e => setError(friendlyError(e))); };
  useEffect(load, []);
  return <Sheet title={t('Bonus ballar')} onClose={onClose}>
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}<br /><button type="button" className="btn btn-sm btn-secondary" onClick={load}>{t('Qayta urinish')}</button></div></div>}
    {!data && !error && <div className="skeleton" style={{ height: 120, borderRadius: 16 }} />}
    {data && <div className="form-stack">
      <div className="bonus-card"><span className="t-caption">{t('Balans')}</span><strong className="num">{num(data.balance)}</strong><span className="t-caption">{t('1 ball = {0}', money(data.pointValue))}{data.tier.name ? ` · ${data.tier.name}` : ''}</span></div>
      {data.nextTier && <p className="t-caption num">{t('«{0}» darajasigacha {1} xarid qoldi', data.nextTier.name, money(data.nextTier.left))}</p>}
      {data.expiring && <p className="t-caption num">{t('{0} ball {1} gacha amal qiladi', num(data.expiring.points), formatTashkent(new Date(data.expiring.at), false))}</p>}
      <p className="t-caption">{t('Ballar faqat shu doʻkondagi xaridga ishlatiladi: pulga almashtirilmaydi va boshqaga oʻtkazilmaydi.')}</p>
      <h3 className="t-h2">{t('Ballar tarixi')}</h3>
      {data.history.length ? <ul className="order-items">{data.history.map(h => <li key={h.id}><span>{ledgerName(h)}<br /><span className="t-caption num">{formatTashkent(new Date(h.createdAt))}{h.orderNumber ? ` · ${h.orderNumber}` : ''}</span></span><span className={`num ${h.points > 0 ? 'plus' : ''}`}>{h.points > 0 ? '+' : '−'}{num(Math.abs(h.points))}</span></li>)}</ul> : <EmptyState icon="star" title={t('Hali ball yoʻq')} text={t('Xaridlaringiz uchun ballar shu yerda koʻrinadi.')} />}
    </div>}
  </Sheet>;
}
