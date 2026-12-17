import { initializeD1, ensureMarketplaceSchema, ensureSchemaUpgrades } from '../services/d1_service';
import { verifyAdminAuth } from '../services/mission_service';
import {
  confirmReceivedAndRelease,
  fileOrderDispute,
  autoReleaseDueEscrow,
  resolveAdminDispute,
} from '../services/escrow_service';
import {
  getProductReviews,
  createProductReview,
  approveReview,
  rejectReview,
  deleteReview,
  listAdminReviews,
} from '../services/review_service';
import { authenticateCaller } from '../services/auth_service';
import { extractUserAiKeyFromRequest } from '../services/user_ai_api_service';
import { timingSafeEqualStr } from '../services/seller_sepay_service';
import type { WorkerRouteContext } from './route_types';

/**
 * Handles legacy admin DB diagnostics & initialization endpoints:
 * - /api/db-status
 * - /api/init-database
 */
export async function handleLegacyDbDiagnosticsRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, pathname } = routeCtx;

  // 0. /api/db-status
  if (pathname === '/api/db-status') {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, connected: false, message: 'D1 binding DB is missing' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const dbStatusAuth = await verifyAdminAuth(request, env as any, 'SYSTEM_DIAGNOSTICS_READ');
    if (!dbStatusAuth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: dbStatusAuth.error || 'Unauthorized: SYSTEM_DIAGNOSTICS_READ permission required' }),
        {
          status: dbStatusAuth.statusCode || 401,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        }
      );
    }
    try {
      const res = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<any>();
      const tables = (res.results || []).map((r: any) => r.name);
      const counts: Record<string, number> = {};
      for (const t of tables) {
        try {
          const c = await env.DB.prepare(`SELECT COUNT(*) as cnt FROM "${t}"`).first<any>();
          counts[t] = Number(c?.cnt ?? 0);
        } catch {
          counts[t] = -1;
        }
      }

      let apiKeysSummary: any[] = [];
      try {
        const keysRes = await env.DB.prepare('SELECT id, key_name, key_prefix, scope, is_active, expires_at FROM mission_ai_api_keys').all<any>();
        apiKeysSummary = (keysRes.results || []).map((k: any) => ({
          id: k.id,
          name: k.key_name,
          prefix: k.key_prefix,
          scope: k.scope,
          active: k.is_active,
          expires: k.expires_at || 'Permanent',
        }));
      } catch {}

      return new Response(
        JSON.stringify({
          success: true,
          connected: true,
          databaseId: 'f1c32d22-9ad3-41a7-93a4-e9025240c6b2',
          totalTables: tables.length,
          tables,
          counts,
          apiKeys: apiKeysSummary,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        }
      );
    } catch (e: any) {
      return new Response(JSON.stringify({ success: false, connected: false, error: e?.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  // 0.1. /api/init-database (Full Database Migration & Multi-industry Schema)
  if (pathname === '/api/init-database') {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const initAuth = await verifyAdminAuth(request, env as any, 'SYSTEM_MAINTENANCE_MANAGE');
    if (!initAuth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: initAuth.error || 'Unauthorized: SYSTEM_MAINTENANCE_MANAGE permission required' }),
        {
          status: initAuth.statusCode || 401,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        }
      );
    }
    try {
      await initializeD1(env.DB);
      await ensureMarketplaceSchema(env.DB);
      await ensureSchemaUpgrades(env.DB);
      await env.DB.prepare("DELETE FROM store_products WHERE id = 'sp_test_1' OR LOWER(id) LIKE '%test%' OR LOWER(title) LIKE '%test%';")
        .run()
        .catch(() => {});
      await env.DB.prepare("DELETE FROM inventory_codes WHERE product_id = 'sp_test_1' OR LOWER(product_id) LIKE '%test%';")
        .run()
        .catch(() => {});

      const extraStmts = [
        `CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY,
          industry_id TEXT NOT NULL,
          name TEXT NOT NULL,
          slug TEXT UNIQUE NOT NULL,
          icon TEXT,
          description TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE TABLE IF NOT EXISTS products (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          slug TEXT UNIQUE NOT NULL,
          industry_id TEXT NOT NULL,
          category_id TEXT,
          product_type TEXT NOT NULL DEFAULT 'physical',
          original_price INTEGER NOT NULL DEFAULT 0,
          current_price INTEGER NOT NULL DEFAULT 0,
          discount_percent INTEGER NOT NULL DEFAULT 0,
          stock_quantity INTEGER NOT NULL DEFAULT 0,
          thumbnail_url TEXT,
          images_json TEXT,
          description TEXT,
          specifications_json TEXT,
          brand_name TEXT,
          rating_avg REAL NOT NULL DEFAULT 5.0,
          rating_count INTEGER NOT NULL DEFAULT 0,
          sold_count INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE TABLE IF NOT EXISTS product_variants (
          id TEXT PRIMARY KEY,
          product_id TEXT NOT NULL,
          sku TEXT UNIQUE NOT NULL,
          variant_name TEXT NOT NULL,
          attributes_json TEXT,
          price INTEGER NOT NULL,
          original_price INTEGER,
          stock_quantity INTEGER NOT NULL DEFAULT 0,
          image_url TEXT,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
        )`,
        `CREATE TABLE IF NOT EXISTS vouchers (
          id TEXT PRIMARY KEY,
          code TEXT UNIQUE NOT NULL,
          title TEXT NOT NULL,
          description TEXT,
          discount_type TEXT NOT NULL DEFAULT 'fixed',
          discount_value INTEGER NOT NULL DEFAULT 0,
          min_order_value INTEGER NOT NULL DEFAULT 0,
          max_discount_amount INTEGER,
          voucher_scope TEXT NOT NULL DEFAULT 'platform',
          applicable_industry_ids TEXT,
          start_time TEXT,
          end_time TEXT,
          usage_limit INTEGER NOT NULL DEFAULT 1000,
          used_count INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE TABLE IF NOT EXISTS shipping_orders (
          id TEXT PRIMARY KEY,
          order_id TEXT UNIQUE NOT NULL,
          carrier_code TEXT NOT NULL,
          tracking_code TEXT NOT NULL,
          shipping_fee INTEGER NOT NULL DEFAULT 0,
          sender_name TEXT,
          sender_phone TEXT,
          sender_address TEXT,
          recipient_name TEXT NOT NULL,
          recipient_phone TEXT NOT NULL,
          recipient_address TEXT NOT NULL,
          weight_grams INTEGER NOT NULL DEFAULT 500,
          shipping_status TEXT NOT NULL DEFAULT 'created',
          status_timeline_json TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
        `CREATE TABLE IF NOT EXISTS platform_leads (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          phone TEXT NOT NULL,
          email TEXT,
          service_type TEXT NOT NULL,
          estimated_budget TEXT,
          notes TEXT,
          status TEXT NOT NULL DEFAULT 'new',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`,
      ];

      for (const stmt of extraStmts) {
        await env.DB.prepare(stmt).run().catch(() => {});
      }

      const res = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all<any>();
      const tables = (res.results || []).map((r: any) => r.name);

      return new Response(
        JSON.stringify({
          success: true,
          message: 'All 47+ D1 tables initialized successfully!',
          totalTables: tables.length,
          tables,
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        }
      );
    } catch (e: any) {
      return new Response(JSON.stringify({ success: false, error: e?.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  return null;
}

/**
 * Handles Sections 5b–5g: 168h Escrow protection, buyer disputes,
 * auto-release escrow, public product reviews, and admin review moderation.
 */
export async function handleEscrowAndReviewRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, url, pathname, method } = routeCtx;

  // 5b. /api/orders/:id/confirm-received (168h Escrow: Buyer confirms receipt -> Release funds to seller)
  if (pathname.match(/^\/api\/orders\/([^\/]+)\/confirm-received$/)) {
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
    }
    if (method === 'POST') {
      if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
      const authHeader = request.headers.get('Authorization') || '';
      const token = extractUserAiKeyFromRequest(request) || authHeader.replace(/^Bearer\s+/i, '').trim();
      const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET, { requiredScope: 'disputes' });
      if (!auth.authenticated || !auth.member) {
        const status = auth.required_scope ? 403 : 401;
        return new Response(
          JSON.stringify({ success: false, message: auth.error || 'Valid sign-in required to confirm delivery.', code: auth.required_scope ? 'MISSING_SCOPE' : 'UNAUTHORIZED' }),
          {
            status,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          }
        );
      }
      const match = pathname.match(/^\/api\/orders\/([^\/]+)\/confirm-received$/);
      const orderId = match ? match[1] : '';
      const userId = auth.member.id;
      const roleUpper = String(auth.member.role || '').toUpperCase();
      const isAdmin = auth.authType !== 'USER_AI_KEY' && (roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN');
      const result = await confirmReceivedAndRelease(env.DB, orderId, userId, `user_${userId}`, isAdmin);
      return new Response(JSON.stringify(result), {
        status: result.success ? 200 : 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  // 5c. /api/orders/:id/dispute (168h Escrow: Buyer opens dispute within 168h -> Freeze funds pending Admin review)
  if (pathname.match(/^\/api\/orders\/([^\/]+)\/dispute$/)) {
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
    }
    if (method === 'POST') {
      if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
      const authHeader = request.headers.get('Authorization') || '';
      const token = extractUserAiKeyFromRequest(request) || authHeader.replace(/^Bearer\s+/i, '').trim();
      const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET, { requiredScope: 'disputes' });
      if (!auth.authenticated || !auth.member) {
        const status = auth.required_scope ? 403 : 401;
        return new Response(
          JSON.stringify({ success: false, message: auth.error || 'Valid sign-in required to dispute an order.', code: auth.required_scope ? 'MISSING_SCOPE' : 'UNAUTHORIZED' }),
          {
            status,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          }
        );
      }
      const match = pathname.match(/^\/api\/orders\/([^\/]+)\/dispute$/);
      const orderId = match ? match[1] : '';
      const userId = auth.member.id;
      const body: any = await request.json().catch(() => ({}));
      const reason = body?.reason || 'Defective item or item not received';
      const detail = body?.detail || '';
      const result = await fileOrderDispute(env.DB, { orderId, userId, reason, detail });
      if (result.success) {
        try {
          const dispOrd = await env.DB
            .prepare('SELECT id, order_code, seller_id FROM seller_orders WHERE id = ? LIMIT 1')
            .bind(orderId)
            .first<{ id: string; order_code?: string; seller_id?: string }>()
            .catch(() => null);
          if (dispOrd?.seller_id) {
            const { enqueueSellerEventWebhook } = await import('../services/seller_event_webhook_service');
            enqueueSellerEventWebhook({
              db: env.DB,
              env: env as any,
              ctx: routeCtx.ctx,
              sellerId: String(dispOrd.seller_id),
              eventType: 'order.disputed',
              data: {
                dispute_id: (result as any).disputeId || null,
                order_id: orderId,
                order_code: dispOrd.order_code || null,
                reason,
              },
            });
          }
        } catch {}
      }
      return new Response(JSON.stringify(result), {
        status: result.success ? 200 : 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  // 5d. /api/orders/auto-release-escrow (168h Escrow: Auto-release after 168h without dispute — POST only)
  if (pathname === '/api/orders/auto-release-escrow') {
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Cron-Secret, X-Admin-Key' } });
    }
    if (method !== 'POST') {
      return new Response(JSON.stringify({ success: false, error: 'Method Not Allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', Allow: 'POST, OPTIONS' },
      });
    }
    if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
    const authHeader = request.headers.get('Authorization') || '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
    const headerCronSecret = String(request.headers.get('X-Cron-Secret') || '').trim();
    const suppliedCron = bearerToken || headerCronSecret;
    const configuredCron = String(env.CRON_SECRET || '').trim();
    const isCronSecret = Boolean(configuredCron.length >= 16 && suppliedCron && timingSafeEqualStr(suppliedCron, configuredCron));
    const escrowAdminAuth = isCronSecret ? { authorized: true } : await verifyAdminAuth(request, env as any, 'ESCROW_MANAGE');
    if (!isCronSecret && !escrowAdminAuth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: 'ESCROW_MANAGE permission or valid Cron Secret required to run escrow auto-release.' }),
        {
          status: (escrowAdminAuth as any).statusCode || 401,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        }
      );
    }
    const result = await autoReleaseDueEscrow(env.DB, 'system_auto_release_168h');
    return new Response(JSON.stringify({ success: true, ...result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    });
  }

  // 5e. /api/admin/orders/:id/resolve-dispute (Admin dispute resolution: RELEASE or REFUND)
  if (pathname.match(/^\/api\/admin\/orders\/([^\/]+)\/resolve-dispute$/)) {
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
    }
    if (method === 'POST') {
      if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
      const disputeAdminAuth = await verifyAdminAuth(request, env as any, 'ORDERS_DISPUTES_MANAGE');
      if (!disputeAdminAuth.authorized) {
        return new Response(
          JSON.stringify({ success: false, message: disputeAdminAuth.error || 'ORDERS_DISPUTES_MANAGE permission required to resolve order disputes.' }),
          {
            status: disputeAdminAuth.statusCode || 403,
            headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
          }
        );
      }
      const match = pathname.match(/^\/api\/admin\/orders\/([^\/]+)\/resolve-dispute$/);
      const orderId = match ? match[1] : '';
      const adminId = disputeAdminAuth.adminId || 'admin';
      const body: any = await request.json().catch(() => ({}));
      const resolution = body?.resolution === 'REFUND' ? 'REFUND' : 'RELEASE';
      const note = body?.note || '';
      const result = await resolveAdminDispute(env.DB, { orderId, resolution, adminId, note });
      return new Response(JSON.stringify(result), {
        status: result.success ? 200 : 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  // 5f. /api/products/:id/reviews & /api/reviews (Public reviews & ratings)
  if (pathname.match(/^\/api\/products\/([^\/]+)\/reviews$/) || pathname === '/api/reviews') {
    const prodMatch = pathname.match(/^\/api\/products\/([^\/]+)\/reviews$/);
    const productId = prodMatch ? prodMatch[1] : url.searchParams.get('productId');
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
    }
    if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
    if (method === 'GET') {
      if (!productId) {
        return new Response(JSON.stringify({ success: false, message: 'Missing productId' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      let currentUserId: string | undefined = undefined;
      if (token) {
        const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
        if (auth.authenticated && auth.member) {
          currentUserId = auth.member.id;
        }
      }
      const reviewsData = await getProductReviews(env.DB, productId, currentUserId);
      return new Response(JSON.stringify({ success: true, ...reviewsData }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    if (method === 'POST') {
      const authHeader = request.headers.get('Authorization') || '';
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      const auth = await authenticateCaller(env.DB, token, env.JWT_SECRET);
      if (!auth.authenticated || !auth.member) {
        return new Response(JSON.stringify({ success: false, message: 'Please sign in to submit a product review.', code: 'UNAUTHORIZED' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
      const userId = auth.member.id;
      const body: any = await request.json().catch(() => ({}));
      const targetProductId = productId || body?.productId;
      const rating = Number(body?.rating);
      const comment = String(body?.comment || '');
      const userName = auth.member.display_name || auth.member.username || 'Customer';

      if (!targetProductId) {
        return new Response(JSON.stringify({ success: false, message: 'Missing productId', code: 'MISSING_PRODUCT_ID' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }

      const result = await createProductReview(env.DB, {
        productId: targetProductId,
        userId,
        userName,
        rating,
        comment,
      });

      return new Response(JSON.stringify(result), {
        status: result.success ? 200 : result.code === 'NOT_PURCHASED' ? 403 : 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  // 5g. /api/admin/reviews (Admin review moderation: list, approve, reject, delete)
  if (pathname === '/api/admin/reviews' || pathname.startsWith('/api/admin/reviews/')) {
    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': '*' } });
    }
    if (!env.DB) return new Response(JSON.stringify({ success: false, message: 'D1 binding DB is missing' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });

    const reviewsAdminAuth = await verifyAdminAuth(request, env as any, 'REVIEWS_MANAGE');
    if (!reviewsAdminAuth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: reviewsAdminAuth.error || 'REVIEWS_MANAGE permission required to moderate reviews.' }),
        {
          status: reviewsAdminAuth.statusCode || 403,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        }
      );
    }
    if (pathname === '/api/admin/reviews' && method === 'GET') {
      const status = url.searchParams.get('status') || undefined;
      const listRes = await listAdminReviews(env.DB, status);
      return new Response(JSON.stringify(listRes), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const approveMatch = pathname.match(/^\/api\/admin\/reviews\/([^\/]+)\/approve$/);
    if (approveMatch && method === 'POST') {
      const res = await approveReview(env.DB, approveMatch[1]);
      return new Response(JSON.stringify(res), {
        status: res.success ? 200 : 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const rejectMatch = pathname.match(/^\/api\/admin\/reviews\/([^\/]+)\/reject$/);
    if (rejectMatch && method === 'POST') {
      const body: any = await request.json().catch(() => ({}));
      const res = await rejectReview(env.DB, rejectMatch[1], body?.adminNote);
      return new Response(JSON.stringify(res), {
        status: res.success ? 200 : 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const deleteMatch = pathname.match(/^\/api\/admin\/reviews\/([^\/]+)$/);
    if (deleteMatch && method === 'DELETE') {
      const res = await deleteReview(env.DB, deleteMatch[1]);
      return new Response(JSON.stringify(res), {
        status: res.success ? 200 : 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
  }

  return null;
}
