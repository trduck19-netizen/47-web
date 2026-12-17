/**
 * Stable ID-based Category Localization & Deduplication for Storefront (/store & /en/store).
 * Guarantees:
 * - Every known category ID renders cleanly in VI & EN (zero leaked Vietnamese labels on /en/store).
 * - Duplicate "Hàng Số" / "Digital Goods" chips (e.g. id="digital" + id="other") are disambiguated
 *   or merged cleanly so two identical category labels never appear side by side.
 * - Switching language preserves the active stable category ID.
 */

import { translateForLanguage } from '../context/LanguageContext';
import { normalizeAsciiLower } from './asciiNormalize';

export interface RawStoreCategory {
  id: string;
  label: string;
  icon?: string;
  isSystem?: boolean;
}

export interface LocalizedStoreCategoryTab {
  id: string;
  label: string;
  icon: string;
  /** Additional category IDs merged into this tab (e.g. 'other' merged into 'digital' when both mean Digital Goods). */
  mergedIds?: string[];
}

const CANONICAL_CATEGORY_LABELS: Record<string, { vi: string; en: string; defaultIcon: string }> = {
  all: { vi: 'Tất cả gói', en: 'All Packages', defaultIcon: '📦' },
  pack: { vi: 'Gói nạp', en: 'Top-Up Packs', defaultIcon: '📦' },
  monthly: { vi: 'Thẻ tháng / Pass', en: 'Monthly Cards / Pass', defaultIcon: '🎫' },
  gift: { vi: 'Code VIP', en: 'VIP Codes', defaultIcon: '🎁' },
  account: { vi: 'Tài khoản', en: 'Accounts', defaultIcon: '🎮' },
  digital: { vi: 'Hàng số', en: 'Digital Goods', defaultIcon: '⚡' },
  digital_service: { vi: 'Dịch vụ số', en: 'Digital Services', defaultIcon: '🛠️' },
  services: { vi: 'Dịch vụ số', en: 'Digital Services', defaultIcon: '🛠️' },
  entertainment: { vi: 'Giải trí số & Thẻ nạp', en: 'Digital Entertainment & Top-Up', defaultIcon: '🎬' },
  fashion: { vi: 'Thời trang & Phụ kiện', en: 'Fashion & Accessories', defaultIcon: '👕' },
  beauty: { vi: 'Mỹ phẩm & Làm đẹp', en: 'Beauty & Personal Care', defaultIcon: '✨' },
  tech: { vi: 'Thiết bị số & Phụ kiện', en: 'Electronics & Accessories', defaultIcon: '💻' },
  gaming: { vi: 'Game & Giftcode', en: 'Gaming & Giftcodes', defaultIcon: '🕹️' },
  software: { vi: 'Phần mềm & Bản quyền', en: 'Software & Licenses', defaultIcon: '🔑' },
  voucher: { vi: 'Thẻ quà tặng & Voucher', en: 'Gift Cards & Vouchers', defaultIcon: '🎟️' },
  physical: { vi: 'Hàng vật lý', en: 'Physical Goods', defaultIcon: '🚚' },
  other: { vi: 'Danh mục khác', en: 'Other Categories', defaultIcon: '🏷️' },
};

function normalizeKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function inferCanonicalId(cat: RawStoreCategory): string {
  const idNorm = normalizeKey(cat.id);
  if (idNorm && CANONICAL_CATEGORY_LABELS[idNorm]) {
    return idNorm;
  }
  const labelAscii = normalizeAsciiLower(cat.label || '');
  if (labelAscii.includes('goi nap') || labelAscii.includes('top-up')) return 'pack';
  if (labelAscii.includes('the thang') || labelAscii.includes('pass')) return 'monthly';
  if (labelAscii.includes('code vip') || labelAscii.includes('vip code')) return 'gift';
  if (labelAscii.includes('tai khoan') || labelAscii.includes('account')) return 'account';
  if (labelAscii.includes('dich vu so') || labelAscii.includes('digital service')) return 'digital_service';
  if (labelAscii.includes('giai tri so') || labelAscii.includes('entertainment')) return 'entertainment';
  if (labelAscii.includes('thoi trang') || labelAscii.includes('fashion')) return 'fashion';
  if (labelAscii.includes('my pham') || labelAscii.includes('beauty')) return 'beauty';
  if (labelAscii.includes('thiet bi') || labelAscii.includes('cong nghe') || labelAscii.includes('tech')) return 'tech';
  if (labelAscii.includes('phan mem') || labelAscii.includes('software')) return 'software';
  if (labelAscii.includes('hang vat ly') || labelAscii.includes('physical')) return 'physical';
  if (labelAscii.includes('hang so') || labelAscii.includes('digital goods')) return 'digital';
  return idNorm || 'other';
}

function resolveStoreCategoryText(key: string, viFallback: string, enFallback: string, language: string): string {
  const norm = String(language || 'vi').trim().toLowerCase().split(/[-_]/)[0];
  if (norm === 'vi') return viFallback;
  if (norm === 'en') return enFallback;
  return translateForLanguage(norm, `storeCategories.${key}`);
}

export function getLocalizedStoreCategoryLabel(cat: RawStoreCategory, language: string): string {
  const idNorm = normalizeKey(cat.id);
  const labelAscii = normalizeAsciiLower(cat.label || '');

  // Distinguish id="other" explicitly when raw label was previously saved as Digital Goods
  if (idNorm === 'other') {
    if (labelAscii.includes('hang so') || labelAscii.includes('digital')) {
      return resolveStoreCategoryText('otherDigital', 'Hàng số khác', 'Other Digital Goods', language);
    }
    return resolveStoreCategoryText('other', CANONICAL_CATEGORY_LABELS.other.vi, CANONICAL_CATEGORY_LABELS.other.en, language);
  }

  const canonical = inferCanonicalId(cat);
  const entry = CANONICAL_CATEGORY_LABELS[canonical];
  if (entry) {
    return resolveStoreCategoryText(canonical, entry.vi, entry.en, language);
  }
  return cat.label || cat.id;
}

/**
 * Builds deduplicated, cleanly localized Store category filter tabs.
 * When both `id="digital"` and `id="other"` are configured with a Digital Goods label,
 * merges `other` into `digital` so users never see two identical "Digital Goods" tabs
 * and clicking "Digital Goods" matches both `digital` and `other` digital items.
 */
export function buildLocalizedStoreCategoryTabs(
  categories: RawStoreCategory[],
  language: string
): LocalizedStoreCategoryTab[] {
  const tabs: LocalizedStoreCategoryTab[] = [
    {
      id: 'all',
      label: resolveStoreCategoryText('all', CANONICAL_CATEGORY_LABELS.all.vi, CANONICAL_CATEGORY_LABELS.all.en, language),
      icon: CANONICAL_CATEGORY_LABELS.all.defaultIcon,
    },
  ];

  const hasDigital = categories.some((c) => normalizeKey(c.id) === 'digital');
  const otherIsDuplicateDigital =
    hasDigital &&
    categories.some((c) => {
      if (normalizeKey(c.id) !== 'other') return false;
      const lbl = normalizeAsciiLower(c.label || '');
      return lbl === '' || lbl.includes('hang so') || lbl.includes('digital');
    });

  const seenLabels = new Set<string>([tabs[0].label.toLowerCase()]);
  const seenIds = new Set<string>(['all']);

  for (const cat of categories || []) {
    if (!cat || !cat.id) continue;
    const idNorm = normalizeKey(cat.id);
    if (seenIds.has(idNorm)) continue;

    // Fold duplicate "other" ("Hàng Số") into the canonical "digital" tab
    if (idNorm === 'other' && otherIsDuplicateDigital) {
      continue;
    }

    const label = getLocalizedStoreCategoryLabel(cat, language);
    const labelNorm = label.toLowerCase();
    if (seenLabels.has(labelNorm)) {
      continue;
    }

    seenIds.add(idNorm);
    seenLabels.add(labelNorm);

    const canonical = inferCanonicalId(cat);
    const mergedIds =
      idNorm === 'digital' && otherIsDuplicateDigital ? ['digital', 'other'] : undefined;

    tabs.push({
      id: cat.id,
      label,
      icon: cat.icon || CANONICAL_CATEGORY_LABELS[canonical]?.defaultIcon || '🏷️',
      mergedIds,
    });
  }

  return tabs;
}

export function matchesStoreCategoryTab(
  product: {
    package_type?: string | null;
    category?: string | null;
    category_label?: string | null;
    product_type?: string | null;
  },
  selectedTabId: string,
  tabs: LocalizedStoreCategoryTab[]
): boolean {
  const target = normalizeKey(selectedTabId);
  if (!target || target === 'all') return true;

  const activeTab = tabs.find((tab) => normalizeKey(tab.id) === target);
  const candidateIds = new Set<string>([target, ...(activeTab?.mergedIds || []).map(normalizeKey)]);

  const pkgType = normalizeKey(String(product.package_type || ''));
  const cat = normalizeKey(String(product.category || ''));
  const catLabel = String(product.category_label || '').trim().toLowerCase();
  const prodType = normalizeKey(String(product.product_type || ''));

  if (candidateIds.has(pkgType) || candidateIds.has(cat)) {
    return true;
  }
  if (candidateIds.has('digital') && prodType === 'digital' && (cat === 'other' || cat === 'digital' || !cat)) {
    return true;
  }
  if (catLabel && activeTab && catLabel === activeTab.label.toLowerCase()) {
    return true;
  }
  return false;
}
