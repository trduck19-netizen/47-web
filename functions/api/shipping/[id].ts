import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth, verifyMemberAuth } from '../../services/mission_service';
import { verifyStoreApiAccess } from '../../services/store_api_service';
import {
  checkOrderAccess,
  MONOTONIC_SHIPPING_RANK,
  resolveOrderForShipping,
  SHIP_CREATE_OP_PREFIX,
  ShipmentCallerIdentity,
} from '../../services/order_shipping_service';
import { secureRandomFloat } from '../../services/secure_random';

async function resolveLegacyShippingCaller(request: Request, env: Env): Promise<ShipmentCallerIdentity> {
  const ipAddress = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '';
  const adminOrders = await verifyAdminAuth(request, env as any, 'ORDERS_FULL').catch(() => ({ authorized: false } as any));
  if (adminOrders?.authorized) {
    return { isAdmin: true, adminName: adminOrders.adminName || 'Admin', memberId: adminOrders.member?.id, ipAddress };
  }
  const adminShip = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL').catch(() => ({ authorized: false } as any));
  if (adminShip?.authorized) {
    return { isAdmin: true, adminName: adminShip.adminName || 'Admin', memberId: adminShip.member?.id, ipAddress };
  }
  const aiShip = await verifyAiKeyAuth(request, env.DB, env, 'SHIPPING_FULL').catch(() => ({ authorized: false } as any));
  if (aiShip?.authorized) {
    return { isAdmin: true, adminName: 'AI_SHIPPING_KEY', ipAddress };
  }
  const memberCheck = await verifyMemberAuth(request, env as any).catch(() => ({ authorized: false } as any));
  let sellerId: string | undefined;
  if (request.headers.get('X-Store-Key') || memberCheck?.authorized) {
    const storeCheck = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' }).catch(() => ({ authorized: false } as any));
    if (storeCheck?.authorized && storeCheck?.seller?.id) {
      sellerId = String(storeCheck.seller.id);
    }
  }
  return {
    isAdmin: false,
    memberId: memberCheck?.authorized && memberCheck?.member?.id ? String(memberCheck.member.id) : undefined,
    sellerId,
    ipAddress,
  };
}

function isTestArtifactIdentifier(value: string): boolean {
  const clean = String(value || '').trim();
  return /^(__TEST_VERIFY__|test_verify_)/i.test(clean) || clean.includes('__TEST_VERIFY__');
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/shipping/:id
 * Authenticated lookup by shipping ID, tracking_code, or order_id (Buyer owner, Seller owner, or Admin only).
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const idOrTracking = decodeURIComponent(String(params.id || '')).trim();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const caller = await resolveLegacyShippingCaller(request, env);
    if (!caller.isAdmin && !caller.memberId && !caller.sellerId) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'SHIPMENT_UNAUTHORIZED',
          message: 'Please sign in or provide a valid auth key to track this shipment.',
          message_en: 'Authentication is required to inspect shipment details.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const order = await env.DB.prepare(`
      SELECT * FROM shipping_orders
      WHERE id = ? OR tracking_code = ? OR order_id = ?
      ORDER BY
        CASE WHEN id = ? OR tracking_code = ? THEN 0 ELSE 1 END ASC,
        CASE WHEN UPPER(COALESCE(current_status, '')) = 'CANCELLED' THEN 1 ELSE 0 END ASC,
        updated_at DESC,
        rowid DESC
      LIMIT 1
    `).bind(idOrTracking, idOrTracking, idOrTracking, idOrTracking, idOrTracking).first<any>();

    if (!order) {
      return new Response(
        JSON.stringify({ success: false, error_code: 'SHIPMENT_NOT_FOUND', message: 'Shipment not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (!caller.isAdmin) {
      const parentCtx = await resolveOrderForShipping(env.DB, String(order.order_id || idOrTracking));
      if (!parentCtx) {
        return new Response(
          JSON.stringify({
            success: false,
            error_code: 'SHIPMENT_FORBIDDEN',
            message: 'You do not have permission to access this shipment.',
            message_en: 'You do not have permission to access this shipment.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
      const accessErr = checkOrderAccess(parentCtx, caller);
      if (accessErr) {
        return new Response(JSON.stringify(accessErr.body), { status: accessErr.httpStatus, headers: CORS_HEADERS });
      }
    }

    let timeline = [];
    try { timeline = JSON.parse(order.timeline_json || '[]'); } catch {}

    return new Response(
      JSON.stringify({
        success: true,
        data: {
          ...order,
          timeline,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error looking up shipment.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * DELETE /api/shipping/:id
 * Admin-only cleanup restricted strictly to Rule 7 test artifacts (`__TEST_VERIFY__` / `test_verify_`).
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const idOrTracking = decodeURIComponent(String(params.id || '')).trim();

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    let adminCheck = await verifyAdminAuth(request, env as any, 'SHIPPING_FULL');
    if (!adminCheck.authorized) {
      adminCheck = await verifyAdminAuth(request, env as any, 'ORDERS_FULL');
    }
    let isAuthorized = adminCheck.authorized;
    if (!isAuthorized) {
      const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'SHIPPING_FULL');
      if (aiCheck.authorized) isAuthorized = true;
    }
    if (!isAuthorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'ADMIN_UNAUTHORIZED',
          message: 'Administrator permission is required to delete test shipments.',
        }),
        { status: adminCheck.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const existing = await env.DB.prepare(
      'SELECT id, order_id, tracking_code FROM shipping_orders WHERE id = ? OR tracking_code = ? LIMIT 1'
    )
      .bind(idOrTracking, idOrTracking)
      .first<any>();

    const isAllowedTestDelete =
      isTestArtifactIdentifier(idOrTracking) ||
      (existing &&
        (isTestArtifactIdentifier(String(existing.id || '')) ||
          isTestArtifactIdentifier(String(existing.order_id || '')) ||
          isTestArtifactIdentifier(String(existing.tracking_code || ''))));

    if (!isAllowedTestDelete) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'PRODUCTION_SHIPMENT_DELETE_FORBIDDEN',
          message: 'Permanently deleting real shipments is prohibited; only test records prefixed with __TEST_VERIFY__ / test_verify_ may be removed.',
          message_en: 'Permanent deletion of production shipping records is forbidden; only __TEST_VERIFY__ / test_verify_ test artifacts may be deleted.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare('DELETE FROM shipping_orders WHERE id = ? OR tracking_code = ?').bind(idOrTracking, idOrTracking).run();
    await env.DB.prepare(
      `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at)
       VALUES (?, ?, ?, 'ADMIN_DELETE_TEST_SHIPMENT', ?, '', ?, 'INFO', ?, ?)`
    )
      .bind(
        `sec_delship_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`,
        (adminCheck as any).adminName || 'Admin',
        (adminCheck as any).member?.email || '',
        idOrTracking,
        request.headers.get('CF-Connecting-IP') || '',
        JSON.stringify({ idOrTracking, deletedRowId: existing?.id || null }),
        nowIso
      )
      .run()
      .catch(() => {});

    return new Response(
      JSON.stringify({ success: true, message: 'Test shipment deleted successfully.' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error deleting shipment.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PATCH /api/shipping/:id
 * Update shipment status and append delivery timeline step
 */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const idOrTracking = params.id as string;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminShip = await verifyAdminAuth(request, env, 'SHIPPING_FULL');
    let isAuthorized = adminShip.authorized;
    let sawForbidden = adminShip.statusCode === 403;
    if (!isAuthorized) {
      const adminOrders = await verifyAdminAuth(request, env, 'ORDERS_FULL');
      if (adminOrders.authorized) isAuthorized = true;
      else if (adminOrders.statusCode === 403) sawForbidden = true;
    }
    if (!isAuthorized) {
      const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'SHIPPING_FULL');
      if (aiCheck.authorized) isAuthorized = true;
    }

    if (!isAuthorized) {
      const status = sawForbidden ? 403 : 401;
      return new Response(
        JSON.stringify({
          success: false,
          error_code: status === 401 ? 'SHIPMENT_UNAUTHORIZED' : 'SHIPPING_FORBIDDEN',
          message:
            status === 401
              ? 'Please sign in as an administrator to update shipments.'
              : 'Access denied (SHIPPING_FULL or ORDERS_FULL permission required).',
        }),
        { status, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { status, title, description, location } = body;

    const existing = await env.DB.prepare(`
      SELECT * FROM shipping_orders
      WHERE id = ? OR tracking_code = ?
      ORDER BY updated_at DESC
      LIMIT 1
    `).bind(idOrTracking, idOrTracking).first<any>();

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: 'Shipment not found for update.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const existingStatusUpper = String(existing.current_status || '').toUpperCase();
    const newStatus = status ? String(status).toUpperCase().trim() : (existingStatusUpper || 'CREATED');
    const curRank = MONOTONIC_SHIPPING_RANK[existingStatusUpper] ?? 0;
    const nextRank = MONOTONIC_SHIPPING_RANK[newStatus];
    if (status && nextRank === undefined) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'INVALID_SHIPPING_STATUS',
          message: `Invalid shipment status "${newStatus}".`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (
      (existingStatusUpper === 'CANCELLED' && newStatus !== 'CANCELLED') ||
      (existingStatusUpper === 'RETURNED' && newStatus !== 'RETURNED') ||
      (nextRank !== undefined && curRank > nextRank && curRank >= MONOTONIC_SHIPPING_RANK.SHIPPING)
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK',
          rollback_confirmed: true,
          message: `Cannot roll back shipment status from ${existing.current_status} to ${newStatus}.`,
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const parentOrderCtx = existing.order_id
      ? await resolveOrderForShipping(env.DB, String(existing.order_id)).catch(() => null)
      : null;
    if (parentOrderCtx && parentOrderCtx.normalizedStatus === 'REFUNDED') {
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'ORDER_ALREADY_REFUNDED',
          rollback_confirmed: true,
          message: 'Cannot update shipment for an already REFUNDED order.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let timeline: any[] = [];
    try { timeline = JSON.parse(existing.timeline_json || '[]'); } catch {}

    const nowIso = new Date().toISOString();

    if (title || description) {
      // Mark previous timeline steps as completed
      timeline = timeline.map((step) => ({ ...step, current: false, completed: true }));
      timeline.push({
        title: title || `Status update: ${newStatus}`,
        description: description || '',
        location: location || '',
        timestamp: nowIso,
        completed: newStatus === 'DELIVERED',
        current: newStatus !== 'DELIVERED',
      });
    }

    const prevUpdatedAt = String(existing.updated_at ?? '');
    const patchStmts: D1PreparedStatement[] = [
      env.DB.prepare(
        `SELECT CASE
           WHEN EXISTS (SELECT 1 FROM shipping_orders WHERE id = ? AND COALESCE(updated_at, '') = ?)
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      ).bind(existing.id, prevUpdatedAt),
      env.DB.prepare(`
        UPDATE shipping_orders
        SET current_status = ?, timeline_json = ?, updated_at = ?
        WHERE id = ? AND COALESCE(updated_at, '') = ?
      `).bind(newStatus, JSON.stringify(timeline), nowIso, existing.id, prevUpdatedAt),
    ];

    // Atomically sync inside a single db.batch() to orders, seller_orders, and system_settings lease (DELIVERED / CANCELLED / RETURNED)
    if (newStatus === 'DELIVERED') {
      patchStmts.push(
        env.DB.prepare(`
          UPDATE orders
          SET shipping_status = 'DELIVERED',
              status = CASE WHEN COALESCE(UPPER(status), '') IN ('COMPLETED', 'REFUNDED', 'DISPUTED', 'REPORTED') THEN status ELSE 'DELIVERED' END,
              updated_at = ?
          WHERE (id = ? OR order_code = ?)
            AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
            AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'RETURNED', 'DISPUTED', 'REPORTED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'PENDING', 'PENDING_PAYMENT', 'FAILED')
            AND (COALESCE(UPPER(payment_status), '') = 'PAID' OR COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING', 'SHIPPING', 'HOLDING', 'DELIVERED', 'COMPLETED'))
        `).bind(nowIso, existing.order_id, existing.order_id, existing.tracking_code || ''),
        env.DB.prepare(`
          UPDATE seller_orders
          SET status = 'DELIVERED', updated_at = ?
          WHERE product_type = 'physical'
            AND status IN ('PAID', 'PROCESSING', 'SHIPPING')
            AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
            AND (id = ? OR order_code = ? OR tracking_code = ?)
        `).bind(nowIso, existing.tracking_code || '', existing.order_id, existing.order_id, existing.tracking_code || '')
      );
    } else if (newStatus === 'CANCELLED') {
      const orderMatchKey = String(existing.order_id || '').trim();
      const waybillTrack = String(existing.tracking_code || '').trim();
      if (waybillTrack) {
        patchStmts.push(
          env.DB.prepare(`
            DELETE FROM system_settings
            WHERE (
              key = ?
              OR key IN (
                SELECT ? || id FROM seller_orders
                WHERE tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?))
                UNION
                SELECT ? || id FROM orders
                WHERE tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?))
              )
            )
            AND json_extract(value, '$.tracking_code') = ?
            AND COALESCE(UPPER(json_extract(value, '$.state')), '') NOT IN ('IN_FLIGHT', 'TIMEOUT_UNVERIFIED')
          `).bind(
            `${SHIP_CREATE_OP_PREFIX}${orderMatchKey}`,
            SHIP_CREATE_OP_PREFIX,
            waybillTrack,
            orderMatchKey,
            orderMatchKey,
            orderMatchKey,
            SHIP_CREATE_OP_PREFIX,
            waybillTrack,
            orderMatchKey,
            orderMatchKey,
            orderMatchKey,
            waybillTrack
          )
        );
      }
      patchStmts.push(
        env.DB.prepare(`
          UPDATE orders
          SET shipping_status = 'CANCELLED',
              tracking_code = CASE WHEN tracking_code = ? THEN NULL ELSE tracking_code END,
              status = CASE
                WHEN COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING', 'SHIPPING') THEN 'PROCESSING'
                ELSE status
              END,
              updated_at = ?
          WHERE (id = ? OR order_code = ?)
            AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
            AND COALESCE(UPPER(shipping_status), '') != 'DELIVERED'
            AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'RETURNED', 'COMPLETED', 'DELIVERED', 'DISPUTED', 'REPORTED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'PENDING', 'PENDING_PAYMENT', 'FAILED')
        `).bind(waybillTrack, nowIso, existing.order_id, existing.order_id, waybillTrack),
        env.DB.prepare(`
          UPDATE seller_orders
          SET status = CASE
                WHEN status = 'SHIPPING' THEN 'PROCESSING'
                ELSE status
              END,
              tracking_code = CASE WHEN tracking_code = ? THEN NULL ELSE tracking_code END,
              updated_at = ?
          WHERE product_type = 'physical'
            AND status IN ('PAID', 'PROCESSING', 'SHIPPING')
            AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
            AND (tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?)))
        `).bind(waybillTrack, nowIso, waybillTrack, waybillTrack, orderMatchKey, orderMatchKey, orderMatchKey)
      );
    } else if (newStatus === 'RETURNED') {
      const orderMatchKey = String(existing.order_id || '').trim();
      const waybillTrack = String(existing.tracking_code || '').trim();
      patchStmts.push(
        env.DB.prepare(`
          UPDATE orders
          SET shipping_status = 'RETURNED',
              status = CASE
                WHEN COALESCE(UPPER(status), '') IN ('PAID', 'PROCESSING', 'SHIPPING') THEN 'RETURNED'
                ELSE status
              END,
              escrow_status = CASE
                WHEN UPPER(COALESCE(escrow_status, '')) IN ('HOLDING', 'HELD') THEN 'DISPUTED'
                ELSE escrow_status
              END,
              hold_until = NULL,
              updated_at = ?
          WHERE (id = ? OR order_code = ?)
            AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
            AND COALESCE(UPPER(shipping_status), '') != 'DELIVERED'
            AND COALESCE(UPPER(status), '') NOT IN ('REFUNDED', 'COMPLETED', 'DELIVERED', 'DISPUTED', 'REPORTED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'PENDING', 'PENDING_PAYMENT', 'FAILED')
        `).bind(nowIso, existing.order_id, existing.order_id, waybillTrack),
        env.DB.prepare(`
          UPDATE seller_orders
          SET status = 'RETURNED',
              hold_until = NULL,
              updated_at = ?
          WHERE product_type = 'physical'
            AND status IN ('PAID', 'PROCESSING', 'SHIPPING')
            AND (tracking_code IS NULL OR tracking_code = '' OR tracking_code = ?)
            AND (tracking_code = ? OR (? != '' AND (id = ? OR order_code = ?)))
        `).bind(nowIso, waybillTrack, waybillTrack, orderMatchKey, orderMatchKey, orderMatchKey)
      );
    }

    try {
      await env.DB.batch(patchStmts);
    } catch (batchErr: any) {
      const msg = String(batchErr?.message || batchErr || '');
      if (/malformed JSON/i.test(msg)) {
        return new Response(
          JSON.stringify({
            success: false,
            error_code: 'SHIPPING_STATE_ADVANCED_BY_WEBHOOK',
            rollback_confirmed: true,
            message: 'Shipment was updated concurrently from another source; transaction rolled back safely.',
            message_en: 'Shipment was concurrently updated by another source; update safely rolled back.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          error_code: 'SHIPPING_PATCH_ATOMIC_FAILED',
          rollback_confirmed: true,
          message: msg || 'Error during atomic shipment status sync.',
        }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Shipment timeline updated successfully!',
        data: { id: existing.id, current_status: newStatus, timeline },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error updating shipment.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
