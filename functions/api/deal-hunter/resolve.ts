import { consumeD1RateBucket, resolveRateLimitClientKey } from '../../services/d1_ip_rate_limit';
import { verifyMemberAuth } from '../../services/mission_service';
import {
  DealHunterError,
  SellerGatewayConfigError,
  resolveDealHunterLink,
} from '../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  __DEAL_HUNTER_FETCH?: typeof fetch;
}

const ALLOW_METHODS = 'POST, OPTIONS';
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

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'POST') {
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
    const rate = await consumeD1RateBucket(env.DB, bucketKey, 'DEAL_HUNTER_RESOLVE', 30, 60);
    if (!rate.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: rate.code,
          error: 'Bạn đang tra cứu liên kết quá nhanh (tối đa 30 lượt/phút). Vui lòng đợi giây lát.',
          retry_after: rate.retryAfter,
        }),
        {
          status: rate.status,
          headers: rate.retryAfter ? { ...HEADERS, 'Retry-After': String(rate.retryAfter) } : HEADERS,
        }
      );
    }

    let body: any = null;
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Payload JSON không hợp lệ.' }),
        { status: 400, headers: HEADERS }
      );
    }

    const inputText = String(body?.input_text ?? body?.url ?? '').trim();
    const sellerSlug = String(body?.seller_slug ?? '').trim() || null;

    // Optional buyer session attribution for 2-step Core cashback tracking
    let buyerMemberId: string | null = null;
    const authHeader = String(request.headers.get('Authorization') || '').trim();
    if (authHeader) {
      const mAuth = await verifyMemberAuth(request, env as any).catch(() => ({ authorized: false } as any));
      if (mAuth?.authorized && mAuth?.member?.id && mAuth.authSource === 'SESSION') {
        buyerMemberId = String(mAuth.member.id);
      }
    }

    const result = await resolveDealHunterLink({
      db: env.DB,
      env,
      inputText,
      sellerSlug,
      buyerMemberId,
      fetchImpl: env.__DEAL_HUNTER_FETCH || fetch,
    });

    return new Response(
      JSON.stringify({
        success: true,
        ...result,
      }),
      { status: 200, headers: HEADERS }
    );
  } catch (err: any) {
    if (err instanceof DealHunterError || err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'RESOLVE_FAILED', error: err?.message || 'Lỗi phân tích liên kết Săn Giá.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'POST') return onRequestPost(context);
  return methodNotAllowed();
};
