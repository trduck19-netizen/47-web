/**
 * Mode 2: Per-Seller BYO Discord Bot Interactions Endpoint
 * POST /api/webhooks/discord/seller/:botPublicId
 *
 * Security (Anti-Write-Amplification & 0s Global Lock):
 * 1. NOT exempted from D1 Kill-Switch.
 * 2. Validates header format (128-hex sig + fresh 300s timestamp) + bounded body <= 65536 B BEFORE cache/D1.
 * 3. Looks up `public_key` via RAM Isolate Cache (5m TTL) + Negative-Cache (60s).
 * 4. Invalid Ed25519 signature throttled in RAM (`edge_rate_limit_service.ts`) -> ZERO D1 writes!
 * 5. Valid Ed25519 `PING (type === 1)` ALWAYS returns `200 { type: 1 }` even while PENDING/disabled.
 * 6. For `type 2/3/5`, reads live `approval_status`/`admin_locked`/`is_enabled` from D1 (0s lock latency).
 */

import {
  isFreshDiscordTimestamp,
  isValidDiscordSignatureHex,
  verifyDiscordEd25519Signature,
} from '../../../../services/discord_crypto_utils';
import { checkEdgeRamAuthRateLimit, extractEdgeClientIp } from '../../../../services/edge_rate_limit_service';
import {
  SellerDiscordServiceEnv,
  handleDiscordInteraction,
  lookupByoBotPublicKeyCached,
} from '../../../../services/seller_discord_bot_service';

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
  const { params, request, env } = context;
  const botPublicId = String(params?.botPublicId || '').trim();

  if (!botPublicId || botPublicId.length < 12 || !env.DB) {
    return new Response(JSON.stringify({ error: 'Bot endpoint not found' }), { status: 404, headers: JSON_HEADERS });
  }

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_DISCORD_BODY_BYTES) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), { status: 413, headers: JSON_HEADERS });
  }

  const sig = String(request.headers.get('X-Signature-Ed25519') || '').trim();
  const ts = String(request.headers.get('X-Signature-Timestamp') || '').trim();
  const clientIp = extractEdgeClientIp(request);

  // Reject malformed signature/timestamp in RAM before touching cache or D1 (0 D1 reads & 0 D1 writes)
  if (!isValidDiscordSignatureHex(sig) || !isFreshDiscordTimestamp(ts)) {
    const rl = checkEdgeRamAuthRateLimit(`discord_sig_fail:${botPublicId}:${clientIp}`, INVALID_SIG_LIMIT_PER_HOUR, HOUR_MS);
    if (!rl.allowed) {
      return new Response(JSON.stringify({ error: 'Too many invalid signatures' }), {
        status: 429,
        headers: { ...JSON_HEADERS, 'Retry-After': String(rl.retryAfterSec) },
      });
    }
    return new Response(JSON.stringify({ error: 'Invalid signature headers' }), { status: 401, headers: JSON_HEADERS });
  }

  const cached = await lookupByoBotPublicKeyCached(env.DB, botPublicId);
  if (!cached.found || !cached.publicKey || !cached.sellerId) {
    return new Response(JSON.stringify({ error: 'Bot endpoint not found' }), { status: 404, headers: JSON_HEADERS });
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_DISCORD_BODY_BYTES) {
    return new Response(JSON.stringify({ error: 'Payload too large' }), { status: 413, headers: JSON_HEADERS });
  }

  const verified = await verifyDiscordEd25519Signature({
    publicKeyHex: cached.publicKey,
    signatureHex: sig,
    timestamp: ts,
    rawBody,
  });

  if (!verified.ok) {
    const rl = checkEdgeRamAuthRateLimit(`discord_sig_fail:${botPublicId}:${clientIp}`, INVALID_SIG_LIMIT_PER_HOUR, HOUR_MS);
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

  const origin = new URL(request.url).origin;
  const result = await handleDiscordInteraction({
    db: env.DB,
    env,
    origin,
    mode: 'BYO_BOT',
    byoSellerId: cached.sellerId,
    interaction,
    ctx: context,
  });

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: JSON_HEADERS,
  });
};
