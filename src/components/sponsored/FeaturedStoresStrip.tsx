import React, { useEffect } from 'react';
import { Award, ExternalLink, Sparkles, Store, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  trackSponsoredEventClient,
  type PublicSponsoredSlot,
} from '../../services/sponsoredService';
import type { ExternalSponsoredTarget } from './ExternalSponsoredLeaveDialog';

interface FeaturedStoresStripProps {
  slots: PublicSponsoredSlot[];
  isDark: boolean;
  onOpenStoreSlug: (slug: string) => void;
  onOpenExternalTarget: (target: ExternalSponsoredTarget) => void;
  onOpenAdsPortal?: () => void;
}

export const FeaturedStoresStrip: React.FC<FeaturedStoresStripProps> = ({
  slots,
  isDark,
  onOpenStoreSlug,
  onOpenExternalTarget,
  onOpenAdsPortal,
}) => {
  const { t, language } = useLanguage();

  useEffect(() => {
    for (const s of slots) {
      trackSponsoredEventClient(s.campaign_id, 'impression');
    }
  }, [slots]);

  if (!slots || slots.length === 0) return null;

  return (
    <section
      data-sponsored-zone="FEATURED_STORES_STRIP"
      aria-label={t('sponsored.zones.featuredStripTitle')}
      className={`rounded-xl shadow-sm border p-3.5 sm:p-4 space-y-3 ${
        isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-slate-200/70 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
          <h2 className="m-0 text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
            {t('sponsored.zones.featuredStripTitle')}
          </h2>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
            {t('sponsored.badges.sponsored')}
          </span>
        </div>
        {onOpenAdsPortal && (
          <button
            type="button"
            onClick={onOpenAdsPortal}
            className="text-[11px] font-bold text-[#ee4d2d] hover:underline cursor-pointer shrink-0"
          >
            {t('sponsored.zones.bookSlotCta')}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {slots.slice(0, 6).map((slot) => {
          const isExternal = slot.advertiser_type === 'EXTERNAL_PARTNER';
          const title = isExternal
            ? language === 'en'
              ? slot.ext_title_en || slot.ext_title_vi
              : slot.ext_title_vi || slot.ext_title_en
            : slot.seller_name || slot.product_title || slot.ext_title_vi;
          const desc = isExternal
            ? language === 'en'
              ? slot.ext_desc_en || slot.ext_desc_vi
              : slot.ext_desc_vi || slot.ext_desc_en
            : slot.product_title || t('sponsored.zones.verifiedShopDesc');
          const imgUrl = isExternal
            ? slot.ext_image_url || '/logo.webp'
            : slot.seller_avatar_url || slot.product_image_url || '/logo.webp';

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
            } else if (slot.seller_slug) {
              onOpenStoreSlug(slot.seller_slug);
            }
          };

          return (
            <button
              key={slot.campaign_id}
              type="button"
              onClick={handleClick}
              data-sponsored-card={slot.advertiser_type}
              className={`group rounded-xl border p-2.5 text-left flex flex-col justify-between gap-2 transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer min-w-0 ${
                isExternal
                  ? isDark
                    ? 'bg-slate-800/80 border-amber-700/50 hover:border-amber-500'
                    : 'bg-amber-50/30 border-amber-200 hover:border-amber-400'
                  : isDark
                  ? 'bg-slate-800/80 border-slate-700 hover:border-[#ee4d2d]'
                  : 'bg-white border-slate-200 hover:border-[#ee4d2d]'
              }`}
            >
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] font-extrabold tracking-tight truncate ${
                      isExternal
                        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30'
                        : 'bg-orange-500/10 text-[#ee4d2d] border border-orange-500/20'
                    }`}
                  >
                    <span>
                      {isExternal
                        ? t('sponsored.badges.externalSite')
                        : t('sponsored.badges.sponsored')}
                    </span>
                  </span>
                  {!isExternal && slot.seller_reputation_score !== null && (
                    <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                      <Award className="w-3 h-3" aria-hidden="true" />
                      {slot.seller_reputation_score}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-10 h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white shrink-0 flex items-center justify-center">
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
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate group-hover:text-[#ee4d2d] transition">
                      {title}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {isExternal ? slot.ext_domain : desc}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-slate-100 dark:border-slate-700/70 text-[10.5px] font-bold">
                {isExternal ? (
                  <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 truncate">
                    <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t('sponsored.zones.visitExternalBtn')}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[#ee4d2d] truncate">
                    <Store className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t('sponsored.zones.visitShopBtn')}</span>
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
