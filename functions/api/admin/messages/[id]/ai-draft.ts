import { verifyAdminAuth } from '../../../../services/mission_service';
import { generateSupportAiSuggestion, logAiAutomationDecision } from '../../../../services/gemini_ai_service';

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
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (AI_AUTOMATION_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const conversationId = decodeURIComponent(String(params.id || '')).trim();
    if (!conversationId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing conversation room ID.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const evalRes = await generateSupportAiSuggestion({
      env: env as any,
      conversationId,
      allowEscalationTicketTool: false,
    });

    const waitUntilFn = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
    const logPromise = logAiAutomationDecision(env.DB, {
      module: 'CSKH',
      targetId: conversationId,
      actorId: auth.adminName || 'Admin',
      model: evalRes.model,
      score: evalRes.confidence,
      decision: 'DRAFT_SUGGESTED',
      escalated: Boolean(evalRes.escalate),
      summaryVi: `[COPILOT/${evalRes.intent}] ${evalRes.reply}`,
      summaryEn: `[COPILOT/${evalRes.intent}] ${evalRes.reply}`,
      guardrailFlags: evalRes.guardrail_flags || [],
      latencyMs: evalRes.latency_ms,
      traceId: evalRes.trace_id,
      promptTokens: evalRes.prompt_tokens,
      outputTokens: evalRes.output_tokens,
      cachedTokens: evalRes.cached_tokens,
      totalTokens: evalRes.total_tokens,
      inputSnapshot: evalRes.input_snapshot || null,
      outputSnapshot: evalRes.output_snapshot || evalRes.reply,
      httpStatus: evalRes.http_status,
      routingTier: evalRes.routing_tier,
      toolsUsed: evalRes.tools_used,
      ragSources: evalRes.rag_sources,
      cacheMode: evalRes.cache_mode,
      startedAtIso: evalRes.started_at_iso,
      env: env as any,
      waitUntil: waitUntilFn,
    }).catch(() => {});
    if (waitUntilFn) {
      waitUntilFn(logPromise);
    } else {
      await logPromise;
    }

    const { input_snapshot: _inSnap, output_snapshot: _outSnap, ...publicEval } = evalRes;
    return new Response(
      JSON.stringify({
        success: true,
        ...publicEval,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to generate AI support draft.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
