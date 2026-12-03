import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { getSellerRiskPortalSummary, ScamRiskConfigError } from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Vui lòng đăng nhập tài khoản gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const summary = await getSellerRiskPortalSummary({
      db: env.DB,
      sellerId: storeAuth.seller.id,
    });

    return new Response(
      JSON.stringify({
        success: true,
        ...summary,
      }),
      { status: 200, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }
    );
  } catch (err: any) {
    if (err instanceof ScamRiskConfigError) {
      return new Response(
        JSON.stringify({ success: false, error: err.message, code: err.code }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải trạng thái an toàn gian hàng.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
