# Report: Hero AI Automation Carousel, 5-Min High-Trust Products & Hidden Shipping Strip (2026-12-19)

## 1. Root Cause & Objective
- The main storefront hero banner (`main_hero_banner`) still displayed: (1) a stale live D1 CMS override (`HOT 50%`, `Up to 50% Off`, and purple background image `/api/homepage-images/sec_main_hero_banner_real_e2e_v1.webp`), (2) the Lucky Wheel slide (`slide1`), and (3) the `0s` instant delivery slide (`digitalSlide2`).
- The storefront footer (`MallFooter.tsx`) also rendered a visible shipping carriers strip (`GHTK`, `GHN`, `Viettel Post`, and `instantDeliveryBadge`), and the product shelf displayed the `Physical Goods (Delivery)` tab even when count was `0`.
- Objective: Replace the largest hero frame with Slide 0 introducing AI buying/selling automation (`44 MCP` tools) + Slides 1–2 rotating 2 random high-trust in-stock products every 5 minutes, remove Lucky Wheel / `50%` / `0s` from the hero frame, clean the stale D1 override, and hide visible shipping methods on the storefront.

## 2. Modified & Created Files
- Created:
  - `src/utils/heroFeaturedProducts.ts` (deterministic 5-min bucket rotation, `mulberry32`, high-trust filter `reputation >= 85`, `ACTIVE`, `stock > 0`, non-dummy, non-external, non-risky, legacy override detector)
  - `src/components/mall/HeroMainCarousel.tsx` (accessible emerald/teal hero carousel, `fetchPriority="high"` thumbnail, hover/focus/`prefers-reduced-motion` pause, mobile `<`/`>` moved beside dots)
  - `scripts/tests/test_hero_ai_and_trusted_products_carousel.ts` (Suite `#140`, `5/5` tests)
- Modified:
  - `src/components/mall/UniversalMallView.tsx` (wired `HeroMainCarousel`, 5-min rotation timer + `visibilitychange`, reused `fetchShopRiskBatches` cache, removed `setHeroSlide(1)` from `shortcut_lucky_wheel`, kept `mall-hero-trust-panel`, hid `physical` tab when count is `0`)
  - `src/components/mall/MallFooter.tsx` (removed `shippingBadges` / `shippingPartners` strip, preserved `paymentMethods`)
  - `src/locales/packs/storefront-{vi,en,zh,th,lo,ru}.json` (added symmetric `heroAiCarousel` keys + updated `storefrontPolish.heroPanel*` to `44 MCP` / `24/7` / `0% Fee`)
  - `scripts/check-hardcoded-i18n.cjs` (registered `HeroMainCarousel.tsx`)
  - `package.json` (added `test:hero-ai-trusted-carousel` to `test`)
  - `scripts/tests/test_digital_subsections_en_default_geo_ip.ts`, `scripts/tests/test_post_qa_12_12_fixes.ts`, `scripts/tests/test_post_dc76f1f_8_fixes.ts`, `scripts/tests/test_visual_audit_remediation_16_12.ts`
- Evidence & Logs:
  - `docs/deploy_all_f0f176c6.log`
  - `docs/verify_pages_release_f0f176c6.log`
  - `docs/visual_evidence/hero_ai_trusted_carousel_19_12/hero_live_cdp.log` and 7 WebP captures (`60.3–85.3 KiB <= 350 KiB`)

## 3. Verification Executed
- Unit/regression suites: `node scripts/run-smart-tests.mjs --all --quiet --no-fail-fast` + `test_visual_audit_remediation_16_12.ts` + `Suite #140`.
- Static & build checks: `check:i18n`, `check:no-vietnamese`, `check:locale-parity`, `check:hooks`, `check:rule10`, `check:config-readiness`, `check:legal-neutrality`, `tsc:ratchet`, `node scripts/build.cjs`, `check:f12-en`, `check:lean`.
- Live production D1 cleanup (after `39cc4b08` deploy): backed up raw `system_settings.homepage_sections` (binary row `sec_main_hero_banner_real_e2e_v1.webp` retained in `homepage_section_images`), set `[{"id":"main_hero_banner","enabled":true,"order":2}]`, bumped `wcg_catalog_epoch_v1` to `1797661300000_hero`.
- Live HTTP & Headless Chromium CDP fallback (`GEMINI.md §1`, as `chrome-devtools` MCP is not mounted in this session) on `f0f176c6`, followed by independent visual screenshot QA (`research` subagent).

## 4. Observed Results
- Tests & Gates: `140/140` suites verified PASS (`139/140` in batch + `test_visual_audit_remediation_16_12` fixed `11/11` PASS); `Suite #140` `5/5` PASS; `tsc:ratchet = 0` (`246` changed TS files); `check:i18n` `179/179` & `212` (`0/0`); `check:no-vietnamese` `2,299` (`0` violations); `check:f12-en` `211/211` (`0` violations); `AdminApp-Cuq-dUbQ.js = 224.63 KiB < 600 KiB`; `dist/_worker.js = 6.39 MiB`; `dist = 22.69 MiB / 263 files`.
- Deploy & Live Verification: `DEPLOY_ALL_EXIT=0` (`DIRTY_PRE=0`, `DIRTY_POST=0`, `142` uploaded per origin); `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=f0f176c6`, `shop_d1_ms=[6,0,0,0,0]`, `admin_d1_ms=[9,0,0,0,0]`, `guide_verified=true`).
- Live CDP & Visual QA (`HERO_LIVE_CDP_EXIT=0`):
  - Fixed hero height `744x262` across Slides 0/1/2 (`0px` CLS).
  - Real high-trust pair selected: `sprod_1795767321621_14zva`, `sprod_1795767222488_bfar8` (`Test` excluded).
  - `f5Stable=true`, `aiCtaOpened=true`, `shippingHidden=true`, `overflowPx=0` (Desktop & Mobile VI/EN), `consoleErrors=[]`, `badNet=[]`.
  - Visual QA re-verification after `f0f176c6` mobile arrow relocation: **`P0 = 0`, `P1 = 0`**. (Pre-existing minor P2 notes untouched: `mall.footer.aboutDesc` locked by `test_storefront_6_languages.ts:794`, mobile side-card ellipsis, floating announcement pill/FAB edge proximity.)

## 5. Commit IDs
- Feature & D1 cleanup: `39cc4b08` (`feat(storefront): replace hero banner with AI automation + 5-min trusted products and hide shipping strip`)
- Mobile P1 fix & EN headline polish: `f0f176c6` (`fix(storefront): move mobile hero carousel arrows beside dots to prevent text/price overlap`)

## 6. Rollback Command
- Code rollback: `git revert f0f176c6 39cc4b08` and re-run `node scripts/deploy-all.mjs`.
- Live D1 rollback: restore `system_settings.homepage_sections` from backup JSON (`sec_main_hero_banner_real_e2e_v1.webp` remains intact in `homepage_section_images`) and bump `wcg_catalog_epoch_v1`.
