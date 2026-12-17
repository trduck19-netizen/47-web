import { bumpCatalogEpoch } from './cache_service';
import {
  DEFAULT_MARKETPLACE_CONFIG,
  getMarketplaceConfig,
  MarketplaceConfig,
} from './marketplace_service';
import { decryptGatewaySecret } from './seller_gateway_shared';
import { SELLER_INITIAL_REPUTATION } from './trust_service';

const DAY_MS = 86400 * 1000;
const HOUR_MS = 3600 * 1000;

export type SellerEffectiveTier = 'DORMANT' | 'TRIAL' | 'EXTENDED' | 'EXPIRED' | 'ACTIVE';

export interface SellerEffectiveQuotas {
  tier: SellerEffectiveTier;
  max_products: number; // 0 = unlimited
  max_images_per_product: number; // 1..10
  max_order_price_core: number; // 0 = unlimited
  current_products: number;
  remaining_product_slots: number | null; // null when unlimited
  extended_unlocked: boolean;
  extended_threshold_days: number;
  extended_product_limit: number;
  extended_max_images: number;
}

export interface SellerLifecycleSummary {
  status: string;
  is_dormant: boolean;
  is_expired: boolean;
  is_unlimited: boolean;
  clock_started_at: string | null;
  expires_at: string | null;
  remaining_days: number | null;
  remaining_hours: number | null;
  max_cap_days: number;
  promo_abuse_strikes: number;
  promo_extension_banned: boolean;
  promo_auto_approve_enabled: boolean;
}

export type SellerLifecycleNotificationKind =
  | '3d'
  | '24h'
  | 'downgrade_30d'
  | 'expired'
  | 'clawback';

const full0089SellersDbs = new WeakSet<object>();

function cryptoHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function genCryptoId(prefix: string): string {
  return `${prefix}_${Date.now()}_${cryptoHex(6)}`;
}

export async function hasTableSafe(db: D1Database, tableName: string): Promise<boolean> {
  try {
    const row = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
      .bind(tableName)
      .first<{ name?: string }>();
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

export async function getTableColumnsSafe(db: D1Database, tableName: string): Promise<Set<string>> {
  try {
    const info = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name?: string }>();
    return new Set((info?.results || []).map((r) => String(r?.name || '').toLowerCase()).filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

export async function getSellersColumnsSafe(db: D1Database): Promise<Set<string>> {
  if (db && typeof db === 'object' && full0089SellersDbs.has(db as any)) {
    return new Set([
      'id',
      'owner_member_id',
      'name',
      'slug',
      'status',
      'trial_product_limit',
      'trial_order_max',
      'reputation_score',
      'is_auto_provisioned',
      'trial_clock_started_at',
      'expires_at',
      'max_products_override',
      'max_images_per_product_override',
      'promo_abuse_strikes',
      'promo_extension_banned',
      'deleted_at',
      'updated_at',
    ]);
  }
  const cols = await getTableColumnsSafe(db, 'sellers');
  if (
    db &&
    typeof db === 'object' &&
    cols.has('is_auto_provisioned') &&
    cols.has('trial_clock_started_at') &&
    cols.has('expires_at') &&
    cols.has('max_products_override') &&
    cols.has('max_images_per_product_override') &&
    cols.has('promo_abuse_strikes') &&
    cols.has('promo_extension_banned')
  ) {
    full0089SellersDbs.add(db as any);
  }
  return cols;
}

export function hasLifecycle0089Columns(cols: Set<string>): boolean {
  return (
    cols.has('is_auto_provisioned') &&
    cols.has('trial_clock_started_at') &&
    cols.has('expires_at') &&
    cols.has('max_products_override') &&
    cols.has('max_images_per_product_override') &&
    cols.has('promo_abuse_strikes') &&
    cols.has('promo_extension_banned')
  );
}

export function computeRemainingWindow(
  expiresAt: string | null | undefined,
  status: string,
  nowMs: number = Date.now()
): {
  remaining_days: number | null;
  remaining_hours: number | null;
  is_expired: boolean;
  is_dormant: boolean;
  is_unlimited: boolean;
} {
  const upperStatus = String(status || 'PENDING').toUpperCase().trim();
  const isDormant = upperStatus === 'DORMANT';
  const rawExp = expiresAt ? String(expiresAt).trim() : '';
  const expMs = rawExp ? Date.parse(rawExp) : NaN;
  const hasExpiry = !isDormant && Number.isFinite(expMs);

  if (upperStatus === 'ACTIVE' && !hasExpiry) {
    return {
      remaining_days: null,
      remaining_hours: null,
      is_expired: false,
      is_dormant: false,
      is_unlimited: true,
    };
  }

  if (isDormant || !hasExpiry) {
    return {
      remaining_days: null,
      remaining_hours: null,
      is_expired: upperStatus === 'EXPIRED',
      is_dormant: isDormant,
      is_unlimited: false,
    };
  }

  const diffMs = expMs - nowMs;
  if (diffMs <= 0) {
    return {
      remaining_days: 0,
      remaining_hours: 0,
      is_expired: upperStatus === 'EXPIRED' || upperStatus === 'TRIAL',
      is_dormant: false,
      is_unlimited: false,
    };
  }

  return {
    remaining_days: Math.max(1, Math.ceil(diffMs / DAY_MS)),
    remaining_hours: Math.max(1, Math.ceil(diffMs / HOUR_MS)),
    is_expired: upperStatus === 'EXPIRED',
    is_dormant: false,
    is_unlimited: false,
  };
}

export function resolveSellerEffectiveQuotas(
  seller: any,
  currentProductCount: number,
  config: MarketplaceConfig = DEFAULT_MARKETPLACE_CONFIG,
  options?: { nowMs?: number }
): SellerEffectiveQuotas {
  const nowMs = options?.nowMs ?? Date.now();
  const upperStatus = String(seller?.status || 'PENDING').toUpperCase().trim();
  const windowInfo = computeRemainingWindow(seller?.expires_at, upperStatus, nowMs);
  const thresholdDays = Math.max(1, Number(config.trial_extended_threshold_days || 30));
  const extProdLimit = Math.max(1, Number(config.trial_extended_product_limit || 20));
  const extMaxImages = Math.min(10, Math.max(1, Number(config.trial_extended_max_images || 9)));

  const isActive = upperStatus === 'ACTIVE';
  const extendedUnlocked =
    !isActive &&
    !windowInfo.is_expired &&
    windowInfo.remaining_days !== null &&
    windowInfo.remaining_days > thresholdDays;

  let maxProducts = isActive
    ? Math.max(0, Number(config.default_active_product_limit ?? 0))
    : extendedUnlocked
      ? extProdLimit
      : Math.max(1, Number(config.default_trial_product_limit || 5));

  let maxImages = isActive
    ? Math.min(10, Math.max(1, Number(config.default_active_max_images || 10)))
    : extendedUnlocked
      ? extMaxImages
      : Math.min(10, Math.max(1, Number(config.default_trial_max_images || 4)));

  if (seller?.max_products_override !== null && seller?.max_products_override !== undefined && seller?.max_products_override !== '') {
    const ov = Number(seller.max_products_override);
    if (Number.isFinite(ov) && ov >= 0) {
      maxProducts = Math.round(ov);
    }
  }
  if (
    seller?.max_images_per_product_override !== null &&
    seller?.max_images_per_product_override !== undefined &&
    seller?.max_images_per_product_override !== ''
  ) {
    const ovImg = Number(seller.max_images_per_product_override);
    if (Number.isFinite(ovImg) && ovImg >= 1) {
      maxImages = Math.min(10, Math.max(1, Math.round(ovImg)));
    }
  }

  const maxOrderPriceCore = isActive ? 0 : Math.max(0, Number(config.default_trial_order_max ?? 0));
  const cleanCount = Math.max(0, Math.round(Number(currentProductCount) || 0));
  const remainingSlots = maxProducts === 0 ? null : Math.max(0, maxProducts - cleanCount);

  let tier: SellerEffectiveTier = 'TRIAL';
  if (isActive) tier = 'ACTIVE';
  else if (windowInfo.is_dormant) tier = 'DORMANT';
  else if (windowInfo.is_expired) tier = 'EXPIRED';
  else if (extendedUnlocked) tier = 'EXTENDED';

  return {
    tier,
    max_products: maxProducts,
    max_images_per_product: maxImages,
    max_order_price_core: maxOrderPriceCore,
    current_products: cleanCount,
    remaining_product_slots: remainingSlots,
    extended_unlocked: extendedUnlocked,
    extended_threshold_days: thresholdDays,
    extended_product_limit: extProdLimit,
    extended_max_images: extMaxImages,
  };
}

export function buildSellerLifecycleSummary(
  seller: any,
  config: MarketplaceConfig = DEFAULT_MARKETPLACE_CONFIG,
  options?: { nowMs?: number }
): SellerLifecycleSummary {
  const nowMs = options?.nowMs ?? Date.now();
  const upperStatus = String(seller?.status || 'PENDING').toUpperCase().trim();
  const windowInfo = computeRemainingWindow(seller?.expires_at, upperStatus, nowMs);
  return {
    status: windowInfo.is_expired && upperStatus === 'TRIAL' ? 'EXPIRED' : upperStatus,
    is_dormant: windowInfo.is_dormant,
    is_expired: windowInfo.is_expired,
    is_unlimited: windowInfo.is_unlimited,
    clock_started_at: seller?.trial_clock_started_at ? String(seller.trial_clock_started_at) : null,
    expires_at: seller?.expires_at ? String(seller.expires_at) : null,
    remaining_days: windowInfo.remaining_days,
    remaining_hours: windowInfo.remaining_hours,
    max_cap_days: Math.max(7, Number(config.promo_max_cap_days || 60)),
    promo_abuse_strikes: Math.max(0, Number(seller?.promo_abuse_strikes || 0)),
    promo_extension_banned: Number(seller?.promo_extension_banned || 0) === 1,
    promo_auto_approve_enabled: config.promo_auto_approve_enabled !== false,
  };
}

function buildSafeDefaultShopName(params: { username?: string; displayName?: string; email?: string }): string {
  const raw = String(params.displayName || params.username || (params.email ? params.email.split('@')[0] : '') || 'Shop')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = raw.length >= 3 ? raw.slice(0, 40) : `${raw || 'Member'} Shop`;
  return /shop|store|mall|gian/i.test(base) ? base.slice(0, 50) : `${base} Shop`.slice(0, 50);
}

function buildSafeDefaultSlug(params: { username?: string; email?: string; memberId: string }): string {
  const seed = String(params.username || (params.email ? params.email.split('@')[0] : '') || 'shop')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = cryptoHex(3);
  const prefix = seed.length >= 2 ? seed : 'shop';
  return `${prefix}-${suffix}`.slice(0, 50);
}

export async function provisionDefaultSellerForNewMember(
  db: D1Database,
  params: {
    memberId: string;
    username?: string;
    displayName?: string;
    email?: string;
  }
): Promise<{ created: boolean; sellerId?: string; slug?: string; reason?: string }> {
  try {
    if (!db || !params?.memberId) {
      return { created: false, reason: 'MISSING_INPUT' };
    }
    const config = await getMarketplaceConfig(db);
    if (config.auto_provision_default_shop_on_register === false) {
      return { created: false, reason: 'DISABLED' };
    }

    const sellerCols = await getSellersColumnsSafe(db);
    if (sellerCols.size === 0 || !sellerCols.has('owner_member_id') || !sellerCols.has('slug') || !sellerCols.has('name')) {
      return { created: false, reason: 'NO_SELLERS_TABLE' };
    }

    const existing = await db
      .prepare('SELECT id FROM sellers WHERE owner_member_id = ? LIMIT 1')
      .bind(params.memberId)
      .first<{ id?: string }>();
    if (existing?.id) {
      return { created: false, sellerId: existing.id, reason: 'ALREADY_EXISTS' };
    }

    const sellerId = `sel_${Date.now()}_${cryptoHex(3)}`;
    const nowIso = new Date().toISOString();
    let shopName = buildSafeDefaultShopName(params);
    let shopSlug = buildSafeDefaultSlug(params);

    const nameConflict = await db
      .prepare('SELECT id FROM sellers WHERE LOWER(TRIM(name)) = LOWER(?) LIMIT 1')
      .bind(shopName)
      .first<{ id?: string }>()
      .catch(() => null);
    if (nameConflict?.id) {
      shopName = `${shopName.slice(0, 42)} ${cryptoHex(2)}`.trim();
    }

    const slugConflict = await db
      .prepare('SELECT id FROM sellers WHERE slug = ? LIMIT 1')
      .bind(shopSlug)
      .first<{ id?: string }>()
      .catch(() => null);
    if (slugConflict?.id) {
      shopSlug = `${shopSlug.slice(0, 40)}-${cryptoHex(3)}`;
    }

    const has0089 = hasLifecycle0089Columns(sellerCols);
    const insertCols = [
      'id',
      'owner_member_id',
      'name',
      'slug',
      'status',
      'reputation_score',
      'trial_product_limit',
      'trial_order_max',
      'created_at',
      'updated_at',
    ];
    const insertVals: any[] = [
      sellerId,
      params.memberId,
      shopName,
      shopSlug,
      'DORMANT',
      SELLER_INITIAL_REPUTATION,
      config.default_trial_product_limit,
      config.default_trial_order_max,
      nowIso,
      nowIso,
    ];
    if (has0089) {
      insertCols.push('is_auto_provisioned', 'trial_clock_started_at', 'expires_at');
      insertVals.push(1, null, null);
    }

    const placeholders = insertCols.map(() => '?').join(', ');
    await db
      .prepare(`INSERT INTO sellers (${insertCols.join(', ')}) VALUES (${placeholders})`)
      .bind(...insertVals)
      .run();

    return { created: true, sellerId, slug: shopSlug };
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (/UNIQUE constraint failed/i.test(msg)) {
      return { created: false, reason: 'ALREADY_EXISTS' };
    }
    return { created: false, reason: msg.slice(0, 120) };
  }
}

export async function activateDormantSellerClockIfNeeded(
  db: D1Database,
  sellerId: string,
  triggerSource: string
): Promise<{ activated: boolean; alreadyActivated?: boolean; status?: string | null; expires_at?: string | null }> {
  if (!db || !sellerId) return { activated: false, status: null };
  const sellerCols = await getSellersColumnsSafe(db);
  if (sellerCols.size === 0) return { activated: false, status: null };

  const deletedGuard = sellerCols.has('deleted_at') ? 'AND deleted_at IS NULL' : '';
  const seller = await db
    .prepare(`SELECT * FROM sellers WHERE id = ? ${deletedGuard} LIMIT 1`)
    .bind(sellerId)
    .first<any>();

  if (!seller) return { activated: false, status: null };
  const upperStatus = String(seller.status || '').toUpperCase().trim();
  if (upperStatus !== 'DORMANT') {
    return {
      activated: false,
      alreadyActivated: true,
      status: upperStatus,
      expires_at: seller.expires_at ?? null,
    };
  }

  const config = await getMarketplaceConfig(db);
  const initialDays = Math.max(1, Number(config.default_trial_initial_days || 7));
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + initialDays * DAY_MS).toISOString();
  const hasClockCols = sellerCols.has('trial_clock_started_at') && sellerCols.has('expires_at');

  try {
    if (typeof (db as any).batch === 'function') {
      const updateSql = hasClockCols
        ? `UPDATE sellers
           SET status = 'TRIAL',
               trial_clock_started_at = COALESCE(trial_clock_started_at, ?),
               expires_at = COALESCE(expires_at, ?),
               trial_product_limit = ?,
               trial_order_max = ?,
               updated_at = ?
           WHERE id = ? AND status = 'DORMANT' ${deletedGuard}`
        : `UPDATE sellers
           SET status = 'TRIAL',
               trial_product_limit = ?,
               trial_order_max = ?,
               updated_at = ?
           WHERE id = ? AND status = 'DORMANT' ${deletedGuard}`;
      const updateBinds = hasClockCols
        ? [nowIso, expiresAtIso, config.default_trial_product_limit, config.default_trial_order_max, nowIso, sellerId]
        : [config.default_trial_product_limit, config.default_trial_order_max, nowIso, sellerId];
      const exitCheckSql = hasClockCols
        ? `SELECT CASE
             WHEN EXISTS (
               SELECT 1 FROM sellers
               WHERE id = ? AND status = 'TRIAL'
                 AND trial_clock_started_at IS NOT NULL
                 AND expires_at IS NOT NULL
             ) THEN 1 ELSE json('{"bad_invariant') END`
        : `SELECT CASE
             WHEN EXISTS (SELECT 1 FROM sellers WHERE id = ? AND status = 'TRIAL')
             THEN 1 ELSE json('{"bad_invariant') END`;

      await (db as any).batch([
        db
          .prepare(
            `SELECT CASE
               WHEN EXISTS (SELECT 1 FROM sellers WHERE id = ? AND status = 'DORMANT' ${deletedGuard})
               THEN 1 ELSE json('{"bad_invariant') END`
          )
          .bind(sellerId),
        db.prepare(updateSql).bind(...updateBinds),
        db.prepare(exitCheckSql).bind(sellerId),
      ]);
    } else {
      await db
        .prepare(
          hasClockCols
            ? `UPDATE sellers SET status = 'TRIAL', trial_clock_started_at = COALESCE(trial_clock_started_at, ?), expires_at = COALESCE(expires_at, ?), trial_product_limit = ?, trial_order_max = ?, updated_at = ? WHERE id = ? AND status = 'DORMANT' ${deletedGuard}`
            : `UPDATE sellers SET status = 'TRIAL', trial_product_limit = ?, trial_order_max = ?, updated_at = ? WHERE id = ? AND status = 'DORMANT' ${deletedGuard}`
        )
        .bind(
          ...(hasClockCols
            ? [nowIso, expiresAtIso, config.default_trial_product_limit, config.default_trial_order_max, nowIso, sellerId]
            : [config.default_trial_product_limit, config.default_trial_order_max, nowIso, sellerId])
        )
        .run();
    }
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (/malformed JSON|bad_invariant/i.test(msg)) {
      const latest = await db
        .prepare('SELECT status, expires_at FROM sellers WHERE id = ? LIMIT 1')
        .bind(sellerId)
        .first<any>()
        .catch(() => null);
      return {
        activated: false,
        alreadyActivated: true,
        status: latest?.status ?? null,
        expires_at: latest?.expires_at ?? null,
      };
    }
    throw err;
  }

  await db
    .prepare(
      `INSERT INTO security_logs (id, actor_name, action, target_id, severity, details, created_at)
       VALUES (?, ?, 'SELLER_TRIAL_CLOCK_STARTED', ?, 'INFO', ?, datetime('now'))`
    )
    .bind(
      genCryptoId('sec'),
      String(seller.name || sellerId),
      sellerId,
      JSON.stringify({ trigger_source: triggerSource, initial_days: initialDays, expires_at: expiresAtIso })
    )
    .run()
    .catch(() => {});

  await bumpCatalogEpoch(db).catch(() => {});
  return { activated: true, status: 'TRIAL', expires_at: expiresAtIso };
}

export async function enforceSellerNotExpired(
  db: D1Database,
  sellerOrId: any,
  env?: any
): Promise<{
  allowed: boolean;
  expired: boolean;
  flipped?: boolean;
  httpStatus?: number;
  code?: string;
  error?: string;
  error_en?: string;
}> {
  if (!db || !sellerOrId) {
    return { allowed: true, expired: false };
  }

  let seller = typeof sellerOrId === 'string' ? null : sellerOrId;
  const sellerId = typeof sellerOrId === 'string' ? sellerOrId : String(sellerOrId.id || '');
  const sellerCols = await getSellersColumnsSafe(db);

  if (!seller || (sellerCols.has('expires_at') && seller.expires_at === undefined && sellerId)) {
    if (sellerId && sellerCols.size > 0) {
      const fresh = await db
        .prepare(`SELECT * FROM sellers WHERE id = ? LIMIT 1`)
        .bind(sellerId)
        .first<any>()
        .catch(() => null);
      if (fresh) {
        seller = seller ? { ...seller, ...fresh } : fresh;
      }
    }
  }

  if (!seller) {
    return { allowed: true, expired: false };
  }

  const upperStatus = String(seller.status || '').toUpperCase().trim();
  const expiresAt = seller.expires_at ? String(seller.expires_at).trim() : null;

  if (upperStatus === 'ACTIVE' && !expiresAt) {
    return { allowed: true, expired: false };
  }

  if (upperStatus === 'EXPIRED') {
    return {
      allowed: false,
      expired: true,
      httpStatus: 403,
      code: 'SELLER_TRIAL_EXPIRED',
      error: 'Store subscription has expired. Please renew to continue selling.',
      error_en: 'Store trial period has expired. Please extend your store to continue selling.',
    };
  }

  if (upperStatus !== 'TRIAL' || !expiresAt) {
    return { allowed: true, expired: false };
  }

  const expMs = Date.parse(expiresAt);
  const nowMs = Date.now();
  if (!Number.isFinite(expMs) || expMs > nowMs) {
    return { allowed: true, expired: false };
  }

  const nowIso = new Date(nowMs).toISOString();
  const deletedGuard = sellerCols.has('deleted_at') ? 'AND deleted_at IS NULL' : '';
  const flipRes = await db
    .prepare(
      `UPDATE sellers
       SET status = 'EXPIRED', updated_at = ?
       WHERE id = ? AND status = 'TRIAL' AND expires_at = ? ${deletedGuard}`
    )
    .bind(nowIso, seller.id, expiresAt)
    .run();

  if (Number(flipRes?.meta?.changes || 0) === 1) {
    await bumpCatalogEpoch(db).catch(() => {});
    await sendSellerLifecycleNotification(db, env, { ...seller, status: 'EXPIRED' }, 'expired', {
      expired_at: expiresAt,
      source: 'lazy_enforce',
    }).catch(() => {});

    return {
      allowed: false,
      expired: true,
      flipped: true,
      httpStatus: 403,
      code: 'SELLER_TRIAL_EXPIRED',
      error: 'Store trial period has expired. All products & balances are preserved — please renew to resume selling.',
      error_en: 'Store trial period has expired. Your products and balance are preserved — submit a promo extension to reopen.',
    };
  }

  const latest = await db
    .prepare('SELECT status, expires_at FROM sellers WHERE id = ? LIMIT 1')
    .bind(seller.id)
    .first<any>()
    .catch(() => null);
  const latestStatus = String(latest?.status || '').toUpperCase().trim();
  const latestExpMs = latest?.expires_at ? Date.parse(String(latest.expires_at)) : NaN;
  if (latestStatus === 'EXPIRED' || (latestStatus === 'TRIAL' && Number.isFinite(latestExpMs) && latestExpMs <= Date.now())) {
    return {
      allowed: false,
      expired: true,
      httpStatus: 403,
      code: 'SELLER_TRIAL_EXPIRED',
      error: 'Store subscription has expired. Please renew to continue selling.',
      error_en: 'Store trial period has expired. Please extend your store to continue selling.',
    };
  }

  return { allowed: true, expired: false };
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildLifecycleCopy(
  seller: any,
  kind: SellerLifecycleNotificationKind,
  payload?: Record<string, any>
): { title: string; message: string; telegramHtml: string } {
  const shopName = String(seller?.name || seller?.id || 'Shop');
  const safeShop = escapeHtml(shopName);
  if (kind === '3d') {
    return {
      title: 'Store has less than 3 trial days remaining',
      message: `Store "${shopName}" will expire in less than 3 days (${seller?.expires_at || ''}). Renew for free in Seller Portal to avoid interruption.`,
      telegramHtml: `⏳ <b>Store Renewal Reminder (${safeShop})</b>\nYour store has less than <b>3 days</b> remaining.\nOpen Seller Portal → <b>Store Renewal</b> to extend for free!`,
    };
  }
  if (kind === '24h') {
    return {
      title: 'Urgent: Store expires in less than 24 hours',
      message: `Store "${shopName}" has less than 24 hours before being temporarily hidden from the marketplace. Submit a renewal post in Seller Portal now!`,
      telegramHtml: `🚨 <b>24h Warning: Store ${safeShop} expiring soon!</b>\nLess than <b>24 hours</b> remain before your store is temporarily hidden.\nSubmit a post/video link with your verification code to renew now!`,
    };
  }
  if (kind === 'downgrade_30d') {
    return {
      title: 'Quota downgrade warning: under 30 days remaining',
      message: `Remaining duration for "${shopName}" dropped to <= 30 days. New product creation quota reverted to base tier (existing products remain safe). Extend beyond 30 days to restore expanded quota!`,
      telegramHtml: `⚠️ <b>Quota Tier Downgrade Warning (${safeShop})</b>\nRemaining time dropped to <b><= 30 days</b>. Creation limits reverted to base tier (existing products remain safe).\nExtend past 30 days to restore expanded quota!`,
    };
  }
  if (kind === 'clawback') {
    const strikes = Number(payload?.strikes ?? seller?.promo_abuse_strikes ?? 0);
    const maxStrikes = Number(payload?.max_strikes ?? 3);
    const banned = Boolean(payload?.banned);
    return {
      title: 'Extension days revoked due to invalid promo post',
      message: `Promo post for "${shopName}" was removed or is missing the verification code upon post-audit (${strikes}/${maxStrikes} strikes)${banned ? ' — auto-extension has been temporarily locked' : ''}.`,
      telegramHtml: `❗ <b>Extension Days Revoked (${safeShop})</b>\nPromo post failed post-verification (${strikes}/${maxStrikes} strikes)${banned ? '\n⛔ Auto-extension has been temporarily locked.' : ''}`,
    };
  }
  return {
    title: 'Store has expired and is temporarily hidden',
    message: `Store "${shopName}" trial has expired and the storefront is temporarily hidden. All products & balances are preserved — submit a renewal to reopen immediately.`,
    telegramHtml: `🔒 <b>Store ${safeShop} Trial Expired</b>\nYour store is temporarily hidden (all products & balances remain safe).\nOpen Seller Portal → <b>Store Renewal</b> to reopen immediately!`,
  };
}

export async function sendSellerLifecycleNotification(
  db: D1Database,
  env: any,
  seller: any,
  kind: SellerLifecycleNotificationKind,
  payload?: Record<string, any>
): Promise<{ sent: boolean; deduped?: boolean; telegramSent?: boolean }> {
  if (!db || !seller?.id) return { sent: false };
  const windowStamp = String(payload?.dedup_window || seller.expires_at || 'none');
  const dedupKey = `life_${kind}_${seller.id}_${windowStamp}`;
  const nowIso = new Date().toISOString();
  const copy = buildLifecycleCopy(seller, kind, payload);

  const [hasNotifTable, hasBillingAlertLogs, hasSecurityLogs, hasBotsTable] = await Promise.all([
    hasTableSafe(db, 'notifications'),
    hasTableSafe(db, 'seller_billing_alert_logs'),
    hasTableSafe(db, 'security_logs'),
    hasTableSafe(db, 'seller_telegram_bots'),
  ]);

  if (hasBillingAlertLogs) {
    const dup = await db
      .prepare('SELECT id FROM seller_billing_alert_logs WHERE seller_id = ? AND cycle_id = ? LIMIT 1')
      .bind(seller.id, dedupKey)
      .first<{ id?: string }>()
      .catch(() => null);
    if (dup?.id) return { sent: false, deduped: true };
  }

  if (hasSecurityLogs) {
    const dupSec = await db
      .prepare("SELECT id FROM security_logs WHERE action = 'SELLER_LIFECYCLE_ALERT' AND target_id = ? AND details LIKE ? LIMIT 1")
      .bind(seller.id, `%${dedupKey}%`)
      .first<{ id?: string }>()
      .catch(() => null);
    if (dupSec?.id) return { sent: false, deduped: true };
  }

  if (hasNotifTable) {
    const notifCols = await getTableColumnsSafe(db, 'notifications');
    if (notifCols.has('id')) {
      const dupNotif = await db
        .prepare('SELECT id FROM notifications WHERE id = ? LIMIT 1')
        .bind(dedupKey)
        .first<{ id?: string }>()
        .catch(() => null);
      if (dupNotif?.id) return { sent: false, deduped: true };

      const fields: string[] = [];
      const vals: any[] = [];
      const pushCol = (col: string, val: any) => {
        if (notifCols.has(col)) {
          fields.push(col);
          vals.push(val);
        }
      };
      pushCol('id', dedupKey);
      pushCol('user_id', seller.owner_member_id || seller.id);
      pushCol('member_id', seller.owner_member_id || seller.id);
      pushCol('seller_id', seller.id);
      pushCol('type', `seller_lifecycle_${kind}`);
      pushCol('title', copy.title);
      pushCol('message', copy.message);
      pushCol('content', copy.message);
      pushCol('dedup_key', dedupKey);
      pushCol('is_read', 0);
      pushCol('created_at', nowIso);
      if (fields.length > 0) {
        await db
          .prepare(`INSERT OR IGNORE INTO notifications (${fields.join(', ')}) VALUES (${fields.map(() => '?').join(', ')})`)
          .bind(...vals)
          .run()
          .catch(() => {});
      }
    }
  }

  if (hasBillingAlertLogs) {
    await db
      .prepare(
        `INSERT INTO seller_billing_alert_logs (
           id, seller_id, subscription_id, cycle_id, event_type, channel,
           delivery_status, title, message, payload_json, error_message, is_read, created_at
         ) VALUES (?, ?, NULL, ?, ?, 'in_app', 'SENT', ?, ?, ?, NULL, 0, ?)`
      )
      .bind(
        genCryptoId('bal_life'),
        seller.id,
        dedupKey,
        `seller_lifecycle_${kind}`,
        copy.title,
        copy.message,
        JSON.stringify({ kind, dedup_key: dedupKey, expires_at: seller.expires_at ?? null, ...(payload || {}) }),
        nowIso
      )
      .run()
      .catch(() => {});
  }

  if (hasSecurityLogs) {
    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, action, target_id, severity, details, created_at)
         VALUES (?, ?, 'SELLER_LIFECYCLE_ALERT', ?, ?, ?, datetime('now'))`
      )
      .bind(
        genCryptoId('sec'),
        String(seller.name || seller.id),
        seller.id,
        kind === 'expired' || kind === 'clawback' ? 'WARN' : 'INFO',
        JSON.stringify({ dedup_key: dedupKey, kind, expires_at: seller.expires_at ?? null, ...(payload || {}) })
      )
      .run()
      .catch(() => {});
  }

  let telegramSent = false;
  if (hasBotsTable && env?.MARKETPLACE_CODE_KEY) {
    try {
      const bot = await db
        .prepare(
          `SELECT bot_token_encrypted, owner_notify_chat_id, is_enabled
           FROM seller_telegram_bots
           WHERE seller_id = ? AND is_enabled = 1 AND owner_notify_chat_id IS NOT NULL AND TRIM(owner_notify_chat_id) != ''
           LIMIT 1`
        )
        .bind(seller.id)
        .first<{ bot_token_encrypted?: string; owner_notify_chat_id?: string }>();
      if (bot?.bot_token_encrypted && bot?.owner_notify_chat_id) {
        const botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
        if (botToken) {
          const { telegramSendMessage } = await import('./seller_telegram_bot_service');
          const tgRes = await telegramSendMessage(botToken, bot.owner_notify_chat_id, copy.telegramHtml);
          telegramSent = Boolean(tgRes?.ok);
          if (hasBillingAlertLogs) {
            await db
              .prepare(
                `INSERT INTO seller_billing_alert_logs (
                   id, seller_id, subscription_id, cycle_id, event_type, channel,
                   delivery_status, title, message, payload_json, error_message, is_read, created_at
                 ) VALUES (?, ?, NULL, ?, ?, 'telegram', ?, ?, ?, ?, ?, 0, ?)`
              )
              .bind(
                genCryptoId('bal_tg'),
                seller.id,
                `${dedupKey}_tg`,
                `seller_lifecycle_${kind}`,
                telegramSent ? 'SENT' : 'FAILED',
                copy.title,
                copy.message,
                JSON.stringify({ kind, dedup_key: dedupKey }),
                telegramSent ? null : String(tgRes?.description || 'Telegram send failed'),
                nowIso
              )
              .run()
              .catch(() => {});
          }
        }
      }
    } catch {
      // Non-blocking Telegram owner alert
    }
  }

  return { sent: true, telegramSent };
}

export async function sweepExpiredSellers(
  db: D1Database,
  env: any
): Promise<{
  ok: boolean;
  checked: number;
  expired_count: number;
  warned_3d: number;
  warned_24h: number;
  warned_downgrade: number;
  skipped?: boolean;
  error?: string;
}> {
  try {
    const sellerCols = await getSellersColumnsSafe(db);
    if (!sellerCols.has('expires_at') || !sellerCols.has('status')) {
      return {
        ok: true,
        checked: 0,
        expired_count: 0,
        warned_3d: 0,
        warned_24h: 0,
        warned_downgrade: 0,
        skipped: true,
      };
    }

    const config = await getMarketplaceConfig(db);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const thresholdDays = Math.max(1, Number(config.trial_extended_threshold_days || 30));
    const thresholdMs = thresholdDays * DAY_MS;
    const deletedGuard = sellerCols.has('deleted_at') ? 'AND s.deleted_at IS NULL' : '';
    const hasPromoSubs = await hasTableSafe(db, 'seller_promo_submissions');
    const hasSellerProds = await hasTableSafe(db, 'seller_products');

    const rowsRes = await db
      .prepare(
        `SELECT s.*,
                ${hasSellerProds ? '(SELECT COUNT(*) FROM seller_products sp WHERE sp.seller_id = s.id AND sp.deleted_at IS NULL)' : '0'} AS current_products
         FROM sellers s
         WHERE s.status = 'TRIAL' AND s.expires_at IS NOT NULL ${deletedGuard}
         ORDER BY s.expires_at ASC
         LIMIT 200`
      )
      .all<any>();

    const sellers = rowsRes?.results || [];
    let expiredCount = 0;
    let warned3d = 0;
    let warned24h = 0;
    let warnedDowngrade = 0;

    for (const s of sellers) {
      const expMs = Date.parse(String(s.expires_at || ''));
      if (!Number.isFinite(expMs)) continue;
      const remMs = expMs - nowMs;

      if (remMs <= 0) {
        const flip = await db
          .prepare(
            `UPDATE sellers
             SET status = 'EXPIRED', updated_at = ?
             WHERE id = ? AND status = 'TRIAL' AND expires_at = ? ${sellerCols.has('deleted_at') ? 'AND deleted_at IS NULL' : ''}`
          )
          .bind(nowIso, s.id, s.expires_at)
          .run();
        if (Number(flip?.meta?.changes || 0) === 1) {
          expiredCount += 1;
          await sendSellerLifecycleNotification(db, env, { ...s, status: 'EXPIRED' }, 'expired').catch(() => {});
        }
        continue;
      }

      if (remMs <= 24 * HOUR_MS) {
        const res = await sendSellerLifecycleNotification(db, env, s, '24h').catch(() => ({ sent: false }));
        if (res.sent) warned24h += 1;
      } else if (remMs <= 3 * DAY_MS) {
        const res = await sendSellerLifecycleNotification(db, env, s, '3d').catch(() => ({ sent: false }));
        if (res.sent) warned3d += 1;
      }

      if (remMs <= thresholdMs) {
        let hadExtendedTier = Number(s.current_products || 0) > Math.max(1, Number(config.default_trial_product_limit || 5));
        if (!hadExtendedTier && hasPromoSubs) {
          const extRow = await db
            .prepare(
              `SELECT 1 AS hit FROM seller_promo_submissions
               WHERE seller_id = ? AND status = 'APPROVED'
                 AND next_expires_at IS NOT NULL
                 AND (julianday(next_expires_at) - julianday(created_at)) > ?
               LIMIT 1`
            )
            .bind(s.id, thresholdDays)
            .first<{ hit?: number }>()
            .catch(() => null);
          hadExtendedTier = Boolean(extRow?.hit);
        }
        if (hadExtendedTier) {
          const res = await sendSellerLifecycleNotification(db, env, s, 'downgrade_30d').catch(() => ({ sent: false }));
          if (res.sent) warnedDowngrade += 1;
        }
      }
    }

    if (expiredCount > 0) {
      await bumpCatalogEpoch(db).catch(() => {});
    }

    return {
      ok: true,
      checked: sellers.length,
      expired_count: expiredCount,
      warned_3d: warned3d,
      warned_24h: warned24h,
      warned_downgrade: warnedDowngrade,
    };
  } catch (err: any) {
    return {
      ok: false,
      checked: 0,
      expired_count: 0,
      warned_3d: 0,
      warned_24h: 0,
      warned_downgrade: 0,
      error: String(err?.message || err || 'Seller lifecycle sweep failed'),
    };
  }
}
