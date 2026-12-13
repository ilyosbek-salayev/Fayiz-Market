// UI localisation for the Fayz Market apps (V2.0 Phase 03). Uzbek (Latin) is the source language: the message key
// is the Uzbek text itself (gettext style), so a missing translation always falls back to correct Uzbek and the
// existing UI tests that look for Uzbek labels keep working.
//   t('Savat')                          → «Savat» / «Корзина»
//   t('{0} ta mahsulot', count)         → placeholders {0}, {1}… ; a Russian entry may be [one, few, many]
// The language is read once at start-up (module scope constants use it too); switching language reloads the app.
// Server data (product names, shop texts, error messages from the API) is shown as sent, except known error codes.
import { RU } from './i18n-ru';

export type Lang = 'uz' | 'ru';
export const LANGS: { code: Lang; label: string }[] = [{ code: 'uz', label: 'Oʻzbekcha' }, { code: 'ru', label: 'Русский' }];
const KEY = 'fayz_lang';

const readLang = (): Lang => {
  try { const v = localStorage.getItem(KEY); return v === 'ru' ? 'ru' : 'uz'; } catch { return 'uz'; }
};
let current: Lang = typeof localStorage === 'undefined' ? 'uz' : readLang();
export const lang = () => current;
/** For tests and the admin app (which stays Uzbek). */
export function setLangForTests(next: Lang) { current = next; }

/** Persists the choice and reloads so every screen (and module-level label tables) uses it. */
export function chooseLang(next: Lang) {
  try { localStorage.setItem(KEY, next); } catch { /* private mode */ }
  if (next !== current) location.reload();
}

/** Russian plural category for an integer: 1 товар, 2 товара, 5 товаров. */
export function ruPlural(n: number): 0 | 1 | 2 {
  const a = Math.abs(Math.trunc(n)), d = a % 10, h = a % 100;
  if (d === 1 && h !== 11) return 0;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return 1;
  return 2;
}

const fill = (text: string, args: (string | number | null | undefined)[]) => text.replace(/\{(\d+)\}/g, (m, i) => (args[Number(i)] != null ? String(args[Number(i)]) : m));

export function t(key: string, ...args: (string | number | null | undefined)[]): string {
  if (current === 'uz') return fill(key, args);
  const entry = RU[key];
  if (entry === undefined) return fill(key, args);
  if (Array.isArray(entry)) {
    const n = args.find((a): a is number => typeof a === 'number') ?? Number(args[0]) ?? 0;
    return fill(entry[ruPlural(Number(n) || 0)], args);
  }
  return fill(entry, args);
}

/** Every key the source uses that has no Russian entry (tests keep this empty). */
export const missingRu = (keys: string[]) => keys.filter(k => RU[k] === undefined);

const TZ = 'Asia/Tashkent';
const MONTHS_UZ = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const MONTHS_RU = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const parts = (date: Date) => {
  // Tashkent is UTC+5 all year (no DST); computed directly so old WebViews without full Intl time zones agree.
  const d = new Date(date.getTime() + 5 * 3600_000);
  return { day: d.getUTCDate(), month: d.getUTCMonth(), year: d.getUTCFullYear(), hh: d.getUTCHours(), mm: d.getUTCMinutes() };
};
const pad = (n: number) => String(n).padStart(2, '0');
/** «13-dekabr 2026, 15:20» / «13 декабря 2026, 15:20», always in Tashkent time. */
export function formatTashkent(date: Date, withTime = true): string {
  if (Number.isNaN(date.getTime())) return '';
  const p = parts(date);
  const day = current === 'ru' ? `${p.day} ${MONTHS_RU[p.month]} ${p.year}` : `${p.day}-${MONTHS_UZ[p.month]} ${p.year}`;
  return withTime ? `${day}, ${pad(p.hh)}:${pad(p.mm)}` : day;
}
export const TIMEZONE = TZ;

/** «59 000 soʻm» / «59 000 сум» (space-grouped, never commas). */
export function formatMoney(amount: number): string {
  const n = Math.round(Number(amount) || 0), digits = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${n < 0 ? '−' : ''}${digits} ${current === 'ru' ? 'сум' : 'soʻm'}`;
}
