import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sliders,
  ShieldCheck,
  Palette,
  Sparkles,
  RotateCcw,
  Save,
  AlertCircle,
  CalendarClock,
  Wallet,
  Lock,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { pickBilingualRecordField } from '../../i18n/storefrontMultilangText';
import { useBrand } from '../../context/BrandContext';
import { mapPlatformWalletErrorCode } from '../../utils/brandRuntime';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';
import { resolveBcp47Locale } from '../../utils/formatUtils';
import {
  HOLIDAY_BANNER_PRESETS,
  HolidayBannerPresetId,
  HolidayScheduleMode,
  evaluateAdminHolidayGate,
} from '../../components/seller/storefrontThemes';

export type SellerPortalThemePresetId =
  | 'shopee_orange'
  | 'enterprise_indigo'
  | 'emerald_fintech'
  | 'royal_violet';

export interface PromoTierDaysConfig {
  tier1: number;
  tier2: number;
  tier3: number;
  tier4: number;
  tier5: number;
}

export interface MarketplaceConfigValues {
  trialProductLimit: number;
  trialMaxImages: number;
  trialOrderMax: number;
  trialInitialDays: number;
  extendedThresholdDays: number;
  extendedProductLimit: number;
  extendedMaxImages: number;
  activeProductLimit: number;
  activeMaxImages: number;
  promoMaxCapDays: number;
  autoProvisionDefaultShopOnRegister: boolean;
  promoAutoApproveEnabled: boolean;
  promoDailySubmitLimit: number;
  promoMinPassScore: number;
  promoAuditHours: number;
  promoMaxStrikes: number;
  promoMaxShopsPerAuthor: number;
  promoTierDays: PromoTierDaysConfig;
  batchFreezeErrorRate: number;
  minBatchSize: number;
  holdHours: number;
  feeRate: number;
  withdrawThreshold: number;
  testSellerIds: string;
  maxRejectedDisputes30d: number;
  sellerPortalThemePreset: SellerPortalThemePresetId;
  sellerPortalAllowDarkMode: boolean;
  sellerPortalBannerVi: string;
  sellerPortalBannerEn: string;
  trustMinOrderCore: number;
  trustDailyBillingMinVnd: number;
  holidayThemesEnabled: boolean;
  holidayScheduleMode: HolidayScheduleMode;
  holidayActiveFrom: string;
  holidayActiveUntil: string;
  holidayAllowedPresets: HolidayBannerPresetId[];
  autoApproveSellerEnabled: boolean;
  autoApproveSellerTargetStatus: 'TRIAL' | 'ACTIVE';
  guideProtectionWindowEnabled: boolean;
  guideDigitalProtectionHours: number;
  guidePhysicalProtectionHours: number;
  adminMcpWriteEnabled: boolean;
  activeDefenseTelegramAlertsEnabled: boolean;
}

export interface SellerMarketplaceConfigPanelProps {
  values: MarketplaceConfigValues;
  savedSnapshot: MarketplaceConfigValues;
  savingConfig: boolean;
  canManageAutoApproveSeller?: boolean;
  canManageSecurityToggles?: boolean;
  onUpdateField: <K extends keyof MarketplaceConfigValues>(
    key: K,
    value: MarketplaceConfigValues[K]
  ) => void;
  onResetToSaved: () => void;
  onSubmitConfig: (e: React.FormEvent) => void;
  isoToDatetimeLocal: (isoStr: string) => string;
  datetimeLocalToIso: (localVal: string) => string;
}

type ConfigGroupId = 'finance' | 'quotas_promo' | 'seller_ui' | 'trust_billing' | 'holiday';

const HOLIDAY_PRESET_KEY_MAP: Record<HolidayBannerPresetId, string> = {
  lunar_tet: 'admApiExt.holidayPreset_lunar_tet',
  christmas_winter: 'admApiExt.holidayPreset_christmas_winter',
  black_friday: 'admApiExt.holidayPreset_black_friday',
  halloween_night: 'admApiExt.holidayPreset_halloween_night',
  valentine_love: 'admApiExt.holidayPreset_valentine_love',
  new_year_gala: 'admApiExt.holidayPreset_new_year_gala',
};

const GROUP_FIELD_MAP: Record<ConfigGroupId, Array<keyof MarketplaceConfigValues>> = {
  finance: [
    'batchFreezeErrorRate',
    'minBatchSize',
    'holdHours',
    'feeRate',
    'withdrawThreshold',
    'testSellerIds',
    'maxRejectedDisputes30d',
    'autoApproveSellerEnabled',
    'autoApproveSellerTargetStatus',
    'guideProtectionWindowEnabled',
    'guideDigitalProtectionHours',
    'guidePhysicalProtectionHours',
    'adminMcpWriteEnabled',
    'activeDefenseTelegramAlertsEnabled',
  ],
  quotas_promo: [
    'trialProductLimit',
    'trialMaxImages',
    'trialOrderMax',
    'trialInitialDays',
    'extendedThresholdDays',
    'extendedProductLimit',
    'extendedMaxImages',
    'activeProductLimit',
    'activeMaxImages',
    'promoMaxCapDays',
    'autoProvisionDefaultShopOnRegister',
    'promoAutoApproveEnabled',
    'promoDailySubmitLimit',
    'promoMinPassScore',
    'promoAuditHours',
    'promoMaxStrikes',
    'promoMaxShopsPerAuthor',
    'promoTierDays',
  ],
  seller_ui: [
    'sellerPortalThemePreset',
    'sellerPortalAllowDarkMode',
    'sellerPortalBannerVi',
    'sellerPortalBannerEn',
  ],
  trust_billing: ['trustMinOrderCore', 'trustDailyBillingMinVnd'],
  holiday: [
    'holidayThemesEnabled',
    'holidayScheduleMode',
    'holidayActiveFrom',
    'holidayActiveUntil',
    'holidayAllowedPresets',
  ],
};

function isFieldDirty<K extends keyof MarketplaceConfigValues>(
  key: K,
  cur: MarketplaceConfigValues,
  base: MarketplaceConfigValues
): boolean {
  const a = cur[key];
  const b = base[key];
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return true;
    const sortedA = [...a].sort();
    const sortedB = [...b].sort();
    return sortedA.some((v, idx) => v !== sortedB[idx]);
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const recA = a as unknown as Record<string, unknown>;
    const recB = b as unknown as Record<string, unknown>;
    const keysA = Object.keys(recA);
    const keysB = Object.keys(recB);
    if (keysA.length !== keysB.length) return true;
    return keysA.some((k) => recA[k] !== recB[k]);
  }
  return a !== b;
}

const SellerMarketplaceConfigPanel: React.FC<SellerMarketplaceConfigPanelProps> = ({
  values,
  savedSnapshot,
  savingConfig,
  canManageAutoApproveSeller = false,
  canManageSecurityToggles = false,
  onUpdateField,
  onResetToSaved,
  onSubmitConfig,
  isoToDatetimeLocal,
  datetimeLocalToIso,
}) => {
  const { language, t } = useLanguage();
  const { platformWalletEnabled, setPlatformWalletEnabledLocal, refreshBrandFromServer } = useBrand();
  const numLocale = resolveBcp47Locale(language);
  const [walletEnabledState, setWalletEnabledState] = useState<boolean>(platformWalletEnabled);
  const [canManageWalletSwitch, setCanManageWalletSwitch] = useState<boolean>(false);
  const [loadingWalletSwitch, setLoadingWalletSwitch] = useState<boolean>(true);
  const [savingWalletSwitch, setSavingWalletSwitch] = useState<boolean>(false);
  const [walletSwitchError, setWalletSwitchError] = useState<string>('');
  const [walletSwitchSuccess, setWalletSwitchSuccess] = useState<string>('');
  const [pendingWalletTarget, setPendingWalletTarget] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const token =
      localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    const syncKey =
      localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    fetch('/api/admin/seller-config', {
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(syncKey ? { 'X-Sync-Key': syncKey, 'x-admin-sync-key': syncKey } : {}),
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: any) => {
        if (!active || !d) return;
        const serverEnabled = Boolean(d?.config?.platform_wallet_enabled);
        setWalletEnabledState(serverEnabled);
        setPlatformWalletEnabledLocal(serverEnabled, false);
        setCanManageWalletSwitch(Boolean(d?.can_manage_platform_wallet));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingWalletSwitch(false);
      });
    return () => {
      active = false;
    };
  }, [setPlatformWalletEnabledLocal]);

  const handleConfirmWalletSwitch = async () => {
    if (pendingWalletTarget === null || savingWalletSwitch) return;
    setSavingWalletSwitch(true);
    setWalletSwitchError('');
    setWalletSwitchSuccess('');
    try {
      const token =
        localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
      const syncKey =
        localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
      const res = await fetch('/api/admin/seller-config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(syncKey ? { 'X-Sync-Key': syncKey, 'x-admin-sync-key': syncKey } : {}),
        },
        body: JSON.stringify({ platform_wallet_enabled: pendingWalletTarget }),
        signal: AbortSignal.timeout(12000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setWalletSwitchError(
          mapPlatformWalletErrorCode(data?.code || data?.error, t, data?.error || `HTTP ${res.status}`)
        );
        setPendingWalletTarget(null);
        return;
      }
      const nextEnabled = Boolean(data?.config?.platform_wallet_enabled ?? pendingWalletTarget);
      setWalletEnabledState(nextEnabled);
      setPlatformWalletEnabledLocal(nextEnabled, true);
      void refreshBrandFromServer(true);
      setWalletSwitchSuccess(nextEnabled ? t('pw.statusOn') : t('pw.statusOff'));
      setPendingWalletTarget(null);
    } catch {
      setWalletSwitchError(t('pw.errPlatformWalletDisabled'));
      setPendingWalletTarget(null);
    } finally {
      setSavingWalletSwitch(false);
    }
  };
  const [activeGroup, setActiveGroup] = useState<ConfigGroupId>('finance');
  const [validationError, setValidationError] = useState<{
    fieldId: string;
    message: string;
  } | null>(null);
  const tabRefs = useRef<Record<ConfigGroupId, HTMLButtonElement | null>>({
    finance: null,
    quotas_promo: null,
    seller_ui: null,
    trust_billing: null,
    holiday: null,
  });

  const groupDirtyCounts = useMemo(() => {
    const counts: Record<ConfigGroupId, number> = {
      finance: 0,
      quotas_promo: 0,
      seller_ui: 0,
      trust_billing: 0,
      holiday: 0,
    };
    (Object.keys(GROUP_FIELD_MAP) as ConfigGroupId[]).forEach((groupId) => {
      counts[groupId] = GROUP_FIELD_MAP[groupId].filter((field) => {
        if (
          !canManageAutoApproveSeller &&
          (field === 'autoApproveSellerEnabled' || field === 'autoApproveSellerTargetStatus')
        ) {
          return false;
        }
        if (
          !canManageSecurityToggles &&
          (field === 'adminMcpWriteEnabled' || field === 'activeDefenseTelegramAlertsEnabled')
        ) {
          return false;
        }
        return isFieldDirty(field, values, savedSnapshot);
      }).length;
    });
    return counts;
  }, [values, savedSnapshot, canManageAutoApproveSeller, canManageSecurityToggles]);

  const totalDirtyCount =
    groupDirtyCounts.finance +
    groupDirtyCounts.quotas_promo +
    groupDirtyCounts.seller_ui +
    groupDirtyCounts.trust_billing +
    groupDirtyCounts.holiday;

  const groups: Array<{
    id: ConfigGroupId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'finance',
      label: t('sellerConfigPanel.groupFinance'),
      icon: Sliders,
    },
    {
      id: 'quotas_promo',
      label: t('adminMarketplace.quotasPromo.tabTitle'),
      icon: CalendarClock,
    },
    {
      id: 'seller_ui',
      label: t('sellerConfigPanel.groupSellerUi'),
      icon: Palette,
    },
    {
      id: 'trust_billing',
      label: t('sellerConfigPanel.groupTrustBilling'),
      icon: ShieldCheck,
    },
    {
      id: 'holiday',
      label: t('sellerConfigPanel.groupHoliday'),
      icon: Sparkles,
    },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') {
      return;
    }
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % groups.length;
    if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + groups.length) % groups.length;
    if (e.key === 'Home') nextIdx = 0;
    if (e.key === 'End') nextIdx = groups.length - 1;
    const nextGroup = groups[nextIdx].id;
    setActiveGroup(nextGroup);
    tabRefs.current[nextGroup]?.focus();
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const checks: Array<{
      ok: boolean;
      group: ConfigGroupId;
      fieldId: string;
      message: string;
    }> = [
      {
        ok: Number.isFinite(values.trialProductLimit) && values.trialProductLimit >= 1 && values.trialProductLimit <= 100,
        group: 'quotas_promo',
        fieldId: 'cfg-trial-product-limit',
        message: t('sellerConfigPanel.errTrialProductLimit'),
      },
      {
        ok: Number.isFinite(values.trialOrderMax) && values.trialOrderMax >= 0 && values.trialOrderMax <= 100000000,
        group: 'quotas_promo',
        fieldId: 'cfg-trial-order-max',
        message: t('sellerConfigPanel.errTrialOrderMax'),
      },
      {
        ok: Number.isFinite(values.batchFreezeErrorRate) && values.batchFreezeErrorRate >= 0.05 && values.batchFreezeErrorRate <= 1,
        group: 'finance',
        fieldId: 'cfg-batch-freeze-rate',
        message: t('sellerConfigPanel.errBatchFreezeRate'),
      },
      {
        ok: Number.isFinite(values.minBatchSize) && values.minBatchSize >= 2 && values.minBatchSize <= 50,
        group: 'finance',
        fieldId: 'cfg-min-batch-size',
        message: t('sellerConfigPanel.errMinBatchSize'),
      },
      {
        ok: Number.isFinite(values.holdHours) && values.holdHours >= 0 && values.holdHours <= 720,
        group: 'finance',
        fieldId: 'cfg-hold-hours',
        message: t('sellerConfigPanel.errHoldHours'),
      },
      {
        ok: Number.isFinite(values.feeRate) && values.feeRate >= 0 && values.feeRate <= 0.5,
        group: 'finance',
        fieldId: 'cfg-fee-rate',
        message: t('sellerConfigPanel.errFeeRate'),
      },
      {
        ok: Number.isFinite(values.withdrawThreshold) && values.withdrawThreshold >= 1 && values.withdrawThreshold <= 100000,
        group: 'finance',
        fieldId: 'cfg-withdraw-threshold',
        message: t('sellerConfigPanel.errWithdrawThreshold'),
      },
      {
        ok: Number.isFinite(values.maxRejectedDisputes30d) && values.maxRejectedDisputes30d >= 1 && values.maxRejectedDisputes30d <= 20,
        group: 'finance',
        fieldId: 'cfg-max-rejected-disputes',
        message: t('sellerConfigPanel.errMaxRejectedDisputes'),
      },
      {
        ok: Number.isFinite(values.trustMinOrderCore) && values.trustMinOrderCore >= 0 && values.trustMinOrderCore <= 10000000,
        group: 'trust_billing',
        fieldId: 'cfg-trust-min-order',
        message: t('sellerConfigPanel.errTrustMinOrder'),
      },
      {
        ok: Number.isFinite(values.trustDailyBillingMinVnd) && values.trustDailyBillingMinVnd >= 0 && values.trustDailyBillingMinVnd <= 10000000,
        group: 'trust_billing',
        fieldId: 'cfg-trust-daily-billing',
        message: t('sellerConfigPanel.errTrustDailyBilling'),
      },
    ];

    const firstInvalid = checks.find((c) => !c.ok);
    if (firstInvalid) {
      setValidationError({ fieldId: firstInvalid.fieldId, message: firstInvalid.message });
      setActiveGroup(firstInvalid.group);
      requestAnimationFrame(() => {
        const el = document.getElementById(firstInvalid.fieldId);
        if (el) {
          el.focus();
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
      return;
    }

    setValidationError(null);
    onSubmitConfig(e);
  };

  const gatePreview = evaluateAdminHolidayGate({
    holiday_themes_enabled: values.holidayThemesEnabled,
    holiday_schedule_mode: values.holidayScheduleMode,
    holiday_active_from: datetimeLocalToIso(values.holidayActiveFrom),
    holiday_active_until: datetimeLocalToIso(values.holidayActiveUntil),
    holiday_allowed_presets: values.holidayAllowedPresets,
  });

  const holidayStatusText = !gatePreview.allowed
    ? gatePreview.reason === 'BEFORE_SCHEDULE'
      ? t('holidayThemes.admin.statusScheduledWait', { from: values.holidayActiveFrom.replace('T', ' ') })
      : gatePreview.reason === 'AFTER_SCHEDULE'
      ? t('holidayThemes.admin.statusEnded', { until: values.holidayActiveUntil.replace('T', ' ') })
      : t('holidayThemes.admin.statusDisabled')
    : gatePreview.reason === 'IN_SCHEDULE_WINDOW'
    ? t('holidayThemes.admin.statusScheduledOpen')
    : t('holidayThemes.admin.statusOpen');

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden text-slate-900 dark:text-slate-100">
      {/* Panel Header + 4-Group Accessible Tablist */}
      <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sliders className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" aria-hidden="true" />
              <span>
                {t('sellerConfigPanel.panelTitle')}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('sellerConfigPanel.panelSubtitle')}
            </p>
          </div>
          {totalDirtyCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
              {t('sellerConfigPanel.unsavedBadge', { count: String(totalDirtyCount) })}
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label={t('sellerConfigPanel.tablistAria')}
          className="flex flex-wrap items-center gap-1.5"
        >
          {groups.map((grp, idx) => {
            const Icon = grp.icon;
            const selected = activeGroup === grp.id;
            const dirtyCount = groupDirtyCounts[grp.id];
            return (
              <button
                key={grp.id}
                ref={(el) => {
                  tabRefs.current[grp.id] = el;
                }}
                type="button"
                role="tab"
                id={`cfg-tab-${grp.id}`}
                aria-selected={selected}
                aria-controls={`cfg-panel-${grp.id}`}
                tabIndex={selected ? 0 : -1}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                onClick={() => setActiveGroup(grp.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  selected
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{grp.label}</span>
                {dirtyCount > 0 && (
                  <span
                    className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums ${
                      selected
                        ? 'bg-white/20 text-white'
                        : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {dirtyCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {validationError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" aria-hidden="true" />
            <span>{validationError.message}</span>
          </div>
        )}
      </div>

      {/* Platform Wallet Global Kill-Switch Card (SUPER_ADMIN controlled) */}
      <div
        data-testid="admin-platform-wallet-killswitch-card"
        className="mx-4 sm:mx-5 mt-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white space-y-2.5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
              <Wallet className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  {t('pw.adminToggleTitle')}
                </h4>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                    walletEnabledState
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                      : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                  }`}
                >
                  {loadingWalletSwitch ? '...' : walletEnabledState ? t('pw.statusOn') : t('pw.statusOff')}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('pw.adminToggleDesc')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canManageWalletSwitch ? (
              <button
                type="button"
                data-testid="platform-wallet-killswitch-btn"
                disabled={loadingWalletSwitch || savingWalletSwitch}
                onClick={() => {
                  setWalletSwitchError('');
                  setWalletSwitchSuccess('');
                  setPendingWalletTarget(!walletEnabledState);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold cursor-pointer disabled:opacity-50 transition-colors ${
                  walletEnabledState
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {walletEnabledState ? t('pw.turnOffBtn') : t('pw.turnOnBtn')}
              </button>
            ) : !loadingWalletSwitch ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{t('pw.superAdminOnly')}</span>
              </span>
            ) : null}
          </div>
        </div>

        {walletSwitchError && (
          <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 text-xs font-medium text-rose-700 dark:text-rose-300">
            {walletSwitchError}
          </div>
        )}
        {walletSwitchSuccess && (
          <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-500/35 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {walletSwitchSuccess}
          </div>
        )}
      </div>

      <form onSubmit={handleFormSubmit} noValidate className="text-xs">
        <div className="p-4 sm:p-5 space-y-4">
          {/* GROUP 1: LIMITS & FINANCE */}
          {activeGroup === 'finance' && (
            <div
              role="tabpanel"
              id="cfg-panel-finance"
              aria-labelledby="cfg-tab-finance"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
            >
              <div>
                <label htmlFor="cfg-batch-freeze-rate" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {t('sellerConfigPanel.batchFreezeRateLabel')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-batch-freeze-rate"
                    type="number"
                    step="0.01"
                    min={0.05}
                    max={1}
                    value={Number.isNaN(values.batchFreezeErrorRate) ? '' : values.batchFreezeErrorRate}
                    onChange={(e) => onUpdateField('batchFreezeErrorRate', parseFloat(e.target.value))}
                    className="w-full pl-3 pr-16 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-violet-600 dark:text-violet-400 tabular-nums pointer-events-none">
                    {Math.round((values.batchFreezeErrorRate || 0) * 100)}%
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {t('sellerConfigPanel.batchFreezeRateHint', { percent: String(Math.round((values.batchFreezeErrorRate || 0) * 100)) })}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-min-batch-size" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {t('sellerConfigPanel.minBatchSizeLabel')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-min-batch-size"
                    type="number"
                    min={2}
                    max={50}
                    value={Number.isNaN(values.minBatchSize) ? '' : values.minBatchSize}
                    onChange={(e) => onUpdateField('minBatchSize', parseInt(e.target.value, 10))}
                    className="w-full pl-3 pr-14 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                    {t('sellerConfigPanel.unitCodes')}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {t('sellerConfigPanel.minBatchSizeHint', { count: String(values.minBatchSize || 0) })}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-hold-hours" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {t('sellerConfigPanel.holdHoursLabel')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-hold-hours"
                    type="number"
                    min={0}
                    max={720}
                    value={Number.isNaN(values.holdHours) ? '' : values.holdHours}
                    onChange={(e) => onUpdateField('holdHours', parseInt(e.target.value, 10))}
                    className="w-full pl-3 pr-14 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                    {t('sellerConfigPanel.unitHours')}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {t('sellerConfigPanel.holdHoursHint')}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-fee-rate" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {t('sellerConfigPanel.feeRateLabel')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-fee-rate"
                    type="number"
                    step="0.01"
                    min={0}
                    max={0.5}
                    value={Number.isNaN(values.feeRate) ? '' : values.feeRate}
                    onChange={(e) => onUpdateField('feeRate', parseFloat(e.target.value))}
                    className="w-full pl-3 pr-16 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-violet-600 dark:text-violet-400 tabular-nums pointer-events-none">
                    {Math.round((values.feeRate || 0) * 100)}%
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {t('sellerConfigPanel.feeRateHint', { percent: String(Math.round((values.feeRate || 0) * 100)) })}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-withdraw-threshold" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {t('sellerConfigPanel.withdrawThresholdLabel')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-withdraw-threshold"
                    type="number"
                    min={1}
                    max={100000}
                    value={Number.isNaN(values.withdrawThreshold) ? '' : values.withdrawThreshold}
                    onChange={(e) => onUpdateField('withdrawThreshold', parseInt(e.target.value, 10))}
                    className="w-full pl-3 pr-14 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                    Core
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {t('sellerConfigPanel.withdrawThresholdHint', { value: (values.withdrawThreshold || 0).toLocaleString(numLocale) })}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-max-rejected-disputes" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {t('sellerConfigPanel.maxRejectedDisputesLabel')}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-max-rejected-disputes"
                    type="number"
                    min={1}
                    max={20}
                    value={Number.isNaN(values.maxRejectedDisputes30d) ? '' : values.maxRejectedDisputes30d}
                    onChange={(e) => onUpdateField('maxRejectedDisputes30d', parseInt(e.target.value, 10))}
                    className="w-full pl-3 pr-16 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                    {t('sellerConfigPanel.unitCases')}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {t('sellerConfigPanel.maxRejectedDisputesHint', { count: String(values.maxRejectedDisputes30d || 0) })}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-test-seller-ids" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {t('sellerConfigPanel.testSellerIdsLabel')}
                </label>
                <input
                  id="cfg-test-seller-ids"
                  type="text"
                  value={values.testSellerIds}
                  onChange={(e) => onUpdateField('testSellerIds', e.target.value)}
                  placeholder="sel_xxx, sel_yyy"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono focus:outline-none focus:border-violet-500"
                />
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {t('sellerConfigPanel.testSellerIdsHint')}
                </span>
              </div>

              {canManageAutoApproveSeller && (
                <div className="col-span-full rounded-2xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-slate-950 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                        <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                          {t('sellerAutoApprove.sectionTitle')}
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            values.autoApproveSellerEnabled
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {values.autoApproveSellerEnabled ? t('sellerAutoApprove.statusOn') : t('sellerAutoApprove.statusOff')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                        {t('sellerAutoApprove.sectionDesc')}
                      </p>
                    </div>
                    <button
                      id="cfg-auto-approve-seller-enabled"
                      type="button"
                      role="switch"
                      aria-checked={values.autoApproveSellerEnabled}
                      aria-label={t('sellerAutoApprove.toggleLabel')}
                      onClick={() => onUpdateField('autoApproveSellerEnabled', !values.autoApproveSellerEnabled)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                        values.autoApproveSellerEnabled
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span
                        className={`inline-block w-2 h-2 rounded-full ${
                          values.autoApproveSellerEnabled ? 'bg-white' : 'bg-slate-400'
                        }`}
                      />
                      <span>{t('sellerAutoApprove.toggleLabel')}</span>
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      {t('sellerAutoApprove.targetStatusLabel')}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(['TRIAL', 'ACTIVE'] as const).map((targetOpt) => {
                        const selected = values.autoApproveSellerTargetStatus === targetOpt;
                        return (
                          <button
                            key={targetOpt}
                            type="button"
                            onClick={() => onUpdateField('autoApproveSellerTargetStatus', targetOpt)}
                            className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                              selected
                                ? 'border-indigo-500 bg-white dark:bg-slate-900 ring-1 ring-indigo-500 text-slate-900 dark:text-white'
                                : 'border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
                            }`}
                          >
                            <div className="text-xs font-bold">
                              {targetOpt === 'TRIAL'
                                ? t('sellerAutoApprove.targetTrialLabel')
                                : t('sellerAutoApprove.targetActiveLabel')}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {targetOpt === 'TRIAL'
                                ? t('sellerAutoApprove.targetTrialHint')
                                : t('sellerAutoApprove.targetActiveHint')}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Guide Portal Protection Window Toggle & Hours (Default OFF — digital-first) */}
              <div
                data-testid="admin-guide-protection-config-card"
                className="col-span-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        {t('admOpsAExt.guideProtectionSectionTitle')}
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          values.guideProtectionWindowEnabled
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {values.guideProtectionWindowEnabled
                          ? t('admOpsAExt.toggleStatusOn')
                          : t('admOpsAExt.toggleStatusOff')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                      {t('admOpsAExt.guideProtectionSectionDesc')}
                    </p>
                  </div>
                  <button
                    id="cfg-guide-protection-window-enabled"
                    data-testid="cfg-guide-protection-toggle"
                    type="button"
                    role="switch"
                    aria-checked={values.guideProtectionWindowEnabled}
                    aria-label={t('admOpsAExt.guideProtectionToggleLabel')}
                    onClick={() =>
                      onUpdateField('guideProtectionWindowEnabled', !values.guideProtectionWindowEnabled)
                    }
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                      values.guideProtectionWindowEnabled
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span
                      className={`inline-block w-2 h-2 rounded-full ${
                        values.guideProtectionWindowEnabled ? 'bg-white' : 'bg-slate-400'
                      }`}
                    />
                    <span>{t('admOpsAExt.guideProtectionToggleLabel')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="cfg-guide-digital-hours"
                      className="block text-[11px] font-semibold mb-1 text-slate-800 dark:text-slate-200"
                    >
                      {t('admOpsAExt.guideDigitalHoursLabel')}
                    </label>
                    <input
                      id="cfg-guide-digital-hours"
                      type="number"
                      min={0}
                      max={720}
                      value={Number.isNaN(values.guideDigitalProtectionHours) ? '' : values.guideDigitalProtectionHours}
                      onChange={(e) =>
                        onUpdateField(
                          'guideDigitalProtectionHours',
                          Math.min(720, Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="cfg-guide-physical-hours"
                      className="block text-[11px] font-semibold mb-1 text-slate-800 dark:text-slate-200"
                    >
                      {t('admOpsAExt.guidePhysicalHoursLabel')}
                    </label>
                    <input
                      id="cfg-guide-physical-hours"
                      type="number"
                      min={0}
                      max={720}
                      value={Number.isNaN(values.guidePhysicalProtectionHours) ? '' : values.guidePhysicalProtectionHours}
                      onChange={(e) =>
                        onUpdateField(
                          'guidePhysicalProtectionHours',
                          Math.min(720, Math.max(0, parseInt(e.target.value || '0', 10) || 0))
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              </div>

              {/* SUPER_ADMIN Emergency Security Switches: Admin MCP Writes & Active Defense Telegram Alerts */}
              <div
                data-testid="admin-security-toggles-card"
                className="col-span-full rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/50 dark:bg-slate-950 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      {t('admOpsAExt.securitySwitchesSectionTitle')}
                    </h4>
                  </div>
                  {!canManageSecurityToggles && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{t('pw.superAdminOnly')}</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {t('admOpsAExt.adminMcpWriteToggleTitle')}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                        {t('admOpsAExt.adminMcpWriteToggleDesc')}
                      </p>
                    </div>
                    <button
                      id="cfg-admin-mcp-write-enabled"
                      data-testid="cfg-admin-mcp-write-toggle"
                      type="button"
                      role="switch"
                      disabled={!canManageSecurityToggles}
                      aria-checked={values.adminMcpWriteEnabled}
                      aria-label={t('admOpsAExt.adminMcpWriteToggleTitle')}
                      onClick={() => onUpdateField('adminMcpWriteEnabled', !values.adminMcpWriteEnabled)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        values.adminMcpWriteEnabled
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-rose-600 text-white border-rose-600'
                      }`}
                    >
                      {values.adminMcpWriteEnabled
                        ? t('admOpsAExt.toggleStatusOn')
                        : t('admOpsAExt.toggleStatusOff')}
                    </button>
                  </div>

                  <div className="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {t('admOpsAExt.activeDefenseTgToggleTitle')}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                        {t('admOpsAExt.activeDefenseTgToggleDesc')}
                      </p>
                    </div>
                    <button
                      id="cfg-active-defense-tg-enabled"
                      data-testid="cfg-active-defense-tg-toggle"
                      type="button"
                      role="switch"
                      disabled={!canManageSecurityToggles}
                      aria-checked={values.activeDefenseTelegramAlertsEnabled}
                      aria-label={t('admOpsAExt.activeDefenseTgToggleTitle')}
                      onClick={() =>
                        onUpdateField(
                          'activeDefenseTelegramAlertsEnabled',
                          !values.activeDefenseTelegramAlertsEnabled
                        )
                      }
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        values.activeDefenseTelegramAlertsEnabled
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
                      }`}
                    >
                      {values.activeDefenseTelegramAlertsEnabled
                        ? t('admOpsAExt.toggleStatusOn')
                        : t('admOpsAExt.toggleStatusOff')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* GROUP 1B: QUOTAS, LIFECYCLE & PROMO AUTO-APPROVAL */}
          {activeGroup === 'quotas_promo' && (
            <div
              role="tabpanel"
              id="cfg-panel-quotas_promo"
              aria-labelledby="cfg-tab-quotas_promo"
              className="space-y-5"
            >
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CalendarClock className="w-4 h-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
                  <span>{t('adminMarketplace.quotasPromo.sectionTitle')}</span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('adminMarketplace.quotasPromo.sectionDesc')}
                </p>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.autoProvisionToggle')}
                  </span>
                  <input
                    id="cfg-auto-provision-shop"
                    type="checkbox"
                    checked={values.autoProvisionDefaultShopOnRegister}
                    onChange={(e) => onUpdateField('autoProvisionDefaultShopOnRegister', e.target.checked)}
                    className="w-4 h-4 rounded accent-violet-600 shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.autoApprovePromoToggle')}
                  </span>
                  <input
                    id="cfg-auto-approve-promo"
                    type="checkbox"
                    checked={values.promoAutoApproveEnabled}
                    onChange={(e) => onUpdateField('promoAutoApproveEnabled', e.target.checked)}
                    className="w-4 h-4 rounded accent-violet-600 shrink-0"
                  />
                </label>
              </div>

              {/* Quotas & Lifecycle Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="cfg-trial-product-limit" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.trialProductLimit')}
                  </label>
                  <input
                    id="cfg-trial-product-limit"
                    type="number"
                    min={1}
                    max={100}
                    value={Number.isNaN(values.trialProductLimit) ? '' : values.trialProductLimit}
                    onChange={(e) => onUpdateField('trialProductLimit', parseInt(e.target.value || '0', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-trial-max-images" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.trialMaxImages')}
                  </label>
                  <input
                    id="cfg-trial-max-images"
                    type="number"
                    min={1}
                    max={10}
                    value={Number.isNaN(values.trialMaxImages) ? '' : values.trialMaxImages}
                    onChange={(e) => onUpdateField('trialMaxImages', parseInt(e.target.value || '1', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-trial-order-max" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {walletEnabledState
                      ? t('adminMarketplace.quotasPromo.trialOrderMax')
                      : t('adminMarketplace.quotasPromo.trialOrderMaxVnd')}
                  </label>
                  <input
                    id="cfg-trial-order-max"
                    type="number"
                    min={0}
                    max={100000000}
                    value={Number.isNaN(values.trialOrderMax) ? '' : values.trialOrderMax}
                    onChange={(e) => onUpdateField('trialOrderMax', parseInt(e.target.value || '0', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                    {t('adminMarketplace.quotasPromo.trialOrderMaxHint')}
                  </span>
                </div>

                <div>
                  <label htmlFor="cfg-trial-initial-days" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.trialInitialDays')}
                  </label>
                  <input
                    id="cfg-trial-initial-days"
                    type="number"
                    min={1}
                    max={90}
                    value={Number.isNaN(values.trialInitialDays) ? '' : values.trialInitialDays}
                    onChange={(e) => onUpdateField('trialInitialDays', parseInt(e.target.value || '7', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-extended-threshold-days" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.extendedThresholdDays')}
                  </label>
                  <input
                    id="cfg-extended-threshold-days"
                    type="number"
                    min={1}
                    max={365}
                    value={Number.isNaN(values.extendedThresholdDays) ? '' : values.extendedThresholdDays}
                    onChange={(e) => onUpdateField('extendedThresholdDays', parseInt(e.target.value || '30', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-extended-product-limit" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.extendedProductLimit')}
                  </label>
                  <input
                    id="cfg-extended-product-limit"
                    type="number"
                    min={1}
                    max={500}
                    value={Number.isNaN(values.extendedProductLimit) ? '' : values.extendedProductLimit}
                    onChange={(e) => onUpdateField('extendedProductLimit', parseInt(e.target.value || '20', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-extended-max-images" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.extendedMaxImages')}
                  </label>
                  <input
                    id="cfg-extended-max-images"
                    type="number"
                    min={1}
                    max={10}
                    value={Number.isNaN(values.extendedMaxImages) ? '' : values.extendedMaxImages}
                    onChange={(e) => onUpdateField('extendedMaxImages', parseInt(e.target.value || '9', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-active-product-limit" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.activeProductLimit')}
                  </label>
                  <input
                    id="cfg-active-product-limit"
                    type="number"
                    min={0}
                    max={10000}
                    value={Number.isNaN(values.activeProductLimit) ? '' : values.activeProductLimit}
                    onChange={(e) => onUpdateField('activeProductLimit', parseInt(e.target.value || '0', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                    {t('adminMarketplace.quotasPromo.activeLimitHint')}
                  </span>
                </div>

                <div>
                  <label htmlFor="cfg-active-max-images" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.activeMaxImages')}
                  </label>
                  <input
                    id="cfg-active-max-images"
                    type="number"
                    min={1}
                    max={10}
                    value={Number.isNaN(values.activeMaxImages) ? '' : values.activeMaxImages}
                    onChange={(e) => onUpdateField('activeMaxImages', parseInt(e.target.value || '10', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-promo-max-cap-days" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.promoMaxCapDays')}
                  </label>
                  <input
                    id="cfg-promo-max-cap-days"
                    type="number"
                    min={7}
                    max={365}
                    value={Number.isNaN(values.promoMaxCapDays) ? '' : values.promoMaxCapDays}
                    onChange={(e) => onUpdateField('promoMaxCapDays', parseInt(e.target.value || '60', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-promo-daily-limit" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.dailySubmitLimit')}
                  </label>
                  <input
                    id="cfg-promo-daily-limit"
                    type="number"
                    min={1}
                    max={50}
                    value={Number.isNaN(values.promoDailySubmitLimit) ? '' : values.promoDailySubmitLimit}
                    onChange={(e) => onUpdateField('promoDailySubmitLimit', parseInt(e.target.value || '5', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-promo-min-score" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.minPassScore')}
                  </label>
                  <input
                    id="cfg-promo-min-score"
                    type="number"
                    min={1}
                    max={100}
                    value={Number.isNaN(values.promoMinPassScore) ? '' : values.promoMinPassScore}
                    onChange={(e) => onUpdateField('promoMinPassScore', parseInt(e.target.value || '40', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-promo-audit-hours" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.auditHours')}
                  </label>
                  <input
                    id="cfg-promo-audit-hours"
                    type="number"
                    min={1}
                    max={720}
                    value={Number.isNaN(values.promoAuditHours) ? '' : values.promoAuditHours}
                    onChange={(e) => onUpdateField('promoAuditHours', parseInt(e.target.value || '48', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-promo-max-strikes" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.maxStrikes')}
                  </label>
                  <input
                    id="cfg-promo-max-strikes"
                    type="number"
                    min={1}
                    max={20}
                    value={Number.isNaN(values.promoMaxStrikes) ? '' : values.promoMaxStrikes}
                    onChange={(e) => onUpdateField('promoMaxStrikes', parseInt(e.target.value || '3', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>

                <div>
                  <label htmlFor="cfg-promo-max-shops-author" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.maxShopsPerAuthor')}
                  </label>
                  <input
                    id="cfg-promo-max-shops-author"
                    type="number"
                    min={1}
                    max={20}
                    value={Number.isNaN(values.promoMaxShopsPerAuthor) ? '' : values.promoMaxShopsPerAuthor}
                    onChange={(e) => onUpdateField('promoMaxShopsPerAuthor', parseInt(e.target.value || '2', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              {/* Tier Days Mapping */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {t('adminMarketplace.quotasPromo.tierDaysTitle')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {([
                    { key: 'tier1', labelKey: 'adminMarketplace.quotasPromo.tier1Label' },
                    { key: 'tier2', labelKey: 'adminMarketplace.quotasPromo.tier2Label' },
                    { key: 'tier3', labelKey: 'adminMarketplace.quotasPromo.tier3Label' },
                    { key: 'tier4', labelKey: 'adminMarketplace.quotasPromo.tier4Label' },
                    { key: 'tier5', labelKey: 'adminMarketplace.quotasPromo.tier5Label' },
                  ] as const).map((tier) => (
                    <div key={tier.key}>
                      <label htmlFor={`cfg-promo-${tier.key}`} className="block text-[11px] font-semibold mb-1 text-slate-700 dark:text-slate-300">
                        {t(tier.labelKey)}
                      </label>
                      <input
                        id={`cfg-promo-${tier.key}`}
                        type="number"
                        min={1}
                        max={60}
                        value={Number.isNaN(values.promoTierDays[tier.key]) ? '' : values.promoTierDays[tier.key]}
                        onChange={(e) =>
                          onUpdateField('promoTierDays', {
                            ...values.promoTierDays,
                            [tier.key]: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                          })
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* GROUP 2: SELLER PORTAL UI */}
          {activeGroup === 'seller_ui' && (
            <div
              role="tabpanel"
              id="cfg-panel-seller_ui"
              aria-labelledby="cfg-tab-seller_ui"
              className="space-y-4"
            >
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">{t('sellerPortal.adminTheme.sectionTitle')}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('sellerPortal.adminTheme.sectionDesc')}</p>
              </div>

              <div>
                <label className="block font-semibold mb-2 text-slate-800 dark:text-slate-200">{t('sellerPortal.adminTheme.presetLabel')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {([
                    { id: 'shopee_orange', hex: '#ee4d2d', labelKey: 'sellerPortal.adminTheme.presetShopeeOrange' },
                    { id: 'enterprise_indigo', hex: '#2563eb', labelKey: 'sellerPortal.adminTheme.presetEnterpriseIndigo' },
                    { id: 'emerald_fintech', hex: '#059669', labelKey: 'sellerPortal.adminTheme.presetEmeraldFintech' },
                    { id: 'royal_violet', hex: '#7c3aed', labelKey: 'sellerPortal.adminTheme.presetRoyalViolet' },
                  ] as const).map((preset) => {
                    const selected = values.sellerPortalThemePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onUpdateField('sellerPortalThemePreset', preset.id)}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                          selected
                            ? 'border-violet-500 bg-violet-500/10 ring-1 ring-violet-500 font-bold text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full shrink-0 border border-black/15 shadow-sm"
                          style={{ backgroundColor: preset.hex }}
                          aria-hidden="true"
                        />
                        <span className="text-xs truncate">{t(preset.labelKey)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none py-1">
                <input
                  type="checkbox"
                  checked={values.sellerPortalAllowDarkMode}
                  onChange={(e) => onUpdateField('sellerPortalAllowDarkMode', e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-violet-600"
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">{t('sellerPortal.adminTheme.allowDarkModeLabel')}</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-seller-banner-vi" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('sellerPortal.adminTheme.bannerViLabel')}
                  </label>
                  <input
                    id="cfg-seller-banner-vi"
                    type="text"
                    maxLength={300}
                    value={values.sellerPortalBannerVi}
                    onChange={(e) => onUpdateField('sellerPortalBannerVi', e.target.value)}
                    placeholder={t('sellerPortal.adminTheme.bannerPlaceholderVi')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label htmlFor="cfg-seller-banner-en" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('sellerPortal.adminTheme.bannerEnLabel')}
                  </label>
                  <input
                    id="cfg-seller-banner-en"
                    type="text"
                    maxLength={300}
                    value={values.sellerPortalBannerEn}
                    onChange={(e) => onUpdateField('sellerPortalBannerEn', e.target.value)}
                    placeholder={t('sellerPortal.adminTheme.bannerPlaceholderEn')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* GROUP 3: TRUST & DAILY BILLING */}
          {activeGroup === 'trust_billing' && (
            <div
              role="tabpanel"
              id="cfg-panel-trust_billing"
              aria-labelledby="cfg-tab-trust_billing"
              className="space-y-4"
            >
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                  <span>{t('trust.adminConfig.sectionTitle')}</span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('trust.adminConfig.sectionDesc')}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cfg-trust-min-order" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('trust.adminConfig.minOrderCoreLabel')}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="cfg-trust-min-order"
                      type="number"
                      min={0}
                      max={10000000}
                      step={1000}
                      value={Number.isNaN(values.trustMinOrderCore) ? '' : values.trustMinOrderCore}
                      onChange={(e) => onUpdateField('trustMinOrderCore', parseInt(e.target.value || '0', 10))}
                      className="w-full pl-3 pr-14 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                    />
                    <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                      Core
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                    {t('trust.adminConfig.minOrderCoreHint')}
                  </span>
                </div>
                <div>
                  <label htmlFor="cfg-trust-daily-billing" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('trust.adminConfig.dailyBillingMinLabel')}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="cfg-trust-daily-billing"
                      type="number"
                      min={0}
                      max={10000000}
                      step={1000}
                      value={Number.isNaN(values.trustDailyBillingMinVnd) ? '' : values.trustDailyBillingMinVnd}
                      onChange={(e) => onUpdateField('trustDailyBillingMinVnd', parseInt(e.target.value || '0', 10))}
                      className="w-full pl-3 pr-14 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                    />
                    <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                      {t('sellerConfigPanel.currencyVnd')}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                    {t('trust.adminConfig.dailyBillingMinHint')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* GROUP 4: HOLIDAY THEMES */}
          {activeGroup === 'holiday' && (
            <div
              role="tabpanel"
              id="cfg-panel-holiday"
              aria-labelledby="cfg-tab-holiday"
              className="space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" aria-hidden="true" />
                    <span>{t('holidayThemes.admin.sectionTitle')}</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('holidayThemes.admin.sectionDesc')}</p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 w-fit ${
                    gatePreview.allowed
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                  }`}
                >
                  {holidayStatusText}
                </span>
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none py-1">
                <input
                  type="checkbox"
                  checked={values.holidayThemesEnabled}
                  onChange={(e) => onUpdateField('holidayThemesEnabled', e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 accent-violet-600"
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">{t('holidayThemes.admin.enableToggle')}</span>
              </label>

              <div className="space-y-2">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">{t('holidayThemes.admin.modeLabel')}</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {([
                    { id: 'always', labelKey: 'holidayThemes.admin.modeAlways' },
                    { id: 'scheduled', labelKey: 'holidayThemes.admin.modeScheduled' },
                    { id: 'off', labelKey: 'holidayThemes.admin.modeOff' },
                  ] as const).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateField('holidayScheduleMode', m.id)}
                      className={`px-3 py-2.5 rounded-xl border text-left text-xs transition cursor-pointer ${
                        values.holidayScheduleMode === m.id
                          ? 'border-violet-500 bg-violet-500/10 ring-1 ring-violet-500 font-bold text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium'
                      }`}
                    >
                      {t(m.labelKey)}
                    </button>
                  ))}
                </div>
              </div>

              {values.holidayScheduleMode === 'scheduled' && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label htmlFor="cfg-holiday-from" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                        {t('holidayThemes.admin.activeFromLabel')}
                      </label>
                      <input
                        id="cfg-holiday-from"
                        type="datetime-local"
                        value={values.holidayActiveFrom}
                        onChange={(e) => onUpdateField('holidayActiveFrom', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="cfg-holiday-until" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                        {t('holidayThemes.admin.activeUntilLabel')}
                      </label>
                      <input
                        id="cfg-holiday-until"
                        type="datetime-local"
                        value={values.holidayActiveUntil}
                        onChange={(e) => onUpdateField('holidayActiveUntil', e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const now = new Date();
                        const end = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
                        onUpdateField('holidayActiveFrom', isoToDatetimeLocal(now.toISOString()));
                        onUpdateField('holidayActiveUntil', isoToDatetimeLocal(end.toISOString()));
                      }}
                      className="px-2.5 py-1 rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300 border border-violet-500/25 text-[11px] font-bold hover:bg-violet-500/20 cursor-pointer"
                    >
                      {t('holidayThemes.admin.quick7Days')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateField('holidayActiveFrom', '');
                        onUpdateField('holidayActiveUntil', '');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {t('holidayThemes.admin.clearSchedule')}
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">{t('holidayThemes.admin.allowedPresetsLabel')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {HOLIDAY_BANNER_PRESETS.map((hp) => {
                    const checked = values.holidayAllowedPresets.includes(hp.id as HolidayBannerPresetId);
                    return (
                      <label
                        key={hp.id}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition ${
                          checked
                            ? 'border-violet-500/50 bg-violet-500/5 font-semibold text-slate-900 dark:text-white'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const id = hp.id as HolidayBannerPresetId;
                            const next = e.target.checked
                              ? Array.from(new Set([...values.holidayAllowedPresets, id]))
                              : values.holidayAllowedPresets.filter((x) => x !== id);
                            onUpdateField('holidayAllowedPresets', next);
                          }}
                          className="w-3.5 h-3.5 rounded accent-violet-600"
                        />
                        <span className="truncate">
                          {HOLIDAY_PRESET_KEY_MAP[hp.id as HolidayBannerPresetId]
                            ? t(HOLIDAY_PRESET_KEY_MAP[hp.id as HolidayBannerPresetId])
                            : pickBilingualRecordField(language, hp.labelVi, hp.labelEn)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Single Sticky Save Bar */}
        <div
          className={`sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5 transition-colors ${
            totalDirtyCount > 0
              ? 'border-violet-500/35 bg-violet-50/95 dark:bg-slate-900/95 backdrop-blur-sm'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/80'
          }`}
        >
          <div className="text-xs text-slate-600 dark:text-slate-400">
            {totalDirtyCount > 0 ? (
              <span className="font-semibold text-violet-700 dark:text-violet-300">
                {t('sellerConfigPanel.saveBarDirty', { count: String(totalDirtyCount) })}
              </span>
            ) : (
              <span>
                {t('sellerConfigPanel.saveBarClean')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {totalDirtyCount > 0 && (
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => {
                  setValidationError(null);
                  onResetToSaved();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('sellerConfigPanel.discardBtn')}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold shadow-sm disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {savingConfig ? t('sellerConfigPanel.savingBtn') : t('sellerConfigPanel.saveBtn')}
              </span>
            </button>
          </div>
        </div>
      </form>

      <AccessibleModalShell
        isOpen={pendingWalletTarget !== null}
        onClose={() => {
          if (!savingWalletSwitch) setPendingWalletTarget(null);
        }}
        labelledBy="platform-wallet-killswitch-dialog-title"
        disableDismiss={savingWalletSwitch}
        backdropTone="dark"
        containerClassName="items-center justify-center p-4"
        panelClassName="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 text-slate-900 dark:text-white shadow-2xl space-y-4 text-xs"
      >
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
            <Wallet className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3
              id="platform-wallet-killswitch-dialog-title"
              className="text-sm font-extrabold text-slate-900 dark:text-white"
            >
              {pendingWalletTarget ? t('pw.dialogEnableTitle') : t('pw.dialogDisableTitle')}
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {pendingWalletTarget ? t('pw.dialogEnableCloses') : t('pw.dialogDisableCloses')}
            </p>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold leading-relaxed">
              {t('pw.dialogStaysOpen')}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            disabled={savingWalletSwitch}
            onClick={() => setPendingWalletTarget(null)}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold cursor-pointer disabled:opacity-50"
          >
            {t('pw.cancelBtn')}
          </button>
          <button
            type="button"
            data-testid="platform-wallet-killswitch-confirm-btn"
            disabled={savingWalletSwitch}
            onClick={handleConfirmWalletSwitch}
            className={`px-4 py-2 rounded-xl text-white font-extrabold cursor-pointer disabled:opacity-50 ${
              pendingWalletTarget
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-rose-600 hover:bg-rose-700'
            }`}
          >
            {t('pw.confirmBtn')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};

export default SellerMarketplaceConfigPanel;
