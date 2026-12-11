import { verifyMemberAuth } from '../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../services/d1_service';
import {
  evaluateAdminHolidayGate,
  getMarketplaceConfig,
  resolveEffectiveStorefrontPresetId,
} from '../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../services/store_api_service';
import { parseUserAiWalletPermissions } from '../../services/user_ai_api_service';
import { bumpCatalogEpoch } from '../../services/cache_service';
import { SELLER_INITIAL_REPUTATION } from '../../services/trust_service';
import { enqueueScamRiskJob, syncSellerPaymentIdentifiersAndAssess } from '../../services/scam_risk_service';
import {
  BRAND_PRESET_IDS,
  isHolidayOrAutoPresetId,
} from '../../../src/components/seller/storefrontThemes';

const ALLOWED_BRAND_PRESETS = new Set<string>(BRAND_PRESET_IDS);

function sanitizeMediaUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return '';
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(javascript|vbscript):/i.test(trimmed)) return '';
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed.slice(0, 180000);
  }
  return '';
}

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  PEPPER_SALT?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Lấy thông tin gian hàng của thành viên hiện tại hoặc khóa API
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const [mConfig, storeAuth] = await Promise.all([
      getMarketplaceConfig(env.DB),
      verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' }),
    ]);
    const holidayAdminGate = evaluateAdminHolidayGate(mConfig);
    const portalConfig = {
      theme_preset: mConfig.seller_portal_theme_preset || 'shopee_orange',
      allow_dark_mode: mConfig.seller_portal_allow_dark_mode !== false,
      banner_vi: mConfig.seller_portal_banner_vi || '',
      banner_en: mConfig.seller_portal_banner_en || '',
    };

    if (!storeAuth.authorized || !storeAuth.seller) {
      // Nếu là phiên web nhưng chưa có gian hàng -> trả has_seller: false để web hiển thị form mở gian hàng
      if (storeAuth.authType === 'MEMBER_SESSION' && storeAuth.status === 404) {
        return new Response(
          JSON.stringify({
            success: true,
            has_seller: false,
            portal_config: portalConfig,
            holiday_admin_gate: holidayAdminGate,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Vui lòng đăng nhập hoặc cung cấp khóa API gian hàng hợp lệ.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const subRole = storeAuth.role || 'OWNER';

    // Thống kê nhanh (§4) — gom vào 1 lượt song song/batch thay cho 5-7 RTT tuần tự
    const stmtTodayRev = env.DB
      .prepare(`
        SELECT COALESCE(SUM(price_core), 0) as total
        FROM seller_orders
        WHERE seller_id = ? AND status IN ('PAID', 'DELIVERED') AND date(created_at) = date('now')
      `)
      .bind(seller.id);
    const stmtMonthRev = env.DB
      .prepare(`
        SELECT COALESCE(SUM(price_core), 0) as total
        FROM seller_orders
        WHERE seller_id = ? AND status IN ('PAID', 'DELIVERED') AND datetime(created_at) >= datetime('now', '-30 days')
      `)
      .bind(seller.id);
    const stmtReported = env.DB
      .prepare(`
        SELECT COUNT(*) as count
        FROM seller_orders
        WHERE seller_id = ? AND status = 'REPORTED'
      `)
      .bind(seller.id);
    const stmtLowStock = env.DB
      .prepare(`
        SELECT COUNT(*) as count
        FROM seller_products sp
        WHERE sp.seller_id = ? AND sp.deleted_at IS NULL AND sp.status = 'APPROVED'
          AND (
            SELECT COUNT(*) FROM seller_codes sc 
            WHERE sc.product_id = sp.id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
          ) <= sp.low_stock_threshold
      `)
      .bind(seller.id);
    const stmtTotalProd = env.DB
      .prepare("SELECT COUNT(*) as count FROM seller_products WHERE seller_id = ? AND deleted_at IS NULL")
      .bind(seller.id);

    const sepayCfgPromise = env.DB
      .prepare('SELECT is_enabled, admin_locked, fee_debt_core FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<{ is_enabled: number; admin_locked: number; fee_debt_core: number }>()
      .catch(() => null);
    const sepayExPromise = env.DB
      .prepare(`
        SELECT COUNT(*) as count
        FROM seller_sepay_transactions
        WHERE seller_id = ?
          AND status IN ('UNDERPAID', 'EXPIRED_PAYMENT', 'DUPLICATE_PAYMENT', 'UNMATCHED', 'PENDING_MANUAL_CODE')
      `)
      .bind(seller.id)
      .first<{ count: number }>()
      .catch(() => ({ count: 0 }));

    let todayRevenue: { total: number } | null = null;
    let monthRevenue: { total: number } | null = null;
    let reportedOrdersCount: { count: number } | null = null;
    let lowStockCount: { count: number } | null = null;
    let totalProducts: { count: number } | null = null;
    let sepayCfgRow: { is_enabled: number; admin_locked: number; fee_debt_core: number } | null = null;
    let sepayExRow: { count: number } | null = null;

    if (typeof (env.DB as any).batch === 'function') {
      const [coreBatch, cfgRes, exRes] = await Promise.all([
        (env.DB as any).batch([stmtTodayRev, stmtMonthRev, stmtReported, stmtLowStock, stmtTotalProd]),
        sepayCfgPromise,
        sepayExPromise,
      ]);
      todayRevenue = coreBatch?.[0]?.results?.[0] || null;
      monthRevenue = coreBatch?.[1]?.results?.[0] || null;
      reportedOrdersCount = coreBatch?.[2]?.results?.[0] || null;
      lowStockCount = coreBatch?.[3]?.results?.[0] || null;
      totalProducts = coreBatch?.[4]?.results?.[0] || null;
      sepayCfgRow = cfgRes;
      sepayExRow = exRes;
    } else {
      [todayRevenue, monthRevenue, reportedOrdersCount, lowStockCount, totalProducts, sepayCfgRow, sepayExRow] =
        await Promise.all([
          stmtTodayRev.first<{ total: number }>(),
          stmtMonthRev.first<{ total: number }>(),
          stmtReported.first<{ count: number }>(),
          stmtLowStock.first<{ count: number }>(),
          stmtTotalProd.first<{ count: number }>(),
          sepayCfgPromise,
          sepayExPromise,
        ]);
    }

    const apiWalletPerms =
      storeAuth.authSource === 'USER_API_KEY'
        ? parseUserAiWalletPermissions(storeAuth.userApiKey?.wallet_permissions)
        : null;
    const canViewWallet =
      storeAuth.authSource !== 'USER_API_KEY' ||
      Boolean(apiWalletPerms?.payment_enabled && apiWalletPerms?.wallet_view);

    const enrichedSeller = {
      ...seller,
      ...(canViewWallet
        ? { wallet_hidden: false }
        : {
            available_balance_core: null,
            pending_balance_core: null,
            withdrawn_balance_core: null,
            bank_name: null,
            bank_account: null,
            bank_account_name: null,
            wallet_hidden: true,
          }),
      holiday_opt_in: Number(seller.holiday_opt_in || 0) === 1,
      holiday_fx_enabled: seller.holiday_fx_enabled === undefined ? true : Number(seller.holiday_fx_enabled) !== 0,
      holiday_preset: seller.holiday_preset || '',
      effective_banner_preset: resolveEffectiveStorefrontPresetId({
        bannerPreset: Number(seller.holiday_opt_in || 0) === 1 ? (seller.holiday_preset || seller.banner_preset) : seller.banner_preset,
        holidayOptIn: Number(seller.holiday_opt_in || 0) === 1,
        fallbackBrandPreset: seller.banner_preset,
        adminGate: holidayAdminGate,
      }),
    };

    return new Response(
      JSON.stringify({
        success: true,
        has_seller: true,
        seller: enrichedSeller,
        is_subaccount: subRole !== 'OWNER',
        sub_role: subRole,
        portal_config: portalConfig,
        holiday_admin_gate: holidayAdminGate,
        sepay_summary: {
          configured: Boolean(sepayCfgRow),
          is_enabled: Number(sepayCfgRow?.is_enabled || 0) === 1,
          admin_locked: Number(sepayCfgRow?.admin_locked || 0) === 1,
          fee_debt_core: canViewWallet ? Number(sepayCfgRow?.fee_debt_core || 0) : null,
          open_exceptions: Number(sepayExRow?.count || 0),
        },
        stats: {
          today_revenue_core: canViewWallet ? todayRevenue?.total || 0 : null,
          month_revenue_core: canViewWallet ? monthRevenue?.total || 0 : null,
          reported_orders_count: reportedOrdersCount?.count || 0,
          low_stock_products_count: lowStockCount?.count || 0,
          total_products: totalProducts?.count || 0,
          pending_balance_core: canViewWallet ? seller.pending_balance_core || 0 : null,
          reputation_score: seller.reputation_score ?? SELLER_INITIAL_REPUTATION,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// POST: Đăng ký mở gian hàng mới
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập để đăng ký gian hàng.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const member = auth.member;
    const body = (await request.json().catch(() => ({}))) as any;
    const {
      name,
      slug,
      contact_phone,
      bank_name,
      bank_account,
      bank_account_name,
      description,
      support_hours,
      warranty_policy,
      refund_policy,
    } = body;

    if (!name || name.trim().length < 3 || name.trim().length > 50) {
      return new Response(
        JSON.stringify({ success: false, error: 'Tên gian hàng phải từ 3 đến 50 ký tự.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanSlug = (slug || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

    if (!cleanSlug || cleanSlug.length < 3 || cleanSlug.length > 50) {
      return new Response(
        JSON.stringify({ success: false, error: 'Đường dẫn gian hàng (slug) không hợp lệ (3-50 ký tự thường, số, dấu gạch ngang).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 1. Kiểm tra 1 shop / 1 member
    const existingOwnShop = await env.DB
      .prepare("SELECT id, status, reject_reason FROM sellers WHERE owner_member_id = ? AND deleted_at IS NULL LIMIT 1")
      .bind(member.id)
      .first<any>();

    if (existingOwnShop) {
      if (existingOwnShop.status === 'PENDING') {
        return new Response(
          JSON.stringify({ success: false, error: 'Hồ sơ gian hàng của bạn đang chờ quản trị viên duyệt.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      if (existingOwnShop.status === 'TRIAL' || existingOwnShop.status === 'ACTIVE') {
        return new Response(
          JSON.stringify({ success: false, error: 'Mỗi thành viên chỉ được sở hữu 1 gian hàng duy nhất.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    // 2. Kiểm tra trùng slug hoặc tên với shop khác
    const conflictCheck = await env.DB
      .prepare("SELECT id FROM sellers WHERE (slug = ? OR name = ?) AND id != COALESCE(?, '') AND deleted_at IS NULL LIMIT 1")
      .bind(cleanSlug, name.trim(), existingOwnShop?.id || null)
      .first<any>();

    if (conflictCheck) {
      return new Response(
        JSON.stringify({ success: false, error: 'Tên gian hàng hoặc đường dẫn (slug) đã được người khác sử dụng.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // 3. Kiểm tra số tài khoản ngân hàng trùng nếu có nhập
    if (
      auth.authSource === 'USER_API_KEY' &&
      ((bank_name && String(bank_name).trim()) ||
        (bank_account && String(bank_account).trim()) ||
        (bank_account_name && String(bank_account_name).trim()))
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN_OPERATION',
          error: 'Thiết lập hoặc thay đổi tài khoản ngân hàng nhận tiền của gian hàng bắt buộc thực hiện trực tiếp trên phiên Web.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (bank_account && bank_account.trim()) {
      const bankConflict = await env.DB
        .prepare("SELECT id FROM sellers WHERE bank_account = ? AND id != COALESCE(?, '') AND deleted_at IS NULL LIMIT 1")
        .bind(bank_account.trim(), existingOwnShop?.id || null)
        .first<any>();

      if (bankConflict) {
        return new Response(
          JSON.stringify({ success: false, error: 'Số tài khoản ngân hàng này đã được liên kết với một gian hàng khác.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    const isFirstTimeRegistration = !existingOwnShop;
    const sellerId = existingOwnShop?.id || `sel_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();

    if (existingOwnShop) {
      // Cập nhật lại hồ sơ nộp lại
      await env.DB
        .prepare(`
          UPDATE sellers
          SET name = ?, slug = ?, contact_phone = ?, bank_name = ?, bank_account = ?, bank_account_name = ?,
              description = ?, support_hours = ?, warranty_policy = ?, refund_policy = ?,
              status = 'PENDING', reject_reason = NULL, request_info_note = NULL, updated_at = ?
          WHERE id = ?
        `)
        .bind(
          name.trim(),
          cleanSlug,
          contact_phone?.trim() || null,
          bank_name?.trim() || null,
          bank_account?.trim() || null,
          bank_account_name?.trim() || null,
          description?.trim() || null,
          support_hours?.trim() || '08:00 - 22:00',
          warranty_policy?.trim() || null,
          refund_policy?.trim() || null,
          nowIso,
          sellerId
        )
        .run();
    } else {
      await env.DB
        .prepare(`
          INSERT INTO sellers (
            id, owner_member_id, name, slug, contact_phone, bank_name, bank_account, bank_account_name,
            description, support_hours, warranty_policy, refund_policy, status, reputation_score, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)
        `)
        .bind(
          sellerId,
          member.id,
          name.trim(),
          cleanSlug,
          contact_phone?.trim() || null,
          bank_name?.trim() || null,
          bank_account?.trim() || null,
          bank_account_name?.trim() || null,
          description?.trim() || null,
          support_hours?.trim() || '08:00 - 22:00',
          warranty_policy?.trim() || null,
          refund_policy?.trim() || null,
          SELLER_INITIAL_REPUTATION,
          nowIso,
          nowIso
        )
        .run();
    }

    // Ghi audit log
    await logAdminAudit(env.DB, {
      actorName: member.username || member.email,
      actorEmail: member.email,
      action: 'SELLER_REGISTER',
      targetId: sellerId,
      details: { name: name.trim(), slug: cleanSlug },
    });

    const riskSync = await syncSellerPaymentIdentifiersAndAssess({
      db: env.DB,
      env: env as any,
      sellerId,
      bankName: bank_name?.trim() || null,
      bankAccount: bank_account?.trim() || null,
      contactPhone: contact_phone?.trim() || null,
      linkSource: 'SELLER_REGISTER',
      actorId: member.id,
      actorName: member.username || member.email,
    }).catch(() => null);

    let finalStatus: 'PENDING' | 'TRIAL' | 'ACTIVE' = 'PENDING';
    let finalApprovalMode: 'AUTO' | null = null;
    let autoApprovedAt: string | null = null;

    if (isFirstTimeRegistration) {
      const marketplaceCfg = await getMarketplaceConfig(env.DB);
      const assessment = riskSync?.ok === true ? riskSync.assessment : null;
      const isRiskSafeZero = Boolean(
        assessment &&
        String(assessment.risk_tier || '').toUpperCase() === 'SAFE' &&
        Number(assessment.risk_score) === 0 &&
        !assessment.hard_block_reason &&
        !assessment.held_pending
      );

      if (marketplaceCfg.auto_approve_seller_enabled === true && isRiskSafeZero) {
        const targetStatus: 'TRIAL' | 'ACTIVE' =
          marketplaceCfg.auto_approve_seller_target_status === 'ACTIVE' ? 'ACTIVE' : 'TRIAL';
        const approvedNowIso = new Date().toISOString();
        const riskScoreVal = Number(assessment!.risk_score);
        const autoRes = await env.DB
          .prepare(`
            UPDATE sellers
            SET status = ?,
                approval_mode = 'AUTO',
                auto_approved_at = ?,
                auto_approved_risk_score = ?,
                trial_product_limit = CASE WHEN ? = 'TRIAL' THEN ? ELSE trial_product_limit END,
                trial_order_max = CASE WHEN ? = 'TRIAL' THEN ? ELSE trial_order_max END,
                updated_at = ?
            WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL
          `)
          .bind(
            targetStatus,
            approvedNowIso,
            riskScoreVal,
            targetStatus,
            marketplaceCfg.default_trial_product_limit,
            targetStatus,
            marketplaceCfg.default_trial_order_max,
            approvedNowIso,
            sellerId
          )
          .run();

        if (Number(autoRes?.meta?.changes || 0) === 1) {
          finalStatus = targetStatus;
          finalApprovalMode = 'AUTO';
          autoApprovedAt = approvedNowIso;
          await logAdminAudit(env.DB, {
            actorName: 'SYSTEM_AUTO_APPROVE',
            actorEmail: member.email,
            action: 'SELLER_AUTO_APPROVED',
            targetId: sellerId,
            details: {
              seller_id: sellerId,
              seller_name: name.trim(),
              slug: cleanSlug,
              target_status: targetStatus,
              risk_score: riskScoreVal,
              risk_tier: String(assessment!.risk_tier || 'SAFE'),
              approved_at: approvedNowIso,
            },
          });
        }
      }
    }

    if (typeof context.waitUntil === 'function') {
      context.waitUntil(
        enqueueScamRiskJob(env as any, {
          type: 'REASSESS_SELLER',
          sellerId,
          includeCrossLinked: true,
          computedBy: 'CF_QUEUE_SELLER_REGISTER',
          actorId: member.id,
          actorName: member.username || member.email,
        })
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message:
          finalApprovalMode === 'AUTO'
            ? `Gian hàng đã được tự động duyệt vào trạng thái ${finalStatus}.`
            : riskSync?.assessment?.held_pending
              ? 'Hồ sơ gian hàng đã gửi và được tạm giữ để rà soát an toàn thanh toán.'
              : 'Hồ sơ mở gian hàng đã được gửi và đang chờ duyệt.',
        seller_id: sellerId,
        status: finalStatus,
        approval_mode: finalApprovalMode,
        auto_approved_at: autoApprovedAt,
        scam_risk: riskSync?.assessment
          ? {
              risk_score: riskSync.assessment.risk_score,
              risk_tier: riskSync.assessment.risk_tier,
              hard_block_reason: riskSync.assessment.hard_block_reason,
              held_pending: riskSync.assessment.held_pending,
            }
          : null,
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// PUT: Cập nhật thông tin & trang trí gian hàng (tên shop, giờ hỗ trợ, chính sách, mô tả, avatar, cover, chủ đề bìa, thông báo ghim)
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Vui lòng đăng nhập hoặc cung cấp khóa API gian hàng hợp lệ.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;

    const {
      name,
      description,
      support_hours,
      warranty_policy,
      refund_policy,
      avatar_url,
      cover_url,
      contact_phone,
      bank_name,
      bank_account,
      bank_account_name,
      banner_preset,
      holiday_preset,
      holiday_opt_in,
      holiday_fx_enabled,
      pinned_notice,
      shop_categories,
    } = body;

    // HARD-BLOCK BẢO MẬT: Khóa API cá nhân TUYỆT ĐỐI KHÔNG được thay đổi tài khoản ngân hàng nhận tiền của gian hàng
    if (
      storeAuth.authSource === 'USER_API_KEY' &&
      ((bank_name !== undefined && String(bank_name || '').trim().length > 0) ||
        (bank_account !== undefined && String(bank_account || '').trim().length > 0) ||
        (bank_account_name !== undefined && String(bank_account_name || '').trim().length > 0))
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN_OPERATION',
          error: 'Thay đổi tài khoản ngân hàng nhận tiền của gian hàng bắt buộc thực hiện trực tiếp trên phiên Web.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    let cleanName: string | null = null;
    if (name !== undefined && typeof name === 'string') {
      const trimmedName = name.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
      if (trimmedName.length < 3 || trimmedName.length > 50) {
        return new Response(
          JSON.stringify({ success: false, error: 'Tên gian hàng phải từ 3 đến 50 ký tự.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const dupName = await env.DB
        .prepare('SELECT id FROM sellers WHERE LOWER(TRIM(name)) = LOWER(?) AND id != ? AND deleted_at IS NULL LIMIT 1')
        .bind(trimmedName, seller.id)
        .first<any>();
      if (dupName) {
        return new Response(
          JSON.stringify({ success: false, error: 'Tên gian hàng này đã được người khác sử dụng.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      cleanName = trimmedName;
    }

    const cleanAvatar = sanitizeMediaUrl(avatar_url);
    const cleanCover = sanitizeMediaUrl(cover_url);
    const rawBannerStr = typeof banner_preset === 'string' ? banner_preset.trim() : '';
    const cleanBrandBannerPreset = rawBannerStr && ALLOWED_BRAND_PRESETS.has(rawBannerStr) ? rawBannerStr : null;
    const rawHolidayPresetStr =
      holiday_preset !== undefined
        ? String(holiday_preset || '').trim()
        : isHolidayOrAutoPresetId(rawBannerStr)
        ? rawBannerStr
        : '';
    const cleanHolidayPreset =
      holiday_preset !== undefined || isHolidayOrAutoPresetId(rawBannerStr)
        ? isHolidayOrAutoPresetId(rawHolidayPresetStr)
          ? rawHolidayPresetStr
          : ''
        : null;
    const cleanHolidayOptIn =
      holiday_opt_in !== undefined ? (holiday_opt_in === true || Number(holiday_opt_in) === 1 ? 1 : 0) : null;
    const cleanHolidayFxEnabled =
      holiday_fx_enabled !== undefined ? (holiday_fx_enabled === true || Number(holiday_fx_enabled) === 1 ? 1 : 0) : null;
    const cleanPinnedNotice =
      pinned_notice !== undefined
        ? String(pinned_notice || '').replace(/[<>]/g, '').trim().slice(0, 240)
        : null;
    const cleanShopCategoriesJson =
      Array.isArray(shop_categories)
        ? JSON.stringify(
            shop_categories
              .map((c: any) => String(c || '').replace(/[<>]/g, '').trim().slice(0, 60))
              .filter(Boolean)
              .slice(0, 15)
          )
        : null;

    const nowIso = new Date().toISOString();

    await env.DB
      .prepare(`
        UPDATE sellers
        SET name = COALESCE(?, name),
            description = COALESCE(?, description),
            support_hours = COALESCE(?, support_hours),
            warranty_policy = COALESCE(?, warranty_policy),
            refund_policy = COALESCE(?, refund_policy),
            avatar_url = CASE WHEN ? IS NOT NULL THEN ? ELSE avatar_url END,
            cover_url = CASE WHEN ? IS NOT NULL THEN ? ELSE cover_url END,
            contact_phone = COALESCE(?, contact_phone),
            bank_name = COALESCE(?, bank_name),
            bank_account = COALESCE(?, bank_account),
            bank_account_name = COALESCE(?, bank_account_name),
            banner_preset = COALESCE(?, banner_preset),
            holiday_preset = COALESCE(?, holiday_preset),
            holiday_opt_in = COALESCE(?, holiday_opt_in),
            holiday_fx_enabled = COALESCE(?, holiday_fx_enabled),
            pinned_notice = CASE WHEN ? IS NOT NULL THEN ? ELSE pinned_notice END,
            shop_categories_json = COALESCE(?, shop_categories_json),
            updated_at = ?
        WHERE id = ?
      `)
      .bind(
        cleanName,
        description !== undefined ? String(description || '').slice(0, 600) : null,
        support_hours !== undefined ? String(support_hours || '').slice(0, 80) : null,
        warranty_policy !== undefined ? String(warranty_policy || '').slice(0, 400) : null,
        refund_policy !== undefined ? String(refund_policy || '').slice(0, 400) : null,
        cleanAvatar !== undefined ? cleanAvatar : null,
        cleanAvatar !== undefined ? (cleanAvatar || null) : null,
        cleanCover !== undefined ? cleanCover : null,
        cleanCover !== undefined ? (cleanCover || null) : null,
        contact_phone !== undefined ? String(contact_phone || '').trim().slice(0, 40) : null,
        bank_name !== undefined && String(bank_name || '').trim() ? String(bank_name).trim().slice(0, 80) : null,
        bank_account !== undefined && String(bank_account || '').trim() ? String(bank_account).trim().slice(0, 50) : null,
        bank_account_name !== undefined && String(bank_account_name || '').trim() ? String(bank_account_name).trim().slice(0, 100) : null,
        cleanBrandBannerPreset,
        cleanHolidayPreset,
        cleanHolidayOptIn,
        cleanHolidayFxEnabled,
        pinned_notice !== undefined ? cleanPinnedNotice : null,
        pinned_notice !== undefined ? (cleanPinnedNotice || null) : null,
        cleanShopCategoriesJson,
        nowIso,
        seller.id
      )
      .run();

    const shouldResyncRisk =
      (contact_phone !== undefined && String(contact_phone || '').trim().length > 0) ||
      (bank_account !== undefined && String(bank_account || '').trim().length > 0) ||
      (bank_name !== undefined && String(bank_name || '').trim().length > 0);

    const riskSync = shouldResyncRisk
      ? await syncSellerPaymentIdentifiersAndAssess({
          db: env.DB,
          env: env as any,
          sellerId: seller.id,
          bankName:
            bank_name !== undefined && String(bank_name || '').trim()
              ? String(bank_name).trim()
              : seller.bank_name || null,
          bankAccount:
            bank_account !== undefined && String(bank_account || '').trim()
              ? String(bank_account).trim()
              : undefined,
          contactPhone:
            contact_phone !== undefined && String(contact_phone || '').trim()
              ? String(contact_phone).trim()
              : undefined,
          linkSource: 'SELLER_PROFILE_UPDATE',
          actorId: seller.owner_member_id || null,
          actorName: seller.name || null,
        }).catch(() => null)
      : null;

    if (shouldResyncRisk && typeof context.waitUntil === 'function') {
      context.waitUntil(
        enqueueScamRiskJob(env as any, {
          type: 'REASSESS_SELLER',
          sellerId: seller.id,
          includeCrossLinked: true,
          computedBy: 'CF_QUEUE_SELLER_PROFILE',
          actorId: seller.owner_member_id || null,
          actorName: seller.name || null,
        })
      );
    }

    await bumpCatalogEpoch(env.DB).catch(() => {});

    const [updatedSeller, mConfig] = await Promise.all([
      env.DB.prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1').bind(seller.id).first<any>().catch(() => null),
      getMarketplaceConfig(env.DB),
    ]);
    const holidayAdminGate = evaluateAdminHolidayGate(mConfig);
    const mergedSeller = updatedSeller || seller;
    const putApiWalletPerms =
      storeAuth.authSource === 'USER_API_KEY'
        ? parseUserAiWalletPermissions(storeAuth.userApiKey?.wallet_permissions)
        : null;
    const putCanViewWallet =
      storeAuth.authSource !== 'USER_API_KEY' ||
      Boolean(putApiWalletPerms?.payment_enabled && putApiWalletPerms?.wallet_view);
    const enrichedUpdatedSeller = {
      ...mergedSeller,
      ...(putCanViewWallet
        ? { wallet_hidden: false }
        : {
            available_balance_core: null,
            pending_balance_core: null,
            withdrawn_balance_core: null,
            bank_name: null,
            bank_account: null,
            bank_account_name: null,
            wallet_hidden: true,
          }),
      holiday_opt_in: Number(mergedSeller.holiday_opt_in || 0) === 1,
      holiday_fx_enabled:
        mergedSeller.holiday_fx_enabled === undefined ? true : Number(mergedSeller.holiday_fx_enabled) !== 0,
      holiday_preset: mergedSeller.holiday_preset || '',
      effective_banner_preset: resolveEffectiveStorefrontPresetId({
        bannerPreset:
          Number(mergedSeller.holiday_opt_in || 0) === 1
            ? mergedSeller.holiday_preset || mergedSeller.banner_preset
            : mergedSeller.banner_preset,
        holidayOptIn: Number(mergedSeller.holiday_opt_in || 0) === 1,
        fallbackBrandPreset: mergedSeller.banner_preset,
        adminGate: holidayAdminGate,
      }),
    };

    return new Response(
      JSON.stringify({
        success: true,
        message: riskSync?.assessment?.held_pending
          ? 'Đã cập nhật thông tin nhưng gian hàng tạm chuyển Chờ duyệt để kiểm tra an toàn thanh toán.'
          : 'Đã cập nhật thông tin và giao diện gian hàng thành công.',
        seller: enrichedUpdatedSeller,
        holiday_admin_gate: holidayAdminGate,
        scam_risk: riskSync?.assessment
          ? {
              risk_score: riskSync.assessment.risk_score,
              risk_tier: riskSync.assessment.risk_tier,
              hard_block_reason: riskSync.assessment.hard_block_reason,
              held_pending: riskSync.assessment.held_pending,
            }
          : null,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// PATCH: Bật/tắt chế độ nghỉ bán 1 chạm (§6.4)
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Vui lòng đăng nhập hoặc cung cấp khóa API gian hàng hợp lệ.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;
    const { is_vacation } = body;

    const vacationVal = is_vacation ? 1 : 0;
    await env.DB
      .prepare("UPDATE sellers SET is_vacation = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(vacationVal, seller.id)
      .run();

    return new Response(
      JSON.stringify({
        success: true,
        is_vacation: vacationVal,
        message: vacationVal === 1 ? 'Đã bật chế độ nghỉ bán. Toàn bộ sản phẩm sẽ tạm ẩn ngoài web khách.' : 'Đã tắt chế độ nghỉ bán. Gian hàng đã mở lại bình thường.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
