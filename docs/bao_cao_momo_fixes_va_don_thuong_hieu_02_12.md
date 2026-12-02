# Báo Cáo Đợt Vá Lỗi MoMo Gateway & Phiên Seller (`A1–A6`), Nâng Cấp Modal Admin/Seller & Dọn Dấu Vết Thương Hiệu Cũ (`B1–B4`, Migration `0067`) — 02/12/2026

- **Commit mã nguồn trên `origin/main`:** `bf2157e1d1c38876923f2304b2cac42153a9a0c6` (`60 files changed, 1994 insertions(+), 585 deletions(-)`)
- **Database D1 Production (`47webdanganh`):** Đã áp dụng & xác minh **Migration `0067`** (`schema_migrations total=67, has_0067=1`, tạo bảng `seller_momo_payment_sessions` + index `idx_smps_expires`).
- **Môi trường Production đang chạy (`HTTP/1.1 200 OK` xác minh trực tiếp):**
  - **Web Khách:** https://universal-mall-shop.pages.dev/ (deploy preview: https://7cd4079f.universal-mall-shop.pages.dev)
  - **Web Quản Trị:** https://admin-universal-mall.pages.dev/admin (deploy preview: https://22b52b8f.admin-universal-mall.pages.dev)
  - **API Thương Hiệu (`/api/brand`):** `"brandName": "Pine Universal Mall"`, `"telegramUrl": ""`, `"supportEmail": ""` (đã loại bỏ fallback `webcodegame_vn` & `hotro@webcodegame.vn` cũ).

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

1. **A1 — Tụt phiên Seller về Buyer & Kẹt skeleton vô hạn trên `/seller`:**
   - `src/components/seller/SellerPortalApp.tsx` thoát sớm ở nhánh `if (err?.name === 'AbortError') return;` khi hết giờ `10s`, bỏ sót việc đặt `loading = false` nên giao diện kẹt skeleton vô hạn thay vì hiện lỗi + nút Thử Lại.
   - Cookie `pine_auth_user` trước đây lưu cả mảng `orderHistory`/`transactions` vượt giới hạn `4096 bytes`, dẫn tới trình duyệt bỏ qua bản ghi cookie mới khi đổi tài khoản; đồng thời `refreshCurrentUserBalance()` không có `sessionGeneration` nên request đang bay có thể ghi đè phiên tài khoản mới.
2. **A2–A3 — Lỗi ngưỡng `< 1.000đ` MoMo, trùng phiên `gateway-init` & race IPN:**
   - `createMomoPaymentSession` trước đây tự nâng số tiền `< 1.000đ` lên `1.000đ` thay vì fail-closed; giao diện giỏ hàng cũng chưa khóa sẵn nút MoMo khi tổng nhóm `< 1.000đ`.
   - `gateway-init` chưa có bảng giữ phiên 15 phút (`seller_momo_payment_sessions`), và `processMomoIpnWebhook` kiểm tra idempotency bằng `SELECT` trước khi tất toán thay vì chiếm slot nguyên tử; đồng thời cần phân biệt đơn chờ giao mã thủ công (`anyManualCode = true`) với đơn trùng thanh toán thực sự (`REFUND_REQUIRED`).
3. **A4–A6 & Dialog Native Admin/Seller:**
   - 4 panel cổng thanh toán thiếu `AbortSignal.timeout(15000)` và reload toàn trang khi lưu; modal Nạp Mã Kho chưa đếm live số mã tách theo từng dòng / dấu phẩy; hộp thoại Khóa/Mở Khóa ở Admin & Seller còn dùng `window.prompt`/`window.confirm`.
4. **B1–B4 — Tồn dư thương hiệu cũ (`CodeGame Shop` / `webcodegame`):**
   - Fallback `https://t.me/webcodegame_vn`, `hotro@webcodegame.vn`, email log nội bộ `@webcodegame.vn` / `@codegame.shop`, domain `admin-code-game-shop` và cache Service Worker cũ (`v11`) còn sót rải rác trong code và JSON dự phòng.

---

## 2. Tổng Hợp Các Tệp Đã Sửa Theo Nhóm (`60` files trong commit `bf2157e1d1c38876923f2304b2cac42153a9a0c6`)

### Nhóm A1 — Session Atomicity, `/seller` Timeout & Đồng Bộ Đa Tab
- `src/components/seller/SellerPortalApp.tsx`: Tách cờ `didTimeout` để hạ `loading = false` khi hết `10s`, hiển thị `bootstrapError` + nút Thử Lại / Đăng Nhập Lại, xóa cache shop nếu `owner_member_id !== currentUserId`, fetch `cache: 'no-store'`.
- `src/services/dataService.ts`: Thêm `buildCompactCookieUser` (`< 1 KB`), cơ chế `sessionGeneration`, và `AbortSignal.timeout(12000)` + race guard cho `refreshCurrentUserBalance()`.
- `src/services/authService.ts`: `saveSession()` xóa nguyên tử cả 3 tầng (`localStorage`, `sessionStorage`, `cookie`) trước khi ghi phiên mới và phát `AUTH_UPDATED`; `logout()` phát `AUTH_LOGOUT`.
- `src/App.tsx`: Kiểm tra `prev.session_token !== u.session_token` & `prev.email !== u.email`, phát `AUTH_UPDATED` ở `<AuthModal>`, đồng bộ nhận sự kiện đa tab.
- `src/components/seller/SellerCenterView.tsx`: Xóa cache `sellerData`/`products`/`orders` khi `currentUserId` đổi; bổ sung `fetchSellerInfoSilent` khi lưu cấu hình tại chỗ.

### Nhóm A2–A3 — MoMo Fail-Closed, Lũy Đẳng 15 Phút, Atomic IPN & Hoàn Tiền 1-Click
- `functions/services/seller_momo_service.ts`: Fail-closed `< 1.000đ` (`SellerGatewayConfigError('MOMO_MIN_AMOUNT', ..., 400)`), thêm `seller_momo_payment_sessions`, atomic claim `INSERT OR IGNORE ... VALUES (..., 'PROCESSING', ...)` theo `UNIQUE INDEX idx_smt_gateway_trans_id`, chỉ tính phí/doanh số khi `settledCount > 0 || anyManualCode`, gắn `DUPLICATE_PAYMENT` + `REFUND_REQUIRED` + `security_logs` (`system@pine-mall.internal`), thêm `refundMomoTransaction` gọi MoMo v2 `/v2/gateway/api/refund`.
- `functions/services/seller_gateway_shared.ts`: Bảo vệ `if (parentOrderId && settledCount > 0)` trước khi cộng `gateway_fee_core`.
- `functions/api/seller-orders/multi/[id]/gateway-init.ts`: Tái sử dụng `pay_url` còn hạn 15 phút (`reused: true`) từ `seller_momo_payment_sessions`.
- `functions/api/admin/seller-momo/index.ts`: Bổ sung `POST /api/admin/seller-momo/transactions/:txId/refund` & `:txId/resolve` (quyền `SELLER_GATEWAYS_MANAGE`).
- `functions/services/d1_service.ts` & `scripts/verify-and-apply-d1-migrations.mjs`: Bổ sung Migration **`0067_seller_momo_sessions_and_refund_v1`**.

### Nhóm A4–A6 & Modal Song Ngữ VI/EN
- `src/components/seller/SellerMomoPanel.tsx`, `src/components/seller/SellerSepayManager.tsx`, `src/admin/modules/AdminMomoGatewayPanel.tsx`, `src/admin/modules/SellerSepayGatewayModule.tsx`: Gắn `AbortSignal.timeout(15000)`, màn lỗi + nút Thử Lại, thay toàn bộ `window.prompt`/`window.confirm` sang modal dialog trong ứng dụng song ngữ, bổ sung badge `CẦN HOÀN TIỀN` (`REFUND_REQUIRED`), nút `Hoàn MoMo 1-Click` và `Đánh dấu đã hoàn`.
- `src/components/cart/CartDrawerModal.tsx`: Khóa nút MoMo khi tổng nhóm `< 1.000đ` kèm gợi ý `sellerMomo.momoMinAmountHint`, bỏ nhấp nháy hộp cảnh báo vàng khi đang gửi hoặc chưa xác định `momo_allowed`.
- `src/components/seller/SellerCenterView.tsx`: Thêm đếm live *"Hệ thống sẽ nạp N mã"* + danh sách chip xem trước theo `/[\r\n,]+/` ở modal Nạp Mã Kho.
- `src/locales/vi.json` & `src/locales/en.json`: Bổ sung đầy đủ các khóa VI/EN đối xứng cho `sellerMomo`, `adminSellerMomo`, `adminSellerSepay`.

### Nhóm B1–B4 — Dọn Thương Hiệu Cũ & Nâng Cache PWA
- Gỡ bỏ fallback `https://t.me/webcodegame_vn` và `hotro@webcodegame.vn` (ẩn nút nhóm Telegram cũ ngoài UI khi chưa có link Pine mới; không ghi đè dữ liệu thật trong D1): `index.html`, `functions/_worker.ts`, `functions/services/brand_service.ts`, `src/utils/brandRuntime.ts`, `functions/services/telegram_service.ts`, `src/components/TelegramView.tsx`, `src/components/TelegramHomeBanner.tsx`, `src/components/mall/MallSupportModal.tsx`, `src/components/UserProfileModal.tsx`, `src/admin/modules/ContentCMSModule.tsx`, `src/admin/services/adminDataService.ts`, `functions/data/compact_canonical_state.json`, `functions/data/canonical_backup_state.json`, `src/data/canonical_backup_state.json`.
- Chuyển email hệ thống/log sang `@pine-mall.internal` / `@member.pine-mall.internal`: `functions/services/d1_service.ts`, `src/services/dataService.ts`, `functions/api/webhooks/sepay.ts`, `functions/api/admin/orders/[id]/refund.ts`, `functions/api/admin/sepay-credit.ts`, `src/components/SubmitCodeModal.tsx`.
- Xóa nhánh domain `admin-code-game-shop` / `admin-test-code-game-shop`: `src/App.tsx`, `src/admin/AdminApp.tsx`.
- Nâng PWA Service Worker cache `public/sw.js` lên `pine-mall-pwa-v12` (và cập nhật test liên quan `scripts/tests/test_seller_portal_standalone.ts`).

---

## 3. Kiểm Thử Đã Chạy & Bằng Chứng Thực Tế

| Hạng mục kiểm tra | Tệp Log / Bằng chứng | Kết quả ghi nhận |
| :--- | :--- | :--- |
| Unit/Integration MoMo & Migration `0067` | `docs/momo_p1_test.log` | **`42/42 checks passed`** (exit `0`) |
| Toàn bộ Test Suite (`17` suites) | `docs/test_full_check.log` | **Exit `0`** (`ALL E2E WRANGLER TRUST & MIGRATION CHECKS PASSED`) |
| Kiểm tra Đa ngôn ngữ (`48` files UI) | `docs/i18n_full_check.log` | **`48/48` PASS**, `0` chuỗi tiếng Việt ghi cứng |
| Quét Bảo Mật Rule 10 | `docs/rule10_scan.log` | **`TOTAL_VIOLATIONS=0`** |
| Build & Lean Guard Budget | `docs/build_success.log`, `docs/lean_guard_check_success.log` | **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`AdminApp 570.58 KB`, `dist/_worker.js 7.60 MB`, `dist/ 70.32 MB`) |
| TypeScript Baseline (`npx tsc --noEmit`) | `docs/tsc_full_check.log` | Tổng `1.641` lỗi baseline (giảm từ `1.646`; `0` lỗi mới ở các file đã sửa) |
| Remote D1 Migration `0067` | `docs/d1_migration_verify.log` | `schema_migrations total=67, has_0067=1`, `seller_momo_payment_sessions=true` |
| Deploy Cloudflare Pages | `docs/deploy_all.log` | Thành công 2 project (`universal-mall-shop` & `admin-universal-mall`), HTTP `200 OK` |

### Bằng Chứng Trình Duyệt Thật (Chromium `1366×768`, `http://127.0.0.1:8797`, `overflowPx=0`, `consoleErrors=0`)
- **Log máy tổng hợp:** `docs/visual_evidence/momo_fixes_and_brand_cleanup/antigravity_visual_check.log`
- **7 ảnh WebP lưu trữ trong repo:**
  1. `docs/visual_evidence/momo_fixes_and_brand_cleanup/01_a1_seller_sepay_after_switch.webp` (`59.54 KB`) — Chuyển từ Buyer -> Logout -> Seller -> `/seller#/sepay` giữ nguyên phiên Seller.
  2. `docs/visual_evidence/momo_fixes_and_brand_cleanup/02_a4_seller_momo_inplace_save.webp` (`45.21 KB`) — Lưu cấu hình MoMo tại chỗ (`HTTP 200`).
  3. `docs/visual_evidence/momo_fixes_and_brand_cleanup/03_a6_paste_3_codes_preview.webp` (`11.85 KB`) — Dán 3 dòng hiện *"Hệ thống sẽ nạp 3 mã"* + chip xem trước.
  4. `docs/visual_evidence/momo_fixes_and_brand_cleanup/04_a5_cart_200_core_disabled.webp` (`36.23 KB`) — Đơn `200đ` khóa nút MoMo + gợi ý `< 1.000đ`.
  5. `docs/visual_evidence/momo_fixes_and_brand_cleanup/05_a5_cart_1000_momo_payurl_ready.webp` (`38.82 KB`) — Đơn `1.000đ` tạo `payUrl` Sandbox thật `test-payment.momo.vn`, `reused=true` và IPN giao mã `PASTE-LINE-02` trong `0s`.
  6. `docs/visual_evidence/momo_fixes_and_brand_cleanup/06_admin_momo_lock_modal_and_refund.webp` (`29.44 KB`) — Modal khóa trong ứng dụng + badge `CẦN HOÀN TIỀN` + nút `Hoàn MoMo 1-Click`.
  7. `docs/visual_evidence/momo_fixes_and_brand_cleanup/07_en_seller_momo_bilingual.webp` (`17.32 KB`) — Giao diện `/en/seller#/sepay` không rò rỉ chuỗi tiếng Việt.

---

## 4. Khôi Phục An Toàn & Điểm Chờ Cấu Hình Từ Chủ Sàn

- **Lệnh khôi phục code khi cần (không xóa dữ liệu):**
  ```bash
  git revert bf2157e1d1c38876923f2304b2cac42153a9a0c6
  ```
  *(Migration `0067` chỉ tạo mới bảng `seller_momo_payment_sessions` nên tương thích ngược an toàn).*
- **Giới hạn & hạng mục chờ thông tin chính thức của bạn:**
  - Kênh **Telegram** và **Email hỗ trợ** fallback mặc định đang để trống (`""`) nhằm giữ nguyên dữ liệu live trong D1 và không trỏ về kênh `webcodegame` cũ; `EMAIL_FROM` dự phòng ở handler gửi mail giữ nguyên chờ domain gửi mail đã xác thực của Pine.
  - Tính năng hoàn tiền MoMo `POST /v2/gateway/api/refund` đã kiểm chứng với Sandbox & mock unit test; trên production thật cần tài khoản MoMo Merchant Business có quyền Refund API hoạt động.
