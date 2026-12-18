import { decode } from 'imagescript';
import { verifyMemberAuth, verifyAdminAuth } from '../../services/mission_service';
import { extractUserAiKeyFromRequest } from '../../services/user_ai_api_service';
import {
  PEER_NO_STORE_HEADERS,
  PeerActorMember,
  actOnPeerOffer,
  actOnPeerTrade,
  checkPeerMarketRateLimit,
  createPeerListing,
  createPeerOffer,
  ensurePeerMarketSchemaReady,
  getPeerListingDetail,
  getPeerMarketConfig,
  getPeerOfferCardStatus,
  getPeerTradeDetail,
  listMyPeerTrades,
  listPeerListings,
  peerJson,
  resolvePilotSellerForMember,
  updatePeerListing,
} from '../../services/peer_trade_service';
import {
  isSafeExternalUrl,
  resolveAndValidateHostDns,
  validateImageMagicBytes,
} from '../../services/ssrf_service';
import { secureRandomFloat } from '../../services/secure_random';

export interface PeerMarketEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  PEPPER_SALT?: string;
  ADMIN_API_KEY?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
  SYNC_SECRET?: string;
}

const MAX_FINAL_IMAGE_BYTES = 350 * 1024;
const MAX_RAW_INPUT_BYTES = 5 * 1024 * 1024;

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', bytes as any);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function resolveOptionalMember(
  request: Request,
  env: PeerMarketEnv
): Promise<{ member: PeerActorMember | null; isAdmin: boolean }> {
  const hasBearer = Boolean((request.headers.get('Authorization') || '').trim() || extractUserAiKeyFromRequest(request));
  const hasKey = Boolean(
    (request.headers.get('X-Api-Key') || '').trim() ||
      (request.headers.get('X-Admin-Key') || '').trim() ||
      (request.headers.get('X-Sync-Key') || '').trim()
  );
  if (!hasBearer && !hasKey) return { member: null, isAdmin: false };

  let member: PeerActorMember | null = null;
  let isUserApiKeyAuth = false;
  if (hasBearer) {
    const auth = await verifyMemberAuth(request, env as any).catch(() => ({ authorized: false, member: null, authSource: undefined as any }));
    if (auth.authorized && auth.member) {
      isUserApiKeyAuth = auth.authSource === 'USER_API_KEY';
      member = {
        id: String(auth.member.id),
        username: auth.member.username || null,
        display_name: auth.member.display_name || auth.member.username || null,
        role: auth.member.role || 'member',
      };
    }
  }
  const roleUpper = String(member?.role || '').toUpperCase();
  // Personal API keys (wcg_ai_usr_*) MUST NEVER inherit the isAdmin flag from the owner account
  if (!isUserApiKeyAuth && (roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN')) {
    return { member, isAdmin: true };
  }
  if (hasKey) {
    const adminCheck = await verifyAdminAuth(request, env as any, 'PEER_MARKET_MANAGE').catch(() => ({ authorized: false }));
    if (adminCheck.authorized) return { member, isAdmin: true };
  }
  return { member, isAdmin: false };
}

async function requireMember(
  request: Request,
  env: PeerMarketEnv
): Promise<{ ok: true; member: PeerActorMember } | { ok: false; response: Response }> {
  const auth = await verifyMemberAuth(request, env as any);
  if (!auth.authorized || !auth.member) {
    return {
      ok: false,
      response: peerJson(
        {
          success: false,
          error_code: 'UNAUTHORIZED',
          error: auth.error || 'Please sign in with a valid account to perform this action.',
        },
        401
      ),
    };
  }
  return {
    ok: true,
    member: {
      id: String(auth.member.id),
      username: auth.member.username || null,
      display_name: auth.member.display_name || auth.member.username || null,
      role: auth.member.role || 'member',
    },
  };
}

async function handlePeerMediaUpload(request: Request, env: PeerMarketEnv): Promise<Response> {
  const auth = await requireMember(request, env);
  if (!auth.ok) return auth.response;

  const config = await getPeerMarketConfig(env.DB);
  if (!config.enabled || !config.allow_create) {
    return peerJson(
      { success: false, error_code: 'PEER_MARKET_CREATE_PAUSED', error: 'Direct marketplace listing image upload is temporarily paused.' },
      403
    );
  }
  const pilot = await resolvePilotSellerForMember(env.DB, auth.member.id, config);
  if (!pilot.eligible) {
    return peerJson(
      { success: false, error_code: 'PEER_MARKET_PILOT_ONLY', error: 'Account is not on the pilot seller allowlist.' },
      403
    );
  }

  // Koda §3.1: Per-user rate limit on P2P media upload (30 uploads / hour)
  const mediaRl = await checkPeerMarketRateLimit(env.DB, auth.member.id, 'PEER_MEDIA_UPLOAD');
  if (!mediaRl.ok) {
    return peerJson(
      { success: false, error_code: mediaRl.error_code, error: mediaRl.error },
      mediaRl.status,
      mediaRl.headers
    );
  }

  const body = (await request.json().catch(() => ({}))) as any;
  const rawDataUrl = String(body?.data_url || body?.image_base64 || '').trim();
  const externalUrl = String(body?.image_url || '').trim();

  let inputBytes: Uint8Array | null = null;
  if (rawDataUrl) {
    try {
      inputBytes = base64ToUint8(rawDataUrl);
    } catch {
      return peerJson({ success: false, error_code: 'INVALID_IMAGE_BASE64', error: 'Invalid Base64 image data.' }, 400);
    }
    if (inputBytes.byteLength > MAX_RAW_INPUT_BYTES) {
      return peerJson({ success: false, error_code: 'IMAGE_TOO_LARGE', error: 'Original image size exceeds 5 MB.' }, 400);
    }
  } else if (externalUrl) {
    if (!isSafeExternalUrl(externalUrl)) {
      return peerJson({ success: false, error_code: 'UNSAFE_IMAGE_URL', error: 'Image URL blocked by SSRF security policy.' }, 400);
    }
    try {
      const u = new URL(externalUrl);
      const dns = await resolveAndValidateHostDns(u.hostname);
      if (!dns.ok) {
        return peerJson({ success: false, error_code: 'UNSAFE_IMAGE_URL', error: dns.error || 'Invalid external image domain.' }, 400);
      }
      const res = await fetch(externalUrl, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        return peerJson({ success: false, error_code: 'IMAGE_FETCH_FAILED', error: `Unable to fetch image from URL (HTTP ${res.status}).` }, 400);
      }
      const ab = await res.arrayBuffer();
      if (ab.byteLength > MAX_RAW_INPUT_BYTES) {
        return peerJson({ success: false, error_code: 'IMAGE_TOO_LARGE', error: 'Downloaded image exceeds the 5 MB limit.' }, 400);
      }
      inputBytes = new Uint8Array(ab);
    } catch {
      return peerJson({ success: false, error_code: 'IMAGE_FETCH_FAILED', error: 'Unable to fetch image from the provided URL.' }, 400);
    }
  } else {
    return peerJson({ success: false, error_code: 'MISSING_IMAGE_DATA', error: 'Missing uploaded image data.' }, 400);
  }

  const magic = validateImageMagicBytes(inputBytes);
  if (!magic) {
    return peerJson({ success: false, error_code: 'INVALID_IMAGE_FORMAT', error: 'File format is not a valid image.' }, 400);
  }

  let finalBytes = inputBytes;
  let finalMime = magic.mime;
  let width: number | null = null;
  let height: number | null = null;

  if (finalMime !== 'image/webp' || finalBytes.byteLength > MAX_FINAL_IMAGE_BYTES) {
    try {
      const decoded: any = await decode(finalBytes);
      if (decoded) {
        width = decoded.width || null;
        height = decoded.height || null;
        if (decoded.width > 1200 || decoded.height > 1200) {
          const ratio = Math.min(1200 / decoded.width, 1200 / decoded.height);
          decoded.resize(Math.max(1, Math.round(decoded.width * ratio)), Math.max(1, Math.round(decoded.height * ratio)));
          width = decoded.width;
          height = decoded.height;
        }
        let webpBytes = await decoded.encodeWebP({ quality: 80, effort: 4 });
        if (webpBytes.byteLength > MAX_FINAL_IMAGE_BYTES) {
          webpBytes = await decoded.encodeWebP({ quality: 62, effort: 4 });
        }
        if (webpBytes.byteLength <= finalBytes.byteLength || finalBytes.byteLength > MAX_FINAL_IMAGE_BYTES) {
          finalBytes = webpBytes;
          finalMime = 'image/webp';
        }
      }
    } catch {}
  }

  if (finalBytes.byteLength > MAX_FINAL_IMAGE_BYTES) {
    return peerJson({ success: false, error_code: 'IMAGE_BUDGET_EXCEEDED', error: 'Compressed image still exceeds 350 KB.' }, 400);
  }

  const sha = await sha256Hex(finalBytes);
  const existing = await env.DB.prepare(
    'SELECT id, size_bytes, content_type FROM peer_media_assets WHERE owner_member_id = ? AND sha256_hash = ? LIMIT 1'
  )
    .bind(auth.member.id, sha)
    .first<any>();

  if (existing?.id) {
    return peerJson(
      {
        success: true,
        id: existing.id,
        url: `/api/peer-market/media/${existing.id}.webp`,
        size_bytes: Number(existing.size_bytes || finalBytes.byteLength),
        content_type: existing.content_type || finalMime,
        deduplicated: true,
      },
      200
    );
  }

  const mediaId = `pmed_${Date.now().toString(36)}_${secureRandomFloat().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO peer_media_assets (id, owner_member_id, sha256_hash, content_type, size_bytes, width, height, image_base64, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(mediaId, auth.member.id, sha, finalMime, finalBytes.byteLength, width, height, uint8ToBase64(finalBytes), nowIso)
    .run();

  return peerJson(
    {
      success: true,
      id: mediaId,
      url: `/api/peer-market/media/${mediaId}.webp`,
      size_bytes: finalBytes.byteLength,
      content_type: finalMime,
      deduplicated: false,
    },
    201
  );
}

async function handlePeerMediaGet(mediaParam: string, env: PeerMarketEnv): Promise<Response> {
  const cleanId = String(mediaParam || '').replace(/\.(webp|png|jpe?g|gif)$/i, '').trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{6,80}$/.test(cleanId)) {
    return new Response('Not Found', { status: 404 });
  }
  const row = await env.DB.prepare('SELECT content_type, image_base64 FROM peer_media_assets WHERE id = ? LIMIT 1')
    .bind(cleanId)
    .first<{ content_type?: string; image_base64?: string }>();
  if (!row || !row.image_base64) {
    return new Response('Not Found', { status: 404 });
  }
  const bytes = base64ToUint8(row.image_base64);
  return new Response(bytes as any, {
    status: 200,
    headers: {
      'Content-Type': row.content_type || 'image/webp',
      'Cache-Control': 'public, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

export async function handlePeerMarketRequest(
  context: { request: Request; env: PeerMarketEnv },
  segments: string[]
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: PEER_NO_STORE_HEADERS });
  }

  try {
    if (!env.DB) {
      return peerJson({ success: false, error_code: 'DB_UNAVAILABLE', error: 'D1 Database is not ready.' }, 500);
    }

    await ensurePeerMarketSchemaReady(env.DB);
    const url = new URL(request.url);
    const [seg0 = '', seg1 = '', seg2 = ''] = segments.map((s) => decodeURIComponent(String(s || '')).trim());

    // 1. GET /api/peer-market/config (public read-only config + viewer capability flags, NEVER leaks pilot_seller_ids)
    if (seg0 === 'config' && !seg1 && method === 'GET') {
      const config = await getPeerMarketConfig(env.DB);
      const { member } = await resolveOptionalMember(request, env);
      let canCreateListing = false;
      let hasExistingTrades = false;
      let hasOwnListings = false;
      if (member) {
        const [pilot, tradeRow, listingRow] = await Promise.all([
          resolvePilotSellerForMember(env.DB, member.id, config),
          env.DB.prepare('SELECT 1 AS ok FROM peer_trades WHERE buyer_member_id = ? OR seller_member_id = ? LIMIT 1')
            .bind(member.id, member.id)
            .first<{ ok?: number }>()
            .catch(() => null),
          env.DB.prepare('SELECT 1 AS ok FROM peer_listings WHERE seller_member_id = ? LIMIT 1')
            .bind(member.id)
            .first<{ ok?: number }>()
            .catch(() => null),
        ]);
        canCreateListing = Boolean(config.enabled && config.allow_create && pilot.eligible);
        hasExistingTrades = Boolean(tradeRow?.ok);
        hasOwnListings = Boolean(listingRow?.ok);
      }
      return peerJson({
        success: true,
        config: {
          enabled: config.enabled,
          allow_create: config.allow_create,
          platform_fee_vnd: 0,
          default_hold_hours: config.default_hold_hours,
          default_offer_ttl_hours: config.default_offer_ttl_hours,
        },
        viewer: {
          authenticated: Boolean(member),
          can_create_listing: canCreateListing,
          has_existing_trades: hasExistingTrades,
          has_own_listings: hasOwnListings,
        },
      });
    }

    // 2. Media routes: POST /api/peer-market/media/upload & GET /api/peer-market/media/:id
    if (seg0 === 'media' && seg1 === 'upload') {
      if (method !== 'POST') {
        return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST, OPTIONS' } });
      }
      return await handlePeerMediaUpload(request, env);
    }
    if (seg0 === 'media' && seg1 && method === 'GET') {
      return await handlePeerMediaGet(seg1, env);
    }

    // 3. Listings: GET/POST /api/peer-market/listings
    if (seg0 === 'listings' && !seg1) {
      if (method === 'GET') {
        const { member } = await resolveOptionalMember(request, env);
        const res = await listPeerListings(env.DB, {
          page: Number(url.searchParams.get('page') || 1),
          limit: Number(url.searchParams.get('limit') || 20),
          area: url.searchParams.get('area') || '',
          condition: url.searchParams.get('condition') || '',
          q: url.searchParams.get('q') || '',
          mine: url.searchParams.get('mine') === '1' || url.searchParams.get('mine') === 'true',
          viewerMemberId: member?.id || null,
        });
        return peerJson(res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error }, res.status);
      }
      if (method === 'POST') {
        const auth = await requireMember(request, env);
        if (!auth.ok) return auth.response;
        const body = await request.json().catch(() => ({}));
        const res = await createPeerListing(env.DB, auth.member, body, env as any);
        return peerJson(
          res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error },
          res.status,
          res.headers
        );
      }
      return new Response('Method Not Allowed', { status: 405 });
    }

    // 4. Listing detail & patch: GET/PATCH /api/peer-market/listings/:id
    if (seg0 === 'listings' && seg1 && !seg2) {
      if (method === 'GET') {
        const { member, isAdmin } = await resolveOptionalMember(request, env);
        const res = await getPeerListingDetail(env.DB, seg1, member?.id || null, isAdmin);
        return peerJson(res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error }, res.status);
      }
      if (method === 'PATCH') {
        const auth = await requireMember(request, env);
        if (!auth.ok) return auth.response;
        const body = await request.json().catch(() => ({}));
        const res = await updatePeerListing(env.DB, seg1, auth.member, body, env as any);
        return peerJson(
          res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error },
          res.status,
          res.headers
        );
      }
      return new Response('Method Not Allowed', { status: 405 });
    }

    // 5. Create offer: POST /api/peer-market/listings/:id/offers
    if (seg0 === 'listings' && seg1 && seg2 === 'offers') {
      if (method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      const auth = await requireMember(request, env);
      if (!auth.ok) return auth.response;
      const body = await request.json().catch(() => ({}));
      const res = await createPeerOffer(env.DB, seg1, auth.member, body);
      return peerJson(
        res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error },
        res.status,
        res.headers
      );
    }

    // 6. Offers: GET /api/peer-market/offers/:id & POST /api/peer-market/offers/:id/:action
    if (seg0 === 'offers' && seg1 && !seg2 && method === 'GET') {
      const { member, isAdmin } = await resolveOptionalMember(request, env);
      if (!member && !isAdmin) {
        return peerJson({ success: false, error_code: 'UNAUTHORIZED', error: 'Please sign in to view price offers.' }, 401);
      }
      const res = await getPeerOfferCardStatus(env.DB, seg1, member?.id || '', isAdmin);
      return peerJson(res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error }, res.status);
    }
    if (seg0 === 'offers' && seg1 && seg2) {
      if (method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      const auth = await requireMember(request, env);
      if (!auth.ok) return auth.response;
      const body = await request.json().catch(() => ({}));
      const res = await actOnPeerOffer(env.DB, seg1, seg2, auth.member, body);
      return peerJson(res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error }, res.status);
    }

    // 7. Trades: GET /api/peer-market/trades, GET /api/peer-market/trades/:id, POST /api/peer-market/trades/:id/:action
    if (seg0 === 'trades' && !seg1) {
      if (method !== 'GET') return new Response('Method Not Allowed', { status: 405 });
      const auth = await requireMember(request, env);
      if (!auth.ok) return auth.response;
      const res = await listMyPeerTrades(env.DB, auth.member.id, {
        role: url.searchParams.get('role') || '',
        status: url.searchParams.get('status') || '',
      });
      return peerJson(res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error }, res.status);
    }
    if (seg0 === 'trades' && seg1 && !seg2) {
      if (method !== 'GET') return new Response('Method Not Allowed', { status: 405 });
      const { member, isAdmin } = await resolveOptionalMember(request, env);
      if (!member && !isAdmin) {
        return peerJson({ success: false, error_code: 'UNAUTHORIZED', error: 'Please sign in to view transaction details.' }, 401);
      }
      const res = await getPeerTradeDetail(env.DB, seg1, member?.id || '', isAdmin);
      return peerJson(res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error }, res.status);
    }
    if (seg0 === 'trades' && seg1 && seg2) {
      if (method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
      const auth = await requireMember(request, env);
      if (!auth.ok) return auth.response;
      const body = await request.json().catch(() => ({}));
      const res = await actOnPeerTrade(env.DB, seg1, seg2, auth.member, body);
      return peerJson(res.ok ? { success: true, ...res.data } : { success: false, error_code: res.error_code, error: res.error }, res.status);
    }

    return peerJson({ success: false, error_code: 'ENDPOINT_NOT_FOUND', error: 'Peer market API endpoint not found.' }, 404);
  } catch (err: any) {
    console.error('[PeerMarket API error]', err);
    return peerJson({ success: false, error_code: 'INTERNAL_ERROR', error: err?.message || 'Error processing peer market request.' }, 500);
  }
}
