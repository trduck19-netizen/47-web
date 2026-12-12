import React, { useState, useEffect, Suspense } from 'react';
import { getClientTrustTier } from '../../utils/trustTier';
import { resolveSellerProductStockCount } from '../../config/sellerIndustries';
import {
  HOLIDAY_BANNER_PRESETS,
  HolidayBannerPresetId,
  HolidayScheduleMode,
} from '../../components/seller/storefrontThemes';
import type { MarketplaceConfigValues, PromoTierDaysConfig } from './SellerMarketplaceConfigPanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { AiTraceLogsModal } from '../components/AiTraceLogsModal';
import { formatDateTime } from '../../utils/formatUtils';

const AdminTrustDrawer = React.lazy(() => import('../components/AdminTrustDrawer'));
const SellerMarketplaceConfigPanel = React.lazy(() => import('./SellerMarketplaceConfigPanel'));
const AdminPromoExtensionsPanel = React.lazy(() => import('./AdminPromoExtensionsPanel'));

function getAdminHeaders(): Record<string, string> {
  const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    'X-Sync-Key': syncKey,
    'x-admin-sync-key': syncKey,
  };
}
import {
  Store,
  Package,
  ShieldCheck,
  ShieldAlert,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Search,
  Filter,
  RefreshCw,
  Lock,
  Unlock,
  Sliders,
  Check,
  X,
  Eye,
  SlidersHorizontal,
  Coins,
  Scale,
  DollarSign,
  ArrowUpRight,
  Receipt,
  FileSpreadsheet,
  AlertTriangle,
  Send,
  Star,
  Bot,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalEscape } from '../../hooks/useModalEscape';

interface SellerModerationModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const SellerModerationModule: React.FC<SellerModerationModuleProps> = ({ onShowToast }) => {
  const { language, t } = useLanguage();
  const isEn = language === 'en';
  const [activeTab, setActiveTab] = useState<
    'sellers' | 'products' | 'ratings' | 'disputes' | 'ledger' | 'reconciliation' | 'withdrawals' | 'webhook_exceptions' | 'promo_extensions' | 'config'
  >('sellers');
  const [loading, setLoading] = useState<boolean>(false);

  // Ratings Moderation State (§A)
  const [ratings, setRatings] = useState<any[]>([]);
  const [ratingsStats, setRatingsStats] = useState<any>(null);
  const [ratingStatusFilter, setRatingStatusFilter] = useState<string>('PENDING');
  const [loadingRatings, setLoadingRatings] = useState<boolean>(false);
  const [rejectingRating, setRejectingRating] = useState<any>(null);
  const [ratingRejectReason, setRatingRejectReason] = useState<string>('');
  const [isSubmittingRatingMod, setIsSubmittingRatingMod] = useState<boolean>(false);

  // Disputes Moderation State (§B)
  const [disputes, setDisputes] = useState<any[]>([]);
  const [disputesStats, setDisputesStats] = useState<any>(null);
  const [disputeStatusFilter, setDisputeStatusFilter] = useState<string>('');
  const [disputeAbusiveFilter, setDisputeAbusiveFilter] = useState<boolean>(false);
  const [loadingDisputes, setLoadingDisputes] = useState<boolean>(false);
  const [resolvingDispute, setResolvingDispute] = useState<any>(null);
  const [disputeDecision, setDisputeDecision] = useState<'REFUND' | 'REPLACE' | 'REJECT'>('REFUND');
  const [disputeNote, setDisputeNote] = useState<string>('');
  const [disputeReplacementCode, setDisputeReplacementCode] = useState<string>('');
  const [isSubmittingDisputeResolve, setIsSubmittingDisputeResolve] = useState<boolean>(false);

  // Sellers State
  const [sellers, setSellers] = useState<any[]>([]);
  const [sellerStatusFilter, setSellerStatusFilter] = useState<string>('');
  const [rejectingSeller, setRejectingSeller] = useState<any>(null);
  const [rejectReason, setRejectReason] = useState<string>('');
  const [requestingInfoSeller, setRequestingInfoSeller] = useState<any>(null);
  const [requestInfoNote, setRequestInfoNote] = useState<string>('');
  const [trustDrawerSeller, setTrustDrawerSeller] = useState<any>(null);

  // Products State
  const [products, setProducts] = useState<any[]>([]);
  const [productStatusFilter, setProductStatusFilter] = useState<string>('');
  const [productStatusCounts, setProductStatusCounts] = useState<{
    total: number;
    pending_review: number;
    approved: number;
    rejected: number;
  }>({ total: 0, pending_review: 0, approved: 0, rejected: 0 });
  const [rejectingProduct, setRejectingProduct] = useState<any>(null);
  const [prodRejectReason, setProdRejectReason] = useState<string>('');

  // Finance & Ledger State
  const [financeSummary, setFinanceSummary] = useState<any>(null);
  const [ledgerEntries, setLedgerEntries] = useState<any[]>([]);
  const [ledgerSellerFilter, setLedgerSellerFilter] = useState<string>('');
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<string>('');
  const [ledgerDateFilter, setLedgerDateFilter] = useState<string>('');
  const [sepayAlert, setSepayAlert] = useState<any>(null);
  const [releasingHeld, setReleasingHeld] = useState<boolean>(false);

  // Reconciliation State
  const [recRuns, setRecRuns] = useState<any[]>([]);
  const [recExceptions, setRecExceptions] = useState<any[]>([]);
  const [recExceptionFilter, setRecExceptionFilter] = useState<string>('OPEN');
  const [runningRec, setRunningRec] = useState<boolean>(false);
  const [resolvingEx, setResolvingEx] = useState<any>(null);
  const [resolveNote, setResolveNote] = useState<string>('');

  // Withdrawals State
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [withdrawalFilter, setWithdrawalFilter] = useState<string>('');
  const [withdrawStats, setWithdrawStats] = useState<any>(null);
  const [rejectingWithdrawal, setRejectingWithdrawal] = useState<any>(null);
  const [withdrawRejectReason, setWithdrawRejectReason] = useState<string>('');
  const [payingWithdrawal, setPayingWithdrawal] = useState<any>(null);
  const [payNote, setPayNote] = useState<string>('');

  // Config State
  const defaultHolidayPresets = HOLIDAY_BANNER_PRESETS.map((p) => p.id as HolidayBannerPresetId);
  const DEFAULT_PROMO_TIER_DAYS: PromoTierDaysConfig = { tier1: 3, tier2: 5, tier3: 7, tier4: 10, tier5: 14 };
  const [trialProductLimit, setTrialProductLimit] = useState<number>(5);
  const [trialMaxImages, setTrialMaxImages] = useState<number>(4);
  const [trialOrderMax, setTrialOrderMax] = useState<number>(0);
  const [trialInitialDays, setTrialInitialDays] = useState<number>(7);
  const [extendedThresholdDays, setExtendedThresholdDays] = useState<number>(30);
  const [extendedProductLimit, setExtendedProductLimit] = useState<number>(20);
  const [extendedMaxImages, setExtendedMaxImages] = useState<number>(9);
  const [activeProductLimit, setActiveProductLimit] = useState<number>(0);
  const [activeMaxImages, setActiveMaxImages] = useState<number>(10);
  const [promoMaxCapDays, setPromoMaxCapDays] = useState<number>(60);
  const [autoProvisionDefaultShopOnRegister, setAutoProvisionDefaultShopOnRegister] = useState<boolean>(true);
  const [promoAutoApproveEnabled, setPromoAutoApproveEnabled] = useState<boolean>(true);
  const [promoDailySubmitLimit, setPromoDailySubmitLimit] = useState<number>(5);
  const [promoMinPassScore, setPromoMinPassScore] = useState<number>(40);
  const [promoAuditHours, setPromoAuditHours] = useState<number>(48);
  const [promoMaxStrikes, setPromoMaxStrikes] = useState<number>(3);
  const [promoMaxShopsPerAuthor, setPromoMaxShopsPerAuthor] = useState<number>(2);
  const [promoTierDays, setPromoTierDays] = useState<PromoTierDaysConfig>(DEFAULT_PROMO_TIER_DAYS);
  const [batchFreezeErrorRate, setBatchFreezeErrorRate] = useState<number>(0.25);
  const [minBatchSize, setMinBatchSize] = useState<number>(5);
  const [holdHours, setHoldHours] = useState<number>(168);
  const [feeRate, setFeeRate] = useState<number>(0.05);
  const [withdrawThreshold, setWithdrawThreshold] = useState<number>(500);
  const [testSellerIds, setTestSellerIds] = useState<string>('sel_1794399949383_052f1');
  const [maxRejectedDisputes30d, setMaxRejectedDisputes30d] = useState<number>(3);
  const [sellerPortalThemePreset, setSellerPortalThemePreset] = useState<'shopee_orange' | 'enterprise_indigo' | 'emerald_fintech' | 'royal_violet'>('shopee_orange');
  const [sellerPortalAllowDarkMode, setSellerPortalAllowDarkMode] = useState<boolean>(true);
  const [sellerPortalBannerVi, setSellerPortalBannerVi] = useState<string>('');
  const [sellerPortalBannerEn, setSellerPortalBannerEn] = useState<string>('');
  const [trustMinOrderCore, setTrustMinOrderCore] = useState<number>(10000);
  const [trustDailyBillingMinVnd, setTrustDailyBillingMinVnd] = useState<number>(10000);
  const [holidayThemesEnabled, setHolidayThemesEnabled] = useState<boolean>(true);
  const [holidayScheduleMode, setHolidayScheduleMode] = useState<HolidayScheduleMode>('always');
  const [holidayActiveFrom, setHolidayActiveFrom] = useState<string>('');
  const [holidayActiveUntil, setHolidayActiveUntil] = useState<string>('');
  const [holidayAllowedPresets, setHolidayAllowedPresets] = useState<HolidayBannerPresetId[]>(defaultHolidayPresets);
  const [autoApproveSellerEnabled, setAutoApproveSellerEnabled] = useState<boolean>(false);
  const [autoApproveSellerTargetStatus, setAutoApproveSellerTargetStatus] = useState<'TRIAL' | 'ACTIVE'>('TRIAL');
  const [canManageAutoApproveSeller, setCanManageAutoApproveSeller] = useState<boolean>(false);
  const [savedConfigSnapshot, setSavedConfigSnapshot] = useState<MarketplaceConfigValues>({
    trialProductLimit: 5,
    trialMaxImages: 4,
    trialOrderMax: 0,
    trialInitialDays: 7,
    extendedThresholdDays: 30,
    extendedProductLimit: 20,
    extendedMaxImages: 9,
    activeProductLimit: 0,
    activeMaxImages: 10,
    promoMaxCapDays: 60,
    autoProvisionDefaultShopOnRegister: true,
    promoAutoApproveEnabled: true,
    promoDailySubmitLimit: 5,
    promoMinPassScore: 40,
    promoAuditHours: 48,
    promoMaxStrikes: 3,
    promoMaxShopsPerAuthor: 2,
    promoTierDays: DEFAULT_PROMO_TIER_DAYS,
    batchFreezeErrorRate: 0.25,
    minBatchSize: 5,
    holdHours: 168,
    feeRate: 0.05,
    withdrawThreshold: 500,
    testSellerIds: 'sel_1794399949383_052f1',
    maxRejectedDisputes30d: 3,
    sellerPortalThemePreset: 'shopee_orange',
    sellerPortalAllowDarkMode: true,
    sellerPortalBannerVi: '',
    sellerPortalBannerEn: '',
    trustMinOrderCore: 10000,
    trustDailyBillingMinVnd: 10000,
    holidayThemesEnabled: true,
    holidayScheduleMode: 'always',
    holidayActiveFrom: '',
    holidayActiveUntil: '',
    holidayAllowedPresets: defaultHolidayPresets,
    autoApproveSellerEnabled: false,
    autoApproveSellerTargetStatus: 'TRIAL',
  });
  const [savingConfig, setSavingConfig] = useState<boolean>(false);

  // Per-shop Quotas & Expiry Override Modal State
  const [overrideTargetSeller, setOverrideTargetSeller] = useState<any>(null);
  const [overrideProductsInput, setOverrideProductsInput] = useState<string>('');
  const [overrideImagesInput, setOverrideImagesInput] = useState<string>('');
  const [overrideExtendDaysInput, setOverrideExtendDaysInput] = useState<string>('');
  const [overrideExpiresAtInput, setOverrideExpiresAtInput] = useState<string>('');
  const [overrideSetUnlimited, setOverrideSetUnlimited] = useState<boolean>(false);
  const [overrideUnbanPromo, setOverrideUnbanPromo] = useState<boolean>(false);
  const [overrideResetStrikes, setOverrideResetStrikes] = useState<boolean>(false);
  const [savingOverride, setSavingOverride] = useState<boolean>(false);

  // AI Auto Product Moderation State
  const [aiProductModEnabled, setAiProductModEnabled] = useState<boolean>(true);
  const [aiApproveScore, setAiApproveScore] = useState<number>(88);
  const [aiRejectScore, setAiRejectScore] = useState<number>(25);
  const [aiGeminiConfigured, setAiGeminiConfigured] = useState<boolean>(false);
  const [savingAiMod, setSavingAiMod] = useState<boolean>(false);
  const [scanningPendingAi, setScanningPendingAi] = useState<boolean>(false);
  const [aiReviewingProdId, setAiReviewingProdId] = useState<string | null>(null);
  const [showAiModLogs, setShowAiModLogs] = useState<boolean>(false);
  const [showAiTraceModal, setShowAiTraceModal] = useState<boolean>(false);
  const [aiModLogs, setAiModLogs] = useState<any[]>([]);
  const [aiModLogsTotal, setAiModLogsTotal] = useState<number>(0);

  // Suspend / Unsuspend In-App Modal State (replaces native confirm() + separates /suspend vs /unsuspend endpoints)
  const [pendingSuspendTarget, setPendingSuspendTarget] = useState<{ seller: any; isSuspending: boolean } | null>(null);
  const [suspendFraudBan, setSuspendFraudBan] = useState<boolean>(true);
  const [suspendReason, setSuspendReason] = useState<string>('');
  const [submittingSuspend, setSubmittingSuspend] = useState<boolean>(false);
  const [restoreStatus, setRestoreStatus] = useState<'' | 'ACTIVE' | 'TRIAL'>('');
  const savedRestoreStatus = pendingSuspendTarget?.seller?.suspended_from_status;
  const needsRestoreStatus = Boolean(pendingSuspendTarget && !pendingSuspendTarget.isSuspending
    && savedRestoreStatus !== 'ACTIVE' && savedRestoreStatus !== 'TRIAL');

  useModalEscape(Boolean(rejectingSeller), () => setRejectingSeller(null));
  useModalEscape(Boolean(requestingInfoSeller), () => setRequestingInfoSeller(null));
  useModalEscape(Boolean(rejectingProduct), () => setRejectingProduct(null));
  useModalEscape(Boolean(resolvingEx), () => setResolvingEx(null));
  useModalEscape(Boolean(rejectingWithdrawal), () => setRejectingWithdrawal(null));
  useModalEscape(Boolean(payingWithdrawal), () => setPayingWithdrawal(null));
  useModalEscape(Boolean(rejectingRating), () => {
    if (!isSubmittingRatingMod) setRejectingRating(null);
  });
  useModalEscape(Boolean(resolvingDispute), () => {
    if (!isSubmittingDisputeResolve) setResolvingDispute(null);
  });
  useModalEscape(Boolean(pendingSuspendTarget), () => {
    if (!submittingSuspend) setPendingSuspendTarget(null);
  });
  useModalEscape(Boolean(overrideTargetSeller), () => {
    if (!savingOverride) setOverrideTargetSeller(null);
  });

  const isoToDatetimeLocal = (isoStr: string): string => {
    if (!isoStr) return '';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const datetimeLocalToIso = (localVal: string): string => {
    if (!localVal) return '';
    const d = new Date(localVal);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  };

  const showToast = (title: string, message?: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (onShowToast) onShowToast(title, message, type);
    else alert(`${title}: ${message || ''}`);
  };

  // Fetch Sellers
  const fetchSellers = async () => {
    setLoading(true);
    try {
      const url = sellerStatusFilter ? `/api/admin/sellers?status=${sellerStatusFilter}` : '/api/admin/sellers';
      const res = await fetch(url, { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        setSellers(data.sellers || []);
      } else {
        showToast('Lỗi', data.error || 'Không thể tải danh sách gian hàng', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Fetch Products
  const fetchProducts = async () => {
    setLoading(true);
    try {
      const url = productStatusFilter ? `/api/admin/seller-products?status=${productStatusFilter}` : '/api/admin/seller-products';
      const res = await fetch(url, { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        const list = data.products || [];
        setProducts(list);
        if (data.counts && typeof data.counts === 'object') {
          setProductStatusCounts({
            total: Number(data.counts.total || 0),
            pending_review: Number(data.counts.pending_review || 0),
            approved: Number(data.counts.approved || 0),
            rejected: Number(data.counts.rejected || 0),
          });
        } else if (!productStatusFilter) {
          setProductStatusCounts({
            total: list.length,
            pending_review: list.filter((p: any) => p.status === 'PENDING_REVIEW').length,
            approved: list.filter((p: any) => p.status === 'APPROVED').length,
            rejected: list.filter((p: any) => p.status === 'REJECTED').length,
          });
        }
      } else {
        showToast('Lỗi', data.error || 'Không thể tải danh sách sản phẩm', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Fetch Finance & Sổ Cái
  const fetchFinance = async () => {
    setLoading(true);
    try {
      let url = '/api/admin/seller-finance?limit=100';
      if (ledgerSellerFilter) url += `&seller_id=${ledgerSellerFilter}`;
      if (ledgerTypeFilter) url += `&type=${ledgerTypeFilter}`;
      if (ledgerDateFilter) url += `&date=${ledgerDateFilter}`;
      const res = await fetch(url, { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        setFinanceSummary(data.summary);
        setLedgerEntries(data.ledger || []);
        setSepayAlert(data.sepay_alert || null);
      } else {
        showToast('Lỗi', data.error || 'Không thể tải dữ liệu sổ cái', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Fetch Đối Soát
  const fetchReconciliation = async () => {
    setLoading(true);
    try {
      let url = '/api/admin/seller-finance/reconciliation';
      if (recExceptionFilter) url += `?status=${recExceptionFilter}`;
      const res = await fetch(url, { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        setRecRuns(data.runs || []);
        setRecExceptions(data.exceptions || []);
      } else {
        showToast('Lỗi', data.error || 'Không thể tải lịch sử đối soát', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Fetch Rút Tiền
  const fetchWithdrawals = async () => {
    setLoading(true);
    try {
      let url = '/api/admin/withdrawals';
      if (withdrawalFilter) url += `?status=${withdrawalFilter}`;
      const res = await fetch(url, { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        setWithdrawals(data.withdrawals || []);
        setWithdrawStats(data.stats || null);
      } else {
        showToast('Lỗi', data.error || 'Không thể tải danh sách rút tiền', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  };

  // Fetch Config
  const fetchConfig = async () => {
    try {
      const res = await fetch('/api/admin/seller-config', { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success && data.config) {
        const rawTierDays = data.config.promo_tier_days || {};
        const nextTierDays: PromoTierDaysConfig = {
          tier1: typeof rawTierDays.tier1 === 'number' ? rawTierDays.tier1 : 3,
          tier2: typeof rawTierDays.tier2 === 'number' ? rawTierDays.tier2 : 5,
          tier3: typeof rawTierDays.tier3 === 'number' ? rawTierDays.tier3 : 7,
          tier4: typeof rawTierDays.tier4 === 'number' ? rawTierDays.tier4 : 10,
          tier5: typeof rawTierDays.tier5 === 'number' ? rawTierDays.tier5 : 14,
        };
        const nextSnapshot: MarketplaceConfigValues = {
          trialProductLimit: typeof data.config.default_trial_product_limit === 'number' ? data.config.default_trial_product_limit : 5,
          trialMaxImages: typeof data.config.default_trial_max_images === 'number' ? data.config.default_trial_max_images : 4,
          trialOrderMax: typeof data.config.default_trial_order_max === 'number' ? data.config.default_trial_order_max : 0,
          trialInitialDays: typeof data.config.default_trial_initial_days === 'number' ? data.config.default_trial_initial_days : 7,
          extendedThresholdDays: typeof data.config.trial_extended_threshold_days === 'number' ? data.config.trial_extended_threshold_days : 30,
          extendedProductLimit: typeof data.config.trial_extended_product_limit === 'number' ? data.config.trial_extended_product_limit : 20,
          extendedMaxImages: typeof data.config.trial_extended_max_images === 'number' ? data.config.trial_extended_max_images : 9,
          activeProductLimit: typeof data.config.default_active_product_limit === 'number' ? data.config.default_active_product_limit : 0,
          activeMaxImages: typeof data.config.default_active_max_images === 'number' ? data.config.default_active_max_images : 10,
          promoMaxCapDays: typeof data.config.promo_max_cap_days === 'number' ? data.config.promo_max_cap_days : 60,
          autoProvisionDefaultShopOnRegister: data.config.auto_provision_default_shop_on_register !== false,
          promoAutoApproveEnabled: data.config.promo_auto_approve_enabled !== false,
          promoDailySubmitLimit: typeof data.config.promo_daily_submit_limit === 'number' ? data.config.promo_daily_submit_limit : 5,
          promoMinPassScore: typeof data.config.promo_min_pass_score === 'number' ? data.config.promo_min_pass_score : 40,
          promoAuditHours: typeof data.config.promo_audit_hours === 'number' ? data.config.promo_audit_hours : 48,
          promoMaxStrikes: typeof data.config.promo_max_strikes === 'number' ? data.config.promo_max_strikes : 3,
          promoMaxShopsPerAuthor: typeof data.config.promo_max_shops_per_author === 'number' ? data.config.promo_max_shops_per_author : 2,
          promoTierDays: nextTierDays,
          batchFreezeErrorRate: data.config.batch_freeze_error_rate || 0.25,
          minBatchSize: data.config.min_batch_size_for_freeze || 5,
          holdHours: typeof data.config.hold_hours !== 'undefined' ? data.config.hold_hours : 168,
          feeRate: typeof data.config.fee_rate !== 'undefined' ? data.config.fee_rate : 0.05,
          withdrawThreshold:
            typeof data.config.withdraw_approval_threshold_core !== 'undefined'
              ? data.config.withdraw_approval_threshold_core
              : 500,
          maxRejectedDisputes30d:
            typeof data.config.max_rejected_disputes_30d !== 'undefined'
              ? data.config.max_rejected_disputes_30d
              : 3,
          testSellerIds: Array.isArray(data.config.test_seller_ids)
            ? data.config.test_seller_ids.join(', ')
            : (data.config.test_seller_ids || 'sel_1794399949383_052f1'),
          sellerPortalThemePreset: data.config.seller_portal_theme_preset || 'shopee_orange',
          sellerPortalAllowDarkMode: data.config.seller_portal_allow_dark_mode !== false,
          sellerPortalBannerVi: data.config.seller_portal_banner_vi || '',
          sellerPortalBannerEn: data.config.seller_portal_banner_en || '',
          trustMinOrderCore: typeof data.config.trust_min_order_core === 'number' ? data.config.trust_min_order_core : 10000,
          trustDailyBillingMinVnd:
            typeof data.config.trust_daily_billing_min_vnd === 'number'
              ? data.config.trust_daily_billing_min_vnd
              : 10000,
          holidayThemesEnabled: data.config.holiday_themes_enabled !== false,
          holidayScheduleMode:
            data.config.holiday_schedule_mode === 'scheduled' || data.config.holiday_schedule_mode === 'off'
              ? data.config.holiday_schedule_mode
              : 'always',
          holidayActiveFrom: isoToDatetimeLocal(data.config.holiday_active_from || ''),
          holidayActiveUntil: isoToDatetimeLocal(data.config.holiday_active_until || ''),
          holidayAllowedPresets:
            Array.isArray(data.config.holiday_allowed_presets) && data.config.holiday_allowed_presets.length > 0
              ? data.config.holiday_allowed_presets
              : defaultHolidayPresets,
          autoApproveSellerEnabled: Boolean(data.config.auto_approve_seller_enabled),
          autoApproveSellerTargetStatus:
            String(data.config.auto_approve_seller_target_status || '').toUpperCase() === 'ACTIVE'
              ? 'ACTIVE'
              : 'TRIAL',
        };
        setCanManageAutoApproveSeller(Boolean(data.can_manage_auto_approve_seller));
        setTrialProductLimit(nextSnapshot.trialProductLimit);
        setTrialMaxImages(nextSnapshot.trialMaxImages);
        setTrialOrderMax(nextSnapshot.trialOrderMax);
        setTrialInitialDays(nextSnapshot.trialInitialDays);
        setExtendedThresholdDays(nextSnapshot.extendedThresholdDays);
        setExtendedProductLimit(nextSnapshot.extendedProductLimit);
        setExtendedMaxImages(nextSnapshot.extendedMaxImages);
        setActiveProductLimit(nextSnapshot.activeProductLimit);
        setActiveMaxImages(nextSnapshot.activeMaxImages);
        setPromoMaxCapDays(nextSnapshot.promoMaxCapDays);
        setAutoProvisionDefaultShopOnRegister(nextSnapshot.autoProvisionDefaultShopOnRegister);
        setPromoAutoApproveEnabled(nextSnapshot.promoAutoApproveEnabled);
        setPromoDailySubmitLimit(nextSnapshot.promoDailySubmitLimit);
        setPromoMinPassScore(nextSnapshot.promoMinPassScore);
        setPromoAuditHours(nextSnapshot.promoAuditHours);
        setPromoMaxStrikes(nextSnapshot.promoMaxStrikes);
        setPromoMaxShopsPerAuthor(nextSnapshot.promoMaxShopsPerAuthor);
        setPromoTierDays(nextSnapshot.promoTierDays);
        setBatchFreezeErrorRate(nextSnapshot.batchFreezeErrorRate);
        setMinBatchSize(nextSnapshot.minBatchSize);
        setHoldHours(nextSnapshot.holdHours);
        setFeeRate(nextSnapshot.feeRate);
        setWithdrawThreshold(nextSnapshot.withdrawThreshold);
        setMaxRejectedDisputes30d(nextSnapshot.maxRejectedDisputes30d);
        setTestSellerIds(nextSnapshot.testSellerIds);
        setSellerPortalThemePreset(nextSnapshot.sellerPortalThemePreset);
        setSellerPortalAllowDarkMode(nextSnapshot.sellerPortalAllowDarkMode);
        setSellerPortalBannerVi(nextSnapshot.sellerPortalBannerVi);
        setSellerPortalBannerEn(nextSnapshot.sellerPortalBannerEn);
        setTrustMinOrderCore(nextSnapshot.trustMinOrderCore);
        setTrustDailyBillingMinVnd(nextSnapshot.trustDailyBillingMinVnd);
        setHolidayThemesEnabled(nextSnapshot.holidayThemesEnabled);
        setHolidayScheduleMode(nextSnapshot.holidayScheduleMode);
        setHolidayActiveFrom(nextSnapshot.holidayActiveFrom);
        setHolidayActiveUntil(nextSnapshot.holidayActiveUntil);
        setHolidayAllowedPresets(nextSnapshot.holidayAllowedPresets);
        setAutoApproveSellerEnabled(nextSnapshot.autoApproveSellerEnabled);
        setAutoApproveSellerTargetStatus(nextSnapshot.autoApproveSellerTargetStatus);
        setSavedConfigSnapshot(nextSnapshot);
      }
    } catch (err) {
      console.warn('Fetch config error:', err);
    }
  };

  useEffect(() => {
    if (activeTab === 'sellers') {
      fetchSellers();
      if (productStatusCounts.total === 0 && products.length === 0) {
        fetch('/api/admin/seller-products?limit=30', { headers: getAdminHeaders() })
          .then((r) => r.json())
          .then((d) => {
            if (d?.success) {
              setProducts(d.products || []);
              if (d.counts) {
                setProductStatusCounts({
                  total: Number(d.counts.total || 0),
                  pending_review: Number(d.counts.pending_review || 0),
                  approved: Number(d.counts.approved || 0),
                  rejected: Number(d.counts.rejected || 0),
                });
              }
            }
          })
          .catch(() => {});
      }
    }
    else if (activeTab === 'products') {
      fetchProducts();
      fetchAiModData();
    }
    else if (activeTab === 'ratings') fetchRatings();
    else if (activeTab === 'disputes') fetchDisputes();
    else if (activeTab === 'ledger') fetchFinance();
    else if (activeTab === 'reconciliation' || activeTab === 'webhook_exceptions') fetchReconciliation();
    else if (activeTab === 'withdrawals') fetchWithdrawals();
    else if (activeTab === 'config') fetchConfig();
  }, [activeTab, language, sellerStatusFilter, productStatusFilter, ratingStatusFilter, disputeStatusFilter, disputeAbusiveFilter, ledgerSellerFilter, ledgerTypeFilter, ledgerDateFilter, recExceptionFilter, withdrawalFilter]);

  // Fetch Ratings (§A)
  const fetchRatings = async () => {
    setLoadingRatings(true);
    try {
      const url = ratingStatusFilter ? `/api/admin/seller-ratings?status=${ratingStatusFilter}` : '/api/admin/seller-ratings';
      const res = await fetch(url, { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        setRatings(data.ratings || []);
        setRatingsStats(data.stats);
      } else {
        showToast('Lỗi', data.error || 'Không thể tải danh sách đánh giá', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setLoadingRatings(false);
    }
  };

  // Moderate Rating (§A)
  const handleModerateRating = async (id: string, decision: 'APPROVED' | 'REJECTED', reason?: string) => {
    setIsSubmittingRatingMod(true);
    try {
      const res = await fetch(`/api/admin/seller-ratings/${id}/moderate`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ decision, reason }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setRejectingRating(null);
        setRatingRejectReason('');
        fetchRatings();
      } else {
        showToast('Lỗi', data.error || 'Kiểm duyệt đánh giá thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setIsSubmittingRatingMod(false);
    }
  };

  // Fetch Disputes (§B)
  const fetchDisputes = async () => {
    setLoadingDisputes(true);
    try {
      const params = new URLSearchParams();
      if (disputeStatusFilter) params.set('status', disputeStatusFilter);
      if (disputeAbusiveFilter) params.set('is_flagged_abusive', '1');
      const res = await fetch(`/api/admin/seller-disputes?${params.toString()}`, { headers: getAdminHeaders() });
      const data = await res.json();
      if (data.success) {
        setDisputes(data.disputes || []);
        setDisputesStats(data.stats);
      } else {
        showToast('Lỗi', data.error || 'Không thể tải danh sách khiếu nại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setLoadingDisputes(false);
    }
  };

  // Resolve Dispute (§B)
  const handleResolveDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingDispute) return;
    if (!disputeNote.trim()) {
      showToast('Lỗi', 'Bắt buộc phải nhập lý do/ghi chú giải quyết khiếu nại.', 'error');
      return;
    }
    setIsSubmittingDisputeResolve(true);
    try {
      const res = await fetch(`/api/admin/seller-disputes/${resolvingDispute.id}/resolve`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          decision: disputeDecision,
          note: disputeNote.trim(),
          replacement_code: disputeDecision === 'REPLACE' ? disputeReplacementCode.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setResolvingDispute(null);
        setDisputeNote('');
        setDisputeReplacementCode('');
        fetchDisputes();
      } else {
        showToast('Lỗi', data.error || 'Xử lý khiếu nại thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setIsSubmittingDisputeResolve(false);
    }
  };

  // Actions Sellers
  const handleApproveSeller = async (id: string, mode: 'TRIAL' | 'ACTIVE') => {
    try {
      const res = await fetch(`/api/admin/sellers/${id}/approve`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ mode, status: mode, target_status: mode }),
      });
      const data = await res.json();
      if (data.success && data.status) {
        setSellers((prev) =>
          prev.map((s) => (s.id === id ? { ...s, status: data.status } : s))
        );
        showToast(
          isEn ? 'Success' : 'Thành công',
          data.message || (isEn ? `Store status updated to ${data.status}` : `Đã chuyển trạng thái gian hàng sang ${data.status}`),
          'success'
        );
        fetchSellers();
      } else {
        showToast(
          isEn ? 'Error' : 'Lỗi',
          data.error || (isEn ? 'Action failed' : 'Duyệt thất bại'),
          'error'
        );
      }
    } catch {
      showToast(
        isEn ? 'Error' : 'Lỗi',
        isEn ? 'Cannot connect to server' : 'Không thể kết nối đến máy chủ',
        'error'
      );
    }
  };

  const handleRejectSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingSeller || !rejectReason.trim()) return;
    try {
      const res = await fetch(`/api/admin/sellers/${rejectingSeller.id}/reject`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ reason: rejectReason }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setRejectingSeller(null);
        setRejectReason('');
        fetchSellers();
      } else {
        showToast('Lỗi', data.error || 'Từ chối thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    }
  };

  const handleRequestInfoSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requestingInfoSeller || !requestInfoNote.trim()) return;
    try {
      const res = await fetch(`/api/admin/sellers/${requestingInfoSeller.id}/request-info`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ note: requestInfoNote }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setRequestingInfoSeller(null);
        setRequestInfoNote('');
        fetchSellers();
      } else {
        showToast('Lỗi', data.error || 'Gửi yêu cầu thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    }
  };

  const handleToggleSuspendSeller = (sellerObjOrId: any, currentStatus?: string) => {
    const sellerObj =
      typeof sellerObjOrId === 'object' && sellerObjOrId !== null
        ? sellerObjOrId
        : sellers.find((row) => row.id === sellerObjOrId) || { id: sellerObjOrId, name: sellerObjOrId, status: currentStatus };
    const statusVal = String(sellerObj.status || currentStatus || '');
    const isSuspending = statusVal !== 'SUSPENDED';
    setSuspendFraudBan(isSuspending ? true : false);
    setSuspendReason('');
    setRestoreStatus('');
    setPendingSuspendTarget({ seller: sellerObj, isSuspending });
  };

  const executeSuspendOrUnsuspend = async () => {
    if (!pendingSuspendTarget || submittingSuspend || (needsRestoreStatus && !restoreStatus)) return;
    const { seller, isSuspending } = pendingSuspendTarget;
    setSubmittingSuspend(true);
    try {
      const endpoint = isSuspending
        ? `/api/admin/sellers/${seller.id}/suspend`
        : `/api/admin/sellers/${seller.id}/unsuspend`;
      const payload = isSuspending
        ? { fraud_ban: suspendFraudBan, reason: suspendReason.trim() || undefined }
        : { clear_fraud_ban: true, ...(needsRestoreStatus ? { target_status: restoreStatus } : {}) };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        showToast(isEn ? 'Success' : 'Thành công',
          isSuspending ? data.message : t('sellerSuspension.restored', { status: data.status }), 'success');
        setPendingSuspendTarget(null);
        await fetchSellers();
      } else {
        const statusChanged = !isSuspending && ['SELLER_NOT_SUSPENDED', 'SELLER_STATUS_CHANGED', 'SELLER_RESTORE_STATUS_REQUIRED'].includes(data?.code);
        showToast(isEn ? 'Error' : 'Lỗi',
          statusChanged ? t('sellerSuspension.statusChanged') : data?.error || (isEn ? 'Action failed' : 'Thao tác thất bại'), 'error');
        if (statusChanged) {
          setPendingSuspendTarget(null);
          await fetchSellers();
        }
      }
    } catch {
      showToast(isEn ? 'Error' : 'Lỗi', isEn ? 'Cannot connect to server' : 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setSubmittingSuspend(false);
    }
  };

  const fetchAiModData = async () => {
    try {
      const [cfgRes, logsRes] = await Promise.all([
        fetch('/api/admin/ai/config', { headers: getAdminHeaders(), cache: 'no-store' }),
        fetch('/api/admin/ai/logs?module=PRODUCT_MOD&limit=50', { headers: getAdminHeaders(), cache: 'no-store' }),
      ]);
      const cfgData = await cfgRes.json().catch(() => null);
      if (cfgRes.ok && cfgData?.success) {
        setAiGeminiConfigured(Boolean(cfgData.gemini_configured));
        if (cfgData.config) {
          setAiProductModEnabled(Boolean(cfgData.config.ai_product_mod_enabled));
          setAiApproveScore(Number(cfgData.config.product_auto_approve_score ?? 88));
          setAiRejectScore(Number(cfgData.config.product_auto_reject_score ?? 25));
        }
      }
      const logsData = await logsRes.json().catch(() => null);
      if (logsRes.ok && logsData?.success && Array.isArray(logsData.logs)) {
        setAiModLogs(logsData.logs);
        const modTotal = logsData.summary
          ? Number(logsData.summary.prodApproved || 0) +
            Number(logsData.summary.prodRejected || 0) +
            Number(logsData.summary.prodManual || 0)
          : logsData.logs.length;
        setAiModLogsTotal(modTotal);
      } else if (!logsRes.ok) {
        showToast(t('aiAutomation.modCardTitle'), logsData?.error || `HTTP ${logsRes.status}`, 'error');
      }
    } catch {}
  };

  const handleUpdateAiModConfig = async (patch: {
    ai_product_mod_enabled?: boolean;
    product_auto_approve_score?: number;
    product_auto_reject_score?: number;
  }) => {
    setSavingAiMod(true);
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.config) {
        setAiProductModEnabled(Boolean(data.config.ai_product_mod_enabled));
        setAiApproveScore(Number(data.config.product_auto_approve_score ?? 88));
        setAiRejectScore(Number(data.config.product_auto_reject_score ?? 25));
        showToast(t('aiAutomation.modCardTitle'), t('aiAutomation.configSaved'), 'success');
      } else {
        showToast(t('aiAutomation.modCardTitle'), data?.error || t('aiAutomation.configSaveError'), 'error');
      }
    } catch {
      showToast(t('aiAutomation.modCardTitle'), t('aiAutomation.configSaveError'), 'error');
    } finally {
      setSavingAiMod(false);
    }
  };

  const handleAiReviewProduct = async (id: string) => {
    setAiReviewingProdId(id);
    try {
      const res = await fetch(`/api/admin/seller-products/${encodeURIComponent(id)}/ai-review`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ apply_decision: true }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success && data.result) {
        const r = data.result;
        showToast(
          t('aiAutomation.modCardTitle'),
          t('aiAutomation.modRowDone', {
            score: r.safety_score,
            status: r.final_status,
            reason: isEn ? r.reason_en : r.reason_vi,
          }),
          r.final_status === 'REJECTED' ? 'error' : 'success'
        );
        fetchProducts();
        fetchAiModData();
      } else {
        showToast(t('aiAutomation.modCardTitle'), data?.error || t('aiAutomation.configSaveError'), 'error');
      }
    } catch {
      showToast(t('aiAutomation.modCardTitle'), t('aiAutomation.configSaveError'), 'error');
    } finally {
      setAiReviewingProdId(null);
    }
  };

  const handleAiScanPendingProducts = async () => {
    setScanningPendingAi(true);
    try {
      const res = await fetch('/api/admin/seller-products/ai-scan-pending', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ limit: 15 }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        showToast(
          t('aiAutomation.modCardTitle'),
          t('aiAutomation.modScanDone', {
            scanned: Number(data.scanned || 0),
            approved: Number(data.approved || 0),
            rejected: Number(data.rejected || 0),
            manual: Number(data.manual || 0),
          }),
          'success'
        );
        fetchProducts();
        fetchAiModData();
      } else {
        showToast(t('aiAutomation.modCardTitle'), data?.error || t('aiAutomation.configSaveError'), 'error');
      }
    } catch {
      showToast(t('aiAutomation.modCardTitle'), t('aiAutomation.configSaveError'), 'error');
    } finally {
      setScanningPendingAi(false);
    }
  };

  // Actions Products
  const handleApproveProduct = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/seller-products/${id}/approve`, {
        method: 'POST',
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        fetchProducts();
      } else {
        showToast('Lỗi', data.error || 'Duyệt sản phẩm thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    }
  };

  const handleRejectProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingProduct || !prodRejectReason.trim()) return;
    try {
      const res = await fetch(`/api/admin/seller-products/${rejectingProduct.id}/reject`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ reason: prodRejectReason }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setRejectingProduct(null);
        setProdRejectReason('');
        fetchProducts();
      } else {
        showToast('Lỗi', data.error || 'Từ chối sản phẩm thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    }
  };

  // Actions Finance: Giải ngân thủ công
  const handleReleaseHeldOrders = async () => {
    setReleasingHeld(true);
    try {
      const res = await fetch('/api/admin/seller-finance/release-held', {
        method: 'POST',
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        fetchFinance();
      } else {
        showToast('Lỗi', data.error || 'Giải ngân thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối máy chủ', 'error');
    } finally {
      setReleasingHeld(false);
    }
  };

  // Actions Finance: Chạy đối soát thủ công
  const handleRunReconciliation = async () => {
    setRunningRec(true);
    try {
      const res = await fetch('/api/admin/seller-finance/reconciliation/run', {
        method: 'POST',
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        fetchReconciliation();
      } else {
        showToast('Lỗi', data.error || 'Đối soát thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối máy chủ', 'error');
    } finally {
      setRunningRec(false);
    }
  };

  // Actions Finance: Giải quyết ngoại lệ đối soát
  const handleResolveException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingEx) return;
    try {
      const res = await fetch('/api/admin/seller-finance/reconciliation', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          exception_id: resolvingEx.id,
          note: resolveNote,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setResolvingEx(null);
        setResolveNote('');
        fetchReconciliation();
      } else {
        showToast('Lỗi', data.error || 'Xử lý ngoại lệ thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối máy chủ', 'error');
    }
  };

  // Actions Withdrawals: Duyệt
  const handleApproveWithdrawal = async (id: string) => {
    if (!confirm('Xác nhận duyệt yêu cầu rút tiền này?')) return;
    try {
      const res = await fetch(`/api/admin/withdrawals/${id}/approve`, {
        method: 'POST',
        headers: getAdminHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        fetchWithdrawals();
      } else {
        showToast('Lỗi', data.error || 'Duyệt thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối máy chủ', 'error');
    }
  };

  // Actions Withdrawals: Từ chối
  const handleRejectWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingWithdrawal || !withdrawRejectReason.trim()) return;
    try {
      const res = await fetch(`/api/admin/withdrawals/${rejectingWithdrawal.id}/reject`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ reason: withdrawRejectReason }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setRejectingWithdrawal(null);
        setWithdrawRejectReason('');
        fetchWithdrawals();
      } else {
        showToast('Lỗi', data.error || 'Từ chối thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối máy chủ', 'error');
    }
  };

  // Actions Withdrawals: Xác nhận đã chuyển tiền (mark-paid)
  const handleMarkPaidWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingWithdrawal) return;
    try {
      const res = await fetch(`/api/admin/withdrawals/${payingWithdrawal.id}/mark-paid`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ note: payNote }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
        setPayingWithdrawal(null);
        setPayNote('');
        fetchWithdrawals();
      } else {
        showToast('Lỗi', data.error || 'Xác nhận thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối máy chủ', 'error');
    }
  };

  const currentConfigValues: MarketplaceConfigValues = {
    trialProductLimit,
    trialMaxImages,
    trialOrderMax,
    trialInitialDays,
    extendedThresholdDays,
    extendedProductLimit,
    extendedMaxImages,
    activeProductLimit,
    activeMaxImages,
    promoMaxCapDays,
    autoProvisionDefaultShopOnRegister,
    promoAutoApproveEnabled,
    promoDailySubmitLimit,
    promoMinPassScore,
    promoAuditHours,
    promoMaxStrikes,
    promoMaxShopsPerAuthor,
    promoTierDays,
    batchFreezeErrorRate,
    minBatchSize,
    holdHours,
    feeRate,
    withdrawThreshold,
    testSellerIds,
    maxRejectedDisputes30d,
    sellerPortalThemePreset,
    sellerPortalAllowDarkMode,
    sellerPortalBannerVi,
    sellerPortalBannerEn,
    trustMinOrderCore,
    trustDailyBillingMinVnd,
    holidayThemesEnabled,
    holidayScheduleMode,
    holidayActiveFrom,
    holidayActiveUntil,
    holidayAllowedPresets,
    autoApproveSellerEnabled,
    autoApproveSellerTargetStatus,
  };

  const updateConfigField = <K extends keyof MarketplaceConfigValues>(
    key: K,
    value: MarketplaceConfigValues[K]
  ) => {
    switch (key) {
      case 'trialProductLimit': setTrialProductLimit(value as number); break;
      case 'trialMaxImages': setTrialMaxImages(value as number); break;
      case 'trialOrderMax': setTrialOrderMax(value as number); break;
      case 'trialInitialDays': setTrialInitialDays(value as number); break;
      case 'extendedThresholdDays': setExtendedThresholdDays(value as number); break;
      case 'extendedProductLimit': setExtendedProductLimit(value as number); break;
      case 'extendedMaxImages': setExtendedMaxImages(value as number); break;
      case 'activeProductLimit': setActiveProductLimit(value as number); break;
      case 'activeMaxImages': setActiveMaxImages(value as number); break;
      case 'promoMaxCapDays': setPromoMaxCapDays(value as number); break;
      case 'autoProvisionDefaultShopOnRegister': setAutoProvisionDefaultShopOnRegister(value as boolean); break;
      case 'promoAutoApproveEnabled': setPromoAutoApproveEnabled(value as boolean); break;
      case 'promoDailySubmitLimit': setPromoDailySubmitLimit(value as number); break;
      case 'promoMinPassScore': setPromoMinPassScore(value as number); break;
      case 'promoAuditHours': setPromoAuditHours(value as number); break;
      case 'promoMaxStrikes': setPromoMaxStrikes(value as number); break;
      case 'promoMaxShopsPerAuthor': setPromoMaxShopsPerAuthor(value as number); break;
      case 'promoTierDays': setPromoTierDays(value as PromoTierDaysConfig); break;
      case 'batchFreezeErrorRate': setBatchFreezeErrorRate(value as number); break;
      case 'minBatchSize': setMinBatchSize(value as number); break;
      case 'holdHours': setHoldHours(value as number); break;
      case 'feeRate': setFeeRate(value as number); break;
      case 'withdrawThreshold': setWithdrawThreshold(value as number); break;
      case 'testSellerIds': setTestSellerIds(value as string); break;
      case 'maxRejectedDisputes30d': setMaxRejectedDisputes30d(value as number); break;
      case 'sellerPortalThemePreset': setSellerPortalThemePreset(value as MarketplaceConfigValues['sellerPortalThemePreset']); break;
      case 'sellerPortalAllowDarkMode': setSellerPortalAllowDarkMode(value as boolean); break;
      case 'sellerPortalBannerVi': setSellerPortalBannerVi(value as string); break;
      case 'sellerPortalBannerEn': setSellerPortalBannerEn(value as string); break;
      case 'trustMinOrderCore': setTrustMinOrderCore(value as number); break;
      case 'trustDailyBillingMinVnd': setTrustDailyBillingMinVnd(value as number); break;
      case 'holidayThemesEnabled': setHolidayThemesEnabled(value as boolean); break;
      case 'holidayScheduleMode': setHolidayScheduleMode(value as HolidayScheduleMode); break;
      case 'holidayActiveFrom': setHolidayActiveFrom(value as string); break;
      case 'holidayActiveUntil': setHolidayActiveUntil(value as string); break;
      case 'holidayAllowedPresets': setHolidayAllowedPresets(value as HolidayBannerPresetId[]); break;
      case 'autoApproveSellerEnabled': setAutoApproveSellerEnabled(value as boolean); break;
      case 'autoApproveSellerTargetStatus': setAutoApproveSellerTargetStatus(value as 'TRIAL' | 'ACTIVE'); break;
    }
  };

  const resetConfigToSaved = () => {
    setTrialProductLimit(savedConfigSnapshot.trialProductLimit);
    setTrialMaxImages(savedConfigSnapshot.trialMaxImages);
    setTrialOrderMax(savedConfigSnapshot.trialOrderMax);
    setTrialInitialDays(savedConfigSnapshot.trialInitialDays);
    setExtendedThresholdDays(savedConfigSnapshot.extendedThresholdDays);
    setExtendedProductLimit(savedConfigSnapshot.extendedProductLimit);
    setExtendedMaxImages(savedConfigSnapshot.extendedMaxImages);
    setActiveProductLimit(savedConfigSnapshot.activeProductLimit);
    setActiveMaxImages(savedConfigSnapshot.activeMaxImages);
    setPromoMaxCapDays(savedConfigSnapshot.promoMaxCapDays);
    setAutoProvisionDefaultShopOnRegister(savedConfigSnapshot.autoProvisionDefaultShopOnRegister);
    setPromoAutoApproveEnabled(savedConfigSnapshot.promoAutoApproveEnabled);
    setPromoDailySubmitLimit(savedConfigSnapshot.promoDailySubmitLimit);
    setPromoMinPassScore(savedConfigSnapshot.promoMinPassScore);
    setPromoAuditHours(savedConfigSnapshot.promoAuditHours);
    setPromoMaxStrikes(savedConfigSnapshot.promoMaxStrikes);
    setPromoMaxShopsPerAuthor(savedConfigSnapshot.promoMaxShopsPerAuthor);
    setPromoTierDays(savedConfigSnapshot.promoTierDays);
    setBatchFreezeErrorRate(savedConfigSnapshot.batchFreezeErrorRate);
    setMinBatchSize(savedConfigSnapshot.minBatchSize);
    setHoldHours(savedConfigSnapshot.holdHours);
    setFeeRate(savedConfigSnapshot.feeRate);
    setWithdrawThreshold(savedConfigSnapshot.withdrawThreshold);
    setTestSellerIds(savedConfigSnapshot.testSellerIds);
    setMaxRejectedDisputes30d(savedConfigSnapshot.maxRejectedDisputes30d);
    setSellerPortalThemePreset(savedConfigSnapshot.sellerPortalThemePreset);
    setSellerPortalAllowDarkMode(savedConfigSnapshot.sellerPortalAllowDarkMode);
    setSellerPortalBannerVi(savedConfigSnapshot.sellerPortalBannerVi);
    setSellerPortalBannerEn(savedConfigSnapshot.sellerPortalBannerEn);
    setTrustMinOrderCore(savedConfigSnapshot.trustMinOrderCore);
    setTrustDailyBillingMinVnd(savedConfigSnapshot.trustDailyBillingMinVnd);
    setHolidayThemesEnabled(savedConfigSnapshot.holidayThemesEnabled);
    setHolidayScheduleMode(savedConfigSnapshot.holidayScheduleMode);
    setHolidayActiveFrom(savedConfigSnapshot.holidayActiveFrom);
    setHolidayActiveUntil(savedConfigSnapshot.holidayActiveUntil);
    setHolidayAllowedPresets(savedConfigSnapshot.holidayAllowedPresets);
    setAutoApproveSellerEnabled(savedConfigSnapshot.autoApproveSellerEnabled);
    setAutoApproveSellerTargetStatus(savedConfigSnapshot.autoApproveSellerTargetStatus);
  };

  // Save Config
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const normalizedTrustMin = Number.isFinite(trustMinOrderCore) ? Math.max(0, Math.round(trustMinOrderCore)) : 10000;
      const normalizedDailyBilling = Number.isFinite(trustDailyBillingMinVnd) ? Math.max(0, Math.round(trustDailyBillingMinVnd)) : 10000;
      const res = await fetch('/api/admin/seller-config', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          default_trial_product_limit: trialProductLimit,
          default_trial_max_images: trialMaxImages,
          default_trial_order_max: trialOrderMax,
          default_trial_initial_days: trialInitialDays,
          trial_extended_threshold_days: extendedThresholdDays,
          trial_extended_product_limit: extendedProductLimit,
          trial_extended_max_images: extendedMaxImages,
          default_active_product_limit: activeProductLimit,
          default_active_max_images: activeMaxImages,
          promo_max_cap_days: promoMaxCapDays,
          auto_provision_default_shop_on_register: autoProvisionDefaultShopOnRegister,
          promo_auto_approve_enabled: promoAutoApproveEnabled,
          promo_daily_submit_limit: promoDailySubmitLimit,
          promo_min_pass_score: promoMinPassScore,
          promo_audit_hours: promoAuditHours,
          promo_max_strikes: promoMaxStrikes,
          promo_max_shops_per_author: promoMaxShopsPerAuthor,
          promo_tier_days: promoTierDays,
          batch_freeze_error_rate: batchFreezeErrorRate,
          min_batch_size_for_freeze: minBatchSize,
          hold_hours: holdHours,
          fee_rate: feeRate,
          withdraw_approval_threshold_core: withdrawThreshold,
          test_seller_ids: testSellerIds.split(',').map((s) => s.trim()).filter(Boolean),
          max_rejected_disputes_30d: maxRejectedDisputes30d,
          seller_portal_theme_preset: sellerPortalThemePreset,
          seller_portal_allow_dark_mode: sellerPortalAllowDarkMode,
          seller_portal_banner_vi: sellerPortalBannerVi,
          seller_portal_banner_en: sellerPortalBannerEn,
          trust_min_order_core: normalizedTrustMin,
          trust_daily_billing_min_vnd: normalizedDailyBilling,
          holiday_themes_enabled: holidayThemesEnabled,
          holiday_schedule_mode: holidayScheduleMode,
          holiday_active_from: datetimeLocalToIso(holidayActiveFrom),
          holiday_active_until: datetimeLocalToIso(holidayActiveUntil),
          holiday_allowed_presets: holidayAllowedPresets,
          ...(canManageAutoApproveSeller
            ? {
                auto_approve_seller_enabled: autoApproveSellerEnabled,
                auto_approve_seller_target_status: autoApproveSellerTargetStatus,
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSavedConfigSnapshot({
          ...currentConfigValues,
          trustMinOrderCore: normalizedTrustMin,
          trustDailyBillingMinVnd: normalizedDailyBilling,
        });
        showToast(
          isEn ? 'Success' : 'Thành công',
          data.message || (isEn ? 'Platform settings saved.' : 'Đã lưu cấu hình sàn TMĐT.'),
          'success'
        );
      } else {
        showToast(isEn ? 'Error' : 'Lỗi', data.error || (isEn ? 'Failed to save configuration' : 'Lưu cấu hình thất bại'), 'error');
      }
    } catch {
      showToast(isEn ? 'Error' : 'Lỗi', isEn ? 'Cannot connect to server' : 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  // Save Quota / Expiry Override for a Shop
  const openOverrideModal = (sellerObj: any) => {
    setOverrideTargetSeller(sellerObj);
    setOverrideProductsInput(
      sellerObj.max_products_override !== null && sellerObj.max_products_override !== undefined
        ? String(sellerObj.max_products_override)
        : ''
    );
    setOverrideImagesInput(
      sellerObj.max_images_per_product_override !== null && sellerObj.max_images_per_product_override !== undefined
        ? String(sellerObj.max_images_per_product_override)
        : ''
    );
    setOverrideExtendDaysInput('');
    setOverrideExpiresAtInput(sellerObj.expires_at ? isoToDatetimeLocal(sellerObj.expires_at) : '');
    setOverrideSetUnlimited(String(sellerObj.status || '').toUpperCase() === 'ACTIVE');
    setOverrideUnbanPromo(false);
    setOverrideResetStrikes(false);
  };

  const handleSaveSellerOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTargetSeller || savingOverride) return;
    setSavingOverride(true);
    try {
      const parsedProducts = overrideProductsInput.trim() === '' ? null : parseInt(overrideProductsInput, 10);
      const parsedImages = overrideImagesInput.trim() === '' ? null : parseInt(overrideImagesInput, 10);
      const parsedExtendDays = overrideExtendDaysInput.trim() === '' ? undefined : parseInt(overrideExtendDaysInput, 10);

      const payload: Record<string, unknown> = {
        max_products_override: parsedProducts !== null && Number.isFinite(parsedProducts) ? parsedProducts : null,
        max_images_per_product_override: parsedImages !== null && Number.isFinite(parsedImages) ? parsedImages : null,
        set_unlimited: overrideSetUnlimited,
        reset_strikes: overrideResetStrikes,
      };
      if (!overrideSetUnlimited) {
        if (typeof parsedExtendDays === 'number' && Number.isFinite(parsedExtendDays) && parsedExtendDays !== 0) {
          payload.extend_days = parsedExtendDays;
        } else if (overrideExpiresAtInput) {
          const iso = datetimeLocalToIso(overrideExpiresAtInput);
          if (iso) payload.expires_at = iso;
        }
      }
      if (overrideUnbanPromo) {
        payload.promo_extension_banned = false;
      }

      const res = await fetch(`/api/admin/sellers/${encodeURIComponent(overrideTargetSeller.id)}/quotas`, {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        showToast(t('common.success'), t('adminMarketplace.quotasPromo.overrideSaved'), 'success');
        setOverrideTargetSeller(null);
        await fetchSellers();
      } else {
        showToast(t('common.error'), data?.error || t('common.error'), 'error');
      }
    } catch {
      showToast(t('common.error'), t('common.error'), 'error');
    } finally {
      setSavingOverride(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-card border border-border rounded-2xl shadow-sm">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Store className="w-5 h-5 text-primary" /> {isEn ? 'E-Commerce Marketplace & Stage 2 Finance Management' : 'Quản Lý Sàn TMĐT & Tài Chính Giai Đoạn 2'}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {isEn
              ? 'Moderate stores, review products, 3-compartment ledger, 3-way reconciliation, and vendor withdrawals.'
              : 'Duyệt gian hàng, xét duyệt sản phẩm, sổ cái 3 ngăn, đối soát 3 nguồn và quản lý rút tiền.'}
          </p>
        </div>

        {/* Tab Controls */}
        <div className="flex items-center flex-wrap gap-1 p-1 bg-muted/60 rounded-xl border border-border text-xs">
          <button
            onClick={() => setActiveTab('sellers')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all ${
              activeTab === 'sellers' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {isEn ? (loading && sellers.length === 0 ? 'Stores (...)' : `Stores (${sellers.length})`) : (loading && sellers.length === 0 ? 'Gian Hàng (...)' : `Gian Hàng (${sellers.length})`)}
          </button>
          <button
            onClick={() => setActiveTab('products')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all ${
              activeTab === 'products' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {isEn
              ? `Products (${productStatusCounts.total || products.length})`
              : `Sản Phẩm (${productStatusCounts.total || products.length})`}
          </button>
          <button
            onClick={() => setActiveTab('ratings')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'ratings' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Star className="w-3.5 h-3.5" /> {isEn ? 'Review Moderation' : 'Duyệt Đánh Giá'}
            {(ratingsStats?.pending_count || 0) > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-black text-[10px] font-bold">
                {ratingsStats.pending_count}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('disputes')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'disputes' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" /> {isEn ? 'Disputes' : 'Khiếu Nại Sàn'}
            {(disputesStats?.open_count || 0) > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full bg-destructive text-white text-[10px] font-bold">
                {disputesStats.open_count}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('ledger')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'ledger' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" /> {isEn ? '3-Compartment Ledger' : 'Sổ Cái 3 Ngăn'}
          </button>
          <button
            onClick={() => setActiveTab('reconciliation')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'reconciliation' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Scale className="w-3.5 h-3.5" /> {isEn ? '3-Way Reconciliation' : 'Đối Soát 3 Nguồn'}
          </button>
          <button
            onClick={() => setActiveTab('withdrawals')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'withdrawals' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Coins className="w-3.5 h-3.5" /> {isEn ? `Withdrawals (${withdrawStats?.pending_count || 0})` : `Rút Tiền (${withdrawStats?.pending_count || 0})`}
          </button>
          <button
            onClick={() => setActiveTab('webhook_exceptions')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'webhook_exceptions' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" /> {isEn ? 'Exceptions' : 'Ngoại Lệ'}
          </button>
          <button
            onClick={() => setActiveTab('promo_extensions')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'promo_extensions' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> {t('adminMarketplace.quotasPromo.logsTabTitle')}
          </button>
          <button
            onClick={() => setActiveTab('config')}
            className={`px-2.5 py-1.5 rounded-lg font-bold transition-all flex items-center gap-1 ${
              activeTab === 'config' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" /> {isEn ? 'Configuration' : 'Cấu Hình'}
          </button>
        </div>
      </div>

      {/* Cảnh báo khóa SePay (§5 Trường hợp 7) */}
      {sepayAlert?.active && (
        <div className="p-3.5 bg-destructive/10 border border-destructive/30 rounded-xl flex items-center justify-between gap-3 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="font-bold">{sepayAlert.message}</span>
          </div>
          <span className="text-[10px] text-muted-foreground shrink-0">{new Date(sepayAlert.last_alert_at).toLocaleString(isEn ? 'en-US' : 'vi-VN')}</span>
        </div>
      )}

      {/* Tab 1: Gian Hàng (Quy tắc 9: 100% table-fixed w-full) */}
      {activeTab === 'sellers' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs">
              <label className="font-semibold text-slate-500 dark:text-slate-400">{t('sellerModerationTable.filterStatusLabel')}</label>
              <select
                value={sellerStatusFilter}
                onChange={(e) => setSellerStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="">{t('sellerModerationTable.filterAll', { count: String(sellers.length) })}</option>
                <option value="PENDING">{t('sellerModerationTable.filterPending')}</option>
                <option value="DORMANT">{t('adminMarketplace.quotasPromo.dormantLabel')}</option>
                <option value="TRIAL">{t('sellerModerationTable.filterTrial')}</option>
                <option value="EXPIRED">{t('adminMarketplace.quotasPromo.expiredLabel')}</option>
                <option value="ACTIVE">{t('sellerModerationTable.filterActive')}</option>
                <option value="SUSPENDED">{t('sellerModerationTable.filterSuspended')}</option>
                <option value="REJECTED">{t('sellerModerationTable.filterRejected')}</option>
              </select>
            </div>
            <button
              onClick={fetchSellers}
              className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> {t('sellerModerationTable.refresh')}
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-sm">
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-bold">
                <tr>
                  <th style={{ width: '28%' }} className="p-3">{t('sellerModerationTable.colStore')}</th>
                  <th style={{ width: '18%' }} className="p-3">{t('sellerModerationTable.colBank')}</th>
                  <th style={{ width: '14%' }} className="p-3">{t('sellerModerationTable.colLimit')}</th>
                  <th style={{ width: '14%' }} className="p-3">{t('sellerModerationTable.colStatus')}</th>
                  <th style={{ width: '26%' }} className="p-3 text-right">{t('sellerModerationTable.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {loading && sellers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500 dark:text-slate-400">
                      <div className="flex items-center justify-center gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin text-primary" />
                        <span>{t('sellerModerationTable.loadingStores')}</span>
                      </div>
                    </td>
                  </tr>
                ) : sellers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-slate-500 dark:text-slate-400">
                      {t('sellerModerationTable.emptyStores')}
                    </td>
                  </tr>
                ) : (
                  sellers.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={s.avatar_url || '/logo.webp'}
                            alt={s.name}
                            className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            onError={(e) => ((e.target as HTMLElement).style.display = 'none')}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-slate-900 dark:text-white truncate" title={s.name}>{s.name}</div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={s.slug}>/{s.slug} • {s.contact_phone || t('sellerModerationTable.noPhone')}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="truncate font-semibold text-slate-900 dark:text-white" title={s.bank_name || t('sellerModerationTable.notSet')}>
                          {s.bank_name || t('sellerModerationTable.notSet')}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={s.bank_account}>
                          {s.bank_account || '—'} {s.bank_account_name ? `(${s.bank_account_name})` : ''}
                        </div>
                      </td>
                      <td className="p-3">
                        {(() => {
                          const rep = getClientTrustTier(s.reputation_score, 75);
                          return (
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="font-bold text-slate-900 dark:text-white">{rep.score} ⭐</span>
                              <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${rep.badgeClass}`}>
                                {t(`trust.tiers.${rep.tier}`)}
                              </span>
                            </div>
                          );
                        })()}
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {(s.max_products_override ?? (s.status === 'ACTIVE' ? 0 : (s.trial_product_limit || 5))) > 0
                            ? `${s.max_products_override ?? s.trial_product_limit ?? 5} ${t('sellerModerationTable.unitProducts')}`
                            : t('adminMarketplace.quotasPromo.unlimitedLabel')}
                          {s.max_images_per_product_override ? ` · ${s.max_images_per_product_override} img` : ''}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={String(s.expires_at || '')}>
                          {s.status === 'ACTIVE'
                            ? t('adminMarketplace.quotasPromo.unlimitedLabel')
                            : s.status === 'DORMANT'
                              ? t('adminMarketplace.quotasPromo.dormantLabel')
                              : s.status === 'EXPIRED'
                                ? t('adminMarketplace.quotasPromo.expiredLabel')
                                : s.expires_at
                                  ? `${t('adminMarketplace.quotasPromo.expiryCol')}: ${formatDateTime(s.expires_at, language, { showTimezone: false })}`
                                  : t('sellerModerationTable.notSet')}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1 flex-wrap">
                          {s.status === 'PENDING' && <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 font-bold text-[10px] border border-amber-500/20">{t('sellerModerationTable.statusPending')}</span>}
                          {s.status === 'DORMANT' && <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[10px] border border-slate-300 dark:border-slate-700">{t('adminMarketplace.quotasPromo.dormantLabel')}</span>}
                          {s.status === 'TRIAL' && <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 font-bold text-[10px] border border-blue-500/20">{t('sellerModerationTable.statusTrial')}</span>}
                          {s.status === 'EXPIRED' && <span className="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 font-bold text-[10px] border border-rose-500/25">{t('adminMarketplace.quotasPromo.expiredLabel')}</span>}
                          {s.status === 'ACTIVE' && <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 font-bold text-[10px] border border-emerald-500/20">{t('sellerModerationTable.statusActive')}</span>}
                          {s.status === 'SUSPENDED' && <span className="px-2 py-0.5 rounded-full bg-destructive/10 text-destructive font-bold text-[10px] border border-destructive/20">{t('sellerModerationTable.statusSuspended')}</span>}
                          {s.status === 'REJECTED' && <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold text-[10px] border border-slate-300 dark:border-slate-700">{t('sellerModerationTable.statusRejected')}</span>}
                          {(s.status === 'TRIAL' || s.status === 'ACTIVE') && (
                            s.approval_mode === 'AUTO' ? (
                              <span
                                data-testid={`seller-approval-badge-${s.id}`}
                                title={t('sellerAutoApprove.badgeAutoTooltip', {
                                  score: String(s.auto_approved_risk_score ?? s.risk_score ?? 0),
                                  time: String(s.auto_approved_at || s.updated_at || ''),
                                })}
                                className="px-1.5 py-0.5 rounded-full bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-bold text-[10px] border border-indigo-500/30"
                              >
                                {t('sellerAutoApprove.badgeAuto')}
                              </span>
                            ) : (
                              <span
                                data-testid={`seller-approval-badge-${s.id}`}
                                className="px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-[10px] border border-slate-300 dark:border-slate-700"
                              >
                                {t('sellerAutoApprove.badgeManual')}
                              </span>
                            )
                          )}
                        </div>
                        {s.is_vacation === 1 && <div className="text-[10px] text-amber-500 font-semibold mt-0.5">{t('sellerModerationTable.onVacation')}</div>}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {s.status === 'PENDING' && (
                            <>
                              <button
                                onClick={() => handleApproveSeller(s.id, 'TRIAL')}
                                className="px-2 py-1 rounded-lg bg-blue-500 text-white font-bold hover:bg-blue-600 transition-colors cursor-pointer"
                                title={t('sellerModerationTable.approveTrialTitle')}
                              >
                                {t('sellerModerationTable.approveTrialBtn')}
                              </button>
                              <button
                                onClick={() => setRequestingInfoSeller(s)}
                                className="px-2 py-1 rounded-lg border border-amber-500/30 text-amber-500 font-bold hover:bg-amber-500/10 cursor-pointer"
                                title={t('sellerModerationTable.requestInfoTitle')}
                              >
                                {t('sellerModerationTable.requestInfoBtn')}
                              </button>
                              <button
                                onClick={() => setRejectingSeller(s)}
                                className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                                title={t('sellerModerationTable.rejectTitle')}
                              >
                                {t('sellerModerationTable.rejectBtn')}
                              </button>
                            </>
                          )}
                          {s.status === 'TRIAL' && (
                            <>
                              <button
                                onClick={() => handleApproveSeller(s.id, 'ACTIVE')}
                                className="px-2 py-1 rounded-lg bg-emerald-500 text-white font-bold hover:bg-emerald-600 cursor-pointer"
                                title={t('sellerModerationTable.promoteActiveTitle')}
                              >
                                {t('sellerModerationTable.promoteActiveBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleSuspendSeller(s, s.status)}
                                className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                              >
                                {t('sellerModerationTable.suspendBtn')}
                              </button>
                            </>
                          )}
                          {s.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => handleToggleSuspendSeller(s, s.status)}
                              className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                            >
                              {t('sellerModerationTable.suspendBtn')}
                            </button>
                          )}
                          {s.status === 'SUSPENDED' && (
                            <button
                              type="button"
                              onClick={() => handleToggleSuspendSeller(s, s.status)}
                              className="px-2 py-1 rounded-lg border border-emerald-500/30 text-emerald-500 font-bold hover:bg-emerald-500/10 cursor-pointer"
                            >
                              {t('sellerModerationTable.unsuspendBtn')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openOverrideModal(s)}
                            className="px-2 py-1 rounded-lg border border-violet-500/35 text-violet-600 dark:text-violet-300 font-bold hover:bg-violet-500/10 cursor-pointer inline-flex items-center gap-1"
                            title={t('adminMarketplace.quotasPromo.overrideModalTitle')}
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>{t('adminMarketplace.quotasPromo.overrideProducts')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setTrustDrawerSeller(s)}
                            className="px-2 py-1 rounded-lg border border-sky-500/30 text-sky-500 font-bold hover:bg-sky-500/10 cursor-pointer inline-flex items-center gap-1"
                            title={t('trust.admin.drawerTitleSeller')}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>{t('trust.admin.actionBtn')}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Sản Phẩm (Quy tắc 9: 100% table-fixed w-full) */}
      {activeTab === 'products' && (
        <div className="space-y-3">
          {/* AI Tự Duyệt Sản Phẩm Control Card */}
          <div className="p-3 rounded-2xl bg-violet-50/70 dark:bg-violet-950/25 border border-violet-200 dark:border-violet-800/50 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Bot className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                <span className="font-bold text-xs text-violet-950 dark:text-violet-100">{t('aiAutomation.modCardTitle')}</span>
                <span
                  title={aiGeminiConfigured ? t('aiAutomation.keyConfigured') : t('aiAutomation.keyMissingHint')}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    aiGeminiConfigured
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                  }`}
                >
                  {aiGeminiConfigured ? t('aiAutomation.keyConfigured') : t('aiAutomation.keyMissing')}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiProductModEnabled}
                    disabled={savingAiMod}
                    onChange={(e) => handleUpdateAiModConfig({ ai_product_mod_enabled: e.target.checked })}
                    className="h-3.5 w-3.5 rounded accent-violet-600 cursor-pointer"
                  />
                  <span>{t('aiAutomation.modAutoToggle')}</span>
                </label>

                <span className="text-[11px] text-muted-foreground font-mono">
                  {t('aiAutomation.modApproveThreshold')} {aiApproveScore} · {t('aiAutomation.modRejectThreshold')} {aiRejectScore}
                </span>

                <button
                  type="button"
                  onClick={handleAiScanPendingProducts}
                  disabled={scanningPendingAi}
                  className="px-2.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {scanningPendingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>{scanningPendingAi ? t('aiAutomation.modScanning') : t('aiAutomation.modScanBtn')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !showAiModLogs;
                    setShowAiModLogs(next);
                    if (next) fetchAiModData();
                  }}
                  className="px-2.5 py-1.5 rounded-xl border border-violet-300 dark:border-violet-700 bg-white dark:bg-slate-900 hover:bg-violet-50 dark:hover:bg-violet-950/40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{t('aiAutomation.modLogsBtn')} ({aiModLogsTotal || aiModLogs.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowAiTraceModal(true)}
                  className="px-2.5 py-1.5 rounded-xl border border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-500/15 hover:bg-violet-100 dark:hover:bg-violet-500/25 text-violet-800 dark:text-violet-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{t('aiAutomation.openTraceModalBtn')}</span>
                </button>
              </div>
            </div>

            {showAiModLogs && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-900 dark:text-white">
                  <span>{t('aiAutomation.modLogsTitle')}</span>
                  <button
                    type="button"
                    onClick={() => setShowAiTraceModal(true)}
                    className="px-2 py-0.5 rounded-lg bg-violet-100 dark:bg-violet-500/20 hover:bg-violet-200 dark:hover:bg-violet-500/30 text-violet-800 dark:text-violet-200 text-[10px] font-bold cursor-pointer"
                  >
                    {t('aiAutomation.openTraceModalBtn')}
                  </button>
                </div>
                <table className="table-fixed w-full text-xs text-left">
                  <thead className="bg-muted/40 border-b border-border text-[10px] uppercase text-muted-foreground font-bold">
                    <tr>
                      <th style={{ width: '14%' }} className="p-2">{t('aiAutomation.colModule')}</th>
                      <th style={{ width: '20%' }} className="p-2">{t('aiAutomation.colTarget')}</th>
                      <th style={{ width: '18%' }} className="p-2">{t('aiAutomation.colDecision')}</th>
                      <th style={{ width: '32%' }} className="p-2">{t('aiAutomation.colSummary')}</th>
                      <th style={{ width: '16%' }} className="p-2 text-right">{t('aiAutomation.colTime')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {aiModLogs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-muted-foreground">
                          {t('aiAutomation.modLogsEmpty')}
                        </td>
                      </tr>
                    ) : (
                      aiModLogs.slice(0, 25).map((log) => (
                        <tr key={log.id} className="hover:bg-muted/20">
                          <td className="p-2 truncate font-mono text-[11px]">{log.model}</td>
                          <td className="p-2 truncate font-mono text-[11px]" title={log.target_id}>{log.target_id}</td>
                          <td className="p-2 truncate font-bold text-[11px]">
                            <div>{log.decision} · {log.score}/100</div>
                            {(Number(log.total_tokens || 0) > 0 || Number(log.latency_ms || 0) > 0) && (
                              <div className="font-mono font-normal text-[10px] text-slate-500 dark:text-slate-400">
                                {Number(log.total_tokens || 0) > 0 ? `${log.prompt_tokens || 0}/${log.output_tokens || 0} tok · ` : ''}{log.latency_ms || 0}ms
                              </div>
                            )}
                          </td>
                          <td className="p-2 truncate text-[11px]" title={isEn ? log.summary_en : log.summary_vi}>
                            <div className="truncate">{isEn ? log.summary_en || log.summary_vi : log.summary_vi || log.summary_en}</div>
                            {Array.isArray(log.guardrail_flags) && log.guardrail_flags.length > 0 && (
                              <div className="font-mono text-[10px] text-amber-700 dark:text-amber-300 truncate">
                                {log.guardrail_flags.join(', ')}
                              </div>
                            )}
                          </td>
                          <td className="p-2 text-right truncate text-[10px] text-muted-foreground font-mono">
                            {log.created_at ? new Date(log.created_at).toLocaleString(isEn ? 'en-US' : 'vi-VN') : ''}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs">
              <label className="font-semibold text-muted-foreground">{isEn ? 'Filter Status:' : 'Lọc Trạng Thái:'}</label>
              <select
                value={productStatusFilter}
                onChange={(e) => setProductStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="">{isEn ? `All (${productStatusCounts.total || products.length})` : `Tất cả (${productStatusCounts.total || products.length})`}</option>
                <option value="PENDING_REVIEW">{isEn ? `Pending Review (${productStatusCounts.pending_review})` : `Chờ Duyệt (${productStatusCounts.pending_review})`}</option>
                <option value="APPROVED">{isEn ? `Approved (${productStatusCounts.approved})` : `Đã Duyệt (${productStatusCounts.approved})`}</option>
                <option value="REJECTED">{isEn ? `Rejected (${productStatusCounts.rejected})` : `Bị Từ Chối (${productStatusCounts.rejected})`}</option>
              </select>
            </div>
            <button
              onClick={() => {
                fetchProducts();
                fetchAiModData();
              }}
              className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted/50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> {t?.glossary?.refresh || (isEn ? 'Refresh' : 'Làm mới')}
            </button>
          </div>

          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '32%' }} className="p-3">{isEn ? 'PRODUCT & GAME' : 'Sản Phẩm & Game'}</th>
                  <th style={{ width: '20%' }} className="p-3">{isEn ? 'STORE' : 'Gian Hàng'}</th>
                  <th style={{ width: '16%' }} className="p-3 text-right">{isEn ? 'PRICE & STOCK' : 'Giá Bán & Tồn Kho'}</th>
                  <th style={{ width: '14%' }} className="p-3">{isEn ? 'STATUS' : 'Trạng Thái'}</th>
                  <th style={{ width: '18%' }} className="p-3 text-right">{isEn ? 'ACTIONS' : 'Thao Tác'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {products.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      {isEn ? 'No products found.' : 'Không có sản phẩm nào.'}
                    </td>
                  </tr>
                ) : (
                  products.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={p.cover_url || '/logo.webp'}
                            alt={p.name}
                            className="w-9 h-9 rounded-lg object-cover border border-border shrink-0"
                            onError={(e) => ((e.target as HTMLElement).style.display = 'none')}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 truncate">
                              <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold shrink-0 ${
                                p.product_type === 'physical'
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                  : 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30'
                              }`}>
                                {p.product_type === 'physical' ? (isEn ? 'Physical' : 'Vật Lý') : (isEn ? 'Digital' : 'Hàng Số')}
                              </span>
                              <span className="font-bold text-foreground truncate" title={p.name}>{p.name}</span>
                            </div>
                            <div className="text-[10px] text-muted-foreground truncate" title={p.game_slug}>Game: {p.game_name || p.game_slug}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-foreground truncate" title={p.seller_name}>{p.seller_name}</div>
                        <div className="text-[10px] text-muted-foreground">BH: {p.warranty_type || '24H'}</div>
                      </td>
                      <td className="p-3 text-right tabular-nums">
                        <div className="font-bold text-primary font-mono tabular-nums">{p.price_core?.toLocaleString(isEn ? 'en-US' : 'vi-VN')} Core</div>
                        <div className="text-[10px] text-muted-foreground tabular-nums">{isEn ? 'Stock:' : 'Kho:'} <span className="text-emerald-500 font-bold">{resolveSellerProductStockCount(p)}</span> | {isEn ? 'Sold:' : 'Đã bán:'} {p.sold_count || 0}</div>
                      </td>
                      <td className="p-3">
                        {p.status === 'PENDING_REVIEW' && <StatusBadge status="PENDING_REVIEW" size="sm" />}
                        {p.status === 'APPROVED' && <StatusBadge status="APPROVED" size="sm" />}
                        {p.status === 'REJECTED' && (
                          <div className="space-y-1">
                            <StatusBadge status="REJECTED" size="sm" />
                            {p.reject_reason && (
                              <p className="text-[10px] text-destructive/90 truncate max-w-[140px]" title={p.reject_reason}>
                                {p.reject_reason}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {p.status === 'PENDING_REVIEW' && (
                            <>
                              <button
                                onClick={() => handleAiReviewProduct(p.id)}
                                disabled={aiReviewingProdId === p.id}
                                className="px-2 py-1 rounded-lg bg-violet-600 text-white font-bold hover:bg-violet-700 cursor-pointer disabled:opacity-50"
                                title={t('aiAutomation.modRowBtn')}
                              >
                                {aiReviewingProdId === p.id ? '...' : t('aiAutomation.modRowBtn')}
                              </button>
                              <button
                                onClick={() => handleApproveProduct(p.id)}
                                className="px-2 py-1 rounded-lg bg-emerald-500 text-white font-bold hover:bg-emerald-600 cursor-pointer"
                              >
                                {isEn ? 'Approve' : 'Duyệt'}
                              </button>
                              <button
                                onClick={() => setRejectingProduct(p)}
                                className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                              >
                                {isEn ? 'Reject' : 'Từ chối'}
                              </button>
                            </>
                          )}
                          {p.status === 'APPROVED' && (
                            <button
                              onClick={() => setRejectingProduct(p)}
                              className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                            >
                              {isEn ? 'Delist' : 'Gỡ bán'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2b: Kiểm Duyệt Đánh Giá Gian Hàng (§A) */}
      {activeTab === 'ratings' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <Star className="w-5 h-5 text-amber-400 fill-amber-400" /> {isEn ? 'Store Ratings Moderation Queue' : 'Hàng Đợi Kiểm Duyệt Đánh Giá Gian Hàng'}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {isEn
                  ? 'Review, approve, or reject customer reviews before displaying them publicly on merchant stores.'
                  : 'Xem xét và phê duyệt hoặc từ chối các đánh giá của người mua trước khi hiển thị công khai trên gian hàng.'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={ratingStatusFilter}
                onChange={(e) => setRatingStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs font-semibold focus:outline-none"
              >
                <option value="ALL">{isEn ? 'All Status' : 'Tất cả trạng thái'}</option>
                <option value="PENDING">{isEn ? 'Pending Review (PENDING)' : 'Chờ kiểm duyệt (PENDING)'}</option>
                <option value="APPROVED">{isEn ? 'Approved (APPROVED)' : 'Đã phê duyệt (APPROVED)'}</option>
                <option value="REJECTED">{isEn ? 'Rejected (REJECTED)' : 'Đã từ chối (REJECTED)'}</option>
              </select>

              <button
                onClick={fetchRatings}
                disabled={loadingRatings}
                className="p-2 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground transition-all cursor-pointer"
                title={isEn ? 'Refresh review list' : 'Làm mới danh sách'}
              >
                <RefreshCw className={`w-4 h-4 ${loadingRatings ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-card border border-border rounded-xl">
              <span className="text-[11px] text-muted-foreground font-semibold">{isEn ? 'Total Reviews' : 'Tổng Đánh Giá'}</span>
              <div className="text-base font-bold text-foreground mt-0.5">{ratingsStats?.total || 0}</div>
            </div>
            <div className="p-3 bg-card border border-amber-500/20 rounded-xl bg-amber-500/5">
              <span className="text-[11px] text-amber-400 font-semibold">{isEn ? 'Pending' : 'Chờ Duyệt'}</span>
              <div className="text-base font-bold text-amber-400 mt-0.5">{ratingsStats?.pending_count || 0}</div>
            </div>
            <div className="p-3 bg-card border border-emerald-500/20 rounded-xl bg-emerald-500/5">
              <span className="text-[11px] text-emerald-400 font-semibold">{isEn ? 'Approved' : 'Đã Duyệt'}</span>
              <div className="text-base font-bold text-emerald-400 mt-0.5">{ratingsStats?.approved_count || 0}</div>
            </div>
            <div className="p-3 bg-card border border-destructive/20 rounded-xl bg-destructive/5">
              <span className="text-[11px] text-destructive font-semibold">{isEn ? 'Rejected' : 'Đã Từ Chối'}</span>
              <div className="text-base font-bold text-destructive mt-0.5">{ratingsStats?.rejected_count || 0}</div>
            </div>
          </div>

          {/* Ratings Table (Single-screen first, table-fixed w-full) */}
          <div className="rounded-2xl border border-border overflow-hidden bg-card shadow-sm">
            <table className="table-fixed w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-muted-foreground font-semibold">
                  <th className="w-[25%] p-3 text-left">{isEn ? 'ORDER & STORE' : 'Đơn Hàng & Gian Hàng'}</th>
                  <th className="w-[20%] p-3 text-left">{isEn ? 'BUYER & RATING' : 'Người Mua & Sao'}</th>
                  <th className="w-[30%] p-3 text-left">{isEn ? 'COMMENT & FEEDBACK' : 'Bình Luận / Nhận Xét'}</th>
                  <th className="w-[12%] p-3 text-center">{isEn ? 'STATUS' : 'Trạng Thái'}</th>
                  <th className="w-[13%] p-3 text-center">{isEn ? 'ACTIONS' : 'Thao Tác'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loadingRatings ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-muted-foreground">
                      <div className="w-6 h-6 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto mb-2" />
                      Đang tải danh sách đánh giá...
                    </td>
                  </tr>
                ) : ratings.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-muted-foreground">
                      Không có đánh giá nào phù hợp với bộ lọc.
                    </td>
                  </tr>
                ) : (
                  ratings.map((r) => (
                    <tr key={r.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3">
                        <div className="font-mono font-bold text-foreground text-xs">{r.order_code}</div>
                        <div className="text-[11px] text-primary-light font-semibold truncate" title={r.seller_name}>
                          {r.seller_name}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono">
                          {r.created_at ? new Date(r.created_at).toLocaleString('vi-VN') : ''}
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="font-semibold text-foreground truncate" title={r.buyer_username || r.buyer_email}>
                          {r.buyer_username || r.buyer_email || 'Khách hàng'}
                        </div>
                        <div className="flex items-center gap-0.5 mt-1">
                          {[1, 2, 3, 4, 5].map((starVal) => (
                            <Star
                              key={starVal}
                              className={`w-3.5 h-3.5 ${
                                starVal <= r.stars
                                  ? 'text-amber-400 fill-amber-400'
                                  : 'text-muted-foreground/30'
                              }`}
                            />
                          ))}
                          <span className="text-[11px] font-bold text-amber-400 ml-1">{r.stars}⭐</span>
                        </div>
                      </td>

                      <td className="p-3">
                        {r.comment ? (
                          <div className="text-[11px] text-foreground line-clamp-2" title={r.comment}>
                            "{r.comment}"
                          </div>
                        ) : (
                          <span className="text-[11px] text-muted-foreground italic">(Không có bình luận chữ)</span>
                        )}
                        {r.reject_reason && (
                          <div className="mt-1 text-[10px] text-destructive bg-destructive/10 p-1 rounded border border-destructive/20 truncate" title={r.reject_reason}>
                            Lý do từ chối: {r.reject_reason}
                          </div>
                        )}
                      </td>

                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.status === 'PENDING'
                            ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30 animate-pulse'
                            : r.status === 'APPROVED'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-destructive/15 text-destructive border border-destructive/30'
                        }`}>
                          {r.status === 'PENDING' ? 'Chờ Duyệt' : r.status === 'APPROVED' ? 'Đã Duyệt' : 'Từ Chối'}
                        </span>
                      </td>

                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {r.status !== 'APPROVED' && (
                            <button
                              onClick={() => handleModerateRating(r.id, 'APPROVED')}
                              disabled={isSubmittingRatingMod}
                              className="px-2 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-[11px] shadow-sm transition-colors"
                              title="Duyệt cho phép hiển thị công khai"
                            >
                              Duyệt
                            </button>
                          )}
                          {r.status !== 'REJECTED' && (
                            <button
                              onClick={() => {
                                setRejectingRating(r);
                                setRatingRejectReason('');
                              }}
                              disabled={isSubmittingRatingMod}
                              className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 font-bold text-[11px] transition-colors"
                              title="Từ chối hiển thị"
                            >
                              Từ Chối
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2c: Xử Lý Khiếu Nại Sàn TMĐT (§B) */}
      {activeTab === 'disputes' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-destructive" /> Hàng Đợi Giải Quyết Khiếu Nại Sàn TMĐT
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Xử lý khiếu nại của người mua trong 168h giữ tiền: Hoàn tiền Core, Đổi mã mới, hoặc Từ chối khiếu nại.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-destructive/30 bg-destructive/5 text-destructive text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={disputeAbusiveFilter}
                  onChange={(e) => setDisputeAbusiveFilter(e.target.checked)}
                  className="rounded text-destructive focus:ring-0"
                />
                <span>Chỉ hiện cờ lạm dụng</span>
              </label>

              <select
                value={disputeStatusFilter}
                onChange={(e) => setDisputeStatusFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs font-semibold focus:outline-none"
              >
                <option value="">Tất cả trạng thái</option>
                <option value="OPEN">Mới mở (OPEN)</option>
                <option value="WAITING_SELLER">Shop đã phản hồi (WAITING)</option>
                <option value="RESOLVED_REFUNDED">Đã hoàn tiền (REFUNDED)</option>
                <option value="RESOLVED_REPLACED">Đã đổi mã (REPLACED)</option>
                <option value="REJECTED">Đã từ chối (REJECTED)</option>
              </select>

              <button
                onClick={fetchDisputes}
                disabled={loadingDisputes}
                className="p-2 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground transition-all"
                title="Làm mới danh sách"
              >
                <RefreshCw className={`w-4 h-4 ${loadingDisputes ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3 bg-card border border-border rounded-xl">
              <span className="text-[11px] text-muted-foreground font-semibold">Tổng Khiếu Nại</span>
              <div className="text-base font-bold text-foreground mt-0.5">{disputesStats?.total || 0}</div>
            </div>
            <div className="p-3 bg-card border border-amber-500/20 rounded-xl bg-amber-500/5">
              <span className="text-[11px] text-amber-400 font-semibold">Chờ Xử Lý</span>
              <div className="text-base font-bold text-amber-400 mt-0.5">
                {(disputesStats?.open_count || 0) + (disputesStats?.waiting_seller_count || 0)}
              </div>
            </div>
            <div className="p-3 bg-card border border-purple-500/20 rounded-xl bg-purple-500/5">
              <span className="text-[11px] text-purple-400 font-semibold">Đã Hoàn Core</span>
              <div className="text-base font-bold text-purple-400 mt-0.5">{disputesStats?.refunded_count || 0}</div>
            </div>
            <div className="p-3 bg-card border border-emerald-500/20 rounded-xl bg-emerald-500/5">
              <span className="text-[11px] text-emerald-400 font-semibold">Đã Đổi Mã</span>
              <div className="text-base font-bold text-emerald-400 mt-0.5">{disputesStats?.replaced_count || 0}</div>
            </div>
            <div className="p-3 bg-card border border-destructive/20 rounded-xl bg-destructive/5">
              <span className="text-[11px] text-destructive font-semibold">Cảnh Báo Lạm Dụng</span>
              <div className="text-base font-bold text-destructive mt-0.5">{disputesStats?.abusive_count || 0}</div>
            </div>
          </div>

          {/* Disputes Table (Single-screen first, table-fixed w-full) */}
          <div className="rounded-2xl border border-border overflow-hidden bg-card shadow-sm">
            <table className="table-fixed w-full text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-muted-foreground font-semibold">
                  <th className="w-[22%] p-3 text-left">Đơn Hàng & Shop</th>
                  <th className="w-[20%] p-3 text-left">Người Mua & Lý Do</th>
                  <th className="w-[26%] p-3 text-left">Chi Tiết & Xem Mã</th>
                  <th className="w-[17%] p-3 text-center">Trạng Thái</th>
                  <th className="w-[15%] p-3 text-center">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loadingDisputes ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-muted-foreground">
                      <div className="w-6 h-6 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto mb-2" />
                      Đang tải danh sách khiếu nại...
                    </td>
                  </tr>
                ) : disputes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-muted-foreground">
                      Không có khiếu nại nào phù hợp với bộ lọc.
                    </td>
                  </tr>
                ) : (
                  disputes.map((d) => (
                    <tr key={d.id} className={`hover:bg-muted/20 transition-colors ${d.is_flagged_abusive ? 'bg-destructive/5' : ''}`}>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold ${
                            d.product_type === 'physical'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                              : 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30'
                          }`}>
                            {d.product_type === 'physical' ? (isEn ? 'Physical' : 'Vật Lý') : (isEn ? 'Digital' : 'Hàng Số')}
                          </span>
                          <span className="font-mono font-bold text-foreground text-xs">{d.order_code}</span>
                        </div>
                        <div className="text-[10px] font-mono text-primary/80 truncate mt-0.5" title={`Mã khiếu nại: ${d.id}`}>
                          ID: {d.id}
                        </div>
                        <div className="text-[11px] text-primary-light font-semibold truncate" title={d.seller_name}>
                          {d.seller_name}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate" title={d.product_name}>
                          {d.product_name}
                        </div>
                        <div className="text-[10px] text-amber-500 font-bold mt-0.5">
                          {Number(d.price_core).toLocaleString()} Core
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="font-semibold text-foreground truncate" title={d.buyer_username || d.buyer_email}>
                          {d.buyer_username || d.buyer_email || 'Khách hàng'}
                        </div>
                        <div className="mt-1 flex items-center gap-1 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            d.reason === 'WRONG_CODE'
                              ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              : d.reason === 'USED_CODE'
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                              : d.reason === 'EXPIRED_CODE'
                              ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20'
                              : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                          }`}>
                            {d.reason === 'WRONG_CODE' ? 'Mã Sai' :
                             d.reason === 'USED_CODE' ? 'Mã Đã Dùng' :
                             d.reason === 'EXPIRED_CODE' ? 'Hết Hạn' : 'Sai Mô Tả'}
                          </span>
                          {Boolean(d.is_flagged_abusive) && (
                            <span className="px-1.5 py-0.5 rounded-md bg-destructive text-white text-[9px] font-black uppercase tracking-wider" title="Người mua có >= 3 khiếu nại bị từ chối trong 30 ngày">
                              ⚠️ LẠM DỤNG
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3">
                        {d.detail && (
                          <div className="text-[11px] text-foreground line-clamp-2" title={d.detail}>
                            "{d.detail}"
                          </div>
                        )}
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${
                            d.buyer_has_viewed_code
                              ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                              : 'bg-muted text-muted-foreground border-border'
                          }`}>
                            {d.buyer_has_viewed_code ? '👁️ Đã xem mã code' : '🔒 Chưa xem mã code'}
                          </span>
                        </div>
                        {d.assistant_recommendation && (
                          <div className="mt-1.5 p-1.5 rounded-lg bg-primary/10 border border-primary/20 text-[10px] space-y-0.5">
                            <div className="font-bold text-primary flex items-center gap-1">
                              <span>🤖 {isEn ? 'AI Assistant' : 'Trợ Lý Tự Động'} ({Math.round(d.assistant_recommendation.confidence * 100)}%):</span>
                              <span className="font-mono uppercase text-foreground">{d.assistant_recommendation.action}</span>
                            </div>
                            <div className="text-muted-foreground line-clamp-2" title={d.assistant_recommendation.reason}>
                              {d.assistant_recommendation.reason}
                            </div>
                          </div>
                        )}
                        {d.seller_response && (
                          <div className="mt-1 text-[10px] text-primary-light bg-muted/40 p-1.5 rounded border border-border/60">
                            <strong>Shop:</strong> {d.seller_response}
                          </div>
                        )}
                        {d.seller_replacement_code && (
                          <div className="mt-0.5 text-[10px] font-mono text-emerald-400 truncate">
                            Mã đổi shop cấp: {d.seller_replacement_code}
                          </div>
                        )}
                      </td>

                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          d.status === 'OPEN'
                            ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30 animate-pulse'
                            : d.status === 'WAITING_SELLER'
                            ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                            : d.status === 'RESOLVED_REPLACED'
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : d.status === 'RESOLVED_REFUNDED'
                            ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                            : 'bg-destructive/15 text-destructive border border-destructive/30'
                        }`}>
                          {d.status === 'OPEN' ? 'Chờ Xử Lý' :
                           d.status === 'WAITING_SELLER' ? 'Shop Đã Đáp' :
                           d.status === 'RESOLVED_REPLACED' ? 'Đã Đổi Mã' :
                           d.status === 'RESOLVED_REFUNDED' ? 'Đã Hoàn Tiền' :
                           'Đã Từ Chối'}
                        </span>
                        {d.resolution_note && (
                          <div className="text-[10px] text-muted-foreground mt-1 truncate" title={d.resolution_note}>
                            {d.resolution_note}
                          </div>
                        )}
                      </td>

                      <td className="p-3 text-center">
                        {['OPEN', 'WAITING_SELLER'].includes(d.status) ? (
                          <button
                            onClick={() => {
                              setResolvingDispute(d);
                              setDisputeDecision('REFUND');
                              setDisputeNote('');
                              setDisputeReplacementCode(d.seller_replacement_code || '');
                            }}
                            className="px-2.5 py-1 rounded-xl bg-destructive hover:opacity-90 text-white font-bold text-[11px] shadow-sm transition-opacity"
                          >
                            Xử Lý Khiếu Nại
                          </button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground font-mono">Đã đóng</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Sổ Cái 3 Ngăn (Ledger) */}
      {activeTab === 'ledger' && (
        <div className="space-y-3">
          {/* Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 bg-card border border-border rounded-xl">
              <span className="text-[11px] text-muted-foreground font-semibold">Đang Giữ (Hold)</span>
              <div className="text-base font-bold text-amber-500 mt-0.5">
                {financeSummary?.total_held_core?.toLocaleString('vi-VN') || 0} Core
              </div>
            </div>
            <div className="p-3.5 bg-card border border-border rounded-xl">
              <span className="text-[11px] text-muted-foreground font-semibold">Khả Dụng (Available)</span>
              <div className="text-base font-bold text-emerald-500 mt-0.5">
                {financeSummary?.total_available_core?.toLocaleString('vi-VN') || 0} Core
              </div>
            </div>
            <div className="p-3.5 bg-card border border-border rounded-xl">
              <span className="text-[11px] text-muted-foreground font-semibold">Đã Chi Trả (Withdrawn)</span>
              <div className="text-base font-bold text-blue-500 mt-0.5">
                {financeSummary?.total_withdrawn_core?.toLocaleString('vi-VN') || 0} Core
              </div>
            </div>
            <div className="p-3.5 bg-card border border-border rounded-xl">
              <span className="text-[11px] text-muted-foreground font-semibold">Tổng Doanh Thu Sàn</span>
              <div className="text-base font-bold text-primary mt-0.5">
                {financeSummary?.total_revenue_core?.toLocaleString('vi-VN') || 0} Core
              </div>
            </div>
          </div>

          {/* Action & Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
            <div className="flex items-center flex-wrap gap-2 text-xs">
              <select
                value={ledgerSellerFilter}
                onChange={(e) => setLedgerSellerFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="">Tất cả gian hàng</option>
                {sellers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>

              <select
                value={ledgerTypeFilter}
                onChange={(e) => setLedgerTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="">Tất cả nghiệp vụ</option>
                <option value="HOLD">HOLD (Giữ tiền)</option>
                <option value="RELEASE">RELEASE (Giải ngân)</option>
                <option value="FEE">FEE (Phí sàn)</option>
                <option value="WITHDRAW">WITHDRAW (Rút tiền)</option>
                <option value="REFUND">REFUND (Hoàn tiền)</option>
                <option value="ADJUST">ADJUST (Điều chỉnh)</option>
              </select>

              <input
                type="date"
                value={ledgerDateFilter}
                onChange={(e) => setLedgerDateFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold focus:outline-none focus:border-primary"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleReleaseHeldOrders}
                disabled={releasingHeld}
                className="px-3 py-1.5 rounded-xl bg-amber-500 text-white hover:bg-amber-600 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                title="Quét và giải ngân ngay các đơn đã qua 168h giữ tiền"
              >
                <Clock className="w-3.5 h-3.5" /> {releasingHeld ? 'Đang giải ngân...' : 'Giải Ngân Đơn Hết Giữ'}
              </button>
              <button
                onClick={fetchFinance}
                className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted/50 text-xs font-semibold flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
              </button>
            </div>
          </div>

          {/* Table Sổ Cái (Rule 9: table-fixed w-full) */}
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '22%' }} className="p-3">Thời Gian & Tác Nhân</th>
                  <th style={{ width: '18%' }} className="p-3">Gian Hàng</th>
                  <th style={{ width: '16%' }} className="p-3">Nghiệp Vụ & Mã Đơn</th>
                  <th style={{ width: '16%' }} className="p-3">Biến Động (Core)</th>
                  <th style={{ width: '28%' }} className="p-3 text-right">3 Ngăn Số Dư Sau Giao Dịch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {ledgerEntries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      Chưa có dòng sổ cái nào được ghi nhận.
                    </td>
                  </tr>
                ) : (
                  ledgerEntries.map((l) => (
                    <tr key={l.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3">
                        <div className="font-bold text-foreground">
                          {new Date(l.created_at).toLocaleString('vi-VN')}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate" title={l.reason}>
                          {l.actor}: {l.reason}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-foreground truncate" title={l.seller_name || l.seller_id}>
                          {l.seller_name || l.seller_id}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          l.type === 'HOLD' ? 'bg-amber-500/10 text-amber-500 border-amber-500/20' :
                          l.type === 'RELEASE' ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20' :
                          l.type === 'FEE' ? 'bg-purple-500/10 text-purple-500 border-purple-500/20' :
                          l.type === 'WITHDRAW' ? 'bg-blue-500/10 text-blue-500 border-blue-500/20' :
                          l.type === 'REFUND' ? 'bg-destructive/10 text-destructive border-destructive/20' :
                          'bg-muted text-muted-foreground border-border'
                        }`}>
                          {l.type}
                        </span>
                        {l.order_code && (
                          <div className="text-[10px] text-muted-foreground font-mono mt-0.5 truncate" title={l.order_code}>
                            {l.order_code}
                          </div>
                        )}
                      </td>
                      <td className="p-3 font-bold font-mono">
                        <span className={l.amount_core >= 0 ? 'text-emerald-500' : 'text-destructive'}>
                          {l.amount_core >= 0 ? `+${l.amount_core.toLocaleString('vi-VN')}` : l.amount_core.toLocaleString('vi-VN')} Core
                        </span>
                      </td>
                      <td className="p-3 text-right font-mono text-[11px]">
                        <div>Giữ: <span className="text-amber-500 font-bold">{Number(l.balance_held_after).toLocaleString('vi-VN')}</span></div>
                        <div className="text-muted-foreground text-[10px]">
                          Khả dụng: <span className="text-emerald-500 font-bold">{Number(l.balance_available_after).toLocaleString('vi-VN')}</span> | Đã rút: {Number(l.balance_withdrawn_after).toLocaleString('vi-VN')}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Đối Soát 3 Nguồn (Reconciliation) */}
      {activeTab === 'reconciliation' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 px-1">
            <div>
              <h3 className="text-xs font-bold text-foreground">Đối Soát 3 Nguồn: Sổ Đơn — Giao Dịch SePay — Sổ Cái</h3>
              <p className="text-[11px] text-muted-foreground">Kiểm tra tính nhất quán tuyệt đối giữa tiền nhận từ ngân hàng và số dư ghi sổ.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleRunReconciliation}
                disabled={runningRec}
                className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${runningRec ? 'animate-spin' : ''}`} />
                {runningRec ? 'Đang đối soát...' : 'Chạy Đối Soát Tay Ngay'}
              </button>
            </div>
          </div>

          {/* Lịch sử phiên đối soát */}
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <div className="p-3 border-b border-border bg-muted/20 font-bold text-xs flex items-center justify-between">
              <span>Lịch Sử Các Phiên Đối Soát Gần Nhất</span>
              <span className="text-[11px] text-muted-foreground">Tự động mỗi ngày lúc 00:30 VN</span>
            </div>
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '22%' }} className="p-3">Ngày Đối Soát</th>
                  <th style={{ width: '20%' }} className="p-3">Số Đơn / SePay / Dòng Sổ</th>
                  <th style={{ width: '18%' }} className="p-3">Khớp Dữ Liệu</th>
                  <th style={{ width: '18%' }} className="p-3">Số Ngoại Lệ</th>
                  <th style={{ width: '22%' }} className="p-3 text-right">Trạng Thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recRuns.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-muted-foreground">Chưa có phiên đối soát nào được chạy.</td>
                  </tr>
                ) : (
                  recRuns.map((r) => (
                    <tr key={r.id} className="hover:bg-muted/20">
                      <td className="p-3 font-bold text-foreground">{r.run_date}</td>
                      <td className="p-3">{r.total_orders} đơn / {r.total_sepay_transactions} SePay / {r.total_ledger_lines} sổ</td>
                      <td className="p-3 font-semibold text-emerald-500">{r.matched_count} khớp</td>
                      <td className="p-3">
                        <span className={`font-bold ${r.exception_count > 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
                          {r.exception_count} ngoại lệ
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        {r.status === 'COMPLETED' ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 font-bold text-[10px] border border-emerald-500/20">
                            100% Khớp Chuẩn
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 font-bold text-[10px] border border-amber-500/20">
                            Có Ngoại Lệ
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Danh sách ngoại lệ */}
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <div className="p-3 border-b border-border bg-muted/20 font-bold text-xs flex items-center justify-between">
              <span>Danh Sách Ngoại Lệ Cần Xử Lý ({recExceptions.filter((e) => e.status === 'OPEN').length} mở)</span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setRecExceptionFilter('OPEN')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${recExceptionFilter === 'OPEN' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                >
                  Chưa xử lý
                </button>
                <button
                  onClick={() => setRecExceptionFilter('')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${recExceptionFilter === '' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                >
                  Tất cả
                </button>
              </div>
            </div>
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '18%' }} className="p-3">Nguồn & Thời Gian</th>
                  <th style={{ width: '22%' }} className="p-3">Mã Tham Chiếu / Đơn</th>
                  <th style={{ width: '18%' }} className="p-3">Kỳ Vọng / Thực Tế</th>
                  <th style={{ width: '28%' }} className="p-3">Nguyên Nhân Gợi Ý</th>
                  <th style={{ width: '14%' }} className="p-3 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recExceptions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-muted-foreground">Không có ngoại lệ nào.</td>
                  </tr>
                ) : (
                  recExceptions.map((ex) => (
                    <tr key={ex.id} className="hover:bg-muted/20">
                      <td className="p-3">
                        <span className="px-1.5 py-0.5 rounded bg-muted text-[10px] font-bold border border-border">{ex.source}</span>
                        <div className="text-[10px] text-muted-foreground mt-0.5">{new Date(ex.created_at).toLocaleDateString('vi-VN')}</div>
                      </td>
                      <td className="p-3 font-mono truncate" title={ex.reference_id}>{ex.reference_id}</td>
                      <td className="p-3 font-mono">
                        <div>KV: {ex.expected_amount?.toLocaleString('vi-VN')}</div>
                        <div className="text-muted-foreground text-[10px]">TT: {ex.actual_amount?.toLocaleString('vi-VN')}</div>
                      </td>
                      <td className="p-3">
                        <div className="truncate text-foreground font-semibold" title={ex.suggested_cause}>{ex.suggested_cause}</div>
                        {ex.resolved_note && <div className="text-[10px] text-emerald-500 truncate" title={ex.resolved_note}>✓ {ex.resolved_by}: {ex.resolved_note}</div>}
                      </td>
                      <td className="p-3 text-right">
                        {ex.status === 'OPEN' ? (
                          <button
                            onClick={() => setResolvingEx(ex)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500 text-white font-bold hover:bg-emerald-600 text-[11px]"
                          >
                            Xử lý
                          </button>
                        ) : (
                          <span className="text-[10px] font-bold text-muted-foreground">Đã xử lý</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Duyệt Rút Tiền (Withdrawals) */}
      {activeTab === 'withdrawals' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-xs">
              <label className="font-semibold text-muted-foreground">Lọc Trạng Thái:</label>
              <select
                value={withdrawalFilter}
                onChange={(e) => setWithdrawalFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="">Tất cả ({withdrawals.length})</option>
                <option value="PENDING">Chờ Duyệt (PENDING)</option>
                <option value="APPROVED">Đã Duyệt (APPROVED)</option>
                <option value="PAID">Đã Chi Trả (PAID)</option>
                <option value="REJECTED">Từ Chối (REJECTED)</option>
              </select>
            </div>
            <button
              onClick={fetchWithdrawals}
              className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted/50 text-xs font-semibold flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
            </button>
          </div>

          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '20%' }} className="p-3">Thời Gian & Người Yêu Cầu</th>
                  <th style={{ width: '20%' }} className="p-3">Gian Hàng</th>
                  <th style={{ width: '24%' }} className="p-3">Tài Khoản Nhận</th>
                  <th style={{ width: '16%' }} className="p-3">Số Tiền & Trạng Thái</th>
                  <th style={{ width: '20%' }} className="p-3 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {withdrawals.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      Không có yêu cầu rút tiền nào.
                    </td>
                  </tr>
                ) : (
                  withdrawals.map((w) => (
                    <tr key={w.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3">
                        <div className="font-bold text-foreground">{new Date(w.created_at).toLocaleString('vi-VN')}</div>
                        <div className="text-[10px] text-muted-foreground truncate" title={w.requested_by}>Bởi: {w.requested_by}</div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-foreground truncate" title={w.seller_name}>{w.seller_name}</div>
                        <div className="text-[10px] text-muted-foreground">Khả dụng: {Number(w.available_balance_core || 0).toLocaleString('vi-VN')} Core</div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-foreground truncate" title={w.bank_name}>{w.bank_name}</div>
                        <div className="text-[10px] text-muted-foreground font-mono truncate" title={`${w.bank_account} - ${w.bank_account_name}`}>
                          {w.bank_account} ({w.bank_account_name})
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold font-mono text-primary text-sm">{Number(w.amount_core).toLocaleString('vi-VN')} Core</div>
                        <div>
                          {w.status === 'PENDING' && <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 font-bold text-[10px] border border-amber-500/20">Chờ duyệt</span>}
                          {w.status === 'APPROVED' && <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 font-bold text-[10px] border border-blue-500/20">Chờ chuyển</span>}
                          {w.status === 'PAID' && <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 font-bold text-[10px] border border-emerald-500/20">Đã chi trả</span>}
                          {w.status === 'REJECTED' && <span className="px-2 py-0.5 rounded-full bg-destructive/10 text-destructive font-bold text-[10px] border border-destructive/20">Đã từ chối</span>}
                        </div>
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {w.status === 'PENDING' && (
                            <>
                              <button
                                onClick={() => handleApproveWithdrawal(w.id)}
                                className="px-2 py-1 rounded-lg bg-emerald-500 text-white font-bold hover:bg-emerald-600 text-[11px]"
                              >
                                Duyệt
                              </button>
                              <button
                                onClick={() => setRejectingWithdrawal(w)}
                                className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 text-[11px]"
                              >
                                Từ chối
                              </button>
                            </>
                          )}
                          {w.status === 'APPROVED' && (
                            <>
                              <button
                                onClick={() => setPayingWithdrawal(w)}
                                className="px-2 py-1 rounded-lg bg-primary text-primary-foreground font-bold hover:bg-primary/90 text-[11px]"
                                title="Xác nhận đã chuyển khoản thành công"
                              >
                                Đã Chuyển
                              </button>
                              <button
                                onClick={() => setRejectingWithdrawal(w)}
                                className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 text-[11px]"
                              >
                                Từ chối
                              </button>
                            </>
                          )}
                          {w.status === 'PAID' && (
                            <span className="text-[10px] text-emerald-500 font-bold">✓ Đã chuyển</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 6: Ngoại Lệ Webhook */}
      {activeTab === 'webhook_exceptions' && (
        <div className="space-y-3">
          <div className="p-3 bg-muted/20 border border-border rounded-xl text-xs">
            <h4 className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" /> Giám Sát & Xử Lý Ngoại Lệ SePay Webhook (§5 & §7)
            </h4>
            <p className="text-muted-foreground text-[11px] mt-0.5">
              Các giao dịch chuyển thiếu tiền (UNDERPAID), thừa tiền, thanh toán trùng hoặc giao dịch sau khi đơn đã hết hạn.
            </p>
          </div>

          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '20%' }} className="p-3">Thời Gian & Mã Giao Dịch</th>
                  <th style={{ width: '22%' }} className="p-3">Mã Tham Chiếu / Đơn</th>
                  <th style={{ width: '18%' }} className="p-3">Số Tiền (KV / Nhận)</th>
                  <th style={{ width: '28%' }} className="p-3">Chi Tiết Ngoại Lệ</th>
                  <th style={{ width: '12%' }} className="p-3 text-right">Thao Tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recExceptions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      Không có ngoại lệ webhook nào. Toàn bộ giao dịch đều khớp chuẩn xác 100%!
                    </td>
                  </tr>
                ) : (
                  recExceptions.map((ex) => (
                    <tr key={ex.id} className="hover:bg-muted/20">
                      <td className="p-3">
                        <div className="font-bold font-mono">{new Date(ex.created_at).toLocaleDateString('vi-VN')}</div>
                        <div className="text-[10px] text-muted-foreground font-mono">{ex.run_id}</div>
                      </td>
                      <td className="p-3 font-mono truncate" title={ex.reference_id}>{ex.reference_id}</td>
                      <td className="p-3 font-mono">
                        <div>Nhận: <span className="font-bold text-primary">{ex.actual_amount?.toLocaleString('vi-VN')}đ</span></div>
                        <div className="text-[10px] text-muted-foreground">Cần: {ex.expected_amount?.toLocaleString('vi-VN')}đ</div>
                      </td>
                      <td className="p-3">
                        <div className="truncate font-semibold text-foreground" title={ex.suggested_cause}>{ex.suggested_cause}</div>
                        {ex.resolved_note && <div className="text-[10px] text-emerald-500 truncate" title={ex.resolved_note}>✓ {ex.resolved_note}</div>}
                      </td>
                      <td className="p-3 text-right">
                        {ex.status === 'OPEN' ? (
                          <button
                            onClick={() => setResolvingEx(ex)}
                            className="px-2 py-1 rounded-lg bg-emerald-500 text-white font-bold hover:bg-emerald-600 text-[11px]"
                          >
                            Xử lý
                          </button>
                        ) : (
                          <span className="text-[10px] text-muted-foreground font-bold">Đã xong</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab: Promo Extensions Audit Log (Lazy-Loaded) */}
      {activeTab === 'promo_extensions' && (
        <Suspense
          fallback={
            <div className="p-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-violet-500" aria-hidden="true" />
              <span>{t('common.loading')}</span>
            </div>
          }
        >
          <AdminPromoExtensionsPanel
            getAdminHeaders={getAdminHeaders}
            onShowToast={showToast}
            onSellerUpdated={() => {
              void fetchSellers();
            }}
          />
        </Suspense>
      )}

      {/* Tab 7: Cấu Hình Hạn Mức & Giai Đoạn 2 (Lazy-split 4-group panel with dirty tracking & sticky save bar) */}
      {activeTab === 'config' && (
        <Suspense
          fallback={
            <div className="p-8 bg-card border border-border rounded-2xl flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin text-violet-500" aria-hidden="true" />
              <span>{isEn ? 'Loading platform configuration...' : 'Đang tải cấu hình sàn TMĐT...'}</span>
            </div>
          }
        >
          <SellerMarketplaceConfigPanel
            values={currentConfigValues}
            savedSnapshot={savedConfigSnapshot}
            savingConfig={savingConfig}
            canManageAutoApproveSeller={canManageAutoApproveSeller}
            onUpdateField={updateConfigField}
            onResetToSaved={resetConfigToSaved}
            onSubmitConfig={handleSaveConfig}
            isoToDatetimeLocal={isoToDatetimeLocal}
            datetimeLocalToIso={datetimeLocalToIso}
          />
        </Suspense>
      )}

      {/* Modal: Từ Chối Gian Hàng */}
      {rejectingSeller && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-destructive">Từ Chối Gian Hàng: {rejectingSeller.name}</h4>
              <button onClick={() => setRejectingSeller(null)}><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleRejectSeller} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Lý do từ chối (Bắt buộc) *</label>
                <textarea
                  rows={3}
                  required
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Nêu rõ lý do không đạt yêu cầu..."
                  className="w-full p-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingSeller(null)}
                  className="px-3 py-1.5 rounded-lg border border-border"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-destructive text-white font-bold"
                >
                  Xác Nhận Từ Chối
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Yêu Cầu Bổ Sung Thông Tin */}
      {requestingInfoSeller && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">Yêu Cầu Bổ Sung: {requestingInfoSeller.name}</h4>
              <button onClick={() => setRequestingInfoSeller(null)}><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleRequestInfoSeller} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Nội dung yêu cầu người bán bổ sung *</label>
                <textarea
                  rows={3}
                  required
                  value={requestInfoNote}
                  onChange={(e) => setRequestInfoNote(e.target.value)}
                  placeholder="Ví dụ: Vui lòng bổ sung số tài khoản ngân hàng chính xác..."
                  className="w-full p-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRequestingInfoSeller(null)}
                  className="px-3 py-1.5 rounded-lg border border-border"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  Gửi Yêu Cầu
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Từ Chối Sản Phẩm */}
      {rejectingProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-destructive">Từ Chối Sản Phẩm: {rejectingProduct.name}</h4>
              <button onClick={() => setRejectingProduct(null)}><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleRejectProduct} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Lý do từ chối *</label>
                <textarea
                  rows={3}
                  required
                  value={prodRejectReason}
                  onChange={(e) => setProdRejectReason(e.target.value)}
                  placeholder="Giá bán quá cao / Mô tả không rõ ràng..."
                  className="w-full p-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingProduct(null)}
                  className="px-3 py-1.5 rounded-lg border border-border"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-destructive text-white font-bold"
                >
                  Xác Nhận Từ Chối
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Giải Quyết Ngoại Lệ Đối Soát */}
      {resolvingEx && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">Xử Lý Ngoại Lệ: {resolvingEx.reference_id}</h4>
              <button onClick={() => setResolvingEx(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="text-xs text-muted-foreground p-2.5 bg-muted/40 rounded-xl">
              {resolvingEx.suggested_cause}
            </div>
            <form onSubmit={handleResolveException} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Ghi chú xử lý / Biên bản *</label>
                <textarea
                  rows={3}
                  required
                  value={resolveNote}
                  onChange={(e) => setResolveNote(e.target.value)}
                  placeholder="Ví dụ: Đã hoàn lại 50.000đ tiền thừa cho khách qua ví Core..."
                  className="w-full p-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResolvingEx(null)}
                  className="px-3 py-1.5 rounded-lg border border-border"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-emerald-500 text-white font-bold"
                >
                  Đánh Dấu Đã Xong
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Từ Chối Rút Tiền */}
      {rejectingWithdrawal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-destructive">Từ Chối Rút Tiền ({rejectingWithdrawal.amount_core} Core)</h4>
              <button onClick={() => setRejectingWithdrawal(null)}><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleRejectWithdrawal} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Lý do từ chối (Bắt buộc) *</label>
                <textarea
                  rows={3}
                  required
                  value={withdrawRejectReason}
                  onChange={(e) => setWithdrawRejectReason(e.target.value)}
                  placeholder="Thông tin tài khoản ngân hàng không chính xác / Gian hàng đang có tranh chấp..."
                  className="w-full p-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingWithdrawal(null)}
                  className="px-3 py-1.5 rounded-lg border border-border"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-destructive text-white font-bold"
                >
                  Xác Nhận Từ Chối & Hoàn Tiền
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Xác Nhận Đã Chuyển Khoản Rút Tiền */}
      {payingWithdrawal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold">Xác Nhận Đã Chuyển Khoản</h4>
              <button onClick={() => setPayingWithdrawal(null)}><X className="w-4 h-4" /></button>
            </div>
            <div className="text-xs p-3 bg-muted/40 rounded-xl space-y-1">
              <div>Số tiền: <span className="font-bold text-primary">{payingWithdrawal.amount_core?.toLocaleString('vi-VN')} Core</span></div>
              <div>Ngân hàng: <span className="font-bold">{payingWithdrawal.bank_name}</span></div>
              <div>STK: <span className="font-mono font-bold">{payingWithdrawal.bank_account}</span></div>
              <div>Tên người nhận: <span className="font-bold">{payingWithdrawal.bank_account_name}</span></div>
            </div>
            <form onSubmit={handleMarkPaidWithdrawal} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Mã tham chiếu ngân hàng / Ghi chú</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="Mã giao dịch FT... / Đã chuyển qua Internet Banking"
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayingWithdrawal(null)}
                  className="px-3 py-1.5 rounded-lg border border-border"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold"
                >
                  Xác Nhận Đã Chi Trả
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Từ Chối Đánh Giá (§A) */}
      {rejectingRating && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4 animate-scale-in">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-destructive flex items-center gap-1.5">
                <Star className="w-4 h-4" /> Từ Chối Đánh Giá ({rejectingRating.stars}⭐)
              </h4>
              <button onClick={() => setRejectingRating(null)} className="p-1 rounded hover:bg-muted text-muted-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs bg-muted/60 p-3 rounded-xl space-y-1">
              <div>Shop: <strong>{rejectingRating.seller_name}</strong></div>
              <div>Người mua: <strong>{rejectingRating.buyer_username || rejectingRating.buyer_email}</strong></div>
              <div className="italic text-muted-foreground">"{rejectingRating.comment || '(Không có chữ)'}"</div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleModerateRating(rejectingRating.id, 'REJECTED', ratingRejectReason);
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-semibold mb-1">Lý do từ chối (Bắt buộc) *</label>
                <input
                  type="text"
                  required
                  value={ratingRejectReason}
                  onChange={(e) => setRatingRejectReason(e.target.value)}
                  placeholder="Spam / Ngôn từ không phù hợp / Trùng lặp..."
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-destructive text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectingRating(null)}
                  className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted font-semibold"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingRatingMod}
                  className="px-4 py-1.5 rounded-xl bg-destructive text-white font-bold shadow-sm disabled:opacity-50"
                >
                  {isSubmittingRatingMod ? 'Đang xử lý...' : 'Xác Nhận Từ Chối'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Giải Quyết Khiếu Nại Sàn TMĐT (§B) */}
      {resolvingDispute && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4 animate-scale-in">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold flex items-center gap-2 text-foreground">
                <ShieldAlert className="w-5 h-5 text-destructive" /> Quyết Định Xử Lý Khiếu Nại Sàn
              </h3>
              <button onClick={() => setResolvingDispute(null)} className="p-1 rounded hover:bg-muted text-muted-foreground">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Thông tin đơn và khiếu nại */}
            <div className="text-xs bg-muted/60 p-3.5 rounded-xl space-y-1.5 border border-border/80">
              <div className="flex justify-between items-center">
                <span>Mã khiếu nại: <strong className="font-mono text-primary-light">{resolvingDispute.id}</strong></span>
                <span className="font-bold text-amber-500">{Number(resolvingDispute.price_core).toLocaleString()} Core</span>
              </div>
              <div className="flex justify-between items-center">
                <span>Đơn hàng: <strong className="font-mono text-foreground">{resolvingDispute.order_code}</strong></span>
                <span className="text-muted-foreground">Mã code: <strong className="font-mono">{resolvingDispute.delivered_code || '(Chưa cấp)'}</strong></span>
              </div>
              <div className="flex justify-between items-center text-muted-foreground">
                <span>Shop: <strong className="text-primary-light">{resolvingDispute.seller_name}</strong></span>
                <span>Khách: <strong className="text-foreground">{resolvingDispute.buyer_username || resolvingDispute.buyer_email}</strong></span>
              </div>
              <div className="pt-1 border-t border-border/60">
                Lý do báo: <span className="font-semibold text-destructive">
                  {resolvingDispute.reason === 'WRONG_CODE' ? 'Mã sai định dạng' :
                   resolvingDispute.reason === 'USED_CODE' ? 'Mã đã qua sử dụng' :
                   resolvingDispute.reason === 'EXPIRED_CODE' ? 'Mã hết hạn' : 'Sai mô tả'}
                </span>
                {resolvingDispute.detail && <span className="text-muted-foreground italic"> — "{resolvingDispute.detail}"</span>}
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  resolvingDispute.buyer_has_viewed_code
                    ? 'bg-amber-500/15 text-amber-400 border border-amber-500/20'
                    : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/20'
                }`}>
                  {resolvingDispute.buyer_has_viewed_code ? '⚠️ Khách đã xem mã trên web' : '🔒 Khách chưa từng xem mã'}
                </span>
                {Boolean(resolvingDispute.is_flagged_abusive) && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-black bg-destructive text-white uppercase">
                    Cảnh báo lạm dụng (từ 3 khiếu nại bị từ chối 30 ngày)
                  </span>
                )}
              </div>
              {resolvingDispute.seller_response && (
                <div className="text-[11px] bg-card p-2 rounded border border-border mt-1">
                  <span className="text-primary-light font-semibold block">Phản hồi từ shop:</span>
                  <span className="text-foreground">{resolvingDispute.seller_response}</span>
                </div>
              )}
              {resolvingDispute.seller_replacement_code && (
                <div className="text-[11px] font-mono text-emerald-400">
                  Mã thay thế shop nạp sẵn: <strong>{resolvingDispute.seller_replacement_code}</strong>
                </div>
              )}
            </div>

            <form onSubmit={handleResolveDispute} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold mb-1.5">Lựa Chọn Quyết Định (1 trong 3) *</label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setDisputeDecision('REFUND')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all ${
                      disputeDecision === 'REFUND'
                        ? 'bg-purple-500/15 border-purple-500 text-purple-400 shadow-sm'
                        : 'border-border bg-background text-muted-foreground hover:border-border/80'
                    }`}
                  >
                    1. Hoàn Tiền Core
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisputeDecision('REPLACE')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all ${
                      disputeDecision === 'REPLACE'
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-400 shadow-sm'
                        : 'border-border bg-background text-muted-foreground hover:border-border/80'
                    }`}
                  >
                    2. Đổi Mã Mới
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisputeDecision('REJECT')}
                    className={`p-2.5 rounded-xl border text-center font-bold transition-all ${
                      disputeDecision === 'REJECT'
                        ? 'bg-destructive/15 border-destructive text-destructive shadow-sm'
                        : 'border-border bg-background text-muted-foreground hover:border-border/80'
                    }`}
                  >
                    3. Từ Chối Khiếu Nại
                  </button>
                </div>
              </div>

              {disputeDecision === 'REFUND' && (
                <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-[11px] text-purple-300 leading-relaxed">
                  ℹ️ Tiền ({Number(resolvingDispute.price_core).toLocaleString()} Core) sẽ được hoàn trả nguyên tử vào ví của khách hàng. Ghi sổ cái REFUND. {resolvingDispute.buyer_has_viewed_code ? 'Khách đã xem mã -> Mở ngoại lệ đối soát CODE_VIEWED_REFUND.' : 'Khách chưa xem mã -> Mã tự động thu hồi (RECALLED).'}
                </div>
              )}

              {disputeDecision === 'REPLACE' && (
                <div>
                  <label className="block font-semibold mb-1">Mã Quà Tặng Thay Thế Bàn Giao Cho Khách *</label>
                  <input
                    type="text"
                    required
                    value={disputeReplacementCode}
                    onChange={(e) => setDisputeReplacementCode(e.target.value)}
                    placeholder="Nhập mã thay thế..."
                    className="w-full font-mono px-3.5 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-emerald-500 text-xs font-bold"
                  />
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Đơn hàng sẽ quay về trạng thái PAID, giữ nguyên thời hạn giải ngân hold_until cũ.
                  </p>
                </div>
              )}

              {disputeDecision === 'REJECT' && (
                <div className="p-2.5 rounded-xl bg-muted/60 border border-border text-[11px] text-muted-foreground leading-relaxed">
                  ℹ️ Đơn hàng sẽ quay về trạng thái PAID và tiếp tục chu trình giải ngân bình thường sau 168 giờ. Lý do từ chối sẽ hiển thị cho khách hàng xem.
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1">Lý Do / Ghi Chú Giải Quyết Bắt Buộc *</label>
                <textarea
                  rows={2}
                  required
                  value={disputeNote}
                  onChange={(e) => setDisputeNote(e.target.value)}
                  placeholder="Nhập lý do ra quyết định để lưu biên bản kiểm toán và gửi thông báo..."
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary text-xs resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setResolvingDispute(null)}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted font-semibold"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDisputeResolve}
                  className={`px-5 py-2 rounded-xl font-bold shadow-sm text-white disabled:opacity-50 transition-colors ${
                    disputeDecision === 'REFUND'
                      ? 'bg-purple-600 hover:bg-purple-700'
                      : disputeDecision === 'REPLACE'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-destructive hover:opacity-90'
                  }`}
                >
                  {isSubmittingDisputeResolve ? 'Đang xử lý...' : 'Xác Nhận Quyết Định'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {trustDrawerSeller && (
          <AdminTrustDrawer
            isOpen={Boolean(trustDrawerSeller)}
            entityType="SELLER"
            entityId={String(trustDrawerSeller.id)}
            entityName={String(trustDrawerSeller.name || trustDrawerSeller.slug || trustDrawerSeller.id)}
            initialScore={trustDrawerSeller.reputation_score ?? 75}
            onClose={() => setTrustDrawerSeller(null)}
            onAdjusted={(newScore) => {
              setSellers((prev) =>
                prev.map((row) => (row.id === trustDrawerSeller.id ? { ...row, reputation_score: newScore } : row))
              );
              setTrustDrawerSeller((prev: any) => (prev ? { ...prev, reputation_score: newScore } : null));
            }}
            onShowToast={onShowToast}
          />
        )}
      </Suspense>

      {pendingSuspendTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {pendingSuspendTarget.isSuspending ? (
                  <Lock className="w-5 h-5 text-destructive shrink-0" />
                ) : (
                  <Unlock className="w-5 h-5 text-emerald-500 shrink-0" />
                )}
                <h3 className="text-sm font-bold text-foreground">
                  {pendingSuspendTarget.isSuspending
                    ? isEn
                      ? `Suspend Shop "${pendingSuspendTarget.seller.name}"`
                      : `Tạm Khóa Gian Hàng "${pendingSuspendTarget.seller.name}"`
                    : isEn
                    ? `Unsuspend Shop "${pendingSuspendTarget.seller.name}"`
                    : `Mở Khóa Gian Hàng "${pendingSuspendTarget.seller.name}"`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPendingSuspendTarget(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pendingSuspendTarget.isSuspending ? (
              <div className="space-y-3 text-xs">
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-destructive/10 border border-destructive/25 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={suspendFraudBan}
                    onChange={(e) => setSuspendFraudBan(e.target.checked)}
                    className="mt-0.5 rounded accent-destructive"
                  />
                  <span className="text-foreground leading-relaxed">
                    {isEn
                      ? 'Mark as permanent fraud ban (fraud_ban = 1) and flag cross-linked shops via INTERNAL_BAN_LINK.'
                      : 'Khóa do vi phạm / lừa đảo (fraud_ban = 1) và bật cảnh báo chéo INTERNAL_BAN_LINK cho toàn bộ shop trùng định danh.'}
                  </span>
                </label>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">
                    {isEn ? 'Reason (optional)' : 'Lý do (tùy chọn)'}
                  </label>
                  <input
                    type="text"
                    value={suspendReason}
                    onChange={(e) => setSuspendReason(e.target.value)}
                    placeholder={isEn ? 'Enter moderation reason...' : 'Nhập lý do khóa gian hàng...'}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2 text-xs text-muted-foreground bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3">
                <p>{needsRestoreStatus
                  ? t('sellerSuspension.unknownPriorStatus')
                  : t('sellerSuspension.restoreStatus', { status: savedRestoreStatus })}</p>
                {needsRestoreStatus && (
                  <label className="block space-y-1">
                    <span>{t('sellerSuspension.statusLabel')}</span>
                    <select
                      className="w-full rounded-lg border border-border bg-background p-2 text-foreground"
                      value={restoreStatus}
                      onChange={(event) => {
                        const value = event.target.value;
                        setRestoreStatus(value === 'ACTIVE' || value === 'TRIAL' ? value : '');
                      }}
                    >
                      <option value="">{t('sellerSuspension.selectStatus')}</option>
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="TRIAL">TRIAL</option>
                    </select>
                  </label>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingSuspend}
                onClick={() => setPendingSuspendTarget(null)}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted"
              >
                {isEn ? 'Cancel' : 'Hủy'}
              </button>
              <button
                type="button"
                disabled={submittingSuspend || (needsRestoreStatus && !restoreStatus)}
                onClick={() => void executeSuspendOrUnsuspend()}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50 ${
                  pendingSuspendTarget.isSuspending
                    ? 'bg-destructive hover:opacity-90'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {submittingSuspend && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {pendingSuspendTarget.isSuspending
                  ? isEn
                    ? 'Confirm Suspend'
                    : 'Xác Nhận Khóa'
                  : isEn
                  ? 'Confirm Unsuspend'
                  : 'Xác Nhận Mở Khóa'}
              </button>
            </div>
          </div>
        </div>
      )}

      <AiTraceLogsModal
        isOpen={showAiTraceModal}
        onClose={() => setShowAiTraceModal(false)}
        defaultModule="PRODUCT_MOD"
        getAdminHeaders={getAdminHeaders}
      />

      {/* Modal: Per-Shop Quota & Expiry Override (Rule 9 Light/Dark Explicit) */}
      {overrideTargetSeller && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4 text-slate-900 dark:text-white">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
                <span>{t('adminMarketplace.quotasPromo.overrideModalTitle')}</span>
              </h3>
              <button
                type="button"
                disabled={savingOverride}
                onClick={() => setOverrideTargetSeller(null)}
                aria-label={t('common.close')}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <div className="font-bold">{overrideTargetSeller.name}</div>
              <div className="text-slate-500 dark:text-slate-400">
                /{overrideTargetSeller.slug} · {overrideTargetSeller.status}
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveSellerOverride(e)} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="override-max-products" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.overrideProducts')}
                  </label>
                  <input
                    id="override-max-products"
                    type="number"
                    min={0}
                    max={10000}
                    value={overrideProductsInput}
                    onChange={(e) => setOverrideProductsInput(e.target.value)}
                    placeholder="—"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label htmlFor="override-max-images" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.overrideImages')}
                  </label>
                  <input
                    id="override-max-images"
                    type="number"
                    min={1}
                    max={10}
                    value={overrideImagesInput}
                    onChange={(e) => setOverrideImagesInput(e.target.value)}
                    placeholder="—"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideSetUnlimited}
                  onChange={(e) => setOverrideSetUnlimited(e.target.checked)}
                  className="w-4 h-4 rounded accent-violet-600"
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {t('adminMarketplace.quotasPromo.overrideSetUnlimited')}
                </span>
              </label>

              {!overrideSetUnlimited && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="override-extend-days" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                      {t('adminMarketplace.quotasPromo.overrideExtendDays')}
                    </label>
                    <input
                      id="override-extend-days"
                      type="number"
                      min={-365}
                      max={365}
                      value={overrideExtendDaysInput}
                      onChange={(e) => setOverrideExtendDaysInput(e.target.value)}
                      placeholder="+7"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-bold tabular-nums focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="override-expires-at" className="block font-semibold mb-1 text-slate-800 dark:text-slate-200">
                      {t('adminMarketplace.quotasPromo.expiryCol')}
                    </label>
                    <input
                      id="override-expires-at"
                      type="datetime-local"
                      value={overrideExpiresAtInput}
                      onChange={(e) => setOverrideExpiresAtInput(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overrideUnbanPromo}
                    onChange={(e) => setOverrideUnbanPromo(e.target.checked)}
                    className="w-4 h-4 rounded accent-emerald-600"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.overrideUnbanPromo')}
                  </span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overrideResetStrikes}
                    onChange={(e) => setOverrideResetStrikes(e.target.checked)}
                    className="w-4 h-4 rounded accent-violet-600"
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.overrideResetStrikes')}
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingOverride}
                  onClick={() => setOverrideTargetSeller(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer disabled:opacity-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingOverride}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {savingOverride && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{t('adminMarketplace.quotasPromo.overrideSaveBtn')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
