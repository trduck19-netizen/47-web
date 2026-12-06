# Báo Cáo Hậu Kiểm & Sửa Lỗi Đợt `a199188` / `d8e4994` → `387393f` (06/12/2026)

## 1. Tóm Tắt Phát Hành, Quyết Định Đã Chốt & Ranh Giới An Toàn
- **Nền đối chiếu:** `d8e4994` (mã live trước đó `a199188`).
- **Các quyết định nghiệp vụ & kỹ thuật đã khóa theo Kế hoạch v2:**
  1. **Phương án `1B` cho `K2` (`A1`):** Đóng gói đầy đủ bản vá mã nguồn/CLI (`wcg_catalog_epoch_v1`, rào nguyên tử sự tồn tại trong `wcg_admin_store_products_v4`, chạy qua Wrangler D1 `--file`, tách Mốc 1 / Mốc 2 `--retry-cache`) và kiểm chứng toàn bộ kịch bản ghi/hoàn tác trên **Cloudflare D1 cục bộ cô lập (`--d1-local-persist`)**. Trên **D1 production**, giữ nghiêm ở chế độ xem trước `--dry-run` (`mutations_executed: 0`, mô tả live giữ nguyên `'k'` và `'a'`).
  2. **Phương án `2A` cho Huy hiệu đối tác (`A5`):** Giữ nguyên huy hiệu chứng nhận `"Đã xác minh"` (VI) / `"Verified"` (EN) trên giao diện live; bảo lưu nguyên vẹn mọi chỗ nói về `điểm uy tín` (`reputation_score`) và giữ nguyên không chỉnh sửa các bằng chứng lịch sử. Đồng bộ đối xứng 1:1 nhãn chip P2P trong Admin: EN `"Allowed"` / `"Not allowed"` ↔ VI `"Đã cấp quyền"` / `"Chưa cấp quyền"`.
  3. **Phạm vi đối soát chỉ đọc `§C` (Chỉ Mall & Admin — `0` truy vấn Scamer):** Chỉ kiểm tra các hạng mục Mall & Admin (`C1–C10`, gồm phần SePay của `C5` cũ, cột `sellers.suspended_from_status` của `C7` cũ, kiểm tra tiền tố đúng phạm vi `sepayfix-buyer-20261204` của `C8` cũ và header CSP trang đăng nhập Admin của `C10` cũ). **Không thực hiện bất kỳ truy vấn hay chỉnh sửa nào lên `apps/scamer/**`, `shop_identifier_links`, `scam_identifier_reports` (`scamerQueriesExecuted = 0`).**
- **Chuỗi 7 commit mã nguồn nguyên tử trên nhánh `main` (`d8e4994` → `387393f`):**
  1. `e3be98c` — `fix(voucher): enforce schema-independent in-batch entry/exit invariants in releasePlatformVoucherAtomic (A2)`
  2. `69cb65d` — `fix(digital-watch): propagate cron cursor read/save errors, wrap outer try/catch & remove dead branch (A8)`
  3. `bff076e` — `fix(peer-market): enforce strict full-field config validation across D1/API/UI & align VI/EN badge meaning (K7, A5)`
  4. `f39ff8e` — `fix(storefront): hold async reviews focus restoration, guard manual Tab/pointer moves & add error retry (M5)`
  5. `012d739` — `fix(ui): add StoreView category tab testids & clarify Dashboard chart period vs all-time top-ups (A6, A7)`
  6. `b90cbc8` — `chore(release): harden K2 Wrangler --file CLI, expand Mall K3 forensics, write release_metrics JSON & add Suite #46`
  7. `387393f` — `fix(peer-market): remove unused getSettingD1 import to keep tscPass2 at 1601`
- **Phối hợp một đường triển khai duy nhất với GitHub Actions CI (`Muse §5`):**
  - Đẩy `387393f` lên `origin/main` trước khi upload Pages.
  - Theo dõi GitHub Actions `.github/workflows/ci-deploy-pages.yml` run **`47616269701`** trên `387393f`:
    - Job `Test & Clean Build` (`ubuntu-latest`, Node 24, 46 bộ test): **`completed / success`**.
    - Job `Deploy Cloudflare Pages & Verify X-Build-Id`: dừng đúng tại bước cổng D1 trước upload (`Apply & Verify Shared D1 Schema`, `code: 7403`, thuộc mục `§B2` chờ chủ sở hữu), cả 2 bước upload Pages đều `skipped` (**`0` upload Pages từ CI**).
  - Kiểm tra trạng thái `.github/workflows/billing-sweep-cron.yml`: run gần nhất **`47587449968`** (`2026-12-06T00:22:57Z`) vẫn `failure` tại bước gọi endpoint Cron do mục `§B6` (`CRON_SECRET` khớp giữa GitHub Secrets và Cloudflare Pages) đang chờ chủ sở hữu cấu hình.
- **Môi trường Production sau khi triển khai gói `dist/` duy nhất đã xác thực (manifest SHA-256 `de1eec0c8cf3721b375919de769d85e6761bb51e8c3325a64b5811f407cf8b2e`):**
  - Web Khách: `https://universal-mall-shop.pages.dev` (bản `85ce14a2`, `X-Build-Id: 387393f`, `shop_d1_ms: 8–11 ms`, mẫu `[11,11,8,9,8]`)
  - Web Quản Trị: `https://admin-universal-mall.pages.dev` (bản `e2a9d3c5`, `X-Build-Id: 387393f`, `admin_d1_ms: 7–8 ms`, mẫu `[7,7,7,8,7]`)
  - Shared D1 (`47webdanganh`): `schema_migrations total=79` (**`0` migration D1 mới**, `D1_MIGRATE_VERIFY_EXIT=0`).
- **Ranh giới an toàn bảo toàn tuyệt đối:**
  - `0` thay đổi trong `apps/scamer/**` và `0` truy vấn bảng tín hiệu Scamer.
  - Không xoay/thu hồi khóa chủ D1 `key_system_master`.
  - Giữ nguyên **TẮT toàn bộ 7 cờ tính năng hàng số** và **TẮT toàn bộ 3 công tắc P2P Pilot** trên production live.
  - Phương án `1B`: `mutations_executed = 0` trên D1 live cho `K2`.
  - Không tự đụng bất kỳ hạng mục nhóm `§B` nào chờ chủ sở hữu (`B1`–`B12`).

---

## 2. Kết Quả Chi Tiết Từng Hạng Mục (`M5`, `K2/A1`, `A2`, `K3/A3`, `A4`, `K7`, `A5`, `A6`, `A7`, `A8`)

| Mã | Hạng mục | Commit & Tệp chính | Bằng chứng kiểm chứng thực tế |
|---|---|---|---|
| **Muse M5** | Giữ chờ khôi phục focus bất đồng bộ khu vực Đánh giá, chống cướp focus khi nhấn `Tab`/chuột thủ công & thêm nút Thử lại khi lỗi API | `f39ff8e` — [`src/utils/authReturnContext.ts`](../src/utils/authReturnContext.ts), [`src/App.tsx`](../src/App.tsx), [`src/components/ProductReviewsSection.tsx`](../src/components/ProductReviewsSection.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), `vi.json`, `en.json` | Gắn `productId + nonce` vào `ProductRestoreFocusRequest`, bỏ `desktop-buy`/`mobile-buy` khỏi danh sách chọn của `'reviews'`, báo trạng thái `'loading' \| 'ready' \| 'error'` kèm `AbortController`, thêm `[data-auth-trigger="reviews-retry"]` và `[data-auth-trigger="reviews-heading"]` (`tabIndex={-1}`), toàn bộ hook đặt phía trên `return null`. Chrome CDP fixture (`VISUAL_CDP_VERIFY_EXIT=0`) xác nhận đủ 8 kịch bản (trễ 700ms VI `1366×768` đóng `X` + `Shift+Tab`, EN `390×844` `Escape` + `Tab`, đăng nhập có quyền đánh giá → `reviews-input`, không quyền → `reviews-heading`, nhấn `Tab` thủ công lúc đang tải không bị cướp focus, lỗi `500` → `reviews-retry` → phục hồi về `reviews`, đổi nhanh sản phẩm `pA → pB` không nhiễu, nút Mua giữ nguyên). Chrome CDP **live** trên `387393f` xác nhận VI `1366×768` & EN `390×844` trả focus đúng về `[data-auth-trigger="reviews"]` (`0` rơi về nút Mua). |
| **Koda K2 / A1** | Đúng khóa `wcg_catalog_epoch_v1`, rào nguyên tử `wcg_admin_store_products_v4`, chạy qua Wrangler `--file` & tách Mốc 1 / Mốc 2 (`Phương án 1B`) | `b90cbc8` — [`scripts/update-real-products-descriptions.mjs`](../scripts/update-real-products-descriptions.mjs), [`scripts/tests/test_post_a199188_handoff_fixes.ts`](../scripts/tests/test_post_a199188_handoff_fixes.ts), [`docs/k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) | Kiểm chứng trực tiếp trên **Cloudflare D1 cục bộ cô lập (`--d1-local-persist`)** qua đúng đường CLI `wrangler d1 execute --local --file` (`K2.1` + `K2.2`): (a) thiếu mục trong `wcg_admin_store_products_v4` → hoàn tác nguyên tử 100%, (b) sửa xen giữa 1 dòng → hoàn tác 100%, (c) apply sạch cập nhật cả 3 nơi + đổi `wcg_catalog_epoch_v1` làm mất hiệu lực ETag `/api/sync-lite` & cập nhật `/api/products/[id]` trong khi giữ nguyên giá `90/99` & `9/99`, (d) lỗi mạng làm mới cache trả `exit 3` mà không báo sai Mốc 1 rồi chạy `--retry-cache` trả `exit 0`, (e) `--rollback` đảo ngược sạch & tự hủy nếu seller sửa sau apply. Trên D1 live chỉ chạy `--dry-run` (`mutations_executed: 0`, giữ `'k'` và `'a'`). |
| **A2** | Rào bất biến vào/ra độc lập schema ngay trong `db.batch()` của `releasePlatformVoucherAtomic` | `e3be98c` — [`functions/services/voucher_helper.ts`](../functions/services/voucher_helper.ts), [`functions/services/pay_core_reaper_service.ts`](../functions/services/pay_core_reaper_service.ts) | Thay toàn bộ `SET status = CASE ... ELSE NULL END` bằng rào vào & ra `SELECT CASE WHEN ... THEN 1 ELSE json('...') END` trên cả 5 nhánh tham số; bỏ đọc xác minh ngoài batch tránh báo lỗi giả sau commit; bổ sung `voucherReleased=${vr.released}` vào log Reaper. Test `A2.1` kiểm chứng trên bảng SQLite cho phép `status NULL` + tiêm TOCTOU giữa `SELECT` và `BEGIN IMMEDIATE` → hoàn tác 100%, `status` giữ nguyên `'COMPENSATING'` (không bao giờ biến thành `NULL`) (**PASS**). |
| **Koda K3 / A3** | Mở rộng điều tra D1 chỉ đọc cho giá gạch Hiệp Khách Hành lên 11 nhóm bảng Mall (`0` Scamer, `0` PII) | `b90cbc8` + cập nhật tên cột đọc D1 — [`scripts/audit-k3-hkh-forensics.mjs`](../scripts/audit-k3-hkh-forensics.mjs), [`docs/k3_hkh_price_d1_forensics.log`](k3_hkh_price_d1_forensics.log) | In nguyên văn câu lệnh SQL ngay trên từng kết quả cho cả **11 nhóm nguồn Mall** (`Q1` `seller_products`, `Q2` `store_products`, `Q3` `wcg_admin_store_products_v4`, `Q4–Q5` `security_logs` quy đổi giờ VN↔UTC, `Q6` `seller_vouchers`, `Q7` `vouchers`, `Q8` `digital_bundle_campaigns`/`items` & `digital_offer_links`, `Q9` `sponsored_campaigns`, `Q10` `escalating_price_resets`/`first_purchase_resets`/`products`/`product_variants`, `Q11` cấu hình marketing `system_settings`). Xác nhận `hkh_price_override = null` và ghi kết luận đúng phạm vi dữ liệu D1 đã kiểm (`K3_D1_FORENSICS_EXIT=0`). |
| **A4** | Xuất tệp JSON `docs/release_metrics_<sha>.json` làm căn cứ đối chiếu `leanMatchesDeployExact` | `b90cbc8` — [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`docs/release_metrics_a199188.json`](release_metrics_a199188.json), [`docs/release_metrics_387393f.json`](release_metrics_387393f.json) | Bổ sung cờ `--write` xuất tệp UTF-8 JSON lưu trong repo; cập nhật chú thích nguồn cho đợt `a199188` tại [`docs/bao_cao_hau_kiem_4b4e86c_va_sua_loi_06_12.md`](bao_cao_hau_kiem_4b4e86c_va_sua_loi_06_12.md) và [`CHANGELOG.md`](../CHANGELOG.md) trỏ thẳng tới [`docs/release_metrics_a199188.json`](release_metrics_a199188.json) (`leanMatchesDeployExact: true`), đồng thời sinh [`docs/release_metrics_387393f.json`](release_metrics_387393f.json) (`leanMatchesDeployExact: true`). |
| **Koda K7 & A5** | Kiểm định schema đầy đủ 6 trường cấu hình P2P ở cả 3 tầng (D1/API/UI) & đồng bộ nhãn chip VI/EN + giữ `"Đã xác minh"` (`Phương án 2A`) | `bff076e`, `387393f` — [`functions/services/peer_trade_service.ts`](../functions/services/peer_trade_service.ts), [`functions/api/admin/peer-market/[[path]].ts`](../functions/api/admin/peer-market/%5B%5Bpath%5D%5D.ts), [`src/admin/utils/peerMarketAdminState.ts`](../src/admin/utils/peerMarketAdminState.ts), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx), `vi.json` | Tách `UNINITIALIZED` vs `CORRUPT_DATA` vs `READ_ERROR`; luồng công khai fail-closed (không bao giờ ép `"false"` thành `true`); Admin `GET /config` trả `500` khi hỏng dữ liệu; Admin `POST/PUT/PATCH /config` trả `400` với `0` ghi D1 khi bất kỳ trường gửi lên nào sai kiểu/biên nhưng vẫn cho phép partial patch hợp lệ; UI kiểm đủ 6 trường. Chip P2P đồng bộ `"Allowed"` / `"Not allowed"` ↔ `"Đã cấp quyền"` / `"Chưa cấp quyền"`. Test `K7.1`/`K7.2` + Chrome CDP `1280×720` (`0` POST khi lỗi schema, `1` POST sau Retry hợp lệ, `overflowPx = 0`) **PASS**. |
| **A6** | Gắn `data-testid` ổn định cho dải thẻ danh mục `StoreView` & xác minh bấm lọc trên `/en/store` và `/vi/store` | `012d739` — [`src/components/StoreView.tsx`](../src/components/StoreView.tsx), [`docs/visual_cdp_verify_387393f.log`](visual_cdp_verify_387393f.log) | Bổ sung `data-testid="store-category-tabs"`, `data-testid="store-category-tab"`, `data-category-id`. Chrome CDP trên live `387393f` xác nhận `/en/store` & `/vi/store` khớp 1:1 `9` thẻ (`enDigitalGoodsTabCount = 1`, `viDigitalGoodsTabCount = 1`), bấm thẻ đặt `aria-pressed="true"` và hiển thị đúng các gói hàng số thật. |
| **A7** | Tách rõ nhãn `"Nạp ví (lũy kế)"` đầu trang Dashboard với `"Tổng 7/14/30 ngày"` trên thẻ chỉ số biểu đồ | `012d739` — [`src/admin/modules/DashboardModule.tsx`](../src/admin/modules/DashboardModule.tsx), [`src/admin/components/MultiLineAnalyticsChart.tsx`](../src/admin/components/MultiLineAnalyticsChart.tsx) | Chip đầu trang ghi rõ `"Nạp ví (lũy kế): ..."` / `"Wallet Top-ups (all-time): ..."`; thẻ chỉ số biểu đồ ghi `"Tổng 7 ngày"` / `"Tổng 14 ngày"` / `"Tổng 30 ngày"` (`7d/14d/30d Total`) thay vì `"Tổng kỳ"`. Chrome CDP fixture xác nhận `80.000 Core` lũy kế đầu trang đối chiếu chính xác với `0 Core` (`7d`), `15.000 Core` (`14d`), `80.000 Core` (`30d`). |
| **A8** | Truyền lỗi đọc/lưu con trỏ Cron Săn mã, bọc `try/catch` ngoài cùng & dọn nhánh chết | `69cb65d` — [`functions/services/digital_watch_service.ts`](../functions/services/digital_watch_service.ts), [`scripts/tests/test_post_a199188_handoff_fixes.ts`](../scripts/tests/test_post_a199188_handoff_fixes.ts) | Tách chưa khởi tạo con trỏ với lỗi đọc/JSON hỏng (`WATCH_CURSOR_READ_FAILED` / `WATCH_CURSOR_CORRUPT`), truyền lỗi lưu con trỏ `WATCH_CURSOR_SAVE_FAILED` ra `ok: false` mà vẫn giữ số `notified` đã commit, bọc `try/catch` ngoài cùng và xóa nhánh `if/else` trùng lặp. Test `A8.1` kiểm đủ cả 4 kịch bản lỗi/khởi tạo (**PASS**). |

---

## 3. Bằng Chứng 8-Gate Clean-Worktree & Triển Khai (`387393f` — 100% Trích Xuất Tự Động)
Nguồn trích xuất trực tiếp từ [`docs/release_verification_summary.json`](release_verification_summary.json) và [`docs/release_metrics_387393f.json`](release_metrics_387393f.json):
- **8-Gate Clean-Worktree (`SHA=387393f`, `fullSha=387393ff7317b9f8914aedc9cdc7e78e084630ee`):**
  - `cleanWorktree=true`, `publicEnvKeys=["VITE_TURNSTILE_SITE_KEY"]`, **`DIRTY_FILES=0` trên cả `8/8` cổng (`passedGatesCount=8`, `failedGatesCount=0`, `skippedGatesCount=0`)**.
  - `startedAt`: `2026-12-06T06:02:05.635Z` → `finishedAt = timestamp`: `2026-12-06T06:06:09.240Z` (sau Gate 8 `06:06:03.823Z`).
  - `1/8 tscPass1`: `exitCode=0` ([`docs/tsc_check_success.log`](tsc_check_success.log))
  - `2/8 tscPass2`: `totalErrors=1601` (`baselineCurrent=1601`, `deltaVsCurrentBaseline=0`, `baselineGatePassed=true`, `tscFullExitCode=2`, `deltaVsA3f59aa=-11`; [`docs/tsc_full_check.log`](tsc_full_check.log)) — *phạm vi*: bộ kiểm thử phát hành đạt 100%, kiểm kiểu toàn repo giữ nguyên mốc nợ lịch sử `1.601` (`0` lỗi mới; ở lần chạy thử trên `b90cbc8` cổng này đã bắt chính xác `+1` biến `getSettingD1` không dùng và đã được dọn tại `387393f`).
  - `3/8 check:rule10`: `exitCode=0`, `TOTAL_VIOLATIONS=0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log))
  - `4/8 check:i18n`: `exitCode=0`, `73/73` file sạch ([`docs/i18n_check.log`](i18n_check.log))
  - `5/8 check:lean`: `exitCode=0`, `9/9 PASS` — **`AdminApp-mAUkFJOY.js | 608743 B | 594.48 KiB`** (`sha256: 1c15f722972e...`), **`_worker.js | 7286323 B | 6.95 MiB`** (`sha256: ea9586c80fa5...`), **`dist/ | 2571 files | 74298909 B | 70.86 MiB`** ([`docs/lean_check.log`](lean_check.log))
  - `6/8 npm test`: `exitCode=0`, **`46/46` suites (`191` checkmarks passed, `0` failed)** — gồm `test:post-84465ed-handoff` (`10/10`), `test:post-4b4e86c-handoff` (`8/8`) và bộ mới `test:post-a199188-handoff` (`7/7`) ([`docs/test_suite_full.log`](test_suite_full.log))
  - `7/8 cartRiskBrowser`: `exitCode=0`, `PASS vi` & `PASS en` ([`docs/cart_risk_browser.log`](cart_risk_browser.log))
  - `8/8 utf8LogGuard`: `exitCode=0`, `selfLogEncoding="UTF-8"` ([`docs/utf8_log_guard.log`](utf8_log_guard.log))
- **Triển khai & Hậu kiểm Live (`387393f`, 100% UTF-8):**
  - Deploy: [`docs/deploy_all_387393f.log`](deploy_all_387393f.log) & [`docs/release_metrics_387393f.json`](release_metrics_387393f.json) (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true`, `DIST_MANIFEST_DIGEST=de1eec0c8cf3721b375919de769d85e6761bb51e8c3325a64b5811f407cf8b2e`, **`leanMatchesDeployExact=true`**, `UTF8_LOG_GUARD_EXIT=0`, `D1_MIGRATE_VERIFY_EXIT=0`, `DEPLOY_SHOP_UPLOADED=102`, `DEPLOY_ADMIN_UPLOADED=102`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`).
  - Release Verify: [`docs/verify_pages_release_387393f.log`](verify_pages_release_387393f.log) (`PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=387393f` cả 2 miền, `shop_d1_ms: 8–11 ms [11,11,8,9,8]`, `admin_d1_ms: 7–8 ms [7,7,7,8,7]`, Queue `/health` `200`).
  - Policy Links: [`docs/verify_policy_links_387393f.log`](verify_policy_links_387393f.log) (`36/36` HTTP `200 OK`).
  - Public Artifacts: [`docs/audit_public_test_artifacts_387393f.log`](audit_public_test_artifacts_387393f.log) (`0` sản phẩm test công khai).
  - Live & Fixture Chrome CDP: [`docs/visual_cdp_verify_387393f.log`](visual_cdp_verify_387393f.log) (`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`).

---

## 4. Bảng Đối Soát Chỉ Đọc §C (`C1–C10`, Chỉ Mall & Admin — `0` Truy Vấn Scamer)
Nguồn trích xuất trực tiếp từ [`docs/live_api_audit_387393f.log`](live_api_audit_387393f.log) (`LIVE_API_AUDIT_EXIT=0`, `allParityPassed: true`, `scamerQueriesExecuted: 0`):

| Mã | Hạng mục đối soát chỉ đọc (Mall & Admin) | Kết quả Live (`387393f`) | Trạng thái |
|---|---|---|---|
| **C1** | Đồng bộ `X-Build-Id` & `/api/health` 2 miền Pages | `shop=387393f` (D1 `8–11 ms`), `admin=387393f` (D1 `7–8 ms`) | **PASS** |
| **C2** | Thống kê danh mục `/api/stats` | `593` game / `14.370` tổng mã / `12.026` active (`stale=false`, `degraded=false`) | **PASS** |
| **C3** | Sản phẩm thử nghiệm tồn dư công khai (`/api/products`) | `2` sản phẩm thật, `0` sản phẩm test công khai | **PASS** |
| **C4** | 7 cờ tính năng hàng số (`/api/digital/features`) | Cả `7/7` đều `false` (`offer_compare`, `digital_watch`, `pick_bundle`, `renewal_reminder`, `gift_choice`, `group_buy`, `denomination_mix`) | **PASS** |
| **C5** | 3 công tắc P2P Pilot (`/api/peer-market/config` + D1 `wcg_peer_market_config_v1`) | `enabled=false`, `allow_create=false`, `d1PilotOpenAllSellers=false` | **PASS** |
| **C6** | 2 sản phẩm thật (`anhlinh`) & Phương án `1B` (`0` ghi D1) | Cả `bfar8` (`90/99`, desc `'a'`) và `14zva` (`9/99`, desc `'k'`) trả `seller_status="ACTIVE", seller_verified=true, is_official=false` trên `/api/products`, `/api/products/:id` và `/api/sync-lite` | **PASS** |
| **C7** | Gian hàng đối tác `/api/stores/anhlinh` | `id=sel_1795766960320_2612w`, `status=ACTIVE`, `reputation_score=100` | **PASS** |
| **C8** | Bố cục trang chủ & tài trợ (`/api/homepage-sections`, `/api/sponsored/active`) | Cả 2 trả HTTP `200` | **PASS** |
| **C9** | Tuyến Cửa hàng song ngữ (`/store`, `/en/store`, `/vi/store`) | HTTP `200`, `9` thẻ danh mục khớp 1:1 (`enDigitalGoodsTabCount=1`, `viDigitalGoodsTabCount=1`) | **PASS** |
| **C10** | Hậu kiểm các bản vá Mall/Admin trước (SePay fail-closed, `sellers.suspended_from_status`, tiền tố `sepayfix-buyer-20261204`, CSP trang đăng nhập Admin) | `POST /api/webhooks/sepay` không khóa trả `503` fail-closed; bảng `sellers` có cột `suspended_from_status=true`; trang đăng nhập Admin có header `Content-Security-Policy` hoạt động; truy vấn tiền tố **`sepayfix-buyer-20261204`** (phạm vi đúng tiền tố này trên `members`, `seller_orders`, `wallet_transactions`) trả `0 / 0 / 0` bản ghi | **PASS** |

*Ghi chú phạm vi bắt buộc:* Toàn bộ hạng mục tín hiệu/báo cáo/banner Scamer (`apps/scamer/**`, `shop_identifier_links`, `scam_identifier_reports`, `C6`/`C9` cũ và phần rủi ro shop của `C5` cũ) được loại trừ hoàn toàn khỏi đợt hậu kiểm này (`0` truy vấn). Kết luận về `sepayfix-buyer-20261204` chỉ áp dụng đúng cho tiền tố đã truy vấn trên 3 bảng Mall nêu trên.

---

## 5. Trạng Thái Nhóm §B Chờ Chủ Sở Hữu (`B1–B12` — Giữ Nguyên Không Tự Ý Tác Động)
- Toàn bộ nhóm `§B` (`B1` dọn khóa/tài khoản test cũ có xác nhận chủ sở hữu, `B2` cấp quyền D1 cho `CLOUDFLARE_API_TOKEN` của GitHub Actions, `B3` bật tính năng hàng số theo từng cờ, `B4` mở P2P Pilot, `B5` xoay khóa riêng lẻ ngoài `key_system_master`, `B6` đồng bộ `CRON_SECRET` cho `billing-sweep-cron.yml`, `B7–B12` cổng thanh toán/vận chuyển/OCR/thương hiệu/duyệt câu chữ mô tả `K2` trên live) được giữ nguyên trạng 100% chờ quyết định riêng của chủ sở hữu.

---

## 6. Hướng Dẫn Khôi Phục An Toàn (Zero Destructive Commands)
- Mỗi bản sửa đã được tách thành commit nguyên tử độc lập (`e3be98c`, `69cb65d`, `bff076e`, `f39ff8e`, `012d739`, `b90cbc8`, `387393f`). Nếu cần hoàn tác riêng bất kỳ bản sửa nào mà không ảnh hưởng các bản sửa khác:
  ```bash
  git revert --no-edit <commit_sha>
  node scripts/run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out .verified-dist-manifest.json
  git push origin main
  node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json --log-file docs/deploy_all_<new_sha>.log
  ```
