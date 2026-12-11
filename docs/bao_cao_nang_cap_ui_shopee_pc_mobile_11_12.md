# Báo Cáo Nâng Cấp Toàn Diện Giao Diện Storefront Chuẩn Shopee (`PC 1366×768` & `Mobile 390×844`, 6 Ngôn Ngữ, SHA `00a5647`, 11/12/2026)

> **Commit mã nguồn sản xuất đang chạy Live (`X-Build-Id`)**: **`00a5647`** (`00a56479fab29ec0a638f9bfd3a50ea734511f61` — triển khai đồng thời trên `https://universal-mall-shop.pages.dev` [`bc612964`] & `https://admin-universal-mall.pages.dev` [`7b649724`], `0` migration D1 mới [`86/86`]).
> **Bằng chứng đếm máy & kiểm chứng UTF-8 trong repo**: [`docs/release_metrics_00a5647.json`](release_metrics_00a5647.json) · [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/cold_review_00a5647.md`](cold_review_00a5647.md) · [`docs/tsc_ratchet_00a5647.log`](tsc_ratchet_00a5647.log) · [`docs/log_hygiene_00a5647.log`](log_hygiene_00a5647.log) · [`docs/deploy_all_00a5647.log`](deploy_all_00a5647.log) · [`docs/verify_pages_release_00a5647.log`](verify_pages_release_00a5647.log) · [`docs/verify_policy_links_00a5647.log`](verify_policy_links_00a5647.log) · [`docs/live_security_probes_00a5647.log`](live_security_probes_00a5647.log) · [`docs/browser_qa_00a5647.log`](browser_qa_00a5647.log).

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Nâng Cấp (`Root Cause & Scope`)

1. **Header 3 tầng lệch màu (`165px`) & kệ sản phẩm nằm dưới nếp gấp đầu tiên (`y = 765px` trên PC `1366×768`, `y = 1116px` trên Mobile `390×844`):**
   - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx) trước đây gán cứng `bg-[#ee4d2d]` trên dải Topbar trong khi thân Sticky Header dùng `currentAccent.headerGradient` (xanh ngọc/teal) kèm Sub-Nav dày (`165px` tổng), đồng thời Hero cao, 8 nút dịch vụ xếp khối 2×4 và lưới 6 danh mục xếp 2 hàng (`grid-cols-3`) trên Mobile đẩy toàn bộ sản phẩm `Flash Sale` xuống dưới màn hình đầu tiên.
   - Logo mặc định nạp `/logo.webp` chứa chữ đèn neon `CODE GAME` và dải chip gợi ý dưới thanh tìm kiếm còn hiển thị tiêu đề nháp `"Test"`.
2. **Thẻ sản phẩm `/store` trên Mobile `390×844` bị bóp còn `149.2px`, vỡ nhãn đè nút Tim & lặp ô tìm kiếm thứ 2:**
   - 3 lớp padding lồng nhau (`UniversalMallView.tsx` `px-2` + khung bọc `<StoreView />` `p-4` + `StoreView.tsx` `px-2.5`) chiếm mất `73.6px` bề ngang màn hình `390px`; bên trong ảnh `1:1`, nhãn `fulfillmentBadge` (`Giao mã tự động` / `Giao toàn quốc`) đặt đè ở đáy ảnh nên gãy 2 dòng và va chạm trực tiếp với nút Tim Yêu thích; thanh công cụ của `StoreView` lặp lại `<input type="search">` thứ 2 nhưng thiếu **Thanh Sắp Xếp ghim đỉnh chuẩn Shopee (`Phổ biến | Mới nhất | Bán chạy | Giá ↑↓`)**.
3. **`ProductDetailModal` ngược thứ tự mua hàng chuẩn Shopee trên Mobile & thiếu nút `Chat` ở thanh ghim đáy:**
   - Bố cục 2 cột cũ đặt cột Gallery ảnh ở `order-2 lg:order-1` khiến khách mở trên Mobile `390×844` bị đẩy ảnh sản phẩm xuống đáy trang, đồng thời khối chọn phân loại/gói sản phẩm (`product-detail-package-selector`) nằm dưới khối CTA Mua hàng và thanh ghim đáy Mobile chưa có nút `Chat` nhanh với shop.
4. **Tông màu `FloatingAnnouncement` & Vùng chạm cảm ứng WCAG `>= 44×44px`:**
   - Chủ đề mặc định `'cyber'` của `FloatingAnnouncement.tsx` hiển thị hộp tím-đen tối trên nền Storefront Light Mode, nút nổi `Chat Nhanh` xuất hiện trên `/san-gia` Mobile, và một số nút icon nhỏ có vùng chạm `< 44×44px` trên màn hình cảm ứng.

---

## 2. Danh Sách 16 Tệp Đã Can Thiệp & Chu Trình Cold-Context Review (`Modified Files`)

Toàn bộ biên bản phản biện độc lập 2 vòng bởi `ui-reviewer` (`0` chỉnh sửa mã nguồn bởi reviewer, kết hợp đo pixel Chromium CDP trên `1366×768` & `390×844` qua cả `6` ngôn ngữ) được lưu tại [`docs/cold_review_00a5647.md`](cold_review_00a5647.md) — Vòng 1 ghi nhận toàn bộ **6 điểm (0 P0 / 3 P1 / 3 P2)** (`P1-1` gỡ xung đột `absolute` + `relative` trên nút `✕` `FloatingAnnouncement.tsx`, `P1-2` bỏ `sm:overflow-hidden` trên vỏ `<StoreView />` + căn `sticky top-[104px] sm:top-[86px]` cho thanh sắp xếp, `P1-3` chuyển 6 danh mục Mobile sang 1 hàng `snap-x` + tinh gọn Header PC xuống `112px`, `P2-1` tối ưu `List View` Mobile & `onClearExternalSearch` trong `handleFindSimilar`, `P2-2` chuẩn hóa vùng chạm `>= 44×44px` không chồng lấn, `P2-3` siết lát cắt kiểm tra Topbar & rào tĩnh CSS position trong Suite `#67`) và Vòng 2 xác minh đóng sạch toàn bộ **6 điểm (0 P0 / 3 P1 / 3 P2)**, chốt **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**:

1. **Slice 1 — Header 2 Tầng Đồng Màu, Màn Hình Đầu (`y = 0`), Nhận Diện Đa Ngành & Popup Sáng:**
   - [`public/mall-logo.svg`](../public/mall-logo.svg) *(NEW — `1,174 B < 2 KB`)*: Biểu tượng túi mua sắm đa ngành vector sắc nét (`0` chữ `CODE GAME`).
   - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx): Đồng bộ dải Topbar theo `currentAccent.headerGradient` (`112px` tổng trên PC `1366×768`), ẩn các nút Topbar Mobile trùng thanh 5 tab đáy (giữ nguyên `mall-notifications-btn`, `topbar-login-btn` và đủ `5` nút `mall-mobile-bottom-nav` đúng thứ tự `0..4`), nạp `/mall-logo.svg` thay `/logo.webp` mặc định, lọc tiêu đề nháp `/^(test|demo|sample)(\s*\d*)?$/i` khỏi chip gợi ý hot & xếp cuối kệ mặc định (`0` câu lệnh xóa D1), chuyển 8 icon Dịch vụ & 6 Danh mục trên Mobile sang dải cuộn ngang 1 hàng `snap-x`, gỡ vỏ `p-4` + `sm:overflow-hidden` quanh `<StoreView />`, nối `externalSearchQuery={searchKeyword}`, mở rộng vùng chạm `>= 44×44px` và ẩn pill `Chat Nhanh` trên `/san-gia` Mobile.
   - [`src/components/FloatingAnnouncement.tsx`](../src/components/FloatingAnnouncement.tsx): Chuyển theme `'cyber'` sang giao diện sáng thương mại điện tử (`bg-white/95`, `border-orange-200`, điểm nhấn `#ee4d2d`) khi Storefront ở Light Mode, giữ `position: absolute` góc phải trên cho nút `✕` và nâng vùng chạm CTA Mobile `>= 44px`.
2. **Slice 2 — Thẻ Sản Phẩm `/store` `181px`, Thanh Sắp Xếp Ghim Đỉnh & Từ Điển 6 Ngôn Ngữ:**
   - [`src/components/StoreView.tsx`](../src/components/StoreView.tsx) & [`src/components/ProductCard.tsx`](../src/components/ProductCard.tsx): Gỡ ô `<input type="search">` lặp thứ 2 (đồng bộ trực tiếp với thanh tìm kiếm Header kèm chip `store-active-keyword-chip`), tách bộ lọc 2 tầng (Ngành hàng chính vs chip phụ Loại gói số), bổ sung **Thanh Sắp Xếp ghim đỉnh chuẩn Shopee** (`data-testid="store-shopee-sort-bar"`, `sticky top-[104px] sm:top-[86px]`: `Phổ biến | Mới nhất | Bán chạy | Giá ↑↓` + `Còn hàng` + `Grid/List`), đưa nhãn `fulfillmentBadge` (`data-testid="product-fulfillment-tag"`) ra khỏi ảnh `1:1` xuống dưới tiêu đề (`0` va chạm với nút Tim), dùng nút Giỏ hàng tròn `34×34px` (`>= 44×44px` vùng chạm, `data-testid="store-card-add-to-cart-btn"`) và giữ thanh chân thẻ `data-testid="store-card-find-similar-btn"` luôn hiển thị mảnh (`25px`) để tương thích 100% click chuột thật CDP.
   - [`src/locales/vi.json`](../src/locales/vi.json), [`en.json`](../src/locales/en.json), [`zh.json`](../src/locales/zh.json), [`lo.json`](../src/locales/lo.json), [`th.json`](../src/locales/th.json), [`ru.json`](../src/locales/ru.json): Bổ sung đối xứng `+11` khóa mới (`store.sort*`, `store.inStockOnly`, `store.packageSubFilterLabel`, `store.activeKeywordChip`, `productDetailModal.chatWithShopShort`), nâng tổng từ điển lên **`5,618/5,618 × 6` ngôn ngữ**.
3. **Slice 3 — Grid 3 Khối `ProductDetailModal`, Thanh Ghim Đáy `Chat` & Kiểm Thử Tự Động:**
   - [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx): Tái cấu trúc thân modal sang CSS Grid 3 khối với đúng **`1` Gallery duy nhất** (`0` nhân đôi `<img fetchPriority="high">`, `100%` React Hooks giữ trên early `return null`): Khối 1 Gallery ảnh (`order-1 lg:col-span-7`, `max-w-[260px]` căn giữa trên Mobile) ➔ Khối 2 Khung Mua hàng Shopee (`order-2 lg:col-span-5 lg:row-span-2`: Giá/Giảm giá ➔ Dải cam kết 1 dòng ➔ **Chọn gói `product-detail-package-selector`** ➔ **Số lượng `product-detail-quantity-selector`** ➔ Cảnh báo rủi ro & CTA Desktop) ➔ Khối 3 Thông số, Chính sách & Đánh giá (`order-3 lg:col-span-7`); bổ sung nút **`Chat`** (`data-testid="product-detail-mobile-chat-btn"`, `48×44px`) vào thanh ghim đáy Mobile (`Chat | Wishlist | Thêm Giỏ | Mua Ngay`, `0px` tràn ngang trên cả 6 ngôn ngữ).
   - [`scripts/tests/test_shopee_ui_facelift.ts`](../scripts/tests/test_shopee_ui_facelift.ts) *(NEW — bộ kiểm thử thứ `70` trong `npm test`, `5/5 PASS`)*, [`scripts/tests/test_storefront_6_languages.ts`](../scripts/tests/test_storefront_6_languages.ts) (`>= 5,618` khóa), [`scripts/tests/test_ui_sync_and_admin_refresh.ts`](../scripts/tests/test_ui_sync_and_admin_refresh.ts), [`package.json`](../package.json).
   - *(Cập nhật kèm theo ở commit hồ sơ phát hành)* [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json) & [`scripts/tests/test_post_55979bb_full_closure.ts`](../scripts/tests/test_post_55979bb_full_closure.ts): Siết trần lỗi TypeScript một chiều từ `1,563` xuống **`1,558`** (`-5` lỗi TS trong `StoreView.tsx`, `baselineSha: "00a5647"`).

---

## 3. Các Lệnh Kiểm Thử & Triển Khai Đã Thực Thi (`Tests & Release Pipeline Executed`)

```bash
# 1. Cổng bảo mật Rule 10 & 10-Gate Clean-Worktree Build-Once trên SHA 00a5647
node scripts/check-rule10-secrets.cjs
node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch>/verify_docs_00a5647 --export-dist dist --manifest-out <scratch>/manifest_00a5647.json

# 2. Deploy gói dist đã kiểm định lên đồng thời cả 2 miền Cloudflare Pages từ Clean-Worktree (Wrangler OAuth)
node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest_00a5647.json --log-file docs/deploy_all_00a5647.log

# 3. Hậu kiểm Live HTTP, Policy Routes, Security Probes, TSC Ratchet (1563 -> 1558), Log Hygiene & 6-Locale Headless Chrome CDP
node scripts/verify-pages-release.mjs 00a5647 --log-file docs/verify_pages_release_00a5647.log
node scripts/extract-release-metrics.mjs 00a5647 --write --require-exact
node scripts/verify-policy-links.mjs --expected-sha=00a5647
node scripts/run-live-security-probes.mjs 00a5647 --log-file=docs/live_security_probes_00a5647.log
node scripts/update-tsc-baseline.mjs --write-log
node scripts/check-docs-logs-utf8.mjs --check-hygiene --sha 00a5647 --log-file docs/log_hygiene_00a5647.log
node --import tsx scripts/tests/test_post_55979bb_full_closure.ts
node scripts/check-release-report-integrity.mjs
```

---

## 4. Kết Quả Thực Tế & Bảng Đo Pixel Trực Tiếp Trước / Sau (`Verified Results`)

### 4.1. Chỉ Số 10 Cổng Phát Hành, Deploy & Bảo Mật Live (Trích Xuất Tự Động Từ [`docs/release_metrics_00a5647.json`](release_metrics_00a5647.json))

| Hạng Mục Kiểm Chứng | Kết Quả Thực Tế (`00a5647`) | Tệp Bằng Chứng |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10 PASS`** (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`) | [`release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1, Pass 2 & Auto-Ratchet** | `tscPass1=0`; **`tscPass2=1,558 <= 1,563`** (`delta=-43` vs `1,601`, `diffBaseSha="726d6bc"`, **`checkedChangedTsFiles=32`**, `perFileDiffZeroPassed=true`, `0` regressions; đã hạ trần `tsc-baseline.json` **`1,563 → 1,558`** tại `baselineSha="00a5647"` + Suite `#62` `10/10 PASS`) | [`tsc_check_success.log`](tsc_check_success.log), [`tsc_full_check.log`](tsc_full_check.log), [`tsc_ratchet_00a5647.log`](tsc_ratchet_00a5647.log) |
| **Rule 10 / i18n (`85/85`) / 6-Lang / Hygiene** | `check:rule10=0` (`TOTAL_VIOLATIONS=0`); `check:i18n=0` (**`85/85` tệp UI**, `0` vi phạm); `check:locale-parity=0` (**`5,618/5,618 × 6`** `vi,en,zh,lo,th,ru`); `check:report-integrity=0`; log hygiene **`checked=188, failed=0`** (`HYGIENE_STRICT_CHECKED=21`, `sha=00a5647`) | [`rule10_secrets_check.log`](rule10_secrets_check.log), [`i18n_check.log`](i18n_check.log), [`locale_parity_check.log`](locale_parity_check.log), [`report_integrity_check.log`](report_integrity_check.log), [`log_hygiene_00a5647.log`](log_hygiene_00a5647.log) |
| **Lean Budgets & Exact Artifact Match** | **`leanMatchesDeployExact=true`**: `index-BmCZBLqL.js = 163,267 B (159.44 KiB < 650 KiB)`, **`AdminApp-C_BNvzYf.js = 260,113 B (254.02 KiB < 600 KiB`, dư `345.98 KiB`)**, `locale-vi = 314.58 KiB`, `locale-en = 263.59 KiB`, `zh = 260.24 KiB`, `lo = 528.70 KiB`, `th = 553.60 KiB`, `ru = 460.05 KiB` (tất cả `< 650 KiB`), **`_worker.js = 8,308,564 B (7.92 MiB <= 10 MiB)`**, `dist = 2,594 files / 77,981,459 B (74.37 MiB)` | [`lean_check.log`](lean_check.log), [`release_metrics_00a5647.json`](release_metrics_00a5647.json) |
| **Full Regression Suites (`70/70`)** | **`70/70` bộ PASS** (**`356` `✅` + `22` `✓` = `378` pass markers**, `0` failed; gồm **Suite `test_shopee_ui_facelift` `5/5`**, **Suite `#61` 6-Lang `7/7`**, **Suite `#62` `10/10`**, **Suite `#55` `8/8`**, **Suite `#56` `7/7`**, **Suite `#58` `8/8`**, `test_ui_sync_and_admin_refresh` `8/8`, Seller Portal `48/48`) + `cartRiskBrowser` PASS | [`test_suite_full.log`](test_suite_full.log), [`cart_risk_browser.log`](cart_risk_browser.log) |
| **D1 `86/86` & Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,594/2,594`, `digest=18bb0dde0490c12f...`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations total=86`, `hot_idx_0086=28/28`), Shop `https://bc612964.universal-mall-shop.pages.dev` (`134` uploaded), Admin `https://7b649724.admin-universal-mall.pages.dev` (`134` uploaded), **`DEPLOY_ALL_EXIT=0`** | [`deploy_all_00a5647.log`](deploy_all_00a5647.log) |
| **Live Pages, Policy & Security Probes** | `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=00a5647` cả 2 miền, `shop_d1_ms: 7–11 ms [9,8,7,11,7]`, `admin_d1_ms: 6–8 ms [6,8,6,6,8]`); **`36/36`** policy routes `200 OK`; Live HTTP Security Probes **`8/8 PASS`** (`PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `SHOP_X_BUILD_ID=00a5647`, `ADMIN_X_BUILD_ID=00a5647`, `LIVE_SECURITY_PROBES_EXIT=0`) | [`verify_pages_release_00a5647.log`](verify_pages_release_00a5647.log), [`verify_policy_links_00a5647.log`](verify_policy_links_00a5647.log), [`live_security_probes_00a5647.log`](live_security_probes_00a5647.log) |
| **Live 6-Locale Headless Chrome CDP (`1366×768` & `390×844`)** | **`25/25 PASS` (`BROWSER_QA_EXIT=0`, `CONSOLE_ERRORS=0`)**: Đo pixel trực tiếp trên `https://universal-mall-shop.pages.dev` qua `/`, `/store`, `ProductDetailModal`, `/san-gia` và cả `6` ngôn ngữ (`vi, en, zh, lo, th, ru`) | [`browser_qa_00a5647.log`](browser_qa_00a5647.log), [`visual_evidence/shopee_ui_facelift_11_12/`](visual_evidence/shopee_ui_facelift_11_12/) |

### 4.2. Bảng Đối Chiếu Số Đo Pixel Trực Tiếp Trước & Sau Nâng Cấp (`Live Chrome CDP Ground Truth`)

| Chỉ Số Trực Quan & Trải Nghiệm | Trước Nâng Cấp | Mục Tiêu Chuẩn Shopee | Đo Thực Tế Live (`00a5647`) | Đánh Giá |
| :--- | :--- | :--- | :--- | :--- |
| **Chiều cao Header PC (`1366×768`)** | `165px` (3 dải lệch màu Đỏ/Teal) | `<= 122px` (2 tầng đồng màu) | **`112px`** (`Topbar 27px + Sticky 85px`, đồng màu gradient) | **PASS (`-53px`)** |
| **Đỉnh kệ / thẻ đầu `Flash Sale` PC (`1366×768`)** | `y = 765px` (chìm sát đáy màn hình) | `y <= 630px` | **`y = 551px` (khung) / `y = 622px` (thẻ đầu)** | **PASS (`-143px`)** |
| **Đỉnh kệ / thẻ đầu `Flash Sale` Mobile (`390×844`)** | `y = 1116px` (khuất hẳn dưới màn đầu) | `y <= 680px` | **`y = 603px` (khung) / `y = 670px` (thẻ đầu)** | **PASS (`-446px`)** |
| **Bề rộng thẻ sản phẩm 2 cột `/store` (`390×844`)** | `149.2px` (bị bóp bởi `p-4` lồng) | `>= 174px` | **`181.0px`** (`0` va chạm nhãn giao hàng & nút Tim) | **PASS (`+31.8px`)** |
| **Thanh Sắp Xếp ghim đỉnh `/store` (`scrollY = 500`)** | Chưa có (lặp ô search thứ 2) | Dính khít dưới Sticky Header | **PC `top = 86px` (dưới `85px`) · Mobile `top = 104px` (`gap = 0px`)** | **PASS (`0` search lặp)** |
| **Click chuột thật `store-card-find-similar-btn`** | Nút dày chiếm chiều cao thẻ | Thanh chân `25px`, mở Top-Layer modal | **Click `(245, 444)` (`202×25px`) ➔ mở `SimilarProductsModal` (`2` thẻ)** | **PASS (`100%` E2E)** |
| **Thứ tự `ProductDetailModal` Mobile (`390×844`)** | Ảnh `order-2` ở đáy, Mua trước Chọn gói | Ảnh `1:1` ở đầu, Chọn gói trước Mua | **`Gallery y=164px (260px)` < `Panel y=440px` < `Gói y=642px` < `Mua y=788px`** | **PASS (`1` ảnh LCP)** |
| **Thanh ghim đáy Modal Mobile (`390×844` × 6 tiếng)** | Thiếu nút `Chat` nhanh với shop | `Chat \| Thêm Giỏ \| Mua Ngay`, `0px` tràn | **`Chat (48×44px)` (`Chat`/`客服`/`ແຊັດ`/`แชท`/`Чат`), `stickyOverflowPx = 0`** | **PASS (`6/6` ngôn ngữ)** |
| **Nhận diện Đa Ngành & Vệ sinh mặt tiền** | `/logo.webp` `CODE GAME` + chip `"Test"` | `/mall-logo.svg` + `0` chip `"Test"` | **`/mall-logo.svg` (`1,174 B`, `200 OK`), `hasSyntheticTestChip = false`** | **PASS (`0` xóa D1)** |
| **Tràn ngang, Ảnh vỡ, Rò chữ Việt & Console** | Popup tím tối + `Chat Nhanh` đè `/san-gia` | `overflowPx = 0`, `0` lỗi, `0` rò VI | **`overflowPx = 0`, `brokenImages = 0`, `hasViLeak = false`, `CONSOLE_ERRORS = 0`** | **PASS (`25/25`)** |

### 4.3. Bộ Bằng Chứng Trực Quan WebP Đã Nén (`<= 350 KB`, Lưu Trong Repo)
- [`live_00a5647_home_vi_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_home_vi_pc_1366x768.webp) (`79,822 B` / `77.95 KiB` — Trang chủ `/` PC `1366×768`: Header 2 tầng `112px`, `/mall-logo.svg`, kệ `Flash Sale` hiện rõ ngay ở `y = 551px`)
- [`live_00a5647_store_vi_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_vi_pc_1366x768.webp) (`76,176 B` / `74.39 KiB` — Cửa hàng `/store` PC `1366×768`: Bộ lọc 2 tầng, Thanh Sắp Xếp chuẩn Shopee, thẻ gọn kèm thanh chân `Tìm sản phẩm tương tự`)
- [`live_00a5647_modal_vi_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_modal_vi_pc_1366x768.webp) (`54,428 B` / `53.15 KiB` — `ProductDetailModal` PC `1366×768`: Chọn gói `y = 363px` nằm phía trên nút `Thêm vào giỏ` `y = 590px`)
- [`live_00a5647_home_vi_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_home_vi_mobile_390x844.webp) (`99,362 B` / `97.03 KiB` — Trang chủ `/` Mobile `390×844`: Dải icon & danh mục 1 hàng trượt ngang, sản phẩm `Flash Sale` lộ diện ngay ở `y = 603px` + Bottom Nav 5 tab)
- [`live_00a5647_store_vi_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_vi_mobile_390x844.webp) (`110,266 B` / `107.68 KiB` — Cửa hàng `/store` Mobile `390×844`: Thẻ 2 cột rộng `181px`, nhãn giao hàng tách dưới tiêu đề `0` đè nút Tim)
- [`live_00a5647_modal_vi_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_modal_vi_mobile_390x844.webp) (`73,238 B` / `71.52 KiB` — `ProductDetailModal` Mobile `390×844`: Ảnh Gallery `260×260px` ngay trên đầu + thanh ghim đáy `Chat | Wishlist | Thêm Giỏ | Mua Ngay`)
- [`live_00a5647_store_en_pc_1366x768.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_en_pc_1366x768.webp) (`76,326 B` / `74.54 KiB` — `/en/store` Tiếng Anh PC `1366×768`: `Sort by Popular | Latest | Top Sales | Price | In Stock`, `0` rò tiếng Việt)
- [`live_00a5647_store_zh_mobile_390x844.webp`](visual_evidence/shopee_ui_facelift_11_12/live_00a5647_store_zh_mobile_390x844.webp) (`107,596 B` / `105.07 KiB` — `/zh/store` Tiếng Trung Mobile `390×844`: `排序方式 综合推荐 | 最新上架 | 最热销 | 价格`, `overflowPx = 0`, `0` rò tiếng Việt)

---

## 5. Commit ID & Thông Điệp Lưu Trạng Thái Ổn Định (`Commit Hash`)

- **Commit mã nguồn sản xuất đang chạy Live (`X-Build-Id`)**: **`00a5647`** (`00a56479fab29ec0a638f9bfd3a50ea734511f61`) — `feat(storefront): Shopee-standard UI facelift across PC 1366x768 & Mobile 390x844 (2-tier header, above-the-fold, 181px cards, sticky sort bar, 3-block modal, 6 locales & Suite #67)`

---

## 6. Lệnh Khôi Phục An Toàn (`Rollback Method`)

> Đợt nâng cấp này là thuần giao diện Frontend & từ điển 6 ngôn ngữ (**`0` migration D1 mới**, `0` thay đổi schema/dữ liệu trên `47webdanganh`). Nếu cần quay lại giao diện trước `00a5647` mà không phá hủy lịch sử Git:

```bash
git revert 00a5647
git push origin main
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
```
