# PLAN-10 Dedicated 6-Language Guide Subdomain (`guide-universal-mall`), AI Quick-Execute Hub & Live Verification Report (2026-12-18)

> **Standard 6-Item Engineering Report** (`AGENTS.md` Rule 2 & Rule 14 — 100% English, machine-verified ground truth from Git commit `110a016c`, `p10-critic` Round-2 Final Approval (`#134`), GitHub Actions CI Run `50229891660`, `npm run verify:pages-release -- 110a016c`, `docs/plan10_live_verify_18_12.log`, and `6/6` visually inspected WebP screenshots under `docs/visual_evidence/plan10_guide_subdomain/`).

---

## 1. Root Cause & Scope

- **Objective (`PLAN-10`)**: Deliver a dedicated, `$0 Free` Cloudflare Pages 3rd site (`https://guide-universal-mall.pages.dev`) hosting a 6-language (`en, vi, zh, th, lo, ru`) 22-article Platform Handbook, a flagship AI Quick-Execute Hub (`/ai`, 34 live MCP `2025-03-26` tools, interactive JSON config generator, Sandbox toggle, 6 prompts, webhooks & error-code matrix), machine-readable AI endpoints (`/ai.md`, `/ai/buyer-mcp.md`, `/ai/seller-mcp.md`, `/ai/playbook.json`, `Accept: text/markdown` content negotiation), full SSR SEO (canonical + 7-tag `hreflang`, 144-URL sitemap, AI-friendly `robots.txt`), cross-portal links from Storefront/Seller/Support/Features, automated 3-site CI/CD deployment, and regression Suite `#133` — with **`0` new D1 migrations (`115/115` preserved)**, **`0` new npm dependencies**, **`0` paid Rule 15 bindings (`$0`)**, and `Pine Game Store` untouched `ACTIVE`.
- **Architecture & Key Defects Caught and Closed During 2-Round Critique (`#134`)**:
  1. **Zero Nested `<header>` Inside `<article>` (`GuidePortalApp.tsx:1141-1207`)**: Global `src/index.css` applies sticky styling to bare `header` elements; replaced `<header>` inside `<article>` with `<div>` (`0` nested `<header>` tags across `src/guide/`), restoring crisp vertical stacking (`h1BelowBreadcrumb=true`, `prereqBelowH1=true`).
  2. **Desktop Navbar Clearance Across All 6 Locales (`GuidePortalApp.tsx:676-829`)**: Neutralized sticky `<header>` padding (`min-h-0 p-0`), moved secondary `All Guides` and Search text labels to `2xl:`, tightened brand truncation, and added `overflow-hidden` on `<nav>`, yielding positive navbar gaps across EN (`232px`), VI (`163px`), RU (`157px`), and TH (`264px`) at `1366x768` (`navClipped=false`).
  3. **Per-Shop Buyer MCP Credential Parity (`AiQuickExecuteHub.tsx:160,208`)**: Corrected Per-Shop Scoped Buyer MCP (`/api/mcp/stores/:slug`) placeholder key to `X-User-AI-Key: wcg_ai_usr_CHANGE_ME` (`0` remaining `wcg_shop_` references in `src/guide/`).
  4. **Instant Search Input Hygiene & Single-Press `Escape` (`GuideSearchModal.tsx:343`, `AiQuickExecuteHub.tsx:307`)**: Replaced `type="search"` with `type="text" inputMode="search" autoComplete="off" spellCheck={false}` (`0` remaining `type="search"` in `src/guide/`), eliminating native browser double clear icons and guaranteeing single-press `Escape` dismissal (`closedOnFirstEsc=true`).
  5. **Edge Redirects, Content Negotiation & D1-Optional Resilience (`functions/routes/guide_routes.ts`, `GuidePortalApp.tsx`)**: Enforced `/huong-dan` -> `301 /vi/huong-dan` (`Vary: Accept`), `/admin` -> `302 https://admin-universal-mall.pages.dev/admin`, `Accept: text/markdown` `200` on guide articles + `400` on malformed `%ZZ` + `404` on unknown slugs, `isSwitchingLocale` guard, and D1-optional Worker SSR (`env.DB ? ... : DEFAULT_BRAND_IDENTITY`) paired with `AbortController` Storefront `/api/brand` fallback on `isGuideHost()`.
  6. **9-File VI Locale Allowlist (`scripts/check-no-vietnamese.mjs`, `AGENTS.md`, `scripts/check-locale-parity.mjs`)**: Registered `src/locales/packs/guide-vi.json` (`71,484 B` built chunk, `633` symmetric keys x 6) as the 9th allowlisted user-facing Vietnamese locale pack (`0` violations across `2,113` scanned files).

---

## 2. Modified Files (`48` Files in `110a016c`, `+11,870 / -41` Lines)

- **Edge Worker & AI Discovery (`functions/`, `public/`)**:
  - Created `functions/routes/guide_routes.ts` (`289` lines, `12,055 B` minified `< 12 KB`)
  - Updated `functions/_worker.ts` (`3,191 <= 3,200` lines), `functions/routes/agent_protocol_routes.ts` (cross-links `guide-universal-mall.pages.dev`, `/ai.md`, `/ai/playbook.json` in `/llms.txt` & `/.well-known/ucp`)
  - Created `public/ai-guide/{quickstart.md,buyer-mcp.md,seller-mcp.md,playbook.json}`
  - Updated `public/_headers`, `public/robots.txt`
- **Guide Frontend & Cross-Portal Links (`src/`)**:
  - Created `src/guide/{GuidePortalApp.tsx,AiQuickExecuteHub.tsx,GuideSearchModal.tsx,guideCatalog.ts,guideRouting.ts}`
  - Created 6 lazy locale packs `src/locales/packs/guide-{en,vi,zh,th,lo,ru}.json` (`633` keys each)
  - Updated `src/App.tsx` (`1,344 <= 1,350` lines), `src/context/LanguageContext.tsx`, `src/components/mall/MallFooter.tsx`, `src/components/legal/SupportCenterView.tsx`, `src/components/seller/SellerPortalTopbar.tsx`, `src/components/showcase/PlatformFeaturesView.tsx`, `src/locales/packs/{storefront,seller}-{en,vi,zh,th,lo,ru}.json`
- **CI/CD, Verification Scripts, Guardrails & Regression Tests**:
  - Created `scripts/tests/test_plan10_guide_subdomain_6lang_ai.ts` (**Suite `#133`**)
  - Updated `.github/workflows/ci-deploy-pages.yml` (auto-ensure `$0 Free` `guide-universal-mall` Pages project + 3rd-site deploy + live verification + 3-site auto-rollback), `scripts/deploy-all.mjs`, `scripts/verify-pages-release.mjs` (verifies all 3 Pages origins), `scripts/check-locale-parity.mjs`, `scripts/check-no-vietnamese.mjs`, `scripts/tests/test_full_site_6_lang_i18n_16_12.ts`, `scripts/tests/test_plan01_english_first_guard.ts`, `package.json`, `AGENTS.md`
- **Post-Deploy Docs & Evidence (Docs Commit)**:
  - `docs/plan10_live_verify_18_12.log`, `docs/visual_evidence/plan10_guide_subdomain/*.webp` (`6` files), `docs/report_plan10_guide_subdomain_6lang_ai_18_12.md`, `CHANGELOG.md` (`#634`, rotated `#614` to `docs/archive/CHANGELOG_ARCHIVE_2026.md`), `KNOWN_ISSUES.md` (`ISSUE-459`, rotated `ISSUE-439` to `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`), `docs/SHARED_PLANS.md`.

---

## 3. Tests & Verification Executed

1. **Pre-Commit Static, Security, Guardrail & TypeScript Ratchet Gates (`#134` & Pre-Commit)**:
   - `npm audit --omit=dev`
   - `npm run check:guardrails` (`scripts/pre-commit-guard.mjs`)
   - `npm run check:hooks`, `npm run check:i18n`, `npm run check:locale-parity`, `npm run check:no-vietnamese`, `npm run check:legal-neutrality`, `npm run check:rule10`, `npm run check:log-hygiene`, `npm run check:report-integrity`
   - `npm run tsc:ratchet -- --verify-only`
2. **Production Build & Lean Budget Guard (`#134`)**:
   - `npm run build && npm run check:lean`
3. **Full Regression Battery (`133` Suites, `#134` + CI Run `50229891660`)**:
   - `node scripts/run-smart-tests.mjs --all --quiet --no-fail-fast` (including new **Suite `#133`** `test_plan10_guide_subdomain_6lang_ai.ts`)
4. **GitHub Actions CI 3-Site Auto-Deploy (`ci-deploy-pages.yml`)**:
   - Triggered automatically via `git push origin main` on SHA `110a016c43e38b0a83447f2d6b8513e1c12ff0dd` (Run `50229891660`)
5. **Post-Deploy Live HTTP, AI Endpoint, Content-Negotiation & Sitemap Verification (Read-Only, `0` Mutations)**:
   - `npm run verify:pages-release -- 110a016c` (all 3 Pages sites)
   - Live HTTP probe suite recorded in [`docs/plan10_live_verify_18_12.log`](plan10_live_verify_18_12.log) (`9` Guide SSR routes, `/huong-dan` `301`, `/admin` `302`, `6` AI discovery endpoints, `Accept: text/markdown` negotiation + `%ZZ` `400` + unknown slug `404`, `robots.txt`, `144`-URL `sitemap.xml`, and Storefront `/llms.txt` & `/.well-known/ucp` cross-links)
6. **Real Headless Chromium CDP Live Visual QA (`Chrome 158.0.8127.36` — `GEMINI.md` Section 1 Documented Fallback)**:
   - Live CDP verification against `https://guide-universal-mall.pages.dev` across Desktop `1366x768` & Mobile `390x844` (Light & Dark), F5 reload persistence (`/vi/` & Dark theme on `/ai`), `Ctrl+K` -> `"MCP"` -> single-press `Escape`, Per-Shop MCP key & Sandbox toggle, real CDP mouse click on Copy Master Prompt, mobile drawer open + `Escape`, and visual inspection of all `6/6` WebP screenshots via `view_file`. *(Note: `chrome-devtools` MCP server is unavailable in the Cloud VM sandbox; real Headless Chromium CDP was used transparently per `GEMINI.md` section 1, and all `/tmp/plan10_*` profiles/scripts were cleaned up in `finally`.)*

---

## 4. Observed Results

### 4.1. Pre-Commit Build, Guardrail & Full Test Metrics (`#134` & Pre-Commit)
| Gate / Metric | Exact Measured Value | Result |
| :--- | :--- | :---: |
| Line & Minified Ceilings | `src/App.tsx = 1,344 <= 1,350` \| `functions/_worker.ts = 3,191 <= 3,200` \| `guide_routes.ts` minified = `12,055 B` (`11.77 KiB < 12 KB`) | PASS |
| `check:lean` (`9 PASS, 0 FAIL`) | `GuidePortalApp = 90,701 B` (`88.58 KiB < 650 KiB`), `guide-{zh,en,vi,ru,lo,th} = 54.62..120.63 KiB`, `AdminApp = 229,625 B` (`224.24 KiB < 600 KiB`), `dist/_worker.js = 6,488,106 B` (`6.19 MiB < 10 MiB`), `dist = 23,097,709 B` (`22.03 MiB <= 85 MiB`, `261` files) | PASS |
| `tsc:ratchet --verify-only` | `ok = true`, **`502 <= 502`**, `checkedChangedTsFiles = 17`, `perFileDiffZeroPassed = true` | PASS |
| `npm audit --omit=dev` | **`found 0 vulnerabilities`** | PASS |
| `check:no-vietnamese` | `scannedFiles = 2,113`, `violatingFiles = 0`, `violatingLines = 0`, `allowlistedViLocalePacks = 9` | PASS |
| `check:legal-neutrality` | `scannedFiles = 78`, `violatingFiles = 0`, `totalViolations = 0` | PASS |
| `check:rule10` & `check:hooks` | `TOTAL_VIOLATIONS = 0` \| `HOOK_AFTER_RETURN_COUNT = 0` | PASS |
| `check:i18n` & `check:locale-parity` | `0` violations; `0` parity drift across 6 root + 7 domain packs (incl. `guide` `633x6`) + `telegram-bot` `109x6` | PASS |
| Full Regression Battery | **`133/133` suites PASS (`failed = 0`, `elapsedMs = 367,185`, `6m 07s`)** | PASS |

### 4.2. CI Auto-Deploy & Live HTTP Ground-Truth Results (`docs/plan10_live_verify_18_12.log`)
- **GitHub Actions CI Run [`50229891660`](https://github.com/trduck19-netizen/47-web/actions/runs/50229891660)** (`headSha: 110a016c43e38b0a83447f2d6b8513e1c12ff0dd`): **`conclusion: success`**
  - `Test & Clean Build` (`154917172930`): `success` in **`3m 36s`** (`05:08:33Z -> 05:12:09Z`)
  - `Deploy Cloudflare Pages & Verify X-Build-Id` (`154918759951`): `success` in **`1m 39s`** (`05:12:17Z -> 05:13:56Z`)
  - D1 `47webdanganh`: `schema_migrations = 115`, `D1_MIGRATE_VERIFY_EXIT = 0`
  - Auto-created `$0 Free` Cloudflare Pages project `guide-universal-mall` (`HTTP 404 -> POST HTTP 200`)
  - Preview URLs:
    - Storefront: `https://b8f32ba2.universal-mall-shop.pages.dev`
    - Admin: `https://f04e5269.admin-universal-mall.pages.dev`
    - Guide: `https://746b187b.guide-universal-mall.pages.dev`
- **`npm run verify:pages-release -- 110a016c`**: **`PRODUCTION_VERIFY_EXIT = 0`**, `guide_verified = true`, `X-Build-Id = 110a016c` on all 3 origins (`shop_d1_ms_samples = [198,0,0,0,0]`, `admin_d1_ms_samples = [194,0,0,0,0]`, queue worker `/health` `200`).
- **Live HTTP Probes (`docs/plan10_live_verify_18_12.log`, `PROBES_FAILED = 0`, `LIVE_HTTP_AND_CDP_QA_STATUS = PASS`)**:
  - **9 Guide SSR HTML Routes** (`/`, `/vi/`, `/zh/`, `/th/`, `/lo/`, `/ru/`, `/ai`, `/guide/global-checkout-payments`, `/vi/huong-dan/ai-buyer-mcp-cookbook`): all `200`, `X-Build-Id = 110a016c`, exact canonical + `7` `hreflang` tags (`6` langs + `x-default`), `1` CSP header, `X-Frame-Options: DENY`, exact `<html lang>`.
  - **Redirects**: `/huong-dan` -> `301 https://guide-universal-mall.pages.dev/vi/huong-dan` (`Vary: Accept`); `/admin` -> `302 https://admin-universal-mall.pages.dev/admin`.
  - **6 AI Discovery Endpoints** (all `200`, `Access-Control-Allow-Origin: *`, `X-Build-Id = 110a016c`): `/ai.md` (`7,599 B`, `text/markdown`), `/ai/buyer-mcp.md` (`12,335 B`, `text/markdown`), `/ai/seller-mcp.md` (`15,069 B`, `text/markdown`), `/ai/playbook.json` (`25,983 B`, `application/json`), `/llms.txt` (`8,182 B`, `text/markdown`), `/.well-known/ucp` (`2,852 B`, `application/json`).
  - **Content Negotiation & Error Codes**: `Accept: text/markdown` on `/guide/global-checkout-payments` (`200`, `Vary: Accept`, canonical + portal link) & `/guide/direct-payment-gateways` (`200`, `Vary: Accept`, contains `/seller#/sepay`); `/guide/%ZZ` -> `400` (both Markdown & HTML); `/guide/unknown-slug-xyz` -> `404` (`Accept: text/markdown`) and `200` with `robots: noindex, follow` (HTML).
  - **Crawlability & Storefront Cross-Links**: `/robots.txt` `200`, `/sitemap.xml` `200` with exact **`144`** `<loc>` entries; `universal-mall-shop.pages.dev/{llms.txt,.well-known/ucp}` both `200` cross-linking `https://guide-universal-mall.pages.dev`, `/ai.md`, and `/ai/playbook.json`.

### 4.3. Real Headless Chromium CDP Live Visual QA & `6/6` WebP Inspection (`VISUAL_INSPECTION: PASS`)
- **Global Runtime Diagnostics**: `consoleErrors = 0`, `pageErrors = 0`, `badNetworkResponses = 0`, `logoPngRequests = 0`, `brokenImgs = 0`, `overflowPx = 0` across all 8 live CDP flows.
- **Verified Interactive & Responsive Flows**:
  - Desktop `1366x768`: `/` EN Light (`navGapPx = 232`, `navClipped = false`), `/vi/` VI Light (`navGapPx = 163`, F5 reload persisted `/vi/` + `lang = vi`), `/ru/guide` (`navGapPx = 157`, `navClipped = false`), `/guide/global-checkout-payments` (`hasNestedHeader = false`, `h1BelowBreadcrumb = true`, `prereqBelowH1 = true`), `Ctrl+K` -> `"MCP"` (`inputType = "text"`, `inputMode = "search"`, `resultsCount = 24`, `closedOnFirstEsc = true`), `/ai` Dark (F5 reload persisted Dark, Per-Shop MCP `perShopHasUsrKey = true` / `perShopHasShopKey = false`, Sandbox checkbox removed & restored `X-Mall-Mode`, real CDP click on Copy Master Prompt changed label `"Copy AI Prompt + Link" -> "Copied"` + `role="status"` `"Copied"`).
  - Mobile `390x844`: `/vi/huong-dan/ai-buyer-mcp-cookbook` Dark (`overflowPx = 0`, `hasNestedHeader = false`, mobile drawer opened + closed on `Escape`), `/ai` Light (`overflowPx = 0`).
- **Committed WebP Visual Evidence (`docs/visual_evidence/plan10_guide_subdomain/`, all `<= 350 KB`, all 6 visually inspected via `view_file`)**:
  - `guide_home_en_1366.webp` (`79.4 KB`, `81,306 B`)
  - `guide_home_vi_1366.webp` (`86.5 KB`, `88,528 B`)
  - `guide_article_en_1366.webp` (`77.4 KB`, `79,224 B`)
  - `guide_article_vi_390_dark.webp` (`78.1 KB`, `79,972 B`)
  - `guide_ai_hub_1366_dark.webp` (`83.7 KB`, `85,702 B`)
  - `guide_ai_hub_390_light.webp` (`80.0 KB`, `81,910 B`)

---

## 5. Commit IDs & Live Deployment

| Stage | Commit SHA | Summary |
| :--- | :---: | :--- |
| PLAN-10 Ship (`<P10_SHA>`) | `110a016c` | `feat(guide): ship PLAN-10 dedicated 6-language Guide Subdomain (22 guides), AI Quick-Execute Hub, CI 3rd-site deploy, and Suite #133` |
| CI 3-Site Auto-Deploy | Run `50229891660` | `conclusion: success` (`Test & Clean Build` `3m 36s` + `Deploy Cloudflare Pages & Verify X-Build-Id` `1m 39s`) |

- **Live Guide Subdomain**: `https://guide-universal-mall.pages.dev/` (`X-Build-Id: 110a016c`, preview `https://746b187b.guide-universal-mall.pages.dev`)
- **Live Storefront**: `https://universal-mall-shop.pages.dev/` (`X-Build-Id: 110a016c`, preview `https://b8f32ba2.universal-mall-shop.pages.dev`)
- **Live Admin Console**: `https://admin-universal-mall.pages.dev/admin` (`X-Build-Id: 110a016c`, preview `https://f04e5269.admin-universal-mall.pages.dev`)

---

## 6. Safe Non-Destructive Rollback Command

To revert PLAN-10 cleanly without rewriting shared Git history (never use `git reset --hard` or `git push --force`):

```bash
git revert 110a016c
git push origin main
```
