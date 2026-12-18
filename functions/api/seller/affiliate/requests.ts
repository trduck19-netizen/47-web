import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { assertAffiliateOperational, getMarketplaceConfig } from '../../../services/marketplace_service';
import { secureRandomFloat } from '../../../services/secure_random';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/seller/affiliate/requests
 * List resale partnership requests (for both Supplier and Reseller roles) (Group 1)
 */
export async function onRequestGet(context: { request: Request; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'Sign-in required or invalid store permissions.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const seller = auth.seller;

    const url = new URL(request.url);
    const role = url.searchParams.get('role') || 'all'; // 'supplier' | 'reseller' | 'all'

    // 1. Incoming requests (received by Supplier)
    const incomingQuery = `
      SELECT sap.*, 
             s_res.name as reseller_name,
             s_res.slug as reseller_slug,
             (SELECT COUNT(*) FROM seller_affiliate_listings sal WHERE sal.partnership_id = sap.id AND sal.status = 'ACTIVE') as active_listings_count
      FROM seller_affiliate_partnerships sap
      JOIN sellers s_res ON sap.reseller_seller_id = s_res.id
      WHERE sap.supplier_seller_id = ?
      ORDER BY sap.created_at DESC
    `;

    // 2. Outgoing requests (sent by Reseller)
    const outgoingQuery = `
      SELECT sap.*, 
             s_sup.name as supplier_name,
             s_sup.slug as supplier_slug,
             (SELECT COUNT(*) FROM seller_affiliate_listings sal WHERE sal.partnership_id = sap.id AND sal.status = 'ACTIVE') as active_listings_count
      FROM seller_affiliate_partnerships sap
      JOIN sellers s_sup ON sap.supplier_seller_id = s_sup.id
      WHERE sap.reseller_seller_id = ?
      ORDER BY sap.created_at DESC
    `;

    let incoming: any[] = [];
    let outgoing: any[] = [];

    const wantIn = role === 'supplier' || role === 'all';
    const wantOut = role === 'reseller' || role === 'all';
    const [resIn, resOut] = await Promise.all([
      wantIn ? env.DB.prepare(incomingQuery).bind(seller.id).all() : Promise.resolve(null),
      wantOut ? env.DB.prepare(outgoingQuery).bind(seller.id).all() : Promise.resolve(null),
    ]);

    if (resIn) {
      // Supplier must never see raw key or hash, only the key prefix
      incoming = (resIn.results || []).map((r: any) => {
        const { one_time_raw_key, api_key_hash, ...rest } = r;
        return rest;
      });
    }

    if (resOut) {
      outgoing = (resOut.results || []).map((r: any) => {
        const { api_key_hash, ...rest } = r;
        return rest;
      });

      // Reseller receives one_time_raw_key EXACTLY ONCE -> clear immediately after reading
      const idsToClear = outgoing.filter((r: any) => r.one_time_raw_key).map((r: any) => r.id);
      if (idsToClear.length > 0) {
        await Promise.all(
          idsToClear.map((reqId: string) =>
            env.DB
              .prepare("UPDATE seller_affiliate_partnerships SET one_time_raw_key = NULL WHERE id = ?")
              .bind(reqId)
              .run()
              .catch(() => {})
          )
        );
      }
    }

    return new Response(JSON.stringify({
      success: true,
      my_seller_id: seller.id,
      my_seller_name: seller.name,
      incoming_requests: incoming,
      outgoing_requests: outgoing,
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to fetch partnership requests.' }), { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * POST /api/seller/affiliate/requests
 * Reseller submits a resale partnership request to a Supplier (Group 1 & Group 2)
 */
export async function onRequestPost(context: { request: Request; env: { DB: D1Database; JWT_SECRET?: string } }) {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), { status: 500, headers: CORS_HEADERS });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(JSON.stringify({ success: false, error: auth.error || 'You must have an active store before requesting a resale partnership.' }), { status: auth.status || 401, headers: CORS_HEADERS });
    }

    const reseller = auth.seller;

    const affOp = await assertAffiliateOperational(env.DB, CORS_HEADERS);
    if (!affOp.allowed) return affOp.response;

    const mConfig = await getMarketplaceConfig(env.DB);
    if (!mConfig.affiliate_enabled) {
      return new Response(JSON.stringify({ success: false, error: 'Inter-shop affiliate resale is currently disabled by an Administrator.', code: 'AFFILIATE_DISABLED' }), { status: 403, headers: CORS_HEADERS });
    }

    const body: any = await request.json().catch(() => ({}));
    const targetSupplierId = (body.supplier_seller_id || body.supplier_id || '').trim();

    if (!targetSupplierId) {
      return new Response(JSON.stringify({ success: false, error: 'Please provide the Supplier store ID.' }), { status: 400, headers: CORS_HEADERS });
    }

    // Prevent self-loop A -> A
    if (targetSupplierId === reseller.id) {
      return new Response(JSON.stringify({ success: false, error: 'You cannot submit a resale partnership request to your own store.' }), { status: 400, headers: CORS_HEADERS });
    }

    // Verify Supplier exists
    const supplier = await env.DB
      .prepare("SELECT id, name FROM sellers WHERE (id = ? OR slug = ?) AND status = 'ACTIVE' LIMIT 1")
      .bind(targetSupplierId, targetSupplierId)
      .first<any>();

    if (!supplier) {
      return new Response(JSON.stringify({ success: false, error: 'Valid active Supplier store not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (supplier.id === reseller.id) {
      return new Response(
        JSON.stringify({ success: false, error: 'You cannot submit a resale partnership request to your own store.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // Check if a request already exists
    const existing = await env.DB
      .prepare('SELECT id, status FROM seller_affiliate_partnerships WHERE supplier_seller_id = ? AND reseller_seller_id = ? LIMIT 1')
      .bind(supplier.id, reseller.id)
      .first<any>();

    if (existing) {
      if (existing.status === 'APPROVED') {
        return new Response(JSON.stringify({ success: false, error: 'Your store is already partnered with this Supplier.' }), { status: 400, headers: CORS_HEADERS });
      }
      if (existing.status === 'PENDING') {
        return new Response(JSON.stringify({ success: false, error: 'Partnership request is pending Supplier approval.' }), { status: 400, headers: CORS_HEADERS });
      }
      if (existing.status === 'PENDING_ADMIN') {
        return new Response(JSON.stringify({ success: false, error: 'The Supplier has approved. The request is now pending Administrator activation.' }), { status: 400, headers: CORS_HEADERS });
      }
      if (existing.status === 'SUSPENDED') {
        return new Response(JSON.stringify({ success: false, error: 'This partnership is currently suspended by an Administrator. Please contact Admin.' }), { status: 403, headers: CORS_HEADERS });
      }
      // If REJECTED or REVOKED, allow reopening as PENDING
      await env.DB
        .prepare("UPDATE seller_affiliate_partnerships SET status = 'PENDING', revoked_at = NULL, updated_at = datetime('now') WHERE id = ?")
        .bind(existing.id)
        .run();

      return new Response(JSON.stringify({
        success: true,
        message: `Partnership request re-submitted to ${supplier.name}.`,
        request_id: existing.id
      }), { status: 200, headers: CORS_HEADERS });
    }

    // Create new request
    const requestId = `sap_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    await env.DB
      .prepare(`
        INSERT INTO seller_affiliate_partnerships (
          id, supplier_seller_id, reseller_seller_id, status, api_key_hash, api_key_prefix, created_at, updated_at
        ) VALUES (?, ?, ?, 'PENDING', '', '', datetime('now'), datetime('now'))
      `)
      .bind(requestId, supplier.id, reseller.id)
      .run();

    return new Response(JSON.stringify({
      success: true,
      message: `Partnership request sent to Supplier ${supplier.name}. Please wait for Supplier approval.`,
      request_id: requestId,
      supplier_name: supplier.name
    }), { status: 201, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to submit partnership request.' }), { status: 500, headers: CORS_HEADERS });
  }
}
