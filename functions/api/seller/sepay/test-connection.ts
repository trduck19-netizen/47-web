import { verifyStoreApiAccess } from '../../../services/store_api_service';
import { applyTrustScoreChange, logTrustHookFailure } from '../../../services/trust_service';
import {
  SellerSepayConfigError,
  SellerSepayConfigRow,
  decryptSellerSepayToken,
  ensureSellerSepaySchema,
  fetchSepayBankAccounts,
} from '../../../services/seller_sepay_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSellerSepaySchema(env.DB);
    const storeAuth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
    if (!storeAuth.authorized || !storeAuth.seller) {
      return new Response(
        JSON.stringify({ success: false, error: storeAuth.error || 'Only the store owner can test the SePay connection.' }),
        { status: storeAuth.status || 403, headers: CORS_HEADERS }
      );
    }
    const seller = storeAuth.seller;
    const body = (await request.json().catch(() => ({}))) as any;
    let tokenToUse = typeof body.api_token === 'string' ? body.api_token.trim() : '';

    if (!tokenToUse) {
      const cfg = await env.DB.prepare('SELECT api_token_encrypted FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(seller.id)
        .first<Pick<SellerSepayConfigRow, 'api_token_encrypted'>>();
      if (!cfg?.api_token_encrypted) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'No SePay API Token configured to test. Please paste an API Token from my.sepay.vn or use webhook-only mode.',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      tokenToUse = await decryptSellerSepayToken(cfg.api_token_encrypted, env.MARKETPLACE_CODE_KEY);
    }

    const result = await fetchSepayBankAccounts(tokenToUse);
    if (!result.success) {
      return new Response(
        JSON.stringify({ success: false, error: result.error || 'Unable to connect to SePay.', accounts: [] }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    await env.DB.prepare(`
      UPDATE seller_sepay_configs
      SET connection_verified = 1, last_verified_at = ?, updated_at = ?
      WHERE seller_id = ?
    `)
      .bind(nowIso, nowIso, seller.id)
      .run()
      .catch(() => {});

    await applyTrustScoreChange(env.DB, {
      entityType: 'SELLER',
      entityId: seller.id,
      delta: 3,
      reasonCode: 'SEPAY_VERIFIED',
      reasonText: 'Verified Direct SePay payment gateway connection successfully',
      refType: 'SELLER_SEPAY',
      refId: seller.id,
      actorId: storeAuth.member?.id || seller.owner_member_id || 'seller',
      idempotencyKey: `sepay_verified:${seller.id}`,
    }).catch((err) => logTrustHookFailure('sellerSepayVerified', err, { sellerId: seller.id }));

    return new Response(
      JSON.stringify({
        success: true,
        message: `SePay connection succeeded! Found ${result.accounts.length} bank account(s).`,
        accounts: result.accounts,
        verified_at: nowIso,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerSepayConfigError) {
      return new Response(
        JSON.stringify({ success: false, error: err.message, code: err.code }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to test SePay connection.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
