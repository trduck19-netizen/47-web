import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import {
  createAuthReturnController,
  type ProductAuthTriggerSlot,
  type ProductRestoreFocusRequest,
} from './utils/authReturnContext';
import { resolveProductCoverImage, safeGameIconUrl, sanitizeImageUrl } from './utils/safeImageUrl';
import { CyberLoader } from './components/CyberLoader';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { LanguageSeoHead } from './components/seo/LanguageSeoHead';
import { detectExplicitLanguageFromUrl, useLanguage } from './context/LanguageContext';
import { DEFAULT_LANGUAGE } from './i18n/config';
import { useBrand } from './context/BrandContext';
import { BRAND_UPDATED_EVENT, getActivePlatformWalletEnabled } from './utils/brandRuntime';
import { homepageSectionsService } from './services/homepageSectionsService';
import type { MallSubView } from './components/mall/UniversalMallView';
import { canonicalizeExtraLangPortalUrl, isExtraLangAdminPathname, isSellerPortalPathname } from './components/seller/sellerPortalTheme';
import { broadcastCrossTabEvent, subscribeCrossTabEvents } from './utils/crossTabSync';
import {
  applyStorefrontThemeToDocument,
  persistStorefrontTheme,
  readStorefrontThemePreference,
  subscribeStorefrontThemeChanges,
} from './utils/storefrontTheme';
import { QuickChatIntent, useChatNotificationSettings, useUnreadSummaryPolling } from './hooks/useAdaptiveMessaging';
import { useModalEscape } from './hooks/useModalEscape';
import { fetchShopRiskBatches, getCachedShopRisk, prefetchShopRisk } from './hooks/useShopRiskCheck';

// P4: Code Splitting & Lazy Loaded Views / Modals with auto-recovery on stale deployment chunks
const QuickChatWidget = lazyWithRetry(() => import('./components/chat/QuickChatWidget'));
const FloatingAnnouncement = lazyWithRetry(() => import('./components/FloatingAnnouncement').then((m) => ({ default: m.FloatingAnnouncement })));
const MarketingNotificationToast = lazyWithRetry(() => import('./components/MarketingNotificationToast').then((m) => ({ default: m.MarketingNotificationToast })));
const AdminApp = lazyWithRetry(() => import('./admin/AdminApp'));
const SellerPortalApp = lazyWithRetry(() => import('./components/seller/SellerPortalApp'));
const UniversalMallView = lazyWithRetry(() => import('./components/mall/UniversalMallView').then((m) => ({ default: m.UniversalMallView })));
const SubmitCodeModal = lazyWithRetry(() => import('./components/SubmitCodeModal').then((m) => ({ default: m.SubmitCodeModal })));
const BookmarkDrawer = lazyWithRetry(() => import('./components/BookmarkDrawer').then((m) => ({ default: m.BookmarkDrawer })));
const AllUpcomingGamesModal = lazyWithRetry(() => import('./components/AllUpcomingGamesModal').then((m) => ({ default: m.AllUpcomingGamesModal })));
const CodePlaygroundModal = lazyWithRetry(() => import('./components/CodePlaygroundModal').then((m) => ({ default: m.CodePlaygroundModal })));
const GrowthCenterModal = lazyWithRetry(() => import('./components/GrowthCenterModal').then((m) => ({ default: m.GrowthCenterModal })));
const ShareModal = lazyWithRetry(() => import('./components/ShareModal').then((m) => ({ default: m.ShareModal })));
const ProductDetailModal = lazyWithRetry(() => import('./components/ProductDetailModal').then((m) => ({ default: m.ProductDetailModal })));
const SimilarProductsModal = lazyWithRetry(() => import('./components/mall/SimilarProductsModal').then((m) => ({ default: m.SimilarProductsModal })));
const ProductCheckoutModal = lazyWithRetry(() => import('./components/ProductCheckoutModal').then((m) => ({ default: m.ProductCheckoutModal })));
const AuthModal = lazyWithRetry(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const UserWalletModal = lazyWithRetry(() => import('./components/UserWalletModal').then((m) => ({ default: m.UserWalletModal })));
const MyReceivedCodesModal = lazyWithRetry(() => import('./components/MyReceivedCodesModal').then((m) => ({ default: m.MyReceivedCodesModal })));
const UserProfileModal = lazyWithRetry(() => import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal })));
const DownloadAppModal = lazyWithRetry(() => import('./components/DownloadAppModal').then((m) => ({ default: m.DownloadAppModal })));
const EmailSubscriptionModal = lazyWithRetry(() => import('./components/notification/EmailSubscriptionModal').then((m) => ({ default: m.EmailSubscriptionModal })));
const CartDrawerModal = lazyWithRetry(() => import('./components/cart/CartDrawerModal').then((m) => ({ default: m.CartDrawerModal })));
const WishlistDrawerModal = lazyWithRetry(() => import('./components/wishlist/WishlistDrawerModal').then((m) => ({ default: m.WishlistDrawerModal })));
import { dataService } from './services/dataService';
import { authService } from './services/authService';
import { cartService } from './services/cartService';
import type { GameItem, StoreProduct, UserProfile, GiveawayCampaign, UtilityProduct, ProductPackageVariant, UpcomingGame } from './types/game';
import { groupStoreProductsByGame, getProductPackages } from './utils/productPackageUtils';

// Admin & Seller Portal chỉ hỗ trợ EN/VI: chuẩn hóa sớm /{zh,lo,th,ru}/admin* → /admin*, /{zh,lo,th,ru}/{seller,ban-hang,seller-center}* → /seller* (giữ search + hash)
canonicalizeExtraLangPortalUrl();

export interface SharePayload {
  title: string;
  subtitle?: string;
  shareUrl: string;
  itemType: 'game' | 'giveaway' | 'product' | 'utility';
  imageUrl?: string;
  badge?: string;
}

const ADMIN_HASH_PREFIXES = [
  '#/admin',
  '#/dashboard',
  '#/brand-identity',
  '#/games',
  '#/news',
  '#/free-codes',
  '#/giftcodes',
  '#/crawler',
  '#/marketing',
  '#/floating-notification',
  '#/growth',
  '#/members',
  '#/wallet',
  '#/private-codes',
  '#/code-inventory',
  '#/utilities',
  '#/orders',
  '#/sepay',
  '#/content',
  '#/messages',
  '#/security-logs',
  '#/sponsored-slots',
  '#/automation-center',
  '#/ai-control-center',
  '#/ai-center',
  '#/ai-rag',
  '#/profile',
];

const stripLangPrefix = (pathnameInput: string): string => {
  const cleaned = (pathnameInput || '/').replace(/^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i, '');
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
};

const withLangPrefix = (cleanPathInput: string, langOrIsEn: string | boolean): string => {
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

const resolveRouteToMallSubView = (pathnameInput: string, hashInput: string): MallSubView => {
  const path = stripLangPrefix(pathnameInput).toLowerCase();
  const hash = hashInput.toLowerCase();

  if (
    hash.includes('giai-phap-san') || hash.includes('ban-web') || hash.includes('cho-thue-web') || hash.includes('platform-solutions') ||
    path === '/giai-phap-san' || path.startsWith('/giai-phap-san/') ||
    path === '/ban-web' || path.startsWith('/ban-web/') ||
    path === '/cho-thue-web' || path.startsWith('/cho-thue-web/')
  ) return 'platform-solutions';

  if (
    hash.includes('san-gia') || hash.includes('deal-hunter') ||
    path === '/san-gia' || path.startsWith('/san-gia/') ||
    path === '/deal-hunter' || path.startsWith('/deal-hunter/')
  ) return 'deal-hunter';

  if (isSellerPortalPathname(path) || hash.includes('ban-hang')) return 'seller';
  if (path === '/messages' || path.startsWith('/messages/') || hash === '#messages' || hash.startsWith('#/messages')) return 'messages';
  if (path === '/peer-market' || path.startsWith('/peer-market/') || hash === '#peer-market' || hash.startsWith('#/peer-market')) return 'peer-market';
  if (hash.includes('gian-hang') || path.startsWith('/gian-hang/')) return 'store-detail';
  if (hash.includes('ma-hom-nay') || hash.includes('today') || path === '/ma-hom-nay' || path.startsWith('/ma-hom-nay/')) return 'today-codes';
  if (hash.includes('su-kien') || hash.includes('events') || path === '/su-kien' || path.startsWith('/su-kien/') || path === '/events' || path.startsWith('/events/')) return 'events';
  if (hash.includes('news') || hash.includes('tintuc') || hash.includes('tin-tuc') || path === '/news' || path.startsWith('/news/') || path === '/tin-tuc' || path.startsWith('/tin-tuc/')) return 'news';
  if (hash.includes('giveaways') || hash.includes('gw=') || hash.includes('giveaway=') || path === '/giveaways' || path.startsWith('/giveaways/') || path === '/giveaway' || path.startsWith('/giveaway/')) return 'giveaways';
  if (hash.includes('store') || hash.includes('product=') || hash.includes('prod=') || path === '/store' || path.startsWith('/store/')) return 'store';
  if (hash.includes('utilities') || hash.includes('tien-ich') || hash.includes('utility=') || hash.includes('ut=') || path === '/utilities' || path.startsWith('/utilities/') || path === '/tien-ich' || path.startsWith('/tien-ich/')) return 'utilities';
  if (hash.includes('missions') || hash.includes('nhiem-vu') || path === '/missions' || path.startsWith('/missions/') || path === '/nhiem-vu' || path.startsWith('/nhiem-vu/')) return 'missions';
  if (hash.includes('telegram') || path === '/telegram' || path.startsWith('/telegram/')) return 'telegram';
  if (path === '/tai-khoan' || path.startsWith('/tai-khoan/') || path === '/account' || path.startsWith('/account/')) return 'account';
  if (path === '/a-z' || path.startsWith('/a-z/') || path === '/muc-luc-a-z' || path.startsWith('/muc-luc-a-z/')) return 'a-z';
  if (path === '/sap-ra-mat' || path.startsWith('/sap-ra-mat/') || path === '/upcoming' || path.startsWith('/upcoming/')) return 'upcoming';
  if (
    path === '/dieu-khoan' || path.startsWith('/dieu-khoan/') ||
    path === '/terms' || path.startsWith('/terms/') ||
    path === '/san-pham-cam-ban' || path.startsWith('/san-pham-cam-ban/') ||
    path === '/prohibited-items' || path.startsWith('/prohibited-items/')
  ) return 'terms';
  if (
    path === '/quy-dinh-nguoi-ban' || path.startsWith('/quy-dinh-nguoi-ban/') ||
    path === '/rules' || path.startsWith('/rules/')
  ) return 'seller-rules';
  if (
    path === '/ho-tro' || path.startsWith('/ho-tro/') ||
    path === '/ho-tro-truc-tuyen' || path.startsWith('/ho-tro-truc-tuyen/') ||
    path === '/support' || path.startsWith('/support/') ||
    path === '/online-support' || path.startsWith('/online-support/') ||
    path === '/trung-tam-ho-tro' || path.startsWith('/trung-tam-ho-tro/')
  ) return 'support';
  if (path === '/bao-mat' || path.startsWith('/bao-mat/') || path === '/privacy' || path.startsWith('/privacy/')) return 'privacy';
  if (
    path === '/chinh-sach-gia' || path.startsWith('/chinh-sach-gia/') ||
    path === '/pricing-policy' || path.startsWith('/pricing-policy/')
  ) return 'policy-pricing';
  if (
    path === '/chinh-sach-thanh-toan' || path.startsWith('/chinh-sach-thanh-toan/') ||
    path === '/payment-policy' || path.startsWith('/payment-policy/')
  ) return 'policy-payment';
  if (
    path === '/chinh-sach-cung-cap-hoan-tien' || path.startsWith('/chinh-sach-cung-cap-hoan-tien/') ||
    path === '/delivery-refund-policy' || path.startsWith('/delivery-refund-policy/')
  ) return 'policy-delivery-refund';
  if (
    path === '/chinh-sach-khieu-nai' || path.startsWith('/chinh-sach-khieu-nai/') ||
    path === '/complaint-policy' || path.startsWith('/complaint-policy/')
  ) return 'policy-complaint';
  if (
    path === '/dieu-kien-han-che-cung-cap' || path.startsWith('/dieu-kien-han-che-cung-cap/') ||
    path === '/service-restrictions' || path.startsWith('/service-restrictions/')
  ) return 'policy-restrictions';
  if (
    path === '/quang-cao' || path.startsWith('/quang-cao/') ||
    path === '/ads' || path.startsWith('/ads/')
  ) return 'sponsored-ads';

  return 'home';
};

async function waitBounded(promise: Promise<unknown>, ms: number): Promise<void> {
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

async function fetchPublicProductById(productId: string): Promise<StoreProduct | null> {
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

export const App: React.FC = () => {
  const { language, syncLanguageFromUrl, localeRenderNonce, isLocaleReady, t } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const syncLanguageFromUrlRef = useRef(syncLanguageFromUrl);
  syncLanguageFromUrlRef.current = syncLanguageFromUrl;
  const popStateSeqRef = useRef(0);
  const isEn = language === 'en';

  // Navigation Tab State (Dedicated Admin vs Dedicated Seller Portal vs Universal Mall Client Shell)
  const [currentTab, setCurrentTab] = useState<'admin' | 'seller' | 'mall'>(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const path = window.location.pathname.toLowerCase();

      const isAdminDomain = host.includes('admin-universal-mall') || host.startsWith('admin.');
      const isAdminPath = path.startsWith('/admin') || path.startsWith('/en/admin') || path.startsWith('/vi/admin') || isExtraLangAdminPathname(path);
      // /{zh,lo,th,ru}/admin|seller* → replaceState /en/admin|/en/seller* (no-op cho mọi đường dẫn khác)
      canonicalizeExtraLangPortalUrl();
      // Kiểm tra đường dẫn Cổng Người Bán TRƯỚC isAdminHash để /seller#/dashboard, /seller#/orders, /seller#/sepay không va chạm AdminApp!
      const isSellerPath = !isAdminDomain && isSellerPortalPathname(path);
      if (isSellerPath) {
        return 'seller';
      }
      const isAdminHash = ADMIN_HASH_PREFIXES.some((p) => hash.startsWith(p));
      const isBlockedWalletHash =
        !isAdminDomain &&
        !isAdminPath &&
        !getActivePlatformWalletEnabled() &&
        (hash === '#/wallet' || hash.startsWith('#/wallet/') || hash.startsWith('#/wallet?'));
      if ((isAdminDomain || isAdminPath || isAdminHash) && !isBlockedWalletHash) {
        return 'admin';
      }
      return 'mall';
    }
    return 'mall';
  });

  const [mallSubView, setMallSubView] = useState<MallSubView>(() => {
    if (typeof window !== 'undefined') {
      return resolveRouteToMallSubView(window.location.pathname, window.location.hash);
    }
    return 'home';
  });

  const [storeCategoryFilter, setStoreCategoryFilter] = useState<string>('all');

  const [currentStoreSlug, setCurrentStoreSlug] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      const cleanPath = stripLangPrefix(window.location.pathname);
      if (cleanPath.toLowerCase().startsWith('/gian-hang/')) {
        return cleanPath.replace(/^\/gian-hang\//i, '').replace(/\/$/, '').trim();
      }
    }
    return '';
  });

  const [initialNewsSlug, setInitialNewsSlug] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const cleanPath = stripLangPrefix(window.location.pathname);
      const hash = window.location.hash;
      const matchPath = cleanPath.match(/^\/(?:news|tin-tuc)\/([^/?#]+)/i);
      if (matchPath) return decodeURIComponent(matchPath[1]);
      const matchHash = hash.match(/(?:#\/news\/|#news\/|news=)([^/?#&]+)/i);
      if (matchHash) return decodeURIComponent(matchHash[1]);
    }
    return null;
  });
  const [initialGiveawayId, setInitialGiveawayId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const cleanPath = stripLangPrefix(window.location.pathname);
      const hash = window.location.hash;
      const urlParams = new URLSearchParams(window.location.search);
      const gwParam = urlParams.get('gw') || urlParams.get('giveaway');
      if (gwParam) return decodeURIComponent(gwParam);
      const matchPath = cleanPath.match(/^\/(?:giveaways|giveaway)\/([^/?#]+)/i);
      if (matchPath) return decodeURIComponent(matchPath[1]);
      const matchHash = hash.match(/(?:#\/giveaways\/|#giveaways\/|gw=)([^/?#&]+)/i);
      if (matchHash) return decodeURIComponent(matchHash[1]);
    }
    return null;
  });
  const [initialMissionId, setInitialMissionId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const cleanPath = stripLangPrefix(window.location.pathname);
      const hash = window.location.hash;
      const matchPath = cleanPath.match(/\/(?:nhiem-vu|missions)\/([^/?#]+)/i);
      if (matchPath) return decodeURIComponent(matchPath[1]);
      const matchHash = hash.match(/(?:#\/nhiem-vu\/|#\/missions\/|ms=)([^/?#&]+)/i);
      if (matchHash) return decodeURIComponent(matchHash[1]);
    }
    return null;
  });

  // Games list & CMS branding synced from dataService
  const [allGamesList, setAllGamesList] = useState<GameItem[]>([]);
  const [branding, setBranding] = useState(() => dataService.getWebsiteBranding());

  // Homepage sections state for floating notifications
  const [isFloatingEnabled, setIsFloatingEnabled] = useState(() =>
    homepageSectionsService.isSectionEnabled('floating_notification')
  );

  useEffect(() => {
    const unsub = homepageSectionsService.subscribe(() => {
      setIsFloatingEnabled(homepageSectionsService.isSectionEnabled('floating_notification'));
    });
    return unsub;
  }, []);
  // User State & Bookmarks
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => dataService.getCurrentUser());
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [bookmarkedGamesList, setBookmarkedGamesList] = useState<GameItem[]>([]);
  const [upcomingGames, setUpcomingGames] = useState<UpcomingGame[]>(() => dataService.getUpcomingGamesSync());
  const [isAllUpcomingModalOpen, setIsAllUpcomingModalOpen] = useState(false);
  const [selectedUpcomingSlug, setSelectedUpcomingSlug] = useState<string | null>(null);

  // Modals & Drawers
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<StoreProduct | null>(null);
  const [similarSourceProduct, setSimilarSourceProduct] = useState<StoreProduct | null>(null);
  const [selectedPackageIdParam, setSelectedPackageIdParam] = useState<string | null>(null);
  const [selectedProductDescExpanded, setSelectedProductDescExpanded] = useState<boolean>(false);
  const [productRestoreFocusReq, setProductRestoreFocusReq] = useState<ProductRestoreFocusRequest | null>(null);
  const authReturnControllerRef = useRef(createAuthReturnController<StoreProduct>());
  const restoreFocusNonceRef = useRef(0);
  const [checkoutProduct, setCheckoutProduct] = useState<StoreProduct | null>(null);
  const [checkoutPackage, setCheckoutPackage] = useState<ProductPackageVariant | null>(null);
  const [checkoutQuantity, setCheckoutQuantity] = useState<number>(1);
  const [selectedUtilityId, setSelectedUtilityId] = useState<string | null>(null);

  const [isBookmarkDrawerOpen, setIsBookmarkDrawerOpen] = useState(false);
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isPlaygroundModalOpen, setIsPlaygroundModalOpen] = useState(false);
  const [isDownloadModalOpen, setIsDownloadModalOpen] = useState(false);
  const [isInitialLoadDone, setIsInitialLoadDone] = useState(false);
  const [isGrowthCenterOpen, setIsGrowthCenterOpen] = useState(false);
  const [growthInitialTab, setGrowthInitialTab] = useState<'wheel' | 'welcome' | 'referral' | 'checkin' | 'leaderboard'>('wheel');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  const openAuthModalStandalone = useCallback(() => {
    authReturnControllerRef.current.clearForHeaderOrExternal();
    setProductRestoreFocusReq(null);
    setIsAuthModalOpen(true);
  }, []);

  const openAuthModalFromProduct = useCallback(
    (ctx?: { product: any; packageId: string | null; triggerSlot: ProductAuthTriggerSlot; descExpanded?: boolean }) => {
      if (ctx?.product) {
        authReturnControllerRef.current.captureFromProduct({
          product: ctx.product as StoreProduct,
          packageId: ctx.packageId ?? null,
          triggerSlot: ctx.triggerSlot,
          descExpanded: Boolean(ctx.descExpanded),
        });
      } else if (selectedProduct) {
        authReturnControllerRef.current.captureFromProduct({
          product: selectedProduct,
          packageId: selectedPackageIdParam ?? null,
          triggerSlot: 'desktop-buy',
          descExpanded: selectedProductDescExpanded,
        });
      } else {
        authReturnControllerRef.current.clearForHeaderOrExternal();
      }
      setProductRestoreFocusReq(null);
      setSelectedProduct(null);
      setSelectedPackageIdParam(null);
      setSelectedProductDescExpanded(false);
      setIsAuthModalOpen(true);
    },
    [selectedProduct, selectedPackageIdParam, selectedProductDescExpanded]
  );
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isReceivedCodesOpen, setIsReceivedCodesOpen] = useState(false);
  const [receivedCodesInitialTab, setReceivedCodesInitialTab] = useState<'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace'>('giveaways');
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [profileInitialTab] = useState<'profile' | 'security' | 'telegram' | 'missions'>('profile');
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const path = stripLangPrefix(window.location.pathname).toLowerCase();
      const hash = window.location.hash.toLowerCase();
      return path === '/gio-hang' || path === '/cart' || hash === '#cart' || hash === '#gio-hang';
    }
    return false;
  });

  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false);
  const [isQuickChatOpen, setIsQuickChatOpen] = useState(false);
  const [pendingQuickChatIntent, setPendingQuickChatIntent] = useState<QuickChatIntent | null>(null);
  const [initialMessageIntent, setInitialMessageIntent] = useState<QuickChatIntent | null>(null);

  const handleCloseCartDrawer = useCallback(() => {
    setIsCartOpen(false);
    if (typeof window !== 'undefined') {
      const cleanPath = stripLangPrefix(window.location.pathname).toLowerCase();
      if (cleanPath === '/gio-hang' || cleanPath === '/cart') {
        window.history.pushState(null, '', withLangPrefix('/', language));
      }
    }
  }, [language]);

  // Centralized LIFO Escape fallbacks ONLY for modals/drawers that do NOT register their own useModalEscape.
  // All other storefront modals/drawers register useModalEscape internally (avoiding double-pop on nested Escape).
  useModalEscape(isPlaygroundModalOpen, () => setIsPlaygroundModalOpen(false));
  useModalEscape(isWalletModalOpen && platformWalletEnabled, () => setIsWalletModalOpen(false));
  useModalEscape(isQuickChatOpen, () => setIsQuickChatOpen(false));

  useEffect(() => {
    if (!platformWalletEnabled && isWalletModalOpen) {
      setIsWalletModalOpen(false);
    }
  }, [platformWalletEnabled, isWalletModalOpen]);

  // Auto-dismiss open storefront modals when user clicks or focuses the header Search bar
  useEffect(() => {
    const handleCloseStorefrontModals = () => {
      setIsEmailModalOpen(false);
      setIsDownloadModalOpen(false);
      setIsAllUpcomingModalOpen(false);
      setSelectedUpcomingSlug(null);
      setIsPlaygroundModalOpen(false);
      setIsGrowthCenterOpen(false);
      setIsBookmarkDrawerOpen(false);
      setIsSubmitModalOpen(false);
      setSharePayload(null);
      setIsWishlistOpen(false);
      handleCloseCartDrawer();
      setIsReceivedCodesOpen(false);
      setIsProfileModalOpen(false);
      setIsWalletModalOpen(false);
      setIsAuthModalOpen(false);
      setSelectedProduct(null);
      setSimilarSourceProduct(null);
      setSelectedPackageIdParam(null);
    };
    window.addEventListener('wcg_close_storefront_modals', handleCloseStorefrontModals);
    return () => window.removeEventListener('wcg_close_storefront_modals', handleCloseStorefrontModals);
  }, [handleCloseCartDrawer]);

  const [chatSettings] = useChatNotificationSettings();

  const {
    unreadCount: unreadMessagesCount,
    refreshUnread: refreshUnreadMessages,
    setUnreadCount: setUnreadMessagesCount,
  } = useUnreadSummaryPolling({
    enabled: Boolean(currentUser?.id && currentTab === 'mall'),
    apiPrefix: '/api/messages',
    intervalMs: 12000,
    pausePolling: mallSubView === 'messages',
  });

  useEffect(() => {
    const onOpenQuickChat = (ev: Event) => {
      const detail = (ev as CustomEvent<QuickChatIntent>)?.detail || {};
      if (!dataService.getCurrentUser()) {
        setIsAuthModalOpen(true);
        return;
      }
      if (detail.openFullPage) {
        setInitialMessageIntent(detail);
        setCurrentTab('mall');
        setMallSubView('messages');
        const target = withLangPrefix('/messages', language);
        if (window.location.pathname !== target) {
          window.history.pushState(null, '', target);
        }
        return;
      }
      setPendingQuickChatIntent(detail);
      setIsQuickChatOpen(true);
    };
    window.addEventListener('pine_open_quick_chat', onOpenQuickChat);
    return () => window.removeEventListener('pine_open_quick_chat', onOpenQuickChat);
  }, [language]);

  const handleOpenReceivedCodes = (tab: 'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace' = 'giveaways') => {
    setReceivedCodesInitialTab(tab);
    setIsReceivedCodesOpen(true);
  };

  // Capture referral tracking parameters (?ref=... or ?invite=...) on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref') || params.get('invite');
      if (ref) {
        localStorage.setItem('pine_referrer_id', ref);
      }
    }
  }, []);

  // Theme & Toasts (Unified locale-agnostic Light default via storefrontTheme SSOT; Admin owns pine_theme)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => readStorefrontThemePreference() === 'dark');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Initialize & synchronize Storefront Theme across tabs & same-tab controls (Admin owns pine_theme; Seller owns allow_dark_mode gate)
  useEffect(() => {
    if (currentTab === 'admin') return;
    if (currentTab === 'seller') return;
    const initialTheme = readStorefrontThemePreference();
    setIsDarkMode(initialTheme === 'dark');
    applyStorefrontThemeToDocument(initialTheme);
    return subscribeStorefrontThemeChanges((nextTheme) => {
      setIsDarkMode(nextTheme === 'dark');
      applyStorefrontThemeToDocument(nextTheme);
    });
  }, [currentTab]);

  const handleToggleTheme = () => {
    const next = !isDarkMode;
    setIsDarkMode(next);
    persistStorefrontTheme(next ? 'dark' : 'light');
  };

  // Toast Helper
  const showToast = useCallback(
    (title: string, message?: string, type: 'success' | 'error' | 'info' = 'success') => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev, { id, title, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3500);
    },
    []
  );

  const handleUpdateUser = useCallback((usr: UserProfile, options?: { broadcast?: boolean }) => {
    setCurrentUser((prev) => {
      if (!prev && !usr) return null;
      if (!prev && usr) return usr;
      if (prev && !usr) return null;
      if (prev && usr) {
        if (
          prev.wallet_balance !== usr.wallet_balance ||
          (prev as any).balance !== (usr as any).balance ||
          prev.id !== usr.id ||
          prev.role !== usr.role ||
          prev.email !== usr.email ||
          prev.username !== usr.username ||
          prev.displayName !== usr.displayName ||
          prev.avatar_url !== usr.avatar_url ||
          prev.session_token !== usr.session_token
        ) {
          return usr;
        }
        return prev;
      }
      return usr;
    });
    // Chỉ phát sự kiện đa tab khi được kích hoạt chủ động (tránh dội ngược ping-pong giữa 2 tab đang mở song song)
    if (usr && options?.broadcast === true) {
      const bal = Number((usr as any).balance ?? usr.wallet_balance ?? 0);
      broadcastCrossTabEvent('WALLET_UPDATED', { balance: bal });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    cartService
      .setActiveAccountDurable(currentUser?.id ?? null, currentUser?.session_token)
      .then(() => {
        if (!cancelled && currentUser?.id) {
          return cartService.syncWithServer({
            memberId: currentUser.id,
            token: currentUser.session_token,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.session_token]);

  const handleAuthModalSuccess = useCallback(
    (u: UserProfile) => {
      handleUpdateUser(u, { broadcast: false });
      const ctx = authReturnControllerRef.current.consumeOnSuccess();
      if (ctx?.source === 'product_detail') {
        restoreFocusNonceRef.current += 1;
        setSelectedProduct(ctx.product);
        setSelectedPackageIdParam(ctx.packageId);
        setSelectedProductDescExpanded(Boolean(ctx.descExpanded));
        setProductRestoreFocusReq({
          productId: String(ctx.product?.id || ''),
          slot: ctx.triggerSlot,
          nonce: restoreFocusNonceRef.current,
          outcome: 'success',
        });
      }
    },
    [handleUpdateUser]
  );

  const handleAuthModalClose = useCallback((reason: 'cancel' | 'success' = 'cancel') => {
    setIsAuthModalOpen(false);
    const ctx = authReturnControllerRef.current.consumeOnClose(reason);
    if (ctx?.source === 'product_detail') {
      restoreFocusNonceRef.current += 1;
      setSelectedProduct(ctx.product);
      setSelectedPackageIdParam(ctx.packageId);
      setSelectedProductDescExpanded(Boolean(ctx.descExpanded));
      setProductRestoreFocusReq({
        productId: String(ctx.product?.id || ''),
        slot: ctx.triggerSlot,
        nonce: restoreFocusNonceRef.current,
        outcome: 'cancel',
      });
    }
  }, []);

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Real-time listener for user state updates across components, tabs and storage events
  useEffect(() => {
    const handleUserUpdate = (e: any) => {
      const u = e?.detail !== undefined ? e.detail : dataService.getCurrentUser();
      if (u) {
        handleUpdateUser(u, { broadcast: false });
      } else {
        setCurrentUser(null);
      }
    };
    window.addEventListener('pine_user_updated', handleUserUpdate);
    const unsubscribeCrossTab = subscribeCrossTabEvents((ev) => {
      if (ev.type === 'AUTH_LOGOUT') {
        dataService.clearUserMultiTier({ keepExplicitLogout: true });
        setCurrentUser(null);
        return;
      }
      if (ev.type === 'AUTH_UPDATED' || ev.type === 'WALLET_UPDATED') {
        if (ev.type === 'AUTH_UPDATED') {
          dataService.bumpSessionGeneration();
        }
        const syncedLocalUser = dataService.getCurrentUser();
        if (syncedLocalUser) {
          handleUpdateUser(syncedLocalUser, { broadcast: false });
        } else if (ev.type === 'AUTH_UPDATED') {
          setCurrentUser(null);
        }
        if (typeof window !== 'undefined' && isSellerPortalPathname(window.location.pathname.toLowerCase())) {
          return;
        }
        const expectedId = syncedLocalUser?.id;
        dataService.refreshCurrentUserBalance().then(() => {
          const fresh = dataService.getCurrentUser();
          if (fresh && (!expectedId || fresh.id === expectedId)) {
            handleUpdateUser(fresh, { broadcast: false });
          }
        }).catch(() => {});
      }
    });
    return () => {
      window.removeEventListener('pine_user_updated', handleUserUpdate);
      unsubscribeCrossTab();
    };
  }, [handleUpdateUser]);

  // Global listener for floating toast events (from components/cards)
  useEffect(() => {
    const handleCustomToast = (e: any) => {
      const { title, message, type } = e.detail || {};
      if (title) {
        showToast(title, message, type || 'success');
      }
    };
    window.addEventListener('pine_show_toast', handleCustomToast);
    return () => window.removeEventListener('pine_show_toast', handleCustomToast);
  }, [showToast]);

  // Persistent Screen-Covering Splash Preloader Dismissal (waits for target locale chunk to avoid VI flash)
  useEffect(() => {
    if (!isLocaleReady) return;
    if (typeof window !== 'undefined') {
      (window as any).__PINE_LOCALE_BOOT_PENDING__ = false;
    }
    const dismissPreloader = () => {
      const preloader = document.getElementById('app-preloader');
      if (preloader) {
        preloader.style.opacity = '0';
        preloader.style.pointerEvents = 'none';
        setTimeout(() => {
          if (preloader.parentNode) {
            preloader.parentNode.removeChild(preloader);
          }
        }, 360);
      }
    };

    dismissPreloader();
    const rafId = requestAnimationFrame(dismissPreloader);
    const timeoutId = setTimeout(dismissPreloader, 150);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timeoutId);
    };
  }, [isLocaleReady]);

  // Initial Load & Deep Link Router
  useEffect(() => {
    const loadInitialData = async () => {
      // Check Hash / Search Params for Deep Linking (/g/:slug, /giveaways, /store, /admin, /#product=id, /#gw=id)
      const parseHash = async () => {
        const hash = window.location.hash;
        const hashLower = hash.toLowerCase();
        const host = window.location.hostname;
        const urlParams = new URLSearchParams(window.location.search);

        // 1. If on dedicated admin domain -> ALWAYS remain in admin app
        if (host.includes('admin-universal-mall') || host.startsWith('admin.')) {
          setCurrentTab('admin');
          return;
        }

        // 2. Dedicated Seller Portal routes (/seller, /en/seller, /ban-hang, /seller-center) -> ALWAYS check BEFORE isAdminHash!
        const currentPath = window.location.pathname.toLowerCase();
        if (isSellerPortalPathname(currentPath)) {
          setCurrentTab('seller');
          return;
        }

        // 2.5. Admin routes on client domain or localhost
        const isAdminHash = ADMIN_HASH_PREFIXES.some((p) => hashLower.startsWith(p));
        if (isAdminHash || currentPath.startsWith('/admin') || currentPath.startsWith('/en/admin') || currentPath.startsWith('/vi/admin') || isExtraLangAdminPathname(currentPath)) {
          setCurrentTab('admin');
          return;
        }

        // 3. Deep link hashes / query params
        const pkgIdParam =
          urlParams.get('pkg') ||
          urlParams.get('package') ||
          urlParams.get('product') ||
          urlParams.get('prod') ||
          (hashLower.includes('pkg=') ? hash.split(/pkg=/i)[1]?.split('&')[0] : null) ||
          (hashLower.includes('package=') ? hash.split(/package=/i)[1]?.split('&')[0] : null) ||
          (hashLower.includes('product=') ? hash.split(/product=/i)[1]?.split('&')[0] : null) ||
          (hashLower.includes('prod=') ? hash.split(/prod=/i)[1]?.split('&')[0] : null);

        const gwId =
          urlParams.get('gw') ||
          urlParams.get('giveaway') ||
          (hashLower.includes('gw=') ? hash.split(/gw=/i)[1]?.split('&')[0] : null) ||
          (hashLower.includes('giveaway=') ? hash.split(/giveaway=/i)[1]?.split('&')[0] : null);

        const utilityId =
          urlParams.get('utility') ||
          urlParams.get('ut') ||
          (hashLower.includes('utility=') ? hash.split(/utility=/i)[1]?.split('&')[0] : null) ||
          (hashLower.includes('ut=') ? hash.split(/ut=/i)[1]?.split('&')[0] : null);

        if (pkgIdParam) {
          setCurrentTab('mall');
          setMallSubView('store');
          const storeProducts = dataService.getStoreProducts();
          const grouped = groupStoreProductsByGame(storeProducts);
          const found =
            grouped.find(
              (p) =>
                p.id === pkgIdParam ||
                p.id.toLowerCase() === pkgIdParam.toLowerCase() ||
                (p.packages && p.packages.some((pkg) => pkg.id.toLowerCase() === pkgIdParam.toLowerCase()))
            ) ||
            storeProducts.find((p) => p.id === pkgIdParam || p.id.toLowerCase() === pkgIdParam.toLowerCase());
          if (found) {
            const foundSellerId = String((found as any).seller_id || (found as any).sellerId || '').trim();
            if (foundSellerId && foundSellerId !== 'admin_store' && !getCachedShopRisk(foundSellerId)) {
              prefetchShopRisk(foundSellerId);
              await waitBounded(fetchShopRiskBatches({ sellerKey: foundSellerId }), 600);
            }
            const allPkgs = getProductPackages(found);
            const matchedPkg = allPkgs.find((pkg) => pkg.id.toLowerCase() === pkgIdParam.toLowerCase());
            setSelectedProduct(found);
            if (matchedPkg) {
              setSelectedPackageIdParam(matchedPkg.id);
            } else {
              setSelectedPackageIdParam(null);
              showToast(tRef.current('toast.noticeTitle'), tRef.current('toast.packageUnavailableDesc'), 'info');
            }
            return;
          } else {
            prefetchShopRisk('', pkgIdParam);
            const riskPromise = fetchShopRiskBatches({ sellerKey: '', productKey: pkgIdParam }).catch(() => null);
            const remoteProd = await fetchPublicProductById(pkgIdParam);
            if (remoteProd) {
              await waitBounded(riskPromise, 800);
              const remoteSellerId = String((remoteProd as any).seller_id || (remoteProd as any).sellerId || '').trim();
              if (remoteSellerId && remoteSellerId !== 'admin_store' && !getCachedShopRisk(remoteSellerId)) {
                prefetchShopRisk(remoteSellerId);
              }
              const remotePkgs = getProductPackages(remoteProd);
              const matchedRemotePkg = remotePkgs.find(
                (pkg) => pkg.id.toLowerCase() === pkgIdParam.toLowerCase()
              );
              setSelectedProduct(remoteProd);
              setSelectedPackageIdParam(matchedRemotePkg ? matchedRemotePkg.id : null);
              return;
            }
            showToast(t('messaging.productUnavailableTitle'), t('messaging.productUnavailableDesc'), 'info');
            return;
          }
        } else if (utilityId) {
          setCurrentTab('mall');
          setMallSubView('utilities');
          setSelectedUtilityId(utilityId);
          return;
        } else if (gwId) {
          setCurrentTab('mall');
          setMallSubView('giveaways');
          setInitialGiveawayId(gwId);
          return;
        } else if (urlParams.get('g') || urlParams.get('game') || hashLower.includes('game=') || hashLower.includes('g=')) {
          window.history.replaceState(null, '', withLangPrefix('/', language));
          setCurrentTab('mall');
          setMallSubView('home');
          return;
        }

        // 4. Pathname & Hash Routes unified via resolveRouteToMallSubView
        const rawPathname = window.location.pathname;
        const cleanPathname = stripLangPrefix(rawPathname);
        const cleanPathLower = cleanPathname.toLowerCase();
        const resolvedSub = resolveRouteToMallSubView(rawPathname, hashLower);
        const isRootOrCart = cleanPathLower === '/' || cleanPathLower === '' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart';
        if (
          cleanPathLower.startsWith('/game/') ||
          cleanPathLower.startsWith('/g/') ||
          hashLower === '#catalog' ||
          hashLower.startsWith('#catalog') ||
          (resolvedSub === 'home' && !isRootOrCart)
        ) {
          window.history.replaceState(null, '', withLangPrefix('/', language));
          setCurrentTab('mall');
          setMallSubView('home');
          return;
        }

        setCurrentTab('mall');
        setMallSubView(resolvedSub);

        if (resolvedSub === 'news') {
          const nSlug = cleanPathLower.startsWith('/news/') || cleanPathLower.startsWith('/tin-tuc/')
            ? cleanPathname.replace(/^\/(?:news|tin-tuc)\//i, '').replace(/\/$/, '').trim()
            : hash.includes('news/')
            ? hash.split(/news\//i)[1]?.split('&')[0]
            : null;
          if (nSlug) setInitialNewsSlug(nSlug);
        } else if (resolvedSub === 'giveaways') {
          const pGwId = cleanPathLower.startsWith('/giveaway')
            ? cleanPathname.replace(/^\/(?:giveaways|giveaway)\/?/i, '').split('/')[0].trim()
            : hash.includes('gw=')
            ? hash.split(/gw=/i)[1]?.split('&')[0]
            : null;
          if (pGwId) setInitialGiveawayId(pGwId);
        } else if (resolvedSub === 'missions') {
          const mId = cleanPathname.replace(/^\/(?:nhiem-vu|missions)\/?/i, '').split('/')[0].trim();
          if (mId) setInitialMissionId(mId);
        } else if (resolvedSub === 'store-detail' && cleanPathLower.startsWith('/gian-hang/')) {
          const sSlug = cleanPathname.replace(/^\/gian-hang\//i, '').replace(/\/$/, '').trim();
          setCurrentStoreSlug(sSlug);
        }
      };

      await parseHash();
      setIsInitialLoadDone(true);

      const bmarks = dataService.getBookmarks();
      setBookmarks(bmarks);
      const isSellerRoute = isSellerPortalPathname(
        typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : ''
      );
      if (isSellerRoute) {
        return;
      }
      dataService.getBookmarkedGames(bmarks).then((bList) => setBookmarkedGamesList(bList));
      dataService.getUpcomingGames().then((uList) => {
        if (uList && uList.length > 0) setUpcomingGames(uList);
      });
      dataService.syncBrandingAndContentOnly().then(() => {
        setBranding(dataService.getWebsiteBranding());
      });

      const pCfg = dataService.getPaginationConfig();
      const res = await dataService.queryGames(
        { search: '', category: 'all', tag: 'all', sortBy: 'release_date', sortOrder: 'desc' },
        1,
        Math.max(pCfg.pageSize || 24, 100),
        bmarks
      );
      setAllGamesList(res.items);
    };
    loadInitialData();

    // Listen to cross-origin snapshot messages from admin panel (strictly origin-checked)
    const ALLOWED_ADMIN_ORIGINS = [
      window.location.origin,
      'https://admin-universal-mall.pages.dev',
      'https://admin-universal-mall.pages.dev',
      'https://admin-universal-mall.pages.dev',
      'http://localhost:5173',
      'http://localhost:3000',
      'http://localhost:8788',
      'http://127.0.0.1:5173',
    ];

    const handleCrossMessage = (event: MessageEvent) => {
      if (!ALLOWED_ADMIN_ORIGINS.includes(event.origin)) {
        return;
      }
      if (event.data?.type === 'WCG_TRANSFER_FULL_STATE' && event.data.payload) {
        dataService.applyFullStateSnapshot(event.data.payload);
        showToast(t('toast.adminSyncSuccess'), undefined, 'success');
      }
    };
    window.addEventListener('message', handleCrossMessage);

    return () => {
      window.removeEventListener('message', handleCrossMessage);
    };
  }, []);

  const tRef = useRef(t);
  tRef.current = t;

  const handleMallToast = useCallback(
    (
      titleOrMsg: string,
      secondArg?: string,
      thirdArg?: 'success' | 'error' | 'info' | 'warning'
    ) => {
      const normalizedLevels = new Set(['success', 'error', 'info', 'warning']);
      if (thirdArg === undefined && secondArg && normalizedLevels.has(secondArg)) {
        const mappedType: 'success' | 'error' | 'info' =
          secondArg === 'error' ? 'error' : secondArg === 'success' ? 'success' : 'info';
        showToast(titleOrMsg, undefined, mappedType);
        return;
      }
      const mappedType: 'success' | 'error' | 'info' =
        thirdArg === 'error' ? 'error' : thirdArg === 'info' || thirdArg === 'warning' ? 'info' : 'success';
      showToast(titleOrMsg, secondArg, mappedType);
    },
    [showToast]
  );

  const pendingModalBackRef = useRef(false);

  const pushProductModalHistory = useCallback((prodId: string, opts?: { replace?: boolean }) => {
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
        window.history.replaceState(
          nextState,
          '',
          `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
        );
      } else {
        window.history.pushState(
          { pineModalProduct: prodId },
          '',
          `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
        );
      }
    } catch {}
  }, []);

  const clearProductModalUrlParam = useCallback((options?: { preferHistoryBack?: boolean }) => {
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
  }, []);

  // Unified Single-Click Mall SubView Switcher (History pushState routing)
  const getPathForMallSubView = useCallback((sub: MallSubView, storeSlugOverride?: string): string => {
    switch (sub) {
      case 'home':
        return withLangPrefix('/', language);
      case 'store':
        return withLangPrefix('/store', language);
      case 'seller':
        return withLangPrefix('/seller', language === 'vi' ? 'vi' : 'en');
      case 'store-detail':
        return withLangPrefix(`/gian-hang/${storeSlugOverride || currentStoreSlug}`, language);
      case 'messages':
        return withLangPrefix('/messages', language);
      case 'peer-market':
        return withLangPrefix('/peer-market', language);
      case 'missions':
        return withLangPrefix('/nhiem-vu', language);
      case 'today-codes':
        return withLangPrefix('/ma-hom-nay', language);
      case 'events':
        return withLangPrefix('/su-kien', language);
      case 'platform-solutions':
        return withLangPrefix('/giai-phap-san', language);
      case 'deal-hunter':
        return withLangPrefix('/san-gia', language);
      case 'account':
        return withLangPrefix('/tai-khoan', language);
      case 'a-z':
        return withLangPrefix('/a-z', language);
      case 'upcoming':
        return withLangPrefix('/sap-ra-mat', language);
      case 'terms':
        return withLangPrefix('/dieu-khoan', language);
      case 'seller-rules':
        return withLangPrefix('/quy-dinh-nguoi-ban', language);
      case 'support':
        return withLangPrefix('/ho-tro', language);
      case 'privacy':
        return withLangPrefix('/bao-mat', language);
      case 'policy-pricing':
        return withLangPrefix('/chinh-sach-gia', language);
      case 'policy-payment':
        return withLangPrefix('/chinh-sach-thanh-toan', language);
      case 'policy-delivery-refund':
        return withLangPrefix('/chinh-sach-cung-cap-hoan-tien', language);
      case 'policy-complaint':
        return withLangPrefix('/chinh-sach-khieu-nai', language);
      case 'policy-restrictions':
        return withLangPrefix('/dieu-kien-han-che-cung-cap', language);
      case 'sponsored-ads':
        return language === 'vi' ? withLangPrefix('/quang-cao', 'vi') : withLangPrefix('/ads', language);
      case 'news':
      case 'giveaways':
      case 'utilities':
      case 'telegram':
        return withLangPrefix(`/${sub}`, language);
      default:
        return withLangPrefix('/', language);
    }
  }, [currentStoreSlug, language]);

  const handleSelectMallView = useCallback((
    sub: MallSubView,
    extra?: { storeSlug?: string; storeCategory?: string; newsSlug?: string | null; utilityId?: string | null; giveawayId?: string | null; missionId?: string | null; hash?: string }
  ) => {
    // Kênh Người Bán mở sang tab trình duyệt riêng (Shopee Seller Centre UX — giữ nguyên song ngữ VI/EN)
    if (sub === 'seller') {
      const targetUrl = withLangPrefix('/seller', language === 'vi' ? 'vi' : 'en');
      const opened = window.open(targetUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        window.location.href = targetUrl;
      }
      return;
    }

    popStateSeqRef.current += 1;
    setSelectedProduct(null);
    setSimilarSourceProduct(null);
    if (extra?.storeSlug !== undefined) setCurrentStoreSlug(extra.storeSlug);
    if (extra?.storeCategory !== undefined) setStoreCategoryFilter(extra.storeCategory || 'all');
    if (extra?.newsSlug !== undefined) setInitialNewsSlug(extra.newsSlug);
    if (extra?.utilityId !== undefined) setSelectedUtilityId(extra.utilityId);
    else setSelectedUtilityId(null);
    if (extra?.giveawayId !== undefined) setInitialGiveawayId(extra.giveawayId);
    if (extra?.missionId !== undefined) setInitialMissionId(extra.missionId);

    setCurrentTab('mall');
    setMallSubView(sub);

    const targetPath = getPathForMallSubView(sub, extra?.storeSlug);
    const normalizedHash = extra?.hash
      ? extra.hash.startsWith('#')
        ? extra.hash
        : `#${extra.hash}`
      : '';
    const targetFullUrl = `${targetPath}${normalizedHash}`;
    if (window.location.pathname !== targetPath || window.location.hash !== normalizedHash) {
      window.history.pushState(null, '', targetFullUrl);
      if (normalizedHash) {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    }
  }, [getPathForMallSubView, language]);

  const handleFilterStoreByGame = useCallback((slug: string) => {
    popStateSeqRef.current += 1;
    setStoreCategoryFilter(slug || 'all');
    setCurrentTab('mall');
    setMallSubView('store');
    const targetPath = withLangPrefix('/store', language);
    if (window.location.pathname !== targetPath || window.location.hash) {
      window.history.pushState(null, '', targetPath);
    }
  }, [language]);

  const mapLegacyTabToMallSubView = (tab: string): MallSubView => {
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
      case 'deal-hunter':
        return tab;
      default:
        return 'home';
    }
  };

  // Sync Dynamic Document Title & Clean URL bar (Preserves equivalent VI <-> EN route on language switch)
  useEffect(() => {
    if (currentTab === 'admin' || currentTab === 'seller') return;
    if (!isInitialLoadDone || !isLocaleReady) return;

    // Never clobber a browser Back/Forward popped URL with a stale language prefix before LanguageContext finishes syncing
    const urlDerivedLang =
      detectExplicitLanguageFromUrl(window.location.pathname, window.location.search) || DEFAULT_LANGUAGE;
    if (urlDerivedLang !== language) return;

    const cleanCurPath = stripLangPrefix(window.location.pathname);
    const cleanCurPathLower = cleanCurPath.toLowerCase();

    if (mallSubView === 'news' || mallSubView === 'events' || mallSubView === 'today-codes') {
      if ((cleanCurPathLower.startsWith('/news/') && cleanCurPath.length > 6) || (cleanCurPathLower.startsWith('/tin-tuc/') && cleanCurPath.length > 9)) {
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
          curParams.has('pkg') || curParams.has('package') || curParams.has('game')
            ? window.location.search
            : '';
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
          : cleanCurPathLower === '/missions'
          ? '/missions'
          : '/nhiem-vu';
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
      const expectedSellerPath = withLangPrefix('/ban-hang', language === 'vi' ? 'vi' : 'en');
      if (window.location.pathname !== expectedSellerPath || window.location.hash) {
        window.history.replaceState(null, '', expectedSellerPath);
      }
    } else if (mallSubView === 'store-detail') {
      document.title = t('mall.pageTitles.storeDetail');
      if (currentStoreSlug) {
        const expectedStoreDetailPath = withLangPrefix(`/gian-hang/${currentStoreSlug}`, language);
        if (window.location.pathname !== expectedStoreDetailPath || window.location.hash) {
          window.history.replaceState(null, '', expectedStoreDetailPath);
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
      const expectedSolutionsPath = withLangPrefix('/giai-phap-san', language);
      if (window.location.pathname !== expectedSolutionsPath || window.location.hash) {
        window.history.replaceState(null, '', expectedSolutionsPath);
      }
    } else if (mallSubView === 'deal-hunter') {
      document.title = t('dealHunter.seoTitle');
      const expectedDealHunterPath = withLangPrefix('/san-gia', language);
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
      document.title = t('sellerRulesPage.browserTitle');
      const expectedRulesPath = getPathForMallSubView('seller-rules');
      if (window.location.pathname !== expectedRulesPath) {
        const preservedHash = window.location.hash || '';
        window.history.replaceState(null, '', `${expectedRulesPath}${preservedHash}`);
      }
    } else if (mallSubView === 'privacy') {
      document.title = t('privacyPage.browserTitle');
      const expectedPrivacyPath = getPathForMallSubView('privacy');
      if (window.location.pathname !== expectedPrivacyPath) {
        const preservedHash = window.location.hash || '';
        window.history.replaceState(null, '', `${expectedPrivacyPath}${preservedHash}`);
      }
    } else if (mallSubView === 'support') {
      document.title = t('supportCenterPage.browserTitle');
      const baseSupportPath =
        cleanCurPathLower === '/ho-tro-truc-tuyen' || cleanCurPathLower === '/online-support'
          ? '/ho-tro-truc-tuyen'
          : '/ho-tro';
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
      const expectedSubPath = getPathForMallSubView(mallSubView);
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
      if (mallSubView === 'home' && !isCartPath && (window.location.pathname !== expectedHome || window.location.hash)) {
        window.history.replaceState(null, '', expectedHome);
      }
    }
  }, [currentTab, mallSubView, currentStoreSlug, isInitialLoadDone, isLocaleReady, language, getPathForMallSubView, t]);

  // Handle browser popstate and hashchange navigation (Back / Forward buttons & anchors)
  useEffect(() => {
    const handlePopState = () => {
      const popSeq = ++popStateSeqRef.current;
      pendingModalBackRef.current = false;
      // Sync LanguageContext from the popped URL first in the same React batch (prevents App URL-sync from clobbering Back/Forward language)
      syncLanguageFromUrlRef.current();
      const rawPath = window.location.pathname;
      const path = rawPath.toLowerCase();
      const cleanPath = stripLangPrefix(rawPath);
      const cleanPathLower = cleanPath.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const host = window.location.hostname.toLowerCase();
      const popLang = detectExplicitLanguageFromUrl(rawPath, window.location.search) || DEFAULT_LANGUAGE;

      // Always close checkout & similar modals when popping history so no orphaned overlay remains
      setCheckoutProduct(null);
      setCheckoutPackage(null);
      setSimilarSourceProduct(null);

      // 0. Dedicated Seller Portal or Admin domain/route
      const isAdminDomain = host.includes('admin-universal-mall') || host.startsWith('admin.');
      const isAdminPath = path.startsWith('/admin') || path.startsWith('/en/admin') || path.startsWith('/vi/admin') || isExtraLangAdminPathname(path);
      // /{zh,lo,th,ru}/admin|seller* → replaceState /admin|/seller* (no-op cho mọi đường dẫn khác)
      canonicalizeExtraLangPortalUrl();
      if (!isAdminDomain && isSellerPortalPathname(path)) {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        setCurrentTab('seller');
        return;
      }
      const isAdminHash = ADMIN_HASH_PREFIXES.some((p) => hash.startsWith(p));
      const isBlockedWalletHash =
        !isAdminDomain &&
        !isAdminPath &&
        !getActivePlatformWalletEnabled() &&
        (hash === '#/wallet' || hash.startsWith('#/wallet/') || hash.startsWith('#/wallet?'));
      if ((isAdminDomain || isAdminPath || isAdminHash) && !isBlockedWalletHash) {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        setCurrentTab('admin');
        return;
      }
      if (isBlockedWalletHash || (!getActivePlatformWalletEnabled() && (hash === '#wallet' || cleanPathLower === '/wallet'))) {
        window.history.replaceState(null, '', withLangPrefix('/', popLang));
        setIsWalletModalOpen(false);
        setCurrentTab('mall');
        setMallSubView('home');
        return;
      }

      // Redirect legacy /game/, /g/, #catalog, and unknown legacy paths to Universal Mall home
      const resolvedSub = resolveRouteToMallSubView(rawPath, hash);
      const isRootOrCart = cleanPathLower === '/' || cleanPathLower === '' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart';
      if (
        cleanPathLower.startsWith('/game/') ||
        cleanPathLower.startsWith('/g/') ||
        hash === '#catalog' ||
        hash.startsWith('#catalog') ||
        (resolvedSub === 'home' && !isRootOrCart)
      ) {
        window.history.replaceState(null, '', withLangPrefix('/', popLang));
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        setCurrentTab('mall');
        setMallSubView('home');
        return;
      }

      if (hash === '#cart' || hash === '#gio-hang' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart') {
        setIsCartOpen(true);
      }

      setCurrentTab('mall');
      setMallSubView(resolvedSub);

      const popParams = new URLSearchParams(window.location.search);
      const popGame = popParams.get('game') || popParams.get('g');
      const popPkg =
        popParams.get('pkg') ||
        popParams.get('package') ||
        popParams.get('product') ||
        popParams.get('prod');

      if (resolvedSub === 'news') {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        const nSlug = (cleanPathLower.startsWith('/news/') || cleanPathLower.startsWith('/tin-tuc/'))
          ? cleanPath.replace(/^\/(?:news|tin-tuc)\//i, '').replace(/\/$/, '').trim()
          : null;
        setInitialNewsSlug(nSlug || null);
      } else if (resolvedSub === 'giveaways') {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        const popGwId = hash.includes('gw=')
          ? hash.split(/gw=/i)[1]?.split('&')[0]
          : hash.includes('giveaway=')
          ? hash.split(/giveaway=/i)[1]?.split('&')[0]
          : cleanPathLower.startsWith('/giveaway')
          ? cleanPath.replace(/^\/(?:giveaways|giveaway)\/?/i, '').split('/')[0].trim()
          : null;
        if (popGwId) setInitialGiveawayId(popGwId);
      } else if ((resolvedSub === 'store' || resolvedSub === 'home' || resolvedSub === 'store-detail') && (popGame || popPkg)) {
        const storeProducts = dataService.getStoreProducts();
        const grouped = groupStoreProductsByGame(storeProducts, popLang);
        let found = null;
        if (popGame) {
          const cleanSlug = popGame.toLowerCase().trim();
          found = grouped.find(
            (p) =>
              (p.game_slug && p.game_slug.toLowerCase() === cleanSlug) ||
              (p.game_name && p.game_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') === cleanSlug)
          );
        }
        if (!found && popPkg) {
          found =
            grouped.find(
              (p) =>
                p.id === popPkg ||
                p.id.toLowerCase() === popPkg.toLowerCase() ||
                (p.packages && p.packages.some((pkg) => pkg.id.toLowerCase() === popPkg.toLowerCase()))
            ) || storeProducts.find((p) => p.id === popPkg || p.id.toLowerCase() === popPkg.toLowerCase());
        }
        if (found) {
          const openPopProduct = () => {
            if (popSeq !== popStateSeqRef.current) return;
            setSelectedProduct(found);
            if (popPkg) {
              const allPkgs = getProductPackages(found, popLang);
              const matchedPkg = allPkgs.find((pkg) => pkg.id.toLowerCase() === popPkg.toLowerCase());
              if (matchedPkg) {
                setSelectedPackageIdParam(matchedPkg.id);
              } else {
                setSelectedPackageIdParam(null);
                showToast(tRef.current('toast.noticeTitle'), tRef.current('toast.packageUnavailableDesc'), 'info');
              }
            } else {
              setSelectedPackageIdParam(null);
            }
          };
          const popSellerId = String((found as any).seller_id || (found as any).sellerId || '').trim();
          if (popSellerId && popSellerId !== 'admin_store' && !getCachedShopRisk(popSellerId)) {
            prefetchShopRisk(popSellerId);
            void waitBounded(fetchShopRiskBatches({ sellerKey: popSellerId }), 600).then(openPopProduct);
          } else {
            openPopProduct();
          }
        } else {
          setSelectedProduct(null);
          setSelectedProductDescExpanded(false);
          setSelectedPackageIdParam(null);
        }
      } else {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        if (resolvedSub === 'store-detail' && cleanPathLower.startsWith('/gian-hang/')) {
          const sSlug = cleanPath.replace(/^\/gian-hang\//i, '').replace(/\/$/, '').trim();
          setCurrentStoreSlug(sSlug);
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      popStateSeqRef.current += 1;
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, []);

  // Immediate search trigger from MarketingNotificationToast
  const handleExploreOrSubmitSearch = () => {
    handleSelectMallView('home');
    setTimeout(() => {
      const target = document.getElementById('shopee-products-grid');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
      }
    }, 100);
  };

  // Keep bookmarkedGamesList synced with bookmarks
  useEffect(() => {
    const isSellerRoute =
      typeof window !== 'undefined' &&
      isSellerPortalPathname(window.location.pathname.toLowerCase());
    if (isSellerRoute || bookmarks.length === 0) {
      setBookmarkedGamesList([]);
      return;
    }
    dataService.getBookmarkedGames(bookmarks).then((list) => {
      setBookmarkedGamesList(list);
    });
  }, [bookmarks]);

  // Real-time Data Sync Subscription (Reflect Admin updates instantly without CPU loops)
  useEffect(() => {
    const unsubscribe = dataService.subscribe(async () => {
      const newBranding = dataService.getWebsiteBranding();
      setBranding((prev) => {
        if (
          prev.logoUrl === newBranding.logoUrl &&
          prev.avatarUrl === newBranding.avatarUrl &&
          prev.siteTitle === newBranding.siteTitle &&
          prev.backgroundUrl === newBranding.backgroundUrl
        ) {
          return prev;
        }
        return newBranding;
      });

      const syncedGames = dataService.getGames();
      if (syncedGames && syncedGames.length > 0) {
        setAllGamesList(syncedGames);
      }

      const u = dataService.getCurrentUser();
      setCurrentUser((prev) => {
        if (!prev && !u) return null;
        if (!prev && u) return u;
        if (prev && !u) return null;
        if (prev && u) {
          if (
            prev.wallet_balance !== u.wallet_balance ||
            prev.id !== u.id ||
            prev.role !== u.role ||
            prev.displayName !== u.displayName ||
            prev.email !== u.email ||
            prev.session_token !== u.session_token
          ) {
            return u;
          }
          return prev;
        }
        return prev;
      });
    });
    return () => unsubscribe();
  }, []);

  // Gentle Event-Driven User Balance Refresh
  useEffect(() => {
    const syncUser = () => {
      if (document.visibilityState !== 'visible') return;
      if (typeof window !== 'undefined' && isSellerPortalPathname(window.location.pathname.toLowerCase())) {
        return;
      }
      dataService.refreshCurrentUserBalance().then(() => {
        const u = dataService.getCurrentUser();
        setCurrentUser((prev) => {
          if (!prev && !u) return null;
          if (!prev && u) return u;
          if (prev && !u) return null;
          if (prev && u) {
            if (
              prev.wallet_balance !== u.wallet_balance ||
              prev.id !== u.id ||
              prev.role !== u.role ||
              prev.email !== u.email ||
              prev.displayName !== u.displayName ||
              prev.session_token !== u.session_token
            ) {
              return u;
            }
            return prev;
          }
          return prev;
        });
      });
    };

    // 1. Initial refresh on mount
    syncUser();

    // 1.1. Quick 2s check to immediately reconcile any async local storage on load
    const quickTimer = setTimeout(syncUser, 2000);

    // 2. Gentle polling every 30 seconds ONLY when tab is visible
    const interval = setInterval(syncUser, 30000);

    // 3. Sync on tab focus / visibility
    window.addEventListener('focus', syncUser);
    document.addEventListener('visibilitychange', syncUser);

    return () => {
      clearTimeout(quickTimer);
      clearInterval(interval);
      window.removeEventListener('focus', syncUser);
      document.removeEventListener('visibilitychange', syncUser);
    };
  }, []);

  // Dynamically update favicon & home browser tab title from branding (without overwriting sub-route titles)
  useEffect(() => {
    if (branding.avatarUrl) {
      let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'shortcut icon';
        document.getElementsByTagName('head')[0].appendChild(link);
      }
      link.href = branding.avatarUrl;
    }
    if (currentTab === 'mall' && mallSubView === 'home') {
      const cleanTitle = branding.siteTitle?.trim() || 'Universal Mall';
      document.title = t('mall.pageTitles.brandSuffix', { brand: cleanTitle });
    }
  }, [branding.avatarUrl, branding.siteTitle, language, currentTab, mallSubView, t]);

  // Real-time listener for CMS content changes (Events, Storage & BroadcastChannel)
  useEffect(() => {
    const handleContentUpdate = () => {
      setBranding(dataService.getWebsiteBranding());
    };
    window.addEventListener('pine_admin_content_updated', handleContentUpdate);
    window.addEventListener('pine_admin_data_updated', handleContentUpdate);
    window.addEventListener(BRAND_UPDATED_EVENT, handleContentUpdate);

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key && e.key.startsWith('pine_admin_content')) {
        handleContentUpdate();
      }
    };
    window.addEventListener('storage', handleStorageChange);

    let bc: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel('pine_data_sync');
        bc.onmessage = (event) => {
          const type = event.data?.type || event.data?.key || '';
          if (!type || (typeof type === 'string' && (type.includes('content') || type.includes('branding')))) {
            handleContentUpdate();
          }
        };
      } catch {}
    }

    return () => {
      window.removeEventListener('pine_admin_content_updated', handleContentUpdate);
      window.removeEventListener('pine_admin_data_updated', handleContentUpdate);
      window.removeEventListener(BRAND_UPDATED_EVENT, handleContentUpdate);
      window.removeEventListener('storage', handleStorageChange);
      if (bc) bc.close();
    };
  }, []);

  // Bookmarking Handlers
  const handleToggleBookmark = (gameId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const res = dataService.toggleBookmark(gameId);
    setBookmarks(res.bookmarks);
    showToast(
      res.isBookmarked ? t('toast.bookmarkAdded') : t('toast.bookmarkRemoved'),
      undefined,
      res.isBookmarked ? 'success' : 'info'
    );
  };

  const handleClearAllBookmarks = () => {
    localStorage.removeItem('pine_bookmarks');
    setBookmarks([]);
    showToast(t('toast.bookmarksCleared'), undefined, 'info');
  };

  const handleSelectProductById = async (productId: string) => {
    popStateSeqRef.current += 1;
    const cleanId = String(productId || '').trim();
    if (!cleanId) return;
    const prods = dataService.getStoreProducts();
    const grouped = groupStoreProductsByGame(prods);
    const found =
      grouped.find(
        (p) =>
          p.id === cleanId ||
          p.id.toLowerCase() === cleanId.toLowerCase() ||
          (p.packages && p.packages.some((pkg) => pkg.id.toLowerCase() === cleanId.toLowerCase()))
      ) || prods.find((p) => p.id === cleanId || p.id.toLowerCase() === cleanId.toLowerCase());
    if (found) {
      const foundSellerId = String((found as any).seller_id || (found as any).sellerId || '').trim();
      if (foundSellerId && foundSellerId !== 'admin_store') {
        prefetchShopRisk(foundSellerId);
      }
      setSelectedProduct(found);
      const allPkgs = getProductPackages(found);
      const matchedPkg = allPkgs.find((pkg) => pkg.id.toLowerCase() === cleanId.toLowerCase());
      setSelectedPackageIdParam(matchedPkg && matchedPkg.id !== found.id ? matchedPkg.id : null);
      setSelectedProductDescExpanded(false);
      pushProductModalHistory(matchedPkg?.id || found.id);
      return;
    }
    prefetchShopRisk('', cleanId);
    const riskPromise = fetchShopRiskBatches({ sellerKey: '', productKey: cleanId }).catch(() => null);
    const remoteProd = await fetchPublicProductById(cleanId);
    if (remoteProd) {
      await waitBounded(riskPromise, 800);
      const remoteSellerId = String((remoteProd as any).seller_id || (remoteProd as any).sellerId || '').trim();
      if (remoteSellerId && remoteSellerId !== 'admin_store' && !getCachedShopRisk(remoteSellerId)) {
        prefetchShopRisk(remoteSellerId);
      }
      const remotePkgs = getProductPackages(remoteProd);
      const matchedRemotePkg = remotePkgs.find((pkg) => pkg.id.toLowerCase() === cleanId.toLowerCase());
      setSelectedProduct(remoteProd);
      setSelectedPackageIdParam(matchedRemotePkg ? matchedRemotePkg.id : null);
      setSelectedProductDescExpanded(false);
      pushProductModalHistory(matchedRemotePkg?.id || remoteProd.id);
      return;
    }
    showToast(t('messaging.productUnavailableTitle'), t('messaging.productUnavailableDesc'), 'info');
  };

  // Share Handlers for Universal Share Modal
  // Share Handlers for Universal Share Modal
  const getShareOrigin = () => {
    if (typeof window === 'undefined') return 'https://universal-mall-shop.pages.dev';
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return window.location.origin;
    }
    return 'https://universal-mall-shop.pages.dev';
  };

  const handleOpenShareGiveaway = (campaign: GiveawayCampaign, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const origin = getShareOrigin();
    let rawIcon = sanitizeImageUrl(campaign.cover_image_url || campaign.game_icon_url || '');
    if (!rawIcon && campaign.game_slug) {
      const g = allGamesList.find((x) => x && (x.slug?.toLowerCase() === campaign.game_slug?.toLowerCase() || x.id?.toLowerCase() === campaign.game_slug?.toLowerCase()));
      rawIcon = sanitizeImageUrl(g?.icon_url) || safeGameIconUrl(campaign.game_slug, '/og-image.jpg');
    }
    const fullIcon = (rawIcon || '/og-image.jpg').startsWith('http') ? (rawIcon || '/og-image.jpg') : `${origin}${(rawIcon || '/og-image.jpg').startsWith('/') ? (rawIcon || '/og-image.jpg') : `/${rawIcon || '/og-image.jpg'}`}`;

    setSharePayload({
      title: campaign.title,
      subtitle: `Sự kiện săn mã ${campaign.game_name}`,
      shareUrl: `${origin}/giveaways/${campaign.id}`,
      itemType: 'giveaway',
      imageUrl: fullIcon,
      badge: campaign.game_name,
    });
  };

  const handleOpenShareProduct = (product: StoreProduct, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const origin = getShareOrigin();
    let rawIcon = resolveProductCoverImage(product, '');
    if (!rawIcon && product.game_slug) {
      const g = allGamesList.find((x) => x && (x.slug?.toLowerCase() === product.game_slug?.toLowerCase() || x.id?.toLowerCase() === product.game_slug?.toLowerCase()));
      rawIcon = sanitizeImageUrl(g?.icon_url) || safeGameIconUrl(product.game_slug, '/og-image.jpg');
    }
    const fullIcon = (rawIcon || '/og-image.jpg').startsWith('http') ? (rawIcon || '/og-image.jpg') : `${origin}${(rawIcon || '/og-image.jpg').startsWith('/') ? (rawIcon || '/og-image.jpg') : `/${rawIcon || '/og-image.jpg'}`}`;

    setSharePayload({
      title: product.title,
      subtitle: `${product.game_name} • Giảm ${product.discount_percent}%`,
      shareUrl: `${origin}/store#product=${product.id}`,
      itemType: 'product',
      imageUrl: fullIcon,
      badge: `${product.game_name} -${product.discount_percent}%`,
    });
  };

  const handleOpenShareUtility = (utility: UtilityProduct, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const origin = getShareOrigin();
    const rawIcon = utility.image_url || utility.icon || '/og-image.jpg';
    const fullIcon = rawIcon.startsWith('http') ? rawIcon : `${origin}${rawIcon.startsWith('/') ? rawIcon : `/${rawIcon}`}`;

    setSharePayload({
      title: utility.title,
      subtitle: `${utility.category_label || utility.category} • Giảm ${utility.discount_percent}%`,
      shareUrl: `${origin}/utilities#utility=${utility.id}`,
      itemType: 'utility',
      imageUrl: fullIcon,
      badge: `${utility.category_label || utility.category}`,
    });
  };

  const handleLogout = () => {
    authService.logout();
    setCurrentUser(null);
    broadcastCrossTabEvent('AUTH_LOGOUT');
    showToast(t('sellerPortal.toast.loggedOut'), undefined, 'info');
  };

  const openWalletSafe = useCallback(() => {
    if (!platformWalletEnabled) {
      showToast(t('pw.pausedTitle'), t('pw.pausedDesc'), 'info');
      return;
    }
    setIsWalletModalOpen(true);
  }, [platformWalletEnabled, showToast, t]);

  if (currentTab === 'seller') {
    return (
      <>
        <React.Suspense
          fallback={
            <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 text-slate-800 dark:text-slate-100">
              <div className="w-9 h-9 rounded-full border-4 border-[#ee4d2d] border-t-transparent animate-spin" />
              <p className="text-sm font-semibold">{t('sellerPortal.loadingPortal')}</p>
            </div>
          }
        >
          <SellerPortalApp
            currentUser={currentUser}
            games={allGamesList}
            onOpenLogin={() => setIsAuthModalOpen(true)}
            onOpenWallet={openWalletSafe}
            onLogout={handleLogout}
            onShowToast={showToast}
          />

          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            onSuccess={(u: UserProfile) => {
              handleUpdateUser(u, { broadcast: false });
            }}
            onShowToast={showToast}
          />

          <UserWalletModal
            isOpen={isWalletModalOpen && platformWalletEnabled}
            onClose={() => setIsWalletModalOpen(false)}
            user={currentUser}
            onUpdateUser={(u: UserProfile) => handleUpdateUser(u, { broadcast: true })}
            onShowToast={showToast}
            onOpenAuth={() => setIsAuthModalOpen(true)}
          />
        </React.Suspense>

        <ToastContainer toasts={toasts} onDismiss={dismissToast} maxVisible={3} />
      </>
    );
  }

  if (currentTab === 'admin') {
    return (
      <React.Suspense
        fallback={
          <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center gap-3 text-white">
            <div className="w-10 h-10 rounded-full border-4 border-indigo-500 border-t-transparent animate-spin" />
            <p className="text-sm font-medium">{isEn ? (t?.common?.loadingAdminPanel || 'Loading Admin Panel...') : (t?.common?.loadingAdminPanel || 'Đang tải Admin Panel...')}</p>
          </div>
        }
      >
        <AdminApp
          onBackToClient={() => {
            const isVi = language === 'vi' || (typeof window !== 'undefined' && window.location.pathname.startsWith('/vi'));
            const host = typeof window !== 'undefined' ? window.location.hostname : '';
            if (host.includes('admin-universal-mall')) {
              const target = isVi ? 'https://universal-mall-shop.pages.dev/vi/' : 'https://universal-mall-shop.pages.dev/';
              const newWin = window.open(target, '_blank');
              if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
                window.location.href = target;
              }
              return;
            }
            if (host.includes('admin-universal-mall') || host.startsWith('admin.')) {
              const target = isVi ? 'https://universal-mall-shop.pages.dev/vi/' : 'https://universal-mall-shop.pages.dev/';
              const newWin = window.open(target, '_blank');
              if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
                window.location.href = target;
              }
            } else {
              const targetPath = isVi ? '/vi/' : '/';
              if (
                window.location.pathname.toLowerCase().startsWith('/admin') ||
                window.location.pathname.toLowerCase().startsWith('/en/admin') ||
                window.location.pathname.toLowerCase().startsWith('/vi/admin')
              ) {
                window.location.href = targetPath;
              } else {
                handleSelectMallView('store');
              }
            }
          }}
        />
      </React.Suspense>
    );
  }

  const activeSeoTitle =
    mallSubView === 'messages'
      ? t('messaging.pageTitle')
      : mallSubView === 'peer-market'
      ? t('peerMarket.pageTitle')
      : mallSubView === 'seller'
      ? t('mall.pageTitles.seller')
      : mallSubView === 'store'
      ? t('mall.pageTitles.store')
      : mallSubView === 'store-detail'
      ? t('mall.pageTitles.storeDetail')
      : mallSubView === 'platform-solutions'
      ? t('mall.pageTitles.platformSolutions')
      : mallSubView === 'deal-hunter'
      ? t('dealHunter.seoTitle')
      : mallSubView === 'news'
      ? t('mall.pageTitles.news')
      : mallSubView === 'events'
      ? t('mall.pageTitles.events')
      : mallSubView === 'today-codes'
      ? t('mall.pageTitles.todayCodes')
      : mallSubView === 'giveaways'
      ? t('mall.pageTitles.giveaways')
      : mallSubView === 'utilities'
      ? t('mall.pageTitles.utilities')
      : mallSubView === 'missions'
      ? t('mall.pageTitles.missions')
      : mallSubView === 'telegram'
      ? t('mall.pageTitles.telegram')
      : t('mall.pageTitles.home');

  const finalSeoTitle =
    unreadMessagesCount > 0 && chatSettings.tabBadgeEnabled
      ? `(${unreadMessagesCount}) ${activeSeoTitle}`
      : activeSeoTitle;
  const isMessagesAppShell = currentTab === 'mall' && mallSubView === 'messages';

  return (
    <div
      className={`${
        isMessagesAppShell ? 'h-dvh overflow-hidden' : 'min-h-screen'
      } flex flex-col relative text-foreground selection:bg-primary selection:text-white overflow-x-clip w-full max-w-full box-border`}
    >
      {/* Dynamic Background Wallpaper Container (Layered between base and content) */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        {/* Base dark/light background */}
        <div className="absolute inset-0 bg-background" />

        {/* Dynamic Wallpaper Image Layer (Chỉ hiển thị ở chế độ Tối, ẩn hoàn toàn ở chế độ Sáng để đảm bảo nền trắng tinh khiết) */}
        {isDarkMode && branding.backgroundUrl && (
          <div
            className={`wallpaper-layer absolute inset-0 transition-opacity duration-700 dark:block hidden ${
              branding.backgroundStyle === 'ambient'
                ? 'bg-cover bg-center blur-xl scale-105'
                : branding.backgroundStyle === 'cover'
                ? 'bg-cover bg-center'
                : branding.backgroundStyle === 'pattern'
                ? 'bg-repeat'
                : 'bg-cover bg-top'
            }`}
            style={{
              backgroundImage: `url(${branding.backgroundUrl})`,
              opacity: branding.backgroundOpacity ?? 0.35,
            }}
          />
        )}

        {/* Ambient Top Glow Effect (Chỉ hiển thị ở chế độ Tối) */}
        {isDarkMode && (
          <div className="wallpaper-glow absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-96 bg-primary/15 rounded-full blur-3xl pointer-events-none dark:block hidden" />
        )}
      </div>

      {/* Main App Content (z-auto so shopee-sticky-header z-[70] participates in root stacking context) */}
      <div className={`relative flex-1 flex flex-col w-full max-w-full ${isMessagesAppShell ? 'min-h-0 overflow-hidden' : ''}`}>
        {/* Dynamic SEO hreflang, canonical & Meta Title / Description */}
        <LanguageSeoHead
          title={finalSeoTitle}
          description={
            mallSubView === 'deal-hunter'
              ? t('dealHunter.seoDesc')
              : t('mall.pageTitles.homeMetaDesc')
          }
        />

        {/* Unified Universal Mall Client Shell */}
        <main className={isMessagesAppShell ? 'flex-1 min-h-0 flex flex-col overflow-hidden' : 'flex-1'}>
          <Suspense fallback={<div className="py-20 flex justify-center"><CyberLoader title={isEn ? (t?.common?.loadingInterface || 'LOADING INTERFACE...') : (t?.common?.loadingInterface || 'ĐANG TẢI GIAO DIỆN...')} subText={isEn ? (t?.common?.loadingData || 'Loading data...') : (t?.common?.loadingData || 'Đang nạp dữ liệu...')} /></div>}>
            <UniversalMallView
              key={`mall-locale-${localeRenderNonce}`}
              allGames={dataService.getGames().length > 0 ? dataService.getGames() : allGamesList}
              storeProducts={dataService.getStoreProducts()}
              upcomingGames={dataService.getAllUpcomingGamesRawSync ? dataService.getAllUpcomingGamesRawSync() : upcomingGames}
              controlledSubView={mallSubView}
              controlledStoreCategory={storeCategoryFilter}
              currentStoreSlug={currentStoreSlug}
              initialNewsSlug={initialNewsSlug}
              initialGiveawayId={initialGiveawayId}
              selectedUtilityId={selectedUtilityId}
              initialMissionId={initialMissionId}
              onSubViewChange={handleSelectMallView}
              onSelectNewsSlug={(slug: string) => {
                popStateSeqRef.current += 1;
                const cleanSlug = String(slug || '').trim();
                if (!cleanSlug) {
                  handleSelectMallView('news', { newsSlug: null });
                  return;
                }
                setSelectedProduct(null);
                setSimilarSourceProduct(null);
                setInitialNewsSlug(cleanSlug);
                setCurrentTab('mall');
                setMallSubView('news');
                const targetPath = withLangPrefix(`/news/${encodeURIComponent(cleanSlug)}`, language);
                if (window.location.pathname !== targetPath || window.location.hash) {
                  window.history.pushState(null, '', targetPath);
                }
              }}
              onStoreCategoryChange={(cat: string) => setStoreCategoryFilter(cat || 'all')}
              onClearInitialGiveawayId={() => setInitialGiveawayId(null)}
              onClearSelectedUtility={() => setSelectedUtilityId(null)}
              onSelectProduct={(prod) => {
                popStateSeqRef.current += 1;
                const prodSellerId = String((prod as any)?.seller_id || (prod as any)?.sellerId || '').trim();
                if (prodSellerId && prodSellerId !== 'admin_store') {
                  prefetchShopRisk(prodSellerId);
                }
                setIsCartOpen(false);
                setIsWishlistOpen(false);
                setIsBookmarkDrawerOpen(false);
                setProductRestoreFocusReq(null);
                setSelectedProduct(prod);
                setSelectedPackageIdParam(null);
                setSelectedProductDescExpanded(false);
                pushProductModalHistory(prod.id);
              }}
              onSelectProductById={handleSelectProductById}
              onDirectCheckout={(prod, pkg) => {
                setIsCartOpen(false);
                if (!currentUser) {
                  openAuthModalFromProduct({
                    product: prod,
                    packageId: pkg?.id || null,
                    triggerSlot: 'desktop-buy',
                  });
                  showToast(t('toast.loginRequiredTitle'), t('toast.loginRequiredCheckoutDesc'), 'info');
                } else {
                  setSelectedProduct(null);
                  setSelectedPackageIdParam(null);
                  setCheckoutProduct(prod);
                  setCheckoutPackage(pkg || null);
                  setCheckoutQuantity(1);
                }
              }}
              onOpenShareProduct={handleOpenShareProduct}
              onFindSimilar={(prod: StoreProduct) => setSimilarSourceProduct(prod)}
              onOpenShareGiveaway={handleOpenShareGiveaway}
              onOpenShareUtility={handleOpenShareUtility}
              onOpenAuth={() => {
                setIsCartOpen(false);
                setSelectedProduct(null);
                clearProductModalUrlParam();
                openAuthModalStandalone();
              }}
              onOpenWallet={() => {
                setSelectedProduct(null);
                clearProductModalUrlParam();
                setIsCartOpen(false);
                openWalletSafe();
              }}
              onOpenCart={() => {
                setSelectedProduct(null);
                clearProductModalUrlParam();
                setIsWishlistOpen(false);
                setIsBookmarkDrawerOpen(false);
                setIsCartOpen(true);
              }}
              onOpenWishlist={() => {
                setSelectedProduct(null);
                clearProductModalUrlParam();
                setIsCartOpen(false);
                setIsBookmarkDrawerOpen(false);
                setIsWishlistOpen(true);
              }}
              onOpenGrowth={() => {
                setGrowthInitialTab('wheel');
                setIsGrowthCenterOpen(true);
              }}
              onOpenUpcoming={() => setIsAllUpcomingModalOpen(true)}
              onOpenDownloadApp={() => setIsDownloadModalOpen(true)}
              onOpenEmailModal={() => setIsEmailModalOpen(true)}
              onOpenReceivedCodes={(initialTab = 'marketplace') => handleOpenReceivedCodes(initialTab as any)}
              onOpenProfile={() => setIsProfileModalOpen(true)}
              onOpenSubmitCode={() => setIsSubmitModalOpen(true)}
              onOpenBookmarks={() => setIsBookmarkDrawerOpen(true)}
              currentUser={currentUser}
              onShowToast={handleMallToast}
              onLogout={handleLogout}
              onUpdateUser={handleUpdateUser}
              unreadMessagesCount={unreadMessagesCount}
              initialMessageIntent={initialMessageIntent}
              onClearInitialMessageIntent={() => setInitialMessageIntent(null)}
              onUnreadMessagesChanged={setUnreadMessagesCount}
              onOpenChatConversation={(conversationId: string) => {
                setInitialMessageIntent({ conversationId, openFullPage: true });
                handleSelectMallView('messages');
              }}
            />
          </Suspense>
        </main>
      </div>
      {/* Modals & Drawers (P4: Isolated Suspense boundaries so lazy-loading one modal NEVER suspends or closes another open <dialog>) */}
      <Suspense fallback={null}>
        <ShareModal
          isOpen={Boolean(sharePayload)}
          onClose={() => setSharePayload(null)}
          title={sharePayload?.title || ''}
          subtitle={sharePayload?.subtitle}
          shareUrl={sharePayload?.shareUrl || ''}
          itemType={sharePayload?.itemType || 'game'}
          imageUrl={sharePayload?.imageUrl}
          badge={sharePayload?.badge}
          onShowToast={showToast}
        />
      </Suspense>

      {selectedProduct && (
        <Suspense fallback={null}>
          <ProductDetailModal
            product={selectedProduct}
            initialPackageId={selectedPackageIdParam || undefined}
            initialDescExpanded={selectedProductDescExpanded}
            currentUser={currentUser}
            onOpenAuth={openAuthModalFromProduct}
            restoreFocusRequest={productRestoreFocusReq}
            onRestoreFocusApplied={() => setProductRestoreFocusReq(null)}
            onOpenShare={handleOpenShareProduct}
            onFindSimilar={(prod: StoreProduct) => setSimilarSourceProduct(prod)}
            onClose={() => {
              setProductRestoreFocusReq(null);
              setSelectedProduct(null);
              setSelectedPackageIdParam(null);
              setSelectedProductDescExpanded(false);
              clearProductModalUrlParam({ preferHistoryBack: true });
            }}
            onShowToast={showToast}
            onBuyNow={(prod, pkg, qty) => {
              if (!currentUser) {
                openAuthModalFromProduct({
                  product: prod,
                  packageId: pkg?.id || null,
                  triggerSlot: 'desktop-buy',
                });
              } else {
                setProductRestoreFocusReq(null);
                setSelectedProduct(null);
                setSelectedPackageIdParam(null);
                setSelectedProductDescExpanded(false);
                clearProductModalUrlParam();
                setCheckoutProduct(prod);
                setCheckoutPackage(pkg || null);
                setCheckoutQuantity(qty || 1);
              }
            }}
          />
        </Suspense>
      )}

      {similarSourceProduct && (
        <Suspense fallback={null}>
          <SimilarProductsModal
            sourceProduct={similarSourceProduct}
            onClose={() => setSimilarSourceProduct(null)}
            onSelectProduct={(prod: StoreProduct) => {
              const replacingOpenProduct = Boolean(selectedProduct);
              setSimilarSourceProduct(null);
              setProductRestoreFocusReq(null);
              setSelectedProductDescExpanded(false);
              setSelectedPackageIdParam(null);
              setSelectedProduct(prod);
              pushProductModalHistory(prod.id, { replace: replacingOpenProduct });
            }}
            onExploreCategory={(prod: StoreProduct) => {
              const targetCategory = String(prod.category || prod.game_slug || 'all').trim() || 'all';
              setSimilarSourceProduct(null);
              setSelectedProduct(null);
              setSelectedPackageIdParam(null);
              setSelectedProductDescExpanded(false);
              clearProductModalUrlParam();
              setStoreCategoryFilter(targetCategory);
              handleSelectMallView('store', { storeCategory: targetCategory });
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {checkoutProduct && (
        <Suspense fallback={null}>
          <ProductCheckoutModal
            product={checkoutProduct}
            selectedPackage={checkoutPackage}
            initialQuantity={checkoutQuantity}
            currentUser={currentUser}
            onUpdateUser={handleUpdateUser}
            onOpenAuth={openAuthModalStandalone}
            onOpenWallet={openWalletSafe}
            onClose={() => {
              setCheckoutProduct(null);
              setCheckoutPackage(null);
              clearProductModalUrlParam();
            }}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <SubmitCodeModal
          isOpen={isSubmitModalOpen}
          onClose={() => setIsSubmitModalOpen(false)}
          games={allGamesList}
          onSuccess={(_slug, code) => {
            showToast(t('toast.submitCodeSuccessTitle'), t('toast.submitCodeSuccessDesc', { code }), 'success');
            const freshGames = dataService.getGames();
            if (freshGames && freshGames.length > 0) setAllGamesList(freshGames);
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <BookmarkDrawer
          isOpen={isBookmarkDrawerOpen}
          onClose={() => setIsBookmarkDrawerOpen(false)}
          bookmarkedGames={bookmarkedGamesList}
          onRemoveBookmark={(id) => handleToggleBookmark(id)}
          onSelectGame={(game) => {
            setIsBookmarkDrawerOpen(false);
            handleFilterStoreByGame(game.slug || game.id);
          }}
          onClearAll={handleClearAllBookmarks}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AllUpcomingGamesModal
          isOpen={isAllUpcomingModalOpen}
          onClose={() => {
            setIsAllUpcomingModalOpen(false);
            setSelectedUpcomingSlug(null);
          }}
          upcomingGames={upcomingGames}
          bookmarkedSlugs={bookmarks}
          onToggleBookmark={handleToggleBookmark}
          onShowToast={showToast}
          initialSelectedSlug={selectedUpcomingSlug}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CodePlaygroundModal
          isOpen={isPlaygroundModalOpen}
          onClose={() => setIsPlaygroundModalOpen(false)}
          games={allGamesList}
          onSelectGame={(game) => {
            setIsPlaygroundModalOpen(false);
            handleFilterStoreByGame(game.slug || game.id);
          }}
          onShowToast={showToast}
        />
      </Suspense>

      <Suspense fallback={null}>
        <GrowthCenterModal
          isOpen={isGrowthCenterOpen}
          onClose={() => setIsGrowthCenterOpen(false)}
          currentUser={currentUser}
          onOpenAuth={openAuthModalStandalone}
          onOpenWallet={openWalletSafe}
          onShowToast={showToast}
          initialTab={growthInitialTab}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={handleAuthModalClose}
          onSuccess={handleAuthModalSuccess}
          onShowToast={showToast}
        />
      </Suspense>

      <Suspense fallback={null}>
        <UserWalletModal
          isOpen={isWalletModalOpen && platformWalletEnabled}
          onClose={() => setIsWalletModalOpen(false)}
          user={currentUser}
          onUpdateUser={handleUpdateUser}
          onShowToast={showToast}
          onOpenAuth={openAuthModalStandalone}
        />
      </Suspense>

      <Suspense fallback={null}>
        <MyReceivedCodesModal
          isOpen={isReceivedCodesOpen}
          initialTab={receivedCodesInitialTab}
          onClose={() => setIsReceivedCodesOpen(false)}
          onShowToast={showToast}
          onNavigateToMissions={() => {
            setIsReceivedCodesOpen(false);
            handleSelectMallView('missions');
          }}
          onOpenAuth={() => {
            setIsReceivedCodesOpen(false);
            openAuthModalStandalone();
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <UserProfileModal
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
          initialTab={profileInitialTab}
          onOpenAuth={() => {
            setIsProfileModalOpen(false);
            openAuthModalStandalone();
          }}
          currentUser={currentUser}
          onUpdateUser={handleUpdateUser}
          onOpenWallet={openWalletSafe}
          onOpenReceivedCodes={handleOpenReceivedCodes}
          onNavigateToSellerCenter={() => {
            setIsProfileModalOpen(false);
            window.open(withLangPrefix('/seller', language === 'vi' ? 'vi' : 'en'), '_blank', 'noopener,noreferrer');
          }}
          onLogout={handleLogout}
          onShowToast={showToast}
          isDarkMode={isDarkMode}
          onToggleTheme={handleToggleTheme}
        />
      </Suspense>

      {isCartOpen && (
        <Suspense fallback={null}>
          <CartDrawerModal
            isOpen={isCartOpen}
            onClose={() => {
              setIsCartOpen(false);
              const cleanPath = stripLangPrefix(window.location.pathname).toLowerCase();
              if (cleanPath === '/gio-hang' || cleanPath === '/cart') {
                window.history.pushState(null, '', withLangPrefix('/', language));
              }
            }}
            currentUser={currentUser}
            onOpenLogin={() => {
              setIsCartOpen(false);
              setIsAuthModalOpen(true);
            }}
            onOpenWallet={() => {
              setIsCartOpen(false);
              openWalletSafe();
            }}
            onOpenReceivedCodes={(initialTab) => {
              setIsCartOpen(false);
              handleOpenReceivedCodes(initialTab);
            }}
            onNavigateStore={(slug) => {
              setIsCartOpen(false);
              handleSelectMallView('store-detail', { storeSlug: slug });
            }}
          />
        </Suspense>
      )}

      {isWishlistOpen && (
        <Suspense fallback={null}>
          <WishlistDrawerModal
            isOpen={isWishlistOpen}
            onClose={() => setIsWishlistOpen(false)}
            currentUser={currentUser}
            onOpenLogin={() => {
              setIsWishlistOpen(false);
              setIsAuthModalOpen(true);
            }}
            onOpenCart={() => {
              setIsWishlistOpen(false);
              setIsCartOpen(true);
            }}
            onNavigateDetail={(id, type) => {
              setIsWishlistOpen(false);
              if (type === 'game') {
                const game = allGamesList.find((g) => g.id === id || g.slug === id);
                if (game) handleFilterStoreByGame(game.slug || game.id);
              } else {
                handleSelectProductById(id);
              }
            }}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <DownloadAppModal
          isOpen={isDownloadModalOpen}
          onClose={() => setIsDownloadModalOpen(false)}
        />
      </Suspense>

      {/* Email Subscription & Notification Preferences Modal (2 Cột: Bảng 1 Code Mới & Chia Sẻ, Bảng 2 Đăng Ký) */}
      {isEmailModalOpen && (
        <Suspense fallback={null}>
          <EmailSubscriptionModal
            isOpen={isEmailModalOpen}
            onClose={() => setIsEmailModalOpen(false)}
            currentUser={currentUser}
            bookmarks={bookmarks}
            bookmarkedGames={bookmarkedGamesList}
            upcomingGames={upcomingGames}
            onToggleBookmark={(slug) => handleToggleBookmark(slug)}
            onSelectGame={(game) => {
              setIsEmailModalOpen(false);
              handleFilterStoreByGame(game.slug || game.id);
            }}
            onShowToast={showToast}
          />
        </Suspense>
      )}

      {/* Social Proof Marketing Notifications Toast (Customer Web tabs) */}
      {isFloatingEnabled && (
        <Suspense fallback={null}>
          <MarketingNotificationToast
            onSelectGameSlug={(slug) => handleFilterStoreByGame(slug)}
            onSelectProduct={handleSelectProductById}
            onSelectUtility={(utilityId) => {
              handleSelectMallView('utilities', { utilityId });
              window.location.hash = `#utility=${utilityId}`;
            }}
            onSelectGiveaway={(giveawayId) => {
              handleSelectMallView('giveaways', { giveawayId });
              window.location.hash = `#gw=${giveawayId}`;
            }}
            onOpenWallet={openWalletSafe}
            onExploreClick={handleExploreOrSubmitSearch}
          />

          {/* Floating Announcement: restricted strictly to home / (never blocking /store or sub-routes) */}
          {currentTab === 'mall' && mallSubView === 'home' && (
            <FloatingAnnouncement onNavigateTab={(tab) => handleSelectMallView(mapLegacyTabToMallSubView(tab))} />
          )}
        </Suspense>
      )}

      {/* Shopee-style Quick Chat Floating Widget (ẩn khi đang ở trang /messages hoặc portal khác, dùng chung unreadCount từ App) */}
      {currentTab === 'mall' && mallSubView !== 'messages' && (
        <Suspense fallback={null}>
          <QuickChatWidget
            currentUser={currentUser}
            unreadCount={unreadMessagesCount}
            isOpen={isQuickChatOpen}
            pendingIntent={pendingQuickChatIntent}
            onSetOpen={setIsQuickChatOpen}
            onClearIntent={() => setPendingQuickChatIntent(null)}
            onOpenAuth={openAuthModalStandalone}
            onExpandFullPage={(convId?: string | null) => {
              if (convId) {
                setInitialMessageIntent({ conversationId: convId });
              }
              handleSelectMallView('messages');
            }}
            onNavigateStore={(slug: string) => handleSelectMallView('store-detail', { storeSlug: slug })}
            onNavigateProduct={(productId: string) => {
              setIsQuickChatOpen(false);
              handleSelectProductById(productId);
            }}
            onRefreshUnread={refreshUnreadMessages}
          />
        </Suspense>
      )}

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} maxVisible={3} />
    </div>
  );
};
