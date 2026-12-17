import { consumeD1RateBucket, resolveRateLimitClientKey } from '../../services/d1_ip_rate_limit';
import { verifyMemberAuth } from '../../services/mission_service';
import { readPlatformWalletEnabledStrict } from '../../services/marketplace_service';
import { ensureDealHunterSchema } from '../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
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

    // P2-1 (H1-4): Enforce D1 sliding-window rate limit matching sibling config.ts / resolve.ts
    const bucketKey = await resolveRateLimitClientKey(request);
    const rate = await consumeD1RateBucket(env.DB, bucketKey, 'DEAL_HUNTER_MY_CASHBACK', 60, 60);
    if (!rate.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: rate.code,
          error: 'Core Wallet cashback history lookup rate limit exceeded. Please try again later.',
          retry_after: rate.retryAfter,
        }),
        {
          status: rate.status,
          headers: rate.retryAfter ? { ...HEADERS, 'Retry-After': String(rate.retryAfter) } : HEADERS,
        }
      );
    }

    const mAuth = await verifyMemberAuth(request, env as any);
    if (!mAuth.authorized || !mAuth.member?.id) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'UNAUTHORIZED',
          error: mAuth.error || 'Please sign in to view Core Wallet cashback history.',
        }),
        { status: 401, headers: HEADERS }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const walletGate = await readPlatformWalletEnabledStrict(env.DB);
    const memberId = String(mAuth.member.id);

    const [convSummaryRow, clickCountRow, clicksRes, conversionsRes] = await Promise.all([
      env.DB.prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'PENDING' THEN buyer_cashback_core ELSE 0 END), 0) AS pending_core,
           COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN buyer_cashback_core ELSE 0 END), 0) AS approved_core,
           COALESCE(SUM(CASE WHEN status = 'REJECTED' THEN buyer_cashback_core ELSE 0 END), 0) AS rejected_core,
           COUNT(*) AS total_conversions
         FROM deal_hunter_conversions
         WHERE buyer_member_id = ?`
      )
        .bind(memberId)
        .first<{
          pending_core: number;
          approved_core: number;
          rejected_core: number;
          total_conversions: number;
        }>(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM deal_hunter_clicks WHERE buyer_member_id = ?')
        .bind(memberId)
        .first<{ cnt: number }>(),
      env.DB.prepare(
        `SELECT click_code, context_seller_id, source_surface, input_platform, input_url,
                external_item_id, target_platform, credential_mode, listed_price_vnd,
                estimated_cashback_core, created_at
         FROM deal_hunter_clicks
         WHERE buyer_member_id = ?
         ORDER BY created_at DESC
         LIMIT 30`
      )
        .bind(memberId)
        .all(),
      env.DB.prepare(
        `SELECT id, provider, external_order_id, click_code, context_seller_id, credential_mode,
                order_amount_vnd, buyer_cashback_core, status, reject_reason, settled_at, created_at
         FROM deal_hunter_conversions
         WHERE buyer_member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
        .bind(memberId)
        .all(),
    ]);

    const payload = {
      success: true,
      enabled: walletGate.enabled,
      wallet_disabled: !walletGate.enabled,
      summary: {
        pending_core: Number(convSummaryRow?.pending_core || 0),
        approved_core: Number(convSummaryRow?.approved_core || 0),
        rejected_core: Number(convSummaryRow?.rejected_core || 0),
        total_clicks: Number(clickCountRow?.cnt || 0),
        total_conversions: Number(convSummaryRow?.total_conversions || 0),
      },
      clicks: clicksRes.results || [],
      conversions: conversionsRes.results || [],
    };

    return new Response(method === 'HEAD' ? null : JSON.stringify(payload), {
      status: 200,
      headers: HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'INTERNAL_ERROR',
        error: err?.message || 'Error loading Core Wallet cashback history.',
      }),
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
