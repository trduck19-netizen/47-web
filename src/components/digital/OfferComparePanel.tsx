import React, { useEffect, useState } from 'react';
import { Store, ShieldCheck, Layers } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { fetchCatalogOffers, type ComparedOfferRow } from '../../services/digitalFeaturesService';

export interface OfferComparePanelProps {
  productId: string;
  variantKey?: string;
  currentSellerId?: string;
  onSelectOffer: (offer: ComparedOfferRow) => void;
}

export const OfferComparePanel: React.FC<OfferComparePanelProps> = ({
  productId,
  variantKey,
  currentSellerId,
  onSelectOffer,
}) => {
  const { t, language } = useLanguage();
  const [offers, setOffers] = useState<ComparedOfferRow[]>([]);
  const [uniqueStock, setUniqueStock] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    fetchCatalogOffers(productId, { variantKey }).then((res) => {
      if (!active) return;
      if (res.ok && res.comparison_ready && res.offers.length >= 2) {
        setOffers(res.offers);
        setUniqueStock(res.total_unique_stock);
        setReady(true);
      } else {
        setReady(false);
      }
    });
    return () => {
      active = false;
    };
  }, [productId, variantKey]);

  if (!ready || offers.length < 2) return null;

  return (
    <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            <span>{t('digitalFeatures.offerCompare.sectionTitle', { count: String(offers.length) })}</span>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t('digitalFeatures.offerCompare.priceBasisNote')}
          </p>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-background border border-border text-[10px] font-semibold text-foreground shrink-0">
          {t('digitalFeatures.offerCompare.uniqueStockBadge', { count: String(uniqueStock) })}
        </span>
      </div>

      <div className="rounded-lg border border-border bg-card overflow-x-auto">
        <table className="table-fixed w-full min-w-[440px] sm:min-w-0 border-collapse text-left text-xs">
          <thead className="bg-muted/50 border-b border-border text-[10px] uppercase text-muted-foreground">
            <tr>
              <th className="w-[30%] px-2.5 py-2 font-semibold">{t('digitalFeatures.offerCompare.colShop')}</th>
              <th className="w-[24%] px-2 py-2 font-semibold">{t('digitalFeatures.offerCompare.colDelivery')}</th>
              <th className="w-[14%] px-2 py-2 font-semibold">{t('digitalFeatures.offerCompare.colStock')}</th>
              <th className="w-[16%] px-2 py-2 font-semibold text-right">{t('digitalFeatures.offerCompare.colPrice')}</th>
              <th className="w-[16%] px-2.5 py-2 font-semibold text-right">{t('digitalFeatures.offerCompare.colSelect')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {offers.map((offer) => {
              const isCurrent = offer.product_id === productId && (!currentSellerId || offer.seller_id === currentSellerId);
              return (
                <tr key={offer.offer_id} className="hover:bg-muted/30">
                  <td className="px-2.5 py-2">
                    <div className="flex items-center gap-1 min-w-0">
                      <Store className="w-3 h-3 text-muted-foreground shrink-0" />
                      <span className="font-semibold text-foreground truncate" title={offer.seller_name}>
                        {offer.seller_name}
                      </span>
                      {offer.seller_verified && (
                        <ShieldCheck
                          className="w-3 h-3 text-emerald-500 shrink-0"
                          aria-label={t('digitalFeatures.offerCompare.verifiedBadge')}
                        />
                      )}
                    </div>
                    {offer.is_reseller_mirror && (
                      <span className="inline-block mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                        {t('digitalFeatures.offerCompare.mirrorTag')}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-[11px] text-muted-foreground">
                    <div className="truncate">
                      {offer.delivery_mode === 'INVENTORY'
                        ? t('digitalFeatures.offerCompare.deliveryInventory')
                        : t('digitalFeatures.offerCompare.deliveryManual')}
                    </div>
                    <div className="text-[10px] truncate">
                      {t('digitalFeatures.offerCompare.warrantyHours', { hours: String(offer.warranty_hours) })}
                      {offer.duration_days
                        ? ` • ${t('digitalFeatures.offerCompare.durationDays', { days: String(offer.duration_days) })}`
                        : ''}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-[11px]">
                    {offer.available_stock > 0 ? (
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {t('digitalFeatures.offerCompare.inStock', { count: String(offer.available_stock) })}
                      </span>
                    ) : (
                      <span className="text-rose-500">{t('digitalFeatures.offerCompare.outOfStock')}</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-foreground">
                    {offer.price_core.toLocaleString(getStorefrontLocaleTag(language))}
                  </td>
                  <td className="px-2.5 py-2 text-right">
                    {isCurrent ? (
                      <span className="inline-block px-2 py-1 rounded bg-muted text-[10px] font-semibold text-muted-foreground">
                        {t('digitalFeatures.offerCompare.currentListing')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={offer.available_stock <= 0}
                        onClick={() => onSelectOffer(offer)}
                        className="px-2 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-40 text-white text-[10px] font-semibold"
                      >
                        {t('digitalFeatures.offerCompare.selectShopBtn')}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
