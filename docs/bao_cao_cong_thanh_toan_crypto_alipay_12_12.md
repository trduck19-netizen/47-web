# Báo Cáo Triển Khai Cổng Thanh Toán Trực Tiếp Crypto & Alipay Cho Người Bán (Migration `0091`, Zero-Custody & SHA `0a7fadb`)

- **Ngày hoàn tất**: `12/12/2026` (UTC `2026-12-12T14:42Z`)
- **Commit code sản xuất**: `0a7fadb` (`0a7fadb33361213b1af5e444155c91fd04f0602d`, chuỗi commit trên `main`: `3aa9601` → `bb53c24` → `f61de57` → `0a7fadb`)
- **Cloudflare Pages Deployments (`DIST_MANIFEST_VERIFIED=true`, Digest `6c2f720c4e865ebfa9d81a06d94e843353c6056bb8d179f17d41f0b4b9520899`)**:
  - **Client Storefront (`universal-mall-shop`)**: `https://ce5891c6.universal-mall-shop.pages.dev` (`https://universal-mall-shop.pages.dev`, `DEPLOY_SHOP_UPLOADED=134`, `X-Build-Id=0a7fadb`)
  - **Admin Console (`admin-universal-mall`)**: `https://58a8240a.admin-universal-mall.pages.dev` (`https://admin-universal-mall.pages.dev`, `DEPLOY_ADMIN_UPLOADED=134`, `X-Build-Id=0a7fadb`)
- **CSDL D1 (`47webdanganh`)**: Đã áp dụng Migration `0091_seller_crypto_and_alipay_gateways.sql` (`91/91`, `gw_0091_tables=6/6`, `gw_0091_idx=6/6`, `D1_MIGRATE_VERIFY_EXIT=0`; bảo toàn `4` gian hàng `ACTIVE`, `platform_wallet_enabled = false` và `wcg_fx_rates_v1`).
- **Tài liệu metrics máy trích xuất**: [`docs/release_metrics_0a7fadb.json`](release_metrics_0a7fadb.json), [`docs/release_verification_summary.json`](release_verification_summary.json)

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Triển Khai

1. **Mục tiêu & Kiến trúc Zero-Custody cho Cổng Quốc Tế Người Bán**:
   - Khi Ví Sàn đang tắt (`platform_wallet_enabled = false` từ Migration `0090`), sàn cần bổ sung kênh thanh toán trực tiếp cho người bán ngoài nội địa gồm **Crypto** (`NOWPAYMENTS`, `BINANCE_PAY`, `DIRECT_CRYPTO` TTL 30 phút) và **Alipay** (`ALIPAY_CN` RSA2, `ANTOM`, `STRIPE_ALIPAY`), đồng thời giữ tiền chảy thẳng về tài khoản người bán (`available_balance_core = 0`, không lưu giữ hộ trên sàn).
   - Yêu cầu tỷ giá `wcg_fx_rates_v1` có biên an toàn (`FX_RATE_OUT_OF_BOUNDS`), mã hóa bí mật cấu hình bằng `MARKETPLACE_CODE_KEY` (fail-closed `500`), xác thực chữ ký Web Crypto (`crypto.subtle` HMAC-SHA512, RSA-SHA512/RSA2, Stripe-Signature HMAC-SHA256 + `>300s` replay), chống spam ghi D1 từ webhook giả mạo (`d1_billing_guard_service`), kích hoạt vòng đời `DORMANT → TRIAL` khi cấu hình cổng thanh toán hợp lệ đầu tiên, và giữ nghiêm vùng cấm (`GEMINI.md`, `apps/scamer/**`, `functions/services/cart_service.ts`, `0` gói npm mới).
2. **Các điểm nối & 4 phát hiện kiểm toán được đóng triệt để (`f61de57` → `0a7fadb`)**:
   - `gateway-init.ts` khớp lại tên cột SQL thật của `0091` (`amount_usd_cents`, `fx_rate_vnd_per_usd`); `PUT /api/seller/crypto` khi đổi nhà cung cấp (`switchedProvider`) xóa sạch bí mật provider cũ tránh rò cấu hình chéo; `stores/[slug]/index.ts`, `d1_service.ts`, `sync-lite.ts`, `escrow_service.ts`, `order_refund_service.ts`, `order_status_service.ts`, `pay_core_reaper_service.ts`, `user_ai_api_service.ts`, `resolve-report.ts` & `fulfillmentAndEscrowPolicy.ts` hỗ trợ đầy đủ `DIRECT_CRYPTO` / `DIRECT_ALIPAY`.
   - Khắc phục 4 phát hiện của `@gw-verifier` (`#178`) tại `0a7fadb`:
     1. `AdminAlipayGatewayPanel.tsx` và `SellerAlipayPanel.tsx` đọc `tx.paid_minor_units ?? tx.paid_minor`.
     2. `ProductCheckoutModal.tsx`, `CartDrawerModal.tsx`, `multi.ts`, `multi/[id].ts` đồng nhất công thức trần FX (`Math.ceil((cleanVnd * 100 * (10000 + spreadBps)) / (baseRate * 10000))`) và truyền/hiển thị `alipay_settlement_currency` (`USD`/`CNY`).
     3. Trích xuất helper dùng chung `resolveDirectGatewayExceptionTransaction` trong `seller_gateway_shared.ts` (được `seller_crypto_service.ts` và `seller_alipay_service.ts` gọi) kèm cặp rào `db.batch()` `json('{"bad_invariant')` đầu/cuối (`409 CONCURRENT_RESOLUTION_CONFLICT`), CAS `MARK_REFUNDED`, hạ `pending_manual_code = 0` và đồng bộ `seller_parent_orders.status`.
     4. Căn chỉnh danh sách coin Checkout (`USDTTRC20`, `USDTBEP20`, `USDTSOL`, `USDC`, `BTC`; giữ `USDT` trên `SellerCryptoPanel.tsx` cho Binance Pay).

---

## 2. Danh Sách Tệp Đã Sửa & Tạo Mới

### A. Migration D1, Services & API Endpoints
- [`functions/migrations/0091_seller_crypto_and_alipay_gateways.sql`](../functions/migrations/0091_seller_crypto_and_alipay_gateways.sql) *(Tạo mới)* — tạo `6` bảng (`seller_crypto_config`, `seller_crypto_payment_sessions`, `seller_crypto_transactions`, `seller_alipay_config`, `seller_alipay_payment_sessions`, `seller_alipay_transactions`) và `6` index, chèn khóa mặc định `wcg_fx_rates_v1` & dấu mốc `0091`.
- [`functions/services/fx_rate_service.ts`](../functions/services/fx_rate_service.ts), [`functions/services/seller_crypto_service.ts`](../functions/services/seller_crypto_service.ts), [`functions/services/seller_alipay_service.ts`](../functions/services/seller_alipay_service.ts), [`functions/services/seller_gateway_shared.ts`](../functions/services/seller_gateway_shared.ts), [`functions/services/d1_billing_guard_service.ts`](../functions/services/d1_billing_guard_service.ts) *(Tạo mới)*.
- Seam services & worker: [`functions/_worker.ts`](../functions/_worker.ts), [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`functions/services/escrow_service.ts`](../functions/services/escrow_service.ts), [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts), [`functions/services/order_refund_service.ts`](../functions/services/order_refund_service.ts), [`functions/services/order_status_service.ts`](../functions/services/order_status_service.ts), [`functions/services/pay_core_reaper_service.ts`](../functions/services/pay_core_reaper_service.ts), [`functions/services/user_ai_api_service.ts`](../functions/services/user_ai_api_service.ts).
- API Routes:
  - Seller Crypto & Alipay: `functions/api/seller/crypto/{index,test-connection,transactions}.ts`, `functions/api/seller/alipay/{index,test-connection,transactions}.ts`.
  - Admin Crypto & Alipay: `functions/api/admin/seller-crypto/index.ts`, `functions/api/admin/seller-alipay/index.ts`, [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts).
  - Webhooks & Checkout Seams: `functions/api/webhooks/crypto/seller/[sellerId].ts`, `functions/api/webhooks/alipay/seller/[sellerId].ts`, `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/multi/[id].ts`, `functions/api/seller-orders/multi/[id]/gateway-init.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts`, `functions/api/seller/orders/[id]/resolve-report.ts`, `functions/api/stores/[slug]/index.ts`, `functions/api/sync-lite.ts`.

### B. Lazy Admin/Seller Panels, Checkout UI & Đa Ngôn Ngữ (`6/6`)
- Admin lazy panels: [`src/admin/modules/AdminCryptoGatewayPanel.tsx`](../src/admin/modules/AdminCryptoGatewayPanel.tsx), [`src/admin/modules/AdminAlipayGatewayPanel.tsx`](../src/admin/modules/AdminAlipayGatewayPanel.tsx), [`src/admin/modules/SellerSepayGatewayModule.tsx`](../src/admin/modules/SellerSepayGatewayModule.tsx), [`src/admin/AdminApp.tsx`](../src/admin/AdminApp.tsx).
- Seller lazy panels: [`src/components/seller/SellerCryptoPanel.tsx`](../src/components/seller/SellerCryptoPanel.tsx), [`src/components/seller/SellerAlipayPanel.tsx`](../src/components/seller/SellerAlipayPanel.tsx), [`src/components/seller/SellerSepayManager.tsx`](../src/components/seller/SellerSepayManager.tsx), [`src/components/seller/SellerCenterView.tsx`](../src/components/seller/SellerCenterView.tsx).
- Storefront Checkout & Policy: [`src/components/ProductCheckoutModal.tsx`](../src/components/ProductCheckoutModal.tsx), [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx), [`src/utils/fulfillmentAndEscrowPolicy.ts`](../src/utils/fulfillmentAndEscrowPolicy.ts).
- Locales & i18n guard: `src/locales/{en,vi,zh,th,lo,ru}.json` (`6,354` khóa lá đối xứng `6/6` ngôn ngữ) và [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (`95` file UI).

### C. Bộ Kiểm Thử Suite `#79`
- [`scripts/tests/test_seller_crypto_and_alipay_gateways.ts`](../scripts/tests/test_seller_crypto_and_alipay_gateways.ts) *(Tạo mới, `12/12` checks PASS)* & [`package.json`](../package.json) (`test:seller-crypto-alipay` trong `npm test` `79/79`).

---

## 3. Kiểm Thử Đã Chạy & Phạm Vi

| Hạng mục kiểm thử | Lệnh / Công cụ thực thi | Phạm vi & Điều kiện | Kết quả |
| :--- | :--- | :--- | :--- |
| **10-Gate Clean Worktree** | `node scripts/run-release-verification.mjs --clean-worktree --ratchet --export-dist=dist --manifest-out=.verified-dist-manifest.json` | Clean detached worktree tại `0a7fadb` (`dirtyFiles=0`) | **10/10 PASS** (`0` skipped) |
| **TSC Pass 1 & Pass 2 Ratchet** | Gate `1/10` & `2/10` (`run-tsc-ratchet.mjs`) | `82` tệp TS/TSX thay đổi từ `b404318` | **PASS** (`Pass1=0`, `Pass2=1,543/1,543`, `perFileDiffZeroPassed=true`) |
| **i18n, Parity, Rule 10, Lean** | `check:i18n`, `check-locale-parity`, `check:rule10`, `check:lean` | `95` file UI, `6/6` locale (`6,354` lá), `2,601` file `dist/` | **PASS** (`0` vi phạm, `AdminApp=257.03 KiB`, `th=613.70 KiB`, `_worker.js=7.88 MiB`) |
| **Full Regression & Suite `#79`** | `npm.cmd test` (`79/79` suites, gồm Suite `#79` `12/12`) | `node:sqlite` (`schema/d1_prod_schema.sql` kèm `0091`) + Web Crypto thật + Wrangler E2E | **79/79 PASS** (`465` pass markers: `443 ✅ + 22 ✓`, `0` fail) |
| **Cart Risk, Report & UTF-8 Logs** | Gate `8/10`, `9/10`, `10/10` + `check:log-hygiene` | Chromium fixture + kiểm toán báo cáo + UTF-8 no-BOM (`249` gate / `251` deploy) | **PASS** (`0` fail) |
| **D1 Live Migration `0091`** | `verify-and-apply-d1-migrations.mjs --remote` + read-only D1 check | Live D1 `47webdanganh` | **PASS** (`91/91`, `gw_0091_tables=6/6`, `gw_0091_idx=6/6`, `active_sellers=4`, `platform_wallet_enabled=0`) |
| **Dual Pages Deploy & Live Probes** | `deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`, `verify-pages-release.mjs 0a7fadb`, `verify-policy-links.mjs`, `run-live-security-probes.mjs 0a7fadb`, `curl.exe` | Live Cloudflare Pages `universal-mall-shop` & `admin-universal-mall` (`X-Build-Id=0a7fadb`) | **PASS** (`SHOP=134`, `ADMIN=134`, `36/36` policy `200`, `8/8` probes, gateway probes `0` fail) |
| **Live Browser Visual QA (CDP)** | Headless Chrome CDP (`1366×768` & `390×844`) trên `/`, `/vi/`, `/zh/` + Admin Portal | Dự phòng theo `GEMINI.md §1` vì `chrome-devtools` MCP chưa gắn vào phiên worker swarm | **7/7 PASS** (`overflowPx=0`, `brokenImgs=0`, `errs=0`, `net4xx5xx=0`, `F5` reload giữ đúng ngôn ngữ) |

---

## 4. Kết Quả Thực Tế Đã Đo Đạc (Zero Manual Copy)

1. **Số liệu trích xuất từ [`docs/release_metrics_0a7fadb.json`](release_metrics_0a7fadb.json) & [`docs/release_verification_summary.json`](release_verification_summary.json)**:
   - `sha`: `0a7fadb` | `cleanWorktree`: `true` | `dirtyFiles`: `0` | `leanMatchesDeployExact`: `true`
   - `tscPass1Exit`: `0` | `tscPass2Errors`: `1543` (`effectiveMaxTotal=1543`, `tscPass2Baseline=1601`, `perFileDiffZeroPassed=true`, `checkedChangedTsFiles=82`, `perFileRegressions=[]`)
   - `suitesExecuted`: `79` (`checkmarksPassed=443`, `subCheckmarksPassed=22`, `totalPassMarkers=465`, `checkmarksFailed=0`)
   - `trackedChunks`: `index-96pWooB0.js` (`177,428 B` / `173.27 KiB`), `AdminApp-CHrw6J2D.js` (`263,195 B` / `257.03 KiB`, margin `342.97 KiB` < `600 KiB`), `locale-vi-DfqfAIx_.js` (`352.54 KiB`), `locale-en-DtMMcivt.js` (`295.59 KiB`), `zh-B9JtQDDc.js` (`292.39 KiB`), `lo-B5GL_Hnx.js` (`587.39 KiB`), `th-BAU4ex-k.js` (`628,425 B` / `613.7 KiB` < `650 KB`), `ru-DjWu-vuy.js` (`506.69 KiB`), `_worker.js` (`8,263,198 B` / `7.88 MiB` <= `10 MiB`), `dist` (`2,601` files / `78,470,237 B` / `74.84 MiB`).
   - `deploySummary`: `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true`, `manifestDigest=6c2f720c4e865ebfa9d81a06d94e843353c6056bb8d179f17d41f0b4b9520899`, `shopUploaded=134`, `adminUploaded=134`, `DIRTY_POST=0`, `exitCode=0` ([`docs/deploy_all_0a7fadb.log`](deploy_all_0a7fadb.log)).
2. **Kết quả Live D1 `91/91`, HTTP & Security Probes**:
   - D1 `47webdanganh`: `schema_migrations total=91`, `has_0091=true`, `gw_0091_tables=6/6`, `gw_0091_idx=6/6`, `has_0091_state=true`, `D1_MIGRATE_VERIFY_EXIT=0`; truy vấn chỉ đọc sau migration xác nhận `active_sellers = 4`, `platform_wallet_enabled = 0`, `wcg_fx_rates_v1 = {"vnd_per_usd":25500,"vnd_per_cny":3550,"fx_spread_pct":0.5}`.
   - [`docs/verify_pages_release_0a7fadb.log`](verify_pages_release_0a7fadb.log): `PRODUCTION_VERIFY_EXIT=0`, `EXPECTED_BUILD_ID=0a7fadb`, `shop_d1_ms_min=0, max=11 [11, 0, 0, 0, 0]`, `admin_d1_ms_min=0, max=8 [8, 0, 0, 0, 0]`, `queue_worker_health=200`.
   - [`docs/verify_policy_links_0a7fadb.log`](verify_policy_links_0a7fadb.log): `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml HTTP 200 — 14/14 policy URLs present`, `0` BCT badge giả.
   - Live HTTP Security Probes ([`docs/live_security_probes_0a7fadb.log`](live_security_probes_0a7fadb.log)): `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`, `SHOP_X_BUILD_ID=0a7fadb`, `ADMIN_X_BUILD_ID=0a7fadb`.
   - Live Gateway Probes ([`docs/live_gateway_probes_0a7fadb.log`](live_gateway_probes_0a7fadb.log)): `GET /api/webhooks/crypto/seller/test_check` (`200 ready`), `GET /api/webhooks/alipay/seller/test_check` (`200 ready`), unsigned `POST` cả 2 endpoint (`404`, không `500`), unauth `GET /api/admin/seller-crypto` & `/api/admin/seller-alipay` trên cả 2 miền (`401`), `LIVE_GATEWAY_PROBES_EXIT=0`.
3. **Kết quả Live Headless Chrome CDP & Bằng Chứng WebP ([`docs/visual_qa_cdp_crypto_alipay_0a7fadb.log`](visual_qa_cdp_crypto_alipay_0a7fadb.log), [`docs/visual_evidence/crypto_alipay_12_12/`](visual_evidence/crypto_alipay_12_12/))**:
   - *Công bố công cụ dự phòng (`GEMINI.md §1`)*: `chrome-devtools` MCP không khả dụng trong phiên worker swarm nên kiểm chứng trực quan thực hiện qua Headless Chrome CDP (`chromium/chrome`) trực tiếp.
   - `7/7` khung hình đạt chuẩn (`overflowPx=0`, `brokenImgs=0`, `errs=0`, `net4xx5xx=0`, kiểm tra `F5` reload giữ nguyên ngôn ngữ trên `/en/` & `/vi/`):
     - `shop_en_desktop_1366x768.webp` (`73,230 B`, `lang=en`, `0/12` ảnh vỡ)
     - `shop_en_mobile_390x844.webp` (`36,866 B`, `lang=en`, `0/12` ảnh vỡ)
     - `shop_vi_desktop_1366x768.webp` (`75,390 B`, `lang=vi`, `0/12` ảnh vỡ)
     - `shop_vi_mobile_390x844.webp` (`37,882 B`, `lang=vi`, `0/12` ảnh vỡ)
     - `shop_zh_desktop_1366x768.webp` (`64,224 B`, `lang=zh`, `0/12` ảnh vỡ)
     - `shop_zh_mobile_390x844.webp` (`34,832 B`, `lang=zh`, `0/12` ảnh vỡ)
     - `admin_portal_desktop_1366x768.webp` (`18,520 B`, `lang=en`, `0/0` ảnh vỡ, form đăng nhập Admin Console)

---

## 5. Commit ID

- **Track 1 (Backend, Migration `0091` & Services)**: `3aa9601` (`feat(gateways): add Migration 0091, FX service, Crypto & Alipay direct payment backend`)
- **Track 2 (Lazy Admin/Seller Panels, Checkout UI & 6-Lang Parity)**: `bb53c24` (`feat(gateways-ui): add lazy Admin/Seller Crypto & Alipay panels, Checkout UI & 6-lang parity`)
- **Track 4 Seam Integration & Suite `#79`**: `f61de57` (`feat(gateways): integrate Crypto & Alipay seams, fix session columns & add Suite #79`)
- **Sửa Lỗi Kiểm Toán `@gw-verifier` & Production Release SHA**: `0a7fadb` (`fix(gateways): resolve verifier audit findings (paid_minor_units, FX spread/USD, batch fences, Crypto coins)`)

---

## 6. Lệnh Khôi Phục (Rollback)

Nếu cần hoàn tác phần mã nguồn về `521633e` / `207c236` (lưu ý `0091` chỉ bổ sung bảng/cột và cấu hình mới không phá dữ liệu cũ, không xóa bảng D1 khi rollback code):

```powershell
git revert --no-edit 0a7fadb f61de57 bb53c24 3aa9601
npm.cmd run build
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs"
git push origin main
```
