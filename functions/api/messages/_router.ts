import { authenticateCaller } from '../../services/auth_service';
import { verifyAdminAuth, hasScope } from '../../services/mission_service';
import { verifyStoreApiAccess } from '../../services/store_api_service';
import { extractUserAiKeyFromRequest } from '../../services/user_ai_api_service';
import {
  AccessContext,
  MESSAGING_NO_STORE_HEADERS,
  blockConversation,
  checkSellerRoleForChannel,
  ensureMessagingSchemaReady,
  getBuyerUnreadSummary,
  getConversationContextItems,
  getMessagingOversightConfig,
  jsonNoStore,
  listAdminConversations,
  listBuyerConversations,
  listConversationMessages,
  listSellerConversations,
  markConversationRead,
  moderateHideMessage,
  normalizeSellerChatSubRole,
  openOrCreateConversation,
  reportConversation,
  resolveAdminCapabilities,
  sendChatMessage,
  unblockConversation,
  updateMessagingOversightConfig,
} from '../../services/messaging_service';
import { handleSupportChatAi } from '../../services/gemini_ai_service';

export type PortalMessagingRole = 'BUYER' | 'SELLER' | 'ADMIN';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  GEMINI_API_KEY?: string;
  AI_API_KEY?: string;
  GEMINI_MODEL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

async function resolveActor(
  portalRole: PortalMessagingRole,
  request: Request,
  env: Env
): Promise<{ ok: true; actor: AccessContext } | { ok: false; response: Response }> {
  const authHeader = request.headers.get('Authorization') || '';
  const userAiKeyToken = extractUserAiKeyFromRequest(request);
  const token = userAiKeyToken || authHeader.replace(/^Bearer\s+/i, '').trim();

  if (portalRole === 'BUYER') {
    if (!token) {
      return {
        ok: false,
        response: jsonNoStore(
          { success: false, error_code: 'UNAUTHORIZED', error: 'Please sign in to use messaging.' },
          401
        ),
      };
    }
    const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET, { requiredScope: 'messages' });
    if (!auth.authenticated || !auth.member) {
      const status = auth.required_scope ? 403 : 401;
      return {
        ok: false,
        response: jsonNoStore(
          { success: false, error_code: auth.required_scope ? 'MISSING_SCOPE' : 'UNAUTHORIZED', error: auth.error || 'Session is invalid or expired.' },
          status
        ),
      };
    }
    return {
      ok: true,
      actor: {
        role: 'BUYER',
        memberId: String(auth.member.id),
        displayName: String(auth.member.display_name || auth.member.username || 'Customer'),
      },
    };
  }

  if (portalRole === 'SELLER') {
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return {
        ok: false,
        response: jsonNoStore(
          {
            success: false,
            error_code: storeAuth.status === 429 ? 'RATE_LIMITED' : 'STORE_UNAUTHORIZED',
            error: storeAuth.error || 'Valid store access permission is required.',
          },
          storeAuth.status || 401
        ),
      };
    }
    const subRole = normalizeSellerChatSubRole(storeAuth.role);
    const roleCheck = checkSellerRoleForChannel(subRole, null);
    if (!roleCheck.allowed) {
      return {
        ok: false,
        response: jsonNoStore(
          { success: false, error_code: roleCheck.error_code, error: roleCheck.error },
          403
        ),
      };
    }
    return {
      ok: true,
      actor: {
        role: 'SELLER',
        memberId: String(storeAuth.memberId || storeAuth.member?.id || storeAuth.seller.owner_member_id || storeAuth.seller.id),
        displayName: String(storeAuth.seller.name || storeAuth.seller.slug || 'Store'),
        sellerId: String(storeAuth.seller.id),
        sellerSubRole: subRole,
      },
    };
  }

  // ADMIN
  const hasAnyCredential = Boolean(
    token ||
      request.headers.get('X-Api-Key') ||
      request.headers.get('X-Admin-Key') ||
      request.headers.get('X-Sync-Key') ||
      request.headers.get('x-admin-sync-key')
  );
  const adminAuth = await verifyAdminAuth(request, env as any, 'MESSAGES_MANAGE');
  if (!adminAuth.authorized) {
    return {
      ok: false,
      response: jsonNoStore(
        {
          success: false,
          error_code: hasAnyCredential ? 'FORBIDDEN_ADMIN_SCOPE' : 'ADMIN_UNAUTHORIZED',
          error: adminAuth.error || 'Administrator permission (MESSAGES_MANAGE) is required.',
        },
        hasAnyCredential ? 403 : 401
      ),
    };
  }

  return {
    ok: true,
    actor: {
      role: 'ADMIN',
      memberId: String(adminAuth.adminId || 'admin'),
      displayName: String(adminAuth.adminName || 'Platform Support'),
      adminRole: adminAuth.adminRole,
      isSuperAdminOwner: Boolean(adminAuth.isSuperAdminOwner) || hasScope(adminAuth.scope, 'MESSAGES_OVERSIGHT'),
    },
  };
}

export async function handlePortalMessagingRequest(
  portalRole: PortalMessagingRole,
  context: { request: Request; env: Env; waitUntil?: (p: Promise<any>) => void },
  segments: string[]
): Promise<Response> {
  const { request, env, waitUntil } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: MESSAGING_NO_STORE_HEADERS });
  }

  try {
    if (!env.DB) {
      return jsonNoStore({ success: false, error_code: 'DB_UNAVAILABLE', error: 'D1 Database is not ready.' }, 500);
    }

    // Verify authentication BEFORE running ensureMessagingSchemaReady to avoid wasting D1 queries on 401/403 requests
    const authRes = await resolveActor(portalRole, request, env);
    if (!authRes.ok) {
      return authRes.response;
    }

    await ensureMessagingSchemaReady(env.DB);
    const actor = authRes.actor;
    const url = new URL(request.url);
    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
      '';

    // 0. ADMIN Oversight Setting (GET / PUT .../oversight-setting)
    if (portalRole === 'ADMIN' && segments.length === 1 && segments[0] === 'oversight-setting') {
      if (method === 'GET') {
        const config = await getMessagingOversightConfig(env.DB);
        const capabilities = resolveAdminCapabilities(actor, config);
        return jsonNoStore({ success: true, config, capabilities });
      }
      if (method === 'PUT') {
        const body: any = await request.json().catch(() => ({}));
        const outcome = await updateMessagingOversightConfig(
          env.DB,
          actor,
          {
            enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
            adminPermissions: body.adminPermissions || body.admin_permissions,
          },
          clientIp
        );
        if (!outcome.ok) {
          return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
        }
        return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
      }
    }

    // 1. GET .../unread-summary
    if (method === 'GET' && segments.length === 1 && segments[0] === 'unread-summary') {
      if (actor.role === 'BUYER') {
        const summary = await getBuyerUnreadSummary(env.DB, actor.memberId);
        return jsonNoStore({ success: true, ...summary });
      }
      if (actor.role === 'SELLER' && actor.sellerId) {
        const listRes = await listSellerConversations(env.DB, actor.sellerId, actor.sellerSubRole, { limit: 1 });
        return jsonNoStore({
          success: true,
          total_unread: listRes.total_unread,
          latest_message_id: listRes.conversations[0]?.last_message_id || 0,
          latest_at: listRes.conversations[0]?.last_message_at || '',
        });
      }
      const adminRes = await listAdminConversations(env.DB, { limit: 1 });
      return jsonNoStore({
        success: true,
        total_unread: adminRes.total_unread,
        latest_message_id: adminRes.conversations[0]?.last_message_id || 0,
        latest_at: adminRes.conversations[0]?.last_message_at || '',
      });
    }

    // 2. GET .../conversations
    if (method === 'GET' && segments.length === 1 && segments[0] === 'conversations') {
      const search = url.searchParams.get('search') || '';
      const limit = Number(url.searchParams.get('limit') || 50);

      if (actor.role === 'BUYER') {
        const channel = url.searchParams.get('channel') || 'all';
        const res = await listBuyerConversations(env.DB, actor.memberId, { channel, search, limit });
        return jsonNoStore({ success: true, ...res });
      }
      if (actor.role === 'SELLER' && actor.sellerId) {
        const channel = url.searchParams.get('channel') || 'all';
        const res = await listSellerConversations(env.DB, actor.sellerId, actor.sellerSubRole, { channel, search, limit });
        return jsonNoStore({ success: true, ...res });
      }
      const filter = url.searchParams.get('filter') || 'ALL';
      const statusFilter = url.searchParams.get('status') || 'ALL';
      const res = await listAdminConversations(env.DB, { filter, search, limit, statusFilter }, actor);
      return jsonNoStore({ success: true, ...res });
    }

    // 3. POST .../conversations
    if (method === 'POST' && segments.length === 1 && segments[0] === 'conversations') {
      const body: any = await request.json().catch(() => ({}));
      const modeRaw = String(body.mode || '').toUpperCase();
      const mode: 'SELLER' | 'ADMIN' | 'BUYER' =
        modeRaw === 'ADMIN' ? 'ADMIN' : modeRaw === 'BUYER' ? 'BUYER' : actor.role === 'SELLER' ? 'BUYER' : 'SELLER';

      const outcome = await openOrCreateConversation(env.DB, actor, {
        mode,
        sellerId: body.seller_id || body.sellerId,
        sellerSlug: body.seller_slug || body.sellerSlug,
        buyerMemberId: body.buyer_member_id || body.buyerMemberId,
        productId: body.product_id || body.productId,
        orderId: body.order_id || body.orderId,
        initialMessage: body.initial_message || body.initialMessage,
        clientMsgId: body.client_msg_id || body.clientMsgId,
      });

      if (!outcome.ok) {
        return jsonNoStore(
          { success: false, error_code: outcome.error_code, error: outcome.error, retry_after: outcome.retry_after },
          outcome.status,
          outcome.status === 429 && outcome.retry_after ? { 'Retry-After': String(outcome.retry_after) } : undefined
        );
      }
      if (
        (actor.role === 'BUYER' || actor.role === 'SELLER') &&
        mode === 'ADMIN' &&
        (body.initial_message || body.initialMessage) &&
        (outcome.data as any)?.conversation?.id
      ) {
        const aiTask = handleSupportChatAi({
          env: env as any,
          conversationId: String((outcome.data as any).conversation.id),
          triggerRole: actor.role,
          triggerMessageId: (outcome.data as any)?.message?.id,
          waitUntil,
        }).catch((e) => console.warn('[AI CSKH initial trigger warning]', e?.message));
        if (typeof waitUntil === 'function') {
          waitUntil(aiTask);
        }
      }
      if (
        actor.role === 'BUYER' &&
        mode === 'SELLER' &&
        (outcome.data as any)?.conversation?.seller_id &&
        (outcome.data as any)?.message?.id
      ) {
        try {
          const { enqueueSellerEventWebhook } = await import('../../services/seller_event_webhook_service');
          enqueueSellerEventWebhook({
            db: env.DB,
            env: env as any,
            ctx: typeof waitUntil === 'function' ? { waitUntil } : null,
            sellerId: String((outcome.data as any).conversation.seller_id),
            eventType: 'message.received',
            data: {
              conversation_id: String((outcome.data as any).conversation.id || ''),
              message_id: (outcome.data as any).message.id,
              sender_role: 'BUYER',
              preview: String(body.initial_message || body.initialMessage || '').slice(0, 140),
            },
          });
        } catch {}
      }
      return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
    }

    // 4. Routes on a specific conversation: .../conversations/:id/:action
    if (segments.length === 3 && segments[0] === 'conversations') {
      const conversationId = decodeURIComponent(segments[1]);
      const action = segments[2];

      if (action === 'messages') {
        if (method === 'GET') {
          const afterId = Number(url.searchParams.get('after_id') || 0);
          const beforeId = Number(url.searchParams.get('before_id') || 0);
          const limit = Number(url.searchParams.get('limit') || 40);
          const outcome = await listConversationMessages(env.DB, actor, conversationId, { afterId, beforeId, limit });
          if (!outcome.ok) {
            return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
          }
          return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
        }

        if (method === 'POST') {
          const body: any = await request.json().catch(() => ({}));
          const outcome = await sendChatMessage(env.DB, actor, conversationId, {
            body: body.body || body.message || '',
            clientMsgId: body.client_msg_id || body.clientMsgId,
            messageType: body.message_type,
            contextProductId: body.context_product_id || body.product_id,
            contextOrderId: body.context_order_id || body.order_id,
            contextPeerOfferId: body.context_peer_offer_id || body.peer_offer_id,
          });
          if (!outcome.ok) {
            return jsonNoStore(
              { success: false, error_code: outcome.error_code, error: outcome.error, retry_after: outcome.retry_after },
              outcome.status,
              outcome.status === 429 && outcome.retry_after ? { 'Retry-After': String(outcome.retry_after) } : undefined
            );
          }
          const convRow: any = (outcome.data as any)?.conversation;
          if (
            (actor.role === 'BUYER' || actor.role === 'SELLER') &&
            convRow &&
            (convRow.channel_type === 'BUYER_ADMIN' || convRow.channel_type === 'SELLER_ADMIN')
          ) {
            const aiTask = handleSupportChatAi({
              env: env as any,
              conversationId,
              triggerRole: actor.role,
              triggerMessageId: (outcome.data as any)?.message?.id,
              waitUntil,
            }).catch((e) => console.warn('[AI CSKH message trigger warning]', e?.message));
            if (typeof waitUntil === 'function') {
              waitUntil(aiTask);
            }
          }
          if (convRow) {
            const recipientMemberId =
              actor.role === 'BUYER'
                ? String(convRow.seller_owner_member_id || '')
                : String(convRow.buyer_member_id || '');
            if (recipientMemberId && recipientMemberId !== String(actor.memberId || '')) {
              const pushTask = import('../../services/web_push_vapid_service')
                .then(({ isWebPushConfigured, sendWebPushToMember }) => {
                  if (!isWebPushConfigured(env)) return;
                  return sendWebPushToMember(env.DB, env, recipientMemberId, {
                    title: 'New message on Pine Universal Mall',
                    body: String(body.body || body.message || '').slice(0, 120),
                    url: '/messages',
                    tag: `chat-${conversationId}`,
                  });
                })
                .catch(() => {});
              if (typeof waitUntil === 'function') {
                waitUntil(pushTask);
              } else {
                void pushTask;
              }
            }
            if (actor.role === 'BUYER' && convRow.seller_id && !(outcome.data as any)?.deduplicated) {
              try {
                const { enqueueSellerEventWebhook } = await import('../../services/seller_event_webhook_service');
                enqueueSellerEventWebhook({
                  db: env.DB,
                  env: env as any,
                  ctx: typeof waitUntil === 'function' ? { waitUntil } : null,
                  sellerId: String(convRow.seller_id),
                  eventType: 'message.received',
                  data: {
                    conversation_id: conversationId,
                    message_id: (outcome.data as any)?.message?.id ?? null,
                    sender_role: 'BUYER',
                    preview: String(body.body || body.message || '').slice(0, 140),
                  },
                });
              } catch {}
            }
          }
          return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
        }
      }

      if (action === 'context' && method === 'GET') {
        const outcome = await getConversationContextItems(env.DB, actor, conversationId);
        if (!outcome.ok) {
          return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
        }
        return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
      }

      if (action === 'read' && method === 'POST') {
        const outcome = await markConversationRead(env.DB, actor, conversationId);
        if (!outcome.ok) {
          return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
        }
        return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
      }

      if (action === 'block' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const outcome = await blockConversation(env.DB, actor, conversationId, body.reason, clientIp);
        if (!outcome.ok) {
          return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
        }
        return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
      }

      if (action === 'unblock' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const outcome = await unblockConversation(env.DB, actor, conversationId, body.reason, clientIp);
        if (!outcome.ok) {
          return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
        }
        return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
      }

      if (action === 'report' && method === 'POST') {
        const body: any = await request.json().catch(() => ({}));
        const outcome = await reportConversation(env.DB, actor, conversationId, body.reason);
        if (!outcome.ok) {
          return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
        }
        return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
      }
    }

    // 5. Moderate / hide specific violating message: POST .../conversations/:id/messages/:msgId/moderate
    if (
      method === 'POST' &&
      segments.length === 5 &&
      segments[0] === 'conversations' &&
      segments[2] === 'messages' &&
      segments[4] === 'moderate'
    ) {
      const conversationId = decodeURIComponent(segments[1]);
      const messageId = Number(segments[3] || 0);
      const body: any = await request.json().catch(() => ({}));
      const outcome = await moderateHideMessage(env.DB, actor, conversationId, messageId, body.reason, clientIp);
      if (!outcome.ok) {
        return jsonNoStore({ success: false, error_code: outcome.error_code, error: outcome.error }, outcome.status);
      }
      return jsonNoStore({ success: true, ...outcome.data }, outcome.status);
    }

    return jsonNoStore({ success: false, error_code: 'NOT_FOUND', error: 'Messaging endpoint not found.' }, 404);
  } catch (err: any) {
    console.error(`[Messaging ${portalRole} error]`, err?.message || err);
    return jsonNoStore(
      { success: false, error_code: 'MESSAGING_INTERNAL_ERROR', error: err?.message || 'Messaging server error.' },
      500
    );
  }
}
