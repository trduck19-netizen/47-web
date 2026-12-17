import { ensureMarketplaceSchema } from '../../services/d1_service';
import {
  getEffectiveDirectSepayFeePct,
  getMarketplaceConfig,
  isAffiliateDirectSettlementEnabled,
} from '../../services/marketplace_service';

interface Env {
  DB: D1Database;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * GET /api/seller/portal-config
 * Ultra-lightweight public endpoint for the Seller Portal (/seller & /en/seller)
 * returning primary palette, Dark Mode config, Admin notices, and fee policy shown on the landing page.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const [config, affiliateDirectSettlementEnabled] = await Promise.all([
      getMarketplaceConfig(env.DB),
      isAffiliateDirectSettlementEnabled(env.DB),
    ]);
    const platformWalletEnabled = config.platform_wallet_enabled === true;

    return new Response(
      JSON.stringify({
        success: true,
        portal_config: {
          theme_preset: config.seller_portal_theme_preset || 'shopee_orange',
          allow_dark_mode: config.seller_portal_allow_dark_mode !== false,
          banner_vi: config.seller_portal_banner_vi || '',
          banner_en: config.seller_portal_banner_en || '',
          platform_wallet_enabled: platformWalletEnabled,
          affiliate_direct_settlement_enabled: affiliateDirectSettlementEnabled,
        },
        highlights: {
          platform_wallet_enabled: platformWalletEnabled,
          direct_sepay_global_enabled: config.direct_sepay_global_enabled !== false,
          direct_sepay_fee_pct: getEffectiveDirectSepayFeePct(config),
          affiliate_enabled: config.affiliate_enabled !== false,
          affiliate_direct_settlement_enabled: affiliateDirectSettlementEnabled,
          hold_hours: Number(config.hold_hours || 168),
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Unable to load Seller Portal configuration.',
      }),
      { status: 500, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  }
};
