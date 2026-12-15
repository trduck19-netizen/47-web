import { verifyAdminAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { enqueueScamRiskJob, reassessCrossLinkedShopsForSeller } from '../../../../services/scam_risk_service';
import { bumpCatalogEpoch } from '../../../../services/cache_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  PEPPER_SALT?: string;
  SCAM_SYNC_QUEUE?: Queue<any>;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST: Mở khóa gian hàng
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (MARKETPLACE_MANAGE).' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = params.id as string;
    const seller = await env.DB
      .prepare("SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1")
      .bind(sellerId)
      .first<any>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy gian hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const clearFraudBan = body?.clear_fraud_ban !== false;
    const requestedStatus = String(body?.target_status || '').trim().toUpperCase();
    if (seller.status !== 'SUSPENDED') {
      return new Response(
        JSON.stringify({ success: false, code: 'SELLER_NOT_SUSPENDED', error: 'Gian hàng không còn ở trạng thái tạm khóa.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    const savedStatus = seller.suspended_from_status;
    const hasSavedStatus = savedStatus === 'ACTIVE' || savedStatus === 'TRIAL';
    const newStatus = hasSavedStatus ? savedStatus : requestedStatus;
    if (newStatus !== 'ACTIVE' && newStatus !== 'TRIAL') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_RESTORE_STATUS_REQUIRED',
          error: 'Không có trạng thái trước khi tạm khóa. Hãy xác minh và chọn ACTIVE hoặc TRIAL để tiếp tục.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }
    const nowIso = new Date().toISOString();

    const stillSameSuspension = "WHERE id = ? AND status = 'SUSPENDED' AND deleted_at IS NULL AND updated_at IS ? AND suspended_from_status IS ? AND fraud_banned IS ? RETURNING id";
    const result = await env.DB
      .prepare(
        clearFraudBan
          ? `UPDATE sellers SET status = ?, fraud_banned = 0, reject_reason = NULL, request_info_note = NULL, updated_at = ? ${stillSameSuspension}`
          : `UPDATE sellers SET status = ?, updated_at = ? ${stillSameSuspension}`
      )
      .bind(newStatus, nowIso, sellerId, seller.updated_at, savedStatus, seller.fraud_banned)
      .first<{ id: string }>();
    if (!result?.id) {
      return new Response(
        JSON.stringify({ success: false, code: 'SELLER_STATUS_CHANGED', error: 'Trạng thái gian hàng đã thay đổi. Hãy tải lại trước khi thử lại.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const riskCross = await reassessCrossLinkedShopsForSeller({
      db: env.DB,
      sellerId,
      computedBy: 'ADMIN_UNSUSPEND',
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
      nowIso,
    }).catch(() => null);

    if (typeof context.waitUntil === 'function') {
      context.waitUntil(
        enqueueScamRiskJob(env as any, {
          type: 'REASSESS_SELLER',
          sellerId,
          includeCrossLinked: true,
          computedBy: 'CF_QUEUE_ADMIN_UNSUSPEND',
          actorId: auth.adminId || null,
          actorName: auth.adminName || 'Admin',
        })
      );
    }

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: 'ADMIN_UNSUSPEND_SELLER',
      targetId: sellerId,
      details: {
        seller_name: seller.name,
        new_status: newStatus,
        restored_from_saved_status: hasSavedStatus,
        clear_fraud_ban: clearFraudBan,
        cross_linked_reassessed: riskCross?.cross_linked_count || 0,
      },
    });

    await bumpCatalogEpoch(env.DB, 'admin_unsuspend_seller').catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        message: `Đã mở khóa gian hàng "${seller.name}" về ${newStatus}${clearFraudBan ? ' (gỡ fraud_ban)' : ''} và tính lại điểm cho ${riskCross?.cross_linked_count || 0} shop liên kết.`,
        status: newStatus,
        fraud_banned: clearFraudBan ? 0 : Number(seller.fraud_banned || 0),
        scam_risk: riskCross?.primary || null,
        cross_linked_reassessed: riskCross?.cross_linked_count || 0,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
