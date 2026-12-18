import React, { useState, useEffect, useMemo } from 'react';
import {
  Sparkles,
  KeyRound,
  Shield,
  ShieldAlert,
  Copy,
  Check,
  AlertTriangle,
  Clock,
  Laptop,
  Wallet,
  Trash2,
  Edit2,
  RefreshCw,
  X,
  Ban,
  Activity,
  Lock,
  Zap,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { getStorefrontLocaleTag } from '../i18n/storefrontMultilangText';
import type { UserProfile } from '../types/game';
import { AccessibleModalShell } from './ui/AccessibleModalShell';

const ALL_12_SCOPES = [
  'profile',
  'addresses_wishlist',
  'shopping',
  'reviews',
  'disputes',
  'rewards',
  'digital',
  'messages',
  'peer_market',
  'sponsored_read',
  'notifications',
  'seller',
] as const;

interface UserWalletPermissionsState {
  payment_enabled: boolean;
  auto_approve_pay: boolean;
  wallet_view: boolean;
  wallet_deposit: boolean;
  wallet_pay: boolean;
  seller_withdraw: boolean;
  per_order_spend_limit: number;
  payment_confirmed_at?: string | null;
}

const DEFAULT_WALLET_PERMS: UserWalletPermissionsState = {
  payment_enabled: false,
  auto_approve_pay: false,
  wallet_view: false,
  wallet_deposit: false,
  wallet_pay: false,
  seller_withdraw: false,
  per_order_spend_limit: 0,
  payment_confirmed_at: null,
};

function normalizeWalletPerms(raw: any): UserWalletPermissionsState {
  const paymentEnabled = Boolean(raw?.payment_enabled);
  return {
    payment_enabled: paymentEnabled,
    auto_approve_pay: paymentEnabled && Boolean(raw?.auto_approve_pay),
    wallet_view: paymentEnabled && Boolean(raw?.wallet_view),
    wallet_deposit: paymentEnabled && Boolean(raw?.wallet_deposit),
    wallet_pay: paymentEnabled && Boolean(raw?.wallet_pay),
    seller_withdraw: paymentEnabled && Boolean(raw?.seller_withdraw),
    per_order_spend_limit: paymentEnabled ? Math.max(0, Math.floor(Number(raw?.per_order_spend_limit || 0) || 0)) : 0,
    payment_confirmed_at: typeof raw?.payment_confirmed_at === 'string' ? raw.payment_confirmed_at : null,
  };
}

interface UserAiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  wallet_permissions: UserWalletPermissionsState;
  daily_spend_limit: number;
  daily_spent_today: number;
  daily_spent_date: string;
  daily_withdraw_limit: number;
  daily_withdrawn_today?: number;
  max_devices: number;
  connected_devices: number;
  unacknowledged_alerts: number;
  is_active: boolean;
  call_count: number;
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string;
  last_used_endpoint: string;
  last_used_ip: string;
  created_at: string;
}

interface SecurityAlert {
  id: string;
  key_id: string;
  key_name: string;
  key_prefix: string;
  ip_address: string;
  device_id: string;
  max_devices: number;
  first_alert_at: string;
  email_sent_count: number;
}

interface ApiLog {
  id: string;
  endpoint: string;
  method: string;
  status_code: number;
  ip_address: string;
  device_id: string;
  error_code: string;
  response_summary: string;
  response_time_ms?: number;
  created_at: string;
}

interface ConnectedDevice {
  id: string;
  ip_address: string;
  device_id: string;
  first_seen_at: string;
  last_seen_at: string;
  is_blocked: number;
}

const BUYER_MCP_QUICK_SCOPES = ['profile', 'shopping', 'digital', 'sponsored_read'] as const;
const BUYER_SAFE_DEFAULT_SCOPE_SET = new Set<string>(BUYER_MCP_QUICK_SCOPES);

function generateUniqueBuyerDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(4);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `buyer-ai-${hex}`;
    }
  } catch {}
  return `buyer-ai-${Date.now().toString(16).slice(-8)}`;
}

function sanitizeBuyerDeviceId(raw: string): string {
  const clean = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .slice(0, 64);
  return clean || generateUniqueBuyerDeviceId();
}

interface UserAiKeysManagerProps {
  currentUser: UserProfile | null;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  isDarkMode?: boolean;
}

export const UserAiKeysManager: React.FC<UserAiKeysManagerProps> = ({
  currentUser,
  onShowToast,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const locale = getStorefrontLocaleTag(language);

  const [keys, setKeys] = useState<UserAiKey[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlert[]>([]);
  const [accountSecurity, setAccountSecurity] = useState<{ auth_mode: 'password' | 'oauth'; email: string }>({
    auth_mode: 'password',
    email: currentUser?.email || '',
  });
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'active' | 'revoked'>('active');

  // Modals state (all rendered via Top-Layer <AccessibleModalShell>)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingKey, setEditingKey] = useState<UserAiKey | null>(null);
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [sessionRawBuyerKey, setSessionRawBuyerKey] = useState<string | null>(null);
  const [buyerMcpDeviceId, setBuyerMcpDeviceId] = useState<string>(() => generateUniqueBuyerDeviceId());
  const [isQuickCreatingBuyerMcp, setIsQuickCreatingBuyerMcp] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedBuyerMcpJson, setCopiedBuyerMcpJson] = useState(false);
  const [isPingingBuyerMcp, setIsPingingBuyerMcp] = useState(false);
  const [buyerPingStatus, setBuyerPingStatus] = useState<{ ok: boolean; latencyMs?: number; error?: string } | null>(null);
  const [expandedScopesByKey, setExpandedScopesByKey] = useState<Record<string, boolean>>({});
  const [togglingScopeKey, setTogglingScopeKey] = useState<Record<string, boolean>>({});

  // In-app confirm modal (Top-Layer dialog)
  const [confirmState, setConfirmState] = useState<{
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  // Logs & Devices modals
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [activeLogsKey, setActiveLogsKey] = useState<UserAiKey | null>(null);
  const [logs, setLogs] = useState<ApiLog[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  const [showDevicesModal, setShowDevicesModal] = useState(false);
  const [activeDevicesKey, setActiveDevicesKey] = useState<UserAiKey | null>(null);
  const [devices, setDevices] = useState<ConnectedDevice[]>([]);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);

  // Form states
  const [formName, setFormName] = useState('');
  const [formExpiresAt, setFormExpiresAt] = useState('');
  const [formMaxDevices, setFormMaxDevices] = useState(1);
  const [formScopes, setFormScopes] = useState<string[]>([...ALL_12_SCOPES]);
  const [formWalletPerms, setFormWalletPerms] = useState<UserWalletPermissionsState>({ ...DEFAULT_WALLET_PERMS });
  const [formDailySpendLimit, setFormDailySpendLimit] = useState(500000);
  const [formDailyWithdrawLimit, setFormDailyWithdrawLimit] = useState(1000000);

  // Step-up auth fields (required whenever enabling any payment switch or raising limits)
  const [stepUpPassword, setStepUpPassword] = useState('');
  const [stepUpOauthEmail, setStepUpOauthEmail] = useState('');
  const [stepUpPhrase, setStepUpPhrase] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getAuthToken = () => {
    return (
      (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : '') ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : '') ||
      ''
    );
  };

  const fetchKeys = async () => {
    setIsLoading(true);
    try {
      const token = getAuthToken();
      if (!token) return;
      const res = await fetch('/api/user/ai-keys', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json();
      if (data.success && Array.isArray(data.keys)) {
        setKeys(
          data.keys.map((k: any) => ({
            ...k,
            is_active: Boolean(k.is_active),
            scopes: Array.isArray(k.scopes) ? k.scopes : [],
            wallet_permissions: normalizeWalletPerms(k.wallet_permissions),
          }))
        );
        if (data.account_security) {
          setAccountSecurity({
            auth_mode: data.account_security.auth_mode === 'oauth' ? 'oauth' : 'password',
            email: String(data.account_security.email || currentUser?.email || ''),
          });
        }
      }
    } catch (e) {
      console.warn('Failed to fetch AI keys:', e);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAlerts = async () => {
    try {
      const token = getAuthToken();
      if (!token) return;
      const res = await fetch('/api/user/ai-keys/alerts', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json();
      if (data.success && Array.isArray(data.alerts)) {
        setAlerts(data.alerts);
      }
    } catch (e) {
      console.warn('Failed to fetch security alerts:', e);
    }
  };

  useEffect(() => {
    fetchKeys();
    fetchAlerts();
  }, [currentUser?.id]);

  useEffect(() => {
    return () => {
      setSessionRawBuyerKey(null);
      setCreatedRawKey(null);
    };
  }, []);

  const buyerOriginUrl = useMemo(() => {
    return typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://universal-mall-shop.pages.dev';
  }, []);

  const buyerMcpEndpointUrl = useMemo(() => `${buyerOriginUrl}/api/mcp/buyer`, [buyerOriginUrl]);
  const safeBuyerDeviceId = useMemo(() => sanitizeBuyerDeviceId(buyerMcpDeviceId), [buyerMcpDeviceId]);

  const buildBuyerMcpJson = (userAiKeyValue: string, deviceId = safeBuyerDeviceId) =>
    JSON.stringify(
      {
        mcpServers: {
          'universal-mall-buyer': {
            url: buyerMcpEndpointUrl,
            headers: {
              'X-User-AI-Key': userAiKeyValue,
              'X-Device-Id': sanitizeBuyerDeviceId(deviceId),
            },
          },
        },
      },
      null,
      2
    );

  const copyStringSafely = async (text: string): Promise<boolean> => {
    const clean = String(text || '');
    if (!clean) return false;
    try {
      if (navigator.clipboard?.writeText) {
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

  const handleQuickCreateAndCopyBuyerMcp = async () => {
    if (isQuickCreatingBuyerMcp) return;
    if (sessionRawBuyerKey) {
      const ok = await copyStringSafely(buildBuyerMcpJson(sessionRawBuyerKey, safeBuyerDeviceId));
      if (ok) {
        setCopiedBuyerMcpJson(true);
        setTimeout(() => setCopiedBuyerMcpJson(false), 2500);
      }
      return;
    }
    setIsQuickCreatingBuyerMcp(true);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/user/ai-keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: `Buyer MCP (${safeBuyerDeviceId})`.slice(0, 60),
          scopes: [...BUYER_MCP_QUICK_SCOPES],
          max_devices: 1,
          expires_at: null,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      const rawKey = String(data?.key?.rawKey || '').trim();
      if (data.success && rawKey) {
        setSessionRawBuyerKey(rawKey);
        setCreatedRawKey(rawKey);
        const copied = await copyStringSafely(buildBuyerMcpJson(rawKey, safeBuyerDeviceId));
        if (copied) {
          setCopiedBuyerMcpJson(true);
          setTimeout(() => setCopiedBuyerMcpJson(false), 2500);
        }
        onShowToast(
          t('buyerMcpExt.quickCreateToastTitle'),
          t('buyerMcpExt.quickCreateToastDesc'),
          'success'
        );
        fetchKeys();
      } else {
        onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.createFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
    } finally {
      setIsQuickCreatingBuyerMcp(false);
    }
  };

  const handleTestPingBuyerMcp = async () => {
    if (isPingingBuyerMcp) return;
    setIsPingingBuyerMcp(true);
    setBuyerPingStatus(null);
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'MCP-Protocol-Version': '2025-03-26',
      };
      if (sessionRawBuyerKey) {
        headers['X-User-AI-Key'] = sessionRawBuyerKey;
        headers['X-Device-Id'] = safeBuyerDeviceId;
      } else {
        const token = getAuthToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch('/api/mcp/buyer', {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id: 'buyer-ping', method: 'ping' }),
      });
      const data: any = await res.json().catch(() => ({}));
      const endMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const latencyMs = Math.max(1, Math.round(endMs - startMs));
      if (res.ok && data?.jsonrpc === '2.0' && !data?.error) {
        setBuyerPingStatus({ ok: true, latencyMs });
      } else {
        setBuyerPingStatus({
          ok: false,
          latencyMs,
          error: data?.error?.message || `HTTP ${res.status}`,
        });
      }
    } catch (e: any) {
      setBuyerPingStatus({ ok: false, error: String(e?.message || e) });
    } finally {
      setIsPingingBuyerMcp(false);
    }
  };

  const resetStepUpInputs = () => {
    setStepUpPassword('');
    setStepUpOauthEmail('');
    setStepUpPhrase('');
  };

  const handleOpenCreate = () => {
    setFormName(t('aiApiKeys.defaultKeyName'));
    setFormExpiresAt('');
    setFormMaxDevices(1);
    setFormScopes([...BUYER_MCP_QUICK_SCOPES]);
    setFormWalletPerms({ ...DEFAULT_WALLET_PERMS });
    setFormDailySpendLimit(0);
    setFormDailyWithdrawLimit(0);
    resetStepUpInputs();
    setShowCreateModal(true);
  };

  const handlePatchKeyScopes = async (key: UserAiKey, nextScopes: string[]) => {
    const busyKey = key.id;
    if (togglingScopeKey[busyKey]) return;
    setTogglingScopeKey((prev) => ({ ...prev, [busyKey]: true }));
    const prevScopes = Array.isArray(key.scopes) ? key.scopes : [];
    setKeys((prev) => prev.map((item) => (item.id === key.id ? { ...item, scopes: nextScopes } : item)));
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/user/ai-keys/${key.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ scopes: nextScopes }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const canonicalScopes = Array.isArray(data.scopes) ? data.scopes : nextScopes;
        setKeys((prev) => prev.map((item) => (item.id === key.id ? { ...item, scopes: canonicalScopes } : item)));
        onShowToast(
          t('buyerMcpExt.scopeToggleSuccessTitle'),
          t('buyerMcpExt.scopeToggleSuccessDesc', { name: key.name, count: canonicalScopes.length }),
          'success'
        );
      } else {
        setKeys((prev) => prev.map((item) => (item.id === key.id ? { ...item, scopes: prevScopes } : item)));
        onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.updateFailed'), 'error');
      }
    } catch (e: any) {
      setKeys((prev) => prev.map((item) => (item.id === key.id ? { ...item, scopes: prevScopes } : item)));
      onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
    } finally {
      setTogglingScopeKey((prev) => ({ ...prev, [busyKey]: false }));
    }
  };

  const handleToggleSingleKeyScope = (key: UserAiKey, scopeId: string) => {
    if (togglingScopeKey[key.id]) return;
    const current = Array.isArray(key.scopes) ? key.scopes : [];
    const nextScopes = current.includes(scopeId)
      ? current.filter((s) => s !== scopeId)
      : [...current, scopeId];
    void handlePatchKeyScopes(key, nextScopes);
  };

  const handleOpenEdit = (key: UserAiKey, preEnablePayment = false) => {
    const normalized = normalizeWalletPerms(key.wallet_permissions);
    const nextWallet: UserWalletPermissionsState = preEnablePayment
      ? {
          ...normalized,
          payment_enabled: true,
          wallet_view: true,
        }
      : normalized;

    setEditingKey(key);
    setFormName(key.name);
    setFormExpiresAt(key.expires_at ? key.expires_at.slice(0, 10) : '');
    setFormMaxDevices(key.max_devices || 1);
    setFormScopes(Array.isArray(key.scopes) ? key.scopes : []);
    setFormWalletPerms(nextWallet);
    setFormDailySpendLimit(key.daily_spend_limit || (preEnablePayment ? 500000 : 0));
    setFormDailyWithdrawLimit(key.daily_withdraw_limit || 0);
    resetStepUpInputs();
    setShowEditModal(true);
  };

  // Detect if current edit requires Step-Up Auth (enabling any payment switch or raising any limit)
  const editRequiresStepUp = (() => {
    if (!showEditModal || !editingKey) return false;
    const prev = normalizeWalletPerms(editingKey.wallet_permissions);
    const next = normalizeWalletPerms(formWalletPerms);
    const enablingFlag =
      (!prev.payment_enabled && next.payment_enabled) ||
      (!prev.auto_approve_pay && next.auto_approve_pay) ||
      (!prev.wallet_view && next.wallet_view) ||
      (!prev.wallet_deposit && next.wallet_deposit) ||
      (!prev.wallet_pay && next.wallet_pay) ||
      (!prev.seller_withdraw && next.seller_withdraw);
    const removingPerOrderCap =
      next.payment_enabled &&
      Number(prev.per_order_spend_limit || 0) > 0 &&
      Number(next.per_order_spend_limit || 0) === 0;
    const raisingLimit =
      formDailySpendLimit > Number(editingKey.daily_spend_limit || 0) ||
      formDailyWithdrawLimit > Number(editingKey.daily_withdraw_limit || 0) ||
      Number(next.per_order_spend_limit || 0) > Number(prev.per_order_spend_limit || 0) ||
      removingPerOrderCap;
    return enablingFlag || raisingLimit;
  })();

  const handleQuickTogglePayment = async (key: UserAiKey) => {
    if (!platformWalletEnabled) {
      onShowToast(t('pw.pausedTitle'), t('pw.errPlatformWalletDisabled'), 'error');
      return;
    }
    const currentlyOn = Boolean(key.wallet_permissions?.payment_enabled);
    if (!currentlyOn) {
      // Enabling payment ALWAYS requires opening modal with Step-Up Verification
      handleOpenEdit(key, true);
      return;
    }

    // Turning payment OFF is a fast 1-click safety kill-switch (no password required)
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/user/ai-keys/${key.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          wallet_permissions: { ...DEFAULT_WALLET_PERMS },
        }),
      });
      const data: any = await res.json();
      if (data.success) {
        onShowToast(
          t('aiApiKeys.toastPaymentDisabled'),
          t('aiApiKeys.paymentQuickDisabled', { name: key.name }),
          'success'
        );
        fetchKeys();
      } else {
        onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.updateFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      onShowToast(t('aiApiKeys.toastError'), t('aiApiKeys.keyNameRequired'), 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/user/ai-keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: formName.trim(),
          expires_at: formExpiresAt ? new Date(formExpiresAt).toISOString() : null,
          max_devices: formMaxDevices,
          scopes: formScopes,
        }),
      });

      const data: any = await res.json();
      if (data.success && data.key?.rawKey) {
        setShowCreateModal(false);
        setCreatedRawKey(data.key.rawKey);
        onShowToast(t('aiApiKeys.toastKeyCreated'), data.message, 'success');
        fetchKeys();
      } else {
        onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.createFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingKey) return;

    if (editRequiresStepUp) {
      if (accountSecurity.auth_mode === 'password' && !stepUpPassword.trim()) {
        onShowToast(t('aiApiKeys.toastVerificationRequired'), t('aiApiKeys.stepUpRequiredError'), 'error');
        return;
      }
      if (
        accountSecurity.auth_mode === 'oauth' &&
        (!stepUpOauthEmail.trim() || stepUpPhrase.trim().toUpperCase() !== 'ENABLE_PAYMENT')
      ) {
        onShowToast(t('aiApiKeys.toastVerificationRequired'), t('aiApiKeys.stepUpRequiredError'), 'error');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const token = getAuthToken();
      const payload: Record<string, any> = {
        name: formName.trim(),
        expires_at: formExpiresAt ? new Date(formExpiresAt).toISOString() : null,
        max_devices: formMaxDevices,
        scopes: formScopes,
        wallet_permissions: platformWalletEnabled ? normalizeWalletPerms(formWalletPerms) : { ...DEFAULT_WALLET_PERMS },
        daily_spend_limit: platformWalletEnabled && formWalletPerms.payment_enabled ? formDailySpendLimit : 0,
        daily_withdraw_limit: platformWalletEnabled && formWalletPerms.payment_enabled ? formDailyWithdrawLimit : 0,
      };
      if (editRequiresStepUp) {
        if (accountSecurity.auth_mode === 'password') {
          payload.current_password = stepUpPassword;
        } else {
          payload.oauth_confirm_email = stepUpOauthEmail.trim();
          payload.confirm_phrase = stepUpPhrase.trim().toUpperCase();
        }
      }

      const res = await fetch(`/api/user/ai-keys/${editingKey.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data: any = await res.json();
      if (data.success) {
        setShowEditModal(false);
        resetStepUpInputs();
        onShowToast(
          t('aiApiKeys.toastSuccess'),
          t('aiApiKeys.keyUpdatedSuccess'),
          'success'
        );
        fetchKeys();
      } else {
        onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.updateFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const requestConfirm = (message: string, action: () => Promise<void>) => {
    setConfirmState({ message, onConfirm: action });
  };

  const handleRevokeKey = (key: UserAiKey) => {
    requestConfirm(t('aiApiKeys.revokeConfirm', { name: key.name }), async () => {
      try {
        const token = getAuthToken();
        const res = await fetch(`/api/user/ai-keys/${key.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data: any = await res.json();
        if (data.success) {
          onShowToast(t('aiApiKeys.toastRevoked'), t('aiApiKeys.revokeSuccess'), 'success');
          fetchKeys();
        } else {
          onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.revokeFailed'), 'error');
        }
      } catch (e: any) {
        onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
      }
    });
  };

  const handleRevokeAll = () => {
    requestConfirm(t('aiApiKeys.emergencyRevokeConfirm'), async () => {
      try {
        const token = getAuthToken();
        const res = await fetch('/api/user/ai-keys/revoke-all', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data: any = await res.json();
        if (data.success) {
          onShowToast(
            t('aiApiKeys.toastEmergencyDisconnect'),
            t('aiApiKeys.emergencyRevokeSuccess', { count: data.revokedCount }),
            'success'
          );
          fetchKeys();
        } else {
          onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.revokeAllFailed'), 'error');
        }
      } catch (e: any) {
        onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
      }
    });
  };

  const handleAcknowledgeAlert = async (alertId?: string) => {
    try {
      const token = getAuthToken();
      const res = await fetch('/api/user/ai-keys/alerts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ alertId }),
      });
      const data: any = await res.json();
      if (data.success) {
        onShowToast(t('aiApiKeys.toastConfirmed'), t('aiApiKeys.alertAcknowledged'), 'success');
        fetchAlerts();
        fetchKeys();
      }
    } catch (e) {
      console.warn('Failed to acknowledge alert:', e);
    }
  };

  const handleViewLogs = async (key: UserAiKey) => {
    setActiveLogsKey(key);
    setShowLogsModal(true);
    setIsLoadingLogs(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/user/ai-keys/${key.id}/logs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json();
      if (data.success && Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch (e) {
      console.warn('Failed to fetch logs:', e);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const handleViewDevices = async (key: UserAiKey) => {
    setActiveDevicesKey(key);
    setShowDevicesModal(true);
    setIsLoadingDevices(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/user/ai-keys/${key.id}/devices`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data: any = await res.json();
      if (data.success && Array.isArray(data.devices)) {
        setDevices(data.devices);
      }
    } catch (e) {
      console.warn('Failed to fetch devices:', e);
    } finally {
      setIsLoadingDevices(false);
    }
  };

  const handleRemoveDevice = (deviceRowId: string) => {
    if (!activeDevicesKey) return;
    requestConfirm(t('aiApiKeys.removeDeviceConfirm'), async () => {
      try {
        const token = getAuthToken();
        const res = await fetch(`/api/user/ai-keys/${activeDevicesKey.id}/devices`, {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ deviceRowId }),
        });
        const data: any = await res.json();
        if (data.success) {
          onShowToast(t('aiApiKeys.toastSuccess'), t('aiApiKeys.removeDeviceSuccess'), 'success');
          handleViewDevices(activeDevicesKey);
          fetchKeys();
        } else {
          onShowToast(t('aiApiKeys.toastError'), data.error || t('aiApiKeys.removeDeviceFailed'), 'error');
        }
      } catch (e: any) {
        onShowToast(t('aiApiKeys.toastNetworkError'), String(e?.message || e), 'error');
      }
    });
  };

  const handleCopyText = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const toggleScope = (scope: string) => {
    if (formScopes.includes(scope)) {
      setFormScopes(formScopes.filter((s) => s !== scope));
    } else {
      setFormScopes([...formScopes, scope]);
    }
  };

  const scopeOptions = [
    { id: 'profile', label: t('aiApiKeys.scopeProfile') },
    { id: 'addresses_wishlist', label: t('aiApiKeys.scopeAddressesWishlist') },
    { id: 'shopping', label: t('aiApiKeys.scopeShopping') },
    { id: 'reviews', label: t('aiApiKeys.scopeReviews') },
    { id: 'disputes', label: t('aiApiKeys.scopeDisputes') },
    { id: 'rewards', label: t('aiApiKeys.scopeRewards') },
    { id: 'digital', label: t('aiApiKeys.scopeDigital') },
    { id: 'messages', label: t('aiApiKeys.scopeMessages') },
    { id: 'peer_market', label: t('aiApiKeys.scopePeerMarket') },
    { id: 'sponsored_read', label: t('aiApiKeys.scopeSponsoredRead') },
    { id: 'notifications', label: t('aiApiKeys.scopeNotifications') },
    { id: 'seller', label: t('aiApiKeys.scopeSeller') },
  ];

  const activeKeysList = keys.filter((k) => Boolean(k.is_active));
  const revokedKeysList = keys.filter((k) => !Boolean(k.is_active));

  return (
    <div className="space-y-4">
      {/* 1. Security Alert Banner */}
      {alerts.length > 0 && (
        <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-300 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 space-y-2">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1 text-xs">
              <h4 className="font-bold text-rose-900 dark:text-rose-100">{t('aiApiKeys.securityAlertBannerTitle')}</h4>
              {alerts.map((al) => (
                <p key={al.id} className="mt-1 text-xs text-rose-700 dark:text-rose-300">
                  {t('aiApiKeys.securityAlertBannerDesc', { name: al.key_name, ip: al.ip_address })}
                  <span className="ml-2 font-mono text-[10px] bg-rose-200/70 dark:bg-rose-950/60 px-1.5 py-0.5 rounded">
                    {al.device_id || 'Unknown'} ({al.email_sent_count}/24h)
                  </span>
                </p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => handleAcknowledgeAlert()}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              {t('aiApiKeys.acknowledgeAlert')}
            </button>
          </div>
        </div>
      )}

      {/* 2. Top Header Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">{t('aiApiKeys.tabTitle')}</h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t('aiApiKeys.tabDesc')}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t('aiApiKeys.createBtn')}</span>
          </button>

          {activeKeysList.length > 0 && (
            <button
              type="button"
              onClick={handleRevokeAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-600/10 hover:bg-rose-100 dark:hover:bg-rose-600/20 text-rose-600 dark:text-rose-400 border border-rose-300 dark:border-rose-500/30 text-xs font-bold transition-all cursor-pointer"
              title={t('aiApiKeys.emergencyRevokeAll')}
            >
              <Ban className="w-3.5 h-3.5" />
              <span>{t('aiApiKeys.emergencyRevokeAll')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 2b. 1-Tap Buyer MCP Quick Connect & Test Ping */}
      <div
        data-testid="buyer-mcp-quick-connect-card"
        className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-500/30 space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Zap className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <h4 className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm">
                {t('buyerMcpExt.cardTitle')}
              </h4>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                {t('buyerMcpExt.safePresetBadge')}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {t('buyerMcpExt.cardDesc')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="buyer-quick-create-copy-mcp-btn"
              disabled={isQuickCreatingBuyerMcp}
              onClick={handleQuickCreateAndCopyBuyerMcp}
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
            >
              {isQuickCreatingBuyerMcp ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : copiedBuyerMcpJson ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>
                {isQuickCreatingBuyerMcp
                  ? t('buyerMcpExt.quickCreatingBusy')
                  : copiedBuyerMcpJson
                    ? t('buyerMcpExt.mcpCopied')
                    : sessionRawBuyerKey
                      ? t('buyerMcpExt.copyReadyMcpBtn')
                      : t('buyerMcpExt.quickCreateCopyBtn')}
              </span>
            </button>

            <button
              type="button"
              data-testid="buyer-mcp-test-ping-btn"
              disabled={isPingingBuyerMcp}
              onClick={handleTestPingBuyerMcp}
              className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Activity className={`w-3.5 h-3.5 ${isPingingBuyerMcp ? 'animate-spin text-indigo-500' : 'text-emerald-600 dark:text-emerald-400'}`} />
              <span>{isPingingBuyerMcp ? t('buyerMcpExt.testPingBusy') : t('buyerMcpExt.testPingBtn')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="space-y-1 min-w-0">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
              {t('buyerMcpExt.deviceIdLabel')}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={buyerMcpDeviceId}
                onChange={(e) => setBuyerMcpDeviceId(e.target.value)}
                onBlur={() => setBuyerMcpDeviceId((prev) => sanitizeBuyerDeviceId(prev))}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setBuyerMcpDeviceId(generateUniqueBuyerDeviceId())}
                title={t('buyerMcpExt.deviceIdRefreshTitle')}
                aria-label={t('buyerMcpExt.deviceIdRefreshTitle')}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="space-y-1 min-w-0">
            <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
              {t('buyerMcpExt.endpointLabel')}
            </span>
            <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <code className="font-mono text-[11px] text-indigo-700 dark:text-indigo-400 break-all">
                {buyerMcpEndpointUrl}
              </code>
              {buyerPingStatus && (
                <span
                  data-testid="buyer-mcp-ping-status"
                  className={`ml-auto px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    buyerPingStatus.ok
                      ? 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {buyerPingStatus.ok
                    ? t('buyerMcpExt.testPingOk', { ms: buyerPingStatus.latencyMs ?? 1 })
                    : t('buyerMcpExt.testPingFailed', { reason: buyerPingStatus.error || 'ERR' })}
                </span>
              )}
            </div>
          </div>
        </div>

        {sessionRawBuyerKey && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-[11px]">
            <span className="font-semibold text-emerald-800 dark:text-emerald-300">
              {t('buyerMcpExt.sessionKeyReady')}
            </span>
            <button
              type="button"
              onClick={() => setSessionRawBuyerKey(null)}
              className="font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
            >
              {t('buyerMcpExt.clearSessionKey')}
            </button>
          </div>
        )}
      </div>

      {/* Hard-blocked security notice */}
      <div className="p-2.5 rounded-lg bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
        <Lock className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
        <span>{t('aiApiKeys.hardBlockedNotice')}</span>
      </div>

      {/* 3. Sub Tabs (Active / Revoked) */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('active')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'active'
              ? 'bg-indigo-600 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/50'
          }`}
        >
          <span>{t('aiApiKeys.activeKeys')}</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/15 dark:bg-slate-900">
            {activeKeysList.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('revoked')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'revoked'
              ? 'bg-slate-700 text-white'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/50'
          }`}
        >
          <span>{t('aiApiKeys.revokedKeys')}</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-black/15 dark:bg-slate-900">
            {revokedKeysList.length}
          </span>
        </button>

        <button
          type="button"
          onClick={fetchKeys}
          className="ml-auto p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          aria-label={t('common.refresh')}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-indigo-500' : ''}`} />
        </button>
      </div>

      {/* 4. Keys List */}
      <div className="space-y-3">
        {isLoading && keys.length === 0 ? (
          <div className="p-6 text-center text-slate-500 dark:text-slate-400 text-xs animate-pulse">
            {t('aiApiKeys.loadingKeys')}
          </div>
        ) : (activeTab === 'active' ? activeKeysList : revokedKeysList).length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-900/40 border border-slate-200 dark:border-slate-800 text-center">
            <KeyRound className="w-7 h-7 text-slate-400 dark:text-slate-600 mx-auto mb-2 opacity-60" />
            <p className="text-slate-600 dark:text-slate-400 text-xs">{t('aiApiKeys.noKeys')}</p>
          </div>
        ) : (
          (activeTab === 'active' ? activeKeysList : revokedKeysList).map((key) => {
            const isKeyActive = Boolean(key.is_active);
            const isExpired = Boolean(key.expires_at && new Date(key.expires_at).getTime() < Date.now());
            const paymentOn = Boolean(key.wallet_permissions?.payment_enabled);
            const autoApproveOn = Boolean(key.wallet_permissions?.auto_approve_pay);
            const keyScopes = Array.isArray(key.scopes) ? key.scopes : [];
            const isScopesExpanded = Boolean(expandedScopesByKey[key.id]);

            return (
              <div
                key={key.id}
                className={`p-4 rounded-xl border transition-all ${
                  !isKeyActive
                    ? 'bg-slate-100/70 dark:bg-slate-950/40 border-slate-200 dark:border-slate-900 opacity-70'
                    : isExpired
                    ? 'bg-amber-50/70 dark:bg-amber-950/15 border-amber-300 dark:border-amber-500/30'
                    : 'bg-white dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-900 dark:text-white text-sm truncate">{key.name}</span>
                      {isKeyActive && !isExpired ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-300/60 dark:border-emerald-500/20">
                          {t('aiApiKeys.statusActive')}
                        </span>
                      ) : isExpired ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-300/60 dark:border-amber-500/20">
                          {t('aiApiKeys.statusExpired')}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-300/60 dark:border-rose-500/20">
                          {t('aiApiKeys.statusRevoked')}
                        </span>
                      )}

                      {platformWalletEnabled && (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                            paymentOn
                              ? 'bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/30'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {paymentOn ? t('aiApiKeys.paymentManualBadgeOn') : t('aiApiKeys.paymentManualBadgeOff')}
                        </span>
                      )}

                      {platformWalletEnabled && key.is_active && (
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                            autoApproveOn
                              ? 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/30'
                              : 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/20'
                          }`}
                        >
                          {autoApproveOn ? t('aiApiKeys.aiAutoApproveOnBadge') : t('aiApiKeys.aiAutoApproveOffBadge')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-indigo-700 dark:text-indigo-400 bg-slate-100 dark:bg-slate-950 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800 truncate">
                        {key.key_prefix}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyText(key.key_prefix)}
                        className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                        title={t('aiApiKeys.copyPrefix')}
                        aria-label={t('aiApiKeys.copyPrefix')}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Manual Payment Master Switch + Actions */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {platformWalletEnabled && key.is_active && !isExpired && (
                      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30">
                        <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                          {t('aiApiKeys.openPaymentSettingsBtn')}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={paymentOn}
                          aria-label={t('aiApiKeys.masterPaymentSwitchLabel')}
                          onClick={() => handleQuickTogglePayment(key)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                            paymentOn ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                              paymentOn ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleViewLogs(key)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <Activity className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                      <span>{t('aiApiKeys.viewLogs')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleViewDevices(key)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <Laptop className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                      <span>{t('aiApiKeys.viewDevices')}</span>
                    </button>

                    {key.is_active && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(key)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Edit2 className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                          <span>{t('aiApiKeys.editBtn')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleRevokeKey(key)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-600/10 hover:bg-rose-100 dark:hover:bg-rose-600/20 text-rose-600 dark:text-rose-400 text-xs font-medium border border-rose-200 dark:border-rose-500/20 transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{t('aiApiKeys.revokeBtn')}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Metrics bar */}
                <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950/60 px-2 py-0.5 rounded">
                    <Laptop className="w-3 h-3" />
                    <span>{t('aiApiKeys.connectedDevices', { current: key.connected_devices, max: key.max_devices })}</span>
                  </span>

                  <span className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950/60 px-2 py-0.5 rounded">
                    <Activity className="w-3 h-3" />
                    <span>{t('aiApiKeys.callCount', { count: key.call_count })}</span>
                  </span>

                  {key.expires_at ? (
                    <span className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950/60 px-2 py-0.5 rounded">
                      <Clock className="w-3 h-3" />
                      <span>{t('aiApiKeys.expiresLabel', { date: key.expires_at.slice(0, 10) })}</span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 bg-emerald-50 dark:bg-slate-950/60 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded">
                      <Clock className="w-3 h-3" />
                      <span>{t('aiApiKeys.neverExpires')}</span>
                    </span>
                  )}

                  {!platformWalletEnabled ? (
                    <span className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 px-2 py-0.5 rounded">
                      <Wallet className="w-3 h-3" />
                      <span>{t('pw.pausedTitle')}</span>
                    </span>
                  ) : paymentOn && key.wallet_permissions.wallet_pay ? (
                    <span className="flex items-center gap-1 bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300/60 dark:border-amber-500/20 px-2 py-0.5 rounded">
                      <Wallet className="w-3 h-3" />
                      <span>
                        {t('aiApiKeys.paymentActiveSummary', {
                          spent: Number(key.daily_spent_today || 0).toLocaleString(locale),
                          limit: Number(key.daily_spend_limit || 0).toLocaleString(locale),
                        })}
                      </span>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded">
                      <Wallet className="w-3 h-3" />
                      <span>{t('aiApiKeys.paymentDisabledLabel')}</span>
                    </span>
                  )}

                  <span className="ml-auto text-slate-500 dark:text-slate-400">
                    {t('aiApiKeys.scopesSelectedCount', { count: keyScopes.length })}
                  </span>
                </div>

                {/* Expandable Granular 12-Scope Permission Toggles (Web Session PATCH) */}
                {isKeyActive && !isExpired && (
                  <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        data-testid={`buyer-key-expand-scopes-${key.id}`}
                        aria-expanded={isScopesExpanded}
                        onClick={() =>
                          setExpandedScopesByKey((prev) => ({ ...prev, [key.id]: !Boolean(prev[key.id]) }))
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/80 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold transition-colors cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>{t('buyerMcpExt.expandPermissionsBtn')}</span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300">
                          {keyScopes.length}/12
                        </span>
                        {isScopesExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>

                      {isScopesExpanded && (
                        <button
                          type="button"
                          disabled={Boolean(togglingScopeKey[key.id])}
                          onClick={() => handlePatchKeyScopes(key, [...BUYER_MCP_QUICK_SCOPES])}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                        >
                          {t('buyerMcpExt.resetSafeDefaultBtn')}
                        </button>
                      )}
                    </div>

                    {isScopesExpanded && (
                      <div
                        data-testid={`buyer-key-scopes-panel-${key.id}`}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2.5"
                      >
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          {t('buyerMcpExt.expandPermissionsDesc')}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {scopeOptions.map((sc) => {
                            const isOn = keyScopes.includes(sc.id);
                            const isSafe = BUYER_SAFE_DEFAULT_SCOPE_SET.has(sc.id);
                            const isBusy = Boolean(togglingScopeKey[key.id]);
                            return (
                              <div
                                key={sc.id}
                                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[11px] font-bold text-slate-900 dark:text-white break-all">
                                      {sc.id}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                        isSafe
                                          ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                                          : 'bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                                      }`}
                                    >
                                      {isSafe ? t('buyerMcpExt.badgeSafe') : t('buyerMcpExt.badgeSensitive')}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                                    {sc.label}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={isOn}
                                  aria-label={`${sc.id} ${sc.label}`}
                                  data-testid={`buyer-scope-toggle-${key.id}-${sc.id}`}
                                  disabled={isBusy}
                                  onClick={() => handleToggleSingleKeyScope(key, sc.id)}
                                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                                    isOn
                                      ? isSafe
                                        ? 'bg-emerald-500'
                                        : 'bg-indigo-600'
                                      : 'bg-slate-300 dark:bg-slate-700'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                                      isOn ? 'translate-x-6' : 'translate-x-1'
                                    }`}
                                  />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* 5. Create / Edit Modal (Top-Layer <dialog>) */}
      <AccessibleModalShell
        isOpen={showCreateModal || showEditModal}
        onClose={() => {
          if (!isSubmitting) {
            setShowCreateModal(false);
            setShowEditModal(false);
          }
        }}
        disableDismiss={isSubmitting}
        labelledBy="user-ai-key-modal-title"
        panelClassName="w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h3 id="user-ai-key-modal-title" className="font-bold text-base text-slate-900 dark:text-white">
              {showCreateModal ? t('aiApiKeys.modalCreateTitle') : t('aiApiKeys.modalEditTitle')}
            </h3>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              if (!isSubmitting) {
                setShowCreateModal(false);
                setShowEditModal(false);
              }
            }}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={showCreateModal ? handleCreateSubmit : handleEditSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">{t('aiApiKeys.keyNameLabel')}</label>
            <input
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder={t('aiApiKeys.keyNamePlaceholder')}
              className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">{t('aiApiKeys.expiresAtLabel')}</label>
              <input
                type="date"
                value={formExpiresAt}
                onChange={(e) => setFormExpiresAt(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 text-xs"
              />
              <p className="text-[10px] text-slate-500 mt-1">{t('aiApiKeys.expiresAtDesc')}</p>
            </div>

            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">{t('aiApiKeys.maxDevicesLabel')}</label>
              <input
                type="number"
                min="1"
                max="50"
                value={formMaxDevices}
                onChange={(e) => setFormMaxDevices(Math.min(50, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40 text-xs"
              />
              <p className="text-[10px] text-slate-500 mt-1">{t('aiApiKeys.maxDevicesDesc')}</p>
            </div>
          </div>

          {/* 12 Full-Account Non-Payment Scopes */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                {t('aiApiKeys.scopesTitle')} ({formScopes.length}/12)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFormScopes([...BUYER_MCP_QUICK_SCOPES])}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[11px] font-bold cursor-pointer"
                >
                  {t('buyerMcpExt.safeDefaultPresetBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setFormScopes([...ALL_12_SCOPES])}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 text-[11px] font-bold cursor-pointer"
                >
                  {t('aiApiKeys.fullAccountPresetBtn')}
                </button>
                <button
                  type="button"
                  onClick={() => setFormScopes([])}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] font-semibold cursor-pointer"
                >
                  {t('aiApiKeys.clearScopesBtn')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-700 dark:text-slate-300">
              {scopeOptions.map((sc) => (
                <label key={sc.id} className="flex items-start gap-2 cursor-pointer p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-900">
                  <input
                    type="checkbox"
                    checked={formScopes.includes(sc.id)}
                    onChange={() => toggleScope(sc.id)}
                    className="mt-0.5 rounded border-slate-400 dark:border-slate-700 text-indigo-600 focus:ring-0"
                  />
                  <span>{sc.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Payment Control Section */}
          {!platformWalletEnabled ? (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-500/30 flex items-start gap-2.5">
              <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200">{t('pw.pausedTitle')}</div>
                <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                  {t('pw.pausedDesc')}
                </p>
              </div>
            </div>
          ) : showCreateModal ? (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-500/30 flex items-start gap-2.5">
              <Shield className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed font-medium">
                {t('aiApiKeys.paymentLockedCreateNotice')}
              </p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-500/30 space-y-3.5">
              {/* Master Payment Switch */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>{t('aiApiKeys.masterPaymentSwitchLabel')}</span>
                  </span>
                  <p className="text-[11px] text-amber-800/90 dark:text-amber-300/80 mt-0.5 leading-relaxed">
                    {t('aiApiKeys.masterPaymentSwitchDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={formWalletPerms.payment_enabled}
                  onClick={() => {
                    const nextOn = !formWalletPerms.payment_enabled;
                    setFormWalletPerms(
                      nextOn
                        ? { ...formWalletPerms, payment_enabled: true, wallet_view: true }
                        : { ...DEFAULT_WALLET_PERMS }
                    );
                    if (nextOn && formDailySpendLimit <= 0) {
                      setFormDailySpendLimit(500000);
                    }
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    formWalletPerms.payment_enabled ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                      formWalletPerms.payment_enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {formWalletPerms.payment_enabled && (
                <>
                  {/* AI Auto-Approve & Pay Switch */}
                  <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-amber-200 dark:border-amber-500/20 flex items-start justify-between gap-3">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">
                        {t('aiApiKeys.autoApproveSwitchLabel')}
                      </span>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {t('aiApiKeys.autoApproveSwitchDesc')}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={formWalletPerms.auto_approve_pay}
                      onClick={() => {
                        const nextAuto = !formWalletPerms.auto_approve_pay;
                        setFormWalletPerms({
                          ...formWalletPerms,
                          auto_approve_pay: nextAuto,
                          wallet_pay: nextAuto ? true : formWalletPerms.wallet_pay,
                        });
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                        formWalletPerms.auto_approve_pay ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                          formWalletPerms.auto_approve_pay ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {/* 4 Payment Sub-Switches */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-slate-800 dark:text-slate-200">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formWalletPerms.wallet_view}
                        onChange={(e) => setFormWalletPerms({ ...formWalletPerms, wallet_view: e.target.checked })}
                        className="rounded border-amber-500 text-amber-600 focus:ring-0"
                      />
                      <span>{t('aiApiKeys.permWalletView')}</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formWalletPerms.wallet_deposit}
                        onChange={(e) => setFormWalletPerms({ ...formWalletPerms, wallet_deposit: e.target.checked })}
                        className="rounded border-amber-500 text-amber-600 focus:ring-0"
                      />
                      <span>{t('aiApiKeys.permWalletDeposit')}</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formWalletPerms.wallet_pay}
                        onChange={(e) => setFormWalletPerms({ ...formWalletPerms, wallet_pay: e.target.checked })}
                        className="rounded border-amber-500 text-amber-600 focus:ring-0"
                      />
                      <span className="font-bold text-amber-800 dark:text-amber-300">{t('aiApiKeys.permWalletPay')}</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={formWalletPerms.seller_withdraw}
                        onChange={(e) => setFormWalletPerms({ ...formWalletPerms, seller_withdraw: e.target.checked })}
                        className="rounded border-amber-500 text-amber-600 focus:ring-0"
                      />
                      <span>{t('aiApiKeys.permSellerWithdraw')}</span>
                    </label>
                  </div>

                  {/* Limits */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-amber-300/60 dark:border-amber-500/20">
                    <div>
                      <label className="block font-bold text-amber-900 dark:text-amber-200 mb-1">
                        {t('aiApiKeys.dailySpendLimitLabel')}
                      </label>
                      <input
                        type="number"
                        step="10000"
                        min="0"
                        value={formDailySpendLimit}
                        onChange={(e) => setFormDailySpendLimit(Math.max(0, parseInt(e.target.value, 10) || 0))}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-amber-400/60 dark:border-amber-500/40 text-slate-900 dark:text-amber-200 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-amber-900 dark:text-amber-200 mb-1">
                        {t('aiApiKeys.perOrderLimitLabel')}
                      </label>
                      <input
                        type="number"
                        step="10000"
                        min="0"
                        value={formWalletPerms.per_order_spend_limit}
                        onChange={(e) =>
                          setFormWalletPerms({
                            ...formWalletPerms,
                            per_order_spend_limit: Math.max(0, parseInt(e.target.value, 10) || 0),
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-amber-400/60 dark:border-amber-500/40 text-slate-900 dark:text-amber-200 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-amber-900 dark:text-amber-200 mb-1">
                        {t('aiApiKeys.dailyWithdrawLimitLabel')}
                      </label>
                      <input
                        type="number"
                        step="10000"
                        min="0"
                        value={formDailyWithdrawLimit}
                        onChange={(e) => setFormDailyWithdrawLimit(Math.max(0, parseInt(e.target.value, 10) || 0))}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-amber-400/60 dark:border-amber-500/40 text-slate-900 dark:text-amber-200 font-mono text-xs"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Step-Up Verification Box */}
              {editRequiresStepUp && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-500/40 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-bold text-rose-900 dark:text-rose-200">{t('aiApiKeys.stepUpTitle')}</h4>
                      <p className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5">{t('aiApiKeys.stepUpDesc')}</p>
                    </div>
                  </div>

                  {accountSecurity.auth_mode === 'password' ? (
                    <div>
                      <label className="block font-bold text-rose-900 dark:text-rose-200 mb-1">
                        {t('aiApiKeys.stepUpPasswordLabel')} *
                      </label>
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        value={stepUpPassword}
                        onChange={(e) => setStepUpPassword(e.target.value)}
                        placeholder={t('aiApiKeys.stepUpPasswordPlaceholder')}
                        className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-500/40 text-slate-900 dark:text-white text-xs"
                      />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div>
                        <label className="block font-bold text-rose-900 dark:text-rose-200 mb-1">
                          {t('aiApiKeys.stepUpOauthEmailLabel', { email: accountSecurity.email || currentUser?.email || '' })} *
                        </label>
                        <input
                          type="email"
                          required
                          value={stepUpOauthEmail}
                          onChange={(e) => setStepUpOauthEmail(e.target.value)}
                          placeholder={accountSecurity.email || currentUser?.email || 'email@example.com'}
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-500/40 text-slate-900 dark:text-white text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-rose-900 dark:text-rose-200 mb-1">
                          {t('aiApiKeys.stepUpOauthPhraseLabel')} *
                        </label>
                        <input
                          type="text"
                          required
                          value={stepUpPhrase}
                          onChange={(e) => setStepUpPhrase(e.target.value)}
                          placeholder="ENABLE_PAYMENT"
                          className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-rose-300 dark:border-rose-500/40 text-slate-900 dark:text-white font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Submit buttons */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                if (!isSubmitting) {
                  setShowCreateModal(false);
                  setShowEditModal(false);
                }
              }}
              className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold cursor-pointer disabled:opacity-40"
            >
              {t('aiApiKeys.cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition-all shadow-sm cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{showCreateModal ? t('aiApiKeys.createBtn') : t('aiApiKeys.saveChanges')}</span>
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* 6. Raw Key Reveal Modal (Shown Once) */}
      <AccessibleModalShell
        isOpen={Boolean(createdRawKey)}
        onClose={() => setCreatedRawKey(null)}
        labelledBy="user-ai-key-reveal-title"
        panelClassName="w-full max-w-lg p-6 rounded-2xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-500/40 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
          <KeyRound className="w-6 h-6" />
          <h3 id="user-ai-key-reveal-title" className="font-bold text-base text-slate-900 dark:text-white">
            {t('aiApiKeys.modalCreateTitle')}
          </h3>
        </div>

        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs space-y-1">
          <h4 className="font-bold flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{t('aiApiKeys.rawKeyWarningTitle')}</span>
          </h4>
          <p className="text-[11px] leading-relaxed">{t('aiApiKeys.rawKeyWarningDesc')}</p>
        </div>

        <div className="space-y-1.5">
          <span className="text-xs text-slate-600 dark:text-slate-400 font-bold block">
            {t('aiApiKeys.secretTokenLabel')}
          </span>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
            <input
              type="text"
              readOnly
              value={createdRawKey || ''}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-emerald-700 dark:text-emerald-400 select-all font-bold"
            />
            <button
              type="button"
              onClick={() => createdRawKey && handleCopyText(createdRawKey)}
              className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey ? t('aiApiKeys.copied') : t('aiApiKeys.copyKey')}</span>
            </button>
          </div>
        </div>

        {createdRawKey && (
          <div className="pt-1">
            <button
              type="button"
              onClick={async () => {
                const ok = await copyStringSafely(buildBuyerMcpJson(createdRawKey, safeBuyerDeviceId));
                if (ok) {
                  setCopiedBuyerMcpJson(true);
                  setTimeout(() => setCopiedBuyerMcpJson(false), 2500);
                }
              }}
              className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedBuyerMcpJson ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedBuyerMcpJson ? t('buyerMcpExt.mcpCopied') : t('buyerMcpExt.copyMcpJsonBtn')}</span>
            </button>
          </div>
        )}

        <div className="pt-2">
          <button
            type="button"
            onClick={() => setCreatedRawKey(null)}
            className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            {t('aiApiKeys.close')}
          </button>
        </div>
      </AccessibleModalShell>

      {/* 7. Logs Modal */}
      <AccessibleModalShell
        isOpen={Boolean(showLogsModal && activeLogsKey)}
        onClose={() => setShowLogsModal(false)}
        labelledBy="user-ai-key-logs-title"
        panelClassName="w-full max-w-2xl max-h-[85vh] p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 flex flex-col space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 id="user-ai-key-logs-title" className="font-bold text-sm flex items-center gap-2">
              <Activity className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <span>{t('aiApiKeys.logsTitle')}: {activeLogsKey?.name}</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{activeLogsKey?.key_prefix}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowLogsModal(false)}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {isLoadingLogs ? (
            <div className="p-8 text-center text-slate-500 text-xs animate-pulse">{t('aiApiKeys.loadingLogs')}</div>
          ) : logs.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">{t('aiApiKeys.noLogs')}</div>
          ) : (
            logs.map((lg) => (
              <div
                key={lg.id}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs gap-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{lg.method}</span>
                    <span className="font-mono text-slate-800 dark:text-slate-200 truncate">{lg.endpoint}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        lg.status_code >= 200 && lg.status_code < 300
                          ? 'bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : 'bg-rose-100 dark:bg-rose-500/10 text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {lg.status_code}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 flex items-center gap-2 flex-wrap">
                    <span>IP: {lg.ip_address}</span>
                    {lg.device_id && <span>Dev: {lg.device_id}</span>}
                    {lg.response_time_ms !== undefined && lg.response_time_ms !== null && lg.response_time_ms > 0 && (
                      <span className="text-amber-600 dark:text-amber-400 font-mono">{lg.response_time_ms}ms</span>
                    )}
                    {lg.error_code && <span className="text-rose-600 dark:text-rose-400 font-bold">[{lg.error_code}]</span>}
                  </div>
                </div>
                <span className="text-[10px] text-slate-500 font-mono shrink-0">
                  {lg.created_at?.slice(0, 19).replace('T', ' ')}
                </span>
              </div>
            ))
          )}
        </div>
      </AccessibleModalShell>

      {/* 8. Devices Modal */}
      <AccessibleModalShell
        isOpen={Boolean(showDevicesModal && activeDevicesKey)}
        onClose={() => setShowDevicesModal(false)}
        labelledBy="user-ai-key-devices-title"
        panelClassName="w-full max-w-xl max-h-[85vh] p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 flex flex-col space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 id="user-ai-key-devices-title" className="font-bold text-sm flex items-center gap-2">
              <Laptop className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>{t('aiApiKeys.devicesTitle')}: {activeDevicesKey?.name}</span>
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {devices.length} / {activeDevicesKey?.max_devices || 1}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowDevicesModal(false)}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {isLoadingDevices ? (
            <div className="p-8 text-center text-slate-500 text-xs animate-pulse">{t('aiApiKeys.loadingDevices')}</div>
          ) : devices.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-xs">{t('aiApiKeys.noDevices')}</div>
          ) : (
            devices.map((dev) => (
              <div
                key={dev.id}
                className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs gap-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Laptop className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span className="font-mono text-slate-900 dark:text-slate-100 font-bold">{dev.ip_address}</span>
                    {dev.device_id && (
                      <span className="text-[10px] font-mono bg-slate-200 dark:bg-slate-900 text-slate-700 dark:text-slate-400 px-1.5 py-0.5 rounded">
                        {dev.device_id}
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {dev.first_seen_at?.slice(0, 19).replace('T', ' ')} — {dev.last_seen_at?.slice(0, 19).replace('T', ' ')}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleRemoveDevice(dev.id)}
                  className="px-2.5 py-1 rounded bg-rose-50 dark:bg-rose-600/10 hover:bg-rose-100 dark:hover:bg-rose-600/20 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/20 text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{t('aiApiKeys.removeDevice')}</span>
                </button>
              </div>
            ))
          )}
        </div>
      </AccessibleModalShell>

      {/* 9. Accessible Confirm Modal (Top-Layer dialog) */}
      <AccessibleModalShell
        isOpen={Boolean(confirmState)}
        onClose={() => {
          if (!isConfirmBusy) setConfirmState(null);
        }}
        disableDismiss={isConfirmBusy}
        labelledBy="user-ai-key-confirm-title"
        panelClassName="w-full max-w-md p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl text-slate-900 dark:text-slate-100 space-y-4"
      >
        <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
          <AlertTriangle className="w-5 h-5" />
          <h3 id="user-ai-key-confirm-title" className="font-bold text-sm text-slate-900 dark:text-white">
            {t('aiApiKeys.confirmModalTitle')}
          </h3>
        </div>
        <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{confirmState?.message}</p>
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isConfirmBusy}
            onClick={() => setConfirmState(null)}
            className="px-3.5 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
          >
            {t('aiApiKeys.cancel')}
          </button>
          <button
            type="button"
            disabled={isConfirmBusy}
            onClick={async () => {
              if (!confirmState) return;
              setIsConfirmBusy(true);
              try {
                await confirmState.onConfirm();
              } finally {
                setIsConfirmBusy(false);
                setConfirmState(null);
              }
            }}
            className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {t('aiApiKeys.confirmModalConfirm')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};
