import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Store,
  User,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { useModalEscape } from '../../hooks/useModalEscape';
import {
  ChatConversationItem,
  getConversationCardClassName,
  useConversationContext,
  useConversationThread,
} from '../../hooks/useAdaptiveMessaging';
import { ChatThreadPane } from '../../components/chat/ChatThreadPane';
import { ChatSettingsPopover } from '../../components/chat/ChatSettingsPopover';
import { ConversationContextPanel } from '../../components/chat/ConversationContextPanel';
import { AiTraceLogsModal } from '../components/AiTraceLogsModal';

interface MessagesModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onUnreadChanged?: (totalUnread: number) => void;
}

interface OversightAdminPermissions {
  canViewAllBuyerSeller: boolean;
  canBlockUnblock: boolean;
  canModerateHide: boolean;
}

interface OversightConfigState {
  enabled: boolean;
  adminPermissions: OversightAdminPermissions;
  updated_at: string | null;
  updated_by: string | null;
}

interface OversightCapabilitiesState {
  isSuperAdminOwner: boolean;
  canToggleOversight: boolean;
  canViewAllBuyerSeller: boolean;
  canBlockUnblock: boolean;
  canModerateHide: boolean;
}

type AdminMsgFilterMode = 'ALL' | 'BUYER_ADMIN' | 'SELLER_ADMIN' | 'UNREAD' | 'DISPUTE_AUDIT' | 'ALL_BUYER_SELLER';

function getAdminHeaders(): Record<string, string> {
  let token = '';
  let syncKey = '';
  try {
    token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
  } catch {}
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = `Bearer ${token}`;
  if (syncKey) h['X-Admin-Key'] = syncKey;
  return h;
}

export const MessagesModule: React.FC<MessagesModuleProps> = ({ onShowToast, onUnreadChanged }) => {
  const { t, language } = useLanguage();
  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [totalUnread, setTotalUnread] = useState<number>(0);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<AdminMsgFilterMode>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(false);
  const [showContextPanel, setShowContextPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );

  const [oversightConfig, setOversightConfig] = useState<OversightConfigState>({
    enabled: false,
    adminPermissions: {
      canViewAllBuyerSeller: false,
      canBlockUnblock: false,
      canModerateHide: false,
    },
    updated_at: null,
    updated_by: null,
  });
  const [capabilities, setCapabilities] = useState<OversightCapabilitiesState>({
    isSuperAdminOwner: false,
    canToggleOversight: false,
    canViewAllBuyerSeller: false,
    canBlockUnblock: false,
    canModerateHide: false,
  });
  const [savingOversight, setSavingOversight] = useState<boolean>(false);
  const [showPermsPopover, setShowPermsPopover] = useState<boolean>(false);
  const permsWrapRef = useRef<HTMLDivElement>(null);

  // AI CSKH 24/7 & Copilot State
  const [aiCskhEnabled, setAiCskhEnabled] = useState<boolean>(true);
  const [aiMinConfidence, setAiMinConfidence] = useState<number>(75);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);
  const [savingAiConfig, setSavingAiConfig] = useState<boolean>(false);
  const [draftingAi, setDraftingAi] = useState<boolean>(false);
  const [externalDraft, setExternalDraft] = useState<{ nonce: number; text: string } | null>(null);
  const [showAiTraceModal, setShowAiTraceModal] = useState<boolean>(false);
  const selectedIdRef = useRef<string | null>(selectedId);
  selectedIdRef.current = selectedId;
  const aiDraftAbortRef = useRef<AbortController | null>(null);
  const aiDraftReqSeqRef = useRef<number>(0);

  useEffect(() => {
    aiDraftAbortRef.current?.abort();
    aiDraftReqSeqRef.current++;
    setDraftingAi(false);
    return () => {
      aiDraftAbortRef.current?.abort();
    };
  }, [selectedId]);

  useModalEscape(showPermsPopover, () => setShowPermsPopover(false));
  useModalEscape(
    Boolean(showContextPanel && typeof window !== 'undefined' && window.innerWidth < 1280),
    () => setShowContextPanel(false)
  );

  useEffect(() => {
    if (!showPermsPopover) return;
    const onPointerDown = (e: PointerEvent) => {
      if (permsWrapRef.current && !permsWrapRef.current.contains(e.target as Node)) {
        setShowPermsPopover(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [showPermsPopover]);

  const fetchOversightSetting = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/messages/oversight-setting', {
        method: 'GET',
        headers: getAdminHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (data.config) setOversightConfig(data.config);
        if (data.capabilities) setCapabilities(data.capabilities);
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchOversightSetting();
  }, [fetchOversightSetting]);

  const fetchAiConfig = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'GET',
        headers: getAdminHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setGeminiConfigured(Boolean(data.gemini_configured));
        if (data.config) {
          setAiCskhEnabled(Boolean(data.config.ai_cskh_enabled));
          setAiMinConfidence(Number(data.config.cskh_min_confidence ?? 75));
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchAiConfig();
  }, [fetchAiConfig]);

  const handleToggleAiCskh = async (patch: { ai_cskh_enabled?: boolean; cskh_min_confidence?: number }) => {
    if (savingAiConfig) return;
    setSavingAiConfig(true);
    try {
      const res = await fetch('/api/admin/ai/config', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify(patch),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success && data.config) {
        setAiCskhEnabled(Boolean(data.config.ai_cskh_enabled));
        setAiMinConfidence(Number(data.config.cskh_min_confidence ?? 75));
        onShowToast?.(t('aiAutomation.configSaved'), '', 'success');
      } else {
        onShowToast?.(data?.error || t('aiAutomation.configSaveError'), '', 'error');
      }
    } catch {
      onShowToast?.(t('aiAutomation.configSaveError'), '', 'error');
    } finally {
      setSavingAiConfig(false);
    }
  };

  const handleRequestAiDraft = async () => {
    if (!activeConv || draftingAi) return;
    const targetConvId = activeConv.id;
    aiDraftAbortRef.current?.abort();
    const controller = new AbortController();
    aiDraftAbortRef.current = controller;
    const reqSeq = ++aiDraftReqSeqRef.current;
    setDraftingAi(true);
    try {
      const res = await fetch(`/api/admin/messages/${encodeURIComponent(targetConvId)}/ai-draft`, {
        method: 'POST',
        headers: getAdminHeaders(),
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => null);
      // Drop late response if Admin switched to another customer conversation (prevent cross-thread PII leak)
      if (reqSeq !== aiDraftReqSeqRef.current || selectedIdRef.current !== targetConvId) return;
      if (!res.ok || !data?.success || !data.reply) {
        onShowToast?.(data?.error || t('aiAutomation.cskhDraftError'), '', 'error');
        return;
      }
      const guardFlags: string[] = Array.isArray(data.guardrail_flags) ? data.guardrail_flags : [];
      if (data.hard_blocked) {
        onShowToast?.(t('aiAutomation.draftGuardrailWarn', { flags: guardFlags.join(', ') || 'BLOCKED' }), '', 'warning');
        return;
      }
      setExternalDraft({ nonce: Date.now(), text: String(data.reply) });
      if (guardFlags.length > 0) {
        onShowToast?.(t('aiAutomation.draftGuardrailWarn', { flags: guardFlags.join(', ') }), '', 'warning');
      } else {
        onShowToast?.(
          data.gemini_configured
            ? t('aiAutomation.cskhDraftReady', { score: Number(data.confidence || 0), intent: String(data.intent || 'OTHER') })
            : t('aiAutomation.cskhDraftFallback'),
          '',
          data.gemini_configured ? 'success' : 'info'
        );
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || reqSeq !== aiDraftReqSeqRef.current || selectedIdRef.current !== targetConvId) return;
      onShowToast?.(t('aiAutomation.cskhDraftError'), '', 'error');
    } finally {
      if (reqSeq === aiDraftReqSeqRef.current) {
        setDraftingAi(false);
      }
    }
  };

  const fetchConversations = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch(
        `/api/admin/messages/conversations?filter=${encodeURIComponent(filterMode)}`,
        {
          method: 'GET',
          headers: getAdminHeaders(),
          cache: 'no-store',
        }
      );
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.conversations)) {
        setConversations(data.conversations);
        const nextTotalUnread = Number(data.total_unread || 0);
        setTotalUnread(nextTotalUnread);
        onUnreadChanged?.(nextTotalUnread);
      } else if (!res.ok && data?.error) {
        onShowToast?.(data.error, '', 'error');
      }
    } finally {
      setLoadingList(false);
    }
  }, [filterMode, onShowToast, onUnreadChanged]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  const handleUpdateOversight = async (patch: {
    enabled?: boolean;
    adminPermissions?: Partial<OversightAdminPermissions>;
  }) => {
    if (!capabilities.canToggleOversight || savingOversight) return;
    setSavingOversight(true);
    try {
      const res = await fetch('/api/admin/messages/oversight-setting', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify(patch),
      });
      const data: any = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        onShowToast?.(data?.error || t('messaging.actionFailed'), '', 'error');
        return;
      }
      if (data.config) setOversightConfig(data.config);
      if (data.capabilities) setCapabilities(data.capabilities);
      if (data.config && !data.config.enabled && filterMode === 'ALL_BUYER_SELLER') {
        setFilterMode('ALL');
        setSelectedId(null);
      } else {
        fetchConversations();
      }
      onShowToast?.(
        data.config?.enabled ? t('messaging.oversightEnabledToast') : t('messaging.oversightDisabledToast'),
        '',
        data.config?.enabled ? 'warning' : 'success'
      );
    } finally {
      setSavingOversight(false);
    }
  };

  const handleConvUpdated = useCallback((updated: ChatConversationItem) => {
    setConversations((prev) => {
      const idx = prev.findIndex((c) => c.id === updated.id);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = { ...next[idx], ...updated };
      return next;
    });
  }, []);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedId) || null,
    [conversations, selectedId]
  );

  const isBuyerSellerRoom = Boolean(
    filterMode === 'DISPUTE_AUDIT' ||
      filterMode === 'ALL_BUYER_SELLER' ||
      selectedConv?.channel_type === 'BUYER_SELLER' ||
      selectedConv?.read_only
  );

  const thread = useConversationThread({
    enabled: Boolean(selectedId),
    apiPrefix: '/api/admin/messages',
    conversationId: selectedId,
    actorRole: 'ADMIN',
    actorDisplayName: t('messaging.roles.platformSupport'),
    readOnly: isBuyerSellerRoom,
    getHeaders: getAdminHeaders,
    onConversationUpdated: handleConvUpdated,
    onAfterSendOrRead: fetchConversations,
  });

  const convContext = useConversationContext({
    enabled: Boolean(selectedId),
    apiPrefix: '/api/admin/messages',
    conversationId: selectedId,
    getHeaders: getAdminHeaders,
  });

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => {
      const text = [
        c.buyer_name,
        c.buyer_username,
        c.seller_name,
        c.seller_slug,
        c.subject,
        c.last_message_preview,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return text.includes(q);
    });
  }, [conversations, searchQuery]);

  const activeConv = useMemo(
    () => thread.conversation || selectedConv || null,
    [thread.conversation, selectedConv]
  );

  const quickReplies = useMemo(
    () => [t('messaging.quickAdmin1'), t('messaging.quickAdmin2')],
    [t]
  );

  const filterModes: AdminMsgFilterMode[] =
    oversightConfig.enabled && capabilities.canViewAllBuyerSeller
      ? ['ALL', 'BUYER_ADMIN', 'SELLER_ADMIN', 'UNREAD', 'DISPUTE_AUDIT', 'ALL_BUYER_SELLER']
      : ['ALL', 'BUYER_ADMIN', 'SELLER_ADMIN', 'UNREAD', 'DISPUTE_AUDIT'];

  const effectiveThreadReadOnly = Boolean(
    filterMode === 'DISPUTE_AUDIT' ||
      filterMode === 'ALL_BUYER_SELLER' ||
      activeConv?.channel_type === 'BUYER_SELLER' ||
      activeConv?.read_only
  );

  return (
    <div className="w-full max-w-full flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Compact KPI Header — Rule 9 Single-Screen First */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-black text-sm text-slate-900 dark:text-white truncate">
              {t('messaging.adminInboxTitle')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
              {t('messaging.adminInboxSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 text-xs font-bold">
            {t('messaging.unreadBadgeCount', { count: totalUnread })}
          </span>

          {capabilities.canToggleOversight && (
            <div ref={permsWrapRef} className="relative flex items-center gap-1.5">
              <button
                type="button"
                disabled={savingOversight}
                onClick={() => handleUpdateOversight({ enabled: !oversightConfig.enabled })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold cursor-pointer disabled:opacity-50 transition ${
                  oversightConfig.enabled
                    ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500 shadow-sm'
                    : 'bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                }`}
                title={t('messaging.oversightSecurityNote')}
              >
                <Shield className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {oversightConfig.enabled ? t('messaging.oversightBtnOn') : t('messaging.oversightBtnOff')}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowPermsPopover((v) => !v)}
                className={`p-2 rounded-xl border transition cursor-pointer ${
                  showPermsPopover
                    ? 'bg-indigo-50 dark:bg-indigo-500/20 border-indigo-300 dark:border-indigo-500/40 text-indigo-700 dark:text-indigo-300'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
                title={t('messaging.oversightAdminPermsBtn')}
                aria-label={t('messaging.oversightAdminPermsBtn')}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {showPermsPopover && (
                <div
                  role="dialog"
                  aria-label={t('messaging.oversightAdminPermsTitle')}
                  className="absolute right-0 top-full mt-2 w-80 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-3.5 z-50 space-y-2.5"
                >
                  <div className="pb-2 border-b border-slate-200 dark:border-slate-800">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span>{t('messaging.oversightAdminPermsTitle')}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {t('messaging.oversightSecurityNote')}
                    </p>
                  </div>

                  <label className="flex items-start justify-between gap-3 cursor-pointer text-xs">
                    <span className="text-slate-800 dark:text-slate-200 font-medium">
                      {t('messaging.permAdminViewAll')}
                    </span>
                    <input
                      type="checkbox"
                      disabled={savingOversight}
                      checked={oversightConfig.adminPermissions.canViewAllBuyerSeller}
                      onChange={(e) =>
                        handleUpdateOversight({
                          adminPermissions: { canViewAllBuyerSeller: e.target.checked },
                        })
                      }
                      className="mt-0.5 h-4 w-4 rounded accent-indigo-600 cursor-pointer shrink-0"
                    />
                  </label>

                  <label className="flex items-start justify-between gap-3 cursor-pointer text-xs">
                    <span className="text-slate-800 dark:text-slate-200 font-medium">
                      {t('messaging.permAdminBlockUnblock')}
                    </span>
                    <input
                      type="checkbox"
                      disabled={savingOversight}
                      checked={oversightConfig.adminPermissions.canBlockUnblock}
                      onChange={(e) =>
                        handleUpdateOversight({
                          adminPermissions: { canBlockUnblock: e.target.checked },
                        })
                      }
                      className="mt-0.5 h-4 w-4 rounded accent-indigo-600 cursor-pointer shrink-0"
                    />
                  </label>

                  <label className="flex items-start justify-between gap-3 cursor-pointer text-xs">
                    <span className="text-slate-800 dark:text-slate-200 font-medium">
                      {t('messaging.permAdminModerate')}
                    </span>
                    <input
                      type="checkbox"
                      disabled={savingOversight}
                      checked={oversightConfig.adminPermissions.canModerateHide}
                      onChange={(e) =>
                        handleUpdateOversight({
                          adminPermissions: { canModerateHide: e.target.checked },
                        })
                      }
                      className="mt-0.5 h-4 w-4 rounded accent-indigo-600 cursor-pointer shrink-0"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <ChatSettingsPopover />
          <button
            type="button"
            onClick={fetchConversations}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('messaging.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Slim AI CSKH 24/7 Control Bar — Rule 9 & Rule 12 */}
      <div className="px-3.5 py-1.5 rounded-xl bg-violet-50/80 dark:bg-violet-950/30 border border-violet-200 dark:border-violet-800/60 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0" />
          <span className="font-bold text-violet-900 dark:text-violet-200">{t('aiAutomation.cskhBarTitle')}</span>
          <span
            title={geminiConfigured ? t('aiAutomation.keyConfigured') : t('aiAutomation.keyMissingHint')}
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
              geminiConfigured
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
            }`}
          >
            {geminiConfigured ? t('aiAutomation.keyConfigured') : t('aiAutomation.keyMissing')}
          </span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={aiCskhEnabled}
              disabled={savingAiConfig || !geminiConfigured}
              onChange={(e) => handleToggleAiCskh({ ai_cskh_enabled: e.target.checked })}
              className="h-3.5 w-3.5 rounded accent-violet-600 cursor-pointer"
            />
            <span>{t('aiAutomation.cskhAutoToggle')}</span>
          </label>
          <div className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
            <span>{t('aiAutomation.cskhConfidenceLabel')}</span>
            <select
              value={aiMinConfidence}
              disabled={savingAiConfig}
              onChange={(e) => handleToggleAiCskh({ cskh_min_confidence: Number(e.target.value) })}
              className="px-1.5 py-0.5 rounded-lg border border-violet-300 dark:border-violet-700 bg-white dark:bg-slate-900 text-[11px] font-bold"
            >
              <option value={65}>65%</option>
              <option value={75}>75%</option>
              <option value={85}>85%</option>
              <option value={90}>90%</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => setShowAiTraceModal(true)}
            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-violet-100 dark:hover:bg-violet-900/40 border border-violet-300 dark:border-violet-700 text-[11px] font-bold text-violet-800 dark:text-violet-200 cursor-pointer"
          >
            {t('aiAutomation.openTraceModalBtn')}
          </button>
        </div>
      </div>

      {/* Slim Owner Oversight Active Banner */}
      {oversightConfig.enabled && capabilities.canViewAllBuyerSeller && (
        <div className="px-3.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="font-semibold truncate">{t('messaging.oversightBanner')}</span>
          </div>
          {capabilities.canToggleOversight && (
            <button
              type="button"
              disabled={savingOversight}
              onClick={() => handleUpdateOversight({ enabled: false })}
              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50 shrink-0"
            >
              {t('messaging.oversightDisableBtn')}
            </button>
          )}
        </div>
      )}

      {/* Main Split Workspace — App-Shell flex-1 min-h-0 fits 100% in 1366x768 & 1280x720 */}
      <div className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-1 min-h-0">
        {/* Left List */}
        <div
          className={`${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          } w-full md:w-[270px] lg:w-[290px] xl:w-[300px] border-r border-slate-200 dark:border-slate-800 flex-col min-h-0 shrink-0`}
        >
          <div className="p-2.5 space-y-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('messaging.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-1 text-[11px]">
              {filterModes.map((fId) => (
                <button
                  key={fId}
                  type="button"
                  onClick={() => {
                    setFilterMode(fId);
                    setSelectedId(null);
                  }}
                  className={`py-1 px-1.5 rounded-lg font-semibold cursor-pointer truncate transition ${
                    filterMode === fId
                      ? fId === 'ALL_BUYER_SELLER'
                        ? 'bg-amber-600 text-white'
                        : 'bg-indigo-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {fId === 'ALL'
                    ? t('messaging.filters.all')
                    : fId === 'BUYER_ADMIN'
                    ? t('messaging.filters.buyers')
                    : fId === 'SELLER_ADMIN'
                    ? t('messaging.filters.stores')
                    : fId === 'UNREAD'
                    ? t('messaging.filters.unread')
                    : fId === 'DISPUTE_AUDIT'
                    ? t('messaging.filters.disputeAudit')
                    : t('messaging.filters.allBuyerSeller')}
                </button>
              ))}
            </div>
          </div>

          <div
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-1.5 bg-slate-50/50 dark:bg-slate-950/35"
            style={{ scrollbarGutter: 'stable' }}
          >
            {loadingList && conversations.length === 0 ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('messaging.emptyInbox')}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = conv.id === selectedId;
                const isBuyerSellerRoomRow = conv.channel_type === 'BUYER_SELLER';
                const isSellerAdminRow = conv.channel_type === 'SELLER_ADMIN';
                const unread = isBuyerSellerRoomRow ? 0 : Number(conv.admin_unread_count || 0);
                const isLocked = conv.status === 'BLOCKED';
                const title = isBuyerSellerRoomRow
                  ? `${conv.buyer_name || t('messaging.roles.buyer')} ↔ ${conv.seller_name || t('messaging.roles.seller')}`
                  : isSellerAdminRow
                  ? conv.seller_name || conv.subject
                  : conv.buyer_name || conv.buyer_username || conv.subject;

                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(conv.id);
                      setMobileShowThread(true);
                    }}
                    className={getConversationCardClassName({
                      isSelected,
                      unread,
                      tone: isBuyerSellerRoomRow ? 'amber' : 'indigo',
                    })}
                  >
                    <div className="relative shrink-0">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs shadow-sm ${
                          isBuyerSellerRoomRow
                            ? 'bg-amber-600'
                            : isSellerAdminRow
                            ? 'bg-emerald-600'
                            : 'bg-indigo-600'
                        }`}
                      >
                        {isBuyerSellerRoomRow ? (
                          <ShieldAlert className="w-4 h-4" />
                        ) : isSellerAdminRow ? (
                          <Store className="w-4 h-4" />
                        ) : (
                          <User className="w-4 h-4" />
                        )}
                      </div>
                      {unread > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-600 ring-2 ring-white dark:ring-slate-900" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-xs truncate ${
                            unread > 0 || isSelected
                              ? 'font-black text-slate-950 dark:text-white'
                              : 'font-bold text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {title}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {conv.last_message_at
                            ? new Date(conv.last_message_at).toLocaleDateString(getStorefrontLocaleTag(language), {
                                month: '2-digit',
                                day: '2-digit',
                              })
                            : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 mt-1 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold ${
                            isBuyerSellerRoomRow
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                              : isSellerAdminRow
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                          }`}
                        >
                          {isBuyerSellerRoomRow ? (
                            <ShieldCheck className="w-2.5 h-2.5" />
                          ) : isSellerAdminRow ? (
                            <Store className="w-2.5 h-2.5" />
                          ) : (
                            <User className="w-2.5 h-2.5" />
                          )}
                          <span>
                            {isBuyerSellerRoomRow
                              ? t('messaging.channelBadges.oversight')
                              : isSellerAdminRow
                              ? t('messaging.channelBadges.sellerSupport')
                              : t('messaging.channelBadges.buyerSupport')}
                          </span>
                        </span>
                        {isSelected && (
                          <span className="px-1.5 py-0.5 rounded-md bg-indigo-500/15 dark:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 text-[9px] font-bold">
                            {t('messaging.activeSelectedTag')}
                          </span>
                        )}
                        {isLocked && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[9px] font-bold">
                            <Lock className="w-2.5 h-2.5" />
                            <span>{t('messaging.lockedShortTag')}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1 mt-1">
                        <span
                          className={`text-[11px] truncate ${
                            unread > 0
                              ? 'font-semibold text-slate-900 dark:text-white'
                              : 'text-slate-600 dark:text-slate-300/90'
                          }`}
                        >
                          {conv.last_message_preview || t('messaging.noMessagesYet')}
                        </span>
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-rose-600 text-white text-[10px] font-bold shadow-sm shrink-0">
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center Thread */}
        <div className={`${mobileShowThread ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col min-h-0`}>
          <ChatThreadPane
            conversation={activeConv}
            messages={thread.messages}
            viewerRole="ADMIN"
            loadingInitial={thread.loadingInitial}
            loadingOlder={thread.loadingOlder}
            hasMoreOlder={thread.hasMoreOlder}
            sending={thread.sending}
            readOnly={effectiveThreadReadOnly}
            readOnlyNoticeOverride={
              filterMode === 'ALL_BUYER_SELLER' ? t('messaging.readOnlyOversightNotice') : undefined
            }
            errorMsg={thread.errorMsg}
            onBackMobile={() => setMobileShowThread(false)}
            onLoadOlder={thread.loadOlderMessages}
            onRefresh={() => {
              thread.refreshMessages();
              convContext.refreshContext();
            }}
            onSendMessage={thread.sendMessage}
            onBlockConversation={
              activeConv?.channel_type !== 'BUYER_SELLER' ||
              filterMode === 'DISPUTE_AUDIT' ||
              capabilities.canBlockUnblock
                ? thread.blockThread
                : undefined
            }
            onUnblockConversation={capabilities.canBlockUnblock ? thread.unblockThread : undefined}
            onModerateMessage={capabilities.canModerateHide ? thread.moderateMessage : undefined}
            quickReplies={quickReplies}
            contextOrders={convContext.orders}
            contextProducts={convContext.products}
            contextLoading={convContext.loading}
            showContextToggle={Boolean(activeConv)}
            contextPanelOpen={showContextPanel}
            onToggleContextPanel={() => setShowContextPanel((v) => !v)}
            externalDraft={externalDraft}
            composerExtraActions={
              activeConv && !effectiveThreadReadOnly ? (
                <button
                  type="button"
                  onClick={handleRequestAiDraft}
                  disabled={draftingAi}
                  title={t('aiAutomation.cskhDraftBtn')}
                  aria-label={t('aiAutomation.cskhDraftBtn')}
                  className="inline-flex items-center gap-1 p-2 2xl:px-2.5 rounded-xl bg-violet-50 hover:bg-violet-100 dark:bg-violet-500/15 dark:hover:bg-violet-500/25 border border-violet-200 dark:border-violet-500/30 text-violet-700 dark:text-violet-300 text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0 transition"
                >
                  {draftingAi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span className="hidden 2xl:inline">{draftingAi ? t('aiAutomation.cskhDraftLoading') : t('aiAutomation.cskhDraftBtn')}</span>
                </button>
              ) : undefined
            }
          />
        </div>

        {/* Right Context Panel (Order/Product Dispute Audit & Support) */}
        {activeConv && showContextPanel && (
          <>
            <div
              className="fixed inset-0 bg-slate-950/40 z-30 xl:hidden"
              onClick={() => setShowContextPanel(false)}
            />
            <div className="fixed inset-y-0 right-0 z-40 w-[290px] max-w-[85vw] shadow-2xl xl:static xl:z-auto xl:w-[272px] 2xl:w-[296px] xl:shadow-none border-l border-slate-200 dark:border-slate-800 flex flex-col min-h-0 shrink-0 bg-white dark:bg-slate-900">
              <ConversationContextPanel
                conversation={activeConv}
                viewerRole="ADMIN"
                orders={convContext.orders}
                products={convContext.products}
                partnerTrust={convContext.partnerTrust}
                loading={convContext.loading}
                readOnly={effectiveThreadReadOnly}
                sending={thread.sending}
                onSendOrderCard={(ord) =>
                  thread.sendMessage(t('messaging.defaultOrderQuestion', { code: ord.order_code }), {
                    contextOrderId: ord.id,
                  })
                }
                onCloseMobile={() => setShowContextPanel(false)}
              />
            </div>
          </>
        )}
      </div>

      <AiTraceLogsModal
        isOpen={showAiTraceModal}
        onClose={() => setShowAiTraceModal(false)}
        defaultModule="CSKH"
        getAdminHeaders={getAdminHeaders}
      />
    </div>
  );
};

export default MessagesModule;
