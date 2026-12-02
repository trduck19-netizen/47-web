# Báo Cáo Đợt Phát Hành: Vá Lỗi A1 Hai Chiều, Dọn Nhánh Cũ `App.tsx`, Modal SePay, Hoàn MoMo 1-Click Cho Chủ Shop & Clean Build (`02/12/2026`)

> **Commit phát hành mã nguồn**: `30de583` (`X-Build-Id: 30de583`, `X-Version: 1.0.0-30de583`)  
> **Web Khách & Seller Portal**: https://universal-mall-shop.pages.dev (Preview deployment: https://0d17e8d5.universal-mall-shop.pages.dev — HTTP `200 OK`, `X-Build-Id: 30de583`)  
> **Web Quản Trị (Admin Portal)**: https://admin-universal-mall.pages.dev (Preview deployment: https://d3425123.admin-universal-mall.pages.dev — HTTP `200 OK`, `X-Build-Id: 30de583`)  
> **CSDL D1 Production (`47webdanganh`)**: Đã xác minh qua Cloudflare MCP (`v3-prod`, APAC/HKG): `67` migrations đã áp dụng đầy đủ (`seller_momo_config`, `seller_momo_payment_sessions`, `seller_momo_transactions` 15 cột).

---

## 1. Tóm Tắt Nguyên Nhân Gốc Rễ & Thay Đổi Đã Áp Dụng

### 1.1. A1 — Chuyển Đổi Tài Khoản Buyer ↔ Seller Nguyên Tử & Loại Bỏ Timeout `/seller`
- **Nguyên nhân gốc rễ**:
  1. `persistUserMultiTier()` trong [dataService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts) bọc cả 3 tầng `localStorage`, `sessionStorage` và `document.cookie` trong cùng một khối `try/catch`, đồng thời ghi trùng bản sao `pine_persistent_account`. Khi `localStorage` báo `QuotaExceededError`, phần ghi `sessionStorage`/`cookie` phía sau bị bỏ qua, khiến khi F5 trình duyệt phục hồi nhầm tài khoản cũ.
  2. `getCurrentUser()` tự ý gọi lại `persistUserMultiTier()` mỗi lần đọc, và luồng đồng bộ nền `syncWithCloudflareKV()` / `refreshCurrentUserBalance()` chạy ngay cả trên tuyến `/seller` / `/en/seller`, gây tranh chấp kết nối và lỗi timeout khi tải Seller Portal.
  3. Cache gắn theo tài khoản (`pine_orders`, `pine_claimed_giveaways`, `pine_admin_*`, `pine_my_mission_rewards_v1`) không được làm sạch khi đăng xuất hoặc đổi phiên.
- **Giải pháp & Tệp đã sửa**:
  - [dataService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts): Tách `try/catch` độc lập cho từng tầng lưu trữ, bỏ ghi trùng `pine_persistent_account`, tự dọn cache nặng không thiết yếu khi `QuotaExceededError`; bổ sung `expireAuthCookies()`, `bumpSessionGeneration()`, xóa cache theo tài khoản trong `clearUserMultiTier()`, bỏ gọi `persistUserMultiTier()` trong `getCurrentUser()`, và bỏ qua đồng bộ Mall trên tuyến Seller Portal.
  - [authService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/authService.ts): `saveSession()` gọi `clearUserMultiTier({ keepExplicitLogout: false })` trước khi lưu token và thông tin tài khoản mới.
  - [App.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/App.tsx): Đồng bộ sự kiện `AUTH_LOGOUT` / `AUTH_UPDATED`, nâng cấp hàm `syncUser` đối chiếu `email`/`displayName`/`session_token` và bỏ qua tuyến `/seller`; xóa sự kiện phát trùng trong `<AuthModal onSuccess>`.
  - [UserProfileModal.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/UserProfileModal.tsx): Ràng buộc `freshUser.id === expectedUserId` trong callback làm mới số dư.
  - [SellerPortalApp.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerPortalApp.tsx) & [SellerCenterView.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerCenterView.tsx): Tăng timeout bootstrap từ `10000ms` lên `15000ms` và gắn `AbortSignal.timeout(15000)` + `cache: 'no-store'` cho 7 truy vấn dữ liệu Seller.

### 1.2. Dọn Sạch 4 Nhánh Thương Hiệu Cũ (`App.tsx`) & 4 Hộp Thoại Native SePay (`SellerSepayManager.tsx`)
- [App.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/App.tsx): Xóa triệt để kiểm tra slug cũ `admin-code-game-shop` / `admin-test-code-game-shop`, bộ lọc `'WEB CODE GAME'` / `'WEB CODE'`, và biến `isLegacyCodeGamePopup`.
- [SellerSepayManager.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerSepayManager.tsx): Thay toàn bộ 4 hộp thoại trình duyệt `window.confirm` / `window.prompt` (xoay khóa Webhook, gỡ token API, thanh toán công nợ 1-click, đánh dấu ngoại lệ đã xử lý) bằng modal `<form role="dialog">` trong ứng dụng song ngữ VI/EN ([vi.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/vi.json), [en.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/en.json)) kèm `AbortSignal.timeout(15000)`.

### 1.3. Badge `CẦN HOÀN TIỀN` & Nút Hoàn MoMo 1-Click Cho Chủ Gian Hàng (`OWNER`)
- [functions/api/seller/momo/transactions.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/seller/momo/transactions.ts) & [functions/_worker.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/_worker.ts): Thêm API `POST /api/seller/momo/transactions/:txId/refund` (`handleRefundSellerMomoTx`, chỉ cho phép `OWNER` trên đúng giao dịch ngoại lệ thuộc shop), gọi API MoMo `/v2/gateway/api/refund`, cập nhật `status = 'REFUNDED'`, `exception_code = 'REFUNDED_BY_SELLER'` và ghi log `SELLER_MOMO_TRANSACTION_REFUNDED`; bổ sung `'REFUNDED'` vào bộ lọc `success`.
- [SellerMomoPanel.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerMomoPanel.tsx): Hiển thị badge `CẦN HOÀN TIỀN` / `REFUND REQUIRED`, nút `Hoàn MoMo 1-Click` / `1-Click MoMo Refund`, và modal xác nhận 2 chế độ (`refund` | `resolve`).

### 1.4. Ép Clean Build Trước Deploy (`--require-clean`) & Sửa CSP `worker-src 'self' blob:`
- [scripts/build.cjs](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/build.cjs) & [package.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/package.json): Bổ sung cờ `--require-clean` / `STRICT_CLEAN_BUILD=1` và tích hợp `-- --require-clean` vào `deploy`, `deploy:admin`, `deploy:all` để khóa `X-Build-Id` đúng với commit sạch.
- [public/_headers](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/_headers): Thêm `worker-src 'self' blob:` vào `Content-Security-Policy` để `canvas-confetti` chạy mượt không phát sinh lỗi CSP console trên Chromium.

---

## 2. Kết Quả Kiểm Thử Tự Động & Đóng Gói (Trích Xuất Từ Log Thô)

| Hạng mục kiểm tra | Kết quả thực tế | Bằng chứng log |
|---|---|---|
| MoMo Phase 1 & A1–A6 Suite (`npm run test:momo-p1`) | **`47/47 checks passed`** (exit `0`) | [docs/momo_p1_test.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/momo_p1_test.log) |
| Full Suite (`npm test` — toàn bộ 17 suite kể cả Messaging `14/14` & Trust/Holiday) | **Exit `0`** | [docs/test_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_full_check.log) |
| Quét chuỗi I18N (`npm run check:i18n`) | **`48/48` file PASS, 0 chuỗi cứng** | [docs/i18n_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/i18n_full_check.log) |
| Quét bảo mật bí mật (`npm run check:rule10`) | **`TOTAL_VIOLATIONS=0`** | [docs/rule10_scan.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/rule10_scan.log) |
| Build & Lean Guard (`npm run build` + `npm run check:lean`) | **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`AdminApp 570.58 KB`, `dist/_worker.js 7.61 MB`, `dist/ 70.33 MB`) | [docs/build_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/build_success.log) / [docs/lean_guard_check_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_guard_check_success.log) |
| Kiểm tra kiểu (`npx tsc --noEmit`) | `TOTAL_TS_ERRORS=1640` baseline (`SellerPortalApp.tsx=0`, `SellerSepayManager.tsx=0`, `SellerMomoPanel.tsx=0`, `transactions.ts=0`) | [docs/tsc_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_full_check.log) |
| Xác minh D1 Production & Deploy 2 Pages | D1 `schema_migrations = 67` (Cloudflare MCP); 2 dự án Pages deploy sạch từ `30de583` | [docs/d1_migration_verify.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/d1_migration_verify.log) / [docs/deploy_all.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/deploy_all.log) |

---

## 3. Kiểm Chứng Chromium Thực (`1366×768`) & MoMo Sandbox 1.000đ + IPN 0 Giây

Thực thi trên Wrangler cục bộ cô lập `http://127.0.0.1:8798` (`overflowPx=0`, `consoleErrors=0`, `brokenImages=0`, `nativeDialogTriggered=false`), lưu toàn bộ **8 ảnh WebP (12 KB – 57.71 KB)** và nhật ký tại [antigravity_visual_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/antigravity_visual_check.log):

1. **A1 hai chiều + Reload**: Buyer -> Đăng xuất -> Seller (`MoMo Test Seller 02`, `WCG-213886UA`) -> Reload giữ đúng Seller ([01_a1_seller_after_switch_reload.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/01_a1_seller_after_switch_reload.webp)); chiều ngược Seller -> Đăng xuất -> Buyer (`MoMo Test Buyer 02`) -> Reload giữ đúng Buyer ([08_a1_buyer_reverse_switch_reload.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/08_a1_buyer_reverse_switch_reload.webp)).
2. **Modal SePay trong ứng dụng**: Bấm `Xoay khóa mới` mở modal `Xác Nhận Xoay Khóa Webhook SePay` (`nativeDialogTriggered: false`) ([02_sepay_rotate_key_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/02_sepay_rotate_key_modal.webp)).
3. **Seller MoMo `CẦN HOÀN TIỀN` & Hoàn MoMo 1-Click**: Giao dịch `90011223344` (`ORD-DUP-VIS-01`) hiển thị badge `CẦN HOÀN TIỀN` và mở modal `Hoàn Tiền MoMo Business 1-Click` ([03_seller_momo_refund_required_badge.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/03_seller_momo_refund_required_badge.webp), [04_seller_momo_1click_refund_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/04_seller_momo_1click_refund_modal.webp)). Endpoint hoàn tiền đã gọi MoMo Sandbox API v2 và xử lý phản hồi cấu trúc an toàn (giao dịch giả lập `90011223344` trả HTTP `502` `result_code: 43`).
4. **A6 Dán 3 mã nhiều dòng**: Modal nạp kho hiển thị đúng *"Hệ thống sẽ nạp 3 mã"* + 3 chip xem trước và nạp `201 Created` ([05_a6_codes_paste_preview.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/05_a6_codes_paste_preview.webp)).
5. **Song ngữ `/en/seller#/sepay`**: `REFUND REQUIRED` / `1-Click MoMo Refund` hiển thị đúng tiếng Anh với `overflowPx: 0` ([07_en_seller_momo_bilingual.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/07_en_seller_momo_bilingual.webp)). *Ghi chú phạm vi*: 4 nhãn số tiền định dạng số giữ ký hiệu đơn vị `đ`.
6. **Checkout 1.000đ MoMo Sandbox & IPN 0 giây**: Tại modal `Mua Ngay` của `MoMo 1K Pass` sinh liên kết `https://test-payment.momo.vn/v2/gateway/pay?...` cho nhóm `SHP-QR-598350-DF0B9D` ([06_buyer_1k_momo_sandbox_ready.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/06_buyer_1k_momo_sandbox_ready.webp)); gửi IPN ký HMAC-SHA256 hợp lệ trả HTTP `200 OK` (`status: "COMPLETED"`, `gateway_fee_vnd: 15`), đơn `sord_1796199598350_0_ev2f` tất toán `PAID` và giao tức thì mã `MOMO-SANDBOX-001` cho người mua.

---

## 4. Khôi Phục An Toàn (Rollback)
- Khôi phục mã nguồn ứng dụng về trạng thái trước đợt: `git revert 30de583` (không dùng `git reset --hard`).
- Bản phát hành không thay đổi DDL CSDL D1 (vẫn sử dụng 67 migrations hiện hành).
