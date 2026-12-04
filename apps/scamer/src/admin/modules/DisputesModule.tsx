import React, { useCallback, useEffect, useState } from 'react';
import { Check, X, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';
import { NativeModalDialog } from '../../components/shared/ConfirmDialog';

export const DisputesModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  const { t } = useLanguage();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<{ item: any; decision: 'UPHELD_REMOVED' | 'REJECTED' } | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    apiFetch('/api/admin/disputes', { adminAuth: true })
      .then((res) => {
        if (res?.ok) setItems(res.items || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleResolve = async () => {
    if (!target) return;
    try {
      await apiFetch(`/api/admin/disputes/${encodeURIComponent(target.item.id)}/resolve`, {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({ decision: target.decision, resolutionNote: note }),
      });
      onToast(target.decision, target.item.dispute_code, 'success');
      setTarget(null);
      setNote('');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-bold">{t('admin.disputes.title')}</h2>
        <button type="button" onClick={load} className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Rule 9 Fixed Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div tabIndex={0} role="region" aria-label={t('admin.disputes.title')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[22%] px-3 py-2.5">{t('admin.disputes.colCode')}</th>
                <th scope="col" className="w-[32%] px-3 py-2.5">{t('admin.disputes.colReason')}</th>
                <th scope="col" className="w-[14%] px-3 py-2.5">{t('admin.disputes.colSla')}</th>
                <th scope="col" className="w-[12%] px-3 py-2.5">{t('admin.disputes.colStatus')}</th>
                <th scope="col" className="w-[20%] px-3 py-2.5">{t('admin.disputes.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">{t('common.loading')}</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">{t('common.noData')}</td></tr>
              ) : (
                items.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-mono font-bold">{d.dispute_code}</div>
                      <div className="truncate text-[10px] text-slate-500" title={`${d.claimant_name} - ${d.claimant_contact}`}>
                        {d.claimant_name} ({d.claimant_contact})
                      </div>
                    </td>
                    <td className="truncate px-3 py-2.5" title={d.reason}>{d.reason}</td>
                    <td className="truncate px-3 py-2.5 text-[11px] text-amber-600">{d.sla_deadline_at}</td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold dark:bg-slate-800">
                        {d.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {(d.status === 'PENDING' || d.status === 'IN_REVIEW') && (
                        <div className="flex flex-wrap gap-1">
                          <button type="button" onClick={() => setTarget({ item: d, decision: 'UPHELD_REMOVED' })} className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white">
                            <Check className="h-3 w-3" />
                            <span>{t('admin.disputes.upholdRemove')}</span>
                          </button>
                          <button type="button" onClick={() => setTarget({ item: d, decision: 'REJECTED' })} className="inline-flex items-center rounded-md bg-red-600 px-2 py-1 text-[10px] font-bold text-white">
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <NativeModalDialog open={Boolean(target)} title={`${target?.decision || ''} — ${target?.item?.dispute_code || ''}`} onClose={() => setTarget(null)}>
        <div className="space-y-3 text-xs">
          <p className="rounded-lg bg-slate-100 p-2.5 dark:bg-slate-800">{target?.item?.reason}</p>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Resolution note..." className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800" />
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setTarget(null)} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700">
              {t('common.cancel')}
            </button>
            <button type="button" onClick={handleResolve} className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white">
              {t('common.confirm')}
            </button>
          </div>
        </div>
      </NativeModalDialog>
    </div>
  );
};
