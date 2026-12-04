import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Edit2, Trash2, Pin } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';
import { NativeModalDialog } from '../../components/shared/ConfirmDialog';

export const WarningsCmsModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  const { t } = useLanguage();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [category, setCategory] = useState('SCAM_ALERT');
  const [titleVi, setTitleVi] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [summaryVi, setSummaryVi] = useState('');
  const [summaryEn, setSummaryEn] = useState('');
  const [contentVi, setContentVi] = useState('');
  const [contentEn, setContentEn] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [status, setStatus] = useState('PUBLISHED');

  const load = useCallback(() => {
    setLoading(true);
    apiFetch('/api/admin/warnings', { adminAuth: true })
      .then((res) => {
        if (res?.ok) setItems(res.items || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openEditor = (w?: any) => {
    setEditId(w?.id || null);
    setCategory(w?.category || 'SCAM_ALERT');
    setTitleVi(w?.title_vi || '');
    setTitleEn(w?.title_en || '');
    setSummaryVi(w?.summary_vi || '');
    setSummaryEn(w?.summary_en || '');
    setContentVi(w?.content_vi || '');
    setContentEn(w?.content_en || '');
    setIsPinned(Boolean(w?.is_pinned_banner));
    setStatus(w?.status || 'PUBLISHED');
    setOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = { category, titleVi, titleEn, summaryVi, summaryEn, contentVi, contentEn, isPinnedBanner: isPinned, status };
      if (editId) {
        await apiFetch(`/api/admin/warnings/${encodeURIComponent(editId)}`, { method: 'PUT', adminAuth: true, body: JSON.stringify(payload) });
      } else {
        await apiFetch('/api/admin/warnings', { method: 'POST', adminAuth: true, body: JSON.stringify(payload) });
      }
      onToast(t('common.save'), titleVi, 'success');
      setOpen(false);
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/admin/warnings/${encodeURIComponent(id)}`, { method: 'DELETE', adminAuth: true });
      onToast(t('common.delete'), id, 'success');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-bold">{t('admin.warnings.title')}</h2>
        <button type="button" onClick={() => openEditor()} className="inline-flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-bold text-white">
          <Plus className="h-3.5 w-3.5" />
          <span>{t('admin.warnings.addBtn')}</span>
        </button>
      </div>

      {/* Rule 9 Fixed Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div tabIndex={0} role="region" aria-label={t('admin.warnings.title')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[46%] px-3 py-2.5">{t('admin.warnings.colTitle')}</th>
                <th scope="col" className="w-[18%] px-3 py-2.5">{t('admin.warnings.colCategory')}</th>
                <th scope="col" className="w-[18%] px-3 py-2.5">{t('admin.warnings.colStatus')}</th>
                <th scope="col" className="w-[18%] px-3 py-2.5">{t('admin.warnings.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={4} className="px-3 py-8 text-center text-slate-400">{t('common.loading')}</td></tr>
              ) : (
                items.map((w) => (
                  <tr key={w.id}>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-bold" title={w.title_vi}>{w.title_vi}</div>
                      <div className="truncate text-[10px] text-slate-400" title={w.title_en}>{w.title_en}</div>
                    </td>
                    <td className="truncate px-3 py-2.5">{t(`warnings.cat${w.category}`)}</td>
                    <td className="px-3 py-2.5">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold dark:bg-slate-800">{w.status}</span>
                      {w.is_pinned_banner && <Pin className="ml-1 inline h-3 w-3 text-red-600" />}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex gap-1">
                        <button type="button" onClick={() => openEditor(w)} className="rounded-md bg-blue-600 p-1.5 text-white"><Edit2 className="h-3 w-3" /></button>
                        <button type="button" onClick={() => handleDelete(w.id)} className="rounded-md bg-red-600 p-1.5 text-white"><Trash2 className="h-3 w-3" /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <NativeModalDialog open={open} title={t('admin.warnings.title')} onClose={() => setOpen(false)} maxWidthClass="max-w-2xl">
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
              <option value="SCAM_ALERT">SCAM_ALERT</option>
              <option value="FAKE_WEB_WARNING">FAKE_WEB_WARNING</option>
              <option value="GUIDE">GUIDE</option>
              <option value="POLICY">POLICY</option>
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
              <option value="PUBLISHED">PUBLISHED</option>
              <option value="DRAFT">DRAFT</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input required placeholder="Title (VI)" value={titleVi} onChange={(e) => setTitleVi(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            <input required placeholder="Title (EN)" value={titleEn} onChange={(e) => setTitleEn(e.target.value)} className="h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <textarea rows={2} placeholder="Summary (VI)" value={summaryVi} onChange={(e) => setSummaryVi(e.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
            <textarea rows={2} placeholder="Summary (EN)" value={summaryEn} onChange={(e) => setSummaryEn(e.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <textarea rows={4} placeholder="Content (VI)" value={contentVi} onChange={(e) => setContentVi(e.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
            <textarea rows={4} placeholder="Content (EN)" value={contentEn} onChange={(e) => setContentEn(e.target.value)} className="rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={isPinned} onChange={(e) => setIsPinned(e.target.checked)} className="accent-red-600" />
            <span className="font-semibold">{t('admin.warnings.pinLabel')}</span>
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700">{t('common.cancel')}</button>
            <button type="submit" className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white">{t('common.save')}</button>
          </div>
        </form>
      </NativeModalDialog>
    </div>
  );
};
