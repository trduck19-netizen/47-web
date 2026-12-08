# Báo Cáo Triển Khai Toàn Diện API Quản Trị 3 Tầng (100% Tính Năng Sàn) & API Tài Khoản Cá Nhân (Công Tắc Thanh Toán Thủ Công) — 08/12/2026

> **SHA Phát Hành Chính Thức:** `a73bdaf` (`560e129` → `4111123` → `b90659b` → `bce029f` → `3cdeea8` → `88c7e1d` → `a73bdaf`)  
> **Miền Live:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (Shop) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (Admin)  
> **Phạm Vi Bảo Toàn:** `0` migration D1 mới (`81/81`), `0` chỉnh sửa `apps/scamer/**`, giữ nguyên `key_system_master`, giữ nguyên Cloudflare Secrets, giữ nguyên TẮT `7/7` cờ Digital & P2P Pilot, giữ nguyên dữ liệu demo live.

---

## 1. Nguyên Nhân Gốc Rễ & Khoảng Trống Trước Triển Khai

1. **API Quản Trị thiếu 13 nhóm quyền & còn leo thang quyền ngược:**
   - 13 nhóm tính năng quản trị trước đây chưa có scope quản trị chuẩn hóa (`REVIEWS_MANAGE`, `ORDERS_DISPUTES_MANAGE`, `ESCROW_MANAGE`, `WALLET_ADJUST_MANAGE`, `MARKETING_AUDIT_READ`, `TRANSLATIONS_MANAGE`, `FLOATING_NOTIFICATIONS_MANAGE`, `HOMEPAGE_SECTIONS_READ`, `HOMEPAGE_SECTIONS_MANAGE`, `SYSTEM_SETTINGS_READ`, `SYSTEM_DIAGNOSTICS_READ`, `SYSTEM_MAINTENANCE_MANAGE`, `UPCOMING_GAMES_FULL`).
   - Một số endpoint legacy còn hở hoặc gắn quyền lỏng (`/api/migrate`, `/api/translations` ghi chưa khóa auth, `/api/api-keys*` & `/api/missions/ai-keys` còn nhận `MISSIONS_FULL`, thiếu bộ gói quyền đa năng 1-click, chưa tách chặt Tier-0 khỏi khóa `API_KEYS_FULL` thông thường).
2. **API Tài Khoản Cá Nhân (`wcg_ai_usr_*`) bị ẩn sâu & chưa bao phủ đủ 12 nhóm + công tắc thanh toán thủ công có Step-Up Auth:**
   - Người dùng truy cập `/tai-khoan` không thấy ngay khu vực tạo/quản lý Khóa API cá nhân; các tuyến mới (`peer_market`, `sponsored_read`, `messages`, `digital`, `disputes`, `reviews`, `addresses_wishlist`, `seller`) chưa có policy ánh xạ trung tâm.
   - Cần cơ chế fail-closed tuyệt đối: mọi khóa tạo mới luôn **TẮT Thanh toán** (`payment_enabled: false`, `auto_approve_pay: false`, hạn mức `0`), không thể tự bật/sửa qua chính API key, mọi thao tác bật thanh toán / tăng hạn mức / gỡ trần mỗi đơn (`>0 -> 0`) bắt buộc **Step-Up Auth** (mật khẩu hiện tại hoặc email Google + cụm `ENABLE_PAYMENT`) trên phiên Web; khóa cứng vĩnh viễn mọi thao tác đổi mật khẩu/email, quản trị sàn, đổi ngân hàng shop và cấu hình cổng thanh toán trực tiếp SePay/MoMo.

---

## 2. Các Hạng Mục Đã Triển Khai

### A. Hệ Thống API Quản Trị 3 Tầng & Bảo Mật Hardening
- **Tầng 1 (Quyền hạt mịn nguyên tử — 86 scopes):** Đăng ký đủ 13 nhóm quyền mới + tách nhỏ `MARKETPLACE_FINANCE_MANAGE`, `MARKETPLACE_RATINGS_MANAGE`, `MARKETPLACE_DISPUTES_MANAGE`, `SEPAY_FULL`, `FREE_CODES_FULL`, `SUBMISSIONS_FULL`, `CONTENT_FULL`, `UTILITIES_FULL`; khóa cứng danh sách `TIER0_RESTRICTED_SCOPES` (23 scope nhạy cảm gồm 16 canonical + 7 alias legacy, đồng bộ 1 nguồn duy nhất tại `src/shared/tier0Scopes.ts`) không cho `API_KEYS_FULL` thông thường tạo/sửa/xoay/xóa; xóa sạch leo thang ngược (`WALLET_MANAGE -> SEPAY_FULL`, `MARKETPLACE_MANAGE -> SELLER_SEPAY_MANAGE`, `UNIVERSAL_MALL_FULL -> CARRIER_API_MANAGE`, `HOMEPAGE_SECTIONS_MANAGE -> SYSTEM_SETTINGS_UPDATE`).
- **Tầng 2 (6 Gói Quyền Đa Năng — Multi-Purpose Role Bundles):** `BUNDLE_CONTENT_SEO`, `BUNDLE_COMMERCE_OPS`, `BUNDLE_MARKETPLACE_MOD`, `BUNDLE_FINANCE_WALLET` (Tier-0), `BUNDLE_GROWTH_CRM`, `BUNDLE_FULL_OPERATIONS` — chọn 1-click ngay trong `ApiKeysModule.tsx` kết hợp bộ lọc tìm kiếm & tuỳ biến tổ hợp quyền.
- **Tầng 3 (`ADMIN_FULL`):** Bao phủ 100% tính năng quản trị sàn, tách biệt hoàn toàn quyền `isSuperAdminOwner`.
- **Vá cứng các điểm bảo mật quản trị:** Khóa vĩnh viễn `GET /api/migrate` (`403`), gắn `TRANSLATIONS_MANAGE` cho `POST/DELETE /api/translations`, tạo `GET/PUT /api/admin/floating-notification` bền vững D1 (`FLOATING_NOTIFICATIONS_MANAGE`), khóa `POST /api/admin/audit-counters` bằng `SYSTEM_MAINTENANCE_MANAGE`, khóa `POST /api/admin/sepay-credit` & `/api/admin/automation/test` (`sepay`) bằng Tier-0 `SEPAY_FULL`, chặn non-super `MEMBERS_FULL` sửa/khóa/mở khóa/đổi mật khẩu `ADMIN` và `SUPER_ADMIN` trên `members/[id]`, `ban`, `unban`, `reset-password`.

### B. Hệ Thống API Tài Khoản Cá Nhân (`wcg_ai_usr_*`) & Công Tắc Thanh Toán Thủ Công
- **Mục riêng nổi bật ngay trong `/tai-khoan` & `/en/tai-khoan` (`#account-personal-api-section`):** Nạp lười `UserAiKeysManager.tsx` (Top-Layer `<AccessibleModalShell>`, 100% song ngữ VI/EN, `0` chuỗi `isEn ?`), đồng bộ hoàn toàn với `UserProfileModal`.
- **Preset 1-click Toàn quyền tài khoản (12 nhóm — trừ Thanh toán):** `profile`, `addresses_wishlist`, `shopping`, `reviews`, `disputes`, `rewards`, `digital`, `messages`, `peer_market`, `sponsored_read`, `notifications`, `seller` + chuyển tiếp tiêu đề `X-User-AI-Key` qua Edge Worker `_worker.ts` cho toàn bộ tuyến `authenticateCaller`.
- **Công tắc Thanh toán thủ công + Step-Up Auth + Atomic Quota Guard:**
  - `POST /api/user/ai-keys` luôn ép `payment_enabled: false`, `auto_approve_pay: false`, 4 quyền con `false`, hạn mức `0`.
  - `PUT /api/user/ai-keys/:id` chỉ nhận phiên Web (API key bị chặn cứng `403`), bắt buộc Step-Up Auth khi bật bất kỳ công tắc thanh toán nào, tăng hạn mức ngày, hoặc bỏ giới hạn mỗi đơn (`>0 -> 0`); tắt thanh toán 1-click không cần mật khẩu và ghi nhật ký `security_logs` mức `WARN`.
  - `enforceUserApiPaymentGuard()` + chế độ `dryRun` chặn sớm trước mọi truy vấn số dư/tồn kho/công nợ trên toàn bộ endpoint chi/nạp/hoàn/rút (`orders/create`, `orders/create-qr`, `seller-orders`, `pay-core`, `gateway-init`, `verify-sepay`, `seller/finance/withdraw`, `seller/sepay/pay-debt`, `seller/orders/:id/resolve-report`, `seller/momo/transactions/refund`, `sponsored/purchase`, `sponsored/bids`), ẩn tuyệt đối số dư/tài khoản ngân hàng/công nợ khi `wallet_view=false` và chặn cứng `isAdmin` leak trên mọi handler thành viên.
  - Khóa cứng vĩnh viễn (`403 FORBIDDEN_OPERATION`): đổi mật khẩu/email, `/api/user/ai-keys/*`, `/api/admin/*`, `/api/seller/api-keys*`, `/api/seller/apps*`, `/api/seller/subaccounts*`, `PUT /api/seller/sepay`, `PUT /api/seller/momo`, `*/rotate-key`, `*/test-connection`, và sửa `bank_name`/`bank_account`/`bank_account_name` trong `POST/PUT /api/seller`.

---

## 3. Kiểm Chứng Đa Vòng & Bằng Chứng Tự Động (Trích Xuất Từ `docs/release_metrics_a73bdaf.json`)

- **Phản biện độc lập ngữ cảnh lạnh (7 vòng — [`docs/cold_review_a73bdaf.md`](cold_review_a73bdaf.md)):** Đã phát hiện và đóng dứt điểm 35 điểm thực tế (10 P0 / 10 P1 / 15 P2 — xác minh đếm máy bởi `scripts/check-release-report-integrity.mjs`) qua các vòng kiểm toán độc lập → Vòng 7 chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** trên SHA `a73bdaf`.
- **8-Gate Clean-Worktree Verification ([`docs/release_verification_summary.json`](release_verification_summary.json), `dirtyFiles = 0`, `8/8 PASS`, `0 skipped`):**
  - `tscPass1` (`tsconfig.homepage.json`): **PASS** (`exitCode = 0`).
  - `tscPass2` (`tsconfig.json`, Auto-Ratchet): **PASS** (`1,568 <= 1,601`, giảm `-33` lỗi so với trần `1,601`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`).
  - `check:rule10`: **PASS** (`TOTAL_VIOLATIONS = 0`).
  - `check:i18n`: **PASS** (`77/77` tệp UI sạch, đối xứng `5,276/5,276` khóa VI/EN).
  - `check:lean`: **PASS** — `leanMatchesDeployExact = true`:
    - `AdminApp-D7u9BDks.js`: **`245.98 KiB`** (`251,888 B < 600 KiB`, dư `354.02 KiB`, SHA-256 `baa2fc12a505176c...`).
    - `_worker.js`: **`7.48 MiB`** (`7,848,230 B <= 10 MiB`, SHA-256 `b7d351a1f8d4327a...`).
    - `dist/`: `2,582` tệp / `71.8 MiB` (`75,285,818 B`), manifest digest `487b612f543df8a5...`.
  - `npm test` (Full Suite): **`60/60` bộ PASS** (`286` `✅` + `22` `✓` = `308` pass markers, `0` failed; gồm **Suite `#60`** mới `scripts/tests/test_admin_and_user_api_rbac.ts` đạt **`15/15 PASS`**).
  - `test:cart-risk-browser`: **PASS**.
  - `utf8LogGuard`: **PASS** (`checked=9/9` scratch, `110/110` deploy).
- **Triển Khai Dual-Pages & Kiểm Chứng Live ([`docs/deploy_all_a73bdaf.log`](deploy_all_a73bdaf.log), [`docs/verify_pages_release_a73bdaf.log`](verify_pages_release_a73bdaf.log)):**
  - `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81` migrations), `DEPLOY_ALL_EXIT=0`.
  - Shop live: `96c967d4.universal-mall-shop.pages.dev` (`X-Build-Id=a73bdaf`, `shop_d1_ms: 6–9 ms [6,7,9,6,7]`).
  - Admin live: `74a123c1.admin-universal-mall.pages.dev` (`X-Build-Id=a73bdaf`, `admin_d1_ms: 8–13 ms [13,9,9,9,8]`).
  - Live HTTP Security Probes ([`docs/live_security_probes_a73bdaf.log`](live_security_probes_a73bdaf.log), `8/8 PASS`): `GET /api/migrate → 403`, `POST /api/translations → 401`, `GET /api/admin/floating-notification → 401`, `GET /api/admin/reviews → 401`, `GET /api/user/ai-keys → 401`, `GET /api/api-keys → 403`, `POST /api/seller/sepay/pay-debt → 401`, `GET /api/platform-leads/visibility → 200`.
- **Kiểm Thử Trình Duyệt Live Host-Verified ([`docs/browser_qa_a73bdaf.log`](browser_qa_a73bdaf.log)):**
  - Đã kiểm tra `/` (VI), `/tai-khoan` (VI), `/en/` (EN), `/en/tai-khoan` (EN), `/admin#/api-keys` (`Super Admin`, 6 Role Bundles, 86 scopes) ở `1366×768` và `/tai-khoan`, `/en/tai-khoan` ở Mobile `390×844`: **`0px` overflow**, **`0` ảnh vỡ**, **`0` lỗi console**, `#account-personal-api-section` hiển thị sạch VI & EN.
  - Bằng chứng WebP (`37.79 KiB`): [`docs/visual_evidence/api_rbac_08_12/live_en_tai_khoan_1366x768.webp`](visual_evidence/api_rbac_08_12/live_en_tai_khoan_1366x768.webp).

---

## 4. Phụ Lục Gia Cố Hậu Kiểm — RC-4 Report Integrity Gate, Atomic `pay-debt` & Tier-0 SSOT `23/23` (`8ab0445` → `a242eba`, 08/12/2026)

1. **Chặn Đứng Vĩnh Viễn RC-4 Bằng Máy (`scripts/check-release-report-integrity.mjs`, `scripts/run-live-security-probes.mjs`, `scripts/pre-commit-guard.mjs`, `package.json`, `scripts/tests/test_engineering_guardrails_v1.ts`):**
   - Cổng `check:report-integrity` (nối thẳng vào Check #7 của `scripts/pre-commit-guard.mjs`) tự động cộng máy toàn bộ dòng `FAIL (...)` trong `docs/cold_review_*.md` (chống đếm nhầm phân số như `7/8 P2`), đối chiếu xuyên tệp trên cả dòng trích dẫn lẫn tối đa 4 dòng nối tiếp trong `docs/bao_cao_*.md` & `CHANGELOG.md`, đồng thời đọc nội dung thật của mọi `docs/live_security_probes_*.log` (chặn `[FAIL]`, `PROBES_FAILED>0`, `_EXIT!=0`, và `X-Build-Id` lệch SHA).
   - Đã đính chính tổng Cold Review `a73bdaf` từ `31` sang tổng máy **`35 điểm (10 P0 / 10 P1 / 15 P2)`** trên cả 3 tệp (`docs/cold_review_a73bdaf.md`, báo cáo này và `CHANGELOG.md` `#571`), bổ sung log UTF-8 chính thức [`docs/live_security_probes_a73bdaf.log`](live_security_probes_a73bdaf.log) và [`docs/live_security_probes_a242eba.log`](live_security_probes_a242eba.log).
2. **Đóng LOW #1 — Nguyên Tử Hóa 100% `POST /api/seller/sepay/pay-debt` + `Idempotency-Key` (`functions/api/seller/sepay/pay-debt.ts`, `src/components/seller/SellerSepayManager.tsx`):**
   - Hợp nhất 2 câu `UPDATE` rời thành **1 giao dịch `env.DB.batch([...])` duy nhất 6 lệnh**: (1) rào vào `balance >= payAmount AND fee_debt_core >= payAmount`, (2) trừ `members.balance`, (3) giảm `seller_sepay_configs.fee_debt_core`, (4) ghi `security_logs` khóa chính `sepay_paydebt_idem_<sha256_32>` lưu `requested_amount_core` + `paid_core` + `remaining_debt_core` trực tiếp trong transaction, (5) rào ra xác nhận `>= 0` & bản ghi `security_logs` tồn tại, (6) đọc `fee_debt_core` cuối ngay trong batch (triệt tiêu lỗi `500` hậu commit).
   - Hỗ trợ `Idempotency-Key` bền vững (không cần migration D1 mới, giữ `81/81`), xử lý trọn vẹn cả 2 nhánh đua tranh song song (Stmt #1 `malformed JSON` & Stmt #4 `UNIQUE constraint`), trả `409 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH` nếu tái sử dụng key với `amount_core` khác, trả `400 INVALID_AMOUNT` nếu `amount_core` không nguyên dương, chặn `daily_spend_limit <= 0` trước Stage B replay, và gắn `Idempotency-Key` + hiển thị lỗi ngay trong modal xác nhận của `SellerSepayManager.tsx`.
3. **Đóng LOW #2 — Nguồn Chân Lý Duy Nhất `TIER0_RESTRICTED_SCOPES` (`23/23`) (`src/shared/tier0Scopes.ts`, `functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx`):**
   - Tách 23 quyền Tier-0 (`16` canonical + `7` alias legacy) vào `src/shared/tier0Scopes.ts`, import thống nhất ở cả Backend lẫn Admin UI (`selectableApiScopes`, `handleCreateKey`, `handleOpenPermissionModal`, `handleSavePermissions`, bổ sung `'ALL'` vào `parseScopesList`), xóa bỏ hoàn toàn bản sao cục bộ `TIER0_RESTRICTED_SCOPE_IDS`.
4. **Kiểm Chứng Thực Tế Trên SHA `a242eba` (Trích Xuất Tự Động Từ [`docs/release_metrics_a242eba.json`](release_metrics_a242eba.json)):**
   - **Cold-Context Adversarial Review (2 vòng — [`docs/cold_review_a242eba.md`](cold_review_a242eba.md)):** Đóng sạch 7 điểm P0–P2 (0 P0 / 3 P1 / 4 P2) và 5 điểm LOW (tổng 12 điểm) từ Vòng 1 → Vòng 2 chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.
   - **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json), `dirtyFiles = 0`, `8/8 PASS`, `0 skipped`):** `tscPass1 = 0`, **`tscPass2 = 1,568 <= 1,601` (`checkedChangedTsFiles = 9`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`)**, `check:rule10 = 0`, `check:i18n = 0` (`77/77`, `5,276/5,276`), **`leanMatchesDeployExact = true`** (`AdminApp-CqHbjlst.js = 251,888 B / 245.98 KiB < 600 KiB`, dư `354.02 KiB`, `_worker.js = 7,855,768 B / 7.49 MiB`, `dist = 2,582 files / 75,294,235 B / 71.81 MiB`, manifest digest `55199d66d5784af7...`), **`npm test` `60/60` bộ PASS (`288` `✅` + `22` `✓` = `310` pass markers, `0` failed; gồm `Suite #60 16/16 PASS` & `guardrails 8/8 PASS`)**, `cartRiskBrowser` PASS, `utf8LogGuard` PASS (`9/9` scratch, `112/112` deploy).
   - **Dual-Pages Deploy & Live Verification ([`docs/deploy_all_a242eba.log`](deploy_all_a242eba.log), [`docs/verify_pages_release_a242eba.log`](verify_pages_release_a242eba.log), [`docs/live_security_probes_a242eba.log`](live_security_probes_a242eba.log)):** `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `a3e7d583` (`91` files), Admin `00d803f2` (`91` files), `DEPLOY_ALL_EXIT=0`; `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=a242eba`, `shop_d1_ms: 9–24 ms`, `admin_d1_ms: 9–23 ms`); Live HTTP Security Probes `8/8 PASS` (`SHOP_X_BUILD_ID=a242eba`, `ADMIN_X_BUILD_ID=a242eba`, `LIVE_SECURITY_PROBES_EXIT=0`).

---

## 5. Phụ Lục Chống Trùng Dòng Sổ Cái Bù Nạp SePay Thủ Công (`48b8108` → `3cf75ed`, 08/12/2026)

1. **Đối Chiếu Thực Tế `GD: 97104172` (Chỉ Đọc, Không Sửa Dữ Liệu D1 Lịch Sử):**
   - Tài khoản `usr_1792759505915_tzfh` (`maingochuyen21@gmail.com`) **KHÔNG bị cộng đúp số dư ví thật** (`TX-MANUAL-97104172` và `tx_1794059441134` đều ghi `27 → 2.027`; giao dịch kế tiếp `+70.000` bắt đầu từ đúng `balance_before = 2.027`).
   - Dòng thứ 2 `tx_1794059441134` phát sinh do `adminDataService.creditSepayDepositManually()` tạo bản ghi cục bộ `tx_${Date.now()}` rồi gọi `saveTransactions()` đẩy ngược lên `/api/sync` (`syncTransactionsToD1`), làm KPI tổng nạp ví `wallet_transactions` bị cộng đúp `+2.000 Core` (`80.000` thay vì thực nạp `78.000 Core`).
2. **Sửa Mã Chống Tái Diễn (`src/admin/services/adminDataService.ts`, `functions/api/admin/sepay-credit.ts`, `scripts/tests/test_admin_and_user_api_rbac.ts`):**
   - `adminDataService.creditSepayDepositManually()`: chỉ gọi duy nhất 1 `POST` same-origin `/api/admin/sepay-credit` (xóa vòng lặp fallback cross-origin), fail-closed hoàn toàn khi `!res.ok` / `!json || json.success !== true` / lỗi mạng; khi thành công chỉ cập nhật local cache/UI bằng mã chuẩn Backend `TX-MANUAL-${canonicalBackendTxId}` và **không** gọi `saveTransactions()` / `saveMembers()` / `saveSePayLogs()` đẩy ngược lên `/api/sync`.
   - `functions/api/admin/sepay-credit.ts`: trả `walletTransactionId: TX-MANUAL-${transactionId}`, dùng atomic 5-lệnh `env.DB.batch([stmtGuard, stmt1, stmt2, stmt3, stmtPostGuard])` (`INSERT ... ON CONFLICT(transaction_id) DO UPDATE ... WHERE status != 'SUCCESS'` + rào vào chặn trùng kể cả `TX-DEP-*` hay sau khi dọn `sepay_transactions` + rào ra `stmtPostGuard`), ánh xạ trùng sang HTTP `409 isDuplicate: true`, giữ fallback alias `txId`/`description` và xóa import thừa (`tsc = 0`).
   - Mở rộng **Suite `#60` Step 17** (`17/17 PASS`) kiểm thử đồng thời Backend (`TX-DEP-*`, `UNMATCHED -> SUCCESS`, purged `sepay_transactions`), `syncTransactionsToD1` `ON CONFLICT(id)`, và runtime `adminDataService.creditSepayDepositManually()` với `pine_auth_token` thật + allowlist nghiêm ngặt `pine_admin_security_logs_v4` + bất biến `localStorage`.
3. **Kiểm Chứng Thực Tế Trên SHA `3cf75ed` (Trích Xuất Tự Động Từ [`docs/release_metrics_3cf75ed.json`](release_metrics_3cf75ed.json)):**
   - **Cold-Context Adversarial Review (3 vòng — [`docs/cold_review_3cf75ed.md`](cold_review_3cf75ed.md)):** Đóng sạch 4 điểm P0–P2 (0 P0 / 1 P1 / 3 P2) và 1 điểm LOW (tổng 5 điểm) → Vòng 3 chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.
   - **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json), `dirtyFiles = 0`, `8/8 PASS`, `0 skipped`):** `tscPass1 = 0`, **`tscPass2 = 1,566 <= 1,601` (`delta = -35`, `checkedChangedTsFiles = 11`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`)**, `check:rule10 = 0`, `check:i18n = 0` (`77/77`, `5,276/5,276`), **`leanMatchesDeployExact = true`** (`AdminApp-THoKuOHC.js = 252,846 B / 246.92 KiB < 600 KiB`, dư `353.08 KiB`, `_worker.js = 7,856,994 B / 7.49 MiB`, `dist = 2,582 files / 75,296,419 B / 71.81 MiB`), **`npm test` `60/60` bộ PASS (`289` `✅` + `22` `✓` = `311` pass markers, `0` failed; `Suite #60 17/17 PASS`)**, `cartRiskBrowser` PASS, `utf8LogGuard` PASS (`9/9` scratch, `114/114` deploy).
   - **Dual-Pages Deploy & Live Probes ([`docs/deploy_all_3cf75ed.log`](deploy_all_3cf75ed.log), [`docs/verify_pages_release_3cf75ed.log`](verify_pages_release_3cf75ed.log), [`docs/live_security_probes_3cf75ed.log`](live_security_probes_3cf75ed.log)):** `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `4055c01b` (`91` files), Admin `d9f8eaed` (`91` files), `DEPLOY_ALL_EXIT=0`; `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=3cf75ed`, `shop_d1_ms: 8–12 ms`, `admin_d1_ms: 8–10 ms`); Live HTTP Security Probes `8/8 PASS` (`SHOP_X_BUILD_ID=3cf75ed`, `ADMIN_X_BUILD_ID=3cf75ed`, `LIVE_SECURITY_PROBES_EXIT=0`).

---

## 6. Lệnh Khôi Phục (`Rollback`)

```bash
git revert --no-edit 3cf75ed 0a27129 c20f95e 48b8108
node scripts/run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out .verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
