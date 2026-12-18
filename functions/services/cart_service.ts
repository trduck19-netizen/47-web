import { secureRandomFloat } from './secure_random';
/**
 * Cloudflare Edge Cart Service (Cart Sync API)
 * Multi-device shopping cart service synced via D1 cart_items for Universal Mall Multi-Store.
 *
 * Server-Issued Monotonic Version & Operation Receipts Architecture:
 * - Each account has a dedicated state key `wcg_cart_state_v1:<userId>` (0 new migrations, no TTL expiry).
 * - Every consistent read uses a single SQL statement (CTE state_row LEFT JOIN cart_items) so items
 *   and `cartVersion` always reflect the exact same point in time (never items@N with version@N+1).
 * - Every write (`add`, `update`, `remove`, `prune`, `sync`, `clear`) runs in one atomic `db.batch()`
 *   alongside `version + 1` increment and pre/post-condition guards.
 * - `clearCart` and `guest_login` merge use operation receipts (`wcg_cart_clear_op_v1:*`,
 *   `wcg_cart_merge_op_v1:*`) via pure `INSERT` (no ON CONFLICT) inside the same `db.batch()`,
 *   guaranteeing exactly-once execution even across retries, dropped responses, or >5 subsequent mutations.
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
export const CART_ITEM_OP_KEY_PREFIX = 'wcg_cart_item_op_v1:';
export const CART_VERSION_FLOOR_KEY = 'wcg_cart_version_floor_v1';
export const CART_OP_ID_REGEX = /^[a-zA-Z0-9_.:-]{8,128}$/;

export interface CartCapabilities {
  itemOpReceipts: boolean;
  versionFloor: boolean;
}

export const CART_CAPABILITIES: CartCapabilities = {
  itemOpReceipts: true,
  versionFloor: true,
};

/**
 * Single SQL expression computing the effective cart version for any account (including accounts without a `wcg_cart_state_v1` row).
 * The sole `?` parameter is `stateKey` (`wcg_cart_state_v1:<userId>`).
 */
export const EFFECTIVE_VERSION_SQL_EXPR = `MAX(
  COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.version') AS INTEGER), 0),
  COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = '${CART_VERSION_FLOOR_KEY}'), '$.min_version') AS INTEGER), 0)
)`;

export type CartItemOpKind = 'add' | 'update_qty' | 'remove';

export class CartOpPayloadMismatchError extends Error {
  readonly status = 409 as const;
  readonly errorCode = 'CART_OP_ID_PAYLOAD_MISMATCH' as const;
  readonly opScope: 'item' | 'merge';
  readonly opId: string;
  readonly existingPayloadHash: string;
  readonly receivedPayloadHash: string;

  constructor(
    opScope: 'item' | 'merge',
    opId: string,
    existingPayloadHash: string,
    receivedPayloadHash: string
  ) {
    super(
      `CART_OP_ID_PAYLOAD_MISMATCH: Operation ID ${opId} (${opScope}) was already used for a different cart payload.`
    );
    this.name = 'CartOpPayloadMismatchError';
    this.opScope = opScope;
    this.opId = opId;
    this.existingPayloadHash = existingPayloadHash;
    this.receivedPayloadHash = receivedPayloadHash;
  }
}

export class CartOpInvalidError extends Error {
  readonly status = 400 as const;
  readonly errorCode = 'CART_ITEM_OP_INVALID' as const;

  constructor(message: string) {
    super(message);
    this.name = 'CartOpInvalidError';
  }
}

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
  versionFloor: number;
  capabilities: CartCapabilities;
  ownerId?: string;
  staleSyncDiscarded?: boolean;
  reconciliationRequired?: boolean;
  unmergedClientItemsCount?: number;
  mergeAlreadyApplied?: boolean;
  idempotentReplay?: boolean;
  clearOpStatus?: 'applied' | 'not_found';
  clearOpAppliedVersion?: number | null;
  mergeOpStatus?: 'applied' | 'not_found';
  mergeOpAppliedVersion?: number | null;
  mergeOpPayloadHash?: string | null;
  itemOpStatus?: 'applied' | 'not_found';
  itemOpAppliedVersion?: number | null;
  itemOpPayloadHash?: string | null;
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

export interface CartItemOpOptions {
  opId?: string | null;
  opKind?: CartItemOpKind;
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

export function getCartItemOpReceiptKey(userId: string, opId: string): string {
  return `${CART_ITEM_OP_KEY_PREFIX}${sanitizeCartKeySegment(userId, 64)}:${sanitizeCartKeySegment(opId, 128)}`;
}

export function isValidCartOpId(raw: unknown): raw is string {
  return typeof raw === 'string' && CART_OP_ID_REGEX.test(raw.trim());
}

export function isValidCartVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 2_147_483_647;
}

/**
 * Pure synchronous SHA-256 (UTF-8 -> 64 hex chars) for deterministic, zero-async payload fingerprinting
 * across Cloudflare Workers, Node SQLite tests, and browser IndexedDB transactions.
 */
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

export function computeCanonicalSha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((n) => n.toString(16).padStart(8, '0')).join('');
}

export function computeItemOpPayloadHash(params: {
  kind: CartItemOpKind;
  productId: string;
  variantId?: string | null;
  quantity: number;
}): string {
  const pid = String(params.productId || '').trim();
  const vid = String(params.variantId || '').trim();
  const qty = params.kind === 'remove' ? 0 : Math.max(0, Math.floor(Number(params.quantity) || 0));
  return computeCanonicalSha256Hex(`item_op_v1|${params.kind}|${pid}|${vid}|${qty}`);
}

export function computeMergeOpPayloadHash(
  entries: Iterable<{ productId: string; vId?: string | null; variantId?: string | null; qty?: number; quantity?: number }>
): string {
  const normalized: string[] = [];
  for (const e of entries) {
    const pid = String(e.productId || '').trim();
    if (!pid) continue;
    const vid = String(e.vId ?? e.variantId ?? '').trim();
    const qty = Math.max(1, Math.floor(Number(e.qty ?? e.quantity ?? 1) || 1));
    normalized.push(`${pid}::${vid}::${qty}`);
  }
  normalized.sort();
  return computeCanonicalSha256Hex(`merge_op_v1|${normalized.join(',')}`);
}

function parseCartVersionFloorJson(raw: string | null | undefined): number {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return 0;
  try {
    const parsed = JSON.parse(raw);
    const v = Number(parsed?.min_version);
    return isValidCartVersion(v) ? v : 0;
  } catch {
    return 0;
  }
}

function parseOpReceiptMeta(raw: string | null | undefined): {
  appliedVersion: number | null;
  payloadHash: string | null;
} {
  if (!raw || typeof raw !== 'string' || !raw.trim()) {
    return { appliedVersion: null, payloadHash: null };
  }
  try {
    const parsed = JSON.parse(raw);
    const v = Number(parsed?.applied_version);
    const appliedVersion = isValidCartVersion(v) ? v : null;
    const payloadHash =
      typeof parsed?.payload_hash === 'string' && parsed.payload_hash.trim() ? parsed.payload_hash.trim() : null;
    return { appliedVersion, payloadHash };
  } catch {
    return { appliedVersion: null, payloadHash: null };
  }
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
 * Groups ClientCartItem entries by Seller
 */
function groupCartItems(items: ClientCartItem[]): StoreCartGroup[] {
  const map = new Map<string, StoreCartGroup>();

  for (const item of items) {
    const sId = item.sellerId || 'official';
    if (!map.has(sId)) {
      map.set(sId, {
        sellerId: sId,
        sellerName: item.sellerName || 'Shop',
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
  versionFloor: number;
  effectiveVersion: number;
  hasExplicitStateRow: boolean;
  legacyClearedAtMs: number;
  clearReceiptJson: string | null;
  mergeReceiptJson: string | null;
  itemReceiptJson: string | null;
  dbItems: DbCartItem[];
}

export interface CartSnapshotReadOptions {
  checkClearOpId?: string | null;
  checkMergeOpId?: string | null;
  checkItemOpId?: string | null;
}

/**
 * Reads 100% consistent item list + effective version (including `versionFloor`) + operation receipts in ONE single SQL statement.
 * Even when `cart_items` is empty, always returns 1 row with `item_id = NULL` and true `effectiveVersion`.
 */
async function readCartSnapshotConsistent(
  db: D1Database,
  userId: string,
  options?: CartSnapshotReadOptions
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
  const itemReceiptKey =
    options?.checkItemOpId && isValidCartOpId(options.checkItemOpId)
      ? getCartItemOpReceiptKey(userId, options.checkItemOpId.trim())
      : '__none_item_receipt__';

  const res = await db
    .prepare(
      `WITH state_row AS (
         SELECT
           (SELECT value FROM system_settings WHERE key = ?) AS state_json,
           (SELECT value FROM system_settings WHERE key = ?) AS floor_json,
           (SELECT value FROM system_settings WHERE key = ?) AS legacy_guards_json,
           (SELECT value FROM system_settings WHERE key = ?) AS clear_receipt_json,
           (SELECT value FROM system_settings WHERE key = ?) AS merge_receipt_json,
           (SELECT value FROM system_settings WHERE key = ?) AS item_receipt_json
       )
       SELECT
         sr.state_json,
         sr.floor_json,
         sr.legacy_guards_json,
         sr.clear_receipt_json,
         sr.merge_receipt_json,
         sr.item_receipt_json,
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
    .bind(
      stateKey,
      CART_VERSION_FLOOR_KEY,
      CART_CLEAR_GUARDS_KEY,
      clearReceiptKey,
      mergeReceiptKey,
      itemReceiptKey,
      userId
    )
    .all<any>();

  const rows = res?.results || [];
  const first = rows[0] || {};
  const hasExplicitStateRow = typeof first.state_json === 'string' && first.state_json.trim().length > 0;
  const state = parseUserCartStateJson(first.state_json);
  const versionFloor = parseCartVersionFloorJson(first.floor_json);
  const effectiveVersion = Math.max(state.version, versionFloor);
  const legacyClearedAtMs = parseLegacyGuardClearedAtMs(first.legacy_guards_json, userId);
  const clearReceiptJson = typeof first.clear_receipt_json === 'string' ? first.clear_receipt_json : null;
  const mergeReceiptJson = typeof first.merge_receipt_json === 'string' ? first.merge_receipt_json : null;
  const itemReceiptJson = typeof first.item_receipt_json === 'string' ? first.item_receipt_json : null;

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
    versionFloor,
    effectiveVersion,
    hasExplicitStateRow,
    legacyClearedAtMs,
    clearReceiptJson,
    mergeReceiptJson,
    itemReceiptJson,
    dbItems,
  };
}

async function buildSummaryFromSnapshot(
  db: D1Database,
  userId: string,
  snap: ConsistentCartSnapshot,
  options?: CartSnapshotReadOptions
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
      // Fallback when sellers table is absent in minimal unit tests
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
    cartVersion: snap.effectiveVersion,
    lastClearVersion: snap.state.last_clear_version,
    versionFloor: snap.versionFloor,
    capabilities: { ...CART_CAPABILITIES },
    ownerId: userId,
    clearedAtMs: Math.max(snap.state.cleared_at_ms, snap.legacyClearedAtMs),
  };

  if (options?.checkClearOpId && isValidCartOpId(options.checkClearOpId)) {
    const appliedVer = parseOpReceiptAppliedVersion(snap.clearReceiptJson);
    summary.clearOpStatus = snap.clearReceiptJson !== null ? 'applied' : 'not_found';
    summary.clearOpAppliedVersion = appliedVer;
  }
  if (options?.checkMergeOpId && isValidCartOpId(options.checkMergeOpId)) {
    const meta = parseOpReceiptMeta(snap.mergeReceiptJson);
    summary.mergeOpStatus = snap.mergeReceiptJson !== null ? 'applied' : 'not_found';
    summary.mergeOpAppliedVersion = meta.appliedVersion;
    summary.mergeOpPayloadHash = meta.payloadHash;
  }
  if (options?.checkItemOpId && isValidCartOpId(options.checkItemOpId)) {
    const meta = parseOpReceiptMeta(snap.itemReceiptJson);
    summary.itemOpStatus = snap.itemReceiptJson !== null ? 'applied' : 'not_found';
    summary.itemOpAppliedVersion = meta.appliedVersion;
    summary.itemOpPayloadHash = meta.payloadHash;
  }

  return summary;
}

function makeVersionMatchBarrier(db: D1Database, stateKey: string, expectedVersion: number, abortTag: string) {
  return db
    .prepare(
      `SELECT CASE
         WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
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
  return /malformed JSON|UNIQUE constraint|PRIMARY KEY|cart_version_conflict|cart_clear_conflict|cart_merge_conflict|cart_item_op_conflict|cart_sync_conflict|cart_prune_conflict|cart_mutation_conflict|cart_floor_conflict/i.test(
    msg
  );
}

/**
 * Raises the global version floor `wcg_cart_version_floor_v1` above BOTH the previous floor and all
 * existing `wcg_cart_state_v1:*` rows (automatically applies to accounts without state rows).
 * Preserves 100% of historical operation receipts (`wcg_cart_clear_op_v1:*`, `wcg_cart_merge_op_v1:*`, `wcg_cart_item_op_v1:*`).
 */
export async function raiseCartVersionFloor(
  db: D1Database,
  options?: { minStep?: number; reason?: string }
): Promise<{
  previousFloor: number;
  maxAccountVersion: number;
  newFloor: number;
  updatedAt: string;
}> {
  const step =
    typeof options?.minStep === 'number' && Number.isInteger(options.minStep) && options.minStep >= 1
      ? options.minStep
      : 1;
  const reason = typeof options?.reason === 'string' && options.reason.trim() ? options.reason.trim() : 'manual_floor_bump';

  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await db
      .prepare(
        `SELECT
           (SELECT value FROM system_settings WHERE key = ?) AS floor_json,
           (SELECT MAX(COALESCE(CAST(json_extract(value, '$.version') AS INTEGER), 0))
              FROM system_settings
             WHERE key LIKE ?) AS max_account_version`
      )
      .bind(CART_VERSION_FLOOR_KEY, `${CART_STATE_KEY_PREFIX}%`)
      .first<{ floor_json?: string | null; max_account_version?: number | null }>();

    const previousFloor = parseCartVersionFloorJson(row?.floor_json);
    const maxAccountVersion = isValidCartVersion(Number(row?.max_account_version))
      ? Number(row?.max_account_version)
      : 0;
    const newFloor = Math.max(previousFloor, maxAccountVersion) + step;
    const updatedAt = new Date().toISOString();
    const nextFloorJson = JSON.stringify({
      min_version: newFloor,
      previous_min_version: previousFloor,
      max_observed_account_version: maxAccountVersion,
      reason,
      updated_at: updatedAt,
    });

    try {
      await db.batch([
        db
          .prepare(
            `SELECT CASE
               WHEN COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.min_version') AS INTEGER), 0) = ?
               THEN 1
               ELSE json('{"cart_floor_conflict_abort')
             END`
          )
          .bind(CART_VERSION_FLOOR_KEY, previousFloor),
        db
          .prepare(
            `INSERT INTO system_settings (key, value, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET
               value = excluded.value,
               updated_at = excluded.updated_at`
          )
          .bind(CART_VERSION_FLOOR_KEY, nextFloorJson, updatedAt),
        db
          .prepare(
            `SELECT CASE
               WHEN COALESCE(CAST(json_extract((SELECT value FROM system_settings WHERE key = ?), '$.min_version') AS INTEGER), 0) = ?
               THEN 1
               ELSE json('{"cart_floor_exit_abort')
             END`
          )
          .bind(CART_VERSION_FLOOR_KEY, newFloor),
      ]);
      return { previousFloor, maxAccountVersion, newFloor, updatedAt };
    } catch (err) {
      if (isBatchBarrierOrUniqueError(err) && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  throw new Error('CART_FLOOR_BUMP_CONFLICT: Unable to bump global cart version floor due to concurrent write conflict.');
}

/**
 * Fetches the entire cart and consistent version for a user in 1 read-only SQL query.
 */
export async function getCartForUser(
  db: D1Database,
  userId: string,
  options?: CartSnapshotReadOptions
): Promise<CartSummaryResult> {
  const snap = await readCartSnapshotConsistent(db, userId, options);
  return buildSummaryFromSnapshot(db, userId, snap, options);
}

/**
 * Prunes orphaned cart items atomically alongside incrementing `cart_version + 1` (CAS on `observedVersion`).
 * Never deletes orphans outside a transaction without bumping the version.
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
    const baseVersion = attempt === 0 ? observedVersion : snap.effectiveVersion;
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
 * Normalizes client cart items before merging into `cart_items`.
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
      productName: String(cItem.productName || cItem.product_name || cItem.title || 'Product'),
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
      const id = `cart_${nowMs.toString(36)}_${idx}_${secureRandomFloat().toString(36).substring(2, 7)}`;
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
 * Synchronizes client cart into D1 using server-issued versions (independent of client clocks / TTL):
 * 1) Empty list -> pure read, PRESERVES `cartVersion`.
 * 2) `mergeIntent === 'guest_login'` -> explicit guest cart merge executed exactly once via `wcg_cart_merge_op_v1:*` receipt.
 * 3) Sync with valid `baseVersion` -> merges only when `baseVersion === serverVersion` (and not cleared pre-upgrade),
 *    running in one atomic `db.batch()` with guards and `version + 1`.
 * 4) Payload missing `baseVersion` & not `guest_login` (legacy client / unproven origin) ->
 *    NEVER auto-merges (even when `version === 0` post-upgrade); returns current cart with `staleSyncDiscarded: true, reconciliationRequired: true`.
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

  // 1. Empty hydrate -> pure read, keep cartVersion unchanged
  if (normalizedMap.size === 0) {
    const readOpts = {
      checkMergeOpId: mergeIntent === 'guest_login' && isValidCartOpId(mergeOpId) ? mergeOpId : null,
    };
    const snap = await readCartSnapshotConsistent(db, userId, readOpts);
    return { ...(await buildSummaryFromSnapshot(db, userId, snap, readOpts)), batchExecuted: false };
  }

  const stateKey = getUserCartStateKey(userId);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // 2. Explicit guest-cart merge path upon login (exactly-once via receipt row + payload_hash)
  if (mergeIntent === 'guest_login') {
    if (!isValidCartOpId(mergeOpId)) {
      throw new Error('CART_MERGE_OP_ID_REQUIRED: Guest cart merge requires a valid merge_op_id.');
    }
    const receiptKey = getCartMergeOpReceiptKey(userId, mergeOpId);
    const expectedPayloadHash = computeMergeOpPayloadHash(normalizedMap.values());

    for (let attempt = 0; attempt < 3; attempt++) {
      const snap = await readCartSnapshotConsistent(db, userId, { checkMergeOpId: mergeOpId });
      if (snap.mergeReceiptJson !== null) {
        const receiptMeta = parseOpReceiptMeta(snap.mergeReceiptJson);
        if (receiptMeta.payloadHash && receiptMeta.payloadHash !== expectedPayloadHash) {
          throw new CartOpPayloadMismatchError('merge', mergeOpId, receiptMeta.payloadHash, expectedPayloadHash);
        }
        return {
          ...(await buildSummaryFromSnapshot(db, userId, snap, { checkMergeOpId: mergeOpId })),
          mergeAlreadyApplied: true,
          idempotentReplay: true,
          batchExecuted: false,
        };
      }

      const observedVersion = snap.effectiveVersion;
      const nextVersion = observedVersion + 1;
      const nextState: UserCartVersionState = {
        ...snap.state,
        version: nextVersion,
      };
      const receiptValue = JSON.stringify({
        op_id: mergeOpId,
        payload_hash: expectedPayloadHash,
        applied_version: nextVersion,
        base_version: observedVersion,
        item_count: normalizedMap.size,
        merged_at_ms: nowMs,
      });

      const batchStmts: D1PreparedStatement[] = [
        db
          .prepare(
            `SELECT CASE
               WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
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
               WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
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
          idempotentReplay: false,
          batchExecuted: true,
        };
      } catch (err) {
        if (isBatchBarrierOrUniqueError(err)) {
          const checkSnap = await readCartSnapshotConsistent(db, userId, { checkMergeOpId: mergeOpId });
          if (checkSnap.mergeReceiptJson !== null) {
            const receiptMeta = parseOpReceiptMeta(checkSnap.mergeReceiptJson);
            if (receiptMeta.payloadHash && receiptMeta.payloadHash !== expectedPayloadHash) {
              throw new CartOpPayloadMismatchError('merge', mergeOpId, receiptMeta.payloadHash, expectedPayloadHash);
            }
            return {
              ...(await buildSummaryFromSnapshot(db, userId, checkSnap, { checkMergeOpId: mergeOpId })),
              mergeAlreadyApplied: true,
              idempotentReplay: true,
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

  // 3. Stale/unversioned payload without guest-login proof -> DO NOT auto-merge (even if version === 0 post-upgrade)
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

  // 4. Server-versioned sync (valid `baseVersion`, using `effectiveVersion` aligned with floor)
  const snap = await readCartSnapshotConsistent(db, userId);
  const preUpgradeLegacyCleared = !snap.hasExplicitStateRow && snap.legacyClearedAtMs > 0 && snap.effectiveVersion === 0;
  if (preUpgradeLegacyCleared || snap.effectiveVersion !== baseVersion) {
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
 * Adds 1 item to D1 cart (incrementing `cartVersion + 1` within one atomic `db.batch()`).
 * When `options.opId` is provided: pure-inserts receipt `wcg_cart_item_op_v1:<userId>:<opId>` with `payload_hash`
 * so identical retries are idempotent (`200`) while reusing an `op_id` with a different payload is rejected (`409`).
 */
export async function addCartItem(
  db: D1Database,
  userId: string,
  item: ClientCartItem,
  options?: CartItemOpOptions
): Promise<CartSummaryResult> {
  const vId = item.variantId ? String(item.variantId).trim() : null;
  const sellerId = item.sellerId || 'seller_universal_mall';
  const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const attrs = item.attributes ? JSON.stringify(item.attributes) : null;
  const stateKey = getUserCartStateKey(userId);

  const rawOpId = typeof options?.opId === 'string' ? options.opId.trim() : '';
  const hasOpId = rawOpId.length > 0;
  if (hasOpId && !isValidCartOpId(rawOpId)) {
    throw new CartOpInvalidError('Invalid cart operation ID (op_id) format.');
  }
  const opId = hasOpId ? rawOpId : null;
  const receiptKey = opId ? getCartItemOpReceiptKey(userId, opId) : null;
  const expectedPayloadHash = opId
    ? computeItemOpPayloadHash({
        kind: 'add',
        productId: item.productId,
        variantId: vId || '',
        quantity: qty,
      })
    : null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const snap = await readCartSnapshotConsistent(db, userId, opId ? { checkItemOpId: opId } : undefined);
    if (opId && snap.itemReceiptJson !== null) {
      const receiptMeta = parseOpReceiptMeta(snap.itemReceiptJson);
      if (receiptMeta.payloadHash && expectedPayloadHash && receiptMeta.payloadHash !== expectedPayloadHash) {
        throw new CartOpPayloadMismatchError('item', opId, receiptMeta.payloadHash, expectedPayloadHash);
      }
      return {
        ...(await buildSummaryFromSnapshot(db, userId, snap, { checkItemOpId: opId })),
        idempotentReplay: true,
        batchExecuted: false,
      };
    }

    const baseVersion = snap.effectiveVersion;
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
            `cart_${nowMs.toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`,
            userId,
            item.productId,
            sellerId,
            item.productName || 'Product',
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

    const batchStmts: D1PreparedStatement[] = opId && receiptKey && expectedPayloadHash
      ? [
          db
            .prepare(
              `SELECT CASE
                 WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
                  AND NOT EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
                 THEN 1
                 ELSE json('{"cart_item_op_conflict_abort')
               END`
            )
            .bind(stateKey, baseVersion, receiptKey),
          db
            .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
            .bind(
              receiptKey,
              JSON.stringify({
                op_id: opId,
                kind: 'add',
                product_id: item.productId,
                variant_id: vId,
                quantity: qty,
                payload_hash: expectedPayloadHash,
                applied_version: nextVersion,
                base_version: baseVersion,
                applied_at_ms: nowMs,
              }),
              nowIso
            ),
          mutateStmt,
          makeStateUpsertStmt(db, stateKey, nextState, nowIso),
          db
            .prepare(
              `SELECT CASE
                 WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
                  AND EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
                 THEN 1
                 ELSE json('{"cart_item_op_exit_abort')
               END`
            )
            .bind(stateKey, nextVersion, receiptKey),
        ]
      : [
          makeVersionMatchBarrier(db, stateKey, baseVersion, 'cart_mutation_conflict_abort'),
          mutateStmt,
          makeStateUpsertStmt(db, stateKey, nextState, nowIso),
          makeVersionMatchBarrier(db, stateKey, nextVersion, 'cart_mutation_exit_abort'),
        ];

    try {
      await db.batch(batchStmts);
      const fresh = await readCartSnapshotConsistent(db, userId, opId ? { checkItemOpId: opId } : undefined);
      return {
        ...(await buildSummaryFromSnapshot(db, userId, fresh, opId ? { checkItemOpId: opId } : undefined)),
        idempotentReplay: false,
        batchExecuted: true,
      };
    } catch (err) {
      if (isBatchBarrierOrUniqueError(err)) {
        if (opId) {
          const checkSnap = await readCartSnapshotConsistent(db, userId, { checkItemOpId: opId });
          if (checkSnap.itemReceiptJson !== null) {
            const receiptMeta = parseOpReceiptMeta(checkSnap.itemReceiptJson);
            if (receiptMeta.payloadHash && expectedPayloadHash && receiptMeta.payloadHash !== expectedPayloadHash) {
              throw new CartOpPayloadMismatchError('item', opId, receiptMeta.payloadHash, expectedPayloadHash);
            }
            return {
              ...(await buildSummaryFromSnapshot(db, userId, checkSnap, { checkItemOpId: opId })),
              idempotentReplay: true,
              batchExecuted: false,
            };
          }
        }
        if (attempt < 2) continue;
      }
      throw err;
    }
  }

  return getCartForUser(db, userId, opId ? { checkItemOpId: opId } : undefined);
}

/**
 * Updates quantity (or removes if <= 0) for 1 item in D1 cart atomically with `cartVersion + 1`.
 * When `options.opId` is provided: pure-inserts receipt `wcg_cart_item_op_v1:<userId>:<opId>` with `payload_hash`.
 */
export async function updateCartItemQuantity(
  db: D1Database,
  userId: string,
  productId: string,
  quantity: number,
  variantId?: string,
  options?: CartItemOpOptions
): Promise<CartSummaryResult> {
  const vId = variantId ? String(variantId).trim() : null;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const stateKey = getUserCartStateKey(userId);

  const rawOpId = typeof options?.opId === 'string' ? options.opId.trim() : '';
  const hasOpId = rawOpId.length > 0;
  if (hasOpId && !isValidCartOpId(rawOpId)) {
    throw new CartOpInvalidError('Invalid cart operation ID (op_id) format.');
  }
  const opId = hasOpId ? rawOpId : null;
  const kind: CartItemOpKind = options?.opKind === 'remove' ? 'remove' : 'update_qty';
  const effectiveQty = kind === 'remove' ? 0 : Math.max(0, Math.floor(Number(quantity) || 0));
  const receiptKey = opId ? getCartItemOpReceiptKey(userId, opId) : null;
  const expectedPayloadHash = opId
    ? computeItemOpPayloadHash({
        kind,
        productId,
        variantId: vId || '',
        quantity: effectiveQty,
      })
    : null;

  for (let attempt = 0; attempt < 3; attempt++) {
    const snap = await readCartSnapshotConsistent(db, userId, opId ? { checkItemOpId: opId } : undefined);
    if (opId && snap.itemReceiptJson !== null) {
      const receiptMeta = parseOpReceiptMeta(snap.itemReceiptJson);
      if (receiptMeta.payloadHash && expectedPayloadHash && receiptMeta.payloadHash !== expectedPayloadHash) {
        throw new CartOpPayloadMismatchError('item', opId, receiptMeta.payloadHash, expectedPayloadHash);
      }
      return {
        ...(await buildSummaryFromSnapshot(db, userId, snap, { checkItemOpId: opId })),
        idempotentReplay: true,
        batchExecuted: false,
      };
    }

    const baseVersion = snap.effectiveVersion;
    const nextVersion = baseVersion + 1;
    const nextState: UserCartVersionState = {
      ...snap.state,
      version: nextVersion,
    };

    const mutateStmt =
      effectiveQty <= 0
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
              .bind(effectiveQty, nowIso, userId, productId, vId)
          : db
              .prepare("UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND product_id = ? AND (variant_id IS NULL OR variant_id = '')")
              .bind(effectiveQty, nowIso, userId, productId);

    const batchStmts: D1PreparedStatement[] = opId && receiptKey && expectedPayloadHash
      ? [
          db
            .prepare(
              `SELECT CASE
                 WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
                  AND NOT EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
                 THEN 1
                 ELSE json('{"cart_item_op_conflict_abort')
               END`
            )
            .bind(stateKey, baseVersion, receiptKey),
          db
            .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
            .bind(
              receiptKey,
              JSON.stringify({
                op_id: opId,
                kind,
                product_id: productId,
                variant_id: vId,
                quantity: effectiveQty,
                payload_hash: expectedPayloadHash,
                applied_version: nextVersion,
                base_version: baseVersion,
                applied_at_ms: nowMs,
              }),
              nowIso
            ),
          mutateStmt,
          makeStateUpsertStmt(db, stateKey, nextState, nowIso),
          db
            .prepare(
              `SELECT CASE
                 WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
                  AND EXISTS (SELECT 1 FROM system_settings WHERE key = ?)
                 THEN 1
                 ELSE json('{"cart_item_op_exit_abort')
               END`
            )
            .bind(stateKey, nextVersion, receiptKey),
        ]
      : [
          makeVersionMatchBarrier(db, stateKey, baseVersion, 'cart_mutation_conflict_abort'),
          mutateStmt,
          makeStateUpsertStmt(db, stateKey, nextState, nowIso),
          makeVersionMatchBarrier(db, stateKey, nextVersion, 'cart_mutation_exit_abort'),
        ];

    try {
      await db.batch(batchStmts);
      const fresh = await readCartSnapshotConsistent(db, userId, opId ? { checkItemOpId: opId } : undefined);
      return {
        ...(await buildSummaryFromSnapshot(db, userId, fresh, opId ? { checkItemOpId: opId } : undefined)),
        idempotentReplay: false,
        batchExecuted: true,
      };
    } catch (err) {
      if (isBatchBarrierOrUniqueError(err)) {
        if (opId) {
          const checkSnap = await readCartSnapshotConsistent(db, userId, { checkItemOpId: opId });
          if (checkSnap.itemReceiptJson !== null) {
            const receiptMeta = parseOpReceiptMeta(checkSnap.itemReceiptJson);
            if (receiptMeta.payloadHash && expectedPayloadHash && receiptMeta.payloadHash !== expectedPayloadHash) {
              throw new CartOpPayloadMismatchError('item', opId, receiptMeta.payloadHash, expectedPayloadHash);
            }
            return {
              ...(await buildSummaryFromSnapshot(db, userId, checkSnap, { checkItemOpId: opId })),
              idempotentReplay: true,
              batchExecuted: false,
            };
          }
        }
        if (attempt < 2) continue;
      }
      throw err;
    }
  }

  return getCartForUser(db, userId, opId ? { checkItemOpId: opId } : undefined);
}

/**
 * Removes 1 item from D1 cart atomically with `cartVersion + 1`.
 */
export async function removeCartItem(
  db: D1Database,
  userId: string,
  productId: string,
  variantId?: string,
  options?: CartItemOpOptions
): Promise<CartSummaryResult> {
  return updateCartItemQuantity(db, userId, productId, 0, variantId, { ...options, opKind: 'remove' });
}

/**
 * Conditionally clears the entire cart (`expectedVersion` + `clearOpId` REQUIRED) inside one atomic `db.batch()`:
 * - Missing `expectedVersion` or `clearOpId` -> returns `428 CART_CLEAR_PRECONDITION_REQUIRED` (`0` deleted).
 * - Malformed arguments -> returns `400 CART_CLEAR_INVALID_REQUEST` (`0` deleted).
 * - Existing receipt `wcg_cart_clear_op_v1:<userId>:<clearOpId>` -> returns `200 already_cleared (idempotentReplay: true)`
 *   WITHOUT deleting `cart_items` (preserves 100% of new items added after the original clear).
 * - Mismatched `expectedVersion` (checked against `EFFECTIVE_VERSION_SQL_EXPR` including `versionFloor`) -> returns `409 CART_VERSION_CONFLICT` (`0` deleted)
 *   along with a consistent snapshot of the current cart.
 * - Valid -> pure-inserts receipt, deletes `cart_items`, bumps `version = expectedVersion + 1`, and sets `last_clear_version`
 *   inside one `db.batch()` with pre/post guards.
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
      message: 'Missing cart version or clear operation ID. Please reload the page and try again.',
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
      message: 'Malformed cart version or clear operation ID.',
      batchExecuted: false,
    };
  }

  const stateKey = getUserCartStateKey(userId);
  const receiptKey = getCartClearOpReceiptKey(userId, clearOpId);

  const snap = await readCartSnapshotConsistent(db, userId, { checkClearOpId: clearOpId });

  // 1. Operation receipt already exists -> safe idempotent replay, NEVER delete newly added items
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

  // 2. Effective version mismatch (including `versionFloor`) -> return 409 with current cart, 0 rows deleted
  if (snap.effectiveVersion !== expectedVersion) {
    const currentSummary = await buildSummaryFromSnapshot(db, userId, snap, { checkClearOpId: clearOpId });
    return {
      ok: false,
      status: 409,
      outcome: 'conflict',
      errorCode: 'CART_VERSION_CONFLICT',
      message: 'Your cart was modified from another session. Please review your cart before clearing.',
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
             WHEN ${EFFECTIVE_VERSION_SQL_EXPR} = ?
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
              AND ${EFFECTIVE_VERSION_SQL_EXPR} = ?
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
        message: 'Your cart changed right before clearing. Please review your cart again.',
        clearOpId,
        batchExecuted: false,
        summary: { ...freshSummary, batchExecuted: false },
      };
    }

    // Confirmed pre-commit / rolled-back DB error: verify version did not advance and no receipt persisted
    let rollbackConfirmed = false;
    try {
      const verifySnap = await readCartSnapshotConsistent(db, userId, { checkClearOpId: clearOpId });
      if (verifySnap.clearReceiptJson === null && verifySnap.effectiveVersion === expectedVersion) {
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
        message: err?.message || 'D1 rejected the cart clear operation; all existing items were preserved.',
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
      versionFloor: snap.versionFloor,
      capabilities: { ...CART_CAPABILITIES },
      ownerId: userId,
      clearOpStatus: 'applied',
      clearOpAppliedVersion: nextVersion,
      clearedAtMs,
      batchExecuted: true,
    },
  };
}
