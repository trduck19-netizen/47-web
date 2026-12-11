# Báo Cáo Khắc Phục Toàn Diện 34 Hạng Mục Hậu Kiểm Phản Biện Tối 11/12/2026 (`P0-1..2`, `P1-1..13`, `P2-1..16`, `LOW-1..3`, Migration `0087`, SHA `a62c624`, 11/12/2026)

> **Commit mã nguồn sản xuất đang chạy Live (`X-Build-Id`)**: **`a62c624`** (`a62c6243ef6e9831f183d0860bb5bc3ca48ae41c` — triển khai đồng thời trên `https://universal-mall-shop.pages.dev` [`54f98ac3`], `https://admin-universal-mall.pages.dev` [`93ce7061`], Cron Worker `https://d1-billing-guard-worker.synqpe.workers.dev` [Version `9f846ef7-bea0-4da0-8a76-35e38493152e`], và Migration D1 `0087_audit_hot_indexes_v1` [`87/87` migrations, `157` bảng / `298` index]).
> **Bằng chứng đếm máy & kiểm chứng UTF-8 trong repo**: [`docs/release_metrics_a62c624.json`](release_metrics_a62c624.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_a62c624.md`](cold_review_a62c624.md) · [`docs/hot_query_plans_a62c624.log`](hot_query_plans_a62c624.log) · [`docs/d1_migration_verify.log`](d1_migration_verify.log) · [`docs/tsc_ratchet_a62c624.log`](tsc_ratchet_a62c624.log) · [`docs/log_hygiene_a62c624.log`](log_hygiene_a62c624.log) · [`docs/deploy_all_a62c624.log`](deploy_all_a62c624.log) · [`docs/deploy_worker_a62c624.log`](deploy_worker_a62c624.log) · [`docs/verify_pages_release_a62c624.log`](verify_pages_release_a62c624.log) · [`docs/verify_policy_links_a62c624.log`](verify_policy_links_a62c624.log) · [`docs/live_security_probes_a62c624.log`](live_security_probes_a62c624.log) · [`docs/live_api_audit_a62c624.log`](live_api_audit_a62c624.log) · [`docs/browser_qa_a62c624.log`](browser_qa_a62c624.log).

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Khắc Phục (`Root Cause & Scope`)

Đợt hậu kiểm phản biện tối `11/12/2026` trên 6 cụm phát hành (`07713b0 → 00a5647`) đã xác minh thực tế 34 hạng mục cần khắc phục (`2 P0`, `13 P1`, `16 P2`, `3 LOW`), được chia ranh giới tệp độc lập cho 3 nhóm tác giả thực hiện song song (bảo toàn 100% `Pine Game Store` ở trạng thái `ACTIVE`, `0` chỉnh sửa `apps/scamer/**`, `0` đụng tới tệp `GEMINI.md` có sẵn):

1. **Cụm 1 — Edge Guard, Cầu Dao D1, Rate Limit & `/api/sync` (`P0-1`, `P0-2`, `P1-1..5`, `P2-4..8`):**
   - `isKillSwitchExemptRequest` miễn trừ vô điều kiện mọi đường dẫn trên host `admin-*` và mọi URL khớp đuôi file tĩnh (không kiểm `!lowerPath.startsWith('/api/')`), cho phép gọi `GET /api/sync` qua miền Admin hoặc `/api/products/probe.png` vượt Cầu Dao D1 (`P0-1`); đồng thời chặn `503` toàn bộ `POST` webhook thanh toán/vận đơn/postback/Telegram khi cầu dao bật (`P0-2`).
   - `edge_rate_limit_service.ts` dùng chung 1 `Map` FIFO (`5.000` bucket) khiến `X-Api-Key` giả đẩy bay khóa `429` của `POST /api/auth/login` và tin `X-Forwarded-For` khi thiếu `CF-Connecting-IP` (`P1-1`); `/api/sync` mở trần kép cho header xác thực giả kèm `?fresh=1` (`P1-2`); `/api/health` nằm trước Edge Rate Limiter và gọi D1 + KV trực tiếp không cache kèm rò timer (`P1-3`).
   - `getD1GuardConfig` nuốt lỗi đọc KV về `DEFAULT_D1_GUARD_CONFIG` (`AUTO`, tự tắt cầu dao `FORCE_ON`, `P1-4`); giao kỳ tháng mới gặp lỗi GraphQL làm kẹt `503` bằng số dòng tháng cũ và khóa cứng `billing_cycle_day <= 28` (`P1-5`); nâng ngưỡng `AUTO` chậm tới 15 phút (`P2-4`); Worker `/run-now` chấp nhận `CRON_SECRET < 16` và trả `200` cả khi lỗi GraphQL (`P2-5`); thiếu Edge Rate Limit cho các tuyến ghi/xác thực (`P2-6`); `/api/sync` thiếu header `Vary` và gửi `CDN-Cache-Control: public` (`P2-7`); `dataService`/`adminDataService` thiếu bù `/api/games` khi `games_omitted: true` và không xử lý rõ `401/403` (`P2-8`).
2. **Cụm 2 — Deal Hunter, Tự Duyệt Gian Hàng, RBAC & Migration `0087` (`P1-6..10`, `P2-1..2`, `P2-9..11`, `LOW-1..2`):**
   - Webhook Deal Hunter chặn `409` trên postback 2 pha `PENDING → APPROVED/CANCELLED` và lưu `CANCELLED` thành `PENDING` (`P1-6`); `createPendingDealHunterConversion` bỏ qua trạng thái bề mặt của shop con `SELLER_CUSTOM` (`P1-7`); `GET /api/deal-hunter/my-cashback` thiếu giới hạn tốc độ (`P2-1`); đọc thân request & truy vấn D1 trước khi kiểm tra header chữ ký/kích thước `64 KB` (`LOW-1`).
   - `POST /api/seller` cho phép lách `risk_score=0` khi bỏ trống SĐT/STK hoặc gọi qua `USER_API_KEY`, và `assessShopRisk` fail-open khi D1 lỗi (`P1-8`); `mission_service.ts` nâng cứng `key_system_master` sang `OWNER_MASTER` bất chấp scope bị hạ và `seller-config.ts` ghi đè tắt cờ tự duyệt khi lỗi đọc D1 (`P1-9`); shop `SUSPENDED` tự gửi lại về `PENDING`, thiếu giao dịch nguyên tử chống trùng STK/slug (`P1-10`); duyệt tay giữ nguyên nhãn `AUTO` (`P2-2`).
   - `audit-hot-query-plans.mjs` lược bỏ `COALESCE(sp.is_featured, 0) DESC` gây báo xanh giả (`P2-9`); thiếu 5 composite index cho các truy vấn nóng Deal Hunter (`P2-10`, `LOW-2`); `verify-and-apply-d1-migrations.mjs` chụp cột trước batch nên dễ bỏ sót index khi nâng cấp gộp (`P2-11`).
3. **Cụm 3 — Storefront, Admin UI & 6 Ngôn Ngữ (`P1-11..13`, `P2-3`, `P2-12..16`, `LOW-3`):**
   - `StoreView.tsx` & `productPackageUtils.ts` dùng `p.stock_quantity` thô cấp cha thay vì `getProductTotalStock(p)` (`P1-11`) và thiếu `max(created_at)` của gói con (`P2-12`); `UserProfileModal.tsx` sót 23 biểu thức `isEn ?` rò tiếng Việt sang `/zh|/lo|/th|/ru` (`P1-12`); nút chuông Thông báo `mall-notifications-btn` bị ẩn `hidden sm:flex` trên Mobile `390×844` (`P1-13`).
   - 4 tệp UI mới chưa ghi danh `IN_SCOPE_UI_FILES` và trùng nhãn `Suite #67` (`P2-3`); `ProductDetailModal.tsx` thiếu chuẩn hóa `sellerId`/`sellerSlug` cho nút `Chat` (`P2-13`), 3 nút CTA Desktop `flex-1` thiếu `min-w-0` và dùng `realStock` thay `packages.length` (`P2-14`); `sellerIndustries.ts` rò tiếng Việt trên `/zh|/lo|/th|/ru` và `zh.json` dịch sai `"老虎机"`/`"0 年代"` (`P2-15`); `AutomationCenterModule` giữ nền tối/mô tả VI và `/a-z` cần chữ cái nền chống ô xám + điều hướng `/giveaways` khi game không có sản phẩm (`P2-16`); splash `#app-preloader` & `AdminSidebar` dùng `/logo.webp`, `/san-gia` thiếu `pb-20` và URL Shopee toàn số lấy số làm tên (`LOW-3`).

---

## 2. Danh Sách 55 Tệp Đã Can Thiệp & Biên Bản Phản Biện Ngữ Cảnh Lạnh (`Modified Files`)

### 2.1. Kết Quả 2 Vòng Phản Biện Độc Lập (`audit-reviewer`)

Biên bản chi tiết 2 vòng phản biện độc lập ngữ cảnh lạnh (`Zero-Edit Reviewer`) được lưu tại [`docs/cold_review_a62c624.md`](cold_review_a62c624.md) — Vòng 1 ghi nhận toàn bộ **8 điểm (3 P0 / 3 P1 / 1 P2 / 1 LOW)** (`CR-P0-1` double-slash bypass `//api/*`, `CR-P0-2` unsigned webhook D1 burn khi Kill Switch bật, `CR-P0-3` tràn giới hạn 8,191 ký tự CLI Windows trong `verify-and-apply-d1-migrations.mjs`, `CR-P1-1..3` 6 bộ test hồi quy cũ lệch hợp đồng mới, `CR-P2-1` rò nhãn ngành tiếng Việt trong `ProductDetailModal`/`UniversalMallView` trên `/zh/store`, `CR-LOW-1` `28` D1 prepares trước khi từ chối thiếu chữ ký webhook Deal Hunter) và Vòng 2 xác minh đóng sạch toàn bộ **8 điểm (3 P0 / 3 P1 / 1 P2 / 1 LOW)**, chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

### 2.2. Tóm Tắt 55 Tệp Thay Đổi Trong Commit `a62c624` (`54` sửa + `1` mới)

1. **Cụm Edge Guard / Rate Limit / Sync (`14` tệp):**
   - [`functions/services/d1_billing_guard_service.ts`](../functions/services/d1_billing_guard_service.ts), [`workers/d1-billing-guard-worker.ts`](../workers/d1-billing-guard-worker.ts), [`functions/api/admin/d1-guard.ts`](../functions/api/admin/d1-guard.ts), [`functions/services/edge_rate_limit_service.ts`](../functions/services/edge_rate_limit_service.ts), [`functions/_worker.ts`](../functions/_worker.ts), [`functions/api/sync.ts`](../functions/api/sync.ts), [`src/services/dataService.ts`](../src/services/dataService.ts), [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts), [`src/admin/modules/D1BillingGuardCard.tsx`](../src/admin/modules/D1BillingGuardCard.tsx), cùng 5 bộ test: `test_d1_billing_kill_switch.ts` (`11/11`), `test_sync_ratelimit_health.ts` (`11/11`), `test_catalog_epoch_sync.ts` (`93/93`), `test_pr3_kpi_inventory_auth_ui.ts` (`18/18`), `test_hau_kiem_a3f59aa.ts` (`16/16`).
2. **Cụm Deal Hunter / Seller Auto-Approve / RBAC / D1 Migration `0087` (`20` tệp):**
   - [`functions/migrations/0087_audit_hot_indexes_v1.sql`](../functions/migrations/0087_audit_hot_indexes_v1.sql) *(NEW — 6 composite/expression index nóng cho `seller_products` & 4 bảng `deal_hunter_*`)*, [`functions/migrations/0085_seller_auto_approve_metadata.sql`](../functions/migrations/0085_seller_auto_approve_metadata.sql), [`functions/migrations/0086_hot_query_composite_indexes.sql`](../functions/migrations/0086_hot_query_composite_indexes.sql), [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (`157` bảng / `298` index đồng bộ 100% D1 live), [`scripts/verify-and-apply-d1-migrations.mjs`](../scripts/verify-and-apply-d1-migrations.mjs), [`scripts/audit-hot-query-plans.mjs`](../scripts/audit-hot-query-plans.mjs).
   - [`functions/services/deal_hunter_service.ts`](../functions/services/deal_hunter_service.ts), [`functions/api/webhooks/deal-hunter/[provider].ts`](../functions/api/webhooks/deal-hunter/%5Bprovider%5D.ts), [`functions/api/deal-hunter/my-cashback.ts`](../functions/api/deal-hunter/my-cashback.ts), [`functions/api/seller/index.ts`](../functions/api/seller/index.ts), [`functions/services/scam_risk_service.ts`](../functions/services/scam_risk_service.ts), [`functions/services/mission_service.ts`](../functions/services/mission_service.ts), [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts), [`functions/api/admin/seller-config.ts`](../functions/api/admin/seller-config.ts), [`functions/api/admin/sellers/[id]/approve.ts`](../functions/api/admin/sellers/%5Bid%5D/approve.ts).
   - 5 bộ test: `test_deal_hunter_multi_platform.ts` (`20/20`), `test_seller_auto_approve.ts` (`12/12`), `test_admin_and_user_api_rbac.ts` (`18/18`), `test_hau_kiem_66dfb63.ts` (`9/9`), `test_post_audit_73afb96_2981b5b.ts` (`16/16`).
3. **Cụm Storefront / Admin UI / 6 Ngôn Ngữ (`21` tệp):**
   - [`src/components/UserProfileModal.tsx`](../src/components/UserProfileModal.tsx), [`src/components/StoreView.tsx`](../src/components/StoreView.tsx), [`src/utils/productPackageUtils.ts`](../src/utils/productPackageUtils.ts), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/config/sellerIndustries.ts`](../src/config/sellerIndustries.ts), [`index.html`](../index.html), [`src/admin/components/AdminSidebar.tsx`](../src/admin/components/AdminSidebar.tsx), [`src/admin/modules/AutomationCenterModule.tsx`](../src/admin/modules/AutomationCenterModule.tsx), [`src/admin/modules/SellerMarketplaceConfigPanel.tsx`](../src/admin/modules/SellerMarketplaceConfigPanel.tsx), [`src/admin/modules/SellerModerationModule.tsx`](../src/admin/modules/SellerModerationModule.tsx).
   - 6 tệp từ điển `src/locales/{vi,en,zh,lo,th,ru}.json` (`5,618 → 5,900` khóa lá đối xứng `6/6`), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (`85 → 89` tệp UI), và 3 bộ test: `test_shopee_ui_facelift.ts` (`Suite #70`, `10/10`), `test_storefront_6_languages.ts` (`8/8`), `test_post_65e387c_refund_shipping_fixes.ts` (`7/7`).

---

## 3. Các Lệnh Kiểm Thử & Quy Trình Phát Hành Đã Thực Thi (`Tests & Release Pipeline Executed`)

```bash
# 1. Áp dụng Migration 0087 lên D1 47webdanganh, đo EXPLAIN QUERY PLAN 30 query nóng & đối chiếu schema
node scripts/verify-and-apply-d1-migrations.mjs --remote --log=docs/d1_migration_verify.log
node scripts/audit-hot-query-plans.mjs --out=docs/hot_query_plans_a62c624.log
node scripts/export-d1-schema.mjs

# 2. Chạy 10-Gate Clean-Worktree Build-Once trên SHA a62c624
node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch>/verify_a62c624 --export-dist dist --manifest-out <scratch>/manifest_a62c624.json

# 3. Deploy đồng thời 2 miền Pages (từ clean detached worktree a62c624) + Deploy lại Cron Worker d1-billing-guard-worker
node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest_a62c624.json --log-file docs/deploy_all_a62c624.log
node node_modules/wrangler/bin/wrangler.js deploy --config wrangler.d1-guard.toml

# 4. Hậu kiểm Live HTTP, Policy Links, Security Probes, Contract Probes, Headless Chrome CDP & Integrity Gates
node scripts/verify-pages-release.mjs a62c624 --log-file docs/verify_pages_release_a62c624.log
node scripts/verify-policy-links.mjs --expected-sha=a62c624
node scripts/run-live-security-probes.mjs a62c624 --log-file=docs/live_security_probes_a62c624.log
node scripts/update-tsc-baseline.mjs --verify-only --write-log
node scripts/extract-release-metrics.mjs a62c624 --write --require-exact
node scripts/check-docs-logs-utf8.mjs --check-hygiene --sha a62c624 --log-file docs/log_hygiene_a62c624.log
node scripts/check-release-report-integrity.mjs
node scripts/check-rule10-secrets.cjs
```

---

## 4. Kết Quả Kiểm Chứng Thực Tế (`Verified Results`)

### 4.1. Chỉ Số 10 Cổng Clean-Worktree, D1 `0087`, Deploy & Live HTTP Probes (Trích Xuất Tự Động Từ [`docs/release_metrics_a62c624.json`](release_metrics_a62c624.json))

| Hạng Mục Kiểm Chứng | Kết Quả Thực Tế (`a62c624`) | Tệp Bằng Chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Diff-Zero** | `tscPass1=0`; **`tscPass2=1,558 <= 1,558`** (`delta=-43` vs `1,601`, `diffBaseSha="00a5647"`, **`checkedChangedTsFiles=42`**, `perFileDiffZeroPassed=true`, `0` regressions) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_a62c624.log`](tsc_ratchet_a62c624.log) |
| **Rule 10 / i18n (`89/89`) / 6-Lang / Hygiene** | `check:rule10=0` (`TOTAL_VIOLATIONS=0`); `check:i18n=0` (**`89/89` tệp UI**, `0` vi phạm); `check:locale-parity=0` (**`5,900/5,900 × 6`** `vi,en,zh,lo,th,ru`); `check:report-integrity=0`; log hygiene **`checked=196, failed=0`** (`HYGIENE_STRICT_CHECKED=22`, `sha=a62c624`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`report_integrity_check.log`](report_integrity_check.log), [`log_hygiene_a62c624.log`](log_hygiene_a62c624.log) |
| **Lean Budgets & Exact Artifact Match** | **`leanMatchesDeployExact=true`**: `index-CW5peUAc.js = 163,913 B (160.07 KiB < 650 KiB)`, **`AdminApp-B-r6D_U2.js = 261,303 B (255.18 KiB < 600 KiB`, dư `344.82 KiB`)**, `locale-vi = 329.44 KiB`, `locale-en = 276 KiB`, `zh = 272.43 KiB`, `lo = 553.44 KiB`, `th = 578.53 KiB`, `ru = 479.07 KiB`, **`_worker.js = 8,370,022 B (7.98 MiB <= 10 MiB)`**, `dist = 2,595 files / 78,158,237 B (74.54 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_a62c624.json`](release_metrics_a62c624.json) |
| **Full Regression Suites (`70/70`)** | **`70/70` bộ PASS** (**`385` `✅` + `22` `✓` = `407` pass markers**, `0` failed) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **Remote D1 Migration `0087` & Hot Queries** | **`schema_migrations total=87`** (`has_0087=true`, `hot_idx_0086=28/28`, **`hot_idx_0087=6/6`**, `D1_MIGRATE_VERIFY_EXIT=0`); `schema/d1_prod_schema.sql` khớp 100% D1 live (`157` bảng / `298` index); **`EXPLAIN QUERY PLAN` 30 query nóng**: **`FULL_SCAN=0`**, `TEMP_BTREE=1` (chỉ `MULTI-INDEX OR` cũ trên `seller_orders`), **`INDEX_OPTIMIZED=29/30`** (`6/6` query mới `0087` đạt `INDEX_OPTIMIZED`) | [`d1_migration_verify.log`](d1_migration_verify.log), [`hot_query_plans_a62c624.log`](hot_query_plans_a62c624.log) |
| **Dual Pages + Cron Worker Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,595/2,595`, `digest=391e41b80a3bf158...`), Shop `https://54f98ac3.universal-mall-shop.pages.dev`, Admin `https://93ce7061.admin-universal-mall.pages.dev` (`130` uploaded), **`DEPLOY_ALL_EXIT=0`**; Cron Worker `d1-billing-guard-worker` Version **`9f846ef7-bea0-4da0-8a76-35e38493152e`** (`42.29 KiB / gzip 11.43 KiB`, `*/15 * * * *`, `WORKER_DEPLOY_EXIT=0`) | [`deploy_all_a62c624.log`](deploy_all_a62c624.log), [`deploy_worker_a62c624.log`](deploy_worker_a62c624.log) |
| **Live Pages, Policy, Security & API Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=a62c624` cả 2 miền, `shop_d1_ms: 0–7 ms [7,0,0,0,0]`, `admin_d1_ms: 0–9 ms [9,0,0,0,0]` — 4s healthy memoization hoạt động live); **`36/36`** policy routes `200 OK`; Live HTTP Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=a62c624`, `ADMIN_X_BUILD_ID=a62c624`, `LIVE_SECURITY_PROBES_EXIT=0`); Live API Contract Probes **`9/9 PASS`** (Cron Worker `/health` `200 OK`, `/api/sync` có đủ `Vary` + `CDN-Cache-Control: no-store` + `public, max-age=60, stale-while-revalidate=300` + `192,604 B`, `X-Api-Key` sai trả `HTTP 401` + `private, no-cache, no-store, must-revalidate`, Deal Hunter unsigned POST trả `401`, `/mall-logo.svg` `1,174 B`, `0` `.style.*` trong `index.html`) | [`verify_pages_release_a62c624.log`](verify_pages_release_a62c624.log), [`verify_policy_links_a62c624.log`](verify_policy_links_a62c624.log), [`live_security_probes_a62c624.log`](live_security_probes_a62c624.log), [`live_api_audit_a62c624.log`](live_api_audit_a62c624.log) |

### 4.2. Kiểm Chứng Trực Quan Live Headless Chrome CDP (`13/13 PASS`, `CONSOLE_ERRORS=0`)

> **Ghi chú minh bạch công cụ trình duyệt (`GEMINI.md` Rule 1)**: Phiên worker phát hành không gắn MCP server `chrome-devtools`, do đó toàn bộ kiểm chứng live được chạy trực tiếp bằng **Headless Chrome CDP (`chrome.exe`)** trên `https://universal-mall-shop.pages.dev` và `https://admin-universal-mall.pages.dev` qua `1366×768`, `1280×720`, `390×844` và đủ `6` ngôn ngữ (`vi, en, zh, lo, th, ru`); đồng thời `UserProfileModal` (5 tab × 5 ngôn ngữ quốc tế) và Admin `#/automation-center` Light Mode + `D1BillingGuardCard` `503` đã được xác minh trực tiếp trên Chrome CDP bởi `audit-reviewer` ([`docs/cold_review_a62c624.md`](cold_review_a62c624.md)).

- **Kết quả đo live ([`docs/browser_qa_a62c624.log`](browser_qa_a62c624.log))**: **`13/13 PASS`, `CONSOLE_ERRORS=0`, `BROWSER_QA_EXIT=0`**:
  - **Mobile `390×844` `/` (`P1-13`)**: `[data-testid="mall-notifications-btn"]` hiển thị `32×32px` với vùng chạm mở rộng `44×44px` (`hitMatch=true`), click chuột thật mở `#mall-notif-popover` (`popoverOpened=true`), `overflowPx=0`, `0` ảnh vỡ.
  - **Mobile `390×844` `/store` (`P1-11`)**: Bộ lọc `Còn hàng` (`inStockOnly`) lọc trực tiếp trên thẻ sản phẩm (`beforeCards=3`, `afterCards=3`), `overflowPx=0`, `0` ảnh vỡ.
  - **Desktop `1366×768` `ProductDetailModal` (`P2-14`)**: Hiển thị chính xác `"1 gói có sẵn"`, 3 nút CTA `flex-1 min-w-0` đạt `maxBtnOverflowPx=0`, `pageOverflowPx=0`.
  - **Desktop `1366×768` `/zh/store` & `ProductDetailModal` (`P2-15`, `CR-P2-1`)**: `0` `"老虎机"`, `0` `"0 年代"`, nhãn ngành hiển thị `"数码电子与配件"` cả trên thẻ lẫn bên trong modal (`modalLeaksViIndustry=false`, `modalHasZhIndustry=true`), chunk CDN live `zh-BPDlD7dV.js` (`278,967 B`) chứa đủ `userProfile` (`P1-12`) và `sellerIndustries`.
  - **Desktop `1366×768` `/en/store`, `/lo/store`, `/th/store`, `/ru/store`**: `overflowPx=0`, `0` ảnh vỡ, `0` rò nhãn ngành VI, `0` `"0С"`.
  - **Desktop `1366×768` `/san-gia` (`LOW-3`)**: `[data-testid="deal-hunter-shell"]` đạt `paddingBottomPx=80` (`pb-20`), URL `https://shopee.vn/product/123456/7890123` không hiển thị tên thuần số `"123456"`, `overflowPx=0`.
  - **Desktop `1366×768` `/a-z` (`P2-16`)**: `593` thẻ game hiển thị mượt (`0` ảnh vỡ, `overflowPx=0`).
  - **Laptop `1280×720` `admin-universal-mall.pages.dev/admin`**: `overflowPx=0`, `0` ảnh vỡ, `0` `/logo.webp`.

### 4.3. Bộ Bằng Chứng Trực Quan WebP Đã Nén (`<= 350 KB`, Lưu Trong Repo)

- [`live_a62c624_mobile_bell_popover_390x844.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_mobile_bell_popover_390x844.webp) (`94,652 B` / `92.43 KiB` — Mobile `390×844` `/` hiện nút chuông Thông báo `44×44px` & mở `#mall-notif-popover`)
- [`live_a62c624_modal_cta_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_modal_cta_pc_1366x768.webp) (`53,552 B` / `52.30 KiB` — Desktop `1366×768` `ProductDetailModal` hiện `"1 gói có sẵn"` & 3 nút CTA `min-w-0` `0px` tràn)
- [`live_a62c624_zh_store_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_zh_store_pc_1366x768.webp) (`75,140 B` / `73.38 KiB` — Desktop `1366×768` `/zh/store` hiện `"数码电子与配件"`, `0` `"老虎机"` / `"0 年代"`)
- [`live_a62c624_zh_modal_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_zh_modal_1366x768.webp) (`50,866 B` / `49.67 KiB` — Desktop `1366×768` `/zh/store` `ProductDetailModal` dịch sạch `"数码电子与配件"`, `0` rò VI)
- [`live_a62c624_ru_store_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_ru_store_1366x768.webp) (`77,098 B` / `75.29 KiB` — Desktop `1366×768` `/ru/store` hiển thị tiếng Nga sạch, `0px` tràn)
- [`live_a62c624_san_gia_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_san_gia_pc_1366x768.webp) (`64,140 B` / `62.64 KiB` — Desktop `1366×768` `/san-gia` có `pb-20` & giải mã URL Shopee sạch)
- [`live_a62c624_az_directory_pc_1366x768.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_az_directory_pc_1366x768.webp) (`77,278 B` / `75.47 KiB` — Desktop `1366×768` `/a-z` `593` thẻ game sắc nét, `0` ảnh vỡ)
- [`live_a62c624_admin_gate_1280x720.webp`](visual_evidence/remediation_34_findings_11_12/live_a62c624_admin_gate_1280x720.webp) (`20,318 B` / `19.84 KiB` — Laptop `1280×720` `admin-universal-mall.pages.dev/admin`, `0px` tràn, `0` `/logo.webp`)

---

## 5. Commit ID & Thông Điệp Lưu Trạng Thái Ổn Định (`Commit Hash`)

- **Commit mã nguồn sản xuất đang chạy Live (`X-Build-Id`)**: **`a62c624`** (`a62c6243ef6e9831f183d0860bb5bc3ca48ae41c`) — `fix(audit): remediate 34 platform findings + 8 cold-review items across Edge guard, D1/DealHunter/Seller, Migration 0087 & 6-locale UI`

---

## 6. Lệnh Khôi Phục An Toàn (`Rollback Method`)

> Migration `0087_audit_hot_indexes_v1` chỉ bổ sung `6` chỉ mục phụ tăng tốc (`CREATE INDEX IF NOT EXISTS`, hoàn toàn không sửa/xóa bảng hay dữ liệu), vì vậy hoàn tác mã nguồn ứng dụng và Worker an toàn tuyệt đối mà không cần đụng tới dữ liệu D1 `47webdanganh`:

```bash
git revert a62c624
git push origin main
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
node node_modules/wrangler/bin/wrangler.js deploy --config wrangler.d1-guard.toml
```
