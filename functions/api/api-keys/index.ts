import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  computeSha256,
  formatScopes,
  parseScopes,
  containsTier0RestrictedScope,
} from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

function generateSecureRandomKey(prefix: string): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

// Seed initial default keys if not present
async function ensureDefaultPresetKeys(env: Env) {
  if (!env.DB) return;

  const existingRows = await env.DB.prepare('SELECT id, scope FROM mission_ai_api_keys').all<any>();
  const list = existingRows?.results || [];

  const nowIso = new Date().toISOString();
  // 30 days expiration default for presets, or permanent for master
  const expires30d = new Date(Date.now() + 30 * 86400000).toISOString();
  const expires90d = new Date(Date.now() + 90 * 86400000).toISOString();

  // 1. Preset News Full Key
  const hasNews = list.some((r) => String(r.scope).toUpperCase() === 'NEWS_FULL');
  if (!hasNews) {
    const rawKey = generateSecureRandomKey('wcg_news');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_news_full', 'Toàn Quyền Tin Tức (News Full Access)', ?, ?, 'NEWS_FULL', 'Toàn quyền viết bài, sửa nội dung, xóa bài vĩnh viễn và đặt lịch hẹn đăng bài chuẩn SEO.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 2. Preset Missions Full Key
  const hasMissions = list.some((r) => String(r.scope).toUpperCase() === 'MISSIONS_FULL');
  if (!hasMissions) {
    const rawKey = generateSecureRandomKey('wcg_mis');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_missions_full', 'Toàn Quyền Nhiệm Vụ (Missions Full Access)', ?, ?, 'MISSIONS_FULL', 'Toàn quyền tạo chiến dịch nhiệm vụ, nạp kho code thưởng, duyệt và từ chối bài nộp.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 3. Preset AI Pine Review Key
  const hasReview = list.some((r) => ['MISSIONS_REVIEW', 'REVIEW_ONLY'].includes(String(r.scope).toUpperCase()));
  if (!hasReview) {
    const rawKey = generateSecureRandomKey('wcg_ai');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_missions_review', 'Thẩm Định Nhiệm Vụ Pine AI (Missions Reviewer)', ?, ?, 'MISSIONS_REVIEW', 'Dành riêng cho AI Pine tra cứu danh sách nộp chờ duyệt và gửi kết quả thẩm định tự động.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires30d, nowIso).run().catch(() => {});
  }

  // 4. Preset Admin Full Key
  const hasAdmin = list.some((r) => ['ADMIN_FULL', 'FULL'].includes(String(r.scope).toUpperCase()) && r.id !== 'ak_1793169536801_vjxp');
  if (!hasAdmin) {
    const rawKey = generateSecureRandomKey('wcg_adm');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_admin_full', 'Toàn Quyền Quản Trị & Đồng Bộ (Master Admin Full)', ?, ?, 'ADMIN_FULL', 'Toàn quyền quản trị cấp cao, gọi được mọi API admin và đồng bộ dữ liệu hai chiều.', '', '', 1, '', ?)
    `).bind(keyHash, keyPrefix, nowIso).run().catch(() => {});
  }

  // 5. Preset Versatile Multi-Scope Key (Khóa API Đa Năng - 1 mã set mọi quyền)
  const hasMulti = list.some((r) => r.id === 'ak_preset_multi_versatile');
  if (!hasMulti) {
    const rawKey = generateSecureRandomKey('wcg_multi');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    const multiScope = 'NEWS_FULL,MISSIONS_FULL,GAMES_FULL,GIVEAWAYS_FULL,EVENT_SCHEDULER_FULL,STORE_FULL,MEMBERS_FULL,SYNC_FULL,API_KEYS_FULL';
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_multi_versatile', 'Khóa API Đa Năng (Universal Versatile Key)', ?, ?, ?, 'Khóa API Đa Năng cho phép Quản trị viên dùng 1 mã duy nhất để cấu hình và set linh hoạt mọi quyền trên web.', '', '', 1, '', ?)
    `).bind(keyHash, keyPrefix, multiScope, nowIso).run().catch(() => {});
  }

  // 6. Preset Giveaways Full Key (Toàn Quyền Quản Lý Giveaway)
  const hasGiveaways = list.some((r) => String(r.scope).toUpperCase() === 'GIVEAWAYS_FULL' || r.id === 'ak_preset_giveaways_full');
  if (!hasGiveaways) {
    const rawKey = generateSecureRandomKey('wcg_gw');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_giveaways_full', 'Toàn Quyền Giveaway (Giveaways Full Access)', ?, ?, 'GIVEAWAYS_FULL', 'Toàn quyền quản trị chiến dịch Giveaway, thêm/sửa/xóa đợt phát, nạp kho mã giftcode, bật tắt sự kiện và reset thời gian hồi chiêu.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 7. Preset Event Scheduler Full Key (Toàn Quyền Lịch Sự Kiện & Đếm Ngược)
  const hasEventScheduler = list.some((r) => String(r.scope).toUpperCase() === 'EVENT_SCHEDULER_FULL' || r.id === 'ak_preset_event_scheduler_full');
  if (!hasEventScheduler) {
    const rawKey = generateSecureRandomKey('wcg_ev');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_event_scheduler_full', 'Toàn Quyền Lịch Sự Kiện & Đếm Ngược (Event Scheduler Full)', ?, ?, 'EVENT_SCHEDULER_FULL', 'Toàn quyền tạo lịch đếm ngược tự động, lên lịch phát code/flash sale, bật tắt trạng thái và ghim banner.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 8. Preset Telegram Full Key (Toàn Quyền Quản Lý & Điều Hành Telegram)
  const hasTelegram = list.some((r) => String(r.scope).toUpperCase() === 'TELEGRAM_FULL' || r.id === 'ak_preset_telegram_full');
  if (!hasTelegram) {
    const rawKey = generateSecureRandomKey('wcg_tg');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_telegram_full', 'Toàn Quyền Telegram (Telegram Full & Management)', ?, ?, 'TELEGRAM_FULL', 'Toàn quyền điều hành bot và nhóm Telegram qua POST /api/telegram/manage và đăng thông báo tự động.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 9. Preset Universal Mall Master Key (Toàn Quyền Sàn TMĐT Đa Ngành)
  const hasUniversalMall = list.some((r) => r.id === 'ak_preset_universal_admin_master');
  if (!hasUniversalMall) {
    const rawKey = generateSecureRandomKey('wcg_mall');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    const mallScopes = 'UNIVERSAL_MALL_FULL,ADMIN_FULL,PRODUCTS_FULL,CATEGORIES_FULL,VOUCHERS_FULL,SHIPPING_FULL,PLATFORM_LEADS_FULL,ORDERS_FULL,MEMBERS_FULL,WALLET_MANAGE,SEPAY_FULL,MARKETPLACE_MANAGE,STORE_FULL,SYNC_FULL';
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_universal_admin_master', 'Toàn Quyền Nền Tảng Sàn Đa Ngành (Universal Mall Platform Master)', ?, ?, ?, 'Toàn quyền điều hành toàn bộ Sàn TMĐT Đa Ngành: Sản phẩm, Danh mục, Vouchers, Vận chuyển bưu chính, Khách hàng B2B, Đơn hàng, Ví tiền và Cổng SePay.', '', '', 1, '', ?)
    `).bind(keyHash, keyPrefix, mallScopes, nowIso).run().catch(() => {});
  }

  // 10. Preset Products & Categories Key (Toàn Quyền Sản Phẩm & Danh Mục Đa Ngành)
  const hasProductsManage = list.some((r) => r.id === 'ak_preset_products_manage');
  if (!hasProductsManage) {
    const rawKey = generateSecureRandomKey('wcg_prd');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_products_manage', 'Toàn Quyền Sản Phẩm & Danh Mục (Products & Categories Full)', ?, ?, 'PRODUCTS_FULL,CATEGORIES_FULL,STORE_FULL', 'Toàn quyền thêm/sửa/xóa sản phẩm đa ngành (vật lý & số), quản lý biến thể SKU, hình ảnh, thông số kỹ thuật và cấu trúc ngành hàng.', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 11. Preset Vouchers & Shipping Key (Toàn Quyền Voucher & Vận Chuyển Bưu Chính)
  const hasVouchersShipping = list.some((r) => r.id === 'ak_preset_vouchers_shipping');
  if (!hasVouchersShipping) {
    const rawKey = generateSecureRandomKey('wcg_shp');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_vouchers_shipping', 'Toàn Quyền Voucher & Vận Chuyển (Vouchers & Shipping Full)', ?, ?, 'VOUCHERS_FULL,SHIPPING_FULL,ORDERS_FULL', 'Toàn quyền quản trị mã giảm giá 2 tầng (Mã Sàn & Mã Shop), tạo và tra cứu vận đơn bưu chính tự động (GHTK, GHN, Viettel Post).', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }

  // 12. Preset Platform Leads Key (Toàn Quyền Khách Hàng Nền Tảng B2B)
  const hasPlatformLeads = list.some((r) => r.id === 'ak_preset_platform_leads');
  if (!hasPlatformLeads) {
    const rawKey = generateSecureRandomKey('wcg_lead');
    const keyHash = await computeSha256(rawKey);
    const keyPrefix = `${rawKey.slice(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    await env.DB.prepare(`
      INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
      VALUES ('ak_preset_platform_leads', 'Toàn Quyền Khách Hàng Nền Tảng B2B (Platform Leads Full)', ?, ?, 'PLATFORM_LEADS_FULL', 'Toàn quyền tra cứu, tiếp nhận và xử lý danh sách khách hàng doanh nghiệp đăng ký thuê sàn TMĐT đa ngành (Platform Solutions).', ?, '', 1, '', ?)
    `).bind(keyHash, keyPrefix, expires90d, nowIso).run().catch(() => {});
  }
}

/**
 * GET /api/api-keys
 * Lấy danh sách toàn bộ các Khóa API trong hệ thống kèm thông tin phân quyền & thời hạn
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database chưa được cấu hình.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    let adminCheck = await verifyAdminAuth(request, env, 'API_KEYS_FULL');
    if (!adminCheck.authorized) {
      // Cho phép phiên đăng nhập ADMIN thường xem danh sách với capabilities hạn chế (canManageMasterKey=false),
      // nhưng TUYỆT ĐỐI CHẶN các khóa API quyền thấp (MISSIONS_FULL, NEWS_FULL...) leo thang vào /api/api-keys.
      const sessionFallback = await verifyAdminAuth(request, env, 'NEWS_FULL');
      if (sessionFallback.authorized && sessionFallback.adminRole === 'ADMIN') {
        adminCheck = sessionFallback;
      }
    }
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Quyền truy cập bị từ chối. Yêu cầu quyền API_KEYS_FULL hoặc tài khoản quản trị.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    // Ensure preset keys exist so user sees all scopes ready to copy
    await ensureDefaultPresetKeys(env);

    const result = await env.DB.prepare(
      `SELECT id, key_name, key_prefix, scope, description, expires_at, is_active, last_used_at, created_at 
       FROM mission_ai_api_keys 
       ORDER BY created_at ASC`
    ).all<any>();

    const allRows = result?.results || [];
    const d1MasterRow = allRows.find((r: any) => r.id === 'key_system_master') || null;
    const regularKeys = allRows.filter((r: any) => r.id !== 'key_system_master');
    const hasCloudflareEnvKey = Boolean(env.ADMIN_API_KEY && env.ADMIN_API_KEY.trim().length >= 16);

    // Master Key hệ thống: hỗ trợ tạm thời mở khóa tạo/xoay trực tiếp từ Web Admin (lưu băm SHA-256 trong D1, 0 raw_key)
    // đồng thời tương thích song song khi sau này chuyển sang Cloudflare Pages Secret.
    const masterKeyInfo = {
      id: 'key_system_master',
      key_name: d1MasterRow?.key_name || 'ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)',
      key_prefix: d1MasterRow?.key_prefix || '',
      scope: 'ADMIN_FULL',
      description:
        d1MasterRow?.description ||
        'Quyền tối cao: Toàn quyền đồng bộ hệ thống, quản lý cơ sở dữ liệu D1/KV, truy cập mọi API admin.',
      is_master: true,
      has_admin_generated_key: Boolean(d1MasterRow),
      has_cloudflare_env_key: hasCloudflareEnvKey,
      is_active: d1MasterRow ? Number(d1MasterRow.is_active ?? 1) : 1,
      expires_at: d1MasterRow?.expires_at || '', // Permanent default
      last_used_at: d1MasterRow?.last_used_at || '',
      created_at: d1MasterRow?.created_at || '2026-01-01T00:00:00.000Z',
    };

    const callerHasSuperPrivilege =
      adminCheck.adminRole === 'SUPER_ADMIN' ||
      adminCheck.adminRole === 'OWNER_MASTER' ||
      adminCheck.scope === 'FULL' ||
      adminCheck.scope === 'ADMIN_FULL';

    return new Response(
      JSON.stringify({
        success: true,
        master_key: masterKeyInfo,
        keys: regularKeys,
        capabilities: {
          canManageMasterKey: callerHasSuperPrivilege,
          canCreateAdminFull: callerHasSuperPrivilege,
          actorRole:
            adminCheck.adminRole ||
            (adminCheck.scope === 'FULL' || adminCheck.scope === 'ADMIN_FULL' ? 'OWNER_MASTER' : 'ADMIN'),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi tải danh sách API keys.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/api-keys
 * Tạo khóa API mới kèm phân quyền và thời hạn hiệu lực (Time-based Permission)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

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
        JSON.stringify({ success: false, message: adminCheck.error || 'Quyền truy cập bị từ chối. Yêu cầu quyền API_KEYS_FULL hoặc SUPER_ADMIN.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      id: requestedId,
      is_master = false,
      key_name,
      scope,
      scopes,
      description = '',
      expires_at = '',
      validity_days = 0,
    } = body;

    const isMasterKeyCreate = Boolean(is_master || requestedId === 'key_system_master');
    const resolvedKeyName = isMasterKeyCreate
      ? String(key_name || 'ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao)').trim()
      : typeof key_name === 'string'
      ? key_name.trim()
      : '';

    if (!resolvedKeyName) {
      return new Response(
        JSON.stringify({ success: false, message: 'Vui lòng đặt tên định danh cho khóa API.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Validate and format scope
    let validScope = isMasterKeyCreate ? 'ADMIN_FULL' : 'NEWS_FULL';
    if (!isMasterKeyCreate) {
      if (scopes !== undefined && Array.isArray(scopes) && scopes.length > 0) {
        validScope = formatScopes(scopes);
      } else if (scope) {
        validScope = formatScopes(scope);
      }
    }

    const parsedScopesUpper = parseScopes(validScope);
    const grantsPrivilegedAccess =
      isMasterKeyCreate || containsTier0RestrictedScope(parsedScopesUpper);

    // Chống leo thang đặc quyền (Rule 10.3): Chỉ SUPER_ADMIN, OWNER_MASTER hoặc khóa ADMIN_FULL mới được phát hành khóa Tier-0 / ADMIN_FULL
    if (grantsPrivilegedAccess) {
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
            message: 'Chỉ tài khoản SUPER_ADMIN (Chủ Sàn) hoặc Master Key mới có quyền khởi tạo khóa sở hữu quyền Tier-0 / ADMIN_FULL.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    // Calculate expiration timestamp
    let finalExpiresAt = (expires_at || '').trim();
    if (!finalExpiresAt && Number(validity_days) > 0) {
      finalExpiresAt = new Date(Date.now() + Number(validity_days) * 86400000).toISOString();
    }

    // Generate random 24 bytes (48 hex chars) via WebCrypto CSPRNG
    const randomBytes = new Uint8Array(24);
    crypto.getRandomValues(randomBytes);
    const randomHex = Array.from(randomBytes).map((b) => b.toString(16).padStart(2, '0')).join('');

    let prefixTag = 'wcg_sec_';
    if (isMasterKeyCreate) prefixTag = 'wcg_adm_';
    else if (validScope.includes(',')) prefixTag = 'wcg_multi_';
    else if (validScope === 'NEWS_FULL') prefixTag = 'wcg_news_';
    else if (validScope === 'MISSIONS_FULL') prefixTag = 'wcg_mis_';
    else if (validScope === 'GIVEAWAYS_FULL') prefixTag = 'wcg_gw_';
    else if (validScope === 'EVENT_SCHEDULER_FULL') prefixTag = 'wcg_ev_';
    else if (validScope === 'MISSIONS_REVIEW' || validScope === 'REVIEW_ONLY') prefixTag = 'wcg_ai_';
    else if (validScope === 'ADMIN_FULL' || validScope === 'FULL') prefixTag = 'wcg_adm_';
    else prefixTag = 'wcg_multi_';

    const rawKey = `${prefixTag}${randomHex}`;
    const keyPrefix = `${rawKey.substring(0, 12)}••••••••••••••••••••${rawKey.slice(-4)}`;
    const keyHash = await computeSha256(rawKey);

    const idBytes = new Uint8Array(4);
    crypto.getRandomValues(idBytes);
    const idSuffix = Array.from(idBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const id = isMasterKeyCreate ? 'key_system_master' : `ak_${Date.now()}_${idSuffix}`;
    const nowIso = new Date().toISOString();
    const resolvedDesc =
      description?.trim() ||
      (isMasterKeyCreate
        ? 'Khóa ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao) tạo từ Web Quản Trị — lưu băm SHA-256 trong D1, có thể chuyển sang Cloudflare Secret sau.'
        : '');

    if (isMasterKeyCreate) {
      await env.DB.prepare(`
        INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
        VALUES ('key_system_master', ?, ?, ?, 'ADMIN_FULL', ?, ?, '', 1, '', ?)
        ON CONFLICT(id) DO UPDATE SET
          key_name = excluded.key_name,
          api_key_hash = excluded.api_key_hash,
          key_prefix = excluded.key_prefix,
          scope = 'ADMIN_FULL',
          description = excluded.description,
          expires_at = excluded.expires_at,
          raw_key = '',
          is_active = 1,
          created_at = excluded.created_at
      `).bind(
        resolvedKeyName,
        keyHash,
        keyPrefix,
        resolvedDesc,
        finalExpiresAt,
        nowIso
      ).run();

      await env.DB.prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
        VALUES (?, ?, ?, 'MASTER_ADMIN_API_KEY_GENERATED', 'key_system_master', 'WARN', ?, ?)
      `).bind(
        `sec_${Date.now()}_${idSuffix}`,
        adminCheck.adminName || 'Super Admin',
        'admin-portal',
        JSON.stringify({ key_name: resolvedKeyName, scope: 'ADMIN_FULL', key_prefix: keyPrefix, storage: 'D1_SHA256' }),
        nowIso
      ).run().catch(() => null);
    } else {
      await env.DB.prepare(`
        INSERT INTO mission_ai_api_keys (id, key_name, api_key_hash, key_prefix, scope, description, expires_at, raw_key, is_active, last_used_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, '', 1, '', ?)
      `).bind(
        id,
        resolvedKeyName,
        keyHash,
        keyPrefix,
        validScope,
        resolvedDesc,
        finalExpiresAt,
        nowIso
      ).run();
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: isMasterKeyCreate
          ? 'Đã khởi tạo mới khóa ADMIN_API_KEY (Toàn Quyền Quản Trị Tối Cao) thành công.'
          : 'Khởi tạo khóa API thành công.',
        key: {
          id,
          key_name: resolvedKeyName,
          scope: validScope,
          description: resolvedDesc,
          expires_at: finalExpiresAt,
          key_prefix: keyPrefix,
          raw_key: rawKey,
          is_master: isMasterKeyCreate,
          has_admin_generated_key: isMasterKeyCreate ? true : undefined,
          is_active: 1,
          created_at: nowIso,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Lỗi khi tạo khóa API mới.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
