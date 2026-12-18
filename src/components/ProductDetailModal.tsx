import confetti from 'canvas-confetti';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { PHYSICAL_DEFAULT_IMAGE_URL, resolveProductCoverImage, sanitizeImageUrl } from '../utils/safeImageUrl';
import { AccessibleModalShell } from './ui/AccessibleModalShell';
import { PaymentCountryBadge } from './common/PaymentCountryBadge';
import { resolveProductFulfillmentAndEscrow, pickPolicyText } from '../utils/fulfillmentAndEscrowPolicy';
import { resolveStorefrontPromoBadge, resolveStorefrontTrustBadge } from '../utils/productCardPresenter';
import { getLocalizedSellerIndustryLabel } from '../config/sellerIndustries';
import {
  focusRestoredAuthTrigger,
  getProductRestoreFocusSelectors,
  type ProductAuthTriggerSlot,
  type ProductRestoreFocusRequest,
} from '../utils/authReturnContext';
import { getActiveBrandIdentity } from '../utils/brandRuntime';
import { dispatchOpenChatIntent } from '../hooks/useAdaptiveMessaging';
import {
  X,
  MessageSquare,
  AlertCircle,
  ShieldCheck,
  Zap,
  ZoomIn,
  LogIn,
  Share2,
  BookOpen,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Package,
  CheckCircle2,
  Star,
  Clock,
  Sparkles,
  Minus,
  Plus,
  ShoppingCart,
  Truck,
  Tag,
  Store,
  Heart,
  MapPin,
  Ticket,
  Check,
  BellRing,
  Copy,
  CreditCard,
  ShieldOff,
  Home,
} from 'lucide-react';
import type { StoreProduct, UtilityProduct, UserProfile, ProductPackageVariant } from '../types/game';
import { formatCore, normalizeVietnamese } from '../utils/textUtils';
import { normalizeAsciiLower } from '../utils/asciiNormalize';

const SPEC_LABEL_I18N_MAP: Record<string, string> = {
  'thuong hieu': 'sfModulesExt.specBrand',
  'thuong hieu nguon goc': 'sfModulesExt.specBrandOrigin',
  'ket noi chuan cam': 'sfModulesExt.specConnectivity',
  'bao hanh': 'sfModulesExt.specWarranty',
  'bao hanh ma so': 'sfModulesExt.specCodeWarranty',
  'che do bao hanh': 'sfModulesExt.specWarrantyPolicy',
  'bao hanh doi tra': 'sfModulesExt.specWarrantyReturn',
  'xuat xu': 'sfModulesExt.specOrigin',
  'xuat xu vung nguyen lieu': 'sfModulesExt.specOriginRegion',
};
import { marketingService } from '../services/marketingService';
import { dataService } from '../services/dataService';
import { cartService } from '../services/cartService';
import { wishlistService } from '../services/wishlistService';
import { offerService } from '../services/offerService';
import { getProductPackages } from '../utils/productPackageUtils';
import { GuideLinksBanner } from './GuideLinksBanner';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { getStorefrontLangPrefix } from '../i18n/storefrontMultilangText';
import { PackageShareModal } from './PackageShareModal';
import { ProductReviewsSection, type ProductReviewsLoadState } from './ProductReviewsSection';
import { ShopRiskBanner, ShopRiskRetry } from './ShopRiskBanner';
import { useShopRiskCheck } from '../hooks/useShopRiskCheck';
import {
  DEFAULT_PUBLIC_DIGITAL_FEATURES,
  fetchPublicDigitalFeatures,
  type PublicDigitalFeaturesState,
} from '../services/digitalFeaturesService';
import {
  getExternalOutboundPath,
  getExternalPlatformMeta,
  isExternalLinkProduct,
} from '../utils/externalLinkClassifier';
import {
  ExternalLinkConfirmDialog,
  type ExternalLinkConfirmTarget,
} from './mall/ExternalLinkConfirmDialog';
import { ProductSellerTrustCard } from './product/ProductSellerTrustCard';
import { ProductRelatedGrid } from './product/ProductRelatedGrid';

const OfferComparePanel = React.lazy(() =>
  import('./digital/OfferComparePanel').then((m) => ({ default: m.OfferComparePanel }))
);
const DigitalWatchModal = React.lazy(() =>
  import('./digital/DigitalWatchModal').then((m) => ({ default: m.DigitalWatchModal }))
);
const PickBundleModal = React.lazy(() =>
  import('./digital/PickBundleModal').then((m) => ({ default: m.PickBundleModal }))
);

export interface ProductDetailModalProps {
  product: StoreProduct | UtilityProduct | null;
  displayMode?: 'modal' | 'page';
  initialPackageId?: string;
  initialDescExpanded?: boolean;
  onClose: () => void;
  onBuyNow: (product: any, selectedPackage?: ProductPackageVariant, quantity?: number) => void;
  currentUser?: UserProfile | null;
  onOpenAuth?: (ctx?: { product: any; packageId: string | null; triggerSlot: ProductAuthTriggerSlot; descExpanded?: boolean }) => void;
  restoreFocusRequest?: ProductRestoreFocusRequest | null;
  onRestoreFocusApplied?: () => void;
  onOpenShare?: (product: any) => void;
  onFindSimilar?: (product: any) => void;
  onSelectRelatedProduct?: (product: StoreProduct) => void;
  onNavigateHome?: () => void;
  onNavigateStore?: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product: rawProduct,
  displayMode = 'modal',
  initialPackageId,
  initialDescExpanded = false,
  onClose,
  onBuyNow,
  currentUser,
  onOpenAuth,
  restoreFocusRequest,
  onRestoreFocusApplied,
  onOpenShare,
  onFindSimilar,
  onSelectRelatedProduct,
  onNavigateHome,
  onNavigateStore,
  onShowToast,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const isPageMode = displayMode === 'page';
  const riskBannerRef = useRef<HTMLDivElement | null>(null);
  const variantSectionRef = useRef<HTMLDivElement | null>(null);
  const [storeSyncVersion, setStoreSyncVersion] = useState(0);
  const [fetchedDetail, setFetchedDetail] = useState<any | null>(null);
  const [digitalFlags, setDigitalFlags] = useState<PublicDigitalFeaturesState>(DEFAULT_PUBLIC_DIGITAL_FEATURES);
  const [showWatchModal, setShowWatchModal] = useState(false);
  const [showBundleModal, setShowBundleModal] = useState(false);
  const [externalConfirmTarget, setExternalConfirmTarget] = useState<ExternalLinkConfirmTarget | null>(null);
  const [trialBusy, setTrialBusy] = useState(false);
  const [trialResult, setTrialResult] = useState<{
    mode: string;
    previewUrl?: string;
    trialToken?: string;
    instructions?: string;
    copied?: boolean;
  } | null>(null);
  const addingToCartRef = useRef(false);

  useEffect(() => {
    if (!rawProduct) return;
    let active = true;
    const refreshFlags = () => {
      fetchPublicDigitalFeatures().then((res) => {
        if (active) setDigitalFlags(res);
      });
    };
    refreshFlags();
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshFlags();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [rawProduct]);
  useEffect(() => {
    const handleSync = () => setStoreSyncVersion((v) => v + 1);
    window.addEventListener('pine_store_products_updated', handleSync);
    return () => window.removeEventListener('pine_store_products_updated', handleSync);
  }, []);

  // Hide global 5-tab mobile bottom nav when Product Detail page sticky CTA bar is active (prevents stacked bottom bars on 390x844)
  useEffect(() => {
    if (!isPageMode || typeof document === 'undefined') return;
    document.body.dataset.hideMobileBottomNav = 'true';
    return () => {
      delete document.body.dataset.hideMobileBottomNav;
    };
  }, [isPageMode]);

  const prevFetchedProductIdRef = useRef<string>('');
  useEffect(() => {
    const id = rawProduct?.id ? String(rawProduct.id).trim() : '';
    if (prevFetchedProductIdRef.current !== id) {
      prevFetchedProductIdRef.current = id;
      setFetchedDetail(null);
      setTrialResult(null);
    }
    if (!id) return;
    const rawAny = rawProduct as any;
    const localHit = dataService.getStoreProducts().find((p) => String(p.id) === id);
    const hasPrice = Number(localHit?.current_price ?? rawAny.current_price ?? rawAny.price_core ?? 0) > 0;
    const hasStock = typeof (localHit?.stock_quantity ?? rawAny.stock_quantity) === 'number';
    const hasContractMeta = Boolean(
      (localHit as any)?.license_type &&
        (localHit as any)?.trial_mode !== undefined &&
        (localHit as any)?.warranty_policy_text !== undefined &&
        (localHit as any)?.usage_guide_text !== undefined
    );
    if (localHit && hasPrice && hasStock && hasContractMeta) return;
    let cancelled = false;
    fetch(`/api/products/${encodeURIComponent(id)}`, { method: 'GET', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!cancelled && payload?.success && payload?.data) {
          setFetchedDetail(payload.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [rawProduct, storeSyncVersion]);

  const product = useMemo(() => {
    if (!rawProduct) return null;
    const rawAny = rawProduct as any;
    const fresh = rawProduct.id
      ? dataService.getStoreProducts().find((p) => String(p.id) === String(rawProduct.id))
      : undefined;
    const resolvedBase = fresh && fetchedDetail ? { ...fresh, ...fetchedDetail } : fresh || fetchedDetail;
    const fallbackPrice = Number(
      resolvedBase?.current_price ??
        resolvedBase?.price_core ??
        rawAny.current_price ??
        rawAny.price_core ??
        rawAny.priceCore ??
        0
    );
    const fallbackOriginalPrice = Number(
      resolvedBase?.original_price ??
        resolvedBase?.original_price_core ??
        rawAny.original_price ??
        rawAny.originalPrice ??
        fallbackPrice
    );
    const fallbackStock =
      typeof resolvedBase?.stock_quantity === 'number'
        ? resolvedBase.stock_quantity
        : typeof rawAny.stock_quantity === 'number'
          ? rawAny.stock_quantity
          : typeof rawAny.stockQuantity === 'number'
            ? rawAny.stockQuantity
            : 0;

    return {
      ...rawAny,
      ...(resolvedBase || {}),
      game_slug: resolvedBase?.game_slug ?? rawAny.game_slug ?? rawAny.gameSlug ?? '',
      game_name: resolvedBase?.game_name ?? rawAny.game_name ?? rawAny.gameName ?? '',
      current_price: fallbackPrice,
      original_price: fallbackOriginalPrice,
      stock_quantity: fallbackStock,
      cover_image_url: resolvedBase?.cover_image_url ?? rawAny.cover_image_url ?? rawAny.coverUrl ?? '',
      game_icon_url: resolvedBase?.game_icon_url ?? rawAny.game_icon_url ?? rawAny.coverUrl ?? '',
      packages: rawAny.packages?.length
        ? rawAny.packages
        : (resolvedBase as any)?.packages,
    };
  }, [rawProduct, storeSyncVersion, fetchedDetail]);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [isZoomed, setIsZoomed] = useState(false);
  const [activeInfoTab, setActiveInfoTab] = useState<'overview' | 'guide' | 'warranty' | 'specs'>('overview');
  const [trackedProductId, setTrackedProductId] = useState<string | undefined>(product?.id);
  const [isDescExpanded, setIsDescExpanded] = useState<boolean>(() => Boolean(initialDescExpanded));
  if (product?.id !== trackedProductId) {
    setTrackedProductId(product?.id);
    setIsDescExpanded(Boolean(initialDescExpanded));
    setActiveInfoTab('overview');
  }
  const relatedCatalog = useMemo(() => dataService.getStoreProducts(), [storeSyncVersion]);
  const [quantity, setQuantity] = useState(1);
  const sellerIdForRisk = String((product as any)?.seller_id || (product as any)?.sellerId || '').trim();
  const isSellerStoreProduct = Boolean(sellerIdForRisk && sellerIdForRisk !== 'admin_store');
  const { risks, checking, failed: riskCheckFailed, retry: retryRiskCheck } = useShopRiskCheck(
    isSellerStoreProduct ? sellerIdForRisk : ''
  );
  const shopRisk = risks[sellerIdForRisk];
  const isRiskChecking = checking || riskCheckFailed;
  const [riskAckChecked, setRiskAckChecked] = useState<boolean>(false);

  useEffect(() => {
    setRiskAckChecked(false);
  }, [sellerIdForRisk, product?.id, shopRisk?.updated_at]);

  const isRiskBlocked = Boolean(
    isSellerStoreProduct && shopRisk && (shopRisk.hard_blocked || shopRisk.risk_tier === 'BLOCKED')
  );
  const isRiskHighUnacked = Boolean(
    isSellerStoreProduct && shopRisk && shopRisk.risk_tier === 'HIGH' && !riskAckChecked
  );
  const [packageToShare, setPackageToShare] = useState<ProductPackageVariant | null>(null);
  const [offerData, setOfferData] = useState<Pick<import('../services/offerService').CachedOfferData, 'campaign' | 'offers'>>(() => {
    const slug = (product as any)?.game_slug || '';
    const cached = offerService.getCached(slug);
    if (cached) {
      return {
        campaign: cached.campaign,
        offers: cached.offers || {},
      };
    }
    return { offers: {} };
  });
  const [, setTick] = useState(0);
  const productPolicy = useMemo(
    () => resolveProductFulfillmentAndEscrow(product as any, platformWalletEnabled ? 'CORE_WALLET' : 'DIRECT_SEPAY'),
    [product, platformWalletEnabled]
  );

  // Package options list (pass language explicitly + depend on t so updates apply once lazy locale chunks load)
  const packages: ProductPackageVariant[] = useMemo(() => {
    if (!product) return [];
    return getProductPackages(product, language);
  }, [product, language, t]);

  const packagesKey = useMemo(
    () => packages.map((p) => `${p.id}:${typeof p.stock_quantity === 'number' ? p.stock_quantity : ''}`).join('|'),
    [packages]
  );

  const findMatchingPackage = (pkgs: ProductPackageVariant[], targetId?: string): ProductPackageVariant | undefined => {
    const clean = String(targetId || '').trim().toLowerCase();
    if (!clean) return undefined;
    return pkgs.find((p) => String(p.id || '').trim().toLowerCase() === clean);
  };

  const getInitialPkgId = () => {
    const matched = findMatchingPackage(packages, initialPackageId);
    if (matched) return matched.id;
    const firstInStock = packages.find((p) => {
      const s = typeof p.stock_quantity === 'number' ? p.stock_quantity : (product?.stock_quantity ?? 0);
      return s > 0;
    });
    return firstInStock?.id || packages[0]?.id || product?.id || '';
  };

  const [selectedPackageId, setSelectedPackageId] = useState<string>(getInitialPkgId);
  const hasUserPickedPackageRef = useRef<boolean>(false);
  const [isWishlisted, setIsWishlisted] = useState<boolean>(() => Boolean(product?.id && wishlistService.isInWishlist(product.id, 'product')));

  useEffect(() => {
    if (product?.id) {
      setIsWishlisted(wishlistService.isInWishlist(product.id, 'product'));
    }
  }, [product?.id]);

  useEffect(() => {
    hasUserPickedPackageRef.current = false;
    setActiveImageIdx(0);
    setIsZoomed(false);
    setIsDescExpanded(Boolean(initialDescExpanded));
    setQuantity(1);
    setLiveStock(null);
    const matched = findMatchingPackage(packages, initialPackageId);
    if (matched) {
      setSelectedPackageId(matched.id);
    } else if (packages.length > 0) {
      const firstInStock = packages.find((p) => {
        const s = typeof p.stock_quantity === 'number' ? p.stock_quantity : (product?.stock_quantity ?? 0);
        return s > 0;
      });
      setSelectedPackageId(firstInStock?.id || packages[0].id);
    }
  }, [product?.id, initialPackageId, initialDescExpanded]);

  // Sync selected package when `packages` hydrates from D1 or stock updates (without overriding manual user selection)
  useEffect(() => {
    if (packages.length === 0) return;
    const currentValid = packages.find((p) => p.id === selectedPackageId);
    if (!hasUserPickedPackageRef.current) {
      const matched = findMatchingPackage(packages, initialPackageId);
      if (matched) {
        if (matched.id !== selectedPackageId) setSelectedPackageId(matched.id);
        return;
      }
      const currentStock = currentValid
        ? (typeof currentValid.stock_quantity === 'number' ? currentValid.stock_quantity : (product?.stock_quantity ?? 0))
        : 0;
      if (!currentValid || currentStock <= 0) {
        const firstInStock = packages.find((p) => {
          const s = typeof p.stock_quantity === 'number' ? p.stock_quantity : (product?.stock_quantity ?? 0);
          return s > 0;
        });
        const nextId = firstInStock?.id || packages[0].id;
        if (nextId && nextId !== selectedPackageId) {
          setSelectedPackageId(nextId);
        }
      }
    } else if (!currentValid) {
      const firstInStock = packages.find((p) => {
        const s = typeof p.stock_quantity === 'number' ? p.stock_quantity : (product?.stock_quantity ?? 0);
        return s > 0;
      });
      setSelectedPackageId(firstInStock?.id || packages[0].id);
    }
  }, [product?.id, initialPackageId, packagesKey]);

  useEffect(() => {
    const handleUpdate = () => setTick((t) => t + 1);
    const unsub = dataService.subscribe(handleUpdate);
    const unsubStock = marketingService.subscribeStockChange(handleUpdate);
    const unsubSold = marketingService.subscribeSoldCountChange(handleUpdate);
    window.addEventListener('pine_virtual_stock_updated', handleUpdate);
    window.addEventListener('pine_sold_count_updated', handleUpdate);
    window.addEventListener('pine_utilities_updated', handleUpdate);
    return () => {
      unsub();
      unsubStock();
      unsubSold();
      window.removeEventListener('pine_virtual_stock_updated', handleUpdate);
      window.removeEventListener('pine_sold_count_updated', handleUpdate);
      window.removeEventListener('pine_utilities_updated', handleUpdate);
    };
  }, []);

  // Fetch First Purchase Offer eligibility for the current account and game
  useEffect(() => {
    let isMounted = true;
    const fetchOffers = async () => {
      if (!product) return;
      try {
        const slug = (product as any).game_slug || '';
        const token = (typeof localStorage !== 'undefined' && localStorage.getItem('pine_auth_token')) ||
          (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('pine_auth_token')) ||
          currentUser?.session_token || '';

        const data = await offerService.fetchOffers(slug, token);
        if (isMounted && data) {
          setOfferData({
            campaign: data.campaign,
            offers: data.offers || {},
          });
        }
      } catch (e) {
        console.warn('[ProductDetailModal] fetchOffers error:', e);
      }
    };

    fetchOffers();
    return () => {
      isMounted = false;
    };
  }, [product?.id, (product as any)?.game_slug, currentUser?.id]);

  // Resolve currently selected package (hooks must execute before any early return)
  const selectedPackage: ProductPackageVariant | undefined = useMemo(() => {
    if (!product) return undefined;
    return (
      packages.find((p) => p.id === selectedPackageId) ||
      packages[0] || {
        id: product.id,
        name: product.title,
        price: product.current_price,
        original_price: product.original_price,
        stock_quantity: product.stock_quantity,
        note: pickPolicyText(
          resolveProductFulfillmentAndEscrow(
            product as any,
            platformWalletEnabled ? 'CORE_WALLET' : 'DIRECT_SEPAY'
          ).fulfillment.badge,
          language
        ),
        description: product.description,
      }
    );
  }, [packages, selectedPackageId, product, language, t, platformWalletEnabled]);

  // Resolve description for the selected package (prefer child package, fallback to parent product)
  const currentDescription = useMemo(() => {
    if (selectedPackage?.description && selectedPackage.description.trim()) {
      return selectedPackage.description;
    }
    if (selectedPackage?.id) {
      const rawStore = dataService.getStoreProducts().find((p) => p.id === selectedPackage.id);
      if (rawStore?.description && rawStore.description.trim()) return rawStore.description;
      const rawUtil = dataService.getUtilityProducts().find((u) => u.id === selectedPackage.id);
      if (rawUtil?.description && rawUtil.description.trim()) return rawUtil.description;
    }
    return product?.description || '';
  }, [selectedPackage, product]);

  const [liveStock, setLiveStock] = useState<number | null>(null);

  // Refresh live stock (stock_quantity) from server when opening modal or switching package
  useEffect(() => {
    setLiveStock(null);
    const targetId = selectedPackage?.id || product?.id;
    if (!targetId) return;

    let active = true;
    dataService.refreshRealStock(targetId).then(async (freshStock) => {
      if (!active) return;
      if (freshStock !== null) {
        setLiveStock(freshStock);
        return;
      }
      if (product?.id && targetId !== product.id && typeof selectedPackage?.stock_quantity !== 'number') {
        const parentStock = await dataService.refreshRealStock(product.id).catch(() => null);
        if (active && parentStock !== null) {
          setLiveStock(parentStock);
        }
      }
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedPackage?.id, product?.id]);

  const realStock = liveStock !== null
    ? liveStock
    : (typeof selectedPackage?.stock_quantity === 'number'
      ? selectedPackage.stock_quantity
      : (product?.stock_quantity ?? 0));

  useEffect(() => {
    if (isExternalLinkProduct(product)) {
      setQuantity(1);
      return;
    }
    if (realStock <= 0) {
      setQuantity(0);
    } else if (quantity > realStock) {
      setQuantity(realStock);
    } else if (quantity < 1) {
      setQuantity(1);
    }
  }, [realStock, selectedPackage?.id, product]);

  const [reviewsLoadInfo, setReviewsLoadInfo] = useState<{
    productId: string;
    state: ProductReviewsLoadState;
    averageRating?: number | null;
    totalReviews?: number;
  }>({
    productId: '',
    state: 'loading',
    averageRating: null,
    totalReviews: 0,
  });
  const userMovedFocusRef = useRef(false);
  const cleanupRestoredFocusRingRef = useRef<(() => void) | null>(null);

  const handleReviewsLoadStateChange = useCallback(
    (info: {
      productId: string;
      state: ProductReviewsLoadState;
      averageRating?: number | null;
      totalReviews?: number;
    }) => {
      setReviewsLoadInfo(info);
    },
    []
  );

  const isMatchingRestoreReq = Boolean(
    product &&
      restoreFocusRequest &&
      (!restoreFocusRequest.productId || restoreFocusRequest.productId === product.id)
  );

  // Dispose any active restored focus ring on product switch or modal unmount (NOT when restoreFocusRequest is consumed!)
  useEffect(() => {
    return () => {
      cleanupRestoredFocusRingRef.current?.();
      cleanupRestoredFocusRingRef.current = null;
    };
  }, [product?.id]);

  // Scope manual-interaction listeners strictly to THIS ProductDetailModal <dialog> or dedicated page container & restore nonce
  // (respects genuinely fast clicks inside the newly mounted modal/page while ignoring events from a prior AuthModal dialog).
  useEffect(() => {
    userMovedFocusRef.current = false;
    if (!product || !isMatchingRestoreReq || typeof document === 'undefined') return;

    const titleEl = document.getElementById('product-detail-modal-title');
    const productDialog =
      titleEl?.closest('dialog') ||
      titleEl?.closest<HTMLElement>('[data-testid="product-sales-page"]') ||
      null;
    if (!productDialog) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        userMovedFocusRef.current = true;
        cleanupRestoredFocusRingRef.current?.();
        cleanupRestoredFocusRingRef.current = null;
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && productDialog.contains(e.target)) {
        userMovedFocusRef.current = true;
        cleanupRestoredFocusRingRef.current?.();
        cleanupRestoredFocusRingRef.current = null;
      }
    };
    productDialog.addEventListener('keydown', onKeyDown, true);
    productDialog.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      productDialog.removeEventListener('keydown', onKeyDown, true);
      productDialog.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [product?.id, restoreFocusRequest?.nonce, isMatchingRestoreReq]);

  const restoreFocusSelectors = useMemo(() => {
    if (!product || !isMatchingRestoreReq || !restoreFocusRequest) return undefined;
    if (restoreFocusRequest.slot === 'reviews') {
      if (reviewsLoadInfo.productId !== product.id || reviewsLoadInfo.state === 'loading') {
        return undefined;
      }
      return getProductRestoreFocusSelectors('reviews', restoreFocusRequest.outcome);
    }
    return getProductRestoreFocusSelectors(restoreFocusRequest.slot, restoreFocusRequest.outcome);
  }, [
    product?.id,
    isMatchingRestoreReq,
    restoreFocusRequest?.slot,
    restoreFocusRequest?.outcome,
    reviewsLoadInfo.productId,
    reviewsLoadInfo.state,
  ]);

  // Re-apply focus once async risk-check (for buy/watch/offer slots) OR async reviews fetch (for reviews slot) settles (Muse #1 / #5)
  useEffect(() => {
    if (!product || !selectedPackage || !isMatchingRestoreReq || !restoreFocusRequest || typeof document === 'undefined') {
      return;
    }
    if (restoreFocusRequest.slot === 'reviews') {
      if (reviewsLoadInfo.productId !== product.id || reviewsLoadInfo.state === 'loading') {
        return;
      }
    } else if (isRiskChecking) {
      return;
    }

    if (userMovedFocusRef.current) {
      onRestoreFocusApplied?.();
      return;
    }

    const selectors = getProductRestoreFocusSelectors(restoreFocusRequest.slot, restoreFocusRequest.outcome);
    const raf = window.requestAnimationFrame(() => {
      if (userMovedFocusRef.current) {
        onRestoreFocusApplied?.();
        return;
      }
      const titleEl = document.getElementById('product-detail-modal-title');
      const productDialog = titleEl?.closest('dialog');
      const productContainer: HTMLElement | null = productDialog
        ? (productDialog.open ? productDialog : null)
        : titleEl?.closest<HTMLElement>('[data-testid="product-sales-page"]') || null;
      if (!productContainer) return;

      for (const sel of selectors) {
        const el = productContainer.querySelector<HTMLElement>(sel);
        if (!el || (el as HTMLButtonElement).disabled) continue;
        const rects = el.getClientRects();
        if (rects.length > 0 && (el.offsetWidth > 0 || el.offsetHeight > 0)) {
          if (restoreFocusRequest.slot === 'reviews') {
            try {
              el.scrollIntoView({ block: 'nearest' });
            } catch {}
          }
          cleanupRestoredFocusRingRef.current?.();
          cleanupRestoredFocusRingRef.current = focusRestoredAuthTrigger(el);
          onRestoreFocusApplied?.();
          return;
        }
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [
    product,
    selectedPackage,
    isMatchingRestoreReq,
    restoreFocusRequest?.nonce,
    restoreFocusRequest?.slot,
    restoreFocusRequest?.outcome,
    isRiskChecking,
    reviewsLoadInfo.productId,
    reviewsLoadInfo.state,
    onRestoreFocusApplied,
  ]);

  if (!product || !selectedPackage) return null;

  const isStoreProduct = 'game_slug' in product;
  const rawGameName = isStoreProduct
    ? (product as StoreProduct).game_name
    : (product as UtilityProduct).category_label || (product as UtilityProduct).category || t('productDetailModal.utility');
  const gameName = rawGameName ? getLocalizedSellerIndustryLabel(rawGameName, language, t) : rawGameName;

  const rawDefaultImg = resolveProductCoverImage(product, '/package-placeholder.svg');
  const defaultImg = rawDefaultImg.includes('test-game.webp') ? '/package-placeholder.svg' : rawDefaultImg;

  const rawProductImages: unknown[] = Array.isArray(product.product_images) && product.product_images.length > 0
    ? product.product_images
    : (Array.isArray((product as any).images) && (product as any).images.length > 0 ? (product as any).images : []);
  const cleanProductImages: string[] = rawProductImages
    .map((u) => sanitizeImageUrl(typeof u === 'string' ? u : ''))
    .filter((u): u is string => Boolean(u) && !u.includes('test-game.webp'));
  const images: string[] = cleanProductImages.length > 0 ? cleanProductImages : [defaultImg];
  const isActiveImgPlaceholder = images[activeImageIdx]?.includes('package-placeholder.svg');

  // Inventory & Sold count of selected package (when realStock > 0, ensure displayStock >= 1)
  const displayStock = realStock <= 0 ? 0 : Math.max(1, marketingService.getDisplayStock(selectedPackage.id || product.id, realStock));
  const displaySold = marketingService.getSoldDisplay({
    ...selectedPackage,
    created_at: product.created_at,
    fomo_anchor_time: (product as any).fomo_anchor_time,
  } as any);
  const isExternalLink = isExternalLinkProduct(product);
  const extPlatformCode = String((product as any).external_platform || 'OTHER_EXTERNAL').toUpperCase();
  const extDomain = String((product as any).external_domain || '').trim();
  const extPlatformMeta = getExternalPlatformMeta(extPlatformCode);
  const extPlatformLabel = extPlatformMeta?.label || t('externalLink.otherExternalLabel');
  const isOutOfStock = isExternalLink ? false : (realStock <= 0 || displayStock <= 0);

  // Decide whether to display "Sold" count based on global setting + per-product setting
  const isGlobalSoldEnabled = isStoreProduct
    ? (typeof window !== 'undefined' ? (localStorage.getItem('pine_store_global_show_sold') !== 'false' && localStorage.getItem('pine_admin_show_sold_store') !== 'false') : true)
    : (typeof window !== 'undefined' ? (localStorage.getItem('pine_utilities_global_show_sold') !== 'false' && localStorage.getItem('pine_admin_show_sold_util') !== 'false') : true);
  const isSoldVisible = isGlobalSoldEnabled && (product as any).show_sold_count !== false;

  const isPhysicalProduct = !isExternalLink && (product as any).product_type === 'physical';
  const isVnd =
    !platformWalletEnabled ||
    isPhysicalProduct ||
    dataService.getWebsiteBranding()?.currencyMode === 'VND' ||
    (product as any)?.industry !== 'gaming';
  const formatPriceVal = (amount: number) => (isVnd ? formatCurrency(amount) : formatCore(amount, language));

  const currentPrice = selectedPackage.price;
  const originalPrice = (typeof selectedPackage.original_price === 'number' && selectedPackage.original_price > 0)
    ? selectedPackage.original_price
    : currentPrice;

  // Check First Purchase Offer & Escalating Price rules for the selected package
  const selectedOffer = offerData.offers[selectedPackage.id];
  const isSelectedEscalating = selectedPackage.sale_mode === 'escalating' || Boolean(selectedOffer?.escalating?.is_escalating);
  
  const rawEsc = selectedOffer?.escalating;
  const escBase = Number(rawEsc?.base_price ?? rawEsc?.escalating_base_price ?? selectedPackage.escalating_base_price ?? selectedPackage.price ?? currentPrice) || currentPrice;
  const escStep = Number(rawEsc?.step ?? rawEsc?.escalating_step ?? selectedPackage.escalating_step ?? 0) || 0;
  const escMax = (rawEsc?.max_price !== undefined && rawEsc?.max_price !== null)
    ? Number(rawEsc.max_price)
    : ((rawEsc?.escalating_max_price !== undefined && rawEsc?.escalating_max_price !== null)
      ? Number(rawEsc.escalating_max_price)
      : (selectedPackage.escalating_max_price !== undefined && selectedPackage.escalating_max_price !== null ? Number(selectedPackage.escalating_max_price) : null));
  const escCompleted = Number(rawEsc?.completed_count ?? selectedPackage.escalating_completed_count ?? 0) || 0;
  const rawCurrent = Number(rawEsc?.current_price ?? rawEsc?.current_calculated_price ?? selectedPackage.escalating_current_price);
  const escCurrent = (rawCurrent > 0)
    ? rawCurrent
    : (escMax !== null && escMax > 0 ? Math.min(escBase + (escCompleted * escStep), escMax) : (escBase + (escCompleted * escStep)));
  const rawNext = Number(rawEsc?.next_price ?? rawEsc?.next_step_price ?? selectedPackage.escalating_next_price);
  const escNext = (rawNext > 0)
    ? rawNext
    : (escMax !== null && escMax > 0 ? Math.min(escBase + ((escCompleted + 1) * escStep), escMax) : (escBase + ((escCompleted + 1) * escStep)));

  const selectedEscData = {
    is_escalating: isSelectedEscalating,
    base_price: escBase,
    step: escStep,
    max_price: escMax,
    completed_count: escCompleted,
    current_price: escCurrent,
    next_price: escNext,
  };

  const isTruthyFlagVal = (val: unknown): boolean => val === true || val === 1 || String(val) === '1' || String(val) === 'true';
  // Check per-package First Purchase flag: MUST be explicitly enabled (true / 1)
  const isSelectedFpFlag = isTruthyFlagVal(selectedPackage.first_purchase_enabled);

  const selectedMaxPrice = selectedPackage.first_purchase_max_price
    ? Number(selectedPackage.first_purchase_max_price)
    : (offerData?.campaign?.max_original_price ?? 30000);

  const selectedCampaignOfferPrice = offerData?.campaign?.enabled
    ? Number(offerData.campaign.offer_price || 0)
    : 0;
  const selectedCustomOfferPrice = selectedPackage.first_purchase_price
    ? Number(selectedPackage.first_purchase_price)
    : 0;
  const selectedCandidateOfferPrice =
    selectedOffer?.offer_price !== undefined && selectedOffer?.offer_price !== null
      ? Number(selectedOffer.offer_price)
      : (selectedCustomOfferPrice > 0 ? selectedCustomOfferPrice : selectedCampaignOfferPrice);

  const defaultEligible =
    isSelectedFpFlag &&
    !isSelectedEscalating &&
    (selectedCustomOfferPrice > 0 || Boolean(offerData?.campaign?.enabled)) &&
    currentPrice <= selectedMaxPrice;

  const isSelectedOfferEligible =
    !isSelectedEscalating &&
    isSelectedFpFlag &&
    selectedCandidateOfferPrice > 0 &&
    selectedCandidateOfferPrice < currentPrice &&
    (selectedOffer !== undefined ? Boolean(selectedOffer.eligible) : defaultEligible);

  const rawOfferPrice = isSelectedOfferEligible ? selectedCandidateOfferPrice : currentPrice;

  const displayCurrentPrice = isSelectedEscalating
    ? selectedEscData.current_price
    : (isSelectedOfferEligible ? rawOfferPrice : currentPrice);

  const displayOriginalPrice = isSelectedEscalating
    ? displayCurrentPrice
    : (originalPrice > 0 ? originalPrice : currentPrice);

  // Calculate discount percentage from effective displayCurrentPrice vs original market displayOriginalPrice
  // Ensure each price tier shows its exact corresponding discount percentage (-90% for 2,000 Core, -87% for 2,600 Core)
  const discountPercent =
    isSelectedEscalating
      ? 0
      : (displayOriginalPrice > displayCurrentPrice
          ? Math.round(((displayOriginalPrice - displayCurrentPrice) / displayOriginalPrice) * 100)
          : 0);

  // Total price: Escalating packages are locked to quantity 1; billable quantity is clamped to live stock
  const effectiveSafeQty = isExternalLink ? 1 : isSelectedEscalating ? 1 : (realStock > 0 ? Math.min(Math.max(1, quantity), realStock) : 0);
  const totalPrice = isSelectedEscalating
    ? displayCurrentPrice
    : (effectiveSafeQty > 0
        ? (isSelectedOfferEligible
            ? displayCurrentPrice + (currentPrice * (effectiveSafeQty - 1))
            : currentPrice * effectiveSafeQty)
        : 0);

  const handleShare = async () => {
    const origin =
      typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
        ? window.location.origin
        : 'https://universal-mall-shop.pages.dev';
    const pathPrefix = isStoreProduct ? 'store#product' : 'utilities#utility';
    const shareUrl = `${origin}/${pathPrefix}=${product.id}`;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: product.title,
          text: t('packageShareModal.shareTextFormat', {
            name: product.title,
            game: gameName,
            price: formatPriceVal(displayCurrentPrice),
          }),
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err.name === 'AbortError') return;
      }
    }

    if (onOpenShare) {
      onOpenShare(product);
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl);
      if (onShowToast) {
        onShowToast(t('productDetailModal.linkCopiedToast'), t('store.copyUrl', { url: shareUrl }), 'success');
      }
    }
  };

  const handleDecreaseQty = () => {
    if (realStock <= 0) return;
    setQuantity((prev) => Math.max(1, prev - 1));
  };

  const handleIncreaseQty = () => {
    if (realStock <= 0 || quantity >= realStock) return;
    setQuantity((prev) => Math.min(realStock, prev + 1));
  };

  const handleQtyInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (realStock <= 0) {
      setQuantity(0);
      return;
    }
    const digits = e.target.value.replace(/\D/g, '');
    const val = parseInt(digits, 10);
    if (isNaN(val) || val < 1) {
      setQuantity(1);
    } else {
      setQuantity(Math.min(realStock, val));
    }
  };

  const handleAddToCart = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isRiskChecking || addingToCartRef.current) return;
    if (isRiskBlocked) {
      if (onShowToast) {
        onShowToast(
          t('shopRisk.blockedTitle', { shop: (product as any).seller_name || (product as any).brand || t('shopRisk.defaultShopLabel') }),
          t('shopRisk.blockedGenericDesc'),
          'error'
        );
      }
      return;
    }
    if (isOutOfStock) {
      if (onShowToast) onShowToast(t('productDetailModal.outOfStockToast'), t('productDetailModal.outOfStockProductDesc'), 'error');
      return;
    }
    addingToCartRef.current = true;
    try {
      const finalSafeQty = isSelectedEscalating ? 1 : (realStock > 0 ? Math.min(Math.max(1, quantity), realStock) : 1);
      const defaultPlatformBrand = getActiveBrandIdentity().brandName;
      const sellerDisplayName = (product as any).store_name || (product as any).seller_name || (product as any).brand || defaultPlatformBrand;
      const clickX = e.clientX;
      const clickY = e.clientY;
      const result = await cartService.addToCartDurable({
        productId: product.id,
        productName: product.title,
        priceCore: displayCurrentPrice,
        sellerId: sellerIdForRisk || 'admin_store',
        sellerName: sellerDisplayName,
        sellerSlug: (product as any).seller_slug || (sellerDisplayName ? sellerDisplayName.toLowerCase().replace(/\s+/g, '-') : 'universal-mall'),
        gameSlug: (product as any).game_slug,
        gameName: (product as any).brand || (product as any).game_name,
        coverUrl: product.cover_image_url || product.product_images?.[0],
        variantId: selectedPackage.id,
        variantName: selectedPackage.name,
        attributes: (selectedPackage as any).attributes,
        quantity: finalSafeQty,
        productType: isPhysicalProduct ? 'physical' : 'digital',
        weightGrams: Number((product as any).weight_grams || 0) || undefined,
        warehouseAddress: isPhysicalProduct ? ((product as any).warehouse_address || (product as any).origin || undefined) : undefined,
      });
      const displayLabel =
        result.displayName ||
        (selectedPackage.name && selectedPackage.name.trim().toLowerCase() !== product.title.trim().toLowerCase()
          ? `${product.title} (${selectedPackage.name})`
          : product.title);
      if (result.success && result.committed) {
        if (onShowToast) {
          onShowToast(
            t('productDetailModal.success'),
            t('cart.toasts.addedItem', { name: displayLabel }),
            'success'
          );
        }
        try {
          confetti({
            particleCount: 25,
            spread: 50,
            origin: { x: clickX / window.innerWidth, y: clickY / window.innerHeight }
          });
        } catch {}
      } else if (result.storageError || result.code === 'STORAGE_ERROR') {
        if (onShowToast) onShowToast(t('productDetailModal.notice'), t('cart.storageSaveFailedToast'), 'error');
      } else if (result.alreadyInCart || result.code === 'ALREADY_IN_CART') {
        if (onShowToast) {
          onShowToast(
            t('productDetailModal.notice'),
            t('cart.toasts.alreadyInCart', { name: displayLabel }),
            'info'
          );
        }
      } else if (result.code === 'INVALID_PRODUCT') {
        if (onShowToast) onShowToast(t('productDetailModal.notice'), t('cart.toasts.invalidProduct'), 'info');
      } else {
        if (onShowToast) onShowToast(t('productDetailModal.notice'), result.message, 'info');
      }
    } finally {
      addingToCartRef.current = false;
    }
  };

  const handleToggleWishlist = async () => {
    if (!product?.id) return;
    const meta = {
      target_id: product.id,
      target_type: 'product' as const,
      title: product.title,
      price: displayCurrentPrice,
      image_url: product.cover_image_url || product.product_images?.[0] || '',
      category: (product as any).brand || (product as any).category || 'MALL',
    };
    const res = await wishlistService.toggleWishlist(meta);
    setIsWishlisted(res.inWishlist);
    if (onShowToast) {
      onShowToast(
        res.inWishlist ? t('wishlist.addedToast') : t('wishlist.removedToast'),
        res.inWishlist ? t('wishlist.addedDesc') : '',
        'info'
      );
    }
  };

  if (typeof document === 'undefined') return null;

  const physicalShipFrom = (product as any).warehouse_address || (product as any).origin || '';
  const physicalWeightGrams = Number((product as any).weight_grams || 0);
  const physicalWarrantyHours = Number((product as any).warranty_hours || 0);
  const fulfillmentBadgeText = pickPolicyText(productPolicy.fulfillment.badge, language);
  const fulfillmentHeadlineText = pickPolicyText(productPolicy.fulfillment.headline, language);
  const fulfillmentDetailText = pickPolicyText(productPolicy.fulfillment.detail, language);
  const fulfillmentEtaText = pickPolicyText(productPolicy.fulfillment.etaLabel, language);
  const escrowHeadlineText = pickPolicyText(productPolicy.escrow.headline, language);
  const escrowDetailText = pickPolicyText(productPolicy.escrow.detail, language);
  const escrowShortBadgeText = pickPolicyText(productPolicy.escrow.shortBadge, language);

  // Honest warranty state: zero fabricated warranty promises
  const rawWarrantyHours = (product as any).warranty_hours;
  const rawWarrantyTypeUpper = String((product as any).warranty_type || '').trim().toUpperCase();
  const hasExplicitZeroWarranty =
    (rawWarrantyHours !== undefined && rawWarrantyHours !== null && Number(rawWarrantyHours) === 0) ||
    rawWarrantyTypeUpper === 'NONE' ||
    rawWarrantyTypeUpper === '0H';
  const effectiveWarrantyHours = hasExplicitZeroWarranty
    ? 0
    : rawWarrantyHours !== undefined && rawWarrantyHours !== null && Number(rawWarrantyHours) > 0
      ? Math.floor(Number(rawWarrantyHours))
      : 0;
  const hasWarranty = !hasExplicitZeroWarranty && effectiveWarrantyHours > 0;
  const honestWarrantyBadgeText = hasWarranty
    ? t('sfModulesExt.psHasWarrantyBadge', { hours: effectiveWarrantyHours })
    : t('sfModulesExt.psNoWarranty');
  const sellerWarrantyPolicyText = hasWarranty
    ? String((product as any).warranty_policy_text || '').trim()
    : '';
  const sellerUsageGuideText = String((product as any).usage_guide_text || '').trim();
  const cleanDescriptionText = String(currentDescription || '').trim();

  const cleanSpecsList: Array<{ label: string; value: string }> = (
    Array.isArray((product as any).specifications)
      ? (product as any).specifications
      : Array.isArray((product as any).specs)
        ? (product as any).specs
        : []
  ).filter((sp: any) => Boolean(sp?.label && String(sp.label).trim() && sp?.value && String(sp.value).trim()));

  const cleanCompatibilityTags: string[] = (
    Array.isArray((product as any).compatibility_tags) ? (product as any).compatibility_tags : []
  ).filter((tag: unknown): tag is string => typeof tag === 'string' && tag.trim().length > 0);

  const activeGatewaysList: string[] = (
    Array.isArray((product as any).payment_active_gateways) ? (product as any).payment_active_gateways : []
  ).filter((gw: unknown): gw is string => typeof gw === 'string' && gw.trim().length > 0);

  const formatPaymentGatewayLabel = (gw: string): string => {
    const upper = gw.trim().toUpperCase();
    if (upper === 'SEPAY' || upper === 'VIETQR') return 'VietQR / SePay';
    if (upper === 'MOMO') return 'MoMo';
    if (upper === 'CRYPTO') return 'Crypto';
    if (upper === 'X402') return 'x402 USDC';
    if (upper === 'ALIPAY') return 'Alipay';
    if (upper === 'UNIVERSAL_QR' || upper === 'UQR') return 'Universal QR';
    return gw.trim();
  };

  const hasSpecsSection = Boolean(
    cleanSpecsList.length > 0 ||
      cleanCompatibilityTags.length > 0 ||
      isPhysicalProduct ||
      (product as any).brand ||
      (product as any).origin ||
      (product as any).shipping_fee !== undefined
  );

  const availableInfoTabs: Array<{ id: 'overview' | 'guide' | 'warranty' | 'specs'; label: string }> = [];
  if (cleanDescriptionText) {
    availableInfoTabs.push({ id: 'overview', label: t('sfModulesExt.psTabOverview') });
  }
  if (sellerUsageGuideText) {
    availableInfoTabs.push({ id: 'guide', label: t('sfModulesExt.psTabUsageGuide') });
  }
  availableInfoTabs.push({ id: 'warranty', label: t('sfModulesExt.psTabWarranty') });
  if (hasSpecsSection) {
    availableInfoTabs.push({ id: 'specs', label: t('sfModulesExt.psTabSpecs') });
  }
  const resolvedInfoTab = availableInfoTabs.some((tab) => tab.id === activeInfoTab)
    ? activeInfoTab
    : availableInfoTabs[0]?.id || 'warranty';

  // P2-13: normalize snake_case + camelCase; platform-owned products (admin_store) always route to platform support
  const resolvedSellerId = String((product as any).seller_id || (product as any).sellerId || '').trim();
  const resolvedSellerSlug = String((product as any).seller_slug || (product as any).sellerSlug || '').trim();
  const hasSellerChatTarget =
    resolvedSellerId !== 'admin_store' && Boolean(resolvedSellerId || resolvedSellerSlug);

  const handleOpenProductChat = () => {
    if (!isPageMode) onClose();
    if (hasSellerChatTarget) {
      dispatchOpenChatIntent({
        sellerId: resolvedSellerId || undefined,
        sellerSlug: resolvedSellerSlug || undefined,
        productId: product.id,
      });
    } else {
      dispatchOpenChatIntent({
        supportAdmin: true,
        productId: product.id,
      });
    }
  };

  const handleNavigateToShop = (_slug: string, storeHref: string) => {
    if (!isPageMode) onClose();
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', storeHref);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const requestAuthForSlot = (triggerSlot: ProductAuthTriggerSlot) => {
    if (!onOpenAuth) return;
    onOpenAuth({
      product,
      packageId: selectedPackage?.id || selectedPackageId || null,
      triggerSlot,
      descExpanded: isDescExpanded,
    });
  };

  const handleTriggerBuyNow = (triggerSlot: 'desktop-buy' | 'mobile-buy' = 'desktop-buy') => {
    if (!currentUser) {
      if (isRiskBlocked) return;
      if (onOpenAuth) {
        requestAuthForSlot(triggerSlot);
      } else {
        onClose();
      }
      return;
    }
    if (isRiskBlocked) {
      if (onShowToast) {
        onShowToast(
          t('shopRisk.blockedTitle', { shop: (product as any).seller_name || t('shopRisk.defaultShopLabel') }),
          t('shopRisk.blockedGenericDesc'),
          'error'
        );
      }
      return;
    }
    if (isRiskHighUnacked) {
      riskBannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (onShowToast) {
        onShowToast(
          t('shopRisk.highTitle', { shop: (product as any).seller_name || t('shopRisk.defaultShopLabel') }),
          t('shopRisk.highAckRequiredHint'),
          'info'
        );
      }
      return;
    }
    if (!selectedPackage && packages.length > 1) {
      variantSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (onShowToast) {
        onShowToast(t('productDetailModal.selectProductPackage'), t('shopeePhysical.selectVariant'), 'info');
      }
      return;
    }
    if (isOutOfStock) {
      if (onShowToast) onShowToast(t('productDetailModal.outOfStockToast'), t('productDetailModal.outOfStockToastDesc'), 'error');
      return;
    }
    const finalSafeQty = isSelectedEscalating ? 1 : (realStock > 0 ? Math.min(Math.max(1, quantity), realStock) : 0);
    if (finalSafeQty <= 0) {
      if (onShowToast) onShowToast(t('productDetailModal.outOfStockToast'), t('productDetailModal.outOfStockToastDesc'), 'error');
      return;
    }
    onBuyNow(
      product,
      {
        ...selectedPackage,
        stock_quantity: realStock,
        price: displayCurrentPrice,
        isFirstPurchaseOffer: isSelectedOfferEligible,
        discountAmount: isSelectedEscalating ? 0 : (selectedOffer?.discount_amount || 0),
        sale_mode: isSelectedEscalating ? 'escalating' : (selectedPackage.sale_mode || 'normal'),
        escalating_base_price: selectedEscData.base_price,
        escalating_step: selectedEscData.step,
        escalating_max_price: selectedEscData.max_price,
        escalating_current_price: selectedEscData.current_price,
        escalating_completed_count: selectedEscData.completed_count,
      },
      finalSafeQty
    );
  };

  const renderDetailContent = () => (
    <>
        {isPageMode && (
          <nav
            data-testid="product-sales-breadcrumb"
            aria-label={t('mall.breadcrumb.backHome')}
            className="px-3 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80 flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 flex-wrap"
          >
            <button
              type="button"
              onClick={() => (onNavigateHome ? onNavigateHome() : onClose())}
              className="inline-flex items-center gap-1 font-semibold text-[#ee4d2d] hover:underline cursor-pointer"
            >
              <Home className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('mall.breadcrumb.backHome')}</span>
            </button>
            <span aria-hidden="true">/</span>
            <button
              type="button"
              onClick={() => (onNavigateStore ? onNavigateStore() : onClose())}
              className="font-semibold hover:text-[#ee4d2d] hover:underline cursor-pointer"
            >
              {gameName || t('sfModulesExt.psBreadcrumbStore')}
            </button>
            <span aria-hidden="true">/</span>
            <span className="font-bold text-slate-900 dark:text-slate-100 line-clamp-1">
              {product.title}
            </span>
          </nav>
        )}
        {/* Top Bar Header */}
        <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shrink-0 z-20">
          {!isPageMode && (
            <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-600/60 rounded-full mx-auto mb-2 sm:hidden shrink-0" />
          )}
          <div className="flex items-start sm:items-center justify-between gap-2.5 sm:gap-3">
            <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                <img
                  key={defaultImg}
                  src={defaultImg}
                  alt={product.title}
                  className={`w-full h-full ${defaultImg.includes('package-placeholder.svg') ? 'object-contain p-1.5' : 'object-cover'}`}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    console.warn('[ProductImageError]', {
                      location: 'modal_header',
                      failedSrc: target.currentSrc || target.src,
                      productId: product.id,
                      cover_image_url: product.cover_image_url,
                    });
                    if (isPhysicalProduct && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                      target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                      return;
                    }
                    target.onerror = null;
                    target.className = 'w-full h-full object-contain p-1.5';
                    target.src = '/package-placeholder.svg';
                  }}
                />
              </div>
              <div className="min-w-0 flex-1">
                {(() => {
                  const detailTrustBadge = resolveStorefrontTrustBadge(product as any, language);
                  const detailPromoBadge = resolveStorefrontPromoBadge((product as any).badge);
                  if (!detailTrustBadge && !detailPromoBadge) return null;
                  return (
                    <div className="flex items-center gap-1.5 flex-wrap mb-1">
                      {detailTrustBadge && (
                        <span
                          data-testid="product-detail-trust-badge"
                          data-trust-tone={detailTrustBadge.tone}
                          className={`px-1.5 py-0.5 rounded-xs text-white text-[10px] font-bold shrink-0 leading-none ${
                            detailTrustBadge.tone === 'mall' ? 'bg-[#d0011b]' : 'bg-[#ee4d2d]'
                          }`}
                        >
                          {detailTrustBadge.label}
                        </span>
                      )}
                      {detailPromoBadge && (
                        <span
                          data-testid="product-detail-promo-badge"
                          className="px-1.5 py-0.5 rounded-xs bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 text-[10px] font-semibold shrink-0 leading-none"
                        >
                          {detailPromoBadge}
                        </span>
                      )}
                    </div>
                  );
                })()}
                {isPageMode ? (
                  <h1 id="product-detail-modal-title" className="font-heading font-extrabold text-base sm:text-xl text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                    {product.title}
                  </h1>
                ) : (
                  <h2 id="product-detail-modal-title" className="font-heading font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                    {product.title}
                  </h2>
                )}
                <div className="flex items-center gap-2 flex-wrap mt-0.5">
                  {isPhysicalProduct ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ee4d2d]">
                      <Truck className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{t('shopeePhysical.physicalTag')}</span>
                    </span>
                  ) : (
                    <span className="text-[11px] sm:text-xs text-[#ee4d2d] font-semibold truncate block">
                      {gameName}
                    </span>
                  )}
                  {Boolean((product as any).is_affiliate) && (product as any).show_supplier !== false && (product as any).supplier_name && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-slate-300 font-medium border border-slate-200 dark:border-slate-700">
                      <Store className="w-3 h-3 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                      <span>{t('productDetailModal.resoldBy', { seller: (product as any).store_name || (product as any).seller_name || 'Shop', supplier: (product as any).supplier_name })}</span>
                    </span>
                  )}
                  {((product as any).billing_mode === 'PREPAID_CYCLE' || (product as any).billing_mode === 'POSTPAID_DAILY') && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 dark:bg-orange-500/15 text-[#d73211] dark:text-orange-300 text-[10px] font-bold border border-orange-200 dark:border-orange-500/30"
                      title={t('buyerBilling.productHint', {
                        hours: Number((product as any).billing_interval_hours || 24),
                        grace: Number((product as any).billing_grace_minutes || 60),
                      })}
                    >
                      <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>
                        {(product as any).billing_mode === 'POSTPAID_DAILY'
                          ? t('buyerBilling.productBadgePostpaid')
                          : t('buyerBilling.productBadgePrepaid')}
                      </span>
                    </span>
                  )}
                  <PaymentCountryBadge
                    displayCountry={(product as any).payment_display_country}
                    countries={(product as any).payment_countries}
                    gateways={(product as any).payment_active_gateways}
                    verified={Boolean((product as any).payment_country_verified)}
                    fulfillmentMode={(product as any).fulfillment_mode}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {((product as any).seller_id || (product as any).seller_slug) && (
                <button
                  type="button"
                  onClick={handleOpenProductChat}
                  className="hidden sm:inline-flex relative min-w-[40px] min-h-[40px] after:content-[''] after:absolute after:-inset-1 items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 dark:bg-orange-500/15 dark:hover:bg-orange-500/25 text-[#ee4d2d] dark:text-orange-400 border border-orange-200 dark:border-orange-500/30 text-xs font-bold cursor-pointer transition-all active:scale-95"
                  title={t('messaging.chatWithShopBtn')}
                  aria-label={t('messaging.chatWithShopBtn')}
                >
                  <MessageSquare className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{t('messaging.chatWithShopBtn')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (selectedPackage) {
                    setPackageToShare(selectedPackage);
                  } else {
                    handleShare();
                  }
                }}
                className="relative min-w-[40px] min-h-[40px] after:content-[''] after:absolute after:-inset-1 p-2 sm:p-2.5 rounded-xl bg-slate-100 hover:bg-orange-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-[#ee4d2d] border border-slate-200 dark:border-slate-700 cursor-pointer transition-all active:scale-95 flex items-center justify-center"
                title={t('productDetailModal.shareSelectedPackage')}
                aria-label={t('productDetailModal.shareSelectedPackage')}
              >
                <Share2 className="w-4 h-4" />
              </button>
              {!isPageMode && (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-w-[40px] min-h-[40px] touch-target-44 p-2 sm:p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-white border border-slate-200 dark:border-slate-700 cursor-pointer transition-all active:scale-90 flex items-center justify-center shrink-0"
                  aria-label={t('productDetailModal.close')}
                  title={t('productDetailModal.close')}
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Body — 2-Column Top (Gallery lg:col-span-5 + Sticky Buy Box lg:col-span-7) & Full-Width Below (lg:col-span-12) */}
        <div
          className={
            isPageMode
              ? 'p-3 sm:p-5 lg:p-6 pb-28 lg:pb-8'
              : 'flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-3 sm:p-5 lg:p-6 scrollbar-thin modal-scroll-with-bottom-cta'
          }
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
            {/* BLOCK 1: Main 1:1 Image Gallery + Thumbnails */}
            <div data-testid="product-detail-gallery-block" className="order-1 lg:col-span-5 space-y-2.5">
              <div className="relative rounded-xl bg-slate-50 dark:bg-slate-800 overflow-hidden border border-slate-200 dark:border-slate-800 group select-none shadow-xs aspect-square max-w-[260px] max-h-[260px] sm:max-w-[380px] sm:max-h-[380px] lg:max-w-full lg:max-h-none mx-auto w-full">
                <img
                  key={images[activeImageIdx]}
                  src={images[activeImageIdx]}
                  alt={product.title}
                  fetchPriority="high"
                  className={`w-full h-full transition-transform duration-300 ${
                    isActiveImgPlaceholder
                      ? 'object-contain p-8 bg-slate-50 dark:bg-slate-800'
                      : 'object-cover group-hover:scale-105'
                  }`}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    console.warn('[ProductImageError]', {
                      location: 'modal_gallery',
                      failedSrc: target.currentSrc || target.src,
                      productId: product.id,
                      cover_image_url: product.cover_image_url,
                    });
                    if (isPhysicalProduct && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                      target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                      return;
                    }
                    target.onerror = null;
                    target.className = 'w-full h-full object-contain p-8 bg-slate-50 dark:bg-slate-800';
                    target.src = '/package-placeholder.svg';
                  }}
                />
                {isPhysicalProduct ? (
                  <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 z-10">
                    <span className="px-2 py-0.5 rounded-xs bg-[#00bfa5] text-white text-[10px] font-extrabold shadow flex items-center gap-1">
                      <Truck className="w-3 h-3" aria-hidden="true" />
                      <span>{t('shopeePhysical.nationwideShip')}</span>
                    </span>
                  </div>
                ) : (
                  <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 z-10">
                    <span className="px-2 py-0.5 rounded-xs bg-violet-600/95 text-white text-[10px] font-bold shadow flex items-center gap-1">
                      <Zap className="w-3 h-3" aria-hidden="true" />
                      <span>{fulfillmentBadgeText}</span>
                    </span>
                  </div>
                )}

                {images.length > 1 && (
                  <div className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-sm text-white text-[11px] font-mono font-medium shadow-md border border-white/10 z-10">
                    {activeImageIdx + 1} / {images.length}
                  </div>
                )}

                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveImageIdx((prev) => (prev > 0 ? prev - 1 : images.length - 1));
                      }}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] after:content-[''] after:absolute after:-inset-1.5 p-2 rounded-xl bg-black/60 hover:bg-black/80 text-white backdrop-blur-sm transition-all cursor-pointer opacity-90 sm:opacity-0 sm:group-hover:opacity-100 z-10 active:scale-95 flex items-center justify-center"
                      title={t('productDetailModal.prevImage')}
                      aria-label={t('productDetailModal.prevImage')}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveImageIdx((prev) => (prev < images.length - 1 ? prev + 1 : 0));
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] after:content-[''] after:absolute after:-inset-1.5 p-2 rounded-xl bg-black/60 hover:bg-black/80 text-white backdrop-blur-sm transition-all cursor-pointer opacity-90 sm:opacity-0 sm:group-hover:opacity-100 z-10 active:scale-95 flex items-center justify-center"
                      title={t('productDetailModal.nextImage')}
                      aria-label={t('productDetailModal.nextImage')}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setIsZoomed(true)}
                  className="absolute bottom-2.5 right-2.5 min-w-[36px] min-h-[36px] after:content-[''] after:absolute after:-inset-1.5 p-2 rounded-xl bg-black/60 hover:bg-black/80 text-white backdrop-blur-sm transition-all cursor-pointer z-10 flex items-center justify-center"
                  title={t('productDetailModal.zoomImage')}
                  aria-label={t('productDetailModal.zoomImage')}
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
              </div>

              {/* Thumbnails */}
              {images.length > 1 && (
                <div className="flex items-center justify-center sm:justify-start gap-2 overflow-x-auto pb-1 scrollbar-thin">
                  {images.map((img, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveImageIdx(idx)}
                      className={`relative w-14 h-14 sm:w-16 sm:h-16 lg:w-20 lg:h-20 rounded-lg overflow-hidden border-2 transition-all cursor-pointer shrink-0 ${
                        activeImageIdx === idx
                          ? 'border-[#ee4d2d] ring-2 ring-[#ee4d2d]/25 shadow-sm opacity-100'
                          : 'border-slate-200 dark:border-slate-700 opacity-70 hover:opacity-100 hover:border-[#ee4d2d]/50'
                      }`}
                    >
                      <img
                        src={img}
                        alt={`thumb-${idx + 1}`}
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const target = e.currentTarget;
                          target.onerror = null;
                          target.src = isPhysicalProduct ? PHYSICAL_DEFAULT_IMAGE_URL : '/package-placeholder.svg';
                        }}
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* BLOCK 2: Sticky Buy Box (tightened desktop rhythm so Add to Cart + Buy Now sit above the 1366x768 fold) */}
            <div
              data-testid="product-detail-purchase-panel"
              className={`order-2 lg:col-span-7 space-y-3 lg:sticky ${isPageMode ? 'lg:top-[116px]' : 'lg:top-4'}`}
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 p-3 sm:p-4 shadow-sm space-y-2.5 sm:space-y-3">
                {/* 1. Selected Package Header + Price / Discount / Flash Sale / Escalating Ladder + Rating/Sold */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                        {t('productDetailModal.selectedPackageLabel')}
                      </span>
                      <span className="text-xs font-bold text-[#ee4d2d] truncate max-w-[210px] sm:max-w-[260px]">
                        {selectedPackage.name}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 p-2.5 sm:p-3 rounded-lg bg-[#fafafa] dark:bg-slate-800/80 border border-orange-200/70 dark:border-slate-700">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight text-[#ee4d2d]">
                        {formatPriceVal(displayCurrentPrice)}
                      </span>
                      {!isSelectedEscalating && isSelectedOfferEligible && displayCurrentPrice !== currentPrice && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40 flex items-center gap-1 shadow-xs">
                          <Sparkles className="w-3 h-3 text-rose-500" aria-hidden="true" />
                          <span>{t('productDetailModal.firstPurchaseOffer')}</span>
                        </span>
                      )}
                      {!isSelectedEscalating && displayOriginalPrice > displayCurrentPrice && (
                        <span className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 line-through font-mono">
                          {formatPriceVal(displayOriginalPrice)}
                        </span>
                      )}
                      {!isSelectedEscalating && discountPercent > 0 && (
                        <span className="text-[11px] font-mono font-extrabold px-1.5 py-0.5 rounded-xs bg-[#ffe97a] text-[#ee4d2d] shadow-xs">
                          -{discountPercent}%
                        </span>
                      )}
                      {isSelectedEscalating && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 flex items-center gap-1">
                          <Zap className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          <span>{t('productDetailModal.escalatingPrice', { step: formatPriceVal(selectedEscData.step) })}</span>
                        </span>
                      )}
                    </div>

                    <div className="shrink-0">
                      {isExternalLink ? (
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-bold whitespace-nowrap shrink-0 ${extPlatformMeta?.badgeClass || 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400'}`}>
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{extDomain ? `${extPlatformLabel} · ↗ ${extDomain}` : extPlatformLabel}</span>
                        </span>
                      ) : isOutOfStock ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 text-xs font-bold whitespace-nowrap shrink-0">
                          <span>{t('productDetailModal.outOfStockShort')}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold whitespace-nowrap shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{t('productDetailModal.inStockShort')}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {isSelectedEscalating && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-slate-900/90 border border-amber-300/70 dark:border-amber-500/30 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 font-bold text-amber-800 dark:text-amber-300">
                          <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          <span>{t('productDetailModal.purchaseLadderTurn', { count: Number(selectedEscData.completed_count) + 1 })}</span>
                        </span>
                        <span className="text-[11px] font-mono text-amber-800 dark:text-amber-300 font-bold">
                          +{formatPriceVal(selectedEscData.step)}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 text-center pt-1.5 border-t border-amber-200 dark:border-slate-800">
                        <div className="p-1.5 rounded-lg bg-amber-100/80 dark:bg-amber-500/20 border border-amber-400/70 dark:border-amber-500/50">
                          <span className="text-[9px] text-amber-900 dark:text-amber-300 font-bold uppercase block">
                            {t('productDetailModal.escalatingTurn', { turn: Number(selectedEscData.completed_count) + 1 })}
                          </span>
                          <span className="font-mono font-black text-xs text-[#ee4d2d] dark:text-amber-400 block mt-0.5">{formatPriceVal(displayCurrentPrice)}</span>
                          <span className="text-[8px] text-emerald-700 dark:text-emerald-400 font-semibold block">{t('productDetailModal.escalatingCurrentTurn')}</span>
                        </div>
                        <div className="p-1.5 rounded-lg bg-white dark:bg-muted/40 border border-slate-200 dark:border-border">
                          <span className="text-[9px] text-slate-600 dark:text-muted-foreground font-bold uppercase block">
                            {t('productDetailModal.escalatingTurn', { turn: Number(selectedEscData.completed_count) + 2 })}
                          </span>
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-foreground block mt-0.5">
                            {formatPriceVal(
                              selectedEscData.max_price && (displayCurrentPrice + selectedEscData.step) > selectedEscData.max_price
                                ? selectedEscData.max_price
                                : displayCurrentPrice + selectedEscData.step
                            )}
                          </span>
                          <span className="text-[8px] text-slate-500 dark:text-muted-foreground block">{t('productDetailModal.escalatingNextTurn')}</span>
                        </div>
                        <div className="p-1.5 rounded-lg bg-white/70 dark:bg-muted/20 border border-slate-200/80 dark:border-border/60">
                          <span className="text-[9px] text-slate-600 dark:text-muted-foreground font-bold uppercase block">
                            {t('productDetailModal.escalatingTurn', { turn: Number(selectedEscData.completed_count) + 3 })}
                          </span>
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-foreground block mt-0.5">
                            {formatPriceVal(
                              selectedEscData.max_price && (displayCurrentPrice + (selectedEscData.step * 2)) > selectedEscData.max_price
                                ? selectedEscData.max_price
                                : displayCurrentPrice + (selectedEscData.step * 2)
                            )}
                          </span>
                          <span className="text-[8px] text-slate-500 dark:text-muted-foreground block">{t('productDetailModal.escalatingLaterTurn')}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-slate-600 dark:text-muted-foreground pt-1 border-t border-amber-200/70 dark:border-slate-800/60">
                        <span>{t('productDetailModal.escalatingBoughtCount', { count: selectedEscData.completed_count })}</span>
                        {selectedEscData.max_price ? (
                          <span>{t('productDetailModal.escalatingPriceCap', { cap: formatPriceVal(selectedEscData.max_price) })}</span>
                        ) : (
                          <span>{t('productDetailModal.escalatingNoCap')}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {!isSelectedEscalating && isSelectedOfferEligible && (
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-500/20 w-fit">
                      <Sparkles className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 animate-pulse" aria-hidden="true" />
                      <span>{t('productDetailModal.firstPurchaseOfferOnly')}</span>
                    </div>
                  )}

                  {!currentUser && offerData.campaign?.enabled && Number(offerData.campaign?.offer_price) > 0 && (
                    <button
                      type="button"
                      data-auth-trigger="offer-banner"
                      onClick={() => {
                        if (onOpenAuth) requestAuthForSlot('offer-banner');
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 hover:border-[#ee4d2d]/60 transition-all cursor-pointer flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 text-rose-700 dark:text-rose-300 font-bold">
                        <Sparkles className="w-3.5 h-3.5 text-[#ee4d2d] animate-pulse shrink-0" aria-hidden="true" />
                        <span>{t('productDetailModal.loginPromptOffer', { price: formatPriceVal(Number(offerData.campaign.offer_price)) })}</span>
                      </div>
                      <span className="text-[10px] text-[#ee4d2d] dark:text-amber-400 font-bold underline shrink-0">{t('productDetailModal.loginNow')}</span>
                    </button>
                  )}

                  {currentUser && offerData.campaign?.enabled && Number(offerData.campaign?.offer_price) > 0 && offerData.campaign?.require_verified_email && !currentUser.email_verified && (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof window !== 'undefined') {
                          onClose();
                          window.dispatchEvent(new CustomEvent('pine_open_profile_modal', { detail: { tab: 'profile' } }));
                        }
                      }}
                      className="w-full text-left p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/35 hover:border-amber-400 transition-all cursor-pointer flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-medium">
                        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                        <span>{t('productDetailModal.verifyEmailNotice', { price: formatPriceVal(Number(offerData.campaign.offer_price)) })}</span>
                      </div>
                      <span className="text-[10px] text-amber-800 dark:text-amber-400 font-bold underline shrink-0">{t('productDetailModal.verifyNow')}</span>
                    </button>
                  )}

                  <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
                    {(() => {
                      const hasLoadedForProduct =
                        reviewsLoadInfo.productId === product.id && reviewsLoadInfo.state === 'ready';
                      const productReviewCount = hasLoadedForProduct
                        ? Number(reviewsLoadInfo.totalReviews || 0)
                        : Number((product as any).review_count ?? (product as any).reviews_count ?? 0);
                      const productRatingVal = hasLoadedForProduct
                        ? Number(reviewsLoadInfo.averageRating ?? 0)
                        : Number((product as any).rating ?? 0);
                      if (productReviewCount > 0 && productRatingVal > 0) {
                        return (
                          <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 dark:text-amber-400" aria-hidden="true" />
                            <span>{`${productRatingVal.toFixed(1)} (${productReviewCount})`}</span>
                          </span>
                        );
                      }
                      return (
                        <span className="flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
                          <Star className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                          <span>{t('productDetailModal.noReviews')}</span>
                        </span>
                      );
                    })()}
                    {isSoldVisible && (
                      <span className="text-slate-600 dark:text-slate-400">
                        {t('productDetailModal.soldPackages', { count: displaySold })}
                      </span>
                    )}
                  </div>
                </div>

                {/* 2. Honest Fulfillment & Warranty Strip (zero fabricated copy) */}
                <div
                  data-testid="product-detail-guarantee-strip"
                  className="px-2.5 py-2 rounded-lg bg-orange-50/70 dark:bg-slate-800/70 border border-orange-200/70 dark:border-slate-700 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-tight"
                >
                  <span className="inline-flex items-center gap-1 font-semibold text-violet-700 dark:text-violet-300">
                    {isPhysicalProduct ? (
                      <Truck className="w-3.5 h-3.5 text-[#00bfa5] shrink-0" aria-hidden="true" />
                    ) : (
                      <Zap className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" aria-hidden="true" />
                    )}
                    <span>{fulfillmentEtaText}</span>
                  </span>
                  {platformWalletEnabled && (
                    <>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-300">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>{escrowShortBadgeText}</span>
                      </span>
                    </>
                  )}
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span
                    data-testid="product-detail-warranty-badge"
                    data-warranty-status={hasWarranty ? 'covered' : 'none'}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-bold text-[10px] ${
                      hasWarranty
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {hasWarranty ? (
                      <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                    ) : (
                      <ShieldOff className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{honestWarrantyBadgeText}</span>
                  </span>
                </div>

                {/* 2b. Machine-Readable Contract / License / KYC / R2 Release Strip (Wave 5.2 & 7.1) */}
                {(() => {
                  const pAny = product as any;
                  const licRaw = String(pAny.license_type || '').toUpperCase();
                  const refRaw = String(pAny.refund_policy_code || '').toUpperCase();
                  const kycRaw = String(pAny.seller_kyc_tier || '').toUpperCase();
                  const fmtRaw = String(pAny.artifact_format || '').trim();
                  const relVer = pAny.latest_release?.version ? String(pAny.latest_release.version) : '';
                  const licLabel =
                    licRaw === 'COMMERCIAL'
                      ? t('contractSla.licenseCommercial')
                      : licRaw === 'TEAM'
                        ? t('contractSla.licenseTeam')
                        : licRaw === 'EXTENDED_RESELL'
                          ? t('contractSla.licenseExtendedResell')
                          : licRaw === 'PERSONAL'
                            ? t('contractSla.licensePersonal')
                            : '';
                  const refLabel =
                    refRaw === 'PRO_RATA_LEASE'
                      ? t('contractSla.refundProRataLease')
                      : refRaw === 'FINAL_AFTER_REVEAL'
                        ? t('contractSla.refundFinalAfterReveal')
                        : refRaw === 'REPLACE_ON_DEFECT'
                          ? t('contractSla.refundReplaceOnDefect')
                          : '';
                  if (!licLabel && !refLabel && !fmtRaw && !relVer && !kycRaw) return null;
                  return (
                    <div
                      data-testid="product-detail-contract-strip"
                      className="flex flex-wrap items-center gap-1.5 text-[10px]"
                    >
                      {licLabel && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
                          {t('contractSla.licenseTypeLabel')}: {licLabel}
                        </span>
                      )}
                      {refLabel && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-semibold">
                          {refLabel}
                        </span>
                      )}
                      {fmtRaw && (
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-mono font-bold">
                          {fmtRaw}
                        </span>
                      )}
                      {relVer && (
                        <span className="px-2 py-0.5 rounded-md bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800 text-violet-700 dark:text-violet-300 font-mono font-bold">
                          v{relVer}
                        </span>
                      )}
                      {kycRaw && kycRaw !== 'BASIC' && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300 font-bold">
                          KYC {kycRaw}
                        </span>
                      )}
                    </div>
                  );
                })()}

                {/* 3. Variant / Package Selector (MOVED ABOVE Buy Buttons & Mobile Description) */}
                <div
                  ref={variantSectionRef}
                  data-testid="product-detail-package-selector"
                  className="space-y-2 pt-2.5 border-t border-slate-200 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Package className="w-4 h-4 text-[#ee4d2d]" />
                      <span>{t('productDetailModal.selectProductPackage')}</span>
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                      {(() => {
                        // P2-14: count exact number of packages (do not use realStock — stock is displayed separately)
                        const displayAvailableCount = packages.length;
                        return displayAvailableCount === 1
                          ? t('productDetailModal.availablePackages_one')
                          : t('productDetailModal.availablePackages', { count: displayAvailableCount });
                      })()}
                    </span>
                  </div>

                  {/* Multi-Industry Attribute Selector (Color, Size, Capacity...) */}
                  {(product as any).attributes && (product as any).attributes.length > 0 && (
                    <div className="space-y-2.5 pt-1 pb-2 border-b border-slate-200 dark:border-slate-800">
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-[#ee4d2d]" />
                        <span>{t('productDetailModal.selectAttributes')}</span>
                      </div>
                      {(product as any).attributes.map((attr: any) => {
                        const currentSelectedVal = (selectedPackage as any)?.attributes?.[attr.name] ||
                          (selectedPackage?.name && attr.values.find((v: string) => selectedPackage.name.includes(v)));

                        return (
                          <div key={attr.id || attr.name} className="space-y-1.5">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold flex items-center justify-between">
                              <span>{attr.name}:</span>
                              {currentSelectedVal && <span className="text-[#ee4d2d] font-bold">{currentSelectedVal}</span>}
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              {attr.values.map((val: string) => {
                                const isValSelected = currentSelectedVal === val;
                                return (
                                  <button
                                    key={val}
                                    type="button"
                                    onClick={() => {
                                      const matchedPkg = packages.find((p) => {
                                        if ((p as any).attributes && (p as any).attributes[attr.name] === val) return true;
                                        return p.name.includes(val);
                                      });
                                      if (matchedPkg) {
                                        hasUserPickedPackageRef.current = true;
                                        setSelectedPackageId(matchedPkg.id);
                                      }
                                    }}
                                    className={`relative min-w-[36px] min-h-[36px] after:content-[''] after:absolute after:-inset-1 px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                                      isValSelected
                                        ? 'bg-[#ee4d2d]/10 text-[#ee4d2d] border-[#ee4d2d] shadow-xs'
                                        : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-[#ee4d2d]/60'
                                    }`}
                                  >
                                    <span>{val}</span>
                                    {isValSelected && (
                                      <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-[#ee4d2d] text-white flex items-center justify-center rounded-tl rounded-br-[7px]">
                                        <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="space-y-2 max-h-[240px] sm:max-h-[280px] overflow-y-auto pr-1 scrollbar-thin">
                    {packages.map((pkg) => {
                      const isSelected = pkg.id === selectedPackage.id;
                      const pkgStock = typeof pkg.stock_quantity === 'number' ? pkg.stock_quantity : product.stock_quantity;
                      const isPkgOut = isExternalLink ? false : pkgStock <= 0;

                      const pkgOffer = offerData.offers[pkg.id];
                      const isPkgEscalating = pkg.sale_mode === 'escalating' || Boolean(pkgOffer?.escalating?.is_escalating);
                      const rawPkgEsc = pkgOffer?.escalating;
                      const pkgEscBase = Number(rawPkgEsc?.base_price ?? rawPkgEsc?.escalating_base_price ?? pkg.escalating_base_price ?? pkg.price) || pkg.price;
                      const pkgEscStep = Number(rawPkgEsc?.step ?? rawPkgEsc?.escalating_step ?? pkg.escalating_step ?? 0) || 0;
                      const pkgEscCompleted = Number(rawPkgEsc?.completed_count ?? pkg.escalating_completed_count ?? 0) || 0;
                      const pkgEscMax = (rawPkgEsc?.max_price !== undefined && rawPkgEsc?.max_price !== null)
                        ? Number(rawPkgEsc.max_price)
                        : (pkg.escalating_max_price !== undefined && pkg.escalating_max_price !== null ? Number(pkg.escalating_max_price) : null);
                      const rawPkgCurrent = Number(rawPkgEsc?.current_price ?? rawPkgEsc?.current_calculated_price ?? pkg.escalating_current_price);
                      const pkgEscCurrent = (rawPkgCurrent > 0)
                        ? rawPkgCurrent
                        : (pkgEscMax !== null && pkgEscMax > 0 ? Math.min(pkgEscBase + (pkgEscCompleted * pkgEscStep), pkgEscMax) : (pkgEscBase + (pkgEscCompleted * pkgEscStep)));

                      const pkgEscData = {
                        is_escalating: isPkgEscalating,
                        base_price: pkgEscBase,
                        step: pkgEscStep,
                        max_price: pkgEscMax,
                        completed_count: pkgEscCompleted,
                        current_price: pkgEscCurrent,
                      };

                      const isPkgFpFlag = isTruthyFlagVal(pkg.first_purchase_enabled);

                      const pkgMaxPrice = pkg.first_purchase_max_price
                        ? Number(pkg.first_purchase_max_price)
                        : (offerData?.campaign?.max_original_price ?? 30000);

                      const pkgCampaignOfferPrice = offerData?.campaign?.enabled
                        ? Number(offerData.campaign.offer_price || 0)
                        : 0;
                      const pkgCustomOfferPrice = pkg.first_purchase_price
                        ? Number(pkg.first_purchase_price)
                        : 0;
                      const pkgCandidateOfferPrice =
                        pkgOffer?.offer_price !== undefined && pkgOffer?.offer_price !== null
                          ? Number(pkgOffer.offer_price)
                          : (pkgCustomOfferPrice > 0 ? pkgCustomOfferPrice : pkgCampaignOfferPrice);

                      const defaultPkgEligible =
                        isPkgFpFlag &&
                        !isPkgEscalating &&
                        (pkgCustomOfferPrice > 0 || Boolean(offerData?.campaign?.enabled)) &&
                        pkg.price <= pkgMaxPrice;

                      const isPkgOfferEligible =
                        !isPkgEscalating &&
                        isPkgFpFlag &&
                        pkgCandidateOfferPrice > 0 &&
                        pkgCandidateOfferPrice < pkg.price &&
                        (pkgOffer !== undefined ? Boolean(pkgOffer.eligible) : defaultPkgEligible);
                      const isPkgOfferUnverified = !isPkgEscalating && isPkgFpFlag && !isPkgOfferEligible && pkgOffer?.reason === 'email_unverified';
                      const isPkgOfferLoginReq = !isPkgEscalating && isPkgFpFlag && !isPkgOfferEligible && pkgOffer?.reason === 'login_required';

                      const pkgRawOfferPrice = isPkgOfferEligible ? pkgCandidateOfferPrice : pkg.price;

                      const pkgDisplayPrice = isPkgEscalating
                        ? pkgEscData.current_price
                        : (isPkgOfferEligible ? pkgRawOfferPrice : pkg.price);
                      const pkgOriginalPrice = isPkgEscalating
                        ? pkgDisplayPrice
                        : (pkg.original_price || pkg.price);

                      return (
                        <div
                          key={pkg.id}
                          role="button"
                          tabIndex={isPkgOut ? -1 : 0}
                          aria-disabled={isPkgOut}
                          onClick={() => {
                            if (isPkgOut) return;
                            hasUserPickedPackageRef.current = true;
                            setSelectedPackageId(pkg.id);
                            setQuantity(1);
                            setIsDescExpanded(false);
                          }}
                          onKeyDown={(e) => {
                            if (isPkgOut) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              hasUserPickedPackageRef.current = true;
                              setSelectedPackageId(pkg.id);
                              setQuantity(1);
                              setIsDescExpanded(false);
                            }
                          }}
                          className={`w-full text-left p-2.5 sm:p-3 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 relative overflow-hidden ${
                            isPkgOut
                              ? 'opacity-55 cursor-not-allowed border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40'
                              : isSelected
                              ? 'border-[#ee4d2d] bg-[#ee4d2d]/8 dark:bg-[#ee4d2d]/15 shadow-sm ring-1 ring-[#ee4d2d]/50 cursor-pointer'
                              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:bg-orange-50/40 dark:hover:bg-slate-800 hover:border-[#ee4d2d]/60 cursor-pointer'
                          }`}
                        >
                          {isSelected && !isPkgOut && (
                            <span className="absolute bottom-0 right-0 w-4 h-4 bg-[#ee4d2d] text-white flex items-center justify-center rounded-tl-md" aria-hidden="true">
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            </span>
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`text-xs font-bold truncate ${isSelected ? 'text-[#ee4d2d] dark:text-white' : 'text-slate-900 dark:text-slate-100'}`}>
                                {pkg.name}
                              </span>
                              {isPkgEscalating && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 shrink-0 flex items-center gap-1">
                                  <Zap className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                                  {t('productDetailModal.escalatingPrice', { step: formatPriceVal(pkgEscData.step) })}
                                </span>
                              )}
                              {!isPkgEscalating && isPkgOfferEligible && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 shrink-0 flex items-center gap-1">
                                  <Sparkles className="w-2.5 h-2.5 text-rose-500" aria-hidden="true" />
                                  {t('productDetailModal.firstPurchaseOfferPrice', { price: formatPriceVal(pkgRawOfferPrice) })}
                                </span>
                              )}
                              {!isPkgEscalating && isPkgOfferUnverified && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 shrink-0 flex items-center gap-1" title={t('productDetailModal.needEmailVerification')}>
                                  <Sparkles className="w-2.5 h-2.5 text-amber-500" aria-hidden="true" />
                                  {t('productDetailModal.firstPurchaseOfferPriceEmail', { price: formatPriceVal(pkgRawOfferPrice) })}
                                </span>
                              )}
                              {!isPkgEscalating && isPkgOfferLoginReq && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 shrink-0 flex items-center gap-1">
                                  <Sparkles className="w-2.5 h-2.5 text-rose-500" aria-hidden="true" />
                                  {t('productDetailModal.firstPurchaseOfferPrice', { price: formatPriceVal(pkgRawOfferPrice) })}
                                </span>
                              )}
                              {pkg.badge && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300/70 dark:border-amber-500/30 shrink-0 leading-none">
                                  {normalizeAsciiLower(pkg.badge) === 'hang so' ? t('productDetailModal.digitalBadge') : normalizeAsciiLower(pkg.badge) === 'hang vat ly' ? t('productDetailModal.physicalBadge') : pkg.badge}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                                {isPkgEscalating
                                  ? t('productDetailModal.purchaseLadderTurn', { count: Number(pkgEscData.completed_count) + 1 })
                                  : (!pkg.note ||
                                      /^(standard processing|xu ly tieu chuan)$/i.test(normalizeAsciiLower(pkg.note)) ||
                                      pkg.note.trim() === t('productPackage.standardProcessing').trim()
                                      ? pickPolicyText(productPolicy.fulfillment.badge, language)
                                      : pkg.note)}
                              </span>
                              {isSoldVisible && (pkg as any).show_sold_count !== false && (
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono shrink-0">
                                  • {t('productDetailModal.soldPrefix')}: <strong className="text-slate-800 dark:text-slate-100">{isPkgEscalating ? pkgEscData.completed_count : marketingService.getSoldDisplay({ ...pkg, created_at: product.created_at } as any)}</strong>
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pt-1.5 sm:pt-0 border-t sm:border-t-0 border-slate-200 dark:border-slate-800/60 w-full sm:w-auto">
                            <div className="flex items-baseline gap-2 sm:block sm:text-right">
                              <span className={`font-mono font-bold text-xs sm:text-sm block ${isPkgEscalating ? 'text-amber-700 dark:text-amber-400' : 'text-[#ee4d2d]'}`}>
                                {formatPriceVal(pkgDisplayPrice)}
                              </span>
                              {!isPkgEscalating && isPkgOfferEligible && pkgOriginalPrice > pkgDisplayPrice ? (
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 line-through font-mono block">
                                  {formatPriceVal(pkgOriginalPrice)}
                                </span>
                              ) : isPkgOut ? (
                                <span className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold block">{t('productDetailModal.outOfStockShort')}</span>
                              ) : (
                                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold block">{t('productDetailModal.inStockShort')}</span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPackageToShare(pkg);
                              }}
                              className="relative min-w-[36px] min-h-[36px] after:content-[''] after:absolute after:-inset-1 p-1.5 sm:p-2 rounded-lg bg-slate-100 dark:bg-slate-800/80 hover:bg-orange-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-[#ee4d2d] border border-slate-200 dark:border-slate-700 hover:border-[#ee4d2d]/40 transition-all cursor-pointer active:scale-90 shrink-0 ml-auto sm:ml-0 flex items-center justify-center"
                              title={t('productDetailModal.sharePackage', { name: pkg.name })}
                              aria-label={t('productDetailModal.sharePackage', { name: pkg.name })}
                            >
                              <Share2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Unified Quantity Selector (Hidden for EXTERNAL_LINK partner redirect items) */}
                {!isExternalLink && (
                <div
                  data-testid="product-detail-quantity-selector"
                  className="pt-2.5 border-t border-slate-200 dark:border-slate-800"
                >
                  {isSelectedEscalating ? (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 block">{t('productDetailModal.purchaseQuantity')}</span>
                        <span className="text-[10px] text-amber-700 dark:text-amber-300 font-medium">{t('productDetailModal.fixedOnePerOrderNotice')}</span>
                      </div>
                      <span className="font-mono font-bold text-xs text-slate-800 dark:text-slate-100 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
                        {t('productDetailModal.onePackage')}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 block">
                          {isPhysicalProduct ? t('shopeePhysical.quantityLabel') : t('productDetailModal.purchaseQuantity')}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isOutOfStock
                            ? (isPhysicalProduct ? t('shopeePhysical.outOfStock') : t('productDetailModal.outOfStockShort'))
                            : (isPhysicalProduct ? t('shopeePhysical.inStockAvailable') : t('productDetailModal.inStockShort'))}
                        </span>
                      </div>
                      <div className="inline-flex items-center border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900">
                        <button
                          type="button"
                          onClick={handleDecreaseQty}
                          disabled={quantity <= 1 || isOutOfStock}
                          className="relative min-w-[40px] min-h-[40px] after:content-[''] after:absolute after:-inset-1 rounded-l-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer active:scale-95 transition-all"
                          aria-label={t('productDetailModal.decrease')}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={isOutOfStock ? 0 : Math.min(Math.max(1, quantity), Math.max(1, realStock))}
                          disabled={isOutOfStock}
                          onChange={handleQtyInputChange}
                          aria-label={isPhysicalProduct ? t('shopeePhysical.quantityLabel') : t('productDetailModal.purchaseQuantity')}
                          className="w-12 min-h-[40px] text-center font-mono font-bold text-xs sm:text-sm bg-transparent border-x border-slate-200 dark:border-slate-700 focus:outline-none text-slate-900 dark:text-slate-100 disabled:opacity-50"
                        />
                        <button
                          type="button"
                          onClick={handleIncreaseQty}
                          disabled={isOutOfStock || quantity >= realStock}
                          className="relative min-w-[40px] min-h-[40px] after:content-[''] after:absolute after:-inset-1 rounded-r-lg bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 flex items-center justify-center disabled:opacity-40 cursor-pointer active:scale-95 transition-all"
                          aria-label={t('productDetailModal.increase')}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* 5. Buy Box Order Summary Breakdown + Real Payment Gateways + Factual Physical Shipping */}
                {!isExternalLink && (() => {
                  const offerDiscountAmount =
                    !isSelectedEscalating && isSelectedOfferEligible
                      ? Math.max(0, Number(selectedOffer?.discount_amount || 0))
                      : 0;
                  const buyBoxSubtotal = totalPrice + offerDiscountAmount;
                  return (
                  <div
                    data-testid="product-detail-buybox-breakdown"
                    className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                        <span>{t('sfModulesExt.psSubtotalLabel')}</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {formatPriceVal(buyBoxSubtotal)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                        <span>{t('sfModulesExt.psPlatformFeeLabel')}</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {t('sfModulesExt.psPlatformFeeFree')}
                        </span>
                      </div>
                      {offerDiscountAmount > 0 && (
                        <div className="flex items-center justify-between text-[11px] text-rose-700 dark:text-rose-300">
                          <span className="inline-flex items-center gap-1">
                            <Ticket className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{t('sfModulesExt.psVoucherDiscountLabel')}</span>
                          </span>
                          <span className="font-mono font-bold">
                            -{formatPriceVal(offerDiscountAmount)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-slate-700 text-xs font-extrabold">
                        <span className="text-slate-900 dark:text-white">{t('sfModulesExt.psTotalLabel')}</span>
                        <span className="font-mono text-sm text-[#ee4d2d]">{formatPriceVal(totalPrice)}</span>
                      </div>
                    </div>

                    {activeGatewaysList.length > 0 && (
                      <div
                        data-testid="product-detail-payment-gateways"
                        className="flex items-center gap-1.5 flex-wrap text-[10px]"
                      >
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-500 dark:text-slate-400">
                          <CreditCard className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>{t('sfModulesExt.psPaymentMethodsLabel')}:</span>
                        </span>
                        {activeGatewaysList.map((gw) => (
                          <span
                            key={gw}
                            className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold"
                          >
                            {formatPaymentGatewayLabel(gw)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  );
                })()}

                {isPhysicalProduct && (
                  <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-1 text-[11px]">
                      <div className="flex items-center gap-1.5 text-slate-900 dark:text-slate-100 font-semibold">
                        <Truck className="w-3.5 h-3.5 text-[#00bfa5] shrink-0" />
                        <span>{t('shopeePhysical.shippingEta')}</span>
                      </div>
                      {physicalShipFrom && (
                        <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                          <MapPin className="w-3 h-3 shrink-0" />
                          <span>
                            {t('shopeePhysical.shippingFrom')}: <strong className="text-slate-800 dark:text-slate-200">{physicalShipFrom}</strong> • {t('shopeePhysical.shippingCarrierList')}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  {/* Shop Risk Warning / Blocking Banner */}
                  <div ref={riskBannerRef}>
                    {riskCheckFailed && <ShopRiskRetry onRetry={retryRiskCheck} />}
                    {isSellerStoreProduct && shopRisk && shopRisk.risk_tier !== 'SAFE' && (
                      <ShopRiskBanner
                        risk={shopRisk}
                        shopName={(product as any).store_name || (product as any).seller_name || (product as any).brand}
                        checked={riskAckChecked}
                        onToggleChecked={setRiskAckChecked}
                        compact
                      />
                    )}
                  </div>

                  {/* Desktop Inline CTA Row (Hidden on mobile because mobile uses pinned bottom action bar) */}
                  <div className="hidden lg:block pt-0.5 space-y-1.5">
                    <div className="flex items-center gap-2">
                      {isExternalLink ? (
                        extPlatformCode === 'OTHER_EXTERNAL' ? (
                          <button
                            type="button"
                            data-testid="product-detail-external-link-btn"
                            disabled={isRiskChecking || isRiskBlocked}
                            onClick={() =>
                              setExternalConfirmTarget({
                                productId: product.id,
                                title: product.title,
                                domain: extDomain,
                                platform: extPlatformCode,
                              })
                            }
                            className="min-w-0 flex-1 min-h-[44px] h-[46px] py-2.5 px-4 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white font-display font-bold text-xs sm:text-sm shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-45"
                          >
                            <span className="truncate">{t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}</span>
                            <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                          </button>
                        ) : (
                          <a
                            href={getExternalOutboundPath(product.id)}
                            target="_blank"
                            rel="noopener noreferrer nofollow sponsored"
                            data-testid="product-detail-external-link-btn"
                            className="min-w-0 flex-1 min-h-[44px] h-[46px] py-2.5 px-4 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white font-display font-bold text-xs sm:text-sm shadow-sm transition-all flex items-center justify-center gap-1.5"
                          >
                            <span className="truncate">{t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}</span>
                            <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                          </a>
                        )
                      ) : (
                        <>
                          <button
                            type="button"
                            data-testid="product-detail-add-to-cart-btn"
                            aria-busy={isRiskChecking}
                            disabled={isOutOfStock || isRiskChecking || isRiskBlocked}
                            onClick={handleAddToCart}
                            className="flex-1 min-w-0 px-2.5 py-2 min-h-[46px] h-auto rounded-lg font-bold text-xs border border-[#ee4d2d] bg-[#ee4d2d]/10 hover:bg-[#ee4d2d]/20 text-[#ee4d2d] transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            title={isRiskChecking ? t('shopRisk.checkingRiskHint') : t('productDetailModal.addToCartTitle')}
                          >
                            <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span className="leading-tight text-center whitespace-normal">
                              {isRiskChecking
                                ? t('shopRisk.checkingRiskHint')
                                : isPhysicalProduct
                                  ? t('shopeePhysical.addToCart')
                                  : t('productDetailModal.addToCart')}
                            </span>
                          </button>
                          {!currentUser ? (
                            <button
                              type="button"
                              data-auth-trigger="desktop-buy"
                              aria-busy={isRiskChecking}
                              disabled={isOutOfStock || isRiskChecking || isRiskBlocked}
                              onClick={() => handleTriggerBuyNow('desktop-buy')}
                              className={`flex-1 sm:flex-[1.55] min-w-0 min-h-[46px] h-auto py-2 px-3 rounded-lg font-display font-bold text-xs xl:text-[13px] shadow-sm transition-all flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed ${
                                isOutOfStock
                                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                                  : 'bg-[#ee4d2d] hover:bg-[#d73211] text-white cursor-pointer'
                              }`}
                            >
                              {!isOutOfStock && <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />}
                              <span className="leading-tight text-center whitespace-normal">
                                {isRiskChecking
                                  ? t('shopRisk.checkingRiskHint')
                                  : isOutOfStock
                                    ? t('productDetailModal.outOfStock')
                                    : offerData.campaign?.enabled
                                      ? t('productDetailModal.loginForOffer', { price: formatPriceVal(totalPrice) })
                                      : t('productDetailModal.loginToBuy', { price: formatPriceVal(totalPrice) })}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-auth-trigger="desktop-buy"
                              aria-busy={isRiskChecking}
                              disabled={isOutOfStock || isRiskChecking || isRiskBlocked || isRiskHighUnacked}
                              onClick={() => handleTriggerBuyNow('desktop-buy')}
                              className={`flex-1 sm:flex-[1.55] min-w-0 min-h-[46px] h-auto py-2 px-3 rounded-lg font-display font-bold text-xs xl:text-[13px] transition-all flex items-center justify-center gap-1.5 shadow-sm active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                !isOutOfStock && !isRiskBlocked && !isRiskHighUnacked
                                  ? isSelectedEscalating
                                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-95 text-slate-950 font-black'
                                    : 'bg-[#ee4d2d] hover:bg-[#d73211] text-white'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                              }`}
                            >
                              {isRiskChecking ? (
                                <span className="leading-tight text-center whitespace-normal">{t('shopRisk.checkingRiskHint')}</span>
                              ) : (
                                <>
                                  {isPhysicalProduct ? <Truck className="w-4 h-4 shrink-0" aria-hidden="true" /> : <Zap className={`w-4 h-4 shrink-0 ${isSelectedEscalating ? 'fill-slate-950 text-slate-950' : ''}`} aria-hidden="true" />}
                                  <span className="leading-tight text-center whitespace-normal">
                                    {!isOutOfStock
                                      ? (isSelectedEscalating || isSelectedOfferEligible
                                          ? t('productDetailModal.buyNowOffer', { price: formatPriceVal(totalPrice) })
                                          : t('productDetailModal.buyNow', { price: formatPriceVal(totalPrice) }))
                                      : (t('productDetailModal.outOfStock'))}
                                  </span>
                                </>
                              )}
                            </button>
                          )}
                        </>
                      )}
                      <button
                        type="button"
                        data-testid="product-detail-wishlist-btn"
                        onClick={handleToggleWishlist}
                        className={`px-3 min-h-[44px] h-[46px] rounded-lg font-bold border transition-all flex items-center justify-center cursor-pointer shrink-0 ${
                          isWishlisted
                            ? 'border-[#ee4d2d] bg-[#ee4d2d]/10 text-[#ee4d2d]'
                            : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-[#ee4d2d] hover:text-[#ee4d2d]'
                        }`}
                        title={isWishlisted ? t('wishlist.removeTooltip') : t('wishlist.addTooltip')}
                        aria-label={isWishlisted ? t('wishlist.removeTooltip') : t('wishlist.addTooltip')}
                      >
                        <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-[#ee4d2d] text-[#ee4d2d]' : ''}`} aria-hidden="true" />
                      </button>
                    </div>
                    {((product as any).trial_mode === 'R2_PREVIEW' || (product as any).trial_mode === 'REMOTE_MCP_TRIAL') && (
                      <div className="space-y-2">
                        <button
                          type="button"
                          data-testid="product-detail-trial-btn"
                          disabled={trialBusy}
                          onClick={async () => {
                            if (!currentUser) {
                              onOpenAuth?.({
                                product,
                                packageId: selectedPackage?.id ?? null,
                                triggerSlot: 'desktop-buy',
                              });
                              return;
                            }
                            if (trialBusy) return;
                            const tok =
                              typeof window !== 'undefined'
                                ? localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || ''
                                : '';
                            setTrialBusy(true);
                            try {
                              const res = await fetch(`/api/trials/products/${encodeURIComponent(String(product.id))}`, {
                                method: 'POST',
                                headers: {
                                  'Content-Type': 'application/json',
                                  ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
                                },
                                credentials: 'same-origin',
                              });
                              const data: any = await res.json().catch(() => ({}));
                              if (res.ok && data?.success) {
                                setTrialResult({
                                  mode: String(data.trial_mode || ''),
                                  previewUrl: data.preview_url || undefined,
                                  trialToken: data.trial_token || undefined,
                                  instructions: data.instructions || undefined,
                                });
                                onShowToast?.(t('productTrial.tryBtn'), t('productTrial.trialReady'), 'success');
                                if (data.preview_url) {
                                  window.open(data.preview_url, '_blank', 'noopener,noreferrer');
                                }
                              } else {
                                onShowToast?.(t('productTrial.tryBtn'), data?.error || t('productTrial.trialErr'), 'error');
                              }
                            } catch {
                              onShowToast?.(t('productTrial.tryBtn'), t('productTrial.trialErr'), 'error');
                            } finally {
                              setTrialBusy(false);
                            }
                          }}
                          className="w-full min-h-[40px] py-2 px-3 rounded-lg border border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                        >
                          <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{t('productTrial.tryBtn')}</span>
                        </button>
                        {trialResult?.trialToken && (
                          <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-[11px] space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold text-indigo-800 dark:text-indigo-200 truncate">
                                {trialResult.trialToken}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(trialResult.trialToken || '').catch(() => {});
                                  setTrialResult((prev) => (prev ? { ...prev, copied: true } : prev));
                                }}
                                className="px-2 py-0.5 rounded bg-indigo-600 text-white font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                              >
                                <Copy className="w-3 h-3" aria-hidden="true" />
                                <span>{trialResult.copied ? t('sellerSaas.copied') : t('sellerSaas.copyCode')}</span>
                              </button>
                            </div>
                            {trialResult.instructions && (
                              <p className="text-slate-600 dark:text-slate-300 break-words">{trialResult.instructions}</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    {(product as any).product_type !== 'physical' &&
                      (digitalFlags.features.digital_watch || digitalFlags.features.pick_bundle) && (
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          {digitalFlags.features.digital_watch && (
                            <button
                              type="button"
                              data-auth-trigger="watch"
                              onClick={() => {
                                if (!currentUser && onOpenAuth) {
                                  requestAuthForSlot('watch');
                                  return;
                                }
                                setShowWatchModal(true);
                              }}
                              className="flex-1 min-w-[130px] min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-violet-500/40 bg-violet-500/10 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <BellRing className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{t('digitalFeatures.watch.triggerBtn')}</span>
                            </button>
                          )}
                          {digitalFlags.features.pick_bundle && (
                            <button
                              type="button"
                              onClick={() => setShowBundleModal(true)}
                              className="flex-1 min-w-[130px] min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <Package className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{t('digitalFeatures.bundle.openBtn')}</span>
                            </button>
                          )}
                        </div>
                      )}
                  </div>

                  {onFindSimilar && (
                    <button
                      type="button"
                      data-testid="product-detail-find-similar-btn"
                      onClick={() => onFindSimilar(product as any)}
                      className="w-full min-h-[44px] sm:min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-orange-200 dark:border-orange-500/30 bg-orange-50/70 dark:bg-orange-500/10 hover:bg-orange-100 dark:hover:bg-orange-500/20 text-[#ee4d2d] dark:text-orange-300 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('mall.products.findSimilar')}</span>
                    </button>
                  )}

                  {/* Compact Mobile Collapsible Package Note (Hidden when empty or on desktop to avoid duplicating Block 3) */}
                  {cleanDescriptionText && (
                    <div className="lg:hidden space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-heading font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-[#ee4d2d]" aria-hidden="true" />
                          <span>{t('productDetailModal.packageDetails')}</span>
                        </h4>
                        {cleanDescriptionText.length > 80 && (
                          <button
                            type="button"
                            data-testid="product-desc-toggle-package"
                            aria-expanded={isDescExpanded}
                            onClick={() => setIsDescExpanded(!isDescExpanded)}
                            className="relative min-h-[38px] after:content-[''] after:absolute after:-inset-1 px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 dark:bg-orange-500/15 dark:hover:bg-orange-500/25 text-[#ee4d2d] border border-[#ee4d2d]/30 text-xs font-semibold flex items-center gap-1 cursor-pointer transition-all active:scale-95 shrink-0"
                            aria-label={isDescExpanded ? t('productDetailModal.collapseDesc') : t('productDetailModal.expandDesc')}
                          >
                            <span>{isDescExpanded ? (t('productDetailModal.collapseDesc')) : (t('common.viewMore'))}</span>
                            {isDescExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>

                      <div
                        className={`text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line transition-all ${
                          isDescExpanded
                            ? 'max-h-[22vh] sm:max-h-[160px] overflow-y-auto pr-1 scrollbar-thin bg-slate-50 dark:bg-slate-950 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800'
                            : 'line-clamp-2'
                        }`}
                      >
                        {cleanDescriptionText}
                      </div>
                    </div>
                  )}
                </div>

                {(product as any).product_type !== 'physical' && digitalFlags.features.offer_compare && product?.id && (
                  <React.Suspense fallback={null}>
                    <OfferComparePanel
                      productId={String(product.id)}
                      currentSellerId={(product as any).seller_id}
                      onSelectOffer={(offer) => {
                        onBuyNow(
                          {
                            ...product,
                            id: offer.product_id,
                            seller_id: offer.seller_id,
                            seller_name: offer.seller_name,
                            name: offer.product_title,
                            title: offer.product_title,
                            price_core: offer.price_core,
                            current_price: offer.price_core,
                            stock_quantity: offer.available_stock,
                          },
                          undefined,
                          1
                        );
                      }}
                    />
                  </React.Suspense>
                )}

                {showWatchModal && product?.id && (
                  <React.Suspense fallback={null}>
                    <DigitalWatchModal
                      isOpen={showWatchModal}
                      onClose={() => setShowWatchModal(false)}
                      productId={String(product.id)}
                      sellerId={(product as any).seller_id}
                      productTitle={String((product as any).name || (product as any).title || '')}
                      currentPriceCore={Number((product as any).price_core ?? (product as any).current_price ?? 0)}
                      currentStock={Number((product as any).stock_quantity ?? 0)}
                    />
                  </React.Suspense>
                )}

                {showBundleModal && (
                  <React.Suspense fallback={null}>
                    <PickBundleModal
                      isOpen={showBundleModal}
                      onClose={() => setShowBundleModal(false)}
                      sellerId={(product as any).seller_id}
                      onOrderCreated={() => {
                        onShowToast?.(
                          t('digitalFeatures.bundle.modalTitle'),
                          t('digitalFeatures.bundle.orderCreatedSuccess'),
                          'success'
                        );
                      }}
                    />
                  </React.Suspense>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 sm:mt-6 grid grid-cols-1 lg:grid-cols-12">
            {/* BLOCK 3: Full-Width Below — Seller Trust Card, Structured Content Tabs, Always-Mounted Reviews & Related Products */}
            <div data-testid="product-detail-info-block" className="order-3 lg:col-span-12 space-y-4 sm:space-y-5">
              <ProductSellerTrustCard
                sellerId={resolvedSellerId}
                sellerSlug={resolvedSellerSlug}
                sellerName={(product as any).seller_name || (product as any).brand || ''}
                sellerAvatarUrl={(product as any).seller_avatar_url || null}
                sellerVerified={Boolean((product as any).seller_verified)}
                isOfficial={Boolean((product as any).is_official)}
                reputationScore={
                  typeof (product as any).seller_reputation_score === 'number'
                    ? (product as any).seller_reputation_score
                    : null
                }
                soldCount={isSoldVisible ? displaySold : undefined}
                language={language}
                onVisitShop={handleNavigateToShop}
                onChatWithShop={handleOpenProductChat}
                t={t}
              />

              {/* Honest Fulfillment / Escrow / Warranty Commitment Cards (zero fabricated copy) */}
              <div className={`grid grid-cols-1 ${platformWalletEnabled ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
                {platformWalletEnabled && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/20 flex items-center gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <h4 className="font-bold text-xs text-emerald-800 dark:text-emerald-300">{escrowHeadlineText}</h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{escrowDetailText}</p>
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/20 flex items-center gap-2.5">
                  {isPhysicalProduct ? (
                    <Truck className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <h4 className="font-bold text-xs text-amber-800 dark:text-amber-300">
                      {fulfillmentHeadlineText}
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {fulfillmentDetailText}
                    </p>
                  </div>
                </div>

                <div
                  className={`p-3 rounded-xl border flex items-center gap-2.5 ${
                    hasWarranty
                      ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200/80 dark:border-emerald-500/25'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {hasWarranty ? (
                    <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldOff className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <h4
                      className={`font-bold text-xs ${
                        hasWarranty
                          ? 'text-emerald-800 dark:text-emerald-300'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {honestWarrantyBadgeText}
                    </h4>
                    {hasWarranty && sellerWarrantyPolicyText && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2 whitespace-pre-line">
                        {sellerWarrantyPolicyText}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Guide Links Banner */}
              <GuideLinksBanner
                guideLinks={(product as any).guide_links}
                guideUrl={(product as any).guide_url}
                guideText={(product as any).guide_text}
                showGuide={(product as any).show_guide_link !== false}
                theme="indigo"
              />

              {/* Full-Width Tabbed Information Card (only renders tabs backed by real data) */}
              <div
                data-testid="product-detail-info-tabs"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div
                  role="tablist"
                  className="flex items-center gap-1 px-3 pt-2.5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-thin"
                >
                  {availableInfoTabs.map((tab) => {
                    const isActive = resolvedInfoTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        data-testid={`product-info-tab-${tab.id}`}
                        onClick={() => setActiveInfoTab(tab.id)}
                        className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                          isActive
                            ? 'border-[#ee4d2d] text-[#ee4d2d]'
                            : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <div className="p-4 text-xs sm:text-sm space-y-3">
                  {resolvedInfoTab === 'overview' && cleanDescriptionText && (
                    <div data-testid="product-tab-panel-overview" className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="font-heading font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                          <BookOpen className="w-4 h-4 text-[#ee4d2d]" />
                          <span>{t('productDetailModal.productDetails')}</span>
                        </h4>
                        {cleanDescriptionText.length > 200 && (
                          <button
                            type="button"
                            data-testid="product-desc-toggle-full"
                            aria-expanded={isDescExpanded}
                            onClick={() => setIsDescExpanded(!isDescExpanded)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ee4d2d] hover:opacity-90 py-1 px-2.5 rounded-lg bg-orange-50 hover:bg-orange-100 dark:bg-orange-500/15 border border-orange-200 dark:border-orange-500/30 cursor-pointer transition-all active:scale-95 shrink-0"
                          >
                            <span>{isDescExpanded ? t('productDetailModal.collapseDesc') : t('productDetailModal.readAllDesc')}</span>
                            {isDescExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                      <div
                        className={`relative transition-all duration-300 ${
                          !isDescExpanded && cleanDescriptionText.length > 200
                            ? 'max-h-[180px] overflow-hidden'
                            : ''
                        }`}
                      >
                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                          {cleanDescriptionText}
                        </p>
                        {!isDescExpanded && cleanDescriptionText.length > 200 && (
                          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-12 bg-gradient-to-t from-white dark:from-slate-900 via-white/80 dark:via-slate-900/80 to-transparent" />
                        )}
                      </div>
                    </div>
                  )}

                  {resolvedInfoTab === 'guide' && sellerUsageGuideText && (
                    <div data-testid="product-tab-panel-guide" className="space-y-2">
                      <h4 className="font-heading font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                        <BookOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>{t('sfModulesExt.psTabUsageGuide')}</span>
                      </h4>
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {sellerUsageGuideText}
                      </p>
                    </div>
                  )}

                  {resolvedInfoTab === 'warranty' && (
                    <div data-testid="product-tab-panel-warranty" className="space-y-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-bold ${
                            hasWarranty
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {hasWarranty ? (
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <ShieldOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>{honestWarrantyBadgeText}</span>
                        </span>
                      </div>
                      {hasWarranty && sellerWarrantyPolicyText && (
                        <p
                          data-testid="product-detail-warranty-policy-text"
                          className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line"
                        >
                          {sellerWarrantyPolicyText}
                        </p>
                      )}
                      {hasWarranty && !sellerWarrantyPolicyText && (product as any).warranty_text && (
                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                          {String((product as any).warranty_text).trim()}
                        </p>
                      )}
                    </div>
                  )}

                  {resolvedInfoTab === 'specs' && hasSpecsSection && (
                    <div data-testid="product-tab-panel-specs" className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                        {(product as any).brand && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('productDetailModal.brand')} </span>
                            {(() => {
                              const rawSellerSlug = String((product as any).seller_slug || '').trim();
                              if (!rawSellerSlug) {
                                return <span className="font-bold text-slate-900 dark:text-white">{(product as any).brand}</span>;
                              }
                              const storeHref = `${getStorefrontLangPrefix(language)}/gian-hang/${encodeURIComponent(rawSellerSlug)}`;
                              return (
                                <a
                                  href={storeHref}
                                  data-testid="product-detail-brand-link"
                                  onClick={(e) => {
                                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                                      e.preventDefault();
                                      handleNavigateToShop(rawSellerSlug, storeHref);
                                    }
                                  }}
                                  className="font-bold text-[#ee4d2d] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <span>{(product as any).brand}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                </a>
                              );
                            })()}
                          </div>
                        )}
                        {(product as any).product_type && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('productDetailModal.productType')} </span>
                            <span className="font-bold text-slate-900 dark:text-white">
                              {isPhysicalProduct ? t('productDetailModal.productTypePhysical') : t('productDetailModal.productTypeDigital')}
                            </span>
                          </div>
                        )}
                        {(product as any).origin && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('productDetailModal.origin')} </span>
                            <span className="font-bold text-slate-900 dark:text-white">{(product as any).origin}</span>
                          </div>
                        )}
                        {cleanSpecsList.map((sp, sIdx) => {
                          const normSpecKey = normalizeVietnamese(String(sp.label));
                          const mappedSpecI18n = SPEC_LABEL_I18N_MAP[normSpecKey];
                          const translatedSpec = mappedSpecI18n ? t(mappedSpecI18n) : '';
                          const displaySpecLabel = translatedSpec && translatedSpec !== mappedSpecI18n ? translatedSpec : sp.label;
                          return (
                            <div key={`${sp.label}-${sIdx}`}>
                              <span className="text-slate-500 dark:text-slate-400">{displaySpecLabel}: </span>
                              <span className="font-bold text-slate-900 dark:text-white">{sp.value}</span>
                            </div>
                          );
                        })}
                        {isPhysicalProduct && physicalShipFrom && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('shopeePhysical.warehouseLabel')}: </span>
                            <span className="font-bold text-slate-900 dark:text-white">{physicalShipFrom}</span>
                          </div>
                        )}
                        {isPhysicalProduct && physicalWeightGrams > 0 && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('shopeePhysical.weightLabel')}: </span>
                            <span className="font-bold text-slate-900 dark:text-white">{physicalWeightGrams}g</span>
                          </div>
                        )}
                        {isPhysicalProduct && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('shopeePhysical.deliveryMethodLabel')}: </span>
                            <span className="font-bold text-slate-900 dark:text-white">{t('shopeePhysical.deliveryStandard')}</span>
                          </div>
                        )}
                        {isPhysicalProduct && physicalWarrantyHours > 0 && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('shopeePhysical.warrantyLabel')}: </span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-500">{physicalWarrantyHours} {t('shopeePhysical.warrantyHoursUnit')}</span>
                          </div>
                        )}
                        {(product as any).shipping_fee !== undefined && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">{t('productDetailModal.shipping')} </span>
                            <span className="font-bold text-emerald-700 dark:text-emerald-500">
                              {(product as any).shipping_fee === 0 ? t('productDetailModal.zeroShipping') : formatPriceVal((product as any).shipping_fee)}
                            </span>
                          </div>
                        )}
                      </div>

                      {cleanCompatibilityTags.length > 0 && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {t('sfModulesExt.psCompatibilityTagsLabel')}:
                          </span>
                          {cleanCompatibilityTags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Verified Product Reviews & Feedback (ALWAYS mounted for async focus restoration) */}
              {product?.id && (
                <ProductReviewsSection
                  productId={product.id}
                  currentUser={currentUser}
                  onOpenAuth={onOpenAuth ? () => requestAuthForSlot('reviews') : undefined}
                  onShowToast={onShowToast}
                  onLoadStateChange={handleReviewsLoadStateChange}
                />
              )}

              {/* Related Products Grid (4-6 cards via findSimilarProducts, hidden when empty) */}
              {isStoreProduct && onSelectRelatedProduct && (
                <ProductRelatedGrid
                  sourceProduct={product as StoreProduct}
                  catalog={relatedCatalog}
                  formatPriceVal={formatPriceVal}
                  onSelectProduct={onSelectRelatedProduct}
                  t={t}
                />
              )}
            </div>
          </div>
        </div>

        {/* Pinned Mobile Bottom CTA Bar (`Chat | Wishlist | Add to Cart | Buy Now` at 390x844 with 0px overflow; sits cleanly at bottom-0 while global 5-tab bar is hidden) */}
        <div
          data-testid="mobile-sticky-cta-bar"
          className={
            isPageMode
              ? 'fixed bottom-0 inset-x-0 z-[38] lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] shadow-[0_-4px_16px_rgba(15,23,42,0.08)]'
              : 'lg:hidden shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pt-2 mobile-sticky-cta-bar shadow-[0_-4px_16px_rgba(15,23,42,0.08)]'
          }
        >
          <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px] min-w-0">
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span className="font-display font-extrabold text-base text-[#ee4d2d] tabular-nums truncate">
                {formatPriceVal(totalPrice)}
              </span>
              {!isSelectedEscalating && displayOriginalPrice > displayCurrentPrice && (
                <span className="text-[11px] text-slate-400 line-through font-mono truncate">
                  {formatPriceVal(displayOriginalPrice)}
                </span>
              )}
            </div>
            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate">
              {isOutOfStock
                ? t('productDetailModal.outOfStockShort')
                : platformWalletEnabled
                  ? `${fulfillmentBadgeText} · ${escrowShortBadgeText}`
                  : fulfillmentBadgeText}
            </span>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              data-testid="product-detail-mobile-chat-btn"
              onClick={handleOpenProductChat}
              className="min-w-[48px] max-w-[58px] min-h-[44px] px-1.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/90 hover:bg-orange-50 dark:bg-slate-800/70 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#ee4d2d] hover:text-[#ee4d2d] transition-all flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 active:scale-95"
              title={hasSellerChatTarget ? t('messaging.chatWithShopBtn') : t('productDetailModal.chatWithShopShort')}
              aria-label={hasSellerChatTarget ? t('messaging.chatWithShopBtn') : t('productDetailModal.chatWithShopShort')}
            >
              <MessageSquare className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
              <span className="text-[10px] font-bold leading-none truncate max-w-full">
                {t('productDetailModal.chatWithShopShort')}
              </span>
            </button>
            <button
              type="button"
              onClick={handleToggleWishlist}
              className={`min-w-[44px] w-[44px] min-h-[44px] rounded-xl font-bold border transition-all flex items-center justify-center cursor-pointer shrink-0 ${
                isWishlisted
                  ? 'border-[#ee4d2d] bg-[#ee4d2d]/10 text-[#ee4d2d]'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
              aria-label={isWishlisted ? t('wishlist.removeTooltip') : t('wishlist.addTooltip')}
            >
              <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-[#ee4d2d] text-[#ee4d2d]' : ''}`} aria-hidden="true" />
            </button>
            {isExternalLink ? (
              extPlatformCode === 'OTHER_EXTERNAL' ? (
                <button
                  type="button"
                  data-testid="product-detail-mobile-external-link-btn"
                  disabled={isRiskChecking || isRiskBlocked}
                  onClick={() =>
                    setExternalConfirmTarget({
                      productId: product.id,
                      title: product.title,
                      domain: extDomain,
                      platform: extPlatformCode,
                    })
                  }
                  className="flex-1 min-w-0 min-h-[44px] py-2.5 px-3 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-display font-bold text-xs sm:text-sm shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-45"
                >
                  <span className="truncate">{t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}</span>
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                </button>
              ) : (
                <a
                  href={getExternalOutboundPath(product.id)}
                  target="_blank"
                  rel="noopener noreferrer nofollow sponsored"
                  data-testid="product-detail-mobile-external-link-btn"
                  className="flex-1 min-w-0 min-h-[44px] py-2.5 px-3 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-display font-bold text-xs sm:text-sm shadow-sm transition-all flex items-center justify-center gap-1.5"
                >
                  <span className="truncate">{t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}</span>
                  <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                </a>
              )
            ) : (
              <>
                <button
                  type="button"
                  data-testid="product-detail-mobile-add-to-cart-btn"
                  aria-busy={isRiskChecking}
                  disabled={isOutOfStock || isRiskChecking || isRiskBlocked}
                  onClick={handleAddToCart}
                  className="min-h-[44px] px-2 max-w-[92px] sm:max-w-none rounded-xl font-bold text-[11px] sm:text-xs border border-[#ee4d2d] bg-[#ee4d2d]/10 hover:bg-[#ee4d2d]/20 text-[#ee4d2d] transition-all flex items-center justify-center gap-1 cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                  aria-label={t('productDetailModal.addToCart')}
                >
                  <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="leading-tight text-center whitespace-normal line-clamp-2">{isRiskChecking ? t('shopRisk.checkingRiskHint') : t('productDetailModal.addToCart')}</span>
                </button>
                {!currentUser ? (
                  <button
                    type="button"
                    data-auth-trigger="mobile-buy"
                    aria-busy={isRiskChecking}
                    disabled={isOutOfStock || isRiskChecking || isRiskBlocked}
                    onClick={() => handleTriggerBuyNow('mobile-buy')}
                    className={`flex-1 min-w-0 min-h-[44px] h-auto py-2 px-2.5 rounded-xl font-display font-bold text-xs sm:text-sm shadow-sm transition-all flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed ${
                      isOutOfStock
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                        : 'bg-[#ee4d2d] hover:bg-[#d73211] text-white cursor-pointer'
                    }`}
                  >
                    {!isOutOfStock && <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    <span className="leading-tight text-center whitespace-normal">
                      {isRiskChecking
                        ? t('shopRisk.checkingRiskHint')
                        : isOutOfStock
                          ? t('productDetailModal.outOfStock')
                          : t('publicStore.loginToBuyBtn')}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-auth-trigger="mobile-buy"
                    aria-busy={isRiskChecking}
                    disabled={isOutOfStock || isRiskChecking || isRiskBlocked}
                    onClick={() => handleTriggerBuyNow('mobile-buy')}
                    className={`flex-1 min-w-0 min-h-[44px] h-auto py-2 px-2.5 rounded-xl font-display font-bold text-xs sm:text-sm transition-all flex items-center justify-center gap-1.5 shadow-sm active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      !isOutOfStock && !isRiskBlocked
                        ? isRiskHighUnacked
                          ? 'bg-amber-600 hover:bg-amber-700 text-white'
                          : isSelectedEscalating
                            ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black'
                            : 'bg-[#ee4d2d] hover:bg-[#d73211] text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    {isRiskChecking ? (
                      <span className="leading-tight text-center whitespace-normal">{t('shopRisk.checkingRiskHint')}</span>
                    ) : isOutOfStock ? (
                      <span className="leading-tight text-center whitespace-normal">{t('productDetailModal.outOfStock')}</span>
                    ) : isRiskHighUnacked ? (
                      <span className="leading-tight text-center whitespace-normal">{t('shopRisk.highAckRequiredHint')}</span>
                    ) : (
                      <>
                        {isPhysicalProduct ? (
                          <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Zap className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span className="leading-tight text-center whitespace-normal">
                          {t('publicStore.buyNowBtn')}
                        </span>
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Modal Image Zoom Lightbox (Nested Top Layer <dialog>) */}
        {isZoomed && (
          <AccessibleModalShell
            isOpen={isZoomed}
            onClose={() => setIsZoomed(false)}
            ariaLabel={t('productDetailModal.zoomImage')}
            backdropTone="dark"
            containerClassName="items-center justify-center p-4 animate-fade-in"
            panelClassName="relative flex items-center justify-center max-w-[94vw] max-h-[92dvh] bg-transparent"
          >
            <button
              type="button"
              onClick={() => setIsZoomed(false)}
              className="absolute -top-2 -right-2 min-w-[44px] min-h-[44px] p-2.5 rounded-full bg-slate-900/90 text-white border border-slate-700 hover:bg-slate-800 cursor-pointer flex items-center justify-center shadow-lg"
              aria-label={t('productDetailModal.closeZoom')}
            >
              <X className="w-6 h-6" aria-hidden="true" />
            </button>
            <img
              src={images[activeImageIdx]}
              alt={product.title}
              className="max-w-full max-h-[88dvh] object-contain rounded-xl shadow-2xl"
            />
          </AccessibleModalShell>
        )}

        {/* Individual Package Share Modal */}
        {packageToShare && (
          <PackageShareModal
            isOpen={Boolean(packageToShare)}
            onClose={() => setPackageToShare(null)}
            product={product}
            packageItem={packageToShare}
            onBuyNow={(pkg) => {
              setPackageToShare(null);
              hasUserPickedPackageRef.current = true;
              setSelectedPackageId(pkg.id);
              onBuyNow(product, pkg, 1);
            }}
            onShowToast={onShowToast || (() => {})}
          />
        )}

        <ExternalLinkConfirmDialog
          target={externalConfirmTarget}
          onClose={() => setExternalConfirmTarget(null)}
        />
    </>
  );

  if (isPageMode) {
    return (
      <article
        data-testid="product-sales-page"
        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm overflow-visible flex flex-col"
      >
        {renderDetailContent()}
      </article>
    );
  }

  return (
    <AccessibleModalShell
      isOpen={Boolean(product)}
      onClose={onClose}
      labelledBy="product-detail-modal-title"
      initialFocusSelectors={restoreFocusSelectors}
      restoreFocusRingOnInitialFocus={isMatchingRestoreReq}
      backdropTone="dark"
      containerClassName="items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
      panelClassName="w-full max-w-5xl bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-[24px] sm:rounded-2xl overflow-hidden shadow-2xl animate-scale-in flex flex-col h-[92dvh] sm:h-auto max-h-[92dvh] sm:max-h-[90dvh]"
    >
      {renderDetailContent()}
    </AccessibleModalShell>
  );
};
