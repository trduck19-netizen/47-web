/**
 * Frontend Brand Identity Runtime Store (Zero-Dependency Synchronous SSOT)
 *
 * Shared across:
 *  - BrandContext (React state & cross-tab reactivity)
 *  - LanguageContext (auto-interpolation {brandName}, {shortName}, {sellerPortalName}, {adminPortalName}, {aiBrandName}, {coreUnit})
 *  - textUtils.formatCore() (dynamically updates Wallet unit suffix across all call sites)
 *  - dataService & adminDataService (backward sync with wcg_admin_content_v4)
 */

import { normalizeAsciiLower } from './asciiNormalize';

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
  // Business Registration SSOT — exact character-for-character match across Footer, Policies & Official Filings
  legalEntityName: string;
  taxCode: string;
  businessLicenseIssuer: string;
  businessLicenseDate: string;
  legalAddress: string;
  legalRepresentative: string;
  // Official Regulatory Compliance Seal Guard — OFF by default; strictly requires verified public HTTPS registry URL & official raster seal image
  moitStatus: BrandMoitStatus;
  moitVerificationUrl: string;
  moitBadgeImageUrl: string;
  updatedAt?: string;
}

export const BRAND_STORAGE_CACHE_KEY = 'pine_brand_identity_cache_v1';
export const BRAND_UPDATED_EVENT = 'wcg_brand_identity_updated';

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

/**
 * Formats exact character-for-character Business Registration SSOT lines for copying directly
 * into official regulatory filing portals so Footer = Policies = Filing 100%.
 */
export function formatMoitFilingCopyText(brand: Partial<BrandIdentityConfig>): string {
  const lines: string[] = [];
  if (brand.legalEntityName) lines.push(`Legal Entity / Company: ${brand.legalEntityName}`);
  if (brand.taxCode) lines.push(`Tax Code / Registration No.: ${brand.taxCode}`);
  if (brand.businessLicenseIssuer || brand.businessLicenseDate) {
    const details = [
      brand.businessLicenseDate ? `Issue Date: ${brand.businessLicenseDate}` : '',
      brand.businessLicenseIssuer ? `Issuing Authority: ${brand.businessLicenseIssuer}` : '',
    ]
      .filter(Boolean)
      .join(' — ');
    if (details) lines.push(`License Details: ${details}`);
  }
  if (brand.legalRepresentative) lines.push(`Legal Representative: ${brand.legalRepresentative}`);
  if (brand.legalAddress) lines.push(`Registered Address: ${brand.legalAddress}`);
  if (brand.supportHotline) lines.push(`Phone: ${brand.supportHotline}`);
  if (brand.supportEmail) lines.push(`Email: ${brand.supportEmail}`);
  return lines.join('\n');
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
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

export function normalizeBrandIdentityClient(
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
  const shortName =
    explicitShort ||
    (rawBrandName && rawBrandName !== base.brandName
      ? deriveShortName(brandName)
      : base.shortName || deriveShortName(brandName));

  const primaryWord = extractPrimaryBrandWord(shortName || brandName);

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

  const logoUrl =
    typeof src.logoUrl === 'string' && src.logoUrl.trim() && !/^javascript:/i.test(src.logoUrl.trim())
      ? normalizeLegacyLogoPath(src.logoUrl)
      : base.logoUrl || DEFAULT_BRAND_IDENTITY.logoUrl;

  const faviconUrl =
    typeof src.faviconUrl === 'string' && src.faviconUrl.trim() && !/^javascript:/i.test(src.faviconUrl.trim())
      ? normalizeLegacyLogoPath(src.faviconUrl)
      : base.faviconUrl || logoUrl || DEFAULT_BRAND_IDENTITY.faviconUrl;

  const supportHotline = sanitizeText(src.supportHotline, 32) || base.supportHotline || DEFAULT_BRAND_IDENTITY.supportHotline;
  const rawEmail = sanitizeText(src.supportEmail, 80) || base.supportEmail || DEFAULT_BRAND_IDENTITY.supportEmail;
  const supportEmail = /webcodegame|codegame\.(shop|store)/i.test(rawEmail) ? '' : rawEmail;
  const rawTelegram =
    typeof src.telegramUrl === 'string'
      ? src.telegramUrl.trim()
      : base.telegramUrl || DEFAULT_BRAND_IDENTITY.telegramUrl;
  const telegramUrl = /webcodegame_vn/i.test(rawTelegram) ? '' : rawTelegram;
  const zaloUrl =
    typeof src.zaloUrl === 'string'
      ? src.zaloUrl.trim()
      : base.zaloUrl || DEFAULT_BRAND_IDENTITY.zaloUrl;

  const themeAccent: BrandThemeAccent = VALID_ACCENTS.includes(src.themeAccent as BrandThemeAccent)
    ? (src.themeAccent as BrandThemeAccent)
    : VALID_ACCENTS.includes(base.themeAccent)
    ? base.themeAccent
    : 'orange';

  const currencyMode: BrandCurrencyMode =
    src.currencyMode === 'CORE' || src.currencyMode === 'VND'
      ? src.currencyMode
      : base.currencyMode === 'CORE'
      ? 'CORE'
      : 'VND';

  const syncOfficialStoreName =
    src.syncOfficialStoreName !== undefined
      ? Boolean(src.syncOfficialStoreName)
      : base.syncOfficialStoreName !== false;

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
      ? typeof src.moitBadgeImageUrl === 'string' &&
        src.moitBadgeImageUrl.trim() &&
        !/^(javascript|vbscript):/i.test(src.moitBadgeImageUrl.trim())
        ? src.moitBadgeImageUrl.trim().slice(0, 65000)
        : ''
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

let cachedBrand: BrandIdentityConfig | null = null;

function readInitialBrand(): BrandIdentityConfig {
  if (typeof window !== 'undefined') {
    const winBrand = (window as any).__WCG_BRAND__;
    if (winBrand && typeof winBrand === 'object' && winBrand.brandName) {
      const norm = normalizeBrandIdentityClient(winBrand, DEFAULT_BRAND_IDENTITY);
      try {
        localStorage.setItem(BRAND_STORAGE_CACHE_KEY, JSON.stringify(norm));
      } catch {}
      return norm;
    }

    try {
      const saved = localStorage.getItem(BRAND_STORAGE_CACHE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          return normalizeBrandIdentityClient(parsed, DEFAULT_BRAND_IDENTITY);
        }
      }
    } catch {}

    // Fallback from pine_admin_content_v4 when dedicated brand cache is absent
    try {
      const legacyRaw = localStorage.getItem('pine_admin_content_v4');
      if (legacyRaw) {
        const items = JSON.parse(legacyRaw);
        if (Array.isArray(items)) {
          const branding = items.find((i: any) => i && i.key === 'website_branding');
          const footer = items.find((i: any) => i && i.key === 'footer_support');
          if (branding || footer) {
            const extra = branding?.extraData || {};
            const title = !isLegacyTitle(branding?.title)
              ? branding.title.trim()
              : !isLegacyTitle(footer?.extraData?.brandTitle)
              ? footer.extraData.brandTitle.trim()
              : DEFAULT_BRAND_IDENTITY.brandName;
            return normalizeBrandIdentityClient(
              {
                brandName: title,
                shortName: extra.shortName || (title === DEFAULT_BRAND_IDENTITY.brandName ? DEFAULT_BRAND_IDENTITY.shortName : deriveShortName(title)),
                brandBadge: extra.brandBadge,
                sellerPortalName: extra.sellerPortalName,
                adminPortalName: extra.adminPortalName,
                aiBrandName: extra.aiBrandName,
                coreUnitName: extra.coreUnitName,
                taglineVi:
                  extra.portalSubtitle && !normalizeAsciiLower(String(extra.portalSubtitle)).includes('cong tra cuu')
                    ? extra.portalSubtitle
                    : DEFAULT_BRAND_IDENTITY.taglineVi,
                taglineEn: extra.taglineEn,
                copyrightHolder: extra.copyrightHolder,
                logoUrl: extra.logoUrl || footer?.extraData?.brandLogo,
                faviconUrl: extra.avatarUrl || extra.logoUrl,
                supportHotline: extra.hotline || footer?.extraData?.hotline || footer?.extraData?.supportHotline,
                supportEmail: footer?.extraData?.email,
                telegramUrl: footer?.extraData?.telegram,
                zaloUrl: footer?.extraData?.zalo,
                themeAccent: extra.themeAccent,
                currencyMode: extra.currencyMode,
              },
              DEFAULT_BRAND_IDENTITY
            );
          }
        }
      }
    } catch {}
  }

  return { ...DEFAULT_BRAND_IDENTITY };
}

export function getActiveBrandIdentity(): BrandIdentityConfig {
  if (!cachedBrand) {
    cachedBrand = readInitialBrand();
  }
  return cachedBrand;
}

export function reloadBrandFromStorage(): BrandIdentityConfig {
  cachedBrand = readInitialBrand();
  return cachedBrand;
}

export function setActiveBrandIdentity(
  next: Partial<BrandIdentityConfig>,
  options?: { persist?: boolean; emitEvent?: boolean }
): BrandIdentityConfig {
  const normalized = normalizeBrandIdentityClient(next, cachedBrand || DEFAULT_BRAND_IDENTITY);
  const changed = !cachedBrand || JSON.stringify(cachedBrand) !== JSON.stringify(normalized);
  cachedBrand = normalized;

  if (typeof window !== 'undefined') {
    (window as any).__WCG_BRAND__ = normalized;
    if (options?.persist !== false) {
      try {
        localStorage.setItem(BRAND_STORAGE_CACHE_KEY, JSON.stringify(normalized));
      } catch {}
    }
    if (options?.emitEvent !== false && changed) {
      try {
        window.dispatchEvent(new CustomEvent(BRAND_UPDATED_EVENT, { detail: normalized }));
      } catch {}
    }
  }

  return normalized;
}

export function getActiveCoreUnitName(): string {
  return getActiveBrandIdentity().coreUnitName || 'Core';
}

export const PLATFORM_WALLET_UPDATED_EVENT = 'wcg_platform_wallet_updated';

let cachedPlatformWalletEnabled: boolean | null = null;

export function getActivePlatformWalletEnabled(): boolean {
  if (typeof window !== 'undefined') {
    const winFeatures = (window as any).__WCG_FEATURES__;
    if (winFeatures && typeof winFeatures.platformWalletEnabled === 'boolean') {
      return winFeatures.platformWalletEnabled === true;
    }
  }
  return cachedPlatformWalletEnabled === true;
}

export function setActivePlatformWalletEnabled(
  enabled: boolean,
  options?: { emitEvent?: boolean }
): boolean {
  const normalized = enabled === true;
  const prev = getActivePlatformWalletEnabled();
  cachedPlatformWalletEnabled = normalized;
  if (typeof window !== 'undefined') {
    const prevFeatures =
      (window as any).__WCG_FEATURES__ && typeof (window as any).__WCG_FEATURES__ === 'object'
        ? (window as any).__WCG_FEATURES__
        : {};
    (window as any).__WCG_FEATURES__ = {
      ...prevFeatures,
      platformWalletEnabled: normalized,
    };
    if (options?.emitEvent !== false && prev !== normalized) {
      try {
        window.dispatchEvent(
          new CustomEvent(PLATFORM_WALLET_UPDATED_EVENT, { detail: { platformWalletEnabled: normalized } })
        );
      } catch {}
    }
  }
  return normalized;
}

export function mapPlatformWalletErrorCode(
  codeOrError: string | undefined | null,
  t: (key: string) => string,
  fallback?: string
): string {
  const code = String(codeOrError || '').trim().toUpperCase();
  if (code === 'PLATFORM_WALLET_DISABLED') return t('pw.errPlatformWalletDisabled');
  if (code === 'SELLER_DIRECT_GATEWAY_REQUIRED') return t('pw.errDirectGatewayRequired');
  if (code === 'PLATFORM_VOUCHER_REQUIRES_WALLET') return t('pw.errPlatformVoucherRequiresWallet');
  if (code === 'AFFILIATE_REQUIRES_PLATFORM_WALLET') return t('pw.errAffiliateRequiresWallet');
  if (code === 'SUPER_ADMIN_REQUIRED') return t('pw.errSuperAdminRequired');
  return fallback || String(codeOrError || '');
}

export function getBrandInterpolationParams(brand?: BrandIdentityConfig): Record<string, string> {
  const b = brand || getActiveBrandIdentity();
  return {
    brandName: b.brandName,
    brandNameUpper: b.brandName.toUpperCase(),
    shortName: b.shortName,
    shortNameUpper: b.shortName.toUpperCase(),
    brandBadge: b.brandBadge,
    sellerPortalName: b.sellerPortalName,
    adminPortalName: b.adminPortalName,
    aiBrandName: b.aiBrandName,
    coreUnit: b.coreUnitName,
    copyrightHolder: b.copyrightHolder || b.brandName,
  };
}
