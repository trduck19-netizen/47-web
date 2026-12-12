# Báo Cáo Triển Khai Mục Con Số, Tiếng Anh Mặc Định (`en`), Định Tuyến Geo-IP (`CF-IPCountry`) & `Tiếng Việt` Tại Vị Trí #4

- **Ngày hoàn tất**: `12/12/2026` (UTC `2026-12-12T12:58Z`)
- **Commit code sản xuất**: [`521633e`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.git/refs/heads/main) (`521633e6ca975fa48cf2caa6220bfa923b03b263`, chuỗi commit trên `main`: `9b1ce09` [Track 1 Edge Geo-IP & `/vi/*` SSR] → `0ef455c` [Track 2 Digital Subsections, EN Default & VI `#4`] → `e70c04f` [Track 3 Seams, Suite `#78` & Đồng Bộ `11` Test] → `521633e` [Khắc Phục `LanguageSeoHead`, `SellerProductEditorModal` & `CATEGORY_EMOJI_FALLBACK` theo kiểm toán `@geo-verifier`])
- **Cloudflare Pages Deployments (Verified Dist Manifest `DIST_MANIFEST_VERIFIED=true`, Digest `7c7c7ae3325b19b63b5abb1a1e5368ce67a0c357284b16c0050159731b7718dc`)**:
  - **Client Storefront (`universal-mall-shop`)**: `https://d0fd2af4.universal-mall-shop.pages.dev` (`https://universal-mall-shop.pages.dev`, `DEPLOY_SHOP_UPLOADED=100`, `X-Build-Id=521633e`)
  - **Admin Console (`admin-universal-mall`)**: `https://dedd3450.admin-universal-mall.pages.dev` (`https://admin-universal-mall.pages.dev`, `DEPLOY_ADMIN_UPLOADED=100`, `X-Build-Id=521633e`)
- **CSDL D1 (`47webdanganh`)**: `90/90` migration giữ nguyên (`0` migration mới, `D1_MIGRATE_VERIFY_EXIT=0`).
- **Tài liệu metrics máy trích xuất**: [`docs/release_metrics_521633e.json`](release_metrics_521633e.json), [`docs/release_verification_summary.json`](release_verification_summary.json)

---

## 1. Nguyên Nhân Gốc Rễ & Mục Tiêu Triển Khai

1. **Mặc định Storefront còn giữ tiếng Việt (`vi`) tại gốc `/` và chưa định tuyến theo quốc gia (`CF-IPCountry`)**:
   - Trước đợt này, `DEFAULT_LANGUAGE` là `'vi'`, `index.html` khai báo `<html lang="vi">`, Edge SSR (`functions/_worker.ts`) đặt `x-default` trỏ về `/vi`, còn `ACTIVE_LANGUAGES` xếp `['vi', 'en', 'zh', 'lo', 'th', 'ru']`.
   - Khi chuyển sang chuẩn sàn quốc tế mặc định Tiếng Anh (`en`) tại gốc `/` và đặt `Tiếng Việt` tại vị trí `#4` (`index = 3` trong `['en', 'zh', 'th', 'vi', 'lo', 'ru']`), khách truy cập từ Việt Nam (`VN`) hoặc các quốc gia hỗ trợ (`CN/TW/HK/MO → zh`, `TH → th`, `LA → lo`, `RU/BY/KZ/KG → ru`) cần được Edge Worker `resolveEdgeGeoLanguageRedirect` điều hướng `302` **trước `cfCache.match`** mà không làm nhiễm bộ nhớ đệm Edge (header `Vary: CF-IPCountry, Cookie`, `Cache-Control: private, no-store`, `0` lần gọi `cfCache.put`), đồng thời tôn trọng cookie chủ động `pine_lang_pref` và bỏ qua bot/crawler (`UniversalMall-PolicyLinkVerifier`), non-HTML, `/api|/admin|/seller` và các slug pháp lý gốc không tiền tố.
2. **Mục con Trang chủ & Ngành hàng Người bán chưa ưu tiên sản phẩm số khi tắt Ví Sàn (`platform_wallet_enabled = false`)**:
   - `homepageSections.ts` mặc định bật các mục vật lý/ví (`shortcut_courier_shipping`, `shortcut_vietqr_topup`, `shortcut_lucky_wheel`, `shortcut_game_zone`, `cat_fashion`, `cat_beauty`, `cat_tech`) và `UniversalMallView.tsx` còn nhánh ghép nối độ dài `=== 7`.
   - Cần chuyển mặc định sang `8` lối tắt số (`shortcut_digital_deals` đăng ký chính thức trong `HOMEPAGE_SUBSECTIONS_REGISTRY`) + `6` tab danh mục số + nội dung Hero/Banner phụ `!platformWalletEnabled` + `11` ngành hàng người bán (`5` ngành số đứng đầu).
3. **Điểm nối & 2 lỗi chặn phát hiện trong hậu kiểm tiền phát hành (`@geo-verifier` `#163`)**:
   - `LanguageSeoHead.tsx` ghép `'vi'` cứng vào `['vi', ...NON_DEFAULT_ACTIVE_CODES]` (làm trùng `vi` và rớt `hreflang="en"` khi hydration ghi đè SSR DOM).
   - `SellerProductEditorModal.tsx` khởi tạo `industryId = 'fashion'` và reset `fulfillmentMode = 'SHIPPING'` dù `SELLER_INDUSTRY_OPTIONS[0]` là `'software_ai'` (`digital`).
   - `UniversalMallView.tsx` có thể lộ chuỗi `'Cpu'`/`'KeyRound'`/`'Ticket'` nếu `localStorage['pine_admin_categories_config']` giữ cấu hình cũ; `html_security_headers.ts` chưa mở Telegram Mini-App CSP cho `/vi/gian-hang/*`; `LegalDocumentShell.tsx` & `UserProfileModal.tsx` còn rẽ nhánh `/en/` thủ công.

---

## 2. Danh Sách Tệp Đã Sửa & Tạo Mới

### A. Tầng Edge Worker, Bảo Mật Header & HTML Gốc (Track 1 + Track 3 Seam)
- [`functions/services/geo_language_service.ts`](../functions/services/geo_language_service.ts) *(Tạo mới)* — ánh xạ `11` mã quốc gia `CF-IPCountry`, đọc cookie `pine_lang_pref`, kiểm tra ngoại lệ bot/crawler/non-HTML/legal/portal, trả `302` với `Vary: CF-IPCountry, Cookie` & `Cache-Control: private, no-store`.
- [`functions/_worker.ts`](../functions/_worker.ts) — gọi `resolveEdgeGeoLanguageRedirect` trước `cfCache.match`; hỗ trợ `/vi/*` SSR + `/vi/seller` + `/vi/ban-hang` (`301`) + `/{zh,lo,th,ru}/admin|seller` (`302` → `/admin|seller`); `renderSeoHtml` & `/sitemap.xml` phát `en` + `x-default` tại gốc `/` và đầy đủ `/vi/*`, `/en/*`.
- [`functions/services/html_security_headers.ts`](../functions/services/html_security_headers.ts) — mở `isTelegramMiniAppStorePathname` cho `/vi/gian-hang/`.
- [`index.html`](../index.html) — `<html lang="en">`, `bootLang` mặc định `'en'`, `__PINE_LOCALE_BOOT_PENDING__ = bootLang !== 'en'`, `hreflang="en"` & `x-default` trỏ `/`, `hreflang="vi"` trỏ `/vi/`, `en_US`, `availableLanguage: ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]`.

### B. Lõi i18n, Storefront Số, Ngành Hàng & Sửa Lỗi Hydration/Seller (Track 2 + Track 3)
- [`src/i18n/config.ts`](../src/i18n/config.ts), [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/i18n/storefrontMultilangText.ts`](../src/i18n/storefrontMultilangText.ts), [`src/utils/formatUtils.ts`](../src/utils/formatUtils.ts) — `DEFAULT_LANGUAGE = 'en'`, `ACTIVE_LANGUAGES = ['en','zh','th','vi','lo','ru']` (`vi` tại `index=3`), đồng bộ URL `/` (`en`) vs `/vi/` (`vi`), ghi cookie `pine_lang_pref` chỉ khi người dùng bấm chọn.
- [`src/config/homepageSections.ts`](../src/config/homepageSections.ts), [`src/config/homepageSectionsLabels.ts`](../src/config/homepageSectionsLabels.ts), [`src/config/sellerIndustries.ts`](../src/config/sellerIndustries.ts), [`src/data/industryPresets.ts`](../src/data/industryPresets.ts) — `8` lối tắt số + đăng ký `shortcut_digital_deals`, `6` tab danh mục số mặc định, `11` ngành hàng người bán (`5` digital đầu bảng).
- [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx) — gỡ hack `=== 7`, xử lý `shortcut_digital_deals`, Hero `!platformWalletEnabled` (`digitalSlide2*`, `digitalSide1*`, `digitalSide2*`, `digitalWarranty`), và `CATEGORY_EMOJI_FALLBACK` / `resolveCategoryEmoji()`.
- [`src/components/seo/LanguageSeoHead.tsx`](../src/components/seo/LanguageSeoHead.tsx) — sửa `SEO_HREFLANG_CODES = [DEFAULT_LANGUAGE, ...NON_DEFAULT_ACTIVE_CODES]` và trích xuất `buildLanguageSeoUrls()` khớp tuyệt đối với Edge SSR.
- [`src/components/seller/SellerProductEditorModal.tsx`](../src/components/seller/SellerProductEditorModal.tsx) — dùng `resolveDefaultFulfillmentModeForIndustry()` (`software_ai` → `MANUAL_SERVICE` tạo `product_type: 'digital'`, `physical` → `SHIPPING`).
- [`src/components/legal/LegalDocumentShell.tsx`](../src/components/legal/LegalDocumentShell.tsx), [`src/components/UserProfileModal.tsx`](../src/components/UserProfileModal.tsx), [`src/App.tsx`](../src/App.tsx), [`src/admin/AdminApp.tsx`](../src/admin/AdminApp.tsx), [`src/admin/modules/AdminDealHunterModule.tsx`](../src/admin/modules/AdminDealHunterModule.tsx), [`src/components/AuthModal.tsx`](../src/components/AuthModal.tsx), [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx), [`src/components/mall/MallFooter.tsx`](../src/components/mall/MallFooter.tsx), [`src/components/seller/SellerPortalApp.tsx`](../src/components/seller/SellerPortalApp.tsx), [`src/components/seller/SellerPortalTopbar.tsx`](../src/components/seller/SellerPortalTopbar.tsx), [`src/components/seller/SellerTelegramBotManager.tsx`](../src/components/seller/SellerTelegramBotManager.tsx), [`src/components/seller/sellerPortalTheme.ts`](../src/components/seller/sellerPortalTheme.ts).
- `src/locales/{en,vi,zh,th,lo,ru}.json` — đồng bộ `6,082` khóa đối xứng `6/6` ngôn ngữ (`0` rò tiếng Việt trên khóa số mới).

### C. Suite `#78` & Đồng Bộ Test/Release Verifier (Track 3)
- [`scripts/tests/test_digital_subsections_en_default_geo_ip.ts`](../scripts/tests/test_digital_subsections_en_default_geo_ip.ts) *(Suite `#78`, tạo mới)* & [`package.json`](../package.json) (`test:digital-en-geo`).
- [`scripts/verify-pages-release.mjs`](../scripts/verify-pages-release.mjs) (`/` → `en`, `/vi/` → `vi`, `/en/` → `en`).
- Căn chỉnh `11` tệp test về hợp đồng EN mặc định & `11` ngành hàng (giữ nguyên mọi rào bảo mật/anti-clobber/regression): `test_storefront_6_languages.ts`, `test_post_d700151_open_items_fixes.ts`, `test_post_1a98cec_fixes.ts`, `test_post_387393f_handoff_fixes.ts`, `test_post_dc76f1f_8_fixes.ts`, `test_deal_hunter_multi_platform.ts`, `test_multi_industry_seller_10_images.ts`, `test_post_55979bb_full_closure.ts`, `test_seller_portal_standalone.ts`, `test_terms_of_service_page.ts`, `e2e_wrangler_messages.mjs`.

---

## 3. Kiểm Thử Đã Chạy & Phạm Vi

| Hạng mục kiểm thử | Lệnh thực thi | Phạm vi / Điều kiện | Trạng thái |
| :--- | :--- | :--- | :--- |
| **10-Gate Clean Worktree** | `node scripts/run-release-verification.mjs --clean-worktree --ratchet --export-dist=dist --manifest-out=.verified-dist-manifest.json` | Clean detached worktree tại `521633e` (`dirtyFiles=0`) | **10/10 PASS** (`0` skipped) |
| **TSC Pass 1 & Pass 2 Ratchet** | Gate `1/10` & `2/10` (`tsc` homepage + full repo) | `42` tệp TS/TSX thay đổi từ `b404318` | **PASS** (`Pass1=0`, `Pass2=1,543/1,543`, `perFileDiffZeroPassed=true`) |
| **i18n, Parity, Rule 10, Lean** | `check:i18n`, `check-locale-parity`, `check:rule10`, `check:lean` | `91` file UI, `6/6` locale (`6,082` lá), `2,597` file `dist/` | **PASS** (`0` vi phạm, `AdminApp=257.03 KiB`, `th=597.53 KiB`, `_worker.js=7.68 MiB`) |
| **Toàn bộ Regression & Wrangler E2E** | `npm.cmd test` (`78/78` suites, gồm Suite `#78` `5/5`) | `node:sqlite` (`schema/d1_prod_schema.sql`) + `wrangler pages dev` | **78/78 PASS** (`453` pass markers: `431 ✅ + 22 ✓`, `0` fail) |
| **Browser Cart Risk & Log Guard** | Gate `8/10`, `9/10`, `10/10` + `check-docs-logs-utf8.mjs` | Chromium fixture + `250` tệp log UTF-8 no-BOM | **PASS** (`checked=250, failed=0`) |
| **Live Production Verify & Policy** | `verify-pages-release.mjs 521633e`, `verify-policy-links.mjs`, `run-live-security-probes.mjs 521633e` | Live Cloudflare Pages `universal-mall-shop` & `admin-universal-mall` | **PASS** (`PRODUCTION_VERIFY_EXIT=0`, `36/36` routes `200`, `8/8` probes) |
| **Live Geo-IP HTTP Curl Probes** | `curl.exe --max-time 10 --connect-timeout 5 -sI` | PoP HKG từ IP Việt Nam trên `/`, `pine_lang_pref=en`, `/vi/`, `/vi/store`, `/en/`, `/seller`, `/vi/seller`, `admin/` | **PASS** (`/` HTML no-cookie `302 → /vi/`; cookie `en` `200 OK`) |
| **Live Browser QA (Desktop & Mobile)** | Headless Chrome CDP (`C:\Program Files\Google\Chrome\Application\chrome.exe`) | Dự phòng theo `GEMINI.md §1` vì Chrome DevTools MCP (`mcp_chrome-devtools_*`) chưa gắn vào worker swarm | **PASS** (`BROWSER_QA_EXIT=0`, `1366×768` & `390×844` EN/VI + F5 reload) |

---

## 4. Kết Quả Thực Tế Đã Đo Đạc (Zero Manual Copy)

1. **Số liệu trích xuất từ [`docs/release_metrics_521633e.json`](release_metrics_521633e.json)**:
   - `sha`: `521633e` | `cleanWorktree`: `true` | `dirtyFiles`: `0` | `leanMatchesDeployExact`: `true`
   - `tscPass1Exit`: `0` | `tscPass2Errors`: `1543` (`effectiveMaxTotal=1543`, `perFileDiffZeroPassed=true`, `checkedChangedTsFiles=42`)
   - `trackedChunks`: `index-CY0DZyUU.js` (`173.27 KiB`), `AdminApp-WF1pVBRA.js` (`257.03 KiB`, margin `342.97 KiB`), `locale-vi` (`341.17 KiB`), `locale-en` (`285.84 KiB`), `zh` (`282.30 KiB`), `lo` (`572.15 KiB`), `th` (`597.53 KiB < 650 KB`), `ru` (`493.71 KiB`), `_worker.js` (`7.68 MiB < 8.5 MiB`), `dist` (`2,597` files, `74.44 MiB`).
   - `deploySummary`: `DIST_MANIFEST_VERIFIED=true`, `manifestDigest=7c7c7ae3325b19b63b5abb1a1e5368ce67a0c357284b16c0050159731b7718dc`, `shopUploaded=100`, `adminUploaded=100`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
2. **Kết quả Live HTTP & D1 Health ([`docs/verify_pages_release_521633e.log`](verify_pages_release_521633e.log), [`docs/verify_policy_links_521633e.log`](verify_policy_links_521633e.log), [`docs/live_security_probes_521633e.log`](live_security_probes_521633e.log), [`docs/geo_ip_live_probes_521633e.log`](geo_ip_live_probes_521633e.log))**:
   - `shop_health`: `5/5` HTTP `200`, `X-Build-Id=521633e`, `d1_ms: 0–9 ms` (`[9, 0, 0, 0, 0]`).
   - `admin_health`: `5/5` HTTP `200`, `X-Build-Id=521633e`, `d1_ms: 0–18 ms` (`[18, 0, 0, 0, 0]`).
   - `verify-policy-links`: `36/36` HTTP `200 OK`, `/sitemap.xml` HTTP `200` (`14/14` policy URLs), `0` BCT badge giả.
   - `run-live-security-probes`: `PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`).
   - `curl.exe` Geo-IP live:
     - `GET /` (`Accept: text/html`, no cookie, IP VN): `HTTP/1.1 302 Found`, `Location: https://universal-mall-shop.pages.dev/vi/`, `Cache-Control: private, no-store`, `Vary: CF-IPCountry, Cookie`, `X-Geo-Lang-Detected: vi`, `X-Build-Id: 521633e`.
     - `GET /` (`Cookie: pine_lang_pref=en`): `HTTP/1.1 200 OK`, `Content-Language: en-US`, `Vary: CF-IPCountry, Cookie`.
     - `GET /vi/` (`200`, `vi-VN`), `GET /vi/store` (`200`, `vi-VN`), `GET /en/` (`200`, `en-US`), `GET /seller` (`200`, `en-US`), `GET /vi/seller` (`200`, `vi-VN`), `GET admin/` (`302 → /admin`).
3. **Kết quả Live Headless Chrome CDP & Bằng Chứng WebP ([`docs/browser_qa_digital_en_ip_521633e.log`](browser_qa_digital_en_ip_521633e.log), [`docs/visual_evidence/digital_en_ip_12_12/`](visual_evidence/digital_en_ip_12_12/))**:
   - *Ghi chú công cụ (`GEMINI.md §1`)*: Phiên worker swarm không gắn MCP `chrome-devtools`, nên sử dụng Headless Google Chrome (`CDP WebSocket`) trực tiếp làm phương án dự phòng minh bạch.
   - Clean visit `/` không cookie tự động Geo-302 sang `/vi/` (`lang="vi"`, `0` lỗi console/page/HTTP).
   - Desktop `1366×768` & Mobile `390×844` trên cả `/` (`pine_lang_pref=en`, `lang="en"`, `canonical=/`, `hreflang="en"` & `x-default` = `/`, `hreflang="vi"` = `/vi/`) lẫn `/vi/` (`lang="vi"`, `canonical=/vi/`): `overflowPx=0`, `brokenImgs=[]` (`0/12` ảnh vỡ), `consoleErr=0`, `pageErr=0`, `httpErr=0`.
   - `LanguageSelector` mở thực tế hiển thị đúng `6` mục theo thứ tự `["English","中文","ไทย","Tiếng Việt","ລາວ","Русский"]` (`Tiếng Việt` tại `#4` / `index=3`); bấm chọn `Tiếng Việt` + `F5` reload giữ nguyên `/vi/` và cookie `pine_lang_pref=vi`.
   - `8` lối tắt số (`Instant 0s`.. / `Giao Mã 0s`..), `6` tab danh mục số (`All`, `Software & AI`.. / `Tất Cả`, `Phần Mềm & AI`..), banner phụ `0S DIGITAL VAULT` & `OPEN 0-FEE SHOP` hiển thị chuẩn (`0` tab vật lý, `0` chữ Lucide thô `Cpu`/`KeyRound`/`Ticket`).
   - *Ghi nhận hiện trạng dữ liệu live ngoài phạm vi Track 3*: Slide `0` Hero trên D1 `system_settings['homepage_sections']` đang có `description_en` tùy chỉnh chứa cụm `"168-hour"` nên `UniversalMallView` kích hoạt `escrowRewrite48h168h` (`"48h digital & 168h physical Core Wallet escrow protection"`), và `SafeShoppingStepsStrip` bước 2 giữ chuỗi hướng dẫn `Core Wallet` có sẵn trong từ điển.
   - `5` ảnh bằng chứng WebP nén `<= 350 KB` tại [`docs/visual_evidence/digital_en_ip_12_12/`](visual_evidence/digital_en_ip_12_12/): `en_desktop_1366x768.webp` (`74.5 KiB`), `lang_selector_vi_4th_1366x768.webp` (`77.4 KiB`), `vi_desktop_1366x768.webp` (`77.1 KiB`), `en_mobile_390x844.webp` (`84.9 KiB`), `vi_mobile_390x844.webp` (`87.3 KiB`).

---

## 5. Commit ID

- **Tích hợp Edge Geo-IP (Track 1)**: `9b1ce09` (`feat(edge-geo): add CF-IPCountry geo-redirect, /vi/* SSR parity & EN default HTML`)
- **Tích hợp Digital-First & EN Mặc Định (Track 2)**: `0ef455c` (`feat(digital-ui-i18n): digital-first subsections/hero, EN default & VI at #4`)
- **Điểm nối, Suite `#78` & Đồng Bộ `11` Bộ Test (Track 3)**: `e70c04f` (`test(digital-en-geo): integrate seams, add Suite #78 & align 11 legacy tests`)
- **Sửa lỗi Kiểm Toán & Production Release SHA**: `521633e` (`fix(seo-seller-ui): align LanguageSeoHead hreflang/canonical, SellerProductEditorModal digital defaults & category emoji fallback`)

---

## 6. Lệnh Khôi Phục (`Rollback`)

Nếu cần hoàn tác toàn bộ đợt chuyển đổi sang `76b0e21` / `5423c9e` (không dùng lệnh phá hủy):

```powershell
git revert --no-edit 521633e e70c04f 0ef455c 9b1ce09
npm.cmd run build
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs"
git push origin main
```
