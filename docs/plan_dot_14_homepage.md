# DETAILED IMPLEMENTATION PLAN -- HOMEPAGE BATCH 14 FINALIZATION

> *Historical batch plan translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Project:** Universal Mall (`universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`)  
> **Baseline Commit:** `e3aabc1` (Batch 13)

---

## I. RESPONSIBILITY SPLIT & PRE-VERIFIED STATUS

1. **Admin E2E Items (`N1.1 - N1.4`):**
   - **`N1.1, N1.2, N1.3` ALREADY COMPLETED by Muse (afternoon 23/11):** `N1.1` saved description (`updated_at = 2026-11-23T10:41:05.016Z`); `N1.2` uploaded real banner (`sec_main_hero_banner_1795431494580_1eex0n84.webp`, original `sec_main_hero_banner_real_e2e_v1.webp` preserved); `N1.3` visually verified UI (revealed AI warning banner was hidden behind tab -> fixed in Group 4). Mark **FIXED** without redoing.
   - **`N1.4` Regression:** Re-verify end-to-end display after Groups 1-4 without migration seeding.
2. **Live D1 Concurrency Test (Group 1 items 1-2):**
   - Verified live by Muse at `17:47:46.767`: 9 sequential HTTP 200 uploads + 2 simultaneous requests yielded 1x HTTP 200 & 1x HTTP 400 (capped at 10 images, test records cleaned). Scoped note: losing request stopped at Pre-check; post-insert rollback path was not forced.
3. **Blocked (User-Managed Secrets):** `GEMINI_API_KEY` and `TINYPNG_API_KEY` on Cloudflare Pages Secrets.

---

## II. 4 TECHNICAL WORK GROUPS

### GROUP 1: SSRF Mock CNAME Labeling & Millisecond Formatting
1. **`scripts/test_ssrf_doh_regression.ts`:** Rename Case 09 to explicitly note synthetic DoH Mock CNAME JSON (`cname-pure.internal`) exercising `!hasValidIp` & `cnamesToFollow` recursion at lines 356-362; re-run to refresh `docs/test_ssrf_doh_regression.txt` (49/49 PASS).
2. **`CHANGELOG.md`:** Normalize `1.127ms` -> `1127ms` (§439) and `1.064ms-1.276ms` -> `1064-1276ms` (§440).

### GROUP 2: Exact Metrics & Audit Artifacts
1. **Ternary Count Correction (`src/admin/modules/HomepageSectionsModule.tsx`):** `isEn ?` appears **12 times** (lines 204, 218, 1345, 1349, 1352, 1353, 1355, 1619, 1627, 2301, 2747, 2876); `isSecEn ?` appears **8 times** across 5 lines (1889 [2], 1890 [2], 1891 [1], 1968 [2], 1969 [1]) -> **20 total `_en/_vi` model selectors**, 0 hardcoded UI strings. Update `CHANGELOG.md` (§440) and `KNOWN_ISSUES.md` (`ISSUE-315`) from 12 -> 20.
2. **Locale Diff Stats (`docs/regression_batch6_audit.md`):** Append exact `git diff --stat f99757a -- src/locales/` and `git diff --stat e27f7cb -- src/locales/`.
3. **Fresh TypeCheck Logs:** Run `npx tsc -p tsconfig.homepage.json --noEmit` -> save Batch 14 timestamped logs `docs/tsc_check_success.txt` & `docs/tsc_check_success.log`.
4. **Top 3 Sitewide i18n Violations (`docs/check_hardcoded_i18n_all.log`):** Verify `CrawlerModule.tsx` (255), `NewsModule.tsx` (188), `MarketingModule.tsx` (171) = 614 total.

### GROUP 3: StoreView Counting & English Singular/Plural
1. Add `store_singular` (`"Multi-Industry Store (1 Product)"`) and `store_plural` (`"Multi-Industry Store ({count} Products)"`) to `src/locales/en.json` and wire into `src/components/shopee/ShopeeTestView.tsx`.
2. Distinguish product count in Breadcrumb (`1 Product`) from package count in filter tabs (`All (5 Packages)`).
3. Record D1 product bilingual content (`title_en`/`description_en` vs test data) in Backlog.

### GROUP 4: AI API Key Warning Visibility in Banner Edit Modal
- **Root Cause (`src/admin/modules/HomepageSectionsModule.tsx`):** The warning banner JSX (`L2635`) sat inside `{imageTab === 'ai_image' && (...)}`, while `handleEditSection` (`L673`) reset `setImageTab('upload')` on modal open, hiding the warning until switching tabs.
- **Fix:** Move `{(aiImageUnconfigured || aiConfigured !== true) && (...)}` above the `Upload / Mirror / AI` tab bar inside the Image Source header so it renders immediately in both VI and EN on modal open; archive screenshot under `docs/`.

---

## III. 6-STEP VERIFICATION & EXPECTED RESULTS
1. `npx tsc -p tsconfig.homepage.json --noEmit` (Exit 0).
2. Rule 10 Zero Secrets scan (0 matches).
3. `npx tsx scripts/test_ssrf_doh_regression.ts` (49/49 PASS) & `node scripts/count_homepage_i18n.cjs` (179 call sites / 20 ternaries).
4. `N1.4` E2E visual regression pass across Admin & Storefront.
5. Clean commit + `npm run build` (`commit_dirty: false`).
6. Dual-site Wrangler Pages deploy + `git push origin main` + HTTP 200 live probes.
