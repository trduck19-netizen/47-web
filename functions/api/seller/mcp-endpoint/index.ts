/**
 * Seller Remote MCP Endpoint Configuration & Operations API (Wave 4.5)
 * Routes:
 * - GET    /api/seller/mcp-endpoint
 * - PUT    /api/seller/mcp-endpoint
 * - POST   /api/seller/mcp-endpoint/verify
 * - POST   /api/seller/mcp-endpoint/sync-inventory
 * - DELETE /api/seller/mcp-endpoint
 *
 * Security (ISSUE-424): Auth & RBAC (401/403) ALWAYS runs BEFORE any feature/config check.
 * Mutations require interactive Web Seller session (blocks both wcg_sk_* and wcg_uak_*).
 */
import { extractUserAiKeyFromRequest } from '../../../services/user_ai_api_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import {
  getSellerRemoteMcpEndpoint,
  saveSellerRemoteMcpEndpoint,
  syncSellerRemoteMcpInventory,
  verifySellerRemoteMcpEndpoint,
} from '../../../services/seller_remote_mcp_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-Api-Key',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export async function handleSellerRemoteMcpEndpointRequest(
  context: { request: Request; env: any },
  subSegs: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // 1. ISSUE-424: Auth/RBAC FIRST before any DB/config check
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRes(
      {
        success: false,
        code: 'USER_API_KEY_FORBIDDEN',
        error: 'Personal User AI Keys cannot access Seller Remote MCP endpoint settings.',
      },
      403
    );
  }

  const auth = await verifyStoreApiAccess(request, env, { requiredRole: 'OWNER' });
  if (!auth.authorized || !auth.seller) {
    return jsonRes(
      {
        success: false,
        code: auth.errorCode || auth.code || 'UNAUTHORIZED',
        error: auth.error || 'Unauthorized',
      },
      auth.status || 401
    );
  }
  if (auth.authType === 'USER_API_KEY') {
    return jsonRes({ success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Forbidden' }, 403);
  }
  if (method !== 'GET' && auth.authType !== 'MEMBER_SESSION') {
    return jsonRes(
      {
        success: false,
        code: 'INTERACTIVE_SESSION_REQUIRED',
        error: 'Interactive seller Web session required to modify or trigger Remote MCP endpoint.',
      },
      403
    );
  }

  const db = env?.DB as D1Database | undefined;
  if (!db) {
    return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable' }, 503);
  }

  const sellerId = String(auth.seller.id);
  const action = (subSegs[0] || '').toLowerCase();

  // GET /api/seller/mcp-endpoint
  if (method === 'GET' && !action) {
    const endpoint = await getSellerRemoteMcpEndpoint(db, sellerId);
    const logsRes = await db
      .prepare(
        `SELECT id, tool_name, idempotency_key, order_id, http_status, duration_ms, outcome, error_summary, created_at
         FROM seller_mcp_call_logs
         WHERE seller_id = ?
         ORDER BY created_at DESC
         LIMIT 20`
      )
      .bind(sellerId)
      .all<any>()
      .catch(() => ({ results: [] }));

    if (!endpoint) {
      return jsonRes({
        success: true,
        seller_id: sellerId,
        endpoint: null,
        logs: logsRes?.results || [],
        starter_template_url: '/templates/seller-mcp-starter.mjs',
      });
    }
    const { secret_encrypted: _secretHidden, ...publicEndpoint } = endpoint;
    return jsonRes({
      success: true,
      seller_id: sellerId,
      endpoint: { ...publicEndpoint, secret_configured: Boolean(endpoint.secret_encrypted) },
      logs: logsRes?.results || [],
      starter_template_url: '/templates/seller-mcp-starter.mjs',
    });
  }

  // PUT /api/seller/mcp-endpoint
  if (method === 'PUT' && !action) {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return jsonRes({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON body' }, 400);
    }
    const saved = await saveSellerRemoteMcpEndpoint({
      db,
      env,
      sellerId,
      endpointUrl: String(body.endpoint_url || '').trim(),
      capabilities: body.enabled_capabilities,
      rotateSecret: Boolean(body.rotate_secret),
      customSecret: body.signing_secret ? String(body.signing_secret).trim() : undefined,
      skipDnsCheck: Boolean(env?.__SKIP_REMOTE_MCP_DNS_CHECK),
    });
    if (!saved.ok) {
      return jsonRes({ success: false, code: saved.code, error: saved.error }, saved.status);
    }
    return jsonRes({
      success: true,
      endpoint: saved.endpoint,
      ...(saved.raw_secret ? { raw_secret: saved.raw_secret } : {}),
    });
  }

  // POST /api/seller/mcp-endpoint/verify
  if (method === 'POST' && action === 'verify') {
    const res = await verifySellerRemoteMcpEndpoint({
      db,
      env,
      sellerId,
      fetchImpl: env?.__REMOTE_MCP_FETCH_IMPL,
      skipDnsCheck: Boolean(env?.__SKIP_REMOTE_MCP_DNS_CHECK),
    });
    if (!res.ok) {
      return jsonRes({ success: false, code: res.code, error: res.message }, 400);
    }
    return jsonRes({ success: true, ...res });
  }

  // POST /api/seller/mcp-endpoint/sync-inventory
  if (method === 'POST' && action === 'sync-inventory') {
    const res = await syncSellerRemoteMcpInventory({
      db,
      env,
      sellerId,
      fetchImpl: env?.__REMOTE_MCP_FETCH_IMPL,
      skipDnsCheck: Boolean(env?.__SKIP_REMOTE_MCP_DNS_CHECK),
    });
    if (!res.ok) {
      return jsonRes({ success: false, code: res.code, error: res.message }, 400);
    }
    return jsonRes({ success: true, ...res });
  }

  // DELETE /api/seller/mcp-endpoint
  if (method === 'DELETE' && !action) {
    await db.prepare('DELETE FROM seller_mcp_endpoints WHERE seller_id = ?').bind(sellerId).run();
    return jsonRes({ success: true, deleted: true });
  }

  return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
}
