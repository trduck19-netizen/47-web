# CHANGELOG.md — Nhật Ký Thay Đổi & Lịch Sử Sửa Lỗi Dự Án

Toàn bộ các cập nhật, tính năng mới, và lịch sử sửa lỗi được ghi lại chi tiết tại đây.
Mỗi mục sửa lỗi đều ghi nhận **Nguyên nhân gốc rễ (Root Cause)**, **Giải pháp thành công (Solution)**, và **Giải pháp đã thất bại (Failed Attempts)** nhằm đảm bảo không bao giờ lặp lại sai lầm trong tương lai.

---

## [2026-11-29]

### 513. Khắc Phục 4 Nhóm Còn Lại Sau Kiểm Toán Billing SePay (`verifyAdminAuth` Scope Gate `403`, Máy Trạng Thái Thuê Bao & `ack-cut`, Lock Cho Scoped Sweep, Script Rule 10 & Đính Chính Số Log `#507–#510`) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý 4 nhóm còn lại sau kiểm toán 4 bản billing ngày 29/11/2026 (`4655439` → `cb3d07a` → `c1cee24` → `8c22d62`):
    - **Nhóm 1:** `verifyAdminAuth` bước 3 gán `scope: 'FULL'` cho mọi JWT `ADMIN` thường dù không có quyền `SELLER_SEPAY_MANAGE`, và route trả `401` thay vì `403` cho API Key/Admin JWT thiếu scope.
    - **Nhóm 2:** `adminSetBillingSubscriptionStatus` chưa chặn `CANCELLED` (trạng thái cuối) và nhánh resume về `ACTIVE` chưa xóa `shop_cut_acknowledged_at`; `acknowledgeShopCut` (#126) chưa kiểm `status === 'OVERDUE_CUT_REQUIRED'`; UI Admin/Seller chưa ẩn đúng nút thao tác.
    - **Nhóm 3:** `evaluateAndSweepBillingState` chỉ lấy lock D1 khi `isGlobalSweep`, khiến các lần quét có `scope` (`sellerId`/`buyerMemberId`) chạy song song có nguy cơ phát trùng cảnh báo.
    - **Nhóm 4 (Docs & Script):** `docs/rule10_scan.log` chỉ còn `RULE10_DONE` (`12` B) không có script sinh log trong repo, và `#507–#510` vẫn ghi `241.211` B (CRLF) thay vì `239.404` B (blob LF thật).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Phân quyền scope trong `verifyAdminAuth` (`functions/services/mission_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `settings/index.ts`, `security-logs/index.ts`, `audit-log.ts`, `automation/*`, `homepage-sections.ts`)*:
     - Bổ sung `ADMIN_DEFAULT_OPERATIONAL_SCOPES` (danh sách an toàn cho Admin vận hành qua 155 call site đã rà soát) và từ chối **`statusCode: 403`** cho JWT `ADMIN` thường (chưa có grant riêng) khi chạm các scope đặc quyền (`SELLER_SEPAY_MANAGE`, `API_KEYS_FULL`, `SYSTEM_SETTINGS_FULL`, `SYSTEM_SETTINGS_UPDATE`, `AUTOMATION_CENTER_FULL`, `SECURITY_LOGS_FULL`, `ADMIN_FULL`, hoặc scope mới ngoài allowlist) cũng như API Key hợp lệ thiếu scope. `SUPER_ADMIN` JWT, Master Secret và API Key đủ scope vẫn qua bình thường.
  2. *Nhóm 2 — Máy trạng thái thuê bao & UI (`functions/services/billing_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `functions/api/seller/billing/index.ts`, `AdminDailyBillingSubPanel.tsx`, `SellerDailyBillingManager.tsx`)*:
     - Chặn `HTTP 409` (`ALREADY_CANCELLED` / `INVALID_STATUS_TRANSITION`) mọi chuyển đổi rời khỏi `CANCELLED` hoặc sai chuyển tiếp; chỉ cho `PAUSED → ACTIVE` (và `ACTIVE | EXPIRING_SOON | OVERDUE_CUT_REQUIRED | SHOP_CONFIRMED_CUT → PAUSED | CANCELLED`), đặt `shop_cut_acknowledged_at = NULL` khi Admin mở lại `ACTIVE`.
     - Ràng buộc `acknowledgeShopCut` chỉ chấp nhận `status === 'OVERDUE_CUT_REQUIRED'` (`HTTP 409` cho trạng thái khác); cập nhật Admin UI không hiện nút Mở lại/Tạm dừng trên `CANCELLED` và Seller UI chỉ hiện nút `Xác nhận đã cắt` khi `status === 'OVERDUE_CUT_REQUIRED'`.
     - Đợt này **không thêm chuỗi UI mới** (dùng khóa VI/EN hiện có).
  3. *Nhóm 3 — Lock cho scoped sweep (`functions/services/billing_service.ts`)*:
     - Mở rộng lock D1 `billing_sweep_locks` cho mọi sweep theo từng key riêng (`seller_billing_sweep:<sellerId>`, `buyer_billing_sweep:<buyerMemberId>`, `scoped_billing_sweep:<sellerId>:<buyerMemberId>`) đồng thời nhường nếu `global_billing_sweep` đang chạy; lần gọi chồng chéo trả `skippedBecauseLocked: true` và không phát trùng cảnh báo.
  4. *Nhóm 4 — Script Rule 10 & Đính chính `CHANGELOG.md` (`scripts/check-rule10-secrets.cjs`, `package.json`, `docs/rule10_scan.log`, `CHANGELOG.md` #507–#510)*:
     - Tạo `scripts/check-rule10-secrets.cjs` (`npm run check:rule10`) chạy 3 pattern Rule 10 sinh log kiểm chứng vào `docs/rule10_scan.log` (`304` B); đính chính kích thước blob LF `239.404` B cho `#507–#510`.
- **Kiểm thử & Đo lường thực tế (đo đúng từ `docs/*.log`)**:
  - `npm test` (`docs/test_full_check.log`, `15.166` B): **`exit 0` (12/12 suite PASS: `daily-billing 24/24 PASS` [+3 nhóm test mới cho Nhóm 1–3], `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `docs/tsc_full_check.log` (`254.687` B LF — `homepage_exit=0` + `full_tsc_exit=2`): tổng **`1.652` lỗi** (**`0` lỗi mới** trên toàn bộ tệp tạo/sửa).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.81 MB`).
  - `npm run check:rule10` (`docs/rule10_scan.log`, `304` B): **`TOTAL_VIOLATIONS=0` (`RULE10_DONE`)**.
  - *(Chưa deploy / chưa `git push` theo đúng chỉ thị của Chủ web.)*

### 512. Khắc Phục Toàn Diện Nhóm 2, 3, 4, 5 & Lỗi Trả Muộn Kỳ Cũ (`billing.*` Auto-Upgrade Webhook Mặc Định, Chặn `409` Resume, Migration `0061` Chống Trùng Chu Kỳ + Lock Quét + GitHub Cron, Giữ Hạn Kỳ Mới Khi Trả Muộn Memo Cũ & Chuẩn Hóa Log `tsc_full_check.log`) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch `#512` đã duyệt (`ke_hoach_khac_phuc_toan_dien_nhom_2_3_4_5_va_tra_muon_29_11.md`) để xử lý triệt để 4 nhóm tồn đọng kiểm toán và lỗi trả muộn kỳ cũ làm lệch `next_due_at`:
    - Nhóm 2: Shop tạo sẵn webhook mặc định `["order.paid"]` nhưng chưa từng bấm lưu cài đặt `#/billing` vẫn chưa được nâng cấp `'billing.*'`.
    - Nhóm 3: `POST /api/seller/billing/subscriptions/:id/resume` không kiểm tra trạng thái, cho phép bấm trên thuê bao `ACTIVE` để gia hạn miễn phí 1 chu kỳ.
    - Nhóm 4: Thiếu `UNIQUE(subscription_id, cycle_no)`, thiếu ràng buộc chỉ 1 chu kỳ `PENDING`, thiếu lock khi quét đồng thời và chưa có lịch cron trong repo.
    - Lỗi mới: Trả muộn kỳ cũ bằng `memo` cũ (`settleSubscriptionCycleFromSepay`) ghi đè `next_due_at` vượt qua kỳ `PENDING`/`OVERDUE` mới hơn hoặc mở khóa `ACTIVE` dù còn kỳ quá hạn.
    - Nhóm 5 & Đính chính Rule 14 Chốt Chặn 2/3: Blob LF thực của `docs/tsc_full_check.log` tại `#509/#510` trên Git là **`239.404` B** (không phải `241.211` B kích thước CRLF Windows) và trước đó thiếu phần `tsconfig.homepage.json --noEmit --listFiles` + `full_tsc_exit=`.
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 2 (`functions/services/billing_service.ts`)*: Thêm `ensureDefaultShopWebhooksSubscribedToBilling(db, sellerId, explicitWebhookIds?)` gọi tại cả `validateProductBillingConfig` (khi bật `billing_mode !== 'ONE_TIME'`) và `dispatchBillingAlert` (khi `channels.webhook` bật và `webhook_ids` rỗng), tự nâng cấp webhook mặc định `['order.paid']` sang `['order.paid', 'billing.*']` nhưng tôn trọng danh sách sự kiện tùy chỉnh của Shop.
  2. *Nhóm 3 (`functions/services/billing_service.ts`, `functions/api/seller/billing/index.ts`, `src/components/seller/SellerDailyBillingManager.tsx`)*: Tạo `resumeSellerBillingSubscription` chặn `409 Conflict` (`ALREADY_ACTIVE` / `ALREADY_CANCELLED`) với `ACTIVE` / `EXPIRING_SOON` / `CANCELLED`; khi mở lại từ `PAUSED` / `OVERDUE_CUT_REQUIRED` / `SHOP_CONFIRMED_CUT`, chuyển kỳ `OVERDUE` cũ thành `WAIVED` và bảo toàn nguyên `next_due_at` tương lai nếu còn (UI đồng bộ ẩn nút Mở lại khi `ACTIVE`/`EXPIRING_SOON`/`CANCELLED`).
  3. *Nhóm 4 (`functions/services/d1_service.ts`, `functions/services/billing_service.ts`, `.github/workflows/billing-sweep-cron.yml`)*: Thêm Migration `0061_billing_cycle_uniqueness_and_lock_v1` tạo bảng `billing_sweep_locks`, `uq_sbc_sub_cycle_no (subscription_id, cycle_no)` và partial unique index `uq_sbc_sub_one_pending (subscription_id) WHERE status = 'PENDING'`; thêm `acquireBillingSweepLock`/`releaseBillingSweepLock` (TTL `55s`) bọc `evaluateAndSweepBillingState` toàn sàn; bắt lỗi `UNIQUE` trả kết quả idempotent trong cả sweep lẫn `createManualNextCycleForSubscription`; thêm workflow GitHub Actions chạy mỗi 15 phút gọi `/api/cron/billing-sweep` với `secrets.CRON_SECRET`.
  4. *Lỗi trả muộn kỳ cũ (`functions/services/billing_service.ts`)*: Trong `settleSubscriptionCycleFromSepay`, kiểm tra các chu kỳ `PENDING`/`OVERDUE` còn lại (`ORDER BY cycle_no ASC`); nếu còn, neo `current_period_*` & `next_due_at` đúng theo chu kỳ nợ/chờ cũ nhất (`oldestRemaining.due_at`) và giữ nguyên trạng thái cắt / không phát `billing.service_resumed` nếu số kỳ `OVERDUE` vẫn chạm ngưỡng.
- **Kiểm thử & Đo lường thực tế (đo đúng theo Git LF blob)**:
  - `npm test` (`docs/test_full_check.log`, `14.582` B): **`exit 0` (12/12 suite PASS: `daily-billing 21/21 PASS`, `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `docs/tsc_full_check.log` (`254.210` B LF — đã chuẩn hóa đủ Section 1 `npx tsc -p tsconfig.homepage.json --noEmit --listFiles` `homepage_exit=0` + Section 2 `npx tsc -p tsconfig.json --noEmit` `full_tsc_exit=2` + UTC timestamp): tổng `1.652` lỗi (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.29 MB`, `dist/ 69.80 MB`); `docs/rule10_scan.log` (`12` B): `RULE10_DONE` (`0` vi phạm).

### 511. Cập Nhật Quy Tắc 7 (`GEMINI.md`, `AGENTS.md`): Cho Phép Tạo Dữ Liệu Thử Có Tiền Tố Định Danh & Bắt Buộc Xóa Sạch Ngay Sau Kiểm Chứng (`finally` + Zero-Residual Check) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Chủ sở hữu yêu cầu làm rõ **Quy tắc 7** để tác nhân chủ động được phép tạo dữ liệu thử tạm thời phục vụ kiểm chứng E2E/giao diện (khi có quyền/phiên hợp lệ), đi kèm ràng buộc xóa sạch tức thì ngay sau khi kiểm chứng và đối soát 0 bản ghi tồn dư.
- **Thay đổi áp dụng**:
  - Cập nhật mục `### 🧹 7.` trong `GEMINI.md` và `AGENTS.md` theo chuẩn mới: cho phép tạo dữ liệu thử tạm gắn tiền tố nhận diện (`__TEST_VERIFY__`, `test_verify_`), bắt buộc xóa sạch trong khối `finally` / script dọn dẹp kể cả khi PASS hay FAIL, xóa cache liên quan nếu có, và đối soát 0 dữ liệu tồn dư trước khi báo cáo.
  - Xoay vòng mục `#491` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ `CHANGELOG.md` đúng `20` mục hoạt động (Rule 6 Step 1).

### 510. Bổ Sung Giám Sát Thu Tiền Theo Ngày & Cảnh Báo Cắt Dịch Vụ Toàn Sàn Trong Admin Console (`#/seller-sepay` → `AdminDailyBillingSubPanel`, `/api/admin/seller-sepay/billing*`, Quét Hạn Thủ Công & Tạm Dừng/Mở Lại Thuê Bao) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Theo yêu cầu Chủ web (`ke_hoach_bo_sung_giam_sat_thu_tien_theo_ngay_admin_29_11.md`), bổ sung góc nhìn quản trị toàn sàn cho hệ thống Thu Tiền Theo Ngày trực tiếp bên trong **SePay Gian Hàng** (`#/seller-sepay`) mà không làm phình Sidebar hoặc tăng chunk `AdminApp`.
- **Giải pháp áp dụng (Solution)**:
  1. *Service & Admin Endpoints (`functions/services/billing_service.ts`, `functions/api/admin/seller-sepay/index.ts`, `cache_service.ts`, `ApiKeysModule.tsx`)*:
     - Thêm `getAdminBillingOverview` (tổng hợp KPI toàn sàn, danh sách `seller_billing_subscriptions` lọc theo `status`/`q` + `latest_cycle`, và tối đa `80` dòng `seller_billing_alert_logs`) cùng `adminSetBillingSubscriptionStatus` (`PAUSED`/`ACTIVE`/`CANCELLED`, giữ nguyên `seller_orders` gốc).
     - Nối `GET /api/admin/seller-sepay/billing`, `POST /api/admin/seller-sepay/billing/sweep` (quét hạn toàn sàn ngay), và `POST /api/admin/seller-sepay/billing/subscriptions/:id/status` dưới quyền `SELLER_SEPAY_MANAGE`, loại trừ khỏi `shouldBumpCatalogEpoch`, ghi Audit Log `admin_audit_logs` và cập nhật mô tả scope `SELLER_SEPAY_MANAGE` (Rule 8).
  2. *Giao Diện Admin Lazy-Load & Song Ngữ VI/EN (`AdminDailyBillingSubPanel.tsx`, `SellerSepayGatewayModule.tsx`, `vi.json`, `en.json`, `check-hardcoded-i18n.cjs`)*:
     - Tạo `AdminDailyBillingSubPanel.tsx` tải lười qua `React.lazy()` với 2 tab con trong `#/seller-sepay` (*Thuê bao Theo Ngày* & *Cảnh báo & Cắt Dịch Vụ*), bảng chuẩn Rule 9 `table-fixed w-full`, modal nhập lý do trong ứng dụng (không dùng `window.prompt`), đồng bộ `45/45` file i18n guard.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.541` B): **`45/45 PASSED`**.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `HP_EXIT=0`, `TSC_TOTAL=1652` (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.702` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `dist/_worker.js 7.27 MB`, `dist/ 69.79 MB`).
  - `npm test` (`docs/test_full_check.log`, `14.170` B): **`exit 0` (12/12 suite PASS: `daily-billing 17/17 PASS`, `messaging 20/20 PASS`, `e2e-wrangler-messages 14/14 PASS`)**; `docs/rule10_scan.log` (`154` B): `TOTAL_VIOLATIONS=0`.

### 509. Sửa 6 Lỗi Tích Hợp Thực Chiến Luồng Thu Tiền Theo Ngày Direct SePay (`billing.*` Webhook Auto-Upgrade, `POSTPAID_DAILY` Chu Kỳ #2+, Projection `sync-lite`, `POST /api/seller-orders`, `MANUAL_SERVICE` & Nút Tạo QR Đóng Sớm) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện kế hoạch kiểm toán & sửa lỗi `#509` đã duyệt (`ke_hoach_sua_loi_thu_tien_theo_ngay_29_11.md`) sau khi đối chiếu báo cáo `#508` với mã nguồn thực tế `4655439`.
- **Nguyên nhân & Giải pháp áp dụng (Solution)**:
  1. *Tự động gán `billing.*` cho Webhook được chọn (`billing_service.ts`, `supplier_connector_service.ts`, `seller/billing/index.ts`, `SellerDailyBillingManager.tsx`, `SellerAffiliateManager.tsx`)*:
     - Webhook tạo từ `#/affiliate` mặc định `events: ['order.paid']` khiến `dispatchSupplierFulfillmentWebhook` bỏ qua `billing.*` và `billing.test_alert`. Đã hỗ trợ khớp prefix `'billing.*'` + `billing.test_alert` khi chỉ định `webhookId`; bổ sung selector chọn `webhook_ids` & ô `postpaid_max_unpaid_cycles` ngay trong `SellerDailyBillingManager.tsx`, và tự động bổ sung `'billing.*'` vào `events_json` khi Shop lưu cài đặt Webhook.
  2. *Sửa `POSTPAID_DAILY` & `PREPAID_CYCLE` tịnh tiến chu kỳ (`billing_service.ts`)*:
     - Đánh dấu Kỳ #1 `PAID` khi đơn gốc đã thanh toán (chống thu trùng ngày đầu) và đặt hạn kỳ #2 cuối ngày 2 (`t2`); sửa `settleSubscriptionCycleFromSepay` để không nhảy cóc thêm 1 kỳ khi trả đúng hạn `PREPAID_CYCLE` và không kẹt mốc `due_at` cũ ở `POSTPAID_DAILY`; bổ sung thực thi `postpaid_max_unpaid_cycles` và lọc `tx.transferType === 'in'` trong `tryVerifyCycleViaSellerApiToken`.
  3. *Projection `sync-lite`, Đơn Ví Core `/gian-hang/:slug`, `MANUAL_SERVICE` & Đóng Sớm (`d1_service.ts`, `sync-lite.ts`, `seller-orders/index.ts`, `multi.ts`, `pay-core.ts`, `seller_sepay_service.ts`, `billing/index.ts`, `MyReceivedCodesModal.tsx`)*:
     - Bổ sung 5 cột `billing_*` vào `loadAllStoreProductsD1` và whitelist của `/api/sync-lite` (`functions/api/sync-lite.ts`); gắn gate Direct SePay + `enrollPaidOrderIntoDailyBillingIfApplicable` cho `POST /api/seller-orders`; hỗ trợ `MANUAL_SERVICE` dùng `stock_quantity` xuyên suốt `multi.ts` → `pay-core.ts` → `seller_sepay_service.ts`; thêm `POST /api/billing/subscriptions/:id/next-cycle` (idempotent) và tự tải danh sách thuê bao ngay khi mở `MyReceivedCodesModal`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.492` B): **`44/44 PASSED`**.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `HP_EXIT=0`, `TSC_TOTAL=1652` (**`0` lỗi mới**).
  - `npm run build` (`docs/build_success.log`, `21.522` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.26 MB`, `dist/ 69.76 MB`).
  - `npm test` (`docs/test_full_check.log`, `13.976` B): **`exit 0` (12/12 suite PASS: `icons 12/12`, `products 10/10`, `suppliers 118/118`, `sync-epoch 93/93`, `intershop 21/21`, `seller-sepay 30/30`, `seller-portal 40/40`, `brand 12/12`, `seller-10img 18/18`, `messaging 20/20`, `daily-billing 15/15`, `e2e-wrangler-messages 14/14`)**; `docs/rule10_scan.log` (`154` B): `TOTAL_VIOLATIONS=0`.

### 508. Hệ Thống Thu Tiền Theo Ngày / Chu Kỳ Vào Thẳng STK Shop (`Direct SePay` `SUB-QR-...`, Linh Hoạt `PREPAID_CYCLE` / `POSTPAID_DAILY`, Cảnh Báo Đa Kênh + HMAC Webhook Chủ Động Cắt Dịch Vụ) (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai theo Implementation Plan đã duyệt (`ke_hoach_trien_khai_thu_tien_theo_ngay_sepay_29_11.md`): cho phép gian hàng bán dịch vụ bảo hành/thuê theo ngày ("dùng ngày nào thanh toán ngày đó") thu tiền thẳng vào STK Shop, Sàn tự động xác minh tiền về qua `Direct SePay` và phát cảnh báo + Webhook HMAC để Shop chủ động cắt dịch vụ ngay khi quá hạn (giữ nguyên vẹn đơn gốc `seller_orders` & Tủ mã).
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL D1 Migration `0060_seller_daily_billing_v1` (`functions/services/d1_service.ts`)*:
     - Mở rộng `seller_products` thêm `billing_mode` (`ONE_TIME` | `PREPAID_CYCLE` | `POSTPAID_DAILY`), `billing_interval_hours`, `billing_unit_price_core`, `billing_deposit_core`, `billing_grace_minutes` (kèm cold guard trong `ensureMarketplaceSchema`).
     - Tạo 4 bảng mới: `seller_billing_subscriptions`, `seller_billing_cycles` (mã duy nhất `SUB-QR-...`), `seller_billing_alert_settings`, `seller_billing_alert_logs` và 4 index.
  2. *Lõi Đối Soát SePay & Cảnh Báo Đa Kênh (`functions/services/billing_service.ts`, `seller_sepay_service.ts`, `webhooks/sepay/seller/[sellerId].ts`)*:
     - `settleDirectSepayTransfer` bắt mã `SUB-QR-...` / `SUBQR...`, gọi `settleSubscriptionCycleFromSepay` khớp STK & số tiền (xử lý `UNDERPAID`, `ACCOUNT_MISMATCH`, `DUPLICATE_PAYMENT`, tự động gia hạn + `billing.service_resumed` khi khách trả bù).
     - `evaluateAndSweepBillingState` sinh kỳ tự động, chạy **chống cắt oan** qua `fetchSepayRecentTransactions` (API Token chỉ-xem của Shop) trước khi chốt `OVERDUE_CUT_REQUIRED`, rồi điều phối 4 kênh (`inApp`, `chat` `SELLER_ADMIN`, `telegram` `sendTelegramApiMessage`, `webhook` HMAC-SHA256 `dispatchSupplierFulfillmentWebhook` với `action: "CUT_SERVICE"`).
  3. *API Routes, Cron Fail-Closed & Nối Đơn (`functions/api/seller/billing/index.ts`, `functions/api/billing/index.ts`, `functions/api/cron/billing-sweep.ts`, `_worker.ts`, `cache_service.ts`, `multi.ts`, `pay-core.ts`, `seller/products/*`)*:
     - Thêm `POST /api/cron/billing-sweep` bảo vệ bằng `CRON_SECRET` (`503` Fail-Closed nếu thiếu/ngắn, `401` sai secret), `validateProductBillingConfig` bắt buộc `Direct SePay` đang bật trước khi mở bán thu tiền ngày, và `enrollPaidOrderIntoDailyBillingIfApplicable` nối đơn hoàn tất.
  4. *Giao Diện Seller & Khách Hàng Song Ngữ VI/EN (`SellerDailyBillingManager.tsx`, `SellerPortalSidebar.tsx`, `sellerPortalTheme.ts`, `SellerCenterView.tsx`, `SellerProductEditorModal.tsx`, `ProductDetailModal.tsx`, `MyReceivedCodesModal.tsx`, `vi.json`, `en.json`, `test_daily_billing_sepay.ts`, `test_seller_portal_standalone.ts`, `test_intershop_affiliate.ts`)*:
     - Thêm tab `#/billing` lazy-loaded (`ALL_SELLER_TABS` 12 → 13) chuẩn Rule 9 `table-fixed w-full`, form tùy chỉnh 4 kênh & 5 nhóm sự kiện + test alert 1 chạm; tab **Dịch vụ định kỳ** cho Khách xem VietQR & nút **Tôi đã chuyển khoản — Kiểm tra ngay**.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.492` B): **`44/44 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `hp=0`, `TSC_TOTAL_ERRS=1652` (**`0` lỗi mới** trên toàn repo & `0` lỗi trong toàn bộ tệp mới/sửa).
  - `npm run build` (`docs/build_success.log`, `21.520` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.25 MB`, `dist/ 69.74 MB`).
  - `npm test` (`docs/test_full_check.log`, `13.438` B): **`exit 0` (12/12 suite PASS: `icons 12/12`, `products 10/10`, `suppliers 118/118`, `sync-epoch 93/93`, `intershop 21/21`, `seller-sepay 30/30`, `seller-portal 40/40`, `brand 12/12`, `seller-10img 18/18`, `messaging 20/20`, `daily-billing 10/10`, `e2e-wrangler-messages 14/14`)**; `docs/rule10_scan.log` (`126` B): `TOTAL_VIOLATIONS=0`.

### 507. Clickable Thẻ Sản Phẩm Trong Tin Nhắn (Mở Ngay Mua Hàng + Fallback `seller_products`) & Làm Nổi Bật Danh Sách Hội Thoại Ở Kênh `Tất Cả` Trên 3 Cổng (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Thẻ `meta.product` trong [`ChatThreadPane.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ChatThreadPane.tsx) và danh sách *"Sản phẩm của Shop"* trong [`ConversationContextPanel.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/components/chat/ConversationContextPanel.tsx) chỉ render `<div>` tĩnh, đồng thời `GET /api/products/:id` mới truy vấn bảng `products` mà chưa fallback sang `seller_products`.
  - Cột danh sách hội thoại ở tab `Tất cả` trên cả 3 cổng dùng dòng phẳng `divide-y` thiếu nhãn phân loại kênh và thiếu viền thẻ nổi, khiến các phòng trong Dark Mode hòa lẫn vào nền.
- **Giải pháp áp dụng (Solution)**:
  1. *API Fallback `seller_products` & Metadata (`functions/api/products/[id].ts`, `functions/services/messaging_service.ts`)*:
     - Mở rộng `GET /api/products/:id` tự động truy vấn fallback sang `seller_products` JOIN `sellers` (`APPROVED`, chưa ẩn/xóa) và chuẩn hóa đầy đủ trường `StoreProduct` / `variants` tương thích `ProductDetailModal` & `ProductCheckoutModal`; bổ sung `seller_slug` vào `resolveContextProductFromD1` và `getConversationContextItems`.
  2. *Resolver & Routing Mua Ngay (`src/App.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/hooks/useAdaptiveMessaging.ts`, `ChatThreadPane.tsx`, `ConversationContextPanel.tsx`)*:
     - Nâng cấp `handleSelectProductById` và deep-link `?product=` trong `App.tsx` tự fallback gọi `/api/products/:id` rồi mở ngay `ProductDetailModal` tại chỗ cho Khách hàng (`/messages` và `QuickChatWidget`), hiện toast VI/EN nếu sản phẩm ngừng bán/xóa; thêm `openPublicProductPage` mở tab mới `/?product=<id>` cho Seller/Admin.
     - Biến thẻ sản phẩm trong bong bóng chat và panel Ngữ cảnh thành nút bấm tương tác kèm nhãn `Xem & Mua` / `View & Buy`.
  3. *Làm Nổi Bật Danh Sách Hội Thoại Ở Kênh `Tất cả` (`MessagesCenterView.tsx`, `QuickChatWidget.tsx`, `SellerMessagesTab.tsx`, `MessagesModule.tsx`, `vi.json`, `en.json`)*:
     - Trích helper `getConversationCardClassName` nâng cấp các dòng thành thẻ `rounded-xl` tách khối rõ ràng trên cả Sáng/Tối, viền trái dày + nền sáng nổi bật cho phòng đang chọn/chưa đọc, gắn nhãn kênh phân biệt màu (`Gian hàng`, `CSKH Sàn`, `Khách hàng`, `Khách ↔ CSKH`, `Shop ↔ CSKH`, `Giám sát`), huy hiệu `Đang xem`/`Đã khóa`, và bộ đếm số lượng trên từng tab lọc.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.404` B): `hp=0`, **`1.652` lỗi** (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.335` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 571.17 KB`, `_worker.js 7.15 MB`, `dist/ 69.60 MB`).
  - `npm test` (`docs/test_full_check.log`, `12.265` B): **`exit 0` (`test:messaging` `20/20 PASS`, `test:e2e-wrangler-messages` `14/14 PASS`)**; `docs/rule10_scan.log` (`126` B): `TOTAL_VIOLATIONS=0`.

### 506. Sửa Lỗi Cổng Admin Thiếu Số `(N)` Chưa Đọc Trên Tiêu Đề Tab & Kết Nối Công Tắc Cài Đặt (`AdminApp.tsx`, `MessagesModule.tsx`) (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - `src/admin/AdminApp.tsx` chưa gọi `useUnreadSummaryPolling` (`/api/admin/messages/unread-summary`) và `useChatNotificationSettings()`, nên `document.title` trong `AdminApp.tsx` bỏ sót tiền tố `(N) ` khi có tin nhắn chưa đọc và công tắc bật/tắt số tab trong `ChatSettingsPopover` không có tác dụng trên Admin Console; đồng thời `MessagesModule` chưa đẩy `onUnreadChanged` lên `AdminApp`.
- **Giải pháp áp dụng (Solution)**:
  - Bổ sung `getAdminPollingHeaders`, `useChatNotificationSettings()`, `useUnreadSummaryPolling({ enabled: isAuthenticated, apiPrefix: '/api/admin/messages', pausePolling: currentTab === 'messages', getHeaders: getAdminPollingHeaders })` trong `src/admin/AdminApp.tsx`, nối `(adminUnreadMessages > 0 && chatSettings.tabBadgeEnabled)` vào `document.title` và truyền `onUnreadChanged={setAdminUnreadMessages}` xuống `MessagesModule.tsx`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `241.237` B): `hp=0`, **`1.652` lỗi** (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.335` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS** (`AdminApp 571.17 KB`, `_worker.js 7.14 MB`, `dist/ 69.58 MB`).
  - `npm test` (`docs/test_full_check.log`, `12.168` B): **`exit 0` (11/11 suite PASS, `test:messaging` `19/19 PASS`, `test:e2e-wrangler-messages` `14/14 PASS`)**.

### 505. Toàn Quyền Chủ Web (`SUPER_ADMIN`) Giám Sát Tin Nhắn Toàn Sàn — Mặc Định Tắt, Tùy Chỉnh Quyền `ADMIN` Cấp Dưới, Mở Khóa Phòng (`Unblock`), Ẩn Tin Vi Phạm (`Moderate`) & Audit Log `security_logs` (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thiết lập chế độ **Giám Sát Toàn Sàn (`Owner Messaging Oversight`)** cho Chủ Web tại `#/messages` theo kế hoạch đã duyệt (`ke_hoach_toan_quyen_chu_web_giam_sat_tin_nhan_29_11.md`): mặc định **TẮT**, chỉ **`SUPER_ADMIN`** (hoặc Master Key / API Key có `MESSAGES_OVERSIGHT` / `ADMIN_FULL`) được bật/tắt & tùy chỉnh 3 quyền con cho nhân sự `ADMIN` cấp dưới (mặc định đều tắt 100%), và giữ phòng `BUYER_SELLER` luôn ở chế độ **chỉ xem + Khóa/Mở khóa + Ẩn tin** (tuyệt đối không nhắn chen ngang vào phòng Khách ↔ Shop).
- **Giải pháp áp dụng (Solution)**:
  1. *Phân Quyền & Scope `MESSAGES_OVERSIGHT` (`functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx` — Rule 8)*:
     - Mở rộng `verifyAdminAuth` trả rõ `adminRole` (`'OWNER_MASTER' | 'SUPER_ADMIN' | 'ADMIN' | 'API_KEY'`) và `isSuperAdminOwner`; đăng ký scope `MESSAGES_OVERSIGHT` vào `hasScope` và `ALL_API_SCOPES`.
  2. *API Giám Sát, Mở Khóa & Kiểm Duyệt (`functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`)*:
     - Lưu cấu hình tập trung `wcg_messaging_owner_oversight_v1` trong D1 `system_settings` (mặc định `{ enabled: false, adminPermissions: { canViewAllBuyerSeller: false, canBlockUnblock: false, canModerateHide: false } }`), thêm `GET/PUT /api/admin/messages/oversight-setting`, `POST /api/admin/messages/conversations/:id/unblock`, `POST /api/admin/messages/conversations/:id/messages/:msgId/moderate`.
     - Mọi thao tác Bật/Tắt/Phân quyền/Khóa/Mở khóa/Ẩn tin đều ghi Audit Log vào **`security_logs`**; giữ `POST .../messages` vào `BUYER_SELLER` trả cứng `403 DISPUTE_AUDIT_READONLY`.
  3. *Giao Diện Admin & Kiểm Duyệt (`src/admin/modules/MessagesModule.tsx`, `src/components/chat/ChatThreadPane.tsx`, `src/hooks/useAdaptiveMessaging.ts`)*:
     - Thêm công tắc `🛡️ Giám sát: Tắt/Bật` + popover tùy chỉnh quyền `ADMIN` dành riêng cho `SUPER_ADMIN`, banner nhắc tắt nhanh khi đang bật, tab `Khách ↔ Shop` (`ALL_BUYER_SELLER`), nút `🔓 Mở khóa phòng` và nút `Ẩn tin vi phạm` (có thanh xác nhận lý do trước khi ẩn).
  4. *Song Ngữ VI/EN & Mở Rộng Unit Test (`vi.json`, `en.json`, `test_messaging_platform.ts`)*:
     - Đồng bộ `vi.json` / `en.json` lên **`3.226 / 3.226`** khóa lá đối xứng (`check:i18n`: `43/43 PASSED`, `0` chuỗi cứng); bổ sung 3 bộ test mới (`Test 17–19`) nâng `test:messaging` từ `16/16` lên **`19/19 PASS`**.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `12.168` B, **11/11 suite PASS, `exit 0`**): gồm `test:messaging` (**`19/19 PASS`**) và `test:e2e-wrangler-messages` (**`14/14 PASS`**, `docs/e2e_wrangler_messages.log`, `987` B).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**; `tsc` (`docs/tsc_full_check.log`, `241.237` B): `hp=0`, **`1.652`** lỗi (`0` lỗi mới).
  - `npm run build` (`docs/build_success.log`, `21.337` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES**; `docs/rule10_scan.log` (`53` B): `TOTAL_VIOLATIONS=0`.

### 504. Nâng Cấp Giao Diện Nhắn Tin App-Shell 1 Khung (`100dvh`) Đồng Bộ 3 Cổng, Bố Cục 3 Cột Ngữ Cảnh `/context`, `⚙️ Cài Đặt`, Câu Mẫu `⚡`, Emoji & Tiêu Đề Tab `(N)` (29/11/2026)
- **Nguyên nhân gốc rễ (Root Cause)**:
  - Trên màn hình laptop tiêu chuẩn (`1366×768` có bookmark bar, chiều cao khả dụng ~`630–660px`), `/messages` vẫn giữ nguyên Sticky Search + Sub-nav (`~115px`), Breadcrumb thiếu nhãn `'messages'`, Footer 5 cột (`~500px`), cùng `min-h-[520px]` trên `MessagesCenterView` / `SellerMessagesTab` (`min-h-[460px]` trên `MessagesModule`), đẩy ô nhập tin nhắn tràn xuống dưới mép màn hình và phát sinh thanh cuộn dọc ngoài.
  - Ngoài ra ở bản v1, mũi tên `<` mobile hiển thị cả trên Desktop, dải 3 nút câu mẫu chiếm `~38px` cố định, thiếu chọn Đơn hàng/Sản phẩm 1 chạm, chia ngày, nút Copy tin nhắn, `↓ Tin mới`, lọc `Chưa đọc`, âm báo và tiêu đề tab `(N)`.
- **Giải pháp áp dụng (Solution)**:
  1. *Backend API Ngữ Cảnh `/context` (`functions/services/messaging_service.ts`, `functions/api/messages/_router.ts`)*:
     - Bổ sung `getConversationContextItems(db, actor, conversationId)` cùng 3 tuyến `GET /api/messages/conversations/:id/context`, `/api/seller/messages/.../context`, `/api/admin/messages/.../context` kiểm tra quyền qua `assertConversationAccess(..., { write: false })` (anti-IDOR), trả selective projection tối đa 5 đơn `seller_orders` và 6 sản phẩm `APPROVED`.
  2. *App-Shell `100dvh` 1 Khung Đồng Bộ 3 Cổng (`src/App.tsx`, `UniversalMallView.tsx`, `SellerPortalApp.tsx`, `SellerCenterView.tsx`, `SellerMessagesTab.tsx`, `AdminLayout.tsx`, `MessagesModule.tsx`, `MessagesCenterView.tsx`)*:
     - Khách hàng (`/messages` & `/en/messages`): giữ Topbar gọn kèm nút **`← Về Sàn`**, ẩn Sticky Search/Sub-nav/Breadcrumb/Footer, khóa `h-dvh overflow-hidden flex flex-col`.
     - Seller Portal (`#/messages`) & Admin (`#/messages`): khóa `h-dvh overflow-hidden flex flex-col` + `flex-1 min-h-0`, gỡ bỏ toàn bộ `min-h-[520px]` / `min-h-[460px]`, giữ nguyên đáy an toàn Mobile Admin (`pb-20 sm:pb-3`) và thu gọn KPI bar Admin thành 1 dòng chuẩn Rule 9.
     - Bố cục 3 cột thông minh trên `>= 1280px` (`xl:` mở sẵn `ConversationContextPanel` ~`272–296px`, `< xl` trượt drawer qua nút `ⓘ`), thêm lọc **Chưa đọc (`unread`)**, chấm cam chưa đọc, và **1 nút `⚙️ Cài đặt` duy nhất** (`ChatSettingsPopover.tsx`) gom công tắc Âm báo Web Audio (`0 KB` tải file) & Tiêu đề tab `(N)` — giữ Header phòng chat sạch tinh.
  3. *Nâng Tầm Trải Nghiệm `ChatThreadPane.tsx` & Hooks (`src/hooks/useAdaptiveMessaging.ts`, `src/components/chat/ChatThreadPane.tsx`, `ConversationContextPanel.tsx`)*:
     - Ẩn nút `<` trên Desktop (`md:hidden`), bổ sung vạch chia ngày (`Hôm nay`/`Hôm qua`/`dd/MM/yyyy`), gom cụm tin liên tiếp 2 phút, nút Copy khi rê chuột, nút nổi **`↓ Tin mới`**, auto-focus ô nhập trên Desktop, và thanh soạn tin 1 dòng tự giãn với `paperclip` **`+ Đính kèm`**, `⚡ Câu mẫu` nổi, và `😊 Emoji`.
  4. *Song Ngữ VI/EN & Kiểm Thử Mở Rộng (`vi.json`, `en.json`, `check-hardcoded-i18n.cjs`, `test_messaging_platform.ts`, `e2e_wrangler_messages.mjs`)*:
     - Đồng bộ `vi.json` / `en.json` đạt **`3.205 / 3.205`** khóa lá đối xứng, đưa `ChatSettingsPopover.tsx` & `ConversationContextPanel.tsx` vào `IN_SCOPE_UI_FILES` (`43/43 PASSED`, `0` chuỗi cứng).
- **Kiểm thử & Đo lường thực tế**:
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.439` B): **`43/43 PASSED`**, `0` chuỗi cứng.
  - `tsc` (`docs/tsc_full_check.log`, `239.452` B): `homepage_exit=0`, `full_exit=2` tổng **`1.652` lỗi** (`0` lỗi mới, `TS6133 = 455`).
  - `npm run build` (`docs/build_success.log`, `21.336` B) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 570.58 KB`, `dist/_worker.js 7.12 MB`, `dist/ 69.54 MB`).
  - `npm test` (`docs/test_full_check.log`, `11.863` B, **11/11 suite PASS, `exit 0`**): gồm `test:messaging` (**`16/16 PASS`**) và `test:e2e-wrangler-messages` (**`14/14 PASS`** trong `docs/e2e_wrangler_messages.log`, `987` B).
  - `docs/rule10_scan.log` (`53` B): `TOTAL_VIOLATIONS=0`.

### 503. Tính Năng Nhắn Tin Web Động Phương Án A: D1 `chat_conversations` / `chat_messages` (Migration `0059`), 3 Cổng Khách (`/messages` + `QuickChatWidget`), Seller (`/seller#/messages`) & Admin (`#/messages`), Chặn/Báo Cáo, Scope `MESSAGES_MANAGE` (Rule 8) & Song Ngữ VI/EN (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai trọn vẹn hệ thống Nhắn tin web động theo **Phương án A** (D1 SQLite + Edge HTTP API + Smart Adaptive Polling + Cross-Tab `BroadcastChannel`) dựa trên kế hoạch chốt qua `/grill-me` và Mục bổ sung 6 (`ke_hoach_tinh_nang_nhan_tin_phuong_an_a_29_11.md`), giữ đúng 3 luồng giao dịch & hỗ trợ an toàn (`BUYER_SELLER`, `BUYER_ADMIN`, `SELLER_ADMIN`) — chưa mở `BUYER_BUYER`. Chốt 1 commit kèm log thô để người dùng kiểm tra trước khi deploy.
- **Giải pháp áp dụng (Solution)**:
  1. *CSDL D1 Migration `0059_platform_messaging_v1` & Lõi Nghiệp Vụ (`functions/services/d1_service.ts`, `functions/services/messaging_service.ts`, `functions/services/cache_service.ts`)*:
     - Tạo bảng `chat_conversations` (`participant_key` unique chống mở trùng phòng, `status`), `chat_messages` (`id AUTOINCREMENT`, `client_msg_id` idempotency) và 5 index.
     - `openOrCreateConversation` sinh UUID ở server (`crypto.randomUUID()`), chống tự chat gian hàng của mình, giới hạn tối đa **10 phòng mới / 60 phút / người gửi** (`HTTP 429` + `Retry-After: 3600`).
     - `sendChatMessage` lấy danh tính từ D1 xác thực, build thẻ `PRODUCT_CARD`/`ORDER_CARD` trực tiếp từ `seller_products`/`seller_orders`, chống spam **20 tin / 60 giây** (`429`), chèn đơn đọc `meta.last_row_id` và cập nhật `last_message_id` đơn điệu + cắt preview 120 ký tự, map chính xác 6 trường hợp `*_unread_count`.
     - Bổ sung `ensureMessagingSchemaReady(db)` (fast-path `SELECT 1` + single-flight `ensureSchemaUpgrades`), `blockConversation` / `reportConversation`, chế độ Admin `DISPUTE_AUDIT` chỉ đọc khi có `seller_disputes` / `seller_orders` `REPORTED`/`DISPUTED` / báo cáo `REPORTED`, và loại trừ `/api/messages/*`, `/api/seller/messages/*`, `/api/admin/messages/*` khỏi `shouldBumpCatalogEpoch`.
  2. *Edge Router, SSR & Rule 8 (`functions/api/messages/_router.ts`, `[[path]].ts`, `functions/_worker.ts`, `functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx`)*:
     - Toàn bộ API chat trả `Cache-Control: no-store, no-cache, must-revalidate, max-age=0`; tuyến Seller gọi `verifyStoreApiAccess(..., { requiredRole: 'ANY' })` và kiểm tra `storeAuth.role` (`OWNER` cả 2 kênh, `VIEW_ORDERS` chỉ `BUYER_SELLER`, `MANAGE_STOCK` bị `403`).
     - Bổ sung `/messages` & `/en/messages` vào `isDynamicShellPath` + `renderSeoHtml`; đăng ký scope `MESSAGES_MANAGE` vào `ALL_API_SCOPES` & `hasScope`.
  3. *Giao Diện Web Động & Cổng Seller/Admin (`useAdaptiveMessaging.ts`, `ChatThreadPane.tsx`, `MessagesCenterView.tsx`, `QuickChatWidget.tsx`, `UniversalMallView.tsx`, `App.tsx`, `PublicStoreView.tsx`, `ProductDetailModal.tsx`, `MallSupportModal.tsx`, `MyReceivedCodesModal.tsx`, `SellerMessagesTab.tsx`, `SellerPortalApp.tsx`, `SellerPortalSidebar.tsx`, `SellerCenterView.tsx`, `sellerPortalTheme.ts`, `MessagesModule.tsx`, `AdminSidebar.tsx`, `AdminApp.tsx`, `crossTabSync.ts`)*:
     - Trang web động `/messages` & `/en/messages` + `QuickChatWidget` lazy-loaded dùng chung **1 nguồn poll `unread-summary` (`12s`)** tại `App.tsx` + `BroadcastChannel` `'CHAT_UPDATED'` (0 poll cho khách vãng lai, 0 poll khi ẩn tab), gắn nút **"Chat Ngay" / "Chat với Shop" / "Chat CSKH Sàn"** trên Gian hàng, Sản phẩm, Hỗ trợ và Đơn mua.
     - Lazy-load `SellerMessagesTab` (`/seller#/messages`) và `MessagesModule` (`#/messages` chuẩn Rule 9); nâng `ALL_SELLER_TABS` lên `12` tab (`test_seller_portal_standalone.ts`).
  4. *Song Ngữ VI/EN & Kiểm Thử Tự Động (`vi.json`, `en.json`, `check-hardcoded-i18n.cjs`, `test_messaging_platform.ts`, `e2e_wrangler_messages.mjs`, `package.json`)*:
     - Đồng bộ `vi.json` / `en.json` lên **`3.176 / 3.176`** khóa lá, đưa 5 file UI mới vào `IN_SCOPE_UI_FILES` (`41/41 PASSED`, `0` chuỗi cứng), thêm `test:messaging` & `test:e2e-wrangler-messages` nối vào `npm test`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm run build` (`docs/build_success.log`, `21.109` B, `Injected Build ID: 1f628a9`) & `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **9 PASS, 0 WARNINGS, 0 FAILURES** (`AdminApp 570.31 KB`, `dist/_worker.js 7.12 MB`, `dist/ 69.50 MB`).
  - `npm test` (`docs/test_full_check.log`, `11.670` B, **toàn bộ 11 suite PASS, `exit 0`**): gồm `test:messaging` (**`15/15 PASS`**) & `test:e2e-wrangler-messages` (**`12/12 PASS`** trên `docs/e2e_wrangler_messages.log`, `894` B, `18` dòng `PASS |`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.344` B): **`41/41 PASSED`**; `tsc` (`docs/tsc_full_check.log`, `254.233` B): `homepage_exit=0` (`HOMEPAGE_TSC_OK`), `full_tsc_exit=2` tổng **`1.652` lỗi** (**`0` lỗi mới** so với baseline `1f628a9`, `TS6133 = 455`).
  - `docs/rule10_scan.log` (`89` B): `TOTAL_VIOLATIONS=0`.

### 502. Sửa Nốt Đợt 5 Nhóm — Vòng 4 (`0b1dd88`, Docs-Only): Đưa Báo Cáo Tổng Kết Đã Đính Chính & Báo Cáo Vòng 3 Vào `docs/`, Đổi Tên Ảnh Brand Đúng Kích Thước `1024×576` (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện trọn vẹn 2 nhóm thuần tài liệu từ kiểm chứng Vòng 3 trên `0b1dd88` theo kế hoạch đã duyệt (`ke_hoach_sua_not_5_nhom_vong4_0b1dd88_29_11.md`), không chỉnh sửa mã nguồn hay test logic, xoay vòng `#482` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ đúng 20 mục hiện hành (`#483–#502`).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Đưa 2 báo cáo vào `docs/` (`docs/bao_cao_sua_5_nhom_toan_dien_28_11.md`, `docs/bao_cao_sua_not_5_nhom_vong3_29_11.md`)*:
     - Đưa bản báo cáo tổng kết đã đính chính đầy đủ 2 điểm ETag/Edge Cache (`functions/api/brand.ts:34` dùng `W/"brand-${buildTag}-${epoch}"` không dùng `caches.default`, `functions/api/sync-lite.ts:88-90` dùng `W/"sync-lite-${buildTag}-${currentEpoch}"` kèm khóa `?_epoch=<epoch>&_b=<buildTag>`) và phạm vi dọn local URI (chỉ 3 tệp trong repo `CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`; 6 báo cáo artifact ngoài repo) vào `docs/bao_cao_sua_5_nhom_toan_dien_28_11.md` (`13.034` B pure LF).
     - Commit báo cáo chi tiết Vòng 3 nguyên vẹn vào `docs/bao_cao_sua_not_5_nhom_vong3_29_11.md` (`9.858` B pure LF).
  2. *Nhóm 2 — Đổi tên ảnh Brand đúng kích thước thật `1024×576` (`docs/browser_evidence/bf678b3-admin-brand-identity-1024x576.png`, `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`)*:
     - Dùng `git mv` đổi tên tệp ảnh (`237.908` B, kích thước PNG thật `1024×576`) từ `bf678b3-admin-brand-identity-1366x768.png` sang `bf678b3-admin-brand-identity-1024x576.png`, đồng thời sửa tham chiếu tại dòng `94` của `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md` (`0` chuỗi `1366x768` còn sót cho ảnh này).
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `9.343` B): **`354/354 PASS`**; `npm run check:i18n` (`docs/i18n_full_check.log`, `2.136` B): **`36/36 PASSED`**; `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): **Pre `5/5` + Post `4/4 PASS`**.

### 501. Sửa Nốt Đợt 5 Nhóm — Vòng 3 (`0f83887`): Chặn Bookmark Gọi `/api/games` Ở `/seller`, Song Ngữ Hóa `FloatingAnnouncement.tsx`, Đính Chính 4 Điểm + Bằng Chứng E2E SePay `429` & Đưa Báo Cáo Brand Vào Repo (29/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Xử lý triệt để 5 nhóm từ kiểm chứng độc lập trên commit `0f83887` theo kế hoạch Vòng 3 đã được duyệt (`ke_hoach_sua_not_5_nhom_vong3_0f83887_29_11.md`), xoay vòng `#481` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để duy trì đúng 20 mục hiện hành (`#482–#501`).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Guard effect bookmark & rà soát `App.tsx` (`src/App.tsx`, `scripts/tests/test_seller_portal_standalone.ts`)*:
     - Bổ sung `isSellerPortalPathname(window.location.pathname.toLowerCase())` ngay đầu `useEffect` `[bookmarks]` (`src/App.tsx:975-983`) để trên route `/seller` luôn `setBookmarkedGamesList([])` và không gọi `dataService.getBookmarkedGames(bookmarks)` → `/api/games?slugs=...` dù trình duyệt đã lưu bookmark. Khóa hồi quy tại `test_seller_portal_standalone.ts` (`40/40 PASS`).
  2. *Nhóm 2 — Đính chính 4 điểm & Bằng chứng E2E SePay `429` (`scripts/tests/e2e_wrangler_sepay_429.mjs`, `package.json`, `docs/e2e_wrangler_sepay_429.log`, `CHANGELOG.md`, báo cáo)*:
     - Thêm script chạy 1 lệnh `npm run test:e2e-wrangler-sepay` dựng `wrangler pages dev` + SQLite D1 cô lập kiểm chứng `401×10 -> 429 (Retry-After: 3600, RATE_LIMITED) -> rotate-key 200 -> 401/200` trên `dist/_worker.js`, lưu log thô tại `docs/e2e_wrangler_sepay_429.log` (`1.366` B).
     - Đính chính lại `#500` kiểu chính xác `StoreAuthResult.member?: { id: string; username?: string; email?: string; role?: string; }` (`store_api_service.ts:53-58` & `:547-552`) và dung lượng thuần LF của `docs/tsc_full_check.log` (`252.439` B).
  3. *Nhóm 3 — Ghi chú giới hạn thu hồi JWT (docs-only)*:
     - Bổ sung đúng 1 dòng ghi chú chuẩn xác dưới Nhóm 5 trong mục `#500` về giới hạn token stateless 30 ngày trừ tài khoản `BANNED`.
  4. *Nhóm 4 — Song ngữ hóa nhãn UI trong `src/components/FloatingAnnouncement.tsx` (`vi.json`, `en.json`, `scripts/check-hardcoded-i18n.cjs`)*:
     - Thêm 13 khóa đối xứng nhóm `floatingAnnouncement.*` trong `vi.json` & `en.json`, chuyển toàn bộ nhãn UI cố định & fallback (modal giữa, top/bottom bar, thẻ góc nổi, spotlight) sang `t(...)` và đăng ký `FloatingAnnouncement.tsx` vào `IN_SCOPE_UI_FILES` (`36/36 PASSED`, `0` chuỗi cứng ở cả mặc định lẫn `--all`); giữ nguyên 100% nội dung động đọc từ D1 `wcg_admin_content_v4`.
  5. *Nhóm 5 — Ảnh §3.4 & Báo cáo Brand trong Repo (`docs/browser_evidence/bf678b3-admin-brand-identity-1366x768.png`, `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md`)*:
     - Lưu ảnh `bf678b3-admin-brand-identity-1366x768.png` (`237.908` B) vào `docs/browser_evidence/` và commit báo cáo brand đã bỏ hoàn toàn đường dẫn `C:/` / local URI vào `docs/bao_cao_doi_ten_san_dong_bo_nhan_hieu_28_11.md` (`18.846` B, giữ nguyên toàn bộ số liệu và câu Nhóm 3b).
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `9.343` B): **`354/354 PASS`** trên toàn bộ 9 bộ (`test:seller-portal`: `40/40 PASS`).
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.136` B): **`36/36 PASSED`** (`0` vi phạm); `--all` (`docs/check_hardcoded_i18n_all.log`, `488.899` B): `0` dòng lỗi trong `FloatingAnnouncement.tsx`.
  - `npm run test:e2e-wrangler` (`docs/e2e_wrangler_10_images.log`, `1.451` B): **`26/26 PASS`**; `npm run test:e2e-wrangler-sepay` (`docs/e2e_wrangler_sepay_429.log`, `1.366` B): **`22/22 PASS`**.
  - `tsc` (`docs/tsc_full_check.log`, `252.439` B pure LF): `homepage_exit=0` (`HOMEPAGE_TSC_OK`), `full_tsc_exit=2` (`1.652` tổng lỗi, `TS6133 = 455`).
  - `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): Pre `5/5` + Post `4/4 PASS`; `docs/rule10_scan.log` (`130` B): `TOTAL_VIOLATIONS=0`.

## [2026-11-28]

### 500. Khắc Phục Toàn Diện 5 Nhóm: Đính Chính Tài Liệu `0fe1469`, Rate Limit `429` SePay 1 Giờ, Dọn 3 Chuỗi Kế Thừa & Lỗi `tsc`, Bổ Sung 5 Tuyến PA1 Epoch, Tối Ưu Tải Lạnh `/seller#/affiliate` & Modal Xóa Webhook Song Ngữ (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Thực hiện trọn vẹn 5 nhóm theo kế hoạch đã duyệt (`ke_hoach_sua_5_nhom_toan_dien_28_11.md` kèm Đ1–Đ4), xoay vòng `#480` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để duy trì đúng 20 mục hiện hành (`#481–#500`). Không đụng 8 tệp logo/favicon tĩnh và không sửa `functions/api/seller/webhooks/*`.
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Đính chính báo cáo & bằng chứng (`CHANGELOG.md`, `PROJECT_MEMORY.md`, `docs/bao_cao_tong_hop_sua_loi_nho_9837e04_28_11.md`, `docs/browser_evidence/0fe1469-admin-sidebar-1366x768.png`)*:
     - Đính chính mục `#499` (`27/27` → `26/26 PASS`), SHA đầy đủ `0fe1469301e465521847475d438e77c8e7e6f147`, `Injected Build ID: 055cc0a` trong log build `0fe1469`, lưu ảnh sidebar Admin `1366×768` trong repo (`165.920` bytes), đính chính mục `#491` & `PROJECT_MEMORY.md:23` (`69` → `91` bảng tại `8130471`; `94` hiện tại gồm `sqlite_sequence` / `93` bảng thực), và áp dụng Option B cho báo cáo `9837e04` (`L50-57`/`L59-65` và `L416`).
  2. *Nhóm 2 — Option A Rate Limit SePay Webhook (`functions/services/d1_service.ts`, `functions/services/seller_sepay_service.ts`, `functions/api/webhooks/sepay/seller/[sellerId].ts`, `functions/api/seller/sepay/rotate-key.ts`, `scripts/tests/test_seller_direct_sepay.ts`)*:
     - Thêm Migration `0057_seller_sepay_webhook_window_v1` (`unauth_fail_window_started_at TEXT`), giới hạn cửa sổ trượt 1 giờ (`SEPAY_WEBHOOK_FAIL_LIMIT_1H = 10`, `3.600s`) trả `HTTP 429` kèm header `Retry-After` khi vượt ngưỡng sai auth, tự reset về `0` khi hết cửa sổ, xác thực thành công hoặc xoay khóa SePay (`rotate-key.ts`); nâng `test:seller-sepay` từ `28` lên **`30/30 PASS`**.
  3. *Nhóm 3 — Dọn D1 `wcg_admin_content_v4` & Sửa 3 Lỗi `tsc` (`functions/services/d1_service.ts`, `src/utils/imageCompressor.ts`, `functions/services/store_api_service.ts`, `functions/api/seller/subaccounts/index.ts`, `docs/tsc_full_check.log`)*:
     - Migration `0058_clean_legacy_content_and_auth_indexes_v1`: chuyển 3 chuỗi `CodeGame.Shop`/`Web Code Game` sang `Pine Universal Mall` theo Option 3a-A (bảo toàn `t.me/webcodegame_vn` và `hotro@webcodegame.vn`) và tạo index `idx_members_session_token`.
     - Thêm `originalSizeFormatted`/`compressedSizeFormatted` vào `CompressionResult` (`ImageUploadInput.tsx:152` hết `TS2339`); thêm `member?: { id: string; username?: string; email?: string; role?: string }` vào `StoreAuthResult` (`store_api_service.ts:53-58` & `:547-552`, `subaccounts/index.ts:106,158,159` hết `TS2551`); khôi phục block tóm tắt cuối `docs/tsc_full_check.log`.
  4. *Nhóm 4 — PA1 Catalog Epoch (`functions/services/cache_service.ts`, `scripts/tests/test_catalog_epoch_sync.ts`)*:
     - Bổ sung 5 tuyến ghi còn thiếu vào `shouldBumpCatalogEpoch`: `POST /api/seller`, `POST /api/seller/orders/:id/resolve-report`, `POST /api/admin/orders/:id/refund`, `DELETE /api/seller/codes/:id`, `DELETE /api/seller/affiliate/partners/:id`; nâng `test:sync-epoch` từ `85` lên **`93/93 PASS`**.
  5. *Nhóm 5 — Tăng Tốc `/seller#/affiliate` & Modal Xóa Webhook Song Ngữ (`d1_service.ts`, `auth_service.ts`, `store_api_service.ts`, `seller/index.ts`, `affiliate/requests.ts`, `App.tsx`, `dataService.ts`, `SellerPortalApp.tsx`, `SellerAffiliateManager.tsx`, `vi.json`, `en.json`)*:
     - Tối ưu D1 RTT không đụng `functions/api/seller/webhooks/*`: `ensureMarketplaceSchema` single-flight + 1-RTT `db.batch` + đánh dấu hoàn tất sau `ensureSchemaUpgrades`; `authenticateCaller` ưu tiên kiểm tra chữ ký HMAC-SHA256 trước; `verifyStoreApiAccess` gộp 3 `SELECT` qua `db.batch` (kèm chốt kiểm tra `Array.isArray(memEntry?.results)` tương thích mock SQLite); `GET /api/seller` và `requests.ts` song song hóa bằng `db.batch`/`Promise.all`.
     - `App.tsx` và `dataService.ts` (`syncWithCloudflareKV`) bỏ qua tải `/api/sync-lite` (`~260 KB`) và `queryGames` trên route `/seller` (trừ khi `forceFresh`); `SellerPortalApp.tsx` & `SellerAffiliateManager.tsx` dùng `prefetchSellerAffiliateData` chạy song song 4 endpoint Affiliate với `GET /api/seller`.
     - Thay `window.confirm` ở `handleDeleteWebhook` bằng modal xác nhận trong ứng dụng (`role="dialog"`, khóa nút khi đang xóa, hỗ trợ `Escape`), bổ sung đối xứng `sellerAffiliate.whDeleteModalTitle` ở `vi.json` & `en.json`.
     - Không có endpoint logout phía server; sau khi đăng xuất hoặc đổi mật khẩu, JWT đã ký hợp lệ vẫn xác thực được tối đa 30 ngày (chỉ tài khoản `BANNED` mới bị chặn ngay). Revoke thật đưa vào Backlog.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`, `9.343` B): **`353/353 PASS`** trên toàn bộ 9 bộ (`12` icons + `10` products + `118` suppliers + `93` sync-epoch + `21` intershop + `30` seller-sepay + `39` seller-portal + `12` brand + `18` seller-10img).
  - `npm run test:e2e-wrangler` (`docs/e2e_wrangler_10_images.log`, `1.451` B): **`26/26 PASS`** trên Worker + SQLite D1 cô lập.
  - `npm run check:i18n` (`docs/i18n_full_check.log`, `2.095` B): **`35/35 PASSED`** (`0` chuỗi cứng); `docs/rule10_scan.log` (`130` B): `TOTAL_VIOLATIONS=0`.
  - `tsc` (`docs/tsc_full_check.log`, `252.439` B pure LF): `tsconfig.homepage.json` `homepage_exit=0` (`HOMEPAGE_TSC_OK`); `tsconfig.json` `full_tsc_exit=2` tổng **`1.652` lỗi** (giảm `11` lỗi so với `1.663` ở `0fe1469`, `TS6133 = 455`).
  - `npm run check:lean` (`docs/lean_guard_check_success.log`, `2.059` B): Pre `5/5` + Post `4/4 PASS` (`AdminApp 569.88 KB`, `_worker.js 7.05 MB`, `dist/ 69.36 MB`).

### 499. Vá Lỗi Thật S1 (`total_products = 0` Ở `GET /api/stores/:slug`), Chuẩn Hóa Bằng Chứng E2E Wrangler, Gộp Log `tsc`, Đính Chính Báo Cáo & 2 Điểm UI Nhóm 4 — Commit `0fe1469` (`0fe1469301e465521847475d438e77c8e7e6f147`) (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Khắc phục triệt để toàn bộ 4 nhóm + 5 đính chính (C1–C5) từ kiểm chứng độc lập chuỗi `8f237d8` → `e147eaa` → `d68c338` → `055cc0a` → `0fe1469` (xoay vòng `#478`–`#479` sang `docs/archive/CHANGELOG_ARCHIVE_2026.md` để giữ đúng 20 mục `#480–#499`). Không phát sinh chuỗi UI mới; giữ nguyên cấu trúc song ngữ 35 tệp (`vi.json` == `en.json`, `3.091 / 3.091` khóa).
- **Giải pháp áp dụng (Solution)**:
  1. *Nhóm 1 — Lỗi thật S1 (`functions/api/stores/[slug]/index.ts`, `scripts/tests/test_multi_industry_seller_10_images.ts`)*:
     - Sửa truy vấn `totalProdCount` tại `functions/api/stores/[slug]/index.ts:68-72` thêm alias `FROM seller_products sp` (`sp.seller_id`, `sp.status`, `sp.deleted_at`) khớp `COALESCE(sp.is_paused, 0) = 0` (trước đó lỗi `no such column: sp.is_paused` bị `.catch()` nuốt về `0`).
     - Khóa hồi quy trong `test_multi_industry_seller_10_images.ts` bằng cách gọi trực tiếp handler `onRequestGet` với 2 sản phẩm đang bán + 1 sản phẩm tạm dừng → khẳng định `total_products === 2`.
  2. *Nhóm 4 — 2 điểm sửa UI & C2/C4 (`src/admin/components/AdminSidebar.tsx`, `src/components/seller/sellerPortalTheme.ts`, `scripts/tests/test_seller_portal_standalone.ts`)*:
     - `AdminSidebar.tsx`: mặc định thu gọn các nhóm chưa lưu trong `localStorage` nếu không chứa tab đang active (`typeof storedCollapsed === 'boolean' ? storedCollapsed : true`), đồng thời truyền `hasActiveItem` vào `toggleGroupCollapse(idx, hasActiveItem)`. *Lưu ý trung thực (C4):* nhóm chứa tab đang xem luôn mở; bấm tiêu đề nhóm đang active chỉ lưu trạng thái mong muốn cho lần chuyển tab khác.
     - `sellerPortalTheme.ts`: export `ALL_SELLER_TABS` (C2) và bổ sung `vouchers: '#/vouchers'` vào `TAB_TO_HASH`, sửa triệt để lỗi tải lại mất tab Voucher Shop lẫn lỗi `TS2741` tại dòng `165`; khóa hồi quy toàn bộ 11 tab trong `test_seller_portal_standalone.ts`.
  3. *Nhóm 2 & 3 — Bằng chứng E2E Wrangler, hợp nhất `docs/tsc_full_check.log` & làm sạch liên kết cục bộ (`scripts/tests/e2e_wrangler_10_images.mjs`, `package.json`, `docs/tsc_full_check.log`, `docs/e2e_wrangler_10_images.log`, xóa `docs/tsc_homepage_check.log`)*:
     - Thêm `npm run test:e2e-wrangler` dựng `wrangler pages dev --port 8789 --local` trên SQLite D1 cô lập (duyệt shop trực tiếp qua `wrangler d1 execute --local` theo C5), chạy HTTP E2E thật qua Worker 10 ảnh WebP + chặn ảnh 11 (`MAX_10_IMAGES_EXCEEDED`) + `SHOP30K` (`180 - 30 = 150 Core`) + `GET /api/stores/:slug` (`total_products: 1`), lưu log tại `docs/e2e_wrangler_10_images.log`.
     - Xóa tệp 0 byte `docs/tsc_homepage_check.log` và ghi gộp `tsconfig.homepage.json --noEmit --listFiles` + `tsconfig.json --noEmit` vào một tệp duy nhất `docs/tsc_full_check.log` theo `AGENTS.md` §14.
     - Gỡ toàn bộ đường dẫn `local file URI` khỏi `CHANGELOG.md`, chuẩn hóa `industry_id` & `SHOP30K` và bổ sung chuỗi commit `8f237d8`, `e147eaa`, `d68c338`, `055cc0a`, `0fe1469`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`): **`343/343 PASS`** trên 9 bộ (gồm `test_multi_industry_seller_10_images`: **`18/18 PASS`**).
  - `npm run test:e2e-wrangler` (`docs/e2e_wrangler_10_images.log`): **`26/26 PASS`** (26 dòng `^PASS |`) trên Wrangler local Worker + SQLite D1.
  - `npm run check:i18n` (`docs/i18n_full_check.log`): **`35/35 PASSED`** (`0` chuỗi cứng); `tsc` (`docs/tsc_full_check.log`): `tsconfig.homepage.json` `exit=0` (`183` dòng), `tsconfig.json` `exit=2` tổng **`1.663` lỗi** (giảm `-1` nhờ vá `TS2741`, `TS6133=455`).
  - `npm run build` (`docs/build_success.log`: `Injected Build ID: 055cc0a` theo hash cha; live `X-Build-Id: 0fe1469`) & `npm run check:lean` (`docs/lean_guard_check_success.log`): Pre `5/5` + Post `4/4 PASS`.

### 498. Tạm Tắt Cloudflare Turnstile Qua Cờ Môi Trường Để Phục Vụ Bot Kiểm Thử Toàn Diện — Commit `055cc0a` (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Theo yêu cầu trực tiếp từ chủ sở hữu (kèm ảnh chụp modal Đăng Ký bị chặn Turnstile): tạm thời tắt Cloudflare Turnstile để bot có thể tự động kiểm thử luồng đăng ký / đăng nhập, và dễ dàng bật lại khi chủ sở hữu yêu cầu.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - `isTurnstileCheckEnabled()` trong `functions/services/turnstile_service.ts` luôn trả `true` trên production mà không đọc biến `TURNSTILE_ENABLED`/`REGISTER_TURNSTILE_ENABLED`; `functions/api/auth/register.ts` gọi `verifyTurnstileRequest()` vô điều kiện; đồng thời `AuthModal.tsx` khởi tạo `isRegisterTurnstileEnabled = Boolean(turnstileSiteKey)` và nhánh `.catch()` bật lại Turnstile khi có lỗi tải config.
- **Giải pháp áp dụng (Solution)**:
  1. `functions/services/turnstile_service.ts` & `functions/api/auth/turnstile-config.ts`: Cho phép `isTurnstileCheckEnabled(env)` kiểm tra cờ `REGISTER_TURNSTILE_ENABLED ?? TURNSTILE_ENABLED` (`'true' | '1' | 'on'`, mặc định `false` khi chưa bật) đồng nhất với `ADMIN_TURNSTILE_ENABLED` và `GUEST_TURNSTILE_ENABLED`; trả thêm `registerEnabled` trong `/api/auth/turnstile-config`.
  2. `functions/api/auth/register.ts`: Chỉ gọi `verifyTurnstileRequest` khi `isTurnstileCheckEnabled(env)` trả `true`.
  3. `src/components/AuthModal.tsx`, `src/admin/components/AdminLoginGuard.tsx`, `src/components/TurnstileWidget.tsx`: Khởi tạo `isRegisterTurnstileEnabled = false`, đọc từ `/api/auth/turnstile-config` và giữ nguyên trạng thái tắt (`false`) ở nhánh fallback `.catch()`. Khi cần bật lại chỉ cần thiết lập `TURNSTILE_ENABLED=true`, `GUEST_TURNSTILE_ENABLED=true`, `ADMIN_TURNSTILE_ENABLED=true` trên Cloudflare Pages.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`): **`342/342 PASS`**, `npm run check:i18n` (`docs/i18n_full_check.log`): **`35/35 PASSED`**, `npm run build` & `check:lean`: Pre `5/5` + Post `4/4 PASS`, `tsc -p tsconfig.homepage.json --noEmit` exit `0`.

### 497. Tinh Gọn Giao Diện Toàn Sàn, Chuyển Đổi Seller Center Đa Ngành (Không Ràng Buộc Game), Kho Ảnh Sản Phẩm Tối Đa 10 Ảnh CDN WebP, Voucher Riêng Shop & Bộ Sưu Tập Danh Mục — Chuỗi commit `8f237d8` → `e147eaa` → `d68c338` (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai trọn vẹn 5 mảnh theo kế hoạch đã duyệt (`ke_hoach_tinh_gon_toan_san_va_seller_center_da_nganh_10_anh_28_11.md`): (1) loại bỏ toàn bộ nút/modal/thanh trôi lặp trên sàn khách & Admin; (2) cho phép Seller đăng bán đa ngành hoàn toàn không phụ thuộc `game_slug`, hỗ trợ tối đa **10 ảnh WebP/sản phẩm** trên D1 + Edge CDN Cache; (3) hỗ trợ Biến thể (size/màu/gói), Bảng thông số tùy chỉnh, 3 phương thức giao hàng (Vật lý/Dịch vụ/Kho mã tự động), tạm dừng bán, ghim nổi bật, nhân bản sản phẩm, danh mục riêng của Shop và **Voucher riêng từng Shop**; (4) nâng cấp Gallery 10 ảnh tương tác `<dialog>` + bộ lọc Voucher trên `PublicStoreView.tsx`.
- **Giải pháp áp dụng (Solution)**:
  1. *Mảnh 1 — Tinh gọn giao diện toàn sàn (`UniversalMallView.tsx`, `App.tsx`, `SellerStorefrontStudio.tsx`, `AdminSidebar.tsx`)*:
     - Gỡ liên kết `Kênh Người Bán` lặp trên sub-nav & `Mở Gian Hàng` dư ở topbar (chỉ giữ 1 nút tại topbar trái), dời nút chuyển Sáng/Tối nổi góc phải dưới thành nút gọn trên topbar phải, gỡ nút quay lại lặp ở breadcrumb, bỏ trùng lắp 3 modal (`UserProfileModal`, `SubmitCodeModal`, `BookmarkDrawer`) giữa `App.tsx` & `UniversalMallView.tsx`, bỏ alert xanh lặp trong Studio, và gom nhóm đóng/mở cho `AdminSidebar.tsx`.
  2. *Mảnh 2 & 5 — D1 Migration `0055` + `0056`, CDN 10 Ảnh WebP, API Voucher/Vận Đơn & Vá Lỗi Phát Hiện Khi E2E (`d1_service.ts`, `seller/media/upload.ts`, `product-media/[file].ts`, `seller/vouchers/*`, `stores/[slug]/*`, `seller/products/*`, `seller-orders/index.ts`, `seller/orders/*`, `vouchers/index.ts`, `store_api_service.ts`, `cache_service.ts`, `_worker.ts`)*:
     - Tạo bảng `seller_media_assets` kèm `POST /api/seller/media/upload` (kiểm tra magic bytes `image/webp`/`png`/`jpeg`/`gif` dùng `.mime`, khử trùng SHA-256) và `GET /api/product-media/[file]` (`Cache-Control: immutable`). Khóa trần cứng `<= 10` ảnh/sản phẩm (`MAX_10_IMAGES_EXCEEDED` từ ảnh thứ 11).
     - Mở rộng `seller_products` (`industry_id`, `shop_category`, `sku`, `specs_json`, `variants_json`, `images_json`, `is_paused`, `is_featured`, `fulfillment_mode`), bảng `seller_vouchers`, mở scope `PRODUCTS`/`PRODUCTS_ONLY` cho `/media` & `/vouchers`, hỗ trợ `SHIPPING` & `DELIVER_MANUAL` kèm `shipping_address`, `voucher_code`, `discount_core`, `selected_variant`, `buyer_note`, và tự động bump `CatalogEpoch` cho `/api/seller/vouchers` & `/api/seller/media`.
     - Thêm Migration `0056_vouchers_and_icons_guard_v1` & gọi `ensureSchemaUpgrades` ngay trong `functions/api/vouchers/index.ts` để dứt điểm `500 no such table: vouchers` trên D1 mới.
  3. *Mảnh 3 & 4 — Seller Center Đa Ngành, 10 Ảnh, Voucher Shop & Storefront `<dialog>` (`sellerIndustries.ts`, `SellerProductGalleryUploader.tsx`, `SellerProductEditorModal.tsx`, `SellerVouchersManager.tsx`, `SellerCenterView.tsx`, `SellerPortalApp.tsx`, `SellerPortalSidebar.tsx`, `sellerPortalTheme.ts`, `PublicStoreView.tsx`, `ProductDetailModal.tsx`, `productPackageUtils.ts`, `App.tsx`)*:
     - Xây dựng Trình tải lên 10 ảnh (khéo léo cắt/chặn ở mốc 10, sắp thứ tự, đặt ảnh bìa), Form `<dialog>` 4 phần không ràng buộc game, phân hệ `SellerVouchersManager.tsx` (`#/vouchers` tạo danh mục & voucher shop), bảng Sản Phẩm có bộ lọc/ghim nổi bật/tạm dừng/nhân bản (`isEditMode = Boolean(editingProduct?.id)`), và modal xử lý vận đơn/giao thủ công.
     - Nâng cấp `PublicStoreView.tsx` với Dải Voucher Shop (Lưu 1 chạm), chip Danh Mục Shop (bỏ `"Tất cả tựa game"`), huy hiệu Nổi bật & số ảnh, cùng `<dialog>` Chi tiết 10 ảnh tương tác (LightBox + Thumbnails + Thông số + Toán trừ Voucher & Biến thể theo thời gian thực).
     - Gia cố phục hồi token đa nguồn (`pine_auth_token` ở `localStorage`/`sessionStorage`/cookie/`currentUser.session_token`) kèm lắng nghe `pine_auth_state_changed` ở `SellerPortalApp.tsx` & `App.tsx`.
  4. *Mảnh 5 — Song ngữ 100% VI/EN, Rule 8 & Khóa Hồi Quy (`vi.json`, `en.json`, `ApiKeysModule.tsx`, `mission_service.ts`, `check-hardcoded-i18n.cjs`, `test_multi_industry_seller_10_images.ts`, `test_intershop_affiliate.ts`, `test_seller_portal_standalone.ts`)*:
     - Đồng bộ đối xứng `vi.json` / `en.json` lên **`3.091 / 3.091`** khóa lá (`0` lệch), đăng ký scope `SELLER_MEDIA_MANAGE` & `SELLER_VOUCHERS_MANAGE` (Rule 8), bổ sung 17 bài test trong `test_multi_industry_seller_10_images.ts` vào `npm test`.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`): **`342/342 PASS`** trên `9` bộ test (gồm `test_multi_industry_seller_10_images`: **`17/17 PASS`**, `test_seller_portal_standalone`: **`39/39 PASS`**, `test_intershop_affiliate`: **`21/21 PASS`**).
  - `npm run check:i18n` (`docs/i18n_full_check.log`): **`35/35 PASSED`** (`0` chuỗi tiếng Việt ghi cứng).
  - `tsc`: `docs/tsc_full_check.log` (`homepage exit=0`, `tsconfig.json` tổng **`1.664` lỗi**, `TS6133=455` trước khi vá `TS2741` ở `#499`), Rule 10 (`docs/rule10_scan.log`): `TOTAL_VIOLATIONS=0`.
  - `npm run build` (`docs/build_success.log`) & `npm run check:lean`: Lean Guard Pre `5/5` + Post `4/4 PASS` (`AdminApp 569.82 KB < 600 KB`, `SellerPortalApp 295.36 kB / 57.53 kB gzip`, `UniversalMallView 442.90 kB / 103.62 kB gzip`, `dist/_worker.js 7.04 MB`, `dist/ 69.34 MB <= 85.00 MB`).
  - Kiểm thử trình duyệt E2E cục bộ (`1366×768` trên Cloudflare Edge Worker + SQLite D1 `http://127.0.0.1:8789`) đạt **5/5 bước**: `overflowPx=0px` toàn sàn & Shop VI/EN, tải lên đủ **`10 / 10`** ảnh WebP, chặn cứng ảnh thứ 11, `brokenImagesCount=0`, lưu voucher `SHOP30K` tính đúng **`180 - 30 = 150 Core`**, `0` lỗi HTTP `>= 400`.

### 496. Gỡ Bỏ Thanh Thông Báo Nền Vàng Đỉnh Trang (`Bản Sàn Toàn Diện`) Trên Giao Diện Khách `UniversalMallView` (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Theo yêu cầu trực tiếp từ chủ sở hữu kèm ảnh chụp thực tế: xóa khung thanh thông báo nền vàng trên cùng (`BẢN SÀN TOÀN DIỆN | Pine Universal Mall — Sàn Thương Mại Điện Tử Đa Ngành Chính Hãng (Giao mã 0s & Bảo chứng 168h) | Trang Chủ Pine Universal Mall`) để thanh đầu trang màu cam của sàn ghim gọn ngay mép trên màn hình.
- **Giải pháp áp dụng (Solution)**:
  - Xóa khối render `bg-amber-400` (`top_announcement` top ribbon) trong `src/components/mall/UniversalMallView.tsx` (`-57` dòng). Giữ nguyên nhánh render thanh điều hướng chính bên dưới (`Trang Chủ Sàn`, `Cửa Hàng Đa Ngành`, `Kênh Người Bán`, `Tài Khoản & Ví`, `Nhiệm Vụ`, `Telegram`, `Mục Lục A-Z`, `+ Gửi Mã Mới`) cùng cấu hình `top_announcement` trong `homepageSections.ts`.
- **Kiểm thử & Đo lường thực tế**:
  - Post-grep `mall.topNav.(marketplace|editionDesc|mainSiteUnaffected|mallHomepage)` trong `src/`: **`0` vị trí còn sót**.
  - `npm test` (`docs/test_full_check.log`): **`325/325 PASS`**, `npm run check:i18n` (`docs/i18n_full_check.log`): **`32/32 PASSED`**, `tsc` (`docs/tsc_full_check.log`): `homepage_exit=0` & tổng `1.675` lỗi (`0` lỗi mới), Rule 10 (`docs/rule10_scan.log`): `TOTAL_VIOLATIONS=0`, `npm run build` (`docs/build_success.log`): Lean Guard Pre `5/5` + Post `4/4 PASS`.

### 495. Vá Triệt Để Lỗi Đơ Trình Duyệt Kênh Người Bán (`/seller`), Sửa Lỗi `{COUNT}`/Ảnh 404/SW v11/SSR `/gian-hang/*`, Xây Dựng Storefront Studio (`0054`) & Nâng Cấp Giao Diện Gian Hàng Chuẩn Shopee Mall (`PublicStoreView`) (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai trọn vẹn 4 lát cắt theo kế hoạch đã duyệt (`ke_hoach_sua_treo_seller_va_nang_cap_gian_hang_28_11.md`): khắc phục dứt điểm lỗi bấm vào `/seller` không tải được dữ liệu & gây đơ trình duyệt, xử lý toàn bộ lỗi trên trang `/gian-hang/:slug` (`{COUNT}`, thương hiệu cũ `CodeGame.Shop`, icon 404), bổ sung Studio trang trí gian hàng trong `/seller#/settings` và nâng cấp toàn diện giao diện `PublicStoreView.tsx` chuẩn flagship Shopee Mall song ngữ 100% VI/EN.
- **Nguyên nhân gốc rễ (Root Cause)**:
  - **Vòng lặp Mount–Unmount gây treo `/seller`**: `SellerPortalApp.tsx` cũ gắn `<SellerCenterView>` bên trong `<SellerOnboardingLanding>` khi `isApprovedWorkspace === false`; khi `GET /api/seller` trả `has_seller: true`, chuyển nhánh JSX gỡ bỏ bản thể #1 và gắn mới bản thể #2 (`loading = true, sellerData = null`), kích hoạt `onPortalContextChange({ hasSeller: false })` làm sập lại `isApprovedWorkspace = false` trong vòng lặp vô hạn 20–30 FPS. Kèm lỗi phụ dội vòng đa tab `WALLET_UPDATED` trong `App.tsx`.
  - **Lỗi trên `/gian-hang/:slug`**: `UniversalMallView.tsx:2791` dùng Proxy `t.mall?.breadcrumb?.store` thiếu biến `{ count }` → hiển thị `{COUNT}`; `sw.js` (`v10`) pre-cache tĩnh `'/'` & `'/logo.png'`; `_worker.ts` chưa chạy SSR thương hiệu + SEO cho `/gian-hang/*`; và sản phẩm số thiếu fallback khi ảnh icon 404.
- **Giải pháp áp dụng (Solution)**:
  1. *Lát cắt 1 — Chống treo `/seller`, chống dội vòng đa tab, sửa `{COUNT}`, SW v11 & SSR `/gian-hang/*` (`SellerPortalApp.tsx`, `SellerCenterView.tsx`, `App.tsx`, `UniversalMallView.tsx`, `public/sw.js`, `functions/_worker.ts`)*:
     - Chuyển `SellerPortalApp.tsx` sang **Single-Source Bootstrap**: gọi duy nhất 1 lần `GET /api/seller` theo chuỗi nguyên thủy `currentUserId` (`AbortController`, timeout 10s, xử lý tường minh `404` cho thành viên chưa mở shop và `401` hết phiên), hiển thị khung skeleton sạch khi đang tải và truyền `initialBootstrap={sellerSnapshot}` xuống `SellerCenterView.tsx` (kèm chốt chặn không ghi đè `hasSeller` khi đang loading).
     - Chuyển `handleUpdateUser` trong `App.tsx` sang `options?: { broadcast?: boolean }` (các listener bị động truyền `{ broadcast: false }`, loại bỏ echo loop đa tab).
     - Đổi breadcrumb sang `t('mall.breadcrumb.partnerStore')` (xóa sạch `{COUNT}`), nâng `public/sw.js` lên `codegame-pwa-v11` (gỡ pre-cache `'/'`, `'/manifest.json'`, `'/logo.png'`), thêm `/gian-hang/*` & `/en/gian-hang/*` vào SSR động trong `functions/_worker.ts` (tiêm `<title>` tên gian hàng + `window.__WCG_BRAND__`).
  2. *Lát cắt 2 — D1 Migration `0054`, Mở rộng API Seller/Store & Studio Trang Trí Gian Hàng (`d1_service.ts`, `api/seller/index.ts`, `api/stores/[slug]/index.ts`, `api/stores/[slug]/products.ts`, `storefrontThemes.ts`, `SellerStorefrontStudio.tsx`, `SellerCenterView.tsx`)*:
     - Thêm migration `0054_seller_storefront_branding_v1` (`banner_preset`, `pinned_notice` trên bảng `sellers`) kèm chốt kiểm `pragma_table_info('sellers')` trong `ensureMarketplaceSchema` chống lỗi cold-isolate.
     - Mở rộng `PUT /api/seller` hỗ trợ đổi tên shop, `avatar_url`, `cover_url` (`sanitizeMediaUrl`), `banner_preset` (6 mẫu chủ đề), `pinned_notice`, mô tả, giờ hỗ trợ, SĐT, chính sách bảo hành/hoàn tiền và tự tăng `CatalogEpoch`; mở rộng `GET /api/stores/:slug` & `/products` trả `total_products`, `completed_orders_count`, `sold_count`, `banner_preset`, `pinned_notice`, `has_stock` cho cả hàng số và vật lý.
     - Xây dựng `SellerStorefrontStudio.tsx` trong `/seller#/settings` (6 chủ đề bìa Shopee Mall, `ImageUploadInput` nén WebP 0ms cho Logo & Ảnh bìa, khung **Live Storefront Header Preview** dính cuộn) và nâng cấp Tab Tổng Quan Dashboard (4 thẻ KPI chuẩn `formatCore()` + Checklist mức độ sẵn sàng gian hàng).
  3. *Lát cắt 3 & 4 — Đại Tu Giao Diện Gian Hàng `PublicStoreView.tsx`, Đồng Bộ Song Ngữ & Khóa Hồi Quy (`PublicStoreView.tsx`, `vi.json`, `en.json`, `check-hardcoded-i18n.cjs`, `test_seller_portal_standalone.ts`)*:
     - Thiết kế lại toàn bộ `PublicStoreView.tsx` theo chuẩn flagship Shopee Mall & Modern Web Guidance: Hero Cover Banner + Avatar/Monogram + huy hiệu Đối Tác/VietQR/Đang Mở Bán + Sao Chép Link & Modal Mã QR Shop + Thanh 6 Chỉ Số Tin Cậy trực tiếp + Khung Thông Báo Ghim + Thanh 3 Trụ Cột Bảo Vệ Người Mua + Thanh Tab WCAG `role="tablist"` 1 dòng có gạch chân `3px` + Bộ lọc Tìm kiếm / Chip tựa game / Chỉ hiện còn hàng / Sắp xếp + Thẻ sản phẩm `<article>` (`content-visibility: auto`, fallback monogram khi ảnh 404, đơn vị tiền `formatCore(..., language)`).
     - Đồng bộ đối xứng từ điển `vi.json` & `en.json` lên **`2.916 / 2.916`** khóa lá (`0` lệch), thêm `PublicStoreView.tsx` & `SellerStorefrontStudio.tsx` vào `IN_SCOPE_UI_FILES` (`32` tệp) và mở rộng `test_seller_portal_standalone.ts` lên **`39/39 PASS`**.
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`): **`325/325 PASS`** (`8` bộ test, `0` lỗi).
  - `npm run check:i18n` (`docs/i18n_full_check.log`): **`32/32 PASSED`** (`0` chuỗi tiếng Việt ghi cứng). Quét toàn sàn `--all` trên `127` `.tsx` (`docs/check_hardcoded_i18n_all.log`): **`2.872`** (giảm `-20` so với `2.892` ở `bf678b3`).
  - `tsc` (`docs/tsc_full_check.log`): `homepage_exit=0`, `tsconfig.json` tổng **`1.675` lỗi** (giảm `-3` so với `1.678` ở `bf678b3`, `0` lỗi mới, `TS6133=459`). Rule 10 (`docs/rule10_scan.log`): `TOTAL_VIOLATIONS=0`.
  - `npm run build` (`docs/build_success.log`): Thành công, Lean Guard Pre `5/5` + Post `4/4 PASS` (`SellerPortalApp 255.40 kB / 50.14 kB gzip`, `UniversalMallView 432.28 kB / 101.06 kB gzip`, `AdminApp 568.94 KB < 600 KB`, `_worker.js 6.95 MB <= 10.00 MB`, `dist/ 69.18 MB <= 85.00 MB`).
  - Kiểm thử trình duyệt thực tế (`1366×768`) trên Cloudflare Edge Worker + SQLite D1 cục bộ: `/seller` sau đăng nhập & reload soak 4 giây chỉ gọi đúng **`1` request `GET /api/seller`** (`0` lặp, `0` đơ, `0px` tràn ngang, `0` lỗi console); lưu Studio `PUT /api/seller` HTTP `200` (`shopee_flame` + thông báo ghim) đồng bộ tức thì sang `/gian-hang/demo-flagship-shop` & `/en/gian-hang/demo-flagship-shop` với `0` `{COUNT}`, `0` `CodeGame.Shop`, `0` ảnh vỡ (`brokenImagesCount=0`), `0` lỗi JS console và `0px` tràn ngang.

### 494. Phân Hệ Admin Đổi Tên Sàn & Thương Hiệu (`BrandIdentityModule`), Đồng Bộ Nhãn Hiệu Toàn Sàn, Thương Hiệu AI (`aiBrandName`) & Đơn Vị Tiền Ví (`coreUnitName`) (28/11/2026)
- **Bối cảnh & Yêu cầu**:
  - Triển khai trọn vẹn 4 mảnh theo kế hoạch đã duyệt (`ke_hoach_doi_ten_san_dong_bo_nhan_hieu_28_11.md`): tạo phân hệ nổi bật ngay trên Sidebar Admin (**Đổi Tên Sàn & Thương Hiệu** kèm **Live Preview 5 bề mặt** và phím tắt 1 chạm từ Tab 9 CMS), xây dựng nguồn chân lý duy nhất (SSOT) đồng bộ tức thì tên sàn, tên thương hiệu AI nội bộ (`Pine AI` → tùy biến), và tên đơn vị tiền ví (`Core` → `Xu`/`Point`/`Coin`/`Gem`...) trên toàn bộ Sàn Khách (`/` & `/en/`), Cổng Người Bán (`/seller` & `/en/seller`), Trang Quản Trị (`/admin`), SSR SEO/OG/JSON-LD, PWA `/manifest.json`, Preloader, Email OTP/Broadcast và Telegram Bot.
- **Giải pháp áp dụng (Solution)**:
  1. *Mảnh 1 — Backend Brand SSOT, API, SSR Zero-FOUC, Dynamic `/manifest.json`, Email & Telegram (`brand_service.ts`, `api/brand.ts`, `api/admin/brand.ts`, `sync-lite.ts`, `cache_service.ts`, `mission_service.ts`, `_worker.ts`, Email/Telegram/Escrow endpoints)*:
     - Tạo SSOT `wcg_brand_identity_v1` trong D1 `system_settings` (gồm `brandName`, `shortName`, `brandBadge`, `sellerPortalName`, `adminPortalName`, `aiBrandName`, `coreUnitName`, `taglineVi/En`, `logoUrl`, `faviconUrl`, `copyrightHolder`, `autoDerive`), đồng bộ 2 chiều sang `wcg_admin_content_v4`, tự đổi tên Gian hàng chính hãng (`Official Store`), tăng `X-Catalog-Epoch` và xóa RAM/Edge cache ngay lập tức.
     - Tạo `GET /api/brand` (công khai, `ETag` gắn `__BUILD_ID__` + `CatalogEpoch` chống `304` chéo bản build), `GET/PUT/POST /api/admin/brand` (bảo vệ bằng `BRAND_MANAGE`, hỗ trợ `reset: true`, ghi `logAdminAudit`), ghép `brandIdentity` vào `/api/sync-lite` (0 truy vấn D1 phụ, khóa `ETag`/`epochCacheKey` gắn `__BUILD_ID__`), phục vụ động `GET /manifest.json` (đã gỡ loại trừ `/manifest.json` khỏi `public/_routes.json`), lọc bản ghi kế thừa cũ (`CodeGame.Shop` + `/logo.png`) trong fallback `wcg_admin_content_v4` & `brandRuntime.ts`, và tiêm `window.__WCG_BRAND__` + `<title>` động cho `/`, `/en/`, `/seller`, `/en/seller`, `/admin` qua Worker Edge Cache gắn khóa `${buildTag}/${CatalogEpoch}` kèm `CDN-Cache-Control: no-store`.
     - Thay toàn bộ tên sàn và đơn vị `"Core"` cứng trong Email OTP/Reset/Broadcast/Unsubscribe, Telegram Bot, và mô tả QR đơn hàng sang đọc động từ `getBrandIdentity()`.
  2. *Mảnh 2 & 3 — Frontend Brand Runtime, `BrandContext`, `formatCore()`, Từ Điển Song Ngữ & Toàn Bộ Bề Mặt UI (`brandRuntime.ts`, `BrandContext.tsx`, `crossTabSync.ts`, `textUtils.ts`, `LanguageContext.tsx`, `index.html`, `dataService.ts`, `vi.json`, `en.json`, `th.json`, `UniversalMallView.tsx`, `CyberLoader.tsx`, `LanguageSeoHead.tsx`, Modals, Seller Portal & Admin Shell)*:
     - Lưu cache cục bộ `pine_brand_identity_cache_v1` (tránh xung đột migration `wcg_*`), đồng bộ đa tab qua `BroadcastChannel` (`BRAND_UPDATED`), cập nhật `index.html` preloader chống FOUC.
     - Nội suy tự động 10 biến thương hiệu (`{brandName}`, `{shortName}`, `{aiBrandName}`, `{coreUnit}`, `{sellerPortalName}`, `{adminPortalName}`...) ngay trong `LanguageContext` (`t()`, Proxy `t.section.key`, `tStatic()`) và cập nhật `formatCore()` (bao phủ 86 điểm gọi). Giữ nguyên cột D1, route `/pay-core`, enum `'CORE'` và chuỗi tiếng Anh `"6 Core Pillars of Our Architecture"`.
     - Quét và gỡ sạch toàn bộ thương hiệu cũ (`Codegame Mall`, `Shop Code Game`, `CODEGAME.SHOP`, `CODE GAME`) trên toàn bộ UI Khách, Modal, Cổng Người Bán và Vỏ Admin.
  3. *Mảnh 4 — Module Admin `BrandIdentityModule.tsx`, Phím Tắt CMS Tab 9, Quyền API Rule 8 & Kiểm Thử Hồi Quy (`BrandIdentityModule.tsx`, `AdminSidebar.tsx`, `AdminApp.tsx`, `ContentCMSModule.tsx`, `ApiKeysModule.tsx`, `check-hardcoded-i18n.cjs`, `test_brand_identity_sync.ts`)*:
     - Xây dựng `BrandIdentityModule.tsx` tải lười (`React.lazy()`, `30.95 kB` / `5.87 kB` gzip), 100% song ngữ VI/EN (`86` khóa `brandIdentity.*` đối xứng + chuẩn hóa song ngữ `ImageUploadInput.tsx`), bảng phạm vi 7 kênh chuẩn Rule 9 `table-fixed w-full`, gợi ý nhanh `Core`/`Xu`/`Point`/`Coin`/`Gem`, và khung **Live Preview 5 bề mặt** dính cuộn (`overflow-x-clip`). Sửa lỗi ẩn badge chuỗi (`item.badge > 0`) trong `AdminSidebar.tsx` để hiện nhãn `BRAND`/`VI+EN` và giữ nút `AdminTopbar` gọn 1 dòng tại `1366px`.
     - Gắn mục riêng trên Sidebar Admin (`#/brand-identity` kèm nhãn `BRAND`), thêm banner lối tắt 1 chạm ở Tab 9 CMS, đăng ký quyền `BRAND_MANAGE` vào `ALL_API_SCOPES` + mẫu cURL (Rule 8), thêm vào `IN_SCOPE_UI_FILES` (`30` tệp) và bộ test `test_brand_identity_sync.ts` (`10/10 PASS`, nối vào `npm test`).
- **Kiểm thử & Đo lường thực tế**:
  - `npm test` (`docs/test_full_check.log`): **`311/311 PASS`** (`8` bộ test, thêm `12/12` ở `test_brand_identity_sync.ts`).
  - Đo độ trễ đồng bộ E2E trên Edge Worker + SQLite D1 (`13/13 PASS` — `PUT /api/admin/brand` đổi sang `NovaX Hyper Mall` / `NovaX AI` / `Xu` hết **`59.15 ms`** → `reset: true` hết **`25.94 ms`**): `GET /api/brand` **`6.99 ms`** (`304`: `5.98 ms`), `GET /manifest.json` **`6.69 ms`**, SSR VI `/` **`12.48 ms`**, SSR `/seller` **`13.37 ms`**, SSR EN `/en/` **`13.64 ms`**, SSR `/admin` **`13.73 ms`**, `GET /api/sync-lite` **`21.88 ms`** (tất cả cập nhật tức thì ở request kế tiếp nhờ khóa `${buildTag}/${CatalogEpoch}`).
  - Đối xứng từ điển `vi.json` / `en.json`: **`2.790 / 2.790`** khóa lá (`0` lệch; `th.json`: `238` khóa). `npm run check:i18n` (`docs/i18n_full_check.log`): **`30/30 PASSED`** (`0` vi phạm, gồm `BrandIdentityModule.tsx`). Quét toàn sàn `--all` trên `126` `.tsx` (`docs/check_hardcoded_i18n_all.log`): **`2.892`** (giảm `-3` so với `2.895` ở `6588932` nhờ chuẩn hóa song ngữ `ImageUploadInput.tsx`).
  - `tsc` (`docs/tsc_full_check.log`): `homepage_exit=0` (`HOMEPAGE_TSC_OK`), `tsconfig.json` `full_tsc_exit=2`, tổng **`1.678` lỗi** (giảm `11` lỗi so với `1.689` ở `6588932`, `0` lỗi mới ở toàn bộ file tạo/sửa, `TS6133=466`). Rule 10 (`docs/rule10_scan.log`): `TOTAL_VIOLATIONS=0`.
  - `npm run build` (`docs/build_success.log`): Thành công, Lean Guard Pre `5/5` + Post `4/4 PASS` (`BrandIdentityModule 30.95 kB / 5.87 kB gzip`, `UniversalMallView 414.64 kB`, `AdminApp 568.75 KB < 600 KB`, `_worker.js 6.92 MB <= 10.00 MB`, `dist/ 69.09 MB <= 85.00 MB`).

## [2026-11-26]
