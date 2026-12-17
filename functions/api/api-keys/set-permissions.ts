import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  formatScopes,
  parseScopes,
  computeSha256,
  containsTier0RestrictedScope,
} from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/api-keys/set-permissions
 * Versatile API endpoint allowing administrators to use a single API key (Master or Versatile with API_KEYS_FULL/ADMIN_FULL)
 * to configure/assign any combination of scopes to existing platform API keys.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // 1. Authenticate caller (Must have API_KEYS_FULL or ADMIN_FULL)
    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          message: adminCheck.error || 'Access denied. Requires an API key with API_KEYS_FULL or ADMIN_FULL permission.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      key_id,
      id,
      key_code,
      scopes,
      scope,
      key_name,
      description,
      expires_at,
      is_active,
    } = body;

    const targetKeyId = (key_id || id || '').trim();
    const targetKeyCode = (key_code || '').trim();

    if (!targetKeyId && !targetKeyCode) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Missing API key identifier (key_id or key_code).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (targetKeyId === 'key_system_master') {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'System Master Key always holds full ADMIN_FULL access by default and cannot be modified.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Fetch existing key
    let existing: any = null;
    if (targetKeyId) {
      existing = await env.DB.prepare(
        'SELECT * FROM mission_ai_api_keys WHERE id = ? LIMIT 1'
      ).bind(targetKeyId).first<any>();
    }
    if (!existing && targetKeyCode) {
      const codeHash = await computeSha256(targetKeyCode);
      existing = await env.DB.prepare(
        'SELECT * FROM mission_ai_api_keys WHERE api_key_hash = ? LIMIT 1'
      ).bind(codeHash).first<any>();
    }

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: 'API key not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (existing.id === 'key_system_master') {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'System Master Key always holds full ADMIN_FULL access by default and cannot be modified.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 3. Process new scopes
    let formattedScope = existing.scope;
    if (scopes !== undefined) {
      formattedScope = formatScopes(scopes);
    } else if (scope !== undefined) {
      formattedScope = formatScopes(scope);
    }

    if (!formattedScope) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Please provide at least one valid scope for the API key (scopes: string[] or scope: string).',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const activeScopesList = parseScopes(formattedScope);
    const touchesPrivilegedScope =
      containsTier0RestrictedScope(existing.scope) ||
      containsTier0RestrictedScope(activeScopesList);
    if (touchesPrivilegedScope) {
      const callerHasSuperPrivilege =
        adminCheck.adminRole === 'SUPER_ADMIN' ||
        adminCheck.adminRole === 'OWNER_MASTER' ||
        adminCheck.scope === 'FULL' ||
        adminCheck.scope === 'ADMIN_FULL';
      if (!callerHasSuperPrivilege) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'FORBIDDEN_TIER0_SCOPE',
            message: 'Only SUPER_ADMIN (Platform Owner) or Master Key may edit or assign Tier-0 / ADMIN_FULL permissions.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active;
    const nextExpiresAt = expires_at !== undefined ? String(expires_at).trim() : existing.expires_at;

    await env.DB.prepare(`
      UPDATE mission_ai_api_keys
      SET scope = ?,
          key_name = COALESCE(?, key_name),
          description = COALESCE(?, description),
          expires_at = ?,
          is_active = ?
      WHERE id = ?
    `).bind(
      formattedScope,
      key_name ? String(key_name).trim() : null,
      description !== undefined ? String(description).trim() : null,
      nextExpiresAt,
      nextActive,
      existing.id
    ).run();

    return new Response(
      JSON.stringify({
        success: true,
        message: `Permissions updated successfully for key "${existing.key_name}". Key now holds ${activeScopesList.length} scope(s).`,
        key: {
          id: existing.id,
          key_name: key_name ? String(key_name).trim() : existing.key_name,
          key_prefix: existing.key_prefix,
          scope: formattedScope,
          scopes: activeScopesList,
          description: description !== undefined ? String(description).trim() : existing.description,
          expires_at: nextExpiresAt,
          is_active: nextActive,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error updating API key permissions.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
