import { verifyAdminAuth } from '../../../services/mission_service';
import {
  expireScamIdentifierReport,
  listExpireRecomputeJobs,
  resumeExpireRecomputeJob,
  ScamRiskConfigError,
} from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  SCAM_SYNC_QUEUE?: Queue<any>;
  ADMIN_SYNC_SECRET?: string;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * GET /api/admin/scam-risk/expire-identifier
 * Query list and status of risk recomputation jobs (scam_expire_recompute_jobs)
 * to see which jobs are COMPLETED and which are pending or partially failed (PENDING / PARTIAL_FAILED / FAILED).
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const statusParam = String(url.searchParams.get('status') || '').trim();
    const statuses = statusParam ? statusParam.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const jobId = url.searchParams.get('job_id');
    const reportId = url.searchParams.get('report_id');
    const limit = Number(url.searchParams.get('limit') || 25);

    const jobs = await listExpireRecomputeJobs({
      db: env.DB,
      statuses,
      jobId,
      reportId,
      limit,
    });

    return new Response(
      JSON.stringify({
        success: true,
        jobs,
        counts: {
          total: jobs.length,
          completed: jobs.filter((j) => j.recompute_status === 'COMPLETED').length,
          pending: jobs.filter((j) => j.recompute_status === 'PENDING' || j.recompute_status === 'RUNNING').length,
          partial_failed: jobs.filter((j) => j.recompute_status === 'PARTIAL_FAILED').length,
          failed: jobs.filter((j) => j.recompute_status === 'FAILED').length,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load recomputation job list.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/admin/scam-risk/expire-identifier (P1 Atomic + Resumable Recompute)
 * 1) Default: Atomically mark expired (`status = 'EXPIRED'`) + write required audit `IDENTIFIER_EXPIRED_MANUAL`
 *    + insert `scam_expire_recompute_jobs` record in 1 atomic D1 batch, then recompute linked seller scores.
 * 2) `action: 'resume_recompute'`: Resume score recomputation for unfinished sellers WITHOUT duplicating `IDENTIFIER_EXPIRED_MANUAL`.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body?.action || 'expire').trim().toLowerCase();

    if (action === 'resume_recompute') {
      const jobId = String(body?.job_id || '').trim() || null;
      const reportId = String(body?.report_id || body?.id || '').trim() || null;
      const jobResult = await resumeExpireRecomputeJob({
        db: env.DB,
        env,
        jobId,
        reportId,
        actorId: auth.adminId || null,
        actorName: auth.adminName || 'Admin',
      });
      return new Response(
        JSON.stringify({
          success: true,
          action: 'resume_recompute',
          result: jobResult,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const reportId = String(body?.report_id || body?.id || '').trim();
    const reason = String(body?.reason || '').trim();

    const result = await expireScamIdentifierReport({
      db: env.DB,
      env,
      reportId,
      reason,
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
    });

    return new Response(
      JSON.stringify({
        success: true,
        result,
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
      JSON.stringify({ success: false, error: err?.message || 'Failed to expire risk identifier.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
