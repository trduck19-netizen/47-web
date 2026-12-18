# Release Report — F12 English-Clean Level 1 (Zero VI DevTools Leaks on Default Routes, 6 Languages Intact)

- **Date:** 2026-12-18
- **Deployed Commits:** `853dde1f` -> `a83b4904` (HEAD on `main`, `DIRTY_FILES = 0`)
- **D1 Migrations:** `0` new (`115/115` remote verified) | **New npm Packages:** `0` | **Cloudflare Billing Impact:** `$0 Free` (Rule 15 compliant)
- **Canonical Metrics Evidence:** [`docs/release_metrics_a83b4904.json`](release_metrics_a83b4904.json) | [`docs/release_verification_summary.json`](release_verification_summary.json)

---

## 1. Root Cause
Even after `PLAN-01` enforced English-First source code (`check:no-vietnamese = 0`), opening Chrome DevTools (F12) on default English / international routes (`/`, `/en/`, `/admin`, `guide/`) still exposed Vietnamese across four runtime layers:
1. **Compiled CSS/JS Escape Leaks:** Unicode and HTML numeric escapes (`\000110`, `\u1eeba`, `&#7896;`) bypassed source checks and were decoded by Vite into literal Vietnamese inside `dist/assets/*.{js,css}`.
2. **SSR & Manifest Leakage:** `buildDynamicManifestJson()` emitted `brand.taglineVi` in `/manifest.json`, and `serializeBrandForInlineScript()` injected `taglineVi` into inline `<script>window.__WCG_BRAND__=...` on all origins.
3. **Public API Payloads:** `/api/brand`, `/api/homepage-sections`, `/api/legal/terms-config`, and `/api/sync-lite` unconditionally returned `*_vi`/`*Vi` keys plus legacy Vietnamese platform JSON stored in D1 (`wcg_admin_content_v4`, `eventSpotlight`, `virtualAccounts`, `growthConfig`, `storeCategories`, `internal_name`).
4. **Rendered `<a href>` & SEO Slugs:** Footer, Support Center, Auth Shell, Seller links, `public/robots.txt`, and `/llms.txt` emitted Vietnamese URL slugs (`/dieu-khoan`, `/bao-mat`, `/ho-tro`, `/san-gia`, `/gian-hang/`, `/vi/tinh-nang-san`, `/vi/huong-dan`) even on default English pages.

## 2. Modified & Added Files
- **Wave 1 (Compiled Bundle Hygiene & Guard):** `src/index.css`, `src/utils/textUtils.ts`, `src/components/FloatingAnnouncement.tsx`, `src/components/GuideLinksBanner.tsx`, `src/admin/modules/FirstPurchaseModule.tsx`, `scripts/check-f12-english-clean.mjs` (new), `package.json` (`check:f12-en`, `test:f12-english-clean`).
- **Wave 2 (Language-Scoped SSR, Manifest & 4 Public APIs):** `functions/services/f12_locale_filter_service.ts` (new), `functions/services/brand_service.ts`, `functions/_worker.ts` (`3,194 <= 3,200` lines), `functions/routes/guide_routes.ts`, `functions/api/brand.ts`, `functions/api/homepage-sections.ts`, `functions/api/sync-lite.ts`, `functions/api/legal/terms-config.ts`, `src/context/BrandContext.tsx`, `src/guide/GuidePortalApp.tsx`, `src/services/homepageSectionsService.ts`, `src/services/dataService.ts`, `src/components/legal/SupportCenterView.tsx`, `src/components/legal/LegalDocumentShell.tsx`.
- **Wave 3 (English Canonical URLs & SEO, Preserving All VI HTTP 200 Aliases):** `public/robots.txt`, `functions/routes/agent_protocol_routes.ts`, `functions/routes/seo_entity_resolvers.ts`, `src/utils/appRoutingHelpers.ts`, `src/App.tsx` (`1,344 <= 1,350` lines), `src/components/mall/MallFooter.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/auth/CinematicAuthShell.tsx`, `src/components/AuthModal.tsx`, `src/components/seller/SellerCenterView.tsx`, `src/admin/modules/AdminDealHunterModule.tsx`, `src/admin/modules/PlatformLeadsModule.tsx`.
- **Wave 4 (Regression Suite `#136` & Test Alignment):** `scripts/tests/test_f12_english_clean_level1.ts` (new, `5/5 PASS`) and aligned 7 suites (`test_brand_identity_sync.ts`, `test_footer_and_policy_pages.ts`, `test_moit_compliance_and_policies.ts`, `test_plan10_guide_subdomain_6lang_ai.ts`, `test_store_policies_mystore_ai_guide.ts`, `test_terms_of_service_page.ts`, `test_worker_app_modularization_and_readme.ts`).

## 3. Tests & Verification Gates Executed
- **10-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree` on `a83b4904`):** `14/14` gates PASS (`0` failed, `0` skipped, `dirtyFiles = 0`).
- **Full Regression Suite:** **`136/136` suites PASS** (`674` pass markers, `0` failed), including new **Suite `#136`** (`test_f12_english_clean_level1.ts`, `5/5 PASS`).
- **Static & Budget Guards:**
  - `npm run check:f12-en`: PASS (`scannedDistFiles = 210`, `violations = 0`).
  - `tscPass1`: `0` errors; `tscPass2`: `338 <= 1601` (`perFileDiffZeroPassed = true`, `0` new TS errors).
  - `check:rule10 = 0`, `check:i18n = 0/0`, `check:locale-parity = 0` (`5,765` leaf keys x `6` languages), `check:no-vietnamese = 0`, `check:legal-neutrality = 0`, `check:hooks = 0`.
  - `check:lean`: PASS (`AdminApp-fM8vczNM.js = 224.12 KiB < 600 KiB`, `dist/_worker.js = 6.37 MiB <= 8.20 MiB`, `th-BsK95qIE.js = 552.67 KiB < 650 KiB`, `dist = 22.48 MiB / 262 files`, `leanMatchesDeployExact = true`).
  - `utf8LogGuard`: PASS (`372/372` verified, `374/374` deploy docs).

## 4. Observed Live Production Results
- **3-Origin Build-Once Deploy ([`docs/deploy_all_a83b4904.log`](deploy_all_a83b4904.log)):** `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIST_MANIFEST_VERIFIED = true` (`7197ef901fab5468...`), `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`).
- **Live Release Parity ([`docs/verify_pages_release_a83b4904.log`](verify_pages_release_a83b4904.log)):** `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = a83b4904` across `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, and `guide-universal-mall.pages.dev`; `shop_d1_ms = [11,0,0,0,0]`, `admin_d1_ms = [10,0,0,0,0]`, `guide_verified = true`.
- **Live F12 HTTP & Headless Chromium CDP Audit ([`docs/visual_evidence/f12_english_clean_level1_18_12/f12_live_audit_a83b4904.log`](visual_evidence/f12_english_clean_level1_18_12/f12_live_audit_a83b4904.log)):** **`20/20 PASS` (`httpFailures = 0`, `cdpFailures = 0`)**:
  - `15/15` HTTP checks PASS: `0` Vietnamese diacritics and `0` `*_vi`/`*Vi` keys across `/`, `/admin`, `guide/`, `/manifest.json`, `/robots.txt`, `/llms.txt`, `/.well-known/ucp`, `/api/brand`, `/api/homepage-sections`, `/api/legal/terms-config?doc=terms`, and `/api/sync-lite` platform JSON (`storeProducts` preserves merchant-authored D1 listings untouched), while `?lang=vi` and `/vi/` preserve full Vietnamese content.
  - `5/5` CDP viewport checks PASS (Headless Chromium fallback per `GEMINI.md §1`, `0` console errors, `0` unexpected `4xx/5xx`, `0px` overflow, `0` broken images):
    - `shop_en_desktop` (`1366x768`, incl. F5 reload): `lang=en`, `25` anchors, `viAnchors=0`, `60.8 KiB` ([`shop_en_desktop.webp`](visual_evidence/f12_english_clean_level1_18_12/shop_en_desktop.webp)).
    - `shop_en_mobile` (`390x844`): `lang=en`, `25` anchors, `viAnchors=0`, `33.0 KiB` ([`shop_en_mobile.webp`](visual_evidence/f12_english_clean_level1_18_12/shop_en_mobile.webp)).
    - `shop_vi_desktop` (`1366x768`): `lang=vi`, `100%` Vietnamese intact (`viAnchors=14`), `64.7 KiB` ([`shop_vi_desktop.webp`](visual_evidence/f12_english_clean_level1_18_12/shop_vi_desktop.webp)).
    - `admin_en_desktop` (`1366x768`): `lang=en`, `viAnchors=0`, `34.5 KiB` ([`admin_en_desktop.webp`](visual_evidence/f12_english_clean_level1_18_12/admin_en_desktop.webp)).
    - `guide_en_desktop` (`1366x768`): `lang=en`, `55` anchors, `viAnchors=0`, `65.9 KiB` ([`guide_en_desktop.webp`](visual_evidence/f12_english_clean_level1_18_12/guide_en_desktop.webp)).
  - *Scope note:* Browser verification used local Headless Chromium CDP fallback (documented per `GEMINI.md §1`) because live `chrome-devtools` MCP server was not connected in this session; `storeProducts[]` inside `/api/sync-lite` intentionally retains merchant-authored product titles/descriptions stored in live D1.

## 5. Commit IDs
- Implementation commits: `853dde1f` (Waves 1–4 core), `a83b4904` (live D1 platform JSON non-VI sanitization).
- Docs & evidence commit: recorded on `main` immediately following `a83b4904` (without `[skip ci]`).

## 6. Rollback Command
```bash
git revert --no-edit a83b4904 853dde1f && npm run build && node scripts/deploy-all.mjs
```
