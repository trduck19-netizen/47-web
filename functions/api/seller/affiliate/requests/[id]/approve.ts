import { verifyStoreApiAccess } from '../../../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../../../services/d1_service';
import { assertAffiliateOperational, getMarketplaceConfig } from '../../../../../services/marketplace_service';
import { approvePartnershipAndIssueKey } from '../../../../../services/seller_affiliate_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/seller/affiliate/requests/:id/approve
 * Supplier approves a resale partnership request -> generates pair key wcg_shop_<32 hex> (Group 1)
 * Raw key is shown EXACTLY ONCE; D1 stores only the SHA-256 hash
 */
export async function onRequestPost(context: { request: Request; params: any; env: { DB: D1Database; JWT_SECRET?: string } }) {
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

    const affOp = await assertAffiliateOperational(env.DB, CORS_HEADERS);
    if (!affOp.allowed) return affOp.response;

    const requestId = params.id;
    const reqRecord = await env.DB
      .prepare(`
        SELECT sap.*, s_res.name as reseller_name
        FROM seller_affiliate_partnerships sap
        JOIN sellers s_res ON sap.reseller_seller_id = s_res.id
        WHERE sap.id = ? LIMIT 1
      `)
      .bind(requestId)
      .first<any>();

    if (!reqRecord) {
      return new Response(JSON.stringify({ success: false, error: 'Partnership request not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (reqRecord.supplier_seller_id !== supplier.id) {
      return new Response(JSON.stringify({ success: false, error: 'You do not have permission to approve another store partnership request.' }), { status: 403, headers: CORS_HEADERS });
    }

    const mConfig = await getMarketplaceConfig(env.DB);
    if (!mConfig.affiliate_enabled) {
      return new Response(JSON.stringify({ success: false, error: 'Inter-shop affiliate resale is currently disabled by an Administrator.', code: 'AFFILIATE_DISABLED' }), { status: 403, headers: CORS_HEADERS });
    }

    if (reqRecord.status === 'APPROVED') {
      return new Response(JSON.stringify({
        success: true,
        status: 'APPROVED',
        requires_admin_approval: false,
        message: `Partnership with store ${reqRecord.reseller_name} is already active.`,
        partnership_id: requestId,
        reseller_name: reqRecord.reseller_name,
        key_prefix: reqRecord.api_key_prefix || '',
      }), { status: 200, headers: CORS_HEADERS });
    }

    if (reqRecord.status === 'PENDING_ADMIN') {
      return new Response(JSON.stringify({
        success: false,
        code: 'AWAITING_ADMIN_APPROVAL',
        error: 'This request has already been approved by the Supplier and is awaiting Administrator approval.',
      }), { status: 400, headers: CORS_HEADERS });
    }

    if (reqRecord.status !== 'PENDING') {
      return new Response(JSON.stringify({
        success: false,
        code: 'INVALID_PARTNERSHIP_STATUS',
        error: `Cannot approve request in status ${reqRecord.status}. The reseller store must submit a new request.`,
      }), { status: 400, headers: CORS_HEADERS });
    }

    // If Admin approval is required (default true): move to PENDING_ADMIN and defer Pair Key generation until Admin approves
    if (mConfig.affiliate_require_admin_approval) {
      await env.DB
        .prepare(`
          UPDATE seller_affiliate_partnerships
          SET status = 'PENDING_ADMIN',
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .bind(requestId)
        .run();

      return new Response(JSON.stringify({
        success: true,
        status: 'PENDING_ADMIN',
        requires_admin_approval: true,
        message: `Partnership with ${reqRecord.reseller_name} confirmed. The request is now awaiting Administrator activation.`,
        partnership_id: requestId,
        reseller_name: reqRecord.reseller_name,
        key_prefix: '',
      }), { status: 200, headers: CORS_HEADERS });
    }

    // Generate dedicated pair API key and activate APPROVED via shared helper
    const { keyPrefix } = await approvePartnershipAndIssueKey(env.DB, requestId);

    return new Response(JSON.stringify({
      success: true,
      status: 'APPROVED',
      requires_admin_approval: false,
      message: `Partnership approved for store ${reqRecord.reseller_name}.`,
      partnership_id: requestId,
      reseller_name: reqRecord.reseller_name,
      key_prefix: keyPrefix,
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to approve partnership request.' }), { status: 500, headers: CORS_HEADERS });
  }
}
