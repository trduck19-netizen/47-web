import { verifyMemberAuth } from '../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../services/d1_service';
import {
  evaluateAdminHolidayGate,
  getMarketplaceConfig,
  getMarketplaceConfigStrict,
  resolveEffectiveStorefrontPresetId,
} from '../../services/marketplace_service';
import { insertSecurityAuditLog, verifyStoreApiAccess } from '../../services/store_api_service';
import { parseUserAiWalletPermissions } from '../../services/user_ai_api_service';
import { bumpCatalogEpoch } from '../../services/cache_service';
import {
  activateDormantSellerClockIfNeeded,
  buildSellerLifecycleSummary,
  enforceSellerNotExpired,
  getSellersColumnsSafe,
  hasLifecycle0089Columns,
  resolveSellerEffectiveQuotas,
} from '../../services/seller_lifecycle_service';
import { SELLER_INITIAL_REPUTATION } from '../../services/trust_service';
import { enqueueScamRiskJob, syncSellerPaymentIdentifiersAndAssess } from '../../services/scam_risk_service';
import {
  evaluateAutoShopOnboardingGuard,
  recordAutoShopOnboardingLog,
} from '../../services/auto_shop_guard_service';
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
  if (/[\x00-\x1f\x7f"'<>`\\]/.test(trimmed)) return '';
  if (/^(javascript|vbscript):/i.test(trimmed)) return '';
  if (trimmed.startsWith('data:image/')) {
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
      return trimmed.slice(0, 180000);
    }
    return '';
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || /\s/.test(trimmed)) return '';
    return trimmed.slice(0, 2048);
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    if (/\s/.test(trimmed)) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      if (parsed.username || parsed.password) return '';
      return parsed.toString().slice(0, 2048);
    } catch {
      return '';
    }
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
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Seller-Id',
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
      platform_wallet_enabled: (mConfig as any)?.platform_wallet_enabled === true,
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

    let seller: any = storeAuth.seller;
    const subRole = storeAuth.role || 'OWNER';

    const expCheck = await enforceSellerNotExpired(env.DB, seller, env).catch(() => null);
    if (expCheck?.flipped) {
      const refreshedSeller = await env.DB
        .prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1')
        .bind(seller.id)
        .first<any>()
        .catch(() => null);
      if (refreshedSeller) seller = refreshedSeller;
    }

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
      subRole === 'OWNER' &&
      (storeAuth.authSource !== 'USER_API_KEY' ||
        Boolean(apiWalletPerms?.payment_enabled && apiWalletPerms?.wallet_view));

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

    const totalProductsCount = Number(totalProducts?.count || 0);
    const effectiveQuotas = resolveSellerEffectiveQuotas(seller, totalProductsCount, mConfig);
    const lifecycle = buildSellerLifecycleSummary(seller, mConfig);

    // List all accessible stores (owned + subaccounts) so staff with a DORMANT personal shell can switch via X-Seller-Id
    const availableStores: Array<{ id: string; name: string; slug: string; status: string; role: string }> = [];
    if (storeAuth.memberId) {
      const [ownedRows, subRows] = await Promise.all([
        env.DB.prepare('SELECT id, name, slug, status FROM sellers WHERE owner_member_id = ? AND deleted_at IS NULL LIMIT 5')
          .bind(storeAuth.memberId)
          .all<any>()
          .catch(() => ({ results: [] })),
        env.DB.prepare(`
            SELECT s.id, s.name, s.slug, s.status, sa.role
            FROM seller_subaccounts sa
            JOIN sellers s ON sa.seller_id = s.id
            WHERE sa.member_id = ? AND s.deleted_at IS NULL
            ORDER BY sa.created_at ASC
            LIMIT 20
          `)
          .bind(storeAuth.memberId)
          .all<any>()
          .catch(() => ({ results: [] })),
      ]);
      const seenIds = new Set<string>();
      for (const r of subRows?.results || []) {
        if (!r?.id || seenIds.has(String(r.id))) continue;
        seenIds.add(String(r.id));
        availableStores.push({
          id: String(r.id),
          name: String(r.name || ''),
          slug: String(r.slug || ''),
          status: String(r.status || ''),
          role: String(r.role || 'VIEW_ORDERS'),
        });
      }
      for (const r of ownedRows?.results || []) {
        if (!r?.id || seenIds.has(String(r.id))) continue;
        seenIds.add(String(r.id));
        availableStores.push({
          id: String(r.id),
          name: String(r.name || ''),
          slug: String(r.slug || ''),
          status: String(r.status || ''),
          role: 'OWNER',
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        has_seller: true,
        seller: enrichedSeller,
        available_stores: availableStores,
        effective_quotas: effectiveQuotas,
        lifecycle,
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
          total_products: totalProductsCount,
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
      payment_guarantee_policy,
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

    const cleanName = name.trim();
    const cleanPhone = contact_phone ? String(contact_phone).trim() : null;
    const cleanBankName = bank_name ? String(bank_name).trim() : null;
    const cleanBankAccount = bank_account ? String(bank_account).trim() : null;
    const cleanBankAccountName = bank_account_name ? String(bank_account_name).trim() : null;
    const cleanDesc = description ? String(description).trim() : null;
    const cleanSupportHours = support_hours ? String(support_hours).trim() : '08:00 - 22:00';
    const cleanWarranty = warranty_policy ? String(warranty_policy).replace(/[<>]/g, '').trim().slice(0, 400) : null;
    const cleanRefund = refund_policy ? String(refund_policy).replace(/[<>]/g, '').trim().slice(0, 400) : null;
    const cleanPaymentGuarantee = payment_guarantee_policy
      ? String(payment_guarantee_policy).replace(/[<>]/g, '').trim().slice(0, 400)
      : null;

    // 1. P1-10 (H2-3): Kiểm tra 1 shop / 1 member (gồm cả bản ghi đã xóa mềm / SUSPENDED)
    // Cho phép nộp lại khi hồ sơ trước ở trạng thái REJECTED chưa xóa mềm, hoặc nâng cấp gian hàng mặc định DORMANT tại chỗ; mọi trạng thái khác trả 403.
    const existingOwnShop = await env.DB
      .prepare('SELECT id, status, reject_reason, deleted_at FROM sellers WHERE owner_member_id = ? LIMIT 1')
      .bind(member.id)
      .first<any>();

    const ownStatus = existingOwnShop ? String(existingOwnShop.status || '').toUpperCase() : '';
    const isDormantUpgrade = Boolean(existingOwnShop && !existingOwnShop.deleted_at && ownStatus === 'DORMANT');

    if (existingOwnShop) {
      if (existingOwnShop.deleted_at || (ownStatus !== 'REJECTED' && ownStatus !== 'DORMANT')) {
        const reasonMsg =
          ownStatus === 'PENDING'
            ? 'Hồ sơ gian hàng của bạn đang chờ quản trị viên duyệt.'
            : ownStatus === 'TRIAL' || ownStatus === 'ACTIVE'
              ? 'Mỗi thành viên chỉ được sở hữu 1 gian hàng duy nhất.'
              : ownStatus === 'SUSPENDED' || ownStatus === 'BANNED'
                ? 'Gian hàng của bạn đang bị tạm khóa/đình chỉ, không thể tự mở khóa bằng đăng ký lại.'
                : 'Không thể đăng ký lại gian hàng với trạng thái hiện tại.';
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_REAPPLY_FORBIDDEN',
            error: reasonMsg,
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    // 2. P1-10 (H2-3): Kiểm tra trùng slug trên TOÀN BẢNG (kể cả deleted_at IS NOT NULL do UNIQUE(slug))
    // và trùng tên trên các gian hàng đang hoạt động
    const conflictCheck = await env.DB
      .prepare(
        `SELECT id FROM sellers
         WHERE (slug = ? OR (LOWER(TRIM(name)) = LOWER(?) AND deleted_at IS NULL))
           AND id != COALESCE(?, '')
         LIMIT 1`
      )
      .bind(cleanSlug, cleanName, existingOwnShop?.id || null)
      .first<any>();

    if (conflictCheck) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_SLUG_OR_NAME_CONFLICT',
          error: 'Tên gian hàng hoặc đường dẫn (slug) đã được người khác sử dụng.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // 3. Kiểm tra số tài khoản ngân hàng trùng nếu có nhập
    if (
      auth.authSource === 'USER_API_KEY' &&
      (cleanBankName || cleanBankAccount || cleanBankAccountName)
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

    if (cleanBankAccount) {
      const bankConflict = await env.DB
        .prepare(
          `SELECT id FROM sellers
           WHERE TRIM(COALESCE(bank_account, '')) = ?
             AND id != COALESCE(?, '')
             AND deleted_at IS NULL
           LIMIT 1`
        )
        .bind(cleanBankAccount, existingOwnShop?.id || null)
        .first<any>();

      if (bankConflict) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_BANK_ACCOUNT_CONFLICT',
            error: 'Số tài khoản ngân hàng này đã được liên kết với một gian hàng khác.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    // Chặng 10B: Auto-Shop Anti-Spam Guard (reserved slugs, banned account, 24h IP/device velocity, soft risk)
    const onboardingGuard = await evaluateAutoShopOnboardingGuard({
      db: env.DB,
      request,
      member: member as any,
      requestedSlug: cleanSlug,
      requestedName: cleanName,
    });
    if (onboardingGuard.decision === 'BLOCKED_SPAM') {
      await recordAutoShopOnboardingLog(env.DB, {
        memberId: member.id,
        requestedSlug: cleanSlug,
        guard: onboardingGuard,
        finalDecision: 'BLOCKED_SPAM',
        actorName: member.username || member.email,
        actorEmail: member.email,
      });
      return new Response(
        JSON.stringify({
          success: false,
          code: onboardingGuard.blockCode || 'AUTO_SHOP_BLOCKED',
          error: onboardingGuard.blockError || 'Yêu cầu mở gian hàng bị chặn bởi bộ lọc chống spam.',
          risk_score: onboardingGuard.riskScore,
          reasons: onboardingGuard.reasons,
        }),
        { status: onboardingGuard.blockStatus || 400, headers: CORS_HEADERS }
      );
    }

    const isFirstTimeRegistration = !existingOwnShop || isDormantUpgrade;
    const sellerCols = await getSellersColumnsSafe(env.DB);
    const has0089Cols = hasLifecycle0089Columns(sellerCols);
    const sellerId = existingOwnShop?.id || `sel_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();
    const bankAccountKey = cleanBankAccount || '';

    // P1-10 (H2-3) & P2-2 (H2-4): Atomic db.batch() with entry/exit bad_invariant guards
    // (KNOWN_ISSUES §1.A.3) blocking concurrent duplicate owner_member_id, slug, name, or active bank_account,
    // and clearing stale approval_mode / auto_approved_* metadata on REJECTED/DORMANT upgrade/resubmission.
    const lifecycleResetSql = has0089Cols
      ? ', is_auto_provisioned = 0, trial_clock_started_at = NULL, expires_at = NULL'
      : '';
    const registrationBatch: D1PreparedStatement[] = existingOwnShop
      ? [
          env.DB
            .prepare(
              `SELECT CASE
                 WHEN EXISTS (
                   SELECT 1 FROM sellers
                   WHERE id = ? AND owner_member_id = ? AND status IN ('REJECTED', 'DORMANT') AND deleted_at IS NULL
                 )
                 AND NOT EXISTS (SELECT 1 FROM sellers WHERE slug = ? AND id != ?)
                 AND NOT EXISTS (SELECT 1 FROM sellers WHERE LOWER(TRIM(name)) = LOWER(?) AND deleted_at IS NULL AND id != ?)
                 AND (? = '' OR NOT EXISTS (
                   SELECT 1 FROM sellers
                   WHERE TRIM(COALESCE(bank_account, '')) = ? AND deleted_at IS NULL AND id != ?
                 ))
                 THEN 1
                 ELSE json('{"bad_invariant')
               END`
            )
            .bind(
              sellerId,
              member.id,
              cleanSlug,
              sellerId,
              cleanName,
              sellerId,
              bankAccountKey,
              bankAccountKey,
              sellerId
            ),
          env.DB
            .prepare(
              `UPDATE sellers
               SET name = ?, slug = ?, contact_phone = ?, bank_name = ?, bank_account = ?, bank_account_name = ?,
                   description = ?, support_hours = ?, warranty_policy = ?, refund_policy = ?,
                   status = 'PENDING',
                   approval_mode = NULL,
                   auto_approved_at = NULL,
                   auto_approved_risk_score = NULL,
                   reject_reason = NULL,
                   request_info_note = NULL${lifecycleResetSql},
                   updated_at = ?
               WHERE id = ? AND owner_member_id = ? AND status IN ('REJECTED', 'DORMANT') AND deleted_at IS NULL`
            )
            .bind(
              cleanName,
              cleanSlug,
              cleanPhone,
              cleanBankName,
              cleanBankAccount,
              cleanBankAccountName,
              cleanDesc,
              cleanSupportHours,
              cleanWarranty,
              cleanRefund,
              nowIso,
              sellerId,
              member.id
            ),
          env.DB
            .prepare(
              `SELECT CASE
                 WHEN EXISTS (
                   SELECT 1 FROM sellers
                   WHERE id = ? AND owner_member_id = ? AND status = 'PENDING' AND slug = ? AND updated_at = ?
                     AND approval_mode IS NULL AND auto_approved_at IS NULL AND auto_approved_risk_score IS NULL
                 )
                 AND (? = '' OR (
                   SELECT COUNT(*) FROM sellers
                   WHERE TRIM(COALESCE(bank_account, '')) = ? AND deleted_at IS NULL
                 ) = 1)
                 THEN 1
                 ELSE json('{"bad_invariant')
               END`
            )
            .bind(sellerId, member.id, cleanSlug, nowIso, bankAccountKey, bankAccountKey),
        ]
      : [
          env.DB
            .prepare(
              `SELECT CASE
                 WHEN NOT EXISTS (SELECT 1 FROM sellers WHERE owner_member_id = ?)
                 AND NOT EXISTS (SELECT 1 FROM sellers WHERE slug = ?)
                 AND NOT EXISTS (SELECT 1 FROM sellers WHERE LOWER(TRIM(name)) = LOWER(?) AND deleted_at IS NULL)
                 AND (? = '' OR NOT EXISTS (
                   SELECT 1 FROM sellers
                   WHERE TRIM(COALESCE(bank_account, '')) = ? AND deleted_at IS NULL
                 ))
                 THEN 1
                 ELSE json('{"bad_invariant')
               END`
            )
            .bind(member.id, cleanSlug, cleanName, bankAccountKey, bankAccountKey),
          env.DB
            .prepare(
              `INSERT INTO sellers (
                 id, owner_member_id, name, slug, contact_phone, bank_name, bank_account, bank_account_name,
                 description, support_hours, warranty_policy, refund_policy, status, reputation_score, created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?)`
            )
            .bind(
              sellerId,
              member.id,
              cleanName,
              cleanSlug,
              cleanPhone,
              cleanBankName,
              cleanBankAccount,
              cleanBankAccountName,
              cleanDesc,
              cleanSupportHours,
              cleanWarranty,
              cleanRefund,
              SELLER_INITIAL_REPUTATION,
              nowIso,
              nowIso
            ),
          env.DB
            .prepare(
              `SELECT CASE
                 WHEN EXISTS (
                   SELECT 1 FROM sellers
                   WHERE id = ? AND owner_member_id = ? AND status = 'PENDING' AND slug = ?
                 )
                 AND (? = '' OR (
                   SELECT COUNT(*) FROM sellers
                   WHERE TRIM(COALESCE(bank_account, '')) = ? AND deleted_at IS NULL
                 ) = 1)
                 THEN 1
                 ELSE json('{"bad_invariant')
               END`
            )
            .bind(sellerId, member.id, cleanSlug, bankAccountKey, bankAccountKey),
        ];

    try {
      await env.DB.batch(registrationBatch);
    } catch (batchErr: any) {
      const errMsg = String(batchErr?.message || batchErr || '');
      if (/malformed JSON|bad_invariant|UNIQUE constraint failed/i.test(errMsg)) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SELLER_REGISTRATION_CONFLICT',
            error: 'Thông tin đăng ký gian hàng (đường dẫn slug, tên shop, chủ sở hữu hoặc số tài khoản ngân hàng) bị trùng lặp hoặc thay đổi đồng thời.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw batchErr;
    }

    if (cleanPaymentGuarantee !== null) {
      await env.DB
        .prepare('UPDATE sellers SET payment_guarantee_policy = ? WHERE id = ?')
        .bind(cleanPaymentGuarantee, sellerId)
        .run()
        .catch(() => null);
    }

    // Ghi audit log
    await logAdminAudit(env.DB, {
      actorName: member.username || member.email,
      actorEmail: member.email,
      action: 'SELLER_REGISTER',
      targetId: sellerId,
      details: { name: cleanName, slug: cleanSlug },
    });

    const riskSync = await syncSellerPaymentIdentifiersAndAssess({
      db: env.DB,
      env: env as any,
      sellerId,
      bankName: cleanBankName,
      bankAccount: cleanBankAccount,
      contactPhone: cleanPhone,
      linkSource: 'SELLER_REGISTER',
      actorId: member.id,
      actorName: member.username || member.email,
    }).catch(() => null);

    let finalStatus: 'PENDING' | 'TRIAL' | 'ACTIVE' = 'PENDING';
    let finalApprovalMode: 'AUTO' | 'AUTO_PROVISION_PROFILE' | null = null;
    let autoApprovedAt: string | null = null;
    let trialClockStartedAt: string | null = null;
    let trialExpiresAt: string | null = null;

    // P1-8 (H2-1): Block auto-approve unless:
    // (1) First-time registration (not REJECTED resubmission)
    // (2) Authenticated via Web SESSION (NEVER USER_API_KEY)
    // (3) Non-empty normalized bank_name, bank_account, and contact_phone were provided AND linked
    // (4) Marketplace config read strictly succeeded with auto_approve_seller_enabled === true
    // (5) Scam risk engine completed with zero read errors and SAFE risk_score === 0
    const hasRequiredAutoApproveIdentity = Boolean(
      auth.authSource !== 'USER_API_KEY' &&
      cleanBankName &&
      cleanBankName.length >= 2 &&
      cleanBankAccount &&
      cleanPhone &&
      riskSync?.ok === true &&
      riskSync?.linked_bank_account === true &&
      riskSync?.linked_contact_phone === true
    );

    const cfgRead =
      isFirstTimeRegistration && auth.authSource !== 'USER_API_KEY'
        ? await getMarketplaceConfigStrict(env.DB)
        : null;
    const marketplaceCfg = cfgRead && cfgRead.ok ? cfgRead.config : null;
    const assessment = riskSync?.ok === true ? riskSync.assessment : null;
    const isRiskSafeZero = Boolean(
      riskSync?.ok === true &&
      assessment &&
      String(assessment.risk_tier || '').toUpperCase() === 'SAFE' &&
      Number(assessment.risk_score) === 0 &&
      !assessment.hard_block_reason &&
      !assessment.held_pending
    );

    if (isFirstTimeRegistration && hasRequiredAutoApproveIdentity) {
      if (
        marketplaceCfg?.auto_approve_seller_enabled === true &&
        isRiskSafeZero &&
        onboardingGuard.decision === 'AUTO_APPROVED'
      ) {
        const targetStatus: 'TRIAL' | 'ACTIVE' =
          marketplaceCfg.auto_approve_seller_target_status === 'ACTIVE' ? 'ACTIVE' : 'TRIAL';
        const approvedNowIso = new Date().toISOString();
        const trialExpiryIso = new Date(
          Date.now() + Math.max(1, Number(marketplaceCfg.default_trial_initial_days || 7)) * 86400 * 1000
        ).toISOString();
        const riskScoreVal = Number(assessment!.risk_score);
        const autoRes = await env.DB
          .prepare(
            has0089Cols
              ? `
                UPDATE sellers
                SET status = ?,
                    approval_mode = 'AUTO',
                    auto_approved_at = ?,
                    auto_approved_risk_score = ?,
                    trial_product_limit = CASE WHEN ? = 'TRIAL' THEN ? ELSE trial_product_limit END,
                    trial_order_max = CASE WHEN ? = 'TRIAL' THEN ? ELSE trial_order_max END,
                    trial_clock_started_at = CASE WHEN ? = 'TRIAL' THEN COALESCE(trial_clock_started_at, ?) ELSE trial_clock_started_at END,
                    expires_at = CASE WHEN ? = 'TRIAL' THEN COALESCE(expires_at, ?) ELSE NULL END,
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL
              `
              : `
                UPDATE sellers
                SET status = ?,
                    approval_mode = 'AUTO',
                    auto_approved_at = ?,
                    auto_approved_risk_score = ?,
                    trial_product_limit = CASE WHEN ? = 'TRIAL' THEN ? ELSE trial_product_limit END,
                    trial_order_max = CASE WHEN ? = 'TRIAL' THEN ? ELSE trial_order_max END,
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL
              `
          )
          .bind(
            ...(has0089Cols
              ? [
                  targetStatus,
                  approvedNowIso,
                  riskScoreVal,
                  targetStatus,
                  marketplaceCfg.default_trial_product_limit,
                  targetStatus,
                  marketplaceCfg.default_trial_order_max,
                  targetStatus,
                  approvedNowIso,
                  targetStatus,
                  trialExpiryIso,
                  approvedNowIso,
                  sellerId,
                ]
              : [
                  targetStatus,
                  approvedNowIso,
                  riskScoreVal,
                  targetStatus,
                  marketplaceCfg.default_trial_product_limit,
                  targetStatus,
                  marketplaceCfg.default_trial_order_max,
                  approvedNowIso,
                  sellerId,
                ])
          )
          .run();

        if (Number(autoRes?.meta?.changes || 0) === 1) {
          finalStatus = targetStatus;
          finalApprovalMode = 'AUTO';
          autoApprovedAt = approvedNowIso;
          if (targetStatus === 'TRIAL') {
            trialClockStartedAt = approvedNowIso;
            trialExpiresAt = trialExpiryIso;
          }
          await logAdminAudit(env.DB, {
            actorName: 'SYSTEM_AUTO_APPROVE',
            actorEmail: member.email,
            action: 'SELLER_AUTO_APPROVED',
            targetId: sellerId,
            details: {
              seller_id: sellerId,
              seller_name: cleanName,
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

    // P0-1 Onboarding Fix: First activation of an existing DORMANT shop via profile form
    // (never REJECTED resubmissions, never USER_API_KEY) transitions cleanly DORMANT -> TRIAL
    // instead of regressing to PENDING when risk assessment succeeded strictly SAFE (score === 0).
    if (
      finalStatus === 'PENDING' &&
      isDormantUpgrade &&
      auth.authSource !== 'USER_API_KEY' &&
      marketplaceCfg &&
      marketplaceCfg.auto_provision_default_shop_on_register !== false &&
      isRiskSafeZero &&
      onboardingGuard.decision === 'AUTO_APPROVED'
    ) {
      const profileNowIso = new Date().toISOString();
      const profileTrialExpiryIso = new Date(
        Date.now() + Math.max(1, Number(marketplaceCfg.default_trial_initial_days || 7)) * 86400 * 1000
      ).toISOString();
      const dormantTrialRes = await env.DB
        .prepare(
          has0089Cols
            ? `
              UPDATE sellers
              SET status = 'TRIAL',
                  approval_mode = 'AUTO_PROVISION_PROFILE',
                  trial_product_limit = ?,
                  trial_order_max = ?,
                  trial_clock_started_at = COALESCE(trial_clock_started_at, ?),
                  expires_at = COALESCE(expires_at, ?),
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL
            `
            : `
              UPDATE sellers
              SET status = 'TRIAL',
                  approval_mode = 'AUTO_PROVISION_PROFILE',
                  trial_product_limit = ?,
                  trial_order_max = ?,
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING' AND deleted_at IS NULL
            `
        )
        .bind(
          ...(has0089Cols
            ? [
                marketplaceCfg.default_trial_product_limit,
                marketplaceCfg.default_trial_order_max,
                profileNowIso,
                profileTrialExpiryIso,
                profileNowIso,
                sellerId,
              ]
            : [
                marketplaceCfg.default_trial_product_limit,
                marketplaceCfg.default_trial_order_max,
                profileNowIso,
                sellerId,
              ])
        )
        .run();

      if (Number(dormantTrialRes?.meta?.changes || 0) === 1) {
        finalStatus = 'TRIAL';
        finalApprovalMode = 'AUTO_PROVISION_PROFILE';
        trialClockStartedAt = profileNowIso;
        trialExpiresAt = profileTrialExpiryIso;
        await logAdminAudit(env.DB, {
          actorName: 'SYSTEM_AUTO_PROVISION_PROFILE',
          actorEmail: member.email,
          action: 'SELLER_DORMANT_ACTIVATED_TRIAL',
          targetId: sellerId,
          details: {
            seller_id: sellerId,
            seller_name: cleanName,
            slug: cleanSlug,
            target_status: 'TRIAL',
            approval_mode: 'AUTO_PROVISION_PROFILE',
            risk_score: Number(assessment!.risk_score),
            risk_tier: String(assessment!.risk_tier || 'SAFE'),
            trial_clock_started_at: profileNowIso,
            expires_at: profileTrialExpiryIso,
          },
        });
      }
    }

    await recordAutoShopOnboardingLog(env.DB, {
      memberId: member.id,
      requestedSlug: cleanSlug,
      guard: onboardingGuard,
      finalDecision:
        finalApprovalMode === 'AUTO' || finalApprovalMode === 'AUTO_PROVISION_PROFILE'
          ? 'AUTO_APPROVED'
          : 'QUEUED_REVIEW',
      sellerId,
      actorName: member.username || member.email,
      actorEmail: member.email,
    });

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
            : finalApprovalMode === 'AUTO_PROVISION_PROFILE'
              ? 'Gian hàng đã được kích hoạt vào giai đoạn Dùng thử (TRIAL).'
              : riskSync?.assessment?.held_pending
                ? 'Hồ sơ gian hàng đã gửi và được tạm giữ để rà soát an toàn thanh toán.'
                : 'Hồ sơ mở gian hàng đã được gửi và đang chờ duyệt.',
        seller_id: sellerId,
        status: finalStatus,
        approval_mode: finalApprovalMode,
        auto_approved_at: autoApprovedAt,
        trial_clock_started_at: trialClockStartedAt,
        expires_at: trialExpiresAt,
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
    const rawErrMsg = String(err?.message || '');
    if (/UNIQUE constraint failed|bad_invariant|malformed JSON/i.test(rawErrMsg)) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_REGISTRATION_CONFLICT',
          error: 'Thông tin đăng ký gian hàng bị trùng lặp. Vui lòng kiểm tra lại đường dẫn (slug), tên shop hoặc số tài khoản.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'SELLER_REGISTER_ERROR', error: 'Lỗi hệ thống khi xử lý đăng ký gian hàng.' }),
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
      payment_guarantee_policy,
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

    // BL-18: Cấm gian hàng đang BLOCKED / fraud_banned / đang chờ duyệt HIGH|BLOCKED tự đổi SĐT hoặc STK ngân hàng để tẩy điểm rủi ro
    const reqPhoneTrim = contact_phone !== undefined ? String(contact_phone || '').trim() : '';
    const reqBankAcctTrim = bank_account !== undefined ? String(bank_account || '').trim() : '';
    const reqBankNameTrim = bank_name !== undefined ? String(bank_name || '').trim() : '';
    const isModifyingSensitiveIdentifiers =
      (reqPhoneTrim.length > 0 && reqPhoneTrim !== String(seller.contact_phone || '').trim()) ||
      (reqBankAcctTrim.length > 0 && reqBankAcctTrim !== String(seller.bank_account || '').trim()) ||
      (reqBankNameTrim.length > 0 && reqBankNameTrim.toUpperCase() !== String(seller.bank_name || '').trim().toUpperCase());

    if (isModifyingSensitiveIdentifiers) {
      const [riskRow, openQueueRow] = await Promise.all([
        env.DB.prepare('SELECT risk_tier FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
          .bind(seller.id)
          .first<{ risk_tier?: string }>()
          .catch(() => null),
        env.DB.prepare(
          "SELECT id FROM risk_review_queue WHERE seller_id = ? AND status IN ('PENDING', 'APPEALED') AND risk_tier IN ('BLOCKED', 'HIGH') LIMIT 1"
        )
          .bind(seller.id)
          .first<{ id?: string }>()
          .catch(() => null),
      ]);
      if (
        Number((seller as any).fraud_banned || 0) === 1 ||
        String(riskRow?.risk_tier || '').toUpperCase() === 'BLOCKED' ||
        Boolean(openQueueRow?.id)
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'RISK_REVIEW_LOCKED_IDENTIFIERS',
            error: 'Không thể thay đổi SĐT hoặc STK ngân hàng khi gian hàng đang bị chặn rủi ro hoặc đang chờ Quản trị viên xét duyệt.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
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
        warranty_policy !== undefined ? String(warranty_policy || '').replace(/[<>]/g, '').trim().slice(0, 400) : null,
        refund_policy !== undefined ? String(refund_policy || '').replace(/[<>]/g, '').trim().slice(0, 400) : null,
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

    if (payment_guarantee_policy !== undefined) {
      const cleanPgp = String(payment_guarantee_policy || '').replace(/[<>]/g, '').trim().slice(0, 400);
      await env.DB
        .prepare('UPDATE sellers SET payment_guarantee_policy = ?, updated_at = ? WHERE id = ?')
        .bind(cleanPgp, nowIso, seller.id)
        .run()
        .catch(() => null);
    }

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

    const bankInfoProvided =
      reqBankAcctTrim.length > 0 ||
      reqBankNameTrim.length > 0 ||
      (bank_account_name !== undefined && String(bank_account_name || '').trim().length > 0);
    if (bankInfoProvided && String(seller.status || '').toUpperCase().trim() === 'DORMANT') {
      await activateDormantSellerClockIfNeeded(env.DB, seller.id, 'BANK_INFO_ADDED').catch(() => {});
    }

    if (shouldResyncRisk) {
      const bankMasked = reqBankAcctTrim ? `***${reqBankAcctTrim.slice(-4)}` : undefined;
      await insertSecurityAuditLog(env.DB, {
        actorName: seller.name || seller.slug || seller.id,
        action: 'SELLER_PAYOUT_BANK_UPDATED',
        targetId: seller.id,
        severity: 'WARN',
        ipAddress: request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For'),
        details: {
          bank_name: reqBankNameTrim || seller.bank_name || null,
          account_masked: bankMasked || null,
          phone_changed: reqPhoneTrim.length > 0 && reqPhoneTrim !== String(seller.contact_phone || '').trim(),
        },
      });
    }

    await bumpCatalogEpoch(env.DB).catch(() => {});

    const [updatedSeller, mConfig, prodCountRow] = await Promise.all([
      env.DB.prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1').bind(seller.id).first<any>().catch(() => null),
      getMarketplaceConfig(env.DB),
      env.DB
        .prepare('SELECT COUNT(*) AS count FROM seller_products WHERE seller_id = ? AND deleted_at IS NULL')
        .bind(seller.id)
        .first<{ count: number }>()
        .catch(() => ({ count: 0 })),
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
        effective_quotas: resolveSellerEffectiveQuotas(
          mergedSeller,
          Number(prodCountRow?.count || 0),
          mConfig
        ),
        lifecycle: buildSellerLifecycleSummary(mergedSeller, mConfig),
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
