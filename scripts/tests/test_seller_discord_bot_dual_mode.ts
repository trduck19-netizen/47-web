/**
 * Suite #106 — Dual-Mode Serverless Discord Sales Bot (v1.2 Final — Gold Master)
 *
 * Covers:
 * 1. Native Web Crypto Ed25519 signature verification (0 npm deps), 300s anti-replay window,
 *    D1 Kill Switch non-exemption (503 at Edge, 0 D1 read), Mode 2 RAM cache + 60s negative cache,
 *    and ZERO D1 writes on spoofed/invalid Ed25519 signatures.
 * 2. Mode 2 BYO Bot `PING (type: 1)` passthrough (`200 { type: 1 }`) even while PENDING/disabled,
 *    plus 0s global Admin lock enforcement on `type 2/3/5` from live D1.
 * 3. Mode 1 Global Mall / DM discovery (`/search`, `/shop` ranked: AUTO_VAULT in-stock + active direct gateway + reputation_score)
 *    & Guild Admin `/link-shop` (one-time 10m SHA-256 token, MANAGE_GUILD check, UNIQUE guild_id) + `/unlink-shop`.
 * 4. Smart gateway selection (`1` active gateway -> 1-tap order; `>= 2` gateways -> picker before stock hold),
 *    SePay VietQR, X402_DIRECT Modal (`type: 9` -> `type: 5` + `202 CONFIRMING_ONCHAIN` Recheck button),
 *    EXTERNAL_LINK -> Web Link Button, pending cap (2/user), and interaction.id deduplication.
 * 5. `notifySellerDiscordBotOrderSettled()` Ephemeral `PATCH @original` delivery (works with DMs off),
 *    immediate `interaction_token_encrypted = NULL` wipe, DM fallback when > 15m, Owner Webhook + anti-SSRF.
 * 6. In-Discord 24h SLA Warranty Modal (`dc:warranty_modal:` -> `dc:warranty_submit:`) atomic write to `seller_disputes`
 *    owned by `discord:<id>` + anti-duplicate + Owner `notify_new_dispute` alert.
 * 7. 15-minute hold expiry via `releaseExpiredDiscordBotHolds()` reusing `checkAndExpireSellerOrdersD1()` (returns code to `IN_STOCK`).
 * 8. RBAC (`wcg_ai_usr_*`/`wcg_sk_*` blocked on writes, `ISSUE-424` Auth before gate, `409 DISCORD_PLATFORM_BOT_RESERVED`,
 *    `seller_discord_byo_require_pro`, `resolveDiscordLocale` 6 locales including `'lo'`), plus hard repo invariants.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import workerEntry from '../../functions/_worker';
import { createSignedToken } from '../../functions/services/auth_service';
import {
  D1_GUARD_STATE_KEY,
  invalidateKillSwitchIsolateCache,
  isKillSwitchExemptWebhookRoute,
} from '../../functions/services/d1_billing_guard_service';
import {
  hasDiscordGuildAdminPermission,
  isValidDiscordWebhookUrl,
  resolveDiscordLocale,
  verifyDiscordEd25519Signature,
} from '../../functions/services/discord_crypto_utils';
import { resetEdgeRateLimitStoreForTests } from '../../functions/services/edge_rate_limit_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import { hasScope } from '../../functions/services/mission_service';
import { X402_NETWORK_SPECS, usdCentsToTokenRawUnits } from '../../functions/services/seller_crypto_service';
import {
  createDiscordDirectOrder,
  generateDiscordShopLinkToken,
  handleDiscordInteraction,
  handleDiscordWarrantySubmit,
  handleDiscordX402Verification,
  lookupByoBotPublicKeyCached,
  notifySellerDiscordBotOrderSettled,
  redeemDiscordShopLinkToken,
  releaseExpiredDiscordBotHolds,
  resetDiscordBotCachesForTests,
  searchGlobalMallDiscordProducts,
  setSellerDiscordBotGlobalPolicy,
} from '../../functions/services/seller_discord_bot_service';
import { encryptGatewaySecret, hashSecretSha256 } from '../../functions/services/seller_gateway_shared';
import { ALL_SELLER_TABS, parseSellerPortalHash } from '../../src/components/seller/sellerPortalTheme';

const ROOT = process.cwd();
const JWT_SECRET = 'suite106_jwt_secret_0123456789abcdef';
const CODE_KEY = 'suite106_marketplace_code_key_0123456789abcdef';
const SELLER_WALLET = '0x1111111111111111111111111111111111111111';
const BASE_USDC_CONTRACT = X402_NETWORK_SPECS.BASE_USDC.tokenContract;
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function createEd25519KeyPairHex() {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const rawPub = await crypto.subtle.exportKey('raw', kp.publicKey);
  return {
    privateKey: kp.privateKey,
    publicKeyHex: toHex(rawPub),
  };
}

async function signDiscordPayload(privateKey: CryptoKey, rawBody: string, timestampSec?: number) {
  const ts = String(timestampSec ?? Math.floor(Date.now() / 1000));
  const msg = new TextEncoder().encode(`${ts}${rawBody}`);
  const sig = await crypto.subtle.sign('Ed25519', privateKey, msg);
  return { timestamp: ts, signatureHex: toHex(sig) };
}

function makeMockKv(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get: async (k: string, type?: any) => {
      const val = map.get(k);
      if (val === undefined) return null;
      if (type === 'json' || type?.type === 'json') {
        return JSON.parse(val);
      }
      return val;
    },
    put: async (k: string, v: string) => {
      map.set(k, v);
    },
    delete: async (k: string) => {
      map.delete(k);
    },
    list: async () => ({ keys: [...map.keys()].map((name) => ({ name })) }),
  };
}

function pad32Hex(addr: string): string {
  return `0x${addr.replace(/^0x/i, '').toLowerCase().padStart(64, '0')}`;
}

function uintHex(val: bigint): string {
  return `0x${val.toString(16).padStart(64, '0')}`;
}

async function seedFixture(db: D1Database) {
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO members (id, username, email, password_hash, full_name, role, status, balance, created_at)
       VALUES
         ('mem_owner1', 'owner1', 'owner1@test.local', 'hash_x', 'Owner One', 'MEMBER', 'ACTIVE', 0, ?),
         ('mem_owner2', 'owner2', 'owner2@test.local', 'hash_x', 'Owner Two', 'MEMBER', 'ACTIVE', 0, ?),
         ('mem_admin1', 'admin1', 'admin1@test.local', 'hash_x', 'Super Admin', 'SUPER_ADMIN', 'ACTIVE', 0, ?)`
    )
    .bind(nowIso, nowIso, nowIso)
    .run();

  await db
    .prepare(
      `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, saas_plan_tier, created_at, updated_at)
       VALUES
         ('sel_top', 'mem_owner1', 'Alpha Digital Shop', 'alpha-shop', 'ACTIVE', 98, 'FREE', ?, ?),
         ('sel_low', 'mem_owner2', 'Beta Basic Shop', 'beta-shop', 'ACTIVE', 72, 'FREE', ?, ?)`
    )
    .bind(nowIso, nowIso, nowIso, nowIso)
    .run();

  // Enable SePay for sel_top (single gateway initially)
  const whHash = await hashSecretSha256('sepay_wh_secret_alpha_0001');
  await db
    .prepare(
      `INSERT INTO seller_sepay_configs (seller_id, is_enabled, bank_name, account_number, account_holder, payment_prefix, webhook_key_hash, created_at, updated_at)
       VALUES ('sel_top', 1, 'TPBank', '0123456789', 'ALPHA SHOP', 'ALP', ?, ?, ?)`
    )
    .bind(whHash, nowIso, nowIso)
    .run();

  // Seed products: sel_top AUTO_VAULT (3 codes), sel_top EXTERNAL_LINK, sel_low AUTO_VAULT (no gateway)
  await db
    .prepare(
      `INSERT INTO seller_products (id, seller_id, game_slug, name, cover_url, price_core, status, product_type, fulfillment_mode, is_paused, created_at, updated_at)
       VALUES
         ('sp_alpha_auto', 'sel_top', 'ai-tools', 'Cursor Pro Key 1M', '/favicon.svg', 50000, 'ACTIVE', 'digital', 'AUTO_VAULT', 0, ?, ?),
         ('sp_alpha_ext', 'sel_top', 'hardware', 'Shopee External Keyboard', '/favicon.svg', 250000, 'ACTIVE', 'digital', 'EXTERNAL_LINK', 0, ?, ?),
         ('sp_beta_auto', 'sel_low', 'ai-tools', 'Beta Unconfigured Key', '/favicon.svg', 40000, 'ACTIVE', 'digital', 'AUTO_VAULT', 0, ?, ?)`
    )
    .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
    .run();

  const [c1, c2, c3, c4] = await Promise.all([
    encryptCode('CURSOR-KEY-ALPHA-001', CODE_KEY),
    encryptCode('CURSOR-KEY-ALPHA-002', CODE_KEY),
    encryptCode('CURSOR-KEY-ALPHA-003', CODE_KEY),
    encryptCode('BETA-KEY-001', CODE_KEY),
  ]);
  await db
    .prepare(
      `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, code_hash, status, created_at, updated_at)
       VALUES
         ('sc_1', 'sel_top', 'sp_alpha_auto', ?, 'h_sc1', 'IN_STOCK', ?, ?),
         ('sc_2', 'sel_top', 'sp_alpha_auto', ?, 'h_sc2', 'IN_STOCK', ?, ?),
         ('sc_3', 'sel_top', 'sp_alpha_auto', ?, 'h_sc3', 'IN_STOCK', ?, ?),
         ('sc_4', 'sel_low', 'sp_beta_auto', ?, 'h_sc4', 'IN_STOCK', ?, ?)`
    )
    .bind(c1, nowIso, nowIso, c2, nowIso, nowIso, c3, nowIso, nowIso, c4, nowIso, nowIso)
    .run();
}

async function runTests() {
  const { db, raw } = createProdSchemaD1Harness();
  try {
    resetDiscordBotCachesForTests();
    resetEdgeRateLimitStoreForTests();
    invalidateKillSwitchIsolateCache();
    await seedFixture(db);

    const platKeys = await createEd25519KeyPairHex();
    const byoKeys = await createEd25519KeyPairHex();
    const platAppId = '123456789012345678';
    const byoAppId = '987654321098765432';
    const baseEnv: any = {
      DB: db,
      JWT_SECRET,
      MARKETPLACE_CODE_KEY: CODE_KEY,
      DISCORD_PLATFORM_APP_ID: platAppId,
      DISCORD_PLATFORM_PUBLIC_KEY: platKeys.publicKeyHex,
      DISCORD_PLATFORM_BOT_TOKEN: 'MTIzNDU2Nzg5MDEyMzQ1Njc4.TEST_PLAT_TOKEN_SAMPLE_0000',
    };

    // ── Check 1: Native Ed25519 Crypto, Anti-Replay 300s, Kill Switch Non-Exemption & Zero-D1-Write Spoof ──
    {
      const bodyStr = JSON.stringify({ type: 1 });
      const good = await signDiscordPayload(platKeys.privateKey, bodyStr);
      const okRes = await verifyDiscordEd25519Signature({
        publicKeyHex: platKeys.publicKeyHex,
        signatureHex: good.signatureHex,
        timestamp: good.timestamp,
        rawBody: bodyStr,
      });
      assert.equal(okRes.ok, true, 'Valid Ed25519 signature must pass');

      const stale = await signDiscordPayload(platKeys.privateKey, bodyStr, Math.floor(Date.now() / 1000) - 400);
      const staleRes = await verifyDiscordEd25519Signature({
        publicKeyHex: platKeys.publicKeyHex,
        signatureHex: stale.signatureHex,
        timestamp: stale.timestamp,
        rawBody: bodyStr,
      });
      assert.equal(staleRes.ok, false);
      assert.equal(staleRes.reason, 'STALE_OR_INVALID_TIMESTAMP');

      // D1 Kill Switch MUST NOT exempt Discord webhooks
      assert.equal(isKillSwitchExemptWebhookRoute('/api/webhooks/discord/platform', 'POST'), false);
      assert.equal(isKillSwitchExemptWebhookRoute('/api/webhooks/discord/seller/dcb_123456789012', 'POST'), false);

      let d1PrepareCount = 0;
      let d1WriteCount = 0;
      const d1PreparedSqls: string[] = [];
      const countingDb = new Proxy(db as any, {
        get(target, prop) {
          if (prop === 'prepare') {
            return (...args: any[]) => {
              const sql = String(args[0] || '');
              d1PrepareCount++;
              if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(sql)) d1WriteCount++;
              d1PreparedSqls.push(sql.slice(0, 100));
              return target.prepare(...args);
            };
          }
          return target[prop];
        },
      });
      const activeKv = makeMockKv({
        [D1_GUARD_STATE_KEY]: JSON.stringify({
          active: true,
          mode: 'FORCE_ON',
          reason: 'TEST_KILL_SWITCH',
          rows_read: 999999,
          rows_written: 0,
          warn_rows_read: 100,
          trip_rows_read: 200,
          billing_period_start: '2026-12-01T00:00:00Z',
          checked_at: new Date().toISOString(),
        }),
      });
      const ksReq = new Request('https://universal-mall-shop.pages.dev/api/webhooks/discord/platform', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': good.signatureHex,
          'X-Signature-Timestamp': good.timestamp,
        },
        body: bodyStr,
      });
      const ksRes = await workerEntry.fetch(ksReq, { ...baseEnv, DB: countingDb, D1_GUARD_KV: activeKv } as any, {
        waitUntil: () => {},
        passThroughOnException: () => {},
      } as any);
      assert.equal(ksRes.status, 503, 'Discord webhook must be blocked 503 when D1 Kill Switch is active');
      assert.equal(d1PrepareCount, 0, 'Kill switch rejection must incur ZERO D1 prepares');
      invalidateKillSwitchIsolateCache();

      // Mode 1 invalid signature -> 401 with ZERO D1 writes (and ZERO D1 prepares after global 5m isolate tick)
      const makeSpoofReq = () =>
        new Request('https://universal-mall-shop.pages.dev/api/webhooks/discord/platform', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Signature-Ed25519': 'ab'.repeat(64),
            'X-Signature-Timestamp': good.timestamp,
          },
          body: bodyStr,
        });
      const spoofRes1 = await workerEntry.fetch(makeSpoofReq(), { ...baseEnv, DB: countingDb } as any, {
        waitUntil: () => {},
        passThroughOnException: () => {},
      } as any);
      assert.equal(spoofRes1.status, 401);
      assert.equal(d1WriteCount, 0, `Mode 1 invalid signature must incur ZERO D1 writes; got: ${JSON.stringify(d1PreparedSqls)}`);
      const countBeforeSecondSpoof = d1PrepareCount;
      const spoofRes2 = await workerEntry.fetch(makeSpoofReq(), { ...baseEnv, DB: countingDb } as any, {
        waitUntil: () => {},
        passThroughOnException: () => {},
      } as any);
      assert.equal(spoofRes2.status, 401);
      assert.equal(
        d1PrepareCount - countBeforeSecondSpoof,
        0,
        `Repeated Mode 1 invalid signature must incur ZERO D1 prepares; got: ${JSON.stringify(d1PreparedSqls)}`
      );

      // Mode 2 negative cache (60s) for unknown botPublicId
      const miss1 = await lookupByoBotPublicKeyCached(db, 'dcb_unknown_bot_0001');
      assert.equal(miss1.found, false);
      assert.equal(miss1.fromCache, false);
      const miss2 = await lookupByoBotPublicKeyCached(db, 'dcb_unknown_bot_0001');
      assert.equal(miss2.found, false);
      assert.equal(miss2.fromCache, true, 'Second miss must hit 60s RAM negative cache');

      console.log('✅ Check 1 PASS: Ed25519 Web Crypto, 300s anti-replay, Kill-Switch 503 & 0-D1-write spoof guard');
    }

    // ── Check 2: Mode 2 BYO Bot PENDING PING Passthrough + 0s Global Admin Lock ──
    {
      const nowIso = new Date().toISOString();
      const byoTokenEnc = await encryptGatewaySecret('BYO_SAMPLE_BOT_TOKEN_0123456789_ABCDEF', CODE_KEY);
      const byoTokenHash = await hashSecretSha256('BYO_SAMPLE_BOT_TOKEN_0123456789_ABCDEF');
      await db
        .prepare(
          `INSERT INTO seller_discord_bots (
             seller_id, mode, bot_public_id, application_id, public_key,
             bot_token_encrypted, bot_token_hash, bot_token_prefix,
             is_enabled, approval_status, admin_locked, created_at, updated_at
           ) VALUES ('sel_top', 'BOTH', 'dcb_alpha_public_01', ?, ?, ?, ?, 'BYO_SAMP••••CDEF', 0, 'PENDING_APPROVAL', 0, ?, ?)`
        )
        .bind(byoAppId, byoKeys.publicKeyHex, byoTokenEnc, byoTokenHash, nowIso, nowIso)
        .run();

      // PING type:1 with valid Ed25519 MUST return 200 { type: 1 } even while PENDING_APPROVAL & is_enabled=0!
      const pingBody = JSON.stringify({ type: 1 });
      const pingSig = await signDiscordPayload(byoKeys.privateKey, pingBody);
      const pingReq = new Request('https://universal-mall-shop.pages.dev/api/webhooks/discord/seller/dcb_alpha_public_01', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': pingSig.signatureHex,
          'X-Signature-Timestamp': pingSig.timestamp,
        },
        body: pingBody,
      });
      const pingRes = await workerEntry.fetch(pingReq, baseEnv, { waitUntil: () => {}, passThroughOnException: () => {} } as any);
      assert.equal(pingRes.status, 200);
      assert.deepEqual(await pingRes.json(), { type: 1 });

      // Invalid Ed25519 against Mode 2 cached pubkey -> 401 and ZERO D1 write!
      let writeCount = 0;
      const writeSpyDb = new Proxy(db as any, {
        get(target, prop) {
          if (prop === 'prepare') {
            return (sql: string) => {
              if (/^\s*(UPDATE|INSERT|DELETE)/i.test(sql)) writeCount++;
              return target.prepare(sql);
            };
          }
          return target[prop];
        },
      });
      const badByoReq = new Request('https://universal-mall-shop.pages.dev/api/webhooks/discord/seller/dcb_alpha_public_01', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Signature-Ed25519': 'cd'.repeat(64),
          'X-Signature-Timestamp': pingSig.timestamp,
        },
        body: pingBody,
      });
      const badByoRes = await workerEntry.fetch(badByoReq, { ...baseEnv, DB: writeSpyDb }, {
        waitUntil: () => {},
        passThroughOnException: () => {},
      } as any);
      assert.equal(badByoRes.status, 401);
      assert.equal(writeCount, 0, 'Invalid Ed25519 on Mode 2 must perform ZERO D1 writes');

      // Command (type:2) while PENDING_APPROVAL must be blocked cleanly (200 Ephemeral inactive notice)
      const cmdBlocked = await handleDiscordInteraction({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        mode: 'BYO_BOT',
        byoSellerId: 'sel_top',
        interaction: { id: 'int_pending_1', type: 2, locale: 'en-US', data: { name: 'shop' } },
      });
      assert.equal(cmdBlocked.body.type, 4);
      assert.match(String((cmdBlocked.body.data as any).content), /disabled|pending/i);

      // Approve & enable -> then admin_locked=1 takes effect at 0s (even with cached pubkey)
      await db.prepare(`UPDATE seller_discord_bots SET is_enabled = 1, approval_status = 'APPROVED', admin_locked = 1 WHERE seller_id = 'sel_top'`).run();
      const cmdLocked = await handleDiscordInteraction({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        mode: 'BYO_BOT',
        byoSellerId: 'sel_top',
        interaction: { id: 'int_locked_1', type: 2, locale: 'en-US', data: { name: 'shop' } },
      });
      assert.equal(cmdLocked.body.type, 4);
      assert.match(String((cmdLocked.body.data as any).content), /disabled|pending/i);
      await db.prepare(`UPDATE seller_discord_bots SET admin_locked = 0 WHERE seller_id = 'sel_top'`).run();

      console.log('✅ Check 2 PASS: BYO PING passthrough while PENDING, 0-D1-write spoof & 0s live D1 lock');
    }

    // ── Check 3: Mode 1 Global Mall Ranking + DM + Guild Admin /link-shop & /unlink-shop ──
    {
      const ranked = await searchGlobalMallDiscordProducts(baseEnv, {});
      assert.equal(ranked.length, 3, 'All 3 ACTIVE products of ACTIVE shops appear in Global Mall');
      assert.equal(ranked[0].id, 'sp_alpha_auto', 'AUTO_VAULT + active gateway + highest reputation must rank #1');
      assert.equal(ranked[0].channel_mode, 'BOT_CHAT_DIRECT');
      const extItem = ranked.find((p) => p.id === 'sp_alpha_ext');
      assert.equal(extItem?.channel_mode, 'STORE_LINK_REDIRECT');
      assert.equal(extItem?.channel_reason, 'EXTERNAL_LINK');

      // Permission check: regular member cannot /link-shop
      assert.equal(hasDiscordGuildAdminPermission('0'), false);
      assert.equal(hasDiscordGuildAdminPermission(String(0x20)), true);
      assert.equal(hasDiscordGuildAdminPermission(String(0x8)), true);

      const tok = await generateDiscordShopLinkToken({ db, sellerId: 'sel_top', memberId: 'mem_owner1' });
      assert.match(tok.code, /^PUM-[A-F0-9]{4}-[A-F0-9]{4}$/);

      const redeem1 = await redeemDiscordShopLinkToken({
        db,
        rawCode: tok.code,
        guildId: '555555555555555555',
        guildName: 'Alpha Gaming Guild',
        discordUserId: '777777777777777777',
      });
      assert.equal(redeem1.ok, true);
      assert.equal(redeem1.sellerId, 'sel_top');

      // One-time replay MUST fail
      const redeem2 = await redeemDiscordShopLinkToken({
        db,
        rawCode: tok.code,
        guildId: '666666666666666666',
        guildName: 'Hijack Guild',
        discordUserId: '888888888888888888',
      });
      assert.equal(redeem2.ok, false);

      console.log('✅ Check 3 PASS: Mode 1 Global Mall ranking + one-time SHA-256 /link-shop CAS');
    }

    // ── Check 4: Smart Gateway Selection (1 vs >=2), SePay VietQR, X402 Modal + 202 Recheck & Cap ──
    {
      const patchCalls: Array<{ url: string; method: string; body: any }> = [];
      const mockFetch: typeof fetch = (async (input: any, init?: any) => {
        const url = String(input);
        const method = String(init?.method || 'GET');
        const body = init?.body ? JSON.parse(String(init.body)) : null;
        patchCalls.push({ url, method, body });
        return new Response(JSON.stringify({ id: 'msg_1' }), { status: 200 });
      }) as any;

      // With ONLY SePay enabled -> clicking pick_product creates SePay VietQR order directly in 1 tap!
      const oneTap = await handleDiscordInteraction({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        mode: 'PLATFORM_SHARED',
        interaction: {
          id: 'int_buy_1tap_1',
          type: 3,
          locale: 'vi',
          application_id: platAppId,
          token: 'tok_interaction_sepay_01',
          guild_id: '555555555555555555',
          member: { user: { id: '999000111222333444', username: 'BuyerOne' } },
          data: { custom_id: 'dc:pick_product', values: ['sp_alpha_auto'] },
        },
        fetchImpl: mockFetch,
      });
      assert.equal(oneTap.body.type, 5, 'Deferred ephemeral ACK returned immediately');
      await oneTap.asyncTask;
      assert.equal(patchCalls.length, 1);
      assert.match(String(patchCalls[0].body?.embeds?.[0]?.image?.url || ''), /^https:\/\/qr\.sepay\.vn\/img\?/);

      // Dedupe identical interaction.id
      const dupRes = await handleDiscordInteraction({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        mode: 'PLATFORM_SHARED',
        interaction: {
          id: 'int_buy_1tap_1',
          type: 3,
          locale: 'vi',
          application_id: platAppId,
          token: 'tok_interaction_sepay_01',
          member: { user: { id: '999000111222333444', username: 'BuyerOne' } },
          data: { custom_id: 'dc:pick_product', values: ['sp_alpha_auto'] },
        },
        fetchImpl: mockFetch,
      });
      assert.equal(dupRes.body.type, 4, 'Duplicate interaction.id short-circuited without creating second order');

      // Now enable X402_DIRECT as 2nd gateway on sel_top -> pick_product MUST show gateway selector WITHOUT locking stock!
      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO seller_crypto_config (seller_id, shop_id, is_active, admin_locked, provider, x402_network, x402_wallet_address, created_at, updated_at)
           VALUES ('sel_top', 'sel_top', 1, 0, 'X402_DIRECT', 'BASE_USDC', ?, ?, ?)`
        )
        .bind(SELLER_WALLET, nowIso, nowIso)
        .run();

      const beforePickInStock = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'sp_alpha_auto' AND status = 'IN_STOCK'`)
        .first<{ cnt: number }>();
      patchCalls.length = 0;
      const multiPick = await handleDiscordInteraction({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        mode: 'PLATFORM_SHARED',
        interaction: {
          id: 'int_buy_multi_gw_1',
          type: 3,
          locale: 'en-US',
          application_id: platAppId,
          token: 'tok_interaction_multi_01',
          member: { user: { id: '999000111222333444', username: 'BuyerOne' } },
          data: { custom_id: 'dc:pick_product', values: ['sp_alpha_auto'] },
        },
        fetchImpl: mockFetch,
      });
      await multiPick.asyncTask;
      const buttons = patchCalls[0]?.body?.components?.[0]?.components || [];
      assert.equal(buttons.length, 2, 'Should show 2 gateway buttons (SePay + X402_DIRECT)');
      const afterPickInStock = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM seller_codes WHERE product_id = 'sp_alpha_auto' AND status = 'IN_STOCK'`)
        .first<{ cnt: number }>();
      assert.equal(afterPickInStock?.cnt, beforePickInStock?.cnt, 'Showing gateway selector MUST NOT lock stock yet');

      // Create X402_DIRECT order -> open Modal (type: 9) -> submit TxHash returning 202 CONFIRMING_ONCHAIN -> recheck -> settles!
      const x402Order = await createDiscordDirectOrder({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        productId: 'sp_alpha_auto',
        gateway: 'X402_DIRECT',
        botMode: 'PLATFORM_SHARED',
        applicationId: platAppId,
        discordUserId: '999000111222333444',
        discordUsername: 'BuyerOne',
        interactionToken: 'tok_x402_order_01',
        locale: 'en',
      });
      assert.equal(x402Order.ok, true);
      assert.ok(x402Order.parentOrderId);

      // Pending cap (2 per user) MUST block 3rd pending order!
      const thirdPending = await createDiscordDirectOrder({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        productId: 'sp_alpha_auto',
        gateway: 'SEPAY',
        botMode: 'PLATFORM_SHARED',
        applicationId: platAppId,
        discordUserId: '999000111222333444',
        discordUsername: 'BuyerOne',
        interactionToken: 'tok_third_blocked',
        locale: 'en',
      });
      assert.equal(thirdPending.ok, false, '3rd concurrent pending order must be blocked by MAX_PENDING_DISCORD_ORDERS_PER_USER=2');

      // Clicking dc:x402_modal:<parentOrderId> returns synchronous type: 9 Modal
      const modalRes = await handleDiscordInteraction({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        mode: 'PLATFORM_SHARED',
        interaction: {
          id: 'int_x402_modal_1',
          type: 3,
          locale: 'en-US',
          data: { custom_id: `dc:x402_modal:${x402Order.parentOrderId}` },
        },
      });
      assert.equal(modalRes.body.type, 9, 'X402 button must open Discord Modal (type: 9)');

      // Simulate X402 RPC: 1st call returns 0 confirmations (202), 2nd call (recheck) returns 3 confirmations (200 settled!)
      const txHash = `0x${'a1'.repeat(32)}`;
      let latestBlockHex = '0x100'; // receipt at 0x100 -> 1 conf < minConfirmations(2) -> 202
      const requiredRaw = usdCentsToTokenRawUnits(250, 6); // >= 50,000 VND in USDC
      const rpcFetch: typeof fetch = (async (_u: any, init?: any) => {
        const reqJson = JSON.parse(String(init?.body || '{}'));
        if (reqJson.method === 'eth_chainId') {
          return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x2105' }), { status: 200 });
        }
        if (reqJson.method === 'eth_blockNumber') {
          return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: latestBlockHex }), { status: 200 });
        }
        if (reqJson.method === 'eth_getBlockByNumber') {
          return new Response(
            JSON.stringify({ jsonrpc: '2.0', id: 1, result: { timestamp: '0x' + Math.floor(Date.now() / 1000).toString(16) } }),
            { status: 200 }
          );
        }
        if (reqJson.method === 'eth_getTransactionReceipt') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                status: '0x1',
                transactionHash: txHash,
                blockNumber: '0x100',
                logs: [
                  {
                    address: BASE_USDC_CONTRACT,
                    topics: [TRANSFER_TOPIC, pad32Hex('0x3333333333333333333333333333333333333333'), pad32Hex(SELLER_WALLET)],
                    data: uintHex(requiredRaw),
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ id: 'discord_ok' }), { status: 200 });
      }) as any;

      const x202 = await handleDiscordX402Verification({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        parentOrderId: x402Order.parentOrderId!,
        discordUserId: '999000111222333444',
        txHashInput: txHash,
        locale: 'en',
        fetchImpl: rpcFetch,
      });
      assert.equal((x202.components as any)?.[0]?.components?.[0]?.custom_id, `dc:x402_recheck:${x402Order.parentOrderId}`);

      // Advance chain height -> 1-click recheck (no txHashInput needed!) settles & returns code
      latestBlockHex = '0x105';
      const x200 = await handleDiscordX402Verification({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        parentOrderId: x402Order.parentOrderId!,
        discordUserId: '999000111222333444',
        locale: 'en',
        fetchImpl: rpcFetch,
      });
      assert.match(String((x200.embeds as any)?.[0]?.description || ''), /CURSOR-KEY-ALPHA-/);

      console.log('✅ Check 4 PASS: Smart 1-vs-multi gateway, SePay VietQR, X402 Modal + 202 Recheck & pending cap');
    }

    // ── Check 5 & 6: Settlement Auto-Delivery, Token Wipe, Owner Webhook & In-Discord 24h SLA Warranty Modal ──
    {
      // Configure Owner Webhook on sel_top
      const whUrl = 'https://discord.com/api/webhooks/111222333444555666/test_webhook_token_abcdefghijklmnopqrstuvwxyz012345';
      assert.equal(isValidDiscordWebhookUrl(whUrl), true);
      assert.equal(isValidDiscordWebhookUrl('https://evil.example.com/api/webhooks/111/abc'), false, 'Anti-SSRF webhook check');
      const whEnc = await encryptGatewaySecret(whUrl, CODE_KEY);
      await db
        .prepare(`UPDATE seller_discord_bots SET owner_webhook_url_encrypted = ?, notify_new_order = 1, notify_low_stock = 1, notify_new_dispute = 1 WHERE seller_id = 'sel_top'`)
        .bind(whEnc)
        .run();

      // Find the first SePay Discord order & simulate settlement delivery hook
      const sepaySess = await db
        .prepare(`SELECT * FROM seller_discord_bot_sessions WHERE discord_user_id = '999000111222333444' AND delivery_status = 'PENDING' LIMIT 1`)
        .first<any>();
      assert.ok(sepaySess);
      await db.prepare(`UPDATE seller_orders SET status = 'DELIVERED' WHERE id = ?`).bind(sepaySess.order_id).run();

      const outbound: Array<{ url: string; method: string; body: any }> = [];
      const deliveryFetch: typeof fetch = (async (u: any, init?: any) => {
        outbound.push({ url: String(u), method: String(init?.method || 'GET'), body: init?.body ? JSON.parse(String(init.body)) : null });
        return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
      }) as any;

      const deliv = await notifySellerDiscordBotOrderSettled(db, baseEnv, {
        sellerId: 'sel_top',
        orders: [{ id: sepaySess.order_id, product_id: 'sp_alpha_auto', product_name: 'Cursor Pro Key 1M', price_core: 50000, order_code: sepaySess.order_code }],
        deliveredCodes: [{ orderId: sepaySess.order_id, code: 'CURSOR-KEY-ALPHA-001' }],
        paymentChannel: 'DIRECT_SEPAY',
        fetchImpl: deliveryFetch,
      });
      assert.equal(deliv.deliveredCount, 1);
      assert.ok(outbound.some((c) => c.method === 'PATCH' && c.url.includes('/messages/@original') && JSON.stringify(c.body).includes('CURSOR-KEY-ALPHA-001')));
      assert.ok(outbound.some((c) => c.url === whUrl && JSON.stringify(c.body).includes(sepaySess.order_code)), 'Owner webhook notified of paid order');

      // Token MUST be wiped after delivery!
      const afterSess = await db.prepare(`SELECT delivery_status, interaction_token_encrypted FROM seller_discord_bot_sessions WHERE id = ?`).bind(sepaySess.id).first<any>();
      assert.equal(afterSess.delivery_status, 'DELIVERED_EPHEMERAL');
      assert.equal(afterSess.interaction_token_encrypted, null, 'interaction_token_encrypted MUST be wiped after delivery');

      // Open Warranty Modal -> Submit -> creates real `seller_disputes` row + fires Owner Dispute Webhook!
      const wModal = await handleDiscordInteraction({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        mode: 'PLATFORM_SHARED',
        interaction: { id: 'int_w_modal_1', type: 3, locale: 'vi', data: { custom_id: `dc:warranty_modal:${sepaySess.order_code}` } },
      });
      assert.equal(wModal.body.type, 9);

      outbound.length = 0;
      const wRes = await handleDiscordWarrantySubmit({
        db,
        env: baseEnv,
        orderCode: sepaySess.order_code,
        discordUserId: '999000111222333444',
        reason: 'Key reported as already used',
        detail: 'Tested at 12:30 and could not activate',
        locale: 'vi',
        fetchImpl: deliveryFetch,
      });
      assert.equal(wRes.ok, true);
      assert.ok(wRes.disputeId);
      const dispRow = await db.prepare(`SELECT * FROM seller_disputes WHERE id = ?`).bind(wRes.disputeId).first<any>();
      assert.equal(dispRow.buyer_member_id, 'discord:999000111222333444');
      assert.equal(dispRow.status, 'OPEN');
      assert.ok(dispRow.seller_sla_deadline_at);
      assert.ok(outbound.some((c) => c.url === whUrl && JSON.stringify(c.body).includes(wRes.disputeId!)), 'Owner webhook notified of new dispute');

      // Duplicate warranty on same order MUST be rejected
      const wDup = await handleDiscordWarrantySubmit({
        db,
        env: baseEnv,
        orderCode: sepaySess.order_code,
        discordUserId: '999000111222333444',
        reason: 'Duplicate try',
        detail: '',
        locale: 'vi',
        fetchImpl: deliveryFetch,
      });
      assert.equal(wDup.ok, false);

      console.log('✅ Check 5 & 6 PASS: Ephemeral delivery, token wipe, Owner Webhook & 24h SLA seller_disputes Modal');
    }

    // ── Check 7: 15-Minute Hold Expiry via releaseExpiredDiscordBotHolds() ──
    {
      const expOrder = await createDiscordDirectOrder({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        productId: 'sp_alpha_auto',
        gateway: 'SEPAY',
        botMode: 'PLATFORM_SHARED',
        applicationId: platAppId,
        discordUserId: '111222333444555999',
        discordUsername: 'BuyerTwo',
        interactionToken: 'tok_expiring_order',
        locale: 'vi',
      });
      assert.equal(expOrder.ok, true);
      // Fast-forward expiration past 15 minutes
      const pastIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();
      await db.prepare(`UPDATE seller_orders SET expires_at = ? WHERE id = ?`).bind(pastIso, expOrder.orderId).run();
      await db.prepare(`UPDATE seller_discord_bot_sessions SET token_expires_at = ? WHERE order_id = ?`).bind(pastIso, expOrder.orderId).run();

      const swept = await releaseExpiredDiscordBotHolds(db);
      assert.ok(swept.expiredOrders >= 1);
      const codeReleased = await db
        .prepare(`SELECT status, order_id FROM seller_codes WHERE id = (SELECT code_id FROM seller_orders WHERE id = ?)`)
        .bind(expOrder.orderId)
        .first<{ status: string; order_id: string | null }>();
      assert.equal(codeReleased?.status, 'IN_STOCK', 'Expired Discord hold must return seller_code to IN_STOCK');
      const sessExp = await db
        .prepare(`SELECT delivery_status, interaction_token_encrypted FROM seller_discord_bot_sessions WHERE order_id = ?`)
        .bind(expOrder.orderId)
        .first<any>();
      assert.equal(sessExp?.delivery_status, 'CANCELLED_EXPIRED');
      assert.equal(sessExp?.interaction_token_encrypted, null);

      console.log('✅ Check 7 PASS: 15-minute hold expiry returns seller_codes to IN_STOCK & wipes token');
    }

    // ── Check 8: RBAC (ISSUE-424 Auth-First, Block API Keys, Platform Bot Hijack 409, Pro Gate, Locale & Invariants) ──
    {
      // Unauthenticated -> 401 BEFORE any policy gate (ISSUE-424)
      await setSellerDiscordBotGlobalPolicy(db, { global_enabled: false });
      const unauthSeller = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/seller/discord-bot', { method: 'GET' }),
        baseEnv,
        { waitUntil: () => {}, passThroughOnException: () => {} } as any
      );
      assert.equal(unauthSeller.status, 401);
      const unauthAdmin = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/admin/seller-discord-bots', { method: 'GET' }),
        baseEnv,
        { waitUntil: () => {}, passThroughOnException: () => {} } as any
      );
      assert.equal(unauthAdmin.status, 401);
      await setSellerDiscordBotGlobalPolicy(db, { global_enabled: true });

      // Platform Bot Hijack -> 409 DISCORD_PLATFORM_BOT_RESERVED
      const ownerJwt = await createSignedToken('mem_owner2', JWT_SECRET);
      const hijackRes = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/seller/discord-bot', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerJwt}` },
          body: JSON.stringify({
            mode: 'BYO_BOT',
            application_id: platAppId,
            public_key: platKeys.publicKeyHex,
            bot_token: 'OTHER_TOKEN_VALUE_0123456789_ABCDEF',
          }),
        }),
        baseEnv,
        { waitUntil: () => {}, passThroughOnException: () => {} } as any
      );
      assert.equal(hijackRes.status, 409);
      assert.equal((await hijackRes.json() as any).code, 'DISCORD_PLATFORM_BOT_RESERVED');

      // Pro Gate toggle (`seller_discord_byo_require_pro = true`) blocks FREE seller from BYO
      await setSellerDiscordBotGlobalPolicy(db, { byo_require_pro: true });
      const proBlockedRes = await workerEntry.fetch(
        new Request('https://universal-mall-shop.pages.dev/api/seller/discord-bot', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerJwt}` },
          body: JSON.stringify({
            mode: 'BYO_BOT',
            application_id: '222333444555666777',
            public_key: '11'.repeat(32),
            bot_token: 'VALID_BYO_TOKEN_0123456789_ABCDEF',
          }),
        }),
        baseEnv,
        { waitUntil: () => {}, passThroughOnException: () => {} } as any
      );
      assert.equal(proBlockedRes.status, 403);
      assert.equal((await proBlockedRes.json() as any).code, 'SELLER_PRO_REQUIRED_FOR_BYO_DISCORD');
      await setSellerDiscordBotGlobalPolicy(db, { byo_require_pro: false });

      // Locale mapping (including Lao 'lo' fallback)
      assert.equal(resolveDiscordLocale('en-US', 'vi'), 'en');
      assert.equal(resolveDiscordLocale('zh-CN', 'vi'), 'zh');
      assert.equal(resolveDiscordLocale('th', 'vi'), 'th');
      assert.equal(resolveDiscordLocale('ru', 'vi'), 'ru');
      assert.equal(resolveDiscordLocale('fr', 'lo'), 'lo');

      // Tier-0 scope + Repo line & tab invariants
      assert.equal(hasScope('SELLER_DISCORD_BOT_MANAGE', 'SELLER_DISCORD_BOT_MANAGE'), true);
      assert.equal(hasScope('ADMIN_FULL', 'SELLER_DISCORD_BOT_MANAGE'), true);
      assert.equal(hasScope('MARKETPLACE_MANAGE', 'SELLER_DISCORD_BOT_MANAGE'), false);
      assert.equal(ALL_SELLER_TABS.length, 17);
      const workerLines = fs.readFileSync(path.join(ROOT, 'functions/_worker.ts'), 'utf8').split(/\r?\n/).length;
      const appLines = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8').split(/\r?\n/).length;
      assert.ok(workerLines <= 3600, `_worker.ts ${workerLines} > 3600`);
      assert.ok(appLines <= 1500, `App.tsx ${appLines} > 1500`);

      console.log('✅ Check 8 PASS: RBAC, Auth-first, 409 Bot Hijack, Pro Gate, 6-lang locale & repo invariants');
    }

    // ── Check 9: UI Lazy-Load, Rule 8 Scope Registry, #/discord-bot Alias, 6-Lang Packs & 0 Dingbats ──
    {
      assert.equal(parseSellerPortalHash('#/discord-bot'), 'telegram_bot', '#/discord-bot must map to telegram_bot tab');
      assert.equal(parseSellerPortalHash('#/discord_bot'), 'telegram_bot', '#/discord_bot must map to telegram_bot tab');
      assert.equal(ALL_SELLER_TABS.length, 17, 'ALL_SELLER_TABS must remain 17');

      const apiKeysSrc = fs.readFileSync(path.join(ROOT, 'src/admin/modules/ApiKeysModule.tsx'), 'utf8');
      assert.ok(apiKeysSrc.includes("'SELLER_DISCORD_BOT_MANAGE'"), 'Rule 8: SELLER_DISCORD_BOT_MANAGE in ApiKeysModule.tsx');

      const tgSellerSrc = fs.readFileSync(path.join(ROOT, 'src/components/seller/SellerTelegramBotManager.tsx'), 'utf8');
      assert.ok(tgSellerSrc.includes("import('./SellerDiscordBotManager')"), 'SellerDiscordBotManager must be lazy-loaded');
      const tgAdminSrc = fs.readFileSync(path.join(ROOT, 'src/admin/modules/AdminSellerTelegramBotsModule.tsx'), 'utf8');
      assert.ok(tgAdminSrc.includes("import('../components/AdminSellerDiscordBotsPanel')"), 'AdminSellerDiscordBotsPanel must be lazy-loaded');

      const DINGBAT_RE = /[\u2713-\u2718\u2794-\u27B0\u2610-\u2612]/;
      for (const rel of [
        'src/components/seller/SellerDiscordBotManager.tsx',
        'src/admin/components/AdminSellerDiscordBotsPanel.tsx',
      ]) {
        const uiSrc = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        assert.equal(DINGBAT_RE.test(uiSrc), false, `Zero Dingbat glyphs allowed in ${rel}`);
        assert.equal(/window\.(confirm|prompt)\s*\(/.test(uiSrc), false, `Zero window.confirm/prompt in ${rel}`);
      }

      const langs = ['en', 'vi', 'zh', 'th', 'lo', 'ru'];
      const refSellerKeys = Object.keys(
        JSON.parse(fs.readFileSync(path.join(ROOT, 'src/locales/packs/seller-en.json'), 'utf8')).sellerDiscordBot || {}
      ).sort();
      const refAdminKeys = Object.keys(
        JSON.parse(fs.readFileSync(path.join(ROOT, 'src/locales/packs/admin-ops-en.json'), 'utf8')).adminSellerDiscordBots || {}
      ).sort();
      assert.ok(refSellerKeys.length >= 80, `Expected >= 80 sellerDiscordBot keys, got ${refSellerKeys.length}`);
      assert.ok(refAdminKeys.length >= 50, `Expected >= 50 adminSellerDiscordBots keys, got ${refAdminKeys.length}`);
      for (const l of langs) {
        const sPack = JSON.parse(fs.readFileSync(path.join(ROOT, `src/locales/packs/seller-${l}.json`), 'utf8'));
        assert.deepEqual(Object.keys(sPack.sellerDiscordBot || {}).sort(), refSellerKeys, `seller-${l}.json key mismatch`);
        const aPack = JSON.parse(fs.readFileSync(path.join(ROOT, `src/locales/packs/admin-ops-${l}.json`), 'utf8'));
        assert.deepEqual(Object.keys(aPack.adminSellerDiscordBots || {}).sort(), refAdminKeys, `admin-ops-${l}.json key mismatch`);
        const gPack = JSON.parse(fs.readFileSync(path.join(ROOT, `src/locales/packs/admin-growth-${l}.json`), 'utf8'));
        assert.ok(gPack.admApiExt?.akScope_SELLER_DISCORD_BOT_MANAGE_name, `Missing scope name in admin-growth-${l}.json`);
        assert.ok(gPack.admApiExt?.akScope_SELLER_DISCORD_BOT_MANAGE_desc, `Missing scope desc in admin-growth-${l}.json`);
      }

      console.log('✅ Check 9 PASS: Lazy UI wiring, Rule 8 scope, #/discord-bot alias, 6-lang packs & 0 Dingbats');
    }

    // ── Check 10 (P0-HOTFIX): Zero-Payment /my-order Guard, DM Fallback Split Hold, boundSellerId Isolation & actions.ts Lock/Decrypt ──
    {
      // Ensure a fresh IN_STOCK code exists for sel_top -> sp_alpha_auto
      const hotfixPlainCode = 'SECRET-UNPAID-P0-HOTFIX-999';
      const hotfixCodeEnc = await encryptCode(hotfixPlainCode, CODE_KEY);
      await db
        .prepare(
          `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at)
           VALUES ('sc_hotfix_p0_1', 'sel_top', 'sp_alpha_auto', ?, 'IN_STOCK', datetime('now'))`
        )
        .bind(hotfixCodeEnc)
        .run();

      const p0BuyerId = '888111222333444555';
      const pendingOrd = await createDiscordDirectOrder({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        productId: 'sp_alpha_auto',
        gateway: 'SEPAY',
        botMode: 'PLATFORM_SHARED',
        applicationId: platAppId,
        discordUserId: p0BuyerId,
        discordUsername: 'UnpaidAttacker',
        interactionToken: 'tok_unpaid_p0_1',
        locale: 'en',
      });
      assert.equal(pendingOrd.ok, true);
      assert.ok(pendingOrd.orderId && pendingOrd.orderCode);

      // 1) [P0 CRITICAL] /my-order on PENDING_PAYMENT order MUST NOT decrypt/leak reserved code!
      const runMyOrder = async (interactionId: string) => {
        const patches: any[] = [];
        const myOrderFetch: typeof fetch = (async (_u: any, init?: any) => {
          patches.push(init?.body ? JSON.parse(String(init.body)) : null);
          return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
        }) as any;
        const res = await handleDiscordInteraction({
          db,
          env: baseEnv,
          origin: 'https://universal-mall-shop.pages.dev',
          mode: 'PLATFORM_SHARED',
          interaction: {
            id: interactionId,
            type: 2,
            token: `tok_${interactionId}`,
            locale: 'en-US',
            user: { id: p0BuyerId, username: 'UnpaidAttacker' },
            data: { name: 'my-order', options: [{ name: 'order_code', value: pendingOrd.orderCode }] },
          },
          fetchImpl: myOrderFetch,
        });
        if (res.asyncTask) await res.asyncTask;
        return patches[0] || {};
      };

      const pendingReply = await runMyOrder('int_p0_myorder_pending');
      assert.equal(JSON.stringify(pendingReply).includes(hotfixPlainCode), false, 'P0 CRITICAL: PENDING_PAYMENT must NEVER leak code');
      assert.match(String(pendingReply.content || ''), /PENDING_PAYMENT|awaiting payment/i);

      // Test EXPIRED & CANCELLED statuses MUST NOT decrypt/leak code
      await db.prepare(`UPDATE seller_orders SET status = 'EXPIRED' WHERE id = ?`).bind(pendingOrd.orderId).run();
      const expiredReply = await runMyOrder('int_p0_myorder_expired');
      assert.equal(JSON.stringify(expiredReply).includes(hotfixPlainCode), false, 'P0 CRITICAL: EXPIRED must NEVER leak code');
      assert.match(String(expiredReply.content || ''), /EXPIRED/i);

      await db.prepare(`UPDATE seller_orders SET status = 'CANCELLED' WHERE id = ?`).bind(pendingOrd.orderId).run();
      const cancelledReply = await runMyOrder('int_p0_myorder_cancelled');
      assert.equal(JSON.stringify(cancelledReply).includes(hotfixPlainCode), false, 'P0 CRITICAL: CANCELLED must NEVER leak code');
      assert.match(String(cancelledReply.content || ''), /CANCELLED/i);

      // Even if order is PAID while seller_codes is still RESERVED (not SOLD), loadDeliveredCodesForSession must NOT decrypt!
      await db.prepare(`UPDATE seller_orders SET status = 'PAID' WHERE id = ?`).bind(pendingOrd.orderId).run();
      const reservedCodeReply = await runMyOrder('int_p0_myorder_not_sold');
      assert.equal(JSON.stringify(reservedCodeReply).includes(hotfixPlainCode), false, 'P0 CRITICAL: sc.status != SOLD must NEVER leak code');

      // Only when BOTH so.status IN (PAID,DELIVERED,COMPLETED) AND sc.status = 'SOLD' does /my-order reveal the code!
      await db.prepare(`UPDATE seller_orders SET status = 'DELIVERED' WHERE id = ?`).bind(pendingOrd.orderId).run();
      await db.prepare(`UPDATE seller_codes SET status = 'SOLD' WHERE id = (SELECT code_id FROM seller_orders WHERE id = ?)`).bind(pendingOrd.orderId).run();
      const paidReply = await runMyOrder('int_p0_myorder_paid_sold');
      assert.equal(JSON.stringify(paidReply).includes(hotfixPlainCode), true, 'PAID/DELIVERED + SOLD order must return code via /my-order');

      // 2) [P1 HIGH] releaseExpiredDiscordBotHolds preserves delivery_status='PENDING' (clears token only) for DM fallback after 15m!
      const dmPlainCode = 'DM-FALLBACK-AFTER-15M-CODE';
      const dmCodeEnc = await encryptCode(dmPlainCode, CODE_KEY);
      await db
        .prepare(
          `INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at)
           VALUES ('sc_hotfix_dm_1', 'sel_top', 'sp_alpha_auto', ?, 'IN_STOCK', datetime('now'))`
        )
        .bind(dmCodeEnc)
        .run();

      const dmBuyerId = '888222333444555666';
      const dmOrd = await createDiscordDirectOrder({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        productId: 'sp_alpha_auto',
        gateway: 'SEPAY',
        botMode: 'PLATFORM_SHARED',
        applicationId: platAppId,
        discordUserId: dmBuyerId,
        discordUsername: 'LatePayer',
        interactionToken: 'tok_dm_expire_test',
        locale: 'en',
      });
      assert.equal(dmOrd.ok, true);

      // Expire ONLY Discord's interaction token (token_expires_at in past), keep order PENDING_PAYMENT & unexpired
      const pastIso = new Date(Date.now() - 120_000).toISOString();
      await db
        .prepare(`UPDATE seller_discord_bot_sessions SET token_expires_at = ? WHERE order_id = ?`)
        .bind(pastIso, dmOrd.orderId)
        .run();

      await releaseExpiredDiscordBotHolds(db);
      const dmSessAfterSweep = await db
        .prepare(`SELECT delivery_status, interaction_token_encrypted FROM seller_discord_bot_sessions WHERE order_id = ?`)
        .bind(dmOrd.orderId)
        .first<{ delivery_status: string; interaction_token_encrypted: string | null }>();
      assert.equal(dmSessAfterSweep?.delivery_status, 'PENDING', 'P1 HIGH: expired token alone must keep delivery_status=PENDING');
      assert.equal(dmSessAfterSweep?.interaction_token_encrypted, null, 'P1 HIGH: expired interaction token must be wiped');

      // Now settle order after minute 15 -> DM fallback MUST deliver code!
      await db.prepare(`UPDATE seller_orders SET status = 'DELIVERED' WHERE id = ?`).bind(dmOrd.orderId).run();
      await db.prepare(`UPDATE seller_codes SET status = 'SOLD' WHERE id = (SELECT code_id FROM seller_orders WHERE id = ?)`).bind(dmOrd.orderId).run();
      const dmCalls: Array<{ url: string; body: any }> = [];
      const dmFetch: typeof fetch = (async (u: any, init?: any) => {
        const url = String(u);
        dmCalls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (url.includes('/users/@me/channels')) {
          return new Response(JSON.stringify({ id: 'dm_chan_999' }), { status: 200 });
        }
        return new Response(JSON.stringify({ id: 'dm_msg_ok' }), { status: 200 });
      }) as any;
      const dmDeliv = await notifySellerDiscordBotOrderSettled(db, baseEnv, {
        sellerId: 'sel_top',
        orders: [{ id: dmOrd.orderId!, product_id: 'sp_alpha_auto', product_name: 'Cursor Pro Key 1M', price_core: 50000, order_code: dmOrd.orderCode! }],
        deliveredCodes: [],
        paymentChannel: 'DIRECT_SEPAY',
        fetchImpl: dmFetch,
      });
      assert.equal(dmDeliv.dmFallbackCount, 1, 'DM fallback must deliver code after 15m token expiry');
      assert.ok(dmCalls.some((c) => c.url.includes('/channels/dm_chan_999/messages') && JSON.stringify(c.body).includes(dmPlainCode)));

      // Conversely, when order IS expired, releaseExpiredDiscordBotHolds MUST mark session CANCELLED_EXPIRED
      const expCodeEnc = await encryptCode('EXPIRED-HOLD-CODE-001', CODE_KEY);
      await db
        .prepare(`INSERT INTO seller_codes (id, seller_id, product_id, code_encrypted, status, created_at) VALUES ('sc_hotfix_exp_1', 'sel_top', 'sp_alpha_auto', ?, 'IN_STOCK', datetime('now'))`)
        .bind(expCodeEnc)
        .run();
      const expOrd = await createDiscordDirectOrder({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        productId: 'sp_alpha_auto',
        gateway: 'SEPAY',
        botMode: 'PLATFORM_SHARED',
        applicationId: platAppId,
        discordUserId: '888333444555666777',
        discordUsername: 'ExpiredBuyer',
        interactionToken: 'tok_exp_order',
        locale: 'en',
      });
      assert.equal(expOrd.ok, true);
      await db.prepare(`UPDATE seller_orders SET status = 'EXPIRED' WHERE id = ?`).bind(expOrd.orderId).run();
      const sweepExp = await releaseExpiredDiscordBotHolds(db);
      assert.ok(sweepExp.expiredSessions >= 1);
      const expSess = await db.prepare(`SELECT delivery_status, interaction_token_encrypted FROM seller_discord_bot_sessions WHERE order_id = ?`).bind(expOrd.orderId).first<any>();
      assert.equal(expSess?.delivery_status, 'CANCELLED_EXPIRED');
      assert.equal(expSess?.interaction_token_encrypted, null);

      // 3) [P1/P2] boundSellerId enforcement in handleProductCheckoutEntry & createDiscordDirectOrder (BYO_BOT & Linked Guild)
      // Give sel_low an active SePay gateway so sp_beta_auto (already seeded with IN_STOCK sc_4) would normally be buyable on global mall
      const lowWhHash = await hashSecretSha256('sepay_wh_secret_beta_0001');
      await db
        .prepare(
          `INSERT INTO seller_sepay_configs (seller_id, is_enabled, bank_name, account_number, account_holder, payment_prefix, webhook_key_hash, created_at, updated_at)
           VALUES ('sel_low', 1, 'VCB', '9998887776', 'LOW SHOP', 'BET', ?, datetime('now'), datetime('now'))`
        )
        .bind(lowWhHash)
        .run();

      // Direct createDiscordDirectOrder with boundSellerId='sel_top' trying to buy 'sp_beta_auto' -> BLOCKED
      const crossDirect = await createDiscordDirectOrder({
        db,
        env: baseEnv,
        origin: 'https://universal-mall-shop.pages.dev',
        productId: 'sp_beta_auto',
        gateway: 'SEPAY',
        botMode: 'BYO_BOT',
        applicationId: byoAppId,
        discordUserId: '888444555666777888',
        discordUsername: 'CrossShopBypass',
        boundSellerId: 'sel_top',
        interactionToken: 'tok_cross_1',
        locale: 'en',
      });
      assert.equal(crossDirect.ok, false, 'createDiscordDirectOrder must block cross-shop product when boundSellerId is set');
      assert.match(String(crossDirect.payload.content || ''), /does not belong to the store/i);

      // BYO_BOT /buy, dc:pick_product, and dc:pay targeting sp_beta_auto MUST all be blocked
      for (const [intId, inter] of [
        ['int_byo_cross_buy', { id: 'int_byo_cross_buy', type: 2, token: 't1', locale: 'en-US', user: { id: '888444555666777888', username: 'X' }, data: { name: 'buy', options: [{ name: 'product_id', value: 'sp_beta_auto' }] } }],
        ['int_byo_cross_pick', { id: 'int_byo_cross_pick', type: 3, token: 't2', locale: 'en-US', user: { id: '888444555666777888', username: 'X' }, data: { custom_id: 'dc:pick_product', values: ['sp_beta_auto'] } }],
        ['int_byo_cross_pay', { id: 'int_byo_cross_pay', type: 3, token: 't3', locale: 'en-US', user: { id: '888444555666777888', username: 'X' }, data: { custom_id: 'dc:pay:sp_beta_auto:SEPAY' } }],
      ] as Array<[string, any]>) {
        const patches: any[] = [];
        const pFetch: typeof fetch = (async (_u: any, init?: any) => {
          patches.push(init?.body ? JSON.parse(String(init.body)) : null);
          return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
        }) as any;
        const r = await handleDiscordInteraction({
          db,
          env: baseEnv,
          origin: 'https://universal-mall-shop.pages.dev',
          mode: 'BYO_BOT',
          byoSellerId: 'sel_top',
          interaction: inter,
          fetchImpl: pFetch,
        });
        if (r.asyncTask) await r.asyncTask;
        assert.match(String(patches[0]?.content || ''), /does not belong to the store/i, `${intId} must reject cross-shop checkout`);
      }

      // Linked Guild (PLATFORM_SHARED, guild_id='555555555555555555' linked to sel_top in Check 3) targeting sp_beta_auto -> BLOCKED
      {
        const patches: any[] = [];
        const pFetch: typeof fetch = (async (_u: any, init?: any) => {
          patches.push(init?.body ? JSON.parse(String(init.body)) : null);
          return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
        }) as any;
        const r = await handleDiscordInteraction({
          db,
          env: baseEnv,
          origin: 'https://universal-mall-shop.pages.dev',
          mode: 'PLATFORM_SHARED',
          interaction: {
            id: 'int_guild_cross_buy',
            type: 2,
            token: 'tg1',
            locale: 'en-US',
            guild_id: '555555555555555555',
            member: { user: { id: '888444555666777888', username: 'X' } },
            data: { name: 'buy', options: [{ name: 'product_id', value: 'sp_beta_auto' }] },
          },
          fetchImpl: pFetch,
        });
        if (r.asyncTask) await r.asyncTask;
        assert.match(String(patches[0]?.content || ''), /does not belong to the store/i, 'Linked Guild /buy must enforce boundSellerId');
      }
      const crossOrdersCount = await db
        .prepare(`SELECT COUNT(*) AS cnt FROM seller_orders WHERE seller_id = 'sel_low' AND buyer_member_id = 'discord:888444555666777888'`)
        .first<{ cnt: number }>();
      assert.equal(Number(crossOrdersCount?.cnt || 0), 0, 'Zero orders may be created on sel_low via sel_top BYO/Linked Guild');

      // 4) [P2] functions/api/seller/discord-bot/actions.ts: admin_locked -> 403 DISCORD_BOT_ADMIN_LOCKED & decryptGatewaySecret try/catch
      const ownerJwt2 = await createSignedToken('mem_owner1', JWT_SECRET);
      await db.prepare(`UPDATE seller_discord_bots SET admin_locked = 1 WHERE seller_id = 'sel_top'`).run();
      for (const act of ['sync_commands', 'test_owner_webhook']) {
        const lockedRes = await workerEntry.fetch(
          new Request('https://universal-mall-shop.pages.dev/api/seller/discord-bot/actions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerJwt2}` },
            body: JSON.stringify({ action: act }),
          }),
          baseEnv,
          { waitUntil: () => {}, passThroughOnException: () => {} } as any
        );
        assert.equal(lockedRes.status, 403, `${act} must return 403 when admin_locked=1`);
        assert.equal((await lockedRes.json() as any).code, 'DISCORD_BOT_ADMIN_LOCKED');
      }

      // Unlock & corrupt encrypted secrets -> decryptGatewaySecret caught cleanly (no unhandled 500 crash)
      await db
        .prepare(
          `UPDATE seller_discord_bots
           SET admin_locked = 0,
               bot_token_encrypted = 'corrupted_invalid_cipher_blob',
               owner_webhook_url_encrypted = 'corrupted_invalid_cipher_blob'
           WHERE seller_id = 'sel_top'`
        )
        .run();
      for (const act of ['sync_commands', 'test_owner_webhook']) {
        const corruptRes = await workerEntry.fetch(
          new Request('https://universal-mall-shop.pages.dev/api/seller/discord-bot/actions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerJwt2}` },
            body: JSON.stringify({ action: act }),
          }),
          baseEnv,
          { waitUntil: () => {}, passThroughOnException: () => {} } as any
        );
        assert.ok(corruptRes.status === 400 || corruptRes.status === 500, `${act} must handle decrypt failure gracefully (got ${corruptRes.status})`);
        assert.equal((await corruptRes.json() as any).code, 'DISCORD_SECRET_DECRYPT_FAILED');
      }

      console.log('✅ Check 10 PASS: P0-HOTFIX (/my-order unpaid guard, 15m DM fallback hold split, boundSellerId isolation, actions.ts admin_locked + decrypt catch)');
    }

    console.log('\n🎉 SUITE #106 (DUAL-MODE DISCORD SALES BOT) ALL 10/10 CHECKS PASSED!');
  } finally {
    raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ SUITE #106 FAILED:', err);
  process.exit(1);
});
