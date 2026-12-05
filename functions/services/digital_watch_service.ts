/**
 * Digital Stock & Price Watch Service (`digital_watch`)
 *
 * - Stored independently from legacy `user_wishlist` (`digital_watch_rules` + `digital_watch_notifications`).
 * - Variant-aware, explicit buyer opt-in consent, strict owner-only access.
 * - Viewing, pausing, cancelling, deleting rules, and reading notifications ALWAYS work even when flag is OFF.
 * - Creating/reactivating/editing rules and dispatching notifications strictly enforce `digital_watch` flag ON.
 * - Edge-triggered (`last_condition_met`: 0 -> 1) with atomic CAS (`WHERE last_condition_met = 0 AND last_matched_epoch = ?`)
 *   plus `UNIQUE(rule_id, match_epoch, channel)` so concurrent jobs NEVER emit duplicate alerts.
 * - Seller summary endpoint exposes ONLY aggregated anonymous counts (zero buyer PII).
 */

import { requireDigitalFeatureEnabled } from './digital_feature_service';
import { loadShopRiskTierMap } from './digital_offer_service';

export type WatchConditionType = 'RESTOCK' | 'PRICE_DROP' | 'BOTH';

function genId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function cleanText(v: unknown, maxLen: number): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function resolveVariantPrice(variantsJson: string | null | undefined, variantKey: string, basePrice: number): number {
  if (!variantKey || variantKey === 'default' || !variantsJson) return Math.round(basePrice);
  try {
    const parsed = JSON.parse(variantsJson);
    if (Array.isArray(parsed)) {
      const match = parsed.find(
        (v: any) =>
          String(v?.key || v?.id || v?.sku || v?.name || '').trim().toLowerCase() === variantKey.trim().toLowerCase()
      );
      if (match && Number(match.price_core ?? match.price) > 0) {
        return Math.round(Number(match.price_core ?? match.price));
      }
    }
  } catch {
    // fallback basePrice
  }
  return Math.round(basePrice);
}

function computeConditionMet(
  conditionType: WatchConditionType,
  realStock: number,
  currentPrice: number,
  targetPrice: number | null
): boolean {
  if (conditionType === 'RESTOCK') {
    return realStock > 0;
  }
  if (conditionType === 'PRICE_DROP') {
    return targetPrice !== null && targetPrice > 0 && currentPrice > 0 && currentPrice <= targetPrice;
  }
  return realStock > 0 && targetPrice !== null && targetPrice > 0 && currentPrice > 0 && currentPrice <= targetPrice;
}

async function inspectLiveProductState(
  db: D1Database,
  productId: string,
  sellerId: string | null,
  variantKey: string
): Promise<{
  found: boolean;
  active: boolean;
  seller_id: string;
  seller_name: string;
  product_title: string;
  product_image: string;
  delivery_mode: string;
  current_price_core: number;
  real_stock: number;
  is_physical: boolean;
  shop_blocked: boolean;
} | null> {
  const row = sellerId
    ? await db
        .prepare(
          `SELECT sp.id, sp.seller_id, sp.name AS product_title, sp.cover_url AS product_image,
                  sp.price_core, COALESCE(sp.stock_quantity, 0) AS stock_quantity,
                  sp.variants_json, sp.status AS product_status, COALESCE(sp.is_paused, 0) AS is_paused,
                  sp.deleted_at, sp.product_type, COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id,
                  s.name AS seller_name, s.status AS seller_status, COALESCE(s.is_vacation, 0) AS is_vacation,
                  s.deleted_at AS seller_deleted_at,
                  COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode,
                  (
                    SELECT COUNT(1) FROM seller_codes sc
                    WHERE sc.product_id = COALESCE(CASE WHEN COALESCE(sp.is_affiliate, 0) = 1 THEN sp.origin_product_id END, sp.id)
                      AND sc.status = 'IN_STOCK'
                      AND sc.deleted_at IS NULL
                  ) AS live_code_stock
           FROM seller_products sp
           INNER JOIN sellers s ON s.id = sp.seller_id
           LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
           WHERE sp.id = ? AND sp.seller_id = ?
           LIMIT 1`
        )
        .bind(productId, sellerId)
        .first<any>()
    : await db
        .prepare(
          `SELECT sp.id, sp.seller_id, sp.name AS product_title, sp.cover_url AS product_image,
                  sp.price_core, COALESCE(sp.stock_quantity, 0) AS stock_quantity,
                  sp.variants_json, sp.status AS product_status, COALESCE(sp.is_paused, 0) AS is_paused,
                  sp.deleted_at, sp.product_type, COALESCE(sp.is_affiliate, 0) AS is_affiliate, sp.origin_product_id,
                  s.name AS seller_name, s.status AS seller_status, COALESCE(s.is_vacation, 0) AS is_vacation,
                  s.deleted_at AS seller_deleted_at,
                  COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode,
                  (
                    SELECT COUNT(1) FROM seller_codes sc
                    WHERE sc.product_id = COALESCE(CASE WHEN COALESCE(sp.is_affiliate, 0) = 1 THEN sp.origin_product_id END, sp.id)
                      AND sc.status = 'IN_STOCK'
                      AND sc.deleted_at IS NULL
                  ) AS live_code_stock
           FROM seller_products sp
           INNER JOIN sellers s ON s.id = sp.seller_id
           LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
           WHERE sp.id = ?
           LIMIT 1`
        )
        .bind(productId)
        .first<any>();

  if (!row) return null;

  const riskMap = await loadShopRiskTierMap(db, [String(row.seller_id)]);
  const riskTier = riskMap.get(String(row.seller_id)) || 'SAFE';
  const isPhysical = String(row.product_type || 'digital') === 'physical';
  const shopBlocked =
    Boolean(row.seller_deleted_at) ||
    (String(row.seller_status || '') !== 'ACTIVE' && String(row.seller_status || '') !== 'TRIAL') ||
    Number(row.is_vacation || 0) === 1 ||
    riskTier === 'BLOCKED';
  const prodApproved = String(row.product_status || '') === 'APPROVED' || String(row.product_status || '') === 'ACTIVE';
  const active = prodApproved && Number(row.is_paused || 0) === 0 && !row.deleted_at && !shopBlocked && !isPhysical;
  const deliveryMode = String(row.delivery_mode || 'INVENTORY').toUpperCase();
  const realStock =
    deliveryMode === 'INVENTORY'
      ? Math.max(0, Number(row.live_code_stock || 0))
      : Math.max(0, Number(row.stock_quantity || 0));
  const currentPrice = resolveVariantPrice(row.variants_json, variantKey, Number(row.price_core || 0));

  return {
    found: true,
    active,
    seller_id: String(row.seller_id),
    seller_name: String(row.seller_name || 'Shop'),
    product_title: String(row.product_title || ''),
    product_image: String(row.product_image || ''),
    delivery_mode: deliveryMode,
    current_price_core: currentPrice,
    real_stock: active ? realStock : 0,
    is_physical: isPhysical,
    shop_blocked: shopBlocked,
  };
}

/**
 * ALWAYS accessible to authenticated buyer even when `digital_watch` feature flag is OFF!
 */
export async function listUserWatches(
  db: D1Database,
  userId: string
): Promise<{ rules: any[]; notifications: any[]; unread_count: number }> {
  const rulesRes = await db
    .prepare(
      `SELECT r.*,
              sp.name AS product_title,
              sp.cover_url AS product_image,
              sp.price_core AS current_price_core,
              sp.status AS product_status,
              s.name AS seller_name,
              COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode,
              (
                SELECT COUNT(1) FROM seller_codes sc
                WHERE sc.product_id = COALESCE(CASE WHEN COALESCE(sp.is_affiliate, 0) = 1 THEN sp.origin_product_id END, r.product_id)
                  AND sc.status = 'IN_STOCK'
                  AND sc.deleted_at IS NULL
              ) AS live_code_stock
       FROM digital_watch_rules r
       LEFT JOIN seller_products sp ON sp.id = r.product_id
       LEFT JOIN sellers s ON s.id = r.seller_id
       LEFT JOIN seller_product_digital_configs dc ON dc.product_id = r.product_id
       WHERE r.user_id = ? AND r.status != 'CANCELLED'
       ORDER BY r.updated_at DESC
       LIMIT 100`
    )
    .bind(userId)
    .all<any>();

  const notifsRes = await db
    .prepare(
      `SELECT * FROM digital_watch_notifications
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`
    )
    .bind(userId)
    .all<any>();

  const notifications = notifsRes?.results || [];
  const unreadCount = notifications.filter((n) => !n.read_at).length;

  return {
    rules: rulesRes?.results || [],
    notifications,
    unread_count: unreadCount,
  };
}

/**
 * Create a new watch rule for the authenticated buyer.
 * Strictly gated by `digital_watch` feature flag ON.
 */
export async function createWatchRule(
  db: D1Database,
  userId: string,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  error_en?: string;
  rule?: any;
}> {
  const gate = await requireDigitalFeatureEnabled(db, 'digital_watch');
  if (!gate.enabled) {
    return {
      ok: false,
      status: 403,
      code: 'FEATURE_DISABLED',
      error: gate.error_vi,
      error_en: gate.error_en,
    };
  }

  const productId = cleanText(payload.product_id, 100);
  const reqSellerId = cleanText(payload.seller_id || '', 100) || null;
  const variantKey = cleanText(payload.variant_key || 'default', 80) || 'default';
  const rawCond = String(payload.condition_type || 'RESTOCK').toUpperCase();
  if (!['RESTOCK', 'PRICE_DROP', 'BOTH'].includes(rawCond)) {
    return { ok: false, status: 400, code: 'INVALID_CONDITION', error: 'Điều kiện săn mã không hợp lệ (RESTOCK | PRICE_DROP | BOTH).' };
  }
  const conditionType = rawCond as WatchConditionType;

  const targetPriceRaw = payload.target_price_core;
  const targetPrice =
    targetPriceRaw !== undefined && targetPriceRaw !== null && String(targetPriceRaw).trim() !== ''
      ? Math.round(Number(targetPriceRaw))
      : null;

  if ((conditionType === 'PRICE_DROP' || conditionType === 'BOTH') && (!targetPrice || targetPrice <= 0)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TARGET_PRICE',
      error: 'Vui lòng nhập mức giá mục tiêu (Core) lớn hơn 0.',
    };
  }

  if (!productId) {
    return { ok: false, status: 400, code: 'MISSING_PRODUCT_ID', error: 'Thiếu mã sản phẩm cần theo dõi.' };
  }

  const notifyInApp = payload.notify_in_app === undefined ? 1 : payload.notify_in_app ? 1 : 0;
  const emailAllowedByAdmin = Boolean(gate.config?.email_enabled);
  const notifyEmail = emailAllowedByAdmin && Boolean(payload.notify_email) ? 1 : 0;
  if (!notifyInApp && !notifyEmail) {
    return { ok: false, status: 400, code: 'NO_CHANNEL_SELECTED', error: 'Cần bật ít nhất một kênh nhận thông báo.' };
  }

  const prodState = await inspectLiveProductState(db, productId, reqSellerId, variantKey);
  if (!prodState) {
    return { ok: false, status: 404, code: 'PRODUCT_NOT_FOUND', error: 'Không tìm thấy sản phẩm hàng số.' };
  }
  if (prodState.is_physical) {
    return { ok: false, status: 400, code: 'PHYSICAL_NOT_SUPPORTED', error: 'Tính năng Săn mã chỉ áp dụng cho sản phẩm hàng số.' };
  }
  if (prodState.shop_blocked || !prodState.active) {
    return { ok: false, status: 400, code: 'PRODUCT_UNAVAILABLE', error: 'Sản phẩm hoặc gian hàng hiện không khả dụng.' };
  }

  const maxRules = Math.max(1, Number(gate.config?.max_rules_per_user || 30));
  const countRow = await db
    .prepare("SELECT COUNT(1) AS cnt FROM digital_watch_rules WHERE user_id = ? AND status = 'ACTIVE'")
    .bind(userId)
    .first<{ cnt: number }>();
  if (Number(countRow?.cnt || 0) >= maxRules) {
    return {
      ok: false,
      status: 400,
      code: 'WATCH_LIMIT_REACHED',
      error: `Bạn đã đạt giới hạn tối đa ${maxRules} điều kiện săn mã đang hoạt động.`,
    };
  }

  const existing = await db
    .prepare(
      `SELECT * FROM digital_watch_rules
       WHERE user_id = ? AND seller_id = ? AND product_id = ? AND variant_key = ? AND condition_type = ?
       LIMIT 1`
    )
    .bind(userId, prodState.seller_id, productId, variantKey, conditionType)
    .first<any>();

  const nowIso = new Date().toISOString();
  const initialMet = computeConditionMet(conditionType, prodState.real_stock, prodState.current_price_core, targetPrice) ? 1 : 0;

  if (existing) {
    if (existing.status === 'ACTIVE') {
      return {
        ok: false,
        status: 409,
        code: 'WATCH_RULE_ALREADY_EXISTS',
        error: 'Bạn đã tạo điều kiện săn mã tương tự cho biến thể này. Hãy chỉnh sửa điều kiện hiện có.',
        rule: existing,
      };
    }
    await db
      .prepare(
        `UPDATE digital_watch_rules
         SET target_price_core = ?, notify_in_app = ?, notify_email = ?, consent_given_at = ?,
             status = 'ACTIVE', last_condition_met = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
      .bind(targetPrice, notifyInApp, notifyEmail, nowIso, initialMet, nowIso, existing.id, userId)
      .run();
    const updated = await db.prepare('SELECT * FROM digital_watch_rules WHERE id = ? LIMIT 1').bind(existing.id).first<any>();
    return { ok: true, status: 200, rule: updated };
  }

  const ruleId = genId('dwatch');
  await db
    .prepare(
      `INSERT INTO digital_watch_rules (
         id, user_id, seller_id, product_id, variant_key, condition_type,
         target_price_core, currency_code, notify_in_app, notify_email,
         consent_given_at, status, last_condition_met, last_matched_epoch,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CORE', ?, ?, ?, 'ACTIVE', ?, 0, ?, ?)`
    )
    .bind(
      ruleId,
      userId,
      prodState.seller_id,
      productId,
      variantKey,
      conditionType,
      targetPrice,
      notifyInApp,
      notifyEmail,
      nowIso,
      initialMet,
      nowIso,
      nowIso
    )
    .run();

  const created = await db.prepare('SELECT * FROM digital_watch_rules WHERE id = ? LIMIT 1').bind(ruleId).first<any>();
  return { ok: true, status: 201, rule: created };
}

/**
 * Update a buyer's own watch rule.
 * - Pausing or cancelling (`status = 'PAUSED' | 'CANCELLED'`) is ALWAYS allowed even when flag is OFF.
 * - Editing condition/target price or reactivating (`status = 'ACTIVE'`) requires `digital_watch` flag ON.
 */
export async function updateWatchRule(
  db: D1Database,
  userId: string,
  ruleId: string,
  patch: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  error_en?: string;
  rule?: any;
}> {
  const existing = await db
    .prepare('SELECT * FROM digital_watch_rules WHERE id = ? AND user_id = ? LIMIT 1')
    .bind(cleanText(ruleId, 100), userId)
    .first<any>();
  if (!existing) {
    return { ok: false, status: 404, code: 'WATCH_RULE_NOT_FOUND', error: 'Không tìm thấy điều kiện săn mã.' };
  }

  const reqStatus = patch.status !== undefined ? String(patch.status).toUpperCase() : existing.status;
  if (!['ACTIVE', 'PAUSED', 'CANCELLED'].includes(reqStatus)) {
    return { ok: false, status: 400, code: 'INVALID_STATUS', error: 'Trạng thái không hợp lệ.' };
  }

  const isOnlyOptOut =
    (reqStatus === 'PAUSED' || reqStatus === 'CANCELLED') &&
    patch.target_price_core === undefined &&
    patch.condition_type === undefined;

  if (!isOnlyOptOut) {
    const gate = await requireDigitalFeatureEnabled(db, 'digital_watch');
    if (!gate.enabled) {
      return {
        ok: false,
        status: 403,
        code: 'FEATURE_DISABLED',
        error: gate.error_vi,
        error_en: gate.error_en,
      };
    }
  }

  const nextTargetPrice =
    patch.target_price_core !== undefined
      ? patch.target_price_core === null || String(patch.target_price_core).trim() === ''
        ? null
        : Math.round(Number(patch.target_price_core))
      : existing.target_price_core;

  if ((existing.condition_type === 'PRICE_DROP' || existing.condition_type === 'BOTH') && (!nextTargetPrice || nextTargetPrice <= 0)) {
    return { ok: false, status: 400, code: 'INVALID_TARGET_PRICE', error: 'Mức giá mục tiêu phải lớn hơn 0 Core.' };
  }

  const nextInApp = patch.notify_in_app !== undefined ? (patch.notify_in_app ? 1 : 0) : Number(existing.notify_in_app ?? 1);
  const nowIso = new Date().toISOString();

  await db
    .prepare(
      `UPDATE digital_watch_rules
       SET target_price_core = ?, notify_in_app = ?, status = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    )
    .bind(nextTargetPrice, nextInApp, reqStatus, nowIso, existing.id, userId)
    .run();

  const updated = await db.prepare('SELECT * FROM digital_watch_rules WHERE id = ? LIMIT 1').bind(existing.id).first<any>();
  return { ok: true, status: 200, rule: updated };
}

/**
 * Delete (cancel) a buyer's watch rule — ALWAYS allowed even when flag is OFF!
 */
export async function deleteWatchRule(
  db: D1Database,
  userId: string,
  ruleId: string
): Promise<{ ok: boolean; status: number; error?: string }> {
  const res: any = await db
    .prepare('DELETE FROM digital_watch_rules WHERE id = ? AND user_id = ?')
    .bind(cleanText(ruleId, 100), userId)
    .run();
  if (Number(res?.meta?.changes || 0) !== 1) {
    return { ok: false, status: 404, error: 'Không tìm thấy điều kiện săn mã hoặc bạn không có quyền xóa.' };
  }
  return { ok: true, status: 200 };
}

/**
 * Mark an in-account watch notification as read — ALWAYS allowed even when flag is OFF!
 */
export async function markWatchNotificationRead(
  db: D1Database,
  userId: string,
  notificationId: string
): Promise<{ ok: boolean; status: number }> {
  const nowIso = new Date().toISOString();
  await db
    .prepare('UPDATE digital_watch_notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?')
    .bind(nowIso, cleanText(notificationId, 100), userId)
    .run();
  return { ok: true, status: 200 };
}

/**
 * Seller aggregated anonymous watch summary (ZERO buyer IDs/emails/PII).
 */
export async function getSellerWatchSummary(db: D1Database, sellerId: string): Promise<any[]> {
  const res = await db
    .prepare(
      `SELECT
         r.product_id,
         r.variant_key,
         sp.name AS product_title,
         sp.price_core AS current_price_core,
         COUNT(1) AS active_watchers,
         SUM(CASE WHEN r.condition_type = 'RESTOCK' THEN 1 ELSE 0 END) AS restock_watchers,
         SUM(CASE WHEN r.condition_type IN ('PRICE_DROP', 'BOTH') THEN 1 ELSE 0 END) AS price_drop_watchers,
         ROUND(AVG(CASE WHEN r.target_price_core > 0 THEN r.target_price_core END)) AS avg_target_price_core,
         MIN(CASE WHEN r.target_price_core > 0 THEN r.target_price_core END) AS min_target_price_core,
         MAX(CASE WHEN r.target_price_core > 0 THEN r.target_price_core END) AS max_target_price_core
       FROM digital_watch_rules r
       LEFT JOIN seller_products sp ON sp.id = r.product_id
       WHERE r.seller_id = ? AND r.status = 'ACTIVE'
       GROUP BY r.product_id, r.variant_key
       ORDER BY active_watchers DESC
       LIMIT 100`
    )
    .bind(sellerId)
    .all<any>();
  return res?.results || [];
}

export interface WatchEvaluateResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  evaluated: number;
  notified: number;
  reset_count: number;
}

/**
 * Edge-triggered, concurrent-safe evaluator invoked both on seller price/stock events
 * and as Phase 5 batch sweep in `billing-sweep.ts`.
 */
export async function evaluateDigitalWatchRules(
  db: D1Database,
  opts: { productId?: string; sellerId?: string; limit?: number } = {}
): Promise<WatchEvaluateResult> {
  const gate = await requireDigitalFeatureEnabled(db, 'digital_watch');
  if (!gate.enabled) {
    return {
      ok: true,
      skipped: true,
      reason: 'FEATURE_DISABLED',
      evaluated: 0,
      notified: 0,
      reset_count: 0,
    };
  }

  const configuredLimit = Math.max(5, Math.min(200, Number(gate.config?.batch_limit || 50)));
  const limit = Math.max(1, Math.min(200, Math.round(Number(opts.limit || configuredLimit))));

  const where: string[] = ["r.status = 'ACTIVE'"];
  const binds: any[] = [];
  if (opts.productId) {
    where.push('r.product_id = ?');
    binds.push(cleanText(opts.productId, 100));
  }
  if (opts.sellerId) {
    where.push('r.seller_id = ?');
    binds.push(cleanText(opts.sellerId, 100));
  }

  const rulesRes = await db
    .prepare(
      `SELECT r.*,
              sp.name AS product_title,
              sp.price_core AS base_price_core,
              COALESCE(sp.stock_quantity, 0) AS fallback_stock_quantity,
              sp.variants_json,
              sp.status AS product_status,
              COALESCE(sp.is_paused, 0) AS is_paused,
              sp.deleted_at AS product_deleted_at,
              sp.product_type,
              COALESCE(sp.is_affiliate, 0) AS is_affiliate,
              sp.origin_product_id,
              s.name AS seller_name,
              s.status AS seller_status,
              COALESCE(s.is_vacation, 0) AS is_vacation,
              s.deleted_at AS seller_deleted_at,
              COALESCE(dc.delivery_mode, 'INVENTORY') AS delivery_mode,
              (
                SELECT COUNT(1) FROM seller_codes sc
                WHERE sc.product_id = COALESCE(CASE WHEN COALESCE(sp.is_affiliate, 0) = 1 THEN sp.origin_product_id END, r.product_id)
                  AND sc.status = 'IN_STOCK'
                  AND sc.deleted_at IS NULL
              ) AS live_code_stock,
              (
                SELECT MAX(CASE WHEN l.is_reseller_mirror = 1 THEN 1 ELSE 0 END)
                FROM digital_offer_links l
                WHERE l.product_id = r.product_id AND l.seller_id = r.seller_id AND l.approval_status = 'APPROVED'
              ) AS is_mirror_listing
       FROM digital_watch_rules r
       INNER JOIN seller_products sp ON sp.id = r.product_id AND sp.seller_id = r.seller_id
       INNER JOIN sellers s ON s.id = r.seller_id
       LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
       WHERE ${where.join(' AND ')}
       ORDER BY COALESCE(r.last_notified_at, '1970-01-01') ASC, r.updated_at ASC
       LIMIT ?`
    )
    .bind(...binds, limit)
    .all<any>();

  const rules = rulesRes?.results || [];
  const riskMap = await loadShopRiskTierMap(
    db,
    rules.map((r) => String(r.seller_id))
  );

  let evaluated = 0;
  let notified = 0;
  let resetCount = 0;
  const nowIso = new Date().toISOString();

  for (const r of rules) {
    evaluated += 1;

    if (evaluated > 1 && evaluated % 10 === 1) {
      const midGate = await requireDigitalFeatureEnabled(db, 'digital_watch');
      if (!midGate.enabled) break;
    }

    const riskTier = riskMap.get(String(r.seller_id)) || 'SAFE';
    const isShopActive =
      !r.seller_deleted_at &&
      (String(r.seller_status || '') === 'ACTIVE' || String(r.seller_status || '') === 'TRIAL') &&
      Number(r.is_vacation || 0) === 0 &&
      riskTier !== 'BLOCKED';
    const isProdActive =
      (String(r.product_status || '') === 'APPROVED' || String(r.product_status || '') === 'ACTIVE') &&
      Number(r.is_paused || 0) === 0 &&
      !r.product_deleted_at &&
      String(r.product_type || 'digital') !== 'physical';

    const deliveryMode = String(r.delivery_mode || 'INVENTORY').toUpperCase();
    const realStock =
      !isShopActive || !isProdActive
        ? 0
        : deliveryMode === 'INVENTORY'
          ? Math.max(0, Number(r.live_code_stock || 0))
          : Number(r.is_mirror_listing || 0) === 1
            ? Math.max(0, Number(r.live_code_stock || 0))
            : Math.max(0, Number(r.fallback_stock_quantity || 0));

    const currentPrice = resolveVariantPrice(r.variants_json, String(r.variant_key || 'default'), Number(r.base_price_core || 0));
    const targetPrice = r.target_price_core !== null && r.target_price_core !== undefined ? Number(r.target_price_core) : null;
    const condType = String(r.condition_type) as WatchConditionType;
    const met = isShopActive && isProdActive && computeConditionMet(condType, realStock, currentPrice, targetPrice);

    const prevMet = Number(r.last_condition_met || 0) === 1;
    const prevEpoch = Number(r.last_matched_epoch || 0);

    if (!met) {
      if (prevMet) {
        await db
          .prepare('UPDATE digital_watch_rules SET last_condition_met = 0, updated_at = ? WHERE id = ? AND last_condition_met = 1')
          .bind(nowIso, r.id)
          .run();
        resetCount += 1;
      }
      continue;
    }

    if (prevMet) continue;

    // Re-check flag right before atomic edge transition
    const preSendGate = await requireDigitalFeatureEnabled(db, 'digital_watch');
    if (!preSendGate.enabled) break;

    const nextEpoch = prevEpoch + 1;
    const claimRes: any = await db
      .prepare(
        `UPDATE digital_watch_rules
         SET last_condition_met = 1,
             last_matched_epoch = ?,
             last_notified_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'ACTIVE' AND last_condition_met = 0 AND last_matched_epoch = ?`
      )
      .bind(nextEpoch, nowIso, nowIso, r.id, prevEpoch)
      .run();

    if (Number(claimRes?.meta?.changes || 0) !== 1) {
      continue;
    }

    if (Number(r.notify_in_app ?? 1) === 1) {
      const prodTitle = cleanText(r.product_title || 'Sản phẩm hàng số', 120);
      const shopName = cleanText(r.seller_name || 'Shop', 80);
      const titleVi =
        condType === 'RESTOCK'
          ? `Có hàng trở lại: ${prodTitle}`
          : condType === 'PRICE_DROP'
            ? `Đạt ngưỡng giá săn: ${prodTitle}`
            : `Khớp giá & tồn kho: ${prodTitle}`;
      const titleEn =
        condType === 'RESTOCK'
          ? `Back in stock: ${prodTitle}`
          : condType === 'PRICE_DROP'
            ? `Target price reached: ${prodTitle}`
            : `Price & stock match: ${prodTitle}`;
      const bodyVi = `${shopName} hiện còn ${realStock} mã với giá niêm yết ${currentPrice.toLocaleString('vi-VN')} Core (ảnh chụp lúc khớp; giá cuối sẽ được xác nhận lại tại bước thanh toán).`;
      const bodyEn = `${shopName} now has ${realStock} code(s) listed at ${currentPrice.toLocaleString('en-US')} Core (snapshot at match time; final price is re-verified at checkout).`;

      const insRes: any = await db
        .prepare(
          `INSERT OR IGNORE INTO digital_watch_notifications (
             id, rule_id, user_id, seller_id, product_id, variant_key, match_epoch, channel,
             snapshot_price_core, snapshot_stock, title_vi, title_en, body_vi, body_en, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 'IN_APP', ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          genId('dwn'),
          r.id,
          r.user_id,
          r.seller_id,
          r.product_id,
          r.variant_key,
          nextEpoch,
          currentPrice,
          realStock,
          titleVi,
          titleEn,
          bodyVi,
          bodyEn,
          nowIso
        )
        .run();

      if (Number(insRes?.meta?.changes || 0) === 1) {
        notified += 1;
      }
    }
  }

  return {
    ok: true,
    evaluated,
    notified,
    reset_count: resetCount,
  };
}
