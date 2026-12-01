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

export const LEGACY_ARCHIVED_VOUCHER_IDS = ['v_free_01', 'v_free_02', 'v_disc_01', 'v_disc_02'] as const;

function randomIdSuffix(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const b = new Uint8Array(4);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Xác thực Mã Giảm Giá Sàn (`vouchers`) từ D1 — luôn chặn mã đã tắt và mã vận chuyển cũ.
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
    return { valid: false, error: 'Mã giảm giá không tồn tại hoặc đã ngừng áp dụng.', discountCore: 0, grossAmountCore: gross };
  }

  const now = new Date();
  if (voucher.start_date && new Date(voucher.start_date) > now) {
    return { valid: false, error: 'Mã giảm giá chưa đến thời gian áp dụng.', discountCore: 0, grossAmountCore: gross };
  }
  if (voucher.end_date && new Date(voucher.end_date) < now) {
    return { valid: false, error: 'Mã giảm giá đã hết hạn sử dụng.', discountCore: 0, grossAmountCore: gross };
  }

  const usageLimit = Number(voucher.usage_limit || 0);
  const usageCount = Number(voucher.usage_count || 0);
  if (usageLimit > 0 && usageCount >= usageLimit) {
    return { valid: false, error: 'Mã giảm giá đã hết lượt sử dụng.', discountCore: 0, grossAmountCore: gross };
  }

  const scopeType = String(voucher.scope_type || 'digital_only').toLowerCase();
  if (scopeType === 'digital_only' && input.isPhysical) {
    return { valid: false, error: 'Mã này chỉ áp dụng cho sản phẩm số / giao tức thì.', discountCore: 0, grossAmountCore: gross };
  }
  if (scopeType === 'physical_only' && input.isPhysical === false) {
    return { valid: false, error: 'Mã này chỉ áp dụng cho sản phẩm vật lý.', discountCore: 0, grossAmountCore: gross };
  }
  if (scopeType === 'category' && voucher.target_category && input.productCategory) {
    if (String(voucher.target_category).trim().toLowerCase() !== String(input.productCategory).trim().toLowerCase()) {
      return { valid: false, error: 'Mã này không áp dụng cho ngành hàng của sản phẩm.', discountCore: 0, grossAmountCore: gross };
    }
  }

  const perUserLimit = Math.max(1, Number(voucher.per_user_limit || 1));
  if (input.memberId) {
    const usedByMemberRow = await db
      .prepare(`
        SELECT COUNT(*) AS cnt FROM voucher_redemptions
        WHERE (voucher_id = ? OR UPPER(code) = ?) AND member_id = ?
      `)
      .bind(voucher.id, cleanCode, String(input.memberId))
      .first<{ cnt?: number }>();
    if (Number(usedByMemberRow?.cnt || 0) >= perUserLimit) {
      return {
        valid: false,
        error: `Bạn đã dùng hết ${perUserLimit} lượt áp dụng cho mã "${cleanCode}".`,
        discountCore: 0,
        grossAmountCore: gross,
      };
    }
  }

  // Ngưỡng đơn tối thiểu luôn đối chiếu trên giá GỐC trước khi trừ bất kỳ mã giảm nào
  const minAmt = Math.max(0, Number(voucher.min_order_amount || 0));
  if (gross < minAmt) {
    return {
      valid: false,
      error: `Đơn hàng tối thiểu phải từ ${minAmt.toLocaleString('vi-VN')}đ (giá trước giảm) để áp dụng mã "${cleanCode}".`,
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
    const row = await db
      .prepare('SELECT COALESCE(MAX(slot_no), 0) AS max_slot, COUNT(*) AS cnt FROM voucher_redemptions WHERE (voucher_id = ? OR UPPER(code) = ?) AND member_id = ?')
      .bind(input.voucherId, cleanCode, String(input.memberId))
      .first<{ max_slot?: number; cnt?: number }>();
    const currentCnt = Number(row?.cnt || 0);
    if (currentCnt >= perUserLimit) {
      return { ok: false, error: `Bạn đã dùng hết ${perUserLimit} lượt cho mã "${cleanCode}".` };
    }
    nextSlot = Math.max(currentCnt, Number(row?.max_slot || 0)) + 1;
    if (nextSlot > perUserLimit) {
      return { ok: false, error: `Bạn đã dùng hết ${perUserLimit} lượt cho mã "${cleanCode}".` };
    }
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
    return { ok: false, error: 'Mã giảm giá đã hết lượt sử dụng hoặc không còn hiệu lực.' };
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
    // Rollback usage_count nếu đụng UNIQUE(voucher_id, member_id, slot_no) hoặc UNIQUE(order_id, code)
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
