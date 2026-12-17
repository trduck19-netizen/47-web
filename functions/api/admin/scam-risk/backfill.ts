import { verifyAdminAuth } from '../../../services/mission_service';
import {
  isPepperSaltConfigured,
  runShopRiskBackfillBatch,
  ScamRiskConfigError,
} from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const cursor = body?.cursor ? String(body.cursor) : null;
    const limit = body?.limit !== undefined ? Number(body.limit) : 50;
    const runAll = body?.run_all === true;

    let totalProcessed = 0;
    let batches = 0;
    let currentCursor = cursor;
    let lastResult = await runShopRiskBackfillBatch({
      db: env.DB,
      env,
      cursor: currentCursor,
      limit,
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
    });
    totalProcessed += lastResult.processed;
    batches += 1;
    currentCursor = lastResult.next_cursor;

    while (runAll && lastResult.has_more && currentCursor && batches < 25) {
      lastResult = await runShopRiskBackfillBatch({
        db: env.DB,
        env,
        cursor: currentCursor,
        limit,
        actorId: auth.adminId || null,
        actorName: auth.adminName || 'Admin',
      });
      totalProcessed += lastResult.processed;
      batches += 1;
      currentCursor = lastResult.next_cursor;
    }

    return new Response(
      JSON.stringify({
        success: true,
        pepper_salt_configured: isPepperSaltConfigured(env),
        batches,
        processed_in_call: totalProcessed,
        ...lastResult,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof ScamRiskConfigError) {
      return new Response(
        JSON.stringify({ success: false, error: err.message, code: err.code }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to run seller risk score backfill.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
