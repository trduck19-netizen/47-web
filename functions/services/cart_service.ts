/**
 * Cloudflare Edge Cart Service (Cart Sync API)
 * Quản lý giỏ hàng đa thiết bị, đồng bộ D1 cart_items theo chuẩn Universal Mall Multi-Store.
 */

export interface DbCartItem {
  id: string;
  user_id: string;
  product_id: string;
  seller_id: string;
  product_name: string;
  price_core: number;
  quantity: number;
  variant_id?: string | null;
  variant_name?: string | null;
  attributes_json?: string | null;
  product_type?: string | null;
  weight_grams?: number | null;
  cover_url?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientCartItem {
  productId: string;
  productName: string;
  priceCore: number;
  sellerId: string;
  sellerName?: string;
  sellerSlug?: string;
  sellerAvatar?: string;
  gameSlug?: string;
  gameName?: string;
  coverUrl?: string;
  addedAt?: string;
  variantId?: string;
  variantName?: string;
  attributes?: Record<string, string>;
  quantity?: number;
  productType?: 'digital' | 'physical';
  weightGrams?: number;
  warehouseAddress?: string;
  codAllowed?: boolean;
  /** Server-derived trust metadata resolved strictly from product -> real seller owner (never from fallback sellerId). */
  trustOwnerSellerId?: string;
  sellerStatus?: string;
  sellerVerified?: boolean;
  isOfficial?: boolean;
}

export interface StoreCartGroup {
  sellerId: string;
  sellerName: string;
  sellerSlug?: string;
  sellerAvatar?: string;
  items: ClientCartItem[];
  subtotal: number;
}

export const CART_CLEAR_GUARDS_KEY = 'wcg_cart_clear_guards_v1';
export const CART_CLEAR_GUARD_TTL_MS = 5 * 60 * 1000;

export interface CartSummaryResult {
  items: ClientCartItem[];
  groups: StoreCartGroup[];
  totalCount: number;
  subtotal: number;
  staleSyncDiscarded?: boolean;
  clearedAtMs?: number;
}

function getCartClearGuardKey(userId: string): string {
  const safe = String(userId || '').replace(/[^a-zA-Z0-9_:-]/g, '_').slice(0, 96);
  return safe || 'unknown';
}

function getCartClearGuardJsonPath(userId: string): string {
  return `$."${getCartClearGuardKey(userId)}"`;
}

async function readCartClearGuardsMap(db: D1Database): Promise<Record<string, number>> {
  const row = await db
    .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
    .bind(CART_CLEAR_GUARDS_KEY)
    .first<{ value?: string | null }>();
  if (!row || typeof row.value !== 'string' || !row.value.trim()) {
    return {};
  }
  try {
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
    }
    return out;
  } catch {
    return {};
  }
}

export async function readUserCartClearedAtMs(db: D1Database, userId: string): Promise<number> {
  const map = await readCartClearGuardsMap(db);
  return map[getCartClearGuardKey(userId)] || 0;
}

/**
 * Format 1 DbCartItem sang ClientCartItem
 */
function toClientItem(dbItem: DbCartItem, sellerMap?: Map<string, any>): ClientCartItem {
  let attributes: Record<string, string> | undefined;
  if (dbItem.attributes_json) {
    try {
      attributes = JSON.parse(dbItem.attributes_json);
    } catch {
      attributes = undefined;
    }
  }

  const sellerInfo = sellerMap?.get(dbItem.seller_id) || {};

  return {
    productId: dbItem.product_id,
    productName: dbItem.product_name,
    priceCore: dbItem.price_core,
    sellerId: dbItem.seller_id,
    sellerName: sellerInfo.name || dbItem.seller_id,
    sellerSlug: sellerInfo.slug || dbItem.seller_id,
    sellerAvatar: sellerInfo.avatar || undefined,
    coverUrl: dbItem.cover_url || undefined,
    addedAt: dbItem.created_at,
    variantId: dbItem.variant_id || undefined,
    variantName: dbItem.variant_name || undefined,
    attributes,
    quantity: dbItem.quantity || 1,
    productType: (dbItem.product_type as 'digital' | 'physical') || 'digital',
    weightGrams: dbItem.weight_grams || 0,
  };
}

/**
 * Nhóm các ClientCartItem theo từng Seller
 */
function groupCartItems(items: ClientCartItem[]): StoreCartGroup[] {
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

/**
 * Lấy toàn bộ giỏ hàng của user trong CSDL D1
 */
export async function getCartForUser(db: D1Database, userId: string): Promise<CartSummaryResult> {
  const rawRes = await db
    .prepare('SELECT * FROM cart_items WHERE user_id = ? ORDER BY updated_at DESC')
    .bind(userId)
    .all<DbCartItem>();

  const dbItems = rawRes?.results || [];

  // Lấy danh sách sellers để làm giàu dữ liệu tên gian hàng
  const sellerIds = Array.from(new Set(dbItems.map((i) => i.seller_id).filter(Boolean)));
  const sellerMap = new Map<string, any>();
  if (sellerIds.length > 0) {
    try {
      const placeholders = sellerIds.map(() => '?').join(',');
      const sellersRes = await db
        .prepare(`SELECT id, name, slug FROM sellers WHERE id IN (${placeholders})`)
        .bind(...sellerIds)
        .all<any>();
      (sellersRes?.results || []).forEach((s) => sellerMap.set(s.id, s));
    } catch {
      // Fallback nếu bảng sellers chưa có
    }
  }

  const items = dbItems.map((i) => toClientItem(i, sellerMap));
  const groups = groupCartItems(items);
  const totalCount = items.reduce((sum, i) => sum + (i.quantity || 1), 0);
  const subtotal = items.reduce((sum, i) => sum + (i.priceCore || 0) * (i.quantity || 1), 0);

  return { items, groups, totalCount, subtotal };
}

/**
 * Đồng bộ gộp (Merge) giỏ hàng từ Client localStorage vào D1 khi đăng nhập.
 * Chống đồng bộ trễ (late POST /api/cart/sync) ghi đè lại món đã xóa bằng rào
 * wcg_cart_clear_guards_v1 trong cùng 1 db.batch() nguyên tử.
 */
export async function syncCartForUser(
  db: D1Database,
  userId: string,
  clientItems: ClientCartItem[],
  options?: { syncStartedAtMs?: number }
): Promise<CartSummaryResult> {
  const nowMs = Date.now();
  const rawStarted = Number(options?.syncStartedAtMs);
  const effectiveSyncStartMs =
    Number.isFinite(rawStarted) && rawStarted > 0 ? Math.min(Math.floor(rawStarted), nowMs) : nowMs;

  const clearedAtMs = await readUserCartClearedAtMs(db, userId);
  if (clearedAtMs > effectiveSyncStartMs) {
    const current = await getCartForUser(db, userId);
    return { ...current, staleSyncDiscarded: true };
  }

  if (Array.isArray(clientItems) && clientItems.length > 0) {
    const nowIso = new Date().toISOString();

    // Gộp trước các dòng trùng (productId + variantId) trong payload client
    const normalizedMap = new Map<
      string,
      {
        productId: string;
        vId: string | null;
        sellerId: string;
        qty: number;
        attrs: string | null;
        productName: string;
        priceCore: number;
        variantName: string | null;
        productType: string;
        weightGrams: number;
        coverUrl: string | null;
      }
    >();

    for (const rawItem of clientItems) {
      const cItem: any = rawItem;
      const productId = String(cItem?.productId || cItem?.product_id || '').trim();
      if (!productId) continue;
      const vIdRaw = cItem.variantId || cItem.variant_id || null;
      const vId = vIdRaw ? String(vIdRaw) : null;
      const dedupeKey = `${productId}::${vId || ''}`;
      const qty = Math.max(1, Number(cItem.quantity) || 1);
      const existingNorm = normalizedMap.get(dedupeKey);
      if (existingNorm) {
        existingNorm.qty += qty;
        continue;
      }
      normalizedMap.set(dedupeKey, {
        productId,
        vId,
        sellerId: String(cItem.sellerId || cItem.seller_id || 'seller_universal_mall'),
        qty,
        attrs: cItem.attributes ? JSON.stringify(cItem.attributes) : null,
        productName: String(cItem.productName || cItem.product_name || cItem.title || 'Sản phẩm'),
        priceCore: Number(cItem.priceCore ?? cItem.price_core ?? cItem.price ?? 0),
        variantName: cItem.variantName || cItem.variant_name || null,
        productType: String(cItem.productType || cItem.product_type || 'digital'),
        weightGrams: Number(cItem.weightGrams ?? cItem.weight_grams ?? 0),
        coverUrl: cItem.coverUrl || cItem.cover_url || cItem.image_url || null,
      });
    }

    if (normalizedMap.size > 0) {
      const existingRowsRes = await db
        .prepare('SELECT id, product_id, variant_id FROM cart_items WHERE user_id = ?')
        .bind(userId)
        .all<{ id: string; product_id: string; variant_id?: string | null }>();
      const existingIdMap = new Map<string, string>();
      for (const row of existingRowsRes?.results || []) {
        const key = `${row.product_id}::${row.variant_id || ''}`;
        if (!existingIdMap.has(key)) {
          existingIdMap.set(key, row.id);
        }
      }

      const guardJsonPath = getCartClearGuardJsonPath(userId);
      const makeGuardStmt = () =>
        db
          .prepare(
            `SELECT CASE
               WHEN COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), ?) AS INTEGER), 0) <= ?
               THEN 1
               ELSE json('{"stale_cart_sync_abort')
             END`
          )
          .bind(CART_CLEAR_GUARDS_KEY, guardJsonPath, effectiveSyncStartMs);

      const batchStmts: D1PreparedStatement[] = [makeGuardStmt()];

      let idx = 0;
      for (const [dedupeKey, item] of normalizedMap.entries()) {
        idx++;
        const existingId = existingIdMap.get(dedupeKey);
        if (existingId) {
          batchStmts.push(
            db
              .prepare('UPDATE cart_items SET quantity = quantity + ?, updated_at = ? WHERE id = ? AND user_id = ?')
              .bind(item.qty, nowIso, existingId, userId)
          );
        } else {
          const id = `cart_${nowMs.toString(36)}_${idx}_${Math.random().toString(36).substring(2, 7)}`;
          batchStmts.push(
            db
              .prepare(`
                INSERT INTO cart_items (
                  id, user_id, product_id, seller_id, product_name, price_core,
                  quantity, variant_id, variant_name, attributes_json,
                  product_type, weight_grams, cover_url, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `)
              .bind(
                id,
                userId,
                item.productId,
                item.sellerId,
                item.productName,
                item.priceCore,
                item.qty,
                item.vId,
                item.variantName,
                item.attrs,
                item.productType,
                item.weightGrams,
                item.coverUrl,
                nowIso,
                nowIso
              )
          );
        }
      }

      batchStmts.push(makeGuardStmt());

      try {
        await db.batch(batchStmts);
      } catch (err: any) {
        const msg = String(err?.message || err || '');
        const isGuardAbort = /malformed JSON|stale_cart_sync_abort|JSON/i.test(msg);
        const latestClearedAtMs = await readUserCartClearedAtMs(db, userId).catch(() => 0);
        if (isGuardAbort || latestClearedAtMs > effectiveSyncStartMs) {
          const current = await getCartForUser(db, userId);
          return { ...current, staleSyncDiscarded: true };
        }
        throw err;
      }
    }
  }

  return getCartForUser(db, userId);
}

/**
 * Thêm 1 sản phẩm vào giỏ hàng D1
 */
export async function addCartItem(
  db: D1Database,
  userId: string,
  item: ClientCartItem
): Promise<CartSummaryResult> {
  const vId = item.variantId || null;
  const sellerId = item.sellerId || 'seller_universal_mall';
  const qty = Math.max(1, Number(item.quantity) || 1);
  const nowIso = new Date().toISOString();
  const attrs = item.attributes ? JSON.stringify(item.attributes) : null;

  let existing: any = null;
  if (vId) {
    existing = await db
      .prepare('SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND variant_id = ? LIMIT 1')
      .bind(userId, item.productId, vId)
      .first<any>();
  } else {
    existing = await db
      .prepare('SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND (variant_id IS NULL OR variant_id = \'\') LIMIT 1')
      .bind(userId, item.productId)
      .first<any>();
  }

  if (existing) {
    await db
      .prepare('UPDATE cart_items SET quantity = quantity + ?, updated_at = ? WHERE id = ?')
      .bind(qty, nowIso, existing.id)
      .run();
  } else {
    const id = `cart_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO cart_items (
          id, user_id, product_id, seller_id, product_name, price_core,
          quantity, variant_id, variant_name, attributes_json,
          product_type, weight_grams, cover_url, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        id,
        userId,
        item.productId,
        sellerId,
        item.productName || 'Sản phẩm',
        item.priceCore || 0,
        qty,
        vId,
        item.variantName || null,
        attrs,
        item.productType || 'digital',
        item.weightGrams || 0,
        item.coverUrl || null,
        nowIso,
        nowIso
      )
      .run();
  }

  return getCartForUser(db, userId);
}

/**
 * Cập nhật số lượng của 1 sản phẩm trong giỏ D1
 */
export async function updateCartItemQuantity(
  db: D1Database,
  userId: string,
  productId: string,
  quantity: number,
  variantId?: string
): Promise<CartSummaryResult> {
  const vId = variantId || null;
  const nowIso = new Date().toISOString();

  if (quantity <= 0) {
    if (vId) {
      await db
        .prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND variant_id = ?')
        .bind(userId, productId, vId)
        .run();
    } else {
      await db
        .prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND (variant_id IS NULL OR variant_id = \'\')')
        .bind(userId, productId)
        .run();
    }
  } else {
    if (vId) {
      await db
        .prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND product_id = ? AND variant_id = ?')
        .bind(quantity, nowIso, userId, productId, vId)
        .run();
    } else {
      await db
        .prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND product_id = ? AND (variant_id IS NULL OR variant_id = \'\')')
        .bind(quantity, nowIso, userId, productId)
        .run();
    }
  }

  return getCartForUser(db, userId);
}

/**
 * Xóa 1 sản phẩm khỏi giỏ D1
 */
export async function removeCartItem(
  db: D1Database,
  userId: string,
  productId: string,
  variantId?: string
): Promise<CartSummaryResult> {
  return updateCartItemQuantity(db, userId, productId, 0, variantId);
}

/**
 * Xóa toàn bộ giỏ hàng của user nguyên tử trên D1 (db.batch()):
 * 1) Xóa toàn bộ cart_items của user
 * 2) Ghi dấu mốc clearedAtMs (kèm tự dọn TTL 5 phút) vào khóa wcg_cart_clear_guards_v1
 *    để chặn mọi yêu cầu POST /api/cart/sync đến trễ ghi lại món cũ
 * 3) Rào kiểm xác nhận COUNT(1) = 0 trước khi commit
 */
export async function clearCart(db: D1Database, userId: string): Promise<CartSummaryResult> {
  const clearedAtMs = Date.now();
  const guardKey = getCartClearGuardKey(userId);
  const guardJsonPath = getCartClearGuardJsonPath(userId);

  const existingGuards = await readCartClearGuardsMap(db);
  const cutoff = clearedAtMs - CART_CLEAR_GUARD_TTL_MS;
  const expiredPaths: string[] = [];
  for (const [k, ts] of Object.entries(existingGuards)) {
    if (k !== guardKey && ts < cutoff) {
      expiredPaths.push(`$."${k.replace(/[^a-zA-Z0-9_:-]/g, '_')}"`);
    }
  }

  const freshJson = JSON.stringify({ [guardKey]: clearedAtMs });
  let updateExpr: string;
  let updateBinds: any[];
  if (expiredPaths.length > 0) {
    const removePlaceholders = expiredPaths.map(() => '?').join(', ');
    updateExpr = `CASE
      WHEN json_valid(system_settings.value) AND json_type(system_settings.value) = 'object'
      THEN json_set(json_remove(system_settings.value, ${removePlaceholders}), ?, ?)
      ELSE excluded.value
    END`;
    updateBinds = [CART_CLEAR_GUARDS_KEY, freshJson, ...expiredPaths, guardJsonPath, clearedAtMs];
  } else {
    updateExpr = `CASE
      WHEN json_valid(system_settings.value) AND json_type(system_settings.value) = 'object'
      THEN json_set(system_settings.value, ?, ?)
      ELSE excluded.value
    END`;
    updateBinds = [CART_CLEAR_GUARDS_KEY, freshJson, guardJsonPath, clearedAtMs];
  }

  await db.batch([
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').bind(userId),
    db
      .prepare(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT(key) DO UPDATE SET
           value = ${updateExpr},
           updated_at = excluded.updated_at`
      )
      .bind(...updateBinds),
    db
      .prepare(
        `SELECT CASE
           WHEN (SELECT COUNT(1) FROM cart_items WHERE user_id = ?) = 0
           THEN 1
           ELSE json('{"clear_cart_not_empty_abort')
         END`
      )
      .bind(userId),
  ]);

  return { items: [], groups: [], totalCount: 0, subtotal: 0, clearedAtMs };
}
