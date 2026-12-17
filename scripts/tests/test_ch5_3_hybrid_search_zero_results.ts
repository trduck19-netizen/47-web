/**
 * Suite #97 — Phase 5 Wave 5.3: Hybrid Semantic Search (@cf/baai/bge-m3 + Vectorize topK: 24 + D1 RRF),
 * LEXICAL_ONLY graceful fallback ($0), Vector deleteByIds cleanup & PII-scrubbed Zero-Result Demand Stats
 */
import assert from 'node:assert/strict';
import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import {
  BGE_M3_MODEL,
  VECTORIZE_TOP_K,
  computeRrfRanking,
  deleteAllSellerProductVectorsAsync,
  enhanceSearchResultsWithHybridRrf,
  handleZeroResultDemandRoute,
  recordZeroResultSearch,
  scrubSearchQueryForDemandStats,
  upsertProductVectorAsync,
} from '../../functions/services/hybrid_search_service';

async function runTests() {
  const harness = createProdSchemaD1Harness();
  const db = harness.db as unknown as D1Database;
  const nowIso = new Date().toISOString();

  try {
    // Seed active & banned sellers and products
    await db
      .prepare(
        `INSERT INTO members (id, username, email, full_name, password_hash, role, status, session_token, created_at)
         VALUES ('mem_53_s', 's53', 's53@example.com', 'Seller 53', 'h', 'SELLER', 'ACTIVE', 'tok_s53', ?),
                ('mem_53_ban', 'b53', 'b53@example.com', 'Banned 53', 'h', 'SELLER', 'ACTIVE', 'tok_b53', ?)`
      )
      .bind(nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO sellers (id, owner_member_id, name, slug, status, fraud_banned, created_at, updated_at)
         VALUES ('sel_53_ok', 'mem_53_s', 'Active Shop 53', 'active-shop-53', 'ACTIVE', 0, ?, ?),
                ('sel_53_ban', 'mem_53_ban', 'Banned Shop 53', 'banned-shop-53', 'SUSPENDED', 1, ?, ?)`
      )
      .bind(nowIso, nowIso, nowIso, nowIso)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_products (
           id, seller_id, name, game_slug, cover_url, price_core, product_type, fulfillment_mode,
           status, is_paused, stock_quantity, created_at, updated_at
         ) VALUES
           ('prod_53_lex', 'sel_53_ok', 'ChatGPT Prompt Pack', 'universal-digital', '/icon.webp', 45000, 'digital', 'MANUAL_SERVICE', 'APPROVED', 0, 10, ?, ?),
           ('prod_53_sem', 'sel_53_ok', 'AI Workflow Templates', 'universal-digital', '/icon.webp', 99000, 'digital', 'MANUAL_SERVICE', 'APPROVED', 0, 5, ?, ?),
           ('prod_53_banned', 'sel_53_ban', 'Banned Fraud Item', 'universal-digital', '/icon.webp', 1000, 'digital', 'MANUAL_SERVICE', 'APPROVED', 0, 5, ?, ?)`
      )
      .bind(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso)
      .run();

    // Test 1: LEXICAL_ONLY graceful fallback when env.AI / env.PRODUCT_VECTOR_INDEX absent ($0 mode)
    const lexOnly = await enhanceSearchResultsWithHybridRrf({
      db,
      env: { DB: db },
      query: 'prompt pack',
      searchData: { products: [{ id: 'prod_53_lex', name: 'ChatGPT Prompt Pack', price_core: 45000 }], totalProducts: 1 },
    });
    assert.equal(lexOnly.search_mode, 'LEXICAL_ONLY');
    assert.equal(lexOnly.products.length, 1);
    console.log('✅ Test 1 PASS: LEXICAL_ONLY graceful fallback without AI/Vectorize bindings');

    // Test 2: Hybrid RRF with mock @cf/baai/bge-m3 + Vectorize topK: 24 + zero AI hallucination (filters out banned/ghost IDs)
    const upserted: any[] = [];
    const deleted: string[] = [];
    let observedTopK = 0;
    let observedModel = '';
    const mockEnv: any = {
      DB: db,
      AI: {
        async run(model: string, input: any) {
          observedModel = model;
          return { data: [new Array(8).fill(0.25)] };
        },
      },
      PRODUCT_VECTOR_INDEX: {
        async upsert(vecs: any[]) {
          upserted.push(...vecs);
        },
        async deleteByIds(ids: string[]) {
          deleted.push(...ids);
        },
        async query(_vec: number[], opts: any) {
          observedTopK = opts.topK;
          return {
            matches: [
              { id: 'prod_53_sem', score: 0.96 },
              { id: 'prod_53_banned', score: 0.94 }, // must be filtered out by live D1 check!
              { id: 'prod_53_ghost_hallucination', score: 0.92 }, // must be filtered out!
              { id: 'prod_53_lex', score: 0.88 },
            ],
          };
        },
      },
    };

    await upsertProductVectorAsync(mockEnv, {
      id: 'prod_53_sem',
      seller_id: 'sel_53_ok',
      name: 'AI Workflow Templates',
      status: 'APPROVED',
      is_paused: 0,
    });
    assert.equal(observedModel, BGE_M3_MODEL);
    assert.equal(upserted.length, 1);

    const hybrid = await enhanceSearchResultsWithHybridRrf({
      db,
      env: mockEnv,
      query: 'automation prompts',
      searchData: { products: [{ id: 'prod_53_lex', name: 'ChatGPT Prompt Pack', price_core: 45000 }], totalProducts: 1 },
    });
    assert.equal(observedTopK, VECTORIZE_TOP_K);
    assert.equal(hybrid.search_mode, 'HYBRID_RRF');
    const returnedIds = hybrid.products.map((p: any) => p.id);
    assert.ok(returnedIds.includes('prod_53_lex'));
    assert.ok(returnedIds.includes('prod_53_sem'));
    assert.ok(!returnedIds.includes('prod_53_banned'), 'Banned seller product must never pass D1 hydration');
    assert.ok(!returnedIds.includes('prod_53_ghost_hallucination'), 'Non-existent vector ID must never appear');
    // prod_53_lex appears in both lexical & semantic -> highest RRF score!
    const rrf = computeRrfRanking(['a', 'b'], ['b', 'c']);
    assert.equal(rrf[0].id, 'b');

    // deleteAllSellerProductVectorsAsync removes suspended seller vectors
    const delRes = await deleteAllSellerProductVectorsAsync(db, mockEnv, 'sel_53_ban');
    assert.equal(delRes.deleted, 1);
    assert.ok(deleted.includes('prod_53_banned'));
    console.log('✅ Test 2 PASS: Hybrid RRF (@cf/baai/bge-m3 + topK=24 + D1 filter) & vector cleanup');

    // Test 3: PII scrubbing & zero_result_search_stats + ISSUE-424 Auth check on /api/seller/search-demand
    assert.equal(
      scrubSearchQueryForDemandStats('cursor pro key user@gmail.com 0912345678 0x1234567890abcdef12345678 wcg_ai_usr_secret12345'),
      'cursor pro key'
    );
    assert.equal(scrubSearchQueryForDemandStats('0987654321'), null);

    await recordZeroResultSearch(db, 'Cursor Pro License john@test.com', 'software_ai');
    await recordZeroResultSearch(db, 'cursor pro license', 'software_ai');

    const unauth = await handleZeroResultDemandRoute(
      new Request('https://universal-mall-shop.pages.dev/api/seller/search-demand'),
      { DB: db },
      'seller'
    );
    assert.equal(unauth.status, 401);

    const sellerDemandRes = await handleZeroResultDemandRoute(
      new Request('https://universal-mall-shop.pages.dev/api/seller/search-demand', {
        headers: { Authorization: 'Bearer tok_s53' },
      }),
      { DB: db },
      'seller'
    );
    assert.equal(sellerDemandRes.status, 200);
    const demandJson: any = await sellerDemandRes.json();
    assert.equal(demandJson.items.length, 1);
    assert.equal(demandJson.items[0].query_clean, 'Cursor Pro License');
    assert.equal(demandJson.items[0].hit_count, 2);
    console.log('✅ Test 3 PASS: PII scrubbing, zero-result aggregation & Auth-gated demand endpoint');
  } finally {
    harness.raw.close();
  }
}

runTests().catch((err) => {
  console.error('❌ Suite #97 failed:', err);
  process.exit(1);
});
