# Báo Cáo Đợt 2 (`Wave 2`): Cứng Hóa Hợp Đồng Thanh Toán, Cron, Schema Drift, Scam Risk & Affiliate Liên Shop `BL-13` → `BL-20` (12/12/2026)

> **Commit mã nguồn & Bộ Test `#73` Wave 2:** `b4b1a49` (`fix(business-logic): Wave 2 P0/P1 contracts, cron & schema drift (BL-13..BL-20, Suite #73)`)  
> **Thay đổi Schema D1:** `0` migration D1 mới (giữ nguyên `schema_migrations = 88/88` đã đồng bộ từ Wave 1 `8277ded`)  
> **Miền live đã triển khai:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) (`246645df`, `X-Build-Id: b4b1a49`), [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev) (`873ab490`, `X-Build-Id: b4b1a49`)  
> **Phạm vi dữ liệu & vùng cấm:** `0` chỉnh sửa `apps/scamer/**` / `cart_service.ts` / `key_system_master`, giữ nguyên `Pine Game Store` (`sel_1796908804351_w5l85`, `status = 'ACTIVE'`), giữ nguyên `GEMINI.md` unstaged ngoài commit.

---

## 1. Nguyên Nhân Gốc Rễ & Nhóm Lỗi Đã Xử Lý (`BL-13` → `BL-20`)

1. **`BL-13` & `BL-14` (Thanh toán Voucher 0 Core, `/api/vouchers/redeem`, Alias `pine_`, Khóa Thành Viên D1):**
   - `dataService.createOrder()` & `ProductCheckoutModal.tsx` cần truyền tường minh `expectedTotalPrice` (tránh nhân kép `qty²`), hỗ trợ luồng voucher giảm về `0 Core` không cần số dư ví dương, gửi đủ `voucherCode`/`variantId` trên `/api/orders/create-qr` và `voucher_code`/`payment_preference: 'QR'` trên `/api/seller-orders/multi`, đồng thời không gọi thừa `voucherService.recordUsage()`.
   - `POST /api/vouchers/redeem` trước đây không chặn đơn chưa thanh toán (`ORDER_NOT_PAID`) và chưa chuẩn hóa `order_id` của đơn con `seller_orders` về `parent_order_id`.
   - `voucherService.ts` gọi nhầm hàm không tồn tại `buildVoucherAuthHeaders()` thay vì `getVoucherAuthHeaders()`; `functions/api/sync.ts` & `dataService.ts` cần ánh xạ tiền tố cũ `pine_` → `wcg_` cho `wcg_admin_submissions_v4`; `MembersModule.tsx` & `adminDataService.ts` cần gọi fail-closed endpoint D1 `/api/admin/members/:id/{ban,unban}` (`banMemberD1`/`unbanMemberD1`).
2. **`BL-15` (Escrow `SHIPPING`, Hàng Rào Tự Giải Ngân & Cron 7 Pha + Hết Hạn Đơn An Toàn):**
   - `confirmReceivedAndRelease()` & `autoReleaseDueEscrow()` / `marketplace_service.ts` cần bao gồm trạng thái `SHIPPING`, chặn đơn có `report_reason` hoặc tranh chấp mở, và giới hạn `LIMIT 50`.
   - `GET /api/orders/auto-release-escrow` trên `_worker.ts` phải khóa chỉ nhận `POST` (`405` cho `GET`) với so khớp an toàn `timingSafeEqualStr` & `X-Cron-Secret`.
   - `billing-sweep.ts` và `.github/workflows/billing-sweep-cron.yml` bổ sung 2 pha mới: Pha 6 `escrow_auto_release` và Pha 7 `unpaid_order_expiry` (có `PRAGMA table_info` tương thích cả schema test rút gọn); `checkAndExpireOrdersD1()` & `checkAndExpireSellerOrdersD1()` thêm rào nguyên tử `json('{"bad_...')`, bảo vệ đơn anh em `DIRECT_SEPAY`/`DIRECT_MOMO` hoặc `pending_manual_code = 1`, bảo toàn trạng thái `PARTIALLY_PAID`, khôi phục tồn kho `MANUAL_SERVICE` và khôi phục `digital_bundle_quotes`.
3. **`BL-16` & `BL-17` (`_worker.ts` Routing/CORS, Đổi Mật Khẩu & Đồng Bộ Cột D1 Thật):**
   - Nối tuyến `DELETE /api/admin/seller-products/:id` vào `_worker.ts`; mở rộng `OPTIONS /api*` hỗ trợ `PATCH` và các header tùy biến (`X-Idempotency-Key`, `X-Cart-Expected-Version`, `X-Cron-Secret`, `X-Telegram-Notify-Key`); nâng độ dài mật khẩu tối thiểu lên `8` ký tự (6 ngôn ngữ `vi/en/zh/lo/th/ru`) và đăng xuất sạch khi `authService.updateProfile()` trả `passwordChanged: true`.
   - Sửa đồng bộ tên cột/khóa D1 thật trên `verify-email.ts` (bỏ `email_verified_at`), `scam_risk_service.ts` (đếm `seller_disputes.status` thay vì cột `resolution`), `trust_service.ts` (`isSelfDealingPair` không truy vấn cột `seller_subaccounts.status`), `soft_delete_service.ts` (`games.active_codes_count`/`total_codes_count`, `giveaways.game_name`/`cover_image_url`, bổ sung `utility` vào `wcg_admin_utilities_v4` trong cùng `db.batch()`), `admin/history.ts` (chuẩn hóa khóa settings & bỏ truy vấn bảng `news`), và `pay-core.ts` (JOIN `seller_products` + `seller_product_digital_configs` lấy `warranty_hours` & trạng thái sản phẩm an toàn qua `PRAGMA table_info`).
4. **`BL-18` (Chống Vượt Khóa Scam Risk & Tách Nguồn Link Định Danh):**
   - `linkShopIdentifier()` kiểm tra link đang hoạt động trên toàn bộ nguồn để tránh nhân đôi dòng khi chạy `BACKFILL`/`SELLER_SELF_REFRESH` nhưng chỉ vô hiệu hóa link lệch hash trong cùng nhóm nguồn (`SEPAY` vs `PROFILE`); `assessShopRisk()` chặn các trigger từ shop (`SELLER_SELF_REFRESH`, `SELLER_REFRESH`, ...) tự hạ bậc `BLOCKED` hoặc tự xóa hàng chờ `PENDING`/`APPEALED`; `submitSellerRiskAppeal()` chặn shop `fraud_banned = 1` (`403 APPEAL_FORBIDDEN_FRAUD_BANNED`) và giữ nguyên bất biến dòng hàng chờ đã `REJECTED`/`CLEARED`; `PUT /api/seller` & `PUT /api/seller/sepay` khóa sửa SĐT/STK khi shop đang ở diện cảnh báo cao (`403 RISK_REVIEW_LOCKED_IDENTIFIERS`).
5. **`BL-19` & `BL-20` (Voucher Scope Fail-Closed, `PARTIALLY_PAID` Pay-Core, Hàng Rào QR & Liên Kết Affiliate Chống Lỗ):**
   - `validatePlatformVoucher()` fail-closed khi `scope_type = 'category'` thiếu `productCategory` hoặc sai ngành; `multi.ts` & `pay-core.ts` lọc phạm vi voucher sàn chuẩn theo từng sản phẩm hợp lệ, gói gọn Pha 1+1b `multi.ts` trong `try/catch` rollback sạch, hỗ trợ đầy đủ `PARTIALLY_PAID` và bảo vệ đơn anh em `DIRECT_SEPAY`/`DIRECT_MOMO` khi bù `compensateDebitedAttempt()` / `pay_core_reaper_service.ts` hoặc `releasePlatformVoucherAtomic()`.
   - `createQrOrderD1()` & `completeQrOrderD1()` thêm rào vào/ra chống TOCTOU và `AND stock_quantity >= ?`.
   - Luồng Affiliate (`multi.ts`, `pay-core.ts`, `seller-orders/index.ts`, `affiliate/listings/*`, `affiliate/requests*`, `affiliate/partners/[id].ts`, `seller_affiliate_service.ts`): kiểm tra NCC đang hoạt động (`ACTIVE`/`TRIAL`, không vacation) và sản phẩm gốc `APPROVED` không `is_paused`; chặn listing âm lợi nhuận/thấp hơn giá vốn; sao chép đủ `fulfillment_mode`, `industry_id`, `category_name`, `images_json`, `specs_json`, `buyer_note_prompt`; cấm sửa listing đang `ADMIN_SUSPENDED`/`SUPPLIER_DISABLED`; tính lại `affiliate_breakdown` kèm `shippingFee` và đúng biểu phí từng kênh thanh toán; chặn tự liên kết qua slug; khóa từ chối chỉ từ `PENDING` (`409`); xóa sạch `api_key_hash`/`api_key_prefix`/`one_time_raw_key` khi thu hồi đối tác; xử lý chuẩn SQLite nháy đơn trong câu lệnh SQL.

---

## 2. Danh Sách Tệp Đã Thay Đổi (`b4b1a49`, `42` tệp)

- **Backend Services & Edge Router/APIs (`25` tệp):**
  - [`functions/_worker.ts`](functions/_worker.ts)
  - [`functions/services/d1_service.ts`](functions/services/d1_service.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/marketplace_service.ts`](functions/services/marketplace_service.ts), [`functions/services/pay_core_reaper_service.ts`](functions/services/pay_core_reaper_service.ts), [`functions/services/scam_risk_service.ts`](functions/services/scam_risk_service.ts), [`functions/services/seller_affiliate_service.ts`](functions/services/seller_affiliate_service.ts), [`functions/services/soft_delete_service.ts`](functions/services/soft_delete_service.ts), [`functions/services/trust_service.ts`](functions/services/trust_service.ts), [`functions/services/voucher_helper.ts`](functions/services/voucher_helper.ts)
  - [`functions/api/admin/history.ts`](functions/api/admin/history.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/cron/billing-sweep.ts`](functions/api/cron/billing-sweep.ts), [`functions/api/sync.ts`](functions/api/sync.ts), [`functions/api/vouchers/redeem.ts`](functions/api/vouchers/redeem.ts)
  - [`functions/api/seller/index.ts`](functions/api/seller/index.ts), [`functions/api/seller/sepay/index.ts`](functions/api/seller/sepay/index.ts), [`functions/api/seller-orders/index.ts`](functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](functions/api/seller-orders/multi/[id]/pay-core.ts)
  - [`functions/api/seller/affiliate/listings/index.ts`](functions/api/seller/affiliate/listings/index.ts), [`functions/api/seller/affiliate/listings/[id].ts`](functions/api/seller/affiliate/listings/[id].ts), [`functions/api/seller/affiliate/partners/[id].ts`](functions/api/seller/affiliate/partners/[id].ts), [`functions/api/seller/affiliate/requests.ts`](functions/api/seller/affiliate/requests.ts), [`functions/api/seller/affiliate/requests/[id]/reject.ts`](functions/api/seller/affiliate/requests/[id]/reject.ts)
- **Frontend Storefront, Admin & 6 Bộ Ngôn Ngữ (`13` tệp):**
  - [`src/services/dataService.ts`](src/services/dataService.ts), [`src/services/voucherService.ts`](src/services/voucherService.ts), [`src/services/authService.ts`](src/services/authService.ts), [`src/admin/services/adminDataService.ts`](src/admin/services/adminDataService.ts)
  - [`src/components/ProductCheckoutModal.tsx`](src/components/ProductCheckoutModal.tsx), [`src/components/UserProfileModal.tsx`](src/components/UserProfileModal.tsx), [`src/admin/modules/MembersModule.tsx`](src/admin/modules/MembersModule.tsx)
  - [`src/locales/vi.json`](src/locales/vi.json), [`src/locales/en.json`](src/locales/en.json), [`src/locales/zh.json`](src/locales/zh.json), [`src/locales/lo.json`](src/locales/lo.json), [`src/locales/th.json`](src/locales/th.json), [`src/locales/ru.json`](src/locales/ru.json)
- **Cron Workflow & Kiểm Thử (`4` tệp):**
  - [`.github/workflows/billing-sweep-cron.yml`](.github/workflows/billing-sweep-cron.yml), [`package.json`](package.json), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](scripts/tests/test_post_84465ed_handoff_fixes.ts)
  - [`scripts/tests/test_business_logic_wave2_contracts_cron.ts`](scripts/tests/test_business_logic_wave2_contracts_cron.ts) (**Suite `#73`**, `8/8` checks trên `schema/d1_prod_schema.sql`)

---

## 3. Kiểm Chứng Trước Phát Hành (`10-Gate Clean-Worktree` Trên `b4b1a49`)

Nguồn trích xuất tự động: [`docs/release_metrics_b4b1a49.json`](docs/release_metrics_b4b1a49.json), [`docs/release_verification_summary.json`](docs/release_verification_summary.json).

- **10/10 cổng Clean-Worktree (`DIRTY_FILES=0`, `0` skipped):**
  - `tscPass1` (`tsconfig.homepage.json`): `exitCode = 0`.
  - `tscPass2` (`tsconfig.json`, [`docs/tsc_ratchet_b4b1a49.log`](docs/tsc_ratchet_b4b1a49.log)): **`1,551`** lỗi (`<= 1,552` trần trước đó, `delta = -50` vs `1,601`, `diffBaseSha = "8277ded"`, `checkedChangedTsFiles = 34`, `perFileDiffZeroPassed = true`, `0` hồi quy từng file, **siết trần xuống `1,551`** trong [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json)).
  - `npm test`: **`73/73` bộ test PASS** (`412` `✅` + `22` `✓` = `434` pass markers, `0` failed), gồm **Suite `#73`** (`8/8` checks PASS cho `BL-13`..`BL-20`).
  - `check:rule10 = 0`, `check:i18n = 0` (`89/89` tệp), `check:locale-parity = 0` (`5,900` khóa lá trên `["vi","en","zh","lo","th","ru"]`), `cartRiskBrowser = PASS`, `check:report-integrity = 0`.
  - `check:lean`: `index-Bbh2J1To.js = 163,913 B (160.07 KiB)`, `AdminApp-DJC8dxwu.js = 263,309 B (257.14 KiB < 600 KiB, dư 351,091 B / 342.86 KiB)`, `_worker.js = 8,488,485 B (8.1 MiB <= 10 MiB)`, `dist/ = 2,595 files (78,280,505 B / 74.65 MiB)`, **`leanMatchesDeployExact = true`**.
  - `utf8LogGuard`: `UTF8_LOG_GUARD_EXIT=0` (`checked=208, failed=0` trên scratch, `checked=210, failed=0` lúc deploy, và [`docs/log_hygiene_b4b1a49.log`](docs/log_hygiene_b4b1a49.log) ghi nhận `checked=216, failed=0`).

---

## 4. Kết Quả Triển Khai, Probes Live & Kiểm Tra Trình Duyệt (`b4b1a49`)

1. **Deploy Build-Once Clean Worktree ([`docs/deploy_all_b4b1a49.log`](docs/deploy_all_b4b1a49.log)):**
   - Do tệp `GEMINI.md` giữ unstaged riêng ở worktree chính, triển khai chạy `deploy-all.mjs --use-verified-dist dist` trong detached clean worktree của `b4b1a49` (`DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` `2,595/2,595`, `digest=9fc27e6adecb2c05a11ca4e054197b2838bcc7d2d6edf9ee38ee2b7f084787de`, `D1_MIGRATE_VERIFY_EXIT=0` với `88/88` migration, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`): Shop `246645df` (`128` uploaded), Admin `873ab490` (`128` uploaded), `DEPLOY_ALL_EXIT=0`.
2. **Hậu kiểm Live HTTP, Bảo mật & D1 Remote ([`docs/verify_pages_release_b4b1a49.log`](docs/verify_pages_release_b4b1a49.log), [`docs/verify_policy_links_b4b1a49.log`](docs/verify_policy_links_b4b1a49.log), [`docs/live_security_probes_b4b1a49.log`](docs/live_security_probes_b4b1a49.log), [`docs/wave2_live_probes_b4b1a49.log`](docs/wave2_live_probes_b4b1a49.log)):**
   - `PRODUCTION_VERIFY_EXIT=0`: `X-Build-Id=b4b1a49` cả 2 miền (`shop_d1_ms: 0–12 ms`, `admin_d1_ms: 0–17 ms`).
   - `verify:policy-links`: `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `/api/brand` `200`, Anti-Fake MOIT `PASS`.
   - `run-live-security-probes.mjs b4b1a49`: `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
   - Wave 2 live probes & D1 check (`WAVE2_LIVE_PROBES_EXIT=0`): `GET /api/health` Shop & Admin = `200`, `OPTIONS /api/seller-orders` = `204` (`methods` gồm `PATCH`, `headers` gồm `X-Idempotency-Key` & `X-Cart-Expected-Version`), `GET /api/orders/auto-release-escrow` = `405`, `POST /api/vouchers/redeem` (unauth) = `401`, `DELETE /api/admin/seller-products/probe_unauth` (unauth) = `401`, `Pine Game Store` (`sel_1796908804351_w5l85`) = `ACTIVE`.
3. **Kiểm chứng Trình Duyệt Live (phương án dự phòng Headless Chrome CDP theo `GEMINI.md` Mục 1, [`docs/browser_qa_wave2_b4b1a49.log`](docs/browser_qa_wave2_b4b1a49.log)):**
   - *Ghi chú công cụ:* Phiên hiện tại chưa kết nối MCP server `chrome-devtools` nên sử dụng Headless Chrome CDP (`chrome.exe`) trên `https://universal-mall-shop.pages.dev/` và `/en/` ở Desktop `1366×768` (+ tải lại `F5`) & Mobile `390×844` (quét cuộn tải ảnh lazy): `4/4 PASS` (`WAVE2_CDP_CHECK_EXIT=0`, `lang=vi`/`en`, `overflowPx=0`, `imgs=12, broken=0`, `consoleErrors=0`, `badResponses=0`).

---

## 5. Commit ID

- **Commit code & Suite `#73` Wave 2:** `b4b1a49` (`fix(business-logic): Wave 2 P0/P1 contracts, cron & schema drift (BL-13..BL-20, Suite #73)`)

---

## 6. Lệnh Khôi Phục (`Rollback`)

```powershell
# Lưu ý: Wave 2 không thêm migration D1 mới (88/88 giữ nguyên). Hoàn tác bằng:
git revert b4b1a49
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run build && node scripts/deploy-all.mjs"
```
