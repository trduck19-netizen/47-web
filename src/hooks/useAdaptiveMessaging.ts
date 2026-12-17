import { useCallback, useEffect, useRef, useState } from 'react';
import { broadcastCrossTabEvent, subscribeCrossTabEvents } from '../utils/crossTabSync';

export type ClientChatChannelType = 'BUYER_SELLER' | 'BUYER_ADMIN' | 'SELLER_ADMIN';
export type ClientChatActorRole = 'BUYER' | 'SELLER' | 'ADMIN';
export type ClientChatMessageType = 'TEXT' | 'PRODUCT_CARD' | 'ORDER_CARD' | 'PEER_OFFER_CARD' | 'SYSTEM';

export interface ChatConversationItem {
  id: string;
  channel_type: ClientChatChannelType;
  buyer_member_id: string | null;
  seller_id: string | null;
  participant_key: string;
  subject: string;
  context_order_id: string | null;
  context_product_id: string | null;
  last_message_id: number;
  last_message_preview: string;
  last_sender_role: string;
  last_message_at: string;
  buyer_unread_count: number;
  seller_unread_count: number;
  admin_unread_count: number;
  status: string;
  created_at: string;
  updated_at: string;
  buyer_name?: string | null;
  buyer_username?: string | null;
  seller_name?: string | null;
  seller_slug?: string | null;
  seller_avatar_url?: string | null;
  blocked_by_role?: string | null;
  read_only?: boolean;
}

export interface ChatMessageItem {
  id: number;
  conversation_id: string;
  client_msg_id: string | null;
  sender_member_id: string;
  sender_role: ClientChatActorRole;
  sender_display_name: string;
  message_type: ClientChatMessageType;
  body: string;
  metadata_json: string;
  is_read_by_recipient: number;
  created_at: string;
  // Client optimistic fields
  _optimisticStatus?: 'sending' | 'failed';
  _errorText?: string;
  _retryContext?: { contextProductId?: string; contextOrderId?: string };
}

export interface QuickChatIntent {
  sellerId?: string;
  sellerSlug?: string;
  productId?: string;
  orderId?: string;
  supportAdmin?: boolean;
  conversationId?: string;
  openFullPage?: boolean;
}

export interface ConversationContextOrder {
  id: string;
  order_code: string;
  product_id: string;
  product_name: string;
  price_core: number;
  status: string;
  created_at: string;
}

export interface ConversationContextProduct {
  id: string;
  seller_slug?: string;
  name: string;
  price_core: number;
  image_url: string;
}

export interface PartnerTrustInfo {
  entityType: 'SELLER' | 'MEMBER';
  score: number;
  tier: 'DIAMOND' | 'TRUSTED' | 'STANDARD' | 'WARNING' | 'HIGH_RISK';
  completedOrders: number;
  overdueCuts: number;
}

export interface ChatNotificationSettings {
  soundEnabled: boolean;
  tabBadgeEnabled: boolean;
}

const CHAT_SETTINGS_STORAGE_KEY = 'pine_chat_settings_v1';
const CHAT_SETTINGS_EVENT = 'pine_chat_settings_changed';
let lastChimeTimestamp = 0;

export function getChatNotificationSettings(): ChatNotificationSettings {
  const defaults: ChatNotificationSettings = { soundEnabled: true, tabBadgeEnabled: true };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(CHAT_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      soundEnabled: typeof parsed?.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      tabBadgeEnabled: typeof parsed?.tabBadgeEnabled === 'boolean' ? parsed.tabBadgeEnabled : true,
    };
  } catch {
    return defaults;
  }
}

export function saveChatNotificationSettings(next: ChatNotificationSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CHAT_SETTINGS_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent<ChatNotificationSettings>(CHAT_SETTINGS_EVENT, { detail: next }));
  } catch {}
}

export function useChatNotificationSettings(): [
  ChatNotificationSettings,
  (patch: Partial<ChatNotificationSettings>) => void
] {
  const [settings, setSettings] = useState<ChatNotificationSettings>(() => getChatNotificationSettings());

  useEffect(() => {
    const syncFromStorage = () => setSettings(getChatNotificationSettings());
    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<ChatNotificationSettings>).detail;
      if (detail) setSettings(detail);
      else syncFromStorage();
    };
    window.addEventListener(CHAT_SETTINGS_EVENT, onCustom);
    window.addEventListener('storage', syncFromStorage);
    return () => {
      window.removeEventListener(CHAT_SETTINGS_EVENT, onCustom);
      window.removeEventListener('storage', syncFromStorage);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<ChatNotificationSettings>) => {
    const merged: ChatNotificationSettings = { ...getChatNotificationSettings(), ...patch };
    saveChatNotificationSettings(merged);
    setSettings(merged);
  }, []);

  return [settings, updateSettings];
}

/**
 * Plays a lightweight notification chime (0 KB asset download) via Web Audio API when new messages arrive.
 * Throttled to prevent rapid bursts within 1.8 seconds.
 */
export function playChatNotificationChime(forcePlay = false): void {
  if (typeof window === 'undefined') return;
  if (!forcePlay && !getChatNotificationSettings().soundEnabled) return;
  const now = Date.now();
  if (!forcePlay && now - lastChimeTimestamp < 1800) return;
  lastChimeTimestamp = now;

  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const startAt = ctx.currentTime;
    osc.frequency.setValueAtTime(880, startAt);
    osc.frequency.setValueAtTime(1174.66, startAt + 0.065);
    gain.gain.setValueAtTime(0.055, startAt);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.19);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + 0.2);
    osc.onended = () => {
      ctx.close().catch(() => {});
    };
  } catch {}
}

export function dispatchOpenChatIntent(intent: QuickChatIntent): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<QuickChatIntent>('pine_open_quick_chat', { detail: intent }));
}

export function getAuthHeadersFromStorage(extraHeaders?: Record<string, string>): Record<string, string> {
  let token = '';
  try {
    token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  } catch {}
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extraHeaders || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function makeClientMsgId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `cmsg_${crypto.randomUUID()}`;
  }
  return `cmsg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Single shared unread-summary polling hook (shared by Topbar badge + QuickChatWidget to prevent duplicate polling).
 * Polls only when enabled = true and the tab is visible; stops completely when the tab is hidden or user is signed out.
 */
export function useUnreadSummaryPolling(options: {
  enabled: boolean;
  apiPrefix?: string;
  intervalMs?: number;
  pausePolling?: boolean;
  getHeaders?: () => Record<string, string>;
}): {
  unreadCount: number;
  latestMessageId: number;
  refreshUnread: () => Promise<void>;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
} {
  const {
    enabled,
    apiPrefix = '/api/messages',
    intervalMs = 20000,
    pausePolling = false,
    getHeaders = getAuthHeadersFromStorage,
  } = options;

  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [latestMessageId, setLatestMessageId] = useState<number>(0);
  const getHeadersRef = useRef(getHeaders);
  getHeadersRef.current = getHeaders;
  const inflightRef = useRef<boolean>(false);
  const authHaltedRef = useRef<boolean>(false);
  const nextAllowedPollAtRef = useRef<number>(0);
  const failCountRef = useRef<number>(0);
  const hasBaselineRef = useRef<boolean>(false);
  const prevUnreadRef = useRef<number>(0);
  const prevLatestIdRef = useRef<number>(0);

  const refreshUnread = useCallback(async (forceResetAuth = false) => {
    if (forceResetAuth) {
      authHaltedRef.current = false;
      failCountRef.current = 0;
      nextAllowedPollAtRef.current = 0;
    }
    if (!enabled || inflightRef.current || authHaltedRef.current) return;
    if (Date.now() < nextAllowedPollAtRef.current) return;
    const headers = getHeadersRef.current();
    if (!headers.Authorization && !headers['X-Api-Key'] && !headers['X-Admin-Key'] && !headers['X-Store-Key']) {
      return;
    }
    inflightRef.current = true;
    try {
      const res = await fetch(`${apiPrefix}/unread-summary`, {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        // Stop polling immediately when the token expires or lacks permissions (prevents 401/403 storms on Cloudflare)
        authHaltedRef.current = true;
        setUnreadCount(0);
        return;
      }
      if (!res.ok) {
        failCountRef.current = Math.min(4, failCountRef.current + 1);
        nextAllowedPollAtRef.current = Date.now() + intervalMs * (failCountRef.current + 1);
        return;
      }
      failCountRef.current = 0;
      nextAllowedPollAtRef.current = 0;
      const data: any = await res.json().catch(() => null);
      if (data?.success) {
        const nextUnread = Number(data.total_unread || 0);
        const nextLatestId = Number(data.latest_message_id || 0);
        if (
          hasBaselineRef.current &&
          nextUnread > 0 &&
          (nextUnread > prevUnreadRef.current || nextLatestId > prevLatestIdRef.current)
        ) {
          playChatNotificationChime();
        }
        hasBaselineRef.current = true;
        prevUnreadRef.current = nextUnread;
        prevLatestIdRef.current = nextLatestId;
        setUnreadCount(nextUnread);
        setLatestMessageId(nextLatestId);
      }
    } catch {
      failCountRef.current = Math.min(4, failCountRef.current + 1);
      nextAllowedPollAtRef.current = Date.now() + intervalMs * (failCountRef.current + 1);
    } finally {
      inflightRef.current = false;
    }
  }, [enabled, apiPrefix, intervalMs]);

  useEffect(() => {
    if (!enabled) {
      authHaltedRef.current = false;
      failCountRef.current = 0;
      nextAllowedPollAtRef.current = 0;
      setUnreadCount(0);
      setLatestMessageId(0);
      return;
    }

    refreshUnread(true);

    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (pausePolling) return;
      refreshUnread(false);
    };

    const timer = window.setInterval(tick, intervalMs);
    const onWake = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      refreshUnread(false);
    };

    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    const unsubCross = subscribeCrossTabEvents((ev) => {
      if (ev.type === 'CHAT_UPDATED' || ev.type === 'AUTH_UPDATED' || ev.type === 'AUTH_LOGOUT') {
        if (ev.type === 'AUTH_LOGOUT') {
          authHaltedRef.current = true;
          setUnreadCount(0);
          setLatestMessageId(0);
          return;
        }
        if (ev.type === 'AUTH_UPDATED') {
          refreshUnread(true);
          return;
        }
        if (typeof ev.unreadCount === 'number' && ev.type === 'CHAT_UPDATED') {
          setUnreadCount(ev.unreadCount);
        } else {
          refreshUnread(false);
        }
      }
    });

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
      unsubCross();
    };
  }, [enabled, intervalMs, pausePolling, refreshUnread]);

  return { unreadCount, latestMessageId, refreshUnread, setUnreadCount };
}

/**
 * Adaptive conversation thread hook:
 * - Active room + visible tab: poll every 3.5s (?after_id=<max_id>), backing off to 8s if idle > 60s
 * - Hidden tab: pause completely (0 requests), wake and sync immediately on tab focus or CHAT_UPDATED
 */
export function useConversationThread(options: {
  enabled: boolean;
  apiPrefix: string;
  conversationId: string | null;
  actorRole: ClientChatActorRole;
  actorDisplayName?: string;
  readOnly?: boolean;
  getHeaders?: () => Record<string, string>;
  onConversationUpdated?: (conv: ChatConversationItem) => void;
  onAfterSendOrRead?: () => void;
}) {
  const {
    enabled,
    apiPrefix,
    conversationId,
    actorRole,
    actorDisplayName = '',
    readOnly = false,
    getHeaders = getAuthHeadersFromStorage,
    onConversationUpdated,
    onAfterSendOrRead,
  } = options;

  const [conversation, setConversation] = useState<ChatConversationItem | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(false);
  const [loadingOlder, setLoadingOlder] = useState<boolean>(false);
  const [hasMoreOlder, setHasMoreOlder] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const getHeadersRef = useRef(getHeaders);
  getHeadersRef.current = getHeaders;
  const onConvRef = useRef(onConversationUpdated);
  onConvRef.current = onConversationUpdated;
  const onAfterRef = useRef(onAfterSendOrRead);
  onAfterRef.current = onAfterSendOrRead;

  const messagesRef = useRef<ChatMessageItem[]>([]);
  messagesRef.current = messages;

  const lastActivityRef = useRef<number>(Date.now());
  const pollInflightRef = useRef<boolean>(false);

  const mergeServerMessages = useCallback((incoming: ChatMessageItem[], mode: 'replace' | 'append' | 'prepend') => {
    setMessages((prev) => {
      const optimisticPending = prev.filter((m) => m.id < 0 && m._optimisticStatus);
      const byServerId = new Map<number, ChatMessageItem>();
      const baseList = mode === 'replace' ? [] : prev.filter((m) => m.id > 0);
      for (const m of baseList) {
        byServerId.set(m.id, m);
      }
      for (const m of incoming) {
        byServerId.set(m.id, m);
      }
      const incomingClientIds = new Set(
        incoming.map((m) => m.client_msg_id).filter((id): id is string => Boolean(id))
      );
      const remainingOptimistic = optimisticPending.filter(
        (m) => !m.client_msg_id || !incomingClientIds.has(m.client_msg_id)
      );
      const sorted = Array.from(byServerId.values()).sort((a, b) => a.id - b.id);
      return [...sorted, ...remainingOptimistic];
    });
  }, []);

  const markRead = useCallback(async () => {
    if (!enabled || !conversationId || readOnly) return;
    try {
      const res = await fetch(`${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/read`, {
        method: 'POST',
        headers: getHeadersRef.current(),
      });
      if (!res.ok) return;
      const data: any = await res.json().catch(() => null);
      if (data?.success && data.conversation) {
        setConversation(data.conversation);
        onConvRef.current?.(data.conversation);
        broadcastCrossTabEvent('CHAT_UPDATED', { conversationId });
        onAfterRef.current?.();
      }
    } catch {}
  }, [enabled, apiPrefix, conversationId, readOnly]);

  const loadInitial = useCallback(async () => {
    if (!enabled || !conversationId) {
      setConversation(null);
      setMessages([]);
      setHasMoreOlder(false);
      return;
    }
    setLoadingInitial(true);
    setErrorMsg('');
    try {
      const res = await fetch(`${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/messages?limit=40`, {
        method: 'GET',
        headers: getHeadersRef.current(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || 'Failed to load messages');
        return;
      }
      setConversation(data.conversation || null);
      setHasMoreOlder(Boolean(data.has_more_older));
      mergeServerMessages(Array.isArray(data.messages) ? data.messages : [], 'replace');
      if (data.conversation) {
        onConvRef.current?.(data.conversation);
      }
      if (!data.read_only) {
        markRead();
      }
    } catch {
      setErrorMsg('Network error');
    } finally {
      setLoadingInitial(false);
    }
  }, [enabled, apiPrefix, conversationId, mergeServerMessages, markRead]);

  const pollDelta = useCallback(async () => {
    if (!enabled || !conversationId || pollInflightRef.current) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const maxServerId = messagesRef.current.reduce((max, m) => (m.id > max ? m.id : max), 0);
    pollInflightRef.current = true;
    try {
      const res = await fetch(
        `${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/messages?after_id=${maxServerId}&limit=50`,
        {
          method: 'GET',
          headers: getHeadersRef.current(),
          cache: 'no-store',
        }
      );
      if (!res.ok) return;
      const data: any = await res.json().catch(() => null);
      if (!data?.success) return;
      if (data.conversation) {
        setConversation(data.conversation);
        onConvRef.current?.(data.conversation);
      }
      const delta: ChatMessageItem[] = Array.isArray(data.messages) ? data.messages : [];
      if (delta.length > 0) {
        lastActivityRef.current = Date.now();
        mergeServerMessages(delta, 'append');
        const hasIncomingFromPartner = delta.some((m) => m.sender_role !== actorRole && m.message_type !== 'SYSTEM');
        if (hasIncomingFromPartner) {
          playChatNotificationChime();
        }
        if (delta.some((m) => m.sender_role !== actorRole) && !data.read_only) {
          markRead();
        }
      }
    } catch {
    } finally {
      pollInflightRef.current = false;
    }
  }, [enabled, apiPrefix, conversationId, actorRole, mergeServerMessages, markRead]);

  const loadOlderMessages = useCallback(async () => {
    if (!enabled || !conversationId || loadingOlder || !hasMoreOlder) return;
    const positiveIds = messagesRef.current.filter((m) => m.id > 0).map((m) => m.id);
    if (positiveIds.length === 0) return;
    const oldestId = Math.min(...positiveIds);
    setLoadingOlder(true);
    try {
      const res = await fetch(
        `${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/messages?before_id=${oldestId}&limit=40`,
        {
          method: 'GET',
          headers: getHeadersRef.current(),
          cache: 'no-store',
        }
      );
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setHasMoreOlder(Boolean(data.has_more_older));
        mergeServerMessages(Array.isArray(data.messages) ? data.messages : [], 'prepend');
      }
    } finally {
      setLoadingOlder(false);
    }
  }, [enabled, apiPrefix, conversationId, loadingOlder, hasMoreOlder, mergeServerMessages]);

  useEffect(() => {
    lastActivityRef.current = Date.now();
    loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (!enabled || !conversationId) return;

    let timerId: number | null = null;
    let cancelled = false;

    const scheduleNext = () => {
      if (cancelled) return;
      const idleMs = Date.now() - lastActivityRef.current;
      const delay = idleMs > 60000 ? 8000 : 3500;
      timerId = window.setTimeout(async () => {
        await pollDelta();
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    const onWake = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      lastActivityRef.current = Date.now();
      pollDelta();
    };

    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    const unsubCross = subscribeCrossTabEvents((ev) => {
      if (ev.type === 'CHAT_UPDATED' && (!ev.conversationId || ev.conversationId === conversationId)) {
        pollDelta();
      }
    });

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
      unsubCross();
    };
  }, [enabled, conversationId, pollDelta]);

  const sendMessage = useCallback(
    async (
      bodyText: string,
      opts?: { contextProductId?: string; contextOrderId?: string; retryTempId?: number; clientMsgId?: string }
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!conversationId || readOnly) return { ok: false, error: 'Read-only conversation' };
      const clean = bodyText.trim();
      if (!clean) return { ok: false, error: 'Empty message' };

      lastActivityRef.current = Date.now();
      const clientMsgId = opts?.clientMsgId || makeClientMsgId();
      const tempId = opts?.retryTempId || -Date.now();
      const nowIso = new Date().toISOString();

      const optimisticMsg: ChatMessageItem = {
        id: tempId,
        conversation_id: conversationId,
        client_msg_id: clientMsgId,
        sender_member_id: '',
        sender_role: actorRole,
        sender_display_name: actorDisplayName,
        message_type: 'TEXT',
        body: clean,
        metadata_json: '{}',
        is_read_by_recipient: 0,
        created_at: nowIso,
        _optimisticStatus: 'sending',
        _retryContext: {
          contextProductId: opts?.contextProductId,
          contextOrderId: opts?.contextOrderId,
        },
      };

      setMessages((prev) => {
        const existsIdx = prev.findIndex((m) => m.id === tempId);
        if (existsIdx >= 0) {
          const clone = [...prev];
          clone[existsIdx] = optimisticMsg;
          return clone;
        }
        return [...prev, optimisticMsg];
      });

      setSending(true);
      try {
        const res = await fetch(`${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/messages`, {
          method: 'POST',
          headers: getHeadersRef.current(),
          body: JSON.stringify({
            body: clean,
            client_msg_id: clientMsgId,
            context_product_id: opts?.contextProductId,
            context_order_id: opts?.contextOrderId,
          }),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success || !data?.message) {
          const errStr = data?.error || `HTTP ${res.status}`;
          setMessages((prev) =>
            prev.map((m) => (m.id === tempId ? { ...m, _optimisticStatus: 'failed', _errorText: errStr } : m))
          );
          if (data?.conversation) {
            setConversation(data.conversation);
            onConvRef.current?.(data.conversation);
          }
          return { ok: false, error: errStr };
        }

        setMessages((prev) => {
          const filtered = prev.filter((m) => m.id !== tempId && m.id !== data.message.id);
          return [...filtered, data.message].sort((a, b) => a.id - b.id);
        });
        if (data.conversation) {
          setConversation(data.conversation);
          onConvRef.current?.(data.conversation);
        }
        broadcastCrossTabEvent('CHAT_UPDATED', { conversationId });
        onAfterRef.current?.();
        return { ok: true };
      } catch (err: any) {
        const errStr = err?.message || 'Network error';
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...m, _optimisticStatus: 'failed', _errorText: errStr } : m))
        );
        return { ok: false, error: errStr };
      } finally {
        setSending(false);
      }
    },
    [conversationId, readOnly, apiPrefix, actorRole, actorDisplayName]
  );

  const blockThread = useCallback(
    async (reason?: string): Promise<{ ok: boolean; error?: string }> => {
      if (!conversationId) return { ok: false };
      try {
        const res = await fetch(`${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/block`, {
          method: 'POST',
          headers: getHeadersRef.current(),
          body: JSON.stringify({ reason: reason || '' }),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          return { ok: false, error: data?.error || `HTTP ${res.status}` };
        }
        if (data.conversation) {
          setConversation(data.conversation);
          onConvRef.current?.(data.conversation);
        }
        pollDelta();
        broadcastCrossTabEvent('CHAT_UPDATED', { conversationId });
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message };
      }
    },
    [conversationId, apiPrefix, pollDelta]
  );

  const reportThread = useCallback(
    async (reason: string): Promise<{ ok: boolean; error?: string }> => {
      if (!conversationId) return { ok: false };
      try {
        const res = await fetch(`${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/report`, {
          method: 'POST',
          headers: getHeadersRef.current(),
          body: JSON.stringify({ reason }),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          return { ok: false, error: data?.error || `HTTP ${res.status}` };
        }
        pollDelta();
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message };
      }
    },
    [conversationId, apiPrefix, pollDelta]
  );

  const unblockThread = useCallback(
    async (reason?: string): Promise<{ ok: boolean; error?: string }> => {
      if (!conversationId) return { ok: false };
      try {
        const res = await fetch(`${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/unblock`, {
          method: 'POST',
          headers: getHeadersRef.current(),
          body: JSON.stringify({ reason: reason || '' }),
        });
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          return { ok: false, error: data?.error || `HTTP ${res.status}` };
        }
        if (data.conversation) {
          setConversation(data.conversation);
          onConvRef.current?.(data.conversation);
        }
        pollDelta();
        broadcastCrossTabEvent('CHAT_UPDATED', { conversationId });
        onAfterRef.current?.();
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message };
      }
    },
    [conversationId, apiPrefix, pollDelta]
  );

  const moderateMessage = useCallback(
    async (messageId: number, reason?: string): Promise<{ ok: boolean; error?: string }> => {
      if (!conversationId || !messageId) return { ok: false };
      try {
        const res = await fetch(
          `${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/messages/${messageId}/moderate`,
          {
            method: 'POST',
            headers: getHeadersRef.current(),
            body: JSON.stringify({ reason: reason || '' }),
          }
        );
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          return { ok: false, error: data?.error || `HTTP ${res.status}` };
        }
        if (data.message) {
          setMessages((prev) => prev.map((m) => (m.id === messageId ? data.message : m)));
        }
        if (data.conversation) {
          setConversation(data.conversation);
          onConvRef.current?.(data.conversation);
        }
        broadcastCrossTabEvent('CHAT_UPDATED', { conversationId });
        onAfterRef.current?.();
        return { ok: true };
      } catch (err: any) {
        return { ok: false, error: err?.message };
      }
    },
    [conversationId, apiPrefix]
  );

  return {
    conversation,
    messages,
    loadingInitial,
    loadingOlder,
    hasMoreOlder,
    sending,
    errorMsg,
    sendMessage,
    loadOlderMessages,
    refreshMessages: pollDelta,
    markRead,
    blockThread,
    unblockThread,
    reportThread,
    moderateMessage,
  };
}

/**
 * Loads order & product context for a conversation room (GET .../conversations/:id/context)
 */
export function useConversationContext(options: {
  enabled: boolean;
  apiPrefix: string;
  conversationId: string | null;
  getHeaders?: () => Record<string, string>;
}) {
  const { enabled, apiPrefix, conversationId, getHeaders = getAuthHeadersFromStorage } = options;
  const [orders, setOrders] = useState<ConversationContextOrder[]>([]);
  const [products, setProducts] = useState<ConversationContextProduct[]>([]);
  const [partnerTrust, setPartnerTrust] = useState<PartnerTrustInfo | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const getHeadersRef = useRef(getHeaders);
  getHeadersRef.current = getHeaders;

  const refreshContext = useCallback(async () => {
    if (!enabled || !conversationId) {
      setOrders([]);
      setProducts([]);
      setPartnerTrust(null);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${apiPrefix}/conversations/${encodeURIComponent(conversationId)}/context`, {
        method: 'GET',
        headers: getHeadersRef.current(),
        cache: 'no-store',
      });
      if (!res.ok) {
        setOrders([]);
        setProducts([]);
        setPartnerTrust(null);
        return;
      }
      const data: any = await res.json().catch(() => null);
      if (data?.success) {
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setProducts(Array.isArray(data.products) ? data.products : []);
        setPartnerTrust(data.partner_trust || null);
      }
    } catch {
      setOrders([]);
      setProducts([]);
      setPartnerTrust(null);
    } finally {
      setLoading(false);
    }
  }, [enabled, apiPrefix, conversationId]);

  useEffect(() => {
    refreshContext();
  }, [refreshContext]);

  return { orders, products, partnerTrust, loading, refreshContext };
}

/**
 * Opens the public product detail/checkout page in a new tab (fallback for Seller/Admin portals).
 */
export function openPublicProductPage(productId: string): void {
  const cleanId = String(productId || '').trim();
  if (!cleanId || typeof window === 'undefined') return;
  const host = window.location.hostname.toLowerCase();
  const origin =
    host === 'localhost' || host === '127.0.0.1' || host.includes('universal-mall-shop.pages.dev')
      ? window.location.origin
      : 'https://universal-mall-shop.pages.dev';
  window.open(`${origin}/?product=${encodeURIComponent(cleanId)}`, '_blank', 'noopener,noreferrer');
}

/**
 * Returns distinct Light/Dark conversation card classes highlighting selected and unread rooms.
 */
export function getConversationCardClassName(opts: {
  isSelected: boolean;
  unread: number;
  tone?: 'brand' | 'indigo' | 'amber';
}): string {
  const { isSelected, unread, tone = 'brand' } = opts;
  const base =
    'w-full text-left px-3 py-2.5 rounded-xl border flex items-center gap-2.5 cursor-pointer transition-all duration-150';
  if (isSelected) {
    if (tone === 'indigo') {
      return `${base} bg-gradient-to-r from-indigo-500/15 via-indigo-500/8 to-indigo-50/70 dark:from-indigo-500/25 dark:via-indigo-500/12 dark:to-slate-800/85 border-indigo-500/60 border-l-4 border-l-indigo-600 ring-1 ring-indigo-500/35 shadow-sm`;
    }
    if (tone === 'amber') {
      return `${base} bg-gradient-to-r from-amber-500/18 via-amber-500/10 to-amber-50/70 dark:from-amber-500/25 dark:via-amber-500/12 dark:to-slate-800/85 border-amber-500/65 border-l-4 border-l-amber-500 ring-1 ring-amber-500/35 shadow-sm`;
    }
    return `${base} bg-gradient-to-r from-[#ee4d2d]/16 via-orange-500/8 to-orange-50/70 dark:from-[#ee4d2d]/24 dark:via-orange-500/12 dark:to-slate-800/85 border-[#ee4d2d]/60 border-l-4 border-l-[#ee4d2d] ring-1 ring-[#ee4d2d]/35 shadow-sm`;
  }
  if (unread > 0) {
    if (tone === 'indigo' || tone === 'amber') {
      return `${base} bg-rose-50/75 dark:bg-rose-500/10 border-rose-300/80 dark:border-rose-500/45 hover:border-rose-400 shadow-sm`;
    }
    return `${base} bg-orange-50/80 dark:bg-[#ee4d2d]/12 border-orange-300/85 dark:border-[#ee4d2d]/50 hover:border-[#ee4d2d]/80 shadow-sm`;
  }
  return `${base} bg-white dark:bg-slate-800/45 border-slate-200/85 dark:border-slate-700/70 hover:bg-slate-50 dark:hover:bg-slate-800/85 hover:border-slate-300 dark:hover:border-slate-600`;
}
