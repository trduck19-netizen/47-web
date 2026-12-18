/**
 * Suite #89 — Phase 3 (`Template 5`): X402_DIRECT P2P Crypto, WebMCP, Passkeys WebAuthn,
 * min_seller_trust_score & agent_consumables
 * Uses createProdSchemaD1Harness() verified 100% against schema/d1_prod_schema.sql.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  ALLOWED_X402_RPC_HOSTS,
  assertOfficialX402RpcUrl,
  buildX402PaymentChallenge,
  createCryptoPaymentSession,
  evaluateSellerCryptoEligibility,
  normalizeCryptoProvider,
  usdCentsToTokenRawUnits,
  verifyAndSettleX402DirectPayment,
} from '../../functions/services/seller_crypto_service';
import { onRequestPut as cryptoPutHandler } from '../../functions/api/seller/crypto/index';
import { onRequestPost as x402VerifyHandler } from '../../functions/api/seller-orders/multi/[id]/x402-verify';
import { handleBuyerMcpRequest } from '../../functions/routes/mcp_buyer_routes';
import { handlePasskeyRoutes } from '../../functions/routes/passkey_routes';
import { base64UrlEncode } from '../../functions/services/webauthn_service';
import { createSignedToken } from '../../functions/services/auth_service';
import { generateUserAiApiKey } from '../../functions/services/user_ai_api_service';
import { encryptCode } from '../../functions/services/marketplace_service';
import { getSellerIndustryById, SELLER_INDUSTRY_OPTIONS } from '../../src/config/sellerIndustries';

const JWT_SECRET = 'test_ch3_jwt_secret_1234567890_abcdef';
const CODE_KEY = 'test_ch3_code_key_1234567890_abcdef';
const SELLER_WALLET = '0x111122223333444455556666777788889999aaaa';
const BASE_USDC_CONTRACT = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ ${name}`);
  } catch (err: any) {
    console.error(`  ❌ ${name}:`, err?.message || err);
    throw err;
  }
}

function padAddressTopic(addr: string): string {
  return '0x' + addr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
}

function toHexUnits(units: bigint): string {
  return '0x' + units.toString(16).padStart(64, '0');
}

async function main() {
  console.log('🧪 [Suite #89] Phase 3 — X402_DIRECT, WebMCP, Passkeys, min_seller_trust_score & agent_consumables');
  const harness = createProdSchemaD1Harness();
  const { db } = harness;
  const nowIso = new Date().toISOString();
  const expIso = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  try {
    // Seed members, sellers, products, codes
    const sellerToken = await createSignedToken('mem_ch3_seller', JWT_SECRET);
    const buyerToken = await createSignedToken('mem_ch3_buyer', JWT_SECRET);
    const adminToken = await createSignedToken('mem_ch3_admin', JWT_SECRET);

    await db.batch([
      db.prepare(`INSERT INTO members (id, username, email, full_name, display_name, password_hash, role, status, session_token, trust_score, balance, created_at, updated_at)
                  VALUES ('mem_ch3_seller', 'ch3seller', 'ch3seller@example.com', 'Ch3 Seller', 'Ch3 Seller', 'pbkdf2_sha256$100000$s$h', 'MEMBER', 'ACTIVE', ?, 90, 0, ?, ?)`).bind(sellerToken, nowIso, nowIso),
      db.prepare(`INSERT INTO members (id, username, email, full_name, display_name, password_hash, role, status, session_token, trust_score, balance, created_at, updated_at)
                  VALUES ('mem_ch3_seller_low', 'ch3sellerlow', 'ch3sellerlow@example.com', 'Ch3 Low Seller', 'Ch3 Low Seller', 'pbkdf2_sha256$100000$s$h', 'MEMBER', 'ACTIVE', 'tok_low', 70, 0, ?, ?)`).bind(nowIso, nowIso),
      db.prepare(`INSERT INTO members (id, username, email, full_name, display_name, password_hash, role, status, session_token, trust_score, balance, created_at, updated_at)
                  VALUES ('mem_ch3_buyer', 'ch3buyer', 'ch3buyer@example.com', 'Ch3 Buyer', 'Ch3 Buyer', 'pbkdf2_sha256$100000$s$h', 'MEMBER', 'ACTIVE', ?, 85, 0, ?, ?)`).bind(buyerToken, nowIso, nowIso),
      db.prepare(`INSERT INTO members (id, username, email, full_name, display_name, password_hash, role, status, session_token, trust_score, balance, created_at, updated_at)
                  VALUES ('mem_ch3_admin', 'ch3admin', 'ch3admin@example.com', 'Ch3 Admin', 'Ch3 Admin', 'pbkdf2_sha256$100000$s$h', 'SUPER_ADMIN', 'ACTIVE', ?, 100, 0, ?, ?)`).bind(adminToken, nowIso, nowIso),
      db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, mcp_eligible, is_vacation, created_at, updated_at)
                  VALUES ('sel_ch3_high', 'mem_ch3_seller', 'High Trust Shop', 'high-trust-shop', 'ACTIVE', 92, 1, 0, ?, ?)`).bind(nowIso, nowIso),
      db.prepare(`INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, mcp_eligible, is_vacation, created_at, updated_at)
                  VALUES ('sel_ch3_low', 'mem_ch3_seller_low', 'Low Trust Shop', 'low-trust-shop', 'ACTIVE', 72, 1, 0, ?, ?)`).bind(nowIso, nowIso),
      db.prepare(`INSERT INTO seller_products (id, seller_id, name, game_slug, cover_url, product_type, industry_id, category_name, fulfillment_mode, price_core, stock_quantity, status, is_paused, created_at, updated_at)
                  VALUES ('prod_ch3_high', 'sel_ch3_high', 'Agent API Credit 1M', 'universal-digital', '/logo.webp', 'digital', 'agent_consumables', 'AI Agent Consumables', 'AUTO_VAULT', 100000, 5, 'APPROVED', 0, ?, ?)`).bind(nowIso, nowIso),
      db.prepare(`INSERT INTO seller_products (id, seller_id, name, game_slug, cover_url, product_type, industry_id, category_name, fulfillment_mode, price_core, stock_quantity, status, is_paused, created_at, updated_at)
                  VALUES ('prod_ch3_low', 'sel_ch3_low', 'Low Trust Agent Credit', 'universal-digital', '/logo.webp', 'digital', 'agent_consumables', 'AI Agent Consumables', 'AUTO_VAULT', 50000, 5, 'APPROVED', 0, ?, ?)`).bind(nowIso, nowIso),
    ]);

    const enc1 = await encryptCode('X402-VAULT-CODE-001', CODE_KEY);
    const enc2 = await encryptCode('X402-VAULT-CODE-002', CODE_KEY);
    await db.batch([
      db.prepare(`INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, code_hash, status, created_at)
                  VALUES ('sc_ch3_1', 'prod_ch3_high', 'sel_ch3_high', ?, 'hash_ch3_1', 'IN_STOCK', ?)`).bind(enc1, nowIso),
      db.prepare(`INSERT INTO seller_codes (id, product_id, seller_id, code_encrypted, code_hash, status, created_at)
                  VALUES ('sc_ch3_2', 'prod_ch3_high', 'sel_ch3_high', ?, 'hash_ch3_2', 'IN_STOCK', ?)`).bind(enc2, nowIso),
    ]);

    await test('1. CryptoGatewayProvider supports X402_DIRECT, clears old provider secrets on switch (ISSUE-426), and validates wallet/network', async () => {
      assert.equal(normalizeCryptoProvider('X402_DIRECT'), 'X402_DIRECT');

      // Seed existing NOWPAYMENTS secrets first
      await db.prepare(`
        INSERT INTO seller_crypto_config (
          seller_id, shop_id, provider, api_key_encrypted, api_key_prefix, ipn_secret_encrypted, ipn_secret_prefix,
          is_active, created_at, updated_at
        ) VALUES ('sel_ch3_high', 'sel_ch3_high', 'NOWPAYMENTS', 'enc_old_key', 'old***', 'enc_old_ipn', 'ipn***', 1, ?, ?)
      `).bind(nowIso, nowIso).run();

      const putReq = new Request('https://universal-mall-shop.pages.dev/api/seller/crypto', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sellerToken}`,
          'X-Seller-Id': 'sel_ch3_high',
        },
        body: JSON.stringify({
          provider: 'X402_DIRECT',
          x402_wallet_address: SELLER_WALLET,
          x402_network: 'BASE_USDC',
          is_active: true,
        }),
      });
      const res = await cryptoPutHandler({
        request: putReq,
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(res.status, 200);
      const data: any = await res.json();
      assert.equal(data.success, true);
      assert.equal(data.config.provider, 'X402_DIRECT');
      assert.equal(data.config.x402_wallet_address, SELLER_WALLET);
      assert.equal(data.config.x402_network, 'BASE_USDC');
      assert.equal(data.config.has_api_key, false, 'Old NOWPAYMENTS api_key must be cleared when switching to X402_DIRECT');
      assert.equal(data.config.has_ipn_secret, false, 'Old NOWPAYMENTS ipn_secret must be cleared when switching to X402_DIRECT');
      assert.equal(data.eligibility.eligible, true);
    });

    await test('2. ALLOWED_X402_RPC_HOSTS SSRF allowlist rejects localhost, private IP, and untrusted hosts', () => {
      assert.ok(ALLOWED_X402_RPC_HOSTS.has('mainnet.base.org'));
      assert.equal(assertOfficialX402RpcUrl('https://mainnet.base.org').hostname, 'mainnet.base.org');
      assert.throws(() => assertOfficialX402RpcUrl('http://mainnet.base.org'));
      assert.throws(() => assertOfficialX402RpcUrl('https://127.0.0.1/rpc'));
      assert.throws(() => assertOfficialX402RpcUrl('https://evil-rpc.example.com'));
    });

    await test('3. X402_DIRECT returns HTTP 402 challenge pointing to gateway_payee_seller_id, 202 CONFIRMING_ONCHAIN, finality settlement, and 409 replay protection', async () => {
      // Seed pending parent & child order (100,000 VND -> ~$3.95+ with FX spread) with reserved AUTO_VAULT code (matching multi.ts)
      await db.batch([
        db.prepare(`UPDATE seller_codes SET status = 'RESERVED', order_id = 'sord_ch3_1' WHERE id = 'sc_ch3_1'`),
        db.prepare(`INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at)
                    VALUES ('pord_ch3_1', 'PORDCH301', 'mem_ch3_buyer', 'ch3buyer@example.com', 100000, 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'PENDING_PAYMENT', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email, seller_id, gateway_payee_seller_id, product_id, code_id, product_name, game_slug, price_core, status, payment_method, payment_channel, product_type, expires_at, created_at, updated_at)
                    VALUES ('sord_ch3_1', 'SORDCH301', 'pord_ch3_1', 'mem_ch3_buyer', 'Ch3 Buyer', 'ch3buyer@example.com', 'sel_ch3_high', 'sel_ch3_high', 'prod_ch3_high', 'sc_ch3_1', 'Agent API Credit 1M', 'universal-digital', 100000, 'PENDING_PAYMENT', 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'digital', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
      ]);

      // 3a. Auth FIRST (ISSUE-424)
      const unauthRes = await x402VerifyHandler({
        params: { id: 'pord_ch3_1' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_ch3_1/x402-verify', { method: 'POST', body: '{}' }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(unauthRes.status, 401);

      // 3b. Missing tx_hash -> HTTP 402 Payment Required challenge pointing to seller wallet
      const challengeRes = await x402VerifyHandler({
        params: { id: 'pord_ch3_1' },
        request: new Request('https://universal-mall-shop.pages.dev/api/seller-orders/multi/pord_ch3_1/x402-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({}),
        }),
        env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY },
      } as any);
      assert.equal(challengeRes.status, 402);
      assert.equal(challengeRes.headers.get('X-Payment-Required'), 'x402');
      const chBody: any = await challengeRes.json();
      assert.equal(chBody.x402.pay_to, SELLER_WALLET);
      assert.equal(chBody.x402.gateway_payee_seller_id, 'sel_ch3_high');
      assert.equal(chBody.x402.network, 'BASE_USDC');

      const cfgRow = await db.prepare('SELECT * FROM seller_crypto_config WHERE seller_id = ?').bind('sel_ch3_high').first<any>();
      const pendingOrders = (await db.prepare('SELECT * FROM seller_orders WHERE parent_order_id = ?').bind('pord_ch3_1').all<any>()).results || [];
      const txHash = '0x' + 'ab'.repeat(32);
      const expectedUnits = usdCentsToTokenRawUnits(chBody.x402.amount_usd_cents, 6);

      // 3c. Insufficient confirmations -> 202 CONFIRMING_ONCHAIN + Retry-After: 3
      const blockTsHex = `0x${Math.floor(Date.now() / 1000).toString(16)}`;
      const mockRpcConfirming: typeof fetch = async (_url, init) => {
        const rpcBody = JSON.parse(String(init?.body || '{}'));
        if (rpcBody.method === 'eth_chainId') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2105' });
        }
        if (rpcBody.method === 'eth_blockNumber') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: '0x100' });
        }
        if (rpcBody.method === 'eth_getBlockByNumber') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: { number: '0x100', timestamp: blockTsHex } });
        }
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            status: '0x1',
            blockNumber: '0x100', // only 1 confirmation, needs 2
            logs: [{ address: BASE_USDC_CONTRACT, topics: [TRANSFER_TOPIC, padAddressTopic('0x9999999999999999999999999999999999999999'), padAddressTopic(SELLER_WALLET)], data: toHexUnits(expectedUnits) }],
          },
        });
      };

      const confirmingRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_ch3_1',
        pendingOrders,
        txHash,
        fetchImpl: mockRpcConfirming,
      });
      assert.equal(confirmingRes.httpStatus, 202);
      assert.equal(confirmingRes.status, 'CONFIRMING_ONCHAIN');
      assert.equal(confirmingRes.retryAfter, 3);

      // 3d. Finality (3 confirmations) -> 200 COMPLETED & vault code delivered atomically
      const mockRpcFinal: typeof fetch = async (_url, init) => {
        const rpcBody = JSON.parse(String(init?.body || '{}'));
        if (rpcBody.method === 'eth_chainId') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: '0x2105' });
        }
        if (rpcBody.method === 'eth_blockNumber') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: '0x102' });
        }
        if (rpcBody.method === 'eth_getBlockByNumber') {
          return Response.json({ jsonrpc: '2.0', id: 1, result: { number: '0x100', timestamp: blockTsHex } });
        }
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: {
            status: '0x1',
            blockNumber: '0x100', // 3 confirmations >= 2
            logs: [{ address: BASE_USDC_CONTRACT, topics: [TRANSFER_TOPIC, padAddressTopic('0x9999999999999999999999999999999999999999'), padAddressTopic(SELLER_WALLET)], data: toHexUnits(expectedUnits) }],
          },
        });
      };

      const settledRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_ch3_1',
        pendingOrders,
        txHash,
        fetchImpl: mockRpcFinal,
      });
      assert.equal(settledRes.httpStatus, 200);
      assert.equal(settledRes.status, 'COMPLETED');
      const ordAfter = await db.prepare('SELECT status, delivered_code FROM seller_orders WHERE id = ?').bind('sord_ch3_1').first<any>();
      assert.equal(ordAfter.status, 'PAID');
      assert.ok(String(ordAfter.delivered_code || '').includes('X402-VAULT-CODE-001'));

      // 3e. Replay attack on a DIFFERENT pending order using the SAME tx_hash -> MUST be blocked 409 X402_TX_REPLAY_DETECTED
      await db.batch([
        db.prepare(`INSERT INTO seller_parent_orders (id, parent_order_code, buyer_member_id, buyer_email, total_amount, payment_method, payment_channel, status, expires_at, created_at, updated_at)
                    VALUES ('pord_ch3_2', 'PORDCH302', 'mem_ch3_buyer', 'ch3buyer@example.com', 100000, 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'PENDING_PAYMENT', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
        db.prepare(`INSERT INTO seller_orders (id, order_code, parent_order_id, buyer_member_id, buyer_name, buyer_email, seller_id, gateway_payee_seller_id, product_id, product_name, game_slug, price_core, status, payment_method, payment_channel, product_type, expires_at, created_at, updated_at)
                    VALUES ('sord_ch3_2', 'SORDCH302', 'pord_ch3_2', 'mem_ch3_buyer', 'Ch3 Buyer', 'ch3buyer@example.com', 'sel_ch3_high', 'sel_ch3_high', 'prod_ch3_high', 'Agent API Credit 1M', 'universal-digital', 100000, 'PENDING_PAYMENT', 'CRYPTO_DIRECT', 'DIRECT_CRYPTO', 'digital', ?, ?, ?)`).bind(expIso, nowIso, nowIso),
      ]);
      const pendingOrders2 = (await db.prepare('SELECT * FROM seller_orders WHERE parent_order_id = ?').bind('pord_ch3_2').all<any>()).results || [];
      const replayRes = await verifyAndSettleX402DirectPayment({
        db,
        env: { MARKETPLACE_CODE_KEY: CODE_KEY },
        cfg: cfgRow,
        parentOrderId: 'pord_ch3_2',
        pendingOrders: pendingOrders2,
        txHash,
        fetchImpl: mockRpcFinal,
      });
      assert.equal(replayRes.httpStatus, 409);
      assert.equal(replayRes.status, 'REPLAY_BLOCKED');
      assert.equal(replayRes.code, 'X402_TX_REPLAY_DETECTED');
      const ord2After = await db.prepare('SELECT status FROM seller_orders WHERE id = ?').bind('sord_ch3_2').first<any>();
      assert.equal(ord2After.status, 'PENDING_PAYMENT', 'Replayed order must remain PENDING_PAYMENT');
    });

    await test('4. Personal API min_seller_trust_score filters low-trust shops & Buyer MCP create_direct_order includes X402 challenge', async () => {
      const { rawKey, keyPrefix, keyHash } = await generateUserAiApiKey('mem_ch3_buyer');
      await db.prepare(`
        INSERT INTO user_ai_api_keys (
          id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
          daily_spend_limit, daily_spent_today, daily_spent_date, daily_withdraw_limit, daily_withdrawn_today,
          max_devices, min_seller_trust_score, is_active, call_count, created_at, updated_at
        ) VALUES ('uak_ch3_1', 'mem_ch3_buyer', 'Strict Buyer Agent', ?, ?, '["shopping"]', '{"payment_enabled":false}', 500000, 0, '', 0, 0, 5, 85, 1, 0, ?, ?)
      `).bind(keyHash, keyPrefix, nowIso, nowIso).run();

      const callMcp = async (toolName: string, args: Record<string, any>) => {
        const req = new Request('https://universal-mall-shop.pages.dev/api/mcp/buyer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-AI-Key': rawKey,
            'CF-Connecting-IP': '198.51.100.42',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: toolName, arguments: args } }),
        });
        const res = await handleBuyerMcpRequest({
          request: req,
          env: { DB: db, JWT_SECRET, MARKETPLACE_CODE_KEY: CODE_KEY } as any,
          ctx: { waitUntil: () => {} } as any,
          pathname: '/api/mcp/buyer',
          method: 'POST',
        } as any);
        return res.json() as Promise<any>;
      };

      const searchJson = await callMcp('search_digital_goods', { category: 'agent_consumables' });
      const products = searchJson.result.structuredContent.products || [];
      assert.ok(products.some((p: any) => p.id === 'prod_ch3_high'));
      assert.ok(!products.some((p: any) => p.id === 'prod_ch3_low'), 'Low trust seller (72 < 85) must be filtered out');

      const blockedOrder = await callMcp('create_direct_order', { product_id: 'prod_ch3_low', quantity: 1 });
      assert.equal(blockedOrder.result.isError, true);
      assert.equal(blockedOrder.result.structuredContent.code, 'SELLER_TRUST_SCORE_BELOW_KEY_MIN');
    });

    await test('5. Passkeys WebAuthn (ES256 Web Crypto): register -> login -> single-use replay block -> Admin block', async () => {
      const origin = 'https://universal-mall-shop.pages.dev';
      const rpId = 'universal-mall-shop.pages.dev';

      // Admin must be blocked from registering passkeys
      const adminOptRes = await handlePasskeyRoutes({
        request: new Request(`${origin}/api/auth/passkey/register/options`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}` },
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/register/options',
        method: 'POST',
      } as any);
      assert.equal(adminOptRes?.status, 403);

      // Member gets registration challenge
      const regOptRes = await handlePasskeyRoutes({
        request: new Request(`${origin}/api/auth/passkey/register/options`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${buyerToken}` },
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/register/options',
        method: 'POST',
      } as any);
      assert.equal(regOptRes?.status, 200);
      const regOpt: any = await regOptRes!.json();
      assert.equal(regOpt.options.authenticatorSelection?.residentKey, 'required');
      assert.equal(regOpt.options.authenticatorSelection?.requireResidentKey, true);

      // Generate real ECDSA P-256 keypair via Web Crypto
      const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
      const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
      const spkiB64 = base64UrlEncode(spki);
      const credId = 'cred_ch3_buyer_1';
      const regClientData = base64UrlEncode(
        new TextEncoder().encode(JSON.stringify({ type: 'webauthn.create', challenge: regOpt.options.challenge, origin }))
      );
      const regRpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(new URL(origin).hostname)));
      const credIdBytes = new TextEncoder().encode(credId);
      const regAuthDataBytes = new Uint8Array(55 + credIdBytes.length);
      regAuthDataBytes.set(regRpHash, 0);
      regAuthDataBytes[32] = 0x41; // UP (0x01) | AT (0x40)
      regAuthDataBytes[53] = (credIdBytes.length >> 8) & 0xff;
      regAuthDataBytes[54] = credIdBytes.length & 0xff;
      regAuthDataBytes.set(credIdBytes, 55);
      const regAuthDataB64 = base64UrlEncode(regAuthDataBytes);

      const regVerifyRes = await handlePasskeyRoutes({
        request: new Request(`${origin}/api/auth/passkey/register/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
          body: JSON.stringify({ credential_id: credId, public_key_spki_b64: spkiB64, alg: -7, clientDataJSON: regClientData, authenticatorData: regAuthDataB64, label: 'Test Laptop' }),
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/register/verify',
        method: 'POST',
      } as any);
      assert.equal(regVerifyRes?.status, 201);

      // Login options -> sign assertion -> login verify
      const loginOptRes = await handlePasskeyRoutes({
        request: new Request(`${origin}/api/auth/passkey/login/options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'ch3buyer@example.com' }),
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/login/options',
        method: 'POST',
      } as any);
      assert.equal(loginOptRes?.status, 200);
      const loginOpt: any = await loginOptRes!.json();
      assert.equal(loginOpt.options.allowCredentials.length, 0);

      const loginClientBytes = new TextEncoder().encode(
        JSON.stringify({ type: 'webauthn.get', challenge: loginOpt.options.challenge, origin })
      );
      const rpIdHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rpId)));
      const authData = new Uint8Array(37);
      authData.set(rpIdHash, 0);
      authData[32] = 0x01; // UP flag
      authData[36] = 1; // signCount = 1
      const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', loginClientBytes));
      const signedBuf = new Uint8Array(authData.length + clientHash.length);
      signedBuf.set(authData, 0);
      signedBuf.set(clientHash, authData.length);
      const sigRaw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.privateKey, signedBuf));

      const verifyPayload = JSON.stringify({
        credential_id: credId,
        clientDataJSON: base64UrlEncode(loginClientBytes),
        authenticatorData: base64UrlEncode(authData),
        signature: base64UrlEncode(sigRaw),
      });

      const loginVerifyRes = await handlePasskeyRoutes({
        request: new Request(`${origin}/api/auth/passkey/login/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: verifyPayload,
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/login/verify',
        method: 'POST',
      } as any);
      assert.equal(loginVerifyRes?.status, 200);
      const loginJson: any = await loginVerifyRes!.json();
      assert.ok(String(loginJson.token || '').startsWith('pine_edge_tok_'));

      // Replay of same challenge MUST fail 401
      const replayLoginRes = await handlePasskeyRoutes({
        request: new Request(`${origin}/api/auth/passkey/login/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: verifyPayload,
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/login/verify',
        method: 'POST',
      } as any);
      assert.equal(replayLoginRes?.status, 401);

      // Unknown credential ID MUST return HTTP 404 PASSKEY_NOT_FOUND (for WebAuthn Signal API cleanup)
      const unknownCredRes = await handlePasskeyRoutes({
        request: new Request(`${origin}/api/auth/passkey/login/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            credential_id: 'cred_nonexistent_404',
            clientDataJSON: base64UrlEncode(loginClientBytes),
            authenticatorData: base64UrlEncode(authData),
            signature: base64UrlEncode(sigRaw),
          }),
        }),
        env: { DB: db, JWT_SECRET } as any,
        pathname: '/api/auth/passkey/login/verify',
        method: 'POST',
      } as any);
      assert.equal(unknownCredRes?.status, 404);
      const unknownCredJson: any = await unknownCredRes!.json();
      assert.equal(unknownCredJson.code, 'PASSKEY_NOT_FOUND');
    });

    await test('6. agent_consumables industry, 6-locale parity & WebMCP registration source contracts', () => {
      assert.equal(
        SELLER_INDUSTRY_OPTIONS[0].id,
        'software-keys',
        'Default index 0 must be canonical digital software-keys (v1.2 Final)'
      );
      assert.equal(SELLER_INDUSTRY_OPTIONS[0].defaultProductType, 'digital');
      const ind = getSellerIndustryById('agent_consumables');
      assert.equal(ind.id, 'agent-resources', 'Legacy alias agent_consumables must resolve to agent-resources');
      assert.equal(ind.defaultProductType, 'digital');

      const webMcpSrc = fs.readFileSync(path.join(process.cwd(), 'src/utils/webMcpRegistration.ts'), 'utf8');
      assert.ok(webMcpSrc.includes('registerStorefrontWebMcp') && webMcpSrc.includes('modelContext'));
      const toastSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/MarketingNotificationToast.tsx'), 'utf8');
      assert.ok(toastSrc.includes('isAutomatedBrowserAgent()'));

      for (const lang of ['vi', 'en', 'zh', 'lo', 'th', 'ru']) {
        const dict = JSON.parse(fs.readFileSync(path.join(process.cwd(), `src/locales/${lang}.json`), 'utf8'));
        assert.ok(dict.sellerIndustries?.agent_consumables, `Missing agent_consumables in ${lang}.json`);
        assert.ok(dict.sellerCrypto?.providerX402Direct, `Missing providerX402Direct in ${lang}.json`);
      }

      // Silence unused import lint while checking helper shape
      const ch = buildX402PaymentChallenge({
        sellerId: 'sel_ch3_high',
        walletAddress: SELLER_WALLET,
        network: 'BASE_USDC',
        orderRef: 'TESTREF',
        amountVnd: 50000,
        amountUsdCents: 200,
        resource: 'https://universal-mall-shop.pages.dev/test',
      });
      assert.equal(ch.max_amount_required, '2000000');
      assert.equal(evaluateSellerCryptoEligibility({ cryptoConfig: null, marketplaceConfig: {} as any }).eligible, false);
      assert.equal(typeof createCryptoPaymentSession, 'function');
    });

    console.log(`\n🎉 [Suite #89] ALL ${passed}/6 Phase 3 checks PASSED!`);
  } finally {
    harness.raw.close();
  }
}

main().catch((err) => {
  console.error('Suite #89 FAILED:', err);
  process.exit(1);
});
