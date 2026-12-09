// Android Admin update notice (docs/AUTOMATIC_UPDATES.md). Shows a banner when the owner has published a newer signed
// APK; the download opens in the browser and Android asks the user to confirm the installation (same signature only).
import { useEffect, useState } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { openExternal } from '../../../packages/ui/src/native';
import { friendlyError } from '../../../packages/ui/src/format';
import { Field, Panel } from './components';
import type { Request } from './expansion';

type Release = { versionCode: number; url: string; sha256: string; notes: string };
const installed = () => { try { return Number((window as { FayzNative?: { appVersionCode?: () => number } }).FayzNative?.appVersionCode?.() || 0); } catch { return 0; } };

export function UpdateBanner({ request }: { request: Request }) {
  const [release, setRelease] = useState<Release | null>(null);
  const [hidden, setHidden] = useState(false);
  const current = installed();
  useEffect(() => { if (current) request<{ adminAndroid: Release | null }>('/admin/app-release').then(r => setRelease(r.adminAndroid)).catch(() => undefined); }, [current]);
  if (!current || !release || release.versionCode <= current || hidden) return null;
  return <div className="banner banner-info page-banner" role="status"><Icon name="upload" size={20} /><div>
    <strong>Ilovaning yangi versiyasi bor</strong>{release.notes || `Versiya kodi ${release.versionCode} (oʻrnatilgan: ${current}).`}
    <span className="t-caption update-hash">SHA-256: {release.sha256.slice(0, 16)}…{release.sha256.slice(-8)}</span>
    <div className="banner-actions"><button className="btn btn-sm btn-primary" onClick={() => openExternal(release.url)}>Yuklab olish</button><button className="btn btn-sm btn-secondary" onClick={() => setHidden(true)}>Keyinroq</button></div>
  </div></div>;
}

export function AppReleasePanel({ request }: { request: Request }) {
  const [form, setForm] = useState({ versionCode: '', url: '', sha256: '', notes: '' });
  const [state, setState] = useState('');
  useEffect(() => { request<{ adminAndroid: Release | null }>('/admin/app-release').then(r => r.adminAndroid && setForm({ versionCode: String(r.adminAndroid.versionCode), url: r.adminAndroid.url, sha256: r.adminAndroid.sha256, notes: r.adminAndroid.notes })).catch(() => undefined); }, []);
  const save = async (clear = false) => {
    setState('');
    try { await request('/admin/app-release', { method: 'PUT', body: JSON.stringify({ adminAndroid: clear ? null : { versionCode: Number(form.versionCode), url: form.url, sha256: form.sha256, notes: form.notes } }) }); setState(clear ? 'Eʼlon olib tashlandi' : 'Saqlandi — xodimlar ilovasida eʼlon chiqadi'); if (clear) setForm({ versionCode: '', url: '', sha256: '', notes: '' }); }
    catch (e) { setState(friendlyError(e)); }
  };
  return <Panel title="Admin ilova yangilanishi (Android)" subtitle="Yangi imzolangan APK eʼloni">
    <div className="form-grid">
      <Field label="Versiya kodi (versionCode)"><input inputMode="numeric" value={form.versionCode} onChange={e => setForm({ ...form, versionCode: e.target.value.replace(/\D/g, '') })} /></Field>
      <Field label="APK havolasi (https)"><input type="url" value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} /></Field>
      <Field label="SHA-256" hint="artifacts/metadata/SHA256SUMS.txt dan" wide><input value={form.sha256} onChange={e => setForm({ ...form, sha256: e.target.value.trim() })} /></Field>
      <Field label="Izoh (ixtiyoriy)" wide><input value={form.notes} maxLength={300} onChange={e => setForm({ ...form, notes: e.target.value })} /></Field>
    </div>
    {state && <p className="t-caption" role="status">{state}</p>}
    <div className="banner-actions"><button className="btn btn-primary" onClick={() => void save()}>Saqlash</button><button className="btn btn-secondary" onClick={() => void save(true)}>Eʼlonni olib tashlash</button></div>
  </Panel>;
}

/** Owner switch for maintenance: every app shows the notice and the server refuses new orders (browsing still works). */
export function MaintenancePanel({ request }: { request: Request }) {
  const [on, setOn] = useState(false), [message, setMessage] = useState(''), [state, setState] = useState('');
  useEffect(() => { request<{ settings: Record<string, string> }>('/settings').then(r => { setOn(r.settings.maintenance_mode === '1'); setMessage(r.settings.maintenance_message || ''); }).catch(() => undefined); }, []);
  const save = async (next: boolean) => {
    setState('');
    try { await request('/admin/settings', { method: 'PUT', body: JSON.stringify({ maintenance_mode: next ? '1' : '0', maintenance_message: message }) }); setOn(next); setState(next ? 'Yoqildi: yangi buyurtmalar qabul qilinmaydi' : 'Oʻchirildi: buyurtmalar qabul qilinmoqda'); }
    catch (e) { setState(friendlyError(e)); }
  };
  return <Panel title="Texnik xizmat rejimi" subtitle="Yangi buyurtmalarni vaqtincha toʻxtatish">
    <Field label="Mijozlarga xabar" hint="Boʻsh qolsa standart matn koʻrsatiladi" wide><input value={message} maxLength={200} onChange={e => setMessage(e.target.value)} /></Field>
    {state && <p className="t-caption" role="status">{state}</p>}
    <div className="banner-actions">{on ? <button className="btn btn-primary" onClick={() => void save(false)}>Buyurtmalarni qayta yoqish</button> : <button className="btn btn-danger" onClick={() => void save(true)}>Buyurtmalarni toʻxtatish</button>}</div>
  </Panel>;
}
