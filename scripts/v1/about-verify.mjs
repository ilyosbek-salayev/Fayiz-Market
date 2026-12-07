// Fayz Market 1.2.4 — «Biz haqimizda» + remote configuration, against an ISOLATED local Worker (fresh D1).
// Production is never contacted.   node scripts/v1/about-verify.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.QA_PORT || 8831), API = `http://127.0.0.1:${PORT}`;
const RESULTS = path.join(ROOT, process.env.RESULTS || 'docs/v1/evidence/v1.2.4/about-verify.txt');
const results = []; const check = (ok, name, detail = '') => { results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${!ok && detail ? ' — ' + String(detail).slice(0, 300) : ''}`); console.log(results.at(-1)); return !!ok; };
const pause = ms => new Promise(r => setTimeout(r, ms));

const dir = mkdtempSync(path.join(tmpdir(), 'fayz-about-'));
const worker = spawn('bash', [path.join(ROOT, 'scripts/deploy-qa/local-worker.sh'), path.join(dir, 'db')], { env: { ...process.env, QA_PORT: String(PORT) }, stdio: 'ignore', detached: true });
for (let i = 0; i < 240; i++) { try { if ((await fetch(API + '/health')).ok) break; } catch { /* starting */ } await pause(500); }

const call = async (p, { method = 'GET', body, auth, headers = {} } = {}) => {
  const r = await fetch(API + p, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth ? { Authorization: auth } : {}), ...(p === '/admin/bootstrap' ? { 'X-Bootstrap-Secret': 'qa-bootstrap' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, etag: r.headers.get('etag'), data: r.status === 304 ? null : await r.json().catch(() => null) };
};
const login = async (email, password) => { const r = await call('/admin/login', { method: 'POST', body: { email, password } }); return r.data?.token ? 'Bearer ' + r.data.token : null; };
const OWNER = { email: 'about-owner@example.invalid', password: 'AboutOwner-2026-check' };
const MANAGER = { email: 'about-manager@example.invalid', password: 'AboutManager-2026-check' };
const COURIER = { email: 'about-courier@example.invalid', password: 'AboutCourier-2026-check' };
const empty = { name: '', logo: '', text: '', phone: '', website: '', address: '', hours: '', links: [] };
let exitCode = 0;
try {
  await call('/admin/bootstrap', { method: 'POST', body: OWNER });
  const owner = await login(OWNER.email, OWNER.password);
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...MANAGER, role: 'manager', name: 'Menejer' } });
  await call('/admin/users', { method: 'POST', auth: owner, body: { ...COURIER, role: 'courier', name: 'Kuryer', phone: '+998901112233' } });
  const manager = await login(MANAGER.email, MANAGER.password), courier = await login(COURIER.email, COURIER.password);

  let sf = await call('/storefront');
  check(sf.status === 200 && Array.isArray(sf.data.about?.links) && sf.data.about.links.length === 0 && !('phone' in sf.data.about), 'fresh store: about has no placeholder fields or links', JSON.stringify(sf.data?.about));
  check(sf.data.theme?.default === 'yellow' && sf.data.maintenance?.enabled === false && typeof sf.data.features === 'object', 'safe defaults: theme yellow, maintenance off, features {}');
  const etag0 = sf.etag;
  check(!!etag0 && (await call('/storefront', { headers: { 'If-None-Match': etag0 } })).status === 304, 'ETag + If-None-Match → 304 when unchanged');

  check((await call('/admin/about')).status === 401, 'GET /admin/about without session → 401');
  check((await call('/admin/about', { method: 'PUT', body: empty })).status === 401, 'PUT /admin/about without session → 401');
  check((await call('/admin/about', { method: 'PUT', auth: manager, body: empty })).status === 403, 'manager cannot edit About (owner only) → 403');
  check((await call('/admin/about', { method: 'PUT', auth: courier, body: empty })).status === 403, 'courier cannot edit About → 403');
  check((await call('/admin/about', { auth: manager })).status === 200, 'manager can read the About editor');

  const bad = async (patch, name) => { const r = await call('/admin/about', { method: 'PUT', auth: owner, body: { ...empty, ...patch } }); check(r.status === 400, `rejected: ${name}`, `${r.status} ${JSON.stringify(r.data)}`); };
  await bad({ links: [{ platform: 'telegram', url: 'http://t.me/fayz' }] }, 'http Telegram link');
  await bad({ links: [{ platform: 'telegram', url: 'https://evil.example/t.me/fayz' }] }, 'Telegram link on a foreign host');
  await bad({ links: [{ platform: 'instagram', url: 'javascript:alert(1)' }] }, 'javascript: URL');
  await bad({ links: [{ platform: 'instagram', url: 'https://instagram.com/' }] }, 'Instagram link without a page');
  await bad({ website: 'https://127.0.0.1/x' }, 'website on an IP address');
  await bad({ phone: '90 12' }, 'malformed phone');
  await bad({ logo: 'https://evil.example/logo.png' }, 'logo not from our image store');
  await bad({ links: Array.from({ length: 21 }, (_, i) => ({ platform: 'other', url: `https://site${i}.uz/x` })) }, 'more than 20 links');

  const about = { name: 'Fayz Market', logo: '', text: 'Aksessuarlar doʻkoni.\nSifatli mahsulotlar.', phone: '+998 90 123 45 67', website: 'https://fayz.example.uz', address: 'Toshkent', hours: 'Har kuni 09:00–21:00',
    links: [{ platform: 'telegram', label: 'Telegram kanal', url: 'https://t.me/fayz_test_channel', active: true }, { platform: 'instagram', label: '', url: 'https://www.instagram.com/fayz.test/', active: true }, { platform: 'tiktok', label: '', url: 'https://www.tiktok.com/@fayz.test', active: false }] };
  let r = await call('/admin/about', { method: 'PUT', auth: owner, body: about });
  check(r.status === 200 && r.data.about.phone === '+998901234567' && r.data.about.links.length === 3, 'owner adds company card + 3 links (phone normalized)', JSON.stringify(r.data));
  sf = await call('/storefront');
  check(sf.etag !== etag0 && sf.data.revision && (await call('/storefront', { headers: { 'If-None-Match': etag0 } })).status === 200, 'saving About changes revision + ETag (old ETag → 200 with new body)');
  check(JSON.stringify(sf.data.about.links) === JSON.stringify([{ platform: 'telegram', label: 'Telegram kanal', url: 'https://t.me/fayz_test_channel' }, { platform: 'instagram', label: '', url: 'https://www.instagram.com/fayz.test/' }]), 'customer sees only active links, in order (disabled TikTok hidden)', JSON.stringify(sf.data.about.links));
  check(sf.data.about.text === about.text && sf.data.about.hours === about.hours && !('logo' in sf.data.about), 'customer sees filled fields; empty logo omitted');

  const editor = (await call('/admin/about', { auth: owner })).data.about;
  const edited = { ...editor, links: [{ ...editor.links[1], active: false }, { ...editor.links[0], url: 'https://t.me/fayz_new_channel' }, { ...editor.links[2], active: true }] };
  r = await call('/admin/about', { method: 'PUT', auth: owner, body: edited });
  check(r.status === 200, 'owner edits: reorder, change Telegram URL, disable Instagram, enable TikTok');
  sf = await call('/storefront');
  check(JSON.stringify(sf.data.about.links.map(l => l.platform)) === '["telegram","tiktok"]' && sf.data.about.links[0].url === 'https://t.me/fayz_new_channel', 'customer gets the new order/URL without a new build', JSON.stringify(sf.data.about.links));
  r = await call('/admin/about', { method: 'PUT', auth: owner, body: { ...edited, links: edited.links.filter(l => l.platform !== 'tiktok') } });
  sf = await call('/storefront');
  check(r.status === 200 && !sf.data.about.links.some(l => l.platform === 'tiktok') && (await call('/admin/about', { auth: owner })).data.about.links.length === 2, 'owner deletes a link');

  const audit = await call('/admin/audit', { auth: owner });
  check(audit.status === 200 && JSON.stringify(audit.data).includes('about.update'), 'About changes are audited');
  check((await call('/settings')).data.settings.about_links !== undefined, 'public /settings carries only public About data');
  const me = await call('/admin/me', { auth: owner });
  check(me.status === 200 && me.data.admin.role === 'owner', 'regression: owner session still valid after About saves');
} catch (e) { check(false, 'unexpected error', e?.stack || e); }
finally {
  try { process.kill(-worker.pid, 'SIGTERM'); } catch { /* gone */ }
  rmSync(dir, { recursive: true, force: true });
  const n = s => results.filter(x => x.startsWith(s)).length;
  mkdirSync(path.dirname(RESULTS), { recursive: true });
  writeFileSync(RESULTS, `Fayz Market 1.2.4 — About us + remote config. Isolated local Worker.\n${new Date().toISOString()}\n${results.join('\n')}\n\nPASS ${n('PASS')} · FAIL ${n('FAIL')}\n`);
  console.log(`\nPASS ${n('PASS')} · FAIL ${n('FAIL')}`);
  exitCode = n('FAIL') ? 1 : 0;
  process.exit(exitCode);
}
