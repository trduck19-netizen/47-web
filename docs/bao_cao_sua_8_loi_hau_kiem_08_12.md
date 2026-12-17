# Bao Cao Sua Dut Diem 8 Loi Hau Kiem Sau `dc76f1f` (SHA `210a396` — 08/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Pham vi & Bat bien bao toan**: `0` migration D1 moi (`schema_migrations=80/80`); `0` chinh sua/truy van `apps/scamer/**` hay bang Scamer; giu nguyen du lieu thu live (`UTUYTU`, `3` SaaS lead, `3` ma `seller_codes`), khoa `key_system_master`, TAT `7/7` co Digital & `3` cong tac P2P Pilot (`enabled=false, allow_create=false`), mac dinh Seller Telegram Bot va cac bien/bi mat do chu so huu quan ly.

---

## 1. Nguyen Nhan Goc Re & Cach Sua Dut Diem (8/8 Loi)

| # | Loi hau kiem | Nguyen nhan goc re (Root Cause) | Giai phap da trien khai (`210a396`) |
| :-: | :--- | :--- | :--- |
| **1** | Bam `"Tim san pham tuong tu"` lan 1 dong `ProductDetailModal` (lan 2 moi mo) | `SimilarProductsModal` (`React.lazy`) nam chung 1 `<Suspense fallback={null}>` voi `ProductDetailModal` trong `src/App.tsx`: lan tai chunk dau tien lam toan bo nhanh modal bi suspend/unmount roi remount, khien `<dialog>` cua `ProductDetailModal` bi dong mat. Dong thoi `AccessibleModalShell.tsx` chua bo qua su kien `'close'` bat dong bo cua WHATWG khi dong programmatic hoac remount. | Co lap `<Suspense fallback={null}>` rieng cho tung lazy modal trong `src/App.tsx` (13 boundary doc lap); them `isProgrammaticCloseRef` va chot `if (dialog.open) return;` trong listener `'close'` cua `src/components/ui/AccessibleModalShell.tsx`. |
| **2** | Chip vi Dashboard doc endpoint khac (`/stats`) + con fallback cache local; bao cao `1a98cec` noi qua "1 nguon duy nhat" | `DashboardModule.tsx` doc `depositsAllTime` tu `/api/admin/dashboard/stats` va roi ve `getTransactions()` / `baseMetrics.totalDeposits` khi loi; `WalletModule.tsx` con tinh du phong tu `transactions.filter()` / `members.reduce()`. | Mo rong `GET /api/admin/wallets/transactions` (`functions/api/admin/wallets/transactions.ts`) bo sung `summary.sepayReceivedVnd` (bao ve bang `sqlite_master`, loc theo email thanh vien khop `summaryConditions`/`summaryParams`); nap vao `adminDataService.ts`; xoa toan bo fallback local tai `DashboardModule.tsx` & `WalletModule.tsx` (gan `data-wallet-source="d1.wallets.transactions"`, hien nhan amber `· loi dong bo` / `· sync error` khi refresh loi); bo sung muc **D. Dinh Chinh Hau Kiem (Erratum — 08/12/2026)** vao `docs/bao_cao_sua_sau_1a98cec_08_12.md`. |
| **3** | Mo dialog tu deep-link `?pkg=` thi nut `"Them vao gio"` (`Add to Cart`) bi `disabled` toi khi bam lai o goi | Khi mo deep-link `?pkg=`, `shopRisk.isChecking` chan nut cho toi khi hoan tat kiem tra rui ro, dong thoi lan sync nen (`storeSyncVersion`) lam reset `fetchedDetail` / doi chieu `initialPackageId` phan biet hoa-thuong khien goi chon bi mat truoc khi nguoi dung bam lai. | Prefetch rui ro shop co gioi han thoi gian (`prefetchShopRisk` + `waitBounded`) o ca warm & cold deep-link trong `src/App.tsx` va chuan hoa `matchedPkg.id` khong phan biet hoa-thuong; giu nguyen `fetchedDetail` qua `prevFetchedProductIdRef`, them `findMatchingPackage` khong phan biet hoa-thuong + `packagesKey` + `hasUserPickedPackageRef` tren ca 4 duong chon goi va `aria-busy={isRiskChecking}` tai `src/components/ProductDetailModal.tsx`. |
| **4** | Toast them gio van tieng Viet o locale EN va lap `(variantName)` khi trung `productName` | `cartService.ts` tra thong bao cung tieng Viet va noi `(${variantName})` ke ca khi trung ten san pham; `tStatic()` bi `<html lang="vi">` che khuat truoc khi `LanguageContext` kip cap nhat DOM. | Them khoa doi xung `cart.toasts.*` trong `src/locales/vi.json` & `src/locales/en.json`; uu tien URL-first & chuan hoa BCP-47 trong `LanguageContext.tsx` (`tStatic`); tra `code` + `displayName` cung `formatCartItemDisplayName` chong lap `(variantName)` trong `src/services/cartService.ts`, noi sach tai 5 caller (`ProductDetailModal`, `PublicStoreView`, `StoreView`, `SimilarProductsModal`, `UniversalMallView`). |
| **5** | Truy cap `/vi/admin` khong giu URL (tu cat ve `/admin#/dashboard`) | `syncUrlForLanguage` trong `src/context/LanguageContext.tsx` chi giu tien to `/en/admin`, con `/vi/admin` bi gom chung quy tac cat `/vi/*` cua storefront; `index.html` anti-FOUC cung thieu `/vi/admin`. | Xuat ham `resolveSyncedUrlForLanguage` bao toan tien to tuong minh `/vi/admin` doi xung voi `/en/admin` (giu nguyen canonicalization `/vi/*` cua storefront cho SEO); them `/vi/admin` vao `isAdminSurface` tai `index.html`. |
| **6** | The Giftcode tren Admin Dashboard thieu ghi chu pham vi dem | The Giftcode hien `14.370` (cong don `593` game tu `wcg_admin_games_v5`) nhung thieu chu thich phan biet voi bang dong chi tiet `#/codes` (`2.503` dong). | Bo sung props `testId`, `subtextTestId`, `subtextTitle` cho `src/admin/components/ui/StatCard.tsx` va hien thi ghi chu song ngu `data-testid="dashboard-giftcodes-scope-note"` kem tooltip tren `DashboardModule.tsx` (`Cong don 593 game (khac bang #/codes)` / `Summed across 593 games (differs from #/codes rows)`). |
| **7** | Muc Tin tuc trang chu `/en/` ghi `(10 Articles)` nhung chi hien thi 3 the | Tieu de muc Tin tuc chi in tong so bai (`10`) ma khong neu ro khu vuc trang chu chi xem truoc `3` bai moi nhat, va thieu lien ket `<a href>` truc tiep sang `/en/news`. | Cap nhat `UniversalMallView.tsx`: them `data-testid="mall-news-preview-scope"` (`Showing 3 latest of 10 articles` / `Hien thi 3 bai moi nhat tren 10 bai`), lien ket `<a href>` `data-testid="mall-news-view-all-link"` (`View all 10 articles` → `/en/news`), va noi `onSelectNewsSlug` mo thang bai viet tu `App.tsx`. |
| **8** | 3 anh loi khi cuon trang chu `/en/` | Anh thieu `onError` fallback bat bien; duong dan `/game_icons/coa-tinh-the-atlan.webp` tra `404` tren production; icon `idle-heroes-ky-nguyen-anh-hung` con tro CDN Apple (`mzstatic.com`); anh LCP chua dat `fetchPriority="high"`. | Them bo icon chinh thuc nen WebP `public/game_icons/coa-tinh-the-atlan{,-thumb,-thumb-256}.webp` (`4.57–14.49 KB`); chuan hoa URL `mzstatic.com` ve `/game_icons/<slug>.webp` trong `src/utils/safeImageUrl.ts`; dat `fetchPriority="high"` cho anh hero LCP, `loading={idx < 6 ? 'eager' : 'lazy'}` + `width={240} height={240}` tren luoi Flash Sale & Daily Discover, va gan `applyImageFallback` / `onError` (`dataset.fallbackApplied = '1'`) cho toan bo `<img>` storefront. |

---

## 2. Danh Sach Tep Da Sua

- **Commit code san xuat `210a396` (`28` tep, `+1,468 / -241`)**:
  - Backend: `functions/api/admin/wallets/transactions.ts`
  - Frontend Storefront & Context: `index.html`, `src/App.tsx`, `src/components/ui/AccessibleModalShell.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/StoreView.tsx`, `src/components/seller/PublicStoreView.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/mall/SimilarProductsModal.tsx`, `src/components/mall/MallFooter.tsx`, `src/components/sponsored/FeaturedStoresStrip.tsx`, `src/components/sponsored/SponsoredSlotCard.tsx`, `src/context/LanguageContext.tsx`, `src/services/cartService.ts`, `src/utils/safeImageUrl.ts`
  - Frontend Admin: `src/admin/components/ui/StatCard.tsx`, `src/admin/modules/DashboardModule.tsx`, `src/admin/modules/WalletModule.tsx`, `src/admin/services/adminDataService.ts`
  - Da ngon ngu & Tai san WebP: `src/locales/vi.json`, `src/locales/en.json`, `public/game_icons/coa-tinh-the-atlan.webp` (`14,490 B`), `public/game_icons/coa-tinh-the-atlan-thumb.webp` (`4,566 B`), `public/game_icons/coa-tinh-the-atlan-thumb-256.webp` (`13,596 B`)
  - Kiem thu, Dinh chinh & Cau hinh: `scripts/tests/test_post_dc76f1f_8_fixes.ts` (**Suite #58**, `8/8 PASS`), `scripts/verify-visual-cdp.mjs`, `package.json`, `docs/bao_cao_sua_sau_1a98cec_08_12.md`
- **Commit tai lieu, bang chung & chinh timing CDP (`[skip ci]`)**:
  - `scripts/verify-visual-cdp.mjs` (+2/-1 dong: them `await delay(220);` giua `Escape #1` va `Escape #2` de vuot cua so debounce `120ms` co chu dich cua `AccessibleModalShell.tsx`)
  - Bao cao, log 8-Gate, log live, WebP bang chung & xoay vong bo nho (`CHANGELOG.md`, `docs/archive/CHANGELOG_ARCHIVE_2026.md`, `KNOWN_ISSUES.md`, `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`).

---

## 3. Kiem Thu Da Chay

1. **2 Vong Phan Bien Ngu Canh Lanh**: Vong 1 bat `1 P0` (`TS6133` bien `safeGameIconUrl` chua dung o `UniversalMallView.tsx`), `3 P1`, `5 P2`, `6 P3` → da va sach toan bo; Vong 2 ky duyet **`SIGN-OFF PASS: 0 P0 / 0 P1 / 0 P2`**.
2. **8-Gate Clean Worktree (`node scripts/run-release-verification.mjs --clean-worktree --require-clean`)** tren SHA `210a396`:
   - Logs: [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/release_metrics_210a396.json`](release_metrics_210a396.json), [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/lean_check.log`](lean_check.log), [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log).
3. **Trien khai xac minh 2 mien Cloudflare Pages (`scripts/deploy-all.mjs`)**: [`docs/deploy_all_210a396.log`](deploy_all_210a396.log).
4. **Hau kiem HTTP Live, 36 Duong Dan Chinh Sach & Bat Bien Production**:
   - [`docs/verify_pages_release_210a396.log`](verify_pages_release_210a396.log), [`docs/verify_policy_links_210a396.log`](verify_policy_links_210a396.log), [`docs/live_invariants_210a396.log`](live_invariants_210a396.log).
5. **Kiem thu E2E Chromium CDP Live (`node scripts/verify-visual-cdp.mjs --live --sha=210a396`)**: [`docs/visual_cdp_210a396.log`](visual_cdp_210a396.log).
6. **Kiem thu Trinh duyet thuc chi doc (`browser` subagent, xac thuc qua `BROWSER_HOST_FACTS`)** tren ca `https://universal-mall-shop.pages.dev` va `https://admin-universal-mall.pages.dev` (gom phien Admin da dang nhap `Super Admin · SUPER_ADMIN`), kem `5` anh nen WebP luu tai [`docs/visual_evidence/sua_8_loi_210a396_08_12/`](visual_evidence/sua_8_loi_210a396_08_12/).

---

## 4. Ket Qua Thuc Te (Trich Xuat Nguyen Van Tu Log)

### A. 8-Gate Clean Worktree (`210a396`, `docs/release_metrics_210a396.json`)
- **Trang thai**: **`8/8 PASS` (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)**.
- **TypeScript Auto-Ratchet**: `tscPass1Exit=0`; **`tscPass2Errors=1,581 <= 1,581`** (`baselineCurrent=1,601`, `deltaVsCurrentBaseline=-20`, `deltaVsA3f59aa=-31`, `checkedChangedTsFiles=44`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`).
- **Bao mat & Song ngu**: `check:rule10` `exitCode=0` (`TOTAL_VIOLATIONS=0`); `check:i18n` `exitCode=0` (`77/77` tep, **`5,166/5,166`** khoa khop VI/EN, `0` hardcoded).
- **Ngan sach Tinh gon (`Lean`)**:
  - `AdminApp-6CUIq_1m.js`: **`251,239 B (245.35 KiB < 600 KiB)`**, margin **`354.65 KiB (363,161 B)`**, `sha256=3b69699f6033bdec56c2f682312579059869165c8193650b53df7ca75d2ae31b` (khop 100% giua clean-worktree verify, deploy va live!).
  - `_worker.js`: `7,705,909 B (7.35 MiB <= 10 MiB)`; `dist/`: `2,581` tep (`75,078,015 B / 71.6 MiB` o verify vs `74,405,136 B / 70.96 MiB` o deploy; `leanMatchesDeployExact=false` do chenh dau thoi gian build giua 2 phien bien dich).
- **Bo kiem thu tu dong**: **`58/58` suites PASS** (`checkmarksPassed=260`, `subCheckmarksPassed=22`, `totalPassMarkers=282`, `checkmarksFailed=0`); `cartRiskBrowser` PASS; `utf8LogGuard` PASS (`100/100` o verify, `101/101` o deploy).

### B. Trien Khai & Hau Kiem Live (`docs/deploy_all_210a396.log`, `docs/verify_pages_release_210a396.log`, `docs/verify_policy_links_210a396.log`, `docs/live_invariants_210a396.log`)
- **Deploy**: `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,581/2,581`, `digest=3bd65e24c678ed506d089a2b938faa96d9305035c6e0f48f75a9adf9afa76e5f`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations=80/80`).
  - Shop: `https://2418bd91.universal-mall-shop.pages.dev` (`118` tep tai len)
  - Admin: `https://aed1f304.admin-universal-mall.pages.dev` (`118` tep tai len)
  - `DEPLOY_ALL_EXIT=0`
- **Live HTTP & Policy**: `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=210a396` ca 2 mien (`shop_d1_ms: 8–13 ms [11,13,11,9,8]`, `admin_d1_ms: 7–11 ms [8,8,11,7,9]`, `queue_worker_health=200`); `36/36 routes HTTP 200 OK | Failures: 0`, `/sitemap.xml` `14/14`, `0` huy hieu MOIT gia.
- **Live Invariants (`LIVE_INVARIANTS_EXIT=0`)**: `liveAdminChunkMatchesManifest=true` (`251,239 B`), `/game_icons/coa-tinh-the-atlan.webp` `200 image/webp` (`14,490 B`, `X-Build-Id=210a396`), `-thumb` `200`, `-thumb-256` `200`, `/game_icons/idle-heroes-ky-nguyen-anh-hung.webp` `200 image/webp` (`12,362 B`), `/vi/admin` `200` ca 2 mien, `/api/admin/wallets/transactions` unauth `401` + `OPTIONS 204`, `digitalFlagsOff="7/7"`, `peerMarketConfig={enabled:false, allow_create:false}`.

### C. Kiem Chung E2E CDP & Trinh Duyet Thuc (`docs/visual_cdp_210a396.log` + Browser QA `BROWSER_HOST_FACTS`)
- **CDP Live (`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`, `guestCartItemCount=0`)**:
  - `deepLinkPkgAutoEnabled`: `/en/store?pkg=sprod_1795767321621_14zva`, `htmlLang="en"`, `openDialogs=1`, `addBtnDisabled=false`, `addBtnText="Add to Cart"`.
  - `enCartToast`: `["Success\n\nAdded \"Bo Giftcode Shadow Fight 4: Arena-VTC Game VIP\" to cart!"]`, `hasVietnameseLeak=false`, `hasDuplicateVariantParen=false`.
  - `coldClick1FindSimilar`: `openDialogs=2` (`hasProductDetail=true`, `hasSimilarModal=true`), giu nguyen URL `?pkg=sprod_1795767321621_14zva`; bam `Escape` 2 lan dong sach `2 → 1 → 0`.
  - `enHomeDesktop1366` & `enHomeMobile390`: `totalImages=7`, `brokenImagesCount=0`, `newsScopeText="Showing 3 latest of 10 articles"`, `newsViewAllTag="A"`, `newsViewAllHref="/en/news"`, `newsViewAllText="View all 10 articles"`, `newsCards=3`, `overflowPx=0`.
  - `viAdminPreservedUrl`: `pathname="/vi/admin"`, `hash="#/dashboard"`, `href="https://admin-universal-mall.pages.dev/vi/admin#/dashboard"`, `htmlLang="vi"`.
  - Toan bo bo hoi quy truoc (`enRoutes` `soakElapsedMs=66,583 ms`, `antiViToEnProof`, `a6`, `focusRingAndM5`, `m6`, `post1a98cec`) tiep tuc **PASS 100%**.
- **Trinh duyet thuc chi doc (`BROWSER_HOST_FACTS`: `visited_origins = https://universal-mall-shop.pages.dev, https://admin-universal-mall.pages.dev`, `blocked_origins = none`)**:
  - Xac nhan truc tiep tren phien Admin da dang nhap (`Super Admin · SUPER_ADMIN`) tai `https://admin-universal-mall.pages.dev/vi/admin#/dashboard` (`overflowPx=0`, `htmlLang="vi"`):
    - `[data-testid="dashboard-deposits-alltime-chip"]`: `data-wallet-source="d1.wallets.transactions"`, van ban `"Nap vi (luy ke): 80.000 Core"`.
    - `[data-testid="dashboard-giftcodes-scope-note"]`: `"12.026 hoat dong · Cong don 593 game (khac bang #/codes)"`.
  - Bang chung WebP (`<= 350 KB`/anh, `17.00–41.41 KB`) tai [`docs/visual_evidence/sua_8_loi_210a396_08_12/`](visual_evidence/sua_8_loi_210a396_08_12/):
    - [`01_deeplink_pkg_en_toast_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/01_deeplink_pkg_en_toast_1366.webp) (`37.13 KB`)
    - [`02_cold_click1_find_similar_stacked_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/02_cold_click1_find_similar_stacked_1366.webp) (`17.00 KB`)
    - [`03_en_home_news_scope_zero_broken_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/03_en_home_news_scope_zero_broken_1366.webp) (`34.62 KB`)
    - [`04_en_home_mobile_zero_broken_390.webp`](visual_evidence/sua_8_loi_210a396_08_12/04_en_home_mobile_zero_broken_390.webp) (`37.72 KB`)
    - [`05_vi_admin_dashboard_wallet_giftcode_1366.webp`](visual_evidence/sua_8_loi_210a396_08_12/05_vi_admin_dashboard_wallet_giftcode_1366.webp) (`41.41 KB`, nen tu anh chup host-verified `latest_screenshot: final_step_28.png`)

---

## 5. Commit ID

- **Commit code san xuat**: `210a396` (`210a396f15e648a74d8dd62aba404a91031eaaec`) — da push `origin/main` va trien khai live tren ca `universal-mall-shop` (`2418bd91`) va `admin-universal-mall` (`aed1f304`).
- **Commit tai lieu & bang chung `[skip ci]`**: ghi nhan ngay sau khi dong goi bao cao nay (xem `git log -n 2 --oneline`).

---

## 6. Lenh Khoi Phuc (`Rollback`)

Do khong co migration D1 moi (`schema_migrations=80/80`), co the khoi phuc nguyen ven ve ban `dc76f1f` khong mat du lieu bang lenh khong pha huy:

```bash
git revert --no-edit 210a396
npm run build
npm run deploy:all
```
