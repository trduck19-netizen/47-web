import { readRawTextBodyWithLimit } from '../../services/seller_gateway_shared';
import {
  SupplierConfigError,
  processAffiliatePostback,
} from '../../services/supplier_connector_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  MARKETPLACE_CODE_KEY?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-WCG-Signature, X-WCG-Timestamp, X-WCG-Supplier-Code',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * POST /api/webhooks/affiliate-postback
 * Receives Postback Webhooks from official partner affiliate networks (PA1 AFFILIATE_POSTBACK mode).
 * Protected by HMAC-SHA256 signature + ±300s replay window + idempotency (supplier_id, external_order_ref, entry_type).
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const signatureHeader = (
      request.headers.get('X-WCG-Signature') ||
      request.headers.get('X-Signature') ||
      ''
    ).trim();

    const timestampHeader = (
      request.headers.get('X-WCG-Timestamp') ||
      request.headers.get('X-Timestamp') ||
      ''
    ).trim();

    if (!signatureHeader) {
      return new Response(
        JSON.stringify({ success: false, code: 'MISSING_SIGNATURE', error: 'Missing webhook signature header.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const bodyRead = await readRawTextBodyWithLimit(request, 65536);
    if (!bodyRead.ok) {
      return new Response(
        JSON.stringify({ success: false, code: bodyRead.code, error: bodyRead.error }),
        { status: bodyRead.status, headers: CORS_HEADERS }
      );
    }
    const rawBody = bodyRead.rawText;

    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'Database is not ready.' }), {
        status: 500,
        headers: CORS_HEADERS,
      });
    }

    const url = new URL(request.url);
    let bodySupplierCode = '';
    try {
      const parsed = JSON.parse(rawBody || '{}');
      if (parsed?.supplier_code) bodySupplierCode = String(parsed.supplier_code);
    } catch {}

    const supplierCode = (
      request.headers.get('X-WCG-Supplier-Code') ||
      url.searchParams.get('supplier_code') ||
      bodySupplierCode ||
      ''
    ).trim();

    const result = await processAffiliatePostback(env.DB, env, {
      supplierCode,
      rawBody,
      signatureHeader,
      timestampHeader,
    });

    return new Response(
      JSON.stringify({
        success: result.ok,
        duplicate: result.duplicate,
        ledger_id: result.ledgerId,
        error: result.error,
      }),
      { status: result.status, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof SupplierConfigError) {
      return new Response(
        JSON.stringify({ success: false, code: err.code, error: err.message }),
        { status: err.status, headers: CORS_HEADERS }
      );
    }
    console.error('[Affiliate Postback Webhook error]', err);
    return new Response(
      JSON.stringify({ success: false, error: 'Internal server error processing affiliate postback.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
