import { getBrandIdentity } from '../services/brand_service';
import { getCatalogEpoch, matchesIfNoneMatch } from '../services/cache_service';
import { DEFAULT_MARKETPLACE_CONFIG, getMarketplaceConfigStrict } from '../services/marketplace_service';
import {
  isVerifiedAdminBilingualScope,
  resolvePublicApiLang,
  stripViFieldsDeep,
} from '../services/f12_locale_filter_service';

declare const __BUILD_ID__: string | undefined;

interface Env {
  DB?: D1Database;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, If-None-Match, Cache-Control, Pragma',
  'Access-Control-Expose-Headers': 'ETag, X-Catalog-Epoch',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/brand
 * Returns lightweight public brand configuration (< 1KB) with CatalogEpoch-backed ETag support.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env, request } = context;
  const url = new URL(request.url);
  const bypass = url.searchParams.has('fresh') || url.searchParams.has('nocache');

  try {
    const [epoch, cfgRead] = await Promise.all([
      env.DB ? getCatalogEpoch(env.DB) : Promise.resolve('0'),
      env.DB
        ? getMarketplaceConfigStrict(env.DB)
        : Promise.resolve({ ok: false as const, status: 'READ_ERROR' as const, error: 'DB unbound' }),
    ]);
    const apiLang = resolvePublicApiLang(request);
    const allowBilingual = apiLang === 'vi' || (await isVerifiedAdminBilingualScope(request, env));
    const langSuffix = allowBilingual ? '-vi' : '';
    const platformWalletEnabled =
      cfgRead.ok && cfgRead.status === 'OK' && cfgRead.config.platform_wallet_enabled === true;
    const guideProtectionEnabled =
      cfgRead.ok && cfgRead.status === 'OK' && cfgRead.config.guide_protection_window_enabled === true;
    const guideDigitalHours = cfgRead.ok
      ? cfgRead.config.guide_digital_protection_hours
      : DEFAULT_MARKETPLACE_CONFIG.guide_digital_protection_hours;
    const guidePhysicalHours = cfgRead.ok
      ? cfgRead.config.guide_physical_protection_hours
      : DEFAULT_MARKETPLACE_CONFIG.guide_physical_protection_hours;
    const walletTag = platformWalletEnabled ? '1' : '0';
    const guideTag = guideProtectionEnabled ? `1-${guideDigitalHours}-${guidePhysicalHours}` : '0';
    const buildTag = typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : '';
    const etag = buildTag
      ? `W/"brand-${buildTag}-${epoch}-w${walletTag}-gp${guideTag}${langSuffix}"`
      : `W/"brand-${epoch}-w${walletTag}-gp${guideTag}${langSuffix}"`;

    if (!bypass && matchesIfNoneMatch(request.headers.get('If-None-Match'), etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          ...CORS_HEADERS,
          ETag: etag,
          'X-Catalog-Epoch': epoch,
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'CDN-Cache-Control': 'no-store',
        },
      });
    }

    const rawBrand = await getBrandIdentity(env.DB, { bypassCache: bypass });
    const brand = allowBilingual ? rawBrand : stripViFieldsDeep(rawBrand);
    return new Response(
      JSON.stringify({
        success: true,
        catalogEpoch: epoch,
        brand,
        features: {
          platform_wallet_enabled: platformWalletEnabled,
          guide_protection_window_enabled: guideProtectionEnabled,
          guide_digital_protection_hours: guideDigitalHours,
          guide_physical_protection_hours: guidePhysicalHours,
        },
      }),
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          ETag: etag,
          'X-Catalog-Epoch': epoch,
          'Cache-Control': bypass ? 'no-cache, no-store, must-revalidate' : 'public, max-age=0, must-revalidate',
          'CDN-Cache-Control': 'no-store',
        },
      }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Brand lookup failed' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
