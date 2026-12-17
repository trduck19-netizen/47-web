import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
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
  BookOpen,
  ExternalLink,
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
} from 'lucide-react';
import { dispatchOpenChatIntent } from '../hooks/useAdaptiveMessaging';
import { dataService } from '../services/dataService';
import { missionService } from '../services/missionService';
import { marketingService } from '../services/marketingService';
import type { ClaimedCodeRecord, OrderRecord } from '../types/game';
import { formatCore, formatRelativeDate, formatFullDateTime } from '../utils/textUtils';
import { GuideLinksBanner } from './GuideLinksBanner';
import { useLanguage } from '../context/LanguageContext';
import { getStorefrontLocaleTag } from '../i18n/storefrontMultilangText';
import { useModalEscape } from '../hooks/useModalEscape';

interface MyReceivedCodesModalProps {
  isOpen: boolean;
  initialTab?: 'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace' | 'billing';
  onClose: () => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  onNavigateToMissions?: () => void;
  onOpenAuth?: () => void;
}

export const MyReceivedCodesModal: React.FC<MyReceivedCodesModalProps> = ({
  isOpen,
  initialTab = 'giveaways',
  onClose,
  onShowToast,
  onNavigateToMissions,
  onOpenAuth,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const [tab, setTab] = useState<'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace' | 'billing'>(initialTab);
  const [copied, setCopied] = useState<string | null>(null);
  
  // Real-time state
  const [claimedList, setClaimedList] = useState<ClaimedCodeRecord[]>([]);
  const [ordersList, setOrdersList] = useState<OrderRecord[]>([]);
  const [privateCodesList, setPrivateCodesList] = useState<any[]>([]);
  const [missionRewardsList, setMissionRewardsList] = useState<any[]>(() => dataService.getMissionRewards());
  const [isLoadingMissions, setIsLoadingMissions] = useState<boolean>(false);
  const [lookupEmail, setLookupEmail] = useState<string>('');

  // Marketplace Orders State (§6.3)
  const [marketplaceOrders, setMarketplaceOrders] = useState<any[]>([]);
  const [isLoadingMarketplace, setIsLoadingMarketplace] = useState<boolean>(false);
  const [signingGrantId, setSigningGrantId] = useState<string | null>(null);

  // Daily / Cycle Direct SePay Billing State
  const [billingSubs, setBillingSubs] = useState<any[]>([]);
  const [loadingBillingSubs, setLoadingBillingSubs] = useState<boolean>(false);
  const [verifyingCycleId, setVerifyingCycleId] = useState<string | null>(null);
  const [creatingNextSubId, setCreatingNextSubId] = useState<string | null>(null);
  const [reportingOrder, setReportingOrder] = useState<any>(null);
  const [reportReason, setReportReason] = useState<'not_working' | 'expired'>('not_working');
  const [reportNote, setReportNote] = useState<string>('');
  const [isSubmittingReport, setIsSubmittingReport] = useState<boolean>(false);

  // Marketplace Ratings State (§A)
  const [ratingOrder, setRatingOrder] = useState<any>(null);
  const [ratingStars, setRatingStars] = useState<number>(5);
  const [ratingComment, setRatingComment] = useState<string>('');
  const [isSubmittingRating, setIsSubmittingRating] = useState<boolean>(false);

  // Marketplace Disputes State (§B)
  const [disputeOrder, setDisputeOrder] = useState<any>(null);
  const [disputeReason, setDisputeReason] = useState<string>('WRONG_CODE');
  const [disputeDetail, setDisputeDetail] = useState<string>('');
  const [isSubmittingDispute, setIsSubmittingDispute] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen && initialTab) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const currentUser = dataService.getCurrentUser();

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
      const key = String(o.id || o.orderCode || '').trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [ordersList]);

  const loadAll = () => {
    setClaimedList(dataService.getClaimedCodes());
    setOrdersList(dataService.getOrders());
    const effectiveEmail = lookupEmail.trim() || currentUser?.email || '';
    if (effectiveEmail) {
      setPrivateCodesList(dataService.getPrivateCodesForEmail(effectiveEmail));
    } else {
      setPrivateCodesList([]);
    }

    // 1. Immediately load cached mission codes
    setMissionRewardsList(dataService.getMissionRewards());

    // 2. If signed in, automatically sync the latest mission history from server
    const u = dataService.getCurrentUser();
    if (u) {
      setIsLoadingMissions(true);
      missionService.getMySubmissions()
        .then((res) => {
          if (res.success && Array.isArray(res.submissions)) {
            const approved = res.submissions.filter((s: any) => s && s.status === 'APPROVED');
            setMissionRewardsList(approved);
            dataService.saveMissionRewards(approved);
          }
        })
        .catch(() => {})
        .finally(() => {
          setIsLoadingMissions(false);
        });

      // Load marketplace orders & recurring subscriptions
      loadMarketplaceOrders();
      loadBillingSubscriptions();
    }
  };

  const loadMarketplaceOrders = async () => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    if (!token) return;
    setIsLoadingMarketplace(true);
    try {
      const res = await fetch('/api/my-seller-orders', {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.orders)) {
        setMarketplaceOrders(data.orders);
      }
    } catch {}
    setIsLoadingMarketplace(false);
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
        loadMarketplaceOrders();
      } else {
        onShowToast(t('r2Releases.downloadBtn'), data?.error || t('r2Releases.downloadErr'), 'error');
      }
    } catch {
      onShowToast(t('r2Releases.downloadBtn'), t('r2Releases.downloadErr'), 'error');
    } finally {
      setSigningGrantId(null);
    }
  };

  const loadBillingSubscriptions = async () => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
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
    } catch {}
    setLoadingBillingSubs(false);
  };

  const handleVerifyBillingCycle = async (cycleId: string) => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    if (!token || !cycleId) return;
    setVerifyingCycleId(cycleId);
    try {
      const res = await fetch(`/api/billing/cycles/${encodeURIComponent(cycleId)}/verify-sepay`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.matched) {
        onShowToast(t('buyerBilling.tabTitle'), t('buyerBilling.verifyMatched'), 'success');
        loadBillingSubscriptions();
      } else {
        onShowToast(t('buyerBilling.tabTitle'), data?.message || t('buyerBilling.verifyPending'), 'info');
      }
    } finally {
      setVerifyingCycleId(null);
    }
  };

  const handleCreateNextBillingCycle = async (subId: string) => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    if (!token || !subId) return;
    setCreatingNextSubId(subId);
    try {
      const res = await fetch(`/api/billing/subscriptions/${encodeURIComponent(subId)}/next-cycle`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        onShowToast(t('buyerBilling.tabTitle'), t('buyerBilling.createNextCycleDone'), 'success');
        loadBillingSubscriptions();
      } else {
        onShowToast(t('buyerBilling.tabTitle'), data?.error || t('buyerBilling.verifyPending'), 'error');
      }
    } finally {
      setCreatingNextSubId(null);
    }
  };

  const handleReportMarketplaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingOrder) return;
    setIsSubmittingReport(true);
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/seller-orders/${reportingOrder.id}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: reportReason, note: reportNote }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_reportSuccessTitle'), data.message, 'success');
        setReportingOrder(null);
        setReportNote('');
        loadMarketplaceOrders();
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
    if (!ratingOrder) return;
    setIsSubmittingRating(true);
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/seller-orders/${ratingOrder.id}/rate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ stars: ratingStars, comment: ratingComment }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_rateSuccessTitle'), data.message, 'success');
        setRatingOrder(null);
        setRatingComment('');
        loadMarketplaceOrders();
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
    if (!disputeOrder) return;
    setIsSubmittingDispute(true);
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/seller-orders/${disputeOrder.id}/dispute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: disputeReason, detail: disputeDetail }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_disputeSuccessTitle'), data.message, 'success');
        setDisputeOrder(null);
        setDisputeDetail('');
        loadMarketplaceOrders();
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
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    try {
      const res = await fetch(`/api/orders/${orderId}/confirm-received`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('sfViewsExt.vault_confirmSuccessTitle'), data.message || t('sfViewsExt.vault_confirmSuccessDesc'), 'success');
        loadAll();
      } else {
        onShowToast(t('sfViewsExt.common_notice'), data.message || t('sfViewsExt.vault_confirmFailDesc'), 'error');
      }
    } catch {
      onShowToast(t('sfViewsExt.common_error'), t('sfViewsExt.common_serverError'), 'error');
    }
  };

  useEffect(() => {
    if (isOpen) {
      const u = dataService.getCurrentUser();
      if (u?.email && !lookupEmail) {
        setLookupEmail(u.email);
      }
      dataService.refreshCurrentUserBalance().then(() => loadAll());
      loadAll();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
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
    }
  }, [isOpen, lookupEmail]);

  useModalEscape(isOpen, onClose);
  useModalEscape(Boolean(isOpen && reportingOrder), () => setReportingOrder(null));
  useModalEscape(Boolean(isOpen && ratingOrder), () => setRatingOrder(null));
  useModalEscape(Boolean(isOpen && disputeOrder), () => setDisputeOrder(null));

  if (!isOpen || typeof document === 'undefined') return null;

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

  const handleCopy = (code: string) => {
    navigator.clipboard.writeText(code);
    marketingService.recordRealCopy(t('sfViewsExt.vault_receivedCodeRecord'), '', 1);
    setCopied(code);
    onShowToast(t('sfViewsExt.vault_copiedCodeToast'), code, 'success');
    setTimeout(() => setCopied(null), 2000);
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-start justify-center p-0 sm:p-4 sm:pt-[180px] bg-black/80 backdrop-blur-md overflow-hidden animate-fade-in"
    >
      <div
        className="relative w-full max-w-2xl bg-card border-t sm:border border-border/90 rounded-t-[28px] sm:rounded-3xl overflow-hidden shadow-2xl animate-scale-in flex flex-col max-h-[88dvh] sm:max-h-[calc(100vh-192px)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header - Fixed at top */}
        <div className="p-3.5 sm:p-5 border-b border-border/70 bg-card/95 backdrop-blur-md shrink-0 sticky top-0 z-20">
          {/* Mobile Sheet Indicator */}
          <div className="w-12 h-1.5 bg-slate-600/60 rounded-full mx-auto mb-2 sm:hidden shrink-0" />

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="p-2 sm:p-2.5 rounded-2xl bg-gradient-to-br from-primary/30 to-accent/20 text-primary-light border border-primary/30 shrink-0">
                <Package className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-heading font-bold text-base sm:text-lg text-foreground truncate">
                  {t('sfViewsExt.vault_modalTitle')}
                </h3>
                <p className="text-xs text-muted-foreground truncate">
                  {t('sfViewsExt.vault_modalSubtitle')}
                </p>
              </div>
            </div>
            {/* High-visibility Close Button */}
            <button
              onClick={onClose}
              className="p-2 sm:p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 hover:border-slate-600 shadow-md cursor-pointer transition-all active:scale-90 flex items-center justify-center shrink-0"
              aria-label={t('sfViewsExt.common_close')}
              title={t('sfViewsExt.common_close')}
            >
              <X className="w-5 h-5 text-white" />
            </button>
          </div>
        </div>

        {/* Tab Switcher - Single row on both Desktop and Mobile 390px (§2.1) */}
        <div className="p-3 sm:p-4 pb-0 flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none shrink-0">
          <button
            onClick={() => setTab('giveaways')}
            className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              tab === 'giveaways'
                ? 'bg-accent text-white shadow-sm'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <Gift className="w-3.5 h-3.5" />
            <span>{t('sfViewsExt.vault_tabGiveaways', { count: displayClaimedList.length })}</span>
          </button>

          <button
            onClick={() => {
              setTab('orders');
              dataService.refreshCurrentUserBalance().then(() => loadAll());
            }}
            className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              tab === 'orders'
                ? 'bg-secondary text-white shadow-sm'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{t('sfViewsExt.vault_tabOrders', { count: displayOrdersList.length })}</span>
          </button>

          <button
            onClick={() => {
              setTab('marketplace');
              loadMarketplaceOrders();
            }}
            className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              tab === 'marketplace'
                ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <Store className="w-3.5 h-3.5 text-purple-200" />
            <span>{t('sfViewsExt.vault_tabMarketplace', { count: marketplaceOrders.length })}</span>
          </button>

          <button
            onClick={() => {
              setTab('billing');
              loadBillingSubscriptions();
            }}
            className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              tab === 'billing'
                ? 'bg-[#ee4d2d] text-white shadow-md'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>{t('buyerBilling.tabTitle')} ({billingSubs.length})</span>
          </button>

          <button
            onClick={() => setTab('missions')}
            className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              tab === 'missions'
                ? 'bg-gradient-to-r from-amber-500 to-emerald-600 text-white shadow-md'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <Target className="w-3.5 h-3.5 text-amber-300" />
            <span>{t('sfViewsExt.vault_tabMissions', { count: missionRewardsList.length })}</span>
          </button>

          <button
            onClick={() => setTab('privates')}
            className={`shrink-0 flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              tab === 'privates'
                ? 'bg-primary text-white shadow-glow-primary'
                : 'bg-muted/60 text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>{t('sfViewsExt.vault_tabPrivates', { count: privateCodesList.length })}</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {tab === 'giveaways' && (
            displayClaimedList.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                <Gift className="w-10 h-10 mx-auto mb-2 opacity-30" />
                <p className="text-xs">{t('sfViewsExt.vault_gwEmptyTitle')}</p>
                <p className="text-[11px] text-muted-foreground/70 mt-1">{t('sfViewsExt.vault_gwEmptyDesc')}</p>
              </div>
            ) : (
              displayClaimedList.map((item) => (
                <div
                  key={item.id}
                  className="p-4 rounded-2xl bg-muted/40 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-border-hover transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <h4 className="font-heading font-bold text-sm text-foreground truncate">
                      {item.game_name}
                    </h4>
                    <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                      🎁 {item.rewards}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-primary-light font-mono">
                      <Clock className="w-3.5 h-3.5 shrink-0 text-accent" />
                      <span>{t('sfViewsExt.vault_claimedAtLabel')} <strong className="text-foreground">{formatFullDateTime(item.claimed_at, language)}</strong></span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-3 py-1.5 rounded-xl bg-card border border-border font-mono font-bold text-primary-light text-xs shadow-inner">
                      {item.code_value}
                    </span>
                    <button
                      onClick={() => handleCopy(item.code_value)}
                      className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                    >
                      {copied === item.code_value ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>{t('sfViewsExt.common_copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{t('sfViewsExt.common_copy')}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))
            )
          )}

          {/* Purchased Tab (0s instant auto-delivered codes) */}
          {tab === 'orders' && (
            displayOrdersList.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground space-y-3">
                <ShoppingBag className="w-10 h-10 mx-auto opacity-30 text-orange-400" />
                <div>
                  <p className="text-xs font-medium text-foreground/80">{t('receivedCodesOrders.emptyTitle')}</p>
                  <p className="text-[11px] text-muted-foreground/75 mt-1 max-w-md mx-auto">
                    {t('receivedCodesOrders.emptyDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('marketplace')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-muted hover:bg-muted/80 border border-border text-xs font-bold text-foreground transition cursor-pointer"
                >
                  <Store className="w-3.5 h-3.5 text-purple-400" />
                  <span>{t('receivedCodesOrders.viewMarketplaceBtn')}</span>
                </button>
              </div>
            ) : (
              displayOrdersList.map((order) => (
                <div
                  key={order.id}
                  className="p-4 rounded-2xl bg-muted/40 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-border-hover transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-orange-500/15 text-orange-400 border border-orange-500/30">
                        {t('receivedCodesOrders.instantBadge')}
                      </span>
                      <h4 className="font-heading font-bold text-sm text-foreground truncate">
                        {order.product_title || order.game_name}
                      </h4>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
                      <span>
                        {t('receivedCodesOrders.priceLabel')}{' '}
                        <strong className="text-amber-500">{formatCore(order.amount || 0, language)}</strong>
                      </span>
                      <span>•</span>
                      <span>
                        {t('receivedCodesOrders.purchaseTime')}{' '}
                        <strong className="text-foreground">{formatFullDateTime(order.created_at, language)}</strong>
                      </span>
                    </div>
                  </div>
                  {order.code_content && (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-3 py-1.5 rounded-xl bg-card border border-border font-mono font-bold text-primary-light text-xs shadow-inner select-all">
                        {order.code_content}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(order.code_content)}
                        className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                      >
                        {copied === order.code_content ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{t('receivedCodesOrders.copied')}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>{t('receivedCodesOrders.copyCode')}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )
          )}

          {/* Marketplace Tab (§6.3: Buyer code vault & 1-tap error reporting) */}
          {tab === 'marketplace' && (
            marketplaceOrders.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                <Store className="w-10 h-10 mx-auto mb-2 opacity-30 text-purple-400" />
                <p className="text-xs">{t('sfViewsExt.vault_mktEmptyTitle')}</p>
                <p className="text-[11px] text-muted-foreground/70 mt-1">{t('sfViewsExt.vault_mktEmptyDesc')}</p>
              </div>
            ) : (
              marketplaceOrders.map((mOrder) => (
                <div
                  key={mOrder.id}
                  className="p-4 rounded-2xl bg-card border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-purple-500/40 transition-colors shadow-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/20">
                        {mOrder.seller_name || t('sfViewsExt.vault_shopFallback')}
                      </span>
                      <h4 className="font-heading font-bold text-sm text-foreground truncate">
                        {mOrder.product_name}
                      </h4>
                    </div>

                    <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
                      <span>{t('sfViewsExt.vault_priceLabel')} <strong className="text-amber-500">{formatCore(Number(mOrder.price_core || 0), language)}</strong></span>
                      <span>•</span>
                      <span>{t('sfViewsExt.vault_orderCodeLabel')} <strong className="font-mono text-foreground">{mOrder.order_code}</strong></span>
                      <span>•</span>
                      <span>{formatRelativeDate(mOrder.created_at, language)}</span>
                    </div>

                    {/* Display submitted shop review (§A) */}
                    {mOrder.rating_stars ? (
                      <div className="mt-2 flex items-center gap-2 text-xs flex-wrap">
                        <span className="flex items-center text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 mr-1" />
                          {t('sfViewsExt.vault_starsCount', { stars: mOrder.rating_stars })}
                        </span>
                        {mOrder.rating_status === 'PENDING' && (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
                            {t('sfViewsExt.vault_ratingPending')}
                          </span>
                        )}
                        {mOrder.rating_status === 'APPROVED' && (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                            {t('sfViewsExt.vault_ratingApproved')}
                          </span>
                        )}
                        {mOrder.rating_status === 'REJECTED' && (
                          <span className="text-[10px] px-2 py-0.5 rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium" title={mOrder.rating_reject_reason}>
                            {t('sfViewsExt.vault_ratingRejected')} {mOrder.rating_reject_reason ? `(${mOrder.rating_reject_reason})` : ''}
                          </span>
                        )}
                        {mOrder.rating_comment && (
                          <span className="text-[11px] text-muted-foreground italic truncate max-w-xs">
                            "{mOrder.rating_comment}"
                          </span>
                        )}
                      </div>
                    ) : null}

                    {/* Display replacement code if exchanged by the shop */}
                    {mOrder.replacement_code && (
                      <div className="mt-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
                        <span className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider block mb-1">
                          {t('sfViewsExt.vault_replacementBanner')}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-emerald-400 select-all">
                            {mOrder.replacement_code}
                          </span>
                          <button
                            onClick={() => handleCopy(mOrder.replacement_code)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black text-[11px] font-bold hover:bg-emerald-400 transition-colors"
                          >
                            {t('sfViewsExt.vault_copyReplacementBtn')}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Dispute / claim resolution status (§B) */}
                    {mOrder.status === 'DISPUTED' && (
                      <div className="mt-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs space-y-1">
                        <div className="text-amber-400 font-bold flex items-center justify-between gap-1.5">
                          <span className="flex items-center gap-1.5">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>{t('sfViewsExt.vault_disputedTitle')}</span>
                          </span>
                          {mOrder.dispute_id && (
                            <span className="text-[10px] font-mono text-amber-300/90 bg-amber-500/20 px-2 py-0.5 rounded-md">
                              {t('sfViewsExt.vault_disputeIdLabel', { id: mOrder.dispute_id })}
                            </span>
                          )}
                        </div>
                        <div className="text-muted-foreground text-[11px]">
                          {t('sfViewsExt.vault_reasonLabel')} <strong className="text-foreground">{
                            mOrder.dispute_reason === 'WRONG_CODE' ? t('sfViewsExt.vault_reasonWrongCode') :
                            mOrder.dispute_reason === 'USED_CODE' ? t('sfViewsExt.vault_reasonUsedCode') :
                            mOrder.dispute_reason === 'EXPIRED_CODE' ? t('sfViewsExt.vault_reasonExpiredCode') :
                            mOrder.dispute_reason === 'NOT_AS_DESCRIBED' ? t('sfViewsExt.vault_reasonNotAsDescribed') :
                            (mOrder.dispute_reason || mOrder.report_reason || t('sfViewsExt.vault_reasonDefault'))
                          }</strong>
                          {mOrder.dispute_detail && ` — "${mOrder.dispute_detail}"`}
                        </div>
                        {mOrder.dispute_seller_response && (
                          <div className="text-[11px] bg-card p-2 rounded-lg border border-border mt-1">
                            <span className="text-primary-light font-semibold block">{t('sfViewsExt.vault_sellerResponseLabel')}</span>
                            <span className="text-foreground">{mOrder.dispute_seller_response}</span>
                          </div>
                        )}
                        <div className="text-[10px] text-muted-foreground mt-0.5 italic">
                          {t('sfViewsExt.vault_escrowHoldNote')}
                        </div>
                      </div>
                    )}

                    {mOrder.status === 'REPORTED' && (
                      <div className="mt-2 text-[11px] text-destructive font-semibold flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>
                          {t('sfViewsExt.vault_reportedNote', {
                            reason: mOrder.report_reason === 'expired'
                              ? t('sfViewsExt.vault_reportReasonExpired')
                              : t('sfViewsExt.vault_reportReasonNotWorking'),
                          })}
                        </span>
                      </div>
                    )}

                    {mOrder.status === 'REFUNDED' && (
                      <div className="mt-2 p-2 rounded-xl bg-purple-500/10 border border-purple-500/20 text-[11px] text-purple-300 font-semibold flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-purple-400" />
                          <span>
                            {t('sfViewsExt.vault_refundedNote', { amount: formatCore(Number(mOrder.price_core || 0), language) })}{' '}
                            {mOrder.resolution_note || mOrder.dispute_resolution_note || ''}
                          </span>
                        </span>
                        {mOrder.dispute_id && (
                          <span className="text-[10px] font-mono text-purple-300/80 shrink-0">
                            {t('sfViewsExt.vault_disputeIdLabel', { id: mOrder.dispute_id })}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
                    {mOrder.digital_file_grant?.id && (
                      <button
                        type="button"
                        data-testid="buyer-r2-download-btn"
                        disabled={
                          signingGrantId === mOrder.digital_file_grant.id ||
                          Number(mOrder.digital_file_grant.remaining_downloads ?? 0) <= 0
                        }
                        onClick={() => handleSignR2Download(mOrder.digital_file_grant.id)}
                        className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
                        title={[
                          mOrder.digital_file_grant.file_name,
                          mOrder.digital_file_grant.version ? `v${mOrder.digital_file_grant.version}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{t('r2Releases.downloadBtn')}</span>
                        <span className="text-[10px] opacity-90">
                          ({t('r2Releases.downloadsLeft', {
                            left: Number(mOrder.digital_file_grant.remaining_downloads ?? 0),
                            max: Number(mOrder.digital_file_grant.max_downloads ?? 5),
                          })})
                        </span>
                      </button>
                    )}
                    <span className="px-3 py-1.5 rounded-xl bg-muted/80 border border-border font-mono font-bold text-primary-light text-xs shadow-inner select-all">
                      {mOrder.delivered_code}
                    </span>
                    <button
                      onClick={() => handleCopy(mOrder.delivered_code)}
                      className="px-2.5 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                      title={t('sfViewsExt.vault_copyCodeTitle')}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copied === mOrder.delivered_code ? t('sfViewsExt.common_copied') : t('sfViewsExt.common_copyShort')}</span>
                    </button>

                    {/* Rate Shop button (§A) */}
                    {(mOrder.status === 'PAID' || mOrder.status === 'COMPLETED' || mOrder.status === 'DELIVERED') && !mOrder.rating_stars && (
                      <button
                        onClick={() => {
                          setRatingOrder(mOrder);
                          setRatingStars(5);
                          setRatingComment('');
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                        title={t('sfViewsExt.vault_rateBtnTitle')}
                      >
                        <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                        <span>{t('sfViewsExt.vault_rateBtn')}</span>
                      </button>
                    )}

                    {/* Confirm Delivery button (168h escrow release) */}
                    {(mOrder.status === 'PAID' || mOrder.status === 'DELIVERED') && (
                      <button
                        onClick={() => handleConfirmReceived(mOrder.id)}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-sm"
                        title={t('sfViewsExt.vault_confirmBtnTitle')}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{t('sfViewsExt.vault_confirmBtn')}</span>
                      </button>
                    )}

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
                        className="px-2.5 py-1.5 rounded-xl bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30 text-[#ee4d2d] dark:text-orange-300 text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                        title={t('messaging.chatWithShopBtn')}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>{t('messaging.chatWithShopBtn')}</span>
                      </button>

                      {/* Auto-Dispute button during escrow hold period (§B) */}
                    {(mOrder.status === 'PAID' || mOrder.status === 'DELIVERED' || mOrder.status === 'REPORTED') && !mOrder.dispute_id && (
                      <button
                        onClick={() => {
                          setDisputeOrder(mOrder);
                          setDisputeReason('WRONG_CODE');
                          setDisputeDetail('');
                        }}
                        className="px-2.5 py-1.5 rounded-xl bg-destructive/10 hover:bg-destructive/20 border border-destructive/20 text-destructive text-xs font-bold transition-all cursor-pointer flex items-center gap-1"
                        title={t('sfViewsExt.vault_disputeBtnTitle')}
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>{t('sfViewsExt.vault_disputeBtn')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))
            )
          )}

          {tab === 'missions' && (
            <div className="space-y-3">
              {!currentUser ? (
                <div className="py-12 text-center text-muted-foreground p-6 rounded-2xl bg-muted/20 border border-border/80">
                  <Target className="w-10 h-10 mx-auto mb-2 opacity-40 text-amber-400" />
                  <p className="text-sm font-bold text-foreground">{t('sfViewsExt.vault_notLoggedInTitle')}</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                    {t('sfViewsExt.vault_missionsLoginDesc')}
                  </p>
                  {onOpenAuth && (
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="mt-4 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all shadow-glow-primary cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <span>{t('sfViewsExt.vault_loginNowBtn')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : missionRewardsList.length === 0 ? (
                <div className="py-12 text-center text-muted-foreground p-6 rounded-2xl bg-muted/20 border border-border/80">
                  <Award className="w-10 h-10 mx-auto mb-2 opacity-40 text-amber-400" />
                  <p className="text-sm font-bold text-foreground">{t('sfViewsExt.vault_missionsEmptyTitle')}</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                    {t('sfViewsExt.vault_missionsEmptyDesc')}
                  </p>
                  {onNavigateToMissions && (
                    <button
                      type="button"
                      onClick={onNavigateToMissions}
                      className="mt-4 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-600 hover:opacity-95 text-white text-xs font-bold transition-all shadow-md cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Target className="w-3.5 h-3.5" />
                      <span>{t('sfViewsExt.vault_exploreMissionsBtn')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                missionRewardsList.map((item: any) => {
                  const isCode = item.reward_type === 'CODE' || (item.reward_delivered && !String(item.reward_delivered).startsWith('+'));
                  const displayReward = item.reward_delivered || (item.reward_value ? formatCurrency(Number(item.reward_value)) : t('sfViewsExt.vault_missionRewardFallback'));
                  const approvalTime = item.reviewed_at || item.updated_at || item.created_at;
                  const reviewerLabel = item.reviewed_by === 'AI' || item.reviewed_by === 'AI_ASSISTANT'
                    ? t('sfViewsExt.vault_reviewerAi')
                    : (item.reviewed_by || t('sfViewsExt.vault_reviewerAdmin'));

                  return (
                    <div
                      key={item.id}
                      className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-card to-emerald-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md hover:border-amber-500/50 transition-all"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-gradient-to-r from-amber-500/20 to-emerald-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                            {t('sfViewsExt.vault_missionCompletedBadge')}
                          </span>
                          <h4 className="font-heading font-bold text-sm text-foreground truncate">
                            {item.mission_title || t('sfViewsExt.vault_communityMissionFallback')}
                          </h4>
                        </div>

                        <p className="text-xs text-primary-light font-medium mt-1">
                          🎁 {isCode ? t('sfViewsExt.vault_missionCodeReceivedLabel') : t('sfViewsExt.vault_missionWalletBonusLabel')}: <strong className="text-emerald-400 font-bold">{displayReward}</strong>
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px] text-muted-foreground font-mono">
                          {approvalTime && (
                            <span className="flex items-center gap-1 text-emerald-400">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('sfViewsExt.vault_approvedAtLabel')} <strong className="text-foreground">{formatFullDateTime(approvalTime, language)}</strong></span>
                            </span>
                          )}
                          <span>{t('sfViewsExt.vault_approvedByLabel')} <strong className="text-foreground">{reviewerLabel}</strong></span>
                        </div>
                      </div>

                      {isCode && item.reward_delivered && (
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-3.5 py-1.5 rounded-xl bg-card border border-amber-500/50 font-mono font-bold text-amber-300 text-xs shadow-inner select-all">
                            {item.reward_delivered}
                          </span>
                          <button
                            onClick={() => handleCopy(item.reward_delivered)}
                            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-600 hover:opacity-95 text-white text-xs font-bold transition-all cursor-pointer shadow-md flex items-center gap-1"
                          >
                            {copied === item.reward_delivered ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>{t('sfViewsExt.common_copied')}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>{t('sfViewsExt.common_copy')}</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'privates' && (
            <div className="space-y-4">
              {/* Email Lookup Box */}
              <form onSubmit={handleLookup} className="p-3.5 rounded-2xl bg-muted/40 border border-border space-y-2">
                <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-primary-light" />
                  <span>{t('sfViewsExt.vault_vipLookupLabel')}</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="email"
                    required
                    value={lookupEmail}
                    onChange={(e) => setLookupEmail(e.target.value)}
                    placeholder={t('sfViewsExt.vault_vipLookupPlaceholder')}
                    className="flex-1 px-3 py-2 rounded-xl bg-card border border-border text-foreground text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-glow-primary shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{t('sfViewsExt.vault_vipCheckBtn')}</span>
                  </button>
                </div>
              </form>

              {privateCodesList.length === 0 ? (
                <div className="py-10 text-center text-muted-foreground">
                  <Sparkles className="w-10 h-10 mx-auto mb-2 opacity-30 text-amber-400" />
                  <p className="text-xs">
                    {lookupEmail ? t('sfViewsExt.vault_vipEmptyForEmail', { email: lookupEmail }) : t('sfViewsExt.vault_vipEmptyPrompt')}
                  </p>
                  <p className="text-[11px] text-muted-foreground/70 mt-1">
                    {t('sfViewsExt.vault_vipEmptyHint')}
                  </p>
                </div>
              ) : (
                privateCodesList.map((priv: any) => {
                  const receiveTime = priv.createdAt || priv.created_at || priv.issuedAt || priv.issued_at;
                  return (
                    <div
                      key={priv.id}
                      className="p-4 rounded-2xl bg-gradient-to-r from-primary/10 via-card to-accent/10 border border-primary/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30">
                            {t('sfViewsExt.vault_vipBadge')}
                          </span>
                          <h4 className="font-heading font-bold text-sm text-foreground truncate">
                            {priv.title || t('sfViewsExt.vault_vipTitleFallback')}
                          </h4>
                        </div>
                        <p className="text-xs text-primary-light font-medium mt-1">
                          🎁 {priv.rewards}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px] text-muted-foreground font-mono">
                          {receiveTime && (
                            <span className="flex items-center gap-1 text-amber-300">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('sfViewsExt.vault_issuedAtLabel')} <strong className="text-foreground">{formatFullDateTime(receiveTime, language)}</strong></span>
                            </span>
                          )}
                          <span>{t('sfViewsExt.vault_forEmailLabel', { email: priv.memberEmail })}</span>
                          <span>{t('sfViewsExt.vault_expiresLabel', { expiry: priv.expiresAt || t('sfViewsExt.vault_unlimitedExpiry') })}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="px-3.5 py-1.5 rounded-xl bg-card border border-primary/50 font-mono font-bold text-amber-300 text-xs shadow-inner">
                          {priv.codeValue}
                        </span>
                        <button
                          onClick={() => handleCopy(priv.codeValue)}
                          className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all cursor-pointer shadow-glow-primary flex items-center gap-1"
                        >
                          {copied === priv.codeValue ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>{t('sfViewsExt.common_copied')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>{t('sfViewsExt.common_copy')}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'billing' && (
            <div className="space-y-3">
              {loadingBillingSubs && billingSubs.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground">{t('common.loading')}</div>
              ) : billingSubs.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground border border-dashed border-border rounded-2xl">
                  {t('buyerBilling.emptyList')}
                </div>
              ) : (
                billingSubs.map((sub) => {
                  const cyc = sub.current_cycle;
                  const isPaid = cyc?.status === 'PAID';
                  const isOverdue = sub.status === 'OVERDUE_CUT_REQUIRED' || sub.status === 'SHOP_CONFIRMED_CUT' || cyc?.status === 'OVERDUE';
                  return (
                    <div key={sub.id} className="p-4 rounded-2xl bg-background/70 border border-border space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-foreground truncate">{sub.product_name || sub.product_id}</div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {sub.seller_name || t('sfViewsExt.vault_shopLabelShort')} ·{' '}
                            {formatCore(Number(sub.unit_price_core || 0), language)}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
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
                        <div className="p-3 rounded-xl bg-muted/40 border border-border/70 flex flex-col sm:flex-row gap-3 items-center justify-between">
                          {cyc.qr_url && !isPaid && (
                            <img
                              src={cyc.qr_url}
                              alt={cyc.invoice_memo_code}
                              className="w-28 h-28 rounded-xl bg-white p-1 border border-border shrink-0"
                            />
                          )}
                          <div className="flex-1 min-w-0 space-y-1.5 text-xs w-full">
                            <div className="font-bold text-foreground">
                              {t('buyerBilling.cycleAmount', {
                                no: cyc.cycle_no,
                                amount: formatCore(Number(cyc.amount_vnd || 0), language),
                              })}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {t('buyerBilling.dueAtLabel')}{' '}
                              <strong>
                                {cyc.due_at
                                  ? new Date(cyc.due_at).toLocaleString(getStorefrontLocaleTag(language))
                                  : '—'}
                              </strong>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] text-muted-foreground">{t('buyerBilling.memoCodeLabel')}</span>
                              <code className="px-2 py-0.5 rounded bg-background border border-border font-mono font-bold text-[#ee4d2d] text-[11px]">
                                {cyc.invoice_memo_code}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopy(cyc.invoice_memo_code)}
                                className="p-1 rounded border border-border hover:bg-muted cursor-pointer"
                                title={t('messaging.copyMessage')}
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                            </div>
                            {!isPaid ? (
                              <button
                                type="button"
                                disabled={verifyingCycleId === cyc.id}
                                onClick={() => handleVerifyBillingCycle(cyc.id)}
                                className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3 h-3 ${verifyingCycleId === cyc.id ? 'animate-spin' : ''}`} />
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
                                className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-[11px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                <CalendarClock className="w-3 h-3 text-[#ee4d2d]" />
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
          )}
        </div>

        {/* 1-Tap Code Error Report Modal (§6.3) */}
        {reportingOrder && (
          <div className="absolute inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4 animate-scale-in">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-destructive flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" /> {t('sfViewsExt.vault_reportModalTitle')}
                </h4>
                <button onClick={() => setReportingOrder(null)} className="p-1 rounded hover:bg-muted text-muted-foreground">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs bg-muted/60 p-3 rounded-xl space-y-1">
                <div>{t('sfViewsExt.vault_packageLabel')} <strong>{reportingOrder.product_name}</strong></div>
                <div>{t('sfViewsExt.vault_shopPrefixLabel')} <strong>{reportingOrder.seller_name}</strong></div>
                <div className="font-mono text-muted-foreground text-[11px]">{t('sfViewsExt.vault_codePrefixLabel', { code: reportingOrder.delivered_code })}</div>
              </div>

              <form onSubmit={handleReportMarketplaceOrder} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">{t('sfViewsExt.vault_reportReasonLabel')}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setReportReason('not_working')}
                      className={`p-2.5 rounded-xl border text-center font-bold transition-all ${
                        reportReason === 'not_working'
                          ? 'bg-destructive/10 border-destructive text-destructive'
                          : 'border-border bg-background text-muted-foreground'
                      }`}
                    >
                      {t('sfViewsExt.vault_reportOptNotWorking')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportReason('expired')}
                      className={`p-2.5 rounded-xl border text-center font-bold transition-all ${
                        reportReason === 'expired'
                          ? 'bg-destructive/10 border-destructive text-destructive'
                          : 'border-border bg-background text-muted-foreground'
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
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setReportingOrder(null)}
                    className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted font-semibold"
                  >
                    {t('sfViewsExt.common_cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingReport}
                    className="px-4 py-1.5 rounded-xl bg-destructive text-white font-bold shadow-sm disabled:opacity-50"
                  >
                    {isSubmittingReport ? t('sfViewsExt.common_sending') : t('sfViewsExt.vault_submitReportBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Shop Rating Modal (§A) */}
        {ratingOrder && (
          <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card border border-border rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4 animate-scale-in">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-amber-400 flex items-center gap-1.5">
                  <Star className="w-4 h-4 fill-amber-400 text-amber-400" /> {t('sfViewsExt.vault_rateModalTitle')}
                </h4>
                <button onClick={() => setRatingOrder(null)} className="p-1 rounded hover:bg-muted text-muted-foreground">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs bg-muted/60 p-3 rounded-xl space-y-1">
                <div>{t('sfViewsExt.vault_shopPrefixLabel')} <strong>{ratingOrder.seller_name}</strong></div>
                <div>{t('sfViewsExt.vault_packageLabel')} <strong>{ratingOrder.product_name}</strong></div>
                <div className="font-mono text-muted-foreground text-[11px]">{t('sfViewsExt.vault_orderPrefixLabel')} {ratingOrder.order_code}</div>
              </div>

              <form onSubmit={handleRateMarketplaceOrder} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-semibold mb-1.5">{t('sfViewsExt.vault_satisfactionLabel')}</label>
                  <div className="flex items-center justify-center gap-2 p-3 bg-muted/30 rounded-xl border border-border/80">
                    {[1, 2, 3, 4, 5].map((starVal) => (
                      <button
                        type="button"
                        key={starVal}
                        onClick={() => setRatingStars(starVal)}
                        className="p-1 hover:scale-125 transition-transform"
                      >
                        <Star
                          className={`w-7 h-7 ${
                            starVal <= ratingStars
                              ? 'text-amber-400 fill-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                              : 'text-muted-foreground/30 hover:text-amber-300'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <div className="text-center font-bold text-amber-400 text-xs mt-1">
                    {ratingStars === 5 ? t('sfViewsExt.vault_rate5') :
                     ratingStars === 4 ? t('sfViewsExt.vault_rate4') :
                     ratingStars === 3 ? t('sfViewsExt.vault_rate3') :
                     ratingStars === 2 ? t('sfViewsExt.vault_rate2') :
                     t('sfViewsExt.vault_rate1')}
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
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-amber-400 text-xs resize-none"
                  />
                  <div className="text-[10px] text-muted-foreground text-right mt-0.5">
                    {t('sfViewsExt.vault_charCounter', { count: ratingComment.length })}
                  </div>
                </div>

                <div className="text-[10px] text-muted-foreground bg-muted/30 p-2 rounded-lg">
                  {t('sfViewsExt.vault_ratingModerationNote')}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRatingOrder(null)}
                    className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted font-semibold"
                  >
                    {t('sfViewsExt.common_cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingRating}
                    className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-black font-bold shadow-sm disabled:opacity-50 transition-colors"
                  >
                    {isSubmittingRating ? t('sfViewsExt.common_sending') : t('sfViewsExt.vault_submitRateBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Submit Auto-Dispute Modal (§B) */}
        {disputeOrder && (
          <div className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card border border-destructive/30 rounded-2xl w-full max-w-sm p-5 shadow-2xl space-y-4 animate-scale-in">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-destructive flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" /> {t('sfViewsExt.vault_disputeModalTitle')}
                </h4>
                <button onClick={() => setDisputeOrder(null)} className="p-1 rounded hover:bg-muted text-muted-foreground">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs bg-muted/60 p-3 rounded-xl space-y-1">
                <div>{t('sfViewsExt.vault_shopPrefixLabel')} <strong>{disputeOrder.seller_name}</strong></div>
                <div>{t('sfViewsExt.vault_packageLabel')} <strong>{disputeOrder.product_name}</strong></div>
                <div className="font-mono text-muted-foreground text-[11px]">{t('sfViewsExt.vault_orderPrefixLabel')} {disputeOrder.order_code}</div>
              </div>

              <div className="text-[11px] bg-destructive/10 border border-destructive/20 text-destructive p-2.5 rounded-xl leading-relaxed">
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
                        className={`p-2 rounded-xl border text-center font-bold text-[11px] transition-all ${
                          disputeReason === opt.id
                            ? 'bg-destructive/15 border-destructive text-destructive shadow-sm'
                            : 'border-border bg-background text-muted-foreground hover:border-border/80'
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
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-destructive text-xs resize-none"
                  />
                  <div className="text-[10px] text-muted-foreground text-right mt-0.5">
                    {t('sfViewsExt.vault_charCounter', { count: disputeDetail.length })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDisputeOrder(null)}
                    className="px-3 py-1.5 rounded-xl border border-border hover:bg-muted font-semibold"
                  >
                    {t('sfViewsExt.common_cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingDispute}
                    className="px-4 py-1.5 rounded-xl bg-destructive hover:opacity-95 text-white font-bold shadow-sm disabled:opacity-50 transition-opacity"
                  >
                    {isSubmittingDispute ? t('sfViewsExt.common_sending') : t('sfViewsExt.vault_submitDisputeBtn')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
