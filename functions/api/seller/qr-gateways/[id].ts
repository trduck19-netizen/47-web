/**
 * Seller Universal QR Gateway Item API — PUT / POST / DELETE /api/seller/qr-gateways/:id (Phase 8.3)
 * - Only allows the Store Owner interactive web session (blocks wcg_sk_* -> 403 INTERACTIVE_SESSION_REQUIRED).
 * - Blocks editing/deletion when admin_locked = 1.
 * - Supports POST action='approve-intent' | 'reject-intent' for MANUAL_REVIEW / LATE_PAID_REVIEW / UNDERPAID.
 */
import { SellerGatewayConfigError } from '../../../services/seller_gateway_shared';
import {
  type SellerQrGatewayRow,
  type SellerQrPaymentIntentRow,
  invalidateSellerUniversalQrCache,
  prepareSellerQrGatewayWrite,
  serializeSellerQrGatewayPublic,
  settleUniversalQrIntentAtomic,
} from '../../../services/seller_universal_qr_service';
import { invalidateSellerPaymentCountryCache } from '../../../services/payment_country_service';
import { insertSecurityAuditLog, verifyStoreApiAccess } from '../../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PUT, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

async function requireInteractiveOwner(request: Request, env: Env) {
  const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!auth.authorized || !auth.seller) {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Please sign in via the Store Owner web session.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      ),
    };
  }
  if (auth.authType !== 'MEMBER_SESSION') {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'INTERACTIVE_SESSION_REQUIRED: Only the Store Owner interactive web session can manage Universal QR gateways.',
        }),
        { status: 403, headers: CORS_HEADERS }
      ),
    };
  }
  return { ok: true as const, auth, seller: auth.seller };
}

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const check = await requireInteractiveOwner(request, env);
    if (!check.ok) return check.response;

    const gwId = String(params.id || '').trim();
    const sellerId = check.seller.id;
    const existing = await env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE id = ? AND seller_id = ? LIMIT 1')
      .bind(gwId, sellerId)
      .first<SellerQrGatewayRow>();

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, error: 'QR payment gateway not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }
    if (Number(existing.admin_locked || 0) === 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'GATEWAY_ADMIN_LOCKED',
          error: `Payment gateway has been locked by Platform Admin (${existing.admin_lock_reason || 'Contact Support'}).`,
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object') {
      return new Response(JSON.stringify({ success: false, error: 'Invalid payload.' }), { status: 400, headers: CORS_HEADERS });
    }

    const existingPub = (() => {
      try { return JSON.parse(existing.public_account_json || '{}'); } catch { return {}; }
    })();

    const prepared = await prepareSellerQrGatewayWrite({
      provider_code: existing.provider_code,
      preset_code: existing.preset_code,
      display_label: body.display_label ?? existing.display_label,
      settlement_currency: body.settlement_currency ?? existing.settlement_currency,
      match_mode: body.match_mode ?? existing.match_mode,
      public_account: body.public_account ?? existingPub,
      credentials: body.credentials,
      existing_credentials_encrypted: existing.credentials_encrypted,
      existing_webhook_secret_hash: existing.webhook_secret_hash,
      is_enabled: body.is_enabled ?? existing.is_enabled,
      priority_order: body.priority_order ?? existing.priority_order,
      secretKeyStr: env.MARKETPLACE_CODE_KEY,
    });

    const nowIso = new Date().toISOString();
    await env.DB.prepare(`
      UPDATE seller_qr_gateways
      SET display_label = ?, settlement_currency = ?, match_mode = ?,
          public_account_json = ?, credentials_encrypted = ?, webhook_secret_hash = ?,
          is_enabled = ?, priority_order = ?, updated_at = ?
      WHERE id = ? AND seller_id = ?
    `)
      .bind(
        prepared.display_label,
        prepared.settlement_currency,
        prepared.match_mode,
        prepared.public_account_json,
        prepared.credentials_encrypted,
        prepared.webhook_secret_hash,
        prepared.is_enabled,
        prepared.priority_order,
        nowIso,
        gwId,
        sellerId
      )
      .run();

    invalidateSellerUniversalQrCache(sellerId);
    await invalidateSellerPaymentCountryCache(context, request, env, check.seller.slug);
    await insertSecurityAuditLog(env.DB, {
      actorName: check.seller.slug || sellerId,
      action: 'SELLER_QR_GATEWAY_UPDATED',
      targetId: gwId,
      severity: 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || null,
      details: { sellerId, is_enabled: prepared.is_enabled, currency: prepared.settlement_currency, match_mode: prepared.match_mode },
    });

    const updated = await env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE id = ? LIMIT 1')
      .bind(gwId)
      .first<SellerQrGatewayRow>();
    return new Response(
      JSON.stringify({
        success: true,
        message: 'QR payment gateway updated.',
        gateway: updated ? serializeSellerQrGatewayPublic(updated, new URL(request.url).origin) : null,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 400, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to update QR gateway.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const check = await requireInteractiveOwner(request, env);
    if (!check.ok) return check.response;

    const gwId = String(params.id || '').trim();
    const sellerId = check.seller.id;
    const existing = await env.DB.prepare('SELECT * FROM seller_qr_gateways WHERE id = ? AND seller_id = ? LIMIT 1')
      .bind(gwId, sellerId)
      .first<SellerQrGatewayRow>();

    if (!existing) {
      return new Response(JSON.stringify({ success: false, error: 'QR payment gateway not found.' }), { status: 404, headers: CORS_HEADERS });
    }
    if (Number(existing.admin_locked || 0) === 1) {
      return new Response(
        JSON.stringify({ success: false, code: 'GATEWAY_ADMIN_LOCKED', error: 'Cannot delete a gateway locked by Platform Admin.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    await env.DB.prepare('DELETE FROM seller_qr_gateways WHERE id = ? AND seller_id = ?').bind(gwId, sellerId).run();
    invalidateSellerUniversalQrCache(sellerId);
    await invalidateSellerPaymentCountryCache(context, request, env, check.seller.slug);
    await insertSecurityAuditLog(env.DB, {
      actorName: check.seller.slug || sellerId,
      action: 'SELLER_QR_GATEWAY_DELETED',
      targetId: gwId,
      severity: 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || null,
      details: { sellerId, provider_code: existing.provider_code, preset_code: existing.preset_code },
    });

    return new Response(JSON.stringify({ success: true, message: 'QR payment gateway deleted.' }), { status: 200, headers: CORS_HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to delete QR gateway.' }), { status: 500, headers: CORS_HEADERS });
  }
};

// POST /api/seller/qr-gateways/:id — approve/reject MANUAL_REVIEW / LATE_PAID_REVIEW intent
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const check = await requireInteractiveOwner(request, env);
    if (!check.ok) return check.response;

    const gwId = String(params.id || '').trim();
    const sellerId = check.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const action = String(body.action || '').trim();
    const intentId = String(body.intent_id || '').trim();

    if ((action !== 'approve-intent' && action !== 'reject-intent') || !intentId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Requires action (approve-intent | reject-intent) and intent_id.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const intent = await env.DB.prepare(
      'SELECT * FROM seller_qr_payment_intents WHERE id = ? AND gateway_id = ? AND seller_id = ? LIMIT 1'
    )
      .bind(intentId, gwId, sellerId)
      .first<SellerQrPaymentIntentRow>();

    if (!intent) {
      return new Response(JSON.stringify({ success: false, error: 'QR payment intent not found.' }), { status: 404, headers: CORS_HEADERS });
    }

    if (action === 'reject-intent') {
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        "UPDATE seller_qr_payment_intents SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND status IN ('MANUAL_REVIEW', 'UNDERPAID', 'LATE_PAID_REVIEW', 'PENDING')"
      )
        .bind(nowIso, intent.id)
        .run();
      await insertSecurityAuditLog(env.DB, {
        actorName: check.seller.slug || sellerId,
        action: 'SELLER_QR_INTENT_REJECTED',
        targetId: intent.id,
        severity: 'INFO',
        details: { sellerId, parent_order_id: intent.parent_order_id, reason: String(body.reason || '') },
      });
      return new Response(JSON.stringify({ success: true, status: 'CANCELLED', message: 'QR payment intent rejected.' }), { status: 200, headers: CORS_HEADERS });
    }

    // approve-intent: settle atomically
    if (!['MANUAL_REVIEW', 'PENDING', 'LATE_PAID_REVIEW', 'UNDERPAID'].includes(intent.status)) {
      return new Response(
        JSON.stringify({ success: false, error: `Cannot approve intent currently in status ${intent.status}.` }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    // Promote LATE_PAID_REVIEW / UNDERPAID to MANUAL_REVIEW with strict CAS guard before PAID transition
    const wasLatePaidReview = intent.status === 'LATE_PAID_REVIEW';
    if (intent.status === 'LATE_PAID_REVIEW' || intent.status === 'UNDERPAID') {
      const promoteRes: any = await env.DB.prepare(
        "UPDATE seller_qr_payment_intents SET status = 'MANUAL_REVIEW', updated_at = ? WHERE id = ? AND status IN ('LATE_PAID_REVIEW', 'UNDERPAID')"
      )
        .bind(new Date().toISOString(), intent.id)
        .run();
      if (Number(promoteRes?.meta?.changes ?? promoteRes?.changes ?? 0) !== 1) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'INTENT_CONCURRENT_MODIFIED',
            error: 'QR payment intent was processed concurrently by another request.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      intent.status = 'MANUAL_REVIEW';
    }

    const settleRes = await settleUniversalQrIntentAtomic({
      db: env.DB,
      env,
      intent,
      paidMinorAmount: intent.paid_minor_amount > 0 ? intent.paid_minor_amount : intent.payable_minor_amount,
      gatewayTransId: intent.buyer_proof_ref || `manual_${intent.id}`,
      actorTag: `seller_manual_qr:${sellerId}`,
      allowExpiredRecovery: wasLatePaidReview,
      ctx: context as any,
    });

    if (!settleRes.settled || Number(settleRes.outcome?.settledCount || 0) === 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'NO_SETTLEABLE_ORDERS',
          settled: false,
          settled_count: 0,
          error: 'No valid order remaining to fulfill (already settled, cancelled, or unrecoverable).',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    await insertSecurityAuditLog(env.DB, {
      actorName: check.seller.slug || sellerId,
      action: 'SELLER_QR_INTENT_MANUAL_APPROVED',
      targetId: intent.id,
      severity: 'INFO',
      details: { sellerId, parent_order_id: intent.parent_order_id, settledCount: settleRes.outcome?.settledCount || 0 },
    });

    return new Response(
      JSON.stringify({
        success: true,
        status: 'PAID',
        settled: settleRes.settled,
        settled_count: settleRes.outcome?.settledCount || 0,
        message: 'Payment receipt confirmed and order fulfilled successfully.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || 'Failed to approve QR payment intent.' }), { status: 500, headers: CORS_HEADERS });
  }
};
