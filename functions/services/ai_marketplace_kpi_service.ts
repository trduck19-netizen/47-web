/**
 * Admin AI & Marketplace Core KPIs Service (Phase 5 — Wave 5.5)
 * Route: `GET /api/admin/analytics/ai-marketplace-kpis`
 * Permission: `DASHBOARD_STATS_FULL` (Auth FIRST per ISSUE-424)
 * Timezone: Strictly anchored to `Asia/Ho_Chi_Minh` (UTC+7).
 */
import { verifyAdminAuth } from './mission_service';
import { isHybridSemanticConfigured } from './hybrid_search_service';

export const KPI_TIMEZONE = 'Asia/Ho_Chi_Minh';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Api-Key',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

/**
 * Computes start-of-day UTC ISO boundaries corresponding to `Asia/Ho_Chi_Minh` (UTC+7, no DST).
 */
export function getHoChiMinhDayWindowUtc(nowMs = Date.now()): {
  localDate: string;
  dayStartUtcIso: string;
  thirtyDaysStartUtcIso: string;
} {
  const vnOffsetMs = 7 * 3600 * 1000;
  const vnDateObj = new Date(nowMs + vnOffsetMs);
  const yyyy = vnDateObj.getUTCFullYear();
  const mm = String(vnDateObj.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnDateObj.getUTCDate()).padStart(2, '0');
  const localDate = `${yyyy}-${mm}-${dd}`;
  const dayStartUtcMs = Date.UTC(yyyy, vnDateObj.getUTCMonth(), vnDateObj.getUTCDate()) - vnOffsetMs;
  const thirtyDaysStartUtcMs = dayStartUtcMs - 29 * 24 * 3600 * 1000;
  return {
    localDate,
    dayStartUtcIso: new Date(dayStartUtcMs).toISOString(),
    thirtyDaysStartUtcIso: new Date(thirtyDaysStartUtcMs).toISOString(),
  };
}

export async function computeAiMarketplaceKpis(db: D1Database, env: any, nowMs = Date.now()) {
  const win = getHoChiMinhDayWindowUtc(nowMs);
  const [ordersToday, orders30d, sellersRow, disputesRow, r2Row, hitlRow, demandRow, bountyRow] =
    await Promise.all([
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(price_core), 0) AS gmv
           FROM seller_orders
           WHERE status IN ('PAID', 'DELIVERED', 'COMPLETED') AND created_at >= ?`
        )
        .bind(win.dayStartUtcIso)
        .first<{ cnt: number; gmv: number }>()
        .catch(() => ({ cnt: 0, gmv: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(price_core), 0) AS gmv
           FROM seller_orders
           WHERE status IN ('PAID', 'DELIVERED', 'COMPLETED') AND created_at >= ?`
        )
        .bind(win.thirtyDaysStartUtcIso)
        .first<{ cnt: number; gmv: number }>()
        .catch(() => ({ cnt: 0, gmv: 0 })),
      db
        .prepare(
          `SELECT
             SUM(CASE WHEN UPPER(status) = 'ACTIVE' AND deleted_at IS NULL THEN 1 ELSE 0 END) AS active_sellers,
             SUM(CASE WHEN COALESCE(mcp_eligible, 0) = 1 AND deleted_at IS NULL THEN 1 ELSE 0 END) AS mcp_eligible_sellers
           FROM sellers`
        )
        .first<{ active_sellers: number; mcp_eligible_sellers: number }>()
        .catch(() => ({ active_sellers: 0, mcp_eligible_sellers: 0 })),
      db
        .prepare(
          `SELECT
             SUM(CASE WHEN status IN ('OPEN', 'WAITING_SELLER') THEN 1 ELSE 0 END) AS open_disputes,
             SUM(CASE WHEN status = 'SLA_BREACHED' OR sla_breached_at IS NOT NULL THEN 1 ELSE 0 END) AS sla_breached_disputes
           FROM seller_disputes`
        )
        .first<{ open_disputes: number; sla_breached_disputes: number }>()
        .catch(() => ({ open_disputes: 0, sla_breached_disputes: 0 })),
      db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM seller_product_releases WHERE status = 'ACTIVE') AS active_releases,
             (SELECT COUNT(*) FROM digital_file_grants WHERE status = 'ACTIVE') AS active_grants`
        )
        .first<{ active_releases: number; active_grants: number }>()
        .catch(() => ({ active_releases: 0, active_grants: 0 })),
      db
        .prepare(
          `SELECT COUNT(*) AS pending_approvals FROM agent_action_approvals WHERE status = 'PENDING'`
        )
        .first<{ pending_approvals: number }>()
        .catch(() => ({ pending_approvals: 0 })),
      db
        .prepare(`SELECT COUNT(*) AS zero_queries FROM zero_result_search_stats`)
        .first<{ zero_queries: number }>()
        .catch(() => ({ zero_queries: 0 })),
      db
        .prepare(`SELECT COUNT(*) AS open_bounties FROM buyer_bounty_requests WHERE status = 'OPEN'`)
        .first<{ open_bounties: number }>()
        .catch(() => ({ open_bounties: 0 })),
    ]);

  return {
    timezone: KPI_TIMEZONE,
    local_date: win.localDate,
    day_start_utc: win.dayStartUtcIso,
    orders_today: Number(ordersToday?.cnt || 0),
    gmv_today_vnd: Number(ordersToday?.gmv || 0),
    orders_30d: Number(orders30d?.cnt || 0),
    gmv_30d_vnd: Number(orders30d?.gmv || 0),
    active_sellers: Number(sellersRow?.active_sellers || 0),
    mcp_eligible_sellers: Number(sellersRow?.mcp_eligible_sellers || 0),
    open_disputes: Number(disputesRow?.open_disputes || 0),
    sla_breached_disputes: Number(disputesRow?.sla_breached_disputes || 0),
    r2_active_releases: Number(r2Row?.active_releases || 0),
    r2_active_grants: Number(r2Row?.active_grants || 0),
    pending_hitl_approvals: Number(hitlRow?.pending_approvals || 0),
    zero_result_queries: Number(demandRow?.zero_queries || 0),
    open_bounties: Number(bountyRow?.open_bounties || 0),
    bindings_status: {
      digital_r2: Boolean(env?.DIGITAL_ASSETS_BUCKET),
      backup_r2: Boolean(env?.BACKUP_R2_BUCKET),
      hybrid_semantic: isHybridSemanticConfigured(env),
    },
  };
}

export async function handleAdminAiMarketplaceKpisRoute(request: Request, env: any): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method !== 'GET') return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);

  const auth = await verifyAdminAuth(request, env, 'DASHBOARD_STATS_FULL');
  if (!auth.authorized) {
    return jsonRes({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' }, 401);
  }
  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const kpis = await computeAiMarketplaceKpis(db, env);
  return jsonRes({ success: true, kpis });
}
