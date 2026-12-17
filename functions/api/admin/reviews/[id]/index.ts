import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import { deleteReview } from '../../../../services/review_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Api-Key, X-Sync-Key',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * DELETE /api/admin/reviews/[id]: Administrator permanently deletes review
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database is not configured.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authAdmin = await verifyAdminAuth(request, env as any, 'REVIEWS_MANAGE');
    if (!authAdmin.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: authAdmin.error || 'REVIEWS_MANAGE or Administrator permission required.' }),
        { status: authAdmin.statusCode || 403, headers: CORS_HEADERS }
      );
    }

    const reviewId = String(params.id);
    const result = await deleteReview(env.DB, reviewId);

    return new Response(JSON.stringify(result), {
      status: result.success ? 200 : 400,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Failed to delete review.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
