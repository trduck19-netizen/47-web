# Release Report: 3-Tier Admin API (100% Platform Coverage) & Personal Account API (Manual Payment Toggle) — 08/12/2026

> **Official Release SHA:** `a73bdaf` (`560e129` → `4111123` → `b90659b` → `bce029f` → `3cdeea8` → `88c7e1d` → `a73bdaf`)  
> **Live Domains:** [`https://universal-mall-shop.pages.dev`](https://universal-mall-shop.pages.dev) (Shop) & [`https://admin-universal-mall.pages.dev`](https://admin-universal-mall.pages.dev) (Admin)  
> **Preserved Boundaries:** `0` new D1 migrations (`81/81`), `0` edits to `apps/scamer/**`, `key_system_master` preserved, Cloudflare Secrets untouched, `7/7` Digital & P2P Pilot flags kept OFF, live demo data preserved.

---

## 1. Root Cause & Pre-Implementation Gaps

1. **Admin API lacked 13 permission groups and permitted reverse privilege escalation:**
   - 13 admin feature groups previously lacked standardized scopes (`REVIEWS_MANAGE`, `ORDERS_DISPUTES_MANAGE`, `ESCROW_MANAGE`, `WALLET_ADJUST_MANAGE`, `MARKETING_AUDIT_READ`, `TRANSLATIONS_MANAGE`, `FLOATING_NOTIFICATIONS_MANAGE`, `HOMEPAGE_SECTIONS_READ`, `HOMEPAGE_SECTIONS_MANAGE`, `SYSTEM_SETTINGS_READ`, `SYSTEM_DIAGNOSTICS_READ`, `SYSTEM_MAINTENANCE_MANAGE`, `UPCOMING_GAMES_FULL`).
   - Several legacy endpoints remained exposed or overly permissive (`/api/migrate`, unauthenticated writes on `/api/translations`, `/api/api-keys*` & `/api/missions/ai-keys` still accepting `MISSIONS_FULL`, missing 1-click multi-purpose role bundles, and incomplete isolation of Tier-0 scopes from standard `API_KEYS_FULL` keys).
2. **Personal Account API (`wcg_ai_usr_*`) was buried and lacked 12-group coverage + Step-Up Auth manual payment toggle:**
   - Users visiting `/tai-khoan` did not immediately see a section to create/manage Personal API Keys; newer routes (`peer_market`, `sponsored_read`, `messages`, `digital`, `disputes`, `reviews`, `addresses_wishlist`, `seller`) lacked centralized policy mapping.
   - Strict fail-closed enforcement was required: every newly created key defaults to **Payment OFF** (`payment_enabled: false`, `auto_approve_pay: false`, limit `0`), cannot self-enable or self-modify via API key, and any action enabling payment, raising spend limits, or removing per-order caps (`>0 -> 0`) requires **Step-Up Auth** (current password or Google email + `ENABLE_PAYMENT` confirmation phrase) in a Web session; password/email changes, platform admin actions, shop bank edits, and direct SePay/MoMo gateway settings remain permanently blocked.

---

## 2. Implemented Deliverables

### A. 3-Tier Admin API System & Security Hardening
- **Tier 1 (Atomic Fine-Grained Scopes — 86 scopes):** Registered all 13 new permission groups plus split `MARKETPLACE_FINANCE_MANAGE`, `MARKETPLACE_RATINGS_MANAGE`, `MARKETPLACE_DISPUTES_MANAGE`, `SEPAY_FULL`, `FREE_CODES_FULL`, `SUBMISSIONS_FULL`, `CONTENT_FULL`, `UTILITIES_FULL`; locked down `TIER0_RESTRICTED_SCOPES` (23 sensitive scopes: 16 canonical + 7 legacy aliases, unified in `src/shared/tier0Scopes.ts`) preventing standard `API_KEYS_FULL` keys from creating/editing/rotating/deleting them; removed all reverse escalations (`WALLET_MANAGE -> SEPAY_FULL`, `MARKETPLACE_MANAGE -> SELLER_SEPAY_MANAGE`, `UNIVERSAL_MALL_FULL -> CARRIER_API_MANAGE`, `HOMEPAGE_SECTIONS_MANAGE -> SYSTEM_SETTINGS_UPDATE`).
- **Tier 2 (6 Multi-Purpose Role Bundles):** `BUNDLE_CONTENT_SEO`, `BUNDLE_COMMERCE_OPS`, `BUNDLE_MARKETPLACE_MOD`, `BUNDLE_FINANCE_WALLET` (Tier-0), `BUNDLE_GROWTH_CRM`, `BUNDLE_FULL_OPERATIONS` — 1-click selection inside `ApiKeysModule.tsx` with search filtering and custom scope combinations.
- **Tier 3 (`ADMIN_FULL`):** Covers 100% of platform admin features while keeping `isSuperAdminOwner` strictly separate.
- **Admin Security Hardening:** Permanently locked `GET /api/migrate` (`403`), enforced `TRANSLATIONS_MANAGE` on `POST/DELETE /api/translations`, added D1-backed `GET/PUT /api/admin/floating-notification` (`FLOATING_NOTIFICATIONS_MANAGE`), guarded `POST /api/admin/audit-counters` with `SYSTEM_MAINTENANCE_MANAGE`, guarded `POST /api/admin/sepay-credit` & `/api/admin/automation/test` (`sepay`) with Tier-0 `SEPAY_FULL`, and blocked non-super `MEMBERS_FULL` from editing/banning/unbanning/resetting passwords for `ADMIN` and `SUPER_ADMIN` on `members/[id]`, `ban`, `unban`, `reset-password`.

### B. Personal Account API (`wcg_ai_usr_*`) & Manual Payment Toggle
- **Dedicated visible section inside `/tai-khoan` & `/en/tai-khoan` (`#account-personal-api-section`):** Lazy-loaded `UserAiKeysManager.tsx` (Top-Layer `<AccessibleModalShell>`, 100% bilingual VI/EN, `0` `isEn ?` strings), synchronized with `UserProfileModal`.
- **1-Click Full Account Preset (12 groups — excluding Payments):** `profile`, `addresses_wishlist`, `shopping`, `reviews`, `disputes`, `rewards`, `digital`, `messages`, `peer_market`, `sponsored_read`, `notifications`, `seller`, plus Edge Worker `_worker.ts` forwarding of `X-User-AI-Key` across all `authenticateCaller` routes.
- **Manual Payment Toggle + Step-Up Auth + Atomic Quota Guard:**
  - `POST /api/user/ai-keys` always forces `payment_enabled: false`, `auto_approve_pay: false`, all 4 sub-permissions `false`, and spend limits `0`.
  - `PUT /api/user/ai-keys/:id` accepts Web sessions only (API keys hard-blocked with `403`), requires Step-Up Auth when enabling any payment toggle, increasing daily limits, or removing per-order caps (`>0 -> 0`); 1-click payment disable requires no password and logs `WARN` to `security_logs`.
  - `enforceUserApiPaymentGuard()` + `dryRun` mode blocks early before balance/inventory/debt queries across all spend/deposit/refund/withdraw endpoints (`orders/create`, `orders/create-qr`, `seller-orders`, `pay-core`, `gateway-init`, `verify-sepay`, `seller/finance/withdraw`, `seller/sepay/pay-debt`, `seller/orders/:id/resolve-report`, `seller/momo/transactions/refund`, `sponsored/purchase`, `sponsored/bids`), strictly hides balances/bank accounts/debts when `wallet_view=false`, and blocks `isAdmin` leaks across all member handlers.
  - Permanently blocked (`403 FORBIDDEN_OPERATION`): password/email changes, `/api/user/ai-keys/*`, `/api/admin/*`, `/api/seller/api-keys*`, `/api/seller/apps*`, `/api/seller/subaccounts*`, `PUT /api/seller/sepay`, `PUT /api/seller/momo`, `*/rotate-key`, `*/test-connection`, and modifying `bank_name`/`bank_account`/`bank_account_name` in `POST/PUT /api/seller`.

---

## 3. Multi-Round Verification & Automated Evidence (Extracted From `docs/release_metrics_a73bdaf.json`)

- **Cold-Context Adversarial Review (7 rounds — [`docs/cold_review_a73bdaf.md`](cold_review_a73bdaf.md)):** Identified and closed all 35 findings (10 P0 / 10 P1 / 15 P2 — machine-verified by `scripts/check-release-report-integrity.mjs`) across independent audit rounds → Round 7 concluded **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`** on SHA `a73bdaf`.
- **8-Gate Clean-Worktree Verification ([`docs/release_verification_summary.json`](release_verification_summary.json), `dirtyFiles = 0`, `8/8 PASS`, `0 skipped`):**
  - `tscPass1` (`tsconfig.homepage.json`): **PASS** (`exitCode = 0`).
  - `tscPass2` (`tsconfig.json`, Auto-Ratchet): **PASS** (`1,568 <= 1,601`, `-33` errors vs `1,601` ceiling, `perFileDiffZeroPassed = true`, `perFileRegressions = []`).
  - `check:rule10`: **PASS** (`TOTAL_VIOLATIONS = 0`).
  - `check:i18n`: **PASS** (`77/77` clean UI files, symmetric `5,276/5,276` VI/EN keys).
  - `check:lean`: **PASS** — `leanMatchesDeployExact = true`:
    - `AdminApp-D7u9BDks.js`: **`245.98 KiB`** (`251,888 B < 600 KiB`, headroom `354.02 KiB`, SHA-256 `baa2fc12a505176c...`).
    - `_worker.js`: **`7.48 MiB`** (`7,848,230 B <= 10 MiB`, SHA-256 `b7d351a1f8d4327a...`).
    - `dist/`: `2,582` files / `71.8 MiB` (`75,285,818 B`), manifest digest `487b612f543df8a5...`.
  - `npm test` (Full Suite): **`60/60` suites PASS** (`286` `✅` + `22` `✓` = `308` pass markers, `0` failed; including new **Suite `#60`** `scripts/tests/test_admin_and_user_api_rbac.ts` at **`15/15 PASS`**).
  - `test:cart-risk-browser`: **PASS**.
  - `utf8LogGuard`: **PASS** (`checked=9/9` scratch, `110/110` deploy).
- **Dual-Pages Deploy & Live Verification ([`docs/deploy_all_a73bdaf.log`](deploy_all_a73bdaf.log), [`docs/verify_pages_release_a73bdaf.log`](verify_pages_release_a73bdaf.log)):**
  - `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81` migrations), `DEPLOY_ALL_EXIT=0`.
  - Live Shop: `96c967d4.universal-mall-shop.pages.dev` (`X-Build-Id=a73bdaf`, `shop_d1_ms: 6–9 ms [6,7,9,6,7]`).
  - Live Admin: `74a123c1.admin-universal-mall.pages.dev` (`X-Build-Id=a73bdaf`, `admin_d1_ms: 8–13 ms [13,9,9,9,8]`).
  - Live HTTP Security Probes ([`docs/live_security_probes_a73bdaf.log`](live_security_probes_a73bdaf.log), `8/8 PASS`): `GET /api/migrate → 403`, `POST /api/translations → 401`, `GET /api/admin/floating-notification → 401`, `GET /api/admin/reviews → 401`, `GET /api/user/ai-keys → 401`, `GET /api/api-keys → 403`, `POST /api/seller/sepay/pay-debt → 401`, `GET /api/platform-leads/visibility → 200`.
- **Host-Verified Live Browser QA ([`docs/browser_qa_a73bdaf.log`](browser_qa_a73bdaf.log)):**
  - Verified `/` (VI), `/tai-khoan` (VI), `/en/` (EN), `/en/tai-khoan` (EN), `/admin#/api-keys` (`Super Admin`, 6 Role Bundles, 86 scopes) at `1366×768` and `/tai-khoan`, `/en/tai-khoan` on Mobile `390×844`: **`0px` overflow**, **`0` broken images**, **`0` console errors**, `#account-personal-api-section` rendered cleanly in VI & EN.
  - WebP evidence (`37.79 KiB`): [`docs/visual_evidence/api_rbac_08_12/live_en_tai_khoan_1366x768.webp`](visual_evidence/api_rbac_08_12/live_en_tai_khoan_1366x768.webp).

---

## 4. Post-Audit Hardening Addendum — RC-4 Report Integrity Gate, Atomic `pay-debt` & Tier-0 SSOT `23/23` (`8ab0445` → `a242eba`, 08/12/2026)

1. **Machine Enforcement Closing RC-4 Permanently (`scripts/check-release-report-integrity.mjs`, `scripts/run-live-security-probes.mjs`, `scripts/pre-commit-guard.mjs`, `package.json`, `scripts/tests/test_engineering_guardrails_v1.ts`):**
   - The `check:report-integrity` gate (wired directly into Check #7 of `scripts/pre-commit-guard.mjs`) automatically sums every `FAIL (...)` line in `docs/cold_review_*.md` (ignoring fraction denominators like `7/8 P2`), cross-checks citing lines plus up to 4 continuation lines in `docs/bao_cao_*.md` & `CHANGELOG.md`, and inspects real contents of every `docs/live_security_probes_*.log` (rejecting `[FAIL]`, `PROBES_FAILED>0`, `_EXIT!=0`, and SHA mismatches on `X-Build-Id`).
   - Erratum applied to the `a73bdaf` Cold Review count: corrected from miscounted `31` to the machine sum: total **`35 findings (10 P0 / 10 P1 / 15 P2)`** across all 3 files (`docs/cold_review_a73bdaf.md`, this report, and `CHANGELOG.md` `#571`), and committed official UTF-8 logs [`docs/live_security_probes_a73bdaf.log`](live_security_probes_a73bdaf.log) and [`docs/live_security_probes_a242eba.log`](live_security_probes_a242eba.log).
2. **Closed LOW #1 — 100% Atomic `POST /api/seller/sepay/pay-debt` + `Idempotency-Key` (`functions/api/seller/sepay/pay-debt.ts`, `src/components/seller/SellerSepayManager.tsx`):**
   - Consolidated 2 separate `UPDATE` queries into **1 single 6-statement `env.DB.batch([...])` transaction**: (1) entry guard `balance >= payAmount AND fee_debt_core >= payAmount`, (2) debit `members.balance`, (3) reduce `seller_sepay_configs.fee_debt_core`, (4) insert `security_logs` primary key `sepay_paydebt_idem_<sha256_32>` storing `requested_amount_core` + `paid_core` + `remaining_debt_core` atomically, (5) post-guard asserting `>= 0` & `security_logs` row presence, (6) read final `fee_debt_core` inside the same batch (eliminating post-commit `500` errors).
   - Supports durable `Idempotency-Key` (zero new D1 migrations, keeping `81/81`), handles both parallel race paths (Stmt #1 `malformed JSON` & Stmt #4 `UNIQUE constraint`), returns `409 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH` on key reuse with different `amount_core`, returns `400 INVALID_AMOUNT` for non-positive/non-integer `amount_core`, blocks `daily_spend_limit <= 0` prior to Stage B replay, and wires `Idempotency-Key` + inline error display into `SellerSepayManager.tsx`.
3. **Closed LOW #2 — Single Source of Truth `TIER0_RESTRICTED_SCOPES` (`23/23`) (`src/shared/tier0Scopes.ts`, `functions/services/mission_service.ts`, `src/admin/modules/ApiKeysModule.tsx`):**
   - Extracted all 23 Tier-0 scopes (`16` canonical + `7` legacy aliases) into `src/shared/tier0Scopes.ts`, imported consistently across both Backend and Admin UI (`selectableApiScopes`, `handleCreateKey`, `handleOpenPermissionModal`, `handleSavePermissions`, adding `'ALL'` to `parseScopesList`), removing the local duplicate `TIER0_RESTRICTED_SCOPE_IDS`.
4. **Verified Results on SHA `a242eba` (Auto-Extracted From [`docs/release_metrics_a242eba.json`](release_metrics_a242eba.json)):**
   - **Cold-Context Adversarial Review (2 rounds — [`docs/cold_review_a242eba.md`](cold_review_a242eba.md)):** Closed all 7 findings (0 P0 / 3 P1 / 4 P2) and 5 LOW (total 12 findings) from Round 1 → Round 2 concluded **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.
   - **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json), `dirtyFiles = 0`, `8/8 PASS`, `0 skipped`):** `tscPass1 = 0`, **`tscPass2 = 1,568 <= 1,601` (`checkedChangedTsFiles = 9`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`)**, `check:rule10 = 0`, `check:i18n = 0` (`77/77`, `5,276/5,276`), **`leanMatchesDeployExact = true`** (`AdminApp-CqHbjlst.js = 251,888 B / 245.98 KiB < 600 KiB`, headroom `354.02 KiB`, `_worker.js = 7,855,768 B / 7.49 MiB`, `dist = 2,582 files / 75,294,235 B / 71.81 MiB`, manifest digest `55199d66d5784af7...`), **`npm test` `60/60` suites PASS (`288` `✅` + `22` `✓` = `310` pass markers, `0` failed; including `Suite #60 16/16 PASS` & `guardrails 8/8 PASS`)**, `cartRiskBrowser` PASS, `utf8LogGuard` PASS (`9/9` scratch, `112/112` deploy).
   - **Dual-Pages Deploy & Live Verification ([`docs/deploy_all_a242eba.log`](deploy_all_a242eba.log), [`docs/verify_pages_release_a242eba.log`](verify_pages_release_a242eba.log), [`docs/live_security_probes_a242eba.log`](live_security_probes_a242eba.log)):** `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `a3e7d583` (`91` files), Admin `00d803f2` (`91` files), `DEPLOY_ALL_EXIT=0`; `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=a242eba`, `shop_d1_ms: 9–24 ms`, `admin_d1_ms: 9–23 ms`); Live HTTP Security Probes `8/8 PASS` (`SHOP_X_BUILD_ID=a242eba`, `ADMIN_X_BUILD_ID=a242eba`, `LIVE_SECURITY_PROBES_EXIT=0`).

---

## 5. Addendum: Preventing Duplicate Ledger Rows on Manual SePay Credit (`48b8108` → `3cf75ed`, 08/12/2026)

1. **Read-Only Audit of `GD: 97104172` (Historical D1 Data Left Unmodified):**
   - Account `usr_1792759505915_tzfh` (`maingochuyen21@gmail.com`) **was NOT double-credited on real wallet balance** (`TX-MANUAL-97104172` and `tx_1794059441134` both recorded `27 → 2,027`; the subsequent `+70,000` entry started at the exact `balance_before = 2,027`).
   - The second row `tx_1794059441134` occurred because `adminDataService.creditSepayDepositManually()` created a local `tx_${Date.now()}` record and called `saveTransactions()` pushing back to `/api/sync` (`syncTransactionsToD1`), causing the `wallet_transactions` total deposit KPI to double-count `+2,000 Core` (`80,000` instead of actual `78,000 Core`).
2. **Anti-Regression Fixes (`src/admin/services/adminDataService.ts`, `functions/api/admin/sepay-credit.ts`, `scripts/tests/test_admin_and_user_api_rbac.ts`):**
   - `adminDataService.creditSepayDepositManually()`: issues a single same-origin `POST /api/admin/sepay-credit` (removed cross-origin fallback loop), fails closed on `!res.ok` / `!json || json.success !== true` / network errors; on success only updates local cache/UI using the canonical backend ID `TX-MANUAL-${canonicalBackendTxId}` and **never** calls `saveTransactions()` / `saveMembers()` / `saveSePayLogs()` back to `/api/sync`.
   - `functions/api/admin/sepay-credit.ts`: returns `walletTransactionId: TX-MANUAL-${transactionId}`, uses atomic 5-statement `env.DB.batch([stmtGuard, stmt1, stmt2, stmt3, stmtPostGuard])` (`INSERT ... ON CONFLICT(transaction_id) DO UPDATE ... WHERE status != 'SUCCESS'` + entry guard preventing duplicates across `TX-DEP-*` or purged `sepay_transactions` + `stmtPostGuard`), maps duplicates to HTTP `409 isDuplicate: true`, preserves `txId`/`description` alias fallbacks, and removes unused imports (`tsc = 0`).
   - Expanded **Suite `#60` Step 17** (`17/17 PASS`) covering Backend (`TX-DEP-*`, `UNMATCHED -> SUCCESS`, purged `sepay_transactions`), `syncTransactionsToD1` `ON CONFLICT(id)`, and runtime `adminDataService.creditSepayDepositManually()` with real `pine_auth_token` + strict `pine_admin_security_logs_v4` allowlist + `localStorage` invariants.
3. **Verified Results on SHA `3cf75ed` (Auto-Extracted From [`docs/release_metrics_3cf75ed.json`](release_metrics_3cf75ed.json)):**
   - **Cold-Context Adversarial Review (3 rounds — [`docs/cold_review_3cf75ed.md`](cold_review_3cf75ed.md)):** Closed all 4 findings (0 P0 / 1 P1 / 3 P2) and 1 LOW (total 5 findings) → Round 3 concluded **`SIGN_OFF: PASS (0 P0 / 0 P1 / 0 P2)`**.
   - **8-Gate Clean-Worktree ([`docs/release_verification_summary.json`](release_verification_summary.json), `dirtyFiles = 0`, `8/8 PASS`, `0 skipped`):** `tscPass1 = 0`, **`tscPass2 = 1,566 <= 1,601` (`delta = -35`, `checkedChangedTsFiles = 11`, `perFileDiffZeroPassed = true`, `perFileRegressions = []`)**, `check:rule10 = 0`, `check:i18n = 0` (`77/77`, `5,276/5,276`), **`leanMatchesDeployExact = true`** (`AdminApp-THoKuOHC.js = 252,846 B / 246.92 KiB < 600 KiB`, headroom `353.08 KiB`, `_worker.js = 7,856,994 B / 7.49 MiB`, `dist = 2,582 files / 75,296,419 B / 71.81 MiB`), **`npm test` `60/60` suites PASS (`289` `✅` + `22` `✓` = `311` pass markers, `0` failed; `Suite #60 17/17 PASS`)**, `cartRiskBrowser` PASS, `utf8LogGuard` PASS (`9/9` scratch, `114/114` deploy).
   - **Dual-Pages Deploy & Live Probes ([`docs/deploy_all_3cf75ed.log`](deploy_all_3cf75ed.log), [`docs/verify_pages_release_3cf75ed.log`](verify_pages_release_3cf75ed.log), [`docs/live_security_probes_3cf75ed.log`](live_security_probes_3cf75ed.log)):** `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true`, `D1_MIGRATE_VERIFY_EXIT=0` (`81/81`), Shop `4055c01b` (`91` files), Admin `d9f8eaed` (`91` files), `DEPLOY_ALL_EXIT=0`; `PRODUCTION_VERIFY_EXIT=0` (`X-Build-Id=3cf75ed`, `shop_d1_ms: 8–12 ms`, `admin_d1_ms: 8–10 ms`); Live HTTP Security Probes `8/8 PASS` (`SHOP_X_BUILD_ID=3cf75ed`, `ADMIN_X_BUILD_ID=3cf75ed`, `LIVE_SECURITY_PROBES_EXIT=0`).

---

## 6. Rollback Command

```bash
git revert --no-edit 3cf75ed 0a27129 c20f95e 48b8108
node scripts/run-release-verification.mjs --clean-worktree --export-dist dist --manifest-out .verified-dist-manifest.json
node scripts/deploy-all.mjs --use-verified-dist dist --manifest .verified-dist-manifest.json
```
