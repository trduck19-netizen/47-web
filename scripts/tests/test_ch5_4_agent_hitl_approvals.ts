/**
 * Suite #98 — Phase 5 Wave 5.4: 5-Level Agent Action Governance & Human-in-the-Loop (HITL) Approvals
 * Verifies:
 * - Reuses existing `user_ai_api_keys` columns + ONLY `require_confirm_new_seller`
 * - `resolveUserAiEndpointPolicy` FORBIDS `/api/user/ai-approvals/*` (blocks self-approval by wcg_ai_usr_*)
 * - Buyer MCP `create_direct_order` triggers `AWAITING_HUMAN_APPROVAL` + `approval_url` on per_order_spend_limit,
 *   !auto_approve_pay, or new seller; Web-session approve unlocks execution
 * - Seller MCP deep discount (> 30%) & bulk edits (> 20/min) convert to `DRAFT_PENDING_APPROVAL` and apply upon Web approval
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  buildUserAiDailySpendBatchStatements,
  handleUserAiApprovalsRoute,
  resetSellerMcpBulkEditWindowForTests,
} from '../../functions/services/agent_hitl_service';
import {
  generateUserAiApiKey,
  resolveUserAiEndpointPolicy,
} from '../../functions/services/user_ai_api_service';
import { generateStoreApiKey } from '../../functions/services/store_api_service';
import { computeSha256 } from '../../functions/services/mission_service';
import { handleBuyerMcpRequest } from '../../functions/routes/mcp_buyer_routes';
import { handleSellerMcpRequest } from '../../functions/routes/mcp_seller_routes';

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();
  const jwtSecret = 'test_jwt_secret_ch5_4_hitl_32chars';
  const codeKey = 'test_code_key_ch5_4_hitl_32chars_ok';
  const env: any = { DB: db, JWT_SECRET: jwtSecret, MARKETPLACE_CODE_KEY: codeKey };

  try {
    resetSellerMcpBulkEditWindowForTests();

    // Test 1: Policy strictly FORBIDS /api/user/ai-approvals/* for wcg_ai_usr_*
    assert.equal(resolveUserAiEndpointPolicy('/api/user/ai-approvals', 'GET').kind, 'FORBIDDEN');
    assert.equal(resolveUserAiEndpointPolicy('/api/user/ai-approvals/aap_123/approve', 'POST').kind, 'FORBIDDEN');

    // Seed buyer, seller, eligible shop, product, User AI key & Store key
    const buyerSession = 'tok_buyer_web_54';
    const sellerSession = 'tok_seller_web_54';
    await db
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, session_token, created_at)
         VALUES ('mem_buy_54', 'buy54', 'buy54@example.com', 'Buyer 54', 'h', 'USER', 'ACTIVE', ?, ?),
                ('mem_sel_54', 'sel54', 'sel54@example.com', 'Seller 54', 'h', 'SELLER', 'ACTIVE', ?, ?)`
      )
      .bind(buyerSession, nowIso, sellerSession, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, reputation_score, mcp_eligible, created_at, updated_at)
         VALUES ('sel_54', 'mem_sel_54', 'HITL Shop 54', 'hitl-shop-54', 'ACTIVE', 95, 1, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, name, game_slug, cover_url, price_core, product_type, fulfillment_mode,
           status, is_paused, stock_quantity, created_at, updated_at
         ) VALUES ('prod_54', 'sel_54', 'Agent Tool Pro', 'universal-digital', '/icon.webp', 100000, 'digital', 'MANUAL_SERVICE', 'APPROVED', 0, 50, ?, ?)`
      )
      .bind(nowIso, nowIso)
      .run();

    // Seed 3 distinct historical buyers so Trust Gate stays eligible
    for (let i = 1; i <= 3; i++) {
      await db
        .prepare(
          `INSERT INTO seller_orders (id, order_code, buyer_member_id, seller_id, product_id, product_name, price_core, status, created_at, updated_at)
           VALUES (?, ?, ?, 'sel_54', 'prod_54', 'Agent Tool Pro', 100000, 'COMPLETED', ?, ?)`
        )
        .bind(`hist_54_${i}`, `H54-${i}`, `hist_buyer_${i}`, nowIso, nowIso)
        .run();
    }

    const { rawKey: buyerAiKey, keyPrefix: buyerPrefix, keyHash: buyerKeyHash } = await generateUserAiApiKey('mem_buy_54');
    await db
      .prepare(
        `INSERT INTO user_ai_api_keys (
           id, member_id, name, key_hash, key_prefix, scopes, wallet_permissions,
           daily_spend_limit, daily_spent_today, daily_spent_date, max_devices,
           require_confirm_new_seller, is_active, created_at, updated_at
         ) VALUES ('uak_54', 'mem_buy_54', 'Buyer Bot 54', ?, ?, '["shopping"]', ?, 500000, 0, '', 5, 1, 1, ?, ?)`
      )
      .bind(
        buyerKeyHash,
        buyerPrefix,
        JSON.stringify({ payment_enabled: true, auto_approve_pay: true, per_order_spend_limit: 50000 }),
        nowIso,
        nowIso
      )
      .run();

    const callBuyerMcp = async (args: Record<string, any>) => {
      const res = await handleBuyerMcpRequest({
        request: new Request('https://universal-mall-shop.pages.dev/api/mcp/buyer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-User-AI-Key': buyerAiKey,
            'CF-Connecting-IP': '198.51.100.54',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_direct_order', arguments: args } }),
        }),
        env,
        ctx: { waitUntil: () => {} } as any,
        pathname: '/api/mcp/buyer',
        method: 'POST',
      } as any);
      return res.json() as Promise<any>;
    };

    // Test 2: Order 100,000 > per_order_spend_limit 50,000 -> AWAITING_HUMAN_APPROVAL + approval_url
    const hitlRes = await callBuyerMcp({ product_id: 'prod_54', quantity: 1 });
    const hitlOut = hitlRes.result.structuredContent;
    assert.equal(hitlOut.status, 'AWAITING_HUMAN_APPROVAL');
    assert.equal(hitlOut.approval_reason, 'PER_ORDER_SPEND_LIMIT_EXCEEDED');
    assert.ok(String(hitlOut.approval_url).startsWith('/account/ai-approvals/aap_'));
    const approvalId = hitlOut.approval_id;

    // wcg_ai_usr_* MUST be blocked from self-approving (403 AI_KEY_CANNOT_SELF_APPROVE)
    const selfApproveRes = await handleUserAiApprovalsRoute(
      new Request(`https://universal-mall-shop.pages.dev/api/user/ai-approvals/${approvalId}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerAiKey}` },
      }),
      env,
      approvalId,
      'approve'
    );
    assert.equal(selfApproveRes.status, 403);
    assert.equal(((await selfApproveRes.json()) as any).code, 'AI_KEY_CANNOT_SELF_APPROVE');

    // Interactive Web session approves -> unlocks create_direct_order with approval_id
    const webApproveRes = await handleUserAiApprovalsRoute(
      new Request(`https://universal-mall-shop.pages.dev/api/user/ai-approvals/${approvalId}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${buyerSession}` },
      }),
      env,
      approvalId,
      'approve'
    );
    assert.equal(webApproveRes.status, 200);

    const unlockedOrder = await callBuyerMcp({ product_id: 'prod_54', quantity: 1, approval_id: approvalId });
    assert.equal(unlockedOrder.result.structuredContent.status, 'PENDING_PAYMENT');
    console.log('✅ Test 1 & 2 PASS: Policy FORBIDDEN, Buyer HITL approval & anti-self-approve');

    // Test 3: Non-Custodial daily_spent_today batch helper accumulates & enforces daily_spend_limit
    const todayStr = nowIso.slice(0, 10);
    await db.batch(buildUserAiDailySpendBatchStatements(db, 'uak_54', 150000, todayStr));
    const keyAfterSpend = await db.prepare(`SELECT daily_spent_today, daily_spent_date FROM user_ai_api_keys WHERE id = 'uak_54'`).first<any>();
    assert.equal(keyAfterSpend.daily_spent_date, todayStr);
    assert.equal(Number(keyAfterSpend.daily_spent_today), 250000); // 100k from MCP order + 150k from multi batch
    console.log('✅ Test 3 PASS: Non-Custodial daily_spent_today accumulation verified');

    // Test 4: Seller MCP deep discount > 30% & bulk edits > 20/min -> DRAFT_PENDING_APPROVAL -> Web approve applies price
    const { rawKey: storeSk, keyPrefix: storePrefix } = generateStoreApiKey('sel_54');
    const storeHash = await computeSha256(storeSk);
    await db
      .prepare(
        `INSERT INTO seller_api_keys (id, seller_id, name, key_prefix, key_hash, scope, is_active, created_at)
         VALUES ('sak_54', 'sel_54', 'Seller Bot 54', ?, ?, 'FULL', 1, ?)`
      )
      .bind(storePrefix, storeHash, nowIso)
      .run();

    const callSellerMcp = async (toolName: string, args: Record<string, any>) => {
      const res = await handleSellerMcpRequest({
        request: new Request('https://universal-mall-shop.pages.dev/api/mcp/seller', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Store-Key': storeSk },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: toolName, arguments: args } }),
        }),
        env,
        ctx: { waitUntil: () => {} } as any,
        pathname: '/api/mcp/seller',
        method: 'POST',
      } as any);
      return res.json() as Promise<any>;
    };

    // Drop price 100,000 -> 60,000 (-40% > 30%) -> DRAFT_PENDING_APPROVAL (live price unchanged!)
    const deepRes = await callSellerMcp('seller_dynamic_pricing', { product_id: 'prod_54', price_core: 60000 });
    const deepOut = deepRes.result.structuredContent;
    assert.equal(deepOut.status, 'DRAFT_PENDING_APPROVAL');
    assert.equal(deepOut.code, 'SELLER_DEEP_DISCOUNT_DRAFT_REQUIRED');
    const prodBefore = await db.prepare(`SELECT price_core FROM seller_products WHERE id = 'prod_54'`).first<any>();
    assert.equal(prodBefore.price_core, 100000, 'Live price must remain unchanged while draft awaits approval');

    // Seller Web session approves draft -> live price updated to 60,000
    const approveDraftRes = await handleUserAiApprovalsRoute(
      new Request(`https://universal-mall-shop.pages.dev/api/user/ai-approvals/${deepOut.approval_id}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${sellerSession}` },
      }),
      env,
      deepOut.approval_id,
      'approve'
    );
    assert.equal(approveDraftRes.status, 200);
    const approveDraftJson: any = await approveDraftRes.json();
    assert.equal(approveDraftJson.applied_draft, true);
    const prodAfter = await db.prepare(`SELECT price_core FROM seller_products WHERE id = 'prod_54'`).first<any>();
    assert.equal(prodAfter.price_core, 60000);

    // 20 safe edits pass, 21st edit in 60s -> SELLER_BULK_EDIT_DRAFT_REQUIRED
    for (let i = 0; i < 20; i++) {
      const okEdit = await callSellerMcp('seller_dynamic_pricing', { product_id: 'prod_54', price_core: 60000 + i * 100 });
      assert.ok(okEdit.result.structuredContent.updated, `Mutation #${i + 1} should succeed`);
    }
    const bulk21 = await callSellerMcp('seller_dynamic_pricing', { product_id: 'prod_54', price_core: 65000 });
    assert.equal(bulk21.result.structuredContent.status, 'DRAFT_PENDING_APPROVAL');
    assert.equal(bulk21.result.structuredContent.code, 'SELLER_BULK_EDIT_DRAFT_REQUIRED');
    console.log('✅ Test 4 PASS: Seller MCP deep discount (>30%) & bulk edit (>20/min) HITL draft approvals');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #98 failed:', err);
  process.exit(1);
});
