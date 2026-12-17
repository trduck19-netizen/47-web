# CONSOLIDATED ONE-SHOT MASTER ROADMAP (`47-WEB` -- STRICT `$0`, 3 SEQUENTIAL WAVES)

> *Historical roadmap translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Approved Date:** `16/12/2026`  
> **Baseline on `main`:** `HEAD 6782561` (`X-Build-Id: 2b967c6c`, `110/110` D1 migrations, `114/114` test suites).  
> **Invariants (`AGENTS.md` Rules 1-19):** Strict **`$0` policy (Rule 15 -- NO paid Workers Paid / R2 / Vectorize / AI / Queues)**, `0` new `npm` packages, `ALL_SELLER_TABS.length === 17`, **3 independent verification runs** per Wave before sign-off, and atomic commits per Wave for safe `git revert`.

## 1. 3-Wave Atomic Execution Sequence
1. **Wave 1 (`0` migrations, `Suite #115`):**
   - Stage 9: Harden `scripts/verify-pages-release.mjs` (`ipv4first`, 7-8-40 char `X-Build-Id` matching, CDN propagation retry) & `.github/workflows/ci-deploy-pages.yml` (full guardrails/i18n/parity/tsc gates, pass `VITE_*`, persist `prev_deployments`, invoke `verify-pages-release.mjs`, auto-rollback both Pages sites with D1/Worker alerts).
   - Relieve all 5 near-ceiling caps: `src/App.tsx` (`<= 1,350`), `functions/_worker.ts` (`<= 3,200`), split 11 Admin/Seller-only namespaces from `src/locales/*.json` into `src/locales/packs/{seller,admin-ops}-*.json` reducing `th-*.js <= 565 KiB` & `lo-*.js <= 540 KiB`, rotate `CHANGELOG.md` & `KNOWN_ISSUES.md` (`<= 18/20`), sync `GEMINI.md §3` & `README.md`.
   - Cut TypeScript debt (`1,222 -> < 900`, `perFileDiffZeroPassed = true`) & replace `.catch(() => null)` in `functions/services/voucher_helper.ts` with fail-closed `hasSqliteTableStrict()`.
2. **Wave 2 (`0` migrations, `Suite #116`):**
   - Stage 10A deep refactor: Strangler-Facade decomposition of 3 mega-files (`functions/services/d1_service.ts <= 6,500`, `functions/api/sync.ts <= 3,800`, `src/admin/modules/CrawlerModule.tsx <= 3,800`) preserving 100% of exports; fix `.catch(() => null)` across core financial paths; standardize Resource IDs (`wrangler.toml` SSOT, `0` raw IDs in `README.md`).
   - Universal QR Phase 2 (`0` npm, `0` migrations): `LOCAL_LAOQR` (`LAK` + `LA` EMVCo Tag 38), `AIRWALLEX` (OAuth2 + HMAC-SHA256 webhook), `ABA_PAYWAY` (HMAC-SHA512 KHQR + pushback), `SETU_UPI` (OAuth2 + HMAC-SHA256 webhook), SSRF allowlist + `d1_billing_guard_service.ts` + Seller UI & 6 `src/locales/packs/seller-*.json` packs.
3. **Wave 3 (`Migration 0111` 3-Way D1 Sync, `Suite #117`):**
   - Stage 10B: **Multi-layer Anti-Spam Auto-Shop** (`auto_shop_guard_service.ts` + `auto_shop_onboarding_logs`) and **Telegram Sourcing Bot -> `/api/mcp/seller`** (`seller_sourcing_configs`, `seller_sourcing_candidates`, `seller_sourcing_bot_service.ts`) supporting both **`APPROVAL_REQUIRED`** (1-tap Telegram approval, safe default) and **`AUTO_PUBLISH`** (auto-list via `seller_upsert_product` + `seller_sync_vault_codes` bounded by `daily_publish_limit`, `min_margin_pct`, `max_unit_price_core`, & Admin kill switch), with Rule 8 scope `SELLER_SOURCING_BOT_MANAGE` and compact UI inside the existing Telegram Bot tab (`ALL_SELLER_TABS.length === 17`).

## 2. Stage 10C & External Secrets (Owner Post-Push Actions)
- Configure 4 GitHub Secrets/Variables (`CLOUDFLARE_D1_API_TOKEN`, `CRON_SECRET`, `VITE_TURNSTILE_SITE_KEY`, `VITE_GOOGLE_CLIENT_ID`) to automate `Migration 0111`, Pages deploy/auto-rollback, and `Daily Billing Sweep Cron`.
- Stage 10C (`Workers Paid $5/mo`, `R2`, `Vectorize`, `Workers AI`, `Queues` batch) remains paused awaiting explicit Billing approval per **Rule 15**.
