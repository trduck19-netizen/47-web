/**
 * Voucher Service — Dual-Tier Discount System: Platform & Shop Vouchers (Digital-First)
 * - Tier 1: Platform Vouchers (`vouchers` in D1, digital-first priority)
 * - Tier 2: Shop Vouchers (`seller_vouchers` in D1, Admin-approved — completed in Phase 2)
 *
 * Note: Contains zero static seed vouchers (`INITIAL_VOUCHERS = []`) and no shipping vouchers.
 * All Admin CRUD operations write directly to Cloudflare D1 via `/api/vouchers`.
 */

export type VoucherType = 'platform' | 'shop';
export type DiscountType = 'fixed' | 'percent';
export type VoucherScope = 'all' | 'digital_only' | 'physical_only' | 'category';

export interface VoucherItem {
  id: string;
  code: string;
  title: string;
  description: string;
  voucherType: VoucherType;
  discountType: DiscountType;
  discountValue: number;
  maxDiscount?: number;
  minOrderValue: number; // Minimum order value (always checked against ORIGINAL PRE-DISCOUNT PRICE)
  scopeType: VoucherScope;
  targetCategory?: string;
  totalUsage: number;
  usedCount: number;
  perUserLimit?: number;
  startDate: string;
  endDate: string;
  isActive: boolean;
  badgeText?: string;
  highlightColor?: string;
  // Additional metadata for Shop Vouchers (Phase 2)
  sellerId?: string;
  sellerName?: string;
  sellerSlug?: string;
  sellerAvatar?: string;
  isFeaturedOnMall?: boolean;
  minQty?: number;
  firstShopOrderOnly?: boolean;
  scopeMode?: 'ALL_SHOP' | 'SHOP_CATEGORY' | 'SPECIFIC_PRODUCTS' | string;
  targetShopCategory?: string;
  targetProductIds?: string[];
  adminStatus?: string;
  adminNote?: string;
  isPublic?: boolean;
}

export interface VoucherPolicySettings {
  max_active_per_shop: number;
  max_percent_discount: number;
  allow_platform_shop_stacking: boolean;
}

export interface VoucherStackingResult {
  productTotal: number;
  shippingFee: number;
  platformVoucher: VoucherItem | null;
  shopVoucher: VoucherItem | null;
  platformDiscount: number;
  shopDiscount: number;
  productDiscount: number;
  finalShippingFee: number;
  finalProductTotal: number;
  finalTotal: number;
  totalSavings: number;
}

// Never seed hardcoded sample or shipping vouchers (100% D1-synced)
export const INITIAL_VOUCHERS: VoucherItem[] = [];

function formatCompactMoney(val: number): string {
  return Number(val || 0).toLocaleString('en-US');
}

export function getVoucherAuthHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extraHeaders || {}),
  };
  if (typeof window !== 'undefined') {
    try {
      const token =
        localStorage.getItem('pine_auth_token') ||
        sessionStorage.getItem('pine_auth_token') ||
        localStorage.getItem('wcg_admin_token') ||
        '';
      const syncKey =
        localStorage.getItem('pine_admin_sync_key') ||
        sessionStorage.getItem('pine_admin_sync_key') ||
        '';
      if (token && !headers.Authorization) {
        headers.Authorization = `Bearer ${token}`;
      }
      if (syncKey && !headers['X-Admin-Key']) {
        headers['X-Admin-Key'] = syncKey;
      }
    } catch {}
  }
  return headers;
}

class VoucherService {
  private vouchers: Map<string, VoucherItem> = new Map();
  private shopVouchers: Map<string, VoucherItem> = new Map();
  private policy: VoucherPolicySettings = {
    max_active_per_shop: 10,
    max_percent_discount: 80,
    allow_platform_shop_stacking: true,
  };

  constructor() {
    if (typeof window !== 'undefined') {
      this.fetchVouchersFromApi().catch(() => {});
    }
  }

  private mapPlatformRow(row: any): VoucherItem {
    const codeUpper = String(row.code || '').toUpperCase().trim();
    const dType: DiscountType = String(row.discount_type || 'fixed').toLowerCase() === 'percent' ? 'percent' : 'fixed';
    const dVal = Number(row.discount_value) || 0;
    const minAmt = Number(row.min_order_amount) || 0;
    const scopeRaw = String(row.scope_type || 'digital_only').toLowerCase();
    const scopeType: VoucherScope =
      scopeRaw === 'all' || scopeRaw === 'physical_only' || scopeRaw === 'digital_only' || scopeRaw === 'category'
        ? (scopeRaw as VoucherScope)
        : 'digital_only';

    const defaultTitle =
      dType === 'percent'
        ? `${dVal}% off order`
        : `${formatCompactMoney(dVal)} Core off`;
    const defaultDesc =
      minAmt > 0
        ? `Applies to orders from ${formatCompactMoney(minAmt)} Core (pre-discount subtotal)`
        : 'Applies to all eligible orders on the platform';

    return {
      id: String(row.id),
      code: codeUpper,
      title: String(row.title || '').trim() || defaultTitle,
      description: String(row.description || '').trim() || defaultDesc,
      voucherType: 'platform',
      discountType: dType,
      discountValue: dVal,
      maxDiscount: row.max_discount_amount ? Number(row.max_discount_amount) : undefined,
      minOrderValue: minAmt,
      scopeType,
      targetCategory: row.target_category || undefined,
      totalUsage: Number(row.usage_limit) || 1000,
      usedCount: Number(row.usage_count) || 0,
      perUserLimit: Number(row.per_user_limit) || 1,
      startDate: row.start_date || '',
      endDate: row.end_date || '',
      isActive: row.is_active === 1 || row.is_active === true,
      badgeText: String(row.badge_text || '').trim() || (scopeType === 'digital_only' ? 'Digital Platform' : 'Platform'),
      highlightColor: '#ee4d2d',
    };
  }

  /**
   * Syncs Platform Vouchers in real time from Cloudflare D1 (/api/vouchers).
   */
  public async fetchVouchersFromApi(options?: { activeOnly?: boolean; includeShop?: boolean }): Promise<VoucherItem[]> {
    try {
      const qs = new URLSearchParams();
      if (options?.activeOnly === false) qs.set('active_only', 'false');
      if (options?.includeShop) qs.set('include_shop_vouchers', '1');
      const queryStr = qs.toString() ? `?${qs.toString()}` : '';
      const isAdminList = options?.activeOnly === false;
      const endpoint = isAdminList ? `/api/admin/vouchers${queryStr}` : `/api/vouchers${queryStr}`;
      const res = await fetch(
        endpoint,
        isAdminList ? { headers: getVoucherAuthHeaders() } : undefined
      );
      if (res.ok) {
        const json: any = await res.json();
        if (json && json.success) {
          const rows = Array.isArray(json.platform_vouchers)
            ? json.platform_vouchers
            : Array.isArray(json.data)
              ? json.data
              : [];
          this.vouchers.clear();
          rows.forEach((row: any) => {
            const vt = String(row?.voucher_type || 'platform').toLowerCase();
            if (vt !== 'platform' && vt !== 'discount') return;
            const item = this.mapPlatformRow(row);
            this.vouchers.set(item.id, item);
          });

          if (json.policy && typeof json.policy === 'object') {
            this.policy = {
              max_active_per_shop: Number(json.policy.max_active_per_shop) || 10,
              max_percent_discount: Number(json.policy.max_percent_discount) || 80,
              allow_platform_shop_stacking: Boolean(json.policy.allow_platform_shop_stacking ?? true),
            };
          }

          if (Array.isArray(json.shop_vouchers)) {
            this.shopVouchers.clear();
            json.shop_vouchers.forEach((sv: any) => {
              let targetIds: string[] = [];
              try {
                if (sv.target_product_ids_json) {
                  const parsed = JSON.parse(sv.target_product_ids_json);
                  if (Array.isArray(parsed)) targetIds = parsed.map(String);
                }
              } catch {}
              const sType: DiscountType = String(sv.discount_type || 'FIXED').toUpperCase() === 'PERCENT' ? 'percent' : 'fixed';
              const sItem: VoucherItem = {
                id: String(sv.id),
                code: String(sv.code || '').toUpperCase().trim(),
                title: String(sv.title || sv.code || '').trim(),
                description: String(sv.description || '').trim(),
                voucherType: 'shop',
                discountType: sType,
                discountValue: Number(sv.discount_value) || 0,
                maxDiscount: sv.max_discount_core ? Number(sv.max_discount_core) : undefined,
                minOrderValue: Number(sv.min_order_core) || 0,
                scopeType: 'all',
                totalUsage: Number(sv.usage_limit) || 100,
                usedCount: Number(sv.used_count) || 0,
                perUserLimit: Number(sv.per_user_limit) || 1,
                startDate: sv.starts_at || '',
                endDate: sv.expires_at || '',
                isActive: true,
                badgeText: sv.is_featured_on_mall ? 'Shop Hot' : 'Shop Voucher',
                highlightColor: '#6366f1',
                sellerId: sv.seller_id,
                sellerName: sv.seller_name,
                sellerSlug: sv.seller_slug,
                sellerAvatar: sv.seller_avatar_url || sv.seller_avatar,
                isFeaturedOnMall: Boolean(sv.is_featured_on_mall),
                minQty: Number(sv.min_qty) || 1,
                firstShopOrderOnly: Boolean(sv.first_shop_order_only),
                scopeMode: sv.scope_mode || 'ALL_SHOP',
                targetShopCategory: sv.target_shop_category || undefined,
                targetProductIds: targetIds,
              };
              this.shopVouchers.set(sItem.id, sItem);
            });
          }
          return Array.from(this.vouchers.values());
        }
      }
    } catch (err) {
      console.warn('[VoucherService] fetch /api/vouchers error:', err);
    }
    return Array.from(this.vouchers.values());
  }

  /**
   * Redeems a Platform Voucher usage slot in Cloudflare D1 after order payment succeeds
   */
  public async redeemVoucher(code: string, orderId?: string, discountAmount = 0): Promise<boolean> {
    if (!code || !orderId) return false;
    const cleanCode = code.trim().toUpperCase();
    try {
      const res = await fetch('/api/vouchers/redeem', {
        method: 'POST',
        headers: getVoucherAuthHeaders(),
        body: JSON.stringify({ code: cleanCode, order_id: orderId, discount_amount: discountAmount }),
      });
      if (res.ok) {
        const v = this.getByCode(cleanCode);
        if (v) {
          v.usedCount = (v.usedCount || 0) + 1;
        }
        return true;
      }
    } catch (err) {
      console.warn('[VoucherService] redeem voucher error:', err);
    }
    return false;
  }

  public getAll(): VoucherItem[] {
    return Array.from(this.vouchers.values());
  }

  public getAllShopVouchers(): VoucherItem[] {
    return Array.from(this.shopVouchers.values());
  }

  public getPolicy(): VoucherPolicySettings {
    return this.policy;
  }

  public getById(id: string): VoucherItem | undefined {
    return this.vouchers.get(id) || this.shopVouchers.get(id);
  }

  public getByCode(code: string): VoucherItem | undefined {
    const cleanCode = code.trim().toUpperCase();
    const matchPlatform = Array.from(this.vouchers.values()).find(
      (v) => v.code.toUpperCase() === cleanCode && v.isActive
    );
    if (matchPlatform) return matchPlatform;
    return Array.from(this.shopVouchers.values()).find(
      (v) => v.code.toUpperCase() === cleanCode && v.isActive
    );
  }

  /**
   * Filters and groups vouchers into 2 distinct tiers:
   * - platformVouchers (Tab 1: Platform & Digital Product Vouchers)
   * - shopVouchers (Tab 2: Admin-approved Shop Vouchers)
   */
  public evaluateVouchers(params: {
    productTotal: number;
    isPhysical?: boolean;
    sellerId?: string;
    categoryId?: string;
  }): {
    platformVouchers: { voucher: VoucherItem; eligible: boolean; diffNeeded: number }[];
    shopVouchers: { voucher: VoucherItem; eligible: boolean; diffNeeded: number }[];
  } {
    const { productTotal, isPhysical = false, sellerId } = params;
    const nowMs = Date.now();

    const isWithinSchedule = (v: VoucherItem): boolean => {
      if (v.startDate) {
        const st = Date.parse(v.startDate);
        if (!Number.isNaN(st) && st > nowMs) return false;
      }
      if (v.endDate) {
        const en = Date.parse(v.endDate);
        if (!Number.isNaN(en) && en < nowMs) return false;
      }
      return true;
    };

    const platformList: { voucher: VoucherItem; eligible: boolean; diffNeeded: number }[] = [];
    this.getAll()
      .filter((v) => v.isActive && isWithinSchedule(v))
      .forEach((v) => {
        if (v.scopeType === 'physical_only' && !isPhysical) return;
        if (v.scopeType === 'digital_only' && isPhysical) return;
        const diff = Math.max(0, v.minOrderValue - productTotal);
        const eligible = diff === 0 && v.usedCount < v.totalUsage;
        platformList.push({ voucher: v, eligible, diffNeeded: diff });
      });

    const shopList: { voucher: VoucherItem; eligible: boolean; diffNeeded: number }[] = [];
    this.getAllShopVouchers()
      .filter((v) => v.isActive && isWithinSchedule(v) && (!sellerId || v.sellerId === sellerId))
      .forEach((v) => {
        const diff = Math.max(0, v.minOrderValue - productTotal);
        const eligible = diff === 0 && v.usedCount < v.totalUsage;
        shopList.push({ voucher: v, eligible, diffNeeded: diff });
      });

    const sorter = (
      a: { voucher: VoucherItem; eligible: boolean; diffNeeded: number },
      b: { voucher: VoucherItem; eligible: boolean; diffNeeded: number }
    ) => {
      if (a.eligible && !b.eligible) return -1;
      if (!a.eligible && b.eligible) return 1;
      return b.voucher.discountValue - a.voucher.discountValue;
    };

    platformList.sort(sorter);
    shopList.sort(sorter);

    return { platformVouchers: platformList, shopVouchers: shopList };
  }

  /**
   * Computes dual-tier voucher stacking: 1 Platform Voucher + 1 Shop Voucher (clamped, never negative)
   */
  public calculateStacking(params: {
    productTotal: number;
    shippingFee?: number;
    platformVoucher?: VoucherItem | null;
    shopVoucher?: VoucherItem | null;
    discountVoucher?: VoucherItem | null;
  }): VoucherStackingResult {
    const productTotal = Math.max(0, Number(params.productTotal) || 0);
    const shippingFee = Math.max(0, Number(params.shippingFee) || 0);
    const platformVoucher = params.platformVoucher ?? (params.discountVoucher?.voucherType === 'platform' ? params.discountVoucher : null);
    const shopVoucher = params.shopVoucher ?? (params.discountVoucher?.voucherType === 'shop' ? params.discountVoucher : null);

    const calcAmount = (v: VoucherItem | null, base: number): number => {
      if (!v || base <= 0) return 0;
      if (v.discountType === 'fixed') {
        return Math.min(base, v.discountValue);
      }
      const pct = Math.round((base * v.discountValue) / 100);
      return Math.min(base, v.maxDiscount ? Math.min(pct, v.maxDiscount) : pct);
    };

    const shopDiscount = calcAmount(shopVoucher, productTotal);
    const remainingAfterShop = Math.max(0, productTotal - shopDiscount);
    const platformDiscount = calcAmount(platformVoucher, remainingAfterShop);
    const productDiscount = Math.min(productTotal, shopDiscount + platformDiscount);
    const finalProductTotal = Math.max(0, productTotal - productDiscount);
    const finalTotal = finalProductTotal + shippingFee;

    return {
      productTotal,
      shippingFee,
      platformVoucher,
      shopVoucher,
      platformDiscount,
      shopDiscount,
      productDiscount,
      finalShippingFee: shippingFee,
      finalProductTotal,
      finalTotal,
      totalSavings: productDiscount,
    };
  }

  public recordUsage(code?: string, orderId?: string, discountAmount = 0): void {
    if (!code) return;
    const cleanCode = code.trim().toUpperCase();
    const v = this.getByCode(cleanCode);
    if (v) {
      v.usedCount = Math.min(v.totalUsage, (v.usedCount || 0) + 1);
      if (v.voucherType === 'platform') this.vouchers.set(v.id, v);
    }
    if (orderId) {
      this.redeemVoucher(cleanCode, orderId, discountAmount).catch(() => {});
    }
  }

  /**
   * Admin CRUD for Platform Vouchers persisted directly to Cloudflare D1 (no in-memory-only writes)
   */
  public async savePlatformVoucherToD1(
    item: Partial<VoucherItem> & { code: string; title: string },
    extraHeaders?: Record<string, string>
  ): Promise<{ success: boolean; voucher?: VoucherItem; message?: string }> {
    const payload = {
      code: item.code.trim().toUpperCase(),
      title: item.title.trim(),
      description: (item.description || '').trim(),
      voucher_type: 'platform',
      discount_type: item.discountType || 'fixed',
      discount_value: Math.round(Number(item.discountValue) || 0),
      min_order_amount: Math.round(Number(item.minOrderValue) || 0),
      max_discount_amount: item.maxDiscount ? Math.round(Number(item.maxDiscount)) : null,
      usage_limit: Math.round(Number(item.totalUsage) || 500),
      per_user_limit: Math.max(1, Math.round(Number(item.perUserLimit) || 1)),
      scope_type: item.scopeType || 'digital_only',
      target_category: item.targetCategory || null,
      badge_text: (item.badgeText || '').trim() || null,
      start_date: item.startDate || null,
      end_date: item.endDate || null,
      is_active: item.isActive !== false ? 1 : 0,
    };

    const isUpdate = Boolean(item.id && this.vouchers.has(item.id));
    const url = isUpdate ? `/api/vouchers/${encodeURIComponent(item.id!)}` : '/api/vouchers';
    const res = await fetch(url, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: getVoucherAuthHeaders(extraHeaders),
      body: JSON.stringify(payload),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { success: false, message: json?.message || 'Failed to save voucher to D1.' };
    }
    await this.fetchVouchersFromApi({ activeOnly: false });
    const createdId = json?.data?.id || item.id;
    return {
      success: true,
      voucher: createdId ? this.vouchers.get(createdId) : undefined,
      message: json?.message,
    };
  }

  public async togglePlatformVoucherInD1(
    id: string,
    extraHeaders?: Record<string, string>
  ): Promise<{ success: boolean; isActive: boolean; message?: string }> {
    const item = this.vouchers.get(id);
    if (!item) return { success: false, isActive: false, message: 'Voucher not found.' };
    const nextState = !item.isActive;
    const res = await fetch(`/api/vouchers/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: getVoucherAuthHeaders(extraHeaders),
      body: JSON.stringify({ is_active: nextState ? 1 : 0 }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { success: false, isActive: item.isActive, message: json?.message || 'Failed to update voucher status.' };
    }
    item.isActive = nextState;
    this.vouchers.set(id, item);
    return { success: true, isActive: nextState, message: json?.message };
  }

  public async deletePlatformVoucherInD1(
    id: string,
    extraHeaders?: Record<string, string>
  ): Promise<{ success: boolean; softDeleted?: boolean; message?: string }> {
    const res = await fetch(`/api/vouchers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getVoucherAuthHeaders(extraHeaders),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { success: false, message: json?.message || 'Failed to delete voucher.' };
    }
    await this.fetchVouchersFromApi({ activeOnly: false });
    return { success: true, softDeleted: Boolean(json?.softDeleted), message: json?.message };
  }
}

export const voucherService = new VoucherService();
