# Release Report -- Global Legal & Privacy Standardization v3.0, CI Edge-Drain Stabilization & Live QA Fixes (2026-12-17)

- **Code Commit Chain:** `346972f9` -> `3f44f50e` -> `40fee0c6` -> **`5d81244b`**
- **CI/CD Deploy Run:** GitHub Actions [`ci-deploy-pages.yml` Run #50147637868](https://github.com/trduck19-netizen/47-web/actions/runs/50147637868) (`conclusion: success`, Attempt 1: `Test & Clean Build` 3m34s + `Deploy Cloudflare Pages & Verify X-Build-Id` 2m4s)
- **Live Production Origins (`X-Build-Id: 5d81244b`):**
  - Storefront: `https://universal-mall-shop.pages.dev` (preview: `https://7c23b40f.universal-mall-shop.pages.dev`)
  - Admin Console: `https://admin-universal-mall.pages.dev/admin` (preview: `https://f8574029.admin-universal-mall.pages.dev`)
- **Migrations / Packages / Billing:** `0` new D1 migrations (`115/115` live verified, `D1_MIGRATE_VERIFY_EXIT=0`), `0` new `npm` packages, `0` paid Cloudflare Rule 15 bindings (`$0`), `Pine Game Store` untouched (`ACTIVE`).

---

## 1. Root Cause & Scope Delivered

1. **Global Legal & Privacy Standardization `v3.0` (`346972f9`, 69 files, `+3,057 / -1,942`):**
   - Replaced country-locked statutory citations, local agency/portal references, and regional-exclusivity wording across all 8 legal/policy documents (`Terms of Service` 22 articles, `Privacy Policy` 9 sections, `Seller & Platform Rules` 8 sections, 5 independent `Commerce Policies`, and `Support Center` 5 categories / 18 FAQs), Edge SSR legal SEO resolvers (`functions/routes/seo_entity_resolvers.ts`), AI RAG knowledge fallback (`functions/services/ai_knowledge_service.ts`, `scripts/sync-ai-knowledge-to-d1.mjs`), Compliance Seal validators (`functions/services/brand_service.ts`, `src/utils/brandRuntime.ts`), Admin Brand Identity UI, and all `42` 6-language locale files (`src/locales/*.json` + `src/locales/packs/*.json`).
   - Upgraded all 8 legal datasets to international e-commerce, privacy-by-design, algorithmic transparency, Notice-and-Action, written Statements of Reasons, and non-waivable consumer protection standards (`v3.0`, effective `2026-12-17`) without naming foreign statute acronyms in user-facing legal prose.
   - Installed permanent repository guardrail `scripts/check-legal-neutrality.mjs` (`npm run check:legal-neutrality`), wired into `scripts/pre-commit-guard.mjs` (Gate `#9`), `.github/workflows/ci-deploy-pages.yml`, `scripts/run-release-verification.mjs` (11th gate), and **Suite `#126`** (`scripts/tests/test_global_legal_compliance_and_no_vn_laws.ts`).
2. **CI Post-Deploy Edge-Drain Stabilization & Chrome Launch Timeout (`3f44f50e`, 2 files):**
   - Root cause discovered during initial CI deploy of `346972f9` (Run `50138213105`): (a) `scripts/verify-pages-release.mjs` exited `waitForEdgePropagation()` after a single matching `/api/brand` hit and then failed `shop_health` sample 1/5 on a still-draining Cloudflare edge isolate (`8c5e1d55` while samples 2..5 returned `346972f9`), triggering false Pages Auto-Rollback; and (b) `launchCdpBrowser` in `scripts/verify-visual-cdp.mjs` timed out at `25,000 ms` on cold GitHub Actions Ubuntu runners in Suite `#84`.
   - Fixed `waitForEdgePropagation()` to require **2 consecutive clean sweeps** across `/api/brand` and `/api/health` on both origins, added a fail-closed retry loop for transient stale-build-only sweeps (remaining 100% fail-closed on HTTP/HTML/D1 errors or exhausted retries), and raised `launchCdpBrowser` startup timeout from `25,000 ms` to `45,000 ms`. Verified green on Attempt 1 across 3 consecutive CI deploys (`50142111563`, `50145328210`, `50147637868`).
3. **Live QA Finding #1 -- Legal CMS API & Admin Defaults Still Emitting `v2.0` / `2026-12-05` (`40fee0c6`, 4 files):**
   - Root cause caught by live Headless Chromium verification on `3f44f50e`: `functions/api/legal/terms-config.ts` hardcoded fallback `version: 'v2.0'` and `effectiveDate: '2026-12-05'`, which silently downgraded every hydrated live legal page from `v3.0` (`2026-12-17`) back to `v2.0` (`2026-12-05`); `functions/api/legal/terms-acceptance.ts` and `src/admin/modules/ContentCMSModule.tsx` also retained `v2.0` / `2026-12-05` defaults.
   - Upgraded defaults across all 3 files to `v3.0` / `2026-12-17`, automatically promoted legacy `v2.0` / `2026-12-05` CMS seed rows to `v3.0` / `2026-12-17` while preserving explicit custom versions (e.g., `v2.2`, `v2.3`, `v3.1+`), and added `T5` regression lock in Suite `#126`.
4. **Live QA Finding #2 -- Legal Acceptance Lost Across F5 Reload (`5d81244b`, 2 files):**
   - Root cause caught by live interactive Acceptance + F5 reload testing on `40fee0c6`: all 8 legal pages passed `storageKey="wcg_*"` (`wcg_terms_acceptance_v2`, `wcg_legal_acceptance_*_v2`), which `index.html:23-28` migrated and deleted (`wcg_* -> pine_*`) on every reload before React booted, causing `LegalDocumentShell` to read `null` after F5.
   - Updated `src/components/legal/LegalDocumentShell.tsx` (`resolveCanonicalAcceptanceKey`) to read canonical `pine_*` first (with `wcg_*` fallback) and persist directly to canonical `pine_*` (removing legacy `wcg_*` shadow keys), locked by Suite `#126` `T5`.

---

## 2. Modified Files Summary

- **`346972f9` (`69` files):** Legal data modules (`src/data/{termsOfServiceData,privacyPolicyData,sellerRulesData,commercePoliciesData,supportCenterData,legalTypes}.ts`), legal UI & footer (`src/components/legal/{LegalDocumentShell,LegalEntityIdentityBlock,SupportCenterView}.tsx`, `src/components/mall/MallFooter.tsx`), brand & seller configs (`functions/services/brand_service.ts`, `src/utils/brandRuntime.ts`, `src/admin/modules/BrandIdentityModule.tsx`, `src/config/sellerIndustries.ts`, `src/i18n/storefrontMultilangText.ts`), Edge SSR SEO & AI RAG (`functions/routes/seo_entity_resolvers.ts`, `functions/services/ai_knowledge_service.ts`, `functions/services/{order_shipping_service,peer_trade_service}.ts`, `scripts/sync-ai-knowledge-to-d1.mjs`), all `42` `src/locales/**/*.json` files, permanent guardrails (`scripts/check-legal-neutrality.mjs`, `scripts/pre-commit-guard.mjs`, `scripts/run-release-verification.mjs`, `.github/workflows/ci-deploy-pages.yml`, `package.json`), and test suites (`test_global_legal_compliance_and_no_vn_laws.ts`, `test_moit_compliance_and_policies.ts`, `test_footer_and_policy_pages.ts`, `test_ai_production_wave2_rag_tools_routing.ts`).
- **`3f44f50e` (`2` files):** `scripts/verify-pages-release.mjs`, `scripts/verify-visual-cdp.mjs`.
- **`40fee0c6` (`4` files):** `functions/api/legal/terms-config.ts`, `functions/api/legal/terms-acceptance.ts`, `src/admin/modules/ContentCMSModule.tsx`, `scripts/tests/test_global_legal_compliance_and_no_vn_laws.ts`.
- **`5d81244b` (`2` files):** `src/components/legal/LegalDocumentShell.tsx`, `scripts/tests/test_global_legal_compliance_and_no_vn_laws.ts`.

---

## 3. Verification & Observed Results

| Gate / Check | Scope / Target SHA | Result | Exact Measured Evidence |
| :--- | :---: | :---: | :--- |
| **Pre-Push Release Verification (`run-release-verification.mjs`)** | `346972f9` | **PASS (`11/11`)** | `0` failed, `0` skipped; `131/131` suites PASS (`651` + `22` = `673` pass markers, `0` failed); `test:cart-risk-browser` PASS (`/usr/bin/google-chrome`) |
| **Static Guardrails & Legal Neutrality** | `346972f9` .. `5d81244b` | **PASS** | `check:legal-neutrality=0` (`65` files, `0` violations), `check:no-vietnamese=0` (`2,086` files, `8` allowlisted VI packs), `check:i18n=0/0` (`175/175` IN_SCOPE), `check:locale-parity=100%` (`5,763 x 6` + 6 packs + TG bot), `check:rule10=0`, `check:guardrails=9/9 PASS` |
| **TypeScript & Lean Budgets** | `346972f9` .. `5d81244b` | **PASS** | `tscPass1=0`, `tsc:ratchet` **`522 <= 524`** (`perFileDiffZeroPassed=true`, `canRatchetDown=true`), Lean Guard `9/9 PASS`, `dist/_worker.js=6.10 MiB` (`6,399,469 B <= 10.00 MB`), `AdminApp=224.08 KiB` (`229,459 B <= 600 KiB`), `th=553.03 KiB`, `lo=531.79 KiB`, `dist=21.42 MiB` (`250` files) |
| **AI RAG Knowledge Dry-Run** | `346972f9` | **PASS** | `sync-ai-knowledge-to-d1.mjs --dry-run`: `AI_KB_SYNC_EXIT=0`, `97` chunks (`5` batches, `322,241` SQL bytes), **`0` forbidden hits** across `97/97` chunks |
| **GitHub Actions CI/CD Deploy (`ci-deploy-pages.yml`)** | **`5d81244b`** | **PASS (`success`)** | Run `50147637868`: `Test & Clean Build` (3m34s, `131/131` suites incl. Suite `#126` `5/5`) + `Deploy Cloudflare Pages & Verify X-Build-Id` (2m4s, D1 `schema_migrations=115`, `D1_MIGRATE_VERIFY_EXIT=0`, `shop_d1_ms=[0,0,0,0,0]`, `admin_d1_ms=[171,0,0,0,0]`, `PRODUCTION_VERIFY_EXIT=0`) |
| **Live HTTP & 11-Route Legal SSR Probes** | **`5d81244b`** | **PASS (`15/15`)** | `SHOP_X_BUILD_ID=5d81244b`, `ADMIN_X_BUILD_ID=5d81244b`; `/`, `/api/health`, `/admin`, `/api/health` all `HTTP 200`; all 11 legal/policy SSR URLs `HTTP 200` with **`0` forbidden hits** in `<meta>`/JSON-LD AND **`0` forbidden hits** in full SSR HTML; [`docs/live_legal_probes_5d81244b.log`](live_legal_probes_5d81244b.log) |
| **Live HTTP Security Probes** | **`5d81244b`** | **PASS (`8/8`)** | `PROBES_PASSED=8/8`, `PROBES_FAILED=0`, `LIVE_SECURITY_PROBES_EXIT=0`, `SHOP_X_BUILD_ID=5d81244b`, `ADMIN_X_BUILD_ID=5d81244b`; [`docs/live_security_probes_5d81244b.log`](live_security_probes_5d81244b.log) |
| **Live Headless Chromium Desktop + Mobile & F5 Acceptance** | **`5d81244b`** | **PASS (`11/11`)** | Headless Chrome CDP fallback (`chrome-devtools` MCP unavailable in session; transparently documented per `GEMINI.md` section 1): Desktop `1366x768` & Mobile `390x844` on `/en/terms`, `/vi/dieu-khoan`, `/en/privacy`, `/en/rules`, `/en/pricing-policy` — `hasV30=true`, Art 09 `#san-pham-cam-ban` & Art 20 expanded, `overflowPx=0`, `brokenImgs=0/2`, `forbiddenHits=0`, `consoleErr=0`, `pageErr=0`, `httpErr=0`; `/en/terms` Acceptance checkbox -> "I Understand and Agree" -> F5 reload persisted `Accepted (v3.0)` under `pine_terms_acceptance_v2` (`BROWSER_VERIFY_EXIT=0`); [`docs/visual_evidence/global_legal_v3_17_12/live_legal_browser_verify.log`](visual_evidence/global_legal_v3_17_12/live_legal_browser_verify.log) |
| **Visual Evidence Archive (WebP `<= 350 KB`)** | **`5d81244b`** | **PASS (`3/3`)** | Visually inspected PASS (`0 P0, 0 P1`): [`terms_en_desktop.webp`](visual_evidence/global_legal_v3_17_12/terms_en_desktop.webp) (`98.2 KB`), [`privacy_en_desktop.webp`](visual_evidence/global_legal_v3_17_12/privacy_en_desktop.webp) (`99.6 KB`), [`terms_vi_mobile.webp`](visual_evidence/global_legal_v3_17_12/terms_vi_mobile.webp) (`104.6 KB`) |

---

## 4. Scoped Precision Statement & Remote D1 AI Knowledge Sync Note

- **Headless Chrome CDP Fallback Notice (`GEMINI.md` section 1):** `chrome-devtools` MCP was not connected in this remote Cloud VM session; live verification executed via `/usr/bin/google-chrome` CDP against live `https://universal-mall-shop.pages.dev` (`X-Build-Id: 5d81244b`) across Desktop `1366x768` and Mobile `390x844` with pixel-level visual inspection of all 3 WebP screenshots (`98.2–104.6 KB <= 350 KB`).
- **Live D1 `ai_knowledge_chunks` Remote Sync (Wrangler Auth Status):** `npx wrangler whoami` confirmed this Cloud VM has no authenticated Cloudflare Wrangler OAuth session or API token (`You are not authenticated`). Per strict security policy, no interactive login was attempted. While **Edge `COMPACT_CORE_FALLBACK_CHUNKS`**, **all 11 live legal/policy SSR & SPA pages**, and **`/api/legal/terms-config` (`v3.0`)** are already 100% live on `5d81244b`, syncing the updated `97` RAG rows into remote D1 `ai_knowledge_chunks` requires running the following command once from a Wrangler-authenticated shell (with `CLOUDFLARE_API_TOKEN` unset locally to use Wrangler OAuth):
  ```bash
  node --import tsx scripts/sync-ai-knowledge-to-d1.mjs --remote
  ```

---

## 5. Safe Rollback Commands

- **Cloudflare Pages Instant Rollback:** Promote the previous known-good Pages deployment (`8c5e1d55` / `9ed88fb4`) via Cloudflare Pages Dashboard or API on `universal-mall-shop` and `admin-universal-mall` (`0` schema migrations were added, so rollback is 100% schema-compatible).
- **Git History-Safe Revert (zero destructive commands):**
  ```bash
  git revert --no-commit 5d81244b 40fee0c6 3f44f50e 346972f9
  git commit -m "revert: roll back Global Legal Standardization v3.0 and post-deploy fixes"
  git push origin main
  ```
