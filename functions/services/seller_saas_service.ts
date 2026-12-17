/**
 * Seller Pro SaaS B2B Service (Phase 7 Part B — Wave 7.5 / Pattern 10E)
 *
 * Security & Architecture invariants:
 * - Strictly separated from Buyer `billing_service.ts` and `seller_lifecycle_service.ts`.
 * - Keeps 0% order commission & works seamlessly when `Platform Wallet OFF`.
 * - Atomic R2 storage quota CAS (`r2_used_bytes + ?1 <= r2_quota_bytes`) shared by BOTH
 *   Wave 5.1 release uploads (`r2_digital_delivery_service.ts`) and Wave 7.1 preview uploads (`product_trial_service.ts`).
 * - ISSUE-424: Auth/RBAC (401/403) ALWAYS runs BEFORE checking `SAAS_BILLING_ENABLED` (503).
 *   Blocks `wcg_ai_usr_*` on all `/api/seller/saas/*` routes and blocks `wcg_sk_*` on mutations.
 * - Independent B2B webhook `POST /api/webhooks/sepay/platform-saas` verifies `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET`
 *   in constant time (Fail-Closed Rule 10), settles `seller_saas_invoices` atomically via `db.batch()`,
 *   upgrades `r2_quota_bytes` to 10 GiB, and issues a `target_seller_id`-locked PRO ad voucher (`discount_pct = 100`,
 *   `max_uses = 1`, `max_discount_core = 150000`) so `finalCore === 0` passes `prepareAtomicDebitParts` (`L909`) when
 *   `Platform Wallet OFF`.
 * - Grace downgrade after 72h past `saas_plan_expires_at` lowers `r2_quota_bytes` to 200 MiB while preserving
 *   100% of existing `seller_product_releases` and paid `digital_file_grants`.
 */
import { verifyStoreApiAccess } from './store_api_service';
import { extractUserAiKeyFromRequest } from './user_ai_api_service';
import { generateVietQrPayload, getBankBin } from './marketplace_service';

export const FREE_R2_QUOTA_BYTES = 200 * 1024 * 1024; // 200 MiB (209,715,200)
export const PRO_R2_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB (10,737,418,240)
export const PRO_GRACE_PERIOD_MS = 72 * 60 * 60 * 1000; // 72 hours
export const PRO_MONTHLY_PRICE_VND = 199_000;
export const PRO_MONTHLY_DURATION_DAYS = 30;
export const PRO_BONUS_VOUCHER_MAX_DISCOUNT_CORE = 150_000; // Covers 1-day or 3-day fixed slot -> finalCore === 0
export const SAAS_INVOICE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'Content-Type, Authorization, X-Store-Key, X-Api-Key, Apikey, apikey, X-Sepay-Key',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function randomHex(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function constantTimeEqualStr(a: string, b: string): boolean {
  const sA = String(a || '');
  const sB = String(b || '');
  const maxLen = Math.max(sA.length, sB.length);
  if (maxLen === 0) return false;
  let diff = sA.length ^ sB.length;
  for (let i = 0; i < maxLen; i++) {
    const ca = i < sA.length ? sA.charCodeAt(i) : 0;
    const cb = i < sB.length ? sB.charCodeAt(i) : 0;
    diff |= ca ^ cb;
  }
  return diff === 0;
}

export function isSaasBillingEnabled(env: any): boolean {
  return String(env?.SAAS_BILLING_ENABLED || '').trim().toLowerCase() === 'true';
}

export function isSellerProActive(
  planTier: string | null | undefined,
  expiresAt: string | null | undefined,
  nowMs = Date.now()
): boolean {
  if (String(planTier || '').toUpperCase() !== 'PRO') return false;
  if (!expiresAt) return true;
  const expMs = Date.parse(String(expiresAt));
  if (!Number.isFinite(expMs)) return false;
  return expMs + PRO_GRACE_PERIOD_MS > nowMs;
}

/**
 * Atomically reserves `bytes` from a seller's R2 storage quota using SQLite/D1 CAS.
 * Safe under concurrent parallel uploads across products for the same seller.
 */
export async function reserveSellerR2QuotaAtomic(
  db: D1Database,
  sellerId: string,
  bytes: number
): Promise<
  | { ok: true }
  | { ok: false; code: 'R2_QUOTA_EXCEEDED' | 'INVALID_BYTES'; usedBytes: number; quotaBytes: number; planTier: string }
> {
  const delta = Math.floor(Number(bytes) || 0);
  if (delta <= 0) {
    return { ok: false, code: 'INVALID_BYTES', usedBytes: 0, quotaBytes: FREE_R2_QUOTA_BYTES, planTier: 'FREE' };
  }
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare(
      `UPDATE sellers
       SET r2_used_bytes = r2_used_bytes + ?1, updated_at = ?3
       WHERE id = ?2 AND r2_used_bytes + ?1 <= r2_quota_bytes`
    )
    .bind(delta, sellerId, nowIso)
    .run();

  if (Number(res.meta?.changes || 0) === 1) {
    return { ok: true };
  }

  const row = await db
    .prepare('SELECT r2_used_bytes, r2_quota_bytes, saas_plan_tier FROM sellers WHERE id = ? LIMIT 1')
    .bind(sellerId)
    .first<{ r2_used_bytes?: number; r2_quota_bytes?: number; saas_plan_tier?: string }>()
    .catch(() => null);

  return {
    ok: false,
    code: 'R2_QUOTA_EXCEEDED',
    usedBytes: Number(row?.r2_used_bytes || 0),
    quotaBytes: Number(row?.r2_quota_bytes || FREE_R2_QUOTA_BYTES),
    planTier: String(row?.saas_plan_tier || 'FREE'),
  };
}

/**
 * Releases `bytes` back to a seller's R2 quota (clamped >= 0) upon upload failure or draft deletion.
 */
export async function releaseSellerR2QuotaAtomic(
  db: D1Database,
  sellerId: string,
  bytes: number
): Promise<void> {
  const delta = Math.floor(Number(bytes) || 0);
  if (delta <= 0) return;
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `UPDATE sellers
       SET r2_used_bytes = CASE WHEN r2_used_bytes >= ?1 THEN r2_used_bytes - ?1 ELSE 0 END,
           updated_at = ?3
       WHERE id = ?2`
    )
    .bind(delta, sellerId, nowIso)
    .run();
}

/**
 * Downgrades sellers whose PRO plan has expired beyond the 72-hour grace window.
 * Lowers `r2_quota_bytes` back to 200 MiB (blocking new over-quota uploads) while preserving
 * 100% of existing `seller_product_releases` and paid `digital_file_grants`!
 */
export async function downgradeExpiredProSellers(
  db: D1Database,
  nowMs = Date.now()
): Promise<{ downgradedCount: number; cutoffIso: string }> {
  const cutoffIso = new Date(nowMs - PRO_GRACE_PERIOD_MS).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const res = await db
    .prepare(
      `UPDATE sellers
       SET saas_plan_tier = 'FREE',
           r2_quota_bytes = ?1,
           updated_at = ?2
       WHERE saas_plan_tier = 'PRO'
         AND saas_plan_expires_at IS NOT NULL
         AND saas_plan_expires_at <= ?3`
    )
    .bind(FREE_R2_QUOTA_BYTES, nowIso, cutoffIso)
    .run();

  return {
    downgradedCount: Number(res.meta?.changes || 0),
    cutoffIso,
  };
}

/**
 * Handles Seller Pro SaaS endpoints:
 * - GET  /api/seller/saas/status
 * - POST /api/seller/saas/upgrade
 */
export async function handleSellerSaasRoute(
  context: { request: Request; env: any },
  action: string
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // ISSUE-424: Auth/RBAC FIRST before feature gate
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRes(
      { success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Personal User AI Keys cannot access Seller SaaS endpoints.' },
      403
    );
  }
  const auth = await verifyStoreApiAccess(request, env, { requiredRole: 'OWNER' });
  if (!auth.authorized || !auth.seller) {
    return jsonRes(
      { success: false, code: auth.errorCode || auth.code || 'UNAUTHORIZED', error: auth.error || 'Unauthorized' },
      auth.status || 401
    );
  }
  if (method !== 'GET' && method !== 'HEAD' && auth.authType === 'STORE_API_KEY') {
    return jsonRes(
      {
        success: false,
        code: 'INTERACTIVE_SESSION_REQUIRED',
        error: 'Seller Pro SaaS upgrades require an interactive web session.',
      },
      403
    );
  }
  if (!env?.DB) {
    return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);
  }

  const db = env.DB as D1Database;
  const sellerId = String(auth.seller.id);
  const ownerMemberId = String(auth.seller.owner_member_id || '');
  const billingEnabled = isSaasBillingEnabled(env);

  if (action === 'status' && method === 'GET') {
    const sellerRow = await db
      .prepare(
        `SELECT id, saas_plan_tier, saas_plan_expires_at, r2_quota_bytes, r2_used_bytes
         FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1`
      )
      .bind(sellerId)
      .first<{
        id: string;
        saas_plan_tier: string;
        saas_plan_expires_at: string | null;
        r2_quota_bytes: number;
        r2_used_bytes: number;
      }>();

    if (!sellerRow) {
      return jsonRes({ success: false, code: 'SELLER_NOT_FOUND', error: 'Seller not found.' }, 404);
    }

    const [invRes, voucherRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, invoice_code, plan_tier, duration_days, amount_vnd, status,
                  issued_voucher_code, paid_at, expires_at, created_at
           FROM seller_saas_invoices
           WHERE seller_id = ?
           ORDER BY created_at DESC
           LIMIT 10`
        )
        .bind(sellerId)
        .all<any>()
        .catch(() => ({ results: [] })),
      db
        .prepare(
          `SELECT code, discount_pct, max_discount_core, max_uses, used_count, expires_at, created_at
           FROM sponsored_ad_vouchers
           WHERE target_seller_id = ? AND is_active = 1
           ORDER BY created_at DESC
           LIMIT 10`
        )
        .bind(sellerId)
        .all<any>()
        .catch(() => ({ results: [] })),
    ]);

    const proActive = isSellerProActive(sellerRow.saas_plan_tier, sellerRow.saas_plan_expires_at);
    return jsonRes({
      success: true,
      saas_billing_enabled: billingEnabled,
      plan_tier: String(sellerRow.saas_plan_tier || 'FREE'),
      pro_active: proActive,
      saas_plan_expires_at: sellerRow.saas_plan_expires_at || null,
      bounty_priority_alerts: proActive,
      r2_used_bytes: Number(sellerRow.r2_used_bytes || 0),
      r2_quota_bytes: Number(sellerRow.r2_quota_bytes || FREE_R2_QUOTA_BYTES),
      free_quota_bytes: FREE_R2_QUOTA_BYTES,
      pro_quota_bytes: PRO_R2_QUOTA_BYTES,
      pro_monthly_price_vnd: PRO_MONTHLY_PRICE_VND,
      pro_duration_days: PRO_MONTHLY_DURATION_DAYS,
      pro_bonus_voucher_max_core: PRO_BONUS_VOUCHER_MAX_DISCOUNT_CORE,
      vouchers: voucherRes.results || [],
      invoices: invRes.results || [],
    });
  }

  if (action === 'upgrade' && method === 'POST') {
    if (!billingEnabled) {
      return jsonRes(
        {
          success: false,
          code: 'SAAS_BILLING_DISABLED',
          error: 'Seller Pro SaaS billing is currently disabled on this environment.',
        },
        503
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + SAAS_INVOICE_TTL_MS).toISOString();
    const invoiceId = `ssinv_${randomHex(10)}`;
    const invoiceCode = `SAASPRO${randomHex(5).toUpperCase()}`;

    await db
      .prepare(
        `INSERT INTO seller_saas_invoices (
           id, invoice_code, seller_id, owner_member_id, plan_tier, duration_days,
           amount_vnd, status, expires_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'PRO', ?, ?, 'PENDING', ?, ?, ?)`
      )
      .bind(
        invoiceId,
        invoiceCode,
        sellerId,
        ownerMemberId,
        PRO_MONTHLY_DURATION_DAYS,
        PRO_MONTHLY_PRICE_VND,
        expiresAt,
        nowIso,
        nowIso
      )
      .run();

    // Resolve operator payout bank info from Cloudflare env or system_settings['wcg_admin_sepay_v4']
    let bankName = String(env?.SAAS_OPERATOR_BANK_NAME || '').trim();
    let accountNumber = String(env?.SAAS_OPERATOR_BANK_ACCOUNT || '').trim();
    let accountHolder = String(env?.SAAS_OPERATOR_ACCOUNT_HOLDER || '').trim();
    if (!bankName || !accountNumber) {
      try {
        const sepayRow = await db
          .prepare("SELECT value FROM system_settings WHERE key = 'wcg_admin_sepay_v4' LIMIT 1")
          .first<{ value?: string }>();
        if (sepayRow?.value) {
          const parsed = typeof sepayRow.value === 'string' ? JSON.parse(sepayRow.value) : sepayRow.value;
          if (!bankName && parsed?.bankName) bankName = String(parsed.bankName).trim();
          if (!accountNumber && parsed?.accountNumber) accountNumber = String(parsed.accountNumber).trim();
          if (!accountHolder && (parsed?.accountName || parsed?.accountHolder)) {
            accountHolder = String(parsed.accountName || parsed.accountHolder).trim();
          }
        }
      } catch {}
    }
    let vietqrPayload: string | null = null;
    let qrUrl: string | null = null;
    if (bankName && accountNumber) {
      try {
        const bin = getBankBin(bankName);
        vietqrPayload = generateVietQrPayload({
          bankName,
          accountNumber,
          amount: PRO_MONTHLY_PRICE_VND,
          content: invoiceCode,
        });
        qrUrl = `https://img.vietqr.io/image/${bin}-${encodeURIComponent(accountNumber)}-compact2.png?amount=${PRO_MONTHLY_PRICE_VND}&addInfo=${encodeURIComponent(invoiceCode)}${accountHolder ? `&accountName=${encodeURIComponent(accountHolder)}` : ''}`;
      } catch {
        vietqrPayload = null;
        qrUrl = null;
      }
    }

    return jsonRes(
      {
        success: true,
        invoice: {
          id: invoiceId,
          invoice_code: invoiceCode,
          seller_id: sellerId,
          plan_tier: 'PRO',
          duration_days: PRO_MONTHLY_DURATION_DAYS,
          amount_vnd: PRO_MONTHLY_PRICE_VND,
          status: 'PENDING',
          expires_at: expiresAt,
          created_at: nowIso,
        },
        payment_memo: invoiceCode,
        payment_instructions: {
          configured: Boolean(bankName && accountNumber),
          bank_name: bankName || null,
          account_number: accountNumber || null,
          account_holder: accountHolder || null,
          amount_vnd: PRO_MONTHLY_PRICE_VND,
          payment_memo: invoiceCode,
          vietqr_payload: vietqrPayload,
          qr_url: qrUrl,
        },
      },
      201
    );
  }

  return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
}

function extractWebhookSecretFromRequest(request: Request): string {
  const authHeader = String(request.headers.get('Authorization') || '').trim();
  if (/^(Apikey|Bearer)\s+/i.test(authHeader)) {
    return authHeader.replace(/^(Apikey|Bearer)\s+/i, '').trim();
  }
  return String(
    request.headers.get('x-sepay-key') ||
      request.headers.get('x-api-key') ||
      request.headers.get('apikey') ||
      ''
  ).trim();
}

/**
 * Independent B2B SePay Webhook (`POST /api/webhooks/sepay/platform-saas`).
 * Registered BEFORE `/api/webhooks/sepay/seller/:sellerId`.
 * Fail-Closed Rule 10: requires `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET` (>= 16 chars)
 * verified in constant time.
 */
export async function handlePlatformSaasSepayWebhookRoute(
  request: Request,
  env: any
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (method !== 'POST') {
    return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
  }

  // Rule 10 Fail-Closed secret validation
  const expectedSecret = String(env?.SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET || '').trim();
  if (expectedSecret.length < 16) {
    return jsonRes(
      {
        success: false,
        code: 'SAAS_WEBHOOK_NOT_CONFIGURED',
        error: 'SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET is not configured.',
      },
      503
    );
  }

  const presentedSecret = extractWebhookSecretFromRequest(request);
  if (!presentedSecret || !constantTimeEqualStr(presentedSecret, expectedSecret)) {
    return jsonRes(
      { success: false, code: 'INVALID_WEBHOOK_SECRET', error: 'Invalid webhook secret.' },
      401
    );
  }

  if (!isSaasBillingEnabled(env)) {
    return jsonRes(
      { success: false, code: 'SAAS_BILLING_DISABLED', error: 'Seller Pro SaaS billing is disabled.' },
      503
    );
  }
  if (!env?.DB) {
    return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);
  }

  let body: Record<string, any>;
  try {
    const rawText = await request.text();
    if (rawText.length > 32768) {
      return jsonRes({ success: false, code: 'PAYLOAD_TOO_LARGE', error: 'Payload too large.' }, 413);
    }
    body = JSON.parse(rawText || '{}');
  } catch {
    return jsonRes({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }, 400);
  }

  const transferType = String(body.transferType || 'in').trim().toLowerCase();
  if (transferType !== 'in') {
    return jsonRes({ success: true, ignored: 'NON_INCOMING_TRANSFER' }, 200);
  }

  const transferAmount = Math.round(Number(body.transferAmount ?? body.amount ?? 0));
  const contentText = String(body.content || body.description || body.invoice_code || '').toUpperCase();
  const sepayTxId = String(body.id || body.referenceCode || `sp_${randomHex(6)}`).trim().slice(0, 80);

  const codeMatch =
    contentText.match(/(?<![A-Z0-9])SAASPRO[0-9A-F]{10}(?![0-9A-F])/) ||
    contentText.match(/(?<![A-Z0-9])SAASPRO[A-Z0-9]{6,10}(?![A-Z0-9])/);
  if (!codeMatch) {
    return jsonRes({ success: false, code: 'INVOICE_CODE_NOT_FOUND', error: 'No SAASPRO invoice code found in transfer content.' }, 400);
  }
  const invoiceCode = codeMatch[0];

  const db = env.DB as D1Database;
  const invoice = await db
    .prepare(
      `SELECT id, invoice_code, seller_id, owner_member_id, plan_tier, duration_days,
              amount_vnd, status, issued_voucher_code, expires_at
       FROM seller_saas_invoices
       WHERE invoice_code = ?
       LIMIT 1`
    )
    .bind(invoiceCode)
    .first<{
      id: string;
      invoice_code: string;
      seller_id: string;
      owner_member_id: string;
      plan_tier: string;
      duration_days: number;
      amount_vnd: number;
      status: string;
      issued_voucher_code: string | null;
      expires_at: string;
    }>();

  if (!invoice) {
    return jsonRes({ success: false, code: 'INVOICE_NOT_FOUND', error: 'SaaS invoice not found.' }, 404);
  }
  if (invoice.status === 'PAID') {
    return jsonRes({
      success: true,
      already_paid: true,
      invoice_id: invoice.id,
      invoice_code: invoice.invoice_code,
      seller_id: invoice.seller_id,
      issued_voucher_code: invoice.issued_voucher_code,
    });
  }
  if (invoice.status !== 'PENDING') {
    return jsonRes({ success: false, code: 'INVOICE_NOT_PENDING', error: `Invoice status is ${invoice.status}.` }, 409);
  }
  if (!Number.isFinite(transferAmount) || transferAmount < Number(invoice.amount_vnd || 0)) {
    return jsonRes(
      {
        success: false,
        code: 'UNDERPAID_AMOUNT',
        error: `Transfer amount ${transferAmount} VND is less than required ${invoice.amount_vnd} VND.`,
      },
      400
    );
  }

  const sellerRow = await db
    .prepare('SELECT id, saas_plan_expires_at FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(invoice.seller_id)
    .first<{ id: string; saas_plan_expires_at: string | null }>();
  if (!sellerRow) {
    return jsonRes({ success: false, code: 'SELLER_NOT_FOUND', error: 'Seller not found.' }, 404);
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const currentExpMs = sellerRow.saas_plan_expires_at ? Date.parse(sellerRow.saas_plan_expires_at) : 0;
  const baseMs = Number.isFinite(currentExpMs) && currentExpMs > nowMs ? currentExpMs : nowMs;
  const durationDays = Math.max(1, Number(invoice.duration_days || PRO_MONTHLY_DURATION_DAYS));
  const nextExpiresAt = new Date(baseMs + durationDays * 86400 * 1000).toISOString();
  const voucherCode = `PROAD-${randomHex(4).toUpperCase()}`;

  // Atomic db.batch() CAS: settles invoice PENDING -> PAID, upgrades seller to PRO + 10 GiB R2,
  // and mints a target_seller_id-locked 100% fixed-slot voucher (finalCore === 0).
  const batchRes = await db.batch([
    db
      .prepare(
        `UPDATE seller_saas_invoices
         SET status = 'PAID', sepay_tx_id = ?, issued_voucher_code = ?, paid_at = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING'`
      )
      .bind(sepayTxId, voucherCode, nowIso, nowIso, invoice.id),
    db
      .prepare(
        `UPDATE sellers
         SET saas_plan_tier = 'PRO', saas_plan_expires_at = ?, r2_quota_bytes = ?, updated_at = ?
         WHERE id = ?
           AND EXISTS (
             SELECT 1 FROM seller_saas_invoices
             WHERE id = ? AND status = 'PAID' AND sepay_tx_id = ? AND issued_voucher_code = ?
           )`
      )
      .bind(nextExpiresAt, PRO_R2_QUOTA_BYTES, nowIso, invoice.seller_id, invoice.id, sepayTxId, voucherCode),
    db
      .prepare(
        `INSERT OR IGNORE INTO sponsored_ad_vouchers (
           code, discount_pct, max_discount_core, min_order_core, max_uses, used_count,
           allowed_advertiser_type, is_active, expires_at, created_by, target_seller_id, created_at
         )
         SELECT ?, 100, ?, 0, 1, 0, 'INTERNAL_SHOP', 1, ?, 'SAAS_PRO_WEBHOOK', ?, ?
         WHERE EXISTS (
           SELECT 1 FROM seller_saas_invoices
           WHERE id = ? AND status = 'PAID' AND sepay_tx_id = ? AND issued_voucher_code = ?
         )`
      )
      .bind(
        voucherCode,
        PRO_BONUS_VOUCHER_MAX_DISCOUNT_CORE,
        nextExpiresAt,
        invoice.seller_id,
        nowIso,
        invoice.id,
        sepayTxId,
        voucherCode
      ),
  ]);

  const wonCas = Number(batchRes[0]?.meta?.changes || 0) === 1;
  if (!wonCas) {
    const latest = await db
      .prepare('SELECT id, invoice_code, seller_id, issued_voucher_code, status FROM seller_saas_invoices WHERE id = ? LIMIT 1')
      .bind(invoice.id)
      .first<any>();
    return jsonRes({
      success: true,
      already_paid: latest?.status === 'PAID',
      invoice_id: invoice.id,
      invoice_code: invoice.invoice_code,
      seller_id: invoice.seller_id,
      issued_voucher_code: latest?.issued_voucher_code || null,
    });
  }

  return jsonRes({
    success: true,
    invoice_id: invoice.id,
    invoice_code: invoice.invoice_code,
    seller_id: invoice.seller_id,
    plan_tier: 'PRO',
    saas_plan_expires_at: nextExpiresAt,
    r2_quota_bytes: PRO_R2_QUOTA_BYTES,
    issued_voucher_code: voucherCode,
  });
}
