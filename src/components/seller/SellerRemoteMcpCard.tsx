import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  RefreshCw,
  Server,
  ShieldCheck,
  AlertTriangle,
  KeyRound,
  Trash2,
  ChevronDown,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface RemoteMcpEndpointData {
  id: string;
  seller_id: string;
  endpoint_url: string;
  enabled_capabilities: string;
  status: string;
  consecutive_failures: number;
  circuit_open_until: string | null;
  last_verified_at: string | null;
  last_sync_at: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  secret_configured?: boolean;
}

interface RemoteMcpLogItem {
  id: string;
  tool_name: string;
  idempotency_key: string;
  order_id: string | null;
  http_status: number | null;
  duration_ms: number;
  outcome: string;
  error_summary: string | null;
  created_at: string;
}

interface SellerRemoteMcpCardProps {
  getHeaders: () => Record<string, string>;
  collapsible?: boolean;
  defaultExpanded?: boolean;
}

const CAPABILITY_OPTIONS = ['INVENTORY', 'LIVENESS', 'PROVISION', 'REVOKE'] as const;

export const SellerRemoteMcpCard: React.FC<SellerRemoteMcpCardProps> = ({
  getHeaders,
  collapsible = false,
  defaultExpanded = true,
}) => {
  const { t } = useLanguage();
  const [expanded, setExpanded] = useState<boolean>(() => (collapsible ? Boolean(defaultExpanded) : true));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [endpoint, setEndpoint] = useState<RemoteMcpEndpointData | null>(null);
  const [logs, setLogs] = useState<RemoteMcpLogItem[]>([]);
  const [endpointUrl, setEndpointUrl] = useState('');
  const [capabilities, setCapabilities] = useState<string[]>([...CAPABILITY_OPTIONS]);
  const [rawSecret, setRawSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/mcp-endpoint', {
        headers: getHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setEndpoint(data.endpoint || null);
        setLogs(Array.isArray(data.logs) ? data.logs : []);
        if (data.endpoint?.endpoint_url) {
          setEndpointUrl(String(data.endpoint.endpoint_url));
        }
        if (data.endpoint?.enabled_capabilities) {
          try {
            const parsed = JSON.parse(data.endpoint.enabled_capabilities);
            if (Array.isArray(parsed) && parsed.length > 0) setCapabilities(parsed);
          } catch {}
        }
      }
    } catch {
      // ignore initial load network hiccup
    } finally {
      setLoading(false);
    }
  }, [getHeaders]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const toggleCapability = (cap: string) => {
    setCapabilities((prev) =>
      prev.includes(cap) ? (prev.length > 1 ? prev.filter((c) => c !== cap) : prev) : [...prev, cap]
    );
  };

  const handleSave = async (rotateSecret = false) => {
    setFeedback(null);
    if (!endpointUrl.trim()) {
      setFeedback({ type: 'err', text: t('sellerRemoteMcp.errUrlRequired') });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/seller/mcp-endpoint', {
        method: 'PUT',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint_url: endpointUrl.trim(),
          enabled_capabilities: capabilities,
          rotate_secret: rotateSecret,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFeedback({ type: 'err', text: data.error || t('sellerRemoteMcp.errSaveFailed') });
        return;
      }
      if (data.raw_secret) {
        setRawSecret(String(data.raw_secret));
        setCopiedSecret(false);
      }
      setFeedback({ type: 'ok', text: t('sellerRemoteMcp.savedSuccess') });
      await loadConfig();
    } catch {
      setFeedback({ type: 'err', text: t('sellerRemoteMcp.errSaveFailed') });
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    setFeedback(null);
    setVerifying(true);
    try {
      const res = await fetch('/api/seller/mcp-endpoint/verify', {
        method: 'POST',
        headers: getHeaders(),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFeedback({ type: 'err', text: data.error || t('sellerRemoteMcp.errVerifyFailed') });
      } else {
        setFeedback({ type: 'ok', text: t('sellerRemoteMcp.verifiedSuccess') });
      }
      await loadConfig();
    } catch {
      setFeedback({ type: 'err', text: t('sellerRemoteMcp.errVerifyFailed') });
    } finally {
      setVerifying(false);
    }
  };

  const handleSyncInventory = async () => {
    setFeedback(null);
    setSyncing(true);
    try {
      const res = await fetch('/api/seller/mcp-endpoint/sync-inventory', {
        method: 'POST',
        headers: getHeaders(),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFeedback({ type: 'err', text: data.error || t('sellerRemoteMcp.errSyncFailed') });
      } else {
        setFeedback({
          type: 'ok',
          text: `${t('sellerRemoteMcp.syncSuccess')} (${Number(data.synced_count || 0)})`,
        });
      }
      await loadConfig();
    } catch {
      setFeedback({ type: 'err', text: t('sellerRemoteMcp.errSyncFailed') });
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async () => {
    setFeedback(null);
    setSaving(true);
    try {
      const res = await fetch('/api/seller/mcp-endpoint', {
        method: 'DELETE',
        headers: getHeaders(),
      });
      if (res.ok) {
        setEndpoint(null);
        setEndpointUrl('');
        setRawSecret(null);
        setFeedback({ type: 'ok', text: t('sellerRemoteMcp.deletedSuccess') });
      }
    } finally {
      setSaving(false);
    }
  };

  const copySecret = () => {
    if (!rawSecret) return;
    navigator.clipboard?.writeText(rawSecret).catch(() => {});
    setCopiedSecret(true);
  };

  const statusTone =
    endpoint?.status === 'ACTIVE'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
      : endpoint?.status === 'CIRCUIT_OPEN'
        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';

  const isBodyVisible = !collapsible || expanded;

  return (
    <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Server className="w-5 h-5 text-primary shrink-0" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('sellerRemoteMcp.title')}
            </h4>
            {collapsible && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                {t('sellerApiKeysExt.remoteMcpAdvancedTag')}
              </span>
            )}
            {endpoint?.endpoint_url ? (
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusTone}`}>
                {endpoint.status || t('sellerApiKeysExt.advancedRemoteConnectedBadge')}
              </span>
            ) : collapsible ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                {t('sellerApiKeysExt.advancedRemoteUnconfiguredBadge')}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            {t('sellerRemoteMcp.subtitle')}
          </p>
        </div>
        {collapsible && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="self-start sm:self-center px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>{expanded ? t('agentHitl.collapseBtn') : t('sellerApiKeysExt.expandConfigBtn')}</span>
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
        )}
      </div>
      {isBodyVisible && (
        <div className="space-y-5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
          <div className="flex justify-end">
            <a
              href="/templates/seller-mcp-starter.mjs"
              download="seller-mcp-starter.mjs"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-colors shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('sellerRemoteMcp.downloadStarterBtn')}</span>
            </a>
          </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
              : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}

      {rawSecret && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4" />
              {t('sellerRemoteMcp.secretOnceTitle')}
            </span>
            <button
              type="button"
              onClick={copySecret}
              className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold flex items-center gap-1"
            >
              <Copy className="w-3 h-3" />
              <span>{copiedSecret ? t('sellerRemoteMcp.copiedBtn') : t('sellerRemoteMcp.copyBtn')}</span>
            </button>
          </div>
          <code className="block p-2 rounded-lg bg-slate-900 text-amber-300 text-xs font-mono break-all">
            {rawSecret}
          </code>
          <p className="text-[11px] text-amber-800 dark:text-amber-200">
            {t('sellerRemoteMcp.secretOnceHint')}
          </p>
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 animate-pulse">
          {t('sellerRemoteMcp.loading')}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('sellerRemoteMcp.endpointUrlLabel')}
            </label>
            <input
              type="url"
              value={endpointUrl}
              onChange={(e) => setEndpointUrl(e.target.value)}
              placeholder={t('sellerRemoteMcp.endpointUrlPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('sellerRemoteMcp.endpointUrlHint')}
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t('sellerRemoteMcp.capabilitiesLabel')}
            </span>
            <div className="flex flex-wrap gap-2">
              {CAPABILITY_OPTIONS.map((cap) => {
                const active = capabilities.includes(cap);
                return (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => toggleCapability(cap)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {cap}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(false)}
              className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
            >
              {saving ? t('sellerRemoteMcp.savingBtn') : t('sellerRemoteMcp.saveBtn')}
            </button>

            {endpoint && (
              <>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerify}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{verifying ? t('sellerRemoteMcp.verifyingBtn') : t('sellerRemoteMcp.verifyBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={syncing || endpoint.status !== 'ACTIVE'}
                  onClick={handleSyncInventory}
                  className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? t('sellerRemoteMcp.syncingBtn') : t('sellerRemoteMcp.syncBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="px-3 py-2 rounded-xl border border-amber-500/40 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{t('sellerRemoteMcp.rotateSecretBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="px-3 py-2 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('sellerRemoteMcp.deleteBtn')}</span>
                </button>
              </>
            )}
          </div>

          {logs.length > 0 && (
            <div className="pt-2 space-y-2">
              <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('sellerRemoteMcp.recentLogsTitle')}
              </h5>
              <div className="overflow-x-auto">
                <table className="table-fixed w-full text-left text-[11px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="w-[28%] py-2 px-2 font-semibold">{t('sellerRemoteMcp.colTool')}</th>
                      <th className="w-[18%] py-2 px-2 font-semibold">{t('sellerRemoteMcp.colOutcome')}</th>
                      <th className="w-[14%] py-2 px-2 font-semibold">{t('sellerRemoteMcp.colLatency')}</th>
                      <th className="w-[40%] py-2 px-2 font-semibold">{t('sellerRemoteMcp.colSummary')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {logs.slice(0, 8).map((lg) => (
                      <tr key={lg.id}>
                        <td className="py-1.5 px-2 font-mono truncate text-slate-900 dark:text-white" title={lg.tool_name}>
                          {lg.tool_name}
                        </td>
                        <td className="py-1.5 px-2 font-bold truncate">
                          <span
                            className={
                              lg.outcome === 'OK'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {lg.outcome}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-slate-600 dark:text-slate-400 truncate">
                          {lg.duration_ms}ms
                        </td>
                        <td
                          className="py-1.5 px-2 text-slate-600 dark:text-slate-400 truncate"
                          title={lg.error_summary || lg.idempotency_key}
                        >
                          {lg.error_summary || lg.idempotency_key}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
        </div>
      )}
    </div>
  );
};

export default SellerRemoteMcpCard;
