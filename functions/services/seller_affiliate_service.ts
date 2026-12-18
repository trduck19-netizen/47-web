import { computeSha256 } from './mission_service';
import { getMarketplaceConfig } from './marketplace_service';
import { secureRandomFloat } from './secure_random';

export type AffiliateSettlementMode = 'SUPPLIER_DIRECT' | 'RESELLER_DIRECT';
export type AffiliateSettlementStatus = 'OWED' | 'MARKED_PAID' | 'CONFIRMED' | 'DISPUTED' | 'VOIDED';

export interface SellerAffiliatePartnershipRecord {
  id: string;
  supplier_seller_id: string;
  reseller_seller_id: string;
  status: 'PENDING' | 'PENDING_ADMIN' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'REVOKED';
  api_key_hash: string;
  api_key_prefix: string;
  settlement_mode?: AffiliateSettlementMode;
  reseller_credit_limit_vnd?: number;
  open_reseller_debt_vnd?: number;
  open_supplier_commission_owed_vnd?: number;
  settlement_paused?: number;
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
  // Join fields
  supplier_name?: string;
  reseller_name?: string;
  reseller_owner_id?: string;
  supplier_owner_id?: string;
}

export interface SellerAffiliateListingRecord {
  id: string;
  partnership_id: string;
  supplier_seller_id: string;
  reseller_seller_id: string;
  supplier_product_id: string;
  reseller_product_id: string;
  markup_type: 'PERCENT' | 'FIXED';
  markup_value: number;
  price_mode: 'FORMULA' | 'LOCKED';
  locked_price: number | null;
  show_supplier: number;
  status: 'ACTIVE' | 'HIDDEN' | 'OUT_OF_STOCK' | 'SUPPLIER_DISABLED';
  price_warning: string | null;
  created_at: string;
  updated_at: string;
  // Product info
  product_name?: string;
  cover_url?: string;
  base_price?: number;
  selling_price?: number;
}

export interface Financial3WaySplit {
  basePrice: number;
  sellingPrice: number;
  markupAmount: number;
  discountAmount: number;
  commissionAmount: number;
  platformFee: number;
  feeRatePct: number;
  supplierPayout: number;
  resellerPayout: number;
  shippingFee: number;
  isMapEnforced: boolean;
  mapPrice?: number;
}

/**
 * Hash pairwise affiliate key with SHA-256
 */
export async function hashPairShopKey(rawKey: string): Promise<string> {
  return await computeSha256(rawKey.trim());
}

/**
 * Generate pairwise key for Supplier - Reseller partnership (Group 1)
 * Format: wcg_shop_<32 hex chars>
 * Raw key is shown ONCE only; D1 stores only the SHA-256 hash
 */
export async function generatePairShopApiKey(): Promise<{
  rawKey: string;
  keyHash: string;
  keyPrefix: string;
}> {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex32 = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const rawKey = `wcg_shop_${hex32}`;
  const keyHash = await hashPairShopKey(rawKey);
  const keyPrefix = `wcg_shop_${hex32.substring(0, 4)}••••${hex32.substring(hex32.length - 4)}`;

  return { rawKey, keyHash, keyPrefix };
}

/**
 * Shared helper for both Supplier approval (approve.ts) and Admin approval (/api/admin/affiliate):
 * Generates a new wcg_shop_* key pair, transitions partnership to APPROVED, and clears revoked_at.
 */
export async function approvePartnershipAndIssueKey(
  db: D1Database,
  partnershipId: string
): Promise<{ rawKey: string; keyHash: string; keyPrefix: string }> {
  const { rawKey, keyHash, keyPrefix } = await generatePairShopApiKey();
  await db
    .prepare(`
      UPDATE seller_affiliate_partnerships
      SET status = 'APPROVED',
          api_key_hash = ?,
          api_key_prefix = ?,
          one_time_raw_key = ?,
          revoked_at = NULL,
          updated_at = datetime('now')
      WHERE id = ?
    `)
    .bind(keyHash, keyPrefix, rawKey, partnershipId)
    .run();

  return { rawKey, keyHash, keyPrefix };
}

/**
 * Authenticate access via pairwise store key (Groups 1 & 5)
 * Key grants read-only access solely to shared products of the issuing supplier
 */
export async function verifyPairShopAccess(
  db: D1Database,
  rawKey: string,
  targetSupplierId?: string
): Promise<{
  authorized: boolean;
  status?: number;
  error?: string;
  partnership?: SellerAffiliatePartnershipRecord;
}> {
  const cleanKey = (rawKey || '').trim();
  if (!cleanKey.startsWith('wcg_shop_')) {
    return { authorized: false, status: 401, error: 'Invalid store API key format.' };
  }

  const keyHash = await hashPairShopKey(cleanKey);
  const partnership = await db
    .prepare(`
      SELECT sap.*, 
             s_sup.name as supplier_name,
             s_res.name as reseller_name
      FROM seller_affiliate_partnerships sap
      LEFT JOIN sellers s_sup ON sap.supplier_seller_id = s_sup.id
      LEFT JOIN sellers s_res ON sap.reseller_seller_id = s_res.id
      WHERE sap.api_key_hash = ? LIMIT 1
    `)
    .bind(keyHash)
    .first<SellerAffiliatePartnershipRecord>();

  if (!partnership) {
    return { authorized: false, status: 401, error: 'Store API key is invalid or does not exist.' };
  }

  if (partnership.status === 'REVOKED') {
    return { authorized: false, status: 401, error: 'This API key has been revoked by the Supplier.' };
  }

  if (partnership.status !== 'APPROVED') {
    return { authorized: false, status: 403, error: 'Partnership between the two stores has not been approved.' };
  }

  const mConfig = await getMarketplaceConfig(db);
  if (!mConfig.affiliate_enabled) {
    return { authorized: false, status: 403, error: 'Inter-shop reselling is temporarily disabled by administrators.' };
  }

  // Key grants read access strictly to the issuing Supplier
  if (targetSupplierId && partnership.supplier_seller_id !== targetSupplierId) {
    return { authorized: false, status: 403, error: 'This API key can only access products belonging to the issuing Supplier.' };
  }

  // Dynamic rate limit from Admin Config (default 600 requests/min/pairwise key)
  const rateLimitRpm = Math.max(10, Number(mConfig.affiliate_rate_limit_rpm) || 600);
  const keyPrefix = partnership.api_key_prefix || (cleanKey.substring(0, 13) + '••••' + cleanKey.substring(cleanKey.length - 4));
  const recentCallsRes = await db
    .prepare(`
      SELECT COUNT(*) as recent_calls 
      FROM seller_affiliate_call_logs 
      WHERE key_prefix = ? AND created_at >= datetime('now', '-1 minute')
    `)
    .bind(keyPrefix)
    .first<{ recent_calls: number }>();

  if (recentCallsRes && Number(recentCallsRes.recent_calls) >= rateLimitRpm) {
    await logAffiliateCall(db, {
      partnershipId: partnership.id,
      callerSellerId: partnership.reseller_seller_id,
      keyPrefix,
      endpoint: '/api/seller/affiliate/catalog',
      method: 'GET',
      statusCode: 429,
    });
    return {
      authorized: false,
      status: 429,
      error: `Rate limit of ${rateLimitRpm} requests/min exceeded for this inter-shop key. Please retry shortly.`,
    };
  }

  return { authorized: true, partnership };
}

/**
 * Calculate 3-way revenue split per approved formula (Group 4):
 * - Buyer pays P = base_price + markup (>= 0)
 * - Platform fee F = 5% (digital) / 2% (physical) × base_price
 * - Commission H = supplier-defined % × base_price
 * - Wholesale discount D = supplier-defined % × base_price
 * - Supplier receives = base_price - D - F - H
 * - Reseller receives = markup + H + D
 * - Platform receives = F
 * - Exact sum invariant: Supplier + Reseller + Platform == P
 */
export function calculate3WaySplit(params: {
  basePrice: number;
  markupType: 'PERCENT' | 'FIXED';
  markupValue: number;
  discountPct: number;
  commissionPct: number;
  isPhysical: boolean;
  shippingFee?: number;
  mapPrice?: number;
  lockedPrice?: number | null;
  priceMode?: 'FORMULA' | 'LOCKED';
  digitalFeePct?: number;
  physicalFeePct?: number;
}): Financial3WaySplit {
  const {
    basePrice,
    markupType,
    markupValue,
    discountPct,
    commissionPct,
    isPhysical,
    shippingFee = 0,
    mapPrice = 0,
    lockedPrice,
    priceMode = 'FORMULA',
    digitalFeePct,
    physicalFeePct,
  } = params;

  // 1. Calculate reseller markup
  let rawMarkup = 0;
  if (markupType === 'PERCENT') {
    rawMarkup = Math.round(basePrice * (Math.max(0, markupValue) / 100));
  } else {
    rawMarkup = Math.max(0, Math.round(markupValue));
  }

  // 2. Calculate retail price by pricing mode
  let sellingPrice = basePrice + rawMarkup;
  let isMapEnforced = false;

  if (priceMode === 'LOCKED' && lockedPrice && lockedPrice > 0) {
    sellingPrice = lockedPrice;
    rawMarkup = Math.max(0, sellingPrice - basePrice);
  }

  // 3. Enforce Minimum Advertised Price (MAP) if configured by Supplier
  if (mapPrice > 0 && sellingPrice < mapPrice) {
    sellingPrice = mapPrice;
    rawMarkup = Math.max(0, sellingPrice - basePrice);
    isMapEnforced = true;
  }

  // 4. Compute wholesale discount & commission on base price
  const discountAmount = Math.round(basePrice * (Math.max(0, discountPct) / 100));
  const commissionAmount = Math.round(basePrice * (Math.max(0, commissionPct) / 100));

  // 5. Dynamic platform fee from Admin Config (default 5% digital / 2% physical)
  const appliedFeePct = isPhysical
    ? (typeof physicalFeePct === 'number' && Number.isFinite(physicalFeePct) ? Math.min(50, Math.max(0, physicalFeePct)) : 2)
    : (typeof digitalFeePct === 'number' && Number.isFinite(digitalFeePct) ? Math.min(50, Math.max(0, digitalFeePct)) : 5);
  const feeRate = appliedFeePct / 100;
  const platformFee = Math.round(basePrice * feeRate);

  // 6. Supplier payout: base_price - discount - platformFee - commission
  // Clamp to non-negative if discount/commission exceeds base price
  const supplierPayout = Math.max(0, basePrice - discountAmount - platformFee - commissionAmount);

  // 7. Reseller payout: markup + commission + discount
  // Adjust rounding delta so sum equals sellingPrice exactly
  const resellerPayout = sellingPrice - platformFee - supplierPayout;

  return {
    basePrice,
    sellingPrice,
    markupAmount: rawMarkup,
    discountAmount,
    commissionAmount,
    platformFee,
    feeRatePct: appliedFeePct,
    supplierPayout,
    resellerPayout,
    shippingFee: Math.max(0, Number(shippingFee) || 0),
    isMapEnforced,
    mapPrice,
  };
}

export const calculateAffiliateOrderSplit = calculate3WaySplit;

export interface DirectAffiliateSplitResult {
  sellingPriceVnd: number;
  wholesalePriceVnd: number;
  commissionVnd: number;
  platformFeeVnd: number;
  supplierPayoutVnd: number;
  resellerPayoutVnd: number;
  basePrice: number;
  sellingPrice: number;
  markupAmount: number;
  discountAmount: number;
  commissionAmount: number;
  platformFee: number;
  feeRatePct: number;
  supplierPayout: number;
  resellerPayout: number;
  shippingFee: number;
  isMapEnforced: boolean;
}

/**
 * Compute Inter-Shop order split with Platform Wallet ON or OFF (0% Platform Fee):
 * - When `!platformWalletEnabled`: `platformFeeVnd = 0` and guarantees `supplierPayoutVnd + resellerPayoutVnd === sellingPriceVnd`.
 * - When `platformWalletEnabled`: delegates directly to `calculateAffiliateOrderSplit` (`calculate3WaySplit`).
 */
export function computeDirectAffiliateSplit(args: {
  sellingPriceVnd: number;
  wholesalePriceVnd: number;
  commissionRatePct: number;
  platformWalletEnabled: boolean;
  platformFeePct?: number;
}): DirectAffiliateSplitResult {
  const sellingPriceVnd = Math.max(0, Math.round(Number(args.sellingPriceVnd) || 0));
  const wholesalePriceVnd = Math.max(0, Math.round(Number(args.wholesalePriceVnd) || 0));
  const commissionRatePct = Math.max(0, Math.min(90, Number(args.commissionRatePct) || 0));

  if (!args.platformWalletEnabled) {
    const commissionVnd = Math.round(wholesalePriceVnd * (commissionRatePct / 100));
    const supplierPayoutVnd = Math.max(0, wholesalePriceVnd - commissionVnd);
    const resellerPayoutVnd = sellingPriceVnd - supplierPayoutVnd;
    const markupAmount = Math.max(0, sellingPriceVnd - wholesalePriceVnd);
    return {
      sellingPriceVnd,
      wholesalePriceVnd,
      commissionVnd,
      platformFeeVnd: 0,
      supplierPayoutVnd,
      resellerPayoutVnd,
      basePrice: wholesalePriceVnd,
      sellingPrice: sellingPriceVnd,
      markupAmount,
      discountAmount: 0,
      commissionAmount: commissionVnd,
      platformFee: 0,
      feeRatePct: 0,
      supplierPayout: supplierPayoutVnd,
      resellerPayout: resellerPayoutVnd,
      shippingFee: 0,
      isMapEnforced: false,
    };
  }

  if (sellingPriceVnd <= 0) {
    return {
      sellingPriceVnd: 0,
      wholesalePriceVnd,
      commissionVnd: 0,
      platformFeeVnd: 0,
      supplierPayoutVnd: 0,
      resellerPayoutVnd: 0,
      basePrice: wholesalePriceVnd,
      sellingPrice: 0,
      markupAmount: 0,
      discountAmount: 0,
      commissionAmount: 0,
      platformFee: 0,
      feeRatePct: 0,
      supplierPayout: 0,
      resellerPayout: 0,
      shippingFee: 0,
      isMapEnforced: false,
    };
  }

  const feePct =
    typeof args.platformFeePct === 'number' && Number.isFinite(args.platformFeePct)
      ? Math.min(50, Math.max(0, args.platformFeePct))
      : 5;
  const legacy = calculateAffiliateOrderSplit({
    basePrice: wholesalePriceVnd,
    markupType: 'FIXED',
    markupValue: Math.max(0, sellingPriceVnd - wholesalePriceVnd),
    discountPct: 0,
    commissionPct: commissionRatePct,
    isPhysical: false,
    priceMode: 'LOCKED',
    lockedPrice: sellingPriceVnd,
    digitalFeePct: feePct,
    physicalFeePct: feePct,
  });

  return {
    sellingPriceVnd: legacy.sellingPrice,
    wholesalePriceVnd,
    commissionVnd: legacy.commissionAmount,
    platformFeeVnd: legacy.platformFee,
    supplierPayoutVnd: legacy.supplierPayout,
    resellerPayoutVnd: legacy.resellerPayout,
    basePrice: legacy.basePrice,
    sellingPrice: legacy.sellingPrice,
    markupAmount: legacy.markupAmount,
    discountAmount: legacy.discountAmount,
    commissionAmount: legacy.commissionAmount,
    platformFee: legacy.platformFee,
    feeRatePct: legacy.feeRatePct,
    supplierPayout: legacy.supplierPayout,
    resellerPayout: legacy.resellerPayout,
    shippingFee: legacy.shippingFee,
    isMapEnforced: legacy.isMapEnforced,
  };
}

/**
 * Build D1 statements recording two-way settlement ledger (`seller_affiliate_settlements`)
 * directly inside the order settlement `db.batch()` (guarded by `changes() = 1` on `seller_orders`).
 */
export function buildDirectAffiliateSettlementStatements(
  db: any,
  args: {
    orderId: string;
    orderCode: string;
    partnershipId: string;
    supplierSellerId: string;
    resellerSellerId: string;
    settlementMode: AffiliateSettlementMode;
    grossAmountVnd: number;
    supplierPayoutVnd: number;
    resellerPayoutVnd: number;
    paymentChannel: string;
  }
): any[] {
  const orderId = String(args.orderId || '').trim();
  const orderCode = String(args.orderCode || '').trim();
  const partnershipId = String(args.partnershipId || '').trim();
  const supplierSellerId = String(args.supplierSellerId || '').trim();
  const resellerSellerId = String(args.resellerSellerId || '').trim();
  if (!orderId || !partnershipId || !supplierSellerId || !resellerSellerId) {
    return [];
  }

  const mode: AffiliateSettlementMode =
    args.settlementMode === 'RESELLER_DIRECT' ? 'RESELLER_DIRECT' : 'SUPPLIER_DIRECT';
  const grossAmountVnd = Math.max(0, Math.round(Number(args.grossAmountVnd) || 0));
  const supplierPayoutVnd = Math.round(Number(args.supplierPayoutVnd) || 0);
  const resellerPayoutVnd = Math.round(Number(args.resellerPayoutVnd) || 0);
  const paymentChannel = String(args.paymentChannel || '').trim();
  const settlementId = `sas_${orderId}`;

  if (mode === 'SUPPLIER_DIRECT') {
    if (resellerPayoutVnd < 0) return [];
    const settlementAmountVnd = Math.max(0, resellerPayoutVnd);
    return [
      db
        .prepare(`
          INSERT OR IGNORE INTO seller_affiliate_settlements (
            id, order_id, order_code, partnership_id, supplier_seller_id, reseller_seller_id,
            settlement_mode, debtor_seller_id, creditor_seller_id,
            gross_amount_vnd, settlement_amount_vnd, payment_channel, status,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'SUPPLIER_DIRECT', ?, ?, ?, ?, ?, 'OWED', datetime('now'), datetime('now'))
        `)
        .bind(
          settlementId,
          orderId,
          orderCode,
          partnershipId,
          supplierSellerId,
          resellerSellerId,
          supplierSellerId,
          resellerSellerId,
          grossAmountVnd,
          settlementAmountVnd,
          paymentChannel
        ),
      db
        .prepare(`
          UPDATE seller_affiliate_partnerships
          SET open_supplier_commission_owed_vnd = open_supplier_commission_owed_vnd + ?,
              updated_at = datetime('now')
          WHERE id = ? AND changes() = 1
        `)
        .bind(settlementAmountVnd, partnershipId),
    ];
  }

  // RESELLER_DIRECT: credit was atomically reserved at checkout -> record OWED ledger row only without re-adding open_reseller_debt_vnd
  if (supplierPayoutVnd < 0) return [];
  const settlementAmountVnd = Math.max(0, supplierPayoutVnd);
  return [
    db
      .prepare(`
        INSERT OR IGNORE INTO seller_affiliate_settlements (
          id, order_id, order_code, partnership_id, supplier_seller_id, reseller_seller_id,
          settlement_mode, debtor_seller_id, creditor_seller_id,
          gross_amount_vnd, settlement_amount_vnd, payment_channel, status,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'RESELLER_DIRECT', ?, ?, ?, ?, ?, 'OWED', datetime('now'), datetime('now'))
      `)
      .bind(
        settlementId,
        orderId,
        orderCode,
        partnershipId,
        supplierSellerId,
        resellerSellerId,
        resellerSellerId,
        supplierSellerId,
        grossAmountVnd,
        settlementAmountVnd,
        paymentChannel
      ),
  ];
}

export async function updatePartnershipSettlementPolicy(
  db: any,
  args: {
    partnershipId: string;
    supplierSellerId: string;
    settlementMode?: AffiliateSettlementMode;
    resellerCreditLimitVnd?: number;
    settlementPaused?: boolean;
  }
): Promise<{
  ok: boolean;
  success: boolean;
  status: number;
  code?: string;
  error?: string;
  partnership?: any;
}> {
  const partnershipId = String(args.partnershipId || '').trim();
  const supplierSellerId = String(args.supplierSellerId || '').trim();
  if (!partnershipId || !supplierSellerId) {
    return { ok: false, success: false, status: 400, code: 'MISSING_PARAMS', error: 'Missing partnership ID or supplier ID.' };
  }

  const existing = await db
    .prepare('SELECT * FROM seller_affiliate_partnerships WHERE id = ? LIMIT 1')
    .bind(partnershipId)
    .first();
  if (!existing) {
    return { ok: false, success: false, status: 404, code: 'PARTNERSHIP_NOT_FOUND', error: 'Partnership not found.' };
  }
  if (String(existing.supplier_seller_id || '') !== supplierSellerId) {
    return { ok: false, success: false, status: 403, code: 'FORBIDDEN_SUPPLIER_ONLY', error: 'Only the Supplier can update settlement policy.' };
  }

  const updates: string[] = [];
  const binds: any[] = [];

  if (args.settlementMode !== undefined) {
    if (args.settlementMode !== 'SUPPLIER_DIRECT' && args.settlementMode !== 'RESELLER_DIRECT') {
      return { ok: false, success: false, status: 400, code: 'INVALID_SETTLEMENT_MODE', error: 'Settlement mode must be SUPPLIER_DIRECT or RESELLER_DIRECT.' };
    }
    updates.push('settlement_mode = ?');
    binds.push(args.settlementMode);
  }

  if (args.resellerCreditLimitVnd !== undefined) {
    const limitVal = Number(args.resellerCreditLimitVnd);
    if (!Number.isInteger(limitVal) || limitVal < 0 || limitVal > 1_000_000_000) {
      return {
        ok: false,
        success: false,
        status: 400,
        code: 'INVALID_CREDIT_LIMIT',
        error: 'Credit limit must be an integer between 0 and 1,000,000,000 VND.',
      };
    }
    updates.push('reseller_credit_limit_vnd = ?');
    binds.push(limitVal);
  }

  if (args.settlementPaused !== undefined) {
    if (typeof args.settlementPaused !== 'boolean') {
      return { ok: false, success: false, status: 400, code: 'INVALID_SETTLEMENT_PAUSED', error: 'settlement_paused must be a boolean.' };
    }
    updates.push('settlement_paused = ?');
    binds.push(args.settlementPaused ? 1 : 0);
  }

  if (updates.length === 0) {
    return { ok: false, success: false, status: 400, code: 'NO_CHANGES', error: 'No valid configuration fields provided to update.' };
  }

  updates.push("updated_at = datetime('now')");
  binds.push(partnershipId, supplierSellerId);

  await db
    .prepare(`UPDATE seller_affiliate_partnerships SET ${updates.join(', ')} WHERE id = ? AND supplier_seller_id = ?`)
    .bind(...binds)
    .run();

  const updated = await db
    .prepare(`
      SELECT id, supplier_seller_id, reseller_seller_id, status, api_key_prefix,
             settlement_mode, reseller_credit_limit_vnd, open_reseller_debt_vnd,
             open_supplier_commission_owed_vnd, settlement_paused, created_at, updated_at, revoked_at
      FROM seller_affiliate_partnerships
      WHERE id = ? LIMIT 1
    `)
    .bind(partnershipId)
    .first();

  return { ok: true, success: true, status: 200, partnership: updated };
}

export async function listSellerAffiliateSettlements(
  db: any,
  args: {
    sellerId?: string;
    role?: 'all' | 'debtor' | 'creditor';
    status?: string;
    partnershipId?: string;
    limit?: number;
    offset?: number;
  }
): Promise<{
  items: any[];
  summary: {
    total_owed_to_me_vnd: number;
    total_i_owe_vnd: number;
    pending_confirm_count: number;
    confirmed_total_vnd: number;
  };
}> {
  const sellerId = String(args.sellerId || '').trim();
  const role = args.role === 'debtor' || args.role === 'creditor' ? args.role : 'all';
  const statusFilter = String(args.status || '').trim().toUpperCase();
  const partnershipId = String(args.partnershipId || '').trim();
  const limit = Math.min(200, Math.max(1, Math.round(Number(args.limit) || 50)));
  const offset = Math.max(0, Math.round(Number(args.offset) || 0));

  const itemWhere: string[] = ['1=1'];
  const itemBinds: any[] = [];
  if (sellerId) {
    if (role === 'debtor') {
      itemWhere.push('sas.debtor_seller_id = ?');
      itemBinds.push(sellerId);
    } else if (role === 'creditor') {
      itemWhere.push('sas.creditor_seller_id = ?');
      itemBinds.push(sellerId);
    } else {
      itemWhere.push('(sas.debtor_seller_id = ? OR sas.creditor_seller_id = ?)');
      itemBinds.push(sellerId, sellerId);
    }
  }
  if (partnershipId) {
    itemWhere.push('sas.partnership_id = ?');
    itemBinds.push(partnershipId);
  }
  if (statusFilter && statusFilter !== 'ALL') {
    itemWhere.push('sas.status = ?');
    itemBinds.push(statusFilter);
  }

  const itemsSql = `
    SELECT sas.*,
           s_sup.name AS supplier_name,
           s_res.name AS reseller_name,
           s_debt.name AS debtor_name,
           s_cred.name AS creditor_name
    FROM seller_affiliate_settlements sas
    LEFT JOIN sellers s_sup ON sas.supplier_seller_id = s_sup.id
    LEFT JOIN sellers s_res ON sas.reseller_seller_id = s_res.id
    LEFT JOIN sellers s_debt ON sas.debtor_seller_id = s_debt.id
    LEFT JOIN sellers s_cred ON sas.creditor_seller_id = s_cred.id
    WHERE ${itemWhere.join(' AND ')}
    ORDER BY sas.created_at DESC, sas.id DESC
    LIMIT ? OFFSET ?
  `;

  const sumWhere: string[] = ['1=1'];
  const sumBinds: any[] = [];
  if (sellerId) {
    sumWhere.push('(debtor_seller_id = ? OR creditor_seller_id = ?)');
    sumBinds.push(sellerId, sellerId);
  }
  if (partnershipId) {
    sumWhere.push('partnership_id = ?');
    sumBinds.push(partnershipId);
  }

  const summarySql = sellerId
    ? `
      SELECT
        COALESCE(SUM(CASE WHEN creditor_seller_id = ? AND status IN ('OWED', 'MARKED_PAID', 'DISPUTED') THEN settlement_amount_vnd ELSE 0 END), 0) AS total_owed_to_me_vnd,
        COALESCE(SUM(CASE WHEN debtor_seller_id = ? AND status IN ('OWED', 'MARKED_PAID', 'DISPUTED') THEN settlement_amount_vnd ELSE 0 END), 0) AS total_i_owe_vnd,
        COALESCE(SUM(CASE WHEN creditor_seller_id = ? AND status = 'MARKED_PAID' THEN 1 ELSE 0 END), 0) AS pending_confirm_count,
        COALESCE(SUM(CASE WHEN (creditor_seller_id = ? OR debtor_seller_id = ?) AND status = 'CONFIRMED' THEN settlement_amount_vnd ELSE 0 END), 0) AS confirmed_total_vnd
      FROM seller_affiliate_settlements
      WHERE ${sumWhere.join(' AND ')}
    `
    : `
      SELECT
        COALESCE(SUM(CASE WHEN status IN ('OWED', 'MARKED_PAID', 'DISPUTED') THEN settlement_amount_vnd ELSE 0 END), 0) AS total_owed_to_me_vnd,
        COALESCE(SUM(CASE WHEN status IN ('OWED', 'MARKED_PAID', 'DISPUTED') THEN settlement_amount_vnd ELSE 0 END), 0) AS total_i_owe_vnd,
        COALESCE(SUM(CASE WHEN status = 'MARKED_PAID' THEN 1 ELSE 0 END), 0) AS pending_confirm_count,
        COALESCE(SUM(CASE WHEN status = 'CONFIRMED' THEN settlement_amount_vnd ELSE 0 END), 0) AS confirmed_total_vnd
      FROM seller_affiliate_settlements
      WHERE ${sumWhere.join(' AND ')}
    `;

  const summaryAllBinds = sellerId
    ? [sellerId, sellerId, sellerId, sellerId, sellerId, ...sumBinds]
    : sumBinds;

  const [itemsRes, sumRow] = await Promise.all([
    db.prepare(itemsSql).bind(...itemBinds, limit, offset).all(),
    db.prepare(summarySql).bind(...summaryAllBinds).first(),
  ]);

  return {
    items: (itemsRes as any)?.results || [],
    summary: {
      total_owed_to_me_vnd: Number((sumRow as any)?.total_owed_to_me_vnd || 0),
      total_i_owe_vnd: Number((sumRow as any)?.total_i_owe_vnd || 0),
      pending_confirm_count: Number((sumRow as any)?.pending_confirm_count || 0),
      confirmed_total_vnd: Number((sumRow as any)?.confirmed_total_vnd || 0),
    },
  };
}

export async function markAffiliateSettlementPaid(
  db: any,
  args: {
    settlementId: string;
    actorSellerId: string;
    paymentReference: string;
    paymentNote?: string;
  }
): Promise<{
  ok: boolean;
  success: boolean;
  status: number;
  code?: string;
  error?: string;
  settlement?: any;
}> {
  const settlementId = String(args.settlementId || '').trim();
  const actorSellerId = String(args.actorSellerId || '').trim();
  const paymentReference = String(args.paymentReference || '').trim();
  const paymentNote = String(args.paymentNote || '').trim();

  if (!settlementId || !actorSellerId) {
    return { ok: false, success: false, status: 400, code: 'MISSING_PARAMS', error: 'Missing settlement ID or store ID.' };
  }
  if (!paymentReference) {
    return { ok: false, success: false, status: 400, code: 'PAYMENT_REFERENCE_REQUIRED', error: 'Please enter a payment reference.' };
  }

  const existing = await db
    .prepare('SELECT * FROM seller_affiliate_settlements WHERE id = ? LIMIT 1')
    .bind(settlementId)
    .first();
  if (!existing) {
    return { ok: false, success: false, status: 404, code: 'SETTLEMENT_NOT_FOUND', error: 'Settlement record not found.' };
  }
  if (String(existing.debtor_seller_id || '') !== actorSellerId) {
    return { ok: false, success: false, status: 403, code: 'FORBIDDEN_DEBTOR_ONLY', error: 'Only the debtor may mark this settlement as paid.' };
  }
  if (existing.status !== 'OWED' && existing.status !== 'DISPUTED') {
    return {
      ok: false,
      success: false,
      status: 409,
      code: 'INVALID_STATUS_TRANSITION',
      error: `Settlement is in status ${existing.status} and cannot be marked paid.`,
    };
  }

  try {
    await db.batch([
      db
        .prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM seller_affiliate_settlements
              WHERE id = ? AND debtor_seller_id = ? AND status IN ('OWED', 'DISPUTED')
            )
            THEN 1
            ELSE json('{"bad_invariant')
          END
        `)
        .bind(settlementId, actorSellerId),
      db
        .prepare(`
          UPDATE seller_affiliate_settlements
          SET status = 'MARKED_PAID',
              payment_reference = ?,
              payment_note = ?,
              marked_paid_at = datetime('now'),
              marked_paid_by = ?,
              updated_at = datetime('now')
          WHERE id = ? AND debtor_seller_id = ? AND status IN ('OWED', 'DISPUTED')
        `)
        .bind(paymentReference, paymentNote, actorSellerId, settlementId, actorSellerId),
      db
        .prepare(`
          SELECT CASE
            WHEN changes() = 1
              AND EXISTS (
                SELECT 1 FROM seller_affiliate_settlements
                WHERE id = ? AND debtor_seller_id = ? AND status = 'MARKED_PAID' AND marked_paid_by = ?
              )
            THEN 1
            ELSE json('{"bad_invariant')
          END
        `)
        .bind(settlementId, actorSellerId, actorSellerId),
    ]);
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (/malformed JSON|bad_invariant/i.test(msg)) {
      return { ok: false, success: false, status: 409, code: 'CONCURRENT_CONFLICT', error: 'Settlement status changed concurrently. Please reload.' };
    }
    throw err;
  }

  const updated = await db
    .prepare('SELECT * FROM seller_affiliate_settlements WHERE id = ? LIMIT 1')
    .bind(settlementId)
    .first();
  return { ok: true, success: true, status: 200, settlement: updated };
}

export async function confirmAffiliateSettlementPaid(
  db: any,
  args: {
    settlementId: string;
    actorSellerId: string;
    note?: string;
  }
): Promise<{
  ok: boolean;
  success: boolean;
  status: number;
  code?: string;
  error?: string;
  settlement?: any;
}> {
  const settlementId = String(args.settlementId || '').trim();
  const actorSellerId = String(args.actorSellerId || '').trim();
  const note = String(args.note || '').trim();

  if (!settlementId || !actorSellerId) {
    return { ok: false, success: false, status: 400, code: 'MISSING_PARAMS', error: 'Missing settlement ID or store ID.' };
  }

  const existing = await db
    .prepare('SELECT * FROM seller_affiliate_settlements WHERE id = ? LIMIT 1')
    .bind(settlementId)
    .first();
  if (!existing) {
    return { ok: false, success: false, status: 404, code: 'SETTLEMENT_NOT_FOUND', error: 'Settlement record not found.' };
  }
  if (String(existing.creditor_seller_id || '') !== actorSellerId) {
    return { ok: false, success: false, status: 403, code: 'FORBIDDEN_CREDITOR_ONLY', error: 'Only the creditor may confirm receipt.' };
  }
  if (!['OWED', 'MARKED_PAID', 'DISPUTED'].includes(String(existing.status || ''))) {
    return {
      ok: false,
      success: false,
      status: 409,
      code: 'INVALID_STATUS_TRANSITION',
      error: `Settlement is in status ${existing.status} and cannot be confirmed.`,
    };
  }

  const debtCol =
    existing.settlement_mode === 'RESELLER_DIRECT'
      ? 'open_reseller_debt_vnd'
      : 'open_supplier_commission_owed_vnd';
  const amountVnd = Math.max(0, Math.round(Number(existing.settlement_amount_vnd || 0)));

  try {
    await db.batch([
      db
        .prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM seller_affiliate_settlements
              WHERE id = ? AND creditor_seller_id = ? AND status IN ('OWED', 'MARKED_PAID', 'DISPUTED')
            )
              AND EXISTS (SELECT 1 FROM seller_affiliate_partnerships WHERE id = ?)
            THEN 1
            ELSE json('{"bad_invariant')
          END
        `)
        .bind(settlementId, actorSellerId, existing.partnership_id),
      db
        .prepare(`
          UPDATE seller_affiliate_settlements
          SET status = 'CONFIRMED',
              confirmed_at = datetime('now'),
              confirmed_by = ?,
              payment_note = CASE WHEN ? != '' THEN ? ELSE payment_note END,
              updated_at = datetime('now')
          WHERE id = ? AND creditor_seller_id = ? AND status IN ('OWED', 'MARKED_PAID', 'DISPUTED')
        `)
        .bind(actorSellerId, note, note, settlementId, actorSellerId),
      db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
      db
        .prepare(`
          UPDATE seller_affiliate_partnerships
          SET ${debtCol} = MAX(0, ${debtCol} - ?),
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .bind(amountVnd, existing.partnership_id),
      db
        .prepare(`
          SELECT CASE
            WHEN changes() = 1
              AND EXISTS (
                SELECT 1 FROM seller_affiliate_settlements
                WHERE id = ? AND status = 'CONFIRMED' AND confirmed_by = ?
              )
            THEN 1
            ELSE json('{"bad_invariant')
          END
        `)
        .bind(settlementId, actorSellerId),
    ]);
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (/malformed JSON|bad_invariant/i.test(msg)) {
      return { ok: false, success: false, status: 409, code: 'CONCURRENT_CONFLICT', error: 'Settlement status changed concurrently. Please reload.' };
    }
    throw err;
  }

  const updated = await db
    .prepare('SELECT * FROM seller_affiliate_settlements WHERE id = ? LIMIT 1')
    .bind(settlementId)
    .first();
  return { ok: true, success: true, status: 200, settlement: updated };
}

export async function disputeOrVoidAffiliateSettlement(
  db: any,
  args: {
    settlementId: string;
    action: 'DISPUTE' | 'VOID';
    actorId: string;
    isAdmin: boolean;
    reason: string;
  }
): Promise<{
  ok: boolean;
  success: boolean;
  status: number;
  code?: string;
  error?: string;
  settlement?: any;
}> {
  const settlementId = String(args.settlementId || '').trim();
  const actorId = String(args.actorId || '').trim();
  const reason = String(args.reason || '').trim();

  if (!settlementId || !actorId) {
    return { ok: false, success: false, status: 400, code: 'MISSING_PARAMS', error: 'Missing settlement ID or actor ID.' };
  }
  if (!reason) {
    return { ok: false, success: false, status: 400, code: 'REASON_REQUIRED', error: 'Please provide a reason for disputing or voiding this settlement.' };
  }

  const existing = await db
    .prepare('SELECT * FROM seller_affiliate_settlements WHERE id = ? LIMIT 1')
    .bind(settlementId)
    .first();
  if (!existing) {
    return { ok: false, success: false, status: 404, code: 'SETTLEMENT_NOT_FOUND', error: 'Settlement record not found.' };
  }

  if (args.action === 'DISPUTE') {
    const isParticipant =
      String(existing.debtor_seller_id || '') === actorId ||
      String(existing.creditor_seller_id || '') === actorId;
    if (!isParticipant && !args.isAdmin) {
      return { ok: false, success: false, status: 403, code: 'FORBIDDEN_PARTICIPANT_ONLY', error: 'You are not a party to this settlement.' };
    }
    if (!['OWED', 'MARKED_PAID'].includes(String(existing.status || ''))) {
      return {
        ok: false,
        success: false,
        status: 409,
        code: 'INVALID_STATUS_TRANSITION',
        error: `Cannot dispute settlement in status ${existing.status}.`,
      };
    }

    try {
      await db.batch([
        db
          .prepare(`
            SELECT CASE
              WHEN EXISTS (
                SELECT 1 FROM seller_affiliate_settlements
                WHERE id = ? AND status IN ('OWED', 'MARKED_PAID')
              )
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `)
          .bind(settlementId),
        db
          .prepare(`
            UPDATE seller_affiliate_settlements
            SET status = 'DISPUTED',
                payment_note = ?,
                updated_at = datetime('now')
            WHERE id = ? AND status IN ('OWED', 'MARKED_PAID')
          `)
          .bind(reason, settlementId),
        db
          .prepare(`
            SELECT CASE
              WHEN changes() = 1
                AND EXISTS (
                  SELECT 1 FROM seller_affiliate_settlements WHERE id = ? AND status = 'DISPUTED'
                )
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `)
          .bind(settlementId),
      ]);
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (/malformed JSON|bad_invariant/i.test(msg)) {
        return { ok: false, success: false, status: 409, code: 'CONCURRENT_CONFLICT', error: 'Settlement status changed concurrently.' };
      }
      throw err;
    }

    const updated = await db
      .prepare('SELECT * FROM seller_affiliate_settlements WHERE id = ? LIMIT 1')
      .bind(settlementId)
      .first();
    return { ok: true, success: true, status: 200, settlement: updated };
  }

  // VOID (Admin-only)
  if (!args.isAdmin) {
    return { ok: false, success: false, status: 403, code: 'FORBIDDEN_ADMIN_ONLY', error: 'Only administrators can void (VOID) a settlement.' };
  }
  if (!['OWED', 'MARKED_PAID', 'DISPUTED'].includes(String(existing.status || ''))) {
    return {
      ok: false,
      success: false,
      status: 409,
      code: 'INVALID_STATUS_TRANSITION',
      error: `Cannot void settlement in status ${existing.status}.`,
    };
  }

  const debtCol =
    existing.settlement_mode === 'RESELLER_DIRECT'
      ? 'open_reseller_debt_vnd'
      : 'open_supplier_commission_owed_vnd';
  const amountVnd = Math.max(0, Math.round(Number(existing.settlement_amount_vnd || 0)));

  try {
    await db.batch([
      db
        .prepare(`
          SELECT CASE
            WHEN EXISTS (
              SELECT 1 FROM seller_affiliate_settlements
              WHERE id = ? AND status IN ('OWED', 'MARKED_PAID', 'DISPUTED')
            )
              AND EXISTS (SELECT 1 FROM seller_affiliate_partnerships WHERE id = ?)
            THEN 1
            ELSE json('{"bad_invariant')
          END
        `)
        .bind(settlementId, existing.partnership_id),
      db
        .prepare(`
          UPDATE seller_affiliate_settlements
          SET status = 'VOIDED',
              payment_note = ?,
              updated_at = datetime('now')
          WHERE id = ? AND status IN ('OWED', 'MARKED_PAID', 'DISPUTED')
        `)
        .bind(reason, settlementId),
      db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
      db
        .prepare(`
          UPDATE seller_affiliate_partnerships
          SET ${debtCol} = MAX(0, ${debtCol} - ?),
              updated_at = datetime('now')
          WHERE id = ?
        `)
        .bind(amountVnd, existing.partnership_id),
      db
        .prepare(`
          SELECT CASE
            WHEN changes() = 1
              AND EXISTS (
                SELECT 1 FROM seller_affiliate_settlements WHERE id = ? AND status = 'VOIDED'
              )
            THEN 1
            ELSE json('{"bad_invariant')
          END
        `)
        .bind(settlementId),
    ]);
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    if (/malformed JSON|bad_invariant/i.test(msg)) {
      return { ok: false, success: false, status: 409, code: 'CONCURRENT_CONFLICT', error: 'Settlement status changed concurrently.' };
    }
    throw err;
  }

  const updated = await db
    .prepare('SELECT * FROM seller_affiliate_settlements WHERE id = ? LIMIT 1')
    .bind(settlementId)
    .first();
  return { ok: true, success: true, status: 200, settlement: updated };
}

/**
 * Log inter-shop affiliate API call (Group 5)
 */
export async function logAffiliateCall(
  db: D1Database,
  params: {
    partnershipId?: string;
    callerSellerId?: string;
    keyPrefix?: string;
    endpoint: string;
    method: string;
    ipAddress?: string;
    statusCode: number;
    responseTimeMs?: number;
  }
) {
  try {
    const id = `acl_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO seller_affiliate_call_logs (
          id, partnership_id, caller_seller_id, key_prefix, endpoint, method, ip_address, status_code, response_time_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      `)
      .bind(
        id,
        params.partnershipId || null,
        params.callerSellerId || null,
        params.keyPrefix || null,
        params.endpoint,
        params.method,
        params.ipAddress || null,
        params.statusCode,
        params.responseTimeMs || 0
      )
      .run()
      .catch(() => {});
  } catch (e) {
    console.warn('[logAffiliateCall error]', e);
  }
}

/**
 * Sync pricing and stock status from Supplier to linked reseller listings (Group 3)
 */
export async function syncAffiliatePriceAndStock(
  db: D1Database,
  supplierProductId: string,
  changeType: 'PRICE_CHANGE' | 'STOCK_CHANGE' | 'STATUS_CHANGE' | 'RESELL_PARAM_CHANGE',
  details?: {
    newBasePrice?: number;
    newMapPrice?: number;
    newStock?: number;
    isDeleted?: boolean;
    isDisabled?: boolean;
    autoPauseOnLoss?: boolean;
    digitalFeePct?: number;
    physicalFeePct?: number;
  }
): Promise<{ affectedCount: number; antiLossPausedCount?: number }> {
  try {
    // 1. Find all reseller listings linked to this Supplier product
    const listings = await db
      .prepare(`
        SELECT sal.*,
               sp_orig.price_core as origin_price,
               sp_orig.resell_map_price as origin_map,
               sp_orig.resell_discount_pct as origin_discount_pct,
               sp_orig.resell_commission_pct as origin_commission_pct,
               sp_orig.product_type as origin_product_type
        FROM seller_affiliate_listings sal
        JOIN seller_products sp_orig ON sal.supplier_product_id = sp_orig.id
        WHERE sal.supplier_product_id = ?
      `)
      .bind(supplierProductId)
      .all<any>();

    const rows = listings.results || [];
    if (rows.length === 0) return { affectedCount: 0, antiLossPausedCount: 0 };

    const mConfig = await getMarketplaceConfig(db);
    const autoPauseOnLoss = typeof details?.autoPauseOnLoss === 'boolean'
      ? details.autoPauseOnLoss
      : mConfig.affiliate_auto_pause_on_loss;
    const digitalFeePct = typeof details?.digitalFeePct === 'number'
      ? details.digitalFeePct
      : mConfig.affiliate_digital_fee_pct;
    const physicalFeePct = typeof details?.physicalFeePct === 'number'
      ? details.physicalFeePct
      : mConfig.affiliate_physical_fee_pct;

    let affectedCount = 0;
    let antiLossPausedCount = 0;
    const nowIso = new Date().toISOString();

    for (const item of rows) {
      if (changeType === 'STATUS_CHANGE' && (details?.isDeleted || details?.isDisabled)) {
        // Supplier paused or deleted -> hide reseller listing
        await db
          .prepare(`
            UPDATE seller_affiliate_listings
            SET status = 'SUPPLIER_DISABLED', updated_at = ?
            WHERE id = ?
          `)
          .bind(nowIso, item.id)
          .run()
          .catch(() => {});

        await db
          .prepare(`
            UPDATE seller_products
            SET status = 'PAUSED', updated_at = ?
            WHERE id = ?
          `)
          .bind(nowIso, item.reseller_product_id)
          .run()
          .catch(() => {});

        affectedCount++;
      } else if (changeType === 'STOCK_CHANGE') {
        // Stock changed: newStock === 0 -> OUT_OF_STOCK; newStock > 0 when OUT_OF_STOCK -> restore ACTIVE
        const newStock = details?.newStock ?? 0;
        const newStatus = newStock > 0 ? 'ACTIVE' : 'OUT_OF_STOCK';

        await db
          .prepare(`
            UPDATE seller_affiliate_listings
            SET status = ?, updated_at = ?
            WHERE id = ? AND status IN ('ACTIVE', 'OUT_OF_STOCK') AND COALESCE(price_warning, '') != 'ANTI_LOSS_PAUSED'
          `)
          .bind(newStatus, nowIso, item.id)
          .run()
          .catch(() => {});

        affectedCount++;
      } else if (changeType === 'PRICE_CHANGE' || changeType === 'RESELL_PARAM_CHANGE') {
        if (
          item.status === 'SUPPLIER_DISABLED' ||
          item.status === 'ADMIN_SUSPENDED' ||
          (item.status === 'HIDDEN' && item.price_warning !== 'ANTI_LOSS_PAUSED')
        ) {
          continue;
        }
        const basePrice = Number(details?.newBasePrice ?? item.origin_price) || 0;
        if (basePrice <= 0) continue;

        const mapPrice = Number(details?.newMapPrice ?? item.origin_map) || 0;
        const isPhysical = String(item.origin_product_type || '').toLowerCase() === 'physical';
        const split = calculate3WaySplit({
          basePrice,
          markupType: item.markup_type === 'FIXED' ? 'FIXED' : 'PERCENT',
          markupValue: Number(item.markup_value) || 0,
          discountPct: Number(item.origin_discount_pct) || 0,
          commissionPct: Number(item.origin_commission_pct) || 0,
          isPhysical,
          mapPrice,
          priceMode: item.price_mode === 'LOCKED' ? 'LOCKED' : 'FORMULA',
          lockedPrice: item.locked_price !== null && item.locked_price !== undefined ? Number(item.locked_price) : null,
          digitalFeePct,
          physicalFeePct,
        });

        if (item.price_mode === 'FORMULA') {
          const isLoss = split.resellerPayout < 0 || split.sellingPrice < basePrice;
          const nextWarning = isLoss ? (autoPauseOnLoss ? 'ANTI_LOSS_PAUSED' : `WARNING: Selling price (${split.sellingPrice.toLocaleString('en-US')} VND) is below cost or has negative margin.`) : null;
          const nextListingStatus = isLoss && autoPauseOnLoss
            ? 'HIDDEN'
            : (item.price_warning === 'ANTI_LOSS_PAUSED' && item.status === 'HIDDEN' ? 'ACTIVE' : item.status);

          if (isLoss && autoPauseOnLoss) antiLossPausedCount++;

          await db
            .prepare(`
              UPDATE seller_products
              SET price_core = ?, updated_at = ?
              WHERE id = ?
            `)
            .bind(split.sellingPrice, nowIso, item.reseller_product_id)
            .run()
            .catch(() => {});

          await db
            .prepare(`
              UPDATE seller_affiliate_listings
              SET status = ?, price_warning = ?, updated_at = ?
              WHERE id = ?
            `)
            .bind(nextListingStatus, nextWarning, nowIso, item.id)
            .run()
            .catch(() => {});

          affectedCount++;
        } else if (item.price_mode === 'LOCKED') {
          // Price-lock mode: check base price > locked selling price, negative margin, or MAP violation
          const lockedPrice = Number(item.locked_price) || 0;
          const isLoss = basePrice > lockedPrice || split.resellerPayout < 0;
          const isBelowMap = mapPrice > 0 && lockedPrice > 0 && lockedPrice < mapPrice;

          let warning: string | null = null;
          let nextListingStatus = item.status;

          if (isLoss) {
            if (autoPauseOnLoss) {
              warning = 'ANTI_LOSS_PAUSED';
              nextListingStatus = 'HIDDEN';
              antiLossPausedCount++;
            } else {
              warning = `WARNING: Supplier base price (${basePrice.toLocaleString('en-US')} VND) exceeded locked selling price (${lockedPrice.toLocaleString('en-US')} VND).`;
            }
          } else if (isBelowMap) {
            // Raise retail price to match updated Supplier MAP floor
            await db
              .prepare(`
                UPDATE seller_products
                SET price_core = ?, updated_at = ?
                WHERE id = ?
              `)
              .bind(mapPrice, nowIso, item.reseller_product_id)
              .run()
              .catch(() => {});
            warning = `MAP WARNING: Locked price (${lockedPrice.toLocaleString('en-US')} VND) was below updated MAP (${mapPrice.toLocaleString('en-US')} VND); automatically raised to MAP.`;
          } else if (item.price_warning === 'ANTI_LOSS_PAUSED' && item.status === 'HIDDEN') {
            nextListingStatus = 'ACTIVE';
          }

          await db
            .prepare(`
              UPDATE seller_affiliate_listings
              SET status = ?, price_warning = ?, updated_at = ?
              WHERE id = ?
            `)
            .bind(nextListingStatus, warning, nowIso, item.id)
            .run()
            .catch(() => {});

          affectedCount++;
        }
      }
    }

    // 2. Record sync audit log (seller_affiliate_sync_logs)
    const logId = `asl_${Date.now().toString(36)}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO seller_affiliate_sync_logs (
          id, supplier_product_id, change_type, old_value, new_value, affected_resellers_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        logId,
        supplierProductId,
        changeType,
        null,
        JSON.stringify(details || {}),
        affectedCount,
        nowIso
      )
      .run()
      .catch(() => {});

    return { affectedCount, antiLossPausedCount };
  } catch (e) {
    console.warn('[syncAffiliatePriceAndStock error]', e);
    return { affectedCount: 0, antiLossPausedCount: 0 };
  }
}
