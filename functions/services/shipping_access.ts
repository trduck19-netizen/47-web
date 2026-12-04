import { Env, verifyAdminAuth } from './mission_service';
import { authenticateCaller } from './auth_service';

export async function shippingAccess(request: Request, env: Env) {
  const admin = await verifyAdminAuth(request, env, 'SHIPPING_FULL');
  if (admin.authorized) return { manager: true, memberId: '' };
  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return { manager: false, memberId: '' };
  const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
  const memberId = auth.authenticated && auth.member?.status !== 'BANNED' && auth.authType !== 'USER_AI_KEY'
    ? String(auth.member?.id || '') : '';
  return { manager: false, memberId };
}

// Both order tables are used by checkout. Compare the authenticated member to
// the original buyer or the seller's owner, never to a supplied email/address.
export function ownedShipmentOrders(sellerOnly = false): string {
  const buyer = sellerOnly ? '' : ' OR COALESCE(o.member_id, o.user_id) = ?1';
  const childBuyer = sellerOnly ? '' : ' OR o.buyer_member_id = ?1';
  return `SELECT o.id FROM orders o LEFT JOIN sellers s ON s.id = o.seller_id
    WHERE s.owner_member_id = ?1${buyer}
    UNION SELECT o.id FROM seller_orders o LEFT JOIN sellers s ON s.id = o.seller_id
    WHERE s.owner_member_id = ?1${childBuyer}
    UNION SELECT o.order_code FROM seller_orders o LEFT JOIN sellers s ON s.id = o.seller_id
    WHERE s.owner_member_id = ?1${childBuyer}`;
}

export function shippingDenied() {
  return Response.json({ success: false, code: 'SHIPPING_ACCESS_DENIED' }, {
    status: 403, headers: { 'Cache-Control': 'private, no-store' },
  });
}

// Existing installations have two shipping schemas. Expose one set of aliases to callers.
export async function shipmentLayout(db: D1Database) {
  const columns = await db.prepare('PRAGMA table_info(shipping_orders)').all<{ name: string }>();
  const modern = columns.results?.some(c => c.name === 'current_status');
  const status = modern ? 'current_status' : 'shipping_status';
  const timeline = modern ? 'timeline_json' : 'status_timeline_json';
  const fields = modern
    ? 'carrier, customer_name, customer_phone, destination_address, package_weight_grams'
    : 'carrier_code AS carrier, recipient_name AS customer_name, recipient_phone AS customer_phone, recipient_address AS destination_address, weight_grams AS package_weight_grams';
  const source = `(SELECT id, order_id, tracking_code, shipping_fee, created_at, updated_at,
    ${fields}, UPPER(${status}) AS current_status, ${timeline} AS timeline_json FROM shipping_orders)`;
  return { source, status, timeline };
}
