import { ensureMarketplaceSchema } from '../../../../services/d1_service';
import { decryptCode } from '../../../../services/marketplace_service';
import { verifyStoreApiAccess } from '../../../../services/store_api_service';
import { secureRandomFloat } from '../../../../services/secure_random';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// POST: Reveal full plaintext code in inventory (logged to audit trail)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'MANAGE_STOCK' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Please sign in or provide a valid API key.' }),
        { status: storeAuth.status || 401, headers: CORS_HEADERS }
      );
    }

    const codeId = params.id as string;
    const sellerId = storeAuth.seller.id;

    // Look up code and verify ownership
    const codeRow = await env.DB
      .prepare(`
        SELECT sc.id, sc.seller_id, sc.code_encrypted, sc.status
        FROM seller_codes sc
        WHERE sc.id = ? AND sc.seller_id = ? AND sc.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(codeId, sellerId)
      .first<any>();

    if (!codeRow) {
      return new Response(
        JSON.stringify({ success: false, error: 'Code not found or you do not have permission to view it.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const codeSecretKey = (env.MARKETPLACE_CODE_KEY || env.JWT_SECRET || '').trim();
    if (!codeSecretKey || codeSecretKey.length < 16) {
      return new Response(
        JSON.stringify({ success: false, error: 'Secure encryption key (MARKETPLACE_CODE_KEY or JWT_SECRET of at least 16 characters) is not configured on the server.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const plainCode = await decryptCode(codeRow.code_encrypted, codeSecretKey);
    const viewLogId = `scv_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 7)}`;
    const ipAddress = request.headers.get('cf-connecting-ip') || '127.0.0.1';

    const viewerMemberId = storeAuth.member?.id || storeAuth.seller.owner_member_id || 'system';
    const viewerName = storeAuth.authType === 'STORE_API_KEY'
      ? `API_KEY:${storeAuth.keyName || 'StoreKey'}`
      : storeAuth.authType === 'THIRD_PARTY_TOKEN'
      ? `APP:${storeAuth.keyName || 'AppToken'}`
      : (storeAuth.member?.username || storeAuth.seller?.name || 'Seller');

    // Record audit log entry in seller_code_views (§5.2)
    await env.DB
      .prepare(`
        INSERT INTO seller_code_views (
          id, code_id, seller_id, viewer_member_id, viewer_name, ip_address, viewed_at
        ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
      `)
      .bind(
        viewLogId,
        codeRow.id,
        codeRow.seller_id,
        viewerMemberId,
        viewerName,
        ipAddress
      )
      .run()
      .catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        code_id: codeRow.id,
        code: plainCode,
        status: codeRow.status,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
