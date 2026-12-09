import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Bot, Eye, Loader2, Pencil, Plus, RefreshCw, RotateCcw, Search, ShieldAlert, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';
import { useLanguage } from '../../context/LanguageContext';

export type AiTraceModuleFilter = 'ALL' | 'CSKH' | 'PRODUCT_MOD' | 'HOMEPAGE_AI';
export type AiControlCenterTab = 'traces' | 'knowledge' | 'config';
type ModalTab = AiControlCenterTab;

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
  cacheHitRatePct?: number;
  liteCalls?: number;
  strongCalls?: number;
  toolCallsCount?: number;
  ragCallsCount?: number;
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
  routing_tier?: string | null;
  tools_used?: string[];
  rag_sources?: string[];
  cache_mode?: string | null;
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

interface AiKnowledgeChunkItem {
  id: string;
  source_doc: string;
  section_code: string;
  canonical_path_vi: string;
  canonical_path_en: string;
  title_vi: string;
  title_en: string;
  content_vi: string;
  content_en: string;
  priority: number;
  is_active: boolean;
  is_custom: boolean;
  updated_at: string;
}

interface RagTestHit {
  chunk_id: string;
  section_code: string;
  title: string;
  excerpt: string;
  citation_url: string;
  score: number;
}

interface Wave2AiConfigState {
  rag_enabled: boolean;
  tool_calling_enabled: boolean;
  smart_routing_enabled: boolean;
  explicit_context_cache_enabled: boolean;
  explicit_cache_ttl_seconds: number;
}

interface AiModelsInfo {
  liteModel: string;
  strongModel: string;
  fallbackModel: string;
}

interface AiTraceLogsModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultModule?: AiTraceModuleFilter;
  defaultTab?: AiControlCenterTab;
  mode?: 'modal' | 'page';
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
  cacheHitRatePct: 0,
  liteCalls: 0,
  strongCalls: 0,
  toolCallsCount: 0,
  ragCallsCount: 0,
};

const DEFAULT_WAVE2_CONFIG: Wave2AiConfigState = {
  rag_enabled: true,
  tool_calling_enabled: true,
  smart_routing_enabled: true,
  explicit_context_cache_enabled: false,
  explicit_cache_ttl_seconds: 1800,
};

export const AiTraceLogsModal: React.FC<AiTraceLogsModalProps> = ({
  isOpen,
  onClose,
  defaultModule = 'ALL',
  defaultTab = 'traces',
  mode = 'modal',
  getAdminHeaders,
}) => {
  const { language, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<ModalTab>(defaultTab);
  const [moduleFilter, setModuleFilter] = useState<AiTraceModuleFilter>(defaultModule);
  const [logs, setLogs] = useState<AiTraceLogRow[]>([]);
  const [summary, setSummary] = useState<AiLogSummary>(EMPTY_SUMMARY);
  const [langfuseConfigured, setLangfuseConfigured] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [selectedLog, setSelectedLog] = useState<AiTraceLogRow | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string>('');

  // Step 4: RAG Knowledge Base state
  const [kbChunks, setKbChunks] = useState<AiKnowledgeChunkItem[]>([]);
  const [kbTotal, setKbTotal] = useState<number>(0);
  const [kbActiveCount, setKbActiveCount] = useState<number>(0);
  const [kbLoading, setKbLoading] = useState<boolean>(false);
  const [kbSearch, setKbSearch] = useState<string>('');
  const [kbTestQuery, setKbTestQuery] = useState<string>('');
  const [kbTestHits, setKbTestHits] = useState<RagTestHit[] | null>(null);
  const [kbTesting, setKbTesting] = useState<boolean>(false);
  const [kbFormOpen, setKbFormOpen] = useState<boolean>(false);
  const [kbSaving, setKbSaving] = useState<boolean>(false);
  const [kbDeletePendingId, setKbDeletePendingId] = useState<string>('');
  const [kbDeletingId, setKbDeletingId] = useState<string>('');
  const [kbTogglingId, setKbTogglingId] = useState<string>('');
  const [kbForm, setKbForm] = useState({
    id: '',
    source_doc: 'custom',
    section_code: 'Custom',
    title_vi: '',
    title_en: '',
    canonical_path_vi: '/ho-tro',
    canonical_path_en: '',
    content_vi: '',
    content_en: '',
    priority: 75,
    is_active: true,
  });

  // Steps 4/5/9/10: Wave 2 Config state
  const [w2Config, setW2Config] = useState<Wave2AiConfigState>(DEFAULT_WAVE2_CONFIG);
  const [modelsInfo, setModelsInfo] = useState<AiModelsInfo>({
    liteModel: 'gemini-3.5-flash-lite',
    strongModel: 'gemini-3.6-flash',
    fallbackModel: 'gemini-2.5-flash-lite',
  });
  const [cfgLoading, setCfgLoading] = useState<boolean>(false);
  const [cfgSaving, setCfgSaving] = useState<boolean>(false);
  const [cfgNotice, setCfgNotice] = useState<string>('');

  const getAdminHeadersRef = useRef(getAdminHeaders);
  getAdminHeadersRef.current = getAdminHeaders;
  const networkErrorTextRef = useRef(t('aiAutomation.networkError'));
  networkErrorTextRef.current = t('aiAutomation.networkError');

  const listAbortRef = useRef<AbortController | null>(null);
  const listReqSeqRef = useRef<number>(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const detailReqSeqRef = useRef<number>(0);
  const kbAbortRef = useRef<AbortController | null>(null);
  const kbReqSeqRef = useRef<number>(0);
  const kbTestAbortRef = useRef<AbortController | null>(null);
  const kbTestReqSeqRef = useRef<number>(0);
  const cfgAbortRef = useRef<AbortController | null>(null);
  const cfgReqSeqRef = useRef<number>(0);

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
      setErrorMsg(err?.message || networkErrorTextRef.current);
    } finally {
      if (reqSeq === listReqSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const fetchKnowledge = useCallback(async (searchText = '') => {
    kbAbortRef.current?.abort();
    const controller = new AbortController();
    kbAbortRef.current = controller;
    const reqSeq = ++kbReqSeqRef.current;

    setKbLoading(true);
    setErrorMsg('');
    try {
      const qs = searchText.trim() ? `limit=120&q=${encodeURIComponent(searchText.trim())}` : 'limit=120';
      const res = await fetch(`/api/admin/ai/knowledge?${qs}`, {
        method: 'GET',
        headers: getAdminHeadersRef.current(),
        cache: 'no-store',
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => null);
      if (reqSeq !== kbReqSeqRef.current) return;
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setKbChunks(Array.isArray(data.chunks) ? data.chunks : []);
      setKbTotal(Number(data.total || 0));
      setKbActiveCount(Number(data.activeCount || 0));
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== kbReqSeqRef.current) return;
      setErrorMsg(err?.message || networkErrorTextRef.current);
    } finally {
      if (reqSeq === kbReqSeqRef.current) {
        setKbLoading(false);
      }
    }
  }, []);

  const fetchWave2Config = useCallback(async () => {
    cfgAbortRef.current?.abort();
    const controller = new AbortController();
    cfgAbortRef.current = controller;
    const reqSeq = ++cfgReqSeqRef.current;

    setCfgLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'GET',
        headers: getAdminHeadersRef.current(),
        cache: 'no-store',
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => null);
      if (reqSeq !== cfgReqSeqRef.current) return;
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      if (data.config) {
        setW2Config({
          rag_enabled: data.config.rag_enabled !== false,
          tool_calling_enabled: data.config.tool_calling_enabled !== false,
          smart_routing_enabled: data.config.smart_routing_enabled !== false,
          explicit_context_cache_enabled: Boolean(data.config.explicit_context_cache_enabled),
          explicit_cache_ttl_seconds: Number(data.config.explicit_cache_ttl_seconds || 1800),
        });
      }
      if (data.models) {
        setModelsInfo({
          liteModel: String(data.models.liteModel || 'gemini-3.5-flash-lite'),
          strongModel: String(data.models.strongModel || 'gemini-3.6-flash'),
          fallbackModel: String(data.models.fallbackModel || 'gemini-2.5-flash-lite'),
        });
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== cfgReqSeqRef.current) return;
      setErrorMsg(err?.message || networkErrorTextRef.current);
    } finally {
      if (reqSeq === cfgReqSeqRef.current) {
        setCfgLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(defaultTab);
      setModuleFilter(defaultModule);
      detailAbortRef.current?.abort();
      kbAbortRef.current?.abort();
      kbTestAbortRef.current?.abort();
      cfgAbortRef.current?.abort();
      detailReqSeqRef.current++;
      kbReqSeqRef.current++;
      kbTestReqSeqRef.current++;
      cfgReqSeqRef.current++;
      setSelectedLog(null);
      setLoadingDetailId('');
      setKbLoading(false);
      setKbTesting(false);
      setCfgLoading(false);
      setKbFormOpen(false);
      setKbDeletePendingId('');
      setKbDeletingId('');
      setKbTogglingId('');
      setKbTestHits(null);
      setCfgNotice('');
      if (defaultTab === 'knowledge') {
        fetchKnowledge('');
      } else if (defaultTab === 'config') {
        fetchWave2Config();
      } else {
        fetchLogs(defaultModule);
      }
    } else {
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      kbAbortRef.current?.abort();
      kbTestAbortRef.current?.abort();
      cfgAbortRef.current?.abort();
      listReqSeqRef.current++;
      detailReqSeqRef.current++;
      kbReqSeqRef.current++;
      kbTestReqSeqRef.current++;
      cfgReqSeqRef.current++;
      setLoading(false);
      setLoadingDetailId('');
      setKbLoading(false);
      setKbTesting(false);
      setCfgLoading(false);
    }
    return () => {
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      kbAbortRef.current?.abort();
      kbTestAbortRef.current?.abort();
      cfgAbortRef.current?.abort();
    };
  }, [isOpen, defaultModule, defaultTab, fetchLogs, fetchKnowledge, fetchWave2Config]);

  const handleSwitchTab = (nextTab: ModalTab) => {
    // Abort any in-flight fetches from inactive tabs AND clear their loading flags so controls never strand disabled
    if (nextTab !== 'traces') {
      listAbortRef.current?.abort();
      detailAbortRef.current?.abort();
      listReqSeqRef.current++;
      detailReqSeqRef.current++;
      setLoading(false);
      setLoadingDetailId('');
    }
    if (nextTab !== 'knowledge') {
      kbAbortRef.current?.abort();
      kbTestAbortRef.current?.abort();
      kbReqSeqRef.current++;
      kbTestReqSeqRef.current++;
      setKbLoading(false);
      setKbTesting(false);
    }
    if (nextTab !== 'config') {
      cfgAbortRef.current?.abort();
      cfgReqSeqRef.current++;
      setCfgLoading(false);
    }
    setActiveTab(nextTab);
    setErrorMsg('');
    setCfgNotice('');
    if (nextTab === 'traces') fetchLogs(moduleFilter);
    else if (nextTab === 'knowledge') fetchKnowledge(kbSearch);
    else if (nextTab === 'config') fetchWave2Config();
  };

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

  const handleTestRagQuery = async () => {
    const q = kbTestQuery.trim();
    if (!q) return;
    kbTestAbortRef.current?.abort();
    const controller = new AbortController();
    kbTestAbortRef.current = controller;
    const reqSeq = ++kbTestReqSeqRef.current;

    setKbTesting(true);
    setErrorMsg('');
    try {
      const langParam = language === 'en' ? 'en' : 'vi';
      const res = await fetch(`/api/admin/ai/knowledge?test_query=${encodeURIComponent(q)}&lang=${langParam}`, {
        method: 'GET',
        headers: getAdminHeadersRef.current(),
        cache: 'no-store',
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => null);
      if (reqSeq !== kbTestReqSeqRef.current) return;
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setKbTestHits(Array.isArray(data.hits) ? data.hits : []);
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== kbTestReqSeqRef.current) return;
      setErrorMsg(err?.message || networkErrorTextRef.current);
    } finally {
      if (reqSeq === kbTestReqSeqRef.current) {
        setKbTesting(false);
      }
    }
  };

  const handleOpenEditKbChunk = (c: AiKnowledgeChunkItem) => {
    setKbDeletePendingId('');
    setKbForm({
      id: c.id,
      source_doc: c.source_doc || 'custom',
      section_code: c.section_code || 'Custom',
      title_vi: c.title_vi || '',
      title_en: c.title_en || '',
      canonical_path_vi: c.canonical_path_vi || '/ho-tro',
      canonical_path_en: c.canonical_path_en || '',
      content_vi: c.content_vi || '',
      content_en: c.content_en || '',
      priority: Number(c.priority || 75),
      is_active: Boolean(c.is_active),
    });
    setKbFormOpen(true);
  };

  const handleSaveKbChunk = async () => {
    if (kbSaving || !kbForm.title_vi.trim() || !kbForm.content_vi.trim()) return;
    setKbSaving(true);
    setErrorMsg('');
    try {
      const isEdit = Boolean(kbForm.id);
      const res = await fetch('/api/admin/ai/knowledge', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { ...getAdminHeadersRef.current(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(isEdit ? { id: kbForm.id } : {}),
          source_doc: kbForm.source_doc || 'custom',
          section_code: kbForm.section_code || 'Custom',
          title_vi: kbForm.title_vi.trim(),
          title_en: (kbForm.title_en || kbForm.title_vi).trim(),
          canonical_path_vi: kbForm.canonical_path_vi.trim() || '/ho-tro',
          ...(kbForm.canonical_path_en.trim() ? { canonical_path_en: kbForm.canonical_path_en.trim() } : {}),
          content_vi: kbForm.content_vi.trim(),
          content_en: (kbForm.content_en || kbForm.content_vi).trim(),
          priority: kbForm.priority,
          is_active: isEdit ? kbForm.is_active : true,
        }),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setKbFormOpen(false);
      setKbForm({
        id: '',
        source_doc: 'custom',
        section_code: 'Custom',
        title_vi: '',
        title_en: '',
        canonical_path_vi: '/ho-tro',
        canonical_path_en: '',
        content_vi: '',
        content_en: '',
        priority: 75,
        is_active: true,
      });
      await fetchKnowledge(kbSearch);
    } catch (err: any) {
      setErrorMsg(err?.message || networkErrorTextRef.current);
    } finally {
      setKbSaving(false);
    }
  };

  const handleReenableKbChunk = async (c: AiKnowledgeChunkItem) => {
    if (kbTogglingId) return;
    setKbTogglingId(c.id);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/ai/knowledge', {
        method: 'PUT',
        headers: { ...getAdminHeadersRef.current(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: c.id,
          source_doc: c.source_doc,
          section_code: c.section_code,
          canonical_path_vi: c.canonical_path_vi,
          canonical_path_en: c.canonical_path_en,
          title_vi: c.title_vi,
          title_en: c.title_en,
          content_vi: c.content_vi,
          content_en: c.content_en,
          priority: c.priority,
          is_active: true,
        }),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      await fetchKnowledge(kbSearch);
    } catch (err: any) {
      setErrorMsg(err?.message || networkErrorTextRef.current);
    } finally {
      setKbTogglingId('');
    }
  };

  const handleDeleteKbChunk = async (id: string) => {
    if (kbDeletingId) return;
    setKbDeletingId(id);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/admin/ai/knowledge?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAdminHeadersRef.current(),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || `HTTP ${res.status}`);
        return;
      }
      setKbDeletePendingId('');
      await fetchKnowledge(kbSearch);
    } catch (err: any) {
      setErrorMsg(err?.message || networkErrorTextRef.current);
    } finally {
      setKbDeletingId('');
    }
  };

  const handleSaveWave2Config = async (patch: Partial<Wave2AiConfigState>) => {
    setCfgSaving(true);
    setErrorMsg('');
    setCfgNotice('');
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'PUT',
        headers: { ...getAdminHeadersRef.current(), 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || t('aiAutomation.configSaveError'));
        return;
      }
      if (data.config) {
        setW2Config({
          rag_enabled: data.config.rag_enabled !== false,
          tool_calling_enabled: data.config.tool_calling_enabled !== false,
          smart_routing_enabled: data.config.smart_routing_enabled !== false,
          explicit_context_cache_enabled: Boolean(data.config.explicit_context_cache_enabled),
          explicit_cache_ttl_seconds: Number(data.config.explicit_cache_ttl_seconds || 1800),
        });
      }
      setCfgNotice(t('aiAutomation.configSaved'));
    } catch (err: any) {
      setErrorMsg(err?.message || t('aiAutomation.configSaveError'));
    } finally {
      setCfgSaving(false);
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

  const panelBody = (
    <>
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-violet-100 dark:bg-violet-500/20 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 id="ai-trace-logs-modal-title" className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {mode === 'page' ? t('aiAutomation.centerPageTitle') : t('aiAutomation.traceModalTitle')}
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
              {mode === 'page' ? t('aiAutomation.centerPageSubtitle') : t('aiAutomation.traceModalSubtitle')}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'traces') fetchLogs(moduleFilter);
              else if (activeTab === 'knowledge') fetchKnowledge(kbSearch);
              else fetchWave2Config();
            }}
            disabled={loading || kbLoading || cfgLoading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || kbLoading || cfgLoading ? 'animate-spin' : ''}`} />
            <span>{t('aiAutomation.refreshBtn')}</span>
          </button>
          {mode !== 'page' && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('aiAutomation.traceDetailClose')}
              className="p-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Top Modal Tabs (Traces | RAG Knowledge | Routing & Cache Config) */}
      <div className="px-4 pt-2.5 pb-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2 flex-wrap shrink-0" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'traces'}
          onClick={() => handleSwitchTab('traces')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
            activeTab === 'traces'
              ? 'bg-violet-600 text-white border-violet-600'
              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{t('aiAutomation.tabTraces')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'knowledge'}
          onClick={() => handleSwitchTab('knowledge')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
            activeTab === 'knowledge'
              ? 'bg-violet-600 text-white border-violet-600'
              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>{t('aiAutomation.tabKnowledge')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'config'}
          onClick={() => handleSwitchTab('config')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
            activeTab === 'config'
              ? 'bg-violet-600 text-white border-violet-600'
              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{t('aiAutomation.tabWave2Config')}</span>
        </button>
      </div>

      {/* TAB 1: TRACES & TOKENS */}
      {activeTab === 'traces' && (
        <>
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0 bg-white dark:bg-slate-900">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded-xl p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 truncate">
                  {t('aiAutomation.kpiTotalCalls')}
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {formatNum(summary.total)}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  {t('aiAutomation.toolsAndRagBreakdown', {
                    toolsCount: formatNum(summary.toolCallsCount || 0),
                    ragCount: formatNum(summary.ragCallsCount || 0),
                  })}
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
                  {t('aiAutomation.kpiCacheHit')}
                </div>
                <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 truncate">
                  {Number(summary.cacheHitRatePct || 0)}%
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  {t('aiAutomation.cacheRoutingBreakdown', {
                    cachePct: Number(summary.cacheHitRatePct || 0),
                    liteCount: formatNum(summary.liteCalls || 0),
                    strongCount: formatNum(summary.strongCalls || 0),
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

          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3 bg-white dark:bg-slate-900">
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
                {errorMsg}
              </div>
            )}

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
                    {selectedLog.routing_tier && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-200 font-bold">
                        {selectedLog.routing_tier}
                      </span>
                    )}
                    {selectedLog.cache_mode && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 font-bold">
                        {selectedLog.cache_mode}
                      </span>
                    )}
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

                {((selectedLog.tools_used && selectedLog.tools_used.length > 0) ||
                  (selectedLog.rag_sources && selectedLog.rag_sources.length > 0)) && (
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    {selectedLog.tools_used?.map((tool) => (
                      <span
                        key={`t_${tool}`}
                        className="px-1.5 py-0.5 rounded font-mono font-bold bg-sky-100 dark:bg-sky-500/20 text-sky-900 dark:text-sky-200 border border-sky-300 dark:border-sky-500/40"
                      >
                        {t('aiAutomation.traceToolsLabel')}: {tool}
                      </span>
                    ))}
                    {selectedLog.rag_sources?.map((src) => (
                      <span
                        key={`r_${src}`}
                        className="px-1.5 py-0.5 rounded font-mono bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-500/30"
                      >
                        {t('aiAutomation.traceRagLabel')}: {src}
                      </span>
                    ))}
                  </div>
                )}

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

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto bg-white dark:bg-slate-900">
              <table className="table-fixed w-full min-w-[600px] sm:min-w-0 text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500 dark:text-slate-400 font-bold">
                  <tr>
                    <th style={{ width: '16%' }} className="p-2">{t('aiAutomation.colModule')}</th>
                    <th style={{ width: '15%' }} className="p-2">{t('aiAutomation.colTarget')}</th>
                    <th style={{ width: '17%' }} className="p-2">{t('aiAutomation.colDecision')}</th>
                    <th style={{ width: '16%' }} className="p-2">{t('aiAutomation.colTokensLatency')}</th>
                    <th style={{ width: '24%' }} className="p-2">{t('aiAutomation.colGuardrails')}</th>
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
                          className={
                            isSelected
                              ? 'bg-violet-50/70 dark:bg-violet-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }
                        >
                          <td className="p-2 truncate">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="font-bold text-[11px] text-slate-900 dark:text-white truncate">{row.module}</span>
                              {row.routing_tier && (
                                <span className="px-1 rounded text-[9px] font-mono font-bold bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-200 shrink-0">
                                  {row.routing_tier === 'ESCALATED_TO_STRONG' ? 'L→S' : row.routing_tier}
                                </span>
                              )}
                            </div>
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
                            <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                              {row.escalated && (
                                <span className="inline-block px-1.5 rounded text-[9px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">
                                  {t('aiAutomation.escalatedBadge')}
                                </span>
                              )}
                              {row.tools_used && row.tools_used.length > 0 && (
                                <span className="inline-block px-1 rounded text-[9px] font-mono font-bold bg-sky-100 dark:bg-sky-500/20 text-sky-800 dark:text-sky-300">
                                  T:{row.tools_used.length}
                                </span>
                              )}
                              {row.rag_sources && row.rag_sources.length > 0 && (
                                <span className="inline-block px-1 rounded text-[9px] font-mono font-bold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300">
                                  RAG:{row.rag_sources.length}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="p-2 truncate font-mono text-[10px] text-slate-700 dark:text-slate-300">
                            <div>{row.total_tokens > 0 ? `${row.prompt_tokens}/${row.output_tokens} tok` : '—'}</div>
                            <div className="text-slate-500 dark:text-slate-400">
                              {row.latency_ms} ms{row.cached_tokens > 0 ? ` · C:${row.cached_tokens}` : ''}
                            </div>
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
        </>
      )}

      {/* TAB 2: STEP 4 RAG KNOWLEDGE BASE */}
      {activeTab === 'knowledge' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3 bg-white dark:bg-slate-900">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              {errorMsg}
            </div>
          )}

          {/* Toolbar: Search + Test RAG + Add Custom */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={kbSearch}
                  onChange={(e) => setKbSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') fetchKnowledge(kbSearch);
                  }}
                  placeholder={t('aiAutomation.kbSearchPlaceholder')}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={() => fetchKnowledge(kbSearch)}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
              >
                {t('aiAutomation.refreshBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setKbForm({
                    id: '',
                    source_doc: 'custom',
                    section_code: 'Custom',
                    title_vi: '',
                    title_en: '',
                    canonical_path_vi: '/ho-tro',
                    canonical_path_en: '',
                    content_vi: '',
                    content_en: '',
                    priority: 75,
                    is_active: true,
                  });
                  setKbFormOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('aiAutomation.kbAddBtn')}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={kbTestQuery}
                onChange={(e) => setKbTestQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleTestRagQuery();
                }}
                placeholder={t('aiAutomation.kbTestQueryPlaceholder')}
                className="flex-1 min-w-0 px-3 py-1.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={handleTestRagQuery}
                disabled={kbTesting || !kbTestQuery.trim()}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50 shrink-0"
              >
                {kbTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin inline" /> : t('aiAutomation.kbTestBtn')}
              </button>
              <span className="px-2 py-1 rounded-lg text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 shrink-0">
                {t('aiAutomation.kbCountBadge', { active: formatNum(kbActiveCount), total: formatNum(kbTotal) })}
              </span>
            </div>
          </div>

          {kbTestHits !== null && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  {t('aiAutomation.traceRagLabel')} ({kbTestHits.length})
                </span>
                <button
                  type="button"
                  onClick={() => setKbTestHits(null)}
                  className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:underline cursor-pointer"
                >
                  {t('aiAutomation.traceDetailClose')}
                </button>
              </div>
              {kbTestHits.length === 0 ? (
                <div className="text-xs text-slate-600 dark:text-slate-400">{t('aiAutomation.kbTestNoHits')}</div>
              ) : (
                <div className="space-y-1.5">
                  {kbTestHits.map((hit) => (
                    <div key={hit.chunk_id} className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/50 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white truncate">{hit.title}</span>
                        <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300 shrink-0">
                          {t('aiAutomation.kbScoreLabel', { score: String(hit.score) })}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">{hit.excerpt}</p>
                      <div className="text-[10px] font-mono text-sky-700 dark:text-sky-400 mt-0.5 truncate">{hit.citation_url}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {kbFormOpen && (
            <div className="rounded-xl border border-violet-200 dark:border-violet-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2.5">
              <div className="text-xs font-bold text-slate-900 dark:text-white">{t('aiAutomation.kbFormTitle')}</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={kbForm.title_vi}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, title_vi: e.target.value }))}
                  placeholder={t('aiAutomation.kbFieldTitleVi')}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={kbForm.title_en}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, title_en: e.target.value }))}
                  placeholder={t('aiAutomation.kbFieldTitleEn')}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={kbForm.canonical_path_vi}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, canonical_path_vi: e.target.value }))}
                  placeholder={t('aiAutomation.kbFieldPathVi')}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <textarea
                  rows={3}
                  value={kbForm.content_vi}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, content_vi: e.target.value }))}
                  placeholder={t('aiAutomation.kbFieldContentVi')}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
                <textarea
                  rows={3}
                  value={kbForm.content_en}
                  onChange={(e) => setKbForm((prev) => ({ ...prev, content_en: e.target.value }))}
                  placeholder={t('aiAutomation.kbFieldContentEn')}
                  className="px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setKbFormOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {t('aiAutomation.kbCancelBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleSaveKbChunk}
                  disabled={kbSaving || !kbForm.title_vi.trim() || !kbForm.content_vi.trim()}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-violet-600 hover:bg-violet-700 text-white cursor-pointer disabled:opacity-50"
                >
                  {kbSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin inline mr-1" /> : null}
                  {t('aiAutomation.kbSaveBtn')}
                </button>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto bg-white dark:bg-slate-900">
            <table className="table-fixed w-full min-w-[580px] sm:min-w-0 text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500 dark:text-slate-400 font-bold">
                <tr>
                  <th style={{ width: '20%' }} className="p-2">{t('aiAutomation.kbColSource')}</th>
                  <th style={{ width: '50%' }} className="p-2">{t('aiAutomation.kbColTitle')}</th>
                  <th style={{ width: '15%' }} className="p-2">{t('aiAutomation.kbColPriority')}</th>
                  <th style={{ width: '15%' }} className="p-2 text-right">{t('aiAutomation.kbColAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {kbLoading && kbChunks.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin inline mr-1.5" />
                      {t('aiAutomation.traceDetailLoading')}
                    </td>
                  </tr>
                ) : kbChunks.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500 dark:text-slate-400">
                      {t('aiAutomation.kbEmpty')}
                    </td>
                  </tr>
                ) : (
                  kbChunks.map((c) => {
                    const displayTitle = language === 'en' ? c.title_en || c.title_vi : c.title_vi || c.title_en;
                    const displayPath = language === 'en' ? c.canonical_path_en || c.canonical_path_vi : c.canonical_path_vi;
                    return (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="p-2 truncate">
                          <div className="font-mono text-[11px] font-bold text-slate-900 dark:text-white truncate">{c.source_doc}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={c.section_code}>{c.section_code}</div>
                        </td>
                        <td className="p-2 truncate">
                          <div className="font-semibold text-slate-900 dark:text-white truncate" title={displayTitle}>{displayTitle}</div>
                          <div className="font-mono text-[10px] text-sky-700 dark:text-sky-400 truncate" title={displayPath}>{displayPath}</div>
                        </td>
                        <td className="p-2 truncate font-mono text-[10px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-bold ${
                              c.is_active
                                ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            P{c.priority} · {c.is_active ? t('aiAutomation.kbStatusOn') : t('aiAutomation.kbStatusOff')}
                          </span>
                        </td>
                        <td className="p-2 text-right">
                          {kbDeletePendingId === c.id ? (
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                disabled={kbDeletingId === c.id}
                                onClick={() => handleDeleteKbChunk(c.id)}
                                className="px-2 py-1 rounded-lg text-[10px] font-bold bg-rose-600 hover:bg-rose-700 text-white cursor-pointer disabled:opacity-50"
                              >
                                {kbDeletingId === c.id ? <Loader2 className="w-3 h-3 animate-spin inline" /> : t('aiAutomation.kbDeleteConfirmBtn')}
                              </button>
                              <button
                                type="button"
                                disabled={kbDeletingId === c.id}
                                onClick={() => setKbDeletePendingId('')}
                                aria-label={t('aiAutomation.kbCancelBtn')}
                                className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer disabled:opacity-50"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1">
                              {!c.is_active && (
                                <button
                                  type="button"
                                  disabled={kbTogglingId === c.id}
                                  onClick={() => handleReenableKbChunk(c)}
                                  title={t('aiAutomation.kbReenableBtn')}
                                  aria-label={t('aiAutomation.kbReenableBtn')}
                                  className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 hover:bg-emerald-200 dark:hover:bg-emerald-500/30 text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-50"
                                >
                                  {kbTogglingId === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenEditKbChunk(c)}
                                title={t('aiAutomation.kbEditBtn')}
                                aria-label={t('aiAutomation.kbEditBtn')}
                                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-violet-100 dark:hover:bg-violet-500/20 text-slate-600 dark:text-slate-300 hover:text-violet-700 dark:hover:text-violet-300 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setKbDeletePendingId(c.id)}
                                title={t('aiAutomation.kbDeleteConfirmBtn')}
                                aria-label={t('aiAutomation.kbDeleteConfirmBtn')}
                                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: STEPS 4, 5, 9, 10 WAVE 2 CONFIG */}
      {activeTab === 'config' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 bg-white dark:bg-slate-900">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              {errorMsg}
            </div>
          )}
          {cfgNotice && (
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
              {cfgNotice}
            </div>
          )}

          <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 text-xs font-mono text-indigo-900 dark:text-indigo-200">
            {t('aiAutomation.cfgModelsBanner', {
              lite: modelsInfo.liteModel,
              strong: modelsInfo.strongModel,
              fallback: modelsInfo.fallbackModel,
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">{t('aiAutomation.cfgRagTitle')}</div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{t('aiAutomation.cfgRagDesc')}</p>
              </div>
              <input
                type="checkbox"
                checked={w2Config.rag_enabled}
                disabled={cfgSaving || cfgLoading}
                onChange={(e) => handleSaveWave2Config({ rag_enabled: e.target.checked })}
                className="h-4 w-4 mt-0.5 rounded accent-violet-600 cursor-pointer shrink-0"
              />
            </label>

            <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">{t('aiAutomation.cfgToolsTitle')}</div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{t('aiAutomation.cfgToolsDesc')}</p>
              </div>
              <input
                type="checkbox"
                checked={w2Config.tool_calling_enabled}
                disabled={cfgSaving || cfgLoading}
                onChange={(e) => handleSaveWave2Config({ tool_calling_enabled: e.target.checked })}
                className="h-4 w-4 mt-0.5 rounded accent-violet-600 cursor-pointer shrink-0"
              />
            </label>

            <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 cursor-pointer">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">{t('aiAutomation.cfgRouterTitle')}</div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{t('aiAutomation.cfgRouterDesc')}</p>
              </div>
              <input
                type="checkbox"
                checked={w2Config.smart_routing_enabled}
                disabled={cfgSaving || cfgLoading}
                onChange={(e) => handleSaveWave2Config({ smart_routing_enabled: e.target.checked })}
                className="h-4 w-4 mt-0.5 rounded accent-violet-600 cursor-pointer shrink-0"
              />
            </label>

            <div className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/60 space-y-2">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-amber-950 dark:text-amber-200">{t('aiAutomation.cfgExplicitCacheTitle')}</div>
                  <p className="text-[11px] text-amber-900/80 dark:text-amber-300/80 mt-1">{t('aiAutomation.cfgExplicitCacheDesc')}</p>
                </div>
                <input
                  type="checkbox"
                  checked={w2Config.explicit_context_cache_enabled}
                  disabled={cfgSaving || cfgLoading}
                  onChange={(e) => handleSaveWave2Config({ explicit_context_cache_enabled: e.target.checked })}
                  className="h-4 w-4 mt-0.5 rounded accent-amber-600 cursor-pointer shrink-0"
                />
              </label>
              <div className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                <span>{t('aiAutomation.cfgCacheTtlLabel')}:</span>
                <select
                  value={w2Config.explicit_cache_ttl_seconds}
                  disabled={cfgSaving || cfgLoading || !w2Config.explicit_context_cache_enabled}
                  onChange={(e) => handleSaveWave2Config({ explicit_cache_ttl_seconds: Number(e.target.value) })}
                  className="px-2 py-0.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold disabled:opacity-50"
                >
                  <option value={600}>10m (600s)</option>
                  <option value={1800}>30m (1800s)</option>
                  <option value={3600}>60m (3600s)</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (mode === 'page') {
    if (!isOpen) return null;
    return (
      <div
        data-testid="ai-control-center-page"
        className="w-full max-w-full flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white shadow-sm overflow-hidden"
      >
        {panelBody}
      </div>
    );
  }

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="ai-trace-logs-modal-title"
      containerClassName="items-center justify-center p-2 sm:p-4"
      panelClassName="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white shadow-2xl overflow-hidden"
    >
      {panelBody}
    </AccessibleModalShell>
  );
};
