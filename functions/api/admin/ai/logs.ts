import { verifyAdminAuth } from '../../../services/mission_service';
import { hasGeminiKeyConfigured, listAiAutomationLogs } from '../../../services/gemini_ai_service';

interface Env {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  AI_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'AI_AUTOMATION_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const mod = url.searchParams.get('module') || '';
    const limit = Number(url.searchParams.get('limit') || 40);
    const result = await listAiAutomationLogs(env.DB, { module: mod, limit });

    return new Response(
      JSON.stringify({
        success: true,
        gemini_configured: hasGeminiKeyConfigured(env),
        ...result,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải nhật ký AI.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
