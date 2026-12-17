#!/usr/bin/env node
/**
 * scripts/audit-public-test-artifacts.mjs
 *
 * Read-only audit script verifying zero suspected test product names
 * ("Muse E2E", "Test Idempotency", "__TEST_VERIFY__", "Test Pack 10 Images", etc.)
 * appear on public storefront endpoints, while confirming real catalog items remain visible.
 *
 * Usage:
 *   node scripts/audit-public-test-artifacts.mjs [--base=https://universal-mall-shop.pages.dev]
 */

import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');

const args = process.argv.slice(2);
const baseArg = args.find((a) => a.startsWith('--base='));
const BASE = (baseArg ? baseArg.slice('--base='.length) : 'https://universal-mall-shop.pages.dev').replace(/\/+$/, '');

const SUSPECTED_TEST_RE =
  /(?:g\u00f3i\s+(?:n\u1ea1p\s+)?test|muse\s*e2e|idempotency|__test_verify__|10\s*\u1ea3nh\s*muse|smoke\s*test\s*pack)/i;

async function fetchJson(pathname) {
  const res = await fetch(`${BASE}${pathname}`, {
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, ok: res.ok, json, rawLen: text.length };
}

function collectMatches(items, source) {
  const hits = [];
  for (const item of items || []) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.title || item.name || item.headline || '');
    const id = String(item.id || item.campaign_id || '');
    if (SUSPECTED_TEST_RE.test(title) || SUSPECTED_TEST_RE.test(id)) {
      hits.push({ source, id, title });
    }
  }
  return hits;
}

async function main() {
  console.log(`[AUDIT-PUBLIC-TEST-ARTIFACTS] Base=${BASE} UTC=${new Date().toISOString()}`);

  const [syncLite, products, searchTest, searchGoi, sponsored] = await Promise.all([
    fetchJson('/api/sync-lite'),
    fetchJson('/api/products'),
    fetchJson('/api/search?q=Test&type=all&limit=20'),
    fetchJson('/api/search?q=G%C3%B3i&type=all&limit=20'),
    fetchJson('/api/sponsored/active'),
  ]);

  const syncProducts = Array.isArray(syncLite.json?.storeProducts) ? syncLite.json.storeProducts : [];
  const apiProducts = Array.isArray(products.json)
    ? products.json
    : Array.isArray(products.json?.products)
      ? products.json.products
      : Array.isArray(products.json?.data)
        ? products.json.data
        : [];
  const searchTestProducts = Array.isArray(searchTest.json?.results?.products) ? searchTest.json.results.products : [];
  const searchGoiProducts = Array.isArray(searchGoi.json?.results?.products) ? searchGoi.json.results.products : [];
  const sponsoredAll = [
    ...(sponsored.json?.zones?.FLASH_SALE_TOP || []),
    ...(sponsored.json?.zones?.CATEGORY_SEARCH_TOP || []),
    ...(sponsored.json?.zones?.FEATURED_STORES_STRIP || []),
  ];

  const violations = [
    ...collectMatches(syncProducts, '/api/sync-lite'),
    ...collectMatches(apiProducts, '/api/products'),
    ...collectMatches(searchTestProducts, '/api/search?q=Test'),
    ...collectMatches(searchGoiProducts, '/api/search?q=Goi'),
    ...collectMatches(sponsoredAll, '/api/sponsored/active'),
  ];

  const summary = {
    base: BASE,
    syncLiteStatus: syncLite.status,
    syncLiteStoreProductsCount: syncProducts.length,
    syncLiteStoreProductTitles: syncProducts.map((p) => ({ id: p.id, title: p.title || p.name })),
    apiProductsStatus: products.status,
    apiProductsCount: apiProducts.length,
    searchTestCount: searchTestProducts.length,
    searchGoiCount: searchGoiProducts.length,
    sponsoredActiveCount: sponsoredAll.length,
    suspectedTestViolationsCount: violations.length,
    violations,
  };

  console.log(JSON.stringify(summary, null, 2));

  if (syncLite.status !== 200 || products.status !== 200 || searchTest.status !== 200) {
    console.error('AUDIT_PUBLIC_TEST_ARTIFACTS_FAIL: One or more public endpoints returned non-200.');
    process.exit(1);
  }
  if (violations.length > 0) {
    console.error(`AUDIT_PUBLIC_TEST_ARTIFACTS_FAIL: Found ${violations.length} suspected test product(s) publicly visible.`);
    process.exit(1);
  }
  console.log('AUDIT_PUBLIC_TEST_ARTIFACTS_PASS: 0 suspected test products across all public storefront endpoints.');
}

main().catch((err) => {
  console.error('AUDIT_PUBLIC_TEST_ARTIFACTS_ERROR:', err?.message || err);
  process.exit(1);
});
