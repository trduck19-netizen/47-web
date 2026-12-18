import { ensureSchemaUpgrades } from '../../../services/d1_service';
import {
  verifyStoreApiAccess,
  generateStoreApiKey,
  generateSecureSellerApiKeyId,
  normalizeSellerKeyScopeInput,
  parseSellerKeyScopes,
} from '../../../services/store_api_service';
import { computeSha256 } from '../../../services/mission_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-Device-Id',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: List store API keys + recent call logs
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Please sign in or provide a valid API key.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = auth.seller.id;

    // Fetch API keys + active device counts (NEVER return key_hash)
    const keysRes = await env.DB
      .prepare(`
        SELECT
          k.id, k.seller_id, k.name, k.key_prefix, k.scope,
          COALESCE(k.max_devices, 1) AS max_devices,
          k.is_active, k.call_count, k.last_used_at, k.last_used_endpoint, k.created_at, k.revoked_at,
          (SELECT COUNT(*) FROM seller_api_key_devices d WHERE d.key_id = k.id) AS connected_devices
        FROM seller_api_keys k
        WHERE k.seller_id = ?
        ORDER BY k.created_at DESC
      `)
      .bind(sellerId)
      .all<any>();

    // Fetch 30 most recent API call logs
    const logsRes = await env.DB
      .prepare(`
        SELECT id, key_id, auth_type, endpoint, method, status_code, ip_address, created_at
        FROM seller_api_call_logs
        WHERE seller_id = ?
        ORDER BY created_at DESC
        LIMIT 30
      `)
      .bind(sellerId)
      .all<any>();

    return new Response(
      JSON.stringify({
        success: true,
        seller: {
          id: auth.seller.id,
          name: auth.seller.name,
          slug: auth.seller.slug,
        },
        keys: (keysRes.results || []).map((k: any) => ({
          ...k,
          parsed_scopes: Array.from(parseSellerKeyScopes(k.scope)),
        })),
        logs: logsRes.results || [],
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

// POST: Create a new store API key
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Please sign in with the store owner account.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    // Third-party tokens or Store API Keys CANNOT create new API keys (interactive web session required)
    if (auth.authType === 'THIRD_PARTY_TOKEN' || auth.authType === 'STORE_API_KEY') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Only the store owner interactive web session can create new API keys.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const sellerId = auth.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const keyName = String(body.name || '').trim();
    const scopeNorm = normalizeSellerKeyScopeInput({ scope: body.scope, scopes: body.scopes }, 'FULL');
    if (!scopeNorm.ok) {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_SCOPE', error: scopeNorm.error }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const scope = scopeNorm.scope;
    const parsedMaxDevices = parseInt(String(body.max_devices ?? ''), 10);
    const maxDevices = Number.isFinite(parsedMaxDevices) && parsedMaxDevices >= 1 ? Math.min(50, parsedMaxDevices) : 1;

    if (!keyName) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please enter a label for the API key (e.g., AI Inventory Key).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const keyId = generateSecureSellerApiKeyId();
    const { rawKey, keyPrefix } = generateStoreApiKey(sellerId);
    const keyHash = await computeSha256(rawKey);
    const nowIso = new Date().toISOString();

    await env.DB
      .prepare(`
        INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, call_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
      `)
      .bind(keyId, sellerId, keyName, keyHash, keyPrefix, scope, maxDevices, nowIso)
      .run();

    // rawKey is shown EXACTLY ONCE in the creation response (return both top-level raw_key and key.raw_key for backward compatibility)
    return new Response(
      JSON.stringify({
        success: true,
        message: 'Store API key created successfully. Please copy and store it safely; the raw key will never be shown again.',
        raw_key: rawKey,
        key: {
          id: keyId,
          seller_id: sellerId,
          name: keyName,
          key_prefix: keyPrefix,
          raw_key: rawKey,
          scope,
          scopes: scopeNorm.scopes,
          parsed_scopes: scopeNorm.scopes,
          max_devices: maxDevices,
          connected_devices: 0,
          created_at: nowIso,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
