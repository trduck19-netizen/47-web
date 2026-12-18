import { evaluateAndSweepBillingState } from '../../services/billing_service';
import { reapOrphanPayCoreAndSoldCodes } from '../../services/pay_core_reaper_service';
import { runPeerMarketExpirationSweep } from '../../services/peer_trade_service';
import { timingSafeEqualStr } from '../../services/seller_sepay_service';
import { settleDailyAuctions, syncOosPauseAndAutoRenew } from '../../services/sponsored_slots_service';
import { evaluateDigitalWatchRules } from '../../services/digital_watch_service';
import { autoReleaseDueEscrow } from '../../services/escrow_service';
import { checkAndExpireOrdersD1, checkAndExpireSellerOrdersD1 } from '../../services/d1_service';
import { bumpCatalogEpoch } from '../../services/cache_service';
import { sweepExpiredSellers } from '../../services/seller_lifecycle_service';
import { auditApprovedPromoSubmissions } from '../../services/seller_promo_extension_service';
import { sweepExpiredUniversalQrIntents } from '../../services/seller_universal_qr_service';
import { downgradeExpiredProSellers } from '../../services/seller_saas_service';
import { sweepBreachedDisputeSlas } from '../../services/contract_sla_service';
import { runDataRetentionSweep } from '../../services/data_retention_service';

async function getCronTableCols(db: D1Database, tableName: string): Promise<Set<string>> {
  try {
    const info = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name?: string }>();
    return new Set((info?.results || []).map((c) => String(c.name || '').toLowerCase()).filter(Boolean));
  } catch {
    return new Set<string>();
  }
}

interface Env {
  DB: D1Database;
  CRON_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
  TELEGRAM_BOT_TOKEN?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Cron-Secret',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/cron/billing-sweep
 * Fail-Closed Cron endpoint authenticated strictly via CRON_SECRET (>= 16 chars).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const configuredSecret = String(env.CRON_SECRET || '').trim();
  if (configuredSecret.length < 16) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'SERVER_MISCONFIGURED',
        error: 'Missing CRON_SECRET environment variable (>= 16 characters) for billing sweep cron (Fail-Closed).',
      }),
      { status: 503, headers: CORS_HEADERS }
    );
  }

  const bearer = String(request.headers.get('Authorization') || '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  const headerSecret = String(request.headers.get('X-Cron-Secret') || '').trim();
  const supplied = bearer || headerSecret;

  if (!supplied || !timingSafeEqualStr(supplied, configuredSecret)) {
    return new Response(
      JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Invalid or missing CRON_SECRET.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, error: 'Database is not ready.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }

  // 1. Billing Sweep Phase
  let billingResult: Record<string, any> = {};
  let billingPhase: { ok: boolean; error?: string } = { ok: true };
  try {
    billingResult = (await evaluateAndSweepBillingState(env.DB, env)) as any;
    if ((billingResult as any)?.ok === false || (billingResult as any)?.success === false) {
      billingPhase = { ok: false, error: String((billingResult as any)?.error || 'Billing sweep reported failure') };
    }
  } catch (err: any) {
    billingPhase = { ok: false, error: String(err?.message || 'Billing sweep threw error') };
  }

  // 2. Pay-Core Orphan SOLD Code & Stale Attempt Reaper Phase (Koda §2 / §4 try/catch)
  let payCoreReaper: Record<string, any>;
  try {
    payCoreReaper = await reapOrphanPayCoreAndSoldCodes(env.DB, { limit: 30, graceMinutes: 10 });
  } catch (err: any) {
    payCoreReaper = {
      ok: false,
      recovered_locked: 0,
      compensated_debited: 0,
      settled_fulfilled: 0,
      reaped_sold_to_instock: 0,
      reaped_sold_to_reserved: 0,
      needs_reconciliation: 0,
      total_reaped: 0,
      error: String(err?.message || 'Pay-core orphan reaper threw unexpected error'),
    };
  }

  // 3. Anti P2: Controlled batch expiration sweep for peer market offers & unconfirmed holds (off public GET path)
  let peerMarketSweep: {
    ok: boolean;
    expired_offers: number;
    expired_trades: number;
    skipped?: boolean;
    error?: string;
  } = { ok: true, expired_offers: 0, expired_trades: 0 };
  try {
    const hasPeerTables = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('peer_listings','peer_offers','peer_trades','peer_trade_events')"
    ).first<{ cnt?: number }>();
    if (Number(hasPeerTables?.cnt || 0) >= 4) {
      const sw = await runPeerMarketExpirationSweep(env.DB, { offerLimit: 50, tradeLimit: 20 });
      peerMarketSweep = { ok: true, expired_offers: sw.expired_offers, expired_trades: sw.expired_trades };
    } else {
      peerMarketSweep = { ok: true, expired_offers: 0, expired_trades: 0, skipped: true };
    }
  } catch (err: any) {
    peerMarketSweep = {
      ok: false,
      expired_offers: 0,
      expired_trades: 0,
      error: String(err?.message || 'Peer market expiration sweep failed'),
    };
  }

  // 4. Sponsored Slots: missed-day expired bid refund + settle today's auctions + OOS pause/restore + auto-renew + prune dedup logs
  let sponsoredSweep: Record<string, any> = { ok: true, skipped: true };
  try {
    const hasSpTables = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('sponsored_campaigns','sponsored_auction_bids','sponsored_zones_config')"
    ).first<{ cnt?: number }>();
    if (Number(hasSpTables?.cnt || 0) >= 3) {
      const settlement = await settleDailyAuctions(env.DB);
      const sync = await syncOosPauseAndAutoRenew(env.DB);
      const phaseOk = settlement.ok !== false && Number(settlement.failed_refunds || 0) === 0;
      sponsoredSweep = {
        ok: phaseOk,
        settlement,
        sync,
        ...(phaseOk ? {} : { error: `Auction settlement has ${settlement.failed_refunds} failed refund(s) pending retry.` }),
      };
    }
  } catch (err: any) {
    sponsoredSweep = { ok: false, error: String(err?.message || 'Sponsored slots sweep failed') };
  }

  // 5. Digital Watch: batch sweep active restock / price-drop rules using Admin batch_limit & persistent wrap-around cursor (Muse M4/M5)
  let digitalWatchSweep: Record<string, any> = { ok: true, skipped: true };
  try {
    const hasWatchTable = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name = 'digital_watch_rules'"
    ).first<{ cnt?: number }>();
    if (Number(hasWatchTable?.cnt || 0) >= 1) {
      digitalWatchSweep = await evaluateDigitalWatchRules(env.DB, { useCronCursor: true });
    }
  } catch (err: any) {
    digitalWatchSweep = { ok: false, error: String(err?.message || 'Digital watch sweep failed') };
  }

  // 6. Escrow 168h Auto-Release Phase (orders + seller_orders)
  let escrowAutoRelease: Record<string, any> = { ok: true, skipped: true };
  try {
    const [orderCols, sellerOrderCols] = await Promise.all([
      getCronTableCols(env.DB, 'orders'),
      getCronTableCols(env.DB, 'seller_orders'),
    ]);
    const canReleaseDirect =
      orderCols.has('escrow_status') &&
      orderCols.has('hold_until') &&
      orderCols.has('shipping_status');
    const canReleaseSeller =
      sellerOrderCols.has('hold_until') &&
      sellerOrderCols.has('released_at') &&
      sellerOrderCols.has('deleted_at') &&
      sellerOrderCols.has('payment_channel') &&
      sellerOrderCols.has('pending_manual_code');
    if (canReleaseDirect || canReleaseSeller) {
      const escrowRes = await autoReleaseDueEscrow(env.DB, 'cron_billing_sweep_168h');
      const errs = Array.isArray(escrowRes?.errors) ? escrowRes.errors : [];
      escrowAutoRelease = {
        ok: errs.length === 0,
        processed: Number(escrowRes?.processed || 0),
        success_count: Number(escrowRes?.successCount || 0),
        errors: errs.slice(0, 10),
        ...(errs.length > 0 ? { error: String(errs[0]) } : {}),
      };
    }
  } catch (err: any) {
    escrowAutoRelease = { ok: false, error: String(err?.message || 'Escrow auto-release sweep failed') };
  }

  // 7. Unpaid Order 15m Expiry Phase (orders QR + seller_orders QR/Direct + bundle quota restore)
  let unpaidOrderExpiry: Record<string, any> = { ok: true, skipped: true };
  try {
    const [orderCols, invCols, sellerOrderCols, sellerCodeCols] = await Promise.all([
      getCronTableCols(env.DB, 'orders'),
      getCronTableCols(env.DB, 'inventory_codes'),
      getCronTableCols(env.DB, 'seller_orders'),
      getCronTableCols(env.DB, 'seller_codes'),
    ]);
    const canExpireDirect =
      invCols.size > 0 &&
      orderCols.has('product_id') &&
      orderCols.has('quantity') &&
      orderCols.has('payment_method') &&
      orderCols.has('expires_at');
    const canExpireSeller =
      sellerCodeCols.size > 0 &&
      sellerOrderCols.has('code_id') &&
      sellerOrderCols.has('product_id') &&
      sellerOrderCols.has('expires_at') &&
      sellerOrderCols.has('pending_manual_code') &&
      sellerOrderCols.has('sepay_transaction_id');
    if (canExpireDirect || canExpireSeller) {
      const expiredOrders = canExpireDirect
        ? await checkAndExpireOrdersD1(env.DB, undefined, { skipEpochBump: true })
        : 0;
      const expiredSellerOrders = canExpireSeller
        ? await checkAndExpireSellerOrdersD1(env.DB, undefined, { skipEpochBump: true })
        : 0;
      if (expiredOrders + expiredSellerOrders > 0) {
        await bumpCatalogEpoch(env.DB, 'cron_expire_orders').catch(() => {});
      }
      unpaidOrderExpiry = {
        ok: true,
        expired_orders: expiredOrders,
        expired_seller_orders: expiredSellerOrders,
      };
    }
  } catch (err: any) {
    unpaidOrderExpiry = { ok: false, error: String(err?.message || 'Unpaid order expiry sweep failed') };
  }

  // 8. Seller Lifecycle Expiry & Warning Notifications Sweep
  let sellerLifecycleSweep: Record<string, any> = { ok: true, skipped: true };
  try {
    sellerLifecycleSweep = await sweepExpiredSellers(env.DB, env);
  } catch (err: any) {
    sellerLifecycleSweep = { ok: false, error: String(err?.message || 'Seller lifecycle sweep failed') };
  }

  // 9. Promo Extension 48h Retention Audit Sweep
  let promoRetentionAudit: Record<string, any> = { ok: true, skipped: true };
  try {
    promoRetentionAudit = await auditApprovedPromoSubmissions(env.DB, env);
  } catch (err: any) {
    promoRetentionAudit = { ok: false, error: String(err?.message || 'Promo retention audit failed') };
  }

  // 10. Universal QR Payment Intents Expiry Sweep (Phase 8.3)
  let universalQrSweep: Record<string, any> = { ok: true, expired_intents: 0 };
  try {
    universalQrSweep = await sweepExpiredUniversalQrIntents(env.DB, 100);
  } catch (err: any) {
    universalQrSweep = { ok: false, expired_intents: 0, error: String(err?.message || 'Universal QR sweep failed') };
  }

  // 11. Seller Pro SaaS Grace-Period Downgrade Sweep (Wave P1 #4)
  let saasProDowngrade: Record<string, any> = { ok: true, downgraded_count: 0 };
  try {
    const res = await downgradeExpiredProSellers(env.DB);
    saasProDowngrade = {
      ok: true,
      downgraded_count: Number(res?.downgradedCount || 0),
      cutoff_iso: res?.cutoffIso || null,
    };
  } catch (err: any) {
    const msg = String(err?.message || 'Seller Pro SaaS downgrade sweep failed');
    if (/no such (column|table)/i.test(msg)) {
      saasProDowngrade = { ok: true, skipped: true, downgraded_count: 0 };
    } else {
      saasProDowngrade = { ok: false, downgraded_count: 0, error: msg };
    }
  }

  // 12. Contract SLA Dispute Breach Sweep (Phase 5.2 / Wave 3 P1-29)
  let disputeSlaSweep: Record<string, any> = { ok: true, breached_count: 0 };
  try {
    const slaCols = await getCronTableCols(env.DB, 'seller_disputes');
    if (slaCols.has('seller_sla_deadline_at')) {
      const res = await sweepBreachedDisputeSlas(env.DB);
      disputeSlaSweep = {
        ok: true,
        breached_count: Number(res?.breachedCount || 0),
        breached_dispute_ids: Array.isArray(res?.breachedDisputeIds) ? res.breachedDisputeIds.slice(0, 50) : [],
        quarantined_seller_ids: Array.isArray(res?.quarantinedSellerIds) ? res.quarantinedSellerIds.slice(0, 50) : [],
      };
    } else {
      disputeSlaSweep = { ok: true, skipped: true, breached_count: 0 };
    }
  } catch (err: any) {
    const msg = String(err?.message || 'Dispute SLA sweep failed');
    if (/no such (column|table)/i.test(msg)) {
      disputeSlaSweep = { ok: true, skipped: true, breached_count: 0 };
    } else {
      disputeSlaSweep = { ok: false, breached_count: 0, error: msg };
    }
  }

  // 13. Telegram Bot Expired Checkout Sessions Sweep (DB-05)
  let tgCheckoutSessionsSweep: Record<string, any> = { ok: true, pruned_count: 0 };
  try {
    const nowIso = new Date().toISOString();
    const pruneRes = await env.DB
      .prepare(
        `DELETE FROM seller_telegram_checkout_sessions
         WHERE rowid IN (
           SELECT rowid FROM seller_telegram_checkout_sessions
           WHERE expires_at <= ?
           LIMIT 200
         )`
      )
      .bind(nowIso)
      .run();
    const prunedCount = Number((pruneRes as any)?.meta?.changes ?? (pruneRes as any)?.changes ?? 0);
    tgCheckoutSessionsSweep = {
      ok: true,
      pruned_count: prunedCount,
    };
  } catch (err: any) {
    const msg = String(err?.message || 'Telegram checkout sessions sweep failed');
    if (/no such (column|table)/i.test(msg)) {
      tgCheckoutSessionsSweep = { ok: true, skipped: true, pruned_count: 0 };
    } else {
      tgCheckoutSessionsSweep = { ok: false, pruned_count: 0, error: msg };
    }
  }

  // 14. Bounded data retention sweep for append-only log tables (catalog S6.5).
  // Best-effort housekeeping: reported in the response and logged, but never fails the money phases.
  let dataRetentionSweep: Record<string, any> = { ok: true, total_deleted: 0 };
  try {
    dataRetentionSweep = await runDataRetentionSweep(env.DB);
    if (!dataRetentionSweep.ok) {
      console.error('[billing-sweep] data_retention_sweep errors:', dataRetentionSweep.errors);
    }
  } catch (err: any) {
    dataRetentionSweep = { ok: false, total_deleted: 0, error: String(err?.message || 'Data retention sweep failed') };
    console.error('[billing-sweep] data_retention_sweep threw:', dataRetentionSweep.error);
  }

  const failedPhases: string[] = [];
  if (!billingPhase.ok) failedPhases.push('billing_sweep');
  if (!payCoreReaper.ok) failedPhases.push('pay_core_reaper');
  if (!peerMarketSweep.ok) failedPhases.push('peer_market_sweep');
  if (!sponsoredSweep.ok) failedPhases.push('sponsored_sweep');
  if (!digitalWatchSweep.ok) failedPhases.push('digital_watch_sweep');
  if (!escrowAutoRelease.ok) failedPhases.push('escrow_auto_release');
  if (!unpaidOrderExpiry.ok) failedPhases.push('unpaid_order_expiry');
  if (!sellerLifecycleSweep.ok) failedPhases.push('seller_lifecycle_sweep');
  if (!promoRetentionAudit.ok) failedPhases.push('promo_retention_audit');
  if (!universalQrSweep.ok) failedPhases.push('universal_qr_sweep');
  if (!saasProDowngrade.ok) failedPhases.push('saas_pro_downgrade');
  if (!disputeSlaSweep.ok) failedPhases.push('dispute_sla_sweep');
  if (!tgCheckoutSessionsSweep.ok) failedPhases.push('tg_checkout_sessions_sweep');
  const allOk = failedPhases.length === 0;

  return new Response(
    JSON.stringify({
      ...billingResult,
      success: allOk,
      ok: allOk,
      failed_phases: failedPhases,
      billing_sweep: billingPhase,
      pay_core_reaper: payCoreReaper,
      peer_market_sweep: peerMarketSweep,
      sponsored_sweep: sponsoredSweep,
      digital_watch_sweep: digitalWatchSweep,
      escrow_auto_release: escrowAutoRelease,
      unpaid_order_expiry: unpaidOrderExpiry,
      seller_lifecycle_sweep: sellerLifecycleSweep,
      promo_retention_audit: promoRetentionAudit,
      universal_qr_sweep: universalQrSweep,
      saas_pro_downgrade: saasProDowngrade,
      dispute_sla_sweep: disputeSlaSweep,
      tg_checkout_sessions_sweep: tgCheckoutSessionsSweep,
      data_retention_sweep: dataRetentionSweep,
      timestamp: new Date().toISOString(),
    }),
    { status: allOk ? 200 : 500, headers: CORS_HEADERS }
  );
};
