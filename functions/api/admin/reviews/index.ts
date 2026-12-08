import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyAdminAuth } from '../../../services/mission_service';
import { listAdminReviews } from '../../../services/review_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Api-Key, X-Sync-Key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/admin/reviews: Quản trị viên lấy danh sách đánh giá sản phẩm (lọc theo status)
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authAdmin = await verifyAdminAuth(request, env as any, 'REVIEWS_MANAGE');
    if (!authAdmin.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: authAdmin.error || 'Yêu cầu quyền REVIEWS_MANAGE hoặc Quản trị viên để truy cập.' }),
        { status: authAdmin.statusCode || 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const status = url.searchParams.get('status') || undefined;

    const result = await listAdminReviews(env.DB, status);

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Lỗi lấy danh sách đánh giá.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
