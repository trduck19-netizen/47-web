import React, { useCallback, useEffect, useState } from 'react';
import { Save, Shield, Lock, History } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';

export const SettingsSecurityModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
  onForceLogout: () => void;
}> = ({ onToast, onForceLogout }) => {
  const { t } = useLanguage();
  const [piiMode, setPiiMode] = useState<'MASKED_LIST_EXACT_MATCH' | 'FULL_PUBLIC'>('MASKED_LIST_EXACT_MATCH');
  const [brand, setBrand] = useState({
    siteName: 'Scamer',
    taglineVi: '',
    taglineEn: '',
    supportEmail: '',
    telegramBotUsername: '',
    pinnedNoticeVi: '',
    pinnedNoticeEn: '',
  });
  const [security, setSecurity] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const load = useCallback(() => {
    apiFetch('/api/admin/settings', { adminAuth: true })
      .then((res) => {
        if (res?.ok) {
          setPiiMode(res.display_pii_mode);
          setBrand(res.brand);
          setSecurity(res.security);
        }
      })
      .catch(() => {});
    apiFetch('/api/admin/audit-logs?limit=20', { adminAuth: true })
      .then((res) => res?.ok && setAuditLogs(res.items || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        adminAuth: true,
        body: JSON.stringify({ display_pii_mode: piiMode, brand }),
      });
      onToast(t('common.save'), `${brand.siteName} (${piiMode})`, 'success');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/auth/change-password', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      onToast(t('common.save'), 'Sessions revoked', 'success');
      onForceLogout();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* PII Policy & Dynamic Branding Form */}
      <form onSubmit={handleSaveSettings} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <fieldset className="space-y-2">
          <legend className="flex items-center gap-1.5 text-sm font-bold">
            <Shield className="h-4 w-4 text-blue-600" />
            <span>{t('admin.settings.piiTitle')}</span>
          </legend>
          <div className="grid gap-2 sm:grid-cols-2 text-xs">
            <label className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 ${piiMode === 'MASKED_LIST_EXACT_MATCH' ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40' : 'border-slate-200 dark:border-slate-700'}`}>
              <input type="radio" name="piiMode" checked={piiMode === 'MASKED_LIST_EXACT_MATCH'} onChange={() => setPiiMode('MASKED_LIST_EXACT_MATCH')} className="accent-blue-600" />
              <span className="font-semibold">{t('admin.settings.piiMasked')}</span>
            </label>
            <label className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 ${piiMode === 'FULL_PUBLIC' ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40' : 'border-slate-200 dark:border-slate-700'}`}>
              <input type="radio" name="piiMode" checked={piiMode === 'FULL_PUBLIC'} onChange={() => setPiiMode('FULL_PUBLIC')} className="accent-amber-600" />
              <span className="font-semibold">{t('admin.settings.piiFull')}</span>
            </label>
          </div>
        </fieldset>

        <fieldset className="space-y-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
          <legend className="text-sm font-bold">{t('admin.settings.brandTitle')}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="st-name" className="mb-1 block font-semibold">{t('admin.settings.siteNameLabel')}</label>
              <input id="st-name" value={brand.siteName} onChange={(e) => setBrand({ ...brand, siteName: e.target.value })} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="st-bot" className="mb-1 block font-semibold">{t('admin.settings.botUsernameLabel')}</label>
              <input id="st-bot" value={brand.telegramBotUsername} onChange={(e) => setBrand({ ...brand, telegramBotUsername: e.target.value })} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="st-mail" className="mb-1 block font-semibold">{t('admin.settings.supportEmailLabel')}</label>
              <input id="st-mail" value={brand.supportEmail} onChange={(e) => setBrand({ ...brand, supportEmail: e.target.value })} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="st-tvi" className="mb-1 block font-semibold">{t('admin.settings.taglineViLabel')}</label>
              <input id="st-tvi" value={brand.taglineVi} onChange={(e) => setBrand({ ...brand, taglineVi: e.target.value })} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="st-ten" className="mb-1 block font-semibold">{t('admin.settings.taglineEnLabel')}</label>
              <input id="st-ten" value={brand.taglineEn} onChange={(e) => setBrand({ ...brand, taglineEn: e.target.value })} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="st-pvi" className="mb-1 block font-semibold">{t('admin.settings.pinnedViLabel')}</label>
              <textarea id="st-pvi" rows={2} value={brand.pinnedNoticeVi} onChange={(e) => setBrand({ ...brand, pinnedNoticeVi: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
            </div>
            <div>
              <label htmlFor="st-pen" className="mb-1 block font-semibold">{t('admin.settings.pinnedEnLabel')}</label>
              <textarea id="st-pen" rows={2} value={brand.pinnedNoticeEn} onChange={(e) => setBrand({ ...brand, pinnedNoticeEn: e.target.value })} className="w-full rounded-lg border border-slate-300 bg-slate-50 p-2 dark:border-slate-700 dark:bg-slate-800" />
            </div>
          </div>
        </fieldset>

        <div className="flex items-center justify-between pt-1">
          <div className="font-mono text-[11px] text-slate-500">
            PEPPER_SALT: {security?.pepper_configured ? `OK (${security.pepper_fingerprint})` : 'MISSING'}
          </div>
          <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700">
            <Save className="h-3.5 w-3.5" />
            <span>{t('common.save')}</span>
          </button>
        </div>
      </form>

      {/* Change Admin Password */}
      <form onSubmit={handleChangePassword} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="flex items-center gap-1.5 text-sm font-bold">
          <Lock className="h-4 w-4 text-amber-600" />
          <span>{t('admin.settings.securityTitle')}</span>
        </h3>
        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
          <div>
            <label htmlFor="cp-cur" className="mb-1 block font-semibold">{t('admin.settings.currentPwdLabel')}</label>
            <input id="cp-cur" type="password" required autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <div>
            <label htmlFor="cp-new" className="mb-1 block font-semibold">{t('admin.settings.newPwdLabel')}</label>
            <input id="cp-new" type="password" required minLength={10} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <div className="flex items-end">
            <button type="submit" className="h-9 w-full rounded-lg bg-amber-600 px-3 font-bold text-white hover:bg-amber-700">
              {t('admin.settings.changePwdBtn')}
            </button>
          </div>
        </div>
      </form>

      {/* Immutable Audit Logs — Rule 9 Fixed Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h3 className="mb-3 flex items-center gap-1.5 text-sm font-bold">
          <History className="h-4 w-4 text-slate-500" />
          <span>{t('admin.settings.auditTitle')}</span>
        </h3>
        <div tabIndex={0} role="region" aria-label={t('admin.settings.auditTitle')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[22%] px-3 py-2">{t('admin.settings.colTime')}</th>
                <th scope="col" className="w-[22%] px-3 py-2">{t('admin.settings.colActor')}</th>
                <th scope="col" className="w-[28%] px-3 py-2">{t('admin.settings.colAction')}</th>
                <th scope="col" className="w-[28%] px-3 py-2">{t('admin.settings.colTarget')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="truncate px-3 py-2 text-slate-500">{a.created_at}</td>
                  <td className="truncate px-3 py-2 font-semibold">{a.actor_name}</td>
                  <td className="truncate px-3 py-2 font-mono text-[11px] font-bold">{a.action}</td>
                  <td className="truncate px-3 py-2 font-mono text-[11px]" title={a.details_json || ''}>
                    {a.entity_type}:{a.entity_id || '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
