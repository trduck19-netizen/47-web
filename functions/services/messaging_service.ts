/**
 * Platform Messaging Service (Option A — D1 SQLite + Smart Polling + Cross-Tab Sync)
 * Manages 3 conversation channels:
 *  - BUYER_SELLER: Customer <-> Shop
 *  - BUYER_ADMIN:  Customer <-> Platform Support (Admin)
 *  - SELLER_ADMIN: Shop     <-> Platform Admin
 */

import { ensureSchemaUpgrades, getSettingD1, setSettingD1 } from './d1_service';
import {
  applyTrustScoreChange,
  CHAT_BLOCK_COOLDOWN_DAYS,
  getPartnerTrustSummary,
  logTrustHookFailure,
  type PartnerTrustSummary,
} from './trust_service';

export type ChatChannelType = 'BUYER_SELLER' | 'BUYER_ADMIN' | 'SELLER_ADMIN';
export type ChatActorRole = 'BUYER' | 'SELLER' | 'ADMIN';
export type ChatMessageType = 'TEXT' | 'PRODUCT_CARD' | 'ORDER_CARD' | 'PEER_OFFER_CARD' | 'SYSTEM';
export type ChatUnreadColumn = 'buyer_unread_count' | 'seller_unread_count' | 'admin_unread_count';

export const MESSAGING_OVERSIGHT_SETTING_KEY = 'wcg_messaging_owner_oversight_v1';
export const MODERATED_MESSAGE_PLACEHOLDER = '[Message hidden by Administrator for violating platform policies]';

export interface MessagingAdminPermissions {
  canViewAllBuyerSeller: boolean;
  canBlockUnblock: boolean;
  canModerateHide: boolean;
}

export interface MessagingOversightConfig {
  enabled: boolean;
  adminPermissions: MessagingAdminPermissions;
  updated_at: string | null;
  updated_by: string | null;
}

export interface MessagingAdminCapabilities {
  isSuperAdminOwner: boolean;
  canToggleOversight: boolean;
  canViewAllBuyerSeller: boolean;
  canBlockUnblock: boolean;
  canModerateHide: boolean;
}

const DEFAULT_OVERSIGHT_CONFIG: MessagingOversightConfig = {
  enabled: false,
  adminPermissions: {
    canViewAllBuyerSeller: false,
    canBlockUnblock: false,
    canModerateHide: false,
  },
  updated_at: null,
  updated_by: null,
};

export const MAX_CHAT_BODY_LENGTH = 2000;
export const MAX_PREVIEW_LENGTH = 120;
export const MAX_NEW_ROOMS_PER_HOUR = 10;
export const MAX_MESSAGES_PER_MINUTE = 20;

export const MESSAGING_NO_STORE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-Admin-Key, X-Sync-Key, X-Api-Key',
};

export interface ChatConversationRow {
  id: string;
  channel_type: ChatChannelType;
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
  // Optional enriched fields from joins
  buyer_name?: string | null;
  buyer_username?: string | null;
  seller_name?: string | null;
  seller_slug?: string | null;
  seller_avatar_url?: string | null;
  blocked_by_role?: string | null;
  has_report_flag?: boolean;
  read_only?: boolean;
}

export interface ChatMessageRow {
  id: number;
  conversation_id: string;
  client_msg_id: string | null;
  sender_member_id: string;
  sender_role: ChatActorRole;
  sender_display_name: string;
  message_type: ChatMessageType;
  body: string;
  metadata_json: string;
  is_read_by_recipient: number;
  created_at: string;
}

export interface ServiceOutcome<T = any> {
  ok: boolean;
  status: number;
  error?: string;
  error_code?: string;
  retry_after?: number;
  data?: T;
}

let readyDatabases = new WeakSet<object>();
let inflightReadyMap = new WeakMap<object, Promise<void>>();

export function resetMessagingSchemaReadyForTests(): void {
  readyDatabases = new WeakSet<object>();
  inflightReadyMap = new WeakMap<object, Promise<void>>();
}

/**
 * Fast-path check verifying chat_conversations exists in D1/SQLite before serving API.
 * Runs ensureSchemaUpgrades(db) once via single-flight if cold DB has not run migration 0059.
 */
export async function ensureMessagingSchemaReady(db: D1Database): Promise<void> {
  if (!db) {
    throw new Error('D1 database unavailable');
  }
  const dbKey = db as unknown as object;
  if (readyDatabases.has(dbKey)) {
    return;
  }

  const existingPromise = inflightReadyMap.get(dbKey);
  if (existingPromise) {
    await existingPromise;
    return;
  }

  const runPromise = (async () => {
    const tbl = await db
      .prepare("SELECT 1 as ok FROM sqlite_master WHERE type = 'table' AND name = 'chat_conversations' LIMIT 1")
      .first<{ ok?: number }>()
      .catch(() => null);

    if (!tbl || Number(tbl.ok) !== 1) {
      await ensureSchemaUpgrades(db);
    }

    const tblAfter = await db
      .prepare("SELECT 1 as ok FROM sqlite_master WHERE type = 'table' AND name = 'chat_conversations' LIMIT 1")
      .first<{ ok?: number }>()
      .catch(() => null);

    if (!tblAfter || Number(tblAfter.ok) !== 1) {
      throw new Error('Messaging schema migration 0059_platform_messaging_v1 did not initialize');
    }

    readyDatabases.add(dbKey);
  })().finally(() => {
    inflightReadyMap.delete(dbKey);
  });

  inflightReadyMap.set(dbKey, runPromise);
  await runPromise;
}

export function jsonNoStore(payload: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...MESSAGING_NO_STORE_HEADERS,
      ...(extraHeaders || {}),
    },
  });
}

export function buildParticipantKey(
  channelType: ChatChannelType,
  buyerMemberId?: string | null,
  sellerId?: string | null
): string {
  if (channelType === 'BUYER_SELLER') {
    return `bs:${String(buyerMemberId || '').trim()}:${String(sellerId || '').trim()}`;
  }
  if (channelType === 'BUYER_ADMIN') {
    return `ba:${String(buyerMemberId || '').trim()}`;
  }
  return `sa:${String(sellerId || '').trim()}`;
}

export function getRecipientUnreadColumn(
  channelType: ChatChannelType,
  senderRole: ChatActorRole
): ChatUnreadColumn | null {
  if (channelType === 'BUYER_SELLER') {
    if (senderRole === 'BUYER') return 'seller_unread_count';
    if (senderRole === 'SELLER') return 'buyer_unread_count';
    return null;
  }
  if (channelType === 'BUYER_ADMIN') {
    if (senderRole === 'BUYER') return 'admin_unread_count';
    if (senderRole === 'ADMIN') return 'buyer_unread_count';
    return null;
  }
  if (channelType === 'SELLER_ADMIN') {
    if (senderRole === 'SELLER') return 'admin_unread_count';
    if (senderRole === 'ADMIN') return 'seller_unread_count';
    return null;
  }
  return null;
}

export function getCallerUnreadColumn(callerRole: ChatActorRole): ChatUnreadColumn {
  if (callerRole === 'BUYER') return 'buyer_unread_count';
  if (callerRole === 'SELLER') return 'seller_unread_count';
  return 'admin_unread_count';
}

export function normalizeSellerChatSubRole(
  role?: string | null
): 'OWNER' | 'VIEW_ORDERS' | 'MANAGE_STOCK' | 'MARKETING' | 'UNKNOWN' {
  const upper = String(role || '').trim().toUpperCase();
  if (!upper || upper === 'OWNER') return 'OWNER';
  if (upper === 'MANAGE_STOCK') return 'MANAGE_STOCK';
  if (upper === 'VIEW_ORDERS') return 'VIEW_ORDERS';
  if (upper === 'MARKETING') return 'MARKETING';
  return 'UNKNOWN';
}

export function checkSellerRoleForChannel(
  subRole: string | undefined | null,
  channelType?: ChatChannelType | null
): { allowed: boolean; status: number; error_code?: string; error?: string } {
  const normalized = normalizeSellerChatSubRole(subRole);
  if (normalized === 'MANAGE_STOCK' || normalized === 'MARKETING' || normalized === 'UNKNOWN') {
    return {
      allowed: false,
      status: 403,
      error_code: 'FORBIDDEN_ROLE',
      error:
        normalized === 'MANAGE_STOCK'
          ? 'Stock manager sub-account (MANAGE_STOCK) does not have permission to access the shop inbox.'
          : normalized === 'MARKETING'
            ? 'Marketing sub-account (MARKETING) does not have permission to access the shop inbox or Admin channel.'
            : 'This sub-account role is not permitted to access the shop inbox.',
    };
  }
  if (normalized === 'VIEW_ORDERS' && channelType === 'SELLER_ADMIN') {
    return {
      allowed: false,
      status: 403,
      error_code: 'FORBIDDEN_ROLE',
      error: 'Only the shop owner (OWNER) can communicate directly on the Shop <-> Admin channel.',
    };
  }
  return { allowed: true, status: 200 };
}

export function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Strip null bytes & invalid control characters while preserving newlines
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export function truncatePreview(text: string, maxLen: number = MAX_PREVIEW_LENGTH): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, Math.max(1, maxLen - 3)).trimEnd()}...`;
}

function safeImagePath(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.startsWith('/api/product-media/') || val.startsWith('/game_icons/') || val.startsWith('/')) {
    if (val.includes('test-game.webp')) return '';
    return val;
  }
  if (/^https:\/\//i.test(val)) return val;
  return '';
}

function firstProductImage(prod: any): string {
  const direct = safeImagePath(prod?.cover_url);
  if (direct) return direct;
  try {
    const arr = typeof prod?.images_json === 'string' ? JSON.parse(prod.images_json) : prod?.images;
    if (Array.isArray(arr)) {
      for (const item of arr) {
        const clean = safeImagePath(typeof item === 'string' ? item : '');
        if (clean) return clean;
      }
    }
  } catch {}
  return '';
}

async function resolveContextProductFromD1(
  db: D1Database,
  productId: string | undefined | null,
  expectedSellerId?: string | null
): Promise<{ id: string; seller_id: string; seller_slug?: string; name: string; price_core: number; image_url: string } | null> {
  const cleanId = String(productId || '').trim();
  if (!cleanId) return null;
  const prod = await db
    .prepare(
      `SELECT sp.id, sp.seller_id, s.slug AS seller_slug, sp.name, sp.price_core, sp.cover_url, sp.images_json, sp.deleted_at
       FROM seller_products sp
       LEFT JOIN sellers s ON s.id = sp.seller_id
       WHERE sp.id = ? AND sp.deleted_at IS NULL
       LIMIT 1`
    )
    .bind(cleanId)
    .first<any>();
  if (!prod) return null;
  if (expectedSellerId && prod.seller_id !== expectedSellerId) return null;
  return {
    id: String(prod.id),
    seller_id: String(prod.seller_id),
    seller_slug: prod.seller_slug ? String(prod.seller_slug) : undefined,
    name: String(prod.name || ''),
    price_core: Number(prod.price_core || 0),
    image_url: firstProductImage(prod),
  };
}

async function resolveContextOrderFromD1(
  db: D1Database,
  orderIdOrCode: string | undefined | null,
  constraints: { buyerMemberId?: string | null; sellerId?: string | null }
): Promise<{ id: string; order_code: string; product_id: string; product_name: string; price_core: number; status: string } | null> {
  const cleanRef = String(orderIdOrCode || '').trim();
  if (!cleanRef) return null;
  const ord = await db
    .prepare(
      `SELECT id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status
       FROM seller_orders
       WHERE id = ? OR order_code = ?
       LIMIT 1`
    )
    .bind(cleanRef, cleanRef)
    .first<any>();
  if (!ord) return null;
  if (constraints.buyerMemberId && ord.buyer_member_id !== constraints.buyerMemberId) return null;
  if (constraints.sellerId && ord.seller_id !== constraints.sellerId) return null;
  return {
    id: String(ord.id),
    order_code: String(ord.order_code || ord.id),
    product_id: String(ord.product_id || ''),
    product_name: String(ord.product_name || ''),
    price_core: Number(ord.price_core || 0),
    status: String(ord.status || ''),
  };
}

/**
 * Checks whether a BUYER_SELLER room is eligible for read-only Admin dispute inspection:
 * - Has an active dispute in seller_disputes (OPEN / PENDING / SELLER_RESPONDED)
 * - Or has an order in REPORTED / DISPUTED / escrow_status = 'DISPUTED'
 * - Or has a user-submitted violation report via /report in this chat room
 */
export async function isBuyerSellerAuditEligible(
  db: D1Database,
  conv: Pick<ChatConversationRow, 'id' | 'channel_type' | 'buyer_member_id' | 'seller_id'>
): Promise<boolean> {
  if (conv.channel_type !== 'BUYER_SELLER' || !conv.buyer_member_id || !conv.seller_id) {
    return false;
  }

  const dispute = await db
    .prepare(
      `SELECT 1 as ok FROM seller_disputes
       WHERE buyer_member_id = ? AND seller_id = ?
         AND UPPER(status) IN ('OPEN', 'PENDING', 'SELLER_RESPONDED')
       LIMIT 1`
    )
    .bind(conv.buyer_member_id, conv.seller_id)
    .first<{ ok?: number }>()
    .catch(() => null);
  if (dispute && Number(dispute.ok) === 1) return true;

  const orderDispute = await db
    .prepare(
      `SELECT 1 as ok FROM seller_orders
       WHERE buyer_member_id = ? AND seller_id = ?
         AND UPPER(status) IN ('REPORTED', 'DISPUTED')
       LIMIT 1`
    )
    .bind(conv.buyer_member_id, conv.seller_id)
    .first<{ ok?: number }>()
    .catch(() => null);
  if (orderDispute && Number(orderDispute.ok) === 1) return true;

  const chatReport = await db
    .prepare(
      `SELECT 1 as ok FROM chat_messages
       WHERE conversation_id = ? AND message_type = 'SYSTEM'
         AND metadata_json LIKE '%"action":"REPORTED"%'
       LIMIT 1`
    )
    .bind(conv.id)
    .first<{ ok?: number }>()
    .catch(() => null);

  return Boolean(chatReport && Number(chatReport.ok) === 1);
}

export async function getConversationWithParties(
  db: D1Database,
  conversationId: string
): Promise<ChatConversationRow | null> {
  const row = await db
    .prepare(
      `SELECT c.*,
              m.display_name as buyer_display_name,
              m.username as buyer_username,
              s.name as seller_name,
              s.slug as seller_slug,
              s.avatar_url as seller_avatar_url
       FROM chat_conversations c
       LEFT JOIN members m ON m.id = c.buyer_member_id
       LEFT JOIN sellers s ON s.id = c.seller_id
       WHERE c.id = ?
       LIMIT 1`
    )
    .bind(conversationId)
    .first<any>();

  if (!row) return null;

  const blockSys =
    row.status === 'BLOCKED'
      ? await db
          .prepare(
            `SELECT metadata_json FROM chat_messages
             WHERE conversation_id = ? AND message_type = 'SYSTEM' AND metadata_json LIKE '%"action":"BLOCKED"%'
             ORDER BY id DESC LIMIT 1`
          )
          .bind(row.id)
          .first<{ metadata_json?: string }>()
          .catch(() => null)
      : null;

  let blockedByRole: string | null = null;
  if (blockSys?.metadata_json) {
    try {
      const parsed = JSON.parse(blockSys.metadata_json);
      if (parsed?.blocked_by_role) blockedByRole = String(parsed.blocked_by_role);
    } catch {}
  }

  return {
    ...row,
    buyer_name: row.buyer_display_name || row.buyer_username || null,
    seller_avatar_url: safeImagePath(row.seller_avatar_url) || null,
    blocked_by_role: blockedByRole,
  } as ChatConversationRow;
}

export interface AccessContext {
  role: ChatActorRole;
  memberId: string;
  displayName: string;
  sellerId?: string;
  sellerSubRole?: 'OWNER' | 'VIEW_ORDERS' | 'MANAGE_STOCK' | 'MARKETING' | 'UNKNOWN';
  adminRole?: 'OWNER_MASTER' | 'SUPER_ADMIN' | 'ADMIN' | 'API_KEY';
  isSuperAdminOwner?: boolean;
}

function normalizeOversightConfig(raw: any): MessagingOversightConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const perms = src.adminPermissions && typeof src.adminPermissions === 'object' ? src.adminPermissions : {};
  return {
    enabled: Boolean(src.enabled === true),
    adminPermissions: {
      canViewAllBuyerSeller: Boolean(perms.canViewAllBuyerSeller === true),
      canBlockUnblock: Boolean(perms.canBlockUnblock === true),
      canModerateHide: Boolean(perms.canModerateHide === true),
    },
    updated_at: typeof src.updated_at === 'string' && src.updated_at ? src.updated_at : null,
    updated_by: typeof src.updated_by === 'string' && src.updated_by ? src.updated_by : null,
  };
}

export async function getMessagingOversightConfig(db: D1Database): Promise<MessagingOversightConfig> {
  await ensureMessagingSchemaReady(db);
  const stored = await getSettingD1<any>(db, MESSAGING_OVERSIGHT_SETTING_KEY, DEFAULT_OVERSIGHT_CONFIG, true).catch(
    () => DEFAULT_OVERSIGHT_CONFIG
  );
  return normalizeOversightConfig(stored);
}

export function resolveAdminCapabilities(
  actor: Pick<AccessContext, 'role' | 'isSuperAdminOwner'> | null | undefined,
  cfg: MessagingOversightConfig
): MessagingAdminCapabilities {
  const isOwner = Boolean(actor?.role === 'ADMIN' && actor?.isSuperAdminOwner === true);
  const oversightOn = Boolean(cfg.enabled);
  return {
    isSuperAdminOwner: isOwner,
    canToggleOversight: isOwner,
    canViewAllBuyerSeller: oversightOn && (isOwner || Boolean(cfg.adminPermissions.canViewAllBuyerSeller)),
    canBlockUnblock: isOwner || (oversightOn && Boolean(cfg.adminPermissions.canBlockUnblock)),
    canModerateHide: oversightOn && (isOwner || Boolean(cfg.adminPermissions.canModerateHide)),
  };
}

async function recordMessagingSecurityLog(
  db: D1Database,
  params: {
    actor: AccessContext;
    action: string;
    targetId?: string;
    targetUser?: string;
    clientIp?: string;
    severity?: 'INFO' | 'WARN' | 'CRITICAL';
    details: Record<string, unknown>;
  }
): Promise<void> {
  const logId = typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `log_${Date.now()}`;
  await db
    .prepare(
      `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    )
    .bind(
      logId,
      params.actor.displayName || params.actor.role,
      params.actor.adminRole || params.actor.memberId || '',
      params.action,
      params.targetId || '',
      params.targetUser || '',
      params.clientIp || '',
      params.severity || 'INFO',
      JSON.stringify(params.details || {})
    )
    .run()
    .catch(() => {});
}

export async function updateMessagingOversightConfig(
  db: D1Database,
  actor: AccessContext,
  patch: { enabled?: boolean; adminPermissions?: Partial<MessagingAdminPermissions> },
  clientIp?: string
): Promise<ServiceOutcome<{ config: MessagingOversightConfig; capabilities: MessagingAdminCapabilities }>> {
  await ensureMessagingSchemaReady(db);
  if (actor.role !== 'ADMIN' || !actor.isSuperAdminOwner) {
    return {
      ok: false,
      status: 403,
      error_code: 'SUPER_ADMIN_ONLY',
      error: 'Only SUPER_ADMIN can modify Platform-Wide Monitoring settings.',
    };
  }

  const prev = await getMessagingOversightConfig(db);
  const next: MessagingOversightConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
    adminPermissions: {
      canViewAllBuyerSeller:
        typeof patch.adminPermissions?.canViewAllBuyerSeller === 'boolean'
          ? patch.adminPermissions.canViewAllBuyerSeller
          : prev.adminPermissions.canViewAllBuyerSeller,
      canBlockUnblock:
        typeof patch.adminPermissions?.canBlockUnblock === 'boolean'
          ? patch.adminPermissions.canBlockUnblock
          : prev.adminPermissions.canBlockUnblock,
      canModerateHide:
        typeof patch.adminPermissions?.canModerateHide === 'boolean'
          ? patch.adminPermissions.canModerateHide
          : prev.adminPermissions.canModerateHide,
    },
    updated_at: new Date().toISOString(),
    updated_by: actor.displayName || actor.memberId || 'SUPER_ADMIN',
  };

  await setSettingD1(db, MESSAGING_OVERSIGHT_SETTING_KEY, next);
  await recordMessagingSecurityLog(db, {
    actor,
    action: next.enabled ? 'MESSAGING_OVERSIGHT_ENABLED' : 'MESSAGING_OVERSIGHT_UPDATED',
    targetId: MESSAGING_OVERSIGHT_SETTING_KEY,
    clientIp,
    severity: next.enabled ? 'WARN' : 'INFO',
    details: { previous: prev, current: next },
  });

  return {
    ok: true,
    status: 200,
    data: {
      config: next,
      capabilities: resolveAdminCapabilities(actor, next),
    },
  };
}

export async function assertConversationAccess(
  db: D1Database,
  conversationId: string,
  actor: AccessContext,
  options: { write?: boolean } = {}
): Promise<ServiceOutcome<{ conversation: ChatConversationRow; readOnly: boolean }>> {
  const conv = await getConversationWithParties(db, conversationId);
  if (!conv) {
    return {
      ok: false,
      status: 404,
      error_code: 'CONVERSATION_NOT_FOUND',
      error: 'Conversation not found.',
    };
  }

  if (actor.role === 'BUYER') {
    if (
      conv.buyer_member_id !== actor.memberId ||
      (conv.channel_type !== 'BUYER_SELLER' && conv.channel_type !== 'BUYER_ADMIN')
    ) {
      return {
        ok: false,
        status: 403,
        error_code: 'FORBIDDEN_CONVERSATION',
        error: 'You do not have permission to access this conversation.',
      };
    }
    return { ok: true, status: 200, data: { conversation: conv, readOnly: false } };
  }

  if (actor.role === 'SELLER') {
    const roleCheck = checkSellerRoleForChannel(actor.sellerSubRole, conv.channel_type);
    if (!roleCheck.allowed) {
      return {
        ok: false,
        status: roleCheck.status,
        error_code: roleCheck.error_code,
        error: roleCheck.error,
      };
    }
    if (
      !actor.sellerId ||
      conv.seller_id !== actor.sellerId ||
      (conv.channel_type !== 'BUYER_SELLER' && conv.channel_type !== 'SELLER_ADMIN')
    ) {
      return {
        ok: false,
        status: 403,
        error_code: 'FORBIDDEN_CONVERSATION',
        error: 'You do not have permission to access another shop conversation.',
      };
    }
    return { ok: true, status: 200, data: { conversation: conv, readOnly: false } };
  }

  // ADMIN role
  if (conv.channel_type === 'BUYER_ADMIN' || conv.channel_type === 'SELLER_ADMIN') {
    return { ok: true, status: 200, data: { conversation: conv, readOnly: false } };
  }

  if (conv.channel_type === 'BUYER_SELLER') {
    const auditOk = await isBuyerSellerAuditEligible(db, conv);
    if (!auditOk) {
      const cfg = await getMessagingOversightConfig(db);
      const caps = resolveAdminCapabilities(actor, cfg);
      if (!caps.canViewAllBuyerSeller) {
        return {
          ok: false,
          status: 403,
          error_code: 'DISPUTE_AUDIT_NOT_ELIGIBLE',
          error: 'This Customer-Shop conversation has no active dispute or report and cannot be inspected.',
        };
      }
    }
    if (options.write) {
      return {
        ok: false,
        status: 403,
        error_code: 'DISPUTE_AUDIT_READONLY',
        error: 'Administrators may only view, lock/unlock, or hide policy-violating messages — not post messages into Customer <-> Shop rooms.',
      };
    }
    return {
      ok: true,
      status: 200,
      data: { conversation: { ...conv, read_only: true }, readOnly: true },
    };
  }

  return {
    ok: false,
    status: 403,
    error_code: 'FORBIDDEN_CONVERSATION',
    error: 'Unauthorized to access conversation.',
  };
}

export interface OpenConversationInput {
  mode: 'SELLER' | 'ADMIN' | 'BUYER';
  sellerId?: string;
  sellerSlug?: string;
  buyerMemberId?: string;
  productId?: string;
  orderId?: string;
  initialMessage?: string;
  clientMsgId?: string;
}

export async function openOrCreateConversation(
  db: D1Database,
  actor: AccessContext,
  input: OpenConversationInput
): Promise<ServiceOutcome<{ conversation: ChatConversationRow; created: boolean; initial_message?: ChatMessageRow | null }>> {
  await ensureMessagingSchemaReady(db);

  let channelType: ChatChannelType;
  let buyerMemberId: string | null = null;
  let sellerId: string | null = null;
  let subject = '';

  if (actor.role === 'BUYER') {
    buyerMemberId = actor.memberId;
    if (input.mode === 'ADMIN') {
      channelType = 'BUYER_ADMIN';
      subject = 'Platform Support';
    } else {
      channelType = 'BUYER_SELLER';
      const cleanSellerId = String(input.sellerId || '').trim();
      const cleanSlug = String(input.sellerSlug || '').trim().toLowerCase();
      if (!cleanSellerId && !cleanSlug) {
        return { ok: false, status: 400, error_code: 'MISSING_SELLER', error: 'Please specify the shop to message.' };
      }
      const seller = await db
        .prepare(
          `SELECT id, owner_member_id, name, slug, status, deleted_at
           FROM sellers
           WHERE deleted_at IS NULL AND (${cleanSellerId ? 'id = ?' : 'LOWER(slug) = ?'})
           LIMIT 1`
        )
        .bind(cleanSellerId || cleanSlug)
        .first<any>();
      if (!seller) {
        return { ok: false, status: 404, error_code: 'SELLER_NOT_FOUND', error: 'Shop not found.' };
      }
      if (seller.owner_member_id === actor.memberId) {
        return {
          ok: false,
          status: 400,
          error_code: 'SELF_CHAT_NOT_ALLOWED',
          error: 'You cannot message your own shop.',
        };
      }
      sellerId = String(seller.id);
      subject = String(seller.name || seller.slug || '');
    }
  } else if (actor.role === 'SELLER') {
    const roleCheck = checkSellerRoleForChannel(
      actor.sellerSubRole,
      input.mode === 'ADMIN' ? 'SELLER_ADMIN' : 'BUYER_SELLER'
    );
    if (!roleCheck.allowed) {
      return { ok: false, status: roleCheck.status, error_code: roleCheck.error_code, error: roleCheck.error };
    }
    if (!actor.sellerId) {
      return { ok: false, status: 403, error_code: 'SELLER_REQUIRED', error: 'Unable to identify shop.' };
    }
    sellerId = actor.sellerId;
    if (input.mode === 'ADMIN') {
      channelType = 'SELLER_ADMIN';
      subject = `${actor.displayName} ↔ Admin`;
    } else {
      channelType = 'BUYER_SELLER';
      const targetBuyerId = String(input.buyerMemberId || '').trim();
      if (!targetBuyerId) {
        return { ok: false, status: 400, error_code: 'MISSING_BUYER', error: 'Missing customer ID.' };
      }
      const sellerOwnerRow = await db
        .prepare('SELECT owner_member_id FROM sellers WHERE id = ? LIMIT 1')
        .bind(sellerId)
        .first<{ owner_member_id?: string | null }>();
      if (
        targetBuyerId === actor.memberId ||
        (sellerOwnerRow?.owner_member_id && targetBuyerId === String(sellerOwnerRow.owner_member_id))
      ) {
        return {
          ok: false,
          status: 400,
          error_code: 'SELF_CHAT_NOT_ALLOWED',
          error: 'You cannot message yourself.',
        };
      }
      const buyer = await db
        .prepare('SELECT id, display_name, username FROM members WHERE id = ? LIMIT 1')
        .bind(targetBuyerId)
        .first<any>();
      if (!buyer) {
        return { ok: false, status: 404, error_code: 'BUYER_NOT_FOUND', error: 'Member not found.' };
      }
      buyerMemberId = String(buyer.id);
      subject = String(buyer.display_name || buyer.username || '');
    }
  } else {
    // ADMIN opening conversation with Buyer or Seller
    if (input.sellerId || input.sellerSlug) {
      const cleanSellerId = String(input.sellerId || '').trim();
      const cleanSlug = String(input.sellerSlug || '').trim().toLowerCase();
      const seller = await db
        .prepare(
          `SELECT id, name, slug FROM sellers WHERE deleted_at IS NULL AND (${cleanSellerId ? 'id = ?' : 'LOWER(slug) = ?'}) LIMIT 1`
        )
        .bind(cleanSellerId || cleanSlug)
        .first<any>();
      if (!seller) {
        return { ok: false, status: 404, error_code: 'SELLER_NOT_FOUND', error: 'Shop not found.' };
      }
      channelType = 'SELLER_ADMIN';
      sellerId = String(seller.id);
      subject = `${seller.name || seller.slug} ↔ Admin`;
    } else if (input.buyerMemberId) {
      const buyer = await db
        .prepare('SELECT id, display_name, username FROM members WHERE id = ? LIMIT 1')
        .bind(String(input.buyerMemberId).trim())
        .first<any>();
      if (!buyer) {
        return { ok: false, status: 404, error_code: 'BUYER_NOT_FOUND', error: 'Member not found.' };
      }
      channelType = 'BUYER_ADMIN';
      buyerMemberId = String(buyer.id);
      subject = String(buyer.display_name || buyer.username || 'Platform Support');
    } else {
      return { ok: false, status: 400, error_code: 'INVALID_TARGET', error: 'Please select a member or a shop.' };
    }
  }

  const participantKey = buildParticipantKey(channelType, buyerMemberId, sellerId);
  const existing = await db
    .prepare('SELECT id FROM chat_conversations WHERE participant_key = ? LIMIT 1')
    .bind(participantKey)
    .first<{ id: string }>();

  const verifiedProduct = await resolveContextProductFromD1(db, input.productId, sellerId);
  const verifiedOrder = await resolveContextOrderFromD1(db, input.orderId, {
    buyerMemberId: buyerMemberId || undefined,
    sellerId: sellerId || undefined,
  });

  let conversationId = existing?.id || '';
  let created = false;

  if (!conversationId) {
    // New conversation rate limit: max 10 rooms / 60 mins / creator
    if (actor.role === 'BUYER' || actor.role === 'SELLER') {
      const oneHourAgoIso = new Date(Date.now() - 3600 * 1000).toISOString();
      const rateQuery =
        actor.role === 'BUYER'
          ? db
              .prepare(
                `SELECT COUNT(*) as cnt FROM chat_conversations
                 WHERE buyer_member_id = ? AND channel_type IN ('BUYER_SELLER', 'BUYER_ADMIN') AND created_at >= ?`
              )
              .bind(actor.memberId, oneHourAgoIso)
          : db
              .prepare(
                `SELECT COUNT(*) as cnt FROM chat_conversations
                 WHERE seller_id = ? AND channel_type IN ('BUYER_SELLER', 'SELLER_ADMIN') AND created_at >= ?`
              )
              .bind(actor.sellerId || '', oneHourAgoIso);

      const rateRow = await rateQuery.first<{ cnt?: number }>().catch(() => ({ cnt: 0 }));
      if (Number(rateRow?.cnt || 0) >= MAX_NEW_ROOMS_PER_HOUR) {
        return {
          ok: false,
          status: 429,
          error_code: 'ROOM_RATE_LIMITED',
          retry_after: 3600,
          error: `You have created the maximum of ${MAX_NEW_ROOMS_PER_HOUR} new conversations per hour. Please try again later.`,
        };
      }
    }

    const nowIso = new Date().toISOString();
    const generatedId = crypto.randomUUID();
    const insertRes = await db
      .prepare(
        `INSERT OR IGNORE INTO chat_conversations (
          id, channel_type, buyer_member_id, seller_id, participant_key,
          subject, context_order_id, context_product_id,
          last_message_id, last_message_preview, last_sender_role, last_message_at,
          buyer_unread_count, seller_unread_count, admin_unread_count,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', '', ?, 0, 0, 0, 'OPEN', ?, ?)`
      )
      .bind(
        generatedId,
        channelType,
        buyerMemberId,
        sellerId,
        participantKey,
        subject,
        verifiedOrder?.id || null,
        verifiedProduct?.id || null,
        nowIso,
        nowIso,
        nowIso
      )
      .run();

    const afterRow = await db
      .prepare('SELECT id FROM chat_conversations WHERE participant_key = ? LIMIT 1')
      .bind(participantKey)
      .first<{ id: string }>();

    conversationId = afterRow?.id || generatedId;
    created = Number(insertRes.meta?.changes || 0) > 0 && conversationId === generatedId;
  } else if (verifiedOrder || verifiedProduct) {
    const nowIso = new Date().toISOString();
    await db
      .prepare(
        `UPDATE chat_conversations
         SET context_order_id = COALESCE(?, context_order_id),
             context_product_id = COALESCE(?, context_product_id),
             updated_at = ?
         WHERE id = ?`
      )
      .bind(verifiedOrder?.id || null, verifiedProduct?.id || null, nowIso, conversationId)
      .run()
      .catch(() => {});
  }

  let initialMsg: ChatMessageRow | null = null;
  const cleanInitial = sanitizeChatText(input.initialMessage);
  if (cleanInitial) {
    const sendRes = await sendChatMessage(db, actor, conversationId, {
      body: cleanInitial,
      clientMsgId: input.clientMsgId,
      contextProductId: verifiedProduct?.id || input.productId,
      contextOrderId: verifiedOrder?.id || input.orderId,
      messageType: verifiedOrder ? 'ORDER_CARD' : verifiedProduct ? 'PRODUCT_CARD' : 'TEXT',
    });
    if (!sendRes.ok) {
      return {
        ok: false,
        status: sendRes.status,
        error_code: sendRes.error_code,
        retry_after: sendRes.retry_after,
        error: sendRes.error,
      };
    }
    initialMsg = sendRes.data?.message || null;
  }

  const conv = await getConversationWithParties(db, conversationId);
  if (!conv) {
    return { ok: false, status: 500, error_code: 'CONVERSATION_LOAD_FAILED', error: 'Unable to load conversation.' };
  }

  return {
    ok: true,
    status: created ? 201 : 200,
    data: { conversation: conv, created, initial_message: initialMsg },
  };
}

export interface SendMessageInput {
  body: string;
  clientMsgId?: string;
  messageType?: ChatMessageType;
  contextProductId?: string;
  contextOrderId?: string;
  contextPeerOfferId?: string;
}

export async function sendChatMessage(
  db: D1Database,
  actor: AccessContext,
  conversationId: string,
  input: SendMessageInput
): Promise<ServiceOutcome<{ message: ChatMessageRow; conversation: ChatConversationRow; deduplicated: boolean }>> {
  await ensureMessagingSchemaReady(db);

  const access = await assertConversationAccess(db, conversationId, actor, { write: true });
  if (!access.ok || !access.data) {
    return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
  }
  const conv = access.data.conversation;

  if (conv.status === 'BLOCKED') {
    return {
      ok: false,
      status: 403,
      error_code: 'CONVERSATION_BLOCKED',
      error: 'This conversation is locked or blocked and cannot accept new messages.',
    };
  }

  const cleanBody = sanitizeChatText(input.body);
  if (!cleanBody) {
    return { ok: false, status: 400, error_code: 'EMPTY_MESSAGE', error: 'Message body cannot be empty.' };
  }
  if (cleanBody.length > MAX_CHAT_BODY_LENGTH) {
    return {
      ok: false,
      status: 400,
      error_code: 'MESSAGE_TOO_LONG',
      error: `Message cannot exceed ${MAX_CHAT_BODY_LENGTH} characters.`,
    };
  }

  const cleanClientMsgId =
    typeof input.clientMsgId === 'string' && input.clientMsgId.trim()
      ? input.clientMsgId.trim().slice(0, 80)
      : null;

  // Idempotency check
  if (cleanClientMsgId) {
    const existingMsg = await db
      .prepare('SELECT * FROM chat_messages WHERE conversation_id = ? AND client_msg_id = ? LIMIT 1')
      .bind(conversationId, cleanClientMsgId)
      .first<ChatMessageRow>();
    if (existingMsg) {
      return {
        ok: true,
        status: 200,
        data: { message: existingMsg, conversation: conv, deduplicated: true },
      };
    }
  }

  // Anti-spam rate limit: max 20 messages / 60s / sender
  const oneMinAgoIso = new Date(Date.now() - 60 * 1000).toISOString();
  const rateRow = await db
    .prepare(
      `SELECT COUNT(*) as cnt FROM chat_messages
       WHERE sender_member_id = ? AND message_type != 'SYSTEM' AND created_at >= ?`
    )
    .bind(actor.memberId, oneMinAgoIso)
    .first<{ cnt?: number }>()
    .catch(() => ({ cnt: 0 }));

  if (Number(rateRow?.cnt || 0) >= MAX_MESSAGES_PER_MINUTE) {
    return {
      ok: false,
      status: 429,
      error_code: 'MESSAGE_RATE_LIMITED',
      retry_after: 60,
      error: `You are sending messages too quickly (max ${MAX_MESSAGES_PER_MINUTE}/minute). Please wait a moment.`,
    };
  }

  const unreadCol = getRecipientUnreadColumn(conv.channel_type, actor.role);
  if (!unreadCol) {
    return {
      ok: false,
      status: 403,
      error_code: 'INVALID_SENDER_FOR_CHANNEL',
      error: 'Your role is not valid for this conversation channel.',
    };
  }

  // Server-verified card metadata (sourced strictly from D1)
  const verifiedProduct = await resolveContextProductFromD1(db, input.contextProductId, conv.seller_id);
  const verifiedOrder = await resolveContextOrderFromD1(db, input.contextOrderId, {
    buyerMemberId: conv.buyer_member_id || undefined,
    sellerId: conv.seller_id || undefined,
  });

  let verifiedPeerOffer: Record<string, any> | null = null;
  if (input.contextPeerOfferId && typeof input.contextPeerOfferId === 'string') {
    const cleanOfferId = input.contextPeerOfferId.trim().slice(0, 80);
    if (cleanOfferId) {
      try {
        const offerRow = await db
          .prepare(
            `SELECT o.id, o.listing_id, o.conversation_id, o.sender_member_id, o.recipient_member_id,
                    o.offered_price_vnd, o.shipping_fee_vnd, o.shipping_payer, o.delivery_method,
                    o.hold_hours, o.expires_at, o.status,
                    l.title AS listing_title, l.status AS listing_status,
                    t.id AS trade_id, t.trade_code, t.status AS trade_status
             FROM peer_offers o
             JOIN peer_listings l ON l.id = o.listing_id
             LEFT JOIN peer_trades t ON t.accepted_offer_id = o.id
             WHERE o.id = ? AND o.conversation_id = ? LIMIT 1`
          )
          .bind(cleanOfferId, conversationId)
          .first<any>();
        if (
          offerRow &&
          (String(offerRow.sender_member_id) === actor.memberId ||
            String(offerRow.recipient_member_id) === actor.memberId ||
            actor.role === 'ADMIN')
        ) {
          verifiedPeerOffer = {
            offer_id: String(offerRow.id),
            listing_id: String(offerRow.listing_id),
            trade_id: offerRow.trade_id ? String(offerRow.trade_id) : null,
            trade_code: offerRow.trade_code ? String(offerRow.trade_code) : null,
            trade_status: offerRow.trade_status ? String(offerRow.trade_status) : null,
            title: String(offerRow.listing_title || ''),
            listing_status: String(offerRow.listing_status || ''),
            offered_price_vnd: Number(offerRow.offered_price_vnd || 0),
            platform_fee_vnd: 0,
            shipping_fee_vnd: offerRow.shipping_fee_vnd === null || offerRow.shipping_fee_vnd === undefined ? null : Number(offerRow.shipping_fee_vnd),
            shipping_payer: String(offerRow.shipping_payer || 'MEETUP'),
            delivery_method: String(offerRow.delivery_method || 'MEETUP'),
            hold_hours: Number(offerRow.hold_hours || 24),
            expires_at: String(offerRow.expires_at || ''),
            sender_member_id: String(offerRow.sender_member_id),
            recipient_member_id: String(offerRow.recipient_member_id),
            status: String(offerRow.status || 'PENDING'),
          };
        }
      } catch {}
    }
  }

  let finalType: ChatMessageType = 'TEXT';
  const metaObj: Record<string, any> = {};
  if (verifiedPeerOffer) {
    finalType = 'PEER_OFFER_CARD';
    metaObj.peer_offer = verifiedPeerOffer;
  } else if (verifiedOrder) {
    finalType = 'ORDER_CARD';
    metaObj.order = verifiedOrder;
  } else if (verifiedProduct) {
    finalType = 'PRODUCT_CARD';
    metaObj.product = verifiedProduct;
  }

  const nowIso = new Date().toISOString();
  const preview = truncatePreview(cleanBody, MAX_PREVIEW_LENGTH);
  const metaJson = JSON.stringify(metaObj);

  let insertedId = 0;
  try {
    const insertRes = await db
      .prepare(
        `INSERT INTO chat_messages (
          conversation_id, client_msg_id, sender_member_id, sender_role,
          sender_display_name, message_type, body, metadata_json,
          is_read_by_recipient, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .bind(
        conversationId,
        cleanClientMsgId,
        actor.memberId,
        actor.role,
        actor.displayName || 'User',
        finalType,
        cleanBody,
        metaJson,
        nowIso
      )
      .run();

    insertedId = Number(insertRes.meta?.last_row_id || 0);
  } catch (err: any) {
    // Race condition on unique index (conversation_id, client_msg_id)
    if (cleanClientMsgId) {
      const dup = await db
        .prepare('SELECT * FROM chat_messages WHERE conversation_id = ? AND client_msg_id = ? LIMIT 1')
        .bind(conversationId, cleanClientMsgId)
        .first<ChatMessageRow>();
      if (dup) {
        return { ok: true, status: 200, data: { message: dup, conversation: conv, deduplicated: true } };
      }
    }
    throw err;
  }

  if (insertedId <= 0 && cleanClientMsgId) {
    const fallbackRow = await db
      .prepare('SELECT id FROM chat_messages WHERE conversation_id = ? AND client_msg_id = ? LIMIT 1')
      .bind(conversationId, cleanClientMsgId)
      .first<{ id: number }>();
    insertedId = Number(fallbackRow?.id || 0);
  }

  // Increment unread counter atomically (+1) without losing concurrent increments & advance last_message_id monotonically
  await db
    .prepare(
      `UPDATE chat_conversations
       SET ${unreadCol} = ${unreadCol} + 1,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(nowIso, conversationId)
    .run();

  await db
    .prepare(
      `UPDATE chat_conversations
       SET last_message_id = ?,
           last_message_preview = ?,
           last_sender_role = ?,
           last_message_at = ?,
           context_order_id = COALESCE(?, context_order_id),
           context_product_id = COALESCE(?, context_product_id),
           updated_at = ?
       WHERE id = ? AND COALESCE(last_message_id, 0) < ?`
    )
    .bind(
      insertedId,
      preview,
      actor.role,
      nowIso,
      verifiedOrder?.id || null,
      verifiedProduct?.id || null,
      nowIso,
      conversationId,
      insertedId
    )
    .run();

  const savedMsg = await db
    .prepare('SELECT * FROM chat_messages WHERE id = ? LIMIT 1')
    .bind(insertedId)
    .first<ChatMessageRow>();
  const updatedConv = await getConversationWithParties(db, conversationId);

  return {
    ok: true,
    status: 201,
    data: {
      message: savedMsg!,
      conversation: updatedConv || conv,
      deduplicated: false,
    },
  };
}

export async function listConversationMessages(
  db: D1Database,
  actor: AccessContext,
  conversationId: string,
  params: { afterId?: number; beforeId?: number; limit?: number }
): Promise<ServiceOutcome<{ conversation: ChatConversationRow; messages: ChatMessageRow[]; read_only: boolean; has_more_older: boolean }>> {
  await ensureMessagingSchemaReady(db);

  const access = await assertConversationAccess(db, conversationId, actor, { write: false });
  if (!access.ok || !access.data) {
    return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
  }

  const limit = Math.min(80, Math.max(1, Number(params.limit || 40)));
  const afterId = Number(params.afterId || 0);
  const beforeId = Number(params.beforeId || 0);

  let rows: ChatMessageRow[] = [];
  let hasMoreOlder = false;

  if (afterId > 0) {
    const res = await db
      .prepare(
        `SELECT * FROM chat_messages
         WHERE conversation_id = ? AND id > ?
         ORDER BY id ASC
         LIMIT ?`
      )
      .bind(conversationId, afterId, limit)
      .all<ChatMessageRow>();
    rows = res.results || [];
  } else if (beforeId > 0) {
    const res = await db
      .prepare(
        `SELECT * FROM chat_messages
         WHERE conversation_id = ? AND id < ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .bind(conversationId, beforeId, limit + 1)
      .all<ChatMessageRow>();
    const descRows = res.results || [];
    hasMoreOlder = descRows.length > limit;
    rows = descRows.slice(0, limit).reverse();
  } else {
    const res = await db
      .prepare(
        `SELECT * FROM chat_messages
         WHERE conversation_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .bind(conversationId, limit + 1)
      .all<ChatMessageRow>();
    const descRows = res.results || [];
    hasMoreOlder = descRows.length > limit;
    rows = descRows.slice(0, limit).reverse();
  }

  // Hydrate authoritative D1 state for any PEER_OFFER_CARD messages (reload & multi-device consistency)
  const peerOfferIds: string[] = [];
  for (const r of rows) {
    if (r.message_type === 'PEER_OFFER_CARD' && r.metadata_json) {
      try {
        const parsed = JSON.parse(r.metadata_json);
        const oid = String(parsed?.peer_offer?.offer_id || '').trim();
        if (oid) peerOfferIds.push(oid);
      } catch {}
    }
  }
  if (peerOfferIds.length > 0) {
    try {
      const uniq = Array.from(new Set(peerOfferIds)).slice(0, 40);
      const placeholders = uniq.map(() => '?').join(',');
      const nowIso = new Date().toISOString();
      const liveOffersRes = await db
        .prepare(
          `SELECT o.id, o.listing_id, o.sender_member_id, o.recipient_member_id,
                  o.offered_price_vnd, o.shipping_fee_vnd, o.shipping_payer, o.delivery_method,
                  o.hold_hours, o.expires_at, o.status,
                  l.title AS listing_title, l.status AS listing_status,
                  t.id AS trade_id, t.trade_code, t.status AS trade_status
           FROM peer_offers o
           LEFT JOIN peer_listings l ON l.id = o.listing_id
           LEFT JOIN peer_trades t ON t.accepted_offer_id = o.id
           WHERE o.id IN (${placeholders})`
        )
        .bind(...uniq)
        .all<any>();
      const offerMap = new Map<string, any>();
      for (const lr of liveOffersRes?.results || []) {
        offerMap.set(String(lr.id), lr);
      }
      rows = rows.map((r) => {
        if (r.message_type !== 'PEER_OFFER_CARD' || !r.metadata_json) return r;
        try {
          const parsed = JSON.parse(r.metadata_json);
          const oid = String(parsed?.peer_offer?.offer_id || '').trim();
          const live = oid ? offerMap.get(oid) : null;
          if (!live) return r;
          const effectiveStatus =
            live.status === 'PENDING' && live.expires_at && String(live.expires_at) <= nowIso
              ? 'EXPIRED'
              : String(live.status);
          parsed.peer_offer = {
            ...parsed.peer_offer,
            offer_id: String(live.id),
            listing_id: String(live.listing_id),
            title: String(live.listing_title || parsed.peer_offer.title || ''),
            listing_status: String(live.listing_status || ''),
            offered_price_vnd: Number(live.offered_price_vnd || parsed.peer_offer.offered_price_vnd || 0),
            platform_fee_vnd: 0,
            shipping_fee_vnd: live.shipping_fee_vnd === null || live.shipping_fee_vnd === undefined ? null : Number(live.shipping_fee_vnd),
            shipping_payer: String(live.shipping_payer || parsed.peer_offer.shipping_payer || 'MEETUP'),
            delivery_method: String(live.delivery_method || parsed.peer_offer.delivery_method || 'MEETUP'),
            hold_hours: Number(live.hold_hours || 24),
            expires_at: String(live.expires_at || ''),
            sender_member_id: String(live.sender_member_id || ''),
            recipient_member_id: String(live.recipient_member_id || ''),
            status: effectiveStatus,
            trade_id: live.trade_id ? String(live.trade_id) : null,
            trade_code: live.trade_code ? String(live.trade_code) : null,
            trade_status: live.trade_status ? String(live.trade_status) : null,
          };
          return { ...r, metadata_json: JSON.stringify(parsed) };
        } catch {
          return r;
        }
      });
    } catch {}
  }

  return {
    ok: true,
    status: 200,
    data: {
      conversation: access.data.conversation,
      messages: rows,
      read_only: access.data.readOnly,
      has_more_older: hasMoreOlder,
    },
  };
}

export async function markConversationRead(
  db: D1Database,
  actor: AccessContext,
  conversationId: string
): Promise<ServiceOutcome<{ conversation: ChatConversationRow }>> {
  await ensureMessagingSchemaReady(db);

  const access = await assertConversationAccess(db, conversationId, actor, { write: false });
  if (!access.ok || !access.data) {
    return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
  }

  // When Admin is inspecting BUYER_SELLER in read-only mode, do not alter Buyer/Seller read markers
  if (access.data.readOnly) {
    return { ok: true, status: 200, data: { conversation: access.data.conversation } };
  }

  const callerUnreadCol = getCallerUnreadColumn(actor.role);
  const nowIso = new Date().toISOString();

  await db
    .prepare(`UPDATE chat_conversations SET ${callerUnreadCol} = 0, updated_at = ? WHERE id = ?`)
    .bind(nowIso, conversationId)
    .run();

  await db
    .prepare(
      `UPDATE chat_messages
       SET is_read_by_recipient = 1
       WHERE conversation_id = ? AND sender_role != ? AND is_read_by_recipient = 0`
    )
    .bind(conversationId, actor.role)
    .run();

  const updated = await getConversationWithParties(db, conversationId);
  return { ok: true, status: 200, data: { conversation: updated || access.data.conversation } };
}

export async function blockConversation(
  db: D1Database,
  actor: AccessContext,
  conversationId: string,
  reasonInput?: string,
  clientIp?: string
): Promise<ServiceOutcome<{ conversation: ChatConversationRow }>> {
  await ensureMessagingSchemaReady(db);

  let conv: ChatConversationRow | null = null;

  if (actor.role === 'ADMIN') {
    conv = await getConversationWithParties(db, conversationId);
    if (!conv) {
      return {
        ok: false,
        status: 404,
        error_code: 'CONVERSATION_NOT_FOUND',
        error: 'Conversation not found.',
      };
    }
    if (conv.channel_type === 'BUYER_SELLER') {
      const auditOk = await isBuyerSellerAuditEligible(db, conv);
      if (!auditOk) {
        const cfg = await getMessagingOversightConfig(db);
        const caps = resolveAdminCapabilities(actor, cfg);
        if (!caps.canBlockUnblock) {
          return {
            ok: false,
            status: 403,
            error_code: 'OVERSIGHT_ACTION_FORBIDDEN',
            error: 'You have not been granted permission by SUPER_ADMIN to lock Customer <-> Shop rooms outside dispute flows.',
          };
        }
      }
    }
  } else {
    const access = await assertConversationAccess(db, conversationId, actor, { write: false });
    if (!access.ok || !access.data) {
      return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
    }
    conv = access.data.conversation;
  }

  const cleanReason = sanitizeChatText(reasonInput).slice(0, 300);
  const nowIso = new Date().toISOString();

  if (conv.status === 'BLOCKED') {
    return { ok: true, status: 200, data: { conversation: conv } };
  }

  const metaJson = JSON.stringify({
    action: 'BLOCKED',
    blocked_by_role: actor.role,
    blocked_by_id: actor.memberId,
    reason: cleanReason,
  });

  const insertRes = await db
    .prepare(
      `INSERT INTO chat_messages (
        conversation_id, client_msg_id, sender_member_id, sender_role,
        sender_display_name, message_type, body, metadata_json,
        is_read_by_recipient, created_at
      ) VALUES (?, NULL, ?, ?, ?, 'SYSTEM', ?, ?, 1, ?)`
    )
    .bind(
      conversationId,
      actor.memberId,
      actor.role,
      actor.displayName || actor.role,
      cleanReason ? `Conversation locked (${cleanReason})` : 'Conversation has been blocked/locked.',
      metaJson,
      nowIso
    )
    .run();

  const sysId = Number(insertRes.meta?.last_row_id || 0);
  await db
    .prepare(
      `UPDATE chat_conversations
       SET status = 'BLOCKED',
           last_message_id = CASE WHEN ? > last_message_id THEN ? ELSE last_message_id END,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(sysId, sysId, nowIso, conversationId)
    .run();

  let chatBlockPenaltySkipped = false;
  if (actor.role === 'SELLER' && conv.buyer_member_id) {
    const buyerMsgRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM chat_messages
         WHERE conversation_id = ?
           AND sender_role = 'BUYER'
           AND sender_member_id = ?
           AND message_type != 'SYSTEM'`
      )
      .bind(conversationId, String(conv.buyer_member_id))
      .first<{ cnt?: number }>();
    if (Number(buyerMsgRow?.cnt || 0) < 1) {
      chatBlockPenaltySkipped = true;
    } else {
      const windowBucket = new Date().toISOString().slice(0, 7);
      const trustRes = await applyTrustScoreChange(db, {
        entityType: 'MEMBER',
        entityId: String(conv.buyer_member_id),
        delta: -3,
        reasonCode: 'CHAT_BLOCKED_BY_SELLER',
        reasonText: cleanReason ? `Blocked by shop in conversation (${cleanReason})` : 'Blocked by shop in conversation for harassment/policy violation',
        counterpartyId: String(conv.seller_id || ''),
        refType: 'CHAT_CONVERSATION',
        refId: conversationId,
        actorId: actor.memberId,
        idempotencyKey: `chat_block:${conv.seller_id || 'seller'}:${conv.buyer_member_id}:${windowBucket}`,
        pairWindowLimit: {
          maxCount: 1,
          days: CHAT_BLOCK_COOLDOWN_DAYS,
          direction: 'NEGATIVE',
        },
      }).catch((err) => {
        logTrustHookFailure('blockConversation', err, { conversationId, buyerId: conv.buyer_member_id });
        return null;
      });
      if (trustRes && !trustRes.applied) {
        chatBlockPenaltySkipped = true;
      }
    }
  }

  if (actor.role === 'ADMIN') {
    await recordMessagingSecurityLog(db, {
      actor,
      action: 'MESSAGING_CONVERSATION_BLOCKED',
      targetId: conversationId,
      clientIp,
      severity: 'WARN',
      details: { channel_type: conv.channel_type, reason: cleanReason },
    });
  }

  const updated = await getConversationWithParties(db, conversationId);
  return {
    ok: true,
    status: 200,
    data: {
      conversation: updated || { ...conv, status: 'BLOCKED' },
      ...(chatBlockPenaltySkipped ? { trust_penalty_skipped: true } : {}),
    },
  };
}

export async function unblockConversation(
  db: D1Database,
  actor: AccessContext,
  conversationId: string,
  reasonInput?: string,
  clientIp?: string
): Promise<ServiceOutcome<{ conversation: ChatConversationRow }>> {
  await ensureMessagingSchemaReady(db);

  let conv: ChatConversationRow | null = null;

  if (actor.role === 'ADMIN') {
    conv = await getConversationWithParties(db, conversationId);
    if (!conv) {
      return {
        ok: false,
        status: 404,
        error_code: 'CONVERSATION_NOT_FOUND',
        error: 'Conversation not found.',
      };
    }
    if (conv.channel_type === 'BUYER_SELLER') {
      const auditOk = await isBuyerSellerAuditEligible(db, conv);
      if (!auditOk) {
        const cfg = await getMessagingOversightConfig(db);
        const caps = resolveAdminCapabilities(actor, cfg);
        if (!caps.canBlockUnblock) {
          return {
            ok: false,
            status: 403,
            error_code: 'OVERSIGHT_ACTION_FORBIDDEN',
            error: 'You do not have permission to unlock Customer <-> Shop rooms outside dispute flows.',
          };
        }
      }
    }
  } else {
    const access = await assertConversationAccess(db, conversationId, actor, { write: false });
    if (!access.ok || !access.data) {
      return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
    }
    conv = access.data.conversation;
  }

  if (conv.status !== 'BLOCKED') {
    return { ok: true, status: 200, data: { conversation: conv } };
  }

  if (actor.role !== 'ADMIN') {
    if (conv.blocked_by_role === 'ADMIN') {
      return {
        ok: false,
        status: 403,
        error_code: 'ADMIN_LOCK_CANNOT_BE_SELF_UNBLOCKED',
        error: 'This conversation was locked by an Administrator and cannot be self-unlocked.',
      };
    }
    if (conv.blocked_by_role !== actor.role) {
      return {
        ok: false,
        status: 403,
        error_code: 'ONLY_BLOCKER_CAN_UNBLOCK',
        error: 'Only the party that blocked/locked the conversation can unlock it.',
      };
    }
  }

  const cleanReason = sanitizeChatText(reasonInput).slice(0, 300);
  const nowIso = new Date().toISOString();
  const metaJson = JSON.stringify({
    action: 'UNBLOCKED',
    unblocked_by_role: actor.role,
    unblocked_by_id: actor.memberId,
    reason: cleanReason,
  });

  const actorLabel = actor.role === 'ADMIN' ? actor.displayName || 'Administrator' : actor.displayName || actor.role;
  const sysBody =
    actor.role === 'ADMIN'
      ? cleanReason
        ? `Conversation unlocked by Administrator (${cleanReason})`
        : 'Conversation unlocked by Administrator.'
      : cleanReason
        ? `Conversation unlocked (${cleanReason})`
        : 'Conversation unlocked.';

  const insertRes = await db
    .prepare(
      `INSERT INTO chat_messages (
        conversation_id, client_msg_id, sender_member_id, sender_role,
        sender_display_name, message_type, body, metadata_json,
        is_read_by_recipient, created_at
      ) VALUES (?, NULL, ?, 'SYSTEM', ?, 'SYSTEM', ?, ?, 1, ?)`
    )
    .bind(
      conversationId,
      actor.memberId,
      actorLabel,
      sysBody,
      metaJson,
      nowIso
    )
    .run();

  const sysId = Number(insertRes.meta?.last_row_id || 0);
  await db
    .prepare(
      `UPDATE chat_conversations
       SET status = 'OPEN',
           last_message_id = CASE WHEN ? > last_message_id THEN ? ELSE last_message_id END,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(sysId, sysId, nowIso, conversationId)
    .run();

  if (actor.role === 'ADMIN') {
    await recordMessagingSecurityLog(db, {
      actor,
      action: 'MESSAGING_CONVERSATION_UNBLOCKED',
      targetId: conversationId,
      clientIp,
      severity: 'INFO',
      details: { channel_type: conv.channel_type, reason: cleanReason },
    });
  }

  const updated = await getConversationWithParties(db, conversationId);
  return { ok: true, status: 200, data: { conversation: updated || { ...conv, status: 'OPEN' } } };
}

export async function moderateHideMessage(
  db: D1Database,
  actor: AccessContext,
  conversationId: string,
  messageId: number,
  reasonInput?: string,
  clientIp?: string
): Promise<ServiceOutcome<{ message: ChatMessageRow; conversation: ChatConversationRow }>> {
  await ensureMessagingSchemaReady(db);

  if (actor.role !== 'ADMIN') {
    return {
      ok: false,
      status: 403,
      error_code: 'ADMIN_REQUIRED',
      error: 'Only Administrators can moderate and hide messages.',
    };
  }

  const cfg = await getMessagingOversightConfig(db);
  const caps = resolveAdminCapabilities(actor, cfg);
  if (!caps.canModerateHide) {
    return {
      ok: false,
      status: 403,
      error_code: 'OVERSIGHT_ACTION_FORBIDDEN',
      error: 'Platform-Wide Monitoring mode (with moderation permission) must be enabled to hide messages.',
    };
  }

  const access = await assertConversationAccess(db, conversationId, actor, { write: false });
  if (!access.ok || !access.data) {
    return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
  }

  const msg = await db
    .prepare('SELECT * FROM chat_messages WHERE id = ? AND conversation_id = ? LIMIT 1')
    .bind(messageId, conversationId)
    .first<ChatMessageRow>();

  if (!msg) {
    return {
      ok: false,
      status: 404,
      error_code: 'MESSAGE_NOT_FOUND',
      error: 'Message to moderate was not found.',
    };
  }

  if (msg.message_type === 'SYSTEM') {
    return {
      ok: false,
      status: 400,
      error_code: 'CANNOT_MODERATE_SYSTEM_MESSAGE',
      error: 'System messages cannot be hidden.',
    };
  }

  let parsedMeta: Record<string, any> = {};
  if (msg.metadata_json && msg.metadata_json !== '{}') {
    try {
      parsedMeta = JSON.parse(msg.metadata_json);
    } catch {}
  }
  if (parsedMeta.moderated) {
    return {
      ok: true,
      status: 200,
      data: { message: msg, conversation: access.data.conversation },
    };
  }

  const cleanReason = sanitizeChatText(reasonInput).slice(0, 300) || 'Platform policy violation';
  const nowIso = new Date().toISOString();
  const nextMeta = {
    moderated: true,
    moderated_by_id: actor.memberId,
    moderated_by_name: actor.displayName || actor.role,
    moderated_at: nowIso,
    moderated_reason: cleanReason,
    original_body: msg.body,
  };
  const nextMetaJson = JSON.stringify(nextMeta);

  await db
    .prepare(
      `UPDATE chat_messages
       SET body = ?, metadata_json = ?
       WHERE id = ? AND conversation_id = ?`
    )
    .bind(MODERATED_MESSAGE_PLACEHOLDER, nextMetaJson, messageId, conversationId)
    .run();

  if (access.data.conversation.last_message_id === messageId) {
    await db
      .prepare(
        `UPDATE chat_conversations
         SET last_message_preview = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(MODERATED_MESSAGE_PLACEHOLDER.slice(0, MAX_PREVIEW_LENGTH), nowIso, conversationId)
      .run();
  }

  await recordMessagingSecurityLog(db, {
    actor,
    action: 'MESSAGING_MESSAGE_MODERATED',
    targetId: `${conversationId}:${messageId}`,
    targetUser: msg.sender_member_id,
    clientIp,
    severity: 'WARN',
    details: {
      conversation_id: conversationId,
      message_id: messageId,
      sender_role: msg.sender_role,
      reason: cleanReason,
      original_preview: String(msg.body || '').slice(0, 120),
    },
  });

  if (msg.sender_role === 'SELLER' && access.data.conversation.seller_id) {
    await applyTrustScoreChange(db, {
      entityType: 'SELLER',
      entityId: String(access.data.conversation.seller_id),
      delta: -8,
      reasonCode: 'CHAT_MSG_MODERATED',
      reasonText: `Message hidden by Administrator for violation (${cleanReason})`,
      counterpartyId: String(access.data.conversation.buyer_member_id || ''),
      refType: 'CHAT_MESSAGE',
      refId: String(messageId),
      actorId: actor.memberId,
      idempotencyKey: `chat_moderate:${conversationId}:${messageId}`,
    }).catch((err) => logTrustHookFailure('moderateHideMessageSeller', err, { conversationId, messageId }));
  } else if (msg.sender_role === 'BUYER' && msg.sender_member_id) {
    await applyTrustScoreChange(db, {
      entityType: 'MEMBER',
      entityId: String(msg.sender_member_id),
      delta: -8,
      reasonCode: 'CHAT_MSG_MODERATED',
      reasonText: `Message hidden by Administrator for violation (${cleanReason})`,
      counterpartyId: String(access.data.conversation.seller_id || ''),
      refType: 'CHAT_MESSAGE',
      refId: String(messageId),
      actorId: actor.memberId,
      idempotencyKey: `chat_moderate:${conversationId}:${messageId}`,
    }).catch((err) => logTrustHookFailure('moderateHideMessageBuyer', err, { conversationId, messageId }));
  }

  const updatedMsg = await db
    .prepare('SELECT * FROM chat_messages WHERE id = ? LIMIT 1')
    .bind(messageId)
    .first<ChatMessageRow>();
  const updatedConv = await getConversationWithParties(db, conversationId);

  return {
    ok: true,
    status: 200,
    data: {
      message: updatedMsg || { ...msg, body: MODERATED_MESSAGE_PLACEHOLDER, metadata_json: nextMetaJson },
      conversation: updatedConv || access.data.conversation,
    },
  };
}

export async function reportConversation(
  db: D1Database,
  actor: AccessContext,
  conversationId: string,
  reasonInput?: string
): Promise<ServiceOutcome<{ reported: boolean; message_id: number }>> {
  await ensureMessagingSchemaReady(db);

  if (actor.role === 'ADMIN') {
    return { ok: false, status: 400, error_code: 'ADMIN_CANNOT_REPORT', error: 'Administrators should lock the room directly instead of submitting a report.' };
  }

  const access = await assertConversationAccess(db, conversationId, actor, { write: false });
  if (!access.ok || !access.data) {
    return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
  }

  const cleanReason = sanitizeChatText(reasonInput).slice(0, 500) || 'Policy violation report';
  const nowIso = new Date().toISOString();
  const metaJson = JSON.stringify({
    action: 'REPORTED',
    reported_by_role: actor.role,
    reported_by_id: actor.memberId,
    reason: cleanReason,
  });

  const insertRes = await db
    .prepare(
      `INSERT INTO chat_messages (
        conversation_id, client_msg_id, sender_member_id, sender_role,
        sender_display_name, message_type, body, metadata_json,
        is_read_by_recipient, created_at
      ) VALUES (?, NULL, ?, ?, ?, 'SYSTEM', ?, ?, 1, ?)`
    )
    .bind(
      conversationId,
      actor.memberId,
      actor.role,
      actor.displayName || actor.role,
      `Conversation report submitted: ${cleanReason}`,
      metaJson,
      nowIso
    )
    .run();

  const sysId = Number(insertRes.meta?.last_row_id || 0);
  await db
    .prepare(
      `UPDATE chat_conversations
       SET updated_at = ?
       WHERE id = ?`
    )
    .bind(nowIso, conversationId)
    .run();

  return { ok: true, status: 201, data: { reported: true, message_id: sysId } };
}

export async function listBuyerConversations(
  db: D1Database,
  buyerMemberId: string,
  params: { channel?: string; search?: string; limit?: number }
): Promise<{ conversations: ChatConversationRow[]; total_unread: number }> {
  await ensureMessagingSchemaReady(db);
  const limit = Math.min(100, Math.max(1, Number(params.limit || 50)));
  const channelFilter = String(params.channel || 'all').toUpperCase();
  const search = String(params.search || '').trim().toLowerCase();

  let channelClause = "c.channel_type IN ('BUYER_SELLER', 'BUYER_ADMIN')";
  if (channelFilter === 'BUYER_SELLER' || channelFilter === 'SELLER') {
    channelClause = "c.channel_type = 'BUYER_SELLER'";
  } else if (channelFilter === 'BUYER_ADMIN' || channelFilter === 'ADMIN') {
    channelClause = "c.channel_type = 'BUYER_ADMIN'";
  }

  const rowsRes = await db
    .prepare(
      `SELECT c.id, c.channel_type, c.buyer_member_id, c.seller_id, c.participant_key,
              c.subject, c.context_order_id, c.context_product_id,
              c.last_message_id, c.last_message_preview, c.last_sender_role, c.last_message_at,
              c.buyer_unread_count, c.seller_unread_count, c.admin_unread_count,
              c.status, c.created_at, c.updated_at,
              s.name as seller_name, s.slug as seller_slug, s.avatar_url as seller_avatar_url
       FROM chat_conversations c
       LEFT JOIN sellers s ON s.id = c.seller_id
       WHERE c.buyer_member_id = ? AND ${channelClause}
       ORDER BY c.last_message_at DESC, c.updated_at DESC
       LIMIT ?`
    )
    .bind(buyerMemberId, limit)
    .all<any>();

  let list: ChatConversationRow[] = (rowsRes.results || []).map((r: any) => ({
    ...r,
    seller_avatar_url: safeImagePath(r.seller_avatar_url) || null,
  }));

  if (search) {
    list = list.filter(
      (c) =>
        String(c.seller_name || '').toLowerCase().includes(search) ||
        String(c.subject || '').toLowerCase().includes(search) ||
        String(c.last_message_preview || '').toLowerCase().includes(search)
    );
  }

  const unreadRow = await db
    .prepare(
      `SELECT COALESCE(SUM(buyer_unread_count), 0) as total_unread
       FROM chat_conversations
       WHERE buyer_member_id = ? AND channel_type IN ('BUYER_SELLER', 'BUYER_ADMIN')`
    )
    .bind(buyerMemberId)
    .first<{ total_unread?: number }>();

  return {
    conversations: list,
    total_unread: Number(unreadRow?.total_unread || 0),
  };
}

export async function listSellerConversations(
  db: D1Database,
  sellerId: string,
  subRole: string | undefined | null,
  params: { channel?: string; search?: string; limit?: number }
): Promise<{ conversations: ChatConversationRow[]; total_unread: number }> {
  await ensureMessagingSchemaReady(db);
  const limit = Math.min(100, Math.max(1, Number(params.limit || 50)));
  const normalized = normalizeSellerChatSubRole(subRole);
  const channelFilter = String(params.channel || 'all').toUpperCase();
  const search = String(params.search || '').trim().toLowerCase();

  let channelClause =
    normalized === 'VIEW_ORDERS'
      ? "c.channel_type = 'BUYER_SELLER'"
      : "c.channel_type IN ('BUYER_SELLER', 'SELLER_ADMIN')";

  if (channelFilter === 'BUYER_SELLER') {
    channelClause = "c.channel_type = 'BUYER_SELLER'";
  } else if (channelFilter === 'SELLER_ADMIN' && normalized !== 'VIEW_ORDERS') {
    channelClause = "c.channel_type = 'SELLER_ADMIN'";
  }

  const rowsRes = await db
    .prepare(
      `SELECT c.id, c.channel_type, c.buyer_member_id, c.seller_id, c.participant_key,
              c.subject, c.context_order_id, c.context_product_id,
              c.last_message_id, c.last_message_preview, c.last_sender_role, c.last_message_at,
              c.buyer_unread_count, c.seller_unread_count, c.admin_unread_count,
              c.status, c.created_at, c.updated_at,
              m.display_name as buyer_display_name, m.username as buyer_username
       FROM chat_conversations c
       LEFT JOIN members m ON m.id = c.buyer_member_id
       WHERE c.seller_id = ? AND ${channelClause}
       ORDER BY c.last_message_at DESC, c.updated_at DESC
       LIMIT ?`
    )
    .bind(sellerId, limit)
    .all<any>();

  let list: ChatConversationRow[] = (rowsRes.results || []).map((r: any) => ({
    ...r,
    buyer_name: r.buyer_display_name || r.buyer_username || null,
  }));

  if (search) {
    list = list.filter(
      (c) =>
        String(c.buyer_name || '').toLowerCase().includes(search) ||
        String(c.buyer_username || '').toLowerCase().includes(search) ||
        String(c.subject || '').toLowerCase().includes(search) ||
        String(c.last_message_preview || '').toLowerCase().includes(search)
    );
  }

  const unreadSql =
    normalized === 'VIEW_ORDERS'
      ? `SELECT COALESCE(SUM(seller_unread_count), 0) as total_unread
         FROM chat_conversations WHERE seller_id = ? AND channel_type = 'BUYER_SELLER'`
      : `SELECT COALESCE(SUM(seller_unread_count), 0) as total_unread
         FROM chat_conversations WHERE seller_id = ? AND channel_type IN ('BUYER_SELLER', 'SELLER_ADMIN')`;

  const unreadRow = await db.prepare(unreadSql).bind(sellerId).first<{ total_unread?: number }>();

  return {
    conversations: list,
    total_unread: Number(unreadRow?.total_unread || 0),
  };
}

export async function listAdminConversations(
  db: D1Database,
  params: { filter?: string; search?: string; limit?: number; statusFilter?: string },
  actor?: AccessContext
): Promise<{ conversations: ChatConversationRow[]; total_unread: number }> {
  await ensureMessagingSchemaReady(db);
  const limit = Math.min(120, Math.max(1, Number(params.limit || 60)));
  const filter = String(params.filter || 'ALL').toUpperCase();
  const statusFilter = String(params.statusFilter || 'ALL').toUpperCase();
  const search = String(params.search || '').trim().toLowerCase();

  let list: ChatConversationRow[] = [];

  if (filter === 'ALL_BUYER_SELLER') {
    const cfg = await getMessagingOversightConfig(db);
    const caps = resolveAdminCapabilities(actor, cfg);
    if (!caps.canViewAllBuyerSeller) {
      const unreadRow = await db
        .prepare(
          `SELECT COALESCE(SUM(admin_unread_count), 0) as total_unread
           FROM chat_conversations
           WHERE channel_type IN ('BUYER_ADMIN', 'SELLER_ADMIN')`
        )
        .first<{ total_unread?: number }>();
      return { conversations: [], total_unread: Number(unreadRow?.total_unread || 0) };
    }

    let whereClause = "c.channel_type = 'BUYER_SELLER'";
    if (statusFilter === 'OPEN' || statusFilter === 'BLOCKED') {
      whereClause += ` AND UPPER(c.status) = '${statusFilter}'`;
    }

    const res = await db
      .prepare(
        `SELECT c.id, c.channel_type, c.buyer_member_id, c.seller_id, c.participant_key,
                c.subject, c.context_order_id, c.context_product_id,
                c.last_message_id, c.last_message_preview, c.last_sender_role, c.last_message_at,
                c.buyer_unread_count, c.seller_unread_count, c.admin_unread_count,
                c.status, c.created_at, c.updated_at,
                m.display_name as buyer_display_name, m.username as buyer_username,
                s.name as seller_name, s.slug as seller_slug, s.avatar_url as seller_avatar_url
         FROM chat_conversations c
         LEFT JOIN members m ON m.id = c.buyer_member_id
         LEFT JOIN sellers s ON s.id = c.seller_id
         WHERE ${whereClause}
         ORDER BY c.last_message_at DESC, c.updated_at DESC
         LIMIT ?`
      )
      .bind(limit)
      .all<any>();

    list = (res.results || []).map((r: any) => ({
      ...r,
      buyer_name: r.buyer_display_name || r.buyer_username || null,
      seller_avatar_url: safeImagePath(r.seller_avatar_url) || null,
      read_only: true,
    }));
  } else if (filter === 'DISPUTE_AUDIT') {
    const res = await db
      .prepare(
        `SELECT DISTINCT c.id, c.channel_type, c.buyer_member_id, c.seller_id, c.participant_key,
                c.subject, c.context_order_id, c.context_product_id,
                c.last_message_id, c.last_message_preview, c.last_sender_role, c.last_message_at,
                c.buyer_unread_count, c.seller_unread_count, c.admin_unread_count,
                c.status, c.created_at, c.updated_at,
                m.display_name as buyer_display_name, m.username as buyer_username,
                s.name as seller_name, s.slug as seller_slug, s.avatar_url as seller_avatar_url
         FROM chat_conversations c
         LEFT JOIN members m ON m.id = c.buyer_member_id
         LEFT JOIN sellers s ON s.id = c.seller_id
         WHERE c.channel_type = 'BUYER_SELLER' AND (
           EXISTS (
             SELECT 1 FROM seller_disputes sd
             WHERE sd.buyer_member_id = c.buyer_member_id AND sd.seller_id = c.seller_id
               AND UPPER(sd.status) IN ('OPEN', 'PENDING', 'SELLER_RESPONDED')
           )
           OR EXISTS (
             SELECT 1 FROM seller_orders so
             WHERE so.buyer_member_id = c.buyer_member_id AND so.seller_id = c.seller_id
               AND UPPER(so.status) IN ('REPORTED', 'DISPUTED')
           )
           OR EXISTS (
             SELECT 1 FROM chat_messages cm
             WHERE cm.conversation_id = c.id AND cm.message_type = 'SYSTEM'
               AND cm.metadata_json LIKE '%"action":"REPORTED"%'
           )
         )
         ORDER BY c.last_message_at DESC, c.updated_at DESC
         LIMIT ?`
      )
      .bind(limit)
      .all<any>();

    list = (res.results || []).map((r: any) => ({
      ...r,
      buyer_name: r.buyer_display_name || r.buyer_username || null,
      seller_avatar_url: safeImagePath(r.seller_avatar_url) || null,
      read_only: true,
    }));
  } else {
    let whereClause = "c.channel_type IN ('BUYER_ADMIN', 'SELLER_ADMIN')";
    if (filter === 'BUYER_ADMIN') {
      whereClause = "c.channel_type = 'BUYER_ADMIN'";
    } else if (filter === 'SELLER_ADMIN') {
      whereClause = "c.channel_type = 'SELLER_ADMIN'";
    } else if (filter === 'UNREAD') {
      whereClause = "c.channel_type IN ('BUYER_ADMIN', 'SELLER_ADMIN') AND c.admin_unread_count > 0";
    }

    const res = await db
      .prepare(
        `SELECT c.id, c.channel_type, c.buyer_member_id, c.seller_id, c.participant_key,
                c.subject, c.context_order_id, c.context_product_id,
                c.last_message_id, c.last_message_preview, c.last_sender_role, c.last_message_at,
                c.buyer_unread_count, c.seller_unread_count, c.admin_unread_count,
                c.status, c.created_at, c.updated_at,
                m.display_name as buyer_display_name, m.username as buyer_username,
                s.name as seller_name, s.slug as seller_slug, s.avatar_url as seller_avatar_url
         FROM chat_conversations c
         LEFT JOIN members m ON m.id = c.buyer_member_id
         LEFT JOIN sellers s ON s.id = c.seller_id
         WHERE ${whereClause}
         ORDER BY c.last_message_at DESC, c.updated_at DESC
         LIMIT ?`
      )
      .bind(limit)
      .all<any>();

    list = (res.results || []).map((r: any) => ({
      ...r,
      buyer_name: r.buyer_display_name || r.buyer_username || null,
      seller_avatar_url: safeImagePath(r.seller_avatar_url) || null,
      read_only: false,
    }));
  }

  if (search) {
    list = list.filter(
      (c) =>
        String(c.buyer_name || '').toLowerCase().includes(search) ||
        String(c.buyer_username || '').toLowerCase().includes(search) ||
        String(c.seller_name || '').toLowerCase().includes(search) ||
        String(c.seller_slug || '').toLowerCase().includes(search) ||
        String(c.subject || '').toLowerCase().includes(search) ||
        String(c.last_message_preview || '').toLowerCase().includes(search)
    );
  }

  const unreadRow = await db
    .prepare(
      `SELECT COALESCE(SUM(admin_unread_count), 0) as total_unread
       FROM chat_conversations
       WHERE channel_type IN ('BUYER_ADMIN', 'SELLER_ADMIN')`
    )
    .first<{ total_unread?: number }>();

  return {
    conversations: list,
    total_unread: Number(unreadRow?.total_unread || 0),
  };
}

export async function getBuyerUnreadSummary(
  db: D1Database,
  buyerMemberId: string
): Promise<{ total_unread: number; latest_message_id: number; latest_at: string }> {
  await ensureMessagingSchemaReady(db);
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(buyer_unread_count), 0) as total_unread,
              COALESCE(MAX(last_message_id), 0) as latest_message_id,
              COALESCE(MAX(last_message_at), '') as latest_at
       FROM chat_conversations
       WHERE buyer_member_id = ? AND channel_type IN ('BUYER_SELLER', 'BUYER_ADMIN')`
    )
    .bind(buyerMemberId)
    .first<{ total_unread?: number; latest_message_id?: number; latest_at?: string }>();

  return {
    total_unread: Number(row?.total_unread || 0),
    latest_message_id: Number(row?.latest_message_id || 0),
    latest_at: String(row?.latest_at || ''),
  };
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

export interface ConversationContextPayload {
  orders: ConversationContextOrder[];
  products: ConversationContextProduct[];
  read_only: boolean;
  channel_type: ChatChannelType;
  partner_trust?: PartnerTrustSummary | null;
}

export async function getConversationContextItems(
  db: D1Database,
  actor: AccessContext,
  conversationId: string
): Promise<ServiceOutcome<ConversationContextPayload>> {
  await ensureMessagingSchemaReady(db);

  const access = await assertConversationAccess(db, conversationId, actor, { write: false });
  if (!access.ok || !access.data) {
    return { ok: false, status: access.status, error_code: access.error_code, error: access.error };
  }

  const conv = access.data.conversation;
  let ordersRes: { results?: any[] } = { results: [] };
  let productsRes: { results?: any[] } = { results: [] };

  const orderQueryPromise = (() => {
    if (conv.channel_type === 'BUYER_SELLER' && conv.buyer_member_id && conv.seller_id) {
      return db
        .prepare(
          `SELECT id, order_code, product_id, product_name, price_core, status, created_at
           FROM seller_orders
           WHERE buyer_member_id = ? AND seller_id = ?
           ORDER BY created_at DESC
           LIMIT 5`
        )
        .bind(conv.buyer_member_id, conv.seller_id)
        .all<any>()
        .catch(() => ({ results: [] }));
    }
    if (conv.channel_type === 'BUYER_ADMIN' && conv.buyer_member_id) {
      return db
        .prepare(
          `SELECT id, order_code, product_id, product_name, price_core, status, created_at
           FROM seller_orders
           WHERE buyer_member_id = ?
           ORDER BY created_at DESC
           LIMIT 5`
        )
        .bind(conv.buyer_member_id)
        .all<any>()
        .catch(() => ({ results: [] }));
    }
    if (conv.channel_type === 'SELLER_ADMIN' && conv.seller_id) {
      return db
        .prepare(
          `SELECT id, order_code, product_id, product_name, price_core, status, created_at
           FROM seller_orders
           WHERE seller_id = ?
           ORDER BY created_at DESC
           LIMIT 5`
        )
        .bind(conv.seller_id)
        .all<any>()
        .catch(() => ({ results: [] }));
    }
    return Promise.resolve({ results: [] });
  })();

  const productQueryPromise = (() => {
    if (conv.seller_id && (conv.channel_type === 'BUYER_SELLER' || conv.channel_type === 'SELLER_ADMIN')) {
      return db
        .prepare(
          `SELECT id, name, price_core, cover_url, images_json
           FROM seller_products
           WHERE seller_id = ? AND deleted_at IS NULL AND UPPER(status) = 'APPROVED'
           ORDER BY updated_at DESC, created_at DESC
           LIMIT 6`
        )
        .bind(conv.seller_id)
        .all<any>()
        .catch(() => ({ results: [] }));
    }
    return Promise.resolve({ results: [] });
  })();

  const partnerTrustPromise: Promise<PartnerTrustSummary | null> = (() => {
    if (conv.channel_type === 'BUYER_SELLER' && actor.role !== 'BUYER' && conv.buyer_member_id) {
      return getPartnerTrustSummary(db, { entityType: 'MEMBER', entityId: String(conv.buyer_member_id) }).catch(() => null);
    }
    if (conv.seller_id && (actor.role === 'BUYER' || conv.channel_type === 'SELLER_ADMIN')) {
      return getPartnerTrustSummary(db, { entityType: 'SELLER', entityId: String(conv.seller_id) }).catch(() => null);
    }
    return Promise.resolve(null);
  })();

  let partnerTrust: PartnerTrustSummary | null = null;
  [ordersRes, productsRes, partnerTrust] = await Promise.all([orderQueryPromise, productQueryPromise, partnerTrustPromise]);

  const orders: ConversationContextOrder[] = (ordersRes.results || []).map((row: any) => ({
    id: String(row.id),
    order_code: String(row.order_code || row.id),
    product_id: String(row.product_id || ''),
    product_name: String(row.product_name || ''),
    price_core: Number(row.price_core || 0),
    status: String(row.status || ''),
    created_at: String(row.created_at || ''),
  }));

  const products: ConversationContextProduct[] = (productsRes.results || []).map((row: any) => ({
    id: String(row.id),
    seller_slug: conv.seller_slug ? String(conv.seller_slug) : undefined,
    name: String(row.name || ''),
    price_core: Number(row.price_core || 0),
    image_url: firstProductImage(row),
  }));

  return {
    ok: true,
    status: 200,
    data: {
      orders,
      products,
      read_only: access.data.readOnly,
      channel_type: conv.channel_type,
      partner_trust: partnerTrust,
    },
  };
}
