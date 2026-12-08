import React, { useEffect } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { NON_DEFAULT_ACTIVE_CODES } from '../../i18n/config';

interface LanguageSeoHeadProps {
  title?: string;
  description?: string;
  path?: string;
}

const SEO_HREFLANG_CODES = ['vi', ...NON_DEFAULT_ACTIVE_CODES] as const;

export const LanguageSeoHead: React.FC<LanguageSeoHeadProps> = ({
  title,
  description,
  path = '',
}) => {
  const { language, t } = useLanguage();
  const { brand } = useBrand();
  const isNonVi = language !== 'vi';

  useEffect(() => {
    if (typeof document === 'undefined') return;

    // 1. Cập nhật document.title theo ngôn ngữ & Brand SSOT
    const defaultViTitle = `${brand.brandName} - ${brand.taglineVi}`;
    const defaultEnTitle = `${brand.brandName} - ${brand.taglineEn}`;
    const localizedHomeTitle = language !== 'vi' && language !== 'en' ? t('mall.pageTitles.home') : '';
    const finalTitle =
      title ||
      (localizedHomeTitle && localizedHomeTitle !== 'home'
        ? localizedHomeTitle
        : isNonVi
          ? defaultEnTitle
          : defaultViTitle);
    document.title = finalTitle;

    // 2. Cập nhật meta description
    const defaultViDesc = `${brand.brandName} - ${brand.taglineVi}. Mua sắm trực tuyến chất lượng cao, thanh toán VietQR tự động 0s.`;
    const defaultEnDesc = `${brand.brandName} - ${brand.taglineEn}. Multi-industry e-commerce store with instant 0s digital delivery.`;
    const localizedHomeDesc = language !== 'vi' && language !== 'en' ? t('mall.pageTitles.homeMetaDesc') : '';
    const finalDesc =
      description ||
      (localizedHomeDesc && localizedHomeDesc !== 'homeMetaDesc'
        ? localizedHomeDesc
        : isNonVi
          ? defaultEnDesc
          : defaultViDesc);

    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.setAttribute('name', 'description');
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute('content', finalDesc);

    // 3. Quản lý thẻ hreflang và canonical cho cả 6 ngôn ngữ (vi, en, zh, lo, th, ru) + x-default
    const origin = window.location.origin;
    const rawPath = path || window.location.pathname || '/';
    const stripped = rawPath.replace(/^\/(?:vi|en|zh|lo|th|ru)(?=\/|$)/i, '');
    const cleanPath = stripped ? (stripped.startsWith('/') ? stripped : `/${stripped}`) : '/';

    const buildLocalizedPath = (code: string): string => {
      if (!code || code === 'vi') return cleanPath;
      return cleanPath === '/' ? `/${code}/` : `/${code}${cleanPath}`;
    };

    const updateLinkTag = (rel: string, hreflang: string | null, href: string) => {
      const selector = hreflang
        ? `link[rel="${rel}"][hreflang="${hreflang}"]`
        : `link[rel="${rel}"]:not([hreflang])`;
      let el = document.querySelector(selector) as HTMLLinkElement | null;
      if (!el) {
        el = document.createElement('link');
        el.setAttribute('rel', rel);
        if (hreflang) el.setAttribute('hreflang', hreflang);
        document.head.appendChild(el);
      }
      el.setAttribute('href', href);
    };

    // Canonical
    const activeCode = /^(en|zh|lo|th|ru)$/i.test(language) ? language.toLowerCase() : 'vi';
    const currentLangPath = buildLocalizedPath(activeCode);
    updateLinkTag('canonical', null, `${origin}${currentLangPath}`);

    // Hreflang alternates (vi, en, zh, lo, th, ru + x-default)
    for (const code of SEO_HREFLANG_CODES) {
      updateLinkTag('alternate', code, `${origin}${buildLocalizedPath(code)}`);
    }
    updateLinkTag('alternate', 'x-default', `${origin}${cleanPath}`);
  }, [language, isNonVi, t, title, description, path, brand.brandName, brand.taglineVi, brand.taglineEn]);

  return null;
};
