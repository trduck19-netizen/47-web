/**
 * Public & Buyer Digital Commerce API Router (`/api/digital/*`)
 *
 * Routes:
 * - GET    /api/digital/features
 * - GET    /api/digital/catalog/:id/offers
 * - GET    /api/digital/watch
 * - POST   /api/digital/watch
 * - PATCH  /api/digital/watch/:id
 * - DELETE /api/digital/watch/:id
 * - POST   /api/digital/watch/notifications/:id/read
 * - GET    /api/digital/bundles
 * - GET    /api/digital/bundles/:id
 * - POST   /api/digital/bundles/:id/quotes
 */

import { verifyMemberAuth } from '../../services/mission_service';
import { ensureMarketplaceSchema } from '../../services/d1_service';
import {
  getDigitalPublicCorsHeaders,
  getPublicDigitalFeatures,
} from '../../services/digital_feature_service';
import { getCatalogOffers } from '../../services/digital_offer_service';
import {
  createWatchRule,
  deleteWatchRule,
  listUserWatches,
  markWatchNotificationRead,
  updateWatchRule,
} from '../../services/digital_watch_service';
import {
  createDigitalBundleQuote,
  listPublicActiveBundles,
} from '../../services/digital_bundle_service';

export interface DigitalPublicEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

function jsonResp(body: unknown, status: number, methods = 'GET, POST, PATCH, DELETE, OPTIONS'): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: getDigitalPublicCorsHeaders(methods),
  });
}

export async function handleDigitalPublicRequest(
  request: Request,
  env: DigitalPublicEnv,
  subpath: string
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getDigitalPublicCorsHeaders() });
  }
  if (!env.DB) {
    return jsonResp({ success: false, error: 'Database chưa sẵn sàng.' }, 500);
  }

  try {
    const cleanPath = subpath.replace(/^\/+|\/+$/g, '');
    const segments = cleanPath ? cleanPath.split('/').filter(Boolean) : [];
    const method = request.method.toUpperCase();
    const url = new URL(request.url);

    // 1. GET /api/digital/features (public boolean + supported map only, zero admin info)
    if (segments.length === 1 && segments[0] === 'features' && method === 'GET') {
      const payload = await getPublicDigitalFeatures(env.DB);
      return jsonResp({ success: true, ...payload }, 200);
    }

    await ensureMarketplaceSchema(env.DB);

    // 2. GET /api/digital/catalog/:id/offers
    if (segments.length === 3 && segments[0] === 'catalog' && segments[2] === 'offers' && method === 'GET') {
      const lookupId = decodeURIComponent(segments[1]);
      const res = await getCatalogOffers(env.DB, lookupId, {
        variantKey: url.searchParams.get('variant_key') || undefined,
        region: url.searchParams.get('region') || undefined,
        platform: url.searchParams.get('platform') || undefined,
      });
      if (!res.ok) {
        return jsonResp(
          { success: false, code: res.code, error: res.error, error_en: res.error_en },
          res.status
        );
      }
      return jsonResp(
        {
          success: true,
          catalog_item: res.catalog_item,
          offers: res.offers,
          total_unique_stock: res.total_unique_stock,
          min_offers_to_display: res.min_offers_to_display,
          comparison_ready: res.comparison_ready,
        },
        200
      );
    }

    // 3. /api/digital/watch* (member authenticated)
    if (segments[0] === 'watch') {
      const auth = await verifyMemberAuth(request, env as any);
      if (!auth.authorized || !auth.member) {
        return jsonResp(
          { success: false, code: 'UNAUTHORIZED', error: auth.error || 'Vui lòng đăng nhập để sử dụng Săn mã.' },
          401
        );
      }
      const userId = String(auth.member.id);

      // GET /api/digital/watch
      if (segments.length === 1 && method === 'GET') {
        const data = await listUserWatches(env.DB, userId);
        return jsonResp({ success: true, ...data }, 200);
      }

      // POST /api/digital/watch
      if (segments.length === 1 && method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const res = await createWatchRule(env.DB, userId, body);
        if (!res.ok) {
          return jsonResp(
            { success: false, code: res.code, error: res.error, error_en: res.error_en, rule: res.rule },
            res.status
          );
        }
        return jsonResp({ success: true, rule: res.rule }, res.status);
      }

      // POST /api/digital/watch/notifications/:id/read
      if (segments.length === 4 && segments[1] === 'notifications' && segments[3] === 'read' && method === 'POST') {
        const notifId = decodeURIComponent(segments[2]);
        await markWatchNotificationRead(env.DB, userId, notifId);
        return jsonResp({ success: true }, 200);
      }

      // PATCH /api/digital/watch/:id
      if (segments.length === 2 && method === 'PATCH') {
        const ruleId = decodeURIComponent(segments[1]);
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const res = await updateWatchRule(env.DB, userId, ruleId, body);
        if (!res.ok) {
          return jsonResp(
            { success: false, code: res.code, error: res.error, error_en: res.error_en },
            res.status
          );
        }
        return jsonResp({ success: true, rule: res.rule }, 200);
      }

      // DELETE /api/digital/watch/:id
      if (segments.length === 2 && method === 'DELETE') {
        const ruleId = decodeURIComponent(segments[1]);
        const res = await deleteWatchRule(env.DB, userId, ruleId);
        if (!res.ok) {
          return jsonResp({ success: false, error: res.error }, res.status);
        }
        return jsonResp({ success: true }, 200);
      }
    }

    // 4. /api/digital/bundles*
    if (segments[0] === 'bundles') {
      // GET /api/digital/bundles
      if (segments.length === 1 && method === 'GET') {
        const res = await listPublicActiveBundles(env.DB, {
          sellerId: url.searchParams.get('seller_id') || undefined,
          limit: Number(url.searchParams.get('limit') || 20),
        });
        if (!res.ok) {
          return jsonResp(
            { success: false, code: res.code, error: res.error, error_en: res.error_en },
            res.status
          );
        }
        return jsonResp({ success: true, bundles: res.bundles || [] }, 200);
      }

      // GET /api/digital/bundles/:id
      if (segments.length === 2 && method === 'GET') {
        const campaignId = decodeURIComponent(segments[1]);
        const res = await listPublicActiveBundles(env.DB, { campaignId, limit: 1 });
        if (!res.ok) {
          return jsonResp(
            { success: false, code: res.code, error: res.error, error_en: res.error_en },
            res.status
          );
        }
        const bundle = (res.bundles || [])[0] || null;
        if (!bundle) {
          return jsonResp({ success: false, code: 'BUNDLE_NOT_FOUND', error: 'Không tìm thấy chương trình combo.' }, 404);
        }
        return jsonResp({ success: true, bundle }, 200);
      }

      // POST /api/digital/bundles/:id/quotes
      if (segments.length === 3 && segments[2] === 'quotes' && method === 'POST') {
        const auth = await verifyMemberAuth(request, env as any);
        if (!auth.authorized || !auth.member) {
          return jsonResp(
            { success: false, code: 'UNAUTHORIZED', error: auth.error || 'Vui lòng đăng nhập để tạo báo giá combo.' },
            401
          );
        }
        const campaignId = decodeURIComponent(segments[1]);
        const body = (await request.json().catch(() => ({}))) as any;
        const res = await createDigitalBundleQuote(env.DB, {
          campaignId,
          buyerId: String(auth.member.id),
          selections: Array.isArray(body?.selections) ? body.selections : Array.isArray(body?.items) ? body.items : [],
        });
        if (!res.ok) {
          return jsonResp(
            { success: false, code: res.code, error: res.error, error_en: res.error_en },
            res.status
          );
        }
        return jsonResp({ success: true, quote: res.quote }, res.status);
      }
    }

    return jsonResp({ success: false, error: 'Route digital commerce không tồn tại.' }, 404);
  } catch (err: any) {
    console.error('[DigitalPublicAPI Error]', err);
    return jsonResp({ success: false, error: err?.message || 'Lỗi máy chủ.' }, 500);
  }
}
