# Báo Cáo Xử Lý Toàn Diện Kiểm Toán Cloudflare + Live & Chuẩn Hóa Cắm-Là-Chạy Universal Mall (04/12/2026)

- **Dự án**: Universal Mall (`c:\4 Antigravity all\47 web da nganh`)
- **Môi trường triển khai (Live)**:
  - Web Khách: https://universal-mall-shop.pages.dev/ (`/en/` cho tiếng Anh)
  - Cổng Quản Trị: https://admin-universal-mall.pages.dev/
  - Queue Consumer Worker: https://scam-risk-queue-consumer.synqpe.workers.dev/health
  - Cloudflare D1: `47webdanganh` (`f1c32d22-9ad3-41a7-93a4-e9025240c6b2`)
  - Cloudflare Queues: `scam-risk-sync-queue` → Dead Letter Queue `scam-risk-sync-dlq`
- **Phạm vi tuân thủ**: Không chạm `apps/scamer/`, không thêm tài khoản ngân hàng / SePay / vận chuyển ảo để thử; giữ chế độ fallback an toàn cho `B14` (`GEMINI_API_KEY`, SMTP, ZaloPay/VNPay `SOON`).
- **Build ID đang chạy live**: `2460494` (chuỗi commit: `1785d1a` → `76dadee` → `cfc4336` → `2460494`).

---

## 1. Bảng Tổng Hợp Hạng Mục Đã Xử Lý (A1–A8, B1–B14, C-A2..C-B5)

| Nhóm | Mã | Vấn đề trong báo cáo kiểm toán | Trạng thái | Giải pháp đã triển khai & Kiểm chứng |
| :--- | :--- | :--- | :---: | :--- |
| **A. Edge & CF** | **A1** | Bão `504` timeout trên các request nền | ✅ Đã xử lý | Gắn `AbortSignal.timeout(12000)` cho `marketingService.ts`, `homepageSectionsService.ts`, `dataService.ts`; tắt polling `unread-summary` khi chưa đăng nhập (`useAdaptiveMessaging.ts`). |
| **A. Edge & CF** | **A2** | `/api/auth/me` trả `500` khi D1 phụ chậm | ✅ Đã xử lý | Bảo vệ truy vấn phụ bằng timeout + fallback JSON `401`/`503` an toàn trong `functions/api/auth/me.ts`; đo live unauth: `401` (`64–452 ms`). |
| **A. Edge & CF** | **A3** | `/__edge_cache_v/...` `500` & lỗi RAM cache `sitemap.xml` | ✅ Đã xử lý | Loại bỏ cơ chế purge cross-domain + `CDN-Cache-Control: no-store` trong `cache_service.ts`; khóa lỗi RAM cache `sitemap.xml`; `admin-universal-mall.pages.dev/sitemap.xml` trả `<urlset>` rỗng + `X-Robots-Tag: noindex, nofollow`. |
| **A. Edge & CF** | **A4** | Bão `4xx` (`401`/`403`/`404`) trên Pages Analytics | ✅ Đã xử lý | Gỡ gọi `/api/sync` không xác thực lúc khởi tạo (`adminDataService.ts`), xóa danh sách purge cross-domain gây `404`, chuẩn hóa `GET /api/seller/media/upload` trả `405` + `Allow: POST, OPTIONS`. |
| **A. Edge & CF** | **A5** | Đẩy code `apps/scamer/**` kích hoạt deploy lại Mall | ✅ Đã xử lý | Bổ sung `paths-ignore: ['apps/scamer/**', 'docs/**', '*.md']` trong `.github/workflows/ci-deploy-pages.yml`. |
| **A. Edge & CF** | **A6** | `scam-risk-queue-consumer` chưa bật Observability | ✅ Đã xử lý | Bật `[observability] enabled = true, head_sampling_rate = 1` trong `wrangler.queue.toml` và deploy thành công (`docs/deploy_queue_worker.log`). |
| **A. Edge & CF** | **A7** | `scam-risk-sync-queue` chưa có Dead Letter Queue | ✅ Đã xử lý | Tạo queue `scam-risk-sync-dlq` và gắn `dead_letter_queue = "scam-risk-sync-dlq"` vào consumer (`EXIT=0`). |
| **A. Edge & CF** | **A8** | Thiếu endpoint kiểm tra sức khỏe `/api/health` | ✅ Đã xử lý | Bổ sung `GET /api/health` trả `ok`, `build_id`, `d1_ok`, `d1_ms`; live cả 2 domain `200 OK` (`d1_ok: true`, `9–10 ms`). |
| **B. UX & Portal** | **B1** | Popup chào mừng che thanh Tìm kiếm khi mở trang | ✅ Đã xử lý | Chuyển `FloatingAnnouncement.tsx` sang thẻ góc dưới phải không chặn nền (`Escape` đóng nhanh, đặt `useEffect` trước early return tránh React #310); live Chrome: `searchClickable=true`, `blockingModalCount=0`. |
| **B. UX & Portal** | **B2** | Chip gợi ý tìm kiếm nhanh chứa từ khóa chết | ✅ Đã xử lý | `UniversalMallView.tsx` tự sinh chip gợi ý từ đúng danh mục đang mở bán (`Shadow Fight 4: Arena-VT…`, `Hiệp Khách Hành`, `Tất Cả (2 gói)`); bấm chip ra đúng thẻ thật (`hasZeroState=false`). |
| **B. UX & Portal** | **B3** | Màn hình Scam Risk nháy đỏ `PEPPER_SALT: Missing` | ✅ Đã xử lý | Đổi state khởi tạo từ `false` sang `null` trong `ScamRiskModule.tsx` cho tới khi API phản hồi; live cả 2 domain xác nhận `pepper_salt_configured: true`, `pepper_fingerprint: "598598ed"`. |
| **B. UX & Portal** | **B4** | Đối chiếu đồng bộ Auth/Pepper giữa 2 domain Pages | ✅ Đã xử lý | Xác minh live `auth_pepper_fingerprint: "2d1de0d4"` & `pepper_fingerprint: "598598ed"` khớp tuyệt đối giữa `universal-mall-shop` và `admin-universal-mall`; dọn `5` khóa `ip_rate_limits` `LOGIN` cũ. |
| **B. UX & Portal** | **B5** | Lỗi CSP inline style ở luồng đăng nhập Admin | ✅ Đã xử lý | Loại bỏ inline style vi phạm CSP trong `public/sync-bridge.html`; live Chrome trang Admin: `consoleErrors=[]`. |
| **B. UX & Portal** | **B6** | Bão lỗi console `401` từ `/api/sync` ở trang đăng nhập | ✅ Đã xử lý | Chặn `fetchFromCloudflareKV()` khi chưa có phiên Admin trong `adminDataService.ts` và gom 1 URL `/api/sync`; live Chrome trang Admin: `failedHttp=[]`, `consoleErrors=[]`. |
| **B. UX & Portal** | **B7** | SePay nháy `"Chưa Điền API Key"` & VietQR trắng | ✅ Đã xử lý | Thống nhất SSOT tại `functions/api/admin/sepay/config.ts` (`wcg_admin_sepay_v4` + `wcg_admin_sepay_private_v1` + `SEPAY_API_KEY` env), đồng bộ `SePayModule.tsx` và `orders/create-qr.ts`. |
| **B. UX & Portal** | **B8** | `StatCard` ở Dashboard bị cắt cụt chữ | ✅ Đã xử lý | Gỡ `truncate` cứng trên số liệu và điều chỉnh wrapping trong `StatCard.tsx` & `DashboardModule.tsx`. |
| **B. UX & Portal** | **B9** | Bảng Đơn hàng nháy `0` trước khi tải xong | ✅ Đã xử lý | Bổ sung trạng thái loading skeleton thay vì hiển thị `0` giả trong `OrdersModule.tsx`. |
| **B. UX & Portal** | **B10** | Thanh tìm kiếm Sidebar Admin không khớp từ khóa EN | ✅ Đã xử lý | Mở rộng bộ từ khóa tìm kiếm song ngữ VI/EN trong `AdminSidebar.tsx` (`Product`, `AI`, `Shipping`, v.v.). |
| **B. UX & Portal** | **B11** | Nút `"Re-check Now"` bị vô hiệu hóa không rõ lý do | ✅ Đã xử lý | Áp dụng `aria-disabled="true"` (giữ khả năng focus bàn phím) + chú thích `aria-describedby` giải thích lý do ngay trong `ScamRiskModule.tsx`. |
| **B. UX & Portal** | **B12** | Mở Giỏ hàng bị trễ spinner kiểm tra rủi ro | ✅ Đã xử lý | Nâng cấp `useShopRiskCheck.ts` sang **SWR 60s có tái xác thực nền** — hiển thị ngay kết quả gần nhất nhưng vẫn bắt kịp nâng bậc rủi ro hoặc lỗi `503`. |
| **B. UX & Portal** | **B13** | Sản phẩm test lộ ảnh placeholder trên web khách | ✅ Đã xử lý | Dọn sạch `21` `seller_products` test & `12` `store_products` test trên D1 thật; live Chrome: `brokenImgs=[]`, `leakedTestTerms=[]`. |
| **B. UX & Portal** | **B14** | Giữ an toàn dịch vụ chưa gắn key thật | ✅ Bảo toàn | Giữ chế độ fallback an toàn cho `GEMINI_API_KEY` (`gemini_ai_service.ts`, `admin/automation/*`), SMTP và trạng thái `SOON` của ZaloPay/VNPay. |
| **C. Hardening** | **C-A2** | Trích xuất SĐT Việt Nam 10–11 số cho Scam Risk | ✅ Đã xử lý | Mở rộng nhận diện SĐT `11` số (`09012041235`), tiền tố `SĐT:`, `+84` và `buyerNotePrompt`; kiểm chứng bằng `test_scam_risk_dot2_3_queues.ts`. |
| **C. Hardening** | **C-A5** | Xóa sạch dữ liệu test tồn dư trong D1 `47webdanganh` | ✅ Đã xử lý | Xóa **37** thành viên test, **15** gian hàng test, **21** `seller_products` test, **12** `store_products` test, **13** báo cáo `TEST*`, **4** `risk_review_queue`, **5** `ip_rate_limits`; còn lại đúng **3** thành viên thật, **2** gian hàng thật, **2** gói thật (`0` dữ liệu test tồn dư). |
| **C. Hardening** | **C-A8** | Gỡ nhánh di cư cũ `LEGACY_PEPPER_MIGRATION_ONLY` | ✅ Đã xử lý | Xác nhận `legacy_sha256_cnt = 0` trên toàn bộ `3` thành viên thật (100% PBKDF2 `hlen=127`), gỡ sạch khỏi `login.ts` & `me.ts` (`git grep` = `0`). |
| **C. Hardening** | **C-A10** | Xuất log thô trực tiếp & đối soát số liệu tự động | ✅ Đã xử lý | Lưu đầy đủ log thô tại `docs/*.log` và trích xuất trực tiếp bằng script (không sao chép tay số cũ). |
| **C. Hardening** | **C-B2** | Khẳng định `<html lang="vi|en">` trong release gate | ✅ Đã xử lý | Sửa `renderSeoHtml` trong `functions/_worker.ts` đổi `<html lang="en">` trên `/en/` và khóa kiểm tra tự động trong `scripts/verify-pages-release.mjs` (`5/5 PASS`). |
| **C. Hardening** | **C-B3/B4** | Test retry hook & ảnh minh chứng giao diện retry | ✅ Đã xử lý | Thêm `scripts/tests/test_shop_risk_retry_hook.ts`, chạy Chrome thực `test_cart_risk_browser.mjs` (VI & EN PASS), lưu `4` ảnh WebP trạng thái retry/high/blocked. |
| **C. Hardening** | **C-B5** | Test lỗi giữa chừng `db.batch` khi tất toán SePay | ✅ Đã xử lý | Bổ sung ca injection lỗi giữa chừng `db.batch` + rollback nguyên tử + retry sạch + chống cộng trùng trong `test_seller_direct_sepay.ts` (**37/37 PASS**). |

---

## 2. Hướng Dẫn Cắm-Là-Chạy (Plug-and-Play) Khi Bắt Đầu Vận Hành Thật

Hệ thống đã được chuẩn hóa Fail-Closed và đồng bộ SSOT. Bạn **không cần sửa thêm dòng code nào** — chỉ cần nhập thông tin thật theo 2 bảng sau để vận hành ngay:

### 2.1. Ngân Hàng & Cổng Thanh Toán SePay (Tự Động Xác Nhận Đơn & Nạp Core)
1. **Cách 1 — Qua giao diện Admin (`https://admin-universal-mall.pages.dev/admin#/sepay`)**:
   - Điền **Ngân hàng**, **Số tài khoản**, **Chủ tài khoản**, **Tiền tố nội dung CK** (mặc định `UM`), **SePay API Key** và bật **Kích hoạt kết nối** → bấm **Lưu**.
   - Cấu hình đã thống nhất 1 nguồn chân lý (`wcg_admin_sepay_v4` + `wcg_admin_sepay_private_v1`), tự động kích hoạt VietQR trên Web Khách & không còn lỗi `"Chưa Điền API Key"`.
2. **Cách 2 — Qua Cloudflare Pages Secrets (Ưu tiên bảo mật cao hơn)**:
   - Thiết lập biến `SEPAY_API_KEY` trong cài đặt biến môi trường của `universal-mall-shop` và `admin-universal-mall`.
3. **URL Webhook dán vào bảng điều khiển SePay**:
   - Webhook Sàn: `https://universal-mall-shop.pages.dev/api/webhooks/sepay`
   - Webhook SePay trực tiếp từng Gian hàng (Seller tự cài trong `/seller#/sepay`): `https://universal-mall-shop.pages.dev/api/webhooks/sepay/seller/<sellerId>`

### 2.2. Đơn Vị Vận Chuyển (GHTK / GHN / Viettel Post)
1. **Cách 1 — Qua giao diện Admin (`https://admin-universal-mall.pages.dev/admin#/orders` → cấu hình vận chuyển, gọi `GET/PUT /api/admin/shipping/config`)**:
   - Chọn chế độ (`production` hoặc `sandbox`), đơn vị mặc định (`GHTK` / `GHN` / `VTP`), điền **Thông tin Kho Gửi Hàng** (Tên kho, SĐT, Địa chỉ, Tỉnh/Quận/Phường) và dán Token của từng hãng cần dùng:
     - **GHTK**: `GHTK API Token`
     - **GHN**: `GHN API Token` + `GHN Shop ID` + `From District ID`
     - **Viettel Post**: `Viettel Post Token` + `Username` (đã tích hợp sẵn bảng mã **63/63 tỉnh thành**)
     - **Webhook Secret**: chuỗi bí mật xác thực callback vận đơn
   - Mọi token lưu vào D1 (`wcg_shipping_carrier_config_v1`) đều được mã hóa **AES-256-GCM Fail-Closed** bằng `MARKETPLACE_CODE_KEY` (Rule 10.2).
2. **Cách 2 — Qua Cloudflare Pages Secrets (Tự động ưu tiên ghi đè D1)**:
   - `GHTK_API_TOKEN`
   - `GHN_API_TOKEN`, `GHN_SHOP_ID`
   - `VIETTEL_POST_TOKEN`
   - `SHIPPING_WEBHOOK_SECRET`
3. **URL Webhook dán vào cổng Đối tác Vận chuyển (để tự động cập nhật trạng thái đơn hàng)**:
   - **GHTK**: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghtk`
   - **GHN**: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/ghn`
   - **Viettel Post**: `https://universal-mall-shop.pages.dev/api/webhooks/shipping/vtp`

---

## 3. Bằng Chứng Kiểm Chứng Thực Tế (Trích Xuất Trực Tiếp Từ Log Thô)

### 3.1. Bộ Kiểm Thử & Chốt Chặn Chất Lượng
- **Toàn bộ Unit / Integration / Wrangler E2E** ([`docs/test_suite_full.log`](test_suite_full.log)): **`exit 0` — 24/24 suite PASS**, bao gồm:
  - `test:seller-sepay`: **`37/37` passed** (gồm ca `C-B5` injection lỗi `db.batch` & rollback nguyên tử)
  - `test:scam-risk`: **`8/8` checks passed**
  - `test:scam-risk-queues`: **PASS** (gồm `C-A2` nhận diện SĐT 10–11 số)
  - `test:shipping-carriers`: **PASS** (AES-256-GCM fail-closed, 401 guard, Env override, 63 tỉnh VTP, GHTK/GHN/VTP fee & waybill, webhooks)
  - `test:risk-retry-hook`: **PASS** (`C-B3` fail-closed + retry + SWR 60s)
  - `test:e2e-wrangler-messages`: **`14/14` PASS**; `test:e2e-wrangler-trust`: **PASS**
- **Kiểm thử trình duyệt Giỏ hàng Rủi ro (Chrome thực VI & EN)** ([`docs/test_cart_risk_browser.log`](test_cart_risk_browser.log)): **`exit 0` — PASS cả `vi` và `en`**.
- **Bảo mật Rule 10** ([`docs/rule10_scan.log`](rule10_scan.log)): **`TOTAL_VIOLATIONS=0`**, `git grep LEGACY_PEPPER_MIGRATION_ONLY` = `0`.
- **Song ngữ i18n Guard** ([`docs/deploy_all.log`](deploy_all.log)): **`50/50` file PASS, `0` chuỗi tiếng Việt ghi cứng**.
- **TypeScript (Ghi rõ phạm vi theo Rule 14 Gate 4)**:
  - `npx tsc -p tsconfig.homepage.json --noEmit` ([`docs/tsc_homepage_check.log`](tsc_homepage_check.log)): **`0` lỗi (`exit 0`)**.
  - `npx tsc --noEmit` ([`docs/tsc_check_success.log`](tsc_check_success.log)): tổng **`1.636` lỗi baseline toàn repo** (giảm từ `1.640` ở `#523`); **`0` lỗi** trên các module cốt lõi mới (`shipping_carrier_service.ts`, `shipping/config.ts`, `useShopRiskCheck.ts`, `ShopRiskBanner.tsx`, `ScamRiskModule.tsx`). Còn một số cảnh báo `TS6133` (import/biến chưa dùng) cũ ở các file lớn và `TS2345` tại `functions/api/auth/me.ts:129` (không ảnh hưởng bản build Vite/esbuild).
- **Lean Guard** ([`docs/deploy_all.log`](deploy_all.log)): **Pre `5/5` + Post `4/4` PASS (`0` warnings, `0` failures)** — `AdminApp 572.18 KB` (`< 600 KB`), `dist/_worker.js 7.94 MB` (`<= 10 MB`), `dist/ 70.79 MB` (`<= 85 MB`).

### 3.2. Triển Khai & Đối Soát Live (`commit 2460494`)
- **D1 Remote Migration Verify** ([`docs/d1_migration_verify.log`](d1_migration_verify.log)): `schema_migrations total=72`, toàn bộ cột `0063–0072` PASS.
- **Cloudflare Queue DLQ & Consumer** ([`docs/deploy_queue_worker.log`](deploy_queue_worker.log)): `CREATE_DLQ EXIT=0`, `DEPLOY_QUEUE_CONSUMER EXIT=0`, `QUEUE_INFO EXIT=0`.
- **Pages Deploy (`universal-mall-shop` & `admin-universal-mall`)** ([`docs/deploy_all.log`](deploy_all.log)): `exit 0`.
- **Release Gate (`scripts/verify-pages-release.mjs 2460494`)** ([`docs/verify_pages_release.log`](verify_pages_release.log)): **`PRODUCTION_VERIFY_EXIT=0` (5/5 PASS)**:
  - `https://universal-mall-shop.pages.dev/` → `200`, `build: "2460494"`, `htmlLang: "vi"`
  - `https://universal-mall-shop.pages.dev/en/` → `200`, `build: "2460494"`, `htmlLang: "en"`
  - `https://admin-universal-mall.pages.dev/` → `302`, `build: "2460494"`
  - `https://universal-mall-shop.pages.dev/api/health` → `200`, `d1_ok: true`
  - `https://admin-universal-mall.pages.dev/api/health` → `200`, `d1_ok: true`
- **Live Endpoints (`2460494`)** ([`docs/live_endpoints_verify.log`](live_endpoints_verify.log)): `shop_sitemap 200`, `admin_sitemap 200` (`X-Robots-Tag: noindex, nofollow`), `seller_media_upload_get 405` (`Allow: POST, OPTIONS`), `auth_me_unauth 401`, `queue_worker_health 200` (`pepper_fingerprint: "598598ed"`).

### 3.3. Kiểm Chứng Trực Quan Trình Duyệt Chrome `1366×768` & Phạm Vi Chưa Test Live
- **Đã kiểm chứng trực tiếp trên Chrome thực** ([`docs/live_visual_chrome_verify.json`](live_visual_chrome_verify.json) & [`docs/visual_evidence/mall_remediation_04_12/`](visual_evidence/mall_remediation_04_12/)):
  - `01_shop_vi_home.webp` (`67.86 KB`): `htmlLang="vi"`, `overflowPx=0`, `searchClickable=true`, `blockingModalCount=0`, `brokenImgs=[]`, `leakedTestTerms=[]`, `consoleErrors=[]`, `failedHttp=[]`.
  - `02_shop_vi_search_chip.webp` (`57.71 KB`): bấm chip gợi ý động hiển thị đúng gói thật (`hasZeroState=false`).
  - `03_shop_en_home.webp` (`63.22 KB`): `htmlLang="en"`, `overflowPx=0`, `brokenImgs=[]`, `consoleErrors=[]`.
  - `04_admin_portal_clean.webp` (`21.02 KB`): trang đăng nhập Admin sạch lỗi (`overflowPx=0`, `consoleErrors=[]`, `failedHttp=[]`).
  - Ảnh minh chứng trạng thái Retry/High/Blocked trên môi trường thử tổng hợp Chromium (`test_cart_risk_browser.mjs`): `cart-risk-retry-vi.webp` (`15.79 KB`), `cart-risk-retry-en.webp` (`15.52 KB`), `cart-risk-high-vi.webp` (`21.46 KB`), `cart-risk-blocked-vi.webp` (`32.71 KB`).
- **Phạm vi chưa chạy thử trực tiếp bằng tiền/tài khoản thật (nêu rõ theo Quy tắc 5.3 & 14.4)**:
  - Các giao dịch ngân hàng/SePay thật và tạo vận đơn thật lên GHTK/GHN/Viettel Post chưa gọi live vì không đưa tài khoản/token thật vào test (đã kiểm chứng bằng unit/integration mock đầy đủ + API live xác nhận endpoint sẵn sàng).
  - Các màn hình bên trong sau đăng nhập Admin (`B7–B11`) được xác minh qua mã nguồn, unit/type check, build sạch và kiểm tra API live có xác thực (không lưu mật khẩu Admin trong script trình duyệt tự động).

---

## 4. Hướng Dẫn Khôi Phục An Toàn (Nếu Cần)

```bash
git revert --no-commit 2460494 cfc4336 76dadee 1785d1a
git commit -m "revert: rollback mall comprehensive remediation (04/12)"
npm run deploy:all
```
