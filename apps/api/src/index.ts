import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { type Env } from './lib';
import { customerSession, registerCustomers } from './customers';
import { registerDelivery } from './delivery';
import { registerStaff } from './staff';
import { registerFeatures } from './features';
import { registerPayments } from './payments';
import { withManagedSecrets } from './secrets';
import { registerStorefront } from './storefront';
import { OrderHub, publishSync } from './realtime';
import { registerSync } from './sync';
import { registerHealth } from './health';
import { registerAbout } from './about';
import { registerWebPush } from './webpush';
import { registerCustomerWebPush } from './customer-web-push';
import { registerAnalytics } from './analytics';
import { registerLegal } from './legal';
import { registerReleases } from './releases';
import { registerMaps } from './maps';
import { registerNavigation } from './navigation';
import { registerLive } from './live';
import { clearMicroCache, microCache } from './microcache';
import { ctxOf } from './http';
import { registerErrorHandler } from './errors';
import { registerPublicCatalog } from './catalog-public';
import { registerOrders } from './orders';
import { registerAdminAuth } from './admin-auth';
import { registerAdminCatalog } from './admin-catalog';
import { registerAdminOrders } from './admin-orders';
import { registerCommerce } from './commerce';
import { registerCommerceAdmin } from './commerce-admin';
import { registerCrm } from './crm';
import { registerInventory } from './inventory';
import { registerFinance } from './finance';
import { registerNotices } from './notices';
import { registerCaseMessages } from './case-messages';
import { registerSecurity } from './security';
import { registerPaymentsOverview } from './payments-overview';

export { OrderHub };

const app = new Hono<Env>();
app.use('*', (c, next) => bodyLimit({ maxSize: c.req.path === '/admin/images' ? 5_000_000 : c.req.path === '/admin/branding/logo' ? 1_100_000 : 65_536, onError: c => c.json({ error: { code: 'BODY_TOO_LARGE', message: 'Soʻrov hajmi juda katta' } }, 413) })(c, next));
// Realtime: after any successful change, every open dashboard is told to refresh (see realtime.ts). Sign-in and
// code requests change no shop data and are left out.
const QUIET = /^\/(auth|pricing|customer\/auth|admin\/login|admin\/bootstrap|admin\/realtime|analytics|admin\/analytics|live|customer\/notices)(\/|$)|^\/customer\/cases\/\d+\/read$|^\/(orders|admin\/orders)\/\d+\/live-ticket$|^\/courier\/(deliveries\/\d+\/route-sync|availability)$/;
app.use('*', async (c, next) => {
  await next();
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS' && c.res.status < 400 && !QUIET.test(c.req.path)) { clearMicroCache(); publishSync(c.env, ctxOf(c)); }
});

app.use('*', async (c, next) => {
  const origin = c.req.header('Origin');
  if (origin && origin === c.env.APP_ORIGIN) {
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Vary', 'Origin');
    c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Bootstrap-Secret');
    c.header('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  }
  if (c.req.method === 'OPTIONS') return c.body(null, origin === c.env.APP_ORIGIN ? 204 : 403);
  await next();
});
// Credentials an owner entered in Admin → Integratsiyalar (encrypted in D1) override same-named Cloudflare secrets.
app.use('*', withManagedSecrets);
// Public catalogue reads: 15 s per-isolate cache (microcache.ts) — protects the single D1 database under load.
app.use('*', microCache);
registerErrorHandler(app);

app.use('/orders', customerSession);
// Gives the order rate-limit slot back when POST /orders did not create an order (abuse.ts).
app.use('/orders', async (c, next) => { await next(); if (c.req.method === 'POST' && c.res.status !== 201) c.get('releaseOrderLimit')?.(); });
app.use('/orders/*', customerSession);
registerHealth(app);
// Route groups — the order below is the registration order and must not change (auth middleware first).
registerPublicCatalog(app);
registerOrders(app);
registerAdminAuth(app);
registerAdminCatalog(app);
registerAdminOrders(app);

registerCustomers(app);
registerDelivery(app);
registerStaff(app);
registerFeatures(app);
registerSync(app);
registerStorefront(app);
registerAbout(app);
registerWebPush(app);
registerCustomerWebPush(app);
registerAnalytics(app);
registerLegal(app);
registerReleases(app);
registerPayments(app);
registerMaps(app);
registerNavigation(app);
registerLive(app);
registerCommerce(app);
registerCommerceAdmin(app);
registerCrm(app);
registerInventory(app);
registerFinance(app);
registerNotices(app);
registerCaseMessages(app);
registerSecurity(app);
registerPaymentsOverview(app);

export default app;
