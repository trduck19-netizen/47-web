import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { getClientTrustTier } from '../../utils/trustTier';
import { appConfirm } from '../../utils/appDialog';
import {
  Store,
  Package,
  KeyRound,
  ShoppingBag,
  Settings,
  AlertCircle,
  Plus,
  RefreshCw,
  Search,
  CheckCircle2,
  Clock,
  Shield,
  ShieldAlert,
  ArrowRight,
  Eye,
  EyeOff,
  Copy,
  Trash2,
  Edit2,
  Users,
  Coins,
  Send,
  Sliders,
  Sparkles,
  X,
  AlertTriangle,
  PauseCircle,
  PlayCircle,
  Code2,
  Key,
  Terminal,
  ExternalLink,
  Check,
  Share2,
  QrCode,
  Palette,
  Star,
  Truck,
  Ticket,
  Link2,
  Zap,
  ChevronDown,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { getActiveBrandIdentity, mapPlatformWalletErrorCode } from '../../utils/brandRuntime';
import { formatCore, formatCurrencyVND, stripAccents, hasVietnameseDiacritics } from '../../utils/textUtils';
import { getStorefrontLocaleTag, getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import { resolveProductCoverImage, PHYSICAL_DEFAULT_IMAGE_URL } from '../../utils/safeImageUrl';
import type { GameItem } from '../../types/game';
import { parseSafeJsonArray, resolveSellerProductStockCount } from '../../config/sellerIndustries';
import { SellerAffiliateManager, ResellSettingsModal } from './SellerAffiliateManager';
import { SellerSepayManager } from './SellerSepayManager';
import { SellerStorefrontStudio } from './SellerStorefrontStudio';
import { SellerProductEditorModal } from './SellerProductEditorModal';
import { SellerVouchersManager } from './SellerVouchersManager';
import { SellerApiKeyScopeToggles } from './SellerApiKeyScopeToggles';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';
const SellerSponsoredManager = lazyWithRetry(() => import('./SellerSponsoredManager'));
const SellerDigitalBundlesPanel = lazyWithRetry(() =>
  import('./SellerDigitalBundlesPanel').then((m) => ({ default: m.SellerDigitalBundlesPanel }))
);
const SellerBountyProposalsPanel = lazyWithRetry(() =>
  import('./SellerBountyProposalsPanel').then((m) => ({ default: m.SellerBountyProposalsPanel }))
);
const LazyUserAiApprovalsCard = lazyWithRetry(() =>
  import('../shared/UserAiApprovalsCard').then((m) => ({ default: m.UserAiApprovalsCard }))
);
import type { SellerPortalConfigData, SellerPortalTabId, SellerSubRole } from './sellerPortalTheme';
import type { SellerSepayTopbarSummary } from './SellerPortalTopbar';

const SellerMessagesTab = lazyWithRetry(() => import('./SellerMessagesTab'));
const SellerDailyBillingManager = lazyWithRetry(() => import('./SellerDailyBillingManager'));
const SellerTelegramBotManager = lazyWithRetry(() =>
  import('./SellerTelegramBotManager').then((m) => ({ default: m.SellerTelegramBotManager }))
);
const SellerDealHunterManager = lazyWithRetry(() =>
  import('./SellerDealHunterManager').then((m) => ({ default: m.SellerDealHunterManager }))
);
const SellerPromoExtensionPanel = lazyWithRetry(() => import('./SellerPromoExtensionPanel'));
const SellerRemoteMcpCard = lazyWithRetry(() => import('./SellerRemoteMcpCard'));
const SellerEventWebhookCard = lazyWithRetry(() => import('./SellerEventWebhookCard'));
const ZeroResultDemandCard = lazyWithRetry(() => import('../shared/ZeroResultDemandCard'));
const SellerSaasProCard = lazyWithRetry(() => import('./SellerSaasProCard'));

function generateUniqueDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(2);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `seller-pc-${hex}`;
    }
  } catch {
    // fallback below
  }
  return `seller-pc-${(Date.now() % 65536).toString(16).padStart(4, '0')}`;
}

function sanitizeDeviceIdInput(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .slice(0, 40);
  return cleaned || 'seller-pc-1';
}

export interface SellerPortalContextSnapshot {
  loading: boolean;
  hasSeller: boolean;
  seller: any;
  subRole: SellerSubRole;
  stats: any;
  unresolvedDisputeCount: number;
  sepaySummary: SellerSepayTopbarSummary | null;
  portalConfig?: SellerPortalConfigData;
}

interface SellerCenterViewProps {
  currentUser: any;
  onOpenLogin: () => void;
  games: GameItem[];
  onNavigateHome: () => void;
  portalMode?: boolean;
  initialBootstrap?: SellerPortalContextSnapshot;
  controlledTab?: SellerPortalTabId;
  onControlledTabChange?: (tab: SellerPortalTabId) => void;
  onPortalContextChange?: (snapshot: SellerPortalContextSnapshot) => void;
  onUnreadMessagesChanged?: (count: number) => void;
}

export const SellerCenterView: React.FC<SellerCenterViewProps> = ({
  currentUser,
  onOpenLogin,
  games: _games,
  onNavigateHome: _onNavigateHome,
  portalMode = false,
  initialBootstrap,
  controlledTab,
  onControlledTabChange,
  onPortalContextChange,
  onUnreadMessagesChanged,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const localeTag = getStorefrontLocaleTag(language);
  const storeLangPrefix = getStorefrontLangPrefix(language);
  const localizeServerError = (rawError: unknown, fallbackKey: string) => {
    const msg = typeof rawError === 'string' ? rawError.trim() : '';
    if (!msg) return t(fallbackKey);
    if (hasVietnameseDiacritics(msg) && localeTag !== 'vi-VN') return t(fallbackKey);
    return msg;
  };
  const formatSellerAmount = (amount: number) =>
    platformWalletEnabled ? formatCore(amount, language) : formatCurrencyVND(amount, language);
  const currentUserId = currentUser?.id ? String(currentUser.id) : '';
  const [momoActive, setMomoActive] = useState<boolean>(false);
  const [cryptoActive, setCryptoActive] = useState<boolean>(false);
  const [alipayActive, setAlipayActive] = useState<boolean>(false);
  const [universalQrActive, setUniversalQrActive] = useState<boolean>(false);
  const [momoStatusChecked, setMomoStatusChecked] = useState<boolean>(false);
  const hasBootstrap = Boolean(initialBootstrap && !initialBootstrap.loading);
  const [loading, setLoading] = useState<boolean>(() => (hasBootstrap ? false : true));
  const [sellerData, setSellerData] = useState<any>(() => (hasBootstrap ? initialBootstrap?.seller || null : null));
  const [subRole, setSubRole] = useState<SellerSubRole>(() => (hasBootstrap ? initialBootstrap?.subRole || 'OWNER' : 'OWNER'));
  const [sepaySummary, setSepaySummary] = useState<SellerSepayTopbarSummary | null>(() =>
    hasBootstrap ? initialBootstrap?.sepaySummary || null : null
  );
  const [portalConfigState, setPortalConfigState] = useState<SellerPortalConfigData | undefined>(() =>
    hasBootstrap ? initialBootstrap?.portalConfig : undefined
  );
  const [stats, setStats] = useState<any>(() => (hasBootstrap ? initialBootstrap?.stats || null : null));
  const [holidayAdminGate, setHolidayAdminGate] = useState<any>(() =>
    hasBootstrap ? (initialBootstrap as any)?.holidayAdminGate || null : null
  );
  const [effectiveQuotas, setEffectiveQuotas] = useState<any>(() =>
    hasBootstrap ? (initialBootstrap as any)?.effective_quotas || null : null
  );
  const [lifecycle, setLifecycle] = useState<any>(() =>
    hasBootstrap ? (initialBootstrap as any)?.lifecycle || null : null
  );
  const [internalActiveTab, setInternalActiveTab] = useState<SellerPortalTabId>('dashboard');
  const activeTab: SellerPortalTabId = portalMode && controlledTab ? controlledTab : internalActiveTab;
  const setActiveTab = useCallback(
    (next: SellerPortalTabId) => {
      setInternalActiveTab(next);
      if (portalMode && onControlledTabChange) {
        onControlledTabChange(next);
      }
    },
    [portalMode, onControlledTabChange]
  );
  const [resellModalProduct, setResellModalProduct] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Disputes State (§B)
  const [disputes, setDisputes] = useState<any[]>([]);
  const [loadingDisputes, setLoadingDisputes] = useState<boolean>(false);
  const [disputeFilter, setDisputeFilter] = useState<string>('');
  const [unresolvedDisputeCount, setUnresolvedDisputeCount] = useState<number>(0);
  const [respondingDispute, setRespondingDispute] = useState<any>(null);
  const [disputeResponseMsg, setDisputeResponseMsg] = useState<string>('');
  const [disputeReplacementCode, setDisputeReplacementCode] = useState<string>('');
  const [isSubmittingDisputeResp, setIsSubmittingDisputeResp] = useState<boolean>(false);

  // Store Scam Risk Status, 1/24h Self-Refresh & Appeal (§6 Wave 2)
  const [sellerRiskSummary, setSellerRiskSummary] = useState<any>(null);
  const [loadingSellerRisk, setLoadingSellerRisk] = useState<boolean>(false);
  const [sellerRiskLoadError, setSellerRiskLoadError] = useState<string>('');
  const [refreshingSellerRisk, setRefreshingSellerRisk] = useState<boolean>(false);
  const [appealReason, setAppealReason] = useState<string>('');
  const [appealEvidenceUrl, setAppealEvidenceUrl] = useState<string>('');
  const [submittingAppeal, setSubmittingAppeal] = useState<boolean>(false);

  // Finance & Withdraw State (Phase 2)
  const [financeData, setFinanceData] = useState<any>(null);
  const [loadingFinance, setLoadingFinance] = useState<boolean>(false);
  const [sellerWithdrawals, setSellerWithdrawals] = useState<any[]>([]);
  const [showWithdrawModal, setShowWithdrawModal] = useState<boolean>(false);
  const [withdrawAmount, setWithdrawAmount] = useState<string>('');
  const [isSubmittingWithdraw, setIsSubmittingWithdraw] = useState<boolean>(false);

  // Products State
  const [products, setProducts] = useState<any[]>([]);
  const [loadingProducts, setLoadingProducts] = useState<boolean>(false);
  const [showAddProductModal, setShowAddProductModal] = useState<boolean>(false);
  const [editingProduct, setEditingProduct] = useState<any>(null);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [pendingDeleteProduct, setPendingDeleteProduct] = useState<any | null>(null);
  const [productSearch, setProductSearch] = useState<string>('');
  const [productStatusFilter, setProductStatusFilter] = useState<'ALL' | 'SELLING' | 'PAUSED' | 'OUT_OF_STOCK'>('ALL');
  const [productCollectionFilter, setProductCollectionFilter] = useState<string>('');

  // Order Shipping / Manual Service Fulfillment Modal State
  const [fulfillingOrder, setFulfillingOrder] = useState<any | null>(null);
  const [shipCarrier, setShipCarrier] = useState<string>('GHN');
  const [shipTrackingCode, setShipTrackingCode] = useState<string>('');
  const [shipFulfillmentNote, setShipFulfillmentNote] = useState<string>('');
  const [deliveredContentText, setDeliveredContentText] = useState<string>('');
  const [submittingFulfill, setSubmittingFulfill] = useState<boolean>(false);

  // Codes State
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [codes, setCodes] = useState<any[]>([]);
  const [loadingCodes, setLoadingCodes] = useState<boolean>(false);
  const [showAddCodesModal, setShowAddCodesModal] = useState<boolean>(false);
  const [isSubmittingAddCodes, setIsSubmittingAddCodes] = useState<boolean>(false);
  const [revealedCode, setRevealedCode] = useState<{ id: string; code: string } | null>(null);

  // Orders State
  const [orders, setOrders] = useState<any[]>([]);
  const [loadingOrders, setLoadingOrders] = useState<boolean>(false);
  const [orderFilter, setOrderFilter] = useState<string>('');
  const [resolvingOrder, setResolvingOrder] = useState<any>(null);
  const [resolveType, setResolveType] = useState<'REPLACE_CODE' | 'REFUND_CORE'>('REPLACE_CODE');
  const [resolveNote, setResolveNote] = useState<string>('');
  const [isSubmittingResolveOrder, setIsSubmittingResolveOrder] = useState<boolean>(false);

  // Subaccounts State
  const [subaccounts, setSubaccounts] = useState<any[]>([]);
  const [newSubEmail, setNewSubEmail] = useState<string>('');
  const [newSubRole, setNewSubRole] = useState<'VIEW_ORDERS' | 'MANAGE_STOCK'>('VIEW_ORDERS');

  // API Keys & Integrations State
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [loadingApiKeys, setLoadingApiKeys] = useState<boolean>(false);
  const [thirdPartyApps, setThirdPartyApps] = useState<any[]>([]);
  const [loadingApps, setLoadingApps] = useState<boolean>(false);
  const [showCreateKeyModal, setShowCreateKeyModal] = useState<boolean>(false);
  const [newKeyName, setNewKeyName] = useState<string>('');
  const [newKeyScope, setNewKeyScope] = useState<string>('READ_ONLY');
  const [newKeyMaxDevices, setNewKeyMaxDevices] = useState<number>(1);
  const [isCreatingKey, setIsCreatingKey] = useState<boolean>(false);
  const [generatedRawKeyData, setGeneratedRawKeyData] = useState<{ rawKey: string; name: string } | null>(null);
  const [sessionActiveRawKey, setSessionActiveRawKey] = useState<{ id?: string; rawKey: string; name: string } | null>(null);
  const [manualSessionKeyInput, setManualSessionKeyInput] = useState<string>('');
  const [mcpDeviceId, setMcpDeviceId] = useState<string>(() => generateUniqueDeviceId());
  const [connectMethodTab, setConnectMethodTab] = useState<'mcp' | 'rest' | 'prompt'>('mcp');
  const [isQuickCreatingMcp, setIsQuickCreatingMcp] = useState<boolean>(false);
  const [showAdvancedIntegrations, setShowAdvancedIntegrations] = useState<boolean>(false);
  const [showModalJsonPreview, setShowModalJsonPreview] = useState<boolean>(false);
  const [copiedRestSnippet, setCopiedRestSnippet] = useState<'curl' | 'fetch' | 'prompt' | null>(null);
  const [copiedKey, setCopiedKey] = useState<boolean>(false);
  const [copiedMcpConfig, setCopiedMcpConfig] = useState<boolean>(false);
  const [copiedModalMcp, setCopiedModalMcp] = useState<boolean>(false);
  const [isPingingSellerMcp, setIsPingingSellerMcp] = useState<boolean>(false);
  const [sellerPingStatus, setSellerPingStatus] = useState<{ ok: boolean; latencyMs?: number; error?: string } | null>(null);
  const [devicesModalKey, setDevicesModalKey] = useState<any | null>(null);
  const [keyDevices, setKeyDevices] = useState<any[]>([]);
  const [loadingKeyDevices, setLoadingKeyDevices] = useState<boolean>(false);
  const [editingMaxDevices, setEditingMaxDevices] = useState<number>(1);
  const [savingMaxDevices, setSavingMaxDevices] = useState<boolean>(false);
  const [copiedTrustBadge, setCopiedTrustBadge] = useState<'html' | 'md' | null>(null);

  // Registration Form State
  const [regName, setRegName] = useState<string>('');
  const [regSlug, setRegSlug] = useState<string>('');
  const [regPhone, setRegPhone] = useState<string>('');
  const [regBankName, setRegBankName] = useState<string>('');
  const [regBankAccount, setRegBankAccount] = useState<string>('');
  const [regBankAccountName] = useState<string>('');
  const [regDescription, setRegDescription] = useState<string>('');
  const [regSupportHours, setRegSupportHours] = useState<string>('08:00 - 22:00');
  const [regWarranty, setRegWarranty] = useState<string>('');
  const [regRefund, setRegRefund] = useState<string>('');
  const [regPaymentGuarantee, setRegPaymentGuarantee] = useState<string>('');
  const [isSubmittingReg, setIsSubmittingReg] = useState<boolean>(false);

  // Add Codes Input
  const [rawCodesText, setRawCodesText] = useState<string>('');
  const parsedCodesPreview = useMemo(() => {
    return rawCodesText
      .split(/[\r\n,]+/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0);
  }, [rawCodesText]);

  const getAuthToken = useCallback(() => {
    try {
      let tok =
        localStorage.getItem('pine_auth_token') ||
        sessionStorage.getItem('pine_auth_token') ||
        currentUser?.session_token ||
        '';
      if (!tok && typeof document !== 'undefined') {
        const m = document.cookie.match(/(?:^|;\s*)pine_auth_token=([^;]+)/);
        if (m) {
          try {
            tok = decodeURIComponent(m[1]);
          } catch {}
        }
      }
      return tok;
    } catch {
      return currentUser?.session_token || '';
    }
  }, [currentUser?.session_token]);

  const getHeaders = useCallback(() => {
    const token = getAuthToken();
    let activeSellerId = '';
    try {
      activeSellerId = sessionStorage.getItem('pine_active_seller_id') || '';
    } catch {}
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(activeSellerId ? { 'X-Seller-Id': activeSellerId } : {}),
    };
  }, [getAuthToken]);

  const fetchSellerRiskSummary = async () => {
    setLoadingSellerRisk(true);
    setSellerRiskLoadError('');
    try {
      const res = await fetch('/api/seller/scam-risk', { headers: getHeaders(), cache: 'no-store' });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setSellerRiskSummary(data);
      } else {
        setSellerRiskLoadError(data?.error || t('scamRisk.sellerRiskRefreshLoadError'));
      }
    } catch {
      setSellerRiskLoadError(t('scamRisk.sellerRiskRefreshLoadError'));
    } finally {
      setLoadingSellerRisk(false);
    }
  };

  const handleRefreshSellerRisk = async () => {
    setRefreshingSellerRisk(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/seller/scam-risk/refresh', {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || t('scamRisk.errorGeneric'));
        return;
      }
      setSellerRiskSummary(data);
      setSuccessMsg(
        t('scamRisk.sellerRiskRefreshSuccess', {
          tier: String(data.risk_tier || 'SAFE'),
          score: String(data.risk_score ?? 0),
        })
      );
    } catch {
      setErrorMsg(t('scamRisk.errorGeneric'));
    } finally {
      setRefreshingSellerRisk(false);
    }
  };

  const handleSubmitSellerAppeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (appealReason.trim().length < 10) {
      setErrorMsg(t('scamRisk.sellerRiskAppealReasonLabel'));
      return;
    }
    setSubmittingAppeal(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/seller/scam-risk/appeal', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          reason: appealReason.trim(),
          evidence_url: appealEvidenceUrl.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || t('scamRisk.errorGeneric'));
        return;
      }
      if (data.summary) setSellerRiskSummary(data.summary);
      setAppealReason('');
      setAppealEvidenceUrl('');
      setSuccessMsg(
        t('scamRisk.sellerRiskAppealSuccess', {
          deadline: data.sla_deadline_at ? new Date(data.sla_deadline_at).toLocaleString(localeTag) : 'SLA 3d',
        })
      );
    } catch {
      setErrorMsg(t('scamRisk.errorGeneric'));
    } finally {
      setSubmittingAppeal(false);
    }
  };

  // Fetch Seller Info
  const fetchSellerInfo = async (silent: boolean = false) => {
    if (!silent) {
      setLoading(true);
    }
    setErrorMsg('');
    try {
      const res = await fetch('/api/seller', { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data.success) {
        if (data.portal_config) {
          setPortalConfigState(data.portal_config);
        }
        if (data.holiday_admin_gate) {
          setHolidayAdminGate(data.holiday_admin_gate);
        }
        if (data.has_seller) {
          setSellerData(data.seller);
          const resolvedRole = (String(data.sub_role || 'OWNER').toUpperCase() as SellerSubRole) || 'OWNER';
          setSubRole(resolvedRole);
          setStats(data.stats);
          setSepaySummary(data.sepay_summary || null);
          setEffectiveQuotas(data.effective_quotas || null);
          setLifecycle(data.lifecycle || null);
          fetchDisputes();
          void fetchSellerRiskSummary();
        } else {
          setSellerData(null);
          setSubRole('OWNER');
          setSepaySummary(null);
          setEffectiveQuotas(null);
          setLifecycle(null);
        }
      } else {
        const isNoStore = res.status === 404 || stripAccents(String(data?.error || '')).includes('chua co gian hang');
        setErrorMsg(
          isNoStore
            ? t('sellerCenter.noStoreAccessError')
            : localizeServerError(data?.error, 'sellerCenter.loadStoreError')
        );
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  const fetchSellerInfoSilent = useCallback(() => {
    fetchSellerInfo(true);
  }, [currentUserId]);

  const bootstrappedRef = React.useRef<boolean>(hasBootstrap);

  useEffect(() => {
    if (!currentUserId) {
      setSellerData(null);
      setProducts([]);
      setOrders([]);
      setSepaySummary(null);
      setSellerRiskSummary(null);
      setEffectiveQuotas(null);
      setLifecycle(null);
      setLoading(false);
      return;
    }
    if (bootstrappedRef.current) {
      bootstrappedRef.current = false;
      if (sellerData) {
        fetchDisputes();
        void fetchSellerRiskSummary();
        if (!effectiveQuotas || !lifecycle) {
          void fetchSellerInfo(true);
        }
      }
      return;
    }
    setSellerData(null);
    setProducts([]);
    setOrders([]);
    setSepaySummary(null);
    setSellerRiskSummary(null);
    setEffectiveQuotas(null);
    setLifecycle(null);
    fetchSellerInfo(false);
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId || !sellerData?.id || subRole !== 'OWNER') {
      setMomoActive(false);
      setCryptoActive(false);
      setAlipayActive(false);
      setUniversalQrActive(false);
      setMomoStatusChecked(false);
      return;
    }
    let active = true;
    const reqInit: RequestInit = {
      headers: getHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    };
    Promise.allSettled([
      fetch('/api/seller/momo', reqInit).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/seller/crypto', reqInit).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/seller/alipay', reqInit).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/seller/qr-gateways', reqInit).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([momoRes, cryptoRes, alipayRes, uqrRes]) => {
        if (!active) return;
        const m: any = momoRes.status === 'fulfilled' ? momoRes.value : null;
        const c: any = cryptoRes.status === 'fulfilled' ? cryptoRes.value : null;
        const a: any = alipayRes.status === 'fulfilled' ? alipayRes.value : null;
        const u: any = uqrRes.status === 'fulfilled' ? uqrRes.value : null;
        if (m?.success) setMomoActive(Boolean(m?.config?.is_active));
        if (c?.success) setCryptoActive(Boolean(c?.config?.is_active && !c?.config?.admin_locked));
        if (a?.success) setAlipayActive(Boolean(a?.config?.is_active && !a?.config?.admin_locked));
        if (u?.success && Array.isArray(u?.gateways)) {
          setUniversalQrActive(
            u.gateways.some((g: any) => Number(g?.is_enabled) === 1 && Number(g?.admin_locked) === 0)
          );
        }
        setMomoStatusChecked(true);
      })
      .catch(() => {
        if (active) setMomoStatusChecked(true);
      });
    return () => {
      active = false;
    };
  }, [currentUserId, sellerData?.id, subRole, activeTab, getHeaders]);

  // Sync shop status snapshot up to SellerPortalApp (emit ONLY after loading finishes to prevent remount loops!)
  useEffect(() => {
    if (!portalMode || !onPortalContextChange) return;
    if (loading && !sellerData) return;
    onPortalContextChange({
      loading,
      hasSeller: Boolean(sellerData),
      seller: sellerData,
      subRole,
      stats,
      unresolvedDisputeCount,
      sepaySummary,
      portalConfig: portalConfigState,
    });
  }, [
    portalMode,
    onPortalContextChange,
    loading,
    sellerData,
    subRole,
    stats,
    unresolvedDisputeCount,
    sepaySummary,
    portalConfigState,
  ]);

  // Fetch tab data when switching via the SellerPortalApp sidebar
  useEffect(() => {
    if (!portalMode || !sellerData) return;
    if (activeTab === 'disputes') fetchDisputes();
    if (activeTab === 'api_keys') {
      fetchApiKeys();
      fetchApps();
    }
  }, [portalMode, activeTab, sellerData?.id]);

  const resolvedQuotas = useMemo(() => {
    const currentProducts = Math.max(
      products.length,
      Number(stats?.total_products ?? effectiveQuotas?.current_products ?? 0)
    );
    if (effectiveQuotas) {
      return {
        ...effectiveQuotas,
        current_products: Number(effectiveQuotas.current_products ?? currentProducts),
      };
    }
    const isUnlimited = sellerData?.status === 'ACTIVE';
    const maxProducts = isUnlimited
      ? 0
      : Number(sellerData?.max_products_override ?? sellerData?.trial_product_limit ?? 5);
    const maxImages = isUnlimited
      ? 10
      : Number(sellerData?.max_images_per_product_override ?? 4);
    const maxOrderPrice = isUnlimited ? 0 : Number(sellerData?.trial_order_max ?? 0);
    return {
      tier: sellerData?.status || 'TRIAL',
      max_products: maxProducts,
      max_images_per_product: maxImages,
      max_order_price_core: maxOrderPrice,
      current_products: currentProducts,
      remaining_product_slots: maxProducts > 0 ? Math.max(0, maxProducts - currentProducts) : null,
      extended_unlocked: false,
      extended_threshold_days: 30,
      extended_product_limit: 20,
      extended_max_images: 9,
    };
  }, [effectiveQuotas, sellerData, products.length, stats?.total_products]);

  const resolvedLifecycle = useMemo(() => {
    if (lifecycle) return lifecycle;
    const status = String(sellerData?.status || 'TRIAL');
    const expiresAt = sellerData?.expires_at || null;
    const diffMs = expiresAt ? new Date(expiresAt).getTime() - Date.now() : 0;
    return {
      status,
      is_dormant: status === 'DORMANT',
      is_expired: status === 'EXPIRED',
      is_unlimited: status === 'ACTIVE',
      clock_started_at: sellerData?.trial_clock_started_at || null,
      expires_at: expiresAt,
      remaining_days: diffMs > 0 ? Math.floor(diffMs / 86400000) : 0,
      remaining_hours: diffMs > 0 ? Math.ceil(diffMs / 3600000) : 0,
      max_cap_days: 60,
      promo_abuse_strikes: Number(sellerData?.promo_abuse_strikes || 0),
      promo_extension_banned: Boolean(sellerData?.promo_extension_banned),
      promo_auto_approve_enabled: true,
    };
  }, [lifecycle, sellerData]);

  const shopRemainingTimeLabel = useMemo(() => {
    if (resolvedLifecycle.is_unlimited) {
      return t('sellerPromo.badgeUnlimited');
    }
    if (resolvedLifecycle.is_expired) {
      return t('sellerPromo.badgeExpired');
    }
    if (resolvedLifecycle.is_dormant) {
      return t('sellerPromo.badgeDormant');
    }
    const remDays = Math.max(0, Number(resolvedLifecycle.remaining_days ?? 0));
    if (remDays >= 1) {
      return t('sellerPromo.daysRemaining', { days: String(remDays) });
    }
    const remHours = Math.max(0, Number(resolvedLifecycle.remaining_hours ?? 0));
    return t('sellerPromo.hoursRemaining', { hours: String(remHours) });
  }, [resolvedLifecycle, t]);

  const shopRemainingToneClass = resolvedLifecycle.is_expired
    ? 'text-rose-700 dark:text-rose-300'
    : resolvedLifecycle.is_unlimited
      ? 'text-emerald-700 dark:text-emerald-300'
      : 'text-amber-700 dark:text-amber-300';

  const isProductLimitReached =
    !resolvedLifecycle.is_unlimited &&
    Number(resolvedQuotas.max_products || 0) > 0 &&
    Number(resolvedQuotas.current_products || 0) >= Number(resolvedQuotas.max_products || 0);
  const isProductCreationBlocked = Boolean(resolvedLifecycle.is_expired || isProductLimitReached);

  const shopCategories = useMemo(() => {
    const fromSeller = parseSafeJsonArray<string>(sellerData?.shop_categories_json).filter(
      (c) => typeof c === 'string' && c.trim()
    );
    const fromProds = products
      .map((p) => String(p.shop_category || '').trim())
      .filter(Boolean);
    return Array.from(new Set([...fromSeller, ...fromProds]));
  }, [sellerData?.shop_categories_json, products]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (productCollectionFilter && String(p.shop_category || '') !== productCollectionFilter) {
        return false;
      }
      const isStockQtyMode =
        String(p.product_type || '').toLowerCase() === 'physical' ||
        String(p.fulfillment_mode || '').toUpperCase() === 'MANUAL_SERVICE';
      const stockNum = isStockQtyMode ? Number(p.stock_quantity || 0) : Number(p.in_stock_count || 0);
      const isPaused = Number(p.is_paused || 0) === 1;

      if (productStatusFilter === 'SELLING' && (isPaused || stockNum <= 0)) return false;
      if (productStatusFilter === 'PAUSED' && !isPaused) return false;
      if (productStatusFilter === 'OUT_OF_STOCK' && stockNum > 0) return false;

      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q) ||
        String(p.category_name || p.game_name || '').toLowerCase().includes(q) ||
        String(p.shop_category || '').toLowerCase().includes(q)
      );
    });
  }, [products, productSearch, productCollectionFilter, productStatusFilter]);

  // Fetch Products
  const fetchProducts = async () => {
    setLoadingProducts(true);
    try {
      const res = await fetch('/api/seller/products', { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data.success) {
        setProducts(data.products || []);
        if (!selectedProductId && data.products && data.products.length > 0) {
          setSelectedProductId(data.products[0].id);
        }
      }
    } catch {}
    setLoadingProducts(false);
  };

  // Fetch Codes
  const fetchCodes = async (productId: string) => {
    if (!productId) return;
    setLoadingCodes(true);
    try {
      const res = await fetch(`/api/seller/products/${productId}/codes?limit=100`, { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data.success) {
        setCodes(data.codes || []);
      }
    } catch {}
    setLoadingCodes(false);
  };

  // Fetch Orders
  const fetchOrders = async () => {
    setLoadingOrders(true);
    try {
      const url = orderFilter ? `/api/seller/orders?status=${orderFilter}` : '/api/seller/orders';
      const res = await fetch(url, { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data.success) {
        setOrders(data.orders || []);
      }
    } catch {}
    setLoadingOrders(false);
  };

  // Fetch Subaccounts
  const fetchSubaccounts = async () => {
    try {
      const res = await fetch('/api/seller/subaccounts', { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data.success) {
        setSubaccounts(data.subaccounts || []);
      }
    } catch {}
  };

  // Fetch API Keys & Third-party Apps
  const fetchApiKeys = async () => {
    setLoadingApiKeys(true);
    try {
      const res = await fetch('/api/seller/api-keys', { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data.success) {
        setApiKeys(data.keys || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingApiKeys(false);
    }
  };

  const fetchApps = async () => {
    setLoadingApps(true);
    try {
      const res = await fetch('/api/seller/apps', { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data.success) {
        setThirdPartyApps(data.authorizations || []);
      }
    } catch {
      // ignore
    } finally {
      setLoadingApps(false);
    }
  };

  // Fetch Finance, Ledger & Withdrawal History (Phase 2)
  const fetchSellerFinance = async () => {
    setLoadingFinance(true);
    try {
      const [resFin, resWdr] = await Promise.all([
        fetch('/api/seller/finance', { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) }),
        fetch('/api/seller/finance/withdrawals', { headers: getHeaders(), cache: 'no-store', signal: AbortSignal.timeout(15000) }),
      ]);
      const dataFin = await resFin.json();
      const dataWdr = await resWdr.json();
      if (dataFin.success) setFinanceData(dataFin);
      if (dataWdr.success) setSellerWithdrawals(dataWdr.withdrawals || []);
    } catch (err) {
      console.warn('Fetch seller finance error:', err);
    } finally {
      setLoadingFinance(false);
    }
  };

  // Submit Withdrawal Request (§8)
  const handleRequestWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseInt(withdrawAmount, 10);
    if (isNaN(amt) || amt < 1) {
      setErrorMsg(t('sellerCenterExt.minWithdrawError'));
      return;
    }
    setIsSubmittingWithdraw(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/seller/finance/withdraw', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ amount_core: amt }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message || t('sellerCenterExt.withdrawSubmittedSuccess'));
        setShowWithdrawModal(false);
        setWithdrawAmount('');
        fetchSellerFinance();
        fetchSellerInfo();
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.withdrawFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    } finally {
      setIsSubmittingWithdraw(false);
    }
  };

  useEffect(() => {
    if (sellerData && (sellerData.status === 'TRIAL' || sellerData.status === 'ACTIVE')) {
      if (activeTab === 'products') fetchProducts();
      if (activeTab === 'codes') {
        fetchProducts();
        if (selectedProductId) fetchCodes(selectedProductId);
      }
      if (activeTab === 'orders') {
        fetchOrders();
        if (products.length === 0) fetchProducts();
      }
      if (activeTab === 'disputes') fetchDisputes();
      if (activeTab === 'finance') fetchSellerFinance();
      if (activeTab === 'settings') fetchSubaccounts();
      if (activeTab === 'api_keys') {
        fetchApiKeys();
        fetchApps();
      }
    }
  }, [sellerData, activeTab, selectedProductId, orderFilter, disputeFilter]);

  // Handle Register
  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingReg(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/seller', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          name: regName,
          slug: regSlug,
          contact_phone: regPhone,
          bank_name: regBankName,
          bank_account: regBankAccount,
          bank_account_name: regBankAccountName,
          description: regDescription,
          support_hours: regSupportHours,
          warranty_policy: regWarranty.trim(),
          refund_policy: regRefund.trim(),
          payment_guarantee_policy: regPaymentGuarantee.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(t('sellerCenterExt.storeRegisteredPending'));
        fetchSellerInfo();
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.registerFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    } finally {
      setIsSubmittingReg(false);
    }
  };

  // Handle Toggle Vacation Mode (§6.4)
  const handleToggleVacation = async () => {
    if (!sellerData) return;
    const nextVacation = sellerData.is_vacation ? 0 : 1;
    try {
      const res = await fetch('/api/seller', {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ is_vacation: nextVacation }),
      });
      const data = await res.json();
      if (data.success) {
        setSellerData({ ...sellerData, is_vacation: nextVacation });
        setSuccessMsg(data.message);
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.actionFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    }
  };

  const handleOpenCreateProductModal = () => {
    if (resolvedLifecycle.is_expired) {
      setErrorMsg(t('sellerPromo.expiredBanner'));
      return;
    }
    if (isProductLimitReached) {
      setErrorMsg(
        t('sellerPromo.productLimitReached', {
          limit: String(resolvedQuotas.max_products),
          used: String(resolvedQuotas.current_products || 0),
          threshold: String(resolvedQuotas.extended_threshold_days ?? 30),
          extProducts: String(resolvedQuotas.extended_product_limit ?? 20),
        })
      );
      return;
    }
    setErrorMsg('');
    setEditingProduct(null);
    setShowAddProductModal(true);
  };

  const handleOpenEditProductModal = (p: any) => {
    setErrorMsg('');
    setEditingProduct(p);
    setShowAddProductModal(true);
  };

  const handleTogglePauseProduct = async (p: any) => {
    try {
      const nextPaused = Number(p.is_paused || 0) === 1 ? 0 : 1;
      const res = await fetch(`/api/seller/products/${p.id}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ is_paused: nextPaused }),
      });
      if (res.ok) {
        setProducts((prev) => prev.map((it) => (it.id === p.id ? { ...it, is_paused: nextPaused } : it)));
      }
    } catch {}
  };

  const handleToggleFeaturedProduct = async (p: any) => {
    try {
      const nextFeatured = Number(p.is_featured || 0) === 1 ? 0 : 1;
      const res = await fetch(`/api/seller/products/${p.id}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ is_featured: nextFeatured }),
      });
      if (res.ok) {
        setProducts((prev) => prev.map((it) => (it.id === p.id ? { ...it, is_featured: nextFeatured } : it)));
      }
    } catch {}
  };

  const handleDuplicateProduct = (p: any) => {
    if (resolvedLifecycle.is_expired) {
      setErrorMsg(t('sellerPromo.expiredBanner'));
      return;
    }
    if (isProductLimitReached) {
      setErrorMsg(
        t('sellerPromo.productLimitReached', {
          limit: String(resolvedQuotas.max_products),
          used: String(resolvedQuotas.current_products || 0),
          threshold: String(resolvedQuotas.extended_threshold_days ?? 30),
          extProducts: String(resolvedQuotas.extended_product_limit ?? 20),
        })
      );
      return;
    }
    const clone = {
      ...p,
      id: undefined,
      name: `${p.name} (Copy)`,
      sku: p.sku ? `${p.sku}-COPY` : '',
    };
    setEditingProduct(null);
    setShowAddProductModal(true);
    setTimeout(() => setEditingProduct({ ...clone, _isCloneDraft: true }), 0);
  };

  const handleFulfillOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fulfillingOrder) return;
    setSubmittingFulfill(true);
    setErrorMsg('');
    try {
      const isPhys = String(fulfillingOrder.product_type || '').toLowerCase() === 'physical';
      const res = await fetch(`/api/seller/orders/${fulfillingOrder.id}`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(
          isPhys
            ? {
                action: 'SHIPPING',
                carrier: shipCarrier,
                tracking_code: shipTrackingCode.trim(),
                note: shipFulfillmentNote.trim(),
              }
            : {
                action: 'DELIVER_MANUAL',
                delivered_content: deliveredContentText.trim(),
                note: shipFulfillmentNote.trim(),
              }
        ),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setFulfillingOrder(null);
        setShipTrackingCode('');
        setShipFulfillmentNote('');
        setDeliveredContentText('');
        setSuccessMsg(data.message || t('sellerProductEditor.fulfillSuccess'));
        fetchOrders();
      } else {
        setErrorMsg(data?.error || t('sellerProductEditor.saveFailed'));
      }
    } catch {
      setErrorMsg(t('sellerProductEditor.saveFailed'));
    } finally {
      setSubmittingFulfill(false);
    }
  };

  // Handle Soft-Delete Product (#71c: DELETE /api/seller/products/:id)
  const handleDeleteProduct = (product: any) => {
    if (!product?.id) return;
    setErrorMsg('');
    setPendingDeleteProduct(product);
  };

  const confirmDeleteProduct = async () => {
    const product = pendingDeleteProduct;
    if (!product?.id) return;
    setDeletingProductId(product.id);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/seller/products/${product.id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setPendingDeleteProduct(null);
        setSuccessMsg(t('sellerCenter.deleteProductSuccess'));
        if (selectedProductId === product.id) {
          setSelectedProductId('');
        }
        fetchProducts();
        fetchSellerInfo(true);
      } else {
        setErrorMsg(localizeServerError(data?.error, 'sellerCenter.deleteProductFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    } finally {
      setDeletingProductId(null);
    }
  };

  // Handle Add Codes
  const handleAddCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductId || !rawCodesText.trim() || isSubmittingAddCodes) return;
    setErrorMsg('');
    setIsSubmittingAddCodes(true);
    try {
      const res = await fetch(`/api/seller/products/${selectedProductId}/codes`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ codes: rawCodesText }),
      });
      const data = await res.json();
      if (data.success) {
        setShowAddCodesModal(false);
        setRawCodesText('');
        setSuccessMsg(data.message);
        fetchCodes(selectedProductId);
        fetchProducts();
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.restockFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    } finally {
      setIsSubmittingAddCodes(false);
    }
  };

  // Handle Reveal Code
  const handleRevealCode = async (codeId: string) => {
    try {
      const res = await fetch(`/api/seller/codes/${codeId}/reveal`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        setRevealedCode({ id: codeId, code: data.code });
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.revealCodeFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    }
  };

  // Handle Delete Code
  const handleDeleteCode = async (codeId: string) => {
    if (!(await appConfirm(t('sellerCenterExt.deleteCodeConfirm'), { tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/seller/codes/${codeId}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message);
        if (selectedProductId) fetchCodes(selectedProductId);
        fetchProducts();
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.deleteCodeFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    }
  };

  // Handle Resolve Order Dispute
  const handleResolveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingOrder || isSubmittingResolveOrder) return;
    setIsSubmittingResolveOrder(true);
    try {
      const res = await fetch(`/api/seller/orders/${resolvingOrder.id}/resolve-report`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          resolution_type: resolveType,
          note: resolveNote,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setResolvingOrder(null);
        setResolveNote('');
        setSuccessMsg(data.message);
        fetchOrders();
        fetchSellerInfo();
      } else {
        setErrorMsg(mapPlatformWalletErrorCode(data.code || data.error, t, data.error || t('sellerCenterExt.resolveFailed')));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    } finally {
      setIsSubmittingResolveOrder(false);
    }
  };

  // Fetch Disputes (§B)
  const fetchDisputes = async () => {
    setLoadingDisputes(true);
    try {
      const url = disputeFilter ? `/api/seller/disputes?status=${disputeFilter}` : '/api/seller/disputes';
      const res = await fetch(url, { headers: getHeaders() });
      const data = await res.json();
      if (data.success) {
        setDisputes(data.disputes || []);
        setUnresolvedDisputeCount(data.unresolved_count || 0);
      }
    } catch {
      // ignore
    } finally {
      setLoadingDisputes(false);
    }
  };

  // Handle Respond Dispute (§B)
  const handleRespondDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!respondingDispute || !disputeResponseMsg.trim()) return;
    setIsSubmittingDisputeResp(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/seller/disputes/${respondingDispute.id}/respond`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          message: disputeResponseMsg.trim(),
          replacement_code: disputeReplacementCode.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setRespondingDispute(null);
        setDisputeResponseMsg('');
        setDisputeReplacementCode('');
        setSuccessMsg(data.message || t('sellerCenterExt.disputeRespondSuccess'));
        fetchDisputes();
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.disputeRespondFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    } finally {
      setIsSubmittingDisputeResp(false);
    }
  };

  // Handle Add Subaccount
  const handleAddSubaccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubEmail.trim()) return;
    try {
      const res = await fetch('/api/seller/subaccounts', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          email: newSubEmail,
          role: newSubRole,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setNewSubEmail('');
        setSuccessMsg(data.message);
        fetchSubaccounts();
      } else {
        setErrorMsg(data.error || t('sellerCenterExt.addSubaccountFailed'));
      }
    } catch {
      setErrorMsg(t('sellerCenterExt.serverConnectError'));
    }
  };

  const copyTextSafely = async (value: string): Promise<boolean> => {
    const clean = String(value || '');
    if (!clean) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(clean);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = clean;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const sellerOriginUrl = useMemo(() => {
    return typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://universal-mall-shop.pages.dev';
  }, []);

  const sellerMcpEndpointUrl = useMemo(() => `${sellerOriginUrl}/api/mcp/seller`, [sellerOriginUrl]);

  const safeMcpDeviceId = useMemo(() => sanitizeDeviceIdInput(mcpDeviceId), [mcpDeviceId]);
  const effectiveSessionKey = useMemo(
    () => (manualSessionKeyInput.trim() || sessionActiveRawKey?.rawKey || '').trim(),
    [manualSessionKeyInput, sessionActiveRawKey]
  );
  const hasLiveSessionKey = effectiveSessionKey.length >= 16;

  useEffect(() => {
    return () => {
      setSessionActiveRawKey(null);
    };
  }, []);

  const buildSellerMcpConfigJson = (storeKeyValue: string, deviceId = safeMcpDeviceId) =>
    JSON.stringify(
      {
        mcpServers: {
          'universal-mall-seller': {
            url: sellerMcpEndpointUrl,
            headers: {
              'X-Store-Key': storeKeyValue,
              'X-Device-Id': sanitizeDeviceIdInput(deviceId),
            },
          },
        },
      },
      null,
      2
    );

  const buildSellerRestCurlSample = (storeKeyValue: string, deviceId = safeMcpDeviceId) =>
    `curl -X GET "${sellerOriginUrl}/api/seller/products" \\\n  -H "X-Store-Key: ${storeKeyValue}" \\\n  -H "X-Device-Id: ${sanitizeDeviceIdInput(deviceId)}"`;

  const buildSellerRestFetchSample = (storeKeyValue: string, deviceId = safeMcpDeviceId) =>
    `const res = await fetch('${sellerOriginUrl}/api/seller/products', {\n  headers: {\n    'X-Store-Key': '${storeKeyValue}',\n    'X-Device-Id': '${sanitizeDeviceIdInput(deviceId)}'\n  }\n});\nconst data = await res.json();`;

  const buildSellerAiPromptSample = () =>
    [
      `Read ${sellerOriginUrl}/llms.txt to understand all Seller Portal capabilities on this marketplace.`,
      `Help me connect my store via Seller MCP endpoint: ${sellerMcpEndpointUrl}`,
      `Required headers: X-Store-Key (starts with wcg_sk_...) and X-Device-Id: ${safeMcpDeviceId}.`,
      `Walk me through listing products, syncing stock, and managing orders safely without exposing my secret key.`,
    ].join('\n');

  const handleTestPingSellerMcp = async () => {
    if (isPingingSellerMcp) return;
    setIsPingingSellerMcp(true);
    setSellerPingStatus(null);
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const headers: Record<string, string> = hasLiveSessionKey
        ? {
            'Content-Type': 'application/json',
            'X-Store-Key': effectiveSessionKey,
            'X-Device-Id': safeMcpDeviceId,
            'MCP-Protocol-Version': '2025-03-26',
          }
        : {
            ...getHeaders(),
            'MCP-Protocol-Version': '2025-03-26',
          };
      const res = await fetch('/api/mcp/seller', {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 'seller-ping', method: 'ping' }),
      });
      const data: any = await res.json().catch(() => ({}));
      const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const latencyMs = Math.max(1, Math.round(endMs - startMs));
      if (res.ok && data?.jsonrpc === '2.0' && !data?.error) {
        setSellerPingStatus({ ok: true, latencyMs });
      } else {
        setSellerPingStatus({
          ok: false,
          latencyMs,
          error: data?.error?.message || `HTTP ${res.status}`,
        });
      }
    } catch (err: any) {
      setSellerPingStatus({ ok: false, error: String(err?.message || err) });
    } finally {
      setIsPingingSellerMcp(false);
    }
  };

  const handleQuickCreateAndCopyMcp = async () => {
    if (isQuickCreatingMcp) return;
    if (hasLiveSessionKey) {
      const ok = await copyTextSafely(buildSellerMcpConfigJson(effectiveSessionKey, safeMcpDeviceId));
      if (ok) {
        setCopiedMcpConfig(true);
        setTimeout(() => setCopiedMcpConfig(false), 2500);
      }
      return;
    }
    setIsQuickCreatingMcp(true);
    setErrorMsg('');
    try {
      const autoName = `AI Agent (${safeMcpDeviceId})`;
      const res = await fetch('/api/seller/api-keys', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ name: autoName, scope: 'READ_ONLY', max_devices: 1 }),
      });
      const data = await res.json().catch(() => ({}));
      const rawKey = String(data?.key?.raw_key || data?.raw_key || '').trim();
      const keyDisplayName = String(data?.key?.name || autoName);
      if (data.success && rawKey) {
        const keyId = data?.key?.id ? String(data.key.id) : undefined;
        setSessionActiveRawKey({ id: keyId, rawKey, name: keyDisplayName });
        const readyJson = buildSellerMcpConfigJson(rawKey, safeMcpDeviceId);
        const copiedOk = await copyTextSafely(readyJson);
        if (copiedOk) {
          setCopiedMcpConfig(true);
          setCopiedModalMcp(true);
          setTimeout(() => setCopiedMcpConfig(false), 2500);
        } else {
          setCopiedModalMcp(false);
        }
        setCopiedKey(false);
        setShowModalJsonPreview(false);
        setGeneratedRawKeyData({ rawKey, name: keyDisplayName });
        setSuccessMsg(t('sellerApiKeysExt.quickCreateDoneToast'));
        fetchApiKeys();
      } else {
        setErrorMsg(data.error || t('sellerApiKeysExt.copyRawKeyEmptyErr'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    } finally {
      setIsQuickCreatingMcp(false);
    }
  };

  const openKeyDevicesModal = async (keyRow: any) => {
    setDevicesModalKey(keyRow);
    setEditingMaxDevices(Math.max(1, Math.min(50, Number(keyRow?.max_devices || 1))));
    setLoadingKeyDevices(true);
    setKeyDevices([]);
    try {
      const res = await fetch(`/api/seller/api-keys/${encodeURIComponent(keyRow.id)}/devices`, {
        headers: getHeaders(),
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setKeyDevices(Array.isArray(data.devices) ? data.devices : []);
        if (data.key?.max_devices) {
          setEditingMaxDevices(Math.max(1, Math.min(50, Number(data.key.max_devices))));
        }
      } else {
        setErrorMsg(data.error || t('common.error'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    } finally {
      setLoadingKeyDevices(false);
    }
  };

  const handleUpdateKeyMaxDevices = async () => {
    if (!devicesModalKey) return;
    const clamped = Math.max(1, Math.min(50, Math.floor(Number(editingMaxDevices) || 1)));
    setSavingMaxDevices(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/seller/api-keys/${encodeURIComponent(devicesModalKey.id)}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ max_devices: clamped }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setDevicesModalKey((prev: any) => (prev ? { ...prev, max_devices: clamped } : prev));
        setSuccessMsg(t('sellerApiKeysExt.limitUpdated'));
        fetchApiKeys();
      } else {
        setErrorMsg(data.error || t('common.error'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    } finally {
      setSavingMaxDevices(false);
    }
  };

  const handleToggleBlockKeyDevice = async (dev: any) => {
    if (!devicesModalKey) return;
    const nextBlocked = Number(dev.is_blocked || 0) === 1 ? 0 : 1;
    try {
      const res = await fetch(`/api/seller/api-keys/${encodeURIComponent(devicesModalKey.id)}/devices`, {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({ deviceRowId: dev.id, is_blocked: nextBlocked }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setKeyDevices((prev) => prev.map((d) => (d.id === dev.id ? { ...d, is_blocked: nextBlocked } : d)));
        setSuccessMsg(data.message || t('common.success'));
      } else {
        setErrorMsg(data.error || t('common.error'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    }
  };

  const handleDeleteKeyDevice = async (dev: any) => {
    if (!devicesModalKey) return;
    try {
      const res = await fetch(`/api/seller/api-keys/${encodeURIComponent(devicesModalKey.id)}/devices`, {
        method: 'DELETE',
        headers: getHeaders(),
        body: JSON.stringify({ deviceRowId: dev.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setKeyDevices((prev) => prev.filter((d) => d.id !== dev.id));
        setSuccessMsg(data.message || t('common.success'));
        fetchApiKeys();
      } else {
        setErrorMsg(data.error || t('common.error'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setIsCreatingKey(true);
    setErrorMsg('');
    try {
      const clampedMax = Math.max(1, Math.min(50, Math.floor(Number(newKeyMaxDevices) || 1)));
      const res = await fetch('/api/seller/api-keys', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ name: newKeyName.trim(), scope: newKeyScope, max_devices: clampedMax }),
      });
      const data = await res.json().catch(() => ({}));
      const rawKey = String(data?.key?.raw_key || data?.raw_key || '').trim();
      const keyDisplayName = String(data?.key?.name || newKeyName.trim());
      if (data.success && rawKey) {
        setCopiedKey(false);
        setCopiedModalMcp(false);
        setShowModalJsonPreview(false);
        setSessionActiveRawKey({
          id: data?.key?.id ? String(data.key.id) : undefined,
          rawKey,
          name: keyDisplayName,
        });
        setGeneratedRawKeyData({ rawKey, name: keyDisplayName });
        setShowCreateKeyModal(false);
        setNewKeyName('');
        setNewKeyScope('READ_ONLY');
        setNewKeyMaxDevices(1);
        fetchApiKeys();
      } else {
        setErrorMsg(data.error || t('sellerApiKeysExt.copyRawKeyEmptyErr'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    } finally {
      setIsCreatingKey(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string, _keyName: string) => {
    if (!(await appConfirm(t('sellerApiKeys.revokeConfirm'), { tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/seller/api-keys/${keyId}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        if (sessionActiveRawKey?.id && sessionActiveRawKey.id === keyId) {
          setSessionActiveRawKey(null);
        }
        setSuccessMsg(data.message || t('common.success'));
        fetchApiKeys();
      } else {
        setErrorMsg(data.error || t('common.error'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    }
  };

  const handleRotateApiKey = async (keyId: string, keyName: string) => {
    if (!(await appConfirm(t('sellerApiKeys.rotateConfirm')))) return;
    try {
      const res = await fetch(`/api/seller/api-keys/${keyId}/rotate`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      const rawKey = String(data?.new_key?.raw_key || data?.key?.raw_key || data?.raw_key || '').trim();
      const rotatedName = String(data?.new_key?.name || data?.key?.name || keyName);
      if (data.success && rawKey) {
        setSessionActiveRawKey({ id: keyId, rawKey, name: rotatedName });
        const copiedOk = await copyTextSafely(buildSellerMcpConfigJson(rawKey, safeMcpDeviceId));
        setCopiedKey(false);
        setCopiedModalMcp(copiedOk);
        setShowModalJsonPreview(false);
        if (copiedOk) {
          setCopiedMcpConfig(true);
          setTimeout(() => setCopiedMcpConfig(false), 2500);
        }
        setGeneratedRawKeyData({ rawKey, name: rotatedName });
        fetchApiKeys();
      } else {
        setErrorMsg(data.error || t('sellerApiKeysExt.copyRawKeyEmptyErr'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    }
  };

  const handleRevokeApp = async (authId: string, _appName: string) => {
    if (!(await appConfirm(t('sellerApiKeys.revokeAppConfirm'), { tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/seller/apps/${authId}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data = await res.json();
      if (data.success) {
        setSuccessMsg(data.message || t('common.success'));
        fetchApps();
      } else {
        setErrorMsg(data.error || t('common.error'));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || t('common.error'));
    }
  };

  // 1. Not signed in
  if (!currentUser) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-4 text-amber-500">
          <Store className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold mb-2">{t('sellerCenterExt.portalTitle', { brandName: getActiveBrandIdentity().brandName })}</h2>
        <p className="text-muted-foreground max-w-md mb-6">
          {t('sellerCenterExt.loginPrompt')}
        </p>
        <button
          onClick={onOpenLogin}
          className="px-6 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold hover:opacity-90 transition-all shadow-lg shadow-primary/20"
        >
          {t('sellerCenterExt.loginNowBtn')}
        </button>
      </div>
    );
  }

  // 2. Loading - Smooth dashboard skeleton loader instead of a bare spinner
  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-6 px-4 space-y-6 animate-pulse">
        <div className="flex items-center justify-between pb-4 border-b border-border/60">
          <div className="space-y-2">
            <div className="h-6 w-48 bg-slate-200 dark:bg-slate-800 rounded-lg"></div>
            <div className="h-4 w-72 bg-slate-100 dark:bg-slate-800/60 rounded-md"></div>
          </div>
          <div className="h-9 w-32 bg-slate-200 dark:bg-slate-800 rounded-xl"></div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="p-4 rounded-2xl bg-card border border-border/60 space-y-3">
              <div className="flex justify-between">
                <div className="h-4 w-20 bg-slate-200 dark:bg-slate-800 rounded"></div>
                <div className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-800"></div>
              </div>
              <div className="h-7 w-28 bg-slate-200 dark:bg-slate-800 rounded-lg"></div>
              <div className="h-3 w-36 bg-slate-100 dark:bg-slate-800/60 rounded"></div>
            </div>
          ))}
        </div>
        <div className="p-6 rounded-2xl bg-card border border-border/60 space-y-4">
          <div className="h-5 w-40 bg-slate-200 dark:bg-slate-800 rounded"></div>
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 w-full bg-slate-100 dark:bg-slate-800/50 rounded-xl"></div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // 3. No shop yet -> Registration Form (§3.1)
  if (!sellerData) {
    return (
      <div className="max-w-3xl mx-auto py-10 px-4">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-500/10 text-amber-500 text-xs font-semibold mb-3 border border-amber-500/20">
            <Sparkles className="w-4 h-4" /> {t('sellerProductEditor.regBadge')}
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight">{t('sellerCenterExt.registerHeading')}</h1>
          <p className="text-muted-foreground text-sm mt-2 max-w-xl mx-auto">
            {t('sellerProductEditor.regSubtitle')}
          </p>
        </div>

        {errorMsg && (
          <div className="mb-6 p-4 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-sm flex items-center gap-3">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 text-sm flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleRegister} className="bg-card border border-border rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regStoreNameLabel')}</label>
              <input
                type="text"
                required
                value={regName}
                onChange={(e) => {
                  setRegName(e.target.value);
                  if (!regSlug) {
                    setRegSlug(
                      e.target.value
                        .toLowerCase()
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-+|-+$/g, '')
                    );
                  }
                }}
                placeholder={t('sellerCenterExt.regStoreNamePlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regStoreSlugLabel')}</label>
              <div className="flex items-center">
                <span className="px-3 py-2.5 bg-muted text-muted-foreground text-xs rounded-l-xl border border-r-0 border-border select-none whitespace-nowrap shrink-0">
                  /gian-hang/
                </span>
                <input
                  type="text"
                  required
                  value={regSlug}
                  onChange={(e) => setRegSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                  placeholder="nova-lifestyle-store"
                  className="w-full px-3.5 py-2.5 rounded-r-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regPhoneLabel')}</label>
              <input
                type="text"
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder="0912345678"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regBankNameLabel')}</label>
              <input
                type="text"
                value={regBankName}
                onChange={(e) => setRegBankName(e.target.value)}
                placeholder={t('sellerCenterExt.regBankNamePlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regBankAccountLabel')}</label>
              <input
                type="text"
                value={regBankAccount}
                onChange={(e) => setRegBankAccount(e.target.value)}
                placeholder="0123456789"
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regSupportHoursLabel')}</label>
            <input
              type="text"
              value={regSupportHours}
              onChange={(e) => setRegSupportHours(e.target.value)}
              placeholder={t('sellerCenterExt.regSupportHoursPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regDescriptionLabel')}</label>
            <textarea
              rows={3}
              value={regDescription}
              onChange={(e) => setRegDescription(e.target.value)}
              placeholder={t('sellerCenterExt.regDescriptionPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regWarrantyLabel')}</label>
              <textarea
                rows={3}
                value={regWarranty}
                onChange={(e) => setRegWarranty(e.target.value)}
                placeholder={t('sellerCenterExt.regWarrantyPlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regRefundLabel')}</label>
              <textarea
                rows={3}
                value={regRefund}
                onChange={(e) => setRegRefund(e.target.value)}
                placeholder={t('sellerCenterExt.regRefundPlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1.5">{t('sellerCenterExt.regPaymentGuaranteeLabel')}</label>
              <textarea
                rows={2}
                value={regPaymentGuarantee}
                onChange={(e) => setRegPaymentGuarantee(e.target.value)}
                placeholder={t('sellerCenterExt.regPaymentGuaranteePlaceholder')}
                className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmittingReg}
            className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-bold hover:opacity-95 transition-all shadow-md shadow-primary/20 disabled:opacity-50"
          >
            {isSubmittingReg ? t('sellerCenterExt.submittingApp') : t('sellerCenterExt.submitStoreAppBtn')}
          </button>
        </form>
      </div>
    );
  }

  // 4. Shop pending approval or rejected
  if (sellerData.status === 'PENDING') {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center mx-auto mb-4">
          <Clock className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold mb-2">{t('sellerCenterExt.pendingReviewTitle')}</h2>
        <p className="text-muted-foreground text-sm mb-6">
          {t('sellerCenterExt.pendingReviewDesc', {
            name: sellerData.name,
            slug: sellerData.slug,
            brandName: getActiveBrandIdentity().brandName,
          })}
        </p>
        {sellerData.request_info_note && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-500 text-xs text-left mb-6">
            <strong>{t('sellerCenterExt.adminRequestInfoLabel')}</strong> {sellerData.request_info_note}
          </div>
        )}
        <button onClick={() => fetchSellerInfo(false)} className="px-5 py-2 rounded-xl bg-muted hover:bg-muted/80 text-sm font-semibold">
          {t('sellerCenterExt.refreshStatusBtn')}
        </button>
      </div>
    );
  }

  if (sellerData.status === 'REJECTED') {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center">
        <div className="w-16 h-16 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive flex items-center justify-center mx-auto mb-4">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold mb-2">{t('sellerCenterExt.rejectedTitle')}</h2>
        <p className="text-muted-foreground text-sm mb-4">
          {t('sellerCenterExt.rejectedDesc', { name: sellerData.name })}
        </p>
        <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs text-left mb-6">
          <strong>{t('sellerCenterExt.rejectReasonLabel')}</strong> {sellerData.reject_reason || t('sellerCenterExt.defaultRejectReason')}
        </div>
        <button
          onClick={() => setSellerData(null)}
          className="px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold shadow-md"
        >
          {t('sellerCenterExt.submitNewAppBtn')}
        </button>
      </div>
    );
  }

  // 5. Main seller dashboard (TRIAL / ACTIVE)
  return (
    <div
      className={
        portalMode
          ? activeTab === 'messages'
            ? 'w-full max-w-[1600px] mx-auto flex-1 min-h-0 flex flex-col'
            : 'w-full max-w-[1600px] mx-auto'
          : 'max-w-[1600px] 2xl:max-w-[1900px] mx-auto px-3 sm:px-4 py-6'
      }
    >
      {/* Header Profile Bar (Hidden in portalMode since SellerPortalTopbar renders compactly per Rule 9) */}
      {!portalMode && (
      <div className="bg-card border border-border rounded-2xl p-4 sm:p-6 mb-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-black text-xl shrink-0">
              {sellerData.avatar_url ? (
                <img src={sellerData.avatar_url} alt="" className="w-full h-full object-cover rounded-2xl" />
              ) : (
                sellerData.name.charAt(0).toUpperCase()
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold tracking-tight">{sellerData.name}</h1>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    sellerData.status === 'ACTIVE'
                      ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                  }`}
                >
                  {sellerData.status === 'ACTIVE' ? t('sellerCenterExt.statusOfficial') : t('sellerCenterExt.statusTrial')}
                </span>
                {sellerData.is_vacation === 1 && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/10 text-purple-400 border border-purple-500/20 flex items-center gap-1">
                    <PauseCircle className="w-3 h-3" /> {t('sellerPortal.dashboardStrip.onVacation')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
                <span>
                  {t('sellerCenterExt.storeUrlLabel')} <a href={`${storeLangPrefix}${storeLangPrefix === '/vi' ? '/gian-hang' : '/shop'}/${sellerData.slug}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">{storeLangPrefix === '/vi' ? '/gian-hang' : '/shop'}/{sellerData.slug}</a>
                </span>
                <span>•</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('promo_extension')}
                  className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                  <span>{t('sellerPortal.dashboardStrip.shopTimeRemaining')}:</span>
                  <strong className={shopRemainingToneClass}>{shopRemainingTimeLabel}</strong>
                </button>
                <span>•</span>
                <span>{t('sellerCenterExt.reputationLabel')} <strong className="text-foreground">{sellerData.reputation_score ?? 75} {t('sellerCenterExt.reputationPts')}</strong></span>
                <span>•</span>
                <span>{t('sellerPortal.dashboardStrip.supportHours')}: {sellerData.support_hours}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleVacation}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-all ${
                sellerData.is_vacation
                  ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30 hover:bg-emerald-500/20'
                  : 'bg-muted hover:bg-muted/80 text-foreground border-border'
              }`}
            >
              {sellerData.is_vacation ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
              {sellerData.is_vacation ? t('sellerPortal.dashboardStrip.resumeSelling') : t('sellerPortal.dashboardStrip.vacationMode')}
            </button>
            <a
              href={`${storeLangPrefix}${storeLangPrefix === '/vi' ? '/gian-hang' : '/shop'}/${sellerData.slug}`}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-primary text-primary-foreground hover:opacity-90 transition-all flex items-center gap-1.5 shadow-sm"
            >
              <Store className="w-4 h-4" /> {t('sellerCenterExt.viewStoreBtn')}
            </a>
          </div>
        </div>
      </div>
      )}

      {/* Compact Vacation / Status quick bar in portalMode on Dashboard */}
      {portalMode && activeTab === 'dashboard' && (
        <div className="mb-4 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300 flex-wrap">
            <button
              type="button"
              data-testid="dashboard-shop-remaining-time"
              onClick={() => setActiveTab('promo_extension')}
              className="inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <span>{t('sellerPortal.dashboardStrip.shopTimeRemaining')}:</span>
              <strong className={shopRemainingToneClass}>{shopRemainingTimeLabel}</strong>
            </button>
            <span>•</span>
            <span>
              {t('sellerPortal.dashboardStrip.reputation')}: <strong className="text-slate-900 dark:text-white">{sellerData.reputation_score ?? 75}</strong>
            </span>
            <span>•</span>
            <span>{t('sellerPortal.dashboardStrip.supportHours')}: <strong className="text-slate-900 dark:text-white">{sellerData.support_hours}</strong></span>
            {sellerData.is_vacation === 1 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300">
                {t('sellerPortal.dashboardStrip.onVacation')}
              </span>
            )}
          </div>
          {subRole === 'OWNER' && (
            <button
              type="button"
              onClick={handleToggleVacation}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${
                sellerData.is_vacation
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {sellerData.is_vacation ? <PlayCircle className="w-3.5 h-3.5" /> : <PauseCircle className="w-3.5 h-3.5" />}
              <span>{sellerData.is_vacation ? t('sellerPortal.dashboardStrip.resumeSelling') : t('sellerPortal.dashboardStrip.vacationMode')}</span>
            </button>
          )}
        </div>
      )}

      {/* Messages */}
      {errorMsg && (
        <div className="mb-4 p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button type="button" aria-label={t('common.close')} onClick={() => setErrorMsg('')} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}
      {successMsg && (
        <div className="mb-4 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-500 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button type="button" aria-label={t('common.close')} onClick={() => setSuccessMsg('')} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Navigation Tabs (Hidden when running inside SellerPortalApp with vertical sidebar) */}
      {!portalMode && (
      <div className="flex items-center gap-1 sm:gap-1.5 2xl:gap-2 overflow-x-auto 2xl:overflow-x-visible pb-2 mb-6 border-b border-border/80">
        <button
          onClick={() => setActiveTab('dashboard')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'dashboard' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Sliders className="w-3.5 h-3.5 shrink-0" /> {t('sellerCenterExt.tabOverview')}
        </button>
        <button
          onClick={() => setActiveTab('products')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'products' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Package className="w-3.5 h-3.5 shrink-0" /> {t('sellerCenterExt.tabProductsCount', { count: stats?.total_products || products.length })}
        </button>
        <button
          onClick={() => setActiveTab('vouchers')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'vouchers' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Ticket className="w-3.5 h-3.5 shrink-0" /> {t('sellerPortal.sidebar.vouchers')}
        </button>
        <button
          onClick={() => setActiveTab('codes')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'codes' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5 shrink-0" /> {t('sellerCenterExt.tabVaultRestock')}
        </button>
        <button
          onClick={() => setActiveTab('orders')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'orders' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5 shrink-0" /> {t('sellerCenterExt.tabSalesOrders')}
          {(stats?.reported_orders_count || 0) > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-destructive text-white text-[10px]">
              {stats.reported_orders_count}
            </span>
          )}
        </button>
        <button
          onClick={() => {
            setActiveTab('disputes');
            fetchDisputes();
          }}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'disputes' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" /> {t('sellerCenterExt.tabDisputes')}
          {unresolvedDisputeCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-destructive text-white text-[10px] font-bold">
              {unresolvedDisputeCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('finance')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'finance' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Coins className="w-3.5 h-3.5 shrink-0" /> {t('sellerPortal.sidebar.finance')}
        </button>
        <button
          onClick={() => setActiveTab('sepay')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'sepay' ? 'bg-emerald-600 text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <QrCode className="w-3.5 h-3.5 shrink-0" /> {t('sellerSepay.tabTitle')}
        </button>
        <button
          onClick={() => setActiveTab('telegram_bot')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'telegram_bot' ? 'bg-sky-600 text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Send className="w-3.5 h-3.5 shrink-0" /> {t('sellerPortal.sidebar.telegramBot')}
        </button>
        <button
          onClick={() => setActiveTab('deal_hunter')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'deal_hunter' ? 'bg-orange-600 text-white shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Link2 className="w-3.5 h-3.5 shrink-0" /> {t('sellerCenterExt.tabDealHunter')}
        </button>
        <button
          onClick={() => setActiveTab('promo_extension')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'promo_extension' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" /> {t('sellerPortal.sidebar.promoExtension')}
        </button>
        <button
          onClick={() => setActiveTab('settings')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'settings' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Settings className="w-3.5 h-3.5 shrink-0" /> {t('sellerCenterExt.tabSettingsStaff')}
        </button>
        <button
          onClick={() => {
            setActiveTab('api_keys');
            fetchApiKeys();
            fetchApps();
          }}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'api_keys' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Code2 className="w-3.5 h-3.5 shrink-0" /> {t('sellerApiKeys.tabTitle')}
        </button>
        <button
          onClick={() => setActiveTab('affiliate')}
          className={`px-2 sm:px-2.5 2xl:px-3 py-1.5 sm:py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition-all shrink-0 ${
            activeTab === 'affiliate' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted/60'
          }`}
        >
          <Share2 className="w-3.5 h-3.5 shrink-0" /> {t('sellerAffiliate.tabTitle')}
        </button>
      </div>
      )}

      {/* Tab 1: Dashboard (§4) — Executive Merchant Overview */}
      {activeTab === 'dashboard' && stats && (
        <div className="space-y-5">
          {!platformWalletEnabled &&
            sepaySummary &&
            !sepaySummary.is_enabled &&
            momoStatusChecked &&
            !momoActive &&
            !cryptoActive &&
            !alipayActive &&
            !universalQrActive && (
              <div
                data-testid="seller-no-gateway-blocker"
                className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/35 border-2 border-rose-300 dark:border-rose-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs sm:text-sm font-extrabold text-rose-900 dark:text-rose-200">
                      {t('pw.dashBlockerTitle')}
                    </div>
                    <p className="text-[11px] text-rose-800 dark:text-rose-300 leading-relaxed">
                      {t('pw.dashBlockerDesc')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('sepay')}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shrink-0 cursor-pointer shadow-sm"
                >
                  {t('pw.dashBlockerBtn')}
                </button>
              </div>
            )}

          {/* Lifecycle & Quota Status Banner */}
          <div
            data-testid="seller-dashboard-lifecycle-banner"
            className={`p-4 rounded-2xl border shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
              resolvedLifecycle.is_expired
                ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/30 text-rose-900 dark:text-rose-100'
                : resolvedQuotas.extended_unlocked
                  ? 'bg-indigo-50/80 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-500/30 text-slate-900 dark:text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white'
            }`}
          >
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                    resolvedLifecycle.is_unlimited
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : resolvedLifecycle.is_expired
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                        : resolvedLifecycle.is_dormant
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          : resolvedQuotas.extended_unlocked
                            ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                            : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  }`}
                >
                  {resolvedLifecycle.is_unlimited
                    ? t('sellerPromo.badgeUnlimited')
                    : resolvedLifecycle.is_expired
                      ? t('sellerPromo.badgeExpired')
                      : resolvedLifecycle.is_dormant
                        ? t('sellerPromo.badgeDormant')
                        : resolvedQuotas.extended_unlocked
                          ? t('sellerPromo.badgeExtended')
                          : t('sellerPromo.badgeTrial')}
                </span>
                <span className="text-xs font-bold">
                  {resolvedQuotas.max_products > 0
                    ? t('sellerPromo.productQuotaUsage', {
                        used: String(resolvedQuotas.current_products || 0),
                        limit: String(resolvedQuotas.max_products),
                        images: String(resolvedQuotas.max_images_per_product),
                      })
                    : t('sellerPromo.quotaUnlimited', {
                        images: String(resolvedQuotas.max_images_per_product),
                      })}
                </span>
                {!resolvedLifecycle.is_unlimited && !resolvedLifecycle.is_dormant && !resolvedLifecycle.is_expired && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/25">
                    {Number(resolvedLifecycle.remaining_days || 0) >= 1
                      ? t('sellerPromo.daysRemaining', { days: String(resolvedLifecycle.remaining_days || 0) })
                      : t('sellerPromo.hoursRemaining', { hours: String(resolvedLifecycle.remaining_hours || 0) })}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {resolvedLifecycle.is_expired
                  ? t('sellerPromo.expiredBanner')
                  : resolvedLifecycle.is_dormant
                    ? t('sellerPromo.dormantBanner', { days: String(resolvedLifecycle.remaining_days || 7) })
                    : resolvedQuotas.extended_unlocked
                      ? t('sellerPromo.extendedUnlockedBanner', {
                          threshold: String(resolvedQuotas.extended_threshold_days ?? 30),
                          products: String(resolvedQuotas.extended_product_limit ?? 20),
                          images: String(resolvedQuotas.extended_max_images ?? 9),
                        })
                      : !resolvedLifecycle.is_unlimited
                        ? t('sellerPromo.extendedProgressHint', {
                            threshold: String(resolvedQuotas.extended_threshold_days ?? 30),
                            products: String(resolvedQuotas.extended_product_limit ?? 20),
                            images: String(resolvedQuotas.extended_max_images ?? 9),
                          })
                        : t('sellerPromo.quotaUnlimited', {
                            images: String(resolvedQuotas.max_images_per_product),
                          })}
              </p>
            </div>
            {subRole === 'OWNER' && !resolvedLifecycle.is_unlimited && (
              <button
                type="button"
                onClick={() => setActiveTab('promo_extension')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-xs shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('sellerPromo.goToExtensionBtn')}</span>
              </button>
            )}
          </div>

          {/* 4 KPI Cards (Dynamic formatSellerAmount: VND when Wallet OFF, Core when Wallet ON) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="p-4 rounded-2xl bg-card border border-border shadow-xs hover:border-primary/40 transition">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs text-muted-foreground font-semibold">{t('sellerStoreStudio.kpiTodayRevenue')}</span>
                <span className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
                  <Coins className="w-4 h-4" />
                </span>
              </div>
              <div className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
                {formatSellerAmount(stats.today_revenue_core)}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-card border border-border shadow-xs hover:border-primary/40 transition">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs text-muted-foreground font-semibold">{t('sellerStoreStudio.kpi30DayRevenue')}</span>
                <span className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4 h-4" />
                </span>
              </div>
              <div className="text-xl sm:text-2xl font-black text-foreground tracking-tight">
                {formatSellerAmount(stats.month_revenue_core)}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-card border border-border shadow-xs hover:border-primary/40 transition">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs text-muted-foreground font-semibold">{t('sellerStoreStudio.kpiPendingBalance')}</span>
                <span className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </span>
              </div>
              <div className="text-xl sm:text-2xl font-black text-emerald-500 tracking-tight">
                {formatSellerAmount(stats.pending_balance_core)}
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-card border border-border shadow-xs hover:border-primary/40 transition">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs text-muted-foreground font-semibold">{t('sellerStoreStudio.kpiReputation')}</span>
                <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4" />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xl sm:text-2xl font-black text-primary tracking-tight">
                  {stats.reputation_score ?? 75} <span className="text-xs font-medium text-muted-foreground">/ 100</span>
                </div>
                {(() => {
                  const rep = getClientTrustTier(stats.reputation_score, 75);
                  return (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${rep.badgeClass}`}>
                      {t(`trust.tiers.${rep.tier}`)}
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>

          {/* Store Readiness Checklist & 1-Click Quick Actions */}
          <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-primary" />
                  <span>{t('sellerStoreStudio.readinessTitle')}</span>
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t('sellerStoreStudio.readinessSubtitle')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('products');
                    handleOpenCreateProductModal();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-sm hover:opacity-95 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('sellerStoreStudio.quickAddProduct')}</span>
                </button>
                {subRole === 'OWNER' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-bold transition cursor-pointer"
                  >
                    <Palette className="w-3.5 h-3.5 text-primary" />
                    <span>{t('sellerStoreStudio.quickDecorateStore')}</span>
                  </button>
                )}
                <a
                  href={`${storeLangPrefix}${storeLangPrefix === '/vi' ? '/gian-hang' : '/shop'}/${sellerData.slug}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-border bg-background hover:bg-muted text-foreground text-xs font-semibold transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{t('sellerStoreStudio.openPublicStore')}</span>
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {[
                {
                  done: Boolean(sellerData.avatar_url || sellerData.cover_url || sellerData.description),
                  label: t('sellerStoreStudio.checkBranding'),
                  tab: 'settings' as SellerPortalTabId,
                },
                {
                  done: Number(stats.total_products || 0) > 0,
                  label: t('sellerStoreStudio.checkProducts', { count: Number(stats.total_products || 0) }),
                  tab: 'products' as SellerPortalTabId,
                },
                {
                  done: Number(stats.low_stock_products_count || 0) === 0 && Number(stats.total_products || 0) > 0,
                  label: t('sellerStoreStudio.checkStock'),
                  tab: 'codes' as SellerPortalTabId,
                },
                {
                  done: Boolean(sepaySummary?.is_enabled && !sepaySummary?.admin_locked),
                  label: t('sellerStoreStudio.checkSepay'),
                  tab: 'sepay' as SellerPortalTabId,
                },
              ].map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveTab(item.tab)}
                  className={`p-3 rounded-xl border text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                    item.done
                      ? 'bg-emerald-500/5 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                      : 'bg-muted/40 border-border hover:border-primary/40 text-foreground'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 font-semibold truncate">
                    <CheckCircle2 className={`w-4 h-4 shrink-0 ${item.done ? 'text-emerald-500' : 'text-muted-foreground/40'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                </button>
              ))}
            </div>
          </div>

          {/* Store Safety & Scam Risk Panel (Refresh 1/24h & Appeal SLA 3d) */}
          <div
            data-testid="seller-scam-risk-panel"
            className="p-4 sm:p-5 rounded-2xl bg-card border border-border shadow-xs space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2 flex-wrap">
                  <ShieldAlert className="w-4 h-4 text-primary shrink-0" />
                  <span>{t('scamRisk.sellerRiskTitle')}</span>
                  {sellerRiskSummary && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase border ${
                        sellerRiskSummary.risk_tier === 'BLOCKED'
                          ? 'bg-rose-500/15 text-rose-500 border-rose-500/30'
                          : sellerRiskSummary.risk_tier === 'HIGH'
                            ? 'bg-orange-500/15 text-orange-500 border-orange-500/30'
                            : sellerRiskSummary.risk_tier === 'CAUTION'
                              ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
                              : 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30'
                      }`}
                    >
                      {sellerRiskSummary.risk_tier} · {sellerRiskSummary.risk_tier === 'BLOCKED' ? 100 : `${sellerRiskSummary.risk_score}/99`}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t('scamRisk.sellerRiskSubtitle')}
                </p>
              </div>
              {subRole === 'OWNER' && (() => {
                const inCooldown = Boolean(sellerRiskSummary && !sellerRiskSummary.can_refresh_now);
                const isRefreshBusy = loadingSellerRisk || refreshingSellerRisk;
                const isRefreshBlocked = isRefreshBusy || inCooldown;
                const formattedNextRefresh = sellerRiskSummary?.next_refresh_at
                  ? new Date(sellerRiskSummary.next_refresh_at).toLocaleString(localeTag)
                  : '';
                const statusDescription = isRefreshBusy
                  ? t('scamRisk.sellerRiskRefreshLoadingHint')
                  : sellerRiskLoadError
                    ? sellerRiskLoadError
                    : inCooldown
                      ? t('scamRisk.sellerRiskRefreshCooldownHint', { time: formattedNextRefresh || '24h' })
                      : t('scamRisk.sellerRiskRefreshReadyHint');

                return (
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <button
                      type="button"
                      data-testid="seller-risk-refresh-btn"
                      aria-disabled={isRefreshBlocked ? 'true' : undefined}
                      aria-describedby="seller-risk-refresh-status"
                      onClick={() => {
                        if (isRefreshBlocked) return;
                        if (sellerRiskLoadError && !sellerRiskSummary) {
                          void fetchSellerRiskSummary();
                          return;
                        }
                        void handleRefreshSellerRisk();
                      }}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition shrink-0 ${
                        isRefreshBlocked
                          ? 'border-border bg-muted/60 text-muted-foreground opacity-65 cursor-not-allowed'
                          : 'border-primary/40 bg-primary/10 hover:bg-primary/15 text-primary cursor-pointer'
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshBusy ? 'animate-spin' : ''}`} />
                      <span>
                        {refreshingSellerRisk
                          ? t('scamRisk.sellerRiskRefreshing')
                          : inCooldown && formattedNextRefresh
                            ? t('scamRisk.sellerRiskRefreshCooldown', { time: formattedNextRefresh })
                            : t('scamRisk.sellerRiskRefreshBtn')}
                      </span>
                    </button>
                    <p
                      id="seller-risk-refresh-status"
                      className={`text-[11px] text-right max-w-xs ${
                        sellerRiskLoadError ? 'text-rose-500 font-medium' : 'text-muted-foreground'
                      }`}
                    >
                      {statusDescription}
                    </p>
                  </div>
                );
              })()}
            </div>

            {sellerRiskSummary && (
              <div className="text-xs text-muted-foreground">
                {sellerRiskSummary.signal_count > 0
                  ? t('scamRisk.sellerRiskSignalsNote', { count: String(sellerRiskSummary.signal_count) })
                  : t('scamRisk.sellerRiskCleanNote')}
              </div>
            )}

            {sellerRiskSummary?.latest_appeal && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 font-semibold">
                {t('scamRisk.sellerRiskAppealStatusBanner', {
                  status: String(sellerRiskSummary.latest_appeal.status || 'APPEALED'),
                  deadline: sellerRiskSummary.latest_appeal.sla_deadline_at
                    ? new Date(sellerRiskSummary.latest_appeal.sla_deadline_at).toLocaleString(localeTag)
                    : '—',
                })}
              </div>
            )}

            {subRole === 'OWNER' && sellerRiskSummary?.can_appeal && (
              <form onSubmit={(e) => void handleSubmitSellerAppeal(e)} className="pt-2 border-t border-border space-y-2.5">
                <div className="text-xs font-bold text-foreground">{t('scamRisk.sellerRiskAppealTitle')}</div>
                <textarea
                  rows={2}
                  value={appealReason}
                  onChange={(e) => setAppealReason(e.target.value)}
                  placeholder={t('scamRisk.sellerRiskAppealReasonPlaceholder')}
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground"
                />
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={appealEvidenceUrl}
                    onChange={(e) => setAppealEvidenceUrl(e.target.value)}
                    placeholder={t('scamRisk.sellerRiskAppealEvidenceLabel')}
                    className="flex-1 rounded-xl border border-border bg-background px-3 py-2 text-xs text-foreground"
                  />
                  <button
                    type="submit"
                    disabled={submittingAppeal || appealReason.trim().length < 10}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-neutral-950 text-xs font-extrabold disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {submittingAppeal ? t('scamRisk.sellerRiskAppealSubmitting') : t('scamRisk.sellerRiskAppealSubmitBtn')}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Warnings & Alerts */}
          {(stats.reported_orders_count > 0 || stats.low_stock_products_count > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {stats.reported_orders_count > 0 && (
                <div className="p-4 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <ShieldAlert className="w-5 h-5 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">{t('sellerCenterExt.alertReportedOrdersTitle', { count: stats.reported_orders_count })}</div>
                      <div className="text-[11px] opacity-80">{t('sellerCenterExt.alertReportedOrdersDesc')}</div>
                    </div>
                  </div>
                  <button onClick={() => setActiveTab('orders')} className="px-3 py-1.5 rounded-lg bg-destructive text-white text-xs font-semibold shrink-0">
                    {t('sellerCenterExt.resolveNowBtn')}
                  </button>
                </div>
              )}
              {stats.low_stock_products_count > 0 && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">{t('sellerCenterExt.alertLowStockTitle', { count: stats.low_stock_products_count })}</div>
                      <div className="text-[11px] opacity-80">{t('sellerCenterExt.alertLowStockDesc')}</div>
                    </div>
                  </div>
                  <button onClick={() => setActiveTab('codes')} className="px-3 py-1.5 rounded-lg bg-amber-500 text-black text-xs font-semibold shrink-0">
                    {t('sellerCenterExt.restockBtn')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Trial Notice */}
          {sellerData.status === 'TRIAL' && (
            <div className="p-4 rounded-2xl bg-muted/60 border border-border text-xs leading-relaxed space-y-1">
              <div className="font-bold text-foreground flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" /> {t('sellerPromo.badgeTrial')}
              </div>
              <p className="text-muted-foreground">
                {resolvedQuotas.max_products > 0
                  ? t('sellerPromo.quotaSummary', {
                      products: String(resolvedQuotas.max_products),
                      images: String(resolvedQuotas.max_images_per_product),
                    })
                  : t('sellerPromo.quotaUnlimited', {
                      images: String(resolvedQuotas.max_images_per_product),
                    })}
              </p>
              {resolvedQuotas.max_order_price_core > 0 && (
                <p className="text-muted-foreground">
                  {t('sellerConfigPanel.trialOrderMaxHint', {
                    value: Number(resolvedQuotas.max_order_price_core).toLocaleString(localeTag),
                    unit: platformWalletEnabled ? 'Core' : 'VND',
                  })}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 2: Multi-Industry Products & 10-Photo Catalog */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 id="seller-products-heading" className="text-base font-extrabold flex items-center gap-2">
                <Package className="w-4 h-4 text-primary" />
                <span>{t('sellerProductEditor.catalogHeading', { count: products.length })}</span>
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('sellerProductEditor.catalogSubheading')}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('vouchers')}
                className="px-3 py-2 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5 text-primary" />
                <span>{t('sellerPortal.sidebar.vouchers')}</span>
              </button>
              <button
                type="button"
                disabled={isProductCreationBlocked}
                onClick={handleOpenCreateProductModal}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-extrabold flex items-center gap-1.5 shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('sellerProductEditor.addNewProductBtn')}</span>
              </button>
            </div>
          </div>

          {/* Product Quota & Lifecycle Banner */}
          <div
            data-testid="seller-products-quota-banner"
            className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
              resolvedLifecycle.is_expired || isProductLimitReached
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-500/40 text-amber-900 dark:text-amber-100'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
            }`}
          >
            <div className="space-y-1 min-w-0 flex-1">
              <div className="font-bold flex items-center gap-2 flex-wrap">
                <span>
                  {resolvedQuotas.max_products > 0
                    ? t('sellerPromo.productQuotaUsage', {
                        used: String(resolvedQuotas.current_products || products.length),
                        limit: String(resolvedQuotas.max_products),
                        images: String(resolvedQuotas.max_images_per_product),
                      })
                    : t('sellerPromo.quotaUnlimited', {
                        images: String(resolvedQuotas.max_images_per_product),
                      })}
                </span>
                {resolvedQuotas.extended_unlocked && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                    {t('sellerPromo.badgeExtended')}
                  </span>
                )}
              </div>
              {resolvedLifecycle.is_expired ? (
                <p className="text-rose-700 dark:text-rose-300 font-semibold">{t('sellerPromo.expiredBanner')}</p>
              ) : isProductLimitReached ? (
                <p className="text-amber-800 dark:text-amber-200 font-semibold">
                  {t('sellerPromo.productLimitReached', {
                    limit: String(resolvedQuotas.max_products),
                    used: String(resolvedQuotas.current_products || products.length),
                    threshold: String(resolvedQuotas.extended_threshold_days ?? 30),
                    extProducts: String(resolvedQuotas.extended_product_limit ?? 20),
                  })}
                </p>
              ) : !resolvedLifecycle.is_unlimited && !resolvedQuotas.extended_unlocked ? (
                <p className="text-slate-600 dark:text-slate-400">
                  {t('sellerPromo.extendedProgressHint', {
                    threshold: String(resolvedQuotas.extended_threshold_days ?? 30),
                    products: String(resolvedQuotas.extended_product_limit ?? 20),
                    images: String(resolvedQuotas.extended_max_images ?? 9),
                  })}
                </p>
              ) : null}
            </div>
            {subRole === 'OWNER' && !resolvedLifecycle.is_unlimited && (
              <button
                type="button"
                onClick={() => setActiveTab('promo_extension')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('sellerPromo.goToExtensionBtn')}</span>
              </button>
            )}
          </div>

          {/* Search, Collection & Status Filter Toolbar */}
          {products.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 bg-card border border-border rounded-2xl p-3">
              <div className="sm:col-span-5 relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder={t('sellerProductEditor.searchProductsPlaceholder')}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-border bg-background text-xs focus:outline-none focus:border-primary"
                />
              </div>

              <div className="sm:col-span-4">
                <select
                  value={productCollectionFilter}
                  onChange={(e) => setProductCollectionFilter(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl border border-border bg-background text-xs font-medium focus:outline-none focus:border-primary"
                >
                  <option value="">{t('sellerProductEditor.allCollectionsOption')}</option>
                  {shopCategories.map((col) => (
                    <option key={col} value={col}>{col}</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <select
                  value={productStatusFilter}
                  onChange={(e) => setProductStatusFilter(e.target.value as any)}
                  className="w-full px-3 py-1.5 rounded-xl border border-border bg-background text-xs font-medium focus:outline-none focus:border-primary"
                >
                  <option value="ALL">{t('sellerProductEditor.filterAllStatuses')}</option>
                  <option value="SELLING">{t('sellerProductEditor.filterSelling')}</option>
                  <option value="PAUSED">{t('sellerProductEditor.filterPaused')}</option>
                  <option value="OUT_OF_STOCK">{t('sellerProductEditor.filterOutOfStock')}</option>
                </select>
              </div>
            </div>
          )}

          {loadingProducts ? (
            <div className="py-12 text-center text-muted-foreground">{t('sellerCenterExt.loadingProducts')}</div>
          ) : products.length === 0 ? (
            <div className="py-12 text-center bg-card border border-border rounded-2xl px-4">
              <Package className="w-12 h-12 text-muted-foreground/40 mx-auto mb-2" />
              <div className="text-sm font-bold">{t('sellerProductEditor.emptyCatalogTitle')}</div>
              <p className="text-xs text-muted-foreground mt-1 mb-4 max-w-md mx-auto">
                {t('sellerProductEditor.emptyCatalogDesc')}
              </p>
              <button
                type="button"
                onClick={handleOpenCreateProductModal}
                className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
              >
                {t('sellerProductEditor.addNewProductBtn')}
              </button>
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-10 text-center bg-card border border-border rounded-2xl text-xs text-muted-foreground">
              {t('sellerProductEditor.noFilterMatch')}
            </div>
          ) : (
            <div
              role="region"
              aria-labelledby="seller-products-heading"
              tabIndex={0}
              className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm"
            >
              {/* Rule 9 Single-Screen Table: 34 + 14 + 13 + 13 + 26 = 100% */}
              <table className="table-fixed w-full text-xs text-left">
                <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="p-3 w-[34%]">{t('sellerProductEditor.colProductIndustry')}</th>
                    <th className="p-3 w-[14%] text-right">{t('sellerProductEditor.colPrice')}</th>
                    <th className="p-3 w-[13%] text-center">{t('sellerProductEditor.colStock')}</th>
                    <th className="p-3 w-[13%] text-center">{t('sellerProductEditor.colStatus')}</th>
                    <th className="p-3 w-[26%] text-center">{t('sellerProductEditor.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredProducts.map((p) => {
                    const imgList = Array.isArray(p.images) ? p.images : parseSafeJsonArray<string>(p.images_json);
                    const photoCount = Math.max(imgList.length, p.cover_url ? 1 : 0);
                    const varList = Array.isArray(p.variants) ? p.variants : parseSafeJsonArray<any>(p.variants_json);
                    const fMode = String(
                      p.fulfillment_mode || (String(p.product_type).toLowerCase() === 'physical' ? 'SHIPPING' : 'AUTO_VAULT')
                    ).toUpperCase();
                    const displayStock = resolveSellerProductStockCount(p);
                    const isPaused = Number(p.is_paused || 0) === 1;
                    const isFeatured = Number(p.is_featured || 0) === 1;

                    return (
                      <tr key={p.id} className={`hover:bg-muted/30 ${isPaused ? 'opacity-70' : ''}`}>
                        <td className="p-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="relative w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-border bg-muted">
                              <img
                                src={resolveProductCoverImage(p)}
                                alt={p.name || ''}
                                onError={(e) => {
                                  const el = e.currentTarget;
                                  if (!el.dataset.fb) {
                                    el.dataset.fb = '1';
                                    el.src = PHYSICAL_DEFAULT_IMAGE_URL;
                                  }
                                }}
                                className="w-full h-full object-cover"
                              />
                              <span
                                className="absolute bottom-0 right-0 px-1 py-0.2 bg-black/75 text-white text-[8px] font-bold rounded-tl"
                                title={t('sellerProductEditor.photoCountTooltip', { count: photoCount })}
                              >
                                {photoCount}/10
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                {isFeatured && (
                                  <Star className="w-3 h-3 text-amber-500 fill-amber-500 shrink-0" aria-hidden="true" />
                                )}
                                <span className={`inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold shrink-0 ${
                                  fMode === 'EXTERNAL_LINK'
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                    : fMode === 'SHIPPING'
                                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                      : fMode === 'MANUAL_SERVICE'
                                        ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30'
                                        : 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/30'
                                }`}>
                                  {fMode === 'EXTERNAL_LINK'
                                    ? (p.external_platform && p.external_platform !== 'OTHER_EXTERNAL'
                                        ? p.external_platform
                                        : t('externalLink.otherExternalLabel'))
                                    : fMode === 'SHIPPING'
                                      ? t('sellerProductEditor.modeBadgeShipping')
                                      : fMode === 'MANUAL_SERVICE'
                                        ? t('sellerProductEditor.modeBadgeService')
                                        : t('sellerProductEditor.modeBadgeAuto')}
                                </span>
                                {p.is_affiliate === 1 && (
                                  <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold shrink-0 bg-purple-500/15 text-purple-600 dark:text-purple-400 border border-purple-500/30">
                                    {t('sellerCenterExt.resellerBadge')}
                                  </span>
                                )}
                                <span className="font-bold truncate" title={p.name}>{p.name}</span>
                              </div>
                              <div className="text-[11px] text-muted-foreground truncate flex items-center gap-1.5 mt-0.5">
                                <span className="truncate">{p.category_name || p.game_name || t('sellerProductEditor.generalCategory')}</span>
                                {p.shop_category && (
                                  <span className="px-1.5 py-0.2 rounded bg-primary/10 text-primary text-[9px] font-semibold shrink-0">
                                    {p.shop_category}
                                  </span>
                                )}
                                {p.sku && (
                                  <span className="font-mono text-[10px] opacity-80 shrink-0">SKU:{p.sku}</span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-3 text-right font-bold text-foreground">
                          <div>{formatSellerAmount(p.price_core)}</div>
                          {Number(p.original_price_core || 0) > Number(p.price_core || 0) && (
                            <div className="text-[10px] text-muted-foreground line-through">
                              {formatSellerAmount(p.original_price_core)}
                            </div>
                          )}
                          {varList.length > 0 && (
                            <div className="text-[10px] text-primary font-semibold">
                              {t('sellerProductEditor.variantCountBadge', { count: varList.length })}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          {fMode === 'EXTERNAL_LINK' ? (
                            <div className="flex flex-col items-center gap-0.5">
                              <span className="px-2 py-0.5 rounded-full font-bold text-[11px] bg-sky-500/10 text-sky-600 dark:text-sky-400">
                                {t('externalLink.clicksCountBadge', { count: Number(p.outbound_click_count || 0) })}
                              </span>
                              {p.external_domain && (
                                <span className="text-[10px] font-mono text-muted-foreground truncate max-w-full" title={p.external_domain}>
                                  ↗ {p.external_domain}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                              displayStock > (p.low_stock_threshold || 2)
                                ? 'bg-emerald-500/10 text-emerald-500'
                                : displayStock > 0
                                ? 'bg-amber-500/10 text-amber-500'
                                : 'bg-destructive/10 text-destructive'
                            }`}>
                              {displayStock > 0
                                ? t('sellerCenter.physicalStockBadge', { count: displayStock })
                                : t('sellerCenter.physicalOutOfStockBadge')}
                            </span>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              p.status === 'APPROVED'
                                ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                                : p.status === 'PENDING_REVIEW'
                                ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                                : 'bg-destructive/10 text-destructive border border-destructive/20'
                            }`}>
                              {p.status === 'APPROVED' ? t('sellerCenterExt.statusApproved') : p.status === 'PENDING_REVIEW' ? t('sellerCenterExt.statusPending') : t('sellerCenterExt.statusRejected')}
                            </span>
                            {p.status === 'REJECTED' && p.reject_reason && (
                              <span
                                className="text-[10px] text-destructive max-w-[140px] truncate"
                                title={p.reject_reason}
                              >
                                {p.reject_reason}
                              </span>
                            )}
                            {isPaused && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-500/15 text-slate-500">
                                {t('sellerProductEditor.pausedBadge')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1 flex-wrap">
                            {p.is_affiliate !== 1 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleFeaturedProduct(p)}
                                  className={`p-1 rounded-lg border text-[10px] cursor-pointer ${
                                    isFeatured
                                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-500'
                                      : 'border-border hover:bg-muted text-muted-foreground'
                                  }`}
                                  title={t('sellerProductEditor.pinFeaturedLabel')}
                                  aria-label={t('sellerProductEditor.pinFeaturedLabel')}
                                >
                                  <Star className={`w-3 h-3 ${isFeatured ? 'fill-current' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleTogglePauseProduct(p)}
                                  className="p-1 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                                  title={isPaused ? t('sellerProductEditor.resumeProductBtn') : t('sellerProductEditor.pauseProductBtn')}
                                  aria-label={isPaused ? t('sellerProductEditor.resumeProductBtn') : t('sellerProductEditor.pauseProductBtn')}
                                >
                                  {isPaused ? <PlayCircle className="w-3 h-3 text-emerald-500" /> : <PauseCircle className="w-3 h-3" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateProduct(p)}
                                  className="p-1 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                                  title={t('sellerProductEditor.duplicateBtn')}
                                  aria-label={t('sellerProductEditor.duplicateBtn')}
                                >
                                  <Copy className="w-3 h-3" />
                                </button>
                              </>
                            )}
                            {fMode === 'AUTO_VAULT' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedProductId(p.id);
                                  setActiveTab('codes');
                                }}
                                className="px-2 py-0.5 rounded-lg bg-muted hover:bg-muted/80 text-[10px] font-semibold whitespace-nowrap cursor-pointer"
                              >
                                {t('sellerCenterExt.vaultShortBtn')}
                              </button>
                            )}
                            {p.is_affiliate !== 1 && (
                              <>
                                {fMode !== 'EXTERNAL_LINK' && (
                                  <button
                                    type="button"
                                    onClick={() => setResellModalProduct(p)}
                                    className="px-1.5 py-0.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-semibold flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                                    title={t('sellerAffiliate.resellSettingsTitle')}
                                  >
                                    <Share2 className="w-2.5 h-2.5 shrink-0" />
                                    <span>{t('sellerCenterExt.resellShortBtn')}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditProductModal(p)}
                                  className="px-1.5 py-0.5 rounded-lg border border-border hover:bg-muted text-foreground text-[10px] font-semibold flex items-center gap-0.5 whitespace-nowrap cursor-pointer"
                                  title={t('sellerCenter.editProductTitle')}
                                >
                                  <Edit2 className="w-2.5 h-2.5 shrink-0" />
                                  <span>{t('sellerCenter.editProductBtn')}</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p)}
                              disabled={deletingProductId === p.id}
                              className="p-1 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50/70 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-[10px] font-semibold flex items-center justify-center whitespace-nowrap disabled:opacity-50 cursor-pointer transition-colors"
                              title={t('sellerCenter.deleteProductBtn')}
                              aria-label={t('sellerCenter.deleteProductBtn')}
                            >
                              <Trash2 className="w-3 h-3 shrink-0" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 2b: Shop Vouchers & Custom Storefront Collections + Digital Pick-Your-Own Bundles */}
      {activeTab === 'vouchers' && (
        <div className="space-y-6">
          <SellerVouchersManager
            seller={sellerData}
            getHeaders={getHeaders}
            onSellerUpdated={(nextSeller) => setSellerData(nextSeller)}
            onNotify={(msg) => setSuccessMsg(msg)}
          />
          <React.Suspense fallback={null}>
            <SellerDigitalBundlesPanel products={products as any} />
          </React.Suspense>
        </div>
      )}

      {/* Tab 2c: Self-Serve Sponsored Slots & Daily Auction (Lazy-Loaded) */}
      {activeTab === 'sponsored' && (
        <React.Suspense
          fallback={
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 animate-pulse space-y-3">
              <div className="h-6 w-56 rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-28 w-full rounded-xl bg-slate-100 dark:bg-slate-800/70" />
            </div>
          }
        >
          <SellerSponsoredManager onNotify={(msg: string) => setSuccessMsg(msg)} />
        </React.Suspense>
      )}

      {/* Tab 3: Codes & Restock (§5.2) */}
      {activeTab === 'codes' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold whitespace-nowrap">{t('sellerCenterExt.selectProductLabel')}</label>
              <select
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value);
                  fetchCodes(e.target.value);
                }}
                className="px-3 py-1.5 rounded-xl border border-border bg-background text-xs font-medium focus:outline-none focus:border-primary max-w-xs"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({t('sellerCenterExt.stockCountOption', { count: p.in_stock_count })})
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => setShowAddCodesModal(true)}
              className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1.5 shadow-sm shrink-0"
            >
              <Plus className="w-4 h-4" /> {t('sellerCenterExt.addCodesToVaultBtn')}
            </button>
          </div>

          {loadingCodes ? (
            <div className="py-12 text-center text-muted-foreground">{t('sellerCenterExt.loadingCodes')}</div>
          ) : codes.length === 0 ? (
            <div className="py-12 text-center bg-card border border-border rounded-2xl">
              <KeyRound className="w-12 h-12 text-muted-foreground/40 mx-auto mb-2" />
              <div className="text-sm font-semibold">{t('sellerCenterExt.emptyVaultTitle')}</div>
              <p className="text-xs text-muted-foreground mt-1 mb-4">{t('sellerCenterExt.emptyVaultDesc')}</p>
              <button
                onClick={() => setShowAddCodesModal(true)}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold"
              >
                {t('sellerCenterExt.depositCodesNowBtn')}
              </button>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
              <table className="table-fixed w-full text-xs text-left">
                <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="p-3 w-[45%]">{t('sellerCenterExt.colVaultCode')}</th>
                    <th className="p-3 w-[20%] text-center">{t('sellerCenterExt.colStatus')}</th>
                    <th className="p-3 w-[20%] text-center">{t('sellerCenterExt.colBatch')}</th>
                    <th className="p-3 w-[15%] text-center">{t('sellerCenterExt.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {codes.map((c) => (
                    <tr key={c.id} className="hover:bg-muted/30">
                      <td className="p-3 font-mono">
                        {revealedCode && revealedCode.id === c.id ? (
                          <span className="font-bold text-primary select-all">{revealedCode.code}</span>
                        ) : (
                          <span className="text-muted-foreground tracking-widest">{c.masked_code}</span>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          c.status === 'IN_STOCK'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : c.status === 'SOLD'
                            ? 'bg-blue-500/10 text-blue-500'
                            : c.status === 'REPORTED'
                            ? 'bg-destructive/10 text-destructive'
                            : 'bg-muted text-muted-foreground'
                        }`}>
                          {c.status === 'IN_STOCK' ? t('sellerCenterExt.codeStatusInStock') : c.status === 'SOLD' ? t('sellerCenterExt.codeStatusSold') : c.status === 'REPORTED' ? t('sellerCenterExt.codeStatusReported') : t('sellerCenterExt.codeStatusReserved')}
                        </span>
                      </td>
                      <td className="p-3 text-center text-muted-foreground font-mono text-[10px]">
                        {c.batch_id}
                      </td>
                      <td className="p-3 text-center">
                        <button
                          onClick={() => handleRevealCode(c.id)}
                          className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground mr-1"
                          title={t('sellerCenterExt.revealCodeTitle')}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {c.status === 'IN_STOCK' && (
                          <button
                            onClick={() => handleDeleteCode(c.id)}
                            className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                            title={t('sellerCenterExt.deleteUnsoldCodeTitle')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Orders, Shipping Tracking & Dispute Resolution (§6.2, §6.3) */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="seller-orders-heading" className="text-base font-bold">{t('sellerCenterExt.ordersListTitle')}</h2>
            <div className="flex items-center gap-2">
              <select
                value={orderFilter}
                onChange={(e) => setOrderFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-border bg-background text-xs font-medium focus:outline-none focus:border-primary"
              >
                <option value="">{t('sellerCenterExt.filterAllStatuses')}</option>
                <option value="PAID">{t('sellerCenterExt.orderStatusPaidOpt')}</option>
                <option value="SHIPPING">{t('sellerProductEditor.orderStatusShipping')}</option>
                <option value="DELIVERED">{t('sellerCenterExt.orderStatusDeliveredOpt')}</option>
                <option value="REPORTED">{t('sellerCenterExt.orderStatusReportedOpt')}</option>
                <option value="REFUNDED">{t('sellerCenterExt.orderStatusRefundedOpt')}</option>
              </select>
            </div>
          </div>

          {loadingOrders ? (
            <div className="py-12 text-center text-muted-foreground">{t('sellerCenterExt.loadingOrders')}</div>
          ) : orders.length === 0 ? (
            <div className="py-12 text-center bg-card border border-border rounded-2xl">
              <ShoppingBag className="w-12 h-12 text-muted-foreground/40 mx-auto mb-2" />
              <div className="text-sm font-semibold">{t('sellerCenterExt.noOrdersTitle')}</div>
              <p className="text-xs text-muted-foreground mt-1">{t('sellerCenterExt.noOrdersDesc')}</p>
            </div>
          ) : (
            <div
              role="region"
              aria-labelledby="seller-orders-heading"
              tabIndex={0}
              className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm"
            >
              {/* Rule 9: 22 + 32 + 15 + 14 + 17 = 100% */}
              <table className="table-fixed w-full text-xs text-left">
                <thead className="bg-muted/50 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="p-3 w-[22%]">{t('sellerCenterExt.colOrderCodeDate')}</th>
                    <th className="p-3 w-[32%]">{t('sellerCenterExt.colProductVariantBuyer')}</th>
                    <th className="p-3 w-[15%] text-right">{t('sellerProductEditor.colPrice')}</th>
                    <th className="p-3 w-[14%] text-center">{t('sellerCenterExt.colStatus')}</th>
                    <th className="p-3 w-[17%] text-center">{t('sellerCenterExt.colOrderActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-muted/30">
                      <td className="p-3">
                        <div className="font-mono font-bold truncate" title={o.order_code}>{o.order_code}</div>
                        <div className="text-[10px] text-muted-foreground">{new Date(o.created_at).toLocaleString(localeTag)}</div>
                        {o.tracking_code && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 font-mono text-[10px] font-bold max-w-full truncate">
                            <Truck className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{o.shipping_carrier ? `${o.shipping_carrier}: ` : ''}{o.tracking_code}</span>
                          </div>
                        )}
                      </td>
                      <td className="p-3 min-w-0">
                        <div className="font-bold truncate" title={o.product_name}>{o.product_name}</div>
                        <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                          {o.selected_variant && (
                            <span className="px-1.5 py-0.2 rounded bg-primary/10 text-primary text-[10px] font-semibold">
                              {o.selected_variant}
                            </span>
                          )}
                          <span className="text-[11px] text-muted-foreground truncate">
                            {t('sellerCenterExt.buyerPrefix')} {o.buyer_name || o.buyer_member_id}
                          </span>
                        </div>
                        {o.buyer_note && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 truncate mt-0.5" title={o.buyer_note}>
                            {t('sellerProductEditor.buyerNotePrefix')}: {o.buyer_note}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-right font-bold text-foreground">
                        <div>{formatSellerAmount(Number(o.price_core || 0))}</div>
                        {Number(o.voucher_discount_core || 0) > 0 && (
                          <div className="text-[10px] text-emerald-500 font-semibold">
                            -{formatSellerAmount(Number(o.voucher_discount_core))} ({o.voucher_code})
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          o.status === 'DELIVERED' || o.status === 'PAID'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : o.status === 'SHIPPING'
                            ? 'bg-sky-500/10 text-sky-500'
                            : o.status === 'REPORTED'
                            ? 'bg-destructive/10 text-destructive animate-pulse'
                            : o.status === 'REFUNDED'
                            ? 'bg-purple-500/10 text-purple-400'
                            : 'bg-muted text-muted-foreground'
                        }`}>
                          {o.status === 'DELIVERED'
                            ? t('sellerCenterExt.orderStatusDeliveredShort')
                            : o.status === 'SHIPPING'
                              ? t('sellerProductEditor.orderStatusShippingShort')
                              : o.status === 'REPORTED'
                                ? t('sellerCenterExt.codeStatusReported')
                                : o.status === 'REFUNDED'
                                  ? t('sellerCenterExt.orderStatusRefundedShort')
                                  : o.status}
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1 flex-wrap">
                          {o.status === 'REPORTED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setResolvingOrder(o);
                                setResolveType('REPLACE_CODE');
                              }}
                              className="px-2 py-1 rounded-lg bg-destructive text-white text-[10px] font-bold shadow-sm cursor-pointer"
                            >
                              {t('sellerCenterExt.resolveBtn')}
                            </button>
                          )}
                          {o.status !== 'REFUNDED' && o.status !== 'EXPIRED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setFulfillingOrder(o);
                                setShipCarrier(o.shipping_carrier || 'GHN');
                                setShipTrackingCode(o.tracking_code || '');
                                setShipFulfillmentNote(o.fulfillment_note || '');
                                setDeliveredContentText('');
                              }}
                              className="px-2 py-1 rounded-lg border border-border hover:bg-muted text-foreground text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Truck className="w-3 h-3 text-primary" />
                              <span>{t('sellerProductEditor.fulfillBtn')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Suspense fallback={null}>
            <SellerBountyProposalsPanel getHeaders={getHeaders} products={products} />
            <div className="mt-4">
              <ZeroResultDemandCard audience="seller" getHeaders={getHeaders} />
            </div>
          </Suspense>
        </div>
      )}

      {/* Tab 4c: Shop Messages Center (/seller#/messages) */}
      {activeTab === 'messages' && sellerData && (
        <Suspense
          fallback={
            <div className="rounded-2xl p-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
              {t('messaging.loadingThread')}
            </div>
          }
        >
          <SellerMessagesTab
            seller={sellerData}
            subRole={subRole}
            onUnreadChanged={onUnreadMessagesChanged}
          />
        </Suspense>
      )}

      {/* Tab 4b: Marketplace Disputes Management (§B) */}
      {activeTab === 'disputes' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-destructive" /> {t('sellerCenterExt.disputesTitle')}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('sellerCenterExt.disputesSubtitle')}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={disputeFilter}
                onChange={(e) => setDisputeFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs font-semibold focus:outline-none"
              >
                <option value="">{t('sellerCenterExt.filterAllStatuses')}</option>
                <option value="OPEN">{t('sellerCenterExt.disputeStatusOpenOpt')}</option>
                <option value="WAITING_SELLER">{t('sellerCenterExt.disputeStatusWaitingOpt')}</option>
                <option value="RESOLVED_REPLACED">{t('sellerCenterExt.disputeStatusReplacedOpt')}</option>
                <option value="RESOLVED_REFUNDED">{t('sellerCenterExt.disputeStatusRefundedOpt')}</option>
                <option value="REJECTED">{t('sellerCenterExt.disputeStatusRejectedOpt')}</option>
              </select>

              <button
                onClick={fetchDisputes}
                disabled={loadingDisputes}
                className="p-2 rounded-xl border border-border bg-card hover:bg-muted text-muted-foreground transition-all"
                title={t('sellerCenterExt.refreshListTitle')}
              >
                <RefreshCw className={`w-4 h-4 ${loadingDisputes ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {loadingDisputes ? (
            <div className="py-16 text-center text-muted-foreground">
              <div className="w-8 h-8 rounded-full border-2 border-primary border-t-transparent animate-spin mx-auto mb-2" />
              <p className="text-xs">{t('sellerCenterExt.loadingDisputes')}</p>
            </div>
          ) : disputes.length === 0 ? (
            <div className="py-16 text-center bg-card border border-border rounded-2xl">
              <CheckCircle2 className="w-12 h-12 text-emerald-500/30 mx-auto mb-2" />
              <div className="text-sm font-semibold">{t('sellerCenterExt.noDisputesTitle')}</div>
              <p className="text-xs text-muted-foreground mt-1">{t('sellerCenterExt.noDisputesDesc')}</p>
            </div>
          ) : (
            <div className="rounded-2xl border border-border overflow-hidden bg-card shadow-sm">
              <table className="table-fixed w-full text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-muted-foreground font-semibold">
                    <th className="w-[22%] p-3 text-left">{t('sellerCenterExt.colOrderPackage')}</th>
                    <th className="w-[20%] p-3 text-left">{t('sellerCenterExt.colBuyerReason')}</th>
                    <th className="w-[28%] p-3 text-left">{t('sellerCenterExt.colDetails')}</th>
                    <th className="w-[15%] p-3 text-center">{t('sellerCenterExt.colStatus')}</th>
                    <th className="w-[15%] p-3 text-center">{t('sellerCenterExt.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {disputes.map((d) => (
                    <tr key={d.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3">
                        <div className="font-mono font-bold text-foreground text-xs">{d.order_code}</div>
                        <div className="text-[10px] font-mono text-primary/80 truncate mt-0.5" title={`${t('sellerCenterExt.disputeIdLabel')} ${d.id}`}>
                          ID: {d.id}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate" title={d.product_name}>
                          {d.product_name}
                        </div>
                        <div className="text-[10px] text-amber-500 font-semibold mt-0.5">
                          {formatSellerAmount(Number(d.price_core || 0))}
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="font-semibold text-foreground truncate" title={d.buyer_username}>
                          {d.buyer_username || t('sellerCenterExt.customerFallback')}
                        </div>
                        <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          d.reason === 'WRONG_CODE'
                            ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                            : d.reason === 'USED_CODE'
                            ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                            : d.reason === 'EXPIRED_CODE'
                            ? 'bg-orange-500/10 text-orange-400 border border-orange-500/20'
                            : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                        }`}>
                          {d.reason === 'WRONG_CODE' ? t('sellerCenterExt.reasonWrongCode') :
                           d.reason === 'USED_CODE' ? t('sellerCenterExt.reasonUsedCode') :
                           d.reason === 'EXPIRED_CODE' ? t('sellerCenterExt.reasonExpiredCode') : t('sellerCenterExt.reasonMisdescribed')}
                        </span>
                      </td>

                      <td className="p-3">
                        {d.detail && (
                          <div className="text-foreground text-[11px] line-clamp-2" title={d.detail}>
                            "{d.detail}"
                          </div>
                        )}
                        {d.seller_response && (
                          <div className="mt-1 text-[10px] text-primary-light bg-muted/40 p-1.5 rounded-lg border border-border/60">
                            <strong>{t('sellerCenterExt.storePrefix')}</strong> {d.seller_response}
                          </div>
                        )}
                        {d.seller_replacement_code && (
                          <div className="mt-0.5 text-[10px] font-mono text-emerald-400">
                            {t('sellerCenterExt.replacementCodePrefix')} {d.seller_replacement_code}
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
                          {d.status === 'OPEN' ? t('sellerCenterExt.disputeStatusPendingResp') :
                           d.status === 'WAITING_SELLER' ? t('sellerCenterExt.disputeStatusResponded') :
                           d.status === 'RESOLVED_REPLACED' ? t('sellerCenterExt.disputeStatusReplacedShort') :
                           d.status === 'RESOLVED_REFUNDED' ? t('sellerCenterExt.disputeStatusRefundedShort') :
                           t('sellerCenterExt.disputeStatusRejectedShort')}
                        </span>
                      </td>

                      <td className="p-3 text-center">
                        {(d.status === 'OPEN' || d.status === 'WAITING_SELLER') ? (
                          <button
                            onClick={() => {
                              setRespondingDispute(d);
                              setDisputeResponseMsg(d.seller_response || '');
                              setDisputeReplacementCode(d.seller_replacement_code || '');
                            }}
                            className="px-2.5 py-1 rounded-xl bg-primary hover:opacity-90 text-primary-foreground text-[11px] font-bold shadow-sm transition-opacity"
                          >
                            {t('sellerCenterExt.respondBtn')}
                          </button>
                        ) : (
                          <span className="text-[11px] text-muted-foreground font-mono">{t('sellerCenterExt.resolvedLabel')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Finance & Withdrawals (Phase 2) */}
      {activeTab === 'finance' && (
        <div className="space-y-6">
          {!platformWalletEnabled && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-500/35 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-extrabold">{t('pw.pausedTitle')}</div>
                <p className="text-[11px] leading-relaxed">
                  {Number(financeData?.balances?.held_core ?? sellerData?.pending_balance_core ?? 0) +
                    Number(financeData?.balances?.available_core ?? sellerData?.available_balance_core ?? 0) >
                  0
                    ? t('pw.financeWindDownNote')
                    : t('pw.sellerPausedTab')}
                </p>
              </div>
            </div>
          )}

          {/* 3 balance buckets */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 rounded-2xl bg-card border border-border">
              <div className="text-xs text-muted-foreground font-medium mb-1">{t('sellerCenterExt.escrowHeldLabel')}</div>
              <div className="text-2xl font-black text-amber-500 flex items-center gap-1.5">
                {Number(financeData?.balances?.held_core ?? sellerData?.pending_balance_core ?? 0).toLocaleString(localeTag)}
                <span className="text-xs font-semibold">Core</span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">
                {t('sellerCenterExt.escrowHeldDesc', { hours: financeData?.config?.hold_hours || 168 })}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border">
              <div className="text-xs text-muted-foreground font-medium mb-1">{t('sellerCenterExt.availablePayoutLabel')}</div>
              <div className="text-2xl font-black text-emerald-500 flex items-center gap-1.5">
                {Number(financeData?.balances?.available_core ?? sellerData?.available_balance_core ?? 0).toLocaleString(localeTag)}
                <span className="text-xs font-semibold">Core</span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">
                {t('sellerCenterExt.availablePayoutDesc')}
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border">
              <div className="text-xs text-muted-foreground font-medium mb-1">{t('sellerCenterExt.totalWithdrawnLabel')}</div>
              <div className="text-2xl font-black text-blue-500 flex items-center gap-1.5">
                {Number(financeData?.balances?.withdrawn_core ?? sellerData?.withdrawn_balance_core ?? 0).toLocaleString(localeTag)}
                <span className="text-xs font-semibold">Core</span>
              </div>
              <p className="text-[11px] text-muted-foreground mt-2">
                {t('sellerCenterExt.totalWithdrawnDesc')}
              </p>
            </div>
          </div>

          {/* Withdrawal action panel & bank account details */}
          <div className="p-5 rounded-2xl bg-card border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Coins className="w-4 h-4 text-primary" /> {t('sellerCenterExt.withdrawToBankTitle')}
              </h4>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('sellerCenterExt.beneficiaryBankLabel')} <span className="font-bold text-foreground">{sellerData?.bank_name || t('sellerCenterExt.notSet')}</span> • {t('sellerCenterExt.accountNoLabel')} <span className="font-mono font-bold text-foreground">{sellerData?.bank_account || '—'}</span> ({sellerData?.bank_account_name || '—'})
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {sellerData?.sub_role ? (
                <span className="text-xs text-muted-foreground italic bg-muted px-3 py-1.5 rounded-xl border border-border">
                  {t('sellerCenterExt.staffNoWithdrawNote')}
                </span>
              ) : (
                <button
                  onClick={() => setShowWithdrawModal(true)}
                  disabled={Number(financeData?.balances?.available_core ?? sellerData?.available_balance_core ?? 0) < 1}
                  className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs flex items-center gap-2 shadow-sm disabled:opacity-50 transition-all hover:bg-primary/90"
                >
                  <ArrowRight className="w-4 h-4" /> {t('sellerCenterExt.requestPayoutBtn')}
                </button>
              )}
            </div>
          </div>

          {/* Withdrawal request history */}
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-border bg-muted/20 font-bold text-xs flex items-center justify-between">
              <span>{t('sellerCenterExt.withdrawalHistoryTitle')}</span>
              <button onClick={fetchSellerFinance} className="text-muted-foreground hover:text-foreground text-[11px] flex items-center gap-1">
                <RefreshCw className={`w-3 h-3 ${loadingFinance ? 'animate-spin' : ''}`} /> {t('sellerCenterExt.refreshBtn')}
              </button>
            </div>
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '22%' }} className="p-3">{t('sellerCenterExt.colTime')}</th>
                  <th style={{ width: '22%' }} className="p-3">{t('sellerCenterExt.colAmountCore')}</th>
                  <th style={{ width: '28%' }} className="p-3">{t('sellerCenterExt.colBeneficiaryAccount')}</th>
                  <th style={{ width: '28%' }} className="p-3 text-right">{t('sellerCenterExt.colStatusNotes')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sellerWithdrawals.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-muted-foreground">
                      {t('sellerCenterExt.noWithdrawalsYet')}
                    </td>
                  </tr>
                ) : (
                  sellerWithdrawals.map((w) => (
                    <tr key={w.id} className="hover:bg-muted/20">
                      <td className="p-3 font-semibold">{new Date(w.created_at).toLocaleString(localeTag)}</td>
                      <td className="p-3 font-bold font-mono text-primary text-sm">
                        {formatSellerAmount(Number(w.amount_core || 0))}
                      </td>
                      <td className="p-3">
                        <div className="font-semibold truncate">{w.bank_name}</div>
                        <div className="text-[10px] text-muted-foreground font-mono truncate">{w.bank_account} ({w.bank_account_name})</div>
                      </td>
                      <td className="p-3 text-right">
                        <div>
                          {w.status === 'PENDING' && <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 font-bold text-[10px] border border-amber-500/20">{t('sellerCenterExt.withdrawStatusPending')}</span>}
                          {w.status === 'APPROVED' && <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 font-bold text-[10px] border border-blue-500/20">{t('sellerCenterExt.withdrawStatusApproved')}</span>}
                          {w.status === 'PAID' && <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 font-bold text-[10px] border border-emerald-500/20">{t('sellerCenterExt.withdrawStatusPaid')}</span>}
                          {w.status === 'REJECTED' && <span className="px-2 py-0.5 rounded-full bg-destructive/10 text-destructive font-bold text-[10px] border border-destructive/20">{t('sellerCenterExt.withdrawStatusRejected')}</span>}
                        </div>
                        {w.review_note && (
                          <div className="text-[10px] text-muted-foreground mt-0.5 truncate" title={w.review_note}>
                            {w.review_note}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Shop financial ledger */}
          <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-border bg-muted/20 font-bold text-xs flex items-center justify-between">
              <span>{t('sellerCenterExt.ledgerTitle')}</span>
              <span className="text-[11px] text-muted-foreground">{t('sellerCenterExt.ledgerSubtitle')}</span>
            </div>
            <table className="table-fixed w-full text-xs text-left">
              <thead className="bg-muted/40 border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground font-bold">
                <tr>
                  <th style={{ width: '20%' }} className="p-3">{t('sellerCenterExt.colTime')}</th>
                  <th style={{ width: '16%' }} className="p-3">{t('sellerCenterExt.colOperation')}</th>
                  <th style={{ width: '18%' }} className="p-3">{t('sellerCenterExt.colChangeCore')}</th>
                  <th style={{ width: '26%' }} className="p-3">{t('sellerCenterExt.colBalancesAfter')}</th>
                  <th style={{ width: '20%' }} className="p-3 text-right">{t('sellerCenterExt.colDescription')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(!financeData?.ledger || financeData.ledger.length === 0) ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-muted-foreground">
                      {t('sellerCenterExt.noLedgerYet')}
                    </td>
                  </tr>
                ) : (
                  financeData.ledger.map((l: any) => (
                    <tr key={l.id} className="hover:bg-muted/20">
                      <td className="p-3 font-semibold">{new Date(l.created_at).toLocaleString(localeTag)}</td>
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
                      </td>
                      <td className="p-3 font-bold font-mono">
                        <span className={l.amount_core >= 0 ? 'text-emerald-500' : 'text-destructive'}>
                          {l.amount_core >= 0 ? `+${formatSellerAmount(Number(l.amount_core || 0))}` : formatSellerAmount(Number(l.amount_core || 0))}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[11px]">
                        <div>{t('sellerCenterExt.ledgerHeldPrefix')} <span className="text-amber-500 font-bold">{Number(l.balance_held_after).toLocaleString(localeTag)}</span></div>
                        <div className="text-[10px] text-muted-foreground">{t('sellerCenterExt.ledgerAvailablePrefix')} <span className="text-emerald-500 font-bold">{Number(l.balance_available_after).toLocaleString(localeTag)}</span> | {t('sellerCenterExt.ledgerWithdrawnPrefix')} {Number(l.balance_withdrawn_after).toLocaleString(localeTag)}</div>
                      </td>
                      <td className="p-3 text-right">
                        <span className="truncate block text-muted-foreground" title={l.reason}>
                          {l.reason}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Withdrawal Request (§8 — AccessibleModalShell Top Layer) */}
      <AccessibleModalShell
        isOpen={showWithdrawModal}
        onClose={() => setShowWithdrawModal(false)}
        disableDismiss={isSubmittingWithdraw}
        labelledBy="seller-withdraw-modal-title"
        panelClassName="w-full max-w-sm max-h-[90dvh] overflow-y-auto p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h4 id="seller-withdraw-modal-title" className="text-base font-bold flex items-center gap-2">
            <Coins className="w-5 h-5 text-primary" /> {t('sellerCenterExt.withdrawModalTitle')}
          </h4>
          <button
            type="button"
            onClick={() => setShowWithdrawModal(false)}
            disabled={isSubmittingWithdraw}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer disabled:opacity-50"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 bg-muted/40 rounded-xl space-y-1.5 text-xs">
          <div className="text-muted-foreground">{t('sellerCenterExt.currentAvailableBalanceLabel')}</div>
          <div className="text-xl font-black text-emerald-500">
            {formatSellerAmount(Number(financeData?.balances?.available_core ?? sellerData?.available_balance_core ?? 0))}
          </div>
          <div className="pt-2 border-t border-border/60 text-[11px] text-muted-foreground">
            {t('sellerCenterExt.beneficiaryAccountLabel')} <span className="font-bold text-foreground">{sellerData?.bank_name}</span> - <span className="font-mono font-bold text-foreground">{sellerData?.bank_account}</span> ({sellerData?.bank_account_name})
          </div>
        </div>

        <form onSubmit={handleRequestWithdraw} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold mb-1">{t('sellerCenterExt.withdrawAmountLabel')}</label>
            <input
              type="number"
              required
              min={1}
              max={Number(financeData?.balances?.available_core ?? sellerData?.available_balance_core ?? 0)}
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
              placeholder={t('sellerCenterExt.withdrawAmountPlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono font-bold text-base focus:outline-none focus:border-primary"
            />
            <span className="text-[10px] text-muted-foreground mt-1 block">
              {t('sellerCenterExt.withdrawExchangeHint', {
                amount: formatCurrency(parseInt(withdrawAmount || '0', 10)),
              })}
            </span>
          </div>

          <div className="p-2.5 bg-primary/10 border border-primary/20 rounded-xl text-[11px] text-primary">
            {t('sellerCenterExt.withdrawThresholdNote', {
              threshold: financeData?.config?.withdraw_approval_threshold_core || 500,
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowWithdrawModal(false)}
              disabled={isSubmittingWithdraw}
              className="px-4 py-2 rounded-xl border border-border font-semibold hover:bg-muted cursor-pointer disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingWithdraw}
              className="px-5 py-2 rounded-xl bg-primary text-primary-foreground font-bold shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {isSubmittingWithdraw ? t('sellerCenterExt.submittingBtn') : t('sellerCenterExt.confirmPayoutBtn')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* Tab 6: Storefront Branding Studio & Staff Subaccounts (§6.5) */}
      {activeTab === 'settings' && (
        <div className="space-y-6 max-w-6xl">
          {subRole === 'OWNER' && sellerData && (
            <SellerStorefrontStudio
              seller={sellerData}
              sepayOnline={Boolean(sepaySummary?.is_enabled && !sepaySummary?.admin_locked)}
              holidayAdminGate={holidayAdminGate}
              getHeaders={getHeaders}
              onUpdated={(updatedSeller, nextGate) => {
                setSellerData(updatedSeller);
                if (nextGate) setHolidayAdminGate(nextGate);
                setSuccessMsg(t('sellerStoreStudio.saveSuccess'));
              }}
            />
          )}

          {subRole === 'OWNER' && sellerData?.slug && (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 max-w-3xl">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Shield className="w-5 h-5 text-emerald-600" />
                  <span>{t('trustBadge.title')}</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('trustBadge.subtitle')}
                </p>
              </div>
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('trustBadge.previewLabel')}
                </div>
                <img
                  src={`/stores/${encodeURIComponent(sellerData.slug)}/trust-badge.svg`}
                  alt={sellerData.name}
                  className="h-[76px] w-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
                />
              </div>
              {(() => {
                const origin = typeof window !== 'undefined' ? window.location.origin : 'https://universal-mall-shop.pages.dev';
                const badgeUrl = `${origin}/stores/${encodeURIComponent(sellerData.slug)}/trust-badge.svg`;
                const storeUrl = `${origin}/gian-hang/${encodeURIComponent(sellerData.slug)}`;
                const htmlSnippet = `<a href="${storeUrl}" target="_blank" rel="noopener"><img src="${badgeUrl}" alt="${sellerData.name}" /></a>`;
                const mdSnippet = `[![${sellerData.name}](${badgeUrl})](${storeUrl})`;
                return (
                  <div className="space-y-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">{t('trustBadge.htmlLabel')}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(htmlSnippet).catch(() => {});
                            setCopiedTrustBadge('html');
                            setTimeout(() => setCopiedTrustBadge(null), 2000);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedTrustBadge === 'html' ? t('trustBadge.copied') : t('trustBadge.copyHtml')}</span>
                        </button>
                      </div>
                      <pre className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-x-auto text-slate-800 dark:text-slate-200">
                        {htmlSnippet}
                      </pre>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">{t('trustBadge.markdownLabel')}</span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(mdSnippet).catch(() => {});
                            setCopiedTrustBadge('md');
                            setTimeout(() => setCopiedTrustBadge(null), 2000);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{copiedTrustBadge === 'md' ? t('trustBadge.copied') : t('trustBadge.copyMarkdown')}</span>
                        </button>
                      </div>
                      <pre className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] overflow-x-auto text-slate-800 dark:text-slate-200">
                        {mdSnippet}
                      </pre>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {subRole === 'OWNER' && sellerData && (
            <Suspense fallback={null}>
              <SellerSaasProCard getHeaders={getHeaders} />
            </Suspense>
          )}

          <div className="p-6 rounded-2xl bg-card border border-border space-y-4 max-w-3xl">
            <h3 className="text-base font-bold flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" /> {t('sellerCenterExt.staffTitle')}
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t('sellerCenterExt.staffDesc')}
            </p>

            <form onSubmit={handleAddSubaccount} className="flex flex-col sm:flex-row gap-3 pt-2">
              <input
                type="email"
                required
                value={newSubEmail}
                onChange={(e) => setNewSubEmail(e.target.value)}
                placeholder={t('sellerCenterExt.staffEmailPlaceholder')}
                className="flex-1 px-3.5 py-2 rounded-xl border border-border bg-background text-xs focus:outline-none focus:border-primary"
              />
              <select
                value={newSubRole}
                onChange={(e: any) => setNewSubRole(e.target.value)}
                className="px-3 py-2 rounded-xl border border-border bg-background text-xs font-medium focus:outline-none focus:border-primary"
              >
                <option value="VIEW_ORDERS">{t('sellerCenterExt.roleViewOrdersOpt')}</option>
                <option value="MANAGE_STOCK">{t('sellerCenterExt.roleManageStockOpt')}</option>
              </select>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-sm shrink-0"
              >
                {t('sellerCenterExt.grantAccessBtn')}
              </button>
            </form>

            <div className="pt-2 divide-y divide-border/60">
              {subaccounts.length === 0 ? (
                <div className="py-4 text-xs text-muted-foreground text-center">{t('sellerCenterExt.noStaffYet')}</div>
              ) : (
                subaccounts.map((sa) => (
                  <div key={sa.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-foreground">{sa.member_email}</div>
                      <div className="text-[11px] text-muted-foreground">{t('sellerCenterExt.rolePrefix')} {sa.role}</div>
                    </div>
                    <button
                      onClick={async () => {
                        if (await appConfirm(t('sellerCenterExt.removeStaffConfirm', { email: sa.member_email }), { tone: 'danger' })) {
                          await fetch(`/api/seller/subaccounts/${sa.id}`, { method: 'DELETE', headers: getHeaders() });
                          fetchSubaccounts();
                        }
                      }}
                      className="p-1 rounded text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 7: AI & API Connect (4-Tier Scientific Hierarchy) */}
      {activeTab === 'api_keys' && (
        <div className="space-y-5 min-w-0">
          {/* Tier 0: Compact HITL Approvals Status Bar (auto-expands on PENDING or #/approvals/:id) */}
          <Suspense fallback={null}>
            <LazyUserAiApprovalsCard compactWhenEmpty />
          </Suspense>

          {/* Tier 1: Quick AI & API Connect Workspace (1-Tap Create & Copy MCP + 3 Clean Tabs) */}
          <div
            data-testid="seller-ai-api-connect-card"
            className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4 min-w-0"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Code2 className="w-5 h-5 text-primary shrink-0" />
                  <span>{t('sellerApiKeys.tabTitle')}</span>
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {t('sellerApiKeys.tabDesc')}
                </p>
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('sellerApiKeysExt.safeReadOnlyDefaultHint')}</span>
                </p>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  data-testid="quick-create-copy-mcp-btn"
                  disabled={isQuickCreatingMcp}
                  onClick={handleQuickCreateAndCopyMcp}
                  className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-primary hover:opacity-95 text-primary-foreground font-bold text-xs inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 transition"
                >
                  {isQuickCreatingMcp ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : copiedMcpConfig && hasLiveSessionKey ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Zap className="w-4 h-4" />
                  )}
                  <span>
                    {isQuickCreatingMcp
                      ? t('sellerApiKeysExt.quickCreateMcpBusy')
                      : hasLiveSessionKey
                        ? copiedMcpConfig
                          ? t('sellerApiKeysExt.mcpCopied')
                          : t('sellerApiKeysExt.copyReadyMcpBtn')
                        : t('sellerApiKeysExt.quickCreateMcpBtn')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowCreateKeyModal(true)}
                  className="w-full sm:w-auto justify-center px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t('sellerApiKeysExt.customCreateKeyBtn')}</span>
                </button>
              </div>
            </div>

            {/* Quick Configuration Bar: Unique X-Device-Id + RAM-only Session Key */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-xs">
              <div className="space-y-1 min-w-0">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  {t('sellerApiKeysExt.deviceIdLabel')}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={mcpDeviceId}
                    onChange={(e) => setMcpDeviceId(e.target.value)}
                    onBlur={() => setMcpDeviceId((prev) => sanitizeDeviceIdInput(prev))}
                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setMcpDeviceId(generateUniqueDeviceId())}
                    title={t('sellerApiKeysExt.deviceIdRefreshTitle')}
                    aria-label={t('sellerApiKeysExt.deviceIdRefreshTitle')}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1 min-w-0">
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  {t('sellerApiKeysExt.sessionKeyLabel')}
                </label>
                {sessionActiveRawKey ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 truncate flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t('sellerApiKeysExt.sessionKeyReadyBadge')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSessionActiveRawKey(null);
                        setManualSessionKeyInput('');
                      }}
                      className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline shrink-0 cursor-pointer"
                    >
                      {t('sellerApiKeysExt.clearSessionKeyBtn')}
                    </button>
                  </div>
                ) : (
                  <input
                    type="password"
                    autoComplete="off"
                    value={manualSessionKeyInput}
                    onChange={(e) => setManualSessionKeyInput(e.target.value)}
                    placeholder={t('sellerApiKeysExt.manualKeyPlaceholder')}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-primary"
                  />
                )}
              </div>
            </div>

            {/* 3 Integration Method Tabs (flex-wrap prevents right-edge clipping on 390px mobile) */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2.5">
              {(
                [
                  { id: 'mcp', label: t('sellerApiKeysExt.tabMcpJson'), icon: Terminal },
                  { id: 'rest', label: t('sellerApiKeysExt.tabRestApi'), icon: Code2 },
                  { id: 'prompt', label: t('sellerApiKeysExt.tabAiPrompt'), icon: Sparkles },
                ] as const
              ).map((item) => {
                const IconComp = item.icon;
                const active = connectMethodTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`connect-method-tab-${item.id}`}
                    onClick={() => setConnectMethodTab(item.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition border whitespace-nowrap ${
                      active
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-700'
                    }`}
                  >
                    <IconComp className="w-3.5 h-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab A: MCP JSON (Default) */}
            {connectMethodTab === 'mcp' && (
              <div className="space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {t('sellerApiKeysExt.mcpEndpointLabel')}:
                    </span>
                    <code className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-primary break-all">
                      {sellerMcpEndpointUrl}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0 max-w-full">
                    <button
                      type="button"
                      data-testid="seller-mcp-test-ping-btn"
                      disabled={isPingingSellerMcp}
                      onClick={handleTestPingSellerMcp}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Zap className={`w-3.5 h-3.5 ${isPingingSellerMcp ? 'animate-spin text-primary' : 'text-emerald-600 dark:text-emerald-400'}`} />
                      <span>{isPingingSellerMcp ? t('sellerApiKeysExt.testPingBusy') : t('sellerApiKeysExt.testPingBtn')}</span>
                    </button>
                    {sellerPingStatus && (
                      <span
                        data-testid="seller-mcp-ping-status"
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                          sellerPingStatus.ok
                            ? 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {sellerPingStatus.ok
                          ? t('sellerApiKeysExt.testPingOk', { ms: sellerPingStatus.latencyMs ?? 1 })
                          : t('sellerApiKeysExt.testPingFailed', { reason: sellerPingStatus.error || 'ERR' })}
                      </span>
                    )}
                    {hasLiveSessionKey ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafely(buildSellerMcpConfigJson(effectiveSessionKey, safeMcpDeviceId));
                          if (ok) {
                            setCopiedMcpConfig(true);
                            setTimeout(() => setCopiedMcpConfig(false), 2500);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedMcpConfig ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedMcpConfig ? t('sellerApiKeysExt.mcpCopied') : t('sellerApiKeysExt.copyReadyMcpBtn')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafely(buildSellerMcpConfigJson('wcg_sk_YOUR_SELLER_API_KEY', safeMcpDeviceId));
                          if (ok) {
                            setCopiedMcpConfig(true);
                            setTimeout(() => setCopiedMcpConfig(false), 2500);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedMcpConfig ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedMcpConfig ? t('sellerApiKeysExt.mcpCopied') : t('sellerApiKeysExt.copyEmptyTemplateBtn')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {!hasLiveSessionKey && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>{t('sellerApiKeysExt.missingKeyWarning')}</span>
                  </div>
                )}

                <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-100 border border-slate-800 text-[11px] font-mono overflow-x-auto max-w-full leading-relaxed">
                  {buildSellerMcpConfigJson(
                    hasLiveSessionKey ? effectiveSessionKey : 'wcg_sk_YOUR_SELLER_API_KEY',
                    safeMcpDeviceId
                  )}
                </pre>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('sellerApiKeysExt.deviceLimitNotice')}
                </p>
              </div>
            )}

            {/* Tab B: REST API / n8n / cURL (fixed wcg_sk_ prefix + live RAM key injection) */}
            {connectMethodTab === 'rest' && (
              <div className="space-y-3 min-w-0 text-xs">
                <p className="text-slate-600 dark:text-slate-400">{t('sellerApiKeys.apiDocsDesc')}</p>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                  <div className="font-bold text-slate-900 dark:text-white">{t('sellerApiKeys.authHeaderTitle')}:</div>
                  <div className="space-y-1 font-mono text-[11px]">
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 break-all">
                      X-Store-Key: {hasLiveSessionKey ? effectiveSessionKey : 'wcg_sk_YOUR_SELLER_API_KEY'}
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 break-all">
                      X-Device-Id: {safeMcpDeviceId}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                    {t('sellerCenterExt.apiRateLimitNote', { docPath: 'docs/STORE_API_GUIDE.md' })}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2 min-w-0">
                    <div className="font-sans font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                      <span>{t('sellerApiKeys.sampleCurlTitle')}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafely(
                            buildSellerRestCurlSample(
                              hasLiveSessionKey ? effectiveSessionKey : 'wcg_sk_YOUR_SELLER_API_KEY',
                              safeMcpDeviceId
                            )
                          );
                          if (ok) {
                            setCopiedRestSnippet('curl');
                            setTimeout(() => setCopiedRestSnippet(null), 2000);
                          }
                        }}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedRestSnippet === 'curl' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{t('sellerApiKeysExt.copyCurlBtn')}</span>
                      </button>
                    </div>
                    <pre className="text-[11px] text-slate-100 bg-slate-950 overflow-x-auto max-w-full p-2.5 rounded-lg">
                      {buildSellerRestCurlSample(
                        hasLiveSessionKey ? effectiveSessionKey : 'wcg_sk_YOUR_SELLER_API_KEY',
                        safeMcpDeviceId
                      )}
                    </pre>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-2 min-w-0">
                    <div className="font-sans font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
                      <span>{t('sellerApiKeys.sampleFetchTitle')}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafely(
                            buildSellerRestFetchSample(
                              hasLiveSessionKey ? effectiveSessionKey : 'wcg_sk_YOUR_SELLER_API_KEY',
                              safeMcpDeviceId
                            )
                          );
                          if (ok) {
                            setCopiedRestSnippet('fetch');
                            setTimeout(() => setCopiedRestSnippet(null), 2000);
                          }
                        }}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedRestSnippet === 'fetch' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                        <span>{t('sellerApiKeysExt.copyFetchBtn')}</span>
                      </button>
                    </div>
                    <pre className="text-[11px] text-slate-100 bg-slate-950 overflow-x-auto max-w-full p-2.5 rounded-lg">
                      {buildSellerRestFetchSample(
                        hasLiveSessionKey ? effectiveSessionKey : 'wcg_sk_YOUR_SELLER_API_KEY',
                        safeMcpDeviceId
                      )}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {/* Tab C: AI Prompt (/llms.txt) */}
            {connectMethodTab === 'prompt' && (
              <div className="space-y-3 min-w-0 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    {t('sellerApiKeysExt.aiPromptDesc')}
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyTextSafely(buildSellerAiPromptSample());
                      if (ok) {
                        setCopiedRestSnippet('prompt');
                        setTimeout(() => setCopiedRestSnippet(null), 2000);
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {copiedRestSnippet === 'prompt' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{t('sellerApiKeysExt.copyPromptBtn')}</span>
                  </button>
                </div>
                <pre
                  style={{ wordBreak: 'normal', overflowWrap: 'anywhere' }}
                  className="p-3.5 rounded-xl bg-slate-950 text-slate-100 border border-slate-800 text-[11px] font-mono overflow-x-auto max-w-full whitespace-pre-wrap leading-relaxed"
                >
                  {buildSellerAiPromptSample()}
                </pre>
              </div>
            )}
          </div>

          {/* Tier 2: Active Keys & Connected Devices Table */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Key className="w-4 h-4 text-primary" />
              {t('sellerApiKeys.tableTitle')}
            </h4>

            {loadingApiKeys ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 animate-pulse">
                {t('common.loading')}
              </div>
            ) : apiKeys.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('sellerApiKeys.noKeys')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-fixed min-w-[760px] lg:min-w-0 w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="w-[15%] py-2.5 px-3 font-semibold overflow-hidden truncate" title={t('sellerApiKeys.colName')}>{t('sellerApiKeys.colName')}</th>
                      <th className="w-[13%] py-2.5 px-3 font-semibold overflow-hidden truncate" title={t('sellerApiKeys.colPrefix')}>{t('sellerApiKeys.colPrefix')}</th>
                      <th className="w-[11%] py-2.5 px-3 font-semibold overflow-hidden truncate" title={t('sellerApiKeys.colScope')}>{t('sellerApiKeys.colScope')}</th>
                      <th className="w-[8%] py-2.5 px-3 font-semibold text-center overflow-hidden truncate" title={t('sellerApiKeysExt.colDevices')}>{t('sellerApiKeysExt.colDevices')}</th>
                      <th className="w-[14%] py-2.5 px-3 font-semibold overflow-hidden truncate" title={t('sellerApiKeys.colLastUsed')}>{t('sellerApiKeys.colLastUsed')}</th>
                      <th className="w-[8%] py-2.5 px-3 font-semibold text-right overflow-hidden truncate" title={t('sellerApiKeys.colCalls')}>{t('sellerApiKeys.colCalls')}</th>
                      <th className="w-[9%] py-2.5 px-3 font-semibold text-center overflow-hidden truncate" title={t('sellerApiKeys.colStatus')}>{t('sellerApiKeys.colStatus')}</th>
                      <th className="w-[22%] py-2.5 px-3 font-semibold text-right overflow-hidden truncate" title={t('sellerApiKeys.colActions')}>{t('sellerApiKeys.colActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {apiKeys.map((k) => {
                      const lastUsedLabel = k.last_used_at
                        ? new Date(k.last_used_at).toLocaleString(localeTag)
                        : t('sellerApiKeys.neverUsed');
                      return (
                      <tr key={k.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-3 overflow-hidden font-bold text-slate-900 dark:text-white">
                          <div className="truncate" title={k.name}>{k.name}</div>
                        </td>
                        <td className="py-3 px-3 overflow-hidden">
                          <code
                            className="inline-block max-w-full truncate align-bottom px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono font-bold text-primary text-[11px]"
                            title={k.key_prefix}
                          >
                            {k.key_prefix}
                          </code>
                        </td>
                        <td className="py-3 px-3 overflow-hidden">
                          {(() => {
                            const scopeStr = String(k.scope || 'READ_ONLY').toUpperCase();
                            const isCsvScope = scopeStr.includes(',');
                            const csvCount = isCsvScope
                              ? scopeStr.split(',').map((s: string) => s.trim()).filter(Boolean).length
                              : 1;
                            const badgeCls =
                              scopeStr === 'FULL'
                                ? 'bg-primary/10 text-primary border border-primary/20'
                                : scopeStr === 'READ_ONLY'
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                                  : isCsvScope
                                    ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20'
                                    : scopeStr === 'PRODUCTS' || scopeStr === 'PRODUCTS_ONLY'
                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20'
                                      : scopeStr === 'CODES'
                                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20'
                                        : 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20';
                            const badgeLabel =
                              scopeStr === 'FULL'
                                ? t('sellerApiKeys.scopeFull')
                                : scopeStr === 'READ_ONLY'
                                  ? t('sellerApiKeys.scopeReadOnly')
                                  : isCsvScope
                                    ? t('sellerApiKeysExt.granularActiveCountBadge', { count: csvCount })
                                    : scopeStr === 'PRODUCTS' || scopeStr === 'PRODUCTS_ONLY'
                                      ? t('sellerApiKeys.scopeProducts')
                                      : scopeStr === 'CODES'
                                        ? t('sellerApiKeysExt.scopeCodes')
                                        : scopeStr === 'ORDERS' || scopeStr === 'ORDERS_ONLY'
                                          ? t('sellerApiKeys.scopeOrders')
                                          : scopeStr;
                            return (
                              <span
                                title={scopeStr}
                                className={`inline-block max-w-full truncate align-bottom px-2 py-0.5 rounded text-[10px] font-semibold ${badgeCls}`}
                              >
                                {badgeLabel}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-3 px-3 overflow-hidden text-center font-mono font-bold text-slate-900 dark:text-white">
                          <button
                            type="button"
                            onClick={() => openKeyDevicesModal(k)}
                            className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-primary/15 hover:text-primary border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-bold transition-colors cursor-pointer"
                            title={t('sellerApiKeysExt.devicesModalTitle')}
                          >
                            {Number(k.connected_devices || 0)}/{Number(k.max_devices || 1)}
                          </button>
                        </td>
                        <td className="py-3 px-3 overflow-hidden text-slate-500 dark:text-slate-400">
                          <div className="truncate" title={lastUsedLabel}>
                            {lastUsedLabel}
                          </div>
                        </td>
                        <td className="py-3 px-3 overflow-hidden text-right font-mono font-bold text-slate-900 dark:text-white">
                          <div className="truncate" title={Number(k.call_count ?? k.calls_count ?? 0).toLocaleString(localeTag)}>
                            {Number(k.call_count ?? k.calls_count ?? 0).toLocaleString(localeTag)}
                          </div>
                        </td>
                        <td className="py-3 px-3 overflow-hidden text-center">
                          {Boolean(k.is_active) ? (
                            <span className="inline-block max-w-full truncate align-bottom px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                              {t('sellerApiKeys.statusActive')}
                            </span>
                          ) : (
                            <span className="inline-block max-w-full truncate align-bottom px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-[10px] font-bold">
                              {t('sellerApiKeys.statusRevoked')}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 overflow-hidden text-right">
                          {Boolean(k.is_active) ? (
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => openKeyDevicesModal(k)}
                                title={t('sellerApiKeysExt.devicesModalTitle')}
                                className="px-2 py-1 rounded-lg border border-primary/30 text-primary hover:bg-primary/10 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Shield className="w-3 h-3" />
                                {t('sellerApiKeysExt.manageDevicesBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRotateApiKey(k.id, k.name)}
                                title={t('sellerApiKeysExt.rotateAndCopyMcpBtn')}
                                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" />
                                {t('sellerApiKeysExt.rotateAndCopyMcpBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRevokeApiKey(k.id, k.name)}
                                title={t('sellerApiKeys.revokeBtn')}
                                className="px-2 py-1 rounded-lg border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                {t('sellerApiKeys.revokeBtn')}
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">
                              {t('sellerApiKeys.statusRevoked')}
                            </span>
                          )}
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Granular Per-Key 10-Scope Toggle Cards (Active Keys Only, Mobile 390px Safe) */}
            {apiKeys.some((k) => Boolean(k.is_active)) && (
              <div
                data-testid="seller-active-keys-granular-permissions"
                className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 min-w-0"
              >
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-primary shrink-0" />
                    <span>{t('sellerApiKeysExt.granularSectionTitle')}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('sellerApiKeysExt.granularSectionDesc')}
                  </p>
                </div>
                <div className="space-y-2.5">
                  {apiKeys
                    .filter((k) => Boolean(k.is_active))
                    .map((k) => (
                      <SellerApiKeyScopeToggles
                        key={`scope-toggles-${k.id}`}
                        apiKey={k}
                        getHeaders={getHeaders}
                        onUpdated={(updated) => {
                          setApiKeys((prev) =>
                            prev.map((row) =>
                              row.id === updated.id
                                ? { ...row, scope: updated.scope, parsed_scopes: updated.parsed_scopes }
                                : row
                            )
                          );
                        }}
                        onNotify={(type, msg) => {
                          if (type === 'success') {
                            setSuccessMsg(msg);
                          } else {
                            setErrorMsg(msg);
                          }
                        }}
                      />
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Tier 3: Collapsible Advanced Settings (Developers: Self-Hosted Remote MCP v2.0.1 + Third-Party Apps) */}
          <div
            data-testid="seller-advanced-integrations-card"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
          >
            <button
              type="button"
              aria-expanded={showAdvancedIntegrations}
              onClick={() => setShowAdvancedIntegrations((v) => !v)}
              className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Settings className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>{t('sellerApiKeysExt.advancedSectionTitle')}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('sellerApiKeysExt.advancedSectionDesc')}
                </p>
              </div>
              <ChevronDown
                className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${showAdvancedIntegrations ? 'rotate-180' : ''}`}
              />
            </button>

            {showAdvancedIntegrations && (
              <div className="p-5 pt-2 space-y-5 border-t border-slate-200 dark:border-slate-800">
                <Suspense fallback={null}>
                  <SellerRemoteMcpCard getHeaders={getHeaders} collapsible defaultExpanded={false} />
                </Suspense>

                <Suspense fallback={null}>
                  <SellerEventWebhookCard getHeaders={getHeaders} />
                </Suspense>

                {/* Authorized Third-Party Applications */}
                <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-3">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary" />
                    {t('sellerApiKeys.thirdPartySectionTitle')}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t('sellerApiKeys.thirdPartySectionDesc')}
                  </p>

                  {loadingApps ? (
                    <div className="py-4 text-center text-xs text-slate-500 animate-pulse">
                      {t('common.loading')}
                    </div>
                  ) : thirdPartyApps.length === 0 ? (
                    <div className="py-4 text-xs text-slate-500 dark:text-slate-400 text-center bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                      {t('sellerApiKeys.noThirdPartyApps')}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {thirdPartyApps.map((app) => (
                        <div key={app.id} className="py-3 flex items-center justify-between text-xs gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                              <span>{app.app_name}</span>
                              <span className="px-2 py-0.5 rounded bg-primary/10 text-primary text-[10px] font-bold">
                                {app.scope}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {t('sellerApiKeys.authorizedAt')}: {new Date(app.created_at).toLocaleString(localeTag)}
                            </div>
                          </div>
                          {app.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              onClick={() => handleRevokeApp(app.id, app.app_name)}
                              className="px-3 py-1 rounded-lg border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-semibold cursor-pointer shrink-0"
                            >
                              {t('sellerApiKeys.revokeAppBtn')}
                            </button>
                          ) : (
                            <span className="text-slate-400 text-[11px] italic shrink-0">
                              {t('sellerApiKeys.statusRevoked')}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 8: Resell & Cross-Shop (§Affiliate) */}
      {activeTab === 'sepay' && (
        <SellerSepayManager
          getHeaders={getHeaders}
          onRefreshSeller={fetchSellerInfoSilent}
        />
      )}

      {activeTab === 'telegram_bot' && (
        <React.Suspense
          fallback={
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
              {t('sellerTelegramBot.loading')}
            </div>
          }
        >
          <SellerTelegramBotManager
            getHeaders={getHeaders}
            onRefreshSeller={fetchSellerInfoSilent}
          />
        </React.Suspense>
      )}

      {activeTab === 'deal_hunter' && (
        <React.Suspense
          fallback={
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 text-center">
              {t('common.loading')}
            </div>
          }
        >
          <SellerDealHunterManager
            getHeaders={getHeaders}
            sellerSlug={sellerData?.slug}
            onRefreshSeller={fetchSellerInfoSilent}
          />
        </React.Suspense>
      )}

      {activeTab === 'billing' && (
        <Suspense
          fallback={
            <div className="p-8 rounded-2xl bg-card border border-border text-center text-xs text-muted-foreground">
              {t('common.loading')}
            </div>
          }
        >
          <SellerDailyBillingManager
            getHeaders={getHeaders}
            onNavigateTab={(nextTab: 'sepay' | 'affiliate') => setActiveTab(nextTab)}
          />
        </Suspense>
      )}

      {activeTab === 'promo_extension' && (
        <Suspense
          fallback={
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
              {t('common.loading')}
            </div>
          }
        >
          <SellerPromoExtensionPanel
            getHeaders={getHeaders}
            sellerData={sellerData}
            effectiveQuotas={resolvedQuotas}
            lifecycle={resolvedLifecycle}
            onRefreshSeller={() => {
              void fetchSellerInfo(true);
            }}
          />
        </Suspense>
      )}

      {activeTab === 'affiliate' && (
        <SellerAffiliateManager
          getHeaders={getHeaders}
          t={t}
          products={products}
          fetchProducts={fetchProducts}
        />
      )}

      {/* Modal: Add / Edit Multi-Category Product (Up to 10 Images, Variants, Specs) */}
      <SellerProductEditorModal
        isOpen={showAddProductModal}
        editingProduct={editingProduct}
        sellerData={sellerData}
        maxImages={resolvedQuotas.max_images_per_product}
        maxOrderPriceCore={resolvedQuotas.max_order_price_core}
        shopCategories={shopCategories}
        getHeaders={getHeaders}
        onClose={() => {
          setShowAddProductModal(false);
          setEditingProduct(null);
        }}
        onSaved={(msg, savedStatus) => {
          if (savedStatus === 'REJECTED') {
            setSuccessMsg('');
            setErrorMsg(msg);
          } else {
            setErrorMsg('');
            setSuccessMsg(msg);
          }
          fetchProducts();
          fetchSellerInfo(true);
        }}
      />

      {/* Modal: Confirm Product Deletion (AccessibleModalShell Top Layer replacing window.confirm) */}
      <AccessibleModalShell
        isOpen={Boolean(pendingDeleteProduct)}
        onClose={() => setPendingDeleteProduct(null)}
        disableDismiss={Boolean(pendingDeleteProduct && deletingProductId === pendingDeleteProduct.id)}
        labelledBy="seller-delete-product-title"
        panelClassName="w-full max-w-md max-h-[90dvh] overflow-y-auto p-6 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-500/40 shadow-2xl space-y-4"
      >
        {pendingDeleteProduct && (
          <>
            <div className="flex items-center justify-between gap-2">
              <h3 id="seller-delete-product-title" className="text-base font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2">
                <Trash2 className="w-5 h-5 shrink-0" />
                <span>{t('sellerCenter.deleteProductTitle')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setPendingDeleteProduct(null)}
                disabled={deletingProductId === pendingDeleteProduct.id}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer disabled:opacity-50"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700">
              {t('sellerCenter.confirmDeleteProduct', { name: pendingDeleteProduct.name || '' })}
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteProduct(null)}
                disabled={deletingProductId === pendingDeleteProduct.id}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {t('sellerCenter.cancelDeleteProductBtn')}
              </button>
              <button
                type="button"
                onClick={confirmDeleteProduct}
                disabled={deletingProductId === pendingDeleteProduct.id}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deletingProductId === pendingDeleteProduct.id
                    ? t('common.loading')
                    : t('sellerCenter.confirmDeleteProductAction')}
                </span>
              </button>
            </div>
          </>
        )}
      </AccessibleModalShell>

      {/* Modal: Update Tracking Number / Manual Service Handover (AccessibleModalShell Top Layer) */}
      <AccessibleModalShell
        isOpen={Boolean(fulfillingOrder)}
        onClose={() => setFulfillingOrder(null)}
        disableDismiss={submittingFulfill}
        labelledBy="seller-fulfill-order-title"
        panelClassName="w-full max-w-md max-h-[90dvh] overflow-y-auto p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        {fulfillingOrder && (
          <>
            <div className="flex items-center justify-between">
              <h3 id="seller-fulfill-order-title" className="text-base font-bold flex items-center gap-2">
                <Truck className="w-5 h-5 text-primary" />
                <span>{t('sellerProductEditor.fulfillModalTitle')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setFulfillingOrder(null)}
                disabled={submittingFulfill}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer disabled:opacity-50"
                aria-label={t('common.close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs bg-muted/60 p-3 rounded-xl space-y-1">
              <div>{t('sellerCenterExt.orderLabel')} <strong className="font-mono">{fulfillingOrder.order_code}</strong></div>
              <div>{t('sellerCenterExt.productLabel')} <strong>{fulfillingOrder.product_name}</strong></div>
              {fulfillingOrder.selected_variant && (
                <div>{t('sellerProductEditor.variantLabel')}: <strong>{fulfillingOrder.selected_variant}</strong></div>
              )}
              {fulfillingOrder.buyer_note && (
                <div>{t('sellerProductEditor.buyerNotePrefix')}: <strong>{fulfillingOrder.buyer_note}</strong></div>
              )}
            </div>

            <form onSubmit={handleFulfillOrder} className="space-y-3.5 text-xs">
              {String(fulfillingOrder.product_type || '').toLowerCase() === 'physical' ? (
                <>
                  <div>
                    <label className="block font-semibold mb-1">{t('sellerProductEditor.carrierLabel')}</label>
                    <select
                      value={shipCarrier}
                      onChange={(e) => setShipCarrier(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                    >
                      <option value="GHN">{t('sellerCenterExt.carrierGhn')}</option>
                      <option value="GHTK">{t('sellerCenterExt.carrierGhtk')}</option>
                      <option value="VIETTEL_POST">Viettel Post</option>
                      <option value="JT_EXPRESS">J&T Express</option>
                      <option value="SPX">SPX Express</option>
                      <option value="SELF_SHIP">{t('sellerProductEditor.selfDeliveryOption')}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">{t('sellerProductEditor.trackingCodeLabel')} *</label>
                    <input
                      type="text"
                      required
                      value={shipTrackingCode}
                      onChange={(e) => setShipTrackingCode(e.target.value)}
                      placeholder="GHN892341290"
                      className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block font-semibold mb-1">{t('sellerProductEditor.manualDeliveryContentLabel')} *</label>
                  <textarea
                    rows={4}
                    required
                    value={deliveredContentText}
                    onChange={(e) => setDeliveredContentText(e.target.value)}
                    placeholder={t('sellerProductEditor.manualDeliveryPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1">{t('sellerProductEditor.fulfillNoteLabel')}</label>
                <input
                  type="text"
                  value={shipFulfillmentNote}
                  onChange={(e) => setShipFulfillmentNote(e.target.value)}
                  placeholder={t('sellerProductEditor.fulfillNotePlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFulfillingOrder(null)}
                  disabled={submittingFulfill}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted font-semibold cursor-pointer disabled:opacity-50"
                >
                  {t('common.close')}
                </button>
                <button
                  type="submit"
                  disabled={submittingFulfill}
                  className="px-5 py-2 rounded-xl bg-primary text-primary-foreground font-bold shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  {submittingFulfill ? t('sellerProductEditor.savingBtn') : t('sellerProductEditor.confirmFulfillBtn')}
                </button>
              </div>
            </form>
          </>
        )}
      </AccessibleModalShell>

      {/* Modal: Import Codes Into Inventory (AccessibleModalShell Top Layer) */}
      <AccessibleModalShell
        isOpen={showAddCodesModal}
        onClose={() => {
          setErrorMsg('');
          setShowAddCodesModal(false);
        }}
        disableDismiss={isSubmittingAddCodes}
        labelledBy="seller-add-codes-title"
        panelClassName="w-full max-w-lg max-h-[90dvh] overflow-y-auto p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 id="seller-add-codes-title" className="text-base font-bold">{t('sellerCenterExt.restockModalTitle')}</h3>
          <button
            type="button"
            onClick={() => { setErrorMsg(''); setShowAddCodesModal(false); }}
            disabled={isSubmittingAddCodes}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer disabled:opacity-50"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleAddCodes} className="space-y-4 text-xs">
          <p className="text-muted-foreground">
            {t('sellerCenterExt.restockModalDesc')}
          </p>

          <textarea
            rows={8}
            required
            value={rawCodesText}
            onChange={(e) => setRawCodesText(e.target.value)}
            placeholder="CODE123&#10;GIFTCODE456&#10;VIP999"
            className="w-full font-mono px-3.5 py-2.5 rounded-xl border border-border bg-background focus:outline-none focus:border-primary whitespace-pre overflow-x-auto"
          />

          <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-foreground">
                {t('sellerCenterExt.restockPreviewCount', { count: parsedCodesPreview.length })}
              </span>
              {parsedCodesPreview.length > 0 && (
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  {t('sellerCenterExt.restockUniqueCount', { count: new Set(parsedCodesPreview).size })}
                </span>
              )}
            </div>
            {parsedCodesPreview.length > 0 && (
              <div className="max-h-24 overflow-y-auto flex flex-wrap gap-1.5">
                {parsedCodesPreview.slice(0, 30).map((codeItem, idx) => (
                  <span
                    key={`${idx}_${codeItem}`}
                    className="px-2 py-0.5 rounded bg-background border border-border font-mono text-[11px] text-foreground"
                  >
                    {idx + 1}. {codeItem}
                  </span>
                ))}
                {parsedCodesPreview.length > 30 && (
                  <span className="text-[11px] text-muted-foreground self-center">
                    +{parsedCodesPreview.length - 30} ...
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => { setErrorMsg(''); setShowAddCodesModal(false); }}
              disabled={isSubmittingAddCodes}
              className="px-4 py-2 rounded-xl border border-border hover:bg-muted font-semibold cursor-pointer disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingAddCodes}
              className="px-5 py-2 rounded-xl bg-primary text-primary-foreground font-bold shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isSubmittingAddCodes ? t('common.loading') : t('sellerCenterExt.depositCodesNowBtn')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* Modal: Resolve Order Error Report (§6.3 — AccessibleModalShell Top Layer) */}
      <AccessibleModalShell
        isOpen={Boolean(resolvingOrder)}
        onClose={() => setResolvingOrder(null)}
        disableDismiss={isSubmittingResolveOrder}
        labelledBy="seller-resolve-order-title"
        panelClassName="w-full max-w-md max-h-[90dvh] overflow-y-auto p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        {resolvingOrder && (
          <>
            <div className="flex items-center justify-between">
              <h3 id="seller-resolve-order-title" className="text-base font-bold text-destructive flex items-center gap-2">
                <ShieldAlert className="w-5 h-5" /> {t('sellerCenterExt.resolveOrderModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setResolvingOrder(null)}
                disabled={isSubmittingResolveOrder}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer disabled:opacity-50"
                aria-label={t('common.close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs bg-muted/60 p-3 rounded-xl space-y-1">
              <div>{t('sellerCenterExt.orderLabel')} <strong>{resolvingOrder.order_code}</strong></div>
              <div>{t('sellerCenterExt.productLabel')} <strong>{resolvingOrder.product_name}</strong></div>
              <div>{t('sellerCenterExt.priceLabel')} <strong>{formatSellerAmount(Number(resolvingOrder.price_core || 0))}</strong></div>
              <div>{t('sellerCenterExt.buyerReasonLabel')} <span className="text-destructive font-semibold">{resolvingOrder.report_reason === 'expired' ? t('sellerCenterExt.reportReasonExpired') : t('sellerCenterExt.reportReasonCannotRedeem')}</span></div>
              {resolvingOrder.report_note && <div>{t('sellerCenterExt.noteLabel')} {resolvingOrder.report_note}</div>}
            </div>

            <form onSubmit={handleResolveOrder} className="space-y-4 text-xs">
              {(() => {
                const payChannelUpper = String(
                  resolvingOrder.payment_channel || resolvingOrder.payment_method || ''
                ).toUpperCase();
                const isDirectGatewayOrder =
                  payChannelUpper.includes('DIRECT_SEPAY') ||
                  payChannelUpper.includes('DIRECT_MOMO') ||
                  payChannelUpper.includes('DIRECT_CRYPTO') ||
                  payChannelUpper.includes('DIRECT_ALIPAY') ||
                  payChannelUpper.includes('DIRECT_UNIVERSAL_QR') ||
                  payChannelUpper.includes('UNIVERSAL_QR') ||
                  payChannelUpper.includes('QR_SEPAY') ||
                  payChannelUpper.includes('MOMO') ||
                  payChannelUpper.includes('CRYPTO_DIRECT') ||
                  payChannelUpper.includes('CRYPTO_USDT') ||
                  payChannelUpper.includes('ALIPAY_DIRECT') ||
                  payChannelUpper.includes('ALIPAY') ||
                  payChannelUpper.includes('ZALOPAY_DIRECT') ||
                  payChannelUpper.includes('VNPAY_DIRECT');
                const hideRefundCore = !platformWalletEnabled && isDirectGatewayOrder;
                return (
                  <div className="space-y-1.5">
                    <label className="block font-semibold">{t('sellerCenterExt.selectResolutionOptionLabel')}</label>
                    <div className={`grid ${hideRefundCore ? 'grid-cols-1' : 'grid-cols-2'} gap-2`}>
                      <button
                        type="button"
                        onClick={() => setResolveType('REPLACE_CODE')}
                        className={`p-3 rounded-xl border text-center font-bold cursor-pointer ${
                          resolveType === 'REPLACE_CODE'
                            ? 'bg-primary/10 border-primary text-primary'
                            : 'border-border bg-background'
                        }`}
                      >
                        {t('sellerCenterExt.autoReplaceCodeBtn')}
                      </button>
                      {!hideRefundCore && (
                        <button
                          type="button"
                          onClick={() => setResolveType('REFUND_CORE')}
                          className={`p-3 rounded-xl border text-center font-bold cursor-pointer ${
                            resolveType === 'REFUND_CORE'
                              ? 'bg-destructive/10 border-destructive text-destructive'
                              : 'border-border bg-background'
                          }`}
                        >
                          {t('sellerCenterExt.refundCoreBtn', { amount: resolvingOrder.price_core })}
                        </button>
                      )}
                    </div>
                    {hideRefundCore && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                        {t('pw.disputeNoRefundCore')}
                      </p>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="block font-semibold mb-1">{t('sellerCenterExt.responseNoteBuyerLabel')}</label>
                <input
                  type="text"
                  value={resolveNote}
                  onChange={(e) => setResolveNote(e.target.value)}
                  placeholder={t('sellerCenterExt.responseNoteBuyerPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setResolvingOrder(null)}
                  disabled={isSubmittingResolveOrder}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted font-semibold cursor-pointer disabled:opacity-50"
                >
                  {t('common.close')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingResolveOrder}
                  className="px-5 py-2 rounded-xl bg-destructive text-white font-bold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingResolveOrder ? t('sellerCenterExt.submittingBtn') : t('sellerCenterExt.confirmResolutionBtn')}
                </button>
              </div>
            </form>
          </>
        )}
      </AccessibleModalShell>

      {/* Modal: Respond to Marketplace Dispute (§B — AccessibleModalShell Top Layer) */}
      <AccessibleModalShell
        isOpen={Boolean(respondingDispute)}
        onClose={() => setRespondingDispute(null)}
        disableDismiss={isSubmittingDisputeResp}
        labelledBy="seller-respond-dispute-title"
        panelClassName="w-full max-w-md max-h-[90dvh] overflow-y-auto p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4 animate-scale-in"
      >
        {respondingDispute && (
          <>
            <div className="flex items-center justify-between">
              <h3 id="seller-respond-dispute-title" className="text-base font-bold flex items-center gap-2 text-foreground">
                <ShieldAlert className="w-5 h-5 text-primary" /> {t('sellerCenterExt.respondDisputeModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setRespondingDispute(null)}
                disabled={isSubmittingDisputeResp}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer disabled:opacity-50"
                aria-label={t('common.close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs bg-muted/60 p-3 rounded-xl space-y-1">
              <div>{t('sellerCenterExt.disputeIdLabel')} <strong className="font-mono text-primary-light">{respondingDispute.id}</strong></div>
              <div>{t('sellerCenterExt.orderLabel')} <strong className="font-mono">{respondingDispute.order_code}</strong> ({formatSellerAmount(Number(respondingDispute.price_core || 0))})</div>
              <div>{t('sellerCenterExt.packageLabel')} <strong>{respondingDispute.product_name}</strong></div>
              <div>{t('sellerCenterExt.customerLabel')} <strong>{respondingDispute.buyer_username || t('sellerCenterExt.customerFallback')}</strong></div>
              <div>{t('sellerCenterExt.disputeReasonLabel')} <span className="text-destructive font-semibold">
                {respondingDispute.reason === 'WRONG_CODE' ? t('sellerCenterExt.disputeReasonWrongFormat') :
                 respondingDispute.reason === 'USED_CODE' ? t('sellerCenterExt.disputeReasonAlreadyUsed') :
                 respondingDispute.reason === 'EXPIRED_CODE' ? t('sellerCenterExt.disputeReasonExpiredCode') : t('sellerCenterExt.disputeReasonWrongDesc')}
              </span></div>
              {respondingDispute.detail && (
                <div className="text-muted-foreground italic">{t('sellerCenterExt.buyerWroteLabel')} "{respondingDispute.detail}"</div>
              )}
            </div>

            <form onSubmit={handleRespondDispute} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold mb-1">{t('sellerCenterExt.responseExplanationLabel')}</label>
                <textarea
                  rows={3}
                  maxLength={1000}
                  required
                  value={disputeResponseMsg}
                  onChange={(e) => setDisputeResponseMsg(e.target.value)}
                  placeholder={t('sellerCenterExt.responseExplanationPlaceholder')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background focus:outline-none focus:border-primary text-xs resize-none"
                />
                <div className="text-[10px] text-muted-foreground text-right mt-0.5">
                  {t('sellerCenterExt.charsCounter', { count: disputeResponseMsg.length, max: 1000 })}
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">{t('sellerCenterExt.attachReplacementCodeLabel')}</label>
                <input
                  type="text"
                  value={disputeReplacementCode}
                  onChange={(e) => setDisputeReplacementCode(e.target.value)}
                  placeholder={t('sellerCenterExt.attachReplacementCodePlaceholder')}
                  className="w-full font-mono px-3.5 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary text-xs"
                />
                <p className="text-[10px] text-muted-foreground mt-1">
                  {t('sellerCenterExt.attachReplacementCodeHint')}
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRespondingDispute(null)}
                  disabled={isSubmittingDisputeResp}
                  className="px-4 py-2 rounded-xl border border-border hover:bg-muted font-semibold cursor-pointer disabled:opacity-50"
                >
                  {t('common.close')}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDisputeResp}
                  className="px-5 py-2 rounded-xl bg-primary text-primary-foreground font-bold shadow-sm disabled:opacity-50 transition-opacity cursor-pointer"
                >
                  {isSubmittingDisputeResp ? t('sellerCenterExt.submittingBtn') : t('sellerCenterExt.submitResponseBtn')}
                </button>
              </div>
            </form>
          </>
        )}
      </AccessibleModalShell>

      {/* Modal: Create New API Key (AccessibleModalShell Top Layer) */}
      <AccessibleModalShell
        isOpen={showCreateKeyModal}
        onClose={() => setShowCreateKeyModal(false)}
        labelledBy="seller-create-api-key-title"
        panelClassName="w-full max-w-md p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 id="seller-create-api-key-title" className="text-base font-bold flex items-center gap-2">
            <Key className="w-5 h-5 text-primary" />
            {t('sellerApiKeys.modalCreateTitle')}
          </h3>
          <button
            type="button"
            onClick={() => setShowCreateKeyModal(false)}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            aria-label={t('sellerApiKeys.cancelBtn')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreateApiKey} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold mb-1">
              {t('sellerApiKeys.keyNameLabel')} *
            </label>
            <input
              type="text"
              required
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder={t('sellerApiKeys.keyNamePlaceholder')}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-primary text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">
              {t('sellerApiKeys.scopeLabel')}
            </label>
            <select
              value={newKeyScope}
              onChange={(e: any) => setNewKeyScope(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-primary text-xs font-medium"
            >
              <option value="READ_ONLY">{t('sellerApiKeysExt.scopeOptReadOnly')}</option>
              <option value="PRODUCTS">{t('sellerApiKeys.scopeProducts')}</option>
              <option value="CODES">{t('sellerApiKeysExt.scopeCodes')}</option>
              <option value="ORDERS">{t('sellerApiKeys.scopeOrders')}</option>
              <option value="VOUCHERS">{t('sellerApiKeysExt.scopeOptVouchers')}</option>
              <option value="BUNDLES">{t('sellerApiKeysExt.scopeOptBundles')}</option>
              <option value="DISPUTES">{t('sellerApiKeysExt.scopeOptDisputes')}</option>
              <option value="MESSAGES">{t('sellerApiKeysExt.scopeOptMessages')}</option>
              <option value="BOUNTIES">{t('sellerApiKeysExt.scopeOptBounties')}</option>
              <option value="AFFILIATE_MARKETING">{t('sellerApiKeysExt.scopeOptAffiliate')}</option>
              <option value="FULL">{t('sellerApiKeys.scopeFull')}</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">
              {t('sellerApiKeysExt.maxDevicesLabel')}
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={newKeyMaxDevices}
              onChange={(e) => setNewKeyMaxDevices(Math.min(50, Math.max(1, parseInt(e.target.value, 10) || 1)))}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-primary text-xs font-mono font-bold"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {t('sellerApiKeysExt.maxDevicesDesc')}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateKeyModal(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-xs cursor-pointer"
            >
              {t('sellerApiKeys.cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={isCreatingKey}
              className="px-5 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-sm disabled:opacity-50 cursor-pointer"
            >
              {isCreatingKey ? t('common.loading') : t('sellerApiKeys.confirmCreateBtn')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* Modal: Show Raw API Key Once & Ready-to-Paste MCP Config (AccessibleModalShell Top Layer) */}
      <AccessibleModalShell
        isOpen={Boolean(generatedRawKeyData)}
        onClose={() => setGeneratedRawKeyData(null)}
        labelledBy="seller-raw-api-key-title"
        panelClassName="w-full max-w-lg max-h-[88vh] overflow-y-auto p-6 rounded-2xl bg-white dark:bg-slate-900 border border-primary/40 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400 min-w-0">
            <CheckCircle2 className="w-6 h-6 shrink-0" />
            <h3 id="seller-raw-api-key-title" className="text-base font-bold text-slate-900 dark:text-white truncate">
              {t('sellerApiKeys.modalNewKeyTitle')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setGeneratedRawKeyData(null)}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer shrink-0"
            aria-label={t('sellerApiKeys.closeModalBtn')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-xl text-rose-700 dark:text-rose-300 text-xs leading-relaxed font-semibold flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{t('sellerApiKeys.modalNewKeyWarning')}</span>
        </div>

        <div className="space-y-3 text-xs">
          <div className="text-slate-600 dark:text-slate-400">
            {t('sellerApiKeys.colName')}: <strong className="text-slate-900 dark:text-white">{generatedRawKeyData?.name}</strong>
          </div>

          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 p-3 rounded-xl">
            {t('sellerApiKeysExt.modalReadyMcpHint')}
          </p>

          <button
            type="button"
            disabled={!generatedRawKeyData?.rawKey}
            onClick={async () => {
              if (!generatedRawKeyData?.rawKey) return;
              const ok = await copyTextSafely(buildSellerMcpConfigJson(generatedRawKeyData.rawKey, safeMcpDeviceId));
              if (ok) {
                setCopiedModalMcp(true);
                setTimeout(() => setCopiedModalMcp(false), 2500);
              }
            }}
            className="w-full px-4 py-2.5 rounded-xl bg-primary hover:opacity-95 text-primary-foreground font-bold text-xs flex items-center justify-center gap-2 shadow-sm disabled:opacity-40 cursor-pointer"
          >
            {copiedModalMcp ? <Check className="w-4 h-4" /> : <Terminal className="w-4 h-4" />}
            <span>{copiedModalMcp ? t('sellerApiKeysExt.mcpCopied') : t('sellerApiKeysExt.copyReadyMcpBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowModalJsonPreview((v) => !v)}
            className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            {showModalJsonPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>
              {showModalJsonPreview
                ? t('sellerApiKeysExt.modalHideJsonPreview')
                : t('sellerApiKeysExt.modalShowJsonPreview')}
            </span>
          </button>

          {showModalJsonPreview && generatedRawKeyData?.rawKey && (
            <pre className="p-3 rounded-xl bg-slate-950 text-slate-100 border border-slate-800 text-[11px] font-mono overflow-x-auto max-w-full leading-relaxed">
              {buildSellerMcpConfigJson(generatedRawKeyData.rawKey, safeMcpDeviceId)}
            </pre>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
            <input
              type="text"
              readOnly
              value={generatedRawKeyData?.rawKey || ''}
              className="flex-1 min-w-0 font-mono text-xs px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-bold focus:outline-none select-all"
            />
            <button
              type="button"
              disabled={!generatedRawKeyData?.rawKey}
              onClick={async () => {
                if (!generatedRawKeyData?.rawKey) return;
                const ok = await copyTextSafely(generatedRawKeyData.rawKey);
                if (ok) {
                  setCopiedKey(true);
                  setTimeout(() => setCopiedKey(false), 2500);
                }
              }}
              className="shrink-0 justify-center px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-bold text-xs inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer transition"
            >
              {copiedKey ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  {t('sellerApiKeys.copied')}
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  {t('sellerApiKeys.copyBtn')}
                </>
              )}
            </button>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={() => setGeneratedRawKeyData(null)}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs shadow hover:opacity-90 cursor-pointer"
          >
            {t('sellerApiKeys.closeModalBtn')}
          </button>
        </div>
      </AccessibleModalShell>

      {/* Modal: Manage Devices & max_devices Limit for Shop API Key */}
      <AccessibleModalShell
        isOpen={Boolean(devicesModalKey)}
        onClose={() => setDevicesModalKey(null)}
        labelledBy="seller-api-key-devices-title"
        panelClassName="w-full max-w-xl max-h-[85vh] p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 flex flex-col space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3 gap-3">
          <div className="min-w-0">
            <h3 id="seller-api-key-devices-title" className="text-sm font-bold flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary shrink-0" />
              <span className="truncate">{t('sellerApiKeysExt.devicesModalTitle')}: {devicesModalKey?.name}</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t('sellerApiKeysExt.devicesSlotLabel', {
                used: keyDevices.length,
                max: Number(devicesModalKey?.max_devices || editingMaxDevices || 1),
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDevicesModalKey(null)}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="flex-1 space-y-1">
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
              {t('sellerApiKeysExt.maxDevicesLabel')}
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={editingMaxDevices}
              onChange={(e) => setEditingMaxDevices(Math.min(50, Math.max(1, parseInt(e.target.value, 10) || 1)))}
              className="w-full sm:w-32 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('sellerApiKeysExt.maxDevicesDesc')}
            </p>
          </div>
          <button
            type="button"
            disabled={savingMaxDevices}
            onClick={handleUpdateKeyMaxDevices}
            className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs shadow-sm disabled:opacity-50 shrink-0"
          >
            {savingMaxDevices ? t('sellerApiKeysExt.savingLimit') : t('sellerApiKeysExt.saveLimitBtn')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {loadingKeyDevices ? (
            <div className="py-8 text-center text-xs text-slate-500 animate-pulse">{t('common.loading')}</div>
          ) : keyDevices.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">{t('sellerApiKeysExt.noDevices')}</div>
          ) : (
            keyDevices.map((dev) => {
              const blocked = Number(dev.is_blocked || 0) === 1;
              return (
                <div
                  key={dev.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{dev.ip_address}</span>
                      {dev.device_id && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[10px]">
                          {dev.device_id}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          blocked
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {blocked ? t('sellerApiKeysExt.deviceBlockedBadge') : t('sellerApiKeysExt.deviceActiveBadge')}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {String(dev.first_seen_at || '').slice(0, 19).replace('T', ' ')} — {String(dev.last_seen_at || '').slice(0, 19).replace('T', ' ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleBlockKeyDevice(dev)}
                      className="px-2.5 py-1 rounded-lg border border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 text-[11px] font-semibold"
                    >
                      {blocked ? t('sellerApiKeysExt.unblockDeviceBtn') : t('sellerApiKeysExt.blockDeviceBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteKeyDevice(dev)}
                      className="px-2.5 py-1 rounded-lg border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{t('sellerApiKeysExt.removeDeviceBtn')}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </AccessibleModalShell>

      {/* Modal: Product Resell Settings (For Suppliers) */}
      <ResellSettingsModal
        product={resellModalProduct}
        isOpen={Boolean(resellModalProduct)}
        onClose={() => setResellModalProduct(null)}
        getHeaders={getHeaders}
        onSuccess={() => {
          setSuccessMsg(t('sellerCenterExt.resellSettingsUpdated'));
          fetchProducts();
        }}
        t={t}
      />
    </div>
  );
};
