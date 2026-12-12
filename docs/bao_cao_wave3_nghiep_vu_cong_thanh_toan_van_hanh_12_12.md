# Báo Cáo Đợt 3 (`Wave 3`): Cứng Hóa Cổng Thanh Toán Trực Tiếp, Thu Phí Ngày, Vận Đơn, NCC Ngoài, Đấu Giá & Xác Thực `BL-21` → `BL-27` (12/12/2026)

> **Commit mã nguồn & Bộ Test `#74` Wave 3:** `9d28838` (`fix(business-logic): Wave 3 P1 gateways, billing, shipping, suppliers, auctions & auth (BL-21..BL-27, Suite #74)`)  
> **Thay đổi Schema D1:** `0` migration D1 mới (giữ nguyên `schema_migrations = 88/88` đã đồng bộ từ Wave 1 `8277ded`)  
> **Miền live đã triển khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`ea023579`, `X-Build-Id: 9d28838`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`2739f98f`, `X-Build-Id: 9d28838`)  
> **Phạm vi dữ liệu & vùng cấm:** `0` chỉnh sửa `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giữ nguyên `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giữ nguyên `GEMINI.md` unstaged ngoài commit.

---

## 1. Nguyên Nhân Gốc Rễ & Nhóm Lỗi Đã Xử Lý (`BL-21` → `BL-27`)

1. **`BL-21` (Cổng Direct MoMo & SePay — Bát Đếm `db.batch()`, Trạng Thái `PAYING_CORE` & CAS Hoàn Tiền MoMo):**
   - `settleDirectGatewayOrders()` trong `seller_gateway_shared.ts` chưa có rào `db.batch()` kiểm `seller_orders.status = 'PENDING_PAYMENT'` + `seller_codes.status = 'RESERVED'` và ghi `HOLD` NCC tách khỏi điều kiện khớp đơn; xử lý bất đồng bộ có nguy cơ giao trùng hoặc ghi sổ cái lệch khi đơn chuyển trạng thái song song.
   - `seller_momo_service.ts` & `seller_sepay_service.ts` cần ghi nhận giao dịch trước khi thoát `PAYING_CORE` (giữ dấu vết đối soát hoàn tiền khi webhook/tx đến trễ), còn `seller/momo/transactions.ts` & `admin/seller-momo/index.ts` cần khóa CAS trạng thái `'REFUNDING'` kèm mã bất biến `refund_request_id` (cột từ Migration `0088`) trước khi gọi API hoàn MoMo ngoài để chống bắn đúp.
2. **`BL-22` (Thu Phí Ngày `billing_service.ts` — Mốc Kỳ Đơn Điệu, Mở Lại Sau Cắt & Ngoại Lệ Đối Soát):**
   - Khi trả ngược thứ tự kỳ cũ hoặc mở lại gói `POSTPAID_DAILY` sau cắt, tính mốc kỳ tiếp theo dựa trên `next_due_at` hoặc đẩy `current_period_end` về tương lai gây lặp kỳ hoặc bỏ trống 1 ngày không thu phí; `tryVerifyCycleViaSellerApiToken()` dùng `INSERT OR REPLACE` làm ghi đè ngoại lệ `RESOLVED_REFUNDED_BANK`; Admin bật `ACTIVE` từ `PAUSED`/`SUSPENDED` chưa đóng/miễn kỳ quá hạn cũ.
   - Đã cố định `pStart = MAX(period_end)`, đặt `current_period_end = nowIso` khi mở lại `POSTPAID_DAILY` sau cắt, bỏ qua `sepay_tx_id` đã ghi & đổi sang `INSERT OR IGNORE`, đồng thời miễn kỳ quá hạn cũ khi Admin kích hoạt lại `ACTIVE`.
3. **`BL-23` (Chỉnh Số Dư Admin `adjust-balance.ts` & Chặn Tranh Chấp Đè Đơn Đã Hoàn Tất):**
   - `POST /api/admin/members/adjust-balance` trước đây cập nhật số dư bằng giá trị JS tuyệt đối (`SET balance = ?`) và ghi `idempotencyKey` ngoài giao dịch chính (rủi ro cộng/trừ lặp hoặc âm ví khi gọi đồng thời). Đã chuyển sang cập nhật tương đối `SET balance = balance + ?` (hoặc `balance - ? WHERE balance >= ?`) cùng ghi nhận `security_logs.id` theo `idempotencyKey` trong **1 `db.batch()`**.
   - `POST /api/seller-orders/:id/dispute` và `POST /api/seller-orders/:id/report` bổ sung rào trạng thái chỉ nhận đơn `IN ('PAID','PROCESSING','SHIPPING','DELIVERED')` và `released_at IS NULL`, chặn mở tranh chấp/báo lỗi lên đơn đã `COMPLETED`/`REFUNDED`.
4. **`BL-24` (Vận Đơn Vật Lý — Quyền NCC Affiliate, Trạng Thái Cuối `RETURNED` & Khóa Chống Trùng `POST /api/shipping`):**
   - `checkOrderAccess()` trong `order_shipping_service.ts` bổ sung quyền cho `supplierSellerId` trên đơn dropship affiliate; webhook vận đơn khóa `RETURNED` là trạng thái cuối không thể bị sự kiện trễ `DELIVERED` ghi đè (`downgrade_prevented`); `PATCH /api/shipping/:id` đồng bộ đủ `CANCELLED`/`RETURNED` với đơn hàng; `POST /api/shipping` áp khóa `SHIP_CREATE_OP_PREFIX` chống tạo trùng kiện đồng thời trong khi vẫn cho phép cấp lại vận đơn thay thế sau khi vận đơn cũ đã `CANCELLED`/`RETURNED`.
5. **`BL-25` (Nhà Cung Cấp Ngoài — Chặn SSRF Redirect, Khóa Retry `DELIVERED` & Sửa Lệch Cột `refundSupplierOrder`):**
   - Cả 4 điểm `fetch` ngoài trong `supplier_connector_service.ts` & `admin/suppliers/[id].ts` chuyển sang `validateOutboundHttpsUrlWithDns` + `redirect: 'manual'` (từ chối `3xx` redirect chống SSRF); chặn retry webhook khi `delivery_status === 'DELIVERED'`; bổ sung `'REFUNDED_SUPPLIER_ERROR'` vào bộ loại trừ giải ngân `escrow_service.ts` (`getEligibleOrders` & `releaseSellerOrderAtomic`).
   - Thông qua Suite `#74` chạy trên `schema/d1_prod_schema.sql`, phát hiện thêm lỗi thực tế trong `refundSupplierOrder()`: trước đây truy vấn cột không tồn tại `seller_orders.seller_receive_core` (bị `.catch(() => null)` nuốt lặng trên D1 thật) và ghi `+heldCore` thay vì `-heldCore` vào `seller_ledger` `'REFUND'`. Đã sửa truy vấn đúng `price_core, fee_core, payment_method, payment_channel` không nuốt lỗi schema và ghi `-sellerPendingReversal.heldCore`.
6. **`BL-26` (Đấu Giá Slot Tài Trợ `sponsored_slots_service.ts`):**
   - Gắn `memberId` vào khóa `Idempotency-Key` chống rò rỉ giá thầu kín giữa các nhà bán; siết kiểm tra ngày đấu giá `auctionDate >= tomorrowVn` & giờ chốt + rào `AND status != 'COMPLETED'` trên settlement; kiểm tra explicit `ZONE_MISMATCH` ở nhánh `Case A` nâng giá và đọc đúng `existing.zone_id`; chuẩn hóa `.toLowerCase()` cho `target_industry_id`; khóa `adminReviewCampaign` chỉ xử lý đơn `PENDING_REVIEW + SCHEDULED` còn đủ `max_slots`, và lọc bỏ domain đang bị `BLOCKED` trong `getActiveSponsoredSlots()`.
7. **`BL-27` (Xác Thực OTP, `key_system_master`, User AI Key `wcg_ai_usr_*`, Google Step-Up & Thu Hồi Phiên Khi Ban):**
   - `reset-password.ts` & `verify-email.ts`: gắn rate limit IP/tài khoản, tăng `otp_attempts` nguyên tử trong DB, và thu hồi `user_ai_api_keys` khi đặt lại mật khẩu.
   - `auth_service.ts`, `login.ts` & `upload-icon.ts`: gỡ đường tắt tự nâng quyền `key_system_master` khỏi `authenticateAdmin()`, chọn đủ cột `expires_at` ở `upload-icon.ts`, và thêm helper `hasLocalPassword(hash)` bỏ qua sentinel `oauth_google_disabled_*` để không khóa nhầm tài khoản Google OAuth trên nhánh Step-Up.
   - `user_ai_api_service.ts`, `user/ai-keys/*`, `seller/{sepay,momo}/transactions.ts`: khóa `wcg_ai_usr_*` khỏi `/seller/webhooks` & thao tác ghi `/seller/telegram-bot`, và gắn `enforceUserApiPaymentGuard` trên luồng xử lý giao dịch SePay/MoMo của User AI Key.
   - `register.ts` & `admin/members/[id].ts`: thay `Math.random()` bằng `crypto.randomUUID()`, bắt đụng độ `idx_members_username_lower_unique`, và cập nhật `session_revoked_at` thu hồi JWT ngay khi khóa thành viên qua `PUT /api/admin/members/:id`.

---

## 2. Danh Sách Tệp Đã Thay Đổi (`9d28838`, `34` tệp)

- **Backend Services & Edge APIs (`29` tệp):**
  - [`functions/services/auth_service.ts`](functions/services/auth_service.ts), [`functions/services/billing_service.ts`](functions/services/billing_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/order_shipping_service.ts`](functions/services/order_shipping_service.ts), [`functions/services/seller_gateway_shared.ts`](functions/services/seller_gateway_shared.ts), [`functions/services/seller_momo_service.ts`](functions/services/seller_momo_service.ts), [`functions/services/seller_sepay_service.ts`](functions/services/seller_sepay_service.ts), [`functions/services/sponsored_slots_service.ts`](functions/services/sponsored_slots_service.ts), [`functions/services/supplier_connector_service.ts`](functions/services/supplier_connector_service.ts), [`functions/services/user_ai_api_service.ts`](functions/services/user_ai_api_service.ts)
  - [`functions/api/admin/members/[id].ts`](functions/api/admin/members/[id].ts), [`functions/api/admin/members/adjust-balance.ts`](functions/api/admin/members/adjust-balance.ts), [`functions/api/admin/seller-momo/index.ts`](functions/api/admin/seller-momo/index.ts), [`functions/api/admin/suppliers/[id].ts`](functions/api/admin/suppliers/[id].ts)
  - [`functions/api/auth/login.ts`](functions/api/auth/login.ts), [`functions/api/auth/register.ts`](functions/api/auth/register.ts), [`functions/api/auth/reset-password.ts`](functions/api/auth/reset-password.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/games/upload-icon.ts`](functions/api/games/upload-icon.ts)
  - [`functions/api/seller-orders/[id]/dispute.ts`](functions/api/seller-orders/[id]/dispute.ts), [`functions/api/seller-orders/[id]/report.ts`](functions/api/seller-orders/[id]/report.ts), [`functions/api/seller/momo/transactions.ts`](functions/api/seller/momo/transactions.ts), [`functions/api/seller/sepay/transactions.ts`](functions/api/seller/sepay/transactions.ts)
  - [`functions/api/shipping/[id].ts`](functions/api/shipping/[id].ts), [`functions/api/shipping/index.ts`](functions/api/shipping/index.ts), [`functions/api/user/ai-keys/[id].ts`](functions/api/user/ai-keys/[id].ts), [`functions/api/user/ai-keys/index.ts`](functions/api/user/ai-keys/index.ts), [`functions/api/webhooks/shipping/[carrier].ts`](functions/api/webhooks/shipping/[carrier].ts)
- **Kiểm Thử & Cấu Hình (`5` tệp):**
  - [`package.json`](package.json) (đăng ký `test:wave3-business-logic`)
  - [`scripts/tests/test_business_logic_wave3_gateways_ops.ts`](scripts/tests/test_business_logic_wave3_gateways_ops.ts) (**Suite `#74`**, `7/7` checks trên `schema/d1_prod_schema.sql` + Migration `0088`)
  - [`scripts/tests/test_post_audit_3aa639a_hardening.ts`](scripts/tests/test_post_audit_3aa639a_hardening.ts), [`scripts/tests/test_seller_momo_phase1.ts`](scripts/tests/test_seller_momo_phase1.ts), [`scripts/tests/test_seller_portal_standalone.ts`](scripts/tests/test_seller_portal_standalone.ts) (cập nhật fixture/khẳng định đồng bộ hợp đồng Wave 3)

---

## 3. Kiểm Chứng Trước Phát Hành (`10-Gate Clean-Worktree` Trên `9d28838`)

Nguồn trích xuất tự động: [`docs/release_metrics_9d28838.json`](docs/release_metrics_9d28838.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cổng Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_9d28838.log`](docs/tsc_ratchet_9d28838.log)): **`1,551`** lỗi (`<= 1,551` trần hiện hành, `delta = -50` vs `1,601`, `diffBaseSha = "b4b1a49"`, `checkedChangedTsFiles = 33`, `perFileDiffZeroPassed = true`, `0` hồi quy từng file, `canRatchetDown = false`).
  - `npm test`: **`74/74` bộ test PASS** (`412` `✅` + `22` `✓` = `434` pass markers, `0` failed), gồm **Suite `#74`** (`7/7` checks PASS cho `BL-21`..`BL-27`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tệp), `check:locale-parity = 0` (`5,900` khóa lá trên `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Bbh2J1To.js = 163,913 B (160.07 KiB)`, `AdminApp-DJC8dxwu.js = 263,309 B (257.14 KiB < 600 KiB, dư 351,091 B / 342.86 KiB)`, `_worker.js = 8,534,310 B (8.14 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,326,330 B / 74.7 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=215, failed=0` ở cổng sạch worktree, `checked=217, failed=0` lúc deploy, và [`docs/log_hygiene_9d28838.log`](docs/log_hygiene_9d28838.log) ghi nhận `checked=223, failed=0`, `hygieneChecked=21`).

---

## 4. Kết Quả Triển Khai, Probes Live & Kiểm Tra Trình Duyệt (`9d28838`)

1. **Deploy Build-Once Clean Worktree ([`docs/deploy_all_9d28838.log`](docs/deploy_all_9d28838.log)):**
   - Do tệp `GEMINI.md` giữ unstaged riêng ở worktree chính, triển khai chạy `deploy-all.mjs --use-verified-dist dist` trong detached clean worktree của `9d28838` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595`, `digest=ac1ba271485a56494e48a89013436ca7e60eb7eaa32e8e937576c5537d2c3106`, `D1_MIGRATE_VERIFY_EXIT=0` với `88/88` migration, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `ea023579` (`0` file tĩnh tải thêm, cập nhật Worker), Admin `2739f98f` (`0` file tĩnh tải thêm, cập nhật Worker), `DEPLOY_ALL_EXIT=0`.
2. **Hậu kiểm Live HTTP, Bảo mật & D1 Remote ([`docs/verify_pages_release_9d28838.log`](docs/verify_pages_release_9d28838.log), [`docs/verify_policy_links_9d28838.log`](docs/verify_policy_links_9d28838.log), [`docs/live_security_probes_9d28838.log`](docs/live_security_probes_9d28838.log), [`docs/wave3_live_probes_9d28838.log`](docs/wave3_live_probes_9d28838.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=9d28838` cả 2 miền (`shop_d1_ms: 0–11 ms`, `admin_d1_ms: 0–9 ms`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs 9d28838`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 3 live probes & D1 check (`WAVE3_LIVE_PROBES_EXIT=0`): `GET /api/health` Shop & Admin = `200`, `POST /api/admin/members/adjust-balance` (unauth) = `401`, `POST /api/shipping` (unauth) = `401`, `POST /api/seller/momo/transactions/probe_unauth/refund` (unauth) = `401`, `POST /api/auth/reset-password` (thiếu username/email) = `400`, `GET /api/sponsored/active` = `200`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`.
3. **Kiểm chứng Trình Duyệt Live (phương án dự phòng Headless Chrome CDP theo `GEMINI.md` Mục 1, [`docs/browser_qa_wave3_9d28838.log`](docs/browser_qa_wave3_9d28838.log)):**
   - *Ghi chú công cụ:* Phiên hiện tại chưa kết nối MCP server `chrome-devtools` nên sử dụng Headless Chrome CDP (`chrome.exe`) trên `https://universal-mall-shop.pages.dev/` và `/en/` ở Desktop `1366×768` (+ tải lại `F5`) & Mobile `390×844`: `4/4 PASS` (`WAVE3_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code & Suite `#74` Wave 3:** `9d28838` (`fix(business-logic): Wave 3 P1 gateways, billing, shipping, suppliers, auctions & auth (BL-21..BL-27, Suite #74)`)

---

## 6. Lệnh Khôi Phục (`Rollback`)

```powershell
# Lưu ý: Wave 3 không thêm migration D1 mới (88/88 giữ nguyên). Hoàn tác bằng:
git revert 9d28838
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
