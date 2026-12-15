import { ensureSchemaUpgrades } from '../../services/d1_service';
import { authenticateCaller, getSigningSecret } from '../../services/auth_service';
import {
  getCartForUser,
  clearCart,
  pruneOrphanCartItemsAtomic,
  isValidCartOpId,
  isValidCartVersion,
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
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Cart-Expected-Version, X-Idempotency-Key',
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
      `SELECT sp.id, sp.name, sp.cover_url, sp.status, sp.deleted_at, sp.fulfillment_mode,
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
    const isExternalLink = String(row.fulfillment_mode || '').trim().toUpperCase() === 'EXTERNAL_LINK';
    if (status !== 'APPROVED' || isDeleted || isExternalLink || isDeletedTestProductTitle(row.name)) {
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
  summary: CartSummaryResult,
  options?: { allowAtomicPrune?: boolean }
): Promise<CartSummaryResult> {
  const allowAtomicPrune = options?.allowAtomicPrune !== false;
  const preserveMeta = (base: CartSummaryResult, next: { items: ClientCartItem[]; groups: StoreCartGroup[]; totalCount: number; subtotal: number }): CartSummaryResult => ({
    ...base,
    items: next.items,
    groups: next.groups,
    totalCount: next.totalCount,
    subtotal: next.subtotal,
  });

  const rawItems = Array.isArray(summary?.items) ? summary.items : [];
  if (rawItems.length === 0) {
    return preserveMeta(summary, { items: [], groups: [], totalCount: 0, subtotal: 0 });
  }

  const productIds = Array.from(
    new Set(rawItems.map((i) => String(i.productId || '').trim()).filter(Boolean))
  );
  const liveMap = await loadLiveProductsMap(db, productIds);

  const orphanProductIds = new Set<string>();
  const validItems: ClientCartItem[] = [];

  for (const item of rawItems) {
    const pid = String(item.productId || '').trim();
    if (!pid || isDeletedTestProductTitle(item.productName) || !liveMap.has(pid)) {
      if (pid) orphanProductIds.add(pid);
      continue;
    }
    const liveInfo = liveMap.get(pid)!;
    // Presentation-only cover enrichment: never silently UPDATE cart_items during read paths
    const nextCover = liveInfo.coverUrl || item.coverUrl || undefined;
    validItems.push({
      ...item,
      coverUrl: nextCover,
      trustOwnerSellerId: liveInfo.trustOwnerSellerId,
      sellerStatus: liveInfo.sellerStatus,
      sellerVerified: liveInfo.sellerVerified,
      isOfficial: liveInfo.isOfficial,
    });
  }

  // Atomic version-bumped orphan pruning: keeps items & cart_version strictly aligned in 1 db.batch()
  if (orphanProductIds.size > 0 && allowAtomicPrune) {
    const prunedSummary = await pruneOrphanCartItemsAtomic(
      db,
      userId,
      Array.from(orphanProductIds),
      summary.cartVersion
    );
    return pruneAndHydrateCartSummary(
      db,
      userId,
      {
        ...summary,
        ...prunedSummary,
      },
      { allowAtomicPrune: false }
    );
  }

  const groups = rebuildCartGroups(validItems);
  const totalCount = validItems.reduce((sum, i) => sum + (i.quantity || 1), 0);
  const subtotal = validItems.reduce((sum, i) => sum + (i.priceCore || 0) * (i.quantity || 1), 0);

  return preserveMeta(summary, {
    items: validItems,
    groups,
    totalCount,
    subtotal,
  });
}

export function serializeCartSummaryFields(summary: CartSummaryResult) {
  return {
    items: summary.items,
    groups: summary.groups,
    totalCount: summary.totalCount,
    subtotal: summary.subtotal,
    cart_version: summary.cartVersion,
    last_clear_version: summary.lastClearVersion,
    cart_version_floor: summary.versionFloor ?? 0,
    cart_capabilities: {
      item_op_receipts: Boolean(summary.capabilities?.itemOpReceipts ?? true),
      version_floor: Boolean(summary.capabilities?.versionFloor ?? true),
    },
    ...(summary.ownerId ? { owner_id: summary.ownerId } : {}),
    ...(summary.clearOpStatus ? { clear_op_status: summary.clearOpStatus } : {}),
    ...(summary.clearOpAppliedVersion !== undefined ? { clear_op_applied_version: summary.clearOpAppliedVersion } : {}),
    ...(summary.mergeOpStatus ? { merge_op_status: summary.mergeOpStatus } : {}),
    ...(summary.mergeOpAppliedVersion !== undefined ? { merge_op_applied_version: summary.mergeOpAppliedVersion } : {}),
    ...(summary.mergeOpPayloadHash !== undefined ? { merge_op_payload_hash: summary.mergeOpPayloadHash } : {}),
    ...(summary.itemOpStatus ? { item_op_status: summary.itemOpStatus } : {}),
    ...(summary.itemOpAppliedVersion !== undefined ? { item_op_applied_version: summary.itemOpAppliedVersion } : {}),
    ...(summary.itemOpPayloadHash !== undefined ? { item_op_payload_hash: summary.itemOpPayloadHash } : {}),
    ...(summary.clearedAtMs !== undefined ? { cleared_at_ms: summary.clearedAtMs } : {}),
  };
}

export type ParsedOptionalItemOpIdResult =
  | { ok: true; opId?: string }
  | { ok: false; status: 400; errorCode: 'CART_ITEM_OP_INVALID'; message: string };

export function parseOptionalItemOpId(
  request: Request,
  bodyObj?: Record<string, unknown> | null
): ParsedOptionalItemOpIdResult {
  const url = new URL(request.url);
  const queryOp = url.searchParams.get('op_id');
  const headerOp = request.headers.get('X-Idempotency-Key');
  const bodyOp = bodyObj ? (bodyObj.op_id ?? bodyObj.opId) : undefined;

  const channels = [
    parseStrictOpIdChannel(bodyOp),
    parseStrictOpIdChannel(queryOp),
    parseStrictOpIdChannel(headerOp),
  ];

  if (channels.some((c) => !c.valid)) {
    return {
      ok: false,
      status: 400,
      errorCode: 'CART_ITEM_OP_INVALID',
      message: 'Mã thao tác giỏ hàng (op_id / X-Idempotency-Key) không đúng định dạng.',
    };
  }

  const presentOps = channels.filter((c) => c.present).map((c) => c.value!);
  if (new Set(presentOps).size > 1) {
    return {
      ok: false,
      status: 400,
      errorCode: 'CART_ITEM_OP_INVALID',
      message: 'Mã thao tác giỏ hàng (op_id) giữa body, query và header không khớp nhau.',
    };
  }

  return { ok: true, opId: presentOps[0] };
}

function parseStrictNonNegativeIntChannel(raw: unknown): { present: boolean; valid: boolean; value?: number } {
  if (raw === undefined || raw === null) return { present: false, valid: true };
  if (typeof raw === 'number') {
    return isValidCartVersion(raw) ? { present: true, valid: true, value: raw } : { present: true, valid: false };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { present: false, valid: true };
    if (!/^\d+$/.test(trimmed)) return { present: true, valid: false };
    const n = Number(trimmed);
    return isValidCartVersion(n) ? { present: true, valid: true, value: n } : { present: true, valid: false };
  }
  return { present: true, valid: false };
}

function parseStrictOpIdChannel(raw: unknown): { present: boolean; valid: boolean; value?: string } {
  if (raw === undefined || raw === null) return { present: false, valid: true };
  if (typeof raw !== 'string') return { present: true, valid: false };
  const trimmed = raw.trim();
  if (!trimmed) return { present: false, valid: true };
  return isValidCartOpId(trimmed) ? { present: true, valid: true, value: trimmed } : { present: true, valid: false };
}

export type ParsedStrictClearCartParams =
  | { ok: true; expectedVersion: number; clearOpId: string }
  | { ok: false; status: 400 | 428; outcome: 'invalid_request' | 'precondition_required'; errorCode: string; message: string; reloadRequired?: boolean };

export async function parseStrictClearCartParams(request: Request): Promise<ParsedStrictClearCartParams> {
  const url = new URL(request.url);
  const queryVer = url.searchParams.get('expected_version');
  const queryOp = url.searchParams.get('clear_op_id');
  const headerVer = request.headers.get('X-Cart-Expected-Version');
  const headerOp = request.headers.get('X-Idempotency-Key');

  let bodyObj: Record<string, unknown> | null = null;
  const rawBodyText = await request.text().catch(() => '');
  if (rawBodyText.trim().length > 0) {
    try {
      const parsed = JSON.parse(rawBodyText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          status: 400,
          outcome: 'invalid_request',
          errorCode: 'CART_CLEAR_INVALID_REQUEST',
          message: 'Payload DELETE /api/cart phải là JSON object hợp lệ.',
        };
      }
      bodyObj = parsed as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        status: 400,
        outcome: 'invalid_request',
        errorCode: 'CART_CLEAR_INVALID_REQUEST',
        message: 'Payload DELETE /api/cart không phải JSON hợp lệ.',
      };
    }
  }

  const verChannels = [
    parseStrictNonNegativeIntChannel(bodyObj?.expected_version),
    parseStrictNonNegativeIntChannel(queryVer),
    parseStrictNonNegativeIntChannel(headerVer),
  ];
  const opChannels = [
    parseStrictOpIdChannel(bodyObj?.clear_op_id),
    parseStrictOpIdChannel(queryOp),
    parseStrictOpIdChannel(headerOp),
  ];

  if (verChannels.some((c) => !c.valid) || opChannels.some((c) => !c.valid)) {
    return {
      ok: false,
      status: 400,
      outcome: 'invalid_request',
      errorCode: 'CART_CLEAR_INVALID_REQUEST',
      message: 'Phiên bản giỏ hàng hoặc mã thao tác xóa không đúng định dạng.',
    };
  }

  const presentVers = verChannels.filter((c) => c.present).map((c) => c.value!);
  const presentOps = opChannels.filter((c) => c.present).map((c) => c.value!);

  if (new Set(presentVers).size > 1 || new Set(presentOps).size > 1) {
    return {
      ok: false,
      status: 400,
      outcome: 'invalid_request',
      errorCode: 'CART_CLEAR_INVALID_REQUEST',
      message: 'Tham số phiên bản hoặc mã thao tác xóa giữa body, query và header không khớp nhau.',
    };
  }

  if (presentVers.length === 0 || presentOps.length === 0) {
    return {
      ok: false,
      status: 428,
      outcome: 'precondition_required',
      errorCode: 'CART_CLEAR_PRECONDITION_REQUIRED',
      reloadRequired: true,
      message: 'Phiên bản ứng dụng cũ thiếu phiên bản giỏ hàng hoặc mã thao tác xóa. Vui lòng tải lại trang để tiếp tục.',
    };
  }

  return {
    ok: true,
    expectedVersion: presentVers[0],
    clearOpId: presentOps[0],
  };
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/cart: Lấy toàn bộ giỏ hàng + phiên bản nhất quán của người dùng đang đăng nhập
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

    const url = new URL(request.url);
    const checkClearOpId = url.searchParams.get('check_clear_op_id') || undefined;
    const checkMergeOpId = url.searchParams.get('check_merge_op_id') || undefined;
    const checkItemOpId = url.searchParams.get('check_item_op_id') || undefined;

    const rawSummary = await getCartForUser(env.DB, authRes.member.id, {
      checkClearOpId,
      checkMergeOpId,
      checkItemOpId,
    });
    const summary = await pruneAndHydrateCartSummary(env.DB, authRes.member.id, rawSummary);

    return new Response(JSON.stringify({ success: true, ...serializeCartSummaryFields(summary) }), {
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
 * DELETE /api/cart: Làm trống toàn bộ giỏ hàng có điều kiện (BẮT BUỘC `expected_version` + `clear_op_id`)
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({
          success: false,
          outcome: 'rejected_before_write',
          error_code: 'DB_UNAVAILABLE',
          rollback_confirmed: true,
          message: 'D1 Database chưa cấu hình.',
        }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({
          success: false,
          outcome: 'unauthorized',
          error_code: 'CART_UNAUTHORIZED',
          message: 'Yêu cầu đăng nhập.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({
          success: false,
          outcome: 'unauthorized',
          error_code: 'CART_UNAUTHORIZED',
          message: 'Phiên đăng nhập không hợp lệ.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const parsed = await parseStrictClearCartParams(request);
    if (!parsed.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          outcome: parsed.outcome,
          error_code: parsed.errorCode,
          ...(parsed.reloadRequired ? { reload_required: true } : {}),
          message: parsed.message,
        }),
        { status: parsed.status, headers: CORS_HEADERS }
      );
    }

    const result = await clearCart(env.DB, authRes.member.id, {
      expectedVersion: parsed.expectedVersion,
      clearOpId: parsed.clearOpId,
    });

    if (!result.ok) {
      const hydrated = result.summary
        ? await pruneAndHydrateCartSummary(env.DB, authRes.member.id, result.summary, { allowAtomicPrune: false })
        : undefined;
      return new Response(
        JSON.stringify({
          success: false,
          outcome: result.outcome,
          error_code: result.errorCode,
          message: result.message,
          ...(result.reloadRequired ? { reload_required: true } : {}),
          ...(result.rollbackConfirmed ? { rollback_confirmed: true } : {}),
          ...(result.clearOpId ? { clear_op_id: result.clearOpId } : {}),
          batch_executed: false,
          ...(hydrated ? serializeCartSummaryFields(hydrated) : {}),
        }),
        { status: result.status, headers: CORS_HEADERS }
      );
    }

    const hydrated = await pruneAndHydrateCartSummary(env.DB, authRes.member.id, result.summary, {
      allowAtomicPrune: false,
    });

    return new Response(
      JSON.stringify({
        success: true,
        outcome: result.outcome,
        idempotent_replay: result.idempotentReplay,
        cart_changed_since_clear: result.cartChangedSinceClear,
        clear_op_id: result.clearOpId,
        batch_executed: result.batchExecuted,
        message: result.idempotentReplay
          ? 'Yêu cầu xóa giỏ hàng này đã được xử lý trước đó.'
          : 'Đã xóa toàn bộ giỏ hàng.',
        ...serializeCartSummaryFields(hydrated),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    // Unknown failure: do NOT assert rollback_confirmed so client must reconcile via GET /api/cart
    return new Response(
      JSON.stringify({
        success: false,
        outcome: 'unverified',
        error_code: 'CART_CLEAR_OUTCOME_UNKNOWN',
        rollback_confirmed: false,
        message: err?.message || 'Chưa xác nhận được kết quả xóa giỏ hàng. Vui lòng kiểm tra lại giỏ hàng.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
