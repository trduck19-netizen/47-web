import React from 'react';
import { ArrowLeft, Sparkles, Store } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { DealHunterWorkspace } from './DealHunterWorkspace';

export interface DealHunterPageViewProps {
  currentUser?: any;
  onOpenLogin?: () => void;
  onNavigateBack?: () => void;
  onNavigateStore?: () => void;
  onNavigateInternalStoreSlug?: (slug: string, productId?: string) => void;
}

export const DealHunterPageView: React.FC<DealHunterPageViewProps> = ({
  currentUser,
  onOpenLogin,
  onNavigateBack,
  onNavigateStore,
  onNavigateInternalStoreSlug,
}) => {
  const { t } = useLanguage();
  const { brand, platformWalletEnabled } = useBrand();
  const coreUnit = brand?.coreUnitName || 'Core';

  return (
    <div
      data-testid="deal-hunter-page-view"
      className="w-full max-w-full min-w-0 space-y-5"
    >
      {/* Standalone /san-gia Hero Header */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#ee4d2d] via-orange-600 to-amber-600 text-white p-5 sm:p-7 shadow-md">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 max-w-3xl min-w-0">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-xs text-[11px] font-black tracking-wider uppercase">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('dealHunter.heroBadge')}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black leading-tight break-words m-0">
              {t('dealHunter.heroTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-white/90 leading-relaxed m-0">
              {platformWalletEnabled
                ? t('dealHunter.heroSubtitle', { coreUnit })
                : t('dealHunter.heroSubtitleNoWallet')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {onNavigateBack && (
              <button
                type="button"
                onClick={onNavigateBack}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('dealHunter.backToMallBtn')}</span>
              </button>
            )}
            {onNavigateStore && (
              <button
                type="button"
                onClick={onNavigateStore}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#ee4d2d] hover:bg-orange-50 text-xs font-extrabold cursor-pointer transition-colors shadow-2xs"
              >
                <Store className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('dealHunter.browseInternalStoreBtn')}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Shared Multi-Tier Deal Hunter Workspace */}
      <DealHunterWorkspace
        currentUser={currentUser}
        onOpenLogin={onOpenLogin}
        onNavigateHome={onNavigateBack}
        onNavigateStore={onNavigateStore}
        onNavigateInternalStoreSlug={onNavigateInternalStoreSlug}
      />
    </div>
  );
};

export default DealHunterPageView;
