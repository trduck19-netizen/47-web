import { verifyAdminAuth } from '../../../services/mission_service';
import { expireScamIdentifierReport, ScamRiskConfigError } from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  ADMIN_SYNC_SECRET?: string;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-admin-sync-key',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-cache, no-store, must-revalidate',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/admin/scam-risk/expire-identifier (P2.2)
 * Đánh dấu hết hạn có kiểm toán (`status = 'EXPIRED'`) cho 1 bản ghi `scam_identifier_reports`.
 * - Bắt buộc quyền Quản trị viên (`SCAM_RISK_MANAGE` / `ADMIN_FULL`).
 * - Bắt buộc lý do rõ ràng (3–500 ký tự).
 * - KHÔNG xóa cứng (hard-delete) dữ liệu lịch sử; ghi nhật ký `IDENTIFIER_EXPIRED_MANUAL`
 *   vào `risk_decision_logs` và tự động recompute điểm rủi ro cho mọi gian hàng liên kết.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, code: 'DB_UNAVAILABLE', error: 'Database not available' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const reportId = String(body?.report_id || body?.id || '').trim();
    const reason = String(body?.reason || '').trim();

    const result = await expireScamIdentifierReport({
      db: env.DB,
      reportId,
      reason,
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
    });

    return new Response(
      JSON.stringify({
        success: true,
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
      JSON.stringify({ success: false, error: err?.message || 'Lỗi khi đánh dấu hết hạn định danh rủi ro.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
