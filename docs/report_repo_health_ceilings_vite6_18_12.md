# Release Report — Repository Health Remediation (Vite `6.4.6` Zero CVEs, `App.tsx` / `_worker.ts` Ceiling Relief, `PROJECT_MEMORY.md` Sync & Suite `#138`)

- **Date:** 2026-12-18
- **Deployed Release SHA:** `5e10de43` (`5e10de435d759e0f248b340f900a5d833486c93c`)
- **Base Commit:** `5f0e5e9b` (Entry `#642`, Suite `#137`)
- **Commit Chain:** `3eccd375` -> `b1109344` -> `39b5ee19` -> `5e10de43` (`19` files changed, `+1,872 / -1,187` lines)
- **Cost & Guardrails:** `$0 Free` (`0` paid Rule 15 bindings), `0` new D1 migrations (`115/115`), Google OAuth kept OFF, `Pine Game Store` untouched `ACTIVE`, `ALL_SELLER_TABS = 17`, `docs/SHARED_PLANS.md` untouched
- **Machine-Extracted Metrics SSOT:** [`docs/release_metrics_5e10de43.json`](release_metrics_5e10de43.json) (`leanMatchesDeployExact = true`)

---

## 1. Root Cause & Remediation Scope

A full-repository health audit after Release `#642` (`5f0e5e9b`) identified four concrete technical risks (plus one runtime test latency trap uncovered during full verification):

1. **Moderate Dev-Server Advisories (`npm audit = 2`):** `vite@5.4.21` pinned `esbuild@0.21.5`, triggering `GHSA-67mh-4wv8-2f99` (2 moderate advisories).
2. **Hard Line Ceilings Almost Exhausted:** `src/App.tsx` stood at `1,345 / 1,350` lines (5 lines left) and `functions/_worker.ts` stood at `3,186 / 3,200` lines (14 lines left), meaning even a small future feature would trip Suite `#82`.
3. **Drifted `PROJECT_MEMORY.md`:** Still cited `2` origins, `31` Admin modules, `54` tables, and outdated toolchain figures instead of the live `3` origins (`guide-universal-mall.pages.dev`), `38` lazy Admin modules, `115` D1 migrations, `tsc = 0`, Vite `6.4.6`, and `138` test suites.
4. **Suite `#44` (`test:post-a199188-handoff`) `180s` Timeout Cliff:** Under Wrangler `4.176.0` on Windows (`~4.7s` per subprocess launch), `K2.2` ran `44` sequential `wrangler d1 execute --local` subprocesses (`~209s > 180s`).

### Applied Solution

- **Wave 1 (`package.json`, `package-lock.json`):** Upgraded `vite` (`^5.4.10 -> ^6.4.6`, pulling `esbuild@0.25.12`) and `@vitejs/plugin-react` (`^4.3.3 -> ^4.7.0`). `npm audit` dropped from `2` to **`0` vulnerabilities** (`info:0, low:0, moderate:0, high:0, critical:0`).
- **Wave 2 (`functions/_worker.ts`, `functions/routes/admin_core_routes.ts`, `src/App.tsx`, `src/components/app/AppPrimaryCommerceModals.tsx`, `src/components/app/AppPortalShells.tsx`, `src/hooks/useAppPopStateSync.ts`, `scripts/check-hardcoded-i18n.cjs`):**
  - Extracted 12 Admin core/moderation route blocks into `functions/routes/admin_core_routes.ts` (`702` lines; keeping `8c-10` `/api/admin/members/*` pinned in `_worker.ts` for Suite `#15`), reducing `functions/_worker.ts` from `3,186` to **`2,515` lines** (`-671` lines, `685` lines headroom).
  - Extracted `AppPrimaryCommerceModals.tsx` (`194` lines), `AppPortalShells.tsx` (`124` lines), and `useAppPopStateSync.ts` (`258` lines) out of `src/App.tsx`, reducing `src/App.tsx` from `1,345` to **`1,089` lines** (`-256` lines, `261` lines headroom). Registered both new TSX files in `scripts/check-hardcoded-i18n.cjs`.
  - Updated modularization/router checks in Suites `#7`, `#56`, `#58`, `#59`, `#62`, and `#82` to inspect the extracted modules alongside `src/App.tsx` and `functions/_worker.ts`.
- **Wave 3 (`PROJECT_MEMORY.md`, `scripts/tests/test_repo_health_ceilings_vite6_18_12.ts`, `scripts/update-real-products-descriptions.mjs`, `scripts/tests/test_post_a199188_handoff_fixes.ts`):**
  - Synced `PROJECT_MEMORY.md` to exact live production ground truth and added **Suite `#138`** (`4/4 PASS`, wired into `package.json` `scripts.test`).
  - Batched multi-statement `SELECT` reads inside `scripts/update-real-products-descriptions.mjs` (plus `WRANGLER_SEND_METRICS=false` / `NO_UPDATE_NOTIFIER=1`) and inspected persisted local Miniflare D1 `.sqlite` files via `node:sqlite` (`PRAGMA wal_checkpoint(TRUNCATE)`) inside `test_post_a199188_handoff_fixes.ts`, cutting Suite `#44` from `44` Wrangler spawns (`> 180s` timeout) to `18` spawns (`96s`, `7/7 PASS`) while keeping 100% of CLI `--file` mutations on real Wrangler local D1.

---

## 2. Modified Files (`19` Files Across `5f0e5e9b..5e10de43`)

| File | Action | Purpose |
| :--- | :---: | :--- |
| `package.json`, `package-lock.json` | Modified | Upgrade `vite@6.4.6` (`esbuild@0.25.12`) & `@vitejs/plugin-react@4.7.0`, wire `test:repo-health-vite6` (`Suite #138`) |
| `functions/_worker.ts` | Modified | Delegate 12 Admin route blocks to `admin_core_routes.ts` (`3,186 -> 2,515` lines) |
| `functions/routes/admin_core_routes.ts` | Created | `handleAdminCoreRoutes` & `handleAdminSellerModerationRoutes` (`702` lines) |
| `src/App.tsx` | Modified | Delegate primary commerce modals, portal shells & popstate sync (`1,345 -> 1,089` lines) |
| `src/components/app/AppPrimaryCommerceModals.tsx` | Created | Extracted primary product/checkout/similar modals (`194` lines) |
| `src/components/app/AppPortalShells.tsx` | Created | Extracted lazy `SellerPortalShell` & `AdminPortalShell` (`124` lines) |
| `src/hooks/useAppPopStateSync.ts` | Created | Extracted `popstate`/`hashchange` synchronization hook (`258` lines) |
| `scripts/check-hardcoded-i18n.cjs` | Modified | Register `AppPrimaryCommerceModals.tsx` & `AppPortalShells.tsx` in `IN_SCOPE_UI_FILES` |
| `PROJECT_MEMORY.md` | Modified | Sync 3 SSOT origins, `38` Admin modules, `115` D1 migrations, Vite `6.4.6`, `tsc = 0`, `138` suites |
| `scripts/tests/test_repo_health_ceilings_vite6_18_12.ts` | Created | **Suite `#138`** (`4/4` repo health, Vite 6 / esbuild >= 0.25 & line-ceiling guard) |
| `scripts/update-real-products-descriptions.mjs`, `scripts/tests/test_post_a199188_handoff_fixes.ts` | Modified | Multi-statement Wrangler read batching & local persisted `.sqlite` inspection (`>180s -> 96s`) |
| `scripts/tests/test_worker_app_modularization_and_readme.ts`, `test_post_dc76f1f_8_fixes.ts`, `test_seller_portal_standalone.ts`, `test_post_1a98cec_fixes.ts`, `test_post_210a396_and_tg_wave2.ts`, `test_ai_production_wave2_rag_tools_routing.ts` | Modified | Align static modularization/router grep assertions with extracted modules |

---

## 3. Tests Executed & Observed Results (Machine-Extracted from `5e10de43`)

| Gate / Check | Observed Result | Evidence Log |
| :--- | :--- | :--- |
| `npm audit --json` | `0` vulnerabilities (`info:0, low:0, moderate:0, high:0, critical:0`) | Live command |
| 10-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree`) | **`14/14` PASS** (`0` skipped, `DIRTY_FILES = 0`, `sha = 5e10de43`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| Full Regression Suite (`run-smart-tests.mjs --all`) | **`138/138` suites PASS** (`656` checkmarks + `22` sub-checkmarks = `678` pass markers, `0` failed) | [`docs/test_suite_full.log`](test_suite_full.log) |
| TypeScript (`tscPass1` & `tscPass2` Auto-Ratchet) | **`0` errors** (`tscPass1 = 0`, `tscPass2 = 0`, `checkedChangedTsFiles = 124`, `perFileDiffZeroPassed = true`) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| Security, i18n, Parity, English-First, Legal, Hooks, F12-EN | `rule10 = 0`, `i18n = 0/0`, `locale-parity = 5,765 x 6`, `no-vietnamese = 0`, `legal-neutrality = 0`, `hooks = 0`, `check:f12-en = 210/210 (0 violations)` | [`docs/i18n_check.log`](i18n_check.log), [`docs/no_vietnamese_check.log`](no_vietnamese_check.log) |
| Lean Budgets (`check:lean` & Build-Once Dist Manifest) | `AdminApp-CqRdYBG8.js = 224.14 KiB` (`229,520 B`, margin `375.86 KiB`), `dist/_worker.js = 6.38 MiB` (`6,691,140 B`), `th-DSqh-WZH.js = 555.22 KiB < 650 KiB`, `dist = 22.65 MiB / 262 files`, **`leanMatchesDeployExact = true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_5e10de43.json`](release_metrics_5e10de43.json) |
| `cartRiskBrowser`, `reportIntegrity`, `guardrails`, `utf8LogGuard` | All **PASS** (`utf8LogGuard`: `376/376` scratch, `378/378` deploy docs) | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| Build-Once 3-Origin Deploy (`deploy-all.mjs`) | **`DEPLOY_ALL_EXIT = 0`**, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIST_MANIFEST_VERIFIED = true` (`503e990a0a7fa78f...`), `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`), `202` files uploaded per origin | [`docs/deploy_all_5e10de43.log`](deploy_all_5e10de43.log) |
| Live Parity (`verify-pages-release.mjs` & `verify-policy-links.mjs`) | **`PRODUCTION_VERIFY_EXIT = 0`** (`X-Build-Id = 5e10de43`, `shop_d1_ms = [15,0,0,0,0]`, `admin_d1_ms = [9,0,0,0,0]`, `guide_verified = true`); **`36/36` policy routes HTTP 200 OK** | [`docs/verify_pages_release_5e10de43.log`](verify_pages_release_5e10de43.log) |
| Live HTTP + Headless Chromium CDP (`GEMINI.md §1` fallback; `chrome-devtools` MCP unavailable in session) | **`11/11` PASS** (`4/4` HTTP + `7/7` CDP across `1366x768` & `390x844` on Shop EN/VI, Guide EN/VI, Admin: `0px` overflow, `0` broken images, `0` console/network/runtime errors, F5 reload OK, WebP `20.0–68.3 KiB <= 350 KiB`) | [`docs/visual_evidence/repo_health_ceilings_vite6_18_12/live_cdp_5e10de43.log`](visual_evidence/repo_health_ceilings_vite6_18_12/live_cdp_5e10de43.log) |

### Deployed Production Origins (`X-Build-Id = 5e10de43`)
- **Storefront:** `https://universal-mall-shop.pages.dev` (Preview: `https://4202432e.universal-mall-shop.pages.dev`)
- **Admin Portal:** `https://admin-universal-mall.pages.dev` (Preview: `https://36138307.admin-universal-mall.pages.dev`)
- **6-Language Guide & AI Hub:** `https://guide-universal-mall.pages.dev` (Preview: `https://db0a4bd3.guide-universal-mall.pages.dev`)

---

## 4. Remaining Manual Owner Action (External GitHub Secret — Not in Code)

- Set `CRON_SECRET` (`>= 16` chars, matching Cloudflare Pages `universal-mall-shop` environment variable `CRON_SECRET`) in **GitHub Repository Settings -> Secrets and variables -> Actions -> New repository secret**, then manually trigger `.github/workflows/billing-sweep-cron.yml` (`Daily Billing Sweep Cron`) via **Actions -> Run workflow** to confirm all 12 daily sweep phases pass with HTTP `200 OK`.

---

## 5. Rollback Command

```bash
git revert --no-edit 5e10de43 39b5ee19 b1109344 3eccd375
npm ci
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
