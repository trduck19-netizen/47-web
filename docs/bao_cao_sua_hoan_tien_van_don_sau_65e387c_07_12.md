# Báo Cáo Triển Khai & Hậu Kiểm: Hoàn Tiền Nguyên Tử, Vận Đơn Thật & Các Hạng Mục Sau `65e387c` (`46b68df` — 07/12/2026)

> **Phạm vi & Ranh giới an toàn đã giữ nguyên tuyệt đối**:
> - **Mục tiêu**: `c:\4 Antigravity all\47 web da nganh` (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, D1 `47webdanganh`).
> - **`0` migration D1 mới**: `schema_migrations = 79/79` (`D1_MIGRATE_VERIFY_EXIT=0`).
> - **`0` chỉnh sửa/truy vấn** vào `apps/scamer/**` hoặc bảng Scamer; **KHÔNG** chạy `K2 --apply`; giữ nguyên `key_system_master`, giữ nguyên **TẮT** `7/7` cờ tính năng hàng số (`all7Off: true`) & `3` công tắc P2P Pilot (`enabled: false, allow_create: false, 24h`), giữ nguyên nhóm `§7` chờ chủ sở hữu (`CLOUDFLARE_D1_API_TOKEN`, pháp nhân MOIT, cổng SePay/MoMo/hãng vận chuyển thật), và **`0` xóa hàng loạt** biên lai `wcg_cart_*`.

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause Analysis)

1. **`P1` — Luồng Admin Hoàn Tiền (`OrdersModule.tsx`, `adminDataService.ts`, `functions/api/admin/orders/[id]/refund.ts`)**:
   - Trước khi sửa (tái hiện độc lập tại [`docs/before_fix_repro_orders_shipping_65e387c.log`](before_fix_repro_orders_shipping_65e387c.log)), nút **Refund Now** chỉ cập nhật mảng cục bộ rồi đẩy nền mà chưa bắt buộc xác nhận từ API nguyên tử trên D1, chưa hỗ trợ thống nhất cả `orders` (`PLATFORM`) lẫn `seller_orders` (`MARKETPLACE`: `CORE` escrow vs `DIRECT_SEPAY`/`DIRECT_MOMO` trừ đối ứng số dư chủ shop), có nguy cơ trả mã số `SOLD` đã lộ cho khách về `AVAILABLE`/`IN_STOCK`, chưa có cơ chế đối soát mất phản hồi (`GET ?check_refund_op_id=`), chưa làm mới chế độ **Query Full D1 Archive** (`serverPageMode`), và còn thông báo chỉ tiếng Việt ở giao diện EN.
2. **`P1` — Luồng Đặt Hàng Vật Lý & Tra Cứu Vận Đơn Web Khách (`ProductCheckoutModal.tsx`, `ShippingTrackingModal.tsx`, `shippingService.ts`, `dataService.ts`)**:
   - Web Khách từng gọi hàm cục bộ tự sinh chuỗi `GHTK.VN.*` giả kèm nhãn *"Mã Vận Đơn Chính Thức"* ngay trên trình duyệt dù máy chủ chưa tạo đơn vận chuyển thật; thiếu khóa chống tạo trùng kiện hàng khi mạng đứt/timeout; `ShippingTrackingModal` dùng `<div className="fixed inset-0 z-[60]">` nên khi mở chồng lên `ProductCheckoutModal` (Top Layer `<dialog>`) bị trình duyệt che khuất và gán `inert`; `shippingService.ts` thiếu import `getActiveBrandIdentity` làm khối `try/catch` rơi vào `TIMEOUT_UNVERIFIED`.
3. **`P2` — Luồng Admin Lưu Vận Đơn (`OrdersModule.tsx`, `adminDataService.ts`, `test_shipping_carriers_plug_and_play.ts`)**:
   - Nút **Save Tracking Update** chưa đi qua endpoint máy chủ chuyên biệt có khóa đơn điệu chống ghi lùi trạng thái đã tiến qua webhook hãng (`409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK`), và bộ test `test_shipping_carriers_plug_and_play.ts` trước đây dùng bảng SQLite tự tạo thay vì `createProdSchemaD1Harness()`.
4. **Các Hạng Mục Hậu Kiểm Sau `65e387c` (`§1`–`§6`)**:
   - **`§1`**: Trong `LanguageContext.tsx`, `handleStorage` chưa miễn nhiễm cho tab đang đứng ở đường dẫn tường minh `/en/*` hoặc `/vi/*`, và `syncLanguageFromUrl` ghi `pine_language` ngay cả trên đường dẫn không tiền tố; các trang `LegalDocumentShell.tsx`, `SupportCenterView.tsx`, `SponsoredAdsPortalView.tsx` cần lớp khu trú `translate="no"` + `notranslate` + bọc `<span>` quanh biểu thức động (tuyệt đối không gắn `translate="no"` lên `<html>`).
   - **`§2`–`§6`**: Cần ghi log thực tế probe `DELETE /api/cart` chưa đăng nhập (`401 CART_UNAUTHORIZED`) trên live (`§2`); ghi rõ số dòng & số ISSUE của `KNOWN_ISSUES.md` (`§3`); đồng bộ biểu thức hẹp `isMissingVersion` tại `PeerMarketModule.tsx:263` & `:412` khớp `:140` (`§4`); ghi chú rõ lý do `dist/` tăng `2,570 -> 2,571` tệp từ `48ccb55` (`§5`); in dòng đối xứng từ điển `[LOCALE_KEY_PARITY]` trong `docs/i18n_check.log` (`§6.1`), sửa nhãn đếm gói đơn theo `realStock` trên `ProductDetailModal.tsx` (`§6.2`), lưu log tái hiện trước sửa đổi (`§6.3`), và đóng `ProductDetailModal` trong `App.tsx` `handlePopState` khi nhấn Back rời `?pkg=`/`?game=` (`§6.4`).

---

## 2. Danh Sách Tệp Đã Sửa Đổi & Tạo Mới (`46` tệp code/test/evidence)

- **Backend Hoàn Tiền & Vận Đơn Nguyên Tử (`functions/`)**:
  - `[NEW]` [`functions/services/order_refund_service.ts`](../functions/services/order_refund_service.ts) — Hoàn tiền nguyên tử 1 `db.batch()` có rào `json('{"bad_invariant')` đầu/cuối, khóa `wcg_order_refund_op_v1:<refundOpId>`, thu hồi mã đã lộ sang `RECALLED`, hỗ trợ `orders` & `seller_orders` (`CORE` + `DIRECT_SEPAY`/`DIRECT_MOMO`), và `reconcileAdminOrderRefund`.
  - `[MODIFY]` [`functions/api/admin/orders/[id]/refund.ts`](../functions/api/admin/orders/[id]/refund.ts) — Hỗ trợ `POST` hoàn tiền và `GET ?check_refund_op_id=` đối soát mất phản hồi.
  - `[NEW]` [`functions/services/order_shipping_service.ts`](../functions/services/order_shipping_service.ts) — `getOrderShipmentStateAuthoritative`, `createOrderCarrierShipmentAuthoritative` (`wcg_ship_create_op_v1:<orderId>`), `updateAdminOrderShippingAuthoritative` (`wcg_admin_ship_op_v1:<shippingOpId>`, `409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK`).
  - `[NEW]` [`functions/api/admin/orders/[id]/shipping.ts`](../functions/api/admin/orders/[id]/shipping.ts) & [`functions/api/shipping/order/[id].ts`](../functions/api/shipping/order/[id].ts).
  - `[MODIFY]` [`functions/services/shipping_carrier_service.ts`](../functions/services/shipping_carrier_service.ts), [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/[carrier].ts) (`autoHealedFromTimeout`), [`functions/_worker.ts`](../functions/_worker.ts).
  - `[MODIFY]` [`functions/api/seller-orders/multi.ts`](../functions/api/seller-orders/multi.ts) (kiểm tra thông tin người nhận vật lý + phân bổ phí ship + `WeakSet<object>` kiểm cột `seller_orders` cho harness cũ), [`functions/services/d1_service.ts`](../functions/services/d1_service.ts), [`functions/api/orders/create.ts`](../functions/api/orders/create.ts), [`functions/api/orders/create-qr.ts`](../functions/api/orders/create-qr.ts), [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts), [`functions/api/admin/orders/[id].ts`](../functions/api/admin/orders/[id].ts), [`functions/api/sync.ts`](../functions/api/sync.ts), [`functions/api/my-seller-orders.ts`](../functions/api/my-seller-orders.ts).
- **Frontend Admin, Web Khách, Top Layer & Hạng Mục `§1`–`§6` (`src/`)**:
  - `[MODIFY]` [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts), [`src/admin/modules/OrdersModule.tsx`](../src/admin/modules/OrdersModule.tsx), [`src/admin/modules/PeerMarketModule.tsx`](../src/admin/modules/PeerMarketModule.tsx) (`§4` dòng `263` & `412`).
  - `[MODIFY]` [`src/services/dataService.ts`](../src/services/dataService.ts), [`src/services/shippingService.ts`](../src/services/shippingService.ts), [`src/components/ProductCheckoutModal.tsx`](../src/components/ProductCheckoutModal.tsx), [`src/components/shipping/ShippingTrackingModal.tsx`](../src/components/shipping/ShippingTrackingModal.tsx) (`<AccessibleModalShell>` Top Layer).
  - `[MODIFY]` [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/components/legal/LegalDocumentShell.tsx`](../src/components/legal/LegalDocumentShell.tsx), [`src/components/legal/SupportCenterView.tsx`](../src/components/legal/SupportCenterView.tsx), [`src/components/sponsored/SponsoredAdsPortalView.tsx`](../src/components/sponsored/SponsoredAdsPortalView.tsx) (`§1`).
  - `[MODIFY]` [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx) (`§6.2`), [`src/App.tsx`](../src/App.tsx) (`§6.4`), [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json).
- **Kiểm Thử, Cổng Kỹ Thuật & Tài Liệu (`scripts/`, `package.json`, `docs/`)**:
  - `[NEW]` [`scripts/lib/d1-schema-test-helper.d.mts`](../scripts/lib/d1-schema-test-helper.d.mts), [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts) (**Suite #51**).
  - `[MODIFY]` [`scripts/tests/test_shipping_carriers_plug_and_play.ts`](../scripts/tests/test_shipping_carriers_plug_and_play.ts), [`scripts/tests/test_intershop_affiliate.ts`](../scripts/tests/test_intershop_affiliate.ts), [`scripts/tests/test_post_fb59add_and_digital_features.ts`](../scripts/tests/test_post_fb59add_and_digital_features.ts), [`scripts/tests/fixtures/post-a199188-browser-fixture.tsx`](../scripts/tests/fixtures/post-a199188-browser-fixture.tsx), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs) (`74` file + `[LOCALE_KEY_PARITY]`), [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) (ratchet `1601 -> 1586`), [`package.json`](../package.json).

---

## 3. Các Bài Kiểm Thử Đã Chạy (Phân Tách Rõ 3 Môi Trường)

1. **Môi trường (A) — Handler Thật + SQLite `node:sqlite` Nạp Schema Thật [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (`createProdSchemaD1Harness`)**:
   - Log tái hiện trước khi sửa trên `65e387c`: [`docs/before_fix_repro_orders_shipping_65e387c.log`](before_fix_repro_orders_shipping_65e387c.log) (`BEFORE_FIX_REPRO_EXIT=0`).
   - **Suite #51** (`npm run test:post-65e387c-refund-shipping` — [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts)): `7/7` kịch bản PASS (hoàn tiền `orders` + `RECALLED` mã đã lộ + đối soát `check_refund_op_id`, hoàn tiền `seller_orders` `CORE` escrow vs `DIRECT_SEPAY` đối ứng số dư chủ shop + fail-closed khi thiếu số dư, rollback nguyên tử khi nổ rào giữa `db.batch()`, tạo đơn vật lý + chưa cấu hình hãng trả `202 MISSING_CARRIER_TOKEN` `0` mã giả, timeout cổng hãng bật khóa chống tạo trùng kiện + tự khôi phục qua webhook trễ, `PATCH /api/admin/orders/:id/shipping` bắt buộc mã vận đơn & chặn `409 SHIPPING_STATE_ADVANCED_BY_WEBHOOK`, và kiểm chứng mã nguồn `§1`, `§4`, `§6`).
   - **Nâng cấp `test_shipping_carriers_plug_and_play.ts`**: Chạy trên `createProdSchemaD1Harness()` với `0` cảnh báo vá schema.
   - **8-Gate Clean-Worktree** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`): chạy toàn bộ `51/51` bộ kiểm thử hồi quy (`216` checkmarks).
2. **Môi trường (B) — Trình Duyệt Chromium CDP Thực Trên Máy Chủ Giả Vite Fixture (`--fixture` — KHÔNG phải SQLite `db.batch()`)**:
   - [`docs/visual_cdp_fixture_46b68df.log`](visual_cdp_fixture_46b68df.log): Kiểm chứng trực quan ở `1366×768` & `1280×720` (VI & EN) cho Admin `OrdersModule` (503 giữ nguyên `COMPLETED`, mất phản hồi → `Re-check from D1` `0` POST thêm + toast tiếng Anh, `Save Tracking Update` 503 → 200 → `409` conflict banner), `ProductCheckoutModal` + Top Layer `ShippingTrackingModal` (`Awaiting Waybill Creation`, `0` mã `GHTK.VN.*` giả, `Refresh Status` nhận vận đơn `S888.SG.261207.654321`), 4 tuyến `/en/*` dưới trạng thái bẩn `pine_language='vi'` + bắn `StorageEvent` chéo tab + cuộn 2 màn hình, `§6.2` `"2 packages available"`, và `§6.4` `history.back()` đóng `ProductDetailModal`.
3. **Môi trường (C) — Hậu Kiểm Chỉ Đọc Trên Môi Trường Live Production (`46b68df` — `0` tạo đơn/ví thử nghiệm)**:
   - `verify-pages-release.mjs`, `verify-policy-links.mjs`, `audit-public-test-artifacts.mjs`, probe cờ chỉ đọc + `DELETE /api/cart` unauth (`§2`), và Chromium CDP live (`--live --sha=46b68df`) kèm ngâm thực tế **`67,342 ms` (`> 65s`)** + cuộn 2 màn hình trên `https://universal-mall-shop.pages.dev/en/dieu-khoan`.

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ [`docs/release_metrics_46b68df.json`](release_metrics_46b68df.json))

- **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json))**:
  - `sha = "46b68df"` (`fullSha = "46b68df83c4c6513942d9a509400d45b46ced511"`), `dirtyFiles = 0`, `cleanWorktree = true`, **`8/8` cổng PASS (`0` skipped)**.
  - `tscPass1` ([`docs/tsc_check_success.log`](tsc_check_success.log)): `exitCode = 0`.
  - `tscPass2` ([`docs/tsc_full_check.log`](tsc_full_check.log)): **`totalErrors = 1,586`** (`baseline = 1,601`, `delta = -15`, siết trần bánh cóc `effectiveMaxTotal = 1,586`, `diffBaseMode = "baselineSha"`, `diffBaseSha = "d2117b7"`, `scopeLimited = false`, `checkedChangedTsFiles = 34`, **`perFileDiffZeroPassed = true`**, **`perFileRegressions = []`**).
  - `rule10` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log)): `exitCode = 0` (`0` lộ khóa).
  - `i18n` ([`docs/i18n_check.log`](i18n_check.log) — `§6.1`): `exitCode = 0`, quét sạch **`74/74` file UI**, đối xứng từ điển nguyên văn: **`[LOCALE_KEY_PARITY] vi=4903 en=4903 matched=4903/4903 missingInEn=0 missingInVi=0`**.
  - `lean` ([`docs/lean_check.log`](lean_check.log) — kèm ghi chú `§5`):
    - `AdminApp-Ce5rCjRw.js`: **`612,307 B` (`597.96 KiB < 600 KiB`)**, SHA-256 `f6efa4e08c31719336bf6c12a533bab087098a53f3fd8c2cb67163f40f94519e`.
    - `_worker.js`: **`7,461,556 B` (`7.12 MiB`)**, SHA-256 `e74e838cb64a795101990348bd09047b0485c85125e808e370ed8c0da99aeef7`.
    - `dist/`: **`2,571` tệp (`74,609,949 B` / `71.15 MiB`)**. *(Ghi chú minh bạch `§5`: tổng số tệp `dist/` tăng từ `2,570` lên `2,571` từ đợt `48ccb55` do cấu hình tách riêng chunk `cart-service-*.js` trong `vite.config.ts` để giữ `index-*.js < 650 KB`, và tiếp tục giữ nguyên đúng `2,571` tệp trên bản `46b68df`.)*
  - `fullTestSuite` ([`docs/test_suite_full.log`](test_suite_full.log)): **`51/51` bộ PASS (`checkmarksPassed = 216`, `checkmarksFailed = 0`)**.
  - `cartRiskBrowser` ([`docs/cart_risk_browser.log`](cart_risk_browser.log)): `exitCode = 0`.
  - `utf8LogGuard` ([`docs/utf8_log_guard.log`](utf8_log_guard.log)): `0 (checked=80, failed=0)` lúc chạy cổng; `checked=81, failed=0` lúc deploy.
- **Triển Khai 1 Đường Duy Nhất ([`docs/deploy_all_46b68df.log`](deploy_all_46b68df.log))**:
  - GitHub Actions run `#47755751795`: Job 1 `Test & Clean Build` **PASS**; Job 2 dừng tại Step 6 D1 (`code: 7403` chờ chủ sở hữu theo `§7`), Steps 11–12 upload Pages đều `skipped` (đảm bảo chỉ có duy nhất 1 đường upload).
  - `deploy-all.mjs --use-verified-dist dist`: `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`manifestDigest = 8de2f6627aa16fa69a28627d8ca85c5aaefe48b281ca04b5cbbd739df5e30c4e`), **`leanMatchesDeployExact = true`**, `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations = 79/79`), `DEPLOY_SHOP_UPLOADED=110` (`https://783455eb.universal-mall-shop.pages.dev`), `DEPLOY_ADMIN_UPLOADED=110` (`https://f7b7960f.admin-universal-mall.pages.dev`), `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Hậu Kiểm Live Production & Minh Chứng WebP**:
  - [`docs/verify_pages_release_46b68df.log`](verify_pages_release_46b68df.log): `X-Build-Id = 46b68df` trên cả 2 miền; `shop_d1_ms: 8–9 ms` (`[8,8,9,8,8]`), `admin_d1_ms: 7–11 ms` (`[11,8,7,8,8]`), `PRODUCTION_VERIFY_EXIT=0`.
  - [`docs/verify_policy_links_46b68df.log`](verify_policy_links_46b68df.log): **`36/36` tuyến `200 OK`**, `/sitemap.xml` `14/14`, `0` huy hiệu BCT giả, `VERIFY_POLICY_LINKS_EXIT=0`.
  - [`docs/public_test_artifacts_audit_46b68df.log`](public_test_artifacts_audit_46b68df.log): `0` sản phẩm thử nghiệm công khai (`syncLiteStoreProductsCount = 2`), `PUBLIC_TEST_ARTIFACTS_EXIT=0`.
  - [`docs/live_readonly_flags_46b68df.log`](live_readonly_flags_46b68df.log) (`§2`): `7/7` cờ Digital `false`, P2P Pilot `enabled=false, allow_create=false, 24h`, probe thực tế **`DELETE https://universal-mall-shop.pages.dev/api/cart` chưa đăng nhập trả `status: 401, error_code: "CART_UNAUTHORIZED"`**, `GET /api/admin/orders/NONEXISTENT/refund` trả `401 ADMIN_UNAUTHORIZED`, `LIVE_READONLY_FLAGS_EXIT=0`.
  - [`docs/visual_cdp_live_46b68df.log`](visual_cdp_live_46b68df.log) (`§1`, `§6.2`, `§6.4`): Cả 4 tuyến `/en/dieu-khoan` (`28` mục hiển thị), `/en/bao-mat` (`15` mục), `/en/ho-tro` (`12` mục), `/en/ads` (`5` mục) đạt `htmlLang="en"`, `hasGlobalTranslateNo=false`, `hasScopedTranslateNo=true`, `hasVietnameseHeadingLeak=false`, `overflowPx=0`; ngâm trạng thái bẩn + chéo tab **`soakElapsedMs = 67,342 ms`** trên `/en/dieu-khoan` giữ nguyên `100%` tiếng Anh; `sf4TwoPackagesAvailableAligned=true`, `hkhOnePackageAvailableAligned=true`, `popstateClosedProductDetailModal=true`, `consoleErrors=[]`, `VISUAL_CDP_VERIFY_EXIT=0`.
  - **Minh chứng hình ảnh WebP (`<= 68 KB`/ảnh)**: [`docs/visual_evidence/hau_kiem_sau_65e387c_07_12/`](visual_evidence/hau_kiem_sau_65e387c_07_12/) (`admin_orders_refunded_en_1280x720.webp`, `admin_shipping_409_conflict_en_1366x768.webp`, `physical_checkout_awaiting_waybill_en_1366x768.webp`, `physical_tracking_confirmed_en_1366x768.webp`, `live_46b68df_a6_store_en.webp`, `live_46b68df_focus_ring_sf4_x_en_1366x768.webp`).
- **Kiểm soát ngân sách [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md) (`§3`)**: Hiện tại `KNOWN_ISSUES.md` có chính xác **`198` dòng** (`<= 350` dòng) và **`20` ISSUE hoạt động** (`ISSUE-399` → `ISSUE-380`, `<= 20` ISSUE; lịch sử `ISSUE-379` trở về trước đã chuyển vào [`docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`](archive/KNOWN_ISSUES_ARCHIVE_2026.md)).

---

## 5. Commit IDs & Định Danh Triển Khai

- **Commit mã nguồn sản xuất**: `13497fc` → **`46b68df`** (`46b68df83c4c6513942d9a509400d45b46ced511`).
- **GitHub Actions CI**: Run `#47755751795` (`Test & Clean Build`: `success`).
- **Cloudflare Pages Deployments**:
  - Storefront (`universal-mall-shop`): `https://783455eb.universal-mall-shop.pages.dev` (`X-Build-Id: 46b68df`).
  - Admin (`admin-universal-mall`): `https://f7b7960f.admin-universal-mall.pages.dev` (`X-Build-Id: 46b68df`).

---

## 6. Lệnh Khôi Phục An Toàn (`Rollback` — Zero Destructive Git & Zero Bulk Receipt Deletion)

Do đợt này có **`0` migration D1 mới** (`schema_migrations` giữ nguyên `79/79`) và toàn bộ khóa chống lặp (`wcg_order_refund_op_v1:*`, `wcg_ship_create_op_v1:*`, `wcg_admin_ship_op_v1:*`, `wcg_cart_*`) đều lưu bổ sung an toàn trong `system_settings` (**tuyệt đối không chạy lệnh xóa hàng loạt `DELETE FROM system_settings WHERE key LIKE 'wcg_cart_%'`**):

```powershell
# Khôi phục nguyên tử 2 commit mã nguồn của đợt 46b68df trên nhánh main (không dùng git reset --hard):
git revert --no-edit 46b68df 13497fc
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
