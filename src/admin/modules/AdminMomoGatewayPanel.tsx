import React, { useCallback, useEffect, useState } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Smartphone,
  Store,
  Unlock,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface AdminMomoGatewayPanelProps {
  getAdminHeaders: () => Record<string, string>;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminMomoGatewayPanel: React.FC<AdminMomoGatewayPanelProps> = ({
  getAdminHeaders,
  onShowToast,
}) => {
  const { t, formatCurrency, formatNumber, formatDateTime } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [lockingId, setLockingId] = useState<string | null>(null);
  const [lockModalRow, setLockModalRow] = useState<any | null>(null);
  const [lockReasonInput, setLockReasonInput] = useState('');

  const [txActionModal, setTxActionModal] = useState<{ tx: any; mode: 'refund' | 'resolve' } | null>(null);
  useModalEscape(Boolean(lockModalRow), () => setLockModalRow(null));
  useModalEscape(Boolean(txActionModal), () => setTxActionModal(null));
  const [txActionNote, setTxActionNote] = useState('');
  const [processingTxId, setProcessingTxId] = useState<string | null>(null);

  const [globalEnabled, setGlobalEnabled] = useState(true);
  const [feePct, setFeePct] = useState<number>(1.5);
  const [kpi, setKpi] = useState<any>(null);
  const [configs, setConfigs] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/seller-momo', {
        headers: getAdminHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        setGlobalEnabled(data.policy?.direct_momo_global_enabled !== false);
        setFeePct(Number(data.policy?.momo_estimated_fee_pct ?? 1.5));
        setKpi(data.kpi || null);
        setConfigs(Array.isArray(data.configs) ? data.configs : []);
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
      } else {
        onShowToast?.(t('adminSellerMomo.loadErrorTitle'), data.error, 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerMomo.loadErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [getAdminHeaders, onShowToast, t]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    try {
      const res = await fetch('/api/admin/seller-momo/policy', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          direct_momo_global_enabled: globalEnabled,
          momo_estimated_fee_pct: feePct,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast?.(t('adminSellerMomo.policySavedTitle'), t('adminSellerMomo.policySavedDesc'), 'success');
        fetchOverview();
      } else {
        onShowToast?.(t('adminSellerSepay.policySaveErrorTitle'), data.error, 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerSepay.policySaveErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleOpenLockModal = (row: any) => {
    setLockModalRow(row);
    setLockReasonInput('');
  };

  const handleConfirmToggleLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockModalRow) return;
    const row = lockModalRow;
    const nextLocked = Number(row.admin_locked || 0) !== 1;
    const reason = nextLocked ? lockReasonInput.trim() : '';

    setLockingId(row.seller_id);
    try {
      const res = await fetch(`/api/admin/seller-momo/${encodeURIComponent(row.seller_id)}/lock`, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ locked: nextLocked, reason }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast?.(
          nextLocked ? t('adminSellerMomo.lockedSuccessTitle') : t('adminSellerMomo.unlockedSuccessTitle'),
          data.message,
          'success'
        );
        setLockModalRow(null);
        setLockReasonInput('');
        fetchOverview();
      } else {
        onShowToast?.(t('adminSellerSepay.lockErrorTitle'), data.error, 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerSepay.lockErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setLockingId(null);
    }
  };

  const handleConfirmTxAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txActionModal) return;
    const { tx, mode } = txActionModal;
    setProcessingTxId(tx.id);
    try {
      const endpoint =
        mode === 'refund'
          ? `/api/admin/seller-momo/transactions/${encodeURIComponent(tx.id)}/refund`
          : `/api/admin/seller-momo/transactions/${encodeURIComponent(tx.id)}/resolve`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ note: txActionNote.trim() }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast?.(
          mode === 'refund' ? t('adminSellerMomo.refundSuccessTitle') : t('adminSellerMomo.unlockedSuccessTitle'),
          data.message,
          'success'
        );
        setTxActionModal(null);
        setTxActionNote('');
        fetchOverview();
      } else {
        onShowToast?.(t('adminSellerMomo.refundErrorTitle'), data.error, 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerMomo.refundErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setProcessingTxId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-fuchsia-500" /> {t('adminSellerMomo.kpiConfigured')}
          </div>
          <div className="mt-1 text-2xl font-black text-foreground">
            {loading && !kpi ? '…' : Number(kpi?.total_configured || 0)}
          </div>
          <div className="text-[10px] text-muted-foreground">
            {t('adminSellerMomo.kpiActive', {
              active: Number(kpi?.active_gateways || 0),
              locked: Number(kpi?.locked_gateways || 0),
            })}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-fuchsia-500" /> {t('adminSellerMomo.kpiVolume')}
          </div>
          <div className="mt-1 text-2xl font-black text-emerald-600 dark:text-emerald-400">
            {loading && !kpi ? '…' : formatCurrency(Number(kpi?.total_momo_volume_vnd || 0))}
          </div>
          <div className="text-[10px] text-muted-foreground">
            {t('adminSellerMomo.kpiOrders', { count: Number(kpi?.total_momo_orders || 0) })}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5 text-amber-500" /> {t('adminSellerMomo.kpiFeeTracked')}
          </div>
          <div className="mt-1 text-2xl font-black text-foreground">
            {loading && !kpi ? '…' : formatCurrency(Number(kpi?.total_momo_fee_vnd || 0))}
          </div>
          <div className="text-[10px] text-muted-foreground">{t('adminSellerMomo.kpiFeeRate', { pct: feePct })}</div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-rose-500" /> {t('adminSellerMomo.kpiExceptions')}
          </div>
          <div className="mt-1 text-2xl font-black text-rose-600 dark:text-rose-400">
            {loading && !kpi ? '…' : Number(kpi?.open_exceptions || 0)}
          </div>
          <div className="text-[10px] text-muted-foreground">{t('adminSellerMomo.kpiExceptionsHint')}</div>
        </div>
      </div>

      {/* Global MoMo Policy Bar */}
      <form
        onSubmit={handleSavePolicy}
        className="p-4 rounded-2xl bg-card border border-border flex flex-wrap items-end justify-between gap-3"
      >
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 pb-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={globalEnabled}
              onChange={(e) => setGlobalEnabled(e.target.checked)}
              className="w-4 h-4 accent-fuchsia-600 rounded"
            />
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-fuchsia-500" /> {t('adminSellerMomo.policyGlobalToggle')}
            </span>
          </label>

          <div>
            <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
              {t('adminSellerMomo.policyFeePctLabel')}
            </label>
            <input
              type="number"
              min={0}
              max={10}
              step={0.1}
              value={feePct}
              onChange={(e) => setFeePct(Number(e.target.value))}
              className="w-32 px-2.5 py-1.5 rounded-lg border border-border bg-background text-xs font-mono font-bold text-foreground"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchOverview}
            className="px-3 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('adminSellerMomo.refreshBtn')}
          </button>
          <button
            type="submit"
            disabled={savingPolicy}
            className="px-4 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {savingPolicy ? t('adminSellerMomo.savingBtn') : t('adminSellerMomo.savePolicyBtn')}
          </button>
        </div>
      </form>

      {/* Rule 9 Single-Screen Shop MoMo Configs Table */}
      <div className="rounded-2xl bg-card border border-border p-4 space-y-2.5">
        <h3 className="text-xs font-extrabold text-foreground">{t('adminSellerMomo.tableConfigsTitle')}</h3>
        <table className="table-fixed w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-border text-[11px] text-muted-foreground text-left">
              <th className="py-2 pr-2 w-[24%] font-bold">{t('adminSellerMomo.colSeller')}</th>
              <th className="py-2 pr-2 w-[22%] font-bold">{t('adminSellerMomo.colMerchant')}</th>
              <th className="py-2 pr-2 w-[22%] font-bold">{t('adminSellerMomo.colKeys')}</th>
              <th className="py-2 pr-2 w-[16%] font-bold text-right">{t('adminSellerMomo.colVolumeFee')}</th>
              <th className="py-2 w-[16%] font-bold text-right">{t('adminSellerMomo.colActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {configs.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-muted-foreground">
                  {t('adminSellerMomo.emptyConfigs')}
                </td>
              </tr>
            ) : (
              configs.map((row) => (
                <tr key={row.seller_id} className="hover:bg-muted/30">
                  <td className="py-2.5 pr-2 align-top">
                    <div className="font-bold text-foreground truncate" title={row.seller_name || row.seller_id}>
                      {row.seller_name || row.seller_id}
                    </div>
                    <div className="mt-0.5">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          Number(row.admin_locked) === 1
                            ? 'bg-destructive/15 text-destructive'
                            : Number(row.is_active) === 1
                              ? 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300'
                              : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {Number(row.admin_locked) === 1
                          ? t('sellerMomo.statusLocked')
                          : Number(row.is_active) === 1
                            ? t('sellerMomo.statusActive')
                            : t('sellerMomo.statusDisabled')}
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 pr-2 align-top">
                    <div className="font-mono font-bold text-foreground truncate" title={row.partner_code || ''}>
                      {row.partner_code || '—'}
                    </div>
                    <div className="text-[10px] text-muted-foreground uppercase">{row.environment || 'sandbox'}</div>
                  </td>
                  <td className="py-2.5 pr-2 align-top">
                    <div className="font-mono text-[10px] text-foreground truncate">
                      AK: {row.access_key_prefix || '—'}
                    </div>
                    <div className="text-[10px] flex items-center gap-1 mt-0.5">
                      {Number(row.connection_verified) === 1 ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> {t('adminSellerMomo.verifiedBadge')}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{t('adminSellerMomo.unverifiedBadge')}</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 pr-2 align-top text-right font-mono">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(Number(row.total_volume_vnd || 0))}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {t('adminSellerMomo.rowStats', {
                        orders: Number(row.total_orders || 0),
                        fee: formatNumber(Number(row.total_fee_vnd || 0)),
                      })}
                    </div>
                  </td>
                  <td className="py-2.5 align-top text-right">
                    <button
                      type="button"
                      disabled={lockingId === row.seller_id}
                      onClick={() => handleOpenLockModal(row)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                        Number(row.admin_locked) === 1
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-destructive/15 hover:bg-destructive/25 text-destructive'
                      }`}
                    >
                      {Number(row.admin_locked) === 1 ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                      <span>
                        {Number(row.admin_locked) === 1 ? t('adminSellerMomo.unlockBtn') : t('adminSellerMomo.lockBtn')}
                      </span>
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Rule 9 Single-Screen IPN Audit Log */}
      <div className="rounded-2xl bg-card border border-border p-4 space-y-2.5">
        <h3 className="text-xs font-extrabold text-foreground">{t('adminSellerMomo.tableTxTitle')}</h3>
        <table className="table-fixed w-full text-xs border-collapse">
          <thead>
            <tr className="border-b border-border text-[11px] text-muted-foreground text-left">
              <th className="py-2 pr-2 w-[24%] font-bold">{t('adminSellerMomo.colTxInfo')}</th>
              <th className="py-2 pr-2 w-[26%] font-bold">{t('adminSellerMomo.colTxPayType')}</th>
              <th className="py-2 pr-2 w-[18%] font-bold text-right">{t('adminSellerMomo.colTxAmount')}</th>
              <th className="py-2 pr-2 w-[16%] font-bold">{t('adminSellerMomo.colTxStatus')}</th>
              <th className="py-2 w-[16%] font-bold text-right">{t('adminSellerMomo.colTxTime')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {transactions.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-muted-foreground">
                  {t('adminSellerMomo.emptyTx')}
                </td>
              </tr>
            ) : (
              transactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-muted/30">
                  <td className="py-2.5 pr-2 align-top">
                    <div className="font-bold text-foreground truncate" title={tx.seller_name || tx.shop_id}>
                      {tx.seller_name || tx.shop_id}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground truncate" title={tx.gateway_trans_id}>
                      {tx.gateway_trans_id}
                    </div>
                  </td>
                  <td className="py-2.5 pr-2 align-top">
                    <div className="text-[11px] text-foreground truncate">{tx.pay_type || 'momo_wallet'}</div>
                    <div className="text-[10px] text-muted-foreground truncate" title={tx.seller_resolution_note || ''}>
                      {tx.seller_resolution_note || tx.order_id || '—'}
                    </div>
                  </td>
                  <td className="py-2.5 pr-2 align-top text-right font-mono">
                    <div className="font-bold text-emerald-600 dark:text-emerald-400">
                      +{formatCurrency(Number(tx.amount_vnd || 0))}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      ~{formatCurrency(Number(tx.gateway_fee_vnd || 0))}
                    </div>
                  </td>
                  <td className="py-2.5 pr-2 align-top">
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold truncate max-w-full ${
                        tx.status === 'SUCCESS' || tx.status === 'RESOLVED_REFUNDED_BANK' || tx.status === 'REFUNDED' || tx.status === 'RESOLVED'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : tx.status === 'DUPLICATE_PAYMENT' || tx.exception_code === 'REFUND_REQUIRED'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {tx.exception_code === 'REFUND_REQUIRED' ? t('adminSellerMomo.refundRequiredBadge') : tx.status}
                    </span>
                    {['DUPLICATE_PAYMENT', 'EXPIRED_PAYMENT', 'UNDERPAID', 'AMOUNT_MISMATCH', 'UNMATCHED'].includes(String(tx.status || '')) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setTxActionModal({ tx, mode: 'refund' });
                            setTxActionNote('');
                          }}
                          className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          {t('adminSellerMomo.refundOneClickBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTxActionModal({ tx, mode: 'resolve' });
                            setTxActionNote('');
                          }}
                          className="px-1.5 py-0.5 rounded border border-border bg-background hover:bg-muted text-foreground text-[10px] font-semibold cursor-pointer"
                        >
                          {t('adminSellerMomo.markResolvedBtn')}
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 align-top text-right text-[10px] text-muted-foreground font-mono">
                    {tx.created_at ? formatDateTime(tx.created_at) : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal: Lock / Unlock Store MoMo Gateway */}
      {lockModalRow && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmToggleLock}
            className="w-full max-w-md rounded-2xl bg-card border border-border p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold text-foreground">
              {Number(lockModalRow.admin_locked || 0) === 1 ? (
                <Unlock className="w-4 h-4 text-emerald-500" />
              ) : (
                <Lock className="w-4 h-4 text-destructive" />
              )}
              <span>
                {Number(lockModalRow.admin_locked || 0) === 1
                  ? t('adminSellerMomo.unlockModalTitle')
                  : t('adminSellerMomo.lockModalTitle')}
              </span>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {Number(lockModalRow.admin_locked || 0) === 1
                ? t('adminSellerMomo.unlockConfirm', { shop: lockModalRow.seller_name || lockModalRow.seller_id })
                : t('adminSellerMomo.lockReasonPrompt', { shop: lockModalRow.seller_name || lockModalRow.seller_id })}
            </p>
            {Number(lockModalRow.admin_locked || 0) !== 1 && (
              <input
                type="text"
                value={lockReasonInput}
                onChange={(e) => setLockReasonInput(e.target.value)}
                placeholder={t('adminSellerMomo.reasonPlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:border-fuchsia-500"
                autoFocus
              />
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLockModalRow(null)}
                className="px-3.5 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted cursor-pointer"
              >
                {t('adminSellerMomo.cancelBtn')}
              </button>
              <button
                type="submit"
                disabled={lockingId === lockModalRow.seller_id}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer ${
                  Number(lockModalRow.admin_locked || 0) === 1
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-destructive hover:bg-destructive/90'
                }`}
              >
                {Number(lockModalRow.admin_locked || 0) === 1
                  ? t('adminSellerMomo.confirmUnlockBtn')
                  : t('adminSellerMomo.confirmLockBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: 1-Click MoMo Refund / Manual Resolve */}
      {txActionModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmTxAction}
            className="w-full max-w-md rounded-2xl bg-card border border-border p-5 shadow-2xl space-y-4"
          >
            <h4 className="text-sm font-extrabold text-foreground">
              {txActionModal.mode === 'refund'
                ? t('adminSellerMomo.refundModalTitle')
                : t('adminSellerMomo.resolveModalTitle')}
            </h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t('adminSellerMomo.refundModalDesc', {
                amount: formatNumber(Number(txActionModal.tx.amount_vnd || 0)),
                transId: txActionModal.tx.gateway_trans_id,
              })}
            </p>
            <input
              type="text"
              value={txActionNote}
              onChange={(e) => setTxActionNote(e.target.value)}
              placeholder={t('adminSellerMomo.resolveNotePlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:border-fuchsia-500"
              autoFocus
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setTxActionModal(null)}
                className="px-3.5 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted cursor-pointer"
              >
                {t('adminSellerMomo.cancelBtn')}
              </button>
              <button
                type="submit"
                disabled={processingTxId === txActionModal.tx.id}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {processingTxId === txActionModal.tx.id
                  ? t('adminSellerMomo.refundingBtn')
                  : txActionModal.mode === 'refund'
                    ? t('adminSellerMomo.refundOneClickBtn')
                    : t('adminSellerMomo.markResolvedBtn')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
