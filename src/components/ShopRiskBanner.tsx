import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export type ClientShopRiskTier = 'SAFE' | 'CAUTION' | 'HIGH' | 'BLOCKED';

export interface ClientShopRiskSummary {
  seller_id: string;
  risk_tier: ClientShopRiskTier;
  risk_score: number;
  hard_blocked: boolean;
  requires_acknowledgement: boolean;
  caution_advisory: boolean;
  signal_count: number;
  signal_types: string[];
  has_official_flag: boolean;
  has_internal_ban_link: boolean;
  updated_at?: string | null;
}

interface ShopRiskBannerProps {
  risk?: ClientShopRiskSummary | null;
  shopName?: string;
  checked?: boolean;
  onToggleChecked?: (checked: boolean) => void;
  compact?: boolean;
  showSafeBadge?: boolean;
  className?: string;
}

export const ShopRiskBanner: React.FC<ShopRiskBannerProps> = ({
  risk,
  shopName,
  checked = false,
  onToggleChecked,
  compact = false,
  showSafeBadge = false,
  className = '',
}) => {
  const { t } = useLanguage();
  if (!risk) return null;

  const tier: ClientShopRiskTier =
    risk.hard_blocked || risk.risk_tier === 'BLOCKED'
      ? 'BLOCKED'
      : risk.risk_tier === 'HIGH'
        ? 'HIGH'
        : risk.risk_tier === 'CAUTION'
          ? 'CAUTION'
          : 'SAFE';

  if (tier === 'SAFE') {
    if (!showSafeBadge) return null;
    return (
      <div
        data-testid="shop-risk-banner"
        data-risk-tier="SAFE"
        className={`rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/90 dark:bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300 ${className}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="font-semibold truncate">{t('shopRisk.safeBannerDesc')}</span>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black shrink-0 uppercase tracking-wide">
          {t('shopRisk.tierSafeBadge')}
        </span>
      </div>
    );
  }

  const resolvedShop = shopName || t('shopRisk.defaultShopLabel');

  if (tier === 'BLOCKED') {
    return (
      <div
        role="alert"
        data-testid="shop-risk-banner"
        data-risk-tier="BLOCKED"
        className={`rounded-2xl border-2 border-rose-500/50 bg-rose-50 dark:bg-rose-950/50 ${
          compact ? 'p-3' : 'p-3.5 sm:p-4'
        } space-y-2 text-rose-900 dark:text-rose-100 shadow-xs ${className}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold leading-snug">
                {t('shopRisk.blockedTitle', { shop: resolvedShop })}
              </div>
              <p className="text-[11px] sm:text-xs text-rose-800/90 dark:text-rose-200/90 mt-1 leading-relaxed">
                {risk.has_official_flag
                  ? t('shopRisk.blockedOfficialDesc')
                  : risk.has_internal_ban_link
                    ? t('shopRisk.blockedInternalDesc')
                    : t('shopRisk.blockedGenericDesc')}
              </p>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black shrink-0 uppercase">
            BLOCKED · {risk.risk_score}/99
          </span>
        </div>
      </div>
    );
  }

  if (tier === 'HIGH') {
    return (
      <div
        role="alert"
        data-testid="shop-risk-banner"
        data-risk-tier="HIGH"
        className={`rounded-2xl border-2 border-orange-500/50 bg-orange-50 dark:bg-orange-950/40 ${
          compact ? 'p-3' : 'p-3.5 sm:p-4'
        } space-y-2.5 text-orange-950 dark:text-orange-100 shadow-xs ${className}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold leading-snug">
                {t('shopRisk.highTitle', { shop: resolvedShop })}
              </div>
              <p className="text-[11px] sm:text-xs text-orange-900/90 dark:text-orange-200/90 mt-1 leading-relaxed">
                {t('shopRisk.highDesc', { count: risk.signal_count || 1 })}
              </p>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-orange-600 text-white text-[10px] font-black shrink-0 uppercase">
            HIGH · {risk.risk_score}/99
          </span>
        </div>

        {onToggleChecked && (
          <label
            className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
              checked
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-900 dark:text-emerald-200'
                : 'bg-white/90 dark:bg-slate-900/80 border-orange-300 dark:border-orange-500/40'
            }`}
          >
            <input
              type="checkbox"
              data-testid="shop-risk-high-ack-checkbox"
              checked={checked}
              onChange={(e) => onToggleChecked(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-orange-500 accent-orange-600 shrink-0 cursor-pointer"
            />
            <span className="text-[11px] sm:text-xs font-bold leading-snug select-none flex items-center gap-1.5">
              {checked && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
              <span>{t('shopRisk.highAckLabel')}</span>
            </span>
          </label>
        )}
      </div>
    );
  }

  return (
    <div
      role="status"
      data-testid="shop-risk-banner"
      data-risk-tier="CAUTION"
      className={`rounded-2xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/35 ${
        compact ? 'p-2.5' : 'p-3'
      } text-amber-900 dark:text-amber-100 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <div className="text-xs font-bold leading-snug">
              {t('shopRisk.cautionTitle', { shop: resolvedShop })}
            </div>
            <p className="text-[11px] text-amber-800/90 dark:text-amber-200/90 mt-0.5 leading-relaxed">
              {t('shopRisk.cautionDesc', { count: risk.signal_count || 1 })}
            </p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-amber-500 text-neutral-950 text-[10px] font-black shrink-0 uppercase">
          CAUTION · {risk.risk_score}/99
        </span>
      </div>
    </div>
  );
};
