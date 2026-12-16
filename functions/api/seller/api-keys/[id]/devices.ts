import { verifyStoreApiAccess, type SellerApiKeyDeviceRecord } from '../../../../services/store_api_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-Device-Id',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

async function requireInteractiveOwnerSession(request: Request, env: Env) {
  const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!auth.authorized || !auth.seller) {
    return {
      ok: false as const,
      response: new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Vui lòng đăng nhập phiên Web của Chủ gian hàng.',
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
          error: 'INTERACTIVE_SESSION_REQUIRED: Chỉ phiên Web tương tác của Chủ gian hàng mới được quản lý thiết bị khóa API.',
        }),
        { status: 403, headers: CORS_HEADERS }
      ),
    };
  }
  return { ok: true as const, auth, seller: auth.seller };
}

// GET /api/seller/api-keys/:id/devices — Danh sách thiết bị đang dùng khóa API gian hàng
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const check = await requireInteractiveOwnerSession(request, env);
    if (!check.ok) return check.response;

    const keyId = String(params.id || '').trim();
    const sellerId = check.seller.id;

    const key = await env.DB
      .prepare('SELECT id, name, key_prefix, COALESCE(max_devices, 1) AS max_devices FROM seller_api_keys WHERE id = ? AND seller_id = ? LIMIT 1')
      .bind(keyId, sellerId)
      .first<{ id: string; name: string; key_prefix: string; max_devices: number }>();

    if (!key) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy khóa API này trong gian hàng của bạn.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const rows = await env.DB
      .prepare(`
        SELECT id, key_id, seller_id, ip_address, device_id, first_seen_at, last_seen_at, is_blocked
        FROM seller_api_key_devices
        WHERE key_id = ? AND seller_id = ?
        ORDER BY last_seen_at DESC
      `)
      .bind(keyId, sellerId)
      .all<SellerApiKeyDeviceRecord>();

    return new Response(
      JSON.stringify({
        success: true,
        key: {
          id: key.id,
          name: key.name,
          key_prefix: key.key_prefix,
          max_devices: Number(key.max_devices || 1),
        },
        devices: (rows.results || []).map((d) => ({
          ...d,
          device_id: String(d.device_id || '').replace(/^hdr:/, ''),
        })),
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

// PUT /api/seller/api-keys/:id/devices — Chặn hoặc mở chặn 1 thiết bị (is_blocked: 0 | 1)
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const check = await requireInteractiveOwnerSession(request, env);
    if (!check.ok) return check.response;

    const keyId = String(params.id || '').trim();
    const sellerId = check.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const deviceRowId = String(body.deviceRowId || body.id || '').trim();
    const isBlocked = body.is_blocked === true || Number(body.is_blocked) === 1 ? 1 : 0;

    if (!deviceRowId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu deviceRowId cần cập nhật.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const res: any = await env.DB
      .prepare('UPDATE seller_api_key_devices SET is_blocked = ? WHERE id = ? AND key_id = ? AND seller_id = ?')
      .bind(isBlocked, deviceRowId, keyId, sellerId)
      .run();

    if (!res?.meta?.changes) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy thiết bị kết nối cần cập nhật.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        is_blocked: isBlocked,
        message: isBlocked ? 'Đã chặn thiết bị này khỏi khóa API gian hàng.' : 'Đã mở chặn thiết bị này.',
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

// DELETE /api/seller/api-keys/:id/devices — Xóa 1 thiết bị để giải phóng slot
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const check = await requireInteractiveOwnerSession(request, env);
    if (!check.ok) return check.response;

    const keyId = String(params.id || '').trim();
    const sellerId = check.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const url = new URL(request.url);
    const deviceRowId = String(body.deviceRowId || body.id || url.searchParams.get('deviceRowId') || '').trim();

    if (!deviceRowId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu deviceRowId cần xóa.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const res: any = await env.DB
      .prepare('DELETE FROM seller_api_key_devices WHERE id = ? AND key_id = ? AND seller_id = ?')
      .bind(deviceRowId, keyId, sellerId)
      .run();

    if (!res?.meta?.changes) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy thiết bị kết nối cần xóa.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đã xóa kết nối thiết bị thành công. Slot kết nối đã được giải phóng!',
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
