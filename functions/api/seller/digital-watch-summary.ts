import { ensureMarketplaceSchema } from '../../services/d1_service';
import { verifyStoreApiAccess } from '../../services/store_api_service';
import { getDigitalPublicCorsHeaders } from '../../services/digital_feature_service';
import { getSellerWatchSummary } from '../../services/digital_watch_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS = getDigitalPublicCorsHeaders('GET, OPTIONS');

export const onRequestOptions: PagesFunction = async () => new Response(null, { status: 204, headers: CORS });

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Vui lòng đăng nhập tài khoản Gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS }
      );
    }
    const summary = await getSellerWatchSummary(env.DB, String(storeAuth.seller.id));
    return new Response(JSON.stringify({ success: true, summary }), { status: 200, headers: CORS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi máy chủ.' }), { status: 500, headers: CORS });
  }
};
