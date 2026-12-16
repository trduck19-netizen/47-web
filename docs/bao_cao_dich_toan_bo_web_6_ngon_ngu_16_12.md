# Báo Cáo Triển Khai & Nghiệm Thu: Dịch 100% Toàn Bộ Website Universal Mall Sang Đủ 6 Ngôn Ngữ (`en, zh, th, vi, lo, ru`) — Ngày 16/12/2026

> **Chuẩn báo cáo 6 mục (`AGENTS.md §2`) & Trích xuất tự động không chép tay (`Rule 14`)**  
> **Release SHA:** `3aff5cee` (`3851c433` → `49e0e26` → `1408bcfb` → `818be2a4` → `3aff5cee`)  
> **Trạng thái Live:** Đã deploy đồng bộ `universal-mall-shop.pages.dev` (`8fbff2ab`) và `admin-universal-mall.pages.dev` (`d6140f86`), D1 giữ nguyên `105/105` migrations (`\$0` chi phí Cloudflare — Rule 15), bảo toàn `Pine Game Store` (`ACTIVE`).

---

## 1. Nguyên Nhân Gốc Rễ & Mục Tiêu Phạm Vi
Trước đợt triển khai này, hệ thống đa ngôn ngữ của sàn tồn tại 3 nút cổ chai kiến trúc và độ phủ:
1. **Chạm trần kích thước chunk từ điển gốc (`th-DULTDiyG.js = 648.50 / 650.00 KiB`)**: Chỉ còn dư `1.50 KiB` trước giới hạn `650 KiB`/chunk của Vite, không thể nạp thêm hơn `8,600` khóa dịch mới vào `src/locales/*.json`; đồng thời `33` bộ test cũ đọc trực tiếp `src/locales/vi.json` (`>= 5,618` lá) nên không thể cắt xóa khóa nền.
2. **Khóa cứng 2 ngôn ngữ VI/EN ở Edge SSR, Kênh Người Bán & Cổng Quản Trị**: `functions/_worker.ts`, `index.html`, `sellerPortalTheme.ts`, `LanguageSelector.tsx`, `SellerPortalTopbar.tsx`, `d1_billing_guard_service.ts` và `edge_rate_limit_service.ts` chuyển hướng 302 hoặc giới hạn `/{zh,th,lo,ru}/{admin,seller}` về EN/VI, và thiếu SSR 6 ngôn ngữ cho `/{lang}/gian-hang/<slug>`, trang `503` Kill Switch và JSON `429` Rate Limit.
3. **Nợ đa ngôn ngữ diện rộng (`3,277` vi phạm `i18n-baseline` trên `61` tệp + `1,320` ternary `isEn ?` + `326` hàm `tr(vi, en)` + `70` `t('...', 'VI')` fallback)**: Kênh Người Bán (`25` tệp, `17` tab), Web Khách/Pháp lý (`58` tệp) và Cổng Quản Trị Admin (`72` tệp UI, `31+` mô-đun) còn chuỗi tiếng Việt ghi cứng và nhánh nhị phân VI/EN.

---

## 2. Danh Sách Tệp Đã Sửa & Kiến Trúc Triển Khai (4 Đợt)

### Đợt 1 (`3851c433`) — Kiến Trúc Gói Từ Điển Phân Khu Tải Lười, Mở Khóa 6 Ngôn Ngữ Edge SSR/503/429 & Trang Gian Hàng Công Khai
- **Từ điển phân khu tải lười (`src/context/LanguageContext.tsx`, `scripts/check-locale-parity.mjs`, `src/locales/packs/*-{en,zh,th,vi,lo,ru}.json`)**: Giữ nguyên `100%` `6,729 × 6` khóa nền tại `src/locales/*.json` (`0` byte tăng cho `th-DULTDiyG.js = 648.50 KiB`), tách toàn bộ khóa mới vào **6 gói phân khu lười** (`storefront`, `seller`, `admin-core`, `admin-growth`, `admin-ops`, `admin-ops-b`) qua `import.meta.glob('../locales/packs/*.json')`, `resolveRequiredDomainPacks()` và `ensureDomainLocalePacks()`.
- **Edge SSR, `503` Kill Switch & `429` Rate Limit 6 ngôn ngữ (`functions/services/ssr_i18n_service.ts`, `functions/_worker.ts`, `functions/routes/seo_entity_resolvers.ts`, `functions/services/d1_billing_guard_service.ts`, `functions/services/edge_rate_limit_service.ts`, `index.html`)**: Bỏ 302 ép về EN/VI; hỗ trợ trực tiếp `200 OK` kèm `<html lang>`, `Content-Language` BCP-47 và `<title>` bản địa cho cả `/{lang}/admin`, `/{lang}/seller`, `/{lang}/gian-hang/<slug>` (6 ngôn ngữ); bảo toàn 301 giữ tiền tố ngôn ngữ cho `/{lang}/ban-hang` & `/{lang}/seller-center`; miễn trừ `/{lang}/admin` cho đủ 6 ngôn ngữ trong Kill Switch `503`; giảm `functions/_worker.ts` xuống **`3,536` dòng** (`<= 3,600`).
- **Bộ chuyển ngôn ngữ & Trang Gian Hàng Công Khai (`src/components/LanguageSelector.tsx`, `SellerPortalTopbar.tsx`, `SellerOnboardingLanding.tsx`, `SellerPortalApp.tsx`, `AdminApp.tsx`, `sellerPortalTheme.ts`, `storefrontMultilangText.ts`, `PublicStoreView.tsx`)**: Mở khóa đủ 6 ngôn ngữ trên Admin & Seller; dùng `t('storefrontThemes.<id>')` và `formatCurrency(...)` trên `PublicStoreView.tsx`.

### Đợt 2 (`49e0e26`) — 100% Kênh Người Bán (`25` tệp, `17` tab)
- Dịch trọn vẹn `SellerCenterView.tsx` (`224` khóa, `-71` lỗi TS, `0` `t('...', 'VI')`), `SellerDealHunterManager.tsx` (`141` khóa, bỏ hoàn toàn hàm `tr(vi, en)`), cùng `15` bảng điều khiển phụ (`SellerPortalApp`, `SellerProductEditorModal`, `SellerStorefrontStudio`, `SellerAlipayPanel`, `SellerCryptoPanel`, `SellerMomoPanel`, `SellerTelegramBotManager`, `SellerDigitalBundlesPanel`, `SellerSepayManager`, `SellerPortalSidebar`, `SellerAffiliateManager`, `SellerDailyBillingManager`, `SellerMessagesTab`, `SellerPromoExtensionPanel`, `SellerSponsoredManager`, `SellerSaasProCard`).
- Gộp **`465` khóa × `6` ngôn ngữ** vào `src/locales/packs/seller-{lang}.json` (`seller-th.json = 43.6 KiB << 650 KiB`) và khóa toàn bộ `25/25` tệp vào `STRICT_NO_TERNARY_FILES` trong `scripts/check-hardcoded-i18n.cjs`.

### Đợt 3 (`1408bcfb`) — 100% Web Khách, Pháp Lý & Tiện Ích (`58` tệp)
- Xóa sạch **100% (`25/25`) tệp nợ `i18n-baseline` của Web Khách** (`GiveawaysView`, `MyReceivedCodesModal`, `GrowthCenterModal`, `UtilitiesView`, `EmailSubscriptionModal`, `PlatformSolutionsView` ×2, `MissionDetailModal`, `DownloadAppModal`, `AdminView`, `AllUpcomingGamesModal`, `GameEventsList`, `GameDownloadSection`, `LuckyWheelSection`, `TelegramView`, `TodayCodesView`, `MissionsView`, `ShareModal`, `StorefrontView`, `CodePlaygroundModal`, `SubmitCodeModal`, `BookmarkDrawer`, `ProductModal`, `TelegramHomeBanner`, `EventCountdownBadge`).
- Hoàn thiện 6 ngôn ngữ trên `UniversalMallView`, `MallFooter`, `MarketingNotificationToast`, `StoreView`, `PeerMarketView`, `PeerOfferChatCard`, `SponsoredAdsPortalView`, `SupportCenterView`, `LegalDocumentShell`, `LanguageSeoHead`, `TurnstileWidget`, `NewsDetailModal`, `ProductCheckoutModal`, `UserWalletModal`, `ErrorBoundary`, `appRoutingHelpers.ts` và `src/App.tsx` (**`1,493` dòng `<= 1,500`**).
- Gộp **`1,206` khóa × `6` ngôn ngữ** vào `src/locales/packs/storefront-{lang}.json` (`storefront-th.json = 123.1 KiB << 650 KiB`).

### Đợt 4A (`818be2a4` + `3aff5cee`) — 100% Cổng Quản Trị Admin (`72` tệp UI, `31+` mô-đun), Ratchet `0/0` & Suite `#104`
- Dịch sạch toàn bộ **81/81** tệp `.tsx` trong `src/admin/**` (khung `AdminApp`, `AdminTopbar`, `AdminSidebar`, `AdminLayout`, `AdminLoginGuard`, `Dashboard`, `Orders`, `Members`, `SellerModeration`, `Products`, `Wallet`, `SePay`, `CodeInventory`, `ApiKeys` giữ nguyên `ALL_API_SCOPES` 89 quyền & Rule 10, `AdminDealHunter` xóa sạch `194` `tr()`, `Marketing`, `FloatingNotification`, `PlatformLeads`, `Growth`, `Telegram`, `FirstPurchase`, `EmailNotification`, `Translations`, `Crawler`, `News`, `PrivateCodes`, `UpcomingGames`, `ContentCMS`, `EventScheduler`, `Utilities`, `Missions`, `Games`, `AdminGameEvents`, `GiftcodesModeration`, `FreeCodes`, cùng toàn bộ UI primitives & modals).
- Gộp **`6,944` khóa × `6` ngôn ngữ** chia cân bằng vào 4 gói lười:
  - `admin-core-{lang}.json`: `1,675` khóa (`th = 158.5 KiB`)
  - `admin-growth-{lang}.json`: `2,033` khóa (`th = 228.6 KiB`)
  - `admin-ops-{lang}.json`: `1,724` khóa (`th = 170.6 KiB`)
  - `admin-ops-b-{lang}.json`: `1,512` khóa (`th = 142.8 KiB`)
- Khóa `178/178` tệp `IN_SCOPE_UI_FILES`, siết **`scripts/i18n-baseline.json`: `3,277 → 0` vi phạm (`0` tệp còn nợ trên toàn bộ `201/201` tệp giao diện)**, siết **`scripts/tsc-baseline.json`: `1,311 → 1,224` (`-87` lỗi TS)**, bổ sung **Suite `#104`** (`scripts/tests/test_full_site_6_lang_i18n_16_12.ts`, `7/7 PASS`) và cập nhật `11` kiểm thử chuỗi nguồn cũ (`3aff5cee`).

---

## 3. Kiểm Thử Đã Chạy
1. **10-Gate Clean-Worktree Release Verification** (`node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json`): `tscPass1`, `tscPass2` + Per-File Auto-Ratchet, `check:rule10`, `check:i18n`, `check:locale-parity`, `check:lean`, toàn bộ `104/104` bộ kiểm thử (`run-smart-tests.mjs --all`), `test:cart-risk-browser`, `check:report-integrity`, `check:utf8-logs`.
2. **Build-Once Dual-Pages Deploy** (`node scripts/deploy-all.mjs --use-verified-dist=dist --manifest=.verified-dist-manifest.json`, OAuth cục bộ, `DIRTY_PRE=0`, `DIRTY_POST=0`, xác minh D1 `105/105`).
3. **Live HTTP Probes & Policy Links** (`scripts/run-live-security-probes.mjs`, `scripts/verify-policy-links.mjs`).
4. **Live 6-Language Edge SSR & Headless Chromium CDP Visual QA** (dự phòng minh bạch cho `chrome-devtools` MCP chưa gắn phiên theo `GEMINI.md §1`): ma trận `24` URL SSR 6 ngôn ngữ + `28` lượt truy cập trực quan `Desktop 1366×768` & `Mobile 390×844` + thao tác thật đổi ngôn ngữ `/seller (en)` → `/th/seller (th)` kèm **F5 reload** + chụp `6` ảnh bằng chứng WebP `<= 350 KiB`.

---

## 4. Kết Quả Thực Tế (Trích Xuất Tự Động Từ JSON/Log Trong Repo)

| Hạng Mục Kiểm Chứng | Kết Quả Đo Thực Tế (`3aff5cee`) | Tệp Bằng Chứng Trong Repo |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree** | **`10/10` PASS** (`0` skipped, `DIRTY_FILES=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) · [`docs/release_metrics_3aff5cee.json`](release_metrics_3aff5cee.json) |
| **Toàn Bộ Bộ Kiểm Thử (`npm test`)** | **`104/104` suites PASS** (`536 ✅ + 22 ✓ = 558` markers, `0` failed; gồm **Suite `#104`** `7/7`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Cổng `check:i18n` & Baseline Ratchet** | **`0/0` vi phạm** (`3,277 → 0`, `IN_SCOPE 178/178`, toàn sàn `201/201`, `0` tệp còn nợ) | [`docs/i18n_check.log`](i18n_check.log) · [`scripts/i18n-baseline.json`](../scripts/i18n-baseline.json) |
| **Cổng `check:locale-parity`** | **PASS `6/6` ngôn ngữ** (`6,729 × 6` nền + `6` gói phân khu × `6` = **`+8,630+` khóa mới**, `0` thiếu/rỗng/lệch placeholder) | [`docs/locale_parity_check.log`](locale_parity_check.log) |
| **TypeScript Auto-Ratchet (`tscPass1`/`2`)** | `tscPass1=0`; `tscPass2=1,224 <= 1,224` (**`-87` lỗi so với `1,311`**, `-377` vs `1,601`, `perFileDiffZeroPassed=true`, `85` tệp đổi) | [`docs/tsc_ratchet_3aff5cee.log`](tsc_ratchet_3aff5cee.log) |
| **Ngân Sách Kích Thước (`Lean`)** | `AdminApp-DJIOfePd.js = 236.13 KiB` (margin `363.87 KiB`), `index = 180.97 KiB`, `th-DULTDiyG.js = 648.50 KiB < 650 KiB`, `_worker.js = 8.41 MiB <= 10.00 MB`, `dist = 2,646` tệp (`79.11 MiB`), `leanMatchesDeployExact = true` | [`docs/lean_check.log`](lean_check.log) · [`docs/release_metrics_3aff5cee.json`](release_metrics_3aff5cee.json) |
| **Bảo Mật Rule 10 & Log UTF-8** | `rule10 = 0`; `utf8LogGuard = PASS` (`300/300` gate, `306/306` monitored, `18/18` strict hygiene, `failed=0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log) · [`docs/log_hygiene_3aff5cee.log`](log_hygiene_3aff5cee.log) |
| **Deploy Đồng Bộ 2 Dự Án Pages** | `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `D1 105/105`, Shop `8fbff2ab` (`177` files) & Admin `d6140f86` (`177` files) | [`docs/deploy_all_3aff5cee.log`](deploy_all_3aff5cee.log) |
| **Live Security & Policy Probes** | `PROBES_PASSED=8/8`, `PROBES_FAILED=0`; `verify-policy-links`: **`36/36 HTTP 200 OK`**, `Failures=0` | [`docs/live_security_probes_3aff5cee.log`](live_security_probes_3aff5cee.log) · [`docs/live_policy_links_3aff5cee.log`](live_policy_links_3aff5cee.log) |
| **Live 6-Lang SSR + Chromium CDP** | SSR **`24/24 OK`**; CDP **`28/28 PASS`** (`1366×768` & `390×844`: `overflowPx=0`, `brokenImgs=0`, `console/page/net errors=0`, chuyển `/seller → /th/seller` + **F5** giữ nguyên `th`) + `6` ảnh WebP (`22.7–65.4 KiB`) | [`docs/visual_evidence/i18n_6lang_full_16_12/live_6lang_cdp_qa_3aff5cee.log`](visual_evidence/i18n_6lang_full_16_12/live_6lang_cdp_qa_3aff5cee.log) |

> **Lưu ý phạm vi kiểm tra (`GEMINI.md §1` & `Rule 14`):** Phiên chạy không gắn MCP `chrome-devtools`, nên kiểm chứng trực quan live được thực hiện bằng **Headless Chromium CDP thật** trên production (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`). Các ảnh WebP kiểm chứng lưu tại [`docs/visual_evidence/i18n_6lang_full_16_12/`](visual_evidence/i18n_6lang_full_16_12/): `home_th_desktop.webp` (`65.4 KiB`), `store_pine_zh_desktop.webp` (`42.6 KiB`), `store_pine_lo_desktop.webp` (`49.2 KiB`), `seller_th_desktop.webp` (`50.2 KiB`), `admin_ru_desktop.webp` (`22.7 KiB`), `home_ru_mobile.webp` (`37.9 KiB`). Riêng dữ liệu UGC do chủ shop tự nhập trong D1 (như tên/mô tả sản phẩm của `Pine Game Store`) được giữ nguyên vẹn theo thiết kế (không tự động sửa DB thật).

---

## 5. Commit IDs
- Đợt 1 (Kiến trúc gói phân khu + Edge SSR/503/429 + Public Storefront): `3851c433`
- Đợt 2 (100% Kênh Người Bán — `25` tệp, `465` khóa × `6`): `49e0e26`
- Đợt 3 (100% Web Khách, Pháp lý & Tiện ích — `58` tệp, `1,206` khóa × `6`): `1408bcfb`
- Đợt 4A (100% Cổng Quản Trị Admin — `72` tệp, `6,944` khóa × `6`, `i18n 3,277→0`, `tsc 1,311→1,224`, Suite `#104`): `818be2a4`
- Đồng bộ 11 kiểm thử nguồn cũ sang gói 6 ngôn ngữ (Release SHA đã deploy): `3aff5cee`

---

## 6. Lệnh Khôi Phục (`Rollback`)
Vì đợt triển khai không có migration D1 mới (`105/105` không đổi), hoàn tác an toàn 100% bằng `git revert` chuỗi 5 commit mã nguồn (cấm `git reset --hard`) và deploy lại từ bản sạch:
```bash
git revert --no-commit 3aff5cee 818be2a4 1408bcfb 49e0e26 3851c433
git commit -m "revert(i18n): rollback full-site 6-language waves 1-4A to pre-3851c433"
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist=dist --manifest=.verified-dist-manifest.json
```
Hoặc khôi phục tức thì trên Cloudflare Pages Dashboard → **Deployments** → **Rollback** về bản `43a58c65` (`5553d279` Shop / `855054bb` Admin).
