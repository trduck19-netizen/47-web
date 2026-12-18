# Release Report — Full-System 12-Tier Audit Remediation, Tier 13 Config Activation Readiness & Admin System Readiness Card (Suite `#139`)

- **Date:** 2026-12-18
- **Deployed Release SHA:** `d9f8e78e` (`d9f8e78e9e38e7eeb2f67c5d19667e790be78b94`)
- **Base Commit:** `4719cacb` (Entry `#643`, Suite `#138`)
- **Code Commit Scope:** `163` files changed (`+2,922 / -1,048` lines; `8` new files, `155` modified files including `97` backend files migrated from `Math.random()` to Web Crypto `secure_random.ts`)
- **Detailed Findings Matrix:** [`docs/full_system_audit_findings_18_12.md`](full_system_audit_findings_18_12.md) (`S1.1`–`S12.6` + `T13.1`–`T13.5`)
- **Cost & Guardrails:** `$0 Free` (`0` paid Rule 15 bindings), `0` new D1 migrations (`115/115`), `0` production secret/toggle mutations (Turnstile OFF, Google OAuth OFF), `Pine Game Store` untouched `ACTIVE`, `ALL_SELLER_TABS = 17`, `src/App.tsx = 1,089 <= 1,350`, `functions/_worker.ts = 2,520 <= 3,200`, `docs/SHARED_PLANS.md` untouched
- **Machine-Extracted Metrics SSOT:** [`docs/release_metrics_d9f8e78e.json`](release_metrics_d9f8e78e.json) (`leanMatchesDeployExact = true`)

---

## 1. Root Cause & Remediation Scope

A complete 12-tier technical audit plus Tier 13 configuration-activation audit against live production `4719cacb` surfaced 27 concrete security, reliability, D1 lifecycle, Admin UI, and configuration-readiness gaps:

1. **Crypto & Randomness Hardening (`S1.3`, `S1.4`, `S4.2e`):**
   - `176` backend `Math.random()` occurrences across `97` files generated order codes, dispute IDs, API key IDs, and tokens predictably -> created `functions/services/secure_random.ts` (`crypto.getRandomValues`) and replaced `100%` (`0` remaining).
   - Removed static `'um_ip_hash_salt'` fallback in `scam_risk_service.ts`; enforced `length >= 16` fail-closed checks in `mission_service.ts` (`verifyAiKeyAuth`), `auth_service.ts` (`getSigningSecret`), and `webhooks/shipping/[carrier].ts` (`503`); switched OTP hash equality in `reset-password.ts` & `verify-email.ts` to `timingSafeEqualStr()`.
2. **Edge Abuse, Cache-Bypass & Public Write Limits (`S2.1`, `S2.4`, `S2.5`):**
   - Added `cache_bypass` rate limit (`30/min/IP`) in `edge_rate_limit_service.ts` for anonymous `?fresh/?nocache/?force/?_t` reads (excluding `/api/sync`, `/api/admin/`, webhooks, `/assets/`); gated `/api/metrics/synced?force=true` behind constant-time `X-Admin-Key`/`X-Cron-Secret` (`>= 16` chars); capped uncached `/?page=N` at `N <= 50` in `functions/_worker.ts`.
   - Added `vouchers_verify` (`10/min/IP`, `auth` store) and forced `/api/vouchers/verify` to ignore body `member_id` (deriving identity strictly from verified Bearer `authenticateCaller`); added `public_counter_write` (`20/min/IP`) plus strict code/slug regex bounds on `/api/vote` and `/api/track-download`.
3. **Financial Fail-Closed & Seller Direct-Gateway Webhook Isolation (`S3.7`, `S4.2a`–`d`):**
   - Hardened `functions/api/seller/finance/withdraw.ts` to return fail-closed `503 RISK_LOOKUP_UNAVAILABLE` on D1 risk-lookup failures (only `no such table` defaults to `SAFE`).
   - Hardened `functions/api/webhooks/{momo,crypto,alipay,sepay}/seller/[sellerId].ts` and `seller_gateway_shared.ts`: forged invalid-IPN floods can no longer lock out valid signed callbacks; removed `fail_count_1h` body leak; redacted public `GET` to omit `configured`/`active`/`is_enabled`/`admin_locked`; switched `recordGatewayAuthFailure()` to atomic single-statement relative `CASE ... + 1` SQL.
4. **D1 Real Schema Sync, DDL Memoization, Data Retention & AI TDZ Break (`S5.2`, `S6.4`–`S6.7`, `S7.5a`):**
   - Fixed phantom `giveaways.expires_at` -> `end_time AS expires_at` in `mcp_buyer_extended_tools.ts:2351`.
   - Memoized `ensureSellerSepaySchema`, `ensureSellerMomoSchema`, and `ensureUtilitiesSchema` per D1 binding (`WeakSet` single-flight).
   - Created `functions/services/data_retention_service.ts` (11 bounded retention rules preserving `WARN`/`CRITICAL` `security_logs`) wired as Phase 14 in `functions/api/cron/billing-sweep.ts`.
   - Synced `schema/d1_prod_schema.sql` from live `47webdanganh` (`166 -> 195` tables, `317 -> 381` indexes, ASCII-clean), added `npm run verify:dr-backup`, and extracted import-free leaf `functions/services/ai_model_constants.ts` to break the `ai_router_service` <-> `gemini_ai_service` circular init hazard.
5. **Tier 13 Configuration Activation Readiness & Admin System Readiness Card (`T13.1`–`T13.5`, `S9.2`–`S9.4`):**
   - Rewrote `.env.example` covering all `94` env vars/bindings (removing `VITE_PASSWORD_PEPPER=`), upgraded `/api/auth/turnstile-config` + `TurnstileWidget.tsx` with `secretConfigured` / `misconfigured` alerting, and created permanent guard `scripts/audit-config-readiness.mjs` (`npm run check:config-readiness`) wired into `pre-commit-guard.mjs` (Gate `#10`) and `run-release-verification.mjs` (Gate `5d`, `15/15` gates).
   - Built SUPER_ADMIN-only `GET /api/admin/system/readiness` (`system_readiness_service.ts`, booleans-only, zero secret values), registered Rule 8 Tier-0 scope `SYSTEM_READINESS_READ` (`TIER0_RESTRICTED_SCOPE_LIST = 29`), and mounted lazy `src/admin/components/SystemReadinessCard.tsx` in `DashboardModule.tsx` with 6-language `sysReadiness.*` packs.
   - Fixed 7 non-fixed Admin tables (`EventSchedulerModule`, `GrowthModule`, `MarketingModule`, `PrivateCodesModule`) to Rule 9 `table-fixed w-full`, fixed `35` Light-Mode pale text contrast tokens across `MarketingModule`, `ApiKeysModule`, `MissionsModule`, `SellerModerationModule`, fixed numeric `0` leak in `SearchableGameSelect.tsx:377`, and added **Suite `#139`** (`6/6` PASS).

---

## 2. Modified Files (`163` Files in `d9f8e78e`)

| Group | Key Files | Purpose |
| :--- | :--- | :--- |
| **Crypto & Randomness** | `functions/services/secure_random.ts` (new) + 97 backend files; `scam_risk_service.ts`, `mission_service.ts`, `auth_service.ts`, `reset-password.ts`, `verify-email.ts`, `webhooks/shipping/[carrier].ts` | Replace 176 `Math.random()` calls with Web Crypto; fail-closed `>= 16` secrets & constant-time OTP compares |
| **Edge Limits & Abuse** | `edge_rate_limit_service.ts`, `functions/_worker.ts`, `metrics/synced.ts`, `vouchers/verify.ts`, `vote.ts`, `track-download.ts` | `cache_bypass`, `vouchers_verify`, `public_counter_write` limits; strict input bounds; deep-page cap `<= 50` |
| **Finance & Webhooks** | `seller/finance/withdraw.ts`, `seller_gateway_shared.ts`, `webhooks/{momo,crypto,alipay,sepay}/seller/[sellerId].ts` | Fail-closed `503` risk lookup; immune valid signed IPNs; atomic failure counter; redacted GET |
| **D1, MCP & AI Lifecycle** | `schema/d1_prod_schema.sql`, `data_retention_service.ts` (new), `cron/billing-sweep.ts`, `ai_model_constants.ts` (new), `ai_router_service.ts`, `gemini_ai_service.ts`, `mcp_buyer_extended_tools.ts`, `seller_{sepay,momo}_service.ts`, `d1_settings_and_sync_service.ts` | 195-table DDL sync; Phase 14 retention sweep; DDL memoization; `end_time AS expires_at`; TDZ break |
| **Tier 13 Readiness & Guards** | `.env.example`, `system_readiness_service.ts` (new), `api/admin/system/readiness.ts` (new), `routes/admin_core_routes.ts`, `turnstile-config.ts`, `TurnstileWidget.tsx`, `SystemReadinessCard.tsx` (new), `DashboardModule.tsx`, `tier0Scopes.ts`, `ApiKeysModule.tsx`, 12 locale packs (`admin-core-*`, `admin-growth-*`), `audit-config-readiness.mjs` (new), `pre-commit-guard.mjs`, `run-release-verification.mjs`, `check-docs-logs-utf8.mjs`, `check-hardcoded-i18n.cjs`, `package.json` | 94-var `.env.example`; Turnstile misconfig alerts; SUPER_ADMIN System Readiness card & Rule 8 scope; permanent 15th gate |
| **Admin UI & Tests** | `EventSchedulerModule.tsx`, `GrowthModule.tsx`, `MarketingModule.tsx`, `MissionsModule.tsx`, `PrivateCodesModule.tsx`, `SellerModerationModule.tsx`, `SearchableGameSelect.tsx`, `test_full_system_audit_config_activation_18_12.ts` (new Suite `#139`) + 6 aligned suites | Rule 9 `table-fixed w-full`; Light-Mode contrast; `Boolean(game.is_hot)`; Suite `#139` & Tier-0 `29` parity |

---

## 3. Tests Executed & Observed Results (Machine-Extracted from `d9f8e78e`)

| Gate / Check | Observed Result | Evidence Log |
| :--- | :--- | :--- |
| `npm audit --json` & `npm ci --dry-run` | **`0` vulnerabilities** (`info:0, low:0, moderate:0, high:0, critical:0`); lockfile synchronized | Live command |
| 15-Gate Clean-Worktree (`run-release-verification.mjs --clean-worktree`) | **`15/15` PASS** (`0` skipped, `DIRTY_FILES = 0`, `sha = d9f8e78e`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| Full Regression Suite (`run-smart-tests.mjs --all`) | **`139/139` suites PASS** (`656` checkmarks + `22` sub-checkmarks = `678` pass markers, `0` failed) | [`docs/test_suite_full.log`](test_suite_full.log) |
| TypeScript (`tscPass1` & `tscPass2` Auto-Ratchet) | **`0` errors** (`tscPass1 = 0`, `tscPass2 = 0`, `checkedChangedTsFiles = 239`, `perFileDiffZeroPassed = true`) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| Config Readiness, Security, i18n, Parity, English-First, Legal, Hooks, F12-EN | `config-readiness = PASS` (`485` files, `90` env keys / `94` documented, `0` undocumented, `0` static fallbacks, `0` `Math.random`, `0` `VITE_PASSWORD_PEPPER`), `rule10 = 0`, `i18n = 0/0`, `locale-parity = 5,765 x 6`, `no-vietnamese = 0`, `legal-neutrality = 0`, `hooks = 0`, `check:f12-en = 211/211 (0 violations)` | [`docs/config_readiness_check.log`](config_readiness_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/no_vietnamese_check.log`](no_vietnamese_check.log) |
| Lean Budgets (`check:lean` & Build-Once Dist Manifest) | `AdminApp-BDOqN4_4.js = 224.63 KiB` (`230,019 B`, margin `375.37 KiB`), `dist/_worker.js = 6.39 MiB` (`6,699,596 B`), `th-DSqh-WZH.js = 555.22 KiB < 650 KiB`, `lo-pcJrjXO9.js = 534.09 KiB`, `dist = 22.68 MiB / 263 files`, **`leanMatchesDeployExact = true`** | [`docs/lean_check.log`](lean_check.log), [`docs/release_metrics_d9f8e78e.json`](release_metrics_d9f8e78e.json) |
| `cartRiskBrowser`, `reportIntegrity`, `guardrails`, `utf8LogGuard` | All **PASS** (`utf8LogGuard`: `379/379` scratch, `380/380` deploy docs) | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| Standalone Audits (`hot-query-plans`, `ssrf_doh`, `verify:dr-backup`, `bundle_patterns`, `audit-public-test-artifacts`) | `hot-query-plans = EXIT 0`, `ssrf_doh = 49/49 PASS`, `verify:dr-backup = PASS (3 segments / 3 rows)`, `bundle_patterns = 10/10 PASS`, `public-test-artifacts = 0` | Live command |
| Build-Once 3-Origin Deploy (`deploy-all.mjs`) | **`DEPLOY_ALL_EXIT = 0`**, `DIRTY_PRE = 0`, `DIRTY_POST = 0`, `DIST_MANIFEST_VERIFIED = true` (`d6fe91df52a380a3...`), `D1_MIGRATE_VERIFY_EXIT = 0` (`115/115`), `153` files uploaded per origin | [`docs/deploy_all_d9f8e78e.log`](deploy_all_d9f8e78e.log) |
| Live Parity, Policy Links & Security Probes | **`PRODUCTION_VERIFY_EXIT = 0`** (`X-Build-Id = d9f8e78e`, `shop_d1_ms = [8,0,0,0,0]`, `admin_d1_ms = [0,0,0,0,0]`, `guide_verified = true`); **`36/36` policy routes HTTP 200 OK**; **`8/8` live security probes PASS** | [`docs/verify_pages_release_d9f8e78e.log`](verify_pages_release_d9f8e78e.log), [`docs/live_security_probes_d9f8e78e.log`](live_security_probes_d9f8e78e.log) |
| Live HTTP Audit Probes + Headless Chromium CDP (`GEMINI.md §1` fallback; `chrome-devtools` MCP unavailable in session) | **`14/14` PASS** (`7/7` HTTP hardening probes + `7/7` CDP across `1366x768` & `390x844` on Shop EN/VI, Guide EN/VI, Admin: `0px` overflow, `0` broken images, `0` console/network/runtime errors, F5 reload OK, WebP `20.0–68.3 KiB <= 350 KiB`) | [`docs/visual_evidence/full_system_audit_18_12/live_cdp_d9f8e78e.log`](visual_evidence/full_system_audit_18_12/live_cdp_d9f8e78e.log) |

### Deployed Production Origins (`X-Build-Id = d9f8e78e`)
- **Storefront:** `https://universal-mall-shop.pages.dev` (Preview: `https://1313bb05.universal-mall-shop.pages.dev`)
- **Admin Portal:** `https://admin-universal-mall.pages.dev` (Preview: `https://b424960f.admin-universal-mall.pages.dev`)
- **6-Language Guide & AI Hub:** `https://guide-universal-mall.pages.dev` (Preview: `https://0a203e61.guide-universal-mall.pages.dev`)

---

## 4. Remaining Manual Owner Actions (External Accounts / Dashboard Only)

1. **GitHub Actions Variables (`VITE_TURNSTILE_SITE_KEY`):** Add `VITE_TURNSTILE_SITE_KEY` (public Turnstile site key `0x4AAA...`) in **GitHub Repository -> Settings -> Secrets and variables -> Actions -> Variables** (and optionally `TURNSTILE_SITE_KEY` on Cloudflare Pages Shop & Admin) **before** ever enabling `TURNSTILE_ENABLED=true`.
2. **GitHub Actions Secrets (`CRON_SECRET`):** Add `CRON_SECRET` (`>= 16` chars, matching Cloudflare Pages `universal-mall-shop` `CRON_SECRET`) in **GitHub Repository -> Settings -> Secrets and variables -> Actions -> Secrets**, then run `.github/workflows/billing-sweep-cron.yml` to verify all 14 daily phases (including new Phase 14 bounded retention) pass with HTTP `200 OK`.
3. **Cloudflare Dashboard WAF Rule (`S2.8`):** Optionally add a global WAF rate-limiting rule for queries containing `fresh=` or `nocache=` (`60/min/IP`) to complement the per-isolate Worker `cache_bypass` limiter (`30/min/IP`).
4. **Live Admin Check (`S9.5` & `S1.3d`):** Sign in as `SUPER_ADMIN` on `https://admin-universal-mall.pages.dev/admin`, open **Dashboard -> System Readiness**, verify all desired secrets show `Configured / Strong`, and confirm whether `PASSWORD_PEPPER` and `TELEGRAM_WEBHOOK_SECRET` are `>= 16` chars before raising their minimum threshold in a follow-up PR.

---

## 5. Rollback Command

```bash
git revert --no-edit d9f8e78e
npm ci
node scripts/run-release-verification.mjs --clean-worktree --export-dist=dist --manifest-out=.verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
