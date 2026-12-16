import React, { useState, useEffect } from 'react';
import {
  X,
  Ticket,
  Store,
  Zap,
  Check,
  AlertCircle,
  Sparkles,
  Copy,
  ArrowRight,
} from 'lucide-react';
import {
  voucherService,
  VoucherItem,
  VoucherStackingResult,
} from '../../services/voucherService';
import { formatCurrency, resolveBcp47Locale } from '../../utils/formatUtils';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';

interface ShopeeCouponModalProps {
  isOpen: boolean;
  onClose: () => void;
  productTotal: number;
  shippingFee?: number;
  isPhysical?: boolean;
  sellerId?: string;
  initialPlatformVoucher?: VoucherItem | null;
  initialShopVoucher?: VoucherItem | null;
  onApply: (platformVoucher: VoucherItem | null, shopVoucher: VoucherItem | null) => void;
  onVisitShop?: (sellerSlug: string) => void;
}

export const ShopeeCouponModal: React.FC<ShopeeCouponModalProps> = ({
  isOpen,
  onClose,
  productTotal,
  shippingFee = 0,
  isPhysical = false,
  sellerId,
  initialPlatformVoucher = null,
  initialShopVoucher = null,
  onApply,
  onVisitShop,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const [activeTab, setActiveTab] = useState<'platform' | 'shop'>(() =>
    platformWalletEnabled ? 'platform' : 'shop'
  );
  const [selectedPlatform, setSelectedPlatform] = useState<VoucherItem | null>(initialPlatformVoucher);
  const [selectedShop, setSelectedShop] = useState<VoucherItem | null>(initialShopVoucher);
  const [manualCode, setManualCode] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [, setSyncTick] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setSelectedPlatform(platformWalletEnabled ? (initialPlatformVoucher || null) : null);
      setSelectedShop(initialShopVoucher || null);
      setManualCode('');
      setInputError(null);
      setActiveTab(platformWalletEnabled ? 'platform' : 'shop');
      voucherService
        .fetchVouchersFromApi({ activeOnly: true, includeShop: true })
        .then(() => setSyncTick((x) => x + 1))
        .catch(() => {});
    }
  }, [isOpen, initialPlatformVoucher, initialShopVoucher, platformWalletEnabled]);

  if (!isOpen) return null;

  const { platformVouchers, shopVouchers } = voucherService.evaluateVouchers({
    productTotal,
    isPhysical,
    sellerId,
  });

  const stackingPreview: VoucherStackingResult = voucherService.calculateStacking({
    productTotal,
    shippingFee,
    platformVoucher: selectedPlatform,
    shopVoucher: selectedShop,
  });

  const handleApplyManualCode = () => {
    setInputError(null);
    if (!manualCode.trim()) {
      setInputError(t('voucherHub.errEmpty'));
      return;
    }

    const found = voucherService.getByCode(manualCode);
    if (!found) {
      setInputError(t('voucherHub.errNotFound'));
      return;
    }
    if (!platformWalletEnabled && found.voucherType !== 'shop') {
      setInputError(t('pw.errPlatformVoucherRequiresWallet'));
      return;
    }
    if (found.voucherType === 'shop' && sellerId && found.sellerId && found.sellerId !== sellerId) {
      setInputError(t('voucherManualErr.wrongShop'));
      return;
    }
    if (found.totalUsage > 0 && Number(found.usedCount || 0) >= found.totalUsage) {
      setInputError(t('voucherManualErr.exhausted'));
      return;
    }
    const nowMs = Date.now();
    const startMs = found.startDate ? Date.parse(found.startDate) : NaN;
    const endMs = found.endDate ? Date.parse(found.endDate) : NaN;
    if (!found.isActive || (Number.isFinite(startMs) && nowMs < startMs) || (Number.isFinite(endMs) && nowMs > endMs)) {
      setInputError(t('voucherManualErr.expired'));
      return;
    }

    if (found.scopeType === 'physical_only' && !isPhysical) {
      setInputError(t('voucherHub.errPhysicalOnly'));
      return;
    }
    if (found.scopeType === 'digital_only' && isPhysical) {
      setInputError(t('voucherHub.errDigitalOnly'));
      return;
    }
    if (productTotal < found.minOrderValue) {
      setInputError(t('voucherHub.errMinOrder', { amount: formatCurrency(found.minOrderValue, language) }));
      return;
    }

    if (found.voucherType === 'shop') {
      setSelectedShop(found);
      setActiveTab('shop');
    } else {
      setSelectedPlatform(found);
      setActiveTab('platform');
    }
    setManualCode('');
  };

  const handleCopyCode = (code: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1500);
  };

  const renderVoucherCard = (
    item: { voucher: VoucherItem; eligible: boolean; diffNeeded: number },
    tier: 'platform' | 'shop'
  ) => {
    const { voucher, eligible, diffNeeded } = item;
    const isSelected =
      tier === 'platform' ? selectedPlatform?.id === voucher.id : selectedShop?.id === voucher.id;
    const toggle = () => {
      if (!eligible) return;
      if (tier === 'platform') {
        setSelectedPlatform(isSelected ? null : voucher);
      } else {
        setSelectedShop(isSelected ? null : voucher);
      }
    };

    const gradientClass =
      tier === 'platform'
        ? 'from-[#ee4d2d] to-orange-600'
        : 'from-indigo-600 to-violet-700';

    const selectedRingClass =
      tier === 'platform'
        ? 'bg-orange-50/40 dark:bg-orange-950/30 border-[#ee4d2d] shadow-md ring-1 ring-[#ee4d2d]'
        : 'bg-indigo-50/40 dark:bg-indigo-950/30 border-indigo-500 shadow-md ring-1 ring-indigo-500';

    const usagePct =
      voucher.totalUsage > 0
        ? Math.min(100, Math.round(((voucher.usedCount || 0) / voucher.totalUsage) * 100))
        : 0;

    return (
      <div
        key={voucher.id}
        onClick={toggle}
        className={`relative rounded-xl border transition-all overflow-hidden flex ${
          !eligible
            ? 'opacity-65 bg-slate-100 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 cursor-not-allowed'
            : isSelected
              ? `${selectedRingClass} cursor-pointer`
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-orange-300 dark:hover:border-orange-700 cursor-pointer'
        }`}
      >
        {/* Left Coupon Notch */}
        <div
          className={`w-24 sm:w-28 p-3 bg-gradient-to-br ${gradientClass} text-white flex flex-col items-center justify-center text-center shrink-0 border-r border-dashed border-white/40`}
        >
          {tier === 'platform' ? (
            <Zap className="w-5 h-5 mb-1" />
          ) : (
            <Store className="w-5 h-5 mb-1" />
          )}
          <span className="text-[10px] uppercase font-bold tracking-wider leading-tight">
            {voucher.badgeText || (tier === 'platform' ? t('voucherHub.scopeDigital') : 'SHOP')}
          </span>
          <span className="text-xs font-extrabold mt-1">
            {voucher.discountType === 'fixed'
              ? formatCurrency(voucher.discountValue, language)
              : t('voucherHub.offPercent', { val: voucher.discountValue })}
          </span>
        </div>

        {/* Right Coupon Info */}
        <div className="flex-1 p-3 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white leading-tight truncate">
                    {voucher.title}
                  </h4>
                  {tier === 'shop' && voucher.isFeaturedOnMall && (
                    <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-[#ee4d2d] text-[9px] font-extrabold shrink-0">
                      {t('voucherHub.featuredOnMallBadge')}
                    </span>
                  )}
                </div>
                {voucher.sellerName && (
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 truncate">
                      {voucher.sellerName}
                    </span>
                    {tier === 'shop' && voucher.sellerSlug && onVisitShop && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClose();
                          onVisitShop(voucher.sellerSlug!);
                        }}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-[#ee4d2d] hover:underline cursor-pointer"
                      >
                        <span>{t('voucherHub.goToShopBtn')}</span>
                        <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => handleCopyCode(voucher.code, e)}
                  className="p-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
                  title={voucher.code}
                >
                  {copiedCode === voucher.code ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
                <div
                  className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                    isSelected
                      ? tier === 'platform'
                        ? 'bg-[#ee4d2d] border-[#ee4d2d] text-white'
                        : 'bg-indigo-600 border-indigo-600 text-white'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {isSelected && <Check className="w-3 h-3" />}
                </div>
              </div>
            </div>

            {voucher.description && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                {voucher.description}
              </p>
            )}

            <div className="flex items-center gap-2 flex-wrap mt-1.5 text-[10px] text-slate-500 dark:text-slate-400">
              <span>
                {voucher.minOrderValue > 0
                  ? t('voucherHub.minOrder', { amount: formatCurrency(voucher.minOrderValue, language) })
                  : t('voucherHub.noMinOrder')}
              </span>
              {voucher.discountType === 'percent' && voucher.maxDiscount && (
                <span>• {t('voucherHub.maxCap', { amount: formatCurrency(voucher.maxDiscount, language) })}</span>
              )}
              {tier === 'shop' && voucher.firstShopOrderOnly && (
                <span className="px-1.5 py-0.2 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 font-semibold">
                  {t('voucherHub.firstOrderOnlyTag')}
                </span>
              )}
              {tier === 'shop' && Number(voucher.minQty || 1) >= 2 && (
                <span className="px-1.5 py-0.2 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-semibold">
                  {t('voucherHub.comboQtyTag', { qty: voucher.minQty })}
                </span>
              )}
              {tier === 'shop' && voucher.startDate && voucher.endDate && (
                <span className="px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 font-semibold">
                  {t('voucherHub.flashDropTag')}
                </span>
              )}
              {voucher.endDate && (
                <span>
                  •{' '}
                  {t('voucherHub.expiryLabel', {
                    date: new Date(voucher.endDate).toLocaleDateString(resolveBcp47Locale(language)),
                  })}
                </span>
              )}
            </div>
          </div>

          <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2">
            {eligible ? (
              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>{t('voucherHub.eligibleBadge')}</span>
              </span>
            ) : (
              <span className="text-[11px] font-medium text-rose-500">
                {t('voucherHub.buyMoreNeeded', { amount: formatCurrency(diffNeeded, language) })}
              </span>
            )}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] text-slate-400">
                {t('voucherHub.usedProgress', { used: voucher.usedCount, limit: voucher.totalUsage })} ({usagePct}%)
              </span>
              <code className="text-[10px] font-mono font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                {voucher.code}
              </code>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="shopee-coupon-modal-title"
      backdropTone="dark"
      containerClassName="items-center justify-center p-3 sm:p-4"
      panelClassName="relative w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
    >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-orange-500 to-[#ee4d2d] text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white shrink-0">
              <Ticket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 id="shopee-coupon-modal-title" className="font-bold text-base sm:text-lg leading-tight truncate">{t('voucherHub.title')}</h3>
              <p className="text-xs text-white/85 truncate">{t('voucherHub.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('voucherHub.cancelBtn')}
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Manual Code Input */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                placeholder={t('voucherHub.inputPlaceholder')}
                value={manualCode}
                onChange={(e) => {
                  setManualCode(e.target.value.toUpperCase());
                  setInputError(null);
                }}
                onKeyDown={(e) => e.key === 'Enter' && handleApplyManualCode()}
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm uppercase rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-[#ee4d2d]"
              />
            </div>
            <button
              type="button"
              onClick={handleApplyManualCode}
              disabled={!manualCode.trim()}
              className="px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-all shrink-0 cursor-pointer"
            >
              {t('voucherHub.applyBtn')}
            </button>
          </div>
          {inputError && (
            <div className="mt-2 text-xs text-rose-500 flex items-center gap-1.5 animate-fadeIn">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{inputError}</span>
            </div>
          )}
        </div>

        {/* Two-Tier Tabs: Tab 1 (Default) Platform & Digital Deals -> Tab 2 Shop Vouchers */}
        <div className={`grid ${platformWalletEnabled ? 'grid-cols-2' : 'grid-cols-1'} border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900`}>
          {platformWalletEnabled && (
          <button
            type="button"
            onClick={() => setActiveTab('platform')}
            className={`py-3 px-3 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-all cursor-pointer ${
              activeTab === 'platform'
                ? 'border-[#ee4d2d] text-[#ee4d2d] bg-orange-50/50 dark:bg-orange-950/20'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Zap className="w-4 h-4 shrink-0" />
            <span className="truncate">{t('voucherHub.tabPlatform')}</span>
            {selectedPlatform && <Check className="w-3.5 h-3.5 shrink-0" />}
          </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('shop')}
            className={`py-3 px-3 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-all cursor-pointer ${
              activeTab === 'shop'
                ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/20'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Store className="w-4 h-4 shrink-0" />
            <span className="truncate">{t('voucherHub.tabShop')}</span>
            {selectedShop && <Check className="w-3.5 h-3.5 shrink-0" />}
          </button>
        </div>

        {/* Voucher List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-100/60 dark:bg-slate-950 min-h-[220px]">
          {platformWalletEnabled && activeTab === 'platform' ? (
            platformVouchers.length === 0 ? (
              <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-800">
                <Ticket className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
                <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-400">
                  {t('voucherHub.emptyPlatform')}
                </p>
              </div>
            ) : (
              platformVouchers.map((item) => renderVoucherCard(item, 'platform'))
            )
          ) : shopVouchers.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-xl border border-dashed border-slate-300 dark:border-slate-800">
              <Store className="w-9 h-9 text-slate-300 dark:text-slate-700 mx-auto mb-2" />
              <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-400">
                {t('voucherHub.emptyShop')}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">{t('voucherHub.stackWithPlatformTip')}</p>
            </div>
          ) : (
            <>
              <div className="px-3 py-2 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-[11px] text-indigo-700 dark:text-indigo-300 font-medium">
                {t('voucherHub.stackWithPlatformTip')}
              </div>
              {shopVouchers.map((item) => renderVoucherCard(item, 'shop'))}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs space-y-0.5">
            <div className="text-slate-600 dark:text-slate-400">
              {t('voucherHub.selectedLabel')}{' '}
              <strong className="text-slate-900 dark:text-white">
                {selectedPlatform ? t('voucherHub.summarySelectedPlatform') : t('voucherHub.summaryNoPlatform')}
                {' + '}
                {selectedShop ? t('voucherHub.summarySelectedShop') : t('voucherHub.summaryNoShop')}
              </strong>
            </div>
            <div className="text-slate-600 dark:text-slate-400">
              {t('voucherHub.savingsLabel')}{' '}
              <strong className="text-[#ee4d2d] text-sm font-extrabold">
                {formatCurrency(stackingPreview.totalSavings, language)}
              </strong>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {t('voucherHub.cancelBtn')}
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(selectedPlatform, selectedShop);
                onClose();
              }}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-[#ee4d2d] hover:opacity-95 text-white text-xs sm:text-sm font-bold shadow-md shadow-orange-500/25 cursor-pointer"
            >
              {t('voucherHub.confirmBtn')}
            </button>
          </div>
        </div>
    </AccessibleModalShell>
  );
};
