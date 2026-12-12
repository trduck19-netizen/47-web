import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Unlock,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useModalEscape } from '../../hooks/useModalEscape';
import { formatDateTime } from '../../utils/formatUtils';

export interface AdminPromoExtensionsPanelProps {
  getAdminHeaders: () => Record<string, string>;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  onSellerUpdated?: () => void;
}

export const AdminPromoExtensionsPanel: React.FC<AdminPromoExtensionsPanelProps> = ({
  getAdminHeaders,
  onShowToast,
  onSellerUpdated,
}) => {
  const { t, language } = useLanguage();

  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [summary, setSummary] = useState<{
    total: number;
    approved: number;
    rejected: number;
    clawed_back: number;
  }>({ total: 0, approved: 0, rejected: 0, clawed_back: 0 });

  const [pendingAction, setPendingAction] = useState<{
    type: 'manual_clawback' | 'unban_seller';
    row: any;
  } | null>(null);
  const [actionReason, setActionReason] = useState<string>('');
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  useModalEscape(Boolean(pendingAction), () => {
    if (!submittingAction) setPendingAction(null);
  });

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('limit', '60');
      if (statusFilter) qs.set('status', statusFilter);
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());

      const res = await fetch(`/api/admin/promo-extensions?${qs.toString()}`, {
        method: 'GET',
        headers: getAdminHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        const list = Array.isArray(data.submissions)
          ? data.submissions
          : Array.isArray(data.logs)
            ? data.logs
            : [];
        setSubmissions(list);
        const s = data.summary || data.stats || {};
        setSummary({
          total: Number(s.total ?? list.length),
          approved: Number(
            s.approved ?? list.filter((r: any) => String(r.status).toUpperCase() === 'APPROVED').length
          ),
          rejected: Number(
            s.rejected ?? list.filter((r: any) => String(r.status).toUpperCase() === 'REJECTED').length
          ),
          clawed_back: Number(
            s.clawed_back ?? list.filter((r: any) => String(r.status).toUpperCase() === 'CLAWED_BACK').length
          ),
        });
      } else {
        onShowToast?.(t('common.error'), data?.error || t('common.error'), 'error');
      }
    } catch {
      onShowToast?.(t('common.error'), t('common.error'), 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, searchQuery, getAdminHeaders, onShowToast, t]);

  useEffect(() => {
    void fetchLogs();
  }, [statusFilter]);

  const handleConfirmAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction || submittingAction) return;
    setSubmittingAction(true);
    try {
      const payload =
        pendingAction.type === 'manual_clawback'
          ? {
              action: 'manual_clawback',
              submission_id: pendingAction.row.id,
              ...(actionReason.trim() ? { reason: actionReason.trim() } : {}),
            }
          : {
              action: 'unban_seller',
              seller_id: pendingAction.row.seller_id,
              reset_strikes: true,
            };

      const res = await fetch('/api/admin/promo-extensions', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify(payload),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        onShowToast?.(t('common.success'), data?.message || t('common.success'), 'success');
        setPendingAction(null);
        setActionReason('');
        await fetchLogs();
        onSellerUpdated?.();
      } else {
        onShowToast?.(t('common.error'), data?.error || t('common.error'), 'error');
      }
    } catch {
      onShowToast?.(t('common.error'), t('common.error'), 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const renderStatusPill = (status: string) => {
    const norm = String(status || '').toUpperCase();
    if (norm === 'APPROVED') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
          {t('sellerPromo.statusApproved')}
        </span>
      );
    }
    if (norm === 'CLAWED_BACK') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
          {t('sellerPromo.statusClawedBack')}
        </span>
      );
    }
    return (
      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
        {t('sellerPromo.statusRejected')}
      </span>
    );
  };

  const renderAuditPill = (auditStatus: string) => {
    const norm = String(auditStatus || 'SKIPPED').toUpperCase();
    if (norm === 'ALIVE') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
          {t('sellerPromo.auditAlive')}
        </span>
      );
    }
    if (norm === 'PENDING') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/25">
          {t('sellerPromo.auditPending')}
        </span>
      );
    }
    if (norm === 'CLAWED_BACK') {
      return (
        <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25">
          {t('sellerPromo.auditClawedBack')}
        </span>
      );
    }
    return (
      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
        {t('sellerPromo.auditSkipped')}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: t('adminMarketplace.quotasPromo.logsSummaryTotal'),
            value: summary.total,
            tone: 'text-slate-900 dark:text-white',
          },
          {
            label: t('adminMarketplace.quotasPromo.logsSummaryApproved'),
            value: summary.approved,
            tone: 'text-emerald-600 dark:text-emerald-400',
          },
          {
            label: t('adminMarketplace.quotasPromo.logsSummaryRejected'),
            value: summary.rejected,
            tone: 'text-rose-600 dark:text-rose-400',
          },
          {
            label: t('adminMarketplace.quotasPromo.logsSummaryClawedBack'),
            value: summary.clawed_back,
            tone: 'text-amber-600 dark:text-amber-400',
          },
        ].map((card, idx) => (
          <div
            key={idx}
            className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs"
          >
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              {card.label}
            </div>
            <div className={`text-xl font-black tabular-nums mt-1 ${card.tone}`}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void fetchLogs();
                }
              }}
              placeholder={t('adminMarketplace.quotasPromo.colShop')}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
          >
            <option value="">{t('common.all')}</option>
            <option value="APPROVED">{t('sellerPromo.statusApproved')}</option>
            <option value="REJECTED">{t('sellerPromo.statusRejected')}</option>
            <option value="CLAWED_BACK">{t('sellerPromo.statusClawedBack')}</option>
          </select>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void fetchLogs()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('sellerModerationTable.refresh')}</span>
        </button>
      </div>

      {/* Desktop Table (Rule 9: table-fixed w-full, 100% col width sum, Light/Dark explicit) */}
      <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        <table className="table-fixed w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400 font-bold">
            <tr>
              <th style={{ width: '20%' }} className="p-3">{t('adminMarketplace.quotasPromo.colShop')}</th>
              <th style={{ width: '28%' }} className="p-3">{t('adminMarketplace.quotasPromo.colUrl')}</th>
              <th style={{ width: '14%' }} className="p-3">{t('adminMarketplace.quotasPromo.colScoreDays')}</th>
              <th style={{ width: '18%' }} className="p-3">{t('adminMarketplace.quotasPromo.colAuditStatus')}</th>
              <th style={{ width: '20%' }} className="p-3 text-right">{t('adminMarketplace.quotasPromo.colAction')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {loading && submissions.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-500 dark:text-slate-400">
                  <div className="flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-violet-500" />
                    <span>{t('common.loading')}</span>
                  </div>
                </td>
              </tr>
            ) : submissions.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-slate-500 dark:text-slate-400">
                  {t('adminMarketplace.quotasPromo.emptyLogs')}
                </td>
              </tr>
            ) : (
              submissions.map((row) => {
                const linkUrl = String(row.canonical_url || row.raw_url || '');
                const daysAdded = Number(row.effective_days_added ?? row.awarded_days ?? 0);
                const isSellerBanned = Boolean(row.promo_extension_banned || row.seller_promo_banned);
                const isApproved = String(row.status || '').toUpperCase() === 'APPROVED';

                return (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="p-3">
                      <div className="font-bold text-slate-900 dark:text-white truncate" title={row.seller_name || row.seller_id}>
                        {row.seller_name || row.seller_id}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {row.seller_slug ? `/${row.seller_slug}` : row.seller_id} · {formatDateTime(row.created_at, language)}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                          {row.platform || 'WEB'}
                        </span>
                        <a
                          href={linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={linkUrl}
                          className="text-violet-600 dark:text-violet-400 hover:underline truncate font-medium"
                        >
                          {row.fetched_title || linkUrl}
                        </a>
                        <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
                      </div>
                      {(row.reject_reason || row.ai_reasoning) && (
                        <div
                          className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5"
                          title={String(row.reject_reason || row.ai_reasoning)}
                        >
                          {row.reject_reason || row.ai_reasoning}
                        </div>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="font-bold tabular-nums text-slate-900 dark:text-white">
                        {Number(row.final_score ?? 0)}/100
                      </div>
                      <div className="text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {daysAdded > 0 ? `+${daysAdded}` : '0'}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1">
                        {renderStatusPill(row.status)}
                        {renderAuditPill(row.audit_status)}
                      </div>
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        {isApproved && (
                          <button
                            type="button"
                            onClick={() => {
                              setActionReason('');
                              setPendingAction({ type: 'manual_clawback', row });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold text-[11px] cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>{t('adminMarketplace.quotasPromo.clawbackBtn')}</span>
                          </button>
                        )}
                        {isSellerBanned && (
                          <button
                            type="button"
                            onClick={() => {
                              setActionReason('');
                              setPendingAction({ type: 'unban_seller', row });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] cursor-pointer"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>{t('adminMarketplace.quotasPromo.unbanBtn')}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards (390x844 Zero Overflow) */}
      <div className="md:hidden space-y-2.5">
        {submissions.map((row) => {
          const linkUrl = String(row.canonical_url || row.raw_url || '');
          const daysAdded = Number(row.effective_days_added ?? row.awarded_days ?? 0);
          const isSellerBanned = Boolean(row.promo_extension_banned || row.seller_promo_banned);
          const isApproved = String(row.status || '').toUpperCase() === 'APPROVED';

          return (
            <div
              key={row.id}
              className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900 dark:text-white truncate">
                  {row.seller_name || row.seller_id}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {renderStatusPill(row.status)}
                </div>
              </div>
              <a
                href={linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-violet-600 dark:text-violet-400 hover:underline break-all font-medium"
              >
                {row.fetched_title || linkUrl}
              </a>
              <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-bold tabular-nums">
                  {Number(row.final_score ?? 0)}/100 · {daysAdded > 0 ? `+${daysAdded}` : '0'}
                </span>
                {renderAuditPill(row.audit_status)}
              </div>
              {(isApproved || isSellerBanned) && (
                <div className="flex flex-wrap gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800">
                  {isApproved && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionReason('');
                        setPendingAction({ type: 'manual_clawback', row });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold text-[11px] cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{t('adminMarketplace.quotasPromo.clawbackBtn')}</span>
                    </button>
                  )}
                  {isSellerBanned && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionReason('');
                        setPendingAction({ type: 'unban_seller', row });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] cursor-pointer"
                    >
                      <Unlock className="w-3 h-3" />
                      <span>{t('adminMarketplace.quotasPromo.unbanBtn')}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* In-App Confirmation Modal (Rule 9: Zero window.confirm/prompt, Light/Dark Explicit) */}
      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4 text-slate-900 dark:text-white">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold flex items-center gap-2">
                {pendingAction.type === 'manual_clawback' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                )}
                <span>
                  {pendingAction.type === 'manual_clawback'
                    ? t('adminMarketplace.quotasPromo.clawbackBtn')
                    : t('adminMarketplace.quotasPromo.unbanBtn')}
                </span>
              </h4>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => setPendingAction(null)}
                aria-label={t('common.close')}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <div className="font-bold">{pendingAction.row.seller_name || pendingAction.row.seller_id}</div>
              <div className="text-slate-600 dark:text-slate-400 break-all">
                {pendingAction.row.canonical_url || pendingAction.row.raw_url}
              </div>
            </div>

            <form onSubmit={(e) => void handleConfirmAction(e)} className="space-y-3 text-xs">
              {pendingAction.type === 'manual_clawback' && (
                <div>
                  <label className="block font-semibold mb-1 text-slate-700 dark:text-slate-200">
                    {t('adminMarketplace.quotasPromo.colAction')}
                  </label>
                  <input
                    type="text"
                    value={actionReason}
                    onChange={(e) => setActionReason(e.target.value)}
                    placeholder={pendingAction.row.verification_code || 'PUM-...'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={() => setPendingAction(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer disabled:opacity-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submittingAction}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-white font-bold cursor-pointer disabled:opacity-50 ${
                    pendingAction.type === 'manual_clawback'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  {submittingAction ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {pendingAction.type === 'manual_clawback'
                      ? t('adminMarketplace.quotasPromo.clawbackBtn')
                      : t('adminMarketplace.quotasPromo.unbanBtn')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPromoExtensionsPanel;
