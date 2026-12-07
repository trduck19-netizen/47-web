# Báo Cáo Sửa Lỗi Thanh Toán Giỏ Hàng Vật Lý & Khắc Phục Toàn Bộ Hậu Kiểm Độc Lập Sau `46b68df` (`3b6b28c`)

- **Ngày thực hiện**: `07/12/2026`
- **Commit gốc trước đợt**: `e6d6646` (live trước đợt: `46b68df`)
- **Commit code/test phát hành**: `c0afe48` → `c85e869` → **`3b6b28c`** (`3b6b28c14a0f0255f2da20295334f774d73df964`)
- **Môi trường phát hành**: `https://universal-mall-shop.pages.dev` (`8ce7f6a3`) & `https://admin-universal-mall.pages.dev` (`0665a895`)
- **Ranh giới bảo toàn**: `0` migration D1 mới (`schema_migrations = 79/79`), `0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer, KHÔNG chạy `K2 --apply`, giữ nguyên `key_system_master`, giữ nguyên TẮT `7/7` cờ Digital & `3` công tắc P2P Pilot (`enabled: false, allow_create: false, 24h`), `0` xóa hàng loạt biên lai `wcg_cart_*`.

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

1. **Lỗi người dùng báo trực tiếp — Ngăn giỏ hàng (`CartDrawerModal.tsx`) & gian hàng công khai (`PublicStoreView.tsx`) thiếu thông tin nhận hàng vật lý (`HTTP 400 MISSING_PHYSICAL_SHIPPING_INFO`)**:
   - `CartDrawerModal.tsx` cho phép bấm **Tiến Hành Thanh Toán** khi giỏ có sản phẩm vật lý mà không hiển thị các ô nhập **họ tên người nhận**, **số điện thoại**, **địa chỉ giao hàng**, **đơn vị vận chuyển** và **phí vận chuyển**. Payload gửi tới `POST /api/seller-orders/multi` thiếu cả 3 trường nên bị backend từ chối `400`, chặn hoàn toàn khách hàng tại màn hình giỏ. `PublicStoreView.tsx` cũng thiếu 3 trường này cho luồng mua trực tiếp sản phẩm vật lý.
2. **Nhóm `P0` bảo mật & bất biến tài chính phát hiện qua tự hậu kiểm độc lập trên `46b68df`**:
   - **`[P0-1]` IDOR & xóa vận đơn mở trên `GET/DELETE /api/shipping/[id]`**: Thiếu xác thực caller và kiểm tra quyền sở hữu `checkOrderAccess`, cho phép đọc/xóa vận đơn không kèm token.
   - **`[P0-2]` Hoàn tiền thừa trợ giá mã giảm giá sàn (`order_refund_service.ts`)**: Nhánh `MARKETPLACE` lấy `price_core` (gross) làm `refundAmount` thay vì `buyerPaidCore = Math.max(0, price_core - platform_discount_core)`, làm hoàn thừa tiền trợ giá sàn cho người mua.
   - **`[P0-3]` Phát hành Core không bảo chứng khi hoàn đơn đã giải ngân (`order_refund_service.ts`)**: Câu `UPDATE sellers SET available_balance_core = MAX(0, ...)` kẹp sàn về `0` cho phép cộng đủ tiền vào ví người mua dù shop (hoặc 2 shop affiliate) đã rút hết số dư khả dụng.
3. **Nhóm `P1` nghiệp vụ vận đơn, phí ship & Top Layer modal**:
   - **`[P1-1]`** Webhook `RETURNED`/`CANCELLED` và Admin hủy vận đơn từng chuyển đơn đã thanh toán sang `status = 'CANCELLED'` khiến đơn không thể hoàn tiền.
   - **`[P1-2]`** Cả 4 endpoint checkout vật lý (`multi.ts`, `seller-orders/index.ts`, `orders/create.ts`, `orders/create-qr.ts`) từng tin trường `shipping_fee` từ client (cho phép truyền `shipping_fee: 0`).
   - **`[P1-3]`** Buyer có thể gửi `carrier` override và `allow_retry_after_recheck: true` lên `POST /api/shipping/order/:id`.
   - **`[P1-4]`** Huy hiệu mã vận đơn trên dòng bảng `OrdersModule.tsx` gọi `ShippingTrackingModal` thiếu `orderId` và backend chỉ tìm theo `id`/`order_code`, gây `404 ORDER_NOT_FOUND`.
   - **`[P1-5]`** `ShopeeCouponModal.tsx` & `PackageShareModal.tsx` còn dùng `<div className="fixed inset-0 z-[60]">` nên bị chìm/inert sau Top Layer `<dialog>`; ngoài ra Chromium CloseWatcher gộp nhóm các `<dialog>` lồng nhau đóng cùng lúc khi bấm `Escape`.
   - **`[P1-6]`** Nhánh thanh toán `isSellerDirectQr` trong `ProductCheckoutModal.tsx` bỏ qua gọi `shippingService.requestServerWaybill()`.
4. **Nhóm `P2` & `P3` đồng bộ UI, đối soát mất phản hồi, History Back & đa ngôn ngữ**:
   - **`[P2-1]`** `adminDataService.ts` phân loại HTTP `502/503/504` là thất bại xác nhận (`unverified: false`) và `handleReloadShippingState` xóa nháp Admin khi D1 chưa ghi; đóng/mở lại modal mất `opId`.
   - **`[P2-2]`, `[P2-3]`, `[P2-4]`, `[P2-5]`, `[P2-6]`, `[P2-7]`**: `shippingService.ts` bỏ sót `sessionStorage` token; webhook mặc định map trạng thái lạ sang `IN_TRANSIT`; đơn có vận đơn `CANCELLED` không tạo lại được vận đơn thay thế do `wcg_ship_create_op_v1` còn trạng thái `CONFIRMED`; hoàn tiền chưa che `delivered_code`/`replacement_code` trên `/api/my-seller-orders` & chưa đảo thuộc tính `sponsored`; `GET /api/shipping/order/:id` kiểm tra đơn trước khi trả `401` (lộ `404` vs `401`) và thiếu kiểm tra `ambiguousPhysicalChildCount > 1`; thiếu scope `SHIPPING_FULL` trong `ADMIN_DEFAULT_OPERATIONAL_SCOPES` & Rule 8 `ALL_API_SCOPES`.
   - **`[P2-8]`, `[P2-9]`, `[P3-1]`**: `ProductDetailModal.tsx` để `selectedPackage.stock_quantity` tĩnh che `liveStock`; `App.tsx` không tự đẩy `?pkg=` vào History nên nút Back thật không đóng modal; thẻ tin tức EN trên `UniversalMallView.tsx` hiện `"Tin tức"`, `SponsoredAdsPortalView.tsx` cứng `'vi-VN'`, một số `showToast`/`onShowToast` tiếng Việt lọt qua `check-hardcoded-i18n.cjs`; huy hiệu vận đơn Light Mode trong `OrdersModule.tsx` tương phản thấp (`text-emerald-400`).

---

## 2. Các Tệp Đã Sửa & Tạo Mới

- **Backend Vận Chuyển, Phí Ship, Webhook, Hoàn Tiền & RBAC (`16` tệp)**:
  - `functions/services/shipping_carrier_service.ts`, `functions/services/order_shipping_service.ts`, `functions/services/order_refund_service.ts`, `functions/services/mission_service.ts`, `functions/_worker.ts`
  - `functions/api/shipping/[id].ts`, `functions/api/shipping/order/[id].ts`, `functions/api/webhooks/shipping/[carrier].ts`
  - `functions/api/admin/orders/[id].ts`, `functions/api/admin/orders/[id]/shipping.ts`, `functions/api/admin/orders/index.ts`, `functions/api/sync.ts`
  - `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/index.ts`, `functions/api/orders/create.ts`, `functions/api/orders/create-qr.ts`
- **Frontend Giỏ Hàng, Gian Hàng, Top Layer Modal, Admin Orders & Song Ngữ (`19` tệp)**:
  - `src/components/cart/CartDrawerModal.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/ProductCheckoutModal.tsx`, `src/components/ProductDetailModal.tsx`
  - `src/components/ui/AccessibleModalShell.tsx`, `src/components/voucher/ShopeeCouponModal.tsx`, `src/components/PackageShareModal.tsx`, `src/components/shipping/ShippingTrackingModal.tsx`, `src/services/shippingService.ts`
  - `src/admin/services/adminDataService.ts`, `src/admin/modules/OrdersModule.tsx`, `src/admin/modules/MembersModule.tsx`, `src/admin/modules/ApiKeysModule.tsx`
  - `src/App.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/sponsored/SponsoredAdsPortalView.tsx`, `src/locales/vi.json`, `src/locales/en.json`, `scripts/check-hardcoded-i18n.cjs`
- **Kiểm Thử & Công Cụ (`9` tệp)**:
  - Tạo mới **Suite #52**: `scripts/tests/test_post_46b68df_cart_physical_and_audit_fixes.ts` (`7/7` nhóm kiểm thử P0/P1/P2 trên `schema/d1_prod_schema.sql`).
  - Cập nhật `package.json`, `scripts/tsc-baseline.json`, `scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`, `scripts/tests/test_intershop_affiliate.ts`, `scripts/tests/test_multi_industry_seller_10_images.ts`, `scripts/tests/test_cloudflare_audit_p0_p1.ts`, `scripts/tests/test_post_audit_73afb96_2981b5b.ts`, `scripts/tests/fixtures/post-a199188-browser-fixture.tsx`, `scripts/verify-visual-cdp.mjs`.

---

## 3. Kiểm Thử Đã Chạy

1. **8-Gate Clean-Worktree trên `3b6b28c`** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`):
   - Gate 1 `tscPass1` (`tsconfig.homepage.json`), Gate 2 `tscPass2` (`tsconfig.json` + Per-File Diff-Zero Auto-Ratchet trên `39` tệp TS thay đổi so với `e6d6646`), Gate 3 `check:rule10`, Gate 4 `check:i18n` (`75/75` tệp + `[LOCALE_KEY_PARITY]`), Gate 5 `check:lean`, Gate 6 `npm test` (`52/52` bộ kiểm thử gồm **Suite #52** mới), Gate 7 `test:cart-risk-browser`, Gate 8 `check:utf8-logs`.
2. **GitHub Actions CI (`run #47772203981`)**: Job 1 `Test & Clean Build` trên runner Linux; Job 2 xác nhận dừng ở bước D1 `7403` và bỏ qua (`skipped`) bước upload Pages để bảo toàn **Single-Path Deploy**.
3. **Triển khai 1 đường duy nhất (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)**: Xác minh SHA-256 từng tệp (`2,573/2,573`), `check:utf8-logs`, `d1:migrate-verify:deploy`, tải lên đồng thời `universal-mall-shop` & `admin-universal-mall`.
4. **Hậu kiểm Live & Chromium CDP (`--fixture` + `--live --sha=3b6b28c`)**:
   - `verify-pages-release.mjs 3b6b28c`, `verify-policy-links.mjs`, `audit-public-test-artifacts.mjs`, Live Security Probe `401` (`GET /api/shipping/ORD_PROBE_LIVE`, `GET /api/shipping/order/ORD_PROBE_LIVE`, `DELETE /api/cart`, `/api/peer-market/config`).
   - Chromium CDP `--fixture --live --sha=3b6b28c` gồm 9 nhóm fixture (cả Giỏ hàng vật lý trên `CartDrawerModal`, `OrdersModule` P1-4/P2-1, Top Layer lồng nhau P1-5, nút Back thật P2-8 với `0` synthetic `pushState`) và kiểm tra live (gồm ngâm `66.8s` trên `/en/dieu-khoan`), xuất `6` ảnh bằng chứng WebP (`<= 64.2 KB`).

---

## 4. Kết Quả Thực Tế (Trích Tự Động Từ [`docs/release_metrics_3b6b28c.json`](release_metrics_3b6b28c.json))

| Hạng mục | Kết quả thực tế | Bằng chứng UTF-8 trong repo |
| :--- | :--- | :--- |
| **8-Gate Clean-Worktree (`3b6b28c`)** | **`8/8 PASS` (`0` failed, `0` skipped, `DIRTY_FILES=0`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2** | `tscPass1Exit = 0`; `tscPass2Errors = 1,586 <= 1,586` (`39` tệp TS kiểm tra, `perFileDiffZeroPassed = true`, `perFileRegressions = []`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Toàn bộ Regression Suites** | **`52/52` suites PASS (`217` checkmarks passed, `0` failed)** | [`docs/test_suite_full.log`](test_suite_full.log) |
| **i18n, Rule 10 & UTF-8 Log Guard** | `check:i18n` `75/75` file (`4,920/4,920` khóa khớp, `0` vi phạm); `check:rule10 = 0`; `utf8GateScratchCheckedFiles = 83 (failed = 0)` | [`docs/i18n_check.log`](i18n_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Ngân sách Lean (`leanMatchesDeployExact = true`)** | `AdminApp-SH_nM2eK.js = 612,841 B (598.48 KiB < 600 KiB)`, `_worker.js = 7,497,432 B (7.15 MiB)`, `dist/ = 2,573 files (74,672,130 B / 71.21 MiB)` | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_3b6b28c.json`](release_metrics_3b6b28c.json) |
| **Single-Path Deploy (`deploy-all.mjs`)** | `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIRTY_WARNINGS = 0`, `DIST_MANIFEST_VERIFIED = true`, `D1_MIGRATE_VERIFY_EXIT = 0 (79/79)`, `shop = 105 uploaded (8ce7f6a3)`, `admin = 105 uploaded (0665a895)` | [`docs/deploy_all_3b6b28c.log`](deploy_all_3b6b28c.log) |
| **Live Production Verify & 36 Policy Links** | `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = 3b6b28c` cả 2 miền (`shop_d1_ms: 11–12 ms`, `admin_d1_ms: 9–12 ms`, Queue Worker `/health = 200`); `36/36` route `200 OK`; `0` test artifacts (`syncLiteStoreProductsCount = 2`) | [`docs/verify_pages_release_3b6b28c.log`](verify_pages_release_3b6b28c.log), [`docs/verify_policy_links_3b6b28c.log`](verify_policy_links_3b6b28c.log), [`docs/audit_public_artifacts_3b6b28c.log`](audit_public_artifacts_3b6b28c.log) |
| **Live Security Probe (`[P0-1]` & `[P2-6]`)** | `GET /api/shipping/ORD_PROBE_LIVE` → **`401 SHIPMENT_UNAUTHORIZED`**; `GET /api/shipping/order/ORD_PROBE_LIVE` → **`401 SHIPMENT_UNAUTHORIZED`**; `DELETE /api/cart` → **`401 CART_UNAUTHORIZED`**; P2P Pilot `enabled: false, allow_create: false, 24h` | [`docs/live_security_probe_3b6b28c.log`](live_security_probe_3b6b28c.log) |
| **Chromium CDP Fixture + Live (`1366×768` & `390×844`)** | **`VISUAL_CDP_VERIFY_EXIT = 0`**, `consoleErrors = []`, `soakElapsedMs = 66,888 ms` trên `/en/dieu-khoan`, toàn bộ `8/8` cờ `post46b68dfFixtureProofs` (`CartDrawerModal` vật lý chặn gửi rỗng + gửi đủ 3 trường `200 OK` + Core Pay + Top Layer `ShippingTrackingModal`, `OrdersModule` P1-4/P2-1, `ShopeeCouponModal` P1-5, Back thật P2-8) đều `true`; `6` ảnh WebP (`25.3–64.2 KB`) | [`docs/visual_cdp_3b6b28c.log`](visual_cdp_3b6b28c.log), [`docs/visual_evidence/sua_gio_hang_va_hau_kiem_3b6b28c_07_12/`](visual_evidence/sua_gio_hang_va_hau_kiem_3b6b28c_07_12/) |

*Phạm vi trung thực (`Rule 14.5`)*:
- Toàn bộ kịch bản giao dịch có ghi (`CartDrawerModal` vật lý tạo đơn/Core pay, `OrdersModule` hoàn tiền/vận đơn 503/409, hoàn tiền đơn đã giải ngân 2-party affiliate, webhook `RETURNED`/replacement waybill) được xác minh trên handler backend thật + SQLite nạp `schema/d1_prod_schema.sql` (`Suite #52`) và máy chủ fixture Chromium CDP (`--fixture`), giữ nguyên `0` dữ liệu ghi thử trên D1 production live.
- Các hạng mục kiểm chứng trực tiếp trên live production (`3b6b28c`) đều là chỉ đọc: `X-Build-Id`, D1 `/api/health`, `36/36` trang chính sách, `401` không xác thực trên `/api/shipping/*` và `/api/cart`, trạng thái cờ P2P/Digital, `0` bản ghi test công khai, và hành vi trình duyệt live VI/EN (`1366×768` & `390×844`).

---

## 5. Commit ID

- Code & kiểm thử phát hành lên Production: `c0afe48`, `c85e869`, **`3b6b28c`** (nhánh `main`, đã đẩy lên `origin/main` và triển khai lên cả 2 project Cloudflare Pages).
- Tài liệu, log UTF-8 & ảnh WebP hậu kiểm: commit `[skip ci]` kế tiếp ngay sau `3b6b28c`.

---

## 6. Lệnh Khôi Phục (Rollback)

```bash
# Khôi phục an toàn (Zero Destructive Git) về trạng thái code trước đợt (46b68df / e6d6646):
git revert --no-commit 3b6b28c c85e869 c0afe48
git commit -m "revert: rollback post-46b68df cart physical shipping & audit fixes"
npm run build -- --require-clean
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs"
```
*(Ghi chú: Đợt này có `0` migration D1 mới (`79/79`) nên rollback không cần hoàn tác cấu trúc CSDL và tuyệt đối không xóa bảng `system_settings` hay biên lai `wcg_cart_*`.)*
