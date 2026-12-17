/**
 * Admin Full-Governance API for Seller Telegram Bots
 * Scope: SELLER_TELEGRAM_BOT_MANAGE (or ADMIN_FULL / FULL)
 *
 * - GET  /api/admin/seller-telegram-bots
 * - PUT  /api/admin/seller-telegram-bots/policy
 * - POST /api/admin/seller-telegram-bots/:sellerId/approve
 * - POST /api/admin/seller-telegram-bots/:sellerId/reject
 * - POST /api/admin/seller-telegram-bots/:sellerId/toggle
 * - POST /api/admin/seller-telegram-bots/:sellerId/lock
 * - POST /api/admin/seller-telegram-bots/:sellerId/inspect
 */

import { verifyAdminAuth } from '../../../services/mission_service';
import { logAdminAudit } from '../../../services/d1_service';
import { decryptGatewaySecret } from '../../../services/seller_gateway_shared';
import {
  SellerTelegramBotRow,
  SellerTelegramServiceEnv,
  buildSellerMiniAppUrl,
  buildSellerWebhookUrl,
  disconnectBotWebhookSafe,
  ensureSellerTelegramBotSchema,
  getSellerTelegramBotGlobalPolicy,
  sanitizeShortText,
  setSellerTelegramBotGlobalPolicy,
  syncBotWebhookAndMenu,
  telegramGetWebhookInfo,
} from '../../../services/seller_telegram_bot_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Sync-Key, X-Api-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export async function handleAdminSellerTelegramBotsRequest(
  context: { request: Request; env: SellerTelegramServiceEnv },
  segments: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database not ready' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSellerTelegramBotSchema(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'SELLER_TELEGRAM_BOT_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || 'Administrator permission required (SELLER_TELEGRAM_BOT_MANAGE).',
        }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const adminActor = auth.adminName || (auth as any).member?.username || 'Admin';
    const origin = new URL(request.url).origin;
    const shopOrigin = origin.includes('admin-universal-mall.pages.dev')
      ? 'https://universal-mall-shop.pages.dev'
      : origin;

    // 1. GET /api/admin/seller-telegram-bots
    if (method === 'GET' && segments.length === 0) {
      const url = new URL(request.url);
      const statusFilter = (url.searchParams.get('status') || 'all').toLowerCase();
      const search = (url.searchParams.get('q') || '').trim().toLowerCase();

      const whereClauses: string[] = [];
      const whereParams: any[] = [];
      if (statusFilter === 'pending') {
        whereClauses.push("b.approval_status = 'PENDING_APPROVAL' AND b.admin_locked = 0");
      } else if (statusFilter === 'active') {
        whereClauses.push("b.approval_status = 'APPROVED' AND b.is_enabled = 1 AND b.admin_locked = 0");
      } else if (statusFilter === 'paused') {
        whereClauses.push("b.approval_status = 'APPROVED' AND b.is_enabled = 0 AND b.admin_locked = 0");
      } else if (statusFilter === 'locked') {
        whereClauses.push('b.admin_locked = 1');
      } else if (statusFilter === 'rejected') {
        whereClauses.push("b.approval_status = 'REJECTED'");
      }
      if (search) {
        const likePattern = `%${search}%`;
        whereClauses.push(
          '(LOWER(COALESCE(s.name, \'\')) LIKE ? OR LOWER(COALESCE(s.slug, \'\')) LIKE ? OR LOWER(COALESCE(b.bot_username, \'\')) LIKE ? OR LOWER(b.seller_id) LIKE ?)'
        );
        whereParams.push(likePattern, likePattern, likePattern, likePattern);
      }
      const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

      const [policy, botsRes, kpiRow] = await Promise.all([
        getSellerTelegramBotGlobalPolicy(env.DB),
        env.DB.prepare(
          `SELECT
             b.seller_id, b.bot_public_id, b.bot_token_prefix, b.bot_id, b.bot_username, b.bot_display_name,
             b.is_enabled, b.approval_status, b.approval_note, b.approved_by, b.approved_at,
             b.admin_locked, b.admin_lock_reason, b.admin_locked_by, b.admin_locked_at,
             b.default_lang, b.owner_notify_chat_id, b.notify_new_order, b.notify_low_stock,
             b.webhook_synced_at, b.last_webhook_at, b.last_webhook_error, b.unauth_fail_count_1h,
             b.total_bot_orders, b.total_bot_revenue_vnd, b.created_at, b.updated_at,
             s.name AS seller_name, s.slug AS seller_slug, s.status AS seller_status,
             (SELECT COUNT(*) FROM seller_telegram_customers c WHERE c.seller_id = b.seller_id) AS customer_count
           FROM seller_telegram_bots b
           LEFT JOIN sellers s ON s.id = b.seller_id
           ${whereSql}
           ORDER BY
             CASE WHEN b.approval_status = 'PENDING_APPROVAL' THEN 0 ELSE 1 END ASC,
             b.updated_at DESC
           LIMIT 250`
        )
          .bind(...whereParams)
          .all<any>(),
        env.DB.prepare(
          `SELECT
             COUNT(*) AS total_bots,
             SUM(CASE WHEN approval_status = 'PENDING_APPROVAL' AND admin_locked = 0 THEN 1 ELSE 0 END) AS pending_approval,
             SUM(CASE WHEN approval_status = 'APPROVED' AND is_enabled = 1 AND admin_locked = 0 THEN 1 ELSE 0 END) AS active_bots,
             SUM(CASE WHEN admin_locked = 1 THEN 1 ELSE 0 END) AS locked_bots,
             COALESCE(SUM(total_bot_orders), 0) AS total_bot_orders,
             COALESCE(SUM(total_bot_revenue_vnd), 0) AS total_bot_revenue_vnd
           FROM seller_telegram_bots`
        ).first<any>(),
      ]);

      const rows = (botsRes?.results || []).map((r: any) => ({
        ...r,
        is_enabled: Number(r.is_enabled) === 1,
        admin_locked: Number(r.admin_locked) === 1,
        notify_new_order: Number(r.notify_new_order) === 1,
        notify_low_stock: Number(r.notify_low_stock) === 1,
        customer_count: Number(r.customer_count || 0),
        total_bot_orders: Number(r.total_bot_orders || 0),
        total_bot_revenue_vnd: Number(r.total_bot_revenue_vnd || 0),
        webhook_url: buildSellerWebhookUrl(shopOrigin, String(r.bot_public_id || '')),
        mini_app_url: buildSellerMiniAppUrl(shopOrigin, String(r.seller_slug || r.seller_id), r.default_lang === 'en' ? 'en' : 'vi'),
      }));

      return new Response(
        JSON.stringify({
          success: true,
          policy,
          kpi: {
            total_bots: Number(kpiRow?.total_bots || 0),
            pending_approval: Number(kpiRow?.pending_approval || 0),
            active_bots: Number(kpiRow?.active_bots || 0),
            locked_bots: Number(kpiRow?.locked_bots || 0),
            total_bot_orders: Number(kpiRow?.total_bot_orders || 0),
            total_bot_revenue_vnd: Number(kpiRow?.total_bot_revenue_vnd || 0),
          },
          bots: rows,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. PUT /api/admin/seller-telegram-bots/policy
    if (method === 'PUT' && segments.length === 1 && segments[0] === 'policy') {
      const body = (await request.json().catch(() => null)) as Record<string, any> | null;
      if (!body || typeof body !== 'object') {
        return new Response(JSON.stringify({ success: false, error: 'Missing policy payload.' }), {
          status: 400,
          headers: CORS_HEADERS,
        });
      }

      const patch: { global_enabled?: boolean; require_approval?: boolean } = {};
      if (typeof body.global_enabled === 'boolean') patch.global_enabled = body.global_enabled;
      if (typeof body.require_approval === 'boolean') patch.require_approval = body.require_approval;
      if (patch.global_enabled === undefined && patch.require_approval === undefined) {
        return new Response(JSON.stringify({ success: false, error: 'No valid configuration fields provided.' }), {
          status: 400,
          headers: CORS_HEADERS,
        });
      }

      const updatedPolicy = await setSellerTelegramBotGlobalPolicy(env.DB, patch);
      await logAdminAudit(env.DB, {
        actorName: adminActor,
        action: 'ADMIN_SELLER_TG_BOT_POLICY_UPDATE',
        targetId: 'seller_telegram_bots_policy',
        severity: patch.global_enabled === false ? 'WARN' : 'INFO',
        details: { patch, updatedPolicy },
      });

      return new Response(JSON.stringify({ success: true, policy: updatedPolicy }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    }

    // 3. Per-seller bot governance actions: POST /api/admin/seller-telegram-bots/:sellerId/:action
    if (method === 'POST' && segments.length === 2) {
      const sellerId = decodeURIComponent(segments[0] || '').trim();
      const action = String(segments[1] || '').trim().toLowerCase();
      const body = (await request.json().catch(() => ({}))) as Record<string, any>;

      const bot = await env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
        .bind(sellerId)
        .first<SellerTelegramBotRow>();
      if (!bot) {
        return new Response(JSON.stringify({ success: false, error: 'Telegram Bot not found for this store.' }), {
          status: 404,
          headers: CORS_HEADERS,
        });
      }

      const seller = await env.DB.prepare(
        `SELECT id, name, slug, status, COALESCE(fraud_banned, 0) AS fraud_banned
         FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1`
      )
        .bind(sellerId)
        .first<{ id: string; name: string; slug: string; status: string; fraud_banned: number }>();

      const sellerEligibleForWebhook = Boolean(
        seller && seller.status === 'ACTIVE' && Number(seller.fraud_banned || 0) === 0
      );

      const nowIso = new Date().toISOString();

      if (action === 'approve') {
        const note = sanitizeShortText(body.note, 300);
        await env.DB.prepare(
          `UPDATE seller_telegram_bots
           SET approval_status = 'APPROVED',
               approval_note = ?,
               approved_by = ?,
               approved_at = ?,
               admin_locked = 0,
               admin_lock_reason = NULL,
               is_enabled = 1,
               updated_at = ?
           WHERE seller_id = ?`
        )
          .bind(note, adminActor, nowIso, nowIso, sellerId)
          .run();

        const [refreshed, policy] = await Promise.all([
          env.DB.prepare('SELECT * FROM seller_telegram_bots WHERE seller_id = ? LIMIT 1')
            .bind(sellerId)
            .first<SellerTelegramBotRow>(),
          getSellerTelegramBotGlobalPolicy(env.DB),
        ]);
        const canActivateWebhook = Boolean(refreshed && policy.global_enabled && sellerEligibleForWebhook);
        const syncRes = canActivateWebhook
          ? await syncBotWebhookAndMenu({
              db: env.DB,
              env,
              bot: refreshed!,
              sellerSlug: String(seller?.slug || sellerId),
              origin: shopOrigin,
            })
          : {
              ok: true,
              skipped_reason: !policy.global_enabled ? 'GLOBAL_DISABLED' : 'SELLER_NOT_ELIGIBLE',
            };

        await logAdminAudit(env.DB, {
          actorName: adminActor,
          action: 'ADMIN_SELLER_TG_BOT_APPROVED',
          targetId: sellerId,
          targetUser: bot.bot_username,
          severity: 'INFO',
          details: { note, webhook_sync: syncRes },
        });

        return new Response(JSON.stringify({ success: true, approval_status: 'APPROVED', webhook_sync: syncRes }), {
          status: 200,
          headers: CORS_HEADERS,
        });
      }

      if (action === 'reject') {
        const reason = sanitizeShortText(body.reason || body.note, 300);
        if (!reason) {
          return new Response(JSON.stringify({ success: false, error: 'Please enter a reason for rejecting the Bot.' }), {
            status: 400,
            headers: CORS_HEADERS,
          });
        }
        // Update D1 first (fail-closed), then deleteWebhook
        await env.DB.prepare(
          `UPDATE seller_telegram_bots
           SET approval_status = 'REJECTED',
               approval_note = ?,
               is_enabled = 0,
               updated_at = ?
           WHERE seller_id = ?`
        )
          .bind(reason, nowIso, sellerId)
          .run();

        const delRes = await disconnectBotWebhookSafe({ db: env.DB, env, bot, dropPending: false });

        await logAdminAudit(env.DB, {
          actorName: adminActor,
          action: 'ADMIN_SELLER_TG_BOT_REJECTED',
          targetId: sellerId,
          targetUser: bot.bot_username,
          severity: 'WARN',
          details: { reason, telegram_webhook_deleted: delRes.ok },
        });

        return new Response(
          JSON.stringify({ success: true, approval_status: 'REJECTED', telegram_webhook_deleted: delRes.ok }),
          { status: 200, headers: CORS_HEADERS }
        );
      }

      if (action === 'toggle') {
        const nextEnabled = typeof body.is_enabled === 'boolean' ? body.is_enabled : Number(bot.is_enabled) !== 1;
        await env.DB.prepare('UPDATE seller_telegram_bots SET is_enabled = ?, updated_at = ? WHERE seller_id = ?')
          .bind(nextEnabled ? 1 : 0, nowIso, sellerId)
          .run();

        let webhookResult: any = { ok: true };
        if (!nextEnabled) {
          webhookResult = await disconnectBotWebhookSafe({ db: env.DB, env, bot, dropPending: false });
        } else if (bot.approval_status === 'APPROVED' && Number(bot.admin_locked) === 0) {
          const policy = await getSellerTelegramBotGlobalPolicy(env.DB);
          if (policy.global_enabled && sellerEligibleForWebhook) {
            webhookResult = await syncBotWebhookAndMenu({
              db: env.DB,
              env,
              bot: { ...bot, is_enabled: 1 },
              sellerSlug: String(seller?.slug || sellerId),
              origin: shopOrigin,
            });
          } else {
            webhookResult = { ok: true, skipped_reason: !policy.global_enabled ? 'GLOBAL_DISABLED' : 'SELLER_NOT_ELIGIBLE' };
          }
        }

        await logAdminAudit(env.DB, {
          actorName: adminActor,
          action: nextEnabled ? 'ADMIN_SELLER_TG_BOT_ENABLED' : 'ADMIN_SELLER_TG_BOT_DISABLED',
          targetId: sellerId,
          targetUser: bot.bot_username,
          severity: 'INFO',
          details: { is_enabled: nextEnabled, webhookResult },
        });

        return new Response(JSON.stringify({ success: true, is_enabled: nextEnabled, webhook: webhookResult }), {
          status: 200,
          headers: CORS_HEADERS,
        });
      }

      if (action === 'lock') {
        const nextLocked = typeof body.admin_locked === 'boolean' ? body.admin_locked : Number(bot.admin_locked) !== 1;
        const reason = sanitizeShortText(body.reason, 300);
        if (nextLocked && !reason) {
          return new Response(JSON.stringify({ success: false, error: 'Please enter a reason for emergency locking the Bot.' }), {
            status: 400,
            headers: CORS_HEADERS,
          });
        }

        // Update D1 FIRST so incoming webhook requests stop immediately
        await env.DB.prepare(
          `UPDATE seller_telegram_bots
           SET admin_locked = ?,
               admin_lock_reason = ?,
               admin_locked_by = ?,
               admin_locked_at = ?,
               updated_at = ?
           WHERE seller_id = ?`
        )
          .bind(
            nextLocked ? 1 : 0,
            nextLocked ? reason : null,
            nextLocked ? adminActor : null,
            nextLocked ? nowIso : null,
            nowIso,
            sellerId
          )
          .run();

        let webhookResult: any = { ok: true };
        if (nextLocked) {
          webhookResult = await disconnectBotWebhookSafe({ db: env.DB, env, bot, dropPending: false });
        } else if (bot.approval_status === 'APPROVED' && Number(bot.is_enabled) === 1) {
          const policy = await getSellerTelegramBotGlobalPolicy(env.DB);
          if (policy.global_enabled && sellerEligibleForWebhook) {
            webhookResult = await syncBotWebhookAndMenu({
              db: env.DB,
              env,
              bot: { ...bot, admin_locked: 0 },
              sellerSlug: String(seller?.slug || sellerId),
              origin: shopOrigin,
            });
          } else {
            webhookResult = { ok: true, skipped_reason: !policy.global_enabled ? 'GLOBAL_DISABLED' : 'SELLER_NOT_ELIGIBLE' };
          }
        }

        await logAdminAudit(env.DB, {
          actorName: adminActor,
          action: nextLocked ? 'ADMIN_SELLER_TG_BOT_LOCKED' : 'ADMIN_SELLER_TG_BOT_UNLOCKED',
          targetId: sellerId,
          targetUser: bot.bot_username,
          severity: nextLocked ? 'CRITICAL' : 'INFO',
          details: { admin_locked: nextLocked, reason, webhookResult },
        });

        return new Response(JSON.stringify({ success: true, admin_locked: nextLocked, webhook: webhookResult }), {
          status: 200,
          headers: CORS_HEADERS,
        });
      }

      if (action === 'inspect') {
        const botToken = await decryptGatewaySecret(bot.bot_token_encrypted, env.MARKETPLACE_CODE_KEY);
        const info = await telegramGetWebhookInfo(botToken, env.fetchImpl || fetch);
        return new Response(
          JSON.stringify({
            success: info.ok,
            webhook_info: info.result
              ? {
                  url_configured: Boolean(info.result.url),
                  expected_url_matches:
                    info.result.url === buildSellerWebhookUrl(shopOrigin, bot.bot_public_id),
                  pending_update_count: Number(info.result.pending_update_count || 0),
                  last_error_message: info.result.last_error_message || null,
                  last_error_date: info.result.last_error_date || null,
                }
              : null,
            error: info.ok ? undefined : info.description,
          }),
          { status: info.ok ? 200 : 502, headers: CORS_HEADERS }
        );
      }
    }

    return new Response(JSON.stringify({ success: false, error: 'Invalid route.' }), {
      status: 404,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Seller Telegram Bot admin error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
