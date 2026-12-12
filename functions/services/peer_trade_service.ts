/**
 * Peer-to-Peer Direct Market Service (0 VND Platform Fee — Pilot-Gated)
 *
 * Strictly isolated from shop orders, Core wallet ledger, vouchers, SePay/MoMo,
 * and digital code inventory. Enforces:
 *  - Server-side pilot feature flag (`wcg_peer_market_config_v1`, default OFF)
 *  - Integer VND pricing bounds (1,000 .. 500,000,000 VND) and platform_fee_vnd === 0
 *  - Atomic single-active-hold reservation via D1 db.batch() + partial UNIQUE index
 *  - Idempotent offer acceptance via UNIQUE(accepted_offer_id)
 *  - Server-clock lazy expiration on offers and unconfirmed holds
 *  - Independent two-way confirmations (seller delivered + buyer received -> COMPLETED/SOLD)
 *  - Incident reporting with immutable references (listing, offer, trade, event)
 *  - Privacy boundaries: private addresses, drafts, and reports only returned to authorized parties/admin
 */

import { ensureSchemaUpgrades, syncSettingMemoryCacheAfterConfirmedWrite } from './d1_service';
import { checkProductTextAgainstScamReports } from './gemini_ai_service';

export const PEER_MARKET_CONFIG_KEY = 'wcg_peer_market_config_v1';

export const PEER_RATE_LIMITS = {
  PEER_CREATE_LISTING: { maxAttempts: 5, windowSeconds: 3600 },
  PEER_CREATE_OFFER: { maxAttempts: 20, windowSeconds: 3600 },
  PEER_MEDIA_UPLOAD: { maxAttempts: 30, windowSeconds: 3600 },
} as const;
export type PeerRateLimitAction = keyof typeof PEER_RATE_LIMITS;

export const PEER_MIN_PRICE_VND = 1_000;
export const PEER_MAX_PRICE_VND = 500_000_000;
export const PEER_MAX_SHIPPING_FEE_VND = 50_000_000;
export const PEER_MIN_HOLD_HOURS = 1;
export const PEER_MAX_HOLD_HOURS = 168;
export const PEER_MIN_OFFER_TTL_HOURS = 1;
export const PEER_MAX_OFFER_TTL_HOURS = 72;

export type PeerListingStatus = 'DRAFT' | 'ACTIVE' | 'RESERVED' | 'SOLD' | 'HIDDEN';
export type PeerConditionCode = 'LIKE_NEW' | 'GOOD' | 'FAIR' | 'FOR_PARTS';
export type PeerDeliveryMethod = 'MEETUP' | 'SELF_SHIP';
export type PeerShippingPayer = 'BUYER' | 'SELLER' | 'SPLIT' | 'MEETUP';
export type PeerOfferStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'COUNTERED' | 'WITHDRAWN' | 'EXPIRED';
export type PeerTradeStatus = 'RESERVED' | 'COMPLETED' | 'CANCELED' | 'EXPIRED' | 'DISPUTED';
export type PeerReportReasonCode =
  | 'NO_SHOW'
  | 'ITEM_MISMATCH'
  | 'NOT_DELIVERED'
  | 'PAYMENT_ISSUE'
  | 'SUSPECTED_SCAM'
  | 'OTHER';
export type PeerReportStatus =
  | 'OPEN'
  | 'IN_REVIEW'
  | 'RESOLVED_CLOSED'
  | 'RESOLVED_REOPEN_LISTING'
  | 'RESOLVED_MARK_COMPLETED';

export const VALID_CONDITIONS: ReadonlySet<PeerConditionCode> = new Set([
  'LIKE_NEW',
  'GOOD',
  'FAIR',
  'FOR_PARTS',
]);
export const VALID_DELIVERY_METHODS: ReadonlySet<PeerDeliveryMethod> = new Set(['MEETUP', 'SELF_SHIP']);
export const VALID_SHIPPING_PAYERS: ReadonlySet<PeerShippingPayer> = new Set([
  'BUYER',
  'SELLER',
  'SPLIT',
  'MEETUP',
]);
export const VALID_REPORT_REASONS: ReadonlySet<PeerReportReasonCode> = new Set([
  'NO_SHOW',
  'ITEM_MISMATCH',
  'NOT_DELIVERED',
  'PAYMENT_ISSUE',
  'SUSPECTED_SCAM',
  'OTHER',
]);
export const VALID_ADMIN_RESOLUTIONS: ReadonlySet<PeerReportStatus> = new Set([
  'IN_REVIEW',
  'RESOLVED_CLOSED',
  'RESOLVED_REOPEN_LISTING',
  'RESOLVED_MARK_COMPLETED',
]);

export interface PeerMarketConfig {
  enabled: boolean;
  allow_create: boolean;
  pilot_seller_ids: string[];
  pilot_open_all_sellers: boolean;
  default_hold_hours: number;
  default_offer_ttl_hours: number;
  updated_at: string | null;
  updated_by: string | null;
}

export const DEFAULT_PEER_MARKET_CONFIG: PeerMarketConfig = {
  enabled: false,
  allow_create: false,
  pilot_seller_ids: [],
  pilot_open_all_sellers: false,
  default_hold_hours: 24,
  default_offer_ttl_hours: 24,
  updated_at: null,
  updated_by: null,
};

export interface PeerDisplayTotals {
  item_price_vnd: number;
  platform_fee_vnd: 0;
  shipping_fee_vnd: number | null;
  shipping_payer: PeerShippingPayer;
  buyer_total_vnd: number | null;
  buyer_total_is_determined: boolean;
  payment_source: 'SELF_ARRANGED';
  confirmation_source: 'PARTIES_SELF_REPORTED';
  payment_verified: false;
}

export interface PeerServiceResult<T = any> {
  ok: boolean;
  status: number;
  error_code?: string;
  error?: string;
  data?: T;
  headers?: Record<string, string>;
}

export interface PeerActorMember {
  id: string;
  username?: string | null;
  display_name?: string | null;
  role?: string | null;
}

export const PEER_NO_STORE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Api-Key, X-Admin-Key, X-Sync-Key',
};

export function peerJson(payload: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...PEER_NO_STORE_HEADERS,
      ...(extraHeaders || {}),
    },
  });
}

let readyDatabases = new WeakSet<object>();
let inflightReadyMap = new WeakMap<object, Promise<void>>();
let rateLimitReadyDatabases = new WeakSet<object>();

export function resetPeerMarketSchemaReadyForTests(): void {
  readyDatabases = new WeakSet<object>();
  inflightReadyMap = new WeakMap<object, Promise<void>>();
  rateLimitReadyDatabases = new WeakSet<object>();
}

async function ensureIpRateLimitsTable(db: D1Database): Promise<void> {
  const key = db as unknown as object;
  if (rateLimitReadyDatabases.has(key)) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS ip_rate_limits (
        ip_address TEXT NOT NULL,
        action_type TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 1,
        locked_until INTEGER DEFAULT 0,
        last_attempt INTEGER NOT NULL,
        PRIMARY KEY (ip_address, action_type)
      )`
    )
    .run();
  rateLimitReadyDatabases.add(key);
}

/**
 * Per-user fixed-window rate limiter backed by ip_rate_limits (fail-closed 503 on DB error).
 */
export async function checkPeerMarketRateLimit(
  db: D1Database,
  memberId: string,
  action: PeerRateLimitAction,
  opts: { nowMs?: number } = {}
): Promise<
  | { ok: true; remaining: number }
  | { ok: false; status: 429 | 503; error_code: string; error: string; headers?: Record<string, string> }
> {
  const cfg = PEER_RATE_LIMITS[action];
  const bucketKey = `usr:${String(memberId || '').trim()}`;
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  const nextWindowEnd = nowSec + cfg.windowSeconds;

  try {
    await ensureIpRateLimitsTable(db);
    const row = await db
      .prepare('SELECT attempts, locked_until, last_attempt FROM ip_rate_limits WHERE ip_address = ? AND action_type = ? LIMIT 1')
      .bind(bucketKey, action)
      .first<{ attempts?: number; locked_until?: number; last_attempt?: number }>();

    if (row && Number(row.locked_until || 0) > nowSec) {
      const currentAttempts = Number(row.attempts || 0);
      if (currentAttempts >= cfg.maxAttempts) {
        const retryAfter = Math.max(1, Number(row.locked_until) - nowSec);
        return {
          ok: false,
          status: 429,
          error_code: 'RATE_LIMITED',
          error: `Bạn thao tác quá nhanh (tối đa ${cfg.maxAttempts} lần/giờ). Vui lòng thử lại sau ${retryAfter} giây.`,
          headers: { 'Retry-After': String(retryAfter) },
        };
      }

      const upd = await db
        .prepare(
          `UPDATE ip_rate_limits
           SET attempts = attempts + 1, last_attempt = ?
           WHERE ip_address = ? AND action_type = ? AND locked_until > ? AND attempts < ?`
        )
        .bind(nowSec, bucketKey, action, nowSec, cfg.maxAttempts)
        .run();

      if (Number(upd?.meta?.changes ?? 0) === 0) {
        const retryAfter = Math.max(1, Number(row.locked_until) - nowSec);
        return {
          ok: false,
          status: 429,
          error_code: 'RATE_LIMITED',
          error: `Bạn thao tác quá nhanh (tối đa ${cfg.maxAttempts} lần/giờ). Vui lòng thử lại sau ${retryAfter} giây.`,
          headers: { 'Retry-After': String(retryAfter) },
        };
      }
      return { ok: true, remaining: Math.max(0, cfg.maxAttempts - (currentAttempts + 1)) };
    }

    await db
      .prepare(
        `INSERT INTO ip_rate_limits (ip_address, action_type, attempts, locked_until, last_attempt)
         VALUES (?, ?, 1, ?, ?)
         ON CONFLICT(ip_address, action_type) DO UPDATE SET
           attempts = CASE WHEN ip_rate_limits.locked_until <= excluded.last_attempt THEN 1 ELSE ip_rate_limits.attempts + 1 END,
           locked_until = CASE WHEN ip_rate_limits.locked_until <= excluded.last_attempt THEN excluded.locked_until ELSE ip_rate_limits.locked_until END,
           last_attempt = excluded.last_attempt`
      )
      .bind(bucketKey, action, nextWindowEnd, nowSec)
      .run();

    return { ok: true, remaining: Math.max(0, cfg.maxAttempts - 1) };
  } catch (err: any) {
    console.error('[PeerMarket rate limit error]', action, err);
    return {
      ok: false,
      status: 503,
      error_code: 'RATE_LIMIT_UNAVAILABLE',
      error: 'Hệ thống kiểm soát tốc độ tạm thời không khả dụng. Vui lòng thử lại sau.',
    };
  }
}

/**
 * Automated Scam Risk & BLOCKED shop screening before publishing/creating/updating a P2P listing.
 */
async function screenPeerListingRisk(params: {
  db: D1Database;
  env?: Record<string, any> | null;
  sellerId: string;
  listingId?: string;
  title: string;
  description: string;
  areaLabel: string;
}): Promise<PeerServiceResult | null> {
  // 1. Reject sellers whose shop_risk_assessments tier is BLOCKED
  try {
    const riskRow = await params.db
      .prepare('SELECT risk_tier, risk_score, hard_block_reason FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<{ risk_tier?: string; risk_score?: number; hard_block_reason?: string }>();
    if (riskRow && String(riskRow.risk_tier || '').toUpperCase() === 'BLOCKED') {
      return {
        ok: false,
        status: 403,
        error_code: 'SHOP_RISK_BLOCKED',
        error: 'Gian hàng đang ở mức rủi ro BLOCKED và không được phép tạo/mở bán tin Mua bán trực tiếp.',
      };
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (!msg.includes('no such table')) {
      return {
        ok: false,
        status: 503,
        error_code: 'SCAM_SCREENING_UNAVAILABLE',
        error: 'Không thể kiểm tra mức độ rủi ro gian hàng lúc này. Vui lòng thử lại sau.',
      };
    }
  }

  // 2. Screen title + description + area_label for phone numbers & bank accounts matching scam_identifier_reports
  const scamCheck = await checkProductTextAgainstScamReports({
    db: params.db,
    env: (params.env || {}) as any,
    sellerId: params.sellerId,
    productId: params.listingId,
    name: params.title,
    description: params.description,
    buyerNotePrompt: params.areaLabel,
  });

  if (scamCheck.unavailable) {
    return {
      ok: false,
      status: 503,
      error_code: 'SCAM_SCREENING_UNAVAILABLE',
      error: 'Không thể đối soát SĐT/STK trong nội dung tin lúc này (fail-closed). Vui lòng bỏ thông tin liên hệ hoặc thử lại sau.',
    };
  }

  if (scamCheck.matched) {
    return {
      ok: false,
      status: 400,
      error_code: 'SCAM_IDENTIFIER_MATCH',
      error:
        scamCheck.reasonVi ||
        'Phát hiện số điện thoại hoặc số tài khoản trong tin đăng trùng với danh sách cảnh báo lừa đảo.',
    };
  }

  return null;
}

export async function ensurePeerMarketSchemaReady(db: D1Database): Promise<void> {
  if (!db) throw new Error('D1 database unavailable');
  const key = db as unknown as object;
  if (readyDatabases.has(key)) return;
  const inflight = inflightReadyMap.get(key);
  if (inflight) {
    await inflight;
    return;
  }
  const promise = (async () => {
    const check = await db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('peer_listings','peer_offers','peer_trades','peer_trade_events','peer_trade_reports','peer_media_assets')"
      )
      .first<{ cnt?: number }>()
      .catch(() => null);
    if (!check || Number(check.cnt || 0) < 6) {
      await ensureSchemaUpgrades(db);
    }
    const verify = await db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('peer_listings','peer_offers','peer_trades','peer_trade_events','peer_trade_reports','peer_media_assets')"
      )
      .first<{ cnt?: number }>()
      .catch(() => null);
    if (!verify || Number(verify.cnt || 0) < 6) {
      throw new Error('Peer direct market migration 0075_peer_direct_market_v1 did not initialize');
    }
    readyDatabases.add(key);
  })().finally(() => {
    inflightReadyMap.delete(key);
  });
  inflightReadyMap.set(key, promise);
  await promise;
}

function genPeerId(prefix: string): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

function genTradeCode(): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const tail = Date.now().toString().slice(-5);
  return `PM-${tail}-${hex.slice(0, 6)}`;
}

export function validateFullPeerConfigStrict(
  raw: any
): { ok: true; config: PeerMarketConfig } | { ok: false; error_code: string; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      error_code: 'INVALID_PEER_CONFIG_SCHEMA',
      error: 'Cấu hình Mua bán trực tiếp phải là đối tượng JSON hợp lệ.',
    };
  }
  if (
    typeof raw.enabled !== 'boolean' ||
    typeof raw.allow_create !== 'boolean' ||
    typeof raw.pilot_open_all_sellers !== 'boolean'
  ) {
    return {
      ok: false,
      error_code: 'INVALID_PEER_CONFIG_SCHEMA',
      error: 'Các công tắc enabled, allow_create và pilot_open_all_sellers phải có kiểu boolean thật.',
    };
  }
  if (
    typeof raw.default_hold_hours !== 'number' ||
    !Number.isInteger(raw.default_hold_hours) ||
    raw.default_hold_hours < PEER_MIN_HOLD_HOURS ||
    raw.default_hold_hours > PEER_MAX_HOLD_HOURS
  ) {
    return {
      ok: false,
      error_code: 'INVALID_PEER_CONFIG_SCHEMA',
      error: `Thời hạn giữ món (default_hold_hours) phải là số nguyên từ ${PEER_MIN_HOLD_HOURS} đến ${PEER_MAX_HOLD_HOURS} giờ.`,
    };
  }
  if (
    typeof raw.default_offer_ttl_hours !== 'number' ||
    !Number.isInteger(raw.default_offer_ttl_hours) ||
    raw.default_offer_ttl_hours < PEER_MIN_OFFER_TTL_HOURS ||
    raw.default_offer_ttl_hours > PEER_MAX_OFFER_TTL_HOURS
  ) {
    return {
      ok: false,
      error_code: 'INVALID_PEER_CONFIG_SCHEMA',
      error: `Thời hạn đề nghị (default_offer_ttl_hours) phải là số nguyên từ ${PEER_MIN_OFFER_TTL_HOURS} đến ${PEER_MAX_OFFER_TTL_HOURS} giờ.`,
    };
  }
  if (!Array.isArray(raw.pilot_seller_ids)) {
    return {
      ok: false,
      error_code: 'INVALID_PEER_CONFIG_SCHEMA',
      error: 'Danh sách pilot_seller_ids phải là mảng các mã gian hàng.',
    };
  }
  const pilotIds: string[] = [];
  const seen = new Set<string>();
  for (const item of raw.pilot_seller_ids) {
    if (typeof item !== 'string') {
      return {
        ok: false,
        error_code: 'INVALID_PEER_CONFIG_SCHEMA',
        error: 'Mỗi phần tử trong pilot_seller_ids phải là chuỗi ID hợp lệ.',
      };
    }
    const trimmed = item.trim();
    if (trimmed.length < 1 || trimmed.length > 120) {
      return {
        ok: false,
        error_code: 'INVALID_PEER_CONFIG_SCHEMA',
        error: 'Mã gian hàng trong pilot_seller_ids không được rỗng hoặc vượt quá 120 ký tự.',
      };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      pilotIds.push(trimmed);
    }
  }

  return {
    ok: true,
    config: {
      enabled: raw.enabled,
      allow_create: raw.allow_create,
      pilot_seller_ids: pilotIds,
      pilot_open_all_sellers: raw.pilot_open_all_sellers,
      default_hold_hours: raw.default_hold_hours,
      default_offer_ttl_hours: raw.default_offer_ttl_hours,
      updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
      updated_by: typeof raw.updated_by === 'string' ? raw.updated_by : null,
    },
  };
}

export function validatePeerConfigPatchStrict(
  body: any
):
  | { ok: true; patch: Partial<PeerMarketConfig>; hasAllSixFields: boolean; expectedVersion?: string }
  | { ok: false; error_code: string; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {
      ok: false,
      error_code: 'INVALID_PEER_CONFIG_SCHEMA',
      error: 'Payload cập nhật cấu hình phải là đối tượng JSON hợp lệ.',
    };
  }
  let expectedVersion: string | undefined;
  if (body.expected_version !== undefined && body.expected_version !== null) {
    if (typeof body.expected_version !== 'string') {
      return {
        ok: false,
        error_code: 'INVALID_PEER_CONFIG_SCHEMA',
        error: 'Trường expected_version phải là chuỗi mã phiên bản hợp lệ.',
      };
    }
    const trimmedVer = body.expected_version.trim();
    if (trimmedVer.length < 1 || trimmedVer.length > 160) {
      return {
        ok: false,
        error_code: 'INVALID_PEER_CONFIG_SCHEMA',
        error: 'Trường expected_version không được rỗng hoặc vượt quá 160 ký tự.',
      };
    }
    expectedVersion = trimmedVer;
  }
  const patch: Partial<PeerMarketConfig> = {};
  for (const boolKey of ['enabled', 'allow_create', 'pilot_open_all_sellers'] as const) {
    if (body[boolKey] !== undefined) {
      if (typeof body[boolKey] !== 'boolean') {
        return {
          ok: false,
          error_code: 'INVALID_PEER_CONFIG_SCHEMA',
          error: `Trường ${boolKey} phải có kiểu boolean thật (true/false).`,
        };
      }
      patch[boolKey] = body[boolKey];
    }
  }
  if (body.default_hold_hours !== undefined) {
    if (
      typeof body.default_hold_hours !== 'number' ||
      !Number.isInteger(body.default_hold_hours) ||
      body.default_hold_hours < PEER_MIN_HOLD_HOURS ||
      body.default_hold_hours > PEER_MAX_HOLD_HOURS
    ) {
      return {
        ok: false,
        error_code: 'INVALID_PEER_CONFIG_SCHEMA',
        error: `Trường default_hold_hours phải là số nguyên từ ${PEER_MIN_HOLD_HOURS} đến ${PEER_MAX_HOLD_HOURS}.`,
      };
    }
    patch.default_hold_hours = body.default_hold_hours;
  }
  if (body.default_offer_ttl_hours !== undefined) {
    if (
      typeof body.default_offer_ttl_hours !== 'number' ||
      !Number.isInteger(body.default_offer_ttl_hours) ||
      body.default_offer_ttl_hours < PEER_MIN_OFFER_TTL_HOURS ||
      body.default_offer_ttl_hours > PEER_MAX_OFFER_TTL_HOURS
    ) {
      return {
        ok: false,
        error_code: 'INVALID_PEER_CONFIG_SCHEMA',
        error: `Trường default_offer_ttl_hours phải là số nguyên từ ${PEER_MIN_OFFER_TTL_HOURS} đến ${PEER_MAX_OFFER_TTL_HOURS}.`,
      };
    }
    patch.default_offer_ttl_hours = body.default_offer_ttl_hours;
  }
  if (body.pilot_seller_ids !== undefined) {
    if (!Array.isArray(body.pilot_seller_ids)) {
      return {
        ok: false,
        error_code: 'INVALID_PEER_CONFIG_SCHEMA',
        error: 'Trường pilot_seller_ids phải là mảng các chuỗi ID gian hàng.',
      };
    }
    const cleanIds: string[] = [];
    const seen = new Set<string>();
    for (const item of body.pilot_seller_ids) {
      if (typeof item !== 'string') {
        return {
          ok: false,
          error_code: 'INVALID_PEER_CONFIG_SCHEMA',
          error: 'Mỗi phần tử trong pilot_seller_ids phải là chuỗi ID hợp lệ.',
        };
      }
      const trimmed = item.trim();
      if (trimmed.length < 1 || trimmed.length > 120) {
        return {
          ok: false,
          error_code: 'INVALID_PEER_CONFIG_SCHEMA',
          error: 'Mã gian hàng trong pilot_seller_ids không được rỗng hoặc vượt quá 120 ký tự.',
        };
      }
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        cleanIds.push(trimmed);
      }
    }
    patch.pilot_seller_ids = cleanIds;
  }

  const hasAllSixFields =
    patch.enabled !== undefined &&
    patch.allow_create !== undefined &&
    patch.pilot_open_all_sellers !== undefined &&
    patch.pilot_seller_ids !== undefined &&
    patch.default_hold_hours !== undefined &&
    patch.default_offer_ttl_hours !== undefined;

  return { ok: true, patch, hasAllSixFields, expectedVersion };
}

function computePeerConfigHash8(raw: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function arePeerMarketConfigFieldsEqual(a: PeerMarketConfig, b: PeerMarketConfig): boolean {
  if (
    a.enabled !== b.enabled ||
    a.allow_create !== b.allow_create ||
    a.pilot_open_all_sellers !== b.pilot_open_all_sellers ||
    a.default_hold_hours !== b.default_hold_hours ||
    a.default_offer_ttl_hours !== b.default_offer_ttl_hours ||
    a.pilot_seller_ids.length !== b.pilot_seller_ids.length
  ) {
    return false;
  }
  for (let i = 0; i < a.pilot_seller_ids.length; i++) {
    if (a.pilot_seller_ids[i] !== b.pilot_seller_ids[i]) return false;
  }
  return true;
}

export type PeerMarketConfigStateResult =
  | {
      ok: true;
      state: 'UNINITIALIZED' | 'READY';
      config: PeerMarketConfig;
      rawValue: string | null;
      versionNumber: number;
      versionToken: string;
    }
  | {
      ok: false;
      state: 'READ_ERROR';
      error_code: string;
      error: string;
      rawValue: null;
      versionNumber: 0;
      versionToken: null;
    }
  | {
      ok: false;
      state: 'CORRUPT_DATA';
      error_code: string;
      error: string;
      rawValue: string;
      versionNumber: 0;
      versionToken: string;
    };

export async function readPeerMarketConfigState(db: D1Database): Promise<PeerMarketConfigStateResult> {
  let row: { value?: string | null; updated_at?: string | null } | null = null;
  try {
    // Bypass any isolate setting cache so emergency kill-switches and OCC checks read live D1 state
    row = await db
      .prepare('SELECT value, updated_at FROM system_settings WHERE key = ? LIMIT 1')
      .bind(PEER_MARKET_CONFIG_KEY)
      .first<{ value?: string | null; updated_at?: string | null }>();
  } catch (err: any) {
    console.error('[PeerMarket] Failed reading config from system_settings:', err?.message || err);
    return {
      ok: false,
      state: 'READ_ERROR',
      error_code: 'PEER_CONFIG_READ_FAILED',
      error: 'Không thể đọc cấu hình Mua bán trực tiếp từ cơ sở dữ liệu.',
      rawValue: null,
      versionNumber: 0,
      versionToken: null,
    };
  }

  // Genuine uninitialized state: config key has never been written yet
  if (!row || row.value === null || row.value === undefined) {
    return {
      ok: true,
      state: 'UNINITIALIZED',
      config: { ...DEFAULT_PEER_MARKET_CONFIG },
      rawValue: null,
      versionNumber: 0,
      versionToken: 'v0:uninitialized',
    };
  }

  const rawValue = typeof row.value === 'string' ? row.value : JSON.stringify(row.value);
  const corruptVersionToken = `v0:${computePeerConfigHash8(rawValue)}`;

  let parsed: any = null;
  try {
    parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value;
  } catch {
    return {
      ok: false,
      state: 'CORRUPT_DATA',
      error_code: 'CORRUPT_PEER_MARKET_CONFIG',
      error: 'Dữ liệu cấu hình Mua bán trực tiếp trong kho không phải JSON hợp lệ.',
      rawValue,
      versionNumber: 0,
      versionToken: corruptVersionToken,
    };
  }

  const strict = validateFullPeerConfigStrict(parsed);
  if (!strict.ok) {
    return {
      ok: false,
      state: 'CORRUPT_DATA',
      error_code: 'CORRUPT_PEER_MARKET_CONFIG',
      error: strict.error,
      rawValue,
      versionNumber: 0,
      versionToken: corruptVersionToken,
    };
  }

  const rawVerNum = parsed?.config_version_num;
  const versionNumber =
    typeof rawVerNum === 'number' && Number.isInteger(rawVerNum) && rawVerNum >= 1 ? rawVerNum : 1;
  const versionToken = `v${versionNumber}:${computePeerConfigHash8(rawValue)}`;
  return {
    ok: true,
    state: 'READY',
    config: strict.config,
    rawValue,
    versionNumber,
    versionToken,
  };
}

export function normalizePeerConfig(raw: any): PeerMarketConfig {
  const strict = validateFullPeerConfigStrict(raw);
  if (strict.ok) return strict.config;
  return {
    ...DEFAULT_PEER_MARKET_CONFIG,
    enabled: false,
    allow_create: false,
    pilot_open_all_sellers: false,
    pilot_seller_ids: [],
  };
}

export async function getPeerMarketConfig(db: D1Database): Promise<PeerMarketConfig> {
  const stateRes = await readPeerMarketConfigState(db);
  if (stateRes.ok) {
    return stateRes.config;
  }
  // Public & sweep callers fail-closed when storage is unreadable or corrupt (never coerce string "false" to true)
  return {
    ...DEFAULT_PEER_MARKET_CONFIG,
    enabled: false,
    allow_create: false,
    pilot_open_all_sellers: false,
    pilot_seller_ids: [],
  };
}

export type PeerConfigSaveOutcome = 'saved' | 'write_failed' | 'unverified' | 'conflict' | 'validation';

export type SavePeerMarketConfigResult =
  | {
      ok: true;
      status: 200;
      outcome: 'saved';
      config: PeerMarketConfig;
      config_version: string;
    }
  | {
      ok: false;
      status: number;
      outcome: Exclude<PeerConfigSaveOutcome, 'saved'>;
      error_code: string;
      error: string;
      recheck_required?: boolean;
      current_config?: PeerMarketConfig;
      current_version?: string | null;
    };

export async function savePeerMarketConfigStrict(
  db: D1Database,
  rawPatchBody: any,
  actorName: string
): Promise<SavePeerMarketConfigResult> {
  const checkedPatch = validatePeerConfigPatchStrict(rawPatchBody);
  if (!checkedPatch.ok) {
    return {
      ok: false,
      status: 400,
      outcome: 'validation',
      error_code: checkedPatch.error_code,
      error: checkedPatch.error,
    };
  }

  const currentState = await readPeerMarketConfigState(db);
  if (!currentState.ok) {
    if (currentState.state === 'READ_ERROR') {
      return {
        ok: false,
        status: 500,
        outcome: 'write_failed',
        error_code: currentState.error_code,
        error: currentState.error,
      };
    }
    // CORRUPT_DATA: refuse partial patches so corrupt fields are never silently substituted with defaults;
    // only allow an explicit full 6-field valid replacement payload to repair storage.
    if (!checkedPatch.hasAllSixFields) {
      return {
        ok: false,
        status: 409,
        outcome: 'conflict',
        error_code: currentState.error_code,
        error: `${currentState.error} Cần gửi đủ cả 6 trường hợp lệ để khôi phục cấu hình.`,
        current_version: currentState.versionToken,
      };
    }
  }

  // Optimistic Concurrency Control (OCC): reject stale draft before attempting any D1 write
  if (checkedPatch.expectedVersion !== undefined && checkedPatch.expectedVersion !== currentState.versionToken) {
    return {
      ok: false,
      status: 409,
      outcome: 'conflict',
      error_code: 'PEER_CONFIG_CONFLICT',
      error: 'Cấu hình đã thay đổi từ phiên quản trị khác. Vui lòng tải bản hiện hành trước khi lưu lại.',
      ...(currentState.ok ? { current_config: currentState.config } : {}),
      current_version: currentState.versionToken,
    };
  }

  const baseConfig = currentState.ok ? currentState.config : { ...DEFAULT_PEER_MARKET_CONFIG };
  const mergedCandidate = {
    ...baseConfig,
    ...checkedPatch.patch,
    updated_at: new Date().toISOString(),
    updated_by: String(actorName || 'admin').slice(0, 120),
  };
  const verifiedFull = validateFullPeerConfigStrict(mergedCandidate);
  if (!verifiedFull.ok) {
    return {
      ok: false,
      status: 400,
      outcome: 'validation',
      error_code: verifiedFull.error_code,
      error: verifiedFull.error,
    };
  }

  const nextVersionNum = (currentState.versionNumber || 0) + 1;
  const serializedValue = JSON.stringify({
    ...verifiedFull.config,
    config_version_num: nextVersionNum,
  });

  // Strict D1 CAS write (never uses legacy setSettingD1 and never pre-populates settingMemoryCache)
  let runRes: any = null;
  try {
    if (currentState.rawValue === null) {
      runRes = await db
        .prepare(
          `INSERT OR IGNORE INTO system_settings (key, value, updated_at)
           VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
        )
        .bind(PEER_MARKET_CONFIG_KEY, serializedValue)
        .run();
    } else {
      runRes = await db
        .prepare(
          `UPDATE system_settings
           SET value = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE key = ? AND value = ?`
        )
        .bind(serializedValue, PEER_MARKET_CONFIG_KEY, currentState.rawValue)
        .run();
    }
  } catch (err: any) {
    console.error('[PeerMarket] Strict D1 config write threw:', err?.message || err);
    return {
      ok: false,
      status: 500,
      outcome: 'write_failed',
      error_code: 'PEER_CONFIG_WRITE_FAILED',
      error: 'Ghi cấu hình Mua bán trực tiếp vào D1 thất bại. Bản nháp vẫn được giữ nguyên để thử lại.',
    };
  }

  if (!runRes || runRes.success === false) {
    return {
      ok: false,
      status: 500,
      outcome: 'write_failed',
      error_code: 'PEER_CONFIG_WRITE_FAILED',
      error: 'D1 từ chối lưu cấu hình Mua bán trực tiếp. Vui lòng thử lại sau.',
    };
  }

  const changedRows = Number(runRes?.meta?.changes ?? 0);
  if (changedRows === 0) {
    const afterZero = await readPeerMarketConfigState(db);
    if (!afterZero.ok && afterZero.state === 'READ_ERROR') {
      return {
        ok: false,
        status: 503,
        outcome: 'unverified',
        recheck_required: true,
        error_code: 'PEER_CONFIG_WRITE_UNVERIFIED',
        error: 'Chưa xác nhận được trạng thái cấu hình trên D1. Vui lòng kiểm tra lại cấu hình trước khi gửi lưu lần nữa.',
      };
    }
    if (afterZero.rawValue !== currentState.rawValue) {
      return {
        ok: false,
        status: 409,
        outcome: 'conflict',
        error_code: 'PEER_CONFIG_CONFLICT',
        error: 'Cấu hình đã được cập nhật đồng thời từ phiên quản trị khác. Vui lòng tải bản hiện hành.',
        ...(afterZero.ok ? { current_config: afterZero.config } : {}),
        current_version: afterZero.versionToken,
      };
    }
    return {
      ok: false,
      status: 500,
      outcome: 'write_failed',
      error_code: 'PEER_CONFIG_WRITE_FAILED',
      error: 'Lệnh ghi cấu hình không làm thay đổi dữ liệu trên D1. Bản nháp được giữ nguyên để thử lại.',
    };
  }

  // Post-write read-back verification against D1 before synchronizing cache or reporting 200 OK
  const verifyRead = await readPeerMarketConfigState(db);
  if (!verifyRead.ok) {
    if (verifyRead.state === 'READ_ERROR') {
      return {
        ok: false,
        status: 503,
        outcome: 'unverified',
        recheck_required: true,
        error_code: 'PEER_CONFIG_WRITE_UNVERIFIED',
        error:
          'Lệnh lưu đã gửi tới D1 nhưng truy vấn đọc xác nhận bị lỗi. Vui lòng kiểm tra lại cấu hình từ D1 trước khi gửi lưu lần nữa.',
      };
    }
    return {
      ok: false,
      status: 500,
      outcome: 'write_failed',
      error_code: 'PEER_CONFIG_WRITE_FAILED',
      error: 'Dữ liệu cấu hình sau khi ghi không vượt qua kiểm tra toàn vẹn.',
    };
  }

  if (
    verifyRead.state !== 'READY' ||
    verifyRead.rawValue !== serializedValue ||
    !arePeerMarketConfigFieldsEqual(verifyRead.config, verifiedFull.config)
  ) {
    if (verifyRead.rawValue !== currentState.rawValue && verifyRead.state === 'READY') {
      return {
        ok: false,
        status: 409,
        outcome: 'conflict',
        error_code: 'PEER_CONFIG_CONFLICT',
        error: 'Cấu hình vừa thay đổi từ phiên quản trị khác ngay sau lệnh ghi. Vui lòng tải bản hiện hành.',
        current_config: verifyRead.config,
        current_version: verifyRead.versionToken,
      };
    }
    return {
      ok: false,
      status: 500,
      outcome: 'write_failed',
      error_code: 'PEER_CONFIG_WRITE_FAILED',
      error: 'Đọc xác nhận sau khi ghi không khớp cấu hình vừa lưu.',
    };
  }

  syncSettingMemoryCacheAfterConfirmedWrite(PEER_MARKET_CONFIG_KEY, verifyRead.config);
  return {
    ok: true,
    status: 200,
    outcome: 'saved',
    config: verifyRead.config,
    config_version: verifyRead.versionToken,
  };
}

export async function savePeerMarketConfig(
  db: D1Database,
  patch: Partial<PeerMarketConfig>,
  actorName: string
): Promise<PeerMarketConfig> {
  const res = await savePeerMarketConfigStrict(db, patch, actorName);
  if (!res.ok) {
    throw new Error(`${res.error_code}: ${res.error}`);
  }
  return res.config;
}

export function validateStrictIntegerVnd(
  raw: unknown,
  min: number,
  max: number
): { ok: true; value: number } | { ok: false; error_code: string; error: string } {
  if (raw === null || raw === undefined || typeof raw === 'boolean') {
    return { ok: false, error_code: 'INVALID_PRICE_VND', error: 'Giá VND không hợp lệ.' };
  }
  let num: number;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isSafeInteger(raw)) {
      return { ok: false, error_code: 'INVALID_PRICE_VND', error: 'Giá phải là số nguyên VND hợp lệ.' };
    }
    num = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return { ok: false, error_code: 'INVALID_PRICE_VND', error: 'Giá phải là số nguyên dương VND (không thập phân).' };
    }
    num = Number(trimmed);
    if (!Number.isSafeInteger(num)) {
      return { ok: false, error_code: 'INVALID_PRICE_VND', error: 'Giá vượt quá phạm vi số nguyên an toàn.' };
    }
  } else {
    return { ok: false, error_code: 'INVALID_PRICE_VND', error: 'Kiểu dữ liệu giá không hợp lệ.' };
  }

  if (num < min || num > max) {
    return {
      ok: false,
      error_code: 'PRICE_OUT_OF_RANGE',
      error: `Giá phải nằm trong khoảng ${min.toLocaleString('vi-VN')} ₫ đến ${max.toLocaleString('vi-VN')} ₫.`,
    };
  }
  return { ok: true, value: num };
}

export function validateNullableShippingFeeVnd(
  raw: unknown,
  shippingPayer: PeerShippingPayer
): { ok: true; value: number | null } | { ok: false; error_code: string; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: shippingPayer === 'MEETUP' ? 0 : null };
  }
  const checked = validateStrictIntegerVnd(raw, 0, PEER_MAX_SHIPPING_FEE_VND);
  if (!checked.ok) {
    return {
      ok: false,
      error_code: 'INVALID_SHIPPING_FEE_VND',
      error: 'Phí giao phải là số nguyên không âm VND (0 đến 50.000.000 ₫) hoặc để trống nếu chưa xác định.',
    };
  }
  return { ok: true, value: checked.value };
}

export function computePeerTotals(input: {
  itemPriceVnd: number;
  shippingFeeVnd: number | null;
  shippingPayer: PeerShippingPayer;
}): PeerDisplayTotals {
  const itemPrice = Math.max(0, Math.round(Number(input.itemPriceVnd) || 0));
  const fee = input.shippingFeeVnd === null || input.shippingFeeVnd === undefined ? null : Math.max(0, Math.round(Number(input.shippingFeeVnd)));
  const payer = input.shippingPayer;

  let buyerTotal: number | null = itemPrice;
  if (payer === 'SELLER' || payer === 'MEETUP') {
    buyerTotal = itemPrice;
  } else if (payer === 'BUYER') {
    buyerTotal = fee !== null ? itemPrice + fee : null;
  } else if (payer === 'SPLIT') {
    buyerTotal = fee !== null ? itemPrice + Math.ceil(fee / 2) : null;
  }

  return {
    item_price_vnd: itemPrice,
    platform_fee_vnd: 0,
    shipping_fee_vnd: fee,
    shipping_payer: payer,
    buyer_total_vnd: buyerTotal,
    buyer_total_is_determined: buyerTotal !== null,
    payment_source: 'SELF_ARRANGED',
    confirmation_source: 'PARTIES_SELF_REPORTED',
    payment_verified: false,
  };
}

function sanitizeShortText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function parseJsonStringArray(raw: unknown, maxItems = 6): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean).slice(0, maxItems);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x || '').trim()).filter(Boolean).slice(0, maxItems);
      }
    } catch {}
  }
  return [];
}

function validateSafePeerImages(raw: unknown): { ok: true; images: string[] } | { ok: false; error_code: string; error: string } {
  const list = parseJsonStringArray(raw, 6);
  for (const url of list) {
    const isPeerMedia = url.startsWith('/api/peer-market/media/');
    const isHttps = url.startsWith('https://') && url.length <= 500;
    if (!isPeerMedia && !isHttps) {
      return {
        ok: false,
        error_code: 'INVALID_IMAGE_URL',
        error: 'Ảnh tin đăng phải tải qua hệ thống ảnh Mua bán trực tiếp hoặc URL HTTPS hợp lệ.',
      };
    }
  }
  return { ok: true, images: list };
}

function validateDeliveryOptions(raw: unknown): { ok: true; options: PeerDeliveryMethod[] } | { ok: false; error_code: string; error: string } {
  const list = parseJsonStringArray(raw, 4).map((x) => x.toUpperCase());
  const valid = Array.from(new Set(list)).filter((x): x is PeerDeliveryMethod =>
    VALID_DELIVERY_METHODS.has(x as PeerDeliveryMethod)
  );
  if (valid.length === 0) {
    return {
      ok: false,
      error_code: 'INVALID_DELIVERY_OPTIONS',
      error: 'Vui lòng chọn ít nhất 1 phương thức giao nhận hợp lệ (MEETUP hoặc SELF_SHIP).',
    };
  }
  return { ok: true, options: valid };
}

export async function resolvePilotSellerForMember(
  db: D1Database,
  memberId: string,
  config: PeerMarketConfig
): Promise<{ eligible: boolean; seller: { id: string; name: string; slug: string; status: string } | null; reason?: string }> {
  const seller = await db
    .prepare(
      `SELECT id, name, slug, status FROM sellers
       WHERE owner_member_id = ? AND status IN ('ACTIVE', 'TRIAL') AND (deleted_at IS NULL OR deleted_at = '')
       LIMIT 1`
    )
    .bind(memberId)
    .first<{ id: string; name: string; slug: string; status: string }>();

  if (!seller) {
    return { eligible: false, seller: null, reason: 'SELLER_ACCOUNT_REQUIRED' };
  }

  const inPilotList =
    config.pilot_open_all_sellers ||
    config.pilot_seller_ids.includes(seller.id) ||
    config.pilot_seller_ids.includes(memberId);

  if (!inPilotList) {
    return { eligible: false, seller, reason: 'NOT_IN_PILOT_SELLERS' };
  }
  return { eligible: true, seller };
}

/**
 * Lazy server-clock expiration for pending offers and unconfirmed reserved holds on a listing.
 * Never auto-expires a trade once either party has already confirmed delivery or receipt.
 */
export async function expireStalePeerState(
  db: D1Database,
  opts: { listingId?: string; offerId?: string; tradeId?: string; nowIso?: string; offerLimit?: number; tradeLimit?: number } = {}
): Promise<{ expiredOffers: number; expiredTrades: number }> {
  const nowIso = opts.nowIso || new Date().toISOString();
  const offerLimit = Math.max(1, Math.min(200, Math.floor(Number(opts.offerLimit ?? 50))));
  const tradeLimit = Math.max(1, Math.min(100, Math.floor(Number(opts.tradeLimit ?? 20))));
  let expiredOffers = 0;
  let expiredTrades = 0;

  // 1. Expire stale PENDING offers
  let offerSql = "SELECT id, listing_id FROM peer_offers WHERE status = 'PENDING' AND expires_at <= ?";
  const offerBinds: any[] = [nowIso];
  if (opts.listingId) {
    offerSql += ' AND listing_id = ?';
    offerBinds.push(opts.listingId);
  }
  if (opts.offerId) {
    offerSql += ' AND id = ?';
    offerBinds.push(opts.offerId);
  }
  offerSql += ` LIMIT ${offerLimit}`;

  const staleOffers = await db.prepare(offerSql).bind(...offerBinds).all<{ id: string; listing_id: string }>();
  for (const row of staleOffers?.results || []) {
    const upd: any = await db
      .prepare("UPDATE peer_offers SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'PENDING' AND expires_at <= ?")
      .bind(nowIso, row.id, nowIso)
      .run();
    if (Number(upd?.meta?.changes || 0) > 0) {
      expiredOffers++;
      await db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           VALUES (?, ?, ?, NULL, NULL, 'SYSTEM', 'OFFER_EXPIRED', ?, ?)`
        )
        .bind(genPeerId('pevt'), row.listing_id, row.id, JSON.stringify({ expired_at: nowIso }), nowIso)
        .run()
        .catch(() => {});
    }
  }

  // 2. Expire stale RESERVED trades ONLY when neither side has confirmed delivery/receipt
  let tradeSql = `SELECT id, listing_id, accepted_offer_id FROM peer_trades
                  WHERE status = 'RESERVED'
                    AND hold_expires_at <= ?
                    AND seller_confirmed_delivered_at IS NULL
                    AND buyer_confirmed_received_at IS NULL`;
  const tradeBinds: any[] = [nowIso];
  if (opts.listingId) {
    tradeSql += ' AND listing_id = ?';
    tradeBinds.push(opts.listingId);
  }
  if (opts.tradeId) {
    tradeSql += ' AND (id = ? OR trade_code = ?)';
    tradeBinds.push(opts.tradeId, opts.tradeId);
  }
  tradeSql += ` LIMIT ${tradeLimit}`;

  const staleTrades = await db
    .prepare(tradeSql)
    .bind(...tradeBinds)
    .all<{ id: string; listing_id: string; accepted_offer_id: string }>();

  for (const tr of staleTrades?.results || []) {
    const evtId = genPeerId('pevt');
    const res = await db.batch([
      db
        .prepare(
          `UPDATE peer_trades
           SET status = 'EXPIRED', updated_at = ?
           WHERE id = ?
             AND status = 'RESERVED'
             AND hold_expires_at <= ?
             AND seller_confirmed_delivered_at IS NULL
             AND buyer_confirmed_received_at IS NULL`
        )
        .bind(nowIso, tr.id, nowIso),
      db
        .prepare(
          `UPDATE peer_listings
           SET status = CASE WHEN allow_reopen_after_release = 1 THEN 'ACTIVE' ELSE 'HIDDEN' END,
               active_trade_id = NULL,
               updated_at = ?
           WHERE id = ? AND active_trade_id = ? AND status = 'RESERVED'
             AND EXISTS (SELECT 1 FROM peer_trades t WHERE t.id = ? AND t.status = 'EXPIRED')`
        )
        .bind(nowIso, tr.listing_id, tr.id, tr.id),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, ?, ?, NULL, 'SYSTEM', 'TRADE_EXPIRED', ?, ?
           FROM peer_trades WHERE id = ? AND status = 'EXPIRED'`
        )
        .bind(evtId, tr.listing_id, tr.accepted_offer_id, tr.id, JSON.stringify({ expired_at: nowIso }), nowIso, tr.id),
    ]);
    if (Number((res[0] as any)?.meta?.changes || 0) > 0) {
      expiredTrades++;
    }
  }

  return { expiredOffers, expiredTrades };
}

/**
 * Controlled background batch sweep for expired peer offers & unconfirmed holds.
 * Invoked by scheduled cron (/api/cron/billing-sweep) instead of public GET endpoints.
 */
export async function runPeerMarketExpirationSweep(
  db: D1Database,
  opts: { offerLimit?: number; tradeLimit?: number; nowIso?: string } = {}
): Promise<{ expired_offers: number; expired_trades: number; ran_at: string }> {
  await ensurePeerMarketSchemaReady(db);
  const ranAt = opts.nowIso || new Date().toISOString();
  const res = await expireStalePeerState(db, {
    offerLimit: opts.offerLimit ?? 50,
    tradeLimit: opts.tradeLimit ?? 20,
    nowIso: ranAt,
  });
  return {
    expired_offers: res.expiredOffers,
    expired_trades: res.expiredTrades,
    ran_at: ranAt,
  };
}

function serializePublicListing(row: any, viewerMemberId?: string | null) {
  const images = parseJsonStringArray(row.images_json, 6);
  const deliveryOptions = parseJsonStringArray(row.delivery_options_json, 4);
  const priceVnd = Number(row.price_vnd) || 0;
  const isOwner = Boolean(viewerMemberId && String(viewerMemberId) === String(row.seller_member_id));
  return {
    id: String(row.id),
    seller_member_id: String(row.seller_member_id),
    seller_id: String(row.seller_id),
    seller_display_name: String(row.seller_display_name || row.seller_name || 'Người bán thí điểm'),
    seller_shop_name: row.seller_name ? String(row.seller_name) : null,
    seller_completed_peer_trades: Number(row.seller_completed_peer_trades || 0),
    title: String(row.title || ''),
    description: String(row.description || ''),
    condition_code: String(row.condition_code || 'GOOD') as PeerConditionCode,
    price_vnd: priceVnd,
    platform_fee_vnd: 0 as const,
    area_label: String(row.area_label || ''),
    delivery_options: deliveryOptions,
    images,
    status: String(row.status || 'DRAFT') as PeerListingStatus,
    allow_reopen_after_release: Number(row.allow_reopen_after_release ?? 1) === 1,
    active_trade_id: isOwner ? (row.active_trade_id ? String(row.active_trade_id) : null) : null,
    is_owner: isOwner,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function serializeOffer(row: any) {
  const shippingPayer = String(row.shipping_payer || 'MEETUP') as PeerShippingPayer;
  const shippingFee = row.shipping_fee_vnd === null || row.shipping_fee_vnd === undefined ? null : Number(row.shipping_fee_vnd);
  const totals = computePeerTotals({
    itemPriceVnd: Number(row.offered_price_vnd) || 0,
    shippingFeeVnd: shippingFee,
    shippingPayer,
  });
  return {
    id: String(row.id),
    listing_id: String(row.listing_id),
    conversation_id: String(row.conversation_id),
    sender_member_id: String(row.sender_member_id),
    recipient_member_id: String(row.recipient_member_id),
    sender_display_name: row.sender_display_name ? String(row.sender_display_name) : null,
    recipient_display_name: row.recipient_display_name ? String(row.recipient_display_name) : null,
    parent_offer_id: row.parent_offer_id ? String(row.parent_offer_id) : null,
    offered_price_vnd: Number(row.offered_price_vnd) || 0,
    platform_fee_vnd: 0 as const,
    shipping_fee_vnd: shippingFee,
    shipping_payer: shippingPayer,
    delivery_method: String(row.delivery_method || 'MEETUP') as PeerDeliveryMethod,
    hold_hours: Number(row.hold_hours) || 24,
    note: row.note ? String(row.note) : null,
    expires_at: String(row.expires_at || ''),
    status: String(row.status || 'PENDING') as PeerOfferStatus,
    totals,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

function serializeTrade(row: any, includePrivate: boolean) {
  const shippingPayer = String(row.shipping_payer || 'MEETUP') as PeerShippingPayer;
  const shippingFee = row.shipping_fee_vnd === null || row.shipping_fee_vnd === undefined ? null : Number(row.shipping_fee_vnd);
  const totals = computePeerTotals({
    itemPriceVnd: Number(row.item_price_vnd) || 0,
    shippingFeeVnd: shippingFee,
    shippingPayer,
  });
  return {
    id: String(row.id),
    trade_code: String(row.trade_code || ''),
    listing_id: String(row.listing_id),
    accepted_offer_id: String(row.accepted_offer_id),
    seller_member_id: String(row.seller_member_id),
    seller_id: String(row.seller_id),
    buyer_member_id: String(row.buyer_member_id),
    seller_display_name: row.seller_display_name ? String(row.seller_display_name) : null,
    buyer_display_name: row.buyer_display_name ? String(row.buyer_display_name) : null,
    conversation_id: String(row.conversation_id),
    item_title_snapshot: String(row.item_title_snapshot || ''),
    item_condition_snapshot: String(row.item_condition_snapshot || 'GOOD'),
    item_area_snapshot: String(row.item_area_snapshot || ''),
    item_image_snapshot: row.item_image_snapshot ? String(row.item_image_snapshot) : null,
    item_price_vnd: Number(row.item_price_vnd) || 0,
    platform_fee_vnd: 0 as const,
    shipping_fee_vnd: shippingFee,
    shipping_payer: shippingPayer,
    delivery_method: String(row.delivery_method || 'MEETUP') as PeerDeliveryMethod,
    meeting_details_private: includePrivate ? (row.meeting_details_private ? String(row.meeting_details_private) : null) : null,
    hold_hours: Number(row.hold_hours) || 24,
    hold_expires_at: String(row.hold_expires_at || ''),
    locked_at: String(row.locked_at || ''),
    seller_confirmed_delivered_at: row.seller_confirmed_delivered_at ? String(row.seller_confirmed_delivered_at) : null,
    buyer_confirmed_received_at: row.buyer_confirmed_received_at ? String(row.buyer_confirmed_received_at) : null,
    canceled_by_member_id: row.canceled_by_member_id ? String(row.canceled_by_member_id) : null,
    cancel_reason: row.cancel_reason ? String(row.cancel_reason) : null,
    status: String(row.status || 'RESERVED') as PeerTradeStatus,
    totals,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  };
}

export async function listPeerListings(
  db: D1Database,
  opts: {
    page?: number;
    limit?: number;
    area?: string;
    condition?: string;
    q?: string;
    mine?: boolean;
    viewerMemberId?: string | null;
  }
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  // Zero D1 writes on public/list GET (Anti P2): stale offers/holds are swept by cron & interaction endpoints.

  const page = Math.max(1, Math.floor(Number(opts.page) || 1));
  const limit = Math.max(1, Math.min(48, Math.floor(Number(opts.limit) || 20)));
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const binds: any[] = [];

  if (opts.mine) {
    if (!opts.viewerMemberId) {
      return { ok: false, status: 401, error_code: 'UNAUTHORIZED', error: 'Vui lòng đăng nhập để xem tin của bạn.' };
    }
    where.push('pl.seller_member_id = ?');
    binds.push(opts.viewerMemberId);
  } else {
    // Public search ONLY returns ACTIVE listings (RESERVED/SOLD/DRAFT/HIDDEN stay out of active search)
    where.push("pl.status = 'ACTIVE'");
  }

  const areaClean = sanitizeShortText(opts.area, 80);
  if (areaClean) {
    where.push('LOWER(pl.area_label) LIKE ?');
    binds.push(`%${areaClean.toLowerCase()}%`);
  }

  const condClean = sanitizeShortText(opts.condition, 24).toUpperCase();
  if (condClean && VALID_CONDITIONS.has(condClean as PeerConditionCode)) {
    where.push('pl.condition_code = ?');
    binds.push(condClean);
  }

  const qClean = sanitizeShortText(opts.q, 80);
  if (qClean) {
    where.push('(LOWER(pl.title) LIKE ? OR LOWER(pl.description) LIKE ? OR LOWER(pl.area_label) LIKE ?)');
    const like = `%${qClean.toLowerCase()}%`;
    binds.push(like, like, like);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const [rowsRes, countRes] = await Promise.all([
    db
      .prepare(
        `SELECT pl.id, pl.seller_member_id, pl.seller_id, pl.title, pl.description,
                pl.condition_code, pl.price_vnd, pl.area_label, pl.delivery_options_json,
                pl.images_json, pl.status, pl.allow_reopen_after_release, pl.active_trade_id,
                pl.created_at, pl.updated_at,
                COALESCE(m.display_name, m.username) AS seller_display_name,
                s.name AS seller_name,
                (SELECT COUNT(*) FROM peer_trades pt WHERE pt.seller_member_id = pl.seller_member_id AND pt.status = 'COMPLETED') AS seller_completed_peer_trades
         FROM peer_listings pl
         LEFT JOIN members m ON m.id = pl.seller_member_id
         LEFT JOIN sellers s ON s.id = pl.seller_id
         ${whereSql}
         ORDER BY pl.updated_at DESC, pl.id DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...binds, limit, offset)
      .all<any>(),
    db.prepare(`SELECT COUNT(*) AS total FROM peer_listings pl ${whereSql}`).bind(...binds).first<{ total?: number }>(),
  ]);

  const total = Number(countRes?.total || 0);
  const listings = (rowsRes?.results || []).map((r) => serializePublicListing(r, opts.viewerMemberId));
  return {
    ok: true,
    status: 200,
    data: {
      listings,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  };
}

export async function getPeerListingDetail(
  db: D1Database,
  listingId: string,
  viewerMemberId?: string | null,
  isAdmin = false
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  // Zero D1 writes on public GET /listings/:id (Anti P2).

  const row = await db
    .prepare(
      `SELECT pl.id, pl.seller_member_id, pl.seller_id, pl.title, pl.description,
              pl.condition_code, pl.price_vnd, pl.area_label, pl.delivery_options_json,
              pl.images_json, pl.status, pl.allow_reopen_after_release, pl.active_trade_id,
              pl.created_at, pl.updated_at,
              COALESCE(m.display_name, m.username) AS seller_display_name,
              s.name AS seller_name,
              (SELECT COUNT(*) FROM peer_trades pt WHERE pt.seller_member_id = pl.seller_member_id AND pt.status = 'COMPLETED') AS seller_completed_peer_trades
       FROM peer_listings pl
       LEFT JOIN members m ON m.id = pl.seller_member_id
       LEFT JOIN sellers s ON s.id = pl.seller_id
       WHERE pl.id = ? LIMIT 1`
    )
    .bind(listingId)
    .first<any>();

  if (!row) {
    return { ok: false, status: 404, error_code: 'LISTING_NOT_FOUND', error: 'Không tìm thấy tin đăng.' };
  }

  const isOwner = Boolean(viewerMemberId && String(viewerMemberId) === String(row.seller_member_id));
  if ((row.status === 'DRAFT' || row.status === 'HIDDEN') && !isOwner && !isAdmin) {
    return {
      ok: false,
      status: 404,
      error_code: 'LISTING_NOT_FOUND',
      error: 'Tin đăng không tồn tại hoặc không công khai.',
    };
  }

  // Only return offers involving the authenticated viewer (or all offers for the listing owner)
  let offers: any[] = [];
  if (viewerMemberId) {
    const offersSql = isOwner || isAdmin
      ? `SELECT o.*, COALESCE(ms.display_name, ms.username) AS sender_display_name,
                COALESCE(mr.display_name, mr.username) AS recipient_display_name
         FROM peer_offers o
         LEFT JOIN members ms ON ms.id = o.sender_member_id
         LEFT JOIN members mr ON mr.id = o.recipient_member_id
         WHERE o.listing_id = ?
         ORDER BY o.created_at DESC LIMIT 30`
      : `SELECT o.*, COALESCE(ms.display_name, ms.username) AS sender_display_name,
                COALESCE(mr.display_name, mr.username) AS recipient_display_name
         FROM peer_offers o
         LEFT JOIN members ms ON ms.id = o.sender_member_id
         LEFT JOIN members mr ON mr.id = o.recipient_member_id
         WHERE o.listing_id = ? AND (o.sender_member_id = ? OR o.recipient_member_id = ?)
         ORDER BY o.created_at DESC LIMIT 30`;
    const offerBinds = isOwner || isAdmin ? [listingId] : [listingId, viewerMemberId, viewerMemberId];
    const offersRes = await db.prepare(offersSql).bind(...offerBinds).all<any>();
    offers = (offersRes?.results || []).map(serializeOffer);
  }

  return {
    ok: true,
    status: 200,
    data: {
      listing: serializePublicListing(row, viewerMemberId),
      offers,
    },
  };
}

export async function createPeerListing(
  db: D1Database,
  actor: PeerActorMember,
  body: any,
  env?: Record<string, any> | null
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  const config = await getPeerMarketConfig(db);
  if (!config.enabled || !config.allow_create) {
    return {
      ok: false,
      status: 403,
      error_code: 'PEER_MARKET_CREATE_PAUSED',
      error: 'Tính năng đăng tin Mua bán trực tiếp đang tạm tắt hoặc chưa mở thí điểm.',
    };
  }

  const pilot = await resolvePilotSellerForMember(db, actor.id, config);
  if (!pilot.eligible || !pilot.seller) {
    return {
      ok: false,
      status: 403,
      error_code: pilot.reason === 'SELLER_ACCOUNT_REQUIRED' ? 'SELLER_ACCOUNT_REQUIRED' : 'PEER_MARKET_PILOT_ONLY',
      error: 'Tài khoản chưa thuộc danh sách người bán thí điểm Mua bán trực tiếp.',
    };
  }

  const title = sanitizeShortText(body?.title, 140);
  if (title.length < 4) {
    return { ok: false, status: 400, error_code: 'INVALID_TITLE', error: 'Tiêu đề cần từ 4 đến 140 ký tự.' };
  }
  const description = sanitizeShortText(body?.description, 2000);
  const condition = sanitizeShortText(body?.condition_code || 'GOOD', 24).toUpperCase() as PeerConditionCode;
  if (!VALID_CONDITIONS.has(condition)) {
    return { ok: false, status: 400, error_code: 'INVALID_CONDITION', error: 'Tình trạng món đồ không hợp lệ.' };
  }
  const priceCheck = validateStrictIntegerVnd(body?.price_vnd, PEER_MIN_PRICE_VND, PEER_MAX_PRICE_VND);
  if (!priceCheck.ok) {
    return { ok: false, status: 400, error_code: priceCheck.error_code, error: priceCheck.error };
  }
  const areaLabel = sanitizeShortText(body?.area_label, 80);
  if (areaLabel.length < 2) {
    return { ok: false, status: 400, error_code: 'INVALID_AREA', error: 'Vui lòng nhập khu vực công khai (ví dụ: Quận 1, TP.HCM).' };
  }
  const deliveryCheck = validateDeliveryOptions(body?.delivery_options || ['MEETUP']);
  if (!deliveryCheck.ok) {
    return { ok: false, status: 400, error_code: deliveryCheck.error_code, error: deliveryCheck.error };
  }
  const imagesCheck = validateSafePeerImages(body?.images || []);
  if (!imagesCheck.ok) {
    return { ok: false, status: 400, error_code: imagesCheck.error_code, error: imagesCheck.error };
  }

  const requestedStatus = sanitizeShortText(body?.status || 'DRAFT', 16).toUpperCase();
  if (requestedStatus !== 'DRAFT' && requestedStatus !== 'ACTIVE') {
    return { ok: false, status: 400, error_code: 'INVALID_INITIAL_STATUS', error: 'Trạng thái tạo mới chỉ chấp nhận DRAFT hoặc ACTIVE.' };
  }

  // Koda §3.1: Per-user rate limit (5 listings / hour)
  const rl = await checkPeerMarketRateLimit(db, actor.id, 'PEER_CREATE_LISTING');
  if (!rl.ok) {
    return { ok: false, status: rl.status, error_code: rl.error_code, error: rl.error, headers: rl.headers };
  }

  const listingId = genPeerId('plst');

  // Koda §3.2: Automated Scam Risk & BLOCKED shop screening
  const riskRejection = await screenPeerListingRisk({
    db,
    env,
    sellerId: pilot.seller.id,
    listingId,
    title,
    description,
    areaLabel,
  });
  if (riskRejection) return riskRejection;

  const nowIso = new Date().toISOString();
  const evtId = genPeerId('pevt');
  const eventType = requestedStatus === 'ACTIVE' ? 'LISTING_PUBLISHED' : 'LISTING_CREATED';

  await db.batch([
    db
      .prepare(
        `INSERT INTO peer_listings (
           id, seller_member_id, seller_id, title, description, condition_code,
           price_vnd, area_label, delivery_options_json, images_json,
           status, allow_reopen_after_release, active_trade_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`
      )
      .bind(
        listingId,
        actor.id,
        pilot.seller.id,
        title,
        description,
        condition,
        priceCheck.value,
        areaLabel,
        JSON.stringify(deliveryCheck.options),
        JSON.stringify(imagesCheck.images),
        requestedStatus,
        nowIso,
        nowIso
      ),
    db
      .prepare(
        `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
         VALUES (?, ?, NULL, NULL, ?, 'SELLER', ?, ?, ?)`
      )
      .bind(evtId, listingId, actor.id, eventType, JSON.stringify({ price_vnd: priceCheck.value, status: requestedStatus }), nowIso),
  ]);

  const detail = await getPeerListingDetail(db, listingId, actor.id);
  return { ok: true, status: 201, data: detail.data };
}

export async function updatePeerListing(
  db: D1Database,
  listingId: string,
  actor: PeerActorMember,
  body: any,
  env?: Record<string, any> | null
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  await expireStalePeerState(db, { listingId });

  const existing = await db.prepare('SELECT * FROM peer_listings WHERE id = ? LIMIT 1').bind(listingId).first<any>();
  if (!existing) {
    return { ok: false, status: 404, error_code: 'LISTING_NOT_FOUND', error: 'Không tìm thấy tin đăng.' };
  }
  if (String(existing.seller_member_id) !== String(actor.id)) {
    return { ok: false, status: 403, error_code: 'NOT_LISTING_OWNER', error: 'Bạn không phải chủ tin đăng này.' };
  }
  if (existing.status === 'SOLD') {
    return { ok: false, status: 409, error_code: 'LISTING_ALREADY_SOLD', error: 'Tin đã hoàn tất bán, không thể chỉnh sửa.' };
  }

  const nextStatusRaw = body?.status !== undefined ? sanitizeShortText(body.status, 16).toUpperCase() : existing.status;

  // If currently RESERVED, owner may only toggle allow_reopen_after_release (cannot mutate price/title/status directly)
  if (existing.status === 'RESERVED') {
    if (body?.allow_reopen_after_release !== undefined && Object.keys(body || {}).every((k) => k === 'allow_reopen_after_release')) {
      const allowVal = body.allow_reopen_after_release ? 1 : 0;
      await db
        .prepare('UPDATE peer_listings SET allow_reopen_after_release = ?, updated_at = ? WHERE id = ?')
        .bind(allowVal, new Date().toISOString(), listingId)
        .run();
      const detail = await getPeerListingDetail(db, listingId, actor.id);
      return { ok: true, status: 200, data: detail.data };
    }
    return {
      ok: false,
      status: 409,
      error_code: 'LISTING_LOCKED_BY_TRADE',
      error: 'Món đồ đang được giữ trong giao dịch, không thể chỉnh sửa nội dung hoặc ẩn trực tiếp.',
    };
  }

  if (!['DRAFT', 'ACTIVE', 'HIDDEN'].includes(nextStatusRaw)) {
    return {
      ok: false,
      status: 400,
      error_code: 'INVALID_STATUS_TRANSITION',
      error: 'Chỉ có thể chuyển trạng thái tin giữa DRAFT, ACTIVE và HIDDEN.',
    };
  }

  // Publishing to ACTIVE requires active pilot config & eligibility
  if (nextStatusRaw === 'ACTIVE' && existing.status !== 'ACTIVE') {
    const config = await getPeerMarketConfig(db);
    if (!config.enabled || !config.allow_create) {
      return {
        ok: false,
        status: 403,
        error_code: 'PEER_MARKET_CREATE_PAUSED',
        error: 'Chức năng đăng tin mới đang tạm tắt theo cấu hình thí điểm.',
      };
    }
    const pilot = await resolvePilotSellerForMember(db, actor.id, config);
    if (!pilot.eligible) {
      return {
        ok: false,
        status: 403,
        error_code: 'PEER_MARKET_PILOT_ONLY',
        error: 'Tài khoản không nằm trong danh sách thí điểm hiện hành.',
      };
    }
  }

  const title = body?.title !== undefined ? sanitizeShortText(body.title, 140) : existing.title;
  if (title.length < 4) {
    return { ok: false, status: 400, error_code: 'INVALID_TITLE', error: 'Tiêu đề cần từ 4 đến 140 ký tự.' };
  }
  const description = body?.description !== undefined ? sanitizeShortText(body.description, 2000) : existing.description;
  const condition = (
    body?.condition_code !== undefined ? sanitizeShortText(body.condition_code, 24).toUpperCase() : existing.condition_code
  ) as PeerConditionCode;
  if (!VALID_CONDITIONS.has(condition)) {
    return { ok: false, status: 400, error_code: 'INVALID_CONDITION', error: 'Tình trạng món đồ không hợp lệ.' };
  }

  let priceVnd = Number(existing.price_vnd);
  if (body?.price_vnd !== undefined) {
    const pCheck = validateStrictIntegerVnd(body.price_vnd, PEER_MIN_PRICE_VND, PEER_MAX_PRICE_VND);
    if (!pCheck.ok) return { ok: false, status: 400, error_code: pCheck.error_code, error: pCheck.error };
    priceVnd = pCheck.value;
  }

  const areaLabel = body?.area_label !== undefined ? sanitizeShortText(body.area_label, 80) : existing.area_label;
  if (areaLabel.length < 2) {
    return { ok: false, status: 400, error_code: 'INVALID_AREA', error: 'Khu vực công khai không hợp lệ.' };
  }

  let deliveryOptionsJson = existing.delivery_options_json;
  if (body?.delivery_options !== undefined) {
    const dCheck = validateDeliveryOptions(body.delivery_options);
    if (!dCheck.ok) return { ok: false, status: 400, error_code: dCheck.error_code, error: dCheck.error };
    deliveryOptionsJson = JSON.stringify(dCheck.options);
  }

  let imagesJson = existing.images_json;
  if (body?.images !== undefined) {
    const iCheck = validateSafePeerImages(body.images);
    if (!iCheck.ok) return { ok: false, status: 400, error_code: iCheck.error_code, error: iCheck.error };
    imagesJson = JSON.stringify(iCheck.images);
  }

  const allowReopen =
    body?.allow_reopen_after_release !== undefined
      ? body.allow_reopen_after_release
        ? 1
        : 0
      : nextStatusRaw === 'HIDDEN'
        ? 0
        : nextStatusRaw === 'ACTIVE'
          ? 1
          : Number(existing.allow_reopen_after_release ?? 1);

  // Koda §3.2: Re-screen whenever content changes or listing is being published/kept ACTIVE
  const textChanged =
    title !== String(existing.title || '') ||
    description !== String(existing.description || '') ||
    areaLabel !== String(existing.area_label || '');
  if (textChanged || nextStatusRaw === 'ACTIVE') {
    const riskRejection = await screenPeerListingRisk({
      db,
      env,
      sellerId: String(existing.seller_id),
      listingId,
      title,
      description,
      areaLabel,
    });
    if (riskRejection) return riskRejection;
  }

  // BL-28: Invalidate open PENDING offers atomically when material listing fields change or listing is hidden
  const materialListingChanged =
    title !== String(existing.title || '') ||
    description !== String(existing.description || '') ||
    condition !== String(existing.condition_code || '') ||
    priceVnd !== Number(existing.price_vnd) ||
    deliveryOptionsJson !== String(existing.delivery_options_json || '["MEETUP"]') ||
    imagesJson !== String(existing.images_json || '[]') ||
    nextStatusRaw === 'HIDDEN';

  const nowIso = new Date().toISOString();
  const eventType =
    nextStatusRaw === 'HIDDEN'
      ? 'LISTING_HIDDEN'
      : nextStatusRaw === 'ACTIVE' && existing.status !== 'ACTIVE'
        ? 'LISTING_PUBLISHED'
        : 'LISTING_UPDATED';

  const updateStmts: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE peer_listings
         SET title = ?, description = ?, condition_code = ?, price_vnd = ?,
             area_label = ?, delivery_options_json = ?, images_json = ?,
             status = ?, allow_reopen_after_release = ?, updated_at = ?
         WHERE id = ? AND status IN ('DRAFT', 'ACTIVE', 'HIDDEN')`
      )
      .bind(
        title,
        description,
        condition,
        priceVnd,
        areaLabel,
        deliveryOptionsJson,
        imagesJson,
        nextStatusRaw,
        allowReopen,
        nowIso,
        listingId
      ),
    db
      .prepare(
        `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
         VALUES (?, ?, NULL, NULL, ?, 'SELLER', ?, ?, ?)`
      )
      .bind(genPeerId('pevt'), listingId, actor.id, eventType, JSON.stringify({ status: nextStatusRaw, price_vnd: priceVnd }), nowIso),
  ];

  if (materialListingChanged) {
    updateStmts.push(
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, NULL, NULL, ?, 'SELLER', 'OFFERS_INVALIDATED_BY_LISTING_EDIT', ?, ?
           WHERE EXISTS (SELECT 1 FROM peer_offers WHERE listing_id = ? AND status = 'PENDING')`
        )
        .bind(
          genPeerId('pevt'),
          listingId,
          actor.id,
          JSON.stringify({ status: nextStatusRaw, price_vnd: priceVnd }),
          nowIso,
          listingId
        ),
      db
        .prepare("UPDATE peer_offers SET status = 'EXPIRED', updated_at = ? WHERE listing_id = ? AND status = 'PENDING'")
        .bind(nowIso, listingId)
    );
  }

  await db.batch(updateStmts);

  const detail = await getPeerListingDetail(db, listingId, actor.id);
  return { ok: true, status: 200, data: detail.data };
}

/**
 * Helper to post a verified PEER_OFFER_CARD into existing BUYER_SELLER conversation.
 * Non-fatal: if posting fails, offer/trade still exists in D1 and card can be resent idempotently.
 */
async function postPeerCardToConversation(
  db: D1Database,
  params: {
    conversationId: string;
    senderMemberId: string;
    senderRole: 'BUYER' | 'SELLER';
    senderDisplayName: string;
    clientMsgId: string;
    bodyText: string;
    cardPayload: {
      offer_id: string;
      listing_id: string;
      trade_id?: string | null;
      title: string;
      offered_price_vnd: number;
      platform_fee_vnd: 0;
      shipping_fee_vnd: number | null;
      shipping_payer: PeerShippingPayer;
      delivery_method: PeerDeliveryMethod;
      status: string;
    };
  }
): Promise<{ sent: boolean; message_id?: number; error?: string }> {
  try {
    const conv = await db
      .prepare('SELECT id, channel_type, status FROM chat_conversations WHERE id = ? LIMIT 1')
      .bind(params.conversationId)
      .first<any>();
    if (!conv || conv.status === 'BLOCKED') {
      return { sent: false, error: 'CONVERSATION_UNAVAILABLE' };
    }

    const existing = await db
      .prepare('SELECT id FROM chat_messages WHERE conversation_id = ? AND client_msg_id = ? LIMIT 1')
      .bind(params.conversationId, params.clientMsgId)
      .first<{ id: number }>();
    if (existing) {
      return { sent: true, message_id: Number(existing.id) };
    }

    const nowIso = new Date().toISOString();
    const metaJson = JSON.stringify({ peer_offer: params.cardPayload });
    const preview = params.bodyText.slice(0, 120);
    const unreadCol = params.senderRole === 'BUYER' ? 'seller_unread_count' : 'buyer_unread_count';

    const ins = await db
      .prepare(
        `INSERT INTO chat_messages (
           conversation_id, client_msg_id, sender_member_id, sender_role,
           sender_display_name, message_type, body, metadata_json,
           is_read_by_recipient, created_at
         ) VALUES (?, ?, ?, ?, ?, 'PEER_OFFER_CARD', ?, ?, 0, ?)`
      )
      .bind(
        params.conversationId,
        params.clientMsgId,
        params.senderMemberId,
        params.senderRole,
        params.senderDisplayName || 'User',
        params.bodyText.slice(0, 500),
        metaJson,
        nowIso
      )
      .run();

    const insertedId = Number(ins?.meta?.last_row_id || 0);
    await db
      .prepare(
        `UPDATE chat_conversations
         SET ${unreadCol} = ${unreadCol} + 1,
             last_message_id = CASE WHEN ? > last_message_id THEN ? ELSE last_message_id END,
             last_message_preview = ?,
             last_sender_role = ?,
             last_message_at = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(insertedId, insertedId, preview, params.senderRole, nowIso, nowIso, params.conversationId)
      .run()
      .catch(() => {});

    return { sent: true, message_id: insertedId };
  } catch (err: any) {
    return { sent: false, error: err?.message || 'CHAT_CARD_SEND_FAILED' };
  }
}

async function ensureBuyerSellerConversationForPeer(
  db: D1Database,
  buyerMemberId: string,
  sellerId: string,
  listingTitle: string
): Promise<{ ok: true; conversationId: string } | { ok: false; status: number; error_code: string; error: string }> {
  const participantKey = `bs:${buyerMemberId}:${sellerId}`;
  const existing = await db
    .prepare('SELECT id, status FROM chat_conversations WHERE participant_key = ? LIMIT 1')
    .bind(participantKey)
    .first<{ id: string; status: string }>();

  if (existing) {
    if (existing.status === 'BLOCKED') {
      return {
        ok: false,
        status: 403,
        error_code: 'CONVERSATION_BLOCKED',
        error: 'Cuộc hội thoại giữa hai tài khoản đang bị chặn.',
      };
    }
    return { ok: true, conversationId: existing.id };
  }

  const nowIso = new Date().toISOString();
  const convId = genPeerId('conv');
  const subject = `Mua bán trực tiếp: ${listingTitle}`.slice(0, 140);
  try {
    await db
      .prepare(
        `INSERT INTO chat_conversations (
           id, channel_type, buyer_member_id, seller_id, participant_key,
           subject, context_order_id, context_product_id,
           last_message_id, last_message_preview, last_sender_role, last_message_at,
           buyer_unread_count, seller_unread_count, admin_unread_count,
           status, created_at, updated_at
         ) VALUES (?, 'BUYER_SELLER', ?, ?, ?, ?, NULL, NULL, 0, '', '', ?, 0, 0, 0, 'OPEN', ?, ?)`
      )
      .bind(convId, buyerMemberId, sellerId, participantKey, subject, nowIso, nowIso, nowIso)
      .run();
    return { ok: true, conversationId: convId };
  } catch {
    const retry = await db
      .prepare('SELECT id, status FROM chat_conversations WHERE participant_key = ? LIMIT 1')
      .bind(participantKey)
      .first<{ id: string; status: string }>();
    if (retry && retry.status !== 'BLOCKED') {
      return { ok: true, conversationId: retry.id };
    }
    return { ok: false, status: 500, error_code: 'CONVERSATION_INIT_FAILED', error: 'Không thể khởi tạo hội thoại trả giá.' };
  }
}

export async function createPeerOffer(
  db: D1Database,
  listingId: string,
  actor: PeerActorMember,
  body: any
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  const config = await getPeerMarketConfig(db);
  if (!config.enabled || !config.allow_create) {
    return {
      ok: false,
      status: 403,
      error_code: 'PEER_MARKET_CREATE_PAUSED',
      error: 'Tạo đề nghị giá mới hiện đang tạm dừng theo cấu hình thí điểm.',
    };
  }

  await expireStalePeerState(db, { listingId });

  const listing = await db.prepare('SELECT * FROM peer_listings WHERE id = ? LIMIT 1').bind(listingId).first<any>();
  if (!listing) {
    return { ok: false, status: 404, error_code: 'LISTING_NOT_FOUND', error: 'Không tìm thấy tin đăng.' };
  }
  if (String(listing.seller_member_id) === String(actor.id)) {
    return { ok: false, status: 400, error_code: 'SELF_DEAL_FORBIDDEN', error: 'Chủ tin không thể tự trả giá cho món đồ của chính mình.' };
  }
  if (listing.status !== 'ACTIVE') {
    return {
      ok: false,
      status: 409,
      error_code: listing.status === 'RESERVED' ? 'LISTING_ALREADY_RESERVED' : 'LISTING_NOT_ACTIVE',
      error: listing.status === 'RESERVED' ? 'Món đồ này hiện đã có giao dịch giữ món.' : 'Tin đăng hiện không ở trạng thái đang mở bán.',
    };
  }

  const priceCheck = validateStrictIntegerVnd(body?.offered_price_vnd, PEER_MIN_PRICE_VND, PEER_MAX_PRICE_VND);
  if (!priceCheck.ok) {
    return { ok: false, status: 400, error_code: priceCheck.error_code, error: priceCheck.error };
  }

  const deliveryMethod = sanitizeShortText(body?.delivery_method || 'MEETUP', 24).toUpperCase() as PeerDeliveryMethod;
  if (!VALID_DELIVERY_METHODS.has(deliveryMethod)) {
    return { ok: false, status: 400, error_code: 'INVALID_DELIVERY_METHOD', error: 'Phương thức giao nhận không hợp lệ.' };
  }

  const shippingPayer = sanitizeShortText(
    body?.shipping_payer || (deliveryMethod === 'MEETUP' ? 'MEETUP' : 'BUYER'),
    24
  ).toUpperCase() as PeerShippingPayer;
  if (!VALID_SHIPPING_PAYERS.has(shippingPayer)) {
    return { ok: false, status: 400, error_code: 'INVALID_SHIPPING_PAYER', error: 'Bên chịu phí giao không hợp lệ.' };
  }

  const shipFeeCheck = validateNullableShippingFeeVnd(body?.shipping_fee_vnd, shippingPayer);
  if (!shipFeeCheck.ok) {
    return { ok: false, status: 400, error_code: shipFeeCheck.error_code, error: shipFeeCheck.error };
  }

  const holdHoursRaw = body?.hold_hours !== undefined ? Number(body.hold_hours) : config.default_hold_hours;
  if (!Number.isInteger(holdHoursRaw) || holdHoursRaw < PEER_MIN_HOLD_HOURS || holdHoursRaw > PEER_MAX_HOLD_HOURS) {
    return {
      ok: false,
      status: 400,
      error_code: 'INVALID_HOLD_HOURS',
      error: `Thời hạn giữ món phải từ ${PEER_MIN_HOLD_HOURS} đến ${PEER_MAX_HOLD_HOURS} giờ.`,
    };
  }

  const ttlHoursRaw = body?.ttl_hours !== undefined ? Number(body.ttl_hours) : config.default_offer_ttl_hours;
  if (!Number.isInteger(ttlHoursRaw) || ttlHoursRaw < PEER_MIN_OFFER_TTL_HOURS || ttlHoursRaw > PEER_MAX_OFFER_TTL_HOURS) {
    return {
      ok: false,
      status: 400,
      error_code: 'INVALID_OFFER_TTL',
      error: `Hạn đề nghị phải từ ${PEER_MIN_OFFER_TTL_HOURS} đến ${PEER_MAX_OFFER_TTL_HOURS} giờ.`,
    };
  }

  // Koda §3.1: Per-user rate limit (20 offers / hour)
  const offerRl = await checkPeerMarketRateLimit(db, actor.id, 'PEER_CREATE_OFFER');
  if (!offerRl.ok) {
    return {
      ok: false,
      status: offerRl.status,
      error_code: offerRl.error_code,
      error: offerRl.error,
      headers: offerRl.headers,
    };
  }

  // Verify or initialize BUYER_SELLER conversation tied strictly to this buyer + listing.seller_id
  let conversationId = sanitizeShortText(body?.conversation_id, 100);
  if (conversationId) {
    const conv = await db
      .prepare('SELECT id, channel_type, buyer_member_id, seller_id, status FROM chat_conversations WHERE id = ? LIMIT 1')
      .bind(conversationId)
      .first<any>();
    if (
      !conv ||
      conv.channel_type !== 'BUYER_SELLER' ||
      String(conv.buyer_member_id) !== String(actor.id) ||
      String(conv.seller_id) !== String(listing.seller_id)
    ) {
      return {
        ok: false,
        status: 403,
        error_code: 'INVALID_CONVERSATION_ACCESS',
        error: 'Hội thoại không khớp giữa người mua và chủ tin đăng.',
      };
    }
    if (conv.status === 'BLOCKED') {
      return { ok: false, status: 403, error_code: 'CONVERSATION_BLOCKED', error: 'Cuộc hội thoại này đã bị chặn.' };
    }
  } else {
    const convRes = await ensureBuyerSellerConversationForPeer(db, actor.id, String(listing.seller_id), String(listing.title));
    if (!convRes.ok) return convRes;
    conversationId = convRes.conversationId;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlHoursRaw * 3600 * 1000).toISOString();
  const note = sanitizeShortText(body?.note, 400) || null;
  const offerId = genPeerId('poff');

  await db.batch([
    db
      .prepare(
        `INSERT INTO peer_offers (
           id, listing_id, conversation_id, sender_member_id, recipient_member_id,
           parent_offer_id, offered_price_vnd, shipping_fee_vnd, shipping_payer,
           delivery_method, hold_hours, note, expires_at, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`
      )
      .bind(
        offerId,
        listingId,
        conversationId,
        actor.id,
        String(listing.seller_member_id),
        priceCheck.value,
        shipFeeCheck.value,
        shippingPayer,
        deliveryMethod,
        holdHoursRaw,
        note,
        expiresAt,
        nowIso,
        nowIso
      ),
    db
      .prepare(
        `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
         VALUES (?, ?, ?, NULL, ?, 'BUYER', 'OFFER_CREATED', ?, ?)`
      )
      .bind(
        genPeerId('pevt'),
        listingId,
        offerId,
        actor.id,
        JSON.stringify({
          offered_price_vnd: priceCheck.value,
          shipping_fee_vnd: shipFeeCheck.value,
          shipping_payer: shippingPayer,
          delivery_method: deliveryMethod,
          hold_hours: holdHoursRaw,
        }),
        nowIso
      ),
  ]);

  const cardSend = await postPeerCardToConversation(db, {
    conversationId,
    senderMemberId: actor.id,
    senderRole: 'BUYER',
    senderDisplayName: String(actor.display_name || actor.username || 'Người mua'),
    clientMsgId: `peer_offer_${offerId}`,
    bodyText: `Đề nghị giá ${priceCheck.value.toLocaleString('vi-VN')} ₫ cho "${listing.title}" (0 ₫ phí sàn)`,
    cardPayload: {
      offer_id: offerId,
      listing_id: listingId,
      trade_id: null,
      title: String(listing.title),
      offered_price_vnd: priceCheck.value,
      platform_fee_vnd: 0,
      shipping_fee_vnd: shipFeeCheck.value,
      shipping_payer: shippingPayer,
      delivery_method: deliveryMethod,
      status: 'PENDING',
    },
  });

  const savedOffer = await db
    .prepare(
      `SELECT o.*, COALESCE(ms.display_name, ms.username) AS sender_display_name,
              COALESCE(mr.display_name, mr.username) AS recipient_display_name
       FROM peer_offers o
       LEFT JOIN members ms ON ms.id = o.sender_member_id
       LEFT JOIN members mr ON mr.id = o.recipient_member_id
       WHERE o.id = ? LIMIT 1`
    )
    .bind(offerId)
    .first<any>();

  return {
    ok: true,
    status: 201,
    data: {
      offer: serializeOffer(savedOffer),
      chat_card_sent: cardSend.sent,
      chat_message_id: cardSend.message_id || null,
    },
  };
}

export async function actOnPeerOffer(
  db: D1Database,
  offerId: string,
  rawAction: string,
  actor: PeerActorMember,
  body: any = {}
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  const action = sanitizeShortText(rawAction, 24).toLowerCase();
  if (!['accept', 'reject', 'counter', 'withdraw'].includes(action)) {
    return {
      ok: false,
      status: 400,
      error_code: 'INVALID_OFFER_ACTION',
      error: 'Hành động đề nghị không hợp lệ (chỉ hỗ trợ accept, reject, counter, withdraw).',
    };
  }

  const offer = await db.prepare('SELECT * FROM peer_offers WHERE id = ? LIMIT 1').bind(offerId).first<any>();
  if (!offer) {
    return { ok: false, status: 404, error_code: 'OFFER_NOT_FOUND', error: 'Không tìm thấy đề nghị giá.' };
  }

  // Expire stale offers/holds using server time BEFORE evaluating any write action
  await expireStalePeerState(db, { listingId: String(offer.listing_id), offerId });

  const freshOffer = await db.prepare('SELECT * FROM peer_offers WHERE id = ? LIMIT 1').bind(offerId).first<any>();
  if (!freshOffer) {
    return { ok: false, status: 404, error_code: 'OFFER_NOT_FOUND', error: 'Không tìm thấy đề nghị giá.' };
  }

  const isSender = String(freshOffer.sender_member_id) === String(actor.id);
  const isRecipient = String(freshOffer.recipient_member_id) === String(actor.id);
  if (!isSender && !isRecipient) {
    return { ok: false, status: 403, error_code: 'NOT_OFFER_PARTICIPANT', error: 'Bạn không có quyền thao tác trên đề nghị này.' };
  }

  const listing = await db.prepare('SELECT * FROM peer_listings WHERE id = ? LIMIT 1').bind(freshOffer.listing_id).first<any>();
  if (!listing) {
    return { ok: false, status: 404, error_code: 'LISTING_NOT_FOUND', error: 'Tin đăng liên kết không tồn tại.' };
  }

  const actorRole: 'SELLER' | 'BUYER' = String(actor.id) === String(listing.seller_member_id) ? 'SELLER' : 'BUYER';
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // --- WITHDRAW (sender only) ---
  if (action === 'withdraw') {
    if (!isSender) {
      return { ok: false, status: 403, error_code: 'ONLY_SENDER_CAN_WITHDRAW', error: 'Chỉ người gửi đề nghị mới được rút lại.' };
    }
    if (freshOffer.status !== 'PENDING') {
      return { ok: false, status: 409, error_code: `OFFER_${freshOffer.status}`, error: 'Đề nghị không còn ở trạng thái chờ xử lý.' };
    }
    const res = await db.batch([
      db.prepare("UPDATE peer_offers SET status = 'WITHDRAWN', updated_at = ? WHERE id = ? AND status = 'PENDING'").bind(nowIso, offerId),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, ?, NULL, ?, ?, 'OFFER_WITHDRAWN', '{}', ?
           FROM peer_offers WHERE id = ? AND status = 'WITHDRAWN'`
        )
        .bind(genPeerId('pevt'), listing.id, offerId, actor.id, actorRole, nowIso, offerId),
    ]);
    if (Number((res[0] as any)?.meta?.changes || 0) === 0) {
      return { ok: false, status: 409, error_code: 'OFFER_STATE_CHANGED', error: 'Trạng thái đề nghị đã thay đổi.' };
    }
    const updated = await db.prepare('SELECT * FROM peer_offers WHERE id = ? LIMIT 1').bind(offerId).first<any>();
    return { ok: true, status: 200, data: { offer: serializeOffer(updated) } };
  }

  // --- REJECT (recipient only) ---
  if (action === 'reject') {
    if (!isRecipient) {
      return { ok: false, status: 403, error_code: 'ONLY_RECIPIENT_CAN_REJECT', error: 'Chỉ bên nhận đề nghị mới được từ chối.' };
    }
    if (freshOffer.status !== 'PENDING') {
      return { ok: false, status: 409, error_code: `OFFER_${freshOffer.status}`, error: 'Đề nghị không còn ở trạng thái chờ xử lý.' };
    }
    const res = await db.batch([
      db.prepare("UPDATE peer_offers SET status = 'REJECTED', updated_at = ? WHERE id = ? AND status = 'PENDING'").bind(nowIso, offerId),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, ?, NULL, ?, ?, 'OFFER_REJECTED', '{}', ?
           FROM peer_offers WHERE id = ? AND status = 'REJECTED'`
        )
        .bind(genPeerId('pevt'), listing.id, offerId, actor.id, actorRole, nowIso, offerId),
    ]);
    if (Number((res[0] as any)?.meta?.changes || 0) === 0) {
      return { ok: false, status: 409, error_code: 'OFFER_STATE_CHANGED', error: 'Trạng thái đề nghị đã thay đổi.' };
    }
    const updated = await db.prepare('SELECT * FROM peer_offers WHERE id = ? LIMIT 1').bind(offerId).first<any>();
    return { ok: true, status: 200, data: { offer: serializeOffer(updated) } };
  }

  // --- ACCEPT (recipient only, idempotent on same offer, atomic single-hold lock) ---
  if (action === 'accept') {
    if (!isRecipient) {
      return { ok: false, status: 403, error_code: 'ONLY_RECIPIENT_CAN_ACCEPT', error: 'Chỉ bên nhận đề nghị mới được chấp nhận chốt.' };
    }

    // Idempotency fast-path: if THIS exact offer was already accepted, return the existing trade (T04)
    const existingTradeForOffer = await db
      .prepare(
        `SELECT t.*, COALESCE(ms.display_name, ms.username) AS seller_display_name,
                COALESCE(mb.display_name, mb.username) AS buyer_display_name
         FROM peer_trades t
         LEFT JOIN members ms ON ms.id = t.seller_member_id
         LEFT JOIN members mb ON mb.id = t.buyer_member_id
         WHERE t.accepted_offer_id = ? LIMIT 1`
      )
      .bind(offerId)
      .first<any>();
    if (existingTradeForOffer) {
      return {
        ok: true,
        status: 200,
        data: {
          idempotent: true,
          offer: serializeOffer(freshOffer),
          trade: serializeTrade(existingTradeForOffer, true),
        },
      };
    }

    const config = await getPeerMarketConfig(db);
    if (!config.enabled || !config.allow_create) {
      return {
        ok: false,
        status: 403,
        error_code: 'PEER_MARKET_CREATE_PAUSED',
        error: 'Mở giao dịch mới đang tạm tắt theo cấu hình thí điểm.',
      };
    }

    if (freshOffer.status === 'EXPIRED' || freshOffer.expires_at <= nowIso) {
      return { ok: false, status: 409, error_code: 'OFFER_EXPIRED', error: 'Đề nghị giá đã hết hạn, không thể chấp nhận.' };
    }
    if (freshOffer.status !== 'PENDING') {
      return {
        ok: false,
        status: 409,
        error_code: `OFFER_${freshOffer.status}`,
        error: 'Đề nghị không còn hiệu lực (đã bị từ chối, rút lại hoặc trả giá lại).',
      };
    }
    if (listing.status !== 'ACTIVE') {
      return {
        ok: false,
        status: 409,
        error_code: listing.status === 'RESERVED' ? 'LISTING_ALREADY_RESERVED' : 'LISTING_NOT_ACTIVE',
        error: listing.status === 'RESERVED' ? 'Món đồ đã được giữ cho giao dịch khác.' : 'Tin đăng không còn ở trạng thái đang mở bán.',
      };
    }

    // Verify conversation participants match listing seller and buyer
    const buyerMemberId =
      String(freshOffer.sender_member_id) === String(listing.seller_member_id)
        ? String(freshOffer.recipient_member_id)
        : String(freshOffer.sender_member_id);
    if (buyerMemberId === String(listing.seller_member_id)) {
      return { ok: false, status: 400, error_code: 'SELF_DEAL_FORBIDDEN', error: 'Không thể tự chốt giao dịch với chính mình.' };
    }

    const conv = await db
      .prepare('SELECT id, buyer_member_id, seller_id, status FROM chat_conversations WHERE id = ? LIMIT 1')
      .bind(freshOffer.conversation_id)
      .first<any>();
    if (
      !conv ||
      String(conv.buyer_member_id) !== buyerMemberId ||
      String(conv.seller_id) !== String(listing.seller_id)
    ) {
      return { ok: false, status: 403, error_code: 'INVALID_CONVERSATION_ACCESS', error: 'Hội thoại không khớp thành viên giao dịch.' };
    }

    const tradeId = genPeerId('ptrd');
    const tradeCode = genTradeCode();
    const holdHours = Math.max(PEER_MIN_HOLD_HOURS, Math.min(PEER_MAX_HOLD_HOURS, Number(freshOffer.hold_hours) || 24));
    const holdExpiresAt = new Date(nowMs + holdHours * 3600 * 1000).toISOString();
    const images = parseJsonStringArray(listing.images_json, 6);
    const firstImage = images[0] || null;
    const meetingDetailsPrivate = sanitizeShortText(body?.meeting_details_private, 500) || null;
    const evtId = genPeerId('pevt');

    // 4-statement atomic D1 batch:
    //  1) Claim listing ACTIVE -> RESERVED with unique active_trade_id = tradeId (only 1 concurrent caller can win!)
    //  2) Winner-only INSERT peer_trades (also protected by partial UNIQUE index on listing_id & UNIQUE(accepted_offer_id))
    //  3) Winner-only UPDATE peer_offers PENDING -> ACCEPTED
    //  4) Winner-only INSERT peer_trade_events TRADE_RESERVED
    try {
      const batchRes = await db.batch([
        db
          .prepare(
            `UPDATE peer_listings
             SET status = 'RESERVED', active_trade_id = ?, updated_at = ?
             WHERE id = ?
               AND status = 'ACTIVE'
               AND EXISTS (
                 SELECT 1 FROM peer_offers o
                 WHERE o.id = ? AND o.listing_id = peer_listings.id
                   AND o.status = 'PENDING' AND o.expires_at > ?
               )`
          )
          .bind(tradeId, nowIso, listing.id, offerId, nowIso),
        db
          .prepare(
            `INSERT INTO peer_trades (
               id, trade_code, listing_id, accepted_offer_id,
               seller_member_id, seller_id, buyer_member_id, conversation_id,
               item_title_snapshot, item_condition_snapshot, item_area_snapshot, item_image_snapshot,
               item_price_vnd, platform_fee_vnd, shipping_fee_vnd, shipping_payer,
               delivery_method, meeting_details_private, hold_hours, hold_expires_at,
               locked_at, status, created_at, updated_at
             )
             SELECT ?, ?, l.id, o.id,
                    l.seller_member_id, l.seller_id, ?, o.conversation_id,
                    l.title, l.condition_code, l.area_label, ?,
                    o.offered_price_vnd, 0, o.shipping_fee_vnd, o.shipping_payer,
                    o.delivery_method, ?, ?, ?,
                    ?, 'RESERVED', ?, ?
             FROM peer_listings l
             JOIN peer_offers o ON o.id = ? AND o.listing_id = l.id
             WHERE l.id = ? AND l.status = 'RESERVED' AND l.active_trade_id = ?`
          )
          .bind(
            tradeId,
            tradeCode,
            buyerMemberId,
            firstImage,
            meetingDetailsPrivate,
            holdHours,
            holdExpiresAt,
            nowIso,
            nowIso,
            nowIso,
            offerId,
            listing.id,
            tradeId
          ),
        db
          .prepare(
            `UPDATE peer_offers
             SET status = 'ACCEPTED', updated_at = ?
             WHERE id = ?
               AND EXISTS (SELECT 1 FROM peer_trades t WHERE t.id = ? AND t.accepted_offer_id = peer_offers.id)`
          )
          .bind(nowIso, offerId, tradeId),
        db
          .prepare(
            `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
             SELECT ?, t.listing_id, t.accepted_offer_id, t.id, ?, ?, 'TRADE_RESERVED', ?, ?
             FROM peer_trades t WHERE t.id = ?`
          )
          .bind(
            evtId,
            actor.id,
            actorRole,
            JSON.stringify({
              trade_code: tradeCode,
              item_price_vnd: Number(freshOffer.offered_price_vnd),
              platform_fee_vnd: 0,
              hold_expires_at: holdExpiresAt,
            }),
            nowIso,
            tradeId
          ),
      ]);

      const claimChanges = Number((batchRes[0] as any)?.meta?.changes || 0);
      const insertChanges = Number((batchRes[1] as any)?.meta?.changes || 0);

      if (claimChanges === 0 || insertChanges === 0) {
        // Re-check idempotency in case the exact same offer won in a parallel request
        const retrySame = await db
          .prepare(
            `SELECT t.*, COALESCE(ms.display_name, ms.username) AS seller_display_name,
                    COALESCE(mb.display_name, mb.username) AS buyer_display_name
             FROM peer_trades t
             LEFT JOIN members ms ON ms.id = t.seller_member_id
             LEFT JOIN members mb ON mb.id = t.buyer_member_id
             WHERE t.accepted_offer_id = ? LIMIT 1`
          )
          .bind(offerId)
          .first<any>();
        if (retrySame) {
          return {
            ok: true,
            status: 200,
            data: { idempotent: true, offer: serializeOffer({ ...freshOffer, status: 'ACCEPTED' }), trade: serializeTrade(retrySame, true) },
          };
        }
        return {
          ok: false,
          status: 409,
          error_code: 'LISTING_ALREADY_RESERVED',
          error: 'Món đồ vừa được giữ cho một giao dịch khác hoặc đề nghị không còn hiệu lực.',
        };
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('UNIQUE') || msg.includes('constraint')) {
        const retrySame = await db
          .prepare(
            `SELECT t.*, COALESCE(ms.display_name, ms.username) AS seller_display_name,
                    COALESCE(mb.display_name, mb.username) AS buyer_display_name
             FROM peer_trades t
             LEFT JOIN members ms ON ms.id = t.seller_member_id
             LEFT JOIN members mb ON mb.id = t.buyer_member_id
             WHERE t.accepted_offer_id = ? LIMIT 1`
          )
          .bind(offerId)
          .first<any>();
        if (retrySame) {
          return {
            ok: true,
            status: 200,
            data: { idempotent: true, offer: serializeOffer({ ...freshOffer, status: 'ACCEPTED' }), trade: serializeTrade(retrySame, true) },
          };
        }
        return {
          ok: false,
          status: 409,
          error_code: 'LISTING_ALREADY_RESERVED',
          error: 'Món đồ đã có giao dịch đang giữ món hoặc tranh chấp.',
        };
      }
      throw err;
    }

    const createdTrade = await db
      .prepare(
        `SELECT t.*, COALESCE(ms.display_name, ms.username) AS seller_display_name,
                COALESCE(mb.display_name, mb.username) AS buyer_display_name
         FROM peer_trades t
         LEFT JOIN members ms ON ms.id = t.seller_member_id
         LEFT JOIN members mb ON mb.id = t.buyer_member_id
         WHERE t.id = ? LIMIT 1`
      )
      .bind(tradeId)
      .first<any>();

    // Non-fatal chat card dispatch with deterministic client_msg_id so retries never duplicate
    const cardSend = await postPeerCardToConversation(db, {
      conversationId: String(freshOffer.conversation_id),
      senderMemberId: actor.id,
      senderRole: actorRole,
      senderDisplayName: String(actor.display_name || actor.username || (actorRole === 'SELLER' ? 'Người bán' : 'Người mua')),
      clientMsgId: `peer_trade_${tradeId}`,
      bodyText: `Đã chốt giao dịch ${tradeCode}: "${listing.title}" — ${Number(freshOffer.offered_price_vnd).toLocaleString('vi-VN')} ₫ (0 ₫ phí sàn)`,
      cardPayload: {
        offer_id: offerId,
        listing_id: String(listing.id),
        trade_id: tradeId,
        title: String(listing.title),
        offered_price_vnd: Number(freshOffer.offered_price_vnd),
        platform_fee_vnd: 0,
        shipping_fee_vnd: freshOffer.shipping_fee_vnd === null ? null : Number(freshOffer.shipping_fee_vnd),
        shipping_payer: String(freshOffer.shipping_payer || 'MEETUP') as PeerShippingPayer,
        delivery_method: String(freshOffer.delivery_method || 'MEETUP') as PeerDeliveryMethod,
        status: 'RESERVED',
      },
    });

    return {
      ok: true,
      status: 200,
      data: {
        idempotent: false,
        offer: serializeOffer({ ...freshOffer, status: 'ACCEPTED', updated_at: nowIso }),
        trade: serializeTrade(createdTrade, true),
        chat_card_sent: cardSend.sent,
        chat_message_id: cardSend.message_id || null,
      },
    };
  }

  // --- COUNTER (recipient only) ---
  if (!isRecipient) {
    return { ok: false, status: 403, error_code: 'ONLY_RECIPIENT_CAN_COUNTER', error: 'Chỉ bên nhận đề nghị mới được trả giá lại.' };
  }
  const config = await getPeerMarketConfig(db);
  if (!config.enabled || !config.allow_create) {
    return { ok: false, status: 403, error_code: 'PEER_MARKET_CREATE_PAUSED', error: 'Tạo đề nghị giá mới hiện đang tạm dừng.' };
  }
  if (freshOffer.status === 'EXPIRED' || freshOffer.expires_at <= nowIso) {
    return { ok: false, status: 409, error_code: 'OFFER_EXPIRED', error: 'Đề nghị cũ đã hết hạn.' };
  }
  if (freshOffer.status !== 'PENDING') {
    return { ok: false, status: 409, error_code: `OFFER_${freshOffer.status}`, error: 'Đề nghị không còn hiệu lực để trả giá lại.' };
  }
  if (listing.status !== 'ACTIVE') {
    return { ok: false, status: 409, error_code: 'LISTING_NOT_ACTIVE', error: 'Tin đăng hiện không ở trạng thái đang mở bán.' };
  }

  const priceCheck = validateStrictIntegerVnd(body?.offered_price_vnd, PEER_MIN_PRICE_VND, PEER_MAX_PRICE_VND);
  if (!priceCheck.ok) return { ok: false, status: 400, error_code: priceCheck.error_code, error: priceCheck.error };

  const deliveryMethod = sanitizeShortText(body?.delivery_method || freshOffer.delivery_method, 24).toUpperCase() as PeerDeliveryMethod;
  if (!VALID_DELIVERY_METHODS.has(deliveryMethod)) {
    return { ok: false, status: 400, error_code: 'INVALID_DELIVERY_METHOD', error: 'Phương thức giao nhận không hợp lệ.' };
  }
  const shippingPayer = sanitizeShortText(body?.shipping_payer || freshOffer.shipping_payer, 24).toUpperCase() as PeerShippingPayer;
  if (!VALID_SHIPPING_PAYERS.has(shippingPayer)) {
    return { ok: false, status: 400, error_code: 'INVALID_SHIPPING_PAYER', error: 'Bên chịu phí giao không hợp lệ.' };
  }
  const shipFeeCheck = validateNullableShippingFeeVnd(
    body?.shipping_fee_vnd !== undefined ? body.shipping_fee_vnd : freshOffer.shipping_fee_vnd,
    shippingPayer
  );
  if (!shipFeeCheck.ok) return { ok: false, status: 400, error_code: shipFeeCheck.error_code, error: shipFeeCheck.error };

  const holdHours = body?.hold_hours !== undefined ? Number(body.hold_hours) : Number(freshOffer.hold_hours || config.default_hold_hours);
  if (!Number.isInteger(holdHours) || holdHours < PEER_MIN_HOLD_HOURS || holdHours > PEER_MAX_HOLD_HOURS) {
    return { ok: false, status: 400, error_code: 'INVALID_HOLD_HOURS', error: 'Thời hạn giữ món không hợp lệ.' };
  }
  const ttlHours = body?.ttl_hours !== undefined ? Number(body.ttl_hours) : config.default_offer_ttl_hours;
  if (!Number.isInteger(ttlHours) || ttlHours < PEER_MIN_OFFER_TTL_HOURS || ttlHours > PEER_MAX_OFFER_TTL_HOURS) {
    return { ok: false, status: 400, error_code: 'INVALID_OFFER_TTL', error: 'Hạn đề nghị không hợp lệ.' };
  }

  const newOfferId = genPeerId('poff');
  const newExpiresAt = new Date(nowMs + ttlHours * 3600 * 1000).toISOString();
  const note = sanitizeShortText(body?.note, 400) || null;
  const newRecipientId = String(freshOffer.sender_member_id);

  const counterBatch = await db.batch([
    db
      .prepare("UPDATE peer_offers SET status = 'COUNTERED', updated_at = ? WHERE id = ? AND status = 'PENDING'")
      .bind(nowIso, offerId),
    db
      .prepare(
        `INSERT INTO peer_offers (
           id, listing_id, conversation_id, sender_member_id, recipient_member_id,
           parent_offer_id, offered_price_vnd, shipping_fee_vnd, shipping_payer,
           delivery_method, hold_hours, note, expires_at, status, created_at, updated_at
         )
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?
         FROM peer_offers WHERE id = ? AND status = 'COUNTERED'`
      )
      .bind(
        newOfferId,
        listing.id,
        freshOffer.conversation_id,
        actor.id,
        newRecipientId,
        offerId,
        priceCheck.value,
        shipFeeCheck.value,
        shippingPayer,
        deliveryMethod,
        holdHours,
        note,
        newExpiresAt,
        nowIso,
        nowIso,
        offerId
      ),
    db
      .prepare(
        `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
         SELECT ?, ?, ?, NULL, ?, ?, 'OFFER_COUNTERED', ?, ?
         FROM peer_offers WHERE id = ? AND status = 'COUNTERED'`
      )
      .bind(
        genPeerId('pevt'),
        listing.id,
        newOfferId,
        actor.id,
        actorRole,
        JSON.stringify({ parent_offer_id: offerId, offered_price_vnd: priceCheck.value }),
        nowIso,
        offerId
      ),
  ]);

  if (Number((counterBatch[0] as any)?.meta?.changes || 0) === 0) {
    return { ok: false, status: 409, error_code: 'OFFER_STATE_CHANGED', error: 'Đề nghị cũ không còn ở trạng thái chờ.' };
  }

  const cardSend = await postPeerCardToConversation(db, {
    conversationId: String(freshOffer.conversation_id),
    senderMemberId: actor.id,
    senderRole: actorRole,
    senderDisplayName: String(actor.display_name || actor.username || 'Thành viên'),
    clientMsgId: `peer_offer_${newOfferId}`,
    bodyText: `Đề nghị giá lại ${priceCheck.value.toLocaleString('vi-VN')} ₫ cho "${listing.title}" (0 ₫ phí sàn)`,
    cardPayload: {
      offer_id: newOfferId,
      listing_id: String(listing.id),
      trade_id: null,
      title: String(listing.title),
      offered_price_vnd: priceCheck.value,
      platform_fee_vnd: 0,
      shipping_fee_vnd: shipFeeCheck.value,
      shipping_payer: shippingPayer,
      delivery_method: deliveryMethod,
      status: 'PENDING',
    },
  });

  const savedNewOffer = await db.prepare('SELECT * FROM peer_offers WHERE id = ? LIMIT 1').bind(newOfferId).first<any>();
  return {
    ok: true,
    status: 201,
    data: {
      previous_offer_id: offerId,
      offer: serializeOffer(savedNewOffer),
      chat_card_sent: cardSend.sent,
      chat_message_id: cardSend.message_id || null,
    },
  };
}

export async function listMyPeerTrades(
  db: D1Database,
  memberId: string,
  opts: { role?: string; status?: string } = {}
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  // Zero global D1 write sweep on GET /trades (Anti P2).

  const where: string[] = [];
  const binds: any[] = [];
  const role = sanitizeShortText(opts.role, 16).toLowerCase();
  if (role === 'buyer') {
    where.push('t.buyer_member_id = ?');
    binds.push(memberId);
  } else if (role === 'seller') {
    where.push('t.seller_member_id = ?');
    binds.push(memberId);
  } else {
    where.push('(t.buyer_member_id = ? OR t.seller_member_id = ?)');
    binds.push(memberId, memberId);
  }

  const status = sanitizeShortText(opts.status, 20).toUpperCase();
  if (['RESERVED', 'COMPLETED', 'CANCELED', 'EXPIRED', 'DISPUTED'].includes(status)) {
    where.push('t.status = ?');
    binds.push(status);
  }

  const rows = await db
    .prepare(
      `SELECT t.*, COALESCE(ms.display_name, ms.username) AS seller_display_name,
              COALESCE(mb.display_name, mb.username) AS buyer_display_name
       FROM peer_trades t
       LEFT JOIN members ms ON ms.id = t.seller_member_id
       LEFT JOIN members mb ON mb.id = t.buyer_member_id
       WHERE ${where.join(' AND ')}
       ORDER BY t.updated_at DESC, t.id DESC
       LIMIT 100`
    )
    .bind(...binds)
    .all<any>();

  const trades = (rows?.results || []).map((r) => ({
    ...serializeTrade(r, true),
    my_role: String(r.seller_member_id) === String(memberId) ? 'SELLER' : 'BUYER',
  }));

  return { ok: true, status: 200, data: { trades } };
}

export async function getPeerTradeDetail(
  db: D1Database,
  tradeId: string,
  viewerMemberId: string,
  isAdmin = false
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);

  let row = await db
    .prepare(
      `SELECT t.*, COALESCE(ms.display_name, ms.username) AS seller_display_name,
              COALESCE(mb.display_name, mb.username) AS buyer_display_name
       FROM peer_trades t
       LEFT JOIN members ms ON ms.id = t.seller_member_id
       LEFT JOIN members mb ON mb.id = t.buyer_member_id
       WHERE t.id = ? OR t.trade_code = ?
       LIMIT 1`
    )
    .bind(tradeId, tradeId)
    .first<any>();

  if (!row) {
    return { ok: false, status: 404, error_code: 'TRADE_NOT_FOUND', error: 'Không tìm thấy giao dịch.' };
  }

  const isSeller = String(row.seller_member_id) === String(viewerMemberId);
  const isBuyer = String(row.buyer_member_id) === String(viewerMemberId);
  if (!isSeller && !isBuyer && !isAdmin) {
    return { ok: false, status: 403, error_code: 'NOT_TRADE_PARTICIPANT', error: 'Bạn không có quyền xem giao dịch này.' };
  }

  // Targeted single-trade expiration ONLY for authorized participant/admin when deadline has actually passed
  const nowIso = new Date().toISOString();
  if (
    row.status === 'RESERVED' &&
    typeof row.hold_expires_at === 'string' &&
    row.hold_expires_at <= nowIso &&
    !row.seller_confirmed_delivered_at &&
    !row.buyer_confirmed_received_at
  ) {
    await expireStalePeerState(db, { tradeId: String(row.id), nowIso });
    const refreshed = await db
      .prepare(
        `SELECT t.*, COALESCE(ms.display_name, ms.username) AS seller_display_name,
                COALESCE(mb.display_name, mb.username) AS buyer_display_name
         FROM peer_trades t
         LEFT JOIN members ms ON ms.id = t.seller_member_id
         LEFT JOIN members mb ON mb.id = t.buyer_member_id
         WHERE t.id = ?
         LIMIT 1`
      )
      .bind(row.id)
      .first<any>();
    if (refreshed) row = refreshed;
  }

  const [eventsRes, reportsRes] = await Promise.all([
    db
      .prepare('SELECT id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at FROM peer_trade_events WHERE trade_id = ? ORDER BY created_at ASC')
      .bind(row.id)
      .all<any>(),
    db
      .prepare(
        `SELECT id, reporter_member_id, reporter_role, listing_id, offer_id, trade_id, event_id,
                reason_code, reason_detail, status, admin_resolution, resolved_by, resolved_by_name, resolved_at, created_at, updated_at
         FROM peer_trade_reports
         WHERE trade_id = ?
         ORDER BY created_at DESC`
      )
      .bind(row.id)
      .all<any>(),
  ]);

  return {
    ok: true,
    status: 200,
    data: {
      trade: {
        ...serializeTrade(row, true),
        my_role: isSeller ? 'SELLER' : isBuyer ? 'BUYER' : 'ADMIN',
      },
      events: (eventsRes?.results || []).map((e) => ({
        ...e,
        details: (() => {
          try {
            return JSON.parse(e.details_json || '{}');
          } catch {
            return {};
          }
        })(),
      })),
      reports: reportsRes?.results || [],
    },
  };
}

/**
 * Authoritative D1 read for PEER_OFFER_CARD rendered in chat (T08).
 */
export async function getPeerOfferCardStatus(
  db: D1Database,
  offerId: string,
  viewerMemberId: string,
  isAdmin = false
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  const offer = await db.prepare('SELECT * FROM peer_offers WHERE id = ? LIMIT 1').bind(offerId).first<any>();
  if (!offer) {
    return { ok: false, status: 404, error_code: 'OFFER_NOT_FOUND', error: 'Không tìm thấy đề nghị giá.' };
  }

  const isParticipant =
    String(offer.sender_member_id) === String(viewerMemberId) ||
    String(offer.recipient_member_id) === String(viewerMemberId);
  if (!isParticipant && !isAdmin) {
    return { ok: false, status: 403, error_code: 'NOT_OFFER_PARTICIPANT', error: 'Bạn không có quyền xem đề nghị này.' };
  }

  const nowIso = new Date().toISOString();
  if (offer.status === 'PENDING' && typeof offer.expires_at === 'string' && offer.expires_at <= nowIso) {
    await expireStalePeerState(db, { listingId: String(offer.listing_id), offerId, nowIso });
  }

  const [freshOffer, listing, trade] = await Promise.all([
    db.prepare('SELECT * FROM peer_offers WHERE id = ? LIMIT 1').bind(offerId).first<any>(),
    db.prepare('SELECT id, title, status, price_vnd, area_label, condition_code, images_json, seller_member_id FROM peer_listings WHERE id = ? LIMIT 1').bind(offer.listing_id).first<any>(),
    db.prepare('SELECT id, trade_code, status, hold_expires_at, seller_confirmed_delivered_at, buyer_confirmed_received_at FROM peer_trades WHERE accepted_offer_id = ? LIMIT 1').bind(offerId).first<any>(),
  ]);

  return {
    ok: true,
    status: 200,
    data: {
      offer: serializeOffer(freshOffer),
      listing: listing
        ? {
            id: String(listing.id),
            title: String(listing.title),
            status: String(listing.status),
            price_vnd: Number(listing.price_vnd),
            area_label: String(listing.area_label || ''),
            condition_code: String(listing.condition_code || 'GOOD'),
            image: parseJsonStringArray(listing.images_json, 1)[0] || null,
            seller_member_id: String(listing.seller_member_id),
          }
        : null,
      trade: trade
        ? {
            id: String(trade.id),
            trade_code: String(trade.trade_code),
            status: String(trade.status),
            hold_expires_at: String(trade.hold_expires_at),
            seller_confirmed_delivered_at: trade.seller_confirmed_delivered_at || null,
            buyer_confirmed_received_at: trade.buyer_confirmed_received_at || null,
          }
        : null,
    },
  };
}

export async function actOnPeerTrade(
  db: D1Database,
  tradeId: string,
  rawAction: string,
  actor: PeerActorMember,
  body: any = {}
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  const action = sanitizeShortText(rawAction, 32).toLowerCase();
  if (!['confirm_delivery', 'confirm_receipt', 'cancel', 'report', 'update_meeting', 'resend_card'].includes(action)) {
    return { ok: false, status: 400, error_code: 'INVALID_TRADE_ACTION', error: 'Hành động giao dịch không hợp lệ.' };
  }

  const preTrade = await db
    .prepare('SELECT id FROM peer_trades WHERE id = ? OR trade_code = ? LIMIT 1')
    .bind(tradeId, tradeId)
    .first<{ id: string }>();
  if (!preTrade) {
    return { ok: false, status: 404, error_code: 'TRADE_NOT_FOUND', error: 'Không tìm thấy giao dịch.' };
  }

  await expireStalePeerState(db, { tradeId: preTrade.id });

  const trade = await db
    .prepare('SELECT * FROM peer_trades WHERE id = ? LIMIT 1')
    .bind(preTrade.id)
    .first<any>();
  if (!trade) {
    return { ok: false, status: 404, error_code: 'TRADE_NOT_FOUND', error: 'Không tìm thấy giao dịch.' };
  }

  const isSeller = String(trade.seller_member_id) === String(actor.id);
  const isBuyer = String(trade.buyer_member_id) === String(actor.id);
  if (!isSeller && !isBuyer) {
    return { ok: false, status: 403, error_code: 'NOT_TRADE_PARTICIPANT', error: 'Bạn không thuộc giao dịch này.' };
  }
  const actorRole: 'SELLER' | 'BUYER' = isSeller ? 'SELLER' : 'BUYER';
  const nowIso = new Date().toISOString();

  // --- RESEND CHAT CARD (idempotent, never creates a second trade — T04/T08) ---
  if (action === 'resend_card') {
    const cardSend = await postPeerCardToConversation(db, {
      conversationId: String(trade.conversation_id),
      senderMemberId: actor.id,
      senderRole: actorRole,
      senderDisplayName: String(actor.display_name || actor.username || 'Thành viên'),
      clientMsgId: `peer_trade_${trade.id}`,
      bodyText: `Giao dịch ${trade.trade_code}: "${trade.item_title_snapshot}" — ${Number(trade.item_price_vnd).toLocaleString('vi-VN')} ₫ (0 ₫ phí sàn)`,
      cardPayload: {
        offer_id: String(trade.accepted_offer_id),
        listing_id: String(trade.listing_id),
        trade_id: String(trade.id),
        title: String(trade.item_title_snapshot),
        offered_price_vnd: Number(trade.item_price_vnd),
        platform_fee_vnd: 0,
        shipping_fee_vnd: trade.shipping_fee_vnd === null ? null : Number(trade.shipping_fee_vnd),
        shipping_payer: String(trade.shipping_payer || 'MEETUP') as PeerShippingPayer,
        delivery_method: String(trade.delivery_method || 'MEETUP') as PeerDeliveryMethod,
        status: String(trade.status),
      },
    });
    const detail = await getPeerTradeDetail(db, trade.id, actor.id);
    return { ok: true, status: 200, data: { ...detail.data, chat_card_sent: cardSend.sent, chat_message_id: cardSend.message_id || null } };
  }

  // --- UPDATE PRIVATE MEETING / DELIVERY DETAILS (only RESERVED & non-expired) ---
  if (action === 'update_meeting') {
    if (trade.status !== 'RESERVED') {
      return { ok: false, status: 409, error_code: 'TRADE_NOT_RESERVED', error: 'Chỉ có thể cập nhật chi tiết hẹn giao khi giao dịch đang giữ món.' };
    }
    if (!trade.seller_confirmed_delivered_at && !trade.buyer_confirmed_received_at && String(trade.hold_expires_at || '') <= nowIso) {
      return { ok: false, status: 409, error_code: 'TRADE_EXPIRED', error: 'Thời gian giữ món của giao dịch đã hết hạn.' };
    }
    const detailsPrivate = sanitizeShortText(body?.meeting_details_private, 500);
    if (!detailsPrivate) {
      return { ok: false, status: 400, error_code: 'EMPTY_MEETING_DETAILS', error: 'Vui lòng nhập thông tin hẹn giao nhận.' };
    }
    const updRes = await db.batch([
      db
        .prepare(
          `UPDATE peer_trades
           SET meeting_details_private = ?, updated_at = ?
           WHERE id = ? AND status = 'RESERVED'
             AND (seller_confirmed_delivered_at IS NOT NULL OR buyer_confirmed_received_at IS NOT NULL OR hold_expires_at > ?)`
        )
        .bind(detailsPrivate, nowIso, trade.id, nowIso),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, ?, ?, ?, ?, 'TRADE_MEETING_UPDATED', ?, ?
           FROM peer_trades WHERE id = ? AND status = 'RESERVED' AND updated_at = ?`
        )
        .bind(genPeerId('pevt'), trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, actorRole, JSON.stringify({ updated_by_role: actorRole }), nowIso, trade.id, nowIso),
    ]);
    if (Number((updRes[0] as any)?.meta?.changes || 0) === 0) {
      return { ok: false, status: 409, error_code: 'TRADE_EXPIRED', error: 'Giao dịch đã hết hạn hoặc thay đổi trạng thái.' };
    }
    return getPeerTradeDetail(db, trade.id, actor.id);
  }

  // --- CONFIRM DELIVERY (seller only) ---
  if (action === 'confirm_delivery') {
    if (!isSeller) {
      return { ok: false, status: 403, error_code: 'ONLY_SELLER_CONFIRMS_DELIVERY', error: 'Chỉ người bán mới được xác nhận đã giao hàng.' };
    }
    if (trade.status === 'COMPLETED') {
      return getPeerTradeDetail(db, trade.id, actor.id);
    }
    if (trade.status !== 'RESERVED') {
      return { ok: false, status: 409, error_code: `TRADE_${trade.status}`, error: 'Giao dịch không ở trạng thái giữ món để xác nhận giao.' };
    }
    if (trade.seller_confirmed_delivered_at) {
      return getPeerTradeDetail(db, trade.id, actor.id);
    }
    if (!trade.buyer_confirmed_received_at && String(trade.hold_expires_at || '') <= nowIso) {
      return { ok: false, status: 409, error_code: 'TRADE_EXPIRED', error: 'Thời gian giữ món của giao dịch đã hết hạn.' };
    }

    const willComplete = Boolean(trade.buyer_confirmed_received_at);
    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `UPDATE peer_trades
           SET seller_confirmed_delivered_at = COALESCE(seller_confirmed_delivered_at, ?),
               status = CASE WHEN buyer_confirmed_received_at IS NOT NULL THEN 'COMPLETED' ELSE status END,
               updated_at = ?
           WHERE id = ? AND status = 'RESERVED'
             AND (seller_confirmed_delivered_at IS NOT NULL OR buyer_confirmed_received_at IS NOT NULL OR hold_expires_at > ?)`
        )
        .bind(nowIso, nowIso, trade.id, nowIso),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, ?, ?, ?, 'SELLER', 'SELLER_CONFIRMED_DELIVERY', ?, ?
           FROM peer_trades WHERE id = ? AND seller_confirmed_delivered_at IS NOT NULL AND updated_at = ?`
        )
        .bind(genPeerId('pevt'), trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, JSON.stringify({ confirmation_source: 'PARTIES_SELF_REPORTED' }), nowIso, trade.id, nowIso),
      db
        .prepare(
          `UPDATE peer_listings
           SET status = 'SOLD', updated_at = ?
           WHERE id = ? AND active_trade_id = ?
             AND EXISTS (SELECT 1 FROM peer_trades t WHERE t.id = ? AND t.status = 'COMPLETED')`
        )
        .bind(nowIso, trade.listing_id, trade.id, trade.id),
    ];
    if (willComplete) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
             SELECT ?, ?, ?, ?, ?, 'SYSTEM', 'TRADE_COMPLETED', ?, ?
             FROM peer_trades WHERE id = ? AND status = 'COMPLETED'`
          )
          .bind(genPeerId('pevt'), trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, JSON.stringify({ platform_fee_vnd: 0 }), nowIso, trade.id)
      );
    }
    const batchRes = await db.batch(stmts);
    if (Number((batchRes[0] as any)?.meta?.changes || 0) === 0) {
      return { ok: false, status: 409, error_code: 'TRADE_EXPIRED', error: 'Giao dịch đã hết hạn giữ món hoặc thay đổi trạng thái.' };
    }
    return getPeerTradeDetail(db, trade.id, actor.id);
  }

  // --- CONFIRM RECEIPT (buyer only) ---
  if (action === 'confirm_receipt') {
    if (!isBuyer) {
      return { ok: false, status: 403, error_code: 'ONLY_BUYER_CONFIRMS_RECEIPT', error: 'Chỉ người mua mới được xác nhận đã nhận hàng.' };
    }
    if (trade.status === 'COMPLETED') {
      return getPeerTradeDetail(db, trade.id, actor.id);
    }
    if (trade.status !== 'RESERVED') {
      return { ok: false, status: 409, error_code: `TRADE_${trade.status}`, error: 'Giao dịch không ở trạng thái giữ món để xác nhận nhận.' };
    }
    if (trade.buyer_confirmed_received_at) {
      return getPeerTradeDetail(db, trade.id, actor.id);
    }
    if (!trade.seller_confirmed_delivered_at && String(trade.hold_expires_at || '') <= nowIso) {
      return { ok: false, status: 409, error_code: 'TRADE_EXPIRED', error: 'Thời gian giữ món của giao dịch đã hết hạn.' };
    }

    const willComplete = Boolean(trade.seller_confirmed_delivered_at);
    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `UPDATE peer_trades
           SET buyer_confirmed_received_at = COALESCE(buyer_confirmed_received_at, ?),
               status = CASE WHEN seller_confirmed_delivered_at IS NOT NULL THEN 'COMPLETED' ELSE status END,
               updated_at = ?
           WHERE id = ? AND status = 'RESERVED'
             AND (seller_confirmed_delivered_at IS NOT NULL OR buyer_confirmed_received_at IS NOT NULL OR hold_expires_at > ?)`
        )
        .bind(nowIso, nowIso, trade.id, nowIso),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, ?, ?, ?, 'BUYER', 'BUYER_CONFIRMED_RECEIPT', ?, ?
           FROM peer_trades WHERE id = ? AND buyer_confirmed_received_at IS NOT NULL AND updated_at = ?`
        )
        .bind(genPeerId('pevt'), trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, JSON.stringify({ confirmation_source: 'PARTIES_SELF_REPORTED' }), nowIso, trade.id, nowIso),
      db
        .prepare(
          `UPDATE peer_listings
           SET status = 'SOLD', updated_at = ?
           WHERE id = ? AND active_trade_id = ?
             AND EXISTS (SELECT 1 FROM peer_trades t WHERE t.id = ? AND t.status = 'COMPLETED')`
        )
        .bind(nowIso, trade.listing_id, trade.id, trade.id),
    ];
    if (willComplete) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
             SELECT ?, ?, ?, ?, ?, 'SYSTEM', 'TRADE_COMPLETED', ?, ?
             FROM peer_trades WHERE id = ? AND status = 'COMPLETED'`
          )
          .bind(genPeerId('pevt'), trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, JSON.stringify({ platform_fee_vnd: 0 }), nowIso, trade.id)
      );
    }
    const batchRes = await db.batch(stmts);
    if (Number((batchRes[0] as any)?.meta?.changes || 0) === 0) {
      return { ok: false, status: 409, error_code: 'TRADE_EXPIRED', error: 'Giao dịch đã hết hạn giữ món hoặc thay đổi trạng thái.' };
    }
    return getPeerTradeDetail(db, trade.id, actor.id);
  }

  // --- CANCEL (only BEFORE either party confirms delivery/receipt — T06) ---
  if (action === 'cancel') {
    if (trade.status !== 'RESERVED') {
      return { ok: false, status: 409, error_code: `TRADE_${trade.status}`, error: 'Giao dịch không ở trạng thái có thể hủy.' };
    }
    if (trade.seller_confirmed_delivered_at || trade.buyer_confirmed_received_at) {
      return {
        ok: false,
        status: 409,
        error_code: 'CANCEL_BLOCKED_AFTER_CONFIRMATION',
        error: 'Đã có xác nhận giao hoặc nhận từ một phía. Vui lòng dùng chức năng Báo sự cố để bảo vệ món đồ thay vì hủy trực tiếp.',
      };
    }

    const cancelReason = sanitizeShortText(body?.reason, 300) || 'Hai bên thỏa thuận hủy trước khi giao nhận';
    const cancelRes = await db.batch([
      db
        .prepare(
          `UPDATE peer_trades
           SET status = 'CANCELED', canceled_by_member_id = ?, cancel_reason = ?, updated_at = ?
           WHERE id = ? AND status = 'RESERVED'
             AND seller_confirmed_delivered_at IS NULL
             AND buyer_confirmed_received_at IS NULL`
        )
        .bind(actor.id, cancelReason, nowIso, trade.id),
      db
        .prepare(
          `UPDATE peer_listings
           SET status = CASE WHEN allow_reopen_after_release = 1 THEN 'ACTIVE' ELSE 'HIDDEN' END,
               active_trade_id = NULL,
               updated_at = ?
           WHERE id = ? AND active_trade_id = ?
             AND EXISTS (SELECT 1 FROM peer_trades t WHERE t.id = ? AND t.status = 'CANCELED')`
        )
        .bind(nowIso, trade.listing_id, trade.id, trade.id),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           SELECT ?, ?, ?, ?, ?, ?, 'TRADE_CANCELED', ?, ?
           FROM peer_trades WHERE id = ? AND status = 'CANCELED'`
        )
        .bind(genPeerId('pevt'), trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, actorRole, JSON.stringify({ reason: cancelReason }), nowIso, trade.id),
    ]);
    if (Number((cancelRes[0] as any)?.meta?.changes || 0) === 0) {
      return {
        ok: false,
        status: 409,
        error_code: 'CANCEL_BLOCKED_AFTER_CONFIRMATION',
        error: 'Không thể hủy vì trạng thái giao dịch vừa thay đổi hoặc đã có xác nhận từ một phía.',
      };
    }
    return getPeerTradeDetail(db, trade.id, actor.id);
  }

  // --- REPORT INCIDENT (keeps listing RESERVED if currently RESERVED -> trade moves to DISPUTED) ---
  const reasonCode = sanitizeShortText(body?.reason_code || 'OTHER', 32).toUpperCase() as PeerReportReasonCode;
  if (!VALID_REPORT_REASONS.has(reasonCode)) {
    return { ok: false, status: 400, error_code: 'INVALID_REPORT_REASON', error: 'Mã lý do báo sự cố không hợp lệ.' };
  }
  const reasonDetail = sanitizeShortText(body?.reason_detail || body?.reason, 1000);
  if (reasonDetail.length < 5) {
    return { ok: false, status: 400, error_code: 'REPORT_DETAIL_TOO_SHORT', error: 'Vui lòng mô tả sự cố tối thiểu 5 ký tự.' };
  }
  const eventIdRef = sanitizeShortText(body?.event_id, 80) || null;
  const reportId = genPeerId('prep');
  const reportEvtId = genPeerId('pevt');

  const reportStmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO peer_trade_reports (
           id, reporter_member_id, reporter_role, listing_id, offer_id, trade_id, event_id,
           reason_code, reason_detail, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?)`
      )
      .bind(
        reportId,
        actor.id,
        actorRole,
        trade.listing_id,
        trade.accepted_offer_id,
        trade.id,
        eventIdRef,
        reasonCode,
        reasonDetail,
        nowIso,
        nowIso
      ),
    db
      .prepare(
        `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'REPORT_CREATED', ?, ?)`
      )
      .bind(reportEvtId, trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, actorRole, JSON.stringify({ report_id: reportId, reason_code: reasonCode }), nowIso),
  ];

  // If trade is RESERVED, transition trade -> DISPUTED while keeping peer_listings.status = 'RESERVED' (never auto-reopen!)
  if (trade.status === 'RESERVED') {
    reportStmts.push(
      db
        .prepare("UPDATE peer_trades SET status = 'DISPUTED', updated_at = ? WHERE id = ? AND status = 'RESERVED'")
        .bind(nowIso, trade.id),
      db
        .prepare(
          `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'TRADE_DISPUTED', ?, ?)`
        )
        .bind(genPeerId('pevt'), trade.listing_id, trade.accepted_offer_id, trade.id, actor.id, actorRole, JSON.stringify({ report_id: reportId }), nowIso)
    );
  }

  await db.batch(reportStmts);
  const detail = await getPeerTradeDetail(db, trade.id, actor.id);
  return {
    ok: true,
    status: 201,
    data: {
      report_id: reportId,
      ...detail.data,
    },
  };
}

export async function listAdminPeerReports(
  db: D1Database,
  opts: { status?: string; limit?: number } = {}
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  const limit = Math.max(1, Math.min(100, Math.floor(Number(opts.limit) || 50)));
  const status = sanitizeShortText(opts.status, 32).toUpperCase();
  const whereSql = status && status !== 'ALL' ? 'WHERE r.status = ?' : '';
  const binds: any[] = status && status !== 'ALL' ? [status, limit] : [limit];

  const rows = await db
    .prepare(
      `SELECT r.*, t.trade_code, t.item_title_snapshot, t.item_price_vnd, t.status AS trade_status,
              t.seller_confirmed_delivered_at, t.buyer_confirmed_received_at,
              COALESCE(mr.display_name, mr.username) AS reporter_display_name
       FROM peer_trade_reports r
       LEFT JOIN peer_trades t ON t.id = r.trade_id
       LEFT JOIN members mr ON mr.id = r.reporter_member_id
       ${whereSql}
       ORDER BY CASE WHEN r.status = 'OPEN' THEN 0 WHEN r.status = 'IN_REVIEW' THEN 1 ELSE 2 END, r.created_at DESC
       LIMIT ?`
    )
    .bind(...binds)
    .all<any>();

  return { ok: true, status: 200, data: { reports: rows?.results || [] } };
}

export async function resolveAdminPeerReport(
  db: D1Database,
  reportId: string,
  admin: { id: string; name: string },
  body: any
): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  const report = await db.prepare('SELECT * FROM peer_trade_reports WHERE id = ? LIMIT 1').bind(reportId).first<any>();
  if (!report) {
    return { ok: false, status: 404, error_code: 'REPORT_NOT_FOUND', error: 'Không tìm thấy báo cáo sự cố.' };
  }
  if (report.status !== 'OPEN' && report.status !== 'IN_REVIEW') {
    return {
      ok: false,
      status: 409,
      error_code: 'REPORT_ALREADY_RESOLVED',
      error: 'Báo cáo sự cố này đã được xử lý trước đó.',
    };
  }

  const nextStatus = sanitizeShortText(body?.status || 'RESOLVED_CLOSED', 32).toUpperCase() as PeerReportStatus;
  if (!VALID_ADMIN_RESOLUTIONS.has(nextStatus)) {
    return { ok: false, status: 400, error_code: 'INVALID_RESOLUTION_STATUS', error: 'Trạng thái xử lý không hợp lệ.' };
  }
  const resolutionNote = sanitizeShortText(body?.admin_resolution || body?.resolution, 1000);
  if (resolutionNote.length < 4) {
    return { ok: false, status: 400, error_code: 'RESOLUTION_NOTE_REQUIRED', error: 'Vui lòng nhập kết quả xử lý tối thiểu 4 ký tự.' };
  }

  const [trade, listing] = await Promise.all([
    db.prepare('SELECT * FROM peer_trades WHERE id = ? LIMIT 1').bind(report.trade_id).first<any>(),
    db.prepare('SELECT id, status, active_trade_id FROM peer_listings WHERE id = ? LIMIT 1').bind(report.listing_id).first<any>(),
  ]);

  if (nextStatus === 'RESOLVED_REOPEN_LISTING') {
    if (trade?.status === 'COMPLETED' || listing?.status === 'SOLD') {
      return {
        ok: false,
        status: 409,
        error_code: 'TRADE_ALREADY_COMPLETED',
        error: 'Giao dịch đã hoàn tất (SOLD), không thể mở bán lại tin đăng.',
      };
    }
    if (listing && listing.status !== 'RESERVED') {
      return {
        ok: false,
        status: 409,
        error_code: 'LISTING_NOT_RESERVED',
        error: 'Tin đăng không còn ở trạng thái giữ món (RESERVED) để mở bán lại.',
      };
    }
  } else if (nextStatus === 'RESOLVED_MARK_COMPLETED') {
    if (
      (trade && !['DISPUTED', 'RESERVED'].includes(String(trade.status || ''))) ||
      (listing && listing.status !== 'RESERVED')
    ) {
      return {
        ok: false,
        status: 409,
        error_code: 'TRADE_CANNOT_COMPLETE',
        error: 'Giao dịch hoặc tin đăng không ở trạng thái phù hợp để chốt hoàn tất.',
      };
    }
  }

  const nowIso = new Date().toISOString();
  const extendedHoldIso = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const entryGuards: string[] = [`EXISTS (SELECT 1 FROM peer_trade_reports WHERE id = ? AND status IN ('OPEN', 'IN_REVIEW'))`];
  const entryBinds: any[] = [reportId];
  if (nextStatus === 'RESOLVED_REOPEN_LISTING') {
    entryGuards.push(`EXISTS (SELECT 1 FROM peer_trades WHERE id = ? AND status IN ('DISPUTED', 'RESERVED'))`);
    entryGuards.push(`EXISTS (SELECT 1 FROM peer_listings WHERE id = ? AND active_trade_id = ? AND status = 'RESERVED')`);
    entryBinds.push(report.trade_id, report.listing_id, report.trade_id);
  } else if (nextStatus === 'RESOLVED_MARK_COMPLETED') {
    entryGuards.push(`EXISTS (SELECT 1 FROM peer_trades WHERE id = ? AND status IN ('DISPUTED', 'RESERVED'))`);
    entryGuards.push(`EXISTS (SELECT 1 FROM peer_listings WHERE id = ? AND active_trade_id = ? AND status = 'RESERVED')`);
    entryBinds.push(report.trade_id, report.listing_id, report.trade_id);
  }

  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE
           WHEN ${entryGuards.join(' AND ')}
           THEN 1
           ELSE json('{"bad_peer_report_invariant')
         END`
      )
      .bind(...entryBinds),
    db
      .prepare(
        `UPDATE peer_trade_reports
         SET status = ?, admin_resolution = ?, resolved_by = ?, resolved_by_name = ?, resolved_at = ?, updated_at = ?
         WHERE id = ? AND status IN ('OPEN', 'IN_REVIEW')`
      )
      .bind(nextStatus, resolutionNote, admin.id, admin.name, nowIso, nowIso, reportId),
    db
      .prepare(
        `INSERT INTO peer_trade_events (id, listing_id, offer_id, trade_id, actor_member_id, actor_role, event_type, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, 'ADMIN', 'REPORT_RESOLVED', ?, ?)`
      )
      .bind(
        genPeerId('pevt'),
        report.listing_id,
        report.offer_id,
        report.trade_id,
        admin.id,
        JSON.stringify({ report_id: reportId, status: nextStatus, resolved_by_name: admin.name }),
        nowIso
      ),
  ];

  if (nextStatus === 'RESOLVED_REOPEN_LISTING') {
    stmts.push(
      db
        .prepare("UPDATE peer_trades SET status = 'CANCELED', cancel_reason = ?, updated_at = ? WHERE id = ? AND status IN ('DISPUTED', 'RESERVED')")
        .bind(`Admin resolved (${reportId}): ${resolutionNote}`.slice(0, 300), nowIso, report.trade_id),
      db
        .prepare(
          `UPDATE peer_listings
           SET status = CASE WHEN allow_reopen_after_release = 1 THEN 'ACTIVE' ELSE 'HIDDEN' END,
               active_trade_id = NULL,
               updated_at = ?
           WHERE id = ? AND active_trade_id = ? AND status = 'RESERVED'
             AND EXISTS (SELECT 1 FROM peer_trades t WHERE t.id = ? AND t.status = 'CANCELED')`
        )
        .bind(nowIso, report.listing_id, report.trade_id, report.trade_id)
    );
  } else if (nextStatus === 'RESOLVED_MARK_COMPLETED') {
    stmts.push(
      db
        .prepare("UPDATE peer_trades SET status = 'COMPLETED', updated_at = ? WHERE id = ? AND status IN ('DISPUTED', 'RESERVED')")
        .bind(nowIso, report.trade_id),
      db
        .prepare(
          `UPDATE peer_listings
           SET status = 'SOLD', updated_at = ?
           WHERE id = ? AND active_trade_id = ? AND status = 'RESERVED'
             AND EXISTS (SELECT 1 FROM peer_trades t WHERE t.id = ? AND t.status = 'COMPLETED')`
        )
        .bind(nowIso, report.listing_id, report.trade_id, report.trade_id)
    );
  } else if (nextStatus === 'RESOLVED_CLOSED') {
    stmts.push(
      db
        .prepare(
          `UPDATE peer_trades
           SET status = 'RESERVED',
               hold_expires_at = CASE WHEN hold_expires_at < ? THEN ? ELSE hold_expires_at END,
               updated_at = ?
           WHERE id = ? AND status = 'DISPUTED'
             AND NOT EXISTS (
               SELECT 1 FROM peer_trade_reports r
               WHERE r.trade_id = ? AND r.id != ? AND r.status IN ('OPEN', 'IN_REVIEW')
             )`
        )
        .bind(extendedHoldIso, extendedHoldIso, nowIso, report.trade_id, report.trade_id, reportId)
    );
  }

  try {
    await db.batch(stmts);
  } catch (err: any) {
    const msg = String(err?.message || err);
    if (/malformed JSON|bad_peer_report_invariant/i.test(msg)) {
      return {
        ok: false,
        status: 409,
        error_code: 'REPORT_ALREADY_RESOLVED',
        error: 'Trạng thái báo cáo hoặc giao dịch đã thay đổi đồng thời.',
      };
    }
    throw err;
  }
  const updated = await db.prepare('SELECT * FROM peer_trade_reports WHERE id = ? LIMIT 1').bind(reportId).first<any>();
  return { ok: true, status: 200, data: { report: updated } };
}

export async function getAdminPeerMarketOverview(db: D1Database): Promise<PeerServiceResult> {
  await ensurePeerMarketSchemaReady(db);
  // Zero global D1 write sweep on admin GET overview (Anti P2).
  // Distinguish genuine UNINITIALIZED config from READ_ERROR / CORRUPT_DATA so Admin UI locks Save on storage errors (Muse §2 K7).
  const [cfgState, listingsStats, offersStats, tradesStats, reportsStats] = await Promise.all([
    readPeerMarketConfigState(db),
    db.prepare('SELECT status, COUNT(*) AS cnt FROM peer_listings GROUP BY status').all<{ status: string; cnt: number }>(),
    db.prepare('SELECT status, COUNT(*) AS cnt FROM peer_offers GROUP BY status').all<{ status: string; cnt: number }>(),
    db.prepare('SELECT status, COUNT(*) AS cnt FROM peer_trades GROUP BY status').all<{ status: string; cnt: number }>(),
    db.prepare('SELECT status, COUNT(*) AS cnt FROM peer_trade_reports GROUP BY status').all<{ status: string; cnt: number }>(),
  ]);

  if (!cfgState.ok) {
    return {
      ok: false,
      status: 500,
      error_code: cfgState.error_code,
      error: cfgState.error,
    };
  }

  const toMap = (res: any) => {
    const m: Record<string, number> = {};
    for (const r of res?.results || []) m[String(r.status)] = Number(r.cnt || 0);
    return m;
  };

  return {
    ok: true,
    status: 200,
    data: {
      config: cfgState.config,
      config_state: cfgState.state,
      config_version: cfgState.versionToken,
      metrics: {
        platform_fee_vnd: 0,
        listings_by_status: toMap(listingsStats),
        offers_by_status: toMap(offersStats),
        trades_by_status: toMap(tradesStats),
        reports_by_status: toMap(reportsStats),
      },
    },
  };
}
