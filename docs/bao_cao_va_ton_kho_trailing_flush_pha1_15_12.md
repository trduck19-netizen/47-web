# Báo Cáo Triển Khai Pha 1 v2: Vá Lỗ Hổng Tồn Kho (`Wallet OFF`) + Trailing/Lazy Flush + `X-Epoch-Skip` — SHA `93317fe4` (15/12/2026)

> **Tóm tắt nhanh:** Hoàn tất triển khai và phát hành bản hiệu đính **v2** cho Pha 1 Chịu tải cao (`$0`) theo đánh giá kỹ thuật tại [`docs/danh_gia_ke_hoach_va_lo_hong_ton_kho_pha1_15_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/danh_gia_ke_hoach_va_lo_hong_ton_kho_pha1_15_12.md) đồng thời hoàn tất dọn sạch working tree (`Mẫu 0` -> `DIRTY_FILES=0` qua commit `836b3179`). Bản phát hành đạt **10/10 cổng clean-worktree (`93317fe4`, `0` skipped)**, **83/83 unit suites (`496` pass markers, `Suite #83` `14/14`) + 2 E2E Wrangler scripts**, **`tscPass1 = 0` / `tscPass2 = 1,450 <= 1,450`**, **deploy đồng bộ `universal-mall-shop` & `admin-universal-mall` (`DEPLOY_ALL_EXIT=0`, `DIST_MANIFEST_VERIFIED=true`, `leanMatchesDeployExact=true`)**, **Live HTTP Security Probes `8/8 PASS`**, **Load Test `150/150` (`101.63 req/s`, `0` 5xx)** và **7/7 khung nhìn Headless Chrome CDP (`0px` tràn ngang)**.

---

## 1. Nguyên Nhân Gốc Rễ Đã Khắc Phục (`836b3179 → 93317fe4`)

1. **Hở `X-Stock-Depleted` trên các luồng `Platform Wallet OFF` & Webhook:**
   - `POST /api/seller-orders/multi` nằm trong `isOrderCheckoutPath` (`15s` coalesce) nhưng không trả `X-Stock-Depleted` khi vừa reserve món/mã cuối.
   - `pay-core.ts` chạy N+1 query và không xét `fulfillment_mode = 'MANUAL_SERVICE'` (dùng `stock_quantity`, không lưu trong `seller_codes`).
   - Webhook 4 cổng trực tiếp (`SePay`, `MoMo`, `Crypto`, `Alipay`, gồm đơn Affiliate chỉ mới claim `IN_STOCK` ở bước thanh toán xong + `DELIVER_ORDER` ngoại lệ Crypto/Alipay) và `webhooks/sepay.ts` bị `p.startsWith('/api/webhooks/')` loại trừ ở `_worker.ts` nên không tự đồng bộ epoch khi hết hàng.
   - `POST /api/seller-orders/multi/:id/verify-sepay` nằm ngoài `isOrderCheckoutPath` nhưng khớp prefix `'/api/seller-orders'`, khiến cả lượt polling `matched: false` cũng bị ép ghi tăng `catalog_epoch` xuống D1.
2. **Thiếu Trailing Flush & Lazy Flush trên `orderEpochCoalesceByDb`:**
   - Lượt đơn cuối bị gộp trong cửa sổ `15s` không tự xả nếu lưu lượng dừng hẳn sau đó; đồng thời Lazy Flush đặt trong `getCatalogEpoch(readDb)` cần ghi đúng Primary `env.DB` thay vì phiên `first-unconstrained` và chống stampede nhiều reader đồng thời.

---

## 2. Danh Sách Tệp Đã Sửa (`17` tệp `+871 / -102` dòng)

| Nhóm | Tệp | Thay đổi chính |
| :--- | :--- | :--- |
| **Read Replica & Epoch Core** | [`functions/services/d1_read_replica_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_read_replica_service.ts) | Xuất `resolvePrimaryDb(db)` từ `sessionToParentDb` để mọi lệnh Lazy Flush luôn ghi xuống Primary `env.DB`. |
| **Cache & Depletion Check** | [`functions/services/cache_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/cache_service.ts) | Bổ sung Trailing Flush (`ctx.waitUntil`, `clearTrailingTimer`, `timerGeneration`, `.unref()` khi `remainingMs > 1_000`), Lazy Flush single-flight `inFlightFlush`, `verify-sepay` vào `isOrderCheckoutPath`, loại `gateway-init` khỏi `shouldBumpCatalogEpoch`, và viết helper batch `checkAnyProductStockDepleted` hỗ trợ đủ `physical`, `MANUAL_SERVICE`, `AUTO_VAULT` & `origin_product_id` Affiliate. |
| **Edge Gate & Checkout** | [`functions/_worker.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts), [`multi.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi.ts), [`pay-core.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/%5Bid%5D/pay-core.ts), [`verify-sepay.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller-orders/multi/%5Bid%5D/verify-sepay.ts) | `_worker.ts` bỏ qua hook khi có `X-Epoch-Skip === '1'`; `multi.ts` & `pay-core.ts` gắn `X-Stock-Depleted` qua helper chung (khử N+1 & vá `MANUAL_SERVICE`); `verify-sepay.ts` trả `X-Epoch-Skip: '1'` khi `pendingRows=0` hoặc `!newlySettledAny`. |
| **Settlement & Webhooks** | [`seller_sepay_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_sepay_service.ts), [`seller_gateway_shared.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_gateway_shared.ts), [`seller_momo_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_momo_service.ts), [`seller_crypto_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_crypto_service.ts), [`seller_alipay_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_alipay_service.ts), [`webhooks/sepay.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/sepay.ts), [`webhooks/{sepay,momo,crypto,alipay}/seller/[sellerId].ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/webhooks/sepay/seller/%5BsellerId%5D.ts) | Chuyển `ctx` xuống `bumpCatalogEpochCoalesced` tại 4 webhook trực tiếp shop (cả nhánh `DELIVER_ORDER` Crypto/Alipay), `inventory_codes` cho `orders` và `checkAnyProductStockDepleted` cho `seller_orders` trên `webhooks/sepay.ts` (giữ nguyên plain-text `'success'`/`'failure'` cho `ALIPAY_CN`). |
| **Suite `#83`** | [`scripts/tests/test_high_traffic_resilience.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_high_traffic_resilience.ts) | Bổ sung 4 kịch bản mới (`10 → 14/14 checks`) trên `createProdSchemaD1Harness` và mock `withSession`. |

---

## 3. Kết Quả Kiểm Chứng & Bằng Chứng Trong Repo (`93317fe4`)

| Hạng mục | Kết quả đo thực tế | Tệp bằng chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree (`DIRTY_FILES=0`)** | **10/10 PASS (`0` skipped)** | [`docs/release_verification_summary.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_verification_summary.json), [`docs/release_metrics_93317fe4.json`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/release_metrics_93317fe4.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1=0`, **`tscPass2=1,450 <= 1,450`** (`checkedChangedTsFiles=33`, `perFileDiffZeroPassed=true`) | [`docs/tsc_ratchet_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_ratchet_93317fe4.log) |
| **Bộ Kiểm Thử Tự Động (`npm test`)** | **83/83 unit suites (`474` `✅` + `22` `✓` = `496` pass markers, `0` failed; `Suite #83` `14/14`) + 2 E2E Wrangler** (`test:e2e-wrangler-messages` `14/14`, `test:e2e-wrangler-trust` `PASS`) | [`docs/test_suite_full.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_suite_full.log) |
| **Lean Budget & Manifest Parity** | `leanMatchesDeployExact=true`; `AdminApp-B7k7L19g.js = 257.12 KiB` (`margin=342.88 KiB`), `_worker.js = 7.99 MiB (8,380,969 B <= 10 MB)`, `dist = 2,601 files / 75.07 MiB` | [`docs/lean_check.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_check.log) |
| **Rule 10, i18n, Locale Parity & Log Hygiene** | `check:rule10=0`, `check:i18n=0` (`96/96` files), `localeParity=6,470/6,470 × 6`, `checked=280, failed=0, hygieneChecked=20` | [`docs/log_hygiene_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/log_hygiene_93317fe4.log) |
| **Dual-Pages Deploy & D1 `92/92`** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE/POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0`, Shop `89acf9b8`, Admin `36b2967b` | [`docs/deploy_all_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all_93317fe4.log) |
| **Live HTTP Security Probes & Policy Links** | **Live HTTP Security Probes `PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `SHOP_X_BUILD_ID=93317fe4`, `ADMIN_X_BUILD_ID=93317fe4`, `LIVE_SECURITY_PROBES_EXIT=0`)**; Policy & Sitemap `36/36 HTTP 200` (`14/14` URL); `/api/health=200`; `/api/sync-lite` `200` + `If-None-Match` `304` *(ghi chú `verify_pages_release_93317fe4.log` `EXIT=1` chỉ do L36 cắt 7 ký tự `93317fe` vs `93317fe4`)* | [`docs/live_security_probes_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/live_security_probes_93317fe4.log), [`docs/verify_policy_links_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/verify_policy_links_93317fe4.log), [`docs/verify_pages_release_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/verify_pages_release_93317fe4.log) |
| **Read-Only Live Load Test (`30×150`)** | `100` `200` + `50` `304`, `0` `5xx`, `0` network error, **`101.63 req/s`**, `p50=84.8ms`, `p95=617.2ms`, `p99=758.7ms` | [`docs/load_test_pha1_v2_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/load_test_pha1_v2_93317fe4.log) |
| **Visual QA Trực Quan Trình Duyệt** | **7/7 PASS** qua Headless Chrome CDP (`chrome-devtools` MCP không gắn trong phiên, `GEMINI.md §1`) trên `1366×768` & `390×844` (`/`, `/vi/`, `/en/`, Admin, F5 `/vi/store`): `overflowPx=0`, `brokenImagesCount=0`, `consoleErrorsCount=0`, `pageErrorsCount=0`, `STRAY_QA_CHROME=0`, `7` ảnh WebP (`18.1–84.4 KB <= 350 KB`) | [`docs/visual_qa_pha1_v2_93317fe4.log`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_qa_pha1_v2_93317fe4.log), [`docs/visual_evidence/pha1_v2_stock_flush_15_12/`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/pha1_v2_stock_flush_15_12/) |

---

## 4. Lệnh Khôi Phục (`Rollback`)

- Hoàn tác code: `git revert 93317fe4 && npm run deploy:all` (`0` thay đổi schema D1 nên không cần rollback migration).
