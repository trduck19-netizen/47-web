import { ensureMarketplaceSchema } from '../../../services/d1_service';
import {
  evaluateAdminHolidayGate,
  getMarketplaceConfig,
  resolveEffectiveStorefrontPresetId,
} from '../../../services/marketplace_service';
import { ensureSellerSepaySchema, evaluateSellerQrEligibility, SellerSepayConfigRow } from '../../../services/seller_sepay_service';
import { ensureSellerMomoSchema, evaluateSellerMomoEligibility, SellerMomoConfigRow } from '../../../services/seller_momo_service';
import {
  ensureSellerCryptoSchema,
  evaluateSellerCryptoEligibility,
  getCryptoMinOrderUsd,
  parseAcceptedCurrencies,
  SellerCryptoConfigRow,
} from '../../../services/seller_crypto_service';
import {
  ensureSellerAlipaySchema,
  evaluateSellerAlipayEligibility,
  normalizeAlipayProviderMode,
  normalizeAlipaySettlementCurrency,
  SellerAlipayConfigRow,
} from '../../../services/seller_alipay_service';
import { getFxRates } from '../../../services/fx_rate_service';
import { getTrustTierInfo, SELLER_INITIAL_REPUTATION } from '../../../services/trust_service';
import { getPublicShopRiskSummaries } from '../../../services/scam_risk_service';
import { getVoucherPolicy } from '../../../services/voucher_helper';
import { isHolidayPresetId } from '../../../../src/components/seller/storefrontThemes';

interface Env {
  DB: D1Database;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Thông tin gian hàng công khai (§6.1)
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const slug = (params.slug as string || '').toLowerCase().trim();

    const seller = await env.DB
      .prepare(`
        SELECT 
          id, name, slug, avatar_url, cover_url, description,
          support_hours, warranty_policy, refund_policy, reputation_score,
          status, is_vacation, COALESCE(fraud_banned, 0) AS fraud_banned, banner_preset, pinned_notice, shop_categories_json,
          COALESCE(holiday_opt_in, 0) AS holiday_opt_in,
          COALESCE(holiday_fx_enabled, 1) AS holiday_fx_enabled,
          COALESCE(holiday_preset, '') AS holiday_preset,
          created_at
        FROM sellers
        WHERE slug = ? AND deleted_at IS NULL
        LIMIT 1
      `)
      .bind(slug)
      .first<any>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng không tồn tại hoặc đã ngừng hoạt động.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (seller.status !== 'TRIAL' && seller.status !== 'ACTIVE') {
      return new Response(
        JSON.stringify({ success: false, error: 'Gian hàng hiện chưa được công khai hoặc đang tạm khóa.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await ensureSellerSepaySchema(env.DB);
    await ensureSellerMomoSchema(env.DB);
    await ensureSellerCryptoSchema(env.DB);
    await ensureSellerAlipaySchema(env.DB);
    const [availableProdCount, totalProdCount, completedOrdersCount, sepayCfg, momoCfg, mConfig, cryptoCfg, alipayCfg, fxRates, vouchersRes, voucherPolicy] = await Promise.all([
      env.DB.prepare(`
        SELECT COUNT(DISTINCT sp.id) as count
        FROM seller_products sp
        LEFT JOIN seller_codes sc ON sp.id = sc.product_id AND sc.status = 'IN_STOCK' AND sc.deleted_at IS NULL
        WHERE sp.seller_id = ? AND sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL
          AND (
            ((LOWER(COALESCE(sp.product_type, '')) = 'physical' OR UPPER(COALESCE(sp.fulfillment_mode, '')) = 'MANUAL_SERVICE') AND COALESCE(sp.stock_quantity, 0) > 0)
            OR sc.id IS NOT NULL
          )
      `)
        .bind(seller.id)
        .first<{ count: number }>(),
      env.DB.prepare(`
        SELECT COUNT(*) as count
        FROM seller_products sp
        WHERE sp.seller_id = ? AND sp.status = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL
      `)
        .bind(seller.id)
        .first<{ count: number }>()
        .catch(() => ({ count: 0 })),
      env.DB.prepare(`
        SELECT COUNT(*) as count
        FROM seller_orders
        WHERE seller_id = ? AND status IN ('PAID', 'DELIVERED', 'COMPLETED')
      `)
        .bind(seller.id)
        .first<{ count: number }>()
        .catch(() => ({ count: 0 })),
      env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerSepayConfigRow>()
        .catch(() => null),
      env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerMomoConfigRow>()
        .catch(() => null),
      getMarketplaceConfig(env.DB),
      env.DB.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerCryptoConfigRow>()
        .catch(() => null),
      env.DB.prepare('SELECT * FROM seller_alipay_config WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<SellerAlipayConfigRow>()
        .catch(() => null),
      getFxRates(env.DB),
      env.DB.prepare(`
        SELECT id, code, title, description, discount_type, discount_value, max_discount_core,
               min_order_core, usage_limit, used_count, per_user_limit, min_qty,
               first_shop_order_only, scope_mode, target_product_ids_json, target_shop_category,
               is_featured_on_mall, starts_at, expires_at
        FROM seller_vouchers
        WHERE seller_id = ? AND admin_status = 'APPROVED' AND is_active = 1
          AND COALESCE(is_public, 1) = 1 AND used_count < usage_limit
          AND (starts_at IS NULL OR starts_at = '' OR datetime(starts_at) <= datetime('now'))
          AND (expires_at IS NULL OR expires_at = '' OR datetime(expires_at) > datetime('now'))
        ORDER BY COALESCE(is_featured_on_mall, 0) DESC, created_at DESC
        LIMIT 20
      `)
        .bind(seller.id)
        .all<any>()
        .catch(() => ({ results: [] })),
      getVoucherPolicy(env.DB),
    ]);

    let shopCategories: string[] = [];
    try {
      if (seller.shop_categories_json) {
        const parsed = JSON.parse(seller.shop_categories_json);
        if (Array.isArray(parsed)) {
          shopCategories = parsed.filter((c: any) => typeof c === 'string' && c.trim()).slice(0, 15);
        }
      }
    } catch {}

    const hasAvailableProducts = (availableProdCount?.count || 0) > 0;
    const qrEligibility = evaluateSellerQrEligibility({
      sepayConfig: sepayCfg || null,
      marketplaceConfig: mConfig,
    });
    const momoEligibility = evaluateSellerMomoEligibility({
      momoConfig: momoCfg || null,
      marketplaceConfig: mConfig,
    });
    const cryptoEligibility = evaluateSellerCryptoEligibility({
      cryptoConfig: cryptoCfg || null,
      marketplaceConfig: mConfig,
    });
    const alipayEligibility = evaluateSellerAlipayEligibility({
      alipayConfig: alipayCfg || null,
      marketplaceConfig: mConfig,
    });
    const cryptoMinUsd = getCryptoMinOrderUsd(cryptoCfg || null);
    const cryptoMinVnd = Math.ceil(cryptoMinUsd * fxRates.vnd_per_usd);
    const alipayMode = alipayCfg ? normalizeAlipayProviderMode(alipayCfg.provider_mode) : 'STRIPE_ALIPAY';
    const alipayCurrency = alipayCfg
      ? normalizeAlipaySettlementCurrency(alipayCfg.settlement_currency, alipayMode)
      : 'CNY';
    const alipayMinCny = 1;
    const alipayMinVnd =
      alipayCurrency === 'USD'
        ? Math.ceil(1 * fxRates.vnd_per_usd)
        : Math.ceil(alipayMinCny * fxRates.vnd_per_cny);
    const adminHolidayGate = evaluateAdminHolidayGate(mConfig);
    const sellerHolidayOptIn = Number(seller.holiday_opt_in || 0) === 1;
    const effectiveBannerPreset = resolveEffectiveStorefrontPresetId({
      bannerPreset: sellerHolidayOptIn ? (seller.holiday_preset || seller.banner_preset) : seller.banner_preset,
      holidayOptIn: sellerHolidayOptIn,
      fallbackBrandPreset: seller.banner_preset,
      adminGate: adminHolidayGate,
    });
    const isHolidayActive = isHolidayPresetId(effectiveBannerPreset);
    const riskSummaryMap = await getPublicShopRiskSummaries(env.DB, [seller.id]).catch(() => ({}));
    const storeRiskSummary = (riskSummaryMap as Record<string, any>)[seller.id] || null;
    let telegramBotPublic: { active: boolean; bot_username: string | null } = {
      active: false,
      bot_username: null,
    };
    if (seller.status === 'ACTIVE' && !seller.is_vacation && Number(seller.fraud_banned || 0) === 0) {
      try {
        const { getSellerTelegramBotGlobalPolicy } = await import('../../../services/seller_telegram_bot_service');
        const tgPolicy = await getSellerTelegramBotGlobalPolicy(env.DB);
        if (tgPolicy.global_enabled) {
          const tgRow = await env.DB.prepare(
            `SELECT bot_username FROM seller_telegram_bots
             WHERE seller_id = ? AND approval_status = 'APPROVED' AND is_enabled = 1 AND admin_locked = 0 LIMIT 1`
          )
            .bind(seller.id)
            .first<{ bot_username: string }>();
          if (tgRow?.bot_username) {
            telegramBotPublic = { active: true, bot_username: tgRow.bot_username };
          }
        }
      } catch {}
    }

    return new Response(
      JSON.stringify({
        success: true,
        store: {
          id: seller.id,
          name: seller.name,
          slug: seller.slug,
          status: seller.status,
          avatar_url: seller.avatar_url,
          cover_url: seller.cover_url,
          banner_preset: seller.banner_preset || 'aurora_indigo',
          effective_banner_preset: effectiveBannerPreset,
          holiday_opt_in: sellerHolidayOptIn,
          holiday_active: isHolidayActive,
          holiday_fx_enabled: seller.holiday_fx_enabled === undefined ? true : Number(seller.holiday_fx_enabled) !== 0,
          pinned_notice: seller.pinned_notice || '',
          shop_categories: shopCategories,
          vouchers: vouchersRes?.results || [],
          voucher_policy: voucherPolicy,
          description: seller.description,
          support_hours: seller.support_hours,
          warranty_policy: seller.warranty_policy,
          refund_policy: seller.refund_policy,
          reputation_score:
            seller.reputation_score !== undefined && seller.reputation_score !== null
              ? Number(seller.reputation_score)
              : SELLER_INITIAL_REPUTATION,
          reputation_tier: getTrustTierInfo(
            seller.reputation_score !== undefined && seller.reputation_score !== null
              ? Number(seller.reputation_score)
              : SELLER_INITIAL_REPUTATION,
            SELLER_INITIAL_REPUTATION
          ).tier,
          risk_summary: storeRiskSummary,
          is_vacation: Boolean(seller.is_vacation),
          total_products: Number(totalProdCount?.count || 0),
          completed_orders_count: Number(completedOrdersCount?.count || 0),
          has_available_products: hasAvailableProducts,
          sepay_qr_available: qrEligibility.eligible,
          telegram_bot: telegramBotPublic,
          momo_available: momoEligibility.eligible,
          crypto_available: cryptoEligibility.eligible,
          alipay_available: alipayEligibility.eligible,
          crypto_accepted_currencies: cryptoCfg ? parseAcceptedCurrencies(cryptoCfg.accepted_currencies) : [],
          alipay_settlement_currency: alipayCurrency,
          crypto_min_usd: cryptoMinUsd,
          alipay_min_cny: alipayMinCny,
          crypto_min_vnd: cryptoMinVnd,
          alipay_min_vnd: alipayMinVnd,
          fx_rates: fxRates,
          available_gateways: {
            core: true,
            sepay: qrEligibility.eligible,
            momo: momoEligibility.eligible,
            crypto: cryptoEligibility.eligible,
            alipay: alipayEligibility.eligible,
          },
          created_at: seller.created_at,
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
