import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Edit2, Trash2, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';
import { NativeModalDialog } from '../../components/shared/ConfirmDialog';

export const TrustedAdminsModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  const { t, language } = useLanguage();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);

  const [displayName, setDisplayName] = useState('');
  const [gdvCode, setGdvCode] = useState('');
  const [serviceCategory, setServiceCategory] = useState('MULTI_SERVICE');
  const [tier, setTier] = useState('GOLD');
  const [fundVnd, setFundVnd] = useState('50000000');
  const [status, setStatus] = useState('ACTIVE');
  const [bioVi, setBioVi] = useState('');
  const [bioEn, setBioEn] = useState('');
  const [identifiersText, setIdentifiersText] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    apiFetch('/api/admin/gdv?limit=40', { adminAuth: true })
      .then((res) => {
        if (res?.ok) setItems(res.items || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditingId(null);
    setDisplayName('');
    setGdvCode('');
    setServiceCategory('MULTI_SERVICE');
    setTier('GOLD');
    setFundVnd('50000000');
    setStatus('ACTIVE');
    setBioVi('');
    setBioEn('');
    setIdentifiersText('');
    setModalOpen(true);
  };

  const openEdit = (g: any) => {
    setEditingId(g.id);
    setDisplayName(g.display_name || '');
    setGdvCode(g.gdv_code || '');
    setServiceCategory(g.service_category || 'MULTI_SERVICE');
    setTier(g.tier || 'GOLD');
    setFundVnd(String(g.insurance_fund_vnd || 0));
    setStatus(g.status || 'ACTIVE');
    setBioVi(g.bio_vi || '');
    setBioEn(g.bio_en || '');
    const lines = (g.official_identifiers || []).map((oi: any) =>
      `${oi.id_type}|${oi.display_value}|${oi.bank_short_name || ''}`
    );
    setIdentifiersText(lines.join('\n'));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedIds = identifiersText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const parts = line.split('|').map((p) => p.trim());
        if (parts.length >= 2) {
          return { idType: parts[0].toUpperCase(), value: parts[1], bankHint: parts[2] || null, isPrimary: idx === 0 };
        }
        return { value: parts[0], isPrimary: idx === 0 };
      });

    try {
      const payload = {
        displayName,
        gdvCode: gdvCode || undefined,
        serviceCategory,
        tier,
        insuranceFundVnd: Number(fundVnd.replace(/[^\d]/g, '') || 0),
        status,
        bioVi,
        bioEn,
        identifiers: parsedIds,
      };
      if (editingId) {
        await apiFetch(`/api/admin/gdv/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          adminAuth: true,
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/admin/gdv', {
          method: 'POST',
          adminAuth: true,
          body: JSON.stringify(payload),
        });
      }
      onToast(t('common.save'), displayName, 'success');
      setModalOpen(false);
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/admin/gdv/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
        adminAuth: true,
      });
      onToast(t('common.delete'), deleteTarget.display_name, 'success');
      setDeleteTarget(null);
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const fmtMoney = (v: number) =>
    `${Number(v || 0).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN')} ${t('common.vnd')}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-bold">{t('admin.gdv.title')}</h2>
        <div className="flex items-center gap-2">
          <button type="button" onClick={load} className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={openCreate} className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700">
            <Plus className="h-3.5 w-3.5" />
            <span>{t('admin.gdv.addBtn')}</span>
          </button>
        </div>
      </div>

      {/* Rule 9 Fixed Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div tabIndex={0} role="region" aria-label={t('admin.gdv.title')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[24%] px-3 py-2.5">{t('admin.gdv.colName')}</th>
                <th scope="col" className="w-[18%] px-3 py-2.5">{t('admin.gdv.colCategory')}</th>
                <th scope="col" className="w-[20%] px-3 py-2.5">{t('admin.gdv.colFund')}</th>
                <th scope="col" className="w-[24%] px-3 py-2.5">{t('admin.gdv.colIds')}</th>
                <th scope="col" className="w-[14%] px-3 py-2.5">{t('admin.gdv.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">{t('common.loading')}</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">{t('common.noData')}</td></tr>
              ) : (
                items.map((g) => (
                  <tr key={g.id}>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-bold" title={g.display_name}>{g.display_name}</div>
                      <div className="truncate font-mono text-[10px] text-emerald-600">{g.gdv_code} • {g.status}</div>
                    </td>
                    <td className="truncate px-3 py-2.5">{t(`gdvCategories.${g.service_category}`)}</td>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-extrabold text-emerald-600">{fmtMoney(g.insurance_fund_vnd)}</div>
                      <div className="text-[10px] text-amber-600 font-semibold">{t(`gdvTiers.${g.tier}`)}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      {(g.official_identifiers || []).slice(0, 2).map((oi: any, idx: number) => (
                        <div key={idx} className="truncate font-mono text-[11px]" title={oi.display_value}>
                          {oi.display_value}
                        </div>
                      ))}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex gap-1">
                        <button type="button" onClick={() => openEdit(g)} title={t('common.edit')} className="rounded-md bg-blue-600 p-1.5 text-white hover:bg-blue-700">
                          <Edit2 className="h-3 w-3" />
                        </button>
                        <button type="button" onClick={() => setDeleteTarget(g)} title={t('common.delete')} className="rounded-md bg-red-600 p-1.5 text-white hover:bg-red-700">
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

      <NativeModalDialog open={modalOpen} title={t('admin.gdv.formTitle')} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="gdv-name" className="mb-1 block font-semibold">{t('admin.displayNameLabel')} *</label>
              <input id="gdv-name" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="gdv-code" className="mb-1 block font-semibold">GDV Code</label>
              <input id="gdv-code" value={gdvCode} onChange={(e) => setGdvCode(e.target.value)} placeholder="GDV-001" className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 font-mono dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="gdv-cat" className="mb-1 block font-semibold">{t('admin.gdv.colCategory')}</label>
              <select id="gdv-cat" value={serviceCategory} onChange={(e) => setServiceCategory(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
                {['GAME_ACCOUNT', 'SOCIAL_MEDIA', 'CRYPTO_MMO', 'DIGITAL_SERVICES', 'MULTI_SERVICE'].map((c) => (
                  <option key={c} value={c}>{t(`gdvCategories.${c}`)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="gdv-tier" className="mb-1 block font-semibold">Tier</label>
              <select id="gdv-tier" value={tier} onChange={(e) => setTier(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
                <option value="SILVER">SILVER</option>
                <option value="GOLD">GOLD</option>
                <option value="DIAMOND">DIAMOND</option>
              </select>
            </div>
            <div>
              <label htmlFor="gdv-status" className="mb-1 block font-semibold">{t('admin.moderation.colStatus')}</label>
              <select id="gdv-status" value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 dark:border-slate-700 dark:bg-slate-800">
                <option value="ACTIVE">ACTIVE</option>
                <option value="PAUSED">PAUSED</option>
                <option value="REVOKED">REVOKED</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="gdv-fund" className="mb-1 block font-semibold">{t('gdv.fundLabel')} (VND)</label>
            <input id="gdv-fund" inputMode="numeric" value={fundVnd} onChange={(e) => setFundVnd(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>

          <div>
            <label htmlFor="gdv-ids" className="mb-1 block font-semibold">{t('admin.gdv.colIds')}</label>
            <p className="mb-1 text-[11px] text-slate-500">{t('admin.gdv.identifiersHint')}</p>
            <textarea id="gdv-ids" rows={4} value={identifiersText} onChange={(e) => setIdentifiersText(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-slate-50 p-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-800" />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="gdv-biovi" className="mb-1 block font-semibold">Bio (VI)</label>
              <textarea id="gdv-biovi" rows={2} value={bioVi} onChange={(e) => setBioVi(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="gdv-bioen" className="mb-1 block font-semibold">Bio (EN)</label>
              <textarea id="gdv-bioen" rows={2} value={bioEn} onChange={(e) => setBioEn(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700">
              {t('common.cancel')}
            </button>
            <button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700">
              {t('common.save')}
            </button>
          </div>
        </form>
      </NativeModalDialog>

      <NativeModalDialog open={Boolean(deleteTarget)} title={t('common.delete')} onClose={() => setDeleteTarget(null)}>
        <p className="text-xs">{deleteTarget?.display_name} ({deleteTarget?.gdv_code})</p>
        <div className="mt-4 flex justify-end gap-2 text-xs">
          <button type="button" autoFocus onClick={() => setDeleteTarget(null)} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700">
            {t('common.cancel')}
          </button>
          <button type="button" onClick={confirmDelete} className="rounded-xl bg-red-600 px-4 py-2 font-bold text-white">
            {t('common.delete')}
          </button>
        </div>
      </NativeModalDialog>
    </div>
  );
};
