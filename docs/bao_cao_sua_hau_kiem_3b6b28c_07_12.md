# Báo Cáo Triển Khai & Hậu Kiểm Phản Biện 3 Vòng + Live Browser Sau `3b6b28c` (`d700151`)

- **Ngày thực hiện**: `07/12/2026`
- **Release Code SHA**: [`d700151`](https://github.com/trduck19-netizen/47-web/commit/d70015198d93c1be1a8124c5105349575937ddbf) (chuỗi commit phát hành: `91d0455` → `57a09a0` → `d700151`, từ mốc trước `8e59671` / bản live trước `3b6b28c`)
- **Miền triển khai**:
  - Storefront: `https://universal-mall-shop.pages.dev` (Deployment `dc2313ea`, `X-Build-Id=d700151`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Deployment `6ca5d9a5`, `X-Build-Id=d700151`)
- **Ranh giới an toàn đã tuân thủ 100%**:
  - `0` migration D1 mới (`schema_migrations total=79/79`, giữ nguyên `7/7` bảng & cờ Digital TẮT).
  - `0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer.
  - Không chạy `K2 --apply`, giữ nguyên `key_system_master`, giữ TẮT `3` công tắc P2P Pilot (`enabled: false, allow_create: false, default_hold_hours: 24`), `0` xóa biên lai `wcg_cart_*`.

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

Triển khai toàn bộ kế hoạch khắc phục `2 P0 / 9 P1 / 8 P2 / 4 P3` từ đợt tự hậu kiểm độc lập sau `3b6b28c`, đồng thời thực hiện **3 vòng kiểm tra phản biện ngữ cảnh lạnh (Cold-Context Adversarial Review)** trước khi phát hành và **1 vòng hậu kiểm trình duyệt trực tiếp** sau khi phát hành, xử lý triệt để các nguyên nhân gốc rễ sau:

1. **Giỏ hàng vật lý & Gian hàng (`[P0-1]`, `[P1-3]`, `[P1-4]`, `[P1-9]`, `[P2-5]`, `[P3-1]`)**:
   - `pay-core.ts` chỉ trả `child_order_id` mà thiếu `id`, `seller_name`, `shipping_carrier`, `shipping_fee`, khiến `CartDrawerModal` gọi `POST/GET /api/shipping/order/undefined` (`404`) sau thanh toán Ví Core và không tạo được vận đơn/mở theo dõi đơn vật lý; `GET /api/seller-orders/multi/[id]` thiếu `shipping_carrier`/`shipping_fee`; `PublicStoreView` chưa tự động kích hoạt tạo vận đơn thật sau thanh toán Core/SePay QR và có race phiên modal.
   - `shipping_carrier_service.ts` đặt sàn tối thiểu VTP thấp hơn chuẩn liên tỉnh (`20000` thay vì `28000` ở `CARRIER_MIN_FEE_FLOOR`), thiếu alias `'hcmc'`, và chưa từ chối `shipping_fee < minRequiredFee` (`standardFee - freeshipDiscount`) ở mức `400 INVALID_SHIPPING_FEE`; `orders/create.ts` & `create-qr.ts` lưu chuỗi hãng chưa chuẩn hóa; `shippingService.ts` phía client thiếu `foldVi()` bỏ dấu/dấu gạch nối đồng nhất với backend.
2. **Toàn vẹn tài chính Hoàn tiền, Giải ngân Escrow & Cô lập `DIRECT_MOMO` (`[P0-2]`, `[P1-2]`, `[P3-2]` + phát hiện P0 Vòng 2 & Vòng 3)**:
   - `order_refund_service.ts` chưa ghim trạng thái giải ngân (`escrow_status`/`released_at`/`NOT EXISTS RELEASE`) trong Statement 0 & `UPDATE` của `db.batch()`, tiềm ẩn race khi giải ngân xảy ra giữa pre-read và `db.batch()` làm trừ nhầm `pending_balance_core` của đơn khác; trừ đúp phí sàn trên đơn đã giải ngân không affiliate (hoặc trừ phí thông tin / cộng phí ship ảo trên đơn affiliate đã giải ngân); dùng `||` thay vì `??` trên `affiliate_wholesale_reserved_core = 0` ở đơn `DIRECT_MOMO`/`DIRECT_SEPAY`; nuốt lỗi đọc `seller_ledger` thay vì fail-closed `500 SELLER_LEDGER_READ_FAILED`; và nhánh `orders` thiếu fallback `DISPUTED`/`REPORTED`.
   - **Phát hiện P0 ở Vòng Phản Biện 2 & 3**: `escrow_service.ts` (`confirmReceivedAndRelease`, `autoReleaseDueEscrow`, `resolveAdminDispute`), `marketplace_service.ts` (`releaseDueSellerOrders`), `seller-disputes/[id]/resolve.ts` và `seller/orders/[id]/resolve-report.ts` mới chỉ cô lập `DIRECT_SEPAY` mà bỏ sót `DIRECT_MOMO` (Zero Platform Custody), gây nguy cơ phát hành Core không bảo chứng khi xác nhận nhận hàng / cron giải ngân / hoàn tiền khiếu nại; `releaseDueSellerOrders` chưa kiểm `changes === 1` + `idempotencyId` trước khi trả `wholesaleCore` cho nhà cung cấp.
3. **Máy trạng thái Vận đơn, Webhook, Khóa CAS & Phân quyền RBAC (`[P1-5]`, `[P1-6]`, `[P1-7]`, `[P1-8]`, `[P2-2]`, `[P2-3]`, `[P2-4]`, `[P3-3]` + phát hiện Vòng 2 & 3)**:
   - Webhook vận chuyển trước đây chưa chặn `DISPUTED`/`REPORTED`/`PENDING_PAYMENT`/`EXPIRED`, thiếu khóa `tracking_code` đang hoạt động khi cập nhật `orders`/`seller_orders`, và khi `CANCELLED` đến trễ từ mã cũ có thể xóa nhầm lease `IN_FLIGHT`/`TIMEOUT_UNVERIFIED` hoặc sự kiện `DELIVERED` cũ hồi sinh mã đã hủy.
   - `order_shipping_service.ts` chưa ghim CAS đầy đủ trên lease `wcg_ship_create_op_v1`, chưa cho Admin cấp lại vận đơn thay thế sau `CANCELLED` (hoặc ngược lại cho phép hồi sinh mã `CANCELLED` / đơn chưa trả tiền), chưa bảo vệ chống race 2 yêu cầu `PATCH` cấp lại vận đơn cùng lúc, và `buildShipmentPayload` báo nhầm vận đơn `CANCELLED` đã tách là `CONFIRMED`/`IN_TRANSIT` (đồng thời client `shippingService.ts` đọc sai tên trường `shippingStatus`/`waybillState` thay vì `currentStatus`/`shipmentState`).
   - `PATCH /api/shipping/[id]` thiếu kiểm phạm vi `SHIPPING_FULL`/`ORDERS_FULL`, chưa chặn lùi hạng hoặc hồi sinh `CANCELLED`; `POST /api/shipping/order/[id]` chưa chặn subaccount `VIEW_ORDERS`; `PUT /api/admin/shipping/config` dùng chung `SHIPPING_FULL` thay vì tách quyền `CARRIER_API_MANAGE`.
4. **Admin Orders, Live Toast, Modal Portal & Theme Boot (`[P1-1]`, `[P2-1]`, `[P2-6]`, `[P2-7]`, `[P2-8]`, `[P3-4]` + phát hiện P1 Vòng 2)**:
   - `order_status_service.ts` / `admin/orders/index.ts` / `OrdersModule.tsx` chưa chuẩn hóa `DISPUTED`/`REPORTED` & `RETURNED` kèm `paymentStatus = 'PAID'`, làm ẩn nút Hoàn tiền trên đơn khiếu nại/hoàn trả.
   - `App.tsx` truyền sai chữ ký callback toast sang `UniversalMallView` làm lộ chữ `"success"` thô trên toast live; đóng modal trên Chromium 134+ (`closedby="any"`) có thể kích hoạt `history.back()` 2 lần; **Vòng Phản Biện 2 phát hiện** sự kiện React synthetic `onPointerDown`/`onPointerUp` từ `AccessibleModalShell` con (qua `createPortal`, như `ShippingTrackingModal` trong `CartDrawerModal`) nổi bọt sang `AccessibleModalShell` cha khiến click nửa trái modal con đóng luôn modal cha.
   - `AdminApp.tsx` & `MembersModule.tsx` còn chuỗi toast realtime tiếng Việt cố định và closure ngôn ngữ cũ; `index.html` chưa ưu tiên `pine_theme` (`dark` mặc định) trên miền Admin gây FOUC.

---

## 2. Danh Sách Tệp Đã Sửa (`39` tệp qua `91d0455` → `57a09a0` → `d700151`)

- **Backend Tài chính, Hoàn tiền & Escrow (`8` tệp)**:
  - [`functions/services/order_refund_service.ts`](../functions/services/order_refund_service.ts)
  - [`functions/services/escrow_service.ts`](../functions/services/escrow_service.ts)
  - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts)
  - [`functions/api/admin/seller-disputes/[id]/resolve.ts`](../functions/api/admin/seller-disputes/[id]/resolve.ts)
  - [`functions/api/seller/orders/[id]/resolve-report.ts`](../functions/api/seller/orders/[id]/resolve-report.ts)
  - [`functions/api/seller-orders/multi/[id]/pay-core.ts`](../functions/api/seller-orders/multi/[id]/pay-core.ts)
  - [`functions/api/seller-orders/multi/[id].ts`](../functions/api/seller-orders/multi/[id].ts)
  - [`functions/services/order_status_service.ts`](../functions/services/order_status_service.ts)
- **Backend Vận đơn, Webhook, Phí ship & RBAC (`10` tệp)**:
  - [`functions/services/order_shipping_service.ts`](../functions/services/order_shipping_service.ts)
  - [`functions/services/shipping_carrier_service.ts`](../functions/services/shipping_carrier_service.ts)
  - [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/[carrier].ts)
  - [`functions/api/shipping/[id].ts`](../functions/api/shipping/[id].ts)
  - [`functions/api/shipping/order/[id].ts`](../functions/api/shipping/order/[id].ts)
  - [`functions/api/admin/shipping/config.ts`](../functions/api/admin/shipping/config.ts)
  - [`functions/api/admin/orders/index.ts`](../functions/api/admin/orders/index.ts)
  - [`functions/api/orders/create.ts`](../functions/api/orders/create.ts)
  - [`functions/api/orders/create-qr.ts`](../functions/api/orders/create-qr.ts)
  - [`functions/services/mission_service.ts`](../functions/services/mission_service.ts)
- **Frontend Web Khách, Admin, i18n & Boot (`13` tệp)**:
  - [`src/components/cart/CartDrawerModal.tsx`](../src/components/cart/CartDrawerModal.tsx)
  - [`src/components/seller/PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx)
  - [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx)
  - [`src/App.tsx`](../src/App.tsx)
  - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx)
  - [`src/services/shippingService.ts`](../src/services/shippingService.ts)
  - [`src/admin/AdminApp.tsx`](../src/admin/AdminApp.tsx)
  - [`src/admin/modules/OrdersModule.tsx`](../src/admin/modules/OrdersModule.tsx)
  - [`src/admin/modules/MembersModule.tsx`](../src/admin/modules/MembersModule.tsx)
  - [`src/admin/modules/ApiKeysModule.tsx`](../src/admin/modules/ApiKeysModule.tsx)
  - [`src/admin/components/ui/StatusBadge.tsx`](../src/admin/components/ui/StatusBadge.tsx)
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json), [`index.html`](../index.html)
- **Kiểm thử tự động, Scanner & Baseline (`7` tệp)**:
  - Tạo mới **Suite #53**: [`scripts/tests/test_post_3b6b28c_adversarial_fixes.ts`](../scripts/tests/test_post_3b6b28c_adversarial_fixes.ts) (`8/8` nhóm kiểm thử trên `schema/d1_prod_schema.sql`)
  - Cập nhật: [`package.json`](../package.json), [`scripts/check-hardcoded-i18n.cjs`](../scripts/check-hardcoded-i18n.cjs), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) (siết trần từ `1586` → `1585`), [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts), [`scripts/tests/test_cloudflare_audit_p0_p1.ts`](../scripts/tests/test_cloudflare_audit_p0_p1.ts), [`scripts/tests/test_post_audit_73afb96_2981b5b.ts`](../scripts/tests/test_post_audit_73afb96_2981b5b.ts).

---

## 3. Kiểm Thử & Phản Biện Đã Chạy

1. **Phản biện độc lập trước phát hành (3 vòng ngữ cảnh lạnh) — Bảng đối chiếu tách bạch nền ban đầu vs 3 vòng phản biện *(Đính chính `§8(c)` ngày `07/12/2026`)***:

   | Giai đoạn / Nguồn phát hiện | P0 | P1 | P2 | P3 | Trạng thái sau vá (`d700151`) |
   |---|---:|---:|---:|---:|---|
   | **Nền ban đầu** (tự hậu kiểm độc lập trên `3b6b28c`) | `2` | `9` | `8` | `4` | Đã vá 100% (`91d0455` → `d700151`) |
   | **Vòng Phản Biện 1** (2 tác nhân độc lập Backend + Frontend) | `0` | `5` | `10` | `6` | Đã vá 100% trước Vòng 2 |
   | **Vòng Phản Biện 2** (tác nhân độc lập toàn bộ `git diff`) | `1` | `3` | `3` | `1` | Đã vá 100% (`DIRECT_MOMO`, Portal bubble, `CANCELLED` lease/GET) |
   | **Vòng Phản Biện 3** (rà soát cuối trước ký duyệt) | `1` | `2` | `1` | `0` | Đã vá 100% (`resolveAdminDispute`, `releaseDueSellerOrders`, `order_shipping_service`, `shippingService`) |
   | **Tổng riêng 3 vòng phản biện (`V1 + V2 + V3`)** | **`2`** | **`10`** | **`14`** | **`7`** | **Ký duyệt cuối trước `d700151`: `0 P0 / 0 P1 / 0 P2` còn tồn** |

   - *Ghi chú phạm vi chứng minh*: Nhóm **Nền ban đầu (`2/9/8/4`)** là danh sách lỗi mở từ `3b6b28c`; tổng **`2/10/14/7`** là các phát hiện bổ sung được tìm thấy và vá kín qua 3 vòng phản biện ngữ cảnh lạnh trước khi đóng commit `d700151` (chứng minh hậu-fix bằng `Suite #53` `8/8 PASS` trên `d1_prod_schema.sql`, `53/53` suites, `8/8` Clean-Worktree và CDP `--fixture --live`).
   - **Vòng 1** (2 tác nhân độc lập Backend + Frontend): phát hiện `0 P0, 5 P1, 10 P2, 6 P3` → đã vá 100%.
   - **Vòng 2** (tác nhân độc lập toàn bộ `git diff`): phát hiện thêm `1 P0` (`DIRECT_MOMO` escrow release) + `3 P1` (nổi bọt React Portal `AccessibleModalShell`, webhook `CANCELLED` xóa lease `IN_FLIGHT`, `GET /api/shipping/order/:id` & `GET /api/shipping/:id` cho vận đơn hủy) + `3 P2` + `1 P3` (cùng 2 điểm `DIRECT_MOMO` trong `seller-disputes` và `resolve-report`) → đã vá 100% và bổ sung test Suite #53 (`R53.8`) + CDP click thực tế nửa trái `ShippingTrackingModal`.
   - **Vòng 3 & Ký duyệt cuối**: phát hiện thêm `1 P0` (`resolveAdminDispute` `DIRECT_SEPAY`/`DIRECT_MOMO` + phân tách affiliate/seller debit tx), `2 P1` (`releaseDueSellerOrders` `changes === 1` + `idempotencyId`; `order_shipping_service.ts` chặn hồi sinh mã `CANCELLED` & đơn `CANCELLED` chưa trả tiền), `1 P2` (`shippingService.ts` `waybillState` union) → đã vá 100%, xác minh toàn bộ SQL bind counts & cột khớp `schema/d1_prod_schema.sql`, Suite #53 `8/8 PASS`.
2. **8-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree`)** trên SHA `d700151`.
3. **1 Đường Phát Hành Duy Nhất (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)** với `DIRTY_PRE=0`, `DIRTY_POST=0`.
4. **Hậu kiểm Live đọc-chỉ + Bảo mật `401` + Chromium CDP (`--fixture --live --sha=d700151`) + Kiểm thử trình duyệt phản biện trực tiếp (`browser` subagent)** trên cả `universal-mall-shop.pages.dev` và `admin-universal-mall.pages.dev`.

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ [`docs/release_metrics_d700151.json`](release_metrics_d700151.json))

| Cổng / Hạng Mục Kiểm Chứng | Kết Quả Verbatim | Nguồn Bằng Chứng Trong Repo |
|---|---|---|
| **8-Gate Clean-Worktree (`d700151`)** | **`8/8 PASS` (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1Exit=0`; `tscPass2Errors=1585 <= 1585` (`delta=-16` vs `1601`, `checkedChangedTsFiles=33`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Bảo mật Rule 10 & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n=0` vi phạm trên `75/75` file (`4,928/4,928` khóa khớp VI/EN) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Ngân sách Tinh gọn (Lean Budgets)** | `AdminApp-DszW5ZG-.js = 613,350 B (598.97 KiB < 600 KiB)`; `_worker.js = 7,526,257 B (7.18 MiB < 7.5 MiB)`; `dist = 2,572 files (71.25 MiB)` *(đính chính `§8(e)` delta `dist/`: `46b68df: 2571` → `3b6b28c: 2573` `+2` chunk `addressService-*.js` & `shippingService-*.js` → `d700151: 2572` `-1` do Rollup gộp lại `shippingService-*.js`)*; **`leanMatchesDeployExact=true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_d700151.json`](release_metrics_d700151.json) |
| **Toàn bộ Bộ Kiểm Thử Đơn Vị & E2E** | **`53/53` suites PASS (`218` checkmarks passed, `0` failed)**, `cartRiskBrowser` PASS, `utf8GateScratchCheckedFiles=86 (failed=0)` | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **Single-Path Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=df31d6656d9d6eb1...`), `D1_MIGRATE_VERIFY_EXIT=0 (79/79)`, Shop `dc2313ea` (`103` uploaded), Admin `6ca5d9a5` (`103` uploaded), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_d700151.log`](deploy_all_d700151.log) |
| **Live Health, Policy & Artifacts** | `X-Build-Id=d700151` cả 2 miền (`shop_d1_ms: 7–10 ms`, `admin_d1_ms: 6–8 ms`, `queue_worker_health: 200`); `36/36` policy routes `200 OK` (`14/14` sitemap, `0` fake MOIT); `0` test artifacts | [`docs/verify_pages_release_d700151.log`](verify_pages_release_d700151.log), [`docs/verify_policy_links_d700151.log`](verify_policy_links_d700151.log), [`docs/audit_public_artifacts_d700151.log`](audit_public_artifacts_d700151.log) |
| **Live Security Probe (Read-Only)** | `8/8 PASS` (`GET/PATCH/DELETE /api/shipping/*`, `GET/POST /api/shipping/order/*`, `PUT /api/admin/shipping/config`, `DELETE /api/cart` đều trả **`401`**; `/api/peer-market/config` giữ `enabled=false, allow_create=false, hold=24`) | [`docs/live_security_probe_d700151.log`](live_security_probe_d700151.log) |
| **Chromium CDP (`--fixture --live`)** | `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`, `soakElapsedMs=67,162 ms` (`/en/dieu-khoan` `0` leak), nested `ShippingTrackingModal` left-click & backdrop click PASS, Focus Ring `1366×768` & `390×844` PASS | [`docs/visual_cdp_d700151.log`](visual_cdp_d700151.log) |
| **Live Browser Adversarial QA** | **5/5 nhóm PASS** trên `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`: toast VI/EN **`0` chữ `"success"` thô**; Cart Drawer số ít `1 item`; `PackageShareModal` `1× Escape` giữ `ProductDetailModal`, `1×` click nền trả `/en/store` sạch `?pkg=` không back kép, `goBack()` đóng mượt; Admin Dark boot `0` FOUC trắng; `0` console error, `0` 4xx/5xx bất thường, `0` ảnh vỡ nhìn thấy, `overflowPx <= 0` ở `1366×768` & `390×844` | `6` ảnh WebP (`16.5–64.1 KB`) tại [`docs/visual_evidence/sua_hau_kiem_d700151_07_12/`](visual_evidence/sua_hau_kiem_d700151_07_12/) |

> **Phạm vi kiểm chứng (Rule 14.5)**: Toàn bộ bài kiểm thử ghi/tranh chấp/hoàn tiền/vận đơn/webhook (`Suites #51–#53`) chạy trên handler Cloudflare Pages Function thật kết nối `node:sqlite` nạp DDL production từ [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql) (không tạo dữ liệu giả trên D1 live); kiểm chứng live trên `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev` thực hiện 100% ở chế độ đọc-chỉ (`0` tài khoản/đơn hàng mới trên D1 live; giỏ khách cục bộ đã dọn về `0`).

---

## 5. Commit ID

- **Code & Test Commits (đã đẩy `origin/main` và triển khai live)**:
  - `91d0455` — `fix(cart,refund,shipping,escrow,admin,ui): resolve post-3b6b28c adversarial audit P0/P1/P2 findings and add Suite #53`
  - `57a09a0` — `test(shipping): align legacy cloudflare audit orders mock with prod tracking_code and payment_status columns`
  - **`d700151`** — `test(shipping): align legacy 73afb96 orders mock with prod payment_status/tracking_code and paid SHIPPING status` *(Release Build SHA)*
- **Docs & Evidence Commit**: commit `[skip ci]` kế tiếp chứa báo cáo này, `docs/release_metrics_d700151.json`, log UTF-8, `6` ảnh WebP, và luân chuyển `CHANGELOG.md` (`#563`) / `KNOWN_ISSUES.md` (`ISSUE-401`).

---

## 6. Lệnh Khôi Phục (`Rollback`)

> Không có migration D1 mới (`schema_migrations=79/79`), vì vậy hoàn tác 100% an toàn chỉ ở tầng mã nguồn & Cloudflare Pages deployment (không dùng `git reset --hard`):

```bash
# 1. Hoàn tác không phá hủy chuỗi 3 commit code về đúng trạng thái trước đợt (8e59671 / live 3b6b28c)
git revert --no-commit d700151 57a09a0 91d0455
git commit -m "revert: rollback post-3b6b28c adversarial fixes (91d0455..d700151)"
git push origin main

# 2. Hoặc khôi phục tức thì trên Cloudflare Pages Dashboard (Rollback deployment về 8ce7f6a3 / 0665a895)
# Hoặc chạy lại build & deploy sạch sau khi revert:
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json"
```
