# Báo Cáo Triển Khai Trọn Gói: 10 Danh Mục Số SSOT (`5×2`), Cờ Quốc Gia Thanh Toán SVG Bên Ngoài Sàn, Nâng Cấp Cờ SVG `LanguageSelector` & Migration D1 `0109` (`v1.2 Final`)

- **Ngày hoàn tất:** `16/12/2026`
- **Kế hoạch gốc:** [`docs/KE_HOACH_DANH_MUC_SO_VA_QUOC_GIA_THANH_TOAN_16_12.md`](KE_HOACH_DANH_MUC_SO_VA_QUOC_GIA_THANH_TOAN_16_12.md) (`v1.2 Final`)
- **Commit code cuối đã kiểm chứng & triển khai:** `31c5faf0` (`31c5faf003a54e94a946811eb2338d8d5b785045`)
- **Miền sản xuất đã triển khai đồng bộ:**
  - Web Khách: `https://universal-mall-shop.pages.dev` (Preview: `https://9da841f2.universal-mall-shop.pages.dev`, `X-Build-Id=31c5faf0`)
  - Web Quản Trị: `https://admin-universal-mall.pages.dev` (Preview: `https://ec4840b5.admin-universal-mall.pages.dev`, `X-Build-Id=31c5faf0`)
- **Trạng thái nghiệm thu:** **10/10 Cổng Clean-Worktree PASS (`0` skipped, `DIRTY_FILES=0`) · `109/109` Suites PASS (`571` pass markers) · D1 `109/109` (`has_0109=true`) · Cold Review `SIGN_OFF: PASS` (`0 P0 / 0 P1 / 0 P2`) · Visual QA `5/5` WebP `VISUAL_INSPECTION: PASS` · Rule 15 `` `$0` `` (`0` gói npm mới, `0` CDN ngoài, `0` binding Cloudflare trả phí)**

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Triển Khai (5 Quyết Định & 6 Ràng Buộc Cứng `v1.2 Final`)

1. **Chuẩn hóa 10 Danh Mục Số SSOT (`5×2` Desktop / `2×5` Mobile) + Nút `Tất cả`**:
   - Trước đợt này, lưới danh mục ngoài sàn trộn lẫn danh mục vật lý và thiếu một nguồn chân lý duy nhất thuần TypeScript giữa Frontend, API sản phẩm Seller và SEO.
   - Đã chuẩn hóa 10 danh mục sản phẩm số (`software-keys`, `ai-tools`, `agent-resources`, `code-templates`, `work-templates`, `design-media`, `ebooks-courses`, `vouchers-cards`, `tickets-vip`, `other-digital`, gộp Thẻ game/Giftcode vào `vouchers-cards`) trong [`src/config/digitalCategories.ts`](../src/config/digitalCategories.ts) (`0` import React/DOM), ẩn mặc định 3 danh mục vật lý cũ (`Thời trang`, `Mỹ phẩm`, `Thiết bị số`) trong Admin, giữ nguyên `LEGACY_CATEGORY_ALIAS_MAP` cho sản phẩm D1 cũ và chặn không làm lọt hàng vật lý cũ (`home_living`/`food_grocery`/`other`) vào `other-digital`.
2. **Inline SVG Flag `< 4 KiB` (`0 npm`, `0` CDN ngoài) cho Cả Cờ Quốc Gia Thanh Toán lẫn `LanguageSelector`**:
   - Windows không hiển thị màu cho ký tự cờ emoji Unicode (rơi về chữ xám `US`/`VN`). Đã xây dựng [`src/components/common/CountryFlagSvg.tsx`](../src/components/common/CountryFlagSvg.tsx) (`4,072 B < 4 KiB` mã nguồn thô; hỗ trợ `22` quốc gia + `EU` + `GLOBAL`, viền tương phản rõ trên nền sáng/tối, chuẩn `aria-hidden="true"` vs `role="img"`) và nâng cấp đồng bộ [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx) cho cả 6 ngôn ngữ (`US`, `CN`, `TH`, `VN`, `LA`, `RU`).
3. **Soft-Boost theo `CF-IPCountry` (`$0`), Lọc Cứng Theo Ý Muốn & Pre-Select Cổng Thanh Toán**:
   - Edge SSR (`functions/services/geo_language_service.ts` & `functions/_worker.ts`) tiêm `window.__WCG_GEO__` (lọc nghiêm ngặt `/^[A-Z]{2}$/`, loại `'XX'`/`'T1' → null`, ánh xạ `EUROZONE_ISO_SET → 'EU'`) kèm **khóa chống HTML Cache Poisoning `$0`**: phân mảnh `?__geo=` trên cả 2 khối `cfCache` và bắt buộc `Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` + `Vary: CF-IPCountry, Cookie`.
   - Tuyệt đối **không** đưa `CF-IPCountry` vào JSON công khai `/api/sync-lite`.
   - Khách mới vào sàn mặc định xem `Tất cả quốc gia` (ưu tiên mềm sản phẩm hỗ trợ khu vực khách); chỉ lọc cứng khi khách bấm chọn lá cờ (bền qua `F5` nhờ miễn trừ `wcg_buyer_payment_country_v1` khỏi vòng đổi tiền tố `wcg_ → pine_` của `index.html`) và tự chọn sẵn cổng thanh toán khớp trong `ProductCheckoutModal` & `CartDrawerModal`.
4. **Chống Treo Cờ Giả (`MANUAL`), Tính Theo `payeeSellerId` & Ẩn Cờ Trên `EXTERNAL_LINK`**:
   - `PUT /api/seller/payment-country` bắt buộc `OWNER` + `MEMBER_SESSION` (chặn `wcg_sk_*`/`wcg_ai_usr_*` với `403 INTERACTIVE_SESSION_REQUIRED`), kiểm Auth `401/403` trước `admin_lock` (`ISSUE-424`), và chặn cứng `HTTP 400 PAYMENT_COUNTRY_GATEWAY_REQUIRED` kèm gợi ý mở cổng nếu `payeeSellerId` chưa bật cổng nội địa/tiền tệ khớp đúng quốc gia ghim (tuyệt đối cấm mượn Crypto/x402 toàn cầu xác thực cờ nội địa).
   - Nếu về sau shop tắt cổng hoặc bị Admin khóa (`POST /api/admin/sellers/:id/payment-country-lock`), tầng hiển thị tự động rơi về `AUTO`.
   - Sản phẩm bán lại liên shop (`SUPPLIER_DIRECT`/`RESELLER_DIRECT`) tính cờ theo đúng `payeeSellerId` (cả trên `/api/sync-lite` lẫn `/api/stores/:slug`, khóa cờ UQR khi đối tác tạm ngưng); sản phẩm `EXTERNAL_LINK` luôn ẩn cờ (`null`).
5. **Bảo Toàn Toàn Bộ 6 Ràng Buộc Kỹ Thuật Cứng**:
   - `th-CaTs5ft3.js`: **`648.49 KiB < 650 KiB`** (`+0 B` trong `src/locales/*.json`; 100% khóa mới đặt vào 18 gói lười `src/locales/packs/{storefront,seller,admin-ops}-{vi,en,zh,th,lo,ru}.json`, tên 22 quốc gia dùng `Intl.DisplayNames`).
   - `functions/_worker.ts`: **`3,550 <= 3,600`** dòng (`+0` route, 2 endpoint mới gắn vào `functions/routes/seller_gateways_routes.ts`).
   - `dist/_worker.js`: **`7,532,847 B` (`7.18 MiB`)**, chỉ tăng **`+14,981 B` (`+14.63 KiB <= 15.00 KiB`)** so với mốc `a384d728` (`7,517,866 B`) nhờ tách `src/config/sellerProductSanitizers.ts`, `/*#__PURE__*/` và hợp nhất `invalidateSellerPaymentCountryCache`.
   - `ALL_SELLER_TABS.length === 17` giữ nguyên (`SellerPaymentCountryCard` nhúng trong `SellerSepayManager.tsx`).
   - `Pine Game Store` (`sel_1796908804351_w5l85`) nguyên vẹn `ACTIVE`, `0` thao tác thử nghiệm trên gian hàng này.

---

## 2. Danh Sách Tệp Đã Tạo / Sửa Đổi

| Nhóm | Tệp Chính | Vai Trò |
| :--- | :--- | :--- |
| **SSOT & SVG Flag** | `src/config/digitalCategories.ts`, `src/config/sellerProductSanitizers.ts`, `src/components/common/CountryFlagSvg.tsx` | 10 danh mục số thuần TS + alias map; tách sanitizer chống phình `_worker.js`; cờ SVG nội sinh `< 4 KiB` (`22` nước + `EU` + `GLOBAL`). |
| **Migration `0109` (Bộ 3 D1)** | `functions/migrations/0109_digital_categories_and_payment_country_v1.sql`, `schema/d1_prod_schema.sql`, `scripts/verify-and-apply-d1-migrations.mjs` | Thêm `payment_country_mode`, `payment_country_override`, `payment_country_admin_locked`, `payment_country_locked_reason` + chỉ mục trên `sellers` và đồng bộ xác minh tự động `109/109`. |
| **Backend & Edge SSR** | `functions/services/payment_country_service.ts`, `functions/services/geo_language_service.ts`, `functions/api/seller/payment-country.ts`, `functions/api/admin/sellers/[id]/payment-country-lock.ts`, `functions/routes/seller_gateways_routes.ts`, `functions/_worker.ts`, `functions/services/d1_service.ts`, `functions/api/sync-lite.ts`, `functions/api/stores/[slug]/index.ts`, `functions/api/seller/products/{index,[id]}.ts`, `functions/api/seller/{sepay,momo,crypto,alipay,qr-gateways}/*` | Đánh giá cờ chống treo giả theo `payeeSellerId` + `EUROZONE_ISO_SET → EU`; `O(1)` batch Map chống N+1 D1; `window.__WCG_GEO__` + khóa chống Cache Poisoning `$0`; làm mới `catalog_epoch` & Edge cache tức thì. |
| **Storefront UI** | `src/utils/paymentCountryClient.ts`, `src/components/common/PaymentCountryBadge.tsx`, `src/components/LanguageSelector.tsx`, `src/components/ProductCard.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/StoreView.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/ProductCheckoutModal.tsx`, `src/components/cart/CartDrawerModal.tsx`, `src/types/game.ts`, `src/config/homepageSections*.ts`, `src/config/sellerIndustries.ts`, `src/data/industryPresets.ts`, `index.html` | Lưới 10 danh mục `5×2`/`2×5` + phụ đề 10 danh mục số + nút `Tất cả`; thanh lọc quốc gia `flex-wrap` dưới `categories_grid`; badge cờ SVG + tooltip accessible; cờ SVG 6 ngôn ngữ; tự pre-select cổng Checkout; bền lọc `F5`. |
| **Seller / Admin & 18 Gói Locale** | `src/components/seller/SellerPaymentCountryCard.tsx`, `src/components/seller/SellerSepayManager.tsx`, `src/components/seller/SellerProductEditorModal.tsx`, `src/admin/modules/HomepageSectionsModule.tsx`, `src/admin/modules/SellerModerationModule.tsx`, `src/locales/packs/{storefront,seller,admin-ops}-{vi,en,zh,th,lo,ru}.json`, `scripts/check-hardcoded-i18n.cjs` | Thẻ cấu hình quốc gia thanh toán Seller (`AUTO`/`MANUAL`); cập nhật bộ chọn 10 danh mục & ẩn mặc định 3 mục vật lý trong Admin; nút khóa/mở cờ Admin (`table-fixed w-full`, `AccessibleModalShell`); `IN_SCOPE 187/187`. |
| **Kiểm Thử & Phản Biện** | `scripts/tests/test_digital_categories_and_payment_country.ts`, `package.json`, `scripts/tests/test_ch3_x402_webmcp_passkeys.ts`, `scripts/tests/test_digital_subsections_en_default_geo_ip.ts`, `scripts/tests/test_multi_industry_seller_10_images.ts`, `docs/cold_review_31c5faf0.md` | **Suite `#109`** (`9/9 PASS`), cập nhật 3 bộ test cũ theo 10 danh mục số, đóng sạch `7/7` phát hiện của `cold-reviewer` (`SIGN_OFF: PASS`). |

---

## 3. Kiểm Thử & 10 Cổng Clean-Worktree Đã Chạy Trên SHA `31c5faf0`

Trích xuất tự động từ [`docs/release_metrics_31c5faf0.json`](release_metrics_31c5faf0.json) và [`docs/release_verification_summary.json`](release_verification_summary.json) (`DIRTY_FILES=0`, `cleanWorktree=true`, **`10/10` PASS, `0` skipped**):

| Cổng | Kết Quả | Số Liệu Trích Xuất Thật (`31c5faf0`) | Tệp Log Bằng Chứng |
| :--- | :--- | :--- | :--- |
| `1/10` TSC Pass 1 (`tsconfig.homepage.json`) | **PASS** | `exitCode = 0` (`0` lỗi) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| `2/10` TSC Pass 2 + Per-File Ratchet | **PASS** | **`1,222 <= 1,224`** (`baselineCurrent=1,601`, `delta=-379`, `checkedChangedTsFiles=186`, `perFileDiffZeroPassed=true`) | [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/tsc_ratchet_31c5faf0.log`](tsc_ratchet_31c5faf0.log) |
| `3/10` Rule 10 Secrets Scan | **PASS** | `0` vi phạm | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) |
| `4/10` Hardcoded i18n (`check:i18n`) | **PASS** | `IN_SCOPE 187/187`, toàn sàn `209/209` (`0/0` vi phạm) | [`docs/i18n_check.log`](i18n_check.log) |
| `5/10` Locale Parity 6 Ngôn Ngữ | **PASS** | `6,729 × 6` khóa nền + `6` gói phân khu × `6` ngôn ngữ (`0` lệch) | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| `6/10` Lean Budget & Exact Manifest | **PASS** | `_worker.js = 7,532,847 B (7.18 MiB, +14.63 KiB vs a384d728)` · `th-CaTs5ft3.js = 648.49 KiB (< 650 KiB)` · `AdminApp-CP5oLUWm.js = 236.32 KiB (margin 363.68 KiB)` · `dist = 2,652 files (78.25 MiB)` · **`leanMatchesDeployExact = true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_31c5faf0.json`](release_metrics_31c5faf0.json) |
| `7/10` Toàn Bộ Bộ Kiểm Thử (`--all`) | **PASS** | **`109/109` suites PASS** (`549 ✅ + 22 ✓ = 571` pass markers, `0` failed; Suite `#109` `9/9 PASS`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| `8/10` Cart Risk Browser | **PASS** | `exitCode = 0` | [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| `9/10` Report Integrity | **PASS** | `exitCode = 0` | [`docs/report_integrity_check.log`](report_integrity_check.log) |
| `10/10` UTF-8 Log Guard | **PASS** | `exitCode = 0` (`317/317` tệp sạch, `0` BOM/UTF-16) | [`docs/utf8_log_guard.log`](utf8_log_guard.log) |

---

## 4. Kết Quả Thực Tế Trên Production Live & Kiểm Chứng Trực Quan (`31c5faf0`)

### 4.1. Triển Khai Build-Once, D1 `109/109` & Live HTTP Probes
- **Deploy Build-Once ([`docs/deploy_all_31c5faf0.log`](deploy_all_31c5faf0.log))**: `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`2,652/2,652`, `digest=6b27dbc1e8057c75`), `D1_MIGRATE_VERIFY_EXIT=0` (**`schema_migrations total=109`**, `has_0109=true`, `pc_0109_cols=true`, `pc_0109_idx=true`, `has_0109_state=true`), Shop `149` uploaded (`https://9da841f2.universal-mall-shop.pages.dev`), Admin `149` uploaded (`https://ec4840b5.admin-universal-mall.pages.dev`).
- **Live Security Probes ([`docs/live_security_probes_31c5faf0.log`](live_security_probes_31c5faf0.log))**: **`PROBES_PASSED=8/8, PROBES_FAILED=0`**, cả 2 miền trả `X-Build-Id=31c5faf0`.
- **Policy Links, Sitemap & Anti-Fake MOIT ([`docs/live_policy_links_31c5faf0.log`](live_policy_links_31c5faf0.log))**: **`36/36 routes HTTP 200 OK`**, `/sitemap.xml 14/14`, Anti-Fake MOIT PASS.
- **Live Probes `0109` ([`docs/live_probes_0109_31c5faf0.log`](live_probes_0109_31c5faf0.log))**: **`ok: true`** — `/en/` và `/vi/` trả `Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` + `window.__WCG_GEO__={"country":"VN","paymentCountry":"VN"}`; `/api/sync-lite` `leaksWcgGeo=false` và sản phẩm thật `sprod_1796904711186_hy6mi` tự suy diễn `payment_display_country: "VN"` (`verified: true`); `Pine Game Store` nguyên vẹn `ACTIVE`; `PUT /api/seller/payment-country` & `POST /api/admin/sellers/sel_test/payment-country-lock` ẩn danh trả `401`.

### 4.2. Kiểm Chứng Trực Quan Trình Duyệt (`1366×768` & `390×844`, `/vi/` & `/en/`)
> **Ghi chú minh bạch theo `GEMINI.md §1`:** Phiên làm việc hiện tại chưa gắn máy chủ MCP `chrome-devtools`; đã tự động chuyển sang phương án dự phòng **Headless Chromium CDP thật** điều khiển trực tiếp miền live `https://universal-mall-shop.pages.dev` trên đủ 4 khung nhìn + kiểm tra tương tác bấm chọn lọc cờ & tải lại trang (`F5`), xuất 5 ảnh WebP (`<= 350 KB`) và gửi subagent chỉ đọc độc lập (`0109 Visual QA Inspector v2`) thẩm định từng điểm ảnh (**`VISUAL_INSPECTION: PASS`**).

| Ảnh WebP (`docs/visual_evidence/0109_categories_payment_country_16_12/`) | Dung Lượng | Khung Nhìn | Chỉ Số DOM & Kết Quả Thẩm Định Độc Lập |
| :--- | :---: | :---: | :--- |
| [`vi_desktop_1366x768.webp`](visual_evidence/0109_categories_payment_country_16_12/vi_desktop_1366x768.webp) | `67.1 KB` | `1366×768` (`/vi/`) | **PASS** — 10 danh mục số `5×2` + `(10 Danh Mục Số Chính Hãng)`, thanh lọc quốc gia cờ SVG màu rõ, thẻ `"Test"` hiện badge cờ `VN` sắc nét không bị che, `overflow=0`, `clipRight=0`, `brokenImgs=0`, `consoleErrs=0`, `netErrs=0`. |
| [`vi_desktop_1366x768_lang_dropdown_svg.webp`](visual_evidence/0109_categories_payment_country_16_12/vi_desktop_1366x768_lang_dropdown_svg.webp) | `71.4 KB` | `1366×768` (`/vi/`) | **PASS** — Dropdown `NGÔN NGỮ` mở hiển thị đủ **6 cờ SVG màu sắc nét** (`US, CN, TH, VN, LA, RU`, `dropdownSvgs=13`), chữ Thái (`ไทย · Thai`) & Lào (`ລາວ · Lao`) rõ nét, `0` ký tự vỡ `▯`. |
| [`en_desktop_1366x768.webp`](visual_evidence/0109_categories_payment_country_16_12/en_desktop_1366x768.webp) | `64.5 KB` | `1366×768` (`/en/`) | **PASS** — 10 danh mục số EN `5×2` + `(10 Official Digital Categories)`, thanh lọc `All countries / Global / Vietnam 1`, thẻ `"Test"` hiện badge cờ `VN` không bị che, `overflow=0`, `clipRight=0`. |
| [`vi_mobile_390x844.webp`](visual_evidence/0109_categories_payment_country_16_12/vi_mobile_390x844.webp) | `78.7 KB` | `390×844` (`/vi/`) | **PASS** — Lưới `2×5` cân đối, thanh lọc `flex-wrap` không cắt chữ phải (`filterBarMaxClipRightPx=0`), thẻ `"Test"` & badge cờ `VN` hiển thị trọn vẹn không bị che, `overflow=0`. |
| [`en_mobile_390x844.webp`](visual_evidence/0109_categories_payment_country_16_12/en_mobile_390x844.webp) | `74.8 KB` | `390×844` (`/en/`) | **PASS** — Lưới `2×5` EN, thanh lọc `flex-wrap` không cắt chữ phải (`filterBarMaxClipRightPx=0`), thẻ `"Test"` & badge cờ `VN` hiển thị trọn vẹn, `overflow=0`. |

- **Kiểm chứng bền trạng thái qua `F5` ([`visual_qa_31c5faf0.json`](visual_evidence/0109_categories_payment_country_16_12/visual_qa_31c5faf0.json))**: Bấm chip `payment-country-chip-VN` → lưu `VN` → `Page.reload()` (`F5`) → giữ nguyên `vnPressedAfterReload="true"`, `pineAfterReload="VN"`, `badgesAfterReload=1`.

---

## 5. Chuỗi Commit & Bằng Chứng Đã Lưu Trong Repo

- **Chuỗi commit code trên `main` (từ mốc `99e64522`):**
  1. `aaa12331` — `feat(ssot): add 10 digital categories SSOT and inline SVG CountryFlagSvg (<4 KiB)`
  2. `6fce3597` — `feat(backend): Migration 0109 payment country flags, Edge SSR geo & 10 digital categories (Suite #109)`
  3. `20062fb4` — `feat(storefront-ui): 10 digital categories 5x2 grid, payment country badge/filter/auto-select & SVG flags`
  4. `2a31a2f3` — `feat(portal-admin-i18n): add Seller payment country config, 10-category editor/admin controls, 6-locale packs & updated legacy tests`
  5. `bbe87543` — `test(suite78): align category icon check with renderDigitalCategoryIcon`
  6. `98e71f50` — `perf(worker): extract sellerProductSanitizers & deduplicate cache invalidation (delta +14.60 KiB <= 15 KiB)`
  7. `e0797cd2` — `fix(cold-review): seal second SSR cache geo-shard, affiliate payee flag, physical filter & P2 fixes`
  8. `90a483e0` — `fix(qr-gateways): pass request origin to serializeSellerQrGatewayPublic (Suite #108)`
  9. `89538b46` — `feat(storefront): show Payment Country filter bar under 5x2 categories & SVG badges on Flash Sale + StoreView`
  10. `bc574847` — `fix(storage): exempt wcg_buyer_payment_country_v1 from index.html wcg_->pine_ boot migration (F5 persistence)`
  11. `31c5faf0` — `fix(ui): wrap mobile payment country filter chips and show 10-category header subtitle (6 langs)`
- **Bằng chứng UTF-8 trong `docs/`:** `release_metrics_31c5faf0.json`, `release_verification_summary.json`, `tsc_ratchet_31c5faf0.log`, `log_hygiene_31c5faf0.log`, `deploy_all_31c5faf0.log`, `live_security_probes_31c5faf0.log`, `live_policy_links_31c5faf0.log`, `live_probes_0109_31c5faf0.log`, `cold_review_31c5faf0.md`, và `visual_evidence/0109_categories_payment_country_16_12/`.

---

## 6. Quy Trình Khôi Phục (`Rollback`)

Migration `0109` hoàn toàn cộng thêm cột mới có `DEFAULT` an toàn (`payment_country_mode DEFAULT 'AUTO'`, `payment_country_override DEFAULT NULL`, `payment_country_admin_locked DEFAULT 0`), tương thích ngược 100% với bản trước `99e64522` (không cần xóa cột D1 khi hoàn tác):

```powershell
# 1. Hoàn tác an toàn toàn bộ chuỗi thay đổi về mốc ổn định trước 0109 (99e64522) bằng git revert (Zero Destructive Git)
git revert --no-commit 99e64522..HEAD
git commit -m "revert: rollback Migration 0109 digital categories & payment country flags"

# 2. Kiểm chứng & triển khai lại đồng bộ 2 miền Pages
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```

---

### Modern Web Guidance

Applied upstream guidance from `icons` and `tooltip` during implementation of `CountryFlagSvg.tsx` and `PaymentCountryBadge.tsx`:
- `icons`: `"Mark decorative SVGs with aria-hidden=\"true\" and give the containing control its own accessible name"` and `"Whichever method you choose, make sure that all icons have a contrast of at least 3:1 against their backgrounds in light and dark color schemes."`
- `tooltip`: `"Dismissible: Users must be able to dismiss the tooltip without moving pointer hover or keyboard focus (e.g., by pressing the Escape key)."` / `"Hoverable: The pointer must be able to move over the tooltip content itself without the tooltip disappearing."` / `"Do not add aria-haspopup or a live region to any hint."` / `"DO NOT move focus into the target when interest is shown (no autofocus, no focus() in an interest listener)."`
