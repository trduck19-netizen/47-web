# CODEBASE AUDIT REVIEW: GEMINI `MASTER PLAN` V1 FOR `47-web` (PINE UNIVERSAL MALL)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `13/12/2026` | **Scope:** Static audit of `MASTER PLAN` V1 (Stages `0 -> 3`) against real codebase, `schema/d1_prod_schema.sql`, `AGENTS.md`, `GEMINI.md`, and `KNOWN_ISSUES.md`.
- **Verdict:** Strong codebase depth, but NOT ready verbatim until 5 discrepancies + 1 Game/Giftcode business decision are resolved and the in-progress High-Traffic Phase 1 branch is committed.

## 1. Confirmed Strengths (Keep Intact)
- `functions/_worker.ts#L700` applies `wcg_ai_usr_*` guards under `/api*`, validating placing `/api/mcp/buyer` & `/api/mcp/seller` inside `/api`.
- `functions/_worker.ts#L2716` (`resolveEdgeGeoLanguageRedirect`) requires exempting `/.well-known/ucp`, `/llms.txt`, and `Accept: text/markdown`.
- Accurately caught D1 schema traps: `sellers.reputation_score DEFAULT 100` (`L1962`) vs `SELLER_INITIAL_REPUTATION = 75` (`trust_service.ts#L7`), `seller_products.game_slug NOT NULL` (`L1657`), and missing `UNIQUE(pay_currency, tx_hash)` on `seller_crypto_transactions` (`L1456`).
- Accurately caught live ops bugs: `MessagesModule.tsx#L561-567` (`aiCskhEnabled` not disabled when `!geminiConfigured`), `automation/status.ts#L319-330` (`degraded` false positive under Non-Custodial mode), and `BLOCKED_GOOGLE_ROLES` (`google_auth_service.ts#L31`).
- Zero heavy SDKs (`0` `@modelcontextprotocol/sdk` / Playwright), reusing `caches.default` + `edge_rate_limit_service.ts`.

## 2. 5 Discrepancies & Risks Requiring Revision
1. **`dist/_worker.js` Budget (`7.66/7.80 MiB` vs real `7.97 MiB`):** `docs/release_verification_summary.json#L26-28` (`3f8133c0`) measured **`7.97 MiB` (`8,358,258` bytes)**; `check-lean-budgets.cjs#L322-326` warns at `> 8.0 MB` and fails at `> 10.0 MB`. Adjust watch threshold to `8.20 MiB`, hard cap `10.00 MB`.
2. **`.gitignore` for `.log` Files Violates `AGENTS.md §14.3` & Fails CI (`RC-4`):** `scripts/check-release-report-integrity.mjs#L303-315` requires committed `docs/live_*.log` files. Keep sanitized logs in Git (archive old logs to `docs/archive/`).
3. **Batch 1.3 Partial Duplicates & Missing Chrome DevTools MCP:** Primary login (`AuthModal.tsx#L610-644`, `AdminLoginGuard.tsx#L247-269`) already has `autoComplete` (only secondary modals in `MembersModule`, `OrdersModule`, `SupplierConnectorsModule` need it); `security_logs` already exists across several Admin APIs; UI prompts must mandate Chrome DevTools MCP (`GEMINI.md §1`).
4. **Stage 1.1 Game/Giftcode (`410 Gone`) SEO & Test Impact:** Affects 593 games / 14,370+ giftcodes, `sitemap_routes.ts`, `useAppDataBootstrap.ts`, `dataService`, `audit-hot-query-plans.mjs`, and 4 test suites (`test_admin_and_user_api_rbac.ts`, `test_business_logic_wave3_gateways_ops.ts`, `test_catalog_epoch_sync.ts`, `test_sync_ratelimit_health.ts`). Choose explicitly between Mode A (`410 Gone`) vs Mode B (hidden from UI, cached SEO funnel).
5. **High-Traffic Prerequisite, `--changed` Safety & `X402_DIRECT` RPC Latency:** Commit the dirty High-Traffic Phase 1 working tree (`ke_hoach_chiu_tai_cao_47web_13_12.md`) first (`ISSUE-414`); restrict `--changed` to mid-batch checks while requiring full `--quiet` before commits; handle slow chain confirmations with fast-finality chains + `202 CONFIRMING_ONCHAIN`.
