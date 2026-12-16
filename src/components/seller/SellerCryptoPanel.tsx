import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Coins,
  Copy,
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

interface SellerCryptoPanelProps {
  getHeaders: () => Record<string, string>;
  onRefreshSeller?: () => void;
}

type CryptoProvider = 'NOWPAYMENTS' | 'OXAPAY' | 'BINANCE_PAY' | 'X402_DIRECT';
type X402Network = 'BASE_USDC' | 'ARB_USDC' | 'BSC_USDT';

const COIN_OPTIONS = ['USDTTRC20', 'USDTBEP20', 'USDTSOL', 'USDC', 'BTC', 'ETH', 'TRX', 'TON', 'BNB', 'SOL', 'USDT'] as const;

const parseCurrenciesList = (raw: unknown): string[] => {
  if (Array.isArray(raw)) {
    const clean = raw.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean);
    return clean.length > 0 ? clean : ['USDTTRC20', 'USDTBEP20', 'USDTSOL', 'USDC', 'BTC'];
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          const clean = parsed.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean);
          if (clean.length > 0) return clean;
        }
      } catch {}
    }
    const split = trimmed.split(/[\s,]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (split.length > 0) return split;
  }
  return ['USDTTRC20', 'USDTBEP20', 'USDTSOL', 'USDC', 'BTC'];
};

export const SellerCryptoPanel: React.FC<SellerCryptoPanelProps> = ({ getHeaders, onRefreshSeller }) => {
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
  const [feePct, setFeePct] = useState<number>(0.5);
  const [fxRateUsd, setFxRateUsd] = useState<number>(25500);

  const [provider, setProvider] = useState<CryptoProvider>('NOWPAYMENTS');
  const [environment, setEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [merchantId, setMerchantId] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [ipnSecretInput, setIpnSecretInput] = useState('');
  const [publicKeyInput, setPublicKeyInput] = useState('');
  const [x402WalletAddress, setX402WalletAddress] = useState('');
  const [x402Network, setX402Network] = useState<X402Network>('BASE_USDC');
  const [acceptedCurrencies, setAcceptedCurrencies] = useState<string[]>(['USDTTRC20', 'USDTBEP20', 'USDTSOL', 'USDC', 'BTC']);
  const [settlementCurrency, setSettlementCurrency] = useState('USDT');
  const [minOrderUsd, setMinOrderUsd] = useState<number>(2);
  const [tolerancePct, setTolerancePct] = useState<number>(0);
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
    setGlobalEnabled(data.direct_crypto_global_enabled !== false);
    setFeePct(Number(data.crypto_estimated_fee_pct ?? 0.5));
    const rate = Number(data.fx_rates?.vnd_per_usd ?? 25500);
    if (Number.isFinite(rate) && rate > 0) setFxRateUsd(rate);

    const p = String(cfg.provider || 'NOWPAYMENTS').toUpperCase();
    setProvider(p === 'OXAPAY' || p === 'BINANCE_PAY' || p === 'X402_DIRECT' ? p : 'NOWPAYMENTS');
    setX402WalletAddress(String(cfg.x402_wallet_address || ''));
    const net = String(cfg.x402_network || 'BASE_USDC').toUpperCase();
    setX402Network(net === 'ARB_USDC' || net === 'BSC_USDT' ? net : 'BASE_USDC');
    setEnvironment(cfg.environment === 'production' ? 'production' : 'sandbox');
    setMerchantId(String(cfg.merchant_id || ''));
    setAcceptedCurrencies(parseCurrenciesList(cfg.accepted_currencies));
    setSettlementCurrency(String(cfg.settlement_currency || 'USDT').toUpperCase());
    setMinOrderUsd(Number(cfg.min_order_usd ?? 2));
    setTolerancePct(Number(cfg.underpaid_tolerance_pct ?? 0));
    setIsActive(Boolean(cfg.is_active));
  };

  const fetchConfig = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const res = await fetch('/api/seller/crypto', {
        headers: getHeadersRef.current(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        applyConfigState(data);
      } else {
        setErrorMsg(data.error || t('sellerCrypto.connectionError'));
      }
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerCrypto.timeoutError')
          : t('sellerCrypto.connectionError')
      );
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [t]);

  const fetchTransactions = useCallback(async (filter: 'all' | 'exceptions' | 'success' = 'all') => {
    try {
      const res = await fetch(`/api/seller/crypto/transactions?filter=${filter}&limit=50`, {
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

  const toggleCoin = (coin: string) => {
    setAcceptedCurrencies((prev) => {
      if (prev.includes(coin)) {
        if (prev.length === 1) return prev;
        return prev.filter((c) => c !== coin);
      }
      return [...prev, coin];
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/seller/crypto', {
        method: 'PUT',
        headers: getHeadersRef.current(),
        body: JSON.stringify({
          provider,
          environment,
          merchant_id: merchantId.trim() || undefined,
          api_key: provider === 'X402_DIRECT' ? undefined : apiKeyInput.trim() || undefined,
          ipn_secret: provider === 'X402_DIRECT' ? undefined : ipnSecretInput.trim() || undefined,
          public_key: provider === 'X402_DIRECT' ? undefined : publicKeyInput.trim() || undefined,
          x402_wallet_address: provider === 'X402_DIRECT' ? x402WalletAddress.trim() : undefined,
          x402_network: provider === 'X402_DIRECT' ? x402Network : undefined,
          accepted_currencies: acceptedCurrencies,
          settlement_currency: settlementCurrency.trim().toUpperCase() || 'USDT',
          min_order_usd: Math.max(1, Number(minOrderUsd) || 2),
          underpaid_tolerance_pct: Math.min(0.5, Math.max(0, Number(tolerancePct) || 0)),
          is_active: isActive,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('sellerCrypto.connectionError'));
        return;
      }
      setApiKeyInput('');
      setIpnSecretInput('');
      setPublicKeyInput('');
      applyConfigState(data);
      setSuccessMsg(t('sellerCrypto.saveOk'));
      onRefreshSeller?.();
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerCrypto.timeoutError')
          : t('sellerCrypto.connectionError')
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
      const res = await fetch('/api/seller/crypto/test-connection', {
        method: 'POST',
        headers: getHeadersRef.current(),
        body: JSON.stringify({ live_ping: false }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t('sellerCrypto.connectionError'));
        return;
      }
      setSuccessMsg(data.message || t('sellerCrypto.testOk'));
      void fetchConfig({ silent: true });
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerCrypto.timeoutError')
          : t('sellerCrypto.connectionError')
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
      const res = await fetch(`/api/seller/crypto/transactions/${encodeURIComponent(tx.id)}/resolve`, {
        method: 'POST',
        headers: getHeadersRef.current(),
        body: JSON.stringify({ action, note: resolveNote.trim() }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setTxActionModal(null);
        setResolveNote('');
        setSuccessMsg(data.message || t('sellerCrypto.resolveOk'));
        void fetchTransactions(txFilter);
      } else {
        setErrorMsg(data.error || t('sellerCrypto.connectionError'));
      }
    } catch (err: any) {
      setErrorMsg(
        err?.name === 'TimeoutError' || err?.name === 'AbortError'
          ? t('sellerCrypto.timeoutError')
          : t('sellerCrypto.connectionError')
      );
    } finally {
      setResolvingTxId(null);
    }
  };

  if (loading && !config) {
    return (
      <div className="p-8 text-center text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2 text-xs">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>{t('sellerCrypto.loading')}</span>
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
          className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{t('sellerCrypto.retryBtn')}</span>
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
            <div className="font-bold">{t('sellerCrypto.adminLockedTitle')}</div>
            <p className="mt-0.5">{config.admin_lock_reason || t('sellerCrypto.adminLockedDefault')}</p>
          </div>
        </div>
      )}

      {!globalEnabled && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-medium">
          {t('sellerCrypto.globalDisabledWarn')}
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
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerCrypto.kpiStatus')}</div>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${
                config?.admin_locked
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : config?.is_active
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {config?.admin_locked
                ? t('sellerCrypto.statusLocked')
                : config?.is_active
                  ? t('sellerCrypto.statusActive')
                  : t('sellerCrypto.statusDisabled')}
            </span>
            <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">{provider}</span>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerCrypto.kpiFee')}</div>
          <div className="mt-1 text-lg font-black text-amber-600 dark:text-amber-400">~{feePct}%</div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('sellerCrypto.kpiFeeDesc', { pct: feePct })}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerCrypto.kpiVolume')}</div>
          <div className="mt-1 text-lg font-black text-slate-900 dark:text-white truncate">
            {formatCurrency(Number(config?.total_volume_vnd || 0))}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {t('sellerCrypto.kpiOrders', { count: Number(config?.total_orders || 0) })}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">{t('sellerCrypto.kpiFx')}</div>
          <div className="mt-1 text-lg font-black text-emerald-600 dark:text-emerald-400">
            {formatCurrency(fxRateUsd)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('sellerCrypto.kpiFxDesc', { min: minOrderUsd, rate: formatCurrency(fxRateUsd) })}
          </div>
        </div>
      </div>

      {/* Main Config Form */}
      <form onSubmit={handleSave} className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">{t('sellerCrypto.title')}</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerCrypto.subtitle', { pct: feePct })}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={testing}
            onClick={handleTestConnection}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Wifi className={`w-3.5 h-3.5 ${testing ? 'animate-pulse text-amber-500' : ''}`} />
            <span>{testing ? t('sellerCrypto.testingBtn') : t('sellerCrypto.testBtn')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold mb-1">{t('sellerCrypto.providerLabel')}</label>
            <select
              value={provider}
              onChange={(e) => {
                const v = e.target.value as CryptoProvider;
                setProvider(v === 'OXAPAY' || v === 'BINANCE_PAY' || v === 'X402_DIRECT' ? v : 'NOWPAYMENTS');
              }}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="NOWPAYMENTS">{t('sellerCrypto.providerNowpayments')}</option>
              <option value="OXAPAY">{t('sellerCrypto.providerOxapay')}</option>
              <option value="BINANCE_PAY">{t('sellerCrypto.providerBinance')}</option>
              <option value="X402_DIRECT">{t('sellerCrypto.providerX402Direct')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">{t('sellerCrypto.envLabel')}</label>
            <select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value === 'production' ? 'production' : 'sandbox')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="sandbox">{t('sellerCrypto.envSandbox')}</option>
              <option value="production">{t('sellerCrypto.envProduction')}</option>
            </select>
          </div>

          {provider === 'X402_DIRECT' ? (
            <>
              <div>
                <label className="block text-xs font-bold mb-1">{t('sellerCrypto.x402NetworkLabel')}</label>
                <select
                  value={x402Network}
                  onChange={(e) => {
                    const n = e.target.value as X402Network;
                    setX402Network(n === 'ARB_USDC' || n === 'BSC_USDT' ? n : 'BASE_USDC');
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
                >
                  <option value="BASE_USDC">Base — USDC (Chain 8453)</option>
                  <option value="ARB_USDC">Arbitrum — USDC (Chain 42161)</option>
                  <option value="BSC_USDT">BNB Smart Chain — USDT (Chain 56)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold mb-1">{t('sellerCrypto.x402WalletLabel')}</label>
                <input
                  type="text"
                  autoComplete="off"
                  value={x402WalletAddress}
                  onChange={(e) => setX402WalletAddress(e.target.value)}
                  placeholder={t('sellerCrypto.x402WalletPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </div>
              <div className="md:col-span-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs">
                {t('sellerCrypto.x402DirectHint')}
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-bold mb-1">{t('sellerCrypto.apiKeyLabel')}</label>
                <input
                  type="password"
                  autoComplete="off"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    config?.has_api_key && config?.api_key_prefix
                      ? t('sellerCrypto.apiKeySaved', { prefix: config.api_key_prefix })
                      : t('sellerCrypto.apiKeyPlaceholder')
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1">{t('sellerCrypto.ipnSecretLabel')}</label>
                <input
                  type="password"
                  autoComplete="off"
                  value={ipnSecretInput}
                  onChange={(e) => setIpnSecretInput(e.target.value)}
                  placeholder={
                    config?.has_ipn_secret && config?.ipn_secret_prefix
                      ? t('sellerCrypto.ipnSecretSaved', { prefix: config.ipn_secret_prefix })
                      : t('sellerCrypto.ipnSecretPlaceholder')
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </div>
            </>
          )}

          {provider === 'BINANCE_PAY' && (
            <>
              <div>
                <label className="block text-xs font-bold mb-1">{t('sellerCrypto.merchantIdLabel')}</label>
                <input
                  type="text"
                  value={merchantId}
                  onChange={(e) => setMerchantId(e.target.value)}
                  placeholder={t('sellerCrypto.merchantIdPlaceholder')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold mb-1">{t('sellerCrypto.publicKeyLabel')}</label>
                <textarea
                  rows={3}
                  value={publicKeyInput}
                  onChange={(e) => setPublicKeyInput(e.target.value)}
                  placeholder={
                    config?.has_public_key && config?.public_key_prefix
                      ? t('sellerCrypto.publicKeySaved', { prefix: config.public_key_prefix })
                      : t('sellerCrypto.publicKeyPlaceholder')
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
                />
              </div>
            </>
          )}

          <div className="md:col-span-2">
            <label className="block text-xs font-bold mb-1.5">{t('sellerCrypto.coinsLabel')}</label>
            <div className="flex flex-wrap gap-1.5">
              {COIN_OPTIONS.map((coin) => {
                const selected = acceptedCurrencies.includes(coin);
                return (
                  <button
                    key={coin}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleCoin(coin)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer ${
                      selected
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {coin}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">{t('sellerCrypto.settlementLabel')}</label>
            <select
              value={settlementCurrency}
              onChange={(e) => setSettlementCurrency(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="USDT">USDT</option>
              <option value="USDC">USDC</option>
              <option value="USD">USD</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold mb-1">{t('sellerCrypto.minOrderUsdLabel')}</label>
              <input
                type="number"
                min={1}
                max={1000}
                step={0.5}
                value={minOrderUsd}
                onChange={(e) => setMinOrderUsd(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">{t('sellerCrypto.toleranceLabel')}</label>
              <input
                type="number"
                min={0}
                max={0.5}
                step={0.1}
                value={tolerancePct}
                onChange={(e) => setTolerancePct(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono"
              />
            </div>
          </div>
        </div>

        {/* Webhook URL Read-only */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="text-xs font-bold">{t('sellerCrypto.webhookUrlLabel')}</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] truncate select-all">
              {webhookUrl}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(webhookUrl, 'crypto_webhook')}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              {copiedField === 'crypto_webhook' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedField === 'crypto_webhook' ? t('sellerCrypto.copiedBtn') : t('sellerCrypto.copyBtn')}</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerCrypto.webhookUrlHint')}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isActive}
              disabled={Boolean(config?.admin_locked)}
              onChange={(e) => setIsActive(e.target.checked)}
              className="w-4 h-4 accent-amber-600 rounded"
            />
            <span className="text-xs font-bold">{t('sellerCrypto.activeToggle')}</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{saving ? t('sellerCrypto.savingBtn') : t('sellerCrypto.saveBtn')}</span>
          </button>
        </div>
      </form>

      {/* Rule 9 Single-Screen Transactions Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold flex items-center gap-1.5">
            <Wallet className="w-4 h-4 text-amber-500" />
            <span>{t('sellerCrypto.txTitle')}</span>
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
                    ? 'bg-amber-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {f === 'all'
                  ? t('sellerCrypto.filterAll')
                  : f === 'exceptions'
                    ? t('sellerCrypto.filterExceptions')
                    : t('sellerCrypto.filterSuccess')}
              </button>
            ))}
          </div>
        </div>

        <div className="hidden md:block">
          <table className="table-fixed w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400 text-left">
                <th className="py-2 px-2 w-[24%] font-bold">{t('sellerCrypto.colTrans')}</th>
                <th className="py-2 px-2 w-[24%] font-bold">{t('sellerCrypto.colCoin')}</th>
                <th className="py-2 px-2 w-[18%] font-bold text-right">{t('sellerCrypto.colAmount')}</th>
                <th className="py-2 px-2 w-[16%] font-bold">{t('sellerCrypto.colStatus')}</th>
                <th className="py-2 px-2 w-[18%] font-bold text-right">{t('sellerCrypto.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400 text-xs">
                    {t('sellerCrypto.noTxEmpty')}
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const st = String(tx.status || '');
                  const isOk = st === 'SUCCESS' || st === 'RESOLVED_DELIVERED' || st === 'RESOLVED_REFUNDED' || st === 'REFUNDED' || st === 'RESOLVED';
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
                        <div className="text-[11px] font-semibold truncate">
                          {tx.pay_currency || 'USDT'} {tx.pay_amount_crypto ? `• ${tx.pay_amount_crypto}` : ''}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={tx.seller_resolution_note || tx.tx_hash || ''}>
                          {tx.seller_resolution_note || tx.tx_hash || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top text-right font-mono">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                          +{formatCurrency(Number(tx.amount_vnd || 0))}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {tx.paid_usd_cents ? `$${(Number(tx.paid_usd_cents) / 100).toFixed(2)}` : '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold truncate max-w-full ${
                            isOk
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : st === 'UNDERPAID' || st === 'DUPLICATE_PAYMENT'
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
                                {t('sellerCrypto.deliverBtn')}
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
                              {t('sellerCrypto.refundedBtn')}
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
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('sellerCrypto.noTxEmpty')}</div>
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
                    <span className="text-slate-500 dark:text-slate-400">{tx.pay_currency || 'USDT'} • {st}</span>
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
                            {t('sellerCrypto.deliverBtn')}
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
                          {t('sellerCrypto.refundedBtn')}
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
                  ? t('sellerCrypto.deliverModalTitle')
                  : t('sellerCrypto.refundModalTitle')}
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
              {t('sellerCrypto.resolveDesc', {
                transId: txActionModal.tx.gateway_trans_id,
                amount: formatCurrency(Number(txActionModal.tx.amount_vnd || 0)),
              })}
            </p>
            <input
              type="text"
              value={resolveNote}
              onChange={(e) => setResolveNote(e.target.value)}
              placeholder={t('sellerCrypto.notePlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-amber-500"
              autoFocus
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTxActionModal(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t('sellerCrypto.cancelBtn')}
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
                {t('sellerCrypto.confirmBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default SellerCryptoPanel;
