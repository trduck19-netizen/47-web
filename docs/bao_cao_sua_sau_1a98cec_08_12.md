# Post-Audit Remediation & Verification Report After `1a98cec` (`§1`–`§8`) — SHA `5aea0e0`

- **Execution Date**: `08/12/2026`
- **Release Code SHA**: [`5aea0e0`](https://github.com/trduck19-netizen/47-web/commit/5aea0e031ff93e436d696fdd4e21bd0b99cdc61e) (from prior milestone `1a98cec` / `d49f469`)
- **Deployed Domains**:
  - Storefront: `https://universal-mall-shop.pages.dev` (Deployment `bde192ac`, `X-Build-Id=5aea0e0`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Deployment `802b04bc`, `X-Build-Id=5aea0e0`)
- **Safety Boundaries 100% Preserved (`Untouched`)**:
  - `0` new D1 migrations (`schema_migrations total=79/79`).
  - `0` edits/queries touching `apps/scamer/**` or Scamer tables.
  - `0` edits to product descriptions / did not run `K2 --apply` / did not generate `description_en`.
  - Preserved OFF state on `7/7` digital feature flags, preserved OFF state on `3` P2P Pilot switches (`enabled=false, allow_create=false`), preserved `key_system_master`, and retained all live demo data per owner decision.
  - Left owner-managed items untouched (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 token `7403`, `/dashboard` login on Shop domain).

---

## 1. Root Cause Analysis (`§1`–`§8`)

1. **`§1(a)` & `§1(b)` Unprefixed `/` hijacked to `en` by legacy `pine_language='en'` & `22` articles count on `/en/dieu-khoan`**:
   - `LanguageContext.tsx` previously allowed `localStorage['pine_language'] === 'en'` to override the unprefixed `/` route (except 20 Vietnamese slugs), forcing returning visitors who previously opened EN onto English when opening `/`. Migrated to **URL-first** resolution for unprefixed routes (using `en` only when the URL has `/en`), auto-clearing legacy `pine_language='en'` on unprefixed `/`, and supporting explicit `/vi/admin` (canonicalizing to `/admin` after locking `'vi'`).
   - On `/en/dieu-khoan`, all 22 articles exist in the DOM (`tocArticlesCount=22`, `renderedArticlePanelsCount=22`), with 2 expanded by default (`01` & `09`, remaining 20 using `hidden="until-found"`). `verify-visual-cdp.mjs` previously did not distinguish `tocArticlesCount` vs `renderedArticlePanelsCount` vs `expandedArticlePanelsCount` vs `visibleHeadingsCount`.
2. **`§2` "Find similar products" button only filtered in-place & was missing from `ProductDetailModal`**:
   - The "Find similar products" button on product cards previously only filtered categories in-place and was absent inside `ProductDetailModal`. Built a Top Layer `<dialog>` (`SimilarProductsModal`) ranking matches by priority (`same game` → `same category` → `same product type` → `related categories`, excluding source item), accessible from all 3 entry points (`UniversalMallView`, `StoreView`, `ProductDetailModal`), using `{ replace: true }` when switching items inside `ProductDetailModal` (preserving `window.history.state` for deep links) so a single `Escape` closes cleanly without history loops.
3. **`§3` Unified D1 Wallet SSOT across `#/wallet` & Dashboard + Admin CORS preflight**:
   - `WalletModule.tsx` still contained `fetchFromCloudflareKV()` and lacked unified aggregation from D1 `wallet_transactions` + `members`; `DashboardModule.tsx` showed `totalDepositedCore` without clear source labeling or `#/wallet` link; `functions/api/admin/wallets/transactions.ts` lacked `OPTIONS` preflight for `X-Admin-Key`/`X-Tenant-Id`.
4. **`§4` Synthetic Codes Audit on D1 `47webdanganh`**:
   - After removing synthetic code generation in `orders/create.ts` during `1a98cec`, ran a direct read-only audit against D1 `47webdanganh` to verify whether any codes matching `^[A-Z0-9]{1,8}-[A-Z0-9]{4}-[A-Z0-9]{4}$` or orders containing synthetic codes existed.
5. **`§5` Log Citation Erratum on `361421e` Report**:
   - `docs/bao_cao_sua_sau_d700151_07_12.md` cited chunk size `AdminApp-C2ZXGeDs.js` and `sync-lite`/`news`/invariants probe outputs under `verify_pages_release_361421e.log` even though that file did not contain those lines. Added an independent post-hoc probe log [`docs/probe_live_361421e_citations_08_12.log`](probe_live_361421e_citations_08_12.log) and corrected provenance citations in the `361421e` report.
6. **`§6` Full Per-Seller Cache Reuse for Cart Badge & Unified `useShopRiskCheck` Error Typing**:
   - Under concurrent risk checks or transient network failures, `useShopRiskCheck.ts` needed in-flight request deduplication (`inFlightBatchRequests`), separation of transient `networkError` from hard blocks, and shared single-seller key caching `s:<sid>|p:` across `UniversalMallView`, `StoreView`, `ProductDetailModal`, and `SimilarProductsModal`.
7. **`§7(a–f)` Stability Hardening & Data Scope Transparency**:
   - `§7(a)` `functions/_worker.ts` now serves SPA shell `200` for `/vi/admin` (both Shop & Admin domains) instead of falling through to 404/storefront, and `LanguageContext.tsx` / `App.tsx` canonicalize `/vi/admin` → `/admin` at `lang="vi"`.
   - `§7(b)` `src/utils/textUtils.ts` cleans truncated HTML/text without leaking raw entities; `src/services/homepageSectionsService.ts` & `marketingService.ts` strengthen empty-data guards; `src/components/CyberLoader.tsx` & `src/utils/productPackageUtils.ts` remove noisy warnings.
   - `§7(c)` `functions/services/marketplace_service.ts` enforces zero synthetic code generation and matches real D1 columns (`pending_balance_core`).
   - `§7(d)` Clarified `2,503` (editable detailed code rows in `#/codes` from `public/data/codes_database.json` + custom codes) vs `14,370` (aggregated counters across `593` games in `wcg_admin_games_v5` shown on Dashboard) directly in `FreeCodesModule.tsx` & `DashboardModule.tsx`.
   - `§7(e)` & `§7(f)` Documented intentional reset of collapsed description state (`isDescExpanded`) on Back/Forward navigation and brief (~1s) skeleton state on `/en/bao-mat` & `/en/ho-tro` during async CMS fetch.
8. **`§8(a–c)` 3 Mobile UX Fixes (`390×844` & `360×800`)**:
   - `§8(a)` `FloatingAnnouncement.tsx` on `< 640px` previously sat too low, overlapping the 5-tab mobile bottom nav (`mall-mobile-bottom-nav`), and auto-dismissed while hidden behind Top Layer modals. Compacted card height below `15%` viewport, raised it to `bottom-[calc(132px+env(safe-area-inset-bottom,0px))]` (creating **`+73 px`** real clearance above Bottom Nav), paused countdown while any Top-Layer modal is open or during interaction, and auto-closed after `8s` on mobile.
   - `§8(b)` `MessagesCenterView.tsx` & `UniversalMallView.tsx`: Kept the 5-tab mobile bottom nav (`mall-mobile-bottom-nav`) continuously visible on `/messages`, added `aria-current="page"` with a non-color-only indicator bar (`after:bg-[#ee4d2d]`), and added bottom padding so the chat input is never obscured.
   - `§8(c)` `UniversalMallView.tsx`: Tightened mobile topbar spacing/padding at `360×800` (and hid long usernames `< 640px` via `hidden sm:inline`), ensuring the `"Sign In"` button (`data-testid="topbar-login-btn"`) never clips (`clipped: false`, `overflowPx: 0`).

---

## 2. Modified Files

### A. Release Code & Test Commit (`5aea0e0` — `35` files)
- **Backend & Edge Worker (`3` files)**:
  - [`functions/_worker.ts`](../functions/_worker.ts)
  - [`functions/api/admin/wallets/transactions.ts`](../functions/api/admin/wallets/transactions.ts)
  - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts)
- **Storefront — Language, `SimilarProductsModal`, Mobile UX & Risk Cache (`13` files)**:
  - Added: [`src/utils/similarProducts.ts`](../src/utils/similarProducts.ts), [`src/components/mall/SimilarProductsModal.tsx`](../src/components/mall/SimilarProductsModal.tsx)
  - Updated: [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx), [`src/App.tsx`](../src/App.tsx), [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx), [`src/components/StoreView.tsx`](../src/components/StoreView.tsx), [`src/components/ProductDetailModal.tsx`](../src/components/ProductDetailModal.tsx), [`src/components/FloatingAnnouncement.tsx`](../src/components/FloatingAnnouncement.tsx), [`src/components/chat/MessagesCenterView.tsx`](../src/components/chat/MessagesCenterView.tsx), [`src/components/ui/AccessibleModalShell.tsx`](../src/components/ui/AccessibleModalShell.tsx), [`src/hooks/useShopRiskCheck.ts`](../src/hooks/useShopRiskCheck.ts), [`src/components/CyberLoader.tsx`](../src/components/CyberLoader.tsx), [`src/utils/textUtils.ts`](../src/utils/textUtils.ts), [`src/utils/productPackageUtils.ts`](../src/utils/productPackageUtils.ts), [`src/services/homepageSectionsService.ts`](../src/services/homepageSectionsService.ts), [`src/services/marketingService.ts`](../src/services/marketingService.ts)
- **Admin Portal & i18n (`6` files)**:
  - [`src/admin/modules/WalletModule.tsx`](../src/admin/modules/WalletModule.tsx), [`src/admin/modules/DashboardModule.tsx`](../src/admin/modules/DashboardModule.tsx), [`src/admin/modules/FreeCodesModule.tsx`](../src/admin/modules/FreeCodesModule.tsx), [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts)
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json)
- **Tests, Release Gates & Audit Logs (`11` files)**:
  - Added **Suite #56**: [`scripts/tests/test_post_1a98cec_fixes.ts`](../scripts/tests/test_post_1a98cec_fixes.ts) (`7/7 PASS`)
  - Added audit & erratum logs: [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log), [`docs/probe_live_361421e_citations_08_12.log`](probe_live_361421e_citations_08_12.log)
  - Updated: [`package.json`](../package.json), [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`scripts/run-release-verification.mjs`](../scripts/run-release-verification.mjs), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/tests/test_post_d700151_open_items_fixes.ts`](../scripts/tests/test_post_d700151_open_items_fixes.ts), [`scripts/tests/test_wave1_storefront_admin_fixes.ts`](../scripts/tests/test_wave1_storefront_admin_fixes.ts), [`docs/bao_cao_sua_sau_d700151_07_12.md`](bao_cao_sua_sau_d700151_07_12.md)

### B. Docs, Evidence & CDP Harness Hardening Commit (`[skip ci]`)
- Hardened CDP test harness [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs) (test script only, zero production code changes): switched to `scrollIntoView({ behavior: 'instant', ... })` to avoid `html { scroll-behavior: smooth }` drift and verified `pathname`/`lang`/`!dialog[open]` during live navigation.
- Committed all UTF-8 release logs, extracted metrics [`docs/release_metrics_5aea0e0.json`](release_metrics_5aea0e0.json), `5` WebP screenshots in [`docs/visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/), this report, and rotated [`CHANGELOG.md`](../CHANGELOG.md) (`#566`, archived `#546`) + [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md) (`ISSUE-404`, archived `ISSUE-384`).

---

## 3. Tests & 2 Cold-Context Review Rounds Executed

1. **Cold-Context Adversarial Review — 2 independent pre-release rounds**:
   - **Round 1** (2 parallel Backend & Frontend reviewers): Reported `0 P0 / 9 P1 / 8 P2` (including `OPTIONS` CORS on `/api/admin/wallets/transactions`, D1 `pending_balance_core` column & 3-argument `releaseDirectGatewayOrderAtomic` parity, pure `src/utils/similarProducts.ts` avoiding `localStorage` on import, pausing `FloatingAnnouncement` timer when a Top-Layer modal opens, nested `SimilarProductsModal` + `ProductDetailModal` transitions, and expanding `Suite #56`). Closed 100% (`17/17`).
   - **Round 2** (independent final sign-off): Reported `0 P0 / 0 P1 / 2 P2` minor findings (`App.tsx:946-952` preserving `window.history.state` on `{ replace: true }` deep-links and `UniversalMallView.tsx:3011` adding `hidden sm:inline` on username to prevent `420–435px` overflow). Fixed both and achieved **`SIGN-OFF PASS: 0 P0 / 0 P1 / 0 P2`**.
2. **8-Gate Clean-Worktree (`node scripts/run-release-verification.mjs --clean-worktree`)** on SHA `5aea0e0` (`DIRTY_FILES=0`).
3. **Single-Path Deploy (`node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)** across both Cloudflare Pages projects.
4. **Live Read-Only Verification (`0` leftover test data)**:
   - `scripts/verify-pages-release.mjs 5aea0e0`
   - `scripts/verify-policy-links.mjs` (`36/36` VI/EN policy routes)
   - Live invariant probe & `AdminApp` chunk SHA-256 ([`docs/live_invariants_5aea0e0.log`](live_invariants_5aea0e0.log))
   - Read-only D1 audit `47webdanganh` ([`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log))
   - Live Chromium CDP (`node scripts/verify-visual-cdp.mjs --live --sha=5aea0e0 --log-file=docs/visual_cdp_5aea0e0.log`)
   - Live read-only real-browser QA (`browser` subagent, host-verified across both `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`) with `5` WebP screenshots (`22.9–47.6 KB <= 350 KB`).

---

## 4. Observed Results (Auto-Extracted & Itemized `§1`–`§8`)

### A. 8-Gate, Deployment & Live Verification Summary (Verbatim)

| Gate / Verification Item | Verbatim Result | Committed Evidence in Repo |
|---|---|---|
| **8-Gate Clean-Worktree (`5aea0e0`)** | **`8/8 PASS`** (`executedGatesCount=8`, `passedGatesCount=8`, `failedGatesCount=0`, `skippedGatesCount=0`, `dirtyFiles=0`, `cleanWorktree=true`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1Exit=0`; `tscPass2Errors=1,582 <= 1,582` (`deltaVsCurrentBaseline=-19` vs `1,601`, `checkedChangedTsFiles=58`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log), [`docs/release_metrics_5aea0e0.json`](release_metrics_5aea0e0.json) |
| **Rule 10 Security & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n=0` across `75/75` files (`4,968/4,968` symmetric VI/EN keys, `missingInEn=0`, `missingInVi=0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Lean Budgets (`Lean Guard`)** | **`AdminApp-DrQ1FpcU.js = 249,792 B (243.94 KiB < 600 KiB)`** (`margin = 356.06 KiB / 364,608 B`, `sha256=1fdfc0a69365ed23...`); `_worker.js = 7,542,569 B (7.19 MiB, sha256=611cc52f0cdfd401...)`; `dist = 2,575 files` (`74,780,151 B / 71.32 MiB` in clean-worktree vs `74,107,272 B / 70.67 MiB` at deploy — `adminAppSha256` & `workerSha256` matched 100%, differing `distBytes` caused `leanMatchesDeployExact=false`) | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_5aea0e0.json`](release_metrics_5aea0e0.json) |
| **Full Test Suite (`56/56` Suites)** | **`56/56` suites PASS** (`checkmarksPassed=241` `✅`, `subCheckmarksPassed=22` `✓`, `totalPassMarkers=263`, `checkmarksFailed=0`, including **Suite #56** `7/7 PASS`), `cartRiskBrowser` PASS, `utf8GateScratchCheckedFiles=95 (failed=0)` | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| **Dual-Pages Verified Deploy (`5aea0e0`)** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,575/2,575`, `digest=fff7589b58f6799f...`), `UTF8_LOG_GUARD_EXIT=0 (checked=96, failed=0)`, `D1_MIGRATE_VERIFY_EXIT=0 (schema_migrations=79/79)`, Shop `bde192ac` (`121` uploaded), Admin `802b04bc` (`121` uploaded), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_5aea0e0.log`](deploy_all_5aea0e0.log) |
| **Live Health, Sitemap & Policy Links** | `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=5aea0e0` on both domains (`shop_d1_ms: 6–10 ms [6,6,8,7,10]`, `admin_d1_ms: 8–11 ms [9,8,8,9,11]`, sitemaps `200`, `seller_media_upload_get=405`, `/api/auth/me=401`, `queue_worker_health=200`); **`36/36` policy routes HTTP `200 OK`** (`X-Build-Id=5aea0e0`) | [`docs/verify_pages_release_5aea0e0.log`](verify_pages_release_5aea0e0.log), [`docs/verify_policy_links_5aea0e0.log`](verify_policy_links_5aea0e0.log) |
| **Live Invariants & Chunk SHA-256** | Live `/assets/AdminApp-DrQ1FpcU.js`: `200 OK`, **`249,792 B`**, `live_admin_chunk_matches_manifest=true`; `/vi/admin` returns `200` on both domains; `/api/admin/wallets/transactions` unauth `401`, `OPTIONS=204` (`x-admin-key=true`, `x-tenant-id=true`); `/api/sync-lite` `"Tu Ma"=true / "Tui Ma"=false`; `/api/news` `10` articles (`title_en=0`); `digital_flags_off=7/7`; P2P `enabled=false, allow_create=false`; `/api/admin/orders` unauth `401` | [`docs/live_invariants_5aea0e0.log`](live_invariants_5aea0e0.log) |
| **Live Chromium CDP (`--live --sha=5aea0e0`)** | **`VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`**: `/en/dieu-khoan` (`tocArticlesCount=22`, `renderedArticlePanelsCount=22`, `expandedArticlePanelsCount=2`, `visibleHeadingsCount=28`, `379` body / `37` FAQ, soak `66,804 ms`, `0` VI leaks); `/en/bao-mat` (`9/9`, `expanded=2`, `150` body / `20` FAQ); `/en/ho-tro` (`62` body / `36` FAQ); `/en/ads` (`18` body); `freshRootWithLegacyEn={pathname:"/", htmlLang:"vi", storedLang:null}`; `findSimilarModal={open:true, cardCount:1, heading:"San pham tuong tu"}` + nested `ProductDetailModal` switch + 1× `Escape` clean close; `mobile390OverlapAndNav={navTop:785, navHeight:59, popupBottom:712, clearancePx:73, navHitClickable:true, overflowPx:0}`; `messagesBottomNav={visibleOnMessages:true, ariaCurrent:"page"}`; `mobile360Header={text:"Dang Nhap", rightPx:352, scrollWidth:59, clientWidth:59, clipped:false, overflowPx:0}` | [`docs/visual_cdp_5aea0e0.log`](visual_cdp_5aea0e0.log) |
| **Live Read-Only Browser QA (Host-Verified)** | Verified across both domains (`0` console errors, `0` broken images, `overflowPx=0`): `1366×768` VI `/store` & EN `/en/store` (`SimilarProductsModal` opened from both product card & `ProductDetailModal`, `2× Escape` closes `2 → 1 → 0`), `/en/dieu-khoan` (`22` articles, `2` expanded `01` & `09`), `/vi/admin` (opens directly in VI Overview Dashboard, canonicalizes to `/admin#/dashboard`, no jump to `/en/admin`), Mobile `390×844` `/` (`clearance=+73.20px` above 5-tab Bottom Nav, `/messages` keeps Bottom Nav with `aria-current="page"`), Mobile `360×800` `/` (`loginBtnRight=341.60px <= 360px`) | `5` WebP images (`22.9–47.6 KB`) in [`docs/visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/) |

### B. Transparent Business & Audit Reconciliation (`§1(b–c)`, `§3`, `§4`, `§7(d–f)`)

1. **`§1(b)` 22-Article Count Structure on `/en/dieu-khoan`** (from [`docs/visual_cdp_5aea0e0.log`](visual_cdp_5aea0e0.log)):
   - `tocArticlesCount = 22`, `renderedArticlePanelsCount = 22`, `expandedArticlePanelsCount = 2` (Articles `01` & `09` open by default; remaining 20 retain `hidden="until-found"` for `Ctrl+F`), `visibleHeadingsCount = 28`, `visibleBodyNodesCount = 379`, `visibleFaqCount = 37`, `soakElapsedMs = 66,804 ms`, `hasVietnameseBodyOrFaqLeak = false`.
2. **`§1(c)` & Pending Owner Verification on Wilson's Personal Machine**:
   - Live CDP confirmed `freshRootWithLegacyEn = { pathname: "/", htmlLang: "vi", storedLang: null }` (auto-clearing legacy `pine_language='en'` on `/`). Hands-on browser validation on Wilson's machine (both dirty and cleared state across `/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads`, and back-to-back 2-item add-to-cart feel) remains pending owner sign-off.
3. **`§3` D1 Wallet SSOT Reconciliation Table** (from [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log) & [`docs/live_invariants_5aea0e0.log`](live_invariants_5aea0e0.log)):
   - **D1 Source `47webdanganh` (`served_by_primary=true`)**: `wallet_transactions` (`67` rows): net deposits `DEPOSIT - ABS(DEPOSIT_REVERSAL) [COMPLETED]` = **`80,000 Core`**, spending `ORDER_PAYMENT + PURCHASE` = **`137,189 Core`**, refunds `REFUND` = **`0 Core`**; `members` table (`4` members) total available balance = **`760 Core`**.
   - **Display Sites**: Dashboard chip (`DashboardModule.tsx`), Balance Changes widget (`RecentBalanceChangesWidget.tsx`), and full Wallet page (`WalletModule.tsx`, `#/wallet`) share the single source `GET /api/admin/wallets/transactions` (`401` unauthenticated, `OPTIONS=204` with `X-Admin-Key`/`X-Tenant-Id` CORS headers) using unified `Core` units.
4. **`§4` Synthetic Codes Audit on D1 `47webdanganh`** (from [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log)):
   - Pattern scan `^[A-Z0-9]{1,8}-[A-Z0-9]{4}-[A-Z0-9]{4}$` on live D1: `inventory_codes_total = 0`, `inventory_codes_glob_candidate = 0`, `orders_total = 0`, `seller_orders_total = 0`, `seller_codes_total = 3` (`3 IN_STOCK`, `0 SOLD`).
   - **Conclusion**: **`0` synthetic codes exist in D1 and `0` orders ever received a synthetic code**.
5. **`§7(d)` Scope Clarification `2,503` vs `14,370` Between `#/codes` and Dashboard** (from [`docs/audit_d1_synthetic_codes_08_12.log`](audit_d1_synthetic_codes_08_12.log)):
   - Dashboard shows **`14,370`** summed from embedded counters across **`593` games** in D1 setting `wcg_admin_games_v5` (`834,587 B`, `SETTINGS_GAMES_AGGREGATED` mode; `wcg_admin_free_codes_v5` does not exist and SQL `codes` table has `0` rows).
   - Free Codes Management (`#/codes`, `FreeCodesModule.tsx`) displays **`2,503`** individually editable rows from `public/data/codes_database.json` + custom codes. Both `FreeCodesModule.tsx` and `DashboardModule.tsx` now explicitly explain the scope distinction.
6. **`§7(e)` & `§7(f)` Documented UI Behaviors**:
   - `§7(e)`: Resetting expanded product description state (`isDescExpanded`) on Back/Forward navigation is intentional UX behavior preventing layout shifts across distinct products.
   - `§7(f)`: Brief (~1s) `skeleton` shimmer on cold open of `/en/bao-mat` or `/en/ho-tro` reflects async CMS loading from `/api/legal/terms-config`, stabilizing cleanly without flicker.

### C. WebP Screenshot Evidence (`<= 350 KB/image`)
- [`01_store_vi_similar_products_modal_1366x768.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/01_store_vi_similar_products_modal_1366x768.webp) (`23.6 KB`) — `/store` VI `1366×768`: `SimilarProductsModal` Top Layer.
- [`02_store_en_similar_products_modal_1366x768.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/02_store_en_similar_products_modal_1366x768.webp) (`22.9 KB`) — `/en/store` EN `1366×768`: clean EN `Similar Products`.
- [`03_admin_vi_canonical_dashboard_1366x768.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/03_admin_vi_canonical_dashboard_1366x768.webp) (`34.4 KB`) — `/vi/admin` `1366×768`: opens directly in VI & canonicalizes to `/admin#/dashboard`.
- [`04_mobile_390x844_popup_above_bottom_nav.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/04_mobile_390x844_popup_above_bottom_nav.webp) (`47.6 KB`) — Mobile `390×844`: notification card sits **`+73.20 px`** above the 5-tab Bottom Nav with zero tap obstruction.
- [`05_mobile_360x800_topbar_zero_clip.webp`](visual_evidence/sua_sau_1a98cec_5aea0e0_08_12/05_mobile_360x800_topbar_zero_clip.webp) (`42.9 KB`) — Mobile `360×800`: topbar & `"Sign In"` button `0px` horizontal overflow, zero clipping.

### D. Post-Audit Erratum (`Erratum` — 08/12/2026)

Source-code verification during follow-up audit identified 2 statements in Section `4.B` of the `5aea0e0` report that overstated the implementation scope at that commit; both were closed conclusively in the next patch ([`docs/bao_cao_sua_8_loi_hau_kiem_08_12.md`](bao_cao_sua_8_loi_hau_kiem_08_12.md)):
1. **Section `4.B.3` (Dashboard wallet chip & local fallback)**: At commit `5aea0e0`, the deposit sum matched `80,000 Core`, but `DashboardModule.tsx`'s `dashboard-deposits-alltime-chip` still queried `/api/admin/dashboard/stats` (a separate endpoint) with `baseMetrics.totalDeposits` / `adminDataService.getTransactions()` fallback, and `WalletModule.tsx` still kept `transactions.filter()` / `members.reduce()` fallback branches when `d1Summary === null`. The follow-up fix unified 100% onto `GET /api/admin/wallets/transactions` (`data-wallet-source="d1.wallets.transactions"`) and deleted every local cache fallback branch.
2. **Section `4.B.5` (Dashboard Giftcode card scope note)**: At commit `5aea0e0`, only `FreeCodesModule.tsx` (`#/codes`) displayed the scope explanation banner (`2,503` vs `14,370`), while the Dashboard Giftcode KPI card lacked a scope note. The follow-up fix added `data-testid="dashboard-giftcodes-scope-note"` and a tooltip distinguishing `Aggregated across 593 games (separate from #/codes table)` directly on the Dashboard.

---

## 5. Commit ID

- **Release Code & Test Commit (pushed to `origin/main` and deployed live to both domains)**:
  - **`5aea0e0`** (`5aea0e031ff93e436d696fdd4e21bd0b99cdc61e`) — `fix(post-1a98cec): D1 wallet SSOT, Top-Layer SimilarProductsModal, URL-first VI, /vi/admin, mobile popup clearance, Suite 56`
- **Docs, Evidence & CDP Harness Commit (`[skip ci]`)**: commit immediately following `5aea0e0` containing `scripts/verify-visual-cdp.mjs` (`scrollIntoView({ behavior: 'instant' })` & `waitFor` hardening), this report, all UTF-8 logs & JSON, `5` WebP screenshots, and `CHANGELOG.md` (`#566`) / `KNOWN_ISSUES.md` (`ISSUE-404`) rotation.

---

## 6. Rollback Command

> Zero new D1 migrations (`schema_migrations=79/79`), so rollback is 100% safe at the source-code & Cloudflare Pages layer (never use `git reset --hard`):

```bash
git revert --no-edit 5aea0e0
npm run build -- --require-clean
node scripts/deploy-all.mjs
```
