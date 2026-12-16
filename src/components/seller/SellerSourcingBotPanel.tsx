import React, { useState, useEffect, useCallback } from 'react';
import {
  Radar,
  RefreshCw,
  Save,
  Play,
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Lock,
  Zap,
  Clock,
  KeyRound,
} from 'lucide-react';
import { useLanguage, ensureDomainLocalePacks } from '../../context/LanguageContext';

interface SellerSourcingBotPanelProps {
  getHeaders: () => Record<string, string>;
  onRefreshSeller?: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

type SourcingPublishMode = 'APPROVAL_REQUIRED' | 'AUTO_PUBLISH';
type SourcingAuthType = 'BEARER' | 'API_KEY_HEADER' | 'BASIC' | 'NONE';
type SourcingMarkupType = 'PERCENT' | 'FIXED';
type SourcingDeliveryType = 'AUTO_VAULT' | 'MANUAL_SERVICE' | 'EXTERNAL_LINK';

interface SourcingConfigView {
  id: string;
  seller_id: string;
  source_api_url: string;
  auth_type: SourcingAuthType;
  auth_header_name: string;
  has_credentials: boolean;
  credentials_prefix: string | null;
  publish_mode: SourcingPublishMode;
  markup_type: SourcingMarkupType;
  markup_value: number;
  min_margin_pct: number;
  max_unit_price_core: number;
  daily_publish_limit: number;
  default_category: string;
  default_delivery_type: SourcingDeliveryType;
  is_enabled: boolean;
  admin_locked: boolean;
  admin_lock_reason: string | null;
  last_synced_at: string | null;
  last_sync_status: string | null;
  last_sync_error: string | null;
}

interface SourcingCandidateView {
  id: string;
  external_item_id: string;
  title: string;
  cost_core: number;
  sell_price_core: number;
  stock_count: number;
  category: string;
  delivery_type: string;
  status: 'PENDING_APPROVAL' | 'APPROVED_PUBLISHED' | 'AUTO_PUBLISHED' | 'REJECTED' | 'FAILED';
  published_product_id: string | null;
  error_message: string | null;
  created_at: string;
}

export const SellerSourcingBotPanel: React.FC<SellerSourcingBotPanelProps> = ({
  getHeaders,
  onRefreshSeller,
  onShowToast,
}) => {
  const { t, language, formatCurrency } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [busyCandidateId, setBusyCandidateId] = useState<string | null>(null);

  const [globalPolicy, setGlobalPolicy] = useState({ global_enabled: true, allow_auto_publish: true });
  const [todayPublished, setTodayPublished] = useState(0);
  const [config, setConfig] = useState<SourcingConfigView | null>(null);
  const [candidates, setCandidates] = useState<SourcingCandidateView[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Form fields
  const [sourceApiUrl, setSourceApiUrl] = useState('');
  const [authType, setAuthType] = useState<SourcingAuthType>('BEARER');
  const [authHeaderName, setAuthHeaderName] = useState('Authorization');
  const [apiSecret, setApiSecret] = useState('');
  const [publishMode, setPublishMode] = useState<SourcingPublishMode>('APPROVAL_REQUIRED');
  const [markupType, setMarkupType] = useState<SourcingMarkupType>('PERCENT');
  const [markupValue, setMarkupValue] = useState('15');
  const [minMarginPct, setMinMarginPct] = useState('5');
  const [maxUnitPrice, setMaxUnitPrice] = useState('5000000');
  const [dailyLimit, setDailyLimit] = useState('20');
  const [defaultCategory, setDefaultCategory] = useState('digital_service');
  const [defaultDelivery, setDefaultDelivery] = useState<SourcingDeliveryType>('AUTO_VAULT');
  const [isEnabled, setIsEnabled] = useState(true);

  useEffect(() => {
    ensureDomainLocalePacks(['seller'], language).catch(() => {});
  }, [language]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const headers = getHeaders();
      const [cfgRes, candRes] = await Promise.all([
        fetch('/api/seller/sourcing-config', { headers, credentials: 'include' }),
        fetch('/api/seller/sourcing-candidates?limit=60', { headers, credentials: 'include' }),
      ]);
      const cfgData = (await cfgRes.json().catch(() => null)) as any;
      const candData = (await candRes.json().catch(() => null)) as any;

      if (cfgRes.ok && cfgData?.success) {
        if (cfgData.global_policy) setGlobalPolicy(cfgData.global_policy);
        setTodayPublished(Number(cfgData.today_published_count || 0));
        const c = cfgData.config as SourcingConfigView | null;
        setConfig(c);
        if (c) {
          setSourceApiUrl(c.source_api_url || '');
          setAuthType(c.auth_type || 'BEARER');
          setAuthHeaderName(c.auth_header_name || 'Authorization');
          setPublishMode(c.publish_mode || 'APPROVAL_REQUIRED');
          setMarkupType(c.markup_type || 'PERCENT');
          setMarkupValue(String(c.markup_value ?? 15));
          setMinMarginPct(String(c.min_margin_pct ?? 5));
          setMaxUnitPrice(String(c.max_unit_price_core ?? 5000000));
          setDailyLimit(String(c.daily_publish_limit ?? 20));
          setDefaultCategory(c.default_category || 'digital_service');
          setDefaultDelivery(c.default_delivery_type || 'AUTO_VAULT');
          setIsEnabled(Boolean(c.is_enabled));
        }
      }
      if (candRes.ok && candData?.success && Array.isArray(candData.candidates)) {
        setCandidates(candData.candidates);
      }
    } catch {
      onShowToast?.(t('sellerSourcingBot.toastErrorTitle'), t('sellerSourcingBot.toastLoadFailed'), 'error');
    } finally {
      setLoading(false);
    }
  }, [getHeaders, onShowToast, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        source_api_url: sourceApiUrl.trim(),
        auth_type: authType,
        auth_header_name: authHeaderName.trim() || 'Authorization',
        publish_mode: publishMode,
        markup_type: markupType,
        markup_value: Number(markupValue),
        min_margin_pct: Number(minMarginPct),
        max_unit_price_core: Number(maxUnitPrice),
        daily_publish_limit: Number(dailyLimit),
        default_category: defaultCategory.trim() || 'digital_service',
        default_delivery_type: defaultDelivery,
        is_enabled: isEnabled,
      };
      if (apiSecret.trim()) {
        payload.api_secret = apiSecret.trim();
      }
      const res = await fetch('/api/seller/sourcing-config', {
        method: 'PUT',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as any;
      if (!res.ok || !data?.success) {
        onShowToast?.(t('sellerSourcingBot.toastErrorTitle'), data?.error || t('sellerSourcingBot.toastSaveFailed'), 'error');
        return;
      }
      setApiSecret('');
      setConfig(data.config);
      onShowToast?.(t('sellerSourcingBot.toastSuccessTitle'), t('sellerSourcingBot.toastSaveSuccess'), 'success');
      await fetchData();
    } catch {
      onShowToast?.(t('sellerSourcingBot.toastErrorTitle'), t('sellerSourcingBot.toastSaveFailed'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleScanNow = async () => {
    setScanning(true);
    try {
      const res = await fetch('/api/seller/sourcing-scan', {
        method: 'POST',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({}),
      });
      const data = (await res.json().catch(() => null)) as any;
      if (!res.ok || !data?.success) {
        onShowToast?.(t('sellerSourcingBot.toastErrorTitle'), data?.error || t('sellerSourcingBot.toastScanFailed'), 'error');
        return;
      }
      onShowToast?.(
        t('sellerSourcingBot.toastScanDoneTitle'),
        t('sellerSourcingBot.toastScanDoneDesc', {
          scanned: String(data.scanned || 0),
          published: String(data.autoPublished || 0),
          queued: String(data.queuedApproval || 0),
        }),
        'success'
      );
      onRefreshSeller?.();
      await fetchData();
    } catch {
      onShowToast?.(t('sellerSourcingBot.toastErrorTitle'), t('sellerSourcingBot.toastScanFailed'), 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleDecision = async (candidateId: string, decision: 'APPROVE' | 'REJECT') => {
    setBusyCandidateId(candidateId);
    try {
      const res = await fetch(`/api/seller/sourcing-candidates/${encodeURIComponent(candidateId)}/decision`, {
        method: 'POST',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ decision }),
      });
      const data = (await res.json().catch(() => null)) as any;
      if (!res.ok || !data?.success) {
        onShowToast?.(t('sellerSourcingBot.toastErrorTitle'), data?.error || t('sellerSourcingBot.toastDecisionFailed'), 'error');
        return;
      }
      onShowToast?.(
        t('sellerSourcingBot.toastSuccessTitle'),
        decision === 'APPROVE' ? t('sellerSourcingBot.toastApproved') : t('sellerSourcingBot.toastRejected'),
        'success'
      );
      onRefreshSeller?.();
      await fetchData();
    } catch {
      onShowToast?.(t('sellerSourcingBot.toastErrorTitle'), t('sellerSourcingBot.toastDecisionFailed'), 'error');
    } finally {
      setBusyCandidateId(null);
    }
  };

  const visibleCandidates =
    statusFilter === 'ALL' ? candidates : candidates.filter((c) => c.status === statusFilter);

  const renderStatusBadge = (status: SourcingCandidateView['status']) => {
    if (status === 'AUTO_PUBLISHED' || status === 'APPROVED_PUBLISHED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span className="truncate">
            {status === 'AUTO_PUBLISHED'
              ? t('sellerSourcingBot.statusAutoPublished')
              : t('sellerSourcingBot.statusApprovedPublished')}
          </span>
        </span>
      );
    }
    if (status === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300">
          <XCircle className="w-3 h-3 shrink-0" />
          <span className="truncate">{t('sellerSourcingBot.statusRejected')}</span>
        </span>
      );
    }
    if (status === 'FAILED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <ShieldAlert className="w-3 h-3 shrink-0" />
          <span className="truncate">{t('sellerSourcingBot.statusFailed')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
        <Clock className="w-3 h-3 shrink-0" />
        <span className="truncate">{t('sellerSourcingBot.statusPending')}</span>
      </span>
    );
  };

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>{t('sellerSourcingBot.loading')}</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Radar className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">{t('sellerSourcingBot.title')}</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {t('sellerSourcingBot.subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchData}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('sellerSourcingBot.btnRefresh')}</span>
            </button>
            <button
              type="button"
              disabled={scanning || !config || !globalPolicy.global_enabled || Boolean(config?.admin_locked)}
              onClick={handleScanNow}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {scanning ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{t('sellerSourcingBot.btnScanNow')}</span>
            </button>
          </div>
        </div>

        {/* Governance Alerts */}
        {!globalPolicy.global_enabled && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{t('sellerSourcingBot.alertGlobalDisabled')}</span>
          </div>
        )}
        {config?.admin_locked && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{config.admin_lock_reason || t('sellerSourcingBot.alertSellerLocked')}</span>
          </div>
        )}
        {!globalPolicy.allow_auto_publish && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{t('sellerSourcingBot.alertAutoDisabledByAdmin')}</span>
          </div>
        )}

        {/* Telegram Commands Quick Guide */}
        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span>
            {t('sellerSourcingBot.tgCommandsHint')}
          </span>
          <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            {t('sellerSourcingBot.todayQuotaLabel', {
              used: String(todayPublished),
              limit: String(config?.daily_publish_limit ?? dailyLimit),
            })}
          </span>
        </div>
      </div>

      {/* Config Form */}
      <form
        onSubmit={handleSaveConfig}
        className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
      >
        {/* Dual Mode Selector */}
        <div className="space-y-2">
          <label className="block text-xs font-extrabold text-slate-800 dark:text-slate-200">
            {t('sellerSourcingBot.publishModeLabel')}
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setPublishMode('APPROVAL_REQUIRED')}
              className={`p-3 rounded-xl border text-left transition-colors ${
                publishMode === 'APPROVAL_REQUIRED'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-slate-900 dark:text-white'
                  : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 font-extrabold text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{t('sellerSourcingBot.modeApprovalTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                {t('sellerSourcingBot.modeApprovalDesc')}
              </p>
            </button>
            <button
              type="button"
              disabled={!globalPolicy.allow_auto_publish}
              onClick={() => setPublishMode('AUTO_PUBLISH')}
              className={`p-3 rounded-xl border text-left transition-colors disabled:opacity-50 ${
                publishMode === 'AUTO_PUBLISH'
                  ? 'bg-sky-50 dark:bg-sky-950/40 border-sky-500 text-slate-900 dark:text-white'
                  : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2 font-extrabold text-xs">
                <Zap className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{t('sellerSourcingBot.modeAutoTitle')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                {t('sellerSourcingBot.modeAutoDesc')}
              </p>
            </button>
          </div>
        </div>

        {/* Source URL & Auth */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.sourceUrlLabel')}
            </label>
            <input
              type="url"
              required
              value={sourceApiUrl}
              onChange={(e) => setSourceApiUrl(e.target.value)}
              placeholder="https://partner.example.com/api/catalog"
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.authTypeLabel')}
            </label>
            <select
              value={authType}
              onChange={(e) => setAuthType(e.target.value as SourcingAuthType)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            >
              <option value="BEARER">Bearer Token</option>
              <option value="API_KEY_HEADER">API Key Header</option>
              <option value="BASIC">Basic Auth</option>
              <option value="NONE">None (Public HTTPS)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.authHeaderLabel')}
            </label>
            <input
              type="text"
              value={authHeaderName}
              onChange={(e) => setAuthHeaderName(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              <span>{t('sellerSourcingBot.apiSecretLabel')}</span>
              {config?.has_credentials && config.credentials_prefix && (
                <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-mono text-[10px]">
                  {config.credentials_prefix}
                </span>
              )}
            </label>
            <input
              type="password"
              value={apiSecret}
              onChange={(e) => setApiSecret(e.target.value)}
              placeholder={
                config?.has_credentials
                  ? t('sellerSourcingBot.apiSecretKeepPlaceholder')
                  : t('sellerSourcingBot.apiSecretNewPlaceholder')
              }
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Pricing & Guardrails */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.markupTypeLabel')}
            </label>
            <select
              value={markupType}
              onChange={(e) => setMarkupType(e.target.value as SourcingMarkupType)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            >
              <option value="PERCENT">%</option>
              <option value="FIXED">CORE</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.markupValueLabel')}
            </label>
            <input
              type="number"
              min={0}
              step="any"
              value={markupValue}
              onChange={(e) => setMarkupValue(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.minMarginLabel')}
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              value={minMarginPct}
              onChange={(e) => setMinMarginPct(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.dailyLimitLabel')}
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={dailyLimit}
              onChange={(e) => setDailyLimit(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.maxPriceLabel')}
            </label>
            <input
              type="number"
              min={1000}
              value={maxUnitPrice}
              onChange={(e) => setMaxUnitPrice(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.defaultCategoryLabel')}
            </label>
            <input
              type="text"
              value={defaultCategory}
              onChange={(e) => setDefaultCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerSourcingBot.defaultDeliveryLabel')}
            </label>
            <select
              value={defaultDelivery}
              onChange={(e) => setDefaultDelivery(e.target.value as SourcingDeliveryType)}
              className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            >
              <option value="AUTO_VAULT">AUTO_VAULT</option>
              <option value="MANUAL_SERVICE">MANUAL_SERVICE</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>{t('sellerSourcingBot.enableToggleLabel')}</span>
          </label>
          <button
            type="submit"
            disabled={saving || Boolean(config?.admin_locked)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-slate-900 dark:bg-emerald-600 text-white hover:opacity-90 disabled:opacity-50"
          >
            {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{t('sellerSourcingBot.btnSaveConfig')}</span>
          </button>
        </div>
      </form>

      {/* Candidates Queue Table (Rule 9: table-fixed w-full = 100%) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
            {t('sellerSourcingBot.candidatesTitle')} ({visibleCandidates.length})
          </h4>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          >
            <option value="ALL">{t('sellerSourcingBot.filterAll')}</option>
            <option value="PENDING_APPROVAL">{t('sellerSourcingBot.statusPending')}</option>
            <option value="APPROVED_PUBLISHED">{t('sellerSourcingBot.statusApprovedPublished')}</option>
            <option value="AUTO_PUBLISHED">{t('sellerSourcingBot.statusAutoPublished')}</option>
            <option value="REJECTED">{t('sellerSourcingBot.statusRejected')}</option>
          </select>
        </div>

        {visibleCandidates.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('sellerSourcingBot.candidatesEmpty')}
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="table-fixed w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  <th className="w-[34%] py-2 pr-2">{t('sellerSourcingBot.colProduct')}</th>
                  <th className="w-[20%] py-2 pr-2">{t('sellerSourcingBot.colPricing')}</th>
                  <th className="w-[10%] py-2 pr-2">{t('sellerSourcingBot.colStock')}</th>
                  <th className="w-[18%] py-2 pr-2">{t('sellerSourcingBot.colStatus')}</th>
                  <th className="w-[18%] py-2 text-right">{t('sellerSourcingBot.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {visibleCandidates.map((cand) => (
                  <tr key={cand.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-2">
                      <div className="font-bold text-slate-900 dark:text-white truncate" title={cand.title}>
                        {cand.title}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate" title={cand.external_item_id}>
                        {cand.external_item_id}
                      </div>
                    </td>
                    <td className="py-2.5 pr-2">
                      <div className="font-bold text-emerald-700 dark:text-emerald-400 truncate">
                        {formatCurrency(cand.sell_price_core)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {formatCurrency(cand.cost_core)}
                      </div>
                    </td>
                    <td className="py-2.5 pr-2 font-mono font-bold text-slate-700 dark:text-slate-300">
                      {cand.stock_count}
                    </td>
                    <td className="py-2.5 pr-2">{renderStatusBadge(cand.status)}</td>
                    <td className="py-2.5 text-right">
                      {cand.status === 'PENDING_APPROVAL' ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyCandidateId === cand.id}
                            onClick={() => handleDecision(cand.id, 'APPROVE')}
                            className="px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {t('sellerSourcingBot.btnApprove')}
                          </button>
                          <button
                            type="button"
                            disabled={busyCandidateId === cand.id}
                            onClick={() => handleDecision(cand.id, 'REJECT')}
                            className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600 disabled:opacity-50"
                          >
                            {t('sellerSourcingBot.btnReject')}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] font-mono text-slate-400 truncate block" title={cand.published_product_id || cand.error_message || '-'}>
                          {cand.published_product_id || '-'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default SellerSourcingBotPanel;
