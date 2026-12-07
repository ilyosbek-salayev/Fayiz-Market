// Sozlamalar → Biz haqimizda: company card and social links shown in the customer app's Profile → «Biz haqimizda».
// Saved to production through PUT /admin/about (owner only — the API enforces it; others see the form read-only).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { friendlyError } from '../../../packages/ui/src/format';
import { SOCIAL_PLATFORMS, SocialIcon, linkProblem, platformName, type SocialPlatform } from '../../../packages/ui/src/social';
import { Field, Panel, Toggle } from './components';
import type { Request } from './expansion';
import { prepareLogo, type Upload } from './storefront-admin';

type Link = { id?: string; platform: SocialPlatform; label: string; url: string; active: boolean };
type AboutForm = { name: string; logo: string; text: string; phone: string; website: string; address: string; hours: string; links: Link[] };
type Result = { ok: boolean; text: string } | null;

const strip = (a: AboutForm) => ({ ...a, links: a.links.map(({ id, platform, label, url, active }) => ({ id, platform, label, url, active })) });

export function AboutPanel({ request, upload, canEdit }: { request: Request; upload: Upload; canEdit: boolean }) {
  const [server, setServer] = useState<AboutForm | null>(null);
  const [form, setForm] = useState<AboutForm | null>(null);
  const [busy, setBusy] = useState(''); const [result, setResult] = useState<Result>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(() => request<{ about: AboutForm }>('/admin/about').then(r => { const a = strip(r.about); setServer(a); setForm(a); }).catch(e => setResult({ ok: false, text: friendlyError(e) })), []);
  useEffect(() => { void load(); }, [load]);
  if (!form || !server) return <Panel title="Biz haqimizda">{result ? <div className="banner banner-error" role="alert"><Icon name="alert" size={20} /><div>{result.text}</div></div> : <div className="skeleton" style={{ height: 120 }} />}</Panel>;

  const dirty = JSON.stringify(form) !== JSON.stringify(server);
  const set = (patch: Partial<AboutForm>) => setForm({ ...form, ...patch });
  const setLink = (i: number, patch: Partial<Link>) => set({ links: form.links.map((l, j) => j === i ? { ...l, ...patch } : l) });
  const move = (i: number, d: -1 | 1) => { const links = [...form.links]; const j = i + d; if (j < 0 || j >= links.length) return; [links[i], links[j]] = [links[j], links[i]]; set({ links }); };
  const add = (platform: SocialPlatform) => set({ links: [...form.links, { platform, label: '', url: '', active: true }] });
  const pickLogo = async (f?: File) => {
    if (!f) return; setBusy('logo'); setResult(null);
    try { const r = await upload('/admin/branding/logo', await prepareLogo(f)); set({ logo: r.url }); setResult({ ok: true, text: 'Logo yuklandi. «Saqlash»ni bosing.' }); }
    catch (e) { setResult({ ok: false, text: friendlyError(e) }); } finally { setBusy(''); }
  };
  const problem = () => {
    if (form.phone && !/^\+\d{7,15}$/.test(form.phone.replace(/[\s()-]/g, ''))) return 'Telefon raqami +998901234567 koʻrinishida boʻlsin';
    if (form.website && linkProblem('website', form.website)) return 'Veb-sayt: ' + linkProblem('website', form.website).replace(/^[^:]+: /, '');
    for (const l of form.links) { const p = linkProblem(l.platform, l.url); if (p) return p; }
    return '';
  };
  const save = async () => {
    const p = problem(); if (p) { setResult({ ok: false, text: p }); return; }
    setBusy('save'); setResult(null);
    try { const r = await request<{ about: AboutForm }>('/admin/about', { method: 'PUT', body: JSON.stringify(form) }); const a = strip(r.about); setServer(a); setForm(a); setResult({ ok: true, text: 'Saqlandi. Mijoz ilovasida yangi APK’siz koʻrinadi.' }); }
    catch (e) { setResult({ ok: false, text: friendlyError(e) }); } finally { setBusy(''); }
  };
  const has = (p: SocialPlatform) => form.links.some(l => l.platform === p);

  return <Panel className="stack-panel about-admin" title="Biz haqimizda" subtitle="Mijoz ilovasi: Profil → Biz haqimizda. Boʻsh maydonlar va oʻchirilgan havolalar mijozga koʻrinmaydi.">
    {result && <div className={`banner ${result.ok ? 'banner-success' : 'banner-error'}`} role={result.ok ? 'status' : 'alert'}><Icon name={result.ok ? 'check' : 'alert'} size={20} /><div>{result.text}</div></div>}
    <div className="form-grid">
      <Field label="Kompaniya yoki doʻkon nomi" hint="Boʻsh boʻlsa brend nomi ishlatiladi"><input className="input" value={form.name} maxLength={80} readOnly={!canEdit} onChange={e => set({ name: e.target.value })} /></Field>
      <Field label="Telefon raqami" hint="+998901234567"><input className="input" value={form.phone} inputMode="tel" maxLength={20} readOnly={!canEdit} onChange={e => set({ phone: e.target.value })} /></Field>
      <Field label="Kompaniya haqida" wide><textarea className="input" value={form.text} maxLength={2000} rows={4} readOnly={!canEdit} onChange={e => set({ text: e.target.value })} /></Field>
      <Field label="Rasmiy veb-sayt" hint="https:// bilan"><input className="input" value={form.website} inputMode="url" maxLength={300} readOnly={!canEdit} placeholder="https://" onChange={e => set({ website: e.target.value })} /></Field>
      <Field label="Ish vaqti"><input className="input" value={form.hours} maxLength={200} readOnly={!canEdit} placeholder="Har kuni 09:00–21:00" onChange={e => set({ hours: e.target.value })} /></Field>
      <Field label="Doʻkon manzili" wide><input className="input" value={form.address} maxLength={200} readOnly={!canEdit} onChange={e => set({ address: e.target.value })} /></Field>
    </div>
    <div className="about-logo-row">
      {form.logo ? <img src={form.logo} alt="" width={56} height={56} className="about-logo-preview" /> : <span className="t-caption">Logo: brend logotipi ishlatiladi</span>}
      {canEdit && <>
        <input ref={file} type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={e => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" className="btn btn-sm btn-secondary" disabled={!!busy} onClick={() => file.current?.click()}>{busy === 'logo' ? <span className="spinner" /> : <Icon name="upload" size={16} />}Alohida logo</button>
        {form.logo && <button type="button" className="btn btn-sm btn-quiet" disabled={!!busy} onClick={() => set({ logo: '' })}>Brend logotipini ishlatish</button>}
      </>}
    </div>

    <h3 className="t-h3">Ijtimoiy tarmoqlar</h3>
    {!form.links.length && <p className="t-caption">Hali havola yoʻq. Telegram va Instagram qoʻshing.</p>}
    <ul className="about-links">
      {form.links.map((l, i) => {
        const meta = SOCIAL_PLATFORMS.find(s => s.id === l.platform)!;
        return <li key={l.id || `new-${i}`} className={`about-link${l.active ? '' : ' is-off'}`}>
          <span className="about-link-icon"><SocialIcon platform={l.platform} /></span>
          <div className="about-link-fields">
            <div className="about-link-row">
              <select className="input" value={l.platform} disabled={!canEdit} aria-label="Platforma" onChange={e => setLink(i, { platform: e.target.value as SocialPlatform })}>{SOCIAL_PLATFORMS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <input className="input" value={l.label} maxLength={40} readOnly={!canEdit} placeholder={`Nomi (ixtiyoriy) — masalan «${platformName(l.platform)} kanali»`} aria-label="Nomi" onChange={e => setLink(i, { label: e.target.value })} />
            </div>
            <input className="input" value={l.url} maxLength={300} inputMode="url" readOnly={!canEdit} placeholder={meta.example} aria-label="Havola" onChange={e => setLink(i, { url: e.target.value })} />
          </div>
          {canEdit && <div className="about-link-actions">
            <Toggle label="Faol" checked={l.active} onChange={v => setLink(i, { active: v })} />
            <button type="button" className="icon-btn" aria-label="Yuqoriga" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="chevron" size={18} className="rot-up" /></button>
            <button type="button" className="icon-btn" aria-label="Pastga" disabled={i === form.links.length - 1} onClick={() => move(i, 1)}><Icon name="chevron" size={18} className="rot-down" /></button>
            <button type="button" className="icon-btn danger" aria-label="Oʻchirish" onClick={() => set({ links: form.links.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button>
          </div>}
        </li>;
      })}
    </ul>
    {canEdit && <div className="about-add">
      {!has('telegram') && <button type="button" className="btn btn-sm btn-secondary" onClick={() => add('telegram')}><SocialIcon platform="telegram" size={16} />Telegram</button>}
      {!has('instagram') && <button type="button" className="btn btn-sm btn-secondary" onClick={() => add('instagram')}><SocialIcon platform="instagram" size={16} />Instagram</button>}
      <button type="button" className="btn btn-sm btn-quiet" disabled={form.links.length >= 20} onClick={() => add('other')}><Icon name="plus" size={16} />Boshqa tarmoq</button>
    </div>}
    {canEdit && <div className="form-actions end">
      <button type="button" className="btn btn-quiet" disabled={!dirty || !!busy} onClick={() => { setForm(server); setResult(null); }}>Bekor qilish</button>
      <button type="button" className="btn btn-primary" disabled={!dirty || !!busy} onClick={save}>{busy === 'save' ? <span className="spinner" /> : <Icon name="check" size={18} />}Saqlash</button>
    </div>}
  </Panel>;
}
