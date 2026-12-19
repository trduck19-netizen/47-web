import React, { useState, useEffect, useMemo } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { pickBilingualRecordField, pickCmsLocaleOverride } from '../i18n/storefrontMultilangText';
import {
  ShoppingBag,
  ShoppingCart,
  Heart,
  ShieldCheck,
  ChevronRight,
  Share2,
  LayoutGrid,
  List,
  Package,
  Truck,
  Zap,
  X,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Check,
} from 'lucide-react';
import { dataService } from '../services/dataService';
import { cartService } from '../services/cartService';
import { wishlistService } from '../services/wishlistService';
import { getActiveBrandIdentity } from '../utils/brandRuntime';
import { marketingService } from '../services/marketingService';
import { smartVietnameseMatch } from '../utils/textUtils';
import { normalizeAsciiLower } from '../utils/asciiNormalize';
import {
  getProductPackages,
  getProductMinPrice,
  getProductTotalStock,
  getProductCreatedTimestampMs,
  groupStoreProductsByGame,
} from '../utils/productPackageUtils';
import type { StoreProduct, UserProfile, ProductPackageVariant } from '../types/game';
import { EventCountdownBadge } from './countdown/EventCountdownBadge';
import { eventSchedulerService } from '../services/eventSchedulerService';
import { templateService } from '../services/templateService';
import { offerService } from '../services/offerService';
import { PHYSICAL_DEFAULT_IMAGE_URL, resolveProductCoverImage } from '../utils/safeImageUrl';
import {
  buildLocalizedStoreCategoryTabs,
  matchesStoreCategoryTab,
} from '../utils/storeCategoryLocalization';
import { presentStorefrontProductCard } from '../utils/productCardPresenter';
import { getLocalizedSellerIndustryLabel } from '../config/sellerIndustries';
import { PaymentCountryBadge } from './common/PaymentCountryBadge';

interface StoreViewProps {
  onSelectProduct: (product: StoreProduct) => void;
  onFindSimilar?: (product: StoreProduct) => void;
  onDirectCheckout?: (product: StoreProduct, packageVariant?: ProductPackageVariant | null) => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  currentUser?: UserProfile | null;
  onOpenAuth?: () => void;
  onOpenShare?: (product: StoreProduct) => void;
  initialGameSlug?: string;
  onClearGameFilter?: () => void;
  onFilteredCountChange?: (count: number) => void;
  hideHeroBanner?: boolean;
  externalSearchQuery?: string;
  onClearExternalSearch?: () => void;
}

type StoreSortMode = 'popular' | 'newest' | 'bestselling' | 'price_asc' | 'price_desc';

interface StoreProductMetaLike {
  is_active?: boolean | number | string | null;
  created_at?: string | null;
  title_en?: string | null;
}

const STORE_VIEW_MODE_STORAGE_KEY = 'pine_store_view_mode';
const SYNTHETIC_DUMMY_TITLE_RE = /^(test|demo|sample)(\s*\d*)?$/i;
const DIGITAL_PACKAGE_SUB_IDS = new Set(['pack', 'monthly', 'gift', 'account']);
const PACKAGE_SUB_ROW_PARENT_IDS = new Set([
  'all',
  'digital',
  'entertainment',
  'gaming',
  'pack',
  'monthly',
  'gift',
  'account',
]);

function isSyntheticDummyStoreProduct(product: StoreProduct): boolean {
  const rawTitle = String(product.title || '').trim();
  const enTitle = String((product as unknown as StoreProductMetaLike).title_en || '').trim();
  return (
    SYNTHETIC_DUMMY_TITLE_RE.test(rawTitle) ||
    (enTitle.length > 0 && SYNTHETIC_DUMMY_TITLE_RE.test(enTitle))
  );
}

function getCreatedTimestampMs(product: StoreProduct): number {
  // P2-12: read created_at || createdAt || updated_at (shared helper with groupStoreProductsByGame)
  return getProductCreatedTimestampMs(product);
}

export const StoreView: React.FC<StoreViewProps> = ({
  onSelectProduct,
  onFindSimilar,
  onDirectCheckout,
  onShowToast,
  currentUser,
  onOpenAuth,
  onOpenShare,
  initialGameSlug,
  onClearGameFilter,
  onFilteredCountChange,
  hideHeroBanner = false,
  externalSearchQuery,
  onClearExternalSearch,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const formatProductPrice = (amount: number, _prod?: StoreProduct) => formatCurrency(amount);
  const [wishlistIds, setWishlistIds] = useState<Set<string>>(() => new Set());
  const [products, setProducts] = useState<StoreProduct[]>(() => dataService.getStoreProducts().map((p) => templateService.resolveStoreProduct(p)));
  const [categoriesList, setCategoriesList] = useState(() => dataService.getStoreCategories());
  const [filterType, setFilterType] = useState<string>('all');
  const [gameFilter, setGameFilter] = useState<string>(initialGameSlug || 'all');
  const [search, setSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<StoreSortMode>('popular');
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);

  const effectiveSearchQuery = useMemo(() => {
    const ext = String(externalSearchQuery || '').trim();
    if (ext) return ext;
    return search.trim();
  }, [externalSearchQuery, search]);

  const handleClearActiveKeyword = () => {
    if (search) setSearch('');
    onClearExternalSearch?.();
  };

  useEffect(() => {
    setGameFilter(initialGameSlug && initialGameSlug !== 'all' ? initialGameSlug : 'all');
  }, [initialGameSlug]);
  const [cmsIntro, setCmsIntro] = useState(() => dataService.getContentByKey('store_section'));
  const [isGlobalSoldEnabled, setIsGlobalSoldEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('pine_store_global_show_sold') !== 'false' && localStorage.getItem('pine_admin_show_sold_store') !== 'false';
  });

  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(STORE_VIEW_MODE_STORAGE_KEY) as 'grid' | 'list';
      if (saved === 'grid' || saved === 'list') return saved;
    }
    return 'grid';
  });

  const handleSetViewMode = (mode: 'grid' | 'list') => {
    setViewMode(mode);
    try {
      localStorage.setItem(STORE_VIEW_MODE_STORAGE_KEY, mode);
    } catch {}
  };

  useEffect(() => {
    const handleUpdate = () => {
      setProducts(dataService.getStoreProducts().map((p) => templateService.resolveStoreProduct(p)));
      setCmsIntro(dataService.getContentByKey('store_section'));
      setCategoriesList([...dataService.getStoreCategories()]);
      setIsGlobalSoldEnabled(
        localStorage.getItem('pine_store_global_show_sold') !== 'false' && localStorage.getItem('pine_admin_show_sold_store') !== 'false'
      );
    };
    dataService.syncWithCloudflareKV().catch(() => {});
    offerService.fetchOffers().catch(() => {});
    const unsub = dataService.subscribe(handleUpdate);
    const unsubTpl = templateService.subscribe(handleUpdate);
    const unsubStock = marketingService.subscribeStockChange(handleUpdate);
    const unsubSold = marketingService.subscribeSoldCountChange(handleUpdate);
    window.addEventListener('pine_store_products_updated', handleUpdate);
    window.addEventListener('pine_admin_data_updated', handleUpdate);
    window.addEventListener('pine_virtual_stock_updated', handleUpdate);
    window.addEventListener('pine_sold_count_updated', handleUpdate);
    window.addEventListener('pine_store_settings_updated', handleUpdate);
    window.addEventListener('pine_universal_templates_updated', handleUpdate);
    const handleWishlistSync = (ev?: Event) => {
      const detailItems = (ev as CustomEvent | undefined)?.detail?.items;
      if (Array.isArray(detailItems)) {
        setWishlistIds(new Set(detailItems.map((item: { target_id?: string }) => String(item?.target_id || '')).filter(Boolean)));
        return;
      }
      wishlistService.getWishlist().then((items) => {
        setWishlistIds(new Set(items.map((item) => String(item.target_id))));
      }).catch(() => {});
    };
    handleWishlistSync();
    window.addEventListener('pine_wishlist_updated', handleWishlistSync);
    window.addEventListener('storage', handleUpdate);
    return () => {
      unsub();
      unsubTpl();
      unsubStock();
      unsubSold();
      window.removeEventListener('pine_wishlist_updated', handleWishlistSync);
      window.removeEventListener('pine_store_products_updated', handleUpdate);
      window.removeEventListener('pine_admin_data_updated', handleUpdate);
      window.removeEventListener('pine_virtual_stock_updated', handleUpdate);
      window.removeEventListener('pine_sold_count_updated', handleUpdate);
      window.removeEventListener('pine_store_settings_updated', handleUpdate);
      window.removeEventListener('pine_universal_templates_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  const handleQuickAddToCart = async (product: StoreProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    const packages = getProductPackages(product);
    if (packages.length > 1) {
      onSelectProduct(product);
      return;
    }
    if (getProductTotalStock(product) <= 0) {
      onShowToast(t('store.outOfStock'), '', 'error');
      return;
    }
    const defaultBrand = getActiveBrandIdentity().brandName;
    const sellerName = (product as any).store_name || (product as any).seller_name || (product as any).brand || defaultBrand;
    const isPhysical = (product as any).product_type === 'physical';
    const result = await cartService.addToCartDurable({
      productId: product.id,
      productName: product.title,
      priceCore: Number(product.current_price || 0),
      sellerId: (product as any).seller_id || 'admin_store',
      sellerName,
      sellerSlug: (product as any).seller_slug || (sellerName ? sellerName.toLowerCase().replace(/\s+/g, '-') : 'universal-mall'),
      gameSlug: product.game_slug,
      gameName: product.game_name || (product as any).brand,
      coverUrl: resolveProductCoverImage(product, ''),
      quantity: 1,
      productType: isPhysical ? 'physical' : 'digital',
    });
    if (result.success && result.committed) {
      onShowToast(t('mall.toasts.addedToCart', { title: product.title }), '', 'success');
    } else if (result.storageError || result.code === 'STORAGE_ERROR') {
      onShowToast(t('cart.storageSaveFailedToast'), '', 'error');
    } else if (result.alreadyInCart || result.code === 'ALREADY_IN_CART') {
      onShowToast(t('cart.toasts.alreadyInCart', { name: result.displayName || product.title }), '', 'info');
    } else if (result.code === 'INVALID_PRODUCT') {
      onShowToast(t('cart.toasts.invalidProduct'), '', 'info');
    } else {
      onShowToast(result.message || t('store.outOfStock'), '', 'info');
    }
  };

  const handleQuickToggleWishlist = async (product: StoreProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await wishlistService.toggleWishlist({
      target_id: product.id,
      target_type: 'product',
      title: product.title,
      price: Number(product.current_price || 0),
      image_url: resolveProductCoverImage(product, ''),
      category: (product as any).brand || product.category || 'MALL',
    });
    setWishlistIds((prev) => {
      const next = new Set(prev);
      if (res.inWishlist) next.add(String(product.id));
      else next.delete(String(product.id));
      return next;
    });
    onShowToast(
      res.inWishlist ? t('wishlist.addedToast') : t('wishlist.removedToast'),
      res.inWishlist ? t('wishlist.addedDesc') : '',
      'info'
    );
  };

  const handleFindSimilar = (product: StoreProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    if (onFindSimilar) {
      onFindSimilar(product);
      return;
    }
    const targetCat = String(product.category || '').trim();
    if (targetCat && targetCat !== 'all') {
      setSearch('');
      onClearExternalSearch?.();
      setGameFilter('all');
      onClearGameFilter?.();
      setFilterType(targetCat);
    } else if (product.game_slug) {
      setSearch('');
      onClearExternalSearch?.();
      setFilterType('all');
      setGameFilter(product.game_slug);
    } else if (product.game_name) {
      onClearExternalSearch?.();
      setFilterType('all');
      setGameFilter('all');
      onClearGameFilter?.();
      setSearch(product.game_name);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleShareProduct = (product: StoreProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    if (onOpenShare) {
      onOpenShare(product);
    } else {
      const origin = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
        ? window.location.origin
        : 'https://universal-mall-shop.pages.dev';
      const shareUrl = `${origin}/store#product=${product.id}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(shareUrl);
        onShowToast(
          t('store.copySuccess'),
          t('store.copyUrl', { url: shareUrl }),
          'success'
        );
      }
    }
  };

  const handleProductAction = (product: StoreProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    if (getProductTotalStock(product) <= 0) {
      onShowToast(
        t('store.outOfStock'),
        t('store.outOfStockDesc'),
        'error'
      );
      return;
    }

    const packages = getProductPackages(product, language);
    const hasMultiplePackages = Array.isArray(packages) && packages.length > 1;

    if (hasMultiplePackages) {
      onSelectProduct(product);
      return;
    }

    // Single-package item: proceed directly to checkout (ProductCheckoutModal)
    const singlePkg = (Array.isArray(packages) && packages.length > 0) ? packages[0] : null;
    if (!currentUser && onOpenAuth) {
      onOpenAuth();
      onShowToast(t('store.authRequired'), t('store.authRequiredDesc'), 'info');
      return;
    }

    if (onDirectCheckout) {
      onDirectCheckout(product, singlePkg);
    } else {
      onSelectProduct(product);
    }
  };

  const categoryTabs = useMemo(
    () => buildLocalizedStoreCategoryTabs(categoriesList, language),
    [categoriesList, language, t]
  );

  const { primaryIndustryTabs, packageSubTabs } = useMemo(() => {
    const primary = categoryTabs.filter(
      (tab) => !DIGITAL_PACKAGE_SUB_IDS.has(tab.id.trim().toLowerCase())
    );
    const sub = categoryTabs.filter((tab) =>
      DIGITAL_PACKAGE_SUB_IDS.has(tab.id.trim().toLowerCase())
    );
    return { primaryIndustryTabs: primary, packageSubTabs: sub };
  }, [categoryTabs]);

  const showPackageSubTabs =
    packageSubTabs.length > 0 &&
    PACKAGE_SUB_ROW_PARENT_IDS.has(filterType.trim().toLowerCase());

  // Group top-up packages by game title into representative products (pass language explicitly; depend on t so updates apply once lazy locale chunks load)
  const groupedProducts = useMemo(
    () => groupStoreProductsByGame(products, language),
    [products, language, t]
  );

  const resolveSortUnitPrice = (p: StoreProduct): number => {
    const flash = eventSchedulerService.getScheduleForProduct(p.id);
    const isLive = flash?.status === 'LIVE';
    const isEsc = p.sale_mode === 'escalating';
    const eff = isEsc
      ? (p.escalating_current_price ?? p.escalating_base_price ?? p.current_price)
      : (isLive && flash?.event.sale_price ? flash.event.sale_price : p.current_price);
    const pkgs = getProductPackages(p, language);
    return Array.isArray(pkgs) && pkgs.length > 1 ? getProductMinPrice(p) : Number(eff || 0);
  };

  // P2-12: original catalog index to preserve stable ordering when both products lack timestamps
  const catalogIndex = new Map<StoreProduct, number>();
  groupedProducts.forEach((p, idx) => catalogIndex.set(p, idx));
  const compareCatalogOrder = (a: StoreProduct, b: StoreProduct): number =>
    (catalogIndex.get(a) ?? 0) - (catalogIndex.get(b) ?? 0);

  // Filter & sort products (Shopee Sort Bar: popular | newest | bestselling | price_asc | price_desc + inStockOnly)
  const filtered = groupedProducts
    .filter((p) => {
      const rawActive = (p as unknown as StoreProductMetaLike).is_active;
      if (rawActive === false || rawActive === 0 || rawActive === '0') return false;
      if (inStockOnly && getProductTotalStock(p) <= 0) return false;
      if (filterType !== 'all') {
        if (!matchesStoreCategoryTab(p, filterType, categoryTabs)) return false;
      }
      if (gameFilter !== 'all') {
        const targetGame = gameFilter.toLowerCase().trim();
        if ((p.game_slug || '').toLowerCase().trim() !== targetGame && (p.category || '').toLowerCase().trim() !== targetGame) {
          return false;
        }
      }
      if (!effectiveSearchQuery) return true;
      const childNames = Array.isArray(p.packages) ? p.packages.map((pkg) => pkg.name) : [];
      const gameSlugWords = p.game_slug ? p.game_slug.replace(/[-_]/g, ' ') : '';
      return smartVietnameseMatch(
        [
          p.title,
          p.game_name,
          p.game_slug,
          gameSlugWords,
          p.description,
          p.package_type,
          p.category,
          p.category_label,
          p.badge,
          ...childNames,
        ],
        effectiveSearchQuery
      );
    })
    .sort((a, b) => {
      const stockA = getProductTotalStock(a);
      const stockB = getProductTotalStock(b);
      const inStockA = stockA > 0 ? 1 : 0;
      const inStockB = stockB > 0 ? 1 : 0;

      // In default 'popular' sort (when user is not explicitly searching for "test"), push synthetic dummy items below real catalog products
      if (sortBy === 'popular' && !effectiveSearchQuery) {
        const dummyA = isSyntheticDummyStoreProduct(a) ? 1 : 0;
        const dummyB = isSyntheticDummyStoreProduct(b) ? 1 : 0;
        if (dummyA !== dummyB) return dummyA - dummyB;
      }

      if (sortBy === 'price_asc') {
        if (inStockA !== inStockB) return inStockB - inStockA;
        const priceDiff = resolveSortUnitPrice(a) - resolveSortUnitPrice(b);
        if (priceDiff !== 0) return priceDiff;
      } else if (sortBy === 'price_desc') {
        if (inStockA !== inStockB) return inStockB - inStockA;
        const priceDiff = resolveSortUnitPrice(b) - resolveSortUnitPrice(a);
        if (priceDiff !== 0) return priceDiff;
      } else if (sortBy === 'bestselling') {
        if (inStockA !== inStockB) return inStockB - inStockA;
        const soldDiff = marketingService.getSoldDisplay(b) - marketingService.getSoldDisplay(a);
        if (soldDiff !== 0) return soldDiff;
      } else if (sortBy === 'newest') {
        if (inStockA !== inStockB) return inStockB - inStockA;
        const newestDiff = getCreatedTimestampMs(b) - getCreatedTimestampMs(a);
        if (newestDiff !== 0) return newestDiff;
        return compareCatalogOrder(a, b);
      }

      // Default 'popular' & tie-breakers: in-stock first -> higher stock -> newest created_at
      if (inStockA !== inStockB) {
        return inStockB - inStockA;
      }
      if (inStockA > 0) {
        const diff = stockB - stockA;
        if (diff !== 0) return diff;
      }
      const createdDiff = getCreatedTimestampMs(b) - getCreatedTimestampMs(a);
      if (createdDiff !== 0) return createdDiff;
      return compareCatalogOrder(a, b);
    });

  useEffect(() => {
    onFilteredCountChange?.(filtered.length);
  }, [filtered.length, onFilteredCountChange]);

  return (
    <div className="max-w-7xl mx-auto px-1 sm:px-3 py-2 sm:py-4 space-y-2.5 sm:space-y-3.5 animate-fade-in">
      {/* Slim Shopee-Style Store Header Banner (hidden when parent already renders store-catalog-hero) */}
      {!hideHeroBanner && (
      <div className="relative p-3 sm:p-4 rounded-xl bg-gradient-to-r from-[#ee4d2d] via-[#f55c38] to-[#ff7337] text-white shadow-xs overflow-hidden">
        <div className="absolute -top-12 -right-12 w-48 h-48 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-2 sm:gap-3">
          <div className="space-y-1 max-w-2xl min-w-0 w-full md:w-auto">
            {(() => {
              const legacyDefaultTitles = new Set([
                'cua hang code chiet khau',
                'cua hang code chiet khau toi 60%',
              ]);
              const legacyDefaultBadges = new Set([
                'goi nap & giftcode chiet khau chinh hang',
              ]);
              const cmsTitleRaw = String(cmsIntro?.title || '').trim();
              const cmsBadgeRaw = String(cmsIntro?.extraData?.badge || '').trim();
              const cmsDescRaw = String(cmsIntro?.content || '').trim();
              const isLegacyCmsTitle = legacyDefaultTitles.has(normalizeAsciiLower(cmsTitleRaw));
              const isLegacyCmsBadge = legacyDefaultBadges.has(normalizeAsciiLower(cmsBadgeRaw));
              const resolvedBadge = pickCmsLocaleOverride(language, !isLegacyCmsBadge ? cmsBadgeRaw : '', '') || t('store.badge');
              const resolvedTitle = pickCmsLocaleOverride(language, !isLegacyCmsTitle ? cmsTitleRaw : '', '') || t('store.headerTitle');
              const resolvedDesc = pickCmsLocaleOverride(language, !isLegacyCmsTitle ? cmsDescRaw : '', '') || t('store.headerDesc');
              return (
                <>
                  <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/20 text-white text-[11px] font-bold border border-white/30">
                    <ShoppingBag className="w-3 h-3" aria-hidden="true" />
                    <span>{resolvedBadge}</span>
                  </div>
                  <div className="flex items-center justify-between sm:justify-start gap-2 flex-wrap">
                    <h1 className="font-display font-extrabold text-base sm:text-xl md:text-2xl text-white tracking-tight flex items-center gap-1.5 min-w-0">
                      <ShoppingBag className="w-4 h-4 sm:hidden shrink-0" aria-hidden="true" />
                      <span className="truncate">{resolvedTitle}</span>
                    </h1>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#ffe97a] text-[#d0011b] text-[11px] font-extrabold shadow-2xs shrink-0">
                      {filtered.length === 1
                        ? t('mall.search.allProductsCount_singular')
                        : t('mall.search.allProductsCount_plural', { count: filtered.length })}
                    </span>
                  </div>
                  <p className="hidden sm:block text-xs text-orange-50/95 leading-relaxed line-clamp-1">
                    {resolvedDesc}
                  </p>
                </>
              );
            })()}
          </div>

          <div className="hidden md:flex items-center gap-2 bg-white/15 backdrop-blur-xs border border-white/25 px-3 py-1.5 rounded-xl min-w-0 shrink-0">
            <ShieldCheck className="w-4 h-4 text-[#ffe97a] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <span className="font-heading font-bold text-xs text-white block">
                {pickCmsLocaleOverride(language, cmsIntro?.extraData?.warrantyTitle, '') || t('store.warrantyTitle')}
              </span>
              <span className="text-[10px] text-orange-50/90 block">
                {pickCmsLocaleOverride(language, cmsIntro?.extraData?.warrantyDesc, '') || t('store.warrantyDesc')}
              </span>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* 2-Tier Clean Category Navigation (Row 1: Primary Industries; Row 2: Digital Package Sub-Chips) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl p-2 sm:p-2.5 space-y-1.5 shadow-2xs">
        <div className="relative w-full max-w-full overflow-hidden">
          <div
            data-testid="store-category-tabs"
            className="flex items-center gap-1.5 overflow-x-auto flex-nowrap scrollbar-none sm:flex-wrap w-full max-w-full"
          >
            {primaryIndustryTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid="store-category-tab"
                data-category-id={tab.id}
                aria-pressed={filterType === tab.id}
                onClick={() => setFilterType(tab.id)}
                className={`relative after:content-[''] after:absolute after:-inset-y-1.5 after:inset-x-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer active:scale-95 ${
                  filterType === tab.id
                    ? 'bg-[#ee4d2d] text-white shadow-2xs border border-[#ee4d2d]'
                    : 'bg-slate-50 dark:bg-slate-800 hover:bg-orange-50/70 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#ee4d2d]/60 hover:text-[#ee4d2d]'
                }`}
              >
                <span aria-hidden="true">{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>

        {showPackageSubTabs && (
          <div
            data-testid="store-package-sub-tabs"
            className="flex items-center gap-1.5 overflow-x-auto flex-nowrap scrollbar-none sm:flex-wrap pt-1.5 border-t border-slate-100 dark:border-slate-800/80 w-full max-w-full"
          >
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 shrink-0 mr-0.5">
              {t('store.packageSubFilterLabel')}:
            </span>
            {packageSubTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                data-testid="store-category-tab"
                data-category-id={tab.id}
                aria-pressed={filterType === tab.id}
                onClick={() => setFilterType(tab.id)}
                className={`relative after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 inline-flex items-center gap-1 px-2.5 py-1 min-h-[30px] rounded-full text-[11px] font-semibold transition-all shrink-0 cursor-pointer active:scale-95 ${
                  filterType === tab.id
                    ? 'bg-[#ee4d2d]/12 text-[#ee4d2d] border border-[#ee4d2d] font-bold'
                    : 'bg-slate-50 dark:bg-slate-800/80 hover:bg-orange-50/60 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#ee4d2d]/50 hover:text-[#ee4d2d]'
                }`}
              >
                <span aria-hidden="true">{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Shopee Sticky Sort Bar (Popular | Latest | Best Selling | Price ↑↓ + In Stock + Grid/List) */}
      <div
        data-testid="store-shopee-sort-bar"
        className="sticky top-[104px] sm:top-[86px] z-20 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-xs border border-slate-200/90 dark:border-slate-800 rounded-xl px-2 sm:px-3 py-1.5 flex items-center justify-between gap-2 shadow-2xs"
      >
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto flex-nowrap scrollbar-none flex-1 min-w-0">
          <span className="hidden lg:inline text-xs font-medium text-slate-600 dark:text-slate-400 shrink-0 mr-1">
            {t('store.sortLabel')}
          </span>

          <button
            type="button"
            data-testid="store-sort-popular"
            data-sort-mode="popular"
            aria-pressed={sortBy === 'popular'}
            onClick={() => setSortBy('popular')}
            className={`relative after:content-[''] after:absolute after:-inset-y-1.5 after:inset-x-0 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-md text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
              sortBy === 'popular'
                ? 'bg-[#ee4d2d] text-white shadow-2xs'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#ee4d2d] border border-slate-200/80 dark:border-slate-700'
            }`}
          >
            {t('store.sortPopular')}
          </button>

          <button
            type="button"
            data-testid="store-sort-newest"
            data-sort-mode="newest"
            aria-pressed={sortBy === 'newest'}
            onClick={() => setSortBy('newest')}
            className={`relative after:content-[''] after:absolute after:-inset-y-1.5 after:inset-x-0 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-md text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
              sortBy === 'newest'
                ? 'bg-[#ee4d2d] text-white shadow-2xs'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#ee4d2d] border border-slate-200/80 dark:border-slate-700'
            }`}
          >
            {t('store.sortNewest')}
          </button>

          <button
            type="button"
            data-testid="store-sort-bestselling"
            data-sort-mode="bestselling"
            aria-pressed={sortBy === 'bestselling'}
            onClick={() => setSortBy('bestselling')}
            className={`relative after:content-[''] after:absolute after:-inset-y-1.5 after:inset-x-0 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-md text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
              sortBy === 'bestselling'
                ? 'bg-[#ee4d2d] text-white shadow-2xs'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#ee4d2d] border border-slate-200/80 dark:border-slate-700'
            }`}
          >
            {t('store.sortBestSelling')}
          </button>

          <button
            type="button"
            data-testid="store-sort-price"
            data-sort-mode={sortBy === 'price_desc' ? 'price_desc' : 'price_asc'}
            aria-pressed={sortBy === 'price_asc' || sortBy === 'price_desc'}
            onClick={() =>
              setSortBy((prev) => (prev === 'price_asc' ? 'price_desc' : 'price_asc'))
            }
            title={
              sortBy === 'price_asc'
                ? t('store.sortPriceAsc')
                : sortBy === 'price_desc'
                ? t('store.sortPriceDesc')
                : t('store.sortPrice')
            }
            aria-label={
              sortBy === 'price_asc'
                ? t('store.sortPriceAsc')
                : sortBy === 'price_desc'
                ? t('store.sortPriceDesc')
                : t('store.sortPrice')
            }
            className={`relative after:content-[''] after:absolute after:-inset-y-1.5 after:inset-x-0 inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-md text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
              sortBy === 'price_asc' || sortBy === 'price_desc'
                ? 'bg-[#ee4d2d] text-white shadow-2xs'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#ee4d2d] border border-slate-200/80 dark:border-slate-700'
            }`}
          >
            <span className="sm:hidden">{t('store.sortPrice')}</span>
            <span className="hidden sm:inline">
              {sortBy === 'price_asc'
                ? t('store.sortPriceAsc')
                : sortBy === 'price_desc'
                ? t('store.sortPriceDesc')
                : t('store.sortPrice')}
            </span>
            {sortBy === 'price_asc' ? (
              <ArrowUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : sortBy === 'price_desc' ? (
              <ArrowDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ArrowUpDown className="w-3.5 h-3.5 shrink-0 opacity-70" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="store-filter-instock"
            aria-pressed={inStockOnly}
            onClick={() => setInStockOnly((prev) => !prev)}
            className={`relative after:content-[''] after:absolute after:-inset-y-1.5 after:inset-x-0 inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] rounded-md text-xs font-semibold transition-colors shrink-0 cursor-pointer ${
              inStockOnly
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-emerald-600 border border-slate-200/80 dark:border-slate-700'
            }`}
          >
            {inStockOnly && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            <span>{t('store.inStockOnly')}</span>
          </button>
        </div>

        {/* View Mode Toggle (Grid vs List) — gap-2 + min-w/h 36px + after:-inset-1 = 44x44px hit boxes with 0px overlap */}
        <div className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 p-1 rounded-lg shadow-2xs shrink-0">
          <button
            type="button"
            aria-pressed={viewMode === 'grid'}
            onClick={() => handleSetViewMode('grid')}
            className={`relative after:content-[''] after:absolute after:-inset-1 min-w-[36px] min-h-[36px] p-1.5 rounded-md transition-all cursor-pointer flex items-center justify-center ${
              viewMode === 'grid'
                ? 'bg-[#ee4d2d] text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#ee4d2d] hover:bg-orange-50 dark:hover:bg-slate-700'
            }`}
            title={t('store.gridView')}
            aria-label={t('store.gridView')}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'list'}
            onClick={() => handleSetViewMode('list')}
            className={`relative after:content-[''] after:absolute after:-inset-1 min-w-[36px] min-h-[36px] p-1.5 rounded-md transition-all cursor-pointer flex items-center justify-center ${
              viewMode === 'list'
                ? 'bg-[#ee4d2d] text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#ee4d2d] hover:bg-orange-50 dark:hover:bg-slate-700'
            }`}
            title={t('store.listView')}
            aria-label={t('store.listView')}
          >
            <List className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Active Search Keyword / Game Filter Chips (Dismissible, min-h-[36px]) */}
      {(effectiveSearchQuery || gameFilter !== 'all') && (
        <div className="flex items-center gap-2 flex-wrap">
          {effectiveSearchQuery && (
            <button
              type="button"
              data-testid="store-active-keyword-chip"
              onClick={handleClearActiveKeyword}
              aria-label={`${t('store.activeKeywordChip', { keyword: effectiveSearchQuery })} — ${t('common.close')}`}
              className="relative after:content-[''] after:absolute after:-inset-y-1 after:inset-x-0 inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full bg-orange-50 dark:bg-orange-500/15 text-[#ee4d2d] border border-[#ee4d2d]/40 hover:bg-[#ee4d2d] hover:text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <span className="truncate max-w-[240px]">
                {t('store.activeKeywordChip', { keyword: effectiveSearchQuery })}
              </span>
              <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}
          {gameFilter !== 'all' && (
            <button
              type="button"
              onClick={() => {
                setGameFilter('all');
                onClearGameFilter?.();
              }}
              className="relative after:content-[''] after:absolute after:-inset-y-1 after:inset-x-0 inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full text-xs font-bold transition-all shrink-0 cursor-pointer bg-[#d0011b] hover:bg-[#b50017] text-white shadow-2xs active:scale-95"
              title={t('store.allPackages')}
            >
              <span>#{gameFilter}</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {/* Empty State */}
      {filtered.length === 0 ? (
        <div className="py-14 text-center rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 my-4 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-orange-50 dark:bg-slate-800 border border-orange-200/70 dark:border-slate-700 flex items-center justify-center mx-auto mb-3 text-[#ee4d2d]">
            <Package className="w-7 h-7" aria-hidden="true" />
          </div>
          <h3 className="font-heading font-bold text-base sm:text-lg text-slate-900 dark:text-slate-100 mb-1">
            {t('store.noProducts')}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
            {t('store.noProductsDesc')}
          </p>
        </div>
      ) : viewMode === 'list' ? (
        /* MODE 2: LIST VIEW (Shopee Horizontal Rows) */
        <div className="flex flex-col gap-2.5">
          {filtered.map((product) => {
            const flashSale = eventSchedulerService.getScheduleForProduct(product.id);
            const isFlashSaleLive = flashSale?.status === 'LIVE';
            const isFlashSaleUpcoming = flashSale?.status === 'UPCOMING';
            const isProductEscalating = product.sale_mode === 'escalating';
            const isPhysical = (product as any).product_type === 'physical';
            const effectivePrice = isProductEscalating
              ? (product.escalating_current_price ?? product.escalating_base_price ?? product.current_price)
              : (isFlashSaleLive && flashSale.event.sale_price ? flashSale.event.sale_price : product.current_price);
            const effectiveDiscount = isProductEscalating
              ? 0
              : (isFlashSaleLive && flashSale.event.discount_percent ? flashSale.event.discount_percent : product.discount_percent);

            const packages = getProductPackages(product, language);
            const hasMultiplePackages = Array.isArray(packages) && packages.length > 1;
            const displayPrice = hasMultiplePackages ? getProductMinPrice(product) : effectivePrice;
            const rawCoverSrc = resolveProductCoverImage(product, '/package-placeholder.svg');
            const coverSrc = rawCoverSrc.includes('test-game.webp')
              ? (isPhysical ? PHYSICAL_DEFAULT_IMAGE_URL : '/package-placeholder.svg')
              : rawCoverSrc;
            const isPlaceholder = coverSrc.includes('package-placeholder.svg');

            const displayStock =
              product.stock_quantity <= 0
                ? 0
                : marketingService.getDisplayStock(product.id, product.stock_quantity);
            const displaySold = marketingService.getSoldDisplay(product);
            const localizedTitle = pickBilingualRecordField(language, product.title, (product as any).title_en);

            return (
              <article
                key={product.id}
                onClick={() => onSelectProduct({ ...product, current_price: effectivePrice, discount_percent: effectiveDiscount })}
                className="bg-white dark:bg-slate-900 hover:bg-orange-50/30 dark:hover:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#ee4d2d] shadow-xs hover:shadow-md p-2.5 sm:p-3 transition-all duration-200 flex items-center justify-between gap-2.5 sm:gap-3 cursor-pointer group relative overflow-hidden"
              >
                {/* Product Thumbnail */}
                <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-lg bg-slate-50 dark:bg-slate-800 overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                  <img
                    src={coverSrc}
                    alt={localizedTitle}
                    className={`w-full h-full transition-transform duration-300 ${isPlaceholder ? 'object-contain p-2' : 'object-cover group-hover:scale-105'}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (isPhysical && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                        target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                        return;
                      }
                      target.onerror = null;
                      target.className = 'w-full h-full object-contain p-2';
                      target.src = '/package-placeholder.svg';
                    }}
                  />
                  {(effectiveDiscount > 0 || isFlashSaleLive) && (
                    <div className={`absolute top-0 right-0 px-1 py-0.5 rounded-bl-xs text-[9px] font-extrabold leading-none ${isFlashSaleLive ? 'bg-[#d0011b] text-white' : 'bg-[#ffe97a] text-[#ee4d2d]'}`}>
                      -{effectiveDiscount}%
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  {(() => {
                    const listBrandCfg = dataService.getWebsiteBranding();
                    const listPresented = presentStorefrontProductCard(product as any, {
                      language,
                      currencyMode: listBrandCfg?.currencyMode,
                      coreUnitName: listBrandCfg?.coreUnitName,
                      formatCurrency,
                      effectivePrice: displayPrice,
                      effectiveOriginalPrice: product.original_price,
                      effectiveStock: displayStock,
                      hasMultiplePackages,
                      buttonBehavior: 'buy_now',
                      isFlashSaleLive,
                    });
                    return (
                  <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                    {listPresented.trustBadge && (
                      <span
                        data-testid="product-trust-badge"
                        data-trust-tone={listPresented.trustBadge.tone}
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-xs text-white shrink-0 leading-none ${
                          listPresented.trustBadge.tone === 'mall' ? 'bg-[#d0011b]' : 'bg-[#ee4d2d]'
                        }`}
                      >
                        {listPresented.trustBadge.label}
                      </span>
                    )}
                    {listPresented.promoBadge && (
                      <span
                        data-testid="product-promo-badge"
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-xs bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 shrink-0 leading-none"
                      >
                        {listPresented.promoBadge}
                      </span>
                    )}
                    {isPhysical ? (
                      <span
                        data-testid="product-fulfillment-tag"
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-xs bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-500/30 inline-flex items-center gap-0.5 max-w-full leading-none"
                      >
                        <Truck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{listPresented.fulfillmentBadge}</span>
                      </span>
                    ) : (
                      <span
                        data-testid="product-fulfillment-tag"
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-xs bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-500/30 inline-flex items-center gap-0.5 max-w-full leading-none"
                      >
                        <Zap className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{listPresented.fulfillmentBadge}</span>
                      </span>
                    )}
                    {product.game_name && (
                      <span
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded-xs bg-orange-50 dark:bg-orange-500/15 text-[#ee4d2d] border border-[#ee4d2d]/25 truncate max-w-[140px] sm:max-w-none leading-none"
                        title={getLocalizedSellerIndustryLabel(product.game_name, language, t)}
                      >
                        {getLocalizedSellerIndustryLabel(product.game_name, language, t)}
                      </span>
                    )}
                    <PaymentCountryBadge
                      displayCountry={(product as any).payment_display_country}
                      countries={(product as any).payment_countries}
                      gateways={(product as any).payment_active_gateways}
                      verified={Boolean((product as any).payment_country_verified)}
                      fulfillmentMode={(product as any).fulfillment_mode}
                      compact
                    />
                    {isFlashSaleUpcoming && flashSale && (
                      <EventCountdownBadge
                        targetDate={flashSale.event.start_time}
                        label={t('store.saleUpcoming')}
                        theme={flashSale.event.theme || 'fire'}
                        variant="pill"
                        onExpire={() => setProducts([...dataService.getStoreProducts()])}
                      />
                    )}
                    {isFlashSaleLive && flashSale && (
                      <EventCountdownBadge
                        targetDate={flashSale.event.end_time}
                        label={t('store.saleEnding')}
                        theme={flashSale.event.theme || 'fire'}
                        variant="pill"
                        onExpire={() => setProducts([...dataService.getStoreProducts()])}
                      />
                    )}
                  </div>
                    );
                  })()}
                  <h3 className="font-heading font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 group-hover:text-[#ee4d2d] transition-colors truncate">
                    {localizedTitle}
                  </h3>
                  <div className="flex items-center gap-2 text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 flex-wrap">
                    <span className="sm:hidden font-display font-extrabold text-xs text-[#ee4d2d] tabular-nums">
                      {hasMultiplePackages ? `${t('store.fromPrice')} ` : ''}
                      {formatProductPrice(displayPrice, product)}
                    </span>
                    <span className="sm:hidden" aria-hidden="true">•</span>
                    {displayStock <= 0 ? (
                      <span className="font-semibold text-rose-600 dark:text-rose-400">
                        {t('store.outOfStock')}
                      </span>
                    ) : (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {t('store.inStock')}
                      </span>
                    )}
                    {isGlobalSoldEnabled && product.show_sold_count !== false && (
                      <>
                        <span aria-hidden="true">•</span>
                        <span className="text-slate-600 dark:text-slate-400 hidden xs:inline">
                          {t('store.soldCount', { count: displaySold })}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Price & Action */}
                <div className="flex items-center gap-2 sm:gap-2.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <div className="hidden sm:block text-right">
                    <div className="font-display font-extrabold text-xs sm:text-sm md:text-base text-[#ee4d2d] flex items-center justify-end gap-1">
                      {hasMultiplePackages && <span className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">{t('store.fromPrice')}</span>}
                      <span>{formatProductPrice(displayPrice, product)}</span>
                    </div>
                    {hasMultiplePackages && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-xs bg-orange-50 dark:bg-orange-500/15 text-[#ee4d2d] border border-[#ee4d2d]/25 inline-block leading-none">
                        {packages.length === 1 ? t('store.packageCountSingular', { count: packages.length }) : t('store.packageCountPlural', { count: packages.length })}
                      </span>
                    )}
                    {product.original_price > effectivePrice && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 line-through font-mono hidden xs:block">
                        {formatProductPrice(product.original_price, product)}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleQuickToggleWishlist(product, e)}
                    className={`relative after:content-[''] after:absolute after:-inset-1 min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] p-2 rounded-lg border transition-all cursor-pointer flex items-center justify-center shrink-0 ${
                      wishlistIds.has(String(product.id))
                        ? 'bg-[#ee4d2d]/10 border-[#ee4d2d] text-[#ee4d2d]'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-orange-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-[#ee4d2d] border-slate-200 dark:border-slate-700'
                    }`}
                    title={wishlistIds.has(String(product.id)) ? t('wishlist.removeTooltip') : t('wishlist.addTooltip')}
                    aria-label={wishlistIds.has(String(product.id)) ? t('wishlist.removeTooltip') : t('wishlist.addTooltip')}
                  >
                    <Heart className={`w-4 h-4 ${wishlistIds.has(String(product.id)) ? 'fill-[#ee4d2d] text-[#ee4d2d]' : ''}`} aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    data-testid="store-card-add-to-cart-btn"
                    disabled={product.stock_quantity <= 0}
                    onClick={(e) => handleQuickAddToCart(product, e)}
                    className="relative after:content-[''] after:absolute after:-inset-1 min-w-[38px] min-h-[38px] sm:min-w-[40px] sm:min-h-[40px] px-2.5 py-2 rounded-lg border border-[#ee4d2d] bg-[#ee4d2d]/10 hover:bg-[#ee4d2d]/20 text-[#ee4d2d] font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                    title={t('productDetailModal.addToCartTitle')}
                    aria-label={t('productDetailModal.addToCart')}
                  >
                    <ShoppingCart className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    disabled={product.stock_quantity <= 0}
                    onClick={(e) => handleProductAction(product, e)}
                    className={`hidden sm:flex min-h-[42px] h-[42px] px-3 sm:px-4 py-2 rounded-lg font-bold text-xs shadow-xs transition-all items-center justify-center gap-1 shrink-0 ${
                      product.stock_quantity <= 0
                        ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 border border-slate-300 dark:border-slate-700 cursor-not-allowed'
                        : isFlashSaleLive
                        ? 'bg-gradient-to-r from-[#d0011b] to-[#ee4d2d] hover:opacity-95 text-white cursor-pointer active:scale-95'
                        : 'bg-[#ee4d2d] hover:bg-[#d73211] text-white cursor-pointer active:scale-95'
                    }`}
                  >
                    {product.stock_quantity <= 0 ? (
                      <span>{t('store.outOfStock')}</span>
                    ) : (
                      <>
                        <span>{hasMultiplePackages ? t('store.selectPackage') : (isFlashSaleLive ? t('store.huntSale') : t('store.buyNow'))}</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleShareProduct(product, e)}
                    className="min-w-[40px] min-h-[40px] p-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-orange-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 hover:text-[#ee4d2d] border border-slate-200 dark:border-slate-700 transition-all cursor-pointer active:scale-90 hidden sm:flex items-center justify-center"
                    title={t('store.shareProduct')}
                    aria-label={t('store.shareProduct')}
                  >
                    <Share2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* MODE 1: GRID VIEW (Shopee Standard 2 cols mobile ~180px wide -> 5 cols desktop) */
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 sm:gap-3">
          {filtered.map((product) => {
            const flashSale = eventSchedulerService.getScheduleForProduct(product.id);
            const isFlashSaleLive = flashSale?.status === 'LIVE';
            const isFlashSaleUpcoming = flashSale?.status === 'UPCOMING';
            const isProductEscalating = product.sale_mode === 'escalating';
            const isPhysical = (product as any).product_type === 'physical';
            const effectivePrice = isProductEscalating
              ? (product.escalating_current_price ?? product.escalating_base_price ?? product.current_price)
              : (isFlashSaleLive && flashSale.event.sale_price ? flashSale.event.sale_price : product.current_price);
            const effectiveDiscount = isProductEscalating
              ? 0
              : (isFlashSaleLive && flashSale.event.discount_percent ? flashSale.event.discount_percent : product.discount_percent);

            const packages = getProductPackages(product, language);
            const hasMultiplePackages = Array.isArray(packages) && packages.length > 1;
            const displayPrice = hasMultiplePackages ? getProductMinPrice(product) : effectivePrice;
            const rawCoverSrc = resolveProductCoverImage(product, '/package-placeholder.svg');
            const coverSrc = rawCoverSrc.includes('test-game.webp')
              ? (isPhysical ? PHYSICAL_DEFAULT_IMAGE_URL : '/package-placeholder.svg')
              : rawCoverSrc;
            const isPlaceholder = coverSrc.includes('package-placeholder.svg');
            const localizedTitle = pickBilingualRecordField(language, product.title, (product as any).title_en);
            const displayStock =
              product.stock_quantity <= 0
                ? 0
                : marketingService.getDisplayStock(product.id, product.stock_quantity);
            const displaySold = marketingService.getSoldDisplay(product);
            const brandCfg = dataService.getWebsiteBranding();
            const cardPresented = presentStorefrontProductCard(product as any, {
              language,
              currencyMode: brandCfg?.currencyMode,
              coreUnitName: brandCfg?.coreUnitName,
              formatCurrency,
              effectivePrice: displayPrice,
              effectiveOriginalPrice: product.original_price,
              effectiveStock: displayStock,
              hasMultiplePackages,
              buttonBehavior: 'buy_now',
              isFlashSaleLive,
            });
            const isWishlisted = wishlistIds.has(String(product.id));

            return (
              <article
                key={product.id}
                tabIndex={0}
                aria-label={localizedTitle}
                onClick={() => onSelectProduct({ ...product, current_price: effectivePrice, discount_percent: effectiveDiscount })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectProduct({ ...product, current_price: effectivePrice, discount_percent: effectiveDiscount });
                  }
                }}
                className="group h-full bg-white dark:bg-slate-900 rounded-sm border border-slate-200/90 dark:border-slate-800 hover:border-[#ee4d2d] focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-1 shadow-xs hover:shadow-[0_4px_16px_rgba(238,77,45,0.14)] hover:-translate-y-0.5 hover:z-10 transition-all duration-200 flex flex-col overflow-hidden cursor-pointer relative"
              >
                {/* Square 1:1 Shopee Thumbnail (Clean overlay: Trust/Promo top-left, Discount top-right, Wishlist Heart bottom-right; zero fulfillment badge overlap) */}
                <div className="relative aspect-square w-full overflow-hidden bg-slate-50 dark:bg-slate-800 shrink-0">
                  <img
                    src={coverSrc}
                    alt={localizedTitle}
                    className={`w-full h-full transition-transform duration-300 ${isPlaceholder ? 'object-contain p-4 bg-slate-50 dark:bg-slate-800' : 'object-cover group-hover:scale-105'}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const target = e.currentTarget;
                      if (isPhysical && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                        target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                        return;
                      }
                      target.onerror = null;
                      target.className = 'w-full h-full object-contain p-4 bg-slate-50 dark:bg-slate-800';
                      target.src = '/package-placeholder.svg';
                    }}
                  />

                  {/* Top-left Unified Trust Badge Ribbon + Distinct Custom Promo Pill */}
                  {(cardPresented.trustBadge || cardPresented.promoBadge) && (
                    <div className="absolute top-2 left-0 flex flex-col gap-1 items-start z-10">
                      {cardPresented.trustBadge && (
                        <span
                          data-testid="product-trust-badge"
                          data-trust-tone={cardPresented.trustBadge.tone}
                          className={`text-white text-[10px] leading-none font-bold px-1.5 py-1 rounded-r-xs shadow-xs ${
                            cardPresented.trustBadge.tone === 'mall' ? 'bg-[#d0011b]' : 'bg-[#ee4d2d]'
                          }`}
                        >
                          {cardPresented.trustBadge.label}
                        </span>
                      )}
                      {cardPresented.promoBadge && (
                        <span
                          data-testid="product-promo-badge"
                          className="bg-amber-100/95 dark:bg-amber-950/90 text-amber-900 dark:text-amber-200 border border-amber-400/70 border-l-0 text-[9px] leading-none font-semibold px-1.5 py-0.5 rounded-r-xs shadow-xs"
                        >
                          {cardPresented.promoBadge}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Top-right Discount Flag */}
                  {(effectiveDiscount > 0 || isFlashSaleLive) && (
                    <div className={`absolute top-0 right-0 px-1.5 py-1 rounded-bl-xs text-[11px] font-extrabold leading-none shadow-xs z-10 ${isFlashSaleLive ? 'bg-[#d0011b] text-white' : 'bg-[#ffe97a] text-[#ee4d2d]'}`}>
                      -{effectiveDiscount}%
                    </div>
                  )}

                  {/* Bottom-right Compact Wishlist Heart Button (>= 44x44px hit area via after:-inset-2) */}
                  <button
                    type="button"
                    onClick={(e) => handleQuickToggleWishlist(product, e)}
                    className={`absolute bottom-2 right-2 z-10 w-7 h-7 rounded-full after:content-[''] after:absolute after:-inset-2 flex items-center justify-center transition-colors cursor-pointer shadow-xs ${
                      isWishlisted
                        ? 'bg-[#ee4d2d] text-white'
                        : 'bg-black/50 hover:bg-[#ee4d2d] text-white backdrop-blur-2xs'
                    }`}
                    title={isWishlisted ? t('wishlist.removeTooltip') : t('wishlist.addTooltip')}
                    aria-label={isWishlisted ? t('wishlist.removeTooltip') : t('wishlist.addTooltip')}
                  >
                    <Heart className={`w-3.5 h-3.5 ${isWishlisted ? 'fill-white' : ''}`} aria-hidden="true" />
                  </button>
                </div>

                {/* Card Body */}
                <div className="p-2 sm:p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                  <div className="space-y-1">
                    <h3 className="font-medium text-xs text-slate-800 dark:text-slate-100 group-hover:text-[#ee4d2d] transition-colors line-clamp-2 min-h-[2.125rem] leading-snug">
                      {localizedTitle}
                    </h3>

                    {/* Clean Micro-Tag Row below 2-line title (Fulfillment + Escrow/Game/Sale tags) */}
                    <div className="flex items-center gap-1 flex-wrap">
                      {isPhysical ? (
                        <span
                          data-testid="product-fulfillment-tag"
                          className="text-[9px] leading-tight font-semibold px-1 py-0.5 rounded-xs bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-500/30 inline-flex items-center gap-0.5 max-w-full"
                        >
                          <Truck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{cardPresented.fulfillmentBadge}</span>
                        </span>
                      ) : (
                        <span
                          data-testid="product-fulfillment-tag"
                          className="text-[9px] leading-tight font-semibold px-1 py-0.5 rounded-xs bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-500/30 inline-flex items-center gap-0.5 max-w-full"
                        >
                          <Zap className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{cardPresented.fulfillmentBadge}</span>
                        </span>
                      )}
                      {product.game_name ? (
                        <span
                          className="text-[9px] leading-tight font-semibold px-1 py-0.5 rounded-xs bg-orange-50 dark:bg-orange-500/15 text-[#ee4d2d] border border-[#ee4d2d]/25 truncate max-w-full"
                          title={getLocalizedSellerIndustryLabel(product.game_name, language, t)}
                        >
                          {getLocalizedSellerIndustryLabel(product.game_name, language, t)}
                        </span>
                      ) : cardPresented.escrowShortBadge ? (
                        <span className="text-[9px] leading-tight font-medium px-1 py-0.5 rounded-xs bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-0.5 max-w-full">
                          <ShieldCheck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{cardPresented.escrowShortBadge}</span>
                        </span>
                      ) : null}
                      <PaymentCountryBadge
                        displayCountry={(product as any).payment_display_country}
                        countries={(product as any).payment_countries}
                        gateways={(product as any).payment_active_gateways}
                        verified={Boolean((product as any).payment_country_verified)}
                        fulfillmentMode={(product as any).fulfillment_mode}
                        compact
                      />
                      {isFlashSaleUpcoming && flashSale && (
                        <EventCountdownBadge
                          targetDate={flashSale.event.start_time}
                          label={t('store.sale')}
                          theme={flashSale.event.theme || 'fire'}
                          variant="pill"
                          onExpire={() => setProducts([...dataService.getStoreProducts()])}
                        />
                      )}
                      {isFlashSaleLive && flashSale && (
                        <EventCountdownBadge
                          targetDate={flashSale.event.end_time}
                          label={t('store.saleEnding')}
                          theme={flashSale.event.theme || 'fire'}
                          variant="pill"
                          onExpire={() => setProducts([...dataService.getStoreProducts()])}
                        />
                      )}
                    </div>
                  </div>

                  {/* Shopee Price + Sold/Stock + Round 34x34px Cart Button Row */}
                  <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex items-end justify-between gap-1.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-baseline gap-1 flex-wrap">
                        {hasMultiplePackages && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">{t('store.fromPrice')}</span>
                        )}
                        <span className="font-display font-bold text-sm sm:text-[15px] text-[#ee4d2d] leading-none tabular-nums">
                          {formatProductPrice(displayPrice, product)}
                        </span>
                        {!hasMultiplePackages && product.original_price > effectivePrice && (
                          <span className="text-[10px] text-slate-400 dark:text-slate-500 line-through font-mono leading-none tabular-nums">
                            {formatProductPrice(product.original_price, product)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {displayStock <= 0 ? (
                          <span className="font-semibold text-rose-600 dark:text-rose-400 truncate">
                            {t('store.outOfStock')}
                          </span>
                        ) : isGlobalSoldEnabled && product.show_sold_count !== false ? (
                          <span className="truncate">
                            {t('store.soldCount', { count: displaySold })}
                          </span>
                        ) : hasMultiplePackages ? (
                          <span className="font-semibold text-[#ee4d2d] truncate">
                            {packages.length === 1 ? t('store.packageCountSingular', { count: packages.length }) : t('store.packageCountPlural', { count: packages.length })}
                          </span>
                        ) : (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400 truncate">
                            {t('store.inStock')}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid="store-card-add-to-cart-btn"
                      disabled={product.stock_quantity <= 0}
                      onClick={(e) => handleQuickAddToCart(product, e)}
                      className="w-[34px] h-[34px] rounded-full relative after:content-[''] after:absolute after:-inset-1.5 border border-[#ee4d2d]/35 bg-[#ee4d2d]/10 hover:bg-[#ee4d2d] text-[#ee4d2d] hover:text-white transition-colors flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title={t('productDetailModal.addToCartTitle')}
                      aria-label={t('productDetailModal.addToCart')}
                    >
                      <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Slim Always-Rendered Shopee Footer Bar ("Find Similar") — mouse-clickable in CDP */}
                <button
                  type="button"
                  data-testid="store-card-find-similar-btn"
                  onClick={(e) => handleFindSimilar(product, e)}
                  className="flex items-center justify-center w-full bg-slate-50/90 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-[#ee4d2d] hover:text-white group-hover:bg-[#ee4d2d] group-hover:text-white focus-visible:bg-[#ee4d2d] focus-visible:text-white border-t border-slate-100 dark:border-slate-800 text-[10px] leading-4 font-medium py-1 px-2 text-center transition-colors duration-150 cursor-pointer shrink-0"
                >
                  <span className="truncate">{t('mall.products.findSimilar')}</span>
                </button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
