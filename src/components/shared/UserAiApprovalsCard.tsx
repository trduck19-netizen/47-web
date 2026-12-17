import React, { useCallback, useEffect, useState } from 'react';
import { Check, ChevronDown, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface AiApprovalRow {
  id: string;
  actor_type: string;
  seller_id?: string | null;
  action_level: number;
  action_type: string;
  summary: string;
  estimated_amount_core: number;
  status: string;
  approval_reason: string;
  expires_at: string;
  created_at: string;
}

interface UserAiApprovalsCardProps {
  highlightId?: string | null;
  compactWhenEmpty?: boolean;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

function getWebSessionToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  } catch {
    return '';
  }
}

function extractApprovalIdFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = window.location.pathname.match(/\/ai-approvals\/([^/?#]+)/i);
  if (pathMatch?.[1]) return decodeURIComponent(pathMatch[1]);
  const hashMatch = window.location.hash.match(/\/approvals\/([^/?#]+)/i);
  if (hashMatch?.[1]) return decodeURIComponent(hashMatch[1]);
  return null;
}

export const UserAiApprovalsCard: React.FC<UserAiApprovalsCardProps> = ({
  highlightId,
  compactWhenEmpty = false,
  onShowToast,
}) => {
  const { t } = useLanguage();
  const [rows, setRows] = useState<AiApprovalRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string>('');
  const [manualExpanded, setManualExpanded] = useState(false);
  const targetId = highlightId || extractApprovalIdFromLocation();

  const loadApprovals = useCallback(async () => {
    const token = getWebSessionToken();
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/user/ai-approvals', {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && Array.isArray(data.approvals)) {
        setRows(data.approvals);
      }
    } catch {
      // keep silent on network hiccup
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  const handleDecision = async (approvalId: string, action: 'approve' | 'reject') => {
    const token = getWebSessionToken();
    if (!token || busyId) return;
    setBusyId(approvalId);
    setFeedback('');
    try {
      const res = await fetch(`/api/user/ai-approvals/${encodeURIComponent(approvalId)}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        credentials: 'same-origin',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setFeedback(t('agentHitl.decidedOk'));
        onShowToast?.(t('agentHitl.title'), t('agentHitl.decidedOk'), 'success');
        await loadApprovals();
      } else {
        const msg = data?.error || t('agentHitl.actionErr');
        setFeedback(msg);
        onShowToast?.(t('agentHitl.title'), msg, 'error');
      }
    } catch {
      setFeedback(t('agentHitl.actionErr'));
      onShowToast?.(t('agentHitl.title'), t('agentHitl.actionErr'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = rows.filter((r) => r.status === 'PENDING').length;
  const isCompactMode = Boolean(compactWhenEmpty && pendingCount === 0 && !targetId && !feedback && !manualExpanded);

  if (isCompactMode) {
    return (
      <div
        data-testid="user-ai-approvals-card"
        data-compact="true"
        className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white flex flex-wrap items-center justify-between gap-2 text-xs"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="font-bold truncate">{t('agentHitl.title')}</span>
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 font-semibold text-[10px] shrink-0">
            {t('agentHitl.zeroPendingBadge')}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={loadApprovals}
            className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
            aria-label={t('common.refresh')}
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          {rows.length > 0 && (
            <button
              type="button"
              onClick={() => setManualExpanded(true)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1 cursor-pointer text-[11px]"
            >
              <span>{t('agentHitl.viewHistoryBtn')}</span>
              <ChevronDown className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="user-ai-approvals-card"
      className="p-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white space-y-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
          <span className="font-bold truncate">{t('agentHitl.title')}</span>
          {pendingCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 font-bold text-[11px]">
              {pendingCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {compactWhenEmpty && pendingCount === 0 && !targetId && (
            <button
              type="button"
              onClick={() => setManualExpanded(false)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-[11px] cursor-pointer"
            >
              {t('agentHitl.collapseBtn')}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={loadApprovals}
            aria-label={t('common.refresh')}
            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('agentHitl.awaitingApproval')}</p>

      {feedback && (
        <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">{feedback}</p>
      )}

      {rows.length === 0 ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 py-1">{t('agentHitl.empty')}</p>
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
          {rows.slice(0, 12).map((row) => {
            const isHighlighted = Boolean(targetId && row.id === targetId);
            const isPending = row.status === 'PENDING';
            const isBusy = busyId === row.id;
            return (
              <div
                key={row.id}
                className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  isHighlighted
                    ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                      {row.action_type}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        isPending
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : row.status === 'APPROVED'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-900 dark:text-white break-words">{row.summary}</p>
                  <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate" title={row.id}>
                    {row.id} · {row.approval_reason}
                  </p>
                </div>
                {isPending && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDecision(row.id, 'approve')}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('agentHitl.approveBtn')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDecision(row.id, 'reject')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t('agentHitl.rejectBtn')}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
