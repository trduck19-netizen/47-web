import { verifyAdminAuth } from '../../../services/mission_service';
import { logAdminAudit } from '../../../services/d1_service';
import { readJsonBodyWithLimit } from '../../../services/security_utils';
import { hasGeminiKeyConfigured } from '../../../services/gemini_ai_service';
import {
  adminCancelCampaignProRata,
  adminForfeitCampaign,
  adminGrantFreeSlot,
  adminReviewCampaign,
  buildSponsoredCorsHeaders,
  getSponsoredGlobalConfig,
  getVietnamDateStr,
  isValidZoneId,
  listSponsoredZones,
  runSponsoredContentModeration,
  saveSponsoredGlobalConfig,
  settleDailyAuctions,
  syncOosPauseAndAutoRenew,
  updateSponsoredZone,
  type SponsoredAdvertiserType,
  type SponsoredZoneId,
} from '../../../services/sponsored_slots_service';

export interface AdminSponsoredEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  GEMINI_API_KEY?: string;
  PEPPER_SALT?: string;
}

const ADMIN_CORS_HEADERS_LIST = 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key';

export async function handleAdminSponsoredRequest(
  ctx: { request: Request; env: AdminSponsoredEnv },
  segments: string[]
): Promise<Response> {
  const { request, env } = ctx;
  const method = request.method.toUpperCase();
  const cors = buildSponsoredCorsHeaders(request, {
    allowPublicWildcard: false,
    headers: ADMIN_CORS_HEADERS_LIST,
  });
  const jsonRes = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...cors,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (!env?.DB) return jsonRes({ success: false, error: 'Database unavailable.' }, 503);

  const auth = await verifyAdminAuth(request, env as any, 'SPONSORED_SLOTS_MANAGE');
  if (!auth.authorized) {
    return jsonRes(
      { success: false, code: 'UNAUTHORIZED', error: auth.error || 'Yêu cầu quyền SPONSORED_SLOTS_MANAGE.' },
      401
    );
  }
  const actor = String(auth.adminName || auth.adminId || 'Admin');
  const sub = segments.join('/').toLowerCase();

  try {
    // 1. GET /api/admin/sponsored/overview — Complete single-screen Admin dashboard data
    if (method === 'GET' && (sub === 'overview' || sub === '')) {
      const config = await getSponsoredGlobalConfig(env.DB);
      const zones = await listSponsoredZones(env.DB);
      const nowMs = Date.now();
      const iso24h = new Date(nowMs - 86400 * 1000).toISOString();
      const iso7d = new Date(nowMs - 7 * 86400 * 1000).toISOString();
      const iso30d = new Date(nowMs - 30 * 86400 * 1000).toISOString();

      const kpiRow = await env.DB
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN created_at >= ? AND status NOT IN ('CANCELLED_REFUNDED') THEN total_paid_core ELSE 0 END), 0) AS rev_today_core,
             COALESCE(SUM(CASE WHEN created_at >= ? AND status NOT IN ('CANCELLED_REFUNDED') THEN total_paid_core ELSE 0 END), 0) AS rev_7d_core,
             COALESCE(SUM(CASE WHEN created_at >= ? AND status NOT IN ('CANCELLED_REFUNDED') THEN total_paid_core ELSE 0 END), 0) AS rev_30d_core,
             SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_count,
             SUM(CASE WHEN moderation_status = 'PENDING_REVIEW' AND status NOT IN ('CANCELLED_REFUNDED', 'FORFEITED_VIOLATION') THEN 1 ELSE 0 END) AS pending_count,
             COALESCE(SUM(impressions_count), 0) AS total_impressions,
             COALESCE(SUM(clicks_count), 0) AS total_clicks,
             COALESCE(SUM(attributed_orders_count), 0) AS total_orders,
             COALESCE(SUM(attributed_revenue_core), 0) AS total_attr_rev
           FROM sponsored_campaigns`
        )
        .bind(iso24h, iso7d, iso30d)
        .first<any>();

      const campsRes = await env.DB
        .prepare(
          `SELECT c.*, s.name AS seller_name, s.slug AS seller_slug,
                  p.name AS product_title,
                  CASE
                    WHEN p.id IS NULL THEN NULL
                    WHEN COALESCE(p.is_paused, 0) = 1 THEN 0
                    WHEN (SELECT COUNT(*) FROM seller_codes sc_all WHERE sc_all.product_id = p.id AND sc_all.deleted_at IS NULL) > 0
                      THEN (SELECT COUNT(*) FROM seller_codes sc_in WHERE sc_in.product_id = p.id AND sc_in.status = 'IN_STOCK' AND sc_in.deleted_at IS NULL)
                    ELSE COALESCE(p.stock_quantity, 0)
                  END AS product_stock,
                  m.email AS owner_email
           FROM sponsored_campaigns c
           LEFT JOIN sellers s ON s.id = c.seller_id
           LEFT JOIN seller_products p ON p.id = c.product_id
           LEFT JOIN members m ON m.id = c.owner_member_id
           ORDER BY CASE WHEN c.moderation_status = 'PENDING_REVIEW' THEN 0 ELSE 1 END ASC, c.created_at DESC
           LIMIT 100`
        )
        .all<any>();

      const bidsRes = await env.DB
        .prepare(
          `SELECT b.*, s.name AS seller_name, c.ext_title_vi, c.ext_domain, c.moderation_status
           FROM sponsored_auction_bids b
           LEFT JOIN sellers s ON s.id = b.seller_id
           LEFT JOIN sponsored_campaigns c ON c.id = b.campaign_id
           ORDER BY b.auction_date DESC, b.bid_amount_core DESC, b.created_at ASC
           LIMIT 80`
        )
        .all<any>();

      const allowlistRes = await env.DB
        .prepare('SELECT * FROM sponsored_external_domain_allowlist ORDER BY updated_at DESC LIMIT 80')
        .all<any>();

      const vouchersRes = await env.DB
        .prepare('SELECT * FROM sponsored_ad_vouchers ORDER BY created_at DESC LIMIT 50')
        .all<any>();

      const sellersRes = await env.DB
        .prepare(
          `SELECT id, name, slug, status, reputation_score
           FROM sellers WHERE deleted_at IS NULL AND status IN ('ACTIVE', 'TRIAL')
           ORDER BY name ASC LIMIT 120`
        )
        .all<any>();

      return jsonRes({
        success: true,
        gemini_configured: hasGeminiKeyConfigured(env as any),
        tomorrow_auction_date: getVietnamDateStr(1),
        today_auction_date: getVietnamDateStr(0),
        kpi: {
          rev_today_core: Number(kpiRow?.rev_today_core || 0),
          rev_7d_core: Number(kpiRow?.rev_7d_core || 0),
          rev_30d_core: Number(kpiRow?.rev_30d_core || 0),
          active_count: Number(kpiRow?.active_count || 0),
          pending_count: Number(kpiRow?.pending_count || 0),
          total_impressions: Number(kpiRow?.total_impressions || 0),
          total_clicks: Number(kpiRow?.total_clicks || 0),
          total_orders: Number(kpiRow?.total_orders || 0),
          total_attr_rev: Number(kpiRow?.total_attr_rev || 0),
        },
        config,
        zones,
        campaigns: campsRes.results || [],
        bids: bidsRes.results || [],
        allowlist: allowlistRes.results || [],
        vouchers: vouchersRes.results || [],
        sellers: sellersRes.results || [],
      });
    }

    // 2. PUT /api/admin/sponsored/config
    if ((method === 'PUT' || method === 'POST') && sub === 'config') {
      const read = await readJsonBodyWithLimit(request, 8192);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const next = await saveSponsoredGlobalConfig(env.DB, (read.data || {}) as any);
      await logAdminAudit(env.DB, {
        actorName: actor,
        action: 'SPONSORED_CONFIG_UPDATED',
        targetId: 'global',
        details: next,
      }).catch(() => {});
      return jsonRes({ success: true, config: next });
    }

    // 3. PUT /api/admin/sponsored/zones/:zoneId
    if ((method === 'PUT' || method === 'PATCH') && segments[0] === 'zones' && segments[1]) {
      const zoneId = segments[1].toUpperCase();
      if (!isValidZoneId(zoneId)) {
        return jsonRes({ success: false, error: 'zone_id không hợp lệ.' }, 400);
      }
      const read = await readJsonBodyWithLimit(request, 8192);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const updated = await updateSponsoredZone(env.DB, zoneId as SponsoredZoneId, (read.data || {}) as any);
      if (!updated) return jsonRes({ success: false, error: 'Không tìm thấy khu vực.' }, 404);
      await logAdminAudit(env.DB, {
        actorName: actor,
        action: 'SPONSORED_ZONE_UPDATED',
        targetId: zoneId,
        details: updated,
      }).catch(() => {});
      return jsonRes({ success: true, zone: updated });
    }

    // 4. POST /api/admin/sponsored/campaigns/:id/review
    if (method === 'POST' && segments[0] === 'campaigns' && segments[1] && segments[2] === 'review') {
      const read = await readJsonBodyWithLimit(request, 4096);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data || {}) as Record<string, any>;
      const decision = body.decision === 'REJECT' ? 'REJECT' : 'APPROVE';
      const res = await adminReviewCampaign({
        db: env.DB,
        campaignId: segments[1],
        decision,
        note: body.note,
        actor,
        addDomainToAllowlist: body.add_domain_to_allowlist !== false,
      });
      if (!res.ok) return jsonRes({ success: false, error: res.error }, 400);
      await logAdminAudit(env.DB, {
        actorName: actor,
        action: `SPONSORED_CAMPAIGN_${decision}`,
        targetId: segments[1],
        details: { refunded: res.refunded, note: body.note || '' },
      }).catch(() => {});
      return jsonRes({ success: true, campaign: res.campaign, refunded_core: res.refunded });
    }

    // 5. POST /api/admin/sponsored/campaigns/:id/ai-review
    if (method === 'POST' && segments[0] === 'campaigns' && segments[1] && segments[2] === 'ai-review') {
      const camp = await env.DB
        .prepare('SELECT * FROM sponsored_campaigns WHERE id = ? LIMIT 1')
        .bind(segments[1])
        .first<any>();
      if (!camp) return jsonRes({ success: false, error: 'Không tìm thấy chiến dịch.' }, 404);
      const config = await getSponsoredGlobalConfig(env.DB);
      const assessment = await runSponsoredContentModeration({
        db: env.DB,
        env,
        advertiserType: camp.advertiser_type,
        titleVi: String(camp.ext_title_vi || ''),
        titleEn: String(camp.ext_title_en || ''),
        descVi: String(camp.ext_desc_vi || ''),
        descEn: String(camp.ext_desc_en || ''),
        extDomain: String(camp.ext_domain || ''),
        config,
      });
      await env.DB
        .prepare("UPDATE sponsored_campaigns SET ai_safety_score = ?, ai_review_note = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(assessment.safetyScore, assessment.reviewNote, camp.id)
        .run();
      return jsonRes({ success: true, assessment });
    }

    // 6. POST /api/admin/sponsored/campaigns/:id/cancel-prorata
    if (method === 'POST' && segments[0] === 'campaigns' && segments[1] && segments[2] === 'cancel-prorata') {
      const read = await readJsonBodyWithLimit(request, 4096);
      const body = read.ok && read.data ? (read.data as Record<string, any>) : {};
      const res = await adminCancelCampaignProRata({
        db: env.DB,
        campaignId: segments[1],
        reason: body.reason,
        actor,
      });
      if (!res.ok) return jsonRes({ success: false, error: res.error }, 400);
      await logAdminAudit(env.DB, {
        actorName: actor,
        action: 'SPONSORED_CANCEL_PRORATA',
        targetId: segments[1],
        details: { refunded_core: res.refundedCore, reason: body.reason || '' },
      }).catch(() => {});
      return jsonRes({ success: true, campaign: res.campaign, refunded_core: res.refundedCore });
    }

    // 7. POST /api/admin/sponsored/campaigns/:id/forfeit
    if (method === 'POST' && segments[0] === 'campaigns' && segments[1] && segments[2] === 'forfeit') {
      const read = await readJsonBodyWithLimit(request, 4096);
      const body = read.ok && read.data ? (read.data as Record<string, any>) : {};
      const res = await adminForfeitCampaign({
        db: env.DB,
        campaignId: segments[1],
        reason: body.reason,
        blockExternalDomain: Boolean(body.block_domain),
        actor,
      });
      if (!res.ok) return jsonRes({ success: false, error: res.error }, 400);
      await logAdminAudit(env.DB, {
        actorName: actor,
        action: 'SPONSORED_FORFEIT_VIOLATION',
        targetId: segments[1],
        details: { block_domain: Boolean(body.block_domain), reason: body.reason || '' },
      }).catch(() => {});
      return jsonRes({ success: true, campaign: res.campaign });
    }

    // 8. DELETE /api/admin/sponsored/campaigns/:id — Clean deletion (useful for Rule 7 ephemeral verification cleanup)
    if (method === 'DELETE' && segments[0] === 'campaigns' && segments[1]) {
      const cid = segments[1];
      await env.DB.prepare('DELETE FROM sponsored_click_dedup_logs WHERE campaign_id = ?').bind(cid).run();
      await env.DB.prepare('DELETE FROM sponsored_auction_bids WHERE campaign_id = ?').bind(cid).run();
      const del = await env.DB.prepare('DELETE FROM sponsored_campaigns WHERE id = ?').bind(cid).run();
      return jsonRes({ success: true, deleted: Number(del.meta?.changes || 0) });
    }

    // 9. POST /api/admin/sponsored/grant-free — 2-Click 0-Core Free Slot Grant
    if (method === 'POST' && sub === 'grant-free') {
      const read = await readJsonBodyWithLimit(request, 260000);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data || {}) as Record<string, any>;
      const zoneId = String(body.zone_id || '').trim().toUpperCase();
      if (!isValidZoneId(zoneId)) {
        return jsonRes({ success: false, error: 'zone_id không hợp lệ.' }, 400);
      }
      const advType: SponsoredAdvertiserType =
        body.advertiser_type === 'EXTERNAL_PARTNER' ? 'EXTERNAL_PARTNER' : 'INTERNAL_SHOP';
      const res = await adminGrantFreeSlot({
        db: env.DB,
        advertiserType: advType,
        sellerId: body.seller_id ? String(body.seller_id) : undefined,
        productId: body.product_id ? String(body.product_id) : undefined,
        zoneId: zoneId as SponsoredZoneId,
        targetIndustryId: body.target_industry_id ? String(body.target_industry_id) : '',
        durationDays: Number(body.duration_days || 3),
        note: body.note ? String(body.note) : undefined,
        actor,
        extTitleVi: body.ext_title_vi,
        extTitleEn: body.ext_title_en,
        extDescVi: body.ext_desc_vi,
        extDescEn: body.ext_desc_en,
        extImageUrl: body.ext_image_url,
        extTargetUrl: body.ext_target_url,
      });
      if (!res.ok) return jsonRes({ success: false, error: res.error }, 400);
      await logAdminAudit(env.DB, {
        actorName: actor,
        action: 'SPONSORED_FREE_GRANT',
        targetId: String(res.campaign?.id || ''),
        details: { zone_id: zoneId, seller_id: body.seller_id || null, days: body.duration_days || 3 },
      }).catch(() => {});
      return jsonRes({ success: true, campaign: res.campaign });
    }

    // 10. POST /api/admin/sponsored/auctions/settle — Settle daily auctions + OOS/Renew sweep
    if (method === 'POST' && sub === 'auctions/settle') {
      const read = await readJsonBodyWithLimit(request, 4096);
      const body = read.ok && read.data ? (read.data as Record<string, any>) : {};
      const settleRes = await settleDailyAuctions(
        env.DB,
        body.auction_date ? String(body.auction_date) : undefined
      );
      const syncRes = await syncOosPauseAndAutoRenew(env.DB);
      await logAdminAudit(env.DB, {
        actorName: actor,
        action: 'SPONSORED_AUCTION_SETTLED',
        targetId: settleRes.auction_date,
        details: { ...settleRes, ...syncRes },
      }).catch(() => {});
      return jsonRes({ success: true, settlement: settleRes, sync: syncRes });
    }

    // 11. POST /api/admin/sponsored/allowlist & DELETE /api/admin/sponsored/allowlist/:domain
    if (method === 'POST' && sub === 'allowlist') {
      const read = await readJsonBodyWithLimit(request, 4096);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data || {}) as Record<string, any>;
      const domain = String(body.domain || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .split('/')[0];
      if (!domain || !domain.includes('.')) {
        return jsonRes({ success: false, error: 'Tên miền không hợp lệ.' }, 400);
      }
      const status = body.status === 'BLOCKED' ? 'BLOCKED' : 'ALLOWED';
      const note = String(body.note || '').replace(/[<>]/g, '').trim().slice(0, 200);
      const nowIso = new Date().toISOString();
      await env.DB
        .prepare(
          `INSERT INTO sponsored_external_domain_allowlist (domain, status, approved_by, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(domain) DO UPDATE SET status = excluded.status, approved_by = excluded.approved_by, note = excluded.note, updated_at = excluded.updated_at`
        )
        .bind(domain, status, actor, note, nowIso, nowIso)
        .run();
      return jsonRes({ success: true, domain, status });
    }

    if (method === 'DELETE' && segments[0] === 'allowlist' && segments[1]) {
      const domain = decodeURIComponent(segments[1]).toLowerCase();
      await env.DB.prepare('DELETE FROM sponsored_external_domain_allowlist WHERE domain = ?').bind(domain).run();
      return jsonRes({ success: true, deleted: domain });
    }

    // 12. POST /api/admin/sponsored/vouchers & DELETE /api/admin/sponsored/vouchers/:code
    if (method === 'POST' && sub === 'vouchers') {
      const read = await readJsonBodyWithLimit(request, 4096);
      if (!read.ok) return jsonRes({ success: false, error: read.error }, read.status);
      const body = (read.data || {}) as Record<string, any>;
      const code = String(body.code || '').replace(/[^A-Za-z0-9_-]/g, '').toUpperCase().slice(0, 32);
      if (code.length < 3) {
        return jsonRes({ success: false, error: 'Mã Voucher Quảng Cáo cần tối thiểu 3 ký tự chữ/số.' }, 400);
      }
      const pct = Math.max(1, Math.min(100, Math.round(Number(body.discount_pct) || 10)));
      const maxDisc = Math.max(0, Math.round(Number(body.max_discount_core) || 100000));
      const minOrder = Math.max(0, Math.round(Number(body.min_order_core) || 0));
      const maxUses = Math.max(1, Math.round(Number(body.max_uses) || 100));
      const allowedGroup =
        body.allowed_advertiser_type === 'INTERNAL_SHOP' || body.allowed_advertiser_type === 'EXTERNAL_PARTNER'
          ? body.allowed_advertiser_type
          : 'ALL';
      const expiresAt = body.expires_at ? String(body.expires_at).slice(0, 40) : null;
      await env.DB
        .prepare(
          `INSERT INTO sponsored_ad_vouchers (code, discount_pct, max_discount_core, min_order_core, max_uses, used_count, allowed_advertiser_type, is_active, expires_at, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, 1, ?, ?, datetime('now'))
           ON CONFLICT(code) DO UPDATE SET discount_pct = excluded.discount_pct, max_discount_core = excluded.max_discount_core, min_order_core = excluded.min_order_core, max_uses = excluded.max_uses, allowed_advertiser_type = excluded.allowed_advertiser_type, is_active = 1, expires_at = excluded.expires_at`
        )
        .bind(code, pct, maxDisc, minOrder, maxUses, allowedGroup, expiresAt, actor)
        .run();
      return jsonRes({ success: true, code });
    }

    if (method === 'DELETE' && segments[0] === 'vouchers' && segments[1]) {
      const code = decodeURIComponent(segments[1]).toUpperCase();
      await env.DB.prepare('DELETE FROM sponsored_ad_vouchers WHERE code = ?').bind(code).run();
      return jsonRes({ success: true, deleted: code });
    }

    return jsonRes({ success: false, error: 'Admin Sponsored API route not found.' }, 404);
  } catch (err: any) {
    return jsonRes({ success: false, error: err?.message || 'Lỗi quản trị Slot Tài Trợ.' }, 500);
  }
}

export const onRequest: PagesFunction<AdminSponsoredEnv> = async (context) => {
  const rawPath = context.params.path;
  const segments = Array.isArray(rawPath)
    ? rawPath.map(String)
    : typeof rawPath === 'string' && rawPath
      ? rawPath.split('/').filter(Boolean)
      : [];
  return handleAdminSponsoredRequest({ request: context.request, env: context.env }, segments);
};
