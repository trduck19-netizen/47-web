# Bao Cao Trien Khai Pha 1 v2: Va Lo Hong Ton Kho (`Wallet OFF`) + Trailing/Lazy Flush + `X-Epoch-Skip` — SHA `93317fe4` (15/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Tom tat nhanh:** Hoan tat trien khai va phat hanh ban hieu dinh **v2** cho Pha 1 Chiu tai cao (`$0`) theo danh gia ky thuat tai [`docs/danh_gia_ke_hoach_va_lo_hong_ton_kho_pha1_15_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/danh_gia_ke_hoach_va_lo_hong_ton_kho_pha1_15_12.md) dong thoi hoan tat don sach working tree (`Mau 0` -> `DIRTY_FILES=0` qua commit `836b3179`). Ban phat hanh dat **10/10 cong clean-worktree (`93317fe4`, `0` skipped)**, **83/83 unit suites (`496` pass markers, `Suite #83` `14/14`) + 2 E2E Wrangler scripts**, **`tscPass1 = 0` / `tscPass2 = 1,450 <= 1,450`**, **deploy dong bo `universal-mall-shop` & `admin-universal-mall` (`DEPLOY_ALL_EXIT=0`, `DIST_MANIFEST_VERIFIED=true`, `leanMatchesDeployExact=true`)**, **Live HTTP Security Probes `8/8 PASS`**, **Load Test `150/150` (`101.63 req/s`, `0` 5xx)** va **7/7 khung nhin Headless Chrome CDP (`0px` tran ngang)**.

---

## 1. Nguyen Nhan Goc Re Da Khac Phuc (`836b3179 → 93317fe4`)

1. **Ho `X-Stock-Depleted` tren cac luong `Platform Wallet OFF` & Webhook:**
   - `POST /api/seller-orders/multi` nam trong `isOrderCheckoutPath` (`15s` coalesce) nhung khong tra `X-Stock-Depleted` khi vua reserve mon/ma cuoi.
   - `pay-core.ts` chay N+1 query va khong xet `fulfillment_mode = 'MANUAL_SERVICE'` (dung `stock_quantity`, khong luu trong `seller_codes`).
   - Webhook 4 cong truc tiep (`SePay`, `MoMo`, `Crypto`, `Alipay`, gom don Affiliate chi moi claim `IN_STOCK` o buoc thanh toan xong + `DELIVER_ORDER` ngoai le Crypto/Alipay) va `webhooks/sepay.ts` bi `p.startsWith('/api/webhooks/')` loai tru o `_worker.ts` nen khong tu dong bo epoch khi het hang.
   - `POST /api/seller-orders/multi/:id/verify-sepay` nam ngoai `isOrderCheckoutPath` nhung khop prefix `'/api/seller-orders'`, khien ca luot polling `matched: false` cung bi ep ghi tang `catalog_epoch` xuong D1.
2. **Thieu Trailing Flush & Lazy Flush tren `orderEpochCoalesceByDb`:**
   - Luot don cuoi bi gop trong cua so `15s` khong tu xa neu luu luong dung han sau do; dong thoi Lazy Flush dat trong `getCatalogEpoch(readDb)` can ghi dung Primary `env.DB` thay vi phien `first-unconstrained` va chong stampede nhieu reader dong thoi.

---

## 2. Danh Sach Tep Da Sua (`17` tep `+871 / -102` dong)

| Nhom | Tep | Thay doi chinh |
| :--- | :--- | :--- |
| **Read Replica & Epoch Core** | [`functions/services/d1_read_replica_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_read_replica_service.ts) | Xuat `resolvePrimaryDb(db)` tu `sessionToParentDb` de moi lenh Lazy Flush luon ghi xuong Primary `env.DB`. |
| **Cache & Depletion Check** | [`functions/services/cache_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/cache_service.ts) | Bo sung Trailing Flush (`ctx.waitUntil`, `clearTrailingTimer`, `timerGeneration`, `.unref()` khi `remainingMs > 1_000`), Lazy Flush single-flight `inFlightFlush`, `verify-sepay` vao `isOrderCheckoutPath`, loai `gateway-init` khoi `shouldBumpCatalogEpoch`, va viet helper batch `checkAnyProductStockDepleted` ho tro du `physical`, `MANUAL_SERVICE`, `AUTO_VAULT` & `origin_product_id` Affiliate. |
| **Edge Gate & Checkout** | [`functions/_worker.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts), [`multi.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi.ts), [`pay-core.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts), [`verify-sepay.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/%5Bid%5D/verify-sepay.ts) | `_worker.ts` bo qua hook khi co `X-Epoch-Skip === '1'`; `multi.ts` & `pay-core.ts` gan `X-Stock-Depleted` qua helper chung (khu N+1 & va `MANUAL_SERVICE`); `verify-sepay.ts` tra `X-Epoch-Skip: '1'` khi `pendingRows=0` hoac `!newlySettledAny`. |
| **Settlement & Webhooks** | [`seller_sepay_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_sepay_service.ts), [`seller_gateway_shared.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_gateway_shared.ts), [`seller_momo_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_momo_service.ts), [`seller_crypto_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_crypto_service.ts), [`seller_alipay_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_alipay_service.ts), [`webhooks/sepay.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/sepay.ts), [`webhooks/{sepay,momo,crypto,alipay}/seller/[sellerId].ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/sepay/seller/%5BsellerId%5D.ts) | Chuyen `ctx` xuong `bumpCatalogEpochCoalesced` tai 4 webhook truc tiep shop (ca nhanh `DELIVER_ORDER` Crypto/Alipay), `inventory_codes` cho `orders` va `checkAnyProductStockDepleted` cho `seller_orders` tren `webhooks/sepay.ts` (giu nguyen plain-text `'success'`/`'failure'` cho `ALIPAY_CN`). |
| **Suite `#83`** | [`scripts/tests/test_high_traffic_resilience.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_high_traffic_resilience.ts) | Bo sung 4 kich ban moi (`10 → 14/14 checks`) tren `createProdSchemaD1Harness` va mock `withSession`. |

---

## 3. Ket Qua Kiem Chung & Bang Chung Trong Repo (`93317fe4`)

| Hang muc | Ket qua do thuc te | Tep bang chung |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree (`DIRTY_FILES=0`)** | **10/10 PASS (`0` skipped)** | [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json), [`docs/release_metrics_93317fe4.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_metrics_93317fe4.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1=0`, **`tscPass2=1,450 <= 1,450`** (`checkedChangedTsFiles=33`, `perFileDiffZeroPassed=true`) | [`docs/tsc_ratchet_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_ratchet_93317fe4.log) |
| **Bo Kiem Thu Tu Dong (`npm test`)** | **83/83 unit suites (`474` `✅` + `22` `✓` = `496` pass markers, `0` failed; `Suite #83` `14/14`) + 2 E2E Wrangler** (`test:e2e-wrangler-messages` `14/14`, `test:e2e-wrangler-trust` `PASS`) | [`docs/test_suite_full.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_suite_full.log) |
| **Lean Budget & Manifest Parity** | `leanMatchesDeployExact=true`; `AdminApp-B7k7L19g.js = 257.12 KiB` (`margin=342.88 KiB`), `_worker.js = 7.99 MiB (8,380,969 B <= 10 MB)`, `dist = 2,601 files / 75.07 MiB` | [`docs/lean_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_check.log) |
| **Rule 10, i18n, Locale Parity & Log Hygiene** | `check:rule10=0`, `check:i18n=0` (`96/96` files), `localeParity=6,470/6,470 × 6`, `checked=280, failed=0, hygieneChecked=20` | [`docs/log_hygiene_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/log_hygiene_93317fe4.log) |
| **Dual-Pages Deploy & D1 `92/92`** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE/POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0`, Shop `89acf9b8`, Admin `36b2967b` | [`docs/deploy_all_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_93317fe4.log) |
| **Live HTTP Security Probes & Policy Links** | **Live HTTP Security Probes `PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `SHOP_X_BUILD_ID=93317fe4`, `ADMIN_X_BUILD_ID=93317fe4`, `LIVE_SECURITY_PROBES_EXIT=0`)**; Policy & Sitemap `36/36 HTTP 200` (`14/14` URL); `/api/health=200`; `/api/sync-lite` `200` + `If-None-Match` `304` *(ghi chu `verify_pages_release_93317fe4.log` `EXIT=1` chi do L36 cat 7 ky tu `93317fe` vs `93317fe4`)* | [`docs/live_security_probes_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/live_security_probes_93317fe4.log), [`docs/verify_policy_links_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/verify_policy_links_93317fe4.log), [`docs/verify_pages_release_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/verify_pages_release_93317fe4.log) |
| **Read-Only Live Load Test (`30×150`)** | `100` `200` + `50` `304`, `0` `5xx`, `0` network error, **`101.63 req/s`**, `p50=84.8ms`, `p95=617.2ms`, `p99=758.7ms` | [`docs/load_test_pha1_v2_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/load_test_pha1_v2_93317fe4.log) |
| **Visual QA Truc Quan Trinh Duyet** | **7/7 PASS** qua Headless Chrome CDP (`chrome-devtools` MCP khong gan trong phien, `GEMINI.md §1`) tren `1366×768` & `390×844` (`/`, `/vi/`, `/en/`, Admin, F5 `/vi/store`): `overflowPx=0`, `brokenImagesCount=0`, `consoleErrorsCount=0`, `pageErrorsCount=0`, `STRAY_QA_CHROME=0`, `7` anh WebP (`18.1–84.4 KB <= 350 KB`) | [`docs/visual_qa_pha1_v2_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_qa_pha1_v2_93317fe4.log), [`docs/visual_evidence/pha1_v2_stock_flush_15_12/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/pha1_v2_stock_flush_15_12/) |

---

## 4. Lenh Khoi Phuc (`Rollback`)

- Hoan tac code: `git revert 93317fe4 && npm run deploy:all` (`0` thay doi schema D1 nen khong can rollback migration).
