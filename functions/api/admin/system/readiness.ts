import { verifyAdminAuth } from '../../../services/mission_service';
import { buildSystemReadinessReport } from '../../../services/system_readiness_service';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'X-Robots-Tag': 'noindex, nofollow',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * GET /api/admin/system/readiness
 *
 * SUPER_ADMIN-only configuration activation readiness (catalog Tier 13).
 * Returns ONLY booleans and status enums per integration group — never any secret value.
 */
export const onRequestGet: PagesFunction<Record<string, any>> = async (context) => {
  const { request, env } = context;
  const auth = await verifyAdminAuth(request, env as any, 'SYSTEM_READINESS_READ');
  if (!auth.authorized) {
    return new Response(
      JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Administrator privileges required.' }),
      { status: auth.statusCode || 401, headers: CORS_HEADERS }
    );
  }
  if (!auth.isSuperAdminOwner) {
    return new Response(
      JSON.stringify({ success: false, code: 'SUPER_ADMIN_REQUIRED', error: 'System readiness is restricted to SUPER_ADMIN.' }),
      { status: 403, headers: CORS_HEADERS }
    );
  }

  const report = buildSystemReadinessReport((env || {}) as Record<string, unknown>);
  return new Response(JSON.stringify({ success: true, readiness: report }), { status: 200, headers: CORS_HEADERS });
};
