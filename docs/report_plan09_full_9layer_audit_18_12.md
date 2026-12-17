# PLAN-09 Release & Audit Report — Full-Repository 9-Layer Codebase Audit & Remediation

- **Date:** 2026-12-18
- **Repository:** `trduck19-netizen/47-web` (Universal Mall — `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`)
- **Plan Reference:** [`docs/plans/plan_09_full_codebase_9layer_audit_and_fix.md`](plans/plan_09_full_codebase_9layer_audit_and_fix.md) & [`docs/SHARED_PLANS.md`](SHARED_PLANS.md) (`PLAN-09`)
- **Full Evidence Ledger:** [`docs/audit_9layer_findings_plan09.md`](audit_9layer_findings_plan09.md)
- **Baseline Commit:** `3f44f50e` (synced from `origin/main` via fast-forward pull prior to remediation)
- **Remediation Commits:** Wave A `4e86347a` + Wave B `2c83f73d` (+ Phase 3 Docs/Report commit on `main`)
- **Execution Mode:** Autonomous Cloud Execution (`$0` paid Rule 15 bindings; `0` new npm packages; `0` new D1 migrations [`115/115`]; production deploy executed strictly via GitHub Actions CI upon pushing to `origin/main`)

---

## 1. Root Cause & 9-Layer Audit Findings Summary

Following rapid consecutive releases across `PLAN-04` through `PLAN-08` (Migrations `0113`–`0115`, Universal QR, MCP `2025-03-26`, Outbound Event Webhooks, 6-Language Telegram Bot Checkout Wizard, Dedicated `/san-pham/:id` SEO Product Pages, strict `0H` warranty controls, `AUTO_VAULT` initial codes, and Global Legal `v3.0`), a full-repository read-only 9-layer audit was executed across 5 parallel tracks (compiling SQL directly against `schema/d1_prod_schema.sql` in `node:sqlite`), followed by 3x adversarial critique verification on each remediation wave (`critic-wave-a` & `critic-wave-b`, both signing off `VERIFIED_CLEAN (3/3 rounds)`).

### 1.1. Findings Summary by Layer

| Layer | Domain Audited | Fixed in Wave A (`4e86347a`) | Fixed in Wave B (`2c83f73d`) | Upstream / Ops / Deferred | Key Root Causes Remediated |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **L1** | Static Types, React Hooks & Silent `catch` | `10` (`F-L1-01..10`) | `1` partial (`F-L1-11`) | `0` | Removed fail-open `.catch(() => null)` D1 swallows on `seller_parent_orders`, `sqlite_master` (`hasSqliteTableStrict`), store API owner/rate-limit, atomic ms `ip_rate_limits`, MCP trust eval, `pay-core`, atomic voucher release, bundle/R2 guards, `AUTO_VAULT` variant stock guard, and atomic HITL product updates. |
| **L2** | D1 Schema (`0113..0115`) & `db.batch()` Atomicity | `3` (`F-L2-01..02`, `F-L2-06`) | `0` | `1` P3 (`F-L2-10`) | Fixed `mcp_buyer_routes` bundle field mismatches (`q.units`/`q.quote_id`/`allocated_*`) + atomic quote conversion, removed phantom `seller_codes.reserved_at` in Discord bot release batch, and chunked Seller MCP vault push (`<= 200` total, `<= 100`/batch). |
| **L3** | Edge Security, Auth/RBAC, Webhooks, SSRF & MCP | `12` (`F-L3-01..11`, `F-L3-14`) | `0` | `2` P3 (`F-L3-12..13`) | Eliminated Thai Slip PromptPay tail-4 receiver spoofing (`verifyThaiSlipReceiver` full-digit/mask match), enforced terminal status checks on `ECPAY_VA`/`TPAY`/`HITPAY`, hardened Seller MCP scopes + `DELIVERED` CAS + product moderation/MAP parity, fixed Buyer MCP multi-qty/self-purchase/pending cap/trial trust guards, removed pre-auth webhook state oracles & HTTP `500` error leaks, preserved `STRIPE_ALIPAY`/`ANTOM` currency, capped `affiliate-postback` body before D1, and hardened `ssrf_service`. |
| **L4** | Core Business Logic & Edge Cases | `4` (`F-L4-01..03`, partial `F-L4-05`) | `1` (`F-L4-04`) | `0` | Unified post-refund plaintext code wiping & `digital_file_grants` revocation across 12 files, preserved strict `warranty_hours = 0` across 11 backend paths, fixed Telegram wizard `UNDERPAID`/cancel session cleanup + `REMOTE_MCP` stock restore + safe HTML chunking + `r:` `dl:`/multi-qty rendering, and fixed `platformWalletEnabled=false` currency formatting across 7 UI components. |
| **L5** | 6-Language i18n & English-First Codebase | `0` | `5` (`F-L5-01..05`) | `1` P3 (`F-L5-06`) | Added symmetric `common.refresh` (6 root locales) and `sellerApiKeysExt.expandConfigBtn` (6 seller packs), passed `{ error }` interpolation in `HomepageSectionsModule`, replaced residual buyer-facing `"Code Vault"` labels with `"Order History"`, and localized `aria-label`s. |
| **L6** | UI/UX, Responsive (`1366x768`/`390x844`), Light/Dark & A11y | `0` | `8` (`F-L6-02..09`) | `1` P3 (`F-L6-10`) | Added mobile sticky safe-area offset, `inert` + `visibility: hidden` on closed `CinematicAuthShell` drawer, restricted `/game_icons/<slug>.webp` fallback synthesis to 3 exempt commercial slugs, fixed numeric `0` JSX leaks, fixed page-mode auth focus restoration, added `useModalEscape` to 6 Seller modals, fixed mobile `390px` layout defects, and standardized 11 Admin tables (`MissionsModule`, `EmailNotificationModule`, `FirstPurchaseModule`, `VirtualLayerAnalytics`) to Rule 9 `table-fixed w-full` (`100%`) with explicit Light/Dark contrast. |
| **L7** | Performance, Lean Budgets & Edge Caching | `0` | `9` (`F-L7-01..09`) | `1` P3 (`F-L7-10`) | Replaced `SELECT *` gateway queries with non-secret boolean projections on primary & chunked (`<= 50`) affiliate suppliers, added `LIMIT 200` + `'LAK'` (`exponent: 0`), fixed `GET /api/products` paused filter/real stock, bumped catalog epoch on Admin UQR mutations, added canonical routes to `isDynamicShellPath` + Block 2 `seoCacheQs` + `HEAD` fallback, stripped `Vary` before `caches.default.put()` on `/api/sync` & `agent_protocol_routes`, and added epoch key to `sitemap_routes`. |
| **L8** | SEO, Routes & Global Legal Policy Compliance | `0` | `7` (`F-L8-01..07`) | `0` | Aligned `terms-config`/`terms-acceptance` fallback to Global Legal `v3.0` (`2026-12-17`), synced SPA product SEO & canonical share URLs, aligned reciprocal `/product/:id` <-> `/{lang}/san-pham/:id` & `/features` <-> `/vi/tinh-nang-san` hreflang (hoisted above `isViPath` catch-all), leaned `public/sitemap.xml`, added `zh`/`th`/`lo`/`ru` policy labels & fixed offline HTML canonicals, guarded `%ZZ` URL decode (`400`), updated `/llms.txt` (`9` standards / `22` currencies) & `/.well-known/ucp` (`universal_qr`), and added `noindex, follow` + dynamic `og:image:type` on unresolved product pages. |
| **L9** | Dependencies, CI Workflow & Guardrails | `0` | `5` (`F-L9-02..05`, partial `F-L9-06`) | `1` upstream (`F-L9-01`), `1` OPS (`F-L9-EXT-01`) | Expanded `check-release-report-integrity.mjs` (`report_*.md`), hardened `check-rule10-secrets.cjs` (broadened patterns, anchored placeholder exemption, masked stdout), added 3-attempt CI smoke retries + per-hop header counters, added NFC normalization in `check-no-vietnamese.mjs`, extended `check-legal-neutrality.mjs` to `terms-config.ts` & Telegram bot packs, and cleared all 3 prod `npm audit --omit=dev` advisories via semver-safe `@capacitor/cli@8.7.1` lockfile update (zero `--force`). |

### 1.2. Independent 3x Adversarial Critique Sign-Offs

- **Wave A (`critic-wave-a`, 3/3 rounds -> `WAVE_A_VERIFIED_CLEAN`):** Caught and verified closure of 7 subtle Wave A edge cases (including `PAYING_CORE` batch entry guard in `seller_gateway_shared.ts`, `hasSqliteTableStrict` propagation, `r:` Telegram `dl:` button wiring, and SePay zero-hour warranty snapshot fallback).
- **Wave B (`critic-wave-b`, 3/3 rounds -> `WAVE_B_VERIFIED_CLEAN`):** Caught and verified closure of 7 subtle Wave B edge cases (`D1` primary-seller `SELECT *` projection, `D2` `Vary: Accept` strip on `putEdgeCache`, `D3` `/features` <-> `/vi/tinh-nang-san` catch-all precedence, `D4` remaining `Core` labels in `WishlistDrawerModal` & `SellerCenterView`, `D5` 5 secondary Admin tables in `FirstPurchaseModule` & `MissionsModule`, `D6` strict non-tautological Suite `#131` T8 assertions, and `D7` anchored `SAFE_PLACEHOLDER_RE` + root-only `scratch/` skip in `check-rule10-secrets.cjs`).

---

## 2. Modified Files

### 2.1. Wave A (`4e86347a` — `56` files changed, `+3,189 / -603`)
- **Backend API & Webhooks (`18` files):** `functions/api/auth/me.ts`, `functions/api/my-seller-orders.ts`, `functions/api/orders/status.ts`, `functions/api/products/[id].ts`, `functions/api/seller-orders/[id]/dispute.ts`, `functions/api/seller-orders/multi/[id]/pay-core.ts`, `functions/api/seller-orders/multi/[id]/verify-sepay.ts`, `functions/api/seller-orders/multi/[id]/x402-verify.ts`, `functions/api/seller/disputes/index.ts`, `functions/api/seller/orders/[id].ts`, `functions/api/seller/products/index.ts`, `functions/api/seller/sepay/transactions.ts`, `functions/api/webhooks/affiliate-postback.ts`, `functions/api/webhooks/alipay/seller/[sellerId].ts`, `functions/api/webhooks/crypto/seller/[sellerId].ts`, `functions/api/webhooks/deal-hunter/[provider].ts`, `functions/api/webhooks/momo/seller/[sellerId].ts`, `functions/api/webhooks/qr/[slug]/seller/[sellerId].ts`, `functions/api/webhooks/sepay.ts`, `functions/api/webhooks/sepay/seller/[sellerId].ts`.
- **Backend MCP Routes & Services (`27` files):** `functions/routes/mcp_buyer_routes.ts`, `functions/routes/mcp_seller_routes.ts`, `functions/services/agent_hitl_service.ts`, `functions/services/ai_tools_service.ts`, `functions/services/contract_sla_service.ts`, `functions/services/d1_core_commerce_service.ts`, `functions/services/digital_bundle_service.ts`, `functions/services/escrow_service.ts`, `functions/services/gemini_ai_service.ts`, `functions/services/mcp_rpc_service.ts`, `functions/services/r2_digital_delivery_service.ts`, `functions/services/seller_alipay_service.ts`, `functions/services/seller_crypto_service.ts`, `functions/services/seller_discord_bot_service.ts`, `functions/services/seller_event_webhook_service.ts`, `functions/services/seller_gateway_shared.ts`, `functions/services/seller_momo_service.ts`, `functions/services/seller_sepay_service.ts`, `functions/services/seller_telegram_bot_service.ts`, `functions/services/seller_universal_qr_service.ts`, `functions/services/ssrf_service.ts`, `functions/services/store_api_service.ts`, `functions/services/supplier_connector_service.ts`, `functions/services/telegram_bot_checkout_wizard.ts`, `functions/services/telegram_bot_i18n.ts`, `functions/services/voucher_helper.ts`.
- **Frontend, Tests, Package & Ledger (`9` files):** `src/components/MyReceivedCodesModal.tsx`, `package.json` (`test:plan09-audit` registration), `docs/audit_9layer_findings_plan09.md`, `scripts/tests/test_plan09_full_audit_remediation.ts` (Suite `#131`), `scripts/tests/test_ch2_mcp_ucp_trust_gate.ts`, `scripts/tests/test_ch7_5_seller_pro_saas.ts`, `scripts/tests/test_pre_activation_p1_gateways_and_config.ts`, `scripts/tests/test_seller_crypto_and_alipay_gateways.ts`, `scripts/tests/test_seller_momo_phase1.ts`, `scripts/tests/test_universal_qr_payment_core_v1.ts`.

### 2.2. Wave B (`2c83f73d` — `74` files changed, `+2,003 / -5,949`)
- **Backend Edge, API, Routes & Services (`13` files):** `functions/_worker.ts`, `functions/api/admin/seller-qr-gateways/index.ts`, `functions/api/legal/terms-acceptance.ts`, `functions/api/legal/terms-config.ts`, `functions/api/products/index.ts`, `functions/api/stores/[slug]/index.ts`, `functions/api/stores/[slug]/products.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/routes/seo_entity_resolvers.ts`, `functions/routes/sitemap_routes.ts`, `functions/services/ai_knowledge_service.ts`, `functions/services/cache_service.ts`, `functions/services/d1_service.ts`.
- **Frontend Storefront, Seller, Admin & Legal Data (`35` files):** `src/App.tsx`, `src/hooks/useAppRouteAndProductActions.ts`, `src/utils/appRoutingHelpers.ts`, `src/utils/safeImageUrl.ts`, `src/components/MyReceivedCodesModal.tsx`, `src/components/ProductDetailModal.tsx`, `src/components/UserAiKeysManager.tsx`, `src/components/auth/CinematicAuthShell.tsx`, `src/components/auth/cinematicAuth.css`, `src/components/chat/ChatThreadPane.tsx`, `src/components/chat/ConversationContextPanel.tsx`, `src/components/digital/OfferComparePanel.tsx`, `src/components/mall/UniversalMallView.tsx`, `src/components/product/ProductSellerTrustCard.tsx`, `src/components/seller/SellerCenterView.tsx`, `src/components/seller/SellerDailyBillingManager.tsx`, `src/components/seller/SellerEventWebhookCard.tsx`, `src/components/seller/SellerProductEditorModal.tsx`, `src/components/seller/SellerRemoteMcpCard.tsx`, `src/components/seller/SellerVouchersManager.tsx`, `src/components/seo/LanguageSeoHead.tsx`, `src/components/shared/UserAiApprovalsCard.tsx`, `src/components/wishlist/WishlistDrawerModal.tsx`, `src/admin/components/AdminTopbar.tsx`, `src/admin/components/VirtualLayerAnalytics.tsx`, `src/admin/components/ui/PackageManagerSection.tsx`, `src/admin/modules/EmailNotificationModule.tsx`, `src/admin/modules/EventSchedulerModule.tsx`, `src/admin/modules/FirstPurchaseModule.tsx`, `src/admin/modules/HomepageSectionsModule.tsx`, `src/admin/modules/MissionsModule.tsx`, `src/data/commercePoliciesData.ts`, `src/data/legalTypes.ts`, `src/data/supportCenterData.ts`, `src/data/termsOfServiceData.ts`.
- **6-Language Locales & Packs (`12` files):** `src/locales/{en,vi,zh,th,lo,ru}.json`, `src/locales/packs/seller-{en,vi,zh,th,lo,ru}.json`.
- **CI, Guardrails, Lockfile, Sitemap & Tests (`14` files):** `.github/workflows/ci-deploy-pages.yml`, `package-lock.json`, `public/sitemap.xml`, `scripts/check-legal-neutrality.mjs`, `scripts/check-no-vietnamese.mjs`, `scripts/check-release-report-integrity.mjs`, `scripts/check-rule10-secrets.cjs`, `scripts/tsc-baseline.json`, `scripts/tests/test_plan09_full_audit_remediation.ts`, `scripts/tests/test_footer_and_policy_pages.ts`, `scripts/tests/test_plan08_product_sales_page_and_seller_controls.ts`, `scripts/tests/test_platform_wallet_kill_switch_and_golive.ts`, `scripts/tests/test_post_dc76f1f_8_fixes.ts`, `scripts/tests/test_worker_app_modularization_and_readme.ts`.

### 2.3. Phase 3 Documentation, Ledger & Memory Rotation (`7` files)
- `docs/audit_9layer_findings_plan09.md`, `docs/report_plan09_full_9layer_audit_18_12.md`, `docs/SHARED_PLANS.md`, `CHANGELOG.md`, `docs/archive/CHANGELOG_ARCHIVE_2026.md`, `KNOWN_ISSUES.md`, `docs/archive/KNOWN_ISSUES_ARCHIVE_2026.md`.

---

## 3. Tests, Automated Gates & Multi-Method Verification Executed

1. **Regression Suite `#131` (`scripts/tests/test_plan09_full_audit_remediation.ts`, backed by `schema/d1_prod_schema.sql`):**
   - `T1`: Thai Slip PromptPay full-digit/mask rejection + non-terminal `HITPAY`/`ECPAY_VA`/`TPAY` webhook fail-closed checks.
   - `T2`: Pre-auth locked webhook `401` without `admin_lock_reason` leak + `ssrf_service` FQDN trailing-dot/userinfo/metadata blocking.
   - `T3`: Seller MCP least-privilege scopes (`PRODUCTS`/`CODES`/`ORDERS`), `DELIVERED` + CAS, `<= 200` chunked vault push, moderation/MAP/expiration guards, and `warranty_hours = 0`.
   - `T4`: Buyer MCP multi-qty split, bundle quote real fields (`q.units`/`q.quote_id`/`allocated_*`) & atomic conversion, trial trust/scope guards, and Discord real-schema hold release without `reserved_at`.
   - `T5`: Atomic post-refund wiping of `delivered_code`/`replacement_code` + `digital_file_grants` revocation + `auth/me`, `orders/status`, `my-seller-orders`, and R2 download guards.
   - `T6`: Strict `warranty_hours = 0` across 11 paths, Telegram safe HTML chunking, webhook circuit reset, `REMOTE_MCP` stock restore, and fail-closed D1 error propagation.
   - `T7`: SePay `PAYING_CORE` batch entry guard, Telegram `r:` `dl:` button rendering for `R2_FILE`, and SePay `0H` warranty without snapshot.
   - `T8`: Wave B non-secret SQL-spy gateway projection, `LAK` zero-decimal exponent, `GET /api/products` paused/physical stock, `v3.0` legal fallback, reciprocal `/features` <-> `/vi/tinh-nang-san` & `/product/:id` <-> `/vi/san-pham/:id` hreflang, `noindex, follow` on unresolved products, `putEdgeCache` `Vary` strip, `/gian-hang/%ZZ/llms.txt` `400`, UCP `universal_qr`, and `safeGameIconUrl` 3-slug restriction.
2. **Full Repository Smart Test Suite:** `node scripts/run-smart-tests.mjs --all --quiet --no-fail-fast` on clean commit `2c83f73d` (`132/132` suites PASS, `failed=0`, `elapsedMs=385407`).
3. **All Automated Security, i18n, Neutrality, TypeScript, Build & Lean Gates:**
   - `npm run tsc:ratchet -- --verify-only`
   - `npm run check:guardrails`
   - `npm run check:no-vietnamese`
   - `npm run check:legal-neutrality`
   - `npm run check:i18n`
   - `npm run check:locale-parity`
   - `npm run check:hooks`
   - `npm run check:rule10`
   - `npm run check:report-integrity`
   - `npm run check:utf8-logs`
   - `npm audit --omit=dev`
   - `npm run build -- --require-clean` & `npm run check:lean`
4. **Pre-Deploy Multi-Method Local Visual QA (`vite preview` serving `2c83f73d` `dist/`):**
   - **Method 1 — Headless Chrome `158.0.8127.36` CDP Script (`visual_qa_local.mjs`):** Checked 8 routes (`/`, `/vi/`, `/en/`, `/features`, `/vi/tinh-nang-san`, `/vi/san-pham-cam-ban`, `/en/dieu-khoan`, `/login`) across Desktop `1366x768` & Mobile `390x844` (`16/16` PASS) plus interactive Light/Dark toggle + F5 persistence (`light -> dark -> F5 -> dark`).
   - **Method 2 — Independent `/browser` Subagent (`Model: flash`, host-verified via `BROWSER_HOST_FACTS`, `visited_origins: http://127.0.0.1:4173`, `blocked_origins: none`):** Visually inspected 6 routes across Desktop `1366x768` & Mobile `390x844` (`12/12` PASS: `0` JS errors, `0` broken visible images, `0px` horizontal overflow, `/vi/san-pham-cam-ban` correctly renders Article 09 Prohibited Goods rather than a product page, `/en/dieu-khoan` displays Global Legal `v3.0`, `/features` role filters work interactively, `/login` ECHOID transparent dark navbar has crisp contrast).

---

## 4. Observed Results & Transparent Cloud vs PC Verification Scope

### 4.1. Baseline (`3f44f50e`) vs Post-Fix (`2c83f73d`) Metrics

| Verification Gate | Baseline (`3f44f50e`) | Post-Fix (`2c83f73d`) | Status |
| :--- | :--- | :--- | :---: |
| `tsc:ratchet` (Pass 1 / Pass 2) | `0` / `522 <= 524` (`102` debt files) | **`0` / `519 <= 519`** (`101` debt files, `perFileDiffZeroPassed=true`) | **PASS (`-5`)** |
| `npm audit --omit=dev` | `3` vulns (`1 low, 1 high, 1 critical`) | **`0 vulnerabilities`** (semver-safe, zero `--force`) | **PASS** |
| Full Test Suite (`run-smart-tests`) | `131/131` PASS (`354.3s`) | **`132/132` PASS (`failed=0`, `385.4s`)** | **PASS** |
| Suite `#131` (`test:plan09-audit`) | N/A | **`8/8` PASS** | **PASS** |
| `check:no-vietnamese` | `0` violations (`2,086` files) | **`0` violations** (`2,088` files, NFC, `8` VI packs) | **PASS** |
| `check:legal-neutrality` | `0` violations (`65` files) | **`0` violations** (`72` files, incl. `terms-config.ts` & TG packs) | **PASS** |
| `check:i18n` & `check:locale-parity` | `0/0` & `0` drift | **`0/0`** (`175` in-scope / `203` sitewide) & **`0` drift** | **PASS** |
| `check:hooks` & `check:rule10` | `0` & `0` | **`0`** & **`TOTAL_VIOLATIONS=0`** (broadened patterns) | **PASS** |
| `check:report-integrity` & `check:utf8-logs` | `PASS (114)` & `PASS` | **`PASS (118)`** & **`PASS`** | **PASS** |
| `check:guardrails` | `PASS` (`20/20`, `151/350`) | **`PASS`** (`20/20`, `<= 160/350`) | **PASS** |
| `check:lean` & Build Budgets | `9/9 PASS` (`AdminApp=224.08 KiB`, `_worker.js=6.10 MiB`, `dist=21.42 MiB`) | **`9/9 PASS`** (`AdminApp=224.14 KiB`, `_worker.js=6.14 MiB`, `th=553.04 KiB`, `dist=21.30 MiB`) | **PASS** |
| Local Visual QA (Chrome 158 + `/browser`) | N/A | **Chrome 158 `16/16` + Theme F5 PASS; `/browser` `12/12` PASS** | **PASS** |

### 4.2. Honest Verification Scope Matrix (Cloud vs PC)

| Verification Surface | Verified on Cloud? | Exact Scope & Transparent Notes |
| :--- | :---: | :--- |
| Automated Gates, D1 Schema SQLite Tests (`132/132`), Build & Lean | **YES (100%)** | Executed directly in Linux Cloud VM against real `schema/d1_prod_schema.sql` and production Vite/esbuild bundle. |
| Public Storefront UI (Desktop `1366x768` & Mobile `390x844`) | **YES (Local + Post-CI Live)** | Verified pre-deploy on `vite preview` via BOTH Headless Chrome 158 CDP (`16/16` + F5) and `/browser` subagent (`12/12`), and re-verified on live `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev/admin` after GitHub Actions CI deploy (see Section 7 below). |
| GitHub Actions CI Test, D1 Migrate-Verify & Cloudflare Pages Deploy | **YES (Automated CI)** | Triggered automatically on `git push origin main` (never invoked `deploy-all.mjs` or `wrangler --remote` locally on Cloud). Run ID & live `X-Build-Id` appended in Section 7 after CI completes. |
| Authenticated Admin Portal (`MissionsModule`, `EmailNotificationModule`, `FirstPurchaseModule`, `VirtualLayerAnalytics`) & Authenticated Seller Portal Tabs | **Unit/Static Verified; Live Authenticated Browser Requires PC** | Covered by static/unit assertions, Rule 9 `table-fixed w-full` (`100%`) column-sum verification, Light/Dark class audits, and `tsc:ratchet`; interactive login inside remote Cloud browser sandbox is unavailable (`remote_browser_limitations`), so spot-checking logged-in Admin/Seller tabs on a local PC browser is recommended during routine ops review. |
| External Ops Secret `F-L9-EXT-01` (`CRON_SECRET`) | **External Owner Action** | Requires adding `CRON_SECRET` (`>= 16` chars matching Cloudflare secret) under GitHub Repository Settings -> Actions Secrets for `Daily Billing Sweep Cron`. |

---

## 5. Commit IDs

1. **Upstream Base Rebase Target:** `1ec8a2cc` (synced from `origin/main` above baseline `3f44f50e`, preserving `40fee0c6` + `5d81244b` Global Legal `v3.0`)
2. **Commit #1 — Wave A (Security, D1, Logic & Suite `#131`):** `4e86347a` — `fix(audit): remediate PLAN-09 Wave A security, D1, and logic findings + Suite #131`
3. **Commit #2 — Wave B (Perf, SEO, i18n, UI, Guardrails & Audit 0 Vulns):** `2c83f73d` — `fix(audit): remediate PLAN-09 Wave B perf, SEO, i18n, UI, and guardrail findings`
4. **Commit #3 — Phase 3 Report, Ledger, Changelog & Memory Rotation:** `3807dc74` — `docs(audit): publish PLAN-09 9-layer audit report, changelog, and memory updates`
5. **Commit #4 — Guardrail RC-4 Nested Log Fix & Rebased TS Baseline Sync (Deployed SHA):** `1b3c4044` — `chore(guardrails): support nested visual_evidence logs in RC-4 and sync rebased tsc baselineSha`
6. **Commit #5 — Docs-Only Post-Deploy Live Evidence Appendix:** Published immediately above `1b3c4044` (`docs/live_plan09_probes_1b3c4044.log`, `docs/report_plan09_full_9layer_audit_18_12.md`, `CHANGELOG.md`; docs-only push skips redundant Pages redeploy per `paths-ignore`).

---

## 6. Rollback Commands (Safe & Non-Destructive)

Zero D1 schema migrations were introduced (`115/115` unchanged), so rollback is cleanly code-only via non-destructive `git revert` (never `git reset --hard` or `git push --force`):

```bash
# Roll back Wave B + guardrail sync only (preserves Wave A security/D1/logic fixes):
git revert --no-edit 1b3c4044 2c83f73d
git push origin main

# Roll back full PLAN-09 code changes (Wave B + Wave A) in reverse chronological order:
git revert --no-edit 1b3c4044 2c83f73d 4e86347a
git push origin main
```

---

## 7. Post-Push CI Deploy & Live Production Verification Appendix

### 7.1. GitHub Actions CI/CD Auto-Deploy (`CI Test & Deploy Cloudflare Pages`)
- **Workflow Run:** [`#50177555045`](https://github.com/trduck19-netizen/47-web/actions/runs/50177555045) — **`completed / success` (Attempt 1)** on deployed commit **`1b3c4044`**.
- **Job 1 (`Test & Clean Build`, `22:53:53Z -> 22:59:10Z`, `5m17s`):** Passed Rule 10 secret scan (`0`), i18n / English-first / legal-neutrality / locale-parity / UTF-8 log / RC-4 report-integrity / pre-commit guardrails, TypeScript Auto-Ratchet (`519`, `perFileDiffZeroPassed=true`), Clean Build + Lean Guard (`9/9`), and full regression suite (`132/132` PASS).
- **Job 2 (`Deploy Cloudflare Pages & Verify X-Build-Id`, `22:59:13Z -> 23:00:23Z`, `1m10s`):** Passed D1 Schema Verify (`47webdanganh`, `115/115`), Queue Consumer Worker & D1 Billing Guard Worker deploys + `/health` check, `universal-mall-shop` & `admin-universal-mall` Cloudflare Pages deployments, and live `X-Build-Id` + HTML Security Headers + Read-Only API checks (`Auto-Rollback` skipped).

### 7.2. Live Production Endpoint Probes (`13/13 PASS`)
- **Committed UTF-8 Evidence Log:** [`docs/live_plan09_probes_1b3c4044.log`](live_plan09_probes_1b3c4044.log) (`PROBES_PASSED=13/13`, `PROBES_FAILED=0`, `LIVE_PLAN09_PROBES_EXIT=0`, `SHOP_X_BUILD_ID=1b3c4044`, `ADMIN_X_BUILD_ID=1b3c4044`):
  - `shop_health_x_build_id` (`HTTP 200`, `X-Build-Id=1b3c4044`, `d1_ms=200`) & `admin_health_x_build_id` (`HTTP 200`, `X-Build-Id=1b3c4044`, `d1_ms=190`)
  - `legal_terms_config_v3` (`HTTP 200`, `version=v3.0`, `effectiveDate=2026-12-17`)
  - `llms_txt_9_standards_22_currencies` (`HTTP 200`, `7,547 B`, includes `LOCAL_LAOQR` & `22` currencies) & `ucp_declares_universal_qr` (`HTTP 200`, `2,633 B`, declares `universal_qr`)
  - `canonical_unprefixed_head_200` (`HEAD /features=200`, `HEAD /store=200`)
  - `malformed_slug_llms_returns_400` (`/gian-hang/%ZZ/llms.txt` -> `HTTP 400`, zero HTTP `500`)
  - `unresolved_product_noindex_single_tag` (`/product/nonexistent_plan09_verify_sku` -> `HTTP 200`, single `<meta name="robots" content="noindex, follow">`)
  - `live_product_reciprocal_hreflang_and_jsonld` (`/product/sprod_1795767321621_14zva` <-> `/vi/san-pham/sprod_1795767321621_14zva`, 7-tag reciprocal hreflang + `"@type": "Product"` JSON-LD)
  - `reciprocal_features_hreflang` (`/features` <-> `/vi/tinh-nang-san`, both `HTTP 200`, reciprocal hreflang verified)
  - `sitemap_canonical_and_lastmod_2026_12_17` (`HTTP 200`, `15,658 B`, `lastmod=2026-12-17`, zero legacy `/store?pkg=` links)
  - `public_products_api_no_paused` (`HTTP 200`, `3` live products, `0` paused leaked)
  - `webhook_unauth_fail_closed_no_lock_leak` (unauthenticated QR webhook `POST` returns `404`, zero `admin_lock_reason` leak)

### 7.3. Live Production Multi-Viewport `/browser` Visual QA (`9/9 Route Flows PASS`)
- **Host-Verified Origins (`BROWSER_HOST_FACTS`):** `https://universal-mall-shop.pages.dev`, `https://admin-universal-mall.pages.dev` (`blocked_origins: none`).
- **Observed Live Results across Desktop `1366x768` & Mobile `390x844` (`0` console errors, `0` broken visible images, `0px` horizontal overflow across all 9 live flows):**
  1. `https://universal-mall-shop.pages.dev/` (EN default) & `/vi/` (VI): `HTTP 200`, 3 live D1 products loaded cleanly, `6/6` visible images OK, `0px` overflow.
  2. `/features` & `/vi/tinh-nang-san`: `HTTP 200`, 15 feature cards + all interactive role filters (`All (15)`, `Buyers (4)`, `Sellers (4)`, `AI & MCP (4)`, `Security & Payments (3)`) verified in both EN and VI.
  3. `/en/dieu-khoan`: `HTTP 200`, live `/api/legal/terms-config` (`v3.0`, `2026-12-17`), 22 articles rendered cleanly with zero overlap.
  4. `/vi/san-pham-cam-ban`: `HTTP 200`, resolved cleanly to `/vi/dieu-khoan#san-pham-cam-ban` with Article 09 Prohibited Goods expanded (zero product-detail hijack).
  5. `/login` & `https://admin-universal-mall.pages.dev/admin`: ECHOID transparent dark navbar crisp contrast, zero mid-word breaks (`AUTHENTICATE & ACCESS / CONSOLE`), `0px` overflow on both Desktop and Mobile.
  6. Live Product Detail Click + `F5` Reload (`sprod_1795767321621_14zva`): opened cleanly, `9/9` visible images OK, `F5` persisted route and reopened Product Detail cleanly with `0` console errors.

