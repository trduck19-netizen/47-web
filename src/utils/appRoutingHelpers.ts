import { DEFAULT_LANGUAGE } from '../i18n/config';
import { detectExplicitLanguageFromUrl, translateForLanguage } from '../context/LanguageContext';
import { pickCmsLocaleOverride } from '../i18n/storefrontMultilangText';
import type { MallSubView } from '../components/mall/UniversalMallView';
import type { GameItem, GiveawayCampaign, StoreProduct, UtilityProduct } from '../types/game';
import { groupStoreProductsByGame } from './productPackageUtils';
import { resolveProductCoverImage, safeGameIconUrl, sanitizeImageUrl } from './safeImageUrl';

export interface SharePayload {
  title: string;
  subtitle?: string;
  shareUrl: string;
  itemType: 'game' | 'giveaway' | 'product' | 'utility';
  imageUrl?: string;
  badge?: string;
}

export const stripLangPrefix = (pathnameInput: string): string => {
  const cleaned = (pathnameInput || '/').replace(/^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i, '');
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
};

export const withLangPrefix = (cleanPathInput: string, langOrIsEn: string | boolean): string => {
  const cleanPath = stripLangPrefix(cleanPathInput);
  const langCode =
    typeof langOrIsEn === 'boolean'
      ? langOrIsEn
        ? 'en'
        : 'vi'
      : String(langOrIsEn || DEFAULT_LANGUAGE).toLowerCase();
  if (!langCode || langCode === 'en' || !/^(vi|zh|lo|th|ru)$/.test(langCode)) {
    return cleanPath;
  }
  return cleanPath === '/' ? `/${langCode}/` : `/${langCode}${cleanPath}`;
};

export function extractStoreSlugFromUrl(pathnameInput: string): string {
  const cleanPath = stripLangPrefix(pathnameInput);
  if (cleanPath.toLowerCase().startsWith('/gian-hang/')) {
    return cleanPath.replace(/^\/gian-hang\//i, '').replace(/\/$/, '').trim();
  }
  if (cleanPath.toLowerCase().startsWith('/shop/')) {
    return cleanPath.replace(/^\/shop\//i, '').replace(/\/$/, '').trim();
  }
  return '';
}

export function extractProductPageIdFromUrl(pathnameInput: string): string | null {
  const cleanPath = stripLangPrefix(pathnameInput);
  if (/^\/san-pham-cam-ban(?:\/|$)/i.test(cleanPath)) return null;
  const match = cleanPath.match(/^\/(?:san-pham|product)\/([^/?#]+)\/?$/i);
  if (!match || !match[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

export function buildProductSalesPagePath(productId: string, language: string): string {
  const cleanId = encodeURIComponent(String(productId || '').trim());
  const normLang = String(language || DEFAULT_LANGUAGE).toLowerCase();
  const seg = normLang === 'en' ? `/product/${cleanId}` : `/san-pham/${cleanId}`;
  return withLangPrefix(seg, normLang);
}

export function extractNewsSlugFromUrl(pathnameInput: string, hashInput: string): string | null {
  const cleanPath = stripLangPrefix(pathnameInput);
  const matchPath = cleanPath.match(/^\/(?:news|tin-tuc)\/([^/?#]+)/i);
  if (matchPath) return decodeURIComponent(matchPath[1]);
  const matchHash = (hashInput || '').match(/(?:#\/news\/|#news\/|news=)([^/?#&]+)/i);
  if (matchHash) return decodeURIComponent(matchHash[1]);
  return null;
}

export function extractGiveawayFromUrl(
  pathnameInput: string,
  hashInput: string,
  searchInput: string,
  options?: { includePath?: boolean }
): string | null {
  const urlParams = new URLSearchParams(searchInput || '');
  const gwParam = urlParams.get('gw') || urlParams.get('giveaway');
  if (gwParam) return decodeURIComponent(gwParam);
  if (options?.includePath !== false) {
    const cleanPath = stripLangPrefix(pathnameInput);
    const matchPath = cleanPath.match(/^\/(?:giveaways|giveaway)\/([^/?#]+)/i);
    if (matchPath) return decodeURIComponent(matchPath[1]);
  }
  const hash = hashInput || '';
  const matchHash = hash.match(/(?:#\/giveaways\/|#giveaways\/|gw=|giveaway=)([^/?#&]+)/i);
  if (matchHash) return decodeURIComponent(matchHash[1]);
  return null;
}

export function extractMissionIdFromUrl(pathnameInput: string, hashInput: string): string | null {
  const cleanPath = stripLangPrefix(pathnameInput);
  const matchPath = cleanPath.match(/\/(?:nhiem-vu|missions)\/([^/?#]+)/i);
  if (matchPath) return decodeURIComponent(matchPath[1]);
  const matchHash = (hashInput || '').match(/(?:#\/nhiem-vu\/|#\/missions\/|ms=)([^/?#&]+)/i);
  if (matchHash) return decodeURIComponent(matchHash[1]);
  return null;
}

export function extractProductFromUrl(searchInput: string, hashInput: string): string | null {
  const urlParams = new URLSearchParams(searchInput || '');
  const hash = hashInput || '';
  const hashLower = hash.toLowerCase();
  return (
    urlParams.get('pkg') ||
    urlParams.get('package') ||
    urlParams.get('product') ||
    urlParams.get('prod') ||
    (hashLower.includes('pkg=') ? hash.split(/pkg=/i)[1]?.split('&')[0] || null : null) ||
    (hashLower.includes('package=') ? hash.split(/package=/i)[1]?.split('&')[0] || null : null) ||
    (hashLower.includes('product=') ? hash.split(/product=/i)[1]?.split('&')[0] || null : null) ||
    (hashLower.includes('prod=') ? hash.split(/prod=/i)[1]?.split('&')[0] || null : null)
  );
}

export function extractUtilityFromUrl(searchInput: string, hashInput: string): string | null {
  const urlParams = new URLSearchParams(searchInput || '');
  const hash = hashInput || '';
  const hashLower = hash.toLowerCase();
  return (
    urlParams.get('utility') ||
    urlParams.get('ut') ||
    (hashLower.includes('utility=') ? hash.split(/utility=/i)[1]?.split('&')[0] || null : null) ||
    (hashLower.includes('ut=') ? hash.split(/ut=/i)[1]?.split('&')[0] || null : null)
  );
}

export function extractGameFromUrl(searchInput: string, hashInput: string): string | null {
  const urlParams = new URLSearchParams(searchInput || '');
  const hash = hashInput || '';
  const hashLower = hash.toLowerCase();
  return (
    urlParams.get('g') ||
    urlParams.get('game') ||
    (hashLower.includes('game=') ? hash.split(/game=/i)[1]?.split('&')[0] || null : null) ||
    (hashLower.includes('g=') ? hash.split(/g=/i)[1]?.split('&')[0] || null : null)
  );
}

export async function waitBounded(promise: Promise<unknown>, ms: number): Promise<void> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      promise.catch(() => null),
      new Promise<void>((resolve) => {
        timerId = setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}

export async function fetchPublicProductById(productId: string): Promise<StoreProduct | null> {
  const cleanId = String(productId || '').trim();
  if (!cleanId) return null;
  try {
    const res = await fetch(`/api/products/${encodeURIComponent(cleanId)}`, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const payload: any = await res.json().catch(() => null);
    if (!payload?.success || !payload?.data) return null;
    const raw = payload.data;
    return {
      ...raw,
      id: String(raw.id || cleanId),
      title: String(raw.title || raw.name || ''),
      name: String(raw.name || raw.title || ''),
      current_price: Number(raw.current_price ?? raw.price_core ?? 0),
      original_price: Number(raw.original_price ?? raw.original_price_core ?? raw.current_price ?? raw.price_core ?? 0),
      stock_quantity: typeof raw.stock_quantity === 'number' ? raw.stock_quantity : 0,
    } as StoreProduct;
  } catch {
    return null;
  }
}

export function findStoreProductByQuery(
  storeProducts: StoreProduct[],
  pkgQuery: string | null,
  gameQuery?: string | null,
  lang?: string
): StoreProduct | null {
  const grouped = groupStoreProductsByGame(storeProducts, lang);
  let found: StoreProduct | null = null;
  if (gameQuery) {
    const cleanSlug = gameQuery.toLowerCase().trim();
    found =
      grouped.find(
        (p) =>
          (p.game_slug && p.game_slug.toLowerCase() === cleanSlug) ||
          (p.game_name && p.game_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') === cleanSlug)
      ) || null;
  }
  if (!found && pkgQuery) {
    const cleanPkg = pkgQuery.toLowerCase();
    found =
      grouped.find(
        (p) =>
          p.id === pkgQuery ||
          p.id.toLowerCase() === cleanPkg ||
          (p.packages && p.packages.some((pkg) => pkg.id.toLowerCase() === cleanPkg))
      ) ||
      storeProducts.find((p) => p.id === pkgQuery || p.id.toLowerCase() === cleanPkg) ||
      null;
  }
  return found;
}

export function resolveShareOrigin(): string {
  if (typeof window === 'undefined') return 'https://universal-mall-shop.pages.dev';
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return window.location.origin;
  }
  return 'https://universal-mall-shop.pages.dev';
}

export function resolveAbsoluteShareIcon(rawIcon: string, origin: string): string {
  const safeIcon = rawIcon || '/og-image.jpg';
  if (safeIcon.startsWith('http')) return safeIcon;
  return `${origin}${safeIcon.startsWith('/') ? safeIcon : `/${safeIcon}`}`;
}

export function buildGiveawaySharePayload(
  campaign: GiveawayCampaign,
  allGamesList: GameItem[],
  language?: string
): SharePayload {
  const origin = resolveShareOrigin();
  let rawIcon = sanitizeImageUrl(campaign.cover_image_url || campaign.game_icon_url || '');
  if (!rawIcon && campaign.game_slug) {
    const g = allGamesList.find(
      (x) =>
        x &&
        (x.slug?.toLowerCase() === campaign.game_slug?.toLowerCase() ||
          x.id?.toLowerCase() === campaign.game_slug?.toLowerCase())
    );
    rawIcon = sanitizeImageUrl(g?.icon_url) || safeGameIconUrl(campaign.game_slug, '/og-image.jpg');
  }
  return {
    title: campaign.title,
    subtitle: translateForLanguage(language, 'sfCoreExt.shareGiveawaySubtitle', { game: campaign.game_name }),
    shareUrl: `${origin}/giveaways/${campaign.id}`,
    itemType: 'giveaway',
    imageUrl: resolveAbsoluteShareIcon(rawIcon, origin),
    badge: campaign.game_name,
  };
}

export function buildProductSharePayload(
  product: StoreProduct,
  allGamesList: GameItem[],
  language?: string
): SharePayload {
  const origin = resolveShareOrigin();
  let rawIcon = resolveProductCoverImage(product, '');
  if (!rawIcon && product.game_slug) {
    const g = allGamesList.find(
      (x) =>
        x &&
        (x.slug?.toLowerCase() === product.game_slug?.toLowerCase() ||
          x.id?.toLowerCase() === product.game_slug?.toLowerCase())
    );
    rawIcon = sanitizeImageUrl(g?.icon_url) || safeGameIconUrl(product.game_slug, '/og-image.jpg');
  }
  const discountLabel = translateForLanguage(language, 'sfCoreExt.shareDiscountOff', {
    percent: product.discount_percent,
  });
  return {
    title: product.title,
    subtitle: `${product.game_name} • ${discountLabel}`,
    shareUrl: `${origin}${buildProductSalesPagePath(product.id, language || DEFAULT_LANGUAGE)}`,
    itemType: 'product',
    imageUrl: resolveAbsoluteShareIcon(rawIcon, origin),
    badge: `${product.game_name} -${product.discount_percent}%`,
  };
}

export function buildUtilitySharePayload(utility: UtilityProduct, language?: string): SharePayload {
  const origin = resolveShareOrigin();
  const legacyUtility = utility as UtilityProduct & { image_url?: string; icon?: string };
  const rawIcon =
    legacyUtility.image_url || legacyUtility.icon || utility.cover_image_url || utility.icon_url || '/og-image.jpg';
  const discountLabel = translateForLanguage(language, 'sfCoreExt.shareDiscountOff', {
    percent: utility.discount_percent,
  });
  return {
    title: utility.title,
    subtitle: `${utility.category_label || utility.category} • ${discountLabel}`,
    shareUrl: `${origin}/utilities#utility=${utility.id}`,
    itemType: 'utility',
    imageUrl: resolveAbsoluteShareIcon(rawIcon, origin),
    badge: `${utility.category_label || utility.category}`,
  };
}

export function resolvePathForMallSubView(
  sub: MallSubView,
  language: string,
  currentStoreSlug: string,
  storeSlugOverride?: string
): string {
  switch (sub) {
    case 'home':
      return withLangPrefix('/', language);
    case 'store':
      return withLangPrefix('/store', language);
    case 'seller':
      return withLangPrefix('/seller', language);
    case 'store-detail':
      return withLangPrefix(`${language === 'vi' ? '/gian-hang' : '/shop'}/${storeSlugOverride || currentStoreSlug}`, language);
    case 'product-detail': {
      const curPid =
        typeof window !== 'undefined' ? extractProductPageIdFromUrl(window.location.pathname) : null;
      return curPid ? buildProductSalesPagePath(curPid, language) : withLangPrefix('/store', language);
    }
    case 'messages':
      return withLangPrefix('/messages', language);
    case 'peer-market':
      return withLangPrefix('/peer-market', language);
    case 'missions':
      return withLangPrefix(language === 'vi' ? '/nhiem-vu' : '/missions', language);
    case 'today-codes':
      return withLangPrefix('/ma-hom-nay', language);
    case 'events':
      return withLangPrefix('/su-kien', language);
    case 'platform-solutions':
      return withLangPrefix(language === 'vi' ? '/giai-phap-san' : '/platform-solutions', language);
    case 'platform-features':
      return withLangPrefix(language === 'vi' ? '/tinh-nang-san' : '/features', language);
    case 'deal-hunter':
      return withLangPrefix(language === 'vi' ? '/san-gia' : '/deals', language);
    case 'account':
      return withLangPrefix(language === 'vi' ? '/tai-khoan' : '/account', language);
    case 'a-z':
      return withLangPrefix('/a-z', language);
    case 'upcoming':
      return withLangPrefix('/sap-ra-mat', language);
    case 'terms':
      return withLangPrefix(language === 'vi' ? '/dieu-khoan' : '/terms', language);
    case 'seller-rules':
      return withLangPrefix(language === 'vi' ? '/quy-dinh-nguoi-ban' : '/rules', language);
    case 'support':
      return withLangPrefix(language === 'vi' ? '/ho-tro' : '/support', language);
    case 'privacy':
      return withLangPrefix(language === 'vi' ? '/bao-mat' : '/privacy', language);
    case 'policy-pricing':
      return withLangPrefix(language === 'vi' ? '/chinh-sach-gia' : '/pricing-policy', language);
    case 'policy-payment':
      return withLangPrefix(language === 'vi' ? '/chinh-sach-thanh-toan' : '/payment-policy', language);
    case 'policy-delivery-refund':
      return withLangPrefix(language === 'vi' ? '/chinh-sach-cung-cap-hoan-tien' : '/delivery-refund-policy', language);
    case 'policy-complaint':
      return withLangPrefix(language === 'vi' ? '/chinh-sach-khieu-nai' : '/complaint-policy', language);
    case 'policy-restrictions':
      return withLangPrefix(language === 'vi' ? '/dieu-kien-han-che-cung-cap' : '/service-restrictions', language);
    case 'sponsored-ads':
      return withLangPrefix(pickCmsLocaleOverride(language, '/quang-cao', '/ads') || '/ads', language);
    case 'news':
    case 'giveaways':
    case 'utilities':
    case 'telegram':
      return withLangPrefix(`/${sub}`, language);
    default:
      return withLangPrefix('/', language);
  }
}

export function mapLegacyTabToMallSubView(tab: string): MallSubView {
  switch (tab) {
    case 'seller-center':
      return 'seller';
    case 'catalog':
    case 'shopee-test':
    case 'home':
      return 'home';
    case 'news':
    case 'events':
    case 'today-codes':
    case 'store':
    case 'store-detail':
    case 'giveaways':
    case 'utilities':
    case 'missions':
    case 'telegram':
    case 'platform-solutions':
    case 'platform-features':
    case 'deal-hunter':
      return tab;
    default:
      return 'home';
  }
}

export function resolveMallSeoTitle(mallSubView: MallSubView, t: (key: string) => string): string {
  switch (mallSubView) {
    case 'messages':
      return t('messaging.pageTitle');
    case 'peer-market':
      return t('peerMarket.pageTitle');
    case 'seller':
      return t('mall.pageTitles.seller');
    case 'store':
      return t('mall.pageTitles.store');
    case 'store-detail':
      return t('mall.pageTitles.storeDetail');
    case 'product-detail':
      return t('mall.pageTitles.store');
    case 'platform-solutions':
      return t('mall.pageTitles.platformSolutions');
    case 'platform-features':
      return t('sfModulesExt.pfSeoTitle');
    case 'deal-hunter':
      return t('dealHunter.seoTitle');
    case 'news':
      return t('mall.pageTitles.news');
    case 'events':
      return t('mall.pageTitles.events');
    case 'today-codes':
      return t('mall.pageTitles.todayCodes');
    case 'giveaways':
      return t('mall.pageTitles.giveaways');
    case 'utilities':
      return t('mall.pageTitles.utilities');
    case 'missions':
      return t('mall.pageTitles.missions');
    case 'telegram':
      return t('mall.pageTitles.telegram');
    default:
      return t('mall.pageTitles.home');
  }
}

export function pushProductModalHistoryUrl(
  prodId: string,
  pendingModalBackRef: { current: boolean },
  opts?: { replace?: boolean }
): void {
  if (typeof window === 'undefined' || !prodId) return;
  try {
    pendingModalBackRef.current = false;
    const nextUrl = new URL(window.location.href);
    if (nextUrl.searchParams.get('pkg') === prodId) return;
    nextUrl.searchParams.set('pkg', prodId);
    nextUrl.searchParams.delete('game');
    if (opts?.replace) {
      const nextState = window.history.state?.pineModalProduct
        ? { ...window.history.state, pineModalProduct: prodId }
        : window.history.state;
      window.history.replaceState(nextState, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    } else {
      window.history.pushState({ pineModalProduct: prodId }, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    }
  } catch {}
}

export function clearProductModalHistoryUrl(
  pendingModalBackRef: { current: boolean },
  options?: { preferHistoryBack?: boolean }
): void {
  if (typeof window === 'undefined') return;
  try {
    const curUrl = new URL(window.location.href);
    if (
      !curUrl.searchParams.has('pkg') &&
      !curUrl.searchParams.has('package') &&
      !curUrl.searchParams.has('game')
    ) {
      return;
    }
    if (options?.preferHistoryBack && window.history.state?.pineModalProduct) {
      if (pendingModalBackRef.current) return;
      pendingModalBackRef.current = true;
      window.history.back();
      return;
    }
    curUrl.searchParams.delete('pkg');
    curUrl.searchParams.delete('package');
    curUrl.searchParams.delete('game');
    window.history.replaceState(null, '', `${curUrl.pathname}${curUrl.search}${curUrl.hash}`);
  } catch {}
}

export function syncDocumentTitleAndUrl(params: {
  mallSubView: MallSubView;
  language: string;
  currentStoreSlug: string;
  t: (key: string, vars?: Record<string, any>) => string;
  getPathForMallSubView: (sub: MallSubView, storeSlugOverride?: string) => string;
  policyBrowserTitles: Partial<Record<MallSubView, string>>;
}): void {
  const { mallSubView, language, currentStoreSlug, t, getPathForMallSubView, policyBrowserTitles } = params;

  // Never clobber a browser Back/Forward popped URL with a stale language prefix before LanguageContext finishes syncing
  const urlDerivedLang =
    detectExplicitLanguageFromUrl(window.location.pathname, window.location.search) || DEFAULT_LANGUAGE;
  if (urlDerivedLang !== language) return;

  const unreadPrefixMatch =
    typeof document !== 'undefined' ? document.title.match(/^(\(\d+\+?\)\s+)/) : null;
  const preservedUnreadPrefix = unreadPrefixMatch ? unreadPrefixMatch[1] : '';
  const cleanCurPath = stripLangPrefix(window.location.pathname);
  const cleanCurPathLower = cleanCurPath.toLowerCase();

  if (mallSubView === 'news' || mallSubView === 'events' || mallSubView === 'today-codes') {
    if (
      (cleanCurPathLower.startsWith('/news/') && cleanCurPath.length > 6) ||
      (cleanCurPathLower.startsWith('/tin-tuc/') && cleanCurPath.length > 9)
    ) {
      const normalizedArticlePath = cleanCurPath.replace(/^\/tin-tuc\//i, '/news/');
      const expectedArticlePath = withLangPrefix(normalizedArticlePath, language);
      if (window.location.pathname !== expectedArticlePath) {
        window.history.replaceState(null, '', expectedArticlePath);
      }
    } else if (mallSubView === 'today-codes') {
      document.title = t('mall.pageTitles.todayCodes');
      const expectedPath = withLangPrefix('/ma-hom-nay', language);
      if (window.location.pathname !== expectedPath) {
        window.history.replaceState(null, '', expectedPath);
      }
    } else if (mallSubView === 'events') {
      document.title = t('mall.pageTitles.events');
      const baseEventsPath = cleanCurPathLower === '/events' ? '/events' : '/su-kien';
      const expectedPath = withLangPrefix(baseEventsPath, language);
      if (window.location.pathname !== expectedPath) {
        window.history.replaceState(null, '', expectedPath);
      }
    } else {
      document.title = t('mall.pageTitles.news');
      const expectedPath = withLangPrefix('/news', language);
      if (window.location.pathname !== expectedPath || window.location.hash) {
        window.history.replaceState(null, '', expectedPath);
      }
    }
  } else if (mallSubView === 'giveaways') {
    document.title = t('mall.pageTitles.giveaways');
    const baseGwPath = cleanCurPathLower.startsWith('/giveaways/') ? cleanCurPath : '/giveaways';
    const expectedPath = withLangPrefix(baseGwPath, language);
    if (window.location.pathname !== expectedPath || window.location.hash) {
      window.history.replaceState(null, '', expectedPath);
    }
  } else if (mallSubView === 'store') {
    document.title = t('mall.pageTitles.store');
    const expectedStorePath = withLangPrefix('/store', language);
    if (window.location.pathname !== expectedStorePath || window.location.hash) {
      const curParams = new URLSearchParams(window.location.search);
      const preservedSearch =
        curParams.has('pkg') || curParams.has('package') || curParams.has('game') ? window.location.search : '';
      window.history.replaceState(window.history.state, '', `${expectedStorePath}${preservedSearch}`);
    }
  } else if (mallSubView === 'utilities') {
    document.title = t('mall.pageTitles.utilities');
    const expectedPath = withLangPrefix('/utilities', language);
    if (window.location.pathname !== expectedPath || window.location.hash) {
      window.history.replaceState(null, '', expectedPath);
    }
  } else if (mallSubView === 'missions') {
    document.title = t('mall.pageTitles.missions');
    const baseMissionPath =
      cleanCurPathLower.startsWith('/nhiem-vu/') || cleanCurPathLower.startsWith('/missions/')
        ? cleanCurPath.replace(/\/$/, '')
        : language === 'vi'
        ? '/nhiem-vu'
        : '/missions';
    const expectedPath = withLangPrefix(baseMissionPath, language);
    if (window.location.pathname !== expectedPath || window.location.hash) {
      window.history.replaceState(null, '', expectedPath);
    }
  } else if (mallSubView === 'telegram') {
    document.title = t('mall.pageTitles.telegram');
    const expectedPath = withLangPrefix('/telegram', language);
    if (window.location.pathname !== expectedPath || window.location.hash) {
      window.history.replaceState(null, '', expectedPath);
    }
  } else if (mallSubView === 'seller') {
    document.title = t('mall.pageTitles.seller');
    const expectedSellerPath = withLangPrefix(language === 'vi' ? '/ban-hang' : '/seller', language);
    if (window.location.pathname !== expectedSellerPath || window.location.hash) {
      window.history.replaceState(null, '', expectedSellerPath);
    }
  } else if (mallSubView === 'store-detail') {
    document.title = t('mall.pageTitles.storeDetail');
    if (currentStoreSlug) {
      const expectedStoreDetailPath = withLangPrefix(`${language === 'vi' ? '/gian-hang' : '/shop'}/${currentStoreSlug}`, language);
      if (window.location.pathname !== expectedStoreDetailPath || window.location.hash) {
        window.history.replaceState(null, '', expectedStoreDetailPath);
      }
    }
  } else if (mallSubView === 'product-detail') {
    const curPid = extractProductPageIdFromUrl(window.location.pathname);
    if (curPid) {
      const expectedProdPath = buildProductSalesPagePath(curPid, language);
      if (window.location.pathname !== expectedProdPath || window.location.hash) {
        window.history.replaceState(window.history.state, '', expectedProdPath);
      }
    }
  } else if (mallSubView === 'messages') {
    document.title = t('mall.pageTitles.messages');
    const expectedMessagesPath = withLangPrefix('/messages', language);
    if (window.location.pathname !== expectedMessagesPath || window.location.hash) {
      window.history.replaceState(null, '', `${expectedMessagesPath}${window.location.search}`);
    }
  } else if (mallSubView === 'platform-solutions') {
    document.title = t('mall.pageTitles.platformSolutions');
    const expectedSolutionsPath = withLangPrefix(language === 'vi' ? '/giai-phap-san' : '/platform-solutions', language);
    if (window.location.pathname !== expectedSolutionsPath || window.location.hash) {
      window.history.replaceState(null, '', expectedSolutionsPath);
    }
  } else if (mallSubView === 'platform-features') {
    document.title = t('sfModulesExt.pfSeoTitle');
    const expectedFeaturesPath = withLangPrefix(language === 'vi' ? '/tinh-nang-san' : '/features', language);
    if (window.location.pathname !== expectedFeaturesPath || window.location.hash) {
      window.history.replaceState(null, '', expectedFeaturesPath);
    }
  } else if (mallSubView === 'deal-hunter') {
    document.title = t('dealHunter.seoTitle');
    const expectedDealHunterPath = withLangPrefix(language === 'vi' ? '/san-gia' : '/deals', language);
    if (window.location.pathname !== expectedDealHunterPath || window.location.hash) {
      window.history.replaceState(null, '', expectedDealHunterPath);
    }
  } else if (mallSubView === 'terms') {
    document.title = t('termsPage.browserTitle');
    const expectedTermsPath = getPathForMallSubView('terms');
    const isProhibitedAlias =
      cleanCurPathLower === '/san-pham-cam-ban' ||
      cleanCurPathLower.startsWith('/san-pham-cam-ban/') ||
      cleanCurPathLower === '/prohibited-items' ||
      cleanCurPathLower.startsWith('/prohibited-items/');
    const preservedHash = window.location.hash || (isProhibitedAlias ? '#san-pham-cam-ban' : '');
    if (window.location.pathname !== expectedTermsPath || (isProhibitedAlias && !window.location.hash)) {
      window.history.replaceState(null, '', `${expectedTermsPath}${preservedHash}`);
      if (isProhibitedAlias) {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    }
  } else if (mallSubView === 'seller-rules') {
    document.title = policyBrowserTitles['seller-rules'] || t('sellerRulesPage.browserTitle');
    const expectedRulesPath = getPathForMallSubView('seller-rules');
    if (window.location.pathname !== expectedRulesPath) {
      const preservedHash = window.location.hash || '';
      window.history.replaceState(null, '', `${expectedRulesPath}${preservedHash}`);
    }
  } else if (mallSubView === 'privacy') {
    document.title = policyBrowserTitles.privacy || t('privacyPage.browserTitle');
    const expectedPrivacyPath = getPathForMallSubView('privacy');
    if (window.location.pathname !== expectedPrivacyPath) {
      const preservedHash = window.location.hash || '';
      window.history.replaceState(null, '', `${expectedPrivacyPath}${preservedHash}`);
    }
  } else if (mallSubView === 'support') {
    document.title = policyBrowserTitles.support || t('supportCenterPage.browserTitle');
    const baseSupportPath =
      cleanCurPathLower === '/ho-tro-truc-tuyen' || cleanCurPathLower === '/online-support'
        ? language === 'vi' ? '/ho-tro-truc-tuyen' : '/online-support'
        : language === 'vi' ? '/ho-tro' : '/support';
    const expectedSupportPath = withLangPrefix(baseSupportPath, language);
    if (window.location.pathname !== expectedSupportPath || window.location.hash) {
      window.history.replaceState(null, '', expectedSupportPath);
    }
  } else if (
    mallSubView === 'policy-pricing' ||
    mallSubView === 'policy-payment' ||
    mallSubView === 'policy-delivery-refund' ||
    mallSubView === 'policy-complaint' ||
    mallSubView === 'policy-restrictions'
  ) {
    const policyTitleMap: Record<
      'policy-pricing' | 'policy-payment' | 'policy-delivery-refund' | 'policy-complaint' | 'policy-restrictions',
      string
    > = {
      'policy-pricing': 'commercePolicies.pricingBrowserTitle',
      'policy-payment': 'commercePolicies.paymentBrowserTitle',
      'policy-delivery-refund': 'commercePolicies.deliveryRefundBrowserTitle',
      'policy-complaint': 'commercePolicies.complaintBrowserTitle',
      'policy-restrictions': 'commercePolicies.restrictionsBrowserTitle',
    };
    document.title = t(policyTitleMap[mallSubView]);
    const expectedPolicyPath = getPathForMallSubView(mallSubView);
    if (window.location.pathname !== expectedPolicyPath) {
      const preservedHash = window.location.hash || '';
      window.history.replaceState(null, '', `${expectedPolicyPath}${preservedHash}`);
    }
  } else if (mallSubView === 'sponsored-ads') {
    document.title = t('sponsored.portal.browserTitle');
    const expectedAdsPath = getPathForMallSubView('sponsored-ads');
    if (window.location.pathname !== expectedAdsPath || window.location.hash) {
      window.history.replaceState(null, '', expectedAdsPath);
    }
  } else if (mallSubView === 'account' || mallSubView === 'a-z' || mallSubView === 'upcoming') {
    document.title = t('mall.pageTitles.home');
    const isAiApprovalsPath =
      mallSubView === 'account' && /^\/(?:account|tai-khoan)\/ai-approvals(?:\/|$)/i.test(cleanCurPathLower);
    const expectedSubPath = isAiApprovalsPath
      ? withLangPrefix(cleanCurPath, language)
      : getPathForMallSubView(mallSubView);
    if (window.location.pathname !== expectedSubPath) {
      window.history.replaceState(null, '', expectedSubPath);
    }
  } else {
    document.title = t('mall.pageTitles.home');
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', t('mall.pageTitles.homeMetaDesc'));
    }
    const expectedHome = withLangPrefix('/', language);
    const isCartPath = cleanCurPathLower === '/gio-hang' || cleanCurPathLower === '/cart';
    const isLoginPath = cleanCurPathLower === '/login' || cleanCurPathLower === '/dang-nhap';
    if (
      mallSubView === 'home' &&
      !isCartPath &&
      !isLoginPath &&
      (window.location.pathname !== expectedHome || window.location.hash)
    ) {
      window.history.replaceState(null, '', expectedHome);
    }
  }
  if (preservedUnreadPrefix && typeof document !== 'undefined' && !document.title.startsWith(preservedUnreadPrefix)) {
    document.title = `${preservedUnreadPrefix}${document.title.replace(/^\(\d+\+?\)\s+/, '')}`;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pine_route_changed'));
  }
}
