import React, { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Category, Product } from '@fayz/shared';
import { money } from '@fayz/shared';
import { Icon, type IconName } from '../../../packages/ui/src/Icon';
import { BrandMark, useBrand } from '../../../packages/ui/src/brand';
import { paymentMethodNames, paymentStatusBadge, paymentStatusNames } from '../../../packages/ui/src/storefront';
import { NumberInput } from '../../../packages/ui/src/NumberInput';
import { AboutPanel } from './about-admin';
import { BannersView, BrandPanel, OrderPayment, PaymentSettingsPanel, StorePanel, ThemePanel, useAdminTheme, type PaymentRow } from './storefront-admin';
import { AnalyticsView } from './analytics';
import { AppReleasePanel, MaintenancePanel, UpdateBanner } from './app-update';
import { NETWORK_MESSAGE, formatDateTime, formatDay, friendlyError, nativeDebug, openApiSettings, paintSystemBars } from '../../../packages/ui/src/format';
import { ConfirmDialog, EmptyState, Field, IconAction, MetricCard, Modal, Panel, Thumb, Toggle } from './components';
import { CourierApp } from './courier';
import { useBackClose } from '../../../packages/ui/src/back';
import { NotificationSettings, WebPushSettings } from './notification-settings';
import { badgeText, useLiveSync } from './live';
import { registerNativePush, nativePushSignedIn, pendingNativeOrder, acknowledgeNativeOrder } from './push-register';
import { IOS_SHELL, PWA, adminToken, pendingUrlOrder, registerServiceWorker, resyncWebPush, setBadge } from './pwa';
import { CharacteristicsEditor, VariantsEditor, emptyExtras, syncVariants, type VariantDraft } from './variants';
import { ImagePicker, IntegrationsView, OrderDelivery, PasswordPanel, ReviewsView, StaffPanel, roleNames as staffRoles, useNotifications, type Notice, type OrderExtras } from './expansion';
import { biometricDisable, biometricEnable, biometricStatus, biometricStored, biometricUnlock, desktopSession } from '../../../packages/ui/src/native';
import { deliveryNames } from '../../../packages/ui/src/stages';
import { HintButton } from '../../../packages/ui/src/hint';
import { configureMaps, type MapsConfig } from '../../../packages/ui/src/maps';
import { OfflineMapsPanel } from '../../../packages/ui/src/map-ui';
import { NavigationAdminPanel } from './navigation-admin';
import { CommerceView, Lines, OrderReturns, type Offer, type OrderCommerce } from './commerce-admin';
import { CrmView, OrderCase, setCaseChat, type Cap } from './crm-admin';
import { codeOf, PaymentsOverview, ReauthDialog, RecoverOwner, SecondStep, SecurityPanel } from './security-admin';
import { GoodsBack, InventoryView, type StockCap } from './inventory-admin';
import { FinanceView } from './finance-admin';
import { CouriersView, DashboardOverview, NotificationsModal, SettingsIndex, type Focus } from './admin-v2';
import { GlobalSearch, ImportModal, PriceModal, ShortcutsModal, StockBadge, exportOrders, exportProducts, stockState, useDebounced, workspace } from './admin-ops';
import '../../../packages/ui/src/tokens.css';
import '../../../packages/ui/src/expansion.css';
import '../../../packages/ui/src/storefront.css';
import './style.css';

declare global { interface Window { fayzDesktop?: { request: (input: { path: string; method: string; authorization?: string; contentType?: string; body?: string | Uint8Array }) => Promise<{ status: number; data: any }>; notify?: (input: { title: string; body: string; orderId?: number }) => void; saveSession?: (token: string) => Promise<boolean>; loadSession?: () => Promise<string>; clearSession?: () => Promise<void>; realtime?: import('./live').DesktopRealtime; setBadge?: (count: number) => void; onOpenOrder?: (cb: (id: number) => void) => void } } }

const API = import.meta.env.VITE_API_URL || (window.location.pathname.startsWith('/__app/') || PWA ? window.location.origin : 'http://localhost:8787');
registerServiceWorker();
type View = 'dashboard' | 'analytics' | 'products' | 'categories' | 'orders' | 'finance' | 'inventory' | 'crm' | 'promos' | 'couriers' | 'staff' | 'banners' | 'reviews' | 'settings' | 'integrations';
type Order = { id: number; orderNumber: string; customerName: string; phone: string; address: string; status: string; total: number; createdAt: string; items: { id?: number; name: string; price: number; quantity: number }[]; location: { lat: number; lng: number; details: string } | null; deliveryStatus?: string | null; courierName?: string | null; fulfillment?: string; paymentMethod?: string; paymentStatus?: string; paidAt?: string | null; paymentNote?: string; deliveryFee?: number; deliveryFeePending?: boolean; discountTotal?: number ; seen?: boolean };
type Me = { id: number; email: string; role: string; name: string };
const BIO_FLAG = 'fayz_admin_bio';
type Report = { orders: { orders: number; ordered_total: number; delivered_total: number }; payments: { received_total: number; verifying?: number }; inventory: { products: number; units: number; low?: number; out?: number }; daily: { day: string; orders: number; total: number }[]; today?: { orders: number; total: number; received?: number; refunded?: number } };
const statusNames: Record<string, string> = { new: 'Yangi', confirmed: 'Tasdiqlangan', preparing: 'Tayyorlanmoqda', shipped: 'Yoʻlda', delivered: 'Yetkazildi', cancelled: 'Bekor qilingan' };
const pickupStatusNames: Record<string, string> = { shipped: 'Olib ketishga tayyor', delivered: 'Topshirildi' };
const paymentFilters: [string, string][] = [['', 'Hammasi'], ['pending', 'Kutilmoqda'], ['verifying', 'Tekshirilmoqda'], ['paid', 'Toʻlangan'], ['failed', 'Muvaffaqiyatsiz']];
const roleNames: Record<string, string> = staffRoles;
const emptyProduct = { name: '', slug: '', description: '', categoryId: 0, price: 0, stock: 0, active: true, featured: false, images: [] as string[], ...emptyExtras };
const views: [View, string, IconName, string][] = [
  ['dashboard', 'Boshqaruv', 'grid', 'Bugungi holat va soʻnggi buyurtmalar'],
  ['analytics', 'Statistika', 'chart', 'Kirish, koʻrish va bosishlar'],
  ['products', 'Mahsulotlar', 'box', 'Katalog, narx va qoldiq'],
  ['categories', 'Kategoriyalar', 'layers', 'Katalog boʻlimlari'],
  ['orders', 'Buyurtmalar', 'receipt', 'Holat, kuryer va toʻlovlar'],
  ['finance', 'Savdo va tushum', 'wallet', 'Qancha pul tushdi, qaytarildi va hali olinmagan'],
  ['inventory', 'Ombor', 'store', 'Qoldiq, kirim, inventarizatsiya va harakatlar'],
  ['crm', 'Mijozlar', 'user', 'Xaridlar, segmentlar, murojaatlar va rozilik'],
  ['promos', 'Aksiyalar', 'tag', 'Chegirma, promokod, bonus ballar va siyosat'],
  ['couriers', 'Kuryer', 'courier', 'Kuryerlar va faol yetkazmalar'],
  ['staff', 'Xodimlar', 'users', 'Rollar va ruxsatlar'],
  ['banners', 'Bannerlar', 'image', 'Bosh sahifadagi reklama va eʼlonlar'],
  ['reviews', 'Sharhlar', 'star', 'Mijoz baholari va moderatsiya'],
  ['settings', 'Sozlamalar', 'settings', 'Brend, biz haqimizda, doʻkon, toʻlov, xodimlar'],
  ['integrations', 'Integratsiyalar', 'plug', 'Toʻlov, xarita, SMS, Telegram, push'],
];
/** Which views a role may open (server checks stay authoritative; this only hides what would answer 403). */
const allowedView = (key: View, role: string) => (key !== 'integrations' && key !== 'staff' && key !== 'finance' || role === 'owner') && (!['analytics', 'couriers', 'promos', 'crm', 'inventory'].includes(key) || role === 'owner' || role === 'manager');
/** Phone bottom bar (mockup admin 02): the rest lives in «Barcha boʻlimlar». */
const TABS: [View, string, IconName][] = [['dashboard', 'Panel', 'grid'], ['orders', 'Buyurtmalar', 'receipt'], ['couriers', 'Kuryer', 'courier'], ['staff', 'Xodimlar', 'users']];
const nextStatuses: Record<string, string[]> = { new: ['confirmed', 'cancelled'], confirmed: ['preparing', 'cancelled'], preparing: ['shipped', 'cancelled'], shipped: ['delivered'] };
type Confirmation = { title: string; text: string; label: string; run: () => void; cancel?: string };
const orderStatusFilters: [string, string][] = [['', 'Barcha holatlar'], ['new', 'Yangi'], ['confirmed', 'Tasdiqlangan'], ['preparing', 'Tayyorlanmoqda'], ['shipped', 'Yoʻlda / tayyor'], ['delivered', 'Yetkazildi'], ['cancelled', 'Bekor qilingan']];
const productFilters: [string, string][] = [['', 'Hammasi'], ['active', 'Faol'], ['hidden', 'Yashirin'], ['low', 'Kam qolgan'], ['out', 'Tugagan']];
/** The next step that is safe straight from the list — the same PATCH and server rule as in the order detail.
 * Cancelling is never a list action: it needs the detail and a confirmation. Courier steps stay with the courier. */
const quickNext = (o: Order): [string, string] | null => o.status === 'new' ? ['confirmed', 'Qabul qilish'] : o.status === 'confirmed' ? ['preparing', 'Tayyorlash'] : o.status === 'preparing' && o.fulfillment === 'pickup' ? ['shipped', 'Olib ketishga tayyor'] : null;
type BulkAction = 'activate' | 'hide' | 'feature' | 'unfeature';
const bulkDone: Record<BulkAction, string> = { activate: 'katalogda koʻrsatildi', hide: 'yashirildi', feature: '«Tanlangan»ga qoʻshildi', unfeature: '«Tanlangan»dan olindi' };

function App({ signal, initialError }: { signal: AbortSignal; initialError: string }) {
  const [token, setToken] = useState(adminToken.get() || '');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [showPassword, setShowPassword] = useState(false);
  const [view, setView] = useState<View>('dashboard'); const [error, setError] = useState(initialError); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false);
  const [products, setProducts] = useState<Product[]>([]); const [categories, setCategories] = useState<Category[]>([]); const [orders, setOrders] = useState<Order[]>([]); const [report, setReport] = useState<Report | null>(null);
  const [product, setProduct] = useState<typeof emptyProduct & { id?: number }>(emptyProduct); const [editingProduct, setEditingProduct] = useState(false);
  const [category, setCategory] = useState({ id: 0, name: '', slug: '' }); const [selectedOrder, setSelectedOrder] = useState<Order | null>(null); const [payments, setPayments] = useState<PaymentRow[]>([]); const [transactions, setTransactions] = useState<any[]>([]);
  const [paymentFilter, setPaymentFilter] = useState(''); const [feeDraft, setFeeDraft] = useState(0);
  const [adjust, setAdjust] = useState<{ id: number; delta: number; reason: string; variantId?: number; variants?: VariantDraft[] }>({ id: 0, delta: 0, reason: '' });
  const [settings, setSettings] = useState({ contact_phone: '', delivery_info: '', banner_title: '', banner_subtitle: '' }); const [role, setRole] = useState('manager');
  const [users, setUsers] = useState<{ id: number; email: string; role: string }[]>([]);
  const [newUser, setNewUser] = useState({ email: '', password: '', role: 'manager' });
  const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  // Phase 04.1: list search/filter/sort, product selection, search/shortcut/import dialogs and undo.
  const [orderStatus, setOrderStatus] = useState(''); const [orderSort, setOrderSort] = useState('newest'); const [orderQ, setOrderQ] = useState('');
  const [productFilter, setProductFilter] = useState(''); const [productSort, setProductSort] = useState('newest'); const [productQ, setProductQ] = useState('');
  const orderQuery = useDebounced(orderQ.trim(), 300), productQuery = useDebounced(productQ.trim(), 300);
  const [selected, setSelected] = useState<number[]>([]);
  const [searchOpen, setSearchOpen] = useState(false); const [keysOpen, setKeysOpen] = useState(false); const [importOpen, setImportOpen] = useState(false); const [priceFor, setPriceFor] = useState<Product | null>(null);
  const [undo, setUndo] = useState<{ text: string; run: () => Promise<unknown> } | null>(null);
  // UI-only state
  const [menuOpen, setMenuOpen] = useState(false); const [bellOpen, setBellOpen] = useState(false); const [confirmBox, setConfirmBox] = useState<Confirmation | null>(null); const [loaded, setLoaded] = useState<View | ''>('');
  const debug = useMemo(nativeDebug, []);
  // V1 expansion: role-aware shell, delivery data, notifications, persistent/biometric sessions.
  const [me, setMe] = useState<Me | null>(null); const [extras, setExtras] = useState<OrderExtras | null>(null);
  const [publicSettings, setPublicSettings] = useState<Record<string, string>>({}); const [notices, setNotices] = useState<Notice[]>([]);
  const mapsKey = publicSettings.google_maps_key || '';
  // Phase 08: the «Aksiyalar» section exists only while one of its modules is switched on (the server answers 404 otherwise).
  const promotionsOn = publicSettings.feature_promotions === '1', loyaltyOn = publicSettings.feature_loyalty === '1';
  // Phase 09: «Mijozlar» needs the flag and at least one right the owner granted to this person.
  setCaseChat(publicSettings.feature_chat === '1');
  const crmOn = publicSettings.feature_crm === '1'; const [crmCaps, setCrmCaps] = useState<Cap[]>([]); const [offer, setOffer] = useState<Offer | null>(null);
  const crmOpen = crmOn && (crmCaps.includes('view') || crmCaps.includes('cases'));
  // Phase 11: money figures are the owner's only.
  const financeOpen = publicSettings.feature_finance === '1' && role === 'owner';
  // Phase 10: the same rule for «Ombor».
  const inventoryOn = publicSettings.feature_inventory === '1'; const [stockCaps, setStockCaps] = useState<StockCap[]>([]); const stockOpen = inventoryOn && stockCaps.includes('view');
  const visibleViews = views.filter(([key]) => allowedView(key, role) && (key !== 'promos' || promotionsOn || loyaltyOn) && (key !== 'crm' || crmOpen) && (key !== 'inventory' || stockOpen) && (key !== 'finance' || financeOpen));
  const [orderCommerce, setOrderCommerce] = useState<OrderCommerce>({ pricing: null, returns: [] });
  const [themeMode, setThemeMode, darkTheme] = useAdminTheme();
  const brand = useBrand(publicSettings.store_name !== undefined ? { name: publicSettings.store_name || 'Fayz Market', tagline: publicSettings.brand_tagline ?? '', logoLight: publicSettings.brand_logo_light || '', logoDark: publicSettings.brand_logo_dark || '' } : null);
  const loadPublic = () => request<{ settings: Record<string, string> }>('/settings').then(r => setPublicSettings(r.settings)).catch(() => undefined);
  // V2.0 Phase 05: map engine settings come from /storefront (public, same for every role).
  const [mapsInfo, setMapsInfo] = useState<MapsConfig | null>(null);
  const loadMaps = () => request<{ maps?: MapsConfig }>('/storefront').then(r => { setMapsInfo(r.maps ?? null); configureMaps(API, r.maps); }).catch(() => undefined);
  useEffect(() => { void loadMaps(); }, [token]);
  const [locked, setLocked] = useState(() => !adminToken.get() && localStorage.getItem(BIO_FLAG) === '1' && biometricStored());
  const [bioOn, setBioOn] = useState(() => localStorage.getItem(BIO_FLAG) === '1');
  const bio = useMemo(biometricStatus, []);
  useEffect(() => { paintSystemBars(); }, [darkTheme]);
  useEffect(() => { void loadPublic(); }, []);
  useEffect(() => { if (!token && !locked && !initialError && desktopSession.available()) void desktopSession.load().then(saved => { if (saved && !signal.aborted && !adminToken.get()) { adminToken.set(saved); setToken(saved); } }); }, []);
  useEffect(() => {
    if (!token) { setMe(null); return; }
    request<{ admin: Me }>('/admin/me').then(r => { setMe(r.admin); setRole(r.admin.role); }).catch(e => { if (signal.aborted) return; if (/Sessiya|kirishi kerak/.test(String(e?.message))) { nativePushSignedIn(false); adminToken.clear(); void desktopSession.clear(); resetStaff('Sessiya muddati tugagan yoki boshqa joydan yopilgan. Parol bilan qayta kiring.'); } else setError(friendlyError(e)); });
    void loadPublic();
  }, [token]);
  // Tapping a system notification (Android shell / desktop) opens that order.
  useEffect(() => {
    const open = (e: Event) => { const id = Number((e as CustomEvent).detail); if (Number.isSafeInteger(id) && id > 0 && me && me.role !== 'courier') { acknowledgeNativeOrder(id); setView('orders'); openOrder(id); } };
    window.addEventListener('fayz-open-order', open); window.fayzDesktop?.onOpenOrder?.(id => window.dispatchEvent(new CustomEvent('fayz-open-order', { detail: id })));
    const pending = pendingNativeOrder() || (me ? pendingUrlOrder() : 0); if (pending && me?.role !== 'courier') open(new CustomEvent('fayz-open-order', { detail: pending }));
    return () => window.removeEventListener('fayz-open-order', open);
  }, [me]);
  // Live: the server signals every change; the open screen, the open order and the badges refresh by themselves.
  const live = useLiveSync(request, API, token, !!me && !locked, () => { void refreshQuietly(); });
  const counters = live.info?.counters || {};
  // Phase 12: with the notification centre on, the bell shows the server's unread number (same on every device of this person).
  const centreOn = publicSettings.feature_notification_center === '1' && counters.notices !== undefined, bell = centreOn ? counters.notices : notices.length;
  const [caseOpen, setCaseOpen] = useState({ id: 0, n: 0 }); const openCase = (id: number) => { changeView('crm'); setCaseOpen(old => ({ id, n: old.n + 1 })); };
  const pending = me && me.role !== 'courier' ? counters.pending || 0 : 0, unread = me && me.role !== 'courier' ? counters.unread || 0 : 0;
  useEffect(() => { if ((PWA || IOS_SHELL) && live.info) setBadge(me?.role === 'courier' ? (counters.assigned || 0) : unread); }, [unread, counters.assigned, !!live.info]);
  useNotifications(request, me ? `staff-${me.id}` : 'staff', me && me.role !== 'courier' ? live.info?.latestNotice : undefined, fresh => setNotices(old => [...fresh, ...old].slice(0, 5)));
  useEffect(() => { document.title = pending ? `(${badgeText(pending)}) Fayz Market Admin` : 'Fayz Market Admin'; window.fayzDesktop?.setBadge?.(pending); }, [pending]);
  // Android push (FCM, when this build is configured for it): the device token is bound to this sign-in.
  useEffect(() => { if (me && token) return registerNativePush(request); }, [me?.id, token]);
  useEffect(() => { if (PWA && me && token) void resyncWebPush(request); }, [me?.id, token]);
  const unlock = async () => {
    setError(''); const r = await biometricUnlock();
    if (r.ok) { adminToken.set(r.value); setToken(r.value); setLocked(false); return; }
    // New fingerprints on the phone permanently invalidate the Keystore key: fall back to the password form.
    if (r.value === 'invalidated' || r.value === 'empty') { localStorage.removeItem(BIO_FLAG); setLocked(false); setError('Telefonda barmoq izlari oʻzgargani uchun bu usul oʻchirildi. Parol bilan kiring va uni qayta yoqing.'); return; }
    if (r.value !== 'cancelled') setError('Barmoq izi tasdiqlanmadi');
  };
  const toggleBio = async () => { if (bioOn) { biometricDisable(); localStorage.removeItem(BIO_FLAG); setBioOn(false); return; } const r = await biometricEnable(token); if (r.ok) { localStorage.setItem(BIO_FLAG, '1'); setBioOn(true); setMessage('Barmoq izi bilan kirish yoqildi'); } else setError('Barmoq izini yoqib boʻlmadi'); };
  const securityPanel = <><NotificationSettings />{PWA && <WebPushSettings request={request} />}{bio === 'unsupported' ? null : <Panel title="Xavfsizlik" subtitle="Ushbu telefon uchun"><Toggle label="Barmoq izi bilan kirish" hint={bio === 'none' ? 'Avval telefon sozlamalarida barmoq izini qoʻshing' : 'Faqat shu telefonda. Sessiya Android Keystore’da shifrlanadi. «Ilovani qulflash» — barmoq izi bilan qayta ochiladi; «Hisobdan chiqish» — sessiya yopiladi va parol talab qilinadi'} checked={bioOn} onChange={() => { if (bio === 'available') void toggleBio(); }} /></Panel>}</>;
  // Phase 13: a sensitive action may ask for the password once more; the window opens and the same request is repeated after it.
  const [reauth, setReauth] = useState<{ done: (ok: boolean) => void } | null>(null), asking = useRef<Promise<boolean> | null>(null);
  const [staffRecovery,setStaffRecovery] = useState(false);
  const [challenge, setChallenge] = useState(''), [recovering, setRecovering] = useState(false);
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    signal.throwIfAborted();
    try { return await send<T>(path, init); } catch (e) {
      signal.throwIfAborted();
      if (codeOf(e) !== 'REAUTH_REQUIRED') throw e;
      asking.current ??= new Promise<boolean>(resolve => setReauth({ done: ok => { asking.current = null; setReauth(null); resolve(ok); } }));
      if (!await asking.current) throw new Error('Amal bekor qilindi: parol tasdiqlanmadi');
      return send<T>(path, init);
    }
  }
  async function send<T>(path: string, init?: RequestInit): Promise<T> {
    if (window.fayzDesktop) {
      const result = await window.fayzDesktop.request({ path, method: init?.method || 'GET', authorization: token ? `Bearer ${token}` : undefined, contentType: 'application/json', body: typeof init?.body === 'string' ? init.body : undefined });
      signal.throwIfAborted();
      if (result.status < 200 || result.status >= 300) throw Object.assign(new Error(result.data.error?.message || 'Server xatosi'), { status: result.status, code: result.data.error?.code, challenge: result.data.challenge });
      return result.data as T;
    }
    let response: Response;
    try { response = await fetch(API + path, { ...init, signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init?.headers } }); }
    catch { throw new Error(NETWORK_MESSAGE); }
    let data: any;
    try { data = await response.json(); } catch { throw new Error(`Server javobi oʻqilmadi (${response.status})`); }
    signal.throwIfAborted();
    if (!response.ok) throw Object.assign(new Error(data.error?.message || 'Server xatosi'), { status: response.status, code: data.error?.code, challenge: data.challenge });
    return data;
  }
  async function execute(task: () => Promise<unknown>, success = 'Saqlandi') { setBusy(true); setError(''); setMessage(''); try { await task(); setMessage(success); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } }
  /** A change made by somebody else: only the figures that move with an order. The all-time totals (a pass over every order)
   *  follow at most every ten minutes, and at once when the section is opened or the person does something here. */
  const totalsAt = useRef(0);
  async function loadChanged(target: View) {
    if (target === 'orders') { const data = await request<{ orders: Order[]; total: number }>(`/admin/orders?${orderParams(page)}`); setOrders(data.orders); setTotal(data.total); return; }
    if (Date.now() - totalsAt.current > 10 * 60_000) return load(target, page);
    const [now, recent] = await Promise.all([request<Report & { part?: string }>('/admin/reports/summary?part=live'), request<{ orders: Order[] }>('/admin/orders?page=1')]);
    setReport(old => (now.part === 'live' && old ? { ...old, today: now.today, payments: { ...old.payments, ...now.payments } } : now.part === 'live' ? old : now)); setOrders(recent.orders);
  }
  async function load(target: View = view, p = page) {
    const [cats, me] = await Promise.all([request<{ categories: Category[] }>('/categories'), request<{ admin: { role: string } }>('/admin/me')]); setCategories(cats.categories); setRole(me.admin.role);
    // Panel: the summary + the first page of orders for «Soʻnggi buyurtmalar»; Kuryer: the same list (delivery fields).
    if (target === 'dashboard') { const [summary, recent] = await Promise.all([request<Report>('/admin/reports/summary'), request<{ orders: Order[]; total: number }>('/admin/orders?page=1')]); setReport(summary); totalsAt.current = Date.now(); setOrders(recent.orders); }
    if (target === 'couriers') { const recent = await request<{ orders: Order[]; total: number }>('/admin/orders?page=1'); setOrders(recent.orders); }
    if (target === 'products') { const data = await request<{ products: Product[]; total: number }>(`/admin/products?${productParams(p)}`); setProducts(data.products); setTotal(data.total); setSelected(ids => ids.filter(id => data.products.some(x => x.id === id))); }
    if (target === 'orders') { const data = await request<{ orders: Order[]; total: number }>(`/admin/orders?${orderParams(p)}`); setOrders(data.orders); setTotal(data.total); }
    if (target === 'settings') { const data = await request<{ settings: typeof settings }>('/settings'); setSettings(data.settings); if (me.admin.role === 'owner') { const userData = await request<{ users: typeof users }>('/admin/users'); setUsers(userData.users); } }
    setLoaded(target);
  }
  function orderParams(p?: number) { const qs = new URLSearchParams(p ? { page: String(p) } : {}); if (paymentFilter) qs.set('payment', paymentFilter); if (orderStatus) qs.set('status', orderStatus); if (orderQuery) qs.set('q', orderQuery); if (orderSort !== 'newest') qs.set('sort', orderSort); return qs.toString(); }
  function productParams(p: number) { const qs = new URLSearchParams({ page: String(p) }); if (productQuery) qs.set('q', productQuery); if (productFilter) qs.set('filter', productFilter); if (productSort !== 'newest') qs.set('sort', productSort); return qs.toString(); }
  useEffect(() => { if (token && me && me.role !== 'courier') execute(() => load(view, page), ''); }, [token, view, page, me, paymentFilter, orderStatus, orderSort, orderQuery, productFilter, productSort, productQuery]);
  // «Ish joyi»: each person gets back their last section and list filters on this device.
  const [wsReady, setWsReady] = useState(false);
  useEffect(() => {
    if (!me || me.role === 'courier' || wsReady) return;
    const ws = workspace.read(me.id); const last = views.find(v => v[0] === ws.view)?.[0];
    if (last && allowedView(last, me.role)) setView(last);
    setOrderStatus(ws.orderStatus || ''); setOrderSort(ws.orderSort || 'newest'); setPaymentFilter(ws.paymentFilter || ''); setProductFilter(ws.productFilter || ''); setProductSort(ws.productSort || 'newest');
    setWsReady(true);
  }, [me]);
  useEffect(() => { if (me && wsReady) workspace.write(me.id, { view, orderStatus, orderSort, paymentFilter, productFilter, productSort }); }, [me, wsReady, view, orderStatus, orderSort, paymentFilter, productFilter, productSort]);
  useEffect(() => { if (!inventoryOn || !me || me.role === 'courier') { setStockCaps([]); return; } request<{ caps: StockCap[] }>('/admin/inventory/me').then(r => setStockCaps(r.caps)).catch(() => setStockCaps([])); }, [inventoryOn, me]);
  useEffect(() => { if (!crmOn || !me || me.role === 'courier') { setCrmCaps([]); return; } request<{ caps: Cap[] }>('/admin/crm/me').then(r => setCrmCaps(r.caps)).catch(() => setCrmCaps([])); }, [crmOn, me]);
  useEffect(() => { if (!undo) return; const timer = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(timer); }, [undo]);
  useEffect(() => { if (!message) return; const timer = setTimeout(() => setMessage(''), 3200); return () => clearTimeout(timer); }, [message]);
  const changeView = (next: View) => { setCaseOpen(old => (old.id ? { id: 0, n: old.n } : old)); setPage(1); setView(next); setError(''); setMessage(''); setMenuOpen(false); setLoaded(''); setSelected([]); window.scrollTo({ top: 0 }); };
  /** Dashboard «Diqqat talab qiladi» → the matching filtered list. */
  const focusOn = (f: Focus) => { if (f === 'new' || f === 'unpaid') { setOrderStatus(f === 'new' ? 'new' : ''); setPaymentFilter(f === 'unpaid' ? 'pending' : ''); setOrderQ(''); changeView('orders'); } else { setProductFilter(f); setProductQ(''); changeView('products'); } };
  const login = (event: React.FormEvent) => {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail !== email) setEmail(cleanEmail);
    if (password.length < 10) { setError('Parol kamida 10 ta belgidan iborat. Katta-kichik harflarni «koʻrsatish» tugmasi bilan tekshiring.'); return; }
    // A token left over from an earlier session must never ride along with a fresh sign-in.
    adminToken.clear();
    execute(async () => {
      try { await signedIn((await request<{ token: string }>('/admin/login', { method: 'POST', body: JSON.stringify({ email: cleanEmail, password }) })).token); }
      catch (e) { if (codeOf(e) !== 'MFA_REQUIRED') throw e; setPassword(''); setChallenge((e as { challenge: string }).challenge); }
    }, ''); };
  const signedIn = async (fresh: string) => { adminToken.set(fresh); if (desktopSession.available()) await desktopSession.save(fresh); if (localStorage.getItem(BIO_FLAG) === '1' && biometricStored()) await biometricEnable(fresh); setToken(fresh); setPassword(''); setChallenge(''); };
  const secondStep = async (code: string) => {
    try { const r = await request<{ token: string; recoveryCodesLeft?: number }>('/admin/login/mfa', { method: 'POST', body: JSON.stringify({ challenge, code }) }); await signedIn(r.token); if (r.recoveryCodesLeft !== undefined) setMessage(`Tiklash kodi ishlatildi. ${r.recoveryCodesLeft} ta qoldi.`); }
    catch (e) { if (codeOf(e) === 'CHALLENGE_EXPIRED') { setChallenge(''); setError(friendlyError(e)); return; } throw e; }
  };
  /** Lock: the session stays valid but leaves memory; only this phone's fingerprint (Android Keystore) reopens it. */
  const lockApp = () => { adminToken.clear(); resetStaff(); };
  const canLock = bioOn && biometricStored();
  /** Sign out: the server session is revoked and the fingerprint sign-in on this phone is switched off. */
  const logout = () => execute(async () => { nativePushSignedIn(false); try { await request('/admin/logout', { method: 'POST' }); } catch { /* offline: still forget it here */ } finally { adminToken.clear(); await desktopSession.clear(); biometricDisable(); localStorage.removeItem(BIO_FLAG); resetStaff(); } }, '');
  /** Edit: load the full product (variants incl. switched-off ones) before the editor opens. */
  const openProduct = (p?: Product) => execute(async () => {
    if (!p) { setProduct(emptyProduct); setEditingProduct(true); return; }
    const { product: full } = await request<{ product: Product & { variants?: VariantDraft[] } }>(`/admin/products/${p.id}`);
    setProduct({ ...emptyProduct, ...full, comparePrice: full.comparePrice || 0, options: full.options || [], attributes: full.attributes || [], variants: (full.variants || []).map(v => ({ id: v.id, options: v.options, price: v.price, comparePrice: v.comparePrice, stock: v.stock, image: v.image, active: v.active })) });
    setEditingProduct(true);
  }, '');
  /** Stock change of a variant product needs the variant: its list is fetched when the dialog opens. */
  const openAdjust = (p: Product) => { if (!p.variantCount && !p.options?.length) { setAdjust({ id: p.id, delta: 0, reason: '' }); return; } execute(async () => { const { product: full } = await request<{ product: { variants: VariantDraft[] } }>(`/admin/products/${p.id}`); setAdjust({ id: p.id, delta: 0, reason: '', variants: full.variants, variantId: full.variants[0]?.id }); }, ''); };
  const productBody = () => {
    const options = product.options.map(o => ({ name: o.name.trim(), values: o.values })).filter(o => o.name && o.values.length);
    return { ...product, attributes: product.attributes.map(a => ({ name: a.name.trim(), value: a.value.trim() })).filter(a => a.name && a.value), options, variants: options.length ? syncVariants(options, product.variants, product.price) : [] };
  };
  const saveProduct = (event: React.FormEvent) => { event.preventDefault(); execute(async () => { await request(product.id ? `/admin/products/${product.id}` : '/admin/products', { method: product.id ? 'PUT' : 'POST', body: JSON.stringify(productBody()) }); setEditingProduct(false); setProduct(emptyProduct); await load('products'); }); };
  /** Uploads a prepared photo to R2 (via the Worker) with progress; the URL is added to the product form. */
  const upload = async (path: string, blob: Blob, progress: (p: number) => void = () => undefined) => {
    const type = blob.type || 'image/jpeg';
    const result: { status: number; data: any } = window.fayzDesktop
      ? (progress(30), await window.fayzDesktop.request({ path, method: 'POST', authorization: `Bearer ${token}`, contentType: type, body: new Uint8Array(await blob.arrayBuffer()) }))
      : await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest(); xhr.open('POST', API + path); xhr.setRequestHeader('Authorization', `Bearer ${token}`); xhr.setRequestHeader('Content-Type', type);
        xhr.upload.onprogress = e => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
        xhr.onload = () => { try { resolve({ status: xhr.status, data: JSON.parse(xhr.responseText) }); } catch { reject(new Error(`Server javobi oʻqilmadi (${xhr.status})`)); } };
        xhr.onerror = () => reject(new Error(NETWORK_MESSAGE)); xhr.send(blob);
      });
    if (result.status < 200 || result.status >= 300) throw new Error(result.data.error?.message || 'Rasm yuklanmadi');
    progress(100);
    return result.data;
  };
  const uploadImage = async (blob: Blob, progress: (p: number) => void) => {
    const data = await upload('/admin/images', blob, progress);
    setProduct(current => current.images.includes(data.url) ? current : ({ ...current, images: [...current.images, data.url] }));
  };
  const saveCategory = (event: React.FormEvent) => { event.preventDefault(); execute(async () => { await request(category.id ? `/admin/categories/${category.id}` : '/admin/categories', { method: category.id ? 'PUT' : 'POST', body: JSON.stringify({ name: category.name, slug: category.slug }) }); setCategory({ id: 0, name: '', slug: '' }); await load('categories'); }); };
  const orderRead = useRef(0);
  const fetchOrder = async (id: number) => {
    const read = ++orderRead.current;
    const data = await request<{ order: Order; payments: PaymentRow[]; transactions?: any[] } & OrderExtras & Partial<OrderCommerce>>(`/admin/orders/${id}`);
    if (read !== orderRead.current) return;
    setSelectedOrder(data.order); setOrderCommerce({ pricing: data.pricing ?? null, returns: data.returns ?? [] }); setPayments(data.payments); setTransactions(data.transactions || []); setExtras({ delivery: data.delivery, events: data.events, courierLocation: data.courierLocation, courierRating: data.courierRating, reviews: data.reviews }); };
  // Opening an order marks it seen for this person (badge «unread», synced to their other devices).
  const openOrder = (id: number) => execute(async () => { await fetchOrder(id); void request(`/admin/orders/${id}/view`, { method: 'POST' }).catch(() => undefined); }, '');
  /** A change arrived from the server: reload what is on screen without spinners or messages. */
  const missed = useRef(false), quietly = useRef(refreshQuietly); quietly.current = refreshQuietly;
  useEffect(() => { const shown = () => { if (missed.current) void quietly.current(); }; document.addEventListener('visibilitychange', shown); return () => document.removeEventListener('visibilitychange', shown); }, []);
  async function refreshQuietly() {
    if (!me || me.role === 'courier') return;
    // Nobody is looking at a hidden window: the badges are already right, the screen follows when the window is opened again.
    if (document.visibilityState !== 'visible') { missed.current = true; return; }
    missed.current = false;
    try { if (view === 'dashboard' || view === 'orders') await loadChanged(view); if (selectedOrder) await fetchOrder(selectedOrder.id); } catch { /* next signal retries */ }
  }
  const quickStatus = (order: Order, next: string) => execute(async () => { await request(`/admin/orders/${order.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) }); await load(view, page); }, next === 'confirmed' ? 'Buyurtma tasdiqlandi' : `${order.orderNumber}: ${(order.fulfillment === 'pickup' && pickupStatusNames[next]) || statusNames[next] || next}`);
  const applyStatus = (order: Order, next: string) => execute(async () => { await request(`/admin/orders/${order.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: next }) }); await openOrder(order.id); await load('orders'); });
  // Cancelling cannot be undone (no transition leaves «Bekor qilingan»), so it always asks first.
  const status = (next: string) => { if (!selectedOrder) return; const order = selectedOrder; if (next !== 'cancelled') { applyStatus(order, next); return; } setConfirmBox({ title: 'Buyurtmani bekor qilish', text: `${order.orderNumber} bekor qilinadi va mijoz ilovasida «Bekor qilingan» boʻladi. Bu holatdan qaytib boʻlmaydi.`, label: 'Ha, bekor qilish', cancel: 'Orqaga', run: () => applyStatus(order, next) }); };
  const runExport = (what: 'products' | 'orders') => execute(async () => {
    const r = what === 'products' ? await exportProducts(request) : await exportOrders(request, orderParams(), { status: statusNames, payment: paymentStatusNames, method: paymentMethodNames });
    setMessage(r.via === 'share' ? `${r.count} ta qator ulashish oynasiga yuborildi` : `${r.count} ta qator CSV faylga saqlandi`);
  }, '');
  /** Show/hide and «Tanlangan» for many products at once; «Qaytarish» puts back each product's previous value. */
  const bulk = (ids: number[], action: BulkAction) => execute(async () => {
    const before = products.filter(p => ids.includes(p.id));
    await request('/admin/products/bulk', { method: 'POST', body: JSON.stringify({ ids, action }) });
    setSelected([]); await load('products');
    const flag = action === 'activate' || action === 'hide' ? 'active' : 'featured';
    const groups: [BulkAction, number[]][] = flag === 'active' ? [['activate', before.filter(p => p.active).map(p => p.id)], ['hide', before.filter(p => !p.active).map(p => p.id)]] : [['feature', before.filter(p => p.featured).map(p => p.id)], ['unfeature', before.filter(p => !p.featured).map(p => p.id)]];
    setUndo({ text: `${ids.length} ta mahsulot ${bulkDone[action]}`, run: async () => { for (const [a, list] of groups) if (list.length) await request('/admin/products/bulk', { method: 'POST', body: JSON.stringify({ ids: list, action: a }) }); await load('products'); } });
  }, '');
  const hideProducts = (ids: number[], label: string) => setConfirmBox({ title: ids.length > 1 ? `${ids.length} ta mahsulotni yashirish` : 'Mahsulotni yashirish', text: `${label} katalogdan yashiriladi. Mavjud buyurtmalar oʻzgarmaydi; 8 soniya ichida «Qaytarish» bilan bekor qilish mumkin.`, label: 'Yashirish', run: () => bulk(ids, 'hide') });
  /** Copy of a product as a new, hidden draft: same texts, photos, options and prices; stock 0 and a unique slug. */
  const duplicateProduct = (p: Product) => execute(async () => {
    const { product: full } = await request<{ product: Product & { variants?: VariantDraft[] } }>(`/admin/products/${p.id}`);
    const tag = Date.now().toString(36).slice(-4);
    setProduct({ ...emptyProduct, ...full, id: undefined, name: `${full.name} (nusxa)`.slice(0, 160), slug: `${full.slug.slice(0, 80)}-nusxa-${tag}`, stock: 0, active: false, featured: false, comparePrice: full.comparePrice || 0, options: full.options || [], attributes: full.attributes || [], variants: (full.variants || []).map(v => ({ options: v.options, price: v.price, comparePrice: v.comparePrice, stock: 0, image: v.image, active: v.active })) });
    setEditingProduct(true);
  }, '');
  const selectAll = (on: boolean) => setSelected(on ? products.map(p => p.id) : []);
  const toggleSelect = (id: number) => setSelected(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  const removeProduct = (p: Product) => hideProducts([p.id], `«${p.name}»`);
  const removeCategory = (cat: Category) => setConfirmBox({ title: 'Kategoriyani oʻchirish', text: `«${cat.name}» kategoriyasi oʻchiriladi.`, label: 'Oʻchirish', run: () => execute(async () => { await request(`/admin/categories/${cat.id}`, { method: 'DELETE' }); await load('categories'); }) });
  const closeProduct = useCallback(() => setEditingProduct(false), []);
  const closeAdjust = useCallback(() => setAdjust({ id: 0, delta: 0, reason: '' }), []);
  const closeOrder = useCallback(() => { ++orderRead.current; setSelectedOrder(null); setExtras(null); }, []);
  const closeConfirm = useCallback(() => setConfirmBox(null), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  // Android Back: drawer first, then from any section back to «Boshqaruv».
  useBackClose(menuOpen, () => setMenuOpen(false));
  useBackClose(!!me && me.role !== 'courier' && view !== 'dashboard', () => changeView('dashboard'));
  useEffect(() => { if (!menuOpen) return; const key = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMenu(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [menuOpen, closeMenu]);
  // Desktop keyboard shortcuts (Phase 04.1). Never while typing in a field or while a dialog is open; Ctrl/⌘ K always searches.
  useEffect(() => {
    if (!me || me.role === 'courier') return;
    let g = 0;
    const jumps: Record<string, View> = { d: 'dashboard', o: 'orders', p: 'products', k: 'categories', c: 'couriers', s: 'settings', a: 'analytics' };
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); return; }
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) || document.querySelector('.modal-backdrop')) return;
      const key = e.key.toLowerCase();
      if (g && Date.now() - g < 1500) { g = 0; const target = jumps[key]; if (target && allowedView(target, role)) { e.preventDefault(); changeView(target); } return; }
      if (key === 'g') { g = Date.now(); return; }
      if (e.key === '/') { e.preventDefault(); setSearchOpen(true); }
      else if (e.key === '?') { e.preventDefault(); setKeysOpen(true); }
      else if (key === 'n' && view === 'products') { e.preventDefault(); openProduct(); }
      else if (key === 'r' && ['dashboard', 'orders', 'products'].includes(view)) { e.preventDefault(); execute(() => load(view, page), ''); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [me, role, view, page, paymentFilter, orderStatus, orderSort, orderQuery, productFilter, productSort, productQuery]);

  if (!token && locked) return <main className="login-page"><div className="login-card">
    <div className="login-brand"><BrandMark size={56} brand={brand} dark={darkTheme} /><div><h1>{brand.name}</h1><p>Ilova qulflangan. Shu telefonda yoqilgan barmoq izi bilan oching.</p></div></div>
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}
    <button className="btn btn-primary btn-lg btn-block" onClick={unlock}><Icon name="fingerprint" size={22} />Barmoq izi bilan ochish</button>
    <button className="btn btn-quiet btn-block" onClick={() => { setLocked(false); setError(''); }}>Parol bilan kirish</button>
  </div></main>;
  if (token && !me) return <main className="login-page"><div className="login-card center-card">{error ? <><div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div><button className="btn btn-secondary" onClick={() => { setError(''); const t = token; setToken(''); setTimeout(() => setToken(t)); }}>Qayta urinish</button><button className="btn btn-quiet" onClick={() => { nativePushSignedIn(false); adminToken.clear(); void desktopSession.clear().then(() => resetStaff()); }}>Chiqish</button></> : <><span className="spinner" /><span className="t-muted">Yuklanmoqda...</span></>}</div></main>;
  if (token && me?.role === 'courier') return <><UpdateBanner request={request} /><CourierApp request={request} me={me} liveAuth={{ api: API, token }} onLogout={logout} onLock={canLock ? lockApp : undefined} mapsKey={mapsKey || undefined} securityPanel={securityPanel} connected={live.connected} syncVersion={live.info?.version} latestNotice={live.info?.latestNotice} unreadNotices={centreOn ? counters.notices : undefined} /></>;
  if (!token && challenge) return <main className="login-page"><SecondStep send={secondStep} onCancel={() => { setChallenge(''); setError(''); }} /></main>;
  if (!token && staffRecovery) return <main className="login-page"><form className="login-card" onSubmit={e=>{
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const body = JSON.stringify({email:data.get("email"),code:data.get("code"),password:data.get("password")});
    void execute(async()=>{
      await request('/admin/staff-recovery',{method:'POST',body});
      setStaffRecovery(false);
    },'Parol yangilandi. Yangi parol bilan kiring.');
  }}>
    <h1>Xodim parolini tiklash</h1>
    {error && <p role="alert">{error}</p>}
    <Field label="Login"><input className="input" name="email" type="email" required autoComplete="username"/></Field>
    <Field label="Egasidan olingan bir martalik kod"><input className="input" type="password" name="code" required autoComplete="one-time-code"/></Field>
    <Field label="Yangi parol" hint="Kamida 10 ta belgi"><input className="input" name="password" type="password" minLength={10} maxLength={200} required autoComplete="new-password"/></Field>
    <button className="btn btn-primary" disabled={busy}>Parolni saqlash</button>
    <button type="button" className="btn btn-quiet" onClick={()=>{setStaffRecovery(false);setError('');}}>Orqaga</button>
  </form></main>;
  if (!token && recovering) return <main className="login-page"><RecoverOwner request={request} onBack={text => { setRecovering(false); setError(''); setMessage(text); }} /></main>;
  if (!token) return <main className="login-page">
    <form className="login-card" onSubmit={login}>
      <div className="login-brand"><BrandMark size={56} brand={brand} dark={darkTheme} /><div><h1>{brand.name}</h1><p>Boshqaruv paneliga kirish</p></div></div>
      {error && <div className="banner banner-error" role="alert"><Icon name={error === NETWORK_MESSAGE ? 'wifiOff' : 'alert'} size={20} /><div>{error}</div></div>}
      <Field label="Email"><input className="input" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={email} onChange={e => setEmail(e.target.value)} onBlur={() => setEmail(v => v.trim().toLowerCase())} required autoComplete="username" placeholder="ism@fayzmarket.uz" /></Field>
      <Field label="Parol"><span className="password-field"><input className="input" type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><button type="button" className="icon-btn" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Parolni yashirish' : 'Parolni koʻrsatish'} aria-pressed={showPassword}><Icon name="eye" size={20} /></button></span></Field>
      <button className="btn btn-primary btn-lg btn-block" disabled={busy}>{busy ? <><span className="spinner" />Tekshirilmoqda...</> : 'Kirish'}</button>
      {message && <p className="t-caption" role="status">{message}</p>}
      <button type="button" className="btn btn-quiet" onClick={()=>{setStaffRecovery(true);setError('');setPassword('');}}>Xodim parolini tiklash</button>
      {publicSettings.feature_owner_recovery === '1' && publicSettings.feature_admin_2fa === '1' && <button type="button" className="btn btn-quiet btn-block" onClick={() => { setRecovering(true); setError(''); }}>Ega parolini tiklash</button>}
    </form>
    <p className="login-foot">Fayz Market V2 · versiya {import.meta.env.VITE_APP_VERSION || ''}</p>
  </main>;

  const current = views.find(v => v[0] === view)!;
  const pages = Math.max(1, Math.ceil(total / 20));
  const loading = busy && loaded !== view;
  const retry = <button className="btn btn-sm btn-secondary" onClick={() => execute(() => load(view, page), '')}><Icon name="refresh" size={16} />Qayta urinish</button>;
  const maxDay = Math.max(1, ...(report?.daily.map(d => d.total) || [1]));

  return <div className="shell">
    {busy && <div className="progress" aria-hidden="true" />}
    <aside className={`sidebar${menuOpen ? ' open' : ''}`} aria-label="Boʻlimlar">
      <div className="side-brand"><BrandMark size={40} brand={brand} dark={darkTheme} /><div><strong className="side-title-phone">Barcha boʻlimlar</strong><strong className="side-title-desk">{brand.name}</strong><span>Boshqaruv paneli</span></div><button className="icon-btn side-close" onClick={closeMenu} aria-label="Menyuni yopish"><Icon name="close" /></button></div>
      {/* Phone: «Barcha boʻlimlar» sheet (mockup admin 24). Desktop: icon rail with 2 s hints (mockup admin 23). */}
      <nav className="side-nav">{visibleViews.map(([key, label, icon, hint]) => <HintButton key={key} hint={label} hintText={hint} hintIcon={<Icon name={icon} size={20} />} className={view === key ? 'active' : ''} aria-current={view === key ? 'page' : undefined} onClick={() => changeView(key)} aria-label={key === 'orders' && pending ? `${label}: ${pending} ta tasdiqlanmagan, ${unread} tasi koʻrilmagan` : label}><span className="nav-ico"><Icon name={icon} size={20} /></span><span className="nav-text"><span>{label}</span><span className="nav-sub">{hint}</span></span>{key === 'orders' && pending > 0 && <span className={`count-badge${unread ? ' unread' : ''}`} aria-hidden="true">{badgeText(pending)}</span>}<Icon name="chevron" size={18} className="nav-chev" /></HintButton>)}</nav>
      <div className="side-foot"><div className="side-user"><span className="avatar-sm"><Icon name="user" size={18} /></span><div><span className="t-caption">{me?.name || me?.email || 'Rol'}</span><strong>{roleNames[role] || role}</strong></div></div>{canLock && <HintButton className="btn btn-secondary btn-block" onClick={lockApp} disabled={busy} hint="Ilovani qulflash"><Icon name="lock" size={18} /><span className="nav-text">Ilovani qulflash</span></HintButton>}<HintButton className="btn btn-quiet btn-block" onClick={logout} hint="Hisobdan chiqish" disabled={busy} title="Sessiya yopiladi, barmoq izi bilan kirish oʻchadi"><Icon name="logout" size={18} /><span className="nav-text">Hisobdan chiqish</span></HintButton></div>
    </aside>
    <div className={`drawer-backdrop${menuOpen ? ' show' : ''}`} data-open={menuOpen} onClick={closeMenu} aria-hidden="true" />
    <div className="content">
      <header className="topbar glass">
        <div className="topbar-brand"><BrandMark size={40} brand={brand} dark={darkTheme} /><div><strong>{brand.name}</strong><span>Boshqaruv paneli</span></div></div>
        <div className="topbar-actions">
          {view === 'products' && <button className="btn btn-primary" onClick={() => openProduct()} disabled={busy}><Icon name="plus" size={18} /><span className="hide-xs">Mahsulot qoʻshish</span><span className="visually-hidden show-xs-sr">Mahsulot qoʻshish</span></button>}
          <HintButton hint="Qidirish" hintText="Buyurtma, mijoz, telefon, mahsulot yoki boʻlim (Ctrl/⌘ K)" className="icon-btn search-btn" onClick={() => setSearchOpen(true)}><Icon name="search" size={20} /></HintButton>
          <HintButton hint="Klaviatura yorliqlari" hintText="Tezkor tugmalar roʻyxati (?)" className="icon-btn desktop-only keys-btn" onClick={() => setKeysOpen(true)}><Icon name="key" size={20} /></HintButton>
          {(view === 'dashboard' || view === 'orders') && <HintButton hint="Yangilash" hintText="Roʻyxatni serverdan qayta oladi" className="icon-btn" onClick={() => execute(() => load(view, page), '')} disabled={busy}><Icon name="refresh" size={20} /></HintButton>}
          <HintButton hint="Bildirishnomalar" hintText="Yangi buyurtma xabarlari va qurilma ruxsati" className="icon-btn bell-btn" onClick={() => setBellOpen(true)}><Icon name="bell" size={22} />{bell > 0 && <span className="count-badge on-icon unread" aria-hidden="true">{badgeText(bell)}</span>}</HintButton>
          <HintButton hint="Barcha boʻlimlar" hintText="Statistika, mahsulotlar, sozlamalar va boshqalar" className="icon-btn menu-btn" onClick={() => setMenuOpen(true)} aria-label={pending ? `Menyu: ${pending} ta tasdiqlanmagan buyurtma` : 'Menyu'} aria-expanded={menuOpen}><Icon name="menu" />{pending > 0 && <span className={`count-badge on-icon${unread ? ' unread' : ''}`} aria-hidden="true">{badgeText(pending)}</span>}</HintButton>
        </div>
      </header>
      {error && !(view === 'settings' && loaded !== 'settings') && <div className="banner banner-error page-banner" role="alert"><Icon name={error === NETWORK_MESSAGE ? 'wifiOff' : 'alert'} size={20} /><div><strong>{error === NETWORK_MESSAGE ? 'Aloqa yoʻq' : 'Amal bajarilmadi'}</strong>{error}<div className="banner-actions">{retry}</div></div></div>}
      {/* «Savdo va tushum» answers at first sight: there new orders stay on the bell and the order badge. */}
      {notices.length > 0 && view !== 'finance' && <div className="notice-stack">{notices.slice(0, 3).map(n => <div key={n.id} className="banner banner-info notice" role="status"><Icon name="bell" size={20} /><div><strong>{n.title}</strong>{n.body}<div className="banner-actions">{(n.orderId || n.caseId) && <button className="btn btn-sm btn-primary" onClick={() => { setNotices(old => old.filter(x => x.id !== n.id)); if (centreOn) void request('/admin/notifications/read', { method: 'POST', body: JSON.stringify({ id: n.id }) }).catch(() => undefined); if (n.caseId) openCase(n.caseId); else openOrder(n.orderId!); }}>Ochish</button>}<button className="btn btn-sm btn-secondary" onClick={() => setNotices(old => old.filter(x => x.id !== n.id))}>Yopish</button></div></div></div>)}</div>}
      <UpdateBanner request={request} />
      <div className="page-head"><div className="topbar-title"><h1>{current[1]}</h1><p>{current[3]}</p></div><span className="page-icon" aria-hidden="true"><Icon name={current[2]} size={22} /></span></div>
      <main className="view" key={view}>

        {view === 'dashboard' && <>
          {financeOpen && <button type="button" className="fin-entry glass" onClick={() => changeView('finance')}><span className="row-chip" aria-hidden="true"><Icon name="wallet" size={22} /></span><span><strong>Savdo va tushum</strong><span className="t-caption">Qancha pul tushdi, qaytarildi va hali olinmagan</span></span><Icon name="chevron" size={18} /></button>}
          <DashboardOverview request={request} pending={pending} orders={orders} statusNames={statusNames} onOpenOrder={openOrder} onAllOrders={() => changeView('orders')} onStats={allowedView('analytics', role) ? () => changeView('analytics') : undefined} today={report?.today} stock={report?.inventory} awaiting={counters.awaitingPayment || 0} onFocus={focusOn} />
          <h2 className="t-h2 section-title">Savdo va ombor</h2>
          <div className="metrics">
            <MetricCard icon="receipt" label="Buyurtmalar" loading={!report} value={report?.orders.orders ?? '—'} caption="Barcha holatlar" />
            <MetricCard icon="tag" label="Buyurtma summasi" loading={!report} value={report ? money(report.orders.ordered_total) : '—'} caption={report ? <>Yetkazilgan: <span className="num">{money(report.orders.delivered_total)}</span></> : 'Bekor qilinganlarsiz'} />
            <MetricCard icon="wallet" label="Qabul qilingan toʻlov" loading={!report} value={report ? money(report.payments.received_total) : '—'} caption={report?.payments.verifying ? <>Tekshirilmoqda: <span className="num">{report.payments.verifying}</span> ta buyurtma</> : 'Qayd etilgan va onlayn tasdiqlangan'} />
            <MetricCard icon="box" label="Faol mahsulotlar" loading={!report} value={report?.inventory.products ?? '—'} caption={report ? <>Omborda: <span className="num">{report.inventory.units}</span> dona</> : 'Katalogda koʻrinadi'} />
          </div>
          <Panel title="Kunlik savdo" subtitle="Oxirgi 30 kun, bekor qilingan buyurtmalarsiz">
            {report && !report.daily.length ? <EmptyState icon="chart" title="Hali savdo yoʻq" text="Birinchi buyurtma tushganda kunlik savdo shu yerda koʻrinadi." /> :
              <div className="table-wrap flush"><table className="table"><thead><tr><th>Sana</th><th className="r">Buyurtmalar</th><th className="bar-col">Jami</th></tr></thead><tbody>
                {!report && [0, 1, 2].map(i => <tr key={i}><td colSpan={3}><div className="skeleton" style={{ height: 14 }} /></td></tr>)}
                {report?.daily.map(row => <tr key={row.day}><td className="nowrap">{formatDay(row.day)}</td><td className="r num">{row.orders}</td><td className="bar-col"><div className="bar-cell"><span className="bar" style={{ width: `${Math.max(3, (row.total / maxDay) * 100)}%` }} /><span className="num">{money(row.total)}</span></div></td></tr>)}
              </tbody></table></div>}
          </Panel>
        </>}

        {view === 'analytics' && <AnalyticsView request={request} role={role} />}

        {view === 'products' && <>
          <div className="list-tools">
            <label className="search-input"><Icon name="search" size={18} /><input className="input" type="search" value={productQ} onChange={e => { setProductQ(e.target.value); setPage(1); }} placeholder="Nomi, slug yoki id" aria-label="Mahsulot qidirish" /></label>
            <select className="input" value={productSort} onChange={e => { setProductSort(e.target.value); setPage(1); }} aria-label="Saralash"><option value="newest">Avval yangilari</option><option value="name">Nomi boʻyicha (A–Z)</option><option value="price">Avval arzonlari</option><option value="stock">Avval qoldigʻi kamlari</option></select>
            <div className="tool-acts"><HintButton hint="Eksport (CSV)" hintText="Barcha mahsulotlar: Excel ochadigan CSV fayl" className="btn btn-secondary" onClick={() => runExport('products')} disabled={busy}><Icon name="download" size={18} /><span>Eksport</span></HintButton><HintButton hint="Import (CSV)" hintText="Narx va qoldiqni fayldan yangilash, oldindan koʻrib chiqib" className="btn btn-secondary" onClick={() => setImportOpen(true)} disabled={busy}><Icon name="upload" size={18} /><span>Import</span></HintButton></div>
          </div>
          <div className="chips-row" role="group" aria-label="Mahsulot holati">{productFilters.map(([key, label]) => <button key={key} type="button" className={`chip${productFilter === key ? ' active' : ''}`} aria-pressed={productFilter === key} onClick={() => { setProductFilter(key); setPage(1); }}>{label}</button>)}</div>
          <div className="list-meta"><span className="select-all"><label className="check"><input type="checkbox" checked={!!products.length && selected.length === products.length} onChange={e => selectAll(e.target.checked)} aria-label="Sahifadagi hammasini tanlash" disabled={!products.length} /><span className="check-box" aria-hidden="true" /></label><span className="num">{loading ? 'Yuklanmoqda...' : `${total} ta mahsulot`}</span></span>{pages > 1 && <span className="num">{page}-sahifa</span>}</div>
          {selected.length > 0 && <div className="bulk-bar" role="toolbar" aria-label="Tanlangan mahsulotlar bilan">
            <strong className="num">{selected.length} ta tanlandi</strong>
            <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => bulk(selected, 'activate')}><Icon name="eye" size={16} />Koʻrsatish</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => hideProducts(selected, `${selected.length} ta mahsulot`)}><Icon name="lock" size={16} />Yashirish</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => bulk(selected, 'feature')}><Icon name="star" size={16} />Tanlanganga</button>
            <button type="button" className="btn btn-sm btn-secondary" disabled={busy} onClick={() => bulk(selected, 'unfeature')}>Tanlangandan olish</button>
            <button type="button" className="btn btn-sm btn-quiet" onClick={() => setSelected([])}>Bekor qilish</button>
          </div>}
          {!loading && loaded === 'products' && !products.length ? <Panel>{(productQ.trim() || productFilter) ? <EmptyState icon="search" title="Mos mahsulot topilmadi" text="Qidiruv yoki filtrni oʻzgartiring." action={<button className="btn btn-secondary" onClick={() => { setProductQ(''); setProductFilter(''); setPage(1); }}>Filtrni tozalash</button>} /> : <EmptyState icon="box" title="Mahsulot yoʻq" text="Birinchi mahsulotni qoʻshing — u mijoz ilovasida koʻrinadi." action={<button className="btn btn-primary" onClick={() => openProduct()}><Icon name="plus" size={18} />Mahsulot qoʻshish</button>} />}</Panel> : <>
            <div className="table-wrap desktop-only"><table className="table products-table"><thead><tr><th className="sel-col"><span className="visually-hidden">Tanlash</span></th><th>Mahsulot</th><th className="r">Narx</th><th className="r">Qoldiq</th><th>Holat</th><th className="r">Amallar</th></tr></thead><tbody>
              {loading && !products.length && [0, 1, 2, 3].map(i => <tr key={i}><td colSpan={6}><div className="skeleton" style={{ height: 40 }} /></td></tr>)}
              {products.map(p => <tr key={p.id} className={selected.includes(p.id) ? 'selected' : undefined}><td className="sel-col"><label className="check"><input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggleSelect(p.id)} aria-label={`${p.name}: tanlash`} /><span className="check-box" aria-hidden="true" /></label></td><td><div className="prod-cell"><Thumb src={p.images[0]} /><div><strong>{p.name}</strong><span className="t-caption">{p.categoryName}</span></div></div></td><td className="r num nowrap">{p.variantCount ? <>{money(p.priceFrom ?? p.price)}<span className="t-caption">{p.priceTo && p.priceTo !== p.priceFrom ? ` – ${money(p.priceTo)}` : ''}</span></> : money(p.price)}</td><td className={`r num${p.stock ? '' : ' danger-text'}`}>{p.stock}{p.variantCount ? <span className="t-caption"> · {p.variantCount} variant</span> : null}</td><td><div className="badges"><span className={`badge ${p.active ? 'badge-ok' : ''}`}>{p.active ? 'Faol' : 'Yashirin'}</span>{p.featured && <span className="badge badge-confirmed plain">Tanlangan</span>}<StockBadge state={stockState(p)} /></div></td><td className="r"><div className="acts">
                <IconAction icon="edit" label="Tahrirlash" onClick={() => openProduct(p)} disabled={busy} compact />
                {!p.variantCount && <IconAction icon="tag" label="Narx" onClick={() => setPriceFor(p)} disabled={busy} compact />}
                <IconAction icon="box" label="Qoldiq" onClick={() => openAdjust(p)} disabled={busy} compact />
                <IconAction icon="layers" label="Nusxa olish" onClick={() => duplicateProduct(p)} disabled={busy} compact />
                {p.active ? <IconAction icon="trash" label="Yashirish" tone="danger" onClick={() => removeProduct(p)} disabled={busy} compact /> : <IconAction icon="eye" label="Koʻrsatish" onClick={() => bulk([p.id], 'activate')} disabled={busy} compact />}
              </div></td></tr>)}
            </tbody></table></div>
            <div className="cards mobile-only">
              {loading && !products.length && [0, 1, 2].map(i => <div key={i} className="m-card"><div className="skeleton" style={{ height: 64 }} /></div>)}
              {products.map(p => <article key={p.id} className={`m-card${selected.includes(p.id) ? ' selected' : ''}`}>
                <div className="m-card-top"><Thumb src={p.images[0]} size={64} /><div className="m-card-main"><strong>{p.name}</strong><span className="t-caption">{p.categoryName}</span><div className="badges"><span className={`badge ${p.active ? 'badge-ok' : ''}`}>{p.active ? 'Faol' : 'Yashirin'}</span>{p.featured && <span className="badge badge-confirmed plain">Tanlangan</span>}<StockBadge state={stockState(p)} /></div></div><label className="check card-check"><input type="checkbox" checked={selected.includes(p.id)} onChange={() => toggleSelect(p.id)} aria-label={`${p.name}: tanlash`} /><span className="check-box" aria-hidden="true" /></label></div>
                <dl className="m-card-facts"><div><dt>Narx</dt><dd className="num">{money(p.price)}</dd></div><div><dt>Qoldiq</dt><dd className={`num${p.stock ? '' : ' danger-text'}`}>{p.stock} dona</dd></div></dl>
                <div className="acts acts-grid">
                  <IconAction icon="edit" label="Tahrirlash" onClick={() => openProduct(p)} disabled={busy} />
                  {!p.variantCount && <IconAction icon="tag" label="Narx" onClick={() => setPriceFor(p)} disabled={busy} />}
                  <IconAction icon="box" label="Qoldiq" onClick={() => openAdjust(p)} disabled={busy} />
                  <IconAction icon="layers" label="Nusxa" onClick={() => duplicateProduct(p)} disabled={busy} />
                  {p.active ? <IconAction icon="trash" label="Yashirish" tone="danger" onClick={() => removeProduct(p)} disabled={busy} /> : <IconAction icon="eye" label="Koʻrsatish" onClick={() => bulk([p.id], 'activate')} disabled={busy} />}
                </div>
              </article>)}
            </div>
            <Pagination page={page} total={total} setPage={setPage} />
          </>}
        </>}

        {view === 'categories' && <div className="split">
          <Panel title={category.id ? 'Kategoriyani tahrirlash' : 'Kategoriya qoʻshish'} subtitle="Slug — havoladagi nom: kichik lotin harflari va chiziqcha" className="sticky-panel">
            <form className="form-stack" onSubmit={saveCategory}>
              <Field label="Nomi"><input className="input" value={category.name} onChange={e => setCategory({ ...category, name: e.target.value })} minLength={2} required placeholder="Masalan: Soatlar" /></Field>
              <Field label="Slug"><input className="input" value={category.slug} onChange={e => setCategory({ ...category, slug: e.target.value.toLowerCase() })} pattern="[a-z0-9]+(-[a-z0-9]+)*" required placeholder="soatlar" /></Field>
              <div className="form-actions"><button className="btn btn-primary" disabled={busy}>Saqlash</button>{category.id > 0 && <button type="button" className="btn btn-quiet" onClick={() => setCategory({ id: 0, name: '', slug: '' })}>Bekor qilish</button>}</div>
            </form>
          </Panel>
          <Panel title="Barcha kategoriyalar" subtitle={`${categories.length} ta`}>
            {!categories.length ? <EmptyState icon="layers" title="Kategoriya yoʻq" text="Mahsulot qoʻshishdan oldin kamida bitta kategoriya yarating." /> :
              <ul className="rows">{categories.map(cat => <li key={cat.id} className={category.id === cat.id ? 'editing' : ''}><span className="row-initial" aria-hidden="true">{cat.name.slice(0, 1)}</span><div className="row-main"><strong>{cat.name}</strong><span className="t-caption">{cat.slug}</span></div><div className="acts"><IconAction icon="edit" label="Tahrirlash" onClick={() => setCategory(cat)} disabled={busy} />{role === 'owner' && <IconAction icon="trash" label="Oʻchirish" tone="danger" onClick={() => removeCategory(cat)} disabled={busy} />}</div></li>)}</ul>}
          </Panel>
        </div>}

        {view === 'orders' && <>
          {(pending > 0 || (counters.awaitingPayment || 0) > 0) && <div className="order-counters" role="status"><span><b className="num">{pending}</b> ta tasdiqlanmagan</span><span><b className="num">{unread}</b> tasi koʻrilmagan</span>{(counters.awaitingPayment || 0) > 0 && <button type="button" className="link-btn" onClick={() => { setPage(1); setPaymentFilter('pending'); }}><b className="num">{counters.awaitingPayment}</b> ta yetkazilgan, toʻlovi tasdiqlanmagan</button>}</div>}
          <div className="list-tools">
            <label className="search-input"><Icon name="search" size={18} /><input className="input" type="search" value={orderQ} onChange={e => { setOrderQ(e.target.value); setPage(1); }} placeholder="Raqam, mijoz yoki telefon" aria-label="Buyurtma qidirish" /></label>
            <select className="input" value={orderStatus} onChange={e => { setOrderStatus(e.target.value); setPage(1); }} aria-label="Buyurtma holati">{orderStatusFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
            <select className="input" value={orderSort} onChange={e => { setOrderSort(e.target.value); setPage(1); }} aria-label="Tartib"><option value="newest">Avval yangilari</option><option value="oldest">Avval eskilari (navbat)</option></select>
            {role === 'owner' && <div className="tool-acts"><HintButton hint="Eksport (CSV)" hintText="Joriy filtr boʻyicha buyurtmalar. Mijoz telefoni bor — faylni ehtiyot qiling" className="btn btn-secondary" onClick={() => runExport('orders')} disabled={busy}><Icon name="download" size={18} /><span>Eksport</span></HintButton></div>}
          </div>
          <div className="list-meta"><span className="num">{loading ? 'Yuklanmoqda...' : `${total} ta buyurtma`}</span><div className="chips-row" role="group" aria-label="Toʻlov holati boʻyicha">{paymentFilters.map(([key, label]) => <button key={key} type="button" className={`chip${paymentFilter === key ? ' active' : ''}`} aria-pressed={paymentFilter === key} onClick={() => { setPage(1); setPaymentFilter(key); }}>{label}</button>)}</div></div>
          {!loading && loaded === 'orders' && !orders.length ? <Panel>{(orderQ.trim() || orderStatus || paymentFilter) ? <EmptyState icon="search" title="Mos buyurtma topilmadi" text="Qidiruv yoki filtrni oʻzgartiring." action={<button className="btn btn-secondary" onClick={() => { setOrderQ(''); setOrderStatus(''); setPaymentFilter(''); setPage(1); }}>Filtrni tozalash</button>} /> : <EmptyState icon="receipt" title="Buyurtma yoʻq" text="Mijoz ilovasidan tushgan buyurtmalar shu yerda koʻrinadi." />}</Panel> : <>
            <div className="table-wrap desktop-only"><table className="table clickable orders-table"><thead><tr><th>Raqam va sana</th><th>Xaridor</th><th>Holat va toʻlov</th><th className="r">Jami</th><th className="r">Keyingi amal</th></tr></thead><tbody>
              {loading && !orders.length && [0, 1, 2].map(i => <tr key={i}><td colSpan={5}><div className="skeleton" style={{ height: 28 }} /></td></tr>)}
              {orders.map(order => { const next = quickNext(order); return <tr key={order.id} className={order.status === 'new' && order.seen === false ? 'unseen' : undefined} onClick={() => openOrder(order.id)}><td><div className="stack"><span className="num strong nowrap">{order.status === 'new' && order.seen === false && <span className="unseen-dot" title="Koʻrilmagan" aria-label="Koʻrilmagan" />}{order.orderNumber}</span><span className="t-caption nowrap">{formatDateTime(order.createdAt)}</span></div></td><td><div className="stack"><span>{order.customerName}</span><span className="t-caption num">{order.phone}</span></div></td><td><div className="stack"><span className={`badge badge-${order.status}`}>{(order.fulfillment === 'pickup' && pickupStatusNames[order.status]) || statusNames[order.status] || order.status}</span><span className={`badge plain badge-${paymentStatusBadge[order.paymentStatus || 'pending']}`}>{paymentStatusNames[order.paymentStatus || 'pending']}</span><span className="t-caption">{paymentMethodNames[order.paymentMethod || 'cash']}{order.fulfillment === 'pickup' ? ' · olib ketish' : order.courierName ? ` · ${order.courierName}, ${deliveryNames[order.deliveryStatus || ''] || ''}` : ''}</span></div></td><td className="r num nowrap strong">{money(order.total)}</td><td className="r"><div className="acts">{next && <button className="btn btn-sm btn-primary" onClick={e => { e.stopPropagation(); quickStatus(order, next[0]); }} disabled={busy}>{next[1]}</button>}<HintButton hint="Koʻrish" hintText="Buyurtma tafsiloti" className="act act-icon" onClick={e => { e.stopPropagation(); openOrder(order.id); }} disabled={busy}><Icon name="eye" size={17} /></HintButton></div></td></tr>; })}
            </tbody></table></div>
            <div className="cards mobile-only">
              {orders.map(order => <article key={order.id} className={`m-card${order.status === 'new' && order.seen === false ? ' unseen' : ''}`}>
                <div className="m-card-row"><div className="stack"><strong className="num">{order.status === 'new' && order.seen === false && <span className="unseen-dot" title="Koʻrilmagan" aria-label="Koʻrilmagan" />}{order.orderNumber}</strong><span className="t-caption">{formatDateTime(order.createdAt)}</span></div><span className={`badge badge-${order.status}`}>{statusNames[order.status] || order.status}</span></div>
                <dl className="m-card-facts"><div><dt>Xaridor</dt><dd>{order.customerName}<span className="t-caption num">{order.phone}</span></dd></div><div><dt>Jami</dt><dd className="num">{money(order.total)}</dd></div><div><dt>Toʻlov</dt><dd><span className={`badge plain badge-${paymentStatusBadge[order.paymentStatus || 'pending']}`}>{paymentStatusNames[order.paymentStatus || 'pending']}</span><span className="t-caption">{paymentMethodNames[order.paymentMethod || 'cash']}{order.fulfillment === 'pickup' ? ' · olib ketish' : ''}</span></dd></div></dl>
                {order.courierName && <span className="t-caption"><Icon name="courier" size={14} /> {order.courierName} · {deliveryNames[order.deliveryStatus || ''] || ''}</span>}
                {/* Next action at a glance (mockup admin 03): a new order is confirmed with the same server rule as in the detail. */}
                <div className="card-acts">{(() => { const next = quickNext(order); return next && <button className="btn btn-primary" onClick={() => quickStatus(order, next[0])} disabled={busy}><Icon name="check" size={18} />{next[1]}</button>; })()}<button className="btn btn-secondary" onClick={() => openOrder(order.id)} disabled={busy}>Koʻrish</button></div>
              </article>)}
            </div>
            <Pagination page={page} total={total} setPage={setPage} />
          </>}
        </>}

        {view === 'banners' && <BannersView request={request} upload={upload} categories={categories} settings={publicSettings} onDefaultSaved={() => void loadPublic()} />}
        {view === 'promos' && (promotionsOn || loyaltyOn ? <CommerceView request={request} categories={categories} role={role} promotions={promotionsOn} loyalty={loyaltyOn} offer={offer} onOfferDone={() => setOffer(null)} /> : <Panel><EmptyState icon="tag" title="Boʻlim yoqilmagan" text="Aksiya va ballar hozircha oʻchiq." /></Panel>)}
        {view === 'finance' && (financeOpen ? <FinanceView request={request} version={live.info?.version} onOpenOrder={openOrder} /> : <Panel><EmptyState icon="lock" title="Boʻlim yopiq" text="Savdo va tushumni faqat doʻkon egasi koʻradi." /></Panel>)}
        {view === 'inventory' && (stockOpen ? <InventoryView request={request} role={role} caps={stockCaps} onOpenOrder={openOrder} /> : <Panel><EmptyState icon="lock" title="Boʻlim yopiq" text="Ombor boʻlimi yoqilmagan yoki doʻkon egasi sizga ruxsat bermagan." /></Panel>)}
        {view === 'crm' && (crmOpen ? <CrmView key={caseOpen.n} startCase={caseOpen.id || undefined} tick={live.info?.latestNotice} request={request} role={role} caps={crmCaps} promotions={promotionsOn} onOpenOrder={openOrder} onOffer={(people, name) => { setOffer({ people, name }); changeView('promos'); }} onGuests={phone => { setOrderStatus(''); setPaymentFilter(''); setOrderQ(phone); changeView('orders'); }} /> : <Panel><EmptyState icon="lock" title="Boʻlim yopiq" text="Mijozlar boʻlimi yoqilmagan yoki doʻkon egasi sizga ruxsat bermagan." /></Panel>)}
        {view === 'reviews' && <ReviewsView request={request} />}
        {view === 'couriers' && (allowedView('couriers', role) ? <CouriersView request={request} orders={orders} onOpenOrder={openOrder} /> : <Panel><EmptyState icon="lock" title="Ruxsat yoʻq" text="Kuryerlar boʻlimi doʻkon egasi va admin uchun." /></Panel>)}
        {view === 'staff' && (role === 'owner' ? <StaffPanel request={request} meId={me?.id} /> : <Panel><EmptyState icon="lock" title="Ruxsat yoʻq" text="Xodimlarni faqat doʻkon egasi boshqaradi." /></Panel>)}
        {view === 'integrations' && (role === 'owner' ? <IntegrationsView request={request} /> : <Panel><EmptyState icon="lock" title="Ruxsat yoʻq" text="Integratsiyalarni faqat super admin boshqaradi." /></Panel>)}

        {view === 'settings' && (error && loaded !== 'settings' ? <Panel><EmptyState icon={error === NETWORK_MESSAGE ? 'wifiOff' : 'alert'} title="Sozlamalar yuklanmadi" text={error} action={retry} /></Panel> : <div className="settings">
          {role !== 'owner' && <div className="banner banner-info"><Icon name="alert" size={20} /><div>Sozlamalarni faqat doʻkon egasi (super admin) oʻzgartira oladi.</div></div>}
          <SettingsIndex items={[['set-brand', 'palette', 'Brend va koʻrinish', 'Logo va rang mavzusi'], ['set-store', 'pin', 'Doʻkon maʼlumotlari', 'Manzil, aloqa va biz haqimizda'], ['set-map', 'map', 'Xarita', 'Xarita turi, yetkazish hududi, oflayn'], ['set-pay', 'wallet', 'Toʻlov sozlamalari', 'Mavjud toʻlov usullari'], ...(role === 'owner' ? [['set-staff', 'users', 'Xodimlar', 'Rollar va ruxsatlar'] as [string, IconName, string, string]] : []), ['set-notify', 'bell', 'Bildirishnomalar', 'Qurilma sozlamalari'], ['set-security', 'lock', 'Xavfsizlik', 'Parol va kirish'], ...(role === 'owner' ? [['set-release', 'chart', 'Ilova yangilanishi', 'Versiya va xizmat rejimi'] as [string, IconName, string, string]] : [])]} />
          <div id="set-brand" className="anchor" /><BrandPanel request={request} upload={upload} canEdit={role === 'owner'} onSaved={() => void loadPublic()} />
          <div id="set-store" className="anchor" /><AboutPanel request={request} upload={upload} canEdit={role === 'owner'} />
          <StorePanel request={request} canEdit={role === 'owner'} mapsKey={mapsKey || undefined} settings={publicSettings} areaKm={mapsInfo?.deliveryAreaKm ?? null} onSaved={() => { void loadPublic(); void loadMaps(); }} />
          <div id="set-map" className="anchor" /><Panel title="Xarita" subtitle="Qaysi xarita ishlatilmoqda va shu qurilmadagi oflayn paketlar">
            <div className="facts map-status"><div><Icon name="map" size={18} /><span>{mapsInfo?.engine === 'fayz' ? 'Fayz Map Engine — oʻz xarita fayllari (OpenStreetMap maʼlumoti)' : 'Mavjud xarita (OpenFreeMap / Google kaliti boʻlsa Google). Mustaqil xarita hali yoqilmagan.'}</span></div>
              {mapsInfo?.engine === 'fayz' && <div><Icon name="search" size={18} /><span>{mapsInfo.search ? 'Manzil qidiruvi: qurilmada, OSM indeksi' : 'Manzil qidiruvi oʻchiq'}</span></div>}
              <div><Icon name="pin" size={18} /><span>{mapsInfo?.deliveryAreaKm ? `Yetkazish hududi: doʻkondan ${mapsInfo.deliveryAreaKm} km` : 'Yetkazish hududi cheklanmagan'}</span></div></div>
            <OfflineMapsPanel compact />
          </Panel>
          {mapsInfo?.engine === 'fayz' && <><div id="set-nav" className="anchor" /><Panel title="Navigatsiya" subtitle="Qurilmada marshrut, kuryer transporti, yopiq yoʻllar"><NavigationAdminPanel request={request} mapsKey={mapsKey || undefined} /></Panel></>}
          <div id="set-pay" className="anchor" />{role === 'owner' && publicSettings.feature_online_payments === '1' && <PaymentsOverview request={request} tick={live.info?.version || 0} onOpenOrder={openOrder} onIntegrations={() => changeView('integrations')} />}<PaymentSettingsPanel request={request} canEdit={role === 'owner'} settings={publicSettings} onSaved={() => void loadPublic()} openIntegrations={() => changeView('integrations')} />
          <form className="settings-form" onSubmit={e => { e.preventDefault(); execute(() => request('/admin/settings', { method: 'PUT', body: JSON.stringify({ contact_phone: settings.contact_phone, delivery_info: settings.delivery_info }) })); }}>
            <Panel title="Doʻkon bilan aloqa" subtitle="Mijoz ilovasining Profil, Savat va doʻkon xaritasida koʻrinadi">
              <div className="form-grid">
                <Field label="Aloqa telefoni"><input className="input" value={settings.contact_phone} onChange={e => setSettings({ ...settings, contact_phone: e.target.value })} readOnly={role !== 'owner'} placeholder="+998 90 123 45 67" inputMode="tel" /></Field>
                <Field label="Yetkazib berish maʼlumoti" wide><textarea className="input" value={settings.delivery_info} onChange={e => setSettings({ ...settings, delivery_info: e.target.value })} readOnly={role !== 'owner'} /></Field>
              </div>
              {role === 'owner' && <div className="form-actions end"><button className="btn btn-primary" disabled={busy}>{busy ? <><span className="spinner" />Saqlanmoqda...</> : 'Saqlash'}</button></div>}
            </Panel>
          </form>
          <ThemePanel mode={themeMode} setMode={setThemeMode} />
          {role === 'owner' && <div id="set-staff" className="anchor"><Panel title="Xodimlar" subtitle="Rollar, kuryerlar va kirish huquqlari alohida boʻlimda"><button type="button" className="btn btn-secondary" onClick={() => changeView('staff')}><Icon name="users" size={18} />Xodimlar boʻlimini ochish</button></Panel></div>}
          <div id="set-security" className="anchor" />{publicSettings.feature_admin_2fa === '1' && <SecurityPanel request={request} role={role} onPassword={() => document.getElementById('set-password')?.scrollIntoView({ behavior: 'smooth' })} />}<div id="set-password" className="anchor" /><PasswordPanel request={request} />
          <div id="set-notify" className="anchor" />{securityPanel}
          {role === 'owner' && <div id="set-release" className="anchor" />}{role === 'owner' && <MaintenancePanel request={request} />}
          {role === 'owner' && <AppReleasePanel request={request} />}
          {/* Developer-only: exists only in debug builds and only for the super admin. Release builds are locked to production. */}
          {debug && role === 'owner' && <Panel title="Texnik sozlamalar" subtitle="Faqat ishlab chiquvchi (debug) build’ida va faqat super admin uchun. Doʻkonga beriladigan ilovada boʻlmaydi."><button className="btn btn-secondary" onClick={openApiSettings}><Icon name="server" size={18} />Server (API) manzili</button></Panel>}
        </div>)}
      </main>
    </div>

    {editingProduct && <Modal as="form" onSubmit={saveProduct} size="lg" title={product.id ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'} onClose={closeProduct} footer={<><button type="button" className="btn btn-quiet" onClick={closeProduct}>Bekor qilish</button><button className="btn btn-primary" disabled={busy}>{busy ? <><span className="spinner" />Saqlanmoqda...</> : 'Saqlash'}</button></>}>
      <section className="form-section"><h4>Asosiy maʼlumot</h4><div className="form-grid">
        <Field label="Nomi" wide><input className="input" value={product.name} onChange={e => setProduct({ ...product, name: e.target.value })} required minLength={2} /></Field>
        <Field label="Slug" hint="Kichik lotin harflari, raqam va chiziqcha"><input className="input" value={product.slug} onChange={e => setProduct({ ...product, slug: e.target.value.toLowerCase() })} required pattern="[a-z0-9]+(-[a-z0-9]+)*" /></Field>
        <Field label="Kategoriya"><select className="input" value={product.categoryId} onChange={e => setProduct({ ...product, categoryId: Number(e.target.value) })} required><option value="0">Tanlang</option>{categories.map(cat => <option value={cat.id} key={cat.id}>{cat.name}</option>)}</select></Field>
      </div></section>
      <section className="form-section"><h4>Narx va qoldiq</h4><div className="form-grid">
        <Field label={product.options.length ? 'Asosiy narx' : 'Narx'} hint={product.options.length ? 'Yangi variantlar shu narx bilan boshlanadi. Mijozga eng arzon variant narxi koʻrinadi.' : 'Faqat raqam — boʻshliqlar oʻzi qoʻyiladi, masalan: 1 000 000'}><NumberInput value={product.price} onChange={price => setProduct(p => ({ ...p, price }))} suffix="soʻm" aria-label="Narx, soʻm" /></Field>
        {!product.options.length && <Field label="Qoldiq" hint={product.id ? 'Mavjud mahsulot qoldigʻi «Qoldiq» tugmasi orqali oʻzgaradi' : 'Omborda nechta bor'}><NumberInput value={product.stock} onChange={stock => setProduct(p => ({ ...p, stock }))} disabled={!!product.id} suffix="dona" max={1_000_000} aria-label="Qoldiq, dona" /></Field>}
        {!product.options.length && <Field label="Chegirmagacha narx" hint="Ixtiyoriy. Toʻldirilsa, mijoz eski narxni chizilgan holda va chegirmani koʻradi."><NumberInput value={product.comparePrice} onChange={comparePrice => setProduct(p => ({ ...p, comparePrice }))} suffix="soʻm" placeholder="ixtiyoriy" aria-label="Chegirmagacha narx, soʻm" /></Field>}
      </div></section>
      <section className="form-section"><h4>Variantlar <span className="t-caption">ixtiyoriy</span></h4><VariantsEditor value={product} onChange={next => setProduct(p => ({ ...p, ...next }))} images={product.images} basePrice={product.price} existing={!!product.id} /></section>
      <section className="form-section"><h4>Xususiyatlar <span className="t-caption">ixtiyoriy</span></h4><CharacteristicsEditor value={product.attributes} onChange={attributes => setProduct(p => ({ ...p, attributes }))} /></section>
      <section className="form-section"><h4>Tavsif</h4><Field label="Mahsulot haqida"><textarea className="input" rows={4} value={product.description} onChange={e => setProduct({ ...product, description: e.target.value })} /></Field></section>
      <section className="form-section"><h4>Rasmlar <span className="t-caption num">{product.images.length}/8</span></h4>
        <div className="image-grid">
          {product.images.map((url, i) => <div key={url} className="image-tile"><img src={url} alt={`Mahsulot rasmi ${i + 1}`} />{i === 0 && <span className="image-main">Asosiy</span>}<button type="button" className="image-remove" onClick={() => setProduct({ ...product, images: product.images.filter((_, n) => n !== i) })} aria-label="Olib tashlash"><Icon name="trash" size={16} /></button></div>)}
        </div>
        {product.images.length < 8 ? <ImagePicker disabled={busy} upload={uploadImage} /> : <p className="t-caption">Eng koʻpi 8 ta rasm.</p>}
      </section>
      <section className="form-section"><h4>Koʻrinish</h4><div className="toggles">
        <Toggle label="Faol" hint="Mijoz katalogida koʻrinadi" checked={product.active} onChange={value => setProduct({ ...product, active: value })} />
        <Toggle label="Tanlangan" hint="Bosh sahifadagi «Tanlangan mahsulotlar»da" checked={product.featured} onChange={value => setProduct({ ...product, featured: value })} />
      </div></section>
    </Modal>}

    {adjust.id > 0 && <Modal as="form" size="sm" title="Qoldiqni oʻzgartirish" subtitle={products.find(p => p.id === adjust.id)?.name} onClose={closeAdjust} onSubmit={e => { e.preventDefault(); execute(async () => { const done = { ...adjust }; await request(`/admin/products/${done.id}/adjust-stock`, { method: 'POST', body: JSON.stringify({ delta: done.delta, reason: done.reason, ...(done.variantId ? { variantId: done.variantId } : {}) }) }); setAdjust({ id: 0, delta: 0, reason: '' }); await load('products');
      setUndo({ text: `Qoldiq ${done.delta > 0 ? '+' : ''}${done.delta} dona saqlandi`, run: async () => { await request(`/admin/products/${done.id}/adjust-stock`, { method: 'POST', body: JSON.stringify({ delta: -done.delta, reason: `Bekor qilindi: ${done.reason}`.slice(0, 250), ...(done.variantId ? { variantId: done.variantId } : {}) }) }); await load('products'); } }); }, ''); }} footer={<><button type="button" className="btn btn-quiet" onClick={closeAdjust}>Bekor qilish</button><button className="btn btn-primary" disabled={busy}>Saqlash</button></>}>
      <div className="form-stack">
        {adjust.variants?.length ? <Field label="Variant"><select className="input" value={adjust.variantId} onChange={e => setAdjust(a => ({ ...a, variantId: Number(e.target.value) }))}>{adjust.variants.map(v => <option key={v.id} value={v.id}>{Object.values(v.options).join(' · ')} — {v.stock} dona{v.active ? '' : ' (sotuvda emas)'}</option>)}</select></Field>
          : <p className="t-muted">Hozirgi qoldiq: <strong className="num">{products.find(p => p.id === adjust.id)?.stock ?? '—'} dona</strong></p>}
        <Field label="Farq (+/−)" hint="Kirim uchun musbat (5), chiqim uchun manfiy (−2) son"><NumberInput value={adjust.delta} onChange={delta => setAdjust(a => ({ ...a, delta }))} allowNegative max={1_000_000} suffix="dona" aria-label="Qoldiq farqi" /></Field>
        <Field label="Sabab"><input className="input" value={adjust.reason} onChange={e => setAdjust({ ...adjust, reason: e.target.value })} required minLength={3} placeholder="Masalan: yangi partiya keldi" /></Field>
      </div>
    </Modal>}

    {selectedOrder && <Modal size="lg" title={selectedOrder.orderNumber} badge={<span className={`badge badge-${selectedOrder.status}`}>{(selectedOrder.fulfillment === 'pickup' && pickupStatusNames[selectedOrder.status]) || statusNames[selectedOrder.status] || selectedOrder.status}</span>} subtitle={formatDateTime(selectedOrder.createdAt)} onClose={closeOrder}>
      <div className="order-detail">
        <section className="od-block"><h4>Xaridor</h4><div className="facts">
          <div><Icon name="user" size={18} /><span>{selectedOrder.customerName}</span></div>
          <div><Icon name="phone" size={18} /><span className="num">{selectedOrder.phone}</span></div>
          <div><Icon name="pin" size={18} /><span>{selectedOrder.address}</span></div>
        </div></section>
        <OrderDelivery order={selectedOrder} extras={extras} request={request} mapsKey={mapsKey || undefined} onChanged={() => { openOrder(selectedOrder.id); void load('orders'); }} />
        {nextStatuses[selectedOrder.status] && <section className="od-block"><h4>Holatni oʻzgartirish</h4>{extras?.delivery && !['declined', 'cancelled'].includes(extras.delivery.status) && <p className="t-caption">Kuryer biriktirilgan: «Yoʻlga chiqarildi» va «Yetkazildi» kuryer va mijoz tasdigʻi orqali qoʻyiladi.</p>}<div className="status-actions">{nextStatuses[selectedOrder.status].filter(next => !(extras?.delivery && !['declined', 'cancelled'].includes(extras.delivery.status) && (next === 'shipped' || next === 'delivered'))).map(next => <button key={next} className={`btn ${next === 'cancelled' ? 'btn-danger' : 'btn-primary'}`} onClick={() => status(next)} disabled={busy}>{(selectedOrder.fulfillment === 'pickup' && pickupStatusNames[next]) || statusNames[next] || next}</button>)}</div></section>}
        <section className="od-block"><h4>Mahsulotlar</h4><ul className="line-items">{selectedOrder.items.map((item, i) => <li key={i}><span className="li-name">{item.name}<span className="t-caption num"> × {item.quantity}</span>{orderCommerce.pricing?.lines[i]?.gift && <span className="badge badge-ok"> Sovgʻa</span>}</span><span className="num">{money(item.price * item.quantity)}</span></li>)}{!orderCommerce.pricing && !!selectedOrder.discountTotal && <li><span className="li-name t-muted">Chegirma (maʼlumot uchun)</span><span className="num t-muted">−{money(selectedOrder.discountTotal)}</span></li>}{!!selectedOrder.deliveryFee && <li><span className="li-name">Yetkazib berish (kuryer)</span><span className="num">{money(selectedOrder.deliveryFee)}</span></li>}{selectedOrder.deliveryFeePending && <li><span className="li-name">Yetkazib berish (kuryer)</span><span className="badge plain badge-new">Aniqlanmagan</span></li>}</ul>{orderCommerce.pricing && <><h4>Chegirmalar hisobi</h4><Lines p={orderCommerce.pricing} /></>}<div className="li-total"><span>Jami</span><strong className="num">{money(selectedOrder.total)}</strong></div>
          {selectedOrder.deliveryFeePending && selectedOrder.fulfillment !== 'pickup' && !['shipped', 'delivered', 'cancelled'].includes(selectedOrder.status) && <form className="fee-pending" onSubmit={e => { e.preventDefault(); const id = selectedOrder.id; execute(async () => { await request(`/admin/orders/${id}/delivery-fee`, { method: 'PATCH', body: JSON.stringify({ fee: feeDraft }) }); await openOrder(id); await load('orders'); }, 'Yetkazish narxi saqlandi'); }}>
            <span className="t-caption">Doʻkonda belgilangan tarif yoʻq. Mijoz bilan kelishilgan kuryer narxini kiriting — u buyurtma summasiga qoʻshiladi va mijozga koʻrinadi.</span>
            <div className="fee-form"><NumberInput value={feeDraft} onChange={setFeeDraft} suffix="soʻm" aria-label="Yetkazish narxi" /><button className="btn btn-primary" disabled={busy}>Saqlash</button></div>
          </form>}</section>
        <OrderReturns key={selectedOrder.id} order={selectedOrder} data={orderCommerce} canReturn={role === 'owner' && (promotionsOn || loyaltyOn || !!orderCommerce.pricing)} request={request} onChanged={() => { openOrder(selectedOrder.id); void load('orders'); }} />
        {stockOpen && <GoodsBack key={`goods-${selectedOrder.id}-${selectedOrder.status}`} request={request} orderId={selectedOrder.id} canEdit={stockCaps.includes('adjust')} />}
        {crmOn && crmCaps.includes('cases') && <OrderCase key={`case-${selectedOrder.id}`} request={request} orderId={selectedOrder.id} />}
        <OrderPayment order={selectedOrder} payments={payments} transactions={transactions} role={role} request={request} onChanged={() => { openOrder(selectedOrder.id); void load('orders'); }} />
      </div>
    </Modal>}

    {/* Phone bottom bar (mockup admin 02–15): only the sections this role may open. */}
    <nav className="adm-tabs glass" aria-label="Asosiy boʻlimlar">{TABS.filter(([key]) => allowedView(key, role)).map(([key, label, icon]) => <button key={key} type="button" className={view === key ? 'current' : ''} aria-current={view === key ? 'page' : undefined} onClick={() => changeView(key)}><span className="tab-ico"><Icon name={icon} size={22} />{key === 'orders' && pending > 0 && <span className={`count-badge on-icon${unread ? ' unread' : ''}`} aria-hidden="true">{badgeText(pending)}</span>}</span><span className="tab-label">{label}</span></button>)}</nav>
    {reauth && <ReauthDialog request={send} onDone={reauth.done} />}
    {bellOpen && <NotificationsModal notices={notices} request={request} webPush={PWA} onOpenOrder={openOrder} onClear={() => setNotices([])} onClose={() => setBellOpen(false)} centre={centreOn ? live.info?.latestNotice || 0 : undefined} onOpenCase={openCase} staffKey={`staff-${me?.id || 0}`} />}
    {searchOpen && <GlobalSearch request={request} sections={visibleViews} canOrders canProducts onClose={() => setSearchOpen(false)} onSection={key => { setSearchOpen(false); changeView(key as View); }} onOrder={id => { setSearchOpen(false); openOrder(id); }} onProduct={p => { setSearchOpen(false); if (view !== 'products') changeView('products'); openProduct(p); }} />}
    {keysOpen && <ShortcutsModal onClose={() => setKeysOpen(false)} />}
    {importOpen && <ImportModal request={request} onClose={() => setImportOpen(false)} onDone={text => { setMessage(text); void load('products'); }} />}
    {priceFor && <PriceModal product={priceFor} request={request} onClose={() => setPriceFor(null)} onSaved={before => { const p = priceFor; setPriceFor(null); void load('products'); setUndo({ text: `«${p.name}» narxi saqlandi`, run: async () => { await request(`/admin/products/${p.id}/price`, { method: 'PATCH', body: JSON.stringify(before) }); await load('products'); } }); }} />}
    {confirmBox && <ConfirmDialog title={confirmBox.title} text={confirmBox.text} confirmLabel={confirmBox.label} cancelLabel={confirmBox.cancel} busy={busy} onCancel={closeConfirm} onConfirm={() => { const run = confirmBox.run; setConfirmBox(null); run(); }} />}
    {undo ? <div className="toast undo-toast" role="status"><Icon name="check" size={18} stroke={2.2} /><span>{undo.text}</span><button type="button" className="btn btn-sm btn-secondary" onClick={() => { const u = undo; setUndo(null); execute(u.run, 'Qaytarildi'); }}>Qaytarish</button></div>
      : message && <div className="toast" role="status"><Icon name="check" size={18} stroke={2.2} />{message}</div>}
  </div>;
}
function Pagination({ page, total, setPage }: { page: number; total: number; setPage: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / 20));
  if (pages <= 1) return null;
  return <div className="pagination"><button className="btn btn-sm btn-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}><Icon name="back" size={16} />Oldingi</button><span className="num">{page} / {pages}</span><button className="btn btn-sm btn-secondary" disabled={page * 20 >= total} onClick={() => setPage(page + 1)}>Keyingi<Icon name="chevron" size={16} /></button></div>;
}
// Retire the entire staff view (including order dialogs, courier details and live subscriptions).
const root = createRoot(document.getElementById('root')!);
let current = new AbortController(), generation = 0;
function resetStaff(initialError = '') {
  current.abort();
  current = new AbortController();
  root.render(<App key={++generation} signal={current.signal} initialError={initialError} />);
}
resetStaff();
