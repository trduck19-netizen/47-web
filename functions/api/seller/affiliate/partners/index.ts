import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { ensureSchemaUpgrades } from '../../../../services/d1_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/seller/affiliate/partners
 * Supplier lists stores currently reselling their products (Group 1)
 * (Store name, linked product count, and attributed revenue)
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

    const supplier = auth.seller;

    const query = `
      SELECT sap.id,
             sap.id as partnership_id,
             sap.supplier_seller_id,
             sap.reseller_seller_id,
             sap.status as partnership_status,
             sap.api_key_prefix,
             sap.created_at as connected_at,
             sap.revoked_at,
             COALESCE(sap.settlement_mode, 'SUPPLIER_DIRECT') as settlement_mode,
             COALESCE(sap.reseller_credit_limit_vnd, 0) as reseller_credit_limit_vnd,
             COALESCE(sap.open_reseller_debt_vnd, 0) as open_reseller_debt_vnd,
             COALESCE(sap.open_supplier_commission_owed_vnd, 0) as open_supplier_commission_owed_vnd,
             COALESCE(sap.settlement_paused, 0) as settlement_paused,
             s_res.name as reseller_name,
             s_res.slug as reseller_slug,
             (
               SELECT COUNT(*) FROM seller_affiliate_listings sal
               WHERE sal.partnership_id = sap.id AND sal.status = 'ACTIVE'
             ) as active_listings_count,
             (
               SELECT COALESCE(SUM(o.price_core), 0)
               FROM seller_orders o
               WHERE o.supplier_seller_id = sap.supplier_seller_id
                 AND o.seller_id = sap.reseller_seller_id
                 AND o.is_affiliate_order = 1
                 AND o.deleted_at IS NULL
                 AND o.status = 'COMPLETED'
             ) as total_revenue_core,
             (
               SELECT COUNT(*)
               FROM seller_orders o
               WHERE o.supplier_seller_id = sap.supplier_seller_id
                 AND o.seller_id = sap.reseller_seller_id
                 AND o.is_affiliate_order = 1
                 AND o.deleted_at IS NULL
             ) as total_orders_count
      FROM seller_affiliate_partnerships sap
      JOIN sellers s_res ON sap.reseller_seller_id = s_res.id
      WHERE sap.supplier_seller_id = ?
      ORDER BY sap.created_at DESC
    `;

    const result = await env.DB.prepare(query).bind(supplier.id).all();
    const partners = result.results || [];

    return new Response(JSON.stringify({
      success: true,
      supplier_id: supplier.id,
      supplier_name: supplier.name,
      partners
    }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to fetch partner list.' }), { status: 500, headers: CORS_HEADERS });
  }
}
