# Full-System 12-Tier Audit & Tier 13 Configuration Activation Readiness Findings

- **Audit Date:** 2026-12-18
- **Baseline Live SHA Audited:** `4719cacb`
- **Remediated & Deployed SHA:** `d9f8e78e` (`d9f8e78e9e38e7eeb2f67c5d19667e790be78b94`)
- **Scope:** All 12 catalog tiers (`S1.1`–`S12.6`) plus Tier 13 (`T13.1`–`T13.5`, Configuration Activation Readiness) across Storefront (`universal-mall-shop.pages.dev`), Admin Portal (`admin-universal-mall.pages.dev`), Guide Portal (`guide-universal-mall.pages.dev`), shared Cloudflare D1 (`47webdanganh`, `195` live tables / `381` live indexes / `115` migrations), and 2 companion Workers (`d1-billing-guard-worker`, `scam-risk-queue-consumer`).
- **Constraints Preserved:** `$0 Free` (`0` paid Rule 15 bindings), `0` new D1 migrations (`115/115`), `0` live Cloudflare secret/toggle mutations (Turnstile OFF, Google OAuth OFF), `Pine Game Store` untouched `ACTIVE`, `ALL_SELLER_TABS = 17`, `src/App.tsx = 1,089 <= 1,350`, `functions/_worker.ts = 2,520 <= 3,200`, `docs/SHARED_PLANS.md` untouched.

---

## Executive Disposition Summary

| Disposition | Count | Description |
| :--- | :---: | :--- |
| **`PASS`** | 48 | Audited directly (source, unit suites, standalone audits, or live read-only probes) with zero defects |
| **`FIXED`** | 27 | Concrete defects remediated in commit `d9f8e78e` and locked by Suite `#139` + `check:config-readiness` |
| **`DEFERRED`** | 6 | Explicitly deferred with rationale (risk vs benefit, intentional availability trade-off, or awaiting live readiness readout) |
| **`OWNER-ACTION`** | 4 | External GitHub / Cloudflare Dashboard / interactive login actions requiring owner credentials |

---

## Complete Tier-by-Tier Audit Matrix (`S1` – `T13`)

### Tier 1 — Security, Secrets, Auth & RBAC (`S1.1` – `S1.10`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-001 (`S1.1`)** | Secret scan (`check:rule10`) | **PASS** | `0` hardcoded secrets across repository (`docs/rule10_secrets_check.log`). |
| **F-002 (`S1.2`)** | `.gitignore` & zero client pepper | **FIXED** | `.gitignore` blocks `.env*`, `.dev.vars*`, `*.sqlite*`, `*.db`, vaults. Removed dead `VITE_PASSWORD_PEPPER=` line from `.env.example` and locked ban in `scripts/audit-config-readiness.mjs`. |
| **F-003 (`S1.3a`)** | Static IP hash salt fallback | **FIXED** | `functions/services/scam_risk_service.ts:3389`: removed static `'um_ip_hash_salt'` fallback; now fails closed (`return null`) when `PEPPER_SALT`/`JWT_SECRET` is `< 16` chars. |
| **F-004 (`S1.3b`)** | Weak master AI key length check | **FIXED** | `functions/services/mission_service.ts:632-637`: `verifyAiKeyAuth()` trims and enforces `length >= 16` on `ADMIN_API_KEY`, `PINE_API_KEY`, `MUSE_API_KEY` (verified by Suite `#139` T1). |
| **F-005 (`S1.3c`)** | Short `envSecret` bypass in `auth_service.ts` | **FIXED** | `functions/services/auth_service.ts:494,529`: routed `envSecret` through `getSigningSecret({ JWT_SECRET: envSecret })` so `< 16`-char secrets always fail closed (Suite `#139` T1). |
| **F-006 (`S1.3d`)** | `PASSWORD_PEPPER` & `TELEGRAM_WEBHOOK_SECRET` min length (`8` vs `16`) | **DEFERRED** | Deliberately kept at `>= 8` until owner checks `SystemReadinessCard` live (`strong >= 16` indicator) to avoid locking out live logins if current secret is 8–15 chars. |
| **F-007 (`S1.3e`)** | Non-constant-time OTP hash comparisons | **FIXED** | `functions/api/auth/reset-password.ts` & `functions/api/auth/verify-email.ts`: switched OTP hash equality checks to `timingSafeEqualStr()`. |
| **F-008 (`S1.4`)** | `Math.random()` in backend IDs/tokens | **FIXED** | Created `functions/services/secure_random.ts` (`crypto.getRandomValues`) and replaced all **176** non-comment `Math.random()` occurrences across **97** backend files (`functions/`, `workers/`). Permanently locked at `0` by `check:config-readiness`. |
| **F-009 (`S1.5`)** | PBKDF2 password hashing & session revocation | **PASS** | `test:pr1-security` (`76/76` PASS) & `test:auth-admin-reset` PASS. |
| **F-010 (`S1.6`)** | IDOR & privilege escalation guards | **PASS** | `test:admin-user-api-rbac` (`18/18` PASS, `TIER0_RESTRICTED_SCOPE_LIST = 29`) & `test:security-audit-p0` (`9/9` PASS). |
| **F-011 (`S1.7`)** | Rule 8 scope registration & Admin UI role display | **PASS** / **DEFERRED (P3)** | All endpoint scopes + new `SYSTEM_READINESS_READ` registered across `tier0Scopes.ts`, `mission_service.ts`, `ApiKeysModule.tsx`, and 6 `admin-growth-*.json`. Cosmetic Admin UI `SUPER_ADMIN` badge display noted as P3 (server enforces real D1 role strictly). |
| **F-012 (`S1.8`)** | Passkey WebAuthn & Google OAuth fail-closed | **PASS** | Suites `#89`, `#124`, `#71` PASS; Google OAuth remains OFF. |
| **F-013 (`S1.9`)** | CSP, HSTS, COOP, X-Frame-Options headers | **PASS** | Verified on live `/admin` & Storefront (`verify-pages-release` + `live_security_probes`). |
| **F-014 (`S1.10`)** | Zero sensitive leaks on public APIs | **PASS** | `run-live-security-probes.mjs d9f8e78e` `8/8` PASS (`LIVE_SECURITY_PROBES_EXIT = 0`). |

### Tier 2 — Bot Defense, DDoS, Edge Rate Limits & Cache Bypass (`S2.1` – `S2.8`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-015 (`S2.1a`)** | Anonymous `?fresh`/`?nocache`/`?_t`/`?force` Edge cache bypass | **FIXED** | `functions/services/edge_rate_limit_service.ts`: added `hasCacheBypassHint` + dedicated `cache_bypass` bucket (`30/min/IP`) on anonymous reads while excluding `/api/sync`, `/api/admin/`, webhooks, and `/assets/`. |
| **F-016 (`S2.1b`)** | Unauthenticated `/api/metrics/synced?force=true` D1 write amplification | **FIXED** | `functions/api/metrics/synced.ts`: gated `?force=true` behind constant-time `X-Admin-Key`/`X-Cron-Secret` (`>= 16` chars). |
| **F-017 (`S2.1c`)** | Uncached deep pagination `/?page=N` SSR fanout | **FIXED** | `functions/_worker.ts`: caps uncached `/?page=N` at `N <= 50`, redirecting `> 50` to `/` (`302` verified live). |
| **F-018 (`S2.2`)** | Edge rate limiter coverage | **PASS** | `test:sync-ratelimit-health` (`11/11` PASS) + Suite `#139` T2. |
| **F-019 (`S2.3`)** | IP spoofing (`CF-Connecting-IP` precedence) | **PASS** | All 37 IP-reading call sites prioritize `CF-Connecting-IP`. |
| **F-020 (`S2.4`)** | Unbounded public D1 writes (`/api/vote`, `/api/track-download`) | **FIXED** | Added `public_counter_write` rate limit (`20/min/IP`) + strict input bounds (`code`: `^[A-Za-z0-9_-]{1,64}$`, `type`: `up|down`, `game_slug`: `^[a-z0-9][a-z0-9-]{0,119}$`). Verified live `400` on invalid payload. |
| **F-021 (`S2.5`)** | `/api/vouchers/verify` enumeration & cross-user `member_id` oracle | **FIXED** | Added `vouchers_verify` (`10/min/IP` in `auth` store); ignores body `member_id` and derives caller strictly from verified Bearer `authenticateCaller` (Suite `#139` T2). |
| **F-022 (`S2.6`)** | D1 Billing Kill Switch KV read-error behavior | **DEFERRED** | Intentional availability-first fail-open when KV read throws; `test:d1-billing-kill-switch` PASS. |
| **F-023 (`S2.7`)** | Agent protocol routes (`/ai.md`, `/llms.txt`, `/.well-known/*`, MCP) | **PASS** | Suites `#133`, `#134`, `#136`, `#137` + `verify-pages-release` PASS. |
| **F-024 (`S2.8`)** | Global Cloudflare Dashboard WAF rate-limit rule | **OWNER-ACTION** | Recommended: add global Cloudflare WAF rule throttling `fresh=` or `nocache=` query strings (`60/min/IP`) to complement per-isolate Worker limiter. |

### Tier 3 — Money, Orders, Wallet, Escrow & Vouchers (`S3.1` – `S3.8`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-025 (`S3.1`)** | Atomic `db.batch()` guards & optional `idempotencyKey` on admin `adjust-balance` | **PASS** / **DEFERRED (P3)** | All money paths enforce `db.batch()` CAS guards. Auto-generating UI `idempotencyKey` on Admin manual balance adjustments deferred to P3. |
| **F-026 (`S3.2`–`S3.6`)** | 3-phase `pay-core`, 2-tier vouchers, `AUTO_VAULT`, Escrow/Refund revocation, 3-way Affiliate | **PASS** | Suites `wave1-business-logic` (`13/13`), `vouchers-p1/p2`, `intershop` (`21/21`), `plan08`/`plan09`/`plan11` all PASS. |
| **F-027 (`S3.7a`)** | Fail-open `shop_risk_assessments` catch on seller withdrawal | **FIXED** | `functions/api/seller/finance/withdraw.ts`: only `no such table` defaults to `SAFE`; any D1/runtime read failure returns fail-closed `503 RISK_LOOKUP_UNAVAILABLE` (Suite `#139` T3). |
| **F-028 (`S3.7b`)** | `pay-core` Phase-1 catch classification | **DEFERRED** | Safe for funds (releases voucher / does not debit); noted as P3 telemetry refinement. |
| **F-029 (`S3.8`)** | Concurrency / race resilience | **PASS** | `test:high-traffic-resilience` PASS; no load test run against production (Non-Goal respected). |

### Tier 4 — Direct Gateways, Webhooks, SSRF & Anti-Scam (`S4.1` – `S4.5`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-030 (`S4.1`)** | Webhook HMAC/signature & anti-replay | **PASS** | `test:seller-sepay` (`38/38`), `test:momo-p1` (`56/56`), `test:seller-crypto-alipay` (`12/12`), `test:universal-qr-payment-core` (`8/8`) PASS. |
| **F-031 (`S4.2a`–`d`)** | Seller webhook DoS lockout via forged IPNs, GET config disclosure & non-atomic fail counter | **FIXED** | Hardened `functions/api/webhooks/{momo,crypto,alipay,sepay}/seller/[sellerId].ts` & `functions/services/seller_gateway_shared.ts`: valid signed callbacks are never blocked by forged invalid-IPN floods; dropped `fail_count_1h` body leak; redacted public GET to omit `configured`/`active`/`is_enabled`/`admin_locked` (verified live); switched `recordGatewayAuthFailure` to atomic single-statement relative `CASE ... + 1` SQL. |
| **F-032 (`S4.2e`)** | Shipping webhook secret min length | **FIXED** | `functions/api/webhooks/shipping/[carrier].ts:206`: rejects missing or `< 16`-char `SHIPPING_WEBHOOK_SECRET` with `503` (Suite `#139` T1). |
| **F-033 (`S4.3`–`S4.5`)** | SSRF/DoH, Scam-Risk Queue Worker, Telegram/Discord bots | **PASS** | `test_ssrf_doh_regression.ts` (`49/49` PASS), `scam-risk` (`8/8` PASS), live `scam-risk-queue-consumer` `/health` (`ok:true`), bot suites PASS. |

### Tier 5 — AI Agents, MCP, Prompt Injection & Personal API Keys (`S5.1` – `S5.4`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-034 (`S5.1`, `S5.3`, `S5.4`)** | AI RAG guardrails, User API key device limits, HITL & OpenAPI | **PASS** | `test:ai-wave2` (`62/62`), `test:p0-api-key-device-limit` (`8/8`), `test:plan11-full-mcp` (`13/13`), `test:ch5-4-agent-hitl` PASS. |
| **F-035 (`S5.2`)** | Buyer MCP `list_giveaways` phantom `giveaways.expires_at` column | **FIXED** | `functions/services/mcp_buyer_extended_tools.ts:2351`: queried real column `end_time AS expires_at` (verified against real D1 DDL in Suite `#139` T3). |

### Tier 6 — Cloudflare D1 Schema, Indexes, Lifecycle & DR (`S6.1` – `S6.7`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-036 (`S6.1`–`S6.3`)** | Real column alignment, hot query plans & idempotent migrations | **PASS** | `audit-hot-query-plans.mjs` EXIT `0`, live D1 `115/115` migrations verified. |
| **F-037 (`S6.4`)** | Repeated DDL probes on hot/public routes | **FIXED** | Memoized `ensureSellerSepaySchema`, `ensureSellerMomoSchema`, and `ensureUtilitiesSchema` per D1 binding (`WeakSet` single-flight). |
| **F-038 (`S6.5`)** | Unbounded growth of operational/log tables | **FIXED** | Created `functions/services/data_retention_service.ts` (11 bounded retention rules; preserves `WARN`/`CRITICAL` `security_logs` indefinitely) wired as Phase 14 (best-effort) in `functions/api/cron/billing-sweep.ts` (Suite `#139` T4). |
| **F-039 (`S6.6`)** | DR backup/restore script invocation | **FIXED** | Verified `node --import tsx scripts/verify-dr-backup-restore.mjs` (`PASS segments=3 rows=3`) and registered `"verify:dr-backup"` in `package.json`. |
| **F-040 (`S6.7`)** | Stale `schema/d1_prod_schema.sql` snapshot (`166` vs `195` live tables) | **FIXED** | Exported live `47webdanganh` schema (`195` tables, `381` indexes, ASCII-clean, `check:no-vietnamese = 0`, `test:guardrails = 8/8` PASS). |

### Tier 7 — Code Health, TypeScript & Architecture (`S7.1` – `S7.6`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-041 (`S7.1`–`S7.4`, `S7.6`)** | TypeScript zero-debt, hooks, ceilings, zero native dialogs & bundle patterns | **PASS** | `tscPass1 = 0`, `tscPass2 = 0` (`239` changed TS files), `check:hooks = 0`, `App.tsx = 1,089 <= 1,350`, `_worker.ts = 2,520 <= 3,200`, `check_bundle_patterns.cjs = 10/10` PASS. |
| **F-042 (`S7.5a`)** | Circular module init TDZ hazard (`gemini_ai_service` <-> `ai_router_service`) | **FIXED** | Extracted import-free leaf `functions/services/ai_model_constants.ts` imported by both modules (locked by Suite `#139` T4). |
| **F-043 (`S7.5b`)** | Large files (`37 > 2,500` lines) & ~15 unused legacy components | **DEFERRED** | Documented for future cleanup sprint to avoid unnecessary blast radius during security/readiness release. |

### Tier 8 — Multilingual i18n, English-First, F12 & Legal Neutrality (`S8.1` – `S8.5`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-044 (`S8.1`–`S8.5`)** | i18n, 6-lang parity, English-First, F12-EN & global legal neutrality | **PASS** | `check:i18n = 0/0` (`178/178`), `check:locale-parity = 5,765 x 6`, `check:no-vietnamese = 0` (`2,278` files), `check:f12-en = 211/211 (0 violations)`, `check:legal-neutrality = 0`. |

### Tier 9 — Admin UI Rule 9, Contrast, Accessibility & Live Visuals (`S9.1` – `S9.5`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-045 (`S9.1`)** | Live Storefront, Guide & Admin responsive rendering | **PASS** | Live Headless Chromium CDP (`GEMINI.md §1` fallback): `7/7` pages PASS (`1366x768` & `390x844`, `0px` overflow, `0` broken images, `0` console/network errors, F5 reload OK). |
| **F-046 (`S9.2`)** | 7 Admin tables missing Rule 9 `table-fixed` / `%` widths | **FIXED** | Converted `EventSchedulerModule.tsx` (2), `GrowthModule.tsx` (1), `MarketingModule.tsx` (1), and `PrivateCodesModule.tsx` (3, dropped `min-w-[200..172px]`) to `table-fixed w-full` summing to `100%` (Suite `#139` T6). |
| **F-047 (`S9.3`)** | Light-Mode low-contrast pale badge text (`text-*-200/300`) | **FIXED** | Confirmed `bg-card` maps to `#FFFFFF` under `html.light`; fixed `35` pale text classes to `text-X-700 dark:text-X-300` across `MarketingModule.tsx` (20), `ApiKeysModule.tsx` (11), `MissionsModule.tsx` (3), and `SellerModerationModule.tsx` (1). |
| **F-048 (`S9.4`)** | Numeric `0` JSX leak in `SearchableGameSelect.tsx:377` | **FIXED** | Wrapped `game.is_hot` in `Boolean(game.is_hot)` (Suite `#139` T6). |
| **F-049 (`S9.5`)** | Authenticated Admin live portal inspection (with 2FA/Turnstile) | **OWNER-ACTION** | Owner signs into live `admin-universal-mall.pages.dev/admin` to inspect the live `SystemReadinessCard` readout. |

### Tiers 10–12 — Performance, CI/CD & Live Read-Only Telemetry (`S10.1` – `S12.6`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-050 (`S10.1`–`S10.4`)** | Lean budgets, media hygiene, 36 policy links & sync epoch | **PASS** | `AdminApp-BDOqN4_4.js = 224.63 KiB < 600 KiB`, `_worker.js = 6.39 MiB <= 8.20 MiB`, `dist = 22.68 MiB / 263 files`, `verify-policy-links = 36/36 HTTP 200 OK`. |
| **F-051 (`S11.1`, `S11.3`–`S11.5`)** | Dependencies, GitHub issues/PRs, UTF-8 logs & 15-Gate pipeline | **PASS** / **FIXED** | `npm audit = 0` vulns, `npm ci --dry-run` clean, GitHub REST API confirmed `1` open issue (`#2`) & `0` open PRs; upgraded release pipeline from `14` to **`15` gates** (`check:config-readiness`) + **`139` suites** (`15/15` PASS). |
| **F-052 (`S11.2`)** | GitHub CI missing `VITE_TURNSTILE_SITE_KEY` variable & `CRON_SECRET` secret | **OWNER-ACTION** | Live `4719cacb` CI bundle lacked `VITE_TURNSTILE_SITE_KEY`, and `Daily Billing Sweep Cron` (`run #50327508644`) failed for missing GitHub Secret `CRON_SECRET`. Owner must set `VITE_TURNSTILE_SITE_KEY` in GitHub Actions Variables (and/or `TURNSTILE_SITE_KEY` on Cloudflare Pages) plus `CRON_SECRET` in GitHub Actions Secrets. |
| **F-053 (`S12.1`–`S12.6`)** | Live parity, security probes, Workers `/health`, zero test artifacts | **PASS** | `verify-pages-release` EXIT `0` (`X-Build-Id = d9f8e78e`, `guide_verified = true`), `live-security-probes` `8/8` PASS, `d1-billing-guard-worker` & `scam-risk-queue-consumer` `/health` `ok:true`, `audit-public-test-artifacts = 0`. |

### Tier 13 — Configuration Activation Readiness (`T13.1` – `T13.5`)

| ID | Catalog Item | Disposition | Evidence / Remediation (`d9f8e78e`) |
| :--- | :--- | :---: | :--- |
| **F-054 (`T13.1`)** | Complete `.env.example` inventory (`35 -> 94` keys/bindings) | **FIXED** | Rewrote `.env.example` documenting all 94 env vars/bindings grouped by domain with Required/Min-Length/Missing-Effect notes and zero `VITE_PASSWORD_PEPPER`. |
| **F-055 (`T13.2`)** | Turnstile runtime fail-safe & misconfiguration alerting | **FIXED** | `functions/api/auth/turnstile-config.ts` & `src/components/TurnstileWidget.tsx`: added `secretConfigured` & `misconfigured` booleans plus explicit `role="alert"` fallback UI + `onError` when enabled without site/secret keys (verified live: `enabled=false, secretConfigured=true, misconfigured=false`). |
| **F-056 (`T13.3`)** | Admin **System Readiness** Card (approved `Q1 = YES`) | **FIXED** | Built `functions/services/system_readiness_service.ts`, `functions/api/admin/system/readiness.ts` (SUPER_ADMIN-only, booleans-only, zero secret leakage), Rule 8 Tier-0 scope `SYSTEM_READINESS_READ` (`TIER0 = 29`), and lazy `src/admin/components/SystemReadinessCard.tsx` mounted in `DashboardModule.tsx` with 6-language `sysReadiness.*` packs. Live unauth probe confirmed `401`. |
| **F-057 (`T13.4`)** | Permanent `check:config-readiness` anti-regression guard | **FIXED** | Created `scripts/audit-config-readiness.mjs`, registered `config_readiness_check.log` in `check-docs-logs-utf8.mjs`, wired Gate `#10` in `pre-commit-guard.mjs` and Gate `5d` in `run-release-verification.mjs` (`15/15` gates). |
| **F-058 (`T13.5`)** | Config-activation regression suite (`Suite #139`) | **FIXED** | Created `scripts/tests/test_full_system_audit_config_activation_18_12.ts` (`6/6` PASS, wired into `package.json` `scripts.test` -> `139/139` suites). |
