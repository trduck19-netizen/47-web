/**
 * Multi-Store Marketplace Shopping Cart Service (Giai đoạn 2 Sàn TMĐT số)
 * Quản lý giỏ hàng đa gian hàng, gom nhóm theo người bán và đồng bộ sự kiện pine_cart_updated.
 * Tích hợp đồng bộ tự động 2 chiều với CSDL D1 (/api/cart/*).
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

export interface ClearCartResult {
  ok: boolean;
  items: CartItem[];
  error?: string;
}

class CartService {
  private readonly STORAGE_KEY = 'pine_marketplace_cart_v1';
  private isSyncing = false;
  private mutationEpoch = 0;
  private activeSyncAbortController: AbortController | null = null;
  private inFlightClearPromise: Promise<ClearCartResult> | null = null;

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

  private getAuthHeader(explicitToken?: string): HeadersInit {
    const token = this.getStoredAuthToken(explicitToken);
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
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

  private saveCart(items: CartItem[]): void {
    if (typeof window === 'undefined') return;
    try {
      const cleaned = Array.isArray(items) ? items.filter((item) => !isDeletedTestCartItem(item)) : [];
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(cleaned));
      window.dispatchEvent(new CustomEvent('pine_cart_updated', { detail: { items: cleaned, count: cleaned.length } }));
    } catch (err) {
      console.error('[CartService save error]', err);
    }
  }

  /**
   * Đồng bộ 2 chiều giỏ hàng với CSDL D1 khi đăng nhập hoặc khởi tạo.
   * Thay thế toàn bộ mục giỏ hàng cục bộ đã bị xóa trên máy chủ và đồng bộ ảnh đại diện mới nhất.
   * Có bảo vệ epoch + AbortController + client_started_at_ms để phản hồi đồng bộ đến trễ
   * không bao giờ ghi đè lại giỏ hàng sau thao tác xóa/cập nhật mới hơn.
   */
  public async syncWithServer(): Promise<CartItem[]> {
    if (typeof window === 'undefined') return this.getCart();
    const token = this.getStoredAuthToken();
    if (!token || this.isSyncing || this.inFlightClearPromise) return this.getCart();

    this.isSyncing = true;
    const myEpoch = this.mutationEpoch;
    const syncStartedAtMs = Date.now();
    const controller = new AbortController();
    this.activeSyncAbortController = controller;
    const timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, 10000);

    try {
      const localItems = this.getCart();
      const res = await fetch('/api/cart/sync', {
        method: 'POST',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
        body: JSON.stringify({ items: localItems, client_started_at_ms: syncStartedAtMs }),
        signal: controller.signal,
      });
      if (myEpoch !== this.mutationEpoch) {
        return this.getCart();
      }
      if (res.ok) {
        const data = await res.json();
        if (myEpoch !== this.mutationEpoch) {
          return this.getCart();
        }
        if (data?.success && Array.isArray(data?.items)) {
          const sanitized = data.items.filter((item: any) => !isDeletedTestCartItem(item));
          this.saveCart(sanitized);
          return sanitized;
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.warn('[CartService syncWithServer error]', err);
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
   * Làm mới giỏ hàng trực tiếp từ GET /api/cart (loại bỏ sản phẩm đã xóa, không cộng dồn số lượng)
   */
  public async refreshFromServer(): Promise<CartItem[]> {
    if (typeof window === 'undefined') return this.getCart();
    const token = this.getStoredAuthToken();
    if (!token || this.isSyncing || this.inFlightClearPromise) return this.getCart();

    this.isSyncing = true;
    const myEpoch = this.mutationEpoch;
    const controller = new AbortController();
    this.activeSyncAbortController = controller;
    const timeoutId = setTimeout(() => {
      try {
        controller.abort();
      } catch {}
    }, 10000);

    try {
      const res = await fetch('/api/cart', {
        method: 'GET',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
        signal: controller.signal,
      });
      if (myEpoch !== this.mutationEpoch) {
        return this.getCart();
      }
      if (res.ok) {
        const data = await res.json();
        if (myEpoch !== this.mutationEpoch) {
          return this.getCart();
        }
        if (data?.success && Array.isArray(data?.items)) {
          const sanitized = data.items.filter((item: any) => !isDeletedTestCartItem(item));
          this.saveCart(sanitized);
          return sanitized;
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
    
    // Kiểm tra trùng sản phẩm hoặc biến thể trong giỏ hàng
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
    const newItem: CartItem = {
      ...item,
      quantity: item.quantity || 1,
      addedAt: new Date().toISOString(),
    };

    cart.push(newItem);
    this.saveCart(cart);

    // Đồng bộ nền với D1 nếu đã đăng nhập
    const token = this.getStoredAuthToken();
    if (token) {
      fetch('/api/cart/items', {
        method: 'POST',
        headers: this.getAuthHeader(token),
        body: JSON.stringify(newItem),
      }).catch(() => {});
    }

    const variantSuffix = item.variantName ? ` (${item.variantName})` : '';
    return {
      success: true,
      message: `Đã thêm "${item.productName}${variantSuffix}" vào giỏ hàng!`,
      count: cart.length,
    };
  }

  public updateQuantity(productId: string, quantity: number, variantId?: string): CartItem[] {
    this.bumpMutationEpoch(false);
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
    this.saveCart(cart);

    // Đồng bộ nền với D1 nếu đã đăng nhập
    const token = this.getStoredAuthToken();
    if (token) {
      fetch(`/api/cart/items/${productId}`, {
        method: 'PUT',
        headers: this.getAuthHeader(token),
        body: JSON.stringify({ quantity, variantId }),
      }).catch(() => {});
    }

    return cart;
  }

  public removeFromCart(productId: string, variantId?: string): CartItem[] {
    this.bumpMutationEpoch(false);
    const cart = this.getCart().filter(
      (i) => !(i.productId === productId && (variantId ? i.variantId === variantId : true))
    );
    this.saveCart(cart);

    // Đồng bộ nền với D1 nếu đã đăng nhập
    const token = this.getStoredAuthToken();
    if (token) {
      const q = variantId ? `?variantId=${encodeURIComponent(variantId)}` : '';
      fetch(`/api/cart/items/${productId}${q}`, {
        method: 'DELETE',
        headers: this.getAuthHeader(token),
      }).catch(() => {});
    }

    return cart;
  }

  public removeStoreFromCart(sellerId: string): CartItem[] {
    this.bumpMutationEpoch(false);
    const cart = this.getCart().filter((i) => i.sellerId !== sellerId);
    this.saveCart(cart);
    return cart;
  }

  /**
   * Xóa sạch giỏ hàng có xác minh máy chủ cho khách đã đăng nhập.
   * - Hủy và vô hiệu hóa mọi lượt syncWithServer/refreshFromServer đang chạy.
   * - Với khách vãng lai: xóa localStorage ngay và phát sự kiện count: 0.
   * - Với khách đã đăng nhập: chờ DELETE /api/cart trả 2xx & success === true mới xóa localStorage;
   *   nếu D1 từ chối hoặc lỗi mạng thì giữ nguyên giỏ hiện tại và trả { ok: false, error }.
   */
  public async clearCartVerified(explicitToken?: string): Promise<ClearCartResult> {
    if (typeof window === 'undefined') {
      return { ok: true, items: [] };
    }
    if (this.inFlightClearPromise) {
      return this.inFlightClearPromise;
    }

    const runClear = async (): Promise<ClearCartResult> => {
      this.bumpMutationEpoch(true);
      const token = this.getStoredAuthToken(explicitToken);

      if (!token) {
        try {
          localStorage.removeItem(this.STORAGE_KEY);
        } catch {}
        window.dispatchEvent(new CustomEvent('pine_cart_updated', { detail: { items: [], count: 0 } }));
        return { ok: true, items: [] };
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => {
        try {
          controller.abort();
        } catch {}
      }, 10000);

      try {
        const res = await fetch('/api/cart', {
          method: 'DELETE',
          headers: this.getAuthHeader(token),
          cache: 'no-store',
          signal: controller.signal,
        });
        const data: any = await res.json().catch(() => null);
        if (res.ok && data?.success === true) {
          this.bumpMutationEpoch(true);
          try {
            localStorage.removeItem(this.STORAGE_KEY);
          } catch {}
          window.dispatchEvent(new CustomEvent('pine_cart_updated', { detail: { items: [], count: 0 } }));
          return { ok: true, items: [] };
        }
        return {
          ok: false,
          items: this.getCart(),
          error: String(data?.message || data?.error || ''),
        };
      } catch (err: any) {
        return {
          ok: false,
          items: this.getCart(),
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

  public clearCart(): void {
    if (typeof window === 'undefined') return;
    this.bumpMutationEpoch(true);
    try {
      localStorage.removeItem(this.STORAGE_KEY);
    } catch {}
    window.dispatchEvent(new CustomEvent('pine_cart_updated', { detail: { items: [], count: 0 } }));

    // Đồng bộ nền với D1 nếu đã đăng nhập
    const token = this.getStoredAuthToken();
    if (token) {
      fetch('/api/cart', {
        method: 'DELETE',
        headers: this.getAuthHeader(token),
        cache: 'no-store',
      }).catch(() => {});
    }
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

    for (const item of cart) {
      const sId = item.sellerId || 'unknown';
      if (!map.has(sId)) {
        map.set(sId, {
          sellerId: sId,
          sellerName: item.sellerName || 'Gian Hàng',
          sellerSlug: item.sellerSlug,
          sellerAvatar: item.sellerAvatar,
          items: [],
          subtotal: 0,
        });
      }
      const group = map.get(sId)!;
      group.items.push(item);
      group.subtotal += (Number(item.priceCore) || 0) * (item.quantity || 1);
    }

    return Array.from(map.values());
  }
}

export const cartService = new CartService();
