// Profil → «Biz haqimizda»: everything comes from GET /storefront (`about`), cached with the storefront for offline use.
// Empty fields and disabled links are never sent by the server, so nothing here is a placeholder.
import { useEffect, useRef } from 'react';
import { Icon } from '../../../packages/ui/src/Icon';
import { BrandMark, type Brand } from '../../../packages/ui/src/brand';
import { openExternal } from '../../../packages/ui/src/native';
import { useBackClose } from '../../../packages/ui/src/back';
import { SocialIcon, isSafeLink, platformName, type About } from '../../../packages/ui/src/social';
import { track } from './analytics';
import { t } from '../../../packages/ui/src/i18n';

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

export function hasAbout(about: About | undefined): about is About {
  return !!about && !!(about.text || about.phone || about.website || about.address || about.hours || about.links?.length);
}

export function AboutScreen({ about, brand, dark, offline, version, onClose }: { about: About; brand: Brand; dark: boolean; offline: boolean; version: string; onClose: () => void }) {
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const back = () => history.back();
  useBackClose(true, back);
  useEffect(() => {
    history.pushState({ fayz: 'about' }, '');
    const onPop = () => closeRef.current();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') history.back(); };
    window.addEventListener('popstate', onPop); window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('popstate', onPop); window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, []);
  const open = (url: string) => {
    if (!isSafeLink(url)) return;
    const host = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    if (/(^|\.)(t\.me|telegram\.me)$/.test(host)) track('telegram_click'); else if (/(^|\.)instagram\.com$/.test(host)) track('instagram_click');
    openExternal(url);
  };
  const links = (about.links || []).filter(l => isSafeLink(l.url));
  const tel = about.phone ? about.phone.replace(/[^\d+]/g, '') : '';
  const logoBrand = about.logo ? { ...brand, logoLight: about.logo, logoDark: about.logo } : brand;

  return <div className="store-screen about-screen" role="dialog" aria-modal="true" aria-label={t('Biz haqimizda')}>
    <header className="store-top">
      <button type="button" className="icon-btn filled" onClick={back} aria-label={t('Orqaga')}><Icon name="back" /></button>
      <div className="store-top-title"><strong>{t('Biz haqimizda')}</strong><span>{about.name || brand.name}</span></div>
    </header>
    <div className="about-body">
      {offline && <div className="banner banner-info" role="status"><Icon name="wifiOff" size={20} /><div>{t('Internet yoʻq — oxirgi saqlangan maʼlumot koʻrsatilmoqda.')}</div></div>}
      <section className="about-hero">
        <BrandMark size={72} brand={logoBrand} dark={dark} />
        <h1 className="t-h1">{about.name || brand.name}</h1>
        {brand.tagline && !about.name && <p className="t-caption">{brand.tagline}</p>}
      </section>
      {about.text && <section className="panel"><p className="t-body about-text">{about.text}</p></section>}
      {links.length > 0 && <section className="panel">
        <div className="info-rows">
          {links.map((l, i) => <button key={i} type="button" className="info-row as-btn about-social" data-platform={l.platform} onClick={() => open(l.url)}>
            <span className="about-social-icon"><SocialIcon platform={l.platform} /></span>
            <div><span>{l.label || platformName(l.platform)}</span><span className="t-caption">{hostOf(l.url)}{new URL(l.url).pathname.replace(/\/$/, '')}</span></div>
            <Icon name="share" size={18} />
          </button>)}
        </div>
      </section>}
      {(tel || about.website || about.address || about.hours) && <section className="panel">
        <div className="info-rows">
          {tel && <a className="info-row as-btn" href={`tel:${tel}`}><Icon name="phone" size={20} /><div><span className="t-caption">{t('Telefon')}</span><span className="num">{about.phone}</span></div><Icon name="chevron" size={18} /></a>}
          {about.website && isSafeLink(about.website) && <button type="button" className="info-row as-btn" onClick={() => open(about.website!)}><SocialIcon platform="website" size={20} /><div><span className="t-caption">{t('Veb-sayt')}</span><span>{hostOf(about.website)}</span></div><Icon name="share" size={18} /></button>}
          {about.address && <div className="info-row"><Icon name="pin" size={20} /><div><span className="t-caption">{t('Manzil')}</span><span>{about.address}</span></div></div>}
          {about.hours && <div className="info-row"><Icon name="clock" size={20} /><div><span className="t-caption">{t('Ish vaqti')}</span><span>{about.hours}</span></div></div>}
        </div>
      </section>}
      <p className="t-caption app-version">{t('Fayz Market · versiya')}{" "}{version}</p>
    </div>
  </div>;
}
