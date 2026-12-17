import { consumeD1RateBucket, resolveRateLimitClientKey } from '../../services/d1_ip_rate_limit';
import {
  DEFAULT_DEAL_HUNTER_SAMPLE_LINKS,
  DealHunterError,
  SellerDealHunterConfigRow,
  computeEffectiveSurfaceState,
  ensureDealHunterSchema,
  getDealHunterGlobalPolicy,
} from '../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  MARKETPLACE_CODE_KEY?: string;
}

const ALLOW_METHODS = 'GET, HEAD, OPTIONS';
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOW_METHODS,
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }),
    { status: 405, headers: { ...HEADERS, Allow: ALLOW_METHODS } }
  );
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: { ...HEADERS, Allow: ALLOW_METHODS } });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return methodNotAllowed();
  }

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    const bucketKey = await resolveRateLimitClientKey(request);
    const rate = await consumeD1RateBucket(env.DB, bucketKey, 'DEAL_HUNTER_CONFIG', 120, 60);
    if (!rate.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: rate.code,
          error: 'Config access rate limit exceeded. Please try again later.',
          retry_after: rate.retryAfter,
        }),
        {
          status: rate.status,
          headers: rate.retryAfter ? { ...HEADERS, 'Retry-After': String(rate.retryAfter) } : HEADERS,
        }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const policy = await getDealHunterGlobalPolicy(env.DB);

    const url = new URL(request.url);
    const sellerSlug = String(url.searchParams.get('seller_slug') || '').trim();
    const isSubShopSurface = sellerSlug.length > 0;

    let seller: { id: string; name: string; slug: string; status: string } | null = null;
    let sellerConfig: SellerDealHunterConfigRow | null = null;

    if (isSubShopSurface) {
      seller = await env.DB.prepare(
        `SELECT id, name, slug, status
         FROM sellers
         WHERE slug = ? AND deleted_at IS NULL AND COALESCE(fraud_banned, 0) = 0
         LIMIT 1`
      )
        .bind(sellerSlug)
        .first<{ id: string; name: string; slug: string; status: string }>();

      if (seller) {
        sellerConfig = await env.DB.prepare(
          'SELECT * FROM seller_deal_hunter_configs WHERE seller_id = ? LIMIT 1'
        )
          .bind(seller.id)
          .first<SellerDealHunterConfigRow>();
      }
    }

    const surface = computeEffectiveSurfaceState({
      policy,
      seller,
      sellerConfig,
      isSubShopSurface,
    });

    let sampleLinks = [...DEFAULT_DEAL_HUNTER_SAMPLE_LINKS];
    if (seller && surface.surface_enabled) {
      const customSamples = await env.DB.prepare(
        `SELECT platform, title, target_url
         FROM deal_hunter_curated_offers
         WHERE scope_seller_id = ? AND is_active = 1
         ORDER BY updated_at DESC
         LIMIT 2`
      )
        .bind(seller.id)
        .all<{ platform: 'SHOPEE' | 'TIKTOK'; title: string; target_url: string }>();
      const prepended = (customSamples.results || []).map((r) => ({
        platform: r.platform,
        label: String(r.title || '').slice(0, 48),
        url: r.target_url,
      }));
      if (prepended.length > 0) {
        sampleLinks = [...prepended, ...sampleLinks].slice(0, 4);
      }
    }

    const payload = {
      success: true,
      master_enabled: policy.master_enabled,
      public_page_enabled: policy.public_page_enabled,
      platform_wallet_enabled: policy.platform_wallet_enabled,
      wallet_disabled: !policy.platform_wallet_enabled,
      surface_enabled: surface.surface_enabled,
      disabled_reason: surface.disabled_reason,
      credential_mode: surface.credential_mode,
      seller: seller ? { id: seller.id, name: seller.name, slug: seller.slug } : null,
      effective_mechanisms: surface.effective_mechanisms,
      split_pct: surface.effective_split_pct,
      sample_links: surface.surface_enabled ? sampleLinks : [],
    };

    return new Response(method === 'HEAD' ? null : JSON.stringify(payload), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err: any) {
    if (err instanceof DealHunterError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Error loading Deal Hunter configuration.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'GET' || method === 'HEAD') return onRequestGet(context);
  return methodNotAllowed();
};
