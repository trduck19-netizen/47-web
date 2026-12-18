/**
 * Shared Seller Direct Payment Gateway Engine
 * - Shared across MoMo (Wave 1), ZaloPay (Wave 2), VNPay (Wave 3)
 * - Rule 10.2: Fail-Closed AES-256-GCM credential encryption via MARKETPLACE_CODE_KEY
 * - Zero Platform Custody: Funds settle directly into each seller merchant account; platform holds zero custody
 * - Atomic settlement: Instant 0s digital delivery / physical PROCESSING 168h / 3-party Affiliate
 */
import { decryptCode, readPlatformWalletEnabledStrict } from './marketplace_service';
import { checkAndExpireSellerOrdersD1 } from './d1_service';
import {
  decryptSupplierSecret,
  dispatchSupplierFulfillmentWebhook,
  signHmacPayload,
  validateOutboundHttpsUrl,
  validateOutboundHttpsUrlWithDns,
  verifyHmacSignature,
} from './supplier_connector_service';
import {
  type ReceiptLivenessStatus,
  type SignedOrderReceipt,
  sha256HexString,
  signOrderReceiptEcdsaP256,
} from './receipt_signing_service';
import { provisionSellerRemoteMcpItem } from './seller_remote_mcp_service';
import {
  getLatestActiveReleaseForProduct,
  prepareIssueDigitalFileGrantStatement,
  signDownloadGrantUrl,
} from './r2_digital_delivery_service';
import {
  AffiliateSettlementMode,
  buildDirectAffiliateSettlementStatements,
  computeDirectAffiliateSplit,
} from './seller_affiliate_service';
import {
  SEPAY_WEBHOOK_FAIL_LIMIT_1H,
  SEPAY_WEBHOOK_FAIL_WINDOW_MS,
  hashSecretSha256,
  maskSecretPrefix,
  timingSafeEqualStr,
} from './seller_sepay_service';
import {
  ORDER_EPOCH_COALESCE_WINDOW_MS,
  bumpCatalogEpochCoalesced,
  checkAnyProductStockDepleted,
  type WaitUntilContextLike,
} from './cache_service';
import { completeBountyForPaidOrders, revertExpiredBountyOrders } from './buyer_bounty_service';
import { readWarrantyHoursFromOrderSnapshot } from './contract_sla_service';
import { secureRandomFloat } from './secure_random';

function generateSettlementLogId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

async function logSettlementCriticalSecurityEvent(
  db: D1Database,
  params: {
    action: string;
    targetId: string;
    source: string;
    details: Record<string, unknown>;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const logId = generateSettlementLogId('seclog');
  try {
    await db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, action, target_id, severity, details, created_at)
         VALUES (?, ?, ?, ?, 'CRITICAL', ?, ?)`
      )
      .bind(
        logId,
        params.source,
        params.action,
        params.targetId,
        JSON.stringify(params.details),
        nowIso
      )
      .run();
  } catch (logErr: any) {
    console.error(
      `[${params.source}] Failed to write CRITICAL security_logs for ${params.action} (${params.targetId}):`,
      logErr?.message || logErr
    );
  }
}

export async function persistRemoteMcpDeliveredCodeWithRetry(
  db: D1Database,
  params: {
    orderId: string;
    sellerId: string;
    deliveredText: string;
    source: string;
  }
): Promise<{ persisted: boolean; error?: string }> {
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const upd = await db
        .prepare(
          `UPDATE seller_orders
           SET delivered_code = ?, pending_manual_code = 0, updated_at = ?
           WHERE id = ? AND status = 'PAID' AND pending_manual_code = 1`
        )
        .bind(params.deliveredText, new Date().toISOString(), params.orderId)
        .run();
      if (Number(upd?.meta?.changes || 0) >= 1) {
        return { persisted: true };
      }
      const checkRow = await db
        .prepare('SELECT delivered_code, pending_manual_code, status FROM seller_orders WHERE id = ? LIMIT 1')
        .bind(params.orderId)
        .first<{ delivered_code?: string | null; pending_manual_code?: number; status?: string }>();
      if (checkRow?.delivered_code && Number(checkRow.pending_manual_code || 0) === 0) {
        return { persisted: true };
      }
      lastErr = new Error(
        `Zero rows updated on attempt ${attempt} (status=${checkRow?.status ?? 'MISSING'}, pending_manual_code=${checkRow?.pending_manual_code ?? 'NULL'})`
      );
    } catch (err: any) {
      lastErr = err;
    }
  }
  const errMsg = String((lastErr as any)?.message || lastErr || 'Unknown D1 update failure');
  console.error(
    `[${params.source}] CRITICAL: Remote MCP deliverable provisioned but failed to persist to seller_orders (${params.orderId}):`,
    errMsg
  );
  await logSettlementCriticalSecurityEvent(db, {
    action: 'REMOTE_MCP_DELIVERABLE_PERSIST_FAILED',
    targetId: params.orderId,
    source: params.source,
    details: {
      order_id: params.orderId,
      seller_id: params.sellerId,
      deliverable_length: params.deliveredText.length,
      attempts: 2,
      error: errMsg.slice(0, 500),
    },
  });
  return { persisted: false, error: errMsg };
}

export async function logDailyBillingEnrollmentFailure(
  db: D1Database,
  params: {
    orderId: string;
    sellerId?: string | null;
    gatewayTransId?: string | null;
    source: string;
    error: unknown;
  }
): Promise<void> {
  const errMsg = String((params.error as any)?.message || params.error || 'Unknown daily billing enrollment error');
  console.error(`[${params.source}] CRITICAL: Daily billing enrollment failed for order ${params.orderId}:`, errMsg);
  await logSettlementCriticalSecurityEvent(db, {
    action: 'DAILY_BILLING_ENROLLMENT_FAILED',
    targetId: params.orderId,
    source: params.source,
    details: {
      order_id: params.orderId,
      seller_id: params.sellerId || null,
      gateway_trans_id: params.gatewayTransId || null,
      error: errMsg.slice(0, 500),
    },
  });
}

export async function hasOrderGatewayPayeeColumn(db: D1Database): Promise<boolean> {
  try {
    const info = await db.prepare('PRAGMA table_info(seller_orders)').all<{ name?: string }>();
    return (info?.results || []).some((c) => String(c?.name || '').toLowerCase() === 'gateway_payee_seller_id');
  } catch {
    return false;
  }
}

export async function resolveDirectAffiliateOrderSettlement(
  db: D1Database,
  co: any,
  paymentChannel: string,
  walletEnabled: boolean
): Promise<{
  isDirectAffiliate: boolean;
  supplierSellerId: string;
  partnershipId: string;
  settlementStatements: D1PreparedStatement[];
}> {
  const isAff =
    Number(co?.is_affiliate_order || 0) === 1 &&
    Boolean(co?.supplier_seller_id || co?.affiliate_partnership_id || co?.affiliate_settlement_mode);
  if (!isAff) {
    return { isDirectAffiliate: false, supplierSellerId: '', partnershipId: '', settlementStatements: [] };
  }

  const reservedWholesale = Math.max(0, Number(co?.affiliate_wholesale_reserved_core || 0));
  const hasExplicitDirectMode =
    co?.affiliate_settlement_mode === 'SUPPLIER_DIRECT' ||
    co?.affiliate_settlement_mode === 'RESELLER_DIRECT';
  // Core-backed affiliate orders (with pre-reserved Core OR without explicit direct mode while walletEnabled=true) keep Core HOLD path
  if (reservedWholesale > 0 || (walletEnabled && !hasExplicitDirectMode)) {
    return {
      isDirectAffiliate: false,
      supplierSellerId: String(co?.supplier_seller_id || '').trim(),
      partnershipId: String(co?.affiliate_partnership_id || '').trim(),
      settlementStatements: [],
    };
  }

  let parsedSplit: any = null;
  if (co?.affiliate_breakdown) {
    try {
      parsedSplit =
        typeof co.affiliate_breakdown === 'string'
          ? JSON.parse(co.affiliate_breakdown)
          : co.affiliate_breakdown;
    } catch {}
  }

  let supplierSellerId = String(co?.supplier_seller_id || '').trim();
  const resellerSellerId = String(co?.seller_id || '').trim();
  let partnershipId = String(
    co?.affiliate_partnership_id || parsedSplit?.partnership_id || parsedSplit?.partnershipId || ''
  ).trim();

  if ((!partnershipId || !supplierSellerId) && co?.product_id) {
    const listingRow = await db
      .prepare('SELECT partnership_id, supplier_seller_id FROM seller_affiliate_listings WHERE reseller_product_id = ? LIMIT 1')
      .bind(co.product_id)
      .first<{ partnership_id?: string; supplier_seller_id?: string }>()
      .catch(() => null);
    if (!partnershipId && listingRow?.partnership_id) {
      partnershipId = String(listingRow.partnership_id).trim();
    }
    if (!supplierSellerId && listingRow?.supplier_seller_id) {
      supplierSellerId = String(listingRow.supplier_seller_id).trim();
    }
  }

  if (!partnershipId && supplierSellerId && resellerSellerId) {
    const partRow = await db
      .prepare(
        "SELECT id FROM seller_affiliate_partnerships WHERE supplier_seller_id = ? AND reseller_seller_id = ? AND status = 'APPROVED' ORDER BY created_at DESC LIMIT 1"
      )
      .bind(supplierSellerId, resellerSellerId)
      .first<{ id?: string }>()
      .catch(() => null);
    if (partRow?.id) {
      partnershipId = String(partRow.id).trim();
    }
  }

  const rawMode = String(co?.affiliate_settlement_mode || parsedSplit?.settlement_mode || '').trim().toUpperCase();
  const settlementMode: AffiliateSettlementMode =
    rawMode === 'RESELLER_DIRECT' ||
    (rawMode !== 'SUPPLIER_DIRECT' && String(co?.gateway_payee_seller_id || '').trim() === resellerSellerId && resellerSellerId !== supplierSellerId)
      ? 'RESELLER_DIRECT'
      : 'SUPPLIER_DIRECT';

  const grossAmountVnd = Math.max(0, Math.round(Number(co?.price_core || 0)));
  let supplierPayoutVnd = 0;
  let resellerPayoutVnd = 0;
  if (parsedSplit && (parsedSplit.supplierPayoutVnd !== undefined || parsedSplit.supplierPayout !== undefined)) {
    supplierPayoutVnd = Math.round(Number(parsedSplit.supplierPayoutVnd ?? parsedSplit.supplierPayout ?? 0));
    resellerPayoutVnd = Math.round(
      Number(parsedSplit.resellerPayoutVnd ?? parsedSplit.resellerPayout ?? (grossAmountVnd - supplierPayoutVnd))
    );
  } else {
    const origProd = co?.product_id
      ? await db
          .prepare(`
            SELECT sp_orig.price_core, sp_orig.resell_discount_pct, sp_orig.resell_commission_pct
            FROM seller_products sp
            JOIN seller_products sp_orig ON sp_orig.id = sp.origin_product_id
            WHERE sp.id = ? LIMIT 1
          `)
          .bind(co.product_id)
          .first<{ price_core?: number; resell_discount_pct?: number; resell_commission_pct?: number }>()
          .catch(() => null)
      : null;
    const basePrice = Number(origProd?.price_core || grossAmountVnd);
    const discPct = Math.max(0, Math.min(90, Number(origProd?.resell_discount_pct || 0)));
    const commPct = Math.max(0, Math.min(90, Number(origProd?.resell_commission_pct || 0)));
    const wholesaleAfterDisc = Math.round(basePrice * (1 - discPct / 100));
    const computed = computeDirectAffiliateSplit({
      sellingPriceVnd: grossAmountVnd,
      wholesalePriceVnd: wholesaleAfterDisc,
      commissionRatePct: commPct,
      platformWalletEnabled: false,
    });
    supplierPayoutVnd = computed.supplierPayoutVnd;
    resellerPayoutVnd = computed.resellerPayoutVnd;
  }

  const settlementStatements = buildDirectAffiliateSettlementStatements(db, {
    orderId: String(co.id),
    orderCode: String(co.order_code || ''),
    partnershipId,
    supplierSellerId,
    resellerSellerId,
    settlementMode,
    grossAmountVnd,
    supplierPayoutVnd,
    resellerPayoutVnd,
    paymentChannel,
  }) as D1PreparedStatement[];

  return {
    isDirectAffiliate: true,
    supplierSellerId,
    partnershipId,
    settlementStatements,
  };
}

export {
  SEPAY_WEBHOOK_FAIL_LIMIT_1H as GATEWAY_WEBHOOK_FAIL_LIMIT_1H,
  SEPAY_WEBHOOK_FAIL_WINDOW_MS as GATEWAY_WEBHOOK_FAIL_WINDOW_MS,
  hashSecretSha256,
  maskSecretPrefix,
  timingSafeEqualStr,
};

export class SellerGatewayConfigError extends Error {
  code: string;
  httpStatus: number;
  constructor(code: string, message: string, httpStatus = 500) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

async function importFailClosedAesKey(secretKeyStr?: string): Promise<CryptoKey> {
  const cleanKey = (secretKeyStr || '').trim();
  if (cleanKey.length < 16) {
    throw new SellerGatewayConfigError(
      'SERVER_MISCONFIGURED',
      'Missing MARKETPLACE_CODE_KEY environment variable (>= 16 chars) for payment gateway secret encryption (Fail-Closed).',
      500
    );
  }
  const rawHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cleanKey));
  return crypto.subtle.importKey('raw', rawHash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptGatewaySecret(plainSecret: string, secretKeyStr?: string): Promise<string> {
  const clean = (plainSecret || '').trim();
  if (!clean) {
    throw new SellerGatewayConfigError('INVALID_SECRET', 'Payment gateway secret key cannot be empty.', 400);
  }
  const key = await importFailClosedAesKey(secretKeyStr);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(clean)
  );
  const ivHex = Array.from(iv)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const cipherHex = Array.from(new Uint8Array(encrypted))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `enc_gw_v1:${ivHex}:${cipherHex}`;
}

export async function decryptGatewaySecret(cipherText: string, secretKeyStr?: string): Promise<string> {
  if (!cipherText || !cipherText.startsWith('enc_gw_v1:')) {
    throw new SellerGatewayConfigError('INVALID_CIPHERTEXT', 'Invalid encrypted key format.', 400);
  }
  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    throw new SellerGatewayConfigError('INVALID_CIPHERTEXT', 'Invalid enc_gw_v1 ciphertext structure.', 400);
  }
  const ivMatches = parts[1].match(/.{1,2}/g);
  const cipherMatches = parts[2].match(/.{1,2}/g);
  if (!ivMatches || !cipherMatches) {
    throw new SellerGatewayConfigError('INVALID_CIPHERTEXT', 'Corrupted encrypted hex payload.', 400);
  }
  const key = await importFailClosedAesKey(secretKeyStr);
  const iv = new Uint8Array(ivMatches.map((h) => parseInt(h, 16)));
  const cipherBytes = new Uint8Array(cipherMatches.map((h) => parseInt(h, 16)));
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
  return new TextDecoder().decode(plainBuf);
}

export function evaluateGatewayRateLimit(
  cfg: {
    unauth_fail_count_1h?: number;
    unauth_fail_window_started_at?: string | null;
    updated_at?: string;
  },
  nowMs = Date.now()
): {
  blocked: boolean;
  retryAfterSeconds: number;
  windowActive: boolean;
} {
  const count = Number(cfg.unauth_fail_count_1h || 0);
  const windowIso = cfg.unauth_fail_window_started_at || cfg.updated_at || '';
  const windowStartMs = windowIso ? Date.parse(windowIso) : NaN;
  const windowActive = Number.isFinite(windowStartMs) && nowMs - windowStartMs < SEPAY_WEBHOOK_FAIL_WINDOW_MS;
  if (!windowActive || count < SEPAY_WEBHOOK_FAIL_LIMIT_1H) {
    return { blocked: false, retryAfterSeconds: 0, windowActive };
  }
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((windowStartMs + SEPAY_WEBHOOK_FAIL_WINDOW_MS - nowMs) / 1000)
  );
  return { blocked: true, retryAfterSeconds, windowActive: true };
}

export async function recordGatewayAuthFailure(
  db: D1Database,
  tableName:
    | 'seller_momo_config'
    | 'seller_zalopay_config'
    | 'seller_vnpay_config'
    | 'seller_crypto_config'
    | 'seller_alipay_config',
  cfg: {
    seller_id: string;
    unauth_fail_count_1h?: number;
    unauth_fail_window_started_at?: string | null;
    updated_at?: string;
  },
  nowIso = new Date().toISOString()
): Promise<number> {
  const rateState = evaluateGatewayRateLimit(cfg, Date.parse(nowIso));
  const nextCount = rateState.windowActive ? Number(cfg.unauth_fail_count_1h || 0) + 1 : 1;
  // S3.7 / S4.2: relative, single-statement increment so concurrent invalid requests never
  // overwrite each other's count (the JS value above is only the caller-facing estimate).
  const windowCutoffIso = new Date(Date.parse(nowIso) - SEPAY_WEBHOOK_FAIL_WINDOW_MS).toISOString();
  try {
    await db
      .prepare(`
        UPDATE ${tableName}
        SET unauth_fail_count_1h = CASE
              WHEN unauth_fail_window_started_at IS NOT NULL AND unauth_fail_window_started_at > ?
                THEN COALESCE(unauth_fail_count_1h, 0) + 1
              ELSE 1
            END,
            unauth_fail_window_started_at = CASE
              WHEN unauth_fail_window_started_at IS NOT NULL AND unauth_fail_window_started_at > ?
                THEN unauth_fail_window_started_at
              ELSE ?
            END,
            updated_at = ?
        WHERE seller_id = ?
      `)
      .bind(windowCutoffIso, windowCutoffIso, nowIso, nowIso, cfg.seller_id)
      .run();
  } catch (err: any) {
    console.error(`[Gateway auth-failure counter write failed] ${tableName}`, err?.message || err);
  }
  return nextCount;
}

export interface DirectGatewaySettlementInput {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; RECEIPT_SIGNING_PRIVATE_KEY?: string; RECEIPT_SIGNING_KEY_ID?: string; [k: string]: any };
  sellerId: string;
  paymentMethod: 'MOMO_DIRECT' | 'ZALOPAY_DIRECT' | 'VNPAY_DIRECT' | 'CRYPTO_DIRECT' | 'ALIPAY_DIRECT' | 'DIRECT_UNIVERSAL_QR';
  paymentChannel: 'DIRECT_MOMO' | 'DIRECT_ZALOPAY' | 'DIRECT_VNPAY' | 'DIRECT_CRYPTO' | 'DIRECT_ALIPAY' | 'DIRECT_UNIVERSAL_QR';
  gatewayTransId: string;
  pendingOrders: any[];
  parentOrderId: string | null;
  gatewayFeeVnd: number;
  actorTag: string;
  ctx?: WaitUntilContextLike | null;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}

export interface DirectGatewayDeliveredItem {
  orderId: string;
  orderCode: string;
  deliveredCode: string | null;
  productType: string;
  livenessStatus?: ReceiptLivenessStatus;
  signedReceipt?: SignedOrderReceipt | null;
}

export interface DirectGatewayLivenessSummaryItem {
  orderId: string;
  status: ReceiptLivenessStatus;
  deadCodesRecalled: number;
  quarantinedSellerId: string | null;
}

export interface DirectGatewaySettlementOutcome {
  deliveredCodes: DirectGatewayDeliveredItem[];
  anyManualCode: boolean;
  settledCount: number;
  stockDepleted?: boolean;
  livenessSummary?: DirectGatewayLivenessSummaryItem[];
}

const MAX_LIVENESS_PROBES = 3;
const LIVENESS_PROBE_TIMEOUT_MS = 1500;
const LIVENESS_QUARANTINE_HOURS = 24;

interface ActiveLivenessHookRow {
  id: string;
  seller_id: string;
  webhook_url: string;
  encrypted_hmac_secret: string;
  events_json: string | null;
}

async function findActiveLivenessHook(db: D1Database, sellerId: string): Promise<ActiveLivenessHookRow | null> {
  if (!sellerId) return null;
  const rows = await db
    .prepare(
      `SELECT id, seller_id, webhook_url, encrypted_hmac_secret, events_json
       FROM supplier_fulfillment_webhooks
       WHERE seller_id = ? AND is_active = 1
       ORDER BY created_at ASC`
    )
    .bind(sellerId)
    .all<ActiveLivenessHookRow>()
    .then((r) => r?.results || [])
    .catch(() => []);
  for (const row of rows) {
    try {
      const events = JSON.parse(row.events_json || '[]');
      if (Array.isArray(events) && (events.includes('code.liveness_check') || events.includes('liveness.check'))) {
        return row;
      }
    } catch {}
  }
  return null;
}

export async function casLockNextInStockCode(
  db: D1Database,
  productId: string,
  ownerSellerId: string,
  orderId: string,
  nowIso: string
): Promise<any | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    let nextRow: any = null;
    try {
      nextRow = await db
        .prepare(
          `SELECT * FROM seller_codes
           WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
           ORDER BY created_at ASC LIMIT 1`
        )
        .bind(productId, ownerSellerId)
        .first<any>();
    } catch (err: any) {
      if (/no such table/i.test(String(err?.message || ''))) return null;
      throw err;
    }
    if (!nextRow?.id) return null;
    const upd = await db
      .prepare(
        `UPDATE seller_codes
         SET status = 'RESERVED', order_id = ?, updated_at = ?
         WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
      )
      .bind(orderId, nowIso, nextRow.id)
      .run();
    if (Number(upd?.meta?.changes || 0) === 1) {
      return { ...nextRow, status: 'RESERVED', order_id: orderId };
    }
  }
  return null;
}

async function triggerSellerDeadStockSoftQuarantine(
  db: D1Database,
  sellerId: string,
  orderId: string,
  productId: string,
  deadCount: number,
  nowIso: string
): Promise<void> {
  const untilIso = new Date(Date.now() + LIVENESS_QUARANTINE_HOURS * 3600 * 1000).toISOString();
  await db
    .prepare(
      `UPDATE sellers
       SET mcp_eligible = 0, mcp_quarantined_until = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(untilIso, nowIso, sellerId)
    .run()
    .catch(() => {});
  const secId = `sec_quar_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`;
  await db
    .prepare(
      `INSERT INTO security_logs (id, actor_name, action, target_id, target_user, severity, details, created_at)
       VALUES (?, 'LIVENESS_GUARD', 'MCP_SOFT_QUARANTINE_DEAD_STOCK', ?, ?, 'CRITICAL', ?, datetime('now'))`
    )
    .bind(
      secId,
      sellerId,
      orderId,
      JSON.stringify({
        seller_id: sellerId,
        order_id: orderId,
        product_id: productId,
        dead_codes_recalled: deadCount,
        mcp_quarantined_until: untilIso,
      })
    )
    .run()
    .catch(() => {});
}

async function runPreDeliveryLivenessChecks(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; JWT_SECRET?: string; [k: string]: any };
  hook: ActiveLivenessHookRow;
  initialCandidate: any | null;
  productId: string;
  ownerSellerId: string;
  orderId: string;
  nowIso: string;
  fetchImpl?: typeof fetch;
  skipDnsCheck?: boolean;
}): Promise<{
  candidate: any | null;
  livenessStatus: ReceiptLivenessStatus;
  deadCodesRecalled: number;
  quarantinedSellerId: string | null;
}> {
  const { db, env, hook, productId, ownerSellerId, orderId, nowIso } = params;
  const fetchFn = params.fetchImpl || fetch;
  const skipDns = params.skipDnsCheck ?? Boolean(params.fetchImpl);

  // Step 1: Ensure candidate is atomically CAS-locked ('RESERVED' bound to orderId) BEFORE any outbound network call
  let candidate = params.initialCandidate;
  if (candidate?.id && candidate.status === 'IN_STOCK') {
    const lockRes = await db
      .prepare(
        `UPDATE seller_codes
         SET status = 'RESERVED', order_id = ?, updated_at = ?
         WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL`
      )
      .bind(orderId, nowIso, candidate.id)
      .run();
    if (Number(lockRes?.meta?.changes || 0) === 1) {
      candidate = { ...candidate, status: 'RESERVED', order_id: orderId };
    } else {
      candidate = await casLockNextInStockCode(db, productId, ownerSellerId, orderId, nowIso);
    }
  } else if (!candidate && productId && ownerSellerId) {
    candidate = await casLockNextInStockCode(db, productId, ownerSellerId, orderId, nowIso);
  }

  if (!candidate?.id) {
    return { candidate: null, livenessStatus: 'NOT_CONFIGURED', deadCodesRecalled: 0, quarantinedSellerId: null };
  }

  const urlCheck = skipDns
    ? validateOutboundHttpsUrl(hook.webhook_url)
    : await validateOutboundHttpsUrlWithDns(hook.webhook_url);
  if (!urlCheck.ok || !urlCheck.normalizedUrl) {
    return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled: 0, quarantinedSellerId: null };
  }

  let rawSecret = '';
  try {
    rawSecret = await decryptSupplierSecret(hook.encrypted_hmac_secret, env);
  } catch {
    return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled: 0, quarantinedSellerId: null };
  }

  let deadCodesRecalled = 0;

  for (let probe = 0; probe < MAX_LIVENESS_PROBES; probe++) {
    if (!candidate?.id) break;
    const codeHash =
      String(candidate.code_hash || '').trim() ||
      (await sha256HexString(String(candidate.code_encrypted || candidate.id)));
    const tsSec = Math.floor(Date.now() / 1000);
    // Security invariant: NEVER send decrypted plaintext code over the wire
    const reqBody = JSON.stringify({
      event: 'code.liveness_check',
      product_id: productId,
      code_id: String(candidate.id),
      code_hash: codeHash,
      timestamp: tsSec,
    });
    const signed = await signHmacPayload(reqBody, rawSecret, tsSec);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LIVENESS_PROBE_TIMEOUT_MS);
    let resp: Response;
    try {
      resp = await fetchFn(urlCheck.normalizedUrl, {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Mall-Event': 'code.liveness_check',
          'X-Mall-Signature': signed.headerValue,
          'X-Mall-Timestamp': String(signed.timestamp),
        },
        body: reqBody,
      });
    } catch {
      clearTimeout(timer);
      return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
    }
    clearTimeout(timer);

    if (resp.status >= 300 && resp.status < 400) {
      return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
    }
    if (!resp.ok) {
      return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
    }

    let rawRespText = '';
    try {
      rawRespText = await resp.text();
    } catch {
      return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
    }
    if (rawRespText.length > 16384) {
      return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
    }

    let parsedResp: any = null;
    try {
      parsedResp = JSON.parse(rawRespText);
    } catch {
      return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
    }

    const respSig = resp.headers.get('X-Mall-Signature') || resp.headers.get('X-Mall-Response-Signature') || '';
    const respTs = resp.headers.get('X-Mall-Timestamp') || '';
    const hmacCheck = await verifyHmacSignature({
      payload: rawRespText,
      secret: rawSecret,
      signature: respSig,
      timestamp: respTs,
    });
    if (!hmacCheck.ok) {
      return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
    }

    if (parsedResp?.alive === true) {
      return { candidate, livenessStatus: 'VERIFIED_ALIVE', deadCodesRecalled, quarantinedSellerId: null };
    }

    if (parsedResp?.alive === false) {
      deadCodesRecalled++;
      await db
        .prepare(
          `UPDATE seller_codes
           SET status = 'RECALLED', recalled_at = ?, updated_at = ?
           WHERE id = ? AND status = 'RESERVED' AND order_id = ?`
        )
        .bind(nowIso, nowIso, candidate.id, orderId)
        .run()
        .catch(() => {});

      if (deadCodesRecalled >= MAX_LIVENESS_PROBES) {
        await triggerSellerDeadStockSoftQuarantine(db, ownerSellerId, orderId, productId, deadCodesRecalled, nowIso);
        return {
          candidate: null,
          livenessStatus: 'EXHAUSTED_QUARANTINED',
          deadCodesRecalled,
          quarantinedSellerId: ownerSellerId,
        };
      }

      const replacement = await casLockNextInStockCode(db, productId, ownerSellerId, orderId, nowIso);
      if (!replacement) {
        await triggerSellerDeadStockSoftQuarantine(db, ownerSellerId, orderId, productId, deadCodesRecalled, nowIso);
        return {
          candidate: null,
          livenessStatus: 'EXHAUSTED_QUARANTINED',
          deadCodesRecalled,
          quarantinedSellerId: ownerSellerId,
        };
      }
      candidate = replacement;
      continue;
    }

    return { candidate, livenessStatus: 'UNVERIFIED_TIMEOUT', deadCodesRecalled, quarantinedSellerId: null };
  }

  await triggerSellerDeadStockSoftQuarantine(db, ownerSellerId, orderId, productId, deadCodesRecalled, nowIso);
  return {
    candidate: null,
    livenessStatus: 'EXHAUSTED_QUARANTINED',
    deadCodesRecalled,
    quarantinedSellerId: ownerSellerId,
  };
}

export const DIRECT_SELLER_PAYMENT_CHANNELS = [
  'DIRECT_SEPAY',
  'DIRECT_MOMO',
  'DIRECT_CRYPTO',
  'DIRECT_ALIPAY',
  'DIRECT_UNIVERSAL_QR',
] as const;

export const DIRECT_SELLER_PAYMENT_CHANNELS_SQL =
  "'DIRECT_SEPAY', 'DIRECT_MOMO', 'DIRECT_CRYPTO', 'DIRECT_ALIPAY', 'DIRECT_UNIVERSAL_QR'";

export function isDirectSellerPaymentChannel(channel: unknown): boolean {
  const upper = String(channel || '').trim().toUpperCase();
  return (DIRECT_SELLER_PAYMENT_CHANNELS as readonly string[]).includes(upper);
}

export function buildDirectAffiliateHoldStmts(
  db: D1Database,
  co: any,
  sellerId: string,
  paymentMethod: string,
  actorTag: string,
  nowIso: string
): D1PreparedStatement[] {
  const isAff = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
  const reservedWholesale = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
  if (!isAff || reservedWholesale <= 0 || !co.supplier_seller_id) return [];

  const supplierId = String(co.supplier_seller_id);
  const ledgerId = `ledg_hold_dir_${co.id}`;
  const reason = `Wholesale payout for Inter-Shop order ${co.order_code} (${paymentMethod}, deducted from reseller Core Wallet ${sellerId})`;

  return [
    db
      .prepare(`
        UPDATE sellers
        SET pending_balance_core = COALESCE(pending_balance_core, 0) + ?,
            updated_at = ?
        WHERE id = ?
          AND NOT EXISTS (
            SELECT 1 FROM seller_ledger WHERE seller_id = ? AND order_id = ? AND type = 'HOLD'
          )
      `)
      .bind(reservedWholesale, nowIso, supplierId, supplierId, co.id),
    db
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
        WHERE NOT EXISTS (
          SELECT 1 FROM seller_ledger WHERE seller_id = ? AND order_id = ? AND type = 'HOLD'
        )
          AND s.id = ?
      `)
      .bind(ledgerId, co.id, 'HOLD', reservedWholesale, actorTag, reason, nowIso, supplierId, co.id, supplierId),
  ];
}

/**
 * Settle PENDING_PAYMENT child orders for a store once direct gateway confirms payment:
 * - Zero Platform Custody: Do NOT credit seller available_balance_core.
 * - Deliver digital codes in 0s or transition physical orders to PROCESSING (168h), settle 3-party Affiliate & Daily Billing.
 */
export async function settleDirectGatewayOrders(
  input: DirectGatewaySettlementInput
): Promise<DirectGatewaySettlementOutcome> {
  const {
    db,
    env,
    sellerId,
    paymentMethod,
    paymentChannel,
    gatewayTransId,
    pendingOrders,
    parentOrderId,
    gatewayFeeVnd,
    actorTag,
    ctx,
  } = input;

  const nowIso = new Date().toISOString();
  const walletGate = await readPlatformWalletEnabledStrict(db);
  const walletEnabled = walletGate.enabled === true;

  // CRITICAL-04: Never settle direct gateway orders if parent order is PAYING_CORE or carries a platform voucher/discount
  if (parentOrderId) {
    const parentVoucherRow = await db
      .prepare('SELECT status, platform_voucher_code, platform_discount_core FROM seller_parent_orders WHERE id = ? LIMIT 1')
      .bind(parentOrderId)
      .first<{ status?: string | null; platform_voucher_code?: string | null; platform_discount_core?: number | null }>();
    if (
      parentVoucherRow &&
      (String(parentVoucherRow.status || '').toUpperCase() === 'PAYING_CORE' ||
        String(parentVoucherRow.platform_voucher_code || '').trim() !== '' ||
        Number(parentVoucherRow.platform_discount_core || 0) > 0)
    ) {
      return {
        settledCount: 0,
        anyManualCode: false,
        deliveredCodes: [],
        livenessSummary: [],
      };
    }
  }

  const totalOrderAmount = pendingOrders.reduce((s, o) => s + Math.max(0, Number(o.price_core || 0)), 0);
  const deliveredCodes: DirectGatewayDeliveredItem[] = [];
  const livenessSummary: DirectGatewayLivenessSummaryItem[] = [];
  const settledProductIds: string[] = [];
  let anyManualCode = false;
  let settledCount = 0;

  let remainingFee = Math.max(0, Math.round(Number(gatewayFeeVnd || 0)));

  for (let i = 0; i < pendingOrders.length; i++) {
    const co = pendingOrders[i];
    const affDirect = await resolveDirectAffiliateOrderSettlement(db, co, paymentChannel, walletEnabled);
    // CRITICAL-05 Fail-Closed: When wallet-mode affiliate order has 0 wholesale reserved, refuse to release supplier vault codes
    const isAffOrder = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
    const reservedWholesaleCore = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
    if (isAffOrder && !affDirect.isDirectAffiliate && reservedWholesaleCore <= 0) {
      continue;
    }
    const orderFee =
      affDirect.isDirectAffiliate
        ? 0
        : remainingFee > 0 && totalOrderAmount > 0
          ? i === pendingOrders.length - 1
            ? remainingFee
            : Math.min(remainingFee, Math.round((remainingFee * Number(co.price_core || 0)) / totalOrderAmount))
          : 0;
    remainingFee = Math.max(0, remainingFee - orderFee);

    const isPhysical = String(co.product_type || '').toLowerCase() === 'physical';
    const affHoldStmts = affDirect.isDirectAffiliate
      ? affDirect.settlementStatements
      : buildDirectAffiliateHoldStmts(db, co, sellerId, paymentMethod, actorTag, nowIso);
    let orderSettled = false;

    const parentSafeGuardStmt = parentOrderId
      ? db
          .prepare(`
            SELECT CASE
              WHEN NOT EXISTS (
                SELECT 1 FROM seller_parent_orders
                WHERE id = ?
                  AND (
                    UPPER(COALESCE(status, '')) = 'PAYING_CORE'
                    OR TRIM(COALESCE(platform_voucher_code, '')) <> ''
                    OR COALESCE(platform_discount_core, 0) > 0
                  )
              )
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `)
          .bind(parentOrderId)
      : null;

    const runOrderBatch = async (stmts: D1PreparedStatement[]): Promise<boolean> => {
      try {
        await db.batch(parentSafeGuardStmt ? [parentSafeGuardStmt, ...stmts] : stmts);
        return true;
      } catch (err: any) {
        const msg = String(err?.message || err || '');
        if (/malformed JSON|NOT NULL constraint failed/i.test(msg)) {
          return false;
        }
        throw err;
      }
    };

    if (isPhysical) {
      const holdUntil = new Date(Date.now() + 168 * 3600 * 1000).toISOString();
      orderSettled = await runOrderBatch([
        db
          .prepare(`
            SELECT CASE
              WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `)
          .bind(co.id),
        db
          .prepare(`
            UPDATE seller_orders
            SET status = 'PROCESSING',
                payment_method = ?,
                payment_channel = ?,
                gateway_trans_id = ?,
                gateway_fee_core = ?,
                hold_until = ?,
                updated_at = ?
            WHERE id = ? AND status = 'PENDING_PAYMENT'
          `)
          .bind(paymentMethod, paymentChannel, gatewayTransId, orderFee, holdUntil, nowIso, co.id),
        db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
        ...affHoldStmts,
      ]);

      if (orderSettled) {
        settledCount++;
        deliveredCodes.push({
          orderId: co.id,
          orderCode: co.order_code,
          deliveredCode: null,
          productType: 'physical',
        });
      }
    } else {
      let reservedCode: any = null;
      if (co.code_id) {
        reservedCode = await db.prepare('SELECT * FROM seller_codes WHERE id = ? LIMIT 1').bind(co.code_id).first<any>();
      }
      if (!reservedCode) {
        reservedCode = await db
          .prepare("SELECT * FROM seller_codes WHERE order_id = ? AND status = 'RESERVED' LIMIT 1")
          .bind(co.id)
          .first<any>();
      }

      let isManualService = false;
      let isRemoteMcp = false;
      let isR2File = false;
      let remoteMcpSku = '';
      let remoteMcpLeaseHours = 0;
      let originProductId = '';
      let prodWarrantyHoursFallback: number | undefined;
      if (co.product_id) {
        const prodModeRow = await db
          .prepare(`
            SELECT sp.fulfillment_mode, sp.origin_product_id, sp.sku, sp.billing_mode, sp.billing_interval_hours,
                   sp.warranty_hours, sp.warranty_type,
                   sp_orig.fulfillment_mode AS orig_fulfillment_mode,
                   dc.delivery_mode AS digital_delivery_mode
            FROM seller_products sp
            LEFT JOIN seller_products sp_orig ON sp_orig.id = sp.origin_product_id
            LEFT JOIN seller_product_digital_configs dc ON dc.product_id = sp.id
            WHERE sp.id = ? LIMIT 1
          `)
          .bind(co.product_id)
          .first<{
            fulfillment_mode?: string;
            origin_product_id?: string;
            sku?: string;
            billing_mode?: string;
            billing_interval_hours?: number;
            warranty_hours?: number | null;
            warranty_type?: string | null;
            orig_fulfillment_mode?: string;
            digital_delivery_mode?: string;
          }>()
          .catch(() => null);
        const effMode = String(prodModeRow?.orig_fulfillment_mode || prodModeRow?.fulfillment_mode || '').toUpperCase();
        const digMode = String(prodModeRow?.digital_delivery_mode || '').toUpperCase();
        isManualService = effMode === 'MANUAL_SERVICE';
        isRemoteMcp = effMode === 'REMOTE_MCP' || digMode === 'REMOTE_MCP';
        isR2File = effMode === 'R2_FILE' || digMode === 'R2_FILE';
        remoteMcpSku = String(prodModeRow?.sku || '').trim();
        if (String(prodModeRow?.billing_mode || '').toUpperCase() === 'PREPAID_CYCLE') {
          remoteMcpLeaseHours = Math.max(0, Number(prodModeRow?.billing_interval_hours || 0));
        }
        originProductId = String(prodModeRow?.origin_product_id || '').trim();
        if (prodModeRow?.warranty_hours !== null && prodModeRow?.warranty_hours !== undefined && Number.isFinite(Number(prodModeRow.warranty_hours))) {
          prodWarrantyHoursFallback = Math.max(0, Math.min(8760, Math.floor(Number(prodModeRow.warranty_hours))));
        } else {
          const wtUpper = String(prodModeRow?.warranty_type || '').toUpperCase().trim();
          if (wtUpper === 'NONE' || wtUpper === '0H') prodWarrantyHoursFallback = 0;
        }
      }
      const orderWithWarranty = {
        contract_snapshot_json: co.contract_snapshot_json,
        warranty_hours: co.warranty_hours ?? prodWarrantyHoursFallback,
      };
      if (!reservedCode && !isManualService && !isR2File && affDirect.isDirectAffiliate && originProductId) {
        const originSellerForCode = affDirect.supplierSellerId || String(co.supplier_seller_id || '').trim();
        if (originSellerForCode) {
          reservedCode = await db
            .prepare(
              "SELECT * FROM seller_codes WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1"
            )
            .bind(originProductId, originSellerForCode)
            .first<any>()
            .catch(() => null);
        }
      }
      if (!reservedCode && !isManualService && !isR2File && !isRemoteMcp && co.product_id) {
        reservedCode = await db
          .prepare(
            "SELECT * FROM seller_codes WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1"
          )
          .bind(originProductId || String(co.product_id), String(co.seller_id || sellerId))
          .first<any>()
          .catch(() => null);
      }

      if (isR2File) {
        const targetProductId = originProductId || String(co.product_id || '');
        const latestRelease = targetProductId
          ? await getLatestActiveReleaseForProduct(db, targetProductId)
          : null;
        const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 24);
        const holdUntil = new Date(Date.now() + Math.max(0, holdHours) * 3600 * 1000).toISOString();
        if (latestRelease) {
          const grantPrepared = prepareIssueDigitalFileGrantStatement({
            db,
            orderId: String(co.id),
            productId: targetProductId,
            sellerId: String(latestRelease.seller_id || co.seller_id || sellerId),
            buyerMemberId: String(co.buyer_member_id || ''),
            releaseId: latestRelease.id,
            nowIso,
          });
          const deliveredMarker = `R2_GRANT:${grantPrepared.grantId}`;
          orderSettled = await runOrderBatch([
            db
              .prepare(`
                SELECT CASE
                  WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')
                  THEN 1
                  ELSE json('{"bad_invariant')
                END
              `)
              .bind(co.id),
            db
              .prepare(`
                UPDATE seller_orders
                SET status = 'PAID',
                    delivered_code = ?,
                    gateway_trans_id = ?,
                    payment_method = ?,
                    payment_channel = ?,
                    gateway_fee_core = ?,
                    pending_manual_code = 0,
                    hold_until = ?,
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING_PAYMENT'
              `)
              .bind(deliveredMarker, gatewayTransId, paymentMethod, paymentChannel, orderFee, holdUntil, nowIso, co.id),
            db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
            grantPrepared.statement,
            ...affHoldStmts,
          ]);
          if (orderSettled) {
            settledCount++;
            const signedDl = await signDownloadGrantUrl({ grantId: grantPrepared.grantId, env }).catch(() => null);
            const signedReceipt = await signOrderReceiptEcdsaP256(
              {
                order_id: String(co.id),
                order_code: String(co.order_code || ''),
                seller_id: String(co.seller_id || sellerId),
                product_id: co.product_id ? String(co.product_id) : null,
                code_id: grantPrepared.grantId,
                code_sha256: latestRelease.sha256_hex,
                payment_method: paymentMethod,
                payment_channel: paymentChannel,
                gateway_trans_id: gatewayTransId,
                liveness_status: 'NOT_CONFIGURED',
                issued_at: nowIso,
              },
              env
            ).catch(() => null);
            deliveredCodes.push({
              orderId: co.id,
              orderCode: co.order_code,
              deliveredCode: signedDl && signedDl.ok ? signedDl.url : deliveredMarker,
              productType: 'digital',
              livenessStatus: 'NOT_CONFIGURED',
              signedReceipt,
            });
          }
        } else {
          orderSettled = await runOrderBatch([
            db
              .prepare(`
                SELECT CASE
                  WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')
                  THEN 1
                  ELSE json('{"bad_invariant')
                END
              `)
              .bind(co.id),
            db
              .prepare(`
                UPDATE seller_orders
                SET status = 'PAID',
                    gateway_trans_id = ?,
                    payment_method = ?,
                    payment_channel = ?,
                    gateway_fee_core = ?,
                    pending_manual_code = 1,
                    hold_until = ?,
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING_PAYMENT'
              `)
              .bind(gatewayTransId, paymentMethod, paymentChannel, orderFee, holdUntil, nowIso, co.id),
            db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
            ...affHoldStmts,
          ]);
          if (orderSettled) {
            anyManualCode = true;
            settledCount++;
          }
        }
      } else if (isRemoteMcp) {
        // Wave 4.5 2-Phase Transaction:
        // Phase 1: Atomic D1 CAS lock PENDING_PAYMENT -> PAID + pending_manual_code = 1 BEFORE network fetch
        const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 24);
        const holdUntil = new Date(Date.now() + Math.max(0, holdHours) * 3600 * 1000).toISOString();
        orderSettled = await runOrderBatch([
          db
            .prepare(`
              SELECT CASE
                WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `)
            .bind(co.id),
          db
            .prepare(`
              UPDATE seller_orders
              SET status = 'PAID',
                  gateway_trans_id = ?,
                  payment_method = ?,
                  payment_channel = ?,
                  gateway_fee_core = ?,
                  pending_manual_code = 1,
                  hold_until = ?,
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT'
            `)
            .bind(gatewayTransId, paymentMethod, paymentChannel, orderFee, holdUntil, nowIso, co.id),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
          ...affHoldStmts,
        ]);

        if (orderSettled) {
          settledCount++;
          // Phase 2: Call Seller Remote MCP mall_provision_item AFTER D1 CAS committed
          const expiresAtUnix =
            remoteMcpLeaseHours > 0 ? Math.floor(Date.now() / 1000) + remoteMcpLeaseHours * 3600 : null;
          const remoteItemId = co.bundle_campaign_id
            ? `bundle:${String(co.product_id || '0')}`
            : String(co.product_id || '0');
          const provRes = await provisionSellerRemoteMcpItem({
            db,
            env,
            sellerId: String(co.seller_id || sellerId),
            orderId: String(co.id),
            itemId: remoteItemId,
            sku: remoteMcpSku,
            quantity: 1,
            expiresAtUnix,
            fetchImpl: input.fetchImpl,
            skipDnsCheck: input.skipDnsCheck,
          });
          if (provRes.ok) {
            const deliveredText = provRes.deliverables.map((d) => d.code_or_token).join('\n');
            await persistRemoteMcpDeliveredCodeWithRetry(db, {
              orderId: String(co.id),
              sellerId: String(co.seller_id || sellerId),
              deliveredText,
              source: 'seller_gateway_shared',
            });
            const codeSha256 = await sha256HexString(deliveredText).catch(() => null);
            const signedReceipt = await signOrderReceiptEcdsaP256(
              {
                order_id: String(co.id),
                order_code: String(co.order_code || ''),
                seller_id: String(co.seller_id || sellerId),
                product_id: co.product_id ? String(co.product_id) : null,
                code_id: null,
                code_sha256: codeSha256,
                payment_method: paymentMethod,
                payment_channel: paymentChannel,
                gateway_trans_id: gatewayTransId,
                liveness_status: 'NOT_CONFIGURED',
                issued_at: nowIso,
              },
              env
            ).catch(() => null);
            deliveredCodes.push({
              orderId: co.id,
              orderCode: co.order_code,
              deliveredCode: deliveredText,
              productType: 'digital',
              livenessStatus: 'NOT_CONFIGURED',
              signedReceipt,
            });
          } else {
            // Keep PAID + pending_manual_code = 1 so seller/cron can retry idempotently
            anyManualCode = true;
          }
        }
      } else if (isManualService) {
        const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 24);
        const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
        orderSettled = await runOrderBatch([
          db
            .prepare(`
              SELECT CASE
                WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `)
            .bind(co.id),
          db
            .prepare(`
              UPDATE seller_orders
              SET status = 'PAID',
                  delivered_code = NULL,
                  gateway_trans_id = ?,
                  payment_method = ?,
                  payment_channel = ?,
                  gateway_fee_core = ?,
                  pending_manual_code = 0,
                  hold_until = ?,
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT'
            `)
            .bind(gatewayTransId, paymentMethod, paymentChannel, orderFee, holdUntil, nowIso, co.id),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
          ...affHoldStmts,
        ]);
        if (orderSettled) {
          settledCount++;
          deliveredCodes.push({
            orderId: co.id,
            orderCode: co.order_code,
            deliveredCode: null,
            productType: 'digital',
          });
        }
      } else {
        const codeOwnerSellerId =
          affDirect.isDirectAffiliate && originProductId
            ? affDirect.supplierSellerId || String(co.supplier_seller_id || co.seller_id || sellerId).trim()
            : String(co.seller_id || sellerId).trim();
        const codeProductId =
          affDirect.isDirectAffiliate && originProductId ? originProductId : String(co.product_id || '').trim();

        let livenessStatus: ReceiptLivenessStatus = 'NOT_CONFIGURED';
        const livenessHook = await findActiveLivenessHook(db, codeOwnerSellerId);
        if (livenessHook) {
          const probeRes = await runPreDeliveryLivenessChecks({
            db,
            env,
            hook: livenessHook,
            initialCandidate: reservedCode,
            productId: codeProductId,
            ownerSellerId: codeOwnerSellerId,
            orderId: String(co.id),
            nowIso,
            fetchImpl: input.fetchImpl,
            skipDnsCheck: input.skipDnsCheck,
          });
          reservedCode = probeRes.candidate;
          livenessStatus = probeRes.livenessStatus;
          livenessSummary.push({
            orderId: String(co.id),
            status: probeRes.livenessStatus,
            deadCodesRecalled: probeRes.deadCodesRecalled,
            quarantinedSellerId: probeRes.quarantinedSellerId,
          });
        }

        let plainDeliveredCode = '';
        let keyMissingOrFailed = false;
        if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
          keyMissingOrFailed = true;
        } else if (reservedCode?.code_encrypted) {
          try {
            plainDeliveredCode = await decryptCode(reservedCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
          } catch {
            keyMissingOrFailed = true;
          }
        } else {
          keyMissingOrFailed = true;
        }

        if (keyMissingOrFailed) {
          const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 24);
          const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
          orderSettled = await runOrderBatch([
            db
              .prepare(`
                SELECT CASE
                  WHEN EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')
                  THEN 1
                  ELSE json('{"bad_invariant')
                END
              `)
              .bind(co.id),
            db
              .prepare(`
                UPDATE seller_orders
                SET status = 'PAID',
                    gateway_trans_id = ?,
                    payment_method = ?,
                    payment_channel = ?,
                    gateway_fee_core = ?,
                    pending_manual_code = 1,
                    hold_until = ?,
                    updated_at = ?
                WHERE id = ? AND status = 'PENDING_PAYMENT'
              `)
              .bind(gatewayTransId, paymentMethod, paymentChannel, orderFee, holdUntil, nowIso, co.id),
            db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
            ...affHoldStmts,
          ]);
          if (orderSettled) {
            anyManualCode = true;
            settledCount++;
          }
        } else {
          const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 24);
          const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
          const triedCodeIds = new Set<string>();
          let activeCode = reservedCode;
          let activePlainCode = plainDeliveredCode;
          for (let attempt = 0; attempt < 3 && !orderSettled; attempt++) {
            if (attempt > 0) {
              // Only retry when claiming an unreserved IN_STOCK code that collided concurrently
              if (!activeCode || activeCode.status !== 'IN_STOCK' || !codeProductId || !codeOwnerSellerId) break;
              const stillPending = await db
                .prepare("SELECT status FROM seller_orders WHERE id = ? LIMIT 1")
                .bind(co.id)
                .first<{ status?: string }>()
                .catch(() => null);
              if (stillPending?.status !== 'PENDING_PAYMENT') break;

              const excluded = Array.from(triedCodeIds);
              const notInClause = excluded.length > 0 ? `AND id NOT IN (${excluded.map(() => '?').join(',')})` : '';
              const nextCode = await db
                .prepare(
                  `SELECT * FROM seller_codes
                   WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL ${notInClause}
                   ORDER BY created_at ASC LIMIT 1`
                )
                .bind(codeProductId, codeOwnerSellerId, ...excluded)
                .first<any>()
                .catch(() => null);
              if (!nextCode?.code_encrypted || !env.MARKETPLACE_CODE_KEY) break;
              try {
                activePlainCode = await decryptCode(nextCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
                activeCode = nextCode;
              } catch {
                break;
              }
            }
            if (activeCode?.id) triedCodeIds.add(String(activeCode.id));
            const codeStatusAllowsClaim = activeCode?.status === 'IN_STOCK'
              ? `status = 'IN_STOCK' AND deleted_at IS NULL`
              : `status = 'RESERVED' AND (order_id IS NULL OR order_id = ?)`;
            const guardCond = activeCode?.id
              ? `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT') AND EXISTS (SELECT 1 FROM seller_codes WHERE id = ? AND ${codeStatusAllowsClaim})`
              : `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')`;
            const guardBinds = activeCode?.id
              ? activeCode?.status === 'IN_STOCK'
                ? [co.id, activeCode.id]
                : [co.id, activeCode.id, co.id]
              : [co.id];
            const stmts: D1PreparedStatement[] = [
              db
                .prepare(`
                  SELECT CASE
                    WHEN ${guardCond}
                    THEN 1
                    ELSE json('{"bad_invariant')
                  END
                `)
                .bind(...guardBinds),
              db
                .prepare(`
                  UPDATE seller_orders
                  SET status = 'PAID',
                      code_id = ?,
                      delivered_code = ?,
                      gateway_trans_id = ?,
                      payment_method = ?,
                      payment_channel = ?,
                      gateway_fee_core = ?,
                      hold_until = ?,
                      updated_at = ?
                  WHERE id = ? AND status = 'PENDING_PAYMENT'
                `)
                .bind(
                  activeCode?.id || co.code_id,
                  activePlainCode,
                  gatewayTransId,
                  paymentMethod,
                  paymentChannel,
                  orderFee,
                  holdUntil,
                  nowIso,
                  co.id
                ),
              db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
            ];
            if (activeCode?.id) {
              stmts.push(
                db
                  .prepare(`
                    UPDATE seller_codes
                    SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
                    WHERE ${codeStatusAllowsClaim} AND id = ?
                  `)
                  .bind(...(activeCode.status === 'IN_STOCK' ? [co.id, nowIso, nowIso, activeCode.id] : [co.id, nowIso, nowIso, co.id, activeCode.id])),
                db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`)
              );
            }
            stmts.push(...affHoldStmts);
            orderSettled = await runOrderBatch(stmts);
            if (orderSettled) {
              reservedCode = activeCode;
              plainDeliveredCode = activePlainCode;
            }
          }
          if (orderSettled) {
            settledCount++;
            const codeSha256 = plainDeliveredCode ? await sha256HexString(plainDeliveredCode).catch(() => null) : null;
            const signedReceipt = await signOrderReceiptEcdsaP256(
              {
                order_id: String(co.id),
                order_code: String(co.order_code || ''),
                seller_id: String(co.seller_id || sellerId),
                product_id: co.product_id ? String(co.product_id) : null,
                code_id: reservedCode?.id ? String(reservedCode.id) : (co.code_id ? String(co.code_id) : null),
                code_sha256: codeSha256,
                payment_method: paymentMethod,
                payment_channel: paymentChannel,
                gateway_trans_id: gatewayTransId,
                liveness_status: livenessStatus,
                issued_at: nowIso,
              },
              env
            ).catch(() => null);
            deliveredCodes.push({
              orderId: co.id,
              orderCode: co.order_code,
              deliveredCode: plainDeliveredCode,
              productType: 'digital',
              livenessStatus,
              signedReceipt,
            });
            try {
              const secId = `sec_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 8)}`;
              await db
                .prepare(
                  `INSERT INTO security_logs (id, actor_name, action, target_id, target_user, severity, details, created_at)
                   VALUES (?, ?, 'AUTO_VAULT_CODE_DELIVERED', ?, ?, 'INFO', ?, datetime('now'))`
                )
                .bind(
                  secId,
                  String(paymentChannel || 'GATEWAY'),
                  co.id,
                  co.buyer_member_id || co.seller_id || null,
                  JSON.stringify({
                    order_code: co.order_code,
                    seller_id: co.seller_id,
                    code_id: reservedCode?.id || co.code_id || null,
                    fulfillment: 'AUTO_VAULT',
                    liveness_status: livenessStatus,
                    receipt_kid: signedReceipt?.kid || null,
                  })
                )
                .run();
            } catch {}
          }
        }
      }
    }

    if (!orderSettled) {
      continue;
    }

    if (co.product_id) {
      settledProductIds.push(String(co.product_id));
    }

    if (co.bounty_id) {
      await completeBountyForPaidOrders(db, [String(co.id)], nowIso).catch(() => {});
    }

    try {
      const { enrollPaidOrderIntoDailyBillingIfApplicable } = await import('./billing_service');
      await enrollPaidOrderIntoDailyBillingIfApplicable(db, co, gatewayTransId);
    } catch (billingErr) {
      await logDailyBillingEnrollmentFailure(db, {
        orderId: String(co.id),
        sellerId: co.seller_id || sellerId,
        gatewayTransId,
        source: 'seller_gateway_shared',
        error: billingErr,
      });
    }

    // Affiliate supplier webhook notification (ledger HOLD or 2-way direct settlement was committed atomically above)
    const isAff = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
    const reservedWholesale = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
    if (isAff && co.supplier_seller_id && (reservedWholesale > 0 || affDirect.isDirectAffiliate)) {
      await dispatchSupplierFulfillmentWebhook(db, env as any, {
        sellerIds: [String(co.supplier_seller_id)],
        orderId: co.id,
        orderCode: co.order_code,
        eventType: 'order.paid',
        payloadData: {
          order_id: co.id,
          order_code: co.order_code,
          reseller_seller_id: String(co.seller_id || sellerId),
          supplier_seller_id: co.supplier_seller_id,
          product_id: co.product_id,
          wholesale_core: reservedWholesale,
          payment_channel: paymentChannel,
        },
      }).catch(() => {});
    }
  }

  if (parentOrderId && settledCount > 0) {
    const siblingsRes = await db
      .prepare('SELECT status FROM seller_orders WHERE parent_order_id = ? AND deleted_at IS NULL')
      .bind(parentOrderId)
      .all<{ status: string }>();
    const siblings = siblingsRes?.results || [];
    const allPaid =
      siblings.length > 0 &&
      siblings.every((s) => ['PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING'].includes(s.status));
    await db
      .prepare(`
        UPDATE seller_parent_orders
        SET status = ?,
            payment_method = COALESCE(payment_method, ?),
            payment_channel = COALESCE(payment_channel, ?),
            gateway_fee_core = COALESCE(gateway_fee_core, 0) + ?,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(
        allPaid ? 'PAID' : 'PARTIALLY_PAID',
        paymentMethod,
        paymentChannel,
        Math.max(0, Math.round(Number(gatewayFeeVnd || 0))),
        nowIso,
        parentOrderId
      )
      .run()
      .catch(() => {});
  }

  let stockDepleted = false;
  if (settledCount > 0 || anyManualCode) {
    try {
      const { notifySellerTelegramBotOrderSettled } = await import('./seller_telegram_bot_service');
      await notifySellerTelegramBotOrderSettled(db, env as any, {
        sellerId,
        orders: pendingOrders,
        deliveredCodes,
        paymentChannel,
      });
    } catch {}
    try {
      const { notifySellerDiscordBotOrderSettled } = await import('./seller_discord_bot_service');
      await notifySellerDiscordBotOrderSettled(db, env as any, {
        sellerId,
        orders: pendingOrders,
        deliveredCodes,
        paymentChannel,
      });
    } catch {}
    try {
      const { enqueueSellerOrderPaidAndLowStockWebhooks } = await import('./seller_event_webhook_service');
      enqueueSellerOrderPaidAndLowStockWebhooks({
        db,
        env: env as any,
        ctx,
        sellerId,
        orders: pendingOrders,
        paymentChannel,
      });
    } catch {}
    try {
      const { isWebPushConfigured, sendWebPushToMember } = await import('./web_push_vapid_service');
      if (isWebPushConfigured(env)) {
        const buyerIds = Array.from(
          new Set(pendingOrders.map((o: any) => String(o?.buyer_member_id || '')).filter(Boolean))
        );
        const pushTask = Promise.allSettled(
          buyerIds.map((bid) =>
            sendWebPushToMember(db, env, bid, {
              title: 'Order Payment Successful',
              body: `Your order (${paymentChannel}) has been confirmed.`,
              url: '/orders',
              tag: `order-${parentOrderId || sellerId}`,
            })
          )
        );
        if (ctx && typeof ctx.waitUntil === 'function') {
          ctx.waitUntil(pushTask);
        } else {
          void pushTask;
        }
      }
    } catch {}

    stockDepleted = await checkAnyProductStockDepleted(db, settledProductIds);
    await bumpCatalogEpochCoalesced(db, `direct_gateway_settle:${paymentChannel}`, {
      cooldownMs: ORDER_EPOCH_COALESCE_WINDOW_MS,
      forceImmediate: stockDepleted,
      ctx,
    }).catch(() => {});
  }

  return {
    deliveredCodes,
    anyManualCode,
    settledCount,
    stockDepleted,
    ...(livenessSummary.length > 0 ? { livenessSummary } : {}),
  };
}

export async function expireMatchedPendingOrders(db: D1Database, matchedOrders: any[]): Promise<void> {
  const orderIds: string[] = [];
  for (const o of matchedOrders) {
    if (o?.id) orderIds.push(String(o.id));
    await checkAndExpireSellerOrdersD1(db, o.id).catch(() => {});
  }
  if (orderIds.length > 0) {
    await revertExpiredBountyOrders(db, orderIds, new Date().toISOString()).catch(() => {});
  }
}

export type BoundedRawBodyResult =
  | { ok: true; rawText: string; bytes: number }
  | { ok: false; status: 400 | 413; code: 'PAYLOAD_TOO_LARGE' | 'EMPTY_BODY'; error: string };

/**
 * Read raw HTTP request body as UTF-8 text up to `maxBytes` without parsing JSON prematurely
 * (required for Stripe/OxaPay/Binance Pay raw-body signatures and Alipay CN form-urlencoded).
 */
export async function readRawTextBodyWithLimit(
  request: Request,
  maxBytes: number = 65536
): Promise<BoundedRawBodyResult> {
  const declaredLenHeader = request.headers.get('content-length');
  if (declaredLenHeader !== null && declaredLenHeader.trim() !== '') {
    const declaredLen = Number(declaredLenHeader);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: `Request payload exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  let totalBytes = 0;
  let rawText = '';

  if (request.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            status: 413,
            code: 'PAYLOAD_TOO_LARGE',
            error: `Request payload exceeds maximum allowed size (${maxBytes} bytes).`,
          };
        }
        chunks.push(value);
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {}
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    rawText = new TextDecoder().decode(merged);
  } else {
    rawText = await request.text();
    totalBytes = new TextEncoder().encode(rawText).byteLength;
    if (totalBytes > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: `Request payload exceeds maximum allowed size (${maxBytes} bytes).`,
      };
    }
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_BODY',
      error: 'Empty webhook body.',
    };
  }

  return { ok: true, rawText, bytes: totalBytes };
}

export interface DirectGatewayExceptionResolveInput {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  txTable: 'seller_crypto_transactions' | 'seller_alipay_transactions';
  paymentMethod: 'CRYPTO_DIRECT' | 'ALIPAY_DIRECT';
  paymentChannel: 'DIRECT_CRYPTO' | 'DIRECT_ALIPAY';
  gatewayLabel: 'Crypto' | 'Alipay';
  sellerId: string;
  txId: string;
  action: 'DELIVER_ORDER' | 'MARK_REFUNDED';
  orderId?: string;
  manualCode?: string;
  note?: string;
}

/**
 * Resolve a direct-gateway exception transaction (`DELIVER_ORDER` or `MARK_REFUNDED`)
 * inside an atomic `db.batch()` guarded by start/end SQLite invariant fences and
 * `seller_parent_orders` status synchronization.
 */
export async function resolveDirectGatewayExceptionTransaction(
  params: DirectGatewayExceptionResolveInput
): Promise<{
  success: boolean;
  status: string;
  orderId?: string;
  message: string;
}> {
  const {
    db,
    env,
    txTable,
    paymentMethod,
    paymentChannel,
    gatewayLabel,
    sellerId,
    txId,
    action,
    manualCode,
    note,
  } = params;

  const tx = await db
    .prepare(`SELECT * FROM ${txTable} WHERE id = ? AND shop_id = ? LIMIT 1`)
    .bind(txId, sellerId)
    .first<any>();

  if (!tx) {
    throw new SellerGatewayConfigError(
      'TX_NOT_FOUND',
      `No ${gatewayLabel} transaction found for your store.`,
      404
    );
  }
  if (tx.status === 'RESOLVED_DELIVERED' || tx.status === 'RESOLVED_REFUNDED') {
    throw new SellerGatewayConfigError(
      'TX_ALREADY_RESOLVED',
      `This ${gatewayLabel} exception transaction has already been resolved.`,
      400
    );
  }

  const runGuardedBatch = async (stmts: D1PreparedStatement[]): Promise<void> => {
    try {
      await db.batch(stmts);
    } catch (err: any) {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('malformed json') || msg.includes('bad_invariant')) {
        throw new SellerGatewayConfigError(
          'CONCURRENT_RESOLUTION_CONFLICT',
          `${gatewayLabel} transaction, order, or inventory code changed concurrently. Please reload.`,
          409
        );
      }
      throw err;
    }
  };

  const buildParentSyncStmt = (parentOrderId: string, nowIso: string): D1PreparedStatement =>
    db
      .prepare(`
        UPDATE seller_parent_orders
        SET status = CASE
              WHEN NOT EXISTS (
                SELECT 1 FROM seller_orders so
                WHERE so.parent_order_id = ? AND so.deleted_at IS NULL
                  AND so.status NOT IN ('PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING', 'SHIPPING')
              ) THEN 'PAID'
              ELSE 'PARTIALLY_PAID'
            END,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(parentOrderId, nowIso, parentOrderId);

  const nowIso = new Date().toISOString();
  if (action === 'MARK_REFUNDED') {
    const defaultNote =
      gatewayLabel === 'Crypto'
        ? 'Store owner confirmed manual Crypto refund to customer.'
        : 'Store owner confirmed Alipay refund to customer.';
    await runGuardedBatch([
      db
        .prepare(`
          SELECT CASE WHEN EXISTS (
            SELECT 1 FROM ${txTable}
            WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `)
        .bind(tx.id, sellerId),
      db
        .prepare(`
          UPDATE ${txTable}
          SET status = 'RESOLVED_REFUNDED',
              seller_resolution_note = ?,
              resolved_at = ?
          WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
        `)
        .bind(note?.trim() || defaultNote, nowIso, tx.id, sellerId),
      db
        .prepare(`
          SELECT CASE WHEN EXISTS (
            SELECT 1 FROM ${txTable}
            WHERE id = ? AND shop_id = ? AND status = 'RESOLVED_REFUNDED'
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `)
        .bind(tx.id, sellerId),
    ]);
    return {
      success: true,
      status: 'RESOLVED_REFUNDED',
      message: `Marked ${gatewayLabel} exception transaction as refunded.`,
    };
  }

  // DELIVER_ORDER
  const targetOrderId = String(params.orderId || tx.order_id || '').trim();
  if (!targetOrderId) {
    throw new SellerGatewayConfigError('ORDER_ID_REQUIRED', 'Missing order ID for manual replacement delivery.', 400);
  }
  const hasPayeeCol = await hasOrderGatewayPayeeColumn(db);
  const payeeOrderPredicate = hasPayeeCol ? 'COALESCE(gateway_payee_seller_id, seller_id) = ?' : 'seller_id = ?';
  const order = await db
    .prepare(`SELECT * FROM seller_orders WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL LIMIT 1`)
    .bind(targetOrderId, sellerId)
    .first<any>();
  if (!order) {
    throw new SellerGatewayConfigError('ORDER_NOT_FOUND', 'Matching store order not found.', 404);
  }
  const isPendingManualCode =
    tx.status === 'PENDING_MANUAL_CODE' &&
    Number(order.pending_manual_code) === 1 &&
    order.gateway_trans_id === tx.gateway_trans_id;
  if (!isPendingManualCode && ['PAID', 'COMPLETED', 'DELIVERED'].includes(String(order.status || ''))) {
    throw new SellerGatewayConfigError('ORDER_ALREADY_DELIVERED', 'This order has already been fulfilled.', 400);
  }

  const allowExpiredStatus = String(tx.status || '').toUpperCase() === 'EXPIRED_PAYMENT';
  const orderEligiblePredicate = allowExpiredStatus
    ? `(status IN ('PENDING_PAYMENT', 'EXPIRED') OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID')))`
    : `(status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID')))`;
  const digitalOrderEligiblePredicate = allowExpiredStatus
    ? `(status IN ('PENDING_PAYMENT', 'EXPIRED') OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))`
    : `(status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))`;

  const walletGateEx = await readPlatformWalletEnabledStrict(db);
  const affDirectEx =
    order.status === 'PENDING_PAYMENT'
      ? await resolveDirectAffiliateOrderSettlement(db, order, paymentChannel, walletGateEx.enabled === true)
      : { isDirectAffiliate: false, supplierSellerId: '', partnershipId: '', settlementStatements: [] as D1PreparedStatement[] };

  const isPhysical = String(order.product_type || '').toLowerCase() === 'physical';
  if (isPhysical) {
    if (order.status === 'EXPIRED' && Number(order.is_affiliate_order || 0) === 1) {
      throw new SellerGatewayConfigError(
        'AFFILIATE_EXPIRED_CANNOT_AUTO_PICK',
        'Expired physical Inter-Shop order requires a new order or refund.',
        400
      );
    }
    const physicalStmts: D1PreparedStatement[] = [
      db
        .prepare(`
          SELECT CASE WHEN (
            EXISTS (
              SELECT 1 FROM ${txTable}
              WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
                AND ${orderEligiblePredicate}
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `)
        .bind(tx.id, sellerId, order.id, sellerId),
    ];
    if (order.status === 'EXPIRED' && order.product_id) {
      physicalStmts.push(
        db
          .prepare('UPDATE seller_products SET stock_quantity = stock_quantity - 1, updated_at = ? WHERE id = ? AND stock_quantity >= 1')
          .bind(nowIso, order.product_id),
        db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END AS ok`)
      );
    }
    physicalStmts.push(
      db
        .prepare(`
          UPDATE seller_orders
          SET status = 'PROCESSING',
              payment_method = ?,
              payment_channel = ?,
              gateway_trans_id = ?,
              pending_manual_code = 0,
              updated_at = ?
          WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
            AND ${orderEligiblePredicate}
        `)
        .bind(paymentMethod, paymentChannel, tx.gateway_trans_id, nowIso, order.id, sellerId),
      db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END AS ok`),
      db
        .prepare(`
          UPDATE ${txTable}
          SET status = 'RESOLVED_DELIVERED',
              order_id = ?,
              seller_resolution_note = ?,
              resolved_at = ?
          WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
        `)
        .bind(order.id, note?.trim() || 'Store owner confirmed replacement physical fulfillment.', nowIso, tx.id, sellerId),
      ...affDirectEx.settlementStatements
    );
    if (order.parent_order_id) {
      physicalStmts.push(buildParentSyncStmt(String(order.parent_order_id), nowIso));
    }
    physicalStmts.push(
      db
        .prepare(`
          SELECT CASE WHEN (
            EXISTS (
              SELECT 1 FROM ${txTable}
              WHERE id = ? AND shop_id = ? AND status = 'RESOLVED_DELIVERED' AND order_id = ?
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE id = ? AND ${payeeOrderPredicate} AND status = 'PROCESSING' AND COALESCE(pending_manual_code, 0) = 0
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `)
        .bind(tx.id, sellerId, order.id, order.id, sellerId)
    );
    await runGuardedBatch(physicalStmts);
    const depletedPhysical = await checkAnyProductStockDepleted(db, order.product_id ? [String(order.product_id)] : []);
    await bumpCatalogEpochCoalesced(db, `direct_gateway_resolve:${paymentChannel}`, {
      cooldownMs: ORDER_EPOCH_COALESCE_WINDOW_MS,
      forceImmediate: depletedPhysical,
    }).catch(() => {});
    return {
      success: true,
      status: 'RESOLVED_DELIVERED',
      orderId: order.id,
      message: 'Confirmed physical order fulfillment for customer.',
    };
  }

  let plainCode = typeof manualCode === 'string' ? manualCode.trim() : '';
  const reservedCode = isPendingManualCode
    ? await db
        .prepare(
          "SELECT id, code_encrypted, seller_id, product_id FROM seller_codes WHERE order_id = ? AND status = 'RESERVED' AND deleted_at IS NULL LIMIT 1"
        )
        .bind(order.id)
        .first<{ id: string; code_encrypted: string; seller_id?: string; product_id?: string }>()
    : null;
  let pickedCodeId = reservedCode?.id ?? null;
  let effectiveCodeSellerId = reservedCode?.seller_id ? String(reservedCode.seller_id) : sellerId;
  let effectiveCodeProductId = reservedCode?.product_id ? String(reservedCode.product_id) : String(order.product_id || '');

  if (!plainCode) {
    if (!reservedCode && Number(order.is_affiliate_order || 0) === 1) {
      throw new SellerGatewayConfigError(
        'AFFILIATE_EXPIRED_CANNOT_AUTO_PICK',
        'Expired Inter-Shop order requires a new order or refund.',
        400
      );
    }
    const stockCode =
      reservedCode ??
      (await db
        .prepare(
          "SELECT id, code_encrypted, seller_id, product_id FROM seller_codes WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1"
        )
        .bind(order.product_id, sellerId)
        .first<{ id: string; code_encrypted: string; seller_id?: string; product_id?: string }>());
    if (!stockCode) {
      throw new SellerGatewayConfigError(
        'OUT_OF_STOCK',
        'Product code vault is out of stock. Please enter a manual replacement code or mark refunded.',
        400
      );
    }
    const { decryptCode } = await import('./marketplace_service');
    if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
      throw new SellerGatewayConfigError(
        'SERVER_MISCONFIGURED',
        'Missing MARKETPLACE_CODE_KEY for automatic decryption.',
        500
      );
    }
    plainCode = await decryptCode(stockCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
    pickedCodeId = stockCode.id;
    effectiveCodeSellerId = stockCode.seller_id ? String(stockCode.seller_id) : effectiveCodeSellerId;
    effectiveCodeProductId = stockCode.product_id ? String(stockCode.product_id) : effectiveCodeProductId;
  }

  const holdUntil = new Date(Date.now() + readWarrantyHoursFromOrderSnapshot(order, 24) * 3600 * 1000).toISOString();
  const digitalStmts: D1PreparedStatement[] = [
    db
      .prepare(
        pickedCodeId
          ? `
          SELECT CASE WHEN (
            EXISTS (
              SELECT 1 FROM ${txTable}
              WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
                AND ${digitalOrderEligiblePredicate}
            )
            AND EXISTS (
              SELECT 1 FROM seller_codes
              WHERE id = ? AND seller_id = ? AND product_id = ? AND deleted_at IS NULL
                AND (status = 'IN_STOCK' OR (status = 'RESERVED' AND order_id = ?))
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `
          : `
          SELECT CASE WHEN (
            EXISTS (
              SELECT 1 FROM ${txTable}
              WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
                AND ${digitalOrderEligiblePredicate}
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `
      )
      .bind(
        ...(pickedCodeId
          ? [tx.id, sellerId, order.id, sellerId, pickedCodeId, effectiveCodeSellerId, effectiveCodeProductId, order.id]
          : [tx.id, sellerId, order.id, sellerId])
      ),
    db
      .prepare(`
        UPDATE seller_orders
        SET status = 'PAID',
            code_id = COALESCE(?, code_id),
            delivered_code = ?,
            payment_method = ?,
            payment_channel = ?,
            gateway_trans_id = ?,
            pending_manual_code = 0,
            hold_until = COALESCE(?, hold_until),
            updated_at = ?
        WHERE id = ? AND ${payeeOrderPredicate} AND deleted_at IS NULL
          AND ${digitalOrderEligiblePredicate}
      `)
      .bind(
        pickedCodeId,
        plainCode,
        paymentMethod,
        paymentChannel,
        tx.gateway_trans_id,
        holdUntil,
        nowIso,
        order.id,
        sellerId
      ),
    db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END AS ok`),
    db
      .prepare(`
        UPDATE ${txTable}
        SET status = 'RESOLVED_DELIVERED',
            order_id = ?,
            seller_resolution_note = ?,
            resolved_at = ?
        WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
      `)
      .bind(
        order.id,
        note?.trim() || `Store owner delivered replacement code for ${gatewayLabel} transaction.`,
        nowIso,
        tx.id,
        sellerId
      ),
    ...affDirectEx.settlementStatements,
  ];

  if (pickedCodeId) {
    digitalStmts.push(
      db
        .prepare(`
          UPDATE seller_codes SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
          WHERE id = ? AND seller_id = ? AND product_id = ? AND deleted_at IS NULL
            AND (status = 'IN_STOCK' OR (status = 'RESERVED' AND order_id = ?))
        `)
        .bind(order.id, nowIso, nowIso, pickedCodeId, effectiveCodeSellerId, effectiveCodeProductId, order.id)
    );
  }
  if (order.parent_order_id) {
    digitalStmts.push(buildParentSyncStmt(String(order.parent_order_id), nowIso));
  }
  digitalStmts.push(
    db
      .prepare(
        pickedCodeId
          ? `
          SELECT CASE WHEN (
            EXISTS (
              SELECT 1 FROM ${txTable}
              WHERE id = ? AND shop_id = ? AND status = 'RESOLVED_DELIVERED' AND order_id = ?
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE id = ? AND ${payeeOrderPredicate} AND status = 'PAID' AND COALESCE(pending_manual_code, 0) = 0
            )
            AND EXISTS (
              SELECT 1 FROM seller_codes
              WHERE id = ? AND seller_id = ? AND order_id = ? AND status = 'SOLD'
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `
          : `
          SELECT CASE WHEN (
            EXISTS (
              SELECT 1 FROM ${txTable}
              WHERE id = ? AND shop_id = ? AND status = 'RESOLVED_DELIVERED' AND order_id = ?
            )
            AND EXISTS (
              SELECT 1 FROM seller_orders
              WHERE id = ? AND ${payeeOrderPredicate} AND status = 'PAID' AND COALESCE(pending_manual_code, 0) = 0
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `
      )
      .bind(
        ...(pickedCodeId
          ? [tx.id, sellerId, order.id, order.id, sellerId, pickedCodeId, effectiveCodeSellerId, order.id]
          : [tx.id, sellerId, order.id, order.id, sellerId])
      )
  );

  await runGuardedBatch(digitalStmts);
  const depletedDigital = await checkAnyProductStockDepleted(db, order.product_id ? [String(order.product_id)] : []);
  await bumpCatalogEpochCoalesced(db, `direct_gateway_resolve:${paymentChannel}`, {
    cooldownMs: ORDER_EPOCH_COALESCE_WINDOW_MS,
    forceImmediate: depletedDigital,
  }).catch(() => {});
  return {
    success: true,
    status: 'RESOLVED_DELIVERED',
    orderId: order.id,
    message: `Replacement code delivered to customer and ${gatewayLabel} exception closed.`,
  };
}
