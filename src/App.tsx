import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import {
  createAuthReturnController,
  type ProductAuthTriggerSlot,
  type ProductRestoreFocusRequest,
} from './utils/authReturnContext';
import { CyberLoader } from './components/CyberLoader';
import { ToastContainer, type ToastMessage } from './components/Toast';
import { LanguageSeoHead } from './components/seo/LanguageSeoHead';
import { detectExplicitLanguageFromUrl, useLanguage } from './context/LanguageContext';
import { DEFAULT_LANGUAGE } from './i18n/config';
import { useBrand } from './context/BrandContext';
import { getActivePlatformWalletEnabled } from './utils/brandRuntime';
import { registerStorefrontWebMcp } from './utils/webMcpRegistration';
import { homepageSectionsService } from './services/homepageSectionsService';
import type { MallSubView } from './components/mall/UniversalMallView';
import {
  canonicalizeExtraLangPortalUrl,
  isExtraLangAdminPathname,
  isSellerPortalPathname,
} from './components/seller/sellerPortalTheme';
import { broadcastCrossTabEvent } from './utils/crossTabSync';
import {
  applyStorefrontThemeToDocument,
  readStorefrontThemePreference,
  subscribeStorefrontThemeChanges,
} from './utils/storefrontTheme';
import { QuickChatIntent, useChatNotificationSettings, useUnreadSummaryPolling } from './hooks/useAdaptiveMessaging';
import { useModalEscape } from './hooks/useModalEscape';
import { fetchShopRiskBatches, getCachedShopRisk, prefetchShopRisk } from './hooks/useShopRiskCheck';
import { useAppDataBootstrap } from './hooks/useAppDataBootstrap';
import { useAppShareAndBookmarks } from './hooks/useAppShareAndBookmarks';
import {
  AppSecondaryModals,
  SellerPortalSecondaryModals,
  type ReceivedCodesTab,
} from './components/app/AppSecondaryModals';
import {
  clearProductModalHistoryUrl,
  extractGameFromUrl,
  extractGiveawayFromUrl,
  extractMissionIdFromUrl,
  extractNewsSlugFromUrl,
  extractProductFromUrl,
  extractStoreSlugFromUrl,
  extractUtilityFromUrl,
  fetchPublicProductById,
  findStoreProductByQuery,
  pushProductModalHistoryUrl,
  resolveMallSeoTitle,
  resolvePathForMallSubView,
  stripLangPrefix,
  syncDocumentTitleAndUrl,
  waitBounded,
  withLangPrefix,
  type SharePayload,
} from './utils/appRoutingHelpers';
import { dataService } from './services/dataService';
import type {
  GameItem,
  StoreProduct,
  UserProfile,
  ProductPackageVariant,
  UpcomingGame,
} from './types/game';
import { groupStoreProductsByGame, getProductPackages } from './utils/productPackageUtils';

// Core Code-Split Views & Primary Commerce Modals
const AdminApp = lazyWithRetry(() => import('./admin/AdminApp'));
const SellerPortalApp = lazyWithRetry(() => import('./components/seller/SellerPortalApp'));
const UniversalMallView = lazyWithRetry(() =>
  import('./components/mall/UniversalMallView').then((m) => ({ default: m.UniversalMallView }))
);
const ProductDetailModal = lazyWithRetry(() =>
  import('./components/ProductDetailModal').then((m) => ({ default: m.ProductDetailModal }))
);
const SimilarProductsModal = lazyWithRetry(() =>
  import('./components/mall/SimilarProductsModal').then((m) => ({ default: m.SimilarProductsModal }))
);
const ProductCheckoutModal = lazyWithRetry(() =>
  import('./components/ProductCheckoutModal').then((m) => ({ default: m.ProductCheckoutModal }))
);

// Admin & Seller Portal only support EN/VI: normalize /{zh,lo,th,ru}/admin|seller* early
canonicalizeExtraLangPortalUrl();

export type { SharePayload };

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

export const App: React.FC = () => {
  const { language, syncLanguageFromUrl, localeRenderNonce, isLocaleReady, t } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const syncLanguageFromUrlRef = useRef(syncLanguageFromUrl);
  syncLanguageFromUrlRef.current = syncLanguageFromUrl;
  const tRef = useRef(t);
  tRef.current = t;
  const popStateSeqRef = useRef(0);
  const pendingModalBackRef = useRef(false);
  const isEn = language === 'en';

  // Navigation Tab State (Dedicated Admin vs Dedicated Seller Portal vs Universal Mall Client Shell)
  const [currentTab, setCurrentTab] = useState<'admin' | 'seller' | 'mall'>(() => {
    if (typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const path = window.location.pathname.toLowerCase();

      const isAdminDomain = host.includes('admin-universal-mall') || host.startsWith('admin.');
      const isAdminPath =
        path.startsWith('/admin') ||
        path.startsWith('/en/admin') ||
        path.startsWith('/vi/admin') ||
        isExtraLangAdminPathname(path);
      canonicalizeExtraLangPortalUrl();
      // Check Seller Portal route BEFORE isAdminHash so /seller#/dashboard, /seller#/orders, /seller#/sepay never collide with AdminApp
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

  const [mallSubView, setMallSubView] = useState<MallSubView>(() =>
    typeof window !== 'undefined' ? resolveRouteToMallSubView(window.location.pathname, window.location.hash) : 'home'
  );
  const [storeCategoryFilter, setStoreCategoryFilter] = useState<string>('all');
  const [currentStoreSlug, setCurrentStoreSlug] = useState<string>(() =>
    typeof window !== 'undefined' ? extractStoreSlugFromUrl(window.location.pathname) : ''
  );
  const [initialNewsSlug, setInitialNewsSlug] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractNewsSlugFromUrl(window.location.pathname, window.location.hash) : null
  );
  const [initialGiveawayId, setInitialGiveawayId] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? extractGiveawayFromUrl(window.location.pathname, window.location.hash, window.location.search)
      : null
  );
  const [initialMissionId, setInitialMissionId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? extractMissionIdFromUrl(window.location.pathname, window.location.hash) : null
  );

  // Games list & CMS branding synced from dataService
  const [allGamesList, setAllGamesList] = useState<GameItem[]>([]);
  const [branding, setBranding] = useState(() => dataService.getWebsiteBranding());
  const [isFloatingEnabled, setIsFloatingEnabled] = useState(() =>
    homepageSectionsService.isSectionEnabled('floating_notification')
  );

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

  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);
  const [isReceivedCodesOpen, setIsReceivedCodesOpen] = useState(false);
  const [receivedCodesInitialTab, setReceivedCodesInitialTab] = useState<ReceivedCodesTab>('giveaways');
  const [isProfileModalOpen, setIsProfileModalOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = stripLangPrefix(window.location.pathname).toLowerCase();
    return p.startsWith('/account/ai-approvals') || p.startsWith('/tai-khoan/ai-approvals');
  });
  const [profileInitialTab] = useState<'profile' | 'security' | 'telegram' | 'missions' | 'ai_keys'>(() => {
    if (typeof window === 'undefined') return 'profile';
    const p = stripLangPrefix(window.location.pathname).toLowerCase();
    return p.startsWith('/account/ai-approvals') || p.startsWith('/tai-khoan/ai-approvals') ? 'ai_keys' : 'profile';
  });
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

  // Theme & Toasts (Unified locale-agnostic Light default via storefrontTheme SSOT; Admin owns pine_theme)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => readStorefrontThemePreference() === 'dark');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const showToast = useCallback(
    (title: string, message?: string, type: 'success' | 'error' | 'info' = 'success') => {
      const id = `${Date.now()}-${Math.random()}`;
      setToasts((prev) => [...prev, { id, title, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3500);
    },
    []
  );

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  };

  const openAuthModalStandalone = useCallback(() => {
    authReturnControllerRef.current.clearForHeaderOrExternal();
    setProductRestoreFocusReq(null);
    setIsAuthModalOpen(true);
  }, []);

  const openAuthModalFromProduct = useCallback(
    (ctx?: { product: StoreProduct; packageId: string | null; triggerSlot: ProductAuthTriggerSlot; descExpanded?: boolean }) => {
      if (ctx?.product) {
        authReturnControllerRef.current.captureFromProduct({
          product: ctx.product,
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

  const handleCloseCartDrawer = useCallback(() => {
    setIsCartOpen(false);
    if (typeof window !== 'undefined') {
      const cleanPath = stripLangPrefix(window.location.pathname).toLowerCase();
      if (cleanPath === '/gio-hang' || cleanPath === '/cart') {
        window.history.pushState(null, '', withLangPrefix('/', language));
      }
    }
  }, [language]);

  // Centralized LIFO Escape fallbacks ONLY for modals/drawers that do NOT self-register Escape handling.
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

  const handleOpenReceivedCodes = useCallback((tab: ReceivedCodesTab = 'giveaways') => {
    setReceivedCodesInitialTab(tab);
    setIsReceivedCodesOpen(true);
  }, []);

  // Initialize & synchronize Storefront Theme across tabs & same-tab controls (Admin owns pine_theme; Seller owns allow_dark_mode gate)
  useEffect(() => {
    if (currentTab === 'mall') {
      registerStorefrontWebMcp();
    }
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
    if (usr && options?.broadcast === true) {
      const bal = Number((usr as any).balance ?? usr.wallet_balance ?? 0);
      broadcastCrossTabEvent('WALLET_UPDATED', { balance: bal });
    }
  }, []);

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

  const parseInitialRoute = useCallback(async () => {
    const hash = window.location.hash;
    const hashLower = hash.toLowerCase();
    const host = window.location.hostname;
    const search = window.location.search;

    if (host.includes('admin-universal-mall') || host.startsWith('admin.')) {
      setCurrentTab('admin');
      return;
    }

    const currentPath = window.location.pathname.toLowerCase();
    if (isSellerPortalPathname(currentPath)) {
      setCurrentTab('seller');
      return;
    }

    const isAdminHash = ADMIN_HASH_PREFIXES.some((p) => hashLower.startsWith(p));
    if (
      isAdminHash ||
      currentPath.startsWith('/admin') ||
      currentPath.startsWith('/en/admin') ||
      currentPath.startsWith('/vi/admin') ||
      isExtraLangAdminPathname(currentPath)
    ) {
      setCurrentTab('admin');
      return;
    }

    const pkgIdParam = extractProductFromUrl(search, hash);
    const gwId = extractGiveawayFromUrl(window.location.pathname, hash, search, { includePath: false });
    const utilityId = extractUtilityFromUrl(search, hash);

    if (pkgIdParam) {
      setCurrentTab('mall');
      setMallSubView('store');
      const storeProducts = dataService.getStoreProducts();
      const found = findStoreProductByQuery(storeProducts, pkgIdParam);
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
      }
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
        const matchedRemotePkg = remotePkgs.find((pkg) => pkg.id.toLowerCase() === pkgIdParam.toLowerCase());
        setSelectedProduct(remoteProd);
        setSelectedPackageIdParam(matchedRemotePkg ? matchedRemotePkg.id : null);
        return;
      }
      showToast(tRef.current('messaging.productUnavailableTitle'), tRef.current('messaging.productUnavailableDesc'), 'info');
      return;
    }
    if (utilityId) {
      setCurrentTab('mall');
      setMallSubView('utilities');
      setSelectedUtilityId(utilityId);
      return;
    }
    if (gwId) {
      setCurrentTab('mall');
      setMallSubView('giveaways');
      setInitialGiveawayId(gwId);
      return;
    }
    if (extractGameFromUrl(search, hash)) {
      window.history.replaceState(null, '', withLangPrefix('/', language));
      setCurrentTab('mall');
      setMallSubView('home');
      return;
    }

    const rawPathname = window.location.pathname;
    const cleanPathname = stripLangPrefix(rawPathname);
    const cleanPathLower = cleanPathname.toLowerCase();
    const resolvedSub = resolveRouteToMallSubView(rawPathname, hashLower);
    const isRootOrCart =
      cleanPathLower === '/' || cleanPathLower === '' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart';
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
      const nSlug = extractNewsSlugFromUrl(rawPathname, hash);
      if (nSlug) setInitialNewsSlug(nSlug);
    } else if (resolvedSub === 'giveaways') {
      const pGwId = extractGiveawayFromUrl(rawPathname, hash, search);
      if (pGwId) setInitialGiveawayId(pGwId);
    } else if (resolvedSub === 'missions') {
      const mId = extractMissionIdFromUrl(rawPathname, hash);
      if (mId) setInitialMissionId(mId);
    } else if (resolvedSub === 'store-detail') {
      const sSlug = extractStoreSlugFromUrl(rawPathname);
      if (sSlug) setCurrentStoreSlug(sSlug);
    }
  }, [language, showToast]);

  useAppDataBootstrap({
    currentUser,
    language,
    onResolveInitialRoute: parseInitialRoute,
    onUpdateUser: handleUpdateUser,
    onSetCurrentUser: setCurrentUser,
    onSetBranding: setBranding,
    onSetAllGamesList: setAllGamesList,
    onSetBookmarks: setBookmarks,
    onSetUpcomingGames: setUpcomingGames,
    onSetBookmarkedGamesList: setBookmarkedGamesList,
    onSetIsFloatingEnabled: setIsFloatingEnabled,
    onSetIsInitialLoadDone: setIsInitialLoadDone,
    onSetIsAuthModalOpen: setIsAuthModalOpen,
    onSetPendingQuickChatIntent: setPendingQuickChatIntent,
    onSetIsQuickChatOpen: setIsQuickChatOpen,
    onSetInitialMessageIntent: setInitialMessageIntent,
    onSetCurrentTab: setCurrentTab,
    onSetMallSubView: setMallSubView,
    showToast,
    t,
  });

  const {
    handleToggleBookmark,
    handleClearAllBookmarks,
    handleOpenShareGiveaway,
    handleOpenShareProduct,
    handleOpenShareUtility,
    handleToggleTheme,
    handleLogout,
  } = useAppShareAndBookmarks({
    allGamesList,
    setBookmarks,
    setSharePayload,
    isDarkMode,
    setIsDarkMode,
    setCurrentUser,
    showToast,
    t,
    language,
  });

  const handleMallToast = useCallback(
    (titleOrMsg: string, secondArg?: string, thirdArg?: 'success' | 'error' | 'info' | 'warning') => {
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

  const pushProductModalHistory = useCallback((prodId: string, opts?: { replace?: boolean }) => {
    pushProductModalHistoryUrl(prodId, pendingModalBackRef, opts);
  }, []);

  const clearProductModalUrlParam = useCallback((options?: { preferHistoryBack?: boolean }) => {
    clearProductModalHistoryUrl(pendingModalBackRef, options);
  }, []);

  const getPathForMallSubView = useCallback(
    (sub: MallSubView, storeSlugOverride?: string): string =>
      resolvePathForMallSubView(sub, language, currentStoreSlug, storeSlugOverride),
    [currentStoreSlug, language]
  );

  const handleSelectMallView = useCallback(
    (
      sub: MallSubView,
      extra?: {
        storeSlug?: string;
        storeCategory?: string;
        newsSlug?: string | null;
        utilityId?: string | null;
        giveawayId?: string | null;
        missionId?: string | null;
        hash?: string;
      }
    ) => {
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
    },
    [getPathForMallSubView, language]
  );

  const handleFilterStoreByGame = useCallback(
    (slug: string) => {
      popStateSeqRef.current += 1;
      setStoreCategoryFilter(slug || 'all');
      setCurrentTab('mall');
      setMallSubView('store');
      const targetPath = withLangPrefix('/store', language);
      if (window.location.pathname !== targetPath || window.location.hash) {
        window.history.pushState(null, '', targetPath);
      }
    },
    [language]
  );

  // Sync Dynamic Document Title & Clean URL bar (Preserves equivalent VI <-> EN route on language switch)
  useEffect(() => {
    if (currentTab === 'admin' || currentTab === 'seller') return;
    if (!isInitialLoadDone || !isLocaleReady) return;

    syncDocumentTitleAndUrl({
      mallSubView,
      language,
      currentStoreSlug,
      t,
      getPathForMallSubView,
      policyBrowserTitles: {
        privacy: t('privacyPage.browserTitle'),
        'seller-rules': t('sellerRulesPage.browserTitle'),
        support: t('supportCenterPage.browserTitle'),
      },
    });
  }, [currentTab, mallSubView, currentStoreSlug, isInitialLoadDone, isLocaleReady, language, getPathForMallSubView, t]);

  // Handle browser popstate and hashchange navigation (Back / Forward buttons & anchors)
  useEffect(() => {
    const handlePopState = () => {
      const popSeq = ++popStateSeqRef.current;
      pendingModalBackRef.current = false;
      syncLanguageFromUrlRef.current();
      const rawPath = window.location.pathname;
      const path = rawPath.toLowerCase();
      const cleanPath = stripLangPrefix(rawPath);
      const cleanPathLower = cleanPath.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const host = window.location.hostname.toLowerCase();
      const popLang = detectExplicitLanguageFromUrl(rawPath, window.location.search) || DEFAULT_LANGUAGE;

      setCheckoutProduct(null);
      setCheckoutPackage(null);
      setSimilarSourceProduct(null);

      const isAdminDomain = host.includes('admin-universal-mall') || host.startsWith('admin.');
      const isAdminPath =
        path.startsWith('/admin') ||
        path.startsWith('/en/admin') ||
        path.startsWith('/vi/admin') ||
        isExtraLangAdminPathname(path);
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

      const resolvedSub = resolveRouteToMallSubView(rawPath, hash);
      const isRootOrCart =
        cleanPathLower === '/' || cleanPathLower === '' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart';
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

      const popGame = extractGameFromUrl(window.location.search, window.location.hash);
      const popPkg = extractProductFromUrl(window.location.search, window.location.hash);

      if (resolvedSub === 'news') {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        const nSlug =
          cleanPathLower.startsWith('/news/') || cleanPathLower.startsWith('/tin-tuc/')
            ? cleanPath.replace(/^\/(?:news|tin-tuc)\//i, '').replace(/\/$/, '').trim()
            : null;
        setInitialNewsSlug(nSlug || null);
      } else if (resolvedSub === 'giveaways') {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        const popGwId = extractGiveawayFromUrl(rawPath, window.location.hash, window.location.search);
        if (popGwId) setInitialGiveawayId(popGwId);
      } else if ((resolvedSub === 'store' || resolvedSub === 'home' || resolvedSub === 'store-detail') && (popGame || popPkg)) {
        const storeProducts = dataService.getStoreProducts();
        const found = findStoreProductByQuery(storeProducts, popPkg, popGame, popLang);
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
        if (resolvedSub === 'store-detail') {
          const sSlug = extractStoreSlugFromUrl(rawPath);
          if (sSlug) setCurrentStoreSlug(sSlug);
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
  }, [showToast]);

  const handleExploreOrSubmitSearch = useCallback(() => {
    handleSelectMallView('home');
    setTimeout(() => {
      const target = document.getElementById('shopee-products-grid');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
      }
    }, 100);
  }, [handleSelectMallView]);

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

  // Dynamically update favicon & home browser tab title from branding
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

  const handleSelectProductById = useCallback(
    async (productId: string) => {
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
    },
    [pushProductModalHistory, showToast, t]
  );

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
          <SellerPortalSecondaryModals
            isAuthModalOpen={isAuthModalOpen}
            onCloseAuth={() => setIsAuthModalOpen(false)}
            isWalletModalOpen={isWalletModalOpen}
            platformWalletEnabled={platformWalletEnabled}
            onCloseWallet={() => setIsWalletModalOpen(false)}
            onOpenAuth={() => setIsAuthModalOpen(true)}
            currentUser={currentUser}
            onUpdateUser={handleUpdateUser}
            showToast={showToast}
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
            if (host.includes('admin-universal-mall') || host.startsWith('admin.')) {
              const target = isVi ? 'https://universal-mall-shop.pages.dev/vi/' : 'https://universal-mall-shop.pages.dev/';
              const newWin = window.open(target, '_blank');
              if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
                window.location.href = target;
              }
              return;
            }
            const targetPath = isVi ? '/vi/' : '/';
            const curPath = window.location.pathname.toLowerCase();
            if (curPath.startsWith('/admin') || curPath.startsWith('/en/admin') || curPath.startsWith('/vi/admin')) {
              window.location.href = targetPath;
            } else {
              handleSelectMallView('store');
            }
          }}
        />
      </React.Suspense>
    );
  }

  const activeSeoTitle = resolveMallSeoTitle(mallSubView, t);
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
      {/* Dynamic Background Wallpaper Container */}
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div className="absolute inset-0 bg-background" />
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
        {isDarkMode && (
          <div className="wallpaper-glow absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-7xl h-96 bg-primary/15 rounded-full blur-3xl pointer-events-none dark:block hidden" />
        )}
      </div>

      {/* Main App Content (z-auto so shopee-sticky-header z-[70] participates in root stacking context) */}
      <div className={`relative flex-1 flex flex-col w-full max-w-full ${isMessagesAppShell ? 'min-h-0 overflow-hidden' : ''}`}>
        <LanguageSeoHead
          title={finalSeoTitle}
          description={mallSubView === 'deal-hunter' ? t('dealHunter.seoDesc') : t('mall.pageTitles.homeMetaDesc')}
        />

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
              onSelectProduct={(prod: StoreProduct) => {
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
              onDirectCheckout={(prod: StoreProduct, pkg?: ProductPackageVariant | null) => {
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
              onOpenReceivedCodes={(initialTab = 'marketplace') => handleOpenReceivedCodes(initialTab as ReceivedCodesTab)}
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

      {/* Primary Product Commerce Modals (Isolated Suspense boundaries) */}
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
            onBuyNow={(prod: StoreProduct, pkg?: ProductPackageVariant | null, qty?: number) => {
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

      <AppSecondaryModals
        currentTab={currentTab}
        mallSubView={mallSubView}
        currentUser={currentUser}
        allGamesList={allGamesList}
        onSetAllGamesList={setAllGamesList}
        bookmarks={bookmarks}
        bookmarkedGamesList={bookmarkedGamesList}
        upcomingGames={upcomingGames}
        platformWalletEnabled={platformWalletEnabled}
        isDarkMode={isDarkMode}
        isFloatingEnabled={isFloatingEnabled}
        unreadMessagesCount={unreadMessagesCount}
        sharePayload={sharePayload}
        onCloseShareModal={() => setSharePayload(null)}
        isSubmitModalOpen={isSubmitModalOpen}
        onCloseSubmitModal={() => setIsSubmitModalOpen(false)}
        isBookmarkDrawerOpen={isBookmarkDrawerOpen}
        onCloseBookmarkDrawer={() => setIsBookmarkDrawerOpen(false)}
        isAllUpcomingModalOpen={isAllUpcomingModalOpen}
        onCloseAllUpcomingModal={() => {
          setIsAllUpcomingModalOpen(false);
          setSelectedUpcomingSlug(null);
        }}
        selectedUpcomingSlug={selectedUpcomingSlug}
        isPlaygroundModalOpen={isPlaygroundModalOpen}
        onClosePlaygroundModal={() => setIsPlaygroundModalOpen(false)}
        isGrowthCenterOpen={isGrowthCenterOpen}
        onCloseGrowthCenter={() => setIsGrowthCenterOpen(false)}
        growthInitialTab={growthInitialTab}
        isAuthModalOpen={isAuthModalOpen}
        onCloseAuthModal={handleAuthModalClose}
        onAuthModalSuccess={handleAuthModalSuccess}
        onOpenAuthStandalone={openAuthModalStandalone}
        onOpenAuthFromDrawer={() => setIsAuthModalOpen(true)}
        isWalletModalOpen={isWalletModalOpen}
        onCloseWalletModal={() => setIsWalletModalOpen(false)}
        onOpenWalletSafe={openWalletSafe}
        isReceivedCodesOpen={isReceivedCodesOpen}
        receivedCodesInitialTab={receivedCodesInitialTab}
        onCloseReceivedCodes={() => setIsReceivedCodesOpen(false)}
        onOpenReceivedCodes={handleOpenReceivedCodes}
        isProfileModalOpen={isProfileModalOpen}
        profileInitialTab={profileInitialTab}
        onCloseProfileModal={() => setIsProfileModalOpen(false)}
        isCartOpen={isCartOpen}
        onSetCartOpen={setIsCartOpen}
        onCloseCartDrawer={handleCloseCartDrawer}
        onOpenCartDrawer={() => setIsCartOpen(true)}
        isWishlistOpen={isWishlistOpen}
        onCloseWishlistDrawer={() => setIsWishlistOpen(false)}
        isDownloadModalOpen={isDownloadModalOpen}
        onCloseDownloadModal={() => setIsDownloadModalOpen(false)}
        isEmailModalOpen={isEmailModalOpen}
        onCloseEmailModal={() => setIsEmailModalOpen(false)}
        isQuickChatOpen={isQuickChatOpen}
        pendingQuickChatIntent={pendingQuickChatIntent}
        onSetQuickChatOpen={setIsQuickChatOpen}
        onClearPendingQuickChatIntent={() => setPendingQuickChatIntent(null)}
        onSetInitialMessageIntent={setInitialMessageIntent}
        onRefreshUnreadMessages={refreshUnreadMessages}
        onUpdateUser={handleUpdateUser}
        onShowToast={showToast}
        onToggleBookmark={handleToggleBookmark}
        onClearAllBookmarks={handleClearAllBookmarks}
        onToggleTheme={handleToggleTheme}
        onLogout={handleLogout}
        onFilterStoreByGame={handleFilterStoreByGame}
        onSelectProductById={handleSelectProductById}
        onExploreOrSubmitSearch={handleExploreOrSubmitSearch}
        onSelectMallView={handleSelectMallView}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} maxVisible={3} />
    </div>
  );
};
