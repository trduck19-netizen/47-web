/**
 * Legacy Game/Giftcode Portal Cutover Gate (Chặng 1 - Đợt 1.1)
 *
 * Defaults to `false` (410 Gone) for Universal Mall commerce mode.
 * Legacy contract tests may pass `env.ENABLE_LEGACY_GAME_PORTAL = 'true'`
 * to verify backward-compatible legacy behavior.
 */

export const LEGACY_GAME_PORTAL_DISABLED_CODE = 'LEGACY_GAME_PORTAL_DISABLED';

const EXEMPT_COMMERCIAL_ICON_SLUGS = new Set<string>([
  'physical-default',
  'physical_goods',
  'universal-digital',
  'digital_service',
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

export function buildLegacyPortalGoneResponse(extraHeaders?: Record<string, string>): Response {
  return new Response(
    JSON.stringify({
      success: false,
      code: LEGACY_GAME_PORTAL_DISABLED_CODE,
      error: 'Legacy game/giftcode portal has been permanently discontinued (410 Gone).',
      message: 'Cổng game/giftcode miễn phí cũ đã ngừng hoạt động vĩnh viễn.',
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

export function handleLegacyUiCutover(pathname: string, method: string, env: any): Response | null {
  if ((method !== 'GET' && method !== 'HEAD') || isLegacyGamePortalEnabled(env)) {
    return null;
  }
  const p = String(pathname || '').toLowerCase();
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
    p.startsWith('/the-loai/')
  ) {
    return buildLegacyPortalGoneResponse();
  }
  return null;
}
