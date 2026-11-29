import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCheck,
  ChevronLeft,
  Clock,
  ExternalLink,
  Flag,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Package,
  RefreshCw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Store,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { formatCore } from '../../utils/textUtils';
import { sanitizeImageUrl } from '../../utils/safeImageUrl';
import type {
  ChatConversationItem,
  ChatMessageItem,
  ClientChatActorRole,
} from '../../hooks/useAdaptiveMessaging';

export interface ChatThreadPaneProps {
  conversation: ChatConversationItem | null;
  messages: ChatMessageItem[];
  viewerRole: ClientChatActorRole;
  loadingInitial?: boolean;
  loadingOlder?: boolean;
  hasMoreOlder?: boolean;
  sending?: boolean;
  readOnly?: boolean;
  compact?: boolean;
  errorMsg?: string;
  onBackMobile?: () => void;
  onExpandFull?: () => void;
  onNavigateStore?: (slug: string) => void;
  onLoadOlder?: () => void;
  onRefresh?: () => void;
  onSendMessage: (body: string, opts?: { retryTempId?: number; clientMsgId?: string; contextProductId?: string; contextOrderId?: string }) => Promise<{ ok: boolean; error?: string }>;
  onBlockConversation?: (reason?: string) => Promise<{ ok: boolean; error?: string }>;
  onReportConversation?: (reason: string) => Promise<{ ok: boolean; error?: string }>;
  quickReplies?: string[];
}

function formatMessageTime(isoStr: string, lang: string): string {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString(lang === 'en' ? 'en-US' : 'vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const ChatThreadPane: React.FC<ChatThreadPaneProps> = ({
  conversation,
  messages,
  viewerRole,
  loadingInitial = false,
  loadingOlder = false,
  hasMoreOlder = false,
  sending = false,
  readOnly = false,
  compact = false,
  errorMsg = '',
  onBackMobile,
  onExpandFull,
  onNavigateStore,
  onLoadOlder,
  onRefresh,
  onSendMessage,
  onBlockConversation,
  onReportConversation,
  quickReplies,
}) => {
  const { t, language } = useLanguage();
  const [draft, setDraft] = useState<string>('');
  const [actionFeedback, setActionFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [showReportBox, setShowReportBox] = useState<boolean>(false);
  const [reportReason, setReportReason] = useState<string>('');
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);

  const listRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef<number>(0);

  // Reset form state khi chuyển phòng chat
  useEffect(() => {
    setDraft('');
    setShowReportBox(false);
    setReportReason('');
    setActionFeedback(null);
    prevCountRef.current = 0;
  }, [conversation?.id]);

  // Auto-scroll thông minh khi đang ở đáy hoặc lần đầu nạp phòng
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const isInitialLoad = prevCountRef.current === 0 && messages.length > 0;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 140;
    if (isInitialLoad || (messages.length > prevCountRef.current && isNearBottom)) {
      el.scrollTop = el.scrollHeight;
    }
    prevCountRef.current = messages.length;
  }, [messages.length, conversation?.id]);

  const partnerInfo = useMemo(() => {
    if (!conversation) {
      return { name: '', badge: '', avatarUrl: '', slug: '' };
    }
    if (conversation.channel_type === 'BUYER_ADMIN') {
      if (viewerRole === 'BUYER') {
        return {
          name: t('messaging.roles.platformSupport'),
          badge: t('messaging.channels.buyerAdmin'),
          avatarUrl: '',
          slug: '',
        };
      }
      return {
        name: conversation.buyer_name || conversation.buyer_username || conversation.subject || t('messaging.roles.buyer'),
        badge: t('messaging.channels.buyerAdmin'),
        avatarUrl: '',
        slug: '',
      };
    }
    if (conversation.channel_type === 'SELLER_ADMIN') {
      if (viewerRole === 'SELLER') {
        return {
          name: t('messaging.roles.platformSupport'),
          badge: t('messaging.channels.sellerAdmin'),
          avatarUrl: '',
          slug: '',
        };
      }
      return {
        name: conversation.seller_name || conversation.subject || t('messaging.roles.seller'),
        badge: t('messaging.channels.sellerAdmin'),
        avatarUrl: sanitizeImageUrl(conversation.seller_avatar_url || '') || '',
        slug: conversation.seller_slug || '',
      };
    }
    // BUYER_SELLER
    if (viewerRole === 'BUYER') {
      return {
        name: conversation.seller_name || conversation.subject || t('messaging.roles.seller'),
        badge: t('messaging.roles.seller'),
        avatarUrl: sanitizeImageUrl(conversation.seller_avatar_url || '') || '',
        slug: conversation.seller_slug || '',
      };
    }
    if (viewerRole === 'SELLER') {
      return {
        name: conversation.buyer_name || conversation.buyer_username || conversation.subject || t('messaging.roles.buyer'),
        badge: t('messaging.roles.buyer'),
        avatarUrl: '',
        slug: '',
      };
    }
    // ADMIN audit view of BUYER_SELLER
    return {
      name: `${conversation.buyer_name || t('messaging.roles.buyer')} ↔ ${conversation.seller_name || t('messaging.roles.seller')}`,
      badge: t('messaging.channels.disputeAudit'),
      avatarUrl: sanitizeImageUrl(conversation.seller_avatar_url || '') || '',
      slug: conversation.seller_slug || '',
    };
  }, [conversation, viewerRole, t]);

  const effectiveReadOnly = Boolean(readOnly || conversation?.read_only);
  const isBlocked = conversation?.status === 'BLOCKED';

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = draft.trim();
    if (!clean || sending || effectiveReadOnly || isBlocked) return;
    setDraft('');
    const res = await onSendMessage(clean);
    if (!res.ok && res.error) {
      setActionFeedback({ text: res.error, ok: false });
    }
  };

  const handleConfirmBlock = async () => {
    if (!onBlockConversation || submittingAction) return;
    setSubmittingAction(true);
    try {
      const res = await onBlockConversation();
      setActionFeedback({
        text: res.ok ? t('messaging.blockSuccess') : res.error || t('messaging.actionFailed'),
        ok: res.ok,
      });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmReport = async () => {
    if (!onReportConversation || submittingAction) return;
    const reason = reportReason.trim() || t('messaging.defaultReportReason');
    setSubmittingAction(true);
    try {
      const res = await onReportConversation(reason);
      setActionFeedback({
        text: res.ok ? t('messaging.reportSuccess') : res.error || t('messaging.actionFailed'),
        ok: res.ok,
      });
      if (res.ok) {
        setShowReportBox(false);
        setReportReason('');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  if (!conversation) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-slate-50/70 dark:bg-slate-900/40">
        <div className="w-14 h-14 rounded-2xl bg-orange-100 dark:bg-orange-500/15 text-[#ee4d2d] dark:text-orange-400 flex items-center justify-center mb-3">
          <MessageSquare className="w-7 h-7" />
        </div>
        <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
          {t('messaging.emptySelectTitle')}
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-xs">
          {t('messaging.emptySelectDesc')}
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-slate-900">
      {/* Header */}
      <div className={`${compact ? 'px-3 py-2' : 'px-4 py-3'} border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 shrink-0`}>
        <div className="flex items-center gap-2.5 min-w-0">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer shrink-0"
              aria-label={t('messaging.backToList')}
              title={t('messaging.backToList')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          {partnerInfo.avatarUrl ? (
            <img
              src={partnerInfo.avatarUrl}
              alt={partnerInfo.name}
              className={`${compact ? 'w-8 h-8' : 'w-9 h-9'} rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0`}
            />
          ) : (
            <div className={`${compact ? 'w-8 h-8 text-xs' : 'w-9 h-9 text-sm'} rounded-full bg-gradient-to-br from-[#ee4d2d] to-amber-500 text-white font-bold flex items-center justify-center shrink-0`}>
              {conversation.channel_type === 'BUYER_ADMIN' || conversation.channel_type === 'SELLER_ADMIN' ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                (partnerInfo.name || 'S').charAt(0).toUpperCase()
              )}
            </div>
          )}

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold text-sm text-slate-900 dark:text-white truncate" title={partnerInfo.name}>
                {partnerInfo.name}
              </span>
              {isBlocked && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 shrink-0">
                  <Lock className="w-2.5 h-2.5" />
                  {t('messaging.blockedBadge')}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{partnerInfo.badge}</span>
              {partnerInfo.slug && onNavigateStore && viewerRole !== 'SELLER' && (
                <button
                  type="button"
                  onClick={() => onNavigateStore(partnerInfo.slug)}
                  className="inline-flex items-center gap-0.5 text-[#ee4d2d] dark:text-orange-400 hover:underline font-medium cursor-pointer"
                >
                  <Store className="w-3 h-3" />
                  <span>{t('messaging.visitStore')}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              title={t('messaging.refresh')}
              aria-label={t('messaging.refresh')}
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          {onReportConversation && viewerRole !== 'ADMIN' && (
            <button
              type="button"
              onClick={() => setShowReportBox((v) => !v)}
              className="p-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/15 transition cursor-pointer"
              title={t('messaging.reportBtn')}
              aria-label={t('messaging.reportBtn')}
            >
              <Flag className="w-3.5 h-3.5" />
            </button>
          )}
          {onBlockConversation && !isBlocked && (
            <button
              type="button"
              onClick={handleConfirmBlock}
              disabled={submittingAction}
              className="p-1.5 rounded-lg text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition cursor-pointer disabled:opacity-50"
              title={t('messaging.blockBtn')}
              aria-label={t('messaging.blockBtn')}
            >
              <Ban className="w-3.5 h-3.5" />
            </button>
          )}
          {onExpandFull && (
            <button
              type="button"
              onClick={onExpandFull}
              className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              title={t('messaging.expandFull')}
              aria-label={t('messaging.expandFull')}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Inline report form */}
      {showReportBox && (
        <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800/60 flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder={t('messaging.reportPlaceholder')}
            maxLength={300}
            className="flex-1 min-w-0 text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
          />
          <button
            type="button"
            onClick={handleConfirmReport}
            disabled={submittingAction}
            className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
          >
            {t('messaging.submitReport')}
          </button>
          <button
            type="button"
            onClick={() => setShowReportBox(false)}
            className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Action / Error Alert */}
      {(actionFeedback || errorMsg) && (
        <div
          className={`px-3 py-1.5 text-xs flex items-center justify-between gap-2 shrink-0 ${
            actionFeedback?.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-b border-rose-200 dark:border-rose-800'
          }`}
        >
          <span className="truncate">{actionFeedback?.text || errorMsg}</span>
          {actionFeedback && (
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="shrink-0 hover:opacity-80 cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Read-only dispute banner */}
      {effectiveReadOnly && (
        <div className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/30 border-b border-indigo-200 dark:border-indigo-800 text-[11px] font-medium text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>{t('messaging.readOnlyAuditNotice')}</span>
        </div>
      )}

      {/* Messages Scroll Area */}
      <div
        ref={listRef}
        className={`flex-1 overflow-y-auto overscroll-contain ${compact ? 'p-3' : 'p-4'} space-y-2.5 bg-slate-50/80 dark:bg-slate-950/60`}
      >
        {hasMoreOlder && onLoadOlder && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={onLoadOlder}
              disabled={loadingOlder}
              className="px-3 py-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer disabled:opacity-50"
            >
              {loadingOlder ? t('messaging.loadingOlder') : t('messaging.loadOlder')}
            </button>
          </div>
        )}

        {loadingInitial && messages.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-[#ee4d2d]" />
            <span className="text-xs">{t('messaging.loadingThread')}</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            {t('messaging.noMessagesYet')}
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.message_type === 'SYSTEM') {
              return (
                <div key={msg.id} className="flex justify-center my-1">
                  <span className="px-3 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-300 text-center max-w-[90%]">
                    {msg.body}
                  </span>
                </div>
              );
            }

            const isOwn = msg.sender_role === viewerRole;
            let meta: any = null;
            if (msg.metadata_json && msg.metadata_json !== '{}') {
              try {
                meta = JSON.parse(msg.metadata_json);
              } catch {}
            }

            return (
              <div key={msg.id} className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                {!isOwn && (
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5 px-1">
                    {msg.sender_display_name}
                  </span>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs sm:text-[13px] leading-relaxed shadow-sm break-words whitespace-pre-wrap ${
                    isOwn
                      ? 'bg-[#ee4d2d] text-white rounded-br-sm'
                      : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-sm'
                  }`}
                >
                  {/* Server-verified Product Context Card */}
                  {meta?.product && (
                    <div
                      className={`mb-2 p-2 rounded-xl flex items-center gap-2.5 ${
                        isOwn
                          ? 'bg-black/15 text-white border border-white/20'
                          : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {meta.product.image_url ? (
                        <img
                          src={sanitizeImageUrl(meta.product.image_url)}
                          alt={meta.product.name}
                          className="w-10 h-10 rounded-lg object-cover shrink-0 bg-white"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-orange-100 dark:bg-orange-500/20 text-[#ee4d2d] flex items-center justify-center shrink-0">
                          <ShoppingBag className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-xs truncate">{meta.product.name}</div>
                        <div className={`text-[11px] font-bold ${isOwn ? 'text-amber-200' : 'text-[#ee4d2d] dark:text-orange-400'}`}>
                          {formatCore(Number(meta.product.price_core || 0), language)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Server-verified Order Context Card */}
                  {meta?.order && (
                    <div
                      className={`mb-2 p-2 rounded-xl flex items-center gap-2.5 ${
                        isOwn
                          ? 'bg-black/15 text-white border border-white/20'
                          : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className="w-9 h-9 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <Package className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-xs truncate">
                          {t('messaging.orderTag')} #{meta.order.order_code}
                        </div>
                        <div className="text-[11px] truncate opacity-90">{meta.order.product_name}</div>
                        <div className="text-[10px] font-bold opacity-85">
                          {formatCore(Number(meta.order.price_core || 0), language)} · {meta.order.status}
                        </div>
                      </div>
                    </div>
                  )}

                  <span>{msg.body}</span>
                </div>

                <div className="flex items-center gap-1 mt-0.5 px-1 text-[10px] text-slate-500 dark:text-slate-400">
                  <span>{formatMessageTime(msg.created_at, language)}</span>
                  {isOwn && msg._optimisticStatus === 'sending' && <Clock className="w-2.5 h-2.5 animate-pulse" />}
                  {isOwn && msg._optimisticStatus === 'failed' && (
                    <button
                      type="button"
                      onClick={() =>
                        onSendMessage(msg.body, {
                          retryTempId: msg.id,
                          clientMsgId: msg.client_msg_id || undefined,
                          contextProductId: msg._retryContext?.contextProductId,
                          contextOrderId: msg._retryContext?.contextOrderId,
                        })
                      }
                      className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                    >
                      <AlertCircle className="w-2.5 h-2.5" />
                      <span>{t('messaging.retrySend')}</span>
                    </button>
                  )}
                  {isOwn && !msg._optimisticStatus && (
                    msg.is_read_by_recipient ? (
                      <CheckCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" aria-label={t('messaging.seen')} />
                    ) : (
                      <Check className="w-3 h-3" aria-label={t('messaging.sent')} />
                    )
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Blocked Banner OR Composer */}
      {isBlocked ? (
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-rose-950/30 text-center text-xs text-rose-700 dark:text-rose-300 font-medium shrink-0">
          {t('messaging.conversationBlockedNotice')}
        </div>
      ) : effectiveReadOnly ? (
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/70 text-center text-xs text-slate-600 dark:text-slate-300 shrink-0">
          {t('messaging.readOnlyAuditNotice')}
        </div>
      ) : (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 shrink-0 space-y-2">
          {quickReplies && quickReplies.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
              {quickReplies.map((qr, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setDraft(qr)}
                  className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-orange-50 dark:hover:bg-orange-500/15 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer transition shrink-0"
                >
                  {qr}
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              rows={compact ? 1 : 2}
              maxLength={2000}
              placeholder={t('messaging.inputPlaceholder')}
              className="flex-1 min-w-0 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#ee4d2d]/40"
            />
            <button
              type="submit"
              disabled={!draft.trim() || sending}
              className="px-3.5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-semibold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition shrink-0"
              aria-label={t('messaging.sendBtn')}
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {!compact && <span className="hidden sm:inline">{t('messaging.sendBtn')}</span>}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
