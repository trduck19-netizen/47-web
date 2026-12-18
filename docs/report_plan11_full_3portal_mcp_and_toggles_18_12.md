# PLAN-11 Release Report: Full 3-Portal MCP/API Coverage (`22` Buyer / `22` Seller / `12` Admin), Shared Resources, A2A Card, 7 WebMCP Tools & Granular Scope Toggles (`1df9fbda`)

- **Date (UTC):** `2026-12-18`
- **Verified Production SHA:** `1df9fbda` (`1df9fbda371f88903e44aa34883332b0ac6f3267`)
- **PLAN-11 Commit Series on `main`:** `2e670c2c` -> `cbfa7056` -> `57d3ada7` -> `f169f429` -> `95dde1ed` -> `1df9fbda`
- **Cost & Schema Impact:** `$0 Free` (`0` paid Cloudflare Rule 15 bindings), `0` new npm packages, `0` new D1 migrations (`schema_migrations = 115/115`), `Pine Game Store` untouched (`ACTIVE`)
- **Authoritative Machine Metrics:** [`docs/release_metrics_1df9fbda.json`](release_metrics_1df9fbda.json) (`leanMatchesDeployExact: true`)

---

## 1. Root Cause & Engineering Scope

Before `PLAN-11`, Universal Mall exposed 16 Buyer MCP tools, 18 Seller MCP tools, 4 WebMCP storefront tools, and zero Admin MCP endpoint, while Buyers and Sellers lacked inline live per-scope toggle switches, shared zero-D1-read MCP resources, tool safety `annotations`, and a standards-compliant A2A Agent Card (`/.well-known/agent.json`). Across 4 audited parallel lanes + 1 unified regression suite + Guide Portal parity sync, `PLAN-11` closed 100% of those gaps under fail-closed non-custodial security boundaries:

1. **Lane 1 — Core Protocol, Annotations, Resources, UCP, A2A, WebMCP & Policy Guards (`2e670c2c`):**
   - Added MCP `2025-03-26` `annotations` (`title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) across all 3 MCP servers and 4 zero-D1-read `resources/list` + `resources/read` URIs (`mall://catalog/categories`, `mall://guides/ai-quickstart`, `mall://policies/terms-v3`, `mall://ucp/manifest`, JSON-RPC `-32002` on unknown URIs) in `functions/services/mcp_rpc_service.ts`.
   - Upgraded `GET /.well-known/ucp` (`functions/routes/agent_protocol_routes.ts`) to expose all `22` FX currencies, `admin_endpoint`, `admin_spec`, and `a2a_agent_card`; published `public/.well-known/agent.json` & `public/openapi/admin.json` (`3.1.0`).
   - Expanded `src/utils/webMcpRegistration.ts` to `7` strictly read-only WebMCP storefront tools; hardened `resolveUserAiEndpointPolicy` (`functions/services/user_ai_api_service.ts`) so `/api/mcp/admin` is `FORBIDDEN`, `/api/deal-hunter/*` requires `shopping` (except public `GET /api/deal-hunter/config`), and `/api/ip-copyright-reports` requires `disputes`.
2. **Lane 2 — Buyer MCP (`22` Visible Tools), Non-Custodial Checkout & 12-Scope Toggle UX (`f169f429`):**
   - Expanded `functions/routes/mcp_buyer_routes.ts` & `functions/services/mcp_buyer_extended_tools.ts` to `22` visible annotated Buyer MCP tools (`+6` multi-action tools: `manage_cart_addresses_wishlist`, `bounty_board`, `compare_and_watch_deals`, `shipping_and_disputes`, `customer_messages` with `10/min` rate cap, `member_hub_and_policies`).
   - Added `payment_country` search filtering, variant checkout, atomic 2-tier voucher `per_user_limit` slot claiming (`seller_voucher_redemptions` & `voucher_redemptions`) + `UPPER(admin_status) = 'APPROVED'` + `usage_limit = 0` unlimited handling inside `db.batch()`, `DIRECT_UNIVERSAL_QR`/`MOMO`/`ALIPAY` `payment_instructions` (querying real `is_active` columns on `seller_momo_config`/`seller_alipay_config`), `create_bundle_direct_order` `payment_instructions`, and `get_vault_item` `REFUNDED` masking + `R2_FILE`/`REMOTE_MCP` metadata.
   - Added web-only `PATCH /api/user/ai-keys/:id` (`403 API_KEY_CANNOT_SELF_MANAGE` for API keys) and expandable 12-scope toggle grid (`src/components/UserAiKeysManager.tsx`) defaulting to the safe 4-scope preset (`profile`, `shopping`, `digital`, `sponsored_read`) with per-key in-flight toggle locking.
3. **Lane 3 — Seller MCP (`22` Tools), 10 Granular CSV Scopes & HITL Bundle Guard (`cbfa7056`):**
   - Expanded `functions/routes/mcp_seller_routes.ts` & `functions/services/mcp_seller_extended_tools.ts` to `22` annotated Seller MCP tools (`+4` multi-action tools: `manage_product_and_vault_lifecycle` with masked `list_vault_codes`, `manage_digital_bundles` with `FIXED_BUNDLE_PRICE` `maxPickTotal > 30%` Level-4 HITL `SELLER_DEEP_BUNDLE_CREATE` + atomic web approval execution, `seller_bounty_desk`, and read-only `get_shop_intelligence_and_health` reading `query_clean`/`hit_count` and unresolved `resolved_at IS NULL` Crypto/Alipay exceptions with 0 secrets); kept `bulk_update_products` strictly absent.
   - Implemented 10 granular CSV scopes (`functions/services/store_api_service.ts`) with `normalizeSellerKeyScopeInput` preventing single-token `PRODUCTS`/`ORDERS` escalation while preserving legacy compatibility, web-only `MEMBER_SESSION` `PATCH /api/seller/api-keys/:id` (`403 INTERACTIVE_SESSION_REQUIRED`), and `src/components/seller/SellerApiKeyScopeToggles.tsx`.
4. **Lane 4 — Admin MCP (`12` Tools), Rule 8 Parity, Suite `#134` & Guide Parity (`57d3ada7`, `95dde1ed`, `1df9fbda`):**
   - Built `POST / DELETE / OPTIONS /api/mcp/admin` (`functions/routes/mcp_admin_routes.ts`) with `6` default Read-Only Triage tools (including same-day ISO `'T'` `datetime(sd.seller_sla_deadline_at) < datetime('now')` SLA breach detection) and `6` Opt-In Moderation tools, single-pass `verifyAdminAuthAnyScope` (`functions/services/mission_service.ts`), `X-Admin-Key` CORS, `403 PROTECTED_STORE` for `pine-game-store` across all 4 shop-targeting moderation tools, hard rejection of `wcg_ai_usr_*`/`wcg_sk_*` (`403`), and zero wallet-adjust/withdrawal/payout/API-key-mutation tools.
   - Registered `ADMIN_MCP_READ` + Rule 8 `ALL_API_SCOPES` parity (`ADMIN_MCP_READ`, `INVENTORY_FULL`, `STORE_PRODUCTS_FULL`, `REVIEW_ONLY`; `TIER0_RESTRICTED_SCOPE_LIST = 28`; no `CRAWLER_WRITE`) and shipped `src/admin/components/AdminMcpQuickConnectCard.tsx` (1-Tap Safe Read-Only Admin MCP, `Test Ping`, 7-switch opt-in panel).
   - Created unified **Suite `#134`** (`scripts/tests/test_plan11_full_mcp_api_coverage_and_granular_toggles.ts`, `13/13 PASS`, registered as `test:plan11-full-mcp`) and synced `src/guide/guideCatalog.ts`, `public/ai-guide/playbook.json`, `functions/routes/guide_routes.ts`, all 6 `src/locales/packs/guide-*.json` packs (`643` leaves x 6), and Suite `#133` (`6/6 PASS`) to `22` Buyer + `22` Seller MCP tools.

---

## 2. Modified Files & Commit Breakdown

| Commit SHA | Lane / Scope | Files Changed | Key Paths |
| :--- | :--- | :---: | :--- |
| `2e670c2c` | Lane 1 Core Protocol & WebMCP | 8 | `functions/services/mcp_rpc_service.ts`, `functions/routes/agent_protocol_routes.ts`, `functions/services/user_ai_api_service.ts`, `public/.well-known/agent.json`, `public/openapi/admin.json`, `public/_headers`, `public/_routes.json`, `src/utils/webMcpRegistration.ts` |
| `cbfa7056` | Lane 3 Seller MCP & 10 Scopes | 17 | `functions/routes/mcp_seller_routes.ts`, `functions/services/mcp_seller_extended_tools.ts`, `functions/services/store_api_service.ts`, `functions/services/agent_hitl_service.ts`, `functions/api/seller/api-keys/*.ts`, `public/openapi/seller.json`, `src/components/seller/{SellerApiKeyScopeToggles,SellerCenterView}.tsx`, `src/locales/packs/seller-*.json` |
| `57d3ada7` | Lane 4 Admin MCP & Rule 8 | 12 | `functions/_worker.ts`, `functions/routes/mcp_admin_routes.ts`, `functions/services/mission_service.ts`, `functions/services/edge_rate_limit_service.ts`, `src/admin/components/AdminMcpQuickConnectCard.tsx`, `src/admin/modules/ApiKeysModule.tsx`, `src/locales/packs/admin-ops-*.json` |
| `f169f429` | Lane 2 Buyer MCP & 12 Scopes | 13 | `functions/routes/mcp_buyer_routes.ts`, `functions/services/mcp_buyer_extended_tools.ts`, `functions/api/user/ai-keys/[id].ts`, `functions/routes/seller_portal_routes.ts`, `public/openapi/buyer.json`, `src/components/UserAiKeysManager.tsx`, `src/locales/packs/storefront-*.json` |
| `95dde1ed` | Unified Suite `#134` | 2 | `scripts/tests/test_plan11_full_mcp_api_coverage_and_granular_toggles.ts`, `package.json` |
| `1df9fbda` | Guide Portal `22+22` Parity | 10 | `src/guide/guideCatalog.ts`, `public/ai-guide/playbook.json`, `functions/routes/guide_routes.ts`, `src/locales/packs/guide-*.json`, `scripts/tests/test_plan10_guide_subdomain_6lang_ai.ts` |

---

## 3. Tests & Verification Gates Executed (`1df9fbda`)

All verification metrics below were extracted mechanically from `docs/release_metrics_1df9fbda.json` (`node scripts/extract-release-metrics.mjs 1df9fbda --write --require-exact`):

| Gate / Check | Result | Exact Evidence File |
| :--- | :--- | :--- |
| Clean-Worktree 10-Gate Runner (`--clean-worktree --export-dist=dist`) | **14/14 PASS** (`0` failed, `0` skipped, `DIRTY_FILES=0`) | [`docs/release_verification_summary.json`](release_verification_summary.json) |
| Full Regression Suite (`run-smart-tests.mjs --all`) | **134/134 PASS** (`674` pass markers, `0` failed; Suite `#133` `6/6`, Suite `#134` `13/13`) | [`docs/test_suite_full.log`](test_suite_full.log) |
| TypeScript Pass 1 (`tsconfig.homepage.json`) | **PASS** (`0` errors, exit `0`) | [`docs/tsc_check_success.log`](tsc_check_success.log) |
| TypeScript Pass 2 + Per-File Diff-Zero Auto-Ratchet | **PASS** (`502 <= 502`, `48` changed TS files, `perFileDiffZeroPassed=true`, `ratchetGatePassed=true`) | [`docs/tsc_full_check.log`](tsc_full_check.log) |
| Lean Budgets (`check:lean` & Build-Once Parity) | **PASS** (`leanMatchesDeployExact=true`, `AdminApp-CGbS_df9.js=224.1 KiB < 600 KiB`, `dist/_worker.js=6.36 MiB <= 8.20 MiB`, `th-B_42pyCp.js=553.07 KiB < 650 KiB`, `dist=22.37 MiB / 263 files`, digest `d645bbdfae254829`) | [`docs/lean_check.log`](lean_check.log) |
| Rule 10 Secrets / i18n / Locale Parity / No-Vietnamese / Legal Neutrality / Hooks | **ALL PASS** (`rule10=0`, `i18n=0/0`, `localeParity=5765x6`, `noVietnamese=0`, `legalNeutrality=0`, `hooks=0`) | [`docs/rule10_secrets_check.log`](rule10_secrets_check.log), [`docs/i18n_check.log`](i18n_check.log), [`docs/locale_parity_check.log`](locale_parity_check.log), [`docs/no_vietnamese_check.log`](no_vietnamese_check.log), [`docs/legal_neutrality_check.log`](legal_neutrality_check.log), [`docs/hooks_check.log`](hooks_check.log) |
| Cart Risk Browser / Report Integrity / Guardrails / UTF-8 Log Guard | **ALL PASS** (`utf8LogGuard=366/366`, `failed=0`) | [`docs/cart_risk_browser.log`](cart_risk_browser.log), [`docs/report_integrity_check.log`](report_integrity_check.log), [`docs/guardrails_check.log`](guardrails_check.log), [`docs/utf8_log_guard.log`](utf8_log_guard.log) |
| Repo Architectural Ceilings | `src/App.tsx = 1,344 <= 1,350`, `functions/_worker.ts = 3,197 <= 3,600`, `ALL_SELLER_TABS = 17` | Verified in Suite `#134` |

---

## 4. Observed Live Production & Visual QA Results

### 4.1. Build-Once 3-Origin Deploy & Live Production Probes
- **Deploy (`deploy-all.mjs`, [`docs/deploy_all_1df9fbda.log`](deploy_all_1df9fbda.log)):** `DEPLOY_ALL_EXIT=0`, `DIRTY_PRE=0`, `DIRTY_POST=0`, `DIST_MANIFEST_VERIFIED=true` (`263/263` files, `23,452,140 B`, digest `d645bbdfae254829362ed1f5a15ca069adf3bc70403687c0fbf50cb4491416b8`), `D1_MIGRATE_VERIFY_EXIT=0` (`schema_migrations = 115/115`):
  - Storefront (`universal-mall-shop`): `https://12d5e41c.universal-mall-shop.pages.dev` (`171` uploaded)
  - Admin (`admin-universal-mall`): `https://832e12d2.admin-universal-mall.pages.dev` (`171` uploaded)
  - Guide (`guide-universal-mall`): `https://f69e8b57.guide-universal-mall.pages.dev` (`176` uploaded)
- **Pages Release Propagation ([`docs/verify_pages_release_1df9fbda.log`](verify_pages_release_1df9fbda.log)):** `PRODUCTION_VERIFY_EXIT=0`, `EXPECTED_BUILD_ID=1df9fbda`, `shop_d1_ms = [9,0,0,0,0]` (`0..9 ms`), `admin_d1_ms = [10,0,0,0,0]` (`0..10 ms`), `guide_verified = true`, `queue_worker_health = 200`.
- **Live HTTP Security Probes ([`docs/live_security_probes_1df9fbda.log`](live_security_probes_1df9fbda.log)):** **`8/8 PASS`** (`PROBES_FAILED=0`, `SHOP_X_BUILD_ID=1df9fbda`, `ADMIN_X_BUILD_ID=1df9fbda`, `LIVE_SECURITY_PROBES_EXIT=0`).
- **Live Policy Links & Anti-Fake MOIT ([`docs/live_policy_links_1df9fbda.log`](live_policy_links_1df9fbda.log)):** **`36/36 HTTP 200 OK`** (`0` failures, `EXIT_CODE=0`).
- **Live PLAN-11 Protocol & Auth Probes ([`docs/live_plan11_probes_1df9fbda.log`](live_plan11_probes_1df9fbda.log)):** **`11/11 PASS`** (`/.well-known/ucp` `200` with `22` currencies + `admin_endpoint` + `a2a_agent_card`; `/.well-known/agent.json` `200`; `/openapi/{buyer,seller,admin}.json` all `200` OpenAPI `3.1.0`; `OPTIONS /api/mcp/admin` `204` with `X-Admin-Key` CORS; unauth `POST /api/mcp/{admin,buyer,seller}` `401`; `wcg_ai_usr_*` on `POST /api/mcp/admin` `403`; `/llms.txt` `200` linking `/openapi/admin.json` & `/.well-known/agent.json`).

### 4.2. 3-Portal Visual QA & Independent Pixel Inspection (`12/12` WebP)
- **Method & Transparent Scope Disclosure (`GEMINI.md §1`):** Because `chrome-devtools` MCP was not connected in this session, verification ran via a Headless Chrome CDP script stored solely in session scratch (zero temp scripts or PNGs committed), archived in [`docs/visual_evidence/plan11_mcp_3portal_18_12/cdp_visual_qa_1df9fbda.log`](visual_evidence/plan11_mcp_3portal_18_12/cdp_visual_qa_1df9fbda.log) (`CHECKS_PASSED=11/11`, `CDP_VISUAL_QA_EXIT=0`, `0` console/page/unexpected-4xx-5xx errors, `overflowPx = 0`, `0` broken images, `0` stray literal `0` leaks).
  - **Part A (Live Production `X-Build-Id: 1df9fbda`):** Storefront `/?webmcp=1` (1366 Light) & `/en/?webmcp=1` (1366 Dark + F5 reload persistence) verified all `7` WebMCP tools; `guide-universal-mall.pages.dev/ai` (1366 Dark) verified `Buyer MCP (22)` + `Seller MCP (22)` rendered `22/22`.
  - **Part B (Exact SHA-256 Verified `dist/` `1df9fbda` + Read-Only Fixture API, zero live DB mutations):** Verified Buyer `UserAiKeysManager` (1366 Light + 390 Mobile Dark: unobstructed card, `MCP OK (10ms)`, 12-scope grid with `reviews` toggled `4/12 -> 5/12`), Seller `SellerCenterView #/api-keys` (1366 Light + 390 Mobile Dark: `READ_ONLY` baseline locked, `MCP OK (8ms)`, 10-scope `SellerApiKeyScopeToggles` with `PRODUCTS` toggled live, clean `flex-wrap` at `390px`), and Admin `ApiKeysModule` (1366 Light + 1366 Dark: `AdminMcpQuickConnectCard`, `MCP OK (4ms)`, 7-switch opt-in panel with `SCAM_RISK_MANAGE` toggled live, Rule 9 `table-fixed` `overflowPx = 0` with sidebar expanded).
- **Independent Pixel Verdict (`12/12` WebP `30.8–88.0 KB <= 350 KB`):** **`VISUAL_INSPECTION: PASS (12/12)`** (`0` P0/P1 defects).
  - Evidence files under [`docs/visual_evidence/plan11_mcp_3portal_18_12/`](visual_evidence/plan11_mcp_3portal_18_12/):
    1. `01_live_storefront_vi_webmcp_desktop_light.webp` (`69.7 KB`)
    2. `02_live_storefront_en_webmcp_desktop_dark.webp` (`66.0 KB`)
    3. `03_live_guide_ai_hub_desktop_dark.webp` (`59.0 KB`)
    4. `04_partB_buyer_mcp_ping_desktop_light.webp` (`52.6 KB`)
    5. `05_partB_buyer_granular_12scopes_desktop_light.webp` (`70.5 KB`)
    6. `06_partB_buyer_granular_mobile_dark.webp` (`30.8 KB`)
    7. `07_partB_seller_mcp_ping_desktop_light.webp` (`64.3 KB`)
    8. `08_partB_seller_granular_10scopes_desktop_light.webp` (`88.0 KB`)
    9. `09_partB_seller_granular_mobile_dark.webp` (`35.1 KB`)
    10. `10_partB_admin_mcp_card_and_toggles_desktop_light.webp` (`87.6 KB`)
    11. `11_partB_admin_apikeys_table_desktop_light.webp` (`75.6 KB`)
    12. `12_partB_admin_mcp_card_and_toggles_desktop_dark.webp` (`87.9 KB`)
  - **2 Non-Blocking P2 Visual Follow-Up Notes (Logged Transparently):** (a) Guide Portal left sidebar CTA pill still reads `/ai · 34 MCP Tools` (update to `44` in a future copy pass); (b) Pre-existing Admin `ApiKeysModule` filter-bar search input narrows next to the `Scope:` pills on `1366px` when sidebar is expanded (`0` overlap/clipping).

---

## 5. Commit IDs

- Lane 1 Core Protocol & WebMCP: `2e670c2c`
- Lane 3 Seller MCP & 10 Granular Scopes: `cbfa7056`
- Lane 4 Admin MCP & Rule 8 Parity: `57d3ada7`
- Lane 2 Buyer MCP & 12 Granular Scopes: `f169f429`
- Unified Suite `#134`: `95dde1ed`
- Guide Portal `22+22` Parity (Deployed Verified SHA): `1df9fbda`

---

## 6. Rollback Commands

To revert the entire `PLAN-11` series cleanly without destructive Git history rewriting (no D1 rollback required since `0` migrations were added):

```bash
git revert --no-commit 1df9fbda 95dde1ed f169f429 57d3ada7 cbfa7056 2e670c2c
git commit -m "revert(plan11): rollback 3-portal MCP expansion and granular scope toggles"
git push origin main
```

For immediate Cloudflare Pages production rollback prior to Git rebuild, re-promote the previous deployment of `universal-mall-shop`, `admin-universal-mall`, and `guide-universal-mall` (commit `24404c21`) in Cloudflare Pages Deployments.
