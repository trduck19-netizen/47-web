import {
  SUPPORTED_PAYMENT_COUNTRIES,
  extractActiveDomesticCountries,
  invalidateSellerPaymentCountryCache,
  loadSellerLiveGatewaySignals,
  readSellerPaymentCountryPrefs,
  resolveSellerPaymentCountry,
  validateManualPaymentCountry,
} from '../../services/payment_country_service';
import { insertSecurityAuditLog, verifyStoreApiAccess } from '../../services/store_api_service';

interface Env { DB: D1Database; JWT_SECRET?: string; ADMIN_SYNC_SECRET?: string; MARKETPLACE_CODE_KEY?: string; }
const CORS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  'Cache-Control': 'no-store',
};
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS });

export const onRequestOptions: PagesFunction = async () => new Response(null, { status: 204, headers: CORS });

async function requireOwnerSession(request: Request, env: Env) {
  const auth = await verifyStoreApiAccess(request, env as any, { requiredRole: 'OWNER' });
  if (!auth.authorized || !auth.seller) {
    const code = auth.code || auth.errorCode;
    return { ok: false as const, response: out({ success: false, ...(code ? { code } : {}), error: auth.error || 'Owner session required.' }, auth.status || 401) };
  }
  if (auth.authType !== 'MEMBER_SESSION' || auth.authSource === 'USER_API_KEY') {
    return { ok: false as const, response: out({ success: false, code: 'INTERACTIVE_SESSION_REQUIRED', error: 'INTERACTIVE_SESSION_REQUIRED' }, 403) };
  }
  return { ok: true as const, auth, seller: auth.seller };
}

function buildPayload(seller: any, prefs: { payment_country_mode: string; payment_country_primary: string | null; payment_country_admin_lock: number; payment_country_lock_reason: string | null }, signals: any) {
  return {
    success: true,
    seller_id: seller.id,
    seller_slug: seller.slug,
    prefs: { mode: prefs.payment_country_mode, primary: prefs.payment_country_primary, admin_lock: prefs.payment_country_admin_lock === 1, lock_reason: prefs.payment_country_lock_reason },
    resolved: resolveSellerPaymentCountry(signals, prefs),
    supported_countries: SUPPORTED_PAYMENT_COUNTRIES,
    active_domestic_countries: extractActiveDomesticCountries(signals),
  };
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const chk = await requireOwnerSession(request, env);
    if (!chk.ok) return chk.response;
    const [prefs, signals] = await Promise.all([readSellerPaymentCountryPrefs(env.DB, chk.seller.id), loadSellerLiveGatewaySignals(env.DB, chk.seller.id)]);
    return out(buildPayload(chk.seller, prefs, signals));
  } catch (err: any) {
    return out({ success: false, error: err?.message || 'Internal error' }, 500);
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const chk = await requireOwnerSession(request, env);
    if (!chk.ok) return chk.response;
    const seller = chk.seller;
    const [cur, signals] = await Promise.all([readSellerPaymentCountryPrefs(env.DB, seller.id), loadSellerLiveGatewaySignals(env.DB, seller.id)]);
    if (cur.payment_country_admin_lock === 1) {
      return out({ success: false, code: 'PAYMENT_COUNTRY_LOCKED_BY_ADMIN', error: 'PAYMENT_COUNTRY_LOCKED_BY_ADMIN', message: cur.payment_country_lock_reason || 'Locked by admin.', lock_reason: cur.payment_country_lock_reason }, 403);
    }
    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return out({ success: false, code: 'INVALID_PAYLOAD', error: 'Invalid JSON payload.' }, 400);
    }
    const v = validateManualPaymentCountry(body.mode ?? body.payment_country_mode, body.primary_country ?? body.primaryCountry ?? body.payment_country_primary ?? body.primary ?? null, signals);
    if (!v.ok) {
      return out({ success: false, error: v.code, code: v.code, message: v.error, ...(v.requiredCountry ? { requiredCountry: v.requiredCountry } : {}), ...(v.suggestedGatewayHint ? { suggestedGatewayHint: v.suggestedGatewayHint } : {}) }, 400);
    }
    await env.DB.prepare("UPDATE sellers SET payment_country_mode = ?, payment_country_primary = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL").bind(v.mode, v.primaryCountry, seller.id).run();
    await insertSecurityAuditLog(env.DB, {
      actorName: chk.auth.member?.username || seller.slug || seller.id,
      actorEmail: chk.auth.member?.email || '',
      action: 'SELLER_PAYMENT_COUNTRY_UPDATED',
      targetId: seller.id,
      severity: 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || null,
      details: { sellerId: seller.id, prev_mode: cur.payment_country_mode, prev_primary: cur.payment_country_primary, next_mode: v.mode, next_primary: v.primaryCountry },
    });
    await invalidateSellerPaymentCountryCache(context, request, env, seller.slug);
    return out(buildPayload(seller, { payment_country_mode: v.mode, payment_country_primary: v.primaryCountry, payment_country_admin_lock: 0, payment_country_lock_reason: null }, signals));
  } catch (err: any) {
    return out({ success: false, error: err?.message || 'Internal error' }, 500);
  }
};
