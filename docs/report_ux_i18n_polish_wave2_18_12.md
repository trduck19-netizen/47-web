# Full-Site UX Polish, 6-Language Support/Account i18n, Routing Remediation & Authenticated Seller/Admin Audit Report (`3ea0a062`, `2026-12-18`)

- **Date:** `2026-12-18`
- **Deployed Code Commits:** `ff95abd0` -> `55315f80` -> **`3ea0a062`** (`3ea0a06257d9e93a2069d2ca5e8dba7a41b5054c`)
- **Cloudflare Infrastructure Cost:** `$0` (`0` new D1 migrations [`115/115`], `0` new npm packages, `0` paid Rule 15 bindings; Google OAuth kept OFF; `Pine Game Store` untouched `ACTIVE`)
- **Browser Audit Scope:**
  1. **Authenticated Local Fixture CDP (`165` checks):** All `17/17` Seller Center tabs (`51` checks) and all `38/38` Admin Console modules (`114` checks) at Desktop `1366x768` (Light & Dark, sidebar expanded per Rule 9) and Mobile `390x844` (Light).
  2. **Live 3-Origin Post-Deploy CDP (`10` views):** `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, and `guide-universal-mall.pages.dev` (`chrome-devtools` MCP server was not connected in this session; Headless Chromium CDP fallback transparently documented per `GEMINI.md §1`).

---

## 1. Completed Scope (Waves A -> D)

### Wave A — 6-Language Support Center, Storefront Multilang Text & Utilities Pack Migration
- Migrated `supportCenter` (`5` categories, `18` globally neutral FAQs, `3` quick steps), `storefrontText` (`115` keys covering `/vi/tai-khoan`, wallet, loaders, and notices), `utilitiesCat` (`5` system utility category filters), and `storefrontPolish` into lazy `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` packs.
- Wired `registerStorefrontPackTexts()` and `registerSupportCenterPack()` into `src/context/LanguageContext.tsx` (with Node `fs` sync loaders in `src/i18n/storefrontMultilangText.ts` and `src/data/supportCenterData.ts`), keeping `check:no-vietnamese = 0`, `check:i18n = 0`, `check:locale-parity = 0`, `check:legal-neutrality = 0`, and RAG `(Direct Seller Gateway)` parity (`test:ai-wave2` `62/62`).
- Upgraded `SupportCenterView.tsx` to render all `6` languages natively (`vi, en, zh, th, lo, ru`) and `UtilitiesView.tsx` to localize system category pills.

### Wave B — Storefront Routing, Home Harmonization, Product Detail & Unified Sub-App Heroes
- **Direct `/cua-hang` Store Catalog Routing (`src/App.tsx`, `UniversalMallView.tsx`):** Added `/cua-hang` and `/cua-hang/` route resolution to `'store'` and added a dedicated catalog header (`store-catalog-hero`) so `/vi/cua-hang` no longer duplicates Home.
- **Zero Double Navbar on `/giai-phap-san` (`PlatformSolutionsView.tsx`, `UniversalMallView.tsx`):** Added `embedded` mode suppressing the redundant `<header>` and duplicate `<LanguageSelector />` when rendered inside Storefront chrome.
- **Storefront Home Visual Harmony & Legacy Cleanup (`UniversalMallView.tsx`):** Harmonized the main Hero and side AI card to Emerald/Teal + sleek slate + warm Amber CTA (preserving `hero-ai-connect-banner` & `/llms.txt` 1-click copy), added a Desktop right-column trust metrics panel when no custom CMS Hero photo is set, removed the legacy `Tracked Games` card on `/tai-khoan`, and excluded legacy game giftcode titles from auto-filled header search chips.
- **Product Detail Desktop & Mobile UX (`ProductDetailModal.tsx`, `src/index.css`):** Tightened Buy Box padding while preserving `lg:top-[116px]` and `z-[38]`, and hid the global mobile 5-tab nav via `document.body.dataset.hideMobileBottomNav` cleanup so `mobile-sticky-cta-bar` docks flush at `bottom-0` without stacked bottom bars.
- **Public Store Unconfigured Policy Pillars (`PublicStoreView.tsx`):** Kept unconfigured policy pillars strictly blank (never auto-filled) while dynamically collapsing column layout (`grid-cols-1/2/3`) to remove empty visual frames.
- **Unified Sub-App Hero Component (`src/components/common/SubAppHeroHeader.tsx`):** Adopted across `Store`, `DealHunterPageView`, `PeerMarketView`, and `UtilitiesView`.

### Wave C — ECHOID Auth, Guide & `/ai` Hub, and Seller Onboarding Landing
- **ECHOID Admin Login (`AdminLoginGuard.tsx`, `cinematicAuth.css`, `src/locales/*.json`):** Shortened `admin.login.backToClient` across all `6` languages (`<- Back to Store`), styled the security notice as a distinct left-accent callout (`admin-login-security-notice`), and centered the mobile 3D background orb (`object-position: 50% 42%`).
- **Guide & `/ai` Hub (`GuidePortalApp.tsx`, `AiQuickExecuteHub.tsx`):** Enabled 2-line sidebar titles (`line-clamp-2`), added a native Light Mode surface to `#ai-hero`, and replaced stale hardcoded `16`/`18` tool counts in `masterAiPrompt` with dynamic `${AI_BUYER_MCP_TOOLS.length}` / `${AI_SELLER_MCP_TOOLS.length}` (`22` / `22`).
- **Seller Landing (`SellerOnboardingLanding.tsx`, `src/locales/packs/seller-*.json`, `src/locales/*.json`):** Balanced the 3 merchant benefit cards (removing `"WebP"` developer jargon) and added a 6-language 3-step onboarding strip (`seller-landing-3steps`) to balance Desktop `1366x768`.

### Wave D — Authenticated Seller (`17` Tabs) & Admin (`38` Modules) Visual CDP Audit
- Local read-only fixture CDP audited **`165/165` authenticated views** (`51` Seller checks across `17/17` tabs + `114` Admin checks across `38/38` modules at `1366x768` Light/Dark and `390x844` Light): **`0` login walls, `0` horizontal overflows (`overflowPx = 0`), `0` raw i18n keys, `0` console/page errors** (the only 3 broken image hits were mock static-server responses for the dynamic Edge Worker SVG `/stores/:slug/trust-badge.svg`).

---

## 2. Verification Proof (`3ea0a062`)

- **Suite `#135` (`scripts/tests/test_ux_polish_i18n_and_routing_wave2.ts`):** **`6/6 PASS`**.
- **10-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json)):** **`14/14 PASS`** (`0` skipped, `DIRTY_FILES = 0`), **`135/135` suites PASS** (`674` pass markers, `0` failed), `tscPass1 = 0`, `tscPass2 = 338 <= 338` (`perFileDiffZeroPassed = true`), `AdminApp-CphxAXsp.js = 224.12 KiB < 600 KiB`, `dist/_worker.js = 6.36 MiB <= 8.20 MiB`, `th-BsK95qIE.js = 552.67 KiB < 650 KiB`, `dist = 22.48 MiB / 262 files`, **`leanMatchesDeployExact = true`**.
- **Build-Once 3-Origin Deploy & Live Parity ([`docs/deploy_all_3ea0a062.log`](deploy_all_3ea0a062.log), [`docs/verify_pages_release_3ea0a062.log`](verify_pages_release_3ea0a062.log), [`docs/release_metrics_3ea0a062.json`](release_metrics_3ea0a062.json)):** `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`), `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = 3ea0a062`, `shop_d1_ms = [7,0,0,0,0]`, `admin_d1_ms = [12,0,0,0,0]`, `guide_verified = true`.
- **Live Post-Deploy CDP Evidence ([`docs/visual_evidence/ux_i18n_polish_wave2_18_12/cdp_live_3ea0a062.log`](visual_evidence/ux_i18n_polish_wave2_18_12/cdp_live_3ea0a062.log)):** `10/10 PASS` across Desktop `1366x768` & Mobile `390x844` on all 3 live origins (`0px` overflow, `0` broken images, `0` page errors, compressed WebP evidence `<= 350 KB`).

## 3. Rollback Command

```bash
git revert 3ea0a062 55315f80 ff95abd0 && git push origin main
node scripts/deploy-all.mjs
```
