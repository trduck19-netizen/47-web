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
const sentImpressionsSession = new Set<string>();

export function recordSponsoredAttribution(campaignId: string): void {
  try {
    sessionStorage.setItem(
      ATTRIBUTION_KEY,
      JSON.stringify({ campaignId, ts: Date.now() })
    );
  } catch {}
}

export function getActiveSponsoredAttribution(): string | null {
  try {
    const raw = sessionStorage.getItem(ATTRIBUTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.campaignId || !parsed?.ts) return null;
    // 24-hour attribution window
    if (Date.now() - Number(parsed.ts) > 24 * 3600 * 1000) return null;
    return String(parsed.campaignId);
  } catch {
    return null;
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
    if (syncKey) headers['X-Sync-Key'] = syncKey;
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
  eventType: 'impression' | 'click'
): void {
  if (!campaignId) return;
  if (eventType === 'impression') {
    if (sentImpressionsSession.has(campaignId)) return;
    sentImpressionsSession.add(campaignId);
  } else {
    recordSponsoredAttribution(campaignId);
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
