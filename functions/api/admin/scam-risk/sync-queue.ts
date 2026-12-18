import { verifyAdminAuth } from '../../../services/mission_service';
import {
  computePepperFingerprint,
  enqueueScamRiskJob,
  ensureScamRiskTables,
  getUtcDateKey,
  isPepperSaltConfigured,
  markCronSyncRunning,
  processScamRiskQueueBatch,
  recordRiskDecisionLog,
  RiskTier,
  ScamSyncQueueMessage,
} from '../../../services/scam_risk_service';
import { secureRandomFloat } from '../../../services/secure_random';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  SCAM_SYNC_QUEUE?: Queue<ScamSyncQueueMessage>;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureScamRiskTables(env.DB);
    const [syncStatesRes, breakdownRes, recentQueueLogsRes] = await Promise.all([
      env.DB
        .prepare(
          'SELECT source_key, status, last_cursor, last_run_at, last_success_at, last_cycle_date, items_processed, last_error, current_run_id, updated_at FROM scam_sync_state ORDER BY source_key ASC'
        )
        .all<any>(),
      env.DB
        .prepare(`
          SELECT sra.risk_tier as tier, COUNT(*) as c
          FROM sellers s
          INNER JOIN shop_risk_assessments sra ON s.id = sra.seller_id
          WHERE s.deleted_at IS NULL
          GROUP BY sra.risk_tier
        `)
        .all<{ tier: string; c: number }>(),
      env.DB
        .prepare(
          "SELECT id, event_type, actor_name, details_json, created_at FROM risk_decision_logs WHERE event_type LIKE 'QUEUE_%' OR event_type LIKE 'CRON_%' ORDER BY created_at DESC LIMIT 10"
        )
        .all<any>(),
    ]);

    const tierBreakdown: Record<RiskTier, number> = { SAFE: 0, CAUTION: 0, HIGH: 0, BLOCKED: 0 };
    for (const r of breakdownRes?.results || []) {
      const k = String(r.tier || 'SAFE').toUpperCase() as RiskTier;
      if (k in tierBreakdown) tierBreakdown[k] += Number(r.c || 0);
    }
    const pepperFingerprint = await computePepperFingerprint(env);

    return new Response(
      JSON.stringify({
        success: true,
        queue_bound: Boolean(env.SCAM_SYNC_QUEUE && typeof env.SCAM_SYNC_QUEUE.send === 'function'),
        queue_name: 'scam-risk-sync-queue',
        pepper_salt_configured: isPepperSaltConfigured(env),
        pepper_fingerprint: pepperFingerprint,
        sync_states: syncStatesRes?.results || [],
        tier_breakdown: tierBreakdown,
        recent_logs: recentQueueLogsRes?.results || [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to read Cloudflare Queue status.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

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

    await ensureScamRiskTables(env.DB);
    const body = (await request.json().catch(() => ({}))) as any;
    const mode = String(body?.mode || 'recompute_all').trim().toLowerCase();
    const sellerId = body?.seller_id ? String(body.seller_id).trim() : '';
    const limit = Math.max(10, Math.min(100, Math.round(Number(body?.limit) || 50)));
    const sourceKey = String(body?.source_key || 'QUEUE_RECOMPUTE').trim().slice(0, 64) || 'QUEUE_RECOMPUTE';
    const runInlineIfUnbound = body?.run_inline_if_unbound !== false;
    const nowIso = new Date().toISOString();
    const runId = `qrun_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;

    const job: ScamSyncQueueMessage =
      mode === 'reassess_seller' && sellerId
        ? {
            type: 'REASSESS_SELLER',
            sellerId,
            includeCrossLinked: body?.include_cross_linked !== false,
            computedBy: 'CF_QUEUE_MANUAL',
            actorId: auth.adminId || null,
            actorName: auth.adminName || 'Admin',
            runId,
            queuedAt: nowIso,
          }
        : {
            type: 'REASSESS_BACKFILL_BATCH',
            sourceKey,
            cursor: null,
            limit,
            actorId: auth.adminId || null,
            actorName: auth.adminName || 'Admin',
            runId,
            depth: 0,
            queuedAt: nowIso,
          };

    await markCronSyncRunning(env.DB, sourceKey, null, nowIso, runId);
    const dispatchRes = await enqueueScamRiskJob(env, job);

    let inlineResult: { processed: number; retried: number; acked: number } | null = null;
    if (!dispatchRes.queued && runInlineIfUnbound) {
      inlineResult = await processScamRiskQueueBatch(
        {
          messages: [
            {
              id: runId,
              timestamp: new Date(),
              attempts: 1,
              body: job,
              ack: () => {},
              retry: () => {},
            },
          ],
        },
        env
      );
    }

    await recordRiskDecisionLog(env.DB, {
      sellerId: sellerId || null,
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
      eventType: dispatchRes.queued ? 'QUEUE_SYNC_ENQUEUED' : 'QUEUE_SYNC_INLINE_FALLBACK',
      details: {
        run_id: runId,
        mode: job.type,
        source_key: sourceKey,
        queue_bound: dispatchRes.queued,
        today: getUtcDateKey(nowIso),
        inline_result: inlineResult,
      },
    });

    return new Response(
      JSON.stringify({
        success: true,
        dispatched: dispatchRes.queued || Boolean(inlineResult),
        queue_bound: dispatchRes.queued,
        dispatch_mode: dispatchRes.queued ? 'cloudflare_queue' : 'inline_fallback',
        queue_name: 'scam-risk-sync-queue',
        run_id: runId,
        source_key: sourceKey,
        job_type: job.type,
        inline_result: inlineResult,
        message: dispatchRes.queued
          ? 'Enqueued sync & risk rescoring job to Cloudflare Queue.'
          : 'SCAM_SYNC_QUEUE binding not configured; executed direct fallback inline.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to trigger Cloudflare Queue.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
