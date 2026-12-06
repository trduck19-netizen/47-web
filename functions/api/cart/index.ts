import { ensureSchemaUpgrades } from '../../services/d1_service';
import { authenticateCaller, getSigningSecret } from '../../services/auth_service';
import {
  getCartForUser,
  clearCart,
  ClientCartItem,
  CartSummaryResult,
  StoreCartGroup,
} from '../../services/cart_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const DELETED_TEST_PATTERNS = [
  'cartfix test product',
  'gói test 10 ảnh muse e2e',
  'goi test 10 anh muse e2e',
  '[test] dot2fix product',
  '__test_verify__',
];

export function isDeletedTestProductTitle(rawTitle?: string | null): boolean {
  const s = String(rawTitle || '').trim().toLowerCase();
  if (!s) return false;
  return DELETED_TEST_PATTERNS.some((pat) => s.includes(pat));
}

interface LiveCatalogProductInfo {
  id: string;
  coverUrl: string;
  trustOwnerSellerId?: string;
  sellerStatus?: string;
  sellerVerified?: boolean;
  isOfficial?: boolean;
}

async function loadLiveProductsMap(
  db: D1Database,
  productIds: string[]
): Promise<Map<string, LiveCatalogProductInfo>> {
  const liveMap = new Map<string, LiveCatalogProductInfo>();
  if (productIds.length === 0) return liveMap;

  const placeholders = productIds.map(() => '?').join(',');

  const sellerProdsPromise = db
    .prepare(
      `SELECT sp.id, sp.name, sp.cover_url, sp.status, sp.deleted_at,
              sp.seller_id AS real_seller_id, s.status AS real_seller_status
       FROM seller_products sp
       LEFT JOIN sellers s ON sp.seller_id = s.id AND s.deleted_at IS NULL
       WHERE sp.id IN (${placeholders})`
    )
    .bind(...productIds)
    .all<any>()
    .catch(() =>
      db
        .prepare(`SELECT id, name, cover_url, status, seller_id AS real_seller_id FROM seller_products WHERE id IN (${placeholders})`)
        .bind(...productIds)
        .all<any>()
        .catch(() => ({ results: [] as any[] }))
    );

  const storeProdsPromise = db
    .prepare(
      `SELECT id, title, cover_image_url, game_icon_url, is_active FROM store_products WHERE id IN (${placeholders})`
    )
    .bind(...productIds)
    .all<any>()
    .catch(() =>
      db
        .prepare(`SELECT id, title, cover_image_url FROM store_products WHERE id IN (${placeholders})`)
        .bind(...productIds)
        .all<any>()
        .catch(() => ({ results: [] as any[] }))
    );

  const [sellerRes, storeRes] = await Promise.all([sellerProdsPromise, storeProdsPromise]);

  for (const row of storeRes?.results || []) {
    if (!row?.id) continue;
    const isActive = row.is_active === undefined || row.is_active === null || Number(row.is_active) === 1;
    if (!isActive || isDeletedTestProductTitle(row.title)) continue;
    // Mirror store_products rows without a verified seller join carry NO trust badge claims
    liveMap.set(String(row.id), {
      id: String(row.id),
      coverUrl: String(row.cover_image_url || row.game_icon_url || '').trim(),
    });
  }

  for (const row of sellerRes?.results || []) {
    if (!row?.id) continue;
    const status = String(row.status || '').trim().toUpperCase();
    const isDeleted = Boolean(row.deleted_at);
    if (status !== 'APPROVED' || isDeleted || isDeletedTestProductTitle(row.name)) {
      liveMap.delete(String(row.id));
      continue;
    }
    const realSellerId = String(row.real_seller_id || '').trim() || undefined;
    const realSellerStatus = String(row.real_seller_status || '').trim().toUpperCase() || undefined;
    const isOfficial = Boolean(realSellerId === 'seller_universal_mall' && realSellerStatus === 'ACTIVE');
    const sellerVerified = realSellerStatus ? !isOfficial && realSellerStatus === 'ACTIVE' : undefined;
    liveMap.set(String(row.id), {
      id: String(row.id),
      coverUrl: String(row.cover_url || '').trim(),
      trustOwnerSellerId: realSellerId,
      sellerStatus: realSellerStatus,
      sellerVerified,
      isOfficial,
    });
  }

  return liveMap;
}

function rebuildCartGroups(items: ClientCartItem[]): StoreCartGroup[] {
  const map = new Map<string, StoreCartGroup>();
  for (const item of items) {
    const sId = item.sellerId || 'official';
    if (!map.has(sId)) {
      map.set(sId, {
        sellerId: sId,
        sellerName: item.sellerName || 'Gian hàng',
        sellerSlug: item.sellerSlug || sId,
        sellerAvatar: item.sellerAvatar,
        items: [],
        subtotal: 0,
      });
    }
    const grp = map.get(sId)!;
    grp.items.push(item);
    grp.subtotal += (item.priceCore || 0) * (item.quantity || 1);
  }
  return Array.from(map.values());
}

export async function filterLiveClientCartItems(
  db: D1Database,
  clientItems: ClientCartItem[]
): Promise<ClientCartItem[]> {
  if (!Array.isArray(clientItems) || clientItems.length === 0) return [];
  const candidateIds = Array.from(
    new Set(
      clientItems
        .map((c: any) => String(c?.productId || c?.product_id || '').trim())
        .filter(Boolean)
    )
  );
  if (candidateIds.length === 0) return [];

  const liveMap = await loadLiveProductsMap(db, candidateIds);
  const valid: ClientCartItem[] = [];
  for (const raw of clientItems) {
    const c: any = raw;
    const pid = String(c?.productId || c?.product_id || '').trim();
    const name = String(c?.productName || c?.product_name || c?.title || '').trim();
    if (!pid || isDeletedTestProductTitle(name)) continue;
    const liveInfo = liveMap.get(pid);
    if (!liveInfo) continue;
    valid.push({
      ...raw,
      productId: pid,
      ...(liveInfo.coverUrl ? { coverUrl: liveInfo.coverUrl } : {}),
      trustOwnerSellerId: liveInfo.trustOwnerSellerId,
      sellerStatus: liveInfo.sellerStatus,
      sellerVerified: liveInfo.sellerVerified,
      isOfficial: liveInfo.isOfficial,
    });
  }
  return valid;
}

export async function pruneAndHydrateCartSummary(
  db: D1Database,
  userId: string,
  summary: CartSummaryResult
): Promise<CartSummaryResult> {
  const rawItems = Array.isArray(summary?.items) ? summary.items : [];
  if (rawItems.length === 0) {
    return { items: [], groups: [], totalCount: 0, subtotal: 0 };
  }

  const productIds = Array.from(
    new Set(rawItems.map((i) => String(i.productId || '').trim()).filter(Boolean))
  );
  const liveMap = await loadLiveProductsMap(db, productIds);

  const orphanProductIds = new Set<string>();
  const validItems: ClientCartItem[] = [];
  const coverUpdates: Array<{ productId: string; coverUrl: string }> = [];

  for (const item of rawItems) {
    const pid = String(item.productId || '').trim();
    if (!pid || isDeletedTestProductTitle(item.productName) || !liveMap.has(pid)) {
      if (pid) orphanProductIds.add(pid);
      continue;
    }
    const liveInfo = liveMap.get(pid)!;
    const nextCover = liveInfo.coverUrl || item.coverUrl || undefined;
    if (liveInfo.coverUrl && liveInfo.coverUrl !== item.coverUrl) {
      coverUpdates.push({ productId: pid, coverUrl: liveInfo.coverUrl });
    }
    validItems.push({
      ...item,
      coverUrl: nextCover,
      trustOwnerSellerId: liveInfo.trustOwnerSellerId,
      sellerStatus: liveInfo.sellerStatus,
      sellerVerified: liveInfo.sellerVerified,
      isOfficial: liveInfo.isOfficial,
    });
  }

  if (orphanProductIds.size > 0) {
    for (const orphanPid of orphanProductIds) {
      await db
        .prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?')
        .bind(userId, orphanPid)
        .run()
        .catch(() => {});
    }
  }

  if (coverUpdates.length > 0) {
    for (const upd of coverUpdates) {
      await db
        .prepare('UPDATE cart_items SET cover_url = ? WHERE user_id = ? AND product_id = ?')
        .bind(upd.coverUrl, userId, upd.productId)
        .run()
        .catch(() => {});
    }
  }

  const groups = rebuildCartGroups(validItems);
  const totalCount = validItems.reduce((sum, i) => sum + (i.quantity || 1), 0);
  const subtotal = validItems.reduce((sum, i) => sum + (i.priceCore || 0) * (i.quantity || 1), 0);

  return {
    items: validItems,
    groups,
    totalCount,
    subtotal,
  };
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/cart: Lấy toàn bộ giỏ hàng của người dùng đang đăng nhập
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu đăng nhập để đồng bộ giỏ hàng.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const rawSummary = await getCartForUser(env.DB, authRes.member.id);
    const summary = await pruneAndHydrateCartSummary(env.DB, authRes.member.id, rawSummary);

    return new Response(JSON.stringify({ success: true, ...summary }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Lỗi xử lý giỏ hàng.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};

/**
 * DELETE /api/cart: Làm trống toàn bộ giỏ hàng
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database chưa cấu hình.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Yêu cầu đăng nhập.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Phiên đăng nhập không hợp lệ.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const summary = await clearCart(env.DB, authRes.member.id);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Đã xóa toàn bộ giỏ hàng.',
        cleared_at_ms: summary.clearedAtMs,
        ...summary,
      }),
      {
        status: 200,
        headers: CORS_HEADERS,
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({
        success: false,
        error_code: 'CART_CLEAR_FAILED',
        message: err?.message || 'Lỗi khi xóa giỏ hàng.',
      }),
      {
        status: 500,
        headers: CORS_HEADERS,
      }
    );
  }
};
