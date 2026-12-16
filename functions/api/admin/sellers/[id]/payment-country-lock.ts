import { logAdminAudit } from '../../../../services/d1_service';
import { verifyAdminAuth } from '../../../../services/mission_service';
import { invalidateSellerPaymentCountryCache, loadSellerLiveGatewaySignals, normalizePaymentCountryMode, resolveSellerPaymentCountry } from '../../../../services/payment_country_service';

interface Env { DB: D1Database; ADMIN_API_KEY?: string; ADMIN_SYNC_SECRET?: string; PINE_API_KEY?: string; MUSE_API_KEY?: string; JWT_SECRET?: string; }
const CORS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key, X-Sync-Key, X-Api-Key',
  'Cache-Control': 'no-store',
};
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: CORS });

export const onRequestOptions: PagesFunction = async () => new Response(null, { status: 204, headers: CORS });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'MARKETPLACE_MANAGE');
    if (!auth.authorized) return out({ success: false, error: auth.error || 'Admin auth required.' }, (auth as any).statusCode || 401);
    const sellerId = String(params?.id || '').trim();
    if (!sellerId) return out({ success: false, error: 'Missing seller id.' }, 400);
    const seller = await env.DB.prepare('SELECT id, name, slug, status, payment_country_mode, payment_country_primary, payment_country_admin_lock, payment_country_lock_reason FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1').bind(sellerId).first<any>();
    if (!seller) return out({ success: false, error: 'Seller not found.' }, 404);
    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object' || typeof body.locked !== 'boolean') {
      return out({ success: false, code: 'INVALID_PAYLOAD', error: 'Boolean `locked` required.' }, 400);
    }
    const locked = body.locked;
    const lockedInt = locked ? 1 : 0;
    const auditReason = String(body.reason || '').trim().slice(0, 300) || null;
    const reasonClean = locked ? auditReason : null;
    const resetToAuto = Boolean(body.resetToAuto ?? body.reset_to_auto ?? locked);
    const nextMode = resetToAuto ? 'AUTO' : normalizePaymentCountryMode(seller.payment_country_mode);
    const nextPrimary = resetToAuto ? null : seller.payment_country_primary ? String(seller.payment_country_primary).trim().toUpperCase() : null;
    await env.DB.prepare("UPDATE sellers SET payment_country_admin_lock = ?, payment_country_lock_reason = ?, payment_country_mode = ?, payment_country_primary = ?, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NULL").bind(lockedInt, reasonClean, nextMode, nextPrimary, seller.id).run();
    await logAdminAudit(env.DB, {
      actorName: auth.adminName || (auth as any).member?.username || 'Admin',
      action: locked ? 'ADMIN_SELLER_PAYMENT_COUNTRY_LOCKED' : 'ADMIN_SELLER_PAYMENT_COUNTRY_UNLOCKED',
      targetId: seller.id,
      severity: locked ? 'WARN' : 'INFO',
      ipAddress: request.headers.get('cf-connecting-ip') || undefined,
      details: { sellerId: seller.id, sellerSlug: seller.slug, locked, reason: auditReason, resetToAuto, prevMode: seller.payment_country_mode || 'AUTO', prevPrimary: seller.payment_country_primary || null, nextMode, nextPrimary },
    }).catch(() => {});
    await invalidateSellerPaymentCountryCache(context, request, env, seller.slug);
    const signals = await loadSellerLiveGatewaySignals(env.DB, seller.id);
    const resolved = resolveSellerPaymentCountry(signals, { payment_country_mode: nextMode, payment_country_primary: nextPrimary, payment_country_admin_lock: lockedInt, payment_country_lock_reason: reasonClean });
    return out({ success: true, seller_id: seller.id, seller_slug: seller.slug, locked, reason: reasonClean, reset_to_auto: resetToAuto, prefs: { mode: nextMode, primary: nextPrimary, admin_lock: locked, lock_reason: reasonClean }, resolved });
  } catch (err: any) {
    return out({ success: false, error: err?.message || 'Internal error' }, 500);
  }
};
