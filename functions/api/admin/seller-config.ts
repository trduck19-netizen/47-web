import { verifyAdminAuth } from '../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../services/d1_service';
import {
  evaluateAdminHolidayGate,
  getMarketplaceConfigStrict,
  isAffiliateDirectSettlementEnabled,
  sanitizePromoTierDays,
  sanitizeSellerPortalThemePreset,
} from '../../services/marketplace_service';
import { bumpCatalogEpoch, invalidateCatalogEdgeCache } from '../../services/cache_service';
import { isHolidayPresetId } from '../../../src/components/seller/storefrontThemes';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

function sanitizeSellerConfigForActor<T extends Record<string, any>>(config: T, isSuperAdminActor: boolean): Partial<T> {
  if (isSuperAdminActor) return config;
  const {
    auto_approve_seller_enabled: _omitEnabled,
    auto_approve_seller_target_status: _omitTarget,
    ...rest
  } = config;
  return rest as Partial<T>;
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Fetch marketplace configuration
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (MARKETPLACE_MANAGE).' }),
        { status: (auth as any).statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const isSuperAdminActor = auth.adminRole === 'SUPER_ADMIN' || auth.adminRole === 'OWNER_MASTER';
    const configRead = await getMarketplaceConfigStrict(env.DB);
    if (!configRead.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: configRead.status === 'CORRUPT_DATA' ? 'CONFIG_CORRUPT_DATA' : 'CONFIG_READ_ERROR',
          error:
            configRead.status === 'CORRUPT_DATA'
              ? 'Current marketplace configuration in D1 has malformed JSON.'
              : 'Unable to read marketplace configuration from D1 (Fail-Closed).',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }
    const config = configRead.config;
    const directSettlementEnabled = await isAffiliateDirectSettlementEnabled(env.DB);
    const configWithAffiliateDirect = {
      ...config,
      affiliate_direct_settlement_enabled: directSettlementEnabled,
    };
    const holidayGate = evaluateAdminHolidayGate(config);

    return new Response(
      JSON.stringify({
        success: true,
        affiliate_direct_settlement_enabled: directSettlementEnabled,
        config: sanitizeSellerConfigForActor(configWithAffiliateDirect, isSuperAdminActor),
        holiday_gate: holidayGate,
        can_manage_auto_approve_seller: isSuperAdminActor,
        can_manage_platform_wallet: isSuperAdminActor,
        can_manage_security_toggles: isSuperAdminActor,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Internal server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// PUT: Update marketplace configuration
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (MARKETPLACE_MANAGE).' }),
        { status: (auth as any).statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const isSuperAdminActor = auth.adminRole === 'SUPER_ADMIN' || auth.adminRole === 'OWNER_MASTER';
    const body = (await request.json().catch(() => ({}))) as any;
    const touchesAutoApprove =
      Object.prototype.hasOwnProperty.call(body, 'auto_approve_seller_enabled') ||
      Object.prototype.hasOwnProperty.call(body, 'auto_approve_seller_target_status');

    if (touchesAutoApprove && !isSuperAdminActor) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SUPER_ADMIN_REQUIRED',
          error: 'Only SUPER_ADMIN may view or change seller auto-approval settings.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const touchesPlatformWallet = Object.prototype.hasOwnProperty.call(body, 'platform_wallet_enabled');
    if (touchesPlatformWallet && !isSuperAdminActor) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SUPER_ADMIN_REQUIRED',
          error: 'Only SUPER_ADMIN or OWNER_MASTER may change Platform Wallet status.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    let nextPlatformWalletEnabled: boolean | undefined;
    if (touchesPlatformWallet) {
      if (typeof body.platform_wallet_enabled !== 'boolean') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_PLATFORM_WALLET_ENABLED',
            error: 'platform_wallet_enabled must be a boolean.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextPlatformWalletEnabled = body.platform_wallet_enabled;
    }

    let nextAutoApproveEnabled: boolean | undefined;
    let nextAutoApproveTarget: 'TRIAL' | 'ACTIVE' | undefined;
    if (Object.prototype.hasOwnProperty.call(body, 'auto_approve_seller_enabled')) {
      if (typeof body.auto_approve_seller_enabled !== 'boolean') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_AUTO_APPROVE_ENABLED',
            error: 'auto_approve_seller_enabled must be a boolean.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextAutoApproveEnabled = body.auto_approve_seller_enabled;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'auto_approve_seller_target_status')) {
      const normalizedTarget = String(body.auto_approve_seller_target_status || '').toUpperCase().trim();
      if (normalizedTarget !== 'TRIAL' && normalizedTarget !== 'ACTIVE') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_AUTO_APPROVE_TARGET_STATUS',
            error: 'Auto-approval target seller status only accepts TRIAL or ACTIVE.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextAutoApproveTarget = normalizedTarget;
    }

    const touchesAdminMcpWrite = Object.prototype.hasOwnProperty.call(body, 'admin_mcp_write_enabled');
    if (touchesAdminMcpWrite && !isSuperAdminActor) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SUPER_ADMIN_REQUIRED',
          error: 'Only SUPER_ADMIN or OWNER_MASTER may change Admin MCP write kill-switch status.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    let nextAdminMcpWriteEnabled: boolean | undefined;
    if (touchesAdminMcpWrite) {
      if (typeof body.admin_mcp_write_enabled !== 'boolean') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_ADMIN_MCP_WRITE_ENABLED',
            error: 'admin_mcp_write_enabled must be a boolean.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextAdminMcpWriteEnabled = body.admin_mcp_write_enabled;
    }

    const touchesActiveDefenseAlerts = Object.prototype.hasOwnProperty.call(
      body,
      'active_defense_telegram_alerts_enabled'
    );
    if (touchesActiveDefenseAlerts && !isSuperAdminActor) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SUPER_ADMIN_REQUIRED',
          error: 'Only SUPER_ADMIN or OWNER_MASTER may change Active Defense Telegram alert settings.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    let nextActiveDefenseAlertsEnabled: boolean | undefined;
    if (touchesActiveDefenseAlerts) {
      if (typeof body.active_defense_telegram_alerts_enabled !== 'boolean') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_ACTIVE_DEFENSE_ALERTS_ENABLED',
            error: 'active_defense_telegram_alerts_enabled must be a boolean.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextActiveDefenseAlertsEnabled = body.active_defense_telegram_alerts_enabled;
    }

    const touchesGuideProtectionEnabled = Object.prototype.hasOwnProperty.call(
      body,
      'guide_protection_window_enabled'
    );
    let nextGuideProtectionEnabled: boolean | undefined;
    if (touchesGuideProtectionEnabled) {
      if (typeof body.guide_protection_window_enabled !== 'boolean') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_GUIDE_PROTECTION_ENABLED',
            error: 'guide_protection_window_enabled must be a boolean.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextGuideProtectionEnabled = body.guide_protection_window_enabled;
    }

    const touchesDirectAffiliate = Object.prototype.hasOwnProperty.call(body, 'affiliate_direct_settlement_enabled');
    let nextAffiliateDirectSettlementEnabled: boolean | undefined;
    if (touchesDirectAffiliate) {
      if (typeof body.affiliate_direct_settlement_enabled !== 'boolean') {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INVALID_AFFILIATE_DIRECT_SETTLEMENT_ENABLED',
            error: 'affiliate_direct_settlement_enabled must be a boolean.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextAffiliateDirectSettlementEnabled = body.affiliate_direct_settlement_enabled;
    }

    const currentConfigRead = await getMarketplaceConfigStrict(env.DB);
    if (!currentConfigRead.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: currentConfigRead.status === 'CORRUPT_DATA' ? 'CONFIG_CORRUPT_DATA' : 'CONFIG_READ_ERROR',
          error:
            currentConfigRead.status === 'CORRUPT_DATA'
              ? 'Current marketplace configuration is malformed; overwrite rejected to protect settings.'
              : 'Unable to read marketplace configuration from D1; default overwrite rejected (Fail-Closed).',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }
    const currentConfig = currentConfigRead.config;
    const currentDirectSettlementEnabled = await isAffiliateDirectSettlementEnabled(env.DB);
    let testIds: string[];
    if (Array.isArray(body.test_seller_ids)) {
      testIds = body.test_seller_ids.map((s: any) => String(s).trim()).filter(Boolean);
    } else if (typeof body.test_seller_ids === 'string') {
      testIds = body.test_seller_ids.split(',').map((s: string) => s.trim()).filter(Boolean);
    } else if (typeof body.test_seller_ids !== 'undefined') {
      testIds = [];
    } else {
      testIds = currentConfig.test_seller_ids || [];
    }

    const newConfig = {
      default_trial_product_limit:
        typeof body.default_trial_product_limit !== 'undefined' && Number.isFinite(Number(body.default_trial_product_limit))
          ? Math.min(1000, Math.max(1, parseInt(body.default_trial_product_limit, 10)))
          : currentConfig.default_trial_product_limit,
      default_trial_max_images:
        typeof body.default_trial_max_images !== 'undefined' && Number.isFinite(Number(body.default_trial_max_images))
          ? Math.min(10, Math.max(1, parseInt(body.default_trial_max_images, 10)))
          : currentConfig.default_trial_max_images,
      default_trial_order_max:
        typeof body.default_trial_order_max !== 'undefined' && Number.isFinite(Number(body.default_trial_order_max))
          ? Math.max(0, parseInt(body.default_trial_order_max, 10))
          : currentConfig.default_trial_order_max,
      default_trial_initial_days:
        typeof body.default_trial_initial_days !== 'undefined' && Number.isFinite(Number(body.default_trial_initial_days))
          ? Math.min(365, Math.max(1, parseInt(body.default_trial_initial_days, 10)))
          : currentConfig.default_trial_initial_days,
      trial_extended_threshold_days:
        typeof body.trial_extended_threshold_days !== 'undefined' && Number.isFinite(Number(body.trial_extended_threshold_days))
          ? Math.min(365, Math.max(1, parseInt(body.trial_extended_threshold_days, 10)))
          : currentConfig.trial_extended_threshold_days,
      trial_extended_product_limit:
        typeof body.trial_extended_product_limit !== 'undefined' && Number.isFinite(Number(body.trial_extended_product_limit))
          ? Math.min(5000, Math.max(1, parseInt(body.trial_extended_product_limit, 10)))
          : currentConfig.trial_extended_product_limit,
      trial_extended_max_images:
        typeof body.trial_extended_max_images !== 'undefined' && Number.isFinite(Number(body.trial_extended_max_images))
          ? Math.min(10, Math.max(1, parseInt(body.trial_extended_max_images, 10)))
          : currentConfig.trial_extended_max_images,
      default_active_product_limit:
        typeof body.default_active_product_limit !== 'undefined' && Number.isFinite(Number(body.default_active_product_limit))
          ? Math.min(10000, Math.max(0, parseInt(body.default_active_product_limit, 10)))
          : currentConfig.default_active_product_limit,
      default_active_max_images:
        typeof body.default_active_max_images !== 'undefined' && Number.isFinite(Number(body.default_active_max_images))
          ? Math.min(10, Math.max(1, parseInt(body.default_active_max_images, 10)))
          : currentConfig.default_active_max_images,
      promo_max_cap_days:
        typeof body.promo_max_cap_days !== 'undefined' && Number.isFinite(Number(body.promo_max_cap_days))
          ? Math.min(365, Math.max(7, parseInt(body.promo_max_cap_days, 10)))
          : currentConfig.promo_max_cap_days,
      auto_provision_default_shop_on_register:
        typeof body.auto_provision_default_shop_on_register === 'boolean'
          ? body.auto_provision_default_shop_on_register
          : currentConfig.auto_provision_default_shop_on_register,
      promo_auto_approve_enabled:
        typeof body.promo_auto_approve_enabled === 'boolean'
          ? body.promo_auto_approve_enabled
          : currentConfig.promo_auto_approve_enabled,
      promo_daily_submit_limit:
        typeof body.promo_daily_submit_limit !== 'undefined' && Number.isFinite(Number(body.promo_daily_submit_limit))
          ? Math.min(50, Math.max(1, parseInt(body.promo_daily_submit_limit, 10)))
          : currentConfig.promo_daily_submit_limit,
      promo_min_pass_score:
        typeof body.promo_min_pass_score !== 'undefined' && Number.isFinite(Number(body.promo_min_pass_score))
          ? Math.min(95, Math.max(10, parseInt(body.promo_min_pass_score, 10)))
          : currentConfig.promo_min_pass_score,
      promo_audit_hours:
        typeof body.promo_audit_hours !== 'undefined' && Number.isFinite(Number(body.promo_audit_hours))
          ? Math.min(720, Math.max(1, parseInt(body.promo_audit_hours, 10)))
          : currentConfig.promo_audit_hours,
      promo_max_strikes:
        typeof body.promo_max_strikes !== 'undefined' && Number.isFinite(Number(body.promo_max_strikes))
          ? Math.min(20, Math.max(1, parseInt(body.promo_max_strikes, 10)))
          : currentConfig.promo_max_strikes,
      promo_max_shops_per_author:
        typeof body.promo_max_shops_per_author !== 'undefined' && Number.isFinite(Number(body.promo_max_shops_per_author))
          ? Math.min(20, Math.max(1, parseInt(body.promo_max_shops_per_author, 10)))
          : currentConfig.promo_max_shops_per_author,
      promo_tier_days:
        body.promo_tier_days !== undefined
          ? sanitizePromoTierDays(body.promo_tier_days, currentConfig.promo_tier_days)
          : currentConfig.promo_tier_days,
      batch_freeze_error_rate: typeof body.batch_freeze_error_rate !== 'undefined'
        ? Math.min(1, Math.max(0.05, parseFloat(body.batch_freeze_error_rate)))
        : currentConfig.batch_freeze_error_rate,
      min_batch_size_for_freeze: typeof body.min_batch_size_for_freeze !== 'undefined'
        ? Math.max(2, parseInt(body.min_batch_size_for_freeze, 10))
        : currentConfig.min_batch_size_for_freeze,
      hold_hours: typeof body.hold_hours !== 'undefined'
        ? Math.max(0, parseInt(body.hold_hours, 10))
        : currentConfig.hold_hours,
      fee_rate: typeof body.fee_rate !== 'undefined'
        ? Math.min(1, Math.max(0, parseFloat(body.fee_rate)))
        : currentConfig.fee_rate,
      withdraw_approval_threshold_core: typeof body.withdraw_approval_threshold_core !== 'undefined'
        ? Math.max(0, parseInt(body.withdraw_approval_threshold_core, 10))
        : currentConfig.withdraw_approval_threshold_core,
      test_seller_ids: testIds,
      max_rejected_disputes_30d: typeof body.max_rejected_disputes_30d !== 'undefined'
        ? Math.max(1, parseInt(body.max_rejected_disputes_30d, 10))
        : (currentConfig.max_rejected_disputes_30d || 3),
      affiliate_enabled: typeof body.affiliate_enabled === 'boolean'
        ? body.affiliate_enabled
        : currentConfig.affiliate_enabled,
      affiliate_digital_fee_pct: typeof body.affiliate_digital_fee_pct !== 'undefined' && Number.isFinite(Number(body.affiliate_digital_fee_pct))
        ? Math.min(50, Math.max(0, Number(body.affiliate_digital_fee_pct)))
        : currentConfig.affiliate_digital_fee_pct,
      affiliate_physical_fee_pct: typeof body.affiliate_physical_fee_pct !== 'undefined' && Number.isFinite(Number(body.affiliate_physical_fee_pct))
        ? Math.min(50, Math.max(0, Number(body.affiliate_physical_fee_pct)))
        : currentConfig.affiliate_physical_fee_pct,
      affiliate_auto_pause_on_loss: typeof body.affiliate_auto_pause_on_loss === 'boolean'
        ? body.affiliate_auto_pause_on_loss
        : currentConfig.affiliate_auto_pause_on_loss,
      affiliate_require_admin_approval: typeof body.affiliate_require_admin_approval === 'boolean'
        ? body.affiliate_require_admin_approval
        : currentConfig.affiliate_require_admin_approval,
      affiliate_max_markup_pct: typeof body.affiliate_max_markup_pct !== 'undefined' && Number.isFinite(Number(body.affiliate_max_markup_pct))
        ? Math.min(2000, Math.max(0, Number(body.affiliate_max_markup_pct)))
        : currentConfig.affiliate_max_markup_pct,
      affiliate_rate_limit_rpm: typeof body.affiliate_rate_limit_rpm !== 'undefined' && Number.isFinite(Number(body.affiliate_rate_limit_rpm))
        ? Math.min(6000, Math.max(10, Math.round(Number(body.affiliate_rate_limit_rpm))))
        : currentConfig.affiliate_rate_limit_rpm,
      direct_sepay_global_enabled: typeof body.direct_sepay_global_enabled === 'boolean'
        ? body.direct_sepay_global_enabled
        : currentConfig.direct_sepay_global_enabled,
      direct_sepay_fee_pct: typeof body.direct_sepay_fee_pct !== 'undefined' && Number.isFinite(Number(body.direct_sepay_fee_pct))
        ? Math.min(20, Math.max(0, Number(body.direct_sepay_fee_pct)))
        : currentConfig.direct_sepay_fee_pct,
      direct_sepay_debt_limit_core: typeof body.direct_sepay_debt_limit_core !== 'undefined' && Number.isFinite(Number(body.direct_sepay_debt_limit_core))
        ? Math.min(50000000, Math.max(0, Math.round(Number(body.direct_sepay_debt_limit_core))))
        : currentConfig.direct_sepay_debt_limit_core,
      seller_portal_theme_preset: typeof body.seller_portal_theme_preset !== 'undefined'
        ? sanitizeSellerPortalThemePreset(body.seller_portal_theme_preset)
        : currentConfig.seller_portal_theme_preset,
      seller_portal_allow_dark_mode: typeof body.seller_portal_allow_dark_mode === 'boolean'
        ? body.seller_portal_allow_dark_mode
        : currentConfig.seller_portal_allow_dark_mode,
      seller_portal_banner_vi: typeof body.seller_portal_banner_vi === 'string'
        ? body.seller_portal_banner_vi.trim().slice(0, 300)
        : currentConfig.seller_portal_banner_vi,
      seller_portal_banner_en: typeof body.seller_portal_banner_en === 'string'
        ? body.seller_portal_banner_en.trim().slice(0, 300)
        : currentConfig.seller_portal_banner_en,
      trust_min_order_core: typeof body.trust_min_order_core !== 'undefined' && Number.isFinite(Number(body.trust_min_order_core))
        ? Math.min(10000000, Math.max(0, Math.round(Number(body.trust_min_order_core))))
        : currentConfig.trust_min_order_core,
      trust_daily_billing_min_vnd: typeof body.trust_daily_billing_min_vnd !== 'undefined' && Number.isFinite(Number(body.trust_daily_billing_min_vnd))
        ? Math.min(10000000, Math.max(0, Math.round(Number(body.trust_daily_billing_min_vnd))))
        : currentConfig.trust_daily_billing_min_vnd,
      holiday_themes_enabled: typeof body.holiday_themes_enabled === 'boolean'
        ? body.holiday_themes_enabled
        : currentConfig.holiday_themes_enabled,
      holiday_schedule_mode:
        body.holiday_schedule_mode === 'scheduled' || body.holiday_schedule_mode === 'off' || body.holiday_schedule_mode === 'always'
          ? body.holiday_schedule_mode
          : currentConfig.holiday_schedule_mode,
      holiday_active_from: typeof body.holiday_active_from === 'string'
        ? body.holiday_active_from.trim().slice(0, 40)
        : currentConfig.holiday_active_from,
      holiday_active_until: typeof body.holiday_active_until === 'string'
        ? body.holiday_active_until.trim().slice(0, 40)
        : currentConfig.holiday_active_until,
      holiday_allowed_presets: Array.isArray(body.holiday_allowed_presets)
        ? body.holiday_allowed_presets.filter((p: any) => isHolidayPresetId(String(p)))
        : currentConfig.holiday_allowed_presets,
      direct_momo_global_enabled: typeof body.direct_momo_global_enabled === 'boolean'
        ? body.direct_momo_global_enabled
        : currentConfig.direct_momo_global_enabled,
      momo_estimated_fee_pct: typeof body.momo_estimated_fee_pct !== 'undefined' && Number.isFinite(Number(body.momo_estimated_fee_pct))
        ? Math.min(20, Math.max(0, Number(body.momo_estimated_fee_pct)))
        : currentConfig.momo_estimated_fee_pct,
      auto_approve_seller_enabled:
        isSuperAdminActor && typeof nextAutoApproveEnabled === 'boolean'
          ? nextAutoApproveEnabled
          : currentConfig.auto_approve_seller_enabled,
      auto_approve_seller_target_status:
        isSuperAdminActor && nextAutoApproveTarget
          ? nextAutoApproveTarget
          : currentConfig.auto_approve_seller_target_status,
      platform_wallet_enabled:
        isSuperAdminActor && typeof nextPlatformWalletEnabled === 'boolean'
          ? nextPlatformWalletEnabled
          : currentConfig.platform_wallet_enabled,
      affiliate_direct_settlement_enabled:
        typeof nextAffiliateDirectSettlementEnabled === 'boolean'
          ? nextAffiliateDirectSettlementEnabled
          : currentDirectSettlementEnabled,
      guide_protection_window_enabled:
        typeof nextGuideProtectionEnabled === 'boolean'
          ? nextGuideProtectionEnabled
          : currentConfig.guide_protection_window_enabled,
      guide_digital_protection_hours:
        typeof body.guide_digital_protection_hours !== 'undefined' &&
        Number.isFinite(Number(body.guide_digital_protection_hours))
          ? Math.min(720, Math.max(0, Math.round(Number(body.guide_digital_protection_hours))))
          : currentConfig.guide_digital_protection_hours,
      guide_physical_protection_hours:
        typeof body.guide_physical_protection_hours !== 'undefined' &&
        Number.isFinite(Number(body.guide_physical_protection_hours))
          ? Math.min(720, Math.max(0, Math.round(Number(body.guide_physical_protection_hours))))
          : currentConfig.guide_physical_protection_hours,
      admin_mcp_write_enabled:
        isSuperAdminActor && typeof nextAdminMcpWriteEnabled === 'boolean'
          ? nextAdminMcpWriteEnabled
          : currentConfig.admin_mcp_write_enabled,
      active_defense_telegram_alerts_enabled:
        isSuperAdminActor && typeof nextActiveDefenseAlertsEnabled === 'boolean'
          ? nextActiveDefenseAlertsEnabled
          : currentConfig.active_defense_telegram_alerts_enabled,
    };

    if (newConfig.holiday_schedule_mode === 'scheduled') {
      const fromMs = newConfig.holiday_active_from ? Date.parse(newConfig.holiday_active_from) : NaN;
      const untilMs = newConfig.holiday_active_until ? Date.parse(newConfig.holiday_active_until) : NaN;
      const hasFrom = !Number.isNaN(fromMs);
      const hasUntil = !Number.isNaN(untilMs);
      if ((!hasFrom && !hasUntil) || (hasFrom && hasUntil && fromMs > untilMs)) {
        return new Response(
          JSON.stringify({
            success: false,
            error_code: 'INVALID_HOLIDAY_SCHEDULE',
            error: 'Invalid seasonal theme schedule (start time must be earlier than or equal to end time).',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const nowIso = new Date().toISOString();
    await env.DB
      .prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('wcg_marketplace_config_v1', ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `)
      .bind(JSON.stringify(newConfig), nowIso)
      .run();

    await bumpCatalogEpoch(env.DB).catch(() => {});

    await invalidateCatalogEdgeCache(context as any, request, env as any, [
      new URL('/api/seller/portal-config', request.url).toString(),
      'https://universal-mall-shop.pages.dev/api/seller/portal-config',
      new URL('/api/brand', request.url).toString(),
      'https://universal-mall-shop.pages.dev/api/brand',
    ]).catch(() => {});

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: 'ADMIN_UPDATE_MARKETPLACE_CONFIG',
      targetId: 'wcg_marketplace_config_v1',
      details: sanitizeSellerConfigForActor(newConfig, isSuperAdminActor),
    });

    if (
      isSuperAdminActor &&
      (newConfig.auto_approve_seller_enabled !== currentConfig.auto_approve_seller_enabled ||
        newConfig.auto_approve_seller_target_status !== currentConfig.auto_approve_seller_target_status)
    ) {
      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'SUPER_ADMIN',
        action: 'ADMIN_UPDATE_SELLER_AUTO_APPROVE_CONFIG',
        targetId: 'wcg_marketplace_config_v1',
        details: {
          previous_enabled: currentConfig.auto_approve_seller_enabled,
          next_enabled: newConfig.auto_approve_seller_enabled,
          previous_target_status: currentConfig.auto_approve_seller_target_status,
          next_target_status: newConfig.auto_approve_seller_target_status,
        },
      });
    }

    if (
      isSuperAdminActor &&
      newConfig.platform_wallet_enabled !== currentConfig.platform_wallet_enabled
    ) {
      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'SUPER_ADMIN',
        action: 'PLATFORM_WALLET_TOGGLE',
        targetId: 'wcg_marketplace_config_v1',
        severity: 'CRITICAL',
        details: {
          previous_enabled: currentConfig.platform_wallet_enabled,
          next_enabled: newConfig.platform_wallet_enabled,
          actor_role: auth.adminRole || 'SUPER_ADMIN',
        },
      });
    }

    if (
      isSuperAdminActor &&
      newConfig.admin_mcp_write_enabled !== currentConfig.admin_mcp_write_enabled
    ) {
      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'SUPER_ADMIN',
        action: 'ADMIN_MCP_WRITE_TOGGLE',
        targetId: 'wcg_marketplace_config_v1',
        severity: 'CRITICAL',
        details: {
          previous_enabled: currentConfig.admin_mcp_write_enabled,
          next_enabled: newConfig.admin_mcp_write_enabled,
          actor_role: auth.adminRole || 'SUPER_ADMIN',
        },
      });
    }

    if (
      isSuperAdminActor &&
      newConfig.active_defense_telegram_alerts_enabled !== currentConfig.active_defense_telegram_alerts_enabled
    ) {
      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'SUPER_ADMIN',
        action: 'ACTIVE_DEFENSE_ALERTS_TOGGLE',
        targetId: 'wcg_marketplace_config_v1',
        severity: 'CRITICAL',
        details: {
          previous_enabled: currentConfig.active_defense_telegram_alerts_enabled,
          next_enabled: newConfig.active_defense_telegram_alerts_enabled,
          actor_role: auth.adminRole || 'SUPER_ADMIN',
        },
      });
    }

    const holidayGate = evaluateAdminHolidayGate(newConfig);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Updated marketplace configuration successfully.',
        affiliate_direct_settlement_enabled: newConfig.affiliate_direct_settlement_enabled,
        config: sanitizeSellerConfigForActor(newConfig, isSuperAdminActor),
        holiday_gate: holidayGate,
        can_manage_auto_approve_seller: isSuperAdminActor,
        can_manage_platform_wallet: isSuperAdminActor,
        can_manage_security_toggles: isSuperAdminActor,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Internal server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
