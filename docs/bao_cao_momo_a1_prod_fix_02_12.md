# Báo Cáo Đợt Phát Hành: Chốt Chặn Tuyến `/seller` A1, Tích Hợp MoMo Direct Ở Checkout "Mua Ngay" (`< 1.000đ` Disabled + Hint) & Dọn `codegame.shop` (`c11a968`, `02/12/2026`)

> **Commit phát hành mã nguồn**: `c11a968` (`X-Build-Id: c11a968`, `X-Version: 1.0.0-c11a968`)  
> **Web Khách & Seller Portal**: https://universal-mall-shop.pages.dev (Preview: https://996b5602.universal-mall-shop.pages.dev — HTTP `200 OK`, `X-Build-Id: c11a968`)  
> **Web Quản Trị (Admin Portal)**: https://admin-universal-mall.pages.dev (Preview: https://2ce1f44e.admin-universal-mall.pages.dev — HTTP `200 OK`, `X-Build-Id: c11a968`)  
> **CSDL D1 Production (`47webdanganh`)**: `67` migrations (không thay đổi DDL trong đợt này).

---

## 1. Xử Lý 4 Hạng Mục Theo Rà Soát Thực Tế (`02/12/2026`)

### 1.1. A1 — Vá 3 Nhánh Rò Rỉ Tuyến `/seller`, `no-store` Cho `/api/auth/me` & SW Cache `v13`
- **Tệp đã sửa**:
  - [dataService.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/services/dataService.ts): Trích xuất `isSellerPortalRoute()` dùng chung; chặn `syncWithCloudflareKV()` ở `BroadcastChannel('pine_data_sync')` và chặn `checkUserDepositStatus()` khi đang ở `/seller` hoặc `/en/seller`; khóa `checkUserDepositStatus()` theo `logoutEpoch` / `sessionGeneration` / `expectedUserId` trước khi ghi `saveCurrentUser()`; mở rộng danh sách xả cache `QuotaExceededError` trong `persistUserMultiTier()` thêm 4 khóa nặng (`pine_admin_store_products_v4`, `pine_admin_utilities_v4`, `pine_admin_members_v4`, `pine_admin_orders_v4`); thêm `cache: 'no-store'` cho `/api/auth/me`; xóa thêm khóa di sản (`pine_current_user`, `wcg_user`, `wcg_auth_user`, `wcg_auth_token`) trong `clearUserMultiTier()`.
  - [App.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/App.tsx): Chặn `subscribeCrossTabEvents` gọi `refreshCurrentUserBalance()` trên tuyến `/seller`; thêm đối chiếu `email`/`username` ở `handleUpdateUser`; truyền `{ broadcast: false }` tại 2 vị trí `<AuthModal onSuccess>` để tránh phát đè sự kiện sau `saveSession()`.
  - [functions/api/auth/me.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/auth/me.ts): Thêm `'Cache-Control': 'no-store, no-cache, must-revalidate, private'`.
  - [SellerPortalApp.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/SellerPortalApp.tsx): Chuyển bootstrap timeout sang `AbortSignal.timeout(15000)` (`AbortSignal.any`).
  - [public/sw.js](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/sw.js) & [test_seller_portal_standalone.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/scripts/tests/test_seller_portal_standalone.ts): Nâng `CACHE_NAME` lên `'pine-mall-pwa-v13'` để trình duyệt cũ xả cache JS trước đó.

### 1.2. Kết Luận & Sửa Lỗi Checkout **"Mua Ngay"** (`ProductCheckoutModal.tsx` & `PublicStoreView.tsx`)
- **Kết luận kỹ thuật**: Cổng MoMo Direct **bắt buộc** phải hiển thị đồng nhất ở cả **3** luồng checkout (**Giỏ hàng** `CartDrawerModal`, **Gian hàng** `PublicStoreView`, và **"Mua ngay" từ Sàn** `ProductCheckoutModal`) khi shop bật MoMo Direct; khi đơn dưới `1.000đ` phải **hiển thị nút ở trạng thái vô hiệu kèm gợi ý `MoMo yêu cầu tối thiểu 1.000đ`** (thay vì ẩn nút hoặc báo nhầm *"chỉ hỗ trợ Ví Core"*).
- **Giải pháp đã triển khai**:
  - [d1_service.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/d1_service.ts) & [sync-lite.ts](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/sync-lite.ts): Truy vấn `seller_momo_config` + `direct_momo_global_enabled` + đối ứng affiliate để truyền cờ `seller_momo_available` ra storefront.
  - [ProductCheckoutModal.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/ProductCheckoutModal.tsx), [PublicStoreView.tsx](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/seller/PublicStoreView.tsx), [vi.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/vi.json), [en.json](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/locales/en.json): Hỗ trợ trọn vẹn `MOMO_DIRECT` (`POST /api/seller-orders/multi` -> `gateway-init` -> `startQrPolling` 0s) trong "Mua ngay" và vô hiệu hóa nút MoMo kèm gợi ý `sellerMomo.momoMinAmountHint` khi đơn `< 1.000đ` trên cả `ProductCheckoutModal` lẫn `PublicStoreView`.

### 1.3. Dọn Sạch Tàn Dư Tên Cũ Trong `public/_headers` & `public/sync-bridge.html`
- [public/_headers](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/_headers) & [public/sync-bridge.html](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/public/sync-bridge.html): Xóa toàn bộ `https://*.codegame.shop`, `.web-code-game.pages.dev`, `.admin-code-game-shop.pages.dev` và các domain trùng lặp. Header `content-security-policy` live tại `https://universal-mall-shop.pages.dev/tai-khoan` đã xác nhận 0 tàn dư `codegame.shop` và giữ `worker-src 'self' blob:`.

---

## 2. Kết Quả Kiểm Thử Tự Động & Đóng Gói (`c11a968`)

| Hạng mục | Kết quả | Tệp log thô |
|---|---|---|
| MoMo & A1–A6 Suite (`npm run test:momo-p1`) | **`51/51 checks passed`** | [docs/momo_p1_test.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/momo_p1_test.log) |
| Toàn bộ 17 Suite (`npm test`) | **Exit `0`** | [docs/test_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/test_full_check.log) |
| I18N (`npm run check:i18n`) & Rule 10 (`npm run check:rule10`) | **`48/48` PASS**, **`TOTAL_VIOLATIONS=0`** | [docs/i18n_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/i18n_full_check.log) / [docs/rule10_scan.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/rule10_scan.log) |
| Build `--require-clean` & Lean Guard | **`9 PASS, 0 WARNINGS, 0 FAILURES`** (`dist/_worker.js 7.61 MB`, `dist/ 70.34 MB`) | [docs/build_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/build_success.log) / [docs/lean_guard_check_success.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/lean_guard_check_success.log) |
| TypeScript (`npx tsc --noEmit`) | `TOTAL_TS_ERRORS=1640` baseline (`0` lỗi mới) | [docs/tsc_full_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/tsc_full_check.log) |

---

## 3. Kiểm Chứng Live Trên Production (`https://universal-mall-shop.pages.dev`, `c11a968`)

Thực thi thực tế trên Chromium `1366×768` với tài khoản & shop tạm tiền tố `__TEST_VERIFY__` (`overflowPx=0`, `consoleErrors=0` JS/CSP/React, `nativeDialogTriggered=false`), lưu **9 ảnh WebP (`19.53 KB – 65.25 KB`)** + log tự thuật từng bước tại [antigravity_visual_check.log](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/antigravity_visual_check.log):

1. **A1 hai chiều trên Production + Reload**:
   - Buyer (`__TEST_VERIFY__ Buyer 464638`) -> Đăng xuất -> Seller (`__TEST_VERIFY__ Seller 464638`) -> Reload `/tai-khoan`: hiển thị & giữ đúng **`__TEST_VERIFY__ Seller 464638`** (`__test_verify_prod_s01_464638@example.com`), vào `/seller` lên đúng dashboard **`__TEST_VERIFY__ MoMo Shop 464638`** ([01_prod_a1_buyer_before_switch.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/01_prod_a1_buyer_before_switch.webp), [02_prod_a1_seller_after_reload_portal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/02_prod_a1_seller_after_reload_portal.webp)).
   - Chiều ngược Seller -> Đăng xuất -> Buyer -> Reload `/tai-khoan`: giữ đúng **`__TEST_VERIFY__ Buyer 464638`** ([07_prod_a1_buyer_reverse_reload.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/07_prod_a1_buyer_reverse_reload.webp)).
2. **Checkout "Mua ngay" (`ProductCheckoutModal`) 200đ & 1.000đ + IPN 0s Production**:
   - Đơn `200đ` (`__TEST_VERIFY__ Pass 200d 464638`): Nút `Ví MoMo Shop (200đ)` hiển thị ở trạng thái **disabled** kèm gợi ý `"MoMo yêu cầu tối thiểu 1.000đ — vui lòng chọn Ví Core cho đơn dưới 1.000đ."` ([08_prod_mua_ngay_200d_momo_disabled.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/08_prod_mua_ngay_200d_momo_disabled.webp)).
   - Đơn `1.000đ` (`__TEST_VERIFY__ Pass 1K 464638`): Tạo thành công đơn `spord_1796203947408_ptg5m` (`SHP-QR-947408-E5D519`). **Ghi nhận thực tế ở bước gọi ra ngoài**: `gateway-init` từ Cloudflare Edge (HKG) tới `https://test-payment.momo.vn/v2/gateway/api/create` nhận `HTTP 403` từ `nginx` upstream MoMo Sandbox và trả phản hồi cấu trúc fallback `["CORE"]` an toàn (`HTTP 502`) ([09_prod_mua_ngay_1k_momo_403_upstream.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/09_prod_mua_ngay_1k_momo_403_upstream.webp); việc sinh `payUrl` thật `test-payment.momo.vn` đã xác minh thành công từ IP Việt Nam qua `127.0.0.1:8798` tại [06_buyer_1k_momo_sandbox_ready.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_and_seller_refund_02_12/06_buyer_1k_momo_sandbox_ready.webp)).
   - Gửi IPN ký HMAC-SHA256 hợp lệ (`amount=1000`, `transId=9046463899`) tới endpoint production `/api/webhooks/momo/seller/sel_1796203466586_1azls` trả **`HTTP 200 OK`** (`status: "COMPLETED"`, `gateway_fee_vnd: 15`), đơn `sord_1796203947408_0_wy44` tất toán **`PAID`**, giao mã **`TV1K-464638-01`** tại 0 giây và ghi sổ Seller MoMo (`smmtx_1796204138055_y828q`, phí `15đ`).
3. **Seller Panel, SePay Modal, A6 & EN `/en/seller#/sepay`**:
   - Modal SePay trong ứng dụng (`Xác Nhận Xoay Khóa Webhook SePay`, `nativeDialogTriggered: false`) ([03_prod_sepay_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/03_prod_sepay_modal.webp)); badge `CẦN HOÀN TIỀN` & modal `Hoàn Tiền MoMo Business 1-Click` ([04_prod_seller_momo_refund_modal.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/04_prod_seller_momo_refund_modal.webp)); dán 3 mã A6 (`Hệ thống sẽ nạp 3 mã`, HTTP `201`, tồn kho `1 -> 4`) ([05_prod_a6_3code_preview.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/05_prod_a6_3code_preview.webp)); `/en/seller#/sepay` `overflowPx: 0` ([06_prod_en_seller_momo.webp](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/visual_evidence/momo_a1_prod_fix_02_12/06_prod_en_seller_momo.webp)).
4. **Dọn sạch dữ liệu thử (`Rule 7`)**: Toàn bộ tài khoản, shop, sản phẩm, mã kho, đơn hàng, log bảo mật `__TEST_VERIFY__` / `__test_verify_prod_` trên D1 production đã xóa sạch (`m_cnt=0`, `s_cnt=0`, `p_cnt=0`, `tx_cnt=0`), `0` sản phẩm test trên `/api/sync-lite?fresh=1`.

---

## 4. Khôi Phục An Toàn (Rollback)
- `git revert c11a968` (không dùng `git reset --hard`, không sửa DDL D1).
