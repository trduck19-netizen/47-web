import React, { useState } from 'react';
import { BadgeCheck, MessageSquare, ShieldCheck, Store, Award, ShoppingBag } from 'lucide-react';
import { getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import { sanitizeImageUrl } from '../../utils/safeImageUrl';

export interface ProductSellerTrustCardProps {
  sellerId?: string;
  sellerSlug?: string;
  sellerName?: string;
  sellerAvatarUrl?: string | null;
  sellerVerified?: boolean;
  isOfficial?: boolean;
  reputationScore?: number | null;
  soldCount?: number;
  language: string;
  onVisitShop?: (slug: string, href: string) => void;
  onChatWithShop?: () => void;
  t: (key: string, params?: Record<string, any>) => string;
}

export const ProductSellerTrustCard: React.FC<ProductSellerTrustCardProps> = ({
  sellerId,
  sellerSlug,
  sellerName,
  sellerAvatarUrl,
  sellerVerified = false,
  isOfficial = false,
  reputationScore,
  soldCount,
  language,
  onVisitShop,
  onChatWithShop,
  t,
}) => {
  const [avatarFailed, setAvatarFailed] = useState(false);

  React.useEffect(() => {
    setAvatarFailed(false);
  }, [sellerAvatarUrl]);

  const cleanName = String(sellerName || '').trim();
  const cleanSlug = String(sellerSlug || '').trim();
  if (!cleanName && !cleanSlug) return null;

  const displayName = cleanName || cleanSlug;
  const safeAvatar = !avatarFailed ? sanitizeImageUrl(sellerAvatarUrl || '') : '';
  const initialLetter = displayName.slice(0, 1).toUpperCase() || 'S';
  const storeHref = cleanSlug
    ? `${getStorefrontLangPrefix(language)}/gian-hang/${encodeURIComponent(cleanSlug)}`
    : '';
  const hasReputation = typeof reputationScore === 'number' && Number.isFinite(reputationScore);
  const hasSoldCount = typeof soldCount === 'number' && Number.isFinite(soldCount) && soldCount > 0;
  const isPlatformStore = String(sellerId || '').trim() === 'admin_store';

  return (
    <section
      data-testid="product-seller-trust-card"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 shadow-xs"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-12 h-12 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700 bg-gradient-to-br from-orange-500/15 to-amber-500/20 flex items-center justify-center shrink-0">
          {safeAvatar ? (
            <img
              src={safeAvatar}
              alt={displayName}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
            />
          ) : (
            <span className="font-display font-extrabold text-base text-[#ee4d2d]" aria-hidden="true">
              {initialLetter}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className="font-heading font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
              {displayName}
            </h3>
            {isOfficial && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#d0011b] text-white text-[10px] font-bold shrink-0">
                <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{t('sfModulesExt.psOfficialShopBadge')}</span>
              </span>
            )}
            {!isOfficial && sellerVerified && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold shrink-0">
                <BadgeCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{t('sfModulesExt.psVerifiedShopBadge')}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap text-xs text-slate-600 dark:text-slate-400">
            {hasReputation && !isPlatformStore && (
              <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('sfModulesExt.psReputationScore', { score: Math.round(reputationScore!) })}</span>
              </span>
            )}
            {hasSoldCount && (
              <span className="inline-flex items-center gap-1 font-medium">
                <ShoppingBag className="w-3.5 h-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>{t('productDetailModal.soldPackages', { count: soldCount })}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
        {cleanSlug && (
          <a
            href={storeHref}
            data-testid="product-seller-visit-shop-btn"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0 && onVisitShop) {
                e.preventDefault();
                onVisitShop(cleanSlug, storeHref);
              }
            }}
            className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer"
          >
            <Store className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" aria-hidden="true" />
            <span>{t('sfModulesExt.psVisitShopBtn')}</span>
          </a>
        )}
        {onChatWithShop && (
          <button
            type="button"
            data-testid="product-seller-chat-btn"
            onClick={onChatWithShop}
            className="flex-1 sm:flex-none min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#ee4d2d]/40 bg-orange-50 hover:bg-orange-100 dark:bg-orange-500/15 dark:hover:bg-orange-500/25 text-[#ee4d2d] dark:text-orange-300 text-xs font-bold transition-colors cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('messaging.chatWithShopBtn')}</span>
          </button>
        )}
      </div>
    </section>
  );
};
