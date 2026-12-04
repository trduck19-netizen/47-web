import React, { useCallback, useEffect, useState } from 'react';
import { Bot, KeyRound, Plus, Trash2, Copy, Power } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { apiFetch } from '../../utils/apiClient';
import { NativeModalDialog } from '../../components/shared/ConfirmDialog';

export const TelegramBotApiModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  const { t, language } = useLanguage();
  const [tgInfo, setTgInfo] = useState<any>(null);
  const [keys, setKeys] = useState<any[]>([]);
  const [allScopes, setAllScopes] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['LOOKUP_READ', 'GDV_READ']);
  const [rateLimit, setRateLimit] = useState('120');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch('/api/admin/telegram', { adminAuth: true })
      .then((res) => res?.ok && setTgInfo(res))
      .catch(() => {});
    apiFetch('/api/admin/api-keys', { adminAuth: true })
      .then((res) => {
        if (res?.ok) {
          setKeys(res.items || []);
          setAllScopes(res.all_scopes || []);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleScope = (sc: string) => {
    setSelectedScopes((prev) => (prev.includes(sc) ? prev.filter((x) => x !== sc) : [...prev, sc]));
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/api-keys', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({
          name: newName,
          scopes: selectedScopes,
          rateLimitPerMin: Number(rateLimit || 120),
        }),
      });
      setCreatedRawKey(res.rawKey);
      setCreateOpen(false);
      setNewName('');
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const toggleKeyActive = async (k: any) => {
    try {
      await apiFetch(`/api/admin/api-keys/${encodeURIComponent(k.id)}`, {
        method: 'PATCH',
        adminAuth: true,
        body: JSON.stringify({ is_active: !k.is_active }),
      });
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const deleteKey = async (id: string) => {
    try {
      await apiFetch(`/api/admin/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE', adminAuth: true });
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  const registerWebhook = async () => {
    try {
      const res = await apiFetch('/api/admin/telegram/register-webhook', {
        method: 'POST',
        adminAuth: true,
        body: JSON.stringify({}),
      });
      onToast(res.ok ? 'Webhook OK' : 'Webhook Error', res.webhook_url, res.ok ? 'success' : 'error');
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Telegram Bot Status Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-sky-600" />
            <h2 className="text-sm font-bold">{t('admin.botApi.telegramTitle')}</h2>
          </div>
          <button
            type="button"
            disabled={!tgInfo?.bot_token_configured}
            onClick={registerWebhook}
            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-40"
          >
            {t('admin.botApi.registerWebhookBtn')}
          </button>
        </div>

        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
            <div className="text-slate-500">{t('admin.botApi.botTokenStatus')}</div>
            <div className={`mt-1 font-bold ${tgInfo?.bot_token_configured ? 'text-emerald-600' : 'text-amber-600'}`}>
              {tgInfo?.bot_token_configured ? t('admin.botApi.configured') : t('admin.botApi.unconfigured')}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
            <div className="text-slate-500">{t('admin.botApi.webhookSecretStatus')}</div>
            <div className={`mt-1 font-bold ${tgInfo?.webhook_secret_configured ? 'text-emerald-600' : 'text-amber-600'}`}>
              {tgInfo?.webhook_secret_configured ? t('admin.botApi.configured') : t('admin.botApi.unconfigured')}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
            <div className="text-slate-500">Webhook Endpoint</div>
            <div className="mt-1 truncate font-mono text-[11px]" title={tgInfo?.webhook_url || ''}>
              {tgInfo?.webhook_url || '/api/telegram/webhook'}
            </div>
          </div>
        </div>
      </div>

      {/* One-Time Raw Key Reveal Banner */}
      {createdRawKey && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100">
          <div className="font-bold">{t('admin.botApi.rawKeyWarning')}</div>
          <div className="mt-2 flex items-center gap-2">
            <code className="flex-1 break-all rounded-lg bg-white px-3 py-2 font-mono font-bold text-slate-900 dark:bg-slate-950 dark:text-emerald-300">
              {createdRawKey}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(createdRawKey);
                onToast(t('common.copied'), undefined, 'info');
              }}
              className="rounded-lg bg-blue-600 px-3 py-2 font-bold text-white"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Scoped API Keys Table — Rule 8 & Rule 9 & Rule 10 */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-blue-600" />
            <h2 className="text-sm font-bold">{t('admin.botApi.apiKeysTitle')}</h2>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('admin.botApi.createKeyBtn')}</span>
          </button>
        </div>

        <div tabIndex={0} role="region" aria-label={t('admin.botApi.apiKeysTitle')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th scope="col" className="w-[30%] px-3 py-2">{t('admin.botApi.colKey')}</th>
                <th scope="col" className="w-[34%] px-3 py-2">{t('admin.botApi.colScopes')}</th>
                <th scope="col" className="w-[20%] px-3 py-2">{t('admin.botApi.colUsage')}</th>
                <th scope="col" className="w-[16%] px-3 py-2">{t('admin.botApi.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {keys.length === 0 ? (
                <tr><td colSpan={4} className="px-3 py-6 text-center text-slate-400">{t('common.noData')}</td></tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id}>
                    <td className="px-3 py-2.5">
                      <div className="truncate font-bold" title={k.name}>{k.name}</div>
                      <div className="truncate font-mono text-[10px] text-slate-400">{k.key_prefix}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {(k.scopes || []).map((sc: string) => (
                          <span key={sc} className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                            {sc}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="truncate px-3 py-2.5 text-[11px]">
                      {k.total_calls || 0} • {k.is_active ? 'ON' : 'OFF'}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex gap-1">
                        <button type="button" onClick={() => toggleKeyActive(k)} className="rounded-md bg-slate-700 p-1.5 text-white"><Power className="h-3 w-3" /></button>
                        <button type="button" onClick={() => deleteKey(k.id)} className="rounded-md bg-red-600 p-1.5 text-white"><Trash2 className="h-3 w-3" /></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <NativeModalDialog open={createOpen} title={t('admin.botApi.createKeyBtn')} onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateKey} className="space-y-3 text-xs">
          <div>
            <label htmlFor="ak-name" className="mb-1 block font-semibold">{t('admin.botApi.keyNameLabel')} *</label>
            <input id="ak-name" required value={newName} onChange={(e) => setNewName(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <div>
            <label htmlFor="ak-rate" className="mb-1 block font-semibold">{t('admin.botApi.rateLimitLabel')}</label>
            <input id="ak-rate" inputMode="numeric" value={rateLimit} onChange={(e) => setRateLimit(e.target.value)} className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800" />
          </div>
          <fieldset>
            <legend className="mb-1.5 font-semibold">{t('admin.botApi.scopesLabel')}</legend>
            <div className="space-y-1.5">
              {allScopes.map((sc: any) => (
                <label key={sc.scope} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                  <input type="checkbox" checked={selectedScopes.includes(sc.scope)} onChange={() => toggleScope(sc.scope)} className="mt-0.5 accent-blue-600" />
                  <div>
                    <div className="font-mono font-bold">{sc.scope}</div>
                    <div className="text-[11px] text-slate-500">
                      {language === 'en' ? sc.descriptionEn : sc.descriptionVi}
                    </div>
                  </div>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 font-semibold dark:border-slate-700">{t('common.cancel')}</button>
            <button type="submit" className="rounded-xl bg-blue-600 px-4 py-2 font-bold text-white">{t('admin.botApi.createKeyBtn')}</button>
          </div>
        </form>
      </NativeModalDialog>
    </div>
  );
};
