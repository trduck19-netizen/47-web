import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Lock,
  RefreshCw,
  ShieldCheck,
  Wallet,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalEscape } from '../../hooks/useModalEscape';

interface SellerAlipayPanelProps {
  getHeaders: () => Record<string, string>;
  onRefreshSeller?: () => void;
}

type AlipayMode = 'STRIPE_ALIPAY' | 'ANTOM' | 'ALIPAY_CN';

export const SellerAlipayPanel: React.FC<SellerAlipayPanelProps> = ({ getHeaders, onRefreshSeller }) => {
  const { t, formatCurrency } = useLanguage();
  const getHeadersRef = useRef(getHeaders);
  getHeadersRef.current = getHeaders;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [config, setConfig] = useState<any>(null);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [globalEnabled, setGlobalEnabled] = useState(true);
  const [feePct, setFeePct] = useState<number>(2.9);
  const [fxRateCny, setFxRateCny] = useState<number>(3550);

  const [providerMode, setProviderMode] = useState<AlipayMode>('STRIPE_ALIPAY');
  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [settlementCurrency, setSettlementCurrency] = useState<'CNY' | 'USD'>('CNY');
  const [appId, setAppId] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [privateKeyInput, setPrivateKeyInput] = useState('');
  const [publicKeyInput, setPublicKeyInput] = useState('');
  const [webhookSecretInput, setWebhookSecretInput] = useState('');
  const [isActive, setIsActive] = useState(false);

  const [txFilter, setTxFilter] = useState<'all' | 'exceptions' | 'success'>('all');
  const [transactions, setTransactions] = useState<any[]>([]);
  const [resolvingTxId, setResolvingTxId] = useState<string | null>(null);
  const [txActionModal, setTxActionModal] = useState<{
    tx: any;
    action: 'DELIVER_ORDER' | 'MARK_REFUNDED';
  } | null>(null);
  const [resolveNote, setResolveNote] = useState('');

  useModalEscape(Boolean(txActionModal), () => {
    if (!resolvingTxId) setTxActionModal(null);
  });

  const applyConfigState = (data: any) => {
    const cfg = data.config || {};
    setConfig(cfg);
    if (data.webhook_url) setWebhookUrl(data.webhook_url);
    setGlobalEnabled(data.direct_alipay_global_enabled !== false);
    setFeePct(Number(data.alipay_estimated_fee_pct ?? 2.9));
    const rate = Number(data.fx_rates?.vnd_per_cny ?? 3550);
    if (Number.isFinite(rate) && rate > 0) setFxRateCny(rate);

    const m = String(cfg.provider_mode || 'STRIPE_ALIPAY').toUpperCase();
    setProviderMode(m === 'ANTOM' || m === 'ALIPAY_CN' ? m : 'STRIPE_ALIPAY');
    setEnvironment(cfg.environment === 'production' ? 'production' : 'sandbox');
    setSettlementCurrency(String(cfg.settlement_currency || 'CNY').toUpperCase() === 'USD' ? 'USD' : 'CNY');
    setAppId(String(cfg.app_id || ''));
    setMerchantId(String(cfg.merchant_id || ''));
    setIsActive(Boolean(cfg.is_active));
  };

  const fetchConfig = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const res = await fetch('/api/seller/alipay', {
        headers: getHeadersRef.current(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        applyConfigState(data);
      } else {
        setErrorMsg(data.error || t('sellerAlipay.connectionError'));
      }
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerAlipay.timeoutError')
          : t('sellerAlipay.connectionError')
      );
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [t]);

  const fetchTransactions = useCallback(async (filter: 'all' | 'exceptions' | 'success' = 'all') => {
    try {
      const res = await fetch(`/api/seller/alipay/transactions?filter=${filter}&limit=50`, {
        headers: getHeadersRef.current(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.transactions)) {
        setTransactions(data.transactions);
      }
    } catch {}
  }, []);

  useEffect(() => {
    void fetchConfig();
    void fetchTransactions('all');
  }, [fetchConfig, fetchTransactions]);

  const handleCopy = (val: string, field: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/seller/alipay', {
        method: 'PUT',
        headers: getHeadersRef.current(),
        body: JSON.stringify({
          provider_mode: providerMode,
          environment,
          settlement_currency: settlementCurrency,
          app_id: appId.trim() || undefined,
          merchant_id: merchantId.trim() || undefined,
          private_key: privateKeyInput.trim() || undefined,
          public_key: publicKeyInput.trim() || undefined,
          webhook_secret: webhookSecretInput.trim() || undefined,
          is_active: isActive,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('sellerAlipay.connectionError'));
        return;
      }
      setPrivateKeyInput('');
      setPublicKeyInput('');
      setWebhookSecretInput('');
      applyConfigState(data);
      setSuccessMsg(t('sellerAlipay.saveOk'));
      onRefreshSeller?.();
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerAlipay.timeoutError')
          : t('sellerAlipay.connectionError')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/seller/alipay/test-connection', {
        method: 'POST',
        headers: getHeadersRef.current(),
        body: JSON.stringify({ live_ping: false }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('sellerAlipay.connectionError'));
        return;
      }
      setSuccessMsg(data.message || t('sellerAlipay.testOk'));
      void fetchConfig({ silent: true });
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerAlipay.timeoutError')
          : t('sellerAlipay.connectionError')
      );
    } finally {
      setTesting(false);
    }
  };

  const handleConfirmTxModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txActionModal) return;
    const { tx, action } = txActionModal;
    setResolvingTxId(tx.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch(`/api/seller/alipay/transactions/${encodeURIComponent(tx.id)}/resolve`, {
        method: 'POST',
        headers: getHeadersRef.current(),
        body: JSON.stringify({ action, note: resolveNote.trim() }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setTxActionModal(null);
        setResolveNote('');
        setSuccessMsg(data.message || t('sellerAlipay.resolveOk'));
        void fetchTransactions(txFilter);
      } else {
        setErrorMsg(data.error || t('sellerAlipay.connectionError'));
      }
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerAlipay.timeoutError')
          : t('sellerAlipay.connectionError')
      );
    } finally {
      setResolvingTxId(null);
    }
  };

  if (loading && !config) {
    return (
      <div className="p-8 text-center text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2 text-xs">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>{t('sellerAlipay.loading')}</span>
      </div>
    );
  }

  if (!loading && !config && errorMsg) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-500/30 text-center space-y-3">
        <div className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center justify-center gap-1.5">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            void fetchConfig();
            void fetchTransactions(txFilter);
          }}
          className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('sellerAlipay.retryBtn')}</span>
        </button>
      </div>
    );
  }

  const isException = (st: string) =>
    ['UNDERPAID', 'AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED'].includes(st);

  return (
    <div className="space-y-5 text-slate-900 dark:text-white">
      {config?.admin_locked && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2.5">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">{t('sellerAlipay.adminLockedTitle')}</div>
            <p className="mt-0.5">{config.admin_lock_reason || t('sellerAlipay.adminLockedDefault')}</p>
          </div>
        </div>
      )}

      {!globalEnabled && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-medium">
          {t('sellerAlipay.globalDisabledWarn')}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <XCircle className="w-4 h-4 shrink-0" /> {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg('')} className="text-[11px] font-bold underline cursor-pointer">
            {t('common.close')}
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-[11px] font-bold underline cursor-pointer">
            {t('common.close')}
          </button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerAlipay.kpiStatus')}</div>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                config?.admin_locked
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : config?.is_active
                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {config?.admin_locked
                ? t('sellerAlipay.statusLocked')
                : config?.is_active
                  ? t('sellerAlipay.statusActive')
                  : t('sellerAlipay.statusDisabled')}
            </span>
            <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">{providerMode}</span>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerAlipay.kpiFee')}</div>
          <div className="mt-1 text-lg font-black text-sky-600 dark:text-sky-400">~{feePct}%</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('sellerAlipay.kpiFeeDesc', { pct: feePct })}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerAlipay.kpiVolume')}</div>
          <div className="mt-1 text-lg font-black text-slate-900 dark:text-white truncate">
            {formatCurrency(Number(config?.total_volume_vnd || 0))}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {t('sellerAlipay.kpiOrders', { count: Number(config?.total_orders || 0) })}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerAlipay.kpiFx')}</div>
          <div className="mt-1 text-lg font-black text-emerald-600 dark:text-emerald-400">
            {formatCurrency(fxRateCny)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('sellerAlipay.kpiFxDesc', { curr: settlementCurrency, rate: formatCurrency(fxRateCny) })}
          </div>
        </div>
      </div>

      {/* Main Config Form */}
      <form onSubmit={handleSave} className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{t('sellerAlipay.title')}</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerAlipay.subtitle', { pct: feePct })}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={testing}
            onClick={handleTestConnection}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Wifi className={`w-3.5 h-3.5 ${testing ? 'animate-pulse text-sky-500' : ''}`} />
            <span>{testing ? t('sellerAlipay.testingBtn') : t('sellerAlipay.testBtn')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-bold mb-1">{t('sellerAlipay.modeLabel')}</label>
            <select
              value={providerMode}
              onChange={(e) => {
                const v = e.target.value as AlipayMode;
                setProviderMode(v === 'ANTOM' || v === 'ALIPAY_CN' ? v : 'STRIPE_ALIPAY');
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="STRIPE_ALIPAY">{t('sellerAlipay.modeStripe')}</option>
              <option value="ANTOM">{t('sellerAlipay.modeAntom')}</option>
              <option value="ALIPAY_CN">{t('sellerAlipay.modeAlipayCn')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">{t('sellerAlipay.envLabel')}</label>
            <select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value === 'production' ? 'production' : 'sandbox')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="sandbox">{t('sellerAlipay.envSandbox')}</option>
              <option value="production">{t('sellerAlipay.envProduction')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">{t('sellerAlipay.settlementLabel')}</label>
            <select
              value={settlementCurrency}
              onChange={(e) => setSettlementCurrency(e.target.value === 'USD' ? 'USD' : 'CNY')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="CNY">CNY (¥)</option>
              <option value="USD">USD ($)</option>
            </select>
          </div>

          {providerMode !== 'STRIPE_ALIPAY' && (
            <>
              <div>
                <label className="block text-xs font-bold mb-1">{t('sellerAlipay.appIdLabel')}</label>
                <input
                  type="text"
                  value={appId}
                  onChange={(e) => setAppId(e.target.value)}
                  placeholder={t('sellerAlipay.appIdPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">{t('sellerAlipay.merchantIdLabel')}</label>
                <input
                  type="text"
                  value={merchantId}
                  onChange={(e) => setMerchantId(e.target.value)}
                  placeholder={t('sellerAlipay.merchantIdPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </div>
            </>
          )}

          <div className={providerMode === 'STRIPE_ALIPAY' ? '' : 'md:col-span-2'}>
            <label className="block text-xs font-bold mb-1">{t('sellerAlipay.privateKeyLabel')}</label>
            {providerMode === 'STRIPE_ALIPAY' ? (
              <input
                type="password"
                autoComplete="off"
                value={privateKeyInput}
                onChange={(e) => setPrivateKeyInput(e.target.value)}
                placeholder={
                  config?.has_private_key && config?.private_key_prefix
                    ? t('sellerAlipay.privateKeySaved', { prefix: config.private_key_prefix })
                    : t('sellerAlipay.privateKeyPlaceholderStripe')
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            ) : (
              <textarea
                rows={3}
                value={privateKeyInput}
                onChange={(e) => setPrivateKeyInput(e.target.value)}
                placeholder={
                  config?.has_private_key && config?.private_key_prefix
                    ? t('sellerAlipay.privateKeySaved', { prefix: config.private_key_prefix })
                    : t('sellerAlipay.privateKeyPlaceholderRsa')
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            )}
          </div>

          {providerMode === 'STRIPE_ALIPAY' ? (
            <div>
              <label className="block text-xs font-bold mb-1">{t('sellerAlipay.webhookSecretLabel')}</label>
              <input
                type="password"
                autoComplete="off"
                value={webhookSecretInput}
                onChange={(e) => setWebhookSecretInput(e.target.value)}
                placeholder={
                  config?.has_webhook_secret && config?.webhook_secret_prefix
                    ? t('sellerAlipay.webhookSecretSaved', { prefix: config.webhook_secret_prefix })
                    : t('sellerAlipay.webhookSecretPlaceholder')
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          ) : (
            <div className="md:col-span-2">
              <label className="block text-xs font-bold mb-1">{t('sellerAlipay.publicKeyLabel')}</label>
              <textarea
                rows={3}
                value={publicKeyInput}
                onChange={(e) => setPublicKeyInput(e.target.value)}
                placeholder={
                  config?.has_public_key && config?.public_key_prefix
                    ? t('sellerAlipay.publicKeySaved', { prefix: config.public_key_prefix })
                    : t('sellerAlipay.publicKeyPlaceholder')
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          )}
        </div>

        {/* Webhook URL Read-only */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="text-xs font-bold">{t('sellerAlipay.webhookUrlLabel')}</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] truncate select-all">
              {webhookUrl}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(webhookUrl, 'alipay_webhook')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              {copiedField === 'alipay_webhook' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedField === 'alipay_webhook' ? t('sellerAlipay.copiedBtn') : t('sellerAlipay.copyBtn')}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerAlipay.webhookUrlHint')}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isActive}
              disabled={Boolean(config?.admin_locked)}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 accent-sky-600 rounded"
            />
            <span className="text-xs font-bold">{t('sellerAlipay.activeToggle')}</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{saving ? t('sellerAlipay.savingBtn') : t('sellerAlipay.saveBtn')}</span>
          </button>
        </div>
      </form>

      {/* Rule 9 Single-Screen Transactions Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-sky-500" />
            <span>{t('sellerAlipay.txTitle')}</span>
          </h4>
          <div className="flex items-center gap-1">
            {(['all', 'exceptions', 'success'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setTxFilter(f);
                  void fetchTransactions(f);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  txFilter === f
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {f === 'all'
                  ? t('sellerAlipay.filterAll')
                  : f === 'exceptions'
                    ? t('sellerAlipay.filterExceptions')
                    : t('sellerAlipay.filterSuccess')}
              </button>
            ))}
          </div>
        </div>

        <div className="hidden md:block">
          <table className="table-fixed w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400 text-left">
                <th className="py-2 px-2 w-[24%] font-bold">{t('sellerAlipay.colTrans')}</th>
                <th className="py-2 px-2 w-[24%] font-bold">{t('sellerAlipay.colMode')}</th>
                <th className="py-2 px-2 w-[18%] font-bold text-right">{t('sellerAlipay.colAmount')}</th>
                <th className="py-2 px-2 w-[16%] font-bold">{t('sellerAlipay.colStatus')}</th>
                <th className="py-2 px-2 w-[18%] font-bold text-right">{t('sellerAlipay.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400 text-xs">
                    {t('sellerAlipay.noTxEmpty')}
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const st = String(tx.status || '');
                  const isOk = st === 'SUCCESS' || st === 'RESOLVED_DELIVERED' || st === 'RESOLVED_REFUNDED' || st === 'REFUNDED' || st === 'RESOLVED';
                  const curr = String(tx.currency_foreign || tx.settlement_currency || 'CNY').toUpperCase();
                  const sym = curr === 'USD' ? '$' : '¥';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-2 align-top">
                        <div className="font-mono font-bold truncate" title={tx.gateway_trans_id}>
                          {tx.gateway_trans_id}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={tx.order_id || ''}>
                          {tx.order_id || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top">
                        <div className="text-[11px] font-semibold truncate">{tx.provider_mode || 'ALIPAY'}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={tx.seller_resolution_note || ''}>
                          {tx.seller_resolution_note || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top text-right font-mono">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                          +{formatCurrency(Number(tx.amount_vnd || 0))}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {(tx.paid_minor_units ?? tx.paid_minor) ? `${sym}${(Number(tx.paid_minor_units ?? tx.paid_minor) / 100).toFixed(2)} ${curr}` : '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold truncate max-w-full ${
                            isOk
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : st === 'AMOUNT_MISMATCH' || st === 'DUPLICATE_PAYMENT'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                          title={st}
                        >
                          {st}
                        </span>
                      </td>
                      <td className="py-2.5 px-2 align-top text-right">
                        {isException(st) ? (
                          <div className="flex flex-col items-end gap-1">
                            {(tx.order_id || tx.matched_order_id) && (
                              <button
                                type="button"
                                disabled={resolvingTxId === tx.id}
                                onClick={() => {
                                  setResolveNote('');
                                  setTxActionModal({ tx, action: 'DELIVER_ORDER' });
                                }}
                                className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {t('sellerAlipay.deliverBtn')}
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={resolvingTxId === tx.id}
                              onClick={() => {
                                setResolveNote('');
                                setTxActionModal({ tx, action: 'MARK_REFUNDED' });
                              }}
                              className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              {t('sellerAlipay.refundedBtn')}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="md:hidden space-y-2">
          {transactions.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('sellerAlipay.noTxEmpty')}</div>
          ) : (
            transactions.map((tx) => {
              const st = String(tx.status || '');
              return (
                <div key={tx.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="font-mono font-bold truncate">{tx.gateway_trans_id}</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                      +{formatCurrency(Number(tx.amount_vnd || 0))}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">{tx.provider_mode} • {st}</span>
                    {isException(st) && (
                      <div className="flex gap-1">
                        {(tx.order_id || tx.matched_order_id) && (
                          <button
                            type="button"
                            onClick={() => {
                              setResolveNote('');
                              setTxActionModal({ tx, action: 'DELIVER_ORDER' });
                            }}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold"
                          >
                            {t('sellerAlipay.deliverBtn')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setResolveNote('');
                            setTxActionModal({ tx, action: 'MARK_REFUNDED' });
                          }}
                          className="px-2 py-0.5 rounded bg-slate-700 text-white text-[10px] font-bold"
                        >
                          {t('sellerAlipay.refundedBtn')}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Custom Resolution Modal */}
      {txActionModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmTxModal}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 text-slate-900 dark:text-white"
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold">
                {txActionModal.action === 'DELIVER_ORDER'
                  ? t('sellerAlipay.deliverModalTitle')
                  : t('sellerAlipay.refundModalTitle')}
              </h4>
              <button
                type="button"
                disabled={Boolean(resolvingTxId)}
                onClick={() => setTxActionModal(null)}
                aria-label={t('common.close')}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {t('sellerAlipay.resolveDesc', {
                transId: txActionModal.tx.gateway_trans_id,
                amount: formatCurrency(Number(txActionModal.tx.amount_vnd || 0)),
              })}
            </p>
            <input
              type="text"
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              placeholder={t('sellerAlipay.notePlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-sky-500"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTxActionModal(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t('sellerAlipay.cancelBtn')}
              </button>
              <button
                type="submit"
                disabled={resolvingTxId === txActionModal.tx.id}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 cursor-pointer ${
                  txActionModal.action === 'DELIVER_ORDER'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-slate-700 hover:bg-slate-600'
                }`}
              >
                {t('sellerAlipay.confirmBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default SellerAlipayPanel;
