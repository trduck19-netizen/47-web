import { verifyAdminAuth } from '../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../services/d1_service';
import {
  ADMIN_ADJUST_MAX_DELTA,
  ADMIN_ADJUST_MIN_DELTA,
  adminAdjustTrustScore,
  getAdminTrustOverview,
  type TrustEntityType,
} from '../../services/trust_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Sync-Key, X-Api-Key',
};

function parseEntityType(raw: string | null | undefined): TrustEntityType | undefined {
  const upper = String(raw || '').toUpperCase().trim();
  if (upper === 'SELLER' || upper === 'MEMBER') return upper;
  return undefined;
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

// GET /api/admin/trust?entity_type=SELLER|MEMBER&entity_id=...&limit=30
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const url = new URL(request.url);
    const entityType = parseEntityType(url.searchParams.get('entity_type'));
    const entityId = String(url.searchParams.get('entity_id') || '').trim() || undefined;
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));

    const primaryScope = entityType === 'MEMBER' ? 'MEMBERS_FULL' : 'MARKETPLACE_MANAGE';
    let auth = await verifyAdminAuth(request, env as any, primaryScope);
    if (!auth.authorized && auth.statusCode === 403) {
      auth = await verifyAdminAuth(request, env as any, 'TRUST_MANAGE');
    }
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const overview = await getAdminTrustOverview(env.DB, {
      entityType,
      entityId,
      limit,
    });

    return new Response(
      JSON.stringify({
        success: true,
        entity_summary: overview.entitySummary,
        logs: overview.logs,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load trust score data.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// POST /api/admin/trust/adjust (requires restricted scope TRUST_MANAGE)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'TRUST_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'TRUST_MANAGE or SUPER_ADMIN permission required to adjust trust scores.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const entityType = parseEntityType(body?.entity_type);
    const entityId = String(body?.entity_id || '').trim();
    const delta = Math.trunc(Number(body?.delta || 0));
    const reason = String(body?.reason || '').trim();

    if (!entityType || !entityId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing valid entity_type (SELLER | MEMBER) or entity_id.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!Number.isFinite(delta) || delta === 0 || delta < ADMIN_ADJUST_MIN_DELTA || delta > ADMIN_ADJUST_MAX_DELTA) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Score adjustment must be a non-zero integer within [${ADMIN_ADJUST_MIN_DELTA}, ${ADMIN_ADJUST_MAX_DELTA}].`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (reason.length < 3) {
      return new Response(
        JSON.stringify({ success: false, error: 'Please enter an adjustment reason (minimum 3 characters).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const actorId = auth.adminName || auth.adminId || 'SuperAdmin';
    const result = await adminAdjustTrustScore(env.DB, {
      entityType,
      entityId,
      delta,
      reason,
      actorId,
    });

    if (!result.ok) {
      return new Response(
        JSON.stringify({ success: false, error: result.error || 'Target store or member not found for trust adjustment.' }),
        { status: result.httpStatus || 404, headers: CORS_HEADERS }
      );
    }

    await logAdminAudit(env.DB, {
      actorName: actorId,
      action: 'ADMIN_TRUST_ADJUST',
      targetId: entityId,
      details: {
        entity_type: entityType,
        delta,
        reason,
        score_before: result.scoreBefore,
        score_after: result.scoreAfter,
        tier: result.tier,
      },
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        entity_type: entityType,
        entity_id: entityId,
        score_before: result.scoreBefore,
        score_after: result.scoreAfter,
        tier: result.tier,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to adjust trust score.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
