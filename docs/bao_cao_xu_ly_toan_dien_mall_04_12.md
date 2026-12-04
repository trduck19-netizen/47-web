# Báo Cáo Xử Lý Toàn Diện Kiểm Toán Cloudflare + Live & Hậu Kiểm Sau `2460494` — Universal Mall (04/12/2026)

- **Dự án**: Universal Mall (`c:\4 Antigravity all\47 web da nganh`)
- **Môi trường triển khai (Live)**:
  - Web Khách: https://universal-mall-shop.pages.dev/ (`/en/` cho tiếng Anh)
  - Cổng Quản Trị: https://admin-universal-mall.pages.dev/ (`/en/admin` trên miền khách đồng bộ peer-hop)
  - Queue Consumer Worker: https://scam-risk-queue-consumer.synqpe.workers.dev/health
  - Cloudflare D1: `47webdanganh` (`f1c32d22-9ad3-41a7-93a4-e9025240c6b2`)
  - Cloudflare Queues: `scam-risk-sync-queue` → Dead Letter Queue `scam-risk-sync-dlq`
- **Phạm vi tuân thủ**: Không chạm chức năng `apps/scamer/`, không thêm tài khoản ngân hàng / SePay / vận chuyển ảo; giữ chế độ fallback an toàn cho `B14` (`GEMINI_API_KEY`, SMTP, ZaloPay/VNPay `SOON`).
- **Build ID đang chạy live (Cây Git sạch 100%)**: **`8fb594a`** (`8fb594ab72c7beda522d824bd8363a0bab8ac73f`; chuỗi hậu kiểm: `2460494` → `a68f947` → `8fb594a`, kèm kiểm chứng cô lập CI `apps/scamer/**` tại `c1f977d`).
- **Báo cáo chi tiết đối chiếu từng mục hậu kiểm Koda (`§0`–`§11`)**: Xem [`docs/bao_cao_hau_kiem_2460494_04_12.md`](bao_cao_hau_kiem_2460494_04_12.md).

---

## 1. Bảng Tổng Hợp Hạng Mục Đã Xử Lý & Chuẩn Hóa Trích Dẫn (`A1–A8`, `B1–B14`, `C-A2..C-B5`, `§1–§10`)

| Nhóm | Mã | Vấn đề trong báo cáo kiểm toán | Trạng thái | Giải pháp đã triển khai & Kiểm chứng chuẩn xác |
| :--- | :--- | :--- | :---: | :--- |
| **A. Edge & CF** | **A1** | Bão `504` timeout trên các request nền | ✅ Đã xử lý | Gắn `AbortSignal.timeout(12000)` cho fetch nền trong `src/services/dataService.ts` (lưu ý hiệu chỉnh §10f: không nằm ở `marketingService.ts` / `homepageSectionsService.ts`); tắt polling `unread-summary` khi chưa đăng nhập trong `src/hooks/useAdaptiveMessaging.ts`. |
| **A. Edge & CF** | **A2** | `/api/auth/me` trả `500` khi D1 phụ chậm | ✅ Đã xử lý | Fast-path trả `401` trước khi chạm D1 khi thiếu token và bảo vệ truy vấn phụ bằng timeout trong `functions/api/auth/me.ts`. |
| **A. Edge & CF** | **A3** | `/__edge_cache_v/...` `500`, `no-store` & lỗi RAM cache `sitemap.xml` | ✅ Đã xử lý | Gỡ xóa danh sách URL synthetic `/__edge_cache_v/...` cross-domain trong `functions/services/cache_service.ts`, gỡ `CDN-Cache-Control: no-store` trong `functions/_worker.ts` (hiệu chỉnh §10f), sửa RAM cache `sitemap.xml` + `X-Robots-Tag: noindex, nofollow` trên miền Admin. |
| **A. Edge & CF** | **A4** | Bão `4xx` (`401`/`403`/`404`) trên Pages Analytics | ✅ Đã xử lý | Chặn gọi `/api/sync` không xác thực lúc khởi tạo (`src/admin/services/adminDataService.ts`), chuẩn hóa `GET /api/seller/media/upload` trả `405` + `Allow: POST, OPTIONS`. |
| **A. Edge & CF** | **A5 / §9** | Đẩy code `apps/scamer/**` kích hoạt deploy lại Mall | ✅ Đã xử lý | `wrangler pages project list` xác nhận `Git Provider: No` (Direct Upload, không bật auto-deploy Git gốc của Cloudflare Pages) trên cả 2 project Mall; `.github/workflows/ci-deploy-pages.yml` có `paths-ignore: ['apps/scamer/**', 'docs/**', '*.md']`. Kiểm chứng live commit `c1f977d` (chỉ chạm `apps/scamer/docs/ci_paths_ignore_check.md`, không gắn `[skip ci]`): GitHub Actions `total_count: 0`, `0` bản deploy Pages mới, `X-Build-Id` giữ nguyên `8fb594a` trước & sau (`docs/live_a5_scamer_isolation.log`). |
| **A. Edge & CF** | **A6** | `scam-risk-queue-consumer` chưa bật Observability | ✅ Đã xử lý | Bật `[observability] enabled = true, head_sampling_rate = 1` trong `wrangler.queue.toml` (`docs/deploy_queue_worker.log`). |
| **A. Edge & CF** | **A7** | `scam-risk-sync-queue` chưa có Dead Letter Queue | ✅ Đã xử lý | Tạo queue `scam-risk-sync-dlq` và gắn `dead_letter_queue = "scam-risk-sync-dlq"` vào consumer (`EXIT=0`). |
| **A. Edge & CF** | **A8 / §10f** | Thiếu endpoint kiểm tra sức khỏe `/api/health` | ✅ Đã xử lý | `GET /api/health` trả `ok`, `build_id: "8fb594a"`, `d1_ok: true`, `d1_ms`. Đo 5 mẫu live từ APAC/HKG POP (`docs/live_endpoints_verify.log`): `universal-mall-shop` `d1_ms = 22–32 ms` (`[32, 22, 25, 22, 24]`, `wall_ms = 94–1276 ms`), `admin-universal-mall` `d1_ms = 10–17 ms` (`[17, 16, 10, 16, 14]`, `wall_ms = 81–158 ms`). Khi gọi từ POP xa vùng D1 primary (EU/US), `d1_ms` phản ánh RTT liên lục địa Worker→D1 (`~235–256 ms`). |
| **B. UX & Portal** | **B1 / §2** | Popup & Modal Thông báo không đóng bằng `Escape` + che ô Search | ✅ Đã xử lý | Gắn `useModalEscape` ngăn xếp LIFO phía trên mọi early return cho `EmailSubscriptionModal.tsx`, `UserWalletModal.tsx` và toàn bộ 21 modal/drawer sàn; nâng `.shopee-sticky-header` lên `z-[70]`, hạ `UserWalletModal`/`CodePlaygroundModal`/`UtilitiesView` về `z-50` + click nền đóng, đặt `sm:items-start sm:pt-[180px]` (`sm:pt-[174px]` cho drawer) dưới `y = 173px` và tự đóng modal khi focus Search. Live Chrome `1366×768`: `dialogCardTop = 185px > 173px`, `Escape` đóng ngay, `searchInputUncovered = true`, `searchButtonUncovered = true`. |
| **B. UX & Portal** | **B2** | Chip gợi ý tìm kiếm nhanh chứa từ khóa chết / sản phẩm test | ✅ Đã xử lý | `UniversalMallView.tsx` lọc theo gói thật (`normalizeVietnamese`) + gỡ vòng lặp hồi sinh `savedStoreProductsRaw` trong `functions/api/sync.ts` & dọn sạch `wcg_admin_store_products_v4` (`14 -> 2`). Live Chrome: chỉ hiện đúng 2 gói thật (`Shadow Fight 4: Arena-VT...`, `Hiệp Khách Hành`). |
| **B. UX & Portal** | **B3** | Màn hình Scam Risk nháy đỏ `PEPPER_SALT: Missing` | ✅ Đã xử lý | State khởi tạo `null` trong `ScamRiskModule.tsx`; live cả 2 domain xác nhận `pepper_salt_configured: true`, `pepper_fingerprint: "598598ed"`. |
| **B. UX & Portal** | **B4 / §3** | Cùng tài khoản Admin bị từ chối trên `universal-mall-shop/en/admin` | ✅ Đã xử lý | Bổ sung xác thực ủy quyền nội bộ có chữ ký `X-Internal-Auth-Hop-Proof` (timeout `5s`, chống đệ quy `X-Internal-Auth-Hop: 1`, `0` log lỗi kép) cho `ADMIN`/`SUPER_ADMIN` trong `functions/api/auth/login.ts`. Kiểm chứng live API (`docs/live_b4_dual_admin_auth.log`) & UI Chrome: cùng tài khoản Admin đăng nhập `200 OK` trên CẢ `admin-universal-mall.pages.dev` và `universal-mall-shop.pages.dev/en/admin`. |
| **B. UX & Portal** | **B5 / §4** | Trang login Admin còn 2 lỗi console CSP inline style | ✅ Đã xử lý | Chuyển toàn bộ `style=` / `.style.*` trong `index.html` và `src/services/crossOriginSync.ts` sang class CSS trong `src/index.css`; gộp 1 quy tắc `/sync-bridge*` duy nhất kèm `! X-Frame-Options`, `! Content-Security-Policy` và `style-src 'self'` trong `public/_headers`. Live Chrome: `cspHeaderCount = 1`, `cspViolations = []`, `consoleErrors = []`. |
| **B. UX & Portal** | **B6** | Bão lỗi console `401` từ `/api/sync` ở trang đăng nhập | ✅ Đã xử lý | Chặn `fetchFromCloudflareKV()` khi chưa có phiên Admin trong `adminDataService.ts`; live Chrome trang Admin: `failedHttp=[]`, `consoleErrors=[]`. |
| **B. UX & Portal** | **B7 / §1** | SePay nền tảng lưu sẵn `TPBank 10004681879` khi chủ sàn chưa điền | ✅ Đã xử lý | Xóa toàn bộ hằng mặc định `10004681879` / `TPBank` / `SEPAY_KEY_MUSE_ACTIVE`, sửa `PUT /api/admin/sepay/config` cho phép xóa sạch key & ép `isConnected: false` khi thiếu thông tin, bỏ nhánh CORS fake-success trong `testSePayApiKey` (chuyển qua `/api/admin/automation/test`), chạy Migration `0073`. Live Admin `#/sepay` & API cả 2 miền xác nhận trống hoàn toàn (`isConnected: false, bankName: "", accountNumber: "", hasApiKey: false`). |
| **B. UX & Portal** | **B8 / §5** | Cắt chữ (`…`) tại Sidebar, Legend biểu đồ & Bảng Đơn hàng | ✅ Đã xử lý | Thay `truncate` bằng `break-words` tại `AdminSidebar.tsx`, `MultiLineAnalyticsChart.tsx` và `OrdersModule.tsx` (`table-fixed w-full`, tổng cột `18%+24%+28%+14%+16%=100%`). Live Chrome `1366×768`: `0` `.truncate`, `overflowPx = 0`. |
| **B. UX & Portal** | **B9** | Bảng Đơn hàng nháy `0` trước khi tải xong | ✅ Đã xử lý | Giữ nguyên trạng thái `...` / skeleton trước khi tải xong trong `OrdersModule.tsx`. |
| **B. UX & Portal** | **B10** | Thanh tìm kiếm Sidebar Admin không khớp từ khóa EN | ✅ Đã xử lý | Mở rộng bộ từ khóa tìm kiếm song ngữ VI/EN trong `AdminSidebar.tsx`. |
| **B. UX & Portal** | **B11** | Nút `"Re-check Now"` bị vô hiệu hóa không rõ lý do | ✅ Đã xử lý | Áp dụng `aria-disabled="true"` + `aria-describedby` và handler giải thích lý do trong `src/components/seller/SellerCenterView.tsx` (hiệu chỉnh §10f: không nằm ở `ScamRiskModule.tsx`). |
| **B. UX & Portal** | **B12** | Mở Giỏ hàng bị trễ spinner kiểm tra rủi ro | ✅ Đã xử lý | `useShopRiskCheck.ts` chạy SWR 60s có tái xác thực nền + fail-closed `ShopRiskRetry`. |
| **B. UX & Portal** | **B13 / §7** | Giỏ hàng còn 2 thumbnail test `"600 x 600"` / khối đỏ & đối soát D1 | ✅ Đã xử lý | Migration `0073` xóa `6` dòng `cart_items` mồ côi, `2` dòng `seller_media_assets` mồ côi, `1` dòng `seller_sepay_configs` mồ côi và `12` gói test cũ trong `wcg_admin_store_products_v4`; `/api/cart` & `cartService.ts` tự tỉa sản phẩm đã xóa + đồng bộ ảnh thật. Đối soát live D1 & UI: `members = 3`, `sellers = 2`, `seller_products = 2`, `signals = 0`, `queue = 0`, `cart_items = 0`. |
| **B. UX & Portal** | **B14** | Giữ an toàn dịch vụ chưa gắn key thật | ✅ Bảo toàn | Giữ chế độ fallback an toàn cho `GEMINI_API_KEY`, SMTP và trạng thái `SOON` của ZaloPay/VNPay. |
| **C. Hardening** | **C-A2 / §6** | Bằng chứng live đường từ chối `PHONE`-only | ✅ Đã xử lý | Kiểm chứng live E2E khép kín (`docs/live_ca2_phone_verify.log`): tạo gói thử **`sprod_1796397750586_g0bn9`** với mô tả đúng `"SĐT: 09012041235"` (không kèm STK) trên shop thử `sel_1796397744482_0aypb` → bị từ chối ngay **`status: "REJECTED"`** với cờ `["SCAM_IDENTIFIER_MATCH_IN_LISTING", "SCAM_IDENTIFIER_MATCH_PHONE"]` (không có `BANK_ACCOUNT`), sau đó xóa sạch trong `finally` (`0` tồn dư). |
| **C. Hardening** | **C-A5 / §7** | Xóa sạch dữ liệu test tồn dư trong D1 `47webdanganh` | ✅ Đã xử lý | D1 thật giữ đúng **3** thành viên thật (`100%` PBKDF2 `hlen=127`), **2** gian hàng thật, **2** gói `seller_products` thật, **0** `scam_identifier_reports`, **0** `risk_review_queue`, **0** `cart_items`, **0** `seller_sepay_configs` (`docs/d1_cleanup_and_counts.log`). |
| **C. Hardening** | **C-A8 / §8** | Gỡ hoàn toàn nhánh fallback SHA-256 trong `login.ts` | ✅ Đã xử lý | Xác nhận trên D1 thật `legacy_sha256_cnt = 0` (`pbkdf2_cnt = 3`, `hlen = 127`), sau đó gỡ hoàn toàn nhánh fallback SHA-256 khỏi `functions/api/auth/login.ts` (`19/19 PASS` trong `test_post_2460494_auth_csp.ts`, `LEGACY_PEPPER_MIGRATION_ONLY_MATCHES=0` trong `docs/rule10_scan.log`). |
| **C. Hardening** | **C-A10 / §10** | Xuất log thô trực tiếp trên đúng commit cuối & cây sạch | ✅ Đã xử lý | Toàn bộ `docs/*.log` được xuất bằng redirect pipe trực tiếp trên checkout sạch của commit cuối **`8fb594a`** (`0` cảnh báo dirty-tree trong `docs/deploy_all.log`). |
| **C. Hardening** | **C-B2** | Khẳng định `<html lang="vi|en">` trong release gate | ✅ Đã xử lý | `renderSeoHtml` đổi `<html lang="en">` trên `/en/` và khóa kiểm tra tự động trong `scripts/verify-pages-release.mjs` (`PRODUCTION_VERIFY_EXIT=0` trên `8fb594a`). |
| **C. Hardening** | **C-B3/B4** | Test retry hook & ảnh minh chứng giao diện retry | ✅ Đã xử lý | `test_shop_risk_retry_hook.ts` + `test_cart_risk_browser.mjs` (Chrome thực VI & EN PASS trên `8fb594a`). |
| **C. Hardening** | **C-B5** | Test lỗi giữa chừng `db.batch` khi tất toán SePay | ✅ Đã xử lý | Ca injection lỗi giữa chừng `db.batch` + rollback nguyên tử trong `test_seller_direct_sepay.ts` (**37/37 PASS**). |

---

## 2. Hướng Dẫn Cắm-Là-Chạy (Plug-and-Play) Khi Bắt Đầu Vận Hành Thật

Hệ thống hiện đang ở trạng thái **ngắt kết nối sạch 100%** cho cổng thanh toán nền tảng (không chứa bất kỳ STK hay khóa mẫu nào). Khi bắt đầu vận hành thật, chủ sàn chỉ cần nhập thông tin thật:

### 2.1. Ngân Hàng & Cổng Thanh Toán SePay (Tự Động Xác Nhận Đơn & Nạp Core)
1. **Qua giao diện Admin (`https://admin-universal-mall.pages.dev/admin#/sepay`)**:
   - Điền **Ngân hàng**, **Số tài khoản**, **Chủ tài khoản**, **Tiền tố nội dung CK** (`UM`), **SePay API Key** thật và bật **Kích hoạt kết nối** → bấm **Lưu**.
   - Bấm **Kiểm tra API Key** để xác thực trực tiếp qua máy chủ (`/api/admin/automation/test`, không tự ý ghi đè cấu hình khi chưa bấm Lưu).
2. **Qua Cloudflare Pages Secrets (Tùy chọn ưu tiên cao hơn)**:
   - Thiết lập biến `SEPAY_API_KEY` trong cài đặt biến môi trường của `universal-mall-shop` và `admin-universal-mall`.
3. **URL Webhook dán vào bảng điều khiển SePay**:
   - Webhook Sàn: `https://universal-mall-shop.pages.dev/api/webhooks/sepay`
   - Webhook SePay trực tiếp từng Gian hàng: `https://universal-mall-shop.pages.dev/api/webhooks/sepay/seller/<sellerId>`

### 2.2. Đơn Vị Vận Chuyển (GHTK / GHN / Viettel Post)
1. **Qua giao diện Admin (`https://admin-universal-mall.pages.dev/admin#/orders` → `GET/PUT /api/admin/shipping/config`)** hoặc **Cloudflare Pages Secrets** (`GHTK_API_TOKEN`, `GHN_API_TOKEN`, `GHN_SHOP_ID`, `VIETTEL_POST_TOKEN`, `SHIPPING_WEBHOOK_SECRET`).
2. **URL Webhook Đối tác Vận chuyển**:
   - GHTK: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk`
   - GHN: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghn`
   - Viettel Post: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/vtp`

---

## 3. Bằng Chứng Kiểm Chứng Thực Tế Trên Commit Cuối `8fb594a` (Trích Xuất Tự Động Từ Log Thô)

### 3.1. Bộ Kiểm Thử & Chốt Chặn Chất Lượng (Chạy Sau Commit `8fb594a` Lúc `15:16:27Z`)
- **Toàn bộ 28 Suite `npm test` + Browser `test_cart_risk_browser.mjs`** ([`docs/test_suite_full.log`](test_suite_full.log), chạy `15:17:12.521Z`–`15:18:20.993Z` trên `HEAD = 8fb594ab72c7beda522d824bd8363a0bab8ac73f`): **`exit 0` — 28/28 suite PASS + Chrome VI/EN PASS**, gồm:
  - `test:post-2460494-sepay-cart`: **`27/27` PASS** (§1 SePay purge & hardening, Migration `0073`, §7 cart pruning & chặn hồi sinh `storeProducts`)
  - `test:post-2460494-auth-csp`: **`19/19` PASS** (§8 gỡ SHA-256 fallback, §3 signed `X-Internal-Auth-Hop-Proof`, §4 zero inline style & single `/sync-bridge*` CSP)
  - `test:post-2460494-ui-polish`: **`5/5` PASS** (§2 LIFO `useModalEscape` + `z-[70]` header + `sm:pt-[180px]`/`sm:pt-[174px]`, §5 `break-words` & Rule 9 `100%`)
  - `test:seller-sepay` (`37/37`), `test:scam-risk` (`8/8`), `test:scam-risk-queues` (PASS), `test:shipping-carriers` (PASS), `test:master-api-key` (`8/8`), `test:e2e-wrangler-messages` (`14/14`), `test:e2e-wrangler-trust` (PASS).
- **Bảo mật Rule 10 & Grep `LEGACY_PEPPER_MIGRATION_ONLY`** ([`docs/rule10_scan.log`](rule10_scan.log), `253 B`): **`TOTAL_VIOLATIONS=0`**, **`LEGACY_PEPPER_MIGRATION_ONLY_MATCHES=0`**.
- **Song ngữ i18n Guard** ([`docs/i18n_full_check.log`](i18n_full_check.log), `2.656 B`): **`50/50` file PASS, `0` chuỗi tiếng Việt ghi cứng**.
- **TypeScript (Ghi rõ phạm vi theo Rule 14 Gate 4 & §10a)**:
  - `npx tsc -p tsconfig.homepage.json --noEmit` ([`docs/tsc_homepage_check.log`](tsc_homepage_check.log)): **`0` lỗi (`exit 0`, `0 B`)**.
  - `tsc --noEmit` ([`docs/tsc_full_check.log`](tsc_full_check.log), `238.652 B`): chính xác **`1.615` dòng `error TS`** toàn repo (giảm từ **`1.639`** dòng thực tế ở `2460494`; gồm **`428`** dòng `TS6133` biến/import cũ chưa dùng ở các module lịch sử, **`0` lỗi** trên toàn bộ các file sửa mới).
- **Build Sạch & Lean Guard** ([`docs/build_full_check.log`](build_full_check.log) & [`docs/lean_guard_check_success.log`](lean_guard_check_success.log)): **`exit 0`**, `Injected Build ID: 8fb594a`, **Pre `5/5` + Post `4/4` = `9/9 PASS` (`0` warnings, `0` failures)** — `AdminApp 575.92 KB` (`< 600 KB`), `dist/_worker.js 7.97 MB` (`<= 10.00 MB`), `dist/ 70.85 MB` (`<= 85.00 MB`).

### 3.2. Triển Khai Cây Sạch, D1 Migration `0073` & Kiểm Chứng Live (`8fb594a`)
- **D1 Remote Migration Verify** ([`docs/d1_migration_verify.log`](d1_migration_verify.log)): **`schema_migrations total=73`**, `has_0072=true`, `has_0073=true`.
- **D1 Ground Truth & Hygiene** ([`docs/d1_cleanup_and_counts.log`](d1_cleanup_and_counts.log)): `legacy_sha256_cnt = 0`, `pbkdf2_cnt = 3` (`hlen = 127`), `members = 3`, `sellers = 2`, `seller_products = 2`, `scam_identifier_reports = 0`, `risk_review_queue = 0`, `cart_items = 0`, `seller_sepay_configs = 0`, `wcg_admin_store_products_v4 = 2` gói thật (`0` gói test).
- **Clean-Tree Pages Deploy** ([`docs/deploy_all.log`](deploy_all.log)): **`exit 0`, `0` cảnh báo uncommitted/dirty-tree**; GitHub Actions CI run `#47364237511` trên `8fb594a` đạt `conclusion: "success"`.
- **Release Gate & 5-Sample Health Latency** ([`docs/live_endpoints_verify.log`](live_endpoints_verify.log)): **`PRODUCTION_VERIFY_EXIT=0`** (`X-Build-Id: 8fb594a`, `/` `htmlLang="vi"`, `/en/` `htmlLang="en"`, `shop_health d1_ms = 22–32 ms`, `admin_health d1_ms = 10–17 ms`).
- **Live E2E Proofs**:
  - [`docs/live_b4_dual_admin_auth.log`](live_b4_dual_admin_auth.log): SePay cả 2 miền trống/ngắt kết nối; đăng nhập Admin thành công `200 OK` trên cả 2 miền (`0` log `LOGIN_FAILED` kép).
  - [`docs/live_ca2_phone_verify.log`](live_ca2_phone_verify.log): gói thử `sprod_1796397750586_g0bn9` (`"SĐT: 09012041235"`) bị `REJECTED` với cờ `SCAM_IDENTIFIER_MATCH_PHONE` và xóa sạch về `0` trong `finally`.
  - [`docs/live_a5_scamer_isolation.log`](live_a5_scamer_isolation.log): commit `c1f977d` chỉ chạm `apps/scamer/**` kích hoạt `0` workflow GitHub Actions và `0` lần deploy lại Mall (`X-Build-Id` giữ nguyên `8fb594a`).
- **Kiểm chứng trực quan Chrome `1366×768`** ([`docs/visual_evidence/post_2460494_04_12/`](visual_evidence/post_2460494_04_12/)): `7` ảnh WebP (`21.94–88.42 KB`, tất cả `<= 350 KB`) + `phase2_live_audit_results.json` xác nhận `overflowPx = 0`, `consoleErrors = []`, `cspViolations = []`.

---

## 4. Hướng Dẫn Khôi Phục An Toàn (Nếu Cần)

```bash
git revert --no-commit 8fb594a a68f947
git commit -m "revert: rollback post-2460494 mall hardening (04/12)"
npm run deploy:all
```
