/**
 * Multi-Store Marketplace Shopping Cart Service (v3 — IndexedDB ACID + FIFO Item-Op Queue)
 *
 * Cross-tab anti-loss & anti-accidental-clear architecture:
 * 1. The single durable write source across all tabs is IndexedDB `universal_mall_cart_v2` (`IDBTransaction('readwrite')`)
 *    via `CartStorageBackend` (does NOT depend on `navigator.locks`, ZERO bypass write paths outside transactions).
 * 2. The `localStorage` mirror (`pine_marketplace_cart_v1`) is written ONLY AFTER IDB commits, alongside
 *    `pine_marketplace_cart_v1_mirror_meta` (`{ mirroredRevisionSeq, mirroredDigest }`) to distinguish
 *    a slightly delayed mirror from a legacy `v1` tab modifying `v1`.
 * 3. Signing in from a guest cart atomically freezes 1 immutable snapshot + 1 `mergeOpId` with `payloadHash`
 *    and clears `guestItems` inside the SAME IDB transaction; all subsequent add/update/remove mutations enqueue
 *    into the durable FIFO queue `pendingItemOpsByOwner[ownerId]` and dispatch head-first with `op_id` + `X-Idempotency-Key`.
 * 4. Every async response verifies live session guards (`resolveLiveActiveOwnerId()` reading both `localStorage`
 *    and `sessionStorage` + `accountSessionSeq`), never trusting stale captured `memberId`/`token` values.
 */

import { broadcastCrossTabEvent, subscribeCrossTabEvents } from '../utils/crossTabSync';
import { tStatic } from '../context/LanguageContext';
import {
  AtomicCartRecordV2,
  CART_V1_STORAGE_KEY,
  CartServerCapabilities,
  CartStorageBackend,
  LegacyUnscopedPendingMerge,
  MemoryCartStorage,
  PendingCartItemOp,
  PendingCartItemOpKind,
  PendingClearOperation,
  PendingGuestMergeOperation,
  RejectedCartOpNotice,
  StoredCartItem,
  cloneAtomicCartRecord,
  computeCartItemsDigest,
  computeClientItemOpPayloadHash,
  computeClientMergeOpPayloadHash,
  createDefaultCartStorage,
  createEmptyAtomicCartRecord,
  isDeletedTestCartItem,
  migrateFromV1LocalStorageIfNeeded,
  normalizeCartItemInput,
  projectEffectiveCartItems,
  readV1MirrorMetaFromLocalStorage,
  sanitizeCartItemsList,
  syncV1MirrorAfterCommit,
} from './cartStorage';

export type CartItem = StoredCartItem;
export {
  isDeletedTestCartItem,
  computeCartItemsDigest,
  computeClientItemOpPayloadHash,
  computeClientMergeOpPayloadHash,
  MemoryCartStorage,
};
export type {
  AtomicCartRecordV2,
  CartServerCapabilities,
  CartStorageBackend,
  LegacyUnscopedPendingMerge,
  PendingCartItemOp,
  PendingCartItemOpKind,
  PendingClearOperation,
  PendingGuestMergeOperation,
  RejectedCartOpNotice,
};

export interface StoreCartGroup {
  sellerId: string;
  sellerName: string;
  sellerSlug?: string;
  sellerAvatar?: string;
  items: CartItem[];
  subtotal: number;
}

export interface CartSnapshotWithVersion {
  items: CartItem[];
  itemsDigest: string;
  serverVersion: number | null;
  versionFloor: number;
  ownerId: string | null;
  revisionSeq: number;
  hasPendingGuestMerge: boolean;
  hasPendingItemOps: boolean;
  hasPausedAuthOps: boolean;
  pendingClearOp: PendingClearOperation | null;
  /** Only populated when `candidateOwnerId === null` so user B never sees user A's legacy merge prompt */
  legacyUnscopedPendingMerge: LegacyUnscopedPendingMerge | null;
  rejectedOpNotices: RejectedCartOpNotice[];
  unmergedLocalItems: CartItem[];
}

export type ClearCartOutcome =
  | 'cleared'
  | 'already_cleared'
  | 'rejected'
  | 'unverified'
  | 'conflict'
  | 'precondition_required'
  | 'version_required';

export interface ClearCartResult {
  ok: boolean;
  outcome: ClearCartOutcome;
  items: CartItem[];
  cartVersion: number | null;
  clearOpId?: string;
  baseVersion?: number;
  pendingReconcile?: boolean;
  idempotentReplay?: boolean;
  cartChangedSinceClear?: boolean;
  reloadRequired?: boolean;
  errorCode?: string;
  error?: string;
}

export type ReconcileClearStatus =
  | 'still_unverified'
  | 'confirmed_op_cleared'
  | 'cart_currently_empty'
  | 'cleared_then_changed'
  | 'unchanged_at_base_version'
  | 'cart_changed_review_required'
  | 'no_pending_op';

export interface ReconcileClearResult {
  ok: boolean;
  status: ReconcileClearStatus;
  items: CartItem[];
  cartVersion: number | null;
  retryClearOpId?: string;
  retryBaseVersion?: number;
  error?: string;
}

export interface ClearCartCallOptions {
  token?: string;
  memberId?: string;
  expectedOwnerId?: string | null;
  expectedVersion?: number | null;
  expectedItemsDigest?: string;
  clearOpId?: string;
  snapshotItems?: CartItem[];
  timeoutMs?: number;
}

export interface CartAuthContextOptions {
  token?: string;
  memberId?: string;
  timeoutMs?: number;
}

export type CartMutationCode =
  | 'ADDED'
  | 'ALREADY_IN_CART'
  | 'INVALID_PRODUCT'
  | 'STORAGE_ERROR'
  | 'UPDATED';

export interface DurableCartMutationResult {
  success: boolean;
  committed: boolean;
  code?: CartMutationCode;
  displayName?: string;
  alreadyInCart?: boolean;
  storageError?: boolean;
  error?: string;
  message: string;
  count: number;
  items: CartItem[];
  opId?: string;
}

function formatCartItemDisplayName(productName: string, variantName?: string): string {
  const cleanProduct = String(productName || '').trim();
  const cleanVariant = String(variantName || '').trim();
  if (!cleanVariant) return cleanProduct;
  if (cleanVariant.toLowerCase() === cleanProduct.toLowerCase()) return cleanProduct;
  return `${cleanProduct} (${cleanVariant})`;
}

export interface AddToCartOptions {
  allowIncrementExisting?: boolean;
}

function isValidServerVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 2_147_483_647;
}

function parseServerCapabilities(raw: any): CartServerCapabilities {
  if (raw && typeof raw === 'object') {
    return {
      itemOpReceipts: Boolean(raw.item_op_receipts ?? raw.itemOpReceipts),
      versionFloor: Boolean(raw.version_floor ?? raw.versionFloor),
    };
  }
  return { itemOpReceipts: false, versionFloor: false };
}

function generateOperationId(prefix: 'clear' | 'merge' | 'item'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
    }
  } catch {}
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function parseUserIdFromToken(token: string): string | null {
  const clean = String(token || '').trim();
  if (!clean) return null;

  if (clean.startsWith('pine_edge_tok_') || clean.startsWith('wcg_edge_tok_')) {
    const raw = clean.startsWith('pine_edge_tok_')
      ? clean.slice('pine_edge_tok_'.length)
      : clean.slice('wcg_edge_tok_'.length);
    const parts = raw.split('_');
    if (parts.length >= 4) {
      const userId = parts.slice(0, parts.length - 3).join('_').trim();
      if (userId) return userId;
    }
  }

  const dotParts = clean.split('.');
  if (dotParts.length === 3 && typeof atob === 'function') {
    try {
      const b64 = dotParts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const payload = JSON.parse(atob(padded));
      const id = String(payload?.sub || payload?.id || payload?.userId || payload?.memberId || '').trim();
      if (id) return id;
    } catch {}
  }

  return null;
}

function readStoredUserProfileId(): string | null {
  if (typeof window === 'undefined') return null;
  const keys = ['pine_current_user', 'wcg_auth_user', 'wcg_user', 'pine_user'];
  const storages: Storage[] = [];
  try {
    if (typeof localStorage !== 'undefined' && localStorage) storages.push(localStorage);
  } catch {}
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage) storages.push(sessionStorage);
  } catch {}

  for (const store of storages) {
    for (const key of keys) {
      try {
        const raw = store.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const id = String(parsed?.id || parsed?.member_id || '').trim();
        if (id) return id;
      } catch {}
    }
  }
  return null;
}

function normalizeOwnerId(memberId: string | null | undefined): string | null {
  const clean = String(memberId || '').trim();
  if (!clean) return null;
  return clean.startsWith('member:') ? clean : `member:${clean}`;
}

export class CartService {
  private storage: CartStorageBackend;
  private cachedRecord: AtomicCartRecordV2;
  private initialized = false;
  private initPromise: Promise<AtomicCartRecordV2> | null = null;

  private lastAppliedRevisionSeq = 0;
  private activeOwnerIdHint: string | null = null;
  private lastObservedLiveOwnerId: string | null = null;
  private accountSessionSeq = 0;
  private mutationEpoch = 0;

  // In-memory optimistic preview ONLY for synchronous backward-compat wrappers while IDB tx is pending
  private optimisticPreviewItems: CartItem[] | null = null;
  private optimisticPreviewOwnerId: string | null = null;
  private optimisticPreviewSeq = 0;

  private isSyncing = false;
  private activeSyncAbortController: AbortController | null = null;
  private inFlightClearPromise: Promise<ClearCartResult> | null = null;
  private inFlightReconcilePromise: Promise<ReconcileClearResult> | null = null;
  private drainPromise: Promise<void> | null = null;
  private drainRequestedAgain = false;
  private legacyProbeCheckedKey: string | null = null;

  private unsubscribeCrossTab: (() => void) | null = null;

  constructor(options?: { storage?: CartStorageBackend; disableAutoCrossTab?: boolean }) {
    this.storage = options?.storage || createDefaultCartStorage();
    this.cachedRecord = createEmptyAtomicCartRecord();
    if (!options?.disableAutoCrossTab && typeof window !== 'undefined') {
      this.attachCrossTabListeners();
    }
  }

  private attachCrossTabListeners(): void {
    if (this.unsubscribeCrossTab || typeof window === 'undefined') return;
    if (typeof window.addEventListener !== 'function') return;
    this.unsubscribeCrossTab = subscribeCrossTabEvents((ev) => {
      if (ev.type === 'CART_UPDATED') {
        void this.handleCrossTabCartEvent({
          revisionSeq: ev.revisionSeq,
          cartV1External: ev.cartV1External,
        });
      } else if (ev.type === 'AUTH_LOGOUT' || ev.type === 'AUTH_UPDATED') {
        this.syncLiveSessionSeq();
        void this.reloadFromStorageAndNotify();
      }
    });
  }

  public dispose(): void {
    if (this.unsubscribeCrossTab) {
      this.unsubscribeCrossTab();
      this.unsubscribeCrossTab = null;
    }
    this.storage.close?.();
  }

  public setStorageBackendForTest(backend: CartStorageBackend): void {
    this.storage.close?.();
    this.storage = backend;
    this.cachedRecord = createEmptyAtomicCartRecord();
    this.initialized = false;
    this.initPromise = null;
    this.lastAppliedRevisionSeq = 0;
    this.optimisticPreviewItems = null;
    this.optimisticPreviewOwnerId = null;
    this.optimisticPreviewSeq += 1;
    this.legacyProbeCheckedKey = null;
    this.isSyncing = false;
    this.inFlightClearPromise = null;
    this.inFlightReconcilePromise = null;
    this.drainPromise = null;
    this.drainRequestedAgain = false;
  }

  public getStorageBackendKind(): 'indexeddb' | 'memory' {
    return this.storage.kind;
  }

  private getStoredAuthToken(explicitToken?: string): string {
    if (explicitToken && explicitToken.trim()) return explicitToken.trim();
    if (typeof window === 'undefined') return '';
    try {
      const fromLocal = typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : null;
      if (fromLocal && fromLocal.trim()) return fromLocal.trim();
    } catch {}
    try {
      const fromSession = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : null;
      if (fromSession && fromSession.trim()) return fromSession.trim();
    } catch {}
    return '';
  }

  private getLiveBrowserAuthToken(): string {
    return this.getStoredAuthToken(undefined);
  }

  private getAuthHeader(explicitToken?: string, extra?: Record<string, string>): HeadersInit {
    const token = this.getStoredAuthToken(explicitToken);
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(extra || {}),
    };
  }

  /**
   * Resolves the LIVE active account strictly from current browser session (`localStorage` + `sessionStorage`).
   * Never trusts previously captured `opts.memberId` or `opts.token`.
   */
  public resolveLiveActiveOwnerId(): string | null {
    const liveToken = this.getLiveBrowserAuthToken();
    if (!liveToken) return null;

    const fromToken = parseUserIdFromToken(liveToken);
    if (fromToken) return `member:${fromToken}`;

    const fromProfile = readStoredUserProfileId();
    if (fromProfile) return `member:${fromProfile}`;

    if (this.activeOwnerIdHint) return this.activeOwnerIdHint;
    return 'member:authenticated';
  }

  /**
   * Resolves stable owner ID (kept backward-compatible for callers passing explicit context).
   */
  public resolveStableOwnerId(explicitMemberId?: string | null, explicitToken?: string): string | null {
    const cleanExplicitId = normalizeOwnerId(explicitMemberId);
    if (cleanExplicitId) return cleanExplicitId;

    const token = this.getStoredAuthToken(explicitToken);
    if (!token) return null;

    const fromToken = parseUserIdFromToken(token);
    if (fromToken) return `member:${fromToken}`;

    const fromProfile = readStoredUserProfileId();
    if (fromProfile) return `member:${fromProfile}`;

    if (this.activeOwnerIdHint) return this.activeOwnerIdHint;
    return 'member:authenticated';
  }

  private syncLiveSessionSeq(): string | null {
    const liveOwner = this.resolveLiveActiveOwnerId();
    if (liveOwner !== this.lastObservedLiveOwnerId) {
      // Leaving a member account (logout or A -> B switch) bumps session seq;
      // token rotation for the SAME owner keeps accountSessionSeq unchanged!
      if (this.lastObservedLiveOwnerId !== null) {
        this.accountSessionSeq += 1;
        this.abortActiveSync();
      }
      this.lastObservedLiveOwnerId = liveOwner;
      if (liveOwner) {
        this.activeOwnerIdHint = liveOwner;
      } else {
        this.activeOwnerIdHint = null;
      }
    }
    return liveOwner;
  }

  private abortActiveSync(): void {
    this.mutationEpoch += 1;
    if (this.activeSyncAbortController) {
      try {
        this.activeSyncAbortController.abort();
      } catch {}
      this.activeSyncAbortController = null;
    }
  }

  private emitCartUpdated(items: CartItem[]): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    const totalQtyCount = items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0);
    window.dispatchEvent(
      new CustomEvent('pine_cart_updated', {
        detail: { items, count: items.length, totalCount: totalQtyCount },
      })
    );
  }

  private emitStorageError(detail: {
    operation: string;
    productId?: string;
    productName?: string;
    error: string;
    isQuotaExceeded: boolean;
  }): void {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    try {
      window.dispatchEvent(new CustomEvent('pine_cart_storage_error', { detail }));
    } catch {}
  }

  private shouldSkipMirrorWriteForTest(): boolean {
    if (this.storage instanceof MemoryCartStorage && this.storage.hooks.skipNextMirrorWrite) {
      this.storage.hooks.skipNextMirrorWrite = false;
      return true;
    }
    return false;
  }

  private applyCommittedRecord(
    record: AtomicCartRecordV2,
    options?: {
      displayOwnerId?: string | null;
      broadcast?: boolean;
      emit?: boolean;
      clearPreviewSeq?: number;
      skipMirror?: boolean;
    }
  ): CartItem[] {
    const liveOwner = options?.displayOwnerId !== undefined ? options.displayOwnerId : this.syncLiveSessionSeq();
    // Never regress in-memory cache/mirror backwards if two commits finish out-of-order
    if (record.revisionSeq < this.lastAppliedRevisionSeq) {
      return projectEffectiveCartItems(this.cachedRecord, liveOwner);
    }
    this.cachedRecord = cloneAtomicCartRecord(record);
    this.initialized = true;
    if (record.revisionSeq > this.lastAppliedRevisionSeq) {
      this.lastAppliedRevisionSeq = record.revisionSeq;
    }
    if (options?.clearPreviewSeq !== undefined && options.clearPreviewSeq === this.optimisticPreviewSeq) {
      this.optimisticPreviewItems = null;
      this.optimisticPreviewOwnerId = null;
    }

    const projected = projectEffectiveCartItems(this.cachedRecord, liveOwner);

    if (!options?.skipMirror && !this.shouldSkipMirrorWriteForTest()) {
      syncV1MirrorAfterCommit(this.cachedRecord, liveOwner);
    }

    if (options?.broadcast) {
      broadcastCrossTabEvent('CART_UPDATED', { revisionSeq: this.cachedRecord.revisionSeq });
    }
    if (options?.emit !== false) {
      this.emitCartUpdated(projected);
    }
    return projected;
  }

  /**
   * Monotonic server-snapshot guard shared by ALL server response writers
   * (GET, DELETE clear, DELETE 409, POST/PUT/DELETE item ops, POST sync merge, reconcile probes).
   * Prevents a delayed older server response (e.g., Tab A DELETE @v81 empty) from overwriting
   * a strictly newer authoritative snapshot already committed in IndexedDB (e.g., Tab B @v82 new item).
   */
  private applyAuthoritativeServerSnapshotIfNewer(
    next: AtomicCartRecordV2,
    incoming: {
      ownerId: string;
      items: CartItem[];
      version: number;
      versionFloor?: number;
      capabilities?: CartServerCapabilities | null;
    }
  ): { applied: boolean; staleSkipped: boolean } {
    const incomingFloor =
      typeof incoming.versionFloor === 'number' && Number.isFinite(incoming.versionFloor) && incoming.versionFloor >= 0
        ? Math.floor(incoming.versionFloor)
        : 0;
    if (incomingFloor > next.versionFloor) {
      next.versionFloor = incomingFloor;
    }
    if (incoming.capabilities && !next.serverCapabilities) {
      next.serverCapabilities = incoming.capabilities;
    }

    if (
      next.ownerId === incoming.ownerId &&
      next.serverVersion !== null &&
      incoming.version < next.serverVersion
    ) {
      return { applied: false, staleSkipped: true };
    }

    next.ownerId = incoming.ownerId;
    next.serverConfirmedItems = incoming.items;
    next.serverVersion = incoming.version;
    if (incoming.capabilities) {
      next.serverCapabilities = incoming.capabilities;
    }
    return { applied: true, staleSkipped: false };
  }

  /**
   * Ensures durable IndexedDB storage is opened and one-time `075637c` migration + `v1` mirror check has run.
   */
  public async ready(): Promise<AtomicCartRecordV2> {
    if (this.initialized) return cloneAtomicCartRecord(this.cachedRecord);
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const liveOwner = this.syncLiveSessionSeq();
        const hasToken = liveOwner !== null;
        const rec = await this.storage.ensureInitialized(hasToken);
        this.cachedRecord = cloneAtomicCartRecord(rec);
        this.initialized = true;
        if (rec.revisionSeq > this.lastAppliedRevisionSeq) {
          this.lastAppliedRevisionSeq = rec.revisionSeq;
        }
        // Only write mirror meta if missing (never clobber an external legacy v1 write before reconciling it!)
        const mirrorMeta = readV1MirrorMetaFromLocalStorage();
        const rawV1 =
          typeof window !== 'undefined' && typeof localStorage !== 'undefined'
            ? (() => {
                try {
                  return localStorage.getItem(CART_V1_STORAGE_KEY);
                } catch {
                  return null;
                }
              })()
            : null;
        if (!mirrorMeta && rawV1 === null) {
          syncV1MirrorAfterCommit(this.cachedRecord, liveOwner);
        } else if (rawV1 !== null) {
          await this.reconcileExternalV1Write();
        }
        return cloneAtomicCartRecord(this.cachedRecord);
      })().finally(() => {
        this.initPromise = null;
      });
    }
    return this.initPromise;
  }

  private ensureSyncBootstrapCache(): void {
    if (this.initialized) return;
    if (this.storage instanceof MemoryCartStorage) {
      const raw = this.storage.getRawRecordSync();
      if (raw) {
        this.cachedRecord = raw;
        return;
      }
    }
    // Lightweight synchronous preview before async `ready()` completes (NEVER writes to storage!)
    const hasToken = Boolean(this.getLiveBrowserAuthToken());
    const migrated = migrateFromV1LocalStorageIfNeeded(hasToken);
    this.cachedRecord = migrated.record;
  }

  /**
   * Distinguishes delayed/interrupted `v1` mirror writes from genuine legacy `v1` tab edits
   * (including a legacy tab reverting the cart to an earlier historical digest).
   */
  public async reconcileExternalV1Write(): Promise<{
    detected: 'up_to_date' | 'delayed_mirror_resynced' | 'external_v1_applied';
    record: AtomicCartRecordV2;
  }> {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
      const rec = await this.storage.readRecord(false);
      return { detected: 'up_to_date', record: rec };
    }

    const liveOwner = this.syncLiveSessionSeq();
    const hasToken = liveOwner !== null;

    const outcome = await this.storage.runTransaction<'up_to_date' | 'delayed_mirror_resynced' | 'external_v1_applied'>(
      hasToken,
      (current) => {
        let rawV1: string | null = null;
        try {
          rawV1 = localStorage.getItem(CART_V1_STORAGE_KEY);
        } catch {
          return { next: current, result: 'up_to_date', changed: false };
        }
        const mirrorMeta = readV1MirrorMetaFromLocalStorage();

        if (rawV1 === null) {
          return { next: current, result: 'up_to_date', changed: false };
        }

        let v1Items: CartItem[] = [];
        try {
          v1Items = sanitizeCartItemsList(JSON.parse(rawV1));
        } catch {
          return { next: current, result: 'up_to_date', changed: false };
        }
        const actualV1Digest = computeCartItemsDigest(v1Items);
        const idbDisplay = projectEffectiveCartItems(current, liveOwner);
        const idbDigest = computeCartItemsDigest(idbDisplay);

        // 1. Mirror matches latest revision (or another v2 tab is mid-mirror-write transitioning from prevMirroredDigest)
        if (
          mirrorMeta &&
          (actualV1Digest === mirrorMeta.mirroredDigest ||
            (mirrorMeta.writing === true &&
              mirrorMeta.prevMirroredDigest !== null &&
              actualV1Digest === mirrorMeta.prevMirroredDigest))
        ) {
          if (mirrorMeta.mirroredRevisionSeq < current.revisionSeq) {
            return { next: current, result: 'delayed_mirror_resynced', changed: false };
          }
          return { next: current, result: 'up_to_date', changed: false };
        }

        // 2. First-time bootstrap right after migrating v1 -> IDB (no mirrorMeta yet and contents match IDB)
        if (!mirrorMeta && actualV1Digest === idbDigest) {
          return { next: current, result: 'up_to_date', changed: false };
        }

        // 3. Genuine external write from a legacy `v1` tab (even if reverting to a previous historical digest!)
        if (actualV1Digest === idbDigest) {
          return { next: current, result: 'up_to_date', changed: false };
        }

        const next = cloneAtomicCartRecord(current);
        if (liveOwner === null && next.ownerId === null) {
          next.guestItems = v1Items;
        } else if (liveOwner !== null) {
          next.serverVersion = null;
          const confirmedKeys = new Set(
            next.serverConfirmedItems.map(
              (i) => `${i.productId}::${i.variantId || ''}::${Math.max(1, Number(i.quantity) || 1)}`
            )
          );
          const distinctExternal = v1Items.filter(
            (i) => !confirmedKeys.has(`${i.productId}::${i.variantId || ''}::${Math.max(1, Number(i.quantity) || 1)}`)
          );
          if (distinctExternal.length > 0) {
            next.unmergedLocalItemsByOwner[liveOwner] = distinctExternal;
          }
        }
        return { next, result: 'external_v1_applied', changed: true };
      }
    );

    if (outcome.result === 'external_v1_applied') {
      this.applyCommittedRecord(outcome.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
    } else {
      this.cachedRecord = cloneAtomicCartRecord(outcome.record);
      this.initialized = true;
      if (outcome.record.revisionSeq > this.lastAppliedRevisionSeq) {
        this.lastAppliedRevisionSeq = outcome.record.revisionSeq;
      }
      syncV1MirrorAfterCommit(outcome.record, liveOwner);
    }

    return { detected: outcome.result, record: outcome.record };
  }

  /**
   * Handles incoming cross-tab wake-up signals with strict monotonic `revisionSeq` deduplication (`R1 -> R2 -> R1`).
   */
  public async handleCrossTabCartEvent(event: {
    revisionSeq?: number;
    cartV1External?: boolean;
  }): Promise<{ applied: boolean; revisionSeq: number }> {
    if (event.cartV1External) {
      const res = await this.reconcileExternalV1Write();
      return { applied: res.detected === 'external_v1_applied', revisionSeq: res.record.revisionSeq };
    }

    if (typeof event.revisionSeq === 'number' && event.revisionSeq <= this.lastAppliedRevisionSeq) {
      return { applied: false, revisionSeq: this.lastAppliedRevisionSeq };
    }

    const liveOwner = this.syncLiveSessionSeq();
    const fresh = await this.storage.readRecord(liveOwner !== null);
    if (fresh.revisionSeq <= this.lastAppliedRevisionSeq) {
      return { applied: false, revisionSeq: this.lastAppliedRevisionSeq };
    }

    this.applyCommittedRecord(fresh, {
      displayOwnerId: liveOwner,
      broadcast: false,
      emit: true,
      skipMirror: true, // Writer tab already updated mirror; avoid unnecessary echo
    });
    return { applied: true, revisionSeq: fresh.revisionSeq };
  }

  public async reloadFromStorageAndNotify(): Promise<CartSnapshotWithVersion> {
    await this.ready();
    const liveOwner = this.syncLiveSessionSeq();
    const fresh = await this.storage.readRecord(liveOwner !== null);
    this.cachedRecord = cloneAtomicCartRecord(fresh);
    if (fresh.revisionSeq > this.lastAppliedRevisionSeq) {
      this.lastAppliedRevisionSeq = fresh.revisionSeq;
    }
    const projected = projectEffectiveCartItems(this.cachedRecord, liveOwner);
    this.emitCartUpdated(projected);
    return this.getCartSnapshot();
  }

  public getCart(): CartItem[] {
    if (typeof window === 'undefined' && this.storage.kind !== 'memory') return [];
    this.ensureSyncBootstrapCache();
    const liveOwner = this.resolveLiveActiveOwnerId();
    if (this.optimisticPreviewItems !== null && this.optimisticPreviewOwnerId === liveOwner) {
      return this.optimisticPreviewItems.map((i) => ({ ...i }));
    }
    return projectEffectiveCartItems(this.cachedRecord, liveOwner);
  }

  public getCartSnapshot(explicitMemberId?: string | null, explicitToken?: string): CartSnapshotWithVersion {
    this.ensureSyncBootstrapCache();
    const liveOwner = this.resolveLiveActiveOwnerId();
    const activeOwner = liveOwner !== null ? liveOwner : this.resolveStableOwnerId(explicitMemberId, explicitToken);
    const items =
      this.optimisticPreviewItems !== null && this.optimisticPreviewOwnerId === activeOwner
        ? this.optimisticPreviewItems.map((i) => ({ ...i }))
        : projectEffectiveCartItems(this.cachedRecord, activeOwner);

    const pendingMerge = activeOwner ? this.cachedRecord.pendingGuestMergeByOwner[activeOwner] || null : null;
    const pendingOps = activeOwner ? this.cachedRecord.pendingItemOpsByOwner[activeOwner] || [] : [];
    const hasPendingGuestMerge = Boolean(pendingMerge && pendingMerge.items.length > 0);
    const hasPendingItemOps = pendingOps.length > 0;
    const hasPausedAuthOps = pendingOps.some((op) => op.state === 'paused_auth');
    const pendingClearOp = activeOwner ? this.cachedRecord.pendingClearOpsByOwner[activeOwner] || null : null;

    // Expose `serverVersion` ONLY when stored record belongs to activeOwner AND no pending local merge/item ops exist
    const versionValid =
      activeOwner !== null &&
      this.cachedRecord.ownerId === activeOwner &&
      !hasPendingGuestMerge &&
      !hasPendingItemOps &&
      this.optimisticPreviewItems === null;

    const legacyMerge =
      activeOwner !== null &&
      this.cachedRecord.legacyUnscopedPendingMerge &&
      this.cachedRecord.legacyUnscopedPendingMerge.candidateOwnerId === null
        ? {
            ...this.cachedRecord.legacyUnscopedPendingMerge,
            items: this.cachedRecord.legacyUnscopedPendingMerge.items.map((i) => ({ ...i })),
          }
        : null;

    return {
      items,
      itemsDigest: computeCartItemsDigest(items),
      serverVersion: versionValid ? this.cachedRecord.serverVersion : null,
      versionFloor: this.cachedRecord.versionFloor || 0,
      ownerId: activeOwner,
      revisionSeq: this.cachedRecord.revisionSeq,
      hasPendingGuestMerge,
      hasPendingItemOps,
      hasPausedAuthOps,
      pendingClearOp,
      legacyUnscopedPendingMerge: legacyMerge,
      rejectedOpNotices: activeOwner ? [...(this.cachedRecord.rejectedOpNoticesByOwner[activeOwner] || [])] : [],
      unmergedLocalItems: activeOwner ? [...(this.cachedRecord.unmergedLocalItemsByOwner[activeOwner] || [])] : [],
    };
  }

  public getPendingClearOperation(
    explicitMemberId?: string | null,
    explicitToken?: string
  ): PendingClearOperation | null {
    this.ensureSyncBootstrapCache();
    const ownerId = this.resolveLiveActiveOwnerId() || this.resolveStableOwnerId(explicitMemberId, explicitToken);
    if (!ownerId) return null;
    return this.cachedRecord.pendingClearOpsByOwner[ownerId] || null;
  }

  public clearUnmergedLocalItems(): void {
    const liveOwner = this.syncLiveSessionSeq();
    if (!liveOwner) return;
    void this.storage
      .runTransaction(true, (current) => {
        if (!current.unmergedLocalItemsByOwner[liveOwner]?.length) {
          return { next: current, result: null, changed: false };
        }
        const next = cloneAtomicCartRecord(current);
        delete next.unmergedLocalItemsByOwner[liveOwner];
        return { next, result: null, changed: true };
      })
      .then((out) => {
        if (out.changed) {
          this.applyCommittedRecord(out.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
        }
      })
      .catch(() => {});
  }

  public async dismissRejectedOpNotices(): Promise<void> {
    const liveOwner = this.syncLiveSessionSeq();
    if (!liveOwner) return;
    const out = await this.storage.runTransaction(true, (current) => {
      if (!current.rejectedOpNoticesByOwner[liveOwner]?.length) {
        return { next: current, result: null, changed: false };
      }
      const next = cloneAtomicCartRecord(current);
      delete next.rejectedOpNoticesByOwner[liveOwner];
      return { next, result: null, changed: true };
    });
    if (out.changed) {
      this.applyCommittedRecord(out.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
    }
  }

  /**
   * User explicitly confirms merging a genuinely ownerless `075637c` legacy `pendingGuestMerge`
   * into the currently logged-in account, preserving the EXACT original `mergeOpId`.
   */
  public async confirmLegacyMergeIntoCurrentAccount(): Promise<CartItem[]> {
    await this.ready();
    const liveOwner = this.syncLiveSessionSeq();
    if (!liveOwner) return this.getCart();

    // If an active guest merge for this owner is currently draining, finish draining it first
    // so we NEVER overwrite or silently drop `legacyUnscopedPendingMerge`.
    const preRec = await this.storage.readRecord(true);
    if (preRec.pendingGuestMergeByOwner[liveOwner]) {
      await this.drainPendingQueueForActiveOwner();
    }

    const out = await this.storage.runTransaction(true, (current) => {
      const legacy = current.legacyUnscopedPendingMerge;
      if (!legacy || (legacy.candidateOwnerId !== null && legacy.candidateOwnerId !== liveOwner)) {
        return { next: current, result: false, changed: false };
      }
      if (current.pendingGuestMergeByOwner[liveOwner]) {
        // Still busy/offline on another merge — keep `legacyUnscopedPendingMerge` intact for retry!
        return { next: current, result: false, changed: false };
      }
      const next = cloneAtomicCartRecord(current);
      next.pendingGuestMergeByOwner[liveOwner] = {
        targetOwnerId: liveOwner,
        mergeOpId: legacy.mergeOpId, // Preserve EXACT original mergeOpId!
        payloadHash: computeClientMergeOpPayloadHash(legacy.items),
        items: legacy.items.map((i) => ({ ...i })),
        createdAtMs: legacy.createdAtMs,
      };
      next.legacyUnscopedPendingMerge = null;
      next.ownerId = liveOwner;
      next.serverVersion = null;
      return { next, result: true, changed: true };
    });

    if (out.changed) {
      this.applyCommittedRecord(out.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
      await this.drainPendingQueueForActiveOwner();
    }
    return this.getCart();
  }

  public async dismissLegacyMerge(): Promise<void> {
    await this.ready();
    const liveOwner = this.syncLiveSessionSeq();
    const out = await this.storage.runTransaction(liveOwner !== null, (current) => {
      const legacy = current.legacyUnscopedPendingMerge;
      if (!legacy) return { next: current, result: false, changed: false };
      // Never allow user B to dismiss a legacy merge whose candidateOwnerId is explicitly user A!
      if (legacy.candidateOwnerId !== null && legacy.candidateOwnerId !== liveOwner) {
        return { next: current, result: false, changed: false };
      }
      const next = cloneAtomicCartRecord(current);
      next.legacyUnscopedPendingMerge = null;
      return { next, result: true, changed: true };
    });
    if (out.changed) {
      this.applyCommittedRecord(out.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
    }
  }

  /**
   * Synchronizes active local cart ownership durably inside 1 IDB `readwrite` transaction:
   * - Guest -> Member with non-empty guestItems: atomically freezes 1 immutable guest snapshot + 1 `mergeOpId`
   *   into `pendingGuestMergeByOwner[nextOwner]`, empties `guestItems = []`, and sets `ownerId = nextOwner`.
   * - Member A -> Member B: clears active display/version immediately while preserving A's scoped queues & clear ops.
   * - Member A -> Logout: clears active member display while preserving A's scoped queues & clear ops for re-login.
   * - Same member A token rotation: preserves `accountSessionSeq`, items, `serverVersion`, and all A's pending ops.
   */
  public async setActiveAccountDurable(memberId: string | null, explicitToken?: string): Promise<CartSnapshotWithVersion> {
    await this.ready();
    const nextOwner = normalizeOwnerId(memberId);
    const prevHint = this.activeOwnerIdHint;
    this.activeOwnerIdHint = nextOwner;

    if (nextOwner !== this.lastObservedLiveOwnerId) {
      if (this.lastObservedLiveOwnerId !== null) {
        this.accountSessionSeq += 1;
        this.abortActiveSync();
      }
      this.lastObservedLiveOwnerId = nextOwner;
    }

    const out = await this.storage.runTransaction(nextOwner !== null, (current) => {
      const next = cloneAtomicCartRecord(current);

      // 1. Logout: clear member active view (preserve member-scoped pending ops/clear ops for re-login)
      if (!nextOwner) {
        if (next.ownerId !== null && next.ownerId !== 'legacy_unproven') {
          next.ownerId = null;
          next.serverVersion = null;
          next.serverConfirmedItems = [];
          return { next, result: 'logged_out', changed: true };
        }
        return { next: current, result: 'noop', changed: false };
      }

      // 2. First login from verified guest cart: ATOMICALLY claim guestItems into 1 immutable snapshot + 1 mergeOpId!
      if (next.ownerId === null && next.guestItems.length > 0 && !next.pendingGuestMergeByOwner[nextOwner]) {
        const snapshotItems = next.guestItems.map((i) => ({ ...i }));
        next.pendingGuestMergeByOwner[nextOwner] = {
          targetOwnerId: nextOwner,
          mergeOpId: generateOperationId('merge'),
          payloadHash: computeClientMergeOpPayloadHash(snapshotItems),
          items: snapshotItems,
          createdAtMs: Date.now(),
        };
        next.guestItems = [];
        next.ownerId = nextOwner;
        next.serverVersion = null;
        next.serverConfirmedItems = [];
        return { next, result: 'claimed_guest_cart', changed: true };
      }

      // 3. Switched from another member A -> B
      const ownerChangedFromOtherMember =
        next.ownerId !== null && next.ownerId !== 'legacy_unproven' && next.ownerId !== nextOwner;
      if (ownerChangedFromOtherMember || (prevHint && prevHint !== nextOwner)) {
        next.ownerId = nextOwner;
        next.serverVersion = null;
        next.serverConfirmedItems = [];
        return { next, result: 'switched_member', changed: true };
      }

      // 4. Same member re-authenticated / rotated token: resume paused_auth ops if any, keep version & queues intact
      if (next.ownerId === nextOwner) {
        const ops = next.pendingItemOpsByOwner[nextOwner];
        if (ops && ops.some((op) => op.state === 'paused_auth')) {
          next.pendingItemOpsByOwner[nextOwner] = ops.map((op) =>
            op.state === 'paused_auth' ? { ...op, state: 'queued', updatedAtMs: Date.now() } : op
          );
          return { next, result: 'resumed_same_member', changed: true };
        }
        return { next: current, result: 'same_member', changed: false };
      }

      // 5. Empty guest cart -> logged in as member
      if (next.ownerId === null && next.guestItems.length === 0) {
        next.ownerId = nextOwner;
        next.serverVersion = null;
        next.serverConfirmedItems = [];
        return { next, result: 'bound_empty_member', changed: true };
      }

      return { next: current, result: 'noop', changed: false };
    });

    if (out.changed) {
      this.applyCommittedRecord(out.record, { displayOwnerId: nextOwner, broadcast: true, emit: true });
    } else {
      this.cachedRecord = cloneAtomicCartRecord(out.record);
    }

    // Keep unused parameter warning clean while maintaining signature compatibility
    void explicitToken;
    return this.getCartSnapshot();
  }

  /**
   * Synchronous wrapper for legacy callers (runs durable IDB transition immediately).
   */
  public setActiveAccount(memberId: string | null, explicitToken?: string): void {
    const nextOwner = normalizeOwnerId(memberId);
    const prevHint = this.activeOwnerIdHint;
    this.activeOwnerIdHint = nextOwner;

    if (nextOwner !== this.lastObservedLiveOwnerId) {
      if (this.lastObservedLiveOwnerId !== null) {
        this.accountSessionSeq += 1;
        this.abortActiveSync();
      }
      this.lastObservedLiveOwnerId = nextOwner;
    }

    // Immediate in-memory isolation so synchronous reads right after logout/switch never leak previous user's items
    if (!nextOwner) {
      if (this.cachedRecord.ownerId !== null && this.cachedRecord.ownerId !== 'legacy_unproven') {
        this.cachedRecord = {
          ...cloneAtomicCartRecord(this.cachedRecord),
          ownerId: null,
          serverVersion: null,
          serverConfirmedItems: [],
        };
        this.optimisticPreviewItems = null;
        this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, null));
      }
    } else if (
      (this.cachedRecord.ownerId !== null &&
        this.cachedRecord.ownerId !== 'legacy_unproven' &&
        this.cachedRecord.ownerId !== nextOwner) ||
      (prevHint && prevHint !== nextOwner)
    ) {
      this.cachedRecord = {
        ...cloneAtomicCartRecord(this.cachedRecord),
        ownerId: nextOwner,
        serverVersion: null,
        serverConfirmedItems: [],
      };
      this.optimisticPreviewItems = null;
      this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, nextOwner));
    }

    void this.setActiveAccountDurable(memberId, explicitToken).catch(() => {});
  }

  /**
   * Durable add-to-cart through a single IndexedDB `readwrite` transaction.
   * For logged-in users with unclaimed guest items, atomically claims guest items into 1 immutable merge
   * AND appends the new item as a distinct FIFO `PendingCartItemOp` inside the SAME transaction!
   */
  public async addToCartDurable(
    rawItem: Omit<CartItem, 'addedAt'> | Record<string, any>,
    options?: AddToCartOptions
  ): Promise<DurableCartMutationResult> {
    const item = normalizeCartItemInput(rawItem);
    const displayName = formatCartItemDisplayName(item.productName, item.variantName);
    if (!item.productId) {
      return {
        success: false,
        committed: false,
        code: 'INVALID_PRODUCT',
        displayName,
        message: tStatic('cart.toasts.invalidProduct'),
        count: this.getCart().length,
        items: this.getCart(),
      };
    }

    try {
      await this.ready();
      const liveOwner = this.syncLiveSessionSeq();
      const hasToken = liveOwner !== null;
      const allowIncrement = Boolean(options?.allowIncrementExisting);

      const txOutcome = await this.storage.runTransaction<{
        added: boolean;
        alreadyInCart: boolean;
        opId?: string;
      }>(hasToken, (current) => {
        const next = cloneAtomicCartRecord(current);

        // Guest flow: pure ACID append inside IDB `readwrite` transaction
        if (!liveOwner) {
          if (next.ownerId !== null && next.ownerId !== 'legacy_unproven') {
            next.ownerId = null;
            next.serverVersion = null;
            next.serverConfirmedItems = [];
          }
          const existingIdx = next.guestItems.findIndex(
            (i) => i.productId === item.productId && (item.variantId ? (i.variantId || '') === item.variantId : !(i.variantId || ''))
          );
          if (existingIdx >= 0) {
            if (!allowIncrement) {
              return { next: current, result: { added: false, alreadyInCart: true }, changed: false };
            }
            next.guestItems[existingIdx] = {
              ...next.guestItems[existingIdx],
              quantity: Math.max(1, Number(next.guestItems[existingIdx].quantity) || 1) + Math.max(1, Number(item.quantity) || 1),
            };
            return { next, result: { added: true, alreadyInCart: false }, changed: true };
          }
          next.guestItems.push({ ...item, addedAt: new Date().toISOString() });
          return { next, result: { added: true, alreadyInCart: false }, changed: true };
        }

        // Logged-in member flow:
        // 1) If unclaimed guest items exist, freeze them into 1 immutable guest merge FIRST inside the SAME transaction!
        if (next.ownerId === null && next.guestItems.length > 0 && !next.pendingGuestMergeByOwner[liveOwner]) {
          const snapshotItems = next.guestItems.map((i) => ({ ...i }));
          next.pendingGuestMergeByOwner[liveOwner] = {
            targetOwnerId: liveOwner,
            mergeOpId: generateOperationId('merge'),
            payloadHash: computeClientMergeOpPayloadHash(snapshotItems),
            items: snapshotItems,
            createdAtMs: Date.now(),
          };
          next.guestItems = [];
          next.ownerId = liveOwner;
          next.serverVersion = null;
          next.serverConfirmedItems = [];
        } else if (next.ownerId !== liveOwner && next.ownerId !== 'legacy_unproven') {
          next.ownerId = liveOwner;
          next.serverVersion = null;
          next.serverConfirmedItems = [];
        }

        const projected = projectEffectiveCartItems(next, liveOwner);
        const existing = projected.find(
          (i) => i.productId === item.productId && (item.variantId ? (i.variantId || '') === item.variantId : !(i.variantId || ''))
        );
        if (existing && !allowIncrement) {
          return { next: current, result: { added: false, alreadyInCart: true }, changed: false };
        }

        const opId = generateOperationId('item');
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        const newItem: CartItem = { ...item, quantity: qty, addedAt: new Date().toISOString() };
        const op: PendingCartItemOp = {
          opId,
          ownerId: liveOwner,
          kind: 'add',
          productId: newItem.productId,
          ...(newItem.variantId ? { variantId: newItem.variantId } : {}),
          item: newItem,
          quantity: qty,
          payloadHash: computeClientItemOpPayloadHash({
            kind: 'add',
            productId: newItem.productId,
            variantId: newItem.variantId,
            quantity: qty,
          }),
          state: 'queued',
          baseServerVersionAtDispatch: null,
          baseVersionFloorAtDispatch: null,
          backendSupportsItemReceipts: Boolean(next.serverCapabilities?.itemOpReceipts),
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        };
        const queue = next.pendingItemOpsByOwner[liveOwner] ? [...next.pendingItemOpsByOwner[liveOwner]] : [];
        queue.push(op);
        next.pendingItemOpsByOwner[liveOwner] = queue;
        // Keep `next.serverVersion` paired with `next.serverConfirmedItems` so `baseServerVersionAtDispatch`
        // stays accurate; `getCartSnapshot()` exposes `serverVersion: null` while any pending ops exist.

        return { next, result: { added: true, alreadyInCart: false, opId }, changed: true };
      });

      if (!txOutcome.result.added) {
        const currentItems = projectEffectiveCartItems(txOutcome.record, liveOwner);
        this.cachedRecord = cloneAtomicCartRecord(txOutcome.record);
        return {
          success: false,
          committed: false,
          code: 'ALREADY_IN_CART',
          displayName,
          alreadyInCart: txOutcome.result.alreadyInCart,
          message: tStatic('cart.toasts.alreadyInCart', undefined, { name: displayName }),
          count: currentItems.length,
          items: currentItems,
        };
      }

      const nextItems = this.applyCommittedRecord(txOutcome.record, {
        displayOwnerId: liveOwner,
        broadcast: true,
        emit: true,
      });

      if (liveOwner) {
        void this.drainPendingQueueForActiveOwner();
      }

      return {
        success: true,
        committed: true,
        code: 'ADDED',
        displayName,
        message: tStatic('cart.toasts.addedItem', undefined, { name: displayName }),
        count: nextItems.length,
        items: nextItems,
        opId: txOutcome.result.opId,
      };
    } catch (err: any) {
      const errMsg = String(err?.message || err || tStatic('cart.toasts.storageUpdateFailed'));
      const isQuotaExceeded =
        err?.name === 'QuotaExceededError' || /quota/i.test(errMsg);
      this.emitStorageError({
        operation: 'add',
        productId: item.productId,
        productName: item.productName,
        error: errMsg,
        isQuotaExceeded,
      });
      const fallbackItems = this.getCart();
      return {
        success: false,
        committed: false,
        code: 'STORAGE_ERROR',
        displayName,
        storageError: true,
        error: errMsg,
        message: tStatic('cart.toasts.storageAddFailed', undefined, { name: displayName }),
        count: fallbackItems.length,
        items: fallbackItems,
      };
    }
  }

  public async updateQuantityDurable(
    productId: string,
    quantity: number,
    variantId?: string
  ): Promise<DurableCartMutationResult> {
    const cleanQty = Math.max(0, Math.floor(Number(quantity) || 0));
    try {
      await this.ready();
      const liveOwner = this.syncLiveSessionSeq();
      const hasToken = liveOwner !== null;

      const txOutcome = await this.storage.runTransaction<{ opId?: string }>(hasToken, (current) => {
        const next = cloneAtomicCartRecord(current);
        if (!liveOwner) {
          if (cleanQty <= 0) {
            next.guestItems = next.guestItems.filter(
              (i) => !(i.productId === productId && (variantId !== undefined ? (i.variantId || '') === (variantId || '') : true))
            );
          } else {
            next.guestItems = next.guestItems.map((i) =>
              i.productId === productId && (variantId !== undefined ? (i.variantId || '') === (variantId || '') : true)
                ? { ...i, quantity: cleanQty }
                : i
            );
          }
          return { next, result: {}, changed: true };
        }

        // Claim unclaimed guest cart first if user modified quantity right after login
        if (next.ownerId === null && next.guestItems.length > 0 && !next.pendingGuestMergeByOwner[liveOwner]) {
          const snapshotItems = next.guestItems.map((i) => ({ ...i }));
          next.pendingGuestMergeByOwner[liveOwner] = {
            targetOwnerId: liveOwner,
            mergeOpId: generateOperationId('merge'),
            payloadHash: computeClientMergeOpPayloadHash(snapshotItems),
            items: snapshotItems,
            createdAtMs: Date.now(),
          };
          next.guestItems = [];
          next.ownerId = liveOwner;
          next.serverVersion = null;
          next.serverConfirmedItems = [];
        }

        const kind: PendingCartItemOpKind = cleanQty <= 0 ? 'remove' : 'update_qty';
        const opId = generateOperationId('item');
        const op: PendingCartItemOp = {
          opId,
          ownerId: liveOwner,
          kind,
          productId,
          ...(variantId ? { variantId } : {}),
          quantity: cleanQty,
          payloadHash: computeClientItemOpPayloadHash({
            kind,
            productId,
            variantId,
            quantity: cleanQty,
          }),
          state: 'queued',
          baseServerVersionAtDispatch: null,
          baseVersionFloorAtDispatch: null,
          backendSupportsItemReceipts: Boolean(next.serverCapabilities?.itemOpReceipts),
          createdAtMs: Date.now(),
          updatedAtMs: Date.now(),
        };
        const queue = next.pendingItemOpsByOwner[liveOwner] ? [...next.pendingItemOpsByOwner[liveOwner]] : [];
        queue.push(op);
        next.pendingItemOpsByOwner[liveOwner] = queue;
        // Keep `next.serverVersion` paired with `next.serverConfirmedItems`; `getCartSnapshot()` masks it to null while queued.

        return { next, result: { opId }, changed: true };
      });

      const nextItems = this.applyCommittedRecord(txOutcome.record, {
        displayOwnerId: liveOwner,
        broadcast: true,
        emit: true,
      });

      if (liveOwner) {
        void this.drainPendingQueueForActiveOwner();
      }

      return {
        success: true,
        committed: true,
        code: 'UPDATED',
        message: tStatic('cart.toasts.quantityUpdated'),
        count: nextItems.length,
        items: nextItems,
        opId: txOutcome.result.opId,
      };
    } catch (err: any) {
      const errMsg = String(err?.message || err || tStatic('cart.toasts.storageUpdateFailed'));
      this.emitStorageError({
        operation: 'update_qty',
        productId,
        error: errMsg,
        isQuotaExceeded: err?.name === 'QuotaExceededError' || /quota/i.test(errMsg),
      });
      const fallback = this.getCart();
      return {
        success: false,
        committed: false,
        code: 'STORAGE_ERROR',
        storageError: true,
        error: errMsg,
        message: tStatic('cart.toasts.storageUpdateFailed'),
        count: fallback.length,
        items: fallback,
      };
    }
  }

  public async removeFromCartDurable(productId: string, variantId?: string): Promise<DurableCartMutationResult> {
    return this.updateQuantityDurable(productId, 0, variantId);
  }

  /**
   * Backward-compatible synchronous add wrapper:
   * Shows in-memory optimistic preview ONLY for this tab until IDB commits; NEVER writes directly to localStorage.
   * If IDB transaction fails, rolls back preview and emits `pine_cart_storage_error`.
   */
  public addToCart(rawItem: Omit<CartItem, 'addedAt'> | Record<string, any>): {
    success: boolean;
    code?: CartMutationCode;
    displayName?: string;
    message: string;
    count: number;
  } {
    const item = normalizeCartItemInput(rawItem);
    const displayName = formatCartItemDisplayName(item.productName, item.variantName);
    const cart = this.getCart();

    const existingIndex = cart.findIndex(
      (i) => i.productId === item.productId && (item.variantId ? (i.variantId || '') === item.variantId : !(i.variantId || ''))
    );
    if (existingIndex >= 0) {
      return {
        success: false,
        code: 'ALREADY_IN_CART',
        displayName,
        message: tStatic('cart.toasts.alreadyInCart', undefined, { name: displayName }),
        count: cart.length,
      };
    }

    const liveOwner = this.syncLiveSessionSeq();
    const previewSeq = ++this.optimisticPreviewSeq;
    const nextPreview = [...cart, { ...item, addedAt: new Date().toISOString() }];
    this.optimisticPreviewItems = nextPreview;
    this.optimisticPreviewOwnerId = liveOwner;
    this.emitCartUpdated(nextPreview);

    void this.addToCartDurable(item).then((res) => {
      if (this.optimisticPreviewSeq === previewSeq) {
        this.optimisticPreviewItems = null;
        this.optimisticPreviewOwnerId = null;
        if (!res.committed) {
          this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, this.resolveLiveActiveOwnerId()));
        }
      }
    });

    return {
      success: true,
      code: 'ADDED',
      displayName,
      message: tStatic('cart.toasts.addedItem', undefined, { name: displayName }),
      count: nextPreview.length,
    };
  }

  public updateQuantity(productId: string, quantity: number, variantId?: string): CartItem[] {
    const cleanQty = Math.max(0, Math.floor(Number(quantity) || 0));
    const liveOwner = this.syncLiveSessionSeq();
    const previewSeq = ++this.optimisticPreviewSeq;
    const cart = this.getCart();
    const nextPreview =
      cleanQty <= 0
        ? cart.filter(
            (i) => !(i.productId === productId && (variantId !== undefined ? (i.variantId || '') === (variantId || '') : true))
          )
        : cart.map((i) =>
            i.productId === productId && (variantId !== undefined ? (i.variantId || '') === (variantId || '') : true)
              ? { ...i, quantity: cleanQty }
              : i
          );
    this.optimisticPreviewItems = nextPreview;
    this.optimisticPreviewOwnerId = liveOwner;
    this.emitCartUpdated(nextPreview);

    void this.updateQuantityDurable(productId, cleanQty, variantId).then((res) => {
      if (this.optimisticPreviewSeq === previewSeq) {
        this.optimisticPreviewItems = null;
        this.optimisticPreviewOwnerId = null;
        if (!res.committed) {
          this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, this.resolveLiveActiveOwnerId()));
        }
      }
    });

    return nextPreview;
  }

  public removeFromCart(productId: string, variantId?: string): CartItem[] {
    return this.updateQuantity(productId, 0, variantId);
  }

  public removeStoreFromCart(sellerId: string): CartItem[] {
    const targets = this.getCart().filter((i) => i.sellerId === sellerId);
    let latest = this.getCart();
    for (const item of targets) {
      latest = this.removeFromCart(item.productId, item.variantId);
    }
    return latest;
  }

  /**
   * Drains pending operations strictly in order for the LIVE authenticated owner:
   * 0) `legacyUnscopedPendingMerge` (all 3 branches)
   * 1) `pendingGuestMergeByOwner[owner]` (1 immutable snapshot + 1 mergeOpId)
   * 2) `pendingItemOpsByOwner[owner][0]` (FIFO head-of-queue with `op_id` + `X-Idempotency-Key` & atomic reconcile-and-pop)
   */
  public async drainPendingQueueForActiveOwner(options?: { timeoutMs?: number }): Promise<void> {
    if (this.inFlightClearPromise || this.inFlightReconcilePromise) return;
    if (this.drainPromise) {
      this.drainRequestedAgain = true;
      return this.drainPromise;
    }

    const runDrain = async (): Promise<void> => {
      do {
        this.drainRequestedAgain = false;
        await this.ready();
        const activeOwnerId = this.syncLiveSessionSeq();
        const token = this.getLiveBrowserAuthToken();
        if (!activeOwnerId || !token) return;
        const mySessionSeq = this.accountSessionSeq;
        const timeoutMs = options?.timeoutMs ?? 10000;

        const sessionStillValid = () =>
          this.accountSessionSeq === mySessionSeq &&
          this.resolveLiveActiveOwnerId() === activeOwnerId &&
          Boolean(this.getLiveBrowserAuthToken());

        // --- STEP 0: Reconcile `legacyUnscopedPendingMerge` migrated from 075637c ---
        let rec = await this.storage.readRecord(true);
        if (rec.legacyUnscopedPendingMerge) {
          const legacy = rec.legacyUnscopedPendingMerge;
          // Branch 1: candidateOwnerId === A while current user is B -> keep strictly untouched for A!
          if (legacy.candidateOwnerId !== null && legacy.candidateOwnerId !== activeOwnerId) {
            // Do not probe, do not prompt B, do not delete
          } else {
            const probeKey = `${activeOwnerId}::${legacy.mergeOpId}`;
            const shouldProbe =
              legacy.candidateOwnerId === activeOwnerId || this.legacyProbeCheckedKey !== probeKey;
            if (shouldProbe) {
              const probeRes = await this.fetchCartGet(
                token,
                { check_merge_op_id: legacy.mergeOpId },
                timeoutMs
              );
              if (!probeRes.ok) {
                // Network/5xx -> stop draining until connectivity returns
                return;
              }
              if (!sessionStillValid()) return;
              this.legacyProbeCheckedKey = probeKey;

              const applied = probeRes.data.merge_op_status === 'applied';
              if (applied) {
                const txOut = await this.storage.runTransaction(true, (current) => {
                  if (!sessionStillValid()) return { next: current, result: false, changed: false };
                  const next = cloneAtomicCartRecord(current);
                  const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
                    ownerId: activeOwnerId,
                    items: sanitizeCartItemsList(probeRes.data.items),
                    version: probeRes.data.cart_version,
                    versionFloor: Number(probeRes.data.cart_version_floor || 0),
                    capabilities: parseServerCapabilities(probeRes.data.cart_capabilities),
                  });
                  let removedLegacy = false;
                  if (next.legacyUnscopedPendingMerge?.mergeOpId === legacy.mergeOpId) {
                    next.legacyUnscopedPendingMerge = null;
                    removedLegacy = true;
                  }
                  const changed = snapRes.applied || removedLegacy;
                  return { next: changed ? next : current, result: changed, changed };
                });
                if (txOut.changed) {
                  this.applyCommittedRecord(txOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
                }
              } else if (legacy.candidateOwnerId === activeOwnerId) {
                // Branch 2: candidateOwnerId matches activeOwnerId & not yet applied -> promote keeping EXACT mergeOpId!
                const txOut = await this.storage.runTransaction(true, (current) => {
                  if (!sessionStillValid()) return { next: current, result: false, changed: false };
                  const next = cloneAtomicCartRecord(current);
                  if (
                    next.legacyUnscopedPendingMerge?.mergeOpId === legacy.mergeOpId &&
                    !next.pendingGuestMergeByOwner[activeOwnerId]
                  ) {
                    next.pendingGuestMergeByOwner[activeOwnerId] = {
                      targetOwnerId: activeOwnerId,
                      mergeOpId: legacy.mergeOpId,
                      payloadHash: computeClientMergeOpPayloadHash(legacy.items),
                      items: legacy.items.map((i) => ({ ...i })),
                      createdAtMs: legacy.createdAtMs,
                    };
                    next.legacyUnscopedPendingMerge = null;
                    next.ownerId = activeOwnerId;
                    next.serverVersion = null;
                    return { next, result: true, changed: true };
                  }
                  return { next: current, result: false, changed: false };
                });
                if (txOut.changed) {
                  this.applyCommittedRecord(txOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
                }
              }
              // Branch 3 (`candidateOwnerId === null` & `not_found`): leave for explicit user review (never auto-merge!)
            }
          }
        }

        // --- STEP 1: Drain `pendingGuestMergeByOwner[activeOwnerId]` FIRST ---
        rec = await this.storage.readRecord(true);
        const pendingMerge = rec.pendingGuestMergeByOwner[activeOwnerId];
        if (pendingMerge && pendingMerge.items.length > 0) {
          if (!sessionStillValid()) return;
          const liveTok = this.getLiveBrowserAuthToken();
          const mergeOutcome = await this.executeSingleGuestMerge(
            pendingMerge,
            activeOwnerId,
            liveTok,
            mySessionSeq,
            timeoutMs
          );
          if (!mergeOutcome.proceed) {
            // Merge failed/paused/unknown -> MUST NOT let queued item ops overtake an unresolved guest merge!
            return;
          }
        }

        // --- STEP 2: Drain `pendingItemOpsByOwner[activeOwnerId]` strictly FIFO head-of-queue ---
        while (true) {
          if (this.inFlightClearPromise || this.inFlightReconcilePromise) return;
          if (!sessionStillValid()) return;

          rec = await this.storage.readRecord(true);
          const queue = rec.pendingItemOpsByOwner[activeOwnerId] || [];
          if (queue.length === 0) break;

          const head = queue[0];
          if (head.state === 'paused_auth') {
            // Do not auto-spin on paused_auth unless `syncWithServer` or re-login resumed it
            break;
          }

          const liveTok = this.getLiveBrowserAuthToken();
          if (!liveTok) break;

          // Case A: Head was already dispatched (e.g. lost response, reload, or another tab dispatched it)
          let safeToRetrySameOp = false;
          if (head.state === 'dispatched') {
            const probeRes = await this.fetchCartGet(liveTok, { check_item_op_id: head.opId }, timeoutMs);
            if (!probeRes.ok) {
              // Network/5xx -> stop draining, keep head in 'dispatched'
              return;
            }
            if (!sessionStillValid()) return;

            const data = probeRes.data;
            const freshItems = sanitizeCartItemsList(data.items);
            const freshVersion: number = data.cart_version;
            const freshFloor = isValidServerVersion(Number(data.cart_version_floor))
              ? Number(data.cart_version_floor)
              : 0;
            const freshCaps = parseServerCapabilities(data.cart_capabilities);
            const opStatus = data.item_op_status;
            const opPayloadHash = typeof data.item_op_payload_hash === 'string' ? data.item_op_payload_hash : null;

            if (opStatus === 'applied') {
              const hashMatches = !opPayloadHash || opPayloadHash === head.payloadHash;
              // ATOMIC reconcile-and-pop inside 1 IDB `readwrite` transaction (ZERO UI qty doubling!)
              const txOut = await this.storage.runTransaction(true, (current) => {
                if (!sessionStillValid()) return { next: current, result: false, changed: false };
                const next = cloneAtomicCartRecord(current);
                const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
                  ownerId: activeOwnerId,
                  items: freshItems,
                  version: freshVersion,
                  versionFloor: freshFloor,
                  capabilities: freshCaps,
                });
                const curQueue = next.pendingItemOpsByOwner[activeOwnerId] || [];
                const hadOp = curQueue.some((op) => op.opId === head.opId);
                if (hashMatches) {
                  const remaining = curQueue.filter((op) => op.opId !== head.opId);
                  if (remaining.length > 0) next.pendingItemOpsByOwner[activeOwnerId] = remaining;
                  else delete next.pendingItemOpsByOwner[activeOwnerId];
                } else {
                  this.removeOpAndDependentsInPlace(
                    next,
                    activeOwnerId,
                    head,
                    'payload_mismatch',
                    'CART_OP_ID_PAYLOAD_MISMATCH',
                    'Cart operation does not match the server receipt.'
                  );
                }
                const changed = snapRes.applied || hadOp || !hashMatches;
                return { next: changed ? next : current, result: changed, changed };
              });
              if (txOut.changed) {
                this.applyCommittedRecord(txOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
              }
              continue;
            }

            // `opStatus === 'not_found'` OR old 075637c backend returned no `item_op_status`:
            const canSafelyRetry =
              opStatus === 'not_found' &&
              head.backendSupportsItemReceipts === true &&
              freshCaps.itemOpReceipts === true &&
              head.baseServerVersionAtDispatch !== null &&
              freshVersion === head.baseServerVersionAtDispatch &&
              head.baseVersionFloorAtDispatch !== null &&
              freshFloor === head.baseVersionFloorAtDispatch;

            if (!canSafelyRetry) {
              // Mixed-version rollback protection (e.g. op may have already hit 075637c backend without receipts,
              // OR version/floor advanced elsewhere): NEVER blindly re-POST! Update server state & surface notice!
              const txOut = await this.storage.runTransaction(true, (current) => {
                if (!sessionStillValid()) return { next: current, result: false, changed: false };
                const next = cloneAtomicCartRecord(current);
                this.applyAuthoritativeServerSnapshotIfNewer(next, {
                  ownerId: activeOwnerId,
                  items: freshItems,
                  version: freshVersion,
                  versionFloor: freshFloor,
                  capabilities: freshCaps,
                });
                this.removeOpAndDependentsInPlace(
                  next,
                  activeOwnerId,
                  head,
                  'reconcile_required',
                  'CART_OP_RECONCILE_REQUIRED',
                  'Insufficient receipt proof to auto-retry; cart was refreshed from server to avoid duplicates.'
                );
                return { next, result: true, changed: true };
              });
              if (txOut.changed) {
                this.applyCommittedRecord(txOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
              }
              continue;
            }

            // Proven safe to retry exact same op_id + payload
            safeToRetrySameOp = true;
          }

          // Case B: Transition head to `dispatched` inside 1 IDB `readwrite` tx BEFORE network send
          const markOut = await this.storage.runTransaction<{ readyToSend: boolean; op: PendingCartItemOp | null }>(
            true,
            (current) => {
              if (!sessionStillValid()) return { next: current, result: { readyToSend: false, op: null }, changed: false };
              const curQueue = current.pendingItemOpsByOwner[activeOwnerId] || [];
              if (curQueue.length === 0 || curQueue[0].opId !== head.opId) {
                return { next: current, result: { readyToSend: false, op: null }, changed: false };
              }
              if (curQueue[0].state === 'dispatched' && !safeToRetrySameOp) {
                // Another tab already marked it dispatched -> loop back to Case A (`GET ?check_item_op_id=`)
                return { next: current, result: { readyToSend: false, op: curQueue[0] }, changed: false };
              }
              const next = cloneAtomicCartRecord(current);
              const nextOp: PendingCartItemOp = {
                ...next.pendingItemOpsByOwner[activeOwnerId][0],
                state: 'dispatched',
                baseServerVersionAtDispatch: safeToRetrySameOp
                  ? next.pendingItemOpsByOwner[activeOwnerId][0].baseServerVersionAtDispatch
                  : current.serverVersion,
                baseVersionFloorAtDispatch: safeToRetrySameOp
                  ? next.pendingItemOpsByOwner[activeOwnerId][0].baseVersionFloorAtDispatch
                  : current.versionFloor,
                backendSupportsItemReceipts: safeToRetrySameOp
                  ? next.pendingItemOpsByOwner[activeOwnerId][0].backendSupportsItemReceipts
                  : Boolean(current.serverCapabilities?.itemOpReceipts),
                updatedAtMs: Date.now(),
              };
              next.pendingItemOpsByOwner[activeOwnerId][0] = nextOp;
              return { next, result: { readyToSend: true, op: nextOp }, changed: true };
            }
          );

          if (!markOut.result.readyToSend || !markOut.result.op) {
            if (!sessionStillValid()) return;
            continue;
          }
          this.cachedRecord = cloneAtomicCartRecord(markOut.record);
          if (markOut.record.revisionSeq > this.lastAppliedRevisionSeq) {
            this.lastAppliedRevisionSeq = markOut.record.revisionSeq;
          }

          const opToSend = markOut.result.op;
          const sendRes = await this.dispatchItemOpHttp(opToSend, liveTok, timeoutMs);
          if (!sessionStillValid()) return;

          if (sendRes.outcome === 'ok') {
            const data = sendRes.data;
            const freshItems = sanitizeCartItemsList(data.items);
            const freshVersion: number = data.cart_version;
            const freshFloor = isValidServerVersion(Number(data.cart_version_floor))
              ? Number(data.cart_version_floor)
              : 0;
            const freshCaps = parseServerCapabilities(data.cart_capabilities);
            const serverOwner: string | null =
              typeof data.owner_id === 'string' && data.owner_id.trim()
                ? normalizeOwnerId(data.owner_id)
                : activeOwnerId;
            if (serverOwner !== activeOwnerId) return;

            const popOut = await this.storage.runTransaction(true, (current) => {
              if (!sessionStillValid()) return { next: current, result: false, changed: false };
              const next = cloneAtomicCartRecord(current);
              const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
                ownerId: activeOwnerId,
                items: freshItems,
                version: freshVersion,
                versionFloor: freshFloor,
                capabilities: freshCaps,
              });
              const curQueue = next.pendingItemOpsByOwner[activeOwnerId] || [];
              const hadOp = curQueue.some((op) => op.opId === opToSend.opId);
              const remaining = curQueue.filter((op) => op.opId !== opToSend.opId);
              if (remaining.length > 0) next.pendingItemOpsByOwner[activeOwnerId] = remaining;
              else delete next.pendingItemOpsByOwner[activeOwnerId];
              const changed = snapRes.applied || hadOp;
              return { next: changed ? next : current, result: changed, changed };
            });
            if (popOut.changed) {
              this.applyCommittedRecord(popOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
            }
            continue;
          }

          if (sendRes.outcome === 'auth_error') {
            // 401/403 -> pause queue for this owner until re-login (preserve all queued ops intact!)
            const pauseOut = await this.storage.runTransaction(true, (current) => {
              const curQueue = current.pendingItemOpsByOwner[activeOwnerId] || [];
              if (curQueue.length === 0 || curQueue[0].opId !== opToSend.opId) {
                return { next: current, result: false, changed: false };
              }
              const next = cloneAtomicCartRecord(current);
              next.pendingItemOpsByOwner[activeOwnerId][0] = {
                ...next.pendingItemOpsByOwner[activeOwnerId][0],
                state: 'paused_auth',
                updatedAtMs: Date.now(),
              };
              return { next, result: true, changed: true };
            });
            if (pauseOut.changed) {
              this.applyCommittedRecord(pauseOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
            }
            return;
          }

          if (sendRes.outcome === 'terminal_rejected') {
            // Confirmed 400 / 404 / 409 / 422 -> remove op + cancel dependent ops for same (productId, variantId),
            // revert optimistic UI, persist explanation notice, and continue independent ops!
            const rejectOut = await this.storage.runTransaction(true, (current) => {
              if (!sessionStillValid()) return { next: current, result: false, changed: false };
              const next = cloneAtomicCartRecord(current);
              const reason =
                sendRes.errorCode === 'CART_OP_ID_PAYLOAD_MISMATCH' ? 'payload_mismatch' : 'rejected_by_server';
              this.removeOpAndDependentsInPlace(
                next,
                activeOwnerId,
                opToSend,
                reason,
                sendRes.errorCode,
                sendRes.message
              );
              return { next, result: true, changed: true };
            });
            if (rejectOut.changed) {
              this.applyCommittedRecord(rejectOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
            }
            continue;
          }

          // Network drop / timeout / opaque 5xx / corrupt 2xx -> keep `dispatched` at head, STOP advancing queue!
          return;
        }
      } while (this.drainRequestedAgain);
    };

    const p = runDrain().finally(() => {
      if (this.drainPromise === p) {
        this.drainPromise = null;
      }
    });
    this.drainPromise = p;
    return p;
  }

  private removeOpAndDependentsInPlace(
    next: AtomicCartRecordV2,
    ownerId: string,
    failedOp: PendingCartItemOp,
    reason: RejectedCartOpNotice['reason'],
    errorCode?: string,
    message?: string
  ): void {
    const curQueue = next.pendingItemOpsByOwner[ownerId] || [];
    const targetVid = failedOp.variantId || '';
    const remaining: PendingCartItemOp[] = [];
    let foundFailed = false;
    let cancellingDependents = false;

    for (const op of curQueue) {
      if (!foundFailed && op.opId === failedOp.opId) {
        foundFailed = true;
        // If `add C` failed, cancel subsequent `update_qty C` / `remove C` for the same (productId, variantId)
        cancellingDependents = failedOp.kind === 'add';
        continue;
      }
      if (
        cancellingDependents &&
        op.productId === failedOp.productId &&
        (op.variantId || '') === targetVid
      ) {
        if (op.kind === 'add') {
          // A fresh independent `add` starts a new lifecycle
          cancellingDependents = false;
          remaining.push(op);
        }
        // Skip dependent update_qty/remove on the rejected add
        continue;
      }
      remaining.push(op);
    }

    if (remaining.length > 0) {
      next.pendingItemOpsByOwner[ownerId] = remaining;
    } else {
      delete next.pendingItemOpsByOwner[ownerId];
    }

    const notices = next.rejectedOpNoticesByOwner[ownerId] ? [...next.rejectedOpNoticesByOwner[ownerId]] : [];
    notices.push({
      opId: failedOp.opId,
      kind: failedOp.kind,
      productId: failedOp.productId,
      productName: failedOp.item?.productName || failedOp.productId,
      ...(failedOp.variantId ? { variantId: failedOp.variantId } : {}),
      reason,
      ...(errorCode ? { errorCode } : {}),
      ...(message ? { message } : {}),
      createdAtMs: Date.now(),
    });
    next.rejectedOpNoticesByOwner[ownerId] = notices.slice(-10);
  }

  private async executeSingleGuestMerge(
    mergeOp: PendingGuestMergeOperation,
    activeOwnerId: string,
    token: string,
    mySessionSeq: number,
    timeoutMs: number
  ): Promise<{ proceed: boolean }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, timeoutMs);

    const sessionStillValid = () =>
      this.accountSessionSeq === mySessionSeq &&
      this.resolveLiveActiveOwnerId() === activeOwnerId &&
      Boolean(this.getLiveBrowserAuthToken());

    try {
      const res = await fetch('/api/cart/sync', {
        method: 'POST',
        headers: this.getAuthHeader(token, { 'X-Idempotency-Key': mergeOp.mergeOpId }),
        cache: 'no-store',
        body: JSON.stringify({
          items: mergeOp.items,
          merge_intent: 'guest_login',
          merge_op_id: mergeOp.mergeOpId,
        }),
        signal: controller.signal,
      });
      if (!sessionStillValid()) return { proceed: false };

      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success === true && Array.isArray(data?.items) && isValidServerVersion(data?.cart_version)) {
        const resolvedOwner =
          typeof data.owner_id === 'string' && data.owner_id.trim()
            ? normalizeOwnerId(data.owner_id)
            : activeOwnerId;
        if (resolvedOwner !== activeOwnerId) return { proceed: false };

        const freshItems = sanitizeCartItemsList(data.items);
        const freshVersion: number = data.cart_version;
        const freshFloor = isValidServerVersion(Number(data.cart_version_floor))
          ? Number(data.cart_version_floor)
          : 0;
        const freshCaps = parseServerCapabilities(data.cart_capabilities);

        const txOut = await this.storage.runTransaction(true, (current) => {
          if (!sessionStillValid()) return { next: current, result: false, changed: false };
          const next = cloneAtomicCartRecord(current);
          const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
            ownerId: activeOwnerId,
            items: freshItems,
            version: freshVersion,
            versionFloor: freshFloor,
            capabilities: freshCaps,
          });
          let removedMerge = false;
          if (next.pendingGuestMergeByOwner[activeOwnerId]?.mergeOpId === mergeOp.mergeOpId) {
            delete next.pendingGuestMergeByOwner[activeOwnerId];
            removedMerge = true;
          }
          const changed = snapRes.applied || removedMerge;
          return { next: changed ? next : current, result: changed, changed };
        });
        if (txOut.changed) {
          this.applyCommittedRecord(txOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
        }
        return { proceed: true };
      }

      if (res.status === 401 || res.status === 403) {
        return { proceed: false };
      }

      if (res.status === 400 || res.status === 409 || res.status === 422) {
        const txOut = await this.storage.runTransaction(true, (current) => {
          if (!sessionStillValid()) return { next: current, result: false, changed: false };
          const next = cloneAtomicCartRecord(current);
          if (next.pendingGuestMergeByOwner[activeOwnerId]?.mergeOpId === mergeOp.mergeOpId) {
            delete next.pendingGuestMergeByOwner[activeOwnerId];
          }
          const notices = next.rejectedOpNoticesByOwner[activeOwnerId]
            ? [...next.rejectedOpNoticesByOwner[activeOwnerId]]
            : [];
          notices.push({
            opId: mergeOp.mergeOpId,
            kind: 'add',
            productId: mergeOp.items[0]?.productId || 'guest_merge',
            productName: mergeOp.items[0]?.productName || 'Guest Cart',
            reason: data?.error_code === 'CART_OP_ID_PAYLOAD_MISMATCH' ? 'payload_mismatch' : 'rejected_by_server',
            errorCode: String(data?.error_code || `HTTP_${res.status}`),
            message: String(data?.message || tStatic('cart.toasts.mergeGuestFailed')),
            createdAtMs: Date.now(),
          });
          next.rejectedOpNoticesByOwner[activeOwnerId] = notices.slice(-10);
          return { next, result: true, changed: true };
        });
        if (txOut.changed) {
          this.applyCommittedRecord(txOut.record, { displayOwnerId: activeOwnerId, broadcast: true, emit: true });
        }
        return { proceed: true };
      }

      // 5xx or corrupt 2xx -> keep pendingGuestMerge intact for exact-same-mergeOpId retry!
      return { proceed: false };
    } catch {
      return { proceed: false };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async dispatchItemOpHttp(
    op: PendingCartItemOp,
    token: string,
    timeoutMs: number
  ): Promise<
    | { outcome: 'ok'; data: any }
    | { outcome: 'auth_error' }
    | { outcome: 'terminal_rejected'; errorCode?: string; message?: string }
    | { outcome: 'unknown_error' }
  > {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, timeoutMs);

    try {
      let res: Response;
      if (op.kind === 'add') {
        res = await fetch('/api/cart/items', {
          method: 'POST',
          headers: this.getAuthHeader(token, { 'X-Idempotency-Key': op.opId }),
          cache: 'no-store',
          body: JSON.stringify({
            ...(op.item || { productId: op.productId }),
            quantity: op.quantity ?? op.item?.quantity ?? 1,
            op_id: op.opId,
          }),
          signal: controller.signal,
        });
      } else if (op.kind === 'update_qty') {
        res = await fetch(`/api/cart/items/${encodeURIComponent(op.productId)}`, {
          method: 'PUT',
          headers: this.getAuthHeader(token, { 'X-Idempotency-Key': op.opId }),
          cache: 'no-store',
          body: JSON.stringify({
            quantity: op.quantity ?? 0,
            variantId: op.variantId,
            op_id: op.opId,
          }),
          signal: controller.signal,
        });
      } else {
        const qs = new URLSearchParams({ op_id: op.opId });
        if (op.variantId) qs.set('variantId', op.variantId);
        res = await fetch(`/api/cart/items/${encodeURIComponent(op.productId)}?${qs.toString()}`, {
          method: 'DELETE',
          headers: this.getAuthHeader(token, { 'X-Idempotency-Key': op.opId }),
          cache: 'no-store',
          signal: controller.signal,
        });
      }

      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success === true && Array.isArray(data?.items) && isValidServerVersion(data?.cart_version)) {
        return { outcome: 'ok', data };
      }
      if (res.status === 401 || res.status === 403) {
        return { outcome: 'auth_error' };
      }
      if (res.status === 400 || res.status === 404 || res.status === 409 || res.status === 422) {
        return {
          outcome: 'terminal_rejected',
          errorCode: String(data?.error_code || `HTTP_${res.status}`),
          message: String(data?.message || ''),
        };
      }
      return { outcome: 'unknown_error' };
    } catch {
      return { outcome: 'unknown_error' };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async fetchCartGet(
    token: string,
    query: Record<string, string | undefined>,
    timeoutMs: number
  ): Promise<{ ok: true; data: any } | { ok: false; status?: number; data?: any }> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, timeoutMs);

    try {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v) qs.set(k, v);
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetch(`/api/cart${suffix}`, {
        method: 'GET',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
        signal: controller.signal,
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success === true && Array.isArray(data?.items) && isValidServerVersion(data?.cart_version)) {
        return { ok: true, data };
      }
      return { ok: false, status: res.status, data };
    } catch {
      return { ok: false };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Full server synchronization flow:
   * 1) Initialize IDB + reconcile `v1` mirror against legacy tab writes.
   * 2) Atomically freeze guest cart (if any) into 1 immutable snapshot + 1 `mergeOpId`.
   * 3) Handle `legacy_unproven` (read-only GET + isolate legacy items to `unmergedLocalItemsByOwner`, 0 POST sync).
   * 4) Drain `pendingGuestMerge` -> `pendingItemOps` in strict FIFO order.
   * 5) Perform read-only `GET /api/cart` once the queue is empty.
   */
  public async syncWithServer(options?: CartAuthContextOptions): Promise<CartItem[]> {
    await this.ready();
    await this.reconcileExternalV1Write();

    const liveOwner = this.syncLiveSessionSeq();
    const liveToken = this.getLiveBrowserAuthToken();
    if (!liveToken || !liveOwner) return this.getCart();

    // Reject stale caller trying to sync a different member than the live session
    if (options?.memberId) {
      const requestedOwner = normalizeOwnerId(options.memberId);
      if (requestedOwner && requestedOwner !== liveOwner) {
        return this.getCart();
      }
    }

    if (this.inFlightClearPromise || this.inFlightReconcilePromise) return this.getCart();

    // Resume any paused_auth ops on explicit syncWithServer (e.g. right after re-login!)
    const claimOut = await this.storage.runTransaction(true, (current) => {
      const next = cloneAtomicCartRecord(current);
      let changed = false;

      // 1. Account mismatch (stored cart belonged to another member A while B is logged in)
      if (next.ownerId !== null && next.ownerId !== 'legacy_unproven' && next.ownerId !== liveOwner) {
        next.ownerId = liveOwner;
        next.serverVersion = null;
        next.serverConfirmedItems = [];
        changed = true;
      }

      // 2. Atomic claim of genuine guest cart into 1 immutable snapshot + 1 mergeOpId
      if (next.ownerId === null && next.guestItems.length > 0 && !next.pendingGuestMergeByOwner[liveOwner]) {
        const snapshotItems = next.guestItems.map((i) => ({ ...i }));
        next.pendingGuestMergeByOwner[liveOwner] = {
          targetOwnerId: liveOwner,
          mergeOpId: generateOperationId('merge'),
          payloadHash: computeClientMergeOpPayloadHash(snapshotItems),
          items: snapshotItems,
          createdAtMs: Date.now(),
        };
        next.guestItems = [];
        next.ownerId = liveOwner;
        next.serverVersion = null;
        next.serverConfirmedItems = [];
        changed = true;
      }

      // 3. Resume `paused_auth` ops for liveOwner
      const ops = next.pendingItemOpsByOwner[liveOwner];
      if (ops && ops.some((op) => op.state === 'paused_auth')) {
        next.pendingItemOpsByOwner[liveOwner] = ops.map((op) =>
          op.state === 'paused_auth' ? { ...op, state: 'queued', updatedAtMs: Date.now() } : op
        );
        changed = true;
      }

      return { next: changed ? next : current, result: next.ownerId === 'legacy_unproven', changed };
    });

    if (claimOut.changed) {
      this.applyCommittedRecord(claimOut.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
    }

    // 2. Unproven pre-upgrade localStorage without metadata -> read-only GET, NEVER auto-POST sync!
    if (claimOut.result === true) {
      const legacyItems = [...claimOut.record.legacyUnprovenItems];
      const serverItems = await this.refreshFromServer(options);
      const serverIds = new Set(serverItems.map((i) => `${i.productId}::${i.variantId || ''}`));
      const distinctLegacy = legacyItems.filter((i) => !serverIds.has(`${i.productId}::${i.variantId || ''}`));
      const saveLegacyOut = await this.storage.runTransaction(true, (current) => {
        if (this.resolveLiveActiveOwnerId() !== liveOwner) return { next: current, result: false, changed: false };
        const next = cloneAtomicCartRecord(current);
        next.ownerId = liveOwner;
        next.legacyUnprovenItems = [];
        if (distinctLegacy.length > 0) {
          next.unmergedLocalItemsByOwner[liveOwner] = distinctLegacy;
        }
        return { next, result: true, changed: true };
      });
      if (saveLegacyOut.changed) {
        this.applyCommittedRecord(saveLegacyOut.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
      }
      return serverItems;
    }

    // 3. Drain legacy unscoped merge, pendingGuestMerge, and pendingItemOps in strict FIFO order
    await this.drainPendingQueueForActiveOwner({ timeoutMs: options?.timeoutMs ?? 10000 });

    // 4. If queue is empty, run pure read-only GET /api/cart (or if queue still has pending items, keep projection!)
    const afterDrain = await this.storage.readRecord(true);
    const hasPending =
      Boolean(afterDrain.pendingGuestMergeByOwner[liveOwner]) ||
      (afterDrain.pendingItemOpsByOwner[liveOwner]?.length || 0) > 0;
    if (!hasPending) {
      return this.refreshFromServer(options);
    }

    return projectEffectiveCartItems(afterDrain, liveOwner);
  }

  /**
   * Read-only cart refresh from `GET /api/cart` (does not bump server version; preserves any local queue).
   */
  public async refreshFromServer(options?: CartAuthContextOptions): Promise<CartItem[]> {
    await this.ready();
    const liveOwner = this.syncLiveSessionSeq();
    const liveToken = this.getLiveBrowserAuthToken();
    if (!liveToken || !liveOwner || this.isSyncing || this.inFlightClearPromise) return this.getCart();

    if (options?.memberId) {
      const requestedOwner = normalizeOwnerId(options.memberId);
      if (requestedOwner && requestedOwner !== liveOwner) return this.getCart();
    }

    this.isSyncing = true;
    const myEpoch = this.mutationEpoch;
    const mySessionSeq = this.accountSessionSeq;
    const controller = new AbortController();
    this.activeSyncAbortController = controller;
    const timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, options?.timeoutMs ?? 10000);

    try {
      const res = await fetch('/api/cart', {
        method: 'GET',
        headers: this.getAuthHeader(liveToken),
        cache: 'no-store',
        signal: controller.signal,
      });
      if (myEpoch !== this.mutationEpoch || mySessionSeq !== this.accountSessionSeq) return this.getCart();
      if (this.resolveLiveActiveOwnerId() !== liveOwner) return this.getCart();

      if (res.ok) {
        const data: any = await res.json().catch(() => null);
        if (myEpoch !== this.mutationEpoch || mySessionSeq !== this.accountSessionSeq) return this.getCart();
        if (this.resolveLiveActiveOwnerId() !== liveOwner) return this.getCart();

        if (data?.success === true && Array.isArray(data?.items) && isValidServerVersion(data.cart_version)) {
          const resolvedOwner =
            typeof data.owner_id === 'string' && data.owner_id.trim()
              ? normalizeOwnerId(data.owner_id)
              : liveOwner;
          if (resolvedOwner !== liveOwner) return this.getCart();

          const freshItems = sanitizeCartItemsList(data.items);
          const freshVersion: number = data.cart_version;
          const freshFloor = isValidServerVersion(Number(data.cart_version_floor))
            ? Number(data.cart_version_floor)
            : 0;
          const freshCaps = parseServerCapabilities(data.cart_capabilities);

          const txOut = await this.storage.runTransaction(true, (current) => {
            if (mySessionSeq !== this.accountSessionSeq || this.resolveLiveActiveOwnerId() !== liveOwner) {
              return { next: current, result: false, changed: false };
            }
            const next = cloneAtomicCartRecord(current);
            // Never downgrade serverVersion for the same owner if another tab already saved a newer version
            const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
              ownerId: liveOwner,
              items: freshItems,
              version: freshVersion,
              versionFloor: freshFloor,
              capabilities: freshCaps,
            });
            if (!snapRes.applied) {
              return { next: current, result: false, changed: false };
            }
            return { next, result: true, changed: true };
          });

          if (txOut.changed) {
            return this.applyCommittedRecord(txOut.record, {
              displayOwnerId: liveOwner,
              broadcast: true,
              emit: true,
            });
          }
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('[CartService refreshFromServer error]', err);
      }
    } finally {
      clearTimeout(timeoutId);
      if (this.activeSyncAbortController === controller) {
        this.activeSyncAbortController = null;
      }
      this.isSyncing = false;
    }

    return this.getCart();
  }

  /**
   * Atomic compare-and-clear for GUEST cart inside 1 IndexedDB `readwrite` transaction (`0` network calls).
   * If Tab B modified the guest cart between confirmation dialog open and final Confirm click,
   * aborts inside the transaction and preserves Tab B's item(s)!
   */
  public async clearGuestCartIfMatching(expectedItemsDigest: string): Promise<ClearCartResult> {
    await this.ready();
    const liveOwner = this.syncLiveSessionSeq();
    if (liveOwner !== null) {
      return {
        ok: false,
        outcome: 'rejected',
        items: this.getCart(),
        cartVersion: this.getCartSnapshot().serverVersion,
        errorCode: 'CART_OWNER_CHANGED',
      };
    }

    const txOut = await this.storage.runTransaction<{ cleared: boolean }>(false, (current) => {
      if (this.resolveLiveActiveOwnerId() !== null || current.ownerId !== null) {
        return { next: current, result: { cleared: false }, changed: false };
      }
      const actualDigest = computeCartItemsDigest(current.guestItems);
      if (actualDigest !== expectedItemsDigest) {
        return { next: current, result: { cleared: false }, changed: false };
      }
      const next = cloneAtomicCartRecord(current);
      next.guestItems = [];
      return { next, result: { cleared: true }, changed: true };
    });

    if (!txOut.result.cleared) {
      const latestItems = this.applyCommittedRecord(txOut.record, {
        displayOwnerId: this.resolveLiveActiveOwnerId(),
        broadcast: false,
        emit: true,
        skipMirror: true,
      });
      return {
        ok: false,
        outcome: 'conflict',
        items: latestItems,
        cartVersion: null,
        errorCode: 'GUEST_CART_CHANGED_CONCURRENTLY',
      };
    }

    this.applyCommittedRecord(txOut.record, { displayOwnerId: null, broadcast: true, emit: true });
    return {
      ok: true,
      outcome: 'cleared',
      items: [],
      cartVersion: null,
    };
  }

  /**
   * Conditionally clear the cart (`expected_version` + `clear_op_id`) and verify the live owner at confirmation time.
   */
  public async clearCartVerified(arg?: string | ClearCartCallOptions): Promise<ClearCartResult> {
    if (typeof window === 'undefined' && this.storage.kind !== 'memory') {
      return { ok: true, outcome: 'cleared', items: [], cartVersion: null };
    }
    if (this.inFlightClearPromise) {
      return this.inFlightClearPromise;
    }

    const opts: ClearCartCallOptions = typeof arg === 'string' ? { token: arg } : arg || {};

    const runClear = async (): Promise<ClearCartResult> => {
      await this.ready();
      this.abortActiveSync();

      const liveOwner = this.syncLiveSessionSeq();
      const liveToken = this.getLiveBrowserAuthToken();

      // Verify bound owner matches live session (blocks cross-account clear even when items & version match!)
      if (opts.expectedOwnerId !== undefined) {
        const expectedOwnerNorm = opts.expectedOwnerId === null ? null : normalizeOwnerId(opts.expectedOwnerId);
        if (expectedOwnerNorm !== liveOwner) {
          return {
            ok: false,
            outcome: 'rejected',
            items: this.getCart(),
            cartVersion: this.getCartSnapshot().serverVersion,
            errorCode: 'CART_OWNER_CHANGED',
          };
        }
      }

      if (!liveToken || !liveOwner) {
        if (opts.expectedItemsDigest) {
          return this.clearGuestCartIfMatching(opts.expectedItemsDigest);
        }
        const txOut = await this.storage.runTransaction(false, (current) => {
          const next = cloneAtomicCartRecord(current);
          next.ownerId = null;
          next.serverVersion = null;
          next.serverConfirmedItems = [];
          next.guestItems = [];
          return { next, result: true, changed: true };
        });
        this.applyCommittedRecord(txOut.record, { displayOwnerId: null, broadcast: true, emit: true });
        return { ok: true, outcome: 'cleared', items: [], cartVersion: null };
      }

      if (opts.memberId) {
        const requestedOwner = normalizeOwnerId(opts.memberId);
        if (requestedOwner && requestedOwner !== liveOwner) {
          return {
            ok: false,
            outcome: 'rejected',
            items: this.getCart(),
            cartVersion: this.getCartSnapshot().serverVersion,
            errorCode: 'CART_OWNER_CHANGED',
          };
        }
      }

      const mySessionSeq = this.accountSessionSeq;
      const freshRecord = await this.storage.readRecord(true);
      this.cachedRecord = cloneAtomicCartRecord(freshRecord);
      const snapshot = this.getCartSnapshot();

      // If expectedItemsDigest was bound by the confirmation dialog, verify storage has NOT drifted since Confirm opened!
      if (opts.expectedItemsDigest && snapshot.itemsDigest !== opts.expectedItemsDigest) {
        this.emitCartUpdated(snapshot.items);
        return {
          ok: false,
          outcome: 'conflict',
          items: snapshot.items,
          cartVersion: snapshot.serverVersion,
          errorCode: 'CART_VERSION_CONFLICT',
        };
      }

      const effectiveVersion =
        opts.expectedVersion !== undefined ? opts.expectedVersion : snapshot.serverVersion;

      if (!isValidServerVersion(effectiveVersion)) {
        return {
          ok: false,
          outcome: 'version_required',
          items: snapshot.items,
          cartVersion: null,
          errorCode: 'CART_VERSION_REQUIRED',
        };
      }

      const clearOpId =
        typeof opts.clearOpId === 'string' && opts.clearOpId.trim().length >= 8
          ? opts.clearOpId.trim()
          : generateOperationId('clear');
      const snapshotItems = Array.isArray(opts.snapshotItems) ? opts.snapshotItems : snapshot.items;

      // Persist pendingClearOp durably inside IDB BEFORE sending DELETE
      const pendingSaveOut = await this.storage.runTransaction(true, (current) => {
        const next = cloneAtomicCartRecord(current);
        next.pendingClearOpsByOwner[liveOwner] = {
          ownerId: liveOwner,
          clearOpId,
          baseVersion: effectiveVersion,
          snapshotItems: snapshotItems.map((i) => ({ ...i })),
          createdAtMs: Date.now(),
        };
        return { next, result: true, changed: true };
      });
      this.cachedRecord = cloneAtomicCartRecord(pendingSaveOut.record);
      if (pendingSaveOut.record.revisionSeq > this.lastAppliedRevisionSeq) {
        this.lastAppliedRevisionSeq = pendingSaveOut.record.revisionSeq;
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        try {
          controller.abort();
        } catch {}
      }, opts.timeoutMs ?? 10000);

      const sessionStillValid = () =>
        this.accountSessionSeq === mySessionSeq && this.resolveLiveActiveOwnerId() === liveOwner;

      const removePendingClearInIdb = async () => {
        const out = await this.storage.runTransaction(true, (current) => {
          const existing = current.pendingClearOpsByOwner[liveOwner];
          if (!existing || existing.clearOpId !== clearOpId) {
            return { next: current, result: false, changed: false };
          }
          const next = cloneAtomicCartRecord(current);
          delete next.pendingClearOpsByOwner[liveOwner];
          return { next, result: true, changed: true };
        });
        this.cachedRecord = cloneAtomicCartRecord(out.record);
      };

      try {
        const qs = new URLSearchParams({
          expected_version: String(effectiveVersion),
          clear_op_id: clearOpId,
        });
        const res = await fetch(`/api/cart?${qs.toString()}`, {
          method: 'DELETE',
          headers: this.getAuthHeader(liveToken, {
            'X-Cart-Expected-Version': String(effectiveVersion),
            'X-Idempotency-Key': clearOpId,
          }),
          cache: 'no-store',
          body: JSON.stringify({
            expected_version: effectiveVersion,
            clear_op_id: clearOpId,
          }),
          signal: controller.signal,
        });
        const data: any = await res.json().catch(() => null);
        const ownerStillMatches = sessionStillValid();

        // 1. Confirmed 2xx with verifiable cart_version & items
        if (res.ok && data?.success === true && isValidServerVersion(data.cart_version) && Array.isArray(data.items)) {
          const sanitized = sanitizeCartItemsList(data.items);
          const freshFloor = isValidServerVersion(Number(data.cart_version_floor))
            ? Number(data.cart_version_floor)
            : this.cachedRecord.versionFloor;
          const freshCaps = data.cart_capabilities
            ? parseServerCapabilities(data.cart_capabilities)
            : this.cachedRecord.serverCapabilities;

          if (sanitized.length === 0) {
            const clearCommitOut = await this.storage.runTransaction<{
              staleSkipped: boolean;
              removedPending: boolean;
            }>(true, (current) => {
              const next = cloneAtomicCartRecord(current);
              let removedPending = false;
              if (next.pendingClearOpsByOwner[liveOwner]?.clearOpId === clearOpId) {
                delete next.pendingClearOpsByOwner[liveOwner];
                removedPending = true;
              }
              let staleSkipped = false;
              let snapshotApplied = false;
              if (ownerStillMatches && sessionStillValid()) {
                const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
                  ownerId: liveOwner,
                  items: [],
                  version: data.cart_version,
                  versionFloor: freshFloor,
                  capabilities: freshCaps,
                });
                staleSkipped = snapRes.staleSkipped;
                snapshotApplied = snapRes.applied;
                if (!staleSkipped) {
                  delete next.unmergedLocalItemsByOwner[liveOwner];
                }
              }
              const changed = removedPending || snapshotApplied;
              return { next: changed ? next : current, result: { staleSkipped, removedPending }, changed };
            });

            if (!clearCommitOut.result.staleSkipped) {
              this.abortActiveSync();
            }

            if (ownerStillMatches && sessionStillValid()) {
              if (clearCommitOut.changed) {
                this.applyCommittedRecord(clearCommitOut.record, {
                  displayOwnerId: liveOwner,
                  broadcast: true,
                  emit: true,
                });
              } else {
                this.cachedRecord = cloneAtomicCartRecord(clearCommitOut.record);
                if (clearCommitOut.record.revisionSeq > this.lastAppliedRevisionSeq) {
                  this.lastAppliedRevisionSeq = clearCommitOut.record.revisionSeq;
                }
                this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, liveOwner));
              }
            }

            const committedItems = projectEffectiveCartItems(clearCommitOut.record, liveOwner);
            const committedVersion =
              clearCommitOut.record.ownerId === liveOwner && clearCommitOut.record.serverVersion !== null
                ? clearCommitOut.record.serverVersion
                : data.cart_version;

            if (committedItems.length > 0) {
              return {
                ok: false,
                outcome: 'conflict',
                cartChangedSinceClear: true,
                items: committedItems,
                cartVersion: committedVersion,
                clearOpId,
                baseVersion: effectiveVersion,
                idempotentReplay: Boolean(data.idempotent_replay),
                errorCode: 'CART_CHANGED_SINCE_CLEAR',
              };
            }

            return {
              ok: true,
              outcome: data.outcome === 'already_cleared' ? 'already_cleared' : 'cleared',
              items: [],
              cartVersion: committedVersion,
              clearOpId,
              baseVersion: effectiveVersion,
              idempotentReplay: Boolean(data.idempotent_replay),
            };
          }

          // Idempotent replay where another tab already added new item(s) after the first clear succeeded!
          if (data.idempotent_replay === true || data.cart_changed_since_clear === true) {
            const replayOut = await this.storage.runTransaction(true, (current) => {
              const next = cloneAtomicCartRecord(current);
              let removedPending = false;
              if (next.pendingClearOpsByOwner[liveOwner]?.clearOpId === clearOpId) {
                delete next.pendingClearOpsByOwner[liveOwner];
                removedPending = true;
              }
              let snapshotApplied = false;
              if (ownerStillMatches && sessionStillValid()) {
                const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
                  ownerId: liveOwner,
                  items: sanitized,
                  version: data.cart_version,
                  versionFloor: freshFloor,
                  capabilities: freshCaps,
                });
                snapshotApplied = snapRes.applied;
              }
              const changed = removedPending || snapshotApplied;
              return { next: changed ? next : current, result: changed, changed };
            });
            if (ownerStillMatches && sessionStillValid()) {
              if (replayOut.changed) {
                this.applyCommittedRecord(replayOut.record, {
                  displayOwnerId: liveOwner,
                  broadcast: true,
                  emit: true,
                });
              } else {
                this.cachedRecord = cloneAtomicCartRecord(replayOut.record);
                if (replayOut.record.revisionSeq > this.lastAppliedRevisionSeq) {
                  this.lastAppliedRevisionSeq = replayOut.record.revisionSeq;
                }
                this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, liveOwner));
              }
            }
            const committedItems = projectEffectiveCartItems(replayOut.record, liveOwner);
            const committedVersion =
              replayOut.record.ownerId === liveOwner && replayOut.record.serverVersion !== null
                ? replayOut.record.serverVersion
                : data.cart_version;
            return {
              ok: false,
              outcome: 'conflict',
              idempotentReplay: true,
              cartChangedSinceClear: true,
              items: committedItems,
              cartVersion: committedVersion,
              clearOpId,
              baseVersion: effectiveVersion,
              errorCode: 'CART_CHANGED_SINCE_CLEAR',
              error: String(data.message || ''),
            };
          }

          // Unverifiable non-empty 2xx -> keep pendingClearOp for GET reconciliation!
          return {
            ok: false,
            outcome: 'unverified',
            pendingReconcile: true,
            items: this.getCart(),
            cartVersion: snapshot.serverVersion,
            clearOpId,
            baseVersion: effectiveVersion,
            errorCode: 'CART_CLEAR_UNVERIFIABLE_RESPONSE',
          };
        }

        // 2. Confirmed 409 conflict with fresh authoritative server cart
        if (res.status === 409 || data?.outcome === 'conflict' || data?.error_code === 'CART_VERSION_CONFLICT') {
          if (isValidServerVersion(data?.cart_version) && Array.isArray(data?.items)) {
            const sanitized = sanitizeCartItemsList(data.items);
            const conflictOut = await this.storage.runTransaction(true, (current) => {
              const next = cloneAtomicCartRecord(current);
              let removedPending = false;
              if (next.pendingClearOpsByOwner[liveOwner]?.clearOpId === clearOpId) {
                delete next.pendingClearOpsByOwner[liveOwner];
                removedPending = true;
              }
              let snapshotApplied = false;
              if (ownerStillMatches && sessionStillValid()) {
                const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
                  ownerId: liveOwner,
                  items: sanitized,
                  version: data.cart_version,
                  versionFloor: isValidServerVersion(Number(data.cart_version_floor))
                    ? Number(data.cart_version_floor)
                    : undefined,
                  capabilities: data.cart_capabilities ? parseServerCapabilities(data.cart_capabilities) : null,
                });
                snapshotApplied = snapRes.applied;
              }
              const changed = removedPending || snapshotApplied;
              return { next: changed ? next : current, result: changed, changed };
            });
            if (ownerStillMatches && sessionStillValid()) {
              if (conflictOut.changed) {
                this.applyCommittedRecord(conflictOut.record, {
                  displayOwnerId: liveOwner,
                  broadcast: true,
                  emit: true,
                });
              } else {
                this.cachedRecord = cloneAtomicCartRecord(conflictOut.record);
                if (conflictOut.record.revisionSeq > this.lastAppliedRevisionSeq) {
                  this.lastAppliedRevisionSeq = conflictOut.record.revisionSeq;
                }
                this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, liveOwner));
              }
            }
            const committedItems = projectEffectiveCartItems(conflictOut.record, liveOwner);
            const committedVersion =
              conflictOut.record.ownerId === liveOwner && conflictOut.record.serverVersion !== null
                ? conflictOut.record.serverVersion
                : data.cart_version;
            return {
              ok: false,
              outcome: 'conflict',
              items: committedItems,
              cartVersion: committedVersion,
              clearOpId,
              baseVersion: effectiveVersion,
              errorCode: String(data?.error_code || 'CART_VERSION_CONFLICT'),
              error: String(data?.message || ''),
            };
          }
          return {
            ok: false,
            outcome: 'unverified',
            pendingReconcile: true,
            items: this.getCart(),
            cartVersion: snapshot.serverVersion,
            clearOpId,
            baseVersion: effectiveVersion,
            errorCode: 'CART_VERSION_CONFLICT',
            error: String(data?.message || ''),
          };
        }

        // 3. 428 Precondition Required
        if (res.status === 428 || data?.error_code === 'CART_CLEAR_PRECONDITION_REQUIRED') {
          await removePendingClearInIdb();
          return {
            ok: false,
            outcome: 'precondition_required',
            reloadRequired: true,
            items: this.getCart(),
            cartVersion: snapshot.serverVersion,
            clearOpId,
            baseVersion: effectiveVersion,
            errorCode: String(data?.error_code || 'CART_CLEAR_PRECONDITION_REQUIRED'),
            error: String(data?.message || ''),
          };
        }

        // 4. Confirmed pre-write rejection (4xx OR 5xx with explicit rollback proof)
        const isConfirmedRejection =
          res.status === 400 ||
          res.status === 401 ||
          res.status === 403 ||
          (res.status >= 500 &&
            data &&
            data.success === false &&
            (data.outcome === 'rejected_before_write' || data.rollback_confirmed === true));

        if (isConfirmedRejection) {
          await removePendingClearInIdb();
          return {
            ok: false,
            outcome: 'rejected',
            items: this.getCart(),
            cartVersion: snapshot.serverVersion,
            clearOpId,
            baseVersion: effectiveVersion,
            errorCode: String(data?.error_code || 'CART_CLEAR_REJECTED'),
            error: String(data?.message || data?.error || ''),
          };
        }

        // 5. Opaque 5xx or corrupt 2xx -> KEEP pendingClearOp for GET reconciliation!
        return {
          ok: false,
          outcome: 'unverified',
          pendingReconcile: true,
          items: this.getCart(),
          cartVersion: snapshot.serverVersion,
          clearOpId,
          baseVersion: effectiveVersion,
          errorCode: String(data?.error_code || 'CART_CLEAR_OUTCOME_UNKNOWN'),
          error: String(data?.message || ''),
        };
      } catch (err: any) {
        return {
          ok: false,
          outcome: 'unverified',
          pendingReconcile: true,
          items: this.getCart(),
          cartVersion: snapshot.serverVersion,
          clearOpId,
          baseVersion: effectiveVersion,
          errorCode: 'NETWORK_RESPONSE_LOST',
          error: String(err?.message || ''),
        };
      } finally {
        clearTimeout(timeoutId);
      }
    };

    const promise = runClear().finally(() => {
      if (this.inFlightClearPromise === promise) {
        this.inFlightClearPromise = null;
      }
    });
    this.inFlightClearPromise = promise;
    return promise;
  }

  /**
   * Reconcile a pending clear operation exclusively via `GET /api/cart?check_clear_op_id=...` (`cache: 'no-store'`, `0` DELETE).
   * Distinguishes all 3 states: `confirmed_op_cleared`, `cart_currently_empty`, `cleared_then_changed`.
   */
  public async reconcilePendingClear(options?: CartAuthContextOptions): Promise<ReconcileClearResult> {
    if (typeof window === 'undefined' && this.storage.kind !== 'memory') {
      return { ok: true, status: 'no_pending_op', items: [], cartVersion: null };
    }
    if (this.inFlightReconcilePromise) {
      return this.inFlightReconcilePromise;
    }

    const runReconcile = async (): Promise<ReconcileClearResult> => {
      await this.ready();
      const liveOwner = this.syncLiveSessionSeq();
      const liveToken = this.getLiveBrowserAuthToken();
      if (!liveToken || !liveOwner) {
        return { ok: false, status: 'still_unverified', items: this.getCart(), cartVersion: null };
      }

      if (options?.memberId) {
        const requestedOwner = normalizeOwnerId(options.memberId);
        if (requestedOwner && requestedOwner !== liveOwner) {
          return { ok: false, status: 'still_unverified', items: this.getCart(), cartVersion: null };
        }
      }

      const mySessionSeq = this.accountSessionSeq;
      const freshRec = await this.storage.readRecord(true);
      this.cachedRecord = cloneAtomicCartRecord(freshRec);
      const pending = freshRec.pendingClearOpsByOwner[liveOwner] || null;

      if (!pending) {
        const refreshed = await this.refreshFromServer(options);
        const snap = this.getCartSnapshot();
        return {
          ok: true,
          status: 'no_pending_op',
          items: refreshed,
          cartVersion: snap.serverVersion,
        };
      }

      const probe = await this.fetchCartGet(
        liveToken,
        { check_clear_op_id: pending.clearOpId },
        options?.timeoutMs ?? 10000
      );
      if (!probe.ok) {
        return {
          ok: false,
          status: 'still_unverified',
          items: this.getCart(),
          cartVersion: this.getCartSnapshot().serverVersion,
          error: String(probe.data?.message || ''),
        };
      }

      if (this.accountSessionSeq !== mySessionSeq || this.resolveLiveActiveOwnerId() !== liveOwner) {
        return { ok: false, status: 'still_unverified', items: this.getCart(), cartVersion: null };
      }

      const data = probe.data;
      const sanitized = sanitizeCartItemsList(data.items);
      const serverVer: number = data.cart_version;
      const freshFloor = isValidServerVersion(Number(data.cart_version_floor))
        ? Number(data.cart_version_floor)
        : freshRec.versionFloor;
      const freshCaps = data.cart_capabilities
        ? parseServerCapabilities(data.cart_capabilities)
        : freshRec.serverCapabilities;
      const opApplied = data.clear_op_status === 'applied';

      let status: ReconcileClearStatus;
      let shouldRemovePending = true;

      if (opApplied && sanitized.length === 0) {
        status = 'confirmed_op_cleared';
      } else if (!opApplied && sanitized.length === 0) {
        status = 'cart_currently_empty';
      } else if (opApplied && sanitized.length > 0) {
        status = 'cleared_then_changed';
      } else if (!opApplied && serverVer === pending.baseVersion && sanitized.length > 0) {
        status = 'unchanged_at_base_version';
        shouldRemovePending = false;
      } else {
        status = 'cart_changed_review_required';
      }

      const txOut = await this.storage.runTransaction<{ staleSkipped: boolean; applied: boolean }>(true, (current) => {
        if (this.accountSessionSeq !== mySessionSeq || this.resolveLiveActiveOwnerId() !== liveOwner) {
          return { next: current, result: { staleSkipped: false, applied: false }, changed: false };
        }
        const next = cloneAtomicCartRecord(current);
        const snapRes = this.applyAuthoritativeServerSnapshotIfNewer(next, {
          ownerId: liveOwner,
          items: sanitized,
          version: serverVer,
          versionFloor: freshFloor,
          capabilities: freshCaps,
        });
        const effectiveShouldRemove =
          shouldRemovePending ||
          (snapRes.staleSkipped &&
            next.ownerId === liveOwner &&
            next.serverVersion !== null &&
            next.serverVersion !== pending.baseVersion);
        let removedPending = false;
        if (effectiveShouldRemove && next.pendingClearOpsByOwner[liveOwner]?.clearOpId === pending.clearOpId) {
          delete next.pendingClearOpsByOwner[liveOwner];
          removedPending = true;
        }
        const changed = snapRes.applied || removedPending;
        return { next: changed ? next : current, result: snapRes, changed };
      });

      if (txOut.changed) {
        this.applyCommittedRecord(txOut.record, { displayOwnerId: liveOwner, broadcast: true, emit: true });
      } else {
        this.cachedRecord = cloneAtomicCartRecord(txOut.record);
        if (txOut.record.revisionSeq > this.lastAppliedRevisionSeq) {
          this.lastAppliedRevisionSeq = txOut.record.revisionSeq;
        }
        this.emitCartUpdated(projectEffectiveCartItems(this.cachedRecord, liveOwner));
      }

      const committedItems = projectEffectiveCartItems(txOut.record, liveOwner);
      const committedVersion =
        txOut.record.ownerId === liveOwner && txOut.record.serverVersion !== null
          ? txOut.record.serverVersion
          : serverVer;

      if (txOut.result.staleSkipped || committedItems.length !== sanitized.length) {
        if (opApplied && committedItems.length > 0) {
          status = 'cleared_then_changed';
        } else if (!opApplied && committedItems.length > 0 && committedVersion !== pending.baseVersion) {
          status = 'cart_changed_review_required';
        } else if (opApplied && committedItems.length === 0) {
          status = 'confirmed_op_cleared';
        } else if (!opApplied && committedItems.length === 0) {
          status = 'cart_currently_empty';
        }
      }

      if (status === 'unchanged_at_base_version') {
        return {
          ok: true,
          status,
          retryClearOpId: pending.clearOpId,
          retryBaseVersion: pending.baseVersion,
          items: committedItems,
          cartVersion: committedVersion,
        };
      }

      return {
        ok: true,
        status,
        items: committedItems,
        cartVersion: committedVersion,
      };
    };

    const promise = runReconcile().finally(() => {
      if (this.inFlightReconcilePromise === promise) {
        this.inFlightReconcilePromise = null;
      }
    });
    this.inFlightReconcilePromise = promise;
    return promise;
  }

  /**
   * Guest-only local clear. Logged-in callers MUST use `clearCartVerified()`.
   */
  public clearCart(): void {
    const liveToken = this.getLiveBrowserAuthToken();
    if (liveToken) {
      console.warn('[CartService] Unconditioned clearCart() blocked for authenticated user; use clearCartVerified().');
      return;
    }
    this.abortActiveSync();
    void this.storage
      .runTransaction(false, (current) => {
        const next = cloneAtomicCartRecord(current);
        next.ownerId = null;
        next.serverVersion = null;
        next.serverConfirmedItems = [];
        next.guestItems = [];
        return { next, result: true, changed: true };
      })
      .then((out) => {
        this.applyCommittedRecord(out.record, { displayOwnerId: null, broadcast: true, emit: true });
      })
      .catch(() => {});
  }

  public getCartCount(): number {
    return this.getCart().length;
  }

  public getCartTotal(): number {
    return this.getCart().reduce((sum, item) => sum + (Number(item.priceCore) || 0) * (item.quantity || 1), 0);
  }

  public getGroupedBySeller(): StoreCartGroup[] {
    const cart = this.getCart();
    const map = new Map<string, StoreCartGroup>();
    cart.forEach((item) => {
      const sId = item.sellerId || 'seller_universal_mall';
      if (!map.has(sId)) {
        map.set(sId, {
          sellerId: sId,
          sellerName: item.sellerName || 'Universal Mall Official',
          sellerSlug: item.sellerSlug,
          sellerAvatar: item.sellerAvatar,
          items: [],
          subtotal: 0,
        });
      }
      const grp = map.get(sId)!;
      grp.items.push(item);
      grp.subtotal += (Number(item.priceCore) || 0) * (item.quantity || 1);
    });
    return Array.from(map.values());
  }

  public addItem(item: Omit<CartItem, 'addedAt'> | Record<string, any>) {
    return this.addToCart(item);
  }
}

export const cartService = new CartService();
