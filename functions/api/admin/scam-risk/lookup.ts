import { verifyAdminAuth } from '../../../services/mission_service';
import { isPepperSaltConfigured, lookupIdentifierRisk, ScamRiskConfigError } from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const idType = String(body?.id_type || '').trim();
    const rawValue = String(body?.raw_value || '').trim();
    const bankName = body?.bank_name !== undefined ? String(body.bank_name || '').trim() : null;

    if (!idType || !rawValue) {
      return new Response(
        JSON.stringify({ success: false, error: 'Missing id_type or raw_value for lookup.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const result = await lookupIdentifierRisk({
      db: env.DB,
      env,
      idType,
      rawValue,
      bankName,
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
    });

    return new Response(
      JSON.stringify({
        success: true,
        pepper_salt_configured: isPepperSaltConfigured(env),
        result,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof ScamRiskConfigError) {
      return new Response(
        JSON.stringify({ success: false, error: err.message, code: err.code }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to look up risk identifier.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
