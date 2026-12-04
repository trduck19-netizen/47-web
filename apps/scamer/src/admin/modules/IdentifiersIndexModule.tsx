import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, CheckCircle2, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';

export const IdentifiersIndexModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  const { t } = useLanguage();
  const [type, setType] = useState('');
  const [riskStatus, setRiskStatus] = useState('');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: '30' });
    if (type) qs.set('type', type);
    if (riskStatus) qs.set('risk_status', riskStatus);
    if (q.trim()) qs.set('q', q.trim());
    apiFetch(`/api/admin/identifiers?${qs.toString()}`, { adminAuth: true })
      .then((res) => {
        if (res?.ok) setItems(res.items || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [type, riskStatus, q]);

  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (id: string, nextStatus: string) => {
    try {
      await apiFetch(`/api/admin/identifiers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        adminAuth: true,
        body: JSON.stringify({ risk_status: nextStatus }),
      });
      onToast(nextStatus, id, 'success');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label={t('admin.identifiers.colType')} className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
            <option value="">{t('common.all')}</option>
            {['BANK_ACCOUNT', 'PHONE', 'WEBSITE', 'FACEBOOK', 'ZALO', 'TELEGRAM', 'TIKTOK', 'CRYPTO', 'EMAIL', 'NAME_ALIAS'].map((tp) => (
              <option key={tp} value={tp}>{t(`idTypes.${tp}`)}</option>
            ))}
          </select>
          <select value={riskStatus} onChange={(e) => setRiskStatus(e.target.value)} aria-label={t('admin.identifiers.colRisk')} className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800">
            <option value="">{t('common.all')}</option>
            <option value="CONFIRMED_SCAM">CONFIRMED_SCAM</option>
            <option value="HIGH">HIGH</option>
            <option value="CAUTION">CAUTION</option>
            <option value="CLEARED">CLEARED</option>
          </select>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Account / Phone / Domain..." className="h-9 w-48 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800" />
        </div>
        <button type="button" onClick={load} className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-2.5 text-xs font-semibold dark:border-slate-700">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Rule 9 Fixed Table (100% sum) */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div tabIndex={0} role="region" aria-label={t('admin.identifiers.title')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[30%] px-3 py-2.5">{t('admin.identifiers.colValue')}</th>
                <th scope="col" className="w-[14%] px-3 py-2.5">{t('admin.identifiers.colType')}</th>
                <th scope="col" className="w-[18%] px-3 py-2.5">{t('admin.identifiers.colRisk')}</th>
                <th scope="col" className="w-[14%] px-3 py-2.5">{t('admin.identifiers.colStats')}</th>
                <th scope="col" className="w-[24%] px-3 py-2.5">{t('admin.identifiers.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">{t('common.loading')}</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">{t('common.noData')}</td></tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-mono font-bold text-slate-900 dark:text-white" title={item.display_value}>
                        {item.display_value}
                      </div>
                      <div className="truncate text-[10px] text-slate-400" title={item.masked_value}>
                        Masked: {item.masked_value}
                      </div>
                    </td>
                    <td className="truncate px-3 py-2.5">{t(`idTypes.${item.id_type}`)}</td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        item.risk_status === 'CONFIRMED_SCAM' ? 'bg-red-600 text-white'
                        : item.risk_status === 'HIGH' ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                        : item.risk_status === 'CLEARED' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}>
                        {item.risk_status} • {item.risk_score}
                      </span>
                    </td>
                    <td className="truncate px-3 py-2.5 font-mono text-[11px]">
                      {item.report_count} / {item.source_count}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        <button type="button" onClick={() => setStatus(item.id, 'CONFIRMED_SCAM')} className="inline-flex items-center gap-0.5 rounded-md bg-red-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-red-700">
                          <ShieldAlert className="h-3 w-3" />
                          <span>{t('admin.identifiers.markConfirmed')}</span>
                        </button>
                        <button type="button" onClick={() => setStatus(item.id, 'CLEARED')} className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>{t('admin.identifiers.markCleared')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
