import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Eye, Loader2, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';
import { useLanguage } from '../../context/LanguageContext';

export type AiTraceModuleFilter = 'ALL' | 'CSKH' | 'PRODUCT_MOD' | 'HOMEPAGE_AI';

interface AiLogSummary {
  total: number;
  cskhAutoReplied: number;
  cskhEscalated: number;
  prodApproved: number;
  prodRejected: number;
  prodManual: number;
  homepageCalls: number;
  totalPromptTokens: number;
  totalOutputTokens: number;
  totalCachedTokens: number;
  totalTokens: number;
  avgLatencyMs: number;
  injectionBlockedCount: number;
  outputGuardrailBlockedCount: number;
  guardrailTriggeredRows?: number;
}

interface AiTraceLogRow {
  id: string;
  trace_id?: string | null;
  module: string;
  target_id: string;
  actor_id?: string | null;
  model: string;
  score: number;
  decision: string;
  escalated: boolean;
  summary_vi?: string | null;
  summary_en?: string | null;
  policy_flags: string[];
  guardrail_flags: string[];
  prompt_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  total_tokens: number;
  latency_ms: number;
  http_status: number;
  has_snapshot?: boolean;
  input_snapshot?: string | null;
  output_snapshot?: string | null;
  created_at: string;
}

interface AiTraceLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultModule?: AiTraceModuleFilter;
  getAdminHeaders: () => Record<string, string>;
}

const EMPTY_SUMMARY: AiLogSummary = {
  total: 0,
  cskhAutoReplied: 0,
  cskhEscalated: 0,
  prodApproved: 0,
  prodRejected: 0,
  prodManual: 0,
  homepageCalls: 0,
  totalPromptTokens: 0,
  totalOutputTokens: 0,
  totalCachedTokens: 0,
  totalTokens: 0,
  avgLatencyMs: 0,
  injectionBlockedCount: 0,
  outputGuardrailBlockedCount: 0,
  guardrailTriggeredRows: 0,
};

export const AiTraceLogsModal: React.FC<AiTraceLogsModalProps> = ({
  isOpen,
  onClose,
  defaultModule = 'ALL',
  getAdminHeaders,
}) => {
  const { language, t } = useLanguage();
  const [moduleFilter, setModuleFilter] = useState<AiTraceModuleFilter>(defaultModule);
  const [logs, setLogs] = useState<AiTraceLogRow[]>([]);
  const [summary, setSummary] = useState<AiLogSummary>(EMPTY_SUMMARY);
  const [langfuseConfigured, setLangfuseConfigured] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [selectedLog, setSelectedLog] = useState<AiTraceLogRow | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string>('');

  // Stabilize getAdminHeaders via ref so parent re-renders never reset filter or trigger refetch loops
  const getAdminHeadersRef = useRef(getAdminHeaders);
  getAdminHeadersRef.current = getAdminHeaders;

  const listAbortRef = useRef<AbortController | null>(null);
  const listReqSeqRef = useRef<number>(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const detailReqSeqRef = useRef<number>(0);

  const fetchLogs = useCallback(async (mod: AiTraceModuleFilter) => {
    listAbortRef.current?.abort();
    const controller = new AbortController();
    listAbortRef.current = controller;
    const reqSeq = ++listReqSeqRef.current;

    setLoading(true);
    setErrorMsg('');
    try {
      const qs = mod === 'ALL' ? 'limit=50' : `module=${encodeURIComponent(mod)}&limit=50`;
      const res = await fetch(`/api/admin/ai/logs?${qs}`, {
        method: 'GET',
        headers: getAdminHeadersRef.current(),
        cache: 'no-store',
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => null);
      if (reqSeq !== listReqSeqRef.current) return;
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setLogs(Array.isArray(data.logs) ? data.logs : []);
      setSummary({ ...EMPTY_SUMMARY, ...(data.summary || {}) });
      setLangfuseConfigured(Boolean(data.langfuse_configured));
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== listReqSeqRef.current) return;
      setErrorMsg(err?.message || 'Network error');
    } finally {
      if (reqSeq === listReqSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setModuleFilter(defaultModule);
      detailAbortRef.current?.abort();
      detailReqSeqRef.current++;
      setSelectedLog(null);
      setLoadingDetailId('');
      fetchLogs(defaultModule);
    } else {
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      listReqSeqRef.current++;
      detailReqSeqRef.current++;
    }
    return () => {
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
    };
  }, [isOpen, defaultModule, fetchLogs]);

  const handleSelectModule = (next: AiTraceModuleFilter) => {
    setModuleFilter(next);
    detailAbortRef.current?.abort();
    detailReqSeqRef.current++;
    setSelectedLog(null);
    setLoadingDetailId('');
    fetchLogs(next);
  };

  const handleInspectTrace = async (row: AiTraceLogRow) => {
    if (selectedLog?.id === row.id) {
      detailAbortRef.current?.abort();
      detailReqSeqRef.current++;
      setSelectedLog(null);
      setLoadingDetailId('');
      return;
    }
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    const reqSeq = ++detailReqSeqRef.current;

    setLoadingDetailId(row.id);
    try {
      const res = await fetch(`/api/admin/ai/logs?id=${encodeURIComponent(row.id)}`, {
        method: 'GET',
        headers: getAdminHeadersRef.current(),
        cache: 'no-store',
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => null);
      if (reqSeq !== detailReqSeqRef.current) return;
      if (res.ok && data?.success && data.log) {
        setSelectedLog(data.log as AiTraceLogRow);
      } else {
        setSelectedLog(row);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== detailReqSeqRef.current) return;
      setSelectedLog(row);
    } finally {
      if (reqSeq === detailReqSeqRef.current) {
        setLoadingDetailId('');
      }
    }
  };

  const formatNum = (n: number) => Number(n || 0).toLocaleString(language === 'en' ? 'en-US' : 'vi-VN');
  const formatTime = (iso: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(language === 'en' ? 'en-US' : 'vi-VN');
  };

  const filterButtons: Array<{ id: AiTraceModuleFilter; label: string }> = [
    { id: 'ALL', label: t('aiAutomation.filterAllModules') },
    { id: 'CSKH', label: t('aiAutomation.filterCskh') },
    { id: 'PRODUCT_MOD', label: t('aiAutomation.filterProductMod') },
    { id: 'HOMEPAGE_AI', label: t('aiAutomation.filterHomepageAi') },
  ];

  const totalGuardrails =
    summary.guardrailTriggeredRows !== undefined
      ? summary.guardrailTriggeredRows
      : summary.injectionBlockedCount + summary.outputGuardrailBlockedCount;

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="ai-trace-logs-modal-title"
      containerClassName="items-center justify-center p-2 sm:p-4"
      panelClassName="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-violet-100 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 id="ai-trace-logs-modal-title" className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {t('aiAutomation.traceModalTitle')}
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  langfuseConfigured
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {langfuseConfigured ? t('aiAutomation.langfuseConnected') : t('aiAutomation.langfuseLocalOnly')}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {t('aiAutomation.traceModalSubtitle')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => fetchLogs(moduleFilter)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('aiAutomation.refreshBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('aiAutomation.traceDetailClose')}
            className="p-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI Strip + Filter */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0 bg-white dark:bg-slate-900">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">
              {t('aiAutomation.kpiTotalCalls')}
            </div>
            <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
              {formatNum(summary.total)}
            </div>
          </div>
          <div className="rounded-xl p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">
              {t('aiAutomation.kpiTotalTokens')}
            </div>
            <div className="text-base font-extrabold text-violet-700 dark:text-violet-300 mt-0.5 truncate">
              {formatNum(summary.totalTokens)}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
              {t('aiAutomation.tokensBreakdown', {
                inCount: formatNum(summary.totalPromptTokens),
                outCount: formatNum(summary.totalOutputTokens),
              })}
            </div>
          </div>
          <div className="rounded-xl p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">
              {t('aiAutomation.kpiAvgLatency')}
            </div>
            <div className="text-base font-extrabold text-sky-700 dark:text-sky-300 mt-0.5">
              {formatNum(summary.avgLatencyMs)} ms
            </div>
          </div>
          <div className="rounded-xl p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">
              {t('aiAutomation.kpiGuardrailsBlocked')}
            </div>
            <div className="text-base font-extrabold text-amber-700 dark:text-amber-300 mt-0.5 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{formatNum(totalGuardrails)}</span>
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
              {t('aiAutomation.guardrailsBreakdown', {
                injCount: summary.injectionBlockedCount,
                outCount: summary.outputGuardrailBlockedCount,
              })}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {filterButtons.map((btn) => {
            const active = moduleFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => handleSelectModule(btn.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-violet-600 text-white border-violet-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3 bg-white dark:bg-slate-900">
        {errorMsg && (
          <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
            {errorMsg}
          </div>
        )}

        {/* Selected Trace Detail Inspector */}
        {selectedLog && (
          <div className="rounded-xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/40 dark:bg-slate-950 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-violet-900 dark:text-violet-200">
                  {t('aiAutomation.traceDetailTitle')}
                </span>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                  {selectedLog.trace_id || selectedLog.id}
                </span>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  HTTP {selectedLog.http_status || 0} · {selectedLog.latency_ms}ms · {selectedLog.prompt_tokens}/{selectedLog.output_tokens} tok
                  {selectedLog.cached_tokens > 0 ? ` (cache ${selectedLog.cached_tokens})` : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
              >
                {t('aiAutomation.traceDetailClose')}
              </button>
            </div>

            {(selectedLog.guardrail_flags.length > 0 || selectedLog.policy_flags.length > 0) && (
              <div className="flex flex-wrap gap-1">
                {selectedLog.guardrail_flags.map((flag) => (
                  <span
                    key={`g_${flag}`}
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-500/40"
                  >
                    {flag}
                  </span>
                ))}
                {selectedLog.policy_flags.map((flag) => (
                  <span
                    key={`p_${flag}`}
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-200 border border-rose-300 dark:border-rose-500/40"
                  >
                    {flag}
                  </span>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              <div className="space-y-1 min-w-0">
                <div className="text-[10px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  {t('aiAutomation.snapshotInputLabel')}
                </div>
                <pre className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                  {selectedLog.input_snapshot || t('aiAutomation.snapshotEmptyLegacy')}
                </pre>
              </div>
              <div className="space-y-1 min-w-0">
                <div className="text-[10px] font-bold uppercase text-slate-600 dark:text-slate-400">
                  {t('aiAutomation.snapshotOutputLabel')}
                </div>
                <pre className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                  {selectedLog.output_snapshot ||
                    (language === 'en' ? selectedLog.summary_en || selectedLog.summary_vi : selectedLog.summary_vi || selectedLog.summary_en) ||
                    t('aiAutomation.snapshotEmptyLegacy')}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* Rule 9 Single-Screen table-fixed w-full (sum = 100%, horizontal scroll safety on narrow <480px screens) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto bg-white dark:bg-slate-900">
          <table className="table-fixed w-full min-w-[600px] sm:min-w-0 text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500 dark:text-slate-400 font-bold">
              <tr>
                <th style={{ width: '15%' }} className="p-2">{t('aiAutomation.colModule')}</th>
                <th style={{ width: '15%' }} className="p-2">{t('aiAutomation.colTarget')}</th>
                <th style={{ width: '17%' }} className="p-2">{t('aiAutomation.colDecision')}</th>
                <th style={{ width: '16%' }} className="p-2">{t('aiAutomation.colTokensLatency')}</th>
                <th style={{ width: '25%' }} className="p-2">{t('aiAutomation.colGuardrails')}</th>
                <th style={{ width: '12%' }} className="p-2 text-right">{t('aiAutomation.colTraceAction')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-1.5" />
                    {t('aiAutomation.traceDetailLoading')}
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500 dark:text-slate-400">
                    {t('aiAutomation.modLogsEmpty')}
                  </td>
                </tr>
              ) : (
                logs.map((row) => {
                  const summaryText =
                    language === 'en' ? row.summary_en || row.summary_vi || '' : row.summary_vi || row.summary_en || '';
                  const isSelected = selectedLog?.id === row.id;
                  const isLoadingRow = loadingDetailId === row.id;
                  return (
                    <tr
                      key={row.id}
                      className={`${
                        isSelected
                          ? 'bg-violet-50/70 dark:bg-violet-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="p-2 truncate">
                        <div className="font-bold text-[11px] text-slate-900 dark:text-white truncate">{row.module}</div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate" title={row.model}>
                          {row.model}
                        </div>
                      </td>
                      <td className="p-2 truncate">
                        <div className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate" title={row.target_id}>
                          {row.target_id}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={formatTime(row.created_at)}>
                          {formatTime(row.created_at)}
                        </div>
                      </td>
                      <td className="p-2 truncate">
                        <div className="font-bold text-[11px] text-slate-900 dark:text-white truncate">
                          {row.decision} · {row.score}/100
                        </div>
                        {row.escalated && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                            ESCALATED
                          </span>
                        )}
                      </td>
                      <td className="p-2 truncate font-mono text-[10px] text-slate-700 dark:text-slate-300">
                        <div>
                          {row.total_tokens > 0 ? `${row.prompt_tokens}/${row.output_tokens} tok` : '—'}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400">{row.latency_ms} ms</div>
                      </td>
                      <td className="p-2 truncate">
                        <div className="text-[11px] text-slate-700 dark:text-slate-200 truncate" title={summaryText}>
                          {summaryText || '—'}
                        </div>
                        {row.guardrail_flags.length > 0 && (
                          <div className="text-[10px] font-mono text-amber-700 dark:text-amber-300 truncate" title={row.guardrail_flags.join(', ')}>
                            {row.guardrail_flags.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleInspectTrace(row)}
                          disabled={isLoadingRow}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-violet-100 dark:hover:bg-violet-500/25 text-slate-800 dark:text-slate-200 text-[10px] font-bold cursor-pointer disabled:opacity-50"
                        >
                          {isLoadingRow ? <Loader2 className="w-3 h-3 animate-spin" /> : <Eye className="w-3 h-3" />}
                          <span>{t('aiAutomation.viewTraceBtn')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AccessibleModalShell>
  );
};
