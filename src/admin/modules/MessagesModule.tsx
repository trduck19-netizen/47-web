import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Store,
  User,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  ChatConversationItem,
  useConversationContext,
  useConversationThread,
} from '../../hooks/useAdaptiveMessaging';
import { ChatThreadPane } from '../../components/chat/ChatThreadPane';
import { ChatSettingsPopover } from '../../components/chat/ChatSettingsPopover';
import { ConversationContextPanel } from '../../components/chat/ConversationContextPanel';

interface MessagesModuleProps {
  onShowToast?: (type: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}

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

export const MessagesModule: React.FC<MessagesModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [totalUnread, setTotalUnread] = useState<number>(0);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'ALL' | 'BUYER_ADMIN' | 'SELLER_ADMIN' | 'UNREAD' | 'DISPUTE_AUDIT'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(false);
  const [showContextPanel, setShowContextPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );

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
        setTotalUnread(Number(data.total_unread || 0));
      } else if (!res.ok && data?.error) {
        onShowToast?.('error', data.error);
      }
    } finally {
      setLoadingList(false);
    }
  }, [filterMode, onShowToast]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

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

  const thread = useConversationThread({
    enabled: Boolean(selectedId),
    apiPrefix: '/api/admin/messages',
    conversationId: selectedId,
    actorRole: 'ADMIN',
    actorDisplayName: t('messaging.roles.platformSupport'),
    readOnly: filterMode === 'DISPUTE_AUDIT' || Boolean(selectedConv?.read_only),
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

  return (
    <div className="w-full max-w-full flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden">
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

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-xl bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 text-xs font-bold">
            {t('messaging.unreadBadgeCount', { count: totalUnread })}
          </span>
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
              {(['ALL', 'BUYER_ADMIN', 'SELLER_ADMIN', 'UNREAD', 'DISPUTE_AUDIT'] as const).map((fId) => (
                <button
                  key={fId}
                  type="button"
                  onClick={() => {
                    setFilterMode(fId);
                    setSelectedId(null);
                  }}
                  className={`py-1 px-1.5 rounded-lg font-semibold cursor-pointer truncate transition ${
                    filterMode === fId
                      ? 'bg-indigo-600 text-white'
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
                    : t('messaging.filters.disputeAudit')}
                </button>
              ))}
            </div>
          </div>

          <div
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800"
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
                const unread = Number(conv.admin_unread_count || 0);
                const title =
                  conv.channel_type === 'BUYER_SELLER'
                    ? `${conv.buyer_name || t('messaging.roles.buyer')} ↔ ${conv.seller_name || t('messaging.roles.seller')}`
                    : conv.channel_type === 'SELLER_ADMIN'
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
                    className={`w-full text-left px-3 py-2.5 flex items-center gap-2.5 cursor-pointer transition ${
                      isSelected
                        ? 'bg-indigo-50/90 dark:bg-indigo-500/15 border-l-2 border-indigo-600'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-white text-xs shrink-0 ${
                        conv.channel_type === 'BUYER_SELLER'
                          ? 'bg-amber-600'
                          : conv.channel_type === 'SELLER_ADMIN'
                          ? 'bg-emerald-600'
                          : 'bg-indigo-600'
                      }`}
                    >
                      {conv.channel_type === 'BUYER_SELLER' ? (
                        <ShieldAlert className="w-4 h-4" />
                      ) : conv.channel_type === 'SELLER_ADMIN' ? (
                        <Store className="w-4 h-4" />
                      ) : (
                        <User className="w-4 h-4" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-xs text-slate-900 dark:text-white truncate">{title}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {conv.last_message_at
                            ? new Date(conv.last_message_at).toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN', {
                                month: '2-digit',
                                day: '2-digit',
                              })
                            : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1 mt-0.5">
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                          {conv.last_message_preview || t('messaging.noMessagesYet')}
                        </span>
                        {conv.channel_type !== 'BUYER_SELLER' && unread > 0 && (
                          <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-rose-600 text-white text-[10px] font-bold shrink-0">
                            {unread}
                          </span>
                        )}
                        {conv.channel_type === 'BUYER_SELLER' && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[9px] font-bold shrink-0">
                            <ShieldCheck className="w-2.5 h-2.5 inline" />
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
            readOnly={filterMode === 'DISPUTE_AUDIT' || Boolean(activeConv?.read_only)}
            errorMsg={thread.errorMsg}
            onBackMobile={() => setMobileShowThread(false)}
            onLoadOlder={thread.loadOlderMessages}
            onRefresh={() => {
              thread.refreshMessages();
              convContext.refreshContext();
            }}
            onSendMessage={thread.sendMessage}
            onBlockConversation={thread.blockThread}
            quickReplies={quickReplies}
            contextOrders={convContext.orders}
            contextProducts={convContext.products}
            contextLoading={convContext.loading}
            showContextToggle={Boolean(activeConv)}
            contextPanelOpen={showContextPanel}
            onToggleContextPanel={() => setShowContextPanel((v) => !v)}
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
                loading={convContext.loading}
                readOnly={filterMode === 'DISPUTE_AUDIT' || Boolean(activeConv?.read_only)}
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
    </div>
  );
};

export default MessagesModule;
