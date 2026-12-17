import { ensureSchemaUpgrades, getSettingD1, isMemberEmailVerified, withD1Timeout } from '../../services/d1_service';
import { getTrustTierInfo, MEMBER_INITIAL_TRUST } from '../../services/trust_service';
import {
  extractUserAiKeyFromRequest,
  parseUserAiWalletPermissions,
} from '../../services/user_ai_api_service';
import {
  authenticateCaller,
  verifyToken,
  isEdgeTokenRevoked,
  computeHash,
  createSignedToken,
  getSigningSecret,
  hashPasswordPBKDF2,
  verifyPasswordPBKDF2,
  isBcryptHash,
  verifyBcryptPassword,
  hasLocalPassword,
} from '../../services/auth_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  PASSWORD_PEPPER?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const authHeader = request.headers.get('Authorization') || '';
    const userAiKeyHeader = extractUserAiKeyFromRequest(request);
    const token = userAiKeyHeader || authHeader.replace(/^Bearer\s+/i, '').trim();

    // Fast-path fail-closed: trả 401 ngay trước khi đụng vào D1 để chống bão tải & 504/500 trên /api/auth/me
    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu phiên đăng nhập hợp lệ (Bearer token).' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    let signingSecret = '';
    try {
      signingSecret = getSigningSecret(env);
    } catch (confErr: any) {
      console.error('[Server Configuration Error] JWT_SECRET missing or too short:', confErr);
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          message: 'Máy chủ chưa cấu hình JWT_SECRET, vui lòng liên hệ quản trị viên.',
          error: confErr?.message,
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const callerAuth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    let member: any = callerAuth.authenticated ? callerAuth.member : null;
    let valid = false;

    if (!member) {
      const jwtResult = await verifyToken(token, [env.JWT_SECRET, signingSecret]);
      valid = jwtResult.valid;
      if (jwtResult.valid && jwtResult.userId) {
        member = await env.DB.prepare(
          'SELECT * FROM members WHERE id = ? LIMIT 1'
        ).bind(jwtResult.userId).first<any>();
        if (member && isEdgeTokenRevoked(token, member.session_revoked_at, member.session_token)) {
          member = null;
          valid = false;
        }
      }
    }

    if (!member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Phiên đăng nhập không tồn tại hoặc đã hết hạn.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const isUserApiKeyCall = callerAuth.authType === 'USER_AI_KEY' || token.startsWith('wcg_ai_usr_');
    const apiWalletPerms = isUserApiKeyCall
      ? parseUserAiWalletPermissions(callerAuth.apiKey?.wallet_permissions)
      : null;
    const canViewWalletHistory = !isUserApiKeyCall || Boolean(apiWalletPerms?.payment_enabled && apiWalletPerms?.wallet_view);

    // Nếu mật khẩu tài khoản vừa bị đổi / reset (session_token bị set NULL), yêu cầu đăng nhập lại bằng mật khẩu mới (chỉ áp dụng cho phiên Web)
    if (!isUserApiKeyCall && (member.session_token === null || member.session_token === '')) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mật khẩu tài khoản đã được thay đổi. Vui lòng đăng nhập lại bằng mật khẩu mới.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    // Tự động gia hạn và đồng bộ lại token nếu cần để đảm bảo phiên trên thiết bị này luôn hợp lệ (chỉ khi token hợp lệ và khớp)
    let activeToken = token;
    if (valid && member.session_token !== token) {
      const renewedToken = await createSignedToken(member.id, signingSecret);
      await env.DB.prepare('UPDATE members SET session_token = ?, last_login = ? WHERE id = ?')
        .bind(renewedToken, new Date().toISOString(), member.id)
        .run()
        .catch(() => {});
      activeToken = renewedToken;
    }

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({ success: false, message: 'Tài khoản của bạn đã bị khóa.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const roleUpper = String(member.role || '').toUpperCase();
    const isAdmin = roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN';
    const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';

    // 1 & 2 & 3. Fetch User Orders, Transactions and Giveaway Claims in parallel with strict timeout + graceful fallback
    const emptyRows: { results: any[] } = { results: [] };
    const [d1OrdersRes, d1TxRes, d1ClaimsRes] = await Promise.all([
      withD1Timeout<{ results: any[] }>(
        env.DB.prepare(`
          SELECT id, product_id, product_title, quantity, unit_price, total_amount, delivered_codes, status, created_at
          FROM orders
          WHERE member_id = ? OR buyer_email = ?
          ORDER BY created_at DESC LIMIT 50
        `).bind(member.id, member.email || '').all<any>().catch(() => emptyRows),
        4000,
        emptyRows
      ),
      canViewWalletHistory
        ? withD1Timeout<{ results: any[] }>(
            env.DB.prepare(`
              SELECT id, type, amount, balance_before, balance_after, description, status, created_at
              FROM wallet_transactions
              WHERE member_id = ? OR member_email = ?
              ORDER BY replace(created_at, ' ', 'T') DESC, id DESC LIMIT 50
            `).bind(member.id, member.email || '').all<any>().catch(() => emptyRows),
            4000,
            emptyRows
          )
        : Promise.resolve(emptyRows),
      withD1Timeout<{ results: any[] }>(
        env.DB.prepare(`
          SELECT
            cl.id,
            cl.giveaway_id as campaign_id,
            cl.claimed_at,
            gc.code_content as code_value,
            COALESCE(g.game_name, 'Sự Kiện') as game_name,
            COALESCE(g.game_slug, '') as game_slug,
            COALESCE(g.game_icon_url, '') as game_icon_url,
            COALESCE(g.rewards, g.title, 'Quà tặng sự kiện') as rewards
          FROM giveaway_claims cl
          JOIN giveaway_codes gc ON cl.code_id = gc.id
          LEFT JOIN giveaways g ON cl.giveaway_id = g.id
          WHERE cl.member_id = ?
          ORDER BY cl.claimed_at DESC
          LIMIT 100
        `).bind(member.id).all<any>().catch(() => emptyRows),
        4000,
        emptyRows
      ),
    ]);

    const rawOrderRows = d1OrdersRes?.results || [];
    const missingCodeOrderIds = rawOrderRows.filter((r: any) => {
      try {
        const parsed = JSON.parse(r.delivered_codes || '[]');
        return !parsed || parsed.length === 0;
      } catch {
        return !r.delivered_codes;
      }
    }).map((r: any) => r.id);

    const fallbackCodeMap = new Map<string, string[]>();
    if (missingCodeOrderIds.length > 0) {
      try {
        const placeholders = missingCodeOrderIds.map(() => '?').join(',');
        const fallbackRes = await env.DB.prepare(
          `SELECT order_id, code_content FROM inventory_codes WHERE order_id IN (${placeholders}) ORDER BY id ASC`
        ).bind(...missingCodeOrderIds).all<any>();

        if (fallbackRes?.results) {
          for (const row of fallbackRes.results) {
            const list = fallbackCodeMap.get(row.order_id) || [];
            list.push(row.code_content);
            fallbackCodeMap.set(row.order_id, list);
          }
        }
      } catch (e) {
        console.warn('[API /api/auth/me] Fallback inventory_codes warning:', e);
      }
    }

    const userOrders = rawOrderRows.map((r: any) => {
      let delCodes: string[] = [];
      try {
        delCodes = JSON.parse(r.delivered_codes);
      } catch {
        delCodes = r.delivered_codes ? [r.delivered_codes] : [];
      }
      if (!delCodes || delCodes.length === 0) {
        delCodes = fallbackCodeMap.get(r.id) || [];
      }
      return {
        id: r.id,
        orderCode: r.id,
        productId: r.product_id,
        productTitle: r.product_title,
        quantity: r.quantity,
        unitPrice: r.unit_price,
        amount: r.total_amount,
        deliveredCodes: delCodes,
        status: r.status,
        createdAt: r.created_at,
      };
    });

    const rawTxRows = (d1TxRes?.results || []).slice();
    const parseTxTime = (t: any): number => {
      const s = String(t?.created_at || '');
      if (!s) return 0;
      const normalized = s.includes('T') ? (s.endsWith('Z') ? s : s + 'Z') : s.replace(' ', 'T') + 'Z';
      const ms = Date.parse(normalized);
      return isNaN(ms) ? 0 : ms;
    };
    rawTxRows.sort((a: any, b: any) => {
      const diff = parseTxTime(b) - parseTxTime(a);
      if (diff !== 0) return diff;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });

    const userTransactions = canViewWalletHistory
      ? rawTxRows.map((r: any) => ({
          id: r.id,
          txId: r.id,
          memberId: member.id,
          memberEmail: member.email,
          type: r.type,
          amount: r.amount,
          balanceBefore: r.balance_before,
          balanceAfter: r.balance_after,
          description: r.description,
          status: r.status,
          createdAt: r.created_at,
        }))
      : [];

    const userGiveawayClaims = (d1ClaimsRes?.results || []).map((r: any) => ({
      id: r.id,
      campaign_id: r.campaign_id,
      game_name: r.game_name || 'Sự Kiện',
      game_slug: r.game_slug || '',
      game_icon_url: r.game_icon_url || '',
      code_value: r.code_value,
      rewards: r.rewards || 'Quà tặng sự kiện',
      claimed_at: r.claimed_at,
    }));

    // 3. Fetch User Private Codes (if any) from D1 settings
    let privateCodes: any[] = [];
    try {
      const allPriv = await getSettingD1<any[]>(env.DB, 'wcg_admin_private_codes_v4', []);
      const cleanEmail = (member.email || '').trim().toLowerCase();
      const cleanId = (member.id || '').trim();
      if (Array.isArray(allPriv)) {
        privateCodes = allPriv.filter(
          (p) =>
            (cleanEmail && p.memberEmail && p.memberEmail.trim().toLowerCase() === cleanEmail) ||
            (cleanId && p.memberId && p.memberId === cleanId)
        );
      }
    } catch {}

    // Member balance in table members is the authoritative SSOT updated by ACID transactions
    const currentBalance = Number(member.balance) || 0;
    const memberTrustScore =
      member.trust_score !== undefined && member.trust_score !== null
        ? Number(member.trust_score)
        : MEMBER_INITIAL_TRUST;
    const memberTrustTier = getTrustTierInfo(memberTrustScore, MEMBER_INITIAL_TRUST).tier;

    return new Response(
      JSON.stringify({
        success: true,
        token: activeToken,
        client_ip: clientIp,
        user: {
          id: member.id,
          username: member.username || member.display_name,
          displayName: member.display_name || member.username,
          email: member.email,
          phone: member.phone || '',
          role: isAdmin ? 'admin' : member.role === 'VIP' ? 'VIP' : 'user',
          wallet_balance: canViewWalletHistory ? currentBalance : null,
          wallet_hidden: !canViewWalletHistory,
          trust_score: memberTrustScore,
          trust_tier: memberTrustTier,
          avatar_url: member.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(member.display_name || member.username)}&backgroundColor=0b0d19,16192e,241a45`,
          registered_ip: member.registered_ip || clientIp,
          created_at: member.created_at,
          last_login: member.last_login,
          email_verified: isMemberEmailVerified(member),
          email_verified_at: member.email_verified_at || null,
        },
        privateCodes,
        orders: userOrders,
        transactions: userTransactions,
        giveawayClaims: userGiveawayClaims,
      }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  } catch (err: any) {
    if (err?.name === 'ConfigurationError' || String(err).includes('JWT_SECRET')) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SERVER_MISCONFIGURED',
          message: 'Máy chủ chưa cấu hình JWT_SECRET, vui lòng liên hệ quản trị viên.',
          error: err?.message || String(err),
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, message: 'Lỗi xác thực phiên trên Cloudflare Edge.', error: String(err) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

async function handleUpdateProfile(context: EventContext<Env, any, any>): Promise<Response> {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const userAiKeyHeader = extractUserAiKeyFromRequest(request);
    const token = userAiKeyHeader || authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu phiên đăng nhập hợp lệ.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const callerAuth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
    const isUserApiKey = callerAuth.authType === 'USER_AI_KEY' || token.startsWith('wcg_ai_usr_');
    let member: any = callerAuth.authenticated ? callerAuth.member : null;

    if (!member && !isUserApiKey) {
      const { valid, userId: tokenUserId } = await verifyToken(token, [env.JWT_SECRET]);
      if (!valid || !tokenUserId) {
        return new Response(
          JSON.stringify({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }),
          { status: 401, headers: CORS_HEADERS }
        );
      }
      member = await env.DB.prepare('SELECT * FROM members WHERE id = ? LIMIT 1').bind(tokenUserId).first<any>();
      if (member && isEdgeTokenRevoked(token, member.session_revoked_at, member.session_token)) {
        return new Response(
          JSON.stringify({ success: false, message: 'Phiên đăng nhập đã bị thu hồi hoặc không còn hiệu lực. Vui lòng đăng nhập lại.' }),
          { status: 401, headers: CORS_HEADERS }
        );
      }
    }

    if (!member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Tài khoản không tồn tại hoặc phiên đã hết hạn.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    // Ép kiểm tra thu hồi phiên như handler GET (chỉ áp dụng cho phiên Web, không áp dụng cho Khóa API cá nhân hợp lệ)
    if (!isUserApiKey && (!member.session_token || member.session_token !== token)) {
      return new Response(
        JSON.stringify({ success: false, message: 'Phiên đăng nhập đã bị thu hồi hoặc không còn hiệu lực. Vui lòng đăng nhập lại.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    if (member.status === 'BANNED') {
      return new Response(
        JSON.stringify({ success: false, message: 'Tài khoản của bạn đã bị khóa.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { displayName, avatar_url, phone, oldPassword, newPassword } = body;

    // HARD-BLOCK BẢO MẬT: Khóa API cá nhân TUYỆT ĐỐI KHÔNG được đổi mật khẩu hoặc email tài khoản
    if (isUserApiKey && (newPassword !== undefined || oldPassword !== undefined || body.email !== undefined)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN_OPERATION',
          message: 'Khóa API cá nhân bị chặn vĩnh viễn thao tác đổi mật khẩu hoặc đổi email tài khoản.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    let targetDisplayName = member.display_name;
    if (typeof displayName === 'string' && displayName.trim().length > 0) {
      targetDisplayName = displayName.replace(/<[^>]*>?/gm, '').trim().slice(0, 50);
    }

    let targetAvatarUrl = member.avatar_url;
    if (typeof avatar_url === 'string') {
      const candidateAvatar = avatar_url.trim();
      if (candidateAvatar) {
        const isSafeRelative = candidateAvatar.startsWith('/') && !candidateAvatar.startsWith('//');
        let isSafeHttp = false;
        if (!isSafeRelative) {
          try {
            const parsed = new URL(candidateAvatar);
            isSafeHttp = parsed.protocol === 'https:' || parsed.protocol === 'http:';
          } catch {
            isSafeHttp = false;
          }
        }
        if (!isSafeRelative && !isSafeHttp) {
          return new Response(
            JSON.stringify({
              success: false,
              code: 'INVALID_AVATAR_URL',
              message: 'Đường dẫn ảnh đại diện chỉ chấp nhận https://, http:// hoặc đường dẫn nội bộ /.',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }
      targetAvatarUrl = candidateAvatar;
    }

    let targetPhone = member.phone || '';
    if (typeof phone === 'string') {
      targetPhone = phone.trim();
    }

    let targetPasswordHash = member.password_hash;
    let targetSalt = member.salt;

    // Handle password change if requested
    let isPasswordChanged = false;
    if (newPassword && typeof newPassword === 'string') {
      const cleanNewPassword = newPassword.trim();
      if (cleanNewPassword.length < 8) {
        return new Response(
          JSON.stringify({ success: false, message: 'Mật khẩu mới phải có ít nhất 8 ký tự.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const pepper = (env.PASSWORD_PEPPER || '').trim();
      if (!pepper || pepper.length < 8) {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Hệ thống bảo mật chưa sẵn sàng (Thiếu cấu hình pepper bảo mật). Vui lòng liên hệ quản trị viên.',
          }),
          { status: 500, headers: CORS_HEADERS }
        );
      }

      // If user had an active local password hash (ignore Google OAuth disabled sentinels), verify old password
      if (hasLocalPassword(member.password_hash)) {
        if (!oldPassword) {
          return new Response(
            JSON.stringify({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại để đổi mật khẩu mới.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const storedHash = member.password_hash;
        const currentSalt = member.salt || '';
        const oldPwRaw = String(oldPassword);
        const oldPwTrimmed = oldPwRaw.trim();
        const oldPwCandidates = oldPwRaw !== oldPwTrimmed ? [oldPwTrimmed, oldPwRaw] : [oldPwTrimmed];
        let isOldPassMatch = false;

        for (const candOldPw of oldPwCandidates) {
          if (!candOldPw) continue;
          if (storedHash.startsWith('pbkdf2_sha256$')) {
            if (await verifyPasswordPBKDF2(candOldPw, storedHash, pepper)) {
              isOldPassMatch = true;
              break;
            }
          } else if (isBcryptHash(storedHash)) {
            if (await verifyBcryptPassword(candOldPw, storedHash)) {
              isOldPassMatch = true;
              break;
            }
          } else if (currentSalt) {
            const oldHashWithPepper = await computeHash(candOldPw, currentSalt, pepper);
            if (oldHashWithPepper === storedHash) {
              isOldPassMatch = true;
              break;
            }
            const oldHashWithoutPepper = await computeHash(candOldPw, currentSalt, '');
            if (oldHashWithoutPepper === storedHash) {
              isOldPassMatch = true;
              break;
            }
          }
        }

        if (!isOldPassMatch) {
          return new Response(
            JSON.stringify({ success: false, message: 'Mật khẩu hiện tại không chính xác.' }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
      }

      // Sinh salt an toàn bằng WebCrypto (fail-closed, 0% Math.random)
      if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
        return new Response(
          JSON.stringify({ success: false, message: 'WebCrypto không khả dụng để sinh salt an toàn.' }),
          { status: 500, headers: CORS_HEADERS }
        );
      }
      const saltBytes = new Uint8Array(16);
      crypto.getRandomValues(saltBytes);
      const newSalt = 'wcg_salt_' + Array.from(saltBytes).map((b) => b.toString(16).padStart(2, '0')).join('');

      targetPasswordHash = await hashPasswordPBKDF2(cleanNewPassword, newSalt, pepper);
      targetSalt = newSalt;
      isPasswordChanged = true;
    }

    // Execute update in D1 (thu hồi toàn bộ session_token = NULL & đặt session_revoked_at nếu đổi mật khẩu)
    const revokedAtMs = Date.now();
    try {
      await env.DB.prepare(`
        UPDATE members
        SET display_name = ?,
            avatar_url = ?,
            phone = ?,
            password_hash = ?,
            salt = ?,
            session_token = CASE WHEN ? = 1 THEN NULL ELSE session_token END,
            session_revoked_at = CASE WHEN ? = 1 THEN ? ELSE session_revoked_at END,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
      `).bind(
        targetDisplayName,
        targetAvatarUrl,
        targetPhone,
        targetPasswordHash,
        targetSalt,
        isPasswordChanged ? 1 : 0,
        isPasswordChanged ? 1 : 0,
        revokedAtMs,
        member.id
      ).run();
    } catch (revErr: any) {
      if (!String(revErr?.message || revErr || '').toLowerCase().includes('session_revoked_at')) {
        throw revErr;
      }
      await env.DB.prepare(`
        UPDATE members
        SET display_name = ?,
            avatar_url = ?,
            phone = ?,
            password_hash = ?,
            salt = ?,
            session_token = CASE WHEN ? = 1 THEN NULL ELSE session_token END,
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?
      `).bind(
        targetDisplayName,
        targetAvatarUrl,
        targetPhone,
        targetPasswordHash,
        targetSalt,
        isPasswordChanged ? 1 : 0,
        member.id
      ).run();
    }

    const clientIp = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || '127.0.0.1';

    if (isPasswordChanged) {
      // Thu hồi đồng bộ toàn bộ Personal User AI API Keys & Passkeys khi đổi mật khẩu
      await env.DB.prepare(`
        UPDATE user_ai_api_keys
        SET is_active = 0, revoked_at = COALESCE(revoked_at, datetime('now'))
        WHERE member_id = ? AND is_active = 1
      `).bind(member.id).run().catch(() => {});
      await env.DB.prepare('DELETE FROM member_passkeys WHERE member_id = ?')
        .bind(member.id)
        .run()
        .catch(() => {});

      const logId = `sec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
        VALUES (?, ?, ?, 'PASSWORD_CHANGE_SUCCESS', ?, ?, 'WARN', ?, datetime('now'))
      `).bind(
        logId,
        member.display_name || member.username,
        member.email,
        member.id,
        clientIp,
        JSON.stringify({ note: 'Đổi mật khẩu thành công, toàn bộ phiên cũ đã được thu hồi' })
      ).run().catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          passwordChanged: true,
          message: 'Đổi mật khẩu thành công! Toàn bộ phiên đăng nhập cũ đã được thu hồi. Vui lòng đăng nhập lại bằng mật khẩu mới.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const roleUpper = String(member.role || '').toUpperCase();
    const isAdmin = roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN';
    const apiWalletPerms = isUserApiKey
      ? parseUserAiWalletPermissions(callerAuth.apiKey?.wallet_permissions)
      : null;
    const canViewWallet = !isUserApiKey || Boolean(apiWalletPerms?.payment_enabled && apiWalletPerms?.wallet_view);

    const updatedUser = {
      id: member.id,
      username: member.username || targetDisplayName,
      displayName: targetDisplayName,
      email: member.email,
      phone: targetPhone,
      role: isAdmin ? 'admin' : member.role === 'VIP' ? 'VIP' : 'user',
      wallet_balance: canViewWallet ? Number(member.balance) || 0 : null,
      wallet_hidden: !canViewWallet,
      avatar_url: targetAvatarUrl || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(targetDisplayName)}`,
      registered_ip: member.registered_ip || clientIp,
      created_at: member.created_at,
      last_login: member.last_login,
      session_token: token,
      email_verified: isMemberEmailVerified(member),
      email_verified_at: member.email_verified_at || null,
    };

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Cập nhật thông tin nhân vật thành công!',
        user: updatedUser,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, message: 'Lỗi cập nhật hồ sơ.', error: String(err) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  return handleUpdateProfile(context);
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  return handleUpdateProfile(context);
};
