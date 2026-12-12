/**
 * Shared Seller Direct Payment Gateway Engine
 * - Dùng chung cho MoMo (Đợt 1), ZaloPay (Đợt 2), VNPay (Đợt 3)
 * - Rule 10.2: Mã hóa credentials Fail-Closed AES-256-GCM bằng MARKETPLACE_CODE_KEY
 * - Zero Platform Custody: Tiền về thẳng tài khoản merchant của từng shop, Sàn không giữ tiền
 * - Quyết toán nguyên tử: Giao mã số 0 giây / hàng vật lý PROCESSING 168h / Affiliate 3 bên
 */
import { decryptCode } from './marketplace_service';
import { checkAndExpireSellerOrdersD1 } from './d1_service';
import { dispatchSupplierFulfillmentWebhook } from './supplier_connector_service';
import {
  SEPAY_WEBHOOK_FAIL_LIMIT_1H,
  SEPAY_WEBHOOK_FAIL_WINDOW_MS,
  hashSecretSha256,
  maskSecretPrefix,
  timingSafeEqualStr,
} from './seller_sepay_service';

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
      'Thiếu biến môi trường MARKETPLACE_CODE_KEY (>= 16 ký tự) để mã hóa bảo mật khóa cổng thanh toán (Fail-Closed).',
      500
    );
  }
  const rawHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cleanKey));
  return crypto.subtle.importKey('raw', rawHash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptGatewaySecret(plainSecret: string, secretKeyStr?: string): Promise<string> {
  const clean = (plainSecret || '').trim();
  if (!clean) {
    throw new SellerGatewayConfigError('INVALID_SECRET', 'Khóa bí mật cổng thanh toán không được để trống.', 400);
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
    throw new SellerGatewayConfigError('INVALID_CIPHERTEXT', 'Định dạng khóa mã hóa không hợp lệ.', 400);
  }
  const parts = cipherText.split(':');
  if (parts.length !== 3) {
    throw new SellerGatewayConfigError('INVALID_CIPHERTEXT', 'Cấu trúc mã hóa enc_gw_v1 không hợp lệ.', 400);
  }
  const ivMatches = parts[1].match(/.{1,2}/g);
  const cipherMatches = parts[2].match(/.{1,2}/g);
  if (!ivMatches || !cipherMatches) {
    throw new SellerGatewayConfigError('INVALID_CIPHERTEXT', 'Dữ liệu hex mã hóa bị hỏng.', 400);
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
  const nextWindowStart = rateState.windowActive
    ? cfg.unauth_fail_window_started_at || cfg.updated_at || nowIso
    : nowIso;
  await db
    .prepare(`
      UPDATE ${tableName}
      SET unauth_fail_count_1h = ?,
          unauth_fail_window_started_at = ?,
          updated_at = ?
      WHERE seller_id = ?
    `)
    .bind(nextCount, nextWindowStart, nowIso, cfg.seller_id)
    .run()
    .catch(() => {});
  return nextCount;
}

export interface DirectGatewaySettlementInput {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string; [k: string]: any };
  sellerId: string;
  paymentMethod: 'MOMO_DIRECT' | 'ZALOPAY_DIRECT' | 'VNPAY_DIRECT' | 'CRYPTO_DIRECT' | 'ALIPAY_DIRECT';
  paymentChannel: 'DIRECT_MOMO' | 'DIRECT_ZALOPAY' | 'DIRECT_VNPAY' | 'DIRECT_CRYPTO' | 'DIRECT_ALIPAY';
  gatewayTransId: string;
  pendingOrders: any[];
  parentOrderId: string | null;
  gatewayFeeVnd: number;
  actorTag: string;
}

export interface DirectGatewaySettlementOutcome {
  deliveredCodes: Array<{ orderId: string; orderCode: string; deliveredCode: string | null; productType: string }>;
  anyManualCode: boolean;
  settledCount: number;
}

function buildDirectAffiliateHoldStmts(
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
  const reason = `Thanh toán giá sỉ đơn Liên Shop ${co.order_code} (${paymentMethod}, nguồn trích từ Ví Core shop bán lại ${sellerId})`;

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
 * Quyết toán danh sách đơn con PENDING_PAYMENT của 1 gian hàng khi cổng trực tiếp xác nhận đã trả tiền:
 * - Zero Platform Custody: KHÔNG cộng tiền vào available_balance_core của shop.
 * - Giao mã số 0s hoặc chuyển hàng vật lý PROCESSING 168h, chốt Affiliate 3 bên & Daily Billing.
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
  } = input;

  const nowIso = new Date().toISOString();
  const totalOrderAmount = pendingOrders.reduce((s, o) => s + Math.max(0, Number(o.price_core || 0)), 0);
  const deliveredCodes: Array<{ orderId: string; orderCode: string; deliveredCode: string | null; productType: string }> = [];
  let anyManualCode = false;
  let settledCount = 0;

  let remainingFee = Math.max(0, Math.round(Number(gatewayFeeVnd || 0)));

  for (let i = 0; i < pendingOrders.length; i++) {
    const co = pendingOrders[i];
    const orderFee =
      remainingFee > 0 && totalOrderAmount > 0
        ? i === pendingOrders.length - 1
          ? remainingFee
          : Math.min(remainingFee, Math.round((remainingFee * Number(co.price_core || 0)) / totalOrderAmount))
        : 0;
    remainingFee = Math.max(0, remainingFee - orderFee);

    const isPhysical = String(co.product_type || '').toLowerCase() === 'physical';
    const affHoldStmts = buildDirectAffiliateHoldStmts(db, co, sellerId, paymentMethod, actorTag, nowIso);
    let orderSettled = false;

    const runOrderBatch = async (stmts: D1PreparedStatement[]): Promise<boolean> => {
      try {
        await db.batch(stmts);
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
      if (!reservedCode && co.product_id) {
        const prodModeRow = await db
          .prepare('SELECT fulfillment_mode FROM seller_products WHERE id = ? LIMIT 1')
          .bind(co.product_id)
          .first<{ fulfillment_mode?: string }>()
          .catch(() => null);
        isManualService = String(prodModeRow?.fulfillment_mode || '').toUpperCase() === 'MANUAL_SERVICE';
      }

      if (isManualService) {
        const holdHours = Number(co.warranty_hours) || 48;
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
          const holdHours = Number(co.warranty_hours) || 48;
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
            ...affHoldStmts,
          ]);
          if (orderSettled) {
            anyManualCode = true;
            settledCount++;
          }
        } else {
          const holdHours = Number(co.warranty_hours) || 48;
          const holdUntil = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
          const guardCond = reservedCode?.id
            ? `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT') AND EXISTS (SELECT 1 FROM seller_codes WHERE id = ? AND status = 'RESERVED' AND (order_id IS NULL OR order_id = ?))`
            : `EXISTS (SELECT 1 FROM seller_orders WHERE id = ? AND status = 'PENDING_PAYMENT')`;
          const guardBinds = reservedCode?.id ? [co.id, reservedCode.id, co.id] : [co.id];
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
                reservedCode?.id || co.code_id,
                plainDeliveredCode,
                gatewayTransId,
                paymentMethod,
                paymentChannel,
                orderFee,
                holdUntil,
                nowIso,
                co.id
              ),
          ];
          if (reservedCode?.id) {
            stmts.push(
              db
                .prepare(`
                  UPDATE seller_codes
                  SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
                  WHERE status = 'RESERVED' AND (order_id IS NULL OR order_id = ?) AND id = ?
                `)
                .bind(co.id, nowIso, nowIso, co.id, reservedCode.id)
            );
          }
          stmts.push(...affHoldStmts);
          orderSettled = await runOrderBatch(stmts);
          if (orderSettled) {
            settledCount++;
            deliveredCodes.push({
              orderId: co.id,
              orderCode: co.order_code,
              deliveredCode: plainDeliveredCode,
              productType: 'digital',
            });
          }
        }
      }
    }

    if (!orderSettled) {
      continue;
    }

    try {
      const { enrollPaidOrderIntoDailyBillingIfApplicable } = await import('./billing_service');
      await enrollPaidOrderIntoDailyBillingIfApplicable(db, co, gatewayTransId);
    } catch {}

    // Affiliate supplier webhook notification (ledger HOLD was committed atomically in the db.batch() above)
    const isAff = Number(co.is_affiliate_order || 0) === 1 && Boolean(co.supplier_seller_id);
    const reservedWholesale = Math.max(0, Number(co.affiliate_wholesale_reserved_core || 0));
    if (isAff && reservedWholesale > 0 && co.supplier_seller_id) {
      await dispatchSupplierFulfillmentWebhook(db, env as any, {
        sellerIds: [String(co.supplier_seller_id)],
        orderId: co.id,
        orderCode: co.order_code,
        eventType: 'order.paid',
        payloadData: {
          order_id: co.id,
          order_code: co.order_code,
          reseller_seller_id: sellerId,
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
  }

  return { deliveredCodes, anyManualCode, settledCount };
}

export async function expireMatchedPendingOrders(db: D1Database, matchedOrders: any[]): Promise<void> {
  for (const o of matchedOrders) {
    await checkAndExpireSellerOrdersD1(db, o.id).catch(() => {});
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
      `Không tìm thấy giao dịch ${gatewayLabel} thuộc gian hàng của bạn.`,
      404
    );
  }
  if (tx.status === 'RESOLVED_DELIVERED' || tx.status === 'RESOLVED_REFUNDED') {
    throw new SellerGatewayConfigError(
      'TX_ALREADY_RESOLVED',
      `Giao dịch ngoại lệ ${gatewayLabel} này đã được xử lý trước đó.`,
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
          `Giao dịch ${gatewayLabel}, đơn hàng hoặc mã kho vừa thay đổi đồng thời. Vui lòng tải lại.`,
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
        ? 'Chủ gian hàng xác nhận đã hoàn tiền Crypto thủ công cho khách.'
        : 'Chủ gian hàng xác nhận đã hoàn tiền Alipay cho khách.';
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
      message: `Đã đánh dấu hoàn tiền giao dịch ngoại lệ ${gatewayLabel}.`,
    };
  }

  // DELIVER_ORDER
  const targetOrderId = String(params.orderId || tx.order_id || '').trim();
  if (!targetOrderId) {
    throw new SellerGatewayConfigError('ORDER_ID_REQUIRED', 'Thiếu mã đơn hàng cần giao mã bù.', 400);
  }
  const order = await db
    .prepare('SELECT * FROM seller_orders WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(targetOrderId, sellerId)
    .first<any>();
  if (!order) {
    throw new SellerGatewayConfigError('ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng tương ứng của gian hàng.', 404);
  }
  const isPendingManualCode =
    tx.status === 'PENDING_MANUAL_CODE' &&
    Number(order.pending_manual_code) === 1 &&
    order.gateway_trans_id === tx.gateway_trans_id;
  if (!isPendingManualCode && ['PAID', 'COMPLETED', 'DELIVERED'].includes(String(order.status || ''))) {
    throw new SellerGatewayConfigError('ORDER_ALREADY_DELIVERED', 'Đơn hàng này đã giao mã trước đó.', 400);
  }

  const isPhysical = String(order.product_type || '').toLowerCase() === 'physical';
  if (isPhysical) {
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
              WHERE id = ? AND seller_id = ? AND deleted_at IS NULL
                AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID')))
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `)
        .bind(tx.id, sellerId, order.id, sellerId),
      db
        .prepare(`
          UPDATE seller_orders
          SET status = 'PROCESSING',
              payment_method = ?,
              payment_channel = ?,
              gateway_trans_id = ?,
              pending_manual_code = 0,
              updated_at = ?
          WHERE id = ? AND seller_id = ? AND deleted_at IS NULL
            AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID')))
        `)
        .bind(paymentMethod, paymentChannel, tx.gateway_trans_id, nowIso, order.id, sellerId),
      db
        .prepare(`
          UPDATE ${txTable}
          SET status = 'RESOLVED_DELIVERED',
              order_id = ?,
              seller_resolution_note = ?,
              resolved_at = ?
          WHERE id = ? AND shop_id = ? AND status NOT IN ('RESOLVED_DELIVERED', 'RESOLVED_REFUNDED')
        `)
        .bind(order.id, note?.trim() || 'Chủ shop đã xác nhận giao đơn vật lý bù.', nowIso, tx.id, sellerId),
    ];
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
              WHERE id = ? AND seller_id = ? AND status = 'PROCESSING' AND COALESCE(pending_manual_code, 0) = 0
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `)
        .bind(tx.id, sellerId, order.id, order.id, sellerId)
    );
    await runGuardedBatch(physicalStmts);
    return {
      success: true,
      status: 'RESOLVED_DELIVERED',
      orderId: order.id,
      message: 'Đã xác nhận giao đơn hàng vật lý cho khách.',
    };
  }

  let plainCode = typeof manualCode === 'string' ? manualCode.trim() : '';
  const reservedCode = isPendingManualCode
    ? await db
        .prepare(
          "SELECT id, code_encrypted FROM seller_codes WHERE order_id = ? AND status = 'RESERVED' AND deleted_at IS NULL LIMIT 1"
        )
        .bind(order.id)
        .first<{ id: string; code_encrypted: string }>()
    : null;
  let pickedCodeId = reservedCode?.id ?? null;

  if (!plainCode) {
    if (!reservedCode && Number(order.is_affiliate_order || 0) === 1) {
      throw new SellerGatewayConfigError(
        'AFFILIATE_EXPIRED_CANNOT_AUTO_PICK',
        'Đơn Liên Shop quá hạn cần tạo đơn mới hoặc hoàn tiền.',
        400
      );
    }
    const stockCode =
      reservedCode ??
      (await db
        .prepare(
          "SELECT id, code_encrypted FROM seller_codes WHERE product_id = ? AND seller_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 1"
        )
        .bind(order.product_id, sellerId)
        .first<{ id: string; code_encrypted: string }>());
    if (!stockCode) {
      throw new SellerGatewayConfigError(
        'OUT_OF_STOCK',
        'Kho mã sản phẩm đã hết. Vui lòng nhập mã bù thủ công hoặc đánh dấu hoàn tiền.',
        400
      );
    }
    const { decryptCode } = await import('./marketplace_service');
    if (!env.MARKETPLACE_CODE_KEY || env.MARKETPLACE_CODE_KEY.trim().length < 16) {
      throw new SellerGatewayConfigError(
        'SERVER_MISCONFIGURED',
        'Thiếu khóa MARKETPLACE_CODE_KEY để giải mã tự động.',
        500
      );
    }
    plainCode = await decryptCode(stockCode.code_encrypted, env.MARKETPLACE_CODE_KEY);
    pickedCodeId = stockCode.id;
  }

  const holdUntil = new Date(Date.now() + (Number(order.warranty_hours) || 48) * 3600 * 1000).toISOString();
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
              WHERE id = ? AND seller_id = ? AND deleted_at IS NULL
                AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))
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
              WHERE id = ? AND seller_id = ? AND deleted_at IS NULL
                AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `
      )
      .bind(
        ...(pickedCodeId
          ? [tx.id, sellerId, order.id, sellerId, pickedCodeId, sellerId, order.product_id, order.id]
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
        WHERE id = ? AND seller_id = ? AND deleted_at IS NULL
          AND (status = 'PENDING_PAYMENT' OR (COALESCE(pending_manual_code, 0) = 1 AND status IN ('PENDING_PAYMENT', 'PAID') AND (delivered_code IS NULL OR TRIM(delivered_code) = '')))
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
        note?.trim() || `Chủ shop đã giao mã bù thành công cho giao dịch ${gatewayLabel}.`,
        nowIso,
        tx.id,
        sellerId
      ),
  ];

  if (pickedCodeId) {
    digitalStmts.push(
      db
        .prepare(`
          UPDATE seller_codes SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ?
          WHERE id = ? AND seller_id = ? AND product_id = ? AND deleted_at IS NULL
            AND (status = 'IN_STOCK' OR (status = 'RESERVED' AND order_id = ?))
        `)
        .bind(order.id, nowIso, nowIso, pickedCodeId, sellerId, order.product_id, order.id)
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
              WHERE id = ? AND seller_id = ? AND status = 'PAID' AND COALESCE(pending_manual_code, 0) = 0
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
              WHERE id = ? AND seller_id = ? AND status = 'PAID' AND COALESCE(pending_manual_code, 0) = 0
            )
          ) THEN 1 ELSE json('{"bad_invariant') END AS ok
        `
      )
      .bind(
        ...(pickedCodeId
          ? [tx.id, sellerId, order.id, order.id, sellerId, pickedCodeId, sellerId, order.id]
          : [tx.id, sellerId, order.id, order.id, sellerId])
      )
  );

  await runGuardedBatch(digitalStmts);
  return {
    success: true,
    status: 'RESOLVED_DELIVERED',
    orderId: order.id,
    message: `Đã giao mã bù cho khách hàng và đóng giao dịch ngoại lệ ${gatewayLabel}.`,
  };
}
