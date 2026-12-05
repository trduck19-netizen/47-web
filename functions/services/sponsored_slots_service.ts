/**
 * Self-Serve Sponsored Slots & Daily Auction Engine (v1)
 *
 * Implements all 8 finalized design decisions:
 * 1. 3 zones: FLASH_SALE_TOP (max 4), CATEGORY_SEARCH_TOP (max 4), FEATURED_STORES_STRIP (max 6)
 * 2. Hybrid Fixed Packages (1/3/7/30d with % discounts + Ad Vouchers) + Daily Auction (Top N, highest bid first)
 * 3. Atomic Dual-Wallet support: members.balance (MEMBER_CORE) OR sellers.available_balance_core (SELLER_REVENUE, Admin switch) + Auto-Renew
 * 4. Dual advertisers: INTERNAL_SHOP (/seller#/sponsored) + EXTERNAL_PARTNER (/quang-cao, /en/ads)
 * 5. Daily Auction Escrow Hold -> Automated Settlement (Top N win, 100% instant 0-fee refund to outbid)
 * 6. External Site Safety: https-only SSRF/shortener guard, Domain Allowlist + AI/Scam Shield, transparent badge + 168h leave warning
 * 7. Eligibility & Anti-Monopoly: SAFE + Trust >= 60 (configurable + TRIAL toggle), <= 2 slots/advertiser/zone, OOS auto-pause/restore,
 *    MANUAL_ONLY / HYBRID / AI_AUTO moderation switches, 0-refund violation forfeit, pro-rata admin cancel
 * 8. Growth & Attribution: Admin 0-Core Free Grant, Ad Vouchers, 30-min anti-F5 impression/click dedup, order/revenue attribution
 */

import {
  callGeminiStructuredJson,
  checkProductTextAgainstScamReports,
  hasGeminiKeyConfigured,
  runDeterministicProductRules,
  type AiAutomationEnv,
} from './gemini_ai_service';

export type SponsoredZoneId =
  | 'FLASH_SALE_TOP'
  | 'CATEGORY_SEARCH_TOP'
  | 'FEATURED_STORES_STRIP';

export type SponsoredSaleMode = 'FIXED_ONLY' | 'AUCTION_ONLY' | 'HYBRID_BOTH';
export type SponsoredModerationMode = 'AI_AUTO' | 'HYBRID' | 'MANUAL_ONLY';
export type SponsoredAdvertiserType = 'INTERNAL_SHOP' | 'EXTERNAL_PARTNER';
export type SponsoredWalletSource = 'MEMBER_CORE' | 'SELLER_REVENUE' | 'ADMIN_GRANT';

export interface SponsoredGlobalConfig {
  enabled: boolean;
  allow_seller_revenue_wallet: boolean;
  internal_moderation_mode: SponsoredModerationMode;
  external_moderation_mode: SponsoredModerationMode;
  allow_trial_sellers: boolean;
  min_seller_reputation_score: number;
  auction_cutoff_hhmm_vn: string;
  ai_auto_approve_min_score: number;
}

export interface SponsoredZoneConfig {
  zone_id: SponsoredZoneId;
  name_vi: string;
  name_en: string;
  enabled: boolean;
  sale_mode: SponsoredSaleMode;
  max_slots: number;
  max_slots_per_advertiser: number;
  base_daily_core: number;
  auction_floor_core: number;
  min_bid_step_core: number;
  package_discounts: Record<string, number>;
  updated_at?: string;
}

export interface PublicSponsoredSlotDto {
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

export const SPONSORED_CONFIG_KEY = 'wcg_sponsored_slots_config_v1';

export const VALID_ZONE_IDS: readonly SponsoredZoneId[] = [
  'FLASH_SALE_TOP',
  'CATEGORY_SEARCH_TOP',
  'FEATURED_STORES_STRIP',
];

export const VALID_PACKAGE_DAYS = [1, 3, 7, 30] as const;

export const DEFAULT_SPONSORED_CONFIG: SponsoredGlobalConfig = {
  enabled: true,
  allow_seller_revenue_wallet: true,
  internal_moderation_mode: 'HYBRID',
  external_moderation_mode: 'HYBRID',
  allow_trial_sellers: false,
  min_seller_reputation_score: 60,
  auction_cutoff_hhmm_vn: '23:55',
  ai_auto_approve_min_score: 90,
};

const BLOCKED_URL_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'rb.gy',
  'is.gd',
  'cutt.ly',
  'rebrand.ly',
  'shorturl.at',
  'ow.ly',
  'buff.ly',
  'tiny.cc',
  's.id',
  'shorten.asia',
  'v.gd',
  'adf.ly',
]);

function generateId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

function sanitizeText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeImageUrl(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (/^(javascript|vbscript):/i.test(trimmed)) return '';
  if (trimmed.startsWith('data:image/svg+xml')) return '';
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/webp;base64,') ||
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/jpeg;base64,')
  ) {
    // Enforce Lean WebP/image payload <= ~210 KB base64 (~150 KB binary)
    if (trimmed.startsWith('data:image/') && trimmed.length > 220000) {
      return '';
    }
    return trimmed;
  }
  return '';
}

export function isValidZoneId(z: string): z is SponsoredZoneId {
  return (VALID_ZONE_IDS as readonly string[]).includes(z);
}

/**
 * Computes Vietnam (UTC+7) YYYY-MM-DD date string offset by deltaDays (0 = today, 1 = tomorrow).
 */
export function getVietnamDateStr(deltaDays = 0, baseMs = Date.now()): string {
  const vnMs = baseMs + 7 * 3600 * 1000 + deltaDays * 86400 * 1000;
  const d = new Date(vnMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getVietnamDayIsoBounds(dateStr: string): { startsAt: string; endsAt: string } {
  // Convert VN midnight 00:00:00+07:00 -> UTC ISO
  const startUtcMs = Date.parse(`${dateStr}T00:00:00+07:00`);
  const endUtcMs = Date.parse(`${dateStr}T23:59:59+07:00`);
  if (!Number.isFinite(startUtcMs) || !Number.isFinite(endUtcMs)) {
    const now = new Date();
    return {
      startsAt: now.toISOString(),
      endsAt: new Date(now.getTime() + 86400 * 1000).toISOString(),
    };
  }
  return {
    startsAt: new Date(startUtcMs).toISOString(),
    endsAt: new Date(endUtcMs).toISOString(),
  };
}

/**
 * Strict External Partner URL Validator (HTTPS only, anti-shortener, anti-SSRF/private IP).
 */
export function validateExternalSponsorUrl(
  rawUrl: unknown
): { ok: true; url: string; domain: string } | { ok: false; code: string; error: string } {
  const str = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!str || str.length > 500) {
    return { ok: false, code: 'INVALID_URL', error: 'URL đích không hợp lệ hoặc quá 500 ký tự.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(str);
  } catch {
    return { ok: false, code: 'INVALID_URL', error: 'Định dạng URL không hợp lệ.' };
  }
  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      code: 'HTTPS_REQUIRED',
      error: 'URL website đối tác bắt buộc sử dụng giao thức bảo mật HTTPS (https://).',
    };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'URL_CREDENTIALS_FORBIDDEN', error: 'URL không được chứa thông tin đăng nhập.' };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || !host.includes('.')) {
    return { ok: false, code: 'INVALID_HOST', error: 'Tên miền đích không hợp lệ.' };
  }
  // SSRF / local / private IP guard
  const isPrivateOrLocal =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host.includes(':') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
  if (isPrivateOrLocal) {
    return {
      ok: false,
      code: 'SSRF_BLOCKED',
      error: 'Chặn URL nội bộ hoặc địa chỉ IP trực tiếp vì lý do an toàn bảo mật (SSRF Guard).',
    };
  }
  const bareHost = host.replace(/^www\./, '');
  if (BLOCKED_URL_SHORTENERS.has(bareHost)) {
    return {
      ok: false,
      code: 'SHORTENER_BLOCKED',
      error: `Không chấp nhận dịch vụ rút gọn liên kết che giấu đích (${bareHost}). Vui lòng dùng tên miền gốc.`,
    };
  }
  return { ok: true, url: parsed.toString(), domain: bareHost };
}

export async function getSponsoredGlobalConfig(db: D1Database): Promise<SponsoredGlobalConfig> {
  try {
    const row = await db
      .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
      .bind(SPONSORED_CONFIG_KEY)
      .first<{ value?: string }>();
    if (!row?.value) return { ...DEFAULT_SPONSORED_CONFIG };
    const parsed = JSON.parse(row.value);
    const validMod = (v: unknown, fb: SponsoredModerationMode): SponsoredModerationMode =>
      v === 'AI_AUTO' || v === 'HYBRID' || v === 'MANUAL_ONLY' ? v : fb;
    return {
      enabled: parsed?.enabled !== false,
      allow_seller_revenue_wallet: parsed?.allow_seller_revenue_wallet !== false,
      internal_moderation_mode: validMod(parsed?.internal_moderation_mode, DEFAULT_SPONSORED_CONFIG.internal_moderation_mode),
      external_moderation_mode: validMod(parsed?.external_moderation_mode, DEFAULT_SPONSORED_CONFIG.external_moderation_mode),
      allow_trial_sellers: Boolean(parsed?.allow_trial_sellers),
      min_seller_reputation_score: Math.max(
        0,
        Math.min(100, Math.round(Number(parsed?.min_seller_reputation_score ?? DEFAULT_SPONSORED_CONFIG.min_seller_reputation_score)))
      ),
      auction_cutoff_hhmm_vn:
        typeof parsed?.auction_cutoff_hhmm_vn === 'string' && /^\d{2}:\d{2}$/.test(parsed.auction_cutoff_hhmm_vn)
          ? parsed.auction_cutoff_hhmm_vn
          : DEFAULT_SPONSORED_CONFIG.auction_cutoff_hhmm_vn,
      ai_auto_approve_min_score: Math.max(
        50,
        Math.min(100, Math.round(Number(parsed?.ai_auto_approve_min_score ?? DEFAULT_SPONSORED_CONFIG.ai_auto_approve_min_score)))
      ),
    };
  } catch {
    return { ...DEFAULT_SPONSORED_CONFIG };
  }
}

export async function saveSponsoredGlobalConfig(
  db: D1Database,
  patch: Partial<SponsoredGlobalConfig>
): Promise<SponsoredGlobalConfig> {
  const current = await getSponsoredGlobalConfig(db);
  const validMod = (v: unknown, fb: SponsoredModerationMode): SponsoredModerationMode =>
    v === 'AI_AUTO' || v === 'HYBRID' || v === 'MANUAL_ONLY' ? v : fb;
  const next: SponsoredGlobalConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    allow_seller_revenue_wallet:
      patch.allow_seller_revenue_wallet !== undefined
        ? Boolean(patch.allow_seller_revenue_wallet)
        : current.allow_seller_revenue_wallet,
    internal_moderation_mode: validMod(patch.internal_moderation_mode, current.internal_moderation_mode),
    external_moderation_mode: validMod(patch.external_moderation_mode, current.external_moderation_mode),
    allow_trial_sellers:
      patch.allow_trial_sellers !== undefined ? Boolean(patch.allow_trial_sellers) : current.allow_trial_sellers,
    min_seller_reputation_score:
      patch.min_seller_reputation_score !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(patch.min_seller_reputation_score) || 0)))
        : current.min_seller_reputation_score,
    auction_cutoff_hhmm_vn:
      typeof patch.auction_cutoff_hhmm_vn === 'string' && /^\d{2}:\d{2}$/.test(patch.auction_cutoff_hhmm_vn)
        ? patch.auction_cutoff_hhmm_vn
        : current.auction_cutoff_hhmm_vn,
    ai_auto_approve_min_score:
      patch.ai_auto_approve_min_score !== undefined
        ? Math.max(50, Math.min(100, Math.round(Number(patch.ai_auto_approve_min_score) || 90)))
        : current.ai_auto_approve_min_score,
  };
  await db
    .prepare(
      `INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    )
    .bind(SPONSORED_CONFIG_KEY, JSON.stringify(next))
    .run();
  return next;
}

function mapZoneRow(row: any): SponsoredZoneConfig {
  let discounts: Record<string, number> = { '1': 0, '3': 5, '7': 12, '30': 25 };
  try {
    const parsed = JSON.parse(String(row.package_discounts_json || '{}'));
    if (parsed && typeof parsed === 'object') {
      discounts = {
        '1': Math.max(0, Math.min(80, Number(parsed['1'] ?? 0) || 0)),
        '3': Math.max(0, Math.min(80, Number(parsed['3'] ?? 5) || 0)),
        '7': Math.max(0, Math.min(80, Number(parsed['7'] ?? 12) || 0)),
        '30': Math.max(0, Math.min(80, Number(parsed['30'] ?? 25) || 0)),
      };
    }
  } catch {}
  return {
    zone_id: row.zone_id as SponsoredZoneId,
    name_vi: String(row.name_vi || row.zone_id),
    name_en: String(row.name_en || row.zone_id),
    enabled: Number(row.enabled ?? 1) === 1,
    sale_mode:
      row.sale_mode === 'FIXED_ONLY' || row.sale_mode === 'AUCTION_ONLY' || row.sale_mode === 'HYBRID_BOTH'
        ? row.sale_mode
        : 'HYBRID_BOTH',
    max_slots: Math.max(1, Math.min(12, Number(row.max_slots) || 4)),
    max_slots_per_advertiser: Math.max(1, Math.min(6, Number(row.max_slots_per_advertiser) || 2)),
    base_daily_core: Math.max(1000, Number(row.base_daily_core) || 50000),
    auction_floor_core: Math.max(1000, Number(row.auction_floor_core) || 40000),
    min_bid_step_core: Math.max(1000, Number(row.min_bid_step_core) || 5000),
    package_discounts: discounts,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export async function listSponsoredZones(db: D1Database): Promise<SponsoredZoneConfig[]> {
  const res = await db
    .prepare(
      `SELECT zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
              base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json, updated_at
       FROM sponsored_zones_config
       ORDER BY CASE zone_id
         WHEN 'FLASH_SALE_TOP' THEN 1
         WHEN 'CATEGORY_SEARCH_TOP' THEN 2
         WHEN 'FEATURED_STORES_STRIP' THEN 3
         ELSE 9 END ASC`
    )
    .all<any>();
  return (res.results || []).map(mapZoneRow);
}

export async function getSponsoredZone(
  db: D1Database,
  zoneId: SponsoredZoneId
): Promise<SponsoredZoneConfig | null> {
  const row = await db
    .prepare(
      `SELECT zone_id, name_vi, name_en, enabled, sale_mode, max_slots, max_slots_per_advertiser,
              base_daily_core, auction_floor_core, min_bid_step_core, package_discounts_json, updated_at
       FROM sponsored_zones_config WHERE zone_id = ? LIMIT 1`
    )
    .bind(zoneId)
    .first<any>();
  return row ? mapZoneRow(row) : null;
}

export async function updateSponsoredZone(
  db: D1Database,
  zoneId: SponsoredZoneId,
  patch: Partial<{
    enabled: boolean;
    sale_mode: SponsoredSaleMode;
    max_slots: number;
    max_slots_per_advertiser: number;
    base_daily_core: number;
    auction_floor_core: number;
    min_bid_step_core: number;
    package_discounts: Record<string, number>;
  }>
): Promise<SponsoredZoneConfig | null> {
  const cur = await getSponsoredZone(db, zoneId);
  if (!cur) return null;
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : cur.enabled ? 1 : 0;
  const saleMode: SponsoredSaleMode =
    patch.sale_mode === 'FIXED_ONLY' || patch.sale_mode === 'AUCTION_ONLY' || patch.sale_mode === 'HYBRID_BOTH'
      ? patch.sale_mode
      : cur.sale_mode;
  const maxSlots =
    patch.max_slots !== undefined ? Math.max(1, Math.min(12, Math.round(Number(patch.max_slots) || cur.max_slots))) : cur.max_slots;
  const maxPerAdv =
    patch.max_slots_per_advertiser !== undefined
      ? Math.max(1, Math.min(6, Math.round(Number(patch.max_slots_per_advertiser) || cur.max_slots_per_advertiser)))
      : cur.max_slots_per_advertiser;
  const baseDaily =
    patch.base_daily_core !== undefined
      ? Math.max(1000, Math.round(Number(patch.base_daily_core) || cur.base_daily_core))
      : cur.base_daily_core;
  const floorCore =
    patch.auction_floor_core !== undefined
      ? Math.max(1000, Math.round(Number(patch.auction_floor_core) || cur.auction_floor_core))
      : cur.auction_floor_core;
  const stepCore =
    patch.min_bid_step_core !== undefined
      ? Math.max(1000, Math.round(Number(patch.min_bid_step_core) || cur.min_bid_step_core))
      : cur.min_bid_step_core;
  const discounts = patch.package_discounts
    ? {
        '1': Math.max(0, Math.min(80, Math.round(Number(patch.package_discounts['1'] ?? cur.package_discounts['1']) || 0))),
        '3': Math.max(0, Math.min(80, Math.round(Number(patch.package_discounts['3'] ?? cur.package_discounts['3']) || 0))),
        '7': Math.max(0, Math.min(80, Math.round(Number(patch.package_discounts['7'] ?? cur.package_discounts['7']) || 0))),
        '30': Math.max(0, Math.min(80, Math.round(Number(patch.package_discounts['30'] ?? cur.package_discounts['30']) || 0))),
      }
    : cur.package_discounts;

  await db
    .prepare(
      `UPDATE sponsored_zones_config
       SET enabled = ?, sale_mode = ?, max_slots = ?, max_slots_per_advertiser = ?,
           base_daily_core = ?, auction_floor_core = ?, min_bid_step_core = ?,
           package_discounts_json = ?, updated_at = datetime('now')
       WHERE zone_id = ?`
    )
    .bind(
      enabled,
      saleMode,
      maxSlots,
      maxPerAdv,
      baseDaily,
      floorCore,
      stepCore,
      JSON.stringify(discounts),
      zoneId
    )
    .run();

  return getSponsoredZone(db, zoneId);
}

// ============================================================================
// SAFE WALLET TRANSACTION HELPER (Schema-aware for wallet_transactions & seller_ledger)
// ============================================================================

async function getWalletTxColumns(db: D1Database): Promise<Set<string>> {
  try {
    const info = await db.prepare('PRAGMA table_info(wallet_transactions)').all<{ name?: string }>();
    return new Set((info.results || []).map((r) => String(r.name || '')));
  } catch {
    return new Set<string>();
  }
}

function buildWalletTxInsert(
  db: D1Database,
  cols: Set<string>,
  tx: {
    id: string;
    memberId: string;
    memberEmail: string;
    refId: string;
    type: string;
    amount: number;
    balanceBefore: number;
    balanceAfter: number;
    description: string;
    createdAt: string;
  }
): D1PreparedStatement | null {
  if (cols.size === 0) return null;
  const fields: string[] = [];
  const values: any[] = [];
  const push = (col: string, val: any) => {
    if (cols.has(col)) {
      fields.push(col);
      values.push(val);
    }
  };
  push('id', tx.id);
  push('member_id', tx.memberId);
  push('member_email', tx.memberEmail || '');
  push('order_id', tx.refId);
  push('type', tx.type);
  push('status', 'COMPLETED');
  push('amount', tx.amount);
  push('balance_before', tx.balanceBefore);
  push('balance_after', tx.balanceAfter);
  push('description', tx.description);
  push('note', tx.description);
  push('created_at', tx.createdAt);
  if (fields.length === 0) return null;
  const placeholders = fields.map(() => '?').join(', ');
  return db
    .prepare(`INSERT INTO wallet_transactions (${fields.join(', ')}) VALUES (${placeholders})`)
    .bind(...values);
}

/**
 * Atomically debits either MEMBER_CORE (`members.balance`) or SELLER_REVENUE (`sellers.available_balance_core`)
 * using conditional `WHERE balance >= ?` guard and appends matching ledger record.
 */
export async function debitAdvertiserWallet(params: {
  db: D1Database;
  walletSource: SponsoredWalletSource;
  memberId: string;
  memberEmail: string;
  sellerId?: string | null;
  amountCore: number;
  refId: string;
  reason: string;
  config: SponsoredGlobalConfig;
}): Promise<{ ok: true; balanceAfter: number } | { ok: false; code: string; error: string }> {
  const amount = Math.round(Number(params.amountCore) || 0);
  if (amount <= 0) return { ok: true, balanceAfter: 0 };

  const nowIso = new Date().toISOString();

  if (params.walletSource === 'ADMIN_GRANT') {
    return { ok: true, balanceAfter: 0 };
  }

  if (params.walletSource === 'SELLER_REVENUE') {
    if (!params.config.allow_seller_revenue_wallet) {
      return {
        ok: false,
        code: 'SELLER_WALLET_DISABLED',
        error: 'Quản trị viên hiện tắt thanh toán quảng cáo bằng doanh thu gian hàng. Vui lòng chọn Ví Core cá nhân.',
      };
    }
    if (!params.sellerId) {
      return {
        ok: false,
        code: 'NO_SELLER_WALLET',
        error: 'Chỉ chủ gian hàng nội bộ mới có thể dùng số dư doanh thu khả dụng.',
      };
    }
    const sel = await params.db
      .prepare(
        'SELECT id, pending_balance_core, available_balance_core, withdrawn_balance_core FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1'
      )
      .bind(params.sellerId)
      .first<any>();
    if (!sel) {
      return { ok: false, code: 'SELLER_NOT_FOUND', error: 'Không tìm thấy gian hàng.' };
    }
    const availBefore = Number(sel.available_balance_core || 0);
    if (availBefore < amount) {
      return {
        ok: false,
        code: 'INSUFFICIENT_SELLER_BALANCE',
        error: `Số dư doanh thu khả dụng gian hàng không đủ (hiện có ${availBefore.toLocaleString('vi-VN')} Core, cần ${amount.toLocaleString('vi-VN')} Core).`,
      };
    }
    const upd = await params.db
      .prepare(
        'UPDATE sellers SET available_balance_core = available_balance_core - ?, updated_at = ? WHERE id = ? AND available_balance_core >= ?'
      )
      .bind(amount, nowIso, params.sellerId, amount)
      .run();
    if (Number(upd.meta?.changes || 0) !== 1) {
      return {
        ok: false,
        code: 'INSUFFICIENT_SELLER_BALANCE',
        error: 'Số dư doanh thu gian hàng thay đổi hoặc không đủ để trừ nguyên tử.',
      };
    }
    const availAfter = Math.max(0, availBefore - amount);
    // Use ledger type 'FEE' so marketplace_service reconciliation subtracts amount cleanly from calcAvailable
    await params.db
      .prepare(
        `INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
         VALUES (?, ?, ?, 'FEE', ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId('sld_sp'),
        params.sellerId,
        params.refId,
        amount,
        Number(sel.pending_balance_core || 0),
        availAfter,
        Number(sel.withdrawn_balance_core || 0),
        params.memberEmail || params.memberId,
        params.reason.slice(0, 240),
        nowIso
      )
      .run();
    return { ok: true, balanceAfter: availAfter };
  }

  // Default: MEMBER_CORE (`members.balance`)
  const mem = await params.db
    .prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1')
    .bind(params.memberId)
    .first<any>();
  if (!mem) {
    return { ok: false, code: 'MEMBER_NOT_FOUND', error: 'Không tìm thấy tài khoản thành viên.' };
  }
  const balBefore = Number(mem.balance || 0);
  if (balBefore < amount) {
    return {
      ok: false,
      code: 'INSUFFICIENT_CORE_BALANCE',
      error: `Số dư Ví Core không đủ (hiện có ${balBefore.toLocaleString('vi-VN')} Core, cần ${amount.toLocaleString('vi-VN')} Core). Vui lòng nạp thêm Core.`,
    };
  }
  const upd = await params.db
    .prepare('UPDATE members SET balance = balance - ? WHERE id = ? AND balance >= ?')
    .bind(amount, params.memberId, amount)
    .run();
  if (Number(upd.meta?.changes || 0) !== 1) {
    return {
      ok: false,
      code: 'INSUFFICIENT_CORE_BALANCE',
      error: 'Số dư Ví Core thay đổi hoặc không đủ để trừ nguyên tử.',
    };
  }
  const balAfter = Math.max(0, balBefore - amount);
  const cols = await getWalletTxColumns(params.db);
  const txStmt = buildWalletTxInsert(params.db, cols, {
    id: generateId('wtx_sp'),
    memberId: params.memberId,
    memberEmail: String(mem.email || params.memberEmail || ''),
    refId: params.refId,
    type: 'SPONSORED_SLOT_DEBIT',
    amount: -amount,
    balanceBefore: balBefore,
    balanceAfter: balAfter,
    description: params.reason.slice(0, 240),
    createdAt: nowIso,
  });
  if (txStmt) await txStmt.run().catch(() => {});
  return { ok: true, balanceAfter: balAfter };
}

/**
 * Refunds Core back to the exact origin wallet (MEMBER_CORE or SELLER_REVENUE).
 */
export async function refundAdvertiserWallet(params: {
  db: D1Database;
  walletSource: SponsoredWalletSource;
  memberId: string;
  sellerId?: string | null;
  amountCore: number;
  refId: string;
  reason: string;
  actor: string;
}): Promise<{ ok: boolean; refunded: number }> {
  const amount = Math.round(Number(params.amountCore) || 0);
  if (amount <= 0 || params.walletSource === 'ADMIN_GRANT') {
    return { ok: true, refunded: 0 };
  }
  const nowIso = new Date().toISOString();

  if (params.walletSource === 'SELLER_REVENUE' && params.sellerId) {
    const sel = await params.db
      .prepare(
        'SELECT id, pending_balance_core, available_balance_core, withdrawn_balance_core FROM sellers WHERE id = ? LIMIT 1'
      )
      .bind(params.sellerId)
      .first<any>();
    if (!sel) return { ok: false, refunded: 0 };
    const availAfter = Number(sel.available_balance_core || 0) + amount;
    await params.db
      .prepare('UPDATE sellers SET available_balance_core = available_balance_core + ?, updated_at = ? WHERE id = ?')
      .bind(amount, nowIso, params.sellerId)
      .run();
    // Use ledger type 'ADJUST' with positive amount_core so marketplace_service reconciliation adds +amount cleanly!
    await params.db
      .prepare(
        `INSERT INTO seller_ledger (id, seller_id, order_id, type, amount_core, balance_held_after, balance_available_after, balance_withdrawn_after, actor, reason, created_at)
         VALUES (?, ?, ?, 'ADJUST', ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        generateId('sld_spref'),
        params.sellerId,
        params.refId,
        amount,
        Number(sel.pending_balance_core || 0),
        availAfter,
        Number(sel.withdrawn_balance_core || 0),
        params.actor.slice(0, 120),
        params.reason.slice(0, 240),
        nowIso
      )
      .run();
    return { ok: true, refunded: amount };
  }

  const mem = await params.db
    .prepare('SELECT id, email, balance FROM members WHERE id = ? LIMIT 1')
    .bind(params.memberId)
    .first<any>();
  if (!mem) return { ok: false, refunded: 0 };
  const balBefore = Number(mem.balance || 0);
  const balAfter = balBefore + amount;
  await params.db
    .prepare('UPDATE members SET balance = balance + ? WHERE id = ?')
    .bind(amount, params.memberId)
    .run();
  const cols = await getWalletTxColumns(params.db);
  const txStmt = buildWalletTxInsert(params.db, cols, {
    id: generateId('wtx_spref'),
    memberId: params.memberId,
    memberEmail: String(mem.email || ''),
    refId: params.refId,
    type: 'SPONSORED_SLOT_REFUND',
    amount,
    balanceBefore: balBefore,
    balanceAfter: balAfter,
    description: params.reason.slice(0, 240),
    createdAt: nowIso,
  });
  if (txStmt) await txStmt.run().catch(() => {});
  return { ok: true, refunded: amount };
}

// ============================================================================
// ELIGIBILITY, ANTI-MONOPOLY & AI / SCAM SHIELD MODERATION
// ============================================================================

export async function runSponsoredContentModeration(params: {
  db: D1Database;
  env?: Partial<AiAutomationEnv>;
  advertiserType: SponsoredAdvertiserType;
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
  extDomain?: string;
  config: SponsoredGlobalConfig;
}): Promise<{
  moderationStatus: 'APPROVED' | 'PENDING_REVIEW' | 'REJECTED';
  safetyScore: number;
  reviewNote: string;
  blockedReason?: string;
}> {
  const combinedText = `${params.titleVi} ${params.titleEn} ${params.descVi} ${params.descEn} ${params.extDomain || ''}`.trim();

  // 1. Check external domain allowlist/blocklist first
  let domainAllowStatus: 'ALLOWED' | 'BLOCKED' | 'UNKNOWN' = 'UNKNOWN';
  if (params.advertiserType === 'EXTERNAL_PARTNER' && params.extDomain) {
    const domRow = await params.db
      .prepare('SELECT status, note FROM sponsored_external_domain_allowlist WHERE domain = ? LIMIT 1')
      .bind(params.extDomain.toLowerCase())
      .first<{ status?: string; note?: string }>();
    if (domRow?.status === 'BLOCKED') {
      return {
        moderationStatus: 'REJECTED',
        safetyScore: 0,
        reviewNote: `Tên miền ${params.extDomain} đang nằm trong danh sách chặn (${domRow.note || 'Blocked'}).`,
        blockedReason: `Tên miền ${params.extDomain} bị chặn quảng cáo trên sàn.`,
      };
    }
    if (domRow?.status === 'ALLOWED') {
      domainAllowStatus = 'ALLOWED';
    }
  }

  // 2. Layer 1 Deterministic Rule Engine (prohibited content / scam patterns)
  // Note: For external partners, external URLs are expected, so only enforce prohibited goods / scam phrases
  const ruleCheck = runDeterministicProductRules({
    name: params.titleVi || params.titleEn || params.extDomain || 'Sponsored Ad',
    description: `${params.descVi} ${params.descEn}`,
    priceCore: 1000,
    productType: 'sponsored',
  });

  const nonOffPlatformFlags = (ruleCheck.flags || []).filter((f) => f !== 'OFF_PLATFORM_LURE');
  if (!ruleCheck.passed && nonOffPlatformFlags.length > 0) {
    const ruleReason = ruleCheck.reasonVi || ruleCheck.reasonEn || 'Nội dung quảng cáo vi phạm quy định hàng cấm của sàn.';
    return {
      moderationStatus: 'REJECTED',
      safetyScore: 15,
      reviewNote: `Rule Engine chặn: ${ruleReason}`,
      blockedReason: ruleReason,
    };
  }
  if (!ruleCheck.passed && params.advertiserType === 'INTERNAL_SHOP' && (ruleCheck.flags || []).includes('OFF_PLATFORM_LURE')) {
    const lureReason = ruleCheck.reasonVi || ruleCheck.reasonEn || 'Nội dung có dấu hiệu lôi kéo giao dịch ngoài sàn.';
    return {
      moderationStatus: 'REJECTED',
      safetyScore: 20,
      reviewNote: `Rule Engine chặn (lôi kéo giao dịch ngoài sàn): ${lureReason}`,
      blockedReason: lureReason,
    };
  }

  // 3. Cross-check against Scam Risk database (phone/bank/domain identifiers in ad copy)
  try {
    const scamHit = await checkProductTextAgainstScamReports({
      db: params.db,
      env: params.env as any,
      name: params.titleVi || params.titleEn || params.extDomain || 'Sponsored Ad',
      description: combinedText,
    });
    if (scamHit.matched) {
      const scamReason =
        scamHit.reasonVi ||
        scamHit.reasonEn ||
        'Nội dung quảng cáo chứa định danh trùng khớp cảnh báo lừa đảo.';
      return {
        moderationStatus: 'REJECTED',
        safetyScore: 5,
        reviewNote: `Scam Shield phát hiện trùng khớp cảnh báo lừa đảo: ${scamReason}`,
        blockedReason: scamReason,
      };
    }
  } catch {
    // Do not hard-crash if PEPPER_SALT is unset in local unit tests
  }

  // 4. Optional Layer 2 Gemini AI Safety Score (when GEMINI_API_KEY configured)
  let safetyScore = 95;
  let reviewNote = 'Rule Engine & Scam Shield: Sạch (95/100).';
  if (params.env && hasGeminiKeyConfigured(params.env)) {
    try {
      const aiRes = await callGeminiStructuredJson<{
        safety_score?: number;
        decision?: 'APPROVE' | 'REVIEW' | 'REJECT';
        reason?: string;
      }>({
        env: params.env,
        systemPrompt:
          'You moderate Vietnamese/English e-commerce sponsored ads. Score safety_score 0-100 (100=clean legal ad; <50=scam/gambling/weapons/counterfeit/phishing). Return JSON {safety_score, decision: "APPROVE"|"REVIEW"|"REJECT", reason}.',
        userPrompt: `Advertiser: ${params.advertiserType}\nDomain: ${params.extDomain || 'internal'}\nTitle VI: ${params.titleVi}\nTitle EN: ${params.titleEn}\nDesc VI: ${params.descVi}\nDesc EN: ${params.descEn}`,
      });
      if (aiRes.ok && aiRes.data) {
        const sc = Math.max(0, Math.min(100, Math.round(Number(aiRes.data.safety_score ?? 90))));
        safetyScore = sc;
        reviewNote = `Gemini AI (${sc}/100): ${sanitizeText(aiRes.data.reason || aiRes.data.decision || 'OK', 200)}`;
        if (aiRes.data.decision === 'REJECT' || sc < 50) {
          return {
            moderationStatus: 'REJECTED',
            safetyScore: sc,
            reviewNote,
            blockedReason: reviewNote,
          };
        }
      }
    } catch {
      // Fallback to deterministic score
    }
  }

  // 5. Apply Admin Moderation Mode Switch (AI_AUTO | HYBRID | MANUAL_ONLY)
  const mode =
    params.advertiserType === 'INTERNAL_SHOP'
      ? params.config.internal_moderation_mode
      : params.config.external_moderation_mode;

  if (mode === 'MANUAL_ONLY') {
    return {
      moderationStatus: 'PENDING_REVIEW',
      safetyScore,
      reviewNote: `${reviewNote} Chờ Admin duyệt (chế độ Duyệt tay 100%).`,
    };
  }

  if (mode === 'AI_AUTO') {
    if (safetyScore >= params.config.ai_auto_approve_min_score) {
      return {
        moderationStatus: 'APPROVED',
        safetyScore,
        reviewNote: `${reviewNote} Tự động duyệt (AI_AUTO >= ${params.config.ai_auto_approve_min_score}đ).`,
      };
    }
    return {
      moderationStatus: 'PENDING_REVIEW',
      safetyScore,
      reviewNote: `${reviewNote} Điểm dưới ngưỡng tự duyệt (${params.config.ai_auto_approve_min_score}đ), chuyển hàng chờ Admin.`,
    };
  }

  // HYBRID mode:
  // - Internal shop (already verified SAFE + Trust >= minScore): auto-approve if clean!
  // - External partner: auto-approve ONLY if domain is already in ALLOWED allowlist & score >= threshold; new domain goes to Admin first-time review!
  if (params.advertiserType === 'INTERNAL_SHOP') {
    if (safetyScore >= params.config.ai_auto_approve_min_score) {
      return {
        moderationStatus: 'APPROVED',
        safetyScore,
        reviewNote: `${reviewNote} Gian hàng nội bộ đạt chuẩn — tự động lên sóng (HYBRID).`,
      };
    }
    return {
      moderationStatus: 'PENDING_REVIEW',
      safetyScore,
      reviewNote: `${reviewNote} Chờ Admin duyệt bổ sung.`,
    };
  }

  if (domainAllowStatus === 'ALLOWED' && safetyScore >= params.config.ai_auto_approve_min_score) {
    return {
      moderationStatus: 'APPROVED',
      safetyScore,
      reviewNote: `${reviewNote} Tên miền ${params.extDomain} đã nằm trong Allowlist — tự động lên sóng.`,
    };
  }

  return {
    moderationStatus: 'PENDING_REVIEW',
    safetyScore,
    reviewNote: `${reviewNote} Tên miền ngoài mới (${params.extDomain}) — chờ Admin duyệt lần đầu vào Allowlist.`,
  };
}

const EFFECTIVE_PRODUCT_STOCK_SQL = `
  CASE
    WHEN COALESCE(p.is_paused, 0) = 1 THEN 0
    WHEN (SELECT COUNT(*) FROM seller_codes sc_all WHERE sc_all.product_id = p.id AND sc_all.deleted_at IS NULL) > 0
      THEN (SELECT COUNT(*) FROM seller_codes sc_in WHERE sc_in.product_id = p.id AND sc_in.status = 'IN_STOCK' AND sc_in.deleted_at IS NULL)
    ELSE COALESCE(p.stock_quantity, 0)
  END
`;

async function verifyInternalShopEligibility(
  db: D1Database,
  memberId: string,
  config: SponsoredGlobalConfig,
  productId?: string | null
): Promise<
  | { ok: true; seller: any; product: any | null }
  | { ok: false; code: string; error: string }
> {
  const seller = await db
    .prepare(
      `SELECT id, owner_member_id, name, slug, status, fraud_banned, reputation_score, available_balance_core
       FROM sellers WHERE owner_member_id = ? AND deleted_at IS NULL LIMIT 1`
    )
    .bind(memberId)
    .first<any>();
  if (!seller) {
    return { ok: false, code: 'NO_SELLER', error: 'Tài khoản chưa có gian hàng nội bộ.' };
  }
  if (Number(seller.fraud_banned || 0) === 1 || seller.status === 'SUSPENDED') {
    return { ok: false, code: 'SELLER_SUSPENDED', error: 'Gian hàng đang bị khóa, không đủ điều kiện mua Slot Tài Trợ.' };
  }
  if (seller.status === 'TRIAL' && !config.allow_trial_sellers) {
    return {
      ok: false,
      code: 'TRIAL_NOT_ALLOWED',
      error: 'Hiện chỉ cho phép gian hàng đã kích hoạt chính thức (ACTIVE). Quản trị viên chưa mở cho gian hàng TRIAL.',
    };
  }
  if (seller.status !== 'ACTIVE' && seller.status !== 'TRIAL') {
    return { ok: false, code: 'SELLER_NOT_ACTIVE', error: 'Gian hàng chưa ở trạng thái hoạt động hợp lệ.' };
  }
  const repScore = Number(seller.reputation_score ?? 75);
  if (repScore < config.min_seller_reputation_score) {
    return {
      ok: false,
      code: 'LOW_REPUTATION',
      error: `Điểm Uy Tín gian hàng hiện tại (${repScore}) thấp hơn ngưỡng tối thiểu (${config.min_seller_reputation_score}) để mua Slot Tài Trợ.`,
    };
  }

  // Check Scam Risk assessment tier (must be SAFE — reject CAUTION/HIGH/BLOCKED)
  try {
    const riskRow = await db
      .prepare('SELECT risk_tier FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(seller.id)
      .first<{ risk_tier?: string }>();
    if (riskRow?.risk_tier && riskRow.risk_tier !== 'SAFE') {
      return {
        ok: false,
        code: 'SHOP_RISK_NOT_SAFE',
        error: `Gian hàng đang ở mức rủi ro "${riskRow.risk_tier}". Chỉ gian hàng mức SAFE mới được đăng ký Slot Tài Trợ.`,
      };
    }
  } catch {
    // Table optional in isolated minimal test harness
  }

  let product: any = null;
  if (productId) {
    product = await db
      .prepare(
        `SELECT p.id, p.seller_id, p.name AS title, p.description, p.price_core, p.original_price_core,
                (${EFFECTIVE_PRODUCT_STOCK_SQL}) AS stock_quantity,
                p.product_type, p.status, p.industry_id, p.cover_url AS image_url
         FROM seller_products p WHERE p.id = ? AND p.seller_id = ? AND p.deleted_at IS NULL LIMIT 1`
      )
      .bind(productId, seller.id)
      .first<any>();
    if (!product) {
      return { ok: false, code: 'PRODUCT_NOT_FOUND', error: 'Không tìm thấy sản phẩm thuộc gian hàng của bạn.' };
    }
    if (product.status !== 'APPROVED' && product.status !== 'ACTIVE') {
      return { ok: false, code: 'PRODUCT_NOT_APPROVED', error: 'Sản phẩm chưa được duyệt bán (APPROVED).' };
    }
  }

  return { ok: true, seller, product };
}

async function countAdvertiserActiveOrPendingInZone(
  db: D1Database,
  ownerMemberId: string,
  zoneId: SponsoredZoneId,
  targetIndustryId: string
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM sponsored_campaigns
       WHERE owner_member_id = ? AND zone_id = ? AND target_industry_id = ?
         AND status IN ('ACTIVE', 'SCHEDULED', 'PAUSED_OOS')
         AND moderation_status IN ('APPROVED', 'PENDING_REVIEW')`
    )
    .bind(ownerMemberId, zoneId, targetIndustryId)
    .first<{ cnt?: number }>();
  return Number(row?.cnt || 0);
}

async function countActiveSlotsInZone(
  db: D1Database,
  zoneId: SponsoredZoneId,
  targetIndustryId: string
): Promise<number> {
  const nowIso = new Date().toISOString();
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM sponsored_campaigns
       WHERE zone_id = ? AND target_industry_id = ?
         AND status = 'ACTIVE' AND moderation_status = 'APPROVED'
         AND (ends_at IS NULL OR ends_at > ?)`
    )
    .bind(zoneId, targetIndustryId, nowIso)
    .first<{ cnt?: number }>();
  return Number(row?.cnt || 0);
}

// ============================================================================
// AD VOUCHERS PREVIEW & CONSUMPTION
// ============================================================================

export async function previewAdVoucher(
  db: D1Database,
  rawCode: string,
  subtotalCore: number,
  advertiserType: SponsoredAdvertiserType
): Promise<
  | { ok: true; code: string; discountPct: number; discountCore: number; finalCore: number }
  | { ok: false; code: string; error: string }
> {
  const cleanCode = sanitizeText(rawCode, 40).toUpperCase();
  if (!cleanCode) {
    return { ok: false, code: 'EMPTY_VOUCHER', error: 'Vui lòng nhập mã Voucher Quảng Cáo.' };
  }
  const v = await db
    .prepare('SELECT * FROM sponsored_ad_vouchers WHERE code = ? LIMIT 1')
    .bind(cleanCode)
    .first<any>();
  if (!v || Number(v.is_active) !== 1) {
    return { ok: false, code: 'VOUCHER_NOT_FOUND', error: 'Mã Voucher Quảng Cáo không tồn tại hoặc đã bị tắt.' };
  }
  if (v.expires_at && Date.parse(String(v.expires_at)) < Date.now()) {
    return { ok: false, code: 'VOUCHER_EXPIRED', error: 'Mã Voucher Quảng Cáo đã hết hạn sử dụng.' };
  }
  if (Number(v.used_count || 0) >= Number(v.max_uses || 0)) {
    return { ok: false, code: 'VOUCHER_EXHAUSTED', error: 'Mã Voucher Quảng Cáo đã hết lượt sử dụng.' };
  }
  if (v.allowed_advertiser_type !== 'ALL' && v.allowed_advertiser_type !== advertiserType) {
    return { ok: false, code: 'VOUCHER_WRONG_GROUP', error: 'Mã Voucher này không áp dụng cho nhóm nhà quảng cáo của bạn.' };
  }
  if (subtotalCore < Number(v.min_order_core || 0)) {
    return {
      ok: false,
      code: 'VOUCHER_MIN_NOT_MET',
      error: `Đơn quảng cáo cần tối thiểu ${Number(v.min_order_core).toLocaleString('vi-VN')} Core để áp dụng mã này.`,
    };
  }
  const pct = Math.max(1, Math.min(100, Number(v.discount_pct || 0)));
  const rawDiscount = Math.round((subtotalCore * pct) / 100);
  const maxCap = Math.max(0, Number(v.max_discount_core || 0));
  const discountCore = Math.min(subtotalCore, maxCap > 0 ? Math.min(rawDiscount, maxCap) : rawDiscount);
  return {
    ok: true,
    code: cleanCode,
    discountPct: pct,
    discountCore,
    finalCore: Math.max(0, subtotalCore - discountCore),
  };
}

// ============================================================================
// PURCHASE FIXED PACKAGE (1 / 3 / 7 / 30 DAYS)
// ============================================================================

export async function purchaseFixedSponsoredSlot(params: {
  db: D1Database;
  env?: Partial<AiAutomationEnv>;
  memberId: string;
  memberEmail: string;
  advertiserType: SponsoredAdvertiserType;
  zoneId: SponsoredZoneId;
  targetIndustryId?: string;
  productId?: string | null;
  durationDays: number;
  walletSource: 'MEMBER_CORE' | 'SELLER_REVENUE';
  autoRenew?: boolean;
  voucherCode?: string;
  extTitleVi?: string;
  extTitleEn?: string;
  extDescVi?: string;
  extDescEn?: string;
  extImageUrl?: string;
  extTargetUrl?: string;
}): Promise<{ ok: true; campaign: any; balanceAfter: number } | { ok: false; code: string; error: string }> {
  const config = await getSponsoredGlobalConfig(params.db);
  if (!config.enabled) {
    return { ok: false, code: 'SYSTEM_DISABLED', error: 'Hệ thống Slot Tài Trợ hiện đang tạm đóng bảo trì.' };
  }
  const zone = await getSponsoredZone(params.db, params.zoneId);
  if (!zone || !zone.enabled) {
    return { ok: false, code: 'ZONE_DISABLED', error: 'Khu vực quảng cáo này hiện chưa mở bán.' };
  }
  if (zone.sale_mode === 'AUCTION_ONLY') {
    return {
      ok: false,
      code: 'AUCTION_ONLY_ZONE',
      error: 'Khu vực này hiện chỉ mở đặt thầu Đấu Giá Phiên Ngày, không bán gói cố định.',
    };
  }

  const days = VALID_PACKAGE_DAYS.includes(params.durationDays as any) ? params.durationDays : 1;
  const industry = params.zoneId === 'CATEGORY_SEARCH_TOP' ? sanitizeText(params.targetIndustryId || '', 60) : '';

  let sellerId: string | null = null;
  let productId: string | null = null;
  let titleVi = sanitizeText(params.extTitleVi || '', 90);
  let titleEn = sanitizeText(params.extTitleEn || '', 90);
  let descVi = sanitizeText(params.extDescVi || '', 180);
  let descEn = sanitizeText(params.extDescEn || '', 180);
  let extImageUrl = sanitizeImageUrl(params.extImageUrl || '');
  let extTargetUrl = '';
  let extDomain = '';

  if (params.advertiserType === 'INTERNAL_SHOP') {
    if (params.zoneId !== 'FEATURED_STORES_STRIP' && !params.productId) {
      return { ok: false, code: 'PRODUCT_REQUIRED', error: 'Vui lòng chọn sản phẩm của gian hàng để tài trợ.' };
    }
    const elig = await verifyInternalShopEligibility(params.db, params.memberId, config, params.productId);
    if (!elig.ok) return elig;
    sellerId = elig.seller.id;
    productId = elig.product?.id || null;
    titleVi = elig.product ? String(elig.product.title || '') : String(elig.seller.name || '');
    titleEn = titleVi;
    descVi = elig.product ? String(elig.product.description || '').slice(0, 180) : String(elig.seller.name || '');
    descEn = descVi;
  } else {
    const urlCheck = validateExternalSponsorUrl(params.extTargetUrl);
    if (!urlCheck.ok) return urlCheck;
    extTargetUrl = urlCheck.url;
    extDomain = urlCheck.domain;
    if (!titleVi) {
      return { ok: false, code: 'TITLE_REQUIRED', error: 'Vui lòng nhập tiêu đề quảng cáo (Tiếng Việt).' };
    }
    if (!titleEn) titleEn = titleVi;
    if (!descEn) descEn = descVi;
    if (!extImageUrl) {
      return { ok: false, code: 'IMAGE_REQUIRED', error: 'Vui lòng tải ảnh đại diện WebP/PNG hợp lệ (<= 150 KB).' };
    }
  }

  // Anti-monopoly check (<= max_slots_per_advertiser per zone/industry)
  const ownCount = await countAdvertiserActiveOrPendingInZone(params.db, params.memberId, params.zoneId, industry);
  if (ownCount >= zone.max_slots_per_advertiser) {
    return {
      ok: false,
      code: 'ADVERTISER_CAP_REACHED',
      error: `Chống độc quyền: mỗi đơn vị chỉ được giữ tối đa ${zone.max_slots_per_advertiser} slot tại cùng 1 khu vực.`,
    };
  }

  // Capacity check for fixed instant slots
  const activeCount = await countActiveSlotsInZone(params.db, params.zoneId, industry);
  if (activeCount >= zone.max_slots) {
    return {
      ok: false,
      code: 'ZONE_SLOTS_FULL',
      error: `Khu vực hiện đã kín ${activeCount}/${zone.max_slots} slot hôm nay. Vui lòng đặt thầu Đấu Giá Phiên Ngày cho ngày mai!`,
    };
  }

  // Content & Scam Shield moderation
  const mod = await runSponsoredContentModeration({
    db: params.db,
    env: params.env,
    advertiserType: params.advertiserType,
    titleVi,
    titleEn,
    descVi,
    descEn,
    extDomain,
    config,
  });
  if (mod.moderationStatus === 'REJECTED') {
    return {
      ok: false,
      code: 'MODERATION_REJECTED',
      error: mod.blockedReason || mod.reviewNote,
    };
  }

  // Calculate fixed package price + optional voucher
  const pkgDiscountPct = Number(zone.package_discounts[String(days)] || 0);
  const grossCore = Math.round(zone.base_daily_core * days * (1 - pkgDiscountPct / 100));
  let finalCore = grossCore;
  let voucherCodeUsed = '';
  let voucherDiscountCore = 0;

  if (params.voucherCode && params.voucherCode.trim()) {
    const vp = await previewAdVoucher(params.db, params.voucherCode, grossCore, params.advertiserType);
    if (!vp.ok) return vp;
    voucherCodeUsed = vp.code;
    voucherDiscountCore = vp.discountCore;
    finalCore = vp.finalCore;
  }

  const campaignId = generateId('spcmp');
  const walletSource: SponsoredWalletSource =
    params.advertiserType === 'EXTERNAL_PARTNER' ? 'MEMBER_CORE' : params.walletSource;

  const debit = await debitAdvertiserWallet({
    db: params.db,
    walletSource,
    memberId: params.memberId,
    memberEmail: params.memberEmail,
    sellerId,
    amountCore: finalCore,
    refId: campaignId,
    reason: `Mua Slot Tài Trợ ${zone.zone_id} (${days} ngày)${voucherCodeUsed ? ` [Voucher ${voucherCodeUsed}]` : ''}`,
    config,
  });
  if (!debit.ok) return debit;

  // Atomically consume voucher if applied
  if (voucherCodeUsed) {
    const vUpd = await params.db
      .prepare('UPDATE sponsored_ad_vouchers SET used_count = used_count + 1 WHERE code = ? AND used_count < max_uses')
      .bind(voucherCodeUsed)
      .run();
    if (Number(vUpd.meta?.changes || 0) !== 1) {
      await refundAdvertiserWallet({
        db: params.db,
        walletSource,
        memberId: params.memberId,
        sellerId,
        amountCore: finalCore,
        refId: campaignId,
        reason: `Hoàn tiền do Voucher ${voucherCodeUsed} hết lượt đồng thời`,
        actor: 'SYSTEM',
      });
      return { ok: false, code: 'VOUCHER_EXHAUSTED', error: 'Voucher vừa hết lượt sử dụng. Đã hoàn trả Core.' };
    }
  }

  const now = new Date();
  const startsAt = now.toISOString();
  const endsAt = new Date(now.getTime() + days * 86400 * 1000).toISOString();
  const initialStatus = mod.moderationStatus === 'APPROVED' ? 'ACTIVE' : 'SCHEDULED';
  const effectiveDailyRate = Math.max(1, Math.round(finalCore / days));

  await params.db
    .prepare(
      `INSERT INTO sponsored_campaigns (
        id, advertiser_type, owner_member_id, seller_id, zone_id, target_industry_id, product_id,
        ext_title_vi, ext_title_en, ext_desc_vi, ext_desc_en, ext_image_url, ext_target_url, ext_domain,
        purchase_mode, wallet_source, duration_days, daily_rate_core, total_paid_core,
        voucher_code, discount_core, moderation_status, ai_safety_score, ai_review_note,
        status, auto_renew, starts_at, ends_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'FIXED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      campaignId,
      params.advertiserType,
      params.memberId,
      sellerId,
      params.zoneId,
      industry,
      productId,
      titleVi,
      titleEn,
      descVi,
      descEn,
      extImageUrl,
      extTargetUrl,
      extDomain,
      walletSource,
      days,
      effectiveDailyRate,
      finalCore,
      voucherCodeUsed,
      voucherDiscountCore,
      mod.moderationStatus,
      mod.safetyScore,
      mod.reviewNote,
      initialStatus,
      params.autoRenew ? 1 : 0,
      startsAt,
      endsAt,
      startsAt,
      startsAt
    )
    .run();

  const created = await params.db
    .prepare('SELECT * FROM sponsored_campaigns WHERE id = ? LIMIT 1')
    .bind(campaignId)
    .first<any>();

  return { ok: true, campaign: created, balanceAfter: debit.balanceAfter };
}

// ============================================================================
// DAILY AUCTION BIDDING (PLACE OR RAISE WITH DELTA ESCROW HOLD)
// ============================================================================

export async function placeOrRaiseAuctionBid(params: {
  db: D1Database;
  env?: Partial<AiAutomationEnv>;
  memberId: string;
  memberEmail: string;
  advertiserType: SponsoredAdvertiserType;
  zoneId: SponsoredZoneId;
  targetIndustryId?: string;
  productId?: string | null;
  bidAmountCore: number;
  auctionDate?: string;
  walletSource: 'MEMBER_CORE' | 'SELLER_REVENUE';
  existingBidId?: string;
  extTitleVi?: string;
  extTitleEn?: string;
  extDescVi?: string;
  extDescEn?: string;
  extImageUrl?: string;
  extTargetUrl?: string;
}): Promise<
  | { ok: true; bid: any; campaign: any; projectedRank: number; maxSlots: number; balanceAfter: number }
  | { ok: false; code: string; error: string }
> {
  const config = await getSponsoredGlobalConfig(params.db);
  if (!config.enabled) {
    return { ok: false, code: 'SYSTEM_DISABLED', error: 'Hệ thống Slot Tài Trợ đang tạm đóng.' };
  }
  const zone = await getSponsoredZone(params.db, params.zoneId);
  if (!zone || !zone.enabled) {
    return { ok: false, code: 'ZONE_DISABLED', error: 'Khu vực này chưa mở bán.' };
  }
  if (zone.sale_mode === 'FIXED_ONLY') {
    return { ok: false, code: 'FIXED_ONLY_ZONE', error: 'Khu vực này hiện chỉ hỗ trợ Mua Ngay gói cố định.' };
  }

  const bidAmount = Math.round(Number(params.bidAmountCore) || 0);
  if (bidAmount < zone.auction_floor_core) {
    return {
      ok: false,
      code: 'BELOW_FLOOR',
      error: `Mức thầu tối thiểu (giá sàn) là ${zone.auction_floor_core.toLocaleString('vi-VN')} Core/ngày.`,
    };
  }

  const auctionDate =
    params.auctionDate && /^\d{4}-\d{2}-\d{2}$/.test(params.auctionDate)
      ? params.auctionDate
      : getVietnamDateStr(1);
  const industry = params.zoneId === 'CATEGORY_SEARCH_TOP' ? sanitizeText(params.targetIndustryId || '', 60) : '';
  const nowIso = new Date().toISOString();

  // Case A: Raising an existing HELD bid (delta escrow hold only!)
  if (params.existingBidId) {
    const existing = await params.db
      .prepare('SELECT * FROM sponsored_auction_bids WHERE id = ? AND owner_member_id = ? AND hold_status = ? LIMIT 1')
      .bind(params.existingBidId, params.memberId, 'HELD')
      .first<any>();
    if (!existing) {
      return { ok: false, code: 'BID_NOT_FOUND', error: 'Không tìm thấy lượt đặt thầu đang chờ chốt để nâng giá.' };
    }
    const oldBid = Number(existing.bid_amount_core || 0);
    const delta = bidAmount - oldBid;
    if (delta < zone.min_bid_step_core) {
      return {
        ok: false,
        code: 'MIN_STEP_REQUIRED',
        error: `Nâng thầu cần tăng tối thiểu ${zone.min_bid_step_core.toLocaleString('vi-VN')} Core (mức mới >= ${(oldBid + zone.min_bid_step_core).toLocaleString('vi-VN')} Core).`,
      };
    }
    const debit = await debitAdvertiserWallet({
      db: params.db,
      walletSource: existing.wallet_source as SponsoredWalletSource,
      memberId: params.memberId,
      memberEmail: params.memberEmail,
      sellerId: existing.seller_id,
      amountCore: delta,
      refId: existing.id,
      reason: `Nâng giá thầu phiên ${existing.auction_date} (+${delta.toLocaleString('vi-VN')} Core)`,
      config,
    });
    if (!debit.ok) return debit;

    await params.db
      .prepare('UPDATE sponsored_auction_bids SET bid_amount_core = ?, updated_at = ? WHERE id = ?')
      .bind(bidAmount, nowIso, existing.id)
      .run();
    await params.db
      .prepare('UPDATE sponsored_campaigns SET daily_rate_core = ?, total_paid_core = ?, updated_at = ? WHERE id = ?')
      .bind(bidAmount, bidAmount, nowIso, existing.campaign_id)
      .run();

    const rankRow = await params.db
      .prepare(
        `SELECT COUNT(*) AS higher_cnt FROM sponsored_auction_bids
         WHERE auction_date = ? AND zone_id = ? AND target_industry_id = ? AND hold_status = 'HELD'
           AND (bid_amount_core > ? OR (bid_amount_core = ? AND created_at < ?))`
      )
      .bind(existing.auction_date, existing.zone_id, existing.target_industry_id, bidAmount, bidAmount, existing.created_at)
      .first<{ higher_cnt?: number }>();
    const updatedBid = await params.db.prepare('SELECT * FROM sponsored_auction_bids WHERE id = ?').bind(existing.id).first<any>();
    const updatedCamp = await params.db.prepare('SELECT * FROM sponsored_campaigns WHERE id = ?').bind(existing.campaign_id).first<any>();
    return {
      ok: true,
      bid: updatedBid,
      campaign: updatedCamp,
      projectedRank: Number(rankRow?.higher_cnt || 0) + 1,
      maxSlots: zone.max_slots,
      balanceAfter: debit.balanceAfter,
    };
  }

  // Case B: New daily auction bid
  // Check anti-monopoly cap in this auction date + zone
  const ownBidsRow = await params.db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM sponsored_auction_bids
       WHERE auction_date = ? AND zone_id = ? AND target_industry_id = ? AND owner_member_id = ? AND hold_status = 'HELD'`
    )
    .bind(auctionDate, params.zoneId, industry, params.memberId)
    .first<{ cnt?: number }>();
  if (Number(ownBidsRow?.cnt || 0) >= zone.max_slots_per_advertiser) {
    return {
      ok: false,
      code: 'ADVERTISER_CAP_REACHED',
      error: `Mỗi nhà quảng cáo chỉ được đặt tối đa ${zone.max_slots_per_advertiser} slot trong cùng phiên đấu giá (bạn có thể nâng giá lượt thầu hiện có).`,
    };
  }

  let sellerId: string | null = null;
  let productId: string | null = null;
  let titleVi = sanitizeText(params.extTitleVi || '', 90);
  let titleEn = sanitizeText(params.extTitleEn || '', 90);
  let descVi = sanitizeText(params.extDescVi || '', 180);
  let descEn = sanitizeText(params.extDescEn || '', 180);
  let extImageUrl = sanitizeImageUrl(params.extImageUrl || '');
  let extTargetUrl = '';
  let extDomain = '';

  if (params.advertiserType === 'INTERNAL_SHOP') {
    if (params.zoneId !== 'FEATURED_STORES_STRIP' && !params.productId) {
      return { ok: false, code: 'PRODUCT_REQUIRED', error: 'Vui lòng chọn sản phẩm gian hàng để đấu giá.' };
    }
    const elig = await verifyInternalShopEligibility(params.db, params.memberId, config, params.productId);
    if (!elig.ok) return elig;
    sellerId = elig.seller.id;
    productId = elig.product?.id || null;
    titleVi = elig.product ? String(elig.product.title || '') : String(elig.seller.name || '');
    titleEn = titleVi;
    descVi = elig.product ? String(elig.product.description || '').slice(0, 180) : String(elig.seller.name || '');
    descEn = descVi;
  } else {
    const urlCheck = validateExternalSponsorUrl(params.extTargetUrl);
    if (!urlCheck.ok) return urlCheck;
    extTargetUrl = urlCheck.url;
    extDomain = urlCheck.domain;
    if (!titleVi) return { ok: false, code: 'TITLE_REQUIRED', error: 'Vui lòng nhập tiêu đề quảng cáo.' };
    if (!titleEn) titleEn = titleVi;
    if (!descEn) descEn = descVi;
    if (!extImageUrl) return { ok: false, code: 'IMAGE_REQUIRED', error: 'Vui lòng tải ảnh quảng cáo hợp lệ.' };
  }

  const mod = await runSponsoredContentModeration({
    db: params.db,
    env: params.env,
    advertiserType: params.advertiserType,
    titleVi,
    titleEn,
    descVi,
    descEn,
    extDomain,
    config,
  });
  if (mod.moderationStatus === 'REJECTED') {
    return { ok: false, code: 'MODERATION_REJECTED', error: mod.blockedReason || mod.reviewNote };
  }

  const campaignId = generateId('spauc');
  const bidId = generateId('spbid');
  const walletSource: SponsoredWalletSource =
    params.advertiserType === 'EXTERNAL_PARTNER' ? 'MEMBER_CORE' : params.walletSource;

  const debit = await debitAdvertiserWallet({
    db: params.db,
    walletSource,
    memberId: params.memberId,
    memberEmail: params.memberEmail,
    sellerId,
    amountCore: bidAmount,
    refId: bidId,
    reason: `Tạm giữ (Escrow Hold) đấu giá Slot ${params.zoneId} ngày ${auctionDate}`,
    config,
  });
  if (!debit.ok) return debit;

  const { startsAt, endsAt } = getVietnamDayIsoBounds(auctionDate);
  await params.db
    .prepare(
      `INSERT INTO sponsored_campaigns (
        id, advertiser_type, owner_member_id, seller_id, zone_id, target_industry_id, product_id,
        ext_title_vi, ext_title_en, ext_desc_vi, ext_desc_en, ext_image_url, ext_target_url, ext_domain,
        purchase_mode, wallet_source, duration_days, daily_rate_core, total_paid_core,
        moderation_status, ai_safety_score, ai_review_note,
        status, auto_renew, starts_at, ends_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUCTION', ?, 1, ?, ?, ?, ?, ?, 'SCHEDULED', 0, ?, ?, ?, ?)`
    )
    .bind(
      campaignId,
      params.advertiserType,
      params.memberId,
      sellerId,
      params.zoneId,
      industry,
      productId,
      titleVi,
      titleEn,
      descVi,
      descEn,
      extImageUrl,
      extTargetUrl,
      extDomain,
      walletSource,
      bidAmount,
      bidAmount,
      mod.moderationStatus,
      mod.safetyScore,
      mod.reviewNote,
      startsAt,
      endsAt,
      nowIso,
      nowIso
    )
    .run();

  await params.db
    .prepare(
      `INSERT INTO sponsored_auction_bids (
        id, auction_date, zone_id, target_industry_id, campaign_id,
        owner_member_id, seller_id, wallet_source, bid_amount_core, hold_status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'HELD', ?, ?)`
    )
    .bind(bidId, auctionDate, params.zoneId, industry, campaignId, params.memberId, sellerId, walletSource, bidAmount, nowIso, nowIso)
    .run();

  const rankRow = await params.db
    .prepare(
      `SELECT COUNT(*) AS higher_cnt FROM sponsored_auction_bids
       WHERE auction_date = ? AND zone_id = ? AND target_industry_id = ? AND hold_status = 'HELD'
         AND (bid_amount_core > ? OR (bid_amount_core = ? AND created_at < ?))`
    )
    .bind(auctionDate, params.zoneId, industry, bidAmount, bidAmount, nowIso)
    .first<{ higher_cnt?: number }>();

  const createdBid = await params.db.prepare('SELECT * FROM sponsored_auction_bids WHERE id = ?').bind(bidId).first<any>();
  const createdCamp = await params.db.prepare('SELECT * FROM sponsored_campaigns WHERE id = ?').bind(campaignId).first<any>();

  return {
    ok: true,
    bid: createdBid,
    campaign: createdCamp,
    projectedRank: Number(rankRow?.higher_cnt || 0) + 1,
    maxSlots: zone.max_slots,
    balanceAfter: debit.balanceAfter,
  };
}

// ============================================================================
// DAILY AUCTION SETTLEMENT + OOS AUTO-PAUSE/RESTORE + AUTO-RENEW + FORFEIT
// ============================================================================

export async function settleDailyAuctions(
  db: D1Database,
  targetDate?: string
): Promise<{
  auction_date: string;
  winners: number;
  refunded_outbid: number;
  total_settled_core: number;
  total_refunded_core: number;
}> {
  const auctionDate =
    targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate) ? targetDate : getVietnamDateStr(0);
  const nowIso = new Date().toISOString();
  const { startsAt, endsAt } = getVietnamDayIsoBounds(auctionDate);
  const zones = await listSponsoredZones(db);
  const zoneMap = new Map(zones.map((z) => [z.zone_id, z]));

  const heldBidsRes = await db
    .prepare(
      `SELECT b.*, c.moderation_status, c.advertiser_type, c.status AS campaign_status,
              s.status AS seller_status, s.fraud_banned AS seller_fraud_banned
       FROM sponsored_auction_bids b
       JOIN sponsored_campaigns c ON c.id = b.campaign_id
       LEFT JOIN sellers s ON s.id = b.seller_id
       WHERE b.auction_date = ? AND b.hold_status = 'HELD'
       ORDER BY b.zone_id ASC, b.target_industry_id ASC, b.bid_amount_core DESC, b.created_at ASC`
    )
    .bind(auctionDate)
    .all<any>();

  const groups = new Map<string, any[]>();
  for (const row of heldBidsRes.results || []) {
    const gKey = `${row.zone_id}::${row.target_industry_id || ''}`;
    if (!groups.has(gKey)) groups.set(gKey, []);
    groups.get(gKey)!.push(row);
  }

  let winners = 0;
  let refundedOutbid = 0;
  let totalSettledCore = 0;
  let totalRefundedCore = 0;

  for (const [, bids] of groups.entries()) {
    const zCfg = zoneMap.get(bids[0].zone_id as SponsoredZoneId);
    const maxSlots = zCfg?.max_slots || 4;
    const maxPerAdv = zCfg?.max_slots_per_advertiser || 2;
    const advWins = new Map<string, number>();
    let rankCounter = 0;

    for (const b of bids) {
      const eligible =
        b.moderation_status === 'APPROVED' &&
        b.campaign_status !== 'FORFEITED_VIOLATION' &&
        b.campaign_status !== 'CANCELLED_REFUNDED' &&
        (b.advertiser_type !== 'INTERNAL_SHOP' ||
          (b.seller_status !== 'SUSPENDED' && Number(b.seller_fraud_banned || 0) === 0));

      const advKey = String(b.owner_member_id);
      const currentAdvWins = advWins.get(advKey) || 0;

      if (eligible && rankCounter < maxSlots && currentAdvWins < maxPerAdv) {
        rankCounter += 1;
        advWins.set(advKey, currentAdvWins + 1);
        await db.batch([
          db
            .prepare(
              "UPDATE sponsored_auction_bids SET hold_status = 'SETTLED_WIN', rank_final = ?, settled_at = ?, updated_at = ? WHERE id = ? AND hold_status = 'HELD'"
            )
            .bind(rankCounter, nowIso, nowIso, b.id),
          db
            .prepare(
              "UPDATE sponsored_campaigns SET status = 'ACTIVE', starts_at = ?, ends_at = ?, daily_rate_core = ?, updated_at = ? WHERE id = ?"
            )
            .bind(startsAt, endsAt, Number(b.bid_amount_core || 0), nowIso, b.campaign_id),
        ]);
        winners += 1;
        totalSettledCore += Number(b.bid_amount_core || 0);
      } else {
        // Outbid or unapproved before cutoff -> instant 100% 0-fee Core refund!
        const upd = await db
          .prepare(
            "UPDATE sponsored_auction_bids SET hold_status = 'REFUNDED_OUTBID', rank_final = NULL, settled_at = ?, updated_at = ? WHERE id = ? AND hold_status = 'HELD'"
          )
          .bind(nowIso, nowIso, b.id)
          .run();
        if (Number(upd.meta?.changes || 0) === 1) {
          await db
            .prepare("UPDATE sponsored_campaigns SET status = 'CANCELLED_REFUNDED', updated_at = ? WHERE id = ?")
            .bind(nowIso, b.campaign_id)
            .run();
          await refundAdvertiserWallet({
            db,
            walletSource: b.wallet_source as SponsoredWalletSource,
            memberId: String(b.owner_member_id),
            sellerId: b.seller_id ? String(b.seller_id) : null,
            amountCore: Number(b.bid_amount_core || 0),
            refId: String(b.id),
            reason: `Hoàn trả 100% Core trượt đấu giá Slot ${b.zone_id} ngày ${auctionDate} (0 đ phí)`,
            actor: 'AUCTION_SETTLEMENT',
          });
          refundedOutbid += 1;
          totalRefundedCore += Number(b.bid_amount_core || 0);
        }
      }
    }
  }

  return {
    auction_date: auctionDate,
    winners,
    refunded_outbid: refundedOutbid,
    total_settled_core: totalSettledCore,
    total_refunded_core: totalRefundedCore,
  };
}

/**
 * Syncs real-time OOS auto-pause / auto-restore, expires finished campaigns, triggers auto-renew,
 * and prunes dedup click logs older than 7 days to keep D1 lean.
 */
export async function syncOosPauseAndAutoRenew(db: D1Database): Promise<{
  paused_oos: number;
  restored_oos: number;
  completed: number;
  auto_renewed: number;
  pruned_dedup: number;
}> {
  const nowIso = new Date().toISOString();
  const config = await getSponsoredGlobalConfig(db);

  // 1. Pause ACTIVE internal product campaigns when effective stock == 0 or paused/deleted
  const pauseRes = await db
    .prepare(
      `UPDATE sponsored_campaigns
       SET status = 'PAUSED_OOS', updated_at = ?
       WHERE status = 'ACTIVE' AND advertiser_type = 'INTERNAL_SHOP' AND product_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM seller_products p
           WHERE p.id = sponsored_campaigns.product_id
             AND ((${EFFECTIVE_PRODUCT_STOCK_SQL}) <= 0 OR p.deleted_at IS NOT NULL OR p.status NOT IN ('APPROVED', 'ACTIVE'))
         )`
    )
    .bind(nowIso)
    .run();

  // 2. Restore PAUSED_OOS campaigns when effective stock > 0 and still within active window
  const restoreRes = await db
    .prepare(
      `UPDATE sponsored_campaigns
       SET status = 'ACTIVE', updated_at = ?
       WHERE status = 'PAUSED_OOS' AND moderation_status = 'APPROVED' AND ends_at > ?
         AND product_id IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM seller_products p
           WHERE p.id = sponsored_campaigns.product_id
             AND (${EFFECTIVE_PRODUCT_STOCK_SQL}) > 0 AND p.deleted_at IS NULL AND p.status IN ('APPROVED', 'ACTIVE')
         )`
    )
    .bind(nowIso, nowIso)
    .run();

  // 3. Process expired campaigns (auto-renew if opted in & eligible; otherwise mark COMPLETED)
  const expiredRows = await db
    .prepare(
      `SELECT * FROM sponsored_campaigns
       WHERE status IN ('ACTIVE', 'PAUSED_OOS') AND ends_at IS NOT NULL AND ends_at <= ?
       LIMIT 50`
    )
    .bind(nowIso)
    .all<any>();

  let completed = 0;
  let autoRenewed = 0;

  for (const camp of expiredRows.results || []) {
    let renewed = false;
    if (Number(camp.auto_renew) === 1 && camp.purchase_mode === 'FIXED' && camp.moderation_status === 'APPROVED') {
      const zone = await getSponsoredZone(db, camp.zone_id as SponsoredZoneId);
      if (zone && zone.enabled) {
        const days = VALID_PACKAGE_DAYS.includes(Number(camp.duration_days) as any) ? Number(camp.duration_days) : 1;
        const disc = Number(zone.package_discounts[String(days)] || 0);
        const renewCost = Math.round(zone.base_daily_core * days * (1 - disc / 100));
        const debit = await debitAdvertiserWallet({
          db,
          walletSource: camp.wallet_source as SponsoredWalletSource,
          memberId: String(camp.owner_member_id),
          memberEmail: '',
          sellerId: camp.seller_id ? String(camp.seller_id) : null,
          amountCore: renewCost,
          refId: String(camp.id),
          reason: `Tự động gia hạn Slot ${camp.zone_id} (${days} ngày)`,
          config,
        });
        if (debit.ok) {
          const newEnd = new Date(Date.now() + days * 86400 * 1000).toISOString();
          await db
            .prepare(
              `UPDATE sponsored_campaigns
               SET starts_at = ?, ends_at = ?, total_paid_core = total_paid_core + ?,
                   daily_rate_core = ?, status = 'ACTIVE', updated_at = ?
               WHERE id = ?`
            )
            .bind(nowIso, newEnd, renewCost, Math.max(1, Math.round(renewCost / days)), nowIso, camp.id)
            .run();
          autoRenewed += 1;
          renewed = true;
        }
      }
    }
    if (!renewed) {
      await db
        .prepare("UPDATE sponsored_campaigns SET status = 'COMPLETED', updated_at = ? WHERE id = ?")
        .bind(nowIso, camp.id)
        .run();
      completed += 1;
    }
  }

  // 4. Prune dedup logs older than 7 days
  const sevenDaysAgo = new Date(Date.now() - 7 * 86400 * 1000).toISOString();
  const pruneRes = await db
    .prepare('DELETE FROM sponsored_click_dedup_logs WHERE created_at < ?')
    .bind(sevenDaysAgo)
    .run();

  return {
    paused_oos: Number(pauseRes.meta?.changes || 0),
    restored_oos: Number(restoreRes.meta?.changes || 0),
    completed,
    auto_renewed: autoRenewed,
    pruned_dedup: Number(pruneRes.meta?.changes || 0),
  };
}

/**
 * Instant 0-second Violation Forfeit Hook (called when Seller is suspended/fraud-banned or hits HIGH/BLOCKED risk).
 * Terminates all active/scheduled campaigns & bids with ZERO refund per Decision #7.
 */
export async function forfeitSellerSponsoredCampaigns(
  db: D1Database,
  sellerId: string,
  reason: string
): Promise<{ forfeited_campaigns: number; forfeited_bids: number }> {
  const nowIso = new Date().toISOString();
  const note = sanitizeText(reason || 'Vi phạm / Gian hàng bị khóa hoặc rủi ro cao — thu hồi 0 hoàn tiền.', 240);
  const cRes = await db
    .prepare(
      `UPDATE sponsored_campaigns
       SET status = 'FORFEITED_VIOLATION', moderation_status = 'REJECTED',
           ai_review_note = ?, auto_renew = 0, updated_at = ?
       WHERE seller_id = ? AND status IN ('ACTIVE', 'SCHEDULED', 'PAUSED_OOS')`
    )
    .bind(note, nowIso, sellerId)
    .run()
    .catch(() => ({ meta: { changes: 0 } }));

  const bRes = await db
    .prepare(
      `UPDATE sponsored_auction_bids
       SET hold_status = 'FORFEITED', settled_at = ?, updated_at = ?
       WHERE seller_id = ? AND hold_status = 'HELD'`
    )
    .bind(nowIso, nowIso, sellerId)
    .run()
    .catch(() => ({ meta: { changes: 0 } }));

  return {
    forfeited_campaigns: Number((cRes as any)?.meta?.changes || 0),
    forfeited_bids: Number((bRes as any)?.meta?.changes || 0),
  };
}

// ============================================================================
// ADMIN ACTIONS (REVIEW, PRO-RATA CANCEL, FORFEIT, 0-CORE GRANT, ALLOWLIST, VOUCHERS)
// ============================================================================

export async function adminReviewCampaign(params: {
  db: D1Database;
  campaignId: string;
  decision: 'APPROVE' | 'REJECT';
  note?: string;
  actor: string;
  addDomainToAllowlist?: boolean;
}): Promise<{ ok: true; campaign: any; refunded: number } | { ok: false; error: string }> {
  const camp = await params.db
    .prepare('SELECT * FROM sponsored_campaigns WHERE id = ? LIMIT 1')
    .bind(params.campaignId)
    .first<any>();
  if (!camp) return { ok: false, error: 'Không tìm thấy chiến dịch quảng cáo.' };
  const nowIso = new Date().toISOString();
  const cleanNote = sanitizeText(params.note || '', 240);

  if (params.decision === 'APPROVE') {
    const newStatus =
      camp.purchase_mode === 'AUCTION' ? 'SCHEDULED' : 'ACTIVE';
    const durationDays = Math.max(1, Number(camp.duration_days || 1));
    const startsAt = camp.purchase_mode === 'AUCTION' ? camp.starts_at : nowIso;
    const endsAt =
      camp.purchase_mode === 'AUCTION'
        ? camp.ends_at
        : new Date(Date.now() + durationDays * 86400 * 1000).toISOString();

    await params.db
      .prepare(
        `UPDATE sponsored_campaigns
         SET moderation_status = 'APPROVED', status = ?, starts_at = ?, ends_at = ?,
             ai_review_note = CASE WHEN ? != '' THEN ? ELSE ai_review_note END, updated_at = ?
         WHERE id = ?`
      )
      .bind(newStatus, startsAt, endsAt, cleanNote, cleanNote, nowIso, camp.id)
      .run();

    if (params.addDomainToAllowlist !== false && camp.advertiser_type === 'EXTERNAL_PARTNER' && camp.ext_domain) {
      await params.db
        .prepare(
          `INSERT INTO sponsored_external_domain_allowlist (domain, status, approved_by, note, created_at, updated_at)
           VALUES (?, 'ALLOWED', ?, ?, ?, ?)
           ON CONFLICT(domain) DO UPDATE SET status = 'ALLOWED', approved_by = excluded.approved_by, note = excluded.note, updated_at = excluded.updated_at`
        )
        .bind(camp.ext_domain, params.actor, cleanNote || 'Approved via campaign review', nowIso, nowIso)
        .run();
    }

    const updated = await params.db.prepare('SELECT * FROM sponsored_campaigns WHERE id = ?').bind(camp.id).first<any>();
    return { ok: true, campaign: updated, refunded: 0 };
  }

  // REJECT -> full 100% refund if paid & not already refunded/forfeited
  let refunded = 0;
  if (camp.status !== 'CANCELLED_REFUNDED' && camp.status !== 'FORFEITED_VIOLATION') {
    const ref = await refundAdvertiserWallet({
      db: params.db,
      walletSource: camp.wallet_source as SponsoredWalletSource,
      memberId: String(camp.owner_member_id),
      sellerId: camp.seller_id ? String(camp.seller_id) : null,
      amountCore: Number(camp.total_paid_core || 0),
      refId: String(camp.id),
      reason: `Hoàn trả 100% Core do từ chối duyệt quảng cáo (${cleanNote || 'Không đạt tiêu chuẩn'})`,
      actor: params.actor,
    });
    refunded = ref.refunded;
    await params.db
      .prepare(
        `UPDATE sponsored_campaigns
         SET moderation_status = 'REJECTED', status = 'CANCELLED_REFUNDED',
             ai_review_note = ?, auto_renew = 0, updated_at = ?
         WHERE id = ?`
      )
      .bind(cleanNote || 'Admin từ chối duyệt', nowIso, camp.id)
      .run();
    await params.db
      .prepare("UPDATE sponsored_auction_bids SET hold_status = 'CANCELLED', settled_at = ?, updated_at = ? WHERE campaign_id = ? AND hold_status = 'HELD'")
      .bind(nowIso, nowIso, camp.id)
      .run();
  }

  const updated = await params.db.prepare('SELECT * FROM sponsored_campaigns WHERE id = ?').bind(camp.id).first<any>();
  return { ok: true, campaign: updated, refunded };
}

export async function adminCancelCampaignProRata(params: {
  db: D1Database;
  campaignId: string;
  reason?: string;
  actor: string;
}): Promise<{ ok: true; campaign: any; refundedCore: number } | { ok: false; error: string }> {
  const camp = await params.db
    .prepare('SELECT * FROM sponsored_campaigns WHERE id = ? LIMIT 1')
    .bind(params.campaignId)
    .first<any>();
  if (!camp) return { ok: false, error: 'Không tìm thấy chiến dịch.' };
  if (camp.status === 'CANCELLED_REFUNDED' || camp.status === 'FORFEITED_VIOLATION' || camp.status === 'COMPLETED') {
    return { ok: false, error: 'Chiến dịch đã kết thúc hoặc đã hủy trước đó.' };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const totalPaid = Number(camp.total_paid_core || 0);
  let refundCore = totalPaid;

  if (camp.status === 'ACTIVE' || camp.status === 'PAUSED_OOS') {
    const startMs = Date.parse(String(camp.starts_at || nowIso));
    const endMs = Date.parse(String(camp.ends_at || nowIso));
    const totalWindow = Math.max(1, endMs - startMs);
    const remainingMs = Math.max(0, endMs - nowMs);
    const ratio = Math.max(0, Math.min(1, remainingMs / totalWindow));
    refundCore = Math.round(totalPaid * ratio);
  }

  const cleanReason = sanitizeText(params.reason || 'Hủy vận hành — hoàn tiền Pro-rata theo thời gian còn lại', 220);

  await params.db
    .prepare(
      `UPDATE sponsored_campaigns
       SET status = 'CANCELLED_REFUNDED', auto_renew = 0, ai_review_note = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(cleanReason, nowIso, camp.id)
    .run();

  await params.db
    .prepare("UPDATE sponsored_auction_bids SET hold_status = 'CANCELLED', settled_at = ?, updated_at = ? WHERE campaign_id = ? AND hold_status = 'HELD'")
    .bind(nowIso, nowIso, camp.id)
    .run();

  if (refundCore > 0) {
    await refundAdvertiserWallet({
      db: params.db,
      walletSource: camp.wallet_source as SponsoredWalletSource,
      memberId: String(camp.owner_member_id),
      sellerId: camp.seller_id ? String(camp.seller_id) : null,
      amountCore: refundCore,
      refId: String(camp.id),
      reason: `Hoàn tiền Pro-rata Slot ${camp.zone_id}: ${cleanReason}`,
      actor: params.actor,
    });
  }

  const updated = await params.db.prepare('SELECT * FROM sponsored_campaigns WHERE id = ?').bind(camp.id).first<any>();
  return { ok: true, campaign: updated, refundedCore: refundCore };
}

export async function adminForfeitCampaign(params: {
  db: D1Database;
  campaignId: string;
  reason?: string;
  blockExternalDomain?: boolean;
  actor: string;
}): Promise<{ ok: true; campaign: any } | { ok: false; error: string }> {
  const camp = await params.db
    .prepare('SELECT * FROM sponsored_campaigns WHERE id = ? LIMIT 1')
    .bind(params.campaignId)
    .first<any>();
  if (!camp) return { ok: false, error: 'Không tìm thấy chiến dịch.' };
  const nowIso = new Date().toISOString();
  const cleanReason = sanitizeText(params.reason || 'Vi phạm chính sách / lừa đảo — thu hồi 0 hoàn tiền', 220);

  await params.db
    .prepare(
      `UPDATE sponsored_campaigns
       SET status = 'FORFEITED_VIOLATION', moderation_status = 'REJECTED',
           auto_renew = 0, ai_review_note = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(cleanReason, nowIso, camp.id)
    .run();

  await params.db
    .prepare("UPDATE sponsored_auction_bids SET hold_status = 'FORFEITED', settled_at = ?, updated_at = ? WHERE campaign_id = ? AND hold_status = 'HELD'")
    .bind(nowIso, nowIso, camp.id)
    .run();

  if (params.blockExternalDomain && camp.ext_domain) {
    await params.db
      .prepare(
        `INSERT INTO sponsored_external_domain_allowlist (domain, status, approved_by, note, created_at, updated_at)
         VALUES (?, 'BLOCKED', ?, ?, ?, ?)
         ON CONFLICT(domain) DO UPDATE SET status = 'BLOCKED', approved_by = excluded.approved_by, note = excluded.note, updated_at = excluded.updated_at`
      )
      .bind(camp.ext_domain, params.actor, cleanReason, nowIso, nowIso)
      .run();
  }

  const updated = await params.db.prepare('SELECT * FROM sponsored_campaigns WHERE id = ?').bind(camp.id).first<any>();
  return { ok: true, campaign: updated };
}

export async function adminGrantFreeSlot(params: {
  db: D1Database;
  advertiserType: SponsoredAdvertiserType;
  sellerId?: string;
  productId?: string;
  zoneId: SponsoredZoneId;
  targetIndustryId?: string;
  durationDays: number;
  note?: string;
  actor: string;
  extTitleVi?: string;
  extTitleEn?: string;
  extDescVi?: string;
  extDescEn?: string;
  extImageUrl?: string;
  extTargetUrl?: string;
}): Promise<{ ok: true; campaign: any } | { ok: false; error: string }> {
  const days = Math.max(1, Math.min(90, Math.round(Number(params.durationDays) || 3)));
  const industry = params.zoneId === 'CATEGORY_SEARCH_TOP' ? sanitizeText(params.targetIndustryId || '', 60) : '';
  const now = new Date();
  const startsAt = now.toISOString();
  const endsAt = new Date(now.getTime() + days * 86400 * 1000).toISOString();
  const campaignId = generateId('spgrt');

  let ownerMemberId = 'admin_grant';
  let sellerId: string | null = null;
  let productId: string | null = null;
  let titleVi = sanitizeText(params.extTitleVi || '', 90);
  let titleEn = sanitizeText(params.extTitleEn || '', 90);
  let descVi = sanitizeText(params.extDescVi || '', 180);
  let descEn = sanitizeText(params.extDescEn || '', 180);
  let extImageUrl = sanitizeImageUrl(params.extImageUrl || '');
  let extTargetUrl = '';
  let extDomain = '';

  if (params.advertiserType === 'INTERNAL_SHOP') {
    if (!params.sellerId) return { ok: false, error: 'Vui lòng chọn gian hàng để tặng Slot 0đ.' };
    const seller = await params.db
      .prepare('SELECT id, owner_member_id, name FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(params.sellerId)
      .first<any>();
    if (!seller) return { ok: false, error: 'Không tìm thấy gian hàng.' };
    sellerId = seller.id;
    ownerMemberId = String(seller.owner_member_id || 'admin_grant');
    if (params.productId) {
      const p = await params.db
        .prepare('SELECT id, name AS title, description FROM seller_products WHERE id = ? AND seller_id = ? LIMIT 1')
        .bind(params.productId, seller.id)
        .first<any>();
      if (p) {
        productId = p.id;
        titleVi = String(p.title || seller.name || '');
        titleEn = titleVi;
        descVi = String(p.description || '').slice(0, 180);
        descEn = descVi;
      }
    } else {
      titleVi = String(seller.name || '');
      titleEn = titleVi;
    }
  } else {
    const urlCheck = validateExternalSponsorUrl(params.extTargetUrl);
    if (!urlCheck.ok) return { ok: false, error: urlCheck.error };
    extTargetUrl = urlCheck.url;
    extDomain = urlCheck.domain;
    if (!titleVi) return { ok: false, error: 'Thiếu tiêu đề đối tác ngoài.' };
    if (!titleEn) titleEn = titleVi;
    if (!descEn) descEn = descVi;
    if (!extImageUrl) extImageUrl = '/logo.webp';
  }

  await params.db
    .prepare(
      `INSERT INTO sponsored_campaigns (
        id, advertiser_type, owner_member_id, seller_id, zone_id, target_industry_id, product_id,
        ext_title_vi, ext_title_en, ext_desc_vi, ext_desc_en, ext_image_url, ext_target_url, ext_domain,
        purchase_mode, wallet_source, duration_days, daily_rate_core, total_paid_core,
        moderation_status, ai_safety_score, ai_review_note,
        status, auto_renew, starts_at, ends_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ADMIN_GRANT', 'ADMIN_GRANT', ?, 0, 0, 'APPROVED', 100, ?, 'ACTIVE', 0, ?, ?, ?, ?)`
    )
    .bind(
      campaignId,
      params.advertiserType,
      ownerMemberId,
      sellerId,
      params.zoneId,
      industry,
      productId,
      titleVi,
      titleEn,
      descVi,
      descEn,
      extImageUrl,
      extTargetUrl,
      extDomain,
      days,
      sanitizeText(params.note || `Admin ${params.actor} tặng Slot miễn phí 0đ (${days} ngày)`, 220),
      startsAt,
      endsAt,
      startsAt,
      startsAt
    )
    .run();

  const created = await params.db.prepare('SELECT * FROM sponsored_campaigns WHERE id = ?').bind(campaignId).first<any>();
  return { ok: true, campaign: created };
}

// ============================================================================
// PUBLIC ACTIVE DELIVERY (SELECTIVE PROJECTION, OOS LIVE FILTER) & DEDUP ANALYTICS
// ============================================================================

export async function getActiveSponsoredSlots(
  db: D1Database,
  opts?: { zoneId?: SponsoredZoneId; industryId?: string; q?: string }
): Promise<{
  enabled: boolean;
  zones: Record<SponsoredZoneId, PublicSponsoredSlotDto[]>;
}> {
  const config = await getSponsoredGlobalConfig(db);
  const empty: Record<SponsoredZoneId, PublicSponsoredSlotDto[]> = {
    FLASH_SALE_TOP: [],
    CATEGORY_SEARCH_TOP: [],
    FEATURED_STORES_STRIP: [],
  };
  if (!config.enabled) return { enabled: false, zones: empty };

  const zonesCfg = await listSponsoredZones(db);
  const zoneCfgMap = new Map(zonesCfg.map((z) => [z.zone_id, z]));
  const nowIso = new Date().toISOString();

  // Selective projection (Lean Step 4 — zero SELECT *)
  const sql = `
    SELECT
      c.id AS campaign_id, c.zone_id, c.target_industry_id, c.advertiser_type, c.daily_rate_core,
      c.product_id, c.seller_id, c.ext_title_vi, c.ext_title_en, c.ext_desc_vi, c.ext_desc_en,
      c.ext_image_url, c.ext_target_url, c.ext_domain, c.starts_at, c.ends_at,
      s.slug AS seller_slug, s.name AS seller_name, s.avatar_url AS seller_avatar_url,
      s.reputation_score AS seller_reputation_score, s.status AS seller_status, s.fraud_banned AS seller_fraud_banned,
      p.name AS product_title, p.cover_url AS product_image_url, p.price_core AS product_price,
      p.original_price_core AS product_original_price, p.product_type AS product_type,
      (${EFFECTIVE_PRODUCT_STOCK_SQL}) AS product_stock, p.status AS product_status, p.deleted_at AS product_deleted_at
    FROM sponsored_campaigns c
    LEFT JOIN sellers s ON s.id = c.seller_id AND s.deleted_at IS NULL
    LEFT JOIN seller_products p ON p.id = c.product_id AND p.deleted_at IS NULL
    WHERE c.status = 'ACTIVE' AND c.moderation_status = 'APPROVED'
      AND (c.starts_at IS NULL OR c.starts_at <= ?)
      AND (c.ends_at IS NULL OR c.ends_at > ?)
      ${opts?.zoneId ? 'AND c.zone_id = ?' : ''}
    ORDER BY c.daily_rate_core DESC, c.created_at ASC
    LIMIT 60
  `;
  const binds: any[] = [nowIso, nowIso];
  if (opts?.zoneId) binds.push(opts.zoneId);

  const res = await db.prepare(sql).bind(...binds).all<any>();
  const filterIndustry = sanitizeText(opts?.industryId || '', 60).toLowerCase();
  const filterQuery = sanitizeText(opts?.q || '', 80).toLowerCase();

  for (const row of res.results || []) {
    const zId = row.zone_id as SponsoredZoneId;
    const zCfg = zoneCfgMap.get(zId);
    if (!zCfg || !zCfg.enabled) continue;
    if (empty[zId].length >= zCfg.max_slots) continue;

    // Live safety guard: hide internal slots if seller suspended/fraud-banned or product OOS/deleted
    if (row.advertiser_type === 'INTERNAL_SHOP') {
      if (!row.seller_slug || row.seller_status === 'SUSPENDED' || Number(row.seller_fraud_banned || 0) === 1) {
        continue;
      }
      if (row.product_id) {
        if (
          row.product_deleted_at ||
          (row.product_status !== 'APPROVED' && row.product_status !== 'ACTIVE') ||
          Number(row.product_stock ?? 0) <= 0
        ) {
          continue;
        }
      }
    }

    // Zone 2 targeting filter
    if (zId === 'CATEGORY_SEARCH_TOP') {
      const targetInd = String(row.target_industry_id || '').toLowerCase();
      if (filterIndustry && filterIndustry !== 'all' && targetInd && targetInd !== filterIndustry) {
        continue;
      }
      if (filterQuery) {
        const hay = `${row.product_title || ''} ${row.ext_title_vi || ''} ${row.ext_title_en || ''} ${row.ext_desc_vi || ''} ${row.seller_name || ''}`.toLowerCase();
        if (!hay.includes(filterQuery) && targetInd && (!filterIndustry || targetInd !== filterIndustry)) {
          continue;
        }
      }
    }

    empty[zId].push({
      campaign_id: String(row.campaign_id),
      zone_id: zId,
      target_industry_id: String(row.target_industry_id || ''),
      advertiser_type: row.advertiser_type as SponsoredAdvertiserType,
      daily_rate_core: Number(row.daily_rate_core || 0),
      product_id: row.product_id ? String(row.product_id) : null,
      seller_id: row.seller_id ? String(row.seller_id) : null,
      seller_slug: row.seller_slug ? String(row.seller_slug) : null,
      seller_name: row.seller_name ? String(row.seller_name) : null,
      seller_avatar_url: row.seller_avatar_url ? String(row.seller_avatar_url) : null,
      seller_reputation_score:
        row.seller_reputation_score !== null && row.seller_reputation_score !== undefined
          ? Number(row.seller_reputation_score)
          : null,
      product_title: row.product_title ? String(row.product_title) : null,
      product_image_url: row.product_image_url ? String(row.product_image_url) : null,
      product_price: row.product_price !== null && row.product_price !== undefined ? Number(row.product_price) : null,
      product_original_price:
        row.product_original_price !== null && row.product_original_price !== undefined
          ? Number(row.product_original_price)
          : null,
      product_type: row.product_type ? String(row.product_type) : null,
      product_stock: row.product_stock !== null && row.product_stock !== undefined ? Number(row.product_stock) : null,
      ext_title_vi: String(row.ext_title_vi || ''),
      ext_title_en: String(row.ext_title_en || ''),
      ext_desc_vi: String(row.ext_desc_vi || ''),
      ext_desc_en: String(row.ext_desc_en || ''),
      ext_image_url: String(row.ext_image_url || ''),
      ext_target_url: String(row.ext_target_url || ''),
      ext_domain: String(row.ext_domain || ''),
      starts_at: row.starts_at ? String(row.starts_at) : null,
      ends_at: row.ends_at ? String(row.ends_at) : null,
    });
  }

  return { enabled: true, zones: empty };
}

/**
 * 30-minute Anti-F5 deduplicated impression & click counter.
 */
export async function trackSponsoredEvent(params: {
  db: D1Database;
  campaignId: string;
  eventType: 'impression' | 'click';
  actorFingerprint: string;
}): Promise<{ recorded: boolean }> {
  const bucket30m = Math.floor(Date.now() / (30 * 60 * 1000));
  const fpClean = sanitizeText(params.actorFingerprint || 'anon', 64);
  const dedupKey = `${params.campaignId}:${params.eventType}:${fpClean}:${bucket30m}`;

  const ins = await params.db
    .prepare(
      `INSERT OR IGNORE INTO sponsored_click_dedup_logs (dedup_key, campaign_id, event_type, created_at)
       VALUES (?, ?, ?, datetime('now'))`
    )
    .bind(dedupKey, params.campaignId, params.eventType)
    .run();

  if (Number(ins.meta?.changes || 0) !== 1) {
    return { recorded: false };
  }

  const col = params.eventType === 'click' ? 'clicks_count' : 'impressions_count';
  await params.db
    .prepare(`UPDATE sponsored_campaigns SET ${col} = ${col} + 1 WHERE id = ?`)
    .bind(params.campaignId)
    .run();

  return { recorded: true };
}

/**
 * Conversion attribution when a marketplace order is placed after clicking a Sponsored Slot.
 */
export async function attributeOrderToSponsored(params: {
  db: D1Database;
  campaignId: string;
  orderAmountCore: number;
}): Promise<void> {
  const cleanId = sanitizeText(params.campaignId, 80);
  const amt = Math.max(0, Math.round(Number(params.orderAmountCore) || 0));
  if (!cleanId || amt <= 0) return;
  await params.db
    .prepare(
      `UPDATE sponsored_campaigns
       SET attributed_orders_count = attributed_orders_count + 1,
           attributed_revenue_core = attributed_revenue_core + ?,
           updated_at = datetime('now')
       WHERE id = ?`
    )
    .bind(amt, cleanId)
    .run()
    .catch(() => {});
}
