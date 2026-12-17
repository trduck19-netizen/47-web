import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import {
  X,
  Gift,
  ShoppingBag,
  Package,
  Sparkles,
  Search,
  Mail,
  Clock,
  Copy,
  Check,
  Target,
  Award,
  CheckCircle2,
  ArrowRight,
  Store,
  ShieldAlert,
  AlertCircle,
  Star,
  MessageSquare,
  CalendarClock,
  RefreshCw,
  Download,
  ClipboardList,
  Eye,
  EyeOff,
  Truck,
  ChevronDown,
  ShieldCheck,
  KeyRound,
  LogIn,
} from 'lucide-react';
import { dispatchOpenChatIntent } from '../hooks/useAdaptiveMessaging';
import { dataService } from '../services/dataService';
import { missionService } from '../services/missionService';
import { marketingService } from '../services/marketingService';
import type { ClaimedCodeRecord, OrderRecord } from '../types/game';
import { formatCore, formatRelativeDate, formatFullDateTime } from '../utils/textUtils';
import { applyImageFallback } from '../utils/safeImageUrl';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { getStorefrontLocaleTag } from '../i18n/storefrontMultilangText';
import { useModalEscape } from '../hooks/useModalEscape';
import { AccessibleModalShell } from './ui/AccessibleModalShell';

const LazyShippingTrackingModal = lazyWithRetry(() =>
  import('./shipping/ShippingTrackingModal').then((m) => ({
    default: m.ShippingTrackingModal,
  }))
);

type LegacyOrPrimaryTab = 'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace' | 'billing';
type PrimaryOrderTab = 'marketplace' | 'billing' | 'missions';
type StatusFilterKey = 'ALL' | 'PENDING_PAYMENT' | 'IN_PROGRESS' | 'COMPLETED' | 'ISSUES';

interface MyReceivedCodesModalProps {
  isOpen: boolean;
  initialTab?: LegacyOrPrimaryTab;
  onClose: () => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateToMissions?: () => void;
  onOpenAuth?: () => void;
}

function normalizePrimaryTab(raw?: LegacyOrPrimaryTab): PrimaryOrderTab {
  if (raw === 'billing') return 'billing';
  if (raw === 'missions' || raw === 'giveaways' || raw === 'privates') return 'missions';
  return 'marketplace';
}

function safeParseVariantChips(rawJson: unknown): string[] {
  if (!rawJson) return [];
  try {
    const parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    if (!parsed || typeof parsed !== 'object') return [];
    if (Array.isArray(parsed)) {
      return parsed
        .map((item) => {
          if (typeof item === 'string') return item.trim();
          if (item && typeof item === 'object') {
            const label = String((item as any).label || (item as any).name || '').trim();
            const value = String((item as any).value || (item as any).option || '').trim();
            if (label && value) return `${label}: ${value}`;
            return label || value;
          }
          return '';
        })
        .filter(Boolean)
        .slice(0, 6);
    }
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.label === 'string' && obj.label.trim()) {
      return [obj.label.trim()];
    }
    if (typeof obj.name === 'string' && obj.name.trim()) {
      return [obj.name.trim()];
    }
    return Object.entries(obj)
      .filter(([k, v]) => k && v !== null && v !== undefined && typeof v !== 'object' && String(v).trim() !== '')
      .map(([k, v]) => `${k}: ${String(v).trim()}`)
      .slice(0, 6);
  } catch {
    return [];
  }
}

function maskDeliveryPayload(raw: string): string {
  const clean = String(raw || '').trim();
  if (clean.length <= 6) return '••••••';
  const tail = clean.slice(-4);
  const maskLen = Math.min(12, Math.max(6, clean.length - 4));
  return `${'•'.repeat(maskLen)}${tail}`;
}

function isRefundedOrderStatus(statusRaw: unknown): boolean {
  const st = String(statusRaw || '').toUpperCase().trim();
  return st === 'REFUNDED' || st === 'RESOLVED_REFUNDED' || st === 'REFUNDED_SUPPLIER_ERROR';
}

function classifyOrderStatusBucket(statusRaw: unknown): Exclude<StatusFilterKey, 'ALL'> {
  const st = String(statusRaw || '').toUpperCase().trim();
  if (st === 'PENDING_PAYMENT') return 'PENDING_PAYMENT';
  if (st === 'COMPLETED') return 'COMPLETED';
  if (st === 'DISPUTED' || st === 'REPORTED' || isRefundedOrderStatus(st) || st === 'CANCELLED') return 'ISSUES';
  return 'IN_PROGRESS';
}

export const MyReceivedCodesModal: React.FC<MyReceivedCodesModalProps> = ({
  isOpen,
  initialTab = 'marketplace',
  onClose,
  onShowToast,
  onNavigateToMissions,
  onOpenAuth,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const [tab, setTab] = useState<PrimaryOrderTab>(() => normalizePrimaryTab(initialTab));
  const [copied, setCopied] = useState<string | null>(null);

  // Legacy local lists & mission rewards
  const [claimedList, setClaimedList] = useState<ClaimedCodeRecord[]>([]);
  const [ordersList, setOrdersList] = useState<OrderRecord[]>([]);
  const [privateCodesList, setPrivateCodesList] = useState<any[]>([]);
  const [missionRewardsList, setMissionRewardsList] = useState<any[]>(() => dataService.getMissionRewards());
  const [lookupEmail, setLookupEmail] = useState<string>('');
  const [showLegacyOrders, setShowLegacyOrders] = useState<boolean>(false);
  const [showLegacyGiveaways, setShowLegacyGiveaways] = useState<boolean>(false);
  const [showVipLookup, setShowVipLookup] = useState<boolean>(false);

  // Marketplace Orders State (§6.3) + Search / Filter / Reveal / Pagination
  const [marketplaceOrders, setMarketplaceOrders] = useState<any[]>([]);
  const [isLoadingMarketplace, setIsLoadingMarketplace] = useState<boolean>(false);
  const [isLoadingMoreOrders, setIsLoadingMoreOrders] = useState<boolean>(false);
  const [ordersPage, setOrdersPage] = useState<number>(1);
  const [ordersTotal, setOrdersTotal] = useState<number>(0);
  const [ordersTotalPages, setOrdersTotalPages] = useState<number>(1);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('ALL');
  const [revealedOrderIds, setRevealedOrderIds] = useState<Record<string, boolean>>({});
  const [signingGrantId, setSigningGrantId] = useState<string | null>(null);
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null);
  const [trackingTarget, setTrackingTarget] = useState<{ orderId?: string; trackingCode?: string } | null>(null);

  // Recurring Direct Billing State
  const [billingSubs, setBillingSubs] = useState<any[]>([]);
  const [loadingBillingSubs, setLoadingBillingSubs] = useState<boolean>(false);
  const [verifyingCycleId, setVerifyingCycleId] = useState<string | null>(null);
  const [creatingNextSubId, setCreatingNextSubId] = useState<string | null>(null);

  // Sub-modals: Report / Rating / Dispute
  const [reportingOrder, setReportingOrder] = useState<any>(null);
  const [reportReason, setReportReason] = useState<'not_working' | 'expired'>('not_working');
  const [reportNote, setReportNote] = useState<string>('');
  const [isSubmittingReport, setIsSubmittingReport] = useState<boolean>(false);

  const [ratingOrder, setRatingOrder] = useState<any>(null);
  const [ratingStars, setRatingStars] = useState<number>(5);
  const [ratingComment, setRatingComment] = useState<string>('');
  const [isSubmittingRating, setIsSubmittingRating] = useState<boolean>(false);

  const [disputeOrder, setDisputeOrder] = useState<any>(null);
  const [disputeReason, setDisputeReason] = useState<string>('WRONG_CODE');
  const [disputeDetail, setDisputeDetail] = useState<string>('');
  const [isSubmittingDispute, setIsSubmittingDispute] = useState<boolean>(false);

  const currentUser = dataService.getCurrentUser();

  const formatOrderPrice = useCallback(
    (amount: number) =>
      platformWalletEnabled ? formatCore(amount, language) : formatCurrency(amount),
    [platformWalletEnabled, language, formatCurrency]
  );

  useEffect(() => {
    if (isOpen) {
      setTab(normalizePrimaryTab(initialTab));
      if (initialTab === 'privates') {
        setShowVipLookup(true);
      }
      if (initialTab === 'giveaways') {
        setShowLegacyGiveaways(true);
      }
    }
  }, [isOpen, initialTab]);

  const displayClaimedList = useMemo(() => {
    const seen = new Set<string>();
    return claimedList.filter((c) => {
      if (!c || !c.code_value) return false;
      const cleanCode = String(c.code_value).trim().toUpperCase();
      const campId = String(c.campaign_id || '').trim();
      const key = `${campId}_${cleanCode}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [claimedList]);

  const displayOrdersList = useMemo(() => {
    const seen = new Set<string>();
    return ordersList.filter((o) => {
      if (!o) return false;
      const key = String(o.id || (o as any).orderCode || '').trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [ordersList]);

  const loadMarketplaceOrders = useCallback(async (pageToLoad = 1, append = false) => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || ''
        : '';
    if (!token) return;
    if (append) {
      setIsLoadingMoreOrders(true);
    } else {
      setIsLoadingMarketplace(true);
    }
    try {
      const res = await fetch(`/api/my-seller-orders?page=${pageToLoad}&limit=20`, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (data?.success && Array.isArray(data.orders)) {
        setMarketplaceOrders((prev) => {
          if (!append) return data.orders;
          const existingIds = new Set(prev.map((row) => String(row.id || '')));
          const merged = [...prev];
          for (const row of data.orders) {
            const id = String(row?.id || '');
            if (id && !existingIds.has(id)) {
              existingIds.add(id);
              merged.push(row);
            }
          }
          return merged;
        });
        const p = data.pagination || {};
        setOrdersPage(Math.max(1, Number(p.page || pageToLoad)));
        setOrdersTotal(Math.max(data.orders.length, Number(p.total || 0)));
        setOrdersTotalPages(Math.max(1, Number(p.totalPages || 1)));
      }
    } catch {
      // silent network hiccup
    } finally {
      if (append) {
        setIsLoadingMoreOrders(false);
      } else {
        setIsLoadingMarketplace(false);
      }
    }
  }, []);

  const loadBillingSubscriptions = useCallback(async () => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || ''
        : '';
    if (!token) return;
    setLoadingBillingSubs(true);
    try {
      const res = await fetch('/api/billing/my-subscriptions', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && Array.isArray(data.subscriptions)) {
        setBillingSubs(data.subscriptions);
      }
    } catch {
      // silent network hiccup
    } finally {
      setLoadingBillingSubs(false);
    }
  }, []);

  const loadAll = useCallback(() => {
    setClaimedList(dataService.getClaimedCodes());
    setOrdersList(dataService.getOrders());
    const u = dataService.getCurrentUser();
    const effectiveEmail = lookupEmail.trim() || u?.email || '';
    if (effectiveEmail) {
      setPrivateCodesList(dataService.getPrivateCodesForEmail(effectiveEmail));
    } else {
      setPrivateCodesList([]);
    }
    setMissionRewardsList(dataService.getMissionRewards());

    if (u) {
      missionService
        .getMySubmissions()
        .then((res) => {
          if (res.success && Array.isArray(res.submissions)) {
            const approved = res.submissions.filter((s: any) => s && s.status === 'APPROVED');
            setMissionRewardsList(approved);
            dataService.saveMissionRewards(approved);
          }
        })
        .catch(() => {});

      void loadMarketplaceOrders(1, false);
      void loadBillingSubscriptions();
    }
  }, [lookupEmail, loadMarketplaceOrders, loadBillingSubscriptions]);

  const orderStats = useMemo(() => {
    let active = 0;
    let completed = 0;
    let issues = 0;
    for (const o of marketplaceOrders) {
      const bucket = classifyOrderStatusBucket(o?.status);
      if (bucket === 'COMPLETED') completed += 1;
      else if (bucket === 'ISSUES') issues += 1;
      else active += 1;
    }
    return {
      total: Math.max(ordersTotal, marketplaceOrders.length),
      active,
      completed,
      issues,
    };
  }, [marketplaceOrders, ordersTotal]);

  const filteredMarketplaceOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return marketplaceOrders.filter((o) => {
      if (statusFilter !== 'ALL' && classifyOrderStatusBucket(o?.status) !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = `${o?.order_code || ''} ${o?.product_name || ''} ${o?.seller_name || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [marketplaceOrders, searchQuery, statusFilter]);

  useEffect(() => {
    if (isOpen) {
      const u = dataService.getCurrentUser();
      if (u?.email && !lookupEmail) {
        setLookupEmail(u.email);
      }
      dataService.refreshCurrentUserBalance().then(() => loadAll());
      loadAll();
    }
  }, [isOpen, loadAll]);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = dataService.subscribe(() => {
      loadAll();
    });
    const handleMissionRewardsUpdated = () => {
      setMissionRewardsList(dataService.getMissionRewards());
    };
    window.addEventListener('pine_mission_rewards_updated', handleMissionRewardsUpdated);
    return () => {
      unsub();
      window.removeEventListener('pine_mission_rewards_updated', handleMissionRewardsUpdated);
    };
  }, [isOpen, loadAll]);

  // Escape dismissal for inline nested overlays (strictly BEFORE early return null)
  useModalEscape(Boolean(isOpen && reportingOrder), () => setReportingOrder(null));
  useModalEscape(Boolean(isOpen && ratingOrder), () => setRatingOrder(null));
  useModalEscape(Boolean(isOpen && disputeOrder), () => setDisputeOrder(null));

  if (!isOpen || typeof document === 'undefined') return null;

  const hasNestedOverlay = Boolean(reportingOrder || ratingOrder || disputeOrder || trackingTarget);

  const handleCopy = (value: string) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    marketingService.recordRealCopy(t('sfViewsExt.vault_receivedCodeRecord'), '', 1);
    setCopied(value);
    onShowToast(t('sfViewsExt.vault_copiedCodeToast'), value, 'success');
    setTimeout(() => setCopied(null), 2000);
  };

  const toggleRevealOrderCode = (orderId: string) => {
    setRevealedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const handleSignR2Download = async (grantId: string) => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    if (!token || !grantId || signingGrantId) return;
    setSigningGrantId(grantId);
    try {
      const res = await fetch(`/api/downloads/${encodeURIComponent(grantId)}/sign`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'same-origin',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.download_url) {
        window.open(data.download_url, '_blank', 'noopener,noreferrer');
        void loadMarketplaceOrders(1, false);
      } else {
        onShowToast(t('r2Releases.downloadBtn'), data?.error || t('r2Releases.downloadErr'), 'error');
      }
    } catch {
      onShowToast(t('r2Releases.downloadBtn'), t('r2Releases.downloadErr'), 'error');
    } finally {
      setSigningGrantId(null);
    }
  };

  const handleVerifyBillingCycle = async (cycleId: string) => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    if (!token || !cycleId || verifyingCycleId) return;
    setVerifyingCycleId(cycleId);
    try {
      const res = await fetch(`/api/billing/cycles/${encodeURIComponent(cycleId)}/verify-sepay`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.matched) {
        onShowToast(t('buyerBilling.tabTitle'), t('buyerBilling.verifyMatched'), 'success');
        void loadBillingSubscriptions();
      } else {
        onShowToast(t('buyerBilling.tabTitle'), data?.message || t('buyerBilling.verifyPending'), 'info');
      }
    } finally {
      setVerifyingCycleId(null);
    }
  };

  const handleCreateNextBillingCycle = async (subId: string) => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    if (!token || !subId || creatingNextSubId) return;
    setCreatingNextSubId(subId);
    try {
      const res = await fetch(`/api/billing/subscriptions/${encodeURIComponent(subId)}/next-cycle`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        onShowToast(t('buyerBilling.tabTitle'), t('buyerBilling.createNextCycleDone'), 'success');
        void loadBillingSubscriptions();
      } else {
        onShowToast(t('buyerBilling.tabTitle'), data?.error || t('buyerBilling.verifyPending'), 'error');
      }
    } finally {
      setCreatingNextSubId(null);
    }
  };

  const handleReportMarketplaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingOrder || isSubmittingReport) return;
    setIsSubmittingReport(true);
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/seller-orders/${reportingOrder.id}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: reportReason, note: reportNote }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_reportSuccessTitle'), data.message, 'success');
        setReportingOrder(null);
        setReportNote('');
        void loadMarketplaceOrders(1, false);
      } else {
        onShowToast(t('sfViewsExt.common_error'), data.error || t('sfViewsExt.vault_reportFailDesc'), 'error');
      }
    } catch {
      onShowToast(t('sfViewsExt.common_error'), t('sfViewsExt.common_serverError'), 'error');
    } finally {
      setIsSubmittingReport(false);
    }
  };

  const handleRateMarketplaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ratingOrder || isSubmittingRating) return;
    setIsSubmittingRating(true);
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/seller-orders/${ratingOrder.id}/rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ stars: ratingStars, comment: ratingComment }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_rateSuccessTitle'), data.message, 'success');
        setRatingOrder(null);
        setRatingComment('');
        void loadMarketplaceOrders(1, false);
      } else {
        onShowToast(t('sfViewsExt.common_error'), data.error || t('sfViewsExt.vault_rateFailDesc'), 'error');
      }
    } catch {
      onShowToast(t('sfViewsExt.common_error'), t('sfViewsExt.common_serverError'), 'error');
    } finally {
      setIsSubmittingRating(false);
    }
  };

  const handleDisputeMarketplaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeOrder || isSubmittingDispute) return;
    setIsSubmittingDispute(true);
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/seller-orders/${disputeOrder.id}/dispute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: disputeReason, detail: disputeDetail }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_disputeSuccessTitle'), data.message, 'success');
        setDisputeOrder(null);
        setDisputeDetail('');
        void loadMarketplaceOrders(1, false);
      } else {
        onShowToast(t('sfViewsExt.common_error'), data.error || t('sfViewsExt.vault_disputeFailDesc'), 'error');
      }
    } catch {
      onShowToast(t('sfViewsExt.common_error'), t('sfViewsExt.common_serverError'), 'error');
    } finally {
      setIsSubmittingDispute(false);
    }
  };

  const handleConfirmReceived = async (orderId: string) => {
    if (!orderId || confirmingOrderId) return;
    setConfirmingOrderId(orderId);
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/orders/${orderId}/confirm-received`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_confirmSuccessTitle'), data.message || t('sfViewsExt.vault_confirmSuccessDesc'), 'success');
        loadAll();
      } else {
        onShowToast(t('sfViewsExt.common_notice'), data.message || t('sfViewsExt.vault_confirmFailDesc'), 'error');
      }
    } catch {
      onShowToast(t('sfViewsExt.common_error'), t('sfViewsExt.common_serverError'), 'error');
    } finally {
      setConfirmingOrderId(null);
    }
  };

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupEmail.trim()) {
      onShowToast(t('sfViewsExt.common_notice'), t('sfViewsExt.vault_lookupEmptyEmail'), 'info');
      return;
    }
    const found = dataService.getPrivateCodesForEmail(lookupEmail.trim());
    setPrivateCodesList(found);
    if (found.length > 0) {
      onShowToast(
        t('sfViewsExt.vault_vipFoundTitle'),
        t('sfViewsExt.vault_vipFoundDesc', { count: found.length, email: lookupEmail }),
        'success'
      );
    } else {
      onShowToast(
        t('sfViewsExt.vault_vipNotFoundTitle'),
        t('sfViewsExt.vault_vipNotFoundDesc', { email: lookupEmail }),
        'info'
      );
    }
  };

  const renderStatusBadge = (statusRaw: unknown) => {
    const st = String(statusRaw || '').toUpperCase().trim();
    const map: Record<string, { label: string; cls: string }> = {
      PENDING_PAYMENT: {
        label: t('sfViewsExt.orderHistory_statusPendingPayment'),
        cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
      },
      PAID: {
        label: t('sfViewsExt.orderHistory_statusPaid'),
        cls: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
      },
      DELIVERED: {
        label: t('sfViewsExt.orderHistory_statusDelivered'),
        cls: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
      },
      SHIPPING: {
        label: t('sfViewsExt.orderHistory_statusShipping'),
        cls: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30',
      },
      COMPLETED: {
        label: t('sfViewsExt.orderHistory_statusCompleted'),
        cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
      },
      DISPUTED: {
        label: t('sfViewsExt.orderHistory_statusDisputed'),
        cls: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40',
      },
      REPORTED: {
        label: t('sfViewsExt.orderHistory_statusReported'),
        cls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
      },
      REFUNDED: {
        label: t('sfViewsExt.orderHistory_statusRefunded'),
        cls: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
      },
      RESOLVED_REFUNDED: {
        label: t('sfViewsExt.orderHistory_statusRefunded'),
        cls: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
      },
      REFUNDED_SUPPLIER_ERROR: {
        label: t('sfViewsExt.orderHistory_statusRefunded'),
        cls: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-500/15 dark:text-purple-300 dark:border-purple-500/30',
      },
      CANCELLED: {
        label: t('sfViewsExt.orderHistory_statusCancelled'),
        cls: 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
      },
    };
    const badgeKey = isRefundedOrderStatus(st) ? 'REFUNDED' : st;
    const info = map[badgeKey] || {
      label: st || 'PAID',
      cls: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    };
    return (
      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap ${info.cls}`}>
        {info.label}
      </span>
    );
  };

  const renderGuestCard = (customDesc?: string) => (
    <div
      data-testid="order-history-guest-card"
      className="py-10 px-5 sm:px-8 text-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-4"
    >
      <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
        <ClipboardList className="w-6 h-6" aria-hidden="true" />
      </div>
      <div className="space-y-1 max-w-md mx-auto">
        <h4 className="text-base font-bold text-slate-900 dark:text-white">
          {t('sfViewsExt.orderHistory_guestTitle')}
        </h4>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          {customDesc || t('sfViewsExt.orderHistory_guestDesc')}
        </p>
      </div>
      <ul className="max-w-sm mx-auto text-left space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
        <li className="flex items-center gap-2">
          <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span>{t('sfViewsExt.orderHistory_guestBenefit1')}</span>
        </li>
        <li className="flex items-center gap-2">
          <Truck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
          <span>{t('sfViewsExt.orderHistory_guestBenefit2')}</span>
        </li>
        <li className="flex items-center gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          <span>{t('sfViewsExt.orderHistory_guestBenefit3')}</span>
        </li>
      </ul>
      {onOpenAuth && (
        <button
          type="button"
          onClick={onOpenAuth}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold shadow-sm cursor-pointer transition"
        >
          <LogIn className="w-4 h-4" aria-hidden="true" />
          <span>{t('sfViewsExt.vault_loginNowBtn')}</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const missionTabCount = missionRewardsList.length + displayClaimedList.length + privateCodesList.length;

  return (
    <>
      <AccessibleModalShell
        isOpen={isOpen}
        onClose={onClose}
        labelledBy="order-history-modal-title"
        disableDismiss={hasNestedOverlay}
        containerClassName="items-end sm:items-center justify-center p-0 sm:p-4"
        panelClassName="relative w-full max-w-4xl max-h-[92dvh] sm:max-h-[88vh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100"
      >
        {/* Fixed Top Header */}
        <div className="px-4 py-3.5 sm:px-6 sm:py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <div className="w-10 h-1 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-2 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="p-2 sm:p-2.5 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                <ClipboardList className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1
                  id="order-history-modal-title"
                  className="font-heading font-bold text-base sm:text-lg text-slate-900 dark:text-white truncate"
                >
                  {t('sfViewsExt.vault_modalTitle')}
                </h1>
                <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                  {t('sfViewsExt.vault_modalSubtitle')}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {currentUser && (
                <button
                  type="button"
                  onClick={() => loadAll()}
                  className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer transition"
                  aria-label={t('common.refresh')}
                  title={t('common.refresh')}
                >
                  <RefreshCw className={`w-4 h-4 ${isLoadingMarketplace ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-white cursor-pointer transition"
                aria-label={t('sfViewsExt.common_close')}
                title={t('sfViewsExt.common_close')}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* 3 Primary E-Commerce Tabs */}
          <div
            role="tablist"
            aria-label={t('sfViewsExt.vault_modalTitle')}
            className="mt-3 flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'marketplace'}
              data-testid="order-history-tab-marketplace"
              onClick={() => {
                setTab('marketplace');
                if (currentUser && marketplaceOrders.length === 0) {
                  void loadMarketplaceOrders(1, false);
                }
              }}
              className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                tab === 'marketplace'
                  ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('sfViewsExt.vault_tabMarketplace', { count: orderStats.total })}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'billing'}
              data-testid="order-history-tab-billing"
              onClick={() => {
                setTab('billing');
                if (currentUser) void loadBillingSubscriptions();
              }}
              className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                tab === 'billing'
                  ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('sfViewsExt.orderHistory_tabBillingLabel', { count: billingSubs.length })}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={tab === 'missions'}
              data-testid="order-history-tab-missions"
              onClick={() => setTab('missions')}
              className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap border ${
                tab === 'missions'
                  ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Award className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('sfViewsExt.vault_tabMissions', { count: missionTabCount })}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/60 dark:bg-slate-950/40">
          {/* TAB 1: MY ORDERS (DEFAULT) */}
          {tab === 'marketplace' && (
            !currentUser ? (
              renderGuestCard()
            ) : (
              <div className="space-y-4">
                {/* 4-Tile Compact KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {t('sfViewsExt.orderHistory_kpiTotal')}
                    </div>
                    <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white mt-0.5">
                      {orderStats.total}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {t('sfViewsExt.orderHistory_kpiActive')}
                    </div>
                    <div className="text-lg font-extrabold font-mono text-sky-600 dark:text-sky-400 mt-0.5">
                      {orderStats.active}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {t('sfViewsExt.orderHistory_kpiCompleted')}
                    </div>
                    <div className="text-lg font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {orderStats.completed}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {t('sfViewsExt.orderHistory_kpiIssues')}
                    </div>
                    <div className="text-lg font-extrabold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
                      {orderStats.issues}
                    </div>
                  </div>
                </div>

                {/* Sticky Search + 5 Status Filter Pills */}
                <div className="sticky top-0 z-10 -mx-4 px-4 sm:-mx-6 sm:px-6 py-2.5 bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-sm border-y border-slate-200/80 dark:border-slate-800/80 space-y-2">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={t('sfViewsExt.orderHistory_searchPlaceholder')}
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#ee4d2d]"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                    {(
                      [
                        { id: 'ALL', label: t('sfViewsExt.orderHistory_filterAll') },
                        { id: 'PENDING_PAYMENT', label: t('sfViewsExt.orderHistory_filterPending') },
                        { id: 'IN_PROGRESS', label: t('sfViewsExt.orderHistory_filterInProgress') },
                        { id: 'COMPLETED', label: t('sfViewsExt.orderHistory_filterCompleted') },
                        { id: 'ISSUES', label: t('sfViewsExt.orderHistory_filterIssues') },
                      ] as const
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setStatusFilter(pill.id)}
                        className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold transition cursor-pointer border whitespace-nowrap ${
                          statusFilter === pill.id
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Orders List */}
                {isLoadingMarketplace && marketplaceOrders.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 animate-pulse">
                    {t('common.loading')}
                  </div>
                ) : marketplaceOrders.length === 0 ? (
                  <div className="py-12 px-4 text-center rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
                    <Store className="w-10 h-10 mx-auto text-slate-400 opacity-50" aria-hidden="true" />
                    <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                      {t('sfViewsExt.vault_mktEmptyTitle')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                      {t('sfViewsExt.vault_mktEmptyDesc')}
                    </p>
                  </div>
                ) : filteredMarketplaceOrders.length === 0 ? (
                  <div className="py-10 px-4 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {t('sfViewsExt.orderHistory_noFilterMatches')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('ALL');
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                    >
                      {t('sfViewsExt.orderHistory_resetFiltersBtn')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredMarketplaceOrders.map((mOrder) => {
                      const statusUpper = String(mOrder.status || '').toUpperCase();
                      const isRefunded = isRefundedOrderStatus(statusUpper);
                      const isPhysical =
                        String(mOrder.product_type || '').toLowerCase() === 'physical' ||
                        Boolean(mOrder.tracking_code) ||
                        Boolean(mOrder.shipping_carrier);
                      const cleanDeliveredCode = String(mOrder.delivered_code || '').trim();
                      const showCodeBox = Boolean(cleanDeliveredCode) && !isRefunded;
                      const cleanReplacementCode = String(mOrder.replacement_code || '').trim();
                      const showReplacementBox = Boolean(cleanReplacementCode) && !isRefunded;
                      const isCodeRevealed = Boolean(revealedOrderIds[String(mOrder.id)]);
                      const variantChips = safeParseVariantChips(mOrder.selected_variant_json);
                      const canRate =
                        (statusUpper === 'PAID' || statusUpper === 'COMPLETED' || statusUpper === 'DELIVERED') &&
                        !mOrder.rating_stars;
                      const canConfirm = statusUpper === 'PAID' || statusUpper === 'DELIVERED';
                      const canDispute =
                        (statusUpper === 'PAID' || statusUpper === 'DELIVERED' || statusUpper === 'REPORTED') &&
                        !mOrder.dispute_id;

                      return (
                        <article
                          key={mOrder.id}
                          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden"
                        >
                          {/* Tier 1: Card Header */}
                          <div className="px-4 py-2.5 bg-slate-50/90 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 min-w-0 flex-wrap">
                              <span className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-white">
                                <Store className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                                <span className="truncate max-w-[180px]">
                                  {mOrder.seller_name || t('sfViewsExt.vault_shopFallback')}
                                </span>
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                  isPhysical
                                    ? 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30'
                                    : 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/30'
                                }`}
                              >
                                {isPhysical
                                  ? t('sfViewsExt.orderHistory_badgePhysical')
                                  : t('sfViewsExt.orderHistory_badgeDigital')}
                              </span>
                              {mOrder.order_code && (
                                <button
                                  type="button"
                                  onClick={() => handleCopy(String(mOrder.order_code))}
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 dark:text-slate-300 hover:text-[#ee4d2d] cursor-pointer"
                                  title={t('sfViewsExt.common_copy')}
                                >
                                  <span>#{mOrder.order_code}</span>
                                  {copied === String(mOrder.order_code) ? (
                                    <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                                  ) : (
                                    <Copy className="w-3 h-3 opacity-70" aria-hidden="true" />
                                  )}
                                </button>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className="text-[11px] text-slate-500 dark:text-slate-400"
                                title={mOrder.created_at ? formatFullDateTime(mOrder.created_at, language) : ''}
                              >
                                {formatRelativeDate(mOrder.created_at, language)}
                              </span>
                              {renderStatusBadge(mOrder.status)}
                            </div>
                          </div>

                          {/* Tier 2: Product Body + Smart Delivery Blocks */}
                          <div className="p-4 space-y-3">
                            <div className="flex items-start gap-3">
                              {mOrder.cover_url ? (
                                <img
                                  src={mOrder.cover_url}
                                  alt={mOrder.product_name || 'Product'}
                                  loading="lazy"
                                  onError={(e) => applyImageFallback(e.currentTarget)}
                                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 shrink-0"
                                />
                              ) : (
                                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                                  <Package className="w-6 h-6" aria-hidden="true" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="font-heading font-bold text-sm text-slate-900 dark:text-white leading-snug break-words">
                                    {mOrder.product_name}
                                  </h4>
                                  <div className="text-sm font-extrabold font-mono text-[#ee4d2d] dark:text-orange-400 shrink-0">
                                    {formatOrderPrice(Number(mOrder.price_core || 0))}
                                  </div>
                                </div>
                                {(variantChips.length > 0 || mOrder.warranty_type) && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {variantChips.map((chip, idx) => (
                                      <span
                                        key={idx}
                                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                                      >
                                        {chip}
                                      </span>
                                    ))}
                                    {mOrder.warranty_type && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                                        {t('sfViewsExt.orderHistory_warrantyLabel')}: {mOrder.warranty_type}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Smart Delivery Block A: Digital Key / License (ONLY when non-empty & not REFUNDED) */}
                            {showCodeBox && (
                              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                                    <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                                    {t('sfViewsExt.orderHistory_keyBoxLabel')}
                                  </span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => toggleRevealOrderCode(String(mOrder.id))}
                                      className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      {isCodeRevealed ? (
                                        <>
                                          <EyeOff className="w-3 h-3" aria-hidden="true" />
                                          <span>{t('sfViewsExt.orderHistory_hideKeyBtn')}</span>
                                        </>
                                      ) : (
                                        <>
                                          <Eye className="w-3 h-3" aria-hidden="true" />
                                          <span>{t('sfViewsExt.orderHistory_showKeyBtn')}</span>
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleCopy(cleanDeliveredCode)}
                                      className="px-2.5 py-1 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                                      title={t('sfViewsExt.vault_copyCodeTitle')}
                                    >
                                      {copied === cleanDeliveredCode ? (
                                        <>
                                          <Check className="w-3 h-3" aria-hidden="true" />
                                          <span>{t('sfViewsExt.common_copied')}</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" aria-hidden="true" />
                                          <span>{t('sfViewsExt.common_copyShort')}</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                                <div className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs font-bold text-slate-900 dark:text-emerald-300 break-all select-all">
                                  {isCodeRevealed ? cleanDeliveredCode : maskDeliveryPayload(cleanDeliveredCode)}
                                </div>
                                {mOrder.fulfillment_note && (
                                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                                    <strong className="text-slate-800 dark:text-slate-200">
                                      {t('sfViewsExt.orderHistory_fulfillmentNoteLabel')}
                                    </strong>{' '}
                                    {mOrder.fulfillment_note}
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Replacement Code Banner */}
                            {showReplacementBox && (
                              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs space-y-1.5">
                                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider block">
                                  {t('sfViewsExt.vault_replacementBanner')}
                                </span>
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300 break-all select-all">
                                    {cleanReplacementCode}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(cleanReplacementCode)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer transition"
                                  >
                                    {t('sfViewsExt.vault_copyReplacementBtn')}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Smart Delivery Block B: R2 Digital File Grant */}
                            {mOrder.digital_file_grant?.id && !isRefunded && (
                              <div className="p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                <div className="min-w-0 text-xs">
                                  <div className="font-bold text-indigo-900 dark:text-indigo-200 truncate">
                                    {mOrder.digital_file_grant.file_name || mOrder.product_name}
                                    {mOrder.digital_file_grant.version ? ` · v${mOrder.digital_file_grant.version}` : ''}
                                  </div>
                                  <div className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
                                    {t('r2Releases.downloadsLeft', {
                                      left: Number(mOrder.digital_file_grant.remaining_downloads ?? 0),
                                      max: Number(mOrder.digital_file_grant.max_downloads ?? 5),
                                    })}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  data-testid="buyer-r2-download-btn"
                                  disabled={
                                    signingGrantId === mOrder.digital_file_grant.id ||
                                    Number(mOrder.digital_file_grant.remaining_downloads ?? 0) <= 0
                                  }
                                  onClick={() => handleSignR2Download(mOrder.digital_file_grant.id)}
                                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                                  title={[
                                    mOrder.digital_file_grant.file_name,
                                    mOrder.digital_file_grant.version ? `v${mOrder.digital_file_grant.version}` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                >
                                  <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  <span>{t('r2Releases.downloadBtn')}</span>
                                </button>
                              </div>
                            )}

                            {/* Smart Delivery Block C: Physical Shipment Card */}
                            {isPhysical && (
                              <div className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                                <div className="min-w-0 space-y-1">
                                  <div className="font-bold text-sky-900 dark:text-sky-200 flex items-center gap-1.5 flex-wrap">
                                    <Truck className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                                    <span>{t('sfViewsExt.orderHistory_shipmentLabel')}</span>
                                    {mOrder.shipping_carrier && (
                                      <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-sky-200 dark:border-sky-700 text-[10px] font-mono">
                                        {mOrder.shipping_carrier}
                                      </span>
                                    )}
                                  </div>
                                  {mOrder.tracking_code && (
                                    <div className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                                      <span>{t('sfViewsExt.orderHistory_trackingCodeLabel')}:</span>
                                      <code className="font-mono font-bold text-slate-900 dark:text-white">
                                        {mOrder.tracking_code}
                                      </code>
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(String(mOrder.tracking_code))}
                                        className="p-0.5 rounded hover:bg-sky-100 dark:hover:bg-sky-900/40 cursor-pointer"
                                        title={t('sfViewsExt.common_copy')}
                                      >
                                        <Copy className="w-3 h-3" aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                                  {mOrder.shipping_address && (
                                    <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-md">
                                      {t('sfViewsExt.orderHistory_shippingAddressLabel')}: {mOrder.shipping_address}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTrackingTarget({
                                      orderId: String(mOrder.order_code || mOrder.id || ''),
                                      trackingCode: mOrder.tracking_code ? String(mOrder.tracking_code) : undefined,
                                    })
                                  }
                                  className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition"
                                >
                                  <Truck className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('sfViewsExt.orderHistory_trackShipmentBtn')}</span>
                                </button>
                              </div>
                            )}

                            {/* Submitted Shop Rating Badge */}
                            {mOrder.rating_stars ? (
                              <div className="flex items-center gap-2 text-xs flex-wrap">
                                <span className="inline-flex items-center text-amber-700 dark:text-amber-300 font-bold bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 rounded-lg border border-amber-200 dark:border-amber-500/30">
                                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500 mr-1" aria-hidden="true" />
                                  {t('sfViewsExt.vault_starsCount', { stars: mOrder.rating_stars })}
                                </span>
                                {mOrder.rating_status === 'PENDING' && (
                                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 font-medium">
                                    {t('sfViewsExt.vault_ratingPending')}
                                  </span>
                                )}
                                {mOrder.rating_status === 'APPROVED' && (
                                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 font-medium">
                                    {t('sfViewsExt.vault_ratingApproved')}
                                  </span>
                                )}
                                {mOrder.rating_status === 'REJECTED' && (
                                  <span
                                    className="text-[10px] px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 font-medium"
                                    title={mOrder.rating_reject_reason}
                                  >
                                    {t('sfViewsExt.vault_ratingRejected')}{' '}
                                    {mOrder.rating_reject_reason ? `(${mOrder.rating_reject_reason})` : ''}
                                  </span>
                                )}
                                {mOrder.rating_comment && (
                                  <span className="text-[11px] text-slate-600 dark:text-slate-400 italic truncate max-w-xs">
                                    "{mOrder.rating_comment}"
                                  </span>
                                )}
                              </div>
                            ) : null}

                            {/* Dispute / Reported / Refunded Banners */}
                            {statusUpper === 'DISPUTED' && (
                              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs space-y-1">
                                <div className="text-amber-800 dark:text-amber-300 font-bold flex items-center justify-between gap-2 flex-wrap">
                                  <span className="flex items-center gap-1.5">
                                    <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                                    <span>{t('sfViewsExt.vault_disputedTitle')}</span>
                                  </span>
                                  {mOrder.dispute_id && (
                                    <span className="text-[10px] font-mono bg-amber-200/70 dark:bg-amber-500/20 px-2 py-0.5 rounded">
                                      {t('sfViewsExt.vault_disputeIdLabel', { id: mOrder.dispute_id })}
                                    </span>
                                  )}
                                </div>
                                <div className="text-slate-700 dark:text-slate-300 text-[11px]">
                                  {t('sfViewsExt.vault_reasonLabel')}{' '}
                                  <strong className="text-slate-900 dark:text-white">
                                    {mOrder.dispute_reason === 'WRONG_CODE'
                                      ? t('sfViewsExt.vault_reasonWrongCode')
                                      : mOrder.dispute_reason === 'USED_CODE'
                                        ? t('sfViewsExt.vault_reasonUsedCode')
                                        : mOrder.dispute_reason === 'EXPIRED_CODE'
                                          ? t('sfViewsExt.vault_reasonExpiredCode')
                                          : mOrder.dispute_reason === 'NOT_AS_DESCRIBED'
                                            ? t('sfViewsExt.vault_reasonNotAsDescribed')
                                            : mOrder.dispute_reason || mOrder.report_reason || t('sfViewsExt.vault_reasonDefault')}
                                  </strong>
                                  {mOrder.dispute_detail && ` — "${mOrder.dispute_detail}"`}
                                </div>
                                {mOrder.dispute_seller_response && (
                                  <div className="text-[11px] bg-white dark:bg-slate-900 p-2 rounded-lg border border-amber-200 dark:border-slate-700">
                                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold block">
                                      {t('sfViewsExt.vault_sellerResponseLabel')}
                                    </span>
                                    <span className="text-slate-800 dark:text-slate-200">{mOrder.dispute_seller_response}</span>
                                  </div>
                                )}
                                <div className="text-[10px] text-slate-600 dark:text-slate-400 italic">
                                  {t('sfViewsExt.vault_escrowHoldNote')}
                                </div>
                              </div>
                            )}

                            {statusUpper === 'REPORTED' && (
                              <div className="text-[11px] text-rose-700 dark:text-rose-400 font-semibold flex items-center gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {t('sfViewsExt.vault_reportedNote', {
                                    reason:
                                      mOrder.report_reason === 'expired'
                                        ? t('sfViewsExt.vault_reportReasonExpired')
                                        : t('sfViewsExt.vault_reportReasonNotWorking'),
                                  })}
                                </span>
                              </div>
                            )}

                            {isRefunded && (
                              <div className="p-2.5 rounded-xl bg-purple-50 dark:bg-purple-500/10 border border-purple-200 dark:border-purple-500/30 text-[11px] text-purple-800 dark:text-purple-200 font-semibold flex items-center justify-between gap-2 flex-wrap">
                                <span className="flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                                  <span>
                                    {t('sfViewsExt.vault_refundedNote', {
                                      amount: formatOrderPrice(Number(mOrder.price_core || 0)),
                                    })}{' '}
                                    {mOrder.resolution_note || mOrder.dispute_resolution_note || ''}
                                  </span>
                                </span>
                                {mOrder.dispute_id && (
                                  <span className="text-[10px] font-mono opacity-80">
                                    {t('sfViewsExt.vault_disputeIdLabel', { id: mOrder.dispute_id })}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Tier 3: Footer Actions Row */}
                          <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-800/30 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-end gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                dispatchOpenChatIntent({
                                  sellerId: mOrder.seller_id || undefined,
                                  sellerSlug: mOrder.seller_slug || undefined,
                                  orderId: mOrder.id || mOrder.order_code,
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-orange-50 dark:hover:bg-orange-500/10 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                              title={t('messaging.chatWithShopBtn')}
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-[#ee4d2d]" aria-hidden="true" />
                              <span>{t('messaging.chatWithShopBtn')}</span>
                            </button>

                            {canDispute && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDisputeOrder(mOrder);
                                  setDisputeReason('WRONG_CODE');
                                  setDisputeDetail('');
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition"
                                title={t('sfViewsExt.vault_disputeBtnTitle')}
                              >
                                <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('sfViewsExt.vault_disputeBtn')}</span>
                              </button>
                            )}

                            {canRate && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRatingOrder(mOrder);
                                  setRatingStars(5);
                                  setRatingComment('');
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-300 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition"
                                title={t('sfViewsExt.vault_rateBtnTitle')}
                              >
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" aria-hidden="true" />
                                <span>{t('sfViewsExt.vault_rateBtn')}</span>
                              </button>
                            )}

                            {canConfirm && (
                              <button
                                type="button"
                                disabled={confirmingOrderId === mOrder.id}
                                onClick={() => handleConfirmReceived(mOrder.id)}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 shadow-xs cursor-pointer disabled:opacity-50 transition"
                                title={t('sfViewsExt.vault_confirmBtnTitle')}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{t('sfViewsExt.vault_confirmBtn')}</span>
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}

                    {/* Pagination Footer */}
                    {(ordersPage < ordersTotalPages || ordersTotal > marketplaceOrders.length) && (
                      <div className="pt-2 flex flex-col items-center gap-2">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t('sfViewsExt.orderHistory_showingCount', {
                            shown: marketplaceOrders.length,
                            total: Math.max(ordersTotal, marketplaceOrders.length),
                          })}
                        </p>
                        <button
                          type="button"
                          disabled={isLoadingMoreOrders}
                          onClick={() => void loadMarketplaceOrders(ordersPage + 1, true)}
                          className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#ee4d2d] text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingMoreOrders ? 'animate-spin' : ''}`} aria-hidden="true" />
                          <span>{isLoadingMoreOrders ? t('common.loading') : t('sfViewsExt.orderHistory_loadMoreBtn')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Collapsible Legacy Local Instant Orders (ONLY rendered if legacy local items exist) */}
                {displayOrdersList.length > 0 && (
                  <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowLegacyOrders((v) => !v)}
                      className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <Package className="w-4 h-4 text-slate-400" aria-hidden="true" />
                        <span>{t('sfViewsExt.orderHistory_legacyOrdersAccordion', { count: displayOrdersList.length })}</span>
                      </span>
                      <ChevronDown className={`w-4 h-4 transition-transform ${showLegacyOrders ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                    {showLegacyOrders && (
                      <div className="p-3 pt-0 space-y-2 border-t border-slate-100 dark:border-slate-800">
                        {displayOrdersList.map((order) => (
                          <div
                            key={order.id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <h4 className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                {order.product_title || order.game_name}
                              </h4>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {formatOrderPrice(Number(order.amount || 0))} · {formatFullDateTime(order.created_at, language)}
                              </div>
                            </div>
                            {order.code_content && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs font-bold text-slate-900 dark:text-emerald-300 break-all">
                                  {order.code_content}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(order.code_content)}
                                  className="px-2.5 py-1 rounded-lg bg-[#ee4d2d] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                                >
                                  {copied === order.code_content ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                  <span>{copied === order.code_content ? t('receivedCodesOrders.copied') : t('receivedCodesOrders.copyCode')}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          )}

          {/* TAB 2: RECURRING PLANS */}
          {tab === 'billing' && (
            !currentUser ? (
              renderGuestCard(t('sfViewsExt.orderHistory_billingEmptyGuestDesc'))
            ) : (
              <div className="space-y-3">
                {loadingBillingSubs && billingSubs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    {t('common.loading')}
                  </div>
                ) : billingSubs.length === 0 ? (
                  <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl">
                    <CalendarClock className="w-9 h-9 mx-auto mb-2 opacity-40" aria-hidden="true" />
                    <p>{t('buyerBilling.emptyList')}</p>
                  </div>
                ) : (
                  billingSubs.map((sub) => {
                    const cyc = sub.current_cycle;
                    const isPaid = cyc?.status === 'PAID';
                    const isOverdue =
                      sub.status === 'OVERDUE_CUT_REQUIRED' ||
                      sub.status === 'SHOP_CONFIRMED_CUT' ||
                      cyc?.status === 'OVERDUE';
                    return (
                      <div
                        key={sub.id}
                        className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {sub.product_name || sub.product_id}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {sub.seller_name || t('sfViewsExt.vault_shopLabelShort')} ·{' '}
                              {formatOrderPrice(Number(sub.unit_price_core || 0))}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              isOverdue
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                                : isPaid
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            }`}
                          >
                            {isOverdue
                              ? t('buyerBilling.statusOverdue')
                              : isPaid
                                ? t('buyerBilling.statusPaid')
                                : t('buyerBilling.statusPending')}
                          </span>
                        </div>

                        {cyc && (
                          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3 items-center justify-between">
                            {cyc.qr_url && !isPaid && (
                              <img
                                src={cyc.qr_url}
                                alt={cyc.invoice_memo_code}
                                className="w-28 h-28 rounded-xl bg-white p-1 border border-slate-200 shrink-0"
                              />
                            )}
                            <div className="flex-1 min-w-0 space-y-1.5 text-xs w-full">
                              <div className="font-bold text-slate-900 dark:text-white">
                                {t('buyerBilling.cycleAmount', {
                                  no: cyc.cycle_no,
                                  amount: formatOrderPrice(Number(cyc.amount_vnd || 0)),
                                })}
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                                {t('buyerBilling.dueAtLabel')}{' '}
                                <strong className="text-slate-900 dark:text-slate-200">
                                  {cyc.due_at
                                    ? new Date(cyc.due_at).toLocaleString(getStorefrontLocaleTag(language))
                                    : '—'}
                                </strong>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                                  {t('buyerBilling.memoCodeLabel')}
                                </span>
                                <code className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-[#ee4d2d] text-[11px]">
                                  {cyc.invoice_memo_code}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => handleCopy(cyc.invoice_memo_code)}
                                  className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  title={t('messaging.copyMessage')}
                                >
                                  <Copy className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                              {!isPaid ? (
                                <button
                                  type="button"
                                  disabled={verifyingCycleId === cyc.id}
                                  onClick={() => handleVerifyBillingCycle(cyc.id)}
                                  className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw className={`w-3 h-3 ${verifyingCycleId === cyc.id ? 'animate-spin' : ''}`} aria-hidden="true" />
                                  <span>
                                    {verifyingCycleId === cyc.id
                                      ? t('buyerBilling.verifyingBtn')
                                      : t('buyerBilling.verifyNowBtn')}
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={creatingNextSubId === sub.id}
                                  onClick={() => handleCreateNextBillingCycle(sub.id)}
                                  className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <CalendarClock className="w-3 h-3 text-[#ee4d2d]" aria-hidden="true" />
                                  <span>
                                    {creatingNextSubId === sub.id
                                      ? t('buyerBilling.creatingNextCycleBtn')
                                      : t('buyerBilling.createNextCycleBtn')}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )
          )}

          {/* TAB 3: MISSION REWARDS & PERKS (Consolidated Missions + Legacy Event/VIP Disclosures) */}
          {tab === 'missions' && (
            <div className="space-y-4">
              {!currentUser ? (
                renderGuestCard(t('sfViewsExt.vault_missionsLoginDesc'))
              ) : missionRewardsList.length === 0 ? (
                <div className="py-10 px-5 text-center rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 space-y-2.5">
                  <Award className="w-10 h-10 mx-auto text-amber-500 opacity-50" aria-hidden="true" />
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('sfViewsExt.vault_missionsEmptyTitle')}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                    {t('sfViewsExt.vault_missionsEmptyDesc')}
                  </p>
                  {onNavigateToMissions && (
                    <button
                      type="button"
                      onClick={onNavigateToMissions}
                      className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                    >
                      <Target className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('sfViewsExt.vault_exploreMissionsBtn')}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {missionRewardsList.map((item: any) => {
                    const isCode =
                      item.reward_type === 'CODE' ||
                      (item.reward_delivered && !String(item.reward_delivered).startsWith('+'));
                    const displayReward =
                      item.reward_delivered ||
                      (item.reward_value
                        ? formatCurrency(Number(item.reward_value))
                        : t('sfViewsExt.vault_missionRewardFallback'));
                    const approvalTime = item.reviewed_at || item.updated_at || item.created_at;
                    const reviewerLabel =
                      item.reviewed_by === 'AI' || item.reviewed_by === 'AI_ASSISTANT'
                        ? t('sfViewsExt.vault_reviewerAi')
                        : item.reviewed_by || t('sfViewsExt.vault_reviewerAdmin');

                    return (
                      <div
                        key={item.id}
                        className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold border border-emerald-200 dark:border-emerald-500/30 inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              {t('sfViewsExt.vault_missionCompletedBadge')}
                            </span>
                            <h4 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                              {item.mission_title || t('sfViewsExt.vault_communityMissionFallback')}
                            </h4>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-300">
                            {isCode
                              ? t('sfViewsExt.vault_missionCodeReceivedLabel')
                              : t('sfViewsExt.vault_missionWalletBonusLabel')}
                            :{' '}
                            <strong className="text-emerald-700 dark:text-emerald-400 font-bold">{displayReward}</strong>
                          </p>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            {approvalTime && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                {t('sfViewsExt.vault_approvedAtLabel')} {formatFullDateTime(approvalTime, language)}
                              </span>
                            )}
                            <span>
                              {t('sfViewsExt.vault_approvedByLabel')} {reviewerLabel}
                            </span>
                          </div>
                        </div>

                        {isCode && item.reward_delivered && (
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold text-slate-900 dark:text-amber-300 text-xs break-all select-all">
                              {item.reward_delivered}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(item.reward_delivered)}
                              className="px-3 py-1.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copied === item.reward_delivered ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copied === item.reward_delivered ? t('sfViewsExt.common_copied') : t('sfViewsExt.common_copy')}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Legacy Claimed Giveaway Archive Accordion (ONLY if non-empty) */}
              {displayClaimedList.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowLegacyGiveaways((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Gift className="w-4 h-4 text-amber-500" aria-hidden="true" />
                      <span>{t('sfViewsExt.orderHistory_legacyGiveawaysAccordion', { count: displayClaimedList.length })}</span>
                    </span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${showLegacyGiveaways ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                  {showLegacyGiveaways && (
                    <div className="p-3 pt-0 space-y-2 border-t border-slate-100 dark:border-slate-800">
                      {displayClaimedList.map((item) => (
                        <div
                          key={item.id}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <h4 className="font-bold text-xs text-slate-900 dark:text-white truncate">{item.game_name}</h4>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">{item.rewards}</p>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                              {t('sfViewsExt.vault_claimedAtLabel')} {formatFullDateTime(item.claimed_at, language)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs font-bold text-slate-900 dark:text-emerald-300 break-all">
                              {item.code_value}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(item.code_value)}
                              className="px-2.5 py-1 rounded-lg bg-[#ee4d2d] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              {copied === item.code_value ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                              <span>{copied === item.code_value ? t('sfViewsExt.common_copied') : t('sfViewsExt.common_copy')}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Subtle Private VIP Email Lookup Disclosure */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowVipLookup((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-500" aria-hidden="true" />
                    <span>{t('sfViewsExt.orderHistory_legacyVipLookupToggle')}</span>
                    {privateCodesList.length > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px]">
                        {privateCodesList.length}
                      </span>
                    )}
                  </span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${showVipLookup ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>
                {showVipLookup && (
                  <div className="p-4 pt-3 space-y-3 border-t border-slate-100 dark:border-slate-800">
                    <form onSubmit={handleLookup} className="space-y-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#ee4d2d]" aria-hidden="true" />
                        <span>{t('sfViewsExt.vault_vipLookupLabel')}</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="email"
                          required
                          value={lookupEmail}
                          onChange={(e) => setLookupEmail(e.target.value)}
                          placeholder={t('sfViewsExt.vault_vipLookupPlaceholder')}
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-[#ee4d2d]"
                        />
                        <button
                          type="submit"
                          className="px-3.5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <Search className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{t('sfViewsExt.vault_vipCheckBtn')}</span>
                        </button>
                      </div>
                    </form>
                    {privateCodesList.length > 0 && (
                      <div className="space-y-2">
                        {privateCodesList.map((priv: any) => (
                          <div
                            key={priv.id}
                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                  {t('sfViewsExt.vault_vipBadge')}
                                </span>
                                <h4 className="font-bold text-xs text-slate-900 dark:text-white truncate">
                                  {priv.title || t('sfViewsExt.vault_vipTitleFallback')}
                                </h4>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{priv.rewards}</p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs text-slate-900 dark:text-amber-300 break-all">
                                {priv.codeValue}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(priv.codeValue)}
                                className="px-2.5 py-1 rounded-lg bg-[#ee4d2d] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                              >
                                {copied === priv.codeValue ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                <span>{copied === priv.codeValue ? t('sfViewsExt.common_copied') : t('sfViewsExt.common_copy')}</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Inline Sub-Modal 1: 1-Tap Code Error Report */}
        {reportingOrder && (
          <div className="absolute inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" aria-hidden="true" /> {t('sfViewsExt.vault_reportModalTitle')}
                </h4>
                <button
                  type="button"
                  onClick={() => setReportingOrder(null)}
                  aria-label={t('common.close')}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl space-y-1 border border-slate-200 dark:border-slate-700">
                <div>{t('sfViewsExt.vault_packageLabel')} <strong>{reportingOrder.product_name}</strong></div>
                <div>{t('sfViewsExt.vault_shopPrefixLabel')} <strong>{reportingOrder.seller_name}</strong></div>
                {reportingOrder.delivered_code && (
                  <div className="font-mono text-slate-500 dark:text-slate-400 text-[11px] break-all">
                    {t('sfViewsExt.vault_codePrefixLabel', { code: reportingOrder.delivered_code })}
                  </div>
                )}
              </div>
              <form onSubmit={handleReportMarketplaceOrder} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">{t('sfViewsExt.vault_reportReasonLabel')}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setReportReason('not_working')}
                      className={`p-2.5 rounded-xl border text-center font-bold cursor-pointer ${
                        reportReason === 'not_working'
                          ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t('sfViewsExt.vault_reportOptNotWorking')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportReason('expired')}
                      className={`p-2.5 rounded-xl border text-center font-bold cursor-pointer ${
                        reportReason === 'expired'
                          ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t('sfViewsExt.vault_reportOptExpired')}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{t('sfViewsExt.vault_reportNoteLabel')}</label>
                  <input
                    type="text"
                    value={reportNote}
                    onChange={(e) => setReportNote(e.target.value)}
                    placeholder={t('sfViewsExt.vault_reportNotePlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-[#ee4d2d] text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setReportingOrder(null)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                  >
                    {t('sfViewsExt.common_cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingReport}
                    className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmittingReport ? t('sfViewsExt.common_sending') : t('sfViewsExt.vault_submitReportBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Inline Sub-Modal 2: Shop Rating */}
        {ratingOrder && (
          <div className="absolute inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-500" aria-hidden="true" /> {t('sfViewsExt.vault_rateModalTitle')}
                </h4>
                <button
                  type="button"
                  onClick={() => setRatingOrder(null)}
                  aria-label={t('common.close')}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl space-y-1 border border-slate-200 dark:border-slate-700">
                <div>{t('sfViewsExt.vault_shopPrefixLabel')} <strong>{ratingOrder.seller_name}</strong></div>
                <div>{t('sfViewsExt.vault_packageLabel')} <strong>{ratingOrder.product_name}</strong></div>
                <div className="font-mono text-slate-500 dark:text-slate-400 text-[11px]">
                  {t('sfViewsExt.vault_orderPrefixLabel')} {ratingOrder.order_code}
                </div>
              </div>
              <form onSubmit={handleRateMarketplaceOrder} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-semibold mb-1.5">{t('sfViewsExt.vault_satisfactionLabel')}</label>
                  <div className="flex items-center justify-center gap-2 p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700">
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <button
                        type="button"
                        key={starVal}
                        onClick={() => setRatingStars(starVal)}
                        className="p-1 hover:scale-110 transition-transform cursor-pointer"
                      >
                        <Star
                          className={`w-7 h-7 ${
                            starVal <= ratingStars
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-slate-300 dark:text-slate-600 hover:text-amber-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <div className="text-center font-bold text-amber-600 dark:text-amber-400 text-xs mt-1">
                    {ratingStars === 5
                      ? t('sfViewsExt.vault_rate5')
                      : ratingStars === 4
                        ? t('sfViewsExt.vault_rate4')
                        : ratingStars === 3
                          ? t('sfViewsExt.vault_rate3')
                          : ratingStars === 2
                            ? t('sfViewsExt.vault_rate2')
                            : t('sfViewsExt.vault_rate1')}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{t('sfViewsExt.vault_commentLabel')}</label>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={ratingComment}
                    onChange={(e) => setRatingComment(e.target.value)}
                    placeholder={t('sfViewsExt.vault_commentPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-amber-500 text-xs resize-none"
                  />
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 text-right mt-0.5">
                    {t('sfViewsExt.vault_charCounter', { count: ratingComment.length })}
                  </div>
                </div>
                <div className="text-[10px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 p-2 rounded-lg">
                  {t('sfViewsExt.vault_ratingModerationNote')}
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRatingOrder(null)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                  >
                    {t('sfViewsExt.common_cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingRating}
                    className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmittingRating ? t('sfViewsExt.common_sending') : t('sfViewsExt.vault_submitRateBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Inline Sub-Modal 3: Auto-Dispute */}
        {disputeOrder && (
          <div className="absolute inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-500/30 text-slate-900 dark:text-slate-100 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" aria-hidden="true" /> {t('sfViewsExt.vault_disputeModalTitle')}
                </h4>
                <button
                  type="button"
                  onClick={() => setDisputeOrder(null)}
                  aria-label={t('common.close')}
                  className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs bg-slate-50 dark:bg-slate-800/70 p-3 rounded-xl space-y-1 border border-slate-200 dark:border-slate-700">
                <div>{t('sfViewsExt.vault_shopPrefixLabel')} <strong>{disputeOrder.seller_name}</strong></div>
                <div>{t('sfViewsExt.vault_packageLabel')} <strong>{disputeOrder.product_name}</strong></div>
                <div className="font-mono text-slate-500 dark:text-slate-400 text-[11px]">
                  {t('sfViewsExt.vault_orderPrefixLabel')} {disputeOrder.order_code}
                </div>
              </div>
              <div className="text-[11px] bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 text-rose-700 dark:text-rose-300 p-2.5 rounded-xl leading-relaxed">
                {t('sfViewsExt.vault_disputeWarning')}
              </div>
              <form onSubmit={handleDisputeMarketplaceOrder} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">{t('sfViewsExt.vault_disputeReasonLabel')}</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'WRONG_CODE', label: t('sfViewsExt.vault_disputeOptWrong') },
                      { id: 'USED_CODE', label: t('sfViewsExt.vault_disputeOptUsed') },
                      { id: 'EXPIRED_CODE', label: t('sfViewsExt.vault_disputeOptExpired') },
                      { id: 'NOT_AS_DESCRIBED', label: t('sfViewsExt.vault_disputeOptMismatch') },
                    ].map((opt) => (
                      <button
                        type="button"
                        key={opt.id}
                        onClick={() => setDisputeReason(opt.id)}
                        className={`p-2 rounded-xl border text-center font-bold text-[11px] cursor-pointer ${
                          disputeReason === opt.id
                            ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-500 text-rose-700 dark:text-rose-300'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{t('sfViewsExt.vault_disputeDetailLabel')}</label>
                  <textarea
                    rows={3}
                    maxLength={500}
                    required
                    value={disputeDetail}
                    onChange={(e) => setDisputeDetail(e.target.value)}
                    placeholder={t('sfViewsExt.vault_disputeDetailPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-rose-500 text-xs resize-none"
                  />
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 text-right mt-0.5">
                    {t('sfViewsExt.vault_charCounter', { count: disputeDetail.length })}
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDisputeOrder(null)}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold cursor-pointer"
                  >
                    {t('sfViewsExt.common_cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingDispute}
                    className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-xs disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmittingDispute ? t('sfViewsExt.common_sending') : t('sfViewsExt.vault_submitDisputeBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </AccessibleModalShell>

      {trackingTarget && (
        <Suspense fallback={null}>
          <LazyShippingTrackingModal
            isOpen={Boolean(trackingTarget)}
            onClose={() => setTrackingTarget(null)}
            orderId={trackingTarget.orderId}
            trackingCode={trackingTarget.trackingCode}
          />
        </Suspense>
      )}
    </>
  );
};
