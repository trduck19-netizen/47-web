import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  formatScopes,
  computeSha256,
  containsTier0RestrictedScope,
} from '../../services/mission_service';

function hasSuperAdminKeyPrivilege(adminCheck: {
  adminRole?: string;
  scope?: string;
}): boolean {
  return (
    adminCheck.adminRole === 'SUPER_ADMIN' ||
    adminCheck.adminRole === 'OWNER_MASTER' ||
    adminCheck.scope === 'FULL' ||
    adminCheck.scope === 'ADMIN_FULL'
  );
}

function generateCsprngHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * PATCH /api/api-keys/:id
 * Update status, extend expiry, or rotate API key (Key Rotation)
 */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;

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

    const keyId = params.id as string;
    if (!keyId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing API key ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const isMasterKey = keyId === 'key_system_master';
    if (isMasterKey && !hasSuperAdminKeyPrivilege(adminCheck)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Only SUPER_ADMIN (Platform Owner) or Master Key may manage ADMIN_API_KEY.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));

    // ==========================================
    // ROTATE / REGENERATE API KEY
    // ==========================================
    if (body.action === 'rotate' || body.action === 'regenerate') {
      const existing = await env.DB.prepare(
        'SELECT id, key_name, scope, description, expires_at FROM mission_ai_api_keys WHERE id = ? LIMIT 1'
      ).bind(keyId).first<any>();

      if (!existing && !isMasterKey) {
        return new Response(
          JSON.stringify({ success: false, message: 'API key not found for rotation.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const validScope = isMasterKey ? 'ADMIN_FULL' : existing.scope || 'NEWS_FULL';
      if (containsTier0RestrictedScope(validScope) && !hasSuperAdminKeyPrivilege(adminCheck)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'FORBIDDEN_TIER0_SCOPE',
            message: 'Only SUPER_ADMIN may rotate keys with Tier-0 / ADMIN_FULL permissions.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      // Generate 24 random bytes (48 hex chars) via WebCrypto CSPRNG
      const randomHex = generateCsprngHex(24);

      let prefixTag = 'wcg_sec_';
      if (isMasterKey) prefixTag = 'wcg_adm_';
      else if (validScope.includes(',')) prefixTag = 'wcg_multi_';
      else if (validScope === 'NEWS_FULL') prefixTag = 'wcg_news_';
      else if (validScope === 'MISSIONS_FULL') prefixTag = 'wcg_mis_';
      else if (validScope === 'GIVEAWAYS_FULL') prefixTag = 'wcg_gw_';
      else if (validScope === 'EVENT_SCHEDULER_FULL') prefixTag = 'wcg_ev_';
      else if (validScope === 'TELEGRAM_FULL') prefixTag = 'wcg_tg_';
      else if (validScope === 'MISSIONS_REVIEW' || validScope === 'REVIEW_ONLY') prefixTag = 'wcg_ai_';
      else if (validScope === 'ADMIN_FULL' || validScope === 'FULL') prefixTag = 'wcg_adm_';
      else prefixTag = 'wcg_multi_';

      const rawKey = `${prefixTag}${randomHex}`;
      const keyPrefix = `${rawKey.substring(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
      const keyHash = await computeSha256(rawKey);
      const nowIso = new Date().toISOString();
      const resolvedName =
        existing?.key_name ||
        (isMasterKey ? 'ADMIN_API_KEY (Supreme Master Admin Access)' : 'API Key');
      const resolvedDesc =
        existing?.description ||
        (isMasterKey
          ? 'ADMIN_API_KEY (Supreme Master Admin Access) created from Web Admin — stored as SHA-256 hash in D1; can be migrated to Cloudflare Secret later.'
          : '');
      const resolvedExp = existing?.expires_at || '';

      // Rule 10.1: NEVER store raw key string (raw_key = '') in D1; return it once in this response only
      if (isMasterKey) {
        await env.DB.prepare(`
          INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
          VALUES ('key_system_master', ?, ?, ?, 'ADMIN_FULL', ?, ?, '', 1, '', ?)
          ON CONFLICT(id) DO UPDATE SET
            raw_key = '',
            api_key_hash = excluded.api_key_hash,
            key_prefix = excluded.key_prefix,
            scope = 'ADMIN_FULL',
            is_active = 1,
            created_at = excluded.created_at
        `).bind(resolvedName, keyHash, keyPrefix, resolvedDesc, resolvedExp, nowIso).run();
      } else {
        await env.DB.prepare(`
          UPDATE mission_ai_api_keys 
          SET raw_key = '',
              api_key_hash = ?,
              key_prefix = ?,
              is_active = 1,
              created_at = ?
          WHERE id = ?
        `).bind(keyHash, keyPrefix, nowIso, keyId).run();
      }

      // Write security audit log
      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
        VALUES (?, ?, ?, ?, ?, 'WARN', ?, ?)
      `).bind(
        `sec_${Date.now()}_${generateCsprngHex(4)}`,
        adminCheck.adminName || 'Admin Portal',
        'admin-portal',
        isMasterKey ? 'MASTER_ADMIN_API_KEY_ROTATED' : 'API_KEY_ROTATED',
        keyId,
        JSON.stringify({ key_name: resolvedName, scope: validScope, key_prefix: keyPrefix, action: 'rotate_key' }),
        nowIso
      ).run().catch(() => null);

      return new Response(
        JSON.stringify({
          success: true,
          message: `Previous key invalidated. Successfully created/rotated new API key for "${resolvedName}".`,
          key: {
            id: keyId,
            key_name: resolvedName,
            raw_key: rawKey,
            key_prefix: keyPrefix,
            scope: validScope,
            description: resolvedDesc,
            expires_at: resolvedExp,
            is_master: isMasterKey,
            has_admin_generated_key: isMasterKey ? true : undefined,
            is_active: 1,
            created_at: nowIso,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // ==========================================
    // UPDATE METADATA / EXTEND EXPIRY / TOGGLE STATUS
    // ==========================================
    const { is_active, key_name, scope, scopes, description, expires_at, extend_days } = body;

    const existing = await env.DB.prepare(
      'SELECT id, is_active, scope, expires_at FROM mission_ai_api_keys WHERE id = ? LIMIT 1'
    ).bind(keyId).first<any>();

    if (!existing) {
      return new Response(
        JSON.stringify({
          success: false,
          message: isMasterKey
            ? 'No Web Admin ADMIN_API_KEY has been created yet. Please click "Create New ADMIN_API_KEY" first.'
            : 'API key not found.',
        }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const nextActive = is_active !== undefined ? (is_active ? 1 : 0) : existing.is_active;

    let nextExpiresAt = existing.expires_at || '';
    if (expires_at !== undefined) {
      nextExpiresAt = String(expires_at).trim();
    } else if (typeof extend_days === 'number' && extend_days > 0) {
      const baseTime = existing.expires_at ? Math.max(Date.now(), new Date(existing.expires_at).getTime()) : Date.now();
      nextExpiresAt = new Date(baseTime + extend_days * 86400000).toISOString();
    }

    let nextScope = isMasterKey ? 'ADMIN_FULL' : existing.scope;
    if (!isMasterKey) {
      if (scopes !== undefined && Array.isArray(scopes)) {
        nextScope = formatScopes(scopes);
      } else if (scope !== undefined) {
        nextScope = formatScopes(scope);
      }
    }

    if (
      (containsTier0RestrictedScope(existing.scope) || containsTier0RestrictedScope(nextScope)) &&
      !hasSuperAdminKeyPrivilege(adminCheck)
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN_TIER0_SCOPE',
          message: 'Only SUPER_ADMIN may grant or modify keys with Tier-0 / ADMIN_FULL permissions.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare(`
      UPDATE mission_ai_api_keys 
      SET is_active = ?,
          expires_at = ?,
          key_name = COALESCE(?, key_name),
          scope = ?,
          description = COALESCE(?, description)
      WHERE id = ?
    `).bind(
      nextActive,
      nextExpiresAt,
      key_name || null,
      nextScope,
      description || null,
      keyId
    ).run();

    return new Response(
      JSON.stringify({
        success: true,
        message: nextActive === 1 ? 'API key activated.' : 'API key temporarily disabled.',
        id: keyId,
        is_active: nextActive,
        expires_at: nextExpiresAt,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error updating API key.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/api-keys/:id
 * Equivalent to PATCH (allows key rotation or updates via POST)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  return onRequestPatch(context);
};

/**
 * DELETE /api/api-keys/:id
 * Revoke and permanently delete an API key from the database
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;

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

    const keyId = params.id as string;
    if (!keyId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing API key ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (keyId === 'key_system_master') {
      if (!hasSuperAdminKeyPrivilege(adminCheck)) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Only SUPER_ADMIN may revoke the Web Admin ADMIN_API_KEY.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      await env.DB.prepare('DELETE FROM mission_ai_api_keys WHERE id = ?').bind('key_system_master').run();
      const nowIso = new Date().toISOString();
      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
        VALUES (?, ?, 'admin-portal', 'MASTER_ADMIN_API_KEY_REVOKED', 'key_system_master', 'WARN', ?, ?)
      `).bind(
        `sec_${Date.now()}_${generateCsprngHex(4)}`,
        adminCheck.adminName || 'Super Admin',
        JSON.stringify({ action: 'revoke_d1_master_key' }),
        nowIso
      ).run().catch(() => null);

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Revoked temporary Web Admin ADMIN_API_KEY (ready to use Cloudflare Secret).',
          id: keyId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const existingTarget = await env.DB.prepare(
      'SELECT id, scope FROM mission_ai_api_keys WHERE id = ? LIMIT 1'
    ).bind(keyId).first<any>();
    if (
      existingTarget &&
      containsTier0RestrictedScope(existingTarget.scope) &&
      !hasSuperAdminKeyPrivilege(adminCheck)
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN_TIER0_SCOPE',
          message: 'Only SUPER_ADMIN may delete keys with Tier-0 / ADMIN_FULL permissions.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('DELETE FROM mission_ai_api_keys WHERE id = ?').bind(keyId).run();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'API key revoked and deleted successfully.',
        id: keyId,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error deleting API key.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
