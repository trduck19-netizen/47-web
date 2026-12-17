import React, { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import type { StoreProduct } from '../../types/game';
import { findSimilarProducts } from '../../utils/similarProducts';
import { PHYSICAL_DEFAULT_IMAGE_URL, resolveProductCoverImage } from '../../utils/safeImageUrl';

export interface ProductRelatedGridProps {
  sourceProduct: StoreProduct | null | undefined;
  catalog: StoreProduct[];
  formatPriceVal: (amount: number) => string;
  onSelectProduct: (product: StoreProduct) => void;
  t: (key: string, params?: Record<string, any>) => string;
}

export const ProductRelatedGrid: React.FC<ProductRelatedGridProps> = ({
  sourceProduct,
  catalog,
  formatPriceVal,
  onSelectProduct,
  t,
}) => {
  const similarResult = useMemo(
    () => findSimilarProducts(sourceProduct, catalog, 6),
    [sourceProduct, catalog]
  );

  if (similarResult.items.length === 0) {
    return null;
  }

  return (
    <section
      data-testid="product-related-grid"
      className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-heading font-bold text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
          <span>{t('sfModulesExt.psRelatedProductsTitle')}</span>
        </h3>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        {similarResult.items.map(({ product: item }) => {
          const isPhys = String((item as any).product_type || '').toLowerCase() === 'physical';
          const imgUrl = resolveProductCoverImage(
            item,
            isPhys ? PHYSICAL_DEFAULT_IMAGE_URL : '/package-placeholder.svg'
          );
          const itemPrice = Number(item.current_price ?? (item as any).price_core ?? 0);
          const itemStock = Number(item.stock_quantity ?? 0);
          const isExternal = String((item as any).fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK';
          const outOfStock = !isExternal && itemStock <= 0;

          return (
            <button
              key={item.id}
              type="button"
              data-testid="product-related-card"
              onClick={() => onSelectProduct(item)}
              className="group text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#ee4d2d]/60 hover:shadow-md transition-all overflow-hidden flex flex-col cursor-pointer"
            >
              <div className="aspect-square w-full bg-slate-50 dark:bg-slate-800 overflow-hidden relative">
                <img
                  src={imgUrl}
                  alt={item.title}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className={`w-full h-full transition-transform duration-300 ${
                    imgUrl.includes('package-placeholder.svg')
                      ? 'object-contain p-4'
                      : 'object-cover group-hover:scale-105'
                  }`}
                  onError={(e) => {
                    const target = e.currentTarget;
                    target.onerror = null;
                    target.className = 'w-full h-full object-contain p-4';
                    target.src = '/package-placeholder.svg';
                  }}
                />
                {outOfStock && (
                  <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-rose-600/90 text-white text-[10px] font-bold">
                    {t('productDetailModal.outOfStockShort')}
                  </span>
                )}
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                  {item.title}
                </span>
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono font-extrabold text-xs text-[#ee4d2d] truncate">
                    {formatPriceVal(itemPrice)}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
