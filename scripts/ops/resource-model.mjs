#!/usr/bin/env node
// Fayz Market on Cloudflare: five daily scenarios → share of every Free allowance, the first one to run out, the monthly Paid bill.
//   node scripts/ops/resource-model.mjs [--md]      (docs/v2/RESOURCE_MODEL.md holds its output; V2.0 Phase 14)
// Three kinds of numbers, never mixed:
//   MEASURED   what one operation costs on the local D1 engine / in the real apps (scripts/ops/measure, scripts/ui-qa/phase14-*)
//   TARIFF     official allowances and prices (free-limits.mjs, page dates there)
//   ASSUMED    how people behave. Change these first when the shop has its own statistics.
import { pathToFileURL } from 'node:url';
import { FREE_LIMITS as F, PAID } from './free-limits.mjs';

/** Measured 2026-12-17, isolated local Worker. Rows grow with the shop: N products on sale, M orders so far, T orders of the day. */
export const MEASURED = {
  after: {
    catalogue: (N) => 191 + 0.4 * N /* the number of goods is counted for the first page of a question */, search: (N) => 60 + 1.15 * N, related: (N) => 60 + 0.42 * N, product: () => 85, home: () => 160,
    quote: () => 65, checkout: () => 233, checkoutWritten: 38, customerOrders: () => 20, guestOrder: () => 20, notices: () => 60, analytics: () => 29, analyticsWritten: 8.5, analyticsPerSession: 6,
    sync: () => 130, courierSync: () => 110, live: (_N, _M, T) => 60 + T, orders: () => 50, dashboardOpen: (N, M, T) => 3 * M + 1.5 * N + 3 * T + 600, courierList: () => 810, dispatcher: () => 95,
    step: () => 136, stepWritten: 14, requestsPerSignal: 3, courierHears: 'own', pollFinished: 0, dashboardCalm: true,
  },
  before: {
    catalogue: (N) => 118 * N, search: (N) => 12.4 * N + 18 * N, related: (N) => 20 * N, product: (N) => 80 + N, home: () => 160,
    quote: (_N, M) => 65 + 0.97 * M, checkout: (_N, M) => 230 + 0.97 * M, checkoutWritten: 36, customerOrders: () => 10, guestOrder: () => 10, notices: () => 60, analytics: () => 21, analyticsWritten: 7.2, analyticsPerSession: 9,
    sync: (_N, M) => 3 * M, courierSync: (_N, M) => 3.4 * M, live: (N, M) => 5.4 * M + 1.5 * N, orders: (_N, M) => M, dashboardOpen: (N, M) => 20.2 * M + 1.5 * N, courierList: (_N, M) => 2.9 * M, dispatcher: (_N, M) => 0.97 * M,
    step: () => 136, stepWritten: 12, requestsPerSignal: 5, courierHears: 'all', pollFinished: 1, dashboardCalm: false,
  },
  /** One delivery of 30 minutes with a live map (scripts/v1/phase14-delivery.mjs): messages in, RPC + upgrades, rows of the object. */
  delivery: { messages: 280, hubCalls: 24, hubRead: 40, hubWritten: 14, workerRequests: 45 },
  /** Requests of one real five-minute session without pictures, orders and notices (scripts/ui-qa/phase14-shopper.mjs). */
  session: { open: 6, catalogue: 3, perProduct: 3 },
  /** Local database file: one row of `analytics_sessions` with its indexes. */
  kbPerVisit: 0.273,
  /** Staging, Phase 02 (`wrangler tail`): catalogue 1–12 ms, password sign-in 23–38 ms of Worker CPU. */
  cpuMs: { ordinary: 5, signIn: 26 },
};
export const ASSUMED = {
  sessionsPerCustomer: 1.3, sessionMinutes: 5, productsPerSession: 3, searchShare: 0.35, signedIn: 0.6, signInShare: 0.03,
  newDeviceShare: 0.25, picturesFirstVisit: 48, picturesLater: 8, picturesRepeatedBefore: 0.6,
  deliveryShare: 0.8, finishedOrdersOnPhone: 3, stepsPerOrder: 8, stepsPerDelivery: 3, shopHours: 12, dispatcherHours: 8, dispatcherPollsPerHour: 180,
  deliveriesPerCourier: 25, courierHours: 8, screenOffShare: 0.5, backgroundPosts: { before: 205, after: 106 }, customerWatchShare: 0.7, mapOpensPerDelivery: 1, mapRequests: 15,
  dashboardOpensPerDay: 6, hubAwakeMs: 30, peakDay: 2, peakHourShare: 0.15, historyDays: 365, kbPerOrder: 2.5 /* measured 1.6 for the bare order; notices, audit and points added */, statisticsDays: 400,
};
export const SCENARIOS = [
  { customers: 100, deliveries: 10, products: 300, dashboards: 1, cache: 0.10 }, { customers: 1000, deliveries: 50, products: 500, dashboards: 1, cache: 0.25 },
  { customers: 5000, deliveries: 100, products: 1000, dashboards: 2, cache: 0.45 }, { customers: 10000, deliveries: 500, products: 2000, dashboards: 3, cache: 0.55 },
  { customers: 20000, deliveries: 1000, products: 3000, dashboards: 4, cache: 0.65 },
];
/** What else lives in the account: measured 24 h totals of the other databases and staging, plus a guess for their requests. */
export const BACKGROUND = { d1Read: 160_000, d1Written: 2_500, requests: 2_000 };

/** One ordinary day. `kind`: 'after' (this code) or 'before' (commit 956dca3). `history`: days of orders already in the tables. */
export function day(s, kind = 'after', a = ASSUMED, history = a.historyDays) {
  const m = MEASURED[kind], N = s.products, T = s.deliveries / a.deliveryShare, M = T * history, sessions = s.customers * a.sessionsPerCustomer, miss = 1 - s.cache, D = s.deliveries;
  const couriers = Math.max(1, Math.ceil(D / a.deliveriesPerCourier)), signals = T * a.stepsPerOrder + D * a.stepsPerDelivery;
  // signals of a busy shop are merged (signalDelay): one request round per max(gap, 10 s at most)
  const perMinute = signals / (a.shopHours * 60), calm = m.dashboardCalm ? 1 / (1 + perMinute * Math.min(10, perMinute * 0.5) / 60) : 1, rounds = signals * calm * s.dashboards;
  const asks = { // requests by purpose
    shopping: sessions * (MEASURED.session.open + MEASURED.session.catalogue + a.searchShare * 1.3 + a.productsPerSession * MEASURED.session.perProduct) + T * 2,
    pictures: sessions * (kind === 'after' ? a.newDeviceShare * a.picturesFirstVisit + (1 - a.newDeviceShare) * a.picturesLater : (a.newDeviceShare + (1 - a.newDeviceShare) * a.picturesRepeatedBefore) * a.picturesFirstVisit),
    statistics: sessions * m.analyticsPerSession,
    waiting: sessions * a.signedIn * (kind === 'after' ? 5 + 2 : 10 + 2) + D * 2 * (a.sessionMinutes * 2) * (1 + m.pollFinished * a.finishedOrdersOnPhone) + (m.pollFinished ? sessions * 0.2 * a.finishedOrdersOnPhone * a.sessionMinutes * 2 : 0),
    dashboards: rounds * m.requestsPerSignal + s.dashboards * a.dashboardOpensPerDay * 14 + a.dispatcherHours * a.dispatcherPollsPerHour * (D ? 1 : 0),
    couriers: couriers * a.courierHours * (kind === 'after' ? 30 + 30 : 120 + 30) + (m.courierHears === 'all' ? signals * couriers : signals * 0.6) + D * 8,
    tracking: D * (MEASURED.delivery.workerRequests + a.customerWatchShare * a.mapOpensPerDelivery * a.mapRequests) + D * (kind === 'after' ? a.screenOffShare * a.backgroundPosts.after : a.backgroundPosts.before),
    staffWork: T * a.stepsPerOrder * 1.5 + sessions * a.signInShare,
  };
  const workerRequests = Object.values(asks).reduce((x, y) => x + y, 0);
  const d1Read = sessions * (m.home() + miss * MEASURED.session.catalogue * m.catalogue(N) + a.searchShare * 1.3 * m.search(N) + a.productsPerSession * (m.product(N) + m.related(N)) + m.analyticsPerSession * m.analytics() + a.signedIn * 6 * m.notices())
    + T * (2 * m.quote(N, M) + m.checkout(N, M) + a.stepsPerOrder * m.step()) + D * a.stepsPerDelivery * m.step() + rounds * (m.sync(N, M) + m.live(N, M, T) + m.orders(N, M)) + s.dashboards * a.dashboardOpensPerDay * m.dashboardOpen(N, M, T)
    + a.dispatcherHours * a.dispatcherPollsPerHour * m.dispatcher(N, M / couriers * couriers) + couriers * a.courierHours * (kind === 'after' ? 30 : 120) * m.courierList(N, M / couriers) + (m.courierHears === 'all' ? signals * couriers : signals * 0.6) * m.courierSync(N, M / couriers) + asks.waiting * 0.3 * m.guestOrder();
  const d1Written = sessions * (m.analyticsPerSession * m.analyticsWritten + a.signInShare * 7) + T * (m.checkoutWritten + a.stepsPerOrder * m.stepWritten) + D * a.stepsPerDelivery * m.stepWritten;
  const posts = D * (kind === 'after' ? a.screenOffShare * a.backgroundPosts.after : a.backgroundPosts.before), doRequests = D * (MEASURED.delivery.hubCalls + MEASURED.delivery.messages / 20) + posts + signals + a.dispatcherHours * a.dispatcherPollsPerHour * Math.min(40, D * 30 / 60 / a.shopHours);
  return {
    workerRequests, d1Read, d1Written, doRequests, doGBs: (D * (MEASURED.delivery.messages + 40) + posts + signals) * a.hubAwakeMs / 1000 * 0.128, doWritten: D * MEASURED.delivery.hubWritten,
    r2ClassBMonth: (asks.pictures + D * (a.customerWatchShare * a.mapRequests + 5)) * 30, r2ClassAMonth: D * 2 * 30, d1MB: M * a.kbPerOrder / 1000 + sessions * Math.min(history, a.statisticsDays) * MEASURED.kbPerVisit / 1000 + N * 0.003 + s.customers * 0.002,
    cpuMs: workerRequests * MEASURED.cpuMs.ordinary + sessions * a.signInShare * MEASURED.cpuMs.signIn, asks, couriers, signals, orders: T, history: M,
  };
}
const FREE_OF = [['Worker soʻrovlari', 'workerRequests', F.workerRequestsPerDay, BACKGROUND.requests], ['D1 oʻqilgan satr', 'd1Read', F.d1RowsReadPerDay, BACKGROUND.d1Read], ['D1 yozilgan satr', 'd1Written', F.d1RowsWrittenPerDay, BACKGROUND.d1Written], ['DO soʻrovlari', 'doRequests', F.doRequestsPerDay, 0], ['DO davomiyligi (GB-s)', 'doGBs', F.doGBsPerDay, 0], ['DO yozilgan satr', 'doWritten', F.doRowsWrittenPerDay, 0], ['R2 Class B (oy)', 'r2ClassBMonth', F.r2ClassBPerMonth, 0], ['R2 Class A (oy)', 'r2ClassAMonth', F.r2ClassAPerMonth, 0], ['D1 baza hajmi (MB)', 'd1MB', F.d1DatabaseMB, 0]];
/** Share of each Free allowance, the account's other projects included. `times` = 1 an ordinary day, ASSUMED.peakDay a busy one. */
export function freeShares(d, times = 1) {
  const list = FREE_OF.map(([name, key, limit, other]) => ({ name, key, used: d[key] * (/Month|MB/.test(key) ? 1 : times) + other, limit, share: (d[key] * (/Month|MB/.test(key) ? 1 : times) + other) / limit })).sort((x, y) => y.share - x.share);
  return { list, first: list[0], fits: list[0].share < 1 };
}
const over = (used, { included, perMillion, perGB, round }) => { const extra = Math.max(0, used - included), unit = perGB ? 1 : 1e6, n = extra / unit; return (round ? Math.ceil(n) : n) * (perGB ?? perMillion); };
/** Month of 30 such days on Workers Paid: the base fee and, apart from it, what exceeds its allowances (USD, no tax, no SMS or bank). */
export function paidMonth(d, r2GB = 0.2) {
  const x = { workerRequests: over(d.workerRequests * 30 + BACKGROUND.requests * 30, PAID.workerRequests), workerCpu: over(d.cpuMs * 30, PAID.workerCpuMs), d1Read: over((d.d1Read + BACKGROUND.d1Read) * 30, PAID.d1RowsRead), d1Written: over((d.d1Written + BACKGROUND.d1Written) * 30, PAID.d1RowsWritten), doRequests: over(d.doRequests * 30, PAID.doRequests), doDuration: over(d.doGBs * 30, PAID.doGBs), doWritten: over(d.doWritten * 30, PAID.doRowsWritten), r2B: over(d.r2ClassBMonth, PAID.r2ClassB), r2A: over(d.r2ClassAMonth, PAID.r2ClassA), d1Storage: over(d.d1MB / 1000, PAID.d1StorageGB), r2Storage: over(r2GB, PAID.r2StorageGB) };
  const extra = Object.values(x).reduce((a, b) => a + b, 0); return { base: PAID.baseUsd, extra, total: PAID.baseUsd + extra, parts: x };
}

const n = v => Math.round(v).toLocaleString('en-US').replace(/,/g, ' '), pc = v => `${v >= 0.1 ? Math.round(v * 100) : (v * 100).toFixed(1)} %`, usd = v => '$' + v.toFixed(2);
export function report() {
  const out = [], row = (...c) => out.push('| ' + c.join(' | ') + ' |'), head = (...c) => { row(...c); out.push('|' + c.map((_, i) => (i ? '---:' : '---')).join('|') + '|'); }, names = SCENARIOS.map(s => `${n(s.customers)} / ${n(s.deliveries)}`), D = k => SCENARIOS.map(s => day(s, k));
  const A = D('after'), B = D('before');
  out.push('### Bir kunlik sarf (model, oddiy kun, bir yillik tarix bilan)', ''); head('Resurs', 'Free chegarasi', ...names);
  for (const [name, key, limit, other] of FREE_OF) row(name, n(limit), ...A.map(d => `${n(d[key] + other)} (${pc((d[key] + other) / limit)})`));
  out.push('', '### Xulosa', ''); head('Mijoz / yetkazish', ...names);
  row('Birinchi tugaydigan limit', ...A.map(d => { const f = freeShares(d).first; return `${f.name}: ${pc(f.share)}`; })); row(`Gavjum kun (×${ASSUMED.peakDay})`, ...A.map(d => { const f = freeShares(d, ASSUMED.peakDay).first; return `${f.name}: ${pc(f.share)}`; }));
  row('Free yetadimi', ...A.map(d => (freeShares(d, ASSUMED.peakDay).fits ? 'ha, gavjum kunda ham' : freeShares(d).fits ? 'oddiy kunda ha, gavjum kunda yoʻq' : 'yoʻq'))); row('Eng gavjum soatda soʻrov/s', ...A.map(d => (d.workerRequests * ASSUMED.peakDay * ASSUMED.peakHourShare / 3600).toFixed(1)));
  row('Paid: asosiy toʻlov', ...A.map(() => usd(PAID.baseUsd))); row('Paid: ortigʻi', ...A.map(d => usd(paidMonth(d).extra))); row('Paid: oyiga jami', ...A.map(d => usd(paidMonth(d).total)));
  out.push('', '### Bu fazadan oldingi kod bilan (shu taxminlar)', ''); head('Resurs', ...names);
  for (const [name, key, limit, other] of FREE_OF.slice(0, 4)) row(name, ...B.map(d => `${n(d[key] + other)} (${pc((d[key] + other) / limit)})`)); row('Paid: oyiga jami', ...B.map(d => usd(paidMonth(d).total)));
  out.push('', '### Worker soʻrovlari nimaga ketadi (keyin)', ''); head('Nima uchun', ...names); const label = { shopping: 'Katalog, qidiruv, mahsulot, buyurtma', pictures: 'Rasmlar', statistics: 'Statistika', waiting: 'Ochiq buyurtma va bildirishnomani kutish', dashboards: 'Admin panellar va dispetcher', couriers: 'Kuryer ilovalari', tracking: 'Jonli kuzatuv va xarita', staffWork: 'Xodim amallari va kirish' };
  for (const k of Object.keys(label)) row(label[k], ...A.map(d => n(d.asks[k])));
  out.push('', '### Yangi doʻkon (30 kunlik tarix) bilan solishtirish', ''); head('D1 oʻqilgan satr', ...names); row('30 kunlik tarix', ...SCENARIOS.map(s => pc((day(s, 'after', ASSUMED, 30).d1Read + BACKGROUND.d1Read) / F.d1RowsReadPerDay))); row('365 kunlik tarix', ...A.map(d => pc((d.d1Read + BACKGROUND.d1Read) / F.d1RowsReadPerDay)));
  // the number of customers at which the first allowance is used up, deliveries growing with them
  const edge = times => { let lo = 1, hi = 100_000; for (let i = 0; i < 40; i++) { const c = (lo + hi) / 2, s = { customers: c, deliveries: c * 0.03, products: 500 + c / 10, dashboards: 1 + Math.floor(c / 4000), cache: Math.min(.6, .1 + c / 12_000) }; if (freeShares(day(s), times).fits) lo = c; else hi = c; } return lo; };
  out.push('', `Free chegarasi (yetkazish = mijozlarning 3 %): oddiy kunda ≈ **${n(Math.round(edge(1) / 50) * 50)}** faol mijoz, ×${ASSUMED.peakDay} gavjum kun bilan ≈ **${n(Math.round(edge(ASSUMED.peakDay) / 50) * 50)}**; taklif qilingan 70 % zaxira bilan oddiy kunda ≈ **${n(Math.round(edge(1 / 0.7) / 50) * 50)}**.`);
  return out.join('\n');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) console.log(report());
