/**
 * Automated Unit Test Suite for C-B3 (Retry-Hook Recovery) & B12 (SWR Risk Cache)
 * Covers:
 * 1. Initial network/500 failure throws fail-closed and NEVER poisons the SWR cache
 * 2. Retry (`bypassCache: true`) recovers cleanly on subsequent 200 response
 * 3. Fresh 60s SWR cache serves subsequent lookups immediately without extra network round-trips (B12)
 * 4. Incomplete/malformed risk payload fails closed
 * 5. Structural guard verifying ShopRiskRetry & retry handler wiring in ProductDetailModal & CartDrawerModal
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearShopRiskCache,
  fetchShopRiskBatches,
  getCachedShopRisk,
} from '../../src/hooks/useShopRiskCheck';

async function runTests() {
  clearShopRiskCache();

  // 1. First attempt fails (HTTP 503) -> must fail closed & leave cache empty
  let calls = 0;
  const flakyFetch: typeof fetch = (async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(JSON.stringify({ success: false, error: 'Transient D1 timeout' }), { status: 503 });
    }
    return new Response(
      JSON.stringify({
        success: true,
        risks: {
          seller_retry_1: {
            seller_id: 'seller_retry_1',
            risk_tier: 'CAUTION',
            risk_score: 55,
            hard_blocked: false,
            reasons_vi: ['\u0110\u1ecbnh danh c\u1ea7n l\u01b0u \u00fd'],
            reasons_en: ['Identifier flagged for caution'],
          },
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as any;

  let firstFailed = false;
  try {
    await fetchShopRiskBatches({ sellerKey: 'seller_retry_1', fetchImpl: flakyFetch });
  } catch {
    firstFailed = true;
  }
  assert.equal(firstFailed, true, 'First failed risk lookup MUST reject fail-closed');
  assert.equal(getCachedShopRisk('seller_retry_1'), null, 'Failed attempt MUST NOT poison SWR cache');

  // 2. Retry call (bypassCache: true) succeeds and populates SWR cache
  const recovered = await fetchShopRiskBatches({
    sellerKey: 'seller_retry_1',
    fetchImpl: flakyFetch,
    bypassCache: true,
  });
  assert.equal(calls, 2);
  assert.equal(recovered.risks.seller_retry_1.risk_tier, 'CAUTION');
  assert.equal(recovered.risks.seller_retry_1.risk_score, 55);

  // 3. Subsequent read within 60s TTL serves from SWR cache with 0 extra network fetches (B12)
  const cachedHit = await fetchShopRiskBatches({
    sellerKey: 'seller_retry_1',
    fetchImpl: flakyFetch,
  });
  assert.equal(calls, 2, 'B12: Fresh SWR cache must serve immediately without redundant fetch');
  assert.equal(cachedHit.risks.seller_retry_1.risk_tier, 'CAUTION');

  // 4. Incomplete response (missing expected seller_id) MUST fail closed
  clearShopRiskCache();
  let incompleteRejected = false;
  try {
    await fetchShopRiskBatches({
      sellerKey: 'seller_missing_expected',
      fetchImpl: (async () =>
        new Response(JSON.stringify({ success: true, risks: {} }), { status: 200 })) as any,
    });
  } catch {
    incompleteRejected = true;
  }
  assert.equal(incompleteRejected, true, 'Incomplete risk response MUST reject fail-closed');

  // 5. Structural wiring check for ShopRiskRetry UI in ProductDetailModal & CartDrawerModal
  const hookSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/hooks/useShopRiskCheck.ts'), 'utf8');
  assert.ok(hookSrc.includes('retry') && hookSrc.includes('failed: Boolean(current && !current.risks)'));
  const retryUiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ShopRiskBanner.tsx'), 'utf8');
  assert.ok(retryUiSrc.includes('export function ShopRiskRetry') && retryUiSrc.includes('onRetry'));
  const cartSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/cart/CartDrawerModal.tsx'), 'utf8');
  assert.ok(cartSrc.includes('ShopRiskRetry') && cartSrc.includes('onRetry={retryRiskCheck}'));
  const detailSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ProductDetailModal.tsx'), 'utf8');
  assert.ok(detailSrc.includes('ShopRiskRetry') && detailSrc.includes('onRetry={retryRiskCheck}'));

  console.log('ALL SHOP RISK RETRY HOOK (C-B3) & SWR CACHE (B12) TESTS PASSED');
}

runTests().catch((err) => {
  console.error('RETRY HOOK TEST FAILED:', err);
  process.exit(1);
});
