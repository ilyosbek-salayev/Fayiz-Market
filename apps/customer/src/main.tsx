import { registerNativePush, nativePushSignedIn, pendingNativeOrder, acknowledgeNativeOrder, pushStatus } from '../../../packages/ui/src/push-register';
import { sessionStore } from './session-store';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { formatMoney as money, formatTashkent } from '../../../packages/ui/src/i18n';
import type { Category, Product, ProductVariant } from '@fayz/shared';
import { Icon } from '../../../packages/ui/src/Icon';
import { BrandMark, useBrand } from '../../../packages/ui/src/brand';
import { BannerCarousel, paymentMethodNames, paymentStatusBadge, paymentStatusNames, type PaymentOption } from '../../../packages/ui/src/storefront';
import { configureMaps } from '../../../packages/ui/src/maps';
import { OfflineMapsPanel } from '../../../packages/ui/src/map-ui';
import { LocationStrip, StoreScreen, useStorefront, useUserLocation, type UserLocation } from './storefront';
import { analyticsOptedOut, analyticsSessionId, initAnalytics, setAnalyticsOptOut, setAnalyticsRemote, track } from './analytics';
import { AboutScreen, hasAbout } from './about';
import { NETWORK_MESSAGE, formatDateTime, friendlyError, isNetworkFailure, nativeDebug, nativeReload, openApiSettings, paintSystemBars } from '../../../packages/ui/src/format';
import { EmptyState, Field, ProductCard, ProductImage, ProductSkeleton, SectionHeader, Sheet, Toast, revealOnFocus } from './components';
import { AuthSheet, ConfirmDelivery, LinkPhoneSheet, PhoneLoginSheet, ReviewSheet, TrackingSheet, startTelegram, takeTelegramResult, type AuthConfig, type Customer, type OrderView } from './account';
import { biometricDisable, biometricEnable, biometricStatus, biometricStored, biometricUnlock, openExternal, systemNotify } from '../../../packages/ui/src/native';
import { formatCoords } from '../../../packages/ui/src/maps';
import { stageBadge, stageNames } from '../../../packages/ui/src/stages';
import { loadOrderHistory, stillOpen } from './order-history';
import { sessionOver } from './session';
import { forgetWebPush, refreshWebPush } from './web-push';
import { WebPushCard } from './web-push-card';
import { useBackClose } from '../../../packages/ui/src/back';
import { ProductDetail, discountPercent, hasVariants, lineKey } from './product';
import { AddressSheet, addressTitle, hasPoint, useAddresses, useCheckoutLocation, type LocationFix, type SavedAddress } from './address';
import '../../../packages/ui/src/tokens.css';
import '../../../packages/ui/src/expansion.css';
import '../../../packages/ui/src/storefront.css';
import './style.css';
import { CasesSheet, NoticesSheet, useNotices, type CaseTarget, type ServerNotice } from './messages';
import { activeFilterCount, clearHistory, filterParams, fold, optionParams, loadCatalog, loadFavorites, loadHistory, loadNotices, logNotice, NO_FILTERS, rememberSearch, saveCatalog, suggest, toggleFavorite, type Filters, type Notice, type FavItem } from './prefs';
import { LANGS, lang } from '../../../packages/ui/src/i18n';
import { HintButton } from '../../../packages/ui/src/hint';
import { ActiveFilters, CatalogToolbar, FilterSheet, LanguagePicker, NoticeList, OfflineBar, OrderDiscounts, OrderSheet, Row, SearchPanel, SortSheet, type VariantOptions } from './ux';
import { t } from '../../../packages/ui/src/i18n';
import { MarketingSheet } from './marketing';
import { BonusField, LoyaltySheet, PromoCodeField, QuoteSummary, useQuote, type Quote } from './commerce';

declare global { interface Window { FayzNative?: { share: (text: string) => void; isDebug?: () => boolean; openApiSettings?: () => void; reload?: () => void; setSystemBars?: (color: string, light: boolean) => void } } }
type Tab = 'home' | 'catalog' | 'cart' | 'orders' | 'profile';
type StoredOrder = { id: number; orderNumber: string; accessToken: string; total: number; status: string; paymentMethod?: string };
type OrderDetail = OrderView;
type Profile = { customerName: string; phone: string; address: string };
// /__app/ = Android/iPhone app shell, /app/ = installed iPhone PWA on the production Worker: the API is the page origin.
const PWA = location.pathname.startsWith('/app/');
const webCheckout = !window.FayzNative && !location.pathname.startsWith('/__app/');
const API = import.meta.env.VITE_API_URL || (location.pathname.startsWith('/__app/') || PWA ? location.origin : 'http://localhost:8787');
// PWA only: offline shell + automatic updates (network-first HTML; never caches catalog/orders/account data).
if (PWA && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/app/sw.js', { scope: '/app/', updateViaCache: 'none' }).then(reg => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void reg.update().catch(() => undefined); })).catch(() => undefined);
initAnalytics(API);
// Customer session token (module scope so every API call can attach it). Order-token calls pass their own header.
let customerToken = '';
const BIO_FLAG = 'fayz_bio_login';
async function request<T>(signal: AbortSignal, path: string, init?: RequestInit): Promise<T> {
  const own = init?.headers as Record<string,string> | undefined;
  const auth = customerToken && !own?.Authorization ? { Authorization: `Customer ${customerToken}` } : {};
  const method = (init?.method || 'GET').toUpperCase();
  // Weak mobile networks: a read (GET) that never reached the server is retried twice (0.6 s, 1.5 s). Writes are
  // never retried here — checkout has its own idempotent retry (placeOrder).
  let response: Response | undefined;
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try { response = await fetch(API + path, { ...init, signal, headers: { 'Content-Type': 'application/json', ...auth, ...own } as Record<string,string> }); break; }
    catch (e) { if (method !== 'GET' || attempt >= 2 || !isNetworkFailure(e)) throw e; await new Promise(r => setTimeout(r, attempt ? 1500 : 600)); }
  }
  let data: any;
  try { data = await response.json(); } catch { throw new Error(t('Server javobi oʻqilmadi')); }
  signal.throwIfAborted();
  // API messages are Uzbek; known ones are shown in the chosen language (unknown ones stay as sent).
  if (!response.ok) throw Object.assign(new Error(data.error?.message ? t(data.error.message) : t('Server xatosi ({0})', response.status)), { status: response.status, code: data.error?.code, data });
  return data as T;
}
/**
 * Sends an order safely: the same random orderToken goes with every attempt, so the server returns the order it already
 * created instead of a second one. Retries only when the request may not have arrived or the server was busy
 * (network error, 5xx) — 1 s, 2 s, 4 s with jitter; validation, stock and price answers (4xx) are shown at once.
 */
async function placeOrder<T>(signal: AbortSignal, body: Record<string, unknown>, orderToken: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try { return await request<T>(signal, '/orders', { method: 'POST', body: JSON.stringify({ ...body, orderToken }) }); }
    catch (e) {
      const status = (e as { status?: number }).status;
      const retryable = status === undefined || status >= 500;
      if (signal.aborted || !retryable || attempt >= 3) throw e;
      await new Promise(r => setTimeout(r, 1000 * 2 ** attempt + Math.random() * 400));
    }
  }
}
const newOrderToken = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
const statusNames: Record<string,string> = { new:t('Yangi'), confirmed:t('Tasdiqlangan'), preparing:t('Tayyorlanmoqda'), shipped:t('Yoʻlda'), delivered:t('Yetkazildi'), cancelled:t('Bekor qilingan') };
const themes: Record<string,{ label: string; swatch: [string,string] }> = { yellow:{label:t('Sariq'),swatch:['#FFCC29','#FFFFFF']}, green:{label:t('Yashil'),swatch:['#2DBE7E','#FFFFFF']}, blue:{label:t('Koʻk'),swatch:['#2F6FEB','#FFFFFF']}, black:{label:t('Qora'),swatch:['#1E1E1B','#FFCC29']} };
const CHECKOUT_RULES = t('Ism, +998 formatidagi telefon va manzilni toʻliq kiriting.');
const PICKUP_RULES = t('Ism va +998 formatidagi telefonni kiriting.');
// Pickup orders reuse the order statuses; only their wording differs from a courier delivery.
const pickupNames: Record<string,string> = { new:t('Qabul qilindi'), confirmed:t('Tasdiqlandi'), preparing:t('Tayyorlanmoqda'), shipped:t('Olib ketishga tayyor'), delivered:t('Topshirildi'), cancelled:t('Bekor qilindi') };
const paymentHints: Record<string,(pickup:boolean)=>string> = {
  cash: pickup => pickup ? t('Doʻkonda olayotganda naqd toʻlaysiz') : t('Buyurtmani olganingizda kuryerga naqd toʻlaysiz'),
  card_terminal: pickup => pickup ? t('Doʻkondagi terminal orqali karta bilan') : t('Kuryerdagi terminal orqali karta bilan (oldindan kelishiladi)'),
  bank_transfer: () => t('Buyurtmadan soʻng rekvizitlar koʻrsatiladi; pul tushgach doʻkon tasdiqlaydi'),
  payme: () => t('Payme’ning xavfsiz sahifasi ochiladi — karta maʼlumoti ilovaga kiritilmaydi'),
  click: () => t('Click’ning xavfsiz sahifasi ochiladi — karta maʼlumoti ilovaga kiritilmaydi'),
};
const paymentIcons: Record<string,'cash'|'card'|'bank'|'wallet'> = { cash:'cash', card_terminal:'card', bank_transfer:'bank', payme:'wallet', click:'wallet' };

type Session = { initial: Customer | null; signal: AbortSignal; start: Tab; message?: string; orderId?: number };
function App({ initial, signal, start, message, orderId }: Session) {
  const storage = useMemo(() => sessionStore(localStorage, initial?.id, signal), []);
  const api = useCallback(async <T,>(path: string, init?: RequestInit) => {
    try { return await request<T>(signal, path, init); }
    catch (e) {
      if (initial && !signal.aborted && sessionOver(e) && !(init?.headers as Record<string,string>)?.Authorization) {
        nativePushSignedIn(false);
        void forgetWebPush();
        leave(t('Sessiya tugagan. Parol bilan qayta kiring.'));
      }
      throw e;
    }
  }, [signal]);
  const read = <T,>(key: string, fallback: T): T => { try { return JSON.parse(storage.getItem(key) || '') as T; } catch { return fallback; } };
  const [tab,setTab] = useState<Tab>(start);
  const [products,setProducts] = useState<Product[]>([]);
  const [featured,setFeatured] = useState<Product[]>([]);
  const [categories,setCategories] = useState<Category[]>([]);
  const [settings,setSettings] = useState<Record<string,string>>({});
  const [search,setSearch] = useState(''); const [category,setCategory] = useState(''); const [sort,setSort] = useState('auto');
  const [page,setPage] = useState(1); const [total,setTotal] = useState(0); const [loading,setLoading] = useState(true); const [error,setError] = useState(''); const [offline,setOffline] = useState(false);
  const [selected,setSelected] = useState<Product|null>(null);
  // Customer Experience 2.0 (Phase 03): filters, sort/filter sheets, search history, favourites, notices, offline cache.
  const [filters,setFilters] = useState<Filters>(NO_FILTERS); const [sortOpen,setSortOpen] = useState(false); const [filterOpen,setFilterOpen] = useState(false);
  const [searchFocus,setSearchFocus] = useState(false); const [history,setHistory] = useState<string[]>(() => loadHistory(storage));
  const [favorites,setFavorites] = useState<FavItem[]>(() => loadFavorites(storage)); const [favOpen,setFavOpen] = useState(false);
  const [notices,setNotices] = useState<Notice[]>(() => loadNotices(storage)); const [orderOpen,setOrderOpen] = useState(0);
  const [cachedAt,setCachedAt] = useState(0);
  const [lookOpen,setLookOpen] = useState(false); const [noticeOpen,setNoticeOpen] = useState(false); const [privacyOpen,setPrivacyOpen] = useState(false);
  const listScroll = useRef(0);
  const [cart,setCart] = useState<Record<string,number>>(() => read('fayz_cart',{}));
  const [cartProducts,setCartProducts] = useState<Record<string,Product>>(() => read('fayz_cart_products',{}));
  const [profile,setProfile] = useState<Profile>(() => read('fayz_profile',{customerName:initial?.name || '',phone:initial?.phoneVerified && initial.phone || '+998',address:''}));
  const [note,setNote] = useState(''); const [checkout,setCheckout] = useState(false); const [submitting,setSubmitting] = useState(false);
  const [savedOrders,setSavedOrders] = useState<StoredOrder[]>(() => read('fayz_orders',[]));
  const [orders,setOrders] = useState<Record<number,OrderDetail>>({}); const [orderError,setOrderError] = useState(''); const [ordersLoading,setOrdersLoading] = useState(false);
  const [confirmation,setConfirmation] = useState('');
  const [theme,setTheme] = useState(() => localStorage.getItem('fayz_theme') || 'yellow');
  // UI-only state: in-app feedback that replaces the former native alert() dialogs.
  const [toast,setToast] = useState<{message:string;action?:string;onAction?:()=>void}|null>(message ? {message} : null);
  const [checkoutError,setCheckoutError] = useState(''); const [attempted,setAttempted] = useState(false); const [cartNotice,setCartNotice] = useState('');
  const searchRef = useRef<HTMLInputElement>(null); const [focusSearch,setFocusSearch] = useState(false);
  const debug = useMemo(nativeDebug,[]);
  // Accounts, delivery location, tracking and reviews (V1 expansion).
  const [authConfig,setAuthConfig] = useState<AuthConfig|null>(null);
  const [customer,setCustomer] = useState<Customer|null>(initial);
  const [authSheet,setAuthSheet] = useState<'login'|'register'|null>(null); const [linkPhone,setLinkPhone] = useState(false);
  const [locked,setLocked] = useState(() => !initial && localStorage.getItem(BIO_FLAG)==='1' && biometricStored());
  const [accountError,setAccountError] = useState('');
  const addresses = useAddresses(storage);
  const [addressSheet,setAddressSheet] = useState<{for:'home'|'profile'|'checkout';locate?:boolean;suggestion?:LocationFix}|null>(null);
  const [deliveryDetails,setDeliveryDetails] = useState('');
  const [accountOrders,setAccountOrders] = useState<OrderView[]>([]);
  const [tracking,setTracking] = useState<OrderView|null>(null); const [reviewing,setReviewing] = useState<OrderView|null>(null);
  const [orderBusy,setOrderBusy] = useState(0);
  const bio = useMemo(biometricStatus,[]);
  // V1 storefront: brand, store location, banners, checkout options (cached for offline start).
  const { storefront } = useStorefront(api);
  // V2.0 Phase 05: the map engine (independent or the existing one) follows the server setting.
  useEffect(() => { configureMaps(API, storefront?.maps); },[JSON.stringify(storefront?.maps)]);
  const [offlineMapsOpen,setOfflineMapsOpen] = useState(false);
  const brand = useBrand(storefront?.brand);
  // Phase 12, each behind its server flag: ranked search, messages to the shop, notifications kept on the server.
  const smart = !!storefront?.features?.smart_search, chatOn = !!storefront?.features?.chat && !!customer, centreOn = !!storefront?.features?.notification_center && !!customer;
  const centre = useNotices(api,centreOn,customer?.id || 0); const [caseTarget,setCaseTarget] = useState<CaseTarget|null>(null);
  const [userLocation,setUserLocation] = useUserLocation(storage);
  const locating = false; const [storeOpen,setStoreOpen] = useState(false); const [aboutOpen,setAboutOpen] = useState(false); const [deleteAsk,setDeleteAsk] = useState(false); const [deleting,setDeleting] = useState(false); const [statsOff,setStatsOff] = useState(analyticsOptedOut());
  const [online,setOnline] = useState(() => navigator.onLine);
  useEffect(() => { const on = () => setOnline(true), off = () => setOnline(false); window.addEventListener('online',on); window.addEventListener('offline',off); return () => { window.removeEventListener('online',on); window.removeEventListener('offline',off); }; },[]);
  // Server default theme applies only until the customer picks a theme themselves.
  useEffect(() => { const d = storefront?.theme?.default; if(d && themes[d] && localStorage.getItem('fayz_theme_chosen')!=='1') setTheme(d); },[storefront?.theme?.default]);
  useEffect(() => { if(storefront) setAnalyticsRemote(storefront.features?.analytics !== false); },[storefront?.features?.analytics]);
  const maintenance = storefront?.maintenance?.enabled ? (storefront.maintenance.message || t('Doʻkon vaqtincha buyurtma qabul qilmayapti. Birozdan keyin urinib koʻring.')) : '';
  const [fulfillment,setFulfillment] = useState<'delivery'|'pickup'>('delivery');
  const [paymentMethod,setPaymentMethod] = useState('cash');
  // Phase 08: promotions and points follow the server; without `commerce` every screen works as before.
  const commerce = storefront?.commerce; const [promoted,setPromoted] = useState<Product[]>([]); const [loyaltyOpen,setLoyaltyOpen] = useState(false); const [marketingOpen,setMarketingOpen] = useState(false);
  useEffect(() => { if(!commerce?.promotions) { setPromoted([]); return; } api<{products:Product[]}>('/products?promo=1&limit=10').then(x => setPromoted(x.products)).catch(() => undefined); },[commerce?.promotions]);
  const [paying,setPaying] = useState(0); const [quickLogin,setQuickLogin] = useState(false);
  const checkoutOptions = storefront?.checkout;
  const payOptions: PaymentOption[] = checkoutOptions?.payments?.length ? checkoutOptions.payments : [{ method:'cash', label:t('Naqd pul'), online:false }];
  const pickupOffered = !!checkoutOptions?.fulfillment?.includes('pickup');
  useEffect(() => { if(!payOptions.some(o => o.method===paymentMethod)) setPaymentMethod(payOptions[0].method); if(fulfillment==='pickup' && !pickupOffered) setFulfillment('delivery'); },[JSON.stringify(payOptions),pickupOffered]);
  const mapsKey = settings.google_maps_key || undefined;
  const dark = theme==='black';
  const signIn = useCallback((token:string, who:Customer) => {
    if (signal.aborted) return;
    const prior = customerToken || localStorage.getItem('fayz_customer_token');
    if (prior && prior !== token) revoke(prior);
    else if (biometricStored()) { nativePushSignedIn(false); void forgetWebPush(); }
    track('login_success');
    if(localStorage.getItem(BIO_FLAG)==='1' && biometricStored()) void biometricEnable(token); else localStorage.setItem('fayz_customer_token',token);
    mount(token, who, 'profile', t('Xush kelibsiz, {0}!', who.name || 'mijoz'));
  },[]);
  const [sessionRead,setSessionRead] = useState(false);
  const [pending,setPending] = useState(''); // a saved session the server could not confirm yet
  function revoke(token = customerToken) {
    // Capture the old authorization synchronously, independently of the retiring UI's requests.
    void request(new AbortController().signal, '/auth/logout', { method: 'POST', keepalive: true, headers: { Authorization: 'Customer ' + token } }).catch(() => undefined);
    nativePushSignedIn(false);
    void forgetWebPush();
  }
  function leave(message?: string) {
    localStorage.removeItem('fayz_customer_token');
    localStorage.removeItem(BIO_FLAG);
    void biometricDisable();
    mount('', null, 'profile', message);
  }
  const signOut = () => { if (signal.aborted) return; track('logout'); revoke(); leave(); };
  const deleteAccount = async () => {
    setDeleting(true);
    try {
      await api('/auth/me',{method:'DELETE',body:JSON.stringify({confirm:'DELETE'})});
      if (!signal.aborted) { nativePushSignedIn(false); void forgetWebPush(); leave(t('Hisobingiz oʻchirildi')); }
    } catch(e) { setAccountError(friendlyError(e)); } finally { setDeleting(false); }
  };
  // Only the server may end a session (401). No network or a busy server keeps the sign-in: it is tried again by itself.
  const restore = useCallback(async (token:string): Promise<'ok'|'over'|'later'|'stale'> => {
    if (signal.aborted) return 'stale';
    // Until /me succeeds, no guest requests (especially checkout) may use this credential.
    try {
      const { customer } = await api<{customer:Customer}>('/auth/me', { headers: { Authorization: 'Customer ' + token } });
      if (signal.aborted) return 'stale';
      mount(token, customer, activeTab.current, undefined, wanted.current);
      return 'ok';
    } catch (e) {
      if (signal.aborted) return 'stale';
      if (!sessionOver(e)) { setPending(token); return 'later'; }
      nativePushSignedIn(false);
      void forgetWebPush();
      setPending('');
      return 'over';
    }
  },[]);
  useEffect(() => {
    if(!pending) return; let busy = false;
    const again = async () => { if(busy || document.visibilityState!=='visible') return; if(signal.aborted) return; busy = true; if(await restore(pending)==='over' && !signal.aborted) localStorage.removeItem('fayz_customer_token'); busy = false; };
    const timer = setInterval(() => void again(),15_000); window.addEventListener('online',again); document.addEventListener('visibilitychange',again);
    return () => { clearInterval(timer); window.removeEventListener('online',again); document.removeEventListener('visibilitychange',again); };
  },[pending,restore]);
  useEffect(() => {
    void api<AuthConfig>('/auth/config').then(setAuthConfig).catch(() => setAuthConfig(null));
    if (initial) { setSessionRead(true); return; }
    const tg = takeTelegramResult();
    const saved = localStorage.getItem('fayz_customer_token');
    (async () => {
      if (tg) {
        const link = tg.intent === 'link' && saved;
        try {
          const result = await api<{token?:string;customer:Customer}>(link ? '/auth/telegram/link' : '/auth/telegram', {
            method: 'POST', body: JSON.stringify({auth:tg.auth}),
            headers: link ? { Authorization: 'Customer ' + saved } : undefined,
          });
          if (signal.aborted) return;
          if (result.token) signIn(result.token, result.customer);
          else if (link) mount(saved, result.customer, 'profile', t('Telegram hisobingiz bogʻlandi'));
          return;
        } catch (e) { setAccountError(friendlyError(e)); setTab('profile'); }
      }
      if (saved && await restore(saved) === 'over' && !signal.aborted) localStorage.removeItem('fayz_customer_token');
      setSessionRead(true);
    })();
  },[]);
  const unlocking = useRef(false);
  // The lock opens for one answer only: the server confirmed the session that the fingerprint released.
  const unlock = async () => { setAccountError(''); const r = await biometricUnlock(); if(signal.aborted) return; if(r.ok && unlocking.current) return; let session = '';
    if(r.ok) { unlocking.current = true; try { session = await restore(r.value); } finally { unlocking.current = false; } }
    if(session==='ok') { setLocked(false); return; }
    if(session==='stale') return;
    if(session==='later') { setPending(''); setAccountError(NETWORK_MESSAGE); return; } // stays locked
    // A new fingerprint enrolled on the phone (or a removed screen lock) permanently invalidates the Keystore key.
    if(!r.ok && (r.value==='invalidated' || r.value==='empty')) { localStorage.removeItem(BIO_FLAG); setAccountError(t('Telefonda barmoq izlari oʻzgargani uchun bu usul oʻchirildi. Parol bilan kiring va uni qayta yoqing.')); return; }
    setAccountError(r.ok ? t('Sessiya tugagan. Parol bilan qayta kiring.') : r.value==='cancelled' ? '' : t('Barmoq izi tasdiqlanmadi')); };
  const toggleBiometric = async () => {
    if(localStorage.getItem(BIO_FLAG)==='1') { biometricDisable(); localStorage.removeItem(BIO_FLAG); localStorage.setItem('fayz_customer_token',customerToken); setToast({message:t('Barmoq izi bilan kirish oʻchirildi')}); return; }
    const r = await biometricEnable(customerToken); if(signal.aborted) return;
    if(r.ok) { localStorage.setItem(BIO_FLAG,'1'); localStorage.removeItem('fayz_customer_token'); setToast({message:t('Endi ilova barmoq izi bilan ochiladi')}); }
    else setAccountError(r.value==='cancelled' ? t('Bekor qilindi') : t('Barmoq izini yoqib boʻlmadi'));
  };
  useEffect(() => { storage.setItem('fayz_cart',JSON.stringify(cart)); },[cart]);
  useEffect(() => { storage.setItem('fayz_cart_products',JSON.stringify(cartProducts)); },[cartProducts]);
  useEffect(() => { storage.setItem('fayz_profile',JSON.stringify(profile)); },[profile]);
  useEffect(() => { storage.setItem('fayz_orders',JSON.stringify(savedOrders)); },[savedOrders]);
  useEffect(() => { localStorage.setItem('fayz_theme',theme); document.documentElement.dataset.theme = themes[theme] ? theme : 'yellow'; paintSystemBars(); },[theme]);
  // Shop data that does not depend on the search (categories, settings, featured) is loaded once and on retry —
  // before Phase 03 every keystroke and filter change re-fetched all four lists.
  const metaLoaded = useRef(false);
  const loadMeta = useCallback(async () => {
    const [cats,config,top] = await Promise.all([api<{categories:Category[]}>('/categories'),api<{settings:Record<string,string>}>('/settings'),api<{products:Product[]}>('/products?featured=1&limit=8')]);
    setCategories(cats.categories); setSettings(config.settings); setFeatured(top.products); metaLoaded.current = true;
    return { categories: cats.categories, featured: top.products };
  },[]);
  const smartRef = useRef(smart); smartRef.current = smart; // read when needed: the flag arriving must not load the list twice
  const loadSeq = useRef(0); const loadAbort = useRef<AbortController|null>(null); const [approx,setApprox] = useState(false); const [answered,setAnswered] = useState('');
  // With a search text the best match comes first unless the customer chose another order.
  const sortBy = sort==='auto' ? (smart && search.trim() ? 'relevance' : 'newest') : sort;
  const load = useCallback(async (nextPage=1, append=false) => {
    const seq = ++loadSeq.current; // a slower, older answer must not overwrite a newer search
    loadAbort.current?.abort(); const stop = loadAbort.current = new AbortController();
    setLoading(true); setError(''); setOffline(false);
    try {
      const query = new URLSearchParams({ page:String(nextPage),limit:'20',sort:sortBy,...filterParams(filters) }); for (const [k,v] of optionParams(filters)) query.append(k,v);
      if (search.trim()) query.set('q',search.trim()); if (category) query.set('category',category);
      const [catalog,meta] = await Promise.all([api<{products:Product[];total:number;approx?:boolean}>('/products?'+query,{signal:stop.signal}), metaLoaded.current ? null : loadMeta()]);
      if (seq !== loadSeq.current) return;
      setProducts(old => append ? [...old,...catalog.products] : catalog.products); setTotal(catalog.total); setPage(nextPage); setCachedAt(0); setApprox(!!catalog.approx); setAnswered(search.trim());
      if (meta && nextPage===1 && !search.trim() && !category && !activeFilterCount(filters) && sortBy==='newest') saveCatalog(localStorage,{products:catalog.products,total:catalog.total,featured:meta.featured,categories:meta.categories});
    } catch(e) {
      if (seq !== loadSeq.current) return;
      const net = isNetworkFailure(e), cache = net && !append ? loadCatalog(localStorage) : null;
      // Offline: show the last saved catalogue read-only (prices are re-checked by the server at checkout).
      // With a search text the saved list is searched by name, so unrelated goods are never shown as an answer.
      const saved = cache && (smartRef.current && search.trim() ? cache.products.filter(p => fold(search.trim()).split(/\s+/).every(w => fold(p.name).includes(w))) : cache.products);
      if (cache && saved && !products.length) { setProducts(saved); setTotal(saved.length); setFeatured(cache.featured); setCategories(cache.categories); setCachedAt(cache.at); setOffline(true); }
      else { setError(friendlyError(e)); setOffline(net); }
    } finally { if (seq === loadSeq.current) setLoading(false); }
  },[search,category,sortBy,filters,loadMeta]);
  // A new text, filter or order also makes the answer still on its way void, not only the next one.
  useEffect(() => { const timer=setTimeout(() => load(),search ? 350 : 0); return () => { clearTimeout(timer); loadSeq.current++; loadAbort.current?.abort(); }; },[load]);
  // Back online after showing the cached catalogue: refresh quietly.
  useEffect(() => { if(online && cachedAt) void load(); },[online]);
  const openSlug = useCallback(async (slug:string) => { try { const result=await api<{product:Product}>('/products/'+encodeURIComponent(slug)); setSelected(result.product); setTab('catalog'); window.scrollTo({top:0}); } catch(e) { setToast({message:friendlyError(e)}); } },[]);
  useEffect(() => {
    const open = openSlug;
    const initial = location.hash.match(/^#\/p\/([a-z0-9-]+)/)?.[1]; if(initial) void open(initial);
    const handler=(event:Event) => { const slug=(event as CustomEvent<string>).detail; if(slug) void open(slug); };
    window.addEventListener('fayz-product',handler); return () => window.removeEventListener('fayz-product',handler);
  },[]);
  // Cart keys: "<productId>" for a simple product, "<productId>:<variantId>" for a chosen variant.
  const cartItems = useMemo(() => Object.entries(cart).flatMap(([key,quantity]) => {
    const [pid,vid] = key.split(':').map(Number);
    const product = cartProducts[pid] || products.find(p => p.id===pid);
    if(!product) return [];
    const variant: ProductVariant|null = vid ? product.variants?.find(v => v.id===vid) ?? null : null;
    if(vid && !variant) return [];
    return [{ key, product, variant, quantity, price: variant ? variant.price : product.price, compare: variant ? variant.comparePrice : product.comparePrice || 0, stock: variant ? variant.stock : product.stock, image: variant?.image || product.images[0] }];
  }),[cart,cartProducts,products]);
  const cartTotal = cartItems.reduce((sum,x) => sum+x.price*x.quantity,0);
  const cartDiscount = cartItems.reduce((sum,x) => sum+(x.compare>x.price ? (x.compare-x.price)*x.quantity : 0),0);
  const cartCount = Object.values(cart).reduce((a,b)=>a+b,0);
  const quote = useQuote(api,!!commerce && (tab==='cart' || checkout),cartItems.map(x => ({productId:x.product.id,...(x.variant ? {variantId:x.variant.id} : {}),quantity:x.quantity})),fulfillment,profile.phone,customer?.id || 0);
  /** What the quote says about one cart line (price after product promotions, before points). */
  const quoted = (productId:number, variantId?:number) => { const l=quote.ready ? quote.quote!.lines.find(x => !x.gift && x.productId===productId && x.variantId===(variantId??null)) : undefined; return l && l.net+l.bonus<l.gross ? l.net+l.bonus : null; };
  const inCartOf = (productId:number) => Object.entries(cart).reduce((n,[k,q]) => n+(k===String(productId) || k.startsWith(productId+':') ? q : 0),0);
  // Courier fee: a separate line on top of the goods, as the shop set it (the server recomputes it on the order).
  // Without a tariff ('quote') nothing is guessed: the line reads "aniqlanadi" and staff confirm the amount.
  const feeRule = { mode: storefront?.checkout?.deliveryFeeMode || ((storefront?.checkout?.deliveryFee || 0)>0 ? 'fixed' : 'quote'), fee: storefront?.checkout?.deliveryFee || 0, freeFrom: storefront?.checkout?.deliveryFreeFrom || 0 };
  const freeByThreshold = feeRule.freeFrom>0 && cartTotal>=feeRule.freeFrom;
  const feeFor = (isPickup:boolean) => isPickup || feeRule.mode!=='fixed' || freeByThreshold ? 0 : feeRule.fee;
  const feePending = (isPickup:boolean) => !isPickup && feeRule.mode==='quote' && !freeByThreshold;
  const feeText = (isPickup:boolean) => isPickup ? t('Qoʻshilmaydi') : feePending(false) ? t('Operator aniqlaydi') : feeFor(false) ? money(feeFor(false)) : t('Bepul');
  function quantity(product:Product, delta:number, variant:ProductVariant|null=null) {
    const key = lineKey(product.id, variant?.id), limit = variant ? variant.stock : product.stock;
    if(delta<0 && (cart[key]||0)+delta<=0) track('remove_from_cart',{productId:product.id});
    setCartProducts(old => ({...old,[product.id]:product}));
    const before = cart[key]||0;
    setCart(old => { const next={...old}; const count=Math.min(limit,Math.max(0,(next[key]||0)+delta)); if(count) next[key]=count; else delete next[key]; return next; });
    // Removing the last piece of a line can be undone for a few seconds.
    if(delta<0 && before>0 && before+delta<=0) setToast({message:t('Savatdan olib tashlandi'),action:t('Qaytarish'),onAction:() => setCart(old => ({...old,[key]:before}))});
  }
  const orderHeaders = useCallback((id:number):Record<string,string> => { const saved=savedOrders.find(o => o.id===id); return saved ? {Authorization:`Order ${saved.accessToken}`} : {}; },[savedOrders]);
  const ordersNow = useRef({orders,accountOrders}); ordersNow.current = {orders,accountOrders};
  /** `watch`: only what can still change is asked for — 'tick' while the app is open, 'back' when the customer returns to it. */
  const refreshOrders = useCallback(async (quiet=false, watch:''|'tick'|'back'='') => {
    const known = ordersNow.current.orders, stages = read<Record<string,string>>('fayz_stage_seen',{}), open = (id:number) => stillOpen(known[id],stages[id]);
    const askAccount = !!initial && !!customerToken && (watch!=='tick' || ordersNow.current.accountOrders.some(o => open(o.id)));
    const guests = watch ? savedOrders.filter(saved => open(saved.id)) : savedOrders;
    if(watch && !askAccount && !guests.length) return;
    if(!quiet) { setOrderError(''); setOrdersLoading(true); }
    try {
      const sessionAtStart = customerToken;
      const result = await loadOrderHistory<OrderView>(
        account => guests.filter(saved => !account.some(o => o.id===saved.id)).map(saved => async () => (await api<{order:OrderDetail}>(`/orders/${saved.id}`,{headers:{Authorization:`Order ${saved.accessToken}`}})).order),
        () => askAccount ? api<{orders:OrderView[]}>('/customer/orders').then(r => r.orders) : Promise.resolve([] as OrderView[]),
      );
      if (signal.aborted || customerToken !== sessionAtStart) return;
      const guest = result.guests, mine = result.account.ok ? result.account.orders : [];
      const all = [...mine,...guest];
      if(result.account.ok && askAccount) setAccountOrders(mine);
      const fresh = Object.fromEntries(all.map(order => [order.id,order]));
      setOrders(old => watch ? {...old,...fresh} : fresh);
      setOrderError(result.failedGuests || !result.account.ok ? t('Ayrim buyurtmalar yuklanmadi. Qolgan buyurtmalar koʻrsatilmoqda. Qayta urinib koʻring.') : '');
      // Status-change notices: compare with the last stage this device has seen (first sight never notifies).
      const seen = read<Record<string,string>>('fayz_stage_seen',{});
      for(const order of all) { const before=seen[order.id]; if(before && before!==order.stage) { if(!initial || pushStatus() !== 'ready') systemNotify(`order-${order.id}-${order.stage}`,stageNames[order.stage]||t('Buyurtma holati oʻzgardi'),order.orderNumber,order.id); setNotices(logNotice(storage,{orderId:order.id,orderNumber:order.orderNumber,stage:order.stage,at:Date.now()})); } seen[order.id]=order.stage; }
      storage.setItem('fayz_stage_seen',JSON.stringify(seen));
    } catch(e) { if(!quiet) setOrderError(friendlyError(e)); } finally { if(!quiet) setOrdersLoading(false); }
  },[savedOrders,customer]);
  useEffect(() => { if(tab==='orders' && (savedOrders.length || customer)) void refreshOrders(); },[tab,savedOrders.length,customer]);
  // While the app is open, active orders are re-checked every 30 s (customer notices + confirmation prompt).
  // Every 30 s while visible, and at once when the customer comes back to the app (the courier at the door has just
  // marked the hand-over: the confirmation must not wait for the next 30-second tick).
  useEffect(() => { if(!savedOrders.length && !customer) return; void refreshOrders(true,'back'); const t=setInterval(() => { if(document.visibilityState==='visible') void refreshOrders(true,'tick'); },30000); const back=() => { if(document.visibilityState==='visible') void refreshOrders(true,'back'); }; document.addEventListener('visibilitychange',back); window.addEventListener('online',back); window.addEventListener('focus',back); return () => { clearInterval(t); document.removeEventListener('visibilitychange',back); window.removeEventListener('online',back); window.removeEventListener('focus',back); }; },[savedOrders.length,customer]);
  // Notification tap (e.g. «Buyurtmangiz yoʻlda»): open Orders and, when that order is being delivered, its tracking.
  useEffect(() => {
    if (!initial) return;
    const id = pendingNativeOrder();
    if (id) { setWantOrder(id); acknowledgeNativeOrder(id); }
    return registerNativePush(api, 'customer');
  }, []);
  const ordersRef = useRef(orders); ordersRef.current = orders;
  useEffect(() => { const open=(e: Event) => {
    const id = Number((e as CustomEvent).detail);
    if (initial && Number.isSafeInteger(id) && id > 0) { setWantOrder(id); acknowledgeNativeOrder(id); return; }
    setSelected(null); setTab('orders'); const o=ordersRef.current[Number((e as CustomEvent).detail)]; if(o && ['picked_up','on_the_way','arrived'].includes(o.stage)) setTracking(o); }; window.addEventListener('fayz-open-order',open); return () => window.removeEventListener('fayz-open-order',open); },[]);
  const orderList = useMemo(() => { const ids=[...new Set([...accountOrders.map(o => o.id),...savedOrders.map(o => o.id)])].sort((a,b) => b-a); return ids.map(id => ({id,order:orders[id],saved:savedOrders.find(o => o.id===id)})); },[accountOrders,savedOrders,orders]);
  const awaiting = orderList.map(x => x.order).filter((o):o is OrderView => !!o && o.canConfirm);
  const activeOrders = orderList.map(x => x.order).filter((o):o is OrderView => !!o && !['delivered','cancelled'].includes(o.status) && !o.canConfirm);
  /** Puts the items of an earlier order back in the cart at today's prices and stock (the server re-checks at checkout). */
  const repeatOrder = async (order:OrderView) => {
    let added = 0, missing = 0;
    for (const [i,item] of order.items.entries()) {
      if(order.pricing?.lines[i]?.gift) continue; // a gift comes back only with its promotion
      if(!item.slug) { missing++; continue; }
      try {
        const fresh = (await api<{product:Product}>('/products/'+encodeURIComponent(item.slug))).product;
        const variant = item.variantId ? fresh.variants?.find(v => v.id===item.variantId) ?? null : null;
        const stock = variant ? variant.stock : fresh.stock;
        if((item.variantId && !variant) || (!item.variantId && hasVariants(fresh)) || stock<1) { missing++; continue; }
        quantity(fresh,Math.min(item.quantity,stock),variant); added++;
      } catch { missing++; }
    }
    setOrderOpen(0);
    if(added) go('cart');
    setToast({message: added ? (missing ? t('Savatga qoʻshildi; {0} ta mahsulot hozir mavjud emas', missing) : t('Buyurtma savatga qoʻshildi')) : t('Bu buyurtmadagi mahsulotlar hozir mavjud emas')});
  };
  const confirmOrder = async (order:OrderView) => { setOrderBusy(order.id); try { await api(`/orders/${order.id}/confirm-delivery`,{method:'POST',headers:orderHeaders(order.id)}); const fresh=(await api<{order:OrderView}>(`/orders/${order.id}`,{headers:orderHeaders(order.id)})).order; await refreshOrders(true); setReviewing(fresh); } catch(e) { setOrderError(friendlyError(e)); } finally { setOrderBusy(0); } };
  const disputeOrder = async (order:OrderView, reason:string) => { setOrderBusy(order.id); try { await api(`/orders/${order.id}/dispute`,{method:'POST',headers:orderHeaders(order.id),body:JSON.stringify({reason})}); setToast({message:t('Doʻkonga xabar berildi')}); await refreshOrders(true); } catch(e) { setOrderError(friendlyError(e)); } finally { setOrderBusy(0); } };
  const pickup = fulfillment==='pickup';
  // A customer-confirmed saved point is a delivery address even without a street label.
  // Preserve the text contract for older servers and admin UIs; coordinates are also sent separately.
  const dropoff = addresses.current;
  const writtenAddress = useRef<HTMLTextAreaElement>(null);
  const previewFix = useCallback((suggestion: LocationFix) => setAddressSheet({for:'checkout', suggestion}), []);
  const geo = useCheckoutLocation(webCheckout && checkout && !pickup && !hasPoint(dropoff) && !addressSheet && !submitting, previewFix);
  const savedAddressText = dropoff?.text.trim() || '';
  const savedAddressReady = savedAddressText.length >= 5 || hasPoint(dropoff);
  const deliveryAddress = savedAddressText.length >= 5 ? savedAddressText
    : hasPoint(dropoff) ? t('Xaritada belgilangan nuqta · {0}', formatCoords(dropoff))
    : profile.address.trim();
  const nameInvalid = profile.customerName.trim().length<2, phoneInvalid = !/^\+998\d{9}$/.test(profile.phone), addressInvalid = !pickup && deliveryAddress.length<5;
  async function submit() {
    if(submitting) return;
    setAttempted(true);
    if(nameInvalid || phoneInvalid || addressInvalid) {
      setCheckoutError(!addressInvalid ? PICKUP_RULES : webCheckout ? t('Xaritada nuqtani belgilang yoki manzilni yozing (koʻcha, uy).') : CHECKOUT_RULES);
      return;
    }
    if(!cartItems.length) return;
    // Never pretend an order went out while offline: nothing is sent or confirmed until the server answers.
    if(!navigator.onLine) { setCheckoutError(t('Internet yoʻq — buyurtma yuborilmadi. Aloqa tiklangach «Buyurtmani yuborish» ni qayta bosing; savat saqlanadi.')); return; }
    if(maintenance) { setCheckoutError(maintenance); return; }
    // Only a sum the customer can see is ordered.
    if(quote.active && !quote.pricing) { setCheckoutError(quote.error || t('Narx hisoblanmoqda. Bir soniyadan keyin qayta bosing.')); return; }
    const shown = quote.quote?.total;
    setSubmitting(true); setCheckoutError('');
    try {
      const slugs=[...new Set(cartItems.map(x => x.product.slug))];
      const latest=new Map((await Promise.all(slugs.map(slug => api<{product:Product}>('/products/'+encodeURIComponent(slug)).then(r => r.product)))).map(p => [p.id,p]));
      setCartProducts(old => ({...old,...Object.fromEntries([...latest.values()].map(p => [p.id,p]))}));
      const changed=cartItems.some(x => { const fresh=latest.get(x.product.id); if(!fresh) return true; const v=x.variant ? fresh.variants?.find(f => f.id===x.variant!.id) : null; if(x.variant && !v) return true; if(!x.variant && hasVariants(fresh)) return true; return (v ? v.price : fresh.price)!==x.price || (v ? v.stock : fresh.stock)<x.quantity; });
      if(changed) { setCheckout(false); setCartNotice(t('Narx, variant yoki qoldiq oʻzgardi. Savatni qayta tekshiring.')); await load(); return; }
      // Pickup still sends a readable address so a server that predates pickup accepts the order unchanged.
      const address = pickup ? `Doʻkondan olib ketish: ${storefront?.store.address || storefront?.store.name || 'Fayz Market'}` : deliveryAddress;
      track('button_click',{target:'place_order'});
      const result=await placeOrder<{order:StoredOrder}>(signal, {analyticsSession:analyticsSessionId(),customerName:profile.customerName.trim(),phone:profile.phone,address,note,items:cartItems.map(x => ({productId:x.product.id,...(x.variant ? {variantId:x.variant.id} : {}),quantity:x.quantity})),...(!pickup && hasPoint(dropoff) ? {location:{lat:dropoff.lat,lng:dropoff.lng,...(dropoff.accuracy ? {accuracy:dropoff.accuracy} : {})}} : {}),deliveryDetails:pickup ? '' : deliveryDetails.trim(),fulfillment,paymentMethod,...(quote.pricing ? {pricing:quote.pricing} : {})}, checkoutToken.current);
      quote.reset();
      checkoutToken.current = newOrderToken();
      (window.FayzNative as { requestNotifications?: () => void } | undefined)?.requestNotifications?.(); // Android 13+: ask once, right after the first order
      setSavedOrders(old => [{...result.order,paymentMethod},...old]); setCart({}); setCartProducts({}); setCheckout(false); setConfirmation(result.order.orderNumber); setTab('orders'); setCartNotice(''); setAttempted(false); setDeliveryDetails('');
    } catch(e) {
      const fresh = (e as {code?:string;data?:{quote?:Quote}}).code==='QUOTE_CHANGED' ? (e as {data?:{quote?:Quote}}).data?.quote : undefined;
      if(fresh) { quote.accept(fresh); setCheckoutError(shown!==undefined && shown!==fresh.total ? t('Narx oʻzgardi: {0} oʻrniga {1}. Tekshirib, buyurtmani qayta tasdiqlang.',money(shown),money(fresh.total)) : t('Buyurtma shartlari oʻzgardi. Yangilangan hisobni tekshirib, qayta tasdiqlang.')); }
      else setCheckoutError(t('Buyurtma yuborilmadi: ')+friendlyError(e));
    } finally { setSubmitting(false); }
  }
  const go = (next:Tab) => { setSelected(null); setTab(next); window.scrollTo({top:0}); };
  const openSearch = () => { track('button_click',{target:'search_open'}); go('catalog'); setFocusSearch(true); };
  useEffect(() => { if(focusSearch && tab==='catalog') { searchRef.current?.focus(); setFocusSearch(false); } },[focusSearch,tab]);
  // Usage statistics (analytics.ts): screens and business steps, derived from state so no screen is missed.
  const screenName = selected ? 'product' : checkout ? 'checkout' : aboutOpen ? 'about' : tab;
  useEffect(() => { track('screen_view',{screen:screenName}); if(screenName==='catalog') track('catalog_view'); if(screenName==='checkout') track('checkout_start'); if(screenName==='about') track('about_us_view'); },[screenName]);
  useEffect(() => { if(selected) track('product_view',{productId:selected.id}); },[selected?.id]);
  useEffect(() => { const c=categories.find(x => x.slug===category || String(x.id)===category); if(c) track('category_view',{categoryId:c.id}); },[category]);
  const searched = useRef('');
  // One idempotency token per checkout (kept across retries and repeated taps; renewed after a placed order).
  const checkoutToken = useRef(newOrderToken());
  useEffect(() => {
    const term = search.trim(); if(loading || term.length<2 || term===searched.current) return;
    const t = setTimeout(() => { searched.current = term; track('search'); if(!products.length && !error) track('search_no_results',{term}); },1500);
    return () => clearTimeout(t);
  },[search,loading,products.length,error]);
  /** Opens the product page; the full product (variants included) is fetched in the background. */
  const openProduct = (product:Product) => {
    if(!selected) listScroll.current = window.scrollY; // restored when the customer comes back to the list
    setSelected(product); window.scrollTo({top:0});
    void api<{product:Product}>('/products/'+encodeURIComponent(product.slug)).then(r => setSelected(cur => cur && cur.id===r.product.id ? r.product : cur)).catch(() => undefined);
  };
  /** A product with variants is added from its page (the variant must be chosen); the card opens that page. */
  const addToCart = (product:Product, variant:ProductVariant|null=null, count=1) => {
    if(hasVariants(product) && !variant) { openProduct(product); return; }
    track('add_to_cart',{productId:product.id}); quantity(product,Math.max(1,count),variant); setToast({message:variant ? t('Savatga qoʻshildi: {0}', variant.label) : t('Savatga qoʻshildi'),action:t('Savatni ochish'),onAction:() => go('cart')});
  };
  const closeCheckout = useCallback(() => setCheckout(false),[]);
  // Android Back: a non-home tab returns home; the product page returns to the list (sheets handle themselves).
  useBackClose(tab!=='home', () => go('home'));
  const closeProduct = useCallback(() => { setSelected(null); const y = listScroll.current; requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({top:y}))); },[]);
  useBackClose(!!selected, closeProduct);
  // In a browser or an installed PWA the phone's Back is history: one entry is added when a product is first opened, so Back returns
  // to the same place in the list instead of leaving the shop. The app never steps back by itself: history.back() arrives late and
  // could close a product opened meanwhile. With no product open that entry leads home. The Android app asks fayzBack() instead.
  const backEntry = useRef(false), onPhoneBack = useRef(() => undefined as void);
  onPhoneBack.current = () => { if(selected) closeProduct(); else if(tab!=='home') go('home'); };
  useEffect(() => {
    if(window.FayzNative) return;
    backEntry.current = !!window.history.state?.fayzProduct; // still there after a reload
    const pop = (e:PopStateEvent) => { if(!backEntry.current || e.state?.fayzProduct) return; backEntry.current = false; onPhoneBack.current(); };
    window.history.scrollRestoration = 'manual'; window.addEventListener('popstate',pop); return () => window.removeEventListener('popstate',pop);
  },[]);
  useEffect(() => { if(selected && !window.FayzNative && !backEntry.current) { backEntry.current = true; window.history.pushState({fayzProduct:true},''); } },[!!selected]);
  const toggleFav = (p:Product) => { const r = toggleFavorite(storage,p); setFavorites(r.list); setToast({message:r.added ? t('Sevimlilarga qoʻshildi') : t('Sevimlilardan olib tashlandi')}); };
  const isFav = (id:number) => favorites.some(f => f.id===id);
  const pickSearch = (q:string) => { setSearch(q); setHistory(rememberSearch(storage,q)); setSearchFocus(false); searchRef.current?.blur(); };
  // Phase 12: suggestions are the server's own answer to this text (no extra request, nothing hidden or stale from the device).
  const suggestions = useMemo(() => searchFocus && smart ? [...new Set([...(answered===search.trim() && search.trim().length>1 ? products.slice(0,5).map(p => p.name) : []),...suggest(search,categories.map(c => c.name),2)])].filter(n => n!==search.trim()).slice(0,6) : searchFocus ? suggest(search,[...products,...featured,...Object.values(cartProducts)].map(p => p.name).concat(categories.map(c => c.name)).concat(favorites.map(f => f.name))) : [],[searchFocus,search,products,featured,categories,favorites,cartProducts,smart,answered]);
  const clearAll = () => { setSearch(''); setCategory(''); setFilters(NO_FILTERS); }; const clearFilters = () => { setCategory(''); setFilters(NO_FILTERS); };
  const filtered = !!category || activeFilterCount(filters)>0;
  /** A notice is only a pointer: the order is asked from the server again, which checks that it is this customer's. */
  const openNotice = async (n:ServerNotice) => {
    if(!n.read) void centre.mark({id:n.id});
    if(n.caseId) { setNoticeOpen(false); if(chatOn) setCaseTarget({caseId:n.caseId}); return; }
    if(!n.orderId) return;
    try { const r = await api<{order:OrderDetail}>(`/orders/${n.orderId}`); setOrders(old => ({...old,[r.order.id]:r.order})); setNoticeOpen(false); go('orders'); setOrderOpen(r.order.id); } catch(e) { setToast({message:friendlyError(e)}); }
  };
  // A touch on a browser notification: the worker sends the order to an open page or opens /app/#/order/<id>. The order itself is asked
  // from the server, which checks whose it is.
  const webPush = !!storefront?.webPush;
  const [wantOrder,setWantOrder] = useState(() => orderId || Number(location.hash.match(/^#\/order\/([1-9]\d{0,14})$/)?.[1]||0));
  const activeTab = useRef(tab), wanted = useRef(wantOrder);
  activeTab.current = tab; wanted.current = wantOrder;
  useEffect(() => {
    if(!PWA || !('serviceWorker' in navigator)) return; if(wantOrder) window.history.replaceState(null,'',location.pathname);
    const heard=(e:MessageEvent) => { const id=Number(e.data?.orderId); if(e.data?.type==='open-order' && Number.isSafeInteger(id) && id>0) setWantOrder(id); };
    navigator.serviceWorker.addEventListener('message',heard); return () => navigator.serviceWorker.removeEventListener('message',heard);
  },[]);
  useEffect(() => {
    if(!wantOrder || !sessionRead || pending) return; const orderId=wantOrder; setWantOrder(0); setSelected(null);
    if(customer) void openNotice({id:0,kind:'order_confirmed',title:'',orderId,caseId:null,read:true} as ServerNotice); else { go('orders'); setToast({message:t('Buyurtmani koʻrish uchun hisobingizga kiring')}); }
  },[wantOrder,sessionRead,pending,customer]);
  useEffect(() => { if(webPush && customer) void refreshWebPush(api); },[webPush,customer?.id]);
  const webPushCard = webPush ? <WebPushCard key={customer?.id||0} api={api} signedIn={!!customer} onSignIn={() => { setNoticeOpen(false); go('profile'); setAuthSheet('login'); }} /> : null;
  // Remember a search once results arrived for it (not every keystroke).
  useEffect(() => { const q = search.trim(); if(q.length<2 || loading || error) return; const timer = setTimeout(() => setHistory(rememberSearch(storage,q)),2000); return () => clearTimeout(timer); },[search,loading,error]);
  // Incremental loading: the next page loads when the end of the list scrolls into view (button stays as fallback).
  const moreRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { const el = moreRef.current; if(!el || !('IntersectionObserver' in window)) return; const io = new IntersectionObserver(entries => { if(entries.some(e => e.isIntersecting) && !loading) void load(page+1,true); },{rootMargin:'400px'}); io.observe(el); return () => io.disconnect(); },[page,loading,load,products.length,total]);
  const hideToast = useCallback(() => setToast(null),[]);
  const locateUser = () => setAddressSheet({for:'home',locate:!addresses.current});
  const confirmAddress = (a:SavedAddress) => {
    addresses.save(a);
    setProfile(old => ({...old,address:a.text}));
    setDeliveryDetails(a.details);
    if(hasPoint(a)) setUserLocation({lat:a.lat,lng:a.lng,accuracy:a.accuracy,address:a.text,source:a.source==='gps' ? 'gps' : 'manual',at:Date.now()});
    else setUserLocation(null);
    setAddressSheet(null); setToast({message:t('Manzil saqlandi')});
  };
  /** Checkout uses the address the customer confirmed earlier — never a raw, unconfirmed GPS fix. */
  const openCheckout = () => { geo.begin(); setToast(null); setCheckoutError(''); if(dropoff && !deliveryDetails) setDeliveryDetails(dropoff.details); if(dropoff?.text && profile.address.trim().length<5) setProfile(old => ({...old,address:dropoff.text})); setCheckout(true); };
  const bannerAction = (target:string) => {
    track('banner_click');
    if(target==='store') setStoreOpen(true);
    else if(target==='catalog') go('catalog');
    else if(target.startsWith('category:')) { setCategory(target.slice(9)); go('catalog'); }
    else if(target.startsWith('product:')) void openSlug(target.slice(8));
  };
  const payOnline = async (order:OrderView) => { track('button_click',{target:'pay_online'}); setPaying(order.id); try { const r=await api<{url:string}>(`/orders/${order.id}/payment/link`,{headers:orderHeaders(order.id)}); openExternal(r.url); setToast({message:t('Toʻlov sahifasi ochildi. Toʻlovdan soʻng shu yerga qayting.')}); } catch(e) { setOrderError(friendlyError(e)); } finally { setPaying(0); } };
  const claimTransfer = async (order:OrderView) => { setPaying(order.id); try { await api(`/orders/${order.id}/payment/claim`,{method:'POST',headers:orderHeaders(order.id)}); setToast({message:t('Doʻkon toʻlovni tekshiradi')}); await refreshOrders(true); } catch(e) { setOrderError(friendlyError(e)); } finally { setPaying(0); } };
  const share = (product:Product) => { track('button_click',{target:'share'}); const text=t('Fayz Market: {0} — {1}/p/{2}', product.name, API, product.slug); if(window.FayzNative) window.FayzNative.share(text); else navigator.share?.({text}).catch(() => navigator.clipboard?.writeText(text)); };

  const card = (p:Product, rail=false) => <ProductCard key={p.id} product={p} rail={rail} inCart={inCartOf(p.id)} onOpen={() => openProduct(p)} onAdd={() => addToCart(p)} fav={isFav(p.id)} onFav={() => toggleFav(p)} />;
  const errorState = error && <div className="state-card" role="alert">
    <div className="empty-icon"><Icon name={offline?'wifiOff':'alert'} size={30} stroke={1.6} /></div>
    <h2 className="t-h2">{offline?t('Aloqa yoʻq'):t('Maʼlumot yuklanmadi')}</h2><p className="t-body t-muted">{error}</p>
    <div className="state-actions"><button className="btn btn-primary" onClick={() => load()}><Icon name="refresh" size={18} />{t('Qayta urinish')}</button>{debug && <button className="btn btn-secondary" onClick={openApiSettings}><Icon name="server" size={18} />{t('Server manzili')}</button>}</div>
  </div>;
  const productGrid = <>
    {errorState}
    {!error && <div className="grid" aria-busy={loading}>{products.map(p => card(p))}{loading && !products.length && Array.from({length:6},(_,i) => <ProductSkeleton key={i} />)}</div>}
    {!loading && !error && !products.length && <EmptyState icon="search" title={t('Mahsulot topilmadi')} text={search||category||activeFilterCount(filters)?t('Boshqa soʻz bilan qidirib koʻring yoki filtrni tozalang.'):t('Katalog hozircha boʻsh.')} action={smart && search.trim() && filtered ? <button className="btn btn-secondary" onClick={clearFilters}>{t('Filtrlarni tozalash')}</button> : (search||category||activeFilterCount(filters)) ? <button className="btn btn-secondary" onClick={clearAll}>{smart && !filtered ? t('Qidiruvni tozalash') : t('Filtrni tozalash')}</button> : undefined} />}
    {products.length<total && !error && !cachedAt && <button ref={moreRef} className="btn btn-secondary btn-block load-more" onClick={() => load(page+1,true)} disabled={loading}>{loading ? <><span className="spinner" />{t('Yuklanmoqda...')}</> : t('Yana koʻrish')}</button>}
  </>;
  const profileFields = (inSheet:boolean, withAddress=true) => <>
    <Field label={t('Ism')} error={inSheet && attempted && nameInvalid ? t('Ismingizni kiriting (kamida 2 ta harf)') : undefined}><input className="input" value={profile.customerName} onChange={e => setProfile({...profile,customerName:e.target.value})} onFocus={revealOnFocus} autoComplete="name" enterKeyHint="next" placeholder={t('Ismingiz')} aria-invalid={inSheet && attempted && nameInvalid} /></Field>
    <Field label={t('Telefon')} error={inSheet && attempted && phoneInvalid ? t('Raqamni +998 va 9 ta raqam bilan kiriting') : undefined} hint={t('Masalan: +998901234567')}><input className="input num" type="tel" inputMode="tel" value={profile.phone} onChange={e => setProfile({...profile,phone:e.target.value})} onFocus={revealOnFocus} placeholder="+998901234567" autoComplete="tel" enterKeyHint="next" aria-invalid={inSheet && attempted && phoneInvalid} /></Field>
    {withAddress && inSheet && <Field label={t('Yetkazib berish manzili')} error={inSheet && attempted && addressInvalid ? t('Manzilni toʻliq kiriting') : undefined}><textarea ref={writtenAddress} className="input" value={profile.address} onChange={e => setProfile({...profile,address:e.target.value})} onFocus={e => { geo.cancel(); revealOnFocus(e); }} autoComplete="street-address" placeholder={t('Shahar, tuman, koʻcha, uy')} aria-invalid={inSheet && attempted && addressInvalid} /></Field>}
  </>;

  let screen;
  if (selected) {
    screen = <ProductDetail api={api} product={selected} inCart={inCartOf} cartQty={key => cart[key]||0} onAdd={(p,v,n) => addToCart(p,v,n)} onBack={closeProduct} onShare={share} onOpen={openProduct} onQuickAdd={p => addToCart(p)} fav={isFav(selected.id)} onFav={() => toggleFav(selected)} />;
  } else if (tab==='home') {
    screen = <div className="screen">
      {maintenance && <div className="banner banner-warning" role="status"><Icon name="alert" size={20} /><div>{maintenance}</div></div>}
      {storefront?.texts?.home_notice && <div className="banner banner-info" role="status"><Icon name="bell" size={20} /><div>{storefront.texts.home_notice}</div></div>}
      {(offline && cachedAt) || !online ? <OfflineBar cachedAt={cachedAt || undefined} /> : null}
      {activeOrders.slice(0,2).map(order => <button key={'a'+order.id} type="button" className="active-order" onClick={() => { go('orders'); setOrderOpen(order.id); }}><Icon name="truck" size={22} /><span><span className="t-caption">{t('Faol buyurtma')} · <span className="num">{order.orderNumber}</span></span><strong>{order.fulfillment==='pickup' ? pickupNames[order.status]||order.status : stageNames[order.stage]||order.status}</strong></span><Icon name="chevron" size={18} /></button>)}
      {awaiting.map(order => <ConfirmDelivery key={order.id} compact busy={orderBusy===order.id} onConfirm={() => confirmOrder(order)} onDispute={reason => disputeOrder(order,reason)} />)}
      <h1 className="t-h1 home-title">{t('Xush kelibsiz!')}</h1>
      <div className="home-top">
        <button className="search-trigger" onClick={openSearch}><Icon name="search" size={20} /><span>{t('Mahsulot qidirish')}</span></button>
        <LocationStrip storefront={storefront} user={userLocation} address={hasPoint(addresses.current) || addresses.current?.confirmed ? addresses.current.text : undefined} locating={locating} onStore={() => setStoreOpen(true)} onUser={locateUser} />
      </div>
      <BannerCarousel banners={storefront?.banners || []} fallback={storefront?.defaultBanner || {title:settings.banner_title||t('Fayz Market'),subtitle:settings.banner_subtitle||t('Siz uchun aksessuarlar')}} onCta={bannerAction} dark={dark} />
      {categories.length>0 && <section className="block"><SectionHeader title={t('Kategoriyalar')} /><div className="rail cats">{categories.map(c => <button key={c.id} className="cat-tile" onClick={() => { setCategory(c.slug); go('catalog'); }}><span className="cat-initial" aria-hidden="true">{c.name.slice(0,1)}</span><span>{c.name}</span></button>)}</div></section>}
      {promoted.length>0 && <section className="block promoted"><SectionHeader title={t('Aksiyadagi mahsulotlar')} action={<button className="link-btn" onClick={() => { setFilters({...NO_FILTERS,promo:true}); go('catalog'); }}>{t('Barchasi')}<Icon name="chevron" size={16} /></button>} /><div className="rail products-rail">{promoted.map(p => card(p,true))}</div></section>}
      {featured.length>0 && <section className="block"><SectionHeader title={t('Tanlangan mahsulotlar')} /><div className="rail products-rail">{featured.map(p => card(p,true))}</div></section>}
      <section className="block"><SectionHeader title={category ? (categories.find(c => c.slug===category)?.name || t('Mahsulotlar')) : t('Barcha mahsulotlar')} action={<button className="link-btn" onClick={() => go('catalog')}>{t('Katalog')}<Icon name="chevron" size={16} /></button>} />{productGrid}</section>
    </div>;
  } else if (tab==='catalog') {
    screen = <div className="screen">
      <div className={`catalog-tools${smart && searchFocus && (suggestions.length>0 || (!search.trim() && history.length>0)) ? ' searching' : ''}`}>
        <div className="page-title"><h1 className="t-h1">{t('Katalog')}</h1><p className="t-caption">{t('Doʻkonda mavjud mahsulotlar')}</p></div>
        <label className="search-field"><Icon name="search" size={20} /><span className="visually-hidden">{t('Mahsulot qidirish')}</span><input ref={searchRef} type="search" value={search} onChange={e => setSearch(e.target.value)} onFocus={() => setSearchFocus(true)} onBlur={() => setTimeout(() => setSearchFocus(false),150)} onKeyDown={e => { if(e.key==='Enter') pickSearch(search); }} placeholder={t('Mahsulot qidirish')} enterKeyHint="search" autoComplete="off" />{search && <button className="icon-btn" onClick={() => setSearch('')} aria-label={t('Qidiruvni tozalash')}><Icon name="close" size={18} /></button>}</label>
        <div className="rail chips" role="group" aria-label={t('Kategoriya')}><button className={`chip${!category?' active':''}`} aria-pressed={!category} onClick={() => setCategory('')}>{t('Barchasi')}</button>{commerce?.promotions && <button className={`chip${filters.promo?' active':''}`} aria-pressed={!!filters.promo} onClick={() => setFilters(f => ({...f,promo:!f.promo}))}>{t('Aksiyada')}</button>}{categories.map(c => <button key={c.id} className={`chip${category===c.slug?' active':''}`} aria-pressed={category===c.slug} onClick={() => setCategory(c.slug)}>{c.name}</button>)}</div>
        {searchFocus && <SearchPanel history={search.trim() ? [] : history} suggestions={suggestions} onPick={pickSearch} onClearHistory={() => setHistory(clearHistory(storage))} />}
        <CatalogToolbar total={total} loading={loading} sort={sortBy} filters={filters} onSort={() => setSortOpen(true)} onFilters={() => setFilterOpen(true)} />
        <ActiveFilters category={category} categoryName={categories.find(c => c.slug===category)?.name} search={search} filters={filters} onClearCategory={() => setCategory('')} onClearSearch={() => setSearch('')} onChange={setFilters} onClearAll={clearAll} onClearFilters={smart ? clearFilters : undefined} />
        {approx && !loading && products.length>0 && <p className="t-caption approx-note" role="status">{t('«{0}» aynan topilmadi. Yaqin mahsulotlar koʻrsatilmoqda.', answered)}</p>}
      </div>
      {productGrid}
    </div>;
  } else if (tab==='cart') {
    screen = <div className="screen">
      <header className="page-head"><div className="page-title"><h1 className="t-h1">{t('Savat')}</h1><p className="t-caption num">{cartItems.length>0 ? t('{0} dona mahsulot', cartCount) : t('Savat boʻsh')}</p></div><span className="page-icon" aria-hidden="true"><Icon name="bag" size={22} /></span></header>
      {cartNotice && <div className="banner banner-warning" role="alert"><Icon name="alert" size={20} /><div>{cartNotice}</div></div>}
      {cartItems.length ? <>
        <div className="cart-list">{cartItems.map(({key,product,variant,quantity:count,price,compare,stock,image}) => <div className="cart-row" key={key}>
          <button className="cart-thumb" onClick={() => openProduct(product)} aria-label={product.name}><ProductImage src={image} /></button>
          <div className="cart-info"><span className="cart-name">{product.name}</span>{variant && <span className="cart-variant">{variant.label}</span>}<span className="t-caption num">{money(price)} {" "}{t('/ dona')}{discountPercent(price,compare) ? <>{' '}<s className="old-price">{money(compare)}</s></> : null}</span>
            <div className="cart-bottom"><div className="stepper" role="group" aria-label={`${product.name}${variant ? ' '+variant.label : ''} miqdori`}><button onClick={() => quantity(product,-1,variant)} aria-label={count===1?t('Savatdan olib tashlash'):t('Kamaytirish')}><Icon name={count===1?'trash':'minus'} size={17} /></button><b className="num" aria-live="polite">{count}</b><button onClick={() => quantity(product,1,variant)} disabled={count>=stock} aria-label={t('Koʻpaytirish')}><Icon name="plus" size={17} /></button></div><strong className="num">{quoted(product.id,variant?.id)!==null ? <><s className="old-price">{money(price*count)}</s> {money(quoted(product.id,variant?.id)!)}</> : money(price*count)}</strong></div>
          </div>
        </div>)}
          {quote.quote?.lines.filter(l => l.gift).map((l,i) => <div className="cart-row gift-row" key={'g'+i}><span className="gift-ico" aria-hidden="true"><Icon name="star" size={24} /></span><div className="cart-info"><span className="cart-name">{l.name}</span><span className="badge badge-ok">{t('Sovgʻa')} × {l.quantity}</span></div></div>)}</div>
        {quote.active && <section className="panel commerce-panel">{commerce?.promotions && <PromoCodeField state={quote} />}{commerce?.loyalty && <BonusField state={quote} />}</section>}
        {quote.active ? <div className="summary"><QuoteSummary state={quote} compare={cartDiscount} pickup={pickup} />{settings.delivery_info && <div className="t-caption summary-note"><Icon name="truck" size={16} />{settings.delivery_info}</div>}</div> : <div className="summary"><div><span>{t('Mahsulotlar ({0} dona)', cartCount)}</span><span className="num">{money(cartTotal+cartDiscount)}</span></div>{cartDiscount>0 && <div className="discount-line"><span>{t('Chegirma')}</span><span className="num">−{money(cartDiscount)}</span></div>}<div><span>{t('Yetkazib berish (kuryer)')}</span><span className="num">{feeText(false)}</span></div>{feeRule.mode==='fixed' && feeRule.freeFrom>0 && feeFor(false)>0 && <div className="t-caption summary-note"><Icon name="truck" size={16} /><span><span className="num">{money(feeRule.freeFrom)}</span> {" "}{t('dan oshsa — yetkazib berish bepul')}</span></div>}{feePending(false) && <div className="t-caption summary-note"><Icon name="truck" size={16} /><span>{t('Kuryer narxini doʻkon tasdiqlaydi')}{pickupOffered ? t('; olib ketishda qoʻshilmaydi') : ''}.</span></div>}{settings.delivery_info && <div className="t-caption summary-note"><Icon name="truck" size={16} />{settings.delivery_info}</div>}<div className="summary-total"><span>{t('Jami')}</span><strong className="num">{money(cartTotal+feeFor(false))}{feePending(false) ? <small> {" "}{t('+ yetkazish')}</small> : null}</strong></div></div>}
        <div className="action-bar"><div className="action-meta"><span className="t-caption">{t('Jami')}</span><strong className="num">{quote.active ? (quote.quote ? money(quote.quote.total) : '…') : money(cartTotal+feeFor(false))}</strong></div><button className="btn btn-primary btn-lg" onClick={openCheckout} disabled={quote.active && !quote.ready}>{t('Buyurtma berish')}</button></div>
      </> : <EmptyState icon="bag" title={t('Savat boʻsh')} text={t('Yoqqan mahsulotni savatga qoʻshing — u shu yerda saqlanadi.')} action={<button className="btn btn-primary" onClick={() => go('catalog')}>{t('Katalogga oʻtish')}</button>} />}
    </div>;
  } else if (tab==='orders') {
    screen = <div className="screen">
      <header className="page-head row"><div className="page-title"><h1 className="t-h1">{t('Buyurtmalarim')}</h1><p className="t-caption">{t('Faol · Tarix')}</p></div><button className="icon-btn filled" onClick={() => refreshOrders()} disabled={ordersLoading} aria-label={t('Yangilash')}><span className={ordersLoading?'spin-icon':''}><Icon name="refresh" size={20} /></span></button></header>
      {confirmation && <div className="banner banner-success" role="status"><Icon name="check" size={20} stroke={2.2} /><div><strong>{t('Buyurtma qabul qilindi')}</strong>{t('Raqami:')}{" "}<span className="num">{confirmation}</span>{t('. Holati va toʻlovini shu yerda kuzatishingiz mumkin.')}</div></div>}
      {orderError && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{orderError}<br /><button className="btn btn-sm btn-secondary" onClick={() => refreshOrders()}>{t('Qayta urinish')}</button></div></div>}
      {!orderList.length && <EmptyState icon="receipt" title={t('Hali buyurtma yoʻq')} text={t('Birinchi buyurtmangizni bering — holati shu yerda koʻrinadi.')} action={<button className="btn btn-primary" onClick={() => go('catalog')}>{t('Katalogga oʻtish')}</button>} />}
      {!centreOn && <NoticeList notices={notices} onOpen={id => setOrderOpen(id)} />}
      <div className="order-list">{orderList.map(({id,order,saved}) => { const stage=order?.stage||order?.status; const trackable=order && ['assigned','courier_accepted','picked_up','on_the_way','arrived','delivered_pending_confirmation','disputed'].includes(order.stage); const reviewable=order && order.canReview && (order.items.some(i => !order.reviewed.products.includes(i.productId)) || (order.reviewed.courierRatable && !order.reviewed.courier)); return <article className="order-card" key={id} onClick={e => { if(order && !(e.target as HTMLElement).closest('button,a,textarea,input')) setOrderOpen(id); }}>
        <div className="order-top"><div><span className="t-caption">{t('Buyurtma')}{order?.fulfillment==='pickup' ? t(' · olib ketish') : ''}</span><strong className="num order-no">{order?.orderNumber||saved?.orderNumber}</strong></div>{order && stage ? <span className={`badge badge-${order.fulfillment==='pickup' ? (order.status==='shipped' ? 'confirmed' : order.status) : stageBadge[stage]||order.status}`}>{order.fulfillment==='pickup' ? pickupNames[order.status]||order.status : stageNames[stage]||statusNames[order.status]||order.status}</span> : orderError && !ordersLoading ? <span className="t-caption">{t('Yuklanmadi')}</span> : <span className="skeleton" style={{width:84,height:24,borderRadius:99}} />}</div>
        {order ? <>
          <span className="t-caption">{formatDateTime(order.createdAt)}</span>
          <ul className="order-items">{order.items.map((item,i) => <li key={i}><span>{item.name}{order.pricing?.lines[i]?.gift ? ` · ${t('Sovgʻa')}` : ''}</span><span className="num">× {item.quantity}</span></li>)}</ul>
          <OrderDiscounts order={order} />
          {!!order.deliveryFee && <div className="order-fee"><span>{t('Yetkazib berish')}</span><span className="num">{money(order.deliveryFee)}</span></div>}
          {order.deliveryFeePending && order.status!=='cancelled' && <div className="order-fee"><span>{t('Yetkazib berish')}</span><span className="badge plain badge-new">{t('Doʻkon aniqlaydi')}</span></div>}
          <div className="order-total"><span>{t('Jami')}</span><strong className="num">{money(order.total)}</strong></div>
          {order.payment && <div className="order-pay">
            <div className="pay-line"><span className="t-caption"><Icon name={paymentIcons[order.payment.method]||'wallet'} size={15} /> {paymentMethodNames[order.payment.method]||order.payment.method}</span><span className={`badge plain badge-${paymentStatusBadge[order.payment.status]||'new'}`}>{paymentStatusNames[order.payment.status]||order.payment.status}</span></div>
            {order.reservedUntil && <p className="t-caption">{t('Mahsulot {0} gacha siz uchun band qilingan. Shu vaqtgacha toʻlanmasa yoki tasdiqlanmasa, buyurtma bekor boʻladi.', formatTashkent(new Date(order.reservedUntil)))}</p>}
            {order.payment.note && <p className="t-caption">{t('Sabab:')}{" "}{order.payment.note}</p>}
            {order.payment.bankTransferDetails && <><p className="t-caption">{t('Quyidagi rekvizitlarga')}{" "}<b className="num">{money(order.total)}</b> {" "}{t('oʻtkazing, izohga buyurtma raqamini yozing:')}</p><div className="pay-details">{order.payment.bankTransferDetails}</div></>}
            {order.payment.canClaimTransfer && <button className="btn btn-sm btn-secondary" disabled={paying===order.id} onClick={() => claimTransfer(order)}><Icon name="check" size={16} />{t('Pulni oʻtkazdim')}</button>}
            {order.payment.canPayOnline && <button className="btn btn-sm btn-primary" disabled={paying===order.id} onClick={() => payOnline(order)}>{paying===order.id ? <span className="spinner" /> : <Icon name="wallet" size={16} />}{order.payment.status==='verifying' ? t('Toʻlov sahifasini qayta ochish') : t('{0} orqali toʻlash', paymentMethodNames[order.payment.method])}</button>}
          </div>}
          {order.canConfirm && <ConfirmDelivery busy={orderBusy===order.id} onConfirm={() => confirmOrder(order)} onDispute={reason => disputeOrder(order,reason)} />}
          {order.stage==='disputed' && <div className="banner banner-warning"><Icon name="alert" size={20} /><div>{t('Xabaringiz doʻkonga yuborildi. Administrator tekshirib, siz bilan bogʻlanadi.')}</div></div>}
          {(trackable || reviewable) && <div className="order-actions">
            {trackable && <button className="btn btn-sm btn-secondary" onClick={() => setTracking(order)}><Icon name="map" size={16} />{t('Kuzatish')}</button>}
            {reviewable && <button className="btn btn-sm btn-primary" onClick={() => setReviewing(order)}><Icon name="star" size={16} />{t('Baholash')}</button>}
          </div>}
        </> : !orderError && <div aria-hidden="true"><div className="skeleton" style={{height:12,width:'40%',marginTop:4}} /><div className="skeleton" style={{height:12,width:'75%',marginTop:14}} /></div>}
      </article>; })}</div>
    </div>;
  } else {
    screen = <div className="screen">
      <header className="page-head"><div className="page-title"><h1 className="t-h1">{t('Profil')}</h1><p className="t-caption">{t('Hisob va sozlamalar')}</p></div><span className="page-icon" aria-hidden="true"><Icon name="user" size={22} /></span></header>
      {/* Profil (mockup customer 17): one list; each row opens its screen. Nothing from the former panels is removed. */}
      <section className="row-cards">
        <Row icon="heart" title={t('Sevimlilar')} caption={favorites.length ? t('{0} ta mahsulot', favorites.length) : t('Saqlangan mahsulotlar')} onClick={() => setFavOpen(true)} />
        {commerce?.loyalty && customer && <Row icon="star" title={t('Bonus ballar')} caption={t('Balans, daraja va tarix')} onClick={() => setLoyaltyOpen(true)} />}
        <Row icon="pin" title={t('Manzillarim')} caption={addresses.list.length ? t('Saqlangan manzillar: {0} ta', addresses.list.length) : t('Saqlangan manzillar')} onClick={() => setAddressSheet({for:'profile'})} />
        <Row icon="palette" title={t('Til va koʻrinish')} caption={`${LANGS.find(l => l.code===lang())?.label} · ${themes[theme]?.label || ''}`} onClick={() => setLookOpen(true)} />
        <Row icon="bell" title={t('Bildirishnomalar')} caption={centreOn ? (centre.unread ? t('{0} ta oʻqilmagan', centre.unread>99 ? '99+' : centre.unread) : t('Hammasi oʻqilgan')) : t('Qurilmadagi tarix')} onClick={() => setNoticeOpen(true)} />
        {chatOn && <Row icon="mail" title={t('Murojaatlar')} caption={t('Doʻkonga savol va javoblar')} onClick={() => setCaseTarget({})} />}
        {storefront?.features?.crm && customer && <Row icon="send" title={t('Reklama xabarlari')} caption={t('Aksiya va yangiliklar: rozilik va bekor qilish')} onClick={() => setMarketingOpen(true)} />}
        {storefront?.maps?.engine==='fayz' && storefront.maps.offline && <Row icon="map" title={t('Oflayn xarita')} caption={t('Hudud xaritasini qurilmaga yuklash')} onClick={() => setOfflineMapsOpen(true)} />}
        {hasAbout(storefront?.about) && <Row icon="store" title={t('Biz haqimizda')} caption={t('Kompaniya, ijtimoiy tarmoqlar, aloqa')} onClick={() => setAboutOpen(true)} />}
        {storefront?.store.configured && <Row icon="directions" title={t('Doʻkon')} caption={storefront.store.address||storefront.store.name} onClick={() => setStoreOpen(true)} />}
        <Row icon="lock" title={t('Maxfiylik')} caption={t('Maxfiylik siyosati, statistika va hisob')} onClick={() => setPrivacyOpen(true)} />
      </section>
      {accountError && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{accountError}</div></div>}
      {pending && !customer && <div className="banner banner-info" role="status"><Icon name="refresh" size={20} /><div>{t('Hisobingiz saqlangan. Aloqa qaytganda oʻzi ochiladi.')}</div></div>}
      {customer ? <section className="panel account-panel">
        <div className="account-row"><span className="avatar" aria-hidden="true">{(customer.name||'?').slice(0,1).toUpperCase()}</span><div><strong>{customer.name||t('Mijoz')}</strong><span className="t-caption num">{customer.phone ? <>{customer.phone}{customer.phoneVerified && <span className="verified"><Icon name="shield" size={13} />{t('tasdiqlangan')}</span>}</> : t('Telefon tasdiqlanmagan')}</span>{customer.telegram && <span className="t-caption">{t('Telegram')}{customer.telegram.username ? ` · @${customer.telegram.username}` : ''}</span>}{customer.email && <span className="t-caption">{customer.email}</span>}</div></div>
        <div className="info-rows">
          {!customer.phoneVerified && authConfig?.phone.enabled && <button className="info-row as-btn" onClick={() => setLinkPhone(true)}><Icon name="phone" size={20} /><div><span>{t('Telefonni tasdiqlash')}</span><span className="t-caption">{t('SMS kod bilan')}</span></div><Icon name="chevron" size={18} /></button>}
          {!customer.telegram && authConfig?.telegram.enabled && <button className="info-row as-btn" onClick={() => authConfig && startTelegram('link',authConfig)}><Icon name="send" size={20} /><div><span>{t('Telegramni bogʻlash')}</span><span className="t-caption">{t('Keyingi safar Telegram orqali kirish')}</span></div><Icon name="chevron" size={18} /></button>}
          {bio==='available' && <label className="info-row as-btn toggle-row"><Icon name="fingerprint" size={20} /><div><span>{t('Barmoq izi bilan kirish')}</span><span className="t-caption">{t('Sessiya telefon xavfsiz xotirasida shifrlanadi')}</span></div><input type="checkbox" checked={localStorage.getItem(BIO_FLAG)==='1'} onChange={toggleBiometric} /></label>}
          {bio==='none' && <div className="info-row"><Icon name="fingerprint" size={20} /><div><span>{t('Barmoq izi')}</span><span className="t-caption">{t('Telefon sozlamalarida barmoq izini qoʻshing')}</span></div></div>}
          <button className="info-row as-btn" onClick={signOut}><Icon name="logout" size={20} /><div><span>{t('Chiqish')}</span></div><Icon name="chevron" size={18} /></button>
          <button className="info-row as-btn danger-row" onClick={() => setDeleteAsk(true)}><Icon name="trash" size={20} /><div><span>{t('Hisobni oʻchirish')}</span></div><Icon name="chevron" size={18} /></button>
        </div>
        {deleteAsk && <div className="banner banner-error" role="alertdialog" aria-label={t('Hisobni oʻchirish')}><Icon name="alert" size={20} /><div><strong>{t('Hisob butunlay oʻchiriladi')}</strong><p className="t-caption">{t('Ism, telefon, email va kirish maʼlumotlari oʻchiriladi. Buyurtmalar tarixi doʻkonda hisob-kitob uchun saqlanadi.')}</p><div className="cta-row"><button className="btn btn-danger" disabled={deleting} onClick={deleteAccount}>{deleting ? t('Oʻchirilmoqda…') : t('Ha, oʻchirish')}</button><button className="btn btn-secondary" onClick={() => setDeleteAsk(false)}>{t('Bekor qilish')}</button></div></div></div>}
      </section> : <section className="panel account-cta">
        <div className="account-row"><span className="empty-icon small"><Icon name="user" size={24} /></span><div><strong>{t('Hisobingizga kiring')}</strong><span className="t-caption">{authConfig?.phone.enabled || authConfig?.email?.enabled || authConfig?.telegram.enabled ? t('Buyurtmalaringiz barcha qurilmalarda saqlanadi, yetkazilgandan keyin baho qoldirasiz.') : t('Hisobsiz ham buyurtma berishingiz mumkin.')}</span></div></div>
        {authConfig?.phone.enabled && authConfig.phone.codeLogin ? <div className="cta-stack"><button className="btn btn-primary btn-lg btn-block" onClick={() => setQuickLogin(true)}><Icon name="phone" size={20} />{t('Telefon raqam bilan kirish')}</button><button className="btn btn-secondary btn-block" onClick={() => setAuthSheet('login')}>{t('Boshqa usullar: parol, email')}</button></div>
          : <div className="cta-row"><button className="btn btn-primary" onClick={() => setAuthSheet('login')}>{authConfig?.email?.enabled ? t('Email orqali kirish') : t('Parol bilan kirish')}</button>{(authConfig?.phone.enabled || authConfig?.email?.enabled) && <button className="btn btn-secondary" onClick={() => setAuthSheet('register')}>{t('Roʻyxatdan oʻtish')}</button>}</div>}
        {authConfig?.telegram.enabled && <button className="btn btn-telegram btn-block" onClick={() => authConfig && startTelegram('login',authConfig)}><Icon name="send" size={18} />{t('Telegram orqali kirish')}</button>}
        {(authConfig?.phone.enabled || authConfig?.email?.enabled || authConfig?.telegram.enabled) && <p className="t-caption">{t('Hisobsiz ham buyurtma berishingiz mumkin.')}</p>}
      </section>}
      {(profile.customerName.trim() || profile.phone.length>4) && <div className="profile-card"><div className="avatar" aria-hidden="true">{profile.customerName.trim() ? profile.customerName.trim().slice(0,1).toUpperCase() : <Icon name="user" size={26} />}</div><div><strong>{profile.customerName.trim() || t('Ismingizni kiriting')}</strong><span className="t-caption num">{profile.phone.length>4 ? profile.phone : t('Telefon raqami kiritilmagan')}</span></div></div>}
      <section className="panel"><SectionHeader title={t('Yetkazib berish maʼlumotlari')} /><p className="t-caption panel-note">{t('Maʼlumotlar faqat shu telefonda saqlanadi va buyurtma berishda avtomatik toʻldiriladi.')}</p><div className="form-stack">{profileFields(false)}
        <div className="field"><span className="field-label">{t('Manzil')}</span>{dropoff ? <div className="loc-summary"><Icon name={hasPoint(dropoff) ? 'pin' : 'home'} size={20} /><div><strong>{addressTitle(dropoff)}</strong><span className="t-caption">{dropoff.details || (hasPoint(dropoff) ? t('Xaritada belgilangan') : t('Faqat matn'))}</span></div><button className="link-btn" onClick={() => setAddressSheet({for:'profile'})}>{t('Oʻzgartirish')}</button></div>
          : <div className="loc-choice"><button className="btn btn-secondary btn-block loc-btn" onClick={() => setAddressSheet({for:'profile',locate:true})}><Icon name="target" size={20} />{t('Joylashuvimni aniqlash (GPS)')}</button><button className="btn btn-quiet btn-block loc-btn" onClick={() => setAddressSheet({for:'profile'})}><Icon name="map" size={20} />{t('Xaritada tanlash yoki yozish')}</button></div>}
          {addresses.list.length>1 && <span className="field-hint">{t('Saqlangan manzillar: {0} ta — «Oʻzgartirish» orqali tanlang', addresses.list.length)}</span>}</div>
      </div></section>
      <section className="panel"><SectionHeader title={t('Doʻkon bilan aloqa')} /><div className="info-rows">{settings.contact_phone && <Row icon="phone" title={t('Yordam: doʻkonga qoʻngʻiroq')} caption={settings.contact_phone} onClick={() => openExternal(`tel:${settings.contact_phone.replace(/[^+\d]/g,'')}`)} />}{storefront?.store.configured && <button className="info-row as-btn" onClick={() => setStoreOpen(true)}><Icon name="store" size={20} /><div><span className="t-caption">{t('Doʻkon manzili')}</span><span>{storefront.store.address||storefront.store.name}</span></div><Icon name="chevron" size={18} /></button>}<div className="info-row"><Icon name="phone" size={20} /><div><span className="t-caption">{t('Telefon')}</span><span className="num">{settings.contact_phone||t('Aloqa raqami kiritilmagan')}</span></div></div>{settings.delivery_info && <div className="info-row"><Icon name="truck" size={20} /><div><span className="t-caption">{t('Yetkazib berish')}</span><span>{settings.delivery_info}</span></div></div>}</div></section>
      {debug && <section className="panel"><SectionHeader title={t('Texnik sozlamalar')} /><p className="t-caption panel-note">{t('Faqat sinov (debug) ilovasida koʻrinadi.')}</p><div className="info-rows"><button className="info-row as-btn" onClick={openApiSettings}><Icon name="server" size={20} /><div><span>{t('Server (API) manzili')}</span><span className="t-caption">{t('Server manzilini oʻzgartirish')}</span></div><Icon name="chevron" size={18} /></button><button className="info-row as-btn" onClick={nativeReload}><Icon name="refresh" size={20} /><div><span>{t('Ilovani qayta yuklash')}</span><span className="t-caption">{t('Serverdan maʼlumotlarni qaytadan olish')}</span></div><Icon name="chevron" size={18} /></button></div></section>}
      <p className="t-caption app-version">{t('Fayz Market V2 · versiya')}{" "}{import.meta.env.VITE_APP_VERSION}</p>
    </div>;
  }

  const navItems: [Tab,string,'home'|'grid'|'bag'|'receipt'|'user'][] = [['home',t('Bosh sahifa'),'home'],['catalog',t('Katalog'),'grid'],['cart',t('Savat'),'bag'],['orders',t('Buyurtmalar'),'receipt'],['profile',t('Profil'),'user']];
  const showHeader = !selected; // glass header card on every main screen (mockups customer 01–25)
  return <div className={`app${selected||(tab==='cart'&&cartItems.length)?' has-action':''}`}>
    {showHeader && <header className="app-header glass"><div className="brand"><BrandMark size={40} brand={brand} dark={dark} /><div><strong>{brand.name}</strong><span>{brand.tagline || storefront?.store.address || t('Fayz Market')}</span></div></div><span className="header-acts">{centreOn && <button type="button" className="icon-btn header-bell" onClick={() => setNoticeOpen(true)} aria-label={centre.unread ? t('Bildirishnomalar, {0} ta oʻqilmagan', centre.unread>99 ? '99+' : centre.unread) : t('Bildirishnomalar')}><Icon name="bell" size={22} />{centre.unread>0 && <span className="tab-badge num" aria-hidden="true">{centre.unread>99 ? '99+' : centre.unread}</span>}</button>}<HintButton hint={t('Doʻkonga yoʻl — xaritada')} hintText={t('Doʻkon manzili va yoʻnalish')} className="icon-btn header-go" onClick={() => setStoreOpen(true)}><Icon name="directions" size={22} /></HintButton><HintButton hint={t('Mahsulot qidirish')} hintText={t('Katalogdan nom boʻyicha qidirish')} className="icon-btn header-search" onClick={openSearch}><Icon name="search" size={22} /></HintButton></span></header>}
    <main key={selected ? 'p'+selected.id : tab} className="main">{screen}</main>
    <nav className="tabbar" aria-label={t('Asosiy menyu')}><div className="tabbar-inner">{navItems.map(([key,label,icon]) => { const current = tab===key && !selected; return <button key={key} className={current?'current':''} aria-current={current?'page':undefined} aria-label={key==='cart' ? t('Savat, {0} ta mahsulot', cartCount) : undefined} onClick={() => go(key)}><span className="tab-icon"><Icon name={icon} size={22} stroke={current?2:1.8} />{key==='cart' && cartCount>0 && <span className="tab-badge num">{cartCount>99?'99+':cartCount}</span>}</span><span className="tab-label">{label}</span></button>; })}</div></nav>
    {checkout && <Sheet title={t('Buyurtmani rasmiylashtirish')} onClose={closeCheckout} footer={<><button className="btn btn-primary btn-lg btn-block" onClick={submit} disabled={submitting || (quote.active && !quote.ready)}>{submitting ? <><span className="spinner" />{t('Yuborilmoqda...')}</> : <>{t('Buyurtmani yuborish')}<span className="btn-total num">{quote.active ? (quote.quote ? `${money(quote.quote.total)}${quote.quote.delivery.pending ? ' +' : ''}` : '…') : `${money(cartTotal+feeFor(pickup))}${feePending(pickup) ? ' +' : ''}`}</span></>}</button><button className="btn btn-quiet btn-block" onClick={closeCheckout} disabled={submitting}>{t('Bekor qilish')}</button></>}>
      <div className="co-summary"><div className="co-items">{cartItems.map(({key,product,variant,quantity:count,price,image}) => <div key={key} className="co-item"><span className="co-thumb"><ProductImage src={image} /></span><span className="co-name"><span className="co-title">{product.name}<span className="t-caption num"> × {count}</span></span>{variant && <span className="co-variant">{variant.label}</span>}</span><span className="num">{money(price*count)}</span></div>)}</div>
        {quote.active ? <QuoteSummary state={quote} compare={cartDiscount} pickup={pickup} /> : <>
        <div className="co-lines"><div><span>{t('Mahsulotlar summasi')}</span><span className="num">{money(cartTotal+cartDiscount)}</span></div>{cartDiscount>0 && <div className="discount-line"><span>{t('Chegirma')}</span><span className="num">−{money(cartDiscount)}</span></div>}<div><span>{pickup ? t('Yetkazish haqi') : t('Kuryer / yetkazish haqi')}</span><span className="num">{feeText(pickup)}</span></div></div>
        <div className="summary-total"><span>{t('Yakuniy jami')}</span><strong className="num">{money(cartTotal+feeFor(pickup))}{feePending(pickup) ? <small> {" "}{t('+ yetkazish')}</small> : null}</strong></div></>}
        {feePending(pickup) && <p className="t-caption">{t('Kuryer narxi tasdiqlangach buyurtmangizda alohida qatorda koʻrinadi.')}</p>}</div>
      {checkoutError && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{checkoutError}</div></div>}
      <div className="form-stack"><h3 className="t-h2">{t('Qabul qilish usuli')}</h3>
        <div className="choice-list fulfil-choices" role="radiogroup" aria-label={t('Qabul qilish usuli')}>
          {pickupOffered && <button type="button" role="radio" aria-checked={pickup} className="choice" onClick={() => setFulfillment('pickup')}><span className="choice-icon"><Icon name="store" size={20} /></span><span className="choice-body"><strong>{t('Doʻkondan olib ketish')}</strong><span>{t('{0} · yetkazish haqi qoʻshilmaydi', storefront?.store.address || checkoutOptions?.pickupAddress || 'Doʻkon manzili')}</span></span><span className="choice-radio" aria-hidden="true" /></button>}
          <button type="button" role="radio" aria-checked={!pickup} className="choice" onClick={() => setFulfillment('delivery')}><span className="choice-icon"><Icon name="truck" size={20} /></span><span className="choice-body"><strong>{t('Kuryer orqali yetkazish')}</strong><span>{feePending(false) ? t('Kuryer narxi: doʻkon tasdiqlaydi') : feeFor(false) ? t('Kuryer narxi: {0}', money(feeFor(false))) : t('Yetkazish bepul')}</span></span><span className="choice-radio" aria-hidden="true" /></button>
        </div>
      </div>
      {pickup ? <div className="form-stack"><h3 className="t-h2">{t('Olib ketish manzili')}</h3>
        <div className="loc-summary"><Icon name="store" size={20} /><div><strong>{storefront?.store.name||t('Fayz Market')}</strong><span className="t-caption">{checkoutOptions?.pickupAddress||storefront?.store.address}</span></div><button className="link-btn" onClick={() => setStoreOpen(true)}>{t('Xaritada')}</button></div>
        <p className="t-caption">{t('Buyurtma tayyor boʻlganda holati «Olib ketishga tayyor» boʻladi.')}</p>
      </div> : <div className="form-stack"><h3 className="t-h2">{t('Yetkazish manzili')}</h3>
        {addresses.list.length>1 && <div className="rail chips saved-addr" role="radiogroup" aria-label={t('Saqlangan manzillar')}>{addresses.list.slice(0,4).map(a => <button key={a.id} type="button" role="radio" aria-checked={dropoff?.id===a.id} className={`chip${dropoff?.id===a.id?' active':''}`} onClick={() => { geo.cancel(); confirmAddress(a); }}><Icon name={hasPoint(a) ? 'pin' : 'home'} size={16} /><span>{addressTitle(a)}</span></button>)}</div>}
        {dropoff && <><div className="loc-summary"><Icon name={hasPoint(dropoff) ? 'pin' : 'home'} size={20} /><div><strong>{dropoff.text || t('Tanlangan nuqta')}</strong><span className="t-caption num">{hasPoint(dropoff) ? <>{dropoff.source==='gps' ? t('GPS') : t('Xaritada')} · {formatCoords(dropoff)}{dropoff.accuracy ? ` · ±${dropoff.accuracy} m` : ''}</> : t('Xaritada belgilanmagan — kuryer matn boʻyicha topadi')}</span></div><button className="link-btn" onClick={() => setAddressSheet({for:'checkout'})}>{t('Oʻzgartirish')}</button></div><p className="t-caption">{hasPoint(dropoff) ? t('Kuryer shu nuqtaga keladi va yetib kelganda sizga qoʻngʻiroq qiladi.') : t('Aniqroq boʻlishi uchun xaritada belgilashingiz mumkin.')}</p></>
        }
        {!dropoff && !webCheckout && <div className="loc-choice"><button className="btn btn-primary btn-block loc-btn" onClick={() => setAddressSheet({for:'checkout',locate:true})}><Icon name="target" size={20} />{t('Joylashuvimni aniqlash (GPS)')}</button><button className="btn btn-secondary btn-block loc-btn" onClick={() => setAddressSheet({for:'checkout'})}><Icon name="map" size={20} />{t('Xaritada tanlash')}</button><p className="t-caption">{t('GPS nuqtasi siz tasdiqlagandan keyingina yetkazish manzili boʻladi. Manzilni pastda matn bilan ham yozishingiz mumkin.')}</p></div>}
        {webCheckout && !hasPoint(dropoff) && <div className="loc-choice">
          {geo.message && <div className="banner banner-warning" role="alert">{geo.message}</div>}
          {geo.available && <button type="button" className="btn btn-primary btn-block loc-btn" disabled={geo.busy} onClick={geo.locate}><Icon name="target" size={20} />{geo.busy ? t('Aniqlanmoqda...') : t('Joylashuvimni aniqlash')}</button>}
          <button type="button" className="btn btn-secondary btn-block loc-btn" onClick={() => { geo.cancel(); setAddressSheet({for:'checkout'}); }}><Icon name="map" size={20} />{t('Xaritadan tanlash')}</button>
          {!savedAddressReady && <button type="button" className="btn btn-secondary btn-block" onClick={() => { geo.cancel(); writtenAddress.current?.focus(); }}>{t('Manzilni yozish')}</button>}
          <p className="t-caption">{t('Tasdiqlangan nuqta yoki yozilgan manzilning oʻzi yetarli.')}</p>
        </div>}
        <Field label={t('Podyezd, qavat, moʻljal')} hint={t('Ixtiyoriy — kuryerga yordam beradi')}><input className="input" value={deliveryDetails} maxLength={300} onChange={e => setDeliveryDetails(e.target.value)} onFocus={revealOnFocus} placeholder={t('Masalan: 3-podyezd, 5-qavat, doʻkon yonida')} /></Field>
      </div>}
      <div className="form-stack"><h3 className="t-h2">{t('Toʻlov usuli')}</h3>
        <div className="choice-list" role="radiogroup" aria-label={t('Toʻlov usuli')}>{payOptions.filter(o => !(o.online && feePending(pickup))).map(o => <button type="button" key={o.method} role="radio" aria-checked={paymentMethod===o.method} className="choice" onClick={() => setPaymentMethod(o.method)}><span className="choice-icon"><Icon name={paymentIcons[o.method]||'wallet'} size={20} /></span><span className="choice-body"><strong>{o.label}</strong><span>{paymentHints[o.method]?.(pickup)||''}</span></span><span className="choice-radio" aria-hidden="true" /></button>)}</div>
        <p className="t-caption">{t('Buyurtma yuborilgani toʻlov qilingani emas: toʻlov doʻkon yoki toʻlov tizimi tasdiqlagandan keyin «Toʻlandi» boʻladi.')}</p>
      </div>
      <div className="form-stack"><h3 className="t-h2">{t('Qabul qiluvchi')}</h3>{profileFields(true,!pickup && !savedAddressReady)}<Field label={t('Izoh')} hint={t('Ixtiyoriy: qulay vaqt va boshqalar')}><textarea className="input" value={note} onChange={e => setNote(e.target.value)} onFocus={revealOnFocus} /></Field></div>
    </Sheet>}
    {aboutOpen && hasAbout(storefront?.about) && <AboutScreen about={storefront!.about!} brand={brand} dark={dark} offline={!online} version={String(import.meta.env.VITE_APP_VERSION || '')} onClose={() => setAboutOpen(false)} />}
    {marketingOpen && customer && <MarketingSheet api={api} onClose={() => setMarketingOpen(false)} />}
    {loyaltyOpen && <LoyaltySheet api={api} onClose={() => setLoyaltyOpen(false)} />}
    {storeOpen && <StoreScreen api={api} storefront={storefront} user={userLocation} onUser={l => setUserLocation(l as UserLocation|null)} mapsKey={mapsKey} onClose={() => setStoreOpen(false)} />}
    {addressSheet && <AddressSheet apiKey={mapsKey} title={addressSheet.for==='home' ? t('Sizning joylashuvingiz') : addressSheet.for==='checkout' ? t('Yetkazish manzili') : t('Manzilim')} saved={addresses.list} initial={addressSheet.suggestion ? null : addresses.current} suggestion={addressSheet.suggestion} webDelivery={webCheckout && addressSheet.for==='checkout'} autoLocate={addressSheet.locate} onConfirm={confirmAddress} onRemove={addresses.remove} onClose={() => setAddressSheet(null)} area={storefront?.maps?.deliveryAreaKm && storefront.store.lat!=null && storefront.store.lng!=null ? { center: { lat: storefront.store.lat, lng: storefront.store.lng }, km: storefront.maps.deliveryAreaKm } : null} />}
    {quickLogin && <PhoneLoginSheet api={api} config={authConfig} onDone={signIn} onClose={() => setQuickLogin(false)} onOther={() => { setQuickLogin(false); setAuthSheet('login'); }} />}
    {authSheet && <AuthSheet api={api} config={authConfig} initialMode={authSheet} onDone={signIn} onClose={() => setAuthSheet(null)} />}
    {linkPhone && <LinkPhoneSheet api={api} config={authConfig} onClose={() => setLinkPhone(false)} onDone={who => { setCustomer(who); setLinkPhone(false); setToast({message:t('Telefon tasdiqlandi')}); }} />}
    {tracking && <TrackingSheet api={api} order={tracking} headers={orderHeaders(tracking.id)} apiKey={mapsKey} onClose={() => setTracking(null)} onChanged={() => refreshOrders(true)} onDetails={() => { const id = tracking.id; setTracking(null); setOrderOpen(id); }} onConfirm={() => { const o = tracking; setTracking(null); void confirmOrder(o); }} />}
    {reviewing && <ReviewSheet api={api} order={reviewing} headers={orderHeaders(reviewing.id)} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); setToast({message:t('Rahmat! Bahoyingiz saqlandi')}); void refreshOrders(true); }} />}
    {locked && <div className="lock-screen" role="dialog" aria-modal="true" aria-label={t('Ilova qulflangan')}>
      <BrandMark size={72} brand={brand} dark={dark} /><h1 className="t-h1">{brand.name}</h1><p className="t-body t-muted">{t('Hisobingiz barmoq izi bilan himoyalangan')}</p>
      {accountError && <div className="banner banner-error"><Icon name="alert" size={20} /><div>{accountError}</div></div>}
      {/* Once the Keystore key is invalidated the flag is gone: only the password route can work. */}
      {localStorage.getItem(BIO_FLAG)==='1'
        ? <><button className="btn btn-primary btn-lg btn-block" onClick={unlock}><Icon name="fingerprint" size={22} />{t('Barmoq izi bilan ochish')}</button>
          <button className="btn btn-quiet btn-block" onClick={() => { setLocked(false); setAuthSheet('login'); }}>{t('Parol bilan kirish')}</button></>
        : <button className="btn btn-primary btn-lg btn-block" onClick={() => { setLocked(false); setAuthSheet('login'); }}>{t('Parol bilan kirish')}</button>}
      <button className="link-btn" onClick={() => setLocked(false)}>{t('Hisobsiz davom etish')}</button>
    </div>}
    {sortOpen && <SortSheet sort={sortBy} relevance={smart && !!search.trim()} onPick={s => setSort(s==='relevance' || (s==='newest' && !search.trim()) ? 'auto' : s)} onClose={() => setSortOpen(false)} />}
    {filterOpen && <FilterSheet filters={filters} onApply={setFilters} onClose={() => setFilterOpen(false)} loadOptions={smart ? () => api<{options:VariantOptions}>('/search/options').then(r => r.options) : undefined} />}
    {favOpen && <Sheet title={t('Sevimlilar')} onClose={() => setFavOpen(false)}>{favorites.length ? <div className="fav-list">{favorites.map(f => <div key={f.id} className="fav-row"><button type="button" className="fav-open" onClick={() => { setFavOpen(false); void openSlug(f.slug); }}><span className="cart-thumb"><ProductImage src={f.image} /></span><span className="fav-text"><span className="cart-name">{f.name}</span><span className="t-caption num">{money(f.price)}</span></span></button><button type="button" className="icon-btn" aria-label={t('{0} — olib tashlash', f.name)} onClick={() => setFavorites(toggleFavorite(storage,{id:f.id} as Product).list)}><Icon name="trash" size={18} /></button></div>)}</div> : <EmptyState icon="star" title={t('Hali sevimli mahsulot yoʻq')} text={t('Mahsulot kartasidagi yurakchani bosing — u shu yerda saqlanadi.')} />}</Sheet>}
    {orderOpen>0 && orders[orderOpen] && <OrderSheet order={orders[orderOpen]} onClose={() => setOrderOpen(0)} onRepeat={repeatOrder} onAsk={chatOn && accountOrders.some(o => o.id===orderOpen) ? () => { const o=orders[orderOpen]; setOrderOpen(0); setCaseTarget({order:{id:o.id,orderNumber:o.orderNumber}}); } : undefined} />}
    {caseTarget && chatOn && <CasesSheet key={caseTarget.caseId || caseTarget.order?.id || 0} api={api} target={caseTarget} onClose={() => setCaseTarget(null)} onRead={() => { if(centreOn) void centre.refresh(); }} />}
    {lookOpen && <Sheet title={t('Til va koʻrinish')} onClose={() => setLookOpen(false)}><div className="form-stack">
      <h3 className="t-h2">{t('Ilova tili')}</h3><LanguagePicker />
      <h3 className="t-h2">{t('Koʻrinish')}</h3>
      <div className="themes" role="radiogroup" aria-label={t('Rang mavzusi')}>{Object.entries(themes).map(([key,th]) => <button key={key} role="radio" aria-checked={theme===key} className={`theme-opt${theme===key?' active':''}`} onClick={() => { localStorage.setItem('fayz_theme_chosen','1'); setTheme(key); }}><span className="swatch" style={{background:`linear-gradient(135deg, ${th.swatch[0]} 0 50%, ${th.swatch[1]} 50% 100%)`}}>{theme===key && <Icon name="check" size={16} stroke={2.6} />}</span><span>{th.label}</span></button>)}</div>
    </div></Sheet>}
    {offlineMapsOpen && <Sheet title={t('Oflayn xarita')} onClose={() => setOfflineMapsOpen(false)}><OfflineMapsPanel /></Sheet>}
    {noticeOpen && centreOn && <NoticesSheet notices={centre} top={webPushCard} onOpen={n => void openNotice(n)} onClose={() => setNoticeOpen(false)} />}
    {noticeOpen && !centreOn && <Sheet title={t('Bildirishnomalar')} onClose={() => setNoticeOpen(false)}><div className="form-stack">
      {webPushCard}
      <p className="t-caption">{t('Shu telefonda koʻrilgan buyurtma holatlari. Bu push xizmati tarixi emas.')}</p>
      {notices.length ? <NoticeList notices={notices} onOpen={id => { setNoticeOpen(false); go('orders'); setOrderOpen(id); }} /> : <EmptyState icon="bell" title={t('Hali bildirishnoma yoʻq')} text={t('Mavjud yangiliklar shu yerda koʻrinadi.')} />}
    </div></Sheet>}
    {privacyOpen && <Sheet title={t('Maxfiylik')} onClose={() => setPrivacyOpen(false)}><div className="info-rows">
      <Row icon="shield" title={t('Maxfiylik siyosati')} caption={t('Maʼlumotlardan foydalanish')} onClick={() => openExternal(`${API}/privacy`)} />
      <label className="info-row as-btn toggle-row"><Icon name="chart" size={20} /><div><span>{t('Anonim statistika')}</span><span className="t-caption">{t('Ilovani yaxshilash uchun umumiy foydalanish statistikasi')}</span></div><input type="checkbox" checked={!statsOff} onChange={e => { setAnalyticsOptOut(!e.target.checked); setStatsOff(!e.target.checked); }} /></label>
      {customer && <Row icon="trash" title={t('Hisobni oʻchirish')} caption={t('Tasdiqlash talab qilinadi')} onClick={() => { setPrivacyOpen(false); setDeleteAsk(true); window.scrollTo({top:0}); }} />}
    </div></Sheet>}
    {toast && <Toast message={toast.message} action={toast.action} onAction={toast.onAction} onDone={hideToast} />}
  </div>;
}

// Leave unowned pre-upgrade data untouched. Once a session or its order history was
// present, that legacy cache cannot safely be attributed to the guest using the phone.
if (!localStorage.getItem('fayz_scoped_v1')) {
  const mixed = ['fayz_customer_token', BIO_FLAG, 'fayz_stage_seen', 'fayz_notice_log'].some(key => localStorage.getItem(key));
  localStorage.setItem('fayz_scoped_v1', mixed ? 'separate' : 'guest');
}
// A different key also retires every nested sheet, timer, tracking socket and order reference.
const root = createRoot(document.getElementById('root')!);
let scope = new AbortController(), generation = 0;
function mount(token = '', initial: Customer | null = null, start: Tab = 'home', message?: string, orderId?: number) {
  scope.abort();
  scope = new AbortController();
  customerToken = token;
  root.render(<App key={++generation} signal={scope.signal} initial={initial} start={start} message={message} orderId={orderId} />);
}
window.addEventListener('storage', e => {
  if (e.storageArea === localStorage && (e.key === null || e.key === 'fayz_customer_token' || e.key === BIO_FLAG)) mount();
});
mount();
