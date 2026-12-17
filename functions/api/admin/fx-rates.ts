/**
 * Admin FX Rates API — GET / PUT /api/admin/fx-rates (Phase 8.1)
 * - ISSUE-424: Verify Admin permission (SELLER_GATEWAYS_MANAGE) at handler entry.
 * - Manages the 21-currency FX rate table + fx_spread_pct + FX_SANITY_BOUNDS.
 * - Every PUT writes an audit log to security_logs and clears RAM cache immediately.
 */
import { logAdminAudit } from '../../services/d1_service';
import {
  CURRENCY_EXPONENTS,
  FX_SANITY_BOUNDS,
  SUPPORTED_FX_CURRENCIES,
  getFxRates,
  saveFxRates,
} from '../../services/fx_rate_service';
import { verifyAdminAuth } from '../../services/mission_service';
import { SellerGatewayConfigError } from '../../services/seller_gateway_shared';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key',
  'Cache-Control': 'no-store',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SELLER_GATEWAYS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || 'Administrator permission required (SELLER_GATEWAYS_MANAGE).',
        }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const fxRates = await getFxRates(env.DB, { bypassCache: true });
    return new Response(
      JSON.stringify({
        success: true,
        fx_rates: fxRates,
        currencies: SUPPORTED_FX_CURRENCIES,
        exponents: CURRENCY_EXPONENTS,
        bounds: FX_SANITY_BOUNDS,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to load FX rates table.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SELLER_GATEWAYS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || 'Administrator permission required (SELLER_GATEWAYS_MANAGE).',
        }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => null)) as any;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid JSON payload.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const prev = await getFxRates(env.DB, { bypassCache: true });
    const updated = await saveFxRates(env.DB, {
      vnd_per_usd: body.vnd_per_usd,
      vnd_per_cny: body.vnd_per_cny,
      fx_spread_pct: body.fx_spread_pct,
      rates_vnd_per_unit: body.rates_vnd_per_unit,
    });

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'admin',
      action: 'ADMIN_FX_RATES_UPDATED',
      targetId: 'wcg_fx_rates_v1',
      severity: 'INFO',
      details: JSON.stringify({
        prev_usd: prev.vnd_per_usd,
        next_usd: updated.vnd_per_usd,
        prev_cny: prev.vnd_per_cny,
        next_cny: updated.vnd_per_cny,
        prev_spread: prev.fx_spread_pct,
        next_spread: updated.fx_spread_pct,
        updated_currencies: body.rates_vnd_per_unit ? Object.keys(body.rates_vnd_per_unit) : [],
      }),
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Updated 21-currency FX rate table and refreshed RAM cache.',
        fx_rates: updated,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SellerGatewayConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.httpStatus || 400, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to update FX rates table.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
