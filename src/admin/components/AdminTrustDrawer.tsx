import React, { useEffect, useState } from 'react';
import { History, Loader2, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getClientTrustTier } from '../../utils/trustTier';
import { useModalEscape } from '../../hooks/useModalEscape';

interface TrustLogItem {
  id: string;
  delta: number;
  score_before: number;
  score_after: number;
  reason_code: string;
  reason_text: string;
  actor_id: string | null;
  created_at: string;
}

interface AdminTrustDrawerProps {
  isOpen: boolean;
  entityType: 'SELLER' | 'MEMBER';
  entityId: string;
  entityName: string;
  initialScore?: number;
  onClose: () => void;
  onAdjusted?: (newScore: number) => void;
  onShowToast?: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

function getAdminHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const token =
    localStorage.getItem('pine_admin_token') ||
    localStorage.getItem('pine_auth_token') ||
    '';
  const adminKey =
    localStorage.getItem('pine_admin_api_key') ||
    localStorage.getItem('pine_sync_key') ||
    '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (adminKey) headers['X-Admin-Key'] = adminKey;
  return headers;
}

export const AdminTrustDrawer: React.FC<AdminTrustDrawerProps> = ({
  isOpen,
  entityType,
  entityId,
  entityName,
  initialScore,
  onClose,
  onAdjusted,
  onShowToast,
}) => {
  const { t } = useLanguage();
  const fallback = entityType === 'SELLER' ? 75 : 70;
  const [loading, setLoading] = useState(false);
  const [score, setScore] = useState<number>(initialScore ?? fallback);
  const [logs, setLogs] = useState<TrustLogItem[]>([]);
  const [deltaStr, setDeltaStr] = useState<string>('-5');
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [forbiddenMsg, setForbiddenMsg] = useState<string>('');
  useModalEscape(isOpen, onClose);

  const loadOverview = async () => {
    if (!entityId) return;
    setLoading(true);
    setForbiddenMsg('');
    try {
      const qs = new URLSearchParams({
        entity_type: entityType,
        entity_id: entityId,
        limit: '25',
      });
      const res = await fetch(`/api/admin/trust?${qs.toString()}`, {
        headers: getAdminHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (typeof data?.entity_summary?.score === 'number') {
          setScore(data.entity_summary.score);
        }
        setLogs(Array.isArray(data.logs) ? data.logs : []);
      }
    } catch {
      setLogs([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && entityId) {
      setScore(initialScore ?? fallback);
      loadOverview();
    }
  }, [isOpen, entityType, entityId]);

  if (!isOpen) return null;

  const tierInfo = getClientTrustTier(score, fallback);
  const tierLabel = t(`trust.tiers.${tierInfo.tier}`);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const delta = Math.trunc(Number(deltaStr));
    if (!Number.isFinite(delta) || delta === 0 || reason.trim().length < 3) return;
    setSubmitting(true);
    setForbiddenMsg('');
    try {
      const res = await fetch('/api/admin/trust/adjust', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          entity_type: entityType,
          entity_id: entityId,
          delta,
          reason: reason.trim(),
        }),
      });
      const data: any = await res.json().catch(() => null);
      if (res.status === 403) {
        setForbiddenMsg(data?.error || t('trust.admin.forbiddenNote'));
        return;
      }
      if (!res.ok || !data?.success) {
        onShowToast?.(t('trust.admin.adjustError'), data?.error || '', 'error');
        return;
      }
      const nextScore = Number(data.score_after ?? score);
      setScore(nextScore);
      setReason('');
      onAdjusted?.(nextScore);
      onShowToast?.(t('trust.admin.adjustSuccess'), `${score} → ${nextScore}`, 'success');
      await loadOverview();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={entityType === 'SELLER' ? t('trust.admin.drawerTitleSeller') : t('trust.admin.drawerTitleMember')}
    >
      <div className="w-full max-w-md bg-card border-l border-border h-full flex flex-col shadow-2xl">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold text-foreground flex items-center gap-1.5 truncate">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="truncate">
                {entityType === 'SELLER' ? t('trust.admin.drawerTitleSeller') : t('trust.admin.drawerTitleMember')}
              </span>
            </h3>
            <p className="text-[11px] text-muted-foreground truncate" title={entityName}>
              {entityName} ({entityId})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Score Card */}
          <div className="p-3.5 rounded-2xl bg-muted/40 border border-border flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-muted-foreground font-semibold">{t('trust.admin.currentScore')}</div>
              <div className="text-2xl font-black text-foreground">
                {score} <span className="text-xs font-medium text-muted-foreground">/ 100</span>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${tierInfo.badgeClass}`}>
              {tierLabel}
            </span>
          </div>

          {/* Adjust Form */}
          <form onSubmit={handleAdjust} className="p-3.5 rounded-2xl border border-border bg-background space-y-3">
            <div className="font-bold text-foreground flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
              <span>{t('trust.admin.adjustSectionTitle')}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-1">
                <label className="block text-[11px] text-muted-foreground mb-1">{t('trust.admin.deltaLabel')}</label>
                <input
                  type="number"
                  min={-50}
                  max={50}
                  step={1}
                  required
                  value={deltaStr}
                  onChange={(e) => setDeltaStr(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-xs font-mono font-bold"
                />
                <span className="text-[10px] text-muted-foreground mt-0.5 block">{t('trust.admin.deltaRangeHint')}</span>
              </div>
              <div className="col-span-2">
                <label className="block text-[11px] text-muted-foreground mb-1">{t('trust.admin.reasonLabel')}</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t('trust.admin.reasonPlaceholder')}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-card text-xs"
                />
              </div>
            </div>
            {forbiddenMsg && (
              <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-500 text-[11px] font-medium">
                {forbiddenMsg}
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting || reason.trim().length < 3}
                className="px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground font-bold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? t('trust.admin.applyingBtn') : t('trust.admin.applyBtn')}
              </button>
            </div>
          </form>

          {/* History Logs */}
          <div className="space-y-2">
            <div className="font-bold text-foreground flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-sky-500" />
                <span>{t('trust.admin.historyTitle')}</span>
              </span>
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />}
            </div>

            {!loading && logs.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-border text-center text-muted-foreground">
                {t('trust.admin.emptyLogs')}
              </div>
            ) : (
              <div className="space-y-2">
                {logs.map((row) => (
                  <div key={row.id} className="p-2.5 rounded-xl border border-border bg-background/70 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono font-extrabold ${
                          row.delta > 0 ? 'text-emerald-500' : row.delta < 0 ? 'text-rose-500' : 'text-muted-foreground'
                        }`}
                      >
                        {row.delta > 0 ? `+${row.delta}` : row.delta} ({row.score_before} → {row.score_after})
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground">{row.reason_code}</span>
                    </div>
                    <div className="text-[11px] text-foreground">{row.reason_text}</div>
                    <div className="text-[10px] text-muted-foreground flex justify-between gap-2">
                      <span>{row.actor_id || '-'}</span>
                      <span>{row.created_at ? new Date(row.created_at).toLocaleString() : ''}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminTrustDrawer;
