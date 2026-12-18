import React from 'react';
import { ArrowLeft, Sparkles, Store } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { DealHunterWorkspace } from './DealHunterWorkspace';
import { SubAppHeroHeader } from '../common/SubAppHeroHeader';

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
      {/* Unified Sub-App Hero Header */}
      <SubAppHeroHeader
        accent="amber"
        badgeIcon={<Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
        badgeText={t('dealHunter.heroBadge')}
        title={t('dealHunter.heroTitle')}
        subtitle={
          platformWalletEnabled
            ? t('dealHunter.heroSubtitle', { coreUnit })
            : t('dealHunter.heroSubtitleNoWallet')
        }
        actions={
          <>
            {onNavigateBack && (
              <button
                type="button"
                onClick={onNavigateBack}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('dealHunter.backToMallBtn')}</span>
              </button>
            )}
            {onNavigateStore && (
              <button
                type="button"
                onClick={onNavigateStore}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold cursor-pointer transition-colors shadow-sm"
              >
                <Store className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('dealHunter.browseInternalStoreBtn')}</span>
              </button>
            )}
          </>
        }
      />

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
