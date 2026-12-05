import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { getDigitalPublicCorsHeaders } from '../../../services/digital_feature_service';
import { updateSellerDigitalBundle } from '../../../services/digital_bundle_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS = getDigitalPublicCorsHeaders('PATCH, OPTIONS');

export const onRequestOptions: PagesFunction = async () => new Response(null, { status: 204, headers: CORS });

export const onRequestPatch: PagesFunction<Env> = async ({ request, env, params }) => {
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Yêu cầu quyền quản lý kho Gian hàng.' }),
        { status: storeAuth.status || 401, headers: CORS }
      );
    }
    const campaignId = String(params.id || '').trim();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const res = await updateSellerDigitalBundle(env.DB, String(storeAuth.seller.id), campaignId, body);
    if (!res.ok) {
      return new Response(
        JSON.stringify({ success: false, code: res.code, error: res.error, error_en: res.error_en }),
        { status: res.status, headers: CORS }
      );
    }
    return new Response(JSON.stringify({ success: true, campaign: res.campaign }), { status: res.status, headers: CORS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Lỗi máy chủ.' }), { status: 500, headers: CORS });
  }
};
