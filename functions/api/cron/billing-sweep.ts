import { evaluateAndSweepBillingState } from '../../services/billing_service';
import { reapOrphanPayCoreAndSoldCodes } from '../../services/pay_core_reaper_service';
import { runPeerMarketExpirationSweep } from '../../services/peer_trade_service';
import { timingSafeEqualStr } from '../../services/seller_sepay_service';
import { settleDailyAuctions, syncOosPauseAndAutoRenew } from '../../services/sponsored_slots_service';
import { evaluateDigitalWatchRules } from '../../services/digital_watch_service';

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
        error: 'Thiếu biến môi trường CRON_SECRET (>= 16 ký tự) cho tác vụ quét chu kỳ thanh toán (Fail-Closed).',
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
      JSON.stringify({ success: false, code: 'UNAUTHORIZED', error: 'Sai hoặc thiếu CRON_SECRET.' }),
      { status: 401, headers: CORS_HEADERS }
    );
  }

  if (!env.DB) {
    return new Response(
      JSON.stringify({ success: false, error: 'Database chưa sẵn sàng.' }),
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

  const failedPhases: string[] = [];
  if (!billingPhase.ok) failedPhases.push('billing_sweep');
  if (!payCoreReaper.ok) failedPhases.push('pay_core_reaper');
  if (!peerMarketSweep.ok) failedPhases.push('peer_market_sweep');
  if (!sponsoredSweep.ok) failedPhases.push('sponsored_sweep');
  if (!digitalWatchSweep.ok) failedPhases.push('digital_watch_sweep');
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
      timestamp: new Date().toISOString(),
    }),
    { status: allOk ? 200 : 500, headers: CORS_HEADERS }
  );
};
