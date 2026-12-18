# Release Report: TypeScript Debt Wave 1 (`502 -> 338`) & Guide P2 Hardening (`d17f376a`)

- **Date:** `2026-12-18`
- **Deployed Code Commit:** `d17f376a` (`d17f376a489717575883b2ae275afb30b971783d`)
- **Base Commit:** `b7148e07`
- **Cloudflare Infrastructure Cost:** `$0` (0 new D1 migrations [`115/115`], 0 new npm packages, 0 paid Rule 15 bindings; Google OAuth intentionally kept OFF; `Pine Game Store` untouched `ACTIVE`)

---

## 1. Root Cause & Scope

1. **TypeScript Debt & 2 Live Runtime Bugs (`502` baseline errors across `97` files):**
   - Ten top-debt files accounted for `161` TypeScript errors driven by missing runtime payload properties on SSOT types (`src/types/{game,mission,marketing}.ts`, `src/admin/types/adminTypes.ts`, `src/services/{dataService,offerService}.ts`), unused declarations, and two real runtime defects in `src/components/UtilitiesView.tsx` (`ReferenceError` referencing undefined `activeUser` in copy handlers, and `TypeError` invoking non-existent `dataService.getUtilities()` across 4 countdown `onExpire` callbacks).
   - `src/components/solutions/PlatformSolutionsView.tsx` was an unreferenced dead duplicate (`0` callers), whereas `src/components/showcase/PlatformSolutionsView.tsx` is actively mounted and guarded by Suite `#110`.
   - `src/components/mall/UniversalMallView.tsx` referenced non-existent `UserProfile.avatar`/`name` properties instead of `avatar_url`/`displayName`.
2. **Guide Portal P2 Security, SLA & Tool-Count Parity:**
   - Both `functions/routes/guide_routes.ts` and `src/guide/guideRouting.ts` checked `.includes('guide-universal-mall')`, which allowed spoofed hostnames such as `evil-guide-universal-mall.attacker.com` (and `guideRouting.ts` allowed `guide.admin.example.com`).
   - `functions/routes/guide_routes.ts:27` retained a stale `"Warranty, 24h Disputes & Reviews"` SSR title conflicting with `escrow_service.ts` (`48h` digital / `168h` physical protection) and all 6 `guide-*.json` packs.
   - `src/guide/GuidePortalApp.tsx:549` retained a stale hardcoded sidebar badge `/ai · 34 MCP Tools` instead of `/ai · 44 MCP Tools` (`22` Buyer + `22` Seller from `PLAN-11`).

---

## 2. Modified Files (`21` Code/Test/Baseline Files in `d17f376a`)

- **SSOT Types & Service Contracts:** `src/types/game.ts`, `src/types/mission.ts`, `src/types/marketing.ts`, `src/admin/types/adminTypes.ts`, `src/services/dataService.ts`, `src/services/offerService.ts`
- **Top 10 TS Debt Files Paid Down to `0` Errors:**
  - `src/services/marketingService.ts` (`45 -> 0`)
  - `src/components/UtilitiesView.tsx` (`25 -> 0`, fixed `activeUser` & `dataService.getUtilityProducts().map((u) => templateService.resolveUtility(u))`)
  - `src/components/GiveawaysView.tsx` (`20 -> 0`)
  - `src/components/UserProfileModal.tsx` (`15 -> 0`)
  - `src/admin/services/adminDataService.ts` (`14 -> 0`)
  - `src/components/mall/UniversalMallView.tsx` (`12 -> 0`, fixed `avatar_url` & `displayName || full_name || username`)
  - `src/components/ProductDetailModal.tsx` (`10 -> 0`, preserved `productDialog` anchor for Suite `#48`)
  - `src/components/notification/EmailSubscriptionModal.tsx` (`8 -> 0`)
  - `src/components/solutions/PlatformSolutionsView.tsx` (`7 -> 0`, deleted unreferenced duplicate)
  - `src/components/showcase/PlatformSolutionsView.tsx` (`5 -> 0`, preserved `!bg-neutral-950/90` & `onDarkSurface` for Suite `#110`)
- **Guide P2 & Regression Lock:** `functions/routes/guide_routes.ts`, `src/guide/guideRouting.ts`, `src/guide/GuidePortalApp.tsx`, `scripts/tests/test_plan10_guide_subdomain_6lang_ai.ts`, `scripts/tsc-baseline.json` (`502 -> 338`, `97 -> 87` files, `0` new `@ts-ignore`/`@ts-expect-error`/`: any`/`as any`/`as unknown as`, `0` `tsconfig*.json` changes)

---

## 3. Verification Executed & Observed Results (Committed Evidence)

| Gate / Probe | Result | Committed Evidence |
| :--- | :--- | :--- |
| **10-Gate Clean-Worktree (`run-release-verification.mjs`)** | **14/14 PASS** (`0` skipped, `DIRTY_FILES = 0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **TypeScript Auto-Ratchet (`tscPass1` / `tscPass2`)** | `tscPass1 = 0`, **`tscPass2 = 338 <= 338`** (`-164` vs `502`, `20` changed TS files, `perFileDiffZeroPassed = true`, `ratchetGatePassed = true`) | [`docs/release_metrics_d17f376a.json`](release_metrics_d17f376a.json) |
| **Full Regression Suite (`run-smart-tests.mjs --all`)** | **`134/134` suites PASS** (`674` pass markers, `0` failed; Suite `#133` `6/6 PASS`, Suite `#110` `11/11 PASS`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| **Static & Security Guards** | `check:rule10 = 0`, `check:i18n = 0/0`, `check:locale-parity = 0` (`5,765 x 6`), `check:no-vietnamese = 0`, `check:legal-neutrality = 0`, `check:hooks = 0`, `cartRiskBrowser = PASS`, `guardrails = PASS`, `utf8LogGuard = PASS (365/365)` | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| **Lean Budgets & Exact Artifact Parity** | `AdminApp-BSiPeVDx.js = 224.02 KiB < 600 KiB`, `dist/_worker.js = 6.36 MiB <= 8.20 MiB`, `th-B_42pyCp.js = 553.07 KiB < 650 KiB`, `dist = 22.36 MiB / 263 files`, **`leanMatchesDeployExact = true`** | [`docs/release_metrics_d17f376a.json`](release_metrics_d17f376a.json) |
| **Build-Once 3-Origin Deploy (`deploy-all.mjs`)** | `DEPLOY_ALL_EXIT = 0`, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`), Shop `26a84cc2`, Admin `f8c482ff`, Guide `77606548` | [`docs/deploy_all_d17f376a.log`](deploy_all_d17f376a.log) |
| **Live 3-Origin Release Parity (`verify-pages-release.mjs`)** | `PRODUCTION_VERIFY_EXIT = 0`, `X-Build-Id = d17f376a`, `shop_d1_ms = [7,0,0,0,0]`, `admin_d1_ms = [11,0,0,0,0]`, `guide_verified = true` | [`docs/verify_pages_release_d17f376a.log`](verify_pages_release_d17f376a.log) |
| **Live Security, Policy & Guide P2 Probes** | `LIVE_SECURITY_PROBES_EXIT = 0`, Policy Links PASS, Guide P2 SSR probes **`8/8 PASS`** (`Warranty, 48h/168h Protection & Disputes`, `0` stale `24h Disputes`) | [`docs/live_security_probes_d17f376a.log`](live_security_probes_d17f376a.log), [`docs/live_policy_links_d17f376a.log`](live_policy_links_d17f376a.log), [`docs/live_guide_p2_probes_d17f376a.log`](live_guide_p2_probes_d17f376a.log) |
| **Live Browser Visual QA (Headless Chromium CDP Fallback)** | **`7/7 PASS`** (`1366x768` & `390x844` on `/vi/`, `/en/`, `/vi/dang-nhap`, `guide-universal-mall.pages.dev/vi/huong-dan/warranty-disputes-reviews` incl. F5 reload; `0` console/page/network errors, `0px` overflow, `0` broken images, `hasGoogle = false`, `has44Mcp = true`, `stale34 = false`, WebP `33.0–77.4 KB <= 350 KB`; transparently documented fallback because `chrome-devtools` MCP server was not connected in this session per `GEMINI.md §1`) | [`docs/visual_evidence/ts_debt_wave1_guide_p2_18_12/cdp_visual_qa_d17f376a.log`](visual_evidence/ts_debt_wave1_guide_p2_18_12/cdp_visual_qa_d17f376a.log) |

---

## 4. Rollback Command

Because this release adds `0` D1 migrations and preserves all public API contracts, rolling back requires only a single non-destructive Git revert + Pages redeploy:

```bash
git revert d17f376a && git push origin main
```
