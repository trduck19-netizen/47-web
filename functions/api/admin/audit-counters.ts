import { auditAndRebalanceStockCounters } from '../../services/d1_service';
import { verifyTemporaryAuditToken } from '../../services/auth_service';
import { verifyAdminAuth } from '../../services/mission_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, X-Requested-With',
};

async function isAuthorizedAdmin(request: Request, env: Env): Promise<boolean> {
  const authHeader = request.headers.get('Authorization') || '';
  const syncKeyHeader = request.headers.get('X-Sync-Key') || '';
  const adminKeyHeader = request.headers.get('X-Admin-Key') || '';
  const apiKeyHeader = request.headers.get('X-Api-Key') || '';

  // 1. Temporary Audit Token (auto-expires after 2 hours - GET ONLY)
  const incomingAuthToken = (
    syncKeyHeader ||
    adminKeyHeader ||
    apiKeyHeader ||
    authHeader.replace(/^Bearer\s+/i, '')
  ).trim();
  if (incomingAuthToken.startsWith('wcg_audit_temp_')) {
    const candidateSecrets = [env.JWT_SECRET].filter(Boolean) as string[];
    const auditCheck = await verifyTemporaryAuditToken(incomingAuthToken, candidateSecrets, env.DB);
    if (auditCheck.valid) {
      if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
        return true;
      }
    }
    return false;
  }

  // 2. Scoped Admin API Key or Admin session:
  //    - GET/HEAD (read-only dry-run): requires SYSTEM_DIAGNOSTICS_READ
  //    - POST (Auto-rebalance DB write): REQUIRES SYSTEM_MAINTENANCE_MANAGE (read-only scope rejected!)
  if (request.method === 'POST') {
    const maintAuth = await verifyAdminAuth(request, env as any, 'SYSTEM_MAINTENANCE_MANAGE');
    return maintAuth.authorized;
  }
  const diagAuth = await verifyAdminAuth(request, env as any, 'SYSTEM_DIAGNOSTICS_READ');
  return diagAuth.authorized;
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

/**
 * GET /api/admin/audit-counters
 * Dry-Run Mode: Audits the entire inventory and detects discrepancies between store_products and inventory_codes.
 * Does not mutate any data.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const authorized = await isAuthorizedAdmin(request, env);
    if (!authorized) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized: You do not have permission to audit inventory.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const auditResult = await auditAndRebalanceStockCounters(env.DB, false);

    return new Response(
      JSON.stringify({
        success: auditResult.success,
        mode: 'DRY_RUN',
        message: auditResult.summary,
        report: auditResult,
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Inventory audit execution error: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * POST /api/admin/audit-counters
 * Auto-Recover Mode: Audits and automatically rebalances Counter Cache to 100% accuracy.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const authorized = await isAuthorizedAdmin(request, env);
    if (!authorized) {
      return new Response(
        JSON.stringify({ success: false, error: 'Unauthorized: You do not have permission to rebalance inventory.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const auditResult = await auditAndRebalanceStockCounters(env.DB, true);

    return new Response(
      JSON.stringify({
        success: auditResult.success,
        mode: 'AUTO_RECOVER',
        message: auditResult.summary,
        report: auditResult,
      }),
      { headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: 'Inventory rebalance execution error: ' + (err?.message || String(err)) }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
