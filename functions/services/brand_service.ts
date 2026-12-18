/**
 * Platform Brand Identity Single Source of Truth (SSOT) Service
 *
 * Persists unified brand configuration in D1 `system_settings` under key `wcg_brand_identity_v1`,
 * bi-directionally syncs with `wcg_admin_content_v4` (`website_branding` & `footer_support`),
 * syncs the Official Store name (`seller_universal_mall`) when enabled, and links directly
 * to `CatalogEpoch` for instant (< 500ms) propagation across:
 *   - Storefront (`/`, `/en/`), Seller Portal (`/seller`, `/en/seller`), Admin Portal (`/admin`)
 *   - SSR HTML SEO (`<title>`, `<meta>`, JSON-LD, `window.__WCG_BRAND__` Zero-FOUC)
 *   - Dynamic PWA `/manifest.json`
 *   - OTP / Notification / Unsubscribe emails & Telegram Bot
 *   - AI label (`aiBrandName`) & internal Wallet/Point unit name (`coreUnitName`)
 */

import { getSettingD1, setSettingD1 } from './d1_service';
import { bumpCatalogEpoch, getCatalogEpoch } from './cache_service';

export const BRAND_IDENTITY_SETTING_KEY = 'wcg_brand_identity_v1';

export type BrandThemeAccent = 'orange' | 'blue' | 'red' | 'green' | 'purple';
export type BrandCurrencyMode = 'VND' | 'CORE';
export type BrandMoitStatus = 'NONE' | 'NOTIFIED' | 'REGISTERED';

export interface BrandIdentityConfig {
  brandName: string;
  shortName: string;
  brandBadge: string;
  sellerPortalName: string;
  adminPortalName: string;
  aiBrandName: string;
  coreUnitName: string;
  taglineVi: string;
  taglineEn: string;
  copyrightHolder: string;
  logoUrl: string;
  faviconUrl: string;
  supportHotline: string;
  supportEmail: string;
  telegramUrl: string;
  zaloUrl: string;
  themeAccent: BrandThemeAccent;
  currencyMode: BrandCurrencyMode;
  syncOfficialStoreName: boolean;
  // Business Registration SSOT (exact match across Footer = Policies = Official Filings)
  legalEntityName: string;
  taxCode: string;
  businessLicenseIssuer: string;
  businessLicenseDate: string;
  legalAddress: string;
  legalRepresentative: string;
  // Official Regulatory Compliance Seal Guard (OFF BY DEFAULT — fail-closed until verified HTTPS portal URL & official raster seal are configured)
  moitStatus: BrandMoitStatus;
  moitVerificationUrl: string;
  moitBadgeImageUrl: string;
  updatedAt?: string;
}

export const DEFAULT_BRAND_IDENTITY: BrandIdentityConfig = {
  brandName: 'Pine Universal Mall',
  shortName: 'Pine Mall',
  brandBadge: 'MALL',
  sellerPortalName: 'Pine Seller Center',
  adminPortalName: 'Pine Universal Mall Admin',
  aiBrandName: 'Pine AI',
  coreUnitName: 'Core',
  taglineVi: 'Official Multi-Industry E-Commerce Marketplace',
  taglineEn: 'Official Multi-Industry E-Commerce Marketplace',
  copyrightHolder: 'Pine Universal Mall',
  logoUrl: '/logo.webp',
  faviconUrl: '/logo.webp',
  supportHotline: '0386.767.888',
  supportEmail: '',
  telegramUrl: '',
  zaloUrl: 'https://zalo.me/0386767888',
  themeAccent: 'orange',
  currencyMode: 'VND',
  syncOfficialStoreName: true,
  legalEntityName: '',
  taxCode: '',
  businessLicenseIssuer: '',
  businessLicenseDate: '',
  legalAddress: '',
  legalRepresentative: '',
  moitStatus: 'NONE',
  moitVerificationUrl: '',
  moitBadgeImageUrl: '',
};

const VALID_ACCENTS: BrandThemeAccent[] = ['orange', 'blue', 'red', 'green', 'purple'];
const VALID_MOIT_STATUSES: BrandMoitStatus[] = ['NONE', 'NOTIFIED', 'REGISTERED'];

/**
 * Strict fail-closed HTTPS-only public regulatory verification URL validator.
 * Rejects non-HTTPS schemes, embedded credentials, localhost/.local/.internal domains,
 * IPv4/IPv6 literals, private/link-local hosts, and bare single-label hostnames.
 */
export function isValidMoitVerificationUrl(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const rawHost = parsed.hostname.toLowerCase();
    if (!rawHost || rawHost.endsWith('.') || rawHost.includes('..')) return false;
    // Reject IPv6 literals (bracketed or raw)
    if (rawHost.startsWith('[') || rawHost.endsWith(']') || rawHost.includes(':')) return false;
    // Reject localhost, local, internal, and non-public suffixes
    if (
      rawHost === 'localhost' ||
      rawHost.endsWith('.localhost') ||
      rawHost.endsWith('.local') ||
      rawHost.endsWith('.internal') ||
      rawHost.endsWith('.lan') ||
      rawHost.endsWith('.home.arpa')
    ) {
      return false;
    }
    // Reject bare single-label hostnames without a dot
    if (!rawHost.includes('.')) return false;
    // Reject all IPv4 literals (WHATWG URL normalizes decimal/hex/octal IPs to dotted quad)
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(rawHost)) return false;
    const labels = rawHost.split('.');
    if (
      labels.some(
        (label) =>
          !label ||
          label.length > 63 ||
          !/^[a-z0-9-]+$/.test(label) ||
          label.startsWith('-') ||
          label.endsWith('-')
      )
    ) {
      return false;
    }
    const tld = labels[labels.length - 1];
    if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)) return false;
    return true;
  } catch {
    return false;
  }
}

export function shouldRenderMoitBadge(brand?: Partial<BrandIdentityConfig> | null): boolean {
  if (!brand) return false;
  const approvedStatus = brand.moitStatus === 'NOTIFIED' || brand.moitStatus === 'REGISTERED';
  if (!approvedStatus) return false;
  if (!isValidMoitVerificationUrl(brand.moitVerificationUrl)) return false;
  const img = String(brand.moitBadgeImageUrl || '').trim();
  if (!img || /^javascript:/i.test(img) || /^data:image\/svg\+xml/i.test(img)) return false;
  return img.startsWith('https://') || img.startsWith('http://') || img.startsWith('/') || img.startsWith('data:image/');
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeAssetUrl(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  if (/^(javascript|vbscript):/i.test(trimmed)) return fallback;
  if (
    trimmed.startsWith('/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/')
  ) {
    return trimmed.slice(0, 65000);
  }
  return fallback;
}

function sanitizeLinkUrl(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 300);
  return fallback;
}

function isLegacyTitle(title?: string | null): boolean {
  if (!title) return true;
  const u = title.trim().toUpperCase();
  return (
    !u ||
    u === 'WEB CODE GAME' ||
    u === 'WEB CODE' ||
    u === 'WEB CODE GAME 2026' ||
    u === 'CODEGAME.SHOP' ||
    u === 'CODEGAME' ||
    u === 'CODEGAME MALL' ||
    u === 'SHOP CODE GAME' ||
    u === 'WEBCODEGAME' ||
    u === 'WEBCODEGAME.VN'
  );
}

function normalizeLegacyLogoPath(url?: string | null): string {
  if (typeof url !== 'string') return DEFAULT_BRAND_IDENTITY.logoUrl;
  const trimmed = url.trim();
  if (!trimmed || trimmed === '/logo.png' || trimmed === '/favicon.png') {
    return DEFAULT_BRAND_IDENTITY.logoUrl;
  }
  return trimmed;
}

export function extractPrimaryBrandWord(name: string): string {
  const words = sanitizeText(name, 60).split(/\s+/).filter(Boolean);
  return words[0] || 'Pine';
}

export function deriveShortName(brandName: string): string {
  const words = sanitizeText(brandName, 60).split(/\s+/).filter(Boolean);
  if (words.length === 0) return DEFAULT_BRAND_IDENTITY.shortName;
  if (words.length <= 2) return words.join(' ').slice(0, 24);
  if (words.length >= 3 && words[words.length - 1].toLowerCase() === 'mall') {
    return `${words[0]} Mall`.slice(0, 24);
  }
  return words.slice(0, 2).join(' ').slice(0, 24);
}

/**
 * Normalizes and automatically derives dependent fields when left blank by Admin.
 */
export function normalizeBrandIdentity(
  raw?: Partial<BrandIdentityConfig> | null,
  base: BrandIdentityConfig = DEFAULT_BRAND_IDENTITY
): BrandIdentityConfig {
  const src = raw && typeof raw === 'object' ? raw : {};

  const rawBrandName = sanitizeText(src.brandName, 60);
  const brandName = !isLegacyTitle(rawBrandName)
    ? rawBrandName
    : !isLegacyTitle(base.brandName)
    ? base.brandName
    : DEFAULT_BRAND_IDENTITY.brandName;

  const explicitShort = sanitizeText(src.shortName, 28);
  const shortName = explicitShort || (rawBrandName && rawBrandName !== base.brandName ? deriveShortName(brandName) : base.shortName || deriveShortName(brandName));

  const primaryWord = extractPrimaryBrandWord(shortName || brandName);

  // brandBadge may intentionally be empty (to hide the badge next to the logo)
  const brandBadge =
    src.brandBadge !== undefined
      ? sanitizeText(src.brandBadge, 14)
      : base.brandBadge ?? DEFAULT_BRAND_IDENTITY.brandBadge;

  const explicitSellerPortal = sanitizeText(src.sellerPortalName, 48);
  const sellerPortalName = explicitSellerPortal || `${primaryWord} Seller Center`;

  const explicitAdminPortal = sanitizeText(src.adminPortalName, 56);
  const adminPortalName = explicitAdminPortal || `${brandName} Admin`;

  const explicitAiBrand = sanitizeText(src.aiBrandName, 32);
  const aiBrandName = explicitAiBrand || `${primaryWord} AI`;

  const explicitCoreUnit = sanitizeText(src.coreUnitName, 14);
  const coreUnitName = explicitCoreUnit || base.coreUnitName || DEFAULT_BRAND_IDENTITY.coreUnitName;

  const taglineVi = sanitizeText(src.taglineVi, 140) || base.taglineVi || DEFAULT_BRAND_IDENTITY.taglineVi;
  const taglineEn = sanitizeText(src.taglineEn, 140) || base.taglineEn || DEFAULT_BRAND_IDENTITY.taglineEn;

  const copyrightHolder = sanitizeText(src.copyrightHolder, 80) || brandName;

  const logoUrl = sanitizeAssetUrl(src.logoUrl, base.logoUrl || DEFAULT_BRAND_IDENTITY.logoUrl);
  const faviconUrl = sanitizeAssetUrl(src.faviconUrl, base.faviconUrl || logoUrl || DEFAULT_BRAND_IDENTITY.faviconUrl);

  const supportHotline = sanitizeText(src.supportHotline, 32) || base.supportHotline || DEFAULT_BRAND_IDENTITY.supportHotline;
  const rawEmail = sanitizeText(src.supportEmail, 80) || base.supportEmail || DEFAULT_BRAND_IDENTITY.supportEmail;
  const supportEmail = /webcodegame|codegame\.(shop|store)/i.test(rawEmail) ? '' : rawEmail;
  const rawTelegram = src.telegramUrl !== undefined
    ? sanitizeLinkUrl(src.telegramUrl, base.telegramUrl)
    : (base.telegramUrl || DEFAULT_BRAND_IDENTITY.telegramUrl);
  const telegramUrl = /webcodegame_vn/i.test(rawTelegram) ? '' : rawTelegram;
  const zaloUrl = src.zaloUrl !== undefined
    ? sanitizeLinkUrl(src.zaloUrl, base.zaloUrl)
    : (base.zaloUrl || DEFAULT_BRAND_IDENTITY.zaloUrl);

  const themeAccent: BrandThemeAccent = VALID_ACCENTS.includes(src.themeAccent as BrandThemeAccent)
    ? (src.themeAccent as BrandThemeAccent)
    : (VALID_ACCENTS.includes(base.themeAccent) ? base.themeAccent : 'orange');

  const currencyMode: BrandCurrencyMode =
    src.currencyMode === 'CORE' || src.currencyMode === 'VND'
      ? src.currencyMode
      : (base.currencyMode === 'CORE' ? 'CORE' : 'VND');

  const syncOfficialStoreName =
    src.syncOfficialStoreName !== undefined
      ? Boolean(src.syncOfficialStoreName)
      : (base.syncOfficialStoreName !== false);

  const legalEntityName =
    src.legalEntityName !== undefined
      ? sanitizeText(src.legalEntityName, 180)
      : (base.legalEntityName || '');
  const taxCode =
    src.taxCode !== undefined
      ? sanitizeText(src.taxCode, 40)
      : (base.taxCode || '');
  const businessLicenseIssuer =
    src.businessLicenseIssuer !== undefined
      ? sanitizeText(src.businessLicenseIssuer, 160)
      : (base.businessLicenseIssuer || '');
  const businessLicenseDate =
    src.businessLicenseDate !== undefined
      ? sanitizeText(src.businessLicenseDate, 40)
      : (base.businessLicenseDate || '');
  const legalAddress =
    src.legalAddress !== undefined
      ? sanitizeText(src.legalAddress, 260)
      : (base.legalAddress || '');
  const legalRepresentative =
    src.legalRepresentative !== undefined
      ? sanitizeText(src.legalRepresentative, 120)
      : (base.legalRepresentative || '');

  const rawMoitStatus = src.moitStatus !== undefined ? src.moitStatus : base.moitStatus;
  const moitStatus: BrandMoitStatus = VALID_MOIT_STATUSES.includes(rawMoitStatus as BrandMoitStatus)
    ? (rawMoitStatus as BrandMoitStatus)
    : 'NONE';

  const rawMoitUrl =
    src.moitVerificationUrl !== undefined
      ? String(src.moitVerificationUrl || '').trim().slice(0, 300)
      : (base.moitVerificationUrl || '');
  const moitVerificationUrl = isValidMoitVerificationUrl(rawMoitUrl) ? rawMoitUrl : '';

  const rawMoitImg =
    src.moitBadgeImageUrl !== undefined
      ? sanitizeAssetUrl(src.moitBadgeImageUrl, '')
      : (base.moitBadgeImageUrl || '');
  const moitBadgeImageUrl = /^data:image\/svg\+xml/i.test(rawMoitImg) ? '' : rawMoitImg;

  return {
    brandName,
    shortName,
    brandBadge,
    sellerPortalName,
    adminPortalName,
    aiBrandName,
    coreUnitName,
    taglineVi,
    taglineEn,
    copyrightHolder,
    logoUrl,
    faviconUrl,
    supportHotline,
    supportEmail,
    telegramUrl,
    zaloUrl,
    themeAccent,
    currencyMode,
    syncOfficialStoreName,
    legalEntityName,
    taxCode,
    businessLicenseIssuer,
    businessLicenseDate,
    legalAddress,
    legalRepresentative,
    moitStatus,
    moitVerificationUrl,
    moitBadgeImageUrl,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : base.updatedAt,
  };
}

/**
 * Synchronously derives BrandIdentityConfig from pre-fetched settings map (0 extra D1 queries for /api/sync-lite)
 */
export function extractBrandFromSettingsMap(
  d1Settings: Record<string, any> | null | undefined
): BrandIdentityConfig {
  const map = d1Settings && typeof d1Settings === 'object' ? d1Settings : {};
  const explicitBrand = map[BRAND_IDENTITY_SETTING_KEY];
  if (explicitBrand && typeof explicitBrand === 'object' && !Array.isArray(explicitBrand)) {
    return normalizeBrandIdentity(explicitBrand, DEFAULT_BRAND_IDENTITY);
  }

  // Backward fallback to wcg_admin_content_v4 when wcg_brand_identity_v1 does not exist yet
  const contentItems = Array.isArray(map['wcg_admin_content_v4']) ? map['wcg_admin_content_v4'] : [];
  if (contentItems.length > 0) {
    const brandingItem = contentItems.find((i: any) => i && i.key === 'website_branding');
    const footerItem = contentItems.find((i: any) => i && i.key === 'footer_support');
    const rawTitle = !isLegacyTitle(brandingItem?.title)
      ? String(brandingItem.title).trim()
      : !isLegacyTitle(footerItem?.extraData?.brandTitle)
      ? String(footerItem.extraData.brandTitle).trim()
      : DEFAULT_BRAND_IDENTITY.brandName;

    const legacyLogo = normalizeLegacyLogoPath(brandingItem?.extraData?.logoUrl || footerItem?.extraData?.brandLogo);
    const legacyFavicon = normalizeLegacyLogoPath(brandingItem?.extraData?.avatarUrl || legacyLogo);
    const rawSubtitle = brandingItem?.extraData?.portalSubtitle;
    const normalizedSubtitle = String(rawSubtitle || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const cleanSubtitleVi =
      rawSubtitle && !normalizedSubtitle.includes('cong tra cuu')
        ? String(rawSubtitle).trim()
        : DEFAULT_BRAND_IDENTITY.taglineVi;

    return normalizeBrandIdentity(
      {
        brandName: rawTitle,
        shortName: rawTitle === DEFAULT_BRAND_IDENTITY.brandName ? DEFAULT_BRAND_IDENTITY.shortName : deriveShortName(rawTitle),
        taglineVi: cleanSubtitleVi,
        logoUrl: legacyLogo,
        faviconUrl: legacyFavicon,
        supportHotline: brandingItem?.extraData?.hotline || footerItem?.extraData?.hotline || DEFAULT_BRAND_IDENTITY.supportHotline,
        supportEmail: footerItem?.extraData?.email || DEFAULT_BRAND_IDENTITY.supportEmail,
        telegramUrl: footerItem?.extraData?.telegram || DEFAULT_BRAND_IDENTITY.telegramUrl,
        zaloUrl: footerItem?.extraData?.zalo || DEFAULT_BRAND_IDENTITY.zaloUrl,
        themeAccent: brandingItem?.extraData?.themeAccent || DEFAULT_BRAND_IDENTITY.themeAccent,
        currencyMode: brandingItem?.extraData?.currencyMode || DEFAULT_BRAND_IDENTITY.currencyMode,
      },
      DEFAULT_BRAND_IDENTITY
    );
  }

  return { ...DEFAULT_BRAND_IDENTITY };
}

export function invalidateBrandIdentityCache(): void {
  const gScope = globalThis as any;
  gScope.__wcg_brand_identity_cache = null;
}

/**
 * Reads BrandIdentityConfig from Cloudflare D1 with RAM cache bound to CatalogEpoch
 */
export async function getBrandIdentity(
  db?: D1Database | null,
  options?: { bypassCache?: boolean }
): Promise<BrandIdentityConfig> {
  if (!db) return { ...DEFAULT_BRAND_IDENTITY };

  const gScope = globalThis as any;
  const bypass = Boolean(options?.bypassCache);

  try {
    const epoch = await getCatalogEpoch(db);
    const cached = gScope.__wcg_brand_identity_cache;
    if (!bypass && cached && cached.epoch === epoch && cached.data && Date.now() - cached.loadedAt < 30000) {
      return { ...cached.data };
    }

    const explicit = await getSettingD1<any>(db, BRAND_IDENTITY_SETTING_KEY).catch(() => null);
    let resolved: BrandIdentityConfig;
    if (explicit && typeof explicit === 'object' && !Array.isArray(explicit)) {
      resolved = normalizeBrandIdentity(explicit, DEFAULT_BRAND_IDENTITY);
    } else {
      const legacyContent = await getSettingD1<any[]>(db, 'wcg_admin_content_v4').catch(() => []);
      resolved = extractBrandFromSettingsMap({ wcg_admin_content_v4: legacyContent });
    }

    gScope.__wcg_brand_identity_cache = {
      epoch,
      data: resolved,
      loadedAt: Date.now(),
    };
    return { ...resolved };
  } catch {
    return { ...DEFAULT_BRAND_IDENTITY };
  }
}

/**
 * Saves BrandIdentityConfig to D1 (`wcg_brand_identity_v1`), bi-directionally syncs to
 * `wcg_admin_content_v4` (`website_branding` + `footer_support`), updates Official Store if enabled,
 * and bumps `CatalogEpoch` for immediate platform-wide refresh.
 */
export async function saveBrandIdentity(
  db: D1Database,
  input: Partial<BrandIdentityConfig>
): Promise<{ brand: BrandIdentityConfig; epoch: string }> {
  const current = await getBrandIdentity(db, { bypassCache: true });
  const nowIso = new Date().toISOString();

  const normalized = normalizeBrandIdentity(
    {
      ...input,
      updatedAt: nowIso,
    },
    current
  );

  // 1. Save Single Source of Truth wcg_brand_identity_v1
  await setSettingD1(db, BRAND_IDENTITY_SETTING_KEY, normalized);

  // 2. Bi-directional sync to wcg_admin_content_v4 so ContentCMSModule & legacy readers stay 100% consistent
  try {
    const rawContent = await getSettingD1<any[]>(db, 'wcg_admin_content_v4').catch(() => []);
    const list: any[] = Array.isArray(rawContent) ? [...rawContent] : [];

    const wbIdx = list.findIndex((i) => i && i.key === 'website_branding');
    const prevWb = wbIdx >= 0 ? list[wbIdx] : null;
    const nextWb = {
      ...(prevWb || { id: `cnt_brand_${Date.now()}`, key: 'website_branding', type: 'BRANDING', isActive: true }),
      title: normalized.brandName,
      content: prevWb?.content || 'Configure brand identity, platform name, AI label, and wallet currency unit.',
      isActive: true,
      updatedAt: nowIso,
      extraData: {
        ...(prevWb?.extraData || {}),
        logoUrl: normalized.logoUrl,
        avatarUrl: normalized.faviconUrl,
        portalSubtitle: normalized.taglineVi,
        taglineEn: normalized.taglineEn,
        shortName: normalized.shortName,
        brandBadge: normalized.brandBadge,
        sellerPortalName: normalized.sellerPortalName,
        adminPortalName: normalized.adminPortalName,
        aiBrandName: normalized.aiBrandName,
        coreUnitName: normalized.coreUnitName,
        copyrightHolder: normalized.copyrightHolder,
        hotline: normalized.supportHotline,
        currencyMode: normalized.currencyMode,
        themeAccent: normalized.themeAccent,
      },
    };
    if (wbIdx >= 0) list[wbIdx] = nextWb;
    else list.unshift(nextWb);

    const ftIdx = list.findIndex((i) => i && i.key === 'footer_support');
    const prevFt = ftIdx >= 0 ? list[ftIdx] : null;
    const nextFt = {
      ...(prevFt || { id: `cnt_footer_${Date.now()}`, key: 'footer_support', type: 'FOOTER', isActive: true }),
      title: prevFt?.title || 'Footer & Support',
      content: prevFt?.content || `${normalized.brandName} — ${normalized.taglineVi}.`,
      isActive: true,
      updatedAt: nowIso,
      extraData: {
        ...(prevFt?.extraData || {}),
        brandTitle: normalized.brandName,
        brandLogo: normalized.logoUrl,
        hotline: normalized.supportHotline,
        supportHotline: normalized.supportHotline,
        email: normalized.supportEmail,
        telegram: normalized.telegramUrl,
        zalo: normalized.zaloUrl,
      },
    };
    if (ftIdx >= 0) list[ftIdx] = nextFt;
    else list.push(nextFt);

    await setSettingD1(db, 'wcg_admin_content_v4', list);
  } catch (err: any) {
    console.warn('[BrandService] Mirror to wcg_admin_content_v4 failed:', err?.message || err);
  }

  // 3. Optionally sync Official Store name in sellers table
  if (normalized.syncOfficialStoreName) {
    try {
      await db
        .prepare(
          `UPDATE sellers
           SET name = ?,
               description = ?,
               updated_at = ?
           WHERE id = 'seller_universal_mall' OR slug = 'universal-mall-official'`
        )
        .bind(
          `${normalized.brandName} Official Store`,
          `Official flagship store of ${normalized.brandName} - Multi-tier escrow protection (24h - 168h)`,
          nowIso
        )
        .run();
    } catch {
      // sellers table may not be initialized in minimal unit test environments
    }
  }

  // 4. Clear RAM cache & bump CatalogEpoch immediately
  invalidateBrandIdentityCache();
  const epoch = await bumpCatalogEpoch(db, 'brand_identity_update');

  return { brand: normalized, epoch };
}

/**
 * Builds lightweight public payload embedded into window.__WCG_BRAND__ (0ms Zero-FOUC)
 */
export function serializeBrandForInlineScript(
  brand: BrandIdentityConfig,
  options?: { includeVi?: boolean }
): string {
  const includeVi = options?.includeVi === true;
  const safePayload: Record<string, any> = {
    brandName: brand.brandName,
    shortName: brand.shortName,
    brandBadge: brand.brandBadge,
    sellerPortalName: brand.sellerPortalName,
    adminPortalName: brand.adminPortalName,
    aiBrandName: brand.aiBrandName,
    coreUnitName: brand.coreUnitName,
    ...(includeVi ? { taglineVi: brand.taglineVi } : {}),
    taglineEn: brand.taglineEn,
    copyrightHolder: brand.copyrightHolder,
    logoUrl: brand.logoUrl,
    faviconUrl: brand.faviconUrl,
    supportHotline: brand.supportHotline,
    supportEmail: brand.supportEmail,
    telegramUrl: brand.telegramUrl,
    zaloUrl: brand.zaloUrl,
    themeAccent: brand.themeAccent,
    currencyMode: brand.currencyMode,
    updatedAt: brand.updatedAt || '',
  };
  return JSON.stringify(safePayload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Generates dynamic PWA /manifest.json content from D1 brand configuration (always English-clean for F12/PWA)
 */
export function buildDynamicManifestJson(brand: BrandIdentityConfig): Record<string, any> {
  const icon192 = brand.faviconUrl && !brand.faviconUrl.startsWith('data:') ? brand.faviconUrl : '/logo.webp';
  const iconType = icon192.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/png';
  const enTagline = brand.taglineEn || DEFAULT_BRAND_IDENTITY.taglineEn;
  return {
    id: '/',
    name: `${brand.brandName} - ${enTagline}`,
    short_name: brand.shortName || brand.brandName,
    description: `${brand.brandName} — ${enTagline}.`,
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#0B0D19',
    theme_color: '#0B0D19',
    categories: ['shopping', 'games', 'utilities'],
    icons: [
      { src: '/favicon.png', sizes: '64x64', type: 'image/png', purpose: 'any' },
      { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any maskable' },
      { src: icon192, sizes: '192x192', type: iconType, purpose: 'any maskable' },
      { src: icon192, sizes: '512x512', type: iconType, purpose: 'any maskable' },
    ],
    shortcuts: [
      {
        name: `${brand.shortName} Home`,
        short_name: brand.shortName,
        description: enTagline,
        url: '/',
        icons: [{ src: icon192, sizes: '192x192' }],
      },
      {
        name: 'Multi-Industry Store',
        short_name: 'Store',
        description: `Shopping & Digital Goods at ${brand.brandName}`,
        url: '/store',
        icons: [{ src: icon192, sizes: '192x192' }],
      },
      {
        name: brand.sellerPortalName,
        short_name: 'Seller',
        description: `Manage your shop on ${brand.brandName}`,
        url: '/seller',
        icons: [{ src: icon192, sizes: '192x192' }],
      },
    ],
    prefer_related_applications: false,
  };
}
