import { verifyAdminAuth } from '../../../services/mission_service';
import {
  DealCredentialMode,
  DealHunterError,
  createPendingDealHunterConversion,
  ensureDealHunterSchema,
  settleDealHunterConversionAtomic,
} from '../../../services/deal_hunter_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const ALLOW_METHODS = 'GET, HEAD, POST, OPTIONS';
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOW_METHODS,
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
};

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed' }),
    { status: 405, headers: { ...HEADERS, Allow: ALLOW_METHODS } }
  );
}

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: { ...HEADERS, Allow: ALLOW_METHODS } });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return methodNotAllowed();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'DEAL_HUNTER_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ADMIN_UNAUTHORIZED',
          error: auth.error || 'DEAL_HUNTER_MANAGE permission required.',
        }),
        { status: auth.statusCode || 401, headers: HEADERS }
      );
    }

    await ensureDealHunterSchema(env.DB);
    const url = new URL(request.url);
    const statusFilter = String(url.searchParams.get('status') || 'ALL').trim().toUpperCase();
    const rawLimit = url.searchParams.get('limit');
    const parsedLimit = rawLimit !== null && rawLimit !== '' ? Number(rawLimit) : 100;
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(200, Math.round(parsedLimit))) : 100;

    const [summaryRow, totalClicksRow, conversionsRes, clicksRes] = await Promise.all([
      env.DB.prepare(
        `SELECT
           SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending_count,
           SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
           SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count,
           COALESCE(SUM(CASE WHEN status = 'PENDING' THEN buyer_cashback_core ELSE 0 END), 0) AS pending_buyer_core,
           COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN buyer_cashback_core ELSE 0 END), 0) AS approved_buyer_core,
           COALESCE(SUM(CASE WHEN status = 'PENDING' THEN seller_commission_core ELSE 0 END), 0) AS pending_seller_core,
           COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN seller_commission_core ELSE 0 END), 0) AS approved_seller_core,
           COALESCE(SUM(CASE WHEN status = 'APPROVED' THEN platform_share_core ELSE 0 END), 0) AS approved_platform_core
         FROM deal_hunter_conversions`
      ).first<any>(),
      env.DB.prepare('SELECT COUNT(*) AS cnt FROM deal_hunter_clicks').first<{ cnt: number }>(),
      ['PENDING', 'APPROVED', 'REJECTED'].includes(statusFilter)
        ? env.DB.prepare(
            `SELECT c.*, m.email AS buyer_email, s.name AS seller_name, s.slug AS seller_slug
             FROM deal_hunter_conversions c
             LEFT JOIN members m ON m.id = c.buyer_member_id
             LEFT JOIN sellers s ON s.id = c.context_seller_id
             WHERE c.status = ?
             ORDER BY c.created_at DESC
             LIMIT ?`
          )
            .bind(statusFilter, limit)
            .all()
        : env.DB.prepare(
            `SELECT c.*, m.email AS buyer_email, s.name AS seller_name, s.slug AS seller_slug
             FROM deal_hunter_conversions c
             LEFT JOIN members m ON m.id = c.buyer_member_id
             LEFT JOIN sellers s ON s.id = c.context_seller_id
             ORDER BY c.created_at DESC
             LIMIT ?`
          )
            .bind(limit)
            .all(),
      env.DB.prepare(
        `SELECT cl.click_code, cl.buyer_member_id, cl.context_seller_id, cl.source_surface,
                cl.input_platform, cl.input_url, cl.external_item_id, cl.target_platform,
                cl.credential_mode, cl.listed_price_vnd, cl.estimated_cashback_core, cl.created_at,
                m.email AS buyer_email, s.slug AS seller_slug
         FROM deal_hunter_clicks cl
         LEFT JOIN members m ON m.id = cl.buyer_member_id
         LEFT JOIN sellers s ON s.id = cl.context_seller_id
         ORDER BY cl.created_at DESC
         LIMIT 50`
      ).all(),
    ]);

    const payload = {
      success: true,
      summary: {
        total_clicks: Number(totalClicksRow?.cnt || 0),
        pending_count: Number(summaryRow?.pending_count || 0),
        approved_count: Number(summaryRow?.approved_count || 0),
        rejected_count: Number(summaryRow?.rejected_count || 0),
        pending_buyer_core: Number(summaryRow?.pending_buyer_core || 0),
        approved_buyer_core: Number(summaryRow?.approved_buyer_core || 0),
        settled_buyer_core: Number(summaryRow?.approved_buyer_core || 0),
        pending_seller_core: Number(summaryRow?.pending_seller_core || 0),
        approved_seller_core: Number(summaryRow?.approved_seller_core || 0),
        settled_seller_core: Number(summaryRow?.approved_seller_core || 0),
        approved_platform_core: Number(summaryRow?.approved_platform_core || 0),
      },
      conversions: conversionsRes.results || [],
      recent_clicks: clicksRes.results || [],
    };
    return new Response(method === 'HEAD' ? null : JSON.stringify(payload), { status: 200, headers: HEADERS });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, code: 'INTERNAL_ERROR', error: err?.message || 'Failed to load Deal Hunter reconciliation ledger.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  if (request.method.toUpperCase() !== 'POST') return methodNotAllowed();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not ready' }),
        { status: 503, headers: HEADERS }
      );
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return new Response(
        JSON.stringify({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }),
        { status: 400, headers: HEADERS }
      );
    }

    const rawAction = String(body.action || 'create_pending').trim().toLowerCase();

    // CRITICAL TIER-0 RBAC GATE: Settling or rejecting conversions requires DEAL_HUNTER_SETTLE (Tier-0)
    if (
      rawAction === 'approve_settle' ||
      rawAction === 'approve' ||
      rawAction === 'settle' ||
      rawAction === 'reject'
    ) {
      const settleAuth = await verifyAdminAuth(request, env as any, 'DEAL_HUNTER_SETTLE');
      if (!settleAuth.authorized) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'TIER0_SETTLE_REQUIRED',
            error:
              settleAuth.error ||
              'Tier-0 DEAL_HUNTER_SETTLE (SUPER_ADMIN) permission required to approve Core Wallet cashback payout.',
          }),
          { status: settleAuth.statusCode || 403, headers: HEADERS }
        );
      }

      const conversionId = String(body.conversion_id || body.id || '').trim();
      const settleAction = rawAction === 'reject' ? 'REJECT' : 'APPROVE';
      const actor = String(settleAuth.adminName || settleAuth.adminRole || 'SUPER_ADMIN');
      const outcome = await settleDealHunterConversionAtomic(
        env.DB,
        conversionId,
        settleAction,
        actor,
        body.reason || body.reject_reason
      );

      if (!outcome.ok) {
        return new Response(
          JSON.stringify({ success: false, code: outcome.code, error: outcome.error }),
          { status: outcome.statusCode, headers: HEADERS }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          action: settleAction,
          conversion: outcome.conversion,
          wallet_tx_id: outcome.wallet_tx_id,
          seller_ledger_id: outcome.seller_ledger_id,
        }),
        { status: 200, headers: HEADERS }
      );
    }

    // Creating a pending conversion record requires Tier-1 DEAL_HUNTER_MANAGE
    const manageAuth = await verifyAdminAuth(request, env as any, 'DEAL_HUNTER_MANAGE');
    if (!manageAuth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ADMIN_UNAUTHORIZED',
          error: manageAuth.error || 'DEAL_HUNTER_MANAGE permission required.',
        }),
        { status: manageAuth.statusCode || 401, headers: HEADERS }
      );
    }

    const credMode: DealCredentialMode | undefined =
      body.credential_mode === 'SELLER_CUSTOM'
        ? 'SELLER_CUSTOM'
        : body.credential_mode === 'PLATFORM_POOL'
          ? 'PLATFORM_POOL'
          : undefined;

    const rawOrderAmount = body.order_amount_vnd ?? 0;
    const rawGrossComm = body.gross_commission_vnd ?? 0;
    const parsedOrderAmount = Number(rawOrderAmount);
    const parsedGrossComm = Number(rawGrossComm);
    if (!Number.isFinite(parsedOrderAmount) || parsedOrderAmount < 0 || !Number.isFinite(parsedGrossComm) || parsedGrossComm < 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_NUMERIC_FIELD',
          error: 'Order amount and gross commission must be valid non-negative numbers.',
        }),
        { status: 400, headers: HEADERS }
      );
    }

    const created = await createPendingDealHunterConversion({
      db: env.DB,
      provider: String(body.provider || 'D1_CATALOG'),
      externalOrderId: String(body.external_order_id || ''),
      clickCode: body.click_code ? String(body.click_code) : null,
      buyerMemberId: body.buyer_member_id ? String(body.buyer_member_id) : null,
      contextSellerId: body.context_seller_id ? String(body.context_seller_id) : null,
      credentialMode: credMode,
      orderAmountVnd: parsedOrderAmount,
      grossCommissionVnd: parsedGrossComm,
    });

    if (!created.ok) {
      return new Response(
        JSON.stringify({ success: false, code: created.code, error: created.error }),
        { status: created.statusCode, headers: HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        conversion: created.conversion,
      }),
      { status: 201, headers: HEADERS }
    );
  } catch (err: any) {
    if (err instanceof DealHunterError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus, headers: HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, code: 'CONVERSION_ACTION_FAILED', error: err?.message || 'Failed to process Deal Hunter conversion reconciliation.' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const onRequest: PagesFunction<Env> = async (context) => {
  const method = context.request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context);
  if (method === 'GET' || method === 'HEAD') return onRequestGet(context);
  if (method === 'POST') return onRequestPost(context);
  return methodNotAllowed();
};
