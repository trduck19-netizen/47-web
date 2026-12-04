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

    const productIds = [...new Set((url.searchParams.get('product_ids') || '')
      .split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 50);
    // A cached cart entry can carry a legacy seller ID. Resolve only published products
    // to their catalog seller; never return product details or non-public identifiers.
    const productRows = productIds.length > 0
      ? await env.DB.prepare(
        `SELECT id, seller_id FROM seller_products
          WHERE id IN (${productIds.map(() => '?').join(',')})
            AND status = 'APPROVED' AND deleted_at IS NULL`
      ).bind(...productIds).all<{ id: string; seller_id: string }>()
      : null;
    const productSellers = Object.fromEntries(
      (productRows?.results || []).map((row) => [row.id, row.seller_id])
    );
    const risks = await getPublicShopRiskSummaries(env.DB, rawIds);
    if (productIds.length > 0) {
      Object.assign(risks, await getPublicShopRiskSummaries(env.DB, Object.values(productSellers)));
    }
    return new Response(
      JSON.stringify({
        success: true,
        risks,
        ...(productIds.length > 0 ? { product_sellers: productSellers } : {}),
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
