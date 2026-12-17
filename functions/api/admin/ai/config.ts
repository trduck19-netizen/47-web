import { verifyAdminAuth } from '../../../services/mission_service';
import {
  getAiAutomationConfig,
  hasGeminiKeyConfigured,
  isLangfuseConfigured,
  saveAiAutomationConfig,
} from '../../../services/gemini_ai_service';
import { resolveConfiguredModels } from '../../../services/ai_router_service';

interface Env {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  AI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_MODEL_LITE?: string;
  GEMINI_MODEL_STRONG?: string;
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
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, x-admin-sync-key, X-Admin-Key, X-Api-Key',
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
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const config = await getAiAutomationConfig(env.DB);
    const models = resolveConfiguredModels(env);
    return new Response(
      JSON.stringify({
        success: true,
        config,
        gemini_configured: hasGeminiKeyConfigured(env),
        langfuse_configured: isLangfuseConfigured(env),
        model: models.liteModel,
        models,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load AI configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'AI_AUTOMATION_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const config = await saveAiAutomationConfig(env.DB, body, auth.adminName || 'Admin');
    const models = resolveConfiguredModels(env);

    return new Response(
      JSON.stringify({
        success: true,
        config,
        gemini_configured: hasGeminiKeyConfigured(env),
        langfuse_configured: isLangfuseConfigured(env),
        model: models.liteModel,
        models,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to save AI configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
