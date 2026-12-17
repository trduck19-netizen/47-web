import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Headphones,
  Loader2,
  Lock,
  LogIn,
  MessageSquare,
  Search,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { sanitizeImageUrl } from '../../utils/safeImageUrl';
import {
  ChatConversationItem,
  getAuthHeadersFromStorage,
  getConversationCardClassName,
  QuickChatIntent,
  useConversationContext,
  useConversationThread,
} from '../../hooks/useAdaptiveMessaging';
import { ChatThreadPane } from './ChatThreadPane';
import { ChatSettingsPopover } from './ChatSettingsPopover';
import { ConversationContextPanel } from './ConversationContextPanel';

interface MessagesCenterViewProps {
  currentUser: any;
  onOpenAuth: () => void;
  onNavigateStore?: (slug: string) => void;
  onNavigateProduct?: (productId: string, sellerSlug?: string | null) => void;
  initialIntent?: QuickChatIntent | null;
  onClearInitialIntent?: () => void;
  onUnreadChanged?: (totalUnread: number) => void;
}

export const MessagesCenterView: React.FC<MessagesCenterViewProps> = ({
  currentUser,
  onOpenAuth,
  onNavigateStore,
  onNavigateProduct,
  initialIntent,
  onClearInitialIntent,
  onUnreadChanged,
}) => {
  const { t, language } = useLanguage();
  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [loadingList, setLoadingList] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<'all' | 'BUYER_SELLER' | 'BUYER_ADMIN' | 'unread'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(false);
  const [showContextPanel, setShowContextPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [openingSupport, setOpeningSupport] = useState<boolean>(false);
  const [intentError, setIntentError] = useState<string>('');

  const fetchConversations = useCallback(async () => {
    if (!currentUser) {
      setConversations([]);
      return;
    }
    setLoadingList(true);
    try {
      const res = await fetch('/api/messages/conversations?channel=all', {
        method: 'GET',
        headers: getAuthHeadersFromStorage(),
        cache: 'no-store',
      });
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
  }, [currentUser, onUnreadChanged]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  // Handle deep-link query params (?shop=, ?sellerId=, ?productId=, ?orderId=, ?support=admin, ?conv=)
  useEffect(() => {
    if (!currentUser) return;
    let urlIntent: QuickChatIntent | null = initialIntent || null;
    if (!urlIntent && typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const shop = sp.get('shop') || '';
      const sellerId = sp.get('sellerId') || '';
      const productId = sp.get('productId') || '';
      const orderId = sp.get('orderId') || '';
      const support = sp.get('support') || '';
      const conv = sp.get('conv') || '';
      if (shop || sellerId || support === 'admin' || conv) {
        urlIntent = {
          sellerSlug: shop || undefined,
          sellerId: sellerId || undefined,
          productId: productId || undefined,
          orderId: orderId || undefined,
          supportAdmin: support === 'admin',
          conversationId: conv || undefined,
        };
      }
    }
    if (!urlIntent) return;

    if (urlIntent.conversationId) {
      setSelectedId(urlIntent.conversationId);
      setMobileShowThread(true);
      onClearInitialIntent?.();
      return;
    }

    const openFromIntent = async () => {
      setIntentError('');
      try {
        const res = await fetch('/api/messages/conversations', {
          method: 'POST',
          headers: getAuthHeadersFromStorage(),
          body: JSON.stringify({
            mode: urlIntent?.supportAdmin ? 'ADMIN' : 'SELLER',
            seller_id: urlIntent?.sellerId,
            seller_slug: urlIntent?.sellerSlug,
            product_id: urlIntent?.productId,
            order_id: urlIntent?.orderId,
          }),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success || !data?.conversation) {
          setIntentError(data?.error || t('messaging.openFailed'));
          return;
        }
        setConversations((prev) => {
          const rest = prev.filter((c) => c.id !== data.conversation.id);
          return [data.conversation, ...rest];
        });
        setSelectedId(data.conversation.id);
        setMobileShowThread(true);
        onClearInitialIntent?.();
      } catch {
        setIntentError(t('messaging.openFailed'));
      }
    };

    openFromIntent();
  }, [currentUser, initialIntent, onClearInitialIntent, t]);

  const handleOpenSupportChat = async () => {
    if (!currentUser || openingSupport) return;
    setOpeningSupport(true);
    setIntentError('');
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
        setMobileShowThread(true);
      } else {
        setIntentError(data?.error || t('messaging.openFailed'));
      }
    } finally {
      setOpeningSupport(false);
    }
  };

  const handleConvUpdated = useCallback(
    (updated: ChatConversationItem) => {
      setConversations((prev) => {
        const next = [updated, ...prev.filter((c) => c.id !== updated.id)];
        const total = next.reduce((acc, c) => acc + Number(c.buyer_unread_count || 0), 0);
        onUnreadChanged?.(total);
        return next;
      });
    },
    [onUnreadChanged]
  );

  const thread = useConversationThread({
    enabled: Boolean(currentUser && selectedId),
    apiPrefix: '/api/messages',
    conversationId: selectedId,
    actorRole: 'BUYER',
    actorDisplayName: currentUser?.displayName || currentUser?.name || currentUser?.username || '',
    onConversationUpdated: handleConvUpdated,
    onAfterSendOrRead: fetchConversations,
  });

  const convContext = useConversationContext({
    enabled: Boolean(currentUser && selectedId),
    apiPrefix: '/api/messages',
    conversationId: selectedId,
  });

  const tabCounts = useMemo(
    () => ({
      all: conversations.length,
      BUYER_SELLER: conversations.filter((c) => c.channel_type === 'BUYER_SELLER').length,
      BUYER_ADMIN: conversations.filter((c) => c.channel_type === 'BUYER_ADMIN').length,
      unread: conversations.filter((c) => Number(c.buyer_unread_count || 0) > 0).length,
    }),
    [conversations]
  );

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (channelFilter === 'unread' && Number(c.buyer_unread_count || 0) <= 0) return false;
      if (channelFilter !== 'all' && channelFilter !== 'unread' && c.channel_type !== channelFilter) return false;
      if (!q) return true;
      const title = c.channel_type === 'BUYER_ADMIN' ? t('messaging.roles.platformSupport') : c.seller_name || c.subject || '';
      return title.toLowerCase().includes(q) || String(c.last_message_preview || '').toLowerCase().includes(q);
    });
  }, [conversations, channelFilter, searchQuery, t]);

  const activeConv = useMemo(
    () => thread.conversation || conversations.find((c) => c.id === selectedId) || null,
    [thread.conversation, conversations, selectedId]
  );

  const quickReplies = useMemo(
    () => [t('messaging.quickBuyer1'), t('messaging.quickBuyer2'), t('messaging.quickBuyer3')],
    [t]
  );

  if (!currentUser) {
    return (
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 sm:p-10 text-center shadow-sm">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-orange-100 dark:bg-orange-500/15 text-[#ee4d2d] flex items-center justify-center mb-4">
            <MessageSquare className="w-8 h-8" />
          </div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
            {t('messaging.loginRequiredTitle')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1.5 max-w-md mx-auto">
            {t('messaging.loginRequiredDesc')}
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-sm shadow-sm cursor-pointer transition"
          >
            <LogIn className="w-4 h-4" />
            <span>{t('nav.login')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col flex-1 min-h-0">
      {/* Top strip */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#ee4d2d] text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="font-black text-sm text-slate-900 dark:text-white truncate">
              {t('messaging.centerTitle')}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
              {t('messaging.centerSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ChatSettingsPopover />
          <button
            type="button"
            onClick={handleOpenSupportChat}
            disabled={openingSupport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 transition shrink-0"
          >
            {openingSupport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Headphones className="w-3.5 h-3.5" />}
            <span>{t('messaging.contactSupportBtn')}</span>
          </button>
        </div>
      </div>

      {intentError && (
        <div className="px-4 py-2 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 shrink-0">
          {intentError}
        </div>
      )}

      {/* 3-pane responsive App-Shell body */}
      <div className="flex-1 min-h-0 flex">
        {/* Left Inbox */}
        <div
          className={`${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          } w-full md:w-[270px] lg:w-[290px] xl:w-[300px] border-r border-slate-200 dark:border-slate-800 flex-col min-h-0 shrink-0 bg-white dark:bg-slate-900`}
        >
          <div className="p-2.5 space-y-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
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

            <div className="grid grid-cols-4 gap-1 text-[10px]">
              {(['all', 'BUYER_SELLER', 'BUYER_ADMIN', 'unread'] as const).map((tabId) => {
                const countVal = tabCounts[tabId];
                const isUnreadHighlight = tabId === 'unread' && countVal > 0 && channelFilter !== tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setChannelFilter(tabId)}
                    className={`py-1.5 px-1 rounded-lg font-semibold cursor-pointer transition flex items-center justify-center gap-1 min-w-0 ${
                      channelFilter === tabId
                        ? 'bg-[#ee4d2d] text-white shadow-sm'
                        : isUnreadHighlight
                        ? 'bg-orange-50 dark:bg-[#ee4d2d]/15 text-[#ee4d2d] dark:text-orange-300 border border-[#ee4d2d]/40'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span className="truncate">
                      {tabId === 'all'
                        ? t('messaging.filters.all')
                        : tabId === 'BUYER_SELLER'
                        ? t('messaging.filters.stores')
                        : tabId === 'BUYER_ADMIN'
                        ? t('messaging.filters.support')
                        : t('messaging.filters.unread')}
                    </span>
                    {countVal > 0 && (
                      <span
                        className={`px-1 rounded-full text-[9px] font-bold leading-tight shrink-0 ${
                          channelFilter === tabId
                            ? 'bg-white/25 text-white'
                            : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {countVal > 99 ? '99+' : countVal}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-1.5 bg-slate-50/50 dark:bg-slate-950/35"
            style={{ scrollbarGutter: 'stable' }}
          >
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
                    onClick={() => {
                      setSelectedId(conv.id);
                      setMobileShowThread(true);
                    }}
                    className={getConversationCardClassName({ isSelected, unread, tone: 'brand' })}
                  >
                    <div className="relative shrink-0">
                      {avatar ? (
                        <img
                          src={avatar}
                          alt={displayName}
                          className={`w-10 h-10 rounded-full object-cover border ${
                            isSelected ? 'border-[#ee4d2d]/70' : 'border-slate-200 dark:border-slate-700'
                          }`}
                        />
                      ) : (
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-sm ${
                            isAdminChannel ? 'bg-indigo-600' : 'bg-[#ee4d2d]'
                          }`}
                        >
                          {isAdminChannel ? <ShieldCheck className="w-5 h-5" /> : <Store className="w-4 h-4" />}
                        </div>
                      )}
                      {unread > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#ee4d2d] ring-2 ring-white dark:ring-slate-900" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1.5">
                        <span
                          className={`text-xs truncate ${
                            unread > 0 || isSelected
                              ? 'font-black text-slate-950 dark:text-white'
                              : 'font-bold text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {displayName}
                        </span>
                        <span className="text-[10px] text-slate-400 dark:text-slate-400 shrink-0">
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
                            isAdminChannel
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                              : 'bg-orange-100 text-[#d73211] dark:bg-orange-500/20 dark:text-orange-300'
                          }`}
                        >
                          {isAdminChannel ? <ShieldCheck className="w-2.5 h-2.5" /> : <Store className="w-2.5 h-2.5" />}
                          <span>
                            {isAdminChannel ? t('messaging.channelBadges.support') : t('messaging.channelBadges.store')}
                          </span>
                        </span>
                        {isSelected && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[#ee4d2d]/15 dark:bg-[#ee4d2d]/25 text-[#ee4d2d] dark:text-orange-300 text-[9px] font-bold">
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

                      <div className="flex items-center justify-between gap-1.5 mt-1">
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
                          <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-[#ee4d2d] text-white text-[10px] font-bold shadow-sm shrink-0">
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
            viewerRole="BUYER"
            loadingInitial={thread.loadingInitial}
            loadingOlder={thread.loadingOlder}
            hasMoreOlder={thread.hasMoreOlder}
            sending={thread.sending}
            errorMsg={thread.errorMsg}
            onBackMobile={() => setMobileShowThread(false)}
            onNavigateStore={onNavigateStore}
            onNavigateProduct={onNavigateProduct}
            onLoadOlder={thread.loadOlderMessages}
            onRefresh={() => {
              thread.refreshMessages();
              convContext.refreshContext();
            }}
            onSendMessage={thread.sendMessage}
            onBlockConversation={thread.blockThread}
            onUnblockConversation={thread.unblockThread}
            onReportConversation={thread.reportThread}
            quickReplies={quickReplies}
            contextOrders={convContext.orders}
            contextProducts={convContext.products}
            contextLoading={convContext.loading}
            showContextToggle={Boolean(activeConv)}
            contextPanelOpen={showContextPanel}
            onToggleContextPanel={() => setShowContextPanel((v) => !v)}
          />
        </div>

        {/* Right Context Panel (3rd col >= xl, slide drawer < xl) */}
        {activeConv && showContextPanel && (
          <>
            <div
              className="fixed inset-0 bg-slate-950/40 z-30 xl:hidden"
              onClick={() => setShowContextPanel(false)}
            />
            <div className="fixed inset-y-0 right-0 z-40 w-[290px] max-w-[85vw] pb-[calc(60px+env(safe-area-inset-bottom,0px))] sm:pb-0 shadow-2xl xl:static xl:z-auto xl:w-[272px] 2xl:w-[296px] xl:shadow-none border-l border-slate-200 dark:border-slate-800 flex flex-col min-h-0 shrink-0 bg-white dark:bg-slate-900">
              <ConversationContextPanel
                conversation={activeConv}
                viewerRole="BUYER"
                orders={convContext.orders}
                products={convContext.products}
                partnerTrust={convContext.partnerTrust}
                loading={convContext.loading}
                sending={thread.sending}
                onSendOrderCard={(ord) =>
                  thread.sendMessage(t('messaging.defaultOrderQuestion', { code: ord.order_code }), {
                    contextOrderId: ord.id,
                  })
                }
                onSendProductCard={(prod) =>
                  thread.sendMessage(t('messaging.defaultProductQuestion', { name: prod.name }), {
                    contextProductId: prod.id,
                  })
                }
                onNavigateStore={onNavigateStore}
                onNavigateProduct={onNavigateProduct}
                onCloseMobile={() => setShowContextPanel(false)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default MessagesCenterView;
