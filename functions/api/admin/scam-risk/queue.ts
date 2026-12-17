import { verifyAdminAuth } from '../../../services/mission_service';
import {
  ensureScamRiskTables,
  resolveReviewQueueItem,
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
    const url = new URL(request.url);
    const statusFilter = String(url.searchParams.get('status') || 'ALL').trim().toUpperCase();
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || 100), 1), 200);

    const queueSql =
      statusFilter !== 'ALL' && ['PENDING', 'APPEALED', 'CLEARED', 'CONFIRMED', 'BLOCKED'].includes(statusFilter)
        ? `
          SELECT q.*, s.name as seller_name, s.slug as seller_slug, s.status as seller_status,
                 COALESCE(s.fraud_banned, 0) as fraud_banned,
                 sra.risk_score as current_risk_score, sra.risk_tier as current_risk_tier,
                 COALESCE(sra.internal_ban_flag, 0) as current_internal_ban_flag,
                 sra.hard_block_reason as current_hard_block_reason,
                 sra.matched_signals_json as current_matched_signals_json,
                 apl.id as appeal_id, apl.status as appeal_status, apl.reason as appeal_reason,
                 apl.evidence_url as appeal_evidence_url, apl.sla_deadline_at as appeal_sla_deadline_at,
                 apl.created_at as appeal_created_at
          FROM risk_review_queue q
          LEFT JOIN sellers s ON q.seller_id = s.id
          LEFT JOIN shop_risk_assessments sra ON q.seller_id = sra.seller_id
          LEFT JOIN shop_risk_appeals apl ON apl.seller_id = q.seller_id
            AND apl.id = (SELECT a2.id FROM shop_risk_appeals a2 WHERE a2.seller_id = q.seller_id ORDER BY datetime(a2.created_at) DESC LIMIT 1)
          WHERE q.status = ?
          ORDER BY CASE WHEN q.status = 'APPEALED' THEN 0 WHEN q.status = 'PENDING' THEN 1 ELSE 2 END, q.created_at DESC
          LIMIT ?
        `
        : `
          SELECT q.*, s.name as seller_name, s.slug as seller_slug, s.status as seller_status,
                 COALESCE(s.fraud_banned, 0) as fraud_banned,
                 sra.risk_score as current_risk_score, sra.risk_tier as current_risk_tier,
                 COALESCE(sra.internal_ban_flag, 0) as current_internal_ban_flag,
                 sra.hard_block_reason as current_hard_block_reason,
                 sra.matched_signals_json as current_matched_signals_json,
                 apl.id as appeal_id, apl.status as appeal_status, apl.reason as appeal_reason,
                 apl.evidence_url as appeal_evidence_url, apl.sla_deadline_at as appeal_sla_deadline_at,
                 apl.created_at as appeal_created_at
          FROM risk_review_queue q
          LEFT JOIN sellers s ON q.seller_id = s.id
          LEFT JOIN shop_risk_assessments sra ON q.seller_id = sra.seller_id
          LEFT JOIN shop_risk_appeals apl ON apl.seller_id = q.seller_id
            AND apl.id = (SELECT a2.id FROM shop_risk_appeals a2 WHERE a2.seller_id = q.seller_id ORDER BY datetime(a2.created_at) DESC LIMIT 1)
          ORDER BY CASE WHEN q.status = 'APPEALED' THEN 0 WHEN q.status = 'PENDING' THEN 1 ELSE 2 END, q.created_at DESC
          LIMIT ?
        `;

    const queuePromise =
      statusFilter !== 'ALL' && ['PENDING', 'APPEALED', 'CLEARED', 'CONFIRMED', 'BLOCKED'].includes(statusFilter)
        ? env.DB.prepare(queueSql).bind(statusFilter, limit).all<any>()
        : env.DB.prepare(queueSql).bind(limit).all<any>();

    const assessmentsPromise = env.DB
      .prepare(`
        SELECT sra.seller_id, sra.risk_score, sra.risk_tier, sra.community_score, sra.internal_score,
               sra.official_flag, sra.internal_ban_flag, sra.hard_block_reason, sra.matched_signals_json,
               sra.computed_by, sra.assessed_at, sra.updated_at,
               s.name as seller_name, s.slug as seller_slug, s.status as seller_status,
               COALESCE(s.fraud_banned, 0) as fraud_banned
        FROM shop_risk_assessments sra
        JOIN sellers s ON sra.seller_id = s.id
        WHERE s.deleted_at IS NULL
        ORDER BY
          CASE sra.risk_tier WHEN 'BLOCKED' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'CAUTION' THEN 2 ELSE 3 END,
          sra.risk_score DESC,
          sra.updated_at DESC
        LIMIT 100
      `)
      .all<any>();

    const [queueRes, assessmentsRes] = await Promise.all([queuePromise, assessmentsPromise]);
    const items = (queueRes?.results || []).map((q: any) => {
      const hasInternalBan =
        Number(q.fraud_banned || 0) === 1 ||
        Number(q.current_internal_ban_flag || 0) === 1 ||
        String(q.current_hard_block_reason || q.hard_block_reason || '').includes('INTERNAL_BAN_LINK');
      return {
        ...q,
        clear_disabled: hasInternalBan,
      };
    });

    return new Response(
      JSON.stringify({
        success: true,
        items,
        assessments: assessmentsRes?.results || [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load risk review queue.' }),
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

    const body = (await request.json().catch(() => ({}))) as any;
    const queueId = String(body?.queue_id || '').trim();
    const action = String(body?.action || '').trim().toUpperCase();
    const note = body?.note !== undefined ? String(body.note) : undefined;

    if (!queueId || !['CLEARED', 'CONFIRMED', 'BLOCKED', 'APPEAL_APPROVE', 'APPEAL_REJECT'].includes(action)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing queue_id or invalid action (CLEARED | CONFIRMED | BLOCKED | APPEAL_APPROVE | APPEAL_REJECT).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const res = await resolveReviewQueueItem({
      db: env.DB,
      queueId,
      action: action as 'CLEARED' | 'CONFIRMED' | 'BLOCKED' | 'APPEAL_APPROVE' | 'APPEAL_REJECT',
      note,
      adminId: auth.adminId || null,
      adminName: auth.adminName || 'Admin',
    });

    return new Response(
      JSON.stringify({
        success: true,
        ...res,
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
      JSON.stringify({ success: false, error: err?.message || 'Failed to process risk review queue item.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
