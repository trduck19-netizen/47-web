import { getRealEventsHub, saveRealEventsHub } from '../../services/realEventsHub';
import {
  ensureSchemaUpgrades,
  completeQrOrderD1,
  logAdminAudit,
  recordSepayExceptionD1,
  checkAndExpireOrdersD1,
} from '../../services/d1_service';
import {
  readPlatformWalletEnabledStrict,
} from '../../services/marketplace_service';
import {
  timingSafeEqualStr,
  readJsonBodyWithLimit,
  recordRateLimitedAuthFailure,
} from '../../services/security_utils';
import { isDummySepayApiKey } from '../admin/sepay/config';
import {
  ORDER_EPOCH_COALESCE_WINDOW_MS,
  bumpCatalogEpochCoalesced,
} from '../../services/cache_service';
import { secureRandomFloat } from '../../services/secure_random';

interface Env {
  DB: D1Database;
  SEPAY_WEBHOOK_SECRET?: string;
  SEPAY_API_KEY?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const MAX_SEPAY_WEBHOOK_BODY_BYTES = 65536;

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, Apikey, apikey, x-api-key, x-sepay-key, x-sepay-api-key, x-webhook-secret',
};

function sanitizeConfiguredSepayKey(raw: unknown): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean || clean.includes('••••') || isDummySepayApiKey(clean)) return '';
  return clean;
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;
  const isDbReady = Boolean(env.DB);

  let hasConfiguredApiKey = false;
  try {
    if (sanitizeConfiguredSepayKey(env.SEPAY_WEBHOOK_SECRET) || sanitizeConfiguredSepayKey(env.SEPAY_API_KEY)) {
      hasConfiguredApiKey = true;
    } else if (env.DB) {
      const priv = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_private_v1' LIMIT 1").first<any>();
      if (priv?.value && sanitizeConfiguredSepayKey(JSON.parse(priv.value)?.apiKey)) {
        hasConfiguredApiKey = true;
      } else {
        const standard = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4' LIMIT 1").first<any>();
        if (standard?.value && sanitizeConfiguredSepayKey(JSON.parse(standard.value)?.apiKey)) {
          hasConfiguredApiKey = true;
        }
      }
    }
  } catch {}

  return new Response(
    JSON.stringify({
      success: true,
      status: 'ONLINE',
      endpoint: 'SePay Webhook Receiver (Cloudflare D1 Production-Ready)',
      service: 'Universal Mall & Admin Portal',
      currencyRule: '1 VND = 1 VND (Direct VND on Universal Mall)',
      database: 'Cloudflare D1 (Edge SQLite)',
      idempotency: 'UNIQUE constraint (sepay_transactions.transaction_id)',
      dbReady: isDbReady,
      hasConfiguredApiKey,
      timestamp: new Date().toISOString(),
    }),
    { headers: CORS_HEADERS }
  );
};

async function broadcastRealDepositToHub(env: Env, member: any, amount: number, creditedCore: number): Promise<void> {
  try {
    const hub = await getRealEventsHub(env);
    const rawMemberName = member?.display_name || member?.username || member?.displayName || 'Member';
    const maskedName = rawMemberName.length > 3
      ? `${rawMemberName.slice(0, 2)}***${rawMemberName.slice(-1)}`
      : `${rawMemberName.slice(0, 1)}**`;
    hub.events.unshift({
      id: `dep_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
      type: 'DEPOSIT_WALLET',
      title: 'Wallet top-up successful',
      message: `${maskedName} topped up ${amount.toLocaleString('en-US')} VND (+${creditedCore} Core)`,
      timeAgo: 'just now',
      userName: maskedName,
      depositAmount: amount,
      isRealUser: true,
      timestamp: Date.now(),
      scheduledFireTime: Date.now(),
    });
    await saveRealEventsHub(env, hub);
  } catch (e) {
    console.warn('[SePay] Hub broadcast error:', e);
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { env, request } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, error: 'Cloudflare D1 Database (env.DB) is not enabled.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // 1. Load dedicated SePay Webhook auth configuration BEFORE reading body or writing to D1
    // Never use ADMIN_SYNC_SECRET as a fallback key for public webhooks.
    let configuredApiKey =
      sanitizeConfiguredSepayKey(env.SEPAY_WEBHOOK_SECRET) ||
      sanitizeConfiguredSepayKey(env.SEPAY_API_KEY);
    let configuredPrefix = 'UM';
    let autoCreditRatio = 1;
    let configuredAccountNumber = '';
    try {
      const [sepaySetting, privSetting] = await Promise.all([
        env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4' LIMIT 1").first<any>(),
        env.DB.prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_private_v1' LIMIT 1").first<any>(),
      ]);

      if (privSetting?.value) {
        const parsedPriv = typeof privSetting.value === 'string' ? JSON.parse(privSetting.value) : privSetting.value;
        if (!configuredApiKey) {
          configuredApiKey = sanitizeConfiguredSepayKey(parsedPriv?.apiKey);
        }
        if (!configuredAccountNumber && typeof parsedPriv?.accountNumber === 'string') {
          configuredAccountNumber = parsedPriv.accountNumber.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
        }
      }

      if (sepaySetting?.value) {
        const parsed = typeof sepaySetting.value === 'string' ? JSON.parse(sepaySetting.value) : sepaySetting.value;
        if (!configuredApiKey) {
          configuredApiKey = sanitizeConfiguredSepayKey(parsed?.apiKey);
        }
        if (!configuredAccountNumber && typeof parsed?.accountNumber === 'string') {
          configuredAccountNumber = parsed.accountNumber.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
        }
        if (parsed?.paymentPrefix && typeof parsed.paymentPrefix === 'string') {
          configuredPrefix = parsed.paymentPrefix.trim().toUpperCase() || 'UM';
        }
        if (parsed?.autoCreditCoreRatio && Number(parsed.autoCreditCoreRatio) > 0) {
          autoCreditRatio = Number(parsed.autoCreditCoreRatio);
        }
      }
    } catch (cfgErr: any) {
      if (!/no such table/i.test(String(cfgErr?.message || ''))) {
        console.error('[SePay Webhook] Fail-closed: D1 config read failed:', cfgErr?.message || String(cfgErr));
        return new Response(
          JSON.stringify({
            success: false,
            code: 'SEPAY_CONFIG_READ_FAILED',
            error: 'Unable to read SePay configuration from D1. Please try again.',
          }),
          { status: 503, headers: CORS_HEADERS }
        );
      }
    }

    // Fail-closed: if SePay secret key is unconfigured -> reject with 503 before reading body / writing D1
    if (!configuredApiKey) {
      const { count, shouldLog } = recordRateLimitedAuthFailure('sepay_webhook_unconfigured');
      if (shouldLog) {
        console.warn('[SePay Webhook] Rejected request: webhook secret not configured', {
          code: 'SEPAY_WEBHOOK_NOT_CONFIGURED',
          windowCount: count,
        });
      }
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SEPAY_WEBHOOK_NOT_CONFIGURED',
          error: 'SePay Webhook authentication key is not configured on the server.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    // 2. Verify standard SePay header BEFORE reading JSON body using constant-time comparison only
    const incomingApiKey = (
      request.headers.get('Authorization') ||
      request.headers.get('apikey') ||
      request.headers.get('x-api-key') ||
      request.headers.get('Apikey') ||
      request.headers.get('X-Api-Key') ||
      request.headers.get('x-sepay-key') ||
      request.headers.get('x-sepay-api-key') ||
      request.headers.get('x-webhook-secret') ||
      ''
    ).trim().replace(/^Bearer\s+/i, '').replace(/^Apikey\s+/i, '').trim();

    const isAuthorized = Boolean(incomingApiKey && timingSafeEqualStr(incomingApiKey, configuredApiKey));

    if (!isAuthorized) {
      const { count, shouldLog } = recordRateLimitedAuthFailure('sepay_webhook_unauthorized');
      if (shouldLog) {
        console.warn('[SePay Webhook] Rejected unauthorized webhook request', {
          code: 'SEPAY_WEBHOOK_UNAUTHORIZED',
          windowCount: count,
        });
      }
      // Block all D1 writes (sepay_transactions, orders, wallet_transactions, system_settings)
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SEPAY_WEBHOOK_UNAUTHORIZED',
          error: 'Unauthorized: SePay Webhook requires a valid API Key. Access denied.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    // 3. Read byte-bounded body and validate schema only after auth succeeds
    const bodyRes = await readJsonBodyWithLimit<any>(request, MAX_SEPAY_WEBHOOK_BODY_BYTES);
    if (!bodyRes.ok) {
      return new Response(
        JSON.stringify({
          success: false,
          code: bodyRes.code,
          error: bodyRes.error,
        }),
        { status: bodyRes.status, headers: CORS_HEADERS }
      );
    }
    const payload: any = bodyRes.data && typeof bodyRes.data === 'object' ? bodyRes.data : {};

    await ensureSchemaUpgrades(env.DB);

    // 4. Parse standard SePay Webhook fields
    const transactionId = String(
      payload.id || payload.transactionId || payload.transaction_id || payload.referenceCode || payload.code || ''
    ).trim();
    const amount = Math.round(Number(payload.transferAmount || payload.transfer_amount || payload.amount || payload.amount_in || 0));
    const content = String(payload.content || payload.transaction_content || payload.description || payload.memo || '').trim();
    const gateway = String(payload.gateway || payload.bank_brand_name || payload.bank || 'Bank-Auto').trim();
    const accountNumber = String(payload.accountNumber || payload.account_number || payload.subAccount || payload.sub_account || '').trim();
    const transferType = String(payload.transferType || payload.transfer_type || 'in').toLowerCase();

    // 3. Accept incoming transfers only (transferType == 'in') with amount > 0
    if (transferType !== 'in' || amount <= 0) {
      return new Response(
        JSON.stringify({ success: true, message: 'Ignored outgoing transaction or zero amount.' }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (!transactionId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing transaction identifier (transaction_id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 3b. Match receiving account number against wcg_admin_sepay_v4.accountNumber if configured (HIGH-04)
    if (configuredAccountNumber) {
      const incomingAccNorm = accountNumber.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
      if (!incomingAccNorm || incomingAccNorm !== configuredAccountNumber) {
        await recordSepayExceptionD1(env.DB, {
          transactionId,
          gateway,
          accountNumber,
          amount,
          content,
          status: 'FAILED',
          note: `ACCOUNT_MISMATCH: Receiving account "${accountNumber}" does not match configured platform account (${configuredAccountNumber}). Balance not credited.`,
          action: 'SEPAY_EXCEPTION',
        });
        return new Response(
          JSON.stringify({
            success: true,
            status: 'ACCOUNT_MISMATCH',
            message: 'Receiving bank account in webhook does not match platform configuration. Exception recorded.',
            transactionId,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 4. Check idempotency before processing (if transaction_id already exists)
    const existingTx = await env.DB.prepare(`
      SELECT id, status, member_id FROM sepay_transactions WHERE transaction_id = ? LIMIT 1
    `).bind(transactionId).first<any>();

    if (existingTx && (existingTx.status === 'SUCCESS' || existingTx.status === 'IGNORED_WALLET_DISABLED')) {
      return new Response(
        JSON.stringify({
          success: true,
          status: existingTx.status === 'IGNORED_WALLET_DISABLED' ? 'IGNORED_WALLET_DISABLED' : 'DUPLICATE_IDEMPOTENT',
          ignored: existingTx.status === 'IGNORED_WALLET_DISABLED',
          code: existingTx.status === 'IGNORED_WALLET_DISABLED' ? 'IGNORED_WALLET_DISABLED' : undefined,
          message: `Transaction ${transactionId} was already processed. Skipping duplicate credit for idempotency.`,
          transactionId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 4a. Fail-Closed Platform Wallet Kill-Switch:
    // When Platform Wallet is OFF, NEVER credit balance / create escrow / settle Platform QR; record audit trail for manual refund reconciliation.
    const walletGate = await readPlatformWalletEnabledStrict(env.DB);
    if (!walletGate.enabled) {
      const ignoredNote = `Platform wallet disabled (${walletGate.status}) — recorded without balance/escrow credit`;
      if (existingTx) {
        await env.DB.prepare(`
          UPDATE sepay_transactions
          SET status = 'IGNORED_WALLET_DISABLED',
              gateway = ?,
              account_number = ?,
              amount_in = ?,
              transaction_content = ?,
              note = ?
          WHERE transaction_id = ?
        `).bind(gateway, accountNumber, amount, content, ignoredNote, transactionId).run();
      } else {
        await env.DB.prepare(`
          INSERT INTO sepay_transactions (
            transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, order_id, note, created_at
          ) VALUES (?, ?, ?, ?, ?, NULL, 'IGNORED_WALLET_DISABLED', NULL, ?, datetime('now'))
        `).bind(transactionId, gateway, accountNumber, amount, content, ignoredNote).run();
      }

      await logAdminAudit(env.DB, {
        actorName: 'SEPAY_WEBHOOK',
        action: 'SEPAY_WEBHOOK_IGNORED_WALLET_DISABLED',
        targetId: transactionId,
        severity: 'WARN',
        details: {
          transaction_id: transactionId,
          gateway,
          account_number: accountNumber,
          amount_in: amount,
          transaction_content: content,
          wallet_gate_status: walletGate.status,
        },
      });

      return new Response(
        JSON.stringify({
          success: true,
          ignored: true,
          code: 'IGNORED_WALLET_DISABLED',
          status: 'IGNORED_WALLET_DISABLED',
          transactionId,
          message: 'Platform Wallet is currently disabled. Transaction safely logged for manual refund reconciliation.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const cleanContent = content.replace(/\u00a0/g, ' ').trim();

    // 4b. Check whether transaction is a Direct QR Order payment
    // Pattern: UM ORD-QR-... or ORD-QR-... or UNIMALL ORD-... or WCG ORD-... or CGM-...
    const orderIdMatch = cleanContent.match(/\b(ORD(?:-QR)?-[A-Za-z0-9_-]+)\b/i) ||
      cleanContent.match(/\b(CGM-[A-Za-z0-9_-]+)\b/i) ||
      cleanContent.match(/(?:UM|UNIMALL|WCG|COD)\s*[:\-\s]?\s*(ORD[A-Za-z0-9_-]+)/i) ||
      cleanContent.match(/(?:UM|UNIMALL|WCG|COD)\s*[:\-\s]?\s*(CGM-[A-Za-z0-9_-]+)/i);

    if (orderIdMatch) {
      const orderId = orderIdMatch[1].trim();
      const matchedOrder = await env.DB.prepare(
        "SELECT * FROM orders WHERE id = ? COLLATE NOCASE LIMIT 1"
      ).bind(orderId).first<any>();

      if (matchedOrder) {
        // CASE 1: Order was already completed previously (duplicate / second transfer)
        // Rule: one payment delivers once. Do not deliver again; record FAILED/DUPLICATE_PAYMENT for manual admin review.
        if (matchedOrder.status === 'COMPLETED' || matchedOrder.payment_status === 'PAID') {
          await recordSepayExceptionD1(env.DB, {
            transactionId,
            gateway,
            accountNumber,
            amount,
            content,
            orderId: matchedOrder.id,
            memberId: matchedOrder.member_id,
            status: 'FAILED',
            note: `DUPLICATE_PAYMENT: Order ${matchedOrder.id} was already completed; customer transferred a second time (+${amount.toLocaleString('en-US')} VND). No additional codes delivered. Awaiting admin review.`,
            action: 'SEPAY_DUPLICATE_PAYMENT',
          });

          return new Response(
            JSON.stringify({
              success: true,
              status: 'DUPLICATE_PAYMENT',
              message: `Order ${matchedOrder.id} was already completed. No additional codes delivered. Logged duplicate transfer for manual admin review.`,
              transactionId,
              orderId: matchedOrder.id,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }

        // CASE 2: Order expired (> 15 minutes) or was cancelled
        // Rule: do not deliver codes (stock already returned or sold); record EXPIRED_PAYMENT for manual admin review.
        const isOrderExpired = matchedOrder.status === 'CANCELLED' ||
          matchedOrder.payment_status === 'EXPIRED' ||
          (matchedOrder.expires_at && new Date(matchedOrder.expires_at).getTime() <= Date.now());

        if (isOrderExpired) {
          await checkAndExpireOrdersD1(env.DB, matchedOrder.id);
          await recordSepayExceptionD1(env.DB, {
            transactionId,
            gateway,
            accountNumber,
            amount,
            content,
            orderId: matchedOrder.id,
            memberId: matchedOrder.member_id,
            status: 'FAILED',
            note: `EXPIRED_PAYMENT: Customer transferred (+${amount.toLocaleString('en-US')} VND) after order ${matchedOrder.id} expired past 15 minutes (stock returned). No codes delivered. Awaiting admin review.`,
            action: 'SEPAY_EXPIRED_PAYMENT',
          });

          return new Response(
            JSON.stringify({
              success: true,
              status: 'EXPIRED_PAYMENT',
              message: `Order ${matchedOrder.id} expired (over 15 minutes). No codes delivered. Payment recorded for manual admin review.`,
              transactionId,
              orderId: matchedOrder.id,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }

        // CASE 3: Underpaid transfer
        // Rule: do not settle order or deliver codes; record UNDERPAID for manual admin review.
        const requiredAmount = Number(matchedOrder.total_amount || 0);
        if (amount < requiredAmount) {
          await recordSepayExceptionD1(env.DB, {
            transactionId,
            gateway,
            accountNumber,
            amount,
            content,
            orderId: matchedOrder.id,
            memberId: matchedOrder.member_id,
            status: 'FAILED',
            note: `UNDERPAID: Insufficient transfer for order ${matchedOrder.id} (received ${amount.toLocaleString('en-US')} VND, required ${requiredAmount.toLocaleString('en-US')} VND). No codes delivered. Awaiting admin review.`,
            action: 'SEPAY_UNDERPAID',
          });

          return new Response(
            JSON.stringify({
              success: true,
              status: 'UNDERPAID',
              message: `Transferred amount (${amount.toLocaleString('en-US')} VND) is less than required (${requiredAmount.toLocaleString('en-US')} VND). Recorded for manual admin review.`,
              transactionId,
              orderId: matchedOrder.id,
              received: amount,
              required: requiredAmount,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }

        // CASE 4: Exact amount received within window
        // Rule: settle order, deliver codes immediately to customer vault, Core wallet balance unchanged.
        const completeResult = await completeQrOrderD1(env.DB, {
          orderId: matchedOrder.id,
          sepayTxId: transactionId,
          amount,
          gateway,
          accountNumber,
          content,
        });

        if (completeResult.success) {
          const buyer = await env.DB.prepare("SELECT * FROM members WHERE id = ?").bind(matchedOrder.member_id).first<any>();
          if (buyer) {
            await broadcastRealDepositToHub(env, buyer, amount, amount);
          }

          const nextAvailCode = matchedOrder.product_id
            ? await env.DB
                .prepare("SELECT 1 as ok FROM inventory_codes WHERE product_id = ? AND status = 'AVAILABLE' LIMIT 1")
                .bind(matchedOrder.product_id)
                .first<any>()
                .catch(() => ({ ok: 1 }))
            : { ok: 1 };
          await bumpCatalogEpochCoalesced(env.DB, 'sepay_platform_qr_order', {
            cooldownMs: ORDER_EPOCH_COALESCE_WINDOW_MS,
            forceImmediate: !nextAvailCode,
            ctx: context,
          }).catch(() => {});

          return new Response(
            JSON.stringify({
              success: true,
              status: 'COMPLETED',
              message: `QR order paid successfully! Delivered ${completeResult.deliveredCodes?.length || 1} code(s) to customer.`,
              transactionId,
              orderId: matchedOrder.id,
              deliveredCodes: completeResult.deliveredCodes,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        } else {
          return new Response(
            JSON.stringify({
              success: false,
              status: completeResult.reason || 'FAILED',
              message: `Unable to complete QR order: ${completeResult.reason}`,
              transactionId,
              orderId: matchedOrder.id,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      }
    }

    // 4c. LEGACY BRANCH CLOSED: never settle seller_orders through Platform Webhook (HIGH-04)
    // All store orders must be paid via Core Wallet (pay-core) or the store's dedicated SePay Webhook.
    if (orderIdMatch) {
      const orderCandidate = orderIdMatch[1].trim();
      const matchedSellerOrder = await env.DB.prepare(
        "SELECT id, order_code, buyer_member_id FROM seller_orders WHERE (id = ? OR order_code = ?) COLLATE NOCASE LIMIT 1"
      ).bind(orderCandidate, orderCandidate).first<any>();

      if (matchedSellerOrder) {
        const orderCode = matchedSellerOrder.order_code || matchedSellerOrder.id;
        await recordSepayExceptionD1(env.DB, {
          transactionId,
          gateway,
          accountNumber,
          amount,
          content,
          orderId: matchedSellerOrder.id,
          memberId: matchedSellerOrder.buyer_member_id || null,
          status: 'FAILED',
          note: `LEGACY_SELLER_ORDER_CLOSED: Transfer sent to platform account referencing store order ${orderCode} (+${amount.toLocaleString('en-US')} VND). Legacy settlement path is closed; awaiting manual admin reconciliation.`,
          action: 'SEPAY_EXCEPTION',
        });
        return new Response(
          JSON.stringify({
            success: true,
            status: 'LEGACY_SELLER_ORDER_CLOSED',
            message: `Settling store order ${orderCode} via Platform Webhook is closed; transaction recorded for manual reconciliation.`,
            transactionId,
            orderId: matchedSellerOrder.id,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 5. Extract member account from transfer content (standard Core wallet top-up flow)
    // Standard format: WCG <member_id>
    const escapedPrefix = configuredPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRegex = new RegExp(`(?:^|\\s|[^A-Za-z0-9])${escapedPrefix}\\s+([A-Za-z0-9_\\-\\.\\@]+)`, 'i');
    const fallbackPrefixRegex = new RegExp(`(?:^|\\s|[^A-Za-z0-9])${escapedPrefix}\\s*([A-Za-z0-9_\\-\\.\\@]+)`, 'i');
    const prefixMatch = cleanContent.match(prefixRegex) || cleanContent.match(fallbackPrefixRegex);
    let rawTarget = prefixMatch ? prefixMatch[1].trim() : '';

    // Fallback 1: user wrote member ID usr... directly without the WCG prefix
    if (!rawTarget) {
      const directIdMatch = cleanContent.match(/\b(usr[A-Za-z0-9_-]+)\b/i);
      if (directIdMatch) {
        rawTarget = directIdMatch[1].trim();
      }
    }

    // Strip trailing punctuation appended by banking apps
    rawTarget = rawTarget.replace(/[.,;:!?]+$/, '').trim();

    let matchedMember: any = null;

    if (rawTarget) {
      // Look up directly on indexed columns (id PRIMARY KEY, username, email)
      matchedMember = await env.DB.prepare(`
        SELECT id, username, display_name, email, role, balance, status
        FROM members
        WHERE id = ? COLLATE NOCASE OR username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE
        LIMIT 1
      `).bind(rawTarget, rawTarget, rawTarget).first<any>();

      // Support banking apps that strip special characters / underscores / hyphens
      // (e.g., TPBank, Vietcombank convert "usr_1790773913476_ne01" to "usr1790773913476ne01")
      if (!matchedMember) {
        const cleanRawTarget = rawTarget.replace(/[^a-zA-Z0-9]/g, '');
        if (cleanRawTarget) {
          matchedMember = await env.DB.prepare(`
            SELECT id, username, display_name, email, role, balance, status
            FROM members
            WHERE REPLACE(REPLACE(REPLACE(id, '_', ''), '-', ''), ' ', '') = ? COLLATE NOCASE
               OR REPLACE(REPLACE(REPLACE(username, '_', ''), '-', ''), ' ', '') = ? COLLATE NOCASE
            LIMIT 1
          `).bind(cleanRawTarget, cleanRawTarget).first<any>();
        }
      }
    }

    // Removed Fallback 2 (SELECT * FROM members full-table scan — HIGH-04) to prevent excessive D1 reads & misattributed credits.
    // No exact member match via indexed lookup -> store as FAILED for manual reconciliation.
    if (!matchedMember) {
      const unmatchedNote = `UNMATCHED: No member account matched transfer memo "${content}" (rawTarget="${rawTarget}")`;
      try {
        const existingTx = await env.DB.prepare(
          "SELECT id FROM sepay_transactions WHERE transaction_id = ? LIMIT 1"
        ).bind(transactionId).first<any>();

        if (existingTx) {
          await env.DB.prepare(`
            UPDATE sepay_transactions
            SET status = 'FAILED', amount_in = ?, transaction_content = ?, gateway = ?, account_number = ?, note = ?
            WHERE transaction_id = ?
          `).bind(amount, content, gateway, accountNumber, unmatchedNote, transactionId).run();
        } else {
          await env.DB.prepare(`
            INSERT INTO sepay_transactions (
              transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, note, created_at
            ) VALUES (?, ?, ?, ?, ?, NULL, 'FAILED', ?, datetime('now'))
          `).bind(transactionId, gateway, accountNumber, amount, content, unmatchedNote).run();
        }
      } catch (insertErr: any) {
        console.warn('[SePay Webhook] Unmatched log error:', insertErr);
      }

      return new Response(
        JSON.stringify({
          success: true,
          status: 'UNMATCHED',
          message: `Transaction ${transactionId} recorded but did not match format "${configuredPrefix} <member_id>" or account not found (memo: "${content}"). Saved for manual admin credit review.`,
          transactionId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (matchedMember.status === 'BANNED') {
      await env.DB.prepare(`
        INSERT OR IGNORE INTO sepay_transactions (
          transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'IGNORED', datetime('now'))
      `).bind(transactionId, gateway, accountNumber, amount, content, matchedMember.id).run().catch(() => {});

      return new Response(
        JSON.stringify({
          success: true,
          status: 'ACCOUNT_BANNED',
          message: 'User account is suspended. Automatic top-up is disabled.',
          transactionId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 6. Compute converted amount (1 VND = 1 Core or admin-configured exchange rate)
    const creditedCore = Math.round(amount * autoCreditRatio);
    const txId = `TX-DEP-${transactionId}`;
    const manualOverrideTxId = `TX-MANUAL-${transactionId}`;

    // 7. Execute fail-closed ACID Transaction Batch on Cloudflare D1 (same pattern as admin/sepay-credit.ts)
    try {
      const stmtGuard = env.DB.prepare(`
        SELECT CASE
          WHEN NOT EXISTS (SELECT 1 FROM sepay_transactions WHERE transaction_id = ? AND status = 'SUCCESS')
           AND NOT EXISTS (SELECT 1 FROM wallet_transactions WHERE id IN (?, ?))
          THEN 1
          ELSE json('{"bad_sepay_dup_invariant')
        END
      `).bind(transactionId, txId, manualOverrideTxId);

      const stmt1 = env.DB.prepare(`
        INSERT INTO sepay_transactions (
          transaction_id, gateway, account_number, amount_in, transaction_content, member_id, status, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'SUCCESS', NULL, datetime('now'))
        ON CONFLICT(transaction_id) DO UPDATE SET
          status = 'SUCCESS',
          member_id = excluded.member_id,
          amount_in = excluded.amount_in,
          transaction_content = excluded.transaction_content,
          gateway = excluded.gateway,
          account_number = excluded.account_number,
          note = NULL
        WHERE sepay_transactions.status != 'SUCCESS'
      `).bind(transactionId, gateway, accountNumber, amount, content, matchedMember.id);

      const stmt2 = env.DB.prepare(`
        UPDATE members
        SET balance = COALESCE(balance, 0) + ?
        WHERE id = ?
      `).bind(creditedCore, matchedMember.id);

      const stmt3 = env.DB.prepare(`
        INSERT INTO wallet_transactions (
          id, member_id, member_email, type, amount,
          balance_before, balance_after, description, status, order_id, created_at
        )
        SELECT ?, m.id, ?, 'DEPOSIT', ?, COALESCE(m.balance, 0) - ?, COALESCE(m.balance, 0), ?, 'COMPLETED', NULL, datetime('now')
        FROM members m
        WHERE m.id = ?
      `).bind(
        txId,
        matchedMember.email || `${matchedMember.id}@member.pine-mall.internal`,
        creditedCore,
        creditedCore,
        `Automatic SePay top-up #${transactionId}`,
        matchedMember.id
      );

      const stmtPostGuard = env.DB.prepare(`
        SELECT CASE
          WHEN EXISTS (SELECT 1 FROM sepay_transactions WHERE transaction_id = ? AND status = 'SUCCESS')
           AND EXISTS (SELECT 1 FROM wallet_transactions WHERE id = ?)
          THEN 1
          ELSE json('{"bad_sepay_dup_invariant')
        END
      `).bind(transactionId, txId);

      await env.DB.batch([stmtGuard, stmt1, stmt2, stmt3, stmtPostGuard]);

      // Read updated balance after credit
      const updatedMem = await env.DB.prepare('SELECT balance FROM members WHERE id = ?').bind(matchedMember.id).first<any>();
      const newBalance = updatedMem ? Number(updatedMem.balance) : Number(matchedMember.balance || 0) + creditedCore;

      // Broadcast real user event for Marketing FOMO Toast (without consuming KV write quota)
      await broadcastRealDepositToHub(env, matchedMember, amount, creditedCore);

      return new Response(
        JSON.stringify({
          success: true,
          status: 'SUCCESS',
          message: `Top-up successful! Credited +${creditedCore.toLocaleString('en-US')} Core to ${matchedMember.display_name || matchedMember.username}.`,
          transactionId,
          creditedCore,
          newBalance,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (batchErr: any) {
      const msg = batchErr?.message || String(batchErr);

      // Catch UNIQUE constraint or invariant error precisely for production-grade idempotency
      if (
        /bad_sepay_dup_invariant|malformed JSON|SQLITE_CONSTRAINT_UNIQUE|UNIQUE constraint failed: sepay_transactions\.transaction_id|UNIQUE constraint failed: wallet_transactions\.id/i.test(msg) ||
        (msg.includes('UNIQUE') && msg.includes('sepay_transactions'))
      ) {
        return new Response(
          JSON.stringify({
            success: true,
            status: 'DUPLICATE_IDEMPOTENT',
            message: `Transaction ${transactionId} was already processed. Skipping duplicate credit for idempotency.`,
            transactionId,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      throw batchErr;
    }
  } catch (err: any) {
    console.error('[SePay Webhook Production Error]:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Internal server error processing webhook.',
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
