import React, { useCallback, useEffect, useState } from 'react';
import { Check, X, EyeOff, Trash2, Plus, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';
import { NativeModalDialog } from '../../components/shared/ConfirmDialog';

interface ModerationProps {
  defaultStatus?: string;
  titleKey?: string;
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}

export const ModerationQueueModule: React.FC<ModerationProps> = ({
  defaultStatus = 'PENDING',
  titleKey = 'admin.moderation.title',
  onToast,
}) => {
  const { t, language } = useLanguage();
  const [statusFilter, setStatusFilter] = useState(defaultStatus);
  const [sourceFilter, setSourceFilter] = useState('');
  const [verifFilter, setVerifFilter] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [sources, setSources] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<{ report: any; decision: string } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  // Create form state
  const [newSource, setNewSource] = useState('SCAMER_COMMUNITY');
  const [newCat, setNewCat] = useState('BANK_SCAM');
  const [newTitle, setNewTitle] = useState('');
  const [newAccused, setNewAccused] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newIdType, setNewIdType] = useState('BANK_ACCOUNT');
  const [newIdValue, setNewIdValue] = useState('');
  const [newBank, setNewBank] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    const qs = new URLSearchParams({ limit: '25' });
    if (statusFilter) qs.set('status', statusFilter);
    if (sourceFilter) qs.set('source', sourceFilter);
    if (verifFilter) qs.set('verification', verifFilter);
    if (search.trim()) qs.set('q', search.trim());
    apiFetch(`/api/admin/reports?${qs.toString()}`, { adminAuth: true })
      .then((res) => {
        if (res?.ok) setItems(res.items || []);
      })
      .catch((err) => onToast(t('common.error'), err?.message, 'error'))
      .finally(() => setLoading(false));
  }, [statusFilter, sourceFilter, verifFilter, search, onToast, t]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    apiFetch('/api/admin/sources', { adminAuth: true })
      .then((res) => {
        if (res?.ok) setSources(res.sources || []);
      })
      .catch(() => {});
  }, []);

  const confirmDecision = async () => {
    if (!pendingAction) return;
    try {
      await apiFetch(`/api/admin/reports/${encodeURIComponent(pendingAction.report.id)}/moderate`, {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({ decision: pendingAction.decision, note: actionNote }),
      });
      onToast(pendingAction.decision, pendingAction.report.tracking_code, 'success');
      setPendingAction(null);
      setActionNote('');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/reports', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({
          sourceKey: newSource,
          category: newCat,
          title: newTitle,
          accusedName: newAccused || null,
          amountVnd: Number(newAmount.replace(/[^\d]/g, '') || 0),
          description: newDesc,
          status: 'APPROVED',
          identifiers: [{ idType: newIdType, value: newIdValue, bankHint: newBank || null, isPrimary: true }],
        }),
      });
      onToast(t('common.save'), newTitle, 'success');
      setCreateOpen(false);
      setNewTitle('');
      setNewIdValue('');
      setNewDesc('');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const fmtMoney = (v: number) =>
    v > 0 ? `${Number(v).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}` : '—';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('admin.moderation.colStatus')}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{t('common.all')}</option>
            <option value="PENDING">PENDING</option>
            <option value="APPROVED">APPROVED</option>
            <option value="NEED_MORE_INFO">NEED_MORE_INFO</option>
            <option value="REJECTED">REJECTED</option>
            <option value="HIDDEN">HIDDEN</option>
          </select>
          <select
            aria-label={t('admin.moderation.verifAll')}
            value={verifFilter}
            onChange={(e) => setVerifFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{t('admin.moderation.verifAll')}</option>
            <option value="COMMUNITY_SUBMITTED">{t('admin.moderation.verifCommunity')}</option>
            <option value="SOURCE_UNVERIFIED">{t('admin.moderation.verifSourceUnverified')}</option>
            <option value="SOURCE_VERIFIED">{t('admin.moderation.verifSourceVerified')}</option>
            <option value="ADMIN_VERIFIED">{t('admin.moderation.verifAdminVerified')}</option>
          </select>
          <select
            aria-label={t('reports.filterSource')}
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">{t('common.all')}</option>
            {(sources.length > 0
              ? sources.map((s) => s.source_key)
              : ['ADMIN_VN', 'ADMINVIETNAM_VN', 'CHECKSCAM_COM_VN', 'CHECKSCAM_VN', 'SCAMER_COMMUNITY', 'OFFICIAL_IMPORT']
            ).map((s) => (
              <option key={s} value={s}>
                {getSourceDisplayName(s, sources, language, t)}
              </option>
            ))}
          </select>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="RPT-... / Title"
            className="h-9 w-44 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold dark:border-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('admin.moderation.createReportBtn')}</span>
          </button>
        </div>
      </div>

      {/* Rule 9 Single-Screen Fixed Table (100% column sum, zero overflow) */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div tabIndex={0} role="region" aria-label={t(titleKey)}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[30%] px-3 py-2.5">{t('admin.moderation.colReport')}</th>
                <th scope="col" className="w-[24%] px-3 py-2.5">{t('admin.moderation.colIdentifiers')}</th>
                <th scope="col" className="w-[15%] px-3 py-2.5">{t('admin.moderation.colSource')}</th>
                <th scope="col" className="w-[11%] px-3 py-2.5">{t('admin.moderation.colStatus')}</th>
                <th scope="col" className="w-[20%] px-3 py-2.5">{t('admin.moderation.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                    {t('common.loading')}
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                    {t('common.noData')}
                  </td>
                </tr>
              ) : (
                items.map((rep) => (
                  <tr key={rep.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2.5">
                      <div className="truncate font-bold text-slate-900 dark:text-white" title={rep.title}>
                        {rep.title}
                      </div>
                      <div className="truncate font-mono text-[10px] text-slate-400" title={rep.accused_name || ''}>
                        {rep.tracking_code} • {rep.accused_name || '—'}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {(rep.identifiers || []).slice(0, 2).map((idf: any, idx: number) => (
                        <div
                          key={idf.id || idx}
                          className="truncate font-mono text-[11px] font-semibold text-red-700 dark:text-red-300"
                          title={idf.display_value}
                        >
                          {idf.display_value}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-semibold" title={getSourceDisplayName(rep.source_key, sources, language, t)}>
                        {getSourceDisplayName(rep.source_key, sources, language, t)}
                      </div>
                      <div className="truncate text-[11px] text-red-600">{fmtMoney(rep.amount_vnd)}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          rep.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : rep.status === 'PENDING'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {rep.status}
                      </span>
                      {rep.source_verification === 'SOURCE_UNVERIFIED' && (
                        <div className="mt-0.5 truncate text-[9px] font-bold text-purple-600 dark:text-purple-300" title={t('admin.moderation.verifSourceUnverified')}>
                          {t('admin.moderation.verifSourceUnverified')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {rep.status !== 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => setPendingAction({ report: rep, decision: 'APPROVED' })}
                            title={t('admin.moderation.approve')}
                            className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3 w-3" />
                            <span>{t('admin.moderation.approve')}</span>
                          </button>
                        )}
                        {rep.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => setPendingAction({ report: rep, decision: 'REJECTED' })}
                            title={t('admin.moderation.reject')}
                            className="inline-flex items-center gap-0.5 rounded-md bg-amber-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-amber-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                        {rep.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => setPendingAction({ report: rep, decision: 'HIDDEN' })}
                            title={t('admin.moderation.hide')}
                            className="inline-flex items-center rounded-md bg-slate-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-slate-700"
                          >
                            <EyeOff className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setPendingAction({ report: rep, decision: 'SOFT_DELETED' })}
                          title={t('admin.moderation.softDelete')}
                          className="inline-flex items-center rounded-md bg-red-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-red-700"
                        >
                          <Trash2 className="h-3 w-3" />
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

      {/* Native <dialog> Moderation Confirmation */}
      <NativeModalDialog
        open={Boolean(pendingAction)}
        title={`${pendingAction?.decision || ''} — ${pendingAction?.report?.tracking_code || ''}`}
        onClose={() => setPendingAction(null)}
      >
        <div className="space-y-3 text-xs">
          <div className="font-bold">{pendingAction?.report?.title}</div>
          <div>
            <label htmlFor="mod-note" className="mb-1 block font-semibold">
              {t('admin.moderation.noteLabel')}
            </label>
            <textarea
              id="mod-note"
              rows={3}
              value={actionNote}
              onChange={(e) => setActionNote(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => setPendingAction(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={confirmDecision}
              className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700"
            >
              {t('common.confirm')}
            </button>
          </div>
        </div>
      </NativeModalDialog>

      {/* Native <dialog> Manual Create Report */}
      <NativeModalDialog
        open={createOpen}
        title={t('admin.moderation.createReportBtn')}
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="cr-src" className="mb-1 block font-semibold">{t('reports.filterSource')}</label>
              <select id="cr-src" value={newSource} onChange={(e) => setNewSource(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
                {(sources.length > 0
                  ? sources.map((s) => s.source_key)
                  : ['CHECKSCAM_VN', 'CHECKSCAM_COM_VN', 'ADMIN_VN', 'ADMINVIETNAM_VN', 'SCAMER_COMMUNITY', 'OFFICIAL_IMPORT']
                ).map((s) => (
                  <option key={s} value={s}>{getSourceDisplayName(s, sources, language, t)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cr-cat" className="mb-1 block font-semibold">{t('reports.filterCategory')}</label>
              <select id="cr-cat" value={newCat} onChange={(e) => setNewCat(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
                {['BANK_SCAM', 'FAKE_WEBSITE', 'ACCOUNT_BACK', 'INVESTMENT_JOB', 'FAKE_ADMIN', 'OTHER'].map((c) => (
                  <option key={c} value={c}>{t(`categories.${c}`)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="cr-idtype" className="mb-1 block font-semibold">{t('submit.idTypeLabel')}</label>
              <select id="cr-idtype" value={newIdType} onChange={(e) => setNewIdType(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
                {['BANK_ACCOUNT', 'PHONE', 'WEBSITE', 'FACEBOOK', 'ZALO', 'TELEGRAM', 'TIKTOK', 'CRYPTO', 'EMAIL'].map((tp) => (
                  <option key={tp} value={tp}>{t(`idTypes.${tp}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="cr-idval" className="mb-1 block font-semibold">{t('submit.idValueLabel')} *</label>
              <input id="cr-idval" required value={newIdValue} onChange={(e) => setNewIdValue(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="cr-bank" className="mb-1 block font-semibold">{t('submit.bankLabel')}</label>
              <input id="cr-bank" value={newBank} onChange={(e) => setNewBank(e.target.value)} placeholder="VCB / MB / TCB" className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </div>

          <div>
            <label htmlFor="cr-title" className="mb-1 block font-semibold">{t('submit.reportTitleLabel')} *</label>
            <input id="cr-title" required value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="cr-acc" className="mb-1 block font-semibold">{t('submit.accusedNameLabel')}</label>
              <input id="cr-acc" value={newAccused} onChange={(e) => setNewAccused(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="cr-amt" className="mb-1 block font-semibold">{t('submit.amountLabel')}</label>
              <input id="cr-amt" inputMode="numeric" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </div>
          <div>
            <label htmlFor="cr-desc" className="mb-1 block font-semibold">{t('submit.descriptionLabel')} *</label>
            <textarea id="cr-desc" required rows={3} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700">
              {t('common.cancel')}
            </button>
            <button type="submit" className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white hover:bg-blue-700">
              {t('common.save')}
            </button>
          </div>
        </form>
      </NativeModalDialog>
    </div>
  );
};
