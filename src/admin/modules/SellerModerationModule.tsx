import React, { useState, useEffect, Suspense } from 'react';
import { getClientTrustTier } from '../../utils/trustTier';
import { resolveSellerProductStockCount } from '../../config/sellerIndustries';
import {
  HOLIDAY_BANNER_PRESETS,
  HolidayBannerPresetId,
  HolidayScheduleMode,
  evaluateAdminHolidayGate,
} from '../../components/seller/storefrontThemes';

const AdminTrustDrawer = React.lazy(() => import('../components/AdminTrustDrawer'));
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
    'sellers' | 'products' | 'ratings' | 'disputes' | 'ledger' | 'reconciliation' | 'withdrawals' | 'webhook_exceptions' | 'config'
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
  const [trialProductLimit, setTrialProductLimit] = useState<number>(5);
  const [trialOrderMax, setTrialOrderMax] = useState<number>(200);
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
  const [holidayAllowedPresets, setHolidayAllowedPresets] = useState<HolidayBannerPresetId[]>(
    HOLIDAY_BANNER_PRESETS.map((p) => p.id as HolidayBannerPresetId)
  );
  const [savingConfig, setSavingConfig] = useState<boolean>(false);

  // AI Auto Product Moderation State
  const [aiProductModEnabled, setAiProductModEnabled] = useState<boolean>(true);
  const [aiApproveScore, setAiApproveScore] = useState<number>(88);
  const [aiRejectScore, setAiRejectScore] = useState<number>(25);
  const [aiGeminiConfigured, setAiGeminiConfigured] = useState<boolean>(false);
  const [savingAiMod, setSavingAiMod] = useState<boolean>(false);
  const [scanningPendingAi, setScanningPendingAi] = useState<boolean>(false);
  const [aiReviewingProdId, setAiReviewingProdId] = useState<string | null>(null);
  const [showAiModLogs, setShowAiModLogs] = useState<boolean>(false);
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

  const getAdminHeaders = () => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Sync-Key': syncKey,
      'x-admin-sync-key': syncKey,
    };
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
        setTrialProductLimit(data.config.default_trial_product_limit || 5);
        setTrialOrderMax(data.config.default_trial_order_max || 200);
        setBatchFreezeErrorRate(data.config.batch_freeze_error_rate || 0.25);
        setMinBatchSize(data.config.min_batch_size_for_freeze || 5);
        setHoldHours(typeof data.config.hold_hours !== 'undefined' ? data.config.hold_hours : 168);
        setFeeRate(typeof data.config.fee_rate !== 'undefined' ? data.config.fee_rate : 0.05);
        setWithdrawThreshold(typeof data.config.withdraw_approval_threshold_core !== 'undefined' ? data.config.withdraw_approval_threshold_core : 500);
        setMaxRejectedDisputes30d(typeof data.config.max_rejected_disputes_30d !== 'undefined' ? data.config.max_rejected_disputes_30d : 3);
        const testList = Array.isArray(data.config.test_seller_ids)
          ? data.config.test_seller_ids.join(', ')
          : (data.config.test_seller_ids || 'sel_1794399949383_052f1');
        setTestSellerIds(testList);
        setSellerPortalThemePreset(data.config.seller_portal_theme_preset || 'shopee_orange');
        setSellerPortalAllowDarkMode(data.config.seller_portal_allow_dark_mode !== false);
        setSellerPortalBannerVi(data.config.seller_portal_banner_vi || '');
        setSellerPortalBannerEn(data.config.seller_portal_banner_en || '');
        setTrustMinOrderCore(typeof data.config.trust_min_order_core === 'number' ? data.config.trust_min_order_core : 10000);
        setTrustDailyBillingMinVnd(typeof data.config.trust_daily_billing_min_vnd === 'number' ? data.config.trust_daily_billing_min_vnd : 10000);
        setHolidayThemesEnabled(data.config.holiday_themes_enabled !== false);
        setHolidayScheduleMode(
          data.config.holiday_schedule_mode === 'scheduled' || data.config.holiday_schedule_mode === 'off'
            ? data.config.holiday_schedule_mode
            : 'always'
        );
        setHolidayActiveFrom(isoToDatetimeLocal(data.config.holiday_active_from || ''));
        setHolidayActiveUntil(isoToDatetimeLocal(data.config.holiday_active_until || ''));
        if (Array.isArray(data.config.holiday_allowed_presets) && data.config.holiday_allowed_presets.length > 0) {
          setHolidayAllowedPresets(data.config.holiday_allowed_presets);
        }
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

  // Save Config
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch('/api/admin/seller-config', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          default_trial_product_limit: trialProductLimit,
          default_trial_order_max: trialOrderMax,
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
          trust_min_order_core: Number.isFinite(trustMinOrderCore) ? Math.max(0, Math.round(trustMinOrderCore)) : 10000,
          trust_daily_billing_min_vnd: Number.isFinite(trustDailyBillingMinVnd) ? Math.max(0, Math.round(trustDailyBillingMinVnd)) : 10000,
          holiday_themes_enabled: holidayThemesEnabled,
          holiday_schedule_mode: holidayScheduleMode,
          holiday_active_from: datetimeLocalToIso(holidayActiveFrom),
          holiday_active_until: datetimeLocalToIso(holidayActiveUntil),
          holiday_allowed_presets: holidayAllowedPresets,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thành công', data.message, 'success');
      } else {
        showToast('Lỗi', data.error || 'Lưu cấu hình thất bại', 'error');
      }
    } catch {
      showToast('Lỗi', 'Không thể kết nối đến máy chủ', 'error');
    } finally {
      setSavingConfig(false);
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
              <label className="font-semibold text-muted-foreground">{isEn ? 'Filter Status:' : 'Lọc Trạng Thái:'}</label>
              <select
                value={sellerStatusFilter}
                onChange={(e) => setSellerStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-border bg-card text-xs font-semibold focus:outline-none focus:border-primary"
              >
                <option value="">{isEn ? `All (${sellers.length})` : `Tất cả (${sellers.length})`}</option>
                <option value="PENDING">{isEn ? 'Pending (PENDING)' : 'Chờ Duyệt (PENDING)'}</option>
                <option value="TRIAL">{isEn ? 'Trial (TRIAL)' : 'Thử Việc (TRIAL)'}</option>
                <option value="ACTIVE">{isEn ? 'Active (ACTIVE)' : 'Hoạt Động (ACTIVE)'}</option>
                <option value="SUSPENDED">{isEn ? 'Suspended (SUSPENDED)' : 'Tạm Khóa (SUSPENDED)'}</option>
                <option value="REJECTED">{isEn ? 'Rejected (REJECTED)' : 'Từ Chối (REJECTED)'}</option>
              </select>
            </div>
            <button
              onClick={fetchSellers}
              className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted/50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> {t?.glossary?.refresh || (isEn ? 'Refresh' : 'Làm mới')}
            </button>
          </div>

          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '28%' }} className="p-3">{isEn ? 'STORE & CONTACT' : 'GIAN HÀNG & LIÊN HỆ'}</th>
                  <th style={{ width: '18%' }} className="p-3">{isEn ? 'PAYOUT BANK' : 'NGÂN HÀNG RÚT'}</th>
                  <th style={{ width: '14%' }} className="p-3">{isEn ? 'LIMIT & REPUTATION' : 'HẠN MỨC & UY TÍN'}</th>
                  <th style={{ width: '14%' }} className="p-3">{isEn ? 'STATUS' : 'TRẠNG THÁI'}</th>
                  <th style={{ width: '26%' }} className="p-3 text-right">{isEn ? 'MODERATION ACTIONS' : 'THAO TÁC THẨM ĐỊNH'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading && sellers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      <div className="flex items-center justify-center gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin text-primary" />
                        <span>{isEn ? (t?.common?.loadingStores || 'Loading stores data...') : (t?.common?.loadingStores || 'Đang tải danh sách gian hàng...')}</span>
                      </div>
                    </td>
                  </tr>
                ) : sellers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-8 text-center text-muted-foreground">
                      {isEn ? 'No stores found in list.' : 'Không có gian hàng nào trong danh sách.'}
                    </td>
                  </tr>
                ) : (
                  sellers.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={s.avatar_url || '/logo.webp'}
                            alt={s.name}
                            className="w-8 h-8 rounded-lg object-cover border border-border shrink-0"
                            onError={(e) => ((e.target as HTMLElement).style.display = 'none')}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-foreground truncate" title={s.name}>{s.name}</div>
                            <div className="text-[10px] text-muted-foreground truncate" title={s.slug}>/{s.slug} • {s.contact_phone || (isEn ? 'No phone' : 'Không số')}</div>
                          </div>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="truncate font-semibold text-foreground" title={s.bank_name || (isEn ? 'Not set' : 'Chưa cài')}>
                          {s.bank_name || (isEn ? 'Not set' : 'Chưa cài')}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate" title={s.bank_account}>
                          {s.bank_account || '—'} {s.bank_account_name ? `(${s.bank_account_name})` : ''}
                        </div>
                      </td>
                      <td className="p-3">
                        {(() => {
                          const rep = getClientTrustTier(s.reputation_score, 75);
                          return (
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="font-bold text-foreground">{rep.score} ⭐</span>
                              <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${rep.badgeClass}`}>
                                {t(`trust.tiers.${rep.tier}`)}
                              </span>
                            </div>
                          );
                        })()}
                        <div className="text-[10px] text-muted-foreground">{s.trial_product_limit || 5} {isEn ? 'prods' : 'sp'} / {s.trial_order_max || 200} Core</div>
                      </td>
                      <td className="p-3">
                        {s.status === 'PENDING' && <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 font-bold text-[10px] border border-amber-500/20">{isEn ? 'Pending' : 'Chờ duyệt'}</span>}
                        {s.status === 'TRIAL' && <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 font-bold text-[10px] border border-blue-500/20">{isEn ? 'Trial' : 'Thử việc'}</span>}
                        {s.status === 'ACTIVE' && <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 font-bold text-[10px] border border-emerald-500/20">{isEn ? 'Active' : 'Hoạt động'}</span>}
                        {s.status === 'SUSPENDED' && <span className="px-2 py-0.5 rounded-full bg-destructive/10 text-destructive font-bold text-[10px] border border-destructive/20">{isEn ? 'Suspended' : 'Tạm khóa'}</span>}
                        {s.status === 'REJECTED' && <span className="px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-bold text-[10px] border border-border">{isEn ? 'Rejected' : 'Từ chối'}</span>}
                        {s.is_vacation === 1 && <div className="text-[10px] text-amber-500 font-semibold mt-0.5">{isEn ? '🏖️ On Vacation' : '🏖️ Nghỉ bán'}</div>}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {s.status === 'PENDING' && (
                            <>
                              <button
                                onClick={() => handleApproveSeller(s.id, 'TRIAL')}
                                className="px-2 py-1 rounded-lg bg-blue-500 text-white font-bold hover:bg-blue-600 transition-colors cursor-pointer"
                                title={isEn ? 'Approve to Trial mode (TRIAL)' : 'Duyệt vào chế độ Thử Việc (TRIAL)'}
                              >
                                {isEn ? 'Approve TRIAL' : 'Duyệt TRIAL'}
                              </button>
                              <button
                                onClick={() => setRequestingInfoSeller(s)}
                                className="px-2 py-1 rounded-lg border border-amber-500/30 text-amber-500 font-bold hover:bg-amber-500/10 cursor-pointer"
                                title={isEn ? 'Request additional information' : 'Yêu cầu bổ sung thông tin'}
                              >
                                {isEn ? 'Request Info' : 'Yêu cầu thêm'}
                              </button>
                              <button
                                onClick={() => setRejectingSeller(s)}
                                className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                                title={isEn ? 'Reject store registration' : 'Từ chối mở gian hàng'}
                              >
                                {isEn ? 'Reject' : 'Từ chối'}
                              </button>
                            </>
                          )}
                          {s.status === 'TRIAL' && (
                            <>
                              <button
                                onClick={() => handleApproveSeller(s.id, 'ACTIVE')}
                                className="px-2 py-1 rounded-lg bg-emerald-500 text-white font-bold hover:bg-emerald-600 cursor-pointer"
                                title={isEn ? 'Promote to official ACTIVE status' : 'Nâng hạng lên ACTIVE chính thức'}
                              >
                                {isEn ? 'Promote to ACTIVE' : 'Lên ACTIVE'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleSuspendSeller(s, s.status)}
                                className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                              >
                                {isEn ? 'Suspend' : 'Tạm khóa'}
                              </button>
                            </>
                          )}
                          {s.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => handleToggleSuspendSeller(s, s.status)}
                              className="px-2 py-1 rounded-lg border border-destructive/30 text-destructive font-bold hover:bg-destructive/10 cursor-pointer"
                            >
                              {isEn ? 'Suspend' : 'Tạm khóa'}
                            </button>
                          )}
                          {s.status === 'SUSPENDED' && (
                            <button
                              type="button"
                              onClick={() => handleToggleSuspendSeller(s, s.status)}
                              className="px-2 py-1 rounded-lg border border-emerald-500/30 text-emerald-500 font-bold hover:bg-emerald-500/10 cursor-pointer"
                            >
                              {isEn ? 'Unsuspend' : 'Mở khóa'}
                            </button>
                          )}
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
                  className="px-2.5 py-1.5 rounded-xl border border-violet-300 dark:border-violet-700 bg-white dark:bg-card hover:bg-violet-50 dark:hover:bg-violet-950/40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{t('aiAutomation.modLogsBtn')} ({aiModLogsTotal || aiModLogs.length})</span>
                </button>
              </div>
            </div>

            {showAiModLogs && (
              <div className="bg-card border border-border rounded-xl overflow-hidden">
                <div className="px-3 py-2 border-b border-border bg-muted/30 text-[11px] font-bold text-foreground">
                  {t('aiAutomation.modLogsTitle')}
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
                            {log.decision} · {log.score}/100
                          </td>
                          <td className="p-2 truncate text-[11px]" title={isEn ? log.summary_en : log.summary_vi}>
                            {isEn ? log.summary_en || log.summary_vi : log.summary_vi || log.summary_en}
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
                  <th style={{ width: '16%' }} className="p-3">{isEn ? 'PRICE & STOCK' : 'Giá Bán & Tồn Kho'}</th>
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
                      <td className="p-3">
                        <div className="font-bold text-primary">{p.price_core?.toLocaleString(isEn ? 'en-US' : 'vi-VN')} Core</div>
                        <div className="text-[10px] text-muted-foreground">{isEn ? 'Stock:' : 'Kho:'} <span className="text-emerald-500 font-bold">{resolveSellerProductStockCount(p)}</span> | {isEn ? 'Sold:' : 'Đã bán:'} {p.sold_count || 0}</div>
                      </td>
                      <td className="p-3">
                        {p.status === 'PENDING_REVIEW' && <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 font-bold text-[10px] border border-amber-500/20">{isEn ? 'Pending Review' : 'Chờ duyệt'}</span>}
                        {p.status === 'APPROVED' && <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 font-bold text-[10px] border border-emerald-500/20">{isEn ? 'Approved' : 'Đã duyệt'}</span>}
                        {p.status === 'REJECTED' && (
                          <div className="space-y-1">
                            <span className="inline-block px-2 py-0.5 rounded-full bg-destructive/10 text-destructive font-bold text-[10px] border border-destructive/20">
                              {isEn ? 'Rejected' : 'Bị từ chối'}
                            </span>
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

      {/* Tab 7: Cấu Hình Hạn Mức & Giai Đoạn 2 */}
      {activeTab === 'config' && (
        <div className="p-5 bg-card border border-border rounded-2xl shadow-sm space-y-4">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-primary" /> Thiết Lập Hạn Mức & Tài Chính Sàn TMĐT
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Cấu hình hạn mức thử việc, tỷ lệ phí sàn, thời gian giữ tiền và ngưỡng rút duyệt tay.
            </p>
          </div>

          <form onSubmit={handleSaveConfig} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold mb-1">Giới Hạn Sản Phẩm Thử Việc (TRIAL)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={trialProductLimit}
                  onChange={(e) => setTrialProductLimit(parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Gian hàng thử việc chỉ được đăng tối đa {trialProductLimit} sản phẩm.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Giá Trị Tối Đa Mỗi Sản Phẩm TRIAL (Core)</label>
                <input
                  type="number"
                  min={10}
                  max={5000}
                  value={trialOrderMax}
                  onChange={(e) => setTrialOrderMax(parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Sản phẩm gian hàng TRIAL không được đặt giá vượt quá {trialOrderMax.toLocaleString('vi-VN')} Core.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Tỷ Lệ Lỗi Tối Đa Của Lô Mã Code</label>
                <input
                  type="number"
                  step="0.01"
                  min={0.05}
                  max={1}
                  value={batchFreezeErrorRate}
                  onChange={(e) => setBatchFreezeErrorRate(parseFloat(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Nếu tỷ lệ lỗi đạt {Math.round(batchFreezeErrorRate * 100)}%, tự động đóng băng các mã còn lại trong lô.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Quy Mô Lô Tối Thiểu Để Xét Đóng Băng</label>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={minBatchSize}
                  onChange={(e) => setMinBatchSize(parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Lô nạp phải có từ {minBatchSize} mã trở lên mới áp dụng công thức đóng băng.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Thời Gian Giữ Tiền Chung (Giờ) (§6.1)</label>
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={holdHours}
                  onChange={(e) => setHoldHours(parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Mặc định kế hoạch: 168 giờ (7 ngày). Tiền sẽ tự giải ngân sang số dư khả dụng khi hết hạn.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Tỷ Lệ Phí Sàn Chế Độ A (§6.3)</label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={0.5}
                  value={feeRate}
                  onChange={(e) => setFeeRate(parseFloat(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Mặc định kế hoạch: 0.05 ({Math.round(feeRate * 100)}%). Khấu trừ lúc giải ngân vào sổ cái.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Ngưỡng Rút Tiền Cần Duyệt Tay (Core) (§8)</label>
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={withdrawThreshold}
                  onChange={(e) => setWithdrawThreshold(parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Yêu cầu rút vượt mức {withdrawThreshold.toLocaleString('vi-VN')} Core sẽ yêu cầu Quản trị viên duyệt thủ công.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Nhóm Gian Hàng Thử Nghiệm Tiền Thật (§1.11)</label>
                <input
                  type="text"
                  value={testSellerIds}
                  onChange={(e) => setTestSellerIds(e.target.value)}
                  placeholder="sel_xxx, sel_yyy"
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Chỉ các gian hàng này mới mở bán bằng tiền thật QR. Các gian hàng khác chỉ bán bằng ví Core.
                </span>
              </div>

              <div>
                <label className="block font-semibold mb-1">Ngưỡng Khiếu Nại Bị Từ Chối Để Gắn Cờ Lạm Dụng (30 Ngày) (§B)</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={maxRejectedDisputes30d}
                  onChange={(e) => setMaxRejectedDisputes30d(parseInt(e.target.value, 10))}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                />
                <span className="text-[10px] text-muted-foreground mt-1 block">
                  Người mua có từ {maxRejectedDisputes30d} khiếu nại bị từ chối trong 30 ngày sẽ tự động bị gắn cờ lạm dụng và xem xét đặc biệt.
                </span>
              </div>
            </div>

            {/* Khối Tùy Chỉnh Giao Diện & Thông Báo Cổng Người Bán (/seller) */}
            <div className="mt-5 pt-5 border-t border-border space-y-4">
              <div>
                <h4 className="text-sm font-bold text-foreground">{t('sellerPortal.adminTheme.sectionTitle')}</h4>
                <p className="text-[11px] text-muted-foreground mt-0.5">{t('sellerPortal.adminTheme.sectionDesc')}</p>
              </div>

              <div>
                <label className="block font-semibold mb-2">{t('sellerPortal.adminTheme.presetLabel')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {([
                    { id: 'shopee_orange', hex: '#ee4d2d', labelKey: 'sellerPortal.adminTheme.presetShopeeOrange' },
                    { id: 'enterprise_indigo', hex: '#2563eb', labelKey: 'sellerPortal.adminTheme.presetEnterpriseIndigo' },
                    { id: 'emerald_fintech', hex: '#059669', labelKey: 'sellerPortal.adminTheme.presetEmeraldFintech' },
                    { id: 'royal_violet', hex: '#7c3aed', labelKey: 'sellerPortal.adminTheme.presetRoyalViolet' },
                  ] as const).map((preset) => {
                    const selected = sellerPortalThemePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setSellerPortalThemePreset(preset.id)}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition cursor-pointer ${
                          selected
                            ? 'border-primary bg-primary/10 ring-1 ring-primary font-bold text-foreground'
                            : 'border-border bg-background hover:bg-muted/60 text-muted-foreground font-medium'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full shrink-0 border border-black/15 shadow-sm"
                          style={{ backgroundColor: preset.hex }}
                        />
                        <span className="text-xs truncate">{t(preset.labelKey)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sellerPortalAllowDarkMode}
                  onChange={(e) => setSellerPortalAllowDarkMode(e.target.checked)}
                  className="w-4 h-4 rounded border-border accent-primary"
                />
                <span className="font-semibold text-foreground">{t('sellerPortal.adminTheme.allowDarkModeLabel')}</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold mb-1">{t('sellerPortal.adminTheme.bannerViLabel')}</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={sellerPortalBannerVi}
                    onChange={(e) => setSellerPortalBannerVi(e.target.value)}
                    placeholder={t('sellerPortal.adminTheme.bannerPlaceholderVi')}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{t('sellerPortal.adminTheme.bannerEnLabel')}</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={sellerPortalBannerEn}
                    onChange={(e) => setSellerPortalBannerEn(e.target.value)}
                    placeholder={t('sellerPortal.adminTheme.bannerPlaceholderEn')}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>

            {/* Khối Cấu Hình Ngưỡng Chống Cày Điểm Uy Tín 2 Chiều (Mục #516) */}
            <div className="mt-5 pt-5 border-t border-border space-y-4">
              <div>
                <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>{t('trust.adminConfig.sectionTitle')}</span>
                </h4>
                <p className="text-[11px] text-muted-foreground mt-0.5">{t('trust.adminConfig.sectionDesc')}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold mb-1">{t('trust.adminConfig.minOrderCoreLabel')}</label>
                  <input
                    type="number"
                    min={0}
                    max={10000000}
                    step={1000}
                    value={trustMinOrderCore}
                    onChange={(e) => setTrustMinOrderCore(parseInt(e.target.value || '0', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                  />
                  <span className="text-[10px] text-muted-foreground mt-1 block">{t('trust.adminConfig.minOrderCoreHint')}</span>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{t('trust.adminConfig.dailyBillingMinLabel')}</label>
                  <input
                    type="number"
                    min={0}
                    max={10000000}
                    step={1000}
                    value={trustDailyBillingMinVnd}
                    onChange={(e) => setTrustDailyBillingMinVnd(parseInt(e.target.value || '0', 10))}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                  />
                  <span className="text-[10px] text-muted-foreground mt-1 block">{t('trust.adminConfig.dailyBillingMinHint')}</span>
                </div>
              </div>
            </div>

            {/* Khối Điều Khiển & Hẹn Lịch Giao Diện Lễ Hội Toàn Sàn (Mục #518) */}
            {(() => {
              const gatePreview = evaluateAdminHolidayGate({
                holiday_themes_enabled: holidayThemesEnabled,
                holiday_schedule_mode: holidayScheduleMode,
                holiday_active_from: datetimeLocalToIso(holidayActiveFrom),
                holiday_active_until: datetimeLocalToIso(holidayActiveUntil),
                holiday_allowed_presets: holidayAllowedPresets,
              });
              const statusText = !gatePreview.allowed
                ? gatePreview.reason === 'BEFORE_SCHEDULE'
                  ? t('holidayThemes.admin.statusScheduledWait', { from: holidayActiveFrom.replace('T', ' ') })
                  : gatePreview.reason === 'AFTER_SCHEDULE'
                  ? t('holidayThemes.admin.statusEnded', { until: holidayActiveUntil.replace('T', ' ') })
                  : t('holidayThemes.admin.statusDisabled')
                : gatePreview.reason === 'IN_SCHEDULE_WINDOW'
                ? t('holidayThemes.admin.statusScheduledOpen')
                : t('holidayThemes.admin.statusOpen');

              return (
                <div className="mt-5 pt-5 border-t border-border space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                        <Sliders className="w-4 h-4 text-amber-500" />
                        <span>{t('holidayThemes.admin.sectionTitle')}</span>
                      </h4>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{t('holidayThemes.admin.sectionDesc')}</p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 w-fit ${
                        gatePreview.allowed
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>

                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={holidayThemesEnabled}
                      onChange={(e) => setHolidayThemesEnabled(e.target.checked)}
                      className="w-4 h-4 rounded border-border accent-primary"
                    />
                    <span className="font-semibold text-foreground">{t('holidayThemes.admin.enableToggle')}</span>
                  </label>

                  <div className="space-y-2">
                    <label className="block font-semibold">{t('holidayThemes.admin.modeLabel')}</label>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      {([
                        { id: 'always', labelKey: 'holidayThemes.admin.modeAlways' },
                        { id: 'scheduled', labelKey: 'holidayThemes.admin.modeScheduled' },
                        { id: 'off', labelKey: 'holidayThemes.admin.modeOff' },
                      ] as const).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setHolidayScheduleMode(m.id)}
                          className={`px-3 py-2.5 rounded-xl border text-left text-xs transition cursor-pointer ${
                            holidayScheduleMode === m.id
                              ? 'border-primary bg-primary/10 ring-1 ring-primary font-bold text-foreground'
                              : 'border-border bg-background hover:bg-muted/60 text-muted-foreground font-medium'
                          }`}
                        >
                          {t(m.labelKey)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {holidayScheduleMode === 'scheduled' && (
                    <div className="p-3.5 rounded-xl bg-muted/40 border border-border space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block font-semibold mb-1">{t('holidayThemes.admin.activeFromLabel')}</label>
                          <input
                            type="datetime-local"
                            value={holidayActiveFrom}
                            onChange={(e) => setHolidayActiveFrom(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold mb-1">{t('holidayThemes.admin.activeUntilLabel')}</label>
                          <input
                            type="datetime-local"
                            value={holidayActiveUntil}
                            onChange={(e) => setHolidayActiveUntil(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const now = new Date();
                            const end = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
                            setHolidayActiveFrom(isoToDatetimeLocal(now.toISOString()));
                            setHolidayActiveUntil(isoToDatetimeLocal(end.toISOString()));
                          }}
                          className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary border border-primary/25 text-[11px] font-bold hover:bg-primary/20 cursor-pointer"
                        >
                          {t('holidayThemes.admin.quick7Days')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHolidayActiveFrom('');
                            setHolidayActiveUntil('');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-background border border-border text-muted-foreground text-[11px] font-semibold hover:text-foreground cursor-pointer"
                        >
                          {t('holidayThemes.admin.clearSchedule')}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="block font-semibold">{t('holidayThemes.admin.allowedPresetsLabel')}</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {HOLIDAY_BANNER_PRESETS.map((hp) => {
                        const checked = holidayAllowedPresets.includes(hp.id as HolidayBannerPresetId);
                        return (
                          <label
                            key={hp.id}
                            className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition ${
                              checked
                                ? 'border-primary/50 bg-primary/5 font-semibold text-foreground'
                                : 'border-border bg-background text-muted-foreground'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const id = hp.id as HolidayBannerPresetId;
                                setHolidayAllowedPresets((prev) =>
                                  e.target.checked ? Array.from(new Set([...prev, id])) : prev.filter((x) => x !== id)
                                );
                              }}
                              className="w-3.5 h-3.5 rounded accent-primary"
                            />
                            <span className="truncate">{isEn ? hp.labelEn : hp.labelVi}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="pt-4">
              <button
                type="submit"
                disabled={savingConfig}
                className="px-6 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold shadow-sm disabled:opacity-50"
              >
                {savingConfig ? 'Đang lưu...' : 'Lưu Thiết Lập Sàn TMĐT'}
              </button>
            </div>
          </form>
        </div>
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
    </div>
  );
};
