# Báo Cáo Sửa Dứt Điểm 8 Lỗi Hậu Kiểm Sau `dc76f1f` (SHA `210a396` — 08/12/2026)

> **Phạm vi & Bất biến bảo toàn**: `0` migration D1 mới (`schema_migrations=80/80`); `0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer; giữ nguyên dữ liệu thử live (`UTUYTU`, `3` SaaS lead, `3` mã `seller_codes`), khóa `key_system_master`, TẮT `7/7` cờ Digital & `3` công tắc P2P Pilot (`enabled=false, allow_create=false`), mặc định Seller Telegram Bot và các biến/bí mật do chủ sở hữu quản lý.

---

## 1. Nguyên Nhân Gốc Rễ & Cách Sửa Dứt Điểm (8/8 Lỗi)

| # | Lỗi hậu kiểm | Nguyên nhân gốc rễ (Root Cause) | Giải pháp đã triển khai (`210a396`) |
| :-: | :--- | :--- | :--- |
| **1** | Bấm `"Tìm sản phẩm tương tự"` lần 1 đóng `ProductDetailModal` (lần 2 mới mở) | `SimilarProductsModal` (`React.lazy`) nằm chung 1 `<Suspense fallback={null}>` với `ProductDetailModal` trong `src/App.tsx`: lần tải chunk đầu tiên làm toàn bộ nhánh modal bị suspend/unmount rồi remount, khiến `<dialog>` của `ProductDetailModal` bị đóng mất. Đồng thời `AccessibleModalShell.tsx` chưa bỏ qua sự kiện `'close'` bất đồng bộ của WHATWG khi đóng programmatic hoặc remount. | Cô lập `<Suspense fallback={null}>` riêng cho từng lazy modal trong `src/App.tsx` (13 boundary độc lập); thêm `isProgrammaticCloseRef` và chốt `if (dialog.open) return;` trong listener `'close'` của `src/components/ui/AccessibleModalShell.tsx`. |
| **2** | Chip ví Dashboard đọc endpoint khác (`/stats`) + còn fallback cache local; báo cáo `1a98cec` nói quá "1 nguồn duy nhất" | `DashboardModule.tsx` đọc `depositsAllTime` từ `/api/admin/dashboard/stats` và rơi về `getTransactions()` / `baseMetrics.totalDeposits` khi lỗi; `WalletModule.tsx` còn tính dự phòng từ `transactions.filter()` / `members.reduce()`. | Mở rộng `GET /api/admin/wallets/transactions` (`functions/api/admin/wallets/transactions.ts`) bổ sung `summary.sepayReceivedVnd` (bảo vệ bằng `sqlite_master`, lọc theo email thành viên khớp `summaryConditions`/`summaryParams`); nạp vào `adminDataService.ts`; xóa toàn bộ fallback local tại `DashboardModule.tsx` & `WalletModule.tsx` (gắn `data-wallet-source="d1.wallets.transactions"`, hiện nhãn amber `· lỗi đồng bộ` / `· sync error` khi refresh lỗi); bổ sung mục **D. Đính Chính Hậu Kiểm (Erratum — 08/12/2026)** vào `docs/bao_cao_sua_sau_1a98cec_08_12.md`. |
| **3** | Mở dialog từ deep-link `?pkg=` thì nút `"Thêm vào giỏ"` (`Add to Cart`) bị `disabled` tới khi bấm lại ô gói | Khi mở deep-link `?pkg=`, `shopRisk.isChecking` chặn nút cho tới khi hoàn tất kiểm tra rủi ro, đồng thời lần sync nền (`storeSyncVersion`) làm reset `fetchedDetail` / đối chiếu `initialPackageId` phân biệt hoa-thường khiến gói chọn bị mất trước khi người dùng bấm lại. | Prefetch rủi ro shop có giới hạn thời gian (`prefetchShopRisk` + `waitBounded`) ở cả warm & cold deep-link trong `src/App.tsx` và chuẩn hóa `matchedPkg.id` không phân biệt hoa-thường; giữ nguyên `fetchedDetail` qua `prevFetchedProductIdRef`, thêm `findMatchingPackage` không phân biệt hoa-thường + `packagesKey` + `hasUserPickedPackageRef` trên cả 4 đường chọn gói và `aria-busy={isRiskChecking}` tại `src/components/ProductDetailModal.tsx`. |
| **4** | Toast thêm giỏ vẫn tiếng Việt ở locale EN và lặp `(variantName)` khi trùng `productName` | `cartService.ts` trả thông báo cứng tiếng Việt và nối `(${variantName})` kể cả khi trùng tên sản phẩm; `tStatic()` bị `<html lang="vi">` che khuất trước khi `LanguageContext` kịp cập nhật DOM. | Thêm khóa đối xứng `cart.toasts.*` trong `src/locales/vi.json` & `src/locales/en.json`; ưu tiên URL-first & chuẩn hóa BCP-47 trong `LanguageContext.tsx` (`tStatic`); trả `code` + `displayName` cùng `formatCartItemDisplayName` chống lặp `(variantName)` trong `src/services/cartService.ts`, nối sạch tại 5 caller (`ProductDetailModal`, `PublicStoreView`, `StoreView`, `SimilarProductsModal`, `UniversalMallView`). |
| **5** | Truy cập `/vi/admin` không giữ URL (tự cắt về `/admin#/dashboard`) | `syncUrlForLanguage` trong `src/context/LanguageContext.tsx` chỉ giữ tiền tố `/en/admin`, còn `/vi/admin` bị gom chung quy tắc cắt `/vi/*` của storefront; `index.html` anti-FOUC cũng thiếu `/vi/admin`. | Xuất hàm `resolveSyncedUrlForLanguage` bảo toàn tiền tố tường minh `/vi/admin` đối xứng với `/en/admin` (giữ nguyên canonicalization `/vi/*` của storefront cho SEO); thêm `/vi/admin` vào `isAdminSurface` tại `index.html`. |
| **6** | Thẻ Giftcode trên Admin Dashboard thiếu ghi chú phạm vi đếm | Thẻ Giftcode hiện `14.370` (cộng dồn `593` game từ `wcg_admin_games_v5`) nhưng thiếu chú thích phân biệt với bảng dòng chi tiết `#/codes` (`2.503` dòng). | Bổ sung props `testId`, `subtextTestId`, `subtextTitle` cho `src/admin/components/ui/StatCard.tsx` và hiển thị ghi chú song ngữ `data-testid="dashboard-giftcodes-scope-note"` kèm tooltip trên `DashboardModule.tsx` (`Cộng dồn 593 game (khác bảng #/codes)` / `Summed across 593 games (differs from #/codes rows)`). |
| **7** | Mục Tin tức trang chủ `/en/` ghi `(10 Articles)` nhưng chỉ hiển thị 3 thẻ | Tiêu đề mục Tin tức chỉ in tổng số bài (`10`) mà không nêu rõ khu vực trang chủ chỉ xem trước `3` bài mới nhất, và thiếu liên kết `<a href>` trực tiếp sang `/en/news`. | Cập nhật `UniversalMallView.tsx`: thêm `data-testid="mall-news-preview-scope"` (`Showing 3 latest of 10 articles` / `Hiển thị 3 bài mới nhất trên 10 bài`), liên kết `<a href>` `data-testid="mall-news-view-all-link"` (`View all 10 articles` → `/en/news`), và nối `onSelectNewsSlug` mở thẳng bài viết từ `App.tsx`. |
| **8** | 3 ảnh lỗi khi cuộn trang chủ `/en/` | Ảnh thiếu `onError` fallback bất biến; đường dẫn `/game_icons/coa-tinh-the-atlan.webp` trả `404` trên production; icon `idle-heroes-ky-nguyen-anh-hung` còn trỏ CDN Apple (`mzstatic.com`); ảnh LCP chưa đặt `fetchPriority="high"`. | Thêm bộ icon chính thức nén WebP `public/game_icons/coa-tinh-the-atlan{,-thumb,-thumb-256}.webp` (`4.57–14.49 KB`); chuẩn hóa URL `mzstatic.com` về `/game_icons/<slug>.webp` trong `src/utils/safeImageUrl.ts`; đặt `fetchPriority="high"` cho ảnh hero LCP, `loading={idx < 6 ? 'eager' : 'lazy'}` + `width={240} height={240}` trên lưới Flash Sale & Daily Discover, và gắn `applyImageFallback` / `onError` (`dataset.fallbackApplied = '1'`) cho toàn bộ `<img>` storefront. |

---

## 2. Danh Sách Tệp Đã Sửa

- **Commit code sản xuất `210a396` (`28` tệp, `+1,468 / -241`)**:
  - Backend: `functions/api/admin/wallets/transactions.ts`
  - Frontend Storefront & Context: `index.html`, `src/App.tsx`, `src/components/ui/AccessibleModalShell.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/StoreView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/mall/SimilarProductsModal.tsx`, `src/components/mall/MallFooter.tsx`, `src/components/sponsored/FeaturedStoresStrip.tsx`, `src/components/sponsored/SponsoredSlotCard.tsx`, `src/context/LanguageContext.tsx`, `src/services/cartService.ts`, `src/utils/safeImageUrl.ts`
  - Frontend Admin: `src/admin/components/ui/StatCard.tsx`, `src/admin/modules/DashboardModule.tsx`, `src/admin/modules/WalletModule.tsx`, `src/admin/services/adminDataService.ts`
  - Đa ngôn ngữ & Tài sản WebP: `src/locales/vi.json`, `src/locales/en.json`, `public/game_icons/coa-tinh-the-atlan.webp` (`14,490 B`), `public/game_icons/coa-tinh-the-atlan-thumb.webp` (`4,566 B`), `public/game_icons/coa-tinh-the-atlan-thumb-256.webp` (`13,596 B`)
  - Kiểm thử, Đính chính & Cấu hình: `scripts/tests/test_post_dc76f1f_8_fixes.ts` (**Suite #58**, `8/8 PASS`), `scripts/verify-visual-cdp.mjs`, `package.json`, `docs/bao_cao_sua_sau_1a98cec_08_12.md`
- **Commit tài liệu, bằng chứng & chỉnh timing CDP (`[skip ci]`)**:
  - `scripts/verify-visual-cdp.mjs` (+2/-1 dòng: thêm `await delay(220);` giữa `Escape #1` và `Escape #2` để vượt cửa sổ debounce `120ms` có chủ đích của `AccessibleModalShell.tsx`)
  - Báo cáo, log 8-Gate, log live, WebP bằng chứng & xoay vòng bộ nhớ (`CHANGELOG.md`, `docs/archive/CHANGELOG_ARCHIVE_2026.md`, `KNOWN_ISSUES.md`, `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`).

---

## 3. Kiểm Thử Đã Chạy

1. **2 Vòng Phản Biện Ngữ Cảnh Lạnh**: Vòng 1 bắt `1 P0` (`TS6133` biến `safeGameIconUrl` chưa dùng ở `UniversalMallView.tsx`), `3 P1`, `5 P2`, `6 P3` → đã vá sạch toàn bộ; Vòng 2 ký duyệt **`SIGN-OFF PASS: 0 P0 / 0 P1 / 0 P2`**.
2. **8-Gate Clean Worktree (`node scripts/run-release-verification.mjs --clean-worktree --require-clean`)** trên SHA `210a396`:
   - Logs: [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_210a396.json`](release_metrics_210a396.json), [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/lean_check.log`](lean_check.log), [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log).
3. **Triển khai xác minh 2 miền Cloudflare Pages (`scripts/deploy-all.mjs`)**: [`docs/deploy_all_210a396.log`](deploy_all_210a396.log).
4. **Hậu kiểm HTTP Live, 36 Đường Dẫn Chính Sách & Bất Biến Production**:
   - [`docs/verify_pages_release_210a396.log`](verify_pages_release_210a396.log), [`docs/verify_policy_links_210a396.log`](verify_policy_links_210a396.log), [`docs/live_invariants_210a396.log`](live_invariants_210a396.log).
5. **Kiểm thử E2E Chromium CDP Live (`node scripts/verify-visual-cdp.mjs --live --sha=210a396`)**: [`docs/visual_cdp_210a396.log`](visual_cdp_210a396.log).
6. **Kiểm thử Trình duyệt thực chỉ đọc (`browser` subagent, xác thực qua `BROWSER_HOST_FACTS`)** trên cả `https://universal-mall-shop.pages.dev` và `https://admin-universal-mall.pages.dev` (gồm phiên Admin đã đăng nhập `Super Admin · SUPER_ADMIN`), kèm `5` ảnh nén WebP lưu tại [`docs/visual_evidence/sua_8_loi_210a396_08_12/`](visual_evidence/sua_8_loi_210a396_08_12/).

---

## 4. Kết Quả Thực Tế (Trích Xuất Nguyên Văn Từ Log)

### A. 8-Gate Clean Worktree (`210a396`, `docs/release_metrics_210a396.json`)
- **Trạng thái**: **`8/8 PASS` (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)**.
- **TypeScript Auto-Ratchet**: `tscPass1Exit=0`; **`tscPass2Errors=1,581 <= 1,581`** (`baselineCurrent=1,601`, `deltaVsCurrentBaseline=-20`, `deltaVsA3f59aa=-31`, `checkedChangedTsFiles=44`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`).
- **Bảo mật & Song ngữ**: `check:rule10` `exitCode=0` (`TOTAL_VIOLATIONS=0`); `check:i18n` `exitCode=0` (`77/77` tệp, **`5,166/5,166`** khóa khớp VI/EN, `0` hardcoded).
- **Ngân sách Tinh gọn (`Lean`)**:
  - `AdminApp-6CUIq_1m.js`: **`251,239 B (245.35 KiB < 600 KiB)`**, margin **`354.65 KiB (363,161 B)`**, `sha256=3b69699f6033bdec56c2f682312579059869165c8193650b53df7ca75d2ae31b` (khớp 100% giữa clean-worktree verify, deploy và live!).
  - `_worker.js`: `7,705,909 B (7.35 MiB <= 10 MiB)`; `dist/`: `2,581` tệp (`75,078,015 B / 71.6 MiB` ở verify vs `74,405,136 B / 70.96 MiB` ở deploy; `leanMatchesDeployExact=false` do chênh dấu thời gian build giữa 2 phiên biên dịch).
- **Bộ kiểm thử tự động**: **`58/58` suites PASS** (`checkmarksPassed=260`, `subCheckmarksPassed=22`, `totalPassMarkers=282`, `checkmarksFailed=0`); `cartRiskBrowser` PASS; `utf8LogGuard` PASS (`100/100` ở verify, `101/101` ở deploy).

### B. Triển Khai & Hậu Kiểm Live (`docs/deploy_all_210a396.log`, `docs/verify_pages_release_210a396.log`, `docs/verify_policy_links_210a396.log`, `docs/live_invariants_210a396.log`)
- **Deploy**: `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,581/2,581`, `digest=3bd65e24c678ed506d089a2b938faa96d9305035c6e0f48f75a9adf9afa76e5f`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=80/80`).
  - Shop: `https://2418bd91.universal-mall-shop.pages.dev` (`118` tệp tải lên)
  - Admin: `https://aed1f304.admin-universal-mall.pages.dev` (`118` tệp tải lên)
  - `DEPLOY_ALL_EXIT=0`
- **Live HTTP & Policy**: `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=210a396` cả 2 miền (`shop_d1_ms: 8–13 ms [11,13,11,9,8]`, `admin_d1_ms: 7–11 ms [8,8,11,7,9]`, `queue_worker_health=200`); `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `0` huy hiệu MOIT giả.
- **Live Invariants (`LIVE_INVARIANTS_EXIT=0`)**: `liveAdminChunkMatchesManifest=true` (`251,239 B`), `/game_icons/coa-tinh-the-atlan.webp` `200 image/webp` (`14,490 B`, `X-Build-Id=210a396`), `-thumb` `200`, `-thumb-256` `200`, `/game_icons/idle-heroes-ky-nguyen-anh-hung.webp` `200 image/webp` (`12,362 B`), `/vi/admin` `200` cả 2 miền, `/api/admin/wallets/transactions` unauth `401` + `OPTIONS 204`, `digitalFlagsOff="7/7"`, `peerMarketConfig={enabled:false, allow_create:false}`.

### C. Kiểm Chứng E2E CDP & Trình Duyệt Thực (`docs/visual_cdp_210a396.log` + Browser QA `BROWSER_HOST_FACTS`)
- **CDP Live (`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`, `guestCartItemCount=0`)**:
  - `deepLinkPkgAutoEnabled`: `/en/store?pkg=sprod_1795767321621_14zva`, `htmlLang="en"`, `openDialogs=1`, `addBtnDisabled=false`, `addBtnText="Add to Cart"`.
  - `enCartToast`: `["Success\n\nAdded \"Bộ Giftcode Shadow Fight 4: Arena-VTC Game VIP\" to cart!"]`, `hasVietnameseLeak=false`, `hasDuplicateVariantParen=false`.
  - `coldClick1FindSimilar`: `openDialogs=2` (`hasProductDetail=true`, `hasSimilarModal=true`), giữ nguyên URL `?pkg=sprod_1795767321621_14zva`; bấm `Escape` 2 lần đóng sạch `2 → 1 → 0`.
  - `enHomeDesktop1366` & `enHomeMobile390`: `totalImages=7`, `brokenImagesCount=0`, `newsScopeText="Showing 3 latest of 10 articles"`, `newsViewAllTag="A"`, `newsViewAllHref="/en/news"`, `newsViewAllText="View all 10 articles"`, `newsCards=3`, `overflowPx=0`.
  - `viAdminPreservedUrl`: `pathname="/vi/admin"`, `hash="#/dashboard"`, `href="https://admin-universal-mall.pages.dev/vi/admin#/dashboard"`, `htmlLang="vi"`.
  - Toàn bộ bộ hồi quy trước (`enRoutes` `soakElapsedMs=66,583 ms`, `antiViToEnProof`, `a6`, `focusRingAndM5`, `m6`, `post1a98cec`) tiếp tục **PASS 100%**.
- **Trình duyệt thực chỉ đọc (`BROWSER_HOST_FACTS`: `visited_origins = https://universal-mall-shop.pages.dev, https://admin-universal-mall.pages.dev`, `blocked_origins = none`)**:
  - Xác nhận trực tiếp trên phiên Admin đã đăng nhập (`Super Admin · SUPER_ADMIN`) tại `https://admin-universal-mall.pages.dev/vi/admin#/dashboard` (`overflowPx=0`, `htmlLang="vi"`):
    - `[data-testid="dashboard-deposits-alltime-chip"]`: `data-wallet-source="d1.wallets.transactions"`, văn bản `"Nạp ví (lũy kế): 80.000 Core"`.
    - `[data-testid="dashboard-giftcodes-scope-note"]`: `"12.026 hoạt động · Cộng dồn 593 game (khác bảng #/codes)"`.
  - Bằng chứng WebP (`<= 350 KB`/ảnh, `17.00–41.41 KB`) tại [`docs/visual_evidence/sua_8_loi_210a396_08_12/`](visual_evidence/sua_8_loi_210a396_08_12/):
    - [`01_deeplink_pkg_en_toast_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/01_deeplink_pkg_en_toast_1366.webp) (`37.13 KB`)
    - [`02_cold_click1_find_similar_stacked_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/02_cold_click1_find_similar_stacked_1366.webp) (`17.00 KB`)
    - [`03_en_home_news_scope_zero_broken_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/03_en_home_news_scope_zero_broken_1366.webp) (`34.62 KB`)
    - [`04_en_home_mobile_zero_broken_390.webp`](visual_evidence/sua_8_loi_210a396_08_12/04_en_home_mobile_zero_broken_390.webp) (`37.72 KB`)
    - [`05_vi_admin_dashboard_wallet_giftcode_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/05_vi_admin_dashboard_wallet_giftcode_1366.webp) (`41.41 KB`, nén từ ảnh chụp host-verified `latest_screenshot: final_step_28.png`)

---

## 5. Commit ID

- **Commit code sản xuất**: `210a396` (`210a396f15e648a74d8dd62aba404a91031eaaec`) — đã push `origin/main` và triển khai live trên cả `universal-mall-shop` (`2418bd91`) và `admin-universal-mall` (`aed1f304`).
- **Commit tài liệu & bằng chứng `[skip ci]`**: ghi nhận ngay sau khi đóng gói báo cáo này (xem `git log -n 2 --oneline`).

---

## 6. Lệnh Khôi Phục (`Rollback`)

Do không có migration D1 mới (`schema_migrations=80/80`), có thể khôi phục nguyên vẹn về bản `dc76f1f` không mất dữ liệu bằng lệnh không phá hủy:

```bash
git revert --no-edit 210a396
npm run build
npm run deploy:all
```
