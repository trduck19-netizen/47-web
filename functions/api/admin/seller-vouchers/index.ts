import { ensureMarketplaceSchema } from '../../../services/d1_service';
import { verifyAdminAuth, verifyAiKeyAuth } from '../../../services/mission_service';
import { getVoucherPolicy, saveVoucherPolicy } from '../../../services/voucher_helper';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

async function requireAdmin(request: Request, env: Env): Promise<{ ok: boolean; actor: string }> {
  const adminCheck = await verifyAdminAuth(request, env, 'ADMIN_SELLER_VOUCHERS_MANAGE');
  if (adminCheck.authorized) {
    return {
      ok: true,
      actor: adminCheck.adminName || adminCheck.adminId || 'admin',
    };
  }
  const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'ADMIN_SELLER_VOUCHERS_MANAGE');
  if (aiCheck.authorized) {
    return {
      ok: true,
      actor: aiCheck.keyRecord?.key_name || 'api_key',
    };
  }
  return { ok: false, actor: '' };
}

/**
 * GET /api/admin/seller-vouchers
 * Admin liệt kê toàn bộ mã giảm giá do các Shop tạo + đếm số chờ duyệt + chính sách hiện hành.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await requireAdmin(request, env);
    if (!auth.ok) {
      return new Response(
        JSON.stringify({ success: false, error: 'Quyền truy cập bị từ chối.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const statusFilter = String(url.searchParams.get('admin_status') || 'ALL').toUpperCase();
    const sellerIdFilter = String(url.searchParams.get('seller_id') || '').trim();
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();

    const conditions: string[] = [];
    const params: any[] = [];
    if (statusFilter !== 'ALL' && ['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'].includes(statusFilter)) {
      conditions.push("UPPER(COALESCE(sv.admin_status, 'PENDING')) = ?");
      params.push(statusFilter);
    }
    if (sellerIdFilter) {
      conditions.push('sv.seller_id = ?');
      params.push(sellerIdFilter);
    }
    if (q) {
      conditions.push('(LOWER(sv.code) LIKE ? OR LOWER(sv.title) LIKE ? OR LOWER(COALESCE(s.name, \'\')) LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rowsRes = await env.DB.prepare(`
      SELECT sv.*, s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status, s.reputation_score
      FROM seller_vouchers sv
      LEFT JOIN sellers s ON s.id = sv.seller_id
      ${whereClause}
      ORDER BY
        CASE UPPER(COALESCE(sv.admin_status, 'PENDING'))
          WHEN 'PENDING' THEN 0
          WHEN 'APPROVED' THEN 1
          WHEN 'SUSPENDED' THEN 2
          ELSE 3
        END ASC,
        sv.is_featured_on_mall DESC,
        sv.created_at DESC
      LIMIT 300
    `).bind(...params).all<any>();

    const summaryRow = await env.DB.prepare(`
      SELECT
        COUNT(*) AS total_count,
        SUM(CASE WHEN UPPER(COALESCE(admin_status, 'PENDING')) = 'PENDING' THEN 1 ELSE 0 END) AS pending_count,
        SUM(CASE WHEN UPPER(COALESCE(admin_status, 'PENDING')) = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count,
        SUM(CASE WHEN UPPER(COALESCE(admin_status, 'PENDING')) IN ('REJECTED', 'SUSPENDED') THEN 1 ELSE 0 END) AS blocked_count,
        SUM(CASE WHEN COALESCE(is_featured_on_mall, 0) = 1 AND UPPER(COALESCE(admin_status, 'PENDING')) = 'APPROVED' THEN 1 ELSE 0 END) AS featured_count
      FROM seller_vouchers
    `).first<any>().catch(() => ({}));

    const policy = await getVoucherPolicy(env.DB);

    return new Response(
      JSON.stringify({
        success: true,
        vouchers: rowsRes?.results || [],
        summary: {
          total_count: Number(summaryRow?.total_count || 0),
          pending_count: Number(summaryRow?.pending_count || 0),
          approved_count: Number(summaryRow?.approved_count || 0),
          blocked_count: Number(summaryRow?.blocked_count || 0),
          featured_count: Number(summaryRow?.featured_count || 0),
        },
        policy,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải danh sách mã shop.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * PUT /api/admin/seller-vouchers
 * Lưu cấu hình chính sách Mã Giảm Giá toàn sàn (trần mã/shop, % giảm tối đa, gộp Mã Sàn + Mã Shop).
 */
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await requireAdmin(request, env);
    if (!auth.ok) {
      return new Response(
        JSON.stringify({ success: false, error: 'Quyền truy cập bị từ chối.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }
    const body: any = await request.json().catch(() => ({}));
    const saved = await saveVoucherPolicy(env.DB, body);
    return new Response(
      JSON.stringify({
        success: true,
        policy: saved,
        message: 'Đã lưu cấu hình chính sách Mã Giảm Giá toàn sàn!',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi lưu chính sách voucher.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
