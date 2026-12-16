import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Loader2,
  PauseCircle,
  Play,
  RefreshCw,
  Search,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { useModalEscape } from '../../hooks/useModalEscape';

interface AdminDailyBillingSubPanelProps {
  mode: 'subscriptions' | 'alerts';
  getAdminHeaders: () => Record<string, string>;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

function formatDateTime(iso: string | null | undefined, lang: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString(getStorefrontLocaleTag(lang), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminDailyBillingSubPanel: React.FC<AdminDailyBillingSubPanelProps> = ({
  mode,
  getAdminHeaders,
  onShowToast,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const [loading, setLoading] = useState<boolean>(true);
  const [sweeping, setSweeping] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [kpi, setKpi] = useState<any>(null);
  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);

  const [pendingAction, setPendingAction] = useState<{
    sub: any;
    nextStatus: 'ACTIVE' | 'PAUSED' | 'CANCELLED';
  } | null>(null);
  const [actionNote, setActionNote] = useState<string>('');
  const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);

  useModalEscape(Boolean(pendingAction), () => {
    if (!updatingStatus) setPendingAction(null);
  });

  const loadBilling = useCallback(
    async (opts?: { status?: string; eventType?: string; q?: string }) => {
      setLoading(true);
      try {
        const st = opts?.status ?? statusFilter;
        const ev = opts?.eventType ?? eventFilter;
        const q = opts?.q ?? searchQuery;
        const qs = new URLSearchParams({
          status: st,
          event_type: ev,
          q: q.trim(),
          limit: '100',
        });
        const res = await fetch(`/api/admin/seller-sepay/billing?${qs.toString()}`, {
          headers: getAdminHeaders(),
          cache: 'no-store',
        });
        const data: any = await res.json().catch(() => ({}));
        if (res.ok && data?.success) {
          setKpi(data.kpi || null);
          setSubscriptions(Array.isArray(data.subscriptions) ? data.subscriptions : []);
          setAlerts(Array.isArray(data.alerts) ? data.alerts : []);
        } else {
          onShowToast?.(t('adminSellerSepay.loadErrorTitle'), data?.error || t('adminSellerSepay.loadErrorDesc'), 'error');
        }
      } catch {
        onShowToast?.(t('adminSellerSepay.loadErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, eventFilter, searchQuery, getAdminHeaders, onShowToast, t]
  );

  useEffect(() => {
    loadBilling();
  }, [statusFilter, eventFilter]);

  const handleManualSweep = async () => {
    setSweeping(true);
    try {
      const res = await fetch('/api/admin/seller-sepay/billing/sweep', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({}),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        onShowToast?.(
          t('adminSellerSepay.billing.sweepDoneTitle'),
          t('adminSellerSepay.billing.sweepDoneDesc', {
            swept: Number(data.sweptSubscriptions || 0),
            reminded: Number(data.remindedCycles || 0),
            overdue: Number(data.overdueCutAlertsSent || 0),
            verified: Number(data.autoVerifiedByApi || 0),
          }),
          'success'
        );
        loadBilling();
      } else {
        onShowToast?.(t('adminSellerSepay.loadErrorTitle'), data?.error || t('adminSellerSepay.connectionError'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerSepay.loadErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setSweeping(false);
    }
  };

  const handleConfirmStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction) return;
    setUpdatingStatus(true);
    try {
      const res = await fetch(
        `/api/admin/seller-sepay/billing/subscriptions/${encodeURIComponent(pendingAction.sub.id)}/status`,
        {
          method: 'POST',
          headers: getAdminHeaders(),
          body: JSON.stringify({
            status: pendingAction.nextStatus,
            note: actionNote.trim(),
          }),
        }
      );
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        onShowToast?.(t('adminSellerSepay.billing.statusUpdatedTitle'), t('adminSellerSepay.billing.statusUpdatedDesc'), 'success');
        setPendingAction(null);
        setActionNote('');
        loadBilling();
      } else {
        onShowToast?.(t('adminSellerSepay.loadErrorTitle'), data?.error || t('adminSellerSepay.connectionError'), 'error');
      }
    } catch {
      onShowToast?.(t('adminSellerSepay.loadErrorTitle'), t('adminSellerSepay.connectionError'), 'error');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const getSubStatusBadge = (st: string) => {
    if (st === 'OVERDUE_CUT_REQUIRED') {
      return {
        label: t('sellerBilling.statusOverdueCut'),
        cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300',
      };
    }
    if (st === 'EXPIRING_SOON') {
      return {
        label: t('sellerBilling.statusExpiringSoon'),
        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
      };
    }
    if (st === 'SHOP_CONFIRMED_CUT') {
      return {
        label: t('sellerBilling.statusShopCut'),
        cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
      };
    }
    if (st === 'PAUSED') {
      return {
        label: t('sellerBilling.statusPaused'),
        cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
      };
    }
    if (st === 'CANCELLED') {
      return {
        label: t('sellerBilling.statusCancelled'),
        cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300',
      };
    }
    return {
      label: t('sellerBilling.statusActive'),
      cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300',
    };
  };

  return (
    <div className="space-y-4">
      {/* Compact Billing Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <div className="p-3 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold truncate">
            {t('adminSellerSepay.billing.kpiTotalSubs')}
          </div>
          <div className="text-lg font-black text-foreground mt-0.5">
            {loading && !kpi ? '…' : Number(kpi?.totalSubscriptions || 0)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold truncate">
            {t('sellerBilling.kpiActive')}
          </div>
          <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
            {loading && !kpi ? '…' : Number(kpi?.activeCount || 0)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold truncate">
            {t('sellerBilling.kpiOverdueCut')}
          </div>
          <div className="text-lg font-black text-rose-600 dark:text-rose-400 mt-0.5">
            {loading && !kpi ? '…' : Number(kpi?.overdueCutRequiredCount || 0)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold truncate">
            {t('adminSellerSepay.billing.kpiPaidRevenue')}
          </div>
          <div className="text-lg font-black text-indigo-600 dark:text-indigo-400 mt-0.5 truncate">
            {loading && !kpi ? '…' : formatCurrency(Number(kpi?.paidRevenueVnd || 0))}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-card border border-border">
          <div className="text-[11px] text-muted-foreground font-semibold truncate">
            {t('adminSellerSepay.billing.kpiFailedAlerts')}
          </div>
          <div className="text-lg font-black text-amber-600 dark:text-amber-400 mt-0.5">
            {loading && !kpi ? '…' : Number(kpi?.failedAlertsCount || 0)}
          </div>
        </div>
      </div>

      {/* Filter + Search + Sweep Toolbar */}
      <div className="p-3 rounded-2xl bg-card border border-border flex flex-wrap items-center justify-between gap-2.5">
        {mode === 'subscriptions' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'OVERDUE_CUT_REQUIRED', 'EXPIRING_SOON', 'ACTIVE', 'SHOP_CONFIRMED_CUT', 'PAUSED'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    statusFilter === st ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {st === 'all' ? t('sellerSepay.filter_all') : getSubStatusBadge(st).label}
                </button>
              )
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              ['all', 'overdue_cut_required', 'payment_mismatch', 'sepay_gateway_issue', 'payment_verified', 'cycle_expiring_soon'] as const
            ).map((ev) => (
              <button
                key={ev}
                type="button"
                onClick={() => setEventFilter(ev)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  eventFilter === ev ? 'bg-primary text-primary-foreground' : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                }`}
              >
                {ev === 'all' ? t('sellerSepay.filter_all') : ev}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          {mode === 'subscriptions' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                loadBilling({ q: searchQuery });
              }}
              className="flex items-center gap-1"
            >
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('adminSellerSepay.billing.searchPlaceholder')}
                  className="pl-8 pr-2.5 py-1.5 rounded-lg border border-border bg-background text-xs w-48"
                />
              </div>
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-bold cursor-pointer"
              >
                {t('adminSellerSepay.billing.searchBtn')}
              </button>
            </form>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => loadBilling()}
            className="px-3 py-1.5 rounded-lg border border-border bg-background hover:bg-muted text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('adminSellerSepay.refreshBtn')}</span>
          </button>

          <button
            type="button"
            disabled={sweeping}
            onClick={handleManualSweep}
            className="px-3 py-1.5 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{sweeping ? t('adminSellerSepay.billing.sweepingBtn') : t('adminSellerSepay.billing.sweepNowBtn')}</span>
          </button>
        </div>
      </div>

      {/* Mode 1: Global Daily Billing Subscriptions (Rule 9 table-fixed w-full = 100%) */}
      {mode === 'subscriptions' && (
        <div className="rounded-2xl bg-card border border-border overflow-hidden">
          {loading && subscriptions.length === 0 ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : subscriptions.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              {t('adminSellerSepay.billing.emptySubs')}
            </div>
          ) : (
            <table className="table-fixed w-full text-xs border-collapse">
              <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="w-[24%] px-3 py-2.5 text-left font-bold truncate">
                    {t('adminSellerSepay.billing.colShopProduct')}
                  </th>
                  <th className="w-[20%] px-3 py-2.5 text-left font-bold truncate">
                    {t('adminSellerSepay.billing.colBuyerPlan')}
                  </th>
                  <th className="w-[20%] px-3 py-2.5 text-left font-bold truncate">
                    {t('sellerBilling.colPeriodDue')}
                  </th>
                  <th className="w-[16%] px-3 py-2.5 text-left font-bold truncate">
                    {t('sellerBilling.colStatus')}
                  </th>
                  <th className="w-[20%] px-3 py-2.5 text-right font-bold truncate">
                    {t('sellerBilling.colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {subscriptions.map((sub) => {
                  const cyc = sub.latest_cycle;
                  const badge = getSubStatusBadge(sub.status);
                  const isCancelled = sub.status === 'CANCELLED';
                  const isPaused = sub.status === 'PAUSED';
                  return (
                    <tr key={sub.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-bold text-foreground truncate" title={sub.seller_name || sub.seller_id}>
                          {sub.seller_name || sub.seller_id}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate mt-0.5" title={sub.product_name || sub.product_id}>
                          {sub.product_name || sub.product_id}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div
                          className="font-semibold text-foreground truncate"
                          title={sub.buyer_display_name || sub.buyer_username || sub.buyer_email}
                        >
                          {sub.buyer_display_name || sub.buyer_username || sub.buyer_email || sub.buyer_member_id}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                          {sub.billing_mode === 'POSTPAID_DAILY' ? t('sellerBilling.modePostpaid') : t('sellerBilling.modePrepaid')} ·{' '}
                          {formatCurrency(Number(sub.unit_price_core || 0))}/{Number(sub.interval_hours || 24)}h
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        {cyc ? (
                          <div className="font-mono text-[11px] font-bold text-foreground truncate" title={cyc.invoice_memo_code}>
                            #{cyc.cycle_no} · {cyc.invoice_memo_code}
                          </div>
                        ) : null}
                        <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                          {formatDateTime(sub.next_due_at, language)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold truncate max-w-full ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-1 flex-wrap">
                          {isCancelled ? (
                            <span className="text-[10px] text-muted-foreground font-medium">—</span>
                          ) : isPaused ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActionNote('');
                                setPendingAction({ sub, nextStatus: 'ACTIVE' });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>{t('adminSellerSepay.billing.activateBtn')}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setActionNote('');
                                setPendingAction({ sub, nextStatus: 'PAUSED' });
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <PauseCircle className="w-3 h-3" />
                              <span>{t('adminSellerSepay.billing.pauseBtn')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Mode 2: Global Cut Alerts Audit Logs (Rule 9 table-fixed w-full = 100%) */}
      {mode === 'alerts' && (
        <div className="rounded-2xl bg-card border border-border overflow-hidden">
          {loading && alerts.length === 0 ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : alerts.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              {t('sellerBilling.emptyAlertLogs')}
            </div>
          ) : (
            <table className="table-fixed w-full text-xs border-collapse">
              <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="w-[14%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogTime')}</th>
                  <th className="w-[18%] px-3 py-2 text-left font-bold truncate">{t('adminSellerSepay.colSeller')}</th>
                  <th className="w-[16%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogEvent')}</th>
                  <th className="w-[10%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogChannel')}</th>
                  <th className="w-[28%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogDetail')}</th>
                  <th className="w-[14%] px-3 py-2 text-right font-bold truncate">{t('sellerBilling.colLogStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {alerts.map((al) => (
                  <tr key={al.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 text-[11px] text-muted-foreground truncate">
                      {formatDateTime(al.created_at, language)}
                    </td>
                    <td className="px-3 py-2 font-bold text-foreground truncate" title={al.seller_name || al.seller_id}>
                      {al.seller_name || al.seller_id}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-foreground truncate" title={al.event_type}>
                      {al.event_type}
                    </td>
                    <td className="px-3 py-2 text-[11px] uppercase font-mono text-muted-foreground truncate">
                      {al.channel}
                    </td>
                    <td className="px-3 py-2 truncate" title={`${al.title}: ${al.message}`}>
                      <span className="font-semibold text-foreground">{al.title}</span>
                      <span className="text-muted-foreground"> — {al.message}</span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          al.delivery_status === 'SENT'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : String(al.delivery_status || '').startsWith('SKIPPED')
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                        }`}
                        title={al.error_message || al.delivery_status}
                      >
                        {al.delivery_status === 'FAILED' && <AlertTriangle className="w-2.5 h-2.5" />}
                        <span>{al.delivery_status}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Confirmation Modal for Admin Status Update */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmStatusChange}
            className="w-full max-w-md rounded-2xl bg-card border border-border p-5 space-y-3 shadow-2xl"
          >
            <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
              {pendingAction.nextStatus === 'PAUSED' ? (
                <PauseCircle className="w-4 h-4 text-amber-600" />
              ) : (
                <CalendarClock className="w-4 h-4 text-emerald-600" />
              )}
              <span>{t('adminSellerSepay.billing.confirmModalTitle')}</span>
            </h3>
            <p className="text-xs text-muted-foreground">
              {t('adminSellerSepay.billing.confirmModalDesc', {
                shop: pendingAction.sub.seller_name || pendingAction.sub.seller_id,
                product: pendingAction.sub.product_name || pendingAction.sub.product_id,
                status: getSubStatusBadge(pendingAction.nextStatus).label,
              })}
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                {t('adminSellerSepay.billing.noteLabel')}
              </label>
              <input
                type="text"
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder={t('adminSellerSepay.billing.notePlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => setPendingAction(null)}
                className="px-3 py-1.5 rounded-xl border border-border bg-background hover:bg-muted text-xs font-bold cursor-pointer"
              >
                {t('adminSellerSepay.billing.cancelBtn')}
              </button>
              <button
                type="submit"
                disabled={updatingStatus}
                className="px-4 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{t('adminSellerSepay.billing.confirmBtn')}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default AdminDailyBillingSubPanel;
