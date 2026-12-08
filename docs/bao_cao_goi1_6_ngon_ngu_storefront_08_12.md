# Báo Cáo Phát Hành Gói 1 — Mở Rộng Web Khách Hàng (`Storefront`) Lên 6 Ngôn Ngữ Nạp Lười (`vi`, `en`, `zh`, `lo`, `th`, `ru`) & Edge SSR Đa Ngôn Ngữ (08/12/2026)

> **SHA Mã Nguồn Đã Triển Khai:** `55979bb` (`55979bb88051b4922e2b5c261b8a4a943a613b1a`, chuỗi commit `052ea69 → 55979bb`)  
> **Miền Sản Xuất Live:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (`c0c1a92b`) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (`5fa7bf36`)  
> **Phạm Vi Bảo Toàn:** `0` migration D1 mới (`schema_migrations = 81/81`), `0` chỉnh sửa `apps/scamer/**`, giữ Admin Portal (`src/admin/**`) ở song ngữ chuẩn `vi`/`en` và giữ Seller Center ở song ngữ `vi`/`en` (phạm vi ngôn ngữ; `src/components/seller/PublicStoreView.tsx` chỉ cập nhật phần hiển thị Storefront công khai cho 6 ngôn ngữ), giữ nguyên `key_system_master`, Cloudflare Secrets, dữ liệu demo live, `7/7` cờ Digital OFF và P2P Pilot OFF.
> **Đính Chính (Hậu Kiểm Sau `55979bb`):** Trên bản `55979bb`, `index.html:196-200` vẫn còn 3 thẻ `<link>` tải Google Fonts (`Inter` + `Noto Sans Thai`) và chưa được gỡ hoàn toàn — đã được xử lý dứt điểm (gỡ toàn bộ `<link>` Google Fonts & siết CSP `public/_headers` + `html_security_headers.ts`) ở đợt hậu kiểm sau `55979bb`.

---

## 1. Nguyên Nhân Gốc Rễ & Mục Tiêu Kiến Trúc (`Root Cause`)

1. **Giới hạn nhị phân `VI/EN` trên Storefront & nguy cơ tự ghi đè URL về `/`:**
   - Nhiều component mặt tiền và luồng định tuyến (`src/App.tsx`, `src/context/LanguageContext.tsx`, `UniversalMallView.tsx`, `StoreView.tsx`, `PublicStoreView.tsx`, `ProductDetailModal.tsx`, `MallFooter.tsx`, `AuthModal.tsx`, `UserWalletModal.tsx`, `CyberLoader.tsx`, `PickBundleModal.tsx`, `MarketingNotificationToast.tsx`) trước đây dùng toán tử nhị phân `language === 'en'` / `isEn ? ... : ...`, khiến các ngôn ngữ quốc tế mới rơi ngược về tiếng Việt hoặc bị `resolveSyncedUrlForLanguage` / `handlePopState` cắt mất tiền tố `/zh/`, `/lo/`, `/th/`, `/ru/` về `/`.
2. **Ràng buộc Ngân sách Tinh gọn (`Lean Guard <= 650 KB/chunk`) & CSP Không Font Ngoài:**
   - Nếu import tĩnh thêm 4 bộ từ điển `5,276` khóa (`zh.json`, `lo.json`, `th.json`, `ru.json`) vào bundle khởi tạo, chunk chính `index-*.js` sẽ phình vượt trần `650 KB`. Cần nạp tĩnh duy nhất `vi.json` (`0ms` cho `/`) và tách toàn bộ 5 ngôn ngữ không mặc định (`en, zh, lo, th, ru`) thành các chunk nạp lười độc lập, đồng thời dùng chuỗi system fonts bản địa (Noto/PingFang/Microsoft YaHei/Leelawadee/Saysettha) không tải Google Fonts để tuân thủ tuyệt đối CSP `public/_headers` & `html_security_headers.ts`.

---

## 2. Danh Sách Tệp Đã Sửa Đổi & Tạo Mới (`27` Tệp Code + `1` Baseline Ratchet)

### A. Lõi Đa Ngôn Ngữ, Định Tuyến URL & Cloudflare Edge SSR (`10` tệp)
- [`src/i18n/config.ts`](../src/i18n/config.ts): Kích hoạt 6 ngôn ngữ `vi`, `en`, `zh` (`中文`, 🇨🇳), `lo` (`ລາວ`, 🇱🇦), `th` (`ไทย`, 🇹🇭), `ru` (`Русский`, 🇷🇺); giữ `ja, ko, id, ms, ph, fr` ở trạng thái `coming_soon`; xuất `NON_DEFAULT_ACTIVE_CODES` & `LANG_PREFIX_REGEX`.
- [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx): Giữ tĩnh `vi.json`, chuyển `en, zh, lo, th, ru` sang `import.meta.glob('../locales/*.json')` (kèm nạp đồng bộ `process.getBuiltinModule('node:fs')` trong môi trường Node `tsx` để tương thích 100% các bộ unit test hiện hữu, tự nạp chunk theo URL khi khởi động trình duyệt và xuất `preloadLocale(code)`), sửa `resolveSyncedUrlForLanguage`, `safeClearStaleEnglishStorage` và `applyDocumentLocaleGuard` (`nextLang !== 'vi'`).
- [`src/utils/formatUtils.ts`](../src/utils/formatUtils.ts): Chuẩn hóa BCP-47 (`vi-VN`, `en-US`, `zh-CN`, `lo-LA`, `th-TH`, `ru-RU`), hiển thị `VND` cho ngôn ngữ quốc tế và múi giờ `Asia/Ho_Chi_Minh (GMT+7)`.
- [`src/App.tsx`](../src/App.tsx): Mở rộng `stripLangPrefix`, `withLangPrefix`, `getPathForMallSubView` (`/quang-cao` cho `vi` vs `/{lang}/ads` cho 5 ngôn ngữ quốc tế; giữ `/seller` & `/en/seller` cho Seller Center) và `handlePopState` bảo toàn 100% tiền tố `/{zh,lo,th,ru}/*` khi `F5` / Back / Forward.
- [`src/components/LanguageSelector.tsx`](../src/components/LanguageSelector.tsx): Cô lập `variant="admin"` chỉ hiển thị `['vi', 'en']`; mặt tiền Storefront hiển thị đủ 6 ngôn ngữ kèm `preloadLocale` khi hover/focus.
- [`src/components/seo/LanguageSeoHead.tsx`](../src/components/seo/LanguageSeoHead.tsx), [`index.html`](../index.html), [`src/index.css`](../src/index.css): Boot script chống FOUC cho `en|zh|lo|th|ru`, thẻ canonical + `7` liên kết `hreflang` (`vi, en, zh, lo, th, ru, x-default`) và chuỗi system fonts cho chữ Thái/Lào/Trung/Cyrillic.
- [`functions/_worker.ts`](../functions/_worker.ts): Mở rộng `isDynamicShellPath` & `renderSeoHtml` cho `/zh/*`, `/lo/*`, `/th/*`, `/ru/*` (loại trừ `/{lang}/admin*`, `/{lang}/seller*`, `/{lang}/ban-hang*`, `/{lang}/seller-center*`, `/api/*`, file tĩnh), trả đúng `Content-Language`, `<html lang="...">`, `translate="no"`, `og:locale` và đủ `7/7` thẻ `hreflang`.
- [`scripts/check-locale-parity.mjs`](../scripts/check-locale-parity.mjs) *(mới)*: Bộ kiểm tự động UTF-8 không BOM, đối xứng `100%` khóa lá, không chuỗi rỗng và khớp `100%` biến `{placeholder}` với `vi.json`.

### B. Từ Điển 6 Ngôn Ngữ (`5,276/5,276` Khóa), Giao Diện Storefront & Kiểm Thử (`17` tệp)
- [`src/locales/zh.json`](../src/locales/zh.json) *(mới)*, [`src/locales/lo.json`](../src/locales/lo.json) *(mới)*, [`src/locales/ru.json`](../src/locales/ru.json) *(mới)*, [`src/locales/th.json`](../src/locales/th.json): Đạt `5,276/5,276` khóa lá đối xứng tuyệt đối với `vi.json` & `en.json` (`0` khóa thiếu/thừa/rỗng, `0` lệch `{placeholder}`).
- [`src/i18n/storefrontMultilangText.ts`](../src/i18n/storefrontMultilangText.ts) *(mới)* & `10` component Storefront ([`UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`StoreView.tsx`](../src/components/StoreView.tsx), [`PublicStoreView.tsx`](../src/components/seller/PublicStoreView.tsx), [`ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`MallFooter.tsx`](../src/components/mall/MallFooter.tsx), [`AuthModal.tsx`](../src/components/AuthModal.tsx), [`UserWalletModal.tsx`](../src/components/UserWalletModal.tsx), [`CyberLoader.tsx`](../src/components/CyberLoader.tsx), [`PickBundleModal.tsx`](../src/components/digital/PickBundleModal.tsx), [`MarketingNotificationToast.tsx`](../src/components/MarketingNotificationToast.tsx)): Xóa sạch bẫy nhị phân `isEn`, chống tràn ngang chữ Cyrillic/Thái/Lào (`min-w-0`, `truncate`) và giữ tương thích 100% các bài kiểm thử hồi quy cũ.
- [`scripts/tests/test_storefront_6_languages.ts`](../scripts/tests/test_storefront_6_languages.ts) *(mới — Suite `#61`)*, [`package.json`](../package.json), [`scripts/tsc-baseline.json`](../scripts/tsc-baseline.json): Đăng ký `check:locale-parity` & `test:6lang` vào `npm test` (`61` suites) và siết trần TypeScript `1,568 → 1,566`.

---

## 3. Kiểm Thử Đã Chạy & Kết Quả Thực Tế (Trích Xuất Tự Động Từ `docs/release_metrics_55979bb.json`)

### A. 8 Cổng Kiểm Chứng `Clean-Worktree` ([`docs/release_verification_summary.json`](release_verification_summary.json) — `8/8 PASS`, `dirtyFiles = 0`, `0 skipped`)
1. **Gate 1 — `tscPass1` (`tsconfig.homepage.json`):** `exitCode = 0` ([`docs/tsc_check_success.log`](tsc_check_success.log)).
2. **Gate 2 — `tscPass2` (`tsconfig.json` + Per-File Diff-Zero):** `totalErrors = 1,566 <= 1,601` (`delta = -35` so với mốc `1,601`, `effectiveMaxTotal = 1,568`, `checkedChangedTsFiles = 30`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`, đã hạ trần `scripts/tsc-baseline.json` xuống **`1,566`** — [`docs/tsc_full_check.log`](tsc_full_check.log)).
3. **Gate 3 — `check:rule10` (Quét Bí Mật):** `exitCode = 0`, `TOTAL_VIOLATIONS = 0` ([`docs/rule10_secrets_check.log`](rule10_secrets_check.log)).
4. **Gate 4 — `check:i18n` & `check:locale-parity`:** `exitCode = 0` (`77/77` tệp UI `0` chuỗi tiếng Việt ghi cứng; `6/6` ngôn ngữ `vi, en, zh, lo, th, ru` đạt `5,276/5,276` khóa lá, `0` lệch `{placeholder}` — [`docs/i18n_check.log`](i18n_check.log)).
5. **Gate 5 — `check:lean` (Ngân Sách Tinh Gọn & Build-Once Parity):** `exitCode = 0`, **`leanMatchesDeployExact = true`** ([`docs/lean_check.log`](lean_check.log)):
   - Entry `index-CvRgLMVl.js`: **`158.22 KiB`** (`162,019 B < 650 KiB`).
   - Admin `AdminApp-C3_tf64u.js`: **`246.91 KiB`** (`252,840 B < 600 KiB`, dư **`353.09 KiB` / `361,560 B`**, SHA-256 `99e69d43b4ea897d...`).
   - 6 chunk ngôn ngữ tách rời (`100% <= 650 KB`): `zh-B25V3LXU.js` (`243.61 KiB` / `249,461 B`), `locale-en-B1CDkmW9.js` (`246.86 KiB` / `252,785 B`), `locale-vi-5Jaf-5Jf.js` (`295.31 KiB` / `302,398 B`), `ru-DIMRKfGN.js` (`434.83 KiB` / `445,263 B`), `lo-DPr1mqeX.js` (`497.49 KiB` / `509,429 B`), `th-0R66MyNN.js` (`522.11 KiB` / `534,638 B`).
   - Edge Worker `dist/_worker.js`: **`7.5 MiB`** (`7,859,730 B <= 10 MiB`, SHA-256 `ff6f057fa19eb75e...`).
   - Tổng gói `dist/`: **`2,587` tệp / `73.49 MiB`** (`77,059,915 B <= 85 MiB`), manifest digest `f85d566c03cf94275eb455a00e7839a710a6cbb2270b23bdb9fd4a56f737a3f5`.
6. **Gate 6 — `npm test` (Toàn Bộ 61 Bộ Kiểm Thử Hồi Quy):** **`61/61` bộ PASS** (`296` `✅` + `22` `✓` = **`318` pass markers**, `0` failed, gồm **Suite `#61`** `test_storefront_6_languages.ts` `7/7 PASS` — [`docs/test_suite_full.log`](test_suite_full.log)).
7. **Gate 7 — `test:cart-risk-browser` (Chromium Thực):** `exitCode = 0` ([`docs/cart_risk_browser.log`](cart_risk_browser.log)).
8. **Gate 8 — `utf8LogGuard`:** `exitCode = 0` (`9/9` log scratch & `116/116` log deploy chuẩn UTF-8 không BOM — [`docs/utf8_log_guard.log`](utf8_log_guard.log)).

### B. Triển Khai Dual-Pages & Hậu Kiểm Live 6 Ngôn Ngữ (SSR + Policy + Chrome CDP WebP)
- **Triển khai Verified Dist ([`docs/deploy_all_55979bb.log`](deploy_all_55979bb.log)):** `DIRTY_PRE=0`, `DIST_MANIFEST_VERIFIED=true` (`2,587/2,587`), `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), `DEPLOY_SHOP_UPLOADED=116` (`https://c0c1a92b.universal-mall-shop.pages.dev`), `DEPLOY_ADMIN_UPLOADED=116` (`https://5fa7bf36.admin-universal-mall.pages.dev`), `DIRTY_WARNINGS=0`, `DIRTY_POST=0`, `DEPLOY_ALL_EXIT=0`.
- **Xác minh Miền Sản Xuất & Chính Sách ([`docs/verify_pages_release_55979bb.log`](verify_pages_release_55979bb.log), [`docs/verify_policy_links_55979bb.log`](verify_policy_links_55979bb.log)):** `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=55979bb` trên cả 2 miền, `shop_d1_ms: 10–16 ms [12,11,12,10,16]`, `admin_d1_ms: 14–22 ms [21,22,20,15,14]`, Queue Worker `/health` `200 OK`); `36/36` liên kết chính sách & chân trang trả `HTTP 200 OK` (`X-Build-Id=55979bb`), `/sitemap.xml` đủ `14/14` URL chính sách.
- **Xác minh Edge SSR 6 Ngôn Ngữ Live ([`docs/live_6lang_ssr_verify_55979bb.log`](live_6lang_ssr_verify_55979bb.log)):** **`12/12 PASS`** (`LIVE_6LANG_SSR_VERIFY_EXIT=0`) trên `/`, `/en/`, `/zh/`, `/lo/`, `/th/`, `/ru/`, `/zh/store`, `/lo/store`, `/th/store`, `/ru/store`, `/ru/dieu-khoan`, `/th/ads` — toàn bộ trả `HTTP 200`, `X-Build-Id=55979bb`, đúng `Content-Language`, `<html lang="...">`, `translate="no"` trên 5 ngôn ngữ không phải `vi`, đúng `og:locale` và đủ `7/7` thẻ `hreflang` (`vi, en, zh, lo, th, ru, x-default`).
- **Kiểm thử Trực quan Headless Chrome CDP Live ([`docs/visual_cdp_6lang_live_55979bb.log`](visual_cdp_6lang_live_55979bb.log)):** **`15/15 PASS`** (`VISUAL_CDP_6LANG_LIVE_EXIT=0`) ở cả Desktop `1366×768` và Mobile `390×844` trên `/`, `/en/`, `/zh/`, `/lo/`, `/th/`, `/ru/`, `/ru/store` + kiểm thử `F5` reload trên `/ru/store`: **`overflowPx = 0`** trên mọi màn hình, **`0` ảnh vỡ**, **`0` lỗi console/CSP**, lưu `9` ảnh bằng chứng WebP nén chuẩn (`14.46–69.29 KiB <= 350 KB`) tại [`docs/visual_evidence/goi1_6lang_08_12/`](visual_evidence/goi1_6lang_08_12/).

---

## 4. Lệnh Khôi Phục An Toàn (`Rollback`)

```bash
git revert --no-edit 55979bb 052ea69
node scripts/run-release-verification.mjs --clean-worktree --out-dir=scratch/verify_rb --export-dist=dist --manifest-out=.verified-dist-manifest.json
cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json"
```
