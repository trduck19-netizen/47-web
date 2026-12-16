import React from 'react';
import { ExternalLink, MapPin, ShieldCheck, ShoppingCart, Star, Truck, Zap } from 'lucide-react';
import type { UniversalProduct } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { PHYSICAL_DEFAULT_IMAGE_URL, resolveProductCoverImage } from '../utils/safeImageUrl';
import { presentStorefrontProductCard } from '../utils/productCardPresenter';
import { dataService } from '../services/dataService';
import {
  getExternalOutboundPath,
  getExternalPlatformMeta,
  isExternalLinkProduct,
} from '../utils/externalLinkClassifier';
import { PaymentCountryBadge } from './common/PaymentCountryBadge';

interface ProductCardProps {
  product: UniversalProduct;
  onSelect: (p: UniversalProduct) => void;
  onQuickBuy: (p: UniversalProduct) => void;
  onFindSimilar?: (p: UniversalProduct) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onSelect,
  onQuickBuy,
  onFindSimilar,
}) => {
  const { formatCurrency, t, language } = useLanguage();
  const brand = dataService.getWebsiteBranding();
  const presented = presentStorefrontProductCard(product as any, {
    language,
    currencyMode: brand?.currencyMode,
    coreUnitName: brand?.coreUnitName,
    formatCurrency,
    buttonBehavior: 'buy_now',
  });
  const isPhysical = presented.isPhysical;
  const isExternal = presented.isExternalLink || isExternalLinkProduct(product);
  const extPlatformCode = String((product as any).external_platform || 'OTHER_EXTERNAL').toUpperCase();
  const extDomain = String((product as any).external_domain || '').trim();
  const extPlatformMeta = getExternalPlatformMeta(extPlatformCode);
  const extPlatformLabel = extPlatformMeta?.label || t('externalLink.otherExternalLabel');
  const isOutOfStock = isExternal ? false : presented.isOutOfStock;
  const shipOrigin = (product as any).warehouse_address || (product as any).origin || t('shopeePhysical.warehouseDefault');
  const rawCoverSrc = resolveProductCoverImage(product, '/package-placeholder.svg');
  const coverSrc = rawCoverSrc.includes('test-game.webp') ? '/package-placeholder.svg' : rawCoverSrc;
  const isPlaceholder = coverSrc.includes('package-placeholder.svg');

  return (
    <article
      onClick={() => onSelect(product)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(product);
        }
      }}
      tabIndex={0}
      aria-label={product.title}
      className="group h-full bg-white dark:bg-slate-900 rounded-sm border border-slate-200/90 dark:border-slate-800 hover:border-[#ee4d2d] focus-visible:outline-2 focus-visible:outline-[#ee4d2d] focus-visible:outline-offset-1 shadow-xs hover:shadow-[0_4px_16px_rgba(238,77,45,0.14)] hover:-translate-y-0.5 hover:z-10 transition-all duration-200 flex flex-col overflow-hidden cursor-pointer relative"
    >
      {/* Square 1:1 Product Image (Shopee Standard — clean overlay, zero bottom fulfillment strip collision) */}
      <div className="relative aspect-square w-full overflow-hidden bg-slate-50 dark:bg-slate-800 shrink-0">
        <img
          src={coverSrc}
          alt={product.title}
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
          className={`w-full h-full transition-transform duration-300 ${
            isPlaceholder ? 'object-contain p-4 bg-slate-50 dark:bg-slate-800' : 'object-cover group-hover:scale-105'
          }`}
        />

        {/* Top-left Unified Trust Badge Ribbon + Distinct Custom Promo Pill */}
        {(presented.trustBadge || presented.promoBadge) && (
          <div className="absolute top-2 left-0 flex flex-col gap-1 items-start z-10">
            {presented.trustBadge && (
              <span
                data-testid="product-trust-badge"
                data-trust-tone={presented.trustBadge.tone}
                className={`text-white text-[10px] leading-none font-bold px-1.5 py-1 rounded-r-xs shadow-xs tracking-tight ${
                  presented.trustBadge.tone === 'mall' ? 'bg-[#d0011b]' : 'bg-[#ee4d2d]'
                }`}
              >
                {presented.trustBadge.label}
              </span>
            )}
            {presented.promoBadge && (
              <span
                data-testid="product-promo-badge"
                className="bg-amber-100/95 dark:bg-amber-950/90 text-amber-900 dark:text-amber-200 border border-amber-400/70 border-l-0 text-[9px] leading-none font-semibold px-1.5 py-0.5 rounded-r-xs shadow-xs tracking-tight"
              >
                {presented.promoBadge}
              </span>
            )}
          </div>
        )}

        {/* Top-right Shopee Yellow Discount Flag */}
        {presented.discountPercent > 0 && (
          <div className="absolute top-0 right-0 bg-[#ffe97a] text-[#ee4d2d] font-extrabold text-[11px] leading-tight px-1.5 py-1 rounded-bl-xs shadow-xs z-10 text-center">
            -{presented.discountPercent}%
          </div>
        )}
      </div>

      {/* Info Body */}
      <div className="p-2 sm:p-2.5 flex-1 flex flex-col justify-between gap-1.5">
        <div className="space-y-1">
          <h3 className="font-medium text-slate-800 dark:text-slate-100 text-xs leading-snug line-clamp-2 min-h-[2.125rem] group-hover:text-[#ee4d2d] transition-colors">
            {product.title}
          </h3>

          {/* Clean Micro-Tag Row below 2-line title (Fulfillment + Escrow/Guarantee) */}
          <div className="flex items-center gap-1 flex-wrap">
            {isExternal ? (
              <span
                data-testid="product-fulfillment-tag"
                className={`text-[9px] leading-tight font-semibold border px-1 py-0.5 rounded-xs inline-flex items-center gap-0.5 max-w-full ${extPlatformMeta?.badgeClass || 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200/80 dark:border-emerald-500/30'}`}
              >
                <ExternalLink className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{extPlatformLabel}</span>
              </span>
            ) : isPhysical ? (
              <span
                data-testid="product-fulfillment-tag"
                className="text-[9px] leading-tight font-semibold bg-teal-50 dark:bg-teal-500/15 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-500/30 px-1 py-0.5 rounded-xs inline-flex items-center gap-0.5 max-w-full"
              >
                <Truck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{presented.fulfillmentBadge}</span>
              </span>
            ) : (
              <span
                data-testid="product-fulfillment-tag"
                className="text-[9px] leading-tight font-semibold bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-500/30 px-1 py-0.5 rounded-xs inline-flex items-center gap-0.5 max-w-full"
              >
                <Zap className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{presented.fulfillmentBadge}</span>
              </span>
            )}
            {isExternal && extDomain ? (
              <span className="text-[9px] leading-tight font-mono text-slate-500 dark:text-slate-400 px-1 py-0.5 rounded-xs truncate max-w-full">
                ↗ {extDomain}
              </span>
            ) : presented.escrowShortBadge ? (
              <span className="text-[9px] leading-tight font-medium bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-1 py-0.5 rounded-xs inline-flex items-center gap-0.5 max-w-full">
                <ShieldCheck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{presented.escrowShortBadge}</span>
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
          </div>
        </div>

        {/* Price + Sold/Rating + Round Shopee Cart Action Row */}
        <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1">
          <div className="flex items-end justify-between gap-1.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-baseline gap-1 flex-wrap">
                <span className="text-[#ee4d2d] font-bold text-sm sm:text-[15px] leading-none tabular-nums">
                  {presented.formattedCurrentPrice}
                </span>
                {presented.formattedOriginalPrice && (
                  <span className="text-slate-400 dark:text-slate-500 text-[10px] line-through leading-none tabular-nums">
                    {presented.formattedOriginalPrice}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-0.5 text-amber-500 font-semibold shrink-0">
                  <Star className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                  <span className="text-slate-700 dark:text-slate-300">{product.rating_avg.toFixed(1)}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate">
                  {isExternal
                    ? extDomain || extPlatformLabel
                    : isOutOfStock
                      ? t('shopeePhysical.outOfStock')
                      : `${t('shopeePhysical.soldPrefix')} ${product.sold_count}`}
                </span>
              </div>
            </div>

            {isExternal ? (
              extPlatformCode === 'OTHER_EXTERNAL' ? (
                <button
                  type="button"
                  data-testid="store-card-external-link-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(product);
                  }}
                  title={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                  aria-label={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                  className="w-[34px] h-[34px] rounded-full relative after:content-[''] after:absolute after:-inset-1.5 flex items-center justify-center shrink-0 transition-colors bg-[#ee4d2d]/10 hover:bg-[#ee4d2d] text-[#ee4d2d] hover:text-white border border-[#ee4d2d]/35 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : (
                <a
                  href={getExternalOutboundPath(product.id)}
                  target="_blank"
                  rel="noopener noreferrer nofollow sponsored"
                  data-testid="store-card-external-link-btn"
                  onClick={(e) => e.stopPropagation()}
                  title={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                  aria-label={t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}
                  className="w-[34px] h-[34px] rounded-full relative after:content-[''] after:absolute after:-inset-1.5 flex items-center justify-center shrink-0 transition-colors bg-[#ee4d2d]/10 hover:bg-[#ee4d2d] text-[#ee4d2d] hover:text-white border border-[#ee4d2d]/35"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )
            ) : (
              <button
                type="button"
                data-testid="store-card-add-to-cart-btn"
                disabled={isOutOfStock}
                onClick={(e) => {
                  e.stopPropagation();
                  onQuickBuy(product);
                }}
                title={isOutOfStock ? t('shopeePhysical.outOfStock') : t('productDetailModal.addToCartTitle')}
                aria-label={isOutOfStock ? t('shopeePhysical.outOfStock') : t('productDetailModal.addToCart')}
                className={`w-[34px] h-[34px] rounded-full relative after:content-[''] after:absolute after:-inset-1.5 flex items-center justify-center shrink-0 transition-colors ${
                  isOutOfStock
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
                    : 'bg-[#ee4d2d]/10 hover:bg-[#ee4d2d] text-[#ee4d2d] hover:text-white border border-[#ee4d2d]/35 cursor-pointer'
                }`}
              >
                <ShoppingCart className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {isPhysical && (
            <div className="flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 truncate">
              <MapPin className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{shipOrigin}</span>
            </div>
          )}
        </div>
      </div>

      {/* Slim Always-Rendered Shopee Footer Bar ("Tìm sản phẩm tương tự" / "Find Similar") */}
      <button
        type="button"
        data-testid="store-card-find-similar-btn"
        onClick={(e) => {
          e.stopPropagation();
          if (onFindSimilar) onFindSimilar(product);
          else onSelect(product);
        }}
        className="flex items-center justify-center w-full bg-slate-50/90 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-[#ee4d2d] hover:text-white group-hover:bg-[#ee4d2d] group-hover:text-white focus-visible:bg-[#ee4d2d] focus-visible:text-white border-t border-slate-100 dark:border-slate-800 text-[10px] leading-4 font-medium py-1 px-2 text-center transition-colors duration-150 cursor-pointer shrink-0"
      >
        <span className="truncate">{t('mall.products.findSimilar')}</span>
      </button>
    </article>
  );
};
