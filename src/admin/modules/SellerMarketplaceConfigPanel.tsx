import React, { useMemo, useRef, useState } from 'react';
import {
  Sliders,
  ShieldCheck,
  Palette,
  Sparkles,
  RotateCcw,
  Save,
  AlertCircle,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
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

export interface MarketplaceConfigValues {
  trialProductLimit: number;
  trialOrderMax: number;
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
}

export interface SellerMarketplaceConfigPanelProps {
  values: MarketplaceConfigValues;
  savedSnapshot: MarketplaceConfigValues;
  savingConfig: boolean;
  canManageAutoApproveSeller?: boolean;
  onUpdateField: <K extends keyof MarketplaceConfigValues>(
    key: K,
    value: MarketplaceConfigValues[K]
  ) => void;
  onResetToSaved: () => void;
  onSubmitConfig: (e: React.FormEvent) => void;
  isoToDatetimeLocal: (isoStr: string) => string;
  datetimeLocalToIso: (localVal: string) => string;
}

type ConfigGroupId = 'finance' | 'seller_ui' | 'trust_billing' | 'holiday';

const GROUP_FIELD_MAP: Record<ConfigGroupId, Array<keyof MarketplaceConfigValues>> = {
  finance: [
    'trialProductLimit',
    'trialOrderMax',
    'batchFreezeErrorRate',
    'minBatchSize',
    'holdHours',
    'feeRate',
    'withdrawThreshold',
    'testSellerIds',
    'maxRejectedDisputes30d',
    'autoApproveSellerEnabled',
    'autoApproveSellerTargetStatus',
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
  return a !== b;
}

const SellerMarketplaceConfigPanel: React.FC<SellerMarketplaceConfigPanelProps> = ({
  values,
  savedSnapshot,
  savingConfig,
  canManageAutoApproveSeller = false,
  onUpdateField,
  onResetToSaved,
  onSubmitConfig,
  isoToDatetimeLocal,
  datetimeLocalToIso,
}) => {
  const { language, t } = useLanguage();
  const isEn = language === 'en';
  const [activeGroup, setActiveGroup] = useState<ConfigGroupId>('finance');
  const [validationError, setValidationError] = useState<{
    fieldId: string;
    message: string;
  } | null>(null);
  const tabRefs = useRef<Record<ConfigGroupId, HTMLButtonElement | null>>({
    finance: null,
    seller_ui: null,
    trust_billing: null,
    holiday: null,
  });

  const groupDirtyCounts = useMemo(() => {
    const counts: Record<ConfigGroupId, number> = {
      finance: 0,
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
        return isFieldDirty(field, values, savedSnapshot);
      }).length;
    });
    return counts;
  }, [values, savedSnapshot, canManageAutoApproveSeller]);

  const totalDirtyCount =
    groupDirtyCounts.finance +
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
      label: isEn ? 'Limits & Finance' : 'Hạn mức & Tài chính',
      icon: Sliders,
    },
    {
      id: 'seller_ui',
      label: isEn ? 'Seller Portal UI' : 'Giao diện Seller',
      icon: Palette,
    },
    {
      id: 'trust_billing',
      label: isEn ? 'Trust & Daily Billing' : 'Uy tín & Cước định kỳ',
      icon: ShieldCheck,
    },
    {
      id: 'holiday',
      label: isEn ? 'Holiday Themes' : 'Chủ đề Lễ hội',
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
        ok: Number.isFinite(values.trialProductLimit) && values.trialProductLimit >= 1 && values.trialProductLimit <= 50,
        group: 'finance',
        fieldId: 'cfg-trial-product-limit',
        message: isEn ? 'Trial product limit must be between 1 and 50.' : 'Giới hạn sản phẩm thử việc phải từ 1 đến 50.',
      },
      {
        ok: Number.isFinite(values.trialOrderMax) && values.trialOrderMax >= 10 && values.trialOrderMax <= 5000,
        group: 'finance',
        fieldId: 'cfg-trial-order-max',
        message: isEn ? 'Trial max value must be between 10 and 5,000 Core.' : 'Giá trị tối đa mỗi sản phẩm TRIAL phải từ 10 đến 5.000 Core.',
      },
      {
        ok: Number.isFinite(values.batchFreezeErrorRate) && values.batchFreezeErrorRate >= 0.05 && values.batchFreezeErrorRate <= 1,
        group: 'finance',
        fieldId: 'cfg-batch-freeze-rate',
        message: isEn ? 'Batch freeze error ratio must be between 0.05 and 1.00.' : 'Tỷ lệ lỗi đóng băng lô phải từ 0.05 đến 1.00.',
      },
      {
        ok: Number.isFinite(values.minBatchSize) && values.minBatchSize >= 2 && values.minBatchSize <= 50,
        group: 'finance',
        fieldId: 'cfg-min-batch-size',
        message: isEn ? 'Minimum batch size must be between 2 and 50 codes.' : 'Quy mô lô tối thiểu phải từ 2 đến 50 mã.',
      },
      {
        ok: Number.isFinite(values.holdHours) && values.holdHours >= 0 && values.holdHours <= 720,
        group: 'finance',
        fieldId: 'cfg-hold-hours',
        message: isEn ? 'Escrow hold hours must be between 0 and 720 hours.' : 'Thời gian giữ tiền phải từ 0 đến 720 giờ.',
      },
      {
        ok: Number.isFinite(values.feeRate) && values.feeRate >= 0 && values.feeRate <= 0.5,
        group: 'finance',
        fieldId: 'cfg-fee-rate',
        message: isEn ? 'Platform fee ratio must be between 0 and 0.50 (50%).' : 'Tỷ lệ phí sàn phải từ 0 đến 0.50 (50%).',
      },
      {
        ok: Number.isFinite(values.withdrawThreshold) && values.withdrawThreshold >= 1 && values.withdrawThreshold <= 100000,
        group: 'finance',
        fieldId: 'cfg-withdraw-threshold',
        message: isEn ? 'Manual withdrawal approval threshold must be between 1 and 100,000 Core.' : 'Ngưỡng rút duyệt tay phải từ 1 đến 100.000 Core.',
      },
      {
        ok: Number.isFinite(values.maxRejectedDisputes30d) && values.maxRejectedDisputes30d >= 1 && values.maxRejectedDisputes30d <= 20,
        group: 'finance',
        fieldId: 'cfg-max-rejected-disputes',
        message: isEn ? 'Rejected dispute abuse threshold must be between 1 and 20.' : 'Ngưỡng khiếu nại bị từ chối phải từ 1 đến 20.',
      },
      {
        ok: Number.isFinite(values.trustMinOrderCore) && values.trustMinOrderCore >= 0 && values.trustMinOrderCore <= 10000000,
        group: 'trust_billing',
        fieldId: 'cfg-trust-min-order',
        message: isEn ? 'Minimum order threshold for trust score must be >= 0 Core.' : 'Ngưỡng đơn tối thiểu tính điểm uy tín phải >= 0 Core.',
      },
      {
        ok: Number.isFinite(values.trustDailyBillingMinVnd) && values.trustDailyBillingMinVnd >= 0 && values.trustDailyBillingMinVnd <= 10000000,
        group: 'trust_billing',
        fieldId: 'cfg-trust-daily-billing',
        message: isEn ? 'Minimum daily billing threshold must be >= 0 VND.' : 'Ngưỡng cước ngày tối thiểu phải >= 0 VNĐ.',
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
                {isEn
                  ? 'Marketplace Limits, Finance & Portal Configuration'
                  : 'Cấu Hình Hạn Mức, Tài Chính & Giao Diện Sàn TMĐT'}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Settings are organized into 4 focused groups. Unsaved edits persist while switching tabs until saved.'
                : 'Các thông số được chia thành 4 nhóm rõ ràng. Thay đổi chưa lưu được giữ nguyên khi chuyển qua lại giữa các nhóm.'}
            </p>
          </div>
          {totalDirtyCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
              {isEn ? `${totalDirtyCount} unsaved change(s)` : `${totalDirtyCount} thay đổi chưa lưu`}
            </span>
          )}
        </div>

        <div
          role="tablist"
          aria-label={isEn ? 'Platform configuration groups' : 'Nhóm cấu hình sàn TMĐT'}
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
                <label htmlFor="cfg-trial-product-limit" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Trial Store Product Limit (TRIAL)' : 'Giới Hạn Sản Phẩm Thử Việc (TRIAL)'}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-trial-product-limit"
                    type="number"
                    min={1}
                    max={50}
                    value={Number.isNaN(values.trialProductLimit) ? '' : values.trialProductLimit}
                    onChange={(e) => onUpdateField('trialProductLimit', parseInt(e.target.value, 10))}
                    className="w-full pl-3 pr-14 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                    {isEn ? 'items' : 'SP'}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {isEn
                    ? `TRIAL stores may list up to ${values.trialProductLimit || 0} products.`
                    : `Gian hàng thử việc chỉ được đăng tối đa ${values.trialProductLimit || 0} sản phẩm.`}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-trial-order-max" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Max Product Price for TRIAL' : 'Giá Trị Tối Đa Mỗi Sản Phẩm TRIAL'}
                </label>
                <div className="relative flex items-center">
                  <input
                    id="cfg-trial-order-max"
                    type="number"
                    min={10}
                    max={5000}
                    value={Number.isNaN(values.trialOrderMax) ? '' : values.trialOrderMax}
                    onChange={(e) => onUpdateField('trialOrderMax', parseInt(e.target.value, 10))}
                    className="w-full pl-3 pr-14 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 pointer-events-none">
                    Core
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {isEn
                    ? `TRIAL listings cannot exceed ${(values.trialOrderMax || 0).toLocaleString('en-US')} Core.`
                    : `Sản phẩm gian hàng TRIAL không được đặt giá vượt quá ${(values.trialOrderMax || 0).toLocaleString('vi-VN')} Core.`}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-batch-freeze-rate" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Code Batch Auto-Freeze Error Ratio' : 'Tỷ Lệ Lỗi Đóng Băng Lô Mã Code'}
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
                  {isEn
                    ? `Auto-freezes remaining codes when batch error rate hits ${Math.round((values.batchFreezeErrorRate || 0) * 100)}%.`
                    : `Đạt tỷ lệ lỗi ${Math.round((values.batchFreezeErrorRate || 0) * 100)}% sẽ tự động đóng băng mã còn lại.`}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-min-batch-size" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Minimum Batch Size for Freeze Check' : 'Quy Mô Lô Tối Thiểu Để Xét Đóng Băng'}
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
                    {isEn ? 'codes' : 'mã'}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {isEn
                    ? `Applies freeze protection to batches with at least ${values.minBatchSize || 0} codes.`
                    : `Áp dụng cho lô nạp có từ ${values.minBatchSize || 0} mã trở lên.`}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-hold-hours" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Default Escrow Hold Window (§6.1)' : 'Thời Gian Giữ Tiền Chung (§6.1)'}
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
                    {isEn ? 'hrs' : 'giờ'}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {isEn
                    ? 'Baseline: 168 hrs (7 days). Auto-releases into available balance upon expiry.'
                    : 'Mặc định: 168 giờ (7 ngày). Tự động giải ngân sang số dư khả dụng khi hết hạn.'}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-fee-rate" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Platform Fee Ratio — Mode A (§6.3)' : 'Tỷ Lệ Phí Sàn Chế Độ A (§6.3)'}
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
                  {isEn
                    ? `Baseline: 0.05 (${Math.round((values.feeRate || 0) * 100)}%). Deducted upon ledger release.`
                    : `Mặc định: 0.05 (${Math.round((values.feeRate || 0) * 100)}%). Khấu trừ lúc giải ngân vào sổ cái.`}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-withdraw-threshold" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Manual Withdrawal Review Threshold (§8)' : 'Ngưỡng Rút Tiền Cần Duyệt Tay (§8)'}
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
                  {isEn
                    ? `Withdrawals above ${(values.withdrawThreshold || 0).toLocaleString('en-US')} Core require manual admin review.`
                    : `Yêu cầu rút vượt ${(values.withdrawThreshold || 0).toLocaleString('vi-VN')} Core cần Admin duyệt thủ công.`}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-max-rejected-disputes" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Rejected Dispute Abuse Flag (30d) (§B)' : 'Ngưỡng Khiếu Nại Từ Chối Gắn Cờ (30 Ngày)'}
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
                    {isEn ? 'cases' : 'lần'}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 block">
                  {isEn
                    ? `Flags buyers with ${values.maxRejectedDisputes30d || 0}+ rejected disputes in 30 days.`
                    : `Tự động gắn cờ lạm dụng khi người mua có từ ${values.maxRejectedDisputes30d || 0} khiếu nại bị từ chối trong 30 ngày.`}
                </span>
              </div>

              <div>
                <label htmlFor="cfg-test-seller-ids" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                  {isEn ? 'Direct Real-Money Pilot Seller IDs (§1.11)' : 'Gian Hàng Thử Nghiệm Tiền Thật QR (§1.11)'}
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
                  {isEn
                    ? 'Comma-separated seller IDs enabled for direct QR checkout; others use Core Wallet.'
                    : 'Chỉ các gian hàng trong danh sách này mới mở thanh toán QR tiền thật; các shop khác bán qua ví Core.'}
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
                      {isEn ? 'VND' : 'VNĐ'}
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
                        <span className="truncate">{isEn ? hp.labelEn : hp.labelVi}</span>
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
                {isEn
                  ? `${totalDirtyCount} setting(s) modified across groups — click Save to apply to Cloudflare D1.`
                  : `Đang có ${totalDirtyCount} thay đổi chưa lưu — bấm Lưu để đồng bộ lên Cloudflare D1.`}
              </span>
            ) : (
              <span>
                {isEn
                  ? 'All platform settings match the latest saved configuration.'
                  : 'Tất cả thông số đang khớp với cấu hình đã lưu gần nhất.'}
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
                <span>{isEn ? 'Discard' : 'Hoàn tác'}</span>
              </button>
            )}
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold shadow-sm disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {savingConfig
                  ? isEn
                    ? 'Saving...'
                    : 'Đang lưu...'
                  : isEn
                  ? 'Save Platform Settings'
                  : 'Lưu Thiết Lập Sàn TMĐT'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

export default SellerMarketplaceConfigPanel;
