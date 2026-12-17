import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Headphones,
  Loader2,
  Lock,
  MessageSquare,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import {
  ChatConversationItem,
  getAuthHeadersFromStorage,
  getConversationCardClassName,
  useConversationContext,
  useConversationThread,
} from '../../hooks/useAdaptiveMessaging';
import { ChatThreadPane } from '../chat/ChatThreadPane';
import { ChatSettingsPopover } from '../chat/ChatSettingsPopover';
import { ConversationContextPanel } from '../chat/ConversationContextPanel';
import { useModalEscape } from '../../hooks/useModalEscape';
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
  const [channelFilter, setChannelFilter] = useState<'all' | 'BUYER_SELLER' | 'SELLER_ADMIN' | 'unread'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(false);
  const [showContextPanel, setShowContextPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [openingAdminChat, setOpeningAdminChat] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string>('');

  const getSellerHeaders = useCallback((): Record<string, string> => {
    const base = getAuthHeadersFromStorage();
    const sid =
      seller?.id ||
      (typeof window !== 'undefined' ? sessionStorage.getItem('pine_active_seller_id') || '' : '');
    if (sid) {
      return { ...base, 'X-Seller-Id': String(sid) };
    }
    return base;
  }, [seller?.id]);

  const fetchConversations = useCallback(async () => {
    if (!seller?.id) return;
    setLoadingList(true);
    try {
      const apiChannel = !isOwner ? 'BUYER_SELLER' : 'all';
      const res = await fetch(
        `/api/seller/messages/conversations?channel=${encodeURIComponent(apiChannel)}`,
        {
          method: 'GET',
          headers: getSellerHeaders(),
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
  }, [seller?.id, isOwner, onUnreadChanged, getSellerHeaders]);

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
        headers: getSellerHeaders(),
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
    getHeaders: getSellerHeaders,
    onConversationUpdated: handleConvUpdated,
    onAfterSendOrRead: fetchConversations,
  });

  const convContext = useConversationContext({
    enabled: Boolean(seller?.id && selectedId),
    apiPrefix: '/api/seller/messages',
    conversationId: selectedId,
    getHeaders: getSellerHeaders,
  });

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return conversations.filter((c) => {
      if (channelFilter === 'unread' && Number(c.seller_unread_count || 0) <= 0) return false;
      if (channelFilter !== 'all' && channelFilter !== 'unread' && c.channel_type !== channelFilter) return false;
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

  useModalEscape(Boolean(activeConv && showContextPanel), () => setShowContextPanel(false));

  const quickReplies = useMemo(
    () => [t('messaging.quickSeller1'), t('messaging.quickSeller2'), t('messaging.quickSeller3')],
    [t]
  );

  const tabCounts = useMemo(
    () => ({
      all: conversations.length,
      BUYER_SELLER: conversations.filter((c) => c.channel_type === 'BUYER_SELLER').length,
      SELLER_ADMIN: conversations.filter((c) => c.channel_type === 'SELLER_ADMIN').length,
      unread: conversations.filter((c) => Number(c.seller_unread_count || 0) > 0).length,
    }),
    [conversations]
  );

  const filterTabs = isOwner
    ? (['all', 'BUYER_SELLER', 'SELLER_ADMIN', 'unread'] as const)
    : (['all', 'unread'] as const);

  return (
    <div className="rounded-2xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col flex-1 min-h-0">
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#ee4d2d] text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-black text-sm text-slate-900 dark:text-white truncate">
              {t('messaging.sellerInboxTitle')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate hidden sm:block">
              {isOwner ? t('messaging.sellerInboxSubtitleOwner') : t('messaging.sellerInboxSubtitleStaff')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <ChatSettingsPopover />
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
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#ee4d2d]/35"
              />
            </div>

            <div className={`grid gap-1 text-[10px] ${isOwner ? 'grid-cols-4' : 'grid-cols-2'}`}>
              {filterTabs.map((tabId) => {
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
                        ? t('messaging.filters.buyers')
                        : tabId === 'SELLER_ADMIN'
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
                const isAdminChannel = conv.channel_type === 'SELLER_ADMIN';
                const displayName = isAdminChannel
                  ? t('messaging.roles.platformSupport')
                  : conv.buyer_name || cBuyerNameFallback(conv, t('messaging.roles.buyer'));
                const unread = Number(conv.seller_unread_count || 0);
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
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center text-white font-bold text-xs shadow-sm ${
                          isAdminChannel ? 'bg-indigo-600' : 'bg-[#ee4d2d]'
                        }`}
                      >
                        {isAdminChannel ? <ShieldCheck className="w-4 h-4" /> : <User className="w-4 h-4" />}
                      </div>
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
                            isAdminChannel
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                          }`}
                        >
                          {isAdminChannel ? <ShieldCheck className="w-2.5 h-2.5" /> : <User className="w-2.5 h-2.5" />}
                          <span>
                            {isAdminChannel ? t('messaging.channelBadges.support') : t('messaging.channelBadges.buyer')}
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

        {activeConv && showContextPanel && (
          <>
            <div
              className="fixed inset-0 bg-slate-950/40 z-30 xl:hidden"
              onClick={() => setShowContextPanel(false)}
            />
            <div className="fixed inset-y-0 right-0 z-40 w-[290px] max-w-[85vw] shadow-2xl xl:static xl:z-auto xl:w-[272px] 2xl:w-[296px] xl:shadow-none border-l border-slate-200 dark:border-slate-800 flex flex-col min-h-0 shrink-0 bg-white dark:bg-slate-900">
              <ConversationContextPanel
                conversation={activeConv}
                viewerRole="SELLER"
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
                onCloseMobile={() => setShowContextPanel(false)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};

function cBuyerNameFallback(conv: ChatConversationItem, roleLabel: string): string {
  return conv.buyer_name || conv.buyer_username || conv.subject || roleLabel;
}

export default SellerMessagesTab;
