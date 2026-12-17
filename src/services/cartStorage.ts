/**
 * Universal Mall Durable Cross-Tab Cart Storage (IndexedDB `readwrite` ACID + `v1` Mirror Guard)
 *
 * Single durable write-source architecture across all same-origin tabs:
 * - Stores a single record `key = 'singleton'` inside IndexedDB `universal_mall_cart_v2` / store `cart_state`.
 * - Every read-modify-write runs in a single `IDBTransaction('readwrite')` (W3C IndexedDB store-level locking),
 *   fully serializing across all tabs even when `navigator.locks` is unavailable.
 * - ZERO bypass write paths outside transactions. If a tab is suspended or closed before `tx.oncomplete`,
 *   IndexedDB aborts the uncommitted transaction and never clobbers another tab's newer commit.
 * - The `localStorage` mirror (`pine_marketplace_cart_v1`) updates ONLY AFTER `tx.oncomplete`, alongside
 *   `pine_marketplace_cart_v1_mirror_meta` (`{ mirroredRevisionSeq, mirroredDigest }`) to clearly distinguish
 *   a slightly lagging IDB mirror from a legacy (`v1`) tab writing directly to `localStorage`.
 */

import { normalizeAsciiLower } from '../utils/asciiNormalize';

export const CART_IDB_DB_NAME = 'universal_mall_cart_v2';
export const CART_IDB_DB_VERSION = 1;
export const CART_IDB_STORE_NAME = 'cart_state';
export const CART_IDB_SINGLETON_KEY = 'singleton';

export const CART_V1_STORAGE_KEY = 'pine_marketplace_cart_v1';
export const CART_V1_META_KEY = 'pine_marketplace_cart_meta_v1';
export const CART_V1_MIRROR_META_KEY = 'pine_marketplace_cart_v1_mirror_meta';

export interface StoredCartItem {
  productId: string;
  productName: string;
  priceCore: number;
  sellerId: string;
  sellerName: string;
  sellerSlug?: string;
  sellerAvatar?: string;
  gameSlug?: string;
  gameName?: string;
  coverUrl?: string;
  addedAt: string;
  variantId?: string;
  variantName?: string;
  attributes?: Record<string, string>;
  quantity?: number;
  productType?: 'digital' | 'physical';
  weightGrams?: number;
  warehouseAddress?: string;
  codAllowed?: boolean;
  trustOwnerSellerId?: string;
  sellerStatus?: string;
  sellerVerified?: boolean;
  isOfficial?: boolean;
}

export interface PendingClearOperation {
  ownerId: string;
  clearOpId: string;
  baseVersion: number;
  snapshotItems: StoredCartItem[];
  createdAtMs: number;
}

export interface PendingGuestMergeOperation {
  targetOwnerId: string;
  mergeOpId: string;
  payloadHash: string;
  items: StoredCartItem[];
  createdAtMs: number;
}

export interface LegacyUnscopedPendingMerge {
  mergeOpId: string;
  items: StoredCartItem[];
  createdAtMs: number;
  /** `'member:<id>'` if `meta_v1.ownerId` was an authenticated member, else `null` when genuinely unknown */
  candidateOwnerId: string | null;
}

export type PendingCartItemOpKind = 'add' | 'update_qty' | 'remove';
export type PendingCartItemOpState = 'queued' | 'dispatched' | 'paused_auth';

export interface PendingCartItemOp {
  opId: string;
  ownerId: string;
  kind: PendingCartItemOpKind;
  productId: string;
  variantId?: string;
  item?: StoredCartItem;
  quantity?: number;
  payloadHash: string;
  state: PendingCartItemOpState;
  baseServerVersionAtDispatch: number | null;
  baseVersionFloorAtDispatch: number | null;
  backendSupportsItemReceipts: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export type RejectedCartOpReason =
  | 'rejected_by_server'
  | 'payload_mismatch'
  | 'reconcile_required'
  | 'storage_failed';

export interface RejectedCartOpNotice {
  opId: string;
  kind: PendingCartItemOpKind;
  productId: string;
  productName: string;
  variantId?: string;
  reason: RejectedCartOpReason;
  errorCode?: string;
  message?: string;
  createdAtMs: number;
}

export interface CartServerCapabilities {
  itemOpReceipts: boolean;
  versionFloor: boolean;
}

export interface AtomicCartRecordV2 {
  schemaVersion: 2;
  revisionSeq: number;
  /** `null` = guest; `'member:<id>'` = authenticated member; `'legacy_unproven'` = pre-upgrade localStorage without meta */
  ownerId: string | null;
  serverVersion: number | null;
  versionFloor: number;
  serverConfirmedItems: StoredCartItem[];
  serverCapabilities: CartServerCapabilities | null;
  guestItems: StoredCartItem[];
  pendingGuestMergeByOwner: Record<string, PendingGuestMergeOperation>;
  pendingItemOpsByOwner: Record<string, PendingCartItemOp[]>;
  pendingClearOpsByOwner: Record<string, PendingClearOperation>;
  legacyUnscopedPendingMerge: LegacyUnscopedPendingMerge | null;
  rejectedOpNoticesByOwner: Record<string, RejectedCartOpNotice[]>;
  unmergedLocalItemsByOwner: Record<string, StoredCartItem[]>;
  legacyUnprovenItems: StoredCartItem[];
  updatedAtMs: number;
}

export interface CartV1MirrorMeta {
  mirroredRevisionSeq: number;
  mirroredDigest: string;
  mirroredOwnerId: string | null;
  writing?: boolean;
  prevMirroredDigest?: string | null;
  updatedAtMs: number;
}

export interface CartStorageTxOutcome<T> {
  record: AtomicCartRecordV2;
  result: T;
  changed: boolean;
}

export interface CartStorageBackend {
  readonly kind: 'indexeddb' | 'memory';
  ensureInitialized(hasAuthToken: boolean): Promise<AtomicCartRecordV2>;
  readRecord(hasAuthToken: boolean): Promise<AtomicCartRecordV2>;
  runTransaction<T>(
    hasAuthToken: boolean,
    mutator: (current: AtomicCartRecordV2) => { next: AtomicCartRecordV2; result: T; changed: boolean }
  ): Promise<CartStorageTxOutcome<T>>;
  close?(): void;
}

const DELETED_TEST_CART_PATTERNS = [
  'cartfix test product',
  'goi test 10 anh muse e2e',
  '[test] dot2fix product',
  '__test_verify__',
];

export function isDeletedTestCartItem(item: any): boolean {
  if (!item || typeof item !== 'object') return true;
  const name = normalizeAsciiLower(String(item.productName || item.product_name || item.title || ''));
  const pid = String(item.productId || item.product_id || '').trim().toLowerCase();
  if (!pid) return true;
  if (pid.startsWith('test_verify_') || pid.includes('__test_verify__')) return true;
  return DELETED_TEST_CART_PATTERNS.some((pat) => name.includes(pat));
}

export function normalizeCartItemInput(raw: any): StoredCartItem {
  const productId = String(raw?.productId || raw?.product_id || '').trim();
  const productName = String(raw?.productName || raw?.product_name || raw?.title || 'Product').trim();
  const priceCore = Number(raw?.priceCore ?? raw?.price_core ?? raw?.price ?? 0);
  const sellerId = String(raw?.sellerId || raw?.seller_id || 'seller_universal_mall').trim();
  const sellerName = String(raw?.sellerName || raw?.seller_name || 'Universal Mall Official').trim();
  const variantIdRaw = raw?.variantId ?? raw?.variant_id;
  const variantId = typeof variantIdRaw === 'string' && variantIdRaw.trim() ? variantIdRaw.trim() : undefined;
  const variantNameRaw = raw?.variantName ?? raw?.variant_name;
  const variantName = typeof variantNameRaw === 'string' && variantNameRaw.trim() ? variantNameRaw.trim() : undefined;
  const coverUrlRaw = raw?.coverUrl ?? raw?.cover_url ?? raw?.image_url;
  const coverUrl = typeof coverUrlRaw === 'string' && coverUrlRaw.trim() ? coverUrlRaw.trim() : undefined;
  const quantity = Math.max(1, Math.floor(Number(raw?.quantity) || 1));

  return {
    productId,
    productName,
    priceCore: Number.isFinite(priceCore) ? priceCore : 0,
    sellerId,
    sellerName,
    ...(raw?.sellerSlug || raw?.seller_slug ? { sellerSlug: String(raw.sellerSlug || raw.seller_slug) } : {}),
    ...(raw?.sellerAvatar || raw?.seller_avatar ? { sellerAvatar: String(raw.sellerAvatar || raw.seller_avatar) } : {}),
    ...(raw?.gameSlug || raw?.game_slug ? { gameSlug: String(raw.gameSlug || raw.game_slug) } : {}),
    ...(raw?.gameName || raw?.game_name ? { gameName: String(raw.gameName || raw.game_name) } : {}),
    ...(coverUrl ? { coverUrl } : {}),
    addedAt: typeof raw?.addedAt === 'string' && raw.addedAt.trim() ? raw.addedAt : new Date().toISOString(),
    ...(variantId ? { variantId } : {}),
    ...(variantName ? { variantName } : {}),
    ...(raw?.attributes && typeof raw.attributes === 'object' ? { attributes: { ...raw.attributes } } : {}),
    quantity,
    productType: raw?.productType === 'physical' || raw?.product_type === 'physical' ? 'physical' : 'digital',
    ...(raw?.weightGrams !== undefined || raw?.weight_grams !== undefined
      ? { weightGrams: Number(raw.weightGrams ?? raw.weight_grams ?? 0) }
      : {}),
    ...(raw?.warehouseAddress ? { warehouseAddress: String(raw.warehouseAddress) } : {}),
    ...(raw?.codAllowed !== undefined ? { codAllowed: Boolean(raw.codAllowed) } : {}),
    ...(raw?.trustOwnerSellerId ? { trustOwnerSellerId: String(raw.trustOwnerSellerId) } : {}),
    ...(raw?.sellerStatus ? { sellerStatus: String(raw.sellerStatus) } : {}),
    ...(raw?.sellerVerified !== undefined ? { sellerVerified: Boolean(raw.sellerVerified) } : {}),
    ...(raw?.isOfficial !== undefined ? { isOfficial: Boolean(raw.isOfficial) } : {}),
  };
}

export function sanitizeCartItemsList(items: unknown): StoredCartItem[] {
  if (!Array.isArray(items)) return [];
  const out: StoredCartItem[] = [];
  for (const raw of items) {
    if (isDeletedTestCartItem(raw)) continue;
    const norm = normalizeCartItemInput(raw);
    if (!norm.productId) continue;
    out.push(norm);
  }
  return out;
}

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

/**
 * Pure synchronous SHA-256 (UTF-8 -> 64 hex chars), bit-identical to server `computeCanonicalSha256Hex`.
 * Safe to invoke synchronously inside an IndexedDB `readwrite` transaction without breaking tx lifetime.
 */
export function computeCanonicalSha256HexClient(input: string): string {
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

/**
 * Deterministic digest covering productId, variantId, quantity, priceCore, and productName.
 * Guarantees two lists with identical item counts but ANY different item, variant, qty, or price never match.
 */
export function computeCartItemsDigest(items: StoredCartItem[]): string {
  const safe = Array.isArray(items) ? items : [];
  const rows = safe
    .filter((i) => !isDeletedTestCartItem(i))
    .map((i) => {
      const pid = String(i.productId || '').trim();
      const vid = String(i.variantId || '').trim();
      const qty = Math.max(1, Math.floor(Number(i.quantity) || 1));
      const price = Number.isFinite(Number(i.priceCore)) ? Number(i.priceCore) : 0;
      const name = String(i.productName || '').trim();
      return `${pid}::${vid}::${qty}::${price}::${name}`;
    })
    .sort();
  return computeCanonicalSha256HexClient(`cart_items_v1|${rows.join('\n')}`);
}

export function computeClientItemOpPayloadHash(params: {
  kind: PendingCartItemOpKind;
  productId: string;
  variantId?: string | null;
  quantity: number;
}): string {
  const pid = String(params.productId || '').trim();
  const vid = String(params.variantId || '').trim();
  const qty = params.kind === 'remove' ? 0 : Math.max(0, Math.floor(Number(params.quantity) || 0));
  return computeCanonicalSha256HexClient(`item_op_v1|${params.kind}|${pid}|${vid}|${qty}`);
}

export function computeClientMergeOpPayloadHash(items: StoredCartItem[]): string {
  const deduped = new Map<string, number>();
  for (const item of items) {
    if (isDeletedTestCartItem(item)) continue;
    const pid = String(item.productId || '').trim();
    if (!pid) continue;
    const vid = String(item.variantId || '').trim();
    const key = `${pid}::${vid}`;
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    deduped.set(key, (deduped.get(key) || 0) + qty);
  }
  const normalized = Array.from(deduped.entries())
    .map(([key, qty]) => `${key}::${qty}`)
    .sort();
  return computeCanonicalSha256HexClient(`merge_op_v1|${normalized.join(',')}`);
}

export function createEmptyAtomicCartRecord(): AtomicCartRecordV2 {
  return {
    schemaVersion: 2,
    revisionSeq: 0,
    ownerId: null,
    serverVersion: null,
    versionFloor: 0,
    serverConfirmedItems: [],
    serverCapabilities: null,
    guestItems: [],
    pendingGuestMergeByOwner: {},
    pendingItemOpsByOwner: {},
    pendingClearOpsByOwner: {},
    legacyUnscopedPendingMerge: null,
    rejectedOpNoticesByOwner: {},
    unmergedLocalItemsByOwner: {},
    legacyUnprovenItems: [],
    updatedAtMs: Date.now(),
  };
}

export function cloneAtomicCartRecord(rec: AtomicCartRecordV2): AtomicCartRecordV2 {
  return JSON.parse(JSON.stringify(rec));
}

function isValidVersionInt(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 2_147_483_647;
}

export function sanitizeAtomicCartRecord(raw: any): AtomicCartRecordV2 {
  const base = createEmptyAtomicCartRecord();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const revisionSeq = Number.isInteger(Number(raw.revisionSeq)) && Number(raw.revisionSeq) >= 0 ? Number(raw.revisionSeq) : 0;
  const ownerId =
    raw.ownerId === null
      ? null
      : typeof raw.ownerId === 'string' && raw.ownerId.trim()
        ? raw.ownerId.trim()
        : null;
  const serverVersion = isValidVersionInt(raw.serverVersion) ? raw.serverVersion : null;
  const versionFloor = isValidVersionInt(raw.versionFloor) ? raw.versionFloor : 0;

  const serverCapabilities: CartServerCapabilities | null =
    raw.serverCapabilities && typeof raw.serverCapabilities === 'object'
      ? {
          itemOpReceipts: Boolean(raw.serverCapabilities.itemOpReceipts),
          versionFloor: Boolean(raw.serverCapabilities.versionFloor),
        }
      : null;

  const pendingGuestMergeByOwner: Record<string, PendingGuestMergeOperation> = {};
  if (raw.pendingGuestMergeByOwner && typeof raw.pendingGuestMergeByOwner === 'object') {
    for (const [owner, val] of Object.entries<any>(raw.pendingGuestMergeByOwner)) {
      if (!val || typeof val !== 'object' || typeof val.mergeOpId !== 'string' || !val.mergeOpId.trim()) continue;
      const items = sanitizeCartItemsList(val.items);
      if (items.length === 0) continue;
      pendingGuestMergeByOwner[owner] = {
        targetOwnerId: typeof val.targetOwnerId === 'string' && val.targetOwnerId.trim() ? val.targetOwnerId.trim() : owner,
        mergeOpId: val.mergeOpId.trim(),
        payloadHash:
          typeof val.payloadHash === 'string' && val.payloadHash.trim()
            ? val.payloadHash.trim()
            : computeClientMergeOpPayloadHash(items),
        items,
        createdAtMs: Number(val.createdAtMs) || Date.now(),
      };
    }
  }

  const pendingItemOpsByOwner: Record<string, PendingCartItemOp[]> = {};
  if (raw.pendingItemOpsByOwner && typeof raw.pendingItemOpsByOwner === 'object') {
    for (const [owner, list] of Object.entries<any>(raw.pendingItemOpsByOwner)) {
      if (!Array.isArray(list)) continue;
      const cleanedOps: PendingCartItemOp[] = [];
      for (const op of list) {
        if (!op || typeof op !== 'object' || typeof op.opId !== 'string' || !op.opId.trim()) continue;
        const kind: PendingCartItemOpKind =
          op.kind === 'add' || op.kind === 'update_qty' || op.kind === 'remove' ? op.kind : 'add';
        const productId = String(op.productId || '').trim();
        if (!productId) continue;
        const variantId = typeof op.variantId === 'string' && op.variantId.trim() ? op.variantId.trim() : undefined;
        const state: PendingCartItemOpState =
          op.state === 'dispatched' || op.state === 'paused_auth' ? op.state : 'queued';
        const quantity =
          kind === 'remove'
            ? 0
            : op.quantity !== undefined
              ? Math.max(0, Math.floor(Number(op.quantity) || 0))
              : undefined;
        cleanedOps.push({
          opId: op.opId.trim(),
          ownerId: typeof op.ownerId === 'string' && op.ownerId.trim() ? op.ownerId.trim() : owner,
          kind,
          productId,
          ...(variantId ? { variantId } : {}),
          ...(op.item && !isDeletedTestCartItem(op.item) ? { item: normalizeCartItemInput(op.item) } : {}),
          ...(quantity !== undefined ? { quantity } : {}),
          payloadHash:
            typeof op.payloadHash === 'string' && op.payloadHash.trim()
              ? op.payloadHash.trim()
              : computeClientItemOpPayloadHash({
                  kind,
                  productId,
                  variantId,
                  quantity: quantity ?? 1,
                }),
          state,
          baseServerVersionAtDispatch: isValidVersionInt(op.baseServerVersionAtDispatch)
            ? op.baseServerVersionAtDispatch
            : null,
          baseVersionFloorAtDispatch: isValidVersionInt(op.baseVersionFloorAtDispatch)
            ? op.baseVersionFloorAtDispatch
            : null,
          backendSupportsItemReceipts: Boolean(op.backendSupportsItemReceipts),
          createdAtMs: Number(op.createdAtMs) || Date.now(),
          updatedAtMs: Number(op.updatedAtMs) || Date.now(),
        });
      }
      if (cleanedOps.length > 0) pendingItemOpsByOwner[owner] = cleanedOps;
    }
  }

  const pendingClearOpsByOwner: Record<string, PendingClearOperation> = {};
  if (raw.pendingClearOpsByOwner && typeof raw.pendingClearOpsByOwner === 'object') {
    for (const [owner, val] of Object.entries<any>(raw.pendingClearOpsByOwner)) {
      if (!val || typeof val !== 'object' || typeof val.clearOpId !== 'string' || !val.clearOpId.trim()) continue;
      if (!isValidVersionInt(val.baseVersion)) continue;
      pendingClearOpsByOwner[owner] = {
        ownerId: typeof val.ownerId === 'string' && val.ownerId.trim() ? val.ownerId.trim() : owner,
        clearOpId: val.clearOpId.trim(),
        baseVersion: val.baseVersion,
        snapshotItems: sanitizeCartItemsList(val.snapshotItems),
        createdAtMs: Number(val.createdAtMs) || Date.now(),
      };
    }
  }

  let legacyUnscopedPendingMerge: LegacyUnscopedPendingMerge | null = null;
  if (
    raw.legacyUnscopedPendingMerge &&
    typeof raw.legacyUnscopedPendingMerge === 'object' &&
    typeof raw.legacyUnscopedPendingMerge.mergeOpId === 'string' &&
    raw.legacyUnscopedPendingMerge.mergeOpId.trim()
  ) {
    const items = sanitizeCartItemsList(raw.legacyUnscopedPendingMerge.items);
    if (items.length > 0) {
      const candRaw = raw.legacyUnscopedPendingMerge.candidateOwnerId;
      legacyUnscopedPendingMerge = {
        mergeOpId: raw.legacyUnscopedPendingMerge.mergeOpId.trim(),
        items,
        createdAtMs: Number(raw.legacyUnscopedPendingMerge.createdAtMs) || Date.now(),
        candidateOwnerId: typeof candRaw === 'string' && candRaw.startsWith('member:') ? candRaw.trim() : null,
      };
    }
  }

  const rejectedOpNoticesByOwner: Record<string, RejectedCartOpNotice[]> = {};
  if (raw.rejectedOpNoticesByOwner && typeof raw.rejectedOpNoticesByOwner === 'object') {
    for (const [owner, list] of Object.entries<any>(raw.rejectedOpNoticesByOwner)) {
      if (!Array.isArray(list)) continue;
      const valid = list
        .filter((n) => n && typeof n === 'object' && typeof n.opId === 'string' && typeof n.productId === 'string')
        .map((n) => ({
          opId: String(n.opId),
          kind: (n.kind === 'add' || n.kind === 'update_qty' || n.kind === 'remove' ? n.kind : 'add') as PendingCartItemOpKind,
          productId: String(n.productId),
          productName: String(n.productName || n.productId),
          ...(n.variantId ? { variantId: String(n.variantId) } : {}),
          reason: (n.reason || 'rejected_by_server') as RejectedCartOpReason,
          ...(n.errorCode ? { errorCode: String(n.errorCode) } : {}),
          ...(n.message ? { message: String(n.message) } : {}),
          createdAtMs: Number(n.createdAtMs) || Date.now(),
        }))
        .slice(-10);
      if (valid.length > 0) rejectedOpNoticesByOwner[owner] = valid;
    }
  }

  const unmergedLocalItemsByOwner: Record<string, StoredCartItem[]> = {};
  if (raw.unmergedLocalItemsByOwner && typeof raw.unmergedLocalItemsByOwner === 'object') {
    for (const [owner, list] of Object.entries<any>(raw.unmergedLocalItemsByOwner)) {
      const cleaned = sanitizeCartItemsList(list);
      if (cleaned.length > 0) unmergedLocalItemsByOwner[owner] = cleaned;
    }
  }

  return {
    schemaVersion: 2,
    revisionSeq,
    ownerId,
    serverVersion,
    versionFloor,
    serverConfirmedItems: sanitizeCartItemsList(raw.serverConfirmedItems),
    serverCapabilities,
    guestItems: sanitizeCartItemsList(raw.guestItems),
    pendingGuestMergeByOwner,
    pendingItemOpsByOwner,
    pendingClearOpsByOwner,
    legacyUnscopedPendingMerge,
    rejectedOpNoticesByOwner,
    unmergedLocalItemsByOwner,
    legacyUnprovenItems: sanitizeCartItemsList(raw.legacyUnprovenItems),
    updatedAtMs: Number(raw.updatedAtMs) || Date.now(),
  };
}

function itemMatches(item: StoredCartItem, productId: string, variantId?: string): boolean {
  const itemVid = item.variantId || '';
  const targetVid = variantId || '';
  return item.productId === productId && (variantId !== undefined ? itemVid === targetVid : true);
}

/**
 * Pure projection of the visible cart items for `activeOwnerId`.
 * Guarantees server sync/merge responses NEVER erase queued item ops and atomic reconcile-and-pop NEVER doubles qty.
 */
export function projectEffectiveCartItems(
  record: AtomicCartRecordV2,
  activeOwnerId: string | null
): StoredCartItem[] {
  if (!activeOwnerId) {
    return record.guestItems.map((i) => ({ ...i }));
  }

  let base: StoredCartItem[] = [];
  if (record.ownerId === activeOwnerId) {
    base = record.serverConfirmedItems.map((i) => ({ ...i }));
  } else if (record.ownerId === 'legacy_unproven') {
    base = record.legacyUnprovenItems.map((i) => ({ ...i }));
  } else if (record.ownerId === null && record.guestItems.length > 0 && !record.pendingGuestMergeByOwner[activeOwnerId]) {
    base = record.guestItems.map((i) => ({ ...i }));
  } else {
    base = [];
  }

  const pendingMerge = record.pendingGuestMergeByOwner[activeOwnerId];
  if (pendingMerge && pendingMerge.items.length > 0) {
    for (const gItem of pendingMerge.items) {
      const idx = base.findIndex(
        (b) => b.productId === gItem.productId && (b.variantId || '') === (gItem.variantId || '')
      );
      if (idx >= 0) {
        base[idx] = {
          ...base[idx],
          quantity: Math.max(1, Number(base[idx].quantity) || 1) + Math.max(1, Number(gItem.quantity) || 1),
        };
      } else {
        base.push({ ...gItem, quantity: Math.max(1, Number(gItem.quantity) || 1) });
      }
    }
  }

  const pendingOps = record.pendingItemOpsByOwner[activeOwnerId] || [];
  for (const op of pendingOps) {
    if (op.kind === 'add' && op.item) {
      const addQty = Math.max(1, Math.floor(Number(op.quantity ?? op.item.quantity) || 1));
      const idx = base.findIndex(
        (b) => b.productId === op.productId && (b.variantId || '') === (op.variantId || '')
      );
      if (idx >= 0) {
        base[idx] = {
          ...base[idx],
          quantity: Math.max(1, Number(base[idx].quantity) || 1) + addQty,
        };
      } else {
        base.push({ ...op.item, quantity: addQty });
      }
    } else if (op.kind === 'update_qty') {
      const nextQty = Math.max(0, Math.floor(Number(op.quantity) || 0));
      if (nextQty <= 0) {
        base = base.filter((b) => !itemMatches(b, op.productId, op.variantId));
      } else {
        base = base.map((b) => (itemMatches(b, op.productId, op.variantId) ? { ...b, quantity: nextQty } : b));
      }
    } else if (op.kind === 'remove') {
      base = base.filter((b) => !itemMatches(b, op.productId, op.variantId));
    }
  }

  return base;
}

export function readV1MirrorMetaFromLocalStorage(): CartV1MirrorMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CART_V1_MIRROR_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rev = Number(parsed.mirroredRevisionSeq);
    if (!Number.isInteger(rev) || rev < 0) return null;
    if (typeof parsed.mirroredDigest !== 'string' || !parsed.mirroredDigest.trim()) return null;
    return {
      mirroredRevisionSeq: rev,
      mirroredDigest: parsed.mirroredDigest.trim(),
      mirroredOwnerId:
        parsed.mirroredOwnerId === null
          ? null
          : typeof parsed.mirroredOwnerId === 'string' && parsed.mirroredOwnerId.trim()
            ? parsed.mirroredOwnerId.trim()
            : null,
      writing: Boolean(parsed.writing),
      prevMirroredDigest:
        typeof parsed.prevMirroredDigest === 'string' && parsed.prevMirroredDigest.trim()
          ? parsed.prevMirroredDigest.trim()
          : null,
      updatedAtMs: Number(parsed.updatedAtMs) || 0,
    };
  } catch {
    return null;
  }
}

export function syncV1MirrorAfterCommit(
  record: AtomicCartRecordV2,
  displayOwnerId: string | null,
  options?: { skipWrite?: boolean }
): void {
  if (options?.skipWrite || typeof window === 'undefined') return;
  try {
    // Monotonic mirror guard: NEVER overwrite a newer cross-tab mirror revision with an older revision!
    const existingMeta = readV1MirrorMetaFromLocalStorage();
    if (existingMeta && existingMeta.mirroredRevisionSeq > record.revisionSeq) {
      return;
    }

    const projected = projectEffectiveCartItems(record, displayOwnerId);
    const digest = computeCartItemsDigest(projected);
    const now = Date.now();

    // Phase 1: announce in-progress mirror write BEFORE updating v1 value so another tab's
    // `storage` event listener never misclassifies a concurrent v2 tab mirror as an external legacy v1 write.
    const writingMeta: CartV1MirrorMeta = {
      mirroredRevisionSeq: record.revisionSeq,
      mirroredDigest: digest,
      mirroredOwnerId: displayOwnerId,
      writing: true,
      prevMirroredDigest: existingMeta?.mirroredDigest ?? null,
      updatedAtMs: now,
    };
    localStorage.setItem(CART_V1_MIRROR_META_KEY, JSON.stringify(writingMeta));

    // Re-check monotonic revision right before writing v1 value
    const midMeta = readV1MirrorMetaFromLocalStorage();
    if (midMeta && midMeta.mirroredRevisionSeq > record.revisionSeq) {
      return;
    }

    // Phase 2: write legacy v1 mirror
    localStorage.setItem(CART_V1_STORAGE_KEY, JSON.stringify(projected));

    // Phase 3: finalize mirrorMeta (`writing: false`, drop prevMirroredDigest so any later legacy v1 revert is 100% caught!)
    const afterMeta = readV1MirrorMetaFromLocalStorage();
    if (afterMeta && afterMeta.mirroredRevisionSeq > record.revisionSeq) {
      return;
    }
    const finalMeta: CartV1MirrorMeta = {
      mirroredRevisionSeq: record.revisionSeq,
      mirroredDigest: digest,
      mirroredOwnerId: displayOwnerId,
      writing: false,
      updatedAtMs: Date.now(),
    };
    localStorage.setItem(CART_V1_MIRROR_META_KEY, JSON.stringify(finalMeta));
  } catch {
    // Best-effort legacy mirror only — IDB commit is already durable
  }
}

/**
 * One-time migration from `075637c` (`pine_marketplace_cart_v1` + `pine_marketplace_cart_meta_v1`)
 * into `AtomicCartRecordV2` (executed inside the very first IDB `readwrite` transaction).
 */
export function migrateFromV1LocalStorageIfNeeded(hasAuthToken: boolean): {
  record: AtomicCartRecordV2;
  migrated: boolean;
} {
  const base = createEmptyAtomicCartRecord();
  base.revisionSeq = 1;
  base.updatedAtMs = Date.now();

  if (typeof window === 'undefined') {
    return { record: base, migrated: false };
  }

  let rawV1: string | null = null;
  let rawMetaV1: string | null = null;
  try {
    rawV1 = localStorage.getItem(CART_V1_STORAGE_KEY);
    rawMetaV1 = localStorage.getItem(CART_V1_META_KEY);
  } catch {
    return { record: base, migrated: false };
  }

  let v1Items: StoredCartItem[] = [];
  if (rawV1) {
    try {
      v1Items = sanitizeCartItemsList(JSON.parse(rawV1));
    } catch {
      v1Items = [];
    }
  }

  if (!rawMetaV1) {
    if (v1Items.length === 0) {
      return { record: base, migrated: false };
    }
    if (hasAuthToken) {
      base.ownerId = 'legacy_unproven';
      base.legacyUnprovenItems = v1Items;
      return { record: base, migrated: true };
    }
    base.ownerId = null;
    base.guestItems = v1Items;
    return { record: base, migrated: true };
  }

  try {
    const metaV1 = JSON.parse(rawMetaV1);
    if (!metaV1 || typeof metaV1 !== 'object' || Array.isArray(metaV1)) {
      if (v1Items.length > 0) {
        if (hasAuthToken) {
          base.ownerId = 'legacy_unproven';
          base.legacyUnprovenItems = v1Items;
        } else {
          base.guestItems = v1Items;
        }
        return { record: base, migrated: true };
      }
      return { record: base, migrated: false };
    }

    const ownerId =
      metaV1.ownerId === null
        ? null
        : typeof metaV1.ownerId === 'string' && metaV1.ownerId.trim()
          ? metaV1.ownerId.trim()
          : null;
    const serverVersion = isValidVersionInt(metaV1.serverVersion) ? metaV1.serverVersion : null;

    base.ownerId = ownerId;
    base.serverVersion = serverVersion;

    // Preserve pendingClearOpsByOwner intact
    if (metaV1.pendingClearOpsByOwner && typeof metaV1.pendingClearOpsByOwner === 'object') {
      for (const [k, v] of Object.entries<any>(metaV1.pendingClearOpsByOwner)) {
        if (v && typeof v === 'object' && typeof v.clearOpId === 'string' && v.clearOpId.trim() && isValidVersionInt(v.baseVersion)) {
          base.pendingClearOpsByOwner[k] = {
            ownerId: typeof v.ownerId === 'string' && v.ownerId.trim() ? v.ownerId.trim() : k,
            clearOpId: v.clearOpId.trim(),
            baseVersion: v.baseVersion,
            snapshotItems: sanitizeCartItemsList(v.snapshotItems),
            createdAtMs: Number(v.createdAtMs) || Date.now(),
          };
        }
      }
    }

    // Preserve unscoped `pendingGuestMerge` from 075637c into `legacyUnscopedPendingMerge` (never drop!)
    let migratedLegacyPendingMerge = false;
    if (
      metaV1.pendingGuestMerge &&
      typeof metaV1.pendingGuestMerge === 'object' &&
      typeof metaV1.pendingGuestMerge.mergeOpId === 'string' &&
      metaV1.pendingGuestMerge.mergeOpId.trim()
    ) {
      const mergeItems = sanitizeCartItemsList(metaV1.pendingGuestMerge.items);
      if (mergeItems.length > 0) {
        const candidateOwnerId =
          typeof ownerId === 'string' && ownerId.startsWith('member:') ? ownerId : null;
        base.legacyUnscopedPendingMerge = {
          mergeOpId: metaV1.pendingGuestMerge.mergeOpId.trim(),
          items: mergeItems,
          createdAtMs: Number(metaV1.pendingGuestMerge.createdAtMs) || Date.now(),
          candidateOwnerId,
        };
        migratedLegacyPendingMerge = true;
      }
    }

    if (ownerId === 'legacy_unproven') {
      base.legacyUnprovenItems = v1Items;
    } else if (ownerId && ownerId.startsWith('member:')) {
      base.serverConfirmedItems = v1Items;
      const unmerged = sanitizeCartItemsList(metaV1.unmergedLocalItems);
      if (unmerged.length > 0) {
        base.unmergedLocalItemsByOwner[ownerId] = unmerged;
      }
    } else {
      // Guest cart: if legacy pendingGuestMerge already captured these exact guest items, keep guestItems empty to avoid double-merge
      base.guestItems = migratedLegacyPendingMerge ? [] : v1Items;
    }

    return { record: base, migrated: true };
  } catch {
    return { record: base, migrated: false };
  }
}

/**
 * Browser production backend backed strictly by IndexedDB `IDBTransaction('readwrite')`.
 * Zero reliance on Web Locks (`navigator.locks`) and zero bypass writes outside transactions.
 */
export class IndexedDbCartStorage implements CartStorageBackend {
  public readonly kind = 'indexeddb' as const;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private localChain: Promise<unknown> = Promise.resolve();
  private readonly dbName: string;

  constructor(dbName = CART_IDB_DB_NAME) {
    this.dbName = dbName;
  }

  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const req = indexedDB.open(this.dbName, CART_IDB_DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(CART_IDB_STORE_NAME)) {
            db.createObjectStore(CART_IDB_STORE_NAME);
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try {
              db.close();
            } catch {}
            this.dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          this.dbPromise = null;
          reject(req.error || new Error('Failed to open IndexedDB cart store'));
        };
        req.onblocked = () => {
          this.dbPromise = null;
          reject(new Error('IndexedDB cart store open blocked'));
        };
      } catch (err) {
        this.dbPromise = null;
        reject(err);
      }
    });
    return this.dbPromise;
  }

  public async ensureInitialized(hasAuthToken: boolean): Promise<AtomicCartRecordV2> {
    const res = await this.runTransaction(hasAuthToken, (current) => ({
      next: current,
      result: current,
      changed: false,
    }));
    return res.record;
  }

  public async readRecord(hasAuthToken: boolean): Promise<AtomicCartRecordV2> {
    const db = await this.openDb();
    const existing = await new Promise<AtomicCartRecordV2 | null>((resolve, reject) => {
      try {
        const tx = db.transaction([CART_IDB_STORE_NAME], 'readonly');
        const store = tx.objectStore(CART_IDB_STORE_NAME);
        const getReq = store.get(CART_IDB_SINGLETON_KEY);
        getReq.onsuccess = () => {
          resolve(getReq.result ? sanitizeAtomicCartRecord(getReq.result) : null);
        };
        getReq.onerror = () => reject(getReq.error || new Error('IndexedDB read error'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB read aborted'));
      } catch (err) {
        reject(err);
      }
    });
    if (existing) return existing;
    return this.ensureInitialized(hasAuthToken);
  }

  public runTransaction<T>(
    hasAuthToken: boolean,
    mutator: (current: AtomicCartRecordV2) => { next: AtomicCartRecordV2; result: T; changed: boolean }
  ): Promise<CartStorageTxOutcome<T>> {
    const task = this.localChain.then(async () => {
      const db = await this.openDb();
      return new Promise<CartStorageTxOutcome<T>>((resolve, reject) => {
        let txResult: CartStorageTxOutcome<T> | null = null;
        let settled = false;
        const fail = (err: unknown) => {
          if (settled) return;
          settled = true;
          reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB transaction failed')));
        };
        try {
          const tx = db.transaction([CART_IDB_STORE_NAME], 'readwrite');
          const store = tx.objectStore(CART_IDB_STORE_NAME);
          const getReq = store.get(CART_IDB_SINGLETON_KEY);

          getReq.onsuccess = () => {
            try {
              let baseRecord: AtomicCartRecordV2;
              let mustPersist = false;
              if (getReq.result) {
                baseRecord = sanitizeAtomicCartRecord(getReq.result);
              } else {
                const migrated = migrateFromV1LocalStorageIfNeeded(hasAuthToken);
                baseRecord = migrated.record;
                mustPersist = true;
              }

              const workingCopy = cloneAtomicCartRecord(baseRecord);
              const out = mutator(workingCopy);
              const changed = Boolean(out.changed);
              let finalRecord = baseRecord;

              if (changed || mustPersist) {
                finalRecord = sanitizeAtomicCartRecord(out.next);
                finalRecord.revisionSeq = changed
                  ? Math.max(baseRecord.revisionSeq + 1, 1)
                  : Math.max(baseRecord.revisionSeq, 1);
                finalRecord.updatedAtMs = Date.now();
                const putReq = store.put(finalRecord, CART_IDB_SINGLETON_KEY);
                putReq.onerror = () => {
                  try {
                    tx.abort();
                  } catch {}
                  fail(putReq.error || new Error('IndexedDB put failed'));
                };
              }

              txResult = {
                record: cloneAtomicCartRecord(finalRecord),
                result: out.result,
                changed,
              };
            } catch (err) {
              try {
                tx.abort();
              } catch {}
              fail(err);
            }
          };

          getReq.onerror = () => fail(getReq.error || new Error('IndexedDB get failed'));
          tx.oncomplete = () => {
            if (settled) return;
            settled = true;
            if (txResult) {
              resolve(txResult);
            } else {
              fail(new Error('IndexedDB transaction completed without result'));
            }
          };
          tx.onerror = () => fail(tx.error || new Error('IndexedDB transaction error'));
          tx.onabort = () => fail(tx.error || new Error('IndexedDB transaction aborted'));
        } catch (err) {
          fail(err);
        }
      });
    });

    this.localChain = task.catch(() => {});
    return task;
  }

  public close(): void {
    const p = this.dbPromise;
    this.dbPromise = null;
    if (p) {
      p.then((db) => {
        try {
          db.close();
        } catch {}
      }).catch(() => {});
    }
  }
}

export interface MemoryCartStorageFaultHooks {
  /** Called inside a write tx AFTER reading `current` and BEFORE committing `next`; may pause or throw to simulate mid-tx close/abort */
  beforeCommit?: (info: { txId: number; current: AtomicCartRecordV2; next: AtomicCartRecordV2; changed: boolean }) => Promise<void> | void;
  /** If set, the next write transaction fails with this error (e.g. QuotaExceededError) and leaves stored record untouched */
  failNextWriteError?: Error | null;
  /** If true, skips mirror write once so tests can simulate interruption between IDB commit and v1 mirror sync */
  skipNextMirrorWrite?: boolean;
}

/**
 * Deterministic ACID in-memory storage backend implementing exact IndexedDB `readwrite` serialization.
 * Used in Node/SQLite test suites (including shared 2-tab tests and fault injection) and SSR fallback.
 */
export class MemoryCartStorage implements CartStorageBackend {
  public readonly kind = 'memory' as const;
  private stored: AtomicCartRecordV2 | null = null;
  private txChain: Promise<unknown> = Promise.resolve();
  private txCounter = 0;
  private readonly allowV1Migration: boolean;
  public hooks: MemoryCartStorageFaultHooks = {};

  constructor(options?: { initialRecord?: AtomicCartRecordV2 | null; allowV1Migration?: boolean }) {
    this.stored = options?.initialRecord ? cloneAtomicCartRecord(options.initialRecord) : null;
    this.allowV1Migration = options?.allowV1Migration !== false;
  }

  public getRawRecordSync(): AtomicCartRecordV2 | null {
    return this.stored ? cloneAtomicCartRecord(this.stored) : null;
  }

  public reset(initialRecord: AtomicCartRecordV2 | null = null): void {
    this.stored = initialRecord ? cloneAtomicCartRecord(initialRecord) : null;
  }

  public async ensureInitialized(hasAuthToken: boolean): Promise<AtomicCartRecordV2> {
    const res = await this.runTransaction(hasAuthToken, (current) => ({
      next: current,
      result: current,
      changed: false,
    }));
    return res.record;
  }

  public async readRecord(hasAuthToken: boolean): Promise<AtomicCartRecordV2> {
    if (this.stored) return cloneAtomicCartRecord(this.stored);
    return this.ensureInitialized(hasAuthToken);
  }

  public runTransaction<T>(
    hasAuthToken: boolean,
    mutator: (current: AtomicCartRecordV2) => { next: AtomicCartRecordV2; result: T; changed: boolean }
  ): Promise<CartStorageTxOutcome<T>> {
    const task = this.txChain.then(async () => {
      const txId = ++this.txCounter;
      let baseRecord: AtomicCartRecordV2;
      let mustPersist = false;
      if (this.stored) {
        baseRecord = cloneAtomicCartRecord(this.stored);
      } else if (this.allowV1Migration) {
        const migrated = migrateFromV1LocalStorageIfNeeded(hasAuthToken);
        baseRecord = migrated.record;
        mustPersist = true;
      } else {
        baseRecord = createEmptyAtomicCartRecord();
        baseRecord.revisionSeq = 1;
        mustPersist = true;
      }

      const workingCopy = cloneAtomicCartRecord(baseRecord);
      const out = mutator(workingCopy);
      const changed = Boolean(out.changed);

      let candidateNext = baseRecord;
      if (changed || mustPersist) {
        candidateNext = sanitizeAtomicCartRecord(out.next);
        candidateNext.revisionSeq = changed
          ? Math.max(baseRecord.revisionSeq + 1, 1)
          : Math.max(baseRecord.revisionSeq, 1);
        candidateNext.updatedAtMs = Date.now();
      }

      if (changed && this.hooks.failNextWriteError) {
        const err = this.hooks.failNextWriteError;
        this.hooks.failNextWriteError = null;
        throw err;
      }

      if (this.hooks.beforeCommit) {
        await this.hooks.beforeCommit({
          txId,
          current: cloneAtomicCartRecord(baseRecord),
          next: cloneAtomicCartRecord(candidateNext),
          changed,
        });
      }

      if (changed || mustPersist) {
        this.stored = cloneAtomicCartRecord(candidateNext);
      }

      return {
        record: cloneAtomicCartRecord(this.stored || candidateNext),
        result: out.result,
        changed,
      };
    });

    this.txChain = task.catch(() => {});
    return task;
  }
}

export function createDefaultCartStorage(): CartStorageBackend {
  if (typeof indexedDB !== 'undefined' && typeof window !== 'undefined') {
    return new IndexedDbCartStorage();
  }
  return new MemoryCartStorage({ allowV1Migration: true });
}
