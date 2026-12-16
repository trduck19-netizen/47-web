/**
 * Mode 1: Platform Shared Discord Bot Interactions Endpoint
 * POST /api/webhooks/discord/platform
 *
 * Security (Fail-Closed, ZERO D1 writes on invalid signatures):
 * 1. NOT exempted from D1 Kill-Switch (blocked at Edge 503 if kill switch active).
 * 2. Requires env.DISCORD_PLATFORM_PUBLIC_KEY (fail-closed 503 if unconfigured).
 * 3. Bounded body <= 65536 B + RAM invalid-signature rate limit (`edge_rate_limit_service.ts`).
 * 4. Verifies Ed25519 signature + 300s timestamp window in Edge RAM BEFORE JSON parse or any D1 read.
 */

import { isValidDiscordPublicKeyHex, verifyDiscordEd25519Signature } from '../../../services/discord_crypto_utils';
import { checkEdgeRamAuthRateLimit, extractEdgeClientIp } from '../../../services/edge_rate_limit_service';
import {
  SellerDiscordServiceEnv,
  handleDiscordInteraction,
} from '../../../services/seller_discord_bot_service';

const MAX_DISCORD_BODY_BYTES = 65536;
const INVALID_SIG_LIMIT_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Signature-Ed25519, X-Signature-Timestamp',
    },
  });

export const onRequestPost: PagesFunction<SellerDiscordServiceEnv> = async (context) => {
  const { request, env } = context;
  const pubKey = String(env.DISCORD_PLATFORM_PUBLIC_KEY || '').trim();
  if (!isValidDiscordPublicKeyHex(pubKey)) {
    return new Response(
      JSON.stringify({
        success: false,
        code: 'DISCORD_PLATFORM_BOT_NOT_CONFIGURED',
        error: 'DISCORD_PLATFORM_PUBLIC_KEY is not configured.',
      }),
      { status: 503, headers: JSON_HEADERS }
    );
  }

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_DISCORD_BODY_BYTES) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), { status: 413, headers: JSON_HEADERS });
  }

  const sig = String(request.headers.get('X-Signature-Ed25519') || '').trim();
  const ts = String(request.headers.get('X-Signature-Timestamp') || '').trim();
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_DISCORD_BODY_BYTES) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), { status: 413, headers: JSON_HEADERS });
  }

  const verified = await verifyDiscordEd25519Signature({
    publicKeyHex: pubKey,
    signatureHex: sig,
    timestamp: ts,
    rawBody,
  });

  if (!verified.ok) {
    const clientIp = extractEdgeClientIp(request);
    const rl = checkEdgeRamAuthRateLimit(`discord_sig_fail:platform:${clientIp}`, INVALID_SIG_LIMIT_PER_HOUR, HOUR_MS);
    if (!rl.allowed) {
      return new Response(JSON.stringify({ error: 'Too many invalid signatures' }), {
        status: 429,
        headers: { ...JSON_HEADERS, 'Retry-After': String(rl.retryAfterSec) },
      });
    }
    return new Response(JSON.stringify({ error: 'Invalid request signature', reason: verified.reason }), {
      status: 401,
      headers: JSON_HEADERS,
    });
  }

  let interaction: any;
  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), { status: 400, headers: JSON_HEADERS });
  }

  if (!env.DB) {
    return new Response(JSON.stringify({ error: 'Database unavailable' }), { status: 503, headers: JSON_HEADERS });
  }

  const origin = new URL(request.url).origin;
  const result = await handleDiscordInteraction({
    db: env.DB,
    env,
    origin,
    mode: 'PLATFORM_SHARED',
    interaction,
    ctx: context,
  });

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: JSON_HEADERS,
  });
};
