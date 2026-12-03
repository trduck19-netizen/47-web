import { getPublicShopRiskSummaries } from '../../services/scam_risk_service';

interface Env {
  DB: D1Database;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const url = new URL(request.url);
    const rawIds = [
      ...(url.searchParams.get('seller_ids') || '').split(','),
      ...(url.searchParams.get('seller_id') ? [url.searchParams.get('seller_id') as string] : []),
    ]
      .map((s) => s.trim())
      .filter(Boolean);

    const risks = await getPublicShopRiskSummaries(env.DB, rawIds);
    return new Response(
      JSON.stringify({
        success: true,
        risks,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Không thể tải thông tin an toàn gian hàng.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
