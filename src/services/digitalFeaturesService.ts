/**
 * Client-side Digital Commerce Features Service
 * - Loads authoritative public feature booleans from `GET /api/digital/features` (`Cache-Control: no-store`)
 * - Refreshes on window focus / visibilitychange so admin switches take effect immediately
 * - Provides typed helpers for Offer Compare, Digital Watch, Pick Bundle, Seller Bundles, and Admin Control Center
 */

export type DigitalFeatureKey =
  | 'offer_compare'
  | 'digital_watch'
  | 'pick_bundle'
  | 'renewal_reminder'
  | 'gift_choice'
  | 'group_buy'
  | 'denomination_mix';

export interface PublicDigitalFeaturesState {
  features: Record<DigitalFeatureKey, boolean>;
  supported: Record<DigitalFeatureKey, boolean>;
}

export const DEFAULT_PUBLIC_DIGITAL_FEATURES: PublicDigitalFeaturesState = {
  features: {
    offer_compare: false,
    digital_watch: false,
    pick_bundle: false,
    renewal_reminder: false,
    gift_choice: false,
    group_buy: false,
    denomination_mix: false,
  },
  supported: {
    offer_compare: true,
    digital_watch: true,
    pick_bundle: true,
    renewal_reminder: false,
    gift_choice: false,
    group_buy: false,
    denomination_mix: false,
  },
};

export interface AdminDigitalFeatureItem {
  key: DigitalFeatureKey;
  setting_key: string;
  phase: 1 | 2;
  supported: boolean;
  enabled: boolean;
  effective_enabled: boolean;
  version: number;
  updated_at: string | null;
  updated_by: string | null;
  config: Record<string, unknown>;
  name_vi: string;
  name_en: string;
  desc_vi: string;
  desc_en: string;
  when_off_vi: string;
  when_off_en: string;
}

export interface ComparedOfferRow {
  offer_id: string;
  catalog_item_id: string;
  seller_id: string;
  seller_name: string;
  seller_slug: string;
  seller_verified: boolean;
  seller_trust_score: number;
  seller_risk_level: string;
  product_id: string;
  product_title: string;
  product_image: string;
  variant_key: string;
  price_core: number;
  currency_code: 'CORE';
  price_basis: 'LISTED_SHOP_PRICE';
  available_stock: number;
  stock_status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  delivery_mode: string;
  warranty_hours: number;
  duration_days: number | null;
  region: string;
  platform: string;
  edition: string;
  is_reseller_mirror: boolean;
  source_inventory_key: string | null;
}

function getMemberAuthHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return { 'Content-Type': 'application/json' };
  const token =
    localStorage.getItem('pine_auth_token') ||
    sessionStorage.getItem('pine_auth_token') ||
    localStorage.getItem('wcg_member_token') ||
    localStorage.getItem('memberToken') ||
    '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function getAdminAuthHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return { 'Content-Type': 'application/json' };
  const adminToken =
    localStorage.getItem('pine_auth_token') ||
    sessionStorage.getItem('pine_auth_token') ||
    localStorage.getItem('admin_token') ||
    localStorage.getItem('wcg_admin_token') ||
    '';
  const syncKey =
    localStorage.getItem('pine_admin_sync_key') ||
    sessionStorage.getItem('pine_admin_sync_key') ||
    localStorage.getItem('wcg_admin_api_key') ||
    '';
  return {
    'Content-Type': 'application/json',
    ...(adminToken ? { Authorization: `Bearer ${adminToken}` } : {}),
    ...(syncKey ? { 'X-Sync-Key': syncKey, 'X-Admin-Key': syncKey } : {}),
  };
}

export async function fetchPublicDigitalFeatures(): Promise<PublicDigitalFeaturesState> {
  try {
    const res = await fetch('/api/digital/features', { cache: 'no-store' });
    if (!res.ok) return DEFAULT_PUBLIC_DIGITAL_FEATURES;
    const data = await res.json();
    if (!data?.success || !data?.features) return DEFAULT_PUBLIC_DIGITAL_FEATURES;
    return {
      features: { ...DEFAULT_PUBLIC_DIGITAL_FEATURES.features, ...data.features },
      supported: { ...DEFAULT_PUBLIC_DIGITAL_FEATURES.supported, ...(data.supported || {}) },
    };
  } catch {
    return DEFAULT_PUBLIC_DIGITAL_FEATURES;
  }
}

export async function fetchCatalogOffers(
  productIdOrCatalogId: string,
  opts: { variantKey?: string } = {}
): Promise<{
  ok: boolean;
  code?: string;
  catalog_item?: any;
  offers: ComparedOfferRow[];
  total_unique_stock: number;
  comparison_ready: boolean;
}> {
  const qs = opts.variantKey ? `?variant_key=${encodeURIComponent(opts.variantKey)}` : '';
  const res = await fetch(`/api/digital/catalog/${encodeURIComponent(productIdOrCatalogId)}/offers${qs}`, {
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    return { ok: false, code: data?.code, offers: [], total_unique_stock: 0, comparison_ready: false };
  }
  return {
    ok: true,
    catalog_item: data.catalog_item || null,
    offers: Array.isArray(data.offers) ? data.offers : [],
    total_unique_stock: Number(data.total_unique_stock || 0),
    comparison_ready: Boolean(data.comparison_ready),
  };
}

export async function fetchMyWatchList(): Promise<{ ok: boolean; rules: any[]; notifications: any[]; unread_count: number }> {
  const res = await fetch('/api/digital/watch', { headers: getMemberAuthHeaders(), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) return { ok: false, rules: [], notifications: [], unread_count: 0 };
  return {
    ok: true,
    rules: Array.isArray(data.rules) ? data.rules : [],
    notifications: Array.isArray(data.notifications) ? data.notifications : [],
    unread_count: Number(data.unread_count || 0),
  };
}

export async function createDigitalWatchRule(payload: {
  product_id: string;
  seller_id?: string;
  variant_key?: string;
  condition_type: 'RESTOCK' | 'PRICE_DROP' | 'BOTH';
  target_price_core?: number | null;
  notify_in_app?: boolean;
}): Promise<{ ok: boolean; status: number; code?: string; error?: string; rule?: any }> {
  const res = await fetch('/api/digital/watch', {
    method: 'POST',
    headers: getMemberAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), status: res.status, code: data?.code, error: data?.error, rule: data?.rule };
}

export async function updateDigitalWatchRule(
  ruleId: string,
  patch: Record<string, unknown>
): Promise<{ ok: boolean; code?: string; error?: string; rule?: any }> {
  const res = await fetch(`/api/digital/watch/${encodeURIComponent(ruleId)}`, {
    method: 'PATCH',
    headers: getMemberAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), code: data?.code, error: data?.error, rule: data?.rule };
}

export async function deleteDigitalWatchRule(ruleId: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/digital/watch/${encodeURIComponent(ruleId)}`, {
    method: 'DELETE',
    headers: getMemberAuthHeaders(),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), error: data?.error };
}

export async function markDigitalWatchNotificationRead(notifId: string): Promise<void> {
  await fetch(`/api/digital/watch/notifications/${encodeURIComponent(notifId)}/read`, {
    method: 'POST',
    headers: getMemberAuthHeaders(),
  }).catch(() => {});
}

export async function fetchPublicDigitalBundles(sellerId?: string): Promise<{ ok: boolean; code?: string; bundles: any[] }> {
  const qs = sellerId ? `?seller_id=${encodeURIComponent(sellerId)}` : '';
  const res = await fetch(`/api/digital/bundles${qs}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) return { ok: false, code: data?.code, bundles: [] };
  return { ok: true, bundles: Array.isArray(data.bundles) ? data.bundles : [] };
}

export async function requestDigitalBundleQuote(
  campaignId: string,
  selections: Array<{ product_id: string; variant_key?: string; quantity: number }>
): Promise<{ ok: boolean; status: number; code?: string; error?: string; error_en?: string; quote?: any }> {
  const res = await fetch(`/api/digital/bundles/${encodeURIComponent(campaignId)}/quotes`, {
    method: 'POST',
    headers: getMemberAuthHeaders(),
    body: JSON.stringify({ selections }),
  });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(res.ok && data?.success),
    status: res.status,
    code: data?.code,
    error: data?.error,
    error_en: data?.error_en,
    quote: data?.quote,
  };
}

export async function createOrderFromBundleQuote(
  bundleQuoteId: string,
  paymentPreference: 'CORE' | 'QR' | '' = 'CORE'
): Promise<{ ok: boolean; status: number; code?: string; error?: string; error_en?: string; data?: any }> {
  const res = await fetch('/api/seller-orders/multi', {
    method: 'POST',
    headers: getMemberAuthHeaders(),
    body: JSON.stringify({ bundle_quote_id: bundleQuoteId, payment_preference: paymentPreference }),
  });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(res.ok && data?.success),
    status: res.status,
    code: data?.code,
    error: data?.error,
    error_en: data?.error_en,
    data,
  };
}

// Seller APIs
export async function fetchSellerDigitalBundles(): Promise<{ ok: boolean; bundles: any[] }> {
  const res = await fetch('/api/seller/digital-bundles', { headers: getMemberAuthHeaders(), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), bundles: Array.isArray(data.bundles) ? data.bundles : [] };
}

export async function createSellerDigitalBundleApi(payload: Record<string, unknown>): Promise<{ ok: boolean; code?: string; error?: string; campaign?: any }> {
  const res = await fetch('/api/seller/digital-bundles', {
    method: 'POST',
    headers: getMemberAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), code: data?.code, error: data?.error, campaign: data?.campaign };
}

export async function updateSellerDigitalBundleApi(
  campaignId: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; code?: string; error?: string; campaign?: any }> {
  const res = await fetch(`/api/seller/digital-bundles/${encodeURIComponent(campaignId)}`, {
    method: 'PATCH',
    headers: getMemberAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), code: data?.code, error: data?.error, campaign: data?.campaign };
}

export async function fetchSellerDigitalWatchSummary(): Promise<{ ok: boolean; summary: any[] }> {
  const res = await fetch('/api/seller/digital-watch-summary', { headers: getMemberAuthHeaders(), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), summary: Array.isArray(data.summary) ? data.summary : [] };
}

// Admin APIs
export async function fetchAdminDigitalFeatures(): Promise<{ ok: boolean; status: number; features: AdminDigitalFeatureItem[]; summary?: any; error?: string }> {
  const res = await fetch('/api/admin/digital-features', { headers: getAdminAuthHeaders(), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(res.ok && data?.success),
    status: res.status,
    features: Array.isArray(data.features) ? data.features : [],
    summary: data.summary,
    error: data?.error,
  };
}

export async function patchAdminDigitalFeature(
  key: DigitalFeatureKey,
  payload: { enabled: boolean; expectedVersion: number; config?: Record<string, unknown> }
): Promise<{ ok: boolean; status: number; code?: string; error?: string; feature?: AdminDigitalFeatureItem; latest?: AdminDigitalFeatureItem }> {
  const res = await fetch(`/api/admin/digital-features/${encodeURIComponent(key)}`, {
    method: 'PATCH',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return {
    ok: Boolean(res.ok && data?.success),
    status: res.status,
    code: data?.code,
    error: data?.error,
    feature: data?.feature,
    latest: data?.latest,
  };
}

export async function fetchAdminDigitalCatalogItems(): Promise<{ ok: boolean; items: any[] }> {
  const res = await fetch('/api/admin/digital-features/catalog-items', { headers: getAdminAuthHeaders(), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), items: Array.isArray(data.items) ? data.items : [] };
}

export async function saveAdminDigitalCatalogItem(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string; item?: any }> {
  const res = await fetch('/api/admin/digital-features/catalog-items', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), error: data?.error, item: data?.item };
}

export async function fetchAdminDigitalOfferLinks(): Promise<{ ok: boolean; links: any[] }> {
  const res = await fetch('/api/admin/digital-features/offer-links', { headers: getAdminAuthHeaders(), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), links: Array.isArray(data.links) ? data.links : [] };
}

export async function saveAdminDigitalOfferLink(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string; link?: any }> {
  const res = await fetch('/api/admin/digital-features/offer-links', {
    method: 'POST',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), error: data?.error, link: data?.link };
}

export async function moderateAdminDigitalOfferLink(
  linkId: string,
  approvalStatus: 'APPROVED' | 'REJECTED' | 'PENDING',
  notes = ''
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`/api/admin/digital-features/offer-links/${encodeURIComponent(linkId)}`, {
    method: 'PATCH',
    headers: getAdminAuthHeaders(),
    body: JSON.stringify({ approval_status: approvalStatus, notes }),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), error: data?.error };
}

export async function fetchAdminDigitalAuditLogs(): Promise<{ ok: boolean; logs: any[] }> {
  const res = await fetch('/api/admin/digital-features/audit?limit=40', { headers: getAdminAuthHeaders(), cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { ok: Boolean(res.ok && data?.success), logs: Array.isArray(data.logs) ? data.logs : [] };
}
