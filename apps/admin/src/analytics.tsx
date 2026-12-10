// «Analitika» — business statistics from GET /admin/analytics (docs/ANALYTICS_ARCHITECTURE.md). Aggregated figures
// only: no per-customer timelines. Live numbers and session durations are estimates and are labelled as such.
import { useCallback, useEffect, useRef, useState } from 'react';
import { money } from '@fayz/shared';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { EmptyState, MetricCard, Panel, Toggle } from './components';
import type { Request } from './expansion';

type Kpi = Record<string, number | null>;
type Row = Record<string, any>;
type Data = {
  range: { from: string; to: string; days: number; granularity: 'hour' | 'day' }; previousRange: { from: string; to: string }; collecting: boolean;
  kpi: Kpi; previous: Kpi; series: { bucket: string; sessions: number; visitors: number; orders: number; revenue: number }[];
  funnel: { stage: string; sessions: number; conversion: number | null; dropOff: number | null }[]; abandonedCarts: number;
  platforms: Row[]; versions: Row[]; sources: Row[]; categories: Row[]; screens: { screen: string; views: number }[]; clicks: { name: string; count: number }[];
  products: { viewed: Row[]; carted: Row[]; sold: Row[]; lowConversion: Row[] }; search: { searches: number; noResults: number; topNoResults: { term: string; n: number }[] };
};
type Live = { activeUsers: number; activeSessions: number; windowMinutes: number };

const DAY_MS = 86_400_000, TZ_MS = 5 * 3600_000;
const tday = (ms = Date.now()) => new Date(ms + TZ_MS).toISOString().slice(0, 10);
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);
const PERIODS: [string, string][] = [['today', 'Bugun'], ['yesterday', 'Kecha'], ['7d', '7 kun'], ['30d', '30 kun'], ['month', 'Shu oy'], ['year', 'Shu yil'], ['custom', 'Oraliq']];
function rangeOf(period: string, custom: { from: string; to: string }) {
  const t = tday();
  switch (period) {
    case 'yesterday': return { from: shift(t, -1), to: shift(t, -1) };
    case '7d': return { from: shift(t, -6), to: t };
    case '30d': return { from: shift(t, -29), to: t };
    case 'month': return { from: t.slice(0, 8) + '01', to: t };
    case 'year': return { from: t.slice(0, 5) + '01-01', to: t };
    case 'custom': return custom;
    default: return { from: t, to: t };
  }
}
const STAGES: Record<string, string> = { visit: 'Ilovaga tashrif', catalog: 'Katalogni ochish', product: 'Mahsulotni koʻrish', cart: 'Savatga qoʻshish', checkout: 'Rasmiylashtirish', order: 'Buyurtma yaratildi', confirmed: 'Buyurtma tasdiqlandi', paid: 'Toʻlov tasdiqlandi' };
const PLATFORMS: Record<string, string> = { android: 'Android ilova', ios_pwa: 'iPhone (PWA)', ios_app: 'iPhone ilova', browser: 'Brauzer', unknown: 'Nomaʼlum' };
const SOURCES: Record<string, string> = { direct: 'Toʻgʻridan-toʻgʻri', telegram: 'Telegram', instagram: 'Instagram', facebook: 'Facebook', google: 'Google', utm: 'Reklama (UTM)', unknown: 'Boshqa sayt' };
const SCREENS: Record<string, string> = { home: 'Bosh sahifa', catalog: 'Katalog', product: 'Mahsulot', cart: 'Savat', checkout: 'Rasmiylashtirish', orders: 'Buyurtmalar', profile: 'Profil', about: 'Biz haqimizda', account: 'Hisob', settings: 'Sozlamalar' };
const CLICKS: Record<string, string> = { banner_click: 'Banner', telegram_click: 'Telegram havolasi', instagram_click: 'Instagram havolasi', about_us_view: '«Biz haqimizda» ochildi', remove_from_cart: 'Savatdan olib tashlash', app_open: 'Ilova ochildi', search_open: 'Qidiruv', place_order: 'Buyurtma berish tugmasi', pay_online: 'Onlayn toʻlov', share: 'Ulashish', checkout: 'Rasmiylashtirish' };
const num = (v: number | null | undefined) => v == null ? '—' : v.toLocaleString('ru-RU').replace(/,/g, ' ');
const pct = (v: number | null | undefined) => v == null ? '—' : `${v.toLocaleString('ru-RU')}%`;
const duration = (s: number | null | undefined) => s == null ? '—' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} daq ${s % 60} s`;
function Delta({ now, before, invert }: { now: number | null; before: number | null; invert?: boolean }) {
  if (now == null || before == null) return null;
  if (!before) return null; // nothing to compare with: no invented percentage
  const d = Math.round(((now - before) / before) * 100);
  if (!d) return <span className="an-delta">0%</span>;
  return <span className={`an-delta ${(d > 0) !== !!invert ? 'up' : 'down'}`}>{d > 0 ? '+' : ''}{d}%</span>;
}
/** Two-series line chart (inline SVG, no chart library). */
function LineChart({ points, a, b, labelA, labelB, hourly }: { points: Data['series']; a: 'visitors' | 'sessions' | 'orders'; b: 'orders' | 'revenue' | 'sessions'; labelA: string; labelB: string; hourly: boolean }) {
  const W = 640, H = 180, P = 28, max = (k: 'visitors' | 'sessions' | 'orders' | 'revenue') => Math.max(1, ...points.map(p => p[k]));
  const path = (k: 'visitors' | 'sessions' | 'orders' | 'revenue') => points.map((p, i) => `${i ? 'L' : 'M'}${(P + (i * (W - 2 * P)) / Math.max(1, points.length - 1)).toFixed(1)},${(H - P - (p[k] / max(k)) * (H - 2 * P)).toFixed(1)}`).join(' ');
  const tick = (i: number) => hourly ? `${points[i].bucket}:00` : points[i].bucket.slice(5).split('-').reverse().join('.');
  const ticks = points.length <= 1 ? [0] : [0, Math.floor((points.length - 1) / 2), points.length - 1];
  return <figure className="an-chart">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${labelA} va ${labelB} grafigi`} preserveAspectRatio="none">
      {[0, .5, 1].map(f => <line key={f} x1={P} x2={W - P} y1={P + f * (H - 2 * P)} y2={P + f * (H - 2 * P)} className="an-gridline" />)}
      <path d={path(a)} className="an-line a" /><path d={path(b)} className="an-line b" />
    </svg>
    <div className="an-ticks">{ticks.map(i => <span key={i}>{tick(i)}</span>)}</div>
    <figcaption className="an-legend"><span><i className="a" />{labelA} (eng koʻpi {num(max(a))})</span><span><i className="b" />{labelB} (eng koʻpi {b === 'revenue' ? money(max(b)) : num(max(b))})</span></figcaption>
  </figure>;
}
function Bars({ rows, label, value, format = num }: { rows: Row[]; label: (r: Row) => string; value: (r: Row) => number; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map(value));
  return <ul className="an-bars">{rows.map((r, i) => <li key={i}><span className="an-bar-label">{label(r)}</span><span className="an-bar-track"><span className="an-bar" style={{ width: `${Math.max(2, (value(r) / max) * 100)}%` }} /></span><b className="num">{format(value(r))}</b></li>)}</ul>;
}

export function AnalyticsView({ request, role }: { request: Request; role: string }) {
  const [period, setPeriod] = useState('today');
  const [custom, setCustom] = useState({ from: shift(tday(), -6), to: tday() });
  const [data, setData] = useState<Data | null>(null), [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [settings, setSettings] = useState<{ enabled: boolean; managerAccess: boolean } | null>(null);
  const cache = useRef(new Map<string, { at: number; data: Data }>());
  const range = rangeOf(period, custom);
  const key = `${range.from}|${range.to}`;

  const load = useCallback(async (force = false) => {
    const hit = cache.current.get(key);
    if (!force && hit && Date.now() - hit.at < 30_000) { setData(hit.data); return; }
    setLoading(true); setError('');
    try { const d = await request<Data>(`/admin/analytics?from=${range.from}&to=${range.to}`); cache.current.set(key, { at: Date.now(), data: d }); setData(d); }
    catch (e) { setError(friendlyError(e)); } finally { setLoading(false); }
  }, [key]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') request<Live>('/admin/analytics/live').then(setLive).catch(() => undefined); };
    tick(); const t = setInterval(tick, 30_000); return () => clearInterval(t);
  }, []);
  useEffect(() => { if (role === 'owner') request<{ enabled: boolean; managerAccess: boolean }>('/admin/analytics/settings').then(setSettings).catch(() => undefined); }, [role]);
  const save = async (patch: Partial<{ enabled: boolean; managerAccess: boolean }>) => { try { await request('/admin/analytics/settings', { method: 'PUT', body: JSON.stringify(patch) }); setSettings(s => s && { ...s, ...patch }); } catch (e) { setError(friendlyError(e)); } };

  const k = data?.kpi || {}, p = data?.previous || {};
  const card = (icon: Parameters<typeof MetricCard>[0]['icon'], label: string, field: string, caption: string, fmt: (v: number | null) => string = num, invert = false) =>
    <MetricCard icon={icon} label={label} loading={!data} value={data ? fmt(k[field] ?? null) : '—'} caption={<>{caption} <Delta now={k[field] ?? null} before={p[field] ?? null} invert={invert} /></>} />;

  return <div className="an-view">
    <div className="an-toolbar">
      <div className="chips-row" role="group" aria-label="Davr">{PERIODS.map(([id, label]) => <button key={id} className={`chip${period === id ? ' active' : ''}`} aria-pressed={period === id} onClick={() => setPeriod(id)}>{label}</button>)}</div>
      {period === 'custom' && <div className="an-custom"><input type="date" aria-label="Boshlanish sanasi" value={custom.from} max={custom.to} onChange={e => setCustom(c => ({ ...c, from: e.target.value }))} /><span>—</span><input type="date" aria-label="Tugash sanasi" value={custom.to} min={custom.from} max={tday()} onChange={e => setCustom(c => ({ ...c, to: e.target.value }))} /></div>}
      <button className="icon-btn filled" onClick={() => void load(true)} disabled={loading} aria-label="Yangilash"><Icon name="refresh" size={20} /></button>
    </div>
    {error && <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{error}</div></div>}

    <div className="an-live" role="status" aria-live="polite">
      <span className="an-pulse" aria-hidden="true" /><div><strong className="num">{live ? num(live.activeUsers) : '—'}</strong> hozir ilovada<span className="t-caption"> · {live ? num(live.activeSessions) : '—'} faol sessiya · oxirgi {live?.windowMinutes || 3} daqiqa, taxminiy</span></div>
    </div>

    {data && !data.collecting ? <Panel><EmptyState icon="chart" title="Statistika hali yigʻilmagan" text="Mijozlar yangi ilovadan foydalana boshlagach, tashriflar va konversiya shu yerda koʻrinadi. Buyurtma va toʻlov raqamlari pastda haqiqiy maʼlumotlardan olinadi." /></Panel> : null}

    <div className="metrics">
      {card('users', 'Tashrifchilar', 'visitors', `Yangi ${num(k.newVisitors ?? null)} · qaytgan ${num(k.returningVisitors ?? null)}`)}
      {card('history', 'Sessiyalar', 'sessions', `Ochilish ${num(k.appOpens ?? null)} · tugagan ${num(k.endedSessions ?? null)} · oʻrtacha ${duration(k.avgSessionSec)} (taxminiy)`)}
      {card('receipt', 'Buyurtmalar', 'orders', `Tasdiqlangan ${num(k.confirmedOrders ?? null)} · bekor ${num(k.cancelledOrders ?? null)}`)}
      {card('wallet', 'Tasdiqlangan tushum', 'revenue', `Toʻlangan buyurtma: ${num(k.paidOrders ?? null)}`, v => v == null ? '—' : money(v))}
      {card('target', 'Konversiya', 'conversionRate', 'Buyurtma bergan sessiyalar', pct)}
      {card('user', 'Roʻyxatdan oʻtganlar', 'registrations', `Kirish ${num(k.logins ?? null)} · chiqish ${num(k.logouts ?? null)}`)}
      {card('eye', 'Sahifa koʻrishlar', 'pageViews', 'Ekranlar ochilishi')}
      {card('check', 'Tugma bosishlar', 'clicks', 'Faqat biznes tugmalari')}
    </div>
    {data && <p className="t-caption an-note">Taqqoslash: {data.previousRange.from} — {data.previousRange.to} · Vaqt: Toshkent · Buyurtma summasi (bekor qilinmagan): {money(k.orderedTotal || 0)}. Kutilayotgan toʻlovlar tushumga qoʻshilmaydi.</p>}

    {data && <Panel title="Dinamika" subtitle={data.range.granularity === 'hour' ? 'Soatlar boʻyicha' : 'Kunlar boʻyicha'}>
      <LineChart points={data.series} a="visitors" b="orders" labelA="Tashrifchilar" labelB="Buyurtmalar" hourly={data.range.granularity === 'hour'} />
    </Panel>}

    {data && <div className="an-grid">
      <Panel title="Konversiya voronkasi" subtitle="Shu davrda boshlangan sessiyalar">
        <ol className="an-funnel">{data.funnel.map((s, i) => <li key={s.stage}><div className="an-funnel-head"><span>{i + 1}. {STAGES[s.stage]}</span><span><b className="num">{num(s.sessions)}</b><span className="t-caption"> · {pct(s.conversion)}{i > 0 && s.dropOff ? ` · −${pct(s.dropOff)}` : ''}</span></span></div>
          <span className="an-bar-track"><span className="an-bar" style={{ width: `${s.sessions ? Math.max(2, s.conversion ?? 0) : 0}%` }} /></span></li>)}</ol>
        <p className="t-caption">Foiz — tashrifdan; «−» — oldingi bosqichdan yoʻqotish.</p>
        <p className="t-caption">Savatda qolgan sessiyalar: <b className="num">{num(data.abandonedCarts)}</b>. Buyurtma va toʻlov bosqichlari server maʼlumotidan olinadi.</p>
      </Panel>
      <Panel title="Platformalar" subtitle="Sessiyalar soni">
        {data.platforms.length ? <Bars rows={data.platforms} label={r => PLATFORMS[r.platform] || r.platform} value={r => r.sessions} /> : <p className="t-caption">Maʼlumot yoʻq</p>}
        {data.versions.length > 0 && <div className="table-wrap flush"><table className="table compact"><thead><tr><th>Platforma</th><th>Versiya</th><th className="r">Sessiya</th></tr></thead><tbody>{data.versions.map((v, i) => <tr key={i}><td>{PLATFORMS[v.platform] || v.platform}</td><td className="num">{v.appVersion || '—'}{v.build ? ` · ${v.build}` : ''}</td><td className="r num">{num(v.sessions)}</td></tr>)}</tbody></table></div>}
      </Panel>
      <Panel title="Trafik manbalari" subtitle="Tashrif va buyurtma bergan sessiyalar">
        <p className="t-caption an-hint">Reklama havolasiga <code>?utm_source=instagram&amp;utm_campaign=nom</code> qoʻshsangiz, kampaniya alohida chiqadi.</p>
        {data.sources.length ? <div className="table-wrap flush"><table className="table compact"><thead><tr><th>Manba</th><th className="r">Sessiya</th><th className="r">Buyurtma</th></tr></thead><tbody>{data.sources.map((s, i) => <tr key={i}><td>{SOURCES[s.source] || s.source}{s.campaign ? <span className="t-caption"> · {s.campaign}</span> : null}</td><td className="r num">{num(s.sessions)}</td><td className="r num">{num(s.ordering)}</td></tr>)}</tbody></table></div> : <p className="t-caption">Maʼlumot yoʻq</p>}
      </Panel>
      <Panel title="Eng koʻp sotilgan" subtitle="Bekor qilinmagan buyurtmalar">
        {data.products.sold.length ? <Bars rows={data.products.sold} label={r => r.name} value={r => r.units} format={v => `${num(v)} dona`} /> : <p className="t-caption">Bu davrda sotuv yoʻq</p>}
      </Panel>
      <Panel title="Eng koʻp koʻrilgan" subtitle="Koʻrish → sotuv">
        {data.products.lowConversion.length > 0 && <p className="t-caption an-hint">Koʻp koʻrilgan, lekin kam sotilgan: <b>{data.products.lowConversion.map(r => r.name).join(', ')}</b> — narx, rasm yoki tavsifni tekshiring.</p>}
        {data.products.viewed.length ? <div className="table-wrap flush"><table className="table compact"><thead><tr><th>Mahsulot</th><th className="r">Koʻrish</th><th className="r">Sotildi</th><th className="r">%</th></tr></thead><tbody>{data.products.viewed.map(r => <tr key={r.id}><td>{r.name}</td><td className="r num">{num(r.views)}</td><td className="r num">{num(r.units)}</td><td className="r num">{pct(r.conversion)}</td></tr>)}</tbody></table></div> : <p className="t-caption">Maʼlumot yoʻq</p>}
      </Panel>
      <Panel title="Savatga qoʻshilgan" subtitle="Qoʻshish → sotuv">
        {data.products.carted.length ? <div className="table-wrap flush"><table className="table compact"><thead><tr><th>Mahsulot</th><th className="r">Qoʻshildi</th><th className="r">Sotildi</th></tr></thead><tbody>{data.products.carted.map(r => <tr key={r.id}><td>{r.name}</td><td className="r num">{num(r.adds)}</td><td className="r num">{num(r.units)}</td></tr>)}</tbody></table></div> : <p className="t-caption">Maʼlumot yoʻq</p>}
      </Panel>
      <Panel title="Kategoriyalar" subtitle="Ochilishlar soni">
        {data.categories.length ? <Bars rows={data.categories} label={r => r.name} value={r => r.views} /> : <p className="t-caption">Maʼlumot yoʻq</p>}
      </Panel>
      <Panel title="Qidiruv" subtitle={`${num(data.search.searches)} qidiruv · ${num(data.search.noResults)} natijasiz`}>
        {data.search.topNoResults.length ? <><p className="t-caption">Topilmagan soʻzlar (kamida 2 marta) — assortimentga qoʻshish imkoniyati:</p><Bars rows={data.search.topNoResults} label={r => r.term} value={r => r.n} /></> : <p className="t-caption">Takrorlangan natijasiz qidiruv yoʻq</p>}
      </Panel>
      <Panel title="Ekranlar" subtitle="Sahifa koʻrishlari">
        {data.screens.length ? <Bars rows={data.screens} label={r => SCREENS[r.screen] || r.screen} value={r => r.views} /> : <p className="t-caption">Maʼlumot yoʻq</p>}
      </Panel>
      <Panel title="Tugmalar va havolalar" subtitle="Bosishlar soni">
        {data.clicks.length ? <Bars rows={data.clicks} label={r => CLICKS[r.name] || r.name} value={r => r.count} /> : <p className="t-caption">Maʼlumot yoʻq</p>}
      </Panel>
    </div>}

    {role === 'owner' && settings && <Panel title="Statistika sozlamalari" subtitle="Faqat doʻkon egasi uchun">
      <Toggle label="Statistika yigʻish" hint="Oʻchirilsa, ilovalar yangi maʼlumot yubormaydi. Savdo va buyurtmalarga taʼsir qilmaydi." checked={settings.enabled} onChange={v => void save({ enabled: v })} />
      <Toggle label="Menejerlar ham koʻrsin" hint="Kuryerlar hech qachon koʻrmaydi" checked={settings.managerAccess} onChange={v => void save({ managerAccess: v })} />
      <p className="t-caption">Shaxsiy maʼlumot (ism, telefon, IP, aniq joylashuv) yigʻilmaydi. Batafsil: Maxfiylik siyosati (/privacy).</p>
    </Panel>}
  </div>;
}
