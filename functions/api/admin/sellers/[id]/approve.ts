import { verifyAdminAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { getMarketplaceConfig } from '../../../../services/marketplace_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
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

// POST: Duyệt hồ sơ gian hàng -> TRIAL hoặc thăng cấp lên ACTIVE (§3.2)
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

    const body = (await request.json().catch(() => ({}))) as any;
    const rawTarget = String(body.status || body.target_status || body.mode || 'ACTIVE').toUpperCase().trim();
    const targetStatus = ['TRIAL', 'ACTIVE'].includes(rawTarget) ? rawTarget : 'ACTIVE';

    const config = await getMarketplaceConfig(env.DB);
    const nowIso = new Date().toISOString();

    if (targetStatus === 'ACTIVE') {
      // P2-2 (H2-4): Preserve approval_mode='AUTO' (and auto_approved_* metadata) ONLY when promoting
      // a TRIAL shop that was originally AUTO-approved; all other manual approvals (PENDING/SUSPENDED/REJECTED)
      // must record MANUAL and clear stale auto_approved_* fields.
      await env.DB
        .prepare(`
          UPDATE sellers
          SET status = 'ACTIVE',
              approval_mode = CASE WHEN status = 'TRIAL' AND approval_mode = 'AUTO' THEN 'AUTO' ELSE 'MANUAL' END,
              auto_approved_at = CASE WHEN status = 'TRIAL' AND approval_mode = 'AUTO' THEN auto_approved_at ELSE NULL END,
              auto_approved_risk_score = CASE WHEN status = 'TRIAL' AND approval_mode = 'AUTO' THEN auto_approved_risk_score ELSE NULL END,
              reject_reason = NULL,
              request_info_note = NULL,
              updated_at = ?
          WHERE id = ?
        `)
        .bind(nowIso, sellerId)
        .run();

      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'Admin',
        action: 'ADMIN_PROMOTE_SELLER_ACTIVE',
        targetId: sellerId,
        details: {
          seller_name: seller.name,
          old_status: seller.status,
          new_status: 'ACTIVE',
        },
      });

      return new Response(
        JSON.stringify({
          success: true,
          message: `Đã nâng hạng gian hàng "${seller.name}" lên trạng thái Hoạt Động Chính Thức (ACTIVE).`,
          status: 'ACTIVE',
          seller_id: sellerId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } else {
      // TRIAL (§3.2) — Manual approval always sets MANUAL and clears stale auto_approved_* metadata
      await env.DB
        .prepare(`
          UPDATE sellers
          SET status = 'TRIAL', 
              approval_mode = 'MANUAL',
              auto_approved_at = NULL,
              auto_approved_risk_score = NULL,
              trial_product_limit = ?, 
              trial_order_max = ?, 
              reject_reason = NULL, 
              request_info_note = NULL, 
              updated_at = ?
          WHERE id = ?
        `)
        .bind(
          config.default_trial_product_limit,
          config.default_trial_order_max,
          nowIso,
          sellerId
        )
        .run();

      await logAdminAudit(env.DB, {
        actorName: auth.adminName || 'Admin',
        action: 'ADMIN_APPROVE_SELLER_TRIAL',
        targetId: sellerId,
        details: {
          seller_name: seller.name,
          old_status: seller.status,
          new_status: 'TRIAL',
          trial_product_limit: config.default_trial_product_limit,
          trial_order_max: config.default_trial_order_max,
        },
      });

      return new Response(
        JSON.stringify({
          success: true,
          message: `Đã duyệt gian hàng "${seller.name}" vào giai đoạn thử việc (TRIAL).`,
          status: 'TRIAL',
          trial_product_limit: config.default_trial_product_limit,
          trial_order_max: config.default_trial_order_max,
          seller_id: sellerId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
