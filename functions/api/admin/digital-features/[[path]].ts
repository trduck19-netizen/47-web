/**
 * Admin Digital Features Control Center API (`/api/admin/digital-features/*`)
 *
 * Scopes (Rule 8):
 * - GET   endpoints -> `DIGITAL_FEATURES_READ`
 * - POST/PATCH endpoints -> `DIGITAL_FEATURES_MANAGE`
 *
 * Routes:
 * - GET   /api/admin/digital-features
 * - PATCH /api/admin/digital-features/:key
 * - GET   /api/admin/digital-features/audit
 * - GET   /api/admin/digital-features/catalog-items
 * - POST  /api/admin/digital-features/catalog-items
 * - GET   /api/admin/digital-features/offer-links
 * - POST  /api/admin/digital-features/offer-links
 * - PATCH /api/admin/digital-features/offer-links/:id
 */

import { verifyAdminAuth } from '../../../services/mission_service';
import { ensureMarketplaceSchema } from '../../../services/d1_service';
import {
  getAdminDigitalFeatures,
  getDigitalAdminCorsHeaders,
  listDigitalFeatureAuditLogs,
  updateDigitalFeatureFlag,
} from '../../../services/digital_feature_service';
import {
  listCatalogItemsAdmin,
  listOfferLinksAdmin,
  moderateOfferLinkAdmin,
  upsertCatalogItemAdmin,
  upsertOfferLinkAdmin,
} from '../../../services/digital_offer_service';

export interface AdminDigitalFeaturesEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

function jsonResp(request: Request, body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: getDigitalAdminCorsHeaders(request),
  });
}

export async function handleAdminDigitalFeaturesRequest(
  request: Request,
  env: AdminDigitalFeaturesEnv,
  subpath: string
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: getDigitalAdminCorsHeaders(request) });
  }
  if (!env.DB) {
    return jsonResp(request, { success: false, error: 'Database is not ready.' }, 500);
  }

  try {
    const cleanPath = subpath.replace(/^\/+|\/+$/g, '');
    const segments = cleanPath ? cleanPath.split('/').filter(Boolean) : [];
    const method = request.method.toUpperCase();
    const isRead = method === 'GET';
    const requiredScope = isRead ? 'DIGITAL_FEATURES_READ' : 'DIGITAL_FEATURES_MANAGE';

    const auth = await verifyAdminAuth(request, env as any, requiredScope);
    if (!auth.authorized) {
      return jsonResp(
        request,
        {
          success: false,
          code: auth.statusCode === 403 ? 'FORBIDDEN' : 'UNAUTHORIZED',
          error: auth.error || `Administrator permission required (${requiredScope}).`,
        },
        auth.statusCode || 401
      );
    }

    await ensureMarketplaceSchema(env.DB);
    const url = new URL(request.url);
    const actorName = auth.adminName || auth.adminId || 'Admin';
    const actorEmail = (auth as any).adminEmail || '';
    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      '';

    // 1. GET /api/admin/digital-features
    if (segments.length === 0 && method === 'GET') {
      const features = await getAdminDigitalFeatures(env.DB);
      return jsonResp(
        request,
        {
          success: true,
          features,
          summary: {
            total: features.length,
            supported_count: features.filter((f) => f.supported).length,
            enabled_count: features.filter((f) => f.effective_enabled).length,
            roadmap_count: features.filter((f) => !f.supported).length,
          },
        },
        200
      );
    }

    // 2. GET /api/admin/digital-features/audit
    if (segments.length === 1 && segments[0] === 'audit' && method === 'GET') {
      const limit = Number(url.searchParams.get('limit') || 40);
      const logs = await listDigitalFeatureAuditLogs(env.DB, limit);
      return jsonResp(request, { success: true, logs }, 200);
    }

    // 3. GET / POST /api/admin/digital-features/catalog-items
    if (segments.length === 1 && segments[0] === 'catalog-items') {
      if (method === 'GET') {
        const items = await listCatalogItemsAdmin(env.DB, Number(url.searchParams.get('limit') || 100));
        return jsonResp(request, { success: true, items }, 200);
      }
      if (method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const res = await upsertCatalogItemAdmin(env.DB, body, { name: actorName, email: actorEmail });
        if (!res.ok) return jsonResp(request, { success: false, error: res.error }, res.status);
        return jsonResp(request, { success: true, item: res.item }, res.status);
      }
    }

    // 4. GET / POST / PATCH /api/admin/digital-features/offer-links(/:id)
    if (segments[0] === 'offer-links') {
      if (segments.length === 1 && method === 'GET') {
        const links = await listOfferLinksAdmin(env.DB, {
          catalogItemId: url.searchParams.get('catalog_item_id') || undefined,
          status: url.searchParams.get('status') || undefined,
          limit: Number(url.searchParams.get('limit') || 100),
        });
        return jsonResp(request, { success: true, links }, 200);
      }
      if (segments.length === 1 && method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
        const res = await upsertOfferLinkAdmin(env.DB, body, { name: actorName, email: actorEmail });
        if (!res.ok) return jsonResp(request, { success: false, error: res.error }, res.status);
        return jsonResp(request, { success: true, link: res.link }, res.status);
      }
      if (segments.length === 2 && method === 'PATCH') {
        const linkId = decodeURIComponent(segments[1]);
        const body = (await request.json().catch(() => ({}))) as any;
        const res = await moderateOfferLinkAdmin(
          env.DB,
          linkId,
          String(body?.approval_status || ''),
          String(body?.notes || ''),
          { name: actorName, email: actorEmail }
        );
        if (!res.ok) return jsonResp(request, { success: false, error: res.error }, res.status);
        return jsonResp(request, { success: true }, 200);
      }
    }

    // 5. PATCH /api/admin/digital-features/:key (toggle & config update with optimistic concurrency)
    if (segments.length === 1 && method === 'PATCH') {
      const featureKey = decodeURIComponent(segments[0]);
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      const res = await updateDigitalFeatureFlag(env.DB, {
        key: featureKey,
        enabled: body.enabled,
        expectedVersion: body.expectedVersion ?? body.expected_version,
        config: body.config,
        actorName,
        actorEmail,
        ipAddress: clientIp,
      });
      if (!res.ok) {
        return jsonResp(
          request,
          {
            success: false,
            code: res.code,
            error: res.error,
            ...(res.latest ? { latest: res.latest } : {}),
          },
          res.status
        );
      }
      return jsonResp(request, { success: true, feature: res.feature }, 200);
    }

    return jsonResp(request, { success: false, error: 'Admin digital features route not found.' }, 404);
  } catch (err: any) {
    console.error('[AdminDigitalFeaturesAPI Error]', err);
    return jsonResp(request, { success: false, error: err?.message || 'Internal server error.' }, 500);
  }
}

export const onRequest: PagesFunction<AdminDigitalFeaturesEnv> = async (context) => {
  const pathParam = context.params.path;
  const subpath = Array.isArray(pathParam) ? pathParam.join('/') : String(pathParam || '');
  return handleAdminDigitalFeaturesRequest(context.request, context.env, subpath);
};
