import { getBrandIdentity } from '../../../services/brand_service';
import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { getMarketplaceConfig } from '../../../services/marketplace_service';
import {
  buildSellerLifecycleSummary,
  enforceSellerNotExpired,
  hasTableSafe,
  resolveSellerEffectiveQuotas,
} from '../../../services/seller_lifecycle_service';
import {
  buildPromoTemplates,
  getOrRotateSellerPromoCode,
  submitSellerPromoExtension,
} from '../../../services/seller_promo_extension_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  GEMINI_API_KEY?: string;
  AI_API_KEY?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner has access.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    await enforceSellerNotExpired(env.DB, seller, env).catch(() => null);
    const [freshSeller, config, prodCountRow, brand, hasPromoTables] = await Promise.all([
      env.DB.prepare('SELECT * FROM sellers WHERE id = ? LIMIT 1').bind(seller.id).first<any>().catch(() => seller),
      getMarketplaceConfig(env.DB),
      env.DB
        .prepare('SELECT COUNT(*) AS cnt FROM seller_products WHERE seller_id = ? AND deleted_at IS NULL')
        .bind(seller.id)
        .first<{ cnt?: number }>()
        .catch(() => ({ cnt: 0 })),
      getBrandIdentity(env.DB).catch(() => null),
      hasTableSafe(env.DB, 'seller_promo_codes'),
    ]);

    const currentSeller = freshSeller || seller;
    const origin = new URL(request.url).origin;
    const brandName = brand?.brandName || 'Pine Universal Mall';

    let activeCode: any = null;
    let submissions: any[] = [];
    let dailyUsed = 0;

    if (hasPromoTables) {
      if (Number(currentSeller.promo_extension_banned || 0) !== 1 && config.promo_auto_approve_enabled !== false) {
        activeCode = await getOrRotateSellerPromoCode(env.DB, currentSeller.id, { rotate: false }).catch(() => null);
      } else {
        activeCode = await env.DB
          .prepare(
            `SELECT id, code, status, expires_at, created_at
             FROM seller_promo_codes
             WHERE seller_id = ? AND status = 'ACTIVE' AND expires_at > datetime('now')
             ORDER BY created_at DESC LIMIT 1`
          )
          .bind(currentSeller.id)
          .first<any>()
          .catch(() => null);
      }

      const [subsRes, dailyRow] = await Promise.all([
        env.DB
          .prepare(
            `SELECT id, verification_code, platform, raw_url, canonical_url, fetched_title, fetched_author,
                    rule_score, ai_score, final_score, scoring_mode, awarded_days, effective_days_added,
                    prev_expires_at, next_expires_at, status, reject_code, reject_reason, ai_reasoning,
                    audit_due_at, audit_status, audited_at, created_at
             FROM seller_promo_submissions
             WHERE seller_id = ?
             ORDER BY created_at DESC
             LIMIT 50`
          )
          .bind(currentSeller.id)
          .all<any>()
          .catch(() => ({ results: [] })),
        env.DB
          .prepare(
            `SELECT COUNT(*) AS cnt
             FROM seller_promo_submissions
             WHERE seller_id = ? AND datetime(created_at) >= datetime('now', '-24 hours')`
          )
          .bind(currentSeller.id)
          .first<{ cnt?: number }>()
          .catch(() => ({ cnt: 0 })),
      ]);

      submissions = subsRes?.results || [];
      dailyUsed = Number(dailyRow?.cnt || 0);
    }

    const templates = buildPromoTemplates({
      brandName,
      shopName: String(currentSeller.name || 'Shop'),
      shopSlug: String(currentSeller.slug || ''),
      origin,
      code: activeCode?.code || 'PUM-XXXXXX',
    });

    const dailyLimit = Math.max(1, Number(config.promo_daily_submit_limit || 5));

    return new Response(
      JSON.stringify({
        success: true,
        effective_quotas: resolveSellerEffectiveQuotas(
          currentSeller,
          Number(prodCountRow?.cnt || 0),
          config
        ),
        lifecycle: buildSellerLifecycleSummary(currentSeller, config),
        active_code: activeCode,
        templates,
        submissions,
        daily_usage: {
          used: dailyUsed,
          limit: dailyLimit,
          remaining: Math.max(0, dailyLimit - dailyUsed),
        },
        config: {
          promo_auto_approve_enabled: config.promo_auto_approve_enabled,
          promo_daily_submit_limit: dailyLimit,
          promo_min_pass_score: config.promo_min_pass_score,
          promo_max_cap_days: config.promo_max_cap_days,
          promo_audit_hours: config.promo_audit_hours,
          promo_max_strikes: config.promo_max_strikes,
          promo_tier_days: config.promo_tier_days,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load extension data.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can perform this action.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const hasPromoTables = await hasTableSafe(env.DB, 'seller_promo_codes');
    if (!hasPromoTables) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MIGRATION_0089_REQUIRED',
          error: 'Extension data tables have not been upgraded yet (Migration 0089).',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body?.action || (body?.url ? 'submit' : '')).trim().toLowerCase();
    const origin = new URL(request.url).origin;

    if (action === 'generate_code') {
      const config = await getMarketplaceConfig(env.DB);
      if (config.promo_auto_approve_enabled === false) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PROMO_EXTENSION_DISABLED',
            error: 'Automatic promo extensions are currently disabled by an Administrator.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      if (Number((seller as any).promo_extension_banned || 0) === 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'PROMO_EXTENSION_BANNED',
            error: 'Automatic promo extensions are locked for this store due to a post-audit violation.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }

      const [activeCode, brand] = await Promise.all([
        getOrRotateSellerPromoCode(env.DB, seller.id, { rotate: true }),
        getBrandIdentity(env.DB).catch(() => null),
      ]);

      const templates = buildPromoTemplates({
        brandName: brand?.brandName || 'Pine Universal Mall',
        shopName: String(seller.name || 'Shop'),
        shopSlug: String(seller.slug || ''),
        origin,
        code: activeCode.code,
      });

      return new Response(
        JSON.stringify({
          success: true,
          active_code: activeCode,
          templates,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (action === 'submit') {
      const result = await submitSellerPromoExtension({
        db: env.DB,
        env,
        seller,
        memberId: storeAuth.memberId || seller.owner_member_id,
        rawUrl: String(body?.url || ''),
        requestedCode: body?.code ? String(body.code) : undefined,
        origin,
      });
      return new Response(
        JSON.stringify({
          success: result.ok,
          status: result.ok ? 'APPROVED' : 'REJECTED',
          code: result.code,
          error: result.error,
          error_en: result.error_en,
          submission: result.submission || null,
          awarded_days: result.awarded_days ?? 0,
          effective_days_added: result.effective_days_added ?? 0,
          score: result.score ?? null,
          rule_score: result.rule_score ?? null,
          ai_score: result.ai_score ?? null,
          scoring_mode: result.scoring_mode ?? null,
          ai_reasoning: result.ai_reasoning ?? null,
          prev_expires_at: result.prev_expires_at ?? null,
          next_expires_at: result.next_expires_at ?? null,
          effective_quotas: result.effective_quotas ?? null,
          lifecycle: result.lifecycle ?? null,
          active_code: result.active_code ?? null,
          templates: result.templates ?? null,
        }),
        { status: result.httpStatus, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, code: 'INVALID_ACTION', error: 'Invalid action (supported: generate_code or submit).' }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to process extension request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
