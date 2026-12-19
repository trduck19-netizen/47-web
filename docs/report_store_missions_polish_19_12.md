# Report: Remove Duplicate StoreView Hero Banner & Refocus Missions on Shop Extensions (2026-12-19)

## 1. Root Cause & Objective
- `/vi/store` and `/store` rendered two stacked Multi-Industry Store headers: `SubAppHeroHeader` (`store-catalog-hero`) in `UniversalMallView.tsx` and the orange banner in `StoreView.tsx`.
- `/vi/nhiem-vu` and `/missions` still displayed retired legacy copy referencing game missions, giftcodes, and free unlimited wallet credits instead of platform/shop promotion missions for extending shop active duration (already backed by `SellerPromoExtensionPanel` at `#/promo-extension`).

## 2. Modified Files
- `src/components/StoreView.tsx` (added optional `hideHeroBanner?: boolean`, default `false`)
- `src/components/mall/UniversalMallView.tsx` (passed `hideHeroBanner` to `<StoreView />` under `store-catalog-hero`)
- `src/components/MissionsView.tsx` (added `missions-promo-extension-cta` linking to `${getSellerPortalHref(language)}#/promo-extension`)
- `src/locales/{vi,en,zh,th,lo,ru}.json` (updated `mall.breadcrumb.missions` and `pageTitles.missions`)
- `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` (updated `sfModulesExt.ms_heroBadge`, `ms_heroTitle`, `ms_heroDesc`, `ms_statDelivered`, `ms_emptyDesc`, `ms_rewardCode`, added `ms_promoCta`)
- Evidence: `docs/deploy_all_bdfe6d25.log`, `docs/verify_pages_release_bdfe6d25.log`, `docs/visual_evidence/store_missions_polish_19_12/store_missions_cdp.log`, and 5 WebP screenshots (`47.8–103.3 KiB <= 350 KiB`)

## 3. Checks & Verification Executed
- `check:i18n`, `check:no-vietnamese`, `check:locale-parity`, `check:hooks`, `check:rule10`, `check:legal-neutrality`, `tsc:ratchet --verify-only`, `node scripts/build.cjs`, `check:f12-en`
- Targeted suites: `Suite #61` (`test_storefront_6_languages.ts`), `Suite #135` (`test_ux_polish_i18n_and_routing_wave2.ts`), `Suite #140` (`test_hero_ai_and_trusted_products_carousel.ts`)
- Live propagation & Headless Chromium CDP fallback (`GEMINI.md §1`, `chrome-devtools` MCP unavailable in session) + independent visual screenshot audit (`research` subagent)

## 4. Observed Results
- All checks & suites passed: `Suite #61` `8/8`, `Suite #135` `6/6`, `Suite #140` `5/5`, `tsc = 0` (`248` changed TS files), `check:i18n` `179/179` & `212` (`0/0`), `check:no-vietnamese` `2,300` (`0`), `check:f12-en` `211/211` (`0`), `AdminApp-5L-MHe9r.js = 224.63 KiB`, `_worker.js = 6.39 MiB`, `dist = 22.69 MiB / 263 files`.
- Deploy & Live: `DEPLOY_ALL_EXIT=0` (`DIRTY_PRE=0`, `DIRTY_POST=0`, `152` uploaded/origin), `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=bdfe6d25`, `shop_d1_ms=[8,0,0,0,0]`, `admin_d1_ms=[11,6,0,0,0]`, `guide_verified=true`).
- Live CDP (`STORE_MISSIONS_CDP_EXIT=0`):
  - `/vi/store`: `h1Count=1`, `orangeBanner=false`, `bodyHasDuplicateHero=false`, `overflowPx=0`.
  - `/vi/nhiem-vu` & `/en/missions`: `hasLegacyGame=false`, `ctaHref="/vi/seller#/promo-extension"`, `overflowPx=0`, `consoleErrors=[]`.
  - Visual QA: **`P0 = 0`, `P1 = 0`**.

## 5. Commit ID
- `bdfe6d25` (`fix(storefront): remove duplicate StoreView orange hero and refocus Missions on shop promo extensions`)

## 6. Rollback Command
- `git revert bdfe6d25` and re-run `node scripts/deploy-all.mjs`.
