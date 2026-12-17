import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import {
  AffiliateSettlementMode,
  updatePartnershipSettlementPolicy,
} from '../../../../services/seller_affiliate_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/seller/affiliate/partners/:id
 * Supplier or Reseller views partnership policy & settlement limits
 */
export async function onRequestGet(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Sign-in required or invalid store permissions.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const partnershipId = String(params.id || '').trim();
    const partnership = await env.DB
      .prepare(`
        SELECT sap.id, sap.supplier_seller_id, sap.reseller_seller_id, sap.status, sap.api_key_prefix,
               sap.created_at, sap.updated_at, sap.revoked_at,
               COALESCE(sap.settlement_mode, 'SUPPLIER_DIRECT') AS settlement_mode,
               COALESCE(sap.reseller_credit_limit_vnd, 0) AS reseller_credit_limit_vnd,
               COALESCE(sap.open_reseller_debt_vnd, 0) AS open_reseller_debt_vnd,
               COALESCE(sap.open_supplier_commission_owed_vnd, 0) AS open_supplier_commission_owed_vnd,
               COALESCE(sap.settlement_paused, 0) AS settlement_paused,
               s_sup.name AS supplier_name, s_sup.slug AS supplier_slug,
               s_res.name AS reseller_name, s_res.slug AS reseller_slug
        FROM seller_affiliate_partnerships sap
        LEFT JOIN sellers s_sup ON sap.supplier_seller_id = s_sup.id
        LEFT JOIN sellers s_res ON sap.reseller_seller_id = s_res.id
        WHERE sap.id = ? LIMIT 1
      `)
      .bind(partnershipId)
      .first<any>();

    if (!partnership) {
      return new Response(JSON.stringify({ success: false, error: 'Partnership not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (partnership.supplier_seller_id !== auth.seller.id && partnership.reseller_seller_id !== auth.seller.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to view this partnership.' }), { status: 403, headers: CORS_HEADERS });
    }

    return new Response(JSON.stringify({ success: true, partnership }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to retrieve partnership details.' }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * PATCH /api/seller/affiliate/partners/:id
 * Only the Supplier can update direct settlement mode, Reseller credit limit, or settlement pause flag.
 */
export async function onRequestPatch(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Sign-in required or invalid store permissions.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const partnershipId = String(params.id || '').trim();
    if (!partnershipId) {
      return new Response(JSON.stringify({ success: false, error: 'Missing partnership ID.' }), { status: 400, headers: CORS_HEADERS });
    }

    const body = (await request.json().catch(() => ({}))) as any;

    let settlementMode: AffiliateSettlementMode | undefined;
    if (body.settlement_mode !== undefined) {
      const modeNorm = String(body.settlement_mode || '').trim().toUpperCase();
      if (modeNorm !== 'SUPPLIER_DIRECT' && modeNorm !== 'RESELLER_DIRECT') {
        return new Response(
          JSON.stringify({ success: false, code: 'INVALID_SETTLEMENT_MODE', error: 'Settlement mode must be either SUPPLIER_DIRECT or RESELLER_DIRECT.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      settlementMode = modeNorm;
    }

    let resellerCreditLimitVnd: number | undefined;
    if (body.reseller_credit_limit_vnd !== undefined) {
      const limitVal = Number(body.reseller_credit_limit_vnd);
      if (!Number.isFinite(limitVal) || limitVal < 0) {
        return new Response(
          JSON.stringify({ success: false, code: 'INVALID_CREDIT_LIMIT', error: 'Credit limit must be a valid non-negative number.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      resellerCreditLimitVnd = Math.round(limitVal);
    }

    let settlementPaused: boolean | undefined;
    if (body.settlement_paused !== undefined) {
      if (typeof body.settlement_paused === 'boolean') {
        settlementPaused = body.settlement_paused;
      } else if (body.settlement_paused === 0 || body.settlement_paused === 1) {
        settlementPaused = body.settlement_paused === 1;
      } else {
        return new Response(
          JSON.stringify({ success: false, code: 'INVALID_SETTLEMENT_PAUSED', error: 'Invalid settlement_paused value.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    const result: any = await updatePartnershipSettlementPolicy(env.DB, {
      partnershipId,
      supplierSellerId: auth.seller.id,
      settlementMode,
      resellerCreditLimitVnd,
      settlementPaused,
    });

    const httpStatus = Number(result?.status || (result?.ok ? 200 : 400));
    return new Response(
      JSON.stringify({
        success: Boolean(result?.ok ?? result?.success),
        ...result,
      }),
      { status: httpStatus, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to update partnership settlement policy.' }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * DELETE /api/seller/affiliate/partners/:id
 * Supplier revokes pair key / terminates partnership (Group 1)
 * Reseller listings are hidden immediately, while in-flight orders continue to fulfillment
 */
export async function onRequestDelete(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, params, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Sign-in required or invalid store permissions.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const supplier = auth.seller;

    const partnershipId = params.id;
    const partnership = await env.DB
      .prepare(`
        SELECT sap.*, s_res.name as reseller_name
        FROM seller_affiliate_partnerships sap
        JOIN sellers s_res ON sap.reseller_seller_id = s_res.id
        WHERE sap.id = ? LIMIT 1
      `)
      .bind(partnershipId)
      .first<any>();

    if (!partnership) {
      return new Response(JSON.stringify({ success: false, error: 'Partnership not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (partnership.supplier_seller_id !== supplier.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to revoke another store key.' }), { status: 403, headers: CORS_HEADERS });
    }

    const nowIso = new Date().toISOString();

    // 1. Update partnership status to REVOKED & clear legacy link tokens
    await env.DB
      .prepare(`
        UPDATE seller_affiliate_partnerships
        SET status = 'REVOKED',
            api_key_hash = '',
            api_key_prefix = '',
            one_time_raw_key = NULL,
            revoked_at = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(nowIso, nowIso, partnershipId)
      .run();

    // 2. Hide all linked listings for this partner
    await env.DB
      .prepare(`
        UPDATE seller_affiliate_listings
        SET status = 'SUPPLIER_DISABLED',
            updated_at = ?
        WHERE partnership_id = ?
      `)
      .bind(nowIso, partnershipId)
      .run();

    // 3. Suspend products on the reseller store so they no longer appear on the storefront
    await env.DB
      .prepare(`
        UPDATE seller_products
        SET status = 'PAUSED',
            updated_at = ?
        WHERE id IN (
          SELECT reseller_product_id FROM seller_affiliate_listings WHERE partnership_id = ?
        )
      `)
      .bind(nowIso, partnershipId)
      .run();

    return new Response(JSON.stringify({
      success: true,
      message: `API key revoked and partnership with ${partnership.reseller_name} terminated. All linked products have been hidden from the storefront (in-flight orders will continue processing).`
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to revoke partnership.' }), { status: 500, headers: CORS_HEADERS });
  }
}
