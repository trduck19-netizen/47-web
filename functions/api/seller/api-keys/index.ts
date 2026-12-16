import { ensureSchemaUpgrades } from '../../../services/d1_service';
import { verifyStoreApiAccess, generateStoreApiKey } from '../../../services/store_api_service';
import { computeSha256 } from '../../../services/mission_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-Device-Id',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Danh sách khóa API của gian hàng + nhật ký gọi gần đây
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Vui lòng đăng nhập hoặc cung cấp khóa API hợp lệ.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = auth.seller.id;

    // Lấy danh sách khóa API + số thiết bị đang kết nối (Tuyệt đối không trả về key_hash)
    const keysRes = await env.DB
      .prepare(`
        SELECT
          k.id, k.seller_id, k.name, k.key_prefix, k.scope,
          COALESCE(k.max_devices, 1) AS max_devices,
          k.is_active, k.call_count, k.last_used_at, k.last_used_endpoint, k.created_at, k.revoked_at,
          (SELECT COUNT(*) FROM seller_api_key_devices d WHERE d.key_id = k.id) AS connected_devices
        FROM seller_api_keys k
        WHERE k.seller_id = ?
        ORDER BY k.created_at DESC
      `)
      .bind(sellerId)
      .all<any>();

    // Lấy 30 bản ghi nhật ký gọi API gần nhất
    const logsRes = await env.DB
      .prepare(`
        SELECT id, key_id, auth_type, endpoint, method, status_code, ip_address, created_at
        FROM seller_api_call_logs
        WHERE seller_id = ?
        ORDER BY created_at DESC
        LIMIT 30
      `)
      .bind(sellerId)
      .all<any>();

    return new Response(
      JSON.stringify({
        success: true,
        seller: {
          id: auth.seller.id,
          name: auth.seller.name,
          slug: auth.seller.slug,
        },
        keys: keysRes.results || [],
        logs: logsRes.results || [],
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

// POST: Tạo khóa API mới cho gian hàng
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!auth.authorized || !auth.seller) {
      return new Response(
        JSON.stringify({
          success: false,
          ...(auth.errorCode ? { code: auth.errorCode } : {}),
          error: auth.error || 'Vui lòng đăng nhập bằng tài khoản chủ gian hàng.',
        }),
        { status: auth.status || 401, headers: CORS_HEADERS }
      );
    }

    // Token bên thứ ba hoặc Store API Key KHÔNG ĐƯỢC PHÉP tạo khóa API mới (bắt buộc phiên Web tương tác)
    if (auth.authType === 'THIRD_PARTY_TOKEN' || auth.authType === 'STORE_API_KEY') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Chỉ phiên đăng nhập Web của Chủ gian hàng mới được phép tạo khóa API mới.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const sellerId = auth.seller.id;
    const body = (await request.json().catch(() => ({}))) as any;
    const keyName = String(body.name || '').trim();
    const rawScopeInput = String(body.scope || 'FULL').toUpperCase().trim();
    const normalizedScope =
      rawScopeInput === 'PRODUCTS_ONLY' ? 'PRODUCTS' : rawScopeInput === 'ORDERS_ONLY' ? 'ORDERS' : rawScopeInput;
    const scope = ['FULL', 'READ_ONLY', 'PRODUCTS', 'ORDERS', 'CODES'].includes(normalizedScope) ? normalizedScope : 'FULL';
    const parsedMaxDevices = parseInt(String(body.max_devices ?? ''), 10);
    const maxDevices = Number.isFinite(parsedMaxDevices) && parsedMaxDevices >= 1 ? Math.min(50, parsedMaxDevices) : 1;

    if (!keyName) {
      return new Response(
        JSON.stringify({ success: false, error: 'Vui lòng nhập tên nhận diện cho khóa API (ví dụ: Khóa Quản Lý Kho AI).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const keyId = `sak_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const { rawKey, keyPrefix } = generateStoreApiKey(sellerId);
    const keyHash = await computeSha256(rawKey);
    const nowIso = new Date().toISOString();

    await env.DB
      .prepare(`
        INSERT INTO seller_api_keys (id, seller_id, name, key_hash, key_prefix, scope, max_devices, is_active, call_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, ?)
      `)
      .bind(keyId, sellerId, keyName, keyHash, keyPrefix, scope, maxDevices, nowIso)
      .run();

    // rawKey chỉ hiển thị ĐÚNG 1 LẦN DUY NHẤT trong phản hồi tạo mới (trả cả top-level raw_key và key.raw_key tương thích ngược)
    return new Response(
      JSON.stringify({
        success: true,
        message: 'Khóa API gian hàng đã được tạo thành công. Vui lòng sao chép và lưu trữ an toàn, khóa thô sẽ không bao giờ hiển thị lại.',
        raw_key: rawKey,
        key: {
          id: keyId,
          seller_id: sellerId,
          name: keyName,
          key_prefix: keyPrefix,
          raw_key: rawKey,
          scope,
          max_devices: maxDevices,
          connected_devices: 0,
          created_at: nowIso,
        },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi hệ thống.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
