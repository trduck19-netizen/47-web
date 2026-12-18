# PLAN-09 Full-Repository 9-Layer Audit, Cloud Super-Union Remediation & Live Verification Report (2026-12-17)

> **Standard 6-Item Engineering Report** (`AGENTS.md` Rule 2 & Rule 14 — 100% English, machine-verified ground truth from Git history, `docs/plan09_live_verify_17_12.log`, GitHub Actions Run `50185358317`, and `7/7` visually inspected WebP screenshots under `docs/visual_evidence/plan09_audit_17_12/`).

---

## 1. Root Cause & Scope

- **Objective (`PLAN-09`)**: Execute an end-to-end 9-layer codebase audit across the Universal Mall platform (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`, D1 `47webdanganh`, `0` new D1 migrations [`115/115` preserved], `0` paid Rule 15 bindings [`$0`], `Pine Game Store` untouched `ACTIVE`), remediate all verified P0/P1/P2 defects in atomic waves, reconcile cleanly with concurrent `origin/main` work (`1b3c4044` + `646f281b`) via a zero-loss super-union merge (`c0a5c9e5`), ratchet TypeScript debt downward, deploy through GitHub Actions CI (`ci-deploy-pages.yml`), and confirm live HTTP, security, SEO, performance, and Headless Chromium CDP visual integrity.
- **Root Causes Uncovered & Remediated Across 9 Audit Layers**:
  1. **Edge Security, Auth & Sync Exposure (Wave A `42436a1d` + Merge `c0a5c9e5`)**:
     - `functions/api/sync.ts`: Unauthenticated `GET /api/sync?key=wcg_crawler_api_config_v1`, `?key=wcg_admin_sepay_v4`, and `?key=pine_admin_sepay_v4` or bulk reads risked exposing crawler/SePay admin settings; locked sensitive keys behind verified admin auth (`401`) and sanitized public payloads.
     - Auth/Admin/Cron & Webhook hardening (`auth/login.ts`, `auth/reset-password.ts`, `auth_service.ts`, `google_auth_service.ts`, `admin/temporary-token.ts`, `cron/billing-sweep.ts`, `billing_service.ts`, `order_refund_service.ts`, `seller_remote_mcp_service.ts`, `webhooks/{sepay,momo,crypto,alipay,qr,deal-hunter}/*`): Removed fail-open `.catch(() => null)` D1 error swallows, closed pre-auth gateway enablement oracles, hardened Thai Slip full-digit receiver verification, enforced atomic `db.batch()` settlement/refund/voucher/R2 revocation invariants, preserved explicit `warranty_hours = 0`, and blocked phantom `+1` `stock_quantity` restock on expired `REMOTE_MCP` / non-`MANUAL_SERVICE` orders (`d1_core_commerce_service.ts`).
  2. **UI/UX, Top-Layer Accessibility, Visual Critique Fixes & Locales (Wave B `0b5cb583` + Merge `c0a5c9e5`)**:
     - Replaced legacy `/logo.png` fallbacks with `/logo.webp` (`onerror = null` before fallback) across `src/admin/**` and `EmailSubscriptionModal.tsx`, eliminating `404` requests on Admin Login.
     - Mobile Product Sales Page (`/vi/san-pham/:id`, `390x844`): Fixed sticky CTA bar stacking (`ctaBottom = 785 === navTop = 785`, `overlapPx = 0`) and added `hideMobileFab={mallSubView === 'product-detail'}` on `QuickChatWidget` (`AppSecondaryModals.tsx`) so the collapsed mobile FAB never occludes the primary Buy button while keeping the expanded chat drawer functional via the CTA bar's Chat button.
     - Mobile `/login` (`CinematicAuthShell.tsx` + `cinematicAuth.css`): Added `visibility: hidden` + `inert` when `#cinematic-auth-mobile-drawer` is closed, plus capture-phase `Escape` + enclosing `<dialog>` `cancel` guard (`200ms` window) so pressing `Escape` closes only the mobile drawer while keeping `<AuthModal>` open and restoring focus to `.cinematic-auth-hamburger`.
     - Migrated remaining Seller Center modals onto Top Layer `<AccessibleModalShell>`, preserved `productDialog` variable anchor for page-mode focus restoration (`ProductDetailModal.tsx`), added `productReviews.starsLabel` & `common.refresh` across all 6 root locales (`en`, `vi`, `zh`, `th`, `lo`, `ru`), and fixed `platformWalletEnabled` VND/Core display parity.
  3. **Performance, SEO, OpenAPI & CI/Dependency Hygiene (Wave B `0b5cb583` + Merge `c0a5c9e5`)**:
     - Added D1 `<= 100`-param chunking and `ETag` / `Cache-Control: public, max-age=15, stale-while-revalidate=60` + `304 Not Modified` on `GET /api/products/:id` and `GET /api/stores/:slug/products`.
     - Added `/openapi/*` `Access-Control-Allow-Origin: *` and `Cache-Control: public, max-age=300` in `public/_headers`.
     - Aligned canonical `/product/:id` and `/vi/san-pham/:id` SSR/sitemap URLs (`0` legacy `/store?pkg=`, `0` retired `/game/` or `/news/` URLs, reciprocal 6-lang + `x-default` `hreflang`, zero duplicate brand in `<title>`).
     - Cleaned production `package.json` `dependencies` (`0` `@capacitor/*` / `@types/*`, `npm audit --omit=dev = 0 vulnerabilities`), added `.github/workflows/ci-docs-guardrails.yml`, hardened `ci-deploy-pages.yml` (`timeout-minutes: 25`, `check:log-hygiene`, `verify-pages-release.mjs` before HTML header check), and expanded `run-release-verification.mjs`.
  4. **3-Round Adversarial Critiques**:
     - Wave A critique caught 6 defects (remediated cleanly before commit `42436a1d`).
     - Wave B critique caught 9 defects across Rounds 1–2 (including 2 real Headless Chromium live visual/keyboard bugs: QuickChat FAB occluding mobile Buy Now CTA and native `<dialog>` CloseWatcher closing `<AuthModal>` on mobile drawer `Escape`), all verified `0 BLOCKER / 0 MAJOR / 0 MINOR` in Round 3.
     - Post-merge independent critique (`critic-merge`) verified `0` conflict markers across all 53 resolved conflicts and caught the uncommitted `MERGE_HEAD` ancestry condition (resolved upon commit `c0a5c9e5`).

---

## 2. Modified Files (`160` Files Across `1ec8a2cc..7d041f36`)

- **Cloud Wave A (`42436a1d`, `52` files) + Cloud Wave B (`0b5cb583`, `48` files) + Super-Union Merge (`c0a5c9e5`) + TS Ratchet (`63b5a732`) + Docs Merge (`7d041f36`)**:
  - **Backend (`functions/`, `72` files)**: `_worker.ts` (`3,187 <= 3,200` lines), `api/sync.ts`, `api/auth/{login,me,reset-password}.ts`, `api/admin/{temporary-token,homepage-sections,seller-qr-gateways/index}.ts`, `api/cron/billing-sweep.ts`, `api/{homepage-sections,my-seller-orders}.ts`, `api/orders/status.ts`, `api/products/{index,[id]}.ts`, `api/stores/[slug]/{index,products}.ts`, `api/seller/{products/index,products/[id],orders/[id],disputes/index,sepay/transactions,telegram-bot/index}.ts`, `api/seller-orders/[id]/dispute.ts`, `api/seller-orders/multi/[id]/{pay-core,verify-sepay,x402-verify}.ts`, `api/webhooks/{affiliate-postback,sepay,sepay/seller/[sellerId],momo/seller/[sellerId],crypto/seller/[sellerId],alipay/seller/[sellerId],qr/[slug]/seller/[sellerId],deal-hunter/[provider]}.ts`, `routes/{agent_protocol_routes,mcp_buyer_routes,mcp_seller_routes,seo_entity_resolvers,sitemap_routes}.ts`, `services/{agent_hitl,ai_knowledge,ai_tools,auth,billing,cache,contract_sla,d1_core_commerce,d1,digital_bundle,escrow,gemini_ai,google_auth,mcp_rpc,order_refund,r2_digital_delivery,seller_alipay,seller_crypto,seller_discord_bot,seller_event_webhook,seller_gateway_shared,seller_momo,seller_remote_mcp,seller_sepay,seller_telegram_bot,seller_universal_qr,ssrf,store_api,supplier_connector,telegram_bot_checkout_wizard,telegram_bot_i18n,voucher_helper}_service.ts`, and `data/compact_canonical_state.json`.
  - **Frontend & Public (`src/`, `55` files; `public/`, `2` files)**: `src/App.tsx` (`1,338 <= 1,350` lines), `src/admin/{AdminApp.tsx,components/AdminLoginGuard.tsx,components/AdminTopbar.tsx,components/VirtualLayerAnalytics.tsx,components/ui/PackageManagerSection.tsx,modules/ContentCMSModule.tsx,modules/EmailNotificationModule.tsx,modules/EventSchedulerModule.tsx,modules/FirstPurchaseModule.tsx,modules/HomepageSectionsModule.tsx,modules/MissionsModule.tsx,services/adminDataService.ts}`, `src/components/{MyReceivedCodesModal.tsx,ProductDetailModal.tsx,ProductReviewsSection.tsx,UserAiKeysManager.tsx,app/AppSecondaryModals.tsx,auth/CinematicAuthShell.tsx,auth/cinematicAuth.css,chat/ChatThreadPane.tsx,chat/ConversationContextPanel.tsx,chat/QuickChatWidget.tsx,digital/OfferComparePanel.tsx,mall/UniversalMallView.tsx,notification/EmailSubscriptionModal.tsx,product/ProductSellerTrustCard.tsx,seller/SellerCenterView.tsx,seller/SellerDailyBillingManager.tsx,seller/SellerEventWebhookCard.tsx,seller/SellerProductEditorModal.tsx,seller/SellerRemoteMcpCard.tsx,seller/SellerVouchersManager.tsx,seo/LanguageSeoHead.tsx,shared/UserAiApprovalsCard.tsx,wishlist/WishlistDrawerModal.tsx}`, `src/data/{commercePoliciesData,legalTypes,supportCenterData,termsOfServiceData}.ts`, `src/hooks/useAppRouteAndProductActions.ts`, `src/utils/{appRoutingHelpers,safeImageUrl}.ts`, `src/locales/{en,vi,zh,th,lo,ru}.json`, `src/locales/packs/seller-{en,vi,zh,th,lo,ru}.json`, `public/_headers`, `public/sitemap.xml`.
  - **Tests, Guardrails, CI & Dependencies (`scripts/`, `19` files; `.github/`, `2` files; root `4` files)**: Unified `scripts/tests/test_plan09_full_audit_remediation.ts` (Suite `#132`, `18/18` checks covering both Cloud `T1..T10` and `origin/main` `T1..T8` against `schema/d1_prod_schema.sql`), `scripts/tsc-baseline.json` (`524 -> 519 -> 502`), `scripts/{check-docs-logs-utf8,check-legal-neutrality,check-no-vietnamese,check-release-report-integrity,run-release-verification}.mjs`, `scripts/check-rule10-secrets.cjs`, `.github/workflows/{ci-deploy-pages,ci-docs-guardrails}.yml`, `package.json`, `package-lock.json`, `CHANGELOG.md`, `KNOWN_ISSUES.md`, `docs/SHARED_PLANS.md`, `docs/audit_9layer_findings_plan09.md`, `docs/plan09_live_verify_17_12.log`, `docs/visual_evidence/plan09_audit_17_12/*.webp`, and this report.

---

## 3. Tests & Verification Executed

1. **Static, Security, Dependency, Locale & TypeScript Gates**:
   - `npm audit --omit=dev`
   - `npm ci --dry-run --no-fund --no-audit`
   - `npm run check:guardrails` (`scripts/pre-commit-guard.mjs`)
   - `npm run check:hooks` (`scripts/check-react-hooks-order.mjs`)
   - `npm run check:i18n` (`scripts/check-hardcoded-i18n.cjs`)
   - `npm run check:locale-parity` (`scripts/check-locale-parity.mjs`)
   - `npm run check:no-vietnamese` (`scripts/check-no-vietnamese.mjs`)
   - `npm run check:legal-neutrality` (`scripts/check-legal-neutrality.mjs`)
   - `npm run check:rule10` (`scripts/check-rule10-secrets.cjs`)
   - `node scripts/check-docs-logs-utf8.mjs --check-hygiene docs/plan09_live_verify_17_12.log`
   - `npm run check:report-integrity` (`scripts/check-release-report-integrity.mjs`)
   - `npm run tsc:ratchet` & `npm run tsc:ratchet -- --verify-only`
2. **Production Build & Lean Budget Verification**:
   - `npm run build && npm run check:lean`
3. **Full Regression Suite (`132` Suites)**:
   - `npm run test:plan09-audit` (unified Suite `#132`, `18` checks on real `schema/d1_prod_schema.sql`)
   - `node scripts/run-smart-tests.mjs --all --quiet --no-fail-fast` + post-merge `npm run test:post-55979bb-closure` (Suite `#62`)
4. **GitHub Actions CI Auto-Deploy (`ci-deploy-pages.yml`)**:
   - Triggered automatically via `git push origin main` on SHA `7d041f364c6d798b27d274f84898bdb617ed09fa` (Run `50185358317`)
5. **Post-Deploy Live HTTP, Security, SEO & Performance Checks (Read-Only, `0` Prod Mutations)**:
   - `npm run verify:pages-release -- 7d041f36`
   - `npm run verify:policy-links`
   - Live read-only endpoint suite recorded in [`docs/plan09_live_verify_17_12.log`](plan09_live_verify_17_12.log) (`/api/health`, `/api/sync` + sensitive keys + unauth POST, `/openapi/{buyer,seller}.json`, `/sitemap.xml`, `/api/products/<live_id>` ETag & `304`, SSR `/product/<live_id>` & `/vi/san-pham/<live_id>`, `/api/news?status=DRAFT`, `/en/terms` & `/vi/dieu-khoan`)
6. **Visual Browser QA (Real Headless Chromium CDP `158.0.8127.36` — `GEMINI.md` Section 1 Documented Fallback)**:
   - Pre-commit local `vite preview` CDP verification on merged `dist/` (Desktop `1366x768` & Mobile `390x844` Light/Dark, mocked Seller/Product flows including CTA Chat drawer open & `/login` drawer Escape).
   - Post-deploy LIVE CDP verification against `https://universal-mall-shop.pages.dev` and `https://admin-universal-mall.pages.dev` across 9 live route/viewport flows + F5 reload persistence + `7/7` compressed WebP screenshots visually inspected via `view_file`. *(Note: `chrome-devtools` MCP server is unavailable in the Cloud VM sandbox; real Headless Chromium CDP was used transparently per `GEMINI.md` section 1.)*

---

## 4. Observed Results & Honest Cloud vs PC Scope Boundary

### 4.1. Automated Gates, Build & Test Battery (100% PASS)
| Gate / Metric | Exact Measured Value | Result |
| :--- | :--- | :---: |
| Conflict markers (`^(<{7}\|={7}\|>{7})`) | `0` across repository (`git diff --check` clean) | PASS |
| Line ceilings | `src/App.tsx = 1,338 <= 1,350` \| `functions/_worker.ts = 3,187 <= 3,200` | PASS |
| `tsc:ratchet --verify-only` (`7d041f36`) | **`502 <= 502`** (ratcheted `524 -> 519 -> 502`, `filesWithDebtCount = 97`, `perFileDiffZeroPassed = true`) | PASS |
| `npm audit --omit=dev` | **`0 vulnerabilities`** (`npm ci --dry-run` exit `0`) | PASS |
| `check:no-vietnamese` | `scannedFiles = 2,096`, `violatingFiles = 0`, `violatingLines = 0`, `allowlistedViLocalePacks = 8` | PASS |
| `check:legal-neutrality` | `scannedFiles = 72`, `violatingFiles = 0`, `totalViolations = 0` | PASS |
| `check:i18n` & `check:locale-parity` | `vi/en = 5,765/5,765`, `IN_SCOPE 175/175`, sitewide `203` `0/0`; `0` parity drift across 6 root + 6 packs + 6 TG bot dicts | PASS |
| `check:hooks` & `check:rule10` | `HOOK_AFTER_RETURN_COUNT = 0` \| `TOTAL_VIOLATIONS = 0` | PASS |
| `check:log-hygiene` (`plan09_live_verify_17_12.log`) | `UTF8_LOG_GUARD_EXIT = 0` (`checked = 361`, `hygieneChecked = 16`, `failed = 0`) | PASS |
| `check:lean` (`9 PASS, 1 WARN, 0 FAIL`) | `dist/_worker.js = 6.18 MiB` (`6,475,481 B`), `AdminApp = 224.24 KiB` (`< 600 KiB`), `th = 553.07 KiB`, `lo = 531.86 KiB`, `dist = 21.35 MB` (`250` files) | PASS |
| Unified Suite `#132` (`test:plan09-audit`) | **`18/18 PASS`** (`HEAD` T1..T10 `10/10` + `origin/main` T1..T8 `8/8`) | PASS |
| Full Regression Battery | **`132/132` suites PASS (`failed = 0`)** (verified locally pre/post-merge + in CI Run `50185358317`) | PASS |

### 4.2. CI Auto-Deploy & Live HTTP Ground-Truth Results (`docs/plan09_live_verify_17_12.log`)
- **GitHub Actions Run [`50185358317`](https://github.com/trduck19-netizen/47-web/actions/runs/50185358317)** (`headSha: 7d041f364c6d798b27d274f84898bdb617ed09fa`): **`conclusion: success`**
  - `Test & Clean Build` (`154768578346`): `success` in `4m1s`
  - `Deploy Cloudflare Pages & Verify X-Build-Id` (`154770855148`): `success` in `1m20s`
  - D1 `47webdanganh`: `schema_migrations = 115`, `D1_MIGRATE_VERIFY_EXIT = 0`
  - Shop Preview: `https://37abfdb9.universal-mall-shop.pages.dev` | Admin Preview: `https://640bc4a2.admin-universal-mall.pages.dev`
- **`npm run verify:pages-release -- 7d041f36`**: **`PRODUCTION_VERIFY_EXIT = 0`**, `X-Build-Id = 7d041f36` on both origins (`shop_d1_ms = [190,0,0,0,0]`, `admin_d1_ms = [194,0,0,0,0]`, queue worker `/health` `200`).
- **`npm run verify:policy-links`**: **`36/36` HTTP `200 OK` (`failures = 0`)**, `/sitemap.xml` `14/14` policy URLs, Anti-Fake MOIT Guard `0` unofficial tokens.
- **Read-Only Live Endpoint Verification (`docs/plan09_live_verify_17_12.log`, `LIVE_HTTP_AND_CDP_QA_STATUS = PASS`)**:
  - `GET /api/health` (Shop & Admin): `200`, `ok: true`, `d1_ok: true`, `X-Build-Id: 7d041f36`.
  - `GET /api/sync`: `200`, `0` secret leaks; `GET /api/sync?key={wcg_crawler_api_config_v1,wcg_admin_sepay_v4,pine_admin_sepay_v4}` -> all `401` (`0` secrets); unauth `POST /api/sync` -> `401`.
  - `GET /openapi/{buyer,seller}.json`: `200`, `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=300`, OpenAPI `3.1.0`.
  - `GET /sitemap.xml`: `200`, `83` total `<loc>`, `3` canonical `/product/` URLs, `0` `/store?pkg=`, `0` retired `/game/` or `/news/`; verified live product ID `sprod_1796904711186_hy6mi`.
  - `GET /api/products/sprod_1796904711186_hy6mi`: `200`, `ETag` + `Cache-Control: public, max-age=15, stale-while-revalidate=60`; `If-None-Match` -> **`304 Not Modified`** (`X-Cache-Status: NOT-MODIFIED`).
  - SSR `GET /product/sprod_1796904711186_hy6mi` & `/vi/san-pham/sprod_1796904711186_hy6mi`: `200`, canonical + all 6 languages + `x-default` `hreflang`, `0` `/logo.png` in `<head>`/assets, `titleBrandCount = 1`.
  - `GET /api/news?status=DRAFT`: `410`.
  - `GET /en/terms` & `/vi/dieu-khoan`: `200`, `0` Vietnam statute/decree mentions.

### 4.3. Real Headless Chromium CDP Live Visual QA & `7/7` WebP Inspection (`VISUAL_INSPECTION: PASS`)
- **Diagnostics Across All 9 Live Flows**: `consoleErrors = 0`, `pageErrors = 0`, `badNetworkResponses = 0`, `logoPngRequests = 0`, `brokenImgs = 0`, `overflowPx = 0`.
- **Desktop `1366x768`**: `/vi/` (`lang = vi`, F5 persisted `vi`), `/en/` (`lang = en`), `/product/sprod_1796904711186_hy6mi` (Light, canonical verified), `/vi/san-pham/sprod_1796904711186_hy6mi` (`lang = vi`, F5 persisted `vi`), `/en/terms` (`hasV30 = true`, `hasForbiddenVnStatute = false`), `https://admin-universal-mall.pages.dev/` (`/logo.webp` `naturalWidth = 128`, `0` `/logo.png` tags, single return CTA).
- **Mobile `390x844`**:
  - `/vi/san-pham/sprod_1796904711186_hy6mi` Light & Dark (`isDark = false/true`): `ctaBottom = 785 === navTop = 785` (`overlapPx = 0`), `quickChatFabVisible = false`, `overflowPx = 0`.
  - `/login`: initial drawer closed (`data-open = "false"`, `visibility = hidden`, `inert = true`) -> open (`data-open = "true"`, `visibility = visible`, `inert = false`) -> `Escape` -> `drawerStillMounted = true`, `enclosingDialogStillOpen = true`, `data-open = "false"`, `visibility = hidden`, `inert = true`, `focusedIsHamburger = true`.
- **Committed WebP Evidence (`docs/visual_evidence/plan09_audit_17_12/`, all `<= 350 KB`, visually inspected via `view_file`)**:
  - `storefront_vi_1366.webp` (`69.7 KB`, `71,358 B`)
  - `storefront_en_1366.webp` (`73.5 KB`, `75,286 B`)
  - `product_desktop_1366_light.webp` (`60.4 KB`, `61,854 B`)
  - `product_mobile_390_light.webp` (`71.8 KB`, `73,482 B`)
  - `product_mobile_390_dark.webp` (`68.9 KB`, `70,546 B`)
  - `login_mobile_390.webp` (`33.6 KB`, `34,432 B`)
  - `admin_login_1366.webp` (`37.0 KB`, `37,868 B`)

### 4.4. Honest Scope Boundary (Verified on Cloud vs Optional PC Spot-Check)
- **Verified Live & Visually on Cloud (`7d041f36`)**: Unauthenticated Storefront (`/vi/`, `/en/`, F5 reload), dedicated Product Sales Pages (`/product/:id`, `/vi/san-pham/:id` Desktop/Mobile Light/Dark + F5 reload), Legal pages (`/en/terms`, `/vi/dieu-khoan`), Mobile `/login` drawer + Escape focus guard, Admin Login (`admin-universal-mall.pages.dev/` `/logo.webp` & layout), all read-only HTTP/security/SEO/ETag/OpenAPI/sitemap endpoints, plus local mocked CDP verification of Seller Portal modals (`<AccessibleModalShell>`), `#/api-keys`, and mobile product CTA Chat drawer.
- **Not Executed on Live Production (Zero Live Mutations / No Prod Credentials in Cloud VM — Optional PC Spot-Check)**: Authenticated live Admin dashboard module navigation (`MissionsModule`, `FirstPurchaseModule`, `EmailNotificationModule`, `VirtualLayerAnalytics`) and authenticated live Seller Portal sessions with live third-party payment webhooks (SePay/MoMo/Universal QR/Crypto). All backend contracts for those flows are locked by real-DDL automated tests (`132/132` suites, Suite `#132` `18/18`).

---

## 5. Commit IDs & Live Deployment

| Stage | Commit SHA | Summary |
| :--- | :---: | :--- |
| Cloud Wave A | `42436a1d` | `fix(audit): remediate PLAN-09 Wave A P0/P1 security, D1, and logic findings (+Suite #132)` |
| Cloud Wave B | `0b5cb583` | `fix(audit): remediate PLAN-09 Wave B P1/P2 UI, SEO, perf, i18n, and CI/deps findings` |
| Super-Union Merge | `c0a5c9e5` | `merge(audit): unify Cloud PLAN-09 deep security, visual UI, and CI remediation with origin/main` |
| TS Auto-Ratchet | `63b5a732` | `chore(tsc): ratchet baseline 519 -> 502 after PLAN-09 super-union merge` |
| Live Deployed `HEAD` | `7d041f36` | `merge(docs): incorporate PLAN-09 live evidence from origin/main (646f281b)` (CI Run `50185358317`) |

- **Live Storefront**: `https://universal-mall-shop.pages.dev/` (`X-Build-Id: 7d041f36`)
- **Live Admin Console**: `https://admin-universal-mall.pages.dev/admin` (`X-Build-Id: 7d041f36`)

---

## 6. Safe Non-Destructive Rollback Command

To revert the super-union merge cleanly without rewriting shared Git history (never use `git reset --hard` or `git push --force`):

```bash
git revert -m 1 c0a5c9e5
git push origin main
```

For immediate edge-level mitigation prior to CI rebuild, roll back both Cloudflare Pages projects (`universal-mall-shop` and `admin-universal-mall`) to their prior verified deployment (`1b3c4044`) in the Cloudflare Pages dashboard or via Wrangler Pages deployment rollback.
