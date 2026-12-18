import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  computeSha256,
  containsTier0RestrictedScope,
} from '../../services/mission_service';
import { secureRandomFloat } from '../../services/secure_random';

function hasSuperAdminPrivilege(adminCheck: { adminRole?: string; scope?: string }): boolean {
  return (
    adminCheck.adminRole === 'SUPER_ADMIN' ||
    adminCheck.adminRole === 'OWNER_MASTER' ||
    adminCheck.scope === 'FULL' ||
    adminCheck.scope === 'ADMIN_FULL'
  );
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied. API_KEYS_FULL permission required.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const result = await env.DB.prepare(
      'SELECT id, key_name, key_prefix, scope, is_active, last_used_at, created_at FROM mission_ai_api_keys ORDER BY created_at DESC'
    ).all<any>();

    return new Response(
      JSON.stringify({
        success: true,
        keys: result?.results || [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading API keys list.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied. API_KEYS_FULL permission required.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { key_name, scope = 'MISSIONS_REVIEW' } = body;

    if (!key_name || typeof key_name !== 'string' || !key_name.trim()) {
      return new Response(
        JSON.stringify({ success: false, message: 'Please provide a name for the API key (e.g., Pine AI Agent).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const requestedScope = String(scope || 'MISSIONS_REVIEW').toUpperCase().trim();
    const isRequestedMaster = ['FULL', 'ADMIN_FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(requestedScope);
    if ((isRequestedMaster || containsTier0RestrictedScope(requestedScope)) && !hasSuperAdminPrivilege(adminCheck)) {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN_TIER0_SCOPE', message: 'Only SUPER_ADMIN or Master Key may create Tier-0 / ADMIN_FULL keys.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    const validScope =
      requestedScope === 'REVIEW_ONLY' || requestedScope === 'MISSIONS_REVIEW'
        ? requestedScope
        : requestedScope === 'MISSIONS_FULL'
        ? 'MISSIONS_FULL'
        : isRequestedMaster
        ? 'ADMIN_FULL'
        : 'MISSIONS_REVIEW';

    // Generate random 32-hex string
    const randomBytes = new Uint8Array(24);
    crypto.getRandomValues(randomBytes);
    const randomHex = Array.from(randomBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const rawKey = `wcg_ai_${randomHex}`;
    const keyPrefix = rawKey.substring(0, 15) + '...';
    const keyHash = await computeSha256(rawKey);

    const id = `ak_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, is_active, last_used_at, created_at)
      VALUES (?, ?, ?, ?, ?, 1, '', ?)
    `).bind(id, key_name.trim(), keyHash, keyPrefix, validScope, nowIso).run();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'API key created successfully! The key is shown once only — please store it securely.',
        rawKey,
        key: {
          id,
          key_name: key_name.trim(),
          key_prefix: keyPrefix,
          scope: validScope,
          is_active: 1,
          last_used_at: '',
          created_at: nowIso,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error creating API key.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied. API_KEYS_FULL permission required.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { id, is_active } = body;

    if (!id) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing API key id.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const targetRow = await env.DB.prepare('SELECT id, scope FROM mission_ai_api_keys WHERE id = ? LIMIT 1')
      .bind(id)
      .first<any>();
    const isTargetPrivileged =
      id === 'key_system_master' ||
      (targetRow && containsTier0RestrictedScope(targetRow.scope));
    if (isTargetPrivileged && !hasSuperAdminPrivilege(adminCheck)) {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN_TIER0_SCOPE', message: 'Only SUPER_ADMIN may change status of Tier-0 / ADMIN_FULL / Master Key.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('UPDATE mission_ai_api_keys SET is_active = ? WHERE id = ?')
      .bind(is_active ? 1 : 0, id)
      .run();

    return new Response(
      JSON.stringify({ success: true, message: 'API key status updated successfully!' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error updating API key.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied. API_KEYS_FULL permission required.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const id = url.searchParams.get('id');

    if (!id) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing API key id to delete.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const targetRow = await env.DB.prepare('SELECT id, scope FROM mission_ai_api_keys WHERE id = ? LIMIT 1')
      .bind(id)
      .first<any>();
    const isTargetPrivileged =
      id === 'key_system_master' ||
      (targetRow && containsTier0RestrictedScope(targetRow.scope));
    if (isTargetPrivileged && !hasSuperAdminPrivilege(adminCheck)) {
      return new Response(
        JSON.stringify({ success: false, code: 'FORBIDDEN_TIER0_SCOPE', message: 'Only SUPER_ADMIN may delete Tier-0 / ADMIN_FULL / Master Key.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('DELETE FROM mission_ai_api_keys WHERE id = ?').bind(id).run();

    return new Response(
      JSON.stringify({ success: true, message: 'API key deleted successfully!' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error deleting API key.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
