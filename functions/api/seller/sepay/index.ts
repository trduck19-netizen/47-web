import { insertSecurityAuditLog, verifyStoreApiAccess } from '../../../services/store_api_service';
import { parseUserAiWalletPermissions } from '../../../services/user_ai_api_service';
import { getEffectiveDirectSepayFeePct, getMarketplaceConfig } from '../../../services/marketplace_service';
import {
  SellerSepayConfigError,
  SellerSepayConfigRow,
  encryptSellerSepayToken,
  ensureSellerSepaySchema,
  generateSellerWebhookKey,
  hashSecretSha256,
  maskSecretPrefix,
  normalizeAccountNumber,
  normalizePaymentPrefix,
} from '../../../services/seller_sepay_service';
import { invalidateCatalogEdgeCache } from '../../../services/cache_service';
import { activateDormantSellerClockIfNeeded, enforceSellerNotExpired } from '../../../services/seller_lifecycle_service';
import { enqueueScamRiskJob, syncSellerPaymentIdentifiersAndAssess } from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  PEPPER_SALT?: string;
  SCAM_SYNC_QUEUE?: Queue<any>;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

function buildSafeConfigPayload(
  seller: any,
  cfg: SellerSepayConfigRow | null,
  origin: string,
  mConfig: any,
  ownerCoreBalance: number | null,
  affiliateMinWholesale: number
) {
  const webhookUrl = `${origin}/api/webhooks/sepay/seller/${seller.id}`;
  return {
    seller_id: seller.id,
    seller_name: seller.name,
    seller_status: seller.status,
    webhook_url: webhookUrl,
    is_enabled: Boolean(cfg && Number(cfg.is_enabled) === 1),
    admin_locked: Boolean(cfg && Number(cfg.admin_locked) === 1),
    admin_lock_reason: cfg?.admin_lock_reason || null,
    bank_name: ownerCoreBalance !== null ? (cfg?.bank_name || seller.bank_name || '') : null,
    account_number: ownerCoreBalance !== null ? (cfg?.account_number || seller.bank_account || '') : null,
    account_holder: ownerCoreBalance !== null ? (cfg?.account_holder || seller.bank_account_name || '') : null,
    payment_prefix: cfg?.payment_prefix || 'SHP',
    has_webhook_key: Boolean(cfg?.webhook_key_hash),
    webhook_key_prefix: cfg?.webhook_key_prefix || null,
    has_api_token: Boolean(cfg?.api_token_encrypted),
    api_token_prefix: cfg?.api_token_prefix || null,
    connection_verified: Boolean(cfg && Number(cfg.connection_verified) === 1),
    last_verified_at: cfg?.last_verified_at || null,
    last_webhook_at: cfg?.last_webhook_at || null,
    fee_debt_core: ownerCoreBalance !== null ? Number(cfg?.fee_debt_core || 0) : null,
    total_direct_orders: Number(cfg?.total_direct_orders || 0),
    total_direct_volume_vnd: ownerCoreBalance !== null ? Number(cfg?.total_direct_volume_vnd || 0) : null,
    policy: {
      direct_sepay_global_enabled: Boolean(mConfig.direct_sepay_global_enabled),
      direct_sepay_fee_pct: getEffectiveDirectSepayFeePct(mConfig),
      direct_sepay_debt_limit_core: Number(mConfig.direct_sepay_debt_limit_core || 0),
    },
    owner_core_balance: ownerCoreBalance,
    wallet_hidden: ownerCoreBalance === null,
    affiliate_min_wholesale_core: affiliateMinWholesale,
    affiliate_wholesale_warning: ownerCoreBalance !== null && affiliateMinWholesale > 0 && ownerCoreBalance < affiliateMinWholesale,
  };
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerSepaySchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Chỉ chủ gian hàng mới được xem cấu hình SePay riêng.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }
    const seller = storeAuth.seller;
    const apiWalletPerms =
      storeAuth.authSource === 'USER_API_KEY'
        ? parseUserAiWalletPermissions(storeAuth.userApiKey?.wallet_permissions)
        : null;
    const canViewWallet =
      storeAuth.authSource !== 'USER_API_KEY' ||
      Boolean(apiWalletPerms?.payment_enabled && apiWalletPerms?.wallet_view);
    const [cfg, mConfig, ownerRow, affRow] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerSepayConfigRow>(),
      getMarketplaceConfig(env.DB),
      canViewWallet
        ? env.DB.prepare('SELECT COALESCE(balance, 0) as balance FROM members WHERE id = ? LIMIT 1')
            .bind(seller.owner_member_id)
            .first<{ balance: number }>()
        : Promise.resolve(null),
      env.DB.prepare(`
        SELECT MAX(ROUND(orig.price_core * (1 - COALESCE(orig.resell_discount_pct, 0) / 100.0) * (1 - COALESCE(orig.resell_commission_pct, 0) / 100.0))) as max_wholesale
        FROM seller_products sp
        JOIN seller_products orig ON sp.origin_product_id = orig.id
        WHERE sp.seller_id = ? AND sp.is_affiliate = 1 AND sp.status = 'APPROVED' AND sp.deleted_at IS NULL
      `)
        .bind(seller.id)
        .first<{ max_wholesale: number }>()
        .catch(() => ({ max_wholesale: 0 })),
    ]);

    const origin = new URL(request.url).origin;
    return new Response(
      JSON.stringify({
        success: true,
        config: buildSafeConfigPayload(
          seller,
          cfg || null,
          origin,
          mConfig,
          canViewWallet ? Number(ownerRow?.balance || 0) : null,
          Math.max(0, Number(affRow?.max_wholesale || 0))
        ),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải cấu hình SePay gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerSepaySchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...((storeAuth.code || storeAuth.errorCode) ? { code: storeAuth.code || storeAuth.errorCode } : {}),
          error: storeAuth.error || 'Chỉ chủ gian hàng mới được cập nhật cấu hình SePay riêng.',
        }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }
    const seller = storeAuth.seller;
    const expCheck = await enforceSellerNotExpired(env.DB, seller, env);
    if (!expCheck.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: expCheck.code || 'SELLER_TRIAL_EXPIRED',
          error: expCheck.error || 'Gian hàng đã hết hạn sử dụng. Vui lòng gia hạn để cấu hình cổng thanh toán.',
          error_en: expCheck.error_en,
        }),
        { status: expCheck.httpStatus || 403, headers: CORS_HEADERS }
      );
    }
    if (seller.status !== 'ACTIVE' && seller.status !== 'TRIAL' && seller.status !== 'DORMANT') {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng cần ở trạng thái đang hoạt động (DORMANT, TRIAL hoặc ACTIVE) để cấu hình SePay riêng.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const existing = await env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerSepayConfigRow>();

    if (existing && Number(existing.admin_locked) === 1 && body.is_enabled === true) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Cổng SePay riêng của gian hàng đang bị Quản trị viên tạm khóa${existing.admin_lock_reason ? `: ${existing.admin_lock_reason}` : ''}.`,
          code: 'ADMIN_LOCKED',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const bankName = String(body.bank_name ?? existing?.bank_name ?? seller.bank_name ?? '').trim();
    const accountNumber = normalizeAccountNumber(body.account_number ?? existing?.account_number ?? seller.bank_account ?? '');
    const accountHolder = String(body.account_holder ?? existing?.account_holder ?? seller.bank_account_name ?? '').trim().toUpperCase();
    const paymentPrefix = normalizePaymentPrefix(body.payment_prefix ?? existing?.payment_prefix ?? 'SHP');
    const isEnabled = body.is_enabled !== undefined ? (body.is_enabled ? 1 : 0) : (existing ? Number(existing.is_enabled) : 0);

    if (isEnabled === 1 && (!bankName || !accountNumber || !accountHolder)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Vui lòng điền đầy đủ Ngân hàng, Số tài khoản và Tên chủ tài khoản trước khi bật SePay riêng.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const isChangingSepayIdentifiers =
      !existing ||
      accountNumber !== normalizeAccountNumber(existing.account_number || '') ||
      bankName.toUpperCase() !== String(existing.bank_name || '').trim().toUpperCase();

    if (isChangingSepayIdentifiers && (bankName || accountNumber)) {
      const [sellerRiskState, riskRow, openQueueRow] = await Promise.all([
        env.DB.prepare('SELECT fraud_banned FROM sellers WHERE id = ? LIMIT 1')
          .bind(seller.id)
          .first<{ fraud_banned?: number }>()
          .catch(() => null),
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
        Number(sellerRiskState?.fraud_banned || 0) === 1 ||
        String(riskRow?.risk_tier || '').toUpperCase() === 'BLOCKED' ||
        Boolean(openQueueRow?.id)
      ) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'RISK_REVIEW_LOCKED_IDENTIFIERS',
            error: 'Không thể thay đổi STK ngân hàng SePay khi gian hàng đang bị chặn rủi ro hoặc đang chờ Quản trị viên xét duyệt.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    }

    // Check bank_name + account_number uniqueness across sellers
    if (bankName && accountNumber) {
      const conflict = await env.DB.prepare(
        'SELECT seller_id FROM seller_sepay_configs WHERE UPPER(bank_name) = UPPER(?) AND account_number = ? AND seller_id != ? LIMIT 1'
      )
        .bind(bankName, accountNumber, seller.id)
        .first<{ seller_id: string }>();
      if (conflict) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Số tài khoản ngân hàng này đã được liên kết SePay ở một gian hàng khác.',
            code: 'BANK_ACCOUNT_CONFLICT',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    }

    // Auto-generate webhook key once if missing
    let oneTimeWebhookKey: string | null = null;
    let webhookKeyHash = existing?.webhook_key_hash || null;
    let webhookKeyPrefix = existing?.webhook_key_prefix || null;
    if (!webhookKeyHash) {
      oneTimeWebhookKey = generateSellerWebhookKey();
      webhookKeyHash = await hashSecretSha256(oneTimeWebhookKey);
      webhookKeyPrefix = maskSecretPrefix(oneTimeWebhookKey);
    }

    // Optional SePay API Token (Fail-Closed AES-256-GCM encryption via MARKETPLACE_CODE_KEY)
    let apiTokenEncrypted = existing?.api_token_encrypted || null;
    let apiTokenPrefix = existing?.api_token_prefix || null;
    if (body.clear_api_token === true) {
      apiTokenEncrypted = null;
      apiTokenPrefix = null;
    } else if (typeof body.api_token === 'string' && body.api_token.trim().length > 0) {
      const rawToken = body.api_token.trim();
      apiTokenEncrypted = await encryptSellerSepayToken(rawToken, env.MARKETPLACE_CODE_KEY);
      apiTokenPrefix = maskSecretPrefix(rawToken);
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(`
      INSERT INTO seller_sepay_configs (
        seller_id, is_enabled, bank_name, account_number, account_holder, payment_prefix,
        webhook_key_hash, webhook_key_prefix, api_token_encrypted, api_token_prefix,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        is_enabled = excluded.is_enabled,
        bank_name = excluded.bank_name,
        account_number = excluded.account_number,
        account_holder = excluded.account_holder,
        payment_prefix = excluded.payment_prefix,
        webhook_key_hash = excluded.webhook_key_hash,
        webhook_key_prefix = excluded.webhook_key_prefix,
        api_token_encrypted = excluded.api_token_encrypted,
        api_token_prefix = excluded.api_token_prefix,
        updated_at = excluded.updated_at
    `)
      .bind(
        seller.id,
        isEnabled,
        bankName,
        accountNumber,
        accountHolder,
        paymentPrefix,
        webhookKeyHash,
        webhookKeyPrefix,
        apiTokenEncrypted,
        apiTokenPrefix,
        nowIso,
        nowIso
      )
      .run();

    if (isEnabled === 1 || Boolean(bankName && accountNumber)) {
      await activateDormantSellerClockIfNeeded(env.DB, seller.id, 'SEPAY_CONFIGURED').catch(() => {});
    }

    const reqOrigin = new URL(request.url).origin;
    await invalidateCatalogEdgeCache(
      context as any,
      request,
      env as any,
      [`${reqOrigin}/api/sync-lite`, `${reqOrigin}/api/stores/${seller.slug}`],
      { forceImmediate: true }
    ).catch(() => {});

    const riskSync = await syncSellerPaymentIdentifiersAndAssess({
      db: env.DB,
      env: env as any,
      sellerId: seller.id,
      bankName,
      bankAccount: accountNumber,
      linkSource: 'SELLER_SEPAY',
      actorId: seller.owner_member_id,
      actorName: seller.name,
    }).catch(() => null);

    if (typeof context.waitUntil === 'function') {
      context.waitUntil(
        enqueueScamRiskJob(env as any, {
          type: 'REASSESS_SELLER',
          sellerId: seller.id,
          includeCrossLinked: true,
          computedBy: 'CF_QUEUE_SELLER_SEPAY',
          actorId: seller.owner_member_id || null,
          actorName: seller.name || null,
        })
      );
    }

    await insertSecurityAuditLog(env.DB, {
      actorName: seller.name || seller.slug || seller.id,
      action: 'SELLER_PAYOUT_GATEWAY_UPDATED',
      targetId: seller.id,
      severity: isChangingSepayIdentifiers ? 'WARN' : 'INFO',
      ipAddress: request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For'),
      details: {
        gateway: 'SEPAY',
        is_enabled: isEnabled === 1,
        bank_name: bankName,
        account_masked: accountNumber ? `***${accountNumber.slice(-4)}` : '',
        changed_identifiers: isChangingSepayIdentifiers,
      },
    });

    const updated = await env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<SellerSepayConfigRow>();
    const [mConfig, ownerRow] = await Promise.all([
      getMarketplaceConfig(env.DB),
      env.DB.prepare('SELECT COALESCE(balance, 0) as balance FROM members WHERE id = ? LIMIT 1')
        .bind(seller.owner_member_id)
        .first<{ balance: number }>(),
    ]);
    const origin = new URL(request.url).origin;

    return new Response(
      JSON.stringify({
        success: true,
        message: riskSync?.assessment?.held_pending
          ? 'Đã lưu SePay nhưng gian hàng tạm chuyển Chờ duyệt để kiểm tra an toàn STK.'
          : 'Đã lưu cấu hình Cổng SePay riêng cho gian hàng thành công.',
        config: buildSafeConfigPayload(seller, updated || null, origin, mConfig, Number(ownerRow?.balance || 0), 0),
        ...(oneTimeWebhookKey ? { one_time_webhook_key: oneTimeWebhookKey } : {}),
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
    if (err instanceof SellerSepayConfigError) {
      return new Response(
        JSON.stringify({ success: false, error: err.message, code: err.code }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi lưu cấu hình SePay gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
