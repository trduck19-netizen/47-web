/**
 * Cloudflare Edge Cart Service (Cart Sync API)
 * Quản lý giỏ hàng đa thiết bị, đồng bộ D1 cart_items theo chuẩn Universal Mall Multi-Store.
 *
 * Kiến trúc phiên bản máy chủ (Server-Issued Monotonic Version & Operation Receipts):
 * - Mỗi tài khoản có khóa trạng thái riêng `wcg_cart_state_v1:<userId>` (0 migration mới, không hết hạn TTL).
 * - Mọi phép đọc nhất quán dùng 1 câu SQL duy nhất (CTE state_row LEFT JOIN cart_items) để danh sách món
 *   và `cartVersion` luôn thuộc đúng 1 thời điểm (không thể trả món ở N kèm phiên bản N+1).
 * - Mọi thao tác ghi (`add`, `update`, `remove`, `prune`, `sync`, `clear`) chạy trong 1 `db.batch()` nguyên tử
 *   cùng bước tăng `version + 1` và rào kiểm vào/ra.
 * - Thao tác `clearCart` và `guest_login` merge dùng biên nhận theo mã thao tác (`wcg_cart_clear_op_v1:*`,
 *   `wcg_cart_merge_op_v1:*`) chèn thuần `INSERT` (không ON CONFLICT) bên trong cùng `db.batch()`,
 *   đảm bảo thực thi đúng 1 lần kể cả sau >5 thao tác khác, mất phản hồi hay gửi lặp tầng mạng.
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

/** Legacy shared clear-guards key kept exported for pre-upgrade compatibility inspection. */
export const CART_CLEAR_GUARDS_KEY = 'wcg_cart_clear_guards_v1';
export const CART_CLEAR_GUARD_TTL_MS = 5 * 60 * 1000;
export const CART_STATE_KEY_PREFIX = 'wcg_cart_state_v1:';
export const CART_CLEAR_OP_KEY_PREFIX = 'wcg_cart_clear_op_v1:';
export const CART_MERGE_OP_KEY_PREFIX = 'wcg_cart_merge_op_v1:';
export const CART_OP_ID_REGEX = /^[a-zA-Z0-9_.:-]{8,128}$/;

export interface UserCartVersionState {
  version: number;
  last_clear_version: number;
  last_clear_op_id: string | null;
  recent_clear_ops: string[];
  cleared_at_ms: number;
}

export interface CartSummaryResult {
  items: ClientCartItem[];
  groups: StoreCartGroup[];
  totalCount: number;
  subtotal: number;
  cartVersion: number;
  lastClearVersion: number;
  ownerId?: string;
  staleSyncDiscarded?: boolean;
  reconciliationRequired?: boolean;
  unmergedClientItemsCount?: number;
  mergeAlreadyApplied?: boolean;
  clearOpStatus?: 'applied' | 'not_found';
  clearOpAppliedVersion?: number | null;
  mergeOpStatus?: 'applied' | 'not_found';
  mergeOpAppliedVersion?: number | null;
  clearedAtMs?: number;
  batchExecuted?: boolean;
}

export type ClearCartServiceResult =
  | {
      ok: true;
      status: 200;
      outcome: 'cleared' | 'already_cleared';
      idempotentReplay: boolean;
      cartChangedSinceClear: boolean;
      clearOpId: string;
      batchExecuted: boolean;
      summary: CartSummaryResult;
    }
  | {
      ok: false;
      status: 400 | 409 | 428 | 500;
      outcome: 'invalid_request' | 'precondition_required' | 'conflict' | 'rejected_before_write';
      errorCode: string;
      message: string;
      reloadRequired?: boolean;
      rollbackConfirmed?: boolean;
      clearOpId?: string;
      batchExecuted: false;
      summary?: CartSummaryResult;
    };

export type SyncCartMergeIntent = 'sync' | 'guest_login';

export interface SyncCartOptions {
  baseVersion?: number | null;
  mergeIntent?: SyncCartMergeIntent;
  mergeOpId?: string | null;
  /** Legacy field ignored for version decisions (kept only for type backward compatibility). */
  syncStartedAtMs?: number;
}

export interface ClearCartOptions {
  expectedVersion: number;
  clearOpId: string;
}

export function sanitizeCartKeySegment(raw: string, maxLen = 96): string {
  const safe = String(raw || '').replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, maxLen);
  return safe || 'unknown';
}

export function getUserCartStateKey(userId: string): string {
  return `${CART_STATE_KEY_PREFIX}${sanitizeCartKeySegment(userId, 96)}`;
}

export function getCartClearOpReceiptKey(userId: string, clearOpId: string): string {
  return `${CART_CLEAR_OP_KEY_PREFIX}${sanitizeCartKeySegment(userId, 64)}:${sanitizeCartKeySegment(clearOpId, 128)}`;
}

export function getCartMergeOpReceiptKey(userId: string, mergeOpId: string): string {
  return `${CART_MERGE_OP_KEY_PREFIX}${sanitizeCartKeySegment(userId, 64)}:${sanitizeCartKeySegment(mergeOpId, 128)}`;
}

export function isValidCartOpId(raw: unknown): raw is string {
  return typeof raw === 'string' && CART_OP_ID_REGEX.test(raw.trim());
}

export function isValidCartVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 2_147_483_647;
}

function getLegacyClearGuardKey(userId: string): string {
  const safe = String(userId || '').replace(/[^a-zA-Z0-9_:-]/g, '_').slice(0, 96);
  return safe || 'unknown';
}

function parseUserCartStateJson(raw: string | null | undefined): UserCartVersionState {
  const fallback: UserCartVersionState = {
    version: 0,
    last_clear_version: 0,
    last_clear_op_id: null,
    recent_clear_ops: [],
    cleared_at_ms: 0,
  };
  if (!raw || typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    const version = isValidCartVersion(Number(parsed.version)) ? Number(parsed.version) : 0;
    const lastClearVersion = isValidCartVersion(Number(parsed.last_clear_version))
      ? Number(parsed.last_clear_version)
      : 0;
    const lastClearOpId =
      typeof parsed.last_clear_op_id === 'string' && parsed.last_clear_op_id.trim()
        ? parsed.last_clear_op_id.trim()
        : null;
    const recentClearOps = Array.isArray(parsed.recent_clear_ops)
      ? parsed.recent_clear_ops
          .map((v: unknown) => (typeof v === 'string' ? v.trim() : ''))
          .filter(Boolean)
          .slice(-5)
      : [];
    const clearedAtMs = Number.isFinite(Number(parsed.cleared_at_ms)) ? Math.max(0, Math.floor(Number(parsed.cleared_at_ms))) : 0;
    return {
      version,
      last_clear_version: lastClearVersion,
      last_clear_op_id: lastClearOpId,
      recent_clear_ops: recentClearOps,
      cleared_at_ms: clearedAtMs,
    };
  } catch {
    return fallback;
  }
}

function parseLegacyGuardClearedAtMs(legacyJson: string | null | undefined, userId: string): number {
  if (!legacyJson || typeof legacyJson !== 'string' || !legacyJson.trim()) return 0;
  try {
    const parsed = JSON.parse(legacyJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 0;
    const val = Number(parsed[getLegacyClearGuardKey(userId)]);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  } catch {
    return 0;
  }
}

function parseOpReceiptAppliedVersion(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    const v = Number(parsed?.applied_version);
    return isValidCartVersion(v) ? v : null;
  } catch {
    return null;
  }
}

export async function readUserCartClearedAtMs(db: D1Database, userId: string): Promise<number> {
  const stateKey = getUserCartStateKey(userId);
  const row = await db
    .prepare(
      `SELECT
         (SELECT value FROM system_settings WHERE key = ?) AS state_json,
         (SELECT value FROM system_settings WHERE key = ?) AS legacy_json`
    )
    .bind(stateKey, CART_CLEAR_GUARDS_KEY)
    .first<{ state_json?: string | null; legacy_json?: string | null }>();
  const state = parseUserCartStateJson(row?.state_json);
  const legacyMs = parseLegacyGuardClearedAtMs(row?.legacy_json, userId);
  return Math.max(state.cleared_at_ms, legacyMs);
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

interface ConsistentCartSnapshot {
  state: UserCartVersionState;
  hasExplicitStateRow: boolean;
  legacyClearedAtMs: number;
  clearReceiptJson: string | null;
  mergeReceiptJson: string | null;
  dbItems: DbCartItem[];
}

/**
 * Đọc nhất quán 100% danh sách món + phiên bản giỏ + biên nhận thao tác trong CÙNG 1 câu SQL duy nhất.
 * Kể cả khi `cart_items` rỗng, câu lệnh luôn trả đúng 1 dòng với `item_id = NULL` và `cartVersion` thật.
 */
async function readCartSnapshotConsistent(
  db: D1Database,
  userId: string,
  options?: { checkClearOpId?: string | null; checkMergeOpId?: string | null }
): Promise<ConsistentCartSnapshot> {
  const stateKey = getUserCartStateKey(userId);
  const clearReceiptKey =
    options?.checkClearOpId && isValidCartOpId(options.checkClearOpId)
      ? getCartClearOpReceiptKey(userId, options.checkClearOpId.trim())
      : '__none_clear_receipt__';
  const mergeReceiptKey =
    options?.checkMergeOpId && isValidCartOpId(options.checkMergeOpId)
      ? getCartMergeOpReceiptKey(userId, options.checkMergeOpId.trim())
      : '__none_merge_receipt__';

  const res = await db
    .prepare(
      `WITH state_row AS (
         SELECT
           (SELECT value FROM system_settings WHERE key = ?) AS state_json,
           (SELECT value FROM system_settings WHERE key = ?) AS legacy_guards_json,
           (SELECT value FROM system_settings WHERE key = ?) AS clear_receipt_json,
           (SELECT value FROM system_settings WHERE key = ?) AS merge_receipt_json
       )
       SELECT
         sr.state_json,
         sr.legacy_guards_json,
         sr.clear_receipt_json,
         sr.merge_receipt_json,
         ci.id AS item_id,
         ci.user_id,
         ci.product_id,
         ci.seller_id,
         ci.product_name,
         ci.price_core,
         ci.quantity,
         ci.variant_id,
         ci.variant_name,
         ci.attributes_json,
         ci.product_type,
         ci.weight_grams,
         ci.cover_url,
         ci.created_at,
         ci.updated_at
       FROM state_row sr
       LEFT JOIN cart_items ci ON ci.user_id = ?
       ORDER BY ci.updated_at DESC`
    )
    .bind(stateKey, CART_CLEAR_GUARDS_KEY, clearReceiptKey, mergeReceiptKey, userId)
    .all<any>();

  const rows = res?.results || [];
  const first = rows[0] || {};
  const hasExplicitStateRow = typeof first.state_json === 'string' && first.state_json.trim().length > 0;
  const state = parseUserCartStateJson(first.state_json);
  const legacyClearedAtMs = parseLegacyGuardClearedAtMs(first.legacy_guards_json, userId);
  const clearReceiptJson = typeof first.clear_receipt_json === 'string' ? first.clear_receipt_json : null;
  const mergeReceiptJson = typeof first.merge_receipt_json === 'string' ? first.merge_receipt_json : null;

  const dbItems: DbCartItem[] = [];
  for (const r of rows) {
    if (!r.item_id) continue;
    dbItems.push({
      id: r.item_id,
      user_id: r.user_id,
      product_id: r.product_id,
      seller_id: r.seller_id,
      product_name: r.product_name,
      price_core: Number(r.price_core || 0),
      quantity: Number(r.quantity || 1),
      variant_id: r.variant_id ?? null,
      variant_name: r.variant_name ?? null,
      attributes_json: r.attributes_json ?? null,
      product_type: r.product_type ?? null,
      weight_grams: Number(r.weight_grams || 0),
      cover_url: r.cover_url ?? null,
      created_at: r.created_at,
      updated_at: r.updated_at,
    });
  }

  return {
    state,
    hasExplicitStateRow,
    legacyClearedAtMs,
    clearReceiptJson,
    mergeReceiptJson,
    dbItems,
  };
}

async function buildSummaryFromSnapshot(
  db: D1Database,
  userId: string,
  snap: ConsistentCartSnapshot,
  options?: { checkClearOpId?: string | null; checkMergeOpId?: string | null }
): Promise<CartSummaryResult> {
  const sellerIds = Array.from(new Set(snap.dbItems.map((i) => i.seller_id).filter(Boolean)));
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
      // Fallback nếu bảng sellers chưa có trong test tối giản
    }
  }

  const items = snap.dbItems.map((i) => toClientItem(i, sellerMap));
  const groups = groupCartItems(items);
  const totalCount = items.reduce((sum, i) => sum + (i.quantity || 1), 0);
  const subtotal = items.reduce((sum, i) => sum + (i.priceCore || 0) * (i.quantity || 1), 0);

  const summary: CartSummaryResult = {
    items,
    groups,
    totalCount,
    subtotal,
    cartVersion: snap.state.version,
    lastClearVersion: snap.state.last_clear_version,
    ownerId: userId,
    clearedAtMs: Math.max(snap.state.cleared_at_ms, snap.legacyClearedAtMs),
  };

  if (options?.checkClearOpId && isValidCartOpId(options.checkClearOpId)) {
    const appliedVer = parseOpReceiptAppliedVersion(snap.clearReceiptJson);
    summary.clearOpStatus = snap.clearReceiptJson !== null ? 'applied' : 'not_found';
    summary.clearOpAppliedVersion = appliedVer;
  }
  if (options?.checkMergeOpId && isValidCartOpId(options.checkMergeOpId)) {
    const appliedVer = parseOpReceiptAppliedVersion(snap.mergeReceiptJson);
    summary.mergeOpStatus = snap.mergeReceiptJson !== null ? 'applied' : 'not_found';
    summary.mergeOpAppliedVersion = appliedVer;
  }

  return summary;
}

function makeVersionMatchBarrier(db: D1Database, stateKey: string, expectedVersion: number, abortTag: string) {
  return db
    .prepare(
      `SELECT CASE
         WHEN COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.version') AS INTEGER), 0) = ?
         THEN 1
         ELSE json('{"${abortTag}')
       END`
    )
    .bind(stateKey, expectedVersion);
}

function makeStateUpsertStmt(
  db: D1Database,
  stateKey: string,
  nextState: UserCartVersionState,
  nowIso: string
) {
  return db
    .prepare(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         updated_at = excluded.updated_at`
    )
    .bind(stateKey, JSON.stringify(nextState), nowIso);
}

function isBatchBarrierOrUniqueError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  return /malformed JSON|UNIQUE constraint|PRIMARY KEY|cart_version_conflict|cart_clear_conflict|cart_merge_conflict|cart_sync_conflict|cart_prune_conflict|cart_mutation_conflict/i.test(
    msg
  );
}

/**
 * Lấy toàn bộ giỏ hàng + phiên bản nhất quán của user trong 1 câu SQL duy nhất (thuần đọc).
 */
export async function getCartForUser(
  db: D1Database,
  userId: string,
  options?: { checkClearOpId?: string | null; checkMergeOpId?: string | null }
): Promise<CartSummaryResult> {
  const snap = await readCartSnapshotConsistent(db, userId, options);
  return buildSummaryFromSnapshot(db, userId, snap, options);
}

/**
 * Dọn các sản phẩm mồ côi nguyên tử cùng với bước tăng `cart_version + 1` (CAS theo `observedVersion`).
 * Không bao giờ xóa mồ côi ngoài giao dịch mà bỏ sót tăng phiên bản.
 */
export async function pruneOrphanCartItemsAtomic(
  db: D1Database,
  userId: string,
  orphanProductIds: string[],
  observedVersion: number
): Promise<CartSummaryResult> {
  const uniqueOrphans = Array.from(new Set(orphanProductIds.map((s) => String(s || '').trim()).filter(Boolean)));
  if (uniqueOrphans.length === 0) {
    return getCartForUser(db, userId);
  }

  const stateKey = getUserCartStateKey(userId);
  const nowIso = new Date().toISOString();

  for (let attempt = 0; attempt < 2; attempt++) {
    const snap = await readCartSnapshotConsistent(db, userId);
    const baseVersion = attempt === 0 ? observedVersion : snap.state.version;
    const stillPresentOrphans = uniqueOrphans.filter((pid) => snap.dbItems.some((item) => item.product_id === pid));
    if (stillPresentOrphans.length === 0) {
      return buildSummaryFromSnapshot(db, userId, snap);
    }

    const nextVersion = baseVersion + 1;
    const nextState: UserCartVersionState = {
      ...snap.state,
      version: nextVersion,
    };
    const placeholders = stillPresentOrphans.map(() => '?').join(',');

    try {
      await db.batch([
        makeVersionMatchBarrier(db, stateKey, baseVersion, 'cart_prune_conflict_abort'),
        db
          .prepare(`DELETE FROM cart_items WHERE user_id = ? AND product_id IN (${placeholders})`)
          .bind(userId, ...stillPresentOrphans),
        makeStateUpsertStmt(db, stateKey, nextState, nowIso),
        makeVersionMatchBarrier(db, stateKey, nextVersion, 'cart_prune_exit_abort'),
      ]);
      const fresh = await readCartSnapshotConsistent(db, userId);
      return { ...(await buildSummaryFromSnapshot(db, userId, fresh)), batchExecuted: true };
    } catch (err) {
      if (isBatchBarrierOrUniqueError(err) && attempt === 0) {
        continue;
      }
      throw err;
    }
  }

  return getCartForUser(db, userId);
}

/**
 * Chuẩn hóa danh sách món client trước khi gộp vào `cart_items`.
 */
function normalizeClientCartItems(clientItems: ClientCartItem[]) {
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
  return normalizedMap;
}

function buildMergeItemStatements(
  db: D1Database,
  userId: string,
  existingItems: DbCartItem[],
  normalizedMap: ReturnType<typeof normalizeClientCartItems>,
  nowMs: number,
  nowIso: string
): D1PreparedStatement[] {
  const existingIdMap = new Map<string, string>();
  for (const row of existingItems) {
    const key = `${row.product_id}::${row.variant_id || ''}`;
    if (!existingIdMap.has(key)) {
      existingIdMap.set(key, row.id);
    }
  }

  const stmts: D1PreparedStatement[] = [];
  let idx = 0;
  for (const [dedupeKey, item] of normalizedMap.entries()) {
    idx++;
    const existingId = existingIdMap.get(dedupeKey);
    if (existingId) {
      stmts.push(
        db
          .prepare('UPDATE cart_items SET quantity = quantity + ?, updated_at = ? WHERE id = ? AND user_id = ?')
          .bind(item.qty, nowIso, existingId, userId)
      );
    } else {
      const id = `cart_${nowMs.toString(36)}_${idx}_${Math.random().toString(36).substring(2, 7)}`;
      stmts.push(
        db
          .prepare(
            `INSERT INTO cart_items (
               id, user_id, product_id, seller_id, product_name, price_core,
               quantity, variant_id, variant_name, attributes_json,
               product_type, weight_grams, cover_url, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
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
  return stmts;
}

/**
 * Đồng bộ giỏ hàng từ Client vào D1 theo phiên bản máy chủ (KHÔNG phụ thuộc đồng hồ máy khách / TTL):
 * 1) Danh sách rỗng -> thuần đọc, GIỮ NGUYÊN `cartVersion`.
 * 2) `mergeIntent === 'guest_login'` -> gộp giỏ khách có chủ đích đúng 1 lần theo biên nhận `wcg_cart_merge_op_v1:*`.
 * 3) Đồng bộ có `baseVersion` hợp lệ -> chỉ gộp khi `baseVersion === serverVersion` (và chưa bị xóa trước nâng cấp),
 *    chạy trong 1 `db.batch()` kèm rào kiểm nguyên tử và tăng `version + 1`.
 * 4) Payload thiếu `baseVersion` & không phải `guest_login` (client cũ / chưa chứng minh nguồn giỏ) ->
 *    KHÔNG tự gộp (kể cả khi `version === 0` sau nâng cấp); trả giỏ hiện hành với `staleSyncDiscarded: true, reconciliationRequired: true`.
 */
export async function syncCartForUser(
  db: D1Database,
  userId: string,
  clientItems: ClientCartItem[],
  options?: SyncCartOptions
): Promise<CartSummaryResult> {
  const mergeIntent: SyncCartMergeIntent = options?.mergeIntent === 'guest_login' ? 'guest_login' : 'sync';
  const mergeOpId = typeof options?.mergeOpId === 'string' ? options.mergeOpId.trim() : '';
  const hasBaseVersion = options?.baseVersion !== undefined && options?.baseVersion !== null;
  const baseVersion = hasBaseVersion ? Number(options?.baseVersion) : null;

  const normalizedMap = Array.isArray(clientItems) ? normalizeClientCartItems(clientItems) : normalizeClientCartItems([]);

  // 1. Hydrate rỗng -> thuần đọc, giữ nguyên cartVersion
  if (normalizedMap.size === 0) {
    const snap = await readCartSnapshotConsistent(db, userId, {
      checkMergeOpId: mergeIntent === 'guest_login' && isValidCartOpId(mergeOpId) ? mergeOpId : null,
    });
    return { ...(await buildSummaryFromSnapshot(db, userId, snap)), batchExecuted: false };
  }

  const stateKey = getUserCartStateKey(userId);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 2. Đường gộp giỏ khách có chủ đích khi vừa đăng nhập (exactly-once bằng receipt row)
  if (mergeIntent === 'guest_login') {
    if (!isValidCartOpId(mergeOpId)) {
      throw new Error('CART_MERGE_OP_ID_REQUIRED: Guest cart merge requires a valid merge_op_id.');
    }
    const receiptKey = getCartMergeOpReceiptKey(userId, mergeOpId);

    for (let attempt = 0; attempt < 3; attempt++) {
      const snap = await readCartSnapshotConsistent(db, userId, { checkMergeOpId: mergeOpId });
      if (snap.mergeReceiptJson !== null) {
        return {
          ...(await buildSummaryFromSnapshot(db, userId, snap, { checkMergeOpId: mergeOpId })),
          mergeAlreadyApplied: true,
          batchExecuted: false,
        };
      }

      const observedVersion = snap.state.version;
      const nextVersion = observedVersion + 1;
      const nextState: UserCartVersionState = {
        ...snap.state,
        version: nextVersion,
      };
      const receiptValue = JSON.stringify({
        op_id: mergeOpId,
        applied_version: nextVersion,
        base_version: observedVersion,
        item_count: normalizedMap.size,
        merged_at_ms: nowMs,
      });

      const batchStmts: D1PreparedStatement[] = [
        db
          .prepare(
            `SELECT CASE
               WHEN COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.version') AS INTEGER), 0) = ?
                AND NOT EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
               THEN 1
               ELSE json('{"cart_merge_conflict_abort')
             END`
          )
          .bind(stateKey, observedVersion, receiptKey),
        // Pure INSERT (no ON CONFLICT): guarantees exactly-once even under concurrent 2-tab login
        db
          .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
          .bind(receiptKey, receiptValue, nowIso),
        ...buildMergeItemStatements(db, userId, snap.dbItems, normalizedMap, nowMs, nowIso),
        makeStateUpsertStmt(db, stateKey, nextState, nowIso),
        db
          .prepare(
            `SELECT CASE
               WHEN COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.version') AS INTEGER), 0) = ?
                AND EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
               THEN 1
               ELSE json('{"cart_merge_exit_abort')
             END`
          )
          .bind(stateKey, nextVersion, receiptKey),
      ];

      try {
        await db.batch(batchStmts);
        const fresh = await readCartSnapshotConsistent(db, userId, { checkMergeOpId: mergeOpId });
        return {
          ...(await buildSummaryFromSnapshot(db, userId, fresh, { checkMergeOpId: mergeOpId })),
          mergeAlreadyApplied: false,
          batchExecuted: true,
        };
      } catch (err) {
        if (isBatchBarrierOrUniqueError(err)) {
          const checkSnap = await readCartSnapshotConsistent(db, userId, { checkMergeOpId: mergeOpId });
          if (checkSnap.mergeReceiptJson !== null) {
            return {
              ...(await buildSummaryFromSnapshot(db, userId, checkSnap, { checkMergeOpId: mergeOpId })),
              mergeAlreadyApplied: true,
              batchExecuted: false,
            };
          }
          if (attempt < 2) continue;
        }
        throw err;
      }
    }

    const finalSnap = await readCartSnapshotConsistent(db, userId, { checkMergeOpId: mergeOpId });
    return {
      ...(await buildSummaryFromSnapshot(db, userId, finalSnap, { checkMergeOpId: mergeOpId })),
      staleSyncDiscarded: true,
      batchExecuted: false,
    };
  }

  // 3. Payload cũ / thiếu phiên bản & không chứng minh được là giỏ khách -> KHÔNG gộp tự động (kể cả khi version === 0 sau nâng cấp)
  if (!hasBaseVersion || !isValidCartVersion(baseVersion)) {
    const snap = await readCartSnapshotConsistent(db, userId);
    return {
      ...(await buildSummaryFromSnapshot(db, userId, snap)),
      staleSyncDiscarded: true,
      reconciliationRequired: true,
      unmergedClientItemsCount: normalizedMap.size,
      batchExecuted: false,
    };
  }

  // 4. Đồng bộ có phiên bản máy chủ (`baseVersion` hợp lệ, hoàn toàn không phụ thuộc đồng hồ client hay TTL)
  const snap = await readCartSnapshotConsistent(db, userId);
  const preUpgradeLegacyCleared = !snap.hasExplicitStateRow && snap.legacyClearedAtMs > 0;
  if (preUpgradeLegacyCleared || snap.state.version !== baseVersion) {
    return {
      ...(await buildSummaryFromSnapshot(db, userId, snap)),
      staleSyncDiscarded: true,
      batchExecuted: false,
    };
  }

  const nextVersion = baseVersion + 1;
  const nextState: UserCartVersionState = {
    ...snap.state,
    version: nextVersion,
  };

  const batchStmts: D1PreparedStatement[] = [
    makeVersionMatchBarrier(db, stateKey, baseVersion, 'cart_sync_conflict_abort'),
    ...buildMergeItemStatements(db, userId, snap.dbItems, normalizedMap, nowMs, nowIso),
    makeStateUpsertStmt(db, stateKey, nextState, nowIso),
    makeVersionMatchBarrier(db, stateKey, nextVersion, 'cart_sync_exit_abort'),
  ];

  try {
    await db.batch(batchStmts);
    const fresh = await readCartSnapshotConsistent(db, userId);
    return { ...(await buildSummaryFromSnapshot(db, userId, fresh)), batchExecuted: true };
  } catch (err) {
    if (isBatchBarrierOrUniqueError(err)) {
      const fresh = await readCartSnapshotConsistent(db, userId);
      return {
        ...(await buildSummaryFromSnapshot(db, userId, fresh)),
        staleSyncDiscarded: true,
        batchExecuted: false,
      };
    }
    throw err;
  }
}

/**
 * Thêm 1 sản phẩm vào giỏ hàng D1 (tăng `cartVersion + 1` trong cùng 1 `db.batch()` nguyên tử).
 */
export async function addCartItem(
  db: D1Database,
  userId: string,
  item: ClientCartItem
): Promise<CartSummaryResult> {
  const vId = item.variantId || null;
  const sellerId = item.sellerId || 'seller_universal_mall';
  const qty = Math.max(1, Number(item.quantity) || 1);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const attrs = item.attributes ? JSON.stringify(item.attributes) : null;
  const stateKey = getUserCartStateKey(userId);

  for (let attempt = 0; attempt < 3; attempt++) {
    const snap = await readCartSnapshotConsistent(db, userId);
    const baseVersion = snap.state.version;
    const nextVersion = baseVersion + 1;
    const nextState: UserCartVersionState = {
      ...snap.state,
      version: nextVersion,
    };

    const existing = snap.dbItems.find((row) =>
      vId
        ? row.product_id === item.productId && row.variant_id === vId
        : row.product_id === item.productId && (!row.variant_id || row.variant_id === '')
    );

    const mutateStmt = existing
      ? db
          .prepare('UPDATE cart_items SET quantity = quantity + ?, updated_at = ? WHERE id = ? AND user_id = ?')
          .bind(qty, nowIso, existing.id, userId)
      : db
          .prepare(
            `INSERT INTO cart_items (
               id, user_id, product_id, seller_id, product_name, price_core,
               quantity, variant_id, variant_name, attributes_json,
               product_type, weight_grams, cover_url, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            `cart_${nowMs.toString(36)}_${Math.random().toString(36).substring(2, 7)}`,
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
          );

    try {
      await db.batch([
        makeVersionMatchBarrier(db, stateKey, baseVersion, 'cart_mutation_conflict_abort'),
        mutateStmt,
        makeStateUpsertStmt(db, stateKey, nextState, nowIso),
        makeVersionMatchBarrier(db, stateKey, nextVersion, 'cart_mutation_exit_abort'),
      ]);
      const fresh = await readCartSnapshotConsistent(db, userId);
      return { ...(await buildSummaryFromSnapshot(db, userId, fresh)), batchExecuted: true };
    } catch (err) {
      if (isBatchBarrierOrUniqueError(err) && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  return getCartForUser(db, userId);
}

/**
 * Cập nhật số lượng (hoặc xóa nếu <= 0) 1 sản phẩm trong giỏ D1 nguyên tử kèm tăng `cartVersion + 1`.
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
  const stateKey = getUserCartStateKey(userId);

  for (let attempt = 0; attempt < 3; attempt++) {
    const snap = await readCartSnapshotConsistent(db, userId);
    const baseVersion = snap.state.version;
    const nextVersion = baseVersion + 1;
    const nextState: UserCartVersionState = {
      ...snap.state,
      version: nextVersion,
    };

    const mutateStmt =
      quantity <= 0
        ? vId
          ? db
              .prepare('DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND variant_id = ?')
              .bind(userId, productId, vId)
          : db
              .prepare("DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND (variant_id IS NULL OR variant_id = '')")
              .bind(userId, productId)
        : vId
          ? db
              .prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND product_id = ? AND variant_id = ?')
              .bind(quantity, nowIso, userId, productId, vId)
          : db
              .prepare("UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND product_id = ? AND (variant_id IS NULL OR variant_id = '')")
              .bind(quantity, nowIso, userId, productId);

    try {
      await db.batch([
        makeVersionMatchBarrier(db, stateKey, baseVersion, 'cart_mutation_conflict_abort'),
        mutateStmt,
        makeStateUpsertStmt(db, stateKey, nextState, nowIso),
        makeVersionMatchBarrier(db, stateKey, nextVersion, 'cart_mutation_exit_abort'),
      ]);
      const fresh = await readCartSnapshotConsistent(db, userId);
      return { ...(await buildSummaryFromSnapshot(db, userId, fresh)), batchExecuted: true };
    } catch (err) {
      if (isBatchBarrierOrUniqueError(err) && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  return getCartForUser(db, userId);
}

/**
 * Xóa 1 sản phẩm khỏi giỏ D1 nguyên tử kèm tăng `cartVersion + 1`.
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
 * Xóa toàn bộ giỏ hàng có điều kiện (`expectedVersion` + `clearOpId` BẮT BUỘC) trong 1 `db.batch()` nguyên tử:
 * - Thiếu `expectedVersion` hoặc `clearOpId` -> trả `428 CART_CLEAR_PRECONDITION_REQUIRED` (`0` xóa).
 * - Sai định dạng -> trả `400 CART_CLEAR_INVALID_REQUEST` (`0` xóa).
 * - Đã có biên nhận `wcg_cart_clear_op_v1:<userId>:<clearOpId>` -> trả `200 already_cleared (idempotentReplay: true)`
 *   mà KHÔNG xóa `cart_items` (bảo toàn 100% món mới được thêm sau lần xóa gốc).
 * - Lệch `expectedVersion` (kể cả khi mã thao tác cũ đã qua >5 lần xóa khác) -> trả `409 CART_VERSION_CONFLICT` (`0` xóa)
 *   kèm ảnh chụp nhất quán hiện hành của giỏ.
 * - Hợp lệ -> chèn thuần biên nhận `INSERT`, xóa `cart_items`, tăng `version = expectedVersion + 1` và đặt `last_clear_version`
 *   trong cùng 1 `db.batch()` kèm rào kiểm vào & ra.
 */
export async function clearCart(
  db: D1Database,
  userId: string,
  options?: Partial<ClearCartOptions>
): Promise<ClearCartServiceResult> {
  const hasExpectedVersion = options?.expectedVersion !== undefined && options?.expectedVersion !== null;
  const hasClearOpId = options?.clearOpId !== undefined && options?.clearOpId !== null && String(options.clearOpId).trim() !== '';

  if (!hasExpectedVersion || !hasClearOpId) {
    return {
      ok: false,
      status: 428,
      outcome: 'precondition_required',
      errorCode: 'CART_CLEAR_PRECONDITION_REQUIRED',
      reloadRequired: true,
      message: 'Thiếu phiên bản giỏ hàng hoặc mã thao tác xóa. Vui lòng tải lại trang rồi thử lại.',
      batchExecuted: false,
    };
  }

  const expectedVersion = Number(options.expectedVersion);
  const clearOpId = String(options.clearOpId).trim();

  if (!isValidCartVersion(expectedVersion) || !isValidCartOpId(clearOpId)) {
    return {
      ok: false,
      status: 400,
      outcome: 'invalid_request',
      errorCode: 'CART_CLEAR_INVALID_REQUEST',
      message: 'Phiên bản giỏ hàng hoặc mã thao tác xóa không đúng định dạng.',
      batchExecuted: false,
    };
  }

  const stateKey = getUserCartStateKey(userId);
  const receiptKey = getCartClearOpReceiptKey(userId, clearOpId);

  const snap = await readCartSnapshotConsistent(db, userId, { checkClearOpId: clearOpId });

  // 1. Biên nhận thao tác đã tồn tại -> replay an toàn, TUYỆT ĐỐI KHÔNG xóa món mới
  if (snap.clearReceiptJson !== null) {
    const currentSummary = await buildSummaryFromSnapshot(db, userId, snap, { checkClearOpId: clearOpId });
    return {
      ok: true,
      status: 200,
      outcome: 'already_cleared',
      idempotentReplay: true,
      cartChangedSinceClear: currentSummary.items.length > 0,
      clearOpId,
      batchExecuted: false,
      summary: { ...currentSummary, batchExecuted: false },
    };
  }

  // 2. Lệch phiên bản (Tab khác đã thêm/sửa/xóa món) -> trả 409 kèm giỏ hiện hành, 0 dòng bị xóa
  if (snap.state.version !== expectedVersion) {
    const currentSummary = await buildSummaryFromSnapshot(db, userId, snap, { checkClearOpId: clearOpId });
    return {
      ok: false,
      status: 409,
      outcome: 'conflict',
      errorCode: 'CART_VERSION_CONFLICT',
      message: 'Giỏ hàng đã thay đổi từ một phiên khác. Vui lòng kiểm tra lại giỏ hàng trước khi xóa.',
      clearOpId,
      batchExecuted: false,
      summary: { ...currentSummary, batchExecuted: false },
    };
  }

  const clearedAtMs = Date.now();
  const nowIso = new Date(clearedAtMs).toISOString();
  const nextVersion = expectedVersion + 1;
  const recentClearOps = [...snap.state.recent_clear_ops.filter((id) => id !== clearOpId), clearOpId].slice(-5);
  const nextState: UserCartVersionState = {
    version: nextVersion,
    last_clear_version: nextVersion,
    last_clear_op_id: clearOpId,
    recent_clear_ops: recentClearOps,
    cleared_at_ms: clearedAtMs,
  };
  const receiptValue = JSON.stringify({
    op_id: clearOpId,
    applied_version: nextVersion,
    base_version: expectedVersion,
    cleared_at_ms: clearedAtMs,
  });

  try {
    await db.batch([
      db
        .prepare(
          `SELECT CASE
             WHEN COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.version') AS INTEGER), 0) = ?
              AND NOT EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
             THEN 1
             ELSE json('{"cart_clear_conflict_abort')
           END`
        )
        .bind(stateKey, expectedVersion, receiptKey),
      // Pure INSERT receipt (no ON CONFLICT) -> guarantees atomic exactly-once execution
      db
        .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
        .bind(receiptKey, receiptValue, nowIso),
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').bind(userId),
      makeStateUpsertStmt(db, stateKey, nextState, nowIso),
      db
        .prepare(
          `SELECT CASE
             WHEN (SELECT COUNT(1) FROM cart_items WHERE user_id = ?) = 0
              AND COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.version') AS INTEGER), 0) = ?
              AND EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
             THEN 1
             ELSE json('{"clear_cart_exit_abort')
           END`
        )
        .bind(userId, stateKey, nextVersion, receiptKey),
    ]);
  } catch (err: any) {
    if (isBatchBarrierOrUniqueError(err)) {
      const freshSnap = await readCartSnapshotConsistent(db, userId, { checkClearOpId: clearOpId });
      const freshSummary = await buildSummaryFromSnapshot(db, userId, freshSnap, { checkClearOpId: clearOpId });
      if (freshSnap.clearReceiptJson !== null) {
        return {
          ok: true,
          status: 200,
          outcome: 'already_cleared',
          idempotentReplay: true,
          cartChangedSinceClear: freshSummary.items.length > 0,
          clearOpId,
          batchExecuted: false,
          summary: { ...freshSummary, batchExecuted: false },
        };
      }
      return {
        ok: false,
        status: 409,
        outcome: 'conflict',
        errorCode: 'CART_VERSION_CONFLICT',
        message: 'Giỏ hàng đã thay đổi ngay trước khi xóa. Vui lòng kiểm tra lại giỏ hàng.',
        clearOpId,
        batchExecuted: false,
        summary: { ...freshSummary, batchExecuted: false },
      };
    }

    // Confirmed pre-commit / rolled-back DB error: verify version did not advance and no receipt persisted
    let rollbackConfirmed = false;
    try {
      const verifySnap = await readCartSnapshotConsistent(db, userId, { checkClearOpId: clearOpId });
      if (verifySnap.clearReceiptJson === null && verifySnap.state.version === expectedVersion) {
        rollbackConfirmed = true;
      }
    } catch {
      rollbackConfirmed = false;
    }

    if (rollbackConfirmed) {
      return {
        ok: false,
        status: 500,
        outcome: 'rejected_before_write',
        errorCode: 'CART_CLEAR_REJECTED',
        rollbackConfirmed: true,
        message: err?.message || 'D1 từ chối lệnh xóa giỏ hàng; toàn bộ dữ liệu được giữ nguyên.',
        clearOpId,
        batchExecuted: false,
      };
    }

    // Unknown persistence outcome -> throw so API layer returns opaque 500 triggering client GET reconciliation
    throw err;
  }

  return {
    ok: true,
    status: 200,
    outcome: 'cleared',
    idempotentReplay: false,
    cartChangedSinceClear: false,
    clearOpId,
    batchExecuted: true,
    summary: {
      items: [],
      groups: [],
      totalCount: 0,
      subtotal: 0,
      cartVersion: nextVersion,
      lastClearVersion: nextVersion,
      ownerId: userId,
      clearOpStatus: 'applied',
      clearOpAppliedVersion: nextVersion,
      clearedAtMs,
      batchExecuted: true,
    },
  };
}
