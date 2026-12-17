import React, { useEffect, useState } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { DEFAULT_LANGUAGE, NON_DEFAULT_ACTIVE_CODES } from '../../i18n/config';
import { pickCmsLocaleOverride } from '../../i18n/storefrontMultilangText';

interface LanguageSeoHeadProps {
  title?: string;
  description?: string;
  path?: string;
}

export const SEO_HREFLANG_CODES = [DEFAULT_LANGUAGE, ...NON_DEFAULT_ACTIVE_CODES] as const;

export function buildLanguageSeoUrls(params: {
  language: string;
  origin: string;
  path?: string;
  currentPathname?: string;
}): {
  cleanPath: string;
  canonicalHref: string;
  alternates: Array<{ hreflang: string; href: string }>;
} {
  const { language, origin, path = '', currentPathname = '' } = params;
  const rawPath = path || currentPathname || '/';
  const stripped = rawPath.replace(/^\/(?:vi|en|zh|lo|th|ru)(?=\/|$)/i, '');
  const cleanPath = stripped ? (stripped.startsWith('/') ? stripped : `/${stripped}`) : '/';
  // Product routes map reciprocally between EN `/product/:id` and non-EN `/{lang}/san-pham/:id`
  // (matching functions/_worker.ts and strictly excluding /san-pham-cam-ban).
  const productRelMatch = !/^\/san-pham-cam-ban(?:\/|$)/i.test(cleanPath)
    ? /^\/(?:san-pham|product)\/([^/?#]+)\/?$/i.exec(cleanPath)
    : null;
  const isFeaturesPath = /^\/(?:features|tinh-nang-san)$/i.test(cleanPath);

  const buildLocalizedPath = (code: string): string => {
    if (productRelMatch) {
      const pidSeg = productRelMatch[1];
      return !code || code === DEFAULT_LANGUAGE
        ? `/product/${pidSeg}`
        : `/${code}/san-pham/${pidSeg}`;
    }
    if (isFeaturesPath) {
      if (!code || code === DEFAULT_LANGUAGE) return '/features';
      if (code === 'vi') return '/vi/tinh-nang-san';
      return `/${code}/features`;
    }
    if (!code || code === DEFAULT_LANGUAGE) return cleanPath;
    return cleanPath === '/' ? `/${code}/` : `/${code}${cleanPath}`;
  };

  const activeCode = /^(vi|en|zh|lo|th|ru)$/i.test(language) ? language.toLowerCase() : DEFAULT_LANGUAGE;
  const hasExplicitEnPrefix = /^\/en(?:\/|$)/i.test(currentPathname || rawPath);
  // Canonicalize `/en/product/:id` -> `/product/:id` (matching SSR SEO-01), while preserving `/en/*` on non-product routes
  const canonicalPath =
    !productRelMatch && activeCode === 'en' && hasExplicitEnPrefix
      ? (isFeaturesPath ? '/en/features' : cleanPath === '/' ? '/en/' : `/en${cleanPath}`)
      : buildLocalizedPath(activeCode);

  const defaultPath = buildLocalizedPath(DEFAULT_LANGUAGE);
  const alternates: Array<{ hreflang: string; href: string }> = SEO_HREFLANG_CODES.map((code) => ({
    hreflang: code,
    href: `${origin}${buildLocalizedPath(code)}`,
  }));
  alternates.push({ hreflang: 'x-default', href: `${origin}${defaultPath}` });

  return {
    cleanPath: defaultPath,
    canonicalHref: `${origin}${canonicalPath}`,
    alternates,
  };
}

export const LanguageSeoHead: React.FC<LanguageSeoHeadProps> = ({
  title,
  description,
  path = '',
}) => {
  const { language, t } = useLanguage();
  const { brand } = useBrand();
  const [routeTick, setRouteTick] = useState<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onRouteChange = () => setRouteTick((n) => n + 1);
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('pine_route_changed', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('pine_route_changed', onRouteChange);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    // 1. Update document.title from active language & Brand SSOT (single authoritative writer for unread prefix)
    const brandTaglineOverride = pickCmsLocaleOverride(language, brand.taglineVi, brand.taglineEn);
    const localizedHomeTitle = t('mall.pageTitles.home');
    const baseTitle =
      title ||
      (brandTaglineOverride
        ? `${brand.brandName} - ${brandTaglineOverride}`
        : localizedHomeTitle && localizedHomeTitle !== 'home'
          ? localizedHomeTitle
          : `${brand.brandName} - ${brand.taglineEn}`);
    const explicitUnreadPrefix = title ? title.match(/^(\(\d+\+?\)\s+)/)?.[1] || '' : '';
    const fallbackDocUnreadPrefix = !title ? document.title.match(/^(\(\d+\+?\)\s+)/)?.[1] || '' : '';
    const activeUnreadPrefix = explicitUnreadPrefix || fallbackDocUnreadPrefix;
    const cleanBaseTitle = baseTitle.replace(/^\(\d+\+?\)\s+/, '');
    document.title = activeUnreadPrefix ? `${activeUnreadPrefix}${cleanBaseTitle}` : cleanBaseTitle;

    // 2. Update meta description
    const localizedHomeDesc = t('mall.pageTitles.homeMetaDesc');
    const defaultDescSuffix = t('sfCoreExt.seoDefaultDescSuffix');
    const finalDesc =
      description ||
      (brandTaglineOverride
        ? `${brand.brandName} - ${brandTaglineOverride}. ${defaultDescSuffix}`
        : localizedHomeDesc && localizedHomeDesc !== 'homeMetaDesc'
          ? localizedHomeDesc
          : `${brand.brandName} - ${brand.taglineEn}. ${defaultDescSuffix}`);

    let metaDesc = document.querySelector('meta[name="description"]');
    if (!metaDesc) {
      metaDesc = document.createElement('meta');
      metaDesc.setAttribute('name', 'description');
      document.head.appendChild(metaDesc);
    }
    metaDesc.setAttribute('content', finalDesc);

    // 3. Manage hreflang and canonical tags for all 6 languages (en, zh, th, vi, lo, ru + x-default)
    const { canonicalHref, alternates } = buildLanguageSeoUrls({
      language,
      origin: window.location.origin,
      path,
      currentPathname: window.location.pathname,
    });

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
    updateLinkTag('canonical', null, canonicalHref);

    // Hreflang alternates (en, zh, th, vi, lo, ru + x-default)
    for (const alt of alternates) {
      updateLinkTag('alternate', alt.hreflang, alt.href);
    }
  }, [language, t, title, description, path, routeTick, brand.brandName, brand.taglineVi, brand.taglineEn]);

  return null;
};
