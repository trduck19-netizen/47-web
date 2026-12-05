# Báo Cáo Đợt Phát Hành Hậu Kiểm Sau `a3f59aa` — Universal Mall (`05/12/2026`)

> **Commit phát hành live (Code & Tests)**: `66dfb63` (chuỗi commit: `ffeb329` → `66dfb63`, cây Git sạch `DIRTY=0` lúc build & deploy)
> **Môi trường Production đã xác minh live (`X-Build-Id: 66dfb63`)**:
> - Web Khách: `https://universal-mall-shop.pages.dev/` (preview: `https://dd1b2578.universal-mall-shop.pages.dev`)
> - Web Quản Trị: `https://admin-universal-mall.pages.dev/admin` (preview: `https://3a71d43e.admin-universal-mall.pages.dev`)
> **Phạm vi bất biến đã tuân thủ tuyệt đối**: `apps/scamer/**` = **`0` file thay đổi**; không xoay/thu hồi khóa API thật; không chèn giao dịch tài chính giả trên D1 production; giữ nguyên 6 HTML security headers, `/sync-bridge*` 1 CSP iframe, News `PUBLISHED`-only, 2 gói gian hàng thật (`1` & `2` mã `IN_STOCK`) và 18 tiện ích VS Phone (`ut_vs_*`).

---

## 1. Ghi Nhận Xác Nhận Của Chủ Sở Hữu (Owner Decisions — `05/12/2026`)

Chủ sở hữu đã chốt rõ ràng cả 3 điểm cần xác nhận trước khi thực thi (*"1, để sau toi chưa làm ngay. 2 Dọn. 3 Làm luôn bạn. Báo cáo ghi rõ là tôi xác nhận nhé."*):

| # | Hạng mục | Quyết định của Chủ sở hữu | Trạng thái thực tế |
|---|---|---|---|
| **1** | Cấp quyền `Account → D1 → Edit` hoặc thêm GitHub Secret `CLOUDFLARE_D1_API_TOKEN` cho CI `deploy-pages` | **Để sau — chưa làm ngay** (*Deferred by Owner*) | **Blocked / Deferred by Owner trên GitHub Actions**: Mã nguồn workflow, che bí mật, giữ mã lỗi `PIPESTATUS[0]` và upload log `if: always()` đã hoàn tất và pass test cô lập; tuy nhiên bước D1 trên GitHub Actions sẽ tiếp tục dừng an toàn trước bước upload Pages với lỗi Cloudflare `code: 7403` cho tới khi chủ sở hữu cấp quyền token. Bản live `66dfb63` đã được triển khai trực tiếp qua Wrangler OAuth cục bộ (`npm run deploy:all`, `DEPLOY_ALL_EXIT=0`). |
| **2** | Dọn dữ liệu test Muse còn sót trên D1 `47webdanganh` theo Rule 7 (`phone-test-0501` / `TEST_SOURCE_B`) | **Đã xác nhận dọn** (*Confirmed by Owner*) | **Hoàn tất 100% (`RULE7_CLEANUP_EXIT=0`)**: Đã xóa chính xác đúng `8` bản ghi test đã xác minh, hậu kiểm `0` bản ghi test tồn dư và `100%` dữ liệu thật nguyên vẹn (`docs/rule7_cleanup_muse_05_12.log`). |
| **3** | Bổ sung thao tác đánh dấu hết hạn đơn định danh có kiểm toán (`EXPIRE`) trong Scam Risk | **Đã duyệt làm ngay** (*Approved by Owner*) | **Đã phát hành live (`66dfb63`)**: Endpoint `POST /api/admin/scam-risk/expire-identifier` + modal song ngữ VI/EN trong `ScamRiskModule.tsx` (RBAC `SCAM_RISK_MANAGE`, bắt buộc lý do, ghi nhật ký `IDENTIFIER_EXPIRED_MANUAL`, tự recompute điểm shop liên kết, tuyệt đối không xóa cứng). |

---

## 2. Kết Quả Xử Lý Từng Hạng Mục (`P1.1–P1.3`, `P2.1–P2.4`)

### P1.1 — Cứng hóa cổng D1 trong CI/CD & minh bạch trạng thái `code: 7403`
- **Root Cause đã xác minh trực tiếp**: GitHub Check-Runs API trên job `145244942264` (`run 47391003718`) cảnh báo `CLOUDFLARE_D1_API_TOKEN is not configured separately; falling back to CLOUDFLARE_API_TOKEN`; kiểm tra chỉ-đọc `SELECT 1` với `CLOUDFLARE_API_TOKEN` xác nhận Cloudflare trả **`code: 7403`**.
- **Thay đổi đã áp dụng**:
  - `scripts/verify-and-apply-d1-migrations.mjs`: Bổ sung `redactSensitiveText()`, `extractWranglerErrorSummary()`, khối `try / catch / finally` luôn ghi tệp log kèm `D1_MIGRATE_VERIFY_EXIT=0|1` ngay cả khi lỗi sớm.
  - `.github/workflows/ci-deploy-pages.yml`: Chặn upload Pages qua `PIPESTATUS[0]` khi cổng D1 fail và thêm bước `if: always()` dùng `actions/upload-artifact@v4` tải lên log cổng D1 (`d1-schema-gate-logs-*`).
- **Kiểm chứng**: Test cô lập `P1.1a` & `P1.1b` PASS (`verify-and-apply-d1-migrations` trả mã khác `0`, ghi `D1_MIGRATE_VERIFY_EXIT=1`, không rò token); chạy live qua Wrangler OAuth: `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=73`, `has_0073=true`).
- **Trạng thái GitHub Actions**: **Blocked / Deferred by Owner** (chờ chủ sở hữu bổ sung quyền `Account → D1 → Edit` hoặc `CLOUDFLARE_D1_API_TOKEN`).

### P1.2 — Tách chỉ số tiền nạp ví: `totalCreditedCore` (`CORE`) vs `sepayReceivedVnd` (`VND`)
- **Root Cause**: Trong `functions/api/webhooks/sepay.ts`, nạp ví tự động chèn `wallet_transactions` với `id = 'TX-DEP-<transactionId>'`, `order_id = NULL`, đồng thời thanh toán đơn gian hàng cũng chèn `sepay_transactions(status='SUCCESS')`. Trên D1 production hiện có `0` `sepay_transactions` và `9` `wallet_transactions(DEPOSIT/COMPLETED)` tổng **`80.000 Core`**.
- **Thay đổi đã áp dụng**:
  - `functions/services/kpi_service.ts` & `functions/api/admin/dashboard/stats.ts`: Khóa nguồn chuẩn duy nhất `totalCreditedCore` (đơn vị `CORE`) từ `wallet_transactions(DEPOSIT/COMPLETED)` (hỗ trợ trừ ròng `DEPOSIT_REVERSAL`), và tính tách biệt `sepayReceivedVnd` (đơn vị `VND`) chỉ từ `sepay_transactions(SUCCESS)` liên kết cấu trúc (`TX-DEP-*` / `TX-MANUAL-*` / `order_id`).
  - `src/admin/types/adminTypes.ts`, `src/admin/modules/DashboardModule.tsx` (kèm `lastServerStatsRef` chống race `KV_DATA_PULLED`), `src/admin/components/MultiLineAnalyticsChart.tsx`: Hiển thị đơn vị `Core` chính xác (`80.000 Core` / `80,000 Core`, nhãn đường biểu đồ `Nạp Ví (Core)` / `Wallet Deposits (Core)`), hiển thị tách biệt `SePay: ... ₫` khi có đối soát `> 0`.
- **Kiểm chứng**: Toàn bộ `7` kịch bản thực tế trong `P1.2a` + `P1.2b` PASS (`order_id=NULL`, thanh toán đơn hàng SePay không đội nạp ví, nạp thủ công, `autoCreditRatio=1.2`, webhook retry, đảo chiều, 2 giao dịch cùng số tiền cùng ngày).

### P1.3 — Hợp đồng trạng thái đồng bộ đơn hàng & `GET /api/admin/orders` phân trang
- **Bằng chứng pháp chứng về mốc lịch sử "8 đơn / 330 ₫"**: Đối soát `security_logs` trên D1 xác nhận 8 đơn / `330 Core` cũ là 100% đơn kiểm thử E2E (`muse-e2e-a-f9ok1r`, `3 × 110 Core = 330`, cùng các đơn test `momo-test-1202-*`, `ui-test-20261201-buyer01`) đã được dọn ở Đợt 537 — không thất thoát đơn khách thật.
- **Thay đổi đã áp dụng**:
  - `functions/api/sync.ts`: Thăm dò `LIMIT 501` cho `orders`, `seller_orders` (kèm fallback query khi thiếu cột join cũ) và `wallet_transactions`; xuất `ordersSyncMeta` (`COMPLETE_EMPTY` | `COMPLETE_ALL` | `WINDOW_TRUNCATED` | `PARTIAL_ERROR` | `TOTAL_ERROR`), chỉ đánh dấu `ordersAuthoritative = true` khi hoàn tất không lỗi, không nuốt lỗi D1 thành `[]`.
  - `functions/api/admin/orders/index.ts`: Nâng cấp `GET /api/admin/orders` hợp nhất phân trang cả `orders` và `seller_orders` (`deleted_at IS NULL`), lọc theo `source`/`status`/`paymentMethod`/`orderType`/`q`, trả HTTP `500` khi lỗi DB.
  - `src/admin/services/adminDataService.ts` & `src/admin/modules/OrdersModule.tsx`: Bảo toàn tuyệt đối cache đơn khi `PARTIAL_ERROR`/`TOTAL_ERROR`, tự dọn nháp `_pendingLocalSync` quá hạn 30 phút khi `COMPLETE_EMPTY`, bổ sung thanh trạng thái đồng bộ + chế độ `Phân Trang Máy Chủ`, bỏ `truncate` (dùng `break-words`) và chỉnh cột `Trạng Thái & Thao Tác` `19%` đạt `maxTableOverflow = 0px`.
- **Kiểm chứng**: `P1.3a`–`P1.3f` PASS 100%; live unauth `GET /api/admin/orders` trả `HTTP 401`.

### P2.1 — Tách 3 phạm vi tồn kho Kho Code & sửa lỗi `refreshFromServer()`
- **Thay đổi đã áp dụng**:
  - `src/utils/inventoryStockReconcile.ts`: Thêm `computeInventoryScopeBreakdown()` phân tách `Kho Sàn (inventory_codes)` vs `Gian Hàng AUTO_VAULT (seller_codes IN_STOCK)` vs `Tồn Giao Tay / Vật Lý (SP)` không cộng dồn, không sửa raw `stock_quantity`, loại trừ sản phẩm tạm dừng/xóa và mã `RESERVED`/`SOLD`.
  - `src/admin/modules/CodeInventoryModule.tsx`: Hiển thị 5 thẻ KPI tách bạch (`Kho Sàn: 0 mã`, `Gian Hàng AUTO_VAULT: 3 mã` khớp `1 + 2`, `Tồn Giao Tay / Vật Lý: 0 SP`), mốc đồng bộ kho riêng `lastInventoryLoadedAt`, và thay `adminDataService.refreshFromServer()` -> `adminDataService.fetchFromCloudflareKV()` (loại bỏ `TS2339`).
  - `src/admin/modules/DashboardModule.tsx`: Ghi rõ phạm vi danh mục `Catalog (7 SQL)` trên thẻ `Kho Game Quản Lý` và đổi nhãn `Giftcode Công Khai` / `Free Giftcodes`.

### P2.2 — Dọn sạch 8 bản ghi test Muse theo xác nhận Chủ sở hữu & Thêm thao tác `EXPIRE` có kiểm toán
- **Dọn dữ liệu test (Rule 7 — Chủ sở hữu xác nhận mục 2)**:
  - Chạy `scripts/cleanup-muse-test-0501.mjs --execute` trên D1 `47webdanganh` (log thô: `docs/rule7_cleanup_muse_05_12.log`).
  - Xóa chính xác: `scam_identifier_reports` (`sir_mx9auelw_0_n4vb`, `1`), `seller_media_assets` (`smed_mx9avy8x_zkv1y1`, `1`), `shop_identifier_links` (`sil_1796407857245_jt8cn`, `1`), `shop_risk_assessments` (`sel_1796407857090_8vave`, `sel_1796394313091_2yq4l`, `2`), `seller_products` (`sprod_1796407918868_tt9ij`, `1`), `sellers` (`sel_1796407857090_8vave`, `1`), `members` (`usr_1796407828252_vi56`, `1`).
  - Hậu kiểm: **`RESIDUAL_TEST_RECORDS=0`**, dữ liệu thật nguyên vẹn (`3` thành viên thật, `2` gian hàng thật, `2` gói `AUTO_VAULT` thật còn `1` & `2` mã `IN_STOCK`, `18` tiện ích VS Phone).
- **Tính năng `EXPIRE` có kiểm toán (Chủ sở hữu duyệt mục 3)**:
  - `functions/services/scam_risk_service.ts` (`expireScamIdentifierReport`), `functions/api/admin/scam-risk/expire-identifier.ts`, `functions/_worker.ts`, `src/admin/modules/ScamRiskModule.tsx`, `src/locales/vi.json`, `src/locales/en.json`: Chuyển trạng thái `REPORTED → EXPIRED`, bắt buộc RBAC `SCAM_RISK_MANAGE` + lý do (`3–500` ký tự), ghi `IDENTIFIER_EXPIRED_MANUAL` vào `risk_decision_logs`, tự recompute điểm rủi ro mọi gian hàng liên kết, trả `409` nếu gọi lại, không có nút xóa cứng.

### P2.3 — Khai báo `.d.mts` cho Migration `0073` & chuẩn hóa log xác minh mã thoát số thực
- Tạo `functions/migrations/migration_0073_spec.d.mts` xóa dứt điểm `TS7016` tại `d1_service.ts(19,8)`.
- Đánh dấu rõ `0073_purge_unverified_sepay_and_orphan_carts.sql` là artifact lịch sử, ghi rõ phân biệt bảng `seller_media_assets(seller_id)` vs `seller_product_media` cũ (không cần migration bù `0074` vì `seller_media_assets` đã còn `0` dòng mồ côi).
- Xây dựng `scripts/run-release-verification.mjs` chạy trực tiếp từ Node ghi mã thoát số thực vào tất cả `docs/*.log` (**`0` chuỗi `!ERRORLEVEL!`**) cùng thống kê lỗi `tsc` theo tệp và theo mã lỗi.

### P2.4 — Đồng bộ xác thực `env.ADMIN_API_KEY` trên `/api/sync` & kiểm chứng khóa Master D1 cô lập
- Bổ sung nhánh so khớp hằng thời gian `env.ADMIN_API_KEY` (`>= 16` ký tự) vào `functions/api/sync.ts:isAuthorized`, đồng nhất thứ tự ưu tiên với `mission_service.ts`/`auth_service.ts`.
- Sửa 2 nhãn tiếng Việt còn sót trong Modal hiển thị khóa 1 lần ở chế độ EN (`src/admin/modules/ApiKeysModule.tsx`).
- Kiểm chứng vòng khép kín tạo `key_system_master` D1 bằng `SUPER_ADMIN` trên D1 cô lập (`P2.4` PASS, không chạm khóa production).

---

## 3. Bằng Chứng Kiểm Chứng Thực Tế Trích Xuất Trực Tiếp Từ Log (`66dfb63`)

| Hạng mục kiểm chứng | Tệp bằng chứng thô | Kết quả đo thực tế trên `66dfb63` |
|---|---|---|
| Clean Build (`--require-clean`) | [`docs/build_success.log`](build_success.log) | **`BUILD_EXIT=0`**, `Injected Build ID: 66dfb63`, `0` cảnh báo dirty tree |
| D1 Schema Gate (Wrangler OAuth) | [`docs/d1_migration_verify.log`](d1_migration_verify.log) | **`D1_MIGRATE_VERIFY_EXIT=0`**, `schema_migrations total=73`, `has_0073=true` |
| Deploy 2 dự án Pages (`deploy:all`) | [`docs/deploy_all.log`](deploy_all.log) | **`DEPLOY_ALL_EXIT=0`** (`dd1b2578` shop + `3a71d43e` admin) |
| Live Headers & Endpoints | [`docs/live_endpoints_verify.log`](live_endpoints_verify.log) | **`PRODUCTION_VERIFY_EXIT=0`**, **`LIVE_VERIFY_EXIT=0`**, `X-Build-Id=66dfb63`, D1 `6–8 ms`, 6 header HTML, News `10/10 PUBLISHED`, `sync-lite` `p1=1, p2=2, test=false`, unauth `401` |
| TypeScript Pass 1 (`homepage`) | [`docs/tsc_check_success.log`](tsc_check_success.log) | **`PASS1_EXIT=0`** (`0` lỗi) |
| TypeScript Pass 2 (Full repo) | [`docs/tsc_full_check.log`](tsc_full_check.log) | **`PASS2_EXIT=2`**, tổng **`1.609`** lỗi (giảm **`-3`** so với mốc `1.612` của `a3f59aa`; **`ts7016Migration0073=0`**, **`ts2339CodeInventory=0`**; scoped — tồn đọng legacy tập trung ở `seedNews.ts=291`, `_worker.ts=130`, `SellerCenterView.tsx=83`) |
| Full Automated Test Suite | [`docs/test_suite_full.log`](test_suite_full.log) | **`FULL_SUITE_EXIT=0`** — **32/32 suite PASS** (gồm `test:hau-kiem-a3f59aa` `16/16`, `test:pr3-business-ui` `18/18`, `test:momo-p1` `55/55`, `test:pr1-security` `80/80`, `test:pr2-d1-ci` `23/23`, E2E Wrangler Messages & Trust) |
| Real Chromium Browser Test | [`docs/cart_risk_browser.log`](cart_risk_browser.log) | **`CART_BROWSER_EXIT=0`** (Chrome thực VI/EN PASS) |
| Rule 10 Secret Scan | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) | **`RULE10_EXIT=0`** (`0` vi phạm) |
| Rule 12 Bilingual i18n Guard | [`docs/i18n_check.log`](i18n_check.log) | **`I18N_EXIT=0`** (`50/50` file cốt lõi PASS) |
| Lean Architecture Guard | [`docs/lean_check.log`](lean_check.log) | **`LEAN_EXIT=0`** (`AdminApp 586.32 KB`, `dist/_worker.js 8.01 MB`, `dist/ 70.92 MB`) |
| Rule 7 Muse Test Cleanup | [`docs/rule7_cleanup_muse_05_12.log`](rule7_cleanup_muse_05_12.log) | **`RULE7_CLEANUP_EXIT=0`**, **`RESIDUAL_TEST_RECORDS=0`**, dữ liệu thật `100%` nguyên vẹn |
| Headless Chrome Visual Evidence | [`docs/visual_evidence/hau_kiem_a3f59aa_05_12/visual_metrics.json`](visual_evidence/hau_kiem_a3f59aa_05_12/visual_metrics.json) | **`13` ảnh WebP** VI/EN (`1280×720` & `1366×768`, tối đa `81.6 KB`), **`maxDocOverflow=0`**, **`maxTableOverflow=0`**, **`consoleErrorsCount=0`**, **`pageErrorsCount=0`** |

---

## 4. Hướng Dẫn Khôi Phục An Toàn (Nếu Cần)

- Không dùng lệnh hủy lịch sử (`git reset --hard`, `git clean -fd`).
- Khôi phục bằng `git revert` trên các commit code `66dfb63` và `ffeb329`, sau đó chạy lại `npm run deploy:all`.
- Lưu ý: 8 bản ghi test Muse đã được xóa vĩnh viễn theo yêu cầu dọn dẹp Rule 7 có xác nhận của chủ sở hữu (không ảnh hưởng bất kỳ dữ liệu thật nào).
