import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Headphones,
  Loader2,
  MessageSquare,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  ChatConversationItem,
  getAuthHeadersFromStorage,
  useConversationThread,
} from '../../hooks/useAdaptiveMessaging';
import { ChatThreadPane } from '../chat/ChatThreadPane';
import type { SellerSubRole, ThemePresetPalette } from './sellerPortalTheme';

interface SellerMessagesTabProps {
  seller: any;
  subRole: SellerSubRole;
  palette?: ThemePresetPalette;
  onUnreadChanged?: (totalUnread: number) => void;
}

export const SellerMessagesTab: React.FC<SellerMessagesTabProps> = ({
  seller,
  subRole,
  onUnreadChanged,
}) => {
  const { t, language } = useLanguage();
  const isOwner = subRole === 'OWNER';

  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<'all' | 'BUYER_SELLER' | 'SELLER_ADMIN'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(false);
  const [openingAdminChat, setOpeningAdminChat] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string>('');

  const fetchConversations = useCallback(async () => {
    if (!seller?.id) return;
    setLoadingList(true);
    try {
      const res = await fetch(
        `/api/seller/messages/conversations?channel=${encodeURIComponent(isOwner ? channelFilter : 'BUYER_SELLER')}`,
        {
          method: 'GET',
          headers: getAuthHeadersFromStorage(),
          cache: 'no-store',
        }
      );
      if (!res.ok) return;
      const data: any = await res.json().catch(() => null);
      if (data?.success && Array.isArray(data.conversations)) {
        setConversations(data.conversations);
        if (typeof data.total_unread === 'number') {
          onUnreadChanged?.(data.total_unread);
        }
      }
    } finally {
      setLoadingList(false);
    }
  }, [seller?.id, isOwner, channelFilter, onUnreadChanged]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  const handleOpenAdminSupport = async () => {
    if (!isOwner || openingAdminChat) return;
    setOpeningAdminChat(true);
    setErrorBanner('');
    try {
      const res = await fetch('/api/seller/messages/conversations', {
        method: 'POST',
        headers: getAuthHeadersFromStorage(),
        body: JSON.stringify({ mode: 'ADMIN' }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.conversation) {
        setConversations((prev) => [data.conversation, ...prev.filter((c) => c.id !== data.conversation.id)]);
        setSelectedId(data.conversation.id);
        setMobileShowThread(true);
      } else {
        setErrorBanner(data?.error || t('messaging.openFailed'));
      }
    } finally {
      setOpeningAdminChat(false);
    }
  };

  const handleConvUpdated = useCallback(
    (updated: ChatConversationItem) => {
      setConversations((prev) => {
        const next = [updated, ...prev.filter((c) => c.id !== updated.id)];
        const total = next.reduce((acc, c) => acc + Number(c.seller_unread_count || 0), 0);
        onUnreadChanged?.(total);
        return next;
      });
    },
    [onUnreadChanged]
  );

  const thread = useConversationThread({
    enabled: Boolean(seller?.id && selectedId),
    apiPrefix: '/api/seller/messages',
    conversationId: selectedId,
    actorRole: 'SELLER',
    actorDisplayName: seller?.name || seller?.slug || '',
    onConversationUpdated: handleConvUpdated,
    onAfterSendOrRead: fetchConversations,
  });

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (channelFilter !== 'all' && c.channel_type !== channelFilter) return false;
      if (!q) return true;
      const title =
        c.channel_type === 'SELLER_ADMIN'
          ? t('messaging.roles.platformSupport')
          : c.buyer_name || c.buyer_username || c.subject || '';
      return title.toLowerCase().includes(q) || String(c.last_message_preview || '').toLowerCase().includes(q);
    });
  }, [conversations, channelFilter, searchQuery, t]);

  const activeConv = useMemo(
    () => thread.conversation || conversations.find((c) => c.id === selectedId) || null,
    [thread.conversation, conversations, selectedId]
  );

  const quickReplies = useMemo(
    () => [t('messaging.quickSeller1'), t('messaging.quickSeller2'), t('messaging.quickSeller3')],
    [t]
  );

  return (
    <div className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col h-[calc(100dvh-160px)] min-h-[520px] max-h-[820px]">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#ee4d2d] text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
              {t('messaging.sellerInboxTitle')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {isOwner ? t('messaging.sellerInboxSubtitleOwner') : t('messaging.sellerInboxSubtitleStaff')}
            </p>
          </div>
        </div>

        {isOwner && (
          <button
            type="button"
            onClick={handleOpenAdminSupport}
            disabled={openingAdminChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 transition shrink-0"
          >
            {openingAdminChat ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Headphones className="w-3.5 h-3.5" />}
            <span>{t('messaging.contactAdminBtn')}</span>
          </button>
        )}
      </div>

      {errorBanner && (
        <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 shrink-0">
          {errorBanner}
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        <div
          className={`${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          } w-full md:w-[300px] lg:w-[320px] border-r border-slate-200 dark:border-slate-800 flex-col min-h-0 shrink-0`}
        >
          <div className="p-3 space-y-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('messaging.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#ee4d2d]/35"
              />
            </div>

            {isOwner && (
              <div className="flex items-center gap-1.5 text-[11px]">
                {(['all', 'BUYER_SELLER', 'SELLER_ADMIN'] as const).map((tabId) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setChannelFilter(tabId)}
                    className={`flex-1 py-1 px-2 rounded-lg font-semibold cursor-pointer transition truncate ${
                      channelFilter === tabId
                        ? 'bg-[#ee4d2d] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {tabId === 'all'
                      ? t('messaging.filters.all')
                      : tabId === 'BUYER_SELLER'
                      ? t('messaging.filters.buyers')
                      : t('messaging.filters.support')}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800">
            {loadingList && conversations.length === 0 ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#ee4d2d]" />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('messaging.emptyInbox')}
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = conv.id === selectedId;
                const isAdminChannel = conv.channel_type === 'SELLER_ADMIN';
                const displayName = isAdminChannel
                  ? t('messaging.roles.platformSupport')
                  : conv.buyer_name || conv.buyer_username || conv.subject || t('messaging.roles.buyer');
                const unread = Number(conv.seller_unread_count || 0);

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
                        ? 'bg-orange-50/90 dark:bg-orange-500/10 border-l-2 border-[#ee4d2d]'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-xs shrink-0 ${isAdminChannel ? 'bg-indigo-600' : 'bg-[#ee4d2d]'}`}>
                      {isAdminChannel ? <ShieldCheck className="w-4 h-4" /> : <User className="w-4 h-4" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="font-bold text-xs text-slate-900 dark:text-white truncate">{displayName}</span>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {conv.last_message_at
                            ? new Date(conv.last_message_at).toLocaleDateString(language === 'en' ? 'en-US' : 'vi-VN', {
                                month: '2-digit',
                                day: '2-digit',
                              })
                            : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 mt-0.5">
                        <span className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                          {conv.last_message_preview || t('messaging.noMessagesYet')}
                        </span>
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-[#ee4d2d] text-white text-[10px] font-bold shrink-0">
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

        <div className={`${mobileShowThread ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 flex-col min-h-0`}>
          <ChatThreadPane
            conversation={activeConv}
            messages={thread.messages}
            viewerRole="SELLER"
            loadingInitial={thread.loadingInitial}
            loadingOlder={thread.loadingOlder}
            hasMoreOlder={thread.hasMoreOlder}
            sending={thread.sending}
            errorMsg={thread.errorMsg}
            onBackMobile={() => setMobileShowThread(false)}
            onLoadOlder={thread.loadOlderMessages}
            onRefresh={thread.refreshMessages}
            onSendMessage={thread.sendMessage}
            onBlockConversation={thread.blockThread}
            onReportConversation={thread.reportThread}
            quickReplies={quickReplies}
          />
        </div>
      </div>
    </div>
  );
};

export default SellerMessagesTab;
