import type { Env } from '../../routes/route_types';
import { getCatalogEpoch } from '../../services/cache_service';

const OUTBOUND_BOT_UA_RE =
  /(?:bot|crawler|spider|preview|facebookexternalhit|Facebot|TelegramBot|Zalo|Twitterbot|Slackbot|WhatsApp|Discordbot|curl|wget|headless|lighthouse)/i;

function isRealUserOutboundGet(request: Request): boolean {
  if (request.method.toUpperCase() !== 'GET') return false;
  const purpose = `${request.headers.get('Purpose') || ''} ${request.headers.get('Sec-Purpose') || ''} ${request.headers.get('X-Purpose') || ''} ${request.headers.get('X-Moz') || ''}`.toLowerCase();
  if (purpose.includes('prefetch') || purpose.includes('preview') || request.headers.has('Moz-Prefetch')) {
    return false;
  }
  const ua = request.headers.get('User-Agent') || '';
  if (ua && OUTBOUND_BOT_UA_RE.test(ua)) {
    return false;
  }
  return true;
}

export async function handleOutboundProductRedirect(
  request: Request,
  env: Env,
  ctx: ExecutionContext | undefined,
  productId: string
): Promise<Response> {
  const cleanId = String(productId || '').trim();
  const baseHeaders: Record<string, string> = {
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'strict-origin',
    'X-Robots-Tag': 'noindex, nofollow',
  };
  if (!cleanId || !env?.DB) {
    return new Response(
      JSON.stringify({ success: false, code: 'EXTERNAL_LISTING_NOT_AVAILABLE' }),
      { status: 404, headers: { ...baseHeaders, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  const currentEpoch = await getCatalogEpoch(env.DB);
  const reqUrl = new URL(request.url);
  const cache = typeof caches !== 'undefined' ? (caches as any).default : null;
  const cacheKey = cache
    ? new Request(`${reqUrl.origin}/api/out/${encodeURIComponent(cleanId)}?_epoch=${encodeURIComponent(currentEpoch)}`, {
        method: 'GET',
      })
    : null;

  let resolvedUrl: string | null = null;
  let cacheHit = false;
  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        cacheHit = true;
        const payload = (await cached.json().catch(() => null)) as { ok?: boolean; external_url?: string } | null;
        if (!payload?.ok || !payload.external_url) {
          return new Response(
            JSON.stringify({ success: false, code: 'EXTERNAL_LISTING_NOT_AVAILABLE' }),
            {
              status: 404,
              headers: {
                ...baseHeaders,
                'Content-Type': 'application/json; charset=utf-8',
                'X-Catalog-Epoch': currentEpoch,
                'X-Out-Cache': 'HIT',
              },
            }
          );
        }
        resolvedUrl = payload.external_url;
      }
    } catch {}
  }

  if (!cacheHit) {
    const row = await env.DB
      .prepare(`
        SELECT sp.id, sp.external_url
        FROM seller_products sp
        INNER JOIN sellers s ON sp.seller_id = s.id
        WHERE sp.id = ?
          AND UPPER(COALESCE(sp.fulfillment_mode, '')) = 'EXTERNAL_LINK'
          AND UPPER(sp.status) = 'APPROVED'
          AND COALESCE(sp.is_paused, 0) = 0
          AND sp.deleted_at IS NULL
          AND UPPER(s.status) IN ('ACTIVE', 'TRIAL')
          AND COALESCE(s.fraud_banned, 0) = 0
          AND COALESCE(s.is_vacation, 0) = 0
          AND s.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(cleanId)
      .first<{ id: string; external_url?: string }>()
      .catch(() => null);

    let safeTarget: string | null = null;
    if (row?.external_url) {
      try {
        const parsed = new URL(String(row.external_url).trim());
        if (parsed.protocol === 'https:' && (parsed.port === '' || parsed.port === '443')) {
          safeTarget = parsed.toString();
        }
      } catch {}
    }

    if (cache && cacheKey) {
      const cacheRes = new Response(JSON.stringify({ ok: Boolean(safeTarget), external_url: safeTarget }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=300',
        },
      });
      if (ctx?.waitUntil) {
        ctx.waitUntil(Promise.resolve(cache.put(cacheKey, cacheRes)).catch(() => {}));
      } else {
        await Promise.resolve(cache.put(cacheKey, cacheRes)).catch(() => {});
      }
    }

    if (!safeTarget) {
      return new Response(
        JSON.stringify({ success: false, code: 'EXTERNAL_LISTING_NOT_AVAILABLE' }),
        {
          status: 404,
          headers: {
            ...baseHeaders,
            'Content-Type': 'application/json; charset=utf-8',
            'X-Catalog-Epoch': currentEpoch,
            'X-Out-Cache': 'MISS',
          },
        }
      );
    }
    resolvedUrl = safeTarget;
  }

  if (!resolvedUrl) {
    return new Response(
      JSON.stringify({ success: false, code: 'EXTERNAL_LISTING_NOT_AVAILABLE' }),
      { status: 404, headers: { ...baseHeaders, 'Content-Type': 'application/json; charset=utf-8' } }
    );
  }

  if (isRealUserOutboundGet(request)) {
    const incPromise = env.DB
      .prepare('UPDATE seller_products SET outbound_click_count = COALESCE(outbound_click_count, 0) + 1 WHERE id = ?')
      .bind(cleanId)
      .run()
      .catch(() => {});
    if (ctx?.waitUntil) {
      ctx.waitUntil(incPromise);
    } else {
      await incPromise;
    }
  }

  return new Response(null, {
    status: 302,
    headers: {
      ...baseHeaders,
      Location: resolvedUrl,
      'X-Catalog-Epoch': currentEpoch,
      'X-Out-Cache': cacheHit ? 'HIT' : 'MISS',
    },
  });
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const productId = decodeURIComponent(String(context.params?.productId || ''));
  return await handleOutboundProductRedirect(context.request, context.env, context as unknown as ExecutionContext, productId);
};

export const onRequestHead: PagesFunction<Env> = async (context) => {
  const productId = decodeURIComponent(String(context.params?.productId || ''));
  return await handleOutboundProductRedirect(context.request, context.env, context as unknown as ExecutionContext, productId);
};
