import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  SlidersHorizontal,
  Zap,
  X,
} from 'lucide-react';
import { ensureDomainLocalePacks, useLanguage } from '../../context/LanguageContext';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';

export interface AdminMcpManagedKeyItem {
  id: string;
  key_name: string;
  key_prefix: string;
  scope: string;
  is_active: number;
  is_master?: boolean;
}

interface AdminMcpQuickConnectCardProps {
  keys: AdminMcpManagedKeyItem[];
  getAuthHeaders: () => Record<string, string>;
  onKeysChanged: () => Promise<void> | void;
  onKeyScopeUpdated: (keyId: string, nextScopeStr: string) => void;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const OPT_IN_MODERATION_SCOPES = [
  {
    id: 'MARKETPLACE_MANAGE',
    labelKey: 'adminMcp.opt_MARKETPLACE_MANAGE_label',
    descKey: 'adminMcp.opt_MARKETPLACE_MANAGE_desc',
    toolName: 'moderate_seller_shop',
  },
  {
    id: 'STORE_PRODUCTS_FULL',
    labelKey: 'adminMcp.opt_STORE_PRODUCTS_FULL_label',
    descKey: 'adminMcp.opt_STORE_PRODUCTS_FULL_desc',
    toolName: 'moderate_product_listing',
  },
  {
    id: 'ADMIN_SELLER_VOUCHERS_MANAGE',
    labelKey: 'adminMcp.opt_ADMIN_SELLER_VOUCHERS_MANAGE_label',
    descKey: 'adminMcp.opt_ADMIN_SELLER_VOUCHERS_MANAGE_desc',
    toolName: 'moderate_vouchers_and_reviews (VOUCHER)',
  },
  {
    id: 'REVIEWS_MANAGE',
    labelKey: 'adminMcp.opt_REVIEWS_MANAGE_label',
    descKey: 'adminMcp.opt_REVIEWS_MANAGE_desc',
    toolName: 'moderate_vouchers_and_reviews (REVIEW)',
  },
  {
    id: 'MARKETPLACE_DISPUTES_MANAGE',
    labelKey: 'adminMcp.opt_MARKETPLACE_DISPUTES_MANAGE_label',
    descKey: 'adminMcp.opt_MARKETPLACE_DISPUTES_MANAGE_desc',
    toolName: 'triage_dispute_note',
  },
  {
    id: 'SCAM_RISK_MANAGE',
    labelKey: 'adminMcp.opt_SCAM_RISK_MANAGE_label',
    descKey: 'adminMcp.opt_SCAM_RISK_MANAGE_desc',
    toolName: 'moderate_scam_risk_queue',
  },
  {
    id: 'FLOATING_NOTIFICATIONS_MANAGE',
    labelKey: 'adminMcp.opt_FLOATING_NOTIFICATIONS_MANAGE_label',
    descKey: 'adminMcp.opt_FLOATING_NOTIFICATIONS_MANAGE_desc',
    toolName: 'manage_platform_announcement',
  },
] as const;

function parseKeyScopes(scopeStr?: string): string[] {
  if (!scopeStr) return [];
  return String(scopeStr)
    .toUpperCase()
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function buildAdminMcpClientJson(endpointUrl: string, apiKeyValue: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        'universal-mall-admin': {
          url: endpointUrl,
          headers: {
            'X-Api-Key': apiKeyValue,
          },
        },
      },
    },
    null,
    2
  );
}

export const AdminMcpQuickConnectCard: React.FC<AdminMcpQuickConnectCardProps> = ({
  keys,
  getAuthHeaders,
  onKeysChanged,
  onKeyScopeUpdated,
  onShowToast,
}) => {
  const { t, language } = useLanguage();

  useEffect(() => {
    void ensureDomainLocalePacks(['admin-ops'], language);
  }, [language]);

  const endpointUrl = useMemo(() => {
    if (typeof window === 'undefined' || !window.location?.origin) {
      return 'https://universal-mall-shop.pages.dev/api/mcp/admin';
    }
    return `${window.location.origin}/api/mcp/admin`;
  }, []);

  const activeManageableKeys = useMemo(
    () => keys.filter((k) => Boolean(k.is_active) && !Boolean(k.is_master) && k.id !== 'key_system_master'),
    [keys]
  );

  // One-time RAM-only newly created key (never written to localStorage/sessionStorage)
  const [sessionRawKey, setSessionRawKey] = useState<{
    id: string;
    key_name: string;
    raw_key: string;
  } | null>(null);
  const [isRevealModalOpen, setIsRevealModalOpen] = useState(false);
  const [isCreatingQuickKey, setIsCreatingQuickKey] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<'none' | 'card_json' | 'modal_key' | 'modal_json'>('none');

  // Test Ping (/api/mcp/admin)
  const [isPinging, setIsPinging] = useState(false);
  const [pingStatus, setPingStatus] = useState<{
    ok: boolean;
    latencyMs?: number;
    error?: string;
  } | null>(null);

  // Collapsible Expand Admin MCP Permissions panel
  const [isScopesExpanded, setIsScopesExpanded] = useState(false);
  const [selectedKeyId, setSelectedKeyId] = useState<string>('');
  const [togglingScopeId, setTogglingScopeId] = useState<string | null>(null);

  useEffect(() => {
    if (activeManageableKeys.length === 0) {
      setSelectedKeyId('');
      return;
    }
    if (selectedKeyId && activeManageableKeys.some((k) => k.id === selectedKeyId)) {
      return;
    }
    const preferred =
      activeManageableKeys.find((k) => parseKeyScopes(k.scope).includes('ADMIN_MCP_READ')) ||
      activeManageableKeys[0];
    setSelectedKeyId(preferred.id);
  }, [activeManageableKeys, selectedKeyId]);

  const selectedKey = useMemo(
    () => activeManageableKeys.find((k) => k.id === selectedKeyId) || null,
    [activeManageableKeys, selectedKeyId]
  );

  const selectedKeyScopes = useMemo(() => parseKeyScopes(selectedKey?.scope), [selectedKey]);
  const selectedKeyHasFull = useMemo(
    () => selectedKeyScopes.some((s) => ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s)),
    [selectedKeyScopes]
  );

  const readyConfigJson = useMemo(() => {
    if (!sessionRawKey) return '';
    return buildAdminMcpClientJson(endpointUrl, sessionRawKey.raw_key);
  }, [endpointUrl, sessionRawKey]);

  const markCopied = (target: 'card_json' | 'modal_key' | 'modal_json') => {
    setCopiedTarget(target);
    window.setTimeout(() => {
      setCopiedTarget((curr) => (curr === target ? 'none' : curr));
    }, 2200);
  };

  const copyTextSafe = async (
    text: string,
    target: 'card_json' | 'modal_key' | 'modal_json',
    toastMsg?: string
  ) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    markCopied(target);
    if (toastMsg) {
      onShowToast(toastMsg, 'success');
    }
  };

  const handleQuickCreateAndCopy = async () => {
    if (sessionRawKey && readyConfigJson) {
      await copyTextSafe(readyConfigJson, 'card_json', t('adminMcp.jsonCopiedToast'));
      setIsRevealModalOpen(true);
      return;
    }

    setIsCreatingQuickKey(true);
    try {
      const res = await fetch('/api/api-keys', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          key_name: t('adminMcp.defaultKeyName'),
          scope: 'ADMIN_MCP_READ',
          description: t('adminMcp.defaultKeyDesc'),
          validity_days: 90,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.key?.raw_key) {
        onShowToast(data?.message || t('adminMcp.createKeyErr'), 'error');
        return;
      }

      const created = {
        id: String(data.key.id || ''),
        key_name: String(data.key.key_name || t('adminMcp.defaultKeyName')),
        raw_key: String(data.key.raw_key),
      };
      setSessionRawKey(created);
      if (created.id) {
        setSelectedKeyId(created.id);
      }
      const jsonCfg = buildAdminMcpClientJson(endpointUrl, created.raw_key);
      await copyTextSafe(jsonCfg, 'card_json', t('adminMcp.createKeyOkToast'));
      setIsRevealModalOpen(true);
      await Promise.resolve(onKeysChanged());
    } catch {
      onShowToast(t('adminMcp.createKeyErr'), 'error');
    } finally {
      setIsCreatingQuickKey(false);
    }
  };

  const handleTestPing = async () => {
    setIsPinging(true);
    setPingStatus(null);
    const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const headers: Record<string, string> = {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
        'MCP-Protocol-Version': '2025-03-26',
      };
      if (sessionRawKey?.raw_key) {
        headers['X-Api-Key'] = sessionRawKey.raw_key;
      }

      const res = await fetch('/api/mcp/admin', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'ping',
          params: {},
        }),
      });
      const elapsedMs = Math.max(
        1,
        Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started)
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data && data.jsonrpc === '2.0' && data.result !== undefined && !data.error) {
        setPingStatus({ ok: true, latencyMs: elapsedMs });
      } else {
        const reason = data?.error?.message || `HTTP ${res.status}`;
        setPingStatus({ ok: false, error: String(reason).slice(0, 80) });
      }
    } catch (err: any) {
      setPingStatus({
        ok: false,
        error: String(err?.message || 'NETWORK_ERROR').slice(0, 80),
      });
    } finally {
      setIsPinging(false);
    }
  };

  const handleToggleOptInScope = async (scopeId: string) => {
    if (!selectedKey || selectedKeyHasFull || togglingScopeId) return;
    const current = new Set(selectedKeyScopes);
    const wasEnabled = current.has(scopeId);
    if (wasEnabled) {
      current.delete(scopeId);
    } else {
      current.add(scopeId);
    }
    if (current.size === 0) {
      current.add('ADMIN_MCP_READ');
    }
    const nextScopes = Array.from(current);

    setTogglingScopeId(scopeId);
    try {
      const res = await fetch('/api/api-keys/set-permissions', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          key_id: selectedKey.id,
          scopes: nextScopes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.key?.scope) {
        onKeyScopeUpdated(selectedKey.id, String(data.key.scope));
        onShowToast(
          t('adminMcp.scopeUpdatedToast', { scope: scopeId, name: selectedKey.key_name }),
          'success'
        );
      } else {
        onShowToast(data?.message || t('adminMcp.scopeUpdateErr'), 'error');
      }
    } catch {
      onShowToast(t('adminMcp.scopeUpdateErr'), 'error');
    } finally {
      setTogglingScopeId(null);
    }
  };

  return (
    <section
      data-testid="admin-mcp-quick-connect-card"
      className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-indigo-200 dark:border-indigo-500/35 shadow-sm space-y-4"
    >
      {/* Top Row: Title + Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
              {t('adminMcp.cardTitle')}
            </h3>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
              <ShieldCheck className="w-3 h-3 shrink-0" />
              {t('adminMcp.safeBadge')}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {t('adminMcp.cardSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="admin-mcp-quick-create-btn"
            disabled={isCreatingQuickKey}
            onClick={handleQuickCreateAndCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
          >
            {isCreatingQuickKey ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
            ) : copiedTarget === 'card_json' ? (
              <Check className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {isCreatingQuickKey
                ? t('adminMcp.quickCreatingBusy')
                : copiedTarget === 'card_json'
                  ? t('adminMcp.jsonCopiedBtn')
                  : sessionRawKey
                    ? t('adminMcp.copyReadyJsonBtn')
                    : t('adminMcp.quickCreateCopyBtn')}
            </span>
          </button>

          <button
            type="button"
            data-testid="admin-mcp-test-ping-btn"
            disabled={isPinging}
            onClick={handleTestPing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
          >
            <Activity
              className={`w-3.5 h-3.5 shrink-0 ${
                isPinging ? 'animate-spin text-indigo-500' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            />
            <span>{isPinging ? t('adminMcp.testPingBusy') : t('adminMcp.testPingBtn')}</span>
          </button>
        </div>
      </div>

      {/* Endpoint & Ping Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-semibold text-slate-600 dark:text-slate-400 shrink-0">
            {t('adminMcp.endpointLabel')}:
          </span>
          <code className="font-mono text-indigo-700 dark:text-indigo-400 break-all">
            {endpointUrl}
          </code>
        </div>
        {pingStatus && (
          <span
            data-testid="admin-mcp-ping-status"
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
              pingStatus.ok
                ? 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                : 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30'
            }`}
          >
            {pingStatus.ok
              ? t('adminMcp.testPingOk', { ms: pingStatus.latencyMs ?? 1 })
              : t('adminMcp.testPingErr', { reason: pingStatus.error || 'ERR' })}
          </span>
        )}
      </div>

      {/* In-RAM Key Ready Banner */}
      {sessionRawKey && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs">
          <span className="text-emerald-800 dark:text-emerald-200 font-medium min-w-0">
            {t('adminMcp.ramKeyReadyBanner', { name: sessionRawKey.key_name })}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsRevealModalOpen(true)}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
            >
              {t('adminMcp.copyJsonAgainBtn')}
            </button>
            <button
              type="button"
              onClick={() => setSessionRawKey(null)}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 font-medium cursor-pointer"
            >
              {t('adminMcp.clearRamKeyBtn')}
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Expand Admin MCP Permissions (Toggle Individually) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 overflow-hidden">
        <button
          type="button"
          data-testid="admin-mcp-expand-scopes-toggle"
          aria-expanded={isScopesExpanded}
          onClick={() => setIsScopesExpanded((prev) => !prev)}
          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                {t('adminMcp.expandScopesTitle')}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {t('adminMcp.expandScopesSubtitle')}
              </div>
            </div>
          </div>
          {isScopesExpanded ? (
            <ChevronUp className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
          )}
        </button>

        {isScopesExpanded && (
          <div
            data-testid="admin-mcp-scopes-panel"
            className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3"
          >
            {activeManageableKeys.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {t('adminMcp.noActiveKeysHint')}
              </p>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label
                    htmlFor="admin-mcp-target-key-select"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300 shrink-0"
                  >
                    {t('adminMcp.selectKeyLabel')}
                  </label>
                  <select
                    id="admin-mcp-target-key-select"
                    data-testid="admin-mcp-target-key-select"
                    value={selectedKeyId}
                    onChange={(e) => setSelectedKeyId(e.target.value)}
                    className="w-full sm:max-w-md px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-medium"
                  >
                    {activeManageableKeys.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.key_name} ({item.key_prefix})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {OPT_IN_MODERATION_SCOPES.map((opt) => {
                    const isEnabled = selectedKeyHasFull || selectedKeyScopes.includes(opt.id);
                    const isBusy = togglingScopeId === opt.id;
                    return (
                      <div
                        key={opt.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              {t(opt.labelKey)}
                            </span>
                            <code className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-mono text-[10px]">
                              {opt.id}
                            </code>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                            {t(opt.descKey)}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={isEnabled}
                          data-testid={`admin-mcp-scope-toggle-${opt.id}`}
                          disabled={selectedKeyHasFull || Boolean(togglingScopeId)}
                          onClick={() => handleToggleOptInScope(opt.id)}
                          className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                            isEnabled
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {isBusy ? (
                            <RefreshCw className="w-3 h-3 animate-spin" />
                          ) : isEnabled ? (
                            t('adminMcp.toggleScopeEnabled')
                          ) : (
                            t('adminMcp.toggleScopeDisabled')
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>{t('adminMcp.safetyBoundaryNote')}</span>
            </div>
          </div>
        )}
      </div>

      {/* One-Time Raw Key & JSON Config Reveal Modal (Top-Layer <AccessibleModalShell>) */}
      <AccessibleModalShell
        isOpen={Boolean(isRevealModalOpen && sessionRawKey)}
        onClose={() => setIsRevealModalOpen(false)}
        labelledBy="admin-mcp-reveal-modal-title"
        panelClassName="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h4
                id="admin-mcp-reveal-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                {t('adminMcp.modalTitle')}
              </h4>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                {t('adminMcp.modalWarningOnce')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsRevealModalOpen(false)}
              aria-label={t('adminMcp.modalCloseBtn')}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Non-overlapping Flex Copy Row for Raw Key */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('adminMcp.modalRawKeyLabel')}
            </span>
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <code className="min-w-0 flex-1 font-mono text-xs text-emerald-700 dark:text-emerald-400 break-all select-all">
                {sessionRawKey?.raw_key || ''}
              </code>
              <button
                type="button"
                data-testid="admin-mcp-modal-copy-key-btn"
                onClick={() =>
                  copyTextSafe(sessionRawKey?.raw_key || '', 'modal_key', t('adminMcp.modalCopiedLabel'))
                }
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                {copiedTarget === 'modal_key' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedTarget === 'modal_key'
                    ? t('adminMcp.modalCopiedLabel')
                    : t('adminMcp.modalCopyKeyBtn')}
                </span>
              </button>
            </div>
          </div>

          {/* Non-overlapping Header + Copy Button for JSON Config */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('adminMcp.modalConfigLabel')}
              </span>
              <button
                type="button"
                data-testid="admin-mcp-modal-copy-json-btn"
                onClick={() => copyTextSafe(readyConfigJson, 'modal_json', t('adminMcp.jsonCopiedToast'))}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
              >
                {copiedTarget === 'modal_json' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>
                  {copiedTarget === 'modal_json'
                    ? t('adminMcp.modalCopiedLabel')
                    : t('adminMcp.modalCopyConfigBtn')}
                </span>
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] text-slate-800 dark:text-slate-200 overflow-x-auto max-h-60">
              {readyConfigJson}
            </pre>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={() => setIsRevealModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
            >
              {t('adminMcp.modalCloseBtn')}
            </button>
          </div>
        </div>
      </AccessibleModalShell>
    </section>
  );
};
