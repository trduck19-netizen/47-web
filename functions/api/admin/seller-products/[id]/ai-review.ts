import { verifyAdminAuth } from '../../../../services/mission_service';
import { evaluateSellerProductWithAi } from '../../../../services/gemini_ai_service';

interface Env {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  AI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_FALLBACK_MODEL?: string;
  LANGFUSE_PUBLIC_KEY?: string;
  LANGFUSE_SECRET_KEY?: string;
  LANGFUSE_BASE_URL?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, x-admin-sync-key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'AI_AUTOMATION_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const productId = decodeURIComponent(String(params.id || '')).trim();
    if (!productId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu mã sản phẩm cần AI kiểm duyệt.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const applyDecision = body.apply_decision !== false;

    const waitUntilFn = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
    const result = await evaluateSellerProductWithAi({
      env: env as any,
      productId,
      forceRun: true,
      applyDecision,
      waitUntil: waitUntilFn,
    });

    if (!result) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy sản phẩm trong gian hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        result,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi khi chạy AI kiểm duyệt sản phẩm.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
