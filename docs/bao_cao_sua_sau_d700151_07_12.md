# Deployment & Verification Report: Closing All Open Items After `d700151` (`§1`–`§8`) — SHA `361421e`

- **Execution Date**: `07/12/2026`
- **Release Code SHA**: [`361421e`](https://github.com/trduck19-netizen/47-web/commit/361421eb99d06b2b12786b970cad90897c904d1c) (from prior milestone `ca7f9ce` / live build `d700151`)
- **Deployed Domains**:
  - Storefront: `https://universal-mall-shop.pages.dev` (Deployment `c6c31beb`, `X-Build-Id=361421e`)
  - Admin Console: `https://admin-universal-mall.pages.dev` (Deployment `252d6296`, `X-Build-Id=361421e`)
- **Safety Boundaries 100% Preserved**:
  - `0` new D1 migrations (`schema_migrations total=79/79`, keeping all `7/7` digital feature flags OFF).
  - `0` edits/queries touching `apps/scamer/**` or Scamer tables.
  - Did not execute `K2 --apply`, preserved `key_system_master`, kept all `3` P2P Pilot switches OFF (`enabled: false, allow_create: false, default_hold_hours: 24`), `0` deletions of `wcg_cart_*` receipts, and left owner-managed items untouched (`GEMINI_API_KEY`, `CRON_SECRET`, CI D1 token `7403`).

---

## 1. Root Cause Analysis & Pre-Fix Reproduction Evidence

Before modifying any source file, a reproduction harness executed directly against `d700151` (using `schema/d1_prod_schema.sql`) recorded UTF-8 evidence in [`docs/before_repro_d700151_open_items.log`](before_repro_d700151_open_items.log):

1. **`§7(a)` Refund fail-open gaps (`order_refund_service.ts`)**: Branch A (`orders`) swallowed read failures on `inventory_codes` and `seller_ledger (HOLD)`; Branch B (`seller_orders`) swallowed read failures on `seller_ledger (HOLD)` and `seller_code_views`. Pre-fix reproduction: `REPRO_7A_FAIL_OPEN | httpStatus=200 sellerPendingAfter=100000 buyerBalAfter=110000` (credited buyer while skipping seller clawback).
2. **`§7(b)` Inter-shop direct-gateway escrow release (`escrow_service.ts`, `marketplace_service.ts`)**: `confirmReceivedAndRelease()` executed `UPDATE seller_orders SET status='COMPLETED'` first and then called `recordLedgerTransaction(...).catch(() => {})`; `releaseDueSellerOrders()` likewise swallowed ledger write failures. Pre-fix reproduction: `REPRO_7B_SILENT_SWALLOW | confirmSuccess=true ord1Status=COMPLETED cronSuccessCount=1 cronErrors=0 ord2Status=COMPLETED supplierAvail=0`.
3. **`§8(f)` 3 silent `.catch(() => {})` sites in shipping (`order_shipping_service.ts`, `webhooks/shipping/[carrier].ts`, `shipping/[id].ts`)**: `PATCH /api/shipping/:id` updated `shipping_orders` standalone and swallowed `UPDATE orders`/`seller_orders` errors (reproduced `patchStatus=200 shipRow=DELIVERED sellerOrder=SHIPPING (split_brain=true)`); webhook swallowed `healStmts` failures returning `200 matched: false`; `order_shipping_service` swallowed lease failure persistence errors.
4. **`§1(a)` & `§1(b)` Unintended `VI → EN` jump & EN leak scan coverage (`LanguageContext.tsx`, `verify-visual-cdp.mjs`)**: `detectInitialLanguage` & `syncLanguageFromUrl` silently wrote `pine_language='en'` when visiting `/en/admin`, `navigator.language = 'en-US'` flipped `/` to `'en'`, and `handleStorage` overwrote URLs on unprefixed VI tabs (`/`, `/quang-cao`); meanwhile the legacy CDP script checked only `h1–h3` headings without scanning body nodes or FAQ `<details>` answers.
5. **`§5` `AdminApp` near `600 KiB` ceiling (`598.97 KiB`)**: `src/admin/services/adminDataService.ts:31` statically imported `src/data/crawler_sources.json` (`434.3 KB`) solely as an empty-`localStorage` fallback even though `CrawlerModule.tsx` already loaded it in its own lazy chunk.
6. **`§6(a)` ~1s Cart Badge lag (`UniversalMallView.tsx`, `useShopRiskCheck.ts`)**: `handleAddProductToCart` called `await fetch('/api/marketplace/shop-risk?seller_ids=...')` uncached on every click, and `useShopRiskCheck.ts` previously cached only batch keys `s:a,b|p:` without populating single-seller keys `s:a|p:`.
7. **`§6(b)`, `§6(c)`, `§8(a)` & Documentation Errata (`§2`, `§3`, `§4`, `§8(b–e)`)**:
   - `§6(b)`: The `"v1"` badge on 7 digital features came from `DigitalFeaturesModule.tsx:431` rendering `item.version` (OCC) beside the feature title (not stored in feature names) → locked **Option A**, moving it to the Updated column + Detail modal as `Rev {version}` with bilingual tooltips.
   - `§6(c)`: Directly verified live `GET /api/news?limit=5`: `10/10` D1 articles are Vietnamese originals (`title_en = 0`), not a locale filtering bug; updated UI to prefer `article.title_en` whenever EN content is added.
   - `§8(a)`: `UniversalMallView.tsx:679` hardcoded `useState<number>(277)` causing a `277` flash before `/api/news?limit=1` returned `10`.
   - `§8(b)`: Verified `0` occurrences of `"Tui Ma"` in source code and live `GET /api/sync-lite` (`hasTuMa=true, hasTuiMa=false`).
   - `§2`, `§3`, `§4`, `§8(c)`, `§8(e)`: Removed stale `138/138` (`CHANGELOG.md` `#559`) and `2/2` (`docs/bao_cao_sua_p2_gio_hang_65e387c_07_12.md`), standardized `KNOWN_ISSUES.md` line counting, tabulated `d700151` review rounds, and recorded the `dist/` file-count delta chain.

---

## 2. Modified Files

### Source Code & Tests (Commit `361421e` — `23` files)
- **Backend RC-3 Fail-Closed & CAS (`6` files)**:
  - [`functions/services/order_refund_service.ts`](../functions/services/order_refund_service.ts)
  - [`functions/services/marketplace_service.ts`](../functions/services/marketplace_service.ts)
  - [`functions/services/escrow_service.ts`](../functions/services/escrow_service.ts)
  - [`functions/services/order_shipping_service.ts`](../functions/services/order_shipping_service.ts)
  - [`functions/api/webhooks/shipping/[carrier].ts`](../functions/api/webhooks/shipping/%5Bcarrier%5D.ts)
  - [`functions/api/shipping/[id].ts`](../functions/api/shipping/%5Bid%5D.ts)
- **Frontend Anti-Jump, Lean `AdminApp`, Cart Badge, `newsCount`, `Rev` Badge & i18n (`8` files)**:
  - [`src/context/LanguageContext.tsx`](../src/context/LanguageContext.tsx)
  - [`src/admin/services/adminDataService.ts`](../src/admin/services/adminDataService.ts)
  - [`src/admin/modules/GamesModule.tsx`](../src/admin/modules/GamesModule.tsx)
  - [`src/hooks/useShopRiskCheck.ts`](../src/hooks/useShopRiskCheck.ts)
  - [`src/components/mall/UniversalMallView.tsx`](../src/components/mall/UniversalMallView.tsx)
  - [`src/admin/modules/DigitalFeaturesModule.tsx`](../src/admin/modules/DigitalFeaturesModule.tsx)
  - [`src/locales/vi.json`](../src/locales/vi.json), [`src/locales/en.json`](../src/locales/en.json)
- **Tests, CDP, Lean Guard & Guardrails (`9` files)**:
  - Added **Suite #54**: [`scripts/tests/test_post_d700151_open_items_fixes.ts`](../scripts/tests/test_post_d700151_open_items_fixes.ts) (`6/6` test groups against `schema/d1_prod_schema.sql`)
  - Added before-repro log: [`docs/before_repro_d700151_open_items.log`](before_repro_d700151_open_items.log)
  - Updated: [`package.json`](../package.json), [`scripts/verify-visual-cdp.mjs`](../scripts/verify-visual-cdp.mjs), [`scripts/check-lean-budgets.cjs`](../scripts/check-lean-budgets.cjs), [`scripts/extract-release-metrics.mjs`](../scripts/extract-release-metrics.mjs), [`scripts/pre-commit-guard.mjs`](../scripts/pre-commit-guard.mjs), [`scripts/tests/test_seller_direct_sepay.ts`](../scripts/tests/test_seller_direct_sepay.ts), [`scripts/tests/test_post_65e387c_refund_shipping_fixes.ts`](../scripts/tests/test_post_65e387c_refund_shipping_fixes.ts).

### Documentation, Errata & Evidence (`[skip ci]` Commit)
- [`CHANGELOG.md`](../CHANGELOG.md) (entry `#564`, erratum `§2` in `#559`, archived `#544` → [`docs/archive/CHANGELOG_ARCHIVE_2026.md`](archive/CHANGELOG_ARCHIVE_2026.md))
- [`KNOWN_ISSUES.md`](../KNOWN_ISSUES.md) (`ISSUE-402`, archived `ISSUE-382` → [`docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`](archive/KNOWN_ISSUES_ARCHIVE_2026.md))
- [`docs/bao_cao_sua_p2_gio_hang_65e387c_07_12.md`](bao_cao_sua_p2_gio_hang_65e387c_07_12.md) (erratum `§3`)
- [`docs/bao_cao_sua_hau_kiem_3b6b28c_07_12.md`](bao_cao_sua_hau_kiem_3b6b28c_07_12.md) (errata `§8(c)` & `§8(e)`)
- [`docs/bao_cao_sua_sau_d700151_07_12.md`](bao_cao_sua_sau_d700151_07_12.md) (this report) + [`docs/release_metrics_361421e.json`](release_metrics_361421e.json) + UTF-8 logs + `4` WebP screenshots in [`docs/visual_evidence/sua_sau_d700151_361421e_07_12/`](visual_evidence/sua_sau_d700151_361421e_07_12/).

---

## 3. Tests & 2 Cold-Context Review Rounds Executed

1. **Pre-Release Independent Review (2 cold-context rounds)**:
   - **Round 1**: Reported **`0 P0 / 3 P1 / 3 P2 / 3 P3`**:
     - `P1-1`: `adminDataService.syncGameCrawlerSources` & `deleteGameCrawlerSources` did not auto-hydrate `loadDefaultCrawlerSourcesAsync()` on a clean browser (risk of overwriting `localStorage`/KV with empty data).
     - `P1-2`: `GamesModule.tsx` lacked a sequence guard against race conditions when switching Game A → Game B before lazy import resolved.
     - `P1-3`: `verify-visual-cdp.mjs` did not yet scan FAQ answer nodes `<details> > :not(summary)` or `[data-terms-panel]`.
     - `P2-1` (`marketplace_service.ts` classifying `alreadySettledOrIneligible` for `DISPUTED`/`REPORTED`/`pending_manual_code=1`), `P2-2` (`useShopRiskCheck.ts` `invalidateShopRiskCache` clearing both batch and single keys on `retry`/error), `P2-3` (`verify-visual-cdp.mjs` using Unicode lookarounds instead of `\b` for `Da Nang`/`Dong`/`VND`), `P3-1` (added 4 VI path slugs `/tai-khoan`, `/muc-luc-a-z`, `/sap-ra-mat`, `/trung-tam-ho-tro`), `P3-2` (`seller_code_views` checking all `allCodeIdsToRecall`), `P3-3` (restoring original `order.status`/`escrow_status` in the `orders` branch).
     - → Resolved 100% (`9/9`) and locked regressions into `Suite #54`.
   - **Round 2**: Confirmed **`SIGN-OFF PASS (0 P0 / 0 P1 / 0 P2)`**, 100% SQL placeholder/bind parity against `schema/d1_prod_schema.sql`.
2. **8-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree`)** on SHA `361421e`.
3. **Single-Path Deploy (`deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json`)** (`DIRTY_PRE=0`, `DIRTY_POST=0`, `D1_MIGRATE_VERIFY_EXIT=0`).
4. **Live Read-Only Verification + Chromium CDP (`--fixture --live --sha=361421e`) + Real Browser QA (`browser` subagent)** across `universal-mall-shop.pages.dev` and `admin-universal-mall.pages.dev`.

---

## 4. Observed Results (Auto-Extracted From [`docs/release_metrics_361421e.json`](release_metrics_361421e.json))

| Gate / Verification Item | Verbatim Result | Evidence Source in Repo |
|---|---|---|
| **8-Gate Clean-Worktree (`361421e`)** | **`8/8 PASS` (`0` failed, `0` skipped, `dirtyFiles=0`, `cleanWorktree=true`)** | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Pass 1 & Pass 2 Ratchet** | `tscPass1Exit=0`; `tscPass2Errors=1585 <= 1585` (`delta=-16` vs `1601`, `checkedChangedTsFiles=40`, `perFileDiffZeroPassed=true`, `perFileRegressions=[]`) | [`docs/tsc_check_success.log`](tsc_check_success.log), [`docs/tsc_full_check.log`](tsc_full_check.log) |
| **Rule 10 Security & i18n Guard** | `TOTAL_VIOLATIONS=0`; `check:i18n=0` violations across `75/75` files (`4,930/4,930` symmetric VI/EN keys) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log) |
| **Lean Budgets (`§5` AdminApp)** | **`AdminApp-C2ZXGeDs.js = 246,418 B (240.64 KiB < 600 KiB)`** — **`adminAppMarginKiB = 359.36 KiB` (`367,982 B` headroom, cut `-358.33 KiB` from `598.97 KiB`)**; `_worker.js = 7,536,628 B (7.19 MiB)`; `dist = 2,573 files (71.26 MiB)`; **`leanMatchesDeployExact=true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_361421e.json`](release_metrics_361421e.json) |
| **Full Test Suite (`54/54` Suites)** | **`54/54` suites PASS (`218` checkmarks passed, `0` failed)**, `cartRiskBrowser` PASS, `utf8GateScratchCheckedFiles=89 (failed=0)` | [`docs/test_suite_full.log`](test_suite_full.log), [`docs/cart_risk_browser.log`](cart_risk_browser.log) |
| **Single-Path Dual-Pages Deploy** | `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIRTY_WARNINGS=0`, `DIST_MANIFEST_VERIFIED=true` (`digest=117428cdb7099b53...`), `D1_MIGRATE_VERIFY_EXIT=0 (79/79)`, Shop `c6c31beb` (`104` uploaded), Admin `252d6296` (`104` uploaded), `DEPLOY_ALL_EXIT=0` | [`docs/deploy_all_361421e.log`](deploy_all_361421e.log) |
| **Live Health, Sitemap & Endpoint Smoke (`361421e`)** | `X-Build-Id=361421e` on both domains (`/` VI `200`, `/en/` EN `200`, Admin `/` `302`); `shop_d1_ms: 6–8 ms`, `admin_d1_ms: 23–41 ms`; `shop_sitemap` & `admin_sitemap` (`noindex, nofollow`) `200`; `seller_media_upload_get` `405`; `/api/auth/me` unauth `401`; `queue_worker_health` `200` | [`docs/verify_pages_release_361421e.log`](verify_pages_release_361421e.log) |
| **Provenance Erratum `§5` (Build Chunk & Post-Hoc Probe Backfill)** | Built chunk size `AdminApp-C2ZXGeDs.js = 246,418 B` (build manifest SHA-256 recorded in deploy log — not in `verify_pages_release_361421e.log`). The `sync-lite`/`news`/invariants probes not originally logged in `verify_pages_release_361421e.log` were re-measured post-hoc against live build `1a98cec`: `/api/sync-lite` (`200`, `250,666 B`, `"Tu Ma"=true`, `"Tui Ma"=false`), `/api/news` (`200`, `news_total=10`, `title_en=0`), `digital_flags_off=7/7`, P2P `enabled=false, allow_create=false`, `/api/admin/orders` unauth `401` | [`docs/deploy_all_361421e.log`](deploy_all_361421e.log), [`docs/probe_live_361421e_citations_08_12.log`](probe_live_361421e_citations_08_12.log) |
| **Chromium CDP (`--fixture --live`)** | `VISUAL_CDP_VERIFY_EXIT=0`, `consoleErrors=[]`: 4 live `/en/*` routes scanned `379`/`150`/`62`/`18` body + FAQ nodes (`0` VI leaks, `0px` overflow), `66,407 ms` soak on `/en/dieu-khoan` (`379` nodes, `37` FAQs, `0` leaks), VI→EN anti-jump PASS in both fixture & live (`/` Escape & `/quang-cao` kept `lang=vi`), fixture cart badge `150ms`/`93ms` (`0` redundant HTTP calls under `450ms` simulated latency) | [`docs/visual_cdp_361421e.log`](visual_cdp_361421e.log) |
| **Live Read-Only Browser QA (`1366×768`)** | Passed all `6/6` checks on `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`: `/` & `/en/` displayed `(10 Bai viet)`/`(10 Articles)` (no `277`); both VIP packages displayed `"Tu Ma"` (`"Tui Ma": false`); `/quang-cao` kept VI; `/en/dieu-khoan` (22 articles expanded) & `/en/ho-tro` (FAQ #1 expanded) clean EN; Admin loaded `/assets/AdminApp-C2ZXGeDs.js`; `0` console errors, `0` broken images, `overflowPx <= 0` | `4` WebP images (`28.7–70.1 KB`) in [`docs/visual_evidence/sua_sau_d700151_361421e_07_12/`](visual_evidence/sua_sau_d700151_361421e_07_12/) |

### Standardized `KNOWN_ISSUES.md` Count (`§4`) & `dist/` Delta Chain (`§8(e)`)
- **Authoritative `KNOWN_ISSUES.md` counts** (emitted directly by `npm run check:guardrails`):
  - `knownIssuesNewlinesWcL = 198` (`wc -l`), `knownIssuesSplitLines = 199` (`split(/\r?\n/).length`), `knownIssuesEntries = 20` (`ISSUE-402 → ISSUE-383`, passing `<= 20` entries and `<= 350` lines per `AGENTS.md`).
- **`dist/` file-count delta chain**:
  - `46b68df`: `2,571` → `3b6b28c`: `2,573` (`+2` chunks `addressService-*.js` & `shippingService-*.js`) → `d700151`: `2,572` (`-1` Rollup merged `shippingService-*.js`) → **`361421e`: `2,573`** (`+1` lazy chunk `crawler_sources-*.js` split out of `AdminApp`).

### Pending Manual Owner Confirmation (Wilson)
- **`§1(c)`**: One-time verification on Wilson's personal browser (both dirty and cleared state) across `/en/dieu-khoan`, `/en/bao-mat`, `/en/ho-tro`, `/en/ads` to close `§1`.
- **`§6(a)`**: Back-to-back 2-item add-to-cart click test on Wilson's machine confirming instant `1 → 2` badge update feel (CDP verified `150ms`/`93ms` with `0` redundant `/api/marketplace/shop-risk` fetches after prefetch).

---

## 5. Commit ID

- **Release Code & Test Commit (pushed to `origin/main` and deployed live)**:
  - **`361421e`** — `fix: close post-d700151 RC-3 fail-open, VI-to-EN jump, AdminApp 434KB lazy-load, cart badge cache, Suite 54`
- **Docs & Evidence Commit**: subsequent `[skip ci]` commit containing this report, `docs/release_metrics_361421e.json`, errata (`§2`, `§3`, `§8(c)`, `§8(e)`), UTF-8 logs, `4` WebP screenshots, and `CHANGELOG.md` (`#564`) / `KNOWN_ISSUES.md` (`ISSUE-402`) rotation.

---

## 6. Rollback Command

> Zero new D1 migrations (`schema_migrations=79/79`), so rollback is 100% safe at the source-code & Cloudflare Pages deployment layer (never use `git reset --hard`):

```bash
git revert 361421e
git push origin main
# Redeploy previous verified build (or use Cloudflare Pages Rollback to dc2313ea / 6ca5d9a5)
cmd /c "set CLOUDFLARE_API_TOKEN=&& npm run deploy:all"
```
