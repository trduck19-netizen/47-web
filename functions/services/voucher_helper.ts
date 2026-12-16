/**
 * Voucher Helper — Hệ Thống Mã Giảm Giá Hai Tầng (Mã Sàn & Mã Shop, Tối Ưu Sản Phẩm Số)
 *
 * QUY TẮC BẤT BIẾN (Pre-Discount Gross Price Rule):
 * Mọi ngưỡng đơn hàng tối thiểu (`min_order_amount` / `min_order_core`), ngưỡng điểm uy tín
 * 10.000 Core (`MIN_ORDER_CORE_FOR_POSITIVE_TRUST`), và ngưỡng billing đều phải được tính
 * trên GIÁ GỐC TRƯỚC KHI TRỪ MÃ GIẢM GIÁ (`grossAmountCore`).
 */

export interface PlatformVoucherValidationInput {
  code: string;
  memberId?: string | null;
  grossAmountCore: number;
  isPhysical?: boolean;
  productCategory?: string | null;
}

export interface PlatformVoucherValidationResult {
  valid: boolean;
  error?: string;
  voucher?: any;
  discountCore: number;
  grossAmountCore: number;
}

export interface ClaimPlatformVoucherInput {
  voucherId: string;
  code: string;
  orderId: string;
  memberId?: string | null;
  discountAmount: number;
  perUserLimit?: number;
}

export interface PlatformSubsidyLedgerEntry {
  voucherId: string;
  voucherCode: string;
  orderId: string;
  parentOrderId?: string | null;
  orderTable: 'orders' | 'seller_orders' | 'seller_parent_orders';
  buyerMemberId?: string | null;
  sellerId?: string | null;
  platformDiscountCore: number;
  grossAmountCore: number;
  netAmountCore: number;
  note?: string;
}

export interface VoucherPolicyConfig {
  max_active_per_shop: number;
  max_percent_discount: number;
  allow_platform_shop_stacking: boolean;
}

export const DEFAULT_VOUCHER_POLICY: VoucherPolicyConfig = {
  max_active_per_shop: 15,
  max_percent_discount: 80,
  allow_platform_shop_stacking: true,
};

export interface SellerOrderLineItem {
  product_id: string;
  price_core: number;
  quantity?: number;
  shop_category?: string | null;
  is_affiliate?: number;
}

export interface SellerVoucherValidationResult {
  valid: boolean;
  error?: string;
  voucher?: any;
  discountCore: number;
  grossMatchingCore: number;
  matchedProductIds: string[];
}

export const LEGACY_ARCHIVED_VOUCHER_IDS = ['v_free_01', 'v_free_02', 'v_disc_01', 'v_disc_02'] as const;

const HIDDEN_VOUCHER_BLACKLIST = new Set([
  'FREE10',
  'FREE20',
  'FREE50',
  'FREE100',
  'GIAM10',
  'GIAM20',
  'GIAM50',
  'GIAM100',
  'SALE10',
  'SALE20',
  'SALE50',
  'SALE100',
  'VIP100',
  'VIP999',
  'VIP123',
  'TEST12',
  'TEST123',
  'CODE123',
  'VOUCHER',
  'DISCOUNT',
  'PROMO12',
  'PROMO123',
  '123456',
  '12345678',
  'ABCDEF',
  'QWERTY',
]);

function randomIdSuffix(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const b = new Uint8Array(4);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Đọc cấu hình chính sách Mã Giảm Giá toàn sàn từ system_settings.
 */
export async function getVoucherPolicy(db: D1Database): Promise<VoucherPolicyConfig> {
  try {
    const row = await db
      .prepare("SELECT value FROM system_settings WHERE key = 'marketplace_voucher_policy' LIMIT 1")
      .first<{ value?: string }>();
    if (row?.value) {
      const parsed = JSON.parse(row.value);
      return {
        max_active_per_shop: Math.max(1, Math.min(100, Math.round(Number(parsed.max_active_per_shop) || 15))),
        max_percent_discount: Math.max(5, Math.min(90, Math.round(Number(parsed.max_percent_discount) || 80))),
        allow_platform_shop_stacking:
          typeof parsed.allow_platform_shop_stacking === 'boolean' ? parsed.allow_platform_shop_stacking : true,
      };
    }
  } catch {}
  return { ...DEFAULT_VOUCHER_POLICY };
}

export async function saveVoucherPolicy(db: D1Database, input: Partial<VoucherPolicyConfig>): Promise<VoucherPolicyConfig> {
  const current = await getVoucherPolicy(db);
  const next: VoucherPolicyConfig = {
    max_active_per_shop:
      input.max_active_per_shop !== undefined
        ? Math.max(1, Math.min(100, Math.round(Number(input.max_active_per_shop) || 15)))
        : current.max_active_per_shop,
    max_percent_discount:
      input.max_percent_discount !== undefined
        ? Math.max(5, Math.min(90, Math.round(Number(input.max_percent_discount) || 80)))
        : current.max_percent_discount,
    allow_platform_shop_stacking:
      typeof input.allow_platform_shop_stacking === 'boolean'
        ? input.allow_platform_shop_stacking
        : current.allow_platform_shop_stacking,
  };
  await db
    .prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('marketplace_voucher_policy', ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
    `)
    .bind(JSON.stringify(next))
    .run();
  return next;
}

/**
 * Point #7: Kiểm tra quy tắc đặt Mã Ẩn (is_public = 0):
 * - Bắt buộc >= 6 ký tự (6–24)
 * - Cấm mã dễ đoán (FREE100, GIAM50, SALE50, TEST123, ...), toàn số, ký tự lặp hoặc <slug_shop><số>.
 */
export function validateHiddenVoucherCode(
  code: string,
  sellerSlug?: string | null
): { valid: boolean; error?: string } {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').trim();
  if (clean.length < 6 || clean.length > 24) {
    return {
      valid: false,
      error: 'Mã ẩn (Secret Code) bắt buộc tối thiểu 6 ký tự (6–24 ký tự).',
    };
  }
  const stripped = clean.replace(/[_-]/g, '');
  if (/^\d+$/.test(stripped)) {
    return {
      valid: false,
      error: 'Mã ẩn không được chỉ chứa toàn chữ số; hãy kết hợp cả chữ cái và số.',
    };
  }
  if (/^([A-Z0-9])\1+$/.test(stripped)) {
    return {
      valid: false,
      error: 'Mã ẩn quá đơn giản (ký tự lặp lại). Vui lòng đặt mã khó đoán hơn.',
    };
  }
  if (HIDDEN_VOUCHER_BLACKLIST.has(clean) || HIDDEN_VOUCHER_BLACKLIST.has(stripped)) {
    return {
      valid: false,
      error: `Mã "${clean}" nằm trong danh sách mã dễ đoán bị cấm cho chế độ Mã Ẩn.`,
    };
  }
  if (/^(FREE|GIAM|SALE|CODE|PROMO|TEST|VIP)\d{1,4}$/.test(stripped)) {
    return {
      valid: false,
      error: `Mã ẩn "${clean}" quá dễ đoán (dạng từ khóa phổ thông + số). Vui lòng thêm ký tự ngẫu nhiên.`,
    };
  }
  if (sellerSlug) {
    const slugClean = String(sellerSlug).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (slugClean.length >= 2) {
      const slugPlusDigits = new RegExp(`^${slugClean}\\d{0,4}$`);
      if (slugPlusDigits.test(stripped)) {
        return {
          valid: false,
          error: `Mã ẩn "${clean}" trùng quy luật tên shop + số dễ đoán. Hãy đặt mã khác.`,
        };
      }
    }
  }
  return { valid: true };
}

/**
 * Xác thực Mã Giảm Giá Sàn (`vouchers`) từ D1 — luôn chặn mã đã tắt và mã ngoài (platform/discount).
 * Ngưỡng `min_order_amount` được kiểm tra trên `grossAmountCore` (giá trước khi trừ mã).
 */
export async function validatePlatformVoucher(
  db: D1Database,
  input: PlatformVoucherValidationInput
): Promise<PlatformVoucherValidationResult> {
  const cleanCode = String(input.code || '').trim().toUpperCase();
  const gross = Math.max(0, Math.round(Number(input.grossAmountCore) || 0));

  if (!cleanCode) {
    return { valid: false, error: 'Vui lòng cung cấp mã giảm giá.', discountCore: 0, grossAmountCore: gross };
  }

  const voucher = await db
    .prepare(`
      SELECT * FROM vouchers
      WHERE UPPER(TRIM(code)) = ?
        AND is_active = 1
        AND LOWER(COALESCE(voucher_type, 'platform')) IN ('platform', 'discount')
      LIMIT 1
    `)
    .bind(cleanCode)
    .first<any>();

  if (!voucher) {
    return { valid: false, error: 'Mã giảm giá sàn không tồn tại hoặc đã ngừng áp dụng.', discountCore: 0, grossAmountCore: gross };
  }

  const now = new Date();
  if (voucher.start_date && new Date(voucher.start_date) > now) {
    return { valid: false, error: 'Mã giảm giá sàn chưa đến thời gian áp dụng.', discountCore: 0, grossAmountCore: gross };
  }
  if (voucher.end_date && new Date(voucher.end_date) < now) {
    return { valid: false, error: 'Mã giảm giá sàn đã hết hạn sử dụng.', discountCore: 0, grossAmountCore: gross };
  }

  const usageLimit = Number(voucher.usage_limit || 0);
  const usageCount = Number(voucher.usage_count || 0);
  if (usageLimit > 0 && usageCount >= usageLimit) {
    return { valid: false, error: 'Mã giảm giá sàn đã hết lượt sử dụng.', discountCore: 0, grossAmountCore: gross };
  }

  const scopeType = String(voucher.scope_type || 'digital_only').toLowerCase();
  if (scopeType === 'digital_only' && input.isPhysical) {
    return { valid: false, error: 'Mã này chỉ áp dụng cho sản phẩm số / giao tức thì.', discountCore: 0, grossAmountCore: gross };
  }
  if (scopeType === 'physical_only' && input.isPhysical === false) {
    return { valid: false, error: 'Mã này chỉ áp dụng cho sản phẩm vật lý.', discountCore: 0, grossAmountCore: gross };
  }
  if (scopeType === 'category') {
    const targetCat = String(voucher.target_category || '').trim().toLowerCase();
    const prodCat = String(input.productCategory || '').trim().toLowerCase();
    if (!targetCat || !prodCat || targetCat !== prodCat) {
      return { valid: false, error: 'Mã này không áp dụng cho ngành hàng của sản phẩm.', discountCore: 0, grossAmountCore: gross };
    }
  }

  const perUserLimit = Math.max(1, Number(voucher.per_user_limit || 1));
  if (input.memberId) {
    const usedByMemberRow = await db
      .prepare(`
        SELECT COUNT(*) AS cnt FROM voucher_redemptions
        WHERE member_id = ? AND (voucher_id = ? OR UPPER(code) = ?)
      `)
      .bind(String(input.memberId), voucher.id, cleanCode)
      .first<{ cnt?: number }>();
    if (Number(usedByMemberRow?.cnt || 0) >= perUserLimit) {
      return {
        valid: false,
        error: `Bạn đã dùng hết ${perUserLimit} lượt áp dụng cho mã sàn "${cleanCode}".`,
        discountCore: 0,
        grossAmountCore: gross,
      };
    }
  }

  // Ngưỡng đơn tối thiểu luôn đối chiếu trên giá GỐC trước khi trừ bất kỳ mã giảm nào (Point #4)
  const minAmt = Math.max(0, Number(voucher.min_order_amount || 0));
  if (gross < minAmt) {
    return {
      valid: false,
      error: `Đơn hàng tối thiểu phải từ ${minAmt.toLocaleString('vi-VN')} Core (giá trước giảm) để áp dụng mã "${cleanCode}".`,
      discountCore: 0,
      grossAmountCore: gross,
    };
  }

  const dType = String(voucher.discount_type || 'fixed').toLowerCase();
  const dVal = Math.max(0, Number(voucher.discount_value || 0));
  const maxCap = voucher.max_discount_amount ? Math.max(0, Number(voucher.max_discount_amount)) : Infinity;

  let discountCore = 0;
  if (dType === 'percent') {
    discountCore = Math.min(Math.round((gross * dVal) / 100), maxCap, gross);
  } else {
    discountCore = Math.min(dVal, maxCap, gross);
  }

  return {
    valid: true,
    voucher,
    discountCore: Math.max(0, discountCore),
    grossAmountCore: gross,
  };
}

/**
 * Chiếm slot lượt dùng Mã Sàn nguyên tử & chống race condition per_user_limit
 * nhờ UNIQUE INDEX idx_vr_voucher_member_slot(voucher_id, member_id, slot_no).
 */
export async function claimPlatformVoucherSlot(
  db: D1Database,
  input: ClaimPlatformVoucherInput
): Promise<{ ok: boolean; alreadyRedeemed?: boolean; error?: string; usageCount?: number }> {
  const cleanCode = String(input.code || '').trim().toUpperCase();
  const cleanOrderId = String(input.orderId || '').trim();
  const perUserLimit = Math.max(1, Number(input.perUserLimit || 1));

  const existingOrder = await db
    .prepare('SELECT id FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ? LIMIT 1')
    .bind(cleanOrderId, cleanCode)
    .first<any>();
  if (existingOrder) {
    return { ok: true, alreadyRedeemed: true };
  }

  let nextSlot = 1;
  if (input.memberId) {
    const usedRes = await db
      .prepare('SELECT slot_no FROM voucher_redemptions WHERE member_id = ? AND (voucher_id = ? OR UPPER(code) = ?)')
      .bind(String(input.memberId), input.voucherId, cleanCode)
      .all<{ slot_no?: number }>();
    const usedRows = usedRes?.results || [];
    if (usedRows.length >= perUserLimit) {
      return { ok: false, error: `Bạn đã dùng hết ${perUserLimit} lượt cho mã "${cleanCode}".` };
    }
    const usedSlots = new Set<number>(usedRows.map((r) => Number(r.slot_no || 0)));
    let freeSlot = 0;
    for (let s = 1; s <= perUserLimit; s++) {
      if (!usedSlots.has(s)) {
        freeSlot = s;
        break;
      }
    }
    if (freeSlot <= 0) {
      return { ok: false, error: `Bạn đã dùng hết ${perUserLimit} lượt cho mã "${cleanCode}".` };
    }
    nextSlot = freeSlot;
  }

  const nowIso = new Date().toISOString();
  const updRes: any = await db
    .prepare(`
      UPDATE vouchers
      SET usage_count = usage_count + 1
      WHERE id = ? AND is_active = 1
        AND (usage_limit IS NULL OR usage_limit = 0 OR usage_count < usage_limit)
        AND (start_date IS NULL OR start_date = '' OR start_date <= ?)
        AND (end_date IS NULL OR end_date = '' OR end_date >= ?)
    `)
    .bind(input.voucherId, nowIso, nowIso)
    .run();

  if (!updRes || Number(updRes?.meta?.changes || 0) === 0) {
    return { ok: false, error: 'Mã giảm giá sàn đã hết lượt sử dụng hoặc không còn hiệu lực.' };
  }

  const redId = `vred_${Date.now()}_${randomIdSuffix()}`;
  try {
    await db
      .prepare(`
        INSERT INTO voucher_redemptions (id, order_id, code, member_id, discount_amount, voucher_id, slot_no, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `)
      .bind(
        redId,
        cleanOrderId,
        cleanCode,
        input.memberId ? String(input.memberId) : null,
        Math.max(0, Math.round(Number(input.discountAmount) || 0)),
        input.voucherId,
        nextSlot
      )
      .run();
  } catch (err: any) {
    await db
      .prepare('UPDATE vouchers SET usage_count = MAX(0, usage_count - 1) WHERE id = ?')
      .bind(input.voucherId)
      .run()
      .catch(() => {});
    const msg = String(err?.message || '');
    if (msg.includes('UNIQUE') || msg.includes('constraint')) {
      return { ok: false, error: `Bạn đã dùng hết lượt áp dụng cho mã "${cleanCode}" (chống trùng lặp đồng thời).` };
    }
    throw err;
  }

  const vRow = await db
    .prepare('SELECT usage_count FROM vouchers WHERE id = ? LIMIT 1')
    .bind(input.voucherId)
    .first<{ usage_count?: number }>();

  return { ok: true, usageCount: Number(vRow?.usage_count || 1) };
}

export async function releasePlatformVoucherSlot(
  db: D1Database,
  input: { orderId: string; voucherId?: string | null; code: string }
): Promise<boolean> {
  const cleanCode = String(input.code || '').trim().toUpperCase();
  const cleanOrderId = String(input.orderId || '').trim();
  if (!cleanCode || !cleanOrderId) return false;
  try {
    const redRowsRes = await db
      .prepare('SELECT id, voucher_id FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?')
      .bind(cleanOrderId, cleanCode)
      .all<{ id: string; voucher_id?: string | null }>();
    const redRows = redRowsRes?.results || [];
    if (redRows.length === 0) return false;

    const targetVoucherId = String(input.voucherId || redRows[0]?.voucher_id || '').trim();
    const batchStmts: D1PreparedStatement[] = [
      db
        .prepare(`
          SELECT CASE
            WHEN EXISTS (SELECT 1 FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?)
            THEN 1
            ELSE json('{"bad_release_slot')
          END
        `)
        .bind(cleanOrderId, cleanCode),
      db
        .prepare('DELETE FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?')
        .bind(cleanOrderId, cleanCode),
    ];
    if (targetVoucherId) {
      batchStmts.push(
        db
          .prepare('UPDATE vouchers SET usage_count = MAX(0, usage_count - ?) WHERE id = ?')
          .bind(redRows.length, targetVoucherId)
      );
    }
    await db.batch(batchStmts);
    return true;
  } catch {
    return false;
  }
}

export interface ReleasePlatformVoucherAtomicParams {
  parentOrderId: string;
  voucherCode?: string | null;
  voucherId?: string | null;
  /** True when the redemption belonged to a prior checkout before this attempt claimed it */
  skipVoucherDecrement?: boolean;
  /** Already marked released on the attempt — skips voucher table mutations */
  alreadyReleasedAt?: string | null;
  /** Optional payment attempt to guard ownership/status & atomically update/finalize inside the SAME db.batch() */
  attemptId?: string | null;
  ownerToken?: string | null;
  allowedStatuses?: Array<'LOCKED' | 'DEBITED' | 'COMPENSATING'>;
  finalizeCompensated?: boolean;
  lastError?: string | null;
  nowIso?: string;
}

export interface ReleasePlatformVoucherAtomicResult {
  ok: boolean;
  released: boolean;
  lostLease?: boolean;
  alreadyTerminal?: boolean;
  error?: string;
}

/**
 * Atomic platform voucher release (and optional attempt COMPENSATED + parent order PENDING_PAYMENT finalization)
 * executed inside ONE single D1 `db.batch()` transaction (Muse M1):
 * - Verifies attempt ownership (`lease_owner_token`), non-terminal status, and target `vouchers` row existence
 *   via a `NOT NULL` barrier BEFORE any mutation.
 * - Decrements `vouchers.usage_count` strictly by the live `voucher_redemptions` count belonging to `(parentOrderId, code)`
 *   BEFORE deleting those redemption rows in the SAME transaction — eliminating DELETE/UPDATE split-brain.
 * - Marks `voucher_released_at` (and optionally `status='COMPENSATED'` + `seller_parent_orders.status='PENDING_PAYMENT'`)
 *   in the same atomic batch, preserving any existing `compensated_at` wallet refund timestamp.
 */
/**
 * Fail-closed SQLite table existence check:
 * returns false only when sqlite_master has no matching table or SQLite reports "no such table";
 * re-throws transient D1/IO errors instead of swallowing them via `.catch(() => null)`.
 */
export async function hasSqliteTableStrict(db: D1Database, tableName: string): Promise<boolean> {
  try {
    const row = await db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1")
      .bind(tableName)
      .first();
    return Boolean(row);
  } catch (err: any) {
    if (/no such table/i.test(String(err?.message || ''))) return false;
    throw err;
  }
}

export async function releasePlatformVoucherAtomic(
  db: D1Database,
  params: ReleasePlatformVoucherAtomicParams
): Promise<ReleasePlatformVoucherAtomicResult> {
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanCode = String(params.voucherCode || '').trim().toUpperCase();
  const fallbackVoucherId = String(params.voucherId || '').trim() || null;
  const attemptId = params.attemptId ? String(params.attemptId).trim() : null;
  const ownerToken = params.ownerToken ? String(params.ownerToken).trim() : null;
  const allowedStatuses =
    params.allowedStatuses && params.allowedStatuses.length > 0
      ? params.allowedStatuses
      : (['LOCKED', 'COMPENSATING'] as Array<'LOCKED' | 'DEBITED' | 'COMPENSATING'>);
  const finalizeCompensated = Boolean(params.finalizeCompensated);
  const shouldInspectVoucher = Boolean(cleanCode) && !params.skipVoucherDecrement && !params.alreadyReleasedAt;

  let redRows: Array<{ id: string; voucher_id: string | null }> = [];
  const targetVoucherIds: string[] = [];

  if (shouldInspectVoucher) {
    try {
      const redRes = await db
        .prepare('SELECT id, voucher_id FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?')
        .bind(params.parentOrderId, cleanCode)
        .all<{ id: string; voucher_id: string | null }>();
      redRows = redRes?.results || [];
      const seenVids = new Set<string>();
      for (const row of redRows) {
        const vid = String(row.voucher_id || fallbackVoucherId || '').trim();
        if (!vid) {
          return {
            ok: false,
            released: false,
            error: `Missing voucher_id for redemption ${row.id} on order ${params.parentOrderId}`,
          };
        }
        if (!seenVids.has(vid)) {
          seenVids.add(vid);
          targetVoucherIds.push(vid);
        }
      }
      if (targetVoucherIds.length > 0) {
        // Verify vouchers table & target rows exist before any mutation
        const vCheck = await db
          .prepare(`SELECT id FROM vouchers WHERE id IN (${targetVoucherIds.map(() => '?').join(', ')})`)
          .bind(...targetVoucherIds)
          .all<{ id: string }>();
        const foundIds = new Set((vCheck?.results || []).map((r) => String(r.id)));
        const missingVid = targetVoucherIds.find((vid) => !foundIds.has(vid));
        if (missingVid) {
          return {
            ok: false,
            released: false,
            error: `Target voucher ${missingVid} missing for order ${params.parentOrderId}`,
          };
        }
      }
    } catch (err: any) {
      // Fail-closed (Muse #3): ANY query or schema error (including `no such table` on vouchers or voucher_redemptions)
      // when voucher inspection is required MUST abort as retryable instead of stamping voucher_released_at / COMPENSATED.
      return {
        ok: false,
        released: false,
        error: String(err?.message || 'Failed inspecting voucher redemptions'),
      };
    }
  }

  // Fast no-op when called without an attempt and there are no voucher redemptions to release
  if (!attemptId && (!shouldInspectVoucher || redRows.length === 0)) {
    return { ok: true, released: false };
  }

  try {
    const stmts: D1PreparedStatement[] = [];
    const statusPlaceholders = allowedStatuses.map(() => '?').join(', ');
    const shouldStampVoucherReleased =
      Boolean(attemptId) && Boolean(cleanCode) && !params.skipVoucherDecrement;
    const expectVoucherTimestamp =
      Boolean(attemptId) && Boolean(cleanCode) && (!params.skipVoucherDecrement || Boolean(params.alreadyReleasedAt));

    if (attemptId) {
      // Pre-check terminal/lease state to report accurate lostLease/alreadyTerminal even if attempt row missing
      const attRow = await db
        .prepare('SELECT status, lease_owner_token FROM seller_core_payment_attempts WHERE id = ? LIMIT 1')
        .bind(attemptId)
        .first<{ status?: string; lease_owner_token?: string | null }>();
      if (!attRow) {
        return { ok: false, released: false, lostLease: true, error: `Payment attempt ${attemptId} not found` };
      }
      if (attRow.status === 'SETTLED' || attRow.status === 'COMPENSATED') {
        return { ok: false, released: false, lostLease: true, alreadyTerminal: true, error: `Attempt already ${attRow.status}` };
      }
      if (ownerToken && attRow.lease_owner_token && attRow.lease_owner_token !== ownerToken) {
        return { ok: false, released: false, lostLease: true, error: 'Lease ownership lost before voucher release' };
      }

      // Statement 1: Schema-independent in-batch entry barrier (uses `json(...)` abort instead of `SET status = NULL`
      // so tables/mocks without `NOT NULL` on `status` NEVER get poisoned to `status = NULL`, and 0-row attempt matches abort immediately).
      const entryConds: string[] = [
        `EXISTS (
          SELECT 1 FROM seller_core_payment_attempts
          WHERE id = ?
            AND status IN (${statusPlaceholders})
            AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
        )`,
      ];
      const entryBinds: any[] = [attemptId, ...allowedStatuses, ownerToken, ownerToken];

      if (shouldInspectVoucher) {
        if (targetVoucherIds.length > 0) {
          for (const vid of targetVoucherIds) {
            entryConds.push('EXISTS (SELECT 1 FROM vouchers WHERE id = ?)');
            entryBinds.push(vid);
          }
        } else {
          // Guard against TOCTOU redemption appearing after pre-SELECT when redRows was empty
          entryConds.push('NOT EXISTS (SELECT 1 FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?)');
          entryBinds.push(params.parentOrderId, cleanCode);
        }
      }

      stmts.push(
        db
          .prepare(`SELECT CASE WHEN ${entryConds.join(' AND ')} THEN 1 ELSE json('VOUCHER_ENTRY_BARRIER_ABORT') END`)
          .bind(...entryBinds)
      );
    } else if (shouldInspectVoucher && targetVoucherIds.length > 0) {
      // Pre-lock checkout branch without attemptId: still enforce target vouchers existence inside the batch
      const voucherExistsConds = targetVoucherIds.map(() => 'EXISTS (SELECT 1 FROM vouchers WHERE id = ?)');
      stmts.push(
        db
          .prepare(`SELECT CASE WHEN ${voucherExistsConds.join(' AND ')} THEN 1 ELSE json('VOUCHER_MISSING_BARRIER_ABORT') END`)
          .bind(...targetVoucherIds)
      );
    }

    // Statement 2..N: Decrement `vouchers.usage_count` STRICTLY by this order's live redemption count BEFORE DELETE
    if (shouldInspectVoucher && targetVoucherIds.length > 0) {
      for (const vid of targetVoucherIds) {
        stmts.push(
          db
            .prepare(
              `UPDATE vouchers
               SET usage_count = MAX(0, usage_count - (
                 SELECT COUNT(1) FROM voucher_redemptions
                 WHERE order_id = ? AND UPPER(code) = ?
                   AND (voucher_id = ? OR voucher_id IS NULL)
               ))
               WHERE id = ?
                 AND EXISTS (
                   SELECT 1 FROM voucher_redemptions
                   WHERE order_id = ? AND UPPER(code) = ?
                     AND (voucher_id = ? OR voucher_id IS NULL)
                 )`
            )
            .bind(params.parentOrderId, cleanCode, vid, vid, params.parentOrderId, cleanCode, vid)
        );
      }

      // Statement N+1: Delete strictly the order's redemption rows in the SAME atomic batch
      const vidPlaceholders = targetVoucherIds.map(() => '?').join(', ');
      stmts.push(
        db
          .prepare(
            `DELETE FROM voucher_redemptions
             WHERE order_id = ? AND UPPER(code) = ?
               AND (voucher_id IN (${vidPlaceholders}) OR voucher_id IS NULL)`
          )
          .bind(params.parentOrderId, cleanCode, ...targetVoucherIds)
      );
    }

    // Statement N+2: Update attempt state via safe WHERE guard (never writes NULL into status) + restore parent order
    if (attemptId) {
      const voucherRelStamp = shouldStampVoucherReleased ? (params.alreadyReleasedAt || nowIso) : null;
      if (finalizeCompensated) {
        const hasSellerOrdersTable = await hasSqliteTableStrict(db, 'seller_orders');
        const parentRestoreSql = hasSellerOrdersTable
          ? `UPDATE seller_parent_orders
             SET status = CASE
                   WHEN EXISTS (
                     SELECT 1 FROM seller_orders
                     WHERE parent_order_id = seller_parent_orders.id
                       AND UPPER(COALESCE(status, '')) IN ('PAID', 'PROCESSING', 'SHIPPING', 'DELIVERED', 'COMPLETED', 'REPORTED', 'DISPUTED')
                   )
                   THEN 'PARTIALLY_PAID'
                   ELSE 'PENDING_PAYMENT'
                 END,
                 updated_at = ?
             WHERE id = ? AND status = 'PAYING_CORE'
               AND EXISTS (
                 SELECT 1 FROM seller_core_payment_attempts
                 WHERE id = ? AND status = 'COMPENSATED'
                   AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
               )`
          : `UPDATE seller_parent_orders
             SET status = 'PENDING_PAYMENT', updated_at = ?
             WHERE id = ? AND status = 'PAYING_CORE'
               AND EXISTS (
                 SELECT 1 FROM seller_core_payment_attempts
                 WHERE id = ? AND status = 'COMPENSATED'
                   AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
               )`;
        stmts.push(
          db
            .prepare(
              `UPDATE seller_core_payment_attempts
               SET status = 'COMPENSATED',
                   compensated_at = COALESCE(compensated_at, ?),
                   voucher_released_at = COALESCE(voucher_released_at, ?),
                   last_error = COALESCE(?, last_error),
                   updated_at = ?
               WHERE id = ?
                 AND status IN (${statusPlaceholders})
                 AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)`
            )
            .bind(
              nowIso,
              voucherRelStamp,
              params.lastError ? String(params.lastError).slice(0, 500) : null,
              nowIso,
              attemptId,
              ...allowedStatuses,
              ownerToken,
              ownerToken
            ),
          db
            .prepare(parentRestoreSql)
            .bind(nowIso, params.parentOrderId, attemptId, ownerToken, ownerToken)
        );
      } else {
        stmts.push(
          db
            .prepare(
              `UPDATE seller_core_payment_attempts
               SET voucher_released_at = COALESCE(voucher_released_at, ?),
                   updated_at = ?
               WHERE id = ? AND status IN (${statusPlaceholders})
                 AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)`
            )
            .bind(voucherRelStamp, nowIso, attemptId, ...allowedStatuses, ownerToken, ownerToken)
        );
      }
    }

    // Final Statement (Muse §1 / Koda §2 A2): Decisive branch-exact post-condition INSIDE the SAME db.batch()
    // so 0-row updates or mid-batch invariant violations roll back 100% atomically without relying on a fallible post-commit read.
    const exitConds: string[] = [];
    const exitBinds: any[] = [];
    if (attemptId) {
      if (finalizeCompensated) {
        exitConds.push(
          `EXISTS (
            SELECT 1 FROM seller_core_payment_attempts
            WHERE id = ?
              AND status = 'COMPENSATED'
              AND compensated_at IS NOT NULL
              AND (? = 0 OR voucher_released_at IS NOT NULL)
              AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
          )`
        );
        exitBinds.push(attemptId, expectVoucherTimestamp ? 1 : 0, ownerToken, ownerToken);
      } else {
        exitConds.push(
          `EXISTS (
            SELECT 1 FROM seller_core_payment_attempts
            WHERE id = ?
              AND status IN (${statusPlaceholders})
              AND (? = 0 OR voucher_released_at IS NOT NULL)
              AND (? IS NULL OR lease_owner_token IS NULL OR lease_owner_token = ?)
          )`
        );
        exitBinds.push(attemptId, ...allowedStatuses, expectVoucherTimestamp ? 1 : 0, ownerToken, ownerToken);
      }
    }
    if (shouldInspectVoucher) {
      exitConds.push('NOT EXISTS (SELECT 1 FROM voucher_redemptions WHERE order_id = ? AND UPPER(code) = ?)');
      exitBinds.push(params.parentOrderId, cleanCode);
    }
    if (exitConds.length > 0) {
      stmts.push(
        db
          .prepare(`SELECT CASE WHEN ${exitConds.join(' AND ')} THEN 1 ELSE json('VOUCHER_EXIT_INVARIANT_ABORT') END`)
          .bind(...exitBinds)
      );
    }

    if (stmts.length > 0) {
      await db.batch(stmts);
    }

    return { ok: true, released: shouldInspectVoucher && redRows.length > 0 };
  } catch (err: any) {
    const errMsg = String(err?.message || 'Atomic voucher release failed');
    if (attemptId) {
      const recheck = await db
        .prepare('SELECT status, lease_owner_token FROM seller_core_payment_attempts WHERE id = ? LIMIT 1')
        .bind(attemptId)
        .first<{ status?: string; lease_owner_token?: string | null }>()
        .catch(() => null);
      if (
        recheck &&
        (recheck.status === 'SETTLED' ||
          recheck.status === 'COMPENSATED' ||
          (ownerToken && recheck.lease_owner_token && recheck.lease_owner_token !== ownerToken))
      ) {
        return {
          ok: false,
          released: false,
          lostLease: true,
          alreadyTerminal: recheck.status === 'SETTLED' || recheck.status === 'COMPENSATED',
          error: 'Lease lost or attempt already finalized during atomic voucher release',
        };
      }
    }
    return { ok: false, released: false, error: errMsg };
  }
}

/**
 * Xác thực Mã Giảm Giá Shop (`seller_vouchers`) cho 1 danh sách sản phẩm trong gian hàng:
 * - Bắt buộc `admin_status = 'APPROVED'` và `is_active = 1`.
 * - Hỗ trợ: `starts_at <= now <= expires_at`, `per_user_limit`, `first_shop_order_only`,
 *   `min_qty`, `scope_mode` (`ALL_SHOP` | `SHOP_CATEGORY` | `SPECIFIC_PRODUCTS`).
 * - Mọi ngưỡng `min_order_core` kiểm tra trên GIÁ GỐC TRƯỚC GIẢM (`grossMatchingCore`).
 */
export async function validateSellerVoucherForItems(
  db: D1Database,
  input: {
    sellerId: string;
    code: string;
    memberId?: string | null;
    items: SellerOrderLineItem[];
  }
): Promise<SellerVoucherValidationResult> {
  const cleanCode = String(input.code || '').trim().toUpperCase();
  if (!cleanCode) {
    return { valid: false, error: 'Thiếu mã giảm giá shop.', discountCore: 0, grossMatchingCore: 0, matchedProductIds: [] };
  }

  const vRow = await db
    .prepare(`
      SELECT * FROM seller_vouchers
      WHERE seller_id = ? AND UPPER(TRIM(code)) = ?
      LIMIT 1
    `)
    .bind(input.sellerId, cleanCode)
    .first<any>()
    .catch(() => null);

  if (!vRow) {
    return {
      valid: false,
      error: `Mã giảm giá "${cleanCode}" không tồn tại trong gian hàng này.`,
      discountCore: 0,
      grossMatchingCore: 0,
      matchedProductIds: [],
    };
  }

  const adminStatus = String(vRow.admin_status || 'PENDING').toUpperCase();
  if (adminStatus !== 'APPROVED') {
    return {
      valid: false,
      error:
        adminStatus === 'PENDING'
          ? `Mã "${cleanCode}" đang chờ Admin phê duyệt nên chưa thể áp dụng.`
          : `Mã "${cleanCode}" đã bị Admin khóa hoặc từ chối áp dụng.`,
      discountCore: 0,
      grossMatchingCore: 0,
      matchedProductIds: [],
    };
  }

  if (Number(vRow.is_active || 0) !== 1) {
    return {
      valid: false,
      error: `Mã giảm giá "${cleanCode}" hiện đang tạm dừng bởi gian hàng.`,
      discountCore: 0,
      grossMatchingCore: 0,
      matchedProductIds: [],
    };
  }

  if (Number(vRow.used_count || 0) >= Number(vRow.usage_limit || 0)) {
    return {
      valid: false,
      error: `Mã giảm giá "${cleanCode}" đã hết lượt sử dụng.`,
      discountCore: 0,
      grossMatchingCore: 0,
      matchedProductIds: [],
    };
  }

  const nowMs = Date.now();
  if (vRow.starts_at) {
    const startMs = Date.parse(vRow.starts_at);
    if (!Number.isNaN(startMs) && startMs > nowMs) {
      return {
        valid: false,
        error: `Mã "${cleanCode}" chưa đến khung giờ áp dụng.`,
        discountCore: 0,
        grossMatchingCore: 0,
        matchedProductIds: [],
      };
    }
  }
  if (vRow.expires_at) {
    const expMs = Date.parse(vRow.expires_at);
    if (!Number.isNaN(expMs) && expMs < nowMs) {
      return {
        valid: false,
        error: `Mã giảm giá "${cleanCode}" đã hết hạn.`,
        discountCore: 0,
        grossMatchingCore: 0,
        matchedProductIds: [],
      };
    }
  }

  // Kiểm tra giới hạn lượt/tài khoản
  const perUserLimit = Math.max(1, Number(vRow.per_user_limit || 1));
  if (input.memberId) {
    const usedRow = await db
      .prepare(`
        SELECT COUNT(*) AS cnt FROM seller_voucher_redemptions
        WHERE voucher_id = ? AND member_id = ? AND status = 'ACTIVE'
      `)
      .bind(vRow.id, String(input.memberId))
      .first<{ cnt?: number }>()
      .catch(() => null);
    if (Number(usedRow?.cnt || 0) >= perUserLimit) {
      return {
        valid: false,
        error: `Bạn đã sử dụng hết ${perUserLimit} lượt cho mã shop "${cleanCode}".`,
        discountCore: 0,
        grossMatchingCore: 0,
        matchedProductIds: [],
      };
    }

    // Kiểm tra khách hàng mới của shop (`first_shop_order_only = 1`)
    if (Number(vRow.first_shop_order_only || 0) === 1) {
      const prevOrder = await db
        .prepare(`
          SELECT id FROM seller_orders
          WHERE seller_id = ? AND buyer_member_id = ?
            AND status IN ('PAID', 'PROCESSING', 'DELIVERED', 'COMPLETED')
            AND deleted_at IS NULL
          LIMIT 1
        `)
        .bind(input.sellerId, String(input.memberId))
        .first<any>()
        .catch(() => null);
      if (prevOrder) {
        return {
          valid: false,
          error: `Mã "${cleanCode}" chỉ dành cho khách hàng mua lần đầu tại gian hàng này.`,
          discountCore: 0,
          grossMatchingCore: 0,
          matchedProductIds: [],
        };
      }
    }
  }

  // Lọc các item hợp lệ theo phạm vi (không áp cho hàng Affiliate)
  const scopeMode = String(vRow.scope_mode || 'ALL_SHOP').toUpperCase();
  let targetProdIds: string[] = [];
  if (scopeMode === 'SPECIFIC_PRODUCTS' && vRow.target_product_ids_json) {
    try {
      const parsed = JSON.parse(vRow.target_product_ids_json);
      if (Array.isArray(parsed)) targetProdIds = parsed.map((x) => String(x));
    } catch {}
  }
  const targetShopCat = String(vRow.target_shop_category || '').trim().toLowerCase();

  const eligibleItems = (input.items || []).filter((it) => {
    if (Number(it.is_affiliate || 0) === 1) return false;
    if (scopeMode === 'SPECIFIC_PRODUCTS') {
      return targetProdIds.includes(String(it.product_id));
    }
    if (scopeMode === 'SHOP_CATEGORY' && targetShopCat) {
      return String(it.shop_category || '').trim().toLowerCase() === targetShopCat;
    }
    return true;
  });

  if (eligibleItems.length === 0) {
    return {
      valid: false,
      error: `Mã "${cleanCode}" không áp dụng cho sản phẩm bạn đang chọn.`,
      discountCore: 0,
      grossMatchingCore: 0,
      matchedProductIds: [],
    };
  }

  let matchingQty = 0;
  let grossMatchingCore = 0;
  const matchedProductIds: string[] = [];
  for (const it of eligibleItems) {
    const q = Math.max(1, Math.round(Number(it.quantity) || 1));
    matchingQty += q;
    grossMatchingCore += Math.max(0, Math.round(Number(it.price_core) || 0)) * q;
    matchedProductIds.push(String(it.product_id));
  }

  const minQty = Math.max(1, Number(vRow.min_qty || 1));
  if (matchingQty < minQty) {
    return {
      valid: false,
      error: `Cần mua tối thiểu ${minQty} sản phẩm hợp lệ để dùng mã combo "${cleanCode}".`,
      discountCore: 0,
      grossMatchingCore,
      matchedProductIds,
    };
  }

  // Ngưỡng đơn tối thiểu tính trên GIÁ GỐC trước giảm (Point #4)
  const minOrderCore = Math.max(0, Number(vRow.min_order_core || 0));
  if (grossMatchingCore < minOrderCore) {
    return {
      valid: false,
      error: `Đơn tối thiểu ${minOrderCore.toLocaleString('vi-VN')} Core (giá trước giảm) mới áp dụng được mã "${cleanCode}".`,
      discountCore: 0,
      grossMatchingCore,
      matchedProductIds,
    };
  }

  let discountCore = 0;
  if (String(vRow.discount_type || 'FIXED').toUpperCase() === 'PERCENT') {
    const rawPct = Math.floor((grossMatchingCore * Number(vRow.discount_value || 0)) / 100);
    discountCore =
      vRow.max_discount_core && Number(vRow.max_discount_core) > 0
        ? Math.min(rawPct, Number(vRow.max_discount_core))
        : rawPct;
  } else {
    discountCore = Math.max(0, Number(vRow.discount_value || 0));
  }

  // Bảo vệ giá thanh toán cuối tối thiểu >= 1 Core trên mỗi dòng hàng hợp lệ
  const minRetain = Math.min(matchingQty, grossMatchingCore - 1 >= 0 ? matchingQty : 0);
  discountCore = Math.max(0, Math.min(Math.max(0, grossMatchingCore - Math.max(1, minRetain)), discountCore));

  return {
    valid: true,
    voucher: vRow,
    discountCore,
    grossMatchingCore,
    matchedProductIds,
  };
}

/**
 * Chiếm slot lượt dùng Mã Shop nguyên tử + chống race per_user_limit bằng UNIQUE INDEX idx_svr_voucher_member_slot.
 */
export async function claimSellerVoucherSlot(
  db: D1Database,
  input: {
    voucherId: string;
    code: string;
    sellerId: string;
    memberId: string;
    orderId: string;
    parentOrderId?: string | null;
    discountCore: number;
    perUserLimit?: number;
  }
): Promise<{ ok: boolean; alreadyClaimed?: boolean; error?: string }> {
  const cleanCode = String(input.code || '').trim().toUpperCase();
  const perUserLimit = Math.max(1, Number(input.perUserLimit || 1));

  const existing = await db
    .prepare("SELECT id FROM seller_voucher_redemptions WHERE order_id = ? AND voucher_id = ? AND status = 'ACTIVE' LIMIT 1")
    .bind(input.orderId, input.voucherId)
    .first<any>()
    .catch(() => null);
  if (existing) {
    return { ok: true, alreadyClaimed: true };
  }

  const slotRes = await db
    .prepare(`
      SELECT slot_no
      FROM seller_voucher_redemptions
      WHERE voucher_id = ? AND member_id = ? AND status = 'ACTIVE'
    `)
    .bind(input.voucherId, input.memberId)
    .all<{ slot_no?: number }>()
    .catch(() => ({ results: [] as Array<{ slot_no?: number }> }));

  const slotRows = slotRes?.results || [];
  if (slotRows.length >= perUserLimit) {
    return { ok: false, error: `Bạn đã dùng hết ${perUserLimit} lượt áp dụng cho mã shop "${cleanCode}".` };
  }
  const usedSlots = new Set<number>(slotRows.map((r) => Number(r.slot_no || 0)));
  let nextSlot = 0;
  for (let s = 1; s <= perUserLimit; s++) {
    if (!usedSlots.has(s)) {
      nextSlot = s;
      break;
    }
  }
  if (nextSlot <= 0) {
    return { ok: false, error: `Bạn đã dùng hết ${perUserLimit} lượt áp dụng cho mã shop "${cleanCode}".` };
  }

  const updRes: any = await db
    .prepare(`
      UPDATE seller_vouchers
      SET used_count = used_count + 1
      WHERE id = ? AND is_active = 1 AND admin_status = 'APPROVED' AND used_count < usage_limit
    `)
    .bind(input.voucherId)
    .run();

  if (!updRes || Number(updRes?.meta?.changes || 0) === 0) {
    return { ok: false, error: `Mã giảm giá "${cleanCode}" vừa hết lượt hoặc đã ngừng hoạt động.` };
  }

  const redId = `svred_${Date.now().toString(36)}_${randomIdSuffix()}`;
  try {
    await db
      .prepare(`
        INSERT INTO seller_voucher_redemptions (
          id, voucher_id, voucher_code, seller_id, member_id, order_id, parent_order_id,
          discount_core, slot_no, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))
      `)
      .bind(
        redId,
        input.voucherId,
        cleanCode,
        input.sellerId,
        input.memberId,
        input.orderId,
        input.parentOrderId || null,
        Math.max(0, Math.round(Number(input.discountCore) || 0)),
        nextSlot
      )
      .run();
  } catch (err: any) {
    await db
      .prepare('UPDATE seller_vouchers SET used_count = MAX(0, used_count - 1) WHERE id = ?')
      .bind(input.voucherId)
      .run()
      .catch(() => {});
    const msg = String(err?.message || '');
    if (msg.includes('UNIQUE') || msg.includes('constraint')) {
      return { ok: false, error: `Bạn đã đạt giới hạn lượt dùng mã "${cleanCode}" (chống gửi trùng đồng thời).` };
    }
    throw err;
  }

  return { ok: true };
}

/**
 * Hoàn lại slot & lượt dùng Mã Shop khi đơn PENDING_PAYMENT quá hạn 15 phút bị hủy / rollback.
 */
export async function releaseSellerVoucherRedemptionsByOrder(db: D1Database, orderId: string): Promise<void> {
  if (!orderId) return;
  try {
    const activeRows = await db
      .prepare(`
        SELECT id, voucher_id FROM seller_voucher_redemptions
        WHERE (order_id = ? OR parent_order_id = ?) AND status = 'ACTIVE'
      `)
      .bind(orderId, orderId)
      .all<{ id: string; voucher_id: string }>();

    for (const r of activeRows?.results || []) {
      const upd: any = await db
        .prepare("UPDATE seller_voucher_redemptions SET status = 'RELEASED' WHERE id = ? AND status = 'ACTIVE'")
        .bind(r.id)
        .run();
      if (Number(upd?.meta?.changes || 0) === 1) {
        await db
          .prepare('UPDATE seller_vouchers SET used_count = MAX(0, used_count - 1) WHERE id = ?')
          .bind(r.voucher_id)
          .run()
          .catch(() => {});
      }
    }
  } catch {}
}

/**
 * Ghi sổ cái trợ giá Mã Sàn vào bảng `platform_voucher_ledger` (Point #6).
 * Mỗi đơn hàng dùng Mã Sàn đều ghi 1 dòng tường minh để đối soát ngân sách Sàn.
 */
export async function recordPlatformVoucherSubsidy(
  db: D1Database,
  entry: PlatformSubsidyLedgerEntry
): Promise<{ recorded: boolean; id?: string }> {
  const discountCore = Math.max(0, Math.round(Number(entry.platformDiscountCore) || 0));
  if (discountCore <= 0 || !entry.voucherCode || !entry.orderId) {
    return { recorded: false };
  }
  const ledgerId = `pvl_${Date.now().toString(36)}_${randomIdSuffix()}`;
  await db
    .prepare(`
      INSERT OR IGNORE INTO platform_voucher_ledger (
        id, voucher_id, voucher_code, order_id, parent_order_id, order_table,
        buyer_member_id, seller_id, platform_discount_core, gross_amount_core, net_amount_core, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `)
    .bind(
      ledgerId,
      entry.voucherId,
      String(entry.voucherCode).trim().toUpperCase(),
      entry.orderId,
      entry.parentOrderId || null,
      entry.orderTable,
      entry.buyerMemberId || null,
      entry.sellerId || null,
      discountCore,
      Math.max(0, Math.round(Number(entry.grossAmountCore) || 0)),
      Math.max(0, Math.round(Number(entry.netAmountCore) || 0)),
      entry.note || `Trợ giá Mã Sàn ${entry.voucherCode} cho đơn ${entry.orderId}`
    )
    .run();

  return { recorded: true, id: ledgerId };
}
