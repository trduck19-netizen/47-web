/**
 * Explicit Router for Phase 10B — Telegram API Sourcing Bot & Admin Auto-Shop Governance (Migration 0111)
 * Mounted inside `seller_gateways_routes.ts` (+0 lines added to `functions/_worker.ts`) BEFORE catch-all `/api*` 404.
 *
 * Routes:
 *  - GET / PUT  /api/seller/sourcing-config
 *  - POST       /api/seller/sourcing-scan
 *  - GET        /api/seller/sourcing-candidates
 *  - POST       /api/seller/sourcing-candidates/:id/decision
 *  - GET / POST /api/admin/sourcing-bots
 */

import { logAdminAudit } from '../services/d1_service';
import { verifyAdminAuth } from '../services/mission_service';
import {
  decideSellerSourcingCandidate,
  getSellerSourcingConfig,
  getSourcingBotGlobalPolicy,
  maskSourcingConfigPublic,
  runSellerApiSourcingScan,
  updateSourcingBotGlobalPolicy,
  upsertSellerSourcingConfig,
  type SellerSourcingConfigRow,
} from '../services/seller_sourcing_bot_service';
import { insertSecurityAuditLog, verifyStoreApiAccess } from '../services/store_api_service';
import { methodNotAllowedText, type WorkerRouteContext } from './route_types';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, X-Store-Key, X-Device-Id',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, any>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function isSellerOwnerOrStock(role?: string | null): boolean {
  const r = String(role || 'OWNER').toUpperCase();
  return r === 'OWNER' || r === 'MANAGE_STOCK';
}

function isSellerOwnerOnly(role?: string | null): boolean {
  return String(role || 'OWNER').toUpperCase() === 'OWNER';
}

export async function handleSourcingBotRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { context, request, env, pathname, method } = routeCtx;
  const db = env.DB;

  // 1. GET / PUT /api/seller/sourcing-config
  if (pathname === '/api/seller/sourcing-config') {
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: JSON_HEADERS });
    if (method !== 'GET' && method !== 'PUT') return methodNotAllowedText();
    if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable' }, 503);

    const auth = await verifyStoreApiAccess(request, env as any);
    if (!auth.authorized || !auth.seller) {
      return jsonRes(
        {
          success: false,
          code: auth.errorCode || auth.code || 'UNAUTHORIZED',
          error: auth.error || 'Seller session authentication required.',
        },
        auth.status || 401
      );
    }

    if (method === 'GET') {
      if (!isSellerOwnerOrStock(auth.role)) {
        return jsonRes({ success: false, code: 'FORBIDDEN_ROLE', error: 'Insufficient staff permissions to view sourcing configuration.' }, 403);
      }
      const [cfg, globalPolicy] = await Promise.all([
        getSellerSourcingConfig(db, auth.seller.id),
        getSourcingBotGlobalPolicy(db),
      ]);
      const todayUtcStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
      const todayRow = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM seller_sourcing_candidates
           WHERE seller_id = ? AND status IN ('AUTO_PUBLISHED', 'APPROVED_PUBLISHED') AND decision_at >= ?`
        )
        .bind(auth.seller.id, todayUtcStart)
        .first<{ cnt?: number }>()
        .catch(() => ({ cnt: 0 }));

      return jsonRes({
        success: true,
        config: cfg ? maskSourcingConfigPublic(cfg) : null,
        global_policy: globalPolicy,
        today_published_count: Number(todayRow?.cnt || 0),
      });
    }

    // PUT requires interactive OWNER session
    if (auth.authType !== 'MEMBER_SESSION') {
      return jsonRes(
        {
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Only the store owner interactive web session can configure the Sourcing Bot.',
        },
        403
      );
    }
    if (!isSellerOwnerOnly(auth.role)) {
      return jsonRes({ success: false, code: 'OWNER_ONLY', error: 'Only the store owner (OWNER) can modify sourcing configuration.' }, 403);
    }

    let body: Record<string, any> = {};
    try {
      body = (await request.json()) as Record<string, any>;
    } catch {
      return jsonRes({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }, 400);
    }

    const res = await upsertSellerSourcingConfig(db, env as any, auth.seller.id, body, {
      skipDnsCheck: Boolean((env as any).__TEST_SKIP_DNS_CHECK),
    });
    if (!res.ok) {
      return jsonRes({ success: false, code: res.code, error: res.error }, res.status);
    }
    return jsonRes({ success: true, config: res.config });
  }

  // 2. POST /api/seller/sourcing-scan
  if (pathname === '/api/seller/sourcing-scan') {
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: JSON_HEADERS });
    if (method !== 'POST') return methodNotAllowedText();
    if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable' }, 503);

    const auth = await verifyStoreApiAccess(request, env as any);
    if (!auth.authorized || !auth.seller) {
      return jsonRes(
        {
          success: false,
          code: auth.errorCode || auth.code || 'UNAUTHORIZED',
          error: auth.error || 'Seller session authentication required.',
        },
        auth.status || 401
      );
    }
    if (auth.authType !== 'MEMBER_SESSION') {
      return jsonRes(
        {
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Only the store owner interactive web session can trigger a sourcing scan.',
        },
        403
      );
    }
    if (!isSellerOwnerOnly(auth.role)) {
      return jsonRes({ success: false, code: 'OWNER_ONLY', error: 'Only the store owner (OWNER) can trigger a sourcing scan.' }, 403);
    }

    const scanRes = await runSellerApiSourcingScan(db, env, auth.seller.id, {
      fetchImpl: (env as any).__TEST_FETCH_IMPL,
      telegramFetchImpl: (env as any).__TEST_TG_FETCH_IMPL,
      skipDnsCheck: Boolean((env as any).__TEST_SKIP_DNS_CHECK),
      actorTag: `SELLER_WEB:${auth.member?.id || auth.seller.owner_member_id || auth.seller.id}`,
    });
    if (!scanRes.ok) {
      return jsonRes({ success: false, code: scanRes.code, error: scanRes.error }, scanRes.status || 400);
    }
    return jsonRes({ success: true, ...scanRes });
  }

  // 3. GET /api/seller/sourcing-candidates
  if (pathname === '/api/seller/sourcing-candidates') {
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: JSON_HEADERS });
    if (method !== 'GET') return methodNotAllowedText();
    if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable' }, 503);

    const auth = await verifyStoreApiAccess(request, env as any);
    if (!auth.authorized || !auth.seller) {
      return jsonRes(
        {
          success: false,
          code: auth.errorCode || auth.code || 'UNAUTHORIZED',
          error: auth.error || 'Seller session authentication required.',
        },
        auth.status || 401
      );
    }
    if (!isSellerOwnerOrStock(auth.role)) {
      return jsonRes({ success: false, code: 'FORBIDDEN_ROLE', error: 'Insufficient staff permissions to view the sourcing approval queue.' }, 403);
    }

    const url = new URL(request.url);
    const statusFilter = String(url.searchParams.get('status') || '').trim().toUpperCase();
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 50));

    const rows = statusFilter
      ? await db
          .prepare(
            `SELECT id, seller_id, config_id, external_item_id, title, description,
                    cost_core, sell_price_core, stock_count, category, delivery_type,
                    status, published_product_id, telegram_chat_id, telegram_message_id,
                    decision_by, decision_at, error_message, created_at, updated_at
             FROM seller_sourcing_candidates
             WHERE seller_id = ? AND status = ?
             ORDER BY created_at DESC LIMIT ?`
          )
          .bind(auth.seller.id, statusFilter, limit)
          .all<any>()
      : await db
          .prepare(
            `SELECT id, seller_id, config_id, external_item_id, title, description,
                    cost_core, sell_price_core, stock_count, category, delivery_type,
                    status, published_product_id, telegram_chat_id, telegram_message_id,
                    decision_by, decision_at, error_message, created_at, updated_at
             FROM seller_sourcing_candidates
             WHERE seller_id = ?
             ORDER BY created_at DESC LIMIT ?`
          )
          .bind(auth.seller.id, limit)
          .all<any>();

    return jsonRes({ success: true, candidates: rows.results || [] });
  }

  // 4. POST /api/seller/sourcing-candidates/:id/decision
  const matchCandidateDecision = pathname.match(/^\/api\/seller\/sourcing-candidates\/([^/]+)\/decision$/);
  if (matchCandidateDecision) {
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: JSON_HEADERS });
    if (method !== 'POST') return methodNotAllowedText();
    if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable' }, 503);

    const auth = await verifyStoreApiAccess(request, env as any);
    if (!auth.authorized || !auth.seller) {
      return jsonRes(
        {
          success: false,
          code: auth.errorCode || auth.code || 'UNAUTHORIZED',
          error: auth.error || 'Seller session authentication required.',
        },
        auth.status || 401
      );
    }
    if (auth.authType !== 'MEMBER_SESSION') {
      return jsonRes(
        {
          success: false,
          code: 'INTERACTIVE_SESSION_REQUIRED',
          error: 'Only the store owner interactive web session can review sourcing candidates.',
        },
        403
      );
    }
    if (!isSellerOwnerOnly(auth.role)) {
      return jsonRes({ success: false, code: 'OWNER_ONLY', error: 'Only the store owner (OWNER) can approve or reject sourcing candidates.' }, 403);
    }

    let body: Record<string, any> = {};
    try {
      body = (await request.json()) as Record<string, any>;
    } catch {
      return jsonRes({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }, 400);
    }
    const decision = String(body.decision || '').trim().toUpperCase();
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      return jsonRes({ success: false, code: 'INVALID_DECISION', error: 'decision must be APPROVE or REJECT.' }, 400);
    }

    const candidateId = decodeURIComponent(matchCandidateDecision[1]);
    const decRes = await decideSellerSourcingCandidate(db, env, {
      sellerId: auth.seller.id,
      candidateId,
      decision,
      actorTag: `SELLER_WEB:${auth.member?.id || auth.seller.owner_member_id || auth.seller.id}`,
    });
    if (!decRes.ok) {
      return jsonRes(
        {
          success: false,
          code: decRes.code,
          error: decRes.error,
          already_processed: Boolean(decRes.alreadyProcessed),
        },
        decRes.status
      );
    }
    return jsonRes({ success: true, ...decRes });
  }

  // 5. GET / POST /api/admin/sourcing-bots
  if (pathname === '/api/admin/sourcing-bots') {
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: JSON_HEADERS });
    if (method !== 'GET' && method !== 'POST') return methodNotAllowedText();
    if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable' }, 503);

    const auth = await verifyAdminAuth(request, env as any, 'SELLER_SOURCING_BOT_MANAGE');
    if (!auth.authorized) {
      return jsonRes(
        {
          success: false,
          code: auth.statusCode === 403 ? 'FORBIDDEN_SCOPE' : 'UNAUTHORIZED',
          error: auth.error || 'SELLER_SOURCING_BOT_MANAGE permission required.',
        },
        auth.statusCode || 401
      );
    }

    if (method === 'GET') {
      const [globalPolicy, configsRes, logsRes, candStatsRow] = await Promise.all([
        getSourcingBotGlobalPolicy(db),
        db
          .prepare(
            `SELECT c.*, s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status
             FROM seller_sourcing_configs c
             LEFT JOIN sellers s ON s.id = c.seller_id
             ORDER BY c.updated_at DESC
             LIMIT 100`
          )
          .all<SellerSourcingConfigRow & { seller_name?: string; seller_slug?: string; seller_status?: string }>(),
        db
          .prepare(
            `SELECT l.id, l.member_id, l.requested_slug, l.risk_score, l.risk_reasons_json,
                    l.decision, l.seller_id, l.created_at, m.username AS member_username, m.email AS member_email
             FROM auto_shop_onboarding_logs l
             LEFT JOIN members m ON m.id = l.member_id
             ORDER BY l.created_at DESC
             LIMIT 80`
          )
          .all<any>(),
        db
          .prepare(
            `SELECT
               SUM(CASE WHEN status = 'PENDING_APPROVAL' THEN 1 ELSE 0 END) AS pending_count,
               SUM(CASE WHEN status IN ('APPROVED_PUBLISHED', 'AUTO_PUBLISHED') THEN 1 ELSE 0 END) AS published_count,
               SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS rejected_count
             FROM seller_sourcing_candidates`
          )
          .first<{ pending_count?: number; published_count?: number; rejected_count?: number }>()
          .catch(() => null),
      ]);

      const configs = (configsRes.results || []).map((row) => ({
        ...maskSourcingConfigPublic(row),
        seller_name: row.seller_name || row.seller_id,
        seller_slug: row.seller_slug || '',
        seller_status: row.seller_status || '',
      }));

      return jsonRes({
        success: true,
        global_policy: globalPolicy,
        configs,
        onboarding_logs: logsRes.results || [],
        stats: {
          total_configs: configs.length,
          auto_publish_configs: configs.filter((c) => c.publish_mode === 'AUTO_PUBLISH' && !c.admin_locked).length,
          locked_configs: configs.filter((c) => c.admin_locked).length,
          pending_candidates: Number(candStatsRow?.pending_count || 0),
          published_candidates: Number(candStatsRow?.published_count || 0),
          rejected_candidates: Number(candStatsRow?.rejected_count || 0),
        },
      });
    }

    // POST admin action
    let body: Record<string, any> = {};
    try {
      body = (await request.json()) as Record<string, any>;
    } catch {
      return jsonRes({ success: false, code: 'INVALID_JSON', error: 'Invalid JSON payload.' }, 400);
    }

    const action = String(body.action || '').trim().toLowerCase();
    const actorName = auth.adminName || auth.adminId || 'ADMIN';
    const actorEmail = auth.adminId ? `${auth.adminId}@admin.local` : 'admin@local';
    const clientIp = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || null;

    if (action === 'update_policy') {
      const nextPolicy = await updateSourcingBotGlobalPolicy(db, {
        ...(typeof body.global_enabled === 'boolean' ? { global_enabled: body.global_enabled } : {}),
        ...(typeof body.allow_auto_publish === 'boolean' ? { allow_auto_publish: body.allow_auto_publish } : {}),
      });
      await insertSecurityAuditLog(db, {
        actorName,
        actorEmail,
        action: 'ADMIN_SOURCING_BOT_POLICY_UPDATE',
        targetId: 'system_settings',
        severity: 'INFO',
        ipAddress: clientIp,
        details: nextPolicy,
      });
      await logAdminAudit(db, {
        actorName,
        actorEmail,
        action: 'ADMIN_SOURCING_BOT_POLICY_UPDATE',
        targetId: 'system_settings',
        details: nextPolicy,
      }).catch(() => {});
      return jsonRes({ success: true, global_policy: nextPolicy });
    }

    if (action === 'lock_seller') {
      const sellerId = String(body.seller_id || '').trim();
      if (!sellerId) {
        return jsonRes({ success: false, code: 'MISSING_SELLER_ID', error: 'Missing seller_id.' }, 400);
      }
      const adminLocked = body.admin_locked ? 1 : 0;
      const reason = adminLocked ? String(body.reason || 'Locked by administrator').trim().slice(0, 300) : null;
      const nowIso = new Date().toISOString();

      const upd = await db
        .prepare(
          `UPDATE seller_sourcing_configs
           SET admin_locked = ?, admin_lock_reason = ?, updated_at = ?
           WHERE seller_id = ?`
        )
        .bind(adminLocked, reason, nowIso, sellerId)
        .run();
      if (Number(upd?.meta?.changes || 0) === 0) {
        return jsonRes({ success: false, code: 'SOURCING_CONFIG_NOT_FOUND', error: 'Store does not have an API sourcing configuration.' }, 404);
      }
      await insertSecurityAuditLog(db, {
        actorName,
        actorEmail,
        action: adminLocked ? 'ADMIN_SOURCING_BOT_SELLER_LOCK' : 'ADMIN_SOURCING_BOT_SELLER_UNLOCK',
        targetId: sellerId,
        severity: adminLocked ? 'WARN' : 'INFO',
        ipAddress: clientIp,
        details: { seller_id: sellerId, admin_locked: adminLocked === 1, reason },
      });
      await logAdminAudit(db, {
        actorName,
        actorEmail,
        action: adminLocked ? 'ADMIN_SOURCING_BOT_SELLER_LOCK' : 'ADMIN_SOURCING_BOT_SELLER_UNLOCK',
        targetId: sellerId,
        details: { seller_id: sellerId, admin_locked: adminLocked === 1, reason },
      }).catch(() => {});

      const updated = await getSellerSourcingConfig(db, sellerId);
      return jsonRes({
        success: true,
        config: updated ? maskSourcingConfigPublic(updated) : null,
      });
    }

    return jsonRes({ success: false, code: 'UNKNOWN_ACTION', error: 'action must be update_policy or lock_seller.' }, 400);
  }

  void context;
  return null;
}
