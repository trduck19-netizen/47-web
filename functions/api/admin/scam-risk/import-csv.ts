import { verifyAdminAuth } from '../../../services/mission_service';
import { importScamCsvBatch, isPepperSaltConfigured, ScamRiskConfigError } from '../../../services/scam_risk_service';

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
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    let csvText = '';
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      const textField = form.get('csv_text');
      if (file && typeof (file as any).text === 'function') {
        csvText = await (file as any).text();
      } else if (typeof textField === 'string') {
        csvText = textField;
      }
    } else if (contentType.includes('text/csv') || contentType.includes('text/plain')) {
      csvText = await request.text();
    } else {
      const body = (await request.json().catch(() => ({}))) as any;
      csvText = String(body?.csv_text || body?.csv || '');
    }

    const summary = await importScamCsvBatch({
      db: env.DB,
      env,
      csvText,
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
    });

    return new Response(
      JSON.stringify({
        success: true,
        pepper_salt_configured: isPepperSaltConfigured(env),
        ...summary,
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
      JSON.stringify({ success: false, error: err?.message || 'Lỗi import CSV dữ liệu cảnh báo lừa đảo.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
