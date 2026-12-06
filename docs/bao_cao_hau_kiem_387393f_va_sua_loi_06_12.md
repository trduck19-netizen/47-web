# Báo Cáo Hậu Kiểm Đợt `387393f` / `b8f7b2d` & Phát Hành Bản Sửa Lỗi `5b082f0` — Universal Mall (06/12/2026)

> **Phạm vi tuyệt đối**: Chỉ tác động trong **Universal Mall** (`universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, D1 `47webdanganh`).
> - **`0` migration D1 mới** (`schema_migrations = 79/79`).
> - **`0` chỉnh sửa hoặc truy vấn** trên `apps/scamer/**` hay các bảng Scamer.
> - **Giữ nguyên** khóa D1 `key_system_master`, giữ nguyên **TẮT** toàn bộ **7 cờ tính năng hàng số** & **3 công tắc P2P Pilot** trên live (`0` POST tới `/api/admin/peer-market/config` trên production), giữ nguyên nhóm §6 chờ chủ sở hữu (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 `7403`, `tomar@synqp.com`).
> - **`K2` theo lựa chọn `A`**: Chỉ chạy xem trước `--dry-run` (`mutations_executed = 0` trên D1 live).

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause)

1. **`Muse P1` — Lưu cấu hình P2P thiếu đường ghi nghiêm ngặt & OCC chống ghi đè**:
   - `updatePeerMarketConfig` tại `functions/services/peer_trade_service.ts:705` trước đây gọi `setSettingD1()`, vốn bắt và nuốt lỗi ghi D1, không có cơ chế kiểm soát phiên bản lạc quan (`config_version` / CAS so khớp giá trị gốc) giữa nhiều tab Admin, không phân tách giữa lỗi ghi (`500`), ghi xong nhưng truy vấn xác nhận lỗi (`503` chưa xác nhận) và xung đột phiên bản (`409`).
   - `PeerMarketModule.tsx` chưa có khóa chặn bấm liên tiếp trong lúc gửi lưu/kiểm tra lại và chưa có nút **Kiểm tra lại từ D1** (`0` POST lại) hoặc **Tải bản hiện hành**.
2. **`Koda §3` & `Muse §2` — Xóa toàn bộ giỏ hàng dùng `window.confirm`, DELETE nền & race với `syncWithServer`**:
   - `CartDrawerModal.tsx` dùng hộp thoại `window.confirm` gốc trình duyệt.
   - `cartService.ts:263` xóa `localStorage` trước, bắn sự kiện về `0` rồi gửi `DELETE /api/cart` nền mà không chờ kết quả hay báo lỗi khi D1 từ chối; đồng thời `syncWithServer` đến trễ có thể ghi lại món cũ vào `localStorage` và `syncCartForUser` (`functions/services/cart_service.ts:165`) có thể gộp lại món cũ vào D1.
3. **`Koda §1` & `Muse §3` — Viền focus sau đóng đăng nhập bằng chuột `X` & lỗi nguồn ngôn ngữ / race `popstate` Back/Forward**:
   - Đóng `AuthModal` bằng chuột `X` không kích `:focus-visible` của trình duyệt nên nút `desktop-buy` / `reviews` / `mobile-buy` có computed `outline: none` dù đang giữ `document.activeElement`; đồng thời class `transition-all` của nút gây chuyển dần màu/độ rộng ở khung đầu tiên và effect cleanup cũ của `ProductDetailModal.tsx` gỡ thuộc tính focus ring ngay khi `onRestoreFocusApplied()` tiêu thụ `restoreFocusRequest`.
   - Khi kiểm live Back/Forward thực trên `6dbd180` từ `/en/bao-mat` về `/dieu-khoan`, `App.tsx` chạy `history.replaceState` bằng `language='en'` cũ trước khi `LanguageContext` xử lý `popstate` (vì listener cũ đăng ký lại theo `[language]`), làm URL bị viết ngược thành `/en/dieu-khoan`.
   - `getProductPackages`/`groupStoreProductsByGame`/`formatCore` cần nhận `language` tường minh từ nguồn UI mà không đặt `translate="no"` toàn cục trên `<html>` hay `<meta name="google" content="notranslate">`.
4. **`Koda §4` & `Muse §4` — Chuẩn hóa bằng chứng fixture vs live, baseline theo file & 1 đường phát hành**:
   - Cần tách bạch số liệu synthetic của fixture `A7` (`0 / 15.000 / 80.000 Core`) khỏi số liệu live UI/API, tách rõ số file UTF-8 của thư mục kiểm thử (`9`) với thư mục `docs/` (`65`), kiểm định Suite #48 trên DDL D1 thật (`schema/d1_prod_schema.sql`), và bảo đảm chỉ 1 đường upload Pages cho mỗi SHA.

---

## 2. Các Tệp Đã Sửa

| Nhóm | Commit | Tệp thay đổi |
|---|---|---|
| **P1 — P2P Strict Write, OCC/CAS & 5-Outcome Admin UI** | `2a77637` | `functions/services/d1_service.ts`, `functions/services/peer_trade_service.ts`, `functions/api/admin/peer-market/[[path]].ts`, `src/admin/utils/peerMarketAdminState.ts`, `src/admin/modules/PeerMarketModule.tsx`, `src/locales/vi.json`, `src/locales/en.json` |
| **Cart Clear Server-Verified + Anti-Race Sync Guard** | `d9369ad` | `functions/services/cart_service.ts`, `functions/api/cart/index.ts`, `functions/api/cart/sync.ts`, `src/services/cartService.ts`, `src/components/cart/CartDrawerModal.tsx`, `src/locales/vi.json`, `src/locales/en.json` |
| **Post-Auth Focus Ring & Source i18n (No Global `translate="no"`)** | `4a6058b`, `6dbd180` | `src/utils/authReturnContext.ts`, `src/components/ui/AccessibleModalShell.tsx`, `src/components/ProductDetailModal.tsx`, `src/index.css`, `src/context/LanguageContext.tsx`, `src/App.tsx`, `src/components/LanguageSelector.tsx`, `src/utils/productPackageUtils.ts`, `src/components/StoreView.tsx`, `src/components/mall/UniversalMallView.tsx` |
| **Real Back/Forward `popstate` Race Fix** | `5b082f0` | `src/context/LanguageContext.tsx`, `src/App.tsx` |
| **Suite #48 (Real D1 Schema) & Evidence Harnesses** | `6dbd180`, `5b082f0`, commit tài liệu | `scripts/tests/test_post_387393f_handoff_fixes.ts`, `package.json`, `scripts/tests/fixtures/post-a199188-browser-fixture.tsx`, `scripts/verify-visual-cdp.mjs`, `scripts/extract-release-metrics.mjs` |

---

## 3. Kiểm Thử Đã Chạy

1. **8 Cổng Phát Hành Clean-Worktree (`scripts/run-release-verification.mjs --clean-worktree` trên `5b082f0`)**:
   - `tsc Pass 1` (`tsconfig.homepage.json`), `tsc Pass 2` (toàn repo kèm `Per-File Diff-Zero` & `Auto-Ratchet` đối chiếu `scripts/tsc-baseline.json`), `check:rule10`, `check:i18n`, `check:lean`, `npm test` (`48/48` bộ, gồm Suite #48 `test:post-387393f-handoff` chạy trên `createProdSchemaD1Harness()` nạp trực tiếp `schema/d1_prod_schema.sql`), `test:cart-risk-browser` (Chrome VI & EN), và `UTF-8 Log Guard`.
2. **Chrome CDP Fixture (`scripts/verify-visual-cdp.mjs --fixture`)**:
   - P1 Admin VI & EN ở `1280×720` (`overflowPx = 0`): cấu hình lỗi khóa Lưu (`0` POST), lỗi ghi `500` giữ nháp `36h` & D1 giữ `24h`, rớt mạng (`offline: true`) + bấm 3 lần liên tiếp gửi đúng `1` POST, `503 unverified` → bấm **Re-check from D1** nhận ra `36h` với `0` POST trùng, `409 conflict` chặn tab cũ đè công tắc của tab khác, phân tách `403` & `400`, reload giữ nguyên trạng thái.
   - Giỏ hàng khách & tài khoản fixture: hủy xác nhận nội bộ (0 `window.confirm`), xóa thành công + reload `0`, `DELETE 500` giữ nguyên món + hiện banner lỗi, phản hồi sync đến trễ bị hủy + reload `0`.
   - Focus ring `X`-close vs `Escape` trên `desktop-buy`, `reviews`, `mobile-buy`, click rất nhanh trong modal mới được tôn trọng ngay lập tức, đăng nhập thành công (đã mua / chưa mua), retry khi reviews `500`, chuyển ngôn ngữ ngay khi modal đang mở, giữ nguyên tên riêng shop & Back/Forward `popstate`.
3. **Hậu Kiểm Live Chỉ Đọc Trên Production `5b082f0`**:
   - `verify-pages-release.mjs 5b082f0`, `verify-policy-links.mjs`, `audit-public-test-artifacts.mjs`, kiểm cờ `/api/digital/features` & `/api/peer-market/config`, `update-real-products-descriptions.mjs --dry-run` (`K2` lựa chọn `A`), và `verify-visual-cdp.mjs --live --sha=5b082f0`.

---

## 4. Kết Quả Thực Tế Đã Kiểm Chứng (Trích Xuất Tự Động Từ [`docs/release_metrics_5b082f0.json`](release_metrics_5b082f0.json))

### 4.1. Cổng 8-Gate Clean-Worktree & Baseline TypeScript (`SHA = 5b082f0`)
- **Trạng thái cổng**: **`8/8` PASS (`0` skipped, `dirtyFiles = 0`, `cleanWorktree = true`)**, chạy từ `2026-12-06T08:36:15.605Z` đến `2026-12-06T08:40:33.120Z` ([`release_verification_summary.json`](release_verification_summary.json)).
- **TypeScript & Per-File Diff-Zero**:
  - `tscPass1Exit = 0` ([`tsc_check_success.log`](tsc_check_success.log)).
  - `tscPass2Errors = 1,601` (`baselineCurrent = 1,601`, `delta = 0`, `tscPass2RawExit = 2`, [`tsc_full_check.log`](tsc_full_check.log)).
  - `perFileRatchet`: `effectiveMaxTotal = 1601`, `totalCeilingPassed = true`, `checkedChangedTsFiles = 2`, **`perFileDiffZeroPassed = true`**, `perFileRegressions = []`, `ratchetGatePassed = true`.
- **Bảo mật, i18n, Bộ test & Lean Guard**:
  - `check:rule10` = `exit 0` ([`rule10_secrets_check.log`](rule10_secrets_check.log)), `check:i18n` = `exit 0` ([`i18n_check.log`](i18n_check.log)).
  - `npm test`: **`48/48` bộ PASS (`204` checkmarks passed, `0` failed)** ([`test_suite_full.log`](test_suite_full.log)); `cartRiskBrowser` PASS ([`cart_risk_browser.log`](cart_risk_browser.log)).
  - **Canonical Lean Metrics (`leanMatchesDeployExact = true`)**:
    - `AdminApp-CllZFTqI.js`: **`608,743 B` (`594.48 KiB < 600 KiB`)**, sha256 `db26a353bb429472...`
    - `_worker.js`: **`7,300,761 B` (`6.96 MiB`)**, sha256 `1a81e7e0f8606164...`
    - `dist/`: **`2,571` tệp (`74,330,923 B` / `70.89 MiB`)**, manifest digest `f36369f16ff1daa62181e583da0afb668da0b53bed8683fb2067df811670be0c`.
- **Phân tách kiểm tra UTF-8 (Muse §4)**:
  - Thư mục log sinh ra trong đợt chạy 8 cổng (`utf8GateScratchCheckedFiles`): **`9` tệp kiểm tra, `0` lỗi (`UTF-8`)** ([`utf8_log_guard.log`](utf8_log_guard.log)).
  - Thư mục `docs/` trước bước upload Pages (`utf8DeployDocsCheckedFiles`): **`65` tệp kiểm tra, `0` lỗi (`UTF-8`)** ([`deploy_all_5b082f0.log`](deploy_all_5b082f0.log)).

### 4.2. Một Đường Phát Hành Duy Nhất Cho SHA `5b082f0`
1. **GitHub Actions CI run `47629162966`** (`5b082f07135ab715a2156a062fac2b77447364fd`):
   - Job `Test & Clean Build` (`146017447914`): **`completed / success`** (12/12 bước PASS).
   - Job `Deploy Cloudflare Pages & Verify X-Build-Id` (`146018238343`): dừng trước bước upload Pages tại cổng D1 CI (`7403`, thuộc §6 chờ chủ sở hữu); cả 2 bước `"Deploy universal-mall-shop"` và `"Deploy admin-universal-mall"` đều `skipped`.
   - Đối chiếu pre-deploy: cả 2 miền live lúc đó vẫn đang phục vụ `X-Build-Id: 6dbd180`.
2. **Triển khai gói verified dist (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`, [`deploy_all_5b082f0.log`](deploy_all_5b082f0.log))**:
   - `DIRTY_PRE = 0`, `DIST_MANIFEST_VERIFIED = true` (`2,571/2,571` tệp), `D1_MIGRATE_VERIFY_EXIT = 0` (`schema_migrations = 79/79`), `DIRTY_WARNINGS = 0`, `DIRTY_POST = 0`, `DEPLOY_ALL_EXIT = 0`.
   - `universal-mall-shop`: `https://90583e9e.universal-mall-shop.pages.dev` (`103` tệp upload).
   - `admin-universal-mall`: `https://4b1084d9.admin-universal-mall.pages.dev` (`103` tệp upload).

### 4.3. Hậu Kiểm Production Live (`5b082f0`) vs Dữ Liệu Fixture (Tách Bạch Theo Muse §4)
- **Số liệu Production Live thực đo (`period = live_point_in_time_readonly`, `locales = vi, en`, `sha = 5b082f0`, `2026-12-06T08:46:54Z–08:52:49Z`)**:
  - [`verify_pages_release_5b082f0.log`](verify_pages_release_5b082f0.log): `X-Build-Id: 5b082f0` trên cả 2 miền, `shop_d1_ms = 7–9 ms [9, 8, 7, 9, 7]`, `admin_d1_ms = 6–7 ms [7, 6, 7, 6, 6]`.
  - [`verify_policy_links_5b082f0.log`](verify_policy_links_5b082f0.log): **`36/36` tuyến chính sách `200 OK`**, `14/14` URL trong `/sitemap.xml`, `0` huy hiệu BCT giả.
  - [`audit_public_test_artifacts_5b082f0.log`](audit_public_test_artifacts_5b082f0.log): **`0`** sản phẩm test công khai.
  - **Cờ Production Live**: `/api/digital/features` xác nhận **7/7 cờ `false`**; `/api/peer-market/config` xác nhận `enabled: false, allow_create: false, platform_fee_vnd: 0, default_hold_hours: 24, default_offer_ttl_hours: 24`.
  - **Live CDP ([`visual_cdp_verify_5b082f0.log`](visual_cdp_verify_5b082f0.log), `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors = []`)**:
    - `liveProductionApiNumbers`: `syncLiteStoreProductsCount = 2`, `guestCartItemCount = 0`, `adminLoginCspPresent = true`.
    - **4 URL EN** (`/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads`): đều `html.lang = "en"`, `hasGlobalTranslateNo = false`, tiêu đề H1 tiếng Anh chuẩn, `overflowPx = 0`; **SPA Back/Forward `popstate`** `/dieu-khoan` ↔ `/en/bao-mat` đạt **`popstateBackForwardSynced = true`**.
    - **Viền focus live trên Shadow Fight 4 VIP & Hiệp Khách Hành VIP**:
      - EN `1366×768` `desktop-buy` đóng bằng chuột `X`: `activeTrigger = "desktop-buy"`, `hasFocusRestoredAttr = true`, `outlineStyle = "solid"`, `outlineColor = "rgb(124, 58, 237)"` khớp chính xác `primaryTokenColor = "rgb(124, 58, 237)"` (`outlineMatchesPrimaryToken = true`).
      - EN `1366×768` `desktop-buy` đóng bằng `Escape`: `outlineStyle = "solid"`, `outlineColor = "rgb(124, 58, 237)"` (`outlineMatchesPrimaryToken = true`).
      - VI `1366×768` `reviews` đóng bằng `X` & EN Mobile `390×844` `mobile-buy` đóng bằng `X`: đều `outlineStyle = "solid"`, `outlineMatchesPrimaryToken = true`.
    - **A6 & M6**: `/vi/store` & `/en/store` khớp `9/9` tab (`1` `Hàng số` / `1` `Digital Goods`, `aria-pressed = true`); huy hiệu shop `Đã xác minh` / `Verified`.
- **Số liệu Synthetic thuộc riêng phần Fixture ([`visual_cdp_fixture_5b082f0.log`](visual_cdp_fixture_5b082f0.log), `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors = []`)**:
  - `a7FixtureSyntheticData` (`fixtureGeneratedData = true`, nguồn `fixture_synthetic_deposits_15k_65k` từ 2 khoản nạp giả lập `15.000` và `65.000` Core trong `verify-visual-cdp.mjs`): `days7Core = 0`, `days14Core = 15000`, `days30Core = 80000`, `cumulativeAllTimeCore = 80000` (KHÔNG phải số nạp ví production live).
  - Toàn bộ ca P1 (`write500`, `networkDropDoubleClickSentExactOnePost`, `unverified503RecheckZeroDuplicatePosts`, `conflict409BlockedStaleOverwrite`, `forbidden403AndValidation400Distinct`, `overflowPxVi1280 = 0`), Giỏ hàng (`guestCancel/Confirm`, `loggedInDelete500`, `loggedInLateSyncDiscarded`) và M5 (`8/8` ca) đều **PASS**.
  - **Danh sách đầy đủ `8` tên kịch bản M5 trong [`visual_cdp_fixture_5b082f0.log`](visual_cdp_fixture_5b082f0.log) (bổ sung minh bạch theo Koda §3)**: `reviews_x_close_vi_1366x768`, `desktop_buy_x_close_en_1366x768`, `desktop_buy_escape_en_1366x768`, `mobile_buy_x_close_en_390x844`, `fast_click_in_new_modal_honored_immediately`, `login_success_purchased_reviews_input`, `login_success_unpurchased_reviews_heading`, `reviews_500_retry_recovery`.

### 4.4. Hiện Trạng `K2` (Lựa Chọn `A` — `--dry-run`, `0` Ghi D1 Live)
- Log [`k2_update_descriptions_06_12_preview.log`](k2_update_descriptions_06_12_preview.log) (`2026-12-06T08:47:01.144Z`, `K2_PREVIEW_EXIT=0`, `mutations_executed = 0`):
  - Đối chiếu trực tiếp trên D1 live `47webdanganh` cho thấy **cả 2 sản phẩm thật** (`sprod_1795767321621_14zva` — Shadow Fight 4 VIP và `sprod_1795767222488_bfar8` — Hiệp Khách Hành VIP) **đều đã có sẵn đoạn mô tả tiếng Việt đầy đủ** đồng bộ trên cả `seller_products`, `store_products` và `wcg_admin_store_products_v4` (snapshot `updated_at: 2026-12-06T07:39:31.143Z`, `wcg_catalog_epoch_v1 = 1796543794195_6c8e`).
  - Do hiện trạng live không còn là chuỗi ngắn `'k'`/`'a'`, lệnh `--dry-run` trả `all_targets_match_expected_state: false` và giữ **`0` lệnh ghi**.
  - **Quy trình bắt buộc nếu chủ sàn duyệt sửa câu chữ ở đợt khác (Muse §4)**: Trước khi chạy `--apply` trên D1 production, phải nghiệm thu đúng đường `wrangler d1 execute --remote --file=...` trên một **D1 remote cô lập** (kiểm tra cả ca rollback khi câu cuối giao dịch lỗi và đường `--retry-cache`).

### 4.5. Bằng Chứng Trực Quan WebP (`docs/visual_evidence/hau_kiem_5b082f0_06_12/`)
| Tệp WebP | Kích thước | Khung nhìn | Nội dung đã xác minh |
|---|---:|---|---|
| [`live_5b082f0_focus_ring_sf4_x_en_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_focus_ring_sf4_x_en_1366x768.webp) | `56.8 KiB` | `1366×768` | Live EN SF4 VIP đóng AuthModal bằng `X`: viền tím `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_5b082f0_focus_ring_sf4_x_en_390x844.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_focus_ring_sf4_x_en_390x844.webp) | `27.7 KiB` | `390×844` | Live EN Mobile đóng `X`: viền tím `--color-primary` quanh `Sign In to Buy (VND 9)` |
| [`live_5b082f0_m5_reviews_vi_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_m5_reviews_vi_1366x768.webp) | `54.9 KiB` | `1366×768` | Live VI Hiệp Khách Hành VIP đóng `X`: viền tím `--color-primary` quanh nút `Đăng nhập` khu đánh giá |
| [`live_5b082f0_a6_store_en.webp`](visual_evidence/hau_kiem_5b082f0_06_12/live_5b082f0_a6_store_en.webp) | `67.1 KiB` | `1366×768` | Live `/en/store` tab `Digital Goods` duy nhất, `aria-pressed="true"` |
| [`fixture_p1_unverified_en_1280x720.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_p1_unverified_en_1280x720.webp) | `57.8 KiB` | `1280×720` | P1 `503 unverified` EN: khóa Save, giữ nháp `36h`, nút `Re-check from D1`, `0px` overflow |
| [`fixture_p1_conflict_vi_1280x720.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_p1_conflict_vi_1280x720.webp) | `57.9 KiB` | `1280×720` | P1 `409 conflict` VI: chặn ghi đè tab cũ, nút `Tải bản hiện hành`, `0px` overflow |
| [`fixture_cart_clear_confirm_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_cart_clear_confirm_1366x768.webp) | `32.2 KiB` | `1366×768` | Xác nhận xóa giỏ nội bộ trong CartDrawerModal (`Hủy` / `Xác nhận xóa`), `0` `window.confirm` |
| [`fixture_m5_desktop_buy_x_en_1366x768.webp`](visual_evidence/hau_kiem_5b082f0_06_12/fixture_m5_desktop_buy_x_en_1366x768.webp) | `32.5 KiB` | `1366×768` | Fixture M5 đóng `X` trên `desktop-buy` EN với viền focus khớp `--color-primary` |

---

## 5. Mã Commit (Commit IDs)

- `2a77637` — P1 P2P strict CAS write, `config_version` OCC & 5-outcome Admin UI recovery
- `d9369ad` — Server-verified cart clear-all + client/server D1 anti-race sync guard
- `4a6058b` — Scoped post-auth focus ring (`X`/Escape) & source i18n fixes (zero global `translate="no"`)
- `6dbd180` — Suite #48 on real D1 schema, CDP fixture/live harness & unlayered focus-ring polish
- `5b082f0` — **Production live SHA** (real SPA Back/Forward `popstate` race fix in `LanguageContext.tsx` & `App.tsx`)

---

## 6. Lệnh Khôi Phục (Rollback)

```bash
# Khôi phục an toàn bằng git revert (không dùng reset --hard)
git revert --no-commit 5b082f0 6dbd180 4a6058b d9369ad 2a77637
git commit -m "revert: rollback post-387393f handoff fixes to b8f7b2d"
# Sau đó chạy lại 8-gate clean-worktree và deploy gói verified dist lên cả 2 Pages
```
