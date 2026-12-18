/**
 * PLAN-10 Universal Mall Guide Portal & AI Hub — Canonical Routing SSOT
 *
 * Handles host detection, pathname matching, route parsing, and 6-language URL construction
 * across both the dedicated Guide subdomain (`guide-universal-mall.pages.dev`) and the
 * main Storefront domain (`universal-mall-shop.pages.dev`).
 */
import { GUIDE_SLUGS, GUIDE_SLUG_SET } from './guideCatalog';

export const GUIDE_CANONICAL_ORIGIN = 'https://guide-universal-mall.pages.dev';
export const STOREFRONT_CANONICAL_ORIGIN = 'https://universal-mall-shop.pages.dev';

export const GUIDE_SUPPORTED_LANGS = ['en', 'vi', 'zh', 'th', 'lo', 'ru'] as const;
export type GuideSupportedLang = (typeof GUIDE_SUPPORTED_LANGS)[number];

const GUIDE_LANG_SET = new Set<string>(GUIDE_SUPPORTED_LANGS);
const LANG_PREFIX_RE = /^\/(vi|en|zh|th|lo|ru)(?=\/|$)/i;
const GUIDE_PATHNAME_RE = /^\/(?:(?:vi|en|zh|th|lo|ru)\/)?(?:guide|huong-dan|ai)(?:\/|$)/i;

export type GuideViewRoute =
  | { kind: 'home' }
  | { kind: 'ai' }
  | { kind: 'article'; slug: string }
  | { kind: 'not-found'; rawSlug: string };

export type GuideRouteTarget =
  | { kind: 'home' | 'ai' }
  | { kind: 'article'; slug: string };

export { GUIDE_SLUGS, GUIDE_SLUG_SET };

function resolveCurrentHostname(hostname?: string): string {
  if (typeof hostname === 'string') return hostname;
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return window.location.hostname;
  }
  return '';
}

function resolveCurrentPathname(pathname?: string): string {
  if (typeof pathname === 'string') return pathname;
  if (typeof window !== 'undefined' && window.location?.pathname) {
    return window.location.pathname;
  }
  return '/';
}

function normalizeLang(lang: string): GuideSupportedLang {
  const clean = String(lang || 'en').trim().toLowerCase().split(/[-_]/)[0] || 'en';
  return GUIDE_LANG_SET.has(clean) ? (clean as GuideSupportedLang) : 'en';
}

function safeDecodeSlug(raw: string): { ok: true; value: string } | { ok: false; value: string } {
  try {
    return { ok: true, value: decodeURIComponent(raw) };
  } catch {
    return { ok: false, value: raw };
  }
}

const GUIDE_PAGES_HOST_RE = /^(?:[a-z0-9-]+\.)?(?:guide|docs)-universal-mall\.pages\.dev$/;
const GUIDE_SUBDOMAIN_HOST_RE = /^(?:guide|docs|help)\.[a-z0-9-]+(?:\.[a-z0-9-]+)*$/;

/**
 * Matches canonical `*.guide-universal-mall.pages.dev`, `*.docs-universal-mall.pages.dev`,
 * or `^(?:guide|docs|help)\.` custom domains (case-insensitive, strictly excluding any `admin` host).
 */
export function isGuideHost(hostname?: string): boolean {
  const host = resolveCurrentHostname(hostname).trim().toLowerCase().split(':')[0].replace(/\.+$/, '');
  if (!host || host.includes('admin')) return false;
  return GUIDE_PAGES_HOST_RE.test(host) || GUIDE_SUBDOMAIN_HOST_RE.test(host);
}

/**
 * Matches `^/(?:(?:vi|en|zh|th|lo|ru)/)?(?:guide|huong-dan|ai)(?:/|$)` (case-insensitive).
 */
export function isGuidePathname(pathname?: string): boolean {
  const raw = resolveCurrentPathname(pathname).split(/[?#]/)[0] || '/';
  return GUIDE_PATHNAME_RE.test(raw);
}

/**
 * Parses a pathname (+ optional hostname) into a strongly typed `GuideViewRoute`.
 */
export function parseGuideRoute(pathname: string, hostname?: string): GuideViewRoute {
  const rawPath = String(pathname || '/').split(/[?#]/)[0] || '/';
  const collapsed = rawPath.replace(/\/{2,}/g, '/');
  const trimmed = collapsed.length > 1 ? collapsed.replace(/\/+$/, '') : collapsed;
  const stripped = trimmed.replace(LANG_PREFIX_RE, '') || '/';
  const cleanPath = stripped.startsWith('/') ? stripped : `/${stripped}`;
  const lowerPath = cleanPath.toLowerCase();

  if (lowerPath === '/ai') {
    return { kind: 'ai' };
  }

  const articleMatch = /^\/(?:guide|huong-dan)\/(.+)$/i.exec(cleanPath);
  if (articleMatch) {
    const rawSegment = articleMatch[1];
    if (rawSegment.includes('/')) {
      return { kind: 'not-found', rawSlug: rawSegment };
    }
    const decoded = safeDecodeSlug(rawSegment);
    if (!decoded.ok) {
      return { kind: 'not-found', rawSlug: rawSegment };
    }
    const candidate = decoded.value.trim().toLowerCase();
    if (GUIDE_SLUG_SET.has(candidate)) {
      return { kind: 'article', slug: candidate };
    }
    return { kind: 'not-found', rawSlug: decoded.value };
  }

  const onGuideHost = isGuideHost(hostname);
  if (onGuideHost) {
    if (lowerPath === '' || lowerPath === '/' || lowerPath === '/guide' || lowerPath === '/huong-dan') {
      return { kind: 'home' };
    }
    const directMatch = /^\/([^/]+)$/.exec(cleanPath);
    if (directMatch) {
      const decoded = safeDecodeSlug(directMatch[1]);
      if (decoded.ok) {
        const candidate = decoded.value.trim().toLowerCase();
        if (GUIDE_SLUG_SET.has(candidate)) {
          return { kind: 'article', slug: candidate };
        }
        return { kind: 'not-found', rawSlug: decoded.value };
      }
      return { kind: 'not-found', rawSlug: directMatch[1] };
    }
    return { kind: 'not-found', rawSlug: cleanPath.replace(/^\/+/, '') };
  }

  if (lowerPath === '/guide' || lowerPath === '/huong-dan') {
    return { kind: 'home' };
  }

  return { kind: 'not-found', rawSlug: cleanPath.replace(/^\/+/, '') };
}

/**
 * Builds a canonical relative path for a Guide Portal route in the requested language.
 */
export function buildGuidePath(
  route: GuideRouteTarget,
  lang: string,
  onGuideHost?: boolean
): string {
  const cleanLang = normalizeLang(lang);
  const prefix = cleanLang === 'en' ? '' : `/${cleanLang}`;
  const useGuideHost = typeof onGuideHost === 'boolean' ? onGuideHost : isGuideHost();

  if (route.kind === 'home') {
    if (useGuideHost) {
      return prefix ? `${prefix}/` : '/';
    }
    return cleanLang === 'vi' ? '/vi/huong-dan' : `${prefix}/guide`;
  }

  if (route.kind === 'ai') {
    return `${prefix}/ai`;
  }

  if (route.kind === 'article') {
    const safeSlug = encodeURIComponent(String(route.slug || '').trim().toLowerCase());
    return cleanLang === 'vi' ? `/vi/huong-dan/${safeSlug}` : `${prefix}/guide/${safeSlug}`;
  }

  return useGuideHost ? (prefix ? `${prefix}/` : '/') : cleanLang === 'vi' ? '/vi/huong-dan' : `${prefix}/guide`;
}

/**
 * Returns the canonical absolute URL on `guide-universal-mall.pages.dev`.
 */
export function buildExternalGuideUrl(route: GuideRouteTarget, lang: string): string {
  return `${GUIDE_CANONICAL_ORIGIN}${buildGuidePath(route, lang, true)}`;
}

/**
 * Returns the canonical Storefront origin when running on the Guide subdomain,
 * or the active browser origin when running on the Storefront/preview host.
 */
export function getStorefrontBaseUrl(hostname?: string): string {
  if (isGuideHost(hostname)) {
    return STOREFRONT_CANONICAL_ORIGIN;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return STOREFRONT_CANONICAL_ORIGIN;
}

/**
 * Builds a localized absolute deep link to a Storefront / Seller Portal route.
 */
export function buildStorefrontDeepLink(
  path: string,
  lang: string,
  hostname?: string
): string {
  const cleanLang = normalizeLang(lang);
  const prefix = cleanLang === 'en' ? '' : `/${cleanLang}`;
  const raw = String(path || '/').trim() || '/';
  const hashIdx = raw.indexOf('#');
  const pathPart = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
  const hashPart = hashIdx >= 0 ? raw.slice(hashIdx) : '';
  const normalizedPath = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;

  if (normalizedPath === '/ai') {
    return `${GUIDE_CANONICAL_ORIGIN}${prefix}/ai`;
  }

  const base = getStorefrontBaseUrl(hostname);
  if (normalizedPath === '/') {
    return `${base}${prefix ? `${prefix}/` : '/'}${hashPart}`;
  }
  return `${base}${prefix}${normalizedPath}${hashPart}`;
}
