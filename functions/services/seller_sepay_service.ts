/**
 * Seller Direct SePay Gateway Service (DIRECT_SEPAY)
 * - Rule 10.2 Fail-Closed AES-256-GCM encryption for optional Seller SePay API Token
 * - Rule 10.1 SHA-256 hashing + constant-time verification for Seller Webhook Key
 * - Zero platform treasury minting on DIRECT_SEPAY orders
 * - Atomic wholesale settlement for Inter-Shop Affiliate DIRECT_SEPAY orders (0% default platform fee)
 */
import {
  decryptCode,
  getEffectiveDirectSepayFeePct,
  getMarketplaceConfig,
  MarketplaceConfig,
  readPlatformWalletEnabledStrict,
} from './marketplace_service';
import { checkAndExpireSellerOrdersD1, ensureMarketplaceSchema } from './d1_service';
import { dispatchSupplierFulfillmentWebhook } from './supplier_connector_service';
import { creditOrderSponsoredAttribution, logSponsoredRoasSyncError } from './sponsored_slots_service';
import {
  hasOrderGatewayPayeeColumn,
  logDailyBillingEnrollmentFailure,
  persistRemoteMcpDeliveredCodeWithRetry,
  resolveDirectAffiliateOrderSettlement,
} from './seller_gateway_shared';
import { readWarrantyHoursFromOrderSnapshot } from './contract_sla_service';
import {
  ORDER_EPOCH_COALESCE_WINDOW_MS,
  bumpCatalogEpochCoalesced,
  checkAnyProductStockDepleted,
  type WaitUntilContextLike,
} from './cache_service';
import { completeBountyForPaidOrders } from './buyer_bounty_service';
import {
  getLatestActiveReleaseForProduct,
  prepareIssueDigitalFileGrantStatement,
} from './r2_digital_delivery_service';
import { provisionSellerRemoteMcpItem } from './seller_remote_mcp_service';
import { secureRandomFloat } from './secure_random';

export class SellerSepayConfigError extends Error {
  code: string;
  httpStatus: number;
  constructor(code: string, message: string, httpStatus = 500) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface SellerSepayConfigRow {
  seller_id: string;
  is_enabled: number;
  admin_locked: number;
  admin_lock_reason?: string | null;
  bank_name: string;
  account_number: string;
  account_holder: string;
  payment_prefix: string;
  webhook_key_hash?: string | null;
  webhook_key_prefix?: string | null;
  api_token_encrypted?: string | null;
  api_token_prefix?: string | null;
  connection_verified: number;
  last_verified_at?: string | null;
  last_webhook_at?: string | null;
  unauth_fail_count_1h: number;
  unauth_fail_window_started_at?: string | null;
  fee_debt_core: number;
  total_direct_orders: number;
  total_direct_volume_vnd: number;
  created_at?: string;
  updated_at?: string;
}

export const SEPAY_WEBHOOK_FAIL_LIMIT_1H = 10;
export const SEPAY_WEBHOOK_FAIL_WINDOW_MS = 3600 * 1000;

export function evaluateSepayWebhookRateLimit(
  cfg: Pick<SellerSepayConfigRow, 'unauth_fail_count_1h' | 'unauth_fail_window_started_at' | 'updated_at'>,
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

export function timingSafeEqualStr(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length === 0 || b.length === 0) return false;
  const enc = new TextEncoder();
  const aBuf = enc.encode(a);
  const bBuf = enc.encode(b);
  if (aBuf.byteLength !== bBuf.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < aBuf.byteLength; i++) {
    diff |= aBuf[i] ^ bBuf[i];
  }
  return diff === 0;
}

export async function hashSecretSha256(raw: string): Promise<string> {
  const data = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildSepayQrUrl(params: {
  bankName: string;
  accountNumber: string;
  accountHolder?: string;
  amount: number;
  description: string;
}): string {
  const cleanBank = String(params.bankName || '').trim();
  const cleanAcc = String(params.accountNumber || '').trim();
  const amt = Math.max(0, Math.round(Number(params.amount || 0)));
  const des = String(params.description || '').trim();
  return `https://qr.sepay.vn/img?acc=${encodeURIComponent(cleanAcc)}&bank=${encodeURIComponent(cleanBank)}&amount=${amt}&des=${encodeURIComponent(des)}&template=qr_only`;
}

export function maskSecretPrefix(raw: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  if (clean.length <= 10) {
    return `${clean.slice(0, 3)}••••${clean.slice(-2)}`;
  }
  if (clean.startsWith('wcg_shp_whk_')) {
    return `${clean.slice(0, 16)}••••••••••••${clean.slice(-4)}`;
  }
  return `${clean.slice(0, 6)}••••••••${clean.slice(-4)}`;
}

export function generateSellerWebhookKey(): string {
  if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
    throw new SellerSepayConfigError('CRYPTO_UNAVAILABLE', 'WebCrypto API is required to generate webhook secret.', 500);
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `wcg_shp_whk_${hex}`;
}

async function importFailClosedAesKey(secretKeyStr?: string): Promise<CryptoKey> {
  const cleanKey = (secretKeyStr || '').trim();
  if (cleanKey.length < 16) {
    throw new SellerSepayConfigError(
      'SERVER_MISCONFIGURED',
      'Missing MARKETPLACE_CODE_KEY environment variable (>= 16 chars) to encrypt SePay API Token (Fail-Closed).',
      503
    );
  }
  const rawHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cleanKey));
  return crypto.subtle.importKey('raw', rawHash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptSellerSepayToken(plainToken: string, secretKeyStr?: string): Promise<string> {
  const clean = (plainToken || '').trim();
  if (!clean) {
    throw new SellerSepayConfigError('INVALID_TOKEN', 'SePay API Token cannot be empty.', 400);
  }
  const key = await importFailClosedAesKey(secretKeyStr);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(clean)
  );
  const ivHex = Array.from(iv).map((b) => b.toString(16).padStart(2, '0')).join('');
  const cipherHex = Array.from(new Uint8Array(encrypted))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `enc_sep_v1:${ivHex}:${cipherHex}`;
}

export async function decryptSellerSepayToken(cipherText: string, secretKeyStr?: string): Promise<string> {
  if (!cipherText || !cipherText.startsWith('enc_sep_v1:')) {
    throw new SellerSepayConfigError('INVALID_CIPHERTEXT', 'Invalid encrypted token format.', 400);
  }
  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    throw new SellerSepayConfigError('INVALID_CIPHERTEXT', 'Invalid enc_sep_v1 ciphertext structure.', 400);
  }
  const ivMatches = parts[1].match(/.{1,2}/g);
  const cipherMatches = parts[2].match(/.{1,2}/g);
  if (!ivMatches || !cipherMatches) {
    throw new SellerSepayConfigError('INVALID_CIPHERTEXT', 'Corrupted encrypted hex payload.', 400);
  }
  const key = await importFailClosedAesKey(secretKeyStr);
  const iv = new Uint8Array(ivMatches.map((h) => parseInt(h, 16)));
  const cipherBytes = new Uint8Array(cipherMatches.map((h) => parseInt(h, 16)));
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
  return new TextDecoder().decode(plainBuf);
}

// S6.4: memoize per D1 binding so public/polled paths never re-run 3+ DDL statements per request.
const _sepaySchemaVerifiedDbs = new WeakSet<object>();
const _sepaySchemaInflight = new WeakMap<object, Promise<void>>();

export async function ensureSellerSepaySchema(db: D1Database): Promise<void> {
  if (!db || typeof db !== 'object') return ensureSellerSepaySchemaUncached(db);
  if (_sepaySchemaVerifiedDbs.has(db)) return;
  const pending = _sepaySchemaInflight.get(db);
  if (pending) return pending;
  const run = ensureSellerSepaySchemaUncached(db)
    .then(() => {
      _sepaySchemaVerifiedDbs.add(db);
    })
    .finally(() => {
      _sepaySchemaInflight.delete(db);
    });
  _sepaySchemaInflight.set(db, run);
  return run;
}

async function ensureSellerSepaySchemaUncached(db: D1Database): Promise<void> {
  await ensureMarketplaceSchema(db);
  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS seller_sepay_configs (
        seller_id TEXT PRIMARY KEY,
        is_enabled INTEGER NOT NULL DEFAULT 0,
        admin_locked INTEGER NOT NULL DEFAULT 0,
        admin_lock_reason TEXT DEFAULT NULL,
        bank_name TEXT NOT NULL DEFAULT '',
        account_number TEXT NOT NULL DEFAULT '',
        account_holder TEXT NOT NULL DEFAULT '',
        payment_prefix TEXT NOT NULL DEFAULT 'SHP',
        webhook_key_hash TEXT DEFAULT NULL,
        webhook_key_prefix TEXT DEFAULT NULL,
        api_token_encrypted TEXT DEFAULT NULL,
        api_token_prefix TEXT DEFAULT NULL,
        connection_verified INTEGER NOT NULL DEFAULT 0,
        last_verified_at TEXT DEFAULT NULL,
        last_webhook_at TEXT DEFAULT NULL,
        unauth_fail_count_1h INTEGER NOT NULL DEFAULT 0,
        unauth_fail_window_started_at TEXT DEFAULT NULL,
        fee_debt_core REAL NOT NULL DEFAULT 0,
        total_direct_orders INTEGER NOT NULL DEFAULT 0,
        total_direct_volume_vnd REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    .run()
    .catch(() => {});

  await db
    .prepare('ALTER TABLE seller_sepay_configs ADD COLUMN unauth_fail_window_started_at TEXT DEFAULT NULL;')
    .run()
    .catch(() => {});

  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS seller_sepay_transactions (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        sepay_tx_id TEXT NOT NULL,
        gateway TEXT NOT NULL DEFAULT '',
        account_number TEXT NOT NULL DEFAULT '',
        amount_in REAL NOT NULL DEFAULT 0,
        transaction_content TEXT NOT NULL DEFAULT '',
        matched_parent_order_id TEXT DEFAULT NULL,
        matched_order_id TEXT DEFAULT NULL,
        buyer_member_id TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'SUCCESS',
        exception_code TEXT DEFAULT NULL,
        fee_charged_core REAL NOT NULL DEFAULT 0,
        seller_resolution_note TEXT DEFAULT NULL,
        resolved_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(seller_id, sepay_tx_id)
      );
    `)
    .run()
    .catch(() => {});
}

export function normalizePaymentPrefix(raw?: string): string {
  const clean = String(raw || 'SHP')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
  return clean.length >= 2 ? clean : 'SHP';
}

export function normalizeAccountNumber(raw?: string): string {
  return String(raw || '').replace(/\s+/g, '').trim();
}

export function generateShopQrGroupCode(nowMs = Date.now()): string {
  const bytes = new Uint8Array(3);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    bytes[0] = Math.floor(secureRandomFloat() * 255);
    bytes[1] = Math.floor(secureRandomFloat() * 255);
    bytes[2] = Math.floor(secureRandomFloat() * 255);
  }
  const suffix = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `SHP-QR-${String(nowMs).slice(-6)}-${suffix}`;
}

export function evaluateSellerQrEligibility(params: {
  sepayConfig?: SellerSepayConfigRow | null;
  marketplaceConfig: MarketplaceConfig;
  isAffiliate?: boolean;
  wholesaleNeededCore?: number;
  sellerOwnerCoreBalance?: number;
  skipCoreWholesaleCheck?: boolean;
  directSettlementMode?: 'SUPPLIER_DIRECT' | 'RESELLER_DIRECT' | null;
}): {
  eligible: boolean;
  reason?: string;
  wholesaleReserveCore: number;
} {
  const { sepayConfig, marketplaceConfig, isAffiliate, wholesaleNeededCore = 0, sellerOwnerCoreBalance = 0 } = params;
  if (!marketplaceConfig.direct_sepay_global_enabled) {
    return { eligible: false, reason: 'GLOBAL_DIRECT_SEPAY_DISABLED', wholesaleReserveCore: 0 };
  }
  if (!sepayConfig || Number(sepayConfig.is_enabled) !== 1) {
    return { eligible: false, reason: 'SELLER_SEPAY_NOT_ENABLED', wholesaleReserveCore: 0 };
  }
  if (Number(sepayConfig.admin_locked) === 1) {
    return { eligible: false, reason: 'SELLER_SEPAY_ADMIN_LOCKED', wholesaleReserveCore: 0 };
  }
  if (!sepayConfig.webhook_key_hash || !String(sepayConfig.bank_name || '').trim() || !String(sepayConfig.account_number || '').trim()) {
    return { eligible: false, reason: 'SELLER_SEPAY_INCOMPLETE_CONFIG', wholesaleReserveCore: 0 };
  }
  const walletEnabled = marketplaceConfig.platform_wallet_enabled === true;
  const debtLimit = Number(marketplaceConfig.direct_sepay_debt_limit_core || 0);
  const currentDebt = Number(sepayConfig.fee_debt_core || 0);
  if (walletEnabled && debtLimit > 0 && currentDebt >= debtLimit) {
    return { eligible: false, reason: 'SELLER_FEE_DEBT_LIMIT_REACHED', wholesaleReserveCore: 0 };
  }
  const bypassCoreWholesaleCheck = Boolean(
    params.skipCoreWholesaleCheck ||
      (params.directSettlementMode &&
        !walletEnabled &&
        marketplaceConfig.affiliate_direct_settlement_enabled !== false)
  );
  if (isAffiliate && !bypassCoreWholesaleCheck) {
    const needed = Math.max(0, Math.round(Number(wholesaleNeededCore) || 0));
    if (needed > 0 && Number(sellerOwnerCoreBalance || 0) < needed) {
      return { eligible: false, reason: 'AFFILIATE_WHOLESALE_CORE_INSUFFICIENT', wholesaleReserveCore: needed };
    }
    return { eligible: true, wholesaleReserveCore: needed };
  }
  return { eligible: true, wholesaleReserveCore: 0 };
}

export async function fetchSepayBankAccounts(
  apiToken: string,
  fetchImpl: typeof fetch = fetch
): Promise<{
  success: boolean;
  accounts: Array<{
    id: string;
    bank_brand_name: string;
    account_number: string;
    account_holder_name: string;
    label?: string;
  }>;
  error?: string;
  httpStatus?: number;
}> {
  const clean = (apiToken || '').trim();
  if (!clean) {
    return { success: false, accounts: [], error: 'Missing SePay API Token.' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetchImpl('https://my.sepay.vn/userapi/bankaccounts/list', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${clean}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      return {
        success: false,
        accounts: [],
        httpStatus: res.status,
        error: `SePay rejected connection (HTTP ${res.status}). Please check your API Token.`,
      };
    }
    const json: any = await res.json().catch(() => ({}));
    const rawList = Array.isArray(json?.bankaccounts)
      ? json.bankaccounts
      : Array.isArray(json?.data)
        ? json.data
        : [];
    const accounts = rawList.map((a: any) => ({
      id: String(a.id || ''),
      bank_brand_name: String(a.bank_brand_name || a.bank_short_name || a.bank_name || '').trim(),
      account_number: String(a.account_number || '').trim(),
      account_holder_name: String(a.account_holder_name || a.account_name || '').trim(),
      label: String(a.label || '').trim(),
    }));
    return { success: true, accounts, httpStatus: res.status };
  } catch (err: any) {
    return {
      success: false,
      accounts: [],
      error: err?.name === 'AbortError' ? 'Connection to SePay timed out (8 seconds).' : (err?.message || 'Failed to connect to SePay.'),
    };
  }
}

export async function fetchSepayRecentTransactions(
  apiToken: string,
  accountNumber?: string,
  limit = 20,
  fetchImpl: typeof fetch = fetch
): Promise<{
  success: boolean;
  transactions: Array<{
    id: string;
    gateway: string;
    accountNumber: string;
    transferAmount: number;
    transferType: string;
    content: string;
  }>;
  error?: string;
}> {
  const clean = (apiToken || '').trim();
  if (!clean) return { success: false, transactions: [], error: 'Missing API Token' };
  try {
    const qs = new URLSearchParams({ limit: String(Math.min(50, Math.max(1, limit))) });
    if (accountNumber && accountNumber.trim()) {
      qs.set('account_number', accountNumber.trim());
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetchImpl(`https://my.sepay.vn/userapi/transactions/list?${qs.toString()}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${clean}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) {
      return { success: false, transactions: [], error: `SePay HTTP ${res.status}` };
    }
    const json: any = await res.json().catch(() => ({}));
    const rawList = Array.isArray(json?.transactions)
      ? json.transactions
      : Array.isArray(json?.data)
        ? json.data
        : [];
    const transactions = rawList.map((tx: any) => ({
      id: String(tx.id || tx.reference_number || '').trim(),
      gateway: String(tx.bank_brand_name || tx.gateway || 'SePay-API').trim(),
      accountNumber: String(tx.account_number || tx.sub_account || '').trim(),
      transferAmount: Math.round(Number(tx.amount_in || tx.transferAmount || 0)),
      transferType: Number(tx.amount_in || 0) > 0 ? 'in' : String(tx.transferType || 'out').toLowerCase(),
      content: String(tx.transaction_content || tx.content || '').trim(),
    }));
    return { success: true, transactions };
  } catch (err: any) {
    return { success: false, transactions: [], error: err?.message || 'SePay fetch failed' };
  }
}

export interface DirectSepayTransferInput {
  sellerId: string;
  sepayTxId: string;
  gateway: string;
  accountNumber: string;
  amount: number;
  content: string;
  source?: 'webhook' | 'api_poll';
  ctx?: WaitUntilContextLike | null;
  skipEpochBump?: boolean;
}

export interface DirectSepaySettleResult {
  success: boolean;
  status:
    | 'COMPLETED'
    | 'DUPLICATE_IDEMPOTENT'
    | 'DUPLICATE_PAYMENT'
    | 'EXPIRED_PAYMENT'
    | 'UNDERPAID'
    | 'UNMATCHED'
    | 'ACCOUNT_MISMATCH'
    | 'PENDING_MANUAL_CODE'
    | 'PLATFORM_VOUCHER_CORE_ONLY'
    | 'AFFILIATE_WHOLESALE_NOT_RESERVED';
  message: string;
  sepayTxId: string;
  matchedOrderIds?: string[];
  deliveredCodes?: Array<{ orderId: string; orderCode: string; deliveredCode: string | null; productType: string }>;
  feeChargedCore?: number;
  settledProductIds?: string[];
  stockDepleted?: boolean;
}

/**
 * Shared atomic settlement engine for a Seller's own DIRECT_SEPAY incoming bank transfer.
 * Guarantees:
 * - Zero platform Core minting for the selling shop (payment_channel = 'DIRECT_SEPAY')
 * - Optional postpaid fee recording into seller_sepay_configs.fee_debt_core (default 0%)
 * - Affiliate wholesale transfer to Supplier Shop B backed 100% by pre-reserved real Core from Shop A owner
 * - Full exception recording into seller_sepay_transactions for Seller self-resolution
 */
export async function settleDirectSepayTransfer(
  db: D1Database,
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any },
  config: SellerSepayConfigRow,
  input: DirectSepayTransferInput
): Promise<DirectSepaySettleResult> {
  const { sellerId, sepayTxId, gateway, accountNumber, amount, content } = input;
  const nowIso = new Date().toISOString();

  const terminalStatuses = ['SUCCESS', 'PENDING_MANUAL_CODE', 'RESOLVED_DELIVERED', 'RESOLVED_REFUNDED_BANK'];
  const terminalStatusSql = terminalStatuses.map((status) => "'" + status + "'").join(', ');
  const findExistingTx = () => db
    .prepare('SELECT id, status FROM seller_sepay_transactions WHERE seller_id = ? AND sepay_tx_id = ? LIMIT 1')
    .bind(sellerId, sepayTxId)
    .first<{ id: string; status: string }>();

  const duplicateResult = (): DirectSepaySettleResult => ({
    success: true,
    status: 'DUPLICATE_IDEMPOTENT',
    message: `Transaction ${sepayTxId} has already been processed for store ${sellerId}.`,
    sepayTxId,
  });
  const existingTx = await findExistingTx();
  if (existingTx && terminalStatuses.includes(existingTx.status)) {
    return duplicateResult();
  }

  // 2. Verify incoming bank account matches seller's configured account when provided
  const cfgAccNorm = normalizeAccountNumber(config.account_number).replace(/[^0-9A-Za-z]/g, '');
  const inAccNorm = normalizeAccountNumber(accountNumber).replace(/[^0-9A-Za-z]/g, '');
  if (cfgAccNorm && inAccNorm && cfgAccNorm !== inAccNorm && !inAccNorm.endsWith(cfgAccNorm) && !cfgAccNorm.endsWith(inAccNorm)) {
    const txRowId = existingTx?.id || `ssptx_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
    await db
      .prepare(`
        INSERT OR IGNORE INTO seller_sepay_transactions (
          id, seller_id, sepay_tx_id, gateway, account_number, amount_in, transaction_content,
          status, exception_code, seller_resolution_note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'UNMATCHED', 'ACCOUNT_MISMATCH', ?, ?)
      `)
      .bind(
        txRowId,
        sellerId,
        sepayTxId,
        gateway,
        accountNumber,
        amount,
        content,
        `Receiving account (${accountNumber}) does not match configured store account (${config.account_number}).`,
        nowIso
      )
      .run()
      .catch(() => {});

    try {
      const { dispatchBillingAlert } = await import('./billing_service');
      await dispatchBillingAlert(db, env, {
        sellerId,
        eventType: 'payment_mismatch',
        webhookEventName: 'billing.payment_mismatch',
        title: 'Direct SePay Receiving Account Mismatch',
        message: `Transaction ${sepayTxId} (+${amount.toLocaleString('en-US')} VND) went to account ${accountNumber}, mismatching configured account (${config.account_number}).`,
        payloadData: {
          exception_code: 'ACCOUNT_MISMATCH',
          received_account: accountNumber,
          expected_account: config.account_number,
          amount_in_vnd: amount,
        },
        fetchImpl: env.fetchImpl,
      });
    } catch {}

    return {
      success: true,
      status: 'ACCOUNT_MISMATCH',
      message: `Receiving account (${accountNumber}) does not match configured store account.`,
      sepayTxId,
    };
  }

  // 3. Parse Daily/Cycle Subscription Code (SUB-QR-...) first
  const cleanContent = content.replace(/\u00a0/g, ' ').trim();
  const subMatch = cleanContent.match(/\b(SUB-QR-[A-Za-z0-9_-]+)\b/i);
  const compactSubContent = cleanContent.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const compactSubMatch = compactSubContent.match(/(SUBQR[A-Z0-9]{6,18})/);
  if (subMatch || compactSubMatch) {
    const matchedSubMemo = subMatch ? subMatch[1].trim().toUpperCase() : compactSubMatch![1];
    const { settleSubscriptionCycleFromSepay } = await import('./billing_service');
    const subOutcome = await settleSubscriptionCycleFromSepay(db, env, config, input, matchedSubMemo);
    if (subOutcome.handled) {
      return subOutcome.result;
    }
  }

  // 3b. Parse Shop Group Code (SHP-QR-...) or individual Child Order Code (ORD-QR-S-...)
  const groupMatch = cleanContent.match(/\b(SHP-QR-[A-Za-z0-9_-]+)\b/i);
  const childMatch = cleanContent.match(/\b(ORD-QR-S-[A-Za-z0-9_-]+)\b/i);
  const hasPayeeCol = await hasOrderGatewayPayeeColumn(db);
  const payeeFilterSql = hasPayeeCol ? 'COALESCE(gateway_payee_seller_id, seller_id) = ?' : 'seller_id = ?';

  let matchedOrders: any[] = [];
  if (groupMatch) {
    const groupCode = groupMatch[1].trim().toUpperCase();
    const res = await db
      .prepare(`
        SELECT * FROM seller_orders
        WHERE ${payeeFilterSql} AND UPPER(COALESCE(shop_qr_group_code, '')) = ? AND deleted_at IS NULL
        ORDER BY created_at ASC
      `)
      .bind(sellerId, groupCode)
      .all<any>();
    matchedOrders = res?.results || [];
  }

  if (matchedOrders.length === 0 && childMatch) {
    const orderCode = childMatch[1].trim().toUpperCase();
    const res = await db
      .prepare(`
        SELECT * FROM seller_orders
        WHERE ${payeeFilterSql} AND UPPER(order_code) = ? AND deleted_at IS NULL
        LIMIT 1
      `)
      .bind(sellerId, orderCode)
      .all<any>();
    matchedOrders = res?.results || [];
  }

  // Fallback for banks stripping dashes/spaces (e.g., "SHPQR123456ABCDEF" or "ORDQRS123456ABC")
  if (matchedOrders.length === 0) {
    const compactContent = cleanContent.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const compactGroup = compactContent.match(/(SHPQR[A-Z0-9]{10,16})/);
    const compactChild = compactContent.match(/(ORDQRS[A-Z0-9]{8,14})/);
    if (compactGroup) {
      const res = await db
        .prepare(`
          SELECT * FROM seller_orders
          WHERE ${payeeFilterSql}
            AND REPLACE(REPLACE(UPPER(COALESCE(shop_qr_group_code, '')), '-', ''), ' ', '') = ?
            AND deleted_at IS NULL
          ORDER BY created_at ASC
        `)
        .bind(sellerId, compactGroup[1])
        .all<any>();
      matchedOrders = res?.results || [];
    } else if (compactChild) {
      const res = await db
        .prepare(`
          SELECT * FROM seller_orders
          WHERE ${payeeFilterSql}
            AND REPLACE(REPLACE(UPPER(order_code), '-', ''), ' ', '') = ?
            AND deleted_at IS NULL
          LIMIT 1
        `)
        .bind(sellerId, compactChild[1])
        .all<any>();
      matchedOrders = res?.results || [];
    }
  }

  const prepareSellerTx = (p: {
    status: string;
    exceptionCode?: string | null;
    parentOrderId?: string | null;
    orderId?: string | null;
    buyerMemberId?: string | null;
    feeChargedCore?: number;
    note?: string | null;
  }, settling = false) => {
    const txRowId = existingTx?.id || `ssptx_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 7)}`;
    return db
      .prepare(`
        INSERT INTO seller_sepay_transactions (
          id, seller_id, sepay_tx_id, gateway, account_number, amount_in, transaction_content,
          matched_parent_order_id, matched_order_id, buyer_member_id,
          status, exception_code, fee_charged_core, seller_resolution_note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (seller_id, sepay_tx_id) DO UPDATE SET
          matched_parent_order_id = excluded.matched_parent_order_id,
          matched_order_id = excluded.matched_order_id,
          buyer_member_id = excluded.buyer_member_id,
          status = ${settling ? `CASE WHEN seller_sepay_transactions.status NOT IN (${terminalStatusSql})
            THEN excluded.status END` : 'excluded.status'},
          exception_code = excluded.exception_code,
          fee_charged_core = excluded.fee_charged_core,
          seller_resolution_note = excluded.seller_resolution_note
        ${settling ? '' : `WHERE seller_sepay_transactions.status NOT IN (${terminalStatusSql})`}
      `)
      .bind(
        txRowId,
        sellerId,
        sepayTxId,
        gateway,
        accountNumber || config.account_number,
        amount,
        content,
        p.parentOrderId || null,
        p.orderId || null,
        p.buyerMemberId || null,
        p.status,
        p.exceptionCode || null,
        p.feeChargedCore || 0,
        p.note || null,
        nowIso
      );
  };
  const recordSellerTx = (p: Parameters<typeof prepareSellerTx>[0]) => prepareSellerTx(p).run();

  if (matchedOrders.length === 0) {
    await recordSellerTx({
      status: 'UNMATCHED',
      exceptionCode: 'UNMATCHED',
      note: `No order found matching transfer note "${content}" for this store.`,
    });
    return {
      success: true,
      status: 'UNMATCHED',
      message: 'No matching store order found. Logged in store SePay history.',
      sepayTxId,
    };
  }

  const primaryOrder = matchedOrders[0];
  const parentOrderId = primaryOrder.parent_order_id || null;
  const buyerId = primaryOrder.buyer_member_id || null;

  // 4. Duplicate payment check (all orders in group already paid)
  const allAlreadyPaid = matchedOrders.every((o) =>
    ['PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING'].includes(String(o.status || ''))
  );
  if (allAlreadyPaid) {
    await recordSellerTx({
      status: 'DUPLICATE_PAYMENT',
      exceptionCode: 'DUPLICATE_PAYMENT',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      note: `Duplicate bank transfer (+${amount.toLocaleString('en-US')} VND) for already completed order. Store owner should review bank refund.`,
    });
    return {
      success: true,
      status: 'DUPLICATE_PAYMENT',
      message: 'Order was already paid. Duplicate transfer logged for seller review.',
      sepayTxId,
      matchedOrderIds: matchedOrders.map((o) => o.id),
    };
  }

  // 5. Expiry check
  const pendingOrders = matchedOrders.filter((o) => o.status === 'PENDING_PAYMENT');
  const anyExpired =
    pendingOrders.length === 0 ||
    pendingOrders.some(
      (o) => o.expires_at && new Date(o.expires_at).getTime() <= Date.now()
    );
  if (anyExpired) {
    for (const o of matchedOrders) {
      await checkAndExpireSellerOrdersD1(db, o.id).catch(() => {});
    }
    await recordSellerTx({
      status: 'EXPIRED_PAYMENT',
      exceptionCode: 'EXPIRED_PAYMENT',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      note: `Customer transferred ${amount.toLocaleString('en-US')} VND after the 15-minute order expiry window (stock restored). Store owner may deliver manually or refund.`,
    });
    return {
      success: true,
      status: 'EXPIRED_PAYMENT',
      message: 'Order expired after 15 minutes. Late transfer logged for resolution in Seller Portal.',
      sepayTxId,
      matchedOrderIds: matchedOrders.map((o) => o.id),
    };
  }

  // 6. Underpaid check & guard against concurrent PAYING_CORE settlement / platform voucher on same parent order
  if (parentOrderId) {
    const parentRow = await db
      .prepare(
        'SELECT status, platform_voucher_code, COALESCE(platform_discount_core, 0) AS platform_discount_core FROM seller_parent_orders WHERE id = ? LIMIT 1'
      )
      .bind(parentOrderId)
      .first<{ status?: string; platform_voucher_code?: string | null; platform_discount_core?: number }>();
    if (parentRow && String(parentRow.status || '').toUpperCase() === 'PAYING_CORE') {
      await recordSellerTx({
        status: 'DUPLICATE_PAYMENT',
        exceptionCode: 'PARENT_ORDER_PAYING_CORE',
        parentOrderId,
        orderId: primaryOrder.id,
        buyerMemberId: buyerId,
        note: `Parent order is currently paying via Core Wallet (PAYING_CORE); blocked duplicate Direct SePay settlement.`,
      });
      return {
        success: true,
        status: 'DUPLICATE_PAYMENT',
        message: 'Order is being settled via Core Wallet (PAYING_CORE); duplicate Direct SePay settlement blocked.',
        sepayTxId,
        matchedOrderIds: pendingOrders.map((o) => o.id),
      };
    }
    if (parentRow && (parentRow.platform_voucher_code || Number(parentRow.platform_discount_core || 0) > 0)) {
      await recordSellerTx({
        status: 'UNMATCHED',
        exceptionCode: 'PLATFORM_VOUCHER_CORE_ONLY',
        parentOrderId,
        orderId: primaryOrder.id,
        buyerMemberId: buyerId,
        note: `Rejected Direct SePay settlement because parent order applied a Platform Voucher (${String(parentRow.platform_voucher_code || '')}).`,
      });
      return {
        success: true,
        status: 'PLATFORM_VOUCHER_CORE_ONLY',
        message: 'Orders using a Platform Voucher must be paid via Core Wallet and cannot settle through Direct SePay.',
        sepayTxId,
        matchedOrderIds: pendingOrders.map((o) => o.id),
      };
    }
  }
  const requiredAmount = pendingOrders.reduce((sum, o) => sum + (Number(o.price_core) || 0), 0);
  if (amount < requiredAmount) {
    await recordSellerTx({
      status: 'UNDERPAID',
      exceptionCode: 'UNDERPAID',
      parentOrderId,
      orderId: primaryOrder.id,
      buyerMemberId: buyerId,
      note: `Underpayment: received ${amount.toLocaleString('en-US')} VND / required ${requiredAmount.toLocaleString('en-US')} VND. Store owner review required.`,
    });
    return {
      success: true,
      status: 'UNDERPAID',
      message: `Transfer amount (${amount.toLocaleString('en-US')} VND) is below required total (${requiredAmount.toLocaleString('en-US')} VND). Exception logged for seller.`,
      sepayTxId,
      matchedOrderIds: pendingOrders.map((o) => o.id),
    };
  }

  // 7. Exact or overpaid within expiry window -> Atomic settlement (ZERO Platform Core minting!)
  const [mConfig, walletGate] = await Promise.all([
    getMarketplaceConfig(db),
    readPlatformWalletEnabledStrict(db),
  ]);
  const walletEnabled = walletGate.enabled === true;
  const feePct = getEffectiveDirectSepayFeePct(mConfig);
  const isOverpaid = amount > requiredAmount;
  const excessAmount = isOverpaid ? amount - requiredAmount : 0;

  let anyManualCode = false;
  let firstManualOrderId: string | undefined;
  const settlementStatements: D1PreparedStatement[] = [];
  const deliveredCodes: Array<{ orderId: string; orderCode: string; deliveredCode: string | null; productType: string }> = [];
  const remoteMcpTargets: Array<{
    orderId: string;
    orderCode?: string;
    sellerId: string;
    productId: string;
    bundleCampaignId: string | null;
    sku: string;
    leaseHours: number;
  }> = [];
  const directAffOrderSet = new Set<string>();
  const resolvedAffByOrderId = new Map<string, Awaited<ReturnType<typeof resolveDirectAffiliateOrderSettlement>>>();

  // Fail-closed: Verify all Affiliate orders have Core Wallet wholesale reserve before releasing codes (CRITICAL-05)
  for (const co of pendingOrders) {
    const affDirectPre = await resolveDirectAffiliateOrderSettlement(db, co, 'DIRECT_SEPAY', walletEnabled);
    resolvedAffByOrderId.set(String(co.id), affDirectPre);
    const isAffPre = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
    const reservedPre = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
    if (isAffPre && !affDirectPre.isDirectAffiliate && reservedPre <= 0) {
      await recordSellerTx({
        status: 'UNMATCHED',
        exceptionCode: 'AFFILIATE_WHOLESALE_NOT_RESERVED',
        parentOrderId,
        orderId: co.id,
        buyerMemberId: buyerId,
        note: `Fail-closed: Inter-shop order ${co.order_code || co.id} lacks reserved Core Wallet wholesale funds (affiliate_wholesale_reserved_core = 0); auto-delivery blocked.`,
      });
      return {
        success: true,
        status: 'AFFILIATE_WHOLESALE_NOT_RESERVED',
        message: `Inter-shop order ${co.order_code || co.id} lacks reserved Core Wallet wholesale funds; auto-delivery blocked.`,
        sepayTxId,
        matchedOrderIds: pendingOrders.map((o) => o.id),
      };
    }
  }

  // Affiliate orders carry 0% platform fee -> compute totalFeeCore strictly over non-affiliate orders
  const nonAffiliateOrderIndices: number[] = [];
  let nonAffiliateAmount = 0;
  for (let i = 0; i < pendingOrders.length; i++) {
    const co = pendingOrders[i];
    const affPre = resolvedAffByOrderId.get(String(co.id));
    const isAffZeroFee = Boolean(affPre?.isDirectAffiliate) || (Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id));
    if (!isAffZeroFee) {
      nonAffiliateOrderIndices.push(i);
      nonAffiliateAmount += Math.max(0, Number(co.price_core || 0));
    }
  }
  const totalFeeCore = feePct > 0 && nonAffiliateAmount > 0 ? Math.round((nonAffiliateAmount * feePct) / 100) : 0;
  const lastFeeableIdx = nonAffiliateOrderIndices.length > 0 ? nonAffiliateOrderIndices[nonAffiliateOrderIndices.length - 1] : -1;
  let remainingDirectFeeCore = totalFeeCore;

  for (let i = 0; i < pendingOrders.length; i++) {
    const co = pendingOrders[i];
    const affDirect = resolvedAffByOrderId.get(String(co.id))!;
    if (affDirect.isDirectAffiliate) {
      directAffOrderSet.add(String(co.id));
    }
    const isAffZeroFee = affDirect.isDirectAffiliate || (Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id));
    const isPhysical = String(co.product_type || '').toLowerCase() === 'physical';
    const orderFeeCore =
      isAffZeroFee || feePct <= 0 || remainingDirectFeeCore <= 0
        ? 0
        : i === lastFeeableIdx
          ? remainingDirectFeeCore
          : Math.min(remainingDirectFeeCore, Math.round((Number(co.price_core || 0) * feePct) / 100));
    remainingDirectFeeCore = Math.max(0, remainingDirectFeeCore - orderFeeCore);

    if (isPhysical) {
      const holdUntil = new Date(Date.now() + 168 * 3600 * 1000).toISOString();
      settlementStatements.push(
        db
          .prepare(`
            UPDATE seller_orders
            SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PROCESSING' END,
                payment_method = 'QR_SEPAY',
                payment_channel = 'DIRECT_SEPAY',
                sepay_transaction_id = ?,
                direct_fee_core = ?,
                hold_until = ?,
                updated_at = ?
            WHERE id = ?
          `)
          .bind(sepayTxId, orderFeeCore, holdUntil, nowIso, co.id),
        db
          .prepare(`
            SELECT CASE
              WHEN changes() = 1 AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PROCESSING')
              THEN 1
              ELSE json('{"bad_invariant')
            END
          `)
          .bind(co.id)
      );

      deliveredCodes.push({
        orderId: co.id,
        orderCode: co.order_code,
        deliveredCode: null,
        productType: 'physical',
      });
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

      let plainDeliveredCode = '';
      let keyMissingOrFailed = false;
      let isManualService = false;
      let isR2File = false;
      let isRemoteMcp = false;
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
            LEFT JOIN seller_product_digital_configs dc ON dc.product_id = COALESCE(sp.origin_product_id, sp.id)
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
          .catch(async () =>
            await db
              .prepare('SELECT fulfillment_mode, origin_product_id, warranty_hours, warranty_type FROM seller_products WHERE id = ? LIMIT 1')
              .bind(co.product_id)
              .first<{ fulfillment_mode?: string; origin_product_id?: string; warranty_hours?: number | null; warranty_type?: string | null }>()
              .catch(() => null)
          );
        const effMode = String((prodModeRow as any)?.orig_fulfillment_mode || prodModeRow?.fulfillment_mode || '').toUpperCase();
        const digMode = String((prodModeRow as any)?.digital_delivery_mode || '').toUpperCase();
        isManualService = effMode === 'MANUAL_SERVICE';
        isR2File = effMode === 'R2_FILE' || digMode === 'R2_FILE';
        isRemoteMcp = effMode === 'REMOTE_MCP' || digMode === 'REMOTE_MCP';
        remoteMcpSku = String((prodModeRow as any)?.sku || '').trim();
        if (String((prodModeRow as any)?.billing_mode || '').toUpperCase() === 'PREPAID_CYCLE') {
          remoteMcpLeaseHours = Math.max(0, Number((prodModeRow as any)?.billing_interval_hours || 0));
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
      if (!reservedCode && !isManualService && !isR2File && !isRemoteMcp && affDirect.isDirectAffiliate && originProductId) {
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

      if (isR2File) {
        const targetR2ProdId = originProductId || String(co.product_id || '');
        const latestRel = targetR2ProdId ? await getLatestActiveReleaseForProduct(db, targetR2ProdId) : null;
        const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 24);
        const holdUntil = new Date(Date.now() + Math.max(0, holdHours) * 3600 * 1000).toISOString();
        if (latestRel) {
          const grantPrepared = prepareIssueDigitalFileGrantStatement({
            db,
            orderId: String(co.id),
            productId: targetR2ProdId,
            sellerId: String(latestRel.seller_id || co.seller_id || sellerId),
            buyerMemberId: String(co.buyer_member_id || ''),
            releaseId: latestRel.id,
            nowIso,
          });
          const deliveredMarker = `R2_GRANT:${grantPrepared.grantId}`;
          settlementStatements.push(
            db
              .prepare(`
                UPDATE seller_orders
                SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' END,
                    delivered_code = ?,
                    sepay_transaction_id = ?,
                    payment_method = 'QR_SEPAY',
                    payment_channel = 'DIRECT_SEPAY',
                    direct_fee_core = ?,
                    pending_manual_code = 0,
                    hold_until = ?,
                    updated_at = ?
                WHERE id = ?
              `)
              .bind(deliveredMarker, sepayTxId, orderFeeCore, holdUntil, nowIso, co.id),
            db
              .prepare(`
                SELECT CASE
                  WHEN changes() = 1 AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PAID')
                  THEN 1
                  ELSE json('{"bad_invariant')
                END
              `)
              .bind(co.id),
            grantPrepared.statement
          );
          deliveredCodes.push({
            orderId: co.id,
            orderCode: co.order_code,
            deliveredCode: deliveredMarker,
            productType: 'digital',
          });
        } else {
          anyManualCode = true;
          firstManualOrderId ??= co.id;
          settlementStatements.push(
            db
              .prepare(`
                UPDATE seller_orders
                SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' END,
                    sepay_transaction_id = ?,
                    payment_method = 'QR_SEPAY',
                    payment_channel = 'DIRECT_SEPAY',
                    direct_fee_core = ?,
                    pending_manual_code = 1,
                    hold_until = ?,
                    updated_at = ?
                WHERE id = ?
              `)
              .bind(sepayTxId, orderFeeCore, holdUntil, nowIso, co.id),
            db
              .prepare(`
                SELECT CASE
                  WHEN changes() = 1 AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PAID')
                  THEN 1
                  ELSE json('{"bad_invariant')
                END
              `)
              .bind(co.id)
          );
        }
      } else if (isRemoteMcp) {
        const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 24);
        const holdUntil = new Date(Date.now() + Math.max(0, holdHours) * 3600 * 1000).toISOString();
        remoteMcpTargets.push({
          orderId: String(co.id),
          orderCode: String(co.order_code || ''),
          sellerId: String(co.seller_id || sellerId),
          productId: String(co.product_id || '0'),
          bundleCampaignId: co.bundle_campaign_id ? String(co.bundle_campaign_id) : null,
          sku: remoteMcpSku,
          leaseHours: remoteMcpLeaseHours,
        });
        settlementStatements.push(
          db
            .prepare(`
              UPDATE seller_orders
              SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' END,
                  sepay_transaction_id = ?,
                  payment_method = 'QR_SEPAY',
                  payment_channel = 'DIRECT_SEPAY',
                  direct_fee_core = ?,
                  pending_manual_code = 1,
                  hold_until = ?,
                  updated_at = ?
              WHERE id = ?
            `)
            .bind(sepayTxId, orderFeeCore, holdUntil, nowIso, co.id),
          db
            .prepare(`
              SELECT CASE
                WHEN changes() = 1 AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PAID')
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `)
            .bind(co.id)
        );
      } else if (isManualService) {
        const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 48);
        const holdUntil = new Date(Date.now() + Math.max(0, holdHours) * 3600 * 1000).toISOString();
        settlementStatements.push(
          db
            .prepare(`
              UPDATE seller_orders
              SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' END,
                  delivered_code = NULL,
                  sepay_transaction_id = ?,
                  payment_method = 'QR_SEPAY',
                  payment_channel = 'DIRECT_SEPAY',
                  direct_fee_core = ?,
                  pending_manual_code = 0,
                  hold_until = ?,
                  updated_at = ?
              WHERE id = ?
            `)
            .bind(sepayTxId, orderFeeCore, holdUntil, nowIso, co.id),
          db
            .prepare(`
              SELECT CASE
                WHEN changes() = 1 AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PAID')
                THEN 1
                ELSE json('{"bad_invariant')
              END
            `)
            .bind(co.id)
        );
        deliveredCodes.push({
          orderId: co.id,
          orderCode: co.order_code,
          deliveredCode: null,
          productType: 'digital',
        });
      } else {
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
          anyManualCode = true;
          firstManualOrderId ??= co.id;
          settlementStatements.push(
            db
              .prepare(`
                UPDATE seller_orders
                SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' END,
                    sepay_transaction_id = ?,
                    payment_method = 'QR_SEPAY',
                    payment_channel = 'DIRECT_SEPAY',
                    direct_fee_core = ?,
                    pending_manual_code = 1,
                    updated_at = ?
                WHERE id = ?
              `)
              .bind(sepayTxId, orderFeeCore, nowIso, co.id),
            db
              .prepare(`
                SELECT CASE
                  WHEN changes() = 1 AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PAID')
                  THEN 1
                  ELSE json('{"bad_invariant')
                END
              `)
              .bind(co.id)
          );
        } else {
          const holdHours = readWarrantyHoursFromOrderSnapshot(orderWithWarranty, 48);
          const holdUntil = new Date(Date.now() + Math.max(0, holdHours) * 3600 * 1000).toISOString();
          settlementStatements.push(
            db
              .prepare(`
                UPDATE seller_orders
                 SET status = CASE WHEN status = 'PENDING_PAYMENT' THEN 'PAID' END,
                    code_id = ?,
                    delivered_code = ?,
                    sepay_transaction_id = ?,
                    payment_method = 'QR_SEPAY',
                    payment_channel = 'DIRECT_SEPAY',
                    direct_fee_core = ?,
                    hold_until = ?,
                    updated_at = ?
                 WHERE id = ?
              `)
              .bind(
                reservedCode?.id || co.code_id,
                plainDeliveredCode,
                sepayTxId,
                orderFeeCore,
                holdUntil,
                nowIso,
                co.id
              ),
            db
              .prepare(`
                SELECT CASE
                  WHEN changes() = 1 AND EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PAID')
                  THEN 1
                  ELSE json('{"bad_invariant')
                END
              `)
              .bind(co.id)
          );
          if (reservedCode?.id) {
            const isInStockOrigin = reservedCode.status === 'IN_STOCK';
            settlementStatements.push(
              db
                .prepare(`
                  SELECT CASE
                    WHEN EXISTS (
                      SELECT 1 FROM seller_codes
                      WHERE id = ? AND ${isInStockOrigin ? "status = 'IN_STOCK' AND deleted_at IS NULL" : "status = 'RESERVED' AND (order_id IS NULL OR order_id = ?)"}
                    )
                    THEN 1
                    ELSE json('{"bad_invariant')
                  END
                `)
                .bind(...(isInStockOrigin ? [reservedCode.id] : [reservedCode.id, co.id])),
              db
                .prepare(`
                  UPDATE seller_codes
                  SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
                  WHERE ${isInStockOrigin ? "status = 'IN_STOCK' AND deleted_at IS NULL" : "status = 'RESERVED' AND (order_id IS NULL OR order_id = ?)"} AND id = ?
                `)
                .bind(...(isInStockOrigin ? [co.id, nowIso, nowIso, reservedCode.id] : [co.id, nowIso, nowIso, co.id, reservedCode.id]))
            );
          }
          deliveredCodes.push({
            orderId: co.id,
            orderCode: co.order_code,
            deliveredCode: plainDeliveredCode,
            productType: 'digital',
          });
        }
      }
    }

    // 8a. Affiliate direct settlement OR Core wholesale HOLD inside the SAME atomic settlement batch
    const isAff = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
    const reservedWholesale = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
    if (affDirect.isDirectAffiliate) {
      settlementStatements.push(...affDirect.settlementStatements);
    } else if (isAff && reservedWholesale > 0 && co.supplier_seller_id) {
      const supplierId = String(co.supplier_seller_id);
      const holdLedgerId = `ledg_hold_sp_${co.id}`;
      const holdReason = `Wholesale payout for Inter-Shop order ${co.order_code} (deducted from reseller Core Wallet ${sellerId}, 0% platform fee)`;
      settlementStatements.push(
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
          .bind(holdLedgerId, co.id, 'HOLD', reservedWholesale, 'direct_sepay_affiliate', holdReason, nowIso, supplierId, co.id, supplierId)
      );
    }

  }

  settlementStatements.push(db.prepare(`
    UPDATE seller_sepay_configs
    SET fee_debt_core = fee_debt_core + ?,
        total_direct_orders = total_direct_orders + ?,
        total_direct_volume_vnd = total_direct_volume_vnd + ?,
        last_webhook_at = ?, updated_at = ?
    WHERE seller_id = ?
  `).bind(totalFeeCore, pendingOrders.length, requiredAmount, nowIso, nowIso, sellerId));

  if (parentOrderId) {
    settlementStatements.push(db.prepare(`
      UPDATE seller_parent_orders
      SET status = CASE WHEN EXISTS (
        SELECT 1 FROM seller_orders
        WHERE parent_order_id = seller_parent_orders.id AND deleted_at IS NULL
          AND status NOT IN ('PAID', 'COMPLETED', 'DELIVERED', 'PROCESSING')
      ) THEN 'PARTIALLY_PAID' ELSE 'PAID' END, updated_at = ?
      WHERE id = ? AND UPPER(COALESCE(status, '')) <> 'PAYING_CORE'
    `).bind(nowIso, parentOrderId));
  }

  const finalNote = anyManualCode
    ? `Received ${amount.toLocaleString('en-US')} VND — pending manual code delivery.`
    : isOverpaid
      ? `Settled (+${excessAmount.toLocaleString('en-US')} VND excess over ${requiredAmount.toLocaleString('en-US')} VND). Seller may handle excess refund if needed.`
      : `Received full ${amount.toLocaleString('en-US')} VND via store Direct SePay (${pendingOrders.length} order(s), platform fee: ${totalFeeCore} Core).`;

  // The NOT NULL status constraints and parent entry guard abort the whole batch if another writer won
  // the transfer, locked PAYING_CORE, or mutated an order after the initial read.
  const parentAtomicGuardStmts: D1PreparedStatement[] = parentOrderId
    ? [
        db
          .prepare(`
            SELECT CASE WHEN NOT EXISTS (
              SELECT 1 FROM seller_parent_orders
              WHERE id = ?
                AND (
                  UPPER(COALESCE(status, '')) = 'PAYING_CORE'
                  OR TRIM(COALESCE(platform_voucher_code, '')) <> ''
                  OR COALESCE(platform_discount_core, 0) > 0
                )
            ) THEN 1 ELSE json('{"bad_invariant') END
          `)
          .bind(parentOrderId),
      ]
    : [];
  try {
    await db.batch([
      ...parentAtomicGuardStmts,
      prepareSellerTx({
        status: anyManualCode ? 'PENDING_MANUAL_CODE' : 'SUCCESS',
        exceptionCode: anyManualCode ? 'PAID_WAITING_MANUAL_CODE' : isOverpaid ? 'OVERPAID' : null,
        parentOrderId,
        orderId: firstManualOrderId || primaryOrder.id,
        buyerMemberId: buyerId,
        feeChargedCore: totalFeeCore,
        note: finalNote,
      }, true),
      ...settlementStatements,
    ]);
    for (const po of pendingOrders) {
      await creditOrderSponsoredAttribution({ db, orderId: String(po.id) }).catch((err) =>
        logSponsoredRoasSyncError(db, { operation: 'credit', source: 'seller_sepay_service', orderId: String(po.id), parentOrderId }, err)
      );
    }
    await completeBountyForPaidOrders(
      db,
      pendingOrders.map((po) => String(po.id)),
      nowIso
    ).catch(() => {});
    for (const target of remoteMcpTargets) {
      try {
        const expiresAtUnix =
          target.leaseHours > 0 ? Math.floor(Date.now() / 1000) + target.leaseHours * 3600 : null;
        const remoteItemId = target.bundleCampaignId ? `bundle:${target.productId}` : target.productId;
        const provRes = await provisionSellerRemoteMcpItem({
          db,
          env: env as any,
          sellerId: target.sellerId,
          orderId: target.orderId,
          itemId: remoteItemId,
          sku: target.sku,
          quantity: 1,
          expiresAtUnix,
        });
        if (provRes.ok) {
          const deliveredText = provRes.deliverables.map((d) => d.code_or_token).join('\n');
          await persistRemoteMcpDeliveredCodeWithRetry(db, {
            orderId: String(target.orderId),
            sellerId: String(target.sellerId),
            deliveredText,
            source: 'seller_sepay_service',
          });
          deliveredCodes.push({
            orderId: target.orderId,
            orderCode: target.orderCode || target.orderId,
            deliveredCode: deliveredText,
            productType: 'digital',
          });
        }
      } catch (mcpErr) {
        console.error(`[seller_sepay_service] Remote MCP provision failed for order ${target.orderId}:`, (mcpErr as any)?.message || mcpErr);
      }
    }
  } catch (error: any) {
    const settled = await findExistingTx();
    if (settled && terminalStatuses.includes(settled.status)) return duplicateResult();
    const errMsg = String(error?.message || error || '');
    if (/malformed JSON|NOT NULL constraint failed/i.test(errMsg)) {
      await recordSellerTx({
        status: 'DUPLICATE_PAYMENT',
        exceptionCode: 'REFUND_REQUIRED',
        parentOrderId,
        orderId: primaryOrder.id,
        buyerMemberId: buyerId,
        note: `Duplicate transfer (+${amount.toLocaleString('en-US')} VND) received after order was settled via another channel. Seller should review refund.`,
      }).catch(() => {});
      return {
        success: true,
        status: 'DUPLICATE_PAYMENT',
        message: 'Order was already settled. Duplicate transfer recorded for refund review.',
        sepayTxId,
        matchedOrderIds: pendingOrders.map((o) => o.id),
      };
    }
    throw error;
  }

  for (const co of pendingOrders) {
    // Auto-enroll daily/cycle subscription if product uses PREPAID_CYCLE / POSTPAID_DAILY
    try {
      const { enrollPaidOrderIntoDailyBillingIfApplicable } = await import('./billing_service');
      await enrollPaidOrderIntoDailyBillingIfApplicable(db, co, sepayTxId);
    } catch (billingErr) {
      await logDailyBillingEnrollmentFailure(db, {
        orderId: String(co.id),
        sellerId: co.seller_id || sellerId,
        gatewayTransId: sepayTxId,
        source: 'seller_sepay_service',
        error: billingErr,
      });
    }

    // 8b. Dispatch Affiliate supplier webhook (ledger HOLD or 2-way direct settlement already committed inside batch!)
    const isAff = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
    const reservedWholesale = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
    if (isAff && co.supplier_seller_id && (reservedWholesale > 0 || directAffOrderSet.has(String(co.id)))) {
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
          payment_channel: 'DIRECT_SEPAY',
        },
      }).catch(() => {});
    }
  }

  // 9. Post-settlement Seller Telegram & Discord Bot delivery & owner alert hooks (idempotent, non-blocking)
  try {
    const { notifySellerTelegramBotOrderSettled } = await import('./seller_telegram_bot_service');
    await notifySellerTelegramBotOrderSettled(db, env as any, {
      sellerId,
      orders: pendingOrders,
      deliveredCodes,
      paymentChannel: 'DIRECT_SEPAY',
    });
  } catch {}
  try {
    const { notifySellerDiscordBotOrderSettled } = await import('./seller_discord_bot_service');
    await notifySellerDiscordBotOrderSettled(db, env as any, {
      sellerId,
      orders: pendingOrders,
      deliveredCodes,
      paymentChannel: 'DIRECT_SEPAY',
    });
  } catch {}
  try {
    const { enqueueSellerOrderPaidAndLowStockWebhooks } = await import('./seller_event_webhook_service');
    enqueueSellerOrderPaidAndLowStockWebhooks({
      db,
      env: env as any,
      ctx: input.ctx,
      sellerId,
      orders: pendingOrders,
      paymentChannel: 'DIRECT_SEPAY',
    });
  } catch {}

  const settledProductIds = Array.from(
    new Set(pendingOrders.map((o) => String(o.product_id || '').trim()).filter(Boolean))
  );
  const stockDepleted = await checkAnyProductStockDepleted(db, settledProductIds);
  if (!input.skipEpochBump && input.source !== 'api_poll') {
    await bumpCatalogEpochCoalesced(db, 'direct_sepay_webhook', {
      cooldownMs: ORDER_EPOCH_COALESCE_WINDOW_MS,
      forceImmediate: stockDepleted,
      ctx: input.ctx,
    }).catch(() => {});
  }

  return {
    success: true,
    status: anyManualCode ? 'PENDING_MANUAL_CODE' : 'COMPLETED',
    message: finalNote,
    sepayTxId,
    matchedOrderIds: pendingOrders.map((o) => o.id),
    deliveredCodes,
    feeChargedCore: totalFeeCore,
    settledProductIds,
    stockDepleted,
  };
}
