import React, { useEffect } from 'react';
import { ExternalLink, Sparkles, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import { formatCurrency } from '../../utils/formatUtils';
import {
  trackSponsoredEventClient,
  type PublicSponsoredSlot,
} from '../../services/sponsoredService';
import type { ExternalSponsoredTarget } from './ExternalSponsoredLeaveDialog';

interface SponsoredSlotCardProps {
  slot: PublicSponsoredSlot;
  isDark: boolean;
  onSelectProductById?: (productId: string) => void;
  onOpenStoreSlug?: (slug: string) => void;
  onOpenExternalTarget: (target: ExternalSponsoredTarget) => void;
}

export const SponsoredSlotCard: React.FC<SponsoredSlotCardProps> = ({
  slot,
  isDark,
  onSelectProductById,
  onOpenStoreSlug,
  onOpenExternalTarget,
}) => {
  const { t, language } = useLanguage();

  useEffect(() => {
    trackSponsoredEventClient(slot.campaign_id, 'impression');
  }, [slot.campaign_id]);

  const isExternal = slot.advertiser_type === 'EXTERNAL_PARTNER';
  const title = isExternal
    ? pickBilingualRecordField(language, slot.ext_title_vi, slot.ext_title_en)
    : slot.product_title || slot.seller_name || slot.ext_title_vi;

  const desc = isExternal
    ? pickBilingualRecordField(language, slot.ext_desc_vi, slot.ext_desc_en)
    : slot.seller_name || '';

  const imgUrl = isExternal
    ? slot.ext_image_url || '/package-placeholder.svg'
    : slot.product_image_url || slot.seller_avatar_url || '/package-placeholder.svg';

  const price = !isExternal && slot.product_price !== null ? slot.product_price : null;
  const origPrice =
    !isExternal && slot.product_original_price !== null ? slot.product_original_price : null;
  const discountPct =
    price !== null && origPrice !== null && origPrice > price
      ? Math.round(((origPrice - price) / origPrice) * 100)
      : 0;

  const handleClick = () => {
    trackSponsoredEventClient(slot.campaign_id, 'click', {
      sellerId: slot.seller_id,
      productId: slot.product_id,
      advertiserType: slot.advertiser_type,
    });
    if (isExternal) {
      onOpenExternalTarget({
        campaignId: slot.campaign_id,
        title,
        domain: slot.ext_domain,
        url: slot.ext_target_url,
      });
    } else if (slot.product_id && onSelectProductById) {
      onSelectProductById(slot.product_id);
    } else if (slot.seller_slug && onOpenStoreSlug) {
      onOpenStoreSlug(slot.seller_slug);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      data-sponsored-slot={slot.zone_id}
      data-sponsored-card={slot.advertiser_type}
      className={`rounded-md border p-2 flex flex-col justify-between text-left hover:-translate-y-0.5 hover:shadow-md transition cursor-pointer group relative min-w-0 ${
        isExternal
          ? isDark
            ? 'bg-slate-800/90 border-amber-700/60 hover:border-amber-400'
            : 'bg-amber-50/25 border-amber-200 hover:border-amber-400'
          : isDark
          ? 'bg-slate-800/80 border-orange-500/40 hover:border-[#ee4d2d]'
          : 'bg-white border-orange-200 hover:border-[#ee4d2d]'
      }`}
    >
      <div className="w-full">
        <div className="relative w-full aspect-square rounded overflow-hidden bg-slate-50 dark:bg-slate-800 mb-2 flex items-center justify-center">
          <img
            src={imgUrl}
            alt={title}
            loading="lazy"
            decoding="async"
            onError={(e) => {
              const img = e.currentTarget;
              if (img.dataset.fallbackApplied === '1') return;
              img.dataset.fallbackApplied = '1';
              img.src = '/package-placeholder.svg';
            }}
            className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
          />
          <span
            className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-extrabold leading-tight shadow-xs max-w-[92%] truncate ${
              isExternal
                ? 'bg-amber-500 text-slate-950'
                : 'bg-[#ee4d2d] text-white'
            }`}
          >
            {isExternal
              ? t('sponsored.badges.externalSite')
              : t('sponsored.badges.sponsored')}
          </span>
          {discountPct > 0 && (
            <span className="absolute top-1 right-1 bg-yellow-400 text-slate-950 text-[9px] font-black px-1 py-0.5 rounded">
              -{discountPct}%
            </span>
          )}
        </div>

        <h3 className="m-0 text-xs font-bold text-slate-800 dark:text-slate-100 line-clamp-2 min-h-[32px] leading-snug group-hover:text-[#ee4d2d] transition">
          {title}
        </h3>
        {desc && (
          <p className="m-0 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {isExternal ? slot.ext_domain : desc}
          </p>
        )}
      </div>

      <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-700/70 w-full flex items-center justify-between gap-1">
        {isExternal ? (
          <span className="inline-flex items-center gap-1 text-[10.5px] font-extrabold text-amber-700 dark:text-amber-300 truncate">
            <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('sponsored.zones.visitExternalBtn')}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </span>
        ) : price !== null ? (
          <div className="min-w-0">
            <div className="text-xs font-black text-[#ee4d2d] truncate">
              {formatCurrency(price, language)}
            </div>
            {origPrice !== null && origPrice > price && (
              <div className="text-[10px] text-slate-400 line-through truncate">
                {formatCurrency(origPrice, language)}
              </div>
            )}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[#ee4d2d]">
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>{t('sponsored.zones.visitShopBtn')}</span>
          </span>
        )}
      </div>
    </button>
  );
};
