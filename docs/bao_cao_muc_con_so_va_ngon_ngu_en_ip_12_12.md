# Bao Cao Trien Khai Muc Con So, Tieng Anh Mac Dinh (`en`), Dinh Tuyen Geo-IP (`CF-IPCountry`) & `Tieng Viet` Tai Vi Tri #4

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

- **Ngay hoan tat**: `12/12/2026` (UTC `2026-12-12T12:58Z`)
- **Commit code san xuat**: [`521633e`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/.git/refs/heads/main) (`521633e6ca975fa48cf2caa6220bfa923b03b263`, chuoi commit tren `main`: `9b1ce09` [Track 1 Edge Geo-IP & `/vi/*` SSR] → `0ef455c` [Track 2 Digital Subsections, EN Default & VI `#4`] → `e70c04f` [Track 3 Seams, Suite `#78` & Dong Bo `11` Test] → `521633e` [Khac Phuc `LanguageSeoHead`, `SellerProductEditorModal` & `CATEGORY_EMOJI_FALLBACK` theo kiem toan `@geo-verifier`])
- **Cloudflare Pages Deployments (Verified Dist Manifest `DIST_MANIFEST_VERIFIED=true`, Digest `7c7c7ae3325b19b63b5abb1a1e5368ce67a0c357284b16c0050159731b7718dc`)**:
  - **Client Storefront (`universal-mall-shop`)**: `https://d0fd2af4.universal-mall-shop.pages.dev` (`https://universal-mall-shop.pages.dev`, `DEPLOY_SHOP_UPLOADED=100`, `X-Build-Id=521633e`)
  - **Admin Console (`admin-universal-mall`)**: `https://dedd3450.admin-universal-mall.pages.dev` (`https://admin-universal-mall.pages.dev`, `DEPLOY_ADMIN_UPLOADED=100`, `X-Build-Id=521633e`)
- **CSDL D1 (`47webdanganh`)**: `90/90` migration giu nguyen (`0` migration moi, `D1_MIGRATE_VERIFY_EXIT=0`).
- **Tai lieu metrics may trich xuat**: [`docs/release_metrics_521633e.json`](release_metrics_521633e.json), [`docs/release_verification_summary.json`](release_verification_summary.json)

---

## 1. Nguyen Nhan Goc Re & Muc Tieu Trien Khai

1. **Mac dinh Storefront con giu tieng Viet (`vi`) tai goc `/` va chua dinh tuyen theo quoc gia (`CF-IPCountry`)**:
   - Truoc dot nay, `DEFAULT_LANGUAGE` la `'vi'`, `index.html` khai bao `<html lang="vi">`, Edge SSR (`functions/_worker.ts`) dat `x-default` tro ve `/vi`, con `ACTIVE_LANGUAGES` xep `['vi', 'en', 'zh', 'lo', 'th', 'ru']`.
   - Khi chuyen sang chuan san quoc te mac dinh Tieng Anh (`en`) tai goc `/` va dat `Tieng Viet` tai vi tri `#4` (`index = 3` trong `['en', 'zh', 'th', 'vi', 'lo', 'ru']`), khach truy cap tu Viet Nam (`VN`) hoac cac quoc gia ho tro (`CN/TW/HK/MO → zh`, `TH → th`, `LA → lo`, `RU/BY/KZ/KG → ru`) can duoc Edge Worker `resolveEdgeGeoLanguageRedirect` dieu huong `302` **truoc `cfCache.match`** ma khong lam nhiem bo nho dem Edge (header `Vary: CF-IPCountry, Cookie`, `Cache-Control: private, no-store`, `0` lan goi `cfCache.put`), dong thoi ton trong cookie chu dong `pine_lang_pref` va bo qua bot/crawler (`UniversalMall-PolicyLinkVerifier`), non-HTML, `/api|/admin|/seller` va cac slug phap ly goc khong tien to.
2. **Muc con Trang chu & Nganh hang Nguoi ban chua uu tien san pham so khi tat Vi San (`platform_wallet_enabled = false`)**:
   - `homepageSections.ts` mac dinh bat cac muc vat ly/vi (`shortcut_courier_shipping`, `shortcut_vietqr_topup`, `shortcut_lucky_wheel`, `shortcut_game_zone`, `cat_fashion`, `cat_beauty`, `cat_tech`) va `UniversalMallView.tsx` con nhanh ghep noi do dai `=== 7`.
   - Can chuyen mac dinh sang `8` loi tat so (`shortcut_digital_deals` dang ky chinh thuc trong `HOMEPAGE_SUBSECTIONS_REGISTRY`) + `6` tab danh muc so + noi dung Hero/Banner phu `!platformWalletEnabled` + `11` nganh hang nguoi ban (`5` nganh so dung dau).
3. **Diem noi & 2 loi chan phat hien trong hau kiem tien phat hanh (`@geo-verifier` `#163`)**:
   - `LanguageSeoHead.tsx` ghep `'vi'` cung vao `['vi', ...NON_DEFAULT_ACTIVE_CODES]` (lam trung `vi` va rot `hreflang="en"` khi hydration ghi de SSR DOM).
   - `SellerProductEditorModal.tsx` khoi tao `industryId = 'fashion'` va reset `fulfillmentMode = 'SHIPPING'` du `SELLER_INDUSTRY_OPTIONS[0]` la `'software_ai'` (`digital`).
   - `UniversalMallView.tsx` co the lo chuoi `'Cpu'`/`'KeyRound'`/`'Ticket'` neu `localStorage['pine_admin_categories_config']` giu cau hinh cu; `html_security_headers.ts` chua mo Telegram Mini-App CSP cho `/vi/gian-hang/*`; `LegalDocumentShell.tsx` & `UserProfileModal.tsx` con re nhanh `/en/` thu cong.

---

## 2. Danh Sach Tep Da Sua & Tao Moi

### A. Tang Edge Worker, Bao Mat Header & HTML Goc (Track 1 + Track 3 Seam)
- [`functions/services/geo_language_service.ts`](../functions/services/geo_language_service.ts) *(Tao moi)* — anh xa `11` ma quoc gia `CF-IPCountry`, doc cookie `pine_lang_pref`, kiem tra ngoai le bot/crawler/non-HTML/legal/portal, tra `302` voi `Vary: CF-IPCountry, Cookie` & `Cache-Control: private, no-store`.
- [`functions/_worker.ts`](../functions/_worker.ts) — goi `resolveEdgeGeoLanguageRedirect` truoc `cfCache.match`; ho tro `/vi/*` SSR + `/vi/seller` + `/vi/ban-hang` (`301`) + `/{zh,lo,th,ru}/admin|seller` (`302` → `/admin|seller`); `renderSeoHtml` & `/sitemap.xml` phat `en` + `x-default` tai goc `/` va day du `/vi/*`, `/en/*`.
- [`functions/services/html_security_headers.ts`](../functions/services/html_security_headers.ts) — mo `isTelegramMiniAppStorePathname` cho `/vi/gian-hang/`.
- [`index.html`](../index.html) — `<html lang="en">`, `bootLang` mac dinh `'en'`, `__PINE_LOCALE_BOOT_PENDING__ = bootLang !== 'en'`, `hreflang="en"` & `x-default` tro `/`, `hreflang="vi"` tro `/vi/`, `en_US`, `availableLanguage: ["English", "Chinese", "Thai", "Vietnamese", "Lao", "Russian"]`.

### B. Loi i18n, Storefront So, Nganh Hang & Sua Loi Hydration/Seller (Track 2 + Track 3)
- [`src/i18n/config.ts`](../src/i18n/config.ts), [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/i18n/storefrontMultilangText.ts`](../src/i18n/storefrontMultilangText.ts), [`src/utils/formatUtils.ts`](../src/utils/formatUtils.ts) — `DEFAULT_LANGUAGE = 'en'`, `ACTIVE_LANGUAGES = ['en','zh','th','vi','lo','ru']` (`vi` tai `index=3`), dong bo URL `/` (`en`) vs `/vi/` (`vi`), ghi cookie `pine_lang_pref` chi khi nguoi dung bam chon.
- [`src/config/homepageSections.ts`](../src/config/homepageSections.ts), [`src/config/homepageSectionsLabels.ts`](../src/config/homepageSectionsLabels.ts), [`src/config/sellerIndustries.ts`](../src/config/sellerIndustries.ts), [`src/data/industryPresets.ts`](../src/data/industryPresets.ts) — `8` loi tat so + dang ky `shortcut_digital_deals`, `6` tab danh muc so mac dinh, `11` nganh hang nguoi ban (`5` digital dau bang).
- [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx) — go hack `=== 7`, xu ly `shortcut_digital_deals`, Hero `!platformWalletEnabled` (`digitalSlide2*`, `digitalSide1*`, `digitalSide2*`, `digitalWarranty`), va `CATEGORY_EMOJI_FALLBACK` / `resolveCategoryEmoji()`.
- [`src/components/seo/LanguageSeoHead.tsx`](../src/components/seo/LanguageSeoHead.tsx) — sua `SEO_HREFLANG_CODES = [DEFAULT_LANGUAGE, ...NON_DEFAULT_ACTIVE_CODES]` va trich xuat `buildLanguageSeoUrls()` khop tuyet doi voi Edge SSR.
- [`src/components/seller/SellerProductEditorModal.tsx`](../src/components/seller/SellerProductEditorModal.tsx) — dung `resolveDefaultFulfillmentModeForIndustry()` (`software_ai` → `MANUAL_SERVICE` tao `product_type: 'digital'`, `physical` → `SHIPPING`).
- [`src/components/legal/LegalDocumentShell.tsx`](../src/components/legal/LegalDocumentShell.tsx), [`src/components/UserProfileModal.tsx`](../src/components/UserProfileModal.tsx), [`src/App.tsx`](../src/App.tsx), [`src/admin/AdminApp.tsx`](../src/admin/AdminApp.tsx), [`src/admin/modules/AdminDealHunterModule.tsx`](../src/admin/modules/AdminDealHunterModule.tsx), [`src/components/AuthModal.tsx`](../src/components/AuthModal.tsx), [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx), [`src/components/mall/MallFooter.tsx`](../src/components/mall/MallFooter.tsx), [`src/components/seller/SellerPortalApp.tsx`](../src/components/seller/SellerPortalApp.tsx), [`src/components/seller/SellerPortalTopbar.tsx`](../src/components/seller/SellerPortalTopbar.tsx), [`src/components/seller/SellerTelegramBotManager.tsx`](../src/components/seller/SellerTelegramBotManager.tsx), [`src/components/seller/sellerPortalTheme.ts`](../src/components/seller/sellerPortalTheme.ts).
- `src/locales/{en,vi,zh,th,lo,ru}.json` — dong bo `6,082` khoa doi xung `6/6` ngon ngu (`0` ro tieng Viet tren khoa so moi).

### C. Suite `#78` & Dong Bo Test/Release Verifier (Track 3)
- [`scripts/tests/test_digital_subsections_en_default_geo_ip.ts`](../scripts/tests/test_digital_subsections_en_default_geo_ip.ts) *(Suite `#78`, tao moi)* & [`package.json`](../package.json) (`test:digital-en-geo`).
- [`scripts/verify-pages-release.mjs`](../scripts/verify-pages-release.mjs) (`/` → `en`, `/vi/` → `vi`, `/en/` → `en`).
- Can chinh `11` tep test ve hop dong EN mac dinh & `11` nganh hang (giu nguyen moi rao bao mat/anti-clobber/regression): `test_storefront_6_languages.ts`, `test_post_d700151_open_items_fixes.ts`, `test_post_1a98cec_fixes.ts`, `test_post_387393f_handoff_fixes.ts`, `test_post_dc76f1f_8_fixes.ts`, `test_deal_hunter_multi_platform.ts`, `test_multi_industry_seller_10_images.ts`, `test_post_55979bb_full_closure.ts`, `test_seller_portal_standalone.ts`, `test_terms_of_service_page.ts`, `e2e_wrangler_messages.mjs`.

---

## 3. Kiem Thu Da Chay & Pham Vi

| Hang muc kiem thu | Lenh thuc thi | Pham vi / Dieu kien | Trang thai |
| :--- | :--- | :--- | :--- |
| **10-Gate Clean Worktree** | `node scripts/run-release-verification.mjs --clean-worktree --ratchet --export-dist=dist --manifest-out=.verified-dist-manifest.json` | Clean detached worktree tai `521633e` (`dirtyFiles=0`) | **10/10 PASS** (`0` skipped) |
| **TSC Pass 1 & Pass 2 Ratchet** | Gate `1/10` & `2/10` (`tsc` homepage + full repo) | `42` tep TS/TSX thay doi tu `b404318` | **PASS** (`Pass1=0`, `Pass2=1,543/1,543`, `perFileDiffZeroPassed=true`) |
| **i18n, Parity, Rule 10, Lean** | `check:i18n`, `check-locale-parity`, `check:rule10`, `check:lean` | `91` file UI, `6/6` locale (`6,082` la), `2,597` file `dist/` | **PASS** (`0` vi pham, `AdminApp=257.03 KiB`, `th=597.53 KiB`, `_worker.js=7.68 MiB`) |
| **Toan bo Regression & Wrangler E2E** | `npm.cmd test` (`78/78` suites, gom Suite `#78` `5/5`) | `node:sqlite` (`schema/d1_prod_schema.sql`) + `wrangler pages dev` | **78/78 PASS** (`453` pass markers: `431 ✅ + 22 ✓`, `0` fail) |
| **Browser Cart Risk & Log Guard** | Gate `8/10`, `9/10`, `10/10` + `check-docs-logs-utf8.mjs` | Chromium fixture + `250` tep log UTF-8 no-BOM | **PASS** (`checked=250, failed=0`) |
| **Live Production Verify & Policy** | `verify-pages-release.mjs 521633e`, `verify-policy-links.mjs`, `run-live-security-probes.mjs 521633e` | Live Cloudflare Pages `universal-mall-shop` & `admin-universal-mall` | **PASS** (`PRODUCTION_VERIFY_EXIT=0`, `36/36` routes `200`, `8/8` probes) |
| **Live Geo-IP HTTP Curl Probes** | `curl.exe --max-time 10 --connect-timeout 5 -sI` | PoP HKG tu IP Viet Nam tren `/`, `pine_lang_pref=en`, `/vi/`, `/vi/store`, `/en/`, `/seller`, `/vi/seller`, `admin/` | **PASS** (`/` HTML no-cookie `302 → /vi/`; cookie `en` `200 OK`) |
| **Live Browser QA (Desktop & Mobile)** | Headless Chrome CDP (`C:\Program Files\Google\Chrome\Application\chrome.exe`) | Du phong theo `GEMINI.md §1` vi Chrome DevTools MCP (`mcp_chrome-devtools_*`) chua gan vao worker swarm | **PASS** (`BROWSER_QA_EXIT=0`, `1366×768` & `390×844` EN/VI + F5 reload) |

---

## 4. Ket Qua Thuc Te Da Do Dac (Zero Manual Copy)

1. **So lieu trich xuat tu [`docs/release_metrics_521633e.json`](release_metrics_521633e.json)**:
   - `sha`: `521633e` | `cleanWorktree`: `true` | `dirtyFiles`: `0` | `leanMatchesDeployExact`: `true`
   - `tscPass1Exit`: `0` | `tscPass2Errors`: `1543` (`effectiveMaxTotal=1543`, `perFileDiffZeroPassed=true`, `checkedChangedTsFiles=42`)
   - `trackedChunks`: `index-CY0DZyUU.js` (`173.27 KiB`), `AdminApp-WF1pVBRA.js` (`257.03 KiB`, margin `342.97 KiB`), `locale-vi` (`341.17 KiB`), `locale-en` (`285.84 KiB`), `zh` (`282.30 KiB`), `lo` (`572.15 KiB`), `th` (`597.53 KiB < 650 KB`), `ru` (`493.71 KiB`), `_worker.js` (`7.68 MiB < 8.5 MiB`), `dist` (`2,597` files, `74.44 MiB`).
   - `deploySummary`: `DIST_MANIFEST_VERIFIED=true`, `manifestDigest=7c7c7ae3325b19b63b5abb1a1e5368ce67a0c357284b16c0050159731b7718dc`, `shopUploaded=100`, `adminUploaded=100`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
2. **Ket qua Live HTTP & D1 Health ([`docs/verify_pages_release_521633e.log`](verify_pages_release_521633e.log), [`docs/verify_policy_links_521633e.log`](verify_policy_links_521633e.log), [`docs/live_security_probes_521633e.log`](live_security_probes_521633e.log), [`docs/geo_ip_live_probes_521633e.log`](geo_ip_live_probes_521633e.log))**:
   - `shop_health`: `5/5` HTTP `200`, `X-Build-Id=521633e`, `d1_ms: 0–9 ms` (`[9, 0, 0, 0, 0]`).
   - `admin_health`: `5/5` HTTP `200`, `X-Build-Id=521633e`, `d1_ms: 0–18 ms` (`[18, 0, 0, 0, 0]`).
   - `verify-policy-links`: `36/36` HTTP `200 OK`, `/sitemap.xml` HTTP `200` (`14/14` policy URLs), `0` BCT badge gia.
   - `run-live-security-probes`: `PROBES_PASSED=8/8` (`PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`).
   - `curl.exe` Geo-IP live:
     - `GET /` (`Accept: text/html`, no cookie, IP VN): `HTTP/1.1 302 Found`, `Location: https://universal-mall-shop.pages.dev/vi/`, `Cache-Control: private, no-store`, `Vary: CF-IPCountry, Cookie`, `X-Geo-Lang-Detected: vi`, `X-Build-Id: 521633e`.
     - `GET /` (`Cookie: pine_lang_pref=en`): `HTTP/1.1 200 OK`, `Content-Language: en-US`, `Vary: CF-IPCountry, Cookie`.
     - `GET /vi/` (`200`, `vi-VN`), `GET /vi/store` (`200`, `vi-VN`), `GET /en/` (`200`, `en-US`), `GET /seller` (`200`, `en-US`), `GET /vi/seller` (`200`, `vi-VN`), `GET admin/` (`302 → /admin`).
3. **Ket qua Live Headless Chrome CDP & Bang Chung WebP ([`docs/browser_qa_digital_en_ip_521633e.log`](browser_qa_digital_en_ip_521633e.log), [`docs/visual_evidence/digital_en_ip_12_12/`](visual_evidence/digital_en_ip_12_12/))**:
   - *Ghi chu cong cu (`GEMINI.md §1`)*: Phien worker swarm khong gan MCP `chrome-devtools`, nen su dung Headless Google Chrome (`CDP WebSocket`) truc tiep lam phuong an du phong minh bach.
   - Clean visit `/` khong cookie tu dong Geo-302 sang `/vi/` (`lang="vi"`, `0` loi console/page/HTTP).
   - Desktop `1366×768` & Mobile `390×844` tren ca `/` (`pine_lang_pref=en`, `lang="en"`, `canonical=/`, `hreflang="en"` & `x-default` = `/`, `hreflang="vi"` = `/vi/`) lan `/vi/` (`lang="vi"`, `canonical=/vi/`): `overflowPx=0`, `brokenImgs=[]` (`0/12` anh vo), `consoleErr=0`, `pageErr=0`, `httpErr=0`.
   - `LanguageSelector` mo thuc te hien thi dung `6` muc theo thu tu `["English","中文","ไทย","Tieng Viet","ລາວ","Русский"]` (`Tieng Viet` tai `#4` / `index=3`); bam chon `Tieng Viet` + `F5` reload giu nguyen `/vi/` va cookie `pine_lang_pref=vi`.
   - `8` loi tat so (`Instant 0s`.. / `Giao Ma 0s`..), `6` tab danh muc so (`All`, `Software & AI`.. / `Tat Ca`, `Phan Mem & AI`..), banner phu `0S DIGITAL VAULT` & `OPEN 0-FEE SHOP` hien thi chuan (`0` tab vat ly, `0` chu Lucide tho `Cpu`/`KeyRound`/`Ticket`).
   - *Ghi nhan hien trang du lieu live ngoai pham vi Track 3*: Slide `0` Hero tren D1 `system_settings['homepage_sections']` dang co `description_en` tuy chinh chua cum `"168-hour"` nen `UniversalMallView` kich hoat `escrowRewrite48h168h` (`"48h digital & 168h physical Core Wallet escrow protection"`), va `SafeShoppingStepsStrip` buoc 2 giu chuoi huong dan `Core Wallet` co san trong tu dien.
   - `5` anh bang chung WebP nen `<= 350 KB` tai [`docs/visual_evidence/digital_en_ip_12_12/`](visual_evidence/digital_en_ip_12_12/): `en_desktop_1366x768.webp` (`74.5 KiB`), `lang_selector_vi_4th_1366x768.webp` (`77.4 KiB`), `vi_desktop_1366x768.webp` (`77.1 KiB`), `en_mobile_390x844.webp` (`84.9 KiB`), `vi_mobile_390x844.webp` (`87.3 KiB`).

---

## 5. Commit ID

- **Tich hop Edge Geo-IP (Track 1)**: `9b1ce09` (`feat(edge-geo): add CF-IPCountry geo-redirect, /vi/* SSR parity & EN default HTML`)
- **Tich hop Digital-First & EN Mac Dinh (Track 2)**: `0ef455c` (`feat(digital-ui-i18n): digital-first subsections/hero, EN default & VI at #4`)
- **Diem noi, Suite `#78` & Dong Bo `11` Bo Test (Track 3)**: `e70c04f` (`test(digital-en-geo): integrate seams, add Suite #78 & align 11 legacy tests`)
- **Sua loi Kiem Toan & Production Release SHA**: `521633e` (`fix(seo-seller-ui): align LanguageSeoHead hreflang/canonical, SellerProductEditorModal digital defaults & category emoji fallback`)

---

## 6. Lenh Khoi Phuc (`Rollback`)

Neu can hoan tac toan bo dot chuyen doi sang `76b0e21` / `5423c9e` (khong dung lenh pha huy):

```powershell
git revert --no-edit 521633e e70c04f 0ef455c 9b1ce09
npm.cmd run build
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs"
git push origin main
```
