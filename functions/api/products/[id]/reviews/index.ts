import { ensureSchemaUpgrades } from '../../../../services/d1_service';
import { authenticateCaller, getSigningSecret } from '../../../../services/auth_service';
import { getProductReviews, createProductReview } from '../../../../services/review_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

/**
 * GET /api/products/[id]/reviews: Fetch approved reviews and star rating statistics
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database is not configured.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const productId = String(params.id);

    // Check whether the current user is signed in (to compute canReview, hasPurchased, hasReviewed)
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    let currentUserId: string | undefined = undefined;

    if (token) {
      try {
        const signingSecret = getSigningSecret(env);
        const authRes = await authenticateCaller(env.DB, token, signingSecret);
        if (authRes.authenticated && authRes.member) {
          currentUserId = authRes.member.id;
        }
      } catch {
        // Guest visitor, skip
      }
    }

    const summary = await getProductReviews(env.DB, productId, currentUserId);

    return new Response(JSON.stringify({ success: true, ...summary }), {
      status: 200,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Error fetching product reviews.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};

/**
 * POST /api/products/[id]/reviews: Submit product review (requires completed purchase)
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;

  try {
    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, message: 'D1 Database is not configured.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    await ensureSchemaUpgrades(env.DB);

    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, message: 'Please sign in to submit a product review.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const signingSecret = getSigningSecret(env);
    const authRes = await authenticateCaller(env.DB, token, signingSecret);

    if (!authRes.authenticated || !authRes.member) {
      return new Response(
        JSON.stringify({ success: false, message: 'Session is invalid or expired.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const productId = String(params.id);
    const body: { rating: number; comment?: string } = await request.json();

    const member = authRes.member;
    const userName = member.full_name || member.username || 'Customer';

    const result = await createProductReview(env.DB, {
      productId,
      userId: member.id,
      userName,
      rating: Number(body?.rating),
      comment: (body.comment || '').trim(),
    });

    return new Response(JSON.stringify(result), {
      status: result.success ? 200 : 400,
      headers: CORS_HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, message: err?.message || 'Error submitting product review.' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};
