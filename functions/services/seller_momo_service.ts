/**
 * Seller Direct MoMo Gateway Service (MOMO_DIRECT — Wave 1)
 * - Follows official MoMo API v2 specification (developers.momo.vn): captureWallet + IPN SHA-256
 * - Funds settle directly to the Seller MoMo Merchant account (Zero Platform Custody)
 * - Rule 10.2 Fail-Closed AES-256-GCM encryption for access_key & secret_key
 */
import { ensureMarketplaceSchema } from './d1_service';
import { getMarketplaceConfig, MarketplaceConfig } from './marketplace_service';
import { creditOrderSponsoredAttribution, logSponsoredRoasSyncError } from './sponsored_slots_service';
import {
  SellerGatewayConfigError,
  decryptGatewaySecret,
  expireMatchedPendingOrders,
  hashSecretSha256,
  hasOrderGatewayPayeeColumn,
  settleDirectGatewayOrders,
  timingSafeEqualStr,
} from './seller_gateway_shared';
import { secureRandomFloat } from './secure_random';

export interface SellerMomoConfigRow {
  seller_id: string;
  shop_id: string;
  partner_code: string;
  access_key_encrypted?: string | null;
  access_key_prefix?: string | null;
  secret_key_encrypted?: string | null;
  secret_key_prefix?: string | null;
  webhook_secret_hash?: string | null;
  environment: 'sandbox' | 'production' | string;
  is_active: number;
  admin_locked: number;
  admin_lock_reason?: string | null;
  connection_verified: number;
  last_verified_at?: string | null;
  last_webhook_at?: string | null;
  unauth_fail_count_1h: number;
  unauth_fail_window_started_at?: string | null;
  fee_debt_core: number;
  total_orders: number;
  total_volume_vnd: number;
  total_fee_vnd: number;
  created_at?: string;
  updated_at?: string;
}

// S6.4: memoize per D1 binding so public/polled paths never re-run 9+ DDL statements per request.
const _momoSchemaVerifiedDbs = new WeakSet<object>();
const _momoSchemaInflight = new WeakMap<object, Promise<void>>();

export async function ensureSellerMomoSchema(db: D1Database): Promise<void> {
  if (!db || typeof db !== 'object') return ensureSellerMomoSchemaUncached(db);
  if (_momoSchemaVerifiedDbs.has(db)) return;
  const pending = _momoSchemaInflight.get(db);
  if (pending) return pending;
  const run = ensureSellerMomoSchemaUncached(db)
    .then(() => {
      _momoSchemaVerifiedDbs.add(db);
    })
    .finally(() => {
      _momoSchemaInflight.delete(db);
    });
  _momoSchemaInflight.set(db, run);
  return run;
}

async function ensureSellerMomoSchemaUncached(db: D1Database): Promise<void> {
  await ensureMarketplaceSchema(db);
  const ddlStmts = [
    `CREATE TABLE IF NOT EXISTS seller_momo_config (
      seller_id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      partner_code TEXT NOT NULL DEFAULT '',
      access_key_encrypted TEXT DEFAULT NULL,
      access_key_prefix TEXT DEFAULT NULL,
      secret_key_encrypted TEXT DEFAULT NULL,
      secret_key_prefix TEXT DEFAULT NULL,
      webhook_secret_hash TEXT DEFAULT NULL,
      environment TEXT NOT NULL DEFAULT 'sandbox',
      is_active INTEGER NOT NULL DEFAULT 0,
      admin_locked INTEGER NOT NULL DEFAULT 0,
      admin_lock_reason TEXT DEFAULT NULL,
      connection_verified INTEGER NOT NULL DEFAULT 0,
      last_verified_at TEXT DEFAULT NULL,
      last_webhook_at TEXT DEFAULT NULL,
      unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
      unauth_fail_window_started_at TEXT DEFAULT NULL,
      fee_debt_core INTEGER NOT NULL DEFAULT 0,
      total_orders INTEGER NOT NULL DEFAULT 0,
      total_volume_vnd INTEGER NOT NULL DEFAULT 0,
      total_fee_vnd INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    `CREATE TABLE IF NOT EXISTS seller_momo_transactions (
      id TEXT PRIMARY KEY,
      order_id TEXT DEFAULT NULL,
      parent_order_id TEXT DEFAULT NULL,
      shop_id TEXT NOT NULL,
      buyer_member_id TEXT DEFAULT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      gateway_trans_id TEXT NOT NULL,
      request_id TEXT DEFAULT NULL,
      pay_type TEXT DEFAULT NULL,
      gateway_fee_vnd INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      exception_code TEXT DEFAULT NULL,
      raw_payload_hash TEXT DEFAULT NULL,
      seller_resolution_note TEXT DEFAULT NULL,
      refund_request_id TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    'ALTER TABLE seller_momo_transactions ADD COLUMN refund_request_id TEXT DEFAULT NULL;',
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_smt_gateway_trans_id ON seller_momo_transactions(gateway_trans_id);',
    'CREATE INDEX IF NOT EXISTS idx_smt_shop_time ON seller_momo_transactions(shop_id, created_at DESC);',
    'CREATE INDEX IF NOT EXISTS idx_smt_order ON seller_momo_transactions(order_id);',
    `CREATE TABLE IF NOT EXISTS seller_momo_payment_sessions (
      session_key TEXT PRIMARY KEY,
      parent_order_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      order_ref TEXT NOT NULL,
      amount_vnd INTEGER NOT NULL DEFAULT 0,
      pay_url TEXT NOT NULL,
      qr_code_url TEXT DEFAULT NULL,
      deeplink TEXT DEFAULT NULL,
      request_id TEXT DEFAULT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`,
    'CREATE INDEX IF NOT EXISTS idx_smps_expires ON seller_momo_payment_sessions(expires_at);',
  ];
  for (const sql of ddlStmts) {
    await db.prepare(sql).run().catch(() => {});
  }
}

export async function hmacSha256Hex(rawData: string, secretKey: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawData));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildMomoCreateRawSignature(p: {
  accessKey: string;
  amount: number;
  extraData: string;
  ipnUrl: string;
  orderId: string;
  orderInfo: string;
  partnerCode: string;
  redirectUrl: string;
  requestId: string;
  requestType: string;
}): string {
  return [
    `accessKey=${p.accessKey}`,
    `amount=${p.amount}`,
    `extraData=${p.extraData}`,
    `ipnUrl=${p.ipnUrl}`,
    `orderId=${p.orderId}`,
    `orderInfo=${p.orderInfo}`,
    `partnerCode=${p.partnerCode}`,
    `redirectUrl=${p.redirectUrl}`,
    `requestId=${p.requestId}`,
    `requestType=${p.requestType}`,
  ].join('&');
}

export function buildMomoIpnRawSignature(p: {
  accessKey: string;
  amount: number | string;
  extraData: string;
  message: string;
  orderId: string;
  orderInfo: string;
  orderType: string;
  partnerCode: string;
  payType: string;
  requestId: string;
  responseTime: number | string;
  resultCode: number | string;
  transId: number | string;
}): string {
  return [
    `accessKey=${p.accessKey}`,
    `amount=${p.amount}`,
    `extraData=${p.extraData}`,
    `message=${p.message}`,
    `orderId=${p.orderId}`,
    `orderInfo=${p.orderInfo}`,
    `orderType=${p.orderType}`,
    `partnerCode=${p.partnerCode}`,
    `payType=${p.payType}`,
    `requestId=${p.requestId}`,
    `responseTime=${p.responseTime}`,
    `resultCode=${p.resultCode}`,
    `transId=${p.transId}`,
  ].join('&');
}

export function evaluateSellerMomoEligibility(params: {
  momoConfig?: SellerMomoConfigRow | null;
  marketplaceConfig: MarketplaceConfig;
  isAffiliate?: boolean;
  wholesaleNeededCore?: number;
  sellerOwnerCoreBalance?: number;
  skipCoreWholesaleCheck?: boolean;
  directSettlementMode?: 'SUPPLIER_DIRECT' | 'RESELLER_DIRECT' | null;
}): { eligible: boolean; reason?: string } {
  const {
    momoConfig,
    marketplaceConfig,
    isAffiliate = false,
    wholesaleNeededCore = 0,
    sellerOwnerCoreBalance = 0,
  } = params;
  if (!marketplaceConfig.direct_momo_global_enabled) {
    return { eligible: false, reason: 'GLOBAL_DIRECT_MOMO_DISABLED' };
  }
  if (!momoConfig || Number(momoConfig.is_active) !== 1) {
    return { eligible: false, reason: 'SELLER_MOMO_NOT_ENABLED' };
  }
  if (Number(momoConfig.admin_locked) === 1) {
    return { eligible: false, reason: 'SELLER_MOMO_ADMIN_LOCKED' };
  }
  if (!momoConfig.partner_code || !momoConfig.access_key_encrypted || !momoConfig.secret_key_encrypted) {
    return { eligible: false, reason: 'SELLER_MOMO_INCOMPLETE_CREDENTIALS' };
  }
  const bypassCoreWholesaleCheck = Boolean(
    params.skipCoreWholesaleCheck ||
      (params.directSettlementMode &&
        marketplaceConfig.platform_wallet_enabled !== true &&
        marketplaceConfig.affiliate_direct_settlement_enabled !== false)
  );
  if (isAffiliate && !bypassCoreWholesaleCheck && wholesaleNeededCore > 0 && sellerOwnerCoreBalance < wholesaleNeededCore) {
    return { eligible: false, reason: 'SELLER_INSUFFICIENT_CORE_WHOLESALE_RESERVE' };
  }
  return { eligible: true };
}

export function getMomoApiEndpoint(environment?: string): string {
  return String(environment || 'sandbox').toLowerCase() === 'production'
    ? 'https://payment.momo.vn/v2/gateway/api/create'
    : 'https://test-payment.momo.vn/v2/gateway/api/create';
}

export function getMomoRefundEndpoint(environment?: string): string {
  return String(environment || 'sandbox').toLowerCase() === 'production'
    ? 'https://payment.momo.vn/v2/gateway/api/refund'
    : 'https://test-payment.momo.vn/v2/gateway/api/refund';
}

export function buildMomoRefundRawSignature(p: {
  accessKey: string;
  amount: number;
  description: string;
  orderId: string;
  partnerCode: string;
  requestId: string;
  transId: string | number;
}): string {
  return [
    `accessKey=${p.accessKey}`,
    `amount=${p.amount}`,
    `description=${p.description}`,
    `orderId=${p.orderId}`,
    `partnerCode=${p.partnerCode}`,
    `requestId=${p.requestId}`,
    `transId=${p.transId}`,
  ].join('&');
}

export async function refundMomoTransaction(params: {
  cfg: SellerMomoConfigRow;
  secretKeyMaster?: string;
  orderId: string;
  transId: string | number;
  amountVnd: number;
  description?: string;
  requestId?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  requestId: string;
  resultCode?: number;
  refundTransId?: string;
  message: string;
}> {
  const { cfg, secretKeyMaster, orderId, transId, amountVnd, description = 'Hoan tien giao dich trung lap', fetchImpl = fetch } = params;
  if (!cfg.access_key_encrypted || !cfg.secret_key_encrypted || !cfg.partner_code) {
    throw new SellerGatewayConfigError('MOMO_NOT_CONFIGURED', 'Store has not completed MoMo Merchant configuration.', 400);
  }
  const amount = Math.round(Number(amountVnd) || 0);
  if (amount < 1000) {
    throw new SellerGatewayConfigError('MOMO_MIN_AMOUNT', 'Minimum MoMo refund amount is 1,000 VND.', 400);
  }

  const accessKey = await decryptGatewaySecret(cfg.access_key_encrypted, secretKeyMaster);
  const secretKey = await decryptGatewaySecret(cfg.secret_key_encrypted, secretKeyMaster);
  const requestId = params.requestId?.trim() || `MMRF-${Date.now()}-${secureRandomFloat().toString(36).slice(2, 7).toUpperCase()}`;
  const cleanDesc = String(description || 'Hoan tien giao dich trung lap').slice(0, 120);
  const numericTransId = /^\d+$/.test(String(transId).trim()) ? Number(String(transId).trim()) : String(transId).trim();

  const rawSignature = buildMomoRefundRawSignature({
    accessKey,
    amount,
    description: cleanDesc,
    orderId,
    partnerCode: cfg.partner_code.trim(),
    requestId,
    transId: numericTransId,
  });
  const signature = await hmacSha256Hex(rawSignature, secretKey);

  try {
    const res = await fetchImpl(getMomoRefundEndpoint(cfg.environment), {
      method: 'POST',
      headers: buildMomoHttpHeaders(),
      body: JSON.stringify({
        partnerCode: cfg.partner_code.trim(),
        orderId,
        requestId,
        amount,
        transId: numericTransId,
        lang: 'vi',
        description: cleanDesc,
        signature,
      }),
      signal: AbortSignal.timeout(12000),
    });
    const { data, diagnostics } = await parseMomoApiResponse(res);
    if (!res.ok || Number(data.resultCode) !== 0) {
      return {
        success: false,
        requestId,
        resultCode: Number(data.resultCode ?? res.status),
        message:
          data.message ||
          `MoMo rejected refund request (HTTP ${res.status}${diagnostics.server ? ` · ${diagnostics.server}` : ''}).`,
      };
    }
    return {
      success: true,
      requestId,
      resultCode: 0,
      refundTransId: data.transId ? String(data.transId) : undefined,
      message: data.message || 'MoMo refund processed successfully.',
    };
  } catch (err: any) {
    return {
      success: false,
      requestId,
      message: `MoMo refund API connection error: ${err?.message || 'Timeout'}`,
    };
  }
}

export interface MomoUpstreamDiagnostics {
  httpStatus: number;
  server?: string;
  cfRay?: string;
  bodySnippet?: string;
}

export function buildMomoHttpHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': 'UniversalMall-Gateway/1.0 (+https://universal-mall-shop.pages.dev)',
  };
}

export async function parseMomoApiResponse(res: Response): Promise<{
  data: any;
  diagnostics: MomoUpstreamDiagnostics;
}> {
  const rawText = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
  let data: any = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = {};
    }
  } else if (typeof res.json === 'function') {
    data = await res.json().catch(() => ({}));
  }

  const serverHeader = typeof res.headers?.get === 'function' ? (res.headers.get('server') || '') : '';
  const cfRay = typeof res.headers?.get === 'function' ? (res.headers.get('cf-ray') || '') : '';
  const snippet = rawText
    ? rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220)
    : '';

  return {
    data,
    diagnostics: {
      httpStatus: res.status,
      ...(serverHeader ? { server: serverHeader } : {}),
      ...(cfRay ? { cfRay } : {}),
      ...(!data.message && snippet ? { bodySnippet: snippet } : {}),
    },
  };
}

export async function createMomoPaymentSession(params: {
  cfg: SellerMomoConfigRow;
  secretKeyMaster?: string;
  orderId: string;
  amountVnd: number;
  orderInfo: string;
  redirectUrl: string;
  ipnUrl: string;
  extraData?: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  success: boolean;
  payUrl?: string;
  qrCodeUrl?: string;
  deeplink?: string;
  requestId?: string;
  resultCode?: number;
  message?: string;
  upstreamDiagnostics?: MomoUpstreamDiagnostics;
}> {
  const { cfg, secretKeyMaster, orderId, amountVnd, orderInfo, redirectUrl, ipnUrl, fetchImpl = fetch } = params;
  if (!cfg.access_key_encrypted || !cfg.secret_key_encrypted || !cfg.partner_code) {
    throw new SellerGatewayConfigError('MOMO_NOT_CONFIGURED', 'Store has not completed MoMo Merchant configuration.', 400);
  }

  const rawAmountNum = Number(amountVnd);
  if (!Number.isFinite(rawAmountNum) || Math.round(rawAmountNum) < 1000) {
    throw new SellerGatewayConfigError(
      'MOMO_MIN_AMOUNT',
      'MoMo requires a minimum transaction of 1,000 VND. Please use Core Wallet for smaller orders.',
      400
    );
  }
  const amount = Math.round(rawAmountNum);

  const accessKey = await decryptGatewaySecret(cfg.access_key_encrypted, secretKeyMaster);
  const secretKey = await decryptGatewaySecret(cfg.secret_key_encrypted, secretKeyMaster);
  const requestId = `MM-${Date.now()}-${secureRandomFloat().toString(36).slice(2, 7).toUpperCase()}`;
  const requestType = 'captureWallet';
  const extraData = params.extraData || '';

  const rawSignature = buildMomoCreateRawSignature({
    accessKey,
    amount,
    extraData,
    ipnUrl,
    orderId,
    orderInfo,
    partnerCode: cfg.partner_code.trim(),
    redirectUrl,
    requestId,
    requestType,
  });
  const signature = await hmacSha256Hex(rawSignature, secretKey);

  const payload = {
    partnerCode: cfg.partner_code.trim(),
    partnerName: 'Universal Mall Store',
    storeId: cfg.seller_id,
    requestId,
    amount,
    orderId,
    orderInfo,
    redirectUrl,
    ipnUrl,
    lang: 'vi',
    extraData,
    requestType,
    signature,
  };

  const endpoint = getMomoApiEndpoint(cfg.environment);
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: buildMomoHttpHeaders(),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000),
    });
    const { data, diagnostics } = await parseMomoApiResponse(res);
    if (!res.ok || Number(data.resultCode) !== 0 || !data.payUrl) {
      return {
        success: false,
        requestId,
        resultCode: Number(data.resultCode ?? res.status),
        message:
          data.message ||
          `MoMo rejected payment initialization (HTTP ${res.status}${diagnostics.server ? ` · ${diagnostics.server}` : ''}).`,
        upstreamDiagnostics: diagnostics,
      };
    }
    return {
      success: true,
      payUrl: String(data.payUrl),
      qrCodeUrl: data.qrCodeUrl ? String(data.qrCodeUrl) : undefined,
      deeplink: data.deeplink ? String(data.deeplink) : undefined,
      requestId,
      resultCode: 0,
      message: data.message || 'OK',
    };
  } catch (err: any) {
    return {
      success: false,
      requestId,
      message: `MoMo gateway connection error: ${err?.message || 'Timeout'}`,
    };
  }
}

export async function verifyMomoIpnPayloadSignature(params: {
  cfg: SellerMomoConfigRow;
  secretKeyMaster?: string;
  payload: Record<string, any>;
}): Promise<boolean> {
  const { cfg, secretKeyMaster, payload } = params;
  const incomingSig = String(payload?.signature || '').trim().toLowerCase();
  if (!incomingSig || !cfg.access_key_encrypted || !cfg.secret_key_encrypted) return false;

  const accessKey = await decryptGatewaySecret(cfg.access_key_encrypted, secretKeyMaster);
  const secretKey = await decryptGatewaySecret(cfg.secret_key_encrypted, secretKeyMaster);

  const raw = buildMomoIpnRawSignature({
    accessKey,
    amount: payload.amount ?? 0,
    extraData: String(payload.extraData ?? ''),
    message: String(payload.message ?? ''),
    orderId: String(payload.orderId ?? ''),
    orderInfo: String(payload.orderInfo ?? ''),
    orderType: String(payload.orderType ?? 'momo_wallet'),
    partnerCode: String(payload.partnerCode ?? ''),
    payType: String(payload.payType ?? ''),
    requestId: String(payload.requestId ?? ''),
    responseTime: payload.responseTime ?? 0,
    resultCode: payload.resultCode ?? -1,
    transId: payload.transId ?? '',
  });
  const expectedSig = (await hmacSha256Hex(raw, secretKey)).toLowerCase();
  return timingSafeEqualStr(incomingSig, expectedSig);
}

export async function processMomoIpnWebhook(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any };
  cfg: SellerMomoConfigRow;
  payload: Record<string, any>;
  rawBodyText: string;
  ctx?: { waitUntil?: (promise: Promise<any>) => void } | null;
}): Promise<{
  status:
    | 'COMPLETED'
    | 'PENDING_MANUAL_CODE'
    | 'DUPLICATE_IDEMPOTENT'
    | 'GATEWAY_FAILED'
    | 'UNMATCHED'
    | 'DUPLICATE_PAYMENT'
    | 'EXPIRED_PAYMENT'
    | 'UNDERPAID';
  message: string;
  gatewayTransId: string;
  gatewayFeeVnd: number;
  matchedOrderIds?: string[];
  deliveredCodes?: any[];
}> {
  const { db, env, cfg, payload, rawBodyText } = params;
  const sellerId = cfg.seller_id;
  const nowIso = new Date().toISOString();

  const orderRef = String(payload.orderId || '').trim().toUpperCase();
  const rawTransId = String(payload.transId ?? '').trim();
  const validTransId = rawTransId && rawTransId !== '0' ? rawTransId : '';
  const gatewayTransId =
    validTransId ||
    (payload.requestId ? `MMREQ_${String(payload.requestId).trim()}` : `MMTX_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`);
  const requestId = String(payload.requestId || '').trim();
  const payType = String(payload.payType || 'qr').trim();
  const resultCode = Number(payload.resultCode ?? -1);
  const amount = Math.round(Number(payload.amount || 0));
  const rawPayloadHash = await hashSecretSha256(rawBodyText || JSON.stringify(payload));

  // 1. Atomic claim on global UNIQUE gateway_trans_id so concurrent duplicate IPNs never double-settle or double-count fees
  const claimedTxId = `smmtx_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
  const claimRes: any = await db
    .prepare(`
      INSERT OR IGNORE INTO seller_momo_transactions (
        id, order_id, parent_order_id, shop_id, buyer_member_id, amount_vnd,
        gateway_trans_id, request_id, pay_type, gateway_fee_vnd,
        status, exception_code, raw_payload_hash, seller_resolution_note, created_at
      ) VALUES (?, ?, NULL, ?, NULL, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
    `)
    .bind(
      claimedTxId,
      orderRef || null,
      sellerId,
      amount,
      gatewayTransId,
      requestId,
      payType,
      resultCode === 0 ? 'PROCESSING' : 'FAILED',
      resultCode === 0 ? null : `MOMO_RC_${resultCode}`,
      rawPayloadHash,
      resultCode === 0 ? null : `MoMo returned resultCode=${resultCode}: ${String(payload.message || '')}`,
      nowIso
    )
    .run();

  const claimWon = Number(claimRes?.meta?.changes ?? claimRes?.changes ?? 0) > 0;
  if (!claimWon) {
    const existingTx = await db
      .prepare('SELECT id, status, gateway_fee_vnd FROM seller_momo_transactions WHERE gateway_trans_id = ? LIMIT 1')
      .bind(gatewayTransId)
      .first<{ id: string; status: string; gateway_fee_vnd?: number }>();
    if (resultCode !== 0 && existingTx && existingTx.status === 'FAILED') {
      return {
        status: 'GATEWAY_FAILED',
        message: `MoMo payment was not successful (resultCode=${resultCode}).`,
        gatewayTransId,
        gatewayFeeVnd: 0,
      };
    }
    return {
      status: 'DUPLICATE_IDEMPOTENT',
      message: `MoMo transaction ${gatewayTransId} has already been processed.`,
      gatewayTransId,
      gatewayFeeVnd: Number(existingTx?.gateway_fee_vnd || 0),
    };
  }

  // 2. Reject failed / cancelled MoMo resultCode cleanly (row already inserted above as FAILED)
  if (resultCode !== 0) {
    return {
      status: 'GATEWAY_FAILED',
      message: `MoMo payment was not successful (resultCode=${resultCode}).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  // 3. Match pending/existing orders of this exact payee seller
  const hasPayeeCol = await hasOrderGatewayPayeeColumn(db);
  const payeeFilterSql = hasPayeeCol ? 'COALESCE(gateway_payee_seller_id, seller_id) = ?' : 'seller_id = ?';
  let matchedOrders: any[] = [];
  if (orderRef) {
    const res = await db
      .prepare(`
        SELECT * FROM seller_orders
        WHERE ${payeeFilterSql}
          AND (UPPER(COALESCE(shop_qr_group_code, '')) = ? OR UPPER(order_code) = ? OR UPPER(COALESCE(parent_order_id, '')) = ?)
          AND deleted_at IS NULL
        ORDER BY created_at ASC
      `)
      .bind(sellerId, orderRef, orderRef, orderRef)
      .all<any>();
    matchedOrders = res?.results || [];
  }

  const recordMomoTx = async (p: {
    status: string;
    exceptionCode?: string | null;
    parentOrderId?: string | null;
    orderId?: string | null;
    buyerMemberId?: string | null;
    feeVnd?: number;
    note?: string | null;
  }) => {
    await db
      .prepare(`
        UPDATE seller_momo_transactions
        SET order_id = ?,
            parent_order_id = ?,
            buyer_member_id = ?,
            gateway_fee_vnd = ?,
            status = ?,
            exception_code = ?,
            raw_payload_hash = ?,
            seller_resolution_note = ?
        WHERE id = ? AND shop_id = ?
      `)
      .bind(
        p.orderId || null,
        p.parentOrderId || null,
        p.buyerMemberId || null,
        Math.max(0, Math.round(Number(p.feeVnd || 0))),
        p.status,
        p.exceptionCode || null,
        rawPayloadHash,
        p.note || null,
        claimedTxId,
        sellerId
      )
      .run();
  };

  if (matchedOrders.length === 0) {
    await recordMomoTx({
      status: 'UNMATCHED',
      exceptionCode: 'UNMATCHED',
      note: `No matching order found for store orderId "${orderRef}".`,
    });
    return {
      status: 'UNMATCHED',
      message: 'No order matching MoMo reference was found.',
      gatewayTransId,
      gatewayFeeVnd: 0,
    };
  }

  const primaryOrder = matchedOrders[0];
  const parentOrderId = primaryOrder.parent_order_id || null;
  const buyerId = primaryOrder.buyer_member_id || null;

  const logDuplicateRefundRequired = async (noteText: string) => {
    const logId = `sec_mmdup_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
    await db
      .prepare(`
        INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, target_user, severity, ip_address, details, created_at)
        VALUES (?, 'momo-ipn', 'system@pine-mall.internal', 'MOMO_DUPLICATE_PAYMENT_REFUND_REQUIRED', ?, ?, 'WARN', 'momo-webhook', ?, datetime('now'))
      `)
      .bind(
        logId,
        claimedTxId,
        buyerId || sellerId,
        JSON.stringify({
          tx_id: claimedTxId,
          gateway_trans_id: gatewayTransId,
          request_id: requestId,
          order_ref: orderRef,
          parent_order_id: parentOrderId,
          seller_id: sellerId,
          amount_vnd: amount,
          note: noteText,
        })
      )
      .run()
      .catch(() => {});
  };

  // 4. Already paid check (after previous delivery)
  if (matchedOrders.every((o) => ['PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING'].includes(String(o.status || '')))) {
    const dupNote = `REFUND REQUIRED — Order already completed before MoMo IPN ${gatewayTransId} (${amount.toLocaleString('en-US')} VND).`;
    await recordMomoTx({
      status: 'DUPLICATE_PAYMENT',
      exceptionCode: 'REFUND_REQUIRED',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      note: dupNote,
    });
    await logDuplicateRefundRequired(dupNote);
    return {
      status: 'DUPLICATE_PAYMENT',
      message: 'Order was already paid (recorded as duplicate requiring refund).',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: matchedOrders.map((o) => o.id),
    };
  }

  // 5. Expiry 15-minute enforcement (guard against concurrent PAYING_CORE parent order)
  if (parentOrderId) {
    const parentStatusRow = await db
      .prepare('SELECT status FROM seller_parent_orders WHERE id = ? LIMIT 1')
      .bind(parentOrderId)
      .first<{ status?: string }>();
    if (parentStatusRow && String(parentStatusRow.status || '').toUpperCase() === 'PAYING_CORE') {
      const payingCoreNote = 'Order is currently being settled via Core Wallet (PAYING_CORE); blocked duplicate MoMo settlement.';
      await recordMomoTx({
        status: 'DUPLICATE_PAYMENT',
        exceptionCode: 'REFUND_REQUIRED',
        parentOrderId,
        orderId: primaryOrder.id,
        buyerMemberId: buyerId,
        feeVnd: 0,
        note: payingCoreNote,
      });
      await logDuplicateRefundRequired(payingCoreNote);
      return {
        status: 'DUPLICATE_PAYMENT',
        message: 'Order is being settled via Core Wallet (PAYING_CORE); duplicate MoMo settlement blocked.',
        gatewayTransId,
        gatewayFeeVnd: 0,
        matchedOrderIds: matchedOrders.map((o) => o.id),
      };
    }
  }
  const pendingOrders = matchedOrders.filter((o) => o.status === 'PENDING_PAYMENT');
  const anyExpired =
    pendingOrders.length === 0 ||
    pendingOrders.some((o) => o.expires_at && new Date(o.expires_at).getTime() <= Date.now());
  if (anyExpired) {
    await expireMatchedPendingOrders(db, matchedOrders);
    await recordMomoTx({
      status: 'EXPIRED_PAYMENT',
      exceptionCode: 'EXPIRED_PAYMENT',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      note: `MoMo IPN ${gatewayTransId} (${amount.toLocaleString('en-US')} VND) arrived after the 15-minute order expiry window.`,
    });
    return {
      status: 'EXPIRED_PAYMENT',
      message: 'Order expired after 15 minutes and stock was released; cannot auto-fulfill.',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: matchedOrders.map((o) => o.id),
    };
  }

  // 6. Verify amount matches post-Shop-Voucher price_core strictly
  const requiredAmount = pendingOrders.reduce((sum, o) => sum + (Number(o.price_core) || 0), 0);
  if (amount !== requiredAmount) {
    const isUnderpaid = amount < requiredAmount;
    await recordMomoTx({
      status: isUnderpaid ? 'UNDERPAID' : 'AMOUNT_MISMATCH',
      exceptionCode: isUnderpaid ? 'UNDERPAID' : 'AMOUNT_MISMATCH',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      note: `MoMo amount (${amount.toLocaleString('en-US')} VND) does not match net order total after Shop Voucher (${requiredAmount.toLocaleString('en-US')} VND).`,
    });
    return {
      status: 'UNDERPAID',
      message: `Payment amount (${amount.toLocaleString('en-US')} VND) does not match order total (${requiredAmount.toLocaleString('en-US')} VND).`,
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: pendingOrders.map((o) => o.id),
    };
  }

  // 7. Compute shop-borne gateway_fee_vnd (prefer explicit MoMo fee if provided, else Admin policy %)
  const mConfig = await getMarketplaceConfig(db);
  const feePct = Math.min(20, Math.max(0, Number(mConfig.momo_estimated_fee_pct ?? 1.5)));
  const explicitFee = Number(payload.fee ?? payload.gatewayFee ?? 0);
  const gatewayFeeVnd =
    Number.isFinite(explicitFee) && explicitFee > 0
      ? Math.round(explicitFee)
      : Math.round((requiredAmount * feePct) / 100);

  // 8. Atomic direct gateway settlement (Zero Platform Custody)
  const outcome = await settleDirectGatewayOrders({
    db,
    env,
    sellerId,
    paymentMethod: 'MOMO_DIRECT',
    paymentChannel: 'DIRECT_MOMO',
    gatewayTransId,
    pendingOrders,
    parentOrderId,
    gatewayFeeVnd,
    actorTag: 'direct_momo_affiliate',
    ctx: params.ctx,
  });

  if (outcome.settledCount === 0 && !outcome.anyManualCode) {
    const raceDupNote = `REFUND REQUIRED — Order was settled concurrently by another channel before MoMo IPN ${gatewayTransId} (${amount.toLocaleString('en-US')} VND) completed.`;
    await recordMomoTx({
      status: 'DUPLICATE_PAYMENT',
      exceptionCode: 'REFUND_REQUIRED',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      feeVnd: 0,
      note: raceDupNote,
    });
    await logDuplicateRefundRequired(raceDupNote);
    return {
      status: 'DUPLICATE_PAYMENT',
      message: 'Order was already settled; duplicate fees were not charged.',
      gatewayTransId,
      gatewayFeeVnd: 0,
      matchedOrderIds: pendingOrders.map((o) => o.id),
    };
  }

  const countedOrders = outcome.anyManualCode ? pendingOrders.length : outcome.settledCount;
  await db
    .prepare(`
      UPDATE seller_momo_config
      SET total_orders = total_orders + ?,
          total_volume_vnd = total_volume_vnd + ?,
          total_fee_vnd = total_fee_vnd + ?,
          last_webhook_at = ?,
          updated_at = ?
      WHERE seller_id = ?
    `)
    .bind(countedOrders, requiredAmount, gatewayFeeVnd, nowIso, nowIso, sellerId)
    .run()
    .catch(() => {});

  const note = outcome.anyManualCode
    ? `MoMo received ${amount.toLocaleString('en-US')} VND (gateway fee: ${gatewayFeeVnd.toLocaleString('en-US')} VND) — pending manual delivery.`
    : `MoMo succeeded ${amount.toLocaleString('en-US')} VND (${countedOrders} order(s), seller gateway fee: ${gatewayFeeVnd.toLocaleString('en-US')} VND).`;

  await recordMomoTx({
    status: outcome.anyManualCode ? 'PENDING_MANUAL_CODE' : 'SUCCESS',
    exceptionCode: outcome.anyManualCode ? 'PAID_WAITING_MANUAL_CODE' : null,
    parentOrderId,
    orderId: primaryOrder.id,
    buyerMemberId: buyerId,
    feeVnd: gatewayFeeVnd,
    note,
  });
  for (const po of pendingOrders) {
    await creditOrderSponsoredAttribution({ db, orderId: String(po.id) }).catch((err) =>
      logSponsoredRoasSyncError(db, { operation: 'credit', source: 'seller_momo_service', orderId: String(po.id), parentOrderId }, err)
    );
  }

  return {
    status: outcome.anyManualCode ? 'PENDING_MANUAL_CODE' : 'COMPLETED',
    message: note,
    gatewayTransId,
    gatewayFeeVnd,
    matchedOrderIds: pendingOrders.map((o) => o.id),
    deliveredCodes: outcome.deliveredCodes,
  };
}
