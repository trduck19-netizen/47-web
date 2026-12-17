import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { submitSellerRiskAppeal, ScamRiskConfigError } from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can submit an appeal.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const res = await submitSellerRiskAppeal({
      db: env.DB,
      sellerId: storeAuth.seller.id,
      actorId: storeAuth.seller.owner_member_id || null,
      actorName: storeAuth.seller.name || 'Seller',
      reason: String(body?.reason || ''),
      evidenceUrl: body?.evidence_url ? String(body.evidence_url) : null,
    });

    return new Response(
      JSON.stringify({
        success: true,
        ...res,
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof ScamRiskConfigError) {
      return new Response(
        JSON.stringify({
          success: false,
          error: err.message,
          code: err.code,
          ...(err.meta || {}),
        }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to submit store risk appeal.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
