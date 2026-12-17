/**
 * Unified Shipping Carrier Service (GHTK / GHN / Viettel Post) — Plug-and-Play Production Ready
 * - Rule 10.2 Fail-Closed AES-256-GCM encryption for D1-stored carrier tokens (`wcg_shipping_carrier_config_v1`)
 * - Env Var override priority: Cloudflare Secrets (`GHTK_API_TOKEN`, `GHN_API_TOKEN`, `GHN_SHOP_ID`, `VIETTEL_POST_TOKEN`, `SHIPPING_WEBHOOK_SECRET`) > D1 encrypted config
 * - Full 63-province Viettel Post province mapping
 * - Real live HTTP calls with strict 8-second timeout (`AbortSignal.timeout(8000)`)
 */
import { getSettingD1, setSettingD1 } from './d1_service';

export type CarrierCode = 'GHTK' | 'GHN' | 'VTP';

export interface ShippingCarrierEnv {
  DB?: D1Database;
  MARKETPLACE_CODE_KEY?: string;
  GHTK_API_TOKEN?: string;
  GHN_API_TOKEN?: string;
  GHN_SHOP_ID?: string;
  VIETTEL_POST_TOKEN?: string;
  SHIPPING_WEBHOOK_SECRET?: string;
}

export class ShippingCarrierConfigError extends Error {
  code: string;
  httpStatus: number;
  constructor(code: string, message: string, httpStatus = 500) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface StoredShippingConfig {
  mode: 'sandbox' | 'production';
  defaultCarrier: CarrierCode;
  activeCarriers: CarrierCode[];
  ghtkTokenEncrypted?: string;
  ghnTokenEncrypted?: string;
  ghnShopId?: string;
  ghnFromDistrictId?: number;
  vtpTokenEncrypted?: string;
  vtpUsername?: string;
  webhookSecretEncrypted?: string;
  senderName: string;
  senderPhone: string;
  senderAddress: string;
  senderProvince: string;
  senderDistrict: string;
  senderWard: string;
  updatedAt?: string;
}

export interface ResolvedShippingCredentials {
  mode: 'sandbox' | 'production';
  defaultCarrier: CarrierCode;
  activeCarriers: CarrierCode[];
  ghtkToken: string;
  ghtkSource: 'env' | 'd1' | 'none';
  ghnToken: string;
  ghnSource: 'env' | 'd1' | 'none';
  ghnShopId: string;
  ghnFromDistrictId: number;
  vtpToken: string;
  vtpSource: 'env' | 'd1' | 'none';
  vtpUsername: string;
  webhookSecret: string;
  webhookSecretSource: 'env' | 'd1' | 'none';
  senderName: string;
  senderPhone: string;
  senderAddress: string;
  senderProvince: string;
  senderDistrict: string;
  senderWard: string;
  updatedAt?: string;
}

export const SHIPPING_CONFIG_D1_KEY = 'wcg_shipping_carrier_config_v1';

export const DEFAULT_STORED_SHIPPING_CONFIG: StoredShippingConfig = {
  mode: 'production',
  defaultCarrier: 'GHTK',
  activeCarriers: ['GHTK', 'GHN', 'VTP'],
  ghnShopId: '',
  ghnFromDistrictId: 1485, // Cau Giay, Ha Noi (default when sender warehouse uses HN)
  vtpUsername: '',
  senderName: 'Pine Universal Mall Warehouse',
  senderPhone: '',
  senderAddress: '',
  senderProvince: 'Ha Noi',
  senderDistrict: 'Cau Giay',
  senderWard: 'Dich Vong',
};

// ============================================================================
// Rule 10.2 Fail-Closed AES-256-GCM helpers for shipping credentials
// ============================================================================
async function deriveAesKey(rawSecret?: string): Promise<CryptoKey> {
  const clean = String(rawSecret || '').trim();
  if (clean.length < 16) {
    throw new ShippingCarrierConfigError(
      'SHIPPING_ENCRYPTION_KEY_MISSING',
      'Server is missing MARKETPLACE_CODE_KEY (>= 16 chars) for encrypting shipping carrier tokens.',
      503
    );
  }
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`um_ship_aes_v1|${clean}`));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptShippingSecret(plain: string, secretKey?: string): Promise<string> {
  const clean = String(plain || '').trim();
  if (!clean) return '';
  const key = await deriveAesKey(secretKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(clean));
  const ivHex = Array.from(iv).map((b) => b.toString(16).padStart(2, '0')).join('');
  const cipherHex = Array.from(new Uint8Array(encrypted)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `enc_ship_v1:${ivHex}:${cipherHex}`;
}

export async function decryptShippingSecret(cipherText: string | undefined | null, secretKey?: string): Promise<string> {
  const raw = String(cipherText || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('enc_ship_v1:')) return '';
  const parts = raw.split(':');
  if (parts.length !== 3) return '';
  const ivMatches = parts[1].match(/.{1,2}/g);
  const cipherMatches = parts[2].match(/.{1,2}/g);
  if (!ivMatches || !cipherMatches) return '';
  const key = await deriveAesKey(secretKey);
  const iv = new Uint8Array(ivMatches.map((b) => parseInt(b, 16)));
  const bytes = new Uint8Array(cipherMatches.map((b) => parseInt(b, 16)));
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, bytes);
  return new TextDecoder().decode(decrypted);
}

export function maskCarrierSecret(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••••${s.slice(-4)}`;
}

export function normalizeCarrierCode(raw?: string | null): CarrierCode {
  const up = foldVi(raw || 'GHTK').toUpperCase().trim();
  if (up === 'GHN' || up.includes('GIAO HANG NHANH')) return 'GHN';
  if (up === 'VTP' || up === 'VIETTEL_POST' || up === 'VIETTELPOST' || up.includes('VIETTEL')) return 'VTP';
  return 'GHTK';
}

export const STANDARD_CARRIER_BASE_FEES: Record<CarrierCode, number> = {
  GHTK: 22000,
  GHN: 25000,
  VTP: 28000,
};

export const CARRIER_MIN_FEE_FLOOR: Record<CarrierCode, number> = {
  GHTK: 22000,
  GHN: 25000,
  VTP: 28000,
};

/**
 * Deterministic server-side shipping fee schedule aligned with storefront carrier tiers.
 */
export function computeAuthoritativeStandardShippingFee(
  carrierRaw?: string | null,
  addressRaw?: string | null
): number {
  const carrier = normalizeCarrierCode(carrierRaw);
  const baseFee = STANDARD_CARRIER_BASE_FEES[carrier] ?? 22000;
  const lower = String(addressRaw || '').toLowerCase();
  const folded = foldVi(lower);
  const isInnerCity =
    lower.includes('tp.hcm') ||
    folded.includes('ha noi') ||
    folded.includes('ho chi minh') ||
    folded.includes('tp hcm') ||
    folded.includes('tphcm') ||
    folded.includes('hcmc') ||
    folded.includes('sai gon');
  if (isInnerCity) return baseFee;

  const isRemote =
    folded.includes('ca mau') ||
    folded.includes('dien bien') ||
    folded.includes('ha giang') ||
    folded.includes('lai chau');
  if (isRemote) return baseFee + 10000;

  return baseFee + 5000;
}

export function resolveServerEnforcedShippingFee(params: {
  carrier?: string | null;
  address?: string | null;
  rawClientFee?: unknown;
  verifiedFreeshipDiscount?: number;
}):
  | { ok: true; carrier: CarrierCode; fee: number; standardFee: number }
  | { ok: false; httpStatus: number; errorCode: string; error: string; errorEn: string } {
  const carrier = normalizeCarrierCode(params.carrier);
  const standardFee = computeAuthoritativeStandardShippingFee(carrier, params.address);
  const freeshipDiscount = Math.max(0, Math.round(Number(params.verifiedFreeshipDiscount || 0)));
  const minRequiredFee = Math.max(0, standardFee - freeshipDiscount);

  const hasExplicit = params.rawClientFee !== undefined && params.rawClientFee !== null && String(params.rawClientFee).trim() !== '';
  if (!hasExplicit) {
    return { ok: true, carrier, fee: minRequiredFee, standardFee };
  }

  const parsedNum = Number(params.rawClientFee);
  if (!Number.isFinite(parsedNum) || parsedNum < 0) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: 'INVALID_SHIPPING_FEE',
      error: `Invalid shipping fee for carrier ${carrier}.`,
      errorEn: `Invalid shipping fee for carrier ${carrier}.`,
    };
  }

  const rounded = Math.round(parsedNum);
  if (rounded < minRequiredFee) {
    return {
      ok: false,
      httpStatus: 400,
      errorCode: 'INVALID_SHIPPING_FEE',
      error: `Submitted shipping fee (${rounded.toLocaleString('en-US')} Core) is below standard floor for ${carrier} (${minRequiredFee.toLocaleString('en-US')} Core).`,
      errorEn: `Submitted shipping fee (${rounded.toLocaleString('en-US')} Core) is below the required ${carrier} rate (${minRequiredFee.toLocaleString('en-US')} Core).`,
    };
  }

  return {
    ok: true,
    carrier,
    fee: minRequiredFee,
    standardFee,
  };
}

export function timingSafeEqualShipping(a: string, b: string): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const aBuf = enc.encode(a);
  const bBuf = enc.encode(b);
  if (aBuf.byteLength !== bBuf.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < aBuf.byteLength; i++) diff |= aBuf[i] ^ bBuf[i];
  return diff === 0;
}

// ============================================================================
// Full 63 Vietnam Provinces -> Viettel Post Province IDs + Normalization
// ============================================================================
function foldVi(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/\u0110/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const VTP_PROVINCE_ENTRIES: Array<[number, string, string[]]> = [
  [1, 'Ha Noi', ['ha noi', 'hanoi', 'hn']],
  [2, 'Ho Chi Minh', ['ho chi minh', 'tp hcm', 'tphcm', 'hcm', 'sai gon', 'saigon']],
  [3, 'Hai Phong', ['hai phong', 'haiphong']],
  [4, 'Da Nang', ['da nang', 'danang']],
  [5, 'An Giang', ['an giang']],
  [6, 'Ba Ria - Vung Tau', ['ba ria vung tau', 'vung tau', 'ba ria']],
  [7, 'Bac Giang', ['bac giang']],
  [8, 'Bac Kan', ['bac kan', 'bac can']],
  [9, 'Bac Lieu', ['bac lieu']],
  [10, 'Bac Ninh', ['bac ninh']],
  [11, 'Ben Tre', ['ben tre']],
  [12, 'Binh Dinh', ['binh dinh']],
  [13, 'Binh Duong', ['binh duong']],
  [14, 'Binh Phuoc', ['binh phuoc']],
  [15, 'Binh Thuan', ['binh thuan']],
  [16, 'Ca Mau', ['ca mau']],
  [17, 'Can Tho', ['can tho']],
  [18, 'Cao Bang', ['cao bang']],
  [19, 'Dak Lak', ['dak lak', 'dac lac']],
  [20, 'Dak Nong', ['dak nong', 'dac nong']],
  [21, 'Dien Bien', ['dien bien']],
  [22, 'Dong Nai', ['dong nai']],
  [23, 'Dong Thap', ['dong thap']],
  [24, 'Gia Lai', ['gia lai']],
  [25, 'Ha Giang', ['ha giang']],
  [26, 'Ha Nam', ['ha nam']],
  [27, 'Ha Tinh', ['ha tinh']],
  [28, 'Hai Duong', ['hai duong']],
  [29, 'Hau Giang', ['hau giang']],
  [30, 'Hoa Binh', ['hoa binh']],
  [31, 'Hung Yen', ['hung yen']],
  [32, 'Khanh Hoa', ['khanh hoa', 'nha trang']],
  [33, 'Kien Giang', ['kien giang', 'phu quoc']],
  [34, 'Kon Tum', ['kon tum']],
  [35, 'Lai Chau', ['lai chau']],
  [36, 'Lam Dong', ['lam dong', 'da lat']],
  [37, 'Lang Son', ['lang son']],
  [38, 'Lao Cai', ['lao cai']],
  [39, 'Long An', ['long an']],
  [40, 'Nam Dinh', ['nam dinh']],
  [41, 'Nghe An', ['nghe an', 'vinh']],
  [42, 'Ninh Binh', ['ninh binh']],
  [43, 'Ninh Thuan', ['ninh thuan']],
  [44, 'Phu Tho', ['phu tho']],
  [45, 'Phu Yen', ['phu yen']],
  [46, 'Quang Binh', ['quang binh']],
  [47, 'Quang Nam', ['quang nam']],
  [48, 'Quang Ngai', ['quang ngai']],
  [49, 'Quang Ninh', ['quang ninh', 'ha long']],
  [50, 'Quang Tri', ['quang tri']],
  [51, 'Soc Trang', ['soc trang']],
  [52, 'Son La', ['son la']],
  [53, 'Tay Ninh', ['tay ninh']],
  [54, 'Thai Binh', ['thai binh']],
  [55, 'Thai Nguyen', ['thai nguyen']],
  [56, 'Thanh Hoa', ['thanh hoa']],
  [57, 'Thua Thien Hue', ['thua thien hue', 'hue']],
  [58, 'Tien Giang', ['tien giang']],
  [59, 'Tra Vinh', ['tra vinh']],
  [60, 'Tuyen Quang', ['tuyen quang']],
  [61, 'Vinh Long', ['vinh long']],
  [62, 'Vinh Phuc', ['vinh phuc']],
  [63, 'Yen Bai', ['yen bai']],
];

export function resolveVietnamProvince(provinceOrAddress: string): { id: number; name: string } {
  const folded = foldVi(provinceOrAddress);
  if (folded) {
    for (const [id, name, aliases] of VTP_PROVINCE_ENTRIES) {
      if (aliases.some((a) => folded.includes(a))) {
        return { id, name };
      }
    }
  }
  return { id: 1, name: 'Ha Noi' };
}

export function getTrackingLookupUrl(carrier: CarrierCode, trackingCode: string): string {
  const code = encodeURIComponent(trackingCode || '');
  if (carrier === 'GHN') return `https://tracking.ghn.vn/?order_code=${code}`;
  if (carrier === 'VTP') return `https://viettelpost.vn/tra-cuu-hanh-trinh-don-hang?id=${code}`;
  return `https://giaohangtietkiem.vn/tra-cuu-van-don?order=${code}`;
}

// ============================================================================
// Load & Save Encrypted Config (Env Var Priority > Encrypted D1)
// ============================================================================
export async function resolveShippingCredentials(env: ShippingCarrierEnv): Promise<ResolvedShippingCredentials> {
  let stored: Partial<StoredShippingConfig> = {};
  if (env.DB) {
    try {
      const raw = await getSettingD1<StoredShippingConfig | null>(env.DB, SHIPPING_CONFIG_D1_KEY, null);
      if (raw && typeof raw === 'object') stored = raw;
    } catch {}
  }

  const decOrEmpty = async (cipher?: string) => {
    if (!cipher || !env.MARKETPLACE_CODE_KEY) return '';
    try {
      return await decryptShippingSecret(cipher, env.MARKETPLACE_CODE_KEY);
    } catch {
      return '';
    }
  };

  const [d1Ghtk, d1Ghn, d1Vtp, d1Webhook] = await Promise.all([
    decOrEmpty(stored.ghtkTokenEncrypted),
    decOrEmpty(stored.ghnTokenEncrypted),
    decOrEmpty(stored.vtpTokenEncrypted),
    decOrEmpty(stored.webhookSecretEncrypted),
  ]);

  const envGhtk = String(env.GHTK_API_TOKEN || '').trim();
  const envGhn = String(env.GHN_API_TOKEN || '').trim();
  const envGhnShop = String(env.GHN_SHOP_ID || '').trim();
  const envVtp = String(env.VIETTEL_POST_TOKEN || '').trim();
  const envWebhook = String(env.SHIPPING_WEBHOOK_SECRET || '').trim();

  const activeCarriers: CarrierCode[] =
    Array.isArray(stored.activeCarriers) && stored.activeCarriers.length > 0
      ? stored.activeCarriers.map((c) => normalizeCarrierCode(c))
      : DEFAULT_STORED_SHIPPING_CONFIG.activeCarriers;

  return {
    mode: stored.mode === 'sandbox' ? 'sandbox' : 'production',
    defaultCarrier: normalizeCarrierCode(stored.defaultCarrier || 'GHTK'),
    activeCarriers: Array.from(new Set(activeCarriers)),
    ghtkToken: envGhtk || d1Ghtk,
    ghtkSource: envGhtk ? 'env' : d1Ghtk ? 'd1' : 'none',
    ghnToken: envGhn || d1Ghn,
    ghnSource: envGhn ? 'env' : d1Ghn ? 'd1' : 'none',
    ghnShopId: envGhnShop || String(stored.ghnShopId || '').trim(),
    ghnFromDistrictId: Number(stored.ghnFromDistrictId) > 0 ? Number(stored.ghnFromDistrictId) : DEFAULT_STORED_SHIPPING_CONFIG.ghnFromDistrictId!,
    vtpToken: envVtp || d1Vtp,
    vtpSource: envVtp ? 'env' : d1Vtp ? 'd1' : 'none',
    vtpUsername: String(stored.vtpUsername || '').trim(),
    webhookSecret: envWebhook || d1Webhook,
    webhookSecretSource: envWebhook ? 'env' : d1Webhook ? 'd1' : 'none',
    senderName: String(stored.senderName || DEFAULT_STORED_SHIPPING_CONFIG.senderName).trim(),
    senderPhone: String(stored.senderPhone || '').trim(),
    senderAddress: String(stored.senderAddress || '').trim(),
    senderProvince: String(stored.senderProvince || DEFAULT_STORED_SHIPPING_CONFIG.senderProvince).trim(),
    senderDistrict: String(stored.senderDistrict || DEFAULT_STORED_SHIPPING_CONFIG.senderDistrict).trim(),
    senderWard: String(stored.senderWard || DEFAULT_STORED_SHIPPING_CONFIG.senderWard).trim(),
    updatedAt: stored.updatedAt,
  };
}

export async function saveShippingCarrierConfig(
  env: ShippingCarrierEnv,
  input: {
    mode?: 'sandbox' | 'production';
    defaultCarrier?: string;
    activeCarriers?: string[];
    ghtkToken?: string;
    ghnToken?: string;
    ghnShopId?: string;
    ghnFromDistrictId?: number;
    vtpToken?: string;
    vtpUsername?: string;
    webhookSecret?: string;
    senderName?: string;
    senderPhone?: string;
    senderAddress?: string;
    senderProvince?: string;
    senderDistrict?: string;
    senderWard?: string;
  }
): Promise<ResolvedShippingCredentials> {
  if (!env.DB) {
    throw new ShippingCarrierConfigError('DB_UNAVAILABLE', 'D1 database is not configured.', 500);
  }
  const existing = (await getSettingD1<StoredShippingConfig | null>(env.DB, SHIPPING_CONFIG_D1_KEY, null).catch(() => null)) || {
    ...DEFAULT_STORED_SHIPPING_CONFIG,
  };

  const next: StoredShippingConfig = {
    ...DEFAULT_STORED_SHIPPING_CONFIG,
    ...existing,
    mode: input.mode === 'sandbox' ? 'sandbox' : input.mode === 'production' ? 'production' : existing.mode || 'production',
    defaultCarrier: input.defaultCarrier ? normalizeCarrierCode(input.defaultCarrier) : existing.defaultCarrier || 'GHTK',
    activeCarriers: Array.isArray(input.activeCarriers) && input.activeCarriers.length > 0
      ? Array.from(new Set(input.activeCarriers.map((c) => normalizeCarrierCode(c))))
      : existing.activeCarriers || DEFAULT_STORED_SHIPPING_CONFIG.activeCarriers,
    ghnShopId: input.ghnShopId !== undefined ? String(input.ghnShopId).trim() : existing.ghnShopId || '',
    ghnFromDistrictId:
      input.ghnFromDistrictId !== undefined && Number(input.ghnFromDistrictId) > 0
        ? Math.round(Number(input.ghnFromDistrictId))
        : existing.ghnFromDistrictId || DEFAULT_STORED_SHIPPING_CONFIG.ghnFromDistrictId,
    vtpUsername: input.vtpUsername !== undefined ? String(input.vtpUsername).trim() : existing.vtpUsername || '',
    senderName: input.senderName !== undefined ? String(input.senderName).trim() : existing.senderName || DEFAULT_STORED_SHIPPING_CONFIG.senderName,
    senderPhone: input.senderPhone !== undefined ? String(input.senderPhone).trim() : existing.senderPhone || '',
    senderAddress: input.senderAddress !== undefined ? String(input.senderAddress).trim() : existing.senderAddress || '',
    senderProvince: input.senderProvince !== undefined ? String(input.senderProvince).trim() : existing.senderProvince || DEFAULT_STORED_SHIPPING_CONFIG.senderProvince,
    senderDistrict: input.senderDistrict !== undefined ? String(input.senderDistrict).trim() : existing.senderDistrict || DEFAULT_STORED_SHIPPING_CONFIG.senderDistrict,
    senderWard: input.senderWard !== undefined ? String(input.senderWard).trim() : existing.senderWard || DEFAULT_STORED_SHIPPING_CONFIG.senderWard,
    updatedAt: new Date().toISOString(),
  };

  const updateEncryptedField = async (incoming: string | undefined, currentCipher: string | undefined) => {
    if (incoming === undefined) return currentCipher;
    const trimmed = String(incoming).trim();
    if (!trimmed) return '';
    if (trimmed.includes('••••')) return currentCipher;
    return encryptShippingSecret(trimmed, env.MARKETPLACE_CODE_KEY);
  };

  next.ghtkTokenEncrypted = await updateEncryptedField(input.ghtkToken, existing.ghtkTokenEncrypted);
  next.ghnTokenEncrypted = await updateEncryptedField(input.ghnToken, existing.ghnTokenEncrypted);
  next.vtpTokenEncrypted = await updateEncryptedField(input.vtpToken, existing.vtpTokenEncrypted);
  next.webhookSecretEncrypted = await updateEncryptedField(input.webhookSecret, existing.webhookSecretEncrypted);

  await setSettingD1(env.DB, SHIPPING_CONFIG_D1_KEY, next);
  return resolveShippingCredentials(env);
}

// ============================================================================
// Carrier Endpoint Resolvers (Production vs Sandbox)
// ============================================================================
function getCarrierBaseUrls(mode: 'sandbox' | 'production') {
  return {
    ghtk: mode === 'sandbox' ? 'https://services-staging.ghtklab.com' : 'https://services.giaohangtietkiem.vn',
    ghn: mode === 'sandbox' ? 'https://dev-online-gateway.ghn.vn' : 'https://online-gateway.ghn.vn',
    vtp: 'https://partner.viettelpost.vn',
  };
}

// ============================================================================
// Live Fee Quote (GHTK / GHN / Viettel Post) with 8s Timeout
// ============================================================================
const GHN_HUB_FALLBACK_LOCATIONS: Record<number, { districtId: number; wardCode: string }> = {
  1: { districtId: 1485, wardCode: '1A0607' }, // Ha Noi - Cau Giay - Dich Vong
  2: { districtId: 1442, wardCode: '20101' },  // TP. Ho Chi Minh - Quan 1 - Ben Nghe
  4: { districtId: 1526, wardCode: '40101' },  // Da Nang - Hai Chau
  3: { districtId: 1696, wardCode: '30101' },  // Hai Phong - Hong Bang
  17: { districtId: 1572, wardCode: '550101' }, // Can Tho - Ninh Kieu
};

function normVnPlace(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/\b(tp\.?|thanh pho|tinh|quan|huyen|thi xa|phuong|xa|thi tran)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function resolveGhnDistrictAndWard(params: {
  ghnBaseUrl: string;
  token: string;
  provinceName: string;
  districtHint?: string;
  wardHint?: string;
  destinationAddress?: string;
  explicitDistrictId?: number;
  explicitWardCode?: string;
  resolvedProvinceId: number;
  fetchImpl: typeof fetch;
}): Promise<{ ok: true; districtId: number; wardCode: string } | { ok: false; code: string; error: string }> {
  const explicitDist = Number(params.explicitDistrictId || 0);
  const explicitWard = String(params.explicitWardCode || '').trim();
  if (explicitDist > 0 && explicitWard) {
    return { ok: true, districtId: explicitDist, wardCode: explicitWard };
  }

  // Dynamic lookup via GHN Master Data API (Provinces -> Districts -> Wards)
  try {
    const provRes = await params.fetchImpl(`${params.ghnBaseUrl}/shiip/public-api/master-data/province`, {
      method: 'GET',
      headers: { Token: params.token, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    const provJson: any = provRes.ok ? await provRes.json().catch(() => null) : null;
    const provinces: any[] = Array.isArray(provJson?.data) ? provJson.data : [];
    const targetProv = normVnPlace(params.provinceName);
    const matchedProv = provinces.find((p) => {
      const names = [p?.ProvinceName, ...(Array.isArray(p?.NameExtension) ? p.NameExtension : [])]
        .map((n) => normVnPlace(String(n || '')))
        .filter(Boolean);
      return names.some((n) => n === targetProv || n.includes(targetProv) || targetProv.includes(n));
    });

    if (matchedProv?.ProvinceID) {
      const distRes = await params.fetchImpl(`${params.ghnBaseUrl}/shiip/public-api/master-data/district`, {
        method: 'POST',
        headers: { Token: params.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ province_id: Number(matchedProv.ProvinceID) }),
        signal: AbortSignal.timeout(5000),
      });
      const distJson: any = distRes.ok ? await distRes.json().catch(() => null) : null;
      const districts: any[] = Array.isArray(distJson?.data) ? distJson.data : [];
      const distQuery = normVnPlace(params.districtHint || params.destinationAddress || '');
      const matchedDist =
        districts.find((d) => {
          const names = [d?.DistrictName, ...(Array.isArray(d?.NameExtension) ? d.NameExtension : [])]
            .map((n) => normVnPlace(String(n || '')))
            .filter(Boolean);
          return distQuery && names.some((n) => distQuery.includes(n) || n.includes(distQuery));
        }) || districts[0];

      const chosenDistId = explicitDist > 0 ? explicitDist : Number(matchedDist?.DistrictID || 0);
      if (chosenDistId > 0) {
        if (explicitWard) {
          return { ok: true, districtId: chosenDistId, wardCode: explicitWard };
        }
        const wardRes = await params.fetchImpl(`${params.ghnBaseUrl}/shiip/public-api/master-data/ward`, {
          method: 'POST',
          headers: { Token: params.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ district_id: chosenDistId }),
          signal: AbortSignal.timeout(5000),
        });
        const wardJson: any = wardRes.ok ? await wardRes.json().catch(() => null) : null;
        const wards: any[] = Array.isArray(wardJson?.data) ? wardJson.data : [];
        const wardQuery = normVnPlace(params.wardHint || params.destinationAddress || '');
        const matchedWard =
          wards.find((w) => {
            const names = [w?.WardName, ...(Array.isArray(w?.NameExtension) ? w.NameExtension : [])]
              .map((n) => normVnPlace(String(n || '')))
              .filter(Boolean);
            return wardQuery && names.some((n) => wardQuery.includes(n) || n.includes(wardQuery));
          }) || wards[0];
        const chosenWardCode = String(matchedWard?.WardCode || '').trim();
        if (chosenWardCode) {
          return { ok: true, districtId: chosenDistId, wardCode: chosenWardCode };
        }
      }
    }
  } catch {
    // Fallback below if GHN master-data is unreachable
  }

  const hubFallback = GHN_HUB_FALLBACK_LOCATIONS[params.resolvedProvinceId];
  if (hubFallback) {
    return {
      ok: true,
      districtId: explicitDist > 0 ? explicitDist : hubFallback.districtId,
      wardCode: explicitWard || hubFallback.wardCode,
    };
  }
  return {
    ok: false,
    code: 'GHN_LOCATION_REQUIRED',
    error: `Unable to auto-resolve GHN district/ward codes for province "${params.provinceName}". Please provide valid toDistrictId & toWardCode.`,
  };
}

export interface CalculateCarrierFeeInput {
  carrier?: string;
  pickProvince?: string;
  pickDistrict?: string;
  province?: string;
  district?: string;
  ward?: string;
  address?: string;
  weightGrams?: number;
  orderValueVnd?: number;
  toDistrictId?: number;
  toWardCode?: string;
  fromDistrictId?: number;
  serviceTypeId?: number;
}

export async function calculateCarrierFee(
  env: ShippingCarrierEnv,
  input: CalculateCarrierFeeInput,
  fetchImpl: typeof fetch = fetch
): Promise<{ httpStatus: number; payload: Record<string, any> }> {
  const creds = await resolveShippingCredentials(env);
  const carrier = normalizeCarrierCode(input.carrier || creds.defaultCarrier);
  const urls = getCarrierBaseUrls(creds.mode);

  const pickProvince = String(input.pickProvince || creds.senderProvince || 'Ha Noi').trim();
  const pickDistrict = String(input.pickDistrict || creds.senderDistrict || 'Cau Giay').trim();
  const address = String(input.address || '').trim();
  const resolvedDest = resolveVietnamProvince(input.province || address || 'Ha Noi');
  const resolvedPick = resolveVietnamProvince(pickProvince);
  const province = String(input.province || resolvedDest.name).trim();
  const district = String(input.district || (province === 'Ha Noi' ? 'Cau Giay' : 'Quan 1')).trim();
  const weight = Math.max(100, Math.round(Number(input.weightGrams || 500)));
  const orderValue = Math.max(0, Math.round(Number(input.orderValueVnd || 100000)));
  const nowIso = new Date().toISOString();

  if (carrier === 'GHTK') {
    const trackingFormat = 'GHTK.VN.{CITY}.{YYMMDD}.{6DIGITS}';
    const trackingLookupUrl = 'https://giaohangtietkiem.vn/tra-cuu-van-don?order=';
    if (!creds.ghtkToken) {
      return {
        httpStatus: 200,
        payload: {
          success: false,
          configured: false,
          carrier: 'GHTK',
          carrierName: 'Giao Hang Tiet Kiem (GHTK Express)',
          error: 'MISSING_CARRIER_TOKEN',
          message: 'GHTK API Token is not configured (set Cloudflare Env GHTK_API_TOKEN or Admin > Orders > Shipping API Settings).',
          trackingFormat,
          trackingLookupUrl,
          standardEstimateFee: resolvedDest.id === resolvedPick.id ? 22000 : 35000,
          timestamp: nowIso,
        },
      };
    }
    try {
      const qs = new URLSearchParams({
        pick_province: pickProvince,
        pick_district: pickDistrict,
        province,
        district,
        address,
        weight: String(weight),
        value: String(orderValue),
        transport: 'road',
      });
      const res = await fetchImpl(`${urls.ghtk}/services/shipment/fee?${qs.toString()}`, {
        method: 'GET',
        headers: { Token: creds.ghtkToken, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.fee) {
        return {
          httpStatus: 200,
          payload: {
            success: true,
            configured: true,
            carrier: 'GHTK',
            carrierName: 'Giao Hang Tiet Kiem (GHTK Express)',
            source: 'LIVE_GHTK_NETWORK_API',
            fee: Number(data.fee.fee || 0),
            insurance_fee: Number(data.fee.insurance_fee || 0),
            delivery_type: data.fee.delivery_type || 'standard',
            estimated_delivery: '1 - 2 business days',
            trackingFormat,
            trackingLookupUrl,
            timestamp: nowIso,
          },
        };
      }
      return {
        httpStatus: 200,
        payload: {
          success: false,
          configured: true,
          carrier: 'GHTK',
          source: 'LIVE_GHTK_NETWORK_API',
          error: data?.message || `GHTK HTTP ${res.status}`,
          fallbackFee: resolvedDest.id === resolvedPick.id ? 22000 : 35000,
          trackingFormat,
          trackingLookupUrl,
          timestamp: nowIso,
        },
      };
    } catch (err: any) {
      return {
        httpStatus: 502,
        payload: {
          success: false,
          configured: true,
          carrier: 'GHTK',
          error: `Network error connecting to GHTK: ${err?.message || String(err)}`,
          fallbackFee: 22000,
          timestamp: nowIso,
        },
      };
    }
  }

  if (carrier === 'GHN') {
    const trackingFormat = 'GHN{YYMMDD}{6DIGITS}';
    const trackingLookupUrl = 'https://tracking.ghn.vn/?order_code=';
    if (!creds.ghnToken || !creds.ghnShopId) {
      return {
        httpStatus: 200,
        payload: {
          success: false,
          configured: false,
          carrier: 'GHN',
          carrierName: 'Giao Hang Nhanh (GHN Express)',
          error: 'MISSING_CARRIER_TOKEN',
          message: 'GHN API Token and Shop ID are not configured (set Cloudflare Env GHN_API_TOKEN + GHN_SHOP_ID or Admin > Shipping API Settings).',
          trackingFormat,
          trackingLookupUrl,
          standardEstimateFee: resolvedDest.id === resolvedPick.id ? 25000 : 38000,
          timestamp: nowIso,
        },
      };
    }
    try {
      const ghnLoc = await resolveGhnDistrictAndWard({
        ghnBaseUrl: urls.ghn,
        token: creds.ghnToken,
        provinceName: input.province || resolvedDest.name,
        districtHint: input.district,
        wardHint: input.ward,
        destinationAddress: input.address,
        explicitDistrictId: input.toDistrictId,
        explicitWardCode: input.toWardCode,
        resolvedProvinceId: resolvedDest.id,
        fetchImpl,
      });
      if (!ghnLoc.ok) {
        return {
          httpStatus: 200,
          payload: {
            success: false,
            configured: true,
            carrier: 'GHN',
            carrierName: 'Giao Hang Nhanh (GHN Express)',
            code: ghnLoc.code,
            error: ghnLoc.error,
            standardEstimateFee: resolvedDest.id === resolvedPick.id ? 25000 : 38000,
            trackingFormat,
            trackingLookupUrl,
            timestamp: nowIso,
          },
        };
      }
      const fromDistrictId = Number(input.fromDistrictId) > 0 ? Number(input.fromDistrictId) : creds.ghnFromDistrictId;
      const body: Record<string, any> = {
        service_type_id: Number(input.serviceTypeId) || 2,
        insurance_value: orderValue,
        weight,
        from_district_id: fromDistrictId,
        to_district_id: ghnLoc.districtId,
      };
      if (ghnLoc.wardCode) body.to_ward_code = ghnLoc.wardCode;

      const res = await fetchImpl(`${urls.ghn}/shiip/public-api/v2/shipping-order/fee`, {
        method: 'POST',
        headers: {
          Token: creds.ghnToken,
          ShopId: creds.ghnShopId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      const data: any = await res.json().catch(() => ({}));
      const totalFee = Number(data?.data?.total ?? data?.data?.service_fee ?? 0);
      return {
        httpStatus: 200,
        payload: {
          success: res.ok && data?.code === 200 && totalFee > 0,
          configured: true,
          carrier: 'GHN',
          carrierName: 'Giao Hang Nhanh (GHN Express)',
          source: 'LIVE_GHN_NETWORK_API',
          fee: totalFee,
          insurance_fee: Number(data?.data?.insurance_fee || 0),
          estimated_delivery: '2 - 3 business days',
          data: data?.data || null,
          error: data?.code === 200 ? undefined : data?.message || `GHN HTTP ${res.status}`,
          trackingFormat,
          trackingLookupUrl,
          timestamp: nowIso,
        },
      };
    } catch (err: any) {
      return {
        httpStatus: 502,
        payload: {
          success: false,
          configured: true,
          carrier: 'GHN',
          error: `Network error connecting to GHN: ${err?.message || String(err)}`,
          fallbackFee: 25000,
          timestamp: nowIso,
        },
      };
    }
  }

  // Viettel Post (VTP) with full 63-province mapping
  const trackingFormat = 'VTP{YYMMDD}{6DIGITS} / VT{6DIGITS}VN';
  const trackingLookupUrl = 'https://viettelpost.vn/tra-cuu-hanh-trinh-don-hang?id=';
  if (!creds.vtpToken) {
    return {
      httpStatus: 200,
      payload: {
        success: false,
        configured: false,
        carrier: 'VTP',
        carrierName: 'Viettel Post (VTP)',
        error: 'MISSING_CARRIER_TOKEN',
        message: 'Viettel Post API Token is not configured (set Cloudflare Env VIETTEL_POST_TOKEN or Admin > Shipping API Settings).',
        trackingFormat,
        trackingLookupUrl,
        standardEstimateFee: 28000,
        timestamp: nowIso,
      },
    };
  }
  const resolveVtpDistrictId = async (provinceId: number, districtHint?: string): Promise<number> => {
    try {
      const distRes = await fetchImpl(`${urls.vtp}/v2/categories/listDistrict?provinceId=${provinceId}`, {
        method: 'GET',
        headers: { Token: creds.vtpToken, Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!distRes.ok) return 0;
      const distJson: any = await distRes.json().catch(() => ({}));
      const list = Array.isArray(distJson?.data) ? distJson.data : [];
      if (list.length === 0) return 0;
      const hintNorm = String(districtHint || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[\u0110\u0111]/g, 'd')
        .toLowerCase()
        .replace(/\b(quan|huyen|thi xa|thanh pho|tp|q|h)\b/g, '')
        .replace(/[^a-z0-9]/g, '');
      if (hintNorm) {
        const hit = list.find((item: any) => {
          const nm = String(item?.DISTRICT_NAME || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[\u0110\u0111]/g, 'd')
            .toLowerCase()
            .replace(/\b(quan|huyen|thi xa|thanh pho|tp|q|h)\b/g, '')
            .replace(/[^a-z0-9]/g, '');
          return nm && (nm.includes(hintNorm) || hintNorm.includes(nm));
        });
        if (hit && Number(hit.DISTRICT_ID) > 0) return Number(hit.DISTRICT_ID);
      }
      const firstId = Number(list[0]?.DISTRICT_ID || 0);
      return Number.isFinite(firstId) && firstId > 0 ? firstId : 0;
    } catch {
      return 0;
    }
  };
  try {
    const [senderDistrictId, receiverDistrictId] = await Promise.all([
      resolveVtpDistrictId(resolvedPick.id, creds.senderDistrict),
      resolveVtpDistrictId(resolvedDest.id, input.district),
    ]);
    const vtpPriceBody: Record<string, any> = {
      PRODUCT_WEIGHT: weight,
      PRODUCT_PRICE: orderValue,
      MONEY_COLLECTION: 0,
      ORDER_SERVICE_ADD: '',
      ORDER_SERVICE: 'VCN',
      SENDER_PROVINCE: resolvedPick.id,
      RECEIVER_PROVINCE: resolvedDest.id,
      PRODUCT_TYPE: 'HH',
      NATIONAL_TYPE: 1,
    };
    if (senderDistrictId > 0) vtpPriceBody.SENDER_DISTRICT = senderDistrictId;
    if (receiverDistrictId > 0) vtpPriceBody.RECEIVER_DISTRICT = receiverDistrictId;

    const res = await fetchImpl(`${urls.vtp}/v2/order/getPrice`, {
      method: 'POST',
      headers: { Token: creds.vtpToken, 'Content-Type': 'application/json' },
      body: JSON.stringify(vtpPriceBody),
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && (data?.status === 200 || data?.error === false) && data?.data) {
      return {
        httpStatus: 200,
        payload: {
          success: true,
          configured: true,
          carrier: 'VTP',
          carrierName: 'Viettel Post (VTP)',
          source: 'LIVE_VIETTEL_POST_NETWORK_API',
          fee: Number(data.data.MONEY_TOTAL || data.data.price || 0),
          insurance_fee: Number(data.data.MONEY_FEE_INSURANCE || 0),
          sender_province_id: resolvedPick.id,
          receiver_province_id: resolvedDest.id,
          estimated_delivery: '2 - 4 business days',
          trackingFormat,
          trackingLookupUrl,
          timestamp: nowIso,
        },
      };
    }
    return {
      httpStatus: 200,
      payload: {
        success: false,
        configured: true,
        carrier: 'VTP',
        source: 'LIVE_VIETTEL_POST_NETWORK_API',
        error: data?.message || `Viettel Post HTTP ${res.status}`,
        fallbackFee: 28000,
        trackingFormat,
        trackingLookupUrl,
        timestamp: nowIso,
      },
    };
  } catch (err: any) {
    return {
      httpStatus: 502,
      payload: {
        success: false,
        configured: true,
        carrier: 'VTP',
        error: `Network error connecting to Viettel Post: ${err?.message || String(err)}`,
        fallbackFee: 28000,
        timestamp: nowIso,
      },
    };
  }
}

// ============================================================================
// Live Waybill Creation (GHTK / GHN / Viettel Post)
// ============================================================================
export interface CreateCarrierShipmentInput {
  orderId: string;
  carrier: CarrierCode;
  customerName: string;
  customerPhone: string;
  destinationAddress: string;
  province?: string;
  district?: string;
  ward?: string;
  toDistrictId?: number;
  toWardCode?: string;
  packageWeightGrams?: number;
  codAmountVnd?: number;
  orderValueVnd?: number;
  note?: string;
  items?: Array<{ name: string; quantity: number; weightGrams?: number }>;
}

export interface CreateCarrierShipmentResult {
  success: boolean;
  configured: boolean;
  code?: string;
  error?: string;
  carrier: CarrierCode;
  trackingCode?: string;
  shippingFee?: number;
  source?: string;
  raw?: any;
}

export async function createCarrierShipment(
  env: ShippingCarrierEnv,
  input: CreateCarrierShipmentInput,
  fetchImpl: typeof fetch = fetch
): Promise<CreateCarrierShipmentResult> {
  const creds = await resolveShippingCredentials(env);
  const carrier = normalizeCarrierCode(input.carrier || creds.defaultCarrier);
  const urls = getCarrierBaseUrls(creds.mode);
  const resolvedDest = resolveVietnamProvince(input.province || input.destinationAddress);
  const resolvedPick = resolveVietnamProvince(creds.senderProvince);
  const weightGrams = Math.max(100, Math.round(Number(input.packageWeightGrams || 500)));
  const orderValue = Math.max(0, Math.round(Number(input.orderValueVnd || 0)));
  const codAmount = Math.max(0, Math.round(Number(input.codAmountVnd || 0)));
  const items =
    Array.isArray(input.items) && input.items.length > 0
      ? input.items
      : [{ name: `Order ${input.orderId}`, quantity: 1, weightGrams }];

  if (carrier === 'GHTK') {
    if (!creds.ghtkToken) {
      return {
        success: false,
        configured: false,
        carrier: 'GHTK',
        code: 'MISSING_CARRIER_TOKEN',
        error: 'GHTK API Token is not configured. Add it in Admin > Orders > Shipping API Settings or Cloudflare Secrets (GHTK_API_TOKEN).',
      };
    }
    try {
      const res = await fetchImpl(`${urls.ghtk}/services/shipment/order/?ver=1.5`, {
        method: 'POST',
        headers: { Token: creds.ghtkToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          products: items.map((it) => ({
            name: it.name,
            weight: Number(((it.weightGrams || weightGrams) / 1000).toFixed(2)),
            quantity: it.quantity || 1,
          })),
          order: {
            id: input.orderId,
            pick_name: creds.senderName || 'Universal Mall',
            pick_address: creds.senderAddress || '1 Cau Giay',
            pick_province: creds.senderProvince || 'Ha Noi',
            pick_district: creds.senderDistrict || 'Cau Giay',
            pick_ward: creds.senderWard || 'Dich Vong',
            pick_tel: creds.senderPhone || '0900000000',
            name: input.customerName,
            address: input.destinationAddress,
            province: input.province || resolvedDest.name,
            district: input.district || (resolvedDest.id === 1 ? 'Cau Giay' : 'Quan 1'),
            ward: input.ward || 'Ward 1',
            hamlet: 'Other',
            tel: input.customerPhone,
            is_freeship: 1,
            pick_money: codAmount,
            value: orderValue,
            note: input.note || '',
          },
        }),
        signal: AbortSignal.timeout(8000),
      });
      const data: any = await res.json().catch(() => ({}));
      const trackingCode = String(data?.order?.label || data?.order?.tracking_id || '').trim();
      if (res.ok && data?.success && trackingCode) {
        return {
          success: true,
          configured: true,
          carrier: 'GHTK',
          trackingCode,
          shippingFee: Number(data?.order?.fee || 0),
          source: 'LIVE_GHTK_API',
          raw: data,
        };
      }
      return {
        success: false,
        configured: true,
        carrier: 'GHTK',
        code: 'CARRIER_API_REJECTED',
        error: data?.message || `GHTK rejected shipment creation (HTTP ${res.status}).`,
        raw: data,
      };
    } catch (err: any) {
      const isTimeout =
        err?.name === 'TimeoutError' ||
        err?.name === 'AbortError' ||
        /timeout|timed out|aborted/i.test(String(err?.message || ''));
      return {
        success: false,
        configured: true,
        carrier: 'GHTK',
        code: isTimeout ? 'CARRIER_TIMEOUT' : 'CARRIER_NETWORK_ERROR',
        error: `GHTK connection error: ${err?.message || String(err)}`,
      };
    }
  }

  if (carrier === 'GHN') {
    if (!creds.ghnToken || !creds.ghnShopId) {
      return {
        success: false,
        configured: false,
        carrier: 'GHN',
        code: 'MISSING_CARRIER_TOKEN',
        error: 'GHN API Token and Shop ID are not configured. Update them in Admin > Shipping API Settings or Cloudflare Secrets.',
      };
    }
    try {
      const ghnLoc = await resolveGhnDistrictAndWard({
        ghnBaseUrl: urls.ghn,
        token: creds.ghnToken,
        provinceName: input.province || resolvedDest.name,
        districtHint: input.district,
        wardHint: input.ward,
        destinationAddress: input.destinationAddress,
        explicitDistrictId: input.toDistrictId,
        explicitWardCode: input.toWardCode,
        resolvedProvinceId: resolvedDest.id,
        fetchImpl,
      });
      if (!ghnLoc.ok) {
        return {
          success: false,
          configured: true,
          carrier: 'GHN',
          code: ghnLoc.code,
          error: ghnLoc.error,
        };
      }

      const res = await fetchImpl(`${urls.ghn}/shiip/public-api/v2/shipping-order/create`, {
        method: 'POST',
        headers: {
          Token: creds.ghnToken,
          ShopId: creds.ghnShopId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payment_type_id: codAmount > 0 ? 2 : 1,
          note: input.note || '',
          required_note: 'CHOXEMHANGKHONGTHU',
          client_order_code: input.orderId,
          to_name: input.customerName,
          to_phone: input.customerPhone,
          to_address: input.destinationAddress,
          to_ward_code: ghnLoc.wardCode,
          to_district_id: ghnLoc.districtId,
          cod_amount: codAmount,
          insurance_value: orderValue,
          weight: weightGrams,
          length: 20,
          width: 15,
          height: 10,
          service_type_id: 2,
          items: items.map((it) => ({
            name: it.name,
            quantity: it.quantity || 1,
            weight: it.weightGrams || weightGrams,
          })),
        }),
        signal: AbortSignal.timeout(8000),
      });
      const data: any = await res.json().catch(() => ({}));
      const trackingCode = String(data?.data?.order_code || '').trim();
      if (res.ok && data?.code === 200 && trackingCode) {
        return {
          success: true,
          configured: true,
          carrier: 'GHN',
          trackingCode,
          shippingFee: Number(data?.data?.total_fee || 0),
          source: 'LIVE_GHN_API',
          raw: data,
        };
      }
      return {
        success: false,
        configured: true,
        carrier: 'GHN',
        code: 'CARRIER_API_REJECTED',
        error: data?.message || `GHN rejected shipment creation (HTTP ${res.status}).`,
        raw: data,
      };
    } catch (err: any) {
      const isTimeout =
        err?.name === 'TimeoutError' ||
        err?.name === 'AbortError' ||
        /timeout|timed out|aborted/i.test(String(err?.message || ''));
      return {
        success: false,
        configured: true,
        carrier: 'GHN',
        code: isTimeout ? 'CARRIER_TIMEOUT' : 'CARRIER_NETWORK_ERROR',
        error: `GHN connection error: ${err?.message || String(err)}`,
      };
    }
  }

  // Viettel Post (VTP)
  if (!creds.vtpToken) {
    return {
      success: false,
      configured: false,
      carrier: 'VTP',
      code: 'MISSING_CARRIER_TOKEN',
      error: 'Viettel Post API Token is not configured. Update it in Admin > Shipping API Settings or Cloudflare Secrets.',
    };
  }
  try {
    const senderFullAddress = [creds.senderAddress, creds.senderWard, creds.senderDistrict, creds.senderProvince]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(', ') || 'Cau Giay, Ha Noi';
    const receiverFullAddress = [input.destinationAddress, input.ward, input.district, input.province || resolvedDest.name]
      .map((s) => String(s || '').trim())
      .filter((s, idx, arr) => Boolean(s) && (idx === 0 || !arr[0].toLowerCase().includes(s.toLowerCase())))
      .join(', ');
    const res = await fetchImpl(`${urls.vtp}/v2/order/createOrderNlp`, {
      method: 'POST',
      headers: { Token: creds.vtpToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ORDER_NUMBER: input.orderId,
        SENDER_FULLNAME: creds.senderName || 'Universal Mall',
        SENDER_ADDRESS: senderFullAddress,
        SENDER_PHONE: creds.senderPhone || '0900000000',
        SENDER_PROVINCE: resolvedPick.id,
        RECEIVER_FULLNAME: input.customerName,
        RECEIVER_ADDRESS: receiverFullAddress || input.destinationAddress,
        RECEIVER_PHONE: input.customerPhone,
        RECEIVER_PROVINCE: resolvedDest.id,
        PRODUCT_NAME: items.map((i) => i.name).join(', ').slice(0, 180),
        PRODUCT_QUANTITY: items.reduce((acc, i) => acc + (i.quantity || 1), 0),
        PRODUCT_PRICE: orderValue,
        PRODUCT_WEIGHT: weightGrams,
        PRODUCT_TYPE: 'HH',
        ORDER_PAYMENT: codAmount > 0 ? 3 : 1,
        ORDER_SERVICE: 'VCN',
        ORDER_SERVICE_ADD: '',
        MONEY_COLLECTION: codAmount,
        ORDER_NOTE: input.note || '',
      }),
      signal: AbortSignal.timeout(8000),
    });
    const data: any = await res.json().catch(() => ({}));
    const trackingCode = String(data?.data?.ORDER_NUMBER || data?.data?.TRACKING_NUMBER || '').trim();
    if (res.ok && (data?.status === 200 || data?.error === false) && trackingCode) {
      return {
        success: true,
        configured: true,
        carrier: 'VTP',
        trackingCode,
        shippingFee: Number(data?.data?.MONEY_TOTAL || 0),
        source: 'LIVE_VIETTEL_POST_API',
        raw: data,
      };
    }
    return {
      success: false,
      configured: true,
      carrier: 'VTP',
      code: 'CARRIER_API_REJECTED',
      error: data?.message || `Viettel Post rejected shipment creation (HTTP ${res.status}).`,
      raw: data,
    };
  } catch (err: any) {
    const isTimeout =
      err?.name === 'TimeoutError' ||
      err?.name === 'AbortError' ||
      /timeout|timed out|aborted/i.test(String(err?.message || ''));
    return {
      success: false,
      configured: true,
      carrier: 'VTP',
      code: isTimeout ? 'CARRIER_TIMEOUT' : 'CARRIER_NETWORK_ERROR',
      error: `Viettel Post connection error: ${err?.message || String(err)}`,
    };
  }
}

export async function pingConfiguredShippingCarriers(
  env: ShippingCarrierEnv,
  fetchImpl: typeof fetch = fetch
): Promise<{
  success: boolean;
  configuredCarriers: CarrierCode[];
  results: Array<{ carrier: CarrierCode; ok: boolean; statusText: string }>;
}> {
  const creds = await resolveShippingCredentials(env);
  const configured: CarrierCode[] = [];
  if (creds.ghtkToken) configured.push('GHTK');
  if (creds.ghnToken && creds.ghnShopId) configured.push('GHN');
  if (creds.vtpToken) configured.push('VTP');

  if (configured.length === 0) {
    return { success: false, configuredCarriers: [], results: [] };
  }

  const results = await Promise.all(
    configured.map(async (carrier) => {
      const feeRes = await calculateCarrierFee(
        env,
        {
          carrier,
          province: 'Ha Noi',
          district: 'Cau Giay',
          ward: 'Dich Vong',
          toDistrictId: 1485,
          toWardCode: '1A0607',
          weightGrams: 500,
          orderValueVnd: 100000,
        },
        fetchImpl
      );
      const ok = Boolean(feeRes.payload?.success);
      return {
        carrier,
        ok,
        statusText: ok
          ? `${carrier}: OK (sample fee ${Number(feeRes.payload.fee || 0).toLocaleString('en-US')} VND)`
          : `${carrier}: ${feeRes.payload?.error || 'Token authentication error'}`,
      };
    })
  );

  return {
    success: results.some((r) => r.ok),
    configuredCarriers: configured,
    results,
  };
}
