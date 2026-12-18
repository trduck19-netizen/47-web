/**
 * Marketplace Service (Digital E-Commerce Platform - Seller MVP Foundation)
 * Handles encryption, batch validation, stock lifecycle, seller permission checks,
 * atomic Core transactions, and dispute resolutions.
 */

import {
  HOLIDAY_PRESET_IDS,
  HolidayScheduleMode,
  isHolidayPresetId,
  evaluateAdminHolidayGate,
  resolveEffectiveStorefrontPresetId,
} from '../../src/components/seller/storefrontThemes';

export { evaluateAdminHolidayGate, resolveEffectiveStorefrontPresetId };

export interface SellerRecord {
  id: string;
  owner_member_id: string;
  name: string;
  slug: string;
  contact_phone?: string;
  bank_name?: string;
  bank_account?: string;
  bank_account_name?: string;
  avatar_url?: string;
  cover_url?: string;
  description?: string;
  support_hours: string;
  warranty_policy?: string;
  refund_policy?: string;
  status: 'PENDING' | 'DORMANT' | 'TRIAL' | 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | 'REJECTED';
  reject_reason?: string;
  request_info_note?: string;
  is_vacation: number;
  trial_product_limit: number;
  trial_order_max: number;
  is_auto_provisioned?: number;
  trial_clock_started_at?: string | null;
  expires_at?: string | null;
  max_products_override?: number | null;
  max_images_per_product_override?: number | null;
  promo_abuse_strikes?: number;
  promo_extension_banned?: number;
  reputation_score: number;
  pending_balance_core: number;
  available_balance_core?: number;
  withdrawn_balance_core?: number;
  banner_preset?: string | null;
  pinned_notice?: string | null;
  holiday_opt_in?: number | boolean | null;
  holiday_fx_enabled?: number | boolean | null;
  holiday_preset?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
}

export interface SellerProductRecord {
  id: string;
  seller_id: string;
  game_slug: string;
  game_name?: string;
  name: string;
  cover_url: string;
  description?: string;
  price_core: number;
  original_price_core?: number;
  ceiling_price_core?: number;
  warranty_type: string;
  warranty_hours: number;
  delivery_type: 'AUTO' | 'MANUAL';
  low_stock_threshold: number;
  status: 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  reject_reason?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
}

export interface SellerCodeRecord {
  id: string;
  seller_id: string;
  product_id: string;
  code_encrypted: string;
  code_hash?: string;
  status: 'IN_STOCK' | 'RESERVED' | 'SOLD' | 'REPORTED' | 'RECALLED';
  order_id?: string;
  batch_id?: string;
  sold_at?: string;
  reported_at?: string;
  recalled_at?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
}

export interface SellerOrderRecord {
  id: string;
  order_code: string;
  buyer_member_id: string;
  buyer_name?: string;
  buyer_email?: string;
  seller_id: string;
  product_id: string;
  product_name: string;
  game_slug?: string;
  code_id?: string;
  delivered_code?: string;
  price_core: number;
  status: 'PENDING_PAYMENT' | 'PAID' | 'DELIVERED' | 'REPORTED' | 'REFUNDED' | 'CANCELLED';
  report_reason?: string;
  report_note?: string;
  reported_at?: string;
  resolution_type?: 'REPLACE_CODE' | 'REFUND_CORE';
  resolution_note?: string;
  resolved_at?: string;
  replacement_code_id?: string;
  replacement_code?: string;
  expires_at?: string;
  created_at: string;
  updated_at: string;
}

// SHA-256 hash of product code for deduplication
export async function hashCode(code: string): Promise<string> {
  const clean = code.trim();
  const encoder = new TextEncoder();
  const data = encoder.encode(clean);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Encrypt product code using Web Crypto AES-GCM (Rule 10.2 Fail-Closed: no static fallback keys)
export async function encryptCode(code: string, secretKeyStr?: string): Promise<string> {
  const effectiveKey = typeof secretKeyStr === 'string' ? secretKeyStr.trim() : '';
  if (effectiveKey.length < 16) {
    throw new Error('SERVER_CONFIG_ERROR: Missing valid MARKETPLACE_CODE_KEY encryption key (>= 16 chars).');
  }

  const clean = code.trim();
  if (!clean) {
    throw new Error('Product code cannot be empty.');
  }

  const encoder = new TextEncoder();
  const data = encoder.encode(clean);
  const keyData = encoder.encode(effectiveKey.padEnd(32, '0').slice(0, 32));
  const cryptoKey = await crypto.subtle.importKey('raw', keyData, { name: 'AES-GCM' }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, data);
  
  // Combine IV and ciphertext into hex string prefixed with enc_v1
  const ivHex = Array.from(iv).map((b) => b.toString(16).padStart(2, '0')).join('');
  const encryptedArray = Array.from(new Uint8Array(encrypted));
  const cipherHex = encryptedArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `enc_v1:${ivHex}:${cipherHex}`;
}

// Decrypt product code via AES-GCM (Rule 10.2 Fail-Closed: no static fallback keys)
export async function decryptCode(cipherText: string, secretKeyStr?: string): Promise<string> {
  const effectiveKey = typeof secretKeyStr === 'string' ? secretKeyStr.trim() : '';
  if (effectiveKey.length < 16) {
    throw new Error('SERVER_CONFIG_ERROR: Missing valid MARKETPLACE_CODE_KEY decryption key (>= 16 chars).');
  }

  if (!cipherText || typeof cipherText !== 'string') {
    throw new Error('Invalid encrypted payload.');
  }

  if (!cipherText.startsWith('enc_v1:')) {
    throw new Error('Invalid or unsupported encryption format.');
  }

  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid enc_v1 ciphertext structure.');
  }

  const ivHex = parts[1];
  const cipherHex = parts[2];
  const ivMatches = ivHex.match(/.{1,2}/g);
  const cipherMatches = cipherHex.match(/.{1,2}/g);

  if (!ivMatches || !cipherMatches) {
    throw new Error('Corrupted encrypted hex payload.');
  }

  const iv = new Uint8Array(ivMatches.map((byte) => parseInt(byte, 16)));
  const cipherBytes = new Uint8Array(cipherMatches.map((byte) => parseInt(byte, 16)));
  const encoder = new TextEncoder();
  const keyData = encoder.encode(effectiveKey.padEnd(32, '0').slice(0, 32));
  const cryptoKey = await crypto.subtle.importKey('raw', keyData, { name: 'AES-GCM' }, false, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cryptoKey, cipherBytes);
  return new TextDecoder().decode(decrypted);
}

// Partially mask product code to protect secrets
export function maskCode(code: string): string {
  const clean = code.trim();
  if (clean.length <= 4) return '••••••';
  if (clean.length <= 8) return clean.slice(0, 2) + '••••' + clean.slice(-2);
  return clean.slice(0, 3) + '••••••' + clean.slice(-3);
}

// Verify member access permissions for a Shop
export async function verifySellerAccess(
  db: D1Database,
  memberId: string,
  sellerId: string,
  requiredRole: 'ANY' | 'MANAGE_STOCK' | 'OWNER' = 'ANY'
): Promise<{ allowed: boolean; role?: 'OWNER' | 'MANAGE_STOCK' | 'VIEW_ORDERS'; seller?: SellerRecord; error?: string }> {
  // 1. Check if caller is Owner
  const seller = await db
    .prepare("SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1")
    .bind(sellerId)
    .first<SellerRecord>();

  if (!seller) {
    return { allowed: false, error: 'Shop does not exist or has been deleted.' };
  }

  if (seller.owner_member_id === memberId) {
    return { allowed: true, role: 'OWNER', seller };
  }

  if (requiredRole === 'OWNER') {
    return { allowed: false, error: 'Only the shop owner can perform this action.' };
  }

  // 2. Check sub-account
  const sub = await db
    .prepare("SELECT * FROM seller_subaccounts WHERE seller_id = ? AND member_id = ? LIMIT 1")
    .bind(sellerId, memberId)
    .first<any>();

  if (!sub) {
    return { allowed: false, error: 'You do not have permission to access this shop.' };
  }

  if (requiredRole === 'MANAGE_STOCK' && sub.role !== 'MANAGE_STOCK') {
    return { allowed: false, error: 'Sub-account requires inventory management permission (MANAGE_STOCK).' };
  }

  return { allowed: true, role: sub.role, seller };
}

// Marketplace configuration, TRIAL quotas & Phase 2 settings (Real money, Fees, Escrow Hold, Withdrawals)
export type SellerPortalThemePreset = 'shopee_orange' | 'enterprise_indigo' | 'emerald_fintech' | 'royal_violet';

export function sanitizeSellerPortalThemePreset(raw: unknown): SellerPortalThemePreset {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'enterprise_indigo' || v === 'emerald_fintech' || v === 'royal_violet' || v === 'shopee_orange') {
    return v;
  }
  return 'shopee_orange';
}

export interface PromoTierDaysConfig {
  tier1: number;
  tier2: number;
  tier3: number;
  tier4: number;
  tier5: number;
}

export const DEFAULT_PROMO_TIER_DAYS: PromoTierDaysConfig = {
  tier1: 3,
  tier2: 5,
  tier3: 7,
  tier4: 10,
  tier5: 14,
};

export function sanitizePromoTierDays(raw: unknown, fallback: PromoTierDaysConfig = DEFAULT_PROMO_TIER_DAYS): PromoTierDaysConfig {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const pick = (key: keyof PromoTierDaysConfig): number => {
    const val = src[key];
    if (val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val))) {
      return Math.min(60, Math.max(1, Math.round(Number(val))));
    }
    return fallback[key];
  };
  return {
    tier1: pick('tier1'),
    tier2: pick('tier2'),
    tier3: pick('tier3'),
    tier4: pick('tier4'),
    tier5: pick('tier5'),
  };
}

export interface MarketplaceConfig {
  default_trial_product_limit: number;
  default_trial_max_images: number;
  default_trial_order_max: number;
  default_trial_initial_days: number;
  trial_extended_threshold_days: number;
  trial_extended_product_limit: number;
  trial_extended_max_images: number;
  default_active_product_limit: number;
  default_active_max_images: number;
  promo_max_cap_days: number;
  auto_provision_default_shop_on_register: boolean;
  promo_auto_approve_enabled: boolean;
  promo_daily_submit_limit: number;
  promo_min_pass_score: number;
  promo_audit_hours: number;
  promo_max_strikes: number;
  promo_max_shops_per_author: number;
  promo_tier_days: PromoTierDaysConfig;
  batch_freeze_error_rate: number;
  min_batch_size_for_freeze: number;
  // Phase 2
  hold_hours: number; // Default 168 hours (7 days)
  fee_rate: number; // Default 0.05 (5%)
  withdraw_approval_threshold_core: number; // Default 500 Core
  test_seller_ids: string[]; // Pilot shops authorized for real-money QR sales
  max_rejected_disputes_30d: number; // 30-day rejected dispute threshold for abuse flagging (default 3)
  // Internal cross-shop affiliate/reseller settings (configurable in Admin)
  affiliate_enabled: boolean; // Default true
  affiliate_digital_fee_pct: number; // Default 5 (%)
  affiliate_physical_fee_pct: number; // Default 2 (%)
  affiliate_auto_pause_on_loss: boolean; // Default true
  affiliate_require_admin_approval: boolean; // Default true (Admin approval required upfront)
  affiliate_max_markup_pct: number; // Default 500 (%)
  affiliate_rate_limit_rpm: number; // Default 600 req/min/key-pair
  // Per-shop Direct SePay Gateway (DIRECT_SEPAY — default 0% fee + postpaid fee debt support)
  direct_sepay_global_enabled: boolean; // Default true
  direct_sepay_fee_pct: number; // Default 0 (%) — zero commission on direct SePay orders
  direct_sepay_debt_limit_core: number; // Default 500,000 Core when fee pct > 0
  // Standalone Seller Portal (/seller & /en/seller) — Admin theme customization
  seller_portal_theme_preset: SellerPortalThemePreset; // Default 'shopee_orange' (#ee4d2d)
  seller_portal_allow_dark_mode: boolean; // Default true
  seller_portal_banner_vi: string; // Pinned banner notice for /seller (VI)
  seller_portal_banner_en: string; // Pinned banner notice for /en/seller (EN)
  // Minimum order / billing cycle amount required to earn Trust Score points (Section 516)
  trust_min_order_core: number; // Default 10,000 Core
  trust_daily_billing_min_vnd: number; // Default 10,000 VND
  // Platform-wide Holiday Theme Policy & Schedule (Section 518)
  holiday_themes_enabled: boolean; // Master toggle enabling platform holiday themes
  holiday_schedule_mode: HolidayScheduleMode; // 'always' | 'scheduled' | 'off'
  holiday_active_from: string; // ISO datetime or ''
  holiday_active_until: string; // ISO datetime or ''
  holiday_allowed_presets: string[]; // Allowed holiday preset slugs
  // Per-shop Direct MoMo Gateway (MOMO_DIRECT — default 0% platform fee, gateway fees borne by shop)
  direct_momo_global_enabled: boolean;
  momo_estimated_fee_pct: number;
  // Per-shop Direct Crypto (CRYPTO_DIRECT) & Alipay (ALIPAY_DIRECT) Gateways
  direct_crypto_global_enabled: boolean;
  crypto_estimated_fee_pct: number;
  direct_alipay_global_enabled: boolean;
  alipay_estimated_fee_pct: number;
  // Automatic shop approval mode (SUPER_ADMIN only — default OFF, target TRIAL)
  auto_approve_seller_enabled: boolean;
  auto_approve_seller_target_status: 'TRIAL' | 'ACTIVE';
  // Platform Wallet kill-switch (Core Wallet — default OFF Fail-Closed)
  platform_wallet_enabled: boolean;
  // Direct Cross-Shop Affiliate Settlement 0% platform fee (default ON when Platform Wallet is OFF)
  affiliate_direct_settlement_enabled?: boolean;
  // Guide Portal Protection Window callout & hour limits (default OFF — digital-first)
  guide_protection_window_enabled: boolean;
  guide_digital_protection_hours: number;
  guide_physical_protection_hours: number;
  // Admin MCP 6 write tools emergency kill-switch (SUPER_ADMIN only — default ON)
  admin_mcp_write_enabled: boolean;
  // Edge Active Defense cooldown-gated Telegram Admin alert toggle (SUPER_ADMIN only — default ON)
  active_defense_telegram_alerts_enabled: boolean;
}

export const DEFAULT_MARKETPLACE_CONFIG: MarketplaceConfig = {
  default_trial_product_limit: 5,
  default_trial_max_images: 4,
  default_trial_order_max: 0,
  default_trial_initial_days: 7,
  trial_extended_threshold_days: 30,
  trial_extended_product_limit: 20,
  trial_extended_max_images: 9,
  default_active_product_limit: 0,
  default_active_max_images: 10,
  promo_max_cap_days: 60,
  auto_provision_default_shop_on_register: true,
  promo_auto_approve_enabled: true,
  promo_daily_submit_limit: 5,
  promo_min_pass_score: 40,
  promo_audit_hours: 48,
  promo_max_strikes: 3,
  promo_max_shops_per_author: 2,
  promo_tier_days: { ...DEFAULT_PROMO_TIER_DAYS },
  batch_freeze_error_rate: 0.25,
  min_batch_size_for_freeze: 5,
  hold_hours: 168,
  fee_rate: 0.05,
  withdraw_approval_threshold_core: 500,
  test_seller_ids: [], // Fail-closed: empty default in source code (configured via D1)
  max_rejected_disputes_30d: 3,
  affiliate_enabled: true,
  affiliate_digital_fee_pct: 5,
  affiliate_physical_fee_pct: 2,
  affiliate_auto_pause_on_loss: true,
  affiliate_require_admin_approval: true,
  affiliate_max_markup_pct: 500,
  affiliate_rate_limit_rpm: 600,
  direct_sepay_global_enabled: true,
  direct_sepay_fee_pct: 0,
  direct_sepay_debt_limit_core: 500000,
  seller_portal_theme_preset: 'shopee_orange',
  seller_portal_allow_dark_mode: true,
  seller_portal_banner_vi: '',
  seller_portal_banner_en: '',
  trust_min_order_core: 10000,
  trust_daily_billing_min_vnd: 10000,
  holiday_themes_enabled: true,
  holiday_schedule_mode: 'always',
  holiday_active_from: '',
  holiday_active_until: '',
  holiday_allowed_presets: [...HOLIDAY_PRESET_IDS],
  direct_momo_global_enabled: true,
  momo_estimated_fee_pct: 1.5,
  direct_crypto_global_enabled: true,
  crypto_estimated_fee_pct: 0.5,
  direct_alipay_global_enabled: true,
  alipay_estimated_fee_pct: 2.9,
  auto_approve_seller_enabled: false,
  auto_approve_seller_target_status: 'TRIAL',
  platform_wallet_enabled: false,
  affiliate_direct_settlement_enabled: true,
  guide_protection_window_enabled: false,
  guide_digital_protection_hours: 48,
  guide_physical_protection_hours: 168,
  admin_mcp_write_enabled: true,
  active_defense_telegram_alerts_enabled: true,
};

// Phase 2 entity interfaces
export interface SellerParentOrderRecord {
  id: string;
  parent_order_code: string;
  buyer_member_id: string;
  buyer_email?: string;
  total_amount: number;
  payment_method: 'CORE' | 'QR_SEPAY' | 'MOMO_DIRECT' | 'ZALOPAY_DIRECT' | 'VNPAY_DIRECT' | 'CRYPTO_DIRECT' | 'ALIPAY_DIRECT';
  status: 'PENDING_PAYMENT' | 'PARTIALLY_PAID' | 'PAID' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
  expires_at: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
}

export interface SellerLedgerRecord {
  id: string;
  seller_id: string;
  order_id?: string | null;
  type: 'HOLD' | 'RELEASE' | 'FEE' | 'WITHDRAW' | 'REFUND' | 'ADJUST';
  amount_core: number;
  balance_held_after: number;
  balance_available_after: number;
  balance_withdrawn_after: number;
  actor: string;
  reason: string;
  created_at: string;
}

export interface SellerWithdrawalRecord {
  id: string;
  seller_id: string;
  amount_core: number;
  bank_name: string;
  bank_account: string;
  bank_account_name: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID';
  requested_by: string;
  reviewed_by?: string;
  review_note?: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
}

export interface ReconciliationRunRecord {
  id: string;
  run_date: string;
  total_orders: number;
  total_sepay_transactions: number;
  total_ledger_lines: number;
  matched_count: number;
  exception_count: number;
  status: 'COMPLETED' | 'COMPLETED_WITH_EXCEPTIONS';
  created_at: string;
}

export interface ReconciliationExceptionRecord {
  id: string;
  run_id: string;
  source: 'ORDERS' | 'SEPAY' | 'LEDGER';
  reference_id: string;
  expected_amount: number;
  actual_amount: number;
  suggested_cause: string;
  status: 'OPEN' | 'RESOLVED';
  resolved_by?: string;
  resolved_note?: string;
  created_at: string;
  updated_at: string;
}

export type MarketplaceConfigReadResult =
  | { ok: true; status: 'OK' | 'UNINITIALIZED'; config: MarketplaceConfig }
  | { ok: false; status: 'READ_ERROR' | 'CORRUPT_DATA'; error: string };

function normalizeMarketplaceConfigObject(parsed: any): MarketplaceConfig {
  const testIds = Array.isArray(parsed.test_seller_ids)
    ? parsed.test_seller_ids.map((s: any) => String(s).trim()).filter(Boolean)
    : (typeof parsed.test_seller_ids === 'string'
        ? parsed.test_seller_ids.split(',').map((s: string) => s.trim()).filter(Boolean)
        : DEFAULT_MARKETPLACE_CONFIG.test_seller_ids);

  return {
    default_trial_product_limit:
      parsed.default_trial_product_limit !== undefined && Number.isFinite(Number(parsed.default_trial_product_limit))
        ? Math.min(1000, Math.max(1, Math.round(Number(parsed.default_trial_product_limit))))
        : DEFAULT_MARKETPLACE_CONFIG.default_trial_product_limit,
    default_trial_max_images:
      parsed.default_trial_max_images !== undefined && Number.isFinite(Number(parsed.default_trial_max_images))
        ? Math.min(10, Math.max(1, Math.round(Number(parsed.default_trial_max_images))))
        : DEFAULT_MARKETPLACE_CONFIG.default_trial_max_images,
    default_trial_order_max:
      parsed.default_trial_order_max !== undefined && Number.isFinite(Number(parsed.default_trial_order_max)) && Number(parsed.default_trial_order_max) >= 0
        ? Math.round(Number(parsed.default_trial_order_max))
        : DEFAULT_MARKETPLACE_CONFIG.default_trial_order_max,
    default_trial_initial_days:
      parsed.default_trial_initial_days !== undefined && Number.isFinite(Number(parsed.default_trial_initial_days))
        ? Math.min(365, Math.max(1, Math.round(Number(parsed.default_trial_initial_days))))
        : DEFAULT_MARKETPLACE_CONFIG.default_trial_initial_days,
    trial_extended_threshold_days:
      parsed.trial_extended_threshold_days !== undefined && Number.isFinite(Number(parsed.trial_extended_threshold_days))
        ? Math.min(365, Math.max(1, Math.round(Number(parsed.trial_extended_threshold_days))))
        : DEFAULT_MARKETPLACE_CONFIG.trial_extended_threshold_days,
    trial_extended_product_limit:
      parsed.trial_extended_product_limit !== undefined && Number.isFinite(Number(parsed.trial_extended_product_limit))
        ? Math.min(5000, Math.max(1, Math.round(Number(parsed.trial_extended_product_limit))))
        : DEFAULT_MARKETPLACE_CONFIG.trial_extended_product_limit,
    trial_extended_max_images:
      parsed.trial_extended_max_images !== undefined && Number.isFinite(Number(parsed.trial_extended_max_images))
        ? Math.min(10, Math.max(1, Math.round(Number(parsed.trial_extended_max_images))))
        : DEFAULT_MARKETPLACE_CONFIG.trial_extended_max_images,
    default_active_product_limit:
      parsed.default_active_product_limit !== undefined && Number.isFinite(Number(parsed.default_active_product_limit)) && Number(parsed.default_active_product_limit) >= 0
        ? Math.min(10000, Math.round(Number(parsed.default_active_product_limit)))
        : DEFAULT_MARKETPLACE_CONFIG.default_active_product_limit,
    default_active_max_images:
      parsed.default_active_max_images !== undefined && Number.isFinite(Number(parsed.default_active_max_images))
        ? Math.min(10, Math.max(1, Math.round(Number(parsed.default_active_max_images))))
        : DEFAULT_MARKETPLACE_CONFIG.default_active_max_images,
    promo_max_cap_days:
      parsed.promo_max_cap_days !== undefined && Number.isFinite(Number(parsed.promo_max_cap_days))
        ? Math.min(365, Math.max(7, Math.round(Number(parsed.promo_max_cap_days))))
        : DEFAULT_MARKETPLACE_CONFIG.promo_max_cap_days,
    auto_provision_default_shop_on_register:
      typeof parsed.auto_provision_default_shop_on_register === 'boolean'
        ? parsed.auto_provision_default_shop_on_register
        : DEFAULT_MARKETPLACE_CONFIG.auto_provision_default_shop_on_register,
    promo_auto_approve_enabled:
      typeof parsed.promo_auto_approve_enabled === 'boolean'
        ? parsed.promo_auto_approve_enabled
        : DEFAULT_MARKETPLACE_CONFIG.promo_auto_approve_enabled,
    promo_daily_submit_limit:
      parsed.promo_daily_submit_limit !== undefined && Number.isFinite(Number(parsed.promo_daily_submit_limit))
        ? Math.min(50, Math.max(1, Math.round(Number(parsed.promo_daily_submit_limit))))
        : DEFAULT_MARKETPLACE_CONFIG.promo_daily_submit_limit,
    promo_min_pass_score:
      parsed.promo_min_pass_score !== undefined && Number.isFinite(Number(parsed.promo_min_pass_score))
        ? Math.min(95, Math.max(10, Math.round(Number(parsed.promo_min_pass_score))))
        : DEFAULT_MARKETPLACE_CONFIG.promo_min_pass_score,
    promo_audit_hours:
      parsed.promo_audit_hours !== undefined && Number.isFinite(Number(parsed.promo_audit_hours))
        ? Math.min(720, Math.max(1, Math.round(Number(parsed.promo_audit_hours))))
        : DEFAULT_MARKETPLACE_CONFIG.promo_audit_hours,
    promo_max_strikes:
      parsed.promo_max_strikes !== undefined && Number.isFinite(Number(parsed.promo_max_strikes))
        ? Math.min(20, Math.max(1, Math.round(Number(parsed.promo_max_strikes))))
        : DEFAULT_MARKETPLACE_CONFIG.promo_max_strikes,
    promo_max_shops_per_author:
      parsed.promo_max_shops_per_author !== undefined && Number.isFinite(Number(parsed.promo_max_shops_per_author))
        ? Math.min(20, Math.max(1, Math.round(Number(parsed.promo_max_shops_per_author))))
        : DEFAULT_MARKETPLACE_CONFIG.promo_max_shops_per_author,
    promo_tier_days: sanitizePromoTierDays(parsed.promo_tier_days, DEFAULT_MARKETPLACE_CONFIG.promo_tier_days),
    batch_freeze_error_rate: typeof parsed.batch_freeze_error_rate === 'number'
      ? parsed.batch_freeze_error_rate
      : (parseFloat(parsed.batch_freeze_error_rate) || DEFAULT_MARKETPLACE_CONFIG.batch_freeze_error_rate),
    min_batch_size_for_freeze: Number(parsed.min_batch_size_for_freeze) || DEFAULT_MARKETPLACE_CONFIG.min_batch_size_for_freeze,
    hold_hours: Number(parsed.hold_hours) >= 0 ? Number(parsed.hold_hours) : DEFAULT_MARKETPLACE_CONFIG.hold_hours,
    fee_rate: typeof parsed.fee_rate === 'number' ? parsed.fee_rate : (parseFloat(parsed.fee_rate) >= 0 ? parseFloat(parsed.fee_rate) : DEFAULT_MARKETPLACE_CONFIG.fee_rate),
    withdraw_approval_threshold_core: Number(parsed.withdraw_approval_threshold_core) >= 0 ? Number(parsed.withdraw_approval_threshold_core) : DEFAULT_MARKETPLACE_CONFIG.withdraw_approval_threshold_core,
    test_seller_ids: testIds,
    max_rejected_disputes_30d: Number(parsed.max_rejected_disputes_30d) > 0 ? Number(parsed.max_rejected_disputes_30d) : DEFAULT_MARKETPLACE_CONFIG.max_rejected_disputes_30d,
    affiliate_enabled: typeof parsed.affiliate_enabled === 'boolean'
      ? parsed.affiliate_enabled
      : DEFAULT_MARKETPLACE_CONFIG.affiliate_enabled,
    affiliate_digital_fee_pct: parsed.affiliate_digital_fee_pct !== undefined && Number.isFinite(Number(parsed.affiliate_digital_fee_pct))
      ? Math.min(50, Math.max(0, Number(parsed.affiliate_digital_fee_pct)))
      : DEFAULT_MARKETPLACE_CONFIG.affiliate_digital_fee_pct,
    affiliate_physical_fee_pct: parsed.affiliate_physical_fee_pct !== undefined && Number.isFinite(Number(parsed.affiliate_physical_fee_pct))
      ? Math.min(50, Math.max(0, Number(parsed.affiliate_physical_fee_pct)))
      : DEFAULT_MARKETPLACE_CONFIG.affiliate_physical_fee_pct,
    affiliate_auto_pause_on_loss: typeof parsed.affiliate_auto_pause_on_loss === 'boolean'
      ? parsed.affiliate_auto_pause_on_loss
      : DEFAULT_MARKETPLACE_CONFIG.affiliate_auto_pause_on_loss,
    affiliate_require_admin_approval: typeof parsed.affiliate_require_admin_approval === 'boolean'
      ? parsed.affiliate_require_admin_approval
      : DEFAULT_MARKETPLACE_CONFIG.affiliate_require_admin_approval,
    affiliate_max_markup_pct: parsed.affiliate_max_markup_pct !== undefined && Number.isFinite(Number(parsed.affiliate_max_markup_pct))
      ? Math.min(2000, Math.max(0, Number(parsed.affiliate_max_markup_pct)))
      : DEFAULT_MARKETPLACE_CONFIG.affiliate_max_markup_pct,
    affiliate_rate_limit_rpm: parsed.affiliate_rate_limit_rpm !== undefined && Number.isFinite(Number(parsed.affiliate_rate_limit_rpm))
      ? Math.min(6000, Math.max(10, Math.round(Number(parsed.affiliate_rate_limit_rpm))))
      : DEFAULT_MARKETPLACE_CONFIG.affiliate_rate_limit_rpm,
    direct_sepay_global_enabled: typeof parsed.direct_sepay_global_enabled === 'boolean'
      ? parsed.direct_sepay_global_enabled
      : DEFAULT_MARKETPLACE_CONFIG.direct_sepay_global_enabled,
    direct_sepay_fee_pct: parsed.direct_sepay_fee_pct !== undefined && Number.isFinite(Number(parsed.direct_sepay_fee_pct))
      ? Math.min(50, Math.max(0, Number(parsed.direct_sepay_fee_pct)))
      : DEFAULT_MARKETPLACE_CONFIG.direct_sepay_fee_pct,
    direct_sepay_debt_limit_core: parsed.direct_sepay_debt_limit_core !== undefined && Number.isFinite(Number(parsed.direct_sepay_debt_limit_core))
      ? Math.max(0, Math.round(Number(parsed.direct_sepay_debt_limit_core)))
      : DEFAULT_MARKETPLACE_CONFIG.direct_sepay_debt_limit_core,
    seller_portal_theme_preset: sanitizeSellerPortalThemePreset(parsed.seller_portal_theme_preset),
    seller_portal_allow_dark_mode: typeof parsed.seller_portal_allow_dark_mode === 'boolean'
      ? parsed.seller_portal_allow_dark_mode
      : DEFAULT_MARKETPLACE_CONFIG.seller_portal_allow_dark_mode,
    seller_portal_banner_vi: typeof parsed.seller_portal_banner_vi === 'string'
      ? parsed.seller_portal_banner_vi.trim().slice(0, 300)
      : DEFAULT_MARKETPLACE_CONFIG.seller_portal_banner_vi,
    seller_portal_banner_en: typeof parsed.seller_portal_banner_en === 'string'
      ? parsed.seller_portal_banner_en.trim().slice(0, 300)
      : DEFAULT_MARKETPLACE_CONFIG.seller_portal_banner_en,
    trust_min_order_core: parsed.trust_min_order_core !== undefined && Number.isFinite(Number(parsed.trust_min_order_core))
      ? Math.min(10000000, Math.max(0, Math.round(Number(parsed.trust_min_order_core))))
      : DEFAULT_MARKETPLACE_CONFIG.trust_min_order_core,
    trust_daily_billing_min_vnd: parsed.trust_daily_billing_min_vnd !== undefined && Number.isFinite(Number(parsed.trust_daily_billing_min_vnd))
      ? Math.min(10000000, Math.max(0, Math.round(Number(parsed.trust_daily_billing_min_vnd))))
      : DEFAULT_MARKETPLACE_CONFIG.trust_daily_billing_min_vnd,
    holiday_themes_enabled: typeof parsed.holiday_themes_enabled === 'boolean'
      ? parsed.holiday_themes_enabled
      : DEFAULT_MARKETPLACE_CONFIG.holiday_themes_enabled,
    holiday_schedule_mode:
      parsed.holiday_schedule_mode === 'scheduled' || parsed.holiday_schedule_mode === 'off'
        ? parsed.holiday_schedule_mode
        : 'always',
    holiday_active_from: typeof parsed.holiday_active_from === 'string'
      ? parsed.holiday_active_from.trim().slice(0, 40)
      : DEFAULT_MARKETPLACE_CONFIG.holiday_active_from,
    holiday_active_until: typeof parsed.holiday_active_until === 'string'
      ? parsed.holiday_active_until.trim().slice(0, 40)
      : DEFAULT_MARKETPLACE_CONFIG.holiday_active_until,
    holiday_allowed_presets: Array.isArray(parsed.holiday_allowed_presets)
      ? parsed.holiday_allowed_presets.filter((p: any) => isHolidayPresetId(String(p)))
      : [...DEFAULT_MARKETPLACE_CONFIG.holiday_allowed_presets],
    direct_momo_global_enabled: typeof parsed.direct_momo_global_enabled === 'boolean'
      ? parsed.direct_momo_global_enabled
      : DEFAULT_MARKETPLACE_CONFIG.direct_momo_global_enabled,
    momo_estimated_fee_pct: parsed.momo_estimated_fee_pct !== undefined && Number.isFinite(Number(parsed.momo_estimated_fee_pct))
      ? Math.min(20, Math.max(0, Number(parsed.momo_estimated_fee_pct)))
      : DEFAULT_MARKETPLACE_CONFIG.momo_estimated_fee_pct,
    direct_crypto_global_enabled: typeof parsed.direct_crypto_global_enabled === 'boolean'
      ? parsed.direct_crypto_global_enabled
      : DEFAULT_MARKETPLACE_CONFIG.direct_crypto_global_enabled,
    crypto_estimated_fee_pct: parsed.crypto_estimated_fee_pct !== undefined && Number.isFinite(Number(parsed.crypto_estimated_fee_pct))
      ? Math.min(20, Math.max(0, Number(parsed.crypto_estimated_fee_pct)))
      : DEFAULT_MARKETPLACE_CONFIG.crypto_estimated_fee_pct,
    direct_alipay_global_enabled: typeof parsed.direct_alipay_global_enabled === 'boolean'
      ? parsed.direct_alipay_global_enabled
      : DEFAULT_MARKETPLACE_CONFIG.direct_alipay_global_enabled,
    alipay_estimated_fee_pct: parsed.alipay_estimated_fee_pct !== undefined && Number.isFinite(Number(parsed.alipay_estimated_fee_pct))
      ? Math.min(20, Math.max(0, Number(parsed.alipay_estimated_fee_pct)))
      : DEFAULT_MARKETPLACE_CONFIG.alipay_estimated_fee_pct,
    auto_approve_seller_enabled: typeof parsed.auto_approve_seller_enabled === 'boolean'
      ? parsed.auto_approve_seller_enabled
      : DEFAULT_MARKETPLACE_CONFIG.auto_approve_seller_enabled,
    auto_approve_seller_target_status:
      String(parsed.auto_approve_seller_target_status || '').toUpperCase().trim() === 'ACTIVE'
        ? 'ACTIVE'
        : 'TRIAL',
    platform_wallet_enabled: parsed.platform_wallet_enabled === true,
    affiliate_direct_settlement_enabled:
      typeof parsed.affiliate_direct_settlement_enabled === 'boolean'
        ? parsed.affiliate_direct_settlement_enabled
        : true,
    guide_protection_window_enabled: parsed.guide_protection_window_enabled === true,
    guide_digital_protection_hours:
      parsed.guide_digital_protection_hours !== undefined && Number.isFinite(Number(parsed.guide_digital_protection_hours))
        ? Math.min(720, Math.max(0, Math.round(Number(parsed.guide_digital_protection_hours))))
        : DEFAULT_MARKETPLACE_CONFIG.guide_digital_protection_hours,
    guide_physical_protection_hours:
      parsed.guide_physical_protection_hours !== undefined && Number.isFinite(Number(parsed.guide_physical_protection_hours))
        ? Math.min(720, Math.max(0, Math.round(Number(parsed.guide_physical_protection_hours))))
        : DEFAULT_MARKETPLACE_CONFIG.guide_physical_protection_hours,
    admin_mcp_write_enabled:
      typeof parsed.admin_mcp_write_enabled === 'boolean'
        ? parsed.admin_mcp_write_enabled
        : DEFAULT_MARKETPLACE_CONFIG.admin_mcp_write_enabled,
    active_defense_telegram_alerts_enabled:
      typeof parsed.active_defense_telegram_alerts_enabled === 'boolean'
        ? parsed.active_defense_telegram_alerts_enabled
        : DEFAULT_MARKETPLACE_CONFIG.active_defense_telegram_alerts_enabled,
  };
}

/**
 * Fail-closed config reader (P1-9 / KNOWN_ISSUES §1.A.5):
 * Strictly distinguishes OK, UNINITIALIZED (no row), READ_ERROR (D1 error), and CORRUPT_DATA (invalid JSON).
 * Must be used by write paths (e.g. PUT /api/admin/seller-config) so transient D1 read failures NEVER overwrite
 * existing security flags like `auto_approve_seller_enabled` back to defaults.
 */
export async function getMarketplaceConfigStrict(db: D1Database): Promise<MarketplaceConfigReadResult> {
  let row: { value: string } | null = null;
  try {
    row = await db
      .prepare("SELECT value FROM system_settings WHERE key = 'wcg_marketplace_config_v1' LIMIT 1")
      .first<{ value: string }>();
  } catch (err: any) {
    return {
      ok: false,
      status: 'READ_ERROR',
      error: String(err?.message || err || 'D1 read failure'),
    };
  }

  if (!row || row.value === null || row.value === undefined || String(row.value).trim() === '') {
    return {
      ok: true,
      status: 'UNINITIALIZED',
      config: { ...DEFAULT_MARKETPLACE_CONFIG },
    };
  }

  let parsed: any;
  try {
    parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
  } catch (err: any) {
    return {
      ok: false,
      status: 'CORRUPT_DATA',
      error: `Invalid JSON in wcg_marketplace_config_v1: ${String(err?.message || err)}`,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      status: 'CORRUPT_DATA',
      error: 'wcg_marketplace_config_v1 must be a JSON object',
    };
  }

  return {
    ok: true,
    status: 'OK',
    config: normalizeMarketplaceConfigObject(parsed),
  };
}

// Reads marketplace configuration from D1 (system_settings) with safe default fallback
export async function getMarketplaceConfig(db: D1Database): Promise<MarketplaceConfig> {
  const res = await getMarketplaceConfigStrict(db);
  if (res.ok) {
    return res.config;
  }
  console.warn('[getMarketplaceConfig error]', res.status, res.error);
  return { ...DEFAULT_MARKETPLACE_CONFIG };
}

/**
 * Reads Platform Wallet status (platform_wallet_enabled) in Fail-Closed mode directly from D1 (bypasses RAM cache).
 * Only returns enabled=true on a clean D1 read (status='OK') with value === true; any error, missing key, or corrupt JSON resolves to false.
 */
export async function readPlatformWalletEnabledStrict(
  db: D1Database | undefined | null
): Promise<{
  ok: boolean;
  status: 'OK' | 'UNINITIALIZED' | 'CORRUPT_DATA' | 'READ_ERROR';
  enabled: boolean;
  error?: string;
}> {
  if (!db) {
    return {
      ok: false,
      status: 'READ_ERROR',
      enabled: false,
      error: 'D1 Database is not configured.',
    };
  }
  const res = await getMarketplaceConfigStrict(db);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      enabled: false,
      error: res.error,
    };
  }
  if (res.status !== 'OK') {
    return {
      ok: true,
      status: res.status,
      enabled: false,
    };
  }
  return {
    ok: true,
    status: 'OK',
    enabled: res.config.platform_wallet_enabled === true,
  };
}

/**
 * Reads Admin MCP write kill-switch (`admin_mcp_write_enabled`) in Fail-Closed mode directly from D1.
 * - READ_ERROR / CORRUPT_DATA / missing DB -> ok: false, enabled: false (caller returns 503 fail-closed).
 * - UNINITIALIZED -> ok: true, enabled: true (default ON on fresh DB).
 * - OK -> enabled only when `config.admin_mcp_write_enabled !== false`.
 */
export async function readAdminMcpWriteEnabledStrict(
  db: D1Database | undefined | null
): Promise<{
  ok: boolean;
  status: 'OK' | 'UNINITIALIZED' | 'CORRUPT_DATA' | 'READ_ERROR';
  enabled: boolean;
  error?: string;
}> {
  if (!db) {
    return {
      ok: false,
      status: 'READ_ERROR',
      enabled: false,
      error: 'D1 Database is not configured.',
    };
  }
  const res = await getMarketplaceConfigStrict(db);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      enabled: false,
      error: res.error,
    };
  }
  if (res.status !== 'OK') {
    return {
      ok: true,
      status: res.status,
      enabled: true,
    };
  }
  return {
    ok: true,
    status: 'OK',
    enabled: res.config.admin_mcp_write_enabled !== false,
  };
}

/**
 * HTTP 503 Fail-Closed guard for endpoints depending on the Platform Core Wallet.
 */
export async function assertPlatformWalletEnabled(
  db: D1Database | undefined | null,
  corsHeaders: Record<string, string>
): Promise<Response | null> {
  const gate = await readPlatformWalletEnabledStrict(db);
  if (gate.enabled) {
    return null;
  }
    return new Response(
    JSON.stringify({
      success: false,
      code: 'PLATFORM_WALLET_DISABLED',
      error: 'Platform wallet is currently paused.',
      error_en: 'Platform wallet is currently disabled.',
    }),
    {
      status: 503,
      headers: {
        'Content-Type': 'application/json',
        ...corsHeaders,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}

/**
 * Reads Direct Affiliate Settlement toggle (affiliate_direct_settlement_enabled) from wcg_marketplace_config_v1.
 * Defaults to `true` when key is undefined or uninitialized; Fail-Closed (`false`) on D1 read errors or corrupt JSON.
 */
export async function isAffiliateDirectSettlementEnabled(
  db: D1Database | undefined | null | any
): Promise<boolean> {
  if (!db) return false;
  const res = await getMarketplaceConfigStrict(db);
  if (!res.ok) return false;
  return res.config.affiliate_direct_settlement_enabled !== false;
}

/**
 * Operational gate for Cross-Shop Affiliate Reselling:
 * Allowed when either Platform Wallet OR Direct Affiliate Settlement is ON.
 * When both are OFF -> returns HTTP 403 Fail-Closed.
 */
export async function assertAffiliateOperational(
  db: D1Database | undefined | null | any,
  corsHeaders: Record<string, string>
): Promise<
  | { allowed: true; walletEnabled: boolean; directEnabled: boolean }
  | { allowed: false; response: Response }
> {
  const [walletGate, directEnabled] = await Promise.all([
    readPlatformWalletEnabledStrict(db),
    isAffiliateDirectSettlementEnabled(db),
  ]);
  const walletEnabled = walletGate.enabled === true;
  if (walletEnabled || directEnabled) {
    return { allowed: true, walletEnabled, directEnabled };
  }
  return {
    allowed: false,
    response: new Response(
      JSON.stringify({
        ok: false,
        success: false,
        error_code: 'PLATFORM_WALLET_DISABLED',
        code: 'AFFILIATE_REQUIRES_PLATFORM_WALLET',
        error:
          'Cross-shop affiliate reselling is currently disabled (both Platform Wallet and Direct Settlement are OFF — AFFILIATE_REQUIRES_PLATFORM_WALLET).',
        error_en:
          'Inter-shop affiliate is disabled (both platform wallet and direct affiliate settlement are disabled — AFFILIATE_REQUIRES_PLATFORM_WALLET).',
      }),
      {
        status: 403,
        headers: {
          'Content-Type': 'application/json',
          ...corsHeaders,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    ),
  };
}

/**
 * Effective Direct SePay commission percentage: forced to 0 when Platform Wallet is OFF (no Core debt accumulation).
 */
export function getEffectiveDirectSepayFeePct(
  config: Pick<MarketplaceConfig, 'platform_wallet_enabled' | 'direct_sepay_fee_pct'>
): number {
  if (config?.platform_wallet_enabled !== true) {
    return 0;
  }
  const raw = Number(config.direct_sepay_fee_pct || 0);
  return Number.isFinite(raw) ? Math.min(50, Math.max(0, raw)) : 0;
}

// Checks whether a shop is authorized for real-money QR sales (§1.11)
export function isTestSellerAllowed(config: MarketplaceConfig, sellerId: string): boolean {
  if (!config.test_seller_ids || config.test_seller_ids.length === 0) {
    return false;
  }
  return config.test_seller_ids.includes(sellerId);
}

// Appends a row to seller_ledger (APPEND-ONLY) and updates the shop 3-bucket balances
export async function recordLedgerTransaction(
  db: D1Database,
  params: {
    sellerId: string;
    orderId?: string | null;
    type: 'HOLD' | 'RELEASE' | 'FEE' | 'WITHDRAW' | 'REFUND' | 'ADJUST';
    amountCore: number;
    actor: string;
    reason: string;
    isOrderAlreadyReleased?: boolean;
    idempotencyId?: string;
  }
): Promise<{
  success: boolean;
  ledgerId?: string;
  alreadyRecorded?: boolean;
  balance_held_after: number;
  balance_available_after: number;
  balance_withdrawn_after: number;
  error?: string;
}> {
  try {
    const { sellerId, orderId, type, amountCore, actor, reason, isOrderAlreadyReleased, idempotencyId } = params;
    const nowIso = new Date().toISOString();
    const absAmount = Math.abs(Math.round(Number(amountCore) || 0));
    const signedAdjust = Math.round(Number(amountCore) || 0);

    // 0. Fast-path idempotency guard (ensures HOLD/idempotencyId never applies twice)
    if (idempotencyId || (type === 'HOLD' && orderId)) {
      const existing = idempotencyId && orderId
        ? await db
            .prepare(
              `SELECT id, balance_held_after, balance_available_after, balance_withdrawn_after
               FROM seller_ledger
               WHERE id = ? OR (seller_id = ? AND order_id = ? AND type = ?)
               LIMIT 1`
            )
            .bind(idempotencyId, sellerId, orderId, type)
            .first<any>()
            .catch(() => null)
        : idempotencyId
        ? await db
            .prepare(
              `SELECT id, balance_held_after, balance_available_after, balance_withdrawn_after
               FROM seller_ledger
               WHERE id = ?
               LIMIT 1`
            )
            .bind(idempotencyId)
            .first<any>()
            .catch(() => null)
        : await db
            .prepare(
              `SELECT id, balance_held_after, balance_available_after, balance_withdrawn_after
               FROM seller_ledger
               WHERE seller_id = ? AND order_id = ? AND type = 'HOLD'
               LIMIT 1`
            )
            .bind(sellerId, orderId)
            .first<any>()
            .catch(() => null);

      if (existing?.id) {
        return {
          success: true,
          ledgerId: String(existing.id),
          alreadyRecorded: true,
          balance_held_after: Number(existing.balance_held_after) || 0,
          balance_available_after: Number(existing.balance_available_after) || 0,
          balance_withdrawn_after: Number(existing.balance_withdrawn_after) || 0,
        };
      }
    }

    if (!['HOLD', 'RELEASE', 'FEE', 'WITHDRAW', 'REFUND', 'ADJUST'].includes(type)) {
      return {
        success: false,
        error: `Invalid ledger entry type: ${type}.`,
        balance_held_after: 0,
        balance_available_after: 0,
        balance_withdrawn_after: 0,
      };
    }

    // 1. Pre-check shop existence for a clear error message
    const seller = await db
      .prepare(`
        SELECT id, pending_balance_core, available_balance_core, withdrawn_balance_core
        FROM sellers
        WHERE id = ? LIMIT 1
      `)
      .bind(sellerId)
      .first<any>();

    if (!seller) {
      return {
        success: false,
        error: `Shop ${sellerId} not found for ledger entry.`,
        balance_held_after: 0,
        balance_available_after: 0,
        balance_withdrawn_after: 0,
      };
    }

    const randBytes = new Uint8Array(6);
    crypto.getRandomValues(randBytes);
    const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const ledgerId = idempotencyId || `ledg_${Date.now()}_${randHex}`;

    // 2. Build 1 atomic db.batch(): pre-condition guard -> relative balance update -> INSERT SELECT snapshot -> post-condition guard
    const guardConds: string[] = [`EXISTS (SELECT 1 FROM sellers WHERE id = ?)`];
    const guardBinds: any[] = [sellerId];

    if (idempotencyId) {
      guardConds.push(`NOT EXISTS (SELECT 1 FROM seller_ledger WHERE id = ?)`);
      guardBinds.push(idempotencyId);
    }
    if (type === 'HOLD' && orderId) {
      guardConds.push(`NOT EXISTS (SELECT 1 FROM seller_ledger WHERE seller_id = ? AND order_id = ? AND type = 'HOLD')`);
      guardBinds.push(sellerId, orderId);
    }
    if (type === 'RELEASE') {
      guardConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
      guardBinds.push(sellerId, absAmount);
    } else if (type === 'FEE' || type === 'WITHDRAW') {
      guardConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?)`);
      guardBinds.push(sellerId, absAmount);
    } else if (type === 'REFUND' && !isOrderAlreadyReleased) {
      guardConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
      guardBinds.push(sellerId, absAmount);
    }

    let updateSellerStmt: D1PreparedStatement;
    switch (type) {
      case 'HOLD':
        updateSellerStmt = db
          .prepare(`
            UPDATE sellers
            SET pending_balance_core = COALESCE(pending_balance_core, 0) + ?,
                updated_at = ?
            WHERE id = ?
          `)
          .bind(absAmount, nowIso, sellerId);
        break;
      case 'RELEASE':
        updateSellerStmt = db
          .prepare(`
            UPDATE sellers
            SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?,
                available_balance_core = COALESCE(available_balance_core, 0) + ?,
                updated_at = ?
            WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?
          `)
          .bind(absAmount, absAmount, nowIso, sellerId, absAmount);
        break;
      case 'FEE':
        updateSellerStmt = db
          .prepare(`
            UPDATE sellers
            SET available_balance_core = COALESCE(available_balance_core, 0) - ?,
                updated_at = ?
            WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?
          `)
          .bind(absAmount, nowIso, sellerId, absAmount);
        break;
      case 'WITHDRAW':
        updateSellerStmt = db
          .prepare(`
            UPDATE sellers
            SET available_balance_core = COALESCE(available_balance_core, 0) - ?,
                withdrawn_balance_core = COALESCE(withdrawn_balance_core, 0) + ?,
                updated_at = ?
            WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?
          `)
          .bind(absAmount, absAmount, nowIso, sellerId, absAmount);
        break;
      case 'REFUND':
        updateSellerStmt = isOrderAlreadyReleased
          ? db
              .prepare(`
                UPDATE sellers
                SET available_balance_core = MAX(0, COALESCE(available_balance_core, 0) - ?),
                    updated_at = ?
                WHERE id = ?
              `)
              .bind(absAmount, nowIso, sellerId)
          : db
              .prepare(`
                UPDATE sellers
                SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?,
                    updated_at = ?
                WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?
              `)
              .bind(absAmount, nowIso, sellerId, absAmount);
        break;
      case 'ADJUST':
        updateSellerStmt = db
          .prepare(`
            UPDATE sellers
            SET available_balance_core = MAX(0, COALESCE(available_balance_core, 0) + ?),
                updated_at = ?
            WHERE id = ?
          `)
          .bind(signedAdjust, nowIso, sellerId);
        break;
    }

    const insertLedgerStmt = db
      .prepare(`
        INSERT INTO seller_ledger (
          id, seller_id, order_id, type, amount_core,
          balance_held_after, balance_available_after, balance_withdrawn_after,
          actor, reason, created_at
        )
        SELECT ?, s.id, ?, ?, ?,
               COALESCE(s.pending_balance_core, 0),
               COALESCE(s.available_balance_core, 0),
               COALESCE(s.withdrawn_balance_core, 0),
               ?, ?, ?
        FROM sellers s
        WHERE s.id = ?
      `)
      .bind(
        ledgerId,
        orderId || null,
        type,
        amountCore,
        actor,
        reason,
        nowIso,
        sellerId
      );

    try {
      await db.batch([
        db
          .prepare(
            `SELECT CASE
               WHEN ${guardConds.join('\n                 AND ')}
               THEN 1
               ELSE json('{"bad_ledger_invariant')
             END`
          )
          .bind(...guardBinds),
        updateSellerStmt,
        insertLedgerStmt,
        db
          .prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM seller_ledger WHERE id = ?)
               THEN 1
               ELSE json('{"bad_ledger_invariant')
             END`
          )
          .bind(ledgerId),
      ]);
    } catch (batchErr: any) {
      const msg = String(batchErr?.message || batchErr || '');
      if (idempotencyId || (type === 'HOLD' && orderId)) {
        const dupRow = idempotencyId
          ? await db
              .prepare(
                `SELECT id, balance_held_after, balance_available_after, balance_withdrawn_after
                 FROM seller_ledger WHERE id = ? LIMIT 1`
              )
              .bind(idempotencyId)
              .first<any>()
              .catch(() => null)
          : await db
              .prepare(
                `SELECT id, balance_held_after, balance_available_after, balance_withdrawn_after
                 FROM seller_ledger WHERE seller_id = ? AND order_id = ? AND type = 'HOLD' LIMIT 1`
              )
              .bind(sellerId, orderId)
              .first<any>()
              .catch(() => null);
        if (dupRow?.id) {
          return {
            success: true,
            ledgerId: String(dupRow.id),
            alreadyRecorded: true,
            balance_held_after: Number(dupRow.balance_held_after) || 0,
            balance_available_after: Number(dupRow.balance_available_after) || 0,
            balance_withdrawn_after: Number(dupRow.balance_withdrawn_after) || 0,
          };
        }
      }
      return {
        success: false,
        error: /malformed JSON/i.test(msg)
          ? `Shop ${sellerId} lacks sufficient escrow/available balance for ${type} (${absAmount} Core).`
          : msg || 'Error writing ledger entry.',
        balance_held_after: Number(seller.pending_balance_core) || 0,
        balance_available_after: Number(seller.available_balance_core) || 0,
        balance_withdrawn_after: Number(seller.withdrawn_balance_core) || 0,
      };
    }

    const committedLedger = await db
      .prepare(
        `SELECT balance_held_after, balance_available_after, balance_withdrawn_after
         FROM seller_ledger WHERE id = ? LIMIT 1`
      )
      .bind(ledgerId)
      .first<any>()
      .catch(() => null);

    return {
      success: true,
      ledgerId,
      balance_held_after: Number(committedLedger?.balance_held_after ?? seller.pending_balance_core) || 0,
      balance_available_after: Number(committedLedger?.balance_available_after ?? seller.available_balance_core) || 0,
      balance_withdrawn_after: Number(committedLedger?.balance_withdrawn_after ?? seller.withdrawn_balance_core) || 0,
    };
  } catch (err: any) {
    console.error('[recordLedgerTransaction error]', err);
    return {
      success: false,
      error: err?.message || 'Error writing ledger entry.',
      balance_held_after: 0,
      balance_available_after: 0,
      balance_withdrawn_after: 0,
    };
  }
}

/**
 * [§7b Atomic Direct-Gateway Release]
 * Atomic single-batch escrow release for direct-gateway orders (DIRECT_SEPAY / DIRECT_MOMO):
 * - Reseller/shop already collected 100% real funds off-platform -> 0 Core credited to reseller Platform Wallet.
 * - For Affiliate orders with affiliate_wholesale_reserved_core > 0:
 *   debits supplier pending_balance_core (guarded >= wholesaleCore) + credits available_balance_core
 *   + inserts seller_ledger (idempotencyId = rel_aff_direct_<orderId>) in the SAME transaction as UPDATE seller_orders -> COMPLETED.
 * - Deadlock-safe for partially reconciled legacy orders: if ledger entry already exists, only finalizes COMPLETED without double-crediting.
 * - On any D1 error -> rolls back cleanly, leaving order PAID for cron/retry convergence.
 */
export async function releaseDirectGatewayOrderAtomic(
  db: D1Database,
  order: any,
  params: {
    actor: string;
    nowIso: string;
    paymentChannelUpper: string;
    requirePaidStatusOnly: boolean;
    reasonPrefix: string;
    allowDisputedAdminOverride?: boolean;
    resolveDisputeAdminId?: string;
    resolveDisputeNote?: string;
  }
): Promise<{
  success: boolean;
  alreadySettledOrIneligible?: boolean;
  releasedAmount: number;
  error?: string;
}> {
  const isAff = Number(order.is_affiliate_order || 0) === 1 && Boolean(order.supplier_seller_id);
  const supplierId = isAff ? String(order.supplier_seller_id || '').trim() : '';
  const wholesaleCore = isAff ? Math.max(0, Math.round(Number(order.affiliate_wholesale_reserved_core || 0))) : 0;
  const ledgerId = `rel_aff_direct_${order.id}`;

  let alreadyCreditedSupplier = false;
  if (isAff && wholesaleCore > 0 && supplierId) {
    try {
      const existingLedger = await db
        .prepare(
          `SELECT id FROM seller_ledger
           WHERE id = ? OR (seller_id = ? AND order_id = ? AND type = 'RELEASE')
           LIMIT 1`
        )
        .bind(ledgerId, supplierId, order.id)
        .first<{ id?: string }>();
      alreadyCreditedSupplier = Boolean(existingLedger?.id);
    } catch (readErr: any) {
      return {
        success: false,
        releasedAmount: 0,
        error: `Error reading supplier reconciliation ledger: ${readErr?.message || 'D1_READ_ERROR'}`,
      };
    }
  }

  const needsSupplierCredit = Boolean(isAff && wholesaleCore > 0 && supplierId && !alreadyCreditedSupplier);
  const blockedStatusesSql = params.allowDisputedAdminOverride
    ? `'COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'`
    : `'COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'REPORTED', 'DISPUTED', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'`;
  const statusGuardSql = params.requirePaidStatusOnly
    ? `status = 'PAID'`
    : `COALESCE(UPPER(status), '') NOT IN (${blockedStatusesSql})`;
  const orderWhereSql = `id = ? AND ${statusGuardSql} AND released_at IS NULL AND NOT (UPPER(COALESCE(payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND COALESCE(pending_manual_code, 0) = 1)`;

  const entryConds: string[] = [`EXISTS (SELECT 1 FROM seller_orders WHERE ${orderWhereSql})`];
  const entryBinds: any[] = [order.id];
  if (needsSupplierCredit) {
    entryConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
    entryBinds.push(supplierId, wholesaleCore);
    entryConds.push(
      `NOT EXISTS (SELECT 1 FROM seller_ledger WHERE id = ? OR (seller_id = ? AND order_id = ? AND type = 'RELEASE'))`
    );
    entryBinds.push(ledgerId, supplierId, order.id);
  }

  const batchStmts: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE
           WHEN ${entryConds.join('\n             AND ')}
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(...entryBinds),
    db
      .prepare(
        `UPDATE seller_orders
         SET status = 'COMPLETED', released_at = ?, updated_at = ?
         WHERE ${orderWhereSql}`
      )
      .bind(params.nowIso, params.nowIso, order.id),
  ];

  if (needsSupplierCredit) {
    const safeActor = String(params.actor || 'system').trim() || 'system';
    const ledgerReason = `${params.reasonPrefix} ${params.paymentChannelUpper} ${order.order_code || order.id}`;
    batchStmts.push(
      db
        .prepare(
          `UPDATE sellers
           SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?,
               available_balance_core = COALESCE(available_balance_core, 0) + ?,
               updated_at = ?
           WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?`
        )
        .bind(wholesaleCore, wholesaleCore, params.nowIso, supplierId, wholesaleCore),
      db
        .prepare(
          `INSERT INTO seller_ledger (
             id, seller_id, order_id, type, amount_core,
             balance_held_after, balance_available_after, balance_withdrawn_after,
             actor, reason, created_at
           )
           SELECT ?, s.id, ?, 'RELEASE', ?,
                  COALESCE(s.pending_balance_core, 0),
                  COALESCE(s.available_balance_core, 0),
                  COALESCE(s.withdrawn_balance_core, 0),
                  ?, ?, ?
           FROM sellers s WHERE s.id = ?`
        )
        .bind(ledgerId, order.id, wholesaleCore, safeActor, ledgerReason, params.nowIso, supplierId)
    );
  }

  if (params.resolveDisputeAdminId) {
    batchStmts.push(
      db
        .prepare(
          `UPDATE seller_disputes
           SET status = 'RESOLVED_SELLER_RELEASE',
               resolved_by = ?,
               resolution_note = ?,
               updated_at = ?
           WHERE order_id = ?
             AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')`
        )
        .bind(
          params.resolveDisputeAdminId,
          params.resolveDisputeNote || 'Administrator resolved dispute in favor of seller release',
          params.nowIso,
          order.id
        )
    );
  }

  const postConds: string[] = [
    `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'COMPLETED' AND released_at IS NOT NULL)`,
  ];
  const postBinds: any[] = [order.id];
  if (isAff && wholesaleCore > 0 && supplierId) {
    postConds.push(
      `EXISTS (SELECT 1 FROM seller_ledger WHERE id = ? OR (seller_id = ? AND order_id = ? AND type = 'RELEASE'))`
    );
    postBinds.push(ledgerId, supplierId, order.id);
  }
  batchStmts.push(
    db
      .prepare(
        `SELECT CASE
           WHEN ${postConds.join('\n             AND ')}
           THEN 1
           ELSE json('{"bad_invariant')
         END`
      )
      .bind(...postBinds)
  );

  try {
    await db.batch(batchStmts);
    return {
      success: true,
      releasedAmount: needsSupplierCredit ? wholesaleCore : 0,
    };
  } catch (batchErr: any) {
    const msg = String(batchErr?.message || batchErr || 'DIRECT_GATEWAY_RELEASE_FAILED');
    if (/malformed JSON/i.test(msg)) {
      let freshOrd: {
        status?: string;
        released_at?: string | null;
        pending_manual_code?: number | null;
        payment_channel?: string | null;
      } | null = null;
      try {
        freshOrd = await db
          .prepare('SELECT status, released_at, pending_manual_code, payment_channel FROM seller_orders WHERE id = ? LIMIT 1')
          .bind(order.id)
          .first<{ status?: string; released_at?: string | null; pending_manual_code?: number | null; payment_channel?: string | null }>();
      } catch (readErr: any) {
        const readMsg = String(readErr?.message || readErr || 'D1 read error');
        return {
          success: false,
          alreadySettledOrIneligible: false,
          releasedAmount: 0,
          error: `DIRECT_GATEWAY_RECHECK_READ_FAILED: Unable to re-read order ${order.order_code || order.id} after release conflict (${readMsg})`,
        };
      }
      const freshStatus = String(freshOrd?.status || '').toUpperCase();
      const freshChannel = String(freshOrd?.payment_channel || params.paymentChannelUpper || '').toUpperCase();
      const isDirectPendingManual =
        (freshChannel === 'DIRECT_SEPAY' || freshChannel === 'DIRECT_MOMO' || freshChannel === 'DIRECT_CRYPTO' || freshChannel === 'DIRECT_ALIPAY' || freshChannel === 'DIRECT_UNIVERSAL_QR') &&
        Number(freshOrd?.pending_manual_code || 0) === 1;
      const blockedStatuses = new Set([
        'COMPLETED',
        'REFUNDED',
        'REPORTED',
        'DISPUTED',
        'CANCELLED',
        'CANCELED',
        'PENDING_PAYMENT',
        'EXPIRED',
        'FAILED',
      ]);
      if (isDirectPendingManual) {
        return {
          success: false,
          alreadySettledOrIneligible: true,
          releasedAmount: 0,
          error: 'Order was paid via direct gateway and is awaiting manual delivery by the seller.',
        };
      }
      if (
        !freshOrd ||
        blockedStatuses.has(freshStatus) ||
        Boolean(freshOrd.released_at) ||
        (params.requirePaidStatusOnly && freshStatus !== 'PAID')
      ) {
        return {
          success: false,
          alreadySettledOrIneligible: true,
          releasedAmount: 0,
          error:
            freshStatus === 'DISPUTED' || freshStatus === 'REPORTED'
              ? 'Order has an unresolved dispute and cannot be released.'
              : 'This order has already been released, refunded, or is not in a releasable status.',
        };
      }
      return {
        success: false,
        releasedAmount: 0,
        error: needsSupplierCredit
          ? `Supplier ${supplierId} has insufficient pending escrow balance (${wholesaleCore} Core) or a concurrent conflict occurred while releasing order ${order.order_code || order.id}.`
          : `Concurrent status conflict while releasing order ${order.order_code || order.id}.`,
      };
    }
    return {
      success: false,
      releasedAmount: 0,
      error: `D1 error during atomic release of ${params.paymentChannelUpper} order ${order.order_code || order.id}: ${msg}`,
    };
  }
}

export async function releaseEscrowOrderAtomic(
  db: D1Database,
  order: any,
  params: {
    isSellerOrderTable: boolean;
    sellerId: string;
    actor: string;
    nowIso: string;
    isPhysical: boolean;
    feeRatePct: number;
    requirePaidOrDeliveredOnly?: boolean;
    allowDisputedAdminOverride?: boolean;
    resolveDisputeAdminId?: string;
    resolveDisputeNote?: string;
  }
): Promise<{
  success: boolean;
  alreadySettledOrIneligible?: boolean;
  releasedAmount: number;
  feeCore: number;
  message: string;
  error?: string;
}> {
  const amount = Math.max(0, Math.round(Number(order.total_amount ?? order.price_core ?? 0)));
  const actor = String(params.actor || 'system').trim() || 'system';
  const nowIso = params.nowIso;

  // Branch 1: Affiliate / Reseller order with atomic 3-way split in 1 db.batch()
  if (Number(order.is_affiliate_order || 0) === 1 && order.affiliate_breakdown) {
    let breakdown: any = {};
    try {
      breakdown = JSON.parse(order.affiliate_breakdown);
    } catch {}

    const supplierId = String(order.supplier_seller_id || '').trim();
    const resellerId = String(order.seller_id || '').trim();
    const supplierPayout = Math.max(0, Math.round(Number(breakdown.supplierPayout) || 0));
    const resellerPayout = Math.max(0, Math.round(Number(breakdown.resellerPayout) || 0));
    const platformFee = Math.max(0, Math.round(Number(breakdown.platformFee) || 0));
    const shippingFee = Math.max(0, Math.round(Number(breakdown.shippingFee) || 0));
    const supplierCredit = supplierPayout + shippingFee;

    const sellerBlockedSql = params.allowDisputedAdminOverride
      ? `'COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'`
      : `'COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'REPORTED', 'DISPUTED', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'`;
    const statusGuard = params.requirePaidOrDeliveredOnly
      ? `UPPER(COALESCE(status, '')) IN ('PAID', 'DELIVERED', 'SHIPPING') AND TRIM(COALESCE(report_reason, '')) = ''`
      : `UPPER(COALESCE(status, '')) NOT IN (${sellerBlockedSql})`;
    const orderWhere = `id = ? AND ${statusGuard} AND released_at IS NULL AND NOT (UPPER(COALESCE(payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND COALESCE(pending_manual_code, 0) = 1)`;

    const resLedgerId = `ledg_rel_res_${order.id}`;
    const supLedgerId = `ledg_rel_sup_${order.id}`;
    const feeLedgerId = `ledg_fee_aff_${order.id}`;

    const entryConds: string[] = [
      `EXISTS (SELECT 1 FROM seller_orders WHERE ${orderWhere})`,
      `NOT EXISTS (SELECT 1 FROM seller_ledger WHERE id IN (?, ?, ?))`,
    ];
    const entryBinds: any[] = [order.id, resLedgerId, supLedgerId, feeLedgerId];
    if (resellerId) {
      entryConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)`);
      entryBinds.push(resellerId, amount);
    }
    if (supplierId && supplierCredit > 0) {
      entryConds.push(`EXISTS (SELECT 1 FROM sellers WHERE id = ?)`);
      entryBinds.push(supplierId);
    }

    const batchStmts: D1PreparedStatement[] = [
      db
        .prepare(
          `SELECT CASE
             WHEN ${entryConds.join('\n               AND ')}
             THEN 1
             ELSE json('{"bad_escrow_aff_invariant')
           END`
        )
        .bind(...entryBinds),
      db
        .prepare(
          `UPDATE seller_orders
           SET status = 'COMPLETED',
               released_at = ?,
               fee_core = ?,
               updated_at = ?
           WHERE ${orderWhere}`
        )
        .bind(nowIso, platformFee, nowIso, order.id),
    ];

    if (resellerId) {
      batchStmts.push(
        db
          .prepare(
            `UPDATE sellers
             SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?,
                 available_balance_core = COALESCE(available_balance_core, 0) + ?,
                 updated_at = ?
             WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?`
          )
          .bind(amount, resellerPayout, nowIso, resellerId, amount),
        db
          .prepare(
            `INSERT INTO seller_ledger (
               id, seller_id, order_id, type, amount_core,
               balance_held_after, balance_available_after, balance_withdrawn_after,
               actor, reason, created_at
             )
             SELECT ?, s.id, ?, 'RELEASE', ?,
                    COALESCE(s.pending_balance_core, 0),
                    COALESCE(s.available_balance_core, 0),
                    COALESCE(s.withdrawn_balance_core, 0),
                    ?, ?, ?
             FROM sellers s WHERE s.id = ?`
          )
          .bind(
            resLedgerId,
            order.id,
            resellerPayout,
            actor,
            `Release reseller earnings for Affiliate order ${order.order_code || order.id} (Markup + Commission + Discount)`,
            nowIso,
            resellerId
          )
      );
    }

    if (supplierId && supplierCredit > 0) {
      batchStmts.push(
        db
          .prepare(
            `UPDATE sellers
             SET available_balance_core = COALESCE(available_balance_core, 0) + ?,
                 updated_at = ?
             WHERE id = ?`
          )
          .bind(supplierCredit, nowIso, supplierId),
        db
          .prepare(
            `INSERT INTO seller_ledger (
               id, seller_id, order_id, type, amount_core,
               balance_held_after, balance_available_after, balance_withdrawn_after,
               actor, reason, created_at
             )
             SELECT ?, s.id, ?, 'RELEASE', ?,
                    COALESCE(s.pending_balance_core, 0),
                    COALESCE(s.available_balance_core, 0),
                    COALESCE(s.withdrawn_balance_core, 0),
                    ?, ?, ?
             FROM sellers s WHERE s.id = ?`
          )
          .bind(
            supLedgerId,
            order.id,
            supplierCredit,
            actor,
            `Release supplier proceeds for Affiliate order ${order.order_code || order.id} (Base - Discount - Platform Fee - Commission + Shipping)`,
            nowIso,
            supplierId
          )
      );
    }

    if (platformFee > 0) {
      batchStmts.push(
        db
          .prepare(
            `INSERT INTO seller_ledger (
               id, seller_id, order_id, type, amount_core,
               balance_held_after, balance_available_after, balance_withdrawn_after,
               actor, reason, created_at
             ) VALUES (?, ?, ?, 'FEE', ?, 0, 0, 0, 'platform_fee', ?, ?)`
          )
          .bind(
            feeLedgerId,
            supplierId || resellerId,
            order.id,
            platformFee,
            `Platform fee (${breakdown.feeRatePct ?? params.feeRatePct}%) on base price for Affiliate order ${order.order_code || order.id}`,
            nowIso
          )
      );
    }

    if (params.resolveDisputeAdminId) {
      batchStmts.push(
        db
          .prepare(
            `UPDATE seller_disputes
             SET status = 'RESOLVED_SELLER_RELEASE',
                 resolved_by = ?,
                 resolution_note = ?,
                 updated_at = ?
             WHERE order_id = ?
               AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')`
          )
          .bind(
            params.resolveDisputeAdminId,
            params.resolveDisputeNote || 'Administrator resolved dispute in favor of seller release',
            nowIso,
            order.id
          )
      );
    }

    batchStmts.push(
      db
        .prepare(
          `SELECT CASE
             WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'COMPLETED' AND released_at IS NOT NULL)
             THEN 1
             ELSE json('{"bad_escrow_aff_invariant')
           END`
        )
        .bind(order.id)
    );

    try {
      await db.batch(batchStmts);
      return {
        success: true,
        releasedAmount: amount,
        feeCore: platformFee,
        message: `Successfully released Affiliate order ${order.id}: Supplier received ${supplierCredit.toLocaleString('en-US')} Core, Reseller received ${resellerPayout.toLocaleString('en-US')} Core, Platform fee ${platformFee.toLocaleString('en-US')} Core.`,
      };
    } catch (err: any) {
      const msg = String(err?.message || err || 'AFFILIATE_RELEASE_FAILED');
      return {
        success: false,
        alreadySettledOrIneligible: /malformed JSON/i.test(msg),
        releasedAmount: 0,
        feeCore: 0,
        message: /malformed JSON/i.test(msg)
          ? 'This order has already been released/refunded or escrow balance is insufficient for Affiliate settlement.'
          : `Error during atomic Affiliate order release: ${msg}`,
        error: msg,
      };
    }
  }

  // Branch 2: Standard order (seller_orders or orders) — 100% atomic status + RELEASE + FEE in 1 db.batch()
  const sellerId = params.sellerId;
  const feeRate = params.feeRatePct / 100;
  const feeCore = Math.min(amount, Math.max(0, Math.round(amount * feeRate)));
  const relLedgerId = `ledg_rel_${order.id}`;
  const feeLedgerId = `ledg_fee_${order.id}`;

  const sellerBlockedStdSql = params.allowDisputedAdminOverride
    ? `'COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'`
    : `'COMPLETED', 'REFUNDED', 'RETURNED', 'REFUNDED_SUPPLIER_ERROR', 'REPORTED', 'DISPUTED', 'CANCELLED', 'CANCELED', 'PENDING_PAYMENT', 'EXPIRED', 'FAILED'`;
  const ordersEscrowAllowedSql = params.allowDisputedAdminOverride
    ? `'HOLDING', 'HELD', 'DISPUTED'`
    : `'HOLDING', 'HELD'`;

  const tableGuardSql = params.isSellerOrderTable
    ? params.requirePaidOrDeliveredOnly
      ? `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND UPPER(COALESCE(status, '')) IN ('PAID', 'DELIVERED', 'SHIPPING') AND TRIM(COALESCE(report_reason, '')) = '' AND released_at IS NULL AND NOT (UPPER(COALESCE(payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND COALESCE(pending_manual_code, 0) = 1))`
      : `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND UPPER(COALESCE(status, '')) NOT IN (${sellerBlockedStdSql}) AND released_at IS NULL AND NOT (UPPER(COALESCE(payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND COALESCE(pending_manual_code, 0) = 1))`
    : `EXISTS (SELECT 1 FROM orders WHERE id = ? AND UPPER(COALESCE(escrow_status, '')) IN (${ordersEscrowAllowedSql}) AND UPPER(COALESCE(status, '')) NOT IN ('PENDING', 'PENDING_PAYMENT', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'RETURNED', 'COMPLETED') AND released_at IS NULL)`;

  const updateOrderStmt = params.isSellerOrderTable
    ? db
        .prepare(
          `UPDATE seller_orders
           SET status = 'COMPLETED',
               released_at = ?,
               fee_core = ?,
               updated_at = ?
           WHERE id = ?
             AND released_at IS NULL
             AND UPPER(COALESCE(status, '')) NOT IN (${sellerBlockedStdSql})
             AND NOT (UPPER(COALESCE(payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND COALESCE(pending_manual_code, 0) = 1)`
        )
        .bind(nowIso, feeCore, nowIso, order.id)
    : db
        .prepare(
          `UPDATE orders
           SET status = 'COMPLETED',
               escrow_status = 'RELEASED',
               released_at = ?,
               updated_at = ?
           WHERE id = ?
             AND UPPER(COALESCE(escrow_status, '')) IN (${ordersEscrowAllowedSql})
             AND UPPER(COALESCE(status, '')) NOT IN ('PENDING', 'PENDING_PAYMENT', 'CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED', 'REFUNDED', 'REFUNDED_SUPPLIER_ERROR', 'RETURNED', 'COMPLETED')
             AND released_at IS NULL`
        )
        .bind(nowIso, nowIso, order.id);

  const postOrderGuardSql = params.isSellerOrderTable
    ? `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'COMPLETED' AND released_at IS NOT NULL)`
    : `EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'COMPLETED' AND escrow_status = 'RELEASED' AND released_at IS NOT NULL)`;

  const batchStmts: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE
           WHEN ${tableGuardSql}
             AND EXISTS (SELECT 1 FROM sellers WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?)
             AND NOT EXISTS (SELECT 1 FROM seller_ledger WHERE id IN (?, ?))
           THEN 1
           ELSE json('{"bad_escrow_invariant')
         END`
      )
      .bind(order.id, sellerId, amount, relLedgerId, feeLedgerId),
    updateOrderStmt,
    db
      .prepare(
        `UPDATE sellers
         SET pending_balance_core = COALESCE(pending_balance_core, 0) - ?,
             available_balance_core = COALESCE(available_balance_core, 0) + ?,
             updated_at = ?
         WHERE id = ? AND COALESCE(pending_balance_core, 0) >= ?`
      )
      .bind(amount, amount, nowIso, sellerId, amount),
    db
      .prepare(
        `INSERT INTO seller_ledger (
           id, seller_id, order_id, type, amount_core,
           balance_held_after, balance_available_after, balance_withdrawn_after,
           actor, reason, created_at
         )
         SELECT ?, s.id, ?, 'RELEASE', ?,
                COALESCE(s.pending_balance_core, 0),
                COALESCE(s.available_balance_core, 0),
                COALESCE(s.withdrawn_balance_core, 0),
                ?, ?, ?
         FROM sellers s WHERE s.id = ?`
      )
      .bind(
        relLedgerId,
        order.id,
        amount,
        actor,
        `Receipt confirmed - Escrow release for order ${order.order_code || order.id} (${params.isPhysical ? 'Physical Goods' : 'Digital Goods'})`,
        nowIso,
        sellerId
      ),
  ];

  if (feeCore > 0) {
    batchStmts.push(
      db
        .prepare(
          `UPDATE sellers
           SET available_balance_core = COALESCE(available_balance_core, 0) - ?,
               updated_at = ?
           WHERE id = ? AND COALESCE(available_balance_core, 0) >= ?`
        )
        .bind(feeCore, nowIso, sellerId, feeCore),
      db
        .prepare(
          `INSERT INTO seller_ledger (
             id, seller_id, order_id, type, amount_core,
             balance_held_after, balance_available_after, balance_withdrawn_after,
             actor, reason, created_at
           )
           SELECT ?, s.id, ?, 'FEE', ?,
                  COALESCE(s.pending_balance_core, 0),
                  COALESCE(s.available_balance_core, 0),
                  COALESCE(s.withdrawn_balance_core, 0),
                  'platform_fee', ?, ?
           FROM sellers s WHERE s.id = ?`
        )
        .bind(
          feeLedgerId,
          order.id,
          feeCore,
          `Platform commission fee (${params.feeRatePct}%) for order ${order.order_code || order.id}`,
          nowIso,
          sellerId
        )
    );
  }

  if (params.resolveDisputeAdminId) {
    batchStmts.push(
      db
        .prepare(
          `UPDATE seller_disputes
           SET status = 'RESOLVED_SELLER_RELEASE',
               resolved_by = ?,
               resolution_note = ?,
               updated_at = ?
           WHERE order_id = ?
             AND status NOT IN ('RESOLVED_REFUNDED', 'RESOLVED_BUYER_REFUND', 'RESOLVED_REPLACED', 'REJECTED', 'RESOLVED_SELLER_RELEASE')`
        )
        .bind(
          params.resolveDisputeAdminId,
          params.resolveDisputeNote || 'Administrator resolved dispute in favor of seller release',
          nowIso,
          order.id
        )
    );
  }

  batchStmts.push(
    db
      .prepare(
        `SELECT CASE
           WHEN ${postOrderGuardSql}
             AND EXISTS (SELECT 1 FROM seller_ledger WHERE id = ?)
           THEN 1
           ELSE json('{"bad_escrow_invariant')
         END`
      )
      .bind(order.id, relLedgerId)
  );

  try {
    await db.batch(batchStmts);
    return {
      success: true,
      releasedAmount: amount,
      feeCore,
      message: `Confirmed successfully! Released ${amount.toLocaleString('en-US')} Core to seller (platform fee: ${feeCore.toLocaleString('en-US')} Core).`,
    };
  } catch (err: any) {
    const msg = String(err?.message || err || 'ESCROW_RELEASE_FAILED');
    return {
      success: false,
      alreadySettledOrIneligible: /malformed JSON/i.test(msg),
      releasedAmount: 0,
      feeCore: 0,
      message: /malformed JSON/i.test(msg)
        ? 'This order has already been released/refunded or pending escrow balance is insufficient.'
        : `Error executing atomic escrow release ledger batch: ${msg}`,
      error: msg,
    };
  }
}

// Scans and auto-releases marketplace orders whose escrow hold period has expired (§6.1)
export async function releaseDueSellerOrders(
  db: D1Database,
  actor = 'system_cron'
): Promise<{ processed: number; successCount: number; errors: string[] }> {
  const config = await getMarketplaceConfig(db);
  const nowIso = new Date().toISOString();

  // Find PAID / DELIVERED / SHIPPING orders past hold_until without active disputes/reports and not yet released
  const dueOrdersRes = await db
    .prepare(`
      SELECT * FROM seller_orders
      WHERE UPPER(COALESCE(status, '')) IN ('PAID', 'DELIVERED', 'SHIPPING')
        AND TRIM(COALESCE(report_reason, '')) = ''
        AND NOT (UPPER(COALESCE(payment_channel, '')) IN ('DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR') AND COALESCE(pending_manual_code, 0) = 1)
        AND hold_until IS NOT NULL
        AND datetime(hold_until) <= datetime('now')
        AND released_at IS NULL
        AND deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM seller_disputes sd
          WHERE sd.order_id = seller_orders.id
            AND UPPER(COALESCE(sd.status, '')) IN ('OPEN', 'IN_REVIEW', 'ESCALATED')
        )
      LIMIT 50
    `)
    .all<SellerOrderRecord>();

  const dueOrders = dueOrdersRes?.results || [];
  let successCount = 0;
  const errors: string[] = [];

  for (const order of dueOrders) {
    try {
      // Strict Platform Wallet isolation for DIRECT_SEPAY / DIRECT_MOMO orders (shop already received 100% real funds via bank/MoMo)
      const paymentChannelUpper = String((order as any).payment_channel || '').toUpperCase();
      if (
        paymentChannelUpper === 'DIRECT_SEPAY' ||
        paymentChannelUpper === 'DIRECT_MOMO' ||
        paymentChannelUpper === 'DIRECT_CRYPTO' ||
        paymentChannelUpper === 'DIRECT_ALIPAY' ||
        paymentChannelUpper === 'DIRECT_UNIVERSAL_QR'
      ) {
        const directRes = await releaseDirectGatewayOrderAtomic(db, order, {
          actor,
          nowIso,
          paymentChannelUpper,
          requirePaidStatusOnly: false,
          reasonPrefix: 'Auto-release wholesale funds for Affiliate order',
        });
        if (!directRes.success) {
          if (!directRes.alreadySettledOrIneligible) {
            errors.push(`Order ${order.id}: ${directRes.error || 'Direct gateway release error'}`);
          }
          continue;
        }
        successCount++;
        continue;
      }

      const isPhysical = String((order as any).product_type || '').toLowerCase() === 'physical' || Boolean((order as any).shipping_address);
      const feeRatePct = isPhysical ? config.affiliate_physical_fee_pct : config.affiliate_digital_fee_pct;
      const relRes = await releaseEscrowOrderAtomic(db, order, {
        isSellerOrderTable: true,
        sellerId: order.seller_id,
        actor,
        nowIso,
        isPhysical,
        feeRatePct,
        requirePaidOrDeliveredOnly: true,
      });
      if (!relRes.success) {
        if (!relRes.alreadySettledOrIneligible) {
          errors.push(`Order ${order.id}: ${relRes.error || relRes.message}`);
        }
        continue;
      }
      successCount++;
    } catch (err: any) {
      errors.push(`Order ${order.id}: ${err?.message || 'Escrow release error'}`);
    }
  }

  return {
    processed: dueOrders.length,
    successCount,
    errors,
  };
}

// Daily 3-Way Reconciliation (Orders - SePay - Ledger) (§7)
export async function runDailyReconciliation(
  db: D1Database,
  targetDateStr?: string,
  _actor = 'system'
): Promise<{
  runId: string;
  runDate: string;
  totalOrders: number;
  totalSepay: number;
  totalLedger: number;
  matchedCount: number;
  exceptionCount: number;
  status: 'COMPLETED' | 'COMPLETED_WITH_EXCEPTIONS';
  exceptions: ReconciliationExceptionRecord[];
}> {
  // Determine reconciliation date (defaults to yesterday in UTC+7)
  let runDate = targetDateStr;
  if (!runDate) {
    const d = new Date(Date.now() + 7 * 3600 * 1000 - 24 * 3600 * 1000);
    runDate = d.toISOString().slice(0, 10);
  }

  const runId = `rec_${runDate.replace(/-/g, '')}_${Date.now().toString(36)}`;
  const exceptions: ReconciliationExceptionRecord[] = [];
  const nowIso = new Date().toISOString();

  // 1. Orders ledger: all marketplace orders for the day (PAID, COMPLETED, REFUNDED)
  const ordersRes = await db
    .prepare(`
      SELECT id, order_code, seller_id, price_core, status, sepay_transaction_id,
             fee_core, refund_core, COALESCE(payment_channel, 'CORE') AS payment_channel,
             COALESCE(is_affiliate_order, 0) AS is_affiliate_order, released_at, created_at
      FROM seller_orders
      WHERE date(created_at, '+7 hours') = ?
        AND status IN ('PAID', 'COMPLETED', 'REFUNDED')
        AND deleted_at IS NULL
    `)
    .bind(runDate)
    .all<any>();
  const orders = ordersRes?.results || [];

  // 2. SePay transactions matching orders on that date
  const sepayRes = await db
    .prepare(`
      SELECT transaction_id, amount_in, status, note, created_at
      FROM sepay_transactions
      WHERE date(created_at, '+7 hours') = ?
        AND status = 'SUCCESS'
        AND (note LIKE '%ORD-QR-%' OR note LIKE '%ORD-%')
    `)
    .bind(runDate)
    .all<any>();
  const sepayTxs = sepayRes?.results || [];

  // 3. Ledger rows recorded on that date
  const ledgerRes = await db
    .prepare(`
      SELECT id, seller_id, order_id, type, amount_core, created_at
      FROM seller_ledger
      WHERE date(created_at, '+7 hours') = ?
    `)
    .bind(runDate)
    .all<any>();
  const ledgerLines = ledgerRes?.results || [];

  let matchedCount = 0;

  // Reconcile each order
  for (const ord of orders) {
    // Find matching SePay transaction for QR_SEPAY orders
    if (ord.sepay_transaction_id) {
      const tx = sepayTxs.find((t: any) => t.transaction_id === ord.sepay_transaction_id);
      if (!tx) {
        exceptions.push({
          id: `ex_${runId}_${ord.id}_notx`,
          run_id: runId,
          source: 'SEPAY',
          reference_id: ord.sepay_transaction_id,
          expected_amount: ord.price_core,
          actual_amount: 0,
          suggested_cause: `Order ${ord.order_code} references transaction ${ord.sepay_transaction_id}, which was not found in successful sepay_transactions for that date.`,
          status: 'OPEN',
          created_at: nowIso,
          updated_at: nowIso,
        });
      } else if (Number(tx.amount_in) !== Number(ord.price_core)) {
        exceptions.push({
          id: `ex_${runId}_${ord.id}_amt`,
          run_id: runId,
          source: 'ORDERS',
          reference_id: ord.order_code,
          expected_amount: ord.price_core,
          actual_amount: Number(tx.amount_in),
          suggested_cause: `Amount mismatch: Order ${ord.order_code} is ${ord.price_core} Core but SePay received ${tx.amount_in} VND.`,
          status: 'OPEN',
          created_at: nowIso,
          updated_at: nowIso,
        });
      }
    }

    // Verify corresponding HOLD ledger row (skip Direct Gateway orders as 0 Core is held in Platform Wallet)
    const payChannelUpper = String(ord.payment_channel || 'CORE').toUpperCase();
    const isDirectOrder =
      payChannelUpper === 'DIRECT_SEPAY' ||
      payChannelUpper === 'DIRECT_MOMO' ||
      payChannelUpper === 'DIRECT_CRYPTO' ||
      payChannelUpper === 'DIRECT_ALIPAY' ||
      payChannelUpper === 'DIRECT_UNIVERSAL_QR';
    if (isDirectOrder) {
      matchedCount++;
    } else {
      const holdLine = ledgerLines.find((l: any) => l.order_id === ord.id && l.type === 'HOLD');
      if (!holdLine) {
        exceptions.push({
          id: `ex_${runId}_${ord.id}_noheld`,
          run_id: runId,
          source: 'LEDGER',
          reference_id: ord.order_code,
          expected_amount: ord.price_core,
          actual_amount: 0,
          suggested_cause: `Order ${ord.order_code} is in status ${ord.status} but has no HOLD entry in seller_ledger.`,
          status: 'OPEN',
          created_at: nowIso,
          updated_at: nowIso,
        });
      } else {
        matchedCount++;
      }
    }
  }

  // 4. Reconcile each shop's 3-bucket balances against aggregated seller_ledger entries
  const sellersRes = await db
    .prepare("SELECT id, name, pending_balance_core, available_balance_core, withdrawn_balance_core FROM sellers WHERE deleted_at IS NULL")
    .all<any>();

  for (const sel of sellersRes?.results || []) {
    const allSellerLines = await db
      .prepare("SELECT id, order_id, type, amount_core, reason FROM seller_ledger WHERE seller_id = ? ORDER BY created_at ASC, rowid ASC")
      .bind(sel.id)
      .all<any>();

    let calcHeld = 0;
    let calcAvailable = 0;
    let calcWithdrawn = 0;
    const heldByOrder = new Map<string, number>();
    const releasedOrderIds = new Set<string>();

    for (const line of allSellerLines?.results || []) {
      const amt = Math.abs(Number(line.amount_core) || 0);
      const oid = String(line.order_id || '').trim();
      const lid = String(line.id || '');
      switch (line.type) {
        case 'HOLD':
          calcHeld += amt;
          if (oid) heldByOrder.set(oid, (heldByOrder.get(oid) || 0) + amt);
          break;
        case 'RELEASE': {
          if (oid) releasedOrderIds.add(oid);
          const heldForOrder = oid ? (heldByOrder.get(oid) || 0) : 0;
          if (heldForOrder > 0) {
            const deductHeld = lid.startsWith('ledg_rel_res_') ? heldForOrder : Math.min(heldForOrder, amt);
            calcHeld = Math.max(0, calcHeld - deductHeld);
            heldByOrder.set(oid, Math.max(0, heldForOrder - deductHeld));
          } else if (!lid.startsWith('ledg_rel_sup_') && !lid.startsWith('rel_aff_direct_')) {
            calcHeld = Math.max(0, calcHeld - amt);
          }
          calcAvailable += amt;
          break;
        }
        case 'FEE':
          if (!lid.startsWith('ledg_fee_aff_')) {
            calcAvailable = Math.max(0, calcAvailable - amt);
          }
          break;
        case 'DEAL_HUNTER_COMMISSION':
          calcAvailable += amt;
          break;
        case 'WITHDRAW':
          calcAvailable = Math.max(0, calcAvailable - amt);
          calcWithdrawn += amt;
          break;
        case 'REFUND': {
          const isPostReleaseClawback =
            (oid && releasedOrderIds.has(oid)) ||
            /da\s*giai\s*ngan|sau\s*giai\s*ngan|after.?release|available_balance/i.test(
              String(line.reason || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0110/g, 'D').replace(/\u0111/g, 'd')
            );
          if (isPostReleaseClawback) {
            calcAvailable = Math.max(0, calcAvailable - amt);
          } else {
            calcHeld = Math.max(0, calcHeld - amt);
            if (oid && heldByOrder.has(oid)) {
              heldByOrder.set(oid, Math.max(0, (heldByOrder.get(oid) || 0) - amt));
            }
          }
          break;
        }
        case 'ADJUST':
          calcAvailable += Number(line.amount_core) || 0;
          break;
      }
    }

    if (
      Math.abs(calcHeld - Number(sel.pending_balance_core || 0)) > 0.01 ||
      Math.abs(calcAvailable - Number(sel.available_balance_core || 0)) > 0.01 ||
      Math.abs(calcWithdrawn - Number(sel.withdrawn_balance_core || 0)) > 0.01
    ) {
      exceptions.push({
        id: `ex_${runId}_${sel.id}_balance`,
        run_id: runId,
        source: 'LEDGER',
        reference_id: sel.id,
        expected_amount: calcAvailable,
        actual_amount: Number(sel.available_balance_core || 0),
        suggested_cause: `3-bucket balance on sellers for "${sel.name}" diverges from seller_ledger totals (Held: ${sel.pending_balance_core} vs ${calcHeld}, Avail: ${sel.available_balance_core} vs ${calcAvailable}, Withdrawn: ${sel.withdrawn_balance_core} vs ${calcWithdrawn}).`,
        status: 'OPEN',
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
  }

  const runStatus = exceptions.length > 0 ? 'COMPLETED_WITH_EXCEPTIONS' : 'COMPLETED';

  // Persist reconciliation run in D1
  await db
    .prepare(`
      INSERT INTO reconciliation_runs (
        id, run_date, total_orders, total_sepay_transactions, total_ledger_lines,
        matched_count, exception_count, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      runId,
      runDate,
      orders.length,
      sepayTxs.length,
      ledgerLines.length,
      matchedCount,
      exceptions.length,
      runStatus,
      nowIso
    )
    .run();

  // Persist detected reconciliation exceptions
  for (const ex of exceptions) {
    await db
      .prepare(`
        INSERT INTO reconciliation_exceptions (
          id, run_id, source, reference_id, expected_amount, actual_amount,
          suggested_cause, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        ex.id,
        ex.run_id,
        ex.source,
        ex.reference_id,
        ex.expected_amount,
        ex.actual_amount,
        ex.suggested_cause,
        ex.status,
        ex.created_at,
        ex.updated_at
      )
      .run()
      .catch((e) => console.warn('[reconciliation exception insert error]', e));
  }

  return {
    runId,
    runDate,
    totalOrders: orders.length,
    totalSepay: sepayTxs.length,
    totalLedger: ledgerLines.length,
    matchedCount,
    exceptionCount: exceptions.length,
    status: runStatus,
    exceptions,
  };
}

// Normalize and generate VietQR EMVCo TLV payload (Napas 247)
export function crc16Ccitt(str: string): string {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    crc ^= (c << 8);
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xFFFF;
      } else {
        crc = (crc << 1) & 0xFFFF;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function removeVietnameseAccents(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/\u0110/g, 'D');
}

export const BANK_BIN_MAP: Record<string, string> = {
  // Complete Vietnam NAPAS Bank BIN directory (SSOT)
  TPBANK: '970423',
  TPB: '970423',
  TIENPHONGBANK: '970423',
  MBBANK: '970422',
  MB: '970422',
  QUANDOI: '970422',
  VIETCOMBANK: '970436',
  VCB: '970436',
  VIETINBANK: '970415',
  CTG: '970415',
  TECHCOMBANK: '970407',
  TCB: '970407',
  VPBANK: '970432',
  VPB: '970432',
  ACB: '970416',
  ACHAU: '970416',
  BIDV: '970418',
  SACOMBANK: '970403',
  STB: '970403',
  EXIMBANK: '970431',
  EIB: '970431',
  MSB: '970426',
  MARITIMEBANK: '970426',
  VIB: '970441',
  SHB: '970443',
  HDBANK: '970437',
  HDB: '970437',
  OCB: '970448',
  PHUONGDONG: '970448',
  AGRIBANK: '970405',
  VBARD: '970405',
  LPBANK: '970449',
  LIENVIETPOSTBANK: '970449',
  LPB: '970449',
  NAMABANK: '970428',
  NAB: '970428',
  SEABANK: '970440',
  ABBANK: '970425',
  ANBINH: '970425',
  BACABANK: '970409',
  BAB: '970409',
  BAOVIETBANK: '970438',
  BVB: '970438',
  CAKE: '546034',
  UBANK: '546035',
  TIMO: '963388',
  VIETABANK: '970427',
  VAB: '970427',
  VIETBANK: '970433',
  VIETCAPITALBANK: '970454',
  BVBANK: '970454',
  BANVIET: '970454',
  KIENLONGBANK: '970452',
  KLB: '970452',
  NCB: '970419',
  PGBANK: '970430',
  PVCOMBANK: '970412',
  SAIGONBANK: '970400',
  SGB: '970400',
  SCB: '970429',
  SHINHAN: '970424',
  SHINHANBANK: '970424',
  WOORI: '970457',
  WOORIBANK: '970457',
  HSBC: '458761',
  STANDARDCHARTERED: '970410',
  PUBLICBANK: '970439',
  CIMB: '422589',
  UOB: '970458',
  CBBANK: '970444',
  GPBANK: '970408',
  OCEANBANK: '970414',
  COOPBANK: '970446',
  INDOVINABANK: '970434',
  IVB: '970434',
  VRB: '970421',
  DONGABANK: '970406',
  DAB: '970406',
  VIKKI: '970406',
};

const SORTED_LONG_BANK_BIN_ENTRIES = Object.entries(BANK_BIN_MAP)
  .filter(([k]) => k.length >= 4)
  .sort((a, b) => b[0].length - a[0].length);

const VALID_DIRECT_NAPAS_BINS = new Set<string>(Object.values(BANK_BIN_MAP));

export function getBankBin(bankName: string): string {
  const raw = removeVietnameseAccents(String(bankName || '')).toUpperCase().trim();
  const clean = raw.replace(/[^A-Z0-9]/g, '');
  if (!clean) {
    throw new Error('INVALID_VIETQR_BANK: Missing bank name or VietQR BIN code.');
  }
  // 1. Direct 6-digit NAPAS/VietQR BIN pass-through
  if (/^9704\d{2}$/.test(clean) || VALID_DIRECT_NAPAS_BINS.has(clean)) {
    return clean;
  }
  // 2. Exact normalized match (handles MB, VCB, ACB, TPB, SACOMBANK, EXIMBANK, etc.)
  if (BANK_BIN_MAP[clean]) {
    return BANK_BIN_MAP[clean];
  }
  // 3. Word-token match for short abbreviations (e.g., "MB Bank", "NH VCB") — prevents MB matching SACOMBANK/EXIMBANK
  const tokens = raw.split(/[^A-Z0-9]+/).filter(Boolean);
  for (const tok of tokens) {
    if (BANK_BIN_MAP[tok]) return BANK_BIN_MAP[tok];
  }
  // 4. Substring match ONLY for unambiguous >= 4-char names sorted longest-first
  for (const [key, bin] of SORTED_LONG_BANK_BIN_ENTRIES) {
    if (clean.includes(key)) return bin;
  }
  throw new Error(`INVALID_VIETQR_BANK: Bank "${String(bankName || '').trim().slice(0, 60)}" does not match a valid NAPAS BIN code.`);
}

export function tlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function generateVietQrPayload(params: {
  bankName: string;
  accountNumber: string;
  amount: number;
  content: string;
}): string {
  const bin = getBankBin(params.bankName);
  const cleanAcc = params.accountNumber.trim().replace(/\s+/g, '');
  const cleanContent = removeVietnameseAccents(params.content.trim()).slice(0, 50);

  const sub00 = tlv('00', 'A000000727');
  const subBank = tlv('00', bin) + tlv('01', cleanAcc);
  const sub01 = tlv('01', subBank);
  const sub02 = tlv('02', 'QRIBFTTA');
  const tag38 = tlv('38', sub00 + sub01 + sub02);

  const isDynamic = params.amount > 0;
  let raw =
    tlv('00', '01') +
    tlv('01', isDynamic ? '12' : '11') +
    tag38 +
    tlv('53', '704');

  if (isDynamic) {
    raw += tlv('54', String(Math.round(params.amount)));
  }
  raw += tlv('58', 'VN');

  if (cleanContent) {
    const sub08 = tlv('08', cleanContent);
    raw += tlv('62', sub08);
  }

  raw += '6304';
  const checksum = crc16Ccitt(raw);
  return raw + checksum;
}

// Automatically evaluate batch defect rate and freeze remaining codes if threshold exceeded (§5.2)
export async function checkAndFreezeBatchIfHighErrorRate(db: D1Database, batchId: string): Promise<boolean> {
  if (!batchId) return false;
  try {
    const config = await getMarketplaceConfig(db);
    const stats = await db
      .prepare(`
        SELECT 
          COUNT(*) as total_count,
          SUM(CASE WHEN status = 'REPORTED' THEN 1 ELSE 0 END) as reported_count
        FROM seller_codes
        WHERE batch_id = ? AND deleted_at IS NULL
      `)
      .bind(batchId)
      .first<{ total_count: number; reported_count: number }>();

    if (stats && stats.total_count >= config.min_batch_size_for_freeze) {
      const errorRate = (stats.reported_count || 0) / stats.total_count;
      if (errorRate >= config.batch_freeze_error_rate) {
        // Automatically freeze remaining IN_STOCK codes in this batch by transitioning them to RECALLED
        await db
          .prepare(`
            UPDATE seller_codes 
            SET status = 'RECALLED', recalled_at = datetime('now'), updated_at = datetime('now')
            WHERE batch_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
          `)
          .bind(batchId)
          .run();
        return true;
      }
    }
  } catch (err) {
    console.warn('[checkAndFreezeBatchIfHighErrorRate error]', err);
  }
  return false;
}
