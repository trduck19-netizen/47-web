# Full Post-Audit Closure Report After Build `55979bb` (`§1`–`§5`) — 08/12/2026

> **Deployed Source SHA:** `80969b7` (`80969b736aae9b99c0e53c872d60a49d92c40177`, 4-commit atomic chain `58fd029 → a5d2c66 → 1f86788 → 80969b7`)  
> **Live Production Domains:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (`fc48e2f5`, `123` files uploaded) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (`59f66a0e`, `123` files uploaded)  
> **Preserved Boundaries:** `0` new D1 schema migrations (`schema_migrations = 81/81`), `0` edits to `apps/scamer/**` or Scamer D1 tables, preserving `key_system_master`, Cloudflare Secrets, `7/7` Digital flags OFF & P2P Pilot OFF (`enabled=false, allow_create=false`), keeping Admin Portal & Seller Center in standard bilingual `vi`/`en`, and leaving 2 separate tracks untouched (EN descriptions / K2 and legacy test password rotation).  
> **Cold-Context Adversarial Review:** 2 rounds in [`docs/cold_review_80969b7.md`](cold_review_80969b7.md) — closed all 6 findings (0 P0 / 3 P1 / 3 P2) and 3 LOW (total 9 findings) → **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.

---

## 1. Root Cause

1. **`§1` Vietnamese leaks in `zh/lo/th/ru` despite `5,276` symmetric dictionary keys:**
   - Pure utilities (`fulfillmentAndEscrowPolicy.ts`, `productCardPresenter.ts`, `productPackageUtils.ts`, `storeCategoryLocalization.ts`, `textUtils.ts`, `floatingNotification.ts`) and components (`NewsView.tsx`, `NewsDetailModal.tsx`, `FloatingAnnouncement.tsx`, `Toast.tsx`, sponsored/wishlist/coupon/shipping widgets) still used binary `language === 'en'` / `isEn` checks, routing `zh/lo/th/ru` back to Vietnamese. Additionally, 6 `useMemo` hooks in `StoreView`, `ProductDetailModal`, and `UniversalMallView` depended only on `[..., language]` (missing `t`), freezing Vietnamese fallbacks during cold locale chunk loads.
   - `lo.json` contained broken word spacing (`ຕະຫຼາດອຸດສາຫະ ກຳ`) and 33 stray English strings in hero/footer; `ru.json` used uppercase Cyrillic `0С` (`VietQR 0С`) and awkward article counter phrasing (`Показаны еще статьи ...`).
2. **`§2` & `§3` Routing gaps for `/{zh,lo,th,ru}/admin|seller` & Edge SSR metadata:**
   - `_worker.ts` excluded `/{zh,lo,th,ru}/admin|seller` from SSR while `App.tsx`/`sellerPortalTheme.ts` only recognized `vi`/`en`, causing manually typed URLs to fall back to the storefront; SSR reused `brand.taglineEn` across `zh/lo/th/ru`, emitted short `Content-Language` codes instead of BCP-47 (`zh-CN`, `lo-LA`, `th-TH`, `ru-RU`), and `index.html:196-200` still kept 3 Google Fonts `<link>` tags plus only 2 languages in `availableLanguage`.
3. **`§4` & `§5` Remaining D1/API/Admin & Release Gate items:**
   - Ghost ledger row `tx_1794059441134` (+2,000 Core, `07/11/2026`) inflated the `DEPOSIT` KPI to `80,000` instead of `78,000 Core` (while the real balance chain `TX-MANUAL-97104172` `27 → 2027` → `tx_adj_1794063345090_bv0p2` `2027 → 72027` proved actual wallet balance was never double-credited).
   - `GET /api/platform-leads` did not apply `WHERE status = ?` to `COUNT(*)`; `/api/platform-leads/visibility` lacked IP rate limiting; `POST /api/platform-leads` lacked format/whitelist validation for `package_type`; `/api/platform-leads*` routes lacked `405` + `Allow`; `POST /api/telegram/miniapp-auth` lacked per-bot rate limiting and used bucket `'unknown'`; `st:cancel` swallowed errors via `.catch(() => {})`; `sepay-credit.ts` read balance prior to the batch instead of atomically inside the batch.
   - Admin `#/dashboard` passed `transactions.length = 10` instead of `total = 67` to the Balance Changes widget footer; `#/platform-leads` read 3 hardcoded demo leads from `dataService.ts` instead of D1; `#/api-keys` lacked `Tier-0 / Tier-1 / Tier-2` badges and silently switched to `NEWS_FULL` in single-mode; `#/members` role edits did not call `PUT /api/admin/members/:id`; 3 docs still carried the stale `"Suite #59 8/8"` label; `run-release-verification.mjs` had not wired `check:locale-parity` & `check:report-integrity`, and `lean_check.log` did not print per-locale chunk byte sizes.

---

## 2. Modified & Added Files (`61` Files Across 4 Atomic Commits)

- **Commit `58fd029` — Slice 1 (`i18n-storefront`, `25` files):**
  - `src/locales/{vi,en,zh,lo,th,ru}.json` (`+85` symmetric leaf keys `5,276 → 5,361`, fixed `lo.json` & `ru.json`).
  - `src/context/LanguageContext.tsx` (exported `translateForLanguage`), `src/utils/{fulfillmentAndEscrowPolicy,productCardPresenter,productPackageUtils,storeCategoryLocalization,textUtils}.ts`, `src/types/floatingNotification.ts`.
  - `src/components/{FloatingAnnouncement,NewsView,NewsDetailModal,ProductDetailModal,StoreView,Toast}.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/shipping/ShippingTrackingModal.tsx`, `src/components/sponsored/{FeaturedStoresStrip,SponsoredSlotCard}.tsx`, `src/components/voucher/ShopeeCouponModal.tsx`, `src/components/wishlist/WishlistDrawerModal.tsx`. (Audited `MallFooter.tsx`: single `<MallFooter` render site inside `UniversalMallView.tsx` [line `4599` at HEAD], `0` `isEn`.)
- **Commit `a5d2c66` — Slice 2 (`edge-routing`, `7` files):**
  - `functions/_worker.ts`, `functions/services/html_security_headers.ts`, `src/App.tsx`, `src/components/seller/sellerPortalTheme.ts`, `index.html`, `src/index.css`, `public/_headers`.
- **Commit `1f86788` — Slice 3 (`backend-d1`, `9` files, including `2` new):**
  - `functions/services/d1_ip_rate_limit.ts` *(new)*, `docs/sepay_ghost_reconcile_08_12.log` *(new)*, `functions/api/platform-leads/{index,visibility,[id]}.ts`, `functions/api/telegram/miniapp-auth.ts`, `functions/services/seller_telegram_bot_service.ts`, `functions/api/admin/sepay-credit.ts`, `functions/api/admin/members/[id].ts`.
- **Commit `80969b7` — Slice 4 (`admin-gates`, `20` files, including `2` new):**
  - `src/shared/apiScopeTiers.ts` *(new)*, `scripts/tests/test_post_55979bb_full_closure.ts` *(new — Suite `#62`)*, `src/admin/components/RecentBalanceChangesWidget.tsx`, `src/admin/modules/{ApiKeysModule,DashboardModule,MembersModule,PlatformLeadsModule}.tsx`, `src/admin/services/adminDataService.ts`, `src/services/dataService.ts`, `scripts/{check-lean-budgets.cjs,extract-release-metrics.mjs,run-release-verification.mjs}`, `scripts/tests/{cdp_verify_post_210a396.mjs,test_post_210a396_and_tg_wave2.ts,test_storefront_6_languages.ts}`, `package.json`, `CHANGELOG.md`, `docs/bao_cao_api_quan_tri_va_api_ca_nhan_08_12.md`, `docs/bao_cao_goi1_6_ngon_ngu_storefront_08_12.md`, `docs/cold_review_a242eba.md`.

---

## 3. Tests Executed

1. **D1 Production Reconciliation (`§4a`, Option A — zero hard deletes):** Executed 1 atomic batch via `wrangler d1 execute 47webdanganh --remote --file` (`tx_1794059441134`: `COMPLETED → DUPLICATE_GHOST` + inserted `security_logs` `sec_reconcile_ghost_tx_1794059441134`) and read-only verification → [`docs/sepay_ghost_reconcile_08_12.log`](sepay_ghost_reconcile_08_12.log).
2. **Cold-Context Adversarial Review (`§5a`):** 2 independent rounds by `cold-reviewer` → [`docs/cold_review_80969b7.md`](cold_review_80969b7.md).
3. **10-Gate Clean-Worktree Verification (`§4p, §4s, §5b, §5c`):**
   `node scripts/run-release-verification.mjs --clean-worktree --out-dir <scratch> --export-dist dist --manifest-out <scratch>/manifest.json` → [`docs/release_verification_summary.json`](release_verification_summary.json), [`docs/locale_parity_check.log`](locale_parity_check.log), [`docs/report_integrity_check.log`](report_integrity_check.log), [`docs/lean_check.log`](lean_check.log).
4. **Verified Dist Deployment & Exact Metric Extraction (`Build-Once`):**
   `cmd /c "set CLOUDFLARE_API_TOKEN=&& node scripts/deploy-all.mjs --use-verified-dist dist --manifest <scratch>/manifest.json --log-file docs/deploy_all_80969b7.log"` + `node scripts/extract-release-metrics.mjs 80969b7 --write --require-exact` → [`docs/deploy_all_80969b7.log`](deploy_all_80969b7.log), [`docs/release_metrics_80969b7.json`](release_metrics_80969b7.json).
5. **Live HTTP, Security, 6-Language SSR, 302 Redirect, Policy & Real Browser CDP Verification (`§1, §2, §3, §4t, §5e`):**
   - `node scripts/verify-pages-release.mjs 80969b7 --log-file docs/verify_pages_release_80969b7.log`
   - `node scripts/run-live-security-probes.mjs 80969b7` → [`docs/live_security_probes_80969b7.log`](live_security_probes_80969b7.log)
   - `node scripts/verify-policy-links.mjs --expected-sha=80969b7` → [`docs/verify_policy_links_80969b7.log`](verify_policy_links_80969b7.log)
   - Verified 26 routes across 6-language SSR, `302` `/{zh,lo,th,ru}/admin|seller`, read-only `/en/admin` on shop domain & API `405`/`400` contracts → [`docs/live_6lang_ssr_verify_80969b7.log`](live_6lang_ssr_verify_80969b7.log)
   - Verified real Headless Chrome CDP (`1366×768` & `390×844`) across `/zh/`, `/lo/`, `/ru/`, `/ru/news`, `/{zh,lo,th,ru}/store` (cards, category chips, clicking `ProductDetailModal`, clean-session `FloatingAnnouncement`), read-only `/en/admin` on shop domain → [`docs/visual_cdp_post_55979bb_80969b7.log`](visual_cdp_post_55979bb_80969b7.log) & 14 WebP screenshots in [`docs/visual_evidence/post_55979bb_08_12/`](visual_evidence/post_55979bb_08_12/).

---

## 4. Verified Proof (Observed Results)

> All numbers below are extracted verbatim from [`docs/release_metrics_80969b7.json`](release_metrics_80969b7.json) and committed UTF-8 log files under `docs/`.

### A. 10-Gate Clean-Worktree Verification (`DIRTY_FILES=0`, `10/10` PASS, `0` skipped)
- **Pass 1 (`tsc_check_success.log`):** `PASS1_EXIT=0` (`0` errors).
- **Pass 2 (`tsc_full_check.log`):** **`1,565`** errors (`<= 1,566`, `deltaVsCurrentBaseline = -36` vs hard ceiling `1,601`, **`diffBaseSha = "55979bb"`**, `checkedChangedTsFiles = 42`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`, `canRatchetDown = true`, ratcheted `scripts/tsc-baseline.json` from `1,566 → 1,565`).
- **Rule 10 (`rule10_secrets_check.log`):** `TOTAL_VIOLATIONS=0`, `RULE10_EXIT=0`.
- **i18n (`i18n_check.log`):** `I18N_EXIT=0` (`77/77` files, `5,361/5,361` keys, `0` hardcoded Vietnamese strings).
- **Locale Parity (`locale_parity_check.log` — `§5b`):** `LOCALE_PARITY_EXIT=0` (`5,361/5,361` leaf keys across all `6/6` languages `vi, en, zh, lo, th, ru`, `0` missing/extra/empty/`{placeholder}` mismatches).
- **Lean Guard & 8-Chunk Byte Table (`lean_check.log` — `§5c`, `9/9 PASS`, `leanMatchesDeployExact = true`):**

| Chunk | Built Filename | Size (Bytes) | Size (KiB) | SHA-256 (First 16 Chars) |
| :--- | :--- | ---: | ---: | :--- |
| `index` | `index-gFJSmjLx.js` | `162,039` | `158.24` | `d527aa57b26cf6c1` |
| `AdminApp` | `AdminApp-CcCrmLQn.js` | `257,200` | `251.17` | `20f3367b59cc349c` *(headroom `348.83 KiB` / `357,200 B` < 600 KiB)* |
| `locale-vi` | `locale-vi-giTwMffR.js` | `306,398` | `299.22` | `bf1807bc5a993f39` |
| `locale-en` | `locale-en-b61lSYGX.js` | `256,233` | `250.23` | `a7c66b7d90fb8b6e` |
| `zh` | `zh-DihGR76p.js` | `252,969` | `247.04` | `d07502c7e6faf862` |
| `lo` | `lo-Itis8EJv.js` | `517,277` | `505.15` | `e570165e9021daa6` |
| `th` | `th-CJCLtffQ.js` | `541,961` | `529.26` | `287945638958f82d` |
| `ru` | `ru-CEL3Whdn.js` | `450,692` | `440.13` | `81e64f59aa80afd1` |
| `_worker.js` | `dist/_worker.js` | `7,884,000` | `7.52 MiB` | `32bb853a4efdb71f` *(<= 10 MiB)* |
| `dist/` | `2,587` files | `77,136,498` | `73.56 MiB` | Manifest `4ac6e8f97aa3817c` *(<= 85 MiB)* |

- **Full Test Suite (`test_suite_full.log`):** **`62/62`** suites PASS (`306` `✅` + `22` `✓` = `328` pass markers, `0` failed; including **Suite `#62`** `10/10 PASS`, Suite `#61` `7/7 PASS`, Suite `#60` `17/17 PASS`, Suite `#59` `11/11 PASS`, guardrails `8/8 PASS`).
- **Cart Risk Browser (`cart_risk_browser.log`):** `CART_BROWSER_EXIT=0` (PASS).
- **Report Integrity (`report_integrity_check.log` — `§4p`):** `REPORT_INTEGRITY_EXIT=0` (PASS).
- **UTF-8 Log Guard (`utf8_log_guard.log`):** `UTF8_LOG_GUARD_EXIT=0` (`11/11` scratch, `119/119` at deploy, `0` failed, `selfLogEncoding = UTF-8`).

### B. D1 SePay Reconciliation (`§4a`), Dual-Pages Deploy, Live HTTP Security Probes & Chrome CDP
- **D1 Reconciliation (`docs/sepay_ghost_reconcile_08_12.log`):** `success = true` (`4` queries, `changes = 2`, `rows_written = 3`). KPI `kpi_completed_deposit_sum`: **`80000 → 78000`**; `kpi_completed_rows`: `67 → 66`; `wallet_transactions_total_rows`: **`67 → 67`** (`0` hard deletes); `reconcile_audit_rows`: `0 → 1` (`sec_reconcile_ghost_tx_1794059441134`). Audit trail for Koda: `TX-MANUAL-97104172` (`27 → 2027`, `COMPLETED`, `2026-11-07 13:50:40`) ➔ `tx_adj_1794063345090_bv0p2` (`+70000`, **`2027 → 72027`**, `COMPLETED`, `2026-11-07T14:55:45.090Z`).
- **Dual-Pages Deploy (`docs/deploy_all_80969b7.log`):** `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`2,587/2,587`, `digest=4ac6e8f97aa3817c...`), `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `fc48e2f5` (`123` uploaded), Admin `59f66a0e` (`123` uploaded), `DEPLOY_ALL_EXIT=0`.
- **Production Pages Release (`docs/verify_pages_release_80969b7.log`):** `PRODUCTION_VERIFY_EXIT=0`, `X-Build-Id=80969b7` on both domains, `shop_d1_ms: 6–6 ms [6,6,6,6,6]`, `admin_d1_ms: 7–8 ms [7,8,8,7,8]`, Queue `/health` `200`, `36/36` policy routes `200 OK` (`docs/verify_policy_links_80969b7.log`).
- **Live HTTP Security Probes (`docs/live_security_probes_80969b7.log` — `§5e`):** `SHOP_X_BUILD_ID=80969b7`, `ADMIN_X_BUILD_ID=80969b7`, **`PROBES_PASSED=8/8`**, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`.
- **Live 6-Lang SSR, 302 Redirects, Read-Only `/en/admin` & API 405/400 (`docs/live_6lang_ssr_verify_80969b7.log`):** `26/26 PASS` (`LIVE_6LANG_SSR_VERIFY_EXIT=0`):
  - `13/13` SSR routes `200 OK` with BCP-47 `Content-Language` (`vi-VN`, `en-US`, `zh-CN`, `lo-LA`, `th-TH`, `ru-RU`), localized `<title>` & `<meta description>`, `7/7` `hreflang`, `0` Google Fonts (`index.html` + CSP), 6-language `availableLanguage`.
  - `8/8` routes `/{zh,lo,th,ru}/admin*` & `/{zh,lo,th,ru}/{seller|ban-hang|seller-center}*` return **`302`** + `Cache-Control: no-store` + `X-Robots-Tag: noindex` to `/en/admin*` and `/en/seller*` (preserving query strings).
  - `1/1` `/en/admin` on shop domain (HTTP read-only): `200 OK`, `X-Build-Id=80969b7`, `Content-Language=en-US`, `html.lang=en`, `0` Google Fonts.
  - `4/4` `/api/platform-leads*` routes: `405` with accurate `Allow` headers (`index`, `visibility`, `:id`) and `POST` returning `400 INVALID_FULL_NAME` prior to D1 writes.
- **Live Headless Chrome CDP (`docs/visual_cdp_post_55979bb_80969b7.log` — `17/17 PASS`, `PROBES_FAILED=0`, `VISUAL_CDP_POST_55979BB_EXIT=0`, `14` WebP images `17.64–87.36 KiB` `<= 350 KB` in [`docs/visual_evidence/post_55979bb_08_12/`](visual_evidence/post_55979bb_08_12/)):**
  - `/zh/` (`1366×768`): `overflowPx=0`, `brokenImgs=0/10`, `consoleErrors=0`, `viLeaks=[]`, clean-session `FloatingAnnouncement` popup 100% Chinese (`"新通知 / 🎁 欢迎来到 Pine Universal Mall..."`).
  - `/lo/` (`1366×768`): `brokenSpacing=false` (`0` broken spacing `ອຸດສາຫະ ກຳ`), `enLeftovers=[]` in hero & footer, `viLeaks=[]`, `overflowPx=0`, `brokenImgs=0/10`.
  - `/ru/` & `/ru/news` (`1366×768`): `bad0C=false`, `good0c=true` (`VietQR 0 с`), `awkwardOld=false`, `naturalNew=true` (`Показаны статьи ...`), `viLeaks=[]`.
  - `/zh/store`, `/lo/store`, `/th/store`, `/ru/store` (`1366×768` & `390×844` + clicking `ProductDetailModal`): all `9/9` category filter chips translated, `ProductDetailModal` opens cleanly (`open=true`) with **`0` leaked Vietnamese strings**, `overflowPx=0`, `brokenImgs=0`, `consoleErrors=0`.
  - `/en/admin` on shop domain (`1366×768`, **READ-ONLY DOM — no form fill/submit**, `§4t`): `pathname=/en/admin`, `htmlLang=en`, `hasLoginInput=true`, `overflowPx=0`, `consoleErrors=0` (`live_shop_en_admin_readonly_1366x768.webp`, `17.64 KiB`).
- **Honest Live Verification Scope Limit (Authenticated Admin UI on `https://admin-universal-mall.pages.dev`):**
  - Confirmed `https://admin-universal-mall.pages.dev/admin#/dashboard` loads cleanly (`hasTurnstile=false`, `hasPasswordInput=true`, `X-Build-Id=80969b7`, `AdminApp-CcCrmLQn.js` matches manifest).
  - However, login with local test credentials returned `HTTP 400 (LOGIN_FAILED)` (no auth bypass or password guessing attempted). Consequently, the 4 authenticated live Admin screens (`#/dashboard` `78,000 Core` + `67 ledger events`, `#/platform-leads` `0` demo leads, `#/api-keys` `Tier-0/1/2` badges, `#/members` D1 role change modal) were **not directly exercised via a live authenticated session** — they were verified automatically at the real D1 layer (`docs/sepay_ghost_reconcile_08_12.log`) and via source/unit contract tests (`Suite #62` `10/10 PASS`, `Suite #60` `17/17 PASS`).

---

## 5. Commit IDs & Messages

- `58fd029` — `feat(i18n): localize storefront policies, cards, chips, popups & 6-lang dicts (§1, §3d, §4k)`
- `a5d2c66` — `fix(edge): redirect extra-lang admin/seller routes, localize SSR tags & drop Google Fonts (§2, §3a-c)`
- `1f86788` — `fix(api): harden platform-leads, miniapp-auth dual rate limits, atomic sepay-credit & D1 reconcile (§4a,c,e,f,h,i,j,m,r)`
- `80969b7` — `feat(admin): add Tier-0/1/2 chips, D1 leads/roles, 10-gate verification & Suite #62 (§4d,g,l-q,s, §5b-d)` *(verified & deployed production SHA)*
- Docs & release evidence commit `[skip ci]` immediately after `80969b7` (recording `docs/cold_review_80969b7.md`, this report, UTF-8 logs, `CHANGELOG.md`, `KNOWN_ISSUES.md`, and `scripts/tsc-baseline.json` `1,566 → 1,565`).

---

## 6. Rollback Command

- **This release has `0` new D1 schema migrations (`schema_migrations = 81/81`):**
  1. **Revert source commits and redeploy previous build (`55979bb`):**
     ```powershell
     git revert --no-commit 80969b7 1f86788 a5d2c66 58fd029
     git commit -m "revert: rollback post-55979bb closure (58fd029..80969b7)"
     git push origin main
     cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
     ```
     *(Or use 1-click rollback to deployment `c0c1a92b` / `5fa7bf36` of `55979bb` in the Cloudflare Pages Dashboard.)*
  2. **Revert the historical SePay reconciliation row `§4(a)` separately (only if restoring `tx_1794059441134` back to `COMPLETED`):**
     ```sql
     UPDATE wallet_transactions
     SET status = 'COMPLETED'
     WHERE id = 'tx_1794059441134' AND status = 'DUPLICATE_GHOST';
     ```
     *(Execute via SQL file + `wrangler d1 execute 47webdanganh --remote --file=...`.)*
