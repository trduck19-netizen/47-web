# Báo Cáo Hậu Kiểm Sau Remediation `2460494` (`§0`–`§11`) — Universal Mall (04/12/2026)

- **Commit code sản xuất cuối (`CODE_SHA`)**: **`8fb594a`** (`8fb594ab72c7beda522d824bd8363a0bab8ac73f`, tích hợp `a68f947` + bản vá hậu kiểm trực quan `8fb594a` trên cây Git sạch `100%`)
- **Commit kiểm chứng cô lập CI `apps/scamer/**` (`§9`)**: **`c1f977d`** (`c1f977dab8d1be6928a4ee5ef8b895f268d05bbf` — không gắn `[skip ci]`, xác nhận `0` lần redeploy Mall)
- **Môi trường Live đã xác minh `X-Build-Id: 8fb594a`**:
  - Web Khách: https://universal-mall-shop.pages.dev/ (`/`, `/en/`, `/en/admin`)
  - Web Quản Trị: https://admin-universal-mall.pages.dev/ (`/admin`)
  - Cloudflare D1: `47webdanganh` (`schema_migrations total = 73`, gồm `0072` & `0073`)

---

## §0 — Xác Nhận Bảo Toàn Tuyệt Đối 18 Hạng Mục Đã Đạt

Toàn bộ các mục tại `§0` (`A2`, `A4`, `A6`, `A7`, `A8`, `B2`, `B3`, `B6`, `B7` `isInitialLoading`, `B9` `...` loading, `B10` sidebar search, `B11` `Re-check Now` `aria-disabled`, `B12` SWR `prefetchShopRisk` + retry, `B14` safe fallbacks, `C-B2` SSR `<html lang="en">`, `C-B3/B4` retry hook + browser visual, `C-B5` atomic `db.batch` `37/37`, và dữ liệu thật `C-A5`: `3` thành viên thật, `2` gian hàng thật, `2` gói thật) được giữ nguyên vẹn `100%` — không sửa đổi `FloatingAnnouncement.tsx`, `functions/api/auth/me.ts`, hay logic nghiệp vụ `apps/scamer/`.

---

## §1 — SePay Nền Tảng: Giải Trình Nguồn Gốc & Xóa Sạch Về Trạng Thái Ngắt Kết Nối

### 1(a) Cấu hình `TPBank / 10004681879 / UNIVERSAL MALL / UM / isConnected: true` từ đâu ra?
1. **Nguồn gốc STK `10004681879` (`TPBank`)**: Là hằng số cũ kế thừa từ dự án gốc trước đây, được seed tự động trong Migration `0029` tại `functions/services/d1_service.ts` (dòng `~2207–2220` cũ) và nằm ở các nhánh fallback mặc định trong `functions/api/sync.ts`, `src/admin/services/adminDataService.ts`, `src/services/dataService.ts`, `src/components/UserWalletModal.tsx`.
2. **Nguồn gốc khóa mẫu & `isConnected: true`**: Chuỗi khóa giả `SEPAY_KEY_MUSE_ACTIVE` phát sinh từ kịch bản test tự động E2E cũ lưu trong `system_settings['wcg_admin_sepay_private_v1']` (`updated_at: 2026-12-04T09:09:13.558Z`). Ngoài ra, hàm `testSePayApiKey()` cũ trong `src/admin/services/adminDataService.ts` bắt lỗi CORS trình duyệt khi gọi trực tiếp `my.sepay.vn` từ client rồi trả về `success: true` giả cho mọi chuỗi `>= 8` ký tự, sau đó `SePayModule.tsx` tự động gọi `updateSePayConfig({ isConnected: true })`.

### 1(c) Vì sao lúc `16:04` hiện `Vietcombank •••0001` trong khi cấu hình lưu là `TPBank`?
- Trước commit `1785d1a` (`17:45` giờ VN ngày `04/12`), hệ thống tồn tại **2 khóa D1 tách rời (split-brain)**:
  - Endpoint `/api/admin/sepay/config` đọc khóa cũ `wcg_sepay_config_v1` (đang chứa dữ liệu test `Vietcombank` số đuôi `0001`).
  - Giao diện `SePayModule` đọc khóa `wcg_admin_sepay_v4` (chứa `TPBank 10004681879`).
- Khi `1785d1a` hợp nhất `readUnifiedSepayConfig()` ưu tiên đọc `wcg_admin_sepay_v4`, giao diện chuyển sang hiển thị `TPBank 10004681879`. Đồng thời bảng `seller_sepay_configs` cũng còn 1 dòng mồ côi của shop test cũ (`sel_1796287003641_ciiuh`, `Vietcombank`).

### 1(b) Giải pháp đã thực thi & Bằng chứng Live
- **Xóa sạch trên D1 & Chặn tái nhiễm trong Code**:
  - Thực thi Migration **`0073_purge_unverified_sepay_and_orphan_carts`** (`functions/migrations/0073_purge_unverified_sepay_and_orphan_carts.sql`, `d1_service.ts`, `verify-and-apply-d1-migrations.mjs`) xóa `wcg_admin_sepay_private_v1` & `wcg_sepay_config_v1`, đặt `wcg_admin_sepay_v4` và `wcg_master_state_v4.sepay` về JSON rỗng ngắt kết nối, xóa dòng mồ côi trong `seller_sepay_configs` và xóa dòng log test `SEPAY_KEY_MUSE_ACTIVE` trong `pine_admin_security_logs_v4`.
  - Sửa `PUT /api/admin/sepay/config` (`functions/api/admin/sepay/config.ts`) cho phép xóa sạch khóa khi gửi `apiKey: ""` / `clearConfig: true`, chặn mọi khóa giả/placeholder và ép `isConnected = false, isActive = false` khi thiếu Ngân hàng / STK / API Key thật.
  - Chuyển `adminDataService.testSePayApiKey()` sang xác thực thật phía server (`POST /api/admin/automation/test` với timeout `10s`, không tự lưu đè config khi bấm Test) và chặn `POST /api/sync` bơm lại khóa che `••••` hoặc STK mẫu.
- **Kiểm chứng Live (`docs/live_b4_dual_admin_auth.log` & ảnh `04_admin_sepay_disconnected_empty_1366.webp`, `07_en_wallet_awaiting_setup_1366.webp`)**:
  - `GET /api/admin/sepay/config` trên cả 2 miền trả `200 OK`: `{"isConnected":false,"isActive":false,"bankName":"","accountNumber":"","accountHolder":"","hasApiKey":false,"apiKey":"","paymentPrefix":"UM"}`.
  - Giao diện Admin `#/sepay` hiển thị `Chưa Điền API Key` / `-- Chưa chọn ngân hàng --`, các ô trống hoàn toàn; Ví khách hiển thị trạng thái chờ thiết lập cổng ngân hàng.

---

## §2 — `B1`: Phím `Escape` Ngăn Xếp LIFO Toàn Sàn & Không Modal Nào Che Ô Search

- **Giải pháp**:
  - Xây dựng `src/hooks/useModalEscape.ts` (ngăn xếp LIFO đóng đúng modal trên cùng khi bấm `Escape`, đặt phía trên mọi câu lệnh `return null` sớm để tránh lỗi React `#310`) và gắn vào `EmailSubscriptionModal.tsx`, `App.tsx` (`UserWalletModal`), cùng toàn bộ 21 modal/drawer trên sàn.
  - Nâng `.shopee-sticky-header` (`UniversalMallView.tsx`) lên `z-[70]`; hạ `UserWalletModal.tsx`, `CodePlaygroundModal.tsx`, `UtilitiesView.tsx` từ `z-[100]` về `z-50` kèm `onClick={onClose}` ở lớp nền; căn lề trên desktop `sm:items-start sm:pt-[180px]` (`sm:max-h-[calc(100vh-192px)]`) cho toàn bộ modal và `sm:pt-[174px]` cho các ngăn kéo bên phải (`CartDrawerModal`, `WishlistDrawerModal`, `BookmarkDrawer`) để nằm gọn bên dưới thanh header cao `173px`; đồng thời click/focus ô Search tự phát sự kiện `wcg_close_storefront_modals`.
- **Kiểm chứng Live `1366×768` (`01_vi_notif_modal_search_uncovered_1366.webp`)**:
  - Mở modal `"Trung Tâm Thông Báo Code & Nhận Tin"` → `dialogCardTop = 185px > headerBottom = 173px` (tiêu đề và nút `[X]` hiển thị trọn vẹn), `searchInputUncovered = true`, `searchButtonUncovered = true`; bấm `Escape` → modal đóng ngay; mở lại modal → bấm vào ô Search hoạt động trực tiếp và tự đóng modal (`searchFocused = true`).

---

## §3 — `B4`: Đăng Nhập Cùng Tài Khoản Admin Thành Công Trên Cả 2 Miền

- **Nguyên nhân & Giải pháp**: Hai project Cloudflare Pages giữ biến `PASSWORD_PEPPER` độc lập (trong đó `usr_admin` băm theo pepper miền Admin còn 2 buyer thật băm theo pepper miền Shop). Để bảo toàn `100%` mật khẩu của cả 3 tài khoản thật, `functions/api/auth/login.ts` bổ sung bước xác thực ủy quyền máy chủ–máy chủ có chữ ký HMAC/SHA-256 `X-Internal-Auth-Hop-Proof` (ràng buộc `member.id + storedHash + hopTs <= 30s`, timeout `5s`, chống đệ quy `X-Internal-Auth-Hop: 1`, không ghi trùng `LOGIN_FAILED`, trong khi header giả mạo từ bên ngoài vẫn bị chặn và tính rate-limit/Turnstile đầy đủ) dành riêng cho `ADMIN`/`SUPER_ADMIN`, sau đó cấp JWT nội địa của miền hiện tại.
- **Kiểm chứng Live (`docs/live_b4_dual_admin_auth.log` & UI Chrome)**:
  1. Miền Admin (`https://admin-universal-mall.pages.dev/api/auth/login` & `/admin`): `POST /api/auth/login` → **`200 OK`** (`success: true`, `buildId: "8fb594a"`), `GET /api/auth/me` → **`200 OK`**.
  2. Miền Shop (`https://universal-mall-shop.pages.dev/api/auth/login` & `/en/admin`): cùng tài khoản + mật khẩu → `POST /api/auth/login` → **`200 OK`** (`success: true`, `buildId: "8fb594a"`, `DUPLICATE_LOGIN_FAILED_COUNT = 0`), `GET /api/auth/me` → **`200 OK`** (hiển thị toast tiếng Anh `"Authentication Successful"` trên `/en/admin`). Tài khoản thử `__TEST_VERIFY__` đã xóa sạch trong `finally`.

---

## §4 — `B5`: Xóa Triệt Để 2 Lỗi Console CSP Inline Style Trên Trang Login Admin

- **Giải pháp**: Chuyển toàn bộ thuộc tính `style="..."` trong `index.html` và phép gán `iframe.style.*` trong `src/services/crossOriginSync.ts` sang class CSS chuẩn trong `src/index.css`; gộp `/sync-bridge*` trong `public/_headers` thành 1 quy tắc duy nhất có `! X-Frame-Options`, `! Content-Security-Policy` và `style-src 'self'`.
- **Kiểm chứng Live (`03_en_admin_login_zero_csp_1366.webp`)**: `/sync-bridge.html` trả đúng `1` header `Content-Security-Policy` (`cspHeaderCount = 1`); mở trang login Admin trên cả 2 miền ghi nhận **`cspViolations = []`, `consoleErrors = []` (`0` lỗi CSP)**.

---

## §5 — `B8`: Gỡ Bỏ Cắt Chữ (`…`) Tại Sidebar, Legend Biểu Đồ & Bảng Đơn Hàng

- **Giải pháp**: Thay `truncate` bằng `break-words` tại `src/admin/components/AdminSidebar.tsx` (`break-words leading-snug text-left`), `src/admin/components/MultiLineAnalyticsChart.tsx` (`break-words leading-tight`) và `src/admin/modules/OrdersModule.tsx` (`break-words whitespace-normal leading-snug`, giữ chuẩn Rule 9 `table-fixed w-full`, tổng cột `18% + 24% + 28% + 14% + 16% = 100%`).
- **Kiểm chứng Live `1366×768` (`05_en_admin_sidebar_chart_breakwords_1366.webp`, `06_en_admin_orders_single_screen_1366.webp`)**: Hiển thị đầy đủ `"Brand & Platform Name"`, `"New Signups"` và nội dung cột bảng Đơn hàng (`0` phần tử `.truncate`, `overflowPx = 0`).

---

## §6 — `C-A2`: Bằng Chứng Live Từ Chối Sản Phẩm Chỉ Chứa `PHONE`

- **Thực thi Live E2E (`docs/live_ca2_phone_verify.log`, build `8fb594a`)**:
  1. Nạp tạm 1 dòng CSV `PHONE,09012041235,,TEST_VERIFY_CSV,2,2026-12-04T15:22:01Z` qua `POST /api/admin/scam-risk/import-csv` (`imported: 1`).
  2. Tạo shop thử `sel_1796397744482_0aypb` (`TRIAL`) và đăng sản phẩm thử với mô tả chính xác **`"SĐT: 09012041235"`** (hoàn toàn không có chữ `STK` hay tên/số tài khoản ngân hàng).
  3. **Kết quả Live**: Mã sản phẩm thử **`sprod_1796397750586_g0bn9`** nhận ngay **`status: "REJECTED"`**, `ai_rule_flags: ["SCAM_IDENTIFIER_MATCH_IN_LISTING", "SCAM_IDENTIFIER_MATCH_PHONE"]` (chỉ gắn cờ **`PHONE`**, không gắn `BANK_ACCOUNT`), xác nhận khớp trong cả bảng `seller_products` lẫn `ai_automation_logs`.
  4. **Dọn dẹp `finally`**: Đã xóa sạch `sprod_1796397750586_g0bn9`, shop thử, user thử và tín hiệu CSV thử; đối soát lại D1: `residual_test_verify = 0`.

---

## §7 — `C-A5`: Đối Soát Số Liệu Dọn Dẹp & Xử Lý Giỏ Hàng / Gói Test Cũ

- **Đã xử lý**:
  - Xóa sạch **6** dòng `cart_items` test mồ côi (gồm 2 dòng hiển thị ảnh `"600 x 600"` và khối đỏ), **2** dòng `seller_media_assets` mồ côi, **1** dòng `seller_sepay_configs` mồ côi và **12** gói test cũ còn nằm trong `system_settings['wcg_admin_store_products_v4']` & `wcg_master_state_v4.storeProducts` (`14 -> 2` gói thật).
  - `/api/cart`, `/api/cart/sync` và `src/services/cartService.ts` tự động loại bỏ mục trỏ tới sản phẩm đã xóa/từ chối và đồng bộ lại `cover_url` thật.
- **Số liệu đối soát sau dọn dẹp (`docs/d1_cleanup_and_counts.log`, API `/api/admin/scam-risk/config` & ảnh `02_en_cart_purged_clean_1366.webp`)**:
  - `members`: **`3`**
  - `sellers`: **`2`**
  - `seller_products`: **`2`** (`GET /api/sync?nocache=1` `storeProducts` cũng trả đúng **`2`** gói thật, `0` gói test)
  - `scam_identifier_reports` (`signals`): **`0`**
  - `risk_review_queue` (`queue`): **`0`** (cả DB lẫn Admin API `open_queue_count: 0`, `pendingQueueTotal: 0`)
  - `cart_items`: **`0`**

---

## §8 — `C-A8`: Xác Nhận `legacy_sha256_cnt = 0` & Gỡ Hoàn Toàn Fallback SHA-256

- **Đối soát D1 trước khi gỡ (`docs/d1_cleanup_and_counts.log`)**:
  - `total_members = 3`, **`pbkdf2_cnt = 3`** (`min_hlen = 127`, `max_hlen = 127`), **`legacy_sha256_cnt = 0`**.
- **Giải pháp & Kiểm chứng**: Đã gỡ bỏ hoàn toàn nhánh fallback SHA-256 (có và không pepper) cùng các import `computeHash`/`hashPasswordPBKDF2` khỏi `functions/api/auth/login.ts` — chỉ chấp nhận `pbkdf2_sha256$` (100.000 vòng) và bcrypt (`$2a$/$2b$/$2y$`), trả `401` cho mọi chuỗi hex 64 ký tự (`19/19 PASS` trong `test_post_2460494_auth_csp.ts`).

---

## §9 — `A5`: Kiểm Tra Auto-Deploy Cloudflare Pages & Chứng Minh Cô Lập `apps/scamer/**`

- **Trạng thái cấu hình Cloudflare Pages (`docs/live_a5_scamer_isolation.log`)**:
  - Truy vấn trực tiếp `wrangler pages project list` trên Account `9e6387498b4b3426ea4bd7656ff5142d` xác nhận cả `universal-mall-shop` và `admin-universal-mall` đều có **`Git Provider: No`** (chế độ Direct Upload — **không** kết nối Git auto-deploy nội tại của Cloudflare Pages; `.github/workflows/ci-deploy-pages.yml` với `paths-ignore: ['apps/scamer/**', 'docs/**', '*.md']` là cổng CI duy nhất).
- **Kiểm chứng đẩy commit thực tế chạm riêng `apps/scamer/**`**:
  - `X-Build-Id` Mall **trước** khi đẩy: `universal-mall-shop = 8fb594a`, `admin-universal-mall = 8fb594a` (sau khi CI `#47364237511` hoàn tất trên `8fb594a`).
  - Đẩy commit **`c1f977d`** (`c1f977dab8d1be6928a4ee5ef8b895f268d05bbf`, chỉ sửa `apps/scamer/docs/ci_paths_ignore_check.md`, **không** gắn `[skip ci]`) lên `main`.
  - Sau `65` giây kiểm tra lại: GitHub Actions API trả `{"total_count":0,"workflow_runs":[]}`, danh sách `wrangler pages deployment list` không phát sinh bản deploy nào cho `c1f977d`, và `X-Build-Id` live trên cả 2 miền Mall **sau** khi đẩy giữ nguyên **`8fb594a`**.

---

## §10 — Bảng Đối Chiếu Khắc Phục Toàn Bộ Lệch Báo Cáo & Log (`§10a`–`§10f`)

| Mục | Sai lệch ở đợt `2460494` trước | Đã khắc phục chuẩn xác ở đợt `8fb594a` hiện tại |
| :--- | :--- | :--- |
| **`(10a)` Tổng lỗi `tsc`** | Log có `1.639` dòng lỗi nhưng báo cáo ghi `1.636`. | Trích xuất tự động bằng script từ [`docs/tsc_full_check.log`](tsc_full_check.log) (`238.652 B`): chính xác **`1.615`** dòng `error TS` (gồm `428` `TS6133`), khớp 1-1 giữa log và báo cáo; `tsconfig.homepage.json` = **`0`** lỗi. |
| **`(10b)` `d1_migration_verify.log`** | File cũ từ `03/12` (`total=71`, thiếu `0072`). | Làm mới trực tiếp tại [`docs/d1_migration_verify.log`](d1_migration_verify.log): **`schema_migrations total=73`**, `has_0072=true`, `has_0073=true`. |
| **`(10c)` Thời điểm chạy Test Suite** | Chạy trước commit cuối trên working tree. | Commit `8fb594a` lúc `15:16:27Z`, sau đó chạy trọn bộ `28/28` suite `npm test` + `test_cart_risk_browser.mjs` lúc **`15:17:12.521Z`–`15:18:20.993Z`** ngay trên checkout sạch `8fb594ab72c7beda522d824bd8363a0bab8ac73f` ([`docs/test_suite_full.log`](test_suite_full.log)). |
| **`(10d)` `live_endpoints_verify.log`** | Chạy trên `1785d1a` thay vì build cuối. | Chạy trực tiếp trên build cuối **`8fb594a`** (`EXPECTED_BUILD_ID=8fb594a`, `PRODUCTION_VERIFY_EXIT=0` tại [`docs/live_endpoints_verify.log`](live_endpoints_verify.log)). |
| **`(10e)` Deploy từ cây sạch** | Có 2 cảnh báo dirty-tree khi deploy. | Tách đường dẫn ghi log qua `D1_MIGRATE_LOG_PATH` khi deploy để `git status --porcelain` rỗng `100%` xuyên suốt `deploy:all` → **`0` cảnh báo uncommitted/dirty-tree** trong [`docs/deploy_all.log`](deploy_all.log). |
| **`(10f)` 5 điểm trích dẫn sai** | `marketingService`/`homepageSectionsService`; `cache_service` cho `no-store`; `ScamRiskModule` cho `B11`; `d1_ms` `9–10 ms`; thiếu grep `LEGACY_PEPPER_MIGRATION_ONLY` trong `rule10_scan.log`. | Đã hiệu chỉnh toàn bộ: (1) timeout `A1` ở `src/services/dataService.ts`; (2) `CDN-Cache-Control: no-store` ở `functions/_worker.ts`; (3) `B11` ở `src/components/seller/SellerCenterView.tsx`; (4) ghi rõ 5 mẫu `d1_ms` live (`22–32 ms` & `10–17 ms` tại HKG POP, `~235–256 ms` từ POP xa vùng D1 primary); (5) [`docs/rule10_scan.log`](rule10_scan.log) kèm dòng grep và `LEGACY_PEPPER_MIGRATION_ONLY_MATCHES=0`. |

---

## Danh Mục Ảnh Minh Chứng Live `1366×768` (`docs/visual_evidence/post_2460494_04_12/`)

1. `01_vi_notif_modal_search_uncovered_1366.webp` (`48.26 KB`) — Modal Thông báo trên `/` nằm gọn dưới `.shopee-sticky-header` (`185px > 173px`), thanh Search không bị che, `Escape` đóng ngay.
2. `02_en_cart_purged_clean_1366.webp` (`45.80 KB`) — Giỏ hàng `/en/` tự dọn sạch mục test `"600 x 600"` và chip tìm kiếm chỉ hiện 2 gói thật.
3. `03_en_admin_login_zero_csp_1366.webp` (`21.94 KB`) — Trang đăng nhập Admin `0` lỗi console CSP (`cspHeaderCount = 1` trên `/sync-bridge`).
4. `04_admin_sepay_disconnected_empty_1366.webp` (`88.42 KB`) — Module SePay nền tảng trống & ngắt kết nối hoàn toàn chờ chủ sàn tự nhập.
5. `05_en_admin_sidebar_chart_breakwords_1366.webp` (`69.41 KB`) — Sidebar `"Brand & Platform Name"` và Legend `"New Signups"` hiển thị trọn vẹn bằng `break-words`.
6. `06_en_admin_orders_single_screen_1366.webp` (`48.09 KB`) — Bảng Đơn hàng chuẩn Rule 9 `table-fixed w-full` (`overflowPx = 0`) tại `1366×768`.
7. `07_en_wallet_awaiting_setup_1366.webp` (`39.96 KB`) — Modal Ví khách (`z-50`, `pt-[180px]`) hiển thị chờ cấu hình cổng ngân hàng bên dưới thanh Search không bị che.
