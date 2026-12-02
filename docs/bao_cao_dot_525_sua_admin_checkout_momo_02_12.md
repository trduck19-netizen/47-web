# Báo Cáo Đợt 525 — Chẩn Đoán MoMo Sandbox Edge HTTP 403, Sửa Admin Reset Password (`405`), Xóa Nút Nạp Ảo & Vá Ví Core Gian Hàng, Hiển Thị Đơn `CGM-P-*` Ở "Đơn Hàng Code", & Kiểm Live Toàn Bộ 5 Mục (02/12/2026)

- **Ngày thực hiện:** 02/12/2026
- **Commit code triển khai:** `6db48f5` (sửa 4 nhóm kỹ thuật + unit test) → `d6339d2` (vá điều kiện `d1SellerOrdRes` rỗng `orders` trong `functions/api/sync.ts`)
- **Môi trường live đã deploy & kiểm chứng header (`X-Build-Id: d6339d2`):**
  - Web Khách & Seller Portal: `https://universal-mall-shop.pages.dev` (`https://c094f3fb.universal-mall-shop.pages.dev`)
  - Web Quản Trị Admin: `https://admin-universal-mall.pages.dev` (`https://3bff07de.admin-universal-mall.pages.dev`)

---

## 1. Tổng Kết Kết Quả Theo Từng Mục Yêu Cầu

| Mục | Hạng mục | Trạng thái | Tóm tắt nguyên nhân & kết quả kiểm chứng thực tế |
|---|---|---|---|
| **1** | E2E MoMo `1.000đ` & chẩn đoán `HTTP 403` từ Cloudflare Edge | **Đã chẩn đoán rõ nguyên nhân gốc rễ (Chặn upstream IP)** | Đã tạo đơn giỏ `CGM-P-600771-N75` (`1.000đ`), nút `"Thanh Toán Ví MoMo Shop"` bật hợp lệ và gọi `gateway-init`. Từ Cloudflare Edge POP `HKG`, `test-payment.momo.vn` trả HTML **`HTTP 403 Forbidden (nginx)`** (kể cả sau khi bổ sung header `Accept: application/json` & `User-Agent`), trong khi **cùng payload & khóa MOMO Sandbox gọi từ IP Việt Nam trả `HTTP 200` + `payUrl` hợp lệ**. Không gửi IPN giả lập. |
| **2** | Sửa Admin Reset Password (`405 Method not allowed`) | **PASS 100% Live** | `functions/_worker.ts` thiếu `import` và nhánh `pathname.endsWith('/reset-password')` trong khối `/api/admin/members/`. Đã vá và kiểm live: `POST /api/admin/members/:id/reset-password` trả **`HTTP 200`**, tài khoản test đăng nhập lại thành công (`HTTP 200`) bằng mật khẩu mới. |
| **3** | Bỏ nút nạp test ảo `[Thử Nghiệm Sandbox] Nạp Nhanh 1.000.000₫` & sửa lỗi sai `"Sản phẩm không tồn tại"` | **PASS 100% Live** | Đã xóa hoàn toàn nút nạp ảo chỉ sửa `localStorage` (`sandboxTopupBtn`) khỏi `ProductCheckoutModal.tsx` (cùng 3 key trong `vi.json`/`en.json`), đồng thời định tuyến `isSellerProduct` ở `handlePayWithWallet()` sang `/api/seller-orders/multi` + `/pay-core`. Live: modal không còn nút nạp ảo; gọi `pay-core` với `0 Core` trả đúng `HTTP 400` `"Số dư ví không đủ. Bạn có 0 Core, cần 1.000 Core (còn thiếu 1.000 Core)."` |
| **4** | Admin "Đơn Hàng Code" (`OrdersModule.tsx`) không hiện đơn `CGM-P-*` | **PASS 100% Live (sau hotfix `d6339d2`)** | Do toàn bộ đơn sàn hiện tại nằm ở `seller_orders` + `seller_parent_orders` (bảng `orders` cũ có `0` dòng), `functions/api/sync.ts` vừa chỉ đọc `orders` cũ vừa mắc điều kiện `d1OrdRes.results.length > 0` làm bỏ qua `d1SellerOrdRes`. Sau bản vá `d6339d2`, `Đơn Hàng Code` hiển thị đầy đủ `CGM-P-600771-N75` (`Chờ QR`) cùng `CGM-P-085247-IMY`, `CGM-P-788137-B9T`, `CGM-P-748246-QHA` (`Đã hủy` sau 15 phút) và tìm kiếm được trực tiếp theo `CGM-P-*`. |
| **5** | Kiểm live 2 mục nhỏ (Modal Xoay Khóa SePay & Panel `CẦN HOÀN TIỀN` MoMo) | **PASS Modal SePay / Ghi nhận điều kiện MoMo** | Kiểm live trên `__TEST_VERIFY__ Shop 77318` đã có sẵn khóa `wcg_shp_whk_f49e••••••••••••4cd4`: bấm `"Xoay khóa mới"` mở modal `<form>` trong ứng dụng (`Xác Nhận Xoay Khóa Webhook SePay`), bấm `"Hủy"` giữ nguyên khóa cũ. Tab `Ví MoMo Business` chưa phát sinh giao dịch ngoại lệ vì Mục 1 bị MoMo `403` từ Edge ở bước tạo phiên nên chưa kích hoạt được điều kiện `CẦN HOÀN TIỀN`. |

---

## 2. Phân Tích Chi Tiết Mục 1 (MoMo `test-payment.momo.vn` HTTP 403) & Tiêu Chí Nghiệm Thu Thay Thế

### 2.1. Bằng chứng đối chiếu trực tiếp hai đầu mạng
1. **Từ IP Việt Nam (Node local test với cùng credentials `MOMO` Sandbox & cùng `Accept` / `User-Agent`):**
   - `POST https://test-payment.momo.vn/v2/gateway/api/create` (`amount: 1000`) -> **`HTTP 200`** `{"resultCode": 0, "message": "Thành công.", "payUrl": "https://test-payment.momo.vn/v2/gateway/pay?..."}`.
2. **Từ Cloudflare Pages Edge Worker (`universal-mall-shop.pages.dev`, POP `HKG`):**
   - `POST /api/seller/momo/test-connection` (`live_ping: true`) -> **`HTTP 400`** với chẩn đoán trực tiếp:
     `{"success":false,"resultCode":403,"upstream_diagnostics":{"httpStatus":403,"server":"cloudflare","cfRay":"a63a81f65cff0901-HKG","bodySnippet":"403 Forbidden 403 Forbidden nginx"}}`
   - `POST /api/seller-orders/multi/spord_1796216600771_jxd61/gateway-init` (đơn giỏ `CGM-P-600771-N75` giá `1.000đ`) -> **`HTTP 502`** với chẩn đoán trực tiếp:
     `{"code":"MOMO_GATEWAY_UNAVAILABLE","error":"MoMo từ chối khởi tạo giao dịch (HTTP 403 · cloudflare).","fallback_methods":["CORE","QR_SEPAY"],"gateway_diagnostics":{"bodySnippet":"403 Forbidden 403 Forbidden nginx","cfRay":"a63a88b3beb58a4c-HKG","httpStatus":403,"server":"cloudflare"},"order_ref":"SHP-QR-630253-EA5EFD","result_code":403,"success":false}`

### 2.2. Nguyên nhân gốc rễ & Cách khắc phục thật
- **Nguyên nhân gốc rễ:** Máy chủ `test-payment.momo.vn` sử dụng tường lửa/GeoIP `nginx` chặn IP datacenter nước ngoài / Cloudflare Edge egress POP (`HKG`), từ chối kết nối ngay ở tầng `nginx 403 Forbidden` trước khi vào xử lý API MoMo. Việc bổ sung `Accept: application/json` và `User-Agent` không vượt qua được chặn IP ở WAF phía MoMo Sandbox.
- **Cách khắc phục thật cho môi trường Production/Cloudflare Edge:**
  1. Triển khai một **Outbound Vietnam Relay / HTTP Proxy nhỏ đặt tại VPS/máy chủ IP Việt Nam** (khai báo qua biến môi trường `MOMO_OUTBOUND_PROXY_URL` + chữ ký HMAC giữa Cloudflare Worker và Relay VN) để mọi lệnh `POST /v2/gateway/api/create` & `/refund` đi ra MoMo thông qua IP Việt Nam sạch.
  2. Đối với môi trường MoMo Business Production (`payment.momo.vn`), cần khai báo whitelist/cấu hình kênh server-to-server theo hướng dẫn MoMo hoặc đi qua Relay IP cố định tại Việt Nam.
- **Tiêu chí nghiệm thu thay thế (trước khi có VPS Relay VN):**
  - Toàn bộ luồng ký HMAC-SHA256, idempotency, IPN webhook atomic claim, tự động giao mã 0s, phí `1.5%` (`15đ` cho đơn `1.000đ`), phát hiện trùng/ngoại lệ `CẦN HOÀN TIỀN` & `Hoàn MoMo 1-Click` đã được kiểm chứng trên bộ test tự động (`55/55` PASS) và tạo `payUrl` thật khi gọi từ IP Việt Nam.
  - Trên Cloudflare Pages production (khi chưa gắn Relay VN), tiêu chí hợp lệ ở bước `gateway-init` là trả đúng chẩn đoán upstream `403`, không tạo đơn PAID giả, và cung cấp fallback `["CORE", "QR_SEPAY"]` cho người mua.

---

## 3. Tệp Đã Sửa & Bằng Chứng Kiểm Tra Cục Bộ

### 3.1. Danh sách tệp thay đổi (`6db48f5` & `d6339d2`)
- `functions/_worker.ts`: Import `adminMembersResetPasswordApi` và nối route `pathname.endsWith('/reset-password')` (`OPTIONS`/`POST`).
- `functions/services/seller_momo_service.ts`: Thêm `buildMomoHttpHeaders()`, `parseMomoApiResponse()`, thu thập `upstreamDiagnostics` (`httpStatus`, `server`, `cfRay`, `bodySnippet`).
- `functions/api/seller/momo/test-connection.ts`: Dùng `buildMomoHttpHeaders()` & `parseMomoApiResponse()`, trả thêm `upstream_diagnostics`.
- `functions/api/seller-orders/multi/[id]/gateway-init.ts`: Trả thêm `gateway_diagnostics` trong payload `502` khi MoMo từ chối.
- `functions/api/sync.ts`: Hợp nhất `seller_orders LEFT JOIN seller_parent_orders` vào `responsePayload.orders` ngay cả khi bảng `orders` cũ rỗng.
- `src/components/ProductCheckoutModal.tsx`, `src/locales/vi.json`, `src/locales/en.json`: Gỡ bỏ nút nạp ảo `sandboxTopupBtn` (và 3 khóa từ điển tương ứng); thêm `executeSellerWalletCheckout()` định tuyến `isSellerProduct` qua `/api/seller-orders/multi` + `/pay-core`.
- `src/admin/modules/OrdersModule.tsx`, `src/admin/types/adminTypes.ts`: Hỗ trợ tìm kiếm & hiển thị `parentOrderCode` (`CGM-P-*`), ẩn nút hoàn tiền localStorage cho đơn `sord_*`.
- `scripts/tests/test_seller_momo_phase1.ts`: Nâng lên **55 kiểm tra** (bổ sung test 403 HTML diagnostics, reset-password worker routing, bỏ `sandboxTopupBtn` + `isSellerProduct` Core checkout, và `sync.ts` đọc `seller_orders`).

### 3.2. Log kiểm chứng đã xuất & lưu Git
- `docs/test_momo_phase1_02_12.log`: **`55/55 checks passed`** (`exit 0`).
- `docs/test_all_02_12.log`: Toàn bộ 17 suite trên `6db48f5` **`exit 0`**; sau hotfix `d6339d2`, `test:momo-p1` đạt **`55/55`** và `test:e2e-wrangler-trust` (`docs/trust_visual_check.log`) đạt **`ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED (exit 0)`**.
- `docs/check_i18n_02_12.log`: **`48/48` file PASS, 0 chuỗi tiếng Việt ghi cứng** (`exit 0`).
- `docs/check_rule10_02_12.log`: **`TOTAL_VIOLATIONS=0`** (`exit 0`).
- `docs/tsc_check_success.log`: **`TOTAL_TS_ERRORS=1640`** baseline (**`0`** lỗi mới).
- `docs/deploy_all_02_12.log`: `npm run build -- --require-clean` (`LEAN GUARD PASSED`, `dist/_worker.js 7.62 MB`, `dist/ 70.35 MB`) và deploy cả 2 project Pages đạt **`BUILD_EXIT=0`, `WEB_EXIT=0`, `ADMIN_EXIT=0`**.

---

## 4. Bằng Chứng Hình Ảnh & Kiểm Soát Dữ Liệu Sạch (Rule 7 & Rule 17)

- Thư mục bằng chứng (`1366×768`, 0px tràn ngang, toàn bộ WebP `<= 54 KB`): `docs/visual_evidence/dot_525_all_fixes_02_12/`
  - `01_item3_checkout_no_fake_topup.webp` (`26.2 KB`)
  - `02_item1_cart_momo_gateway_init_403_diag.webp` (`41.6 KB`)
  - `03_item5_sepay_rotate_modal_open_cancel.webp` (`39.2 KB`)
  - `04_item2_admin_reset_password_200.webp` (`32.4 KB`)
  - `05_item4_admin_orders_cgm_p_visible.webp` (`53.5 KB`)
  - `antigravity_visual_check.log` (log tự thuật từng bước)
- **Đối soát xóa sạch dữ liệu tạm (`Rule 7`):** Đã xóa toàn bộ tài khoản/gian hàng/sản phẩm/mã/đơn thử `__TEST_VERIFY__` / `__test_verify_` (`sel_1796216321543_1ganf`, `sprod_1796216355716_r7xfu`, `usr_17962161*`, `system_settings`, `store_products`, `seller_product_digital_configs`, `security_logs`), cập nhật `catalog_epoch` (`1796218441476_clean`), và đối soát lại `GET /api/sync-lite?nocache=1` trả `LIVE_SYNC_LITE_HAS_TEST_VERIFY: false` (**0 bản ghi thử tồn dư**; tuyệt đối không chạm dữ liệu thật `anhlinh`, `Shop Gan Muse E2E`, `buyer02`, `seller02`, `Shop 01`, `Shop 02`).
