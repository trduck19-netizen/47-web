import React, { useCallback, useEffect, useState } from 'react';
import { Bot, KeyRound, Plus, Trash2, Copy, Power, Settings2, Sparkles, Terminal, BookOpen } from 'lucide-react';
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
  const [scopeMatrix, setScopeMatrix] = useState<any[]>([]);
  const [openApiUrl, setOpenApiUrl] = useState('https://scamer.pages.dev/api/v1/openapi.json');
  const [aiPromptVi, setAiPromptVi] = useState('');
  const [aiPromptEn, setAiPromptEn] = useState('');
  const [activeDocTab, setActiveDocTab] = useState<'CURL' | 'JS' | 'PROMPT'>('CURL');

  // Create API Key Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(['LOOKUP_READ', 'GDV_READ']);
  const [rateLimit, setRateLimit] = useState('120');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);

  // Edit API Key Scopes Modal (Rule 8)
  const [editTarget, setEditTarget] = useState<any>(null);
  const [editName, setEditName] = useState('');
  const [editScopes, setEditScopes] = useState<string[]>([]);
  const [editRateLimit, setEditRateLimit] = useState('120');
  const [savingEdit, setSavingEdit] = useState(false);

  const load = useCallback(() => {
    apiFetch('/api/admin/telegram', { adminAuth: true })
      .then((res) => res?.ok && setTgInfo(res))
      .catch(() => {});
    apiFetch('/api/admin/api-keys', { adminAuth: true })
      .then((res) => {
        if (res?.ok) {
          setKeys(res.items || []);
          setAllScopes(res.all_scopes || []);
          setScopeMatrix(res.scope_matrix || []);
          if (res.openapi_url) setOpenApiUrl(res.openapi_url);
          if (res.ai_prompt_vi) setAiPromptVi(res.ai_prompt_vi);
          if (res.ai_prompt_en) setAiPromptEn(res.ai_prompt_en);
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

  const toggleEditScope = (sc: string) => {
    setEditScopes((prev) => (prev.includes(sc) ? prev.filter((x) => x !== sc) : [...prev, sc]));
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

  const openEditKeyModal = (k: any) => {
    setEditTarget(k);
    setEditName(k.name || '');
    setEditScopes(Array.isArray(k.scopes) ? [...k.scopes] : ['LOOKUP_READ']);
    setEditRateLimit(String(k.rate_limit_per_min || 120));
  };

  const handleSaveEditKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await apiFetch(`/api/admin/api-keys/${encodeURIComponent(editTarget.id)}`, {
        method: 'PATCH',
        adminAuth: true,
        body: JSON.stringify({
          name: editName,
          scopes: editScopes,
          rate_limit_per_min: Number(editRateLimit || 120),
        }),
      });
      onToast(t('common.save'), editName, 'success');
      setEditTarget(null);
      load();
    } catch (err: any) {
      onToast(t('common.error'), err?.message, 'error');
    } finally {
      setSavingEdit(false);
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

  const copyText = (val: string) => {
    navigator.clipboard?.writeText(val);
    onToast(t('common.copied'), undefined, 'info');
  };

  const baseOrigin = openApiUrl.replace(/\/api\/v1\/openapi\.json$/i, '');
  const sampleCurl = [
    `# 1) Lookup Bank Account / Phone (Scope: LOOKUP_READ)`,
    `curl.exe -s -H "Authorization: Bearer CHANGE_ME_SCM_API_KEY" "${baseOrigin}/api/v1/lookup?q=0900000001"`,
    ``,
    `# 2) Trigger Source Crawl / Backfill (Scope: ADMIN_SYNC)`,
    `curl.exe -s -X POST -H "Authorization: Bearer CHANGE_ME_SCM_API_KEY" -H "Content-Type: application/json" \\`,
    `  -d "{\\"mode\\":\\"BACKFILL\\"}" "${baseOrigin}/api/admin/sources/ADMIN_VN/sync"`,
    ``,
    `# 3) Approve Pending Scam Report (Scope: ADMIN_MODERATION)`,
    `curl.exe -s -X POST -H "Authorization: Bearer CHANGE_ME_SCM_API_KEY" -H "Content-Type: application/json" \\`,
    `  -d "{\\"decision\\":\\"APPROVED\\"}" "${baseOrigin}/api/admin/reports/rpt_sample/moderate"`,
  ].join('\n');

  const sampleJs = [
    `const BASE = "${baseOrigin}";`,
    `const API_KEY = process.env.SCAMER_API_KEY || "scm_sample_00000000000000000000000000000000";`,
    ``,
    `async function callScamer(path, opts = {}) {`,
    `  const res = await fetch(\`\${BASE}\${path}\`, {`,
    `    ...opts,`,
    `    headers: {`,
    `      "Authorization": \`Bearer \${API_KEY}\`,`,
    `      "Content-Type": "application/json",`,
    `      ...(opts.headers || {}),`,
    `    },`,
    `  });`,
    `  return res.json();`,
    `}`,
    ``,
    `// Example: Check dashboard + push cited scam report`,
    `const stats = await callScamer("/api/admin/dashboard");`,
    `await callScamer("/api/v1/ingest", {`,
    `  method: "POST",`,
    `  body: JSON.stringify({`,
    `    sourceKey: "CHECKSCAM_VN",`,
    `    rows: [{ title: "Scam deposit alert", bankAccount: "190300001111", bankName: "TCB", sourceUrl: "https://checkscam.vn" }]`,
    `  })`,
    `});`,
  ].join('\n');

  const currentPrompt = language === 'en' ? aiPromptEn : aiPromptVi;
  const activeCodeText = activeDocTab === 'CURL' ? sampleCurl : activeDocTab === 'JS' ? sampleJs : currentPrompt;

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
              onClick={() => copyText(createdRawKey)}
              aria-label={t('common.copy')}
              className="rounded-lg bg-blue-600 px-3 py-2 font-bold text-white"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Scoped API Keys Table — Rule 8 & Rule 9 (28 + 32 + 18 + 22 = 100%) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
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
            <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800">
              <tr>
                <th scope="col" className="w-[28%] px-2.5 py-2">{t('admin.botApi.colKey')}</th>
                <th scope="col" className="w-[32%] px-2.5 py-2">{t('admin.botApi.colScopes')}</th>
                <th scope="col" className="w-[18%] px-2.5 py-2">{t('admin.botApi.colUsage')}</th>
                <th scope="col" className="w-[22%] px-2.5 py-2">{t('admin.botApi.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {keys.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-6 text-center text-slate-400">
                    {t('common.noData')}
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-2.5 py-2.5">
                      <div className="truncate font-bold" title={k.name}>{k.name}</div>
                      <div className="truncate font-mono text-[10px] text-slate-400" title={k.key_prefix}>{k.key_prefix}</div>
                    </td>
                    <td className="px-2.5 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {(k.scopes || []).map((sc: string) => (
                          <span
                            key={sc}
                            className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                          >
                            {sc}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="truncate px-2.5 py-2.5 text-[11px]">
                      <div className="font-semibold tabular-nums">
                        {k.total_calls || 0} • {k.is_active ? 'ON' : 'OFF'}
                      </div>
                      <div className="text-[10px] text-slate-400">{k.rate_limit_per_min || 120}/m</div>
                    </td>
                    <td className="px-2.5 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditKeyModal(k)}
                          title={t('admin.botApi.editKeyBtn')}
                          className="inline-flex items-center gap-1 rounded-md border border-blue-300 bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                        >
                          <Settings2 className="h-3 w-3" />
                          <span>{t('admin.botApi.editKeyBtn')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleKeyActive(k)}
                          aria-label="Toggle active"
                          className="rounded-md bg-slate-700 p-1.5 text-white hover:bg-slate-600"
                        >
                          <Power className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteKey(k.id)}
                          aria-label={t('common.delete')}
                          className="rounded-md bg-red-600 p-1.5 text-white hover:bg-red-700"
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

      {/* External AI Agent & Automation Hub (OpenAPI 3.1 + cURL / JS / AI Prompt) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-bold">{t('admin.botApi.aiHubTitle')}</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('admin.botApi.aiHubSubtitle')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => copyText(openApiUrl)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{t('admin.botApi.copyOpenApiBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => copyText(currentPrompt || sampleCurl)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{t('admin.botApi.copyAiPromptBtn')}</span>
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
          <span className="truncate font-mono font-semibold text-indigo-700 dark:text-indigo-300" title={openApiUrl}>
            {openApiUrl}
          </span>
          <a
            href={openApiUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 font-bold text-blue-600 hover:underline dark:text-blue-400"
          >
            JSON
          </a>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {([
              { id: 'CURL', label: t('admin.botApi.sampleCurlTab') },
              { id: 'JS', label: t('admin.botApi.sampleJsTab') },
              { id: 'PROMPT', label: t('admin.botApi.samplePromptTab') },
            ] as const).map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => setActiveDocTab(tb.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                  activeDocTab === tb.id
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'border border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                <Terminal className="h-3 w-3" />
                <span>{tb.label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => copyText(activeCodeText)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Copy className="h-3 w-3" />
            <span>{t('common.copy')}</span>
          </button>
        </div>

        <pre className="mt-2 max-h-56 max-w-full overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
          {activeCodeText}
        </pre>
      </div>

      {/* Scope -> Endpoint Reference Matrix Table — Rule 9 Fixed Table (22 + 40 + 38 = 100%) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-bold">{t('admin.botApi.scopeMatrixTitle')}</h3>
        </div>
        <div tabIndex={0} role="region" aria-label={t('admin.botApi.scopeMatrixTitle')}>
          <table className="table-fixed w-full text-left text-xs">
            <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-800">
              <tr>
                <th scope="col" className="w-[22%] px-2.5 py-2">{t('admin.botApi.colScopeCode')}</th>
                <th scope="col" className="w-[40%] px-2.5 py-2">{t('admin.botApi.colEndpoints')}</th>
                <th scope="col" className="w-[38%] px-2.5 py-2">{t('admin.botApi.colScopeDesc')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopeMatrix.map((row) => (
                <tr key={row.scope} className="align-top">
                  <td className="px-2.5 py-2.5">
                    <span className="inline-block truncate rounded bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      {row.scope}
                    </span>
                  </td>
                  <td className="px-2.5 py-2.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                    {(row.endpoints || []).slice(0, 4).map((ep: string) => (
                      <div key={ep} className="truncate" title={ep}>{ep}</div>
                    ))}
                    {(row.endpoints || []).length > 4 && (
                      <div className="text-slate-400">+{row.endpoints.length - 4} endpoints</div>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    {language === 'en' ? row.summaryEn : row.summaryVi}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Key Modal */}
      <NativeModalDialog open={createOpen} title={t('admin.botApi.createKeyBtn')} onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateKey} className="space-y-3 text-xs">
          <div>
            <label htmlFor="ak-name" className="mb-1 block font-semibold">{t('admin.botApi.keyNameLabel')} *</label>
            <input
              id="ak-name"
              required
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="ak-rate" className="mb-1 block font-semibold">{t('admin.botApi.rateLimitLabel')}</label>
            <input
              id="ak-rate"
              inputMode="numeric"
              value={rateLimit}
              onChange={(e) => setRateLimit(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <fieldset>
            <legend className="mb-1.5 font-semibold">{t('admin.botApi.scopesLabel')}</legend>
            <div className="space-y-1.5">
              {allScopes.map((sc: any) => (
                <label key={sc.scope} className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={selectedScopes.includes(sc.scope)}
                    onChange={() => toggleScope(sc.scope)}
                    className="mt-0.5 accent-blue-600"
                  />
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
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold dark:border-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button type="submit" className="rounded-lg bg-blue-600 px-4 py-1.5 font-bold text-white">
              {t('common.confirm')}
            </button>
          </div>
        </form>
      </NativeModalDialog>

      {/* Edit Existing Key Scopes & Rate Limit Modal (Rule 8) */}
      <NativeModalDialog
        open={Boolean(editTarget)}
        title={t('admin.botApi.editModalTitle')}
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={handleSaveEditKey} className="space-y-3 text-xs">
          <div>
            <label htmlFor="ek-name" className="mb-1 block font-semibold">{t('admin.botApi.keyNameLabel')} *</label>
            <input
              id="ek-name"
              required
              autoFocus
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <div>
            <label htmlFor="ek-rate" className="mb-1 block font-semibold">{t('admin.botApi.rateLimitLabel')}</label>
            <input
              id="ek-rate"
              inputMode="numeric"
              value={editRateLimit}
              onChange={(e) => setEditRateLimit(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <fieldset>
            <legend className="mb-1.5 font-semibold">{t('admin.botApi.scopesLabel')}</legend>
            <div className="space-y-1.5">
              {allScopes.map((sc: any) => (
                <label key={sc.scope} className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={editScopes.includes(sc.scope)}
                    onChange={() => toggleEditScope(sc.scope)}
                    className="mt-0.5 accent-blue-600"
                  />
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
            <button
              type="button"
              onClick={() => setEditTarget(null)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold dark:border-slate-700"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="rounded-lg bg-blue-600 px-4 py-1.5 font-bold text-white disabled:opacity-50"
            >
              {t('common.save')}
            </button>
          </div>
        </form>
      </NativeModalDialog>
    </div>
  );
};
