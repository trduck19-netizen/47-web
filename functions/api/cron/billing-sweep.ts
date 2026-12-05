import { evaluateAndSweepBillingState } from '../../services/billing_service';
import { runPeerMarketExpirationSweep } from '../../services/peer_trade_service';
import { timingSafeEqualStr } from '../../services/seller_sepay_service';
import { settleDailyAuctions, syncOosPauseAndAutoRenew } from '../../services/sponsored_slots_service';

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

  const result = await evaluateAndSweepBillingState(env.DB, env);

  // Anti P2: Controlled batch expiration sweep for peer market offers & unconfirmed holds (off public GET path)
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

  // Sponsored Slots: settle today's daily auctions + sync OOS pause/restore + auto-renew + prune dedup logs
  let sponsoredSweep: Record<string, any> = { ok: true, skipped: true };
  try {
    const hasSpTables = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('sponsored_campaigns','sponsored_auction_bids','sponsored_zones_config')"
    ).first<{ cnt?: number }>();
    if (Number(hasSpTables?.cnt || 0) >= 3) {
      const settlement = await settleDailyAuctions(env.DB);
      const sync = await syncOosPauseAndAutoRenew(env.DB);
      sponsoredSweep = { ok: true, settlement, sync };
    }
  } catch (err: any) {
    sponsoredSweep = { ok: false, error: String(err?.message || 'Sponsored slots sweep failed') };
  }

  return new Response(
    JSON.stringify({
      success: true,
      ...result,
      peer_market_sweep: peerMarketSweep,
      sponsored_sweep: sponsoredSweep,
      timestamp: new Date().toISOString(),
    }),
    { status: 200, headers: CORS_HEADERS }
  );
};
