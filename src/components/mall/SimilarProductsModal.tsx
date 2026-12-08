import React, { useEffect, useMemo, useState } from 'react';
import { X, Sparkles, ShoppingCart, ChevronRight, Package, Store, ArrowRight } from 'lucide-react';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';
import { useLanguage } from '../../context/LanguageContext';
import type { StoreProduct } from '../../types/game';
import { dataService } from '../../services/dataService';
import { templateService } from '../../services/templateService';
import { cartService } from '../../services/cartService';
import { applyImageFallback, resolveProductCoverImage, PHYSICAL_DEFAULT_IMAGE_URL } from '../../utils/safeImageUrl';
import { getProductPackages, groupStoreProductsByGame } from '../../utils/productPackageUtils';
import { getActiveBrandIdentity } from '../../utils/brandRuntime';
import { fetchShopRiskBatches, getCachedShopRisk } from '../../hooks/useShopRiskCheck';
import { findSimilarProducts, type SimilarMatchReason } from '../../utils/similarProducts';

export {
  findSimilarProducts,
  type SimilarMatchReason,
  type SimilarProductCandidate,
  type FindSimilarProductsResult,
} from '../../utils/similarProducts';

export interface SimilarProductsModalProps {
  sourceProduct: StoreProduct | null;
  catalogProducts?: StoreProduct[];
  onClose: () => void;
  onSelectProduct: (product: StoreProduct) => void;
  onExploreCategory?: (product: StoreProduct) => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const SimilarProductsModal: React.FC<SimilarProductsModalProps> = ({
  sourceProduct,
  catalogProducts,
  onClose,
  onSelectProduct,
  onExploreCategory,
  onShowToast,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const [addingId, setAddingId] = useState<string | null>(null);
  const [catalogVersion, setCatalogVersion] = useState(0);

  useEffect(() => {
    if (!sourceProduct || typeof window === 'undefined') return;
    const bump = () => setCatalogVersion((v) => v + 1);
    window.addEventListener('pine_store_products_updated', bump);
    const unsubData = typeof dataService.subscribe === 'function' ? dataService.subscribe(bump) : undefined;
    const unsubTpl = typeof templateService.subscribe === 'function' ? templateService.subscribe(bump) : undefined;
    return () => {
      window.removeEventListener('pine_store_products_updated', bump);
      if (typeof unsubData === 'function') unsubData();
      if (typeof unsubTpl === 'function') unsubTpl();
    };
  }, [sourceProduct]);

  const resolvedCatalog = useMemo<StoreProduct[]>(() => {
    if (Array.isArray(catalogProducts) && catalogProducts.length > 0) {
      return catalogProducts;
    }
    try {
      const raw = dataService.getStoreProducts().map((p) => templateService.resolveStoreProduct(p));
      return groupStoreProductsByGame(raw, language);
    } catch {
      return [];
    }
  }, [catalogProducts, sourceProduct, language, catalogVersion]);

  const { items, directMatchCount, hasFallbackSuggestions } = useMemo(
    () => findSimilarProducts(sourceProduct, resolvedCatalog, 8),
    [sourceProduct, resolvedCatalog]
  );

  const getReasonBadgeLabel = (reason: SimilarMatchReason): string => {
    switch (reason) {
      case 'same_game':
        return t('mall.similarProducts.reasonSameGame');
      case 'same_category':
        return t('mall.similarProducts.reasonSameCategory');
      case 'same_type':
        return t('mall.similarProducts.reasonSameType');
      default:
        return t('mall.similarProducts.reasonRelatedCatalog');
    }
  };

  const handleQuickAdd = async (prod: StoreProduct, e: React.MouseEvent) => {
    e.stopPropagation();
    const pkgs = getProductPackages(prod, language);
    if (pkgs.length > 1) {
      onClose();
      onSelectProduct(prod);
      return;
    }
    if ((prod.stock_quantity ?? 0) <= 0) {
      onShowToast?.(t('store.outOfStock'), '', 'info');
      return;
    }
    setAddingId(prod.id);
    try {
      const defaultBrand = getActiveBrandIdentity().brandName;
      const sellerName = (prod as any).store_name || (prod as any).seller_name || (prod as any).brand || defaultBrand;
      const realSellerId = String((prod as any).seller_id || (prod as any).sellerId || '').trim();
      if (realSellerId && realSellerId !== 'admin_store') {
        try {
          const cached = getCachedShopRisk(realSellerId);
          const riskData =
            cached ??
            (await fetchShopRiskBatches({
              sellerKey: realSellerId,
              signal: typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(6000) : undefined,
            }));
          const risk = riskData?.risks?.[realSellerId];
          if (risk && (risk.hard_blocked || risk.risk_tier === 'BLOCKED')) {
            onShowToast?.(t('shopRisk.blockedTitle', { shop: sellerName }), t('shopRisk.blockedGenericDesc'), 'error');
            return;
          }
          if (risk && risk.risk_tier === 'HIGH') {
            onClose();
            onSelectProduct(prod);
            return;
          }
        } catch {}
      }
      const isPhysical = (prod as any).product_type === 'physical';
      const res = await cartService.addToCartDurable({
        productId: prod.id,
        productName: prod.title,
        priceCore: Number(prod.current_price || 0),
        sellerId: realSellerId || 'admin_store',
        sellerName,
        sellerSlug: (prod as any).seller_slug || (sellerName ? sellerName.toLowerCase().replace(/\s+/g, '-') : 'universal-mall'),
        gameSlug: prod.game_slug,
        gameName: prod.game_name || (prod as any).brand,
        coverUrl: resolveProductCoverImage(prod, ''),
        quantity: 1,
        productType: isPhysical ? 'physical' : 'digital',
      });
      if (res.success && res.committed) {
        onShowToast?.(t('mall.toasts.addedToCart', { title: prod.title }), '', 'success');
      } else if (res.storageError || res.code === 'STORAGE_ERROR') {
        onShowToast?.(t('cart.storageSaveFailedToast'), '', 'error');
      } else if (res.alreadyInCart || res.code === 'ALREADY_IN_CART') {
        onShowToast?.(t('cart.toasts.alreadyInCart', { name: res.displayName || prod.title }), '', 'info');
      } else if (res.code === 'INVALID_PRODUCT') {
        onShowToast?.(t('cart.toasts.invalidProduct'), '', 'info');
      } else {
        onShowToast?.(res.message || t('store.outOfStock'), '', 'info');
      }
    } finally {
      setAddingId(null);
    }
  };

  if (!sourceProduct) return null;

  const sourceCover = resolveProductCoverImage(sourceProduct, PHYSICAL_DEFAULT_IMAGE_URL);

  return (
    <AccessibleModalShell
      isOpen={Boolean(sourceProduct)}
      onClose={onClose}
      labelledBy="similar-products-modal-title"
      backdropTone="default"
      containerClassName="items-stretch justify-end p-0"
      panelClassName="w-full max-w-lg h-[100dvh] max-h-[100dvh] flex flex-col bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-l border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
    >
      <div data-testid="similar-products-modal" className="flex flex-col h-full min-h-0">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#ee4d2d]/10 text-[#ee4d2d] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="similar-products-modal-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate"
              >
                {t('mall.similarProducts.title')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t('mall.similarProducts.subtitleCount', { count: items.length })}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="similar-products-close-btn"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Source product reference strip */}
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3 shrink-0">
          <img
            src={sourceCover}
            alt={sourceProduct.title}
            className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
            onError={(e) => applyImageFallback(e.currentTarget, '/package-placeholder.svg')}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {t('mall.similarProducts.basedOnLabel')}
            </div>
            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
              {sourceProduct.title}
            </div>
            <div className="text-xs font-extrabold text-[#ee4d2d]">
              {formatCurrency(Number(sourceProduct.current_price || 0))}
            </div>
          </div>
        </div>

        {/* Body list */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {items.length === 0 ? (
            <div
              data-testid="similar-products-empty"
              className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/40 p-6 text-center space-y-2"
            >
              <Package className="w-8 h-8 mx-auto text-slate-400" aria-hidden="true" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {t('mall.similarProducts.emptyTitle')}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {t('mall.similarProducts.emptyDesc')}
              </p>
            </div>
          ) : (
            <>
              {hasFallbackSuggestions && directMatchCount > 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/70 dark:border-orange-800/40 rounded-lg px-3 py-1.5">
                  {t('mall.similarProducts.fallbackNotice')}
                </p>
              )}
              <div className="space-y-2.5">
                {items.map(({ product, reason }) => {
                  const cover = resolveProductCoverImage(product, PHYSICAL_DEFAULT_IMAGE_URL);
                  const isOutOfStock = Number(product.stock_quantity ?? 0) <= 0;
                  const hasVariants = getProductPackages(product, language).length > 1;
                  const sellerLabel =
                    (product as any).store_name || (product as any).seller_name || (product as any).brand || product.game_name || '';

                  return (
                    <article
                      key={product.id}
                      data-testid="similar-product-card"
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#ee4d2d]/60 transition-colors p-3 flex items-start gap-3 shadow-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectProduct(product);
                        }}
                        className="w-16 h-16 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0 cursor-pointer"
                      >
                        <img
                          src={cover}
                          alt={product.title}
                          className="w-full h-full object-cover"
                          loading="lazy"
                          decoding="async"
                          onError={(e) => applyImageFallback(e.currentTarget, '/package-placeholder.svg')}
                        />
                      </button>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-500/15 text-[#ee4d2d] dark:text-orange-300 text-[10px] font-bold">
                            {getReasonBadgeLabel(reason)}
                          </span>
                          {isOutOfStock && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-semibold">
                              {t('mall.products.outOfStock')}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectProduct(product);
                          }}
                          className="block text-left text-xs sm:text-sm font-bold text-slate-900 dark:text-white hover:text-[#ee4d2d] line-clamp-2 cursor-pointer"
                        >
                          {product.title}
                        </button>

                        {sellerLabel && (
                          <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            <Store className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="truncate">{sellerLabel}</span>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <div className="text-sm font-extrabold text-[#ee4d2d]">
                            {formatCurrency(Number(product.current_price || 0))}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onSelectProduct(product);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#ee4d2d] text-slate-700 dark:text-slate-200 hover:text-[#ee4d2d] text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              <span>{t('mall.similarProducts.viewDetailBtn')}</span>
                              <ChevronRight className="w-3 h-3" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={isOutOfStock || addingId === product.id}
                              onClick={(e) => handleQuickAdd(product, e)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                                isOutOfStock
                                  ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                                  : 'bg-[#ee4d2d] hover:bg-[#d73211] text-white cursor-pointer'
                              }`}
                            >
                              <ShoppingCart className="w-3 h-3" aria-hidden="true" />
                              <span>{hasVariants ? t('mall.products.selectVariant') : t('mall.similarProducts.quickAddBtn')}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer CTA */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {t('common.close')}
          </button>
          {onExploreCategory && (
            <button
              type="button"
              data-testid="similar-products-explore-all-btn"
              onClick={() => {
                onClose();
                onExploreCategory(sourceProduct);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <span>{t('mall.similarProducts.exploreAllBtn')}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </AccessibleModalShell>
  );
};
