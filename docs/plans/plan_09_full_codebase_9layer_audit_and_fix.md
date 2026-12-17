# PLAN-09: Full-Repository 9-Layer Code Audit & Remediation (Autonomous Cloud Execution)

> **Status:** `[ ] READY_TO_RUN`
> **Target Environment:** **Antigravity Cloud (GitHub-connected workspace)** or PC
> **Estimated Duration:** `45-75 minutes` (Phase 0 Baseline -> Phase 1 9-Layer Read-Only Audit -> Phase 2 Atomic Fix Waves A & B + Suite `#131` -> Phase 3 Full Gates, Report & Push to `main`)
> **Recommended Model / Workflow:** High model + `/goal` for uninterrupted end-to-end verification and remediation.
> **Language Guardrail (Rule 12):** Every modified code file, test, commit message, and `docs/` report MUST remain `100%` English (`npm run check:no-vietnamese` = `0`); accented Vietnamese is permitted strictly inside the allowlisted VI locale files in `scripts/check-no-vietnamese.mjs`.

---

## 1. Pre-Locked Auto-Grill Decisions Table (Recommended)

| Decision Area | Locked Choice (`Recommended`) | Rationale |
| :--- | :--- | :--- |
| **Audit Coverage** | Execute all **9 codebase layers** across the entire `47-web` repository (`HEAD = 9ed88fb4`), with special scrutiny on recently shipped `PLAN-04..PLAN-08` code & Migrations `0113..0115` | Ensures both core marketplace infrastructure and newly added features (MCP `2025-03-26`, Outbound Webhooks, 6-lang Telegram Bot, `/san-pham/:id`, auto-vault code enforcement) are defect-free. |
| **Evidence-First Fix Policy** | **Audit & prove first (`file:line` + concrete repro), then fix ONLY verified bugs:** fix `100%` of **`P0` (Critical)** and **`P1` (High)**, fix all safe **`P2` (Medium)**, log **`P3` (Low / large refactors)** as deferred | Prevents speculative mass refactors that break any of the `128+` passing regression suites. |
| **Cloud Deployment Path** | **Do NOT run `node scripts/deploy-all.mjs` or `wrangler --remote` inside Antigravity Cloud.** Push verified green commits to `origin/main` so **GitHub Actions (`.github/workflows/ci-deploy-pages.yml`)** automatically executes tests, D1 migration checks, Cloudflare Pages deployment, and live `X-Build-Id` probes | Uses the already-verified green CI/CD pipeline (`42be63ea+`) without failing on missing local Wrangler OAuth sessions inside Cloud containers. |
| **Layer 6 Visual / Browser QA on Cloud** | Run automated DOM/CSS/A11y/Tailwind static audits + headless Chromium against local `vite preview` if available in the Cloud container; if no headless browser exists, **explicitly document verified scope vs manual PC browser check needed** | Strictly honors `GEMINI.md` Rule 1 (**No Silent Skips**) and `AGENTS.md` Rule 14.5 (**Scoped Precision**). |
| **Dependency Vulnerability Handling** | Run `npm audit --omit=dev` (read-only); apply only safe non-breaking patch/minor upgrades if a real production High/Critical CVE exists. **NEVER run `npm audit fix --force`** | Protects Vite/React/Wrangler build stability. |

---

## 2. Measurable Baseline (`HEAD = 9ed88fb4`, Live Production Healthy)

- **Live `/api/health`:** `build_id = 9ed88fb4`, `d1_ok = true` (`7ms`), `kv_ok = true` (`3ms`).
- **TypeScript Ratchet Baseline (`scripts/tsc-baseline.json`):** `maxTotalErrors = 524` across `102` files (`perFileDiffZeroPassed = true` required on all modified files; `0` TS errors on any new files).
- **Regression Suites (`scripts/tests/test_*.ts`):** `128` test files.
- **D1 Migrations (`functions/migrations/*.sql`):** `46` SQL files (`0001..0115`), live schema SSOT at `schema/d1_prod_schema.sql`.
- **Edge Worker Bundle (`dist/_worker.js`):** `6,248.1 KB` (`6.10 MiB`) raw / `1,636.7 KB` (`1.60 MiB`) gzip (monitoring warn: `8.20 MiB`, hard cap: `10.00 MiB`).

---

## 3. Definition of Done (DoD) & Non-Goals

### Measurable DoD
1. **Complete 9-Layer Findings Ledger (`docs/audit_9layer_findings_plan09.md`):** Every confirmed finding records `ID`, `Layer (1..9)`, `Severity (P0/P1/P2/P3)`, exact `file:line`, reproduction/exploit path, and final status (`FIXED` or `DEFERRED`).
2. **All `P0` & `P1` Defects + Safe `P2` Defects Fixed & Regression-Locked:**
   - Every fixed `P0/P1` issue has a concrete regression test in new **Suite `#131`** (`scripts/tests/test_plan09_full_audit_remediation.ts`) using real D1 DDL from `schema/d1_prod_schema.sql` (`scripts/lib/d1-schema-test-helper.mjs`).
3. **100% Automated Gates Pass Cleanly:**
   - `npm run check:no-vietnamese` (`0` violations)
   - `npm run check:i18n` (`0/0`)
   - `npm run check:locale-parity` (`0`)
   - `npm run check:hooks` (`0`)
   - `npm run check:rule10` (`TOTAL_VIOLATIONS=0`)
   - `npm run check:lean` (`PASS`, `dist/_worker.js` within budget)
   - `npm run tsc:ratchet` (`totalErrors <= 524`, `perFileDiffZeroPassed = true`)
   - `npm test` (`100%` suites PASS including Suite `#131`)
   - `npm run build` (`exit 0`)
   - `npm run check:guardrails` (`PASS`)
4. **Clean Documentation, Status Sync & Push to `main`:**
   - Export concise 6-item English report at `docs/report_plan09_full_9layer_audit_<dd_mm>.md` (extract numbers directly from logs; zero manual guesses).
   - Keep `CHANGELOG.md <= 20` active entries and `KNOWN_ISSUES.md <= 20` active entries (`<= 350` lines).
   - Mark `PLAN-09` `[x] COMPLETED` with verified commit SHAs in `docs/SHARED_PLANS.md`.
   - Push to `origin/main` so GitHub Actions CI automatically tests, verifies D1 migrations, deploys both Cloudflare Pages sites, and verifies live `X-Build-Id`.

### Non-Goals (Strictly Forbidden)
- **NEVER** run `npm audit fix --force`, `git reset --hard`, `git clean -fd`, or `git push --force`.
- **NEVER** rename existing live D1 tables/columns, mutate enum strings (`PAID`, `PENDING_PAYMENT`, `REFUNDED`), or drop live tables.
- **NEVER** activate billable Cloudflare services (`Workers Paid / R2 / Vectorize / AI` — `PLAN-03` stays paused under Rule 15).
- **NEVER** introduce Vietnamese diacritics outside the allowlisted VI locale files in `scripts/check-no-vietnamese.mjs`.
- **NEVER** rewrite working monolithic modules (`d1_service.ts`, `UniversalMallView.tsx`, `SellerCenterView.tsx`) outside narrowly scoped verified bug fixes.

---

## 4. Detailed 4-Phase Cloud Execution Procedure (All 9 Layers)

### Phase 0 — Sync & Automated Baseline Capture (Read-Only)
1. Run `git fetch origin --prune && git pull --ff-only origin main` and verify clean working tree (`git status --short`).
2. Run all automated checks to establish exact starting health:
   ```bash
   npm run check:no-vietnamese
   npm run check:i18n
   npm run check:locale-parity
   npm run check:hooks
   npm run check:rule10
   npm run check:lean
   npm run tsc:ratchet
   npm audit --omit=dev
   npm test
   npm run build
   ```
3. Record every warning, failure, or drift into the Phase 1 findings ledger.

### Phase 1 — Deep 9-Layer Codebase Audit (Read-Only -> `docs/audit_9layer_findings_plan09.md`)

1. **Layer 1 — Static Types, React Hooks & Silent Error Swallowing:**
   - Inspect recently changed files (`PLAN-04..PLAN-08` commits `fb5c540d..9ed88fb4`) for `as any` hazards on money/auth paths, broken FE<->BE payload assumptions, or React hook order issues (`check:hooks`).
   - Audit `.catch(() => null)` / empty `catch {}` blocks inside critical financial, escrow, settlement, webhook, refund, and vault-code paths (`functions/api/`, `functions/services/`).
2. **Layer 2 — Cloudflare D1 Schema, Migrations & Atomic `db.batch()` Concurrency:**
   - Cross-check SQL queries in `functions/` (especially new `0113..0115` tables/columns: `seller_event_webhooks`, `seller_event_webhook_logs`, `seller_telegram_checkout_sessions`, `lang_code`, `checkout_mode`, `warranty_policy_text`, `usage_guide_text`, `seller_orders`, `seller_codes`, `digital_file_grants`, `seller_vouchers`) against `schema/d1_prod_schema.sql`.
   - Verify atomic `db.batch()` entry/exit invariant guards (`SELECT CASE WHEN (...) THEN 1 ELSE json('{"bad_invariant') END`) on all stock decrement, code delivery, wallet debit, refund, and voucher redemption paths.
   - Flag unindexed heavy reads, `SELECT *` leaking internal/secret columns to public clients, or `CHECK` constraint mismatches (e.g. `seller_telegram_*` `CHECK (IN ('vi','en'))` vs `lang_code`).
3. **Layer 3 — Edge Security, Auth/RBAC, Payment Webhooks, SSRF & AI/MCP Defense (`P0/P1` Priority):**
   - Verify fail-closed authentication, role authorization, and ownership checks (anti-IDOR) on `/api/admin/*`, `/api/seller/*`, `/api/user/*`, `/api/orders/*`, `/api/mcp/*`.
   - Audit payment & bot webhooks (SePay, MoMo, Universal QR including `ABA_PAYWAY`, Thai Slip OCR, HitPay, Crypto, Alipay, Telegram) for timing-safe signature verification, strict currency/amount/timestamp matching, replay deduplication, UTF-8 byte body caps, and sanitized `500` error responses.
   - Verify SSRF + DNS-rebinding guards (`functions/services/ssrf_service.ts`) on Outbound Event Webhooks and Remote MCP (`HTTPS:443` only, private IP/self-domain blocks, `ctx.waitUntil` 4s timeout, Circuit Breaker, web-session-only config via `store_api_service.ts`).
   - Verify Prompt Injection isolation (`wrapUntrustedUserText` / `sanitizeUntrustedAgentField`) + HITL gates on Seller/Buyer MCP, zero SQL string interpolation (`.bind` only), zero unsanitized `dangerouslySetInnerHTML`, CSP exact parity (`html_security_headers.ts` vs `public/_headers`), and `check:rule10 = 0`.
4. **Layer 4 — Core Business Logic & Edge Cases:**
   - Verify expired pending order cleanup (`15m` hold returning `seller_codes` to `IN_STOCK`).
   - Verify `REFUNDED` orders strictly strip `delivered_code`/`replacement_code`, revoke `digital_file_grants`, and block ratings across Storefront (`MyReceivedCodesModal`), Buyer MCP (`list_my_orders`, `get_order_download_link`), and Telegram Bot.
   - Verify `platformWalletEnabled === false` hides `"Core"` labels & wallet top-up CTAs cleanly.
   - Verify Telegram Bot `callback_data <= 64 bytes` UTF-8, message chunking `<= 3500` chars, command interruption (`/start`, `/cancel`), and `AUTO_VAULT` initial codes AES-256-GCM encryption + `warranty_hours = 0` strict zero preservation (zero falsy `0` JSX leaks).
5. **Layer 5 — 6-Language Internationalization & English-First Codebase:**
   - Verify `check:i18n = 0/0`, `check:locale-parity = 0`, `check:no-vietnamese = 0`.
   - Grep all 6 locale bundles (`src/locales/*.json`, `src/locales/packs/*-{vi,en,zh,th,lo,ru}.json`) for stale `"Code Vault"`, `"pine_sk_"`, placeholder strings, or broken interpolation tokens (`{...}`).
6. **Layer 6 — UI/UX, Responsive (`1366x768` & `390x844`), Light/Dark & Accessibility:**
   - Verify native `<dialog>` Top Layer (`AccessibleModalShell`), `Escape` handling, async focus restoration (`ProductReviewsSection`), explicit Light/Dark utility pairs in Admin & Modals, `table-fixed` / `min-w-0` / `line-clamp-2` overflow safety, `>= 44x44px` mobile touch targets, sticky header/buy-box z-index stacking.
   - If headless Chromium/Playwright is available in Cloud, run targeted viewport checks (`1366x768` & `390x844` on `/vi/`, `/en/`, `/vi/san-pham/:id`, `/vi/seller#/api_keys`) against `vite preview`; otherwise record explicit static verification scope and list any remaining manual visual checks transparently.
7. **Layer 7 — Performance, Lean Budgets & Caching:**
   - Verify `npm run check:lean` (`dist/_worker.js`, `AdminApp.js <= 600 KB`, WebP `<= 350 KB`, zero duplicate asset extensions, `public/openapi/*.json` static `0 byte` in Worker).
   - Inspect `Cache-Control` / `ETag` (`sections-v2-`) / `Catalog Epoch` headers and look for N+1 D1 loops on hot public routes.
8. **Layer 8 — SEO, Routes & Legal/Policy Compliance:**
   - Verify `/vi/san-pham/:id` & `/en/product/:id` SSR `<title>`, `og:image`, `canonical`, Schema.org `Product`/`BreadcrumbList` JSON-LD, AND confirm `/san-pham-cam-ban` is never captured by product route regexes.
   - Verify `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/.well-known/ucp`, and all 6 MOIT policy links (`test_moit_compliance_and_policies.ts`).
9. **Layer 9 — Dependencies, CI Workflow & Guardrails:**
   - Review `npm audit --omit=dev` output (log real High/Critical runtime CVEs; apply only safe non-breaking fixes if applicable).
   - Verify `.github/workflows/ci-deploy-pages.yml`, `npm run check:guardrails`, `npm run check:utf8-logs`, and `npm run check:report-integrity`.

### Phase 2 — Atomic Remediation Waves & Regression Suite `#131`
- **Wave A (Security, D1 & Business Logic `P0/P1` Fixes):** Fix all verified `P0/P1` defects from Layers 2, 3, and 4. Add targeted assertions for every fixed defect in **`scripts/tests/test_plan09_full_audit_remediation.ts`** (register in test runner as Suite `#131`). Run `npm test` to confirm `100%` PASS before Wave B.
- **Wave B (Static Quality, UI/UX, i18n, SEO & Lean `P1/P2` Fixes):** Fix all verified `P1/P2` defects from Layers 1, 5, 6, 7, and 8. Keep TypeScript errors strictly `<= 524` (`perFileDiffZeroPassed = true`) and update `scripts/tsc-baseline.json` if ratcheted downward.

### Phase 3 — Final Gate Verification, Report & Push to `origin/main`
1. Run full verification gates (`check:no-vietnamese`, `check:i18n`, `check:locale-parity`, `check:hooks`, `check:rule10`, `check:lean`, `tsc:ratchet`, `npm test`, `npm run build`, `check:guardrails`).
2. Write concise 6-item English report at `docs/report_plan09_full_9layer_audit_<dd_mm>.md` with exact metrics from the current run.
3. Update `CHANGELOG.md` (`<= 20` active entries), `KNOWN_ISSUES.md` (`<= 20` active entries, `<= 350` lines), and mark `PLAN-09` `[x] COMPLETED` in `docs/SHARED_PLANS.md`.
4. Commit cleanly and run `git push origin main` so GitHub Actions CI automatically deploys & verifies live `X-Build-Id`.

---

## 5. Three Mandatory Critique Rounds (Pre-Locked Mitigations)

- **Round 1 (Architecture, D1 & Cloud Execution Safety):**
  - *Risk:* Cloud agents attempting `deploy-all.mjs` or `wrangler d1 execute --remote` fail without interactive Cloudflare OAuth; or speculative SQL edits drift from live D1.
  - *Mitigation:* Locked Cloud deployment strictly to `git push origin main` (GitHub Actions CI); any required D1 fix uses an idempotent migration (`0116_...`) verified against `schema/d1_prod_schema.sql` and `verify-and-apply-d1-migrations.mjs`.
- **Round 2 (Preventing Regressions, Scope Creep & Guardrail Failures):**
  - *Risk:* Broad audits often trigger noisy cleanups across giant files or accidentally insert Vietnamese text into `docs/`, breaking `check:no-vietnamese` or existing suites.
  - *Mitigation:* Enforced strict Evidence-First fixes (`file:line` + repro required), 2 atomic fix waves verified by `npm test` after each wave, `perFileDiffZeroPassed = true`, and `100%` English output outside allowlisted VI locale packs.
- **Round 3 (Scoped Honesty, Verification Completeness & Rollback):**
  - *Risk:* Claiming visual browser verification passed when Cloud lacked Chrome/Playwright.
  - *Mitigation:* Report must explicitly distinguish automated checks verified in Cloud from any manual visual checks recommended on PC; every wave is an atomic green commit reversible via `git revert <sha>` + push `main`.
