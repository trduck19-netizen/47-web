import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import {
  confirmAffiliateSettlementPaid,
  disputeOrVoidAffiliateSettlement,
  listSellerAffiliateSettlements,
  markAffiliateSettlementPaid,
} from '../../../services/seller_affiliate_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, X-Api-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Dispatcher cho /api/seller/affiliate/settlements/*
 * - GET  /api/seller/affiliate/settlements
 * - POST /api/seller/affiliate/settlements/:id/mark-paid
 * - POST /api/seller/affiliate/settlements/:id/confirm
 * - POST /api/seller/affiliate/settlements/:id/dispute
 */
export async function handleSellerAffiliateSettlementsRequest(
  context: { request: Request; env: Env },
  subPathSegments: string[] = []
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return onRequestOptions(context as any);

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const auth = await verifyStoreApiAccess(request, env as any, {
      requiredRole: method === 'GET' ? 'ANY' : 'OWNER',
    });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || 'Valid sign-in or store permissions required.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const mySellerId = auth.seller.id;
    const seg0 = String(subPathSegments[0] || '').trim();
    const seg1 = String(subPathSegments[1] || '').trim().toLowerCase();

    // 1. GET /api/seller/affiliate/settlements
    if (method === 'GET' && !seg0) {
      const url = new URL(request.url);
      const roleParam = (url.searchParams.get('role') || 'all').trim().toLowerCase();
      const role: 'all' | 'debtor' | 'creditor' =
        roleParam === 'debtor' ? 'debtor' : roleParam === 'creditor' ? 'creditor' : 'all';
      const rawStatus = (url.searchParams.get('status') || '').trim().toUpperCase();
      const status = rawStatus && rawStatus !== 'ALL' ? rawStatus : undefined;
      const partnershipId = (url.searchParams.get('partnership_id') || '').trim() || undefined;
      const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
      const offset = Math.max(0, parseInt(url.searchParams.get('offset') || '0', 10) || 0);

      const data = await listSellerAffiliateSettlements(env.DB, {
        sellerId: mySellerId,
        role,
        status,
        partnershipId,
        limit,
        offset,
      });

      return new Response(
        JSON.stringify({
          success: true,
          my_seller_id: mySellerId,
          items: data.items || [],
          summary: data.summary || {
            total_owed_to_me_vnd: 0,
            total_i_owe_vnd: 0,
            pending_confirm_count: 0,
            confirmed_total_vnd: 0,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. POST /api/seller/affiliate/settlements/:id/mark-paid
    if (method === 'POST' && seg0 && seg1 === 'mark-paid') {
      const body = (await request.json().catch(() => ({}))) as any;
      const paymentReference = String(body.payment_reference ?? body.paymentReference ?? '').trim();
      const paymentNote = typeof (body.payment_note ?? body.paymentNote) === 'string'
        ? String(body.payment_note ?? body.paymentNote).trim()
        : undefined;

      const result: any = await markAffiliateSettlementPaid(env.DB, {
        settlementId: seg0,
        actorSellerId: mySellerId,
        paymentReference,
        paymentNote,
      });

      const httpStatus = Number(result?.status || (result?.ok ? 200 : 400));
      return new Response(
        JSON.stringify({
          success: Boolean(result?.ok ?? result?.success),
          ...result,
        }),
        { status: httpStatus, headers: CORS_HEADERS }
      );
    }

    // 3. POST /api/seller/affiliate/settlements/:id/confirm
    if (method === 'POST' && seg0 && seg1 === 'confirm') {
      const body = (await request.json().catch(() => ({}))) as any;
      const note = typeof body.note === 'string' ? body.note.trim() : undefined;

      const result: any = await confirmAffiliateSettlementPaid(env.DB, {
        settlementId: seg0,
        actorSellerId: mySellerId,
        note,
      });

      const httpStatus = Number(result?.status || (result?.ok ? 200 : 400));
      return new Response(
        JSON.stringify({
          success: Boolean(result?.ok ?? result?.success),
          ...result,
        }),
        { status: httpStatus, headers: CORS_HEADERS }
      );
    }

    // 4. POST /api/seller/affiliate/settlements/:id/dispute
    if (method === 'POST' && seg0 && seg1 === 'dispute') {
      const body = (await request.json().catch(() => ({}))) as any;
      const reason = String(body.reason || '').trim();

      const result: any = await disputeOrVoidAffiliateSettlement(env.DB, {
        settlementId: seg0,
        action: 'DISPUTE',
        actorId: mySellerId,
        isAdmin: false,
        reason,
      });

      const httpStatus = Number(result?.status || (result?.ok ? 200 : 400));
      return new Response(
        JSON.stringify({
          success: Boolean(result?.ok ?? result?.success),
          ...result,
        }),
        { status: httpStatus, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: 'Inter-shop debt settlement route does not exist.' }),
      { status: 404, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to process inter-shop debt settlement.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) =>
  handleSellerAffiliateSettlementsRequest(context as any, []);

export const onRequestPost: PagesFunction<Env> = async (context) =>
  handleSellerAffiliateSettlementsRequest(context as any, []);
