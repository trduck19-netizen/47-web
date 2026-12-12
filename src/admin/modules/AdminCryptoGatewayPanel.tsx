import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  DollarSign,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Store,
  Unlock,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalEscape } from '../../hooks/useModalEscape';
import { formatDateTime } from '../../utils/formatUtils';

interface AdminCryptoGatewayPanelProps {
  getAdminHeaders: () => Record<string, string>;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

const parseCurrenciesDisplay = (raw: unknown): string => {
  if (Array.isArray(raw)) return raw.join(', ');
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 'USDT, USDC';
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.join(', ');
      } catch {}
    }
    return trimmed;
  }
  return 'USDT, USDC';
};

export const AdminCryptoGatewayPanel: React.FC<AdminCryptoGatewayPanelProps> = ({
  getAdminHeaders,
  onShowToast,
}) => {
  const { t, language } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [lockingId, setLockingId] = useState<string | null>(null);
  const [lockModalRow, setLockModalRow] = useState<any | null>(null);
  const [lockReasonInput, setLockReasonInput] = useState('');

  useModalEscape(Boolean(lockModalRow), () => {
    if (!lockingId) setLockModalRow(null);
  });

  const [globalEnabled, setGlobalEnabled] = useState(true);
  const [feePct, setFeePct] = useState<number>(0.5);
  const [vndPerUsd, setVndPerUsd] = useState<number>(25500);
  const [fxSpreadPct, setFxSpreadPct] = useState<number>(0.5);
  const [fxUpdatedAt, setFxUpdatedAt] = useState<string>('');
  const [kpi, setKpi] = useState<any>(null);
  const [configs, setConfigs] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/seller-crypto', {
        headers: getAdminHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setGlobalEnabled(data.policy?.direct_crypto_global_enabled !== false);
        setFeePct(Number(data.policy?.crypto_estimated_fee_pct ?? 0.5));
        const fx = data.policy?.fx_rates || data.fx_rates || {};
        setVndPerUsd(Number(fx.vnd_per_usd ?? 25500));
        setFxSpreadPct(Number(fx.fx_spread_pct ?? 0.5));
        setFxUpdatedAt(String(fx.updated_at || ''));
        setKpi(data.kpi || null);
        setConfigs(Array.isArray(data.configs) ? data.configs : []);
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
      } else {
        onShowToast?.(t('adminSellerCrypto.loadErrorTitle'), data.error, 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerCrypto.loadErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [getAdminHeaders, onShowToast, t]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    const rate = Number(vndPerUsd);
    const spread = Number(fxSpreadPct);
    const fee = Number(feePct);
    if (
      !Number.isFinite(rate) || rate < 15000 || rate > 40000 ||
      !Number.isFinite(spread) || spread < 0 || spread > 10 ||
      !Number.isFinite(fee) || fee < 0 || fee > 10
    ) {
      onShowToast?.(t('adminSellerSepay.policySaveErrorTitle'), t('adminSellerCrypto.fxBoundsError'), 'error');
      return;
    }

    setSavingPolicy(true);
    try {
      const res = await fetch('/api/admin/seller-crypto/policy', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          direct_crypto_global_enabled: globalEnabled,
          crypto_estimated_fee_pct: fee,
          vnd_per_usd: Math.round(rate),
          fx_spread_pct: spread,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onShowToast?.(t('adminSellerCrypto.policySavedTitle'), t('adminSellerCrypto.policySavedDesc'), 'success');
        void fetchOverview();
      } else {
        onShowToast?.(t('adminSellerSepay.policySaveErrorTitle'), data.error, 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerSepay.policySaveErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleConfirmToggleLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockModalRow) return;
    const row = lockModalRow;
    const nextLocked = Number(row.admin_locked || 0) !== 1;
    const reason = nextLocked ? lockReasonInput.trim() : '';

    setLockingId(row.seller_id);
    try {
      const res = await fetch(`/api/admin/seller-crypto/${encodeURIComponent(row.seller_id)}/lock`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ locked: nextLocked, reason }),
        signal: AbortSignal.timeout(15000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        onShowToast?.(
          nextLocked ? t('adminSellerCrypto.lockedSuccessTitle') : t('adminSellerCrypto.unlockedSuccessTitle'),
          data.message,
          'success'
        );
        setLockModalRow(null);
        setLockReasonInput('');
        void fetchOverview();
      } else {
        onShowToast?.(t('adminSellerSepay.lockErrorTitle'), data.error, 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerSepay.lockErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setLockingId(null);
    }
  };

  return (
    <div className="space-y-5 text-slate-900 dark:text-white">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="truncate">{t('adminSellerCrypto.kpiConfigured')}</span>
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-slate-900 dark:text-white">
            {loading && !kpi ? '…' : Number(kpi?.total_configured || 0)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('adminSellerCrypto.kpiActive', {
              active: Number(kpi?.active_gateways || 0),
              locked: Number(kpi?.locked_gateways || 0),
            })}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="truncate">{t('adminSellerCrypto.kpiVolume')}</span>
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-emerald-600 dark:text-emerald-400 truncate">
            {loading && !kpi ? '…' : `${Number(kpi?.total_crypto_volume_vnd || 0).toLocaleString()}đ`}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('adminSellerCrypto.kpiOrders', { count: Number(kpi?.total_crypto_orders || 0) })}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
            <DollarSign className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span className="truncate">{t('adminSellerCrypto.kpiFxRate')}</span>
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-slate-900 dark:text-white">
            {Number(vndPerUsd || 25500).toLocaleString()}đ
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('adminSellerCrypto.kpiFxHint', { spread: fxSpreadPct, fee: feePct })}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="truncate">{t('adminSellerCrypto.kpiExceptions')}</span>
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-rose-600 dark:text-rose-400">
            {loading && !kpi ? '…' : Number(kpi?.open_exceptions || 0)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {t('adminSellerCrypto.kpiExceptionsHint')}
          </div>
        </div>
      </div>

      {/* Global Crypto Policy & USD FX Bar */}
      <form
        onSubmit={handleSavePolicy}
        className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-end justify-between gap-3"
      >
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 pb-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={globalEnabled}
              onChange={(e) => setGlobalEnabled(e.target.checked)}
              className="w-4 h-4 accent-amber-500 rounded"
            />
            <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-amber-500" />
              <span>{t('adminSellerCrypto.policyGlobalToggle')}</span>
            </span>
          </label>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('adminSellerCrypto.policyUsdRateLabel')}
            </label>
            <input
              type="number"
              min={15000}
              max={40000}
              step={50}
              value={vndPerUsd}
              onChange={(e) => setVndPerUsd(Number(e.target.value))}
              className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('adminSellerCrypto.policySpreadLabel')}
            </label>
            <input
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={fxSpreadPct}
              onChange={(e) => setFxSpreadPct(Number(e.target.value))}
              className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
              {t('adminSellerCrypto.policyFeePctLabel')}
            </label>
            <input
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={feePct}
              onChange={(e) => setFeePct(Number(e.target.value))}
              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono font-bold text-slate-900 dark:text-white"
            />
          </div>

          {fxUpdatedAt && (
            <span className="text-[10px] text-slate-500 dark:text-slate-400 pb-2">
              {t('adminSellerCrypto.policyUpdatedAt', { time: formatDateTime(fxUpdatedAt, language) })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('adminSellerCrypto.refreshBtn')}</span>
          </button>
          <button
            type="submit"
            disabled={savingPolicy}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{savingPolicy ? t('adminSellerCrypto.savingBtn') : t('adminSellerCrypto.savePolicyBtn')}</span>
          </button>
        </div>
      </form>

      {/* Rule 9 Single-Screen Shop Crypto Configs Table */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
        <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">{t('adminSellerCrypto.tableConfigsTitle')}</h3>
        <div className="hidden md:block">
          <table className="table-fixed w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400 text-left">
                <th className="py-2 px-2 w-[24%] font-bold">{t('adminSellerCrypto.colSeller')}</th>
                <th className="py-2 px-2 w-[22%] font-bold">{t('adminSellerCrypto.colProvider')}</th>
                <th className="py-2 px-2 w-[22%] font-bold">{t('adminSellerCrypto.colKeys')}</th>
                <th className="py-2 px-2 w-[16%] font-bold text-right">{t('adminSellerCrypto.colVolume')}</th>
                <th className="py-2 px-2 w-[16%] font-bold text-right">{t('adminSellerCrypto.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {configs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    {t('adminSellerCrypto.emptyConfigs')}
                  </td>
                </tr>
              ) : (
                configs.map((row) => {
                  const isLocked = Number(row.admin_locked || 0) === 1;
                  const isActive = Number(row.is_active || 0) === 1;
                  return (
                    <tr key={row.seller_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-2 align-top">
                        <div className="font-bold text-slate-900 dark:text-white truncate" title={row.seller_name || row.seller_id}>
                          {row.seller_name || row.seller_id}
                        </div>
                        <div className="mt-0.5">
                          <span
                            className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              isLocked
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : isActive
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {isLocked
                              ? t('sellerCrypto.statusLocked')
                              : isActive
                                ? t('sellerCrypto.statusActive')
                                : t('sellerCrypto.statusDisabled')}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top">
                        <div className="font-mono font-bold text-slate-900 dark:text-white truncate" title={row.provider || ''}>
                          {row.provider || 'NOWPAYMENTS'}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={parseCurrenciesDisplay(row.accepted_currencies)}>
                          {row.environment || 'sandbox'} • {parseCurrenciesDisplay(row.accepted_currencies)}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top">
                        <div className="font-mono text-[10px] text-slate-700 dark:text-slate-300 truncate" title={row.api_key_prefix || ''}>
                          AK: {row.api_key_prefix || '—'}
                        </div>
                        <div className="text-[10px] flex items-center gap-1 mt-0.5">
                          {Number(row.connection_verified || 0) === 1 ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> {t('adminSellerCrypto.verifiedBadge')}
                            </span>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">{t('adminSellerCrypto.unverifiedBadge')}</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top text-right font-mono">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                          {Number(row.total_volume_vnd || 0).toLocaleString()}đ
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {t('adminSellerCrypto.rowOrders', { count: Number(row.total_orders || 0) })}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top text-right">
                        <button
                          type="button"
                          disabled={lockingId === row.seller_id}
                          onClick={() => {
                            setLockModalRow(row);
                            setLockReasonInput('');
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                            isLocked
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-rose-600 hover:bg-rose-700 text-white'
                          }`}
                        >
                          {isLocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                          <span>{isLocked ? t('adminSellerCrypto.unlockBtn') : t('adminSellerCrypto.lockBtn')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden space-y-2">
          {configs.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('adminSellerCrypto.emptyConfigs')}</div>
          ) : (
            configs.map((row) => {
              const isLocked = Number(row.admin_locked || 0) === 1;
              return (
                <div key={row.seller_id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold truncate">{row.seller_name || row.seller_id}</span>
                    <button
                      type="button"
                      disabled={lockingId === row.seller_id}
                      onClick={() => {
                        setLockModalRow(row);
                        setLockReasonInput('');
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 ${
                        isLocked ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
                      }`}
                    >
                      {isLocked ? t('adminSellerCrypto.unlockBtn') : t('adminSellerCrypto.lockBtn')}
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 flex justify-between">
                    <span>{row.provider} ({row.environment || 'sandbox'})</span>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {Number(row.total_volume_vnd || 0).toLocaleString()}đ
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Rule 9 Single-Screen Crypto IPN Audit Log */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
        <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">{t('adminSellerCrypto.tableTxTitle')}</h3>
        <div className="hidden md:block">
          <table className="table-fixed w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400 text-left">
                <th className="py-2 px-2 w-[24%] font-bold">{t('adminSellerCrypto.colTxInfo')}</th>
                <th className="py-2 px-2 w-[26%] font-bold">{t('adminSellerCrypto.colTxDetail')}</th>
                <th className="py-2 px-2 w-[18%] font-bold text-right">{t('adminSellerCrypto.colTxAmount')}</th>
                <th className="py-2 px-2 w-[16%] font-bold">{t('adminSellerCrypto.colTxStatus')}</th>
                <th className="py-2 px-2 w-[16%] font-bold text-right">{t('adminSellerCrypto.colTxTime')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    {t('adminSellerCrypto.emptyTx')}
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const st = String(tx.status || '');
                  const isOk = st === 'SUCCESS' || st === 'RESOLVED_DELIVERED' || st === 'RESOLVED_REFUNDED' || st === 'REFUNDED' || st === 'RESOLVED';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-2 align-top">
                        <div className="font-bold text-slate-900 dark:text-white truncate" title={tx.seller_name || tx.shop_id || tx.seller_id}>
                          {tx.seller_name || tx.shop_id || tx.seller_id}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate" title={tx.gateway_trans_id}>
                          {tx.gateway_trans_id}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top">
                        <div className="text-[11px] font-medium text-slate-900 dark:text-slate-200 truncate">
                          {tx.provider || 'CRYPTO'} • {tx.pay_currency || 'USDT'}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={tx.seller_resolution_note || tx.tx_hash || tx.order_id || ''}>
                          {tx.seller_resolution_note || tx.tx_hash || tx.order_id || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 align-top text-right font-mono">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                          +{Number(tx.amount_vnd || 0).toLocaleString()}đ
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {tx.paid_usd_cents ? `$${(Number(tx.paid_usd_cents) / 100).toFixed(2)}` : (tx.pay_amount_crypto ? `${tx.pay_amount_crypto} ${tx.pay_currency || ''}` : '—')}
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
                      <td className="py-2.5 px-2 align-top text-right text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        {tx.created_at ? formatDateTime(tx.created_at, language) : '—'}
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
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">{t('adminSellerCrypto.emptyTx')}</div>
          ) : (
            transactions.map((tx) => (
              <div key={tx.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="font-bold truncate">{tx.seller_name || tx.shop_id}</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                    +{Number(tx.amount_vnd || 0).toLocaleString()}đ
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="truncate font-mono">{tx.gateway_trans_id}</span>
                  <span className="font-bold">{tx.status}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Custom Lock/Unlock Confirmation Modal (Rule 9: Zero window.confirm/prompt, Light/Dark Explicit) */}
      {lockModalRow && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmToggleLock}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 text-slate-900 dark:text-white"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-extrabold">
                {Number(lockModalRow.admin_locked || 0) === 1 ? (
                  <Unlock className="w-4 h-4 text-emerald-500" />
                ) : (
                  <Lock className="w-4 h-4 text-rose-500" />
                )}
                <span>
                  {Number(lockModalRow.admin_locked || 0) === 1
                    ? t('adminSellerCrypto.unlockModalTitle')
                    : t('adminSellerCrypto.lockModalTitle')}
                </span>
              </div>
              <button
                type="button"
                disabled={Boolean(lockingId)}
                onClick={() => setLockModalRow(null)}
                aria-label={t('common.close')}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {Number(lockModalRow.admin_locked || 0) === 1
                ? t('adminSellerCrypto.unlockPrompt', { shop: lockModalRow.seller_name || lockModalRow.seller_id })
                : t('adminSellerCrypto.lockPrompt', { shop: lockModalRow.seller_name || lockModalRow.seller_id })}
            </p>
            {Number(lockModalRow.admin_locked || 0) !== 1 && (
              <input
                type="text"
                value={lockReasonInput}
                onChange={(e) => setLockReasonInput(e.target.value)}
                placeholder={t('adminSellerCrypto.reasonPlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                autoFocus
              />
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLockModalRow(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                {t('adminSellerCrypto.cancelBtn')}
              </button>
              <button
                type="submit"
                disabled={lockingId === lockModalRow.seller_id}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer ${
                  Number(lockModalRow.admin_locked || 0) === 1
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {Number(lockModalRow.admin_locked || 0) === 1
                  ? t('adminSellerCrypto.confirmUnlockBtn')
                  : t('adminSellerCrypto.confirmLockBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default AdminCryptoGatewayPanel;
