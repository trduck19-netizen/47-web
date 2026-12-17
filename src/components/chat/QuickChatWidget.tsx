import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  Headphones,
  Loader2,
  Lock,
  LogIn,
  Maximize2,
  MessageSquare,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { sanitizeImageUrl } from '../../utils/safeImageUrl';
import {
  ChatConversationItem,
  getAuthHeadersFromStorage,
  getConversationCardClassName,
  QuickChatIntent,
  useConversationThread,
} from '../../hooks/useAdaptiveMessaging';
import { ChatThreadPane } from './ChatThreadPane';

interface QuickChatWidgetProps {
  currentUser: any;
  unreadCount: number;
  isOpen: boolean;
  hideMobileFab?: boolean;
  pendingIntent: QuickChatIntent | null;
  onSetOpen: (open: boolean) => void;
  onClearIntent: () => void;
  onOpenAuth: () => void;
  onExpandFullPage: (conversationId?: string | null) => void;
  onNavigateStore?: (slug: string) => void;
  onNavigateProduct?: (productId: string, sellerSlug?: string | null) => void;
  onRefreshUnread: () => void;
}

export const QuickChatWidget: React.FC<QuickChatWidgetProps> = ({
  currentUser,
  unreadCount,
  isOpen,
  hideMobileFab = false,
  pendingIntent,
  onSetOpen,
  onClearIntent,
  onOpenAuth,
  onExpandFullPage,
  onNavigateStore,
  onNavigateProduct,
  onRefreshUnread,
}) => {
  const { t } = useLanguage();
  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [openingError, setOpeningError] = useState<string>('');

  const fetchList = useCallback(async () => {
    if (!currentUser || !isOpen) return;
    setLoadingList(true);
    try {
      const res = await fetch('/api/messages/conversations?limit=25', {
        method: 'GET',
        headers: getAuthHeadersFromStorage(),
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data: any = await res.json().catch(() => null);
      if (data?.success && Array.isArray(data.conversations)) {
        setConversations(data.conversations);
      }
    } finally {
      setLoadingList(false);
    }
  }, [currentUser, isOpen]);

  useEffect(() => {
    if (isOpen && currentUser) {
      fetchList();
    }
  }, [isOpen, currentUser, fetchList]);

  useEffect(() => {
    if (!isOpen || !pendingIntent || !currentUser) return;

    if (pendingIntent.conversationId) {
      setSelectedId(pendingIntent.conversationId);
      onClearIntent();
      return;
    }

    const openTarget = async () => {
      setOpeningError('');
      try {
        const res = await fetch('/api/messages/conversations', {
          method: 'POST',
          headers: getAuthHeadersFromStorage(),
          body: JSON.stringify({
            mode: pendingIntent.supportAdmin ? 'ADMIN' : 'SELLER',
            seller_id: pendingIntent.sellerId,
            seller_slug: pendingIntent.sellerSlug,
            product_id: pendingIntent.productId,
            order_id: pendingIntent.orderId,
          }),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success || !data?.conversation) {
          setOpeningError(data?.error || t('messaging.openFailed'));
          onClearIntent();
          return;
        }
        setConversations((prev) => [data.conversation, ...prev.filter((c) => c.id !== data.conversation.id)]);
        setSelectedId(data.conversation.id);
        onClearIntent();
        onRefreshUnread();
      } catch {
        setOpeningError(t('messaging.openFailed'));
        onClearIntent();
      }
    };

    openTarget();
  }, [isOpen, pendingIntent, currentUser, onClearIntent, onRefreshUnread, t]);

  const handleConvUpdated = useCallback((updated: ChatConversationItem) => {
    setConversations((prev) => [updated, ...prev.filter((c) => c.id !== updated.id)]);
  }, []);

  const thread = useConversationThread({
    enabled: Boolean(isOpen && currentUser && selectedId),
    apiPrefix: '/api/messages',
    conversationId: selectedId,
    actorRole: 'BUYER',
    actorDisplayName: currentUser?.displayName || currentUser?.name || currentUser?.username || '',
    onConversationUpdated: handleConvUpdated,
    onAfterSendOrRead: onRefreshUnread,
  });

  const activeConv = useMemo(
    () => thread.conversation || conversations.find((c) => c.id === selectedId) || null,
    [thread.conversation, conversations, selectedId]
  );

  const quickReplies = useMemo(
    () => [t('messaging.quickBuyer1'), t('messaging.quickBuyer2')],
    [t]
  );

  const handleOpenSupportQuick = async () => {
    if (!currentUser) {
      onOpenAuth();
      return;
    }
    setOpeningError('');
    try {
      const res = await fetch('/api/messages/conversations', {
        method: 'POST',
        headers: getAuthHeadersFromStorage(),
        body: JSON.stringify({ mode: 'ADMIN' }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.conversation) {
        setConversations((prev) => [data.conversation, ...prev.filter((c) => c.id !== data.conversation.id)]);
        setSelectedId(data.conversation.id);
      } else {
        setOpeningError(data?.error || t('messaging.openFailed'));
      }
    } catch {
      setOpeningError(t('messaging.openFailed'));
    }
  };

  if (!isOpen) {
    return (
      <div className={`fixed bottom-[76px] sm:bottom-4 right-3 sm:right-4 z-40 ${hideMobileFab ? 'hidden lg:block' : ''}`}>
        <button
          type="button"
          onClick={() => onSetOpen(true)}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-full bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-xs sm:text-sm shadow-lg border border-white/20 cursor-pointer transition-transform hover:scale-105"
          aria-label={t('messaging.quickChatPill')}
          title={t('messaging.quickChatPill')}
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline">{t('messaging.quickChatPill')}</span>
          {unreadCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-white text-[#ee4d2d] text-[10px] font-black leading-none">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-[76px] sm:bottom-3 right-3 z-40 w-[calc(100vw-24px)] sm:w-[370px] h-[68dvh] sm:h-[490px] max-h-[80dvh] rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col">
      {/* Compact Header when in list mode */}
      {!selectedId && (
        <div className="px-3.5 py-2.5 bg-[#ee4d2d] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span className="font-bold text-sm truncate">{t('messaging.quickChatPill')}</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-white/20 text-[10px] font-bold">
                {unreadCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onSetOpen(false);
                onExpandFullPage(selectedId);
              }}
              className="p-1.5 rounded-lg hover:bg-white/20 transition cursor-pointer"
              title={t('messaging.expandFull')}
              aria-label={t('messaging.expandFull')}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onSetOpen(false)}
              className="p-1.5 rounded-lg hover:bg-white/20 transition cursor-pointer"
              title={t('common.close')}
              aria-label={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {!currentUser ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <MessageSquare className="w-10 h-10 text-[#ee4d2d] mb-2" />
          <p className="font-bold text-sm text-slate-900 dark:text-white">{t('messaging.loginRequiredTitle')}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">{t('messaging.loginRequiredDesc')}</p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#ee4d2d] text-white text-xs font-bold cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{t('nav.login')}</span>
          </button>
        </div>
      ) : selectedId ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 hover:text-[#ee4d2d] cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>{t('messaging.backToList')}</span>
            </button>
            <button
              type="button"
              onClick={() => onSetOpen(false)}
              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <ChatThreadPane
            compact
            conversation={activeConv}
            messages={thread.messages}
            viewerRole="BUYER"
            loadingInitial={thread.loadingInitial}
            loadingOlder={thread.loadingOlder}
            hasMoreOlder={thread.hasMoreOlder}
            sending={thread.sending}
            errorMsg={thread.errorMsg || openingError}
            onExpandFull={() => {
              onSetOpen(false);
              onExpandFullPage(selectedId);
            }}
            onNavigateStore={(slug) => {
              onSetOpen(false);
              onNavigateStore?.(slug);
            }}
            onNavigateProduct={onNavigateProduct}
            onLoadOlder={thread.loadOlderMessages}
            onRefresh={thread.refreshMessages}
            onSendMessage={thread.sendMessage}
            onBlockConversation={thread.blockThread}
            onUnblockConversation={thread.unblockThread}
            onReportConversation={thread.reportThread}
            quickReplies={quickReplies}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {openingError && (
            <div className="px-3 py-1.5 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs border-b border-rose-200 dark:border-rose-800">
              {openingError}
            </div>
          )}
          <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <button
              type="button"
              onClick={handleOpenSupportQuick}
              className="w-full py-2 px-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>{t('messaging.contactSupportBtn')}</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-1.5 bg-slate-50/50 dark:bg-slate-950/35">
            {loadingList && conversations.length === 0 ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#ee4d2d]" />
              </div>
            ) : conversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('messaging.emptyInbox')}
              </div>
            ) : (
              conversations.map((conv) => {
                const isAdminChannel = conv.channel_type === 'BUYER_ADMIN';
                const displayName = isAdminChannel
                  ? t('messaging.roles.platformSupport')
                  : conv.seller_name || conv.subject || t('messaging.roles.seller');
                const avatar = !isAdminChannel ? sanitizeImageUrl(conv.seller_avatar_url || '') : '';
                const unread = Number(conv.buyer_unread_count || 0);
                const isLocked = conv.status === 'BLOCKED';
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedId(conv.id)}
                    className={getConversationCardClassName({ isSelected: false, unread, tone: 'brand' })}
                  >
                    <div className="relative shrink-0">
                      {avatar ? (
                        <img
                          src={avatar}
                          alt={displayName}
                          className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                        />
                      ) : (
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center text-white ${
                            isAdminChannel ? 'bg-indigo-600' : 'bg-[#ee4d2d]'
                          }`}
                        >
                          {isAdminChannel ? <ShieldCheck className="w-4 h-4" /> : <Store className="w-4 h-4" />}
                        </div>
                      )}
                      {unread > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#ee4d2d] ring-2 ring-white dark:ring-slate-900" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-xs truncate ${
                            unread > 0
                              ? 'font-black text-slate-950 dark:text-white'
                              : 'font-bold text-slate-900 dark:text-white'
                          }`}
                        >
                          {displayName}
                        </span>
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#ee4d2d] text-white text-[10px] font-bold shrink-0">
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-bold ${
                            isAdminChannel
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                              : 'bg-orange-100 text-[#d73211] dark:bg-orange-500/20 dark:text-orange-300'
                          }`}
                        >
                          {isAdminChannel ? t('messaging.channelBadges.support') : t('messaging.channelBadges.store')}
                        </span>
                        {isLocked && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 text-[9px] font-bold">
                            <Lock className="w-2.5 h-2.5" />
                            <span>{t('messaging.lockedShortTag')}</span>
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-[11px] truncate mt-0.5 ${
                          unread > 0
                            ? 'font-semibold text-slate-900 dark:text-white'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {conv.last_message_preview || t('messaging.noMessagesYet')}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default QuickChatWidget;
