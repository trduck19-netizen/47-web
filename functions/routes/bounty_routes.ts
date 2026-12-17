import { verifyMemberAuth } from '../services/mission_service';
import { verifyStoreApiAccess } from '../services/store_api_service';
import {
  cancelBountyRequest,
  createBountyRequest,
  getBountyDetail,
  issueBountyQuoteToken,
  listBounties,
  submitBountyProposal,
} from '../services/buyer_bounty_service';

export interface BountyRouteEnv {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-User-AI-Key',
};

function jsonResponse(body: any, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

export async function handleBountyRoutes(
  request: Request,
  env: BountyRouteEnv,
  pathname: string
): Promise<Response | null> {
  if (pathname !== '/api/bounties' && !pathname.startsWith('/api/bounties/')) {
    return null;
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (!env.DB) {
    return jsonResponse({ success: false, error: 'D1 database is not ready.' }, 500);
  }

  const url = new URL(request.url);

  // 1. Collection: /api/bounties
  if (pathname === '/api/bounties') {
    if (method === 'GET') {
      const mine = url.searchParams.get('mine') === '1' || url.searchParams.get('mine') === 'true';
      const sellerFeed = url.searchParams.get('seller_feed') === '1' || url.searchParams.get('seller_feed') === 'true';
      const categoryId = url.searchParams.get('category_id') || undefined;
      const query = url.searchParams.get('q') || undefined;
      const limit = Number(url.searchParams.get('limit') || 30);

      let mineMemberId: string | null = null;
      let sellerId: string | null = null;

      if (mine) {
        const auth = await verifyMemberAuth(request, env as any);
        if (!auth.authorized || !auth.member) {
          return jsonResponse({ success: false, error: auth.error || 'Please sign in.' }, 401);
        }
        mineMemberId = auth.member.id;
      } else if (sellerFeed) {
        const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' });
        if (!storeAuth.authorized || !storeAuth.seller) {
          return jsonResponse(
            {
              success: false,
              ...(storeAuth.code ? { code: storeAuth.code } : {}),
              error: storeAuth.error || 'Store authentication required.',
            },
            storeAuth.status || 401
          );
        }
        sellerId = storeAuth.seller.id;
      }

      const bounties = await listBounties(env.DB, {
        categoryId,
        query,
        mineMemberId,
        sellerId,
        limit,
      });
      return jsonResponse({ success: true, bounties }, 200);
    }

    if (method === 'POST') {
      const auth = await verifyMemberAuth(request, env as any);
      if (!auth.authorized || !auth.member) {
        return jsonResponse({ success: false, error: auth.error || 'Please sign in to post a sourcing bounty request.' }, 401);
      }
      const body = (await request.json().catch(() => ({}))) as any;
      const res = await createBountyRequest(env.DB, auth.member.id, body);
      if (!res.ok) {
        return jsonResponse(
          {
            success: false,
            code: res.code,
            error: res.error,
            ...(res.error_en ? { error_en: res.error_en } : {}),
          },
          res.status
        );
      }
      return jsonResponse({ success: true, ...res.data }, 201);
    }

    return new Response('Method Not Allowed', { status: 405, headers: { ...CORS_HEADERS, Allow: 'GET, POST, OPTIONS' } });
  }

  // 2. Seller Proposal Submission: POST /api/bounties/:id/proposals
  const proposalMatch = pathname.match(/^\/api\/bounties\/([^/]+)\/proposals$/);
  if (proposalMatch) {
    if (method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: { ...CORS_HEADERS, Allow: 'POST, OPTIONS' } });
    }
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return jsonResponse(
        {
          success: false,
          ...(storeAuth.code ? { code: storeAuth.code } : {}),
          error: storeAuth.error || 'Please sign in to your store account.',
        },
        storeAuth.status || 401
      );
    }
    if (storeAuth.authSource === 'USER_API_KEY') {
      return jsonResponse(
        {
          success: false,
          code: 'USER_API_KEY_FORBIDDEN',
          error: 'Personal API keys are not permitted to submit offers on behalf of a store.',
        },
        403
      );
    }
    const bountyId = decodeURIComponent(proposalMatch[1]).trim();
    const body = (await request.json().catch(() => ({}))) as any;
    const res = await submitBountyProposal(env.DB, storeAuth.seller as any, bountyId, body);
    if (!res.ok) {
      return jsonResponse(
        {
          success: false,
          code: res.code,
          error: res.error,
          ...(res.error_en ? { error_en: res.error_en } : {}),
        },
        res.status
      );
    }
    return jsonResponse({ success: true, ...res.data }, 201);
  }

  // 3. Buyer Select Proposal -> Issue 30-min Quote Token: POST /api/bounties/:id/proposals/:proposalId/quote (or /select)
  const quoteMatch = pathname.match(/^\/api\/bounties\/([^/]+)\/proposals\/([^/]+)\/(quote|select)$/);
  if (quoteMatch) {
    if (method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: { ...CORS_HEADERS, Allow: 'POST, OPTIONS' } });
    }
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return jsonResponse({ success: false, error: auth.error || 'Please sign in.' }, 401);
    }
    const bountyId = decodeURIComponent(quoteMatch[1]).trim();
    const proposalId = decodeURIComponent(quoteMatch[2]).trim();
    const res = await issueBountyQuoteToken(env.DB, env, bountyId, proposalId, auth.member.id);
    if (!res.ok) {
      return jsonResponse(
        {
          success: false,
          code: res.code,
          error: res.error,
          ...(res.error_en ? { error_en: res.error_en } : {}),
        },
        res.status
      );
    }
    return jsonResponse({ success: true, ...res.data }, 200);
  }

  // 4. Buyer Cancel: POST /api/bounties/:id/cancel
  const cancelMatch = pathname.match(/^\/api\/bounties\/([^/]+)\/cancel$/);
  if (cancelMatch) {
    if (method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405, headers: { ...CORS_HEADERS, Allow: 'POST, OPTIONS' } });
    }
    const auth = await verifyMemberAuth(request, env as any);
    if (!auth.authorized || !auth.member) {
      return jsonResponse({ success: false, error: auth.error || 'Please sign in.' }, 401);
    }
    const bountyId = decodeURIComponent(cancelMatch[1]).trim();
    const res = await cancelBountyRequest(env.DB, bountyId, auth.member.id);
    if (!res.ok) {
      return jsonResponse({ success: false, code: res.code, error: res.error }, res.status);
    }
    return jsonResponse({ success: true, ...res.data }, 200);
  }

  // 5. Detail / Delete: /api/bounties/:id
  const detailMatch = pathname.match(/^\/api\/bounties\/([^/]+)$/);
  if (detailMatch) {
    const bountyId = decodeURIComponent(detailMatch[1]).trim();
    if (method === 'GET') {
      let memberId: string | null = null;
      let sellerId: string | null = null;
      const hasAuth =
        Boolean(request.headers.get('Authorization')) ||
        Boolean(request.headers.get('X-User-AI-Key')) ||
        Boolean(request.headers.get('X-Store-Key'));
      if (hasAuth) {
        const [memberAuth, storeAuth] = await Promise.all([
          verifyMemberAuth(request, env as any).catch(() => null),
          verifyStoreApiAccess(request, env as any, { requiredRole: 'ANY' }).catch(() => null),
        ]);
        if (memberAuth?.authorized && memberAuth.member) memberId = memberAuth.member.id;
        if (storeAuth?.authorized && storeAuth.seller) sellerId = storeAuth.seller.id;
      }
      const res = await getBountyDetail(env.DB, bountyId, { memberId, sellerId });
      if (!res.ok) {
        return jsonResponse({ success: false, code: res.code, error: res.error }, res.status);
      }
      return jsonResponse({ success: true, ...res.data }, 200);
    }

    if (method === 'DELETE') {
      const auth = await verifyMemberAuth(request, env as any);
      if (!auth.authorized || !auth.member) {
        return jsonResponse({ success: false, error: auth.error || 'Please sign in.' }, 401);
      }
      const res = await cancelBountyRequest(env.DB, bountyId, auth.member.id);
      if (!res.ok) {
        return jsonResponse({ success: false, code: res.code, error: res.error }, res.status);
      }
      return jsonResponse({ success: true, ...res.data }, 200);
    }

    return new Response('Method Not Allowed', { status: 405, headers: { ...CORS_HEADERS, Allow: 'GET, DELETE, OPTIONS' } });
  }

  return jsonResponse({ success: false, error: 'Endpoint not found', path: pathname }, 404);
}
