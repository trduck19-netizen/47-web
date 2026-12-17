/**
 * Seller Outbound Event Webhooks API Route (`/api/seller/event-webhook`)
 * - GET    /api/seller/event-webhook -> masked config + last 20 delivery logs
 * - PUT    /api/seller/event-webhook -> upsert URL/events/is_active (+ optional rotate_secret)
 * - POST   /api/seller/event-webhook -> send live signed test event (`webhook.test`)
 * - DELETE /api/seller/event-webhook -> delete webhook config
 *
 * Security:
 * - Strictly requires an interactive Seller Owner Web session (`auth.authType === 'MEMBER_SESSION'`).
 * - Blocks Store API Keys (`wcg_sk_*`), Third-Party Tokens, and Personal User AI Keys (`wcg_ai_usr_*`) with `403 INTERACTIVE_SESSION_REQUIRED`.
 */
import { verifyStoreApiAccess } from '../../services/store_api_service';
import { extractUserAiKeyFromRequest } from '../../services/user_ai_api_service';
import {
  SELLER_EVENT_WEBHOOK_TYPES,
  deleteSellerEventWebhook,
  dispatchSellerEventWebhook,
  getSellerEventWebhookWithLogs,
  upsertSellerEventWebhook,
} from '../../services/seller_event_webhook_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Seller-Id',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

async function requireInteractiveSellerSession(
  request: Request,
  env: Env
): Promise<{ ok: true; sellerId: string; sellerName: string } | { ok: false; response: Response }> {
  if (!env?.DB) {
    return {
      ok: false,
      response: jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503),
    };
  }

  // Hard-block User AI Keys and Store API Keys up front
  const storeKeyHdr = (request.headers.get('X-Store-Key') || request.headers.get('x-store-key') || '').trim();
  const bearerTok = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (
    extractUserAiKeyFromRequest(request) ||
    storeKeyHdr.length > 0 ||
    bearerTok.startsWith('wcg_sk_') ||
    bearerTok.startsWith('wcg_app_tok_') ||
    bearerTok.startsWith('wcg_ai_usr_')
  ) {
    return {
      ok: false,
      response: jsonRes(
        {
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'INTERACTIVE_SESSION_REQUIRED: Outbound event webhooks can only be managed from an interactive web session.',
        },
        403
      ),
    };
  }

  const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!auth.authorized || !auth.seller) {
    return {
      ok: false,
      response: jsonRes(
        {
          success: false,
          code: auth.errorCode || auth.code || 'UNAUTHORIZED',
          error: auth.error || 'Unauthorized.',
        },
        auth.status || 401
      ),
    };
  }
  if (auth.authType !== 'MEMBER_SESSION') {
    return {
      ok: false,
      response: jsonRes(
        {
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'INTERACTIVE_SESSION_REQUIRED: Interactive web session is required to manage outbound event webhooks.',
        },
        403
      ),
    };
  }

  return { ok: true, sellerId: String(auth.seller.id), sellerName: String(auth.seller.name || auth.seller.slug || '') };
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await requireInteractiveSellerSession(request, env);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const limitParam = Number(url.searchParams.get('logs_limit') || 20);
  const data = await getSellerEventWebhookWithLogs(env.DB, auth.sellerId, Number.isFinite(limitParam) ? limitParam : 20);
  return jsonRes({
    success: true,
    supported_events: [...SELLER_EVENT_WEBHOOK_TYPES],
    webhook: data.webhook,
    logs: data.logs,
  });
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await requireInteractiveSellerSession(request, env);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as Record<string, any> | null;
  if (!body || typeof body !== 'object') {
    return jsonRes({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON request body.' }, 400);
  }

  const reqHost = new URL(request.url).hostname;
  const res = await upsertSellerEventWebhook({
    db: env.DB,
    env,
    sellerId: auth.sellerId,
    targetUrl: String(body.target_url || ''),
    events: body.events,
    isActive: body.is_active !== undefined ? Boolean(body.is_active) : true,
    rotateSecret: Boolean(body.rotate_secret),
    requestHost: reqHost,
  });

  if (!res.ok) {
    return jsonRes({ success: false, code: res.code, error: res.error }, res.status);
  }

  const logsData = await getSellerEventWebhookWithLogs(env.DB, auth.sellerId, 10);
  return jsonRes({
    success: true,
    created: res.created,
    rotated: res.rotated,
    ...(res.signing_secret ? { signing_secret: res.signing_secret } : {}),
    webhook: res.webhook,
    logs: logsData.logs,
  });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await requireInteractiveSellerSession(request, env);
  if (!auth.ok) return auth.response;

  const reqHost = new URL(request.url).hostname;
  const testRes = await dispatchSellerEventWebhook({
    db: env.DB,
    env,
    sellerId: auth.sellerId,
    eventType: 'webhook.test',
    data: {
      message: 'Test ping from Universal Mall Seller Event Webhooks',
      seller_name: auth.sellerName,
      sent_at: new Date().toISOString(),
    },
    isManualTest: true,
    requestHost: reqHost,
  });

  if (!testRes.dispatched && testRes.skippedReason === 'NOT_CONFIGURED') {
    return jsonRes(
      { success: false, code: 'WEBHOOK_NOT_CONFIGURED', error: 'Configure and save a webhook URL before testing.' },
      404
    );
  }

  const fresh = await getSellerEventWebhookWithLogs(env.DB, auth.sellerId, 10);
  return jsonRes({
    success: testRes.delivered,
    test_result: testRes,
    webhook: fresh.webhook,
    logs: fresh.logs,
  });
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await requireInteractiveSellerSession(request, env);
  if (!auth.ok) return auth.response;

  const res = await deleteSellerEventWebhook(env.DB, auth.sellerId);
  return jsonRes({
    success: true,
    deleted: res.deleted,
  });
};
