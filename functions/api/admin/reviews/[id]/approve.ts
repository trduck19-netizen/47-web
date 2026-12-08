import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import { approveReview } from '../../../../services/review_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Api-Key, X-Sync-Key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * POST /api/admin/reviews/[id]/approve: Quản trị viên duyệt đánh giá hiển thị công khai
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;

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
        JSON.stringify({ success: false, message: authAdmin.error || 'Yêu cầu quyền REVIEWS_MANAGE hoặc Quản trị viên.' }),
        { status: authAdmin.statusCode || 403, headers: CORS_HEADERS }
      );
    }

    const reviewId = String(params.id);
    const result = await approveReview(env.DB, reviewId);

    return new Response(JSON.stringify(result), {
      status: result.success ? 200 : 400,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Lỗi duyệt đánh giá.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
