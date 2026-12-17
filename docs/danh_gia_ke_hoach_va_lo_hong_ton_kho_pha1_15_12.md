# REVIEW: INVENTORY DEPLETION & TRAILING FLUSH PLAN (HIGH-TRAFFIC PHASE 1)

> *Historical technical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `15/12/2026` | **Scope:** Audit of 3-item plan (`X-Stock-Depleted: 1` for Platform Wallet OFF, `Trailing Flush + Lazy Flush` in `cache_service.ts`, and `Suite #83`) against live source.

## 1. Confirmed Root Problems
1. `POST /api/seller-orders/multi` (`multi.ts:1694-1741`) was coalesced in the `15_000ms` window (`cache_service.ts:173-183`, `_worker.ts:3197`) without emitting `X-Stock-Depleted` (unlike `seller-orders/index.ts:1052-1065`).
2. `orderEpochCoalesceByDb` (`cache_service.ts:21`) lacked a `Trailing Flush` / `Lazy Flush`, leaving stale catalog cache when traffic stopped before 15s elapsed.

## 2. 7 Technical Bugs Found in Draft v1 (Must Fix Before Coding)
1. **Runtime Crash -- Wrong `invalidateCatalogEdgeCache` Signature (`cache_service.ts:408-414`):** `invalidateCatalogEdgeCache(ctx, request, env, extraUrls, options)` requires `(ctx, request, env)`, not `(db, reason, options)`. Use `bumpCatalogEpochCoalesced(db, reason, { forceImmediate: true, ctx })` in DB-only services, and pass optional `edgeContext` only where HTTP context exists.
2. **False Out-of-Stock on `MANUAL_SERVICE` & Missed Affiliate `origin_product_id`:** `MANUAL_SERVICE` uses `seller_products.stock_quantity`, NOT `seller_codes` (`products/[id].ts:79-84`, `multi.ts:854-899`), and Affiliate listings check `COALESCE(sp.origin_product_id, sp.id)`. Build 1 batched helper `checkAnyProductStockDepleted(db, productIds)` and unify `pay-core.ts:710-723` (eliminating its N+1 loop).
3. **Read Replica Write Violation & Stampede in `getCatalogEpoch` Lazy Flush:** Public routes pass `getPublicReadDb(env)` (`first-unconstrained`). Export `resolvePrimaryDb(db)` via `sessionToParentDb` (`d1_read_replica_service.ts:32-44`) and guard Lazy Flush with a single-flight lock resetting `pendingDirty = false` BEFORE `await`.
4. **Timer Race Condition & Hanging Node Tests (`cache_service.ts:157-161`):** Preserve `timerGeneration` / `activeTimerHandle` in `bumpCatalogEpoch()`, call `clearTimeout` on immediate bumps, call `.unref?.()` on trailing timers, and clean up in `resetOrderEpochCoalesceStateForTests(db)`. Note cross-isolate RAM limits under `$0`.
5. **Wasted D1 Writes on `verify-sepay.ts` (`matched: false`) & Missed Webhooks / `DELIVER_ORDER`:** Skip epoch bump (`X-Epoch-Skip: 1`) when `verify-sepay.ts` returns `matched: false`; also wire stock-depletion checks into `functions/api/webhooks/sepay.ts` and `DELIVER_ORDER` handlers (`seller/sepay/transactions.ts:476-480`, `seller_crypto_service.ts`, `seller_alipay_service.ts`).
6. **Double-Bump Risk in `_worker.ts:3182-3199`:** Routes matching `shouldBumpCatalogEpoch` only emit headers (`X-Stock-Depleted` / `X-Epoch-Skip`) letting `_worker.ts` bump once; webhook routes excluded by `p.startsWith('/api/webhooks/')` invoke `bumpCatalogEpochCoalesced` directly (preserving `ALIPAY_CN` `'success'`/`'failure'` text responses).
7. **Scoped Precision (`package.json:107`):** Report `83 unit suites + 2 Wrangler E2E = 85 scripts` accurately per Rule 14.

## 3. Approved v2 Execution Sequence
1. Harden `d1_read_replica_service.ts` (`resolvePrimaryDb`) & `cache_service.ts` (generation-tracked Trailing + single-flight Lazy Flush).
2. Add batched `checkAnyProductStockDepleted(db, productIds)` supporting `physical`, `MANUAL_SERVICE`, `AUTO_VAULT`, and Affiliate `origin_product_id`.
3. Wire headers & webhook settlement hooks across `multi.ts`, `verify-sepay.ts`, `seller_sepay_service.ts`, `seller_gateway_shared.ts`, `webhooks/sepay.ts`, and `DELIVER_ORDER`.
4. Expand `Suite #83` (`test_high_traffic_resilience.ts`), run full release gates + Chrome DevTools MCP, and deploy via `npm run deploy:all`.
