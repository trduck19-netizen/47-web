# Báo Cáo Triển Khai Wave 1 — Vá Lỗi Sống P0/P1 Toàn Sàn, Đồng Bộ Sổ Cái Ví D1 & Thanh Điều Hướng Di Động (`1a98cec`)

- **Ngày hoàn tất**: 07/12/2026
- **Commits triển khai**: [`2d023c5`](https://github.com/trduck19-netizen/47-web/commit/2d023c5) → **`1a98cec`** (`1a98cec68fd4b603fa7a20206a311a3f1e85bdae`)
- **Phạm vi bảo toàn**: `0` migration D1 mới (`schema_migrations = 79/79`), `0` chỉnh sửa/truy vấn `apps/scamer/**` hay bảng Scamer, giữ nguyên `UTUYTU — tuutut` voucher & `3` demo SaaS leads trên live theo quyết định chủ sở hữu, giữ nguyên `key_system_master`, TẮT `7/7` cờ Digital & `3` công tắc P2P Pilot (`enabled=false, allow_create=false, 24h`), `0` thay đổi Billing Cloudflare.

---

## 1. Tóm Tắt Các Hạng Mục Đã Xử Lý (Wave 1A + 1B + 1C + 1D)

### A. Backend & Edge Worker (`functions/`)
1. **`functions/_worker.ts` (`/game_icons/*`)**: Gỡ header điều kiện (`If-None-Match` / `If-Modified-Since`) bằng `new Request(cleanAssetUrl.toString(), { method: 'GET' })` trước `env.ASSETS.fetch` để loại bỏ `304 → 404` giả trên 5 icon WebP (`ananta`, `bleach`, `petit-planet`, `palworld`, `tougen-anki`), đồng thời xử lý đúng `HEAD` không để rò rỉ tee'd `ReadableStream` trong `workerd`.
2. **`functions/api/orders/create.ts`**: Xóa hẳn nhánh tự sinh mã ngẫu nhiên (`seedPrefix-rand1-rand2`) khi `inventory_codes < qty`; trả fail-closed `400 OUT_OF_STOCK`, `0` mã giả được chèn, giữ nguyên số dư ví.
3. **`functions/api/admin/wallets/transactions.ts`**: Tách `summaryWhereClause` (lược lọc `type`, ép `COALESCE(status, 'COMPLETED') = 'COMPLETED'` trừ khi lọc status tường minh), tính tổng nạp ròng `DEPOSIT - DEPOSIT_REVERSAL` khớp `dashboard/stats.ts`, gom `ORDER_PAYMENT` + `PURCHASE` bằng `ABS(amount)` và giữ nguyên auth `401` fail-closed.

### B. Web Khách (`universal-mall-shop.pages.dev`)
1. **Bố cục Di Động & Định Tuyến**:
   - `LegalDocumentShell.tsx`: Xếp dọc `flex-col md:flex-row` dưới breakpoint `md`, xóa hoàn toàn chồng lấn H1/nút PDF trên `/dieu-khoan` (`390×844`: khoảng tách thực tế **`219.9 px`**, `0px` tràn ngang).
   - `App.tsx`: Bổ sung route alias `/tin-tuc`, `/tin-tuc/:slug` → `'news'` và `/tien-ich` → `'utilities'`; thêm rào `if (currentTab === 'admin') return;` chống đè `pine_theme` của Admin.
   - `UniversalMallView.tsx`, `QuickChatWidget.tsx`, `MallFooter.tsx`, `src/index.css`: Thu gọn header di động, ra mắt **Thanh điều hướng di động 5 tab kiểu Shopee** (`data-testid="mall-mobile-bottom-nav"`, nút chạm `74.4×48 px >= 44 px`, `aria-current="page"`, `scroll-padding-bottom` chống che focus), nâng `QuickChatWidget` lên `bottom-[76px] sm:bottom-4` (cách bottom nav **`17.2 px`**).
2. **Phễu Thương Mại, Modal Top Layer & Trải Nghiệm Tin Cậy**:
   - `StoreView.tsx` & `ProductDetailModal.tsx` & `ProductReviewsSection.tsx`: Mở nút Thêm vào giỏ (`store-card-add-to-cart-btn`) & Yêu thích trên cả `/store` lẫn `ProductDetailModal` cho khách vãng lai; truyền dữ liệu đánh giá thật (`averageRating`/`totalReviews`) từ `ProductReviewsSection` lên tiêu đề modal thay cho nhãn giả `"5.0 (Đánh giá uy tín)"`; ẩn mô tả lặp trên desktop (`lg:hidden`); gắn link `/gian-hang/<seller_slug>` chỉ khi có `seller_slug` thật; nâng cấp nút `"Tìm sản phẩm tương tự"` (`store-card-find-similar-btn`) thành thao tác lọc thật kèm xóa bộ lọc chéo (`onClearGameFilter?.()`).
   - `UserWalletModal.tsx` & `PublicStoreView.tsx` (`Mã QR Shop`): Nâng cấp lên Top Layer `<AccessibleModalShell>` nền đặc (`bg-white dark:bg-slate-900`), sửa `id="user-wallet-modal-title"` đầy đủ mọi nhánh, gỡ `useLockBodyScroll` dư thừa và đồng bộ đơn vị giá `formatCurrency` (`9đ`).
   - `UniversalMallView.tsx`, `AuthModal.tsx`, `CartDrawerModal.tsx`, `PackageShareModal.tsx`, `MallFooter.tsx`, `commercePoliciesData.ts`, `supportCenterData.ts`: Gỡ số dư giả `200đ` cho khách vãng lai, nối nút `"Thông Báo"` vào native `[popover="auto"]` (`#mall-notif-popover`), bổ sung game khớp trong dropdown tìm kiếm & ẩn Flash Sale khi đang tìm, thêm nút `"Quên mật khẩu?"` (`auth-forgot-password-btn`) trên tab Đăng nhập, sửa tỷ giá `1 Core = 1 đ`, bỏ huy hiệu COD đang hoạt động & nêu trung thực lộ trình COD, thêm breadcrumb `/peer-market` và semantic `<h1>` cho `/sap-ra-mat`, `/a-z`.

### C. Cổng Quản Trị (`admin-universal-mall.pages.dev`)
1. **Đồng Bộ Ví D1 SSOT & Chấm Dứt `401` Crawler**:
   - `WalletModule.tsx` & `RecentBalanceChangesWidget.tsx`: Truy vấn trực tiếp `GET /api/admin/wallets/transactions?limit=100` với `reqSeqRef` + `AbortController` + `activeKvPullCountRef` chống race & khóa chết skeleton từ echo `KV_DATA_PULLED`, đồng nhất 100% đơn vị `Core` (xóa toàn bộ `formatVnd`).
   - `CrawlerModule.tsx`: Đọc bổ sung `pine_auth_token`, khóa gọi sớm khi `!hasSyncCredentials()` (giảm `3× POST /api/sync 401` → **`0`**), đổi `"486 game"` cứng thành `{games.length} game`.
2. **Dark/Light Mode, Combobox & Vệ Sinh Production**:
   - `AdminApp.tsx` & `LanguageSelector.tsx`: Đồng bộ `pine_theme` với `<meta name="color-scheme">` + sự kiện `storage`, thêm `'brand-identity'` vào `validTabs`, sửa tương phản nút đổi ngôn ngữ ở Light Mode.
   - `HomepageSectionsModule.tsx`: Thay toàn bộ `20` lớp `bg-primary-600` không tồn tại sang `bg-indigo-600` (`role="switch"`, `aria-checked`).
   - `CodeInventoryModule.tsx`, `UtilitiesModule.tsx`, `PrivateCodesModule.tsx`, `SearchableGameSelect.tsx`, `codeUtils.ts`: Thay `<select>` 593 `<option>` sang `SearchableGameSelect` trên cả `#/code-inventory` & `#/private-codes`, mở rộng `decodeHtmlEntities` giải mã hex `&#x27;` (`Girls' Frontline 2: Lưu Đày`), khử trùng chip `Hàng Số`, và khóa toàn bộ nút/hiển thị/modal số ảo FOMO phía sau `isDevMode` (`0` lộ trên Production).
   - `AdminSidebar.tsx`, `AdminTopbar.tsx`, `ContentCMSModule.tsx`, `ProfileModule.tsx`, `GrowthModule.tsx`, `AutomationCenterModule.tsx`, `ApiKeysModule.tsx`, `vi.json`, `en.json`: Hạ `<h1>` thừa, gỡ link `#/news` trùng, sửa bộ đếm nhóm thu gọn, bổ sung tiêu đề Topbar cho 4 module, chuẩn hóa đánh số CMS `1..10`, xóa IP giả `118.69.182.44`, và dọn chuỗi nội bộ `"Rule 9"`/`wcg_peer_market_config_v1`.

---

## 2. Kết Quả Phản Biện Độc Lập & Kiểm Chứng Tự Động (Trích Xuất Nguyên Văn)

- **Phản biện ngữ cảnh lạnh (`Cold-Context Adversarial Review`)**: Qua 3 vòng kiểm duyệt độc lập trước khi phát hành (`V1: 2 P0 / 5 P1 / 4 P2` → `V2: 1 P0 / 1 P1 / 2 P2` → `V3: 0 P0 / 1 P1 / 3 P2` → Re-check cuối: **`SIGN-OFF PASS: 0 P0 / 0 P1 / 0 P2`**).
- **8-Gate Clean-Worktree ([`docs/release_metrics_1a98cec.json`](release_metrics_1a98cec.json), [`docs/release_verification_summary.json`](release_verification_summary.json))**:
  - `sha`: **`1a98cec`**, `dirtyFiles`: **`0`**, `cleanWorktree`: **`true`**, `8/8` cổng PASS (`0` skipped).
  - `tscPass1Exit`: **`0`**; `tscPass2Errors`: **`1,582 <= 1,601`** (`perFileDiffZeroPassed: true`, `checkedChangedTsFiles: 41`, `perFileRegressions: []`, giảm `-3` so với mốc trước `1,585`).
  - `check:rule10`: **`0`** vi phạm; `check:i18n`: **`0`** vi phạm trên `75/75` file (`4,955/4,955` khóa khớp đối xứng VI/EN).
  - Lean Guard: **`AdminApp--TEni6yq.js = 248,084 B (242.27 KiB < 600 KiB, margin = 357.73 KiB / 366,316 B)`**, `_worker.js = 7,539,716 B (7.19 MiB)`, `dist/ = 2,573 files (74,752,470 B / 71.29 MiB)`.
  - **`npm test`**: **`55/55`** bộ PASS (**`219`** checkmarks passed, **`0`** failed — gồm **Suite #55** `test:wave1-fixes` `8/8 PASS`).
  - `cartRiskBrowser`: **PASS**; `utf8GateScratchCheckedFiles`: **`91 (failed=0)`**.

---

## 3. Triển Khai 1 Đường Duy Nhất & Hậu Kiểm Môi Trường Sống

- **Dual-Pages Deploy ([`docs/deploy_all_1a98cec.log`](deploy_all_1a98cec.log))**:
  - `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=39b5d8529e1995d0eccc7b9fb7cda92b9e332a82955cb2ad87e15ca77d86e616`), `leanMatchesDeployExact=true`, `utf8DeployDocsCheckedFiles=92 (failed=0)`.
  - `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations = 79/79`, `0` migration mới).
  - `universal-mall-shop`: `https://963e2cb2.universal-mall-shop.pages.dev` (`111` uploaded).
  - `admin-universal-mall`: `https://39edd78b.admin-universal-mall.pages.dev` (`111` uploaded).
  - `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Live HTTP & CDP Probes**:
  - [`docs/verify_pages_release_1a98cec.log`](verify_pages_release_1a98cec.log): `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=1a98cec` cả 2 miền (`shop_d1_ms: 11–16 ms`, `admin_d1_ms: 4–7 ms`).
  - [`docs/verify_policy_links_1a98cec.log`](verify_policy_links_1a98cec.log): `36/36` routes HTTP `200 OK`, `14/14` URL trong `/sitemap.xml`, Anti-Fake MOIT Guard PASS.
  - [`docs/public_test_artifacts_audit_1a98cec.log`](public_test_artifacts_audit_1a98cec.log): `0` suspected test artifacts.
  - Probe trực tiếp Wave 1: 5/5 `/game_icons/*.webp` trả `200 image/webp` & `HEAD 200 len=0`; `/tin-tuc` & `/tien-ich` `200 text/html`; `/api/admin/wallets/transactions` unauth `401`.
  - [`docs/visual_cdp_verify_1a98cec.log`](visual_cdp_verify_1a98cec.log): `--fixture --live --sha=1a98cec` đạt `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`.
- **Kiểm Duyệt Trình Duyệt Trực Tiếp Chỉ Đọc (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`)**:
  - **Web Khách**: Desktop `1366×768` & Mobile `390×844` `0px` tràn ngang, `0` lỗi console, `0` ảnh vỡ, `0` khóa i18n thô trên `/` & `/en/`; Notifications popover mở/đóng `Escape` sạch; guest `"Ví"` mở `<dialog>` nền đặc `"Yêu Cầu Đăng Nhập"` (`0` số `200đ` giả); AuthModal hiện `"Quên mật khẩu?"` / `"Forgot password?"`; `/store` hiện `[data-testid="store-card-find-similar-btn"]` (`2/2` hiển thị & lọc thật), `Add-to-Cart` & `Wishlist`; `ProductDetailModal` hiện `"Chưa có đánh giá"` trung thực & link `anhlinh → /gian-hang/anhlinh`; `/gian-hang/anhlinh` hiện `9đ`/`90đ` & `Mã QR Shop` Top-Layer `<dialog>`; Mobile `390×844` `/` có bottom nav 5 tab (`74.4×48px`, `aria-current="page"`) cách `QuickChatWidget` `17.2px`, và `/dieu-khoan` tách H1/PDF `219.9px`.
  - **Cổng Quản Trị**: `#/wallet` tải **`67` giao dịch D1** (khớp Dashboard `80.000 Core` & Thành viên `760 Core`, đồng nhất `Core`, `0` lỗi API); `#/crawler` **`0` lỗi `POST /api/sync 401`** & hiển thị động `"593 game"`; Dark/Light bền qua `/en/admin ↔ /admin` với nút ngôn ngữ tương phản rõ; `#/homepage-sections` hiển thị switch indigo sắc nét; `#/code-inventory` & `#/private-codes` dùng combobox `SearchableGameSelect`, giải mã chuẩn **`"Girls' Frontline 2: Lưu Đày"`** (`0` `&#x27;`) và `0` nút/nhãn số ảo trên Production; Sidebar/Topbar/CMS `1..10`/Profile/Vouchers/Peer Market sạch toàn bộ.
  - **Bằng chứng WebP (`7` ảnh, `35.3–66.0 KB <= 350 KB`)**: [`docs/visual_evidence/wave1_1a98cec_07_12/`](visual_evidence/wave1_1a98cec_07_12/).

---

## 4. Lệnh Khôi Phục (`Rollback`)

```bash
git revert --no-edit 1a98cec 2d023c5
npm run build -- --require-clean
node scripts/deploy-all.mjs
```
*(Không có migration D1 mới nên không cần hoàn tác schema CSDL.)*
