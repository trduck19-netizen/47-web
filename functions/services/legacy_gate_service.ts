/**
 * Legacy Game/Giftcode Portal Cutover Gate (Phase 1 - Wave 1.1)
 *
 * Defaults to `false` (410 Gone) for Universal Mall commerce mode.
 * Legacy contract tests may pass `env.ENABLE_LEGACY_GAME_PORTAL = 'true'`
 * to verify backward-compatible legacy behavior.
 */

import { verifyAdminAuth, verifyMemberAuth } from './mission_service';

export const LEGACY_GAME_PORTAL_DISABLED_CODE = 'LEGACY_GAME_PORTAL_DISABLED';

const EXEMPT_COMMERCIAL_ICON_SLUGS = new Set<string>([
  'physical-default',
  'physical_goods',
  'universal-digital',
  'digital_service',
  'hiep-khach-hanh',
  'shadow-fight-4-arena-vtc-game',
]);

export function isLegacyGamePortalEnabled(env?: { ENABLE_LEGACY_GAME_PORTAL?: unknown } | null): boolean {
  return String(env?.ENABLE_LEGACY_GAME_PORTAL ?? '').trim().toLowerCase() === 'true';
}

export function isExemptCommercialAssetPath(pathnameOrFilename: string): boolean {
  const raw = String(pathnameOrFilename || '').split('?')[0].trim().toLowerCase();
  if (!raw) return false;
  const filename = raw.replace(/^\/game_icons\//, '').replace(/^\/+/, '');
  if (!filename || filename.includes('/') || filename.includes('\\')) return false;
  const dotIdx = filename.lastIndexOf('.');
  const slug = (dotIdx >= 0 ? filename.slice(0, dotIdx) : filename).replace(/-thumb(?:-256)?$/i, '');
  return EXEMPT_COMMERCIAL_ICON_SLUGS.has(slug);
}

export async function hasActiveCommercialProductForIcon(
  db: D1Database | undefined,
  baseSlug: string
): Promise<boolean> {
  const cleanSlug = String(baseSlug || '').trim().toLowerCase();
  if (!db || !cleanSlug) return false;
  try {
    const pattern = `%/game_icons/${cleanSlug}.%`;
    const row = await db
      .prepare(
        `SELECT 1 AS has_commercial_product
         FROM seller_products
         WHERE deleted_at IS NULL
           AND UPPER(COALESCE(status, '')) IN ('APPROVED', 'ACTIVE')
           AND (
             LOWER(COALESCE(game_slug, '')) = ?
             OR LOWER(COALESCE(cover_url, '')) LIKE ?
             OR LOWER(COALESCE(images_json, '')) LIKE ?
           )
         LIMIT 1`
      )
      .bind(cleanSlug, pattern, pattern)
      .first<{ has_commercial_product?: number }>();
    return Number((row as any)?.has_commercial_product || 0) === 1;
  } catch {
    return false;
  }
}

export function buildLegacyPortalGoneResponse(extraHeaders?: Record<string, string>): Response {
  return new Response(
    JSON.stringify({
      success: false,
      code: LEGACY_GAME_PORTAL_DISABLED_CODE,
      error: 'Legacy game/giftcode portal has been permanently discontinued (410 Gone).',
      message: 'The legacy free game/giftcode portal has been permanently discontinued.',
    }),
    {
      status: 410,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=300',
        'X-Robots-Tag': 'noindex, nofollow',
        ...(extraHeaders || {}),
      },
    }
  );
}

export async function requireAuthBeforeLegacyGone(
  request: Request,
  env: any,
  mode: 'admin' | 'member' = 'admin'
): Promise<Response> {
  const corsHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-API-Key, x-api-key',
  };
  if (mode === 'member') {
    const auth = await verifyMemberAuth(request, env);
    if (!auth.authorized || !auth.member) {
      return new Response(
        JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Authentication required.' }),
        { status: 401, headers: corsHeaders }
      );
    }
    return buildLegacyPortalGoneResponse();
  }
  const adminAuth = await verifyAdminAuth(request, env);
  if (!adminAuth.authorized) {
    return new Response(
      JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: adminAuth.error || 'Admin authentication required.' }),
      { status: 401, headers: corsHeaders }
    );
  }
  return buildLegacyPortalGoneResponse();
}

export function handleLegacyUiCutover(pathname: string, method: string, env: any): Response | null {
  if ((method !== 'GET' && method !== 'HEAD') || isLegacyGamePortalEnabled(env)) {
    return null;
  }
  const raw = String(pathname || '').toLowerCase().replace(/\/+$/, '') || '/';
  const p = raw.replace(/^\/(?:vi|en|zh|th|lo|ru)(?=\/|$)/, '') || '/';
  if (
    p === '/games' ||
    p.startsWith('/games/') ||
    p === '/free-codes' ||
    p.startsWith('/free-codes/') ||
    p === '/submit-code' ||
    p.startsWith('/submit-code/') ||
    p === '/ma-hom-nay' ||
    p.startsWith('/ma-hom-nay/') ||
    p === '/danh-sach-game-a-z' ||
    p === '/the-loai' ||
    p.startsWith('/the-loai/') ||
    p === '/news' ||
    p.startsWith('/news/') ||
    p === '/tin-tuc' ||
    p.startsWith('/tin-tuc/') ||
    p === '/events' ||
    p.startsWith('/events/') ||
    p === '/su-kien' ||
    p.startsWith('/su-kien/') ||
    p === '/upcoming' ||
    p.startsWith('/upcoming/') ||
    p === '/sap-ra-mat' ||
    p.startsWith('/sap-ra-mat/') ||
    p === '/a-z' ||
    p.startsWith('/a-z/') ||
    p === '/muc-luc-a-z' ||
    p.startsWith('/muc-luc-a-z/')
  ) {
    return buildLegacyPortalGoneResponse();
  }
  return null;
}
