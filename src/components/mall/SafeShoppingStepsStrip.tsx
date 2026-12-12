import React from 'react';
import { LayoutGrid, ShieldCheck, Wallet } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';

export interface SafeShoppingStepsStripProps {
  coreUnitName: string;
  isDark: boolean;
  platformWalletEnabled?: boolean;
}

export const SafeShoppingStepsStrip: React.FC<SafeShoppingStepsStripProps> = ({
  coreUnitName,
  isDark,
  platformWalletEnabled,
}) => {
  const { t } = useLanguage();
  const { platformWalletEnabled: ctxWalletEnabled } = useBrand();
  const effectiveWalletEnabled = platformWalletEnabled ?? ctxWalletEnabled;

  const steps = [
    {
      key: 'step1',
      icon: LayoutGrid,
      iconTone: isDark
        ? 'bg-blue-500/15 text-blue-400 border-blue-500/25'
        : 'bg-blue-50 text-blue-600 border-blue-200/80',
      title: t('mall.safeSteps.step1Title'),
      desc: t('mall.safeSteps.step1Desc'),
    },
    {
      key: 'step2',
      icon: Wallet,
      iconTone: isDark
        ? 'bg-[#ee4d2d]/15 text-[#ff7337] border-[#ee4d2d]/30'
        : 'bg-orange-50 text-[#ee4d2d] border-orange-200/80',
      title: t('mall.safeSteps.step2Title', { coreUnit: coreUnitName || 'Core' }),
      desc: effectiveWalletEnabled
        ? t('mall.safeSteps.step2Desc', { coreUnit: coreUnitName || 'Core' })
        : t('mall.safeSteps.step2DescDigital'),
    },
    {
      key: 'step3',
      icon: ShieldCheck,
      iconTone: isDark
        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'
        : 'bg-emerald-50 text-emerald-600 border-emerald-200/80',
      title: t('mall.safeSteps.step3Title'),
      desc: t('mall.safeSteps.step3Desc'),
    },
  ];

  return (
    <section
      aria-labelledby="safe-shopping-steps-heading"
      className="max-w-6xl mx-auto px-4 pt-4 pb-2 w-full"
    >
      <div className="space-y-3.5">
        <h2
          id="safe-shopping-steps-heading"
          className={`text-base sm:text-lg font-extrabold tracking-tight ${
            isDark ? 'text-white' : 'text-slate-900'
          }`}
        >
          {t('mall.safeSteps.heading')}
        </h2>

        <ol className="grid grid-cols-1 md:grid-cols-3 gap-3.5 list-none p-0 m-0">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <li
                key={step.key}
                className={`rounded-2xl border p-4 flex items-start gap-3.5 transition ${
                  isDark
                    ? 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                    : 'bg-white border-slate-200/90 shadow-2xs hover:border-slate-300'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${step.iconTone}`}
                >
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 space-y-1">
                  <div
                    className={`text-sm font-extrabold leading-snug ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    {step.title}
                  </div>
                  <p
                    className={`m-0 text-xs leading-relaxed break-words ${
                      isDark ? 'text-slate-400' : 'text-slate-600'
                    }`}
                  >
                    {step.desc}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
};
