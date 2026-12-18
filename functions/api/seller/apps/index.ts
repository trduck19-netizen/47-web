import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { secureRandomFloat } from '../../../services/secure_random';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: List authorized apps and available ecosystem apps
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in or provide a valid API key.' }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = auth.seller.id;

    // Apps already authorized for this store
    const authsRes = await env.DB
      .prepare(`
        SELECT id, seller_id, app_id, app_name, token_prefix, scope, status, call_count, last_used_at, last_used_endpoint, approved_at, revoked_at, created_at
        FROM seller_app_authorizations
        WHERE seller_id = ?
        ORDER BY created_at DESC
      `)
      .bind(sellerId)
      .all<any>();

    // Registered apps across the marketplace ecosystem
    const appsRes = await env.DB
      .prepare('SELECT id, app_name, app_url, description, developer_email, created_at FROM seller_third_party_apps ORDER BY app_name ASC LIMIT 50')
      .all<any>();

    return new Response(
      JSON.stringify({
        success: true,
        authorizations: authsRes.results || [],
        available_apps: appsRes.results || [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// POST: Register an app or submit a link request — requires Store Owner (OWNER) authentication
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Please sign in as Store Owner or provide a valid API key.' }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body.action || 'REGISTER_APP').toUpperCase().trim();

    // 1. Register a third-party app on the platform
    if (action === 'REGISTER_APP') {
      const appName = String(body.app_name || '').trim();
      const appUrl = String(body.app_url || '').trim();
      const description = String(body.description || '').trim();
      const developerEmail = String(body.developer_email || '').trim();

      if (!appName) {
        return new Response(
          JSON.stringify({ success: false, error: 'Please provide an application name (app_name).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const appId = `app_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
      const nowIso = new Date().toISOString();

      await env.DB
        .prepare(`
          INSERT INTO seller_third_party_apps (id, app_name, app_url, description, developer_email, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .bind(appId, appName, appUrl, description, developerEmail, nowIso)
        .run();

      return new Response(
        JSON.stringify({
          success: true,
          message: `App "${appName}" has been registered on Universal Mall.`,
          app: {
            id: appId,
            app_name: appName,
            app_url: appUrl,
            description,
            developer_email: developerEmail,
            created_at: nowIso,
          },
        }),
        { status: 201, headers: CORS_HEADERS }
      );
    }

    // 2. Create a link request for the currently authenticated store
    if (action === 'REQUEST_LINK') {
      const targetSellerSlug = String(body.seller_slug || '').trim();
      const targetSellerId = String(body.seller_id || '').trim();
      const appId = String(body.app_id || '').trim();
      const appName = String(body.app_name || '').trim();
      const requestedScope = String(body.scope || 'FULL').toUpperCase().trim();
      const allowedScopes = ['FULL', 'READ_ONLY', 'PRODUCTS_ONLY', 'ORDERS_ONLY'];

      if (!appId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Please provide app_id to create a link request.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if (!allowedScopes.includes(requestedScope)) {
        return new Response(
          JSON.stringify({ success: false, error: `Invalid scope (${requestedScope}).` }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      if ((targetSellerId && targetSellerId !== auth.seller.id) || (targetSellerSlug && targetSellerSlug !== auth.seller.slug)) {
        return new Response(
          JSON.stringify({ success: false, error: 'Access denied: Cannot submit a link request on behalf of another store.' }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      const seller = auth.seller;
      const authId = `auth_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
      const nowIso = new Date().toISOString();

      await env.DB
        .prepare(`
          INSERT INTO seller_app_authorizations (id, seller_id, app_id, app_name, token_hash, token_prefix, scope, status, call_count, created_at)
          VALUES (?, ?, ?, ?, ?, '', ?, 'PENDING', 0, ?)
        `)
        .bind(authId, seller.id, appId, appName || 'Linked App', `pending_${authId}`, requestedScope, nowIso)
        .run();

      return new Response(
        JSON.stringify({
          success: true,
          message: `Link request submitted to store "${seller.name}". Awaiting store owner review.`,
          authorization_id: authId,
          seller_id: seller.id,
          seller_name: seller.name,
          status: 'PENDING',
        }),
        { status: 201, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Invalid action. Please choose REGISTER_APP or REQUEST_LINK.' }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
