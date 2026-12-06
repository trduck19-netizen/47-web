/**
 * Multi-Store Marketplace Shopping Cart Service (Giai đoạn 2 Sàn TMĐT số)
 * Quản lý giỏ hàng đa gian hàng, gom nhóm theo người bán và đồng bộ sự kiện pine_cart_updated.
 *
 * Cơ chế đồng bộ & đối soát theo phiên bản máy chủ (Server-Issued Version + Operation Receipts):
 * - Gắn danh sách món, `serverVersion` và thao tác chờ theo định danh tài khoản ổn định (`member:<id>`),
 *   không phụ thuộc chữ ký token (giữ nguyên khi xoay token cùng tài khoản, cô lập tuyệt đối khi đổi A -> B).
 * - Mọi lệnh `DELETE /api/cart` bắt buộc gửi `expected_version` + `clear_op_id` đồng nhất qua cả
 *   query, header (`X-Cart-Expected-Version`, `X-Idempotency-Key`) và JSON body.
 * - Khi mất phản hồi, timeout, hoặc 5xx không có bằng chứng rollback: giữ `pendingClearOp` bền vững qua
 *   đóng/mở drawer và chỉ đối soát bằng `GET /api/cart?check_clear_op_id=...` (`0` DELETE thừa).
 * - Gộp giỏ khách khi đăng nhập lưu bền `merge_op_id` trước lần gửi đầu tiên để đảm bảo gộp đúng 1 lần.
 */

export interface CartItem {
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

export interface StoreCartGroup {
  sellerId: string;
  sellerName: string;
  sellerSlug?: string;
  sellerAvatar?: string;
  items: CartItem[];
  subtotal: number;
}

const DELETED_TEST_CART_PATTERNS = [
  'cartfix test product',
  'gói test 10 ảnh muse e2e',
  'goi test 10 anh muse e2e',
  '[test] dot2fix product',
  '__test_verify__',
];

export function isDeletedTestCartItem(item: any): boolean {
  if (!item || typeof item !== 'object') return true;
  const name = String(item.productName || item.product_name || item.title || '').trim().toLowerCase();
  const pid = String(item.productId || item.product_id || '').trim().toLowerCase();
  if (!pid) return true;
  if (pid.startsWith('test_verify_') || pid.includes('__test_verify__')) return true;
  return DELETED_TEST_CART_PATTERNS.some((pat) => name.includes(pat));
}

export interface PendingClearOperation {
  ownerId: string;
  clearOpId: string;
  baseVersion: number;
  snapshotItems: CartItem[];
  createdAtMs: number;
}

export interface PendingGuestMergeOperation {
  mergeOpId: string;
  items: CartItem[];
  createdAtMs: number;
}

export interface StoredCartMeta {
  /** `null` = verified guest cart; `'member:<id>'` = specific account; `'legacy_unproven'` = pre-upgrade items without metadata */
  ownerId: string | null;
  serverVersion: number | null;
  pendingClearOpsByOwner: Record<string, PendingClearOperation>;
  pendingGuestMerge: PendingGuestMergeOperation | null;
  unmergedLocalItems?: CartItem[];
}

export interface CartSnapshotWithVersion {
  items: CartItem[];
  serverVersion: number | null;
  ownerId: string | null;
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
  expectedVersion?: number | null;
  clearOpId?: string;
  snapshotItems?: CartItem[];
  timeoutMs?: number;
}

export interface CartAuthContextOptions {
  token?: string;
  memberId?: string;
  timeoutMs?: number;
}

function isValidServerVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 2_147_483_647;
}

function generateOperationId(prefix: 'clear' | 'merge'): string {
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

  // Universal Mall Edge token format: pine_edge_tok_<userId>_<ts>_<rand>_<sig>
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

  // Standard JWT fallback (extract sub / id / userId / memberId)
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
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      const id = String(parsed?.id || parsed?.member_id || '').trim();
      if (id) return id;
    } catch {}
  }
  return null;
}

class CartService {
  private readonly STORAGE_KEY = 'pine_marketplace_cart_v1';
  private readonly META_STORAGE_KEY = 'pine_marketplace_cart_meta_v1';
  private isSyncing = false;
  private mutationEpoch = 0;
  private mutationRequestSeq = 0;
  private activeOwnerIdHint: string | null = null;
  private activeSyncAbortController: AbortController | null = null;
  private inFlightClearPromise: Promise<ClearCartResult> | null = null;
  private inFlightReconcilePromise: Promise<ReconcileClearResult> | null = null;

  private getStoredAuthToken(explicitToken?: string): string {
    if (explicitToken && explicitToken.trim()) return explicitToken.trim();
    if (typeof window === 'undefined') return '';
    try {
      return (
        localStorage.getItem('pine_auth_token') ||
        sessionStorage.getItem('pine_auth_token') ||
        ''
      ).trim();
    } catch {
      return '';
    }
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
   * Resolves a stable account identifier (`member:<id>`) independent of rotated session tokens.
   * Returns `null` when unauthenticated (guest).
   */
  public resolveStableOwnerId(explicitMemberId?: string | null, explicitToken?: string): string | null {
    const cleanExplicitId = String(explicitMemberId || '').trim();
    if (cleanExplicitId) {
      return cleanExplicitId.startsWith('member:') ? cleanExplicitId : `member:${cleanExplicitId}`;
    }
    const token = this.getStoredAuthToken(explicitToken);
    if (!token) return null;

    const fromToken = parseUserIdFromToken(token);
    if (fromToken) return `member:${fromToken}`;

    const fromProfile = readStoredUserProfileId();
    if (fromProfile) return `member:${fromProfile}`;

    if (this.activeOwnerIdHint) return this.activeOwnerIdHint;
    return 'member:authenticated';
  }

  private bumpMutationEpoch(abortActiveSync = false): number {
    this.mutationEpoch += 1;
    if (abortActiveSync && this.activeSyncAbortController) {
      try {
        this.activeSyncAbortController.abort();
      } catch {}
      this.activeSyncAbortController = null;
    }
    return this.mutationEpoch;
  }

  private readMeta(): StoredCartMeta {
    const empty: StoredCartMeta = {
      ownerId: null,
      serverVersion: null,
      pendingClearOpsByOwner: {},
      pendingGuestMerge: null,
      unmergedLocalItems: [],
    };
    if (typeof window === 'undefined') return empty;
    try {
      const raw = localStorage.getItem(this.META_STORAGE_KEY);
      if (!raw) {
        // Legacy localStorage without metadata: if items exist while logged in, treat as unproven legacy (never auto-merge blindly)
        const existingRaw = localStorage.getItem(this.STORAGE_KEY);
        if (existingRaw) {
          const parsedItems = JSON.parse(existingRaw);
          if (Array.isArray(parsedItems) && parsedItems.length > 0 && this.getStoredAuthToken()) {
            return { ...empty, ownerId: 'legacy_unproven' };
          }
        }
        return empty;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return empty;
      const ownerId =
        parsed.ownerId === null
          ? null
          : typeof parsed.ownerId === 'string' && parsed.ownerId.trim()
            ? parsed.ownerId.trim()
            : null;
      const serverVersion = isValidServerVersion(parsed.serverVersion) ? parsed.serverVersion : null;
      const pendingClearOpsByOwner: Record<string, PendingClearOperation> = {};
      if (parsed.pendingClearOpsByOwner && typeof parsed.pendingClearOpsByOwner === 'object') {
        for (const [k, v] of Object.entries<any>(parsed.pendingClearOpsByOwner)) {
          if (
            v &&
            typeof v === 'object' &&
            typeof v.clearOpId === 'string' &&
            v.clearOpId.trim() &&
            isValidServerVersion(v.baseVersion)
          ) {
            pendingClearOpsByOwner[k] = {
              ownerId: typeof v.ownerId === 'string' && v.ownerId.trim() ? v.ownerId.trim() : k,
              clearOpId: v.clearOpId.trim(),
              baseVersion: v.baseVersion,
              snapshotItems: Array.isArray(v.snapshotItems) ? v.snapshotItems : [],
              createdAtMs: Number(v.createdAtMs) || Date.now(),
            };
          }
        }
      }
      let pendingGuestMerge: PendingGuestMergeOperation | null = null;
      if (
        parsed.pendingGuestMerge &&
        typeof parsed.pendingGuestMerge === 'object' &&
        typeof parsed.pendingGuestMerge.mergeOpId === 'string' &&
        parsed.pendingGuestMerge.mergeOpId.trim() &&
        Array.isArray(parsed.pendingGuestMerge.items)
      ) {
        pendingGuestMerge = {
          mergeOpId: parsed.pendingGuestMerge.mergeOpId.trim(),
          items: parsed.pendingGuestMerge.items.filter((item: any) => !isDeletedTestCartItem(item)),
          createdAtMs: Number(parsed.pendingGuestMerge.createdAtMs) || Date.now(),
        };
      }
      const unmergedLocalItems = Array.isArray(parsed.unmergedLocalItems)
        ? parsed.unmergedLocalItems.filter((item: any) => !isDeletedTestCartItem(item))
        : [];

      return {
        ownerId,
        serverVersion,
        pendingClearOpsByOwner,
        pendingGuestMerge,
        unmergedLocalItems,
      };
    } catch {
      return empty;
    }
  }

  private writeMeta(meta: StoredCartMeta): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(this.META_STORAGE_KEY, JSON.stringify(meta));
    } catch (err) {
      console.error('[CartService writeMeta error]', err);
    }
  }

  private emitCartUpdated(items: CartItem[]): void {
    if (typeof window === 'undefined') return;
    const totalQtyCount = items.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0);
    window.dispatchEvent(
      new CustomEvent('pine_cart_updated', {
        detail: { items, count: items.length, totalCount: totalQtyCount },
      })
    );
  }

  /**
   * Atomically persists `items` paired with their exact `ownerId` and `serverVersion`.
   * Never attaches a newer version onto a different/stale item list.
   */
  private saveCartWithMeta(
    items: CartItem[],
    metaPatch: {
      ownerId: string | null;
      serverVersion: number | null;
      unmergedLocalItems?: CartItem[];
      clearPendingGuestMergeOpId?: string;
    }
  ): CartItem[] {
    if (typeof window === 'undefined') return [];
    const cleaned = Array.isArray(items) ? items.filter((item) => !isDeletedTestCartItem(item)) : [];
    const currentMeta = this.readMeta();
    const nextMeta: StoredCartMeta = {
      ...currentMeta,
      ownerId: metaPatch.ownerId,
      serverVersion: metaPatch.serverVersion,
      ...(metaPatch.unmergedLocalItems !== undefined ? { unmergedLocalItems: metaPatch.unmergedLocalItems } : {}),
    };
    if (
      metaPatch.clearPendingGuestMergeOpId &&
      nextMeta.pendingGuestMerge?.mergeOpId === metaPatch.clearPendingGuestMergeOpId
    ) {
      nextMeta.pendingGuestMerge = null;
    }
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(cleaned));
      this.writeMeta(nextMeta);
      this.emitCartUpdated(cleaned);
    } catch (err) {
      console.error('[CartService saveCartWithMeta error]', err);
    }
    return cleaned;
  }

  public getCart(): CartItem[] {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const cleaned = parsed.filter((item) => !isDeletedTestCartItem(item));
      if (cleaned.length !== parsed.length) {
        try {
          localStorage.setItem(this.STORAGE_KEY, JSON.stringify(cleaned));
        } catch {}
      }
      return cleaned;
    } catch {
      return [];
    }
  }

  public getCartSnapshot(explicitMemberId?: string | null, explicitToken?: string): CartSnapshotWithVersion {
    const items = this.getCart();
    const meta = this.readMeta();
    const activeOwner = this.resolveStableOwnerId(explicitMemberId, explicitToken);
    // Only expose serverVersion if the stored items actually belong to the active account
    const versionMatchesOwner = activeOwner !== null && meta.ownerId === activeOwner;
    return {
      items,
      serverVersion: versionMatchesOwner ? meta.serverVersion : null,
      ownerId: meta.ownerId,
      unmergedLocalItems: meta.unmergedLocalItems || [],
    };
  }

  public getPendingClearOperation(
    explicitMemberId?: string | null,
    explicitToken?: string
  ): PendingClearOperation | null {
    const ownerId = this.resolveStableOwnerId(explicitMemberId, explicitToken);
    if (!ownerId) return null;
    const meta = this.readMeta();
    return meta.pendingClearOpsByOwner[ownerId] || null;
  }

  public clearUnmergedLocalItems(): void {
    const meta = this.readMeta();
    if (meta.unmergedLocalItems && meta.unmergedLocalItems.length > 0) {
      this.writeMeta({ ...meta, unmergedLocalItems: [] });
    }
  }

  /**
   * Synchronizes active local cart ownership when user logs in, logs out, or switches accounts (A -> B).
   * - Logout: clears member's active cart view (preserving member-scoped pendingClearOpsByOwner for re-login).
   * - Switch A -> B: immediately clears A's active cart view so B never sees A's items or pending clear op.
   * - Guest -> Login with genuine guest cart: preserves guest items for exactly-once `guest_login` merge.
   */
  public setActiveAccount(memberId: string | null, explicitToken?: string): void {
    const nextOwner = memberId ? (memberId.startsWith('member:') ? memberId : `member:${memberId.trim()}`) : null;
    const prevHint = this.activeOwnerIdHint;
    this.activeOwnerIdHint = nextOwner;

    if (typeof window === 'undefined') return;
    const meta = this.readMeta();

    // Logout: clear active display if it belonged to an authenticated member
    if (!nextOwner) {
      if (meta.ownerId !== null && meta.ownerId !== 'legacy_unproven') {
        this.bumpMutationEpoch(true);
        this.mutationRequestSeq += 1;
        this.saveCartWithMeta([], { ownerId: null, serverVersion: null, unmergedLocalItems: [] });
      }
      return;
    }

    // Switched from a DIFFERENT authenticated account (A -> B): drop A's active items & version immediately
    const ownerChangedFromOtherMember =
      meta.ownerId !== null &&
      meta.ownerId !== 'legacy_unproven' &&
      meta.ownerId !== nextOwner;

    if (ownerChangedFromOtherMember || (prevHint && prevHint !== nextOwner)) {
      this.bumpMutationEpoch(true);
      this.mutationRequestSeq += 1;
      this.saveCartWithMeta([], {
        ownerId: nextOwner,
        serverVersion: null,
        unmergedLocalItems: [],
      });
    } else if (explicitToken && meta.ownerId === nextOwner) {
      // Same account re-authenticated / rotated token: preserve items, serverVersion & pendingClearOpsByOwner[nextOwner]
      return;
    }
  }

  private setPendingClearOp(op: PendingClearOperation): void {
    const meta = this.readMeta();
    this.writeMeta({
      ...meta,
      pendingClearOpsByOwner: {
        ...meta.pendingClearOpsByOwner,
        [op.ownerId]: op,
      },
    });
  }

  private removePendingClearOpIfMatching(ownerId: string, clearOpId: string): void {
    const meta = this.readMeta();
    const existing = meta.pendingClearOpsByOwner[ownerId];
    if (!existing || existing.clearOpId !== clearOpId) return;
    const nextMap = { ...meta.pendingClearOpsByOwner };
    delete nextMap[ownerId];
    this.writeMeta({
      ...meta,
      pendingClearOpsByOwner: nextMap,
    });
  }

  private applyServerMutationResponseIfFresh(
    reqSeq: number,
    reqOwnerId: string,
    data: any,
    explicitMemberId?: string | null,
    explicitToken?: string
  ): void {
    const currentOwnerId = this.resolveStableOwnerId(explicitMemberId, explicitToken);
    if (!currentOwnerId || currentOwnerId !== reqOwnerId) return;
    if (reqSeq !== this.mutationRequestSeq) return;
    if (!data || data.success !== true || !Array.isArray(data.items) || !isValidServerVersion(data.cart_version)) {
      return;
    }
    const meta = this.readMeta();
    if (meta.ownerId === currentOwnerId && meta.serverVersion !== null && data.cart_version < meta.serverVersion) {
      return;
    }
    const serverOwner =
      typeof data.owner_id === 'string' && data.owner_id.trim()
        ? `member:${data.owner_id.trim()}`
        : currentOwnerId;
    if (serverOwner !== currentOwnerId) return;

    this.saveCartWithMeta(data.items, {
      ownerId: currentOwnerId,
      serverVersion: data.cart_version,
    });
  }

  /**
   * Đồng bộ giỏ hàng với máy chủ theo phiên bản máy chủ:
   * - Nếu có giỏ khách thật (`ownerId === null` có món) hoặc `pendingGuestMerge` dang dở:
   *   lưu bền `merge_op_id` TRƯỚC khi gửi để gộp đúng 1 lần qua `merge_intent: 'guest_login'`.
   * - Nếu giỏ cục bộ rỗng hoặc đã thuộc tài khoản hiện hành: gọi `GET /api/cart` thuần đọc
   *   (KHÔNG tăng phiên bản khi chỉ hydrate).
   * - Nếu gặp giỏ cũ thiếu metadata (`legacy_unproven`): gọi `GET /api/cart` để lấy giỏ máy chủ thật
   *   và giữ riêng các món cục bộ khác biệt vào `unmergedLocalItems` (không tự động hồi sinh món đã xóa).
   */
  public async syncWithServer(options?: CartAuthContextOptions): Promise<CartItem[]> {
    if (typeof window === 'undefined') return this.getCart();
    const token = this.getStoredAuthToken(options?.token);
    if (!token || this.isSyncing || this.inFlightClearPromise) return this.getCart();

    const activeOwnerId = this.resolveStableOwnerId(options?.memberId, token);
    if (!activeOwnerId) return this.getCart();
    this.activeOwnerIdHint = activeOwnerId;

    const meta = this.readMeta();
    const localItems = this.getCart();

    // 1. Account mismatch (stored cart belonged to another member A while B is logged in):
    //    never merge A's items into B; discard A's display and hydrate B cleanly via GET.
    if (meta.ownerId !== null && meta.ownerId !== 'legacy_unproven' && meta.ownerId !== activeOwnerId) {
      this.saveCartWithMeta([], { ownerId: activeOwnerId, serverVersion: null, unmergedLocalItems: [] });
      return this.refreshFromServer(options);
    }

    // 2. Unproven pre-upgrade localStorage without metadata: reconcile via read-only GET,
    //    keeping any distinct local items aside in `unmergedLocalItems` without auto-merging into D1.
    if (meta.ownerId === 'legacy_unproven') {
      const legacyItems = [...localItems];
      const serverItems = await this.refreshFromServer(options);
      const serverIds = new Set(serverItems.map((i) => `${i.productId}::${i.variantId || ''}`));
      const distinctLegacy = legacyItems.filter((i) => !serverIds.has(`${i.productId}::${i.variantId || ''}`));
      const nextMeta = this.readMeta();
      this.writeMeta({ ...nextMeta, unmergedLocalItems: distinctLegacy });
      return serverItems;
    }

    // 3. Genuine guest cart first login merge (or resuming an interrupted guest merge after reload/lost response)
    let guestMergeOp = meta.pendingGuestMerge;
    if (!guestMergeOp && meta.ownerId === null && localItems.length > 0) {
      guestMergeOp = {
        mergeOpId: generateOperationId('merge'),
        items: localItems,
        createdAtMs: Date.now(),
      };
      // Persist mergeOpId DURABLY before the very first network send (§3)
      this.writeMeta({
        ...meta,
        pendingGuestMerge: guestMergeOp,
      });
    }

    if (guestMergeOp && guestMergeOp.items.length > 0) {
      return this.executeGuestLoginMerge(guestMergeOp, activeOwnerId, token, options?.timeoutMs ?? 10000);
    }

    // 4. Empty or already-owned cart: read-only hydrate via GET /api/cart (NEVER bumps version!)
    return this.refreshFromServer(options);
  }

  private async executeGuestLoginMerge(
    mergeOp: PendingGuestMergeOperation,
    activeOwnerId: string,
    token: string,
    timeoutMs: number
  ): Promise<CartItem[]> {
    this.isSyncing = true;
    const myEpoch = this.mutationEpoch;
    const controller = new AbortController();
    this.activeSyncAbortController = controller;
    const timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, timeoutMs);

    try {
      const res = await fetch('/api/cart/sync', {
        method: 'POST',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
        body: JSON.stringify({
          items: mergeOp.items,
          merge_intent: 'guest_login',
          merge_op_id: mergeOp.mergeOpId,
        }),
        signal: controller.signal,
      });
      if (myEpoch !== this.mutationEpoch) return this.getCart();
      const currentOwner = this.resolveStableOwnerId(activeOwnerId, token);
      if (currentOwner !== activeOwnerId) return this.getCart();

      if (res.ok) {
        const data: any = await res.json().catch(() => null);
        if (myEpoch !== this.mutationEpoch) return this.getCart();
        if (data?.success === true && Array.isArray(data?.items) && isValidServerVersion(data.cart_version)) {
          const resolvedOwner =
            typeof data.owner_id === 'string' && data.owner_id.trim()
              ? `member:${data.owner_id.trim()}`
              : activeOwnerId;
          return this.saveCartWithMeta(data.items, {
            ownerId: resolvedOwner,
            serverVersion: data.cart_version,
            clearPendingGuestMergeOpId: mergeOp.mergeOpId,
          });
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('[CartService executeGuestLoginMerge error]', err);
      }
      // Keep `pendingGuestMerge` persisted so reload/retry reuses the exact same `mergeOpId`!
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
   * Làm mới giỏ hàng trực tiếp từ `GET /api/cart` (thuần đọc, bảo toàn phiên bản khi giỏ không có mồ côi).
   */
  public async refreshFromServer(options?: CartAuthContextOptions): Promise<CartItem[]> {
    if (typeof window === 'undefined') return this.getCart();
    const token = this.getStoredAuthToken(options?.token);
    if (!token || this.isSyncing || this.inFlightClearPromise) return this.getCart();

    const activeOwnerId = this.resolveStableOwnerId(options?.memberId, token);
    if (!activeOwnerId) return this.getCart();
    this.activeOwnerIdHint = activeOwnerId;

    this.isSyncing = true;
    const myEpoch = this.mutationEpoch;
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
        headers: this.getAuthHeader(token),
        cache: 'no-store',
        signal: controller.signal,
      });
      if (myEpoch !== this.mutationEpoch) return this.getCart();
      const currentOwner = this.resolveStableOwnerId(options?.memberId, token);
      if (currentOwner !== activeOwnerId) return this.getCart();

      if (res.ok) {
        const data: any = await res.json().catch(() => null);
        if (myEpoch !== this.mutationEpoch) return this.getCart();
        if (data?.success === true && Array.isArray(data?.items) && isValidServerVersion(data.cart_version)) {
          const resolvedOwner =
            typeof data.owner_id === 'string' && data.owner_id.trim()
              ? `member:${data.owner_id.trim()}`
              : activeOwnerId;
          return this.saveCartWithMeta(data.items, {
            ownerId: resolvedOwner,
            serverVersion: data.cart_version,
          });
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

  public addToCart(item: Omit<CartItem, 'addedAt'>): { success: boolean; message: string; count: number } {
    const cart = this.getCart();

    const existingIndex = cart.findIndex(
      (i) => i.productId === item.productId && (item.variantId ? i.variantId === item.variantId : true)
    );
    if (existingIndex >= 0) {
      const variantSuffix = item.variantName ? ` (${item.variantName})` : '';
      return {
        success: false,
        message: `Sản phẩm "${item.productName}${variantSuffix}" đã có trong giỏ hàng.`,
        count: cart.length,
      };
    }

    this.bumpMutationEpoch(false);
    const reqSeq = ++this.mutationRequestSeq;
    const token = this.getStoredAuthToken();
    const ownerId = token ? this.resolveStableOwnerId(undefined, token) : null;

    const newItem: CartItem = {
      ...item,
      quantity: item.quantity || 1,
      addedAt: new Date().toISOString(),
    };

    const nextCart = [...cart, newItem];
    // Mark serverVersion = null while optimistic add is in flight so old version is never paired with newer local list
    this.saveCartWithMeta(nextCart, {
      ownerId,
      serverVersion: null,
    });

    if (token && ownerId) {
      fetch('/api/cart/items', {
        method: 'POST',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
        body: JSON.stringify(newItem),
      })
        .then((res) => (res.ok ? res.json().catch(() => null) : null))
        .then((data) => {
          this.applyServerMutationResponseIfFresh(reqSeq, ownerId, data, undefined, token);
        })
        .catch(() => {});
    }

    const variantSuffix = item.variantName ? ` (${item.variantName})` : '';
    return {
      success: true,
      message: `Đã thêm "${item.productName}${variantSuffix}" vào giỏ hàng!`,
      count: nextCart.length,
    };
  }

  public updateQuantity(productId: string, quantity: number, variantId?: string): CartItem[] {
    this.bumpMutationEpoch(false);
    const reqSeq = ++this.mutationRequestSeq;
    const token = this.getStoredAuthToken();
    const ownerId = token ? this.resolveStableOwnerId(undefined, token) : null;

    let cart = this.getCart();
    if (quantity <= 0) {
      cart = cart.filter(
        (i) => !(i.productId === productId && (variantId ? i.variantId === variantId : true))
      );
    } else {
      cart = cart.map((i) => {
        if (i.productId === productId && (variantId ? i.variantId === variantId : true)) {
          return { ...i, quantity };
        }
        return i;
      });
    }

    this.saveCartWithMeta(cart, {
      ownerId,
      serverVersion: null,
    });

    if (token && ownerId) {
      fetch(`/api/cart/items/${encodeURIComponent(productId)}`, {
        method: 'PUT',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
        body: JSON.stringify({ quantity, variantId }),
      })
        .then((res) => (res.ok ? res.json().catch(() => null) : null))
        .then((data) => {
          this.applyServerMutationResponseIfFresh(reqSeq, ownerId, data, undefined, token);
        })
        .catch(() => {});
    }

    return cart;
  }

  public removeFromCart(productId: string, variantId?: string): CartItem[] {
    this.bumpMutationEpoch(false);
    const reqSeq = ++this.mutationRequestSeq;
    const token = this.getStoredAuthToken();
    const ownerId = token ? this.resolveStableOwnerId(undefined, token) : null;

    const cart = this.getCart().filter(
      (i) => !(i.productId === productId && (variantId ? i.variantId === variantId : true))
    );
    this.saveCartWithMeta(cart, {
      ownerId,
      serverVersion: null,
    });

    if (token && ownerId) {
      const q = variantId ? `?variantId=${encodeURIComponent(variantId)}` : '';
      fetch(`/api/cart/items/${encodeURIComponent(productId)}${q}`, {
        method: 'DELETE',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json().catch(() => null) : null))
        .then((data) => {
          this.applyServerMutationResponseIfFresh(reqSeq, ownerId, data, undefined, token);
        })
        .catch(() => {});
    }

    return cart;
  }

  public removeStoreFromCart(sellerId: string): CartItem[] {
    this.bumpMutationEpoch(false);
    const token = this.getStoredAuthToken();
    const ownerId = token ? this.resolveStableOwnerId(undefined, token) : null;
    const cart = this.getCart().filter((i) => i.sellerId !== sellerId);
    this.saveCartWithMeta(cart, { ownerId, serverVersion: null });
    return cart;
  }

  /**
   * Xóa sạch giỏ hàng có điều kiện (`expected_version` + `clear_op_id`) và đối soát an toàn khi mất phản hồi:
   * - Khách vãng lai: xóa `localStorage` ngay và phát `count: 0`.
   * - Đã đăng nhập: bắt buộc có `expectedVersion` (gắn với đúng danh sách món hộp xác nhận đang hiển thị).
   *   Lưu bền `pendingClearOp` theo `ownerId` trước khi gửi `DELETE /api/cart`.
   *   Nếu mất phản hồi, timeout, 2xx thiếu trường xác minh hoặc 5xx không chứng minh rollback:
   *   giữ nguyên `pendingClearOp` và trả `outcome: 'unverified'` để UI buộc đối soát bằng `GET /api/cart`.
   */
  public async clearCartVerified(arg?: string | ClearCartCallOptions): Promise<ClearCartResult> {
    if (typeof window === 'undefined') {
      return { ok: true, outcome: 'cleared', items: [], cartVersion: null };
    }
    if (this.inFlightClearPromise) {
      return this.inFlightClearPromise;
    }

    const opts: ClearCartCallOptions = typeof arg === 'string' ? { token: arg } : (arg || {});

    const runClear = async (): Promise<ClearCartResult> => {
      this.bumpMutationEpoch(true);
      this.mutationRequestSeq += 1;
      const token = this.getStoredAuthToken(opts.token);

      if (!token) {
        this.saveCartWithMeta([], { ownerId: null, serverVersion: null, unmergedLocalItems: [] });
        return { ok: true, outcome: 'cleared', items: [], cartVersion: null };
      }

      const ownerId = this.resolveStableOwnerId(opts.memberId, token);
      if (!ownerId) {
        return {
          ok: false,
          outcome: 'rejected',
          items: this.getCart(),
          cartVersion: null,
          errorCode: 'CART_UNAUTHORIZED',
        };
      }
      this.activeOwnerIdHint = ownerId;

      const snapshot = this.getCartSnapshot(opts.memberId, token);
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

      // Persist pending reconciliation state BEFORE sending network request (§1)
      this.setPendingClearOp({
        ownerId,
        clearOpId,
        baseVersion: effectiveVersion,
        snapshotItems,
        createdAtMs: Date.now(),
      });

      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        try {
          controller.abort();
        } catch {}
      }, opts.timeoutMs ?? 10000);

      try {
        const qs = new URLSearchParams({
          expected_version: String(effectiveVersion),
          clear_op_id: clearOpId,
        });
        const res = await fetch(`/api/cart?${qs.toString()}`, {
          method: 'DELETE',
          headers: this.getAuthHeader(token, {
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

        // If user switched account while DELETE was in flight, do not mutate active display of another account
        const currentOwner = this.resolveStableOwnerId(opts.memberId, token);
        const ownerStillMatches = currentOwner === ownerId;

        // 1. Confirmed 2xx with verifiable cart_version & items
        if (res.ok && data?.success === true && isValidServerVersion(data.cart_version) && Array.isArray(data.items)) {
          this.removePendingClearOpIfMatching(ownerId, clearOpId);
          this.bumpMutationEpoch(true);
          const sanitized = data.items.filter((item: any) => !isDeletedTestCartItem(item));

          if (sanitized.length === 0) {
            if (ownerStillMatches) {
              this.saveCartWithMeta([], { ownerId, serverVersion: data.cart_version, unmergedLocalItems: [] });
            }
            return {
              ok: true,
              outcome: data.outcome === 'already_cleared' ? 'already_cleared' : 'cleared',
              items: [],
              cartVersion: data.cart_version,
              clearOpId,
              baseVersion: effectiveVersion,
              idempotentReplay: Boolean(data.idempotent_replay),
            };
          }

          // Idempotent replay where another tab already added new item(s) after the first clear succeeded!
          if (data.idempotent_replay === true || data.cart_changed_since_clear === true) {
            if (ownerStillMatches) {
              this.saveCartWithMeta(sanitized, { ownerId, serverVersion: data.cart_version });
            }
            return {
              ok: false,
              outcome: 'conflict',
              idempotentReplay: true,
              items: sanitized,
              cartVersion: data.cart_version,
              clearOpId,
              baseVersion: effectiveVersion,
              errorCode: 'CART_CHANGED_SINCE_CLEAR',
              error: String(data.message || ''),
            };
          }

          // Unverifiable non-empty 2xx -> keep pending reconciliation!
          this.setPendingClearOp({
            ownerId,
            clearOpId,
            baseVersion: effectiveVersion,
            snapshotItems,
            createdAtMs: Date.now(),
          });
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
          this.removePendingClearOpIfMatching(ownerId, clearOpId);
          if (isValidServerVersion(data?.cart_version) && Array.isArray(data?.items)) {
            const sanitized = data.items.filter((item: any) => !isDeletedTestCartItem(item));
            if (ownerStillMatches) {
              this.saveCartWithMeta(sanitized, { ownerId, serverVersion: data.cart_version });
            }
            return {
              ok: false,
              outcome: 'conflict',
              items: sanitized,
              cartVersion: data.cart_version,
              clearOpId,
              baseVersion: effectiveVersion,
              errorCode: String(data?.error_code || 'CART_VERSION_CONFLICT'),
              error: String(data?.message || ''),
            };
          }
          // 409 without fresh cart payload -> force GET reconcile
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

        // 3. 428 Precondition Required (stale client contract)
        if (res.status === 428 || data?.error_code === 'CART_CLEAR_PRECONDITION_REQUIRED') {
          this.removePendingClearOpIfMatching(ownerId, clearOpId);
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

        // 4. Confirmed pre-write rejection (4xx client/auth errors OR 5xx with explicit rollback proof)
        const isConfirmedRejection =
          res.status === 400 ||
          res.status === 401 ||
          res.status === 403 ||
          (res.status >= 500 &&
            data &&
            data.success === false &&
            (data.outcome === 'rejected_before_write' || data.rollback_confirmed === true));

        if (isConfirmedRejection) {
          this.removePendingClearOpIfMatching(ownerId, clearOpId);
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

        // 5. Opaque 5xx (no rollback proof) OR broken/unverifiable 2xx -> KEEP pendingClearOp & require GET reconcile!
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
        // Network drop, timeout, abort -> KEEP pendingClearOp & require GET reconcile!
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
   * Đối soát lệnh xóa đang chờ bằng duy nhất `GET /api/cart?check_clear_op_id=...` (`cache: 'no-store'`, `0` DELETE).
   * - Nếu GET vẫn lỗi -> giữ nguyên `pendingClearOp` kể cả khi đóng/mở lại drawer.
   * - Nếu GET xác nhận `clear_op_status === 'applied'` -> xác nhận chính thao tác đó đã chạy (cập nhật 0 hoặc món mới thêm sau).
   * - Nếu GET trả giỏ rỗng nhưng `clear_op_status !== 'applied'` -> thông báo "Giỏ hiện đang trống" (không nhận vơ lệnh cũ).
   * - Nếu GET trả đúng `baseVersion` gốc (`clear_op_status !== 'applied'`) -> giỏ vẫn ở N tại thời điểm đọc;
   *   nếu người dùng chọn thử lại thì tái sử dụng ĐÚNG `clearOpId` và `baseVersion` đó (§1).
   */
  public async reconcilePendingClear(options?: CartAuthContextOptions): Promise<ReconcileClearResult> {
    if (typeof window === 'undefined') {
      return { ok: true, status: 'no_pending_op', items: [], cartVersion: null };
    }
    if (this.inFlightReconcilePromise) {
      return this.inFlightReconcilePromise;
    }

    const runReconcile = async (): Promise<ReconcileClearResult> => {
      const token = this.getStoredAuthToken(options?.token);
      const ownerId = this.resolveStableOwnerId(options?.memberId, token);
      if (!token || !ownerId) {
        return { ok: false, status: 'still_unverified', items: this.getCart(), cartVersion: null };
      }

      const pending = this.getPendingClearOperation(optsMember(options?.memberId, ownerId), token);
      if (!pending) {
        const refreshed = await this.refreshFromServer(options);
        const snap = this.getCartSnapshot(options?.memberId, token);
        return {
          ok: true,
          status: 'no_pending_op',
          items: refreshed,
          cartVersion: snap.serverVersion,
        };
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        try {
          controller.abort();
        } catch {}
      }, options?.timeoutMs ?? 10000);

      try {
        const qs = new URLSearchParams({ check_clear_op_id: pending.clearOpId });
        const res = await fetch(`/api/cart?${qs.toString()}`, {
          method: 'GET',
          headers: this.getAuthHeader(token),
          cache: 'no-store',
          signal: controller.signal,
        });
        const data: any = await res.json().catch(() => null);
        if (!res.ok || !data || data.success !== true || !Array.isArray(data.items) || !isValidServerVersion(data.cart_version)) {
          return {
            ok: false,
            status: 'still_unverified',
            items: this.getCart(),
            cartVersion: this.getCartSnapshot(options?.memberId, token).serverVersion,
            error: String(data?.message || ''),
          };
        }

        const currentOwner = this.resolveStableOwnerId(options?.memberId, token);
        if (currentOwner !== ownerId) {
          return { ok: false, status: 'still_unverified', items: this.getCart(), cartVersion: null };
        }

        const sanitized = data.items.filter((item: any) => !isDeletedTestCartItem(item));
        const serverVer: number = data.cart_version;
        const opApplied = data.clear_op_status === 'applied';

        this.saveCartWithMeta(sanitized, {
          ownerId,
          serverVersion: serverVer,
        });

        if (opApplied && sanitized.length === 0) {
          this.removePendingClearOpIfMatching(ownerId, pending.clearOpId);
          return { ok: true, status: 'confirmed_op_cleared', items: [], cartVersion: serverVer };
        }

        if (!opApplied && sanitized.length === 0) {
          this.removePendingClearOpIfMatching(ownerId, pending.clearOpId);
          return { ok: true, status: 'cart_currently_empty', items: [], cartVersion: serverVer };
        }

        if (opApplied && sanitized.length > 0) {
          this.removePendingClearOpIfMatching(ownerId, pending.clearOpId);
          return { ok: true, status: 'cleared_then_changed', items: sanitized, cartVersion: serverVer };
        }

        if (!opApplied && serverVer === pending.baseVersion && sanitized.length > 0) {
          // Keep exact `clearOpId` & `baseVersion` so conditional retry reuses them safely (§1)
          return {
            ok: true,
            status: 'unchanged_at_base_version',
            retryClearOpId: pending.clearOpId,
            retryBaseVersion: pending.baseVersion,
            items: sanitized,
            cartVersion: serverVer,
          };
        }

        // Cart changed by another session (`serverVer !== pending.baseVersion`) -> clear stale pending op & show new cart
        this.removePendingClearOpIfMatching(ownerId, pending.clearOpId);
        return {
          ok: true,
          status: 'cart_changed_review_required',
          items: sanitized,
          cartVersion: serverVer,
        };
      } catch (err: any) {
        return {
          ok: false,
          status: 'still_unverified',
          items: this.getCart(),
          cartVersion: this.getCartSnapshot(options?.memberId, token).serverVersion,
          error: String(err?.message || ''),
        };
      } finally {
        clearTimeout(timeoutId);
      }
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
   * Guest-only local clear. Logged-in callers MUST use `clearCartVerified()` so no unconditioned DELETE is ever sent (§1).
   */
  public clearCart(): void {
    if (typeof window === 'undefined') return;
    const token = this.getStoredAuthToken();
    if (token) {
      console.warn('[CartService] Unconditioned clearCart() blocked for authenticated user; use clearCartVerified().');
      return;
    }
    this.bumpMutationEpoch(true);
    this.saveCartWithMeta([], { ownerId: null, serverVersion: null, unmergedLocalItems: [] });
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

  public addItem(item: Omit<CartItem, 'addedAt'>) {
    return this.addToCart(item);
  }
}

function optsMember(explicit: string | undefined, resolvedOwnerId: string): string {
  return explicit && explicit.trim() ? explicit.trim() : resolvedOwnerId;
}

export const cartService = new CartService();
