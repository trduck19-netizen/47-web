import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  formatScopes,
  parseScopes,
  computeSha256,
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
 * Cập nhật trạng thái, gia hạn thời gian hoặc ĐỔI KHÓA MỚI (Key Rotation)
 */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Quyền truy cập bị từ chối. Yêu cầu quyền API_KEYS_FULL.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const keyId = params.id as string;
    if (!keyId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Thiếu ID khóa API.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const isMasterKey = keyId === 'key_system_master';
    if (isMasterKey && !hasSuperAdminKeyPrivilege(adminCheck)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Chỉ tài khoản SUPER_ADMIN (Chủ Sàn) hoặc Master Key mới có quyền quản lý khóa ADMIN_API_KEY.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));

    // ==========================================
    // THAO TÁC XOAY KHÓA / TẠO MỚI KHÓA API (ROTATE / REGENERATE KEY)
    // ==========================================
    if (body.action === 'rotate' || body.action === 'regenerate') {
      const existing = await env.DB.prepare(
        'SELECT id, key_name, scope, description, expires_at FROM mission_ai_api_keys WHERE id = ? LIMIT 1'
      ).bind(keyId).first<any>();

      if (!existing && !isMasterKey) {
        return new Response(
          JSON.stringify({ success: false, message: 'Không tìm thấy khóa API để đổi.' }),
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const validScope = isMasterKey ? 'ADMIN_FULL' : existing.scope || 'NEWS_FULL';
      const existingScopesUpper = parseScopes(validScope);
      if (
        existingScopesUpper.some((s) => ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s)) &&
        !hasSuperAdminKeyPrivilege(adminCheck)
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Chỉ SUPER_ADMIN mới có quyền xoay khóa sở hữu quyền tối cao ADMIN_FULL.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      // Sinh 24 bytes ngẫu nhiên (48 ký tự hex) bằng WebCrypto CSPRNG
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
        (isMasterKey ? 'ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)' : 'API Key');
      const resolvedDesc =
        existing?.description ||
        (isMasterKey
          ? 'Khóa ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao) tạo từ Web Quản Trị — lưu băm SHA-256 trong D1, có thể chuyển sang Cloudflare Secret sau.'
          : '');
      const resolvedExp = existing?.expires_at || '';

      // Rule 10.1: Tuyệt đối KHÔNG lưu chuỗi khóa thô (raw_key = '') trong D1, chỉ trả về 1 lần duy nhất ở response này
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

      // Ghi nhật ký kiểm toán an ninh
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
          message: `Khóa cũ đã hết hạn. Đã tạo/đổi thành công khóa API mới cho "${resolvedName}".`,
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
    // CẬP NHẬT THÔNG TIN / GIA HẠN / BẬT TẮT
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
            ? 'Chưa có khóa ADMIN_API_KEY tạo trên Web Quản Trị. Vui lòng bấm "Tạo Mới ADMIN_API_KEY" trước.'
            : 'Không tìm thấy khóa API.',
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
      (parseScopes(existing.scope).some((s) => ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s)) ||
        parseScopes(nextScope).some((s) => ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s))) &&
      !hasSuperAdminKeyPrivilege(adminCheck)
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Chỉ SUPER_ADMIN mới có quyền cấp hoặc chỉnh sửa khóa sở hữu quyền ADMIN_FULL.',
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
        message: nextActive === 1 ? 'Đã kích hoạt khóa API.' : 'Đã tạm vô hiệu hóa khóa API.',
        id: keyId,
        is_active: nextActive,
        expires_at: nextExpiresAt,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi cập nhật khóa API.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/api-keys/:id
 * Tương đương PATCH (cho phép gọi xoay khóa hoặc cập nhật qua phương thức POST)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  return onRequestPatch(context);
};

/**
 * DELETE /api/api-keys/:id
 * Thu hồi và xóa vĩnh viễn khóa API khỏi cơ sở dữ liệu
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Quyền truy cập bị từ chối. Yêu cầu quyền API_KEYS_FULL.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const keyId = params.id as string;
    if (!keyId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Thiếu ID khóa API.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (keyId === 'key_system_master') {
      if (!hasSuperAdminKeyPrivilege(adminCheck)) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Chỉ SUPER_ADMIN mới có quyền thu hồi khóa ADMIN_API_KEY tạo trên Web Quản Trị.',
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
          message: 'Đã thu hồi khóa ADMIN_API_KEY tạm thời trên Web Quản Trị (sẵn sàng dùng Cloudflare Secret).',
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
      parseScopes(existingTarget.scope).some((s) => ['ADMIN_FULL', 'FULL', '*', 'SUPER_ADMIN', 'ALL'].includes(s)) &&
      !hasSuperAdminKeyPrivilege(adminCheck)
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Chỉ SUPER_ADMIN mới có quyền xóa khóa sở hữu quyền tối cao ADMIN_FULL.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('DELETE FROM mission_ai_api_keys WHERE id = ?').bind(keyId).run();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đã thu hồi và xóa khóa API thành công.',
        id: keyId,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi xóa khóa API.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
