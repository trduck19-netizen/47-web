export type ExternalPlatformCode =
  | 'SHOPEE'
  | 'AMAZON'
  | 'TIKTOK_SHOP'
  | 'LAZADA'
  | 'TIKI'
  | 'ALIEXPRESS'
  | 'EBAY'
  | 'ETSY'
  | 'GUMROAD'
  | 'LEMON_SQUEEZY'
  | 'STEAM'
  | 'GOOGLE_PLAY'
  | 'APP_STORE'
  | 'OTHER_EXTERNAL';

export interface ExternalPlatformMeta {
  code: ExternalPlatformCode;
  label: string;
  badgeClass: string;
  domains: readonly string[];
  shorteners: readonly string[];
}

export const EXTERNAL_PLATFORMS: readonly ExternalPlatformMeta[] = [
  {
    code: 'SHOPEE',
    label: 'Shopee',
    badgeClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
    domains: ['shopee.vn', 'shopee.sg', 'shopee.co.th', 'shopee.com.my', 'shopee.ph', 'shopee.tw', 'shopee.com.br', 'shopee.co.id'],
    shorteners: ['shp.ee', 's.shopee.vn', 'vn.shp.ee'],
  },
  {
    code: 'AMAZON',
    label: 'Amazon',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    domains: ['amazon.com', 'amazon.co.jp', 'amazon.co.uk', 'amazon.de', 'amazon.sg', 'amazon.ca', 'amazon.com.au'],
    shorteners: ['amzn.to', 'a.co'],
  },
  {
    code: 'TIKTOK_SHOP',
    label: 'TikTok Shop',
    badgeClass: 'bg-slate-900/10 text-slate-900 dark:bg-white/10 dark:text-white border-slate-400/40',
    domains: ['tiktok.com', 'shop.tiktok.com'],
    shorteners: ['vt.tiktok.com', 'vm.tiktok.com'],
  },
  {
    code: 'LAZADA',
    label: 'Lazada',
    badgeClass: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
    domains: ['lazada.vn', 'lazada.sg', 'lazada.co.th', 'lazada.com.my', 'lazada.com.ph', 'lazada.co.id'],
    shorteners: ['s.lazada.vn', 'lzd.co'],
  },
  {
    code: 'TIKI',
    label: 'Tiki',
    badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
    domains: ['tiki.vn'],
    shorteners: ['ti.ki'],
  },
  {
    code: 'ALIEXPRESS',
    label: 'AliExpress',
    badgeClass: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30',
    domains: ['aliexpress.com', 'vi.aliexpress.com'],
    shorteners: ['s.click.aliexpress.com', 'a.aliexpress.com'],
  },
  {
    code: 'EBAY',
    label: 'eBay',
    badgeClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30',
    domains: ['ebay.com', 'ebay.co.uk', 'ebay.de', 'ebay.com.au'],
    shorteners: ['ebay.to'],
  },
  {
    code: 'ETSY',
    label: 'Etsy',
    badgeClass: 'bg-orange-600/15 text-orange-700 dark:text-orange-300 border-orange-600/30',
    domains: ['etsy.com'],
    shorteners: ['etsy.me'],
  },
  {
    code: 'GUMROAD',
    label: 'Gumroad',
    badgeClass: 'bg-pink-500/15 text-pink-600 dark:text-pink-400 border-pink-500/30',
    domains: ['gumroad.com'],
    shorteners: [],
  },
  {
    code: 'LEMON_SQUEEZY',
    label: 'Lemon Squeezy',
    badgeClass: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300 border-yellow-500/30',
    domains: ['lemonsqueezy.com'],
    shorteners: [],
  },
  {
    code: 'STEAM',
    label: 'Steam',
    badgeClass: 'bg-slate-700/15 text-slate-800 dark:text-slate-200 border-slate-500/30',
    domains: ['store.steampowered.com'],
    shorteners: ['s.team'],
  },
  {
    code: 'GOOGLE_PLAY',
    label: 'Google Play',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    domains: ['play.google.com'],
    shorteners: [],
  },
  {
    code: 'APP_STORE',
    label: 'App Store',
    badgeClass: 'bg-blue-600/15 text-blue-700 dark:text-blue-300 border-blue-600/30',
    domains: ['apps.apple.com'],
    shorteners: [],
  },
];

export const BLIND_SHORTENER_HOSTS: readonly string[] = [
  'bit.ly',
  'bitly.com',
  'tinyurl.com',
  't.co',
  'cutt.ly',
  'rebrand.ly',
  'is.gd',
  'v.gd',
  'ow.ly',
  'rb.gy',
  'shorturl.at',
  'tiny.cc',
  'lnkd.in',
  'goo.gl',
];

export const PLATFORM_BLOCKED_HOSTS: readonly string[] = ['pages.dev', 'codegame.shop'];

export const OFFICIAL_MARKETPLACE_SHORTENERS: ReadonlyArray<{ host: string; platform: ExternalPlatformCode }> =
  EXTERNAL_PLATFORMS.flatMap((p) => p.shorteners.map((host) => ({ host, platform: p.code })));

export function hostMatchesDomain(host: string, domain: string): boolean {
  const h = String(host || '').toLowerCase().trim().replace(/\.+$/, '');
  const d = String(domain || '').toLowerCase().trim().replace(/\.+$/, '');
  if (!h || !d) return false;
  return h === d || h.endsWith('.' + d);
}

export function isBlindShortenerHost(host: string): boolean {
  return BLIND_SHORTENER_HOSTS.some((d) => hostMatchesDomain(host, d));
}

export function isOwnPlatformHost(host: string): boolean {
  return PLATFORM_BLOCKED_HOSTS.some((d) => hostMatchesDomain(host, d));
}

export function classifyExternalHost(host: string): {
  platform: ExternalPlatformCode;
  isOfficialShortener: boolean;
} {
  for (const s of OFFICIAL_MARKETPLACE_SHORTENERS) {
    if (hostMatchesDomain(host, s.host)) {
      return { platform: s.platform, isOfficialShortener: true };
    }
  }
  for (const p of EXTERNAL_PLATFORMS) {
    if (p.domains.some((d) => hostMatchesDomain(host, d))) {
      return { platform: p.code, isOfficialShortener: false };
    }
  }
  return { platform: 'OTHER_EXTERNAL', isOfficialShortener: false };
}

export function getExternalPlatformMeta(platform?: string | null): ExternalPlatformMeta | null {
  const code = String(platform || '').toUpperCase().trim();
  return EXTERNAL_PLATFORMS.find((p) => p.code === code) || null;
}

export type ExternalUrlPreviewError =
  | 'INVALID_URL'
  | 'HTTPS_REQUIRED'
  | 'INVALID_PORT'
  | 'USERINFO_FORBIDDEN'
  | 'RAW_IP_FORBIDDEN'
  | 'OWN_PLATFORM_FORBIDDEN'
  | 'BLIND_SHORTENER';

export interface ExternalUrlPreviewResult {
  valid: boolean;
  errorCode?: ExternalUrlPreviewError;
  platform: ExternalPlatformCode;
  domain: string;
  isOfficialShortener: boolean;
}

export function previewExternalUrlClient(rawUrl: string): ExternalUrlPreviewResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, errorCode: 'INVALID_URL', platform: 'OTHER_EXTERNAL', domain: '', isOfficialShortener: false };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, errorCode: 'INVALID_URL', platform: 'OTHER_EXTERNAL', domain: '', isOfficialShortener: false };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, errorCode: 'HTTPS_REQUIRED', platform: 'OTHER_EXTERNAL', domain: parsed.hostname.toLowerCase(), isOfficialShortener: false };
  }
  if (parsed.port !== '' && parsed.port !== '443') {
    return { valid: false, errorCode: 'INVALID_PORT', platform: 'OTHER_EXTERNAL', domain: parsed.hostname.toLowerCase(), isOfficialShortener: false };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, errorCode: 'USERINFO_FORBIDDEN', platform: 'OTHER_EXTERNAL', domain: parsed.hostname.toLowerCase(), isOfficialShortener: false };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host || !host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { valid: false, errorCode: 'RAW_IP_FORBIDDEN', platform: 'OTHER_EXTERNAL', domain: host, isOfficialShortener: false };
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || /^0x[0-9a-f]+$/i.test(host) || /^\d+$/.test(host) || host.includes(':')) {
    return { valid: false, errorCode: 'RAW_IP_FORBIDDEN', platform: 'OTHER_EXTERNAL', domain: host, isOfficialShortener: false };
  }
  if (isOwnPlatformHost(host)) {
    return { valid: false, errorCode: 'OWN_PLATFORM_FORBIDDEN', platform: 'OTHER_EXTERNAL', domain: host, isOfficialShortener: false };
  }
  if (isBlindShortenerHost(host)) {
    return { valid: false, errorCode: 'BLIND_SHORTENER', platform: 'OTHER_EXTERNAL', domain: host, isOfficialShortener: false };
  }
  const classified = classifyExternalHost(host);
  return {
    valid: true,
    platform: classified.platform,
    domain: host,
    isOfficialShortener: classified.isOfficialShortener,
  };
}

export function isExternalLinkProduct(product: any): boolean {
  if (!product || typeof product !== 'object') return false;
  const fMode = String(product.fulfillment_mode || product.fulfillmentMode || '').toUpperCase().trim();
  const dType = String(product.delivery_type || product.deliveryType || '').toUpperCase().trim();
  const dMode = String(product.delivery_mode || product.deliveryMode || '').toUpperCase().trim();
  return fMode === 'EXTERNAL_LINK' || dType === 'EXTERNAL' || dMode === 'EXTERNAL_LINK';
}

export function getExternalOutboundPath(productId: string): string {
  return `/api/out/${encodeURIComponent(String(productId || '').trim())}`;
}

