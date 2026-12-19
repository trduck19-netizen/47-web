# Release Report — Authenticated Admin CDP Audit (`13/13` PASS), Light/Dark Contrast Fixes (`46` Tokens) & Seller Webhook `POST 401` Unification (`S4.2d`)

- **Date:** 2026-12-19
- **Deployed Release SHA:** `455bb2f3` (`455bb2f36579092c7e779c0fe3354f3e03a2a912`)
- **Base Commit:** `14a9afa9` (Entry `#644`, Suite `#139`, deployed code `d9f8e78e`)
- **Code Commit Scope:** `10` files changed (`+181 / -140` lines)
- **Cost & Guardrails:** `$0 Free` (`0` paid Rule 15 bindings), `0` new D1 migrations (`115/115`), `0` live secret/toggle mutations (Turnstile OFF, Google OAuth OFF), `Pine Game Store` untouched `ACTIVE`, `ALL_SELLER_TABS = 17`, `docs/SHARED_PLANS.md` untouched
- **Machine-Extracted Metrics SSOT:** [`docs/release_metrics_455bb2f3.json`](release_metrics_455bb2f3.json) (`leanMatchesDeployExact = true`)

---

## 1. Root Cause & Remediation Scope

Following Release `#644` (`d9f8e78e` / `14a9afa9`), two final code-level verification gaps remained open before handing over the remaining external owner actions:

1. **Seller Webhook `POST` Configuration Enumeration (`S4.2d`):**
   - Public `GET` probes across the 4 seller direct-gateway webhooks (`momo`, `sepay`, `crypto`, `alipay`) had already been redacted and valid signed IPNs were immune to invalid-IPN flood lockouts, **but** `POST` requests to unconfigured sellers still returned `404` (`Store has not configured...`) and MoMo returned `PARTNER_CODE_MISMATCH` (`verifyRes.reason` on Alipay / `INVALID_SIGNATURE` on MoMo & Crypto), allowing callers to distinguish configured vs unconfigured sellers or probe partner codes.
   - **Fix:** Moved `?api_key=` / `64 KB` body-size / JSON validation BEFORE D1 config lookup in all 4 handlers (`functions/api/webhooks/{momo,sepay,crypto,alipay}/seller/[sellerId].ts`), unified unconfigured & auth-mismatch non-`429` responses to HTTP `401` `{ success: false, code: 'UNAUTHORIZED', error: 'Unauthorized webhook request.' }`, kept `429 RATE_LIMITED` throttling on repeated invalid attempts (never blocking valid signed callbacks) and post-auth `403` `admin_locked`/`is_active` checks intact, and expanded **Suite `#139` T3** to assert uniform `401 UNAUTHORIZED` across all 4 unconfigured `POST`s plus MoMo mismatched `partnerCode`.
2. **Unverified Authenticated Admin CDP & Light/Dark Contrast (`S9.2`, `S9.3`, `T13.3`):**
   - Running an authenticated `SUPER_ADMIN` local Vite + Headless Chromium CDP fixture (`GEMINI.md §1` fallback; `chrome-devtools` MCP unavailable in session) across `13` Desktop `1366x768` views (`SystemReadinessCard` Light EN / Dark EN / Light VI + all `7` tables across `EventSchedulerModule`, `GrowthModule`, `MarketingModule`, `PrivateCodesModule` in Light & Dark EN) confirmed **`0` table overflows and `0` defects inside `SystemReadinessCard`**, while catching **46 real WCAG AA contrast defects** (`ratios 1.19–3.75`) in the 4 modules and `SearchableGameSelect.tsx` (such as `text-amber-200` `1.19:1` on `EVENT_SCHEDULER_FULL`, `text-purple-300` `1.38:1` on `GIVEAWAYS_FULL`, `text-emerald-400` `1.60–1.67:1` on Marketing badges, `bg-emerald-950/80` inside Light Mode, `text-blue-400` `2.27:1` on `POST`, `bg-amber-500 text-white` `2.15:1` on `Claimed`, `text-slate-400` `2.56:1` table indices/hints, and Dark-Mode `text-purple-600`/`text-blue-600`/`text-rose-600` badges).
   - **Fix:** Applied `46` explicit Light/Dark Tailwind contrast upgrades across `EventSchedulerModule.tsx` (`4`), `GrowthModule.tsx` (`3`), `MarketingModule.tsx` (`6`), `PrivateCodesModule.tsx` (`32`), and `SearchableGameSelect.tsx` (`1`), bringing all **`13/13` authenticated Admin CDP views to `failures = 0`**.

> **Note (Pre-Existing Out-of-Scope Sibling Dashboard Widgets, P3):** The initial full-`<main>` Dashboard pass logged pre-existing muted contrast tokens outside `SystemReadinessCard` inside sibling widgets (`MultiLineAnalyticsChart` / `RecentBalanceChangesWidget`: `slate-400`, `emerald-500`, `cyan-500` in Light Mode at `2.32–3.43:1` and `indigo-500` in Dark Mode at `3.43:1`). Those files were intentionally left untouched in this scoped release and are tracked as P3 follow-up polish.

---

## 2. Modified Files (`10` Files in `455bb2f3`)

| File | Purpose |
| :--- | :--- |
| `functions/api/webhooks/momo/seller/[sellerId].ts` | Validate body before DB lookup; unify `404` / `PARTNER_CODE_MISMATCH` / `INVALID_SIGNATURE` -> `401 UNAUTHORIZED` |
| `functions/api/webhooks/sepay/seller/[sellerId].ts` | Validate `?api_key=` & body before DB lookup; unify `404` / wrong key -> `401 UNAUTHORIZED` |
| `functions/api/webhooks/crypto/seller/[sellerId].ts` | Validate body & JSON before DB lookup; unify `404` / `INVALID_SIGNATURE` -> `401 UNAUTHORIZED` |
| `functions/api/webhooks/alipay/seller/[sellerId].ts` | Validate body before DB lookup; unify `404` / invalid signature -> `401 UNAUTHORIZED` (remove `verifyRes.reason` oracle) |
| `scripts/tests/test_full_system_audit_config_activation_18_12.ts` | Expand Suite `#139` T3 for uniform `401 UNAUTHORIZED` across all 4 unconfigured `POST`s & MoMo mismatched `partnerCode` |
| `src/admin/modules/EventSchedulerModule.tsx` | Fix `4` Light/Dark contrast defects (`EVENT_SCHEDULER_FULL`, `POST`, KPI icon tile, selected card) |
| `src/admin/modules/GrowthModule.tsx` | Fix `3` Light/Dark contrast defects (wheel slot/hex `text-slate-600`, active tab `text-amber-800`) |
| `src/admin/modules/MarketingModule.tsx` | Fix `6` Light/Dark contrast defects (`ACTIVE`, badges, `Save Now`, stock pills) |
| `src/admin/modules/PrivateCodesModule.tsx` | Fix `32` Light/Dark contrast defects (`GIVEAWAYS_FULL`, HTTP method badges, `PRESET`, `Claimed`, `Reset Wait`, `Open`, `Reopen`, muted labels) |
| `src/admin/components/ui/SearchableGameSelect.tsx` | Fix placeholder icon/text contrast (`text-slate-600 dark:text-slate-400`) |

---

## 3. Tests Executed & Observed Results (Machine-Extracted from `455bb2f3`)

| Gate / Check | Observed Result | Evidence Log |
| :--- | :--- | :--- |
| Targeted Webhook Suites (`7/7`) | Suite `#139` (`6/6`), `test:momo-p1` (`56/56`), `test:seller-sepay` (`38/38`), `test:seller-crypto-alipay` (`12/12`), `test:cf-audit-p0-p1` (`9/9`), `test:plan09-audit` (`18/18`), `test:intershop` (`21/21`) — all PASS | Local run |
| Authenticated Admin CDP Fixture (`GEMINI.md §1` fallback; `chrome-devtools` MCP unavailable) | **`13/13` views PASS (`failures = 0`, `ADMIN_CDP_EXIT = 0`)**: `docOvf = 0`, `tblBad = 0` on all `7` tables, `lowContrast = 0`, `rawKeys = 0`, `garbled = 0`, `brokenImg = 0`, `consoleErr = 0`, `badNet = 0`, `readiness = true/9`, WebP `49.5–86.1 KiB <= 350 KiB` | [`docs/visual_evidence/admin_cdp_and_webhook_hardening_19_12/admin_fixture_cdp.log`](visual_evidence/admin_cdp_and_webhook_hardening_19_12/admin_fixture_cdp.log) |
| 15-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree`) | **`15/15` PASS** (`0` skipped, `DIRTY_FILES = 0`, `sha = 455bb2f3`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| Full Regression Suite (`run-smart-tests.mjs --all`) | **`139/139` suites PASS** (`656` checkmarks + `22` sub-checkmarks = `678` pass markers, `0` failed) | [`docs/test_suite_full.log`](test_suite_full.log) |
| TypeScript (`tscPass1` & `tscPass2` Auto-Ratchet) | **`0` errors** (`tscPass1 = 0`, `tscPass2 = 0`, `checkedChangedTsFiles = 239`, `perFileDiffZeroPassed = true`) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| Lean, Security, i18n, F12-EN & `npm audit` | `AdminApp-BoC-FZQD.js = 224.63 KiB` (`230,019 B`, margin `375.37 KiB`), `_worker.js = 6.39 MiB` (`6,699,737 B`), `dist = 22.68 MiB / 263 files`, **`leanMatchesDeployExact = true`**, `check:f12-en = 211/211 (0 violations)`, `npm audit = 0` vulns, `check:config-readiness = PASS`, `utf8LogGuard = 382/382 (scratch) / 384/384 (deploy docs)` | [`docs/lean_check.log`](lean_check.log), [`docs/config_readiness_check.log`](config_readiness_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| Build-Once 3-Origin Deploy (`deploy-all.mjs`) | **`DEPLOY_ALL_EXIT = 0`**, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIST_MANIFEST_VERIFIED = true` (`4eea345708ebc0a5...`), `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`), `111` files uploaded per origin | [`docs/deploy_all_455bb2f3.log`](deploy_all_455bb2f3.log) |
| Live Parity, Policy Links, Security & 4-Webhook `POST` Probes | **`PRODUCTION_VERIFY_EXIT = 0`** (`X-Build-Id = 455bb2f3`, `shop_d1_ms = [9,0,0,0,0]`, `admin_d1_ms = [8,0,0,0,0]`, `guide_verified = true`); **`36/36` policy routes HTTP 200 OK**; **`8/8` live security probes PASS**; `audit-public-test-artifacts = 0`; **`4/4` live unconfigured seller webhook `POST`s (`momo`, `sepay`, `crypto`, `alipay`) return `401 UNAUTHORIZED` (`leaked = false`)** | [`docs/verify_pages_release_455bb2f3.log`](verify_pages_release_455bb2f3.log), [`docs/live_security_probes_455bb2f3.log`](live_security_probes_455bb2f3.log), [`docs/visual_evidence/admin_cdp_and_webhook_hardening_19_12/live_webhook_probes_455bb2f3.log`](visual_evidence/admin_cdp_and_webhook_hardening_19_12/live_webhook_probes_455bb2f3.log) |

### Deployed Production Origins (`X-Build-Id = 455bb2f3`)
- **Storefront:** `https://universal-mall-shop.pages.dev` (Preview: `https://bbb22b53.universal-mall-shop.pages.dev`)
- **Admin Portal:** `https://admin-universal-mall.pages.dev` (Preview: `https://3324fbf6.admin-universal-mall.pages.dev`)
- **6-Language Guide & AI Hub:** `https://guide-universal-mall.pages.dev` (Preview: `https://03a9f6fd.guide-universal-mall.pages.dev`)

---

## 4. Rollback Command

```bash
git revert --no-edit 455bb2f3
npm ci
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
