/**
 * Content Translation Service
 * Manages dynamic content translations in D1 (Products, Categories, Industries, Redemption Guides, News).
 * Principle: 1 canonical base record, with additional locales attached as translations.
 * Missing translation -> automatically falls back to the base record text.
 */

export interface ContentTranslationRecord {
  id?: number | string;
  object_type: 'category' | 'industry' | 'brand' | 'product' | 'instruction' | 'news' | 'event' | string;
  object_id: string;
  field: 'name' | 'description' | 'instructions' | 'title' | 'content' | string;
  language: string;
  content: string;
  reviewer?: string;
  status: 'draft' | 'pending' | 'approved' | string;
  updated_at: string;
}

const STORAGE_KEY = 'pine_content_translations_v1';

// Initial English seed translations for the 5 industries, featured products, and redemption instructions
const INITIAL_CONTENT_TRANSLATIONS: ContentTranslationRecord[] = [
  // 0. Universal Mall Categories
  {
    object_type: 'category',
    object_id: 'all',
    field: 'name',
    language: 'en',
    content: 'All',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-18T12:00:00Z',
  },
  {
    object_type: 'category',
    object_id: 'fashion',
    field: 'name',
    language: 'en',
    content: 'Fashion & Accessories',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-18T12:00:00Z',
  },
  {
    object_type: 'category',
    object_id: 'beauty',
    field: 'name',
    language: 'en',
    content: 'Beauty & Cosmetics',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-18T12:00:00Z',
  },
  {
    object_type: 'category',
    object_id: 'tech',
    field: 'name',
    language: 'en',
    content: 'Digital & Tech Devices',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-18T12:00:00Z',
  },
  {
    object_type: 'category',
    object_id: 'services',
    field: 'name',
    language: 'en',
    content: 'Courses & Digital Services',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-18T12:00:00Z',
  },
  {
    object_type: 'category',
    object_id: 'gaming',
    field: 'name',
    language: 'en',
    content: 'Gaming & Top-up Cards',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-18T12:00:00Z',
  },

  // 1. Industries
  {
    object_type: 'industry',
    object_id: 'gaming',
    field: 'name',
    language: 'en',
    content: 'Gaming & Software Keys',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'gaming',
    field: 'description',
    language: 'en',
    content: 'Giftcodes, game cards, premium accounts, and software license keys with instant 0s delivery.',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'fashion',
    field: 'name',
    language: 'en',
    content: 'Fashion & Streetwear',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'fashion',
    field: 'description',
    language: 'en',
    content: 'High-quality apparel, streetwear, sneakers, and accessories with full size and color options.',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'beauty',
    field: 'name',
    language: 'en',
    content: 'Cosmetics & Skincare',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'beauty',
    field: 'description',
    language: 'en',
    content: 'Authentic serums, lotions, lipsticks, and beauty essentials certified by dermatologists.',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'tech',
    field: 'name',
    language: 'en',
    content: 'Technology & Gadgets',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'tech',
    field: 'description',
    language: 'en',
    content: 'Gaming gear, wireless earbuds, smart accessories, and computer peripherals with official warranty.',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'services',
    field: 'name',
    language: 'en',
    content: 'Digital Services & Courses',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'industry',
    object_id: 'services',
    field: 'description',
    language: 'en',
    content: 'Online masterclasses, productivity subscriptions, cloud hosting, and professional services.',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },

  // 2. Standard English redemption guide (Human-reviewed by admin)
  {
    object_type: 'instruction',
    object_id: 'general_redemption',
    field: 'instructions',
    language: 'en',
    content: '1. Launch the game and complete the tutorial.\n2. Tap your Avatar or Settings icon in the top corner.\n3. Select "Redeem Giftcode" or "CDKey".\n4. Paste the copied code and confirm to receive rewards immediately via in-game mailbox.',
    reviewer: 'Senior QA Specialist',
    status: 'approved',
    updated_at: '2026-11-16T14:00:00Z',
  },

  // 3. Featured Preset Products
  {
    object_type: 'product',
    object_id: 'prod_fash_01',
    field: 'name',
    language: 'en',
    content: 'Heavyweight Unisex Cyberpunk Oversized Hoodie',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'product',
    object_id: 'prod_fash_01',
    field: 'description',
    language: 'en',
    content: 'Premium 100% French Terry cotton (380gsm), thermal insulating, durable screen-printed cyberpunk graphic. Includes free exchange within 7 days.',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'product',
    object_id: 'prod_tech_01',
    field: 'name',
    language: 'en',
    content: 'RGB Pro Wireless Gaming Mouse 26,000 DPI Ultra-Light',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
  {
    object_type: 'product',
    object_id: 'prod_tech_01',
    field: 'description',
    language: 'en',
    content: 'Next-gen optical sensor 26K DPI, sub-1ms wireless latency, 80-hour battery life, 59g ultra-lightweight chassis. 12-month 1-to-1 warranty.',
    reviewer: 'Admin Verified',
    status: 'approved',
    updated_at: '2026-11-16T12:00:00Z',
  },
];

class ContentTranslationService {
  private translations: ContentTranslationRecord[] = [];
  private isLoaded: boolean = false;

  constructor() {
    this.init();
  }

  private init() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            // Ensure newly added default translations (categories, industries) are merged if missing
            const existingKeys = new Set(parsed.map((t: any) => `${t.object_type}:${t.object_id}:${t.field}:${t.language}`));
            const merged = [...parsed];
            for (const initT of INITIAL_CONTENT_TRANSLATIONS) {
              if (!existingKeys.has(`${initT.object_type}:${initT.object_id}:${initT.field}:${initT.language}`)) {
                merged.push(initT);
              }
            }
            this.translations = merged;
            this.isLoaded = true;
            return;
          }
        }
      }
    } catch {}

    // Initialize from seed translations
    this.translations = [...INITIAL_CONTENT_TRANSLATIONS];
    this.saveLocal();
    this.isLoaded = true;
  }

  private saveLocal() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.translations));
        window.dispatchEvent(new CustomEvent('pine_content_translations_updated'));
      }
    } catch {}
  }

  /**
   * Returns all content translation records (for Admin)
   */
  public getAllTranslations(): ContentTranslationRecord[] {
    return [...this.translations];
  }

  /**
   * Primary dynamic content translator:
   * If language === 'vi' -> returns original base text.
   * If language !== 'vi' -> looks up approved translation; falls back to original text if missing.
   */
  public translateField(
    objectType: string,
    objectId: string,
    field: string,
    originalVietnamese: string,
    language: string = 'vi'
  ): string {
    if (language === 'vi' || !language) {
      return originalVietnamese;
    }

    const found = this.translations.find(
      (t) =>
        t.object_type === objectType &&
        t.object_id === objectId &&
        t.field === field &&
        t.language === language &&
        t.status === 'approved'
    );

    if (found && found.content && found.content.trim()) {
      return found.content;
    }

    const initFound = INITIAL_CONTENT_TRANSLATIONS.find(
      (t) =>
        t.object_type === objectType &&
        t.object_id === objectId &&
        t.field === field &&
        t.language === language &&
        t.status === 'approved'
    );
    if (initFound && initFound.content && initFound.content.trim()) {
      return initFound.content;
    }

    // Safe fallback to original text (non-empty, crash-free)
    return originalVietnamese;
  }

  /**
   * Checks whether an object field has an approved translation in the requested language
   */
  public isFieldTranslated(
    objectType: string,
    objectId: string,
    field: string,
    language: string = 'en'
  ): boolean {
    return this.translations.some(
      (t) =>
        t.object_type === objectType &&
        t.object_id === objectId &&
        t.field === field &&
        t.language === language &&
        t.status === 'approved' &&
        t.content.trim().length > 0
    );
  }

  /**
   * Creates or updates a translation record (Admin)
   */
  public async saveTranslation(record: Omit<ContentTranslationRecord, 'updated_at'>): Promise<boolean> {
    const updatedRecord: ContentTranslationRecord = {
      ...record,
      updated_at: new Date().toISOString(),
    };

    const idx = this.translations.findIndex(
      (t) =>
        t.object_type === record.object_type &&
        t.object_id === record.object_id &&
        t.field === record.field &&
        t.language === record.language
    );

    if (idx >= 0) {
      this.translations[idx] = updatedRecord;
    } else {
      this.translations.unshift(updatedRecord);
    }

    this.saveLocal();

    // Sync to Cloudflare D1 (with Admin Auth headers for TRANSLATIONS_MANAGE permission)
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (typeof window !== 'undefined') {
        const token =
          localStorage.getItem('pine_auth_token') ||
          sessionStorage.getItem('pine_auth_token') ||
          '';
        const syncKey =
          sessionStorage.getItem('pine_admin_sync_key') ||
          localStorage.getItem('pine_admin_sync_key') ||
          '';
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (syncKey) headers['X-Sync-Key'] = syncKey;
      }
      const res = await fetch('/api/translations', {
        method: 'POST',
        headers,
        body: JSON.stringify(updatedRecord),
      });
      if (!res.ok) {
        console.warn('[contentTranslationService] D1 saveTranslation failed:', res.status, await res.text().catch(() => ''));
        return false;
      }
    } catch (err) {
      console.warn('[contentTranslationService] D1 saveTranslation error:', err);
      return false;
    }

    return true;
  }

  /**
   * Deletes a translation record (Admin)
   */
  public deleteTranslation(objectType: string, objectId: string, field: string, language: string): boolean {
    this.translations = this.translations.filter(
      (t) =>
        !(
          t.object_type === objectType &&
          t.object_id === objectId &&
          t.field === field &&
          t.language === language
        )
    );
    this.saveLocal();
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (typeof window !== 'undefined') {
        const token =
          localStorage.getItem('pine_auth_token') ||
          sessionStorage.getItem('pine_auth_token') ||
          '';
        const syncKey =
          sessionStorage.getItem('pine_admin_sync_key') ||
          localStorage.getItem('pine_admin_sync_key') ||
          '';
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (syncKey) headers['X-Sync-Key'] = syncKey;
      }
      const qs = new URLSearchParams({
        object_type: objectType,
        object_id: objectId,
        field,
        language,
      });
      fetch(`/api/translations?${qs.toString()}`, { method: 'DELETE', headers })
        .then(async (res) => {
          if (!res.ok) {
            console.warn('[contentTranslationService] D1 deleteTranslation failed:', res.status, await res.text().catch(() => ''));
          }
        })
        .catch((err) => console.warn('[contentTranslationService] D1 deleteTranslation error:', err));
    } catch {}
    return true;
  }
}

export const contentTranslationService = new ContentTranslationService();
