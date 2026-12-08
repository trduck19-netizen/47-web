# Báo Cáo Triển Khai & Hậu Kiểm Khắc Phục Sau Vòng `1a98cec` (`§1`–`§8`) — SHA `5aea0e0`

- **Ngày thực hiện**: `08/12/2026`
- **Release Code SHA**: [`5aea0e0`](https://github.com/trduck19-netizen/47-web/commit/5aea0e031ff93e436d696fdd4e21bd0b99cdc61e) (từ mốc trước `1a98cec` / `d49f469`)
- **Miền triển khai**:
  - Storefront: `https://universal-mall-shop.pages.dev` (Deployment `bde192ac`, `X-Build-Id=5aea0e0`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Deployment `802b04bc`, `X-Build-Id=5aea0e0`)
- **Ranh giới an toàn đã tuân thủ 100% (`Không đụng`)**:
  - `0` migration D1 mới (`schema_migrations total=79/79`).
  - `0` chỉnh sửa/truy vấn `apps/scamer/**` hay các bảng Scamer.
  - `0` sửa mô tả sản phẩm / không chạy `K2 --apply` / không tạo `description_en`.
  - Giữ nguyên TẮT `7/7` cờ tính năng hàng số, giữ nguyên TẮT `3` công tắc P2P Pilot (`enabled=false, allow_create=false`), giữ nguyên `key_system_master` và toàn bộ dữ liệu thử live đang hiển thị theo quyết định chủ sở hữu.
  - Không đụng hạng mục chủ sở hữu (`GEMINI_API_KEY`, `CRON_SECRET`, token CI D1 `7403`, đăng nhập `/dashboard` miền Shop).

---

## 1. Nguyên Nhân Gốc Rễ (Root Cause Theo Từng Hạng Mục `§1`–`§8`)

1. **`§1(a)` & `§1(b)` Đường dẫn không tiền tố `/` bị lệch sang `en` bởi legacy `pine_language='en'` & đếm `22` điều trên `/en/dieu-khoan`**:
   - `LanguageContext.tsx` trước đó cho phép `localStorage['pine_language'] === 'en'` ghi đè đường dẫn không tiền tố `/` (trừ danh sách 20 slug tiếng Việt), khiến người dùng từng mở bản EN trước đây khi quay lại `/` bị đẩy sang tiếng Anh. Đã chuyển sang chiến lược **URL-first** cho tuyến gốc không tiền tố (chỉ dùng `en` khi URL có tiền tố `/en`), tự dọn legacy `pine_language='en'` trên tuyến `/` không tiền tố và hỗ trợ tiền tố tường minh `/vi/admin` (canonicalize về `/admin` sau khi khóa ngôn ngữ `'vi'`).
   - Trên `/en/dieu-khoan`, cả 22 điều đều nằm trong DOM (`tocArticlesCount=22`, `renderedArticlePanelsCount=22`), nhưng mặc định chỉ mở sẵn 2 điều (`01` & `09` qua `hidden="until-found"`). `verify-visual-cdp.mjs` trước đây chưa phân tách rõ `tocArticlesCount` vs `renderedArticlePanelsCount` vs `expandedArticlePanelsCount` vs `visibleHeadingsCount`.
2. **`§2` Nút `"Tìm sản phẩm tương tự"` chỉ lọc tại chỗ & thiếu nút tương tự trong `ProductDetailModal`**:
   - Nút `"Tìm sản phẩm tương tự"` trước đây trên thẻ sản phẩm chỉ gọi lọc danh mục tại chỗ và chưa xuất hiện trên `ProductDetailModal`. Cần 1 hộp thoại Top Layer `<dialog>` (`SimilarProductsModal`) gợi ý theo thứ tự ưu tiên (`cùng game` → `cùng danh mục` → `cùng loại hàng` → `danh mục liên quan`, loại trừ sản phẩm nguồn), mở được từ cả 3 điểm (`UniversalMallView`, `StoreView`, `ProductDetailModal`), thay lịch sử trình duyệt `{ replace: true }` khi đổi sản phẩm từ trong `ProductDetailModal` (giữ `window.history.state` khi deep-link) để bấm `Escape` 1 lần đóng gọn không lặp lịch sử.
3. **`§3` Đồng nhất nguồn dữ liệu Ví D1 SSOT trên `#/wallet` & Dashboard + kiểm tra CORS Admin**:
   - `WalletModule.tsx` trước đó còn giữ luồng `fetchFromCloudflareKV()` và thiếu tổng hợp rõ theo 1 nguồn duy nhất D1 `wallet_transactions` + `members`; `DashboardModule.tsx` dùng số `totalDepositedCore` chưa hiển thị rõ nguồn & liên kết tới `#/wallet`; `functions/api/admin/wallets/transactions.ts` thiếu `OPTIONS` preflight cho `X-Admin-Key`/`X-Tenant-Id`.
4. **`§4` Kiểm toán mã tổng hợp (`synthetic codes`) trên D1 `47webdanganh`**:
   - Sau khi xóa nhánh tự sinh mã giả trong `orders/create.ts` ở vòng `1a98cec`, cần đối chiếu chỉ đọc trực tiếp trên D1 `47webdanganh` để xác nhận có tồn dư mã dạng `^[A-Z0-9]{1,8}-[A-Z0-9]{4}-[A-Z0-9]{4}$` hay đơn hàng nào từng nhận mã tổng hợp hay không.
5. **`§5` Đính chính trích dẫn log trên báo cáo `361421e`**:
   - `docs/bao_cao_sua_sau_d700151_07_12.md` có 1 dòng dẫn chiếu cỡ chunk `AdminApp-C2ZXGeDs.js` và kết quả probe `sync-lite`/`news`/invariants vào `verify_pages_release_361421e.log` trong khi tệp đó không chứa các dòng này. Đã bổ sung tệp log hậu kiểm độc lập [`docs/probe_live_361421e_citations_08_12.log`](probe_live_361421e_citations_08_12.log) và sửa chính xác nguồn trích dẫn trong báo cáo `361421e`.
6. **`§6` Khai thác trọn cache per-seller cho badge giỏ hàng & đồng nhất loại lỗi `useShopRiskCheck`**:
   - Khi nhiều request kiểm tra rủi ro cùng chạy hoặc có lỗi mạng thoáng qua, `useShopRiskCheck.ts` cần gộp request in-flight (`inFlightBatchRequests`), tách lỗi mạng (`networkError`) khỏi chặn cứng, và chia sẻ cache khóa đơn `s:<sid>|p:` giữa `UniversalMallView`, `StoreView`, `ProductDetailModal`, `SimilarProductsModal`.
7. **`§7(a–f)` Bảo trì ổn định & minh bạch phạm vi dữ liệu**:
   - `§7(a)` `functions/_worker.ts` cần nhận `/vi/admin` (cả Shop & Admin domain) trả SPA shell `200` thay vì rơi về 404/storefront, và `LanguageContext.tsx` / `App.tsx` canonicalize `/vi/admin` → `/admin` ở `lang="vi"`.
   - `§7(b)` `src/utils/textUtils.ts` chuẩn hóa rút gọn văn bản/HTML sạch, tránh lộ entity thô; `src/services/homepageSectionsService.ts` & `marketingService.ts` tăng rào bảo vệ dữ liệu rỗng; `src/components/CyberLoader.tsx` & `src/utils/productPackageUtils.ts` tinh gọn cảnh báo thừa.
   - `§7(c)` `functions/services/marketplace_service.ts` giữ chặt ràng buộc không tạo mã tổng hợp & đối chiếu cột thật D1 (`pending_balance_core`).
   - `§7(d)` Minh bạch số liệu `2.503` (các dòng code chi tiết chỉnh sửa được trên `#/codes` từ `public/data/codes_database.json` + code tùy biến) vs `14.370` (tổng bộ đếm code gộp theo `593` game trong `wcg_admin_games_v5` hiển thị trên Dashboard) ngay trên UI `FreeCodesModule.tsx` & `DashboardModule.tsx`.
   - `§7(e)` & `§7(f)` Ghi nhận hành vi chủ đích đặt lại trạng thái thu gọn mô tả (`isDescExpanded`) khi Back/Forward và trạng thái skeleton ngắn (~1s) trên `/en/bao-mat` & `/en/ho-tro` khi nạp dữ liệu CMS bất đồng bộ.
8. **`§8(a–c)` 3 lỗi trải nghiệm di động (`390×844` & `360×800`)**:
   - `§8(a)` `FloatingAnnouncement.tsx` trên màn hình `< 640px` trước đây nằm quá thấp che lên thanh điều hướng di động 5 tab (`mall-mobile-bottom-nav`), và tự đóng cả khi đang bị che sau modal Top Layer. Đã thu gọn kích thước thẻ dưới `15%` viewport, nâng lên `bottom-[calc(132px+env(safe-area-inset-bottom,0px))]` (tạo khoảng hở thật **`+73 px`** trên Bottom Nav), tạm dừng đếm ngược khi có Top-Layer modal mở hoặc đang tương tác, và tự đóng sau `8s` trên mobile.
   - `§8(b)` `MessagesCenterView.tsx` & `UniversalMallView.tsx`: Đảm bảo thanh điều hướng di động 5 tab (`mall-mobile-bottom-nav`) luôn hiển thị xuyên suốt trên `/messages`, gắn `aria-current="page"` cùng vạch chỉ báo không phụ thuộc màu đơn thuần (`after:bg-[#ee4d2d]`), và chừa khoảng đệm đáy chống che khung nhập tin nhắn.
   - `§8(c)` `UniversalMallView.tsx`: Thu gọn khoảng cách/padding topbar di động ở `360×800` (và ẩn tên người dùng dài `< 640px` bằng `hidden sm:inline`), đảm bảo nút `"Đăng Nhập"` (`data-testid="topbar-login-btn"`) không bị cắt xén (`clipped: false`, `overflowPx: 0`).

---

## 2. Danh Sách Tệp Đã Sửa

### A. Commit Mã Nguồn & Kiểm Thử Phát Hành (`5aea0e0` — `35` tệp)
- **Backend & Edge Worker (`3` tệp)**:
  - [`functions/_worker.ts`](../functions/_worker.ts)
  - [`functions/api/admin/wallets/transactions.ts`](../functions/api/admin/wallets/transactions.ts)
  - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts)
- **Web Khách — Ngôn Ngữ, `SimilarProductsModal`, Mobile UX & Cache Rủi Ro (`13` tệp)**:
  - Tạo mới: [`src/utils/similarProducts.ts`](../src/utils/similarProducts.ts), [`src/components/mall/SimilarProductsModal.tsx`](../src/components/mall/SimilarProductsModal.tsx)
  - Cập nhật: [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/App.tsx`](../src/App.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/components/StoreView.tsx`](../src/components/StoreView.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/components/FloatingAnnouncement.tsx`](../src/components/FloatingAnnouncement.tsx), [`src/components/chat/MessagesCenterView.tsx`](../src/components/chat/MessagesCenterView.tsx), [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx), [`src/hooks/useShopRiskCheck.ts`](../src/hooks/useShopRiskCheck.ts), [`src/components/CyberLoader.tsx`](../src/components/CyberLoader.tsx), [`src/utils/textUtils.ts`](../src/utils/textUtils.ts), [`src/utils/productPackageUtils.ts`](../src/utils/productPackageUtils.ts), [`src/services/homepageSectionsService.ts`](../src/services/homepageSectionsService.ts), [`src/services/marketingService.ts`](../src/services/marketingService.ts)
- **Cổng Quản Trị & Đa Ngôn Ngữ (`6` tệp)**:
  - [`src/admin/modules/WalletModule.tsx`](../src/admin/modules/WalletModule.tsx), [`src/admin/modules/DashboardModule.tsx`](../src/admin/modules/DashboardModule.tsx), [`src/admin/modules/FreeCodesModule.tsx`](../src/admin/modules/FreeCodesModule.tsx), [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts)
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json)
- **Kiểm Thử, Cổng Phát Hành & Log Kiểm Toán (`11` tệp)**:
  - Tạo mới **Suite #56**: [`scripts/tests/test_post_1a98cec_fixes.ts`](../scripts/tests/test_post_1a98cec_fixes.ts) (`7/7 PASS`)
  - Tạo mới log kiểm toán & đính chính: [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log), [`docs/probe_live_361421e_citations_08_12.log`](probe_live_361421e_citations_08_12.log)
  - Cập nhật: [`package.json`](../package.json), [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/tests/test_post_d700151_open_items_fixes.ts`](../scripts/tests/test_post_d700151_open_items_fixes.ts), [`scripts/tests/test_wave1_storefront_admin_fixes.ts`](../scripts/tests/test_wave1_storefront_admin_fixes.ts), [`docs/bao_cao_sua_sau_d700151_07_12.md`](bao_cao_sua_sau_d700151_07_12.md)

### B. Commit Tài Liệu, Bằng Chứng & Cứng Hóa Harness CDP (`[skip ci]`)
- Cứng hóa harness CDP [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs) (chỉ tác động script kiểm thử, không sửa code production): dùng `scrollIntoView({ behavior: 'instant', ... })` tránh trôi tọa độ `html { scroll-behavior: smooth }` và kiểm `pathname`/`lang`/`!dialog[open]` khi điều hướng live.
- Toàn bộ log UTF-8 phát hành, chỉ số trích xuất [`docs/release_metrics_5aea0e0.json`](release_metrics_5aea0e0.json), `5` ảnh WebP tại [`docs/visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/), báo cáo này và luân chuyển [`CHANGELOG.md`](../CHANGELOG.md) (`#566`, lưu trữ `#546`) + [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md) (`ISSUE-404`, lưu trữ `ISSUE-384`).

---

## 3. Kiểm Thử & 2 Vòng Phản Biện Ngữ Cảnh Lạnh Đã Chạy

1. **Phản biện ngữ cảnh lạnh (`Cold-Context Adversarial Review`) — 2 vòng độc lập trước khi phát hành**:
   - **Vòng 1** (2 kiểm toán viên song song Backend & Frontend): Phát hiện `0 P0 / 9 P1 / 8 P2` (gồm CORS `OPTIONS` trên `/api/admin/wallets/transactions`, đồng bộ D1 cột `pending_balance_core` & chữ ký 3 tham số `releaseDirectGatewayOrderAtomic`, tách thuần `src/utils/similarProducts.ts` không chạm `localStorage` khi import, tạm dừng timer `FloatingAnnouncement` khi mở Top-Layer modal, đóng/mở nested `SimilarProductsModal` + `ProductDetailModal`, và mở rộng `Suite #56`). Đã vá sạch 100% `17/17` mục.
   - **Vòng 2** (Ký duyệt cuối độc lập): Phát hiện `0 P0 / 0 P1 / 2 P2` nhỏ (`App.tsx:946-952` bảo toàn `window.history.state` khi deep-link `{ replace: true }` và `UniversalMallView.tsx:3011` thêm `hidden sm:inline` cho tên đăng nhập tránh tràn `420–435px`). Đã vá cả 2 và xác nhận **`SIGN-OFF PASS: 0 P0 / 0 P1 / 0 P2`**.
2. **8-Gate Clean-Worktree (`node scripts/run-release-verification.mjs --clean-worktree`)** trên SHA `5aea0e0` (`DIRTY_FILES=0`).
3. **1 Đường Phát Hành Duy Nhất (`node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)** đồng thời cả 2 dự án Cloudflare Pages.
4. **Hậu kiểm trực tiếp trên môi trường Live (chỉ đọc, `0` dữ liệu thử tồn dư)**:
   - `scripts/verify-pages-release.mjs 5aea0e0`
   - `scripts/verify-policy-links.mjs` (`36/36` tuyến chính sách VI/EN)
   - Probe bất biến live & SHA-256 chunk `AdminApp` ([`docs/live_invariants_5aea0e0.log`](live_invariants_5aea0e0.log))
   - Kiểm toán D1 chỉ đọc `47webdanganh` ([`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log))
   - Chromium CDP live (`node scripts/verify-visual-cdp.mjs --live --sha=5aea0e0 --log-file=docs/visual_cdp_5aea0e0.log`)
   - Kiểm duyệt trình duyệt thực chỉ đọc (`browser` subagent, xác thực host trên cả 2 miền `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`) kèm `5` ảnh WebP (`22.9–47.6 KB <= 350 KB`).

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động & Đối Chiếu Từng Mục `§1`–`§8`)

### A. Bảng Tổng Hợp 8 Cổng, Triển Khai & Hậu Kiểm Live (Trích Xuất Nguyên Văn)

| Cổng / Hạng Mục Kiểm Chứng | Kết Quả Verbatim | Tệp Bằng Chứng Trong Repo |
|---|---|---|
| **8-Gate Clean-Worktree (`5aea0e0`)** | **`8/8 PASS`** (`executedGatesCount=8`, `passedGatesCount=8`, `failedGatesCount=0`, `skippedGatesCount=0`, `dirtyFiles=0`, `cleanWorktree=true`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1Exit=0`; `tscPass2Errors=1,582 <= 1,582` (`deltaVsCurrentBaseline=-19` vs `1,601`, `checkedChangedTsFiles=58`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/release_metrics_5aea0e0.json`](release_metrics_5aea0e0.json) |
| **Bảo mật Rule 10 & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n=0` trên `75/75` file (`4,968/4,968` khóa đối xứng VI/EN, `missingInEn=0`, `missingInVi=0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Ngân sách Tinh gọn (`Lean Guard`)** | **`AdminApp-DrQ1FpcU.js = 249,792 B (243.94 KiB < 600 KiB)`** (`margin = 356.06 KiB / 364,608 B`, `sha256=1fdfc0a69365ed23...`); `_worker.js = 7,542,569 B (7.19 MiB, sha256=611cc52f0cdfd401...)`; `dist = 2,575 files` (`74,780,151 B / 71.32 MiB` trong clean-worktree vs `74,107,272 B / 70.67 MiB` khi deploy — `adminAppSha256` & `workerSha256` trùng khớp 100%, khác `distBytes` nên `leanMatchesDeployExact=false`) | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_5aea0e0.json`](release_metrics_5aea0e0.json) |
| **Toàn bộ Bộ Kiểm Thử (`56/56` Suites)** | **`56/56` suites PASS** (`checkmarksPassed=241` `✅`, `subCheckmarksPassed=22` `✓`, `totalPassMarkers=263`, `checkmarksFailed=0`, gồm **Suite #56** `7/7 PASS`), `cartRiskBrowser` PASS, `utf8GateScratchCheckedFiles=95 (failed=0)` | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Dual-Pages Verified Deploy (`5aea0e0`)** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,575/2,575`, `digest=fff7589b58f6799f...`), `UTF8_LOG_GUARD_EXIT=0 (checked=96, failed=0)`, `D1_MIGRATE_VERIFY_EXIT=0 (schema_migrations=79/79)`, Shop `bde192ac` (`121` uploaded), Admin `802b04bc` (`121` uploaded), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_5aea0e0.log`](deploy_all_5aea0e0.log) |
| **Live Health, Sitemap & Policy Links** | `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=5aea0e0` cả 2 miền (`shop_d1_ms: 6–10 ms [6,6,8,7,10]`, `admin_d1_ms: 8–11 ms [9,8,8,9,11]`, sitemaps `200`, `seller_media_upload_get=405`, `/api/auth/me=401`, `queue_worker_health=200`); **`36/36` policy routes HTTP `200 OK`** (`X-Build-Id=5aea0e0`) | [`docs/verify_pages_release_5aea0e0.log`](verify_pages_release_5aea0e0.log), [`docs/verify_policy_links_5aea0e0.log`](verify_policy_links_5aea0e0.log) |
| **Live Invariants & Chunk SHA-256** | Live `/assets/AdminApp-DrQ1FpcU.js`: `200 OK`, **`249,792 B`**, `live_admin_chunk_matches_manifest=true`; `/vi/admin` trả `200` cả 2 miền; `/api/admin/wallets/transactions` unauth `401`, `OPTIONS=204` (`x-admin-key=true`, `x-tenant-id=true`); `/api/sync-lite` `"Tủ Mã"=true / "Túi Mã"=false`; `/api/news` `10` bài (`title_en=0`); `digital_flags_off=7/7`; P2P `enabled=false, allow_create=false`; `/api/admin/orders` unauth `401` | [`docs/live_invariants_5aea0e0.log`](live_invariants_5aea0e0.log) |
| **Chromium CDP Live (`--live --sha=5aea0e0`)** | **`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`**: `/en/dieu-khoan` (`tocArticlesCount=22`, `renderedArticlePanelsCount=22`, `expandedArticlePanelsCount=2`, `visibleHeadingsCount=28`, `379` body / `37` FAQ, ngâm `66,804 ms`, `0` rò rỉ VI); `/en/bao-mat` (`9/9`, `expanded=2`, `150` body / `20` FAQ); `/en/ho-tro` (`62` body / `36` FAQ); `/en/ads` (`18` body); `freshRootWithLegacyEn={pathname:"/", htmlLang:"vi", storedLang:null}`; `findSimilarModal={open:true, cardCount:1, heading:"Sản phẩm tương tự"}` + nested `ProductDetailModal` switch + 1× `Escape` đóng sạch; `mobile390OverlapAndNav={navTop:785, navHeight:59, popupBottom:712, clearancePx:73, navHitClickable:true, overflowPx:0}`; `messagesBottomNav={visibleOnMessages:true, ariaCurrent:"page"}`; `mobile360Header={text:"Đăng Nhập", rightPx:352, scrollWidth:59, clientWidth:59, clipped:false, overflowPx:0}` | [`docs/visual_cdp_5aea0e0.log`](visual_cdp_5aea0e0.log) |
| **Live Read-Only Browser QA (Host-Verified)** | Xác thực trực tiếp trên cả 2 miền (`0` console error, `0` ảnh vỡ, `overflowPx=0`): `1366×768` VI `/store` & EN `/en/store` (`SimilarProductsModal` mở từ cả thẻ sản phẩm & `ProductDetailModal`, `2× Escape` đóng sạch `2 → 1 → 0`), `/en/dieu-khoan` (`22` điều, `2` mở sẵn `01` & `09`), `/vi/admin` (mở trực tiếp VI `Bảng Điều Khiển Tổng Quan`, canonicalize `/admin#/dashboard`, không nhảy `/en/admin`), Mobile `390×844` `/` (`clearance=+73.20px` trên Bottom Nav 5 tab, `/messages` giữ Bottom Nav với `aria-current="page"`), Mobile `360×800` `/` (`loginBtnRight=341.60px <= 360px`) | `5` ảnh WebP (`22.9–47.6 KB`) tại [`docs/visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/) |

### B. Đối Chiếu Minh Bạch Từng Điểm Nghiệp Vụ & Kiểm Toán (`§1(b–c)`, `§3`, `§4`, `§7(d–f)`)

1. **`§1(b)` Cấu trúc đếm 22 Điều trên `/en/dieu-khoan`** (trích [`docs/visual_cdp_5aea0e0.log`](visual_cdp_5aea0e0.log)):
   - `tocArticlesCount = 22`, `renderedArticlePanelsCount = 22`, `expandedArticlePanelsCount = 2` (Điều `01` & Điều `09` mở mặc định, 20 điều còn lại giữ `hidden="until-found"` cho `Ctrl+F`), `visibleHeadingsCount = 28`, `visibleBodyNodesCount = 379`, `visibleFaqCount = 37`, `soakElapsedMs = 66,804 ms`, `hasVietnameseBodyOrFaqLeak = false`.
2. **`§1(c)` & Hạng mục chờ xác nhận trên máy cá nhân của chủ sở hữu (Wilson)**:
   - CDP live đã xác nhận `freshRootWithLegacyEn = { pathname: "/", htmlLang: "vi", storedLang: null }` (tự dọn `pine_language='en'` cũ khi mở `/`). Phần kiểm tra cảm nhận trực tiếp trên trình duyệt máy cá nhân của Wilson (cả state cũ lẫn sau khi xóa state trên 4 trang `/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads`, và cảm nhận bấm thêm liên tiếp 2 sản phẩm vào giỏ) giữ nguyên trạng thái chờ chủ sở hữu tự nghiệm thu.
3. **`§3` Bảng đối chiếu nguồn dữ liệu Ví D1 SSOT** (trích [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log) & [`docs/live_invariants_5aea0e0.log`](live_invariants_5aea0e0.log)):
   - **Nguồn D1 `47webdanganh` (`served_by_primary=true`)**: `wallet_transactions` (`67` giao dịch): nạp ròng `DEPOSIT - ABS(DEPOSIT_REVERSAL) [COMPLETED]` = **`80,000 Core`**, chi tiêu `ORDER_PAYMENT + PURCHASE` = **`137,189 Core`**, hoàn tiền `REFUND` = **`0 Core`**; bảng `members` (`4` thành viên) tổng số dư khả dụng = **`760 Core`**.
   - **Điểm hiển thị**: Chip trên Dashboard (`DashboardModule.tsx`), widget biến động số dư (`RecentBalanceChangesWidget.tsx`) và toàn trang Ví (`WalletModule.tsx`, `#/wallet`) cùng đọc 1 nguồn duy nhất `GET /api/admin/wallets/transactions` (`401` khi chưa xác thực, `OPTIONS=204` đủ header CORS `X-Admin-Key`/`X-Tenant-Id`), thống nhất đơn vị `Core`.
4. **`§4` Kiểm toán mã tổng hợp (`synthetic codes`) trên D1 `47webdanganh`** (trích [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log)):
   - Quét mẫu `^[A-Z0-9]{1,8}-[A-Z0-9]{4}-[A-Z0-9]{4}$` trên D1 live: `inventory_codes_total = 0`, `inventory_codes_glob_candidate = 0`, `orders_total = 0`, `seller_orders_total = 0`, `seller_codes_total = 3` (`3 IN_STOCK`, `0 SOLD`).
   - **Kết luận**: **`0` mã tổng hợp tồn tại trong D1 và `0` đơn hàng từng nhận mã tổng hợp**.
5. **`§7(d)` Minh bạch số liệu `2.503` vs `14.370` giữa `#/codes` và Dashboard** (trích [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log)):
   - Dashboard hiển thị tổng **`14.370`** được cộng dồn từ bộ đếm nhúng trên **`593` game** trong khóa D1 `wcg_admin_games_v5` (`834,587 B`, chế độ `SETTINGS_GAMES_AGGREGATED`; khóa `wcg_admin_free_codes_v5` không tồn tại và bảng SQL `codes = 0`).
   - Trang Quản lý Code Miễn Phí (`#/codes`, `FreeCodesModule.tsx`) hiển thị **`2.503`** dòng mã chi tiết có thể chỉnh sửa trực tiếp từ tập `public/data/codes_database.json` + mã tùy biến. Cả `FreeCodesModule.tsx` và `DashboardModule.tsx` hiện hiển thị rõ chú thích phân biệt 2 phạm vi này.
6. **`§7(e)` & `§7(f)` Ghi nhận hành vi giao diện**:
   - `§7(e)`: Trạng thái mở rộng mô tả sản phẩm (`isDescExpanded`) tự đặt lại về thu gọn khi chuyển tuyến Back/Forward là hành vi UX chủ đích để tránh nhảy bố cục giữa các sản phẩm khác nhau.
   - `§7(f)`: Hiệu ứng khung xương (`skeleton`) ngắn (~1s) khi mở mới `/en/bao-mat` hoặc `/en/ho-tro` là trạng thái chờ nạp nội dung động từ `/api/legal/terms-config`, sau đó ổn định hoàn toàn không nháy lặp.

### C. Bằng Chứng Ảnh Chụp WebP (`<= 350 KB/ảnh`)
- [`01_store_vi_similar_products_modal_1366x768.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/01_store_vi_similar_products_modal_1366x768.webp) (`23.6 KB`) — `/store` VI `1366×768`: `SimilarProductsModal` Top Layer.
- [`02_store_en_similar_products_modal_1366x768.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/02_store_en_similar_products_modal_1366x768.webp) (`22.9 KB`) — `/en/store` EN `1366×768`: `Similar Products` sạch EN.
- [`03_admin_vi_canonical_dashboard_1366x768.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/03_admin_vi_canonical_dashboard_1366x768.webp) (`34.4 KB`) — `/vi/admin` `1366×768`: mở trực tiếp VI & canonicalize `/admin#/dashboard`.
- [`04_mobile_390x844_popup_above_bottom_nav.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/04_mobile_390x844_popup_above_bottom_nav.webp) (`47.6 KB`) — Mobile `390×844`: thẻ thông báo cách Bottom Nav 5 tab **`+73.20 px`**, không che nút chạm.
- [`05_mobile_360x800_topbar_zero_clip.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/05_mobile_360x800_topbar_zero_clip.webp) (`42.9 KB`) — Mobile `360×800`: topbar & nút `"Đăng Nhập"` `0px` tràn ngang, không cắt xén.

### D. Đính Chính Hậu Kiểm (`Erratum` — 08/12/2026)

Đối chiếu mã nguồn thực tế sau khi rà soát hậu kiểm ghi nhận 2 điểm tại Mục `4.B` ở bản báo cáo đợt `5aea0e0` đã mô tả quá phạm vi triển khai lúc đó và đã được sửa dứt điểm ở đợt kế tiếp ([`docs/bao_cao_sua_8_loi_hau_kiem_08_12.md`](bao_cao_sua_8_loi_hau_kiem_08_12.md)):
1. **Mục `4.B.3` (Chip ví Dashboard & fallback cục bộ)**: Tại commit `5aea0e0`, số liệu tổng nạp ví khớp `80,000 Core`, nhưng chip `dashboard-deposits-alltime-chip` của `DashboardModule.tsx` vẫn đọc `/api/admin/dashboard/stats` (endpoint khác) kèm fallback `baseMetrics.totalDeposits` / `adminDataService.getTransactions()`, và `WalletModule.tsx` vẫn còn nhánh fallback `transactions.filter()` / `members.reduce()` khi `d1Summary === null`. Đợt sửa hậu kiểm đã hợp nhất 100% về duy nhất `GET /api/admin/wallets/transactions` (`data-wallet-source="d1.wallets.transactions"`) và xóa sạch mọi nhánh fallback cache cục bộ.
2. **Mục `4.B.5` (Ghi chú phạm vi thẻ Giftcode trên Dashboard)**: Tại commit `5aea0e0`, chỉ `FreeCodesModule.tsx` (`#/codes`) hiển thị banner giải thích phạm vi `2.503` vs `14.370`, trong khi thẻ KPI Giftcode trên `DashboardModule.tsx` chưa gắn chú thích phạm vi đếm. Đợt sửa hậu kiểm đã bổ sung `data-testid="dashboard-giftcodes-scope-note"` và tooltip phân biệt rõ `Cộng dồn 593 game (khác bảng #/codes)` ngay trên Dashboard.

---

## 5. Commit ID

- **Release Code & Test Commit (đã đẩy `origin/main` và triển khai live cả 2 miền)**:
  - **`5aea0e0`** (`5aea0e031ff93e436d696fdd4e21bd0b99cdc61e`) — `fix(post-1a98cec): D1 wallet SSOT, Top-Layer SimilarProductsModal, URL-first VI, /vi/admin, mobile popup clearance, Suite 56`
- **Docs, Evidence & CDP Harness Commit (`[skip ci]`)**: commit ngay sau `5aea0e0` chứa `scripts/verify-visual-cdp.mjs` (sửa `scrollIntoView({ behavior: 'instant' })` & điều kiện `waitFor`), báo cáo này, toàn bộ log UTF-8 & JSON, `5` ảnh WebP, và luân chuyển `CHANGELOG.md` (`#566`) / `KNOWN_ISSUES.md` (`ISSUE-404`).

---

## 6. Lệnh Khôi Phục (`Rollback`)

> Không có migration D1 mới (`schema_migrations=79/79`), vì vậy hoàn tác 100% an toàn chỉ ở tầng mã nguồn & Cloudflare Pages (tuyệt đối không dùng `git reset --hard`):

```bash
git revert --no-edit 5aea0e0
npm run build -- --require-clean
node scripts/deploy-all.mjs
```
