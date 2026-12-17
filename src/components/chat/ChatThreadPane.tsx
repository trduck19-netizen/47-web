import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Ban,
  Check,
  CheckCheck,
  ChevronLeft,
  Clock,
  Copy,
  ExternalLink,
  EyeOff,
  Flag,
  Info,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Package,
  Paperclip,
  RefreshCw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Smile,
  Store,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { formatCore, formatCurrencyVND } from '../../utils/textUtils';
import { sanitizeImageUrl } from '../../utils/safeImageUrl';
import { PeerOfferChatCard } from '../peer-market/PeerOfferChatCard';
import {
  openPublicProductPage,
  type ChatConversationItem,
  type ChatMessageItem,
  type ClientChatActorRole,
  type ConversationContextOrder,
  type ConversationContextProduct,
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
  onNavigateProduct?: (productId: string, sellerSlug?: string | null) => void;
  onLoadOlder?: () => void;
  onRefresh?: () => void;
  onSendMessage: (
    body: string,
    opts?: { retryTempId?: number; clientMsgId?: string; contextProductId?: string; contextOrderId?: string }
  ) => Promise<{ ok: boolean; error?: string }>;
  onBlockConversation?: (reason?: string) => Promise<{ ok: boolean; error?: string }>;
  onUnblockConversation?: (reason?: string) => Promise<{ ok: boolean; error?: string }>;
  onReportConversation?: (reason: string) => Promise<{ ok: boolean; error?: string }>;
  onModerateMessage?: (messageId: number, reason?: string) => Promise<{ ok: boolean; error?: string }>;
  readOnlyNoticeOverride?: string;
  quickReplies?: string[];
  contextOrders?: ConversationContextOrder[];
  contextProducts?: ConversationContextProduct[];
  contextLoading?: boolean;
  showContextToggle?: boolean;
  contextPanelOpen?: boolean;
  onToggleContextPanel?: () => void;
  composerExtraActions?: React.ReactNode;
  externalDraft?: { nonce: number; text: string } | null;
}

const COMPACT_EMOJIS = [
  '👍', '❤️', '😄', '🙏', '✅', '🎉',
  '🔥', '✨', '📦', '💳', '💬', '🤝',
  '💯', '⭐', '👌', '😍', '😅', '🤔',
  '👏', '🚀', '💎', '⚡', '🛡️', '❓',
];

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

function getLocalDayKey(isoStr: string): string {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

function formatDateDividerLabel(isoStr: string, lang: string, todayLabel: string, yesterdayLabel: string): string {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return '';
    const now = new Date();
    const todayKey = getLocalDayKey(now.toISOString());
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    const yestKey = getLocalDayKey(yest.toISOString());
    const msgKey = getLocalDayKey(isoStr);
    if (msgKey === todayKey) return todayLabel;
    if (msgKey === yestKey) return yesterdayLabel;
    return d.toLocaleDateString(lang === 'en' ? 'en-US' : 'vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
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
  onNavigateProduct,
  onLoadOlder,
  onRefresh,
  onSendMessage,
  onBlockConversation,
  onUnblockConversation,
  onReportConversation,
  onModerateMessage,
  readOnlyNoticeOverride,
  quickReplies,
  contextOrders = [],
  contextProducts = [],
  contextLoading = false,
  showContextToggle = false,
  contextPanelOpen = false,
  onToggleContextPanel,
  composerExtraActions,
  externalDraft = null,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const formatAmount = (amount: number) =>
    platformWalletEnabled ? formatCore(amount, language) : formatCurrencyVND(amount, language);
  const [draft, setDraft] = useState<string>('');
  const [actionFeedback, setActionFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [showReportBox, setShowReportBox] = useState<boolean>(false);
  const [reportReason, setReportReason] = useState<string>('');
  const [submittingAction, setSubmittingAction] = useState<boolean>(false);
  const [openMenu, setOpenMenu] = useState<'quick' | 'attach' | 'emoji' | null>(null);
  const [attachedItem, setAttachedItem] = useState<
    | { type: 'order'; item: ConversationContextOrder }
    | { type: 'product'; item: ConversationContextProduct }
    | null
  >(null);
  const [copiedMsgId, setCopiedMsgId] = useState<number | null>(null);
  const [moderatingMsgId, setModeratingMsgId] = useState<number | null>(null);
  const [moderateReason, setModerateReason] = useState<string>('');
  const [showScrollBottom, setShowScrollBottom] = useState<boolean>(false);
  const [hasNewBelow, setHasNewBelow] = useState<boolean>(false);

  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const composerWrapRef = useRef<HTMLDivElement>(null);
  const prevCountRef = useRef<number>(0);

  const effectiveReadOnly = Boolean(readOnly || conversation?.read_only);
  const isBlocked = conversation?.status === 'BLOCKED';
  const canViewerUnblock = Boolean(
    isBlocked &&
      onUnblockConversation &&
      (viewerRole === 'ADMIN' || conversation?.blocked_by_role === viewerRole)
  );

  useEffect(() => {
    if (externalDraft && typeof externalDraft.text === 'string' && externalDraft.text.trim()) {
      setDraft(externalDraft.text);
      window.requestAnimationFrame(() => textareaRef.current?.focus({ preventScroll: true }));
    }
  }, [externalDraft?.nonce]);

  // Reset form state when switching chat threads & auto-focus on Desktop
  useEffect(() => {
    setDraft('');
    setAttachedItem(null);
    setOpenMenu(null);
    setShowReportBox(false);
    setReportReason('');
    setModeratingMsgId(null);
    setModerateReason('');
    setActionFeedback(null);
    setShowScrollBottom(false);
    setHasNewBelow(false);
    prevCountRef.current = 0;

    if (conversation?.id && !effectiveReadOnly && !isBlocked && typeof window !== 'undefined' && window.innerWidth >= 768) {
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus({ preventScroll: true });
      });
    }
  }, [conversation?.id, effectiveReadOnly, isBlocked]);

  // Close composer popover on Escape key or outside click
  useEffect(() => {
    if (!openMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (composerWrapRef.current && !composerWrapRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openMenu]);

  // Auto-resize compact textarea height (max ~92px)
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 92)}px`;
  }, [draft]);

  // Smart auto-scroll when near bottom or on initial thread load
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const isInitialLoad = prevCountRef.current === 0 && messages.length > 0;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isNearBottom = distanceFromBottom < 140;
    if (isInitialLoad || (messages.length > prevCountRef.current && isNearBottom)) {
      el.scrollTop = el.scrollHeight;
      setShowScrollBottom(false);
      setHasNewBelow(false);
    } else if (messages.length > prevCountRef.current && !isNearBottom) {
      setShowScrollBottom(true);
      setHasNewBelow(true);
    }
    prevCountRef.current = messages.length;
  }, [messages.length, conversation?.id]);

  const handleFeedScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const away = distanceFromBottom > 140;
    setShowScrollBottom(away);
    if (!away) setHasNewBelow(false);
  };

  const scrollToLatest = () => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setShowScrollBottom(false);
    setHasNewBelow(false);
  };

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
    return {
      name: `${conversation.buyer_name || t('messaging.roles.buyer')} ↔ ${conversation.seller_name || t('messaging.roles.seller')}`,
      badge: t('messaging.channels.disputeAudit'),
      avatarUrl: sanitizeImageUrl(conversation.seller_avatar_url || '') || '',
      slug: conversation.seller_slug || '',
    };
  }, [conversation, viewerRole, t]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (sending || effectiveReadOnly || isBlocked) return;
    let clean = draft.trim();
    if (!clean && attachedItem) {
      clean =
        attachedItem.type === 'order'
          ? t('messaging.defaultOrderQuestion', { code: attachedItem.item.order_code })
          : t('messaging.defaultProductQuestion', { name: attachedItem.item.name });
    }
    if (!clean) return;

    const currentAttach = attachedItem;
    setDraft('');
    setAttachedItem(null);
    setOpenMenu(null);

    const res = await onSendMessage(clean, {
      contextOrderId: currentAttach?.type === 'order' ? currentAttach.item.id : undefined,
      contextProductId: currentAttach?.type === 'product' ? currentAttach.item.id : undefined,
    });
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

  const handleConfirmUnblock = async () => {
    if (!onUnblockConversation || submittingAction) return;
    setSubmittingAction(true);
    try {
      const res = await onUnblockConversation();
      setActionFeedback({
        text: res.ok ? t('messaging.unblockSuccess') : res.error || t('messaging.actionFailed'),
        ok: res.ok,
      });
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmModerateMsg = async () => {
    if (!onModerateMessage || !moderatingMsgId || submittingAction) return;
    setSubmittingAction(true);
    try {
      const res = await onModerateMessage(moderatingMsgId, moderateReason.trim() || undefined);
      setActionFeedback({
        text: res.ok ? t('messaging.moderateSuccess') : res.error || t('messaging.actionFailed'),
        ok: res.ok,
      });
      if (res.ok) {
        setModeratingMsgId(null);
        setModerateReason('');
      }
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

  const handleCopyBody = async (msgId: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msgId);
      window.setTimeout(() => {
        setCopiedMsgId((curr) => (curr === msgId ? null : curr));
      }, 1500);
    } catch {}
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
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-white dark:bg-slate-900">
      {/* Header */}
      <div className={`${compact ? 'px-3 py-2' : 'px-3.5 py-2.5'} border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900 shrink-0`}>
        <div className="flex items-center gap-2 min-w-0">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              className="md:hidden p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer shrink-0"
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
              <span className="truncate">{partnerInfo.badge}</span>
              {partnerInfo.slug && onNavigateStore && viewerRole !== 'SELLER' && (
                <button
                  type="button"
                  onClick={() => onNavigateStore(partnerInfo.slug)}
                  className="inline-flex items-center gap-0.5 text-[#ee4d2d] dark:text-orange-400 hover:underline font-medium cursor-pointer shrink-0"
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
          {showContextToggle && onToggleContextPanel && (
            <button
              type="button"
              onClick={onToggleContextPanel}
              className={`p-1.5 rounded-lg transition cursor-pointer ${
                contextPanelOpen
                  ? 'bg-orange-50 dark:bg-orange-500/15 text-[#ee4d2d] dark:text-orange-300'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={t('messaging.contextPanelTitle')}
              aria-label={t('messaging.contextPanelTitle')}
              aria-pressed={contextPanelOpen}
            >
              <Info className="w-4 h-4" />
            </button>
          )}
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
          {canViewerUnblock && (
            <button
              type="button"
              onClick={handleConfirmUnblock}
              disabled={submittingAction}
              className="p-1.5 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 transition cursor-pointer disabled:opacity-50"
              title={t('messaging.unblockBtn')}
              aria-label={t('messaging.unblockBtn')}
            >
              <Unlock className="w-3.5 h-3.5" />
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

      {/* Read-only dispute / oversight banner */}
      {effectiveReadOnly && (
        <div className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-950/30 border-b border-indigo-200 dark:border-indigo-800 text-[11px] font-medium text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>{readOnlyNoticeOverride || t('messaging.readOnlyAuditNotice')}</span>
        </div>
      )}

      {/* Inline moderate-message confirm bar */}
      {moderatingMsgId !== null && (
        <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/30 border-b border-rose-200 dark:border-rose-800/60 flex items-center gap-2 shrink-0">
          <EyeOff className="w-3.5 h-3.5 text-rose-600 dark:text-rose-300 shrink-0" />
          <input
            type="text"
            value={moderateReason}
            onChange={(e) => setModerateReason(e.target.value)}
            placeholder={t('messaging.moderateReasonPlaceholder')}
            maxLength={300}
            className="flex-1 min-w-0 text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-rose-500"
          />
          <button
            type="button"
            onClick={handleConfirmModerateMsg}
            disabled={submittingAction}
            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 shrink-0"
          >
            {t('messaging.moderateConfirmBtn')}
          </button>
          <button
            type="button"
            onClick={() => {
              setModeratingMsgId(null);
              setModerateReason('');
            }}
            className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Messages Scroll Container with floating scroll-to-latest button */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={listRef}
          onScroll={handleFeedScroll}
          className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${compact ? 'p-3' : 'px-3.5 py-3'} bg-slate-50/80 dark:bg-slate-950/60`}
          style={{ scrollbarGutter: 'stable' }}
        >
          {hasMoreOlder && onLoadOlder && (
            <div className="flex justify-center pb-2">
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
            messages.map((msg, idx) => {
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const currDayKey = getLocalDayKey(msg.created_at);
              const prevDayKey = prevMsg ? getLocalDayKey(prevMsg.created_at) : '';
              const showDateDivider = Boolean(currDayKey && currDayKey !== prevDayKey);

              const dayDivider = showDateDivider ? (
                <div className="flex justify-center my-2.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                    {formatDateDividerLabel(
                      msg.created_at,
                      language,
                      t('messaging.today'),
                      t('messaging.yesterday')
                    )}
                  </span>
                </div>
              ) : null;

              if (msg.message_type === 'SYSTEM') {
                return (
                  <React.Fragment key={msg.id}>
                    {dayDivider}
                    <div className="flex justify-center my-2">
                      <span className="px-3 py-1 rounded-full bg-slate-200/80 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-300 text-center max-w-[90%]">
                        {msg.body}
                      </span>
                    </div>
                  </React.Fragment>
                );
              }

              const isOwn = msg.sender_role === viewerRole;
              const currTs = new Date(msg.created_at).getTime();
              const prevTs = prevMsg ? new Date(prevMsg.created_at).getTime() : 0;
              const isGroupedWithPrev = Boolean(
                prevMsg &&
                  !showDateDivider &&
                  prevMsg.message_type !== 'SYSTEM' &&
                  prevMsg.sender_role === msg.sender_role &&
                  prevMsg.sender_display_name === msg.sender_display_name &&
                  !isNaN(currTs) &&
                  !isNaN(prevTs) &&
                  Math.abs(currTs - prevTs) < 120000
              );

              let meta: any = null;
              if (msg.metadata_json && msg.metadata_json !== '{}') {
                try {
                  meta = JSON.parse(msg.metadata_json);
                } catch {}
              }
              const isModerated = Boolean(meta?.moderated);

              return (
                <React.Fragment key={msg.id}>
                  {dayDivider}
                  <div
                    className={`group flex flex-col ${isOwn ? 'items-end' : 'items-start'} ${
                      isGroupedWithPrev ? 'mt-1' : 'mt-2.5'
                    }`}
                  >
                    {!isOwn && !isGroupedWithPrev && (
                      <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5 px-1">
                        {msg.sender_display_name}
                      </span>
                    )}

                    <div
                      className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs sm:text-[13px] leading-relaxed shadow-sm break-words whitespace-pre-wrap ${
                        isModerated
                          ? 'bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 italic'
                          : isOwn
                          ? 'bg-[#ee4d2d] text-white rounded-br-sm'
                          : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-bl-sm'
                      }`}
                    >
                      {/* Server-verified Product Context Card (clickable -> jump straight to product purchase modal/page) */}
                      {meta?.product && (
                        <button
                          type="button"
                          onClick={() => {
                            const targetId = String(meta.product.id || '').trim();
                            if (!targetId) return;
                            if (onNavigateProduct) {
                              onNavigateProduct(targetId, meta.product.seller_slug || conversation?.seller_slug);
                            } else {
                              openPublicProductPage(targetId);
                            }
                          }}
                          title={t('messaging.openProductTabHint')}
                          className={`group/prod w-full text-left whitespace-normal mb-2 p-2 rounded-xl flex items-center gap-2.5 cursor-pointer transition ${
                            isOwn
                              ? 'bg-black/20 hover:bg-black/30 text-white border border-white/25'
                              : 'bg-slate-50 hover:bg-orange-50/70 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 hover:border-[#ee4d2d]/50 dark:border-slate-700'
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
                            <div className="font-semibold text-xs truncate group-hover/prod:underline">
                              {meta.product.name}
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <span
                                className={`text-[11px] font-bold ${
                                  isOwn ? 'text-amber-200' : 'text-[#ee4d2d] dark:text-orange-400'
                                }`}
                              >
                                {formatAmount(Number(meta.product.price_core || 0))}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 transition ${
                                  isOwn
                                    ? 'bg-white/20 text-white group-hover/prod:bg-white/30'
                                    : 'bg-[#ee4d2d]/10 text-[#ee4d2d] dark:bg-[#ee4d2d]/20 dark:text-orange-300 group-hover/prod:bg-[#ee4d2d] group-hover/prod:text-white'
                                }`}
                              >
                                <span>{t('messaging.viewAndBuyCard')}</span>
                                <ExternalLink className="w-2.5 h-2.5" />
                              </span>
                            </div>
                          </div>
                        </button>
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
                              {formatAmount(Number(meta.order.price_core || 0))} · {meta.order.status}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Server-verified Peer Direct Offer / Trade Card (0 VND Platform Fee) */}
                      {meta?.peer_offer && (
                        <PeerOfferChatCard
                          meta={meta.peer_offer}
                          isOwn={isOwn}
                          currentMemberId={
                            viewerRole === 'ADMIN'
                              ? undefined
                              : isOwn
                                ? msg.sender_member_id
                                : String(meta.peer_offer.sender_member_id) === String(msg.sender_member_id)
                                  ? meta.peer_offer.recipient_member_id
                                  : meta.peer_offer.sender_member_id
                          }
                        />
                      )}

                      <span>{isModerated ? t('messaging.moderatedBodyLabel') : msg.body}</span>
                    </div>

                    <div className="flex items-center gap-1.5 mt-0.5 px-1 text-[10px] text-slate-500 dark:text-slate-400">
                      <span>{formatMessageTime(msg.created_at, language)}</span>

                      {!isModerated && (
                        <button
                          type="button"
                          onClick={() => handleCopyBody(msg.id, msg.body)}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 inline-flex items-center gap-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer transition"
                          title={copiedMsgId === msg.id ? t('messaging.copiedMessage') : t('messaging.copyMessage')}
                          aria-label={t('messaging.copyMessage')}
                        >
                          {copiedMsgId === msg.id ? (
                            <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-2.5 h-2.5" />
                          )}
                        </button>
                      )}

                      {viewerRole === 'ADMIN' && onModerateMessage && !isModerated && (
                        <button
                          type="button"
                          onClick={() => {
                            setModeratingMsgId(msg.id);
                            setModerateReason('');
                          }}
                          className="opacity-50 group-hover:opacity-100 focus:opacity-100 inline-flex items-center gap-0.5 text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer transition"
                          title={t('messaging.moderateHideBtn')}
                          aria-label={t('messaging.moderateHideBtn')}
                        >
                          <EyeOff className="w-2.5 h-2.5" />
                        </button>
                      )}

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
                </React.Fragment>
              );
            })
          )}
        </div>

        {/* Floating Scroll to Bottom Pill */}
        {showScrollBottom && (
          <button
            type="button"
            onClick={scrollToLatest}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-slate-900/90 dark:bg-slate-800 text-white border border-white/15 shadow-lg text-[11px] font-bold cursor-pointer hover:bg-slate-800 dark:hover:bg-slate-700 transition"
          >
            <ArrowDown className="w-3 h-3 text-amber-300" />
            <span>{hasNewBelow ? t('messaging.newMessagesBelow') : t('messaging.scrollToLatest')}</span>
          </button>
        )}
      </div>

      {/* Blocked Banner OR Slim Composer */}
      {isBlocked ? (
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-center gap-3 flex-wrap text-xs text-rose-700 dark:text-rose-300 font-medium shrink-0">
          <span>
            {conversation?.blocked_by_role === 'ADMIN' && viewerRole !== 'ADMIN'
              ? t('messaging.blockedByAdminNotice')
              : conversation?.blocked_by_role && conversation.blocked_by_role !== viewerRole && viewerRole !== 'ADMIN'
                ? t('messaging.blockedByPartnerNotice')
                : t('messaging.conversationBlockedNotice')}
          </span>
          {canViewerUnblock && (
            <button
              type="button"
              onClick={handleConfirmUnblock}
              disabled={submittingAction}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50 transition shrink-0"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>{t('messaging.unblockBtn')}</span>
            </button>
          )}
        </div>
      ) : effectiveReadOnly ? (
        <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800/70 text-center text-xs text-slate-600 dark:text-slate-300 shrink-0">
          {readOnlyNoticeOverride || t('messaging.readOnlyAuditNotice')}
        </div>
      ) : (
        <div ref={composerWrapRef} className="relative border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2 shrink-0">
          {/* Popover: ⚡ Quick Replies */}
          {openMenu === 'quick' && quickReplies && quickReplies.length > 0 && (
            <div
              role="menu"
              className="absolute left-3 right-3 sm:right-auto sm:w-80 bottom-full mb-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-2 z-30 space-y-1"
            >
              <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {t('messaging.quickRepliesBtn')}
              </div>
              {quickReplies.map((qr, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setDraft(qr);
                    setOpenMenu(null);
                    window.requestAnimationFrame(() => textareaRef.current?.focus());
                  }}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-orange-50 dark:hover:bg-orange-500/15 text-xs text-slate-800 dark:text-slate-200 cursor-pointer transition"
                >
                  {qr}
                </button>
              ))}
            </div>
          )}

          {/* Popover: + Attach Order / Product */}
          {openMenu === 'attach' && (
            <div
              role="menu"
              className="absolute left-3 right-3 sm:right-auto sm:w-80 bottom-full mb-2 max-h-72 overflow-y-auto overscroll-contain rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-2.5 z-30 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                  {t('messaging.attachCardBtn')}
                </span>
                {contextLoading && <Loader2 className="w-3 h-3 animate-spin text-slate-400" />}
              </div>

              {contextOrders.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 px-1">
                    {t('messaging.attachOrdersTitle')}
                  </div>
                  {contextOrders.map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => {
                        setAttachedItem({ type: 'order', item: ord });
                        setOpenMenu(null);
                        window.requestAnimationFrame(() => textareaRef.current?.focus());
                      }}
                      className="w-full text-left px-2 py-1.5 rounded-xl hover:bg-emerald-50 dark:hover:bg-emerald-500/10 border border-transparent hover:border-emerald-200 dark:hover:border-emerald-800 flex items-center gap-2 cursor-pointer transition"
                    >
                      <Package className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          #{ord.order_code} · {ord.status}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {ord.product_name}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {contextProducts.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 px-1">
                    {t('messaging.attachProductsTitle')}
                  </div>
                  {contextProducts.map((prod) => (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => {
                        setAttachedItem({ type: 'product', item: prod });
                        setOpenMenu(null);
                        window.requestAnimationFrame(() => textareaRef.current?.focus());
                      }}
                      className="w-full text-left px-2 py-1.5 rounded-xl hover:bg-orange-50 dark:hover:bg-orange-500/10 border border-transparent hover:border-orange-200 dark:hover:border-orange-800 flex items-center gap-2 cursor-pointer transition"
                    >
                      <ShoppingBag className="w-4 h-4 text-[#ee4d2d] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {prod.name}
                        </div>
                        <div className="text-[11px] font-bold text-[#ee4d2d] dark:text-orange-400">
                          {formatAmount(Number(prod.price_core || 0))}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {!contextLoading && contextOrders.length === 0 && contextProducts.length === 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-3">
                  {t('messaging.noContextItems')}
                </p>
              )}
            </div>
          )}

          {/* Popover: 😊 Compact Emoji Grid */}
          {openMenu === 'emoji' && (
            <div
              role="menu"
              className="absolute left-3 bottom-full mb-2 w-64 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-2.5 z-30"
            >
              <div className="grid grid-cols-6 gap-1">
                {COMPACT_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => `${prev}${em}`);
                      setOpenMenu(null);
                      window.requestAnimationFrame(() => textareaRef.current?.focus());
                    }}
                    className="h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-base flex items-center justify-center cursor-pointer transition"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Attached Order / Product Draft Chip */}
          {attachedItem && (
            <div className="mb-1.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/30 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {attachedItem.type === 'order' ? (
                  <Package className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <ShoppingBag className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" />
                )}
                <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                  {attachedItem.type === 'order'
                    ? `${t('messaging.orderTag')} #${attachedItem.item.order_code} · ${attachedItem.item.product_name}`
                    : `${attachedItem.item.name} · ${formatAmount(Number(attachedItem.item.price_core || 0))}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachedItem(null)}
                className="p-0.5 text-slate-500 hover:text-rose-600 cursor-pointer shrink-0"
                aria-label={t('common.close')}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-end gap-1.5">
            {!compact && (
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'attach' ? null : 'attach'))}
                className={`p-2 rounded-xl border transition cursor-pointer shrink-0 ${
                  openMenu === 'attach' || attachedItem
                    ? 'bg-orange-50 dark:bg-orange-500/15 border-orange-300 dark:border-orange-500/40 text-[#ee4d2d] dark:text-orange-300'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
                title={t('messaging.attachCardBtn')}
                aria-label={t('messaging.attachCardBtn')}
              >
                <Paperclip className="w-4 h-4" />
              </button>
            )}

            {quickReplies && quickReplies.length > 0 && (
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'quick' ? null : 'quick'))}
                className={`p-2 rounded-xl border transition cursor-pointer shrink-0 ${
                  openMenu === 'quick'
                    ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-300 dark:border-amber-500/40 text-amber-600 dark:text-amber-300'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
                title={t('messaging.quickRepliesBtn')}
                aria-label={t('messaging.quickRepliesBtn')}
              >
                <Zap className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'emoji' ? null : 'emoji'))}
              className={`p-2 rounded-xl border transition cursor-pointer shrink-0 ${
                openMenu === 'emoji'
                  ? 'bg-orange-50 dark:bg-orange-500/15 border-orange-300 dark:border-orange-500/40 text-[#ee4d2d] dark:text-orange-300'
                  : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
              }`}
              title={t('messaging.emojiBtn')}
              aria-label={t('messaging.emojiBtn')}
            >
              <Smile className="w-4 h-4" />
            </button>

            {composerExtraActions}

            <div className="flex-1 min-w-0 relative">
              <textarea
                ref={textareaRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder={t('messaging.inputPlaceholder')}
                className="w-full resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#ee4d2d]/40 leading-snug max-h-[92px] overflow-y-auto"
              />
              {draft.length > 1400 && (
                <span className="absolute right-2 bottom-1 text-[10px] font-medium text-slate-400 pointer-events-none">
                  {draft.length}/2000
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={(!draft.trim() && !attachedItem) || sending}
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
