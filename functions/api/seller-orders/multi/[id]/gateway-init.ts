import { checkAndExpireSellerOrdersD1 } from '../../../../services/d1_service';
import { getMarketplaceConfig, readPlatformWalletEnabledStrict } from '../../../../services/marketplace_service';
import { verifyMemberAuth } from '../../../../services/mission_service';
import { enforceUserApiPaymentGuard } from '../../../../services/user_ai_api_service';
import { SellerGatewayConfigError } from '../../../../services/seller_gateway_shared';
import {
  SellerMomoConfigRow,
  createMomoPaymentSession,
  ensureSellerMomoSchema,
  evaluateSellerMomoEligibility,
} from '../../../../services/seller_momo_service';
import {
  SellerSepayConfigRow,
  ensureSellerSepaySchema,
  evaluateSellerQrEligibility,
  generateShopQrGroupCode,
} from '../../../../services/seller_sepay_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/seller-orders/multi/:id/gateway-init
 * Khởi tạo phiên thanh toán cổng trực tiếp của từng Gian hàng (Đợt 1: MOMO).
 * - Chặn tuyệt đối nếu đơn đã áp dụng Mã Sàn (chỉ chấp nhận tối đa 1 Mã Shop).
 * - Khi MoMo lỗi kết nối hoặc bị khóa, trả về `fallback_methods` (`CORE`, `QR_SEPAY`) để khách không bị kẹt đơn.
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { params, request, env } = context;
  const orderId = String(params?.id || '').trim();

  let walletEnabled = false;
  try {
    if (!orderId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu mã đơn hàng.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    walletEnabled = (await readPlatformWalletEnabledStrict(env.DB)).enabled;
    await ensureSellerSepaySchema(env.DB);
    await ensureSellerMomoSchema(env.DB);
    await checkAndExpireSellerOrdersD1(env.DB, orderId);

    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Vui lòng đăng nhập để tiếp tục thanh toán.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const depositGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
      action: 'wallet_deposit',
      endpoint: '/api/seller-orders/multi/gateway-init',
    });
    if (!depositGuard.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          code: depositGuard.code || 'PAYMENT_PERMISSION_DISABLED',
          error: depositGuard.error,
        }),
        { status: depositGuard.status || 403, headers: CORS_HEADERS }
      );
    }

    const parentOrder = await env.DB.prepare(
      'SELECT * FROM seller_parent_orders WHERE (id = ? OR parent_order_code = ?) AND deleted_at IS NULL LIMIT 1'
    )
      .bind(orderId, orderId)
      .first<any>();

    if (!parentOrder) {
      return new Response(
        JSON.stringify({ success: false, error: 'Không tìm thấy đơn hàng.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.buyer_member_id !== auth.member.id) {
      return new Response(
        JSON.stringify({ success: false, error: 'Bạn không có quyền khởi tạo thanh toán cho đơn hàng này.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'PAYING_CORE') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_PAYMENT_IN_PROGRESS',
          error: 'Đơn hàng đang được xử lý thanh toán bằng Ví Core, không thể mở cổng thanh toán khác cùng lúc.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.status === 'EXPIRED' || (parentOrder.expires_at && new Date(parentOrder.expires_at).getTime() <= Date.now())) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'ORDER_EXPIRED',
          error: 'Đơn hàng đã quá hạn giữ chỗ 15 phút. Vui lòng tạo đơn hàng mới.',
        }),
        { status: 410, headers: CORS_HEADERS }
      );
    }

    if (parentOrder.platform_voucher_code || Number(parentOrder.platform_discount_core || 0) > 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'DIRECT_GATEWAY_PLATFORM_VOUCHER_NOT_ALLOWED',
          error: 'Cổng thanh toán MoMo trực tiếp gian hàng chỉ hỗ trợ Mã Gian Hàng (Shop), không áp dụng kèm Mã Sàn. Vui lòng dùng Ví Core.',
          fallback_methods: walletEnabled ? ['CORE'] : [],
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const gateway = String(body.gateway || 'MOMO').toUpperCase().trim();
    const targetSellerId = String(body.seller_id || '').trim();

    if (gateway !== 'MOMO') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'UNSUPPORTED_GATEWAY',
          error: `Cổng thanh toán "${gateway}" chưa kích hoạt ở phiên bản hiện tại (chỉ hỗ trợ MOMO).`,
          fallback_methods: walletEnabled ? ['CORE', 'QR_SEPAY'] : ['QR_SEPAY'],
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const pendingRes = await env.DB.prepare(`
      SELECT so.*, s.name AS seller_name, s.owner_member_id
      FROM seller_orders so
      LEFT JOIN sellers s ON s.id = so.seller_id
      WHERE so.parent_order_id = ?
        AND so.status = 'PENDING_PAYMENT'
        AND so.deleted_at IS NULL
        ${targetSellerId ? 'AND so.seller_id = ?' : ''}
      ORDER BY so.created_at ASC
    `)
      .bind(...(targetSellerId ? [parentOrder.id, targetSellerId] : [parentOrder.id]))
      .all<any>();

    const pendingChildren = pendingRes?.results || [];
    if (pendingChildren.length === 0) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'NO_PENDING_SHOP_ITEMS',
          error: 'Nhóm đơn hàng này đã hoàn tất thanh toán hoặc không còn món chờ xử lý.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const distinctSellers = Array.from(new Set(pendingChildren.map((c: any) => String(c.seller_id))));
    if (distinctSellers.length > 1) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'SELLER_ID_REQUIRED',
          error: 'Đơn hàng gồm nhiều gian hàng; vui lòng chỉ định seller_id cho nhóm muốn thanh toán MoMo.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const sellerId = distinctSellers[0];
    const [momoCfg, sepayCfg, mConfig] = await Promise.all([
      env.DB.prepare('SELECT * FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerMomoConfigRow>(),
      env.DB.prepare('SELECT * FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerSepayConfigRow>(),
      getMarketplaceConfig(env.DB),
    ]);

    const affiliateReservesToAdd: Array<{ childId: string; addReserve: number; totalReserve: number }> = [];
    let missingWholesaleTotal = 0;
    let hasAffiliateChildren = false;
    for (const c of pendingChildren) {
      if (Number(c.is_affiliate_order || 0) === 1) {
        hasAffiliateChildren = true;
        let needed = 0;
        if (c.affiliate_breakdown) {
          try {
            const parsedSplit = JSON.parse(String(c.affiliate_breakdown));
            needed = Math.max(0, Math.round(Number(parsedSplit?.supplierPayout || 0)));
          } catch {}
        }
        const alreadyReserved = Math.max(0, Math.round(Number(c.affiliate_wholesale_reserved_core || 0)));
        const delta = Math.max(0, needed - alreadyReserved);
        if (delta > 0) {
          missingWholesaleTotal += delta;
          affiliateReservesToAdd.push({
            childId: String(c.id),
            addReserve: delta,
            totalReserve: alreadyReserved + delta,
          });
        }
      }
    }

    if (!walletEnabled && hasAffiliateChildren) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'AFFILIATE_REQUIRES_PLATFORM_WALLET',
          error: 'Đơn hàng bán lại liên shop yêu cầu Ví Sàn đang hoạt động.',
          error_en: 'Inter-shop affiliate orders require the platform wallet to be enabled.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const sellerOwnerMemberId = String(pendingChildren[0]?.owner_member_id || '').trim();
    const ownerRow =
      hasAffiliateChildren && missingWholesaleTotal > 0 && sellerOwnerMemberId
        ? await env.DB.prepare('SELECT balance FROM members WHERE id = ? LIMIT 1')
            .bind(sellerOwnerMemberId)
            .first<{ balance?: number }>()
        : null;
    const resellerOwnerBalance = Number(ownerRow?.balance || 0);

    const fallbackMethods: Array<'CORE' | 'QR_SEPAY'> = walletEnabled ? ['CORE'] : [];
    if (evaluateSellerQrEligibility({ sepayConfig: sepayCfg || null, marketplaceConfig: mConfig }).eligible) {
      fallbackMethods.push('QR_SEPAY');
    }

    const momoElig = evaluateSellerMomoEligibility({
      momoConfig: momoCfg || null,
      marketplaceConfig: mConfig,
      isAffiliate: hasAffiliateChildren,
      wholesaleNeededCore: missingWholesaleTotal,
      sellerOwnerCoreBalance: resellerOwnerBalance,
    });

    if (!momoElig.eligible || !momoCfg) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MOMO_INELIGIBLE',
          error: momoElig.reason || 'Gian hàng chưa bật cổng MoMo trực tiếp.',
          fallback_methods: fallbackMethods,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const totalAmountVnd = pendingChildren.reduce(
      (sum: number, c: any) => sum + Math.max(0, Math.round(Number(c.price_core || 0))),
      0
    );

    if (totalAmountVnd < 1000) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MOMO_MIN_AMOUNT',
          error: walletEnabled
            ? 'MoMo yêu cầu giá trị giao dịch tối thiểu 1.000đ. Vui lòng chọn Ví Core cho đơn giá trị nhỏ.'
            : 'MoMo yêu cầu giá trị giao dịch tối thiểu 1.000đ. Vui lòng chọn QR SePay hoặc đơn từ 1.000đ trở lên.',
          fallback_methods: fallbackMethods,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    const sessionKey = `${parentOrder.id}:${sellerId}`;
    const existingSession = await env.DB.prepare(`
      SELECT order_ref, amount_vnd, pay_url, qr_code_url, deeplink, request_id, expires_at
      FROM seller_momo_payment_sessions
      WHERE session_key = ? AND amount_vnd = ? AND expires_at > ?
      LIMIT 1
    `)
      .bind(sessionKey, totalAmountVnd, nowIso)
      .first<any>()
      .catch(() => null);

    if (existingSession?.pay_url) {
      return new Response(
        JSON.stringify({
          success: true,
          reused: true,
          gateway: 'MOMO',
          seller_id: sellerId,
          order_ref: existingSession.order_ref,
          parent_order_id: parentOrder.id,
          amount_vnd: totalAmountVnd,
          pay_url: existingSession.pay_url,
          qr_code_url: existingSession.qr_code_url || null,
          deeplink: existingSession.deeplink || null,
          request_id: existingSession.request_id || null,
          fallback_methods: fallbackMethods,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const groupRef = String(
      pendingChildren.find((c: any) => c.shop_qr_group_code)?.shop_qr_group_code ||
        generateShopQrGroupCode(Date.now())
    )
      .trim()
      .toUpperCase();

    if (missingWholesaleTotal > 0) {
      if (!sellerOwnerMemberId) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MOMO_INELIGIBLE',
            error: 'Không xác định được Ví Core chủ shop để tạm giữ vốn sỉ đơn liên kết.',
            fallback_methods: fallbackMethods,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const reserveBatch: D1PreparedStatement[] = [
        env.DB.prepare(`
          SELECT CASE
            WHEN EXISTS (SELECT 1 FROM members WHERE id = ? AND balance >= ?)
             AND NOT EXISTS (
               SELECT 1 FROM seller_orders
               WHERE parent_order_id = ? AND seller_id = ? AND status != 'PENDING_PAYMENT' AND deleted_at IS NULL
             )
            THEN 1
            ELSE json('{"bad_momo_reserve_invariant')
          END
        `).bind(sellerOwnerMemberId, missingWholesaleTotal, parentOrder.id, sellerId),
        env.DB.prepare(`
          UPDATE members
          SET balance = balance - ?, updated_at = ?
          WHERE id = ? AND balance >= ?
        `).bind(missingWholesaleTotal, nowIso, sellerOwnerMemberId, missingWholesaleTotal),
        env.DB.prepare(`
          UPDATE seller_orders
          SET shop_qr_group_code = ?,
              payment_method = 'MOMO_DIRECT',
              payment_channel = 'DIRECT_MOMO',
              updated_at = ?
          WHERE parent_order_id = ? AND seller_id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
        `).bind(groupRef, nowIso, parentOrder.id, sellerId),
      ];
      for (const itemRes of affiliateReservesToAdd) {
        reserveBatch.push(
          env.DB.prepare(`
            UPDATE seller_orders
            SET affiliate_wholesale_reserved_core = ?, updated_at = ?
            WHERE id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
          `).bind(itemRes.totalReserve, nowIso, itemRes.childId)
        );
      }
      try {
        await env.DB.batch(reserveBatch);
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'AFFILIATE_WHOLESALE_RACE_CONFLICT',
            error: 'Ví Core chủ gian hàng không đủ hạn mức ứng vốn sỉ khi chuyển sang cổng MoMo.',
            fallback_methods: fallbackMethods,
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
    } else {
      await env.DB.prepare(`
        UPDATE seller_orders
        SET shop_qr_group_code = ?,
            payment_method = 'MOMO_DIRECT',
            payment_channel = 'DIRECT_MOMO',
            updated_at = ?
        WHERE parent_order_id = ? AND seller_id = ? AND status = 'PENDING_PAYMENT' AND deleted_at IS NULL
      `)
        .bind(groupRef, nowIso, parentOrder.id, sellerId)
        .run();
    }

    const origin = new URL(request.url).origin;
    const rawRedirect = typeof body.redirect_url === 'string' && body.redirect_url.startsWith(origin)
      ? body.redirect_url
      : `${origin}/?gateway_return=momo&order_id=${encodeURIComponent(parentOrder.id)}&seller_id=${encodeURIComponent(sellerId)}`;
    const ipnUrl = `${origin}/api/webhooks/momo/seller/${encodeURIComponent(sellerId)}`;
    const sellerName = String(pendingChildren[0]?.seller_name || 'Gian hang Universal Mall').slice(0, 48);

    const session = await createMomoPaymentSession({
      cfg: momoCfg,
      secretKeyMaster: env.MARKETPLACE_CODE_KEY,
      orderId: groupRef,
      amountVnd: totalAmountVnd,
      orderInfo: `Thanh toan don ${groupRef} - ${sellerName}`,
      redirectUrl: rawRedirect,
      ipnUrl,
      extraData: btoa(JSON.stringify({ parent_order_id: parentOrder.id, seller_id: sellerId })),
    });

    if (!session.success || !session.payUrl) {
      if (missingWholesaleTotal > 0 && sellerOwnerMemberId) {
        const rbBatch: D1PreparedStatement[] = [
          env.DB.prepare('UPDATE members SET balance = balance + ?, updated_at = ? WHERE id = ?')
            .bind(missingWholesaleTotal, nowIso, sellerOwnerMemberId),
        ];
        for (const itemRes of affiliateReservesToAdd) {
          rbBatch.push(
            env.DB.prepare(
              walletEnabled
                ? `
              UPDATE seller_orders
              SET affiliate_wholesale_reserved_core = MAX(0, affiliate_wholesale_reserved_core - ?),
                  payment_method = 'CORE',
                  payment_channel = 'CORE',
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT'
            `
                : `
              UPDATE seller_orders
              SET affiliate_wholesale_reserved_core = MAX(0, affiliate_wholesale_reserved_core - ?),
                  payment_method = 'MOMO_DIRECT',
                  payment_channel = 'DIRECT_MOMO',
                  updated_at = ?
              WHERE id = ? AND status = 'PENDING_PAYMENT'
            `
            ).bind(itemRes.addReserve, nowIso, itemRes.childId)
          );
        }
        await env.DB.batch(rbBatch).catch(() => {});
      }
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MOMO_GATEWAY_UNAVAILABLE',
          error:
            session.message ||
            (walletEnabled
              ? 'Cổng MoMo hiện không phản hồi. Bạn có thể chuyển sang Ví Core hoặc QR SePay.'
              : 'Cổng MoMo hiện không phản hồi. Bạn có thể thử lại hoặc chuyển sang QR SePay nếu gian hàng hỗ trợ.'),
          result_code: session.resultCode,
          gateway_diagnostics: session.upstreamDiagnostics || undefined,
          fallback_methods: fallbackMethods,
          order_ref: groupRef,
        }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    const minOrderExpiryMs = pendingChildren
      .map((c: any) => (c.expires_at ? Date.parse(String(c.expires_at)) : NaN))
      .filter((ms: number) => Number.isFinite(ms) && ms > Date.now())
      .reduce((min: number, cur: number) => Math.min(min, cur), Date.now() + 15 * 60 * 1000);
    const sessionExpiresIso = new Date(minOrderExpiryMs).toISOString();

    await env.DB.prepare(`
      INSERT INTO seller_momo_payment_sessions (
        session_key, parent_order_id, seller_id, order_ref, amount_vnd,
        pay_url, qr_code_url, deeplink, request_id, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_key) DO UPDATE SET
        order_ref = excluded.order_ref,
        amount_vnd = excluded.amount_vnd,
        pay_url = excluded.pay_url,
        qr_code_url = excluded.qr_code_url,
        deeplink = excluded.deeplink,
        request_id = excluded.request_id,
        expires_at = excluded.expires_at,
        created_at = excluded.created_at
    `)
      .bind(
        sessionKey,
        parentOrder.id,
        sellerId,
        groupRef,
        totalAmountVnd,
        session.payUrl,
        session.qrCodeUrl || null,
        session.deeplink || null,
        session.requestId || null,
        sessionExpiresIso,
        nowIso
      )
      .run()
      .catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        reused: false,
        gateway: 'MOMO',
        seller_id: sellerId,
        order_ref: groupRef,
        parent_order_id: parentOrder.id,
        amount_vnd: totalAmountVnd,
        pay_url: session.payUrl,
        qr_code_url: session.qrCodeUrl || null,
        deeplink: session.deeplink || null,
        request_id: session.requestId || null,
        fallback_methods: fallbackMethods,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 500, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Lỗi khởi tạo phiên thanh toán MoMo.',
        fallback_methods: walletEnabled ? ['CORE', 'QR_SEPAY'] : ['QR_SEPAY'],
      }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
