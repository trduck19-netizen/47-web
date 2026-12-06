import { hasScope, verifyAdminAuth, verifyMemberAuth } from '../../../services/mission_service';
import {
  PEER_NO_STORE_HEADERS,
  ensurePeerMarketSchemaReady,
  getAdminPeerMarketOverview,
  getPeerMarketConfig,
  listAdminPeerReports,
  peerJson,
  resolveAdminPeerReport,
  savePeerMarketConfigStrict,
} from '../../../services/peer_trade_service';

export interface AdminPeerMarketEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  SYNC_SECRET?: string;
}

export async function handleAdminPeerMarketRequest(
  context: { request: Request; env: AdminPeerMarketEnv },
  segments: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: PEER_NO_STORE_HEADERS });
  }

  try {
    if (!env.DB) {
      return peerJson({ success: false, error_code: 'DB_UNAVAILABLE', error: 'D1 Database chưa sẵn sàng.' }, 500);
    }

    const [seg0 = '', seg1 = '', seg2 = ''] = segments.map((s) => decodeURIComponent(String(s || '')).trim());
    const requiredScope = seg0 === 'reports' ? 'PEER_MARKET_DISPUTES_MANAGE' : 'PEER_MARKET_MANAGE';

    const adminAuth = await verifyAdminAuth(request, env as any, requiredScope);
    if (!adminAuth.authorized) {
      let status = adminAuth.statusCode || 401;
      let errCode = status === 403 ? 'FORBIDDEN_ADMIN_SCOPE' : 'ADMIN_UNAUTHORIZED';
      if (status !== 403 && (request.headers.get('Authorization') || '').trim()) {
        const memberCheck = await verifyMemberAuth(request, env as any).catch(() => ({ authorized: false }));
        if (memberCheck.authorized) {
          status = 403;
          errCode = 'FORBIDDEN_ADMIN_ROLE';
        }
      }
      return peerJson(
        {
          success: false,
          error_code: errCode,
          error: adminAuth.error || `Yêu cầu quyền Quản trị viên (${requiredScope}).`,
        },
        status
      );
    }

    await ensurePeerMarketSchemaReady(env.DB);
    const url = new URL(request.url);

    const canMutatePilotConfig =
      adminAuth.adminRole === 'SUPER_ADMIN' ||
      adminAuth.adminRole === 'OWNER_MASTER' ||
      (adminAuth.adminRole === 'API_KEY' && hasScope(adminAuth.scope, 'ADMIN_FULL'));

    // GET /api/admin/peer-market/config or /overview
    if ((seg0 === 'config' || seg0 === 'overview' || !seg0) && !seg1 && method === 'GET') {
      const overview = await getAdminPeerMarketOverview(env.DB);
      if (!overview.ok) {
        return peerJson(
          { success: false, error_code: overview.error_code, error: overview.error },
          overview.status
        );
      }
      return peerJson({ success: true, ...overview.data, viewer_can_edit_config: canMutatePilotConfig }, 200);
    }

    // POST/PUT/PATCH /api/admin/peer-market/config — strictly locked to SUPER_ADMIN / OWNER_MASTER / ADMIN_FULL (Koda §3.3 + Muse §2 K7)
    if (seg0 === 'config' && !seg1 && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      if (!canMutatePilotConfig) {
        return peerJson(
          {
            success: false,
            error_code: 'FORBIDDEN_SUPER_ADMIN_REQUIRED',
            error: 'Chỉ SUPER_ADMIN hoặc khóa ADMIN_FULL mới được phép bật/tắt hoặc sửa cấu hình thí điểm Mua bán trực tiếp.',
          },
          403
        );
      }
      let body: any = null;
      try {
        body = await request.json();
      } catch {
        return peerJson(
          {
            success: false,
            error_code: 'INVALID_JSON_BODY',
            error: 'Payload cấu hình Mua bán trực tiếp không phải JSON hợp lệ.',
          },
          400
        );
      }

      const saved = await savePeerMarketConfigStrict(
        env.DB,
        body,
        String(adminAuth.adminName || adminAuth.adminId || 'admin')
      );
      if (!saved.ok) {
        return peerJson(
          {
            success: false,
            outcome: saved.outcome,
            error_code: saved.error_code,
            error: saved.error,
            ...(saved.recheck_required ? { recheck_required: true } : {}),
            ...(saved.current_config ? { current_config: saved.current_config } : {}),
            ...(saved.current_version !== undefined ? { current_version: saved.current_version } : {}),
          },
          saved.status
        );
      }
      return peerJson(
        {
          success: true,
          outcome: saved.outcome,
          config: saved.config,
          config_version: saved.config_version,
        },
        200
      );
    }

    // GET /api/admin/peer-market/reports
    if (seg0 === 'reports' && !seg1 && method === 'GET') {
      const res = await listAdminPeerReports(env.DB, {
        status: url.searchParams.get('status') || 'ALL',
        limit: Number(url.searchParams.get('limit') || 50),
      });
      return peerJson({ success: true, ...res.data }, res.status);
    }

    // POST /api/admin/peer-market/reports/:id/resolve
    if (seg0 === 'reports' && seg1 && (seg2 === 'resolve' || !seg2) && (method === 'POST' || method === 'PATCH')) {
      const body = (await request.json().catch(() => ({}))) as any;
      const res = await resolveAdminPeerReport(
        env.DB,
        seg1,
        { id: String(adminAuth.adminId || 'admin'), name: String(adminAuth.adminName || 'Admin') },
        body
      );
      return peerJson(
        res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error },
        res.status
      );
    }

    // GET /api/admin/peer-market/pilot-sellers (helper list of ACTIVE/TRIAL sellers for Admin selector)
    if (seg0 === 'pilot-sellers' && method === 'GET') {
      const [sellersRes, config] = await Promise.all([
        env.DB.prepare(
          `SELECT s.id, s.name, s.slug, s.status, s.owner_member_id, COALESCE(m.display_name, m.username) AS owner_name
           FROM sellers s
           LEFT JOIN members m ON m.id = s.owner_member_id
           WHERE s.status IN ('ACTIVE', 'TRIAL') AND (s.deleted_at IS NULL OR s.deleted_at = '')
           ORDER BY s.created_at DESC LIMIT 100`
        ).all<any>(),
        getPeerMarketConfig(env.DB),
      ]);
      return peerJson({ success: true, sellers: sellersRes?.results || [], pilot_seller_ids: config.pilot_seller_ids }, 200);
    }

    return peerJson({ success: false, error_code: 'ENDPOINT_NOT_FOUND', error: 'Endpoint quản trị Mua bán trực tiếp không tồn tại.' }, 404);
  } catch (err: any) {
    console.error('[AdminPeerMarket API error]', err);
    return peerJson({ success: false, error_code: 'INTERNAL_ERROR', error: err?.message || 'Lỗi quản trị Mua bán trực tiếp.' }, 500);
  }
}

export const onRequest: PagesFunction<AdminPeerMarketEnv> = async (context) => {
  const rawPath = context.params.path;
  const segments = Array.isArray(rawPath)
    ? rawPath.map(String)
    : typeof rawPath === 'string' && rawPath
      ? rawPath.split('/').filter(Boolean)
      : [];
  return handleAdminPeerMarketRequest({ request: context.request, env: context.env }, segments);
};
