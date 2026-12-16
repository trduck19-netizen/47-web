/**
 * Edge IP Geo-Detection & Language Preference Redirect Service
 *
 * Pure, dependency-free helper module executed in Cloudflare Pages Edge Worker
 * BEFORE cfCache.match so first-time HTML visitors are routed accurately by
 * explicit `pine_lang_pref` cookie or `CF-IPCountry` without cache poisoning.
 */

import { mapEurozoneCountry } from './payment_country_service';

export type ActiveStorefrontLang = 'en' | 'zh' | 'th' | 'vi' | 'lo' | 'ru';

export interface SafeGeoCountry {
  country: string | null;
  paymentCountry: string | null;
}

const STRICT_ISO2_RE = /^[A-Z]{2}$/;

/**
 * Safely extract ISO-3166-1 alpha-2 country code from Cloudflare request metadata/headers.
 * Strict /^[A-Z]{2}$/; strips 'XX', 'T1' (Tor), and malformed values -> null.
 * Maps Eurozone countries to 'EU' for `paymentCountry`.
 */
export function resolveSafeGeoCountry(request: Request): SafeGeoCountry {
  const cfMeta = (request as Request & { cf?: { country?: unknown } }).cf;
  const raw =
    request.headers.get('CF-IPCountry') ||
    (cfMeta && typeof cfMeta.country === 'string' ? cfMeta.country : '');
  const iso = String(raw || '').trim().toUpperCase();
  if (!STRICT_ISO2_RE.test(iso) || iso === 'XX' || iso === 'T1') {
    return { country: null, paymentCountry: null };
  }
  return {
    country: iso,
    paymentCountry: mapEurozoneCountry(iso),
  };
}

export function buildWcgGeoInlineScript(geo: SafeGeoCountry): string {
  const safeCountry = geo.country && STRICT_ISO2_RE.test(geo.country) && geo.country !== 'XX' && geo.country !== 'T1'
    ? geo.country
    : null;
  const safePaymentCountry = geo.paymentCountry && STRICT_ISO2_RE.test(geo.paymentCountry)
    ? geo.paymentCountry
    : null;
  return `window.__WCG_GEO__=${JSON.stringify({ country: safeCountry, paymentCountry: safePaymentCountry })};`;
}

export const LANG_PREF_COOKIE_NAME = 'pine_lang_pref';

export const COUNTRY_TO_LANG_MAP: Readonly<Record<string, ActiveStorefrontLang>> = {
  VN: 'vi',
  CN: 'zh',
  TW: 'zh',
  HK: 'zh',
  MO: 'zh',
  TH: 'th',
  LA: 'lo',
  RU: 'ru',
  BY: 'ru',
  KZ: 'ru',
  KG: 'ru',
};

const VALID_ACTIVE_LANGS = new Set<ActiveStorefrontLang>(['en', 'zh', 'th', 'vi', 'lo', 'ru']);

const LANG_PREFIX_RE = /^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i;

const STATIC_EXTENSION_RE =
  /\.(js|css|webp|png|jpg|jpeg|svg|ico|json|xml|txt|woff|woff2|map|apk|pdf|html?)$/i;

const BOT_CRAWLER_UA_RE =
  /UniversalMall-PolicyLinkVerifier|bot|crawl|spider|slurp|lighthouse|pagespeed|curl|wget|node|undici|facebookexternalhit|whatsapp|viber/i;

const CANONICAL_UNPREFIXED_LEGAL_EXACT = new Set<string>([
  '/dieu-khoan',
  '/terms',
  '/bao-mat',
  '/privacy',
  '/rules',
  '/pricing-policy',
  '/payment-policy',
  '/delivery-refund-policy',
  '/complaint-policy',
  '/service-restrictions',
  '/online-support',
  '/support',
  '/san-pham-cam-ban',
  '/prohibited-items',
]);

const CANONICAL_UNPREFIXED_LEGAL_PREFIXES: readonly string[] = [
  '/chinh-sach-',
  '/dieu-kien-',
  '/ho-tro',
  '/quy-dinh-',
];

export function mapCountryToLanguage(countryCode?: string | null): ActiveStorefrontLang {
  const iso = String(countryCode || '').trim().toUpperCase();
  if (!iso || iso === 'XX' || iso === 'T1') {
    return 'en';
  }
  return COUNTRY_TO_LANG_MAP[iso] ?? 'en';
}

export function readLangPrefCookie(cookieHeader?: string | null): ActiveStorefrontLang | null {
  const rawHeader = String(cookieHeader || '').trim();
  if (!rawHeader) {
    return null;
  }
  const pairs = rawHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = pair.slice(0, eqIdx).trim();
    if (name !== LANG_PREF_COOKIE_NAME) continue;
    let rawVal = pair.slice(eqIdx + 1).trim();
    try {
      rawVal = decodeURIComponent(rawVal);
    } catch {
      // Keep raw value if malformed percent encoding
    }
    const candidate = rawVal.trim().toLowerCase() as ActiveStorefrontLang;
    if (VALID_ACTIVE_LANGS.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function shouldSkipGeoRedirect(request: Request, url: URL): boolean {
  const method = String(request.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return true;
  }

  const hostname = (url.hostname || '').toLowerCase();
  if (
    hostname.includes('admin-universal-mall') ||
    hostname.includes('admin-code-game-shop') ||
    hostname.includes('admin-test-code-game-shop') ||
    hostname.startsWith('admin.')
  ) {
    return true;
  }

  const collapsedPath = (url.pathname || '/').replace(/\/{2,}/g, '/');
  const pathname = collapsedPath === '/' ? '/' : collapsedPath.replace(/\/+$/, '') || '/';
  const lowerPath = pathname.toLowerCase();

  if (
    lowerPath === '/api' ||
    lowerPath.startsWith('/api/') ||
    lowerPath === '/admin' ||
    lowerPath.startsWith('/admin/') ||
    lowerPath === '/seller' ||
    lowerPath.startsWith('/seller/') ||
    lowerPath === '/ban-hang' ||
    lowerPath.startsWith('/ban-hang/') ||
    lowerPath === '/seller-center' ||
    lowerPath.startsWith('/seller-center/') ||
    lowerPath.startsWith('/sitemap') ||
    lowerPath === '/sync-bridge' ||
    lowerPath.startsWith('/sync-bridge/') ||
    lowerPath.startsWith('/.well-known/') ||
    lowerPath === '/llms.txt' ||
    lowerPath.endsWith('/llms.txt') ||
    lowerPath === '/robots.txt' ||
    lowerPath === '/manifest.json' ||
    lowerPath.startsWith('/game_icons/') ||
    lowerPath.startsWith('/assets/') ||
    lowerPath === '/test1' ||
    lowerPath.startsWith('/test1/') ||
    lowerPath === '/game' ||
    lowerPath.startsWith('/game/') ||
    lowerPath === '/g' ||
    lowerPath.startsWith('/g/') ||
    STATIC_EXTENSION_RE.test(lowerPath)
  ) {
    return true;
  }

  if (LANG_PREFIX_RE.test(lowerPath)) {
    return true;
  }

  if (url.searchParams.has('lang') || url.searchParams.get('no_geo') === '1') {
    return true;
  }

  if (
    CANONICAL_UNPREFIXED_LEGAL_EXACT.has(lowerPath) ||
    CANONICAL_UNPREFIXED_LEGAL_PREFIXES.some((prefix) => lowerPath.startsWith(prefix))
  ) {
    return true;
  }

  const accept = (request.headers.get('Accept') || '').toLowerCase();
  if (accept.includes('text/markdown') || !accept.includes('text/html')) {
    return true;
  }

  const userAgent = request.headers.get('User-Agent') || '';
  if (BOT_CRAWLER_UA_RE.test(userAgent)) {
    return true;
  }

  return false;
}

export function resolveEdgeGeoLanguageRedirect(request: Request, url: URL): Response | null {
  if (shouldSkipGeoRedirect(request, url)) {
    return null;
  }

  const collapsedPath = (url.pathname || '/').replace(/\/{2,}/g, '/');
  const targetSuffix = collapsedPath === '/' ? '/' : collapsedPath.replace(/\/+$/, '') || '/';

  const pref = readLangPrefCookie(request.headers.get('Cookie'));
  if (pref !== null) {
    if (pref === 'en') {
      return null;
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${url.origin}/${pref}${targetSuffix}${url.search}`,
        Vary: 'CF-IPCountry, Cookie',
        'Cache-Control': 'private, no-store',
        'X-Geo-Lang-Detected': pref,
      },
    });
  }

  const cfMeta = (request as Request & { cf?: { country?: unknown } }).cf;
  const rawCountry =
    request.headers.get('CF-IPCountry') ||
    (cfMeta && typeof cfMeta.country === 'string' ? cfMeta.country : null);
  const targetLang = mapCountryToLanguage(rawCountry);
  if (targetLang === 'en') {
    return null;
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: `${url.origin}/${targetLang}${targetSuffix}${url.search}`,
      Vary: 'CF-IPCountry, Cookie',
      'Cache-Control': 'private, no-store',
      'X-Geo-Lang-Detected': targetLang,
    },
  });
}
