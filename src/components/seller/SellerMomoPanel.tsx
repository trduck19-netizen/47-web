import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Coins,
  Copy,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalEscape } from '../../hooks/useModalEscape';

interface SellerMomoPanelProps {
  getHeaders: () => Record<string, string>;
  onRefreshSeller?: () => void;
}

export const SellerMomoPanel: React.FC<SellerMomoPanelProps> = ({ getHeaders, onRefreshSeller }) => {
  const { t, formatCurrency, formatNumber } = useLanguage();
  const getHeadersRef = useRef(getHeaders);
  getHeadersRef.current = getHeaders;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [config, setConfig] = useState<any>(null);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [globalEnabled, setGlobalEnabled] = useState(true);
  const [feePct, setFeePct] = useState<number>(1.5);

  const [partnerCode, setPartnerCode] = useState('');
  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [accessKeyInput, setAccessKeyInput] = useState('');
  const [secretKeyInput, setSecretKeyInput] = useState('');
  const [isActive, setIsActive] = useState(false);

  const [txFilter, setTxFilter] = useState<'all' | 'exceptions' | 'success'>('all');
  const [transactions, setTransactions] = useState<any[]>([]);
  const [resolvingTxId, setResolvingTxId] = useState<string | null>(null);
  const [txActionModal, setTxActionModal] = useState<{ tx: any; mode: 'refund' | 'resolve' } | null>(null);
  const [refundNote, setRefundNote] = useState('');
  useModalEscape(Boolean(txActionModal), () => setTxActionModal(null));

  const fetchConfig = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setLoading(true);
    }
    try {
      const res = await fetch('/api/seller/momo', {
        headers: getHeadersRef.current(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        const cfg = data.config || {};
        setConfig(cfg);
        setWebhookUrl(data.webhook_url || '');
        setGlobalEnabled(data.direct_momo_global_enabled !== false);
        setFeePct(Number(data.momo_estimated_fee_pct ?? 1.5));
        setPartnerCode(cfg.partner_code || '');
        setEnvironment(cfg.environment === 'production' ? 'production' : 'sandbox');
        setIsActive(Boolean(cfg.is_active));
      } else {
        setErrorMsg(data.error || t('sellerMomo.connectionError'));
      }
    } catch (err: any) {
      setErrorMsg(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? t('sellerMomo.timeoutError') : t('sellerMomo.connectionError'));
    } finally {
      if (!opts?.silent) {
        setLoading(false);
      }
    }
  }, [t]);

  const fetchTransactions = useCallback(
    async (filter: 'all' | 'exceptions' | 'success' = 'all') => {
      try {
        const res = await fetch(`/api/seller/momo/transactions?filter=${filter}&limit=50`, {
          headers: getHeadersRef.current(),
          cache: 'no-store',
          signal: AbortSignal.timeout(15000),
        });
        const data = await res.json();
        if (data.success && Array.isArray(data.transactions)) {
          setTransactions(data.transactions);
        }
      } catch {}
    },
    []
  );

  useEffect(() => {
    fetchConfig();
    fetchTransactions('all');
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
      const res = await fetch('/api/seller/momo', {
        method: 'PUT',
        headers: getHeadersRef.current(),
        body: JSON.stringify({
          partner_code: partnerCode.trim(),
          environment,
          is_active: isActive,
          access_key: accessKeyInput.trim() || undefined,
          secret_key: secretKeyInput.trim() || undefined,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('sellerMomo.connectionError'));
        return;
      }
      setAccessKeyInput('');
      setSecretKeyInput('');
      const updatedCfg = data.config || null;
      setConfig(updatedCfg);
      if (updatedCfg) {
        setPartnerCode(updatedCfg.partner_code || partnerCode.trim());
        setEnvironment(updatedCfg.environment === 'production' ? 'production' : 'sandbox');
        setIsActive(Boolean(updatedCfg.is_active));
      }
      setWebhookUrl(data.webhook_url || webhookUrl);
      setSuccessMsg(t('sellerMomo.saveOk'));
      onRefreshSeller?.();
    } catch (err: any) {
      setErrorMsg(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? t('sellerMomo.timeoutError') : t('sellerMomo.connectionError'));
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/seller/momo/test-connection', {
        method: 'POST',
        headers: getHeadersRef.current(),
        body: JSON.stringify({ live_ping: false }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('sellerMomo.connectionError'));
        return;
      }
      setSuccessMsg(t('sellerMomo.testOk'));
      fetchConfig({ silent: true });
    } catch (err: any) {
      setErrorMsg(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? t('sellerMomo.timeoutError') : t('sellerMomo.connectionError'));
    } finally {
      setTesting(false);
    }
  };

  const handleRotateSecret = async () => {
    setRotating(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/seller/momo/rotate-key', {
        method: 'POST',
        headers: getHeadersRef.current(),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('sellerMomo.connectionError'));
        return;
      }
      setOneTimeSecret(data.webhook_secret || null);
      if (data.webhook_url) setWebhookUrl(data.webhook_url);
      fetchConfig({ silent: true });
    } catch (err: any) {
      setErrorMsg(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? t('sellerMomo.timeoutError') : t('sellerMomo.connectionError'));
    } finally {
      setRotating(false);
    }
  };

  const handleOpenTxModal = (tx: any, mode: 'refund' | 'resolve') => {
    setTxActionModal({ tx, mode });
    setRefundNote('');
  };

  const handleConfirmTxModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txActionModal) return;
    const { tx, mode } = txActionModal;
    setResolvingTxId(tx.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const endpoint =
        mode === 'refund'
          ? `/api/seller/momo/transactions/${encodeURIComponent(tx.id)}/refund`
          : `/api/seller/momo/transactions/${encodeURIComponent(tx.id)}/resolve`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getHeadersRef.current(),
        body: JSON.stringify({ note: refundNote.trim() }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        setTxActionModal(null);
        setRefundNote('');
        setSuccessMsg(data.message || (mode === 'refund' ? t('sellerMomo.refundOneClickSuccess') : t('sellerMomo.saveOk')));
        fetchTransactions(txFilter);
      } else {
        setErrorMsg(data.error || t('sellerMomo.connectionError'));
      }
    } catch (err: any) {
      setErrorMsg(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? t('sellerMomo.timeoutError') : t('sellerMomo.connectionError'));
    } finally {
      setResolvingTxId(null);
    }
  };

  if (loading && !config) {
    return (
      <div className="p-8 text-center text-muted-foreground flex items-center justify-center gap-2 text-xs">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>{t('sellerMomo.loading')}</span>
      </div>
    );
  }

  if (!loading && !config && errorMsg) {
    return (
      <div className="p-6 rounded-2xl bg-card border border-destructive/30 text-center space-y-3">
        <div className="text-xs font-bold text-destructive flex items-center justify-center gap-1.5">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setErrorMsg('');
            fetchConfig();
            fetchTransactions(txFilter);
          }}
          className="px-4 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('sellerMomo.retryLoadBtn')}</span>
        </button>
      </div>
    );
  }

  const isException = (st: string) =>
    ['UNDERPAID', 'AMOUNT_MISMATCH', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE', 'FAILED'].includes(st);

  return (
    <div className="space-y-5">
      {config?.admin_locked && (
        <div className="p-4 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-start gap-2.5">
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">{t('sellerMomo.adminLockedTitle')}</div>
            <p className="mt-0.5">{config.admin_lock_reason || t('sellerMomo.adminLockedDefault')}</p>
          </div>
        </div>
      )}

      {!globalEnabled && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-medium">
          {t('sellerMomo.globalDisabledWarn')}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <XCircle className="w-4 h-4 shrink-0" /> {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg('')} className="text-[11px] font-bold underline cursor-pointer">
            {t('common.close')}
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-[11px] font-bold underline cursor-pointer">
            {t('common.close')}
          </button>
        </div>
      )}

      {oneTimeSecret && (
        <div className="p-4 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-500/10 border-2 border-fuchsia-500/40 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-fuchsia-800 dark:text-fuchsia-300 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" /> {t('sellerMomo.oneTimeTitle')}
            </span>
            <button
              type="button"
              onClick={() => setOneTimeSecret(null)}
              className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {t('common.close')}
            </button>
          </div>
          <p className="text-[11px] text-fuchsia-900/80 dark:text-fuchsia-200/80">{t('sellerMomo.oneTimeHint')}</p>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-fuchsia-300 dark:border-fuchsia-500/40 font-mono text-xs font-bold text-slate-900 dark:text-fuchsia-300 break-all select-all">
              {oneTimeSecret}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(oneTimeSecret, 'one_time_momo')}
              className="px-3 py-2 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              {copiedField === 'one_time_momo' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedField === 'one_time_momo' ? t('sellerMomo.copiedBtn') : t('sellerMomo.copyBtn')}
            </button>
          </div>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-medium">{t('sellerMomo.kpiStatus')}</div>
          <div className="mt-1.5">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                config?.admin_locked
                  ? 'bg-destructive/15 text-destructive'
                  : config?.is_active
                    ? 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300'
                    : 'bg-muted text-muted-foreground'
              }`}
            >
              {config?.admin_locked
                ? t('sellerMomo.statusLocked')
                : config?.is_active
                  ? t('sellerMomo.statusActive')
                  : t('sellerMomo.statusDisabled')}
            </span>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-medium">{t('sellerMomo.kpiGatewayFee')}</div>
          <div className="mt-1 text-lg font-black text-fuchsia-600 dark:text-fuchsia-400">~{feePct}%</div>
          <div className="text-[10px] text-muted-foreground">{t('sellerMomo.kpiFeeDesc', { pct: feePct })}</div>
        </div>

        <div className="p-3.5 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-medium">{t('sellerMomo.kpiVolume')}</div>
          <div className="mt-1 text-lg font-black text-foreground">
            {formatCurrency(Number(config?.total_volume_vnd || 0))}
          </div>
          <div className="text-[10px] text-muted-foreground">
            {t('sellerMomo.kpiOrders', { count: Number(config?.total_orders || 0) })}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-medium">{t('sellerMomo.kpiTotalFee')}</div>
          <div className="mt-1 text-lg font-black text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
            <Coins className="w-4 h-4 shrink-0" />
            <span>{formatCurrency(Number(config?.total_fee_vnd || 0))}</span>
          </div>
        </div>
      </div>

      {/* Main Config & IPN Endpoint */}
      <form onSubmit={handleSave} className="p-5 rounded-2xl bg-card border border-border space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-fuchsia-600 text-white flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-foreground">{t('sellerMomo.tabTitle')}</h3>
              <p className="text-[11px] text-muted-foreground">{t('sellerMomo.subtitle', { pct: feePct })}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={testing}
              onClick={handleTestConnection}
              className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Wifi className={`w-3.5 h-3.5 ${testing ? 'animate-pulse text-fuchsia-500' : ''}`} />
              <span>{testing ? t('sellerMomo.testingBtn') : t('sellerMomo.testConnBtn')}</span>
            </button>
            <button
              type="button"
              disabled={rotating}
              onClick={handleRotateSecret}
              className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{rotating ? t('sellerMomo.rotatingBtn') : t('sellerMomo.rotateSecretBtn')}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">{t('sellerMomo.partnerCodeLabel')}</label>
            <input
              type="text"
              required
              value={partnerCode}
              onChange={(e) => setPartnerCode(e.target.value)}
              placeholder={t('sellerMomo.partnerCodePlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-foreground mb-1">{t('sellerMomo.environmentLabel')}</label>
            <select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value === 'production' ? 'production' : 'sandbox')}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-semibold"
            >
              <option value="sandbox">{t('sellerMomo.envSandbox')}</option>
              <option value="production">{t('sellerMomo.envProduction')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-foreground mb-1">{t('sellerMomo.accessKeyLabel')}</label>
            <input
              type="password"
              autoComplete="off"
              value={accessKeyInput}
              onChange={(e) => setAccessKeyInput(e.target.value)}
              placeholder={
                config?.has_access_key && config?.access_key_prefix
                  ? t('sellerMomo.accessKeySavedPlaceholder', { prefix: config.access_key_prefix })
                  : t('sellerMomo.accessKeyPlaceholder')
              }
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-foreground mb-1">{t('sellerMomo.secretKeyLabel')}</label>
            <input
              type="password"
              autoComplete="off"
              value={secretKeyInput}
              onChange={(e) => setSecretKeyInput(e.target.value)}
              placeholder={
                config?.has_secret_key && config?.secret_key_prefix
                  ? t('sellerMomo.secretKeySavedPlaceholder', { prefix: config.secret_key_prefix })
                  : t('sellerMomo.secretKeyPlaceholder')
              }
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs font-mono"
            />
          </div>
        </div>

        {/* IPN URL Read-only */}
        <div className="p-3.5 rounded-xl bg-muted/50 border border-border space-y-1.5">
          <div className="text-xs font-bold text-foreground">{t('sellerMomo.webhookUrlLabel')}</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-background border border-border font-mono text-[11px] truncate select-all">
              {webhookUrl}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(webhookUrl, 'momo_ipn_url')}
              className="px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              {copiedField === 'momo_ipn_url' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedField === 'momo_ipn_url' ? t('sellerMomo.copiedBtn') : t('sellerMomo.copyBtn')}</span>
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">{t('sellerMomo.webhookUrlHint')}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 accent-fuchsia-600 rounded"
            />
            <span className="text-xs font-bold text-foreground">{t('sellerMomo.activeToggle')}</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{saving ? t('sellerMomo.savingBtn') : t('sellerMomo.saveBtn')}</span>
          </button>
        </div>
      </form>

      {/* Rule 9 Single-Screen Transactions Table */}
      <div className="rounded-2xl bg-card border border-border p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold text-foreground flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-fuchsia-500" />
            <span>{t('sellerMomo.txTitle')}</span>
          </h4>
          <div className="flex items-center gap-1">
            {(['all', 'exceptions', 'success'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  setTxFilter(f);
                  fetchTransactions(f);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  txFilter === f ? 'bg-fuchsia-600 text-white' : 'bg-muted text-muted-foreground'
                }`}
              >
                {f === 'all'
                  ? t('sellerMomo.filterAll')
                  : f === 'exceptions'
                    ? t('sellerMomo.filterExceptions')
                    : t('sellerMomo.filterSuccess')}
              </button>
            ))}
          </div>
        </div>

        <table className="table-fixed w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-border text-[11px] text-muted-foreground text-left">
              <th className="py-2 pr-2 w-[26%] font-bold">{t('sellerMomo.colTrans')}</th>
              <th className="py-2 pr-2 w-[26%] font-bold">{t('sellerMomo.colMethod')}</th>
              <th className="py-2 pr-2 w-[18%] font-bold text-right">{t('sellerMomo.colAmountFee')}</th>
              <th className="py-2 pr-2 w-[15%] font-bold">{t('sellerMomo.colStatus')}</th>
              <th className="py-2 w-[15%] font-bold text-right">{t('sellerMomo.colActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {transactions.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-muted-foreground text-xs">
                  {t('sellerMomo.noTxEmpty')}
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-muted/30">
                  <td className="py-2.5 pr-2 align-top">
                    <div className="font-mono font-bold text-foreground truncate" title={tx.gateway_trans_id}>
                      {tx.gateway_trans_id}
                    </div>
                    <div className="text-[10px] text-muted-foreground truncate" title={tx.order_id || ''}>
                      {tx.order_id || '—'}
                    </div>
                  </td>
                  <td className="py-2.5 pr-2 align-top">
                    <div className="text-[11px] font-medium text-foreground truncate">{tx.pay_type || 'momo_wallet'}</div>
                    {tx.seller_resolution_note && (
                      <div className="text-[10px] text-muted-foreground truncate" title={tx.seller_resolution_note}>
                        {tx.seller_resolution_note}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-2 align-top text-right font-mono">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">
                      +{formatCurrency(Number(tx.amount_vnd || 0))}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      -{formatCurrency(Number(tx.gateway_fee_vnd || 0))}
                    </div>
                  </td>
                  <td className="py-2.5 pr-2 align-top">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold truncate max-w-full ${
                        tx.status === 'SUCCESS' || tx.status === 'RESOLVED_REFUNDED_BANK' || tx.status === 'REFUNDED' || tx.status === 'RESOLVED_DELIVERED'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : tx.status === 'DUPLICATE_PAYMENT' || tx.exception_code === 'REFUND_REQUIRED'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                      title={tx.exception_code === 'REFUND_REQUIRED' ? t('sellerMomo.refundRequiredBadge') : tx.status}
                    >
                      {tx.exception_code === 'REFUND_REQUIRED' ? t('sellerMomo.refundRequiredBadge') : tx.status}
                    </span>
                  </td>
                  <td className="py-2.5 align-top text-right">
                    {isException(tx.status) ? (
                      <div className="flex flex-col items-end gap-1">
                        {['DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'UNDERPAID', 'AMOUNT_MISMATCH', 'UNMATCHED'].includes(String(tx.status || '')) && (
                          <button
                            type="button"
                            disabled={resolvingTxId === tx.id}
                            onClick={() => handleOpenTxModal(tx, 'refund')}
                            className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {t('sellerMomo.refundOneClickBtn')}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={resolvingTxId === tx.id}
                          onClick={() => handleOpenTxModal(tx, 'resolve')}
                          className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {t('sellerMomo.markResolvedBtn')}
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10px] text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {txActionModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmTxModal}
            className="w-full max-w-md rounded-2xl bg-card border border-border p-5 shadow-2xl space-y-4"
          >
            <h4 className="text-sm font-extrabold text-foreground">
              {txActionModal.mode === 'refund'
                ? t('sellerMomo.refundOneClickTitle')
                : t('sellerMomo.refundModalTitle')}
            </h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {txActionModal.mode === 'refund'
                ? t('sellerMomo.refundOneClickDesc', {
                    amount: formatNumber(Number(txActionModal.tx.amount_vnd || 0)),
                    transId: txActionModal.tx.gateway_trans_id,
                  })
                : (
                  <>
                    {t('sellerMomo.refundPrompt')} <span className="font-mono font-bold text-foreground">{txActionModal.tx.gateway_trans_id}</span>
                  </>
                )}
            </p>
            <input
              type="text"
              value={refundNote}
              onChange={(e) => setRefundNote(e.target.value)}
              placeholder={t('sellerMomo.refundNotePlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:border-fuchsia-500"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTxActionModal(null)}
                className="px-3.5 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted cursor-pointer"
              >
                {t('sellerMomo.cancelBtn')}
              </button>
              <button
                type="submit"
                disabled={resolvingTxId === txActionModal.tx.id}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold disabled:opacity-50 cursor-pointer ${
                  txActionModal.mode === 'refund'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-fuchsia-600 hover:bg-fuchsia-700'
                }`}
              >
                {resolvingTxId === txActionModal.tx.id && txActionModal.mode === 'refund'
                  ? t('sellerMomo.refundingBtn')
                  : txActionModal.mode === 'refund'
                    ? t('sellerMomo.refundOneClickBtn')
                    : t('sellerMomo.confirmBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
