# Báo Cáo Triển Khai Go-Live Readiness P0/P1 & Công Tắc Tắt/Bật Ví Sàn Fail-Closed (`platform_wallet_enabled = false`) Trên SHA `76b0e21`

- **Ngày hoàn tất**: `2026-12-12` (`UTC: 2026-12-12T10:44:44Z`)
- **Commit code sản xuất**: `76b0e21` (`76b0e21f0589c507bb1818b8ded6e904a61811ef`) — hợp nhất từ chuỗi `e6a5fa7` (`P0-1/P0-2/P0-3`, sitemap động, `-710 KB` `_worker.js`), `abbcea2` (`UI ẩn Ví Sàn 3 cổng & 6-locale parity`), `b404318` (`Kill-switch Ví Sàn & khóa 8 mảng khớp nối`), `bbef413` (`tích hợp _worker/sync-lite, Suite #77 & ratchet TSC 1550→1543`) và `76b0e21` (`auth-first trước kill-switch trên pay-debt.ts & seller-link.ts`).
- **Môi trường phát hành**:
  - Client Storefront: `https://universal-mall-shop.pages.dev` (Preview: `https://dc52f8fa.universal-mall-shop.pages.dev`, `X-Build-Id=76b0e21`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Preview: `https://0a56fbd9.admin-universal-mall.pages.dev`, `X-Build-Id=76b0e21`)
  - CSDL Cloudflare D1: `47webdanganh` (`90/90` migrations, Migration mới `0090_platform_wallet_kill_switch_golive`)

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Bảo Toàn Dữ Liệu

1. **Tách rời hoàn toàn rủi ro thanh khoản Ví Sàn (`CORE`) khỏi Go-Live**: Trước đợt này, các luồng thanh toán Ví Sàn (`orders/create`, `orders/create-qr`, `seller-orders`, `pay-core`, Affiliate, hoàn tiền `REFUND_CORE`, `pay-debt`, Sponsored `/purchase` & `/bids`, Deal Hunter `core_cashback`, Missions `WALLET_BALANCE`, Bot Telegram `b:core:`/`c:core:`, và webhook nạp SePay cá nhân) đều mặc định mở và nằm rải rác, đồng thời thiếu công tắc fail-closed từ D1 (`wcg_marketplace_config_v1`) để đưa toàn sàn về chế độ **Direct-Only (`DIRECT_SEPAY` `0%` phí & `DIRECT_MOMO`)**.
2. **4 lỗ hổng Go-Live P0/P1 cần đóng đồng thời**:
   - **P0-1 (`POST /api/seller` & `/sitemap.xml`)**: Shop tự khởi tạo `DORMANT` khi hoàn tất hồ sơ sạch (`SAFE risk=0`) cần chuyển ngay sang `TRIAL`; `/sitemap.xml` cần tự động phát sinh URL `/gian-hang/*`, `/store?pkg=*`, `/san-gia` và đầy đủ `6` ngôn ngữ (`vi, en, zh, lo, th, ru`).
   - **P0-2 (`functions/api/auth/login.ts`)**: Kẻ tấn công gửi `isAdminLogin=false` trên tài khoản `ADMIN`/`SUPER_ADMIN` khi `ADMIN_TURNSTILE_ENABLED=true, GUEST_TURNSTILE_ENABLED=false` có thể né Turnstile; đồng thời thiếu khóa Dual-Axis Rate Limit (`ip` + `acct:`) fail-closed `503` và còn phụ thuộc header ngoài `cf-connecting-ip`.
   - **P0-3 (`functions/services/email_service.ts`)**: `reset-password.ts` & `verify-email.ts` cần dùng chung 1 dịch vụ email cấu hình qua D1 `wcg_email_provider_config_v1` + Env priority (loại bỏ hoàn toàn dấu vết MailChannels và tên miền cũ `@webcodegame.vn` / `@codegame.shop`).
   - **Seam & Security Ordering (`functions/_worker.ts`, `sync-lite.ts`, `pay-debt.ts`, `seller-link.ts`)**: Trong quá trình hậu kiểm `bbef413`, probe bảo mật `P7_SELLER_PAY_DEBT_AUTH` phát hiện `POST /api/seller/sepay/pay-debt` kiểm `assertPlatformWalletEnabled` *trước* `verifyStoreApiAccess`, khiến người dùng chưa đăng nhập nhận `503 PLATFORM_WALLET_DISABLED` thay vì `401`. Đã đảo thứ tự kiểm auth lên đầu ở cả `pay-debt.ts` và `seller-link.ts` (`76b0e21`).
   - **Lean `_worker.js`**: Di chuyển bảng nhãn tĩnh sang `src/config/homepageSectionsLabels.ts` giảm `_worker.js` từ `8.30 MiB` (`cedaf50`) xuống `7.66 MiB` (`8,034,417 B`).
3. **Phạm vi bảo toàn tuyệt đối (Không chạm / Không xóa dữ liệu live)**:
   - Tuyệt đối không sửa `apps/scamer/**`, `functions/services/cart_service.ts`, `key_system_master`, các bảng Scamer, dự án cũ và file `GEMINI.md` đang chỉnh sửa sẵn trong workspace.
   - Dữ liệu live D1 `47webdanganh` giữ nguyên `100%`: `4` gian hàng `ACTIVE` (bao gồm `Pine Game Store` `sel_1796908804351_w5l85` giữ `expires_at = NULL`, `is_auto_provisioned = 0`), sản phẩm `"Test"` (`sprod_1796904711186_hy6mi` `APPROVED`), và `0` thay đổi DDL trên [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql).

---

## 2. Danh Sách Tệp Đã Sửa & Kiến Trúc Áp Dụng (`153` tệp trên `cedaf50..76b0e21`, `+7,532 / -1,713` dòng)

- **Lớp Công Tắc Ví Sàn & Backend (`b404318`, `e6a5fa7`, `bbef413`, `76b0e21`)**:
  - [`functions/migrations/0090_platform_wallet_kill_switch_golive.sql`](functions/migrations/0090_platform_wallet_kill_switch_golive.sql) & [`scripts/verify-and-apply-d1-migrations.mjs`](scripts/verify-and-apply-d1-migrations.mjs): Cập nhật idempotent `$.platform_wallet_enabled = false` trong `wcg_marketplace_config_v1` mà bảo toàn toàn bộ cấu hình Migration `0089`.
  - [`functions/services/platform_wallet_gate.ts`](functions/services/platform_wallet_gate.ts): Reader fail-closed `readPlatformWalletEnabledStrict(db)` (trả `false` với `UNINITIALIZED` / `CORRUPT_DATA` / `READ_ERROR`) + `assertPlatformWalletEnabled()`.
  - Các tuyến khóa `8` mảng khớp nối Ví Sàn: [`functions/_worker.ts`](functions/_worker.ts), [`functions/api/sync-lite.ts`](functions/api/sync-lite.ts), [`functions/api/brand.ts`](functions/api/brand.ts), [`functions/api/seller/portal-config.ts`](functions/api/seller/portal-config.ts), [`functions/api/admin/seller-config.ts`](functions/api/admin/seller-config.ts) (`SUPER_ADMIN` toggle + tăng `CatalogEpoch`), [`functions/api/orders/create.ts`](functions/api/orders/create.ts), [`functions/api/orders/create-qr.ts`](functions/api/orders/create-qr.ts), [`functions/api/seller-orders/index.ts`](functions/api/seller-orders/index.ts), [`functions/api/seller-orders/multi.ts`](functions/api/seller-orders/multi.ts), [`functions/api/seller-orders/multi/[id]/pay-core.ts`](functions/api/seller-orders/multi/[id]/pay-core.ts), [`functions/api/seller-orders/multi/[id]/gateway-init.ts`](functions/api/seller-orders/multi/[id]/gateway-init.ts), [`functions/api/seller/sepay/pay-debt.ts`](functions/api/seller/sepay/pay-debt.ts), [`functions/api/telegram/seller-link.ts`](functions/api/telegram/seller-link.ts), [`functions/api/seller/affiliate/*`](functions/api/seller/affiliate/listings/index.ts), [`functions/api/sponsored/_router.ts`](functions/api/sponsored/_router.ts), [`functions/api/deal-hunter/config.ts`](functions/api/deal-hunter/config.ts), [`functions/api/missions/*`](functions/api/missions/index.ts), [`functions/services/escrow_service.ts`](functions/services/escrow_service.ts), [`functions/services/pay_core_reaper_service.ts`](functions/services/pay_core_reaper_service.ts).
  - P0-1/P0-2/P0-3: [`functions/api/auth/login.ts`](functions/api/auth/login.ts), [`functions/services/email_service.ts`](functions/services/email_service.ts), [`functions/api/auth/reset-password.ts`](functions/api/auth/reset-password.ts), [`functions/api/auth/verify-email.ts`](functions/api/auth/verify-email.ts), [`functions/api/seller/index.ts`](functions/api/seller/index.ts), [`functions/api/sitemap.ts`](functions/api/sitemap.ts), [`src/config/homepageSectionsLabels.ts`](src/config/homepageSectionsLabels.ts).
- **Lớp Giao Diện 3 Cổng & Song Ngữ 6 Thứ Tiếng (`abbcea2`, `bbef413`)**:
  - [`src/context/BrandContext.tsx`](src/context/BrandContext.tsx), [`src/utils/brandRuntime.ts`](src/utils/brandRuntime.ts), thanh điều hướng & modal checkout trên Storefront, Seller Center, Admin Portal + `6` từ điển [`src/locales/*.json`](src/locales/vi.json) (`6,050` khóa đối xứng `6/6`).
- **Bộ Kiểm Thử Hồi Quy & Suite `#77` (`bbef413`)**:
  - [`scripts/tests/test_platform_wallet_kill_switch_and_golive.ts`](scripts/tests/test_platform_wallet_kill_switch_and_golive.ts) (Suite `#77` `T1..T10` trên `schema/d1_prod_schema.sql` thật), [`package.json`](package.json), [`scripts/tests/test_multi_industry_seller_10_images.ts`](scripts/tests/test_multi_industry_seller_10_images.ts), [`scripts/tests/test_post_84465ed_handoff_fixes.ts`](scripts/tests/test_post_84465ed_handoff_fixes.ts), [`scripts/tests/test_post_55979bb_full_closure.ts`](scripts/tests/test_post_55979bb_full_closure.ts), [`scripts/tsc-baseline.json`](scripts/tsc-baseline.json) (`1,550 → 1,543`).

---

## 3. Các Kiểm Thử Đã Chạy (`10/10` Cổng Clean-Worktree + `77/77` Bộ Test + D1 `90/90` + Live Probes + Chrome CDP)

| Hạng Mục Kiểm Chứng | Nguồn Bằng Chứng Trong Repo | Phạm Vi & Lệnh Chạy Thực Tế |
| :--- | :--- | :--- |
| 10-Gate Clean-Worktree (`76b0e21`) | [`docs/release_verification_summary.json`](docs/release_verification_summary.json), [`docs/release_metrics_76b0e21.json`](docs/release_metrics_76b0e21.json) | `node scripts/run-release-verification.mjs --clean-worktree --ratchet --export-dist=dist --manifest-out=.verified-dist-manifest.json` (`DIRTY_FILES=0`) |
| TypeScript Diff-Zero & Ratchet | [`docs/tsc_ratchet_76b0e21.log`](docs/tsc_ratchet_76b0e21.log), [`docs/tsc_check_success.log`](docs/tsc_check_success.log), [`docs/tsc_full_check.log`](docs/tsc_full_check.log) | `node scripts/update-tsc-baseline.mjs --verify-only --write-log --base-sha=cedaf50 --log-file=docs/tsc_ratchet_76b0e21.log` |
| Bộ Hồi Quy Đầy Đủ (`77/77` + `#77`) | [`docs/test_suite_full.log`](docs/test_suite_full.log), [`docs/cart_risk_browser.log`](docs/cart_risk_browser.log) | `npm test` (`77` script) & `test:cart-risk-browser` trong clean worktree (`431 ✅ + 22 ✓ = 453` pass markers) |
| Kiểm Tra Bí Mật, i18n, Parity, Lean & Log | [`docs/rule10_secrets_check.log`](docs/rule10_secrets_check.log), [`docs/i18n_check.log`](docs/i18n_check.log), [`docs/locale_parity_check.log`](docs/locale_parity_check.log), [`docs/lean_check.log`](docs/lean_check.log), [`docs/log_hygiene_76b0e21.log`](docs/log_hygiene_76b0e21.log) | `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, `check-docs-logs-utf8.mjs --check-hygiene --sha 76b0e21` |
| D1 Migration `0090` & Build-Once Deploy | [`docs/d1_migrate_0090_76b0e21.log`](docs/d1_migrate_0090_76b0e21.log), [`docs/deploy_all_76b0e21.log`](docs/deploy_all_76b0e21.log) | `verify-and-apply-d1-migrations.mjs --remote` & `deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json` từ detached worktree `76b0e21` |
| Xác Minh Live Release, Policy & Bảo Mật | [`docs/verify_pages_release_76b0e21.log`](docs/verify_pages_release_76b0e21.log), [`docs/verify_policy_links_76b0e21.log`](docs/verify_policy_links_76b0e21.log), [`docs/live_security_probes_76b0e21.log`](docs/live_security_probes_76b0e21.log), [`docs/golive_wallet_probes_76b0e21.log`](docs/golive_wallet_probes_76b0e21.log) | `verify-pages-release.mjs 76b0e21`, `verify-policy-links.mjs --expected-sha=76b0e21`, `run-live-security-probes.mjs 76b0e21`, probe đọc chỉ đọc Ví Sàn & D1 (`G1..G9`) |
| Trình Duyệt Headless Chrome CDP (Dự phòng `GEMINI.md §1`) | [`docs/browser_qa_golive_76b0e21.log`](docs/browser_qa_golive_76b0e21.log), [`docs/visual_evidence/go_live_wallet_switch_12_12/`](docs/visual_evidence/go_live_wallet_switch_12_12/) | Headless Chrome CDP (`chrome-devtools` MCP không gắn trong phiên worker) kiểm `/`, `/en/` (`1366×768` + `F5` & `390×844`) và `/seller`, `/en/seller` (`1366×768`) + `6` ảnh WebP `<= 350 KB` |

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ [`docs/release_metrics_76b0e21.json`](docs/release_metrics_76b0e21.json) & Log Live)

- **10-Gate Clean-Worktree (`10/10` PASS, `0` skipped, `DIRTY_FILES=0`)**:
  - `tscPass1 = 0`, **`tscPass2 = 1,543 <= 1,543`** (`delta = -58` so với mốc `1,601`, `delta = -7` so với `cedaf50` `1,550`, `perFileDiffZeroPassed = true`, `checkedChangedTsFiles = 114` trên dải `cedaf50..76b0e21`, `canRatchetDown = false`).
  - `check:rule10 = 0` (`TOTAL_VIOLATIONS=0`), `check:i18n = 0`, `check:locale-parity = 0` (`6,050/6,050 × 6` ngôn ngữ: `vi, en, zh, lo, th, ru`), `check:report-integrity = 0`.
  - **`leanMatchesDeployExact = true`** (SHA-256 `2,597/2,597` tệp khớp tuyệt đối `43489e032f7d86ec22714b5e7212c4ea2c364ea3d00b3e55a2013e38f4c46239`):
    - `_worker.js = 8,034,417 B / 7.66 MiB` (`<= 10 MiB`, giảm từ `8.30 MiB` trên `cedaf50`)
    - `AdminApp-BFFpDWdb.js = 263,195 B / 257.03 KiB` (`< 600 KiB`, dư `342.97 KiB`)
    - `index-BWM7TUFN.js = 171,976 B / 167.95 KiB`
    - `th-CnJJ_WKc.js = 609,072 B / 594.80 KiB` (`< 650 KB`), `lo-3Ubo8XaP.js = 583,146 B / 569.48 KiB`, `ru-BAgZV1st.js = 503,341 B / 491.54 KiB`, `locale-vi-LF8BSzW9.js = 347,511 B / 339.37 KiB`, `locale-en-D_ETAm59.js = 291,185 B / 284.36 KiB`, `zh-D-Z2Lx16.js = 287,552 B / 280.81 KiB`
    - `dist = 2,597` files / `78,010,683 B` / `74.40 MiB`.
  - **`npm test` `77/77` bộ PASS (`431 ✅ + 22 ✓ = 453` pass markers, `0` failed; Suite `#77` `10/10`)**, `cartRiskBrowser = PASS`, `utf8LogGuard` PASS (`checked=236, failed=0` verify; `checked=244, failed=0` tại [`docs/log_hygiene_76b0e21.log`](docs/log_hygiene_76b0e21.log)).
- **D1 `90/90` & Dual-Pages Deploy (`DIRTY_PRE=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`)**:
  - `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=90`, `has_0090=true`, `has_0090_state=true`).
  - `universal-mall-shop`: `https://dc52f8fa.universal-mall-shop.pages.dev` (`DEPLOY_SHOP_UPLOADED=0` trùng khớp manifest); `admin-universal-mall`: `https://0a56fbd9.admin-universal-mall.pages.dev` (`DEPLOY_ADMIN_UPLOADED=0`).
- **Live Verification & Headless Chrome CDP**:
  - [`docs/verify_pages_release_76b0e21.log`](docs/verify_pages_release_76b0e21.log): `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=76b0e21`, `shop_d1_ms: 0–7 ms`, `admin_d1_ms: 0–7 ms`, queue worker `200`.
  - [`docs/verify_policy_links_76b0e21.log`](docs/verify_policy_links_76b0e21.log): `36/36 routes HTTP 200 OK`, `/sitemap.xml 14/14`, Anti-Fake MOIT `0`.
  - Live HTTP Security Probes ([`docs/live_security_probes_76b0e21.log`](docs/live_security_probes_76b0e21.log)): **`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`** (bao gồm `P7_SELLER_PAY_DEBT_AUTH` trả `401`).
  - Go-Live Wallet & D1 Live Read-Only Probes ([`docs/golive_wallet_probes_76b0e21.log`](docs/golive_wallet_probes_76b0e21.log)): **`PROBES_PASSED=9/9`, `GOLIVE_PROBES_EXIT=0`**:
    - `/api/brand`: `features.platform_wallet_enabled = false`, `X-Build-Id=76b0e21`.
    - `/api/seller/portal-config`: `portal_config.platform_wallet_enabled = false`, `highlights.direct_sepay_fee_pct = 0`.
    - `/api/sync-lite`: `features.platform_wallet_enabled = false`.
    - `/api/deal-hunter/config`: `core_cashback = false`, `4` cơ chế còn lại (`internal_shop_match`, `cross_platform_compare`, `hidden_vouchers`, `video_live_deals`) đều `true`.
    - `/api/missions`: `0` nhiệm vụ `WALLET_BALANCE`; `/sitemap.xml`: HTTP `200` (`locCount=95`, có `/gian-hang/`, `/store?pkg=`, `/san-gia` & `6` locale); SSR `/` & `/en/`: có `window.__WCG_FEATURES__={"platformWalletEnabled":false}`.
    - Endpoint bị khóa/auth-first: `/api/orders/create=503`, `/api/orders/create-qr=503`, `/api/seller-orders=503`, `/api/seller/sepay/pay-debt=401`, `/api/telegram/seller-link=401`, `/api/sponsored/purchase=401`, `/api/sponsored/bids=401`.
    - D1 Live `47webdanganh`: `active_sellers = 4`, `Pine Game Store` (`sel_1796908804351_w5l85`) `ACTIVE` (`expires_at = NULL`, `is_auto_provisioned = 0`), sản phẩm `"Test"` (`sprod_1796904711186_hy6mi`) `APPROVED`, `platform_wallet_enabled = false`, `migrations_total = 90`.
  - Headless Chrome CDP Fallback (`GEMINI.md §1`, `docs/browser_qa_golive_76b0e21.log`): **`6/6 PASS` (`CDP1..CDP6`)** trên `/`, `/en/` (`1366×768` + `F5` & Mobile `390×844`) và `/seller`, `/en/seller` (`1366×768`) với `walletBtns = 0`, `platformWalletEnabled = false`, `overflowPx = 0`, `broken = 0`, `consoleErrors = 0`, `badResponses = 0`; `6` ảnh WebP lưu tại [`docs/visual_evidence/go_live_wallet_switch_12_12/`](docs/visual_evidence/go_live_wallet_switch_12_12/) (`66.16 KiB`, `61.37 KiB`, `35.28 KiB`, `32.44 KiB`, `44.66 KiB`, `41.11 KiB`, mọi ảnh `<= 350 KB`).

---

## 5. Checklist Go-Live Ngoài Mã Nguồn (Dành Cho Chủ Sở Hữu)

Các hạng mục cấu hình Cloudflare Secrets / Dashboard bên ngoài repository không thuộc phạm vi AI tự đặt:
1. **`RESEND_API_KEY` & `EMAIL_FROM`**: Thiết lập trong Cloudflare Pages Secrets cho cả `universal-mall-shop` và `admin-universal-mall` (hoặc cấu hình trong Admin → `wcg_email_provider_config_v1`) để kích hoạt gửi email OTP đặt lại mật khẩu / xác minh email thật qua `email_service.ts`.
2. **`TURNSTILE_SECRET_KEY` & `VITE_TURNSTILE_SITE_KEY`**: Xác nhận cặp khóa Cloudflare Turnstile production khớp domain thực tế trước khi bật `ADMIN_TURNSTILE_ENABLED=true` / `GUEST_TURNSTILE_ENABLED=true`.
3. **`VITE_GOOGLE_CLIENT_ID`**: Xác nhận Google OAuth Client ID & Authorized Origins đã khai báo đủ `https://universal-mall-shop.pages.dev` và `https://admin-universal-mall.pages.dev`.
4. **Quy trình Bật/Tắt lại Ví Sàn khi sẵn sàng vận hành**: Đăng nhập tài khoản **`SUPER_ADMIN`** tại `admin-universal-mall.pages.dev` → cấu hình Ví Sàn (hoặc API `PUT /api/admin/seller-config` trường `platform_wallet_enabled: true`). Thay đổi có hiệu lực tức thời, tự động làm mới `CatalogEpoch` và `GET /api/brand` mà **không cần deploy lại code**.

---

## 6. Commit ID & Lệnh Khôi Phục (`Rollback`)

- **Chuỗi Commit Code Trong Đợt (`5` commit)**:
  - `e6a5fa7`: `feat(golive): harden login Turnstile, unify email_service, DORMANT->TRIAL, worker -710KB, sitemap & CI`
  - `abbcea2`: `feat(ui): hide Platform Wallet when OFF across 3 portals, fix checkout/COD & 6-locale parity`
  - `b404318`: `feat(wallet-gate): add Fail-Closed platform wallet kill-switch and lock 8 Core couplings`
  - `bbef413`: `feat(golive-wallet): integrate seams, Suite #77 T1-T10 & ratchet TSC 1550->1543`
  - **`76b0e21` (Build/Deploy Target — `76b0e21f0589c507bb1818b8ded6e904a61811ef`)**: `fix(wallet-gate): require auth before wallet kill-switch on pay-debt and seller-link`
- **Commit Docs & Bằng Chứng**: Được tạo sau báo cáo bằng thông điệp `[skip ci]` (xem `git log -n 1 --oneline docs/bao_cao_go_live_va_cong_tac_vi_san_12_12.md`).
- **Lệnh Rollback an toàn**:
  ```powershell
  # Hoàn nguyên sạch toàn bộ chuỗi commit code Go-Live về trước đợt (cedaf50) mà không dùng git reset --hard:
  git revert --no-commit 76b0e21 bbef413 b404318 abbcea2 e6a5fa7
  git commit -m "revert(golive): rollback platform wallet kill-switch and go-live readiness"
  ```
- **Rollback cấu hình Ví Sàn qua Admin (`SUPER_ADMIN`)**: Bật/tắt trực tiếp `platform_wallet_enabled` trong cấu hình sàn trên Admin Portal (không cần rollback migration DDL vì `0090` chỉ cập nhật cờ JSON idempotent tại `wcg_marketplace_config_v1`).
