/**
 * Client-side Sponsored Slots & Daily Auction API Service + Attribution Helper + WebP Compressor
 */

export type SponsoredZoneId =
  | 'FLASH_SALE_TOP'
  | 'CATEGORY_SEARCH_TOP'
  | 'FEATURED_STORES_STRIP';

export type SponsoredSaleMode = 'FIXED_ONLY' | 'AUCTION_ONLY' | 'HYBRID_BOTH';
export type SponsoredModerationMode = 'AI_AUTO' | 'HYBRID' | 'MANUAL_ONLY';
export type SponsoredAdvertiserType = 'INTERNAL_SHOP' | 'EXTERNAL_PARTNER';

export interface PublicSponsoredSlot {
  campaign_id: string;
  zone_id: SponsoredZoneId;
  target_industry_id: string;
  advertiser_type: SponsoredAdvertiserType;
  daily_rate_core: number;
  product_id: string | null;
  seller_id: string | null;
  seller_slug: string | null;
  seller_name: string | null;
  seller_avatar_url: string | null;
  seller_reputation_score: number | null;
  product_title: string | null;
  product_image_url: string | null;
  product_price: number | null;
  product_original_price: number | null;
  product_type: string | null;
  product_stock: number | null;
  ext_title_vi: string;
  ext_title_en: string;
  ext_desc_vi: string;
  ext_desc_en: string;
  ext_image_url: string;
  ext_target_url: string;
  ext_domain: string;
  starts_at: string | null;
  ends_at: string | null;
}

export interface ActiveSponsoredPayload {
  enabled: boolean;
  zones: Record<SponsoredZoneId, PublicSponsoredSlot[]>;
}

const ATTRIBUTION_KEY = 'wcg_last_sponsored_campaign_v1';
const ATTRIBUTION_LIST_KEY = 'wcg_sponsored_attributions_v2';
const ATTRIBUTION_TTL_MS = 24 * 3600 * 1000;
const sentImpressionsSession = new Set<string>();

export interface StoredSponsoredAttribution {
  campaign_id: string;
  seller_id?: string;
  product_id?: string;
  ts: number;
}

export function recordSponsoredAttribution(
  campaignOrMeta:
    | string
    | {
        campaignId: string;
        sellerId?: string | null;
        productId?: string | null;
        advertiserType?: 'INTERNAL_SHOP' | 'EXTERNAL_PARTNER';
      }
): void {
  try {
    const meta =
      typeof campaignOrMeta === 'string'
        ? { campaignId: campaignOrMeta }
        : campaignOrMeta;
    // External partner sites are never attributed to on-platform marketplace order revenue
    if (meta.advertiserType === 'EXTERNAL_PARTNER') return;
    const campaignId = String(meta.campaignId || '').trim();
    if (!campaignId) return;
    const now = Date.now();
    sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify({ campaignId, ts: now }));

    let list: StoredSponsoredAttribution[] = [];
    try {
      const raw = sessionStorage.getItem(ATTRIBUTION_LIST_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          list = parsed.filter(
            (e) => e && typeof e.campaign_id === 'string' && now - Number(e.ts || 0) <= ATTRIBUTION_TTL_MS
          );
        }
      }
    } catch {}

    const nextEntry: StoredSponsoredAttribution = {
      campaign_id: campaignId,
      ...(meta.sellerId ? { seller_id: String(meta.sellerId) } : {}),
      ...(meta.productId ? { product_id: String(meta.productId) } : {}),
      ts: now,
    };
    const filtered = list.filter(
      (e) =>
        !(
          e.campaign_id === nextEntry.campaign_id &&
          (e.product_id || '') === (nextEntry.product_id || '') &&
          (e.seller_id || '') === (nextEntry.seller_id || '')
        )
    );
    filtered.unshift(nextEntry);
    sessionStorage.setItem(ATTRIBUTION_LIST_KEY, JSON.stringify(filtered.slice(0, 20)));
  } catch {}
}

export function getActiveSponsoredAttribution(): string | null {
  try {
    const raw = sessionStorage.getItem(ATTRIBUTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.campaignId || !parsed?.ts) return null;
    if (Date.now() - Number(parsed.ts) > ATTRIBUTION_TTL_MS) return null;
    return String(parsed.campaignId);
  } catch {
    return null;
  }
}

export function getActiveSponsoredAttributions(): Array<{
  campaign_id: string;
  seller_id?: string;
  product_id?: string;
}> {
  try {
    const now = Date.now();
    const raw = sessionStorage.getItem(ATTRIBUTION_LIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid = parsed
          .filter((e) => e && typeof e.campaign_id === 'string' && now - Number(e.ts || 0) <= ATTRIBUTION_TTL_MS)
          .slice(0, 20)
          .map((e) => ({
            campaign_id: String(e.campaign_id),
            ...(e.seller_id ? { seller_id: String(e.seller_id) } : {}),
            ...(e.product_id ? { product_id: String(e.product_id) } : {}),
          }));
        if (valid.length > 0) return valid;
      }
    }
    const legacy = getActiveSponsoredAttribution();
    return legacy ? [{ campaign_id: legacy }] : [];
  } catch {
    return [];
  }
}

export function getMemberAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof window !== 'undefined') {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      '';
    if (token) headers['Authorization'] = `Bearer ${token}`;
    try {
      const activeSellerId = sessionStorage.getItem('pine_active_seller_id') || '';
      if (activeSellerId.trim()) headers['X-Seller-Id'] = activeSellerId.trim();
    } catch {}
  }
  return headers;
}

export function getAdminSponsoredAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (typeof window !== 'undefined') {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      '';
    const syncKey =
      localStorage.getItem('pine_admin_sync_key') ||
      sessionStorage.getItem('pine_admin_sync_key') ||
      '';
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (syncKey) {
      headers['X-Sync-Key'] = syncKey;
      headers['X-Admin-Key'] = syncKey;
    }
  }
  return headers;
}

export async function fetchActiveSponsoredSlots(params?: {
  zone?: SponsoredZoneId;
  industry?: string;
  q?: string;
}): Promise<ActiveSponsoredPayload> {
  const qs = new URLSearchParams();
  if (params?.zone) qs.set('zone', params.zone);
  if (params?.industry && params.industry !== 'all') qs.set('industry', params.industry);
  if (params?.q) qs.set('q', params.q);
  const query = qs.toString();
  try {
    const res = await fetch(`/api/sponsored/active${query ? `?${query}` : ''}`);
    if (!res.ok) {
      return { enabled: false, zones: { FLASH_SALE_TOP: [], CATEGORY_SEARCH_TOP: [], FEATURED_STORES_STRIP: [] } };
    }
    const data: any = await res.json();
    if (!data?.success) {
      return { enabled: false, zones: { FLASH_SALE_TOP: [], CATEGORY_SEARCH_TOP: [], FEATURED_STORES_STRIP: [] } };
    }
    return {
      enabled: Boolean(data.enabled),
      zones: {
        FLASH_SALE_TOP: Array.isArray(data.zones?.FLASH_SALE_TOP) ? data.zones.FLASH_SALE_TOP : [],
        CATEGORY_SEARCH_TOP: Array.isArray(data.zones?.CATEGORY_SEARCH_TOP) ? data.zones.CATEGORY_SEARCH_TOP : [],
        FEATURED_STORES_STRIP: Array.isArray(data.zones?.FEATURED_STORES_STRIP) ? data.zones.FEATURED_STORES_STRIP : [],
      },
    };
  } catch {
    return { enabled: false, zones: { FLASH_SALE_TOP: [], CATEGORY_SEARCH_TOP: [], FEATURED_STORES_STRIP: [] } };
  }
}

export function trackSponsoredEventClient(
  campaignId: string,
  eventType: 'impression' | 'click',
  meta?: {
    sellerId?: string | null;
    productId?: string | null;
    advertiserType?: 'INTERNAL_SHOP' | 'EXTERNAL_PARTNER';
  }
): void {
  if (!campaignId) return;
  if (eventType === 'impression') {
    if (sentImpressionsSession.has(campaignId)) return;
    sentImpressionsSession.add(campaignId);
  } else {
    recordSponsoredAttribution({
      campaignId,
      sellerId: meta?.sellerId,
      productId: meta?.productId,
      advertiserType: meta?.advertiserType,
    });
  }
  try {
    fetch('/api/sponsored/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ campaign_id: campaignId, event_type: eventType }),
      keepalive: true,
    }).catch(() => {});
  } catch {}
}

/**
 * Compresses any uploaded logo/card image directly in browser to WebP <= 150 KB (Lean Step 3).
 */
export async function compressAdImageToWebp(
  file: File,
  maxWidth = 480,
  maxHeight = 480
): Promise<{ ok: true; dataUrl: string; sizeKb: number } | { ok: false; error: string }> {
  if (!file.type.startsWith('image/')) {
    return { ok: false, error: 'Invalid image file.' };
  }
  if (file.type === 'image/svg+xml') {
    return { ok: false, error: 'SVG is not allowed; please upload WebP, PNG, or JPG.' };
  }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve({ ok: false, error: 'Failed to read image.' });
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve({ ok: false, error: 'Failed to decode image.' });
      img.onload = () => {
        let w = img.naturalWidth || maxWidth;
        let h = img.naturalHeight || maxHeight;
        const ratio = Math.min(maxWidth / w, maxHeight / h, 1);
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ ok: false, error: 'Canvas unavailable.' });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        let quality = 0.86;
        let out = canvas.toDataURL('image/webp', quality);
        if (!out.startsWith('data:image/webp')) {
          out = canvas.toDataURL('image/jpeg', 0.82);
        }
        while (out.length > 200000 && quality > 0.4) {
          quality -= 0.12;
          out = canvas.toDataURL('image/webp', quality);
        }
        const approxKb = Math.round((out.length * 0.75) / 1024);
        if (approxKb > 150) {
          resolve({ ok: false, error: `Compressed image (${approxKb} KB) exceeds 150 KB Lean budget.` });
          return;
        }
        resolve({ ok: true, dataUrl: out, sizeKb: approxKb });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
