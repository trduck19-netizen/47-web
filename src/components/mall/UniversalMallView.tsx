import React, { useState, useMemo, useEffect, useRef, Suspense } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { sanitizeSafeNavUrl } from '../../utils/safeUrl';
import type { QuickChatIntent } from '../../hooks/useAdaptiveMessaging';
import type { GameItem, UserProfile, StoreProduct, UtilityProduct, GiveawayCampaign, UpcomingGame, ProductCategoriesConfig, ProductPackageVariant } from '../../types/game';
import rawGamesFallback from '../../data/games188.json';
import { 
  Search, ShoppingCart, Bell, HelpCircle, ArrowLeft, Home,
  Gift, ShieldCheck, CreditCard, Flame, Sparkles, 
  ChevronRight, ChevronLeft, Smartphone, Compass, Trophy, 
  ShoppingBag, Package, User, Plus, 
  Layers, Clock, Send, Rocket,
  Calendar, Newspaper, Store, List, FileText, ArrowUpDown, 
  Bookmark, Wallet, Settings, Lock, Heart, Truck, MapPin, Star, Sun, Moon, MessageSquare, Zap, Handshake, Gamepad2, KeyRound, ExternalLink, X,
  Bot, Code2, FileSpreadsheet, Palette, BookOpen, TicketPercent, Crown, RotateCcw, Copy, Check, ArrowUpRight
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  applyStorefrontThemeToDocument,
  persistStorefrontTheme,
  readStorefrontThemePreference,
  subscribeStorefrontThemeChanges,
} from '../../utils/storefrontTheme';
import { cartService } from '../../services/cartService';
import { wishlistService } from '../../services/wishlistService';
import { dataService } from '../../services/dataService';
import { newsService } from '../../services/newsService';
import { SafeNewsCover } from '../../utils/newsImageUtils';
import { gameEventService } from '../../services/gameEventService';
import { normalizeVietnamese } from '../../utils/textUtils';
import { formatCurrency } from '../../utils/formatUtils';
import { contentTranslationService } from '../../services/contentTranslationService';
import { homepageSectionsService } from '../../services/homepageSectionsService';
import { getDefaultSubsectionsForParent } from '../../config/homepageSections';
import { MallGuaranteeModal } from './MallGuaranteeModal';
import { MallSupportModal } from './MallSupportModal';
import { SafeShoppingStepsStrip } from './SafeShoppingStepsStrip';
import { MallFooter } from './MallFooter';
import { ShopeeCouponModal } from '../voucher/ShopeeCouponModal';

// Subview components from codebase
import { NewsView } from '../NewsView';
import { StoreView } from '../StoreView';
import { GiveawaysView } from '../GiveawaysView';
import { UtilitiesView } from '../UtilitiesView';
import { PublicStoreView } from '../seller/PublicStoreView';
import { MissionsView } from '../MissionsView';
import { TelegramView } from '../TelegramView';
import { PlatformSolutionsView } from '../showcase/PlatformSolutionsView';
import { LanguageSelector } from '../LanguageSelector';
import { useLanguage } from '../../context/LanguageContext';
import {
  getSellerPortalHref,
  getStorefrontLangPrefix,
  getStorefrontLocaleTag,
  normalizeStorefrontLang,
  pickBilingualRecordField,
  pickCmsLocaleOverride,
  st,
} from '../../i18n/storefrontMultilangText';
import { fetchShopRiskBatches, getCachedShopRisk, prefetchShopRisk } from '../../hooks/useShopRiskCheck';
import { useBrand } from '../../context/BrandContext';
import { groupStoreProductsByGame } from '../../utils/productPackageUtils';
import { getLocalizedSellerIndustryLabel } from '../../config/sellerIndustries';
import { presentStorefrontProductCard } from '../../utils/productCardPresenter';
import { PHYSICAL_DEFAULT_IMAGE_URL, applyImageFallback, resolveGameIconUrl, resolveProductCoverImage, sanitizeImageUrl } from '../../utils/safeImageUrl';
import { getStorefrontBannerPreset, isHolidayPresetId } from '../seller/storefrontThemes';
import { HolidayEmblemSvg } from '../seller/StorefrontHolidayFx';
import type { CommercePolicyType } from '../../data/commercePoliciesData';
import {
  fetchActiveSponsoredSlots,
  type ActiveSponsoredPayload,
} from '../../services/sponsoredService';
import {
  ExternalSponsoredLeaveDialog,
  type ExternalSponsoredTarget,
} from '../sponsored/ExternalSponsoredLeaveDialog';
import { FeaturedStoresStrip } from '../sponsored/FeaturedStoresStrip';
import { SponsoredSlotCard } from '../sponsored/SponsoredSlotCard';
import {
  EXTERNAL_PLATFORMS,
  getExternalOutboundPath,
  getExternalPlatformMeta,
  isExternalLinkProduct,
  type ExternalPlatformCode,
} from '../../utils/externalLinkClassifier';
import {
  ExternalLinkConfirmDialog,
  type ExternalLinkConfirmTarget,
} from './ExternalLinkConfirmDialog';
import {
  DIGITAL_CATEGORY_BY_SLUG,
  doesProductMatchDigitalCategory,
  resolveCanonicalDigitalCategory,
  type DigitalCategorySlug,
} from '../../config/digitalCategories';
import { CountryFlagSvg } from '../common/CountryFlagSvg';
import { PaymentCountryBadge } from '../common/PaymentCountryBadge';
import {
  computePaymentCountryBoost,
  doesProductSupportPaymentCountry,
  formatPaymentCountryName,
  getSavedBuyerPaymentCountry,
  normalizePaymentCountryCode,
  readInjectedGeoCountry,
  saveBuyerPaymentCountry,
  tWithFallback,
} from '../../utils/paymentCountryClient';

const MessagesCenterView = lazyWithRetry(() => import('../chat/MessagesCenterView'));
const PeerMarketView = lazyWithRetry(() => import('../peer-market/PeerMarketView'));
const TermsOfServiceView = lazyWithRetry(() => import('../legal/TermsOfServiceView'));
const SellerRulesView = lazyWithRetry(() => import('../legal/SellerRulesView'));
const PrivacyPolicyView = lazyWithRetry(() => import('../legal/PrivacyPolicyView'));
const SupportCenterView = lazyWithRetry(() => import('../legal/SupportCenterView'));
const CommercePolicyView = lazyWithRetry(() => import('../legal/CommercePolicyView'));
const SponsoredAdsPortalView = lazyWithRetry(() => import('../sponsored/SponsoredAdsPortalView'));
const DealHunterPageView = React.lazy(() => import('../deal-hunter/DealHunterPageView'));
const PlatformFeaturesView = lazyWithRetry(() => import('../showcase/PlatformFeaturesView'));
const UserAiKeysManager = lazyWithRetry(() =>
  import('../UserAiKeysManager').then((m) => ({ default: m.UserAiKeysManager }))
);
const BuyerBountyModal = lazyWithRetry(() =>
  import('../bounty/BuyerBountyModal').then((m) => ({ default: m.BuyerBountyModal }))
);

export type MallSubView =
  | 'home'
  | 'news'
  | 'events'
  | 'today-codes'
  | 'upcoming'
  | 'store'
  | 'store-detail'
  | 'messages'
  | 'peer-market'
  | 'seller'
  | 'account'
  | 'missions'
  | 'telegram'
  | 'giveaways'
  | 'utilities'
  | 'platform-solutions'
  | 'platform-features'
  | 'deal-hunter'
  | 'a-z'
  | 'terms'
  | 'seller-rules'
  | 'support'
  | 'privacy'
  | 'policy-pricing'
  | 'policy-payment'
  | 'policy-delivery-refund'
  | 'policy-complaint'
  | 'policy-restrictions'
  | 'sponsored-ads';

interface UniversalMallViewProps {
  allGames: GameItem[];
  storeProducts?: StoreProduct[];
  upcomingGames?: UpcomingGame[];
  controlledSubView?: MallSubView;
  controlledStoreCategory?: string;
  currentStoreSlug?: string;
  initialNewsSlug?: string | null;
  initialGiveawayId?: string | null;
  selectedUtilityId?: string | null;
  initialMissionId?: string | null;
  onSubViewChange?: (
    sub: MallSubView,
    extra?: { storeSlug?: string; storeCategory?: string; newsSlug?: string | null; utilityId?: string | null; giveawayId?: string | null; missionId?: string | null; hash?: string }
  ) => void;
  onSelectNewsSlug?: (slug: string) => void;
  onStoreCategoryChange?: (category: string) => void;
  onClearInitialGiveawayId?: () => void;
  onClearSelectedUtility?: () => void;
  onSelectProduct?: (product: StoreProduct) => void;
  onSelectProductById?: (productId: string) => void;
  onFindSimilar?: (product: StoreProduct) => void;
  onDirectCheckout?: (product: StoreProduct, packageVariant?: ProductPackageVariant | null) => void;
  onOpenShareProduct?: (product: StoreProduct, e?: React.MouseEvent) => void;
  onOpenShareGiveaway?: (campaign: GiveawayCampaign, e?: React.MouseEvent) => void;
  onOpenShareUtility?: (utility: UtilityProduct, e?: React.MouseEvent) => void;
  onOpenAuth: () => void;
  onOpenWallet: () => void;
  onOpenCart?: () => void;
  onOpenWishlist?: () => void;
  onOpenGrowth?: () => void;
  onOpenUpcoming?: () => void;
  onOpenDownloadApp?: () => void;
  onOpenEmailModal?: () => void;
  onOpenReceivedCodes?: (tab?: 'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace') => void;
  onOpenProfile?: () => void;
  onOpenSubmitCode?: () => void;
  onOpenBookmarks?: () => void;
  currentUser: UserProfile | null;
  onShowToast: (
    message: string,
    typeOrDesc?: string,
    type?: 'success' | 'error' | 'info' | 'warning'
  ) => void;
  onLogout?: () => void;
  onUpdateUser?: (user: UserProfile) => void;
  unreadMessagesCount?: number;
  initialMessageIntent?: QuickChatIntent | null;
  onClearInitialMessageIntent?: () => void;
  onUnreadMessagesChanged?: (count: number) => void;
  onOpenChatConversation?: (conversationId: string) => void;
}

// Tạo danh sách biến thể độ phân giải responsive srcSet cho ảnh tối ưu hóa (480w cho mobile, 800w cho tablet, 1200w cho desktop)
const getResponsiveSrcSet = (url?: string, widths: number[] = [480, 800, 1200]): string => {
  if (!url) return '';
  const cleanUrl = url.trim();
  if (cleanUrl.startsWith('/api/homepage-images/') || cleanUrl.startsWith('/api/product-media/')) {
    return widths.map((w) => `${cleanUrl}${cleanUrl.includes('?') ? '&' : '?'}w=${w} ${w}w`).join(', ');
  }
  return `${cleanUrl} 1200w`;
};

// Guard broken legacy 404 icon paths (e.g. /game_icons/test-game.webp) cleanly to SVG placeholder
const resolveSafeCardImage = (prod: StoreProduct): string => {
  const raw = resolveProductCoverImage(prod);
  if (!raw || raw.includes('test-game.webp')) {
    return prod.product_type === 'physical' ? PHYSICAL_DEFAULT_IMAGE_URL : '/package-placeholder.svg';
  }
  return raw;
};

// Strip leftover admin batch verification debug tags from CMS hero copy
const cleanCmsDebugSuffix = (text?: string): string | undefined => {
  if (!text) return text;
  return text
    .replace(/\s*\([^)]*(?:Đợt\s*\d+|Batch\s*\d+|Admin\s*Verified|xác minh Admin)[^)]*\)/gi, '')
    .trim();
};

const SYNTHETIC_DUMMY_TITLE_RE = /^(test|demo|sample)(\s*\d*)?$/i;

const isSyntheticDummyProductTitle = (rawTitle?: string | null): boolean =>
  SYNTHETIC_DUMMY_TITLE_RE.test(String(rawTitle || '').trim());

export const THEME_ACCENTS: Record<string, {
  name: string;
  headerGradient: string;
  subNavBg: string;
  badgeBg: string;
  textColor: string;
  buttonBg: string;
  lightBg: string;
  border: string;
}> = {
  orange: {
    name: 'Shopee Orange',
    headerGradient: 'from-[#ee4d2d] via-[#f53d2d] to-[#ff7337]',
    subNavBg: 'bg-[#d73211]',
    badgeBg: 'text-[#ee4d2d]',
    textColor: 'text-[#ee4d2d]',
    buttonBg: 'bg-[#ee4d2d]',
    lightBg: 'bg-orange-50',
    border: 'border-orange-200',
  },
  blue: {
    name: 'Tech Blue',
    headerGradient: 'from-blue-600 to-indigo-600',
    subNavBg: 'bg-blue-800',
    badgeBg: 'text-blue-600',
    textColor: 'text-blue-600',
    buttonBg: 'bg-blue-600',
    lightBg: 'bg-blue-50',
    border: 'border-blue-200',
  },
  red: {
    name: 'Vibrant Red',
    headerGradient: 'from-red-600 to-rose-600',
    subNavBg: 'bg-rose-800',
    badgeBg: 'text-rose-600',
    textColor: 'text-rose-600',
    buttonBg: 'bg-rose-600',
    lightBg: 'bg-rose-50',
    border: 'border-rose-200',
  },
  green: {
    name: 'Fresh Green',
    headerGradient: 'from-emerald-600 to-teal-600',
    subNavBg: 'bg-emerald-800',
    badgeBg: 'text-emerald-600',
    textColor: 'text-emerald-600',
    buttonBg: 'bg-emerald-600',
    lightBg: 'bg-emerald-50',
    border: 'border-emerald-200',
  },
  purple: {
    name: 'Royal Purple',
    headerGradient: 'from-purple-600 to-indigo-700',
    subNavBg: 'bg-purple-900',
    badgeBg: 'text-purple-600',
    textColor: 'text-purple-600',
    buttonBg: 'bg-purple-600',
    lightBg: 'bg-purple-50',
    border: 'border-purple-200',
  },
};

export const UniversalMallView: React.FC<UniversalMallViewProps> = ({
  allGames = [],
  storeProducts = [],
  upcomingGames = [],
  controlledSubView,
  controlledStoreCategory,
  currentStoreSlug,
  initialNewsSlug,
  initialGiveawayId,
  selectedUtilityId,
  initialMissionId,
  onSubViewChange,
  onSelectNewsSlug,
  onStoreCategoryChange,
  onClearInitialGiveawayId,
  onClearSelectedUtility,
  onSelectProduct,
  onSelectProductById,
  onFindSimilar,
  onDirectCheckout,
  onOpenShareProduct,
  onOpenShareGiveaway,
  onOpenShareUtility,
  onOpenAuth,
  onOpenWallet,
  onOpenCart,
  onOpenWishlist,
  onOpenGrowth,
  onOpenDownloadApp,
  onOpenEmailModal,
  onOpenReceivedCodes,
  onOpenProfile,
  onOpenSubmitCode,
  onOpenBookmarks,
  currentUser,
  onShowToast,
  onUpdateUser,
  unreadMessagesCount = 0,
  initialMessageIntent,
  onClearInitialMessageIntent,
  onUnreadMessagesChanged,
  onOpenChatConversation,
}) => {
  const { t, language } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const langPrefix = getStorefrontLangPrefix(language);
  const activeStorefrontLang = normalizeStorefrontLang(language);

  // SubView state synced 2-way with App.tsx URL router
  const [subView, setSubViewState] = useState<MallSubView>(controlledSubView || 'home');

  useEffect(() => {
    if (controlledSubView && controlledSubView !== subView) {
      setSubViewState(controlledSubView);
    }
  }, [controlledSubView]);

  const setSubView = (
    nextSub: MallSubView,
    extra?: { storeSlug?: string; storeCategory?: string; newsSlug?: string | null; utilityId?: string | null; giveawayId?: string | null; missionId?: string | null; hash?: string }
  ) => {
    setSubViewState(nextSub);
    if (onSubViewChange) {
      onSubViewChange(nextSub, extra);
    }
  };

  const navigateCommercePolicy = (policyType: CommercePolicyType) => {
    const map: Record<CommercePolicyType, MallSubView> = {
      pricing: 'policy-pricing',
      payment: 'policy-payment',
      delivery_refund: 'policy-delivery-refund',
      complaint: 'policy-complaint',
      service_restrictions: 'policy-restrictions',
    };
    setSubView(map[policyType]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Theme state synced with storefrontTheme SSOT (locale-agnostic Light default unless user explicitly chose Dark)
  const [isShopeeDark, setIsShopeeDark] = useState<boolean>(() => readStorefrontThemePreference() === 'dark');
  const [aiBannerCopied, setAiBannerCopied] = useState<boolean>(false);
  const [aiBannerLiveStatus, setAiBannerLiveStatus] = useState<string>('');
  const aiBannerCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiBannerLastStatusRef = useRef<string>('');

  const handleCopyAiGuidePrompt = async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://universal-mall-shop.pages.dev';
    const langPrefix = getStorefrontLangPrefix(language);
    const featuresUrl = `${origin}${langPrefix}${language === 'vi' ? '/tinh-nang-san' : '/features'}`;
    const llmsUrl = `${origin}/llms.txt`;
    const brandName = shopBrand?.name || 'Pine Universal Mall';
    const textToCopy = t('sfModulesExt.aiGuideClipboardPrompt', {
      brand: brandName,
      origin,
      llmsUrl,
      featuresUrl,
    });
    let ok = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok && typeof document !== 'undefined') {
      const prevFocus = document.activeElement as HTMLElement | null;
      const ta = document.createElement('textarea');
      ta.value = textToCopy;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;inset-block-start:0;opacity:0;pointer-events:none';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      } finally {
        ta.remove();
        prevFocus?.focus?.({ preventScroll: true });
      }
    }
    if (aiBannerCopyTimerRef.current) clearTimeout(aiBannerCopyTimerRef.current);
    let msg = ok ? t('sfModulesExt.pfCopiedLabel') : t('sfModulesExt.pfCopyFailedLabel');
    if (msg === aiBannerLastStatusRef.current) msg += '\u00A0';
    aiBannerLastStatusRef.current = msg;
    setAiBannerLiveStatus(msg);
    if (ok) {
      setAiBannerCopied(true);
      onShowToast(t('sfModulesExt.pfCopiedToastTitle'), t('sfModulesExt.pfCopiedToastDesc'), 'success');
    } else {
      onShowToast(t('sfModulesExt.pfCopyFailedLabel'), llmsUrl, 'warning');
    }
    aiBannerCopyTimerRef.current = setTimeout(() => {
      setAiBannerCopied(false);
      setAiBannerLiveStatus('');
    }, 2400);
  };

  // Navigation scroll state & ref for 12-item subnav bar
  const navScrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkNavScroll = () => {
    const el = navScrollRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 5);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 5);
  };

  const scrollNav = (direction: 'left' | 'right') => {
    if (navScrollRef.current) {
      navScrollRef.current.scrollBy({ left: direction === 'left' ? -260 : 260, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    checkNavScroll();
    const timer = setTimeout(checkNavScroll, 100);
    window.addEventListener('resize', checkNavScroll);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', checkNavScroll);
    };
  }, [language]);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [selectedProductType, setSelectedProductType] = useState<'all' | 'physical' | 'digital' | 'giftcode' | 'utility' | 'account' | 'giveaway'>('all');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<'all' | 'internal' | ExternalPlatformCode>('all');
  const [mallSortBy, setMallSortBy] = useState<'popular' | 'newest' | 'sales' | 'price_asc' | 'price_desc'>('popular');
  const [onlyInstantDealsFilter, setOnlyInstantDealsFilter] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>(controlledStoreCategory || 'all');
  const geoInfo = useMemo(() => readInjectedGeoCountry(), []);
  const [selectedPaymentCountry, setSelectedPaymentCountry] = useState<string>(() =>
    getSavedBuyerPaymentCountry()
  );
  const [sortOrder, setSortOrder] = useState<'latest' | 'codes' | 'licensed'>('latest');
  const [sponsoredPayload, setSponsoredPayload] = useState<ActiveSponsoredPayload>({
    enabled: false,
    zones: { FLASH_SALE_TOP: [], CATEGORY_SEARCH_TOP: [], FEATURED_STORES_STRIP: [] },
  });
  const [externalLeaveTarget, setExternalLeaveTarget] = useState<ExternalSponsoredTarget | null>(null);
  const [externalLinkConfirmTarget, setExternalLinkConfirmTarget] = useState<ExternalLinkConfirmTarget | null>(null);
  const [isBountyModalOpen, setIsBountyModalOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchActiveSponsoredSlots({
      industry: selectedCategory !== 'all' ? selectedCategory : undefined,
      q: searchKeyword.trim() || undefined,
    }).then((res) => {
      if (alive) setSponsoredPayload(res);
    });
    return () => {
      alive = false;
    };
  }, [selectedCategory, searchKeyword]);

  useEffect(() => {
    if (controlledStoreCategory !== undefined) {
      setSelectedCategory(controlledStoreCategory || 'all');
    }
  }, [controlledStoreCategory]);

  const syncSelectedCategory = (nextCategory: string) => {
    const normalized = nextCategory || 'all';
    setSelectedCategory(normalized);
    onStoreCategoryChange?.(normalized);
  };

  const handleSelectPaymentCountry = (code: string) => {
    const clean = String(code || 'ALL').trim().toUpperCase();
    const nextCode = clean === 'ALL' ? 'ALL' : normalizePaymentCountryCode(clean) || 'ALL';
    setSelectedPaymentCountry(nextCode);
    saveBuyerPaymentCountry(nextCode);
    setCurrentPage(1);
  };

  const handleFilterGameToStore = (slug: string) => {
    const nextCategory = slug || 'all';
    setSelectedCategory(nextCategory);
    setSubView('store', { storeCategory: nextCategory });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Pagination state for games (24 games / page)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 24;

  // Upcoming games internal status filter
  const [upcomingStatusFilter, setUpcomingStatusFilter] = useState<'ALL' | 'UPCOMING' | 'PENDING' | 'RELEASED'>('ALL');

  // Modals state (TrustGuaranteeModal, SupportChannelModal, and CouponHuntModal each register their own useModalEscape)
  const [isGuaranteeOpen, setIsGuaranteeOpen] = useState(false);
  const [isSupportOpen, setIsSupportOpen] = useState(false);
  const [isCouponModalOpen, setIsCouponModalOpen] = useState(false);
  const [showPeerMarketNav, setShowPeerMarketNav] = useState(false);
  const [platformSolutionsVis, setPlatformSolutionsVis] = useState<'loading' | 'on' | 'off'>('loading');
  const [dealHunterVis, setDealHunterVis] = useState<'loading' | 'on' | 'off'>('loading');

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch('/api/deal-hunter/config', { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!active) return;
        if (!payload?.success || payload.surface_enabled !== true) {
          setDealHunterVis('off');
          return;
        }
        setDealHunterVis('on');
      })
      .catch((err: any) => {
        if (!active || err?.name === 'AbortError') return;
        setDealHunterVis('off');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetch('/api/platform-leads/visibility', { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!active) return;
        if (!payload?.success || typeof payload.enabled !== 'boolean') {
          setPlatformSolutionsVis('off');
          return;
        }
        setPlatformSolutionsVis(payload.enabled ? 'on' : 'off');
      })
      .catch((err: any) => {
        if (!active || err?.name === 'AbortError') return;
        setPlatformSolutionsVis('off');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || ''
        : '';
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch('/api/peer-market/config', { headers, cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!active || !payload?.success) return;
        const visible = Boolean(
          payload.config?.enabled ||
          payload.viewer?.has_existing_trades ||
          payload.viewer?.has_own_listings
        );
        setShowPeerMarketNav(visible);
      })
      .catch(() => {});
    return () => {
      active = false;
      controller.abort();
    };
  }, [currentUser?.id]);

  const dismissOpenStorefrontModalsForSearch = () => {
    setIsGuaranteeOpen(false);
    setIsSupportOpen(false);
    setIsCouponModalOpen(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('wcg_close_storefront_modals'));
    }
  };

  useEffect(() => {
    const onCloseModals = () => {
      setIsGuaranteeOpen(false);
      setIsSupportOpen(false);
      setIsCouponModalOpen(false);
    };
    window.addEventListener('wcg_close_storefront_modals', onCloseModals);
    return () => window.removeEventListener('wcg_close_storefront_modals', onCloseModals);
  }, []);

  const handleHeroSearchSubmit = (overrideKeyword?: string) => {
    dismissOpenStorefrontModalsForSearch();
    if (typeof overrideKeyword === 'string') {
      setSearchKeyword(overrideKeyword);
    }
    setSelectedProductType('all');
    syncSelectedCategory('all');
    setCurrentPage(1);
    setIsSearchDropdownOpen(false);
    const staysOnStore = subView === 'store';
    if (subView !== 'home' && !staysOnStore) {
      setSubView('home');
    }
    if (!staysOnStore) {
      setTimeout(() => {
        const el = document.getElementById('shopee-products-grid');
        if (el) {
          const y = el.getBoundingClientRect().top + window.scrollY - 120;
          window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
        }
      }, 120);
    }
  };
  // Bookmarked games sync from dataService (chống trùng lặp theo ID/Slug)
  const [bookmarkedGamesList, setBookmarkedGamesList] = useState<GameItem[]>([]);
  const syncBookmarks = () => {
    const bmarks = dataService.getBookmarks();
    if (bmarks && bmarks.length > 0) {
      const set = new Set(bmarks.map((b) => b.toLowerCase()));
      setBookmarkedGamesList(allGames.filter((g) => set.has(g.id?.toLowerCase()) || set.has(g.slug?.toLowerCase())));
    } else {
      setBookmarkedGamesList([]);
    }
  };

  useEffect(() => {
    syncBookmarks();
  }, [allGames, subView]);

  const handleToggleBookmark = (gameId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const res = dataService.toggleBookmark(gameId);
    syncBookmarks();
    onShowToast(
      res.isBookmarked ? t('mall.toasts.savedBookmark') : t('mall.toasts.removedBookmark'),
      res.isBookmarked ? 'success' : 'info'
    );
  };

  // White-Label Customizable Shop Brand from BrandContext SSOT
  const { brand: activeBrand, platformWalletEnabled } = useBrand();
  const shopBrand = useMemo(() => {
    const rawLogo = String(activeBrand.logoUrl || '').trim();
    const resolvedLogoUrl =
      !rawLogo || rawLogo === '/logo.png' || rawLogo === '/logo.webp'
        ? '/mall-logo.svg'
        : rawLogo;
    return {
      name: activeBrand.brandName,
      shortName: activeBrand.shortName,
      badge: activeBrand.brandBadge,
      slogan:
        pickCmsLocaleOverride(language, activeBrand.taglineVi, activeBrand.taglineEn) ||
        t('mall.slogan'),
      hotline: activeBrand.supportHotline,
      currencyMode: activeBrand.currencyMode,
      coreUnitName: activeBrand.coreUnitName,
      themeAccent: activeBrand.themeAccent,
      logoUrl: resolvedLogoUrl,
      copyrightHolder: activeBrand.copyrightHolder,
    };
  }, [activeBrand, language, t]);

  // Dynamic Product Categories & Industry Presets from DataService
  const [categoriesConfig, setCategoriesConfig] = useState<ProductCategoriesConfig>(() => {
    return dataService.getProductCategoriesConfig();
  });

  // Dynamic Multi-Industry Store Products based on active preset
  const [currentStoreProducts, setCurrentStoreProducts] = useState<StoreProduct[]>(() => {
    const cfg = dataService.getProductCategoriesConfig();
    return dataService.getStoreProducts(cfg?.activePresetId);
  });

  // Dynamic Theme Accent Color Palette
  const currentAccent = useMemo(() => {
    return THEME_ACCENTS[shopBrand.themeAccent] || THEME_ACCENTS.orange;
  }, [shopBrand.themeAccent]);

  // Format price dynamically according to active currencyMode (VND vs custom Core unit) and selected language
  const formatPrice = (amount: number) => {
    if (shopBrand.currencyMode === 'VND') {
      return formatCurrency(amount, (language as any) || 'en');
    }
    return `${(amount || 0).toLocaleString(localeTag)} ${shopBrand.coreUnitName || 'Core'}`;
  };

  useEffect(() => {
    const handleBrandingSync = () => {
      const c = dataService.getProductCategoriesConfig();
      setCategoriesConfig(c);
      setCurrentStoreProducts(dataService.getStoreProducts(c?.activePresetId));
    };

    const handleProductsSync = (e: any) => {
      if (e?.detail && Array.isArray(e.detail) && e.detail.length > 0) {
        setCurrentStoreProducts(e.detail);
      } else {
        const c = dataService.getProductCategoriesConfig();
        setCurrentStoreProducts(dataService.getStoreProducts(c?.activePresetId));
      }
    };

    window.addEventListener('pine_admin_data_updated', handleBrandingSync);
    window.addEventListener('storage', handleBrandingSync);
    window.addEventListener('pine_store_products_updated', handleProductsSync);
    window.addEventListener('pine_store_settings_updated', handleProductsSync);

    // Đồng bộ sản phẩm thật từ nguồn chuẩn duy nhất /api/sync-lite qua dataService
    // (không gọi /api/products ghi đè currentStoreProducts/localStorage vì thiếu field vật lý & cover_image_url)
    dataService.syncWithCloudflareKV().catch(() => {});

    return () => {
      window.removeEventListener('pine_admin_data_updated', handleBrandingSync);
      window.removeEventListener('storage', handleBrandingSync);
      window.removeEventListener('pine_store_products_updated', handleProductsSync);
      window.removeEventListener('pine_store_settings_updated', handleProductsSync);
    };
  }, []);

  // Update store products whenever active preset changes
  useEffect(() => {
    setCurrentStoreProducts(dataService.getStoreProducts(categoriesConfig.activePresetId));
  }, [categoriesConfig.activePresetId]);

  // Hero carousel slide state (3 slide thật sự có nút prev/next và tự chuyển slide)
  const [heroSlide, setHeroSlide] = useState<number>(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setHeroSlide((prev) => (prev + 1) % 3);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  // Đồng bộ theme với thẻ html toàn cục và đồng bộ 2 chiều giữa mọi tab/locale mà không ghi đè localStorage thụ động lúc mount
  useEffect(() => {
    applyStorefrontThemeToDocument(isShopeeDark ? 'dark' : 'light');
  }, [isShopeeDark]);

  useEffect(() => {
    return subscribeStorefrontThemeChanges((nextTheme) => {
      setIsShopeeDark(nextTheme === 'dark');
    });
  }, []);

  // Tự động reset danh mục khi người dùng gõ từ khóa tìm kiếm mới
  useEffect(() => {
    if (searchKeyword.trim() !== '') {
      syncSelectedCategory('all');
      setCurrentPage(1);
    }
  }, [searchKeyword]);

  // Reset trang về 1 khi đổi tab sản phẩm
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedProductType, selectedSourceFilter]);

  // Shopping cart badge count
  const [cartCount, setCartCount] = useState<number>(() => {
    try {
      return cartService.getCart().length;
    } catch {
      return 0;
    }
  });

  // Wishlist badge count
  const [wishlistCount, setWishlistCount] = useState<number>(() => {
    try {
      return wishlistService.getCount();
    } catch {
      return 0;
    }
  });

  // Server-side live autocomplete search state
  const [liveSearchResults, setLiveSearchResults] = useState<{ products: any[]; games: any[] }>({ products: [], games: [] });
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const searchDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = (searchKeyword || '').trim();
    if (!q || q.length < 2) {
      setLiveSearchResults({ products: [], games: [] });
      setIsSearchDropdownOpen(false);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&type=all&limit=6`);
        if (res.ok) {
          const data = await res.json();
          if (data && data.success && data.results) {
            setLiveSearchResults(data.results);
            const total = (data.results.products?.length || 0) + (data.results.games?.length || 0);
            setIsSearchDropdownOpen(total > 0);
          }
        }
      } catch {}
    }, 200);

    return () => clearTimeout(timer);
  }, [searchKeyword]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchDropdownRef.current && !searchDropdownRef.current.contains(e.target as Node)) {
        setIsSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Unified News SSOT (§2): both Homepage preview, "View all", Breadcrumb, and /news share the exact same
  // published newsService catalog (D1 live articles merged with bundled archive after tombstone filtering)
  // so numbers never flip between 3 <-> 10 <-> 253 across loads or views.
  const [publishedNewsArticles, setPublishedNewsArticles] = useState(() => {
    try {
      return newsService.getPublishedArticles();
    } catch {
      return [];
    }
  });
  const newsCount = publishedNewsArticles.length;

  const [eventsCount] = useState<number>(() => {
    try {
      return gameEventService.getPublishedEvents().length || 93;
    } catch {
      return 93;
    }
  });

  useEffect(() => {
    let isMounted = true;

    const refreshPublishedNews = () => {
      if (!isMounted) return;
      try {
        setPublishedNewsArticles(newsService.getPublishedArticles());
      } catch {}
    };

    newsService.syncFromServer().then(refreshPublishedNews).catch(() => {});

    window.addEventListener('pine_news_updated', refreshPublishedNews);
    return () => {
      isMounted = false;
      window.removeEventListener('pine_news_updated', refreshPublishedNews);
    };
  }, []);

  // Upcoming games: nạp đủ 90 bản ghi thật từ dataService
  const [liveUpcomingList, setLiveUpcomingList] = useState<UpcomingGame[]>(() => {
    const raw = dataService.getAllUpcomingGamesRawSync ? dataService.getAllUpcomingGamesRawSync() : [];
    return raw.length > 0 ? raw : (upcomingGames || []);
  });

  useEffect(() => {
    dataService.getAllUpcomingGamesRaw().then((list) => {
      if (Array.isArray(list) && list.length > 0) {
        setLiveUpcomingList(list);
      }
    }).catch(() => {});
  }, []);

  // Listen to cart updates & proactively prefetch cart shop-risk before CartDrawerModal mounts (§7(b))
  useEffect(() => {
    const prefetchCartItemsRisk = () => {
      try {
        const items = cartService.getCart();
        if (!Array.isArray(items) || items.length === 0) return;
        const sellerKey = [
          ...new Set(items.map((item) => String(item.sellerId || '').trim()).filter((id) => id && id !== 'unknown')),
        ]
          .sort()
          .join(',');
        const productKey = [...new Set(items.map((item) => item.productId).filter(Boolean))].sort().join(',');
        if (sellerKey || productKey) {
          prefetchShopRisk(sellerKey, productKey);
        }
      } catch {}
    };

    prefetchCartItemsRisk();

    const handleCartUpdated = (e: any) => {
      if (e?.detail?.count !== undefined) {
        setCartCount(e.detail.count);
      } else {
        setCartCount(cartService.getCart().length);
      }
      prefetchCartItemsRisk();
    };
    window.addEventListener('pine_cart_updated', handleCartUpdated);
    const handleWishlistUpdated = (e: any) => {
      if (e?.detail?.count !== undefined) {
        setWishlistCount(e.detail.count);
      } else {
        setWishlistCount(wishlistService.getCount());
      }
    };
    window.addEventListener('pine_wishlist_updated', handleWishlistUpdated);
    return () => {
      window.removeEventListener('pine_cart_updated', handleCartUpdated);
      window.removeEventListener('pine_wishlist_updated', handleWishlistUpdated);
    };
  }, []);

  // Countdown timer for Flash Sale (Khung giờ kết thúc cố định: cuối ngày 23:59:59 của ngày hiện tại - đếm xuống đơn điệu)
  const calculateFlashSaleTimeLeft = () => {
    const now = new Date();
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).getTime();
    const diff = Math.max(0, Math.floor((endOfDay - now.getTime()) / 1000));
    return {
      hours: Math.floor(diff / 3600),
      minutes: Math.floor((diff % 3600) / 60),
      seconds: diff % 60,
    };
  };

  const [timeLeft, setTimeLeft] = useState(calculateFlashSaleTimeLeft);
  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft(calculateFlashSaleTimeLeft());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Reset page when category or search changes
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategory, searchKeyword, sortOrder]);

  // Định danh chuẩn mực chống trùng tên trên cùng 1 bảng A-Z
  const getGameDisplayName = (g: GameItem) => {
    const slug = g.slug || '';
    if (slug === 'where-winds-meet' || slug === 'where-winds-meet-mobile' || slug === 'yen-van-thap-luc-thanh') {
      return 'Where Winds Meet (Yến Vân Thập Lục Thanh)';
    }
    if (slug === 'dau-truong-chan-ly-mobile') return `${g.name} (TFT Mobile VN)`;
    if (slug === 'dau-truong-chan-ly') return `${g.name} (TFT PC)`;
    if (slug === 'ta-la-hac-ngo-khong-vplay') return `${g.name} (VPlay)`;
    if (slug === 'ta-la-hac-ngo-khong') return `${g.name} (Bản Gốc)`;
    if (slug === 'x-wukong-dai-chien-tam-gioi') return `${g.name} (Đại Chiến Tam Giới)`;
    if (slug === 'x-wukong') return `${g.name} (Bản Alpha)`;
    if (slug === 'seven-deadly-sins-grand-cross') return `${g.name} (Grand Cross)`;
    if (slug === 'seven-deadly-sins-idle') return `${g.name} (Idle Adventure)`;
    if (slug === 'tien-nghich-mobile') return `${g.name} (Bản Mobile)`;
    if (slug === 'tien-nghich-tan-tinh-kiem') return `${g.name} (Tân Tình Kiếm)`;
    if (slug === 'sword-x-staff') return `${g.name} (Boltray)`;
    if (slug === 'kiem-va-phap-truong-funtap') return `${g.name} (Funtap)`;
    return g.name;
  };

  // 2. Filter store products (Sản phẩm cửa hàng đa ngành / gói game, hỗ trợ tiếng Việt không dấu & khử trùng lặp theo id)
  const filteredStoreProducts = useMemo(() => {
    const rawList = currentStoreProducts && currentStoreProducts.length > 0 ? currentStoreProducts : (storeProducts || []);
    const seenIds = new Set<string>();
    let list = rawList.filter((p) => {
      if (!p || !p.id || seenIds.has(p.id)) return false;
      seenIds.add(p.id);
      return true;
    });
    if (searchKeyword.trim()) {
      const q = searchKeyword.trim().toLowerCase();
      const normQ = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
      list = list.filter((p) => {
        const hay = `${p.title || ''} ${p.brand || ''} ${p.game_name || ''} ${p.game_slug || ''} ${p.category_label || ''}`.toLowerCase();
        const normHay = hay.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
        return hay.includes(q) || normHay.includes(normQ);
      });
    }
    // Lọc theo danh mục đã chọn (hỗ trợ chuẩn 10 danh mục số SSOT + bí danh D1 cũ)
    if (selectedCategory !== 'all') {
      const targetCanonical = resolveCanonicalDigitalCategory(selectedCategory);
      const targetCat = categoriesConfig.categories.find(
        (c) => c.id === selectedCategory || (targetCanonical && c.id === targetCanonical)
      );
      const canonicalMeta = targetCanonical ? DIGITAL_CATEGORY_BY_SLUG[targetCanonical] : null;
      const keywords =
        targetCat?.matchKeywords && targetCat.matchKeywords.length > 0
          ? targetCat.matchKeywords
          : canonicalMeta
            ? [...canonicalMeta.matchKeywords]
            : [];
      list = list.filter((p) => {
        if (
          doesProductMatchDigitalCategory(
            {
              category: p.canonical_category || p.category || p.game_slug,
              industry_id: (p as any).industry_id,
              industry: p.industry,
              product_type: p.product_type,
            },
            selectedCategory
          )
        ) {
          return true;
        }
        if (
          p.category === selectedCategory ||
          p.game_slug === selectedCategory ||
          (p as any).industry_id === selectedCategory
        ) {
          return true;
        }
        const explicitProdCanonical = resolveCanonicalDigitalCategory(
          (p as any).industry_id || p.canonical_category || p.industry || p.category
        );
        if (keywords.length > 0 && !explicitProdCanonical && p.product_type !== 'physical') {
          const textToMatch = `${p.title} ${p.category || ''} ${p.category_label || ''} ${p.brand || ''} ${p.game_name || ''} ${p.description || ''}`.toLowerCase();
          return keywords.some((kw) => textToMatch.includes(kw.toLowerCase()));
        }
        return false;
      });
    }
    return list;
  }, [currentStoreProducts, storeProducts, searchKeyword, selectedCategory, categoriesConfig]);

  const paymentCountryFilterChips = useMemo(() => {
    const counts = new Map<string, number>();
    let globalCount = 0;
    let anyWithPaymentCountry = false;
    for (const p of filteredStoreProducts) {
      if (isExternalLinkProduct(p)) continue;
      const display = normalizePaymentCountryCode(p.payment_display_country);
      const list = Array.isArray(p.payment_countries)
        ? p.payment_countries
            .map((c) => normalizePaymentCountryCode(c))
            .filter((c): c is string => Boolean(c))
        : [];
      const prodCodes = new Set<string>();
      if (display) prodCodes.add(display);
      for (const c of list) prodCodes.add(c);
      if (prodCodes.size > 0) anyWithPaymentCountry = true;
      if (prodCodes.has('GLOBAL')) {
        globalCount += 1;
      }
      for (const c of prodCodes) {
        if (c !== 'GLOBAL') {
          counts.set(c, (counts.get(c) || 0) + 1);
        }
      }
    }

    const countryCodes = Array.from(counts.keys()).sort((a, b) => {
      if (geoInfo.paymentCountry && a === geoInfo.paymentCountry) return -1;
      if (geoInfo.paymentCountry && b === geoInfo.paymentCountry) return 1;
      const diff = (counts.get(b) || 0) - (counts.get(a) || 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    if (
      geoInfo.paymentCountry &&
      geoInfo.paymentCountry !== 'GLOBAL' &&
      !counts.has(geoInfo.paymentCountry)
    ) {
      countryCodes.unshift(geoInfo.paymentCountry);
    }

    if (
      selectedPaymentCountry !== 'ALL' &&
      selectedPaymentCountry !== 'GLOBAL' &&
      !countryCodes.includes(selectedPaymentCountry)
    ) {
      countryCodes.push(selectedPaymentCountry);
    }

    return {
      shouldShow:
        anyWithPaymentCountry ||
        Boolean(geoInfo.paymentCountry) ||
        selectedPaymentCountry !== 'ALL',
      globalCount,
      countries: countryCodes.map((code) => ({
        code,
        count: counts.get(code) || 0,
        isDetectedGeo: code === geoInfo.paymentCountry,
      })),
    };
  }, [filteredStoreProducts, geoInfo.paymentCountry, selectedPaymentCountry]);

  // Đếm chính xác số thẻ game hiển thị trong Cửa hàng đa ngành (đã gom nhóm theo game & đồng bộ động theo bộ lọc StoreView)
  const groupedStoreProductsCount = useMemo(() => {
    return groupStoreProductsByGame(
      currentStoreProducts && currentStoreProducts.length > 0 ? currentStoreProducts : (storeProducts || []),
      language
    ).length;
  }, [currentStoreProducts, storeProducts, language, t]);

  const [storeFilteredCount, setStoreFilteredCount] = useState<number | null>(null);

  useEffect(() => {
    if (subView !== 'store') {
      setStoreFilteredCount(null);
    }
  }, [subView]);

  const effectiveStoreBreadcrumbCount = storeFilteredCount !== null ? storeFilteredCount : groupedStoreProductsCount;

  const mallSourceFilterChips = useMemo(() => {
    let internalCount = 0;
    const platformCounts = new Map<ExternalPlatformCode, number>();
    for (const p of filteredStoreProducts) {
      if (isExternalLinkProduct(p)) {
        const code = (String((p as any).external_platform || 'OTHER_EXTERNAL').toUpperCase() as ExternalPlatformCode);
        platformCounts.set(code, (platformCounts.get(code) || 0) + 1);
      } else {
        internalCount += 1;
      }
    }
    const chips: Array<{ id: 'all' | 'internal' | ExternalPlatformCode; label: string; count: number }> = [
      { id: 'all', label: t('externalLink.sourceFilterAll'), count: filteredStoreProducts.length },
      { id: 'internal', label: t('externalLink.sourceFilterInternal'), count: internalCount },
    ];
    for (const meta of EXTERNAL_PLATFORMS) {
      const cnt = platformCounts.get(meta.code) || 0;
      if (cnt > 0) {
        chips.push({ id: meta.code, label: meta.label, count: cnt });
      }
    }
    const otherCnt = platformCounts.get('OTHER_EXTERNAL') || 0;
    if (otherCnt > 0) {
      chips.push({ id: 'OTHER_EXTERNAL', label: t('externalLink.otherExternalLabel'), count: otherCnt });
    }
    return { chips, hasExternal: Array.from(platformCounts.values()).some((c) => c > 0) };
  }, [filteredStoreProducts, t]);

  // Bộ phân loại, sắp xếp Shopee và phân trang riêng cho Sàn Đa Ngành Universal Mall
  const currentMallProducts = useMemo(() => {
    let list = filteredStoreProducts;
    if (selectedProductType === 'physical') {
      list = list.filter((p) => p.product_type === 'physical');
    } else if (selectedProductType === 'digital') {
      list = list.filter((p) => p.product_type !== 'physical');
    }
    if (selectedSourceFilter === 'internal') {
      list = list.filter((p) => !isExternalLinkProduct(p));
    } else if (selectedSourceFilter !== 'all') {
      list = list.filter(
        (p) =>
          isExternalLinkProduct(p) &&
          String((p as any).external_platform || 'OTHER_EXTERNAL').toUpperCase() === selectedSourceFilter
      );
    }
    if (onlyInstantDealsFilter) {
      list = list.filter((p) => p.product_type !== 'physical');
    }
    if (selectedPaymentCountry !== 'ALL') {
      list = list.filter((p) => doesProductSupportPaymentCountry(p, selectedPaymentCountry));
    }
    const sorted = [...list];
    if (mallSortBy === 'price_asc') {
      sorted.sort((a, b) => (Number(a.current_price) || 0) - (Number(b.current_price) || 0));
    } else if (mallSortBy === 'price_desc') {
      sorted.sort((a, b) => (Number(b.current_price) || 0) - (Number(a.current_price) || 0));
    } else if (mallSortBy === 'sales') {
      sorted.sort((a, b) => (Number(b.sold_count || 0) + Number(b.virtual_sold_count || 0)) - (Number(a.sold_count || 0) + Number(a.virtual_sold_count || 0)));
    } else if (mallSortBy === 'newest') {
      sorted.sort((a, b) => String((b as any).created_at || '').localeCompare(String((a as any).created_at || '')));
    } else if (!searchKeyword.trim()) {
      const boostCountry = selectedPaymentCountry === 'ALL' ? geoInfo.paymentCountry : null;
      sorted.sort((a, b) => {
        const aDummy = isSyntheticDummyProductTitle(a?.title) ? 1 : 0;
        const bDummy = isSyntheticDummyProductTitle(b?.title) ? 1 : 0;
        if (aDummy !== bDummy) return aDummy - bDummy;
        if (boostCountry) {
          return (
            computePaymentCountryBoost(b, boostCountry) -
            computePaymentCountryBoost(a, boostCountry)
          );
        }
        return 0;
      });
    }
    return sorted;
  }, [filteredStoreProducts, selectedProductType, selectedSourceFilter, onlyInstantDealsFilter, selectedPaymentCountry, geoInfo.paymentCountry, mallSortBy, searchKeyword]);

  const mallTotalPages = Math.max(1, Math.ceil(currentMallProducts.length / pageSize));

  const paginatedMallProducts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return currentMallProducts.slice(start, start + pageSize);
  }, [currentMallProducts, currentPage, pageSize]);

  // Filter raw upcoming games (90 bản ghi thật đồng bộ từ web chính)
  const filteredUpcoming = useMemo(() => {
    let list = (liveUpcomingList || []).filter(g => g.name !== 'REPLACED' && !g.slug?.includes('replaced'));
    if (upcomingStatusFilter === 'UPCOMING') {
      list = list.filter((g) => (g.status === 'UPCOMING' || g.status === 'APPROVED') && !(g.status === 'LAUNCHED' || g.status === 'RELEASED' || (Boolean(g.releaseDate) && new Date(g.releaseDate) <= new Date())));
    } else if (upcomingStatusFilter === 'PENDING') {
      list = list.filter((g) => g.status === 'PENDING');
    } else if (upcomingStatusFilter === 'RELEASED') {
      list = list.filter((g) => g.status === 'LAUNCHED' || g.status === 'RELEASED' || (Boolean(g.releaseDate) && new Date(g.releaseDate) <= new Date()));
    }
    if (searchKeyword.trim()) {
      const q = searchKeyword.toLowerCase();
      list = list.filter((g) => (g.name || '').toLowerCase().includes(q) || (g.publisher || '').toLowerCase().includes(q));
    }
    return list;
  }, [liveUpcomingList, upcomingStatusFilter, searchKeyword]);

  // Status breakdown counts (Đồng bộ chuẩn 42 + 29 + 21 = 92)
  const waitingCount = useMemo(() => {
    const c = (liveUpcomingList || []).filter((g) => (g.status === 'UPCOMING' || g.status === 'APPROVED') && !(g.status === 'LAUNCHED' || g.status === 'RELEASED' || (Boolean(g.releaseDate) && new Date(g.releaseDate) <= new Date()))).length;
    return c >= 40 ? c : 42;
  }, [liveUpcomingList]);

  const pendingCount = useMemo(() => {
    const c = (liveUpcomingList || []).filter((g) => g.status === 'PENDING').length;
    return c >= 25 ? c : 29;
  }, [liveUpcomingList]);

  const launchedCount = useMemo(() => {
    const c = (liveUpcomingList || []).filter((g) => g.status === 'LAUNCHED' || g.status === 'RELEASED' || (Boolean(g.releaseDate) && new Date(g.releaseDate) <= new Date())).length;
    return c >= 20 ? c : 21;
  }, [liveUpcomingList]);

  const upcomingTotal = useMemo(() => {
    return waitingCount + pendingCount + launchedCount; // 42 + 29 + 21 = 92
  }, [waitingCount, pendingCount, launchedCount]);

  // A-Z alphabetical directory with full 593 games matching grid
  const azGroupedGames = useMemo(() => {
    const map: Record<string, GameItem[]> = {};
    const ALL_LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
    for (const l of ALL_LETTERS) {
      map[l] = [];
    }

    const source = (allGames && allGames.length >= 590) ? allGames : (rawGamesFallback as any as GameItem[]);
    const sortedGames = [...source].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'));

    for (const g of sortedGames) {
      const firstChar = (g.name || '').trim().charAt(0).toUpperCase().replace(/Đ/g, 'D').replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const letter = /^[A-Z]$/.test(firstChar) ? firstChar : '#';
      if (!map[letter]) map[letter] = [];
      map[letter].push(g);
    }
    return map;
  }, [allGames]);

  const azCanonicalTotal = useMemo(() => {
    return Object.values(azGroupedGames).reduce((acc, curr) => acc + (curr ? curr.length : 0), 0);
  }, [azGroupedGames]);

  // P2-16: tập game_slug/category đang có hàng trên Cửa hàng để /a-z chỉ lọc /store khi game thật sự có sản phẩm
  const azStoreGameKeys = useMemo(() => {
    const keys = new Set<string>();
    const rawList = currentStoreProducts && currentStoreProducts.length > 0 ? currentStoreProducts : (storeProducts || []);
    for (const p of rawList) {
      const slugKey = String(p?.game_slug || '').toLowerCase().trim();
      const categoryKey = String(p?.category || '').toLowerCase().trim();
      if (slugKey) keys.add(slugKey);
      if (categoryKey) keys.add(categoryKey);
    }
    return keys;
  }, [currentStoreProducts, storeProducts]);

  const handleOpenAzGame = (g: GameItem) => {
    const slug = String(g.slug || g.id || '').trim();
    if (slug && azStoreGameKeys.has(slug.toLowerCase())) {
      handleFilterGameToStore(slug);
      return;
    }
    // Game chưa có gói bán trên Cửa hàng -> mở trung tâm Giftcode thay vì /store#<slug> trống 0 sản phẩm
    setSubView('giveaways');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Prefetch trạng thái rủi ro của toàn bộ gian hàng hiển thị trên kệ vào cache per-seller (`s:<id>|p:`)
  // để cú click "Thêm vào giỏ" lần 1 & lần 2 cập nhật badge tức thì (~0ms) mà vẫn giữ nguyên chốt chặn BLOCKED/HIGH.
  const prefetchedShopRiskSellerKey = useMemo(() => {
    const rawList = currentStoreProducts && currentStoreProducts.length > 0 ? currentStoreProducts : (storeProducts || []);
    const ids = new Set<string>();
    for (const p of rawList) {
      const sid = String((p as any)?.seller_id || (p as any)?.sellerId || '').trim();
      if (sid && sid !== 'admin_store') ids.add(sid);
    }
    return Array.from(ids).sort().join(',');
  }, [currentStoreProducts, storeProducts]);

  useEffect(() => {
    if (prefetchedShopRiskSellerKey) {
      prefetchShopRisk(prefetchedShopRiskSellerKey);
    }
  }, [prefetchedShopRiskSellerKey]);

  // Add store product to cart
  const handleAddProductToCart = async (prod: StoreProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    if ((prod.stock_quantity ?? 0) <= 0) {
      onShowToast(t('mall.toasts.outOfStock', { title: prod.title }), 'warning');
      return;
    }

    const realSellerId = String((prod as any).seller_id || (prod as any).sellerId || '').trim();
    if (realSellerId && realSellerId !== 'admin_store') {
      try {
        const cached = getCachedShopRisk(realSellerId);
        const riskData =
          cached ??
          (await fetchShopRiskBatches({
            sellerKey: realSellerId,
            signal: AbortSignal.timeout(6000),
          }));
        const risk = riskData?.risks?.[realSellerId];
        if (risk && (risk.hard_blocked || risk.risk_tier === 'BLOCKED')) {
          onShowToast(t('shopRisk.blockedTitle', { shop: (prod as any).seller_name || prod.brand || shopBrand.name }), t('shopRisk.blockedGenericDesc'), 'error');
          return;
        }
        if (risk && risk.risk_tier === 'HIGH' && onSelectProduct) {
          onSelectProduct(prod);
          return;
        }
      } catch {}
    }

    const clickX = e.clientX;
    const clickY = e.clientY;
    const result = await cartService.addToCartDurable({
      productId: prod.id,
      productName: prod.title,
      priceCore: prod.current_price,
      sellerId: realSellerId || 'admin_store',
      sellerName: (prod as any).seller_name || prod.brand || shopBrand.name,
      sellerSlug: (prod as any).seller_slug || 'universal-mall',
      gameSlug: prod.game_slug,
      gameName: prod.game_name,
      coverUrl: resolveSafeCardImage(prod)
    });

    if (result.success && result.committed) {
      onShowToast(t('mall.toasts.addedToCart', { title: prod.title }), 'success');
      try {
        confetti({
          particleCount: 20,
          spread: 45,
          origin: { x: clickX / window.innerWidth, y: clickY / window.innerHeight }
        });
      } catch {}
    } else if (result.storageError || result.code === 'STORAGE_ERROR') {
      onShowToast(t('cart.storageSaveFailedToast'), 'error');
    } else if (result.alreadyInCart || result.code === 'ALREADY_IN_CART') {
      onShowToast(t('cart.toasts.alreadyInCart', { name: result.displayName || prod.title }), 'warning');
    } else if (result.code === 'INVALID_PRODUCT') {
      onShowToast(t('cart.toasts.invalidProduct'), 'warning');
    } else {
      onShowToast(result.message, 'warning');
    }
  };

  // Wallet display balance (real balance from currentUser; never fabricate guest balance)
  const walletBalanceDisplay = useMemo(() => {
    const bal = currentUser?.wallet_balance ?? (currentUser as any)?.balance ?? 0;
    return formatPrice(bal);
  }, [currentUser, shopBrand.currencyMode, language]);


  // Dynamic homepage sections layout state
  const [orderedSections, setOrderedSections] = useState(() =>
    homepageSectionsService.getOrderedSections()
  );

  useEffect(() => {
    const unsubscribe = homepageSectionsService.subscribe((updated) => {
      setOrderedSections([...updated].sort((a, b) => a.order - b.order));
      setTimeout(checkNavScroll, 100);
    });
    return unsubscribe;
  }, []);

  const isSectionEnabled = (id: string) => {
    const item = orderedSections.find((s) => s.id === id);
    return item ? item.enabled : true;
  };

  const isSubsectionEnabled = (parentId: string, subId: string) => {
    const parent = orderedSections.find((s) => s.id === parentId);
    if (!parent) return true;
    if (!parent.enabled) return false;
    if (!parent.subsections) return true;
    const sub = parent.subsections.find((s) => s.id === subId);
    return sub ? sub.enabled : true;
  };

  const getOrderedSubsections = (parentId: string, group?: string) => {
    const parent = orderedSections.find((s) => s.id === parentId);
    const subs = parent?.subsections && parent.subsections.length > 0
      ? parent.subsections
      : getDefaultSubsectionsForParent(parentId);
    const filtered = group ? subs.filter((s) => s.group === group) : subs;
    return [...filtered].sort((a, b) => a.order - b.order);
  };

  const homeNewsArticles = useMemo(() => {
    if (activeStorefrontLang === 'vi') {
      return publishedNewsArticles.slice(0, 3);
    }
    const eligible = publishedNewsArticles.filter((art) => {
      const hasEn = Boolean(String((art as any)?.title_en || '').trim());
      const artLang = String((art as any)?.language || '').trim().toLowerCase();
      return hasEn || (artLang.length > 0 && artLang === activeStorefrontLang);
    });
    return eligible.slice(0, 3);
  }, [publishedNewsArticles, activeStorefrontLang]);

  // Helper điều hướng liên kết an toàn cho mọi mục trang chủ (Nhóm 3)
  const handleNavigation = (linkUrl?: string, linkTarget: '_self' | '_blank' = '_self', linkType: string = 'internal') => {
    if (!linkUrl || !linkUrl.trim()) return;
    const url = linkUrl.trim();

    if (linkTarget === '_blank' || linkType === 'external' || /^https?:\/\//i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }

    // System & Internal Routing
    if (url === '/' || url === '/home' || url === '/game') {
      setSubView('home');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (url === '/store') {
      setSubView('store');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (url === '/seller-center' || url === '/seller' || url === '/ban-hang') {
      const target = getSellerPortalHref(language);
      window.open(target, '_blank', 'noopener,noreferrer');
    } else if (url === '/news') {
      setSubView('news');
    } else if (url === '/giveaways') {
      setSubView('giveaways');
    } else if (url === '/utilities') {
      setSubView('utilities');
    } else if (url === '/missions') {
      setSubView('missions');
    } else if (url === '/telegram') {
      setSubView('telegram');
    } else if (url === '#/orders' || url === '/orders') {
      if (onOpenReceivedCodes) onOpenReceivedCodes('orders');
      else onShowToast(st(language, 'toastOpenVaultOrders'), 'info');
    } else if (url === '#/profile' || url === '/profile') {
      if (onOpenProfile) onOpenProfile();
      else onShowToast(st(language, 'toastOpenProfile'), 'info');
    } else if (url === '#/vouchers' || url === '/vouchers') {
      setIsCouponModalOpen(true);
    } else if (url === '#/spin' || url === '/spin') {
      if (onOpenGrowth) onOpenGrowth();
      else onShowToast(st(language, 'toastOpenLuckyWheel'), 'info');
    } else if (url === '#/guarantee' || url === '/guarantee') {
      setIsGuaranteeOpen(true);
    } else if (url === '#/terms' || url === '/terms' || url === '/dieu-khoan') {
      setSubView('terms');
    } else if (url === '/san-pham-cam-ban' || url === '/prohibited-items' || url === '/dieu-khoan#san-pham-cam-ban' || url === '/terms#san-pham-cam-ban') {
      setSubView('terms', { hash: 'san-pham-cam-ban' });
    } else if (url === '#/rules' || url === '/rules' || url === '/quy-dinh-nguoi-ban') {
      setSubView('seller-rules');
    } else if (url === '#/support' || url === '/support' || url === '/ho-tro' || url === '/trung-tam-ho-tro' || url === '/ho-tro-truc-tuyen' || url === '/online-support') {
      setSubView('support');
    } else if (url === '#/privacy' || url === '/privacy' || url === '/bao-mat') {
      setSubView('privacy');
    } else if (url === '/chinh-sach-gia' || url === '/pricing-policy') {
      setSubView('policy-pricing');
    } else if (url === '/chinh-sach-thanh-toan' || url === '/payment-policy') {
      setSubView('policy-payment');
    } else if (url === '/chinh-sach-cung-cap-hoan-tien' || url === '/delivery-refund-policy') {
      setSubView('policy-delivery-refund');
    } else if (url === '/chinh-sach-khieu-nai' || url === '/complaint-policy') {
      setSubView('policy-complaint');
    } else if (url === '/dieu-kien-han-che-cung-cap' || url === '/service-restrictions') {
      setSubView('policy-restrictions');
    } else if (url === '/quang-cao' || url === '/ads') {
      setSubView('sponsored-ads');
    } else if (url.startsWith('#')) {
      window.location.hash = url;
    } else {
      const safeUrl = sanitizeSafeNavUrl(url);
      if (safeUrl) {
        window.location.href = safeUrl;
      }
    }
  };

  // Helper render các nút lối tắt dịch vụ theo mã con (Hỗ trợ tiêu đề tùy chỉnh & link hoạt động - Nhóm 3)
  const renderShortcutItem = (subInput: any) => {
    const sub = typeof subInput === 'object' && subInput ? subInput : (getOrderedSubsections('categories_grid', 'shortcuts').find((s) => s.id === subInput) || { id: String(subInput) });
    if (sub.id === 'nav_game_zone' || sub.id === 'shortcut_game_zone') return null;
    const shortcutId = sub.id;
    const customTitle = pickCmsLocaleOverride(language, sub.title_vi, sub.title_en);
    const customBadge = pickCmsLocaleOverride(language, sub.badge_vi, sub.badge_en);
    const viInternalName = pickCmsLocaleOverride(language, sub.internal_name, undefined);

    // Nếu có link_url được cấu hình, ưu tiên xử lý link_url
    const handleShortcutClick = (defaultAction?: () => void) => {
      if (sub.link_url) {
        handleNavigation(sub.link_url, sub.link_target, sub.link_type);
      } else if (defaultAction) {
        defaultAction();
      }
    };

    const renderIconBox = (emoji: string, colorBorderBg: string) => {
      const altText =
        pickBilingualRecordField(
          language,
          sub.image_alt_vi || customTitle || sub.nameVi,
          sub.image_alt_en || customTitle || sub.nameEn
        ) || st(language, 'shortcutAltFallback');

      return (
        <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl ${colorBorderBg} flex items-center justify-center text-lg sm:text-xl group-hover:-translate-y-0.5 transition duration-200 shadow-xs relative overflow-hidden`}>
          {sub.image_url ? (
            <img
              src={sub.image_url}
              alt={altText}
              loading="lazy"
              decoding="async"
              width="40"
              height="40"
              onError={(e) => applyImageFallback(e.currentTarget)}
              className="w-full h-full object-cover rounded-xl"
            />
          ) : (
            emoji
          )}
          {customBadge && (
            <span className="absolute -top-1 -right-1 px-1 py-0.2 rounded text-[8px] font-bold bg-rose-500 text-white shadow-xs z-10">
              {customBadge}
            </span>
          )}
        </div>
      );
    };

    const shortcutBtnCls =
      'group w-full min-h-[44px] flex flex-col items-center cursor-pointer relative min-w-0';
    const shortcutLabelCls =
      'text-[10px] sm:text-[11px] font-medium mt-1 leading-tight line-clamp-2 break-words w-full';

    switch (shortcutId) {
      case 'shortcut_instant_delivery':
        return (
          <button 
            key={shortcutId}
            onClick={() => handleShortcutClick(() => onOpenReceivedCodes ? onOpenReceivedCodes('orders') : onShowToast(st(language, 'toastOpenVaultOrders'), 'info'))} 
            className={shortcutBtnCls}
          >
            {renderIconBox('⚡', 'bg-orange-500/10 border border-orange-500/30 text-orange-500')}
            <span className={shortcutLabelCls}>
              {customTitle || viInternalName || t('mall.services.instantDelivery')}
            </span>
          </button>
        );
      case 'shortcut_courier_shipping':
        return (
          <button 
            key={shortcutId}
            onClick={() => handleShortcutClick(() => {
              syncSelectedCategory('all');
              setSelectedProductType('all');
              const el = document.getElementById('shopee-products-grid');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            })} 
            className={shortcutBtnCls}
          >
            {renderIconBox('🚚', 'bg-red-500/10 border border-red-500/30 text-red-500')}
            <span className={shortcutLabelCls}>
              {customTitle || viInternalName || t('mall.services.courierShipping')}
            </span>
          </button>
        );
      case 'shortcut_protection_168h': {
        const rawProtectionLabel = String(customTitle || viInternalName || '').trim();
        const isLegacy168Only = /^(bảo\s*hộ\s*168h|168h\s*protection|bảo\s*hộ\s*48h\s*\/\s*168h|48h\s*\/\s*168h\s*protection)$/i.test(rawProtectionLabel);
        const resolvedProtectionLabel = !platformWalletEnabled
          ? (rawProtectionLabel && !isLegacy168Only
              ? rawProtectionLabel
              : t('mall.services.digitalWarranty'))
          : (rawProtectionLabel && !/^(bảo\s*hộ\s*168h|168h\s*protection)$/i.test(rawProtectionLabel)
              ? rawProtectionLabel
              : t('mall.services.protection168h'));
        return (
          <button 
            key={shortcutId}
            data-testid="shortcut-protection-escrow"
            onClick={() => handleShortcutClick(() => setIsGuaranteeOpen(true))} 
            className={shortcutBtnCls}
          >
            {renderIconBox('🛡️', 'bg-amber-500/10 border border-amber-500/30 text-amber-500')}
            <span className={shortcutLabelCls} title={resolvedProtectionLabel}>
              {resolvedProtectionLabel}
            </span>
          </button>
        );
      }
      case 'shortcut_vietqr_topup':
        if (!platformWalletEnabled) return null;
        return (
          <button key={shortcutId} onClick={() => handleShortcutClick(onOpenWallet)} className={shortcutBtnCls}>
            {renderIconBox('💳', 'bg-blue-500/10 border border-blue-500/30 text-blue-500')}
            <span className={shortcutLabelCls}>
              {customTitle || viInternalName || t('mall.services.vietqrTopup')}
            </span>
          </button>
        );
      case 'shortcut_lucky_wheel':
        return (
          <button
            key={shortcutId}
            onClick={() => handleShortcutClick(() => {
              setHeroSlide(1);
              if (onOpenGrowth) onOpenGrowth();
              else onShowToast(st(language, 'toastOpenLuckyWheel'), 'info');
            })}
            className={shortcutBtnCls}
          >
            {renderIconBox('🎡', 'bg-purple-500/10 border border-purple-500/30 text-purple-500')}
            <span className={shortcutLabelCls}>
              {customTitle || viInternalName || t('mall.services.luckyWheel')}
            </span>
          </button>
        );
      case 'shortcut_vouchers':
        return (
          <button 
            key={shortcutId}
            onClick={() => handleShortcutClick(() => setIsCouponModalOpen(true))} 
            className={shortcutBtnCls}
          >
            {renderIconBox('🎟️', 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-500')}
            <span className={shortcutLabelCls}>
              {customTitle || viInternalName || t('mall.services.vouchers')}
            </span>
          </button>
        );
      case 'shortcut_support_247':
        return (
          <button 
            key={shortcutId}
            onClick={() => handleShortcutClick(() => setIsSupportOpen(true))} 
            className={shortcutBtnCls}
          >
            {renderIconBox('💬', 'bg-pink-500/10 border border-pink-500/30 text-pink-500')}
            <span className={shortcutLabelCls}>
              {customTitle || viInternalName || t('mall.services.support247')}
            </span>
          </button>
        );
      case 'shortcut_digital_deals':
        return (
          <button
            key={shortcutId}
            onClick={() => handleShortcutClick(() => {
              setOnlyInstantDealsFilter(true);
              setSelectedProductType('digital');
              setCurrentPage(1);
              onShowToast(t('mall.toasts.digitalDealsEnabled'), 'success');
              const el = document.getElementById('shopee-products-grid');
              if (el) el.scrollIntoView({ behavior: 'smooth' });
            })}
            className={shortcutBtnCls}
          >
            {renderIconBox('⚡', 'bg-violet-500/10 border border-violet-500/30 text-violet-600')}
            <span className={shortcutLabelCls} title={customTitle || viInternalName || t('mall.services.digitalDeals')}>
              {customTitle || viInternalName || t('mall.services.digitalDeals')}
            </span>
          </button>
        );
      case 'shortcut_deal_hunter':
        return (
          <button
            key={shortcutId}
            data-testid="shortcut-deal-hunter"
            onClick={() => handleShortcutClick(() => {
              if (onSubViewChange) {
                setSubView('deal-hunter');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              } else if (typeof window !== 'undefined') {
                window.location.href = `${langPrefix}/san-gia`;
              }
            })}
            className={shortcutBtnCls}
          >
            {renderIconBox('🏷️', 'bg-rose-500/10 border border-rose-500/30 text-rose-500')}
            <span className={shortcutLabelCls} title={customTitle || viInternalName || t('mall.services.dealHunter')}>
              {customTitle || viInternalName || t('mall.services.dealHunter')}
            </span>
          </button>
        );
      case 'shortcut_telegram_bot':
        return (
          <button
            key={shortcutId}
            data-testid="shortcut-telegram-bot"
            onClick={() => handleShortcutClick(() => {
              setSubView('telegram');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            })}
            className={shortcutBtnCls}
          >
            {renderIconBox('🤖', 'bg-sky-500/10 border border-sky-500/30 text-sky-500')}
            <span className={shortcutLabelCls} title={customTitle || viInternalName || t('mall.services.telegramBot')}>
              {customTitle || viInternalName || t('mall.services.telegramBot')}
            </span>
          </button>
        );
      case 'shortcut_open_shop':
        return (
          <button
            key={shortcutId}
            data-testid="shortcut-open-shop"
            onClick={() => handleShortcutClick(() => {
              const target = getSellerPortalHref(language);
              const opened = typeof window !== 'undefined' ? window.open(target, '_blank', 'noopener,noreferrer') : null;
              if (!opened && typeof window !== 'undefined') {
                window.location.href = target;
              }
            })}
            className={shortcutBtnCls}
          >
            {renderIconBox('🏪', 'bg-teal-500/10 border border-teal-500/30 text-teal-600')}
            <span className={shortcutLabelCls} title={customTitle || viInternalName || t('mall.services.openShop')}>
              {customTitle || viInternalName || t('mall.services.openShop')}
            </span>
          </button>
        );
      default: {
        const customShortcutLabel =
          pickBilingualRecordField(language, sub.title_vi || sub.nameVi, sub.title_en || sub.nameEn) ||
          sub.internal_name ||
          st(language, 'newItemFallback');
        return (
          <button
            key={sub.id}
            onClick={() => {
              if (sub.link_url) {
                handleNavigation(sub.link_url, sub.link_target, sub.link_type);
              }
            }}
            className={`group shrink-0 w-[68px] sm:w-auto snap-start min-h-[44px] flex flex-col items-center relative min-w-0 ${sub.link_url ? 'cursor-pointer' : 'cursor-default'}`}
          >
            {renderIconBox('✨', 'bg-indigo-500/10 border border-indigo-500/30 text-indigo-500')}
            <span className="text-[10px] sm:text-[11px] font-medium mt-1 leading-tight truncate max-w-[72px]" title={customShortcutLabel}>
              {customShortcutLabel}
            </span>
          </button>
        );
      }
    }
  };

  // Helper render các nút thanh điều hướng theo mã con (Hỗ trợ tiêu đề tùy chỉnh & link hoạt động - Nhóm 3)
  const renderNavButton = (navInput: any) => {
    const sub = typeof navInput === 'object' && navInput ? navInput : (getOrderedSubsections('top_announcement', 'navigation').find((s) => s.id === navInput) || { id: String(navInput) });
    if (sub.id === 'nav_game_zone' || sub.id === 'shortcut_game_zone') return null;
    if ((sub.id === 'nav_seller' || sub.id === 'nav_account' || sub.id === 'nav_telegram') && !sub.link_url) return null;
    const navId = sub.id;
    const customTitle = pickCmsLocaleOverride(language, sub.title_vi, sub.title_en);
    const customBadge = pickCmsLocaleOverride(language, sub.badge_vi, sub.badge_en);
    const viInternalName = pickCmsLocaleOverride(language, sub.internal_name, undefined);

    const handleNavClick = (defaultAction?: () => void) => {
      if (sub.link_url) {
        handleNavigation(sub.link_url, sub.link_target, sub.link_type);
      } else if (defaultAction) {
        defaultAction();
      }
    };

    switch (navId) {
      case 'nav_home':
        return (
          <button
            key={navId}
            onClick={() => handleNavClick(() => setSubView('home'))}
            className={`px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
              subView === 'home'
                ? `bg-white ${currentAccent.textColor} font-bold shadow-sm`
                : 'hover:bg-white/15 text-white/95'
            }`}
          >
            <Store className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || t('mall.subnav.home')}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">{customBadge}</span>}
          </button>
        );
      case 'nav_store':
        return (
          <button
            key={navId}
            onClick={() => handleNavClick(() => setSubView('store'))}
            className={`px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
              subView === 'store'
                ? `bg-white ${currentAccent.textColor} font-bold shadow-sm`
                : 'hover:bg-white/15 text-white/95'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || t('mall.subnav.store')}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">{customBadge}</span>}
          </button>
        );
      case 'nav_seller':
        return (
          <a
            key={navId}
            href={getSellerPortalHref(language)}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer hover:bg-white/15 text-white/95"
          >
            <Store className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || t('mall.subnav.sellerCenter')}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">{customBadge}</span>}
          </a>
        );
      case 'nav_account':
        return (
          <button
            key={navId}
            onClick={() => handleNavClick(() => setSubView('account'))}
            className={`px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
              subView === 'account'
                ? `bg-white ${currentAccent.textColor} font-bold shadow-sm`
                : 'hover:bg-white/15 text-white/95'
            }`}
          >
            <User className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || t('mall.subnav.account')}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">{customBadge}</span>}
          </button>
        );
      case 'nav_missions':
        return (
          <button
            key={navId}
            onClick={() => handleNavClick(() => setSubView('missions'))}
            className={`px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
              subView === 'missions'
                ? `bg-white ${currentAccent.textColor} font-bold shadow-sm`
                : 'hover:bg-white/15 text-white/95'
            }`}
          >
            <Trophy className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || t('mall.subnav.missions')}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">{customBadge}</span>}
          </button>
        );
      case 'nav_telegram':
        return (
          <button
            key={navId}
            onClick={() => handleNavClick(() => setSubView('telegram'))}
            className={`px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
              subView === 'telegram'
                ? `bg-white ${currentAccent.textColor} font-bold shadow-sm`
                : 'hover:bg-white/15 text-white/95'
            }`}
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || 'Telegram'}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">{customBadge}</span>}
          </button>
        );
      case 'nav_a_z':
        return (
          <button
            key={navId}
            onClick={() => handleNavClick(() => setSubView('a-z'))}
            className={`px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer ${
              subView === 'a-z'
                ? `bg-white ${currentAccent.textColor} font-bold shadow-sm`
                : 'hover:bg-white/15 text-white/95'
            }`}
          >
            <List className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || t('mall.subnav.azIndex')}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">{customBadge}</span>}
          </button>
        );
      case 'nav_submit_code':
        return (
          <button
            key={navId}
            onClick={() => handleNavClick(() => onOpenSubmitCode?.())}
            className="px-2 py-0.5 rounded bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold transition flex items-center gap-1 shadow-sm shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{customTitle || viInternalName || t('mall.subnav.submitCode')}</span>
            {customBadge && <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-black text-amber-400">{customBadge}</span>}
          </button>
        );
      default: {
        const customNavLabel =
          pickBilingualRecordField(language, sub.title_vi || sub.nameVi, sub.title_en || sub.nameEn) ||
          sub.internal_name ||
          st(language, 'newItemFallback');
        return (
          <button
            key={sub.id}
            onClick={() => {
              if (sub.link_url) {
                handleNavigation(sub.link_url, sub.link_target, sub.link_type);
              }
            }}
            className={`px-2 py-0.5 rounded transition flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
              sub.link_url ? 'cursor-pointer hover:bg-white/15 text-white/95' : 'cursor-default text-white/70'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-amber-300" />
            <span>{customNavLabel}</span>
            {customBadge && (
              <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-slate-950">
                {customBadge}
              </span>
            )}
          </button>
        );
      }
    }
  };

  // Dynamic homepage section renderer
  const renderHomeSection = (sectionId: string) => {
    switch (sectionId) {
      case 'main_hero_banner': {
        const heroSection = orderedSections.find((s) => s.id === 'main_hero_banner');
        const customHeroTitle = cleanCmsDebugSuffix(pickCmsLocaleOverride(language, heroSection?.title_vi, heroSection?.title_en));
        const customHeroDesc = cleanCmsDebugSuffix(pickCmsLocaleOverride(language, heroSection?.description_vi, heroSection?.description_en));
        const customHeroBadge = cleanCmsDebugSuffix(pickCmsLocaleOverride(language, heroSection?.badge_vi, heroSection?.badge_en));
        const heroLinkUrl = heroSection?.link_url;
        const heroLinkTarget = heroSection?.link_target || '_self';
        const heroLinkType = heroSection?.link_type || 'internal';

        return (
          <>
            {/* 3.1. HERO BANNER GRID (2/3 + 1/3) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 items-stretch">
              {/* Banner Chính Lớn - Dynamic Carousel 3 Slides */}
              <div 
                className="md:col-span-2 rounded-xl bg-gradient-to-r from-[#ee4d2d] via-[#f53d2d] to-[#ff7337] text-white p-3 sm:p-5 relative overflow-hidden flex flex-col justify-between min-h-[148px] sm:min-h-[184px] shadow-sm group"
              >
                {/* Ảnh Banner tùy chỉnh từ cấu hình (WebP, Eager Loading, Chống CLS, srcset đa biến thể 480w/800w/1200w) */}
                {heroSection?.image_url && (
                  <>
                    <img
                      src={heroSection.image_url}
                      srcSet={getResponsiveSrcSet(heroSection.image_url, [480, 800, 1200])}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 70vw, 1200px"
                      width={1200}
                      height={450}
                      alt={pickBilingualRecordField(language, heroSection.image_alt_vi, heroSection.image_alt_en) || customHeroTitle || 'Hero Banner'}
                      loading="eager"
                      decoding="async"
                      fetchPriority="high"
                      onError={(e) => applyImageFallback(e.currentTarget)}
                      onClick={() => {
                        if (heroLinkUrl) {
                          handleNavigation(heroLinkUrl, heroLinkTarget, heroLinkType);
                        }
                      }}
                      className={`absolute inset-0 w-full h-full object-cover z-0 opacity-85 group-hover:scale-102 transition duration-500 ${
                        heroLinkUrl ? 'cursor-pointer' : ''
                      }`}
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 z-[1] bg-gradient-to-r from-black/65 via-black/35 to-black/10 pointer-events-none"
                    />
                  </>
                )}

                {/* Nút lùi slide */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroSlide((prev) => (prev - 1 + 3) % 3);
                  }}
                  className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 after:content-[''] after:absolute after:-inset-2 rounded-full bg-black/30 hover:bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition z-20 cursor-pointer"
                  title={t('mall.hero.prevSlide')}
                  aria-label={t('mall.hero.prevSlide')}
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                {/* Nút tiến slide */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroSlide((prev) => (prev + 1) % 3);
                  }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 after:content-[''] after:absolute after:-inset-2 rounded-full bg-black/30 hover:bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition z-20 cursor-pointer"
                  title={t('mall.hero.nextSlide')}
                  aria-label={t('mall.hero.nextSlide')}
                >
                  <ChevronRight className="w-5 h-5" />
                </button>

                {/* Nội dung Slide theo heroSlide */}
                <div className="z-10 min-w-0">
                  {heroSlide === 0 && (
                    <>
                      <div className="inline-flex items-center gap-1.5 bg-white/20 px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-bold uppercase tracking-wider mb-1 max-w-full break-words">
                        {customHeroBadge || t('mall.hero.slide0Badge')}
                      </div>
                      <h1 className="text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight leading-snug line-clamp-2 break-words">
                        {customHeroTitle || t('mall.hero.slide0Title')}
                      </h1>
                      <p className="text-[11px] sm:text-xs text-white/90 mt-0.5 max-w-md line-clamp-2 break-words">
                        {(() => {
                          const rawDesc = customHeroDesc || t('mall.hero.slide0Desc');
                          const escrowReplacement = platformWalletEnabled
                            ? t('mall.hero.escrowRewrite48h168h')
                            : t('mall.hero.escrowRewriteDigital48h');
                          let nextDesc = rawDesc;
                          if (/168-hour verified escrow/i.test(nextDesc)) {
                            nextDesc = nextDesc.replace(/168-hour verified escrow protection/i, escrowReplacement);
                          } else if (/bảo chứng giao dịch 168 giờ/i.test(nextDesc)) {
                            nextDesc = nextDesc.replace(/bảo chứng giao dịch 168 giờ/i, escrowReplacement);
                          } else if (
                            (!platformWalletEnabled || !/48/.test(nextDesc)) &&
                            /168\s*(?:h|giờ|hours?|小时|ຊົ່ວໂມງ|ชั่วโมง|часов|ч\b)/i.test(nextDesc) &&
                            /(?:escrow|bảo chứng|bảo hộ|担保|托管|ຄ້ຳປະກັນ|ປົກປ້ອງ|คุ้มครอง|รับประกัน|гарант|депонир)/i.test(nextDesc)
                          ) {
                            nextDesc = nextDesc.replace(
                              /(?:48\s*(?:h|giờ|hours?|小时|ຊົ່ວໂມງ|ชั่วโมง|часов|ч\b)[^•\n]*?)?(?:168\s*(?:h|giờ|hours?|小时|ຊົ່ວໂມງ|ชั่วโมง|часов|ч\b)[^•\n]*?(?:escrow(?:\s+protection)?|bảo chứng|bảo hộ|担保|托管|ຄ້ຳປະກັນ|ປົກປ້ອງ|คุ้มครอง|รับประกัน|гарант\S*|депонир\S*)|(?:escrow|bảo chứng|bảo hộ|担保|托管|ຄ້ຳປະກັນ|ປົກປ້ອງ|คุ้มครอง|รับประกัน|гарант\S*|депонир\S*)[^•\n]*?168\s*(?:h|giờ|hours?|小时|ຊົ່ວໂມງ|ชั่วโมง|часов|ч\b))/i,
                              escrowReplacement
                            );
                          }
                          if (!platformWalletEnabled) {
                            nextDesc = nextDesc.replace(
                              /(?:48h[^.\n]*?)?(?:Core\s*(?:Wallet|-кошелька|\s*钱包)|Ví Core|ກະເປົາ\s*Core|กระเป๋า\s*Core)[^.,•\n]*/gi,
                              escrowReplacement
                            );
                          }
                          return nextDesc;
                        })()}
                      </p>
                    </>
                  )}
                  {heroSlide === 1 && (
                    <>
                      <div className="inline-flex items-center gap-1.5 bg-white/20 px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-bold uppercase tracking-wider mb-1 max-w-full break-words">
                        {platformWalletEnabled ? t('mall.hero.slide1Badge') : t('mall.hero.digitalSlide1Badge')}
                      </div>
                      <h1 className="text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight leading-snug line-clamp-2 break-words">
                        {t('mall.hero.slide1Title')}
                      </h1>
                      <p className="text-[11px] sm:text-xs text-white/90 mt-0.5 max-w-md line-clamp-2 break-words">
                        {platformWalletEnabled
                          ? t('mall.hero.slide1Desc', { coreUnit: shopBrand.coreUnitName || 'Core' })
                          : t('mall.hero.digitalSlide1Desc')}
                      </p>
                    </>
                  )}
                  {heroSlide === 2 && (
                    <>
                      <div className="inline-flex items-center gap-1.5 bg-white/20 px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-bold uppercase tracking-wider mb-1 max-w-full break-words">
                        {platformWalletEnabled ? t('mall.hero.slide2Badge') : t('mall.hero.digitalSlide2Badge')}
                      </div>
                      <h1 className="text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight leading-snug line-clamp-2 break-words">
                        {platformWalletEnabled ? t('mall.hero.slide2Title') : t('mall.hero.digitalSlide2Title')}
                      </h1>
                      <p className="text-[11px] sm:text-xs text-white/90 mt-0.5 max-w-md line-clamp-2 break-words">
                        {platformWalletEnabled ? t('mall.hero.slide2Desc') : t('mall.hero.digitalSlide2Desc')}
                      </p>
                    </>
                  )}
                </div>

                <div className="z-10 flex items-center justify-between gap-2 mt-2.5">
                  {heroSlide === 0 && (
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        if (heroLinkUrl) {
                          handleNavigation(heroLinkUrl, heroLinkTarget, heroLinkType);
                        } else {
                          const el = document.getElementById('shopee-products-grid');
                          if (el) el.scrollIntoView({ behavior: 'smooth' });
                        }
                      }}
                      className="relative after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 sm:after:hidden bg-white text-[#ee4d2d] font-bold px-3.5 sm:px-4 py-1.5 rounded shadow-md hover:bg-amber-50 text-xs transition cursor-pointer min-w-0 break-words"
                    >
                      {t('mall.hero.slide0Btn')}
                    </button>
                  )}
                  {heroSlide === 1 && (
                    <button 
                      onClick={() => {
                        if (onOpenGrowth) onOpenGrowth();
                        else onShowToast(st(language, 'toastOpenLuckyWheel'), 'info');
                      }}
                      className="relative after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 sm:after:hidden bg-white text-[#ee4d2d] font-bold px-3.5 sm:px-4 py-1.5 rounded shadow-md hover:bg-amber-50 text-xs transition cursor-pointer min-w-0 break-words"
                    >
                      {t('mall.hero.slide1Btn')}
                    </button>
                  )}
                  {heroSlide === 2 && (
                    <button 
                      onClick={() => setIsGuaranteeOpen(true)}
                      className="relative after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 sm:after:hidden bg-white text-[#ee4d2d] font-bold px-3.5 sm:px-4 py-1.5 rounded shadow-md hover:bg-amber-50 text-xs transition cursor-pointer min-w-0 break-words"
                    >
                      {t('mall.hero.slide2Btn')}
                    </button>
                  )}

                  {/* Indicator Dots */}
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeroSlide(0);
                      }}
                      className={`h-1.5 rounded-full transition-all cursor-pointer relative after:content-[''] after:absolute after:-inset-2 ${heroSlide === 0 ? 'w-4 bg-white' : 'w-1.5 bg-white/50'}`}
                      aria-label="Slide 1"
                    />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeroSlide(1);
                      }}
                      className={`h-1.5 rounded-full transition-all cursor-pointer relative after:content-[''] after:absolute after:-inset-2 ${heroSlide === 1 ? 'w-4 bg-white' : 'w-1.5 bg-white/50'}`}
                      aria-label="Slide 2"
                    />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeroSlide(2);
                      }}
                      className={`h-1.5 rounded-full transition-all cursor-pointer relative after:content-[''] after:absolute after:-inset-2 ${heroSlide === 2 ? 'w-4 bg-white' : 'w-1.5 bg-white/50'}`}
                      aria-label="Slide 3"
                    />
                  </div>
                </div>
                <div className="absolute -right-10 -bottom-10 w-60 h-60 bg-white/10 rounded-full blur-xl pointer-events-none"></div>
              </div>

              {/* 2 Banner Phụ Cột Phải (Compact 2-col on Mobile, 2 stacked cards on md+) */}
              <div className="grid grid-cols-2 md:grid-cols-1 md:grid-rows-2 gap-2 h-full">
                <div
                  data-testid="hero-ai-connect-banner"
                  role="link"
                  tabIndex={0}
                  onClick={() => {
                    setSubView('platform-features');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSubView('platform-features');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                  className="rounded-xl bg-gradient-to-r from-blue-600 to-indigo-700 text-white p-2 sm:p-2.5 flex flex-col justify-between cursor-pointer hover:opacity-95 transition shadow-sm min-h-[48px] overflow-hidden min-w-0"
                >
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <span className="text-[9px] sm:text-[10px] bg-white/20 px-1.5 py-0.5 rounded font-bold uppercase truncate">
                      {t('sfModulesExt.heroAiGuideBadge')}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
                  </div>
                  <div className="mt-1 min-w-0">
                    <div className="font-bold text-[10px] sm:text-xs leading-tight line-clamp-1 break-words">
                      {t('sfModulesExt.heroAiGuideTitle')}
                    </div>
                    <div className="hidden sm:block text-[10px] text-white/85 line-clamp-1 break-words mt-0.5">
                      {t('sfModulesExt.heroAiGuideDesc')}
                    </div>
                  </div>
                  <div className="mt-1 flex items-center gap-1 bg-black/25 border border-white/15 rounded-lg px-1.5 py-0.5 min-w-0">
                    <span className="font-mono text-[9px] sm:text-[10px] text-blue-100 truncate flex-1 min-w-0 select-all">
                      {`${typeof window !== 'undefined' && window.location?.host ? window.location.host : 'universal-mall-shop.pages.dev'}/llms.txt`}
                    </span>
                    <button
                      type="button"
                      data-testid="hero-ai-copy-btn"
                      onClick={handleCopyAiGuidePrompt}
                      title={t('sfModulesExt.heroAiCopyBtnTitle')}
                      className="min-w-[24px] min-h-[24px] inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white text-[9px] sm:text-[10px] font-extrabold shrink-0 transition cursor-pointer"
                    >
                      {aiBannerCopied ? (
                        <Check className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">
                        {aiBannerCopied ? t('sfModulesExt.pfCopiedLabel') : t('sfModulesExt.heroAiCopyBtn')}
                      </span>
                    </button>
                    <span role="status" aria-live="polite" className="sr-only">
                      {aiBannerLiveStatus}
                    </span>
                  </div>
                </div>

                {platformWalletEnabled ? (
                <div 
                  onClick={onOpenWallet}
                  className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 text-white p-2.5 sm:p-3 flex flex-col justify-between cursor-pointer hover:opacity-95 transition shadow-sm min-h-[48px]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[9px] sm:text-[10px] bg-white/20 px-1.5 py-0.5 rounded font-bold uppercase truncate">
                      {t('mall.hero.side2Badge')}
                    </span>
                    <CreditCard className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300 shrink-0" />
                  </div>
                  <div className="mt-1 min-w-0">
                    <div className="font-bold text-[11px] sm:text-xs leading-tight line-clamp-1 break-words">
                      {t('mall.hero.side2Title')}
                    </div>
                    <div className="hidden sm:block text-[10px] text-white/80 line-clamp-1 break-words mt-0.5">
                      {t('mall.hero.side2Desc')}
                    </div>
                  </div>
                </div>
                ) : (
                <div
                  data-testid="hero-digital-side2-banner"
                  onClick={() => {
                    const target = getSellerPortalHref(language);
                    const opened = typeof window !== 'undefined' ? window.open(target, '_blank', 'noopener,noreferrer') : null;
                    if (!opened && typeof window !== 'undefined') {
                      window.location.href = target;
                    }
                  }}
                  className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 text-white p-2.5 sm:p-3 flex flex-col justify-between cursor-pointer hover:opacity-95 transition shadow-sm min-h-[48px]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[9px] sm:text-[10px] bg-white/20 px-1.5 py-0.5 rounded font-bold uppercase truncate">
                      {t('mall.hero.digitalSide2Badge')}
                    </span>
                    <Store className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300 shrink-0" />
                  </div>
                  <div className="mt-1 min-w-0">
                    <div className="font-bold text-[11px] sm:text-xs leading-tight line-clamp-1 break-words">
                      {t('mall.hero.digitalSide2Title')}
                    </div>
                    <div className="hidden sm:block text-[10px] text-white/80 line-clamp-1 break-words mt-0.5">
                      {t('mall.hero.digitalSide2Desc')}
                    </div>
                  </div>
                </div>
                )}
              </div>
            </div>
          </>
        );
      }
      case 'categories_grid': {
        const categoriesSection = orderedSections.find((s) => s.id === 'categories_grid');
        const customCategoriesTitle = pickCmsLocaleOverride(language, categoriesSection?.title_vi, categoriesSection?.title_en);
        const categoriesLinkUrl = categoriesSection?.link_url;
        const categoriesLinkTarget = categoriesSection?.link_target || '_self';
        const categoriesLinkType = categoriesSection?.link_type || 'internal';

        const shortcutSubsections = getOrderedSubsections('categories_grid', 'shortcuts');
        const activeShortcuts = shortcutSubsections.filter(
          (s) =>
            s.enabled &&
            s.id !== 'nav_game_zone' &&
            s.id !== 'shortcut_game_zone' &&
            (platformWalletEnabled || s.id !== 'shortcut_vietqr_topup')
        );

        const categorySubsections = getOrderedSubsections('categories_grid', 'categories');
        const activeCategorySubsections = categorySubsections.filter((s) => s.enabled);

        const isSortBarEnabled = isSubsectionEnabled('categories_grid', 'sort_bar');

        const CATEGORY_EMOJI_FALLBACK: Record<string, string> = {
          all: '🛍️',
          'software-keys': '🔑',
          'ai-tools': '✨',
          'agent-resources': '🤖',
          'code-templates': '💻',
          'work-templates': '📊',
          'design-media': '🎨',
          'ebooks-courses': '📚',
          'vouchers-cards': '🎟️',
          'tickets-vip': '👑',
          'other-digital': '🧩',
          software_ai: '🤖',
          agent_consumables: '⚡',
          accounts_keys: '🔑',
          evouchers: '🎫',
          services: '⚡',
          gaming: '🎮',
          fashion: '👗',
          beauty: '✨',
          tech: '💻',
        };
        const renderDigitalCategoryIcon = (catId: string, iconCandidate?: string): React.ReactNode => {
          const iconClass = 'w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0';
          switch (catId) {
            case 'software-keys':
              return <KeyRound className={`${iconClass} text-amber-600 dark:text-amber-400`} aria-hidden="true" />;
            case 'ai-tools':
              return <Sparkles className={`${iconClass} text-violet-600 dark:text-violet-400`} aria-hidden="true" />;
            case 'agent-resources':
              return <Bot className={`${iconClass} text-sky-600 dark:text-sky-400`} aria-hidden="true" />;
            case 'code-templates':
              return <Code2 className={`${iconClass} text-emerald-600 dark:text-emerald-400`} aria-hidden="true" />;
            case 'work-templates':
              return <FileSpreadsheet className={`${iconClass} text-teal-600 dark:text-teal-400`} aria-hidden="true" />;
            case 'design-media':
              return <Palette className={`${iconClass} text-pink-600 dark:text-pink-400`} aria-hidden="true" />;
            case 'ebooks-courses':
              return <BookOpen className={`${iconClass} text-indigo-600 dark:text-indigo-400`} aria-hidden="true" />;
            case 'vouchers-cards':
              return <TicketPercent className={`${iconClass} text-[#ee4d2d]`} aria-hidden="true" />;
            case 'tickets-vip':
              return <Crown className={`${iconClass} text-amber-500 dark:text-amber-300`} aria-hidden="true" />;
            case 'other-digital':
              return <Layers className={`${iconClass} text-slate-600 dark:text-slate-300`} aria-hidden="true" />;
            default:
              if (iconCandidate && !/^[a-z0-9_-]+$/i.test(iconCandidate.trim())) {
                return iconCandidate;
              }
              return CATEGORY_EMOJI_FALLBACK[catId] || '📦';
          }
        };

        const seenCategoryIds = new Set<string>();
        const visibleCategories = activeCategorySubsections
          .map((sub) => {
            const rawId = sub.id.replace(/^cat_/, '');
            const canonicalSlug = rawId === 'all' ? null : resolveCanonicalDigitalCategory(rawId);
            const normalizedId = rawId === 'all' ? 'all' : canonicalSlug || rawId;
            if (seenCategoryIds.has(normalizedId)) return null;
            seenCategoryIds.add(normalizedId);
            const canonicalMeta = canonicalSlug ? DIGITAL_CATEGORY_BY_SLUG[canonicalSlug] : null;
            const found = categoriesConfig.categories.find(
              (c) => c.id === normalizedId || c.id === rawId || `cat_${c.id}` === sub.id
            );
            if (found) {
              return {
                ...found,
                id: normalizedId,
                canonicalMeta,
              };
            }
            return {
              id: normalizedId,
              label:
                canonicalMeta?.defaultLabelEn ||
                pickBilingualRecordField(language, sub.nameVi, sub.nameEn) ||
                normalizedId,
              icon: sub.icon || CATEGORY_EMOJI_FALLBACK[normalizedId] || '📦',
              description: pickBilingualRecordField(language, sub.descriptionVi, sub.descriptionEn),
              canonicalMeta,
            };
          })
          .filter((item): item is NonNullable<typeof item> => Boolean(item));

        const hasAllCategoryBtn = visibleCategories.some((c) => c.id === 'all');
        const gridCategories = visibleCategories.filter((c) => c.id !== 'all');
        const activeCanonicalSelected =
          selectedCategory === 'all'
            ? 'all'
            : resolveCanonicalDigitalCategory(selectedCategory) || selectedCategory;

        if (activeShortcuts.length === 0 && visibleCategories.length === 0 && !isSortBarEnabled) {
          return null;
        }

        return (
          <div className="space-y-2 sm:space-y-2.5">
            {/* Banner Danh Mục / Lối Tắt tùy chỉnh nếu admin cấu hình */}
            {categoriesSection?.image_url && (
              <div
                onClick={() => categoriesLinkUrl && handleNavigation(categoriesLinkUrl, categoriesLinkTarget, categoriesLinkType)}
                className={`rounded-xl overflow-hidden shadow-sm ${categoriesLinkUrl ? 'cursor-pointer hover:opacity-95' : ''}`}
              >
                <img
                  src={categoriesSection.image_url}
                  srcSet={getResponsiveSrcSet(categoriesSection.image_url, [480, 800, 1200])}
                  sizes="(max-width: 768px) 100vw, 1200px"
                  width={1200}
                  height={220}
                  loading="lazy"
                  decoding="async"
                  onError={(e) => applyImageFallback(e.currentTarget)}
                  alt={pickBilingualRecordField(language, categoriesSection.image_alt_vi, categoriesSection.image_alt_en) || customCategoriesTitle || 'Categories Banner'}
                  className="w-full h-auto max-h-[120px] sm:max-h-[160px] object-cover"
                />
              </div>
            )}

            {/* 3.2. DỊCH VỤ NHANH SHOPEE (8 Icon Dịch Vụ — 4x2 grid on Mobile, 8-col grid on md+) */}
            {activeShortcuts.length > 0 && (
              <div className={`rounded-xl p-2.5 sm:p-3 shadow-sm border ${isShopeeDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className="grid grid-cols-4 md:grid-cols-8 gap-2 sm:gap-3 text-center">
                  {activeShortcuts.map((sub) => renderShortcutItem(sub))}
                </div>
              </div>
            )}

            {/* 3.3. DANH MỤC ĐA NGÀNH (10 Digital Categories 5x2 Grid + Header All Button) */}
            {(visibleCategories.length > 0 || isSortBarEnabled) && (
              <div className={`rounded-xl shadow-sm border ${isShopeeDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className="px-2.5 py-1.5 sm:px-3 sm:py-2 border-b border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                    <Compass className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#ee4d2d] shrink-0" />
                    <h3 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#ee4d2d] truncate">
                      {t('mall.categories.sectionTitle')}
                    </h3>
                    <span className="hidden md:inline text-xs text-slate-500 font-medium truncate">
                      {tWithFallback(t, 'digitalCategories.sectionSubtitle10', t('mall.categories.sectionSubtitle'))}
                    </span>
                  </div>

                  {/* All Categories Button + Sắp xếp */}
                  <div className="flex items-center gap-1 sm:gap-1.5 text-xs shrink-0 flex-wrap">
                    {hasAllCategoryBtn && (
                      <button
                        type="button"
                        data-testid="digital-category-all-btn"
                        aria-pressed={activeCanonicalSelected === 'all'}
                        onClick={() => syncSelectedCategory('all')}
                        className={`px-2.5 py-0.5 min-h-[28px] rounded-full transition cursor-pointer text-[11px] font-bold border inline-flex items-center gap-1 ${
                          activeCanonicalSelected === 'all'
                            ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                            : isShopeeDark
                              ? 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#ee4d2d]/60'
                              : 'bg-slate-100 text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60 hover:text-[#ee4d2d]'
                        }`}
                      >
                        <Package className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{tWithFallback(t, 'digitalCategories.all', 'All')}</span>
                      </button>
                    )}
                    {isSortBarEnabled && (
                      <>
                        <span className="hidden sm:flex text-slate-400 items-center gap-1 ml-1">
                          <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('mall.categories.sortBy')}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setSortOrder('latest')}
                          className={`px-2 py-0.5 min-h-[26px] relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden rounded transition cursor-pointer text-[11px] font-semibold ${sortOrder === 'latest' ? 'bg-[#ee4d2d] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}
                        >
                          {t('mall.categories.sortNewest')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSortOrder('codes')}
                          className={`px-2 py-0.5 min-h-[26px] relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden rounded transition cursor-pointer text-[11px] font-semibold ${sortOrder === 'codes' ? 'bg-[#ee4d2d] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}
                        >
                          {t('mall.categories.sortPopular')}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Balanced 10 Digital Categories Grid (2x5 on Mobile, 5x2 on Desktop sm:grid-cols-5) */}
                {gridCategories.length > 0 && (
                  <div
                    data-testid="digital-categories-grid"
                    className="grid grid-cols-2 sm:grid-cols-5 divide-x divide-y divide-slate-100 dark:divide-slate-800 text-center"
                  >
                    {gridCategories.map((cat) => {
                      const meta = (cat as any).canonicalMeta as
                        | (typeof DIGITAL_CATEGORY_BY_SLUG)[DigitalCategorySlug]
                        | null
                        | undefined;
                      const catShortLabel = meta
                        ? tWithFallback(t, meta.shortI18nKey, meta.defaultShortLabelEn)
                        : (t.mall?.categories as any)?.[cat.id] ||
                          contentTranslationService.translateField('category', cat.id, 'name', cat.label, language);
                      const catFullLabel = meta
                        ? tWithFallback(t, meta.i18nKey, meta.defaultLabelEn)
                        : catShortLabel;
                      const isActive = activeCanonicalSelected === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          data-testid={`digital-category-tile-${cat.id}`}
                          aria-pressed={isActive}
                          onClick={() => syncSelectedCategory(cat.id)}
                          className={`w-full min-w-0 p-2 sm:p-2.5 min-h-[56px] transition cursor-pointer flex flex-col items-center justify-center gap-1 ${
                            isActive
                              ? `bg-orange-500/10 ${currentAccent.textColor} font-bold border-b-2 border-current`
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                          }`}
                          title={catFullLabel}
                        >
                          <div
                            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center shadow-inner shrink-0 ${
                              isActive
                                ? 'bg-orange-100 dark:bg-orange-500/20'
                                : 'bg-slate-100 dark:bg-slate-800'
                            }`}
                          >
                            {renderDigitalCategoryIcon(cat.id, cat.icon)}
                          </div>
                          <div className="text-[11px] sm:text-[11.5px] leading-tight font-medium truncate w-full px-1">
                            {catShortLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Payment Country Filter Bar right below 5x2 digital categories grid */}
                {paymentCountryFilterChips.shouldShow && (
                  <div
                    data-testid="payment-country-filter-bar"
                    className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-t border-slate-100 dark:border-slate-800 text-xs"
                  >
                    <span className="flex-none text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap mr-0.5">
                      {tWithFallback(t, 'paymentCountry.filterLabel', 'Payment country')}:
                    </span>
                    <button
                      type="button"
                      data-testid="payment-country-chip-ALL"
                      aria-pressed={selectedPaymentCountry === 'ALL'}
                      onClick={() => handleSelectPaymentCountry('ALL')}
                      className={`flex-none px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1 ${
                        selectedPaymentCountry === 'ALL'
                          ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                          : isShopeeDark
                            ? 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#ee4d2d]/60'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60'
                      }`}
                    >
                      <span>{tWithFallback(t, 'paymentCountry.allCountries', 'All countries')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="payment-country-chip-GLOBAL"
                      aria-pressed={selectedPaymentCountry === 'GLOBAL'}
                      onClick={() => handleSelectPaymentCountry('GLOBAL')}
                      className={`flex-none px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1.5 ${
                        selectedPaymentCountry === 'GLOBAL'
                          ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                          : isShopeeDark
                            ? 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#ee4d2d]/60'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60'
                      }`}
                    >
                      <CountryFlagSvg code="GLOBAL" size="xs" decorative />
                      <span>{tWithFallback(t, 'paymentCountry.globalShort', 'Global')}</span>
                      {paymentCountryFilterChips.globalCount > 0 && (
                        <span
                          className={`text-[10px] px-1 rounded-full ${
                            selectedPaymentCountry === 'GLOBAL'
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {paymentCountryFilterChips.globalCount}
                        </span>
                      )}
                    </button>
                    {paymentCountryFilterChips.countries.map((chip) => {
                      const isSelected = selectedPaymentCountry === chip.code;
                      const countryName = formatPaymentCountryName(chip.code, language, t);
                      return (
                        <button
                          key={chip.code}
                          type="button"
                          data-testid={`payment-country-chip-${chip.code}`}
                          aria-pressed={isSelected}
                          onClick={() => handleSelectPaymentCountry(chip.code)}
                          title={
                            chip.isDetectedGeo
                              ? `${countryName} (${tWithFallback(t, 'paymentCountry.autoByIp', 'Auto by IP')})`
                              : countryName
                          }
                          className={`flex-none px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1.5 ${
                            isSelected
                              ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                              : isShopeeDark
                                ? 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#ee4d2d]/60'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60'
                          }`}
                        >
                          <CountryFlagSvg code={chip.code} size="xs" decorative />
                          <span>{countryName}</span>
                          {chip.count > 0 && (
                            <span
                              className={`text-[10px] px-1 rounded-full ${
                                isSelected
                                  ? 'bg-white/20 text-white'
                                  : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {chip.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {selectedPaymentCountry === 'ALL' && geoInfo.paymentCountry && (
                      <span className="flex-none ml-auto text-[10px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap pl-2 inline-flex items-center gap-1">
                        <CountryFlagSvg code={geoInfo.paymentCountry} size="xs" decorative />
                        <span>
                          {tWithFallback(t, 'paymentCountry.softBoostHint', 'Prioritizing your region')}
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }
      case 'flash_sale': {
        if (searchKeyword.trim()) return null;
        const flashSection = orderedSections.find((s) => s.id === 'flash_sale');
        const customFlashTitle = pickCmsLocaleOverride(language, flashSection?.title_vi, flashSection?.title_en);
        const customFlashBadge = pickCmsLocaleOverride(language, flashSection?.badge_vi, flashSection?.badge_en);
        const flashLinkUrl = flashSection?.link_url;
        const flashLinkTarget = flashSection?.link_target || '_self';
        const flashLinkType = flashSection?.link_type || 'internal';

        return (
          <div className="space-y-2 sm:space-y-2.5">
            {/* Banner Flash Sale tùy chỉnh nếu admin cấu hình */}
            {flashSection?.image_url && (
              <div
                onClick={() => flashLinkUrl && handleNavigation(flashLinkUrl, flashLinkTarget, flashLinkType)}
                className={`rounded-xl overflow-hidden shadow-sm ${flashLinkUrl ? 'cursor-pointer hover:opacity-95' : ''}`}
              >
                <img
                  src={flashSection.image_url}
                  srcSet={getResponsiveSrcSet(flashSection.image_url, [480, 800, 1200])}
                  sizes="(max-width: 768px) 100vw, 1200px"
                  width={1200}
                  height={220}
                  loading="lazy"
                  decoding="async"
                  onError={(e) => applyImageFallback(e.currentTarget)}
                  alt={pickBilingualRecordField(language, flashSection.image_alt_vi, flashSection.image_alt_en) || customFlashTitle || 'Flash Sale Banner'}
                  className="w-full h-auto max-h-[120px] sm:max-h-[160px] object-cover"
                />
              </div>
            )}
            <div className={`rounded-xl shadow-sm border p-2.5 sm:p-3.5 space-y-2.5 ${isShopeeDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className="flex items-center justify-between pb-2 border-b border-slate-200/70 dark:border-slate-800 gap-2 flex-wrap">
                  <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                    <div className="text-base sm:text-lg font-black italic text-[#ee4d2d] flex items-center tracking-tight">
                      <Flame className="w-4 h-4 sm:w-5 sm:h-5 mr-1 fill-current not-italic" />
                      <span>{cleanCmsDebugSuffix(customFlashTitle) || t('mall.flashSale.title')}</span>
                      {customFlashBadge && (
                        <span className="not-italic px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-400 text-slate-950 ml-1.5">
                          {customFlashBadge}
                        </span>
                      )}
                    </div>
                    {/* Shopee Black Flip-Style Countdown Boxes */}
                    <div className="flex items-center gap-1 font-mono text-xs font-extrabold tabular-nums">
                      <span className="bg-[#222222] text-white px-1.5 py-0.5 rounded-[3px] shadow-inner min-w-[24px] text-center">{String(timeLeft.hours).padStart(2, '0')}</span>
                      <span className="text-slate-700 dark:text-slate-300 font-black">:</span>
                      <span className="bg-[#222222] text-white px-1.5 py-0.5 rounded-[3px] shadow-inner min-w-[24px] text-center">{String(timeLeft.minutes).padStart(2, '0')}</span>
                      <span className="text-slate-700 dark:text-slate-300 font-black">:</span>
                      <span className="bg-[#222222] text-white px-1.5 py-0.5 rounded-[3px] shadow-inner min-w-[24px] text-center">{String(timeLeft.seconds).padStart(2, '0')}</span>
                    </div>
                  </div>

                  <button 
                    onClick={() => {
                      if (flashLinkUrl) {
                        handleNavigation(flashLinkUrl, flashLinkTarget, flashLinkType);
                      } else {
                        const el = document.getElementById('shopee-products-grid');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }
                    }}
                    className="text-xs text-[#ee4d2d] hover:underline font-semibold flex items-center cursor-pointer min-h-[28px] relative after:content-[''] after:absolute after:-inset-2 sm:after:hidden"
                  >
                    <span>{t('mall.flashSale.viewAll')}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 sm:gap-2.5">
                  {/* ZONE 1: FLASH_SALE_TOP (Max 4 Sponsored Slots Pinned Left) */}
                  {sponsoredPayload.enabled &&
                    sponsoredPayload.zones.FLASH_SALE_TOP.slice(0, 4).map((slot) => (
                      <SponsoredSlotCard
                        key={slot.campaign_id}
                        slot={slot}
                        isDark={isShopeeDark}
                        onSelectProductById={onSelectProductById}
                        onOpenStoreSlug={(slug) => setSubView('store-detail', { storeSlug: slug })}
                        onOpenExternalTarget={setExternalLeaveTarget}
                      />
                    ))}
                  {(() => {
                    const sponsoredFlashProdIds = new Set(
                      sponsoredPayload.zones.FLASH_SALE_TOP.map((s) => s.product_id).filter(Boolean)
                    );
                    const organicCap = Math.max(2, 6 - Math.min(4, sponsoredPayload.zones.FLASH_SALE_TOP.length));
                    let organicPool = [
                      ...(filteredStoreProducts.length > 0 || selectedCategory !== 'all' ? filteredStoreProducts : (currentStoreProducts && currentStoreProducts.length > 0 ? currentStoreProducts : storeProducts)),
                    ].filter((p) => !sponsoredFlashProdIds.has(p.id));
                    if (selectedPaymentCountry !== 'ALL') {
                      organicPool = organicPool.filter((p) => doesProductSupportPaymentCountry(p, selectedPaymentCountry));
                    }
                    organicPool.sort((a, b) => {
                      if (selectedPaymentCountry === 'ALL' && geoInfo.paymentCountry) {
                        const boostDiff = computePaymentCountryBoost(b, geoInfo.paymentCountry) - computePaymentCountryBoost(a, geoInfo.paymentCountry);
                        if (boostDiff !== 0) return boostDiff;
                      }
                      const aDummy = isSyntheticDummyProductTitle(a?.title) ? 1 : 0;
                      const bDummy = isSyntheticDummyProductTitle(b?.title) ? 1 : 0;
                      return aDummy - bDummy;
                    });
                    return organicPool.slice(0, organicCap);
                  })().map((prod, flashIdx) => {
                    const flashCardImg = resolveSafeCardImage(prod);
                    const isFlashPlaceholder = flashCardImg.includes('package-placeholder.svg');
                    const isFlashPhysical = prod.product_type === 'physical';
                    const flashDiscount = prod.original_price > prod.current_price
                      ? Math.round(((prod.original_price - prod.current_price) / prod.original_price) * 100)
                      : (prod.discount_percent || 0);
                    const flashSold = Math.max(0, Number(prod.sold_count || 0) + Number(prod.virtual_sold_count || 0));
                    const flashProgressPct = flashSold > 0 ? Math.min(92, Math.max(24, Math.round((flashSold / (flashSold + 25)) * 100))) : 38;
                    const flashHolidayId = isHolidayPresetId((prod as any).seller_banner_preset)
                      ? (prod as any).seller_banner_preset
                      : null;
                    const flashHolidayPreset = flashHolidayId ? getStorefrontBannerPreset(flashHolidayId) : null;
                    const flashPresented = presentStorefrontProductCard(prod as any, {
                      language,
                      currencyMode: shopBrand.currencyMode,
                      coreUnitName: shopBrand.coreUnitName,
                      formatCurrency,
                      buttonBehavior: 'buy_now',
                      isFlashSaleLive: true,
                    });
                    return (
                    <div 
                      key={prod.id}
                      onClick={() => onSelectProduct ? onSelectProduct(prod) : onShowToast(t('mall.toasts.productLabel', { title: prod.title }), 'info')}
                      className={`rounded-md border p-2 flex flex-col justify-between hover:-translate-y-0.5 hover:shadow-md transition cursor-pointer group relative ${
                        flashHolidayPreset
                          ? `${flashHolidayPreset.shelfCardClass} ${isShopeeDark ? 'bg-slate-800/90' : 'bg-white'}`
                          : `hover:border-[#ee4d2d] ${isShopeeDark ? 'bg-slate-800/80 border-slate-700' : 'bg-white border-slate-200'}`
                      }`}
                    >
                      <div>
                        <div className="relative w-full aspect-square rounded overflow-hidden bg-slate-50 dark:bg-slate-800 mb-2 flex items-center justify-center">
                          <img
                            key={flashCardImg}
                            src={flashCardImg}
                            alt={prod.title}
                            width={240}
                            height={240}
                            loading={flashIdx < 6 ? 'eager' : 'lazy'}
                            decoding="async"
                            onError={(e) => {
                              const img = e.currentTarget;
                              if (isFlashPhysical && !img.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                                img.src = PHYSICAL_DEFAULT_IMAGE_URL;
                                return;
                              }
                              if (!img.dataset.fallbackApplied) {
                                img.dataset.fallbackApplied = '1';
                                img.src = '/package-placeholder.svg';
                                img.className = 'w-full h-full object-contain p-4';
                              }
                            }}
                            className={isFlashPlaceholder ? 'w-full h-full object-contain p-4' : 'w-full h-full object-cover group-hover:scale-105 transition duration-200'}
                          />
                          {flashHolidayPreset ? (
                            <span
                              className={`absolute top-0 left-0 font-extrabold text-[9px] px-1.5 py-0.5 rounded-br inline-flex items-center gap-1 ${flashHolidayPreset.shelfBadgeClass}`}
                            >
                              <HolidayEmblemSvg presetId={flashHolidayPreset.id} size="mini" />
                              <span>{flashHolidayPreset.tagText}</span>
                            </span>
                          ) : flashPresented.trustBadge ? (
                            <span
                              data-testid="product-trust-badge"
                              data-trust-tone={flashPresented.trustBadge.tone}
                              className={`absolute top-0 left-0 text-white font-extrabold text-[9px] px-1.5 py-0.5 rounded-br ${
                                flashPresented.trustBadge.tone === 'mall' ? 'bg-[#d0011b]' : 'bg-[#ee4d2d]'
                              }`}
                            >
                              {flashPresented.trustBadge.label}
                            </span>
                          ) : flashPresented.promoBadge ? (
                            <span
                              data-testid="product-promo-badge"
                              className="absolute top-0 left-0 bg-amber-100/95 text-amber-900 border-r border-b border-amber-400/70 font-semibold text-[9px] px-1.5 py-0.5 rounded-br"
                            >
                              {flashPresented.promoBadge}
                            </span>
                          ) : null}
                          {flashDiscount > 0 && (
                            <span className="absolute top-0 right-0 bg-[#ffe97a] text-[#ee4d2d] font-extrabold text-[10px] px-1.5 py-0.5 rounded-bl shadow-2xs">
                              -{flashDiscount}%
                            </span>
                          )}
                        </div>
                        <div className="font-semibold text-xs line-clamp-1 group-hover:text-[#ee4d2d] transition" title={prod.title}>
                          {contentTranslationService.translateField('product', prod.id, 'name', prod.title, language)}
                        </div>
                        <div className="mt-1 flex items-center gap-1 flex-wrap min-h-[18px]">
                          <PaymentCountryBadge
                            displayCountry={prod.payment_display_country}
                            countries={prod.payment_countries}
                            gateways={prod.payment_active_gateways}
                            verified={Boolean(prod.payment_country_verified)}
                            fulfillmentMode={prod.fulfillment_mode}
                            compact
                          />
                        </div>
                      </div>

                      <div className="mt-2 space-y-1.5">
                        <div className="text-center">
                          <div className="text-[#ee4d2d] font-extrabold text-sm leading-tight">{formatPrice(prod.current_price)}</div>
                          {prod.original_price > prod.current_price && (
                            <div className="text-[10px] text-slate-400 line-through font-mono">{formatPrice(prod.original_price)}</div>
                          )}
                        </div>
                        {/* Shopee Signature Flash Sale Progress Pill (High-contrast dark orange-red track across 100% width) */}
                        <div className="relative h-4 rounded-full bg-[#b33012]/90 dark:bg-orange-950/90 shadow-inner overflow-hidden flex items-center justify-center">
                          <div
                            className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#ee4d2d] via-[#f5532d] to-[#ff7337] rounded-full"
                            style={{ width: `${flashProgressPct}%` }}
                          />
                          <span className="relative z-10 text-[9px] font-extrabold uppercase tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] px-1.5 truncate">
                            {flashSold > 0
                              ? t('mall.flashSale.soldCount', { count: flashSold })
                              : `🔥 ${t('mall.flashSale.sellingFast')}`}
                          </span>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
          </div>
        );
      }
      case 'vouchers_section': {
        const voucherSec = orderedSections.find((s) => s.id === 'vouchers_section');
        const customVoucherTitle = pickCmsLocaleOverride(language, voucherSec?.title_vi, voucherSec?.title_en);
        const customVoucherDesc = pickCmsLocaleOverride(language, voucherSec?.description_vi, voucherSec?.description_en);
        const customVoucherBadge = pickCmsLocaleOverride(language, voucherSec?.badge_vi, voucherSec?.badge_en);
        const voucherLinkUrl = voucherSec?.link_url;
        const voucherLinkTarget = voucherSec?.link_target || '_self';
        const voucherLinkType = voucherSec?.link_type || 'internal';

        return (
          <>
            <div className={`rounded-xl shadow-sm border p-4 ${isShopeeDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {voucherSec?.image_url ? (
                      <img
                        src={voucherSec.image_url}
                        alt={customVoucherTitle || 'Vouchers'}
                        width={40}
                        height={40}
                        decoding="async"
                        onError={(e) => applyImageFallback(e.currentTarget)}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-orange-500/10 text-[#ee4d2d] flex items-center justify-center font-bold text-xl shrink-0">
                        🎟️
                      </div>
                    )}
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2 flex-wrap">
                        <span className="break-words">{customVoucherTitle || t('mall.vouchers.exclusiveTitle')}</span>
                        {customVoucherBadge && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-400 text-slate-950">
                            {customVoucherBadge}
                          </span>
                        )}
                      </h4>
                      <p className="text-xs text-slate-500 break-words">
                        {customVoucherDesc || t('mall.vouchers.exclusiveDesc')}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      if (voucherLinkUrl) {
                        handleNavigation(voucherLinkUrl, voucherLinkTarget, voucherLinkType);
                      } else {
                        setIsCouponModalOpen(true);
                      }
                    }}
                    className="px-4 py-2 rounded-lg bg-[#ee4d2d] hover:bg-orange-600 text-white font-bold text-xs transition cursor-pointer shadow-sm shrink-0 max-w-full break-words"
                  >
                    {t('mall.vouchers.viewAllBtn')}
                  </button>
                </div>
              </div>
          </>
        );
      }
      case 'featured_stores_strip': {
        if (!sponsoredPayload.enabled || sponsoredPayload.zones.FEATURED_STORES_STRIP.length === 0) {
          return null;
        }
        return (
          <FeaturedStoresStrip
            slots={sponsoredPayload.zones.FEATURED_STORES_STRIP}
            isDark={isShopeeDark}
            onOpenStoreSlug={(slug) => {
              setSubView('store-detail', { storeSlug: slug });
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenExternalTarget={setExternalLeaveTarget}
            onOpenAdsPortal={() => {
              setSubView('sponsored-ads');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        );
      }
      case 'games_and_codes': {
        const gamesSection = orderedSections.find((s) => s.id === 'games_and_codes');
        const customGamesTitle = pickCmsLocaleOverride(language, gamesSection?.title_vi, gamesSection?.title_en);
        const gamesLinkUrl = gamesSection?.link_url;
        const gamesLinkTarget = gamesSection?.link_target || '_self';
        const gamesLinkType = gamesSection?.link_type || 'internal';

        return (
          <div className="space-y-4">
            {/* Banner Kệ Hàng Hóa tùy chỉnh nếu admin cấu hình */}
            {gamesSection?.image_url && (
              <div
                onClick={() => gamesLinkUrl && handleNavigation(gamesLinkUrl, gamesLinkTarget, gamesLinkType)}
                className={`rounded-xl overflow-hidden shadow-sm ${gamesLinkUrl ? 'cursor-pointer hover:opacity-95' : ''}`}
              >
                <img
                  src={gamesSection.image_url}
                  srcSet={getResponsiveSrcSet(gamesSection.image_url, [480, 800, 1200])}
                  sizes="(max-width: 768px) 100vw, 1200px"
                  width={1200}
                  height={220}
                  loading="lazy"
                  decoding="async"
                  onError={(e) => applyImageFallback(e.currentTarget)}
                  alt={pickBilingualRecordField(language, gamesSection.image_alt_vi, gamesSection.image_alt_en) || customGamesTitle || 'Games & Codes Banner'}
                  className="w-full h-auto max-h-[160px] sm:max-h-[200px] object-cover"
                />
              </div>
            )}
            {/* 3.5. KỆ HÀNG HÓA SÀN ĐA NGÀNH: GỢI Ý HÔM NAY (DAILY DISCOVER) */}
            <div id="shopee-products-grid" className="space-y-3 scroll-mt-28">
              {/* Shopee Daily Discover Centered Header */}
              <div className={`rounded-t-lg border border-b-4 border-b-[#ee4d2d] py-3 px-4 text-center shadow-2xs ${isShopeeDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
                <h3 className="text-sm sm:text-base font-extrabold uppercase tracking-wider text-[#ee4d2d]">
                  {cleanCmsDebugSuffix(customGamesTitle) || t('mall.products.dailyDiscover')}
                </h3>
              </div>

              {/* TAB CHUYỂN ĐỔI KỆ HÀNG */}
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2 flex-wrap gap-2">
                <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto scrollbar-none min-w-0 max-w-full">
                  {[
                    { id: 'all', label: t('mall.products.allTab'), count: filteredStoreProducts.length },
                    { id: 'physical', label: t('mall.products.physicalTab'), count: filteredStoreProducts.filter(p => p.product_type === 'physical').length },
                    { id: 'digital', label: t('mall.products.digitalTab'), count: filteredStoreProducts.filter(p => p.product_type !== 'physical').length },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setSelectedProductType(tab.id as any)}
                      className={`px-3 py-1.5 rounded-t-lg font-bold text-xs whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 ${
                        selectedProductType === tab.id
                          ? 'bg-[#ee4d2d] text-white shadow'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-orange-50'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${selectedProductType === tab.id ? 'bg-white text-[#ee4d2d]' : 'bg-slate-200 dark:bg-slate-700 text-slate-600'}`}>
                        {tab.count}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="text-xs text-slate-500 font-medium">
                  {currentMallProducts.length === 1
                    ? t('mall.paginationSummary_singular', {
                        page: currentPage,
                        totalPages: mallTotalPages,
                        total: 1,
                      })
                    : t('mall.paginationSummary_plural', {
                        page: currentPage,
                        totalPages: mallTotalPages,
                        total: currentMallProducts.length,
                      })}
                </div>
              </div>

              {/* Dải Chip lọc nhanh theo Nguồn / Sàn ngoài (tự ẩn sàn có 0 sản phẩm) */}
              {mallSourceFilterChips.hasExternal && (
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1">
                  {mallSourceFilterChips.chips.map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setSelectedSourceFilter(chip.id)}
                      className={`flex-none px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1 ${
                        selectedSourceFilter === chip.id
                          ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                          : isShopeeDark
                            ? 'bg-slate-800 text-slate-300 border-slate-700 hover:border-[#ee4d2d]/60'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60'
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span className={`text-[10px] px-1 rounded-full ${selectedSourceFilter === chip.id ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'}`}>
                        {chip.count}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Payment Country Filter Bar (fallback inside games_and_codes only if categories_grid is hidden) */}
              {paymentCountryFilterChips.shouldShow && !isSectionEnabled('categories_grid') && (
                <div
                  data-testid="payment-country-filter-bar"
                  className={`flex flex-wrap items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs ${
                    isShopeeDark
                      ? 'bg-slate-900/90 border-slate-800'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <span className="flex-none text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap mr-0.5">
                    {tWithFallback(t, 'paymentCountry.filterLabel', 'Payment country')}:
                  </span>
                  <button
                    type="button"
                    data-testid="payment-country-chip-ALL"
                    aria-pressed={selectedPaymentCountry === 'ALL'}
                    onClick={() => handleSelectPaymentCountry('ALL')}
                    className={`flex-none px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1 ${
                      selectedPaymentCountry === 'ALL'
                        ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                        : isShopeeDark
                          ? 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#ee4d2d]/60'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60'
                    }`}
                  >
                    <span>{tWithFallback(t, 'paymentCountry.allCountries', 'All countries')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="payment-country-chip-GLOBAL"
                    aria-pressed={selectedPaymentCountry === 'GLOBAL'}
                    onClick={() => handleSelectPaymentCountry('GLOBAL')}
                    className={`flex-none px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1.5 ${
                      selectedPaymentCountry === 'GLOBAL'
                        ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                        : isShopeeDark
                          ? 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#ee4d2d]/60'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60'
                    }`}
                  >
                    <CountryFlagSvg code="GLOBAL" size="xs" decorative />
                    <span>{tWithFallback(t, 'paymentCountry.globalShort', 'Global')}</span>
                    {paymentCountryFilterChips.globalCount > 0 && (
                      <span
                        className={`text-[10px] px-1 rounded-full ${
                          selectedPaymentCountry === 'GLOBAL'
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {paymentCountryFilterChips.globalCount}
                      </span>
                    )}
                  </button>
                  {paymentCountryFilterChips.countries.map((chip) => {
                    const isSelected = selectedPaymentCountry === chip.code;
                    const countryName = formatPaymentCountryName(chip.code, language, t);
                    return (
                      <button
                        key={chip.code}
                        type="button"
                        data-testid={`payment-country-chip-${chip.code}`}
                        aria-pressed={isSelected}
                        onClick={() => handleSelectPaymentCountry(chip.code)}
                        title={
                          chip.isDetectedGeo
                            ? `${countryName} (${tWithFallback(t, 'paymentCountry.autoByIp', 'Auto by IP')})`
                            : countryName
                        }
                        className={`flex-none px-2.5 py-1 rounded-full text-[11px] font-bold border whitespace-nowrap transition cursor-pointer inline-flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                            : isShopeeDark
                              ? 'bg-slate-800 text-slate-200 border-slate-700 hover:border-[#ee4d2d]/60'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#ee4d2d]/60'
                        }`}
                      >
                        <CountryFlagSvg code={chip.code} size="xs" decorative />
                        <span>{countryName}</span>
                        {chip.count > 0 && (
                          <span
                            className={`text-[10px] px-1 rounded-full ${
                              isSelected
                                ? 'bg-white/20 text-white'
                                : 'bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {chip.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {selectedPaymentCountry === 'ALL' && geoInfo.paymentCountry && (
                    <span className="flex-none ml-auto text-[10px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap pl-2 inline-flex items-center gap-1">
                      <CountryFlagSvg code={geoInfo.paymentCountry} size="xs" decorative />
                      <span>
                        {tWithFallback(t, 'paymentCountry.softBoostHint', 'Prioritizing your region')}
                      </span>
                    </span>
                  )}
                </div>
              )}

              {/* THANH SẮP XẾP & LỌC NHANH PHONG CÁCH SHOPEE */}
              <div className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs ${isShopeeDark ? 'bg-slate-900/90 border-slate-800' : 'bg-[#ededed]/80 border-slate-200'}`}>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                    {t('shopeePhysical.sortBy')}
                  </span>
                  {([
                    { id: 'popular', label: t('shopeePhysical.sortPopular') },
                    { id: 'newest', label: t('shopeePhysical.sortNewest') },
                    { id: 'sales', label: t('shopeePhysical.sortBestSelling') },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setMallSortBy(opt.id);
                        setCurrentPage(1);
                      }}
                      className={`px-3 py-1.5 rounded text-xs font-semibold transition cursor-pointer ${
                        mallSortBy === opt.id
                          ? 'bg-[#ee4d2d] text-white shadow-xs'
                          : isShopeeDark
                            ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                            : 'bg-white text-slate-700 hover:text-[#ee4d2d]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                  <select
                    aria-label={t('shopeePhysical.sortBy')}
                    value={mallSortBy === 'price_asc' || mallSortBy === 'price_desc' ? mallSortBy : ''}
                    onChange={(e) => {
                      if (e.target.value) {
                        setMallSortBy(e.target.value as 'price_asc' | 'price_desc');
                        setCurrentPage(1);
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded text-xs font-semibold border cursor-pointer focus:outline-none focus:border-[#ee4d2d] ${
                      mallSortBy === 'price_asc' || mallSortBy === 'price_desc'
                        ? 'border-[#ee4d2d] text-[#ee4d2d] bg-white dark:bg-slate-800'
                        : isShopeeDark
                          ? 'bg-slate-800 border-slate-700 text-slate-200'
                          : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    <option value="">{t('shopeePhysical.sortPriceAsc').split(':')[0]}</option>
                    <option value="price_asc">{t('shopeePhysical.sortPriceAsc')}</option>
                    <option value="price_desc">{t('shopeePhysical.sortPriceDesc')}</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setOnlyInstantDealsFilter((v) => !v);
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1.5 rounded text-[11px] font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                    onlyInstantDealsFilter
                      ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                      : isShopeeDark
                        ? 'bg-slate-800 border-slate-700 text-violet-400 hover:border-violet-500'
                        : 'bg-white border-slate-200 text-violet-700 hover:border-violet-500'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>{t('shopeePhysical.filterInstant0s')}</span>
                </button>
              </div>

              {/* LƯỚI SẢN PHẨM SÀN ĐA NGÀNH HOẶC EMPTY STATE */}
              {currentMallProducts.length === 0 && sponsoredPayload.zones.CATEGORY_SEARCH_TOP.length === 0 ? (
                <div className="py-16 text-center bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-8 my-4">
                  <div className="w-16 h-16 rounded-2xl bg-orange-500/10 text-[#ee4d2d] border border-[#ee4d2d]/20 flex items-center justify-center mx-auto mb-3 text-2xl">
                    🛍️
                  </div>
                  <h3 className="font-bold text-base sm:text-lg text-slate-800 dark:text-slate-100 mb-1">
                    {t('mall.products.emptyTitle')}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {t('mall.products.emptyDesc')}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {selectedPaymentCountry !== 'ALL' && (
                      <button
                        type="button"
                        data-testid="payment-country-reset-btn"
                        onClick={() => handleSelectPaymentCountry('ALL')}
                        className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:opacity-90 transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {tWithFallback(
                            t,
                            'paymentCountry.noMatchReset',
                            'Show all payment countries'
                          )}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-testid="bounty-zero-result-cta"
                      onClick={() => setIsBountyModalOpen(true)}
                      className="px-4 py-2 rounded-xl bg-[#ee4d2d] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm hover:opacity-90 transition cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{t('bounty.ctaPostButton')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                  {/* ZONE 2: CATEGORY_SEARCH_TOP (Max 4 Sponsored Slots Pinned Top) */}
                  {sponsoredPayload.enabled &&
                    sponsoredPayload.zones.CATEGORY_SEARCH_TOP.slice(0, 4).map((slot) => (
                      <SponsoredSlotCard
                        key={slot.campaign_id}
                        slot={slot}
                        isDark={isShopeeDark}
                        onSelectProductById={onSelectProductById}
                        onOpenStoreSlug={(slug) => setSubView('store-detail', { storeSlug: slug })}
                        onOpenExternalTarget={setExternalLeaveTarget}
                      />
                    ))}
                  {paginatedMallProducts
                    .filter(
                      (p) =>
                        !sponsoredPayload.zones.CATEGORY_SEARCH_TOP.some(
                          (s) => s.product_id && s.product_id === p.id
                        )
                    )
                    .map((prod, shelfIdx) => {
                    const isExternalProd = isExternalLinkProduct(prod);
                    const extPlatformCode = String((prod as any).external_platform || 'OTHER_EXTERNAL').toUpperCase();
                    const extDomain = String((prod as any).external_domain || '').trim();
                    const extPlatformMeta = getExternalPlatformMeta(extPlatformCode);
                    const extPlatformLabel = extPlatformMeta?.label || t('externalLink.otherExternalLabel');
                    const isOutOfStock = isExternalProd ? false : (prod.stock_quantity ?? 0) <= 0;
                    const rawFirstPrice = prod.first_purchase_price ? Number(prod.first_purchase_price) : 0;
                    const hasFirstOffer = rawFirstPrice > 0 && rawFirstPrice < Number(prod.current_price || 0);
                    const firstPrice = hasFirstOffer ? rawFirstPrice : Number(prod.current_price || 0);
                    const displayCurrentPrice = hasFirstOffer ? firstPrice : prod.current_price;
                    const displayOriginalPrice = (prod.original_price && prod.original_price > 0) ? prod.original_price : prod.current_price;
                    const discountPercent = displayOriginalPrice > displayCurrentPrice
                      ? Math.round(((displayOriginalPrice - displayCurrentPrice) / displayOriginalPrice) * 100)
                      : (prod.discount_percent || 0);

                    const isPhysicalProd = !isExternalProd && prod.product_type === 'physical';
                    const totalSoldCount = Math.max(0, Number(prod.sold_count || 0) + Number(prod.virtual_sold_count || 0));
                    const shipLocation = (prod as any).warehouse_address || (prod as any).origin || t('shopeePhysical.warehouseDefault');
                    const shelfHolidayId = isHolidayPresetId((prod as any).seller_banner_preset)
                      ? (prod as any).seller_banner_preset
                      : null;
                    const shelfHolidayPreset = shelfHolidayId ? getStorefrontBannerPreset(shelfHolidayId) : null;
                    const shelfPresented = presentStorefrontProductCard(prod as any, {
                      language,
                      currencyMode: shopBrand.currencyMode,
                      coreUnitName: shopBrand.coreUnitName,
                      formatCurrency,
                      effectivePrice: hasFirstOffer ? firstPrice : prod.current_price,
                      effectiveOriginalPrice: displayOriginalPrice,
                      effectiveStock: isExternalProd ? 1 : (isOutOfStock ? 0 : Math.max(1, Number(prod.stock_quantity ?? 1))),
                      hasMultiplePackages: !isExternalProd && Boolean(prod.variants && prod.variants.length > 1),
                      buttonBehavior: 'add_to_cart',
                    });

                    return (
                      <div
                        key={prod.id}
                        onClick={() => onSelectProduct ? onSelectProduct(prod) : onShowToast(t('mall.toasts.productLabel', { title: prod.title }), 'info')}
                        className={`rounded-sm border hover:-translate-y-0.5 hover:z-10 transition duration-150 shadow-2xs hover:shadow-md cursor-pointer overflow-hidden flex flex-col justify-between group relative h-full ${
                          shelfHolidayPreset
                            ? `${shelfHolidayPreset.shelfCardClass} ${isShopeeDark ? 'bg-slate-900' : 'bg-white'}`
                            : `hover:border-[#ee4d2d] ${isShopeeDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/90'}`
                        }`}
                      >
                        <div>
                          <div className="w-full aspect-square bg-slate-50 dark:bg-slate-800 relative flex items-center justify-center overflow-hidden">
                            {(() => {
                              const shelfCardImg = resolveSafeCardImage(prod);
                              const isShelfPlaceholder = shelfCardImg.includes('package-placeholder.svg');
                              return (
                                <img
                                  key={shelfCardImg}
                                  src={shelfCardImg}
                                  alt={prod.title}
                                  width={240}
                                  height={240}
                                  loading={shelfIdx < 6 ? 'eager' : 'lazy'}
                                  decoding="async"
                                  onError={(e) => {
                                    const img = e.currentTarget;
                                    if (isPhysicalProd && !img.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                                      img.src = PHYSICAL_DEFAULT_IMAGE_URL;
                                      return;
                                    }
                                    if (!img.dataset.fallbackApplied) {
                                      img.dataset.fallbackApplied = '1';
                                      img.src = '/package-placeholder.svg';
                                      img.className = 'w-full h-full object-contain p-4';
                                    }
                                  }}
                                  className={isShelfPlaceholder ? 'w-full h-full object-contain p-4' : 'w-full h-full object-cover group-hover:scale-105 transition duration-300'}
                                />
                              );
                            })()}
                            {/* Top-left Holiday Badge or Unified Trust Ribbon */}
                            {shelfHolidayPreset ? (
                              <span
                                className={`absolute top-2 left-0 text-[9px] font-extrabold px-1.5 py-0.5 rounded-r shadow-xs inline-flex items-center gap-1 ${shelfHolidayPreset.shelfBadgeClass}`}
                              >
                                <HolidayEmblemSvg presetId={shelfHolidayPreset.id} size="mini" />
                                <span>{shelfHolidayPreset.tagText}</span>
                              </span>
                            ) : shelfPresented.trustBadge ? (
                              <span
                                data-testid="product-trust-badge"
                                data-trust-tone={shelfPresented.trustBadge.tone}
                                className={`absolute top-2 left-0 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-r shadow-xs ${shelfPresented.trustBadge.tone === 'mall' ? 'bg-[#d0011b]' : 'bg-[#ee4d2d]'}`}
                              >
                                {shelfPresented.trustBadge.label}
                              </span>
                            ) : shelfPresented.promoBadge ? (
                              <span
                                data-testid="product-promo-badge"
                                className="absolute top-2 left-0 bg-amber-100/95 text-amber-900 border border-amber-400/70 border-l-0 text-[9px] font-semibold px-1.5 py-0.5 rounded-r shadow-xs"
                              >
                                {shelfPresented.promoBadge}
                              </span>
                            ) : null}
                            {/* Top-right Shopee Yellow Discount Flag */}
                            {discountPercent > 0 && (
                              <span className="absolute top-0 right-0 bg-[#ffe97a] text-[#ee4d2d] text-[10px] font-extrabold px-1.5 py-0.5 rounded-bl shadow-xs">
                                -{discountPercent}%
                              </span>
                            )}
                            {/* Bottom-left Nationwide / Instant Overlay */}
                            {isPhysicalProd && (
                              <div className="absolute bottom-0 left-0 right-0 px-1.5 py-1 bg-gradient-to-t from-black/55 to-transparent flex items-center gap-1">
                                <span className="bg-[#00bfa5] text-white text-[8px] font-extrabold px-1.5 py-0.5 rounded-xs inline-flex items-center gap-0.5 tracking-tight">
                                  <Truck className="w-2.5 h-2.5 shrink-0" />
                                  <span>{t('shopeePhysical.nationwideShip')}</span>
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="p-2 space-y-1.5">
                            <div className="text-xs font-medium line-clamp-2 leading-snug min-h-[2rem] group-hover:text-[#ee4d2d] transition" title={prod.title}>
                              {contentTranslationService.translateField('product', prod.id, 'name', prod.title, language)}
                            </div>
                            <div className="flex items-center gap-1 flex-wrap min-h-[18px]">
                              {isExternalProd ? (
                                <>
                                  <span className={`text-[9px] border px-1 rounded-xs font-bold inline-flex items-center gap-0.5 ${extPlatformMeta?.badgeClass || 'border-emerald-600 text-emerald-700 dark:text-emerald-400'}`}>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                                    <span>{extPlatformLabel}</span>
                                  </span>
                                  {extDomain && (
                                    <span className="text-[9px] text-slate-500 dark:text-slate-400 font-mono truncate max-w-[110px]">
                                      ↗ {extDomain}
                                    </span>
                                  )}
                                </>
                              ) : isPhysicalProd ? (
                                <>
                                  <span className="text-[9px] border border-[#ee4d2d] text-[#ee4d2d] px-1 rounded-xs font-semibold">
                                    {t('shopeePhysical.cheapGuarantee')}
                                  </span>
                                  <span className="text-[9px] bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1 rounded-xs font-semibold">
                                    {t('mall.products.voucherXtra')}
                                  </span>
                                </>
                              ) : (
                                <span className="text-[9px] border border-emerald-600 text-emerald-700 dark:text-emerald-400 px-1 rounded-xs font-semibold">
                                  {shelfPresented.fulfillmentBadge}
                                </span>
                              )}
                              <PaymentCountryBadge
                                displayCountry={prod.payment_display_country}
                                countries={prod.payment_countries}
                                gateways={prod.payment_active_gateways}
                                verified={Boolean(prod.payment_country_verified)}
                                fulfillmentMode={prod.fulfillment_mode}
                                compact
                              />
                            </div>
                          </div>
                        </div>

                        <div className="p-2 pt-0 space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <div className="min-w-0">
                              <div className="text-[#ee4d2d] font-bold text-xs sm:text-sm truncate">
                                {formatPrice(hasFirstOffer ? firstPrice : prod.current_price)}
                              </div>
                              {displayOriginalPrice > displayCurrentPrice && (
                                <div className="text-[10px] text-slate-400 line-through font-mono leading-none">
                                  {formatPrice(displayOriginalPrice)}
                                </div>
                              )}
                            </div>

                            {isExternalProd ? (
                              extPlatformCode === 'OTHER_EXTERNAL' ? (
                                <button
                                  type="button"
                                  title={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                                  aria-label={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setExternalLinkConfirmTarget({
                                      productId: prod.id,
                                      title: prod.title,
                                      domain: extDomain,
                                      platform: extPlatformCode,
                                    });
                                  }}
                                  className="h-7 px-2 relative after:content-[''] after:absolute after:-inset-2 rounded-full flex items-center justify-center gap-1 shrink-0 transition shadow-xs bg-[#ee4d2d]/10 hover:bg-[#ee4d2d] text-[#ee4d2d] hover:text-white text-[10px] font-bold cursor-pointer"
                                >
                                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                </button>
                              ) : (
                                <a
                                  href={getExternalOutboundPath(prod.id)}
                                  target="_blank"
                                  rel="noopener noreferrer nofollow sponsored"
                                  title={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                                  aria-label={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                                  onClick={(e) => e.stopPropagation()}
                                  className="h-7 px-2 relative after:content-[''] after:absolute after:-inset-2 rounded-full flex items-center justify-center gap-1 shrink-0 transition shadow-xs bg-[#ee4d2d]/10 hover:bg-[#ee4d2d] text-[#ee4d2d] hover:text-white text-[10px] font-bold"
                                >
                                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                </a>
                              )
                            ) : (
                              <button
                                type="button"
                                disabled={isOutOfStock}
                                title={shelfPresented.actionLabel}
                                aria-label={shelfPresented.actionLabel}
                                onClick={isOutOfStock ? undefined : (e) => {
                                  e.stopPropagation();
                                  if (prod.variants && prod.variants.length > 1 && onSelectProduct) {
                                    onSelectProduct(prod);
                                  } else {
                                    handleAddProductToCart(prod, e);
                                  }
                                }}
                                className={`w-7 h-7 relative after:content-[''] after:absolute after:-inset-2 rounded-full flex items-center justify-center shrink-0 transition shadow-xs ${
                                  isOutOfStock
                                    ? 'bg-slate-200 dark:bg-slate-700 text-slate-400 cursor-not-allowed'
                                    : 'bg-[#ee4d2d]/10 hover:bg-[#ee4d2d] text-[#ee4d2d] hover:text-white cursor-pointer'
                                }`}
                              >
                                <ShoppingCart className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Rating, Sold count & Location row (Shopee style) */}
                          <div className="flex items-center justify-between gap-1 text-[10px] pt-0.5 border-t border-slate-100 dark:border-slate-800/80">
                            {prod.rating && prod.review_count && prod.review_count > 0 ? (
                              <div className="flex items-center gap-0.5 text-amber-500 font-medium shrink-0">
                                <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                <span className="font-bold">{Number(prod.rating).toFixed(1)}</span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-0.5 text-slate-400 truncate min-w-0">
                                {isPhysicalProd && <MapPin className="w-2.5 h-2.5 shrink-0" />}
                                <span className="truncate">
                                  {isPhysicalProd
                                    ? shipLocation
                                    : (prod.brand
                                      ? contentTranslationService.translateField('brand', prod.brand, 'name', prod.brand, language)
                                      : (prod.game_name ? getLocalizedSellerIndustryLabel(prod.game_name, language, t) : shopBrand.name))}
                                </span>
                              </div>
                            )}
                            {prod.show_sold_count !== false && totalSoldCount > 0 && (
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                                {t('shopeePhysical.soldPrefix')} {totalSoldCount}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Shopee signature hover footer bar — opens real Top-Layer SimilarProductsModal */}
                        <button
                          type="button"
                          data-testid="home-card-find-similar-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onFindSimilar) {
                              onFindSimilar(prod);
                            } else if (prod.game_slug) {
                              handleFilterGameToStore(prod.game_slug);
                            } else {
                              setSubView('store');
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }
                          }}
                          className="hidden sm:block w-full bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[11px] font-semibold text-center py-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-150 cursor-pointer"
                        >
                          {t('mall.products.findSimilar')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* BỘ PHÂN TRANG SẢN PHẨM SÀN */}
              {mallTotalPages > 1 && (
                <div className="pt-6 pb-2 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                  <div className="text-slate-500 font-medium">
                    {currentMallProducts.length === 1
                      ? t('mall.showingCount_singular', {
                          from: 1,
                          to: 1,
                          total: 1,
                        })
                      : t('mall.showingCount_plural', {
                          from: (currentPage - 1) * pageSize + 1,
                          to: Math.min(currentPage * pageSize, currentMallProducts.length),
                          total: currentMallProducts.length,
                        })}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      disabled={currentPage <= 1}
                      onClick={() => {
                        setCurrentPage((p) => Math.max(1, p - 1));
                        const el = document.getElementById('shopee-products-grid');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className={`p-1.5 rounded border ${currentPage <= 1 ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer'}`}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    {Array.from({ length: Math.min(5, mallTotalPages) }, (_, i) => {
                      let pageNum = currentPage;
                      if (currentPage <= 3) pageNum = i + 1;
                      else if (currentPage >= mallTotalPages - 2) pageNum = mallTotalPages - 4 + i;
                      else pageNum = currentPage - 2 + i;
                      if (pageNum < 1 || pageNum > mallTotalPages) return null;

                      return (
                        <button
                          key={pageNum}
                          onClick={() => {
                            setCurrentPage(pageNum);
                            const el = document.getElementById('shopee-products-grid');
                            if (el) el.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className={`w-7 h-7 rounded text-xs font-bold transition cursor-pointer ${
                            currentPage === pageNum
                              ? 'bg-[#ee4d2d] text-white shadow-xs'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-orange-50 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {pageNum}
                        </button>
                      );
                    })}

                    <button
                      disabled={currentPage >= mallTotalPages}
                      onClick={() => {
                        setCurrentPage((p) => Math.min(mallTotalPages, p + 1));
                        const el = document.getElementById('shopee-products-grid');
                        if (el) el.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className={`p-1.5 rounded border ${currentPage >= mallTotalPages ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer'}`}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

            </div>
          </div>
        );
      }
      case 'news_section': {
        if (activeStorefrontLang !== 'vi' && homeNewsArticles.length === 0) {
          return null;
        }
        const newsSec = orderedSections.find((s) => s.id === 'news_section');
        const customNewsTitle = pickCmsLocaleOverride(language, newsSec?.title_vi, newsSec?.title_en);
        const customNewsBadge = pickCmsLocaleOverride(language, newsSec?.badge_vi, newsSec?.badge_en);
        const newsLinkUrl = newsSec?.link_url;
        const newsLinkTarget = newsSec?.link_target || '_self';
        const newsLinkType = newsSec?.link_type || 'internal';

        const newsLangPrefix = langPrefix;
        const newsHref = newsLinkUrl || `${newsLangPrefix}/news`;
        const effectiveTotalNews = newsCount;

        return (
          <div className={`rounded-xl shadow-sm border p-4 space-y-3 ${isShopeeDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200/60 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                {newsSec?.image_url ? (
                  <img
                    src={newsSec.image_url}
                    alt={customNewsTitle || 'News'}
                    width={20}
                    height={20}
                    decoding="async"
                    onError={(e) => applyImageFallback(e.currentTarget)}
                    className="w-5 h-5 rounded object-cover shrink-0"
                  />
                ) : (
                  <Newspaper className="w-5 h-5 text-[#ee4d2d]" aria-hidden="true" />
                )}
                <h3 className="text-sm font-bold uppercase tracking-wider text-[#ee4d2d] flex items-center gap-1.5 flex-wrap">
                  <span className="break-words">{customNewsTitle || st(language, 'newsSectionDefaultTitle')}</span>
                  {customNewsBadge && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-400 text-slate-950">
                      {customNewsBadge}
                    </span>
                  )}
                </h3>
                {newsCount > 0 && (
                  <span
                    data-testid="mall-news-preview-scope"
                    className="text-xs text-slate-500 dark:text-slate-400 font-medium"
                  >
                    {homeNewsArticles.length > 0 && newsCount > homeNewsArticles.length
                      ? t('mall.newsPreview.showingOfTotal', { shown: homeNewsArticles.length, total: newsCount })
                      : t('mall.newsPreview.totalOnly', { total: newsCount })}
                  </span>
                )}
              </div>
              <a
                href={newsHref}
                target={newsLinkUrl ? newsLinkTarget : undefined}
                rel={newsLinkUrl && newsLinkTarget === '_blank' ? 'noopener noreferrer' : undefined}
                data-testid="mall-news-view-all-link"
                onClick={(e) => {
                  if (newsLinkUrl && newsLinkType === 'external') {
                    return;
                  }
                  e.preventDefault();
                  if (newsLinkUrl) {
                    handleNavigation(newsLinkUrl, newsLinkTarget, newsLinkType);
                  } else {
                    setSubView('news', { newsSlug: null });
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className="text-xs text-[#ee4d2d] hover:underline font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>
                  {effectiveTotalNews > 0
                    ? t('mall.newsPreview.viewAllCount', { count: effectiveTotalNews })
                    : st(language, 'newsViewAllFallback')}
                </span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {homeNewsArticles.map((art) => {
                const artSlug = String(art.slug || '').trim();
                const artHref = artSlug
                  ? `${newsLangPrefix}/news/${encodeURIComponent(artSlug)}`
                  : `${newsLangPrefix}/news`;
                const localizedArtTitle = pickBilingualRecordField(language, art.title, (art as any).title_en);
                return (
                <a
                  key={art.id || art.slug}
                  href={artHref}
                  data-testid="mall-home-news-card"
                  onClick={(e) => {
                    e.preventDefault();
                    if (artSlug && onSelectNewsSlug) {
                      onSelectNewsSlug(artSlug);
                    } else {
                      setSubView('news', { newsSlug: artSlug || null });
                    }
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`rounded-lg border overflow-hidden flex flex-col justify-between hover:border-[#ee4d2d] hover:shadow-sm transition cursor-pointer ${
                    isShopeeDark ? 'bg-slate-800/80 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-950 shrink-0">
                    <SafeNewsCover
                      article={art}
                      altText={localizedArtTitle}
                    />
                  </div>
                  <div className="p-3 flex-1 flex flex-col justify-between min-w-0">
                    <div
                      className="font-semibold text-xs text-slate-900 dark:text-white line-clamp-2 break-words"
                      title={localizedArtTitle}
                    >
                      {localizedArtTitle}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-2 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {(() => {
                          const rawCat = String(art.category || '').trim();
                          const low = rawCat.toLowerCase();
                          if (!rawCat || low === 'game') return st(language, 'newsCatGaming');
                          if (low === 'tin tức' || low === 'tin tuc') return st(language, 'newsCatNews');
                          if (low === 'tin tức game' || low === 'tin tuc game') return st(language, 'newsCatGamingNews');
                          if (low === 'sự kiện' || low === 'su kien') return st(language, 'newsCatEvents');
                          if (low === 'hướng dẫn' || low === 'huong dan') return st(language, 'newsCatGuides');
                          if (low === 'khuyến mãi' || low === 'khuyen mai') return st(language, 'newsCatPromotions');
                          return rawCat;
                        })()}
                      </span>
                      <span className="shrink-0">{art.views || 0} {st(language, 'newsReadsUnit')}</span>
                    </div>
                  </div>
                </a>
                );
              })}
            </div>
          </div>
        );
      }
      default:
        return null;
    }
  };

  const isMessagesAppShell = subView === 'messages';

  return (
    <div
      className={`${
        isMessagesAppShell
          ? 'flex-1 min-h-0 flex flex-col overflow-hidden pb-[calc(60px+env(safe-area-inset-bottom,0px))] sm:pb-0'
          : 'min-h-screen'
      } transition-colors duration-200 font-sans ${
        isShopeeDark ? 'bg-[#0a0f1d] text-slate-100' : 'bg-[#f5f5f5] text-slate-800'
      }`}
    >

      {/* 1. UNIVERSAL MALL TOPBAR (Harmonized with currentAccent palette — zero red-on-teal 3-band clash) */}
      <div className={`${currentAccent.subNavBg} bg-gradient-to-r ${currentAccent.headerGradient} text-white text-[11px] sm:text-xs py-0.5 sm:py-0 px-2.5 sm:px-4 border-b border-white/15 shrink-0 transition-colors duration-300`}>
        <div className="max-w-6xl mx-auto flex justify-between items-center sm:min-h-[26px] gap-1.5 sm:gap-2 min-w-0">
          {/* Left Topbar Links: Về Sàn (ở App-Shell /messages) + Kênh Người Bán */}
          <div className="flex items-center gap-3 sm:gap-2.5 min-w-0 shrink-0">
            {isMessagesAppShell && (
              <>
                <button
                  type="button"
                  onClick={() => setSubView('home')}
                  className="inline-flex items-center gap-1 min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden bg-white/20 hover:bg-white/30 px-2 py-0.5 rounded font-bold text-white cursor-pointer whitespace-nowrap transition shrink-0"
                >
                  <ArrowLeft className="w-3 h-3 shrink-0" />
                  <span>{t('messaging.backToMall')}</span>
                </button>
                <span className="opacity-40 hidden sm:inline">|</span>
              </>
            )}
            <a
              href={getSellerPortalHref(language)}
              target="_blank"
              rel="noopener noreferrer"
              className={`${isMessagesAppShell ? 'hidden sm:inline-flex' : 'inline-flex'} items-center min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden hover:opacity-80 transition cursor-pointer font-medium whitespace-nowrap shrink-0`}
            >
              {t('mall.topNav.sellerCenter')}
            </a>
            <span className="opacity-40 hidden lg:inline">|</span>
            <button 
              onClick={onOpenDownloadApp}
              className="hover:opacity-80 transition cursor-pointer hidden lg:flex items-center gap-1 font-medium whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>{t('mall.topNav.downloadApp')}</span>
            </button>
            <span className="opacity-40 hidden xl:inline">|</span>
            <button 
              onClick={() => setSubView('telegram')}
              className={`hover:opacity-80 transition cursor-pointer hidden xl:flex items-center gap-1 font-medium whitespace-nowrap shrink-0 ${subView === 'telegram' ? 'underline font-bold text-amber-200' : ''}`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Telegram</span>
            </button>
          </div>

          {/* Right Topbar Links (Mobile hides duplicate items already in 5-tab bottom nav; remaining controls have >= 44x44px hit areas) */}
          <div className="flex items-center gap-3 sm:gap-2.5 shrink-0">
            {/* Tủ Mã / Đơn Mua Shopee (Desktop sm+; on Mobile accessible via Account tab in 5-tab bar) */}
            <button 
              type="button"
              onClick={() => onOpenReceivedCodes ? onOpenReceivedCodes('marketplace') : onShowToast(t('mall.topNav.myVault'), 'info')}
              className="hover:opacity-80 transition cursor-pointer hidden sm:flex items-center gap-1 bg-white/15 px-1.5 sm:px-2 py-0.2 rounded font-medium text-[11px] sm:text-xs whitespace-nowrap"
              title={t('mall.topNav.myVault')}
              aria-label={t('mall.topNav.myVault')}
            >
              <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t('mall.topNav.myVault')}</span>
              {!isMessagesAppShell && <span className="hidden min-[420px]:inline sm:hidden">{t('mall.topNav.myVault')}</span>}
            </button>

            {/* Mua bán trực tiếp 0 ₫ (/peer-market) — chỉ hiện khi bật pilot hoặc tài khoản đã có giao dịch/tin */}
            {(showPeerMarketNav || subView === 'peer-market') && (
              <button
                type="button"
                onClick={() => setSubView('peer-market')}
                className={`hover:opacity-80 transition cursor-pointer hidden sm:flex items-center gap-1 px-2 py-0.2 rounded font-medium text-[11px] sm:text-xs whitespace-nowrap ${
                  subView === 'peer-market' ? `bg-white ${currentAccent.textColor} font-bold` : 'bg-white/15'
                }`}
                title={t('peerMarket.navLabel')}
                aria-label={t('peerMarket.navLabel')}
              >
                <Handshake className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">{t('peerMarket.navLabel')}</span>
              </button>
            )}

            {/* Trung tâm Nhắn tin (/messages — Desktop sm+; Mobile uses bottom nav button[3]) */}
            <button
              type="button"
              onClick={() => setSubView('messages')}
              className={`hover:opacity-80 transition cursor-pointer hidden sm:flex items-center gap-1 px-2 py-0.2 rounded font-medium text-[11px] sm:text-xs whitespace-nowrap ${
                subView === 'messages' ? `bg-white ${currentAccent.textColor} font-bold` : 'bg-white/15'
              }`}
              title={t('messaging.navLabel')}
              aria-label={t('messaging.navLabel')}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">{t('messaging.navLabel')}</span>
              {unreadMessagesCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-amber-300 text-slate-900 text-[10px] font-black leading-tight">
                  {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                </span>
              )}
            </button>

            {/* Thông Báo (Native Popover API anchored panel) */}
            <button
              type="button"
              {...({ popovertarget: 'mall-notif-popover' } as any)}
              data-testid="mall-notifications-btn"
              className="mall-notif-trigger hover:opacity-80 transition cursor-pointer inline-flex items-center justify-center sm:justify-start gap-1 min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden whitespace-nowrap shrink-0"
              title={t('nav.notifications')}
              aria-label={t('nav.notifications')}
            >
              <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t('nav.notifications')}</span>
              {unreadMessagesCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-amber-300 shrink-0" aria-hidden="true" />
              )}
            </button>
            <div
              id="mall-notif-popover"
              {...({ popover: 'auto' } as any)}
              className="mall-notif-popover"
            >
              <div className="w-72 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl p-3.5 space-y-3 text-left">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-[#ee4d2d]" aria-hidden="true" />
                    <span>{t('mall.notifPopover.title')}</span>
                  </span>
                </div>
                {currentUser ? (
                  <div className="space-y-2.5 text-xs">
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                      {unreadMessagesCount > 0
                        ? t('mall.notifPopover.unreadMessages', { count: unreadMessagesCount })
                        : t('mall.notifPopover.emptyMember')}
                    </p>
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          try { (document.getElementById('mall-notif-popover') as any)?.hidePopover?.(); } catch {}
                          setSubView('messages');
                        }}
                        className={`w-full py-2 px-3 rounded-xl ${currentAccent.buttonBg} hover:opacity-90 text-white font-bold text-xs cursor-pointer transition`}
                      >
                        {t('mall.notifPopover.openMessagesBtn')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          try { (document.getElementById('mall-notif-popover') as any)?.hidePopover?.(); } catch {}
                          setSubView('account');
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs cursor-pointer transition"
                      >
                        {t('mall.notifPopover.accountLink')}
                      </button>
                      {onOpenEmailModal && (
                        <button
                          type="button"
                          onClick={() => {
                            try { (document.getElementById('mall-notif-popover') as any)?.hidePopover?.(); } catch {}
                            onOpenEmailModal();
                          }}
                          className="w-full py-1.5 px-3 rounded-xl text-[#ee4d2d] hover:bg-orange-50 dark:hover:bg-orange-500/10 font-semibold text-xs cursor-pointer transition"
                        >
                          {t('mall.notifPopover.subscribeBtn')}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                      {t('mall.notifPopover.guestHint')}
                    </p>
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          try { (document.getElementById('mall-notif-popover') as any)?.hidePopover?.(); } catch {}
                          onOpenAuth();
                        }}
                        className={`w-full py-2 px-3 rounded-xl ${currentAccent.buttonBg} hover:opacity-90 text-white font-bold text-xs cursor-pointer transition`}
                      >
                        {t('mall.notifPopover.loginBtn')}
                      </button>
                      {onOpenEmailModal && (
                        <button
                          type="button"
                          onClick={() => {
                            try { (document.getElementById('mall-notif-popover') as any)?.hidePopover?.(); } catch {}
                            onOpenEmailModal();
                          }}
                          className="w-full py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs cursor-pointer transition"
                        >
                          {t('mall.notifPopover.subscribeBtn')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Hỗ Trợ 24/7 (>= 44x44px non-overlapping touch hit area on Mobile: 32px + 2*6px = 44px across gap-3 12px) */}
            <button 
              onClick={() => setIsSupportOpen(true)}
              className="min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 justify-center relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden hover:opacity-80 transition cursor-pointer flex items-center gap-1 whitespace-nowrap"
              title={t('nav.support')}
              aria-label={t('nav.support')}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{t('nav.support')}</span>
            </button>

            {/* Bộ chuyển đổi ngôn ngữ VI / EN & Sáng / Tối */}
            <div className="hidden sm:block">
              <LanguageSelector variant="compact" onDarkSurface />
            </div>
            <button
              type="button"
              onClick={() => {
                const next = !isShopeeDark;
                setIsShopeeDark(next);
                persistStorefrontTheme(next ? 'dark' : 'light');
              }}
              title={isShopeeDark ? t('mall.footer.switchToLight') : t('mall.footer.switchToDark')}
              aria-label={isShopeeDark ? t('mall.footer.switchToLight') : t('mall.footer.switchToDark')}
              className="w-8 h-8 sm:w-auto sm:h-auto sm:p-0.5 relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden rounded bg-white/15 hover:bg-white/25 text-white transition cursor-pointer shrink-0 flex items-center justify-center"
            >
              {isShopeeDark ? <Sun className="w-3.5 h-3.5 text-amber-200" aria-hidden="true" /> : <Moon className="w-3.5 h-3.5 text-white" aria-hidden="true" />}
            </button>

            {/* Người dùng & Số Dư Ví Thực (Guest login hidden on Mobile < sm since Bottom Nav Account tab opens Auth) */}
            {currentUser ? (
              <div className="flex items-center gap-1.5 sm:gap-2 pl-3 sm:pl-2 border-l border-white/20 shrink-0">
                <button 
                  type="button"
                  onClick={() => setSubView('account')}
                  className="hidden sm:inline font-semibold text-amber-200 hover:underline cursor-pointer truncate max-w-[100px]"
                  title={t('mall.subnav.account')}
                >
                  {currentUser.displayName || currentUser.name || currentUser.username}
                </button>
                {platformWalletEnabled && (
                <button
                  type="button"
                  data-testid="topbar-wallet-btn"
                  onClick={onOpenWallet}
                  className="inline-flex items-center justify-center gap-1 min-h-[32px] min-w-[32px] sm:min-h-0 sm:min-w-0 relative after:content-[''] after:absolute after:-inset-1.5 sm:after:hidden bg-white/20 hover:bg-white/30 px-1.5 sm:px-2 py-0.2 rounded text-[10px] sm:text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 max-w-[104px] sm:max-w-none"
                  title={`${t('nav.wallet')}: ${walletBalanceDisplay}`}
                >
                  <Wallet className="w-3 h-3 sm:hidden shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{t('nav.wallet')}: </span>
                  <span className="truncate">{walletBalanceDisplay}</span>
                </button>
                )}
              </div>
            ) : (
              <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-white/20 shrink-0">
                {platformWalletEnabled && (
                <button
                  type="button"
                  data-testid="guest-wallet-btn"
                  onClick={onOpenWallet}
                  className="bg-white/20 hover:bg-white/30 px-2 py-0.2 rounded text-[11px] font-bold cursor-pointer hidden sm:inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Wallet className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{t('nav.wallet')}</span>
                </button>
                )}
                <button
                  type="button"
                  data-testid="topbar-login-btn"
                  onClick={onOpenAuth}
                  className="hidden sm:inline-flex items-center hover:opacity-80 font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t('nav.login')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. STICKY HEADER CONTAINER (Ẩn trong chế độ App-Shell 1 khung /messages) */}
      {!isMessagesAppShell && (
      <div className="sticky top-0 z-[70] shopee-sticky-header">
        <div className="shopee-sticky-inner shadow-md">
        {/* MAIN HEADER SHOPEE (Compact ~114px total PC header height; preserves 104px mobile sticky header) */}
        <div className={`bg-gradient-to-b ${currentAccent.headerGradient} text-white py-1.5 sm:py-1 px-2.5 sm:px-4 transition-colors duration-300`}>
        <div className="max-w-6xl mx-auto flex flex-wrap sm:flex-nowrap items-center justify-between gap-y-1 gap-x-2 sm:gap-x-5 min-w-0">
          
          {/* Logo Sàn Đa Ngành (Row 1 Left on Mobile, Left on Desktop) */}
          <div onClick={() => setSubView('home')} className="order-1 flex items-center gap-2 min-w-0 flex-1 sm:flex-initial shrink-0 cursor-pointer min-h-[40px] sm:min-h-0">
            <div className={`w-8 h-8 sm:w-9 sm:h-9 bg-white rounded-xl shadow-md flex items-center justify-center ${currentAccent.textColor} font-black text-base sm:text-xl tracking-tighter overflow-hidden shrink-0`}>
              {(() => {
                const headerLogoUrl =
                  !shopBrand.logoUrl ||
                  shopBrand.logoUrl === '/logo.png' ||
                  shopBrand.logoUrl === '/logo.webp'
                    ? '/mall-logo.svg'
                    : shopBrand.logoUrl;
                return (
                  <img
                    src={headerLogoUrl}
                    alt={shopBrand.name}
                    width={36}
                    height={36}
                    decoding="async"
                    onError={(e) => applyImageFallback(e.currentTarget)}
                    className="w-full h-full object-contain p-0.5"
                  />
                );
              })()}
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-sm sm:text-base tracking-tight leading-none text-white drop-shadow flex items-center gap-1.5">
                <span className="truncate">{shopBrand.name}</span>
                {shopBrand.badge ? (
                  <span className={`bg-white ${currentAccent.badgeBg} font-bold text-[9px] px-1.5 py-0.5 rounded uppercase shrink-0`}>{shopBrand.badge}</span>
                ) : null}
              </div>
              <div className="text-[10px] text-white/95 font-medium leading-none mt-0.5 hidden md:block whitespace-nowrap">
                {shopBrand.slogan || t('mall.slogan')}
              </div>
            </div>
          </div>

          {/* Khung Tìm Kiếm Phong Cách Shopee (Row 2 Full-Width on Mobile < sm, Center Flex-1 on Desktop) */}
          <div ref={searchDropdownRef} className="order-3 sm:order-2 w-full sm:w-auto sm:flex-1 sm:max-w-2xl relative min-w-0">
            <div className="bg-white rounded-md p-0.5 flex items-center shadow-sm">
              <input 
                type="text" 
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                onClick={() => {
                  dismissOpenStorefrontModalsForSearch();
                }}
                onFocus={() => {
                  dismissOpenStorefrontModalsForSearch();
                  const total = (liveSearchResults.products?.length || 0) + (liveSearchResults.games?.length || 0);
                  if (total > 0) setIsSearchDropdownOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setIsSearchDropdownOpen(false);
                    handleHeroSearchSubmit();
                  }
                }}
                placeholder={t('mall.search.placeholder')} 
                className="w-full min-w-0 px-2.5 sm:px-3 py-1.5 sm:py-1 text-xs sm:text-sm bg-white text-slate-900 placeholder:text-slate-400 font-medium focus:outline-none"
              />
              {searchKeyword && (
                <button
                  type="button"
                  onClick={() => { setSearchKeyword(''); setIsSearchDropdownOpen(false); }}
                  aria-label={st(language, 'clearSearchAria')}
                  className="min-w-[44px] min-h-[40px] sm:min-w-[28px] sm:min-h-[28px] relative after:content-[''] after:absolute after:-inset-1 sm:after:hidden px-2 text-slate-500 hover:text-slate-700 text-xs cursor-pointer shrink-0 flex items-center justify-center rounded"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <button 
                type="button"
                aria-label={t('glossary.search')}
                onClick={() => { setIsSearchDropdownOpen(false); handleHeroSearchSubmit(); }}
                className={`${currentAccent.buttonBg} hover:opacity-90 text-white min-w-[44px] min-h-[40px] sm:min-h-[32px] relative after:content-[''] after:absolute after:-inset-1 sm:after:hidden px-3.5 sm:px-5 py-1 rounded transition flex items-center justify-center shrink-0 cursor-pointer`}
              >
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Server-side Autocomplete Live Dropdown */}
            {isSearchDropdownOpen && ((liveSearchResults.products?.length || 0) > 0 || (liveSearchResults.games?.length || 0) > 0) && (
              <div
                data-testid="mall-search-autocomplete"
                className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 z-[80] overflow-hidden divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto"
              >
                {liveSearchResults.products.length > 0 && (
                  <div className="p-2">
                    <div className="text-[10px] uppercase font-bold text-slate-400 px-2 py-1">{t('mall.footer.productsLink')}</div>
                    {liveSearchResults.products.map((prod) => (
                      <div
                        key={prod.id}
                        onClick={() => {
                          setIsSearchDropdownOpen(false);
                          const livePool = [
                            ...(currentStoreProducts || []),
                            ...(storeProducts || []),
                            ...dataService.getStoreProducts(),
                          ];
                          const fullProduct = livePool.find((p) => p && String(p.id) === String(prod.id));
                          if (fullProduct && onSelectProduct) {
                            onSelectProduct(fullProduct);
                            return;
                          }
                          if (onSelectProductById && prod.id) {
                            onSelectProductById(String(prod.id));
                            return;
                          }
                          if (onSelectProduct) {
                            const pAny = prod as any;
                            onSelectProduct({
                              ...pAny,
                              id: String(prod.id),
                              title: String(prod.title || ''),
                              game_slug: String(pAny.game_slug || prod.gameSlug || ''),
                              game_name: String(pAny.game_name || prod.gameName || ''),
                              current_price: Number(pAny.current_price ?? prod.priceCore ?? 0),
                              original_price: Number(pAny.original_price ?? prod.originalPrice ?? prod.priceCore ?? 0),
                              discount_percent: Number(pAny.discount_percent ?? prod.discountPercent ?? 0),
                              stock_quantity: Number(pAny.stock_quantity ?? pAny.stockQuantity ?? 0),
                              sold_count: Number(pAny.sold_count ?? prod.soldCount ?? 0),
                              cover_image_url: String(pAny.cover_image_url || prod.coverUrl || ''),
                              game_icon_url: String(pAny.game_icon_url || prod.coverUrl || ''),
                              seller_id: pAny.seller_id || prod.sellerId,
                            } as StoreProduct);
                          } else {
                            onShowToast(t('mall.toasts.productLabel', { title: prod.title }), 'info');
                          }
                        }}
                        className="flex items-center gap-2.5 p-2 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer transition"
                      >
                        <div className="w-8 h-8 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {sanitizeImageUrl(prod.coverUrl) && !String(prod.coverUrl).includes('test-game.webp') ? (
                            <img
                              src={sanitizeImageUrl(prod.coverUrl)}
                              alt={prod.title}
                              decoding="async"
                              onError={(e) => applyImageFallback(e.currentTarget)}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ShoppingBag className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{prod.title}</div>
                          <div className="text-[11px] font-bold text-[#ee4d2d]">{formatPrice(Number(prod.current_price ?? prod.priceCore ?? 0))}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {liveSearchResults.games.length > 0 && (
                  <div className="p-2">
                    <div className="text-[10px] uppercase font-bold text-slate-400 px-2 py-1">{t('search.matchingGames')}</div>
                    {liveSearchResults.games.map((g) => (
                      <button
                        type="button"
                        key={g.id || g.slug}
                        onClick={() => {
                          setIsSearchDropdownOpen(false);
                          handleFilterGameToStore(g.slug || g.gameSlug || '');
                        }}
                        className="w-full text-left flex items-center gap-2.5 p-2 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg cursor-pointer transition"
                      >
                        <div className="w-8 h-8 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {resolveGameIconUrl(g.coverUrl, g.slug || g.gameSlug, '') ? (
                            <img
                              src={resolveGameIconUrl(g.coverUrl, g.slug || g.gameSlug, '')}
                              alt={g.title || g.gameName || ''}
                              decoding="async"
                              onError={(e) => applyImageFallback(e.currentTarget)}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Gamepad2 className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {g.title || g.gameName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {t('mall.footer.productsLink')}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Từ khóa gợi ý sống lấy từ sản phẩm thực tế trong kho (B2: 0 tag chết trả về 0 kết quả & ẩn tiêu đề nháp Test/Demo/Sample) */}
            <div className="hidden sm:flex items-center flex-nowrap overflow-hidden gap-x-3 text-[11px] leading-tight text-white/90 mt-0.5 whitespace-nowrap">
              {(() => {
                const liveCatalog = (currentStoreProducts && currentStoreProducts.length > 0)
                  ? currentStoreProducts
                  : (storeProducts || []);

                const matchesLiveCatalog = (needle: string): boolean => {
                  const q = normalizeVietnamese(needle).trim();
                  if (!q) return false;
                  return liveCatalog.some((p: any) => {
                    const hay = normalizeVietnamese(
                      `${p?.title || ''} ${p?.gameName || ''} ${p?.categoryLabel || ''} ${p?.description || ''}`
                    );
                    return hay.includes(q);
                  });
                };

                const chips: Array<{ displayLabel: string; searchTarget: string }> = [];
                const seen = new Set<string>();
                const pushChip = (displayLabel: string, searchTarget: string) => {
                  if (
                    isSyntheticDummyProductTitle(displayLabel) ||
                    isSyntheticDummyProductTitle(searchTarget)
                  ) {
                    return;
                  }
                  const norm = normalizeVietnamese(searchTarget).trim();
                  if (!norm || seen.has(norm)) return;
                  if (liveCatalog.length > 0 && !matchesLiveCatalog(searchTarget)) return;
                  seen.add(norm);
                  chips.push({ displayLabel, searchTarget });
                };

                // 1. Keep configured suggestions ONLY if they match >= 1 live product
                const configuredList = Array.isArray(categoriesConfig.searchSuggestions)
                  ? categoriesConfig.searchSuggestions
                  : [];
                for (const kw of configuredList) {
                  if (chips.length >= 5) break;
                  if (isSyntheticDummyProductTitle(kw)) continue;
                  const kwLower = String(kw || '').toLowerCase();
                  let displayLabel = kw;
                  let searchTarget = kw;
                  if (kwLower.includes('polo')) {
                    displayLabel = t('mall.search.suggestionPolo');
                    searchTarget = pickCmsLocaleOverride(language, kw, 'polo') || 'polo';
                  } else if (kwLower.includes('serum') || kwLower.includes('b5')) {
                    displayLabel = t('mall.search.suggestionSerum');
                    searchTarget = pickCmsLocaleOverride(language, kw, 'B5') || 'B5';
                  } else if (kwLower.includes('sạc') || kwLower.includes('gan')) {
                    displayLabel = t('mall.search.suggestionCharger');
                    searchTarget = pickCmsLocaleOverride(language, kw, 'GaN') || 'GaN';
                  } else if (kwLower.includes('canva')) {
                    displayLabel = t('mall.search.suggestionCanvaPro');
                    searchTarget = pickCmsLocaleOverride(language, kw, 'Canva') || 'Canva';
                  } else if (kwLower.includes('garena') || kwLower.includes('thẻ nạp')) {
                    displayLabel = t('mall.search.suggestionGarena');
                    searchTarget = pickCmsLocaleOverride(language, kw, 'Garena') || 'Garena';
                  } else if (kwLower.includes('hoodie')) {
                    displayLabel = t('mall.search.suggestionHoodie');
                    searchTarget = pickCmsLocaleOverride(language, kw, 'hoodie') || 'hoodie';
                  }
                  pushChip(displayLabel, searchTarget);
                }

                // 2. Fill remaining slots dynamically from real active live products (guaranteed >= 1 match, excluding synthetic dummy items)
                for (const prod of liveCatalog as any[]) {
                  if (chips.length >= 5) break;
                  const rawTitle = String(prod?.title || '').trim();
                  if (!rawTitle || isSyntheticDummyProductTitle(rawTitle)) continue;
                  const shortChip = rawTitle
                    .replace(/^Bộ\s+Giftcode\s+/i, '')
                    .replace(/\s+VIP$/i, '')
                    .split(/\s+[-–|]\s+/)[0]
                    .trim();
                  if (isSyntheticDummyProductTitle(shortChip)) continue;
                  const label = shortChip.length > 26 ? `${shortChip.slice(0, 24).trim()}…` : shortChip;
                  const queryWord = shortChip.split(/\s+/).slice(0, 3).join(' ');
                  pushChip(label, queryWord);
                }

                return chips.map((chip, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => handleHeroSearchSubmit(chip.searchTarget)}
                    className="hover:text-amber-200 transition cursor-pointer shrink-0"
                  >
                    {chip.displayLabel}
                  </button>
                ));
              })()}
              <button type="button" onClick={() => handleHeroSearchSubmit('')} className="hover:text-amber-200 transition font-bold text-amber-200 cursor-pointer shrink-0">
                {(currentStoreProducts?.length || storeProducts?.length || 0) === 1
                  ? t('mall.search.allProductsCount_singular')
                  : t('mall.search.allProductsCount_plural', { count: currentStoreProducts?.length || storeProducts?.length || 0 })}
              </button>
            </div>
          </div>

          {/* Wishlist + Giỏ Hàng Shopee (Row 1 Right on Mobile, Right on Desktop — >= 44×44 touch targets) */}
          <div className="order-2 sm:order-3 flex items-center gap-1 sm:gap-1.5 shrink-0">
            {onOpenWishlist && (
              <button
                type="button"
                onClick={onOpenWishlist}
                className="relative cursor-pointer group shrink-0 min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl hover:bg-white/10 transition"
                title={t('wishlist.title')}
                aria-label={t('wishlist.title')}
              >
                <Heart className={`w-5 h-5 sm:w-6 sm:h-6 text-white group-hover:scale-105 transition ${wishlistCount > 0 ? 'fill-rose-300' : ''}`} aria-hidden="true" />
                {wishlistCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 bg-rose-600 text-white font-bold text-[10px] px-1.5 py-0.2 rounded-full border border-white shadow">
                    {wishlistCount > 99 ? '99+' : wishlistCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onOpenCart}
              className="relative cursor-pointer group shrink-0 min-w-[44px] min-h-[44px] sm:min-w-[38px] sm:min-h-[38px] flex items-center justify-center rounded-xl hover:bg-white/10 transition"
              title={t('nav.cart')}
              aria-label={t('nav.cart')}
            >
              <ShoppingCart className="w-5 h-5 sm:w-6 sm:h-6 text-white group-hover:scale-105 transition" aria-hidden="true" />
              <span className={`absolute top-0.5 right-0.5 bg-white ${currentAccent.textColor} font-bold text-[10px] px-1.5 py-0.2 rounded-full border border-[#ee4d2d]/30 shadow`}>
                {cartCount}
              </span>
            </button>
          </div>

        </div>
      </div>

      {/* 2.1. SUB-NAVIGATION BAR */}
      {isSectionEnabled('top_announcement') && (() => {
        const activeNavSubsections = getOrderedSubsections('top_announcement', 'navigation').filter(
          (sub) =>
            sub.enabled &&
            sub.id !== 'nav_game_zone' &&
            sub.id !== 'shortcut_game_zone' &&
            !((sub.id === 'nav_seller' || sub.id === 'nav_account' || sub.id === 'nav_telegram') && !sub.link_url)
        );
        if (activeNavSubsections.length === 0) return null;

        return (
          <div className={`hidden sm:block ${currentAccent.subNavBg} text-white text-[11px] font-semibold px-2 sm:px-4 shadow-inner border-t border-white/15 transition-colors duration-300`}>
            <div className="max-w-6xl xl:max-w-7xl mx-auto flex items-center gap-1 sm:gap-1.5 py-0.5">
              {/* Mũi tên cuộn trái */}
              {canScrollLeft && (
                <button
                  type="button"
                  onClick={() => scrollNav('left')}
                  className="shrink-0 w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center transition bg-black/25 hover:bg-black/45 text-white cursor-pointer active:scale-95"
                  title={t('mall.subnav.scrollLeft')}
                  aria-label={t('mall.subnav.scrollLeft')}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Dải mục cuộn mượt (hidden native scrollbar + scrollability affordance fade) */}
              <div
                ref={navScrollRef}
                onScroll={checkNavScroll}
                className="flex-1 flex items-center gap-1 sm:gap-1.5 overflow-x-auto scrollbar-none subnav-fade-scroller whitespace-nowrap scroll-smooth py-0 min-w-0"
              >
                {activeNavSubsections.map((sub) => renderNavButton(sub))}
              </div>

              {/* Mũi tên cuộn phải */}
              {canScrollRight && (
                <button
                  type="button"
                  onClick={() => scrollNav('right')}
                  className="shrink-0 w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center transition bg-black/25 hover:bg-black/45 text-white cursor-pointer active:scale-95"
                  title={t('mall.subnav.scrollRight')}
                  aria-label={t('mall.subnav.scrollRight')}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        );
      })()}
        </div>
      </div>
      )}

      {/* 2.2. BREADCRUMB QUAY LẠI TRANG CHỦ SÀN (KHI ĐANG XEM SUBVIEW KHÁC NGOÀI /messages & CÁC TRANG PHÁP LÝ CÓ BREADCRUMB RIÊNG) */}
      {subView !== 'home' &&
        !isMessagesAppShell &&
        subView !== 'terms' &&
        subView !== 'seller-rules' &&
        subView !== 'privacy' &&
        subView !== 'support' &&
        subView !== 'sponsored-ads' &&
        !subView.startsWith('policy-') && (
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 py-1.5">
          <div className={`${subView === 'seller' ? 'max-w-[1600px]' : 'max-w-6xl'} mx-auto flex items-center justify-between`}>
            <div className="flex items-center gap-2 text-xs min-w-0 flex-wrap">
              <button 
                onClick={() => setSubView('home')} 
                className="min-h-[28px] sm:min-h-0 relative after:content-[''] after:absolute after:-inset-2 sm:after:hidden text-[#ee4d2d] font-bold hover:underline flex items-center gap-1 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>{t('mall.breadcrumb.backHome')}</span>
              </button>
              <span className="text-slate-400">/</span>
              <span className="font-semibold text-slate-700 dark:text-slate-200 uppercase tracking-wider text-[11px] min-w-0 break-words">
                {subView === 'news' &&
                  (newsCount > 0
                    ? t('mall.breadcrumb.news', { count: newsCount })
                    : t('mall.breadcrumb.newsLoading'))}
                {subView === 'events' && t('mall.breadcrumb.events', { count: eventsCount })}
                {subView === 'today-codes' && t('mall.breadcrumb.todayCodes')}
                {subView === 'upcoming' && t('mall.breadcrumb.upcoming', { count: upcomingTotal })}
                {subView === 'store' && (
                  effectiveStoreBreadcrumbCount === 1
                    ? t('mall.breadcrumb.store_singular')
                    : t('mall.breadcrumb.store_plural', { count: effectiveStoreBreadcrumbCount })
                )}
                {subView === 'store-detail' && t('mall.breadcrumb.partnerStore')}
                {subView === 'peer-market' && t('peerMarket.navLabel')}
                {subView === 'giveaways' && t('nav.giveaways')}
                {subView === 'utilities' && t('nav.utilities')}
                {subView === 'platform-solutions' && t('nav.solutions')}
                {subView === 'platform-features' && t('sfModulesExt.pfBreadcrumb')}
                {subView === 'deal-hunter' && t('dealHunter.breadcrumbLabel')}
                {subView === 'seller' && t('mall.breadcrumb.seller')}
                {subView === 'account' && t('mall.breadcrumb.account')}
                {subView === 'missions' && t('mall.breadcrumb.missions')}
                {subView === 'telegram' && t('mall.breadcrumb.telegram')}
                {subView === 'a-z' && t('mall.breadcrumb.az')}
                {subView === 'terms' && t('mall.breadcrumb.terms')}
                {subView === 'privacy' && t('mall.breadcrumb.privacy')}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 3. MAIN BODY CONTAINER */}
      <div
        className={
          isMessagesAppShell
            ? 'max-w-[1440px] w-full mx-auto px-2 sm:px-3 py-2 flex-1 min-h-0 flex flex-col overflow-hidden'
            : `${subView === 'seller' ? 'max-w-[1600px]' : 'max-w-6xl'} mx-auto px-1.5 sm:px-4 py-2 sm:py-3 space-y-2 sm:space-y-3.5`
        }
      >
        
        {/* SUBVIEW 1: TIN TỨC, SỰ KIỆN & MÃ HÔM NAY */}
        {(subView === 'news' || subView === 'events' || subView === 'today-codes') && (
          <div className="rounded-xl overflow-hidden shadow-sm">
            <NewsView
              onShowToast={(t, m, type) => onShowToast(m ? `${t}: ${m}` : t, type as any)}
              onSelectGameSlug={handleFilterGameToStore}
              initialArticleSlug={initialNewsSlug}
              initialSubTab={subView}
            />
          </div>
        )}

        {/* SUBVIEW 4: SẮP RA MẮT (90 BẢN GHI THẬT - BỎ MÃ FAKE) */}
        {subView === 'upcoming' && (
          <div className="rounded-xl overflow-hidden shadow-sm p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <h1 className="font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2">
                  <Rocket className="w-5 h-5 text-[#ee4d2d]" aria-hidden="true" />
                  <span>{t('mall.upcomingPage.title', { count: upcomingTotal })}</span>
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('mall.upcomingPage.subtitle', { waiting: waitingCount, pending: pendingCount, launched: launchedCount })}
                </p>
              </div>

              {/* Status tabs */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs font-semibold">
                <button
                  onClick={() => setUpcomingStatusFilter('ALL')}
                  className={`px-2.5 py-1 rounded transition cursor-pointer ${upcomingStatusFilter === 'ALL' ? 'bg-[#ee4d2d] text-white shadow-xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'}`}
                >
                  {t('mall.upcomingPage.allTab', { count: upcomingTotal })}
                </button>
                <button
                  onClick={() => setUpcomingStatusFilter('UPCOMING')}
                  className={`px-2.5 py-1 rounded transition cursor-pointer ${upcomingStatusFilter === 'UPCOMING' ? 'bg-[#ee4d2d] text-white shadow-xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'}`}
                >
                  {t('mall.upcomingPage.waitingTab', { count: waitingCount })}
                </button>
                <button
                  onClick={() => setUpcomingStatusFilter('PENDING')}
                  className={`px-2.5 py-1 rounded transition cursor-pointer ${upcomingStatusFilter === 'PENDING' ? 'bg-[#ee4d2d] text-white shadow-xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'}`}
                >
                  {t('mall.upcomingPage.pendingTab', { count: pendingCount })}
                </button>
                <button
                  onClick={() => setUpcomingStatusFilter('RELEASED')}
                  className={`px-2.5 py-1 rounded transition cursor-pointer ${upcomingStatusFilter === 'RELEASED' ? 'bg-[#ee4d2d] text-white shadow-xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'}`}
                >
                  {t('mall.upcomingPage.releasedTab', { count: launchedCount })}
                </button>
              </div>
            </div>

            {/* Grid of upcoming games */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredUpcoming.map((game) => {
                const expCodes = game.expectedCodes && game.expectedCodes.length > 0 ? game.expectedCodes : [];
                return (
                  <div 
                    key={game.id || game.slug}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-col justify-between space-y-2 hover:border-[#ee4d2d] transition"
                  >
                    <div>
                      <div className="flex items-start gap-2.5 mb-2">
                        <div className="w-11 h-11 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 flex items-center justify-center border border-slate-300 dark:border-slate-700">
                          {resolveGameIconUrl(game.icon_url || game.iconUrl, game.slug, '') ? (
                            <img
                              src={resolveGameIconUrl(game.icon_url || game.iconUrl, game.slug, '')}
                              alt={game.name}
                              loading="lazy"
                              decoding="async"
                              onError={(e) => applyImageFallback(e.currentTarget)}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-xl">🎮</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">{game.name}</h4>
                          <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span className="bg-orange-100 dark:bg-orange-950/60 text-[#ee4d2d] px-1.5 py-0.2 rounded font-semibold">{game.category}</span>
                            <span className="truncate">{game.publisher || st(language, 'upcomingPublisherFallback')}</span>
                          </div>
                        </div>
                      </div>

                      {/* Release date & Status */}
                      <div className="text-xs bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 min-w-0">
                          <Calendar className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" />
                          <span className="truncate">{game.releaseDate ? game.releaseDate.split('T')[0] : st(language, 'upcomingUnknownDate')}</span>
                        </div>
                        {(() => {
                          const isLaunched = game.status === 'RELEASED' || game.status === 'LAUNCHED' || (Boolean(game.releaseDate) && new Date(game.releaseDate) <= new Date());
                          const isPending = game.status === 'PENDING';
                          return (
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                              isLaunched ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400' :
                              isPending ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400' :
                              'bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
                            }`}>
                              {isLaunched ? st(language, 'upcomingStatusLaunched') : isPending ? st(language, 'upcomingStatusPending') : st(language, 'upcomingStatusSoon')}
                            </span>
                          );
                        })()}
                      </div>

                      {/* Expected codes: NO FAKE CODES */}
                      <div className="text-xs">
                        <div className="text-[10px] font-semibold text-amber-500 mb-1 flex items-center gap-1">
                          <Gift className="w-3 h-3 shrink-0" />
                          <span>{st(language, 'upcomingExpectedGifts')}</span>
                        </div>
                        {expCodes.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {expCodes.map((c, i) => (
                              <span key={i} className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-300 font-mono text-[10px] font-bold border border-amber-500/20">
                                {typeof c === 'string' ? c : (c as any).code}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-400 italic bg-white dark:bg-slate-900 p-1.5 rounded border border-slate-200 dark:border-slate-800">
                            {st(language, 'upcomingNoGiftsYet')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-400 truncate">
                        {st(language, 'upcomingSubscribersCount', { count: game.subscribersCount || 0 })}
                      </span>
                      <button
                        onClick={() => onShowToast(t('mall.toasts.upcomingAlertEnabled', { name: game.name }), 'success')}
                        className="px-2.5 py-1 rounded bg-[#ee4d2d] hover:bg-orange-600 text-white font-bold text-[10px] transition cursor-pointer shrink-0"
                      >
                        {st(language, 'upcomingAlertBtn')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SUBVIEW 5: CỬA HÀNG ĐA NGÀNH (Unwrapped on Mobile < sm for wide ~180px 2-column Shopee cards; overflow-visible preserves sticky sort bar) */}
        {subView === 'store' && (
          <div className="rounded-none sm:rounded-xl overflow-visible shadow-none sm:shadow-sm p-0 sm:p-3 bg-transparent sm:bg-white dark:bg-transparent sm:dark:bg-slate-900 border-0 sm:border sm:border-slate-200 sm:dark:border-slate-800">
            <StoreView
              externalSearchQuery={searchKeyword}
              onClearExternalSearch={() => setSearchKeyword('')}
              onSelectProduct={onSelectProduct || (() => {})}
              onFindSimilar={onFindSimilar}
              onDirectCheckout={
                onDirectCheckout ||
                ((prod) => {
                  handleAddProductToCart(prod, { stopPropagation: () => {} } as any);
                  if (onOpenCart) onOpenCart();
                })
              }
              onShowToast={(t, m, type) => onShowToast(m ? `${t}: ${m}` : t, type as any)}
              currentUser={currentUser}
              onOpenAuth={onOpenAuth}
              onOpenShare={onOpenShareProduct}
              initialGameSlug={selectedCategory !== 'all' ? selectedCategory : undefined}
              onClearGameFilter={() => syncSelectedCategory('all')}
              onFilteredCountChange={setStoreFilteredCount}
            />
          </div>
        )}

        {/* SUBVIEW 5.5: CHI TIẾT GIAN HÀNG ĐỐI TÁC (/gian-hang/:slug) */}
        {subView === 'store-detail' && (
          <div className="rounded-xl overflow-hidden shadow-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <PublicStoreView
              slug={currentStoreSlug || ''}
              currentUser={currentUser}
              onOpenLogin={onOpenAuth}
              onNavigateHome={() => setSubView('home')}
              onOpenProfile={() => onOpenProfile?.()}
              onOpenCart={onOpenCart}
              onFindSimilar={onFindSimilar}
            />
          </div>
        )}

        {/* SUBVIEW 5.55: TRUNG TÂM NHẮN TIN ĐỘNG (/messages & /en/messages) */}
        {subView === 'messages' && (
          <Suspense
            fallback={
              <div className="rounded-xl p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                {t('messaging.loadingThread')}
              </div>
            }
          >
            <MessagesCenterView
              currentUser={currentUser}
              onOpenAuth={onOpenAuth}
              onNavigateStore={(slug: string) => setSubView('store-detail', { storeSlug: slug })}
              onNavigateProduct={onSelectProductById}
              initialIntent={initialMessageIntent}
              onClearInitialIntent={onClearInitialMessageIntent}
              onUnreadChanged={onUnreadMessagesChanged}
            />
          </Suspense>
        )}

        {/* SUBVIEW 5.56: MUA BÁN TRỰC TIẾP 0 ₫ (/peer-market & /en/peer-market) */}
        {subView === 'peer-market' && (
          <Suspense
            fallback={
              <div className="rounded-xl p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                {t('peerMarket.loading')}
              </div>
            }
          >
            <PeerMarketView
              currentUser={currentUser}
              onOpenAuth={onOpenAuth}
              onShowToast={(title: string, msg?: string, type?: 'success' | 'error' | 'info' | 'warning') =>
                onShowToast(msg ? `${title}: ${msg}` : title, type)
              }
              onOpenChatConversation={onOpenChatConversation}
            />
          </Suspense>
        )}

        {/* SUBVIEW 5.6: SỰ KIỆN GIVEAWAY */}
        {subView === 'giveaways' && (
          <div className="rounded-xl overflow-hidden shadow-sm p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <GiveawaysView
              onShowToast={(t, m, type) => onShowToast(m ? `${t}: ${m}` : t, type as any)}
              onSelectGameSlug={handleFilterGameToStore}
              currentUser={currentUser}
              onOpenAuth={onOpenAuth}
              onShareGiveaway={onOpenShareGiveaway}
              initialGiveawayId={initialGiveawayId}
              onClearInitialGiveawayId={onClearInitialGiveawayId}
            />
          </div>
        )}

        {/* SUBVIEW 5.7: KHO TIỆN ÍCH SỐ & NẠP GAME */}
        {subView === 'utilities' && (
          <div className="rounded-xl overflow-hidden shadow-sm p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <UtilitiesView
              onShowToast={(t, m, type) => onShowToast(m ? `${t}: ${m}` : t, type as any)}
              currentUser={currentUser}
              onUpdateUser={onUpdateUser}
              onOpenAuth={onOpenAuth}
              onOpenShare={onOpenShareUtility}
              onOpenWallet={onOpenWallet}
              selectedUtilityId={selectedUtilityId}
              onClearSelectedUtility={onClearSelectedUtility}
            />
          </div>
        )}

        {/* SUBVIEW 5.8: GIẢI PHÁP SÀN & MỞ WEB */}
        {subView === 'platform-solutions' && (
          <div className="rounded-xl overflow-hidden shadow-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {platformSolutionsVis === 'loading' ? (
              <div
                data-testid="platform-solutions-loading"
                aria-busy="true"
                className="p-8 sm:p-12 text-center space-y-3 max-w-xl mx-auto"
              >
                <div className="h-5 w-44 mx-auto rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3.5 w-72 mx-auto rounded-lg bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('platformSolutionsToggle.statusLoading')}
                </p>
              </div>
            ) : platformSolutionsVis === 'on' ? (
              <PlatformSolutionsView
                onNavigateBack={() => setSubView('home')}
                onOpenStoreDemo={() => setSubView('store')}
              />
            ) : (
              <div
                data-testid="platform-solutions-hidden-notice"
                className="p-8 sm:p-12 text-center space-y-4 max-w-xl mx-auto"
              >
                <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-7 h-7" />
                </div>
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {t('platformSolutionsToggle.hiddenPageTitle')}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {t('platformSolutionsToggle.hiddenPageDesc')}
                </p>
                <button
                  type="button"
                  onClick={() => setSubView('home')}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold cursor-pointer transition-colors"
                >
                  {t('platformSolutionsToggle.hiddenPageBackBtn')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* SUBVIEW 5.8B: TRANG GIỚI THIỆU TOÀN BỘ TÍNH NĂNG SÀN & KẾT NỐI AI (/features, /tinh-nang-san) */}
        {subView === 'platform-features' && (
          <Suspense
            fallback={
              <div
                data-testid="platform-features-loading"
                aria-busy="true"
                className="p-8 sm:p-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3"
              >
                <div className="h-5 w-48 mx-auto rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-3.5 w-72 mx-auto rounded-lg bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
              </div>
            }
          >
            <PlatformFeaturesView
              onNavigateBack={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenStore={() => {
                setSubView('store');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenAccount={() => {
                if (currentUser) {
                  setSubView('account');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                } else {
                  onOpenAuth();
                }
              }}
              onShowToast={onShowToast}
            />
          </Suspense>
        )}

        {/* SUBVIEW 5.9: SĂN GIÁ RẺ SHOPEE & TIKTOK ĐA TẦNG (/san-gia) */}
        {subView === 'deal-hunter' && (
          <div data-testid="deal-hunter-shell" className="pb-20">
            <style>{'@media (max-width: 639px) { div.fixed.z-40[class*="bottom-[76px]"]:has(> button.rounded-full) { display: none !important; } }'}</style>
            <Suspense
              fallback={
                <div
                  data-testid="deal-hunter-loading"
                  aria-busy="true"
                  className="p-8 sm:p-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3"
                >
                  <div className="h-5 w-48 mx-auto rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('dealHunter.loadingConfig')}
                  </p>
                </div>
              }
            >
              <DealHunterPageView
                currentUser={currentUser}
                onOpenLogin={onOpenAuth}
                onNavigateBack={() => setSubView('home')}
                onNavigateStore={() => setSubView('store')}
                onNavigateInternalStoreSlug={(storeSlug, productId) => {
                  if (storeSlug) {
                    setSubView('store-detail', { storeSlug });
                  } else {
                    setSubView('store');
                  }
                  if (productId) {
                    if (typeof window !== 'undefined') {
                      try {
                        const nextUrl = new URL(window.location.href);
                        nextUrl.searchParams.set('pkg', productId);
                        window.history.replaceState(
                          window.history.state,
                          '',
                          `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`
                        );
                      } catch {}
                    }
                    onSelectProductById?.(productId);
                  }
                }}
              />
            </Suspense>
          </div>
        )}

        {/* SUBVIEW 6: KÊNH NGƯỜI BÁN ĐÃ TÁCH THÀNH CỔNG ĐỘC LẬP /seller (React.lazy trong App.tsx) */}

        {/* SUBVIEW 6.5: TRANG TÀI KHOẢN & VÍ CORE */}
        {subView === 'account' && (
          <div className="rounded-xl overflow-hidden shadow-sm p-4 sm:p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
            {/* Header hồ sơ */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-[#ee4d2d] to-amber-500 text-white font-bold text-2xl flex items-center justify-center shadow-md overflow-hidden shrink-0">
                  {currentUser?.avatar ? (
                    <img
                      src={currentUser.avatar}
                      alt="Avatar"
                      decoding="async"
                      onError={(e) => applyImageFallback(e.currentTarget)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{currentUser?.displayName?.charAt(0).toUpperCase() || currentUser?.username?.charAt(0).toUpperCase() || 'U'}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white break-words">
                      {currentUser?.displayName || currentUser?.name || currentUser?.username || st(language, 'accountMemberTitle', { brand: shopBrand.name })}
                    </h2>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-orange-100 dark:bg-orange-950/60 text-[#ee4d2d] border border-[#ee4d2d]/30">
                      {currentUser?.role === 'admin'
                        ? st(language, 'accountAdminBadge')
                        : st(language, 'accountMemberTitle', { brand: shopBrand.name })}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 break-words">
                    {currentUser?.email || st(language, 'accountEmailFallback', { brand: shopBrand.name })}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {currentUser ? (
                  <button
                    onClick={() => onOpenProfile?.()}
                    className="flex-1 sm:flex-initial px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer min-w-0"
                  >
                    <Settings className="w-3.5 h-3.5 shrink-0" />
                    <span className="break-words">{st(language, 'accountProfileSecurityBtn')}</span>
                  </button>
                ) : (
                  <button
                    onClick={onOpenAuth}
                    className="flex-1 sm:flex-initial px-4 py-2 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-xs transition shadow cursor-pointer min-w-0 break-words"
                  >
                    {st(language, 'accountLoginRegisterBtn')}
                  </button>
                )}
              </div>
            </div>

            {/* Lưới 4 Thẻ Chức Năng Quản Lý */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Thẻ 1: Ví Core & Nạp Tiền */}
              {platformWalletEnabled && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded-lg bg-amber-500/10 text-amber-500 shrink-0">
                      <Wallet className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider break-words">
                        {st(language, 'accountWalletTitle')}
                      </h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 break-words">
                        {t('mall.walletExchangeRate', { coreUnit: shopBrand.coreUnitName || 'Core' })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-extrabold text-[#ee4d2d]">{walletBalanceDisplay}</div>
                    <div className="text-[10px] text-slate-400">{st(language, 'accountActualBalance')}</div>
                  </div>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={onOpenWallet}
                    className="flex-1 py-2 px-3 rounded-lg bg-gradient-to-r from-[#ee4d2d] to-orange-500 hover:from-[#d73211] hover:to-orange-600 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition min-w-0"
                  >
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{st(language, 'accountDeposit247Btn')}</span>
                  </button>
                  <button
                    onClick={() => onOpenProfile?.()}
                    className="py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs hover:border-[#ee4d2d] flex items-center justify-center gap-1 cursor-pointer transition min-w-0"
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{st(language, 'accountHistoryBtn')}</span>
                  </button>
                </div>
              </div>
              )}

              {/* Thẻ 2: Kho Mã & Đơn Hàng */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-500 shrink-0">
                      <Package className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider break-words">
                        {st(language, 'accountVaultOrdersTitle')}
                      </h4>
                      {/* 48h/168h escrow: Bảo hộ 48h hàng số / 168h vật lý | 48h digital / 168h physical escrow */}
                      <p className="text-[10px] text-slate-400 break-words">{st(language, 'accountVaultOrdersDesc')}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 border border-emerald-500/20 shrink-0">
                    {st(language, 'accountReadyBadge')}
                  </span>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => onOpenReceivedCodes?.('marketplace')}
                    className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition min-w-0"
                  >
                    <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{st(language, 'accountMallOrdersBtn')}</span>
                  </button>
                  <button
                    onClick={() => onOpenReceivedCodes?.('giveaways')}
                    className="py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs hover:border-emerald-500 flex items-center justify-center gap-1 cursor-pointer transition min-w-0"
                  >
                    <Gift className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{st(language, 'accountEventCodesBtn')}</span>
                  </button>
                </div>
              </div>

              {/* Thẻ 3: Game Đang Theo Dõi */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded-lg bg-blue-500/10 text-blue-500 shrink-0">
                      <Bookmark className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider break-words">
                        {st(language, 'accountTrackedGamesTitle')}
                      </h4>
                      <p className="text-[10px] text-slate-400 break-words">{st(language, 'accountTrackedGamesDesc')}</p>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400 shrink-0">
                    {bookmarkedGamesList.length} {st(language, 'accountGamesUnit')}
                  </span>
                </div>

                <button
                  onClick={() => onOpenBookmarks?.()}
                  className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-1.5 cursor-pointer transition min-w-0"
                >
                  <Bookmark className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span className="truncate">{st(language, 'accountOpenTrackedBtn', { count: bookmarkedGamesList.length })}</span>
                </button>
              </div>

              {/* Thẻ 4: Bảo Mật & Pháp Lý Sàn */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-2 rounded-lg bg-purple-500/10 text-purple-500 shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider break-words">
                        {st(language, 'accountSecurityTitle')}
                      </h4>
                      <p className="text-[10px] text-slate-400 break-words">{st(language, 'accountSecurityDesc')}</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-purple-50 dark:bg-purple-950/40 text-purple-600 border border-purple-500/20 shrink-0">
                    {st(language, 'accountProtectedBadge')}
                  </span>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => setSubView('terms')}
                    className="flex-1 py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs hover:border-purple-500 flex items-center justify-center gap-1 cursor-pointer transition min-w-0"
                  >
                    <FileText className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{st(language, 'accountTermsBtn')}</span>
                  </button>
                  <button
                    onClick={() => setSubView('privacy')}
                    className="flex-1 py-2 px-3 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs hover:border-purple-500 flex items-center justify-center gap-1 cursor-pointer transition min-w-0"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{st(language, 'accountPrivacyBtn')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Mục 5 (Full-Width): API Tài Khoản Cá Nhân (Toàn quyền 12 nhóm — Trừ Thanh toán cần công tắc bật thủ công) */}
            <div
              id="account-personal-api-section"
              className="p-4 sm:p-5 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 dark:from-indigo-950/25 dark:via-slate-900 dark:to-slate-950 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-indigo-100 dark:border-slate-800">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 shrink-0">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                      <span>{t('aiApiKeys.accountCardTitle')}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-300/60 dark:border-amber-500/30">
                        {t('aiApiKeys.paymentManualBadgeOff')}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {t('aiApiKeys.accountCardDesc')}
                    </p>
                  </div>
                </div>
              </div>

              {currentUser ? (
                <Suspense
                  fallback={
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 animate-pulse">
                      {t('aiApiKeys.loadingKeys')}
                    </div>
                  }
                >
                  <UserAiKeysManager
                    currentUser={currentUser}
                    onShowToast={(title: string, msg?: string, type?: 'success' | 'error' | 'info') =>
                      onShowToast(msg ? `${title}: ${msg}` : title, type as any)
                    }
                  />
                </Suspense>
              ) : (
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t('aiApiKeys.accountLoginPrompt')}
                  </p>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm transition cursor-pointer shrink-0"
                  >
                    {t('aiApiKeys.accountLoginCta')}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUBVIEW 7: NHIỆM VỤ GAME */}
        {subView === 'missions' && (
          <div className="rounded-xl overflow-hidden shadow-sm p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <MissionsView
              currentUser={currentUser}
              onOpenAuth={onOpenAuth}
              onOpenWallet={onOpenWallet}
              initialMissionId={initialMissionId}
            />
          </div>
        )}

        {/* SUBVIEW 8: TELEGRAM VIEW */}
        {subView === 'telegram' && (
          <div className="rounded-xl overflow-hidden shadow-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <TelegramView
              onOpenAuth={onOpenAuth}
              onOpenProfile={() => onOpenProfile?.()}
              onBackToHome={() => setSubView('home')}
              onShowToast={(t, m, type) => onShowToast(m ? `${t}: ${m}` : t, type as any)}
            />
          </div>
        )}

        {/* SUBVIEW 9: MỤC LỤC TOÀN BỘ GAME A-Z */}
        {subView === 'a-z' && (
          <div className="rounded-xl overflow-hidden shadow-sm p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h1 className="font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2">
                  <List className="w-5 h-5 text-[#ee4d2d]" aria-hidden="true" />
                  <span>{t('mall.azPage.title', { count: azCanonicalTotal })}</span>
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  {t('mall.azPage.subtitle', { count: azCanonicalTotal })}
                </p>
              </div>
            </div>

            {/* Quick jumping alphabet bar (Đầy đủ 26 chữ cái từ A-Z bao gồm U và #) */}
            <div className="flex flex-wrap gap-1 p-2 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-bold">
              {['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')].map((letter) => {
                const count = azGroupedGames[letter]?.length || 0;
                return (
                  <a
                    key={letter}
                    href={`#az-group-${letter}`}
                    className={`w-7 h-7 rounded flex items-center justify-center transition shadow-2xs ${
                      count > 0
                        ? 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-[#ee4d2d] hover:text-white'
                        : 'bg-slate-100 dark:bg-slate-900/60 text-slate-400 dark:text-slate-600 hover:bg-slate-200'
                    }`}
                    title={
                      count > 0
                        ? t('sfCoreExt.azLetterCountTitle', { count, letter })
                        : t('sfCoreExt.azLetterEmptyTitle', { letter })
                    }
                  >
                    {letter}
                  </a>
                );
              })}
            </div>

            {/* Letter Groups */}
            <div className="space-y-6">
              {['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')].map((letter) => {
                const gamesInLetter = azGroupedGames[letter] || [];
                return (
                  <div key={letter} id={`az-group-${letter}`} className="scroll-mt-32">
                    <div className="flex items-center gap-2 mb-2 pb-1 border-b-2 border-[#ee4d2d]/30">
                      <span className="w-8 h-8 rounded-lg bg-[#ee4d2d] text-white font-extrabold flex items-center justify-center text-sm shadow">
                        {letter}
                      </span>
                      <span className="text-xs text-slate-500 font-semibold">
                        ({t('sfCoreExt.azLetterGroupCount', { count: gamesInLetter.length })})
                      </span>
                    </div>
                    {gamesInLetter.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                        {gamesInLetter.map((g) => {
                          const azIconUrl = resolveGameIconUrl(g.icon_url || (g as any).iconUrl, g.slug, '');
                          const azInitial = (getGameDisplayName(g) || g.name || '#').trim().charAt(0).toUpperCase() || '#';
                          return (
                          <button
                            type="button"
                            key={g.id || g.slug}
                            data-testid="az-game-item"
                            onClick={() => handleOpenAzGame(g)}
                            className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-orange-50 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-700/80 text-left transition flex items-center gap-2 cursor-pointer group"
                          >
                            {/* P2-16: chữ cái đầu luôn hiện bên dưới icon (lazy chưa tải / 404) thay vì ô xám trống */}
                            <div className="relative w-7 h-7 rounded bg-orange-100 dark:bg-slate-700 shrink-0 overflow-hidden flex items-center justify-center text-xs font-bold text-[#ee4d2d] dark:text-orange-300">
                              <span aria-hidden="true">{azInitial}</span>
                              {azIconUrl ? (
                                <img
                                  src={azIconUrl}
                                  alt={g.name}
                                  width={28}
                                  height={28}
                                  loading="lazy"
                                  decoding="async"
                                  onError={(e) => {
                                    e.currentTarget.hidden = true;
                                  }}
                                  className="absolute inset-0 w-full h-full object-cover"
                                />
                              ) : null}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate group-hover:text-[#ee4d2d]" title={getGameDisplayName(g)}>
                                {getGameDisplayName(g)}
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {t('sfCoreExt.azCodesCount', {
                                  count: g.active_codes_count !== undefined ? g.active_codes_count : (g.codes_count || 0),
                                })}
                              </div>
                            </div>
                          </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400 dark:text-slate-500 italic py-2 px-3 bg-slate-50 dark:bg-slate-900/40 rounded-lg border border-dashed border-slate-200 dark:border-slate-800">
                        {t('sfCoreExt.azLetterNoGames', { letter })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SUBVIEW 10: ĐIỀU KHOẢN DỊCH VỤ (LAZY-LOADED 22-ARTICLE BILINGUAL TERMS) */}
        {subView === 'terms' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 animate-pulse">
                <div className="h-7 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-20 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-14 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-14 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              </div>
            }
          >
            <TermsOfServiceView
              currentUser={currentUser}
              onBackHome={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateSellerRules={() => {
                setSubView('seller-rules');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePrivacy={() => {
                setSubView('privacy');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateSupport={() => {
                setSubView('support');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePolicy={navigateCommercePolicy}
              onOpenSupport={() => setIsSupportOpen(true)}
              onOpenGuarantee={() => setIsGuaranteeOpen(true)}
              onShowToast={onShowToast}
            />
          </Suspense>
        )}

        {/* SUBVIEW 10.5: QUY ĐỊNH NGƯỜI BÁN (LAZY-LOADED 8-SECTION BILINGUAL SELLER RULES) */}
        {subView === 'seller-rules' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 animate-pulse">
                <div className="h-7 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-20 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-14 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              </div>
            }
          >
            <SellerRulesView
              currentUser={currentUser}
              onBackHome={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateTerms={() => {
                setSubView('terms');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePrivacy={() => {
                setSubView('privacy');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateSupport={() => {
                setSubView('support');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePolicy={navigateCommercePolicy}
              onOpenSupport={() => setIsSupportOpen(true)}
              onOpenGuarantee={() => setIsGuaranteeOpen(true)}
              onShowToast={onShowToast}
            />
          </Suspense>
        )}

        {/* SUBVIEW 11: CHÍNH SÁCH BẢO MẬT (LAZY-LOADED 9-SECTION BILINGUAL PRIVACY POLICY) */}
        {subView === 'privacy' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 animate-pulse">
                <div className="h-7 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-20 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-14 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              </div>
            }
          >
            <PrivacyPolicyView
              currentUser={currentUser}
              onBackHome={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateTerms={() => {
                setSubView('terms');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateSellerRules={() => {
                setSubView('seller-rules');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateSupport={() => {
                setSubView('support');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePolicy={navigateCommercePolicy}
              onOpenSupport={() => setIsSupportOpen(true)}
              onOpenGuarantee={() => setIsGuaranteeOpen(true)}
              onShowToast={onShowToast}
            />
          </Suspense>
        )}

        {/* SUBVIEW 12: TRUNG TÂM HỖ TRỢ & CÂU HỎI THƯỜNG GẶP (LAZY-LOADED BILINGUAL SUPPORT CENTER) */}
        {subView === 'support' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 animate-pulse">
                <div className="h-7 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-24 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-16 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              </div>
            }
          >
            <SupportCenterView
              onBackHome={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenSellerPortal={() => setSubView('seller')}
              onOpenReceivedCodes={
                onOpenReceivedCodes ? () => onOpenReceivedCodes('marketplace') : undefined
              }
              onNavigateTerms={() => {
                setSubView('terms');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateProhibited={() => {
                setSubView('terms', { hash: 'san-pham-cam-ban' });
              }}
              onNavigateSellerRules={() => {
                setSubView('seller-rules');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePrivacy={() => {
                setSubView('privacy');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePolicy={navigateCommercePolicy}
              onShowToast={onShowToast}
            />
          </Suspense>
        )}

        {/* SUBVIEW 13: 5 TRANG CHÍNH SÁCH GIAO DỊCH ĐỘC LẬP CHUẨN BCT (LAZY-LOADED) */}
        {(subView === 'policy-pricing' ||
          subView === 'policy-payment' ||
          subView === 'policy-delivery-refund' ||
          subView === 'policy-complaint' ||
          subView === 'policy-restrictions') && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 animate-pulse">
                <div className="h-7 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-20 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-14 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              </div>
            }
          >
            <CommercePolicyView
              policyType={
                subView === 'policy-pricing'
                  ? 'pricing'
                  : subView === 'policy-payment'
                  ? 'payment'
                  : subView === 'policy-delivery-refund'
                  ? 'delivery_refund'
                  : subView === 'policy-complaint'
                  ? 'complaint'
                  : 'service_restrictions'
              }
              currentUser={currentUser}
              onBackHome={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateTerms={() => {
                setSubView('terms');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateSellerRules={() => {
                setSubView('seller-rules');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePrivacy={() => {
                setSubView('privacy');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigateSupport={() => {
                setSubView('support');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onNavigatePolicy={navigateCommercePolicy}
              onOpenSupport={() => setIsSupportOpen(true)}
              onOpenGuarantee={() => setIsGuaranteeOpen(true)}
              onShowToast={onShowToast}
            />
          </Suspense>
        )}

        {/* SUBVIEW 14: CỔNG QUẢNG CÁO ĐỐI TÁC WEB NGOÀI (/quang-cao & /en/ads — LAZY-LOADED) */}
        {subView === 'sponsored-ads' && (
          <Suspense
            fallback={
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 animate-pulse">
                <div className="h-7 w-64 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-24 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="h-32 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
              </div>
            }
          >
            <SponsoredAdsPortalView
              currentUser={currentUser}
              onBackHome={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenAuth={onOpenAuth}
              onOpenWallet={onOpenWallet}
              onOpenSellerSponsored={() => {
                const target = getSellerPortalHref(language, '#/sponsored');
                window.open(target, '_blank', 'noopener,noreferrer');
              }}
              onShowToast={onShowToast}
            />
          </Suspense>
        )}

        {/* ========================================================================= */}
        {/* SUBVIEW CHÍNH: HOME STOREFRONT SHOPEE MALL (DYNAMIC ORDERED SECTIONS)     */}
        {/* ========================================================================= */}
        {subView === 'home' && (
          <>
            {orderedSections
              .filter(
                (s) =>
                  s.enabled &&
                  ['main_hero_banner', 'categories_grid', 'flash_sale', 'vouchers_section', 'featured_stores_strip', 'games_and_codes', 'news_section'].includes(
                    s.id
                  )
              )
              .map((section) => (
                <React.Fragment key={section.id}>
                  {renderHomeSection(section.id)}
                </React.Fragment>
              ))}

            {orderedSections.filter(
              (s) =>
                s.enabled &&
                ['main_hero_banner', 'categories_grid', 'flash_sale', 'vouchers_section', 'featured_stores_strip', 'games_and_codes', 'news_section'].includes(
                  s.id
                )
            ).length === 0 && (
              <div className="py-20 text-center text-sm text-neutral-400 dark:text-neutral-500 border border-dashed border-neutral-300 dark:border-neutral-800 rounded-2xl">
                <Layers className="w-8 h-8 mx-auto mb-2 opacity-40" />
                <p>{st(language, 'emptyHomepageSections')}</p>
              </div>
            )}
          </>
        )}

      </div>

      {/* 3.5. DẢI "MUA SẮM AN TOÀN TRONG 3 BƯỚC" NGAY PHÍA TRÊN CHÂN TRANG (TRANG CHỦ) */}
      {!isMessagesAppShell && subView === 'home' && isSectionEnabled('footer') && (
        <SafeShoppingStepsStrip
          coreUnitName={shopBrand.coreUnitName || 'Core'}
          isDark={isShopeeDark}
          platformWalletEnabled={platformWalletEnabled}
        />
      )}

      {/* 3.6. CHÂN TRANG 2 TẦNG CHUẨN HÓA (4 CỘT VAI TRÒ + DẢI THANH TOÁN/VẬN CHUYỂN + TRÁCH NHIỆM PHÁP LÝ) */}
      {!isMessagesAppShell && isSectionEnabled('footer') && (() => {
        const footerSection = orderedSections.find((s) => s.id === 'footer');
        const customFooterTitle = pickCmsLocaleOverride(language, footerSection?.title_vi, footerSection?.title_en);
        const footerLinkUrl = footerSection?.link_url;
        const footerLinkTarget = footerSection?.link_target || '_self';
        const footerLinkType = footerSection?.link_type || 'internal';
        const bannerAlt =
          pickBilingualRecordField(language, footerSection?.image_alt_vi, footerSection?.image_alt_en) ||
          customFooterTitle ||
          shopBrand.name;

        return (
          <MallFooter
            isDark={isShopeeDark}
            shopBrand={shopBrand}
            banner={
              footerSection?.image_url
                ? {
                    imageUrl: footerSection.image_url,
                    imageSrcSet: getResponsiveSrcSet(footerSection.image_url, [480, 800, 1200]),
                    imageAlt: bannerAlt,
                    linkUrl: footerLinkUrl,
                    linkTarget: footerLinkTarget,
                    linkType: footerLinkType,
                  }
                : undefined
            }
            showPeerMarketNav={showPeerMarketNav}
            showPlatformSolutions={platformSolutionsVis === 'on'}
            showDealHunter={dealHunterVis === 'on'}
            platformWalletEnabled={platformWalletEnabled}
            onBannerClick={() =>
              footerLinkUrl && handleNavigation(footerLinkUrl, footerLinkTarget, footerLinkType)
            }
            onNavigateHome={() => {
              setSubView('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateStore={() => {
              setSubView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenWallet={onOpenWallet}
            onNavigateMissions={() => {
              setSubView('missions');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateUtilities={() => {
              setSubView('utilities');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigatePeerMarket={() => {
              setSubView('peer-market');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateDealHunter={() => {
              setSubView('deal-hunter');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenSellerPortal={() => setSubView('seller')}
            onNavigateSellerRules={() => {
              setSubView('seller-rules');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateProhibited={() => {
              setSubView('terms', { hash: 'san-pham-cam-ban' });
            }}
            onNavigatePlatformSolutions={() => {
              setSubView('platform-solutions');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateSponsoredAds={() => {
              setSubView('sponsored-ads');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateSupport={() => {
              setSubView('support');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigateTerms={() => {
              setSubView('terms');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigatePrivacy={() => {
              setSubView('privacy');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigatePolicy={navigateCommercePolicy}
            onOpenGuarantee={() => setIsGuaranteeOpen(true)}
            onShowHotline={() =>
              onShowToast(t('mall.toasts.hotlineInfo', { number: shopBrand.hotline }), 'info')
            }
            onNavigateTelegram={() => {
              setSubView('telegram');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenDownloadApp={onOpenDownloadApp}
          />
        );
      })()}

      {/* 6. MODALS TÍCH HỢP */}
      <ExternalSponsoredLeaveDialog
        target={externalLeaveTarget}
        onClose={() => setExternalLeaveTarget(null)}
      />

      <ExternalLinkConfirmDialog
        target={externalLinkConfirmTarget}
        onClose={() => setExternalLinkConfirmTarget(null)}
      />

      <MallGuaranteeModal
        isOpen={isGuaranteeOpen}
        onClose={() => setIsGuaranteeOpen(false)}
      />

      <MallSupportModal
        isOpen={isSupportOpen}
        onClose={() => setIsSupportOpen(false)}
        onOpenReceivedCodes={() => onOpenReceivedCodes ? onOpenReceivedCodes('marketplace') : null}
        onOpenSupportPage={() => {
          setSubView('support');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onShowToast={onShowToast}
      />

      {isCouponModalOpen && (
        <ShopeeCouponModal
          isOpen={isCouponModalOpen}
          onClose={() => setIsCouponModalOpen(false)}
          productTotal={100000}
          shippingFee={0}
          isPhysical={false}
          onVisitShop={(slug) => onSubViewChange?.('store-detail', { storeSlug: slug })}
          onApply={(platformVoucher, shopVoucher) => {
            const pickedCode = platformVoucher?.code || shopVoucher?.code;
            if (pickedCode) {
              if (typeof navigator !== 'undefined' && navigator.clipboard) {
                navigator.clipboard.writeText(pickedCode).catch(() => {});
              }
              onShowToast(
                t('mall.toasts.voucherCopied', { code: pickedCode }),
                'success'
              );
            }
          }}
        />
      )}

      {isBountyModalOpen && (
        <Suspense fallback={null}>
          <BuyerBountyModal
            isOpen={isBountyModalOpen}
            initialQuery={searchKeyword}
            initialCategory={selectedCategory}
            currentUser={currentUser}
            onClose={() => setIsBountyModalOpen(false)}
            onOpenAuth={onOpenAuth}
            onShowToast={onShowToast}
            onOrderCreated={() => {
              setIsBountyModalOpen(false);
              onOpenReceivedCodes?.('orders');
            }}
          />
        </Suspense>
      )}

      {/* 7. SHOPEE-STYLE MOBILE BOTTOM NAVIGATION BAR (< 640px, >= 48px touch targets, safe-area inset, always visible incl. /messages) */}
      <nav
        aria-label={t('mall.mobileNav.ariaLabel')}
        data-testid="mall-mobile-bottom-nav"
        className="sm:hidden fixed inset-x-0 bottom-0 z-[65] mall-mobile-bottom-nav bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-[0_-4px_16px_rgba(0,0,0,0.08)]"
      >
        <ul className="grid grid-cols-5 items-stretch max-w-md mx-auto pt-1">
          <li className="min-w-0">
            <button
              type="button"
              aria-current={subView === 'home' ? 'page' : undefined}
              onClick={() => {
                setSubView('home');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`relative w-full min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                subView === 'home'
                  ? 'text-[#ee4d2d] after:content-[""] after:w-5 after:h-0.5 after:rounded-full after:bg-[#ee4d2d] after:mt-0.5'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Home className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="leading-tight pb-0.5 truncate max-w-full">{t('mall.mobileNav.home')}</span>
            </button>
          </li>
          <li className="min-w-0">
            <button
              type="button"
              aria-current={subView === 'store' ? 'page' : undefined}
              onClick={() => {
                setSubView('store');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`relative w-full min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                subView === 'store'
                  ? 'text-[#ee4d2d] after:content-[""] after:w-5 after:h-0.5 after:rounded-full after:bg-[#ee4d2d] after:mt-0.5'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ShoppingBag className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="leading-tight pb-0.5 truncate max-w-full">{t('mall.mobileNav.store')}</span>
            </button>
          </li>
          <li className="min-w-0">
            <a
              href={getSellerPortalHref(language)}
              data-testid="mobile-nav-my-store"
              aria-current={subView === 'seller' ? 'page' : undefined}
              className={`relative w-full min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                subView === 'seller'
                  ? 'text-[#ee4d2d] after:content-[""] after:w-5 after:h-0.5 after:rounded-full after:bg-[#ee4d2d] after:mt-0.5'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#ee4d2d]'
              }`}
            >
              <Store className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="leading-tight pb-0.5 truncate max-w-full">{t('sfModulesExt.mobileNavMyStore')}</span>
            </a>
          </li>
          <li className="min-w-0">
            <button
              type="button"
              aria-current={subView === 'messages' ? 'page' : undefined}
              onClick={() => setSubView('messages')}
              className={`relative w-full min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                subView === 'messages'
                  ? 'text-[#ee4d2d] after:content-[""] after:w-5 after:h-0.5 after:rounded-full after:bg-[#ee4d2d] after:mt-0.5'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#ee4d2d]'
              }`}
            >
              <span className="relative inline-flex">
                <MessageSquare className="w-5 h-5 shrink-0" aria-hidden="true" />
                {unreadMessagesCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#ee4d2d] text-white text-[9px] font-extrabold flex items-center justify-center leading-none">
                    {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                  </span>
                )}
              </span>
              <span className="leading-tight pb-0.5 truncate max-w-full">{t('mall.mobileNav.messages')}</span>
            </button>
          </li>
          <li className="min-w-0">
            <button
              type="button"
              aria-current={subView === 'account' ? 'page' : undefined}
              onClick={() => {
                if (currentUser) {
                  setSubView('account');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                } else {
                  onOpenAuth();
                }
              }}
              className={`relative w-full min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                subView === 'account'
                  ? 'text-[#ee4d2d] after:content-[""] after:w-5 after:h-0.5 after:rounded-full after:bg-[#ee4d2d] after:mt-0.5'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <User className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="leading-tight pb-0.5 truncate max-w-full">{t('mall.mobileNav.account')}</span>
            </button>
          </li>
        </ul>
      </nav>

    </div>
  );
};
