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
      currencyRule: '1 VND = 1 VND (Trực tiếp tiền VNĐ Sàn Universal Mall)',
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
    const rawMemberName = member?.display_name || member?.username || member?.displayName || 'Thành viên';
    const maskedName = rawMemberName.length > 3
      ? `${rawMemberName.slice(0, 2)}***${rawMemberName.slice(-1)}`
      : `${rawMemberName.slice(0, 1)}**`;
    hub.events.unshift({
      id: `dep_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      type: 'DEPOSIT_WALLET',
      title: 'Nạp tiền ví thành công',
      message: `${maskedName} vừa nạp thành công ${amount.toLocaleString('vi-VN')}đ (+${creditedCore} Core)`,
      timeAgo: 'vừa xong',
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
        JSON.stringify({ success: false, error: 'Database Cloudflare D1 (env.DB) chưa được kích hoạt.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // 1. Nạp cấu hình xác thực dành riêng cho SePay Webhook TRƯỚC KHI đọc body hay ghi D1
    // Tuyệt đối không dùng ADMIN_SYNC_SECRET làm khóa dự phòng cho webhook công khai.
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
            error: 'Không thể đọc cấu hình SePay từ D1. Vui lòng thử lại.',
          }),
          { status: 503, headers: CORS_HEADERS }
        );
      }
    }

    // Fail-closed: nếu chưa cấu hình khóa bí mật SePay -> từ chối 503 trước khi đọc body / ghi D1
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
          error: 'SePay Webhook chưa được cấu hình khóa xác thực trên máy chủ.',
        }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    // 2. Xác thực header chuẩn SePay TRƯỚC KHI đọc JSON body và dùng duy nhất so sánh hằng thời gian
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
      // Chặn toàn bộ ghi D1 (sepay_transactions, orders, wallet_transactions, system_settings)
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SEPAY_WEBHOOK_UNAUTHORIZED',
          error: 'Unauthorized: SePay Webhook yêu cầu API Key chính xác. Truy cập bị từ chối.',
        }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    // 3. Chỉ đọc body có giới hạn byte và kiểm schema sau khi xác thực đạt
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

    // 4. Phân tích tham số chuẩn của SePay Webhook
    const transactionId = String(
      payload.id || payload.transactionId || payload.transaction_id || payload.referenceCode || payload.code || ''
    ).trim();
    const amount = Math.round(Number(payload.transferAmount || payload.transfer_amount || payload.amount || payload.amount_in || 0));
    const content = String(payload.content || payload.transaction_content || payload.description || payload.memo || '').trim();
    const gateway = String(payload.gateway || payload.bank_brand_name || payload.bank || 'Bank-Auto').trim();
    const accountNumber = String(payload.accountNumber || payload.account_number || payload.subAccount || payload.sub_account || '').trim();
    const transferType = String(payload.transferType || payload.transfer_type || 'in').toLowerCase();

    // 3. Chỉ nhận tiền vào (transferType == 'in') và amount > 0
    if (transferType !== 'in' || amount <= 0) {
      return new Response(
        JSON.stringify({ success: true, message: 'Bỏ qua giao dịch tiền ra hoặc số tiền bằng 0.' }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (!transactionId) {
      return new Response(
        JSON.stringify({ success: false, message: 'Thiếu mã định danh giao dịch (transaction_id).' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 3b. Đối chiếu STK nhận với cấu hình wcg_admin_sepay_v4.accountNumber nếu đã cấu hình (HIGH-04)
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
          note: `ACCOUNT_MISMATCH: STK nhận "${accountNumber}" không khớp STK nhận của Sàn (${configuredAccountNumber}). Không cộng tiền.`,
          action: 'SEPAY_EXCEPTION',
        });
        return new Response(
          JSON.stringify({
            success: true,
            status: 'ACCOUNT_MISMATCH',
            message: 'Số tài khoản nhận trong webhook không khớp cấu hình tài khoản của Sàn. Đã ghi nhận ngoại lệ.',
            transactionId,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 4. Kiểm tra Idempotency trước khi xử lý (nếu transaction_id đã tồn tại)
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
          message: `Giao dịch ${transactionId} đã được xử lý trước đó. Bỏ qua cộng tiền lần 2 để đảm bảo Idempotency.`,
          transactionId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 4a. Fail-Closed Platform Wallet Kill-Switch:
    // Khi Ví Sàn TẮT, tuyệt đối KHÔNG cộng balance / tạo escrow / chốt đơn Platform QR; ghi nhận audit trail để đối soát hoàn thủ công.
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
          message: 'Ví Sàn hiện đang tạm tắt. Giao dịch đã được ghi nhận an toàn để đối soát hoàn thủ công.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const cleanContent = content.replace(/\u00a0/g, ' ').trim();

    // 4b. Kiểm tra xem giao dịch có phải là thanh toán ĐƠN HÀNG TRỰC TIẾP (Direct QR Order) hay không
    // Cú pháp: UM ORD-QR-... hoặc ORD-QR-... hoặc UNIMALL ORD-... hoặc WCG ORD-... hoặc CGM-...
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
        // TÌNH HUỐNG 1: Đơn hàng đã hoàn tất trước đó (Khách chuyển trùng / chuyển lần 2)
        // Quy tắc: 1 lần thanh toán chỉ giao 1 mã. Không giao mã lần 2, ghi nhận FAILED/DUPLICATE_PAYMENT để admin xử lý thủ công.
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
            note: `DUPLICATE_PAYMENT: Đơn hàng ${matchedOrder.id} đã hoàn tất trước đó, khách chuyển tiền lần 2 (+${amount.toLocaleString('vi-VN')}đ). Không giao thêm mã. Chờ admin xử lý.`,
            action: 'SEPAY_DUPLICATE_PAYMENT',
          });

          return new Response(
            JSON.stringify({
              success: true,
              status: 'DUPLICATE_PAYMENT',
              message: `Đơn hàng ${matchedOrder.id} đã hoàn tất trước đó. Không giao thêm mã. Ghi nhận giao dịch lần 2 để quản trị viên xử lý thủ công.`,
              transactionId,
              orderId: matchedOrder.id,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }

        // TÌNH HUỐNG 2: Đơn hàng đã hết hạn (> 15 phút) hoặc đã bị hủy
        // Quy tắc: Không giao mã (vì mã đã được trả về kho hoặc bán cho người khác), ghi nhận EXPIRED_PAYMENT để admin xử lý thủ công.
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
            note: `EXPIRED_PAYMENT: Khách chuyển tiền (+${amount.toLocaleString('vi-VN')}đ) sau khi đơn hàng ${matchedOrder.id} đã hết hạn 15 phút (mã đã trả về kho). Không giao mã. Chờ admin xử lý.`,
            action: 'SEPAY_EXPIRED_PAYMENT',
          });

          return new Response(
            JSON.stringify({
              success: true,
              status: 'EXPIRED_PAYMENT',
              message: `Đơn hàng ${matchedOrder.id} đã hết hạn (quá 15 phút). Không giao mã. Đã ghi nhận khoản tiền để quản trị viên xử lý thủ công.`,
              transactionId,
              orderId: matchedOrder.id,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }

        // TÌNH HUỐNG 3: Chuyển thiếu tiền
        // Quy tắc: Không hoàn tất đơn, không giao mã, ghi nhận UNDERPAID để quản trị viên xử lý thủ công.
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
            note: `UNDERPAID: Chuyển thiếu tiền cho đơn ${matchedOrder.id} (nhận ${amount.toLocaleString('vi-VN')}đ, cần ${requiredAmount.toLocaleString('vi-VN')}đ). Không giao mã. Chờ admin xử lý.`,
            action: 'SEPAY_UNDERPAID',
          });

          return new Response(
            JSON.stringify({
              success: true,
              status: 'UNDERPAID',
              message: `Số tiền chuyển (${amount.toLocaleString('vi-VN')}đ) không đủ đơn hàng (${requiredAmount.toLocaleString('vi-VN')}đ). Đã ghi nhận để quản trị viên xử lý thủ công.`,
              transactionId,
              orderId: matchedOrder.id,
              received: amount,
              required: requiredAmount,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }

        // TÌNH HUỐNG 4: Chuyển đúng tiền, đúng hạn
        // Quy tắc: Hoàn tất đơn, giao mã ngay vào kho khách, số dư Core không đổi.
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
              message: `Thanh toán đơn hàng QR thành công! Đã giao ${completeResult.deliveredCodes?.length || 1} mã quà tặng cho khách.`,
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
              message: `Không thể hoàn tất đơn hàng QR: ${completeResult.reason}`,
              transactionId,
              orderId: matchedOrder.id,
            }),
            { status: 200, headers: CORS_HEADERS }
          );
        }
      }
    }

    // 4c. ĐÓNG NHÁNH LEGACY: Tuyệt đối không tất toán đơn sàn seller_orders qua webhook Sàn (HIGH-04)
    // Mọi đơn gian hàng chỉ được thanh toán bằng Ví Core (pay-core) hoặc Webhook SePay riêng của gian hàng.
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
          note: `LEGACY_SELLER_ORDER_CLOSED: Giao dịch gửi vào STK Sàn kèm mã đơn gian hàng ${orderCode} (+${amount.toLocaleString('vi-VN')}đ). Đã đóng luồng tất toán legacy; chờ quản trị viên đối soát thủ công.`,
          action: 'SEPAY_EXCEPTION',
        });
        return new Response(
          JSON.stringify({
            success: true,
            status: 'LEGACY_SELLER_ORDER_CLOSED',
            message: `Luồng tất toán đơn gian hàng ${orderCode} qua Webhook Sàn đã đóng; giao dịch đã được ghi nhận đối soát thủ công.`,
            transactionId,
            orderId: matchedSellerOrder.id,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 5. Trích xuất tài khoản thành viên từ nội dung chuyển khoản (Luồng nạp Core ví truyền thống)
    // Cú pháp chuẩn: WCG <mã thành viên>
    const escapedPrefix = configuredPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRegex = new RegExp(`(?:^|\\s|[^A-Za-z0-9])${escapedPrefix}\\s+([A-Za-z0-9_\\-\\.\\@]+)`, 'i');
    const fallbackPrefixRegex = new RegExp(`(?:^|\\s|[^A-Za-z0-9])${escapedPrefix}\\s*([A-Za-z0-9_\\-\\.\\@]+)`, 'i');
    const prefixMatch = cleanContent.match(prefixRegex) || cleanContent.match(fallbackPrefixRegex);
    let rawTarget = prefixMatch ? prefixMatch[1].trim() : '';

    // Dự phòng 1: Nếu người dùng ghi trực tiếp mã người dùng usr... mà quên tiền tố WCG
    if (!rawTarget) {
      const directIdMatch = cleanContent.match(/\b(usr[A-Za-z0-9_-]+)\b/i);
      if (directIdMatch) {
        rawTarget = directIdMatch[1].trim();
      }
    }

    // Loại bỏ dấu câu ở cuối nếu app ngân hàng tự đính kèm
    rawTarget = rawTarget.replace(/[.,;:!?]+$/, '').trim();

    let matchedMember: any = null;

    if (rawTarget) {
      // Tra cứu trực tiếp trên các cột có index (id PRIMARY KEY, username, email)
      matchedMember = await env.DB.prepare(`
        SELECT id, username, display_name, email, role, balance, status
        FROM members
        WHERE id = ? COLLATE NOCASE OR username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE
        LIMIT 1
      `).bind(rawTarget, rawTarget, rawTarget).first<any>();

      // Hỗ trợ trường hợp app ngân hàng lọc bỏ ký tự đặc biệt / dấu gạch dưới / gạch ngang
      // (VD: TPBank, Vietcombank chuyển "usr_1790773913476_ne01" thành "usr1790773913476ne01")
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

    // Đã xóa Dự phòng 2 (SELECT * FROM members full-table scan — HIGH-04) để chống D1 rows-read & ghi nhầm tài khoản.
    // Không khớp chính xác mã thành viên qua truy vấn có index -> Lưu trạng thái FAILED (đối soát thủ công).
    if (!matchedMember) {
      const unmatchedNote = `UNMATCHED: Không khớp tài khoản thành viên từ nội dung "${content}" (rawTarget="${rawTarget}")`;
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
          message: `Giao dịch ${transactionId} đã được ghi nhận nhưng không khớp cú pháp "${configuredPrefix} <mã thành viên>" hoặc không tìm thấy tài khoản (nội dung: "${content}"). Đã lưu vào hệ thống để admin duyệt nạp thủ công.`,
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
          message: 'Tài khoản người dùng đã bị khóa. Không thể tự động cộng tiền.',
          transactionId,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 6. Tính toán số tiền quy đổi (1 VND = 1 Core hoặc theo tỷ lệ cấu hình admin)
    const creditedCore = Math.round(amount * autoCreditRatio);
    const txId = `TX-DEP-${transactionId}`;
    const manualOverrideTxId = `TX-MANUAL-${transactionId}`;

    // 7. Thực thi ACID Transaction Batch chuẩn fail-closed trên Cloudflare D1 (giống admin/sepay-credit.ts)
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
        `Nạp tiền tự động SePay #${transactionId}`,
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

      // Lấy số dư mới sau khi cộng
      const updatedMem = await env.DB.prepare('SELECT balance FROM members WHERE id = ?').bind(matchedMember.id).first<any>();
      const newBalance = updatedMem ? Number(updatedMem.balance) : Number(matchedMember.balance || 0) + creditedCore;

      // Broadcast sự kiện người dùng thật cho Marketing FOMO Toast (không ghi tốn quota KV)
      await broadcastRealDepositToHub(env, matchedMember, amount, creditedCore);

      return new Response(
        JSON.stringify({
          success: true,
          status: 'SUCCESS',
          message: `Nạp tiền thành công! Đã cộng +${creditedCore.toLocaleString('vi-VN')} Core cho ${matchedMember.display_name || matchedMember.username}.`,
          transactionId,
          creditedCore,
          newBalance,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (batchErr: any) {
      const msg = batchErr?.message || String(batchErr);

      // Bắt chính xác mã lỗi UNIQUE constraint hoặc invariant để đảm bảo Idempotency chuẩn cấp sản xuất
      if (
        /bad_sepay_dup_invariant|malformed JSON|SQLITE_CONSTRAINT_UNIQUE|UNIQUE constraint failed: sepay_transactions\.transaction_id|UNIQUE constraint failed: wallet_transactions\.id/i.test(msg) ||
        (msg.includes('UNIQUE') && msg.includes('sepay_transactions'))
      ) {
        return new Response(
          JSON.stringify({
            success: true,
            status: 'DUPLICATE_IDEMPOTENT',
            message: `Giao dịch ${transactionId} đã được xử lý trước đó. Bỏ qua cộng tiền lần 2 để đảm bảo Idempotency.`,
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
        error: 'Lỗi máy chủ khi xử lý webhook: ' + (err?.message || String(err)),
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
