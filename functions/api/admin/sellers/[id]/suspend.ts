import { verifyAdminAuth } from '../../../../services/mission_service';
import { ensureMarketplaceSchema, logAdminAudit } from '../../../../services/d1_service';
import { enqueueScamRiskJob, reassessCrossLinkedShopsForSeller } from '../../../../services/scam_risk_service';
import { forfeitSellerSponsoredCampaigns } from '../../../../services/sponsored_slots_service';
import { bumpCatalogEpoch } from '../../../../services/cache_service';
import { deleteAllSellerProductVectorsAsync } from '../../../../services/hybrid_search_service';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  PEPPER_SALT?: string;
  SCAM_SYNC_QUEUE?: Queue<any>;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST: Suspend seller store (SUSPENDED)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required (MARKETPLACE_MANAGE).' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const sellerId = params.id as string;
    const seller = await env.DB
      .prepare("SELECT * FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1")
      .bind(sellerId)
      .first<any>();

    if (!seller) {
      return new Response(
        JSON.stringify({ success: false, error: 'Store not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const fraudBan = body?.fraud_ban === true || Number(body?.fraud_ban) === 1;
    const banReason = typeof body?.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0, 300) : null;

    const nowIso = new Date().toISOString();
    // Capture the source state from the same row version as the suspension.
    // Repeated suspensions must preserve the original state, not overwrite it.
    const savePriorStatus = `suspended_from_status = CASE
      WHEN status IN ('ACTIVE', 'TRIAL') THEN status
      WHEN status = 'SUSPENDED' THEN suspended_from_status
      ELSE NULL END`;
    await env.DB
      .prepare(
        fraudBan
          ? `UPDATE sellers SET ${savePriorStatus}, status = 'SUSPENDED', fraud_banned = 1, reject_reason = COALESCE(?, reject_reason), updated_at = ? WHERE id = ? AND deleted_at IS NULL`
          : `UPDATE sellers SET ${savePriorStatus}, status = 'SUSPENDED', updated_at = ? WHERE id = ? AND deleted_at IS NULL`
      )
      .bind(...(fraudBan ? [banReason, nowIso, sellerId] : [nowIso, sellerId]))
      .run();

    // Instant 0s Sponsored Slots termination (0 refund on suspension / fraud ban per Decision #7) — no silent swallow
    const sponsoredForfeit = await forfeitSellerSponsoredCampaigns(
      env.DB,
      sellerId,
      fraudBan
        ? `Store permanently banned for fraud (${banReason || 'fraud_ban'}) — Sponsored Slots revoked without refund.`
        : `Store suspended — Sponsored Slots taken down immediately.`
    );
    if (!sponsoredForfeit.ok) {
      console.error('[Suspend] Sponsored slots forfeit failed (fail-closed flagged):', sellerId, sponsoredForfeit.error);
    }

    const riskCross = await reassessCrossLinkedShopsForSeller({
      db: env.DB,
      sellerId,
      computedBy: fraudBan ? 'ADMIN_FRAUD_BAN' : 'ADMIN_SUSPEND',
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
      nowIso,
    }).catch(() => null);

    if (typeof context.waitUntil === 'function') {
      context.waitUntil(
        enqueueScamRiskJob(env as any, {
          type: 'REASSESS_SELLER',
          sellerId,
          includeCrossLinked: true,
          computedBy: 'CF_QUEUE_ADMIN_SUSPEND',
          actorId: auth.adminId || null,
          actorName: auth.adminName || 'Admin',
        })
      );
    }

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      action: fraudBan ? 'ADMIN_FRAUD_BAN_SELLER' : 'ADMIN_SUSPEND_SELLER',
      targetId: sellerId,
      details: {
        seller_name: seller.name,
        fraud_ban: fraudBan,
        reason: banReason,
        cross_linked_reassessed: riskCross?.cross_linked_count || 0,
      },
    });

    await bumpCatalogEpoch(env.DB, 'admin_suspend_seller').catch(() => {});
    const vecDelTask = deleteAllSellerProductVectorsAsync(env.DB, env, sellerId).catch(() => {});
    if (typeof context.waitUntil === 'function') {
      context.waitUntil(vecDelTask);
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: fraudBan
          ? `Permanently fraud-banned store "${seller.name}" (fraud_banned=1) and rescored ${riskCross?.cross_linked_count || 0} cross-linked stores.`
          : `Suspended store "${seller.name}".`,
        status: 'SUSPENDED',
        fraud_banned: fraudBan ? 1 : Number(seller.fraud_banned || 0),
        scam_risk: riskCross?.primary || null,
        cross_linked_reassessed: riskCross?.cross_linked_count || 0,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Internal server error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
