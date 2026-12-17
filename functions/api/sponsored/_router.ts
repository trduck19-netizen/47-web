import { verifyMemberAuth } from '../../services/mission_service';
import { assertPlatformWalletEnabled } from '../../services/marketplace_service';
import { enforceUserApiPaymentGuard, parseUserAiWalletPermissions } from '../../services/user_ai_api_service';
import { readJsonBodyWithLimit } from '../../services/security_utils';
import {
  adminCancelCampaignProRata,
  buildSponsoredCorsHeaders,
  checkSponsoredRateLimit,
  getActiveSponsoredSlots,
  getSponsoredGlobalConfig,
  getVietnamDateStr,
  isValidZoneId,
  listSponsoredZones,
  placeOrRaiseAuctionBid,
  previewAdVoucher,
  purchaseFixedSponsoredSlot,
  resolveSponsoredSellerForMember,
  trackSponsoredEvent,
  type SponsoredAdvertiserType,
  type SponsoredZoneId,
} from '../../services/sponsored_slots_service';

export interface SponsoredEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  GEMINI_API_KEY?: string;
  PEPPER_SALT?: string;
}

function makeJsonRes(
  request: Request,
  body: unknown,
  status = 200,
  opts: { cacheControl?: string; allowPublicWildcard?: boolean; extraHeaders?: Record<string, string> } = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildSponsoredCorsHeaders(request, { allowPublicWildcard: Boolean(opts.allowPublicWildcard) }),
      'Cache-Control': opts.cacheControl || 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(opts.extraHeaders || {}),
    },
  });
}

async function computeFingerprint(request: Request): Promise<string> {
  const ip =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';
  const ua = (request.headers.get('user-agent') || '').slice(0, 80);
  const data = new TextEncoder().encode(`${ip}|${ua}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleSponsoredRequest(
  ctx: { request: Request; env: SponsoredEnv },
  segments: string[]
): Promise<Response> {
  const { request, env } = ctx;
  const method = request.method.toUpperCase();
  const sub = segments.join('/').toLowerCase();
  const isPublicReadRoute = method === 'GET' && (sub === 'active' || sub === '' || sub === 'zones');
  const jsonRes = (
    body: unknown,
    status = 200,
    cacheControl = 'no-store',
    extraHeaders?: Record<string, string>
  ) =>
    makeJsonRes(request, body, status, {
      cacheControl,
      allowPublicWildcard: isPublicReadRoute,
      extraHeaders,
    });

  if (method === 'OPTIONS') {
    const isPublicPreflight = sub === 'active' || sub === '' || sub === 'zones';
    return new Response(null, {
      status: 204,
      headers: buildSponsoredCorsHeaders(request, { allowPublicWildcard: isPublicPreflight }),
    });
  }
  if (!env?.DB) return jsonRes({ success: false, error: 'Database unavailable.' }, 503);

  const url = new URL(request.url);

  try {
    // 1. GET /api/sponsored/active — Public Edge-cached active slots for 3 storefront zones
    if (method === 'GET' && (sub === 'active' || sub === '')) {
      const zoneParam = String(url.searchParams.get('zone') || '').trim().toUpperCase();
      const zoneId = isValidZoneId(zoneParam) ? (zoneParam as SponsoredZoneId) : undefined;
      const industryId = String(url.searchParams.get('industry') || '').trim();
      const q = String(url.searchParams.get('q') || '').trim();
      const data = await getActiveSponsoredSlots(env.DB, { zoneId, industryId, q });
      return jsonRes(
        { success: true, ...data },
        200,
        'public, max-age=15, s-maxage=30, stale-while-revalidate=60'
      );
    }

    // 2. GET /api/sponsored/zones — Public pricing catalog, live occupancy & tomorrow's auction top bids
    if (method === 'GET' && sub === 'zones') {
      const config = await getSponsoredGlobalConfig(env.DB);
      const zones = await listSponsoredZones(env.DB);
      const nowIso = new Date().toISOString();
      const tomorrowVn = getVietnamDateStr(1);

      const occRes = await env.DB
        .prepare(
          `SELECT zone_id, COUNT(*) AS active_cnt
           FROM sponsored_campaigns
           WHERE status = 'ACTIVE' AND moderation_status = 'APPROVED' AND (ends_at IS NULL OR ends_at > ?)
           GROUP BY zone_id`
        )
        .bind(nowIso)
        .all<{ zone_id: string; active_cnt: number }>();
      const occMap = new Map((occRes.results || []).map((r) => [r.zone_id, Number(r.active_cnt || 0)]));

      const bidsRes = await env.DB
        .prepare(
          `SELECT zone_id, COUNT(*) AS bids_cnt, MAX(bid_amount_core) AS top_bid_core
           FROM sponsored_auction_bids
           WHERE auction_date = ? AND hold_status = 'HELD'
           GROUP BY zone_id`
        )
        .bind(tomorrowVn)
        .all<{ zone_id: string; bids_cnt: number; top_bid_core: number }>();
      const bidMap = new Map((bidsRes.results || []).map((r) => [r.zone_id, r]));

      return jsonRes(
        {
          success: true,
          config,
          tomorrow_auction_date: tomorrowVn,
          zones: zones.map((z) => {
            const activeSlots = occMap.get(z.zone_id) || 0;
            const bInfo = bidMap.get(z.zone_id);
            return {
              ...z,
              active_slots: activeSlots,
              available_fixed_slots: Math.max(0, z.max_slots - activeSlots),
              tomorrow_bids_count: Number(bInfo?.bids_cnt || 0),
              tomorrow_top_bid_core: Number(bInfo?.top_bid_core || 0),
            };
          }),
        },
        200,
        'public, max-age=15, s-maxage=30'
      );
    }

    // 3. POST /api/sponsored/track — 30-min anti-F5 deduped impression & click tracker + 429 anti-flood rate limit
    if (method === 'POST' && sub === 'track') {
      const fp = await computeFingerprint(request);
      const rl = await checkSponsoredRateLimit(env.DB, `fp:${fp}`, 'SPONSORED_TRACK');
      if (!rl.ok) {
        return jsonRes({ success: false, code: rl.code, error: rl.error }, rl.status, 'no-store', rl.headers);
      }
      const read = await readJsonBodyWithLimit(request, 4096);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data && typeof read.data === 'object' ? read.data : {}) as Record<string, any>;
      const campaignId = String(body.campaign_id || '').trim();
      const eventType = body.event_type === 'click' ? 'click' : 'impression';
      if (!campaignId) return jsonRes({ success: false, error: 'Missing campaign_id.' }, 400);
      const res = await trackSponsoredEvent({
        db: env.DB,
        campaignId,
        eventType,
        actorFingerprint: fp,
      });
      return jsonRes({ success: true, ...res });
    }

    // 4. POST /api/sponsored/vouchers/preview — Preview promotional ad voucher (rate-limited)
    if (method === 'POST' && sub === 'vouchers/preview') {
      const fp = await computeFingerprint(request);
      const rl = await checkSponsoredRateLimit(env.DB, `fp:${fp}`, 'SPONSORED_MUTATE');
      if (!rl.ok) {
        return jsonRes({ success: false, code: rl.code, error: rl.error }, rl.status, 'no-store', rl.headers);
      }
      const read = await readJsonBodyWithLimit(request, 4096);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data && typeof read.data === 'object' ? read.data : {}) as Record<string, any>;
      const advType: SponsoredAdvertiserType =
        body.advertiser_type === 'EXTERNAL_PARTNER' ? 'EXTERNAL_PARTNER' : 'INTERNAL_SHOP';
      const subtotal = Math.max(0, Math.round(Number(body.subtotal_core) || 0));
      let previewSellerId: string | null = null;
      const requestedSellerId = String(request.headers.get('X-Seller-Id') || request.headers.get('x-seller-id') || '').trim() || null;
      const softAuth = await verifyMemberAuth(request, env as any).catch(() => null);
      if (softAuth?.authorized && softAuth.member?.id) {
        const sRes = await resolveSponsoredSellerForMember(env.DB, String(softAuth.member.id), requestedSellerId).catch(() => null);
        previewSellerId = sRes && sRes.ok && sRes.seller?.id ? String(sRes.seller.id) : null;
      }
      const preview = await previewAdVoucher(env.DB, String(body.code || ''), subtotal, advType, previewSellerId);
      if (!preview.ok) {
        return jsonRes({ success: false, code: preview.code, error: preview.error }, preview.code === 'VOUCHER_NOT_OWNED' ? 403 : 400);
      }
      return jsonRes({ success: true, ...preview });
    }

    // ---- AUTHENTICATED MEMBER / SELLER ENDPOINTS BELOW ----
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return jsonRes(
        { success: false, code: 'UNAUTHORIZED', error: 'Please sign in to manage Sponsored Slots.' },
        401
      );
    }
    const memberId = String(auth.member.id);
    const memberEmail = String(auth.member.email || '');
    const requestedSellerId = String(request.headers.get('X-Seller-Id') || request.headers.get('x-seller-id') || '').trim() || null;

    // 5. GET /api/sponsored/my — Member & Seller dashboard snapshot
    if (method === 'GET' && sub === 'my') {
      const config = await getSponsoredGlobalConfig(env.DB);
      const zones = await listSponsoredZones(env.DB);
      const tomorrowVn = getVietnamDateStr(1);

      const memRow = await env.DB
        .prepare('SELECT id, username, display_name, email, balance FROM members WHERE id = ? LIMIT 1')
        .bind(memberId)
        .first<any>();

      const sellerResolved = await resolveSponsoredSellerForMember(env.DB, memberId, requestedSellerId);
      if (!sellerResolved.ok) {
        return jsonRes({ success: false, code: sellerResolved.code, error: sellerResolved.error }, sellerResolved.status);
      }
      const sellerRow = sellerResolved.seller;

      let sellerRiskTier = 'SAFE';
      let sellerProducts: any[] = [];
      if (sellerRow?.id) {
        try {
          const r = await env.DB
            .prepare('SELECT risk_tier FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
            .bind(sellerRow.id)
            .first<{ risk_tier?: string }>();
          if (r?.risk_tier) sellerRiskTier = r.risk_tier;
        } catch {}
        const pRes = await env.DB
          .prepare(
            `SELECT p.id, p.name AS title, p.price_core,
                    CASE
                      WHEN COALESCE(p.is_paused, 0) = 1 THEN 0
                      WHEN (SELECT COUNT(*) FROM seller_codes sc_all WHERE sc_all.product_id = p.id AND sc_all.deleted_at IS NULL) > 0
                        THEN (SELECT COUNT(*) FROM seller_codes sc_in WHERE sc_in.product_id = p.id AND sc_in.status = 'IN_STOCK' AND sc_in.deleted_at IS NULL)
                      ELSE COALESCE(p.stock_quantity, 0)
                    END AS stock_quantity,
                    p.industry_id, p.status, p.cover_url AS image_url
             FROM seller_products p
             WHERE p.seller_id = ? AND p.deleted_at IS NULL AND p.status IN ('APPROVED', 'ACTIVE')
             ORDER BY p.created_at DESC LIMIT 80`
          )
          .bind(sellerRow.id)
          .all<any>();
        sellerProducts = pRes.results || [];
      }

      const campRes = sellerRow?.id
        ? await env.DB
            .prepare(
              `SELECT c.*, p.name AS product_title,
                      CASE
                        WHEN p.id IS NULL THEN NULL
                        WHEN COALESCE(p.is_paused, 0) = 1 THEN 0
                        WHEN (SELECT COUNT(*) FROM seller_codes sc_all WHERE sc_all.product_id = p.id AND sc_all.deleted_at IS NULL) > 0
                          THEN (SELECT COUNT(*) FROM seller_codes sc_in WHERE sc_in.product_id = p.id AND sc_in.status = 'IN_STOCK' AND sc_in.deleted_at IS NULL)
                        ELSE COALESCE(p.stock_quantity, 0)
                      END AS product_stock
               FROM sponsored_campaigns c
               LEFT JOIN seller_products p ON p.id = c.product_id
               WHERE c.owner_member_id = ? OR c.seller_id = ?
               ORDER BY c.created_at DESC LIMIT 60`
            )
            .bind(memberId, sellerRow.id)
            .all<any>()
        : await env.DB
            .prepare(
              `SELECT c.*, p.name AS product_title,
                      CASE
                        WHEN p.id IS NULL THEN NULL
                        WHEN COALESCE(p.is_paused, 0) = 1 THEN 0
                        WHEN (SELECT COUNT(*) FROM seller_codes sc_all WHERE sc_all.product_id = p.id AND sc_all.deleted_at IS NULL) > 0
                          THEN (SELECT COUNT(*) FROM seller_codes sc_in WHERE sc_in.product_id = p.id AND sc_in.status = 'IN_STOCK' AND sc_in.deleted_at IS NULL)
                        ELSE COALESCE(p.stock_quantity, 0)
                      END AS product_stock
               FROM sponsored_campaigns c
               LEFT JOIN seller_products p ON p.id = c.product_id
               WHERE c.owner_member_id = ?
               ORDER BY c.created_at DESC LIMIT 60`
            )
            .bind(memberId)
            .all<any>();

      const bidRes = sellerRow?.id
        ? await env.DB
            .prepare(
              `SELECT * FROM sponsored_auction_bids
               WHERE owner_member_id = ? OR seller_id = ?
               ORDER BY auction_date DESC, created_at DESC LIMIT 40`
            )
            .bind(memberId, sellerRow.id)
            .all<any>()
        : await env.DB
            .prepare(
              `SELECT * FROM sponsored_auction_bids
               WHERE owner_member_id = ?
               ORDER BY auction_date DESC, created_at DESC LIMIT 40`
            )
            .bind(memberId)
            .all<any>();

      // Compute current projected rank for own HELD bids
      const bidsWithRank = [];
      for (const b of bidRes.results || []) {
        let projectedRank = b.rank_final;
        if (b.hold_status === 'HELD') {
          const higher = await env.DB
            .prepare(
              `SELECT COUNT(*) AS cnt FROM sponsored_auction_bids
               WHERE auction_date = ? AND zone_id = ? AND target_industry_id = ? AND hold_status = 'HELD'
                 AND (bid_amount_core > ? OR (bid_amount_core = ? AND created_at < ?))`
            )
            .bind(b.auction_date, b.zone_id, b.target_industry_id, b.bid_amount_core, b.bid_amount_core, b.created_at)
            .first<{ cnt?: number }>();
          projectedRank = Number(higher?.cnt || 0) + 1;
        }
        bidsWithRank.push({ ...b, projected_rank: projectedRank });
      }

      const apiWalletPerms =
        auth.authSource === 'USER_API_KEY'
          ? parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions)
          : null;
      const canViewWallet =
        auth.authSource !== 'USER_API_KEY' ||
        Boolean(apiWalletPerms?.payment_enabled && apiWalletPerms?.wallet_view);

      return jsonRes({
        success: true,
        config,
        tomorrow_auction_date: tomorrowVn,
        zones,
        member: {
          id: memberId,
          display_name: memRow?.display_name || memRow?.username || '',
          email: memRow?.email || memberEmail,
          balance_core: canViewWallet ? Number(memRow?.balance || 0) : null,
          wallet_hidden: !canViewWallet,
        },
        seller: sellerRow
          ? {
              id: sellerRow.id,
              name: sellerRow.name,
              slug: sellerRow.slug,
              status: sellerRow.status,
              fraud_banned: Number(sellerRow.fraud_banned || 0) === 1,
              reputation_score: Number(sellerRow.reputation_score ?? 75),
              risk_tier: sellerRiskTier,
              available_balance_core: canViewWallet ? Number(sellerRow.available_balance_core || 0) : null,
              wallet_hidden: !canViewWallet,
              products: sellerProducts,
            }
          : null,
        campaigns: campRes.results || [],
        bids: bidsWithRank,
      });
    }

    // 6. POST /api/sponsored/purchase — Buy Fixed Package (1/3/7/30d) [Rate-limited 10/h + Idempotency-Key]
    if (method === 'POST' && sub === 'purchase') {
      const read = await readJsonBodyWithLimit(request, 260000);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data && typeof read.data === 'object' ? read.data : {}) as Record<string, any>;
      const rawVoucherCode = String(body.voucher_code || '').trim();
      const advType: SponsoredAdvertiserType =
        body.advertiser_type === 'EXTERNAL_PARTNER' ? 'EXTERNAL_PARTNER' : 'INTERNAL_SHOP';
      const zoneIdRaw = String(body.zone_id || '').trim().toUpperCase();

      // Wave 7.5: 100%-discount PRO voucher (finalCore === 0) bypasses Platform Wallet OFF check
      // because prepareAtomicDebitParts (L909) debits 0 Core from Platform Wallet.
      let isZeroCoreVoucherPurchase = false;
      let callerSellerId: string | null = null;
      if (advType === 'INTERNAL_SHOP') {
        const sRes = await resolveSponsoredSellerForMember(env.DB, memberId, requestedSellerId);
        if (!sRes.ok) {
          return jsonRes({ success: false, code: sRes.code, error: sRes.error }, sRes.status);
        }
        callerSellerId = sRes.seller?.id ? String(sRes.seller.id) : null;
      }
      if (rawVoucherCode && isValidZoneId(zoneIdRaw)) {
        const zones = await listSponsoredZones(env.DB);
        const z = zones.find((item: any) => item.zone_id === zoneIdRaw);
        if (z) {
          const days = [1, 3, 7, 30].includes(Number(body.duration_days || 1)) ? Number(body.duration_days || 1) : 1;
          const discPct = Number((z.package_discounts || {})[String(days)] || 0);
          const grossCore = Math.max(0, Math.round(Number(z.base_daily_core || 0) * days * (1 - discPct / 100)));
          const vCheck = await previewAdVoucher(env.DB, rawVoucherCode, grossCore, advType, callerSellerId).catch(() => null);
          if (vCheck && !vCheck.ok && vCheck.code === 'VOUCHER_NOT_OWNED') {
            return jsonRes({ success: false, code: vCheck.code, error: vCheck.error }, 403);
          }
          if (vCheck && vCheck.ok && vCheck.finalCore === 0) {
            isZeroCoreVoucherPurchase = true;
          }
        }
      }
      if (!isZeroCoreVoucherPurchase) {
        const walletGateRes = await assertPlatformWalletEnabled(env.DB, buildSponsoredCorsHeaders(request));
        if (walletGateRes) return walletGateRes;
      }
      const rl = await checkSponsoredRateLimit(env.DB, `usr:${memberId}`, 'SPONSORED_PURCHASE');
      if (!rl.ok) {
        return jsonRes({ success: false, code: rl.code, error: rl.error }, rl.status, 'no-store', rl.headers);
      }
      const zoneId = zoneIdRaw;
      if (!isValidZoneId(zoneId)) {
        return jsonRes({ success: false, error: 'Invalid ad zone (zone_id).' }, 400);
      }
      const walletSource =
        body.wallet_source === 'SELLER_REVENUE' ? 'SELLER_REVENUE' : 'MEMBER_CORE';
      const idempotencyKey =
        String(request.headers.get('Idempotency-Key') || body.idempotency_key || '').trim() || undefined;

      // Personal User API Payment Guard: purchasing sponsored slots deducts Core Wallet / shop revenue
      let estimatedSpendCore = 0;
      if (auth.authSource === 'USER_API_KEY') {
        const zones = await listSponsoredZones(env.DB);
        const z = zones.find((item: any) => item.zone_id === zoneId);
        if (!z) {
          return jsonRes({ success: false, code: 'ZONE_NOT_FOUND', error: 'Ad zone (zone_id) does not exist or is not configured.' }, 400);
        }
        const days = [1, 3, 7, 30].includes(Number(body.duration_days || 1)) ? Number(body.duration_days || 1) : 1;
        const discPct = Number((z.package_discounts || {})[String(days)] || 0);
        estimatedSpendCore = Math.max(1, Math.round(Number(z.base_daily_core || 0) * days * (1 - discPct / 100)));
        if (body.voucher_code) {
          const vPrev = await previewAdVoucher(env.DB, String(body.voucher_code), estimatedSpendCore, advType, callerSellerId).catch(() => null);
          if (vPrev && vPrev.ok && typeof vPrev.finalCore === 'number') {
            estimatedSpendCore = Math.max(0, Math.round(vPrev.finalCore));
          }
        }
      }
      const payGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
        action: 'wallet_pay',
        requireAutoApprove: true,
        amountCore: estimatedSpendCore,
        endpoint: '/api/sponsored/purchase',
      });
      if (!payGuard.allowed) {
        return jsonRes({ success: false, code: payGuard.code, error: payGuard.error }, payGuard.status || 403);
      }

      let result: Awaited<ReturnType<typeof purchaseFixedSponsoredSlot>>;
      try {
        result = await purchaseFixedSponsoredSlot({
          db: env.DB,
          env,
          memberId,
          memberEmail,
          requestedSellerId,
          advertiserType: advType,
          zoneId,
          targetIndustryId: String(body.target_industry_id || ''),
          productId: body.product_id ? String(body.product_id) : null,
          durationDays: Number(body.duration_days || 1),
          walletSource,
          autoRenew: Boolean(body.auto_renew),
          voucherCode: body.voucher_code ? String(body.voucher_code) : undefined,
          idempotencyKey,
          extTitleVi: body.ext_title_vi,
          extTitleEn: body.ext_title_en,
          extDescVi: body.ext_desc_vi,
          extDescEn: body.ext_desc_en,
          extImageUrl: body.ext_image_url,
          extTargetUrl: body.ext_target_url,
        });
      } catch (err) {
        await payGuard.releaseReservation();
        throw err;
      }
      const canViewBuyWallet =
        auth.authSource !== 'USER_API_KEY' ||
        Boolean(
          parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).payment_enabled &&
            parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).wallet_view
        );
      if (!result.ok) {
        await payGuard.releaseReservation();
        const isBalErr = result.code === 'INSUFFICIENT_CORE_BALANCE' || result.code === 'INSUFFICIENT_SELLER_BALANCE';
        return jsonRes(
          {
            success: false,
            code: result.code,
            error: !canViewBuyWallet && isBalErr ? 'Insufficient balance to purchase this sponsored slot.' : result.error,
          },
          result.code === 'VOUCHER_NOT_OWNED' ? 403 : 400
        );
      }
      if (result.replayed) {
        await payGuard.releaseReservation();
      }
      return jsonRes({
        success: true,
        campaign: result.campaign,
        balance_after: canViewBuyWallet ? result.balanceAfter : null,
        wallet_hidden: !canViewBuyWallet,
      });
    }

    // 7. POST /api/sponsored/bids — Place new or raise existing Daily Auction bid [Rate-limited 30/h + Idempotency-Key]
    if (method === 'POST' && sub === 'bids') {
      const walletGateRes = await assertPlatformWalletEnabled(env.DB, buildSponsoredCorsHeaders(request));
      if (walletGateRes) return walletGateRes;
      const rl = await checkSponsoredRateLimit(env.DB, `usr:${memberId}`, 'SPONSORED_BID');
      if (!rl.ok) {
        return jsonRes({ success: false, code: rl.code, error: rl.error }, rl.status, 'no-store', rl.headers);
      }
      const read = await readJsonBodyWithLimit(request, 260000);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data && typeof read.data === 'object' ? read.data : {}) as Record<string, any>;
      const zoneId = String(body.zone_id || '').trim().toUpperCase();
      if (!isValidZoneId(zoneId)) {
        return jsonRes({ success: false, error: 'Invalid auction zone.' }, 400);
      }
      const advType: SponsoredAdvertiserType =
        body.advertiser_type === 'EXTERNAL_PARTNER' ? 'EXTERNAL_PARTNER' : 'INTERNAL_SHOP';
      const walletSource =
        body.wallet_source === 'SELLER_REVENUE' ? 'SELLER_REVENUE' : 'MEMBER_CORE';
      const idempotencyKey =
        String(request.headers.get('Idempotency-Key') || body.idempotency_key || '').trim() || undefined;

      // Personal User API Payment Guard: placing/raising auction bids deducts Core Wallet
      let bidDeltaCore = Math.max(0, Math.round(Number(body.bid_amount_core || 0)));
      if (auth.authSource === 'USER_API_KEY' && body.existing_bid_id) {
        const oldBid = await env.DB
          .prepare("SELECT bid_amount_core FROM sponsored_auction_bids WHERE id = ? AND owner_member_id = ? AND hold_status = 'HELD' LIMIT 1")
          .bind(String(body.existing_bid_id), memberId)
          .first<{ bid_amount_core?: number }>()
          .catch(() => null);
        if (oldBid && Number(oldBid.bid_amount_core || 0) > 0) {
          bidDeltaCore = Math.max(0, bidDeltaCore - Number(oldBid.bid_amount_core));
        }
      }
      const bidGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
        action: 'wallet_pay',
        requireAutoApprove: true,
        amountCore: bidDeltaCore,
        endpoint: '/api/sponsored/bids',
      });
      if (!bidGuard.allowed) {
        return jsonRes({ success: false, code: bidGuard.code, error: bidGuard.error }, bidGuard.status || 403);
      }

      let result: Awaited<ReturnType<typeof placeOrRaiseAuctionBid>>;
      try {
        result = await placeOrRaiseAuctionBid({
          db: env.DB,
          env,
          memberId,
          memberEmail,
          requestedSellerId,
          advertiserType: advType,
          zoneId,
          targetIndustryId: String(body.target_industry_id || ''),
          productId: body.product_id ? String(body.product_id) : null,
          bidAmountCore: Number(body.bid_amount_core || 0),
          auctionDate: body.auction_date ? String(body.auction_date) : undefined,
          walletSource,
          existingBidId: body.existing_bid_id ? String(body.existing_bid_id) : undefined,
          idempotencyKey,
          extTitleVi: body.ext_title_vi,
          extTitleEn: body.ext_title_en,
          extDescVi: body.ext_desc_vi,
          extDescEn: body.ext_desc_en,
          extImageUrl: body.ext_image_url,
          extTargetUrl: body.ext_target_url,
        });
      } catch (err) {
        await bidGuard.releaseReservation();
        throw err;
      }
      const canViewBidWallet =
        auth.authSource !== 'USER_API_KEY' ||
        Boolean(
          parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).payment_enabled &&
            parseUserAiWalletPermissions(auth.apiKey?.wallet_permissions).wallet_view
        );
      if (!result.ok) {
        await bidGuard.releaseReservation();
        const isBalErr = result.code === 'INSUFFICIENT_CORE_BALANCE' || result.code === 'INSUFFICIENT_SELLER_BALANCE';
        return jsonRes(
          {
            success: false,
            code: result.code,
            error: !canViewBidWallet && isBalErr ? 'Insufficient balance to place this auction bid.' : result.error,
          },
          400
        );
      }
      if (result.replayed) {
        await bidGuard.releaseReservation();
      }
      return jsonRes({
        success: true,
        bid: result.bid,
        campaign: result.campaign,
        projected_rank: result.projectedRank,
        max_slots: result.maxSlots,
        balance_after: canViewBidWallet ? result.balanceAfter : null,
        wallet_hidden: !canViewBidWallet,
      });
    }

    // 8. POST /api/sponsored/campaigns/:id/toggle-renew [Rate-limited 20/h]
    if (method === 'POST' && segments[0] === 'campaigns' && segments[1] && segments[2] === 'toggle-renew') {
      const walletGateRes = await assertPlatformWalletEnabled(env.DB, buildSponsoredCorsHeaders(request));
      if (walletGateRes) return walletGateRes;
      const rl = await checkSponsoredRateLimit(env.DB, `usr:${memberId}`, 'SPONSORED_MUTATE');
      if (!rl.ok) {
        return jsonRes({ success: false, code: rl.code, error: rl.error }, rl.status, 'no-store', rl.headers);
      }
      const campId = segments[1];
      const camp = await env.DB
        .prepare('SELECT id, owner_member_id, seller_id, auto_renew FROM sponsored_campaigns WHERE id = ? LIMIT 1')
        .bind(campId)
        .first<any>();
      let canManageCamp = Boolean(camp && String(camp.owner_member_id) === memberId);
      if (camp && !canManageCamp && camp.seller_id) {
        const sRes = await resolveSponsoredSellerForMember(env.DB, memberId, String(camp.seller_id));
        if (sRes.ok && sRes.seller?.id && String(sRes.seller.id) === String(camp.seller_id)) {
          canManageCamp = true;
        }
      }
      if (!camp || !canManageCamp) {
        return jsonRes({ success: false, error: 'Campaign not found.' }, 404);
      }
      const nextVal = Number(camp.auto_renew) === 1 ? 0 : 1;
      if (nextVal === 1) {
        const renewGuard = await enforceUserApiPaymentGuard(env.DB, auth, {
          action: 'wallet_pay',
          requireAutoApprove: true,
          endpoint: '/api/sponsored/campaigns/toggle-renew',
        });
        if (!renewGuard.allowed) {
          return jsonRes({ success: false, code: renewGuard.code, error: renewGuard.error }, renewGuard.status || 403);
        }
      }
      await env.DB
        .prepare("UPDATE sponsored_campaigns SET auto_renew = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(nextVal, campId)
        .run();
      return jsonRes({ success: true, auto_renew: nextVal === 1 });
    }

    // 9. POST /api/sponsored/campaigns/:id/cancel — Owner/Marketing self-cancel (only while PENDING_REVIEW or SCHEDULED before live) [Rate-limited 20/h]
    if (method === 'POST' && segments[0] === 'campaigns' && segments[1] && segments[2] === 'cancel') {
      const rl = await checkSponsoredRateLimit(env.DB, `usr:${memberId}`, 'SPONSORED_MUTATE');
      if (!rl.ok) {
        return jsonRes({ success: false, code: rl.code, error: rl.error }, rl.status, 'no-store', rl.headers);
      }
      const campId = segments[1];
      const camp = await env.DB
        .prepare('SELECT id, owner_member_id, seller_id, status, moderation_status FROM sponsored_campaigns WHERE id = ? LIMIT 1')
        .bind(campId)
        .first<any>();
      let canManageCamp = Boolean(camp && String(camp.owner_member_id) === memberId);
      if (camp && !canManageCamp && camp.seller_id) {
        const sRes = await resolveSponsoredSellerForMember(env.DB, memberId, String(camp.seller_id));
        if (sRes.ok && sRes.seller?.id && String(sRes.seller.id) === String(camp.seller_id)) {
          canManageCamp = true;
        }
      }
      if (!camp || !canManageCamp) {
        return jsonRes({ success: false, error: 'Campaign not found.' }, 404);
      }
      if (camp.status === 'ACTIVE' || camp.status === 'PAUSED_OOS') {
        return jsonRes(
          {
            success: false,
            code: 'CANNOT_SELF_CANCEL_ACTIVE',
            error: 'Running or out-of-stock paused campaigns cannot be self-cancelled directly; please contact an administrator for pro-rata refund assistance if needed.',
          },
          400
        );
      }
      const res = await adminCancelCampaignProRata({
        db: env.DB,
        campaignId: campId,
        reason: 'Advertiser self-cancelled before going live',
        actor: memberEmail || memberId,
      });
      if (!res.ok) return jsonRes({ success: false, error: res.error }, 400);
      return jsonRes({ success: true, campaign: res.campaign, refunded_core: res.refundedCore });
    }

    return jsonRes({ success: false, error: 'Sponsored API route not found.' }, 404);
  } catch (err: any) {
    return jsonRes(
      { success: false, error: err?.message || 'Error processing Sponsored Slots.' },
      500
    );
  }
}
