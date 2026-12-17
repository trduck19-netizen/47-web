# MASTER PLAN (v4.4.2 Final -- 100% Gold Master Locked Specification, Stages 0 -> 6): Harness Optimization, Agent-First Web Transformation & External Marketplace Links for 47-Web

**Project:** `trduck19-netizen/47-web` (*Pine Universal Mall* -- `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev/admin`)
**Composite Version:** `v4.4.2 Final` (**100% Gold Master** after Git `HEAD 313312db` audit & live source inspection on `14/12/2026`: preserves `v4.4.1 Final` intact + locks the 3-way D1 sync via `scripts/verify-and-apply-d1-migrations.mjs` + standardizes coordinates across 7 `functions/routes/*` modules, `public/sw.js`, `functions/_worker.ts` anchor blocks, `delivery_type = 'EXTERNAL'` on both `POST`/`PUT`, and `CRON_SECRET` sync)

## Mandatory Rules for AI Coding Agents

1. **Require Clean Working Tree (`ISSUE-414`):** Before executing any batch in this document, **MUST complete and commit/clean the active working tree** (high-traffic resilience work per `docs/ke_hoach_chiu_tai_cao_47web_13_12.md`: `_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `package.json`, `test_high_traffic_resilience.ts`, plus `GEMINI.md` and survey reports `docs/*_13_12.md`, `docs/*_14_12.md`; and **delete/exclude temporary archive `47web_context_for_gemini.zip`, never committing temp `.zip` files to Git**) until `DIRTY_FILES=0`.
2. **Execute exactly 1 Batch per explicit directive** from the project owner (e.g., *"Execute Stage 0 in `docs/MASTER_PLAN_47WEB.md`"* or *"Execute Batch 6.1 per Template 9A"*). Note: **Stage 6 (`Template 9A`, `Template 9B`)** is 100% order-independent and compiles with `0` errors either immediately after a clean tree or sequentially after Stage 5.
3. **Strict compliance with `AGENTS.md`, `GEMINI.md`, `KNOWN_ISSUES.md` Section 1, and `Rule 15`:**
   - **Rule 15 (Cloudflare Billing Guard -- No unauthorized paid bindings/services):** **NEVER** autonomously enable Durable Objects, paid Queues, or hard-bind billing-gated services in `wrangler.toml` / Production (`DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `PRODUCT_VECTOR_INDEX`, `AI`) without explicit user confirmation. Every Stage 5 feature relying on R2, Vectorize, or Workers AI must use **Optional Binding / Graceful Fallback** (checking `env.<BINDING>` at runtime, falling back to `LEXICAL_ONLY` or returning a standard status code after Auth without breaking the Worker or the `83+` local test suites).
   - **`dist/_worker.js` Budget & Lean Sync (`/api/sync-lite` ~`49 KB`):** Baseline stands at **7.97 MiB** (`3f8133c0` / `313312db`) -- set warning threshold at **8.20 MiB** (or `> +35 KB`/batch spike) and maintain hard ceiling **10.00 MB** in `scripts/check-lean-budgets.cjs` (`0` heavy npm SDKs). Never embed long URLs or redundant fields into public `/api/sync-lite` payloads.
   - **3-Way D1 Sync Standard (`ISSUE-410` + `scripts/verify-and-apply-d1-migrations.mjs`) & `ISSUE-424`:**
     - The repo root has **no** `migrations/` directory; every batch modifying D1 schema must complete the **3-Way D1 Sync**: (1) create a sequentially numbered `.sql` file at **`functions/migrations/0093+_*.sql`** (separating `CREATE INDEX` / `CREATE UNIQUE INDEX` after `ALTER TABLE` per `ISSUE-410`); (2) update **`schema/d1_prod_schema.sql`** in lockstep; (3) **explicitly register both the apply SQL and post-check assertion inside `scripts/verify-and-apply-d1-migrations.mjs` (`L142-L2537`)** so CI and `deploy:all` apply it to production D1 `47webdanganh`.
     - On all protected routes, always execute Auth/RBAC (`401`/`403`) **BEFORE** feature gates, `503` binding checks, or `409` business checks (`ISSUE-424`).
   - **Post-Split Route Anchor Standard (`be0cda2b`):** Because line numbers in `functions/_worker.ts` shift slightly across merges, anchor by **code block name** alongside reference lines: place new `/api/*` endpoints **ahead of the `/api*` catch-all `404` (`Endpoint not found`, around `L2677-2678`)** or inside the matching `functions/routes/*` module; place `/api/seller/products/:id/*` sub-routes **ahead of `/api/seller/products/:id`** in `functions/routes/seller_portal_routes.ts` (`L110-143`); place non-API protocol routes (`/.well-known/*`, `*/llms.txt`) ahead of `resolveEdgeGeoLanguageRedirect` and ahead of `env.ASSETS.fetch(request)` (around `L3148-3149`).
   - **Logging & Load-Testing Policy:** Preserve the UTF-8 sanitized `docs/*.log` commit rule (`log-sanitizer.mjs`) per `AGENTS.md` §14.3 and `check-release-report-integrity.mjs` (`RC-4`) -- do **NOT** add `docs/live_*.log` to `.gitignore` (archive old logs under `docs/archive/`). Never run load tests against Preview/Prod D1.
   - **Preserve 17 Seller Tabs, 6 Locales & Chrome DevTools MCP Verification:** Maintain `ALL_SELLER_TABS.length === 17` (`scripts/tests/test_seller_portal_standalone.ts`). Every batch modifying UI/locales must update all **6 locales** (`vi, en, zh, th, lo, ru`), pass **`npm run check:i18n`** + **`npm run check:locale-parity`**, pass visual verification via **Chrome DevTools MCP** at Desktop `1366x768` & Mobile `390x844` on `/` (VI) and `/en/` (EN) per `GEMINI.md` Section 1, and pass the full `83+` test suite via **`npm run test:quiet`** before committing.

```mermaid
flowchart LR
    PPre["Step 0: Finalize High-Traffic branch & delete temp .zip"] --> P0["Stage 0: Harness optimization (--quiet 83+ tests, i18n ratchet, CDP font/SVG)"]
    P0 --> P05["Stage 0.5: Zero TS errors in functions/routes & Gateway Services"]
    P05 --> P1["Stage 1: Close Game/Code (410), real SecurityLogs UI & Lock sensitive wcg_sk_*"]
    P1 --> P2["Stage 2: Bidirectional AI (/api/mcp/buyer, /api/mcp/seller, UCP, Sandbox)"]
    P2 --> P3["Stage 3: Autonomous P2P Commerce (X402_DIRECT Non-Custodial, WebMCP, Passkeys)"]
    P3 --> P4["Stage 4: Leapfrog Capabilities (Per-Shop MCP, ECDSA Liveness, 50ms Auto-RFQ, Hourly Lease)"]
    P4 --> P45["Batch 4.5: Secure Seller Remote MCP Bridge & Starter Kit v2.0.1"]
    P45 --> P5["Stage 5: R2 File Vault, seller_disputes SLA, Hybrid Search, Agent Approvals & DR Backup"]
    P5 --> P6["Stage 6 (Order-Independent): External Links EXTERNAL_LINK & /api/out/:id Gateway"]
```

## Part I. 5 Locked Architectural Invariants

1. **Dual-Audience + High-Traffic Foundation:** Directly inherits the *High-Traffic Resilience* architecture (D1 Read Replica, Single-Flight `/api/sync-lite`, reduced idle pollers, debounced Order-Epoch), delivering responsive storefront UX for humans alongside a high-speed Edge & API lane for AI Agents.
2. **Dual-Side Agentic (Peer Buyer Agent + Seller Automation):** Build parallel gateways for AI buying (`POST /api/mcp/buyer` via `wcg_ai_usr_*`) and Seller AI/system automation for listing products, refilling `AUTO_VAULT` stock, attaching external links, and pricing (`POST /api/mcp/seller` via `wcg_sk_*`).
3. **0% Fee & Non-Custodial (Zero Platform Commission & Non-Holding):** Keep `Platform Wallet OFF`, **never use or expose platform-owned settlement accounts**. On-platform payments flow directly from Buyer to each Seller's configured gateway (`gateway_payee_seller_id`), while `EXTERNAL_LINK` listings redirect directly to target marketplaces (Shopee, Amazon, etc.), paired with a free **Agent Sandbox Mode**.
4. **Clean Decommissioning of Free Game & Giftcode Portal (`410 Gone`):** Retire public UI, public APIs, `/api/sync*` payloads, `dataService`, Sitemap, and Crawler; enforce `ISSUE-424` (*Auth BEFORE Feature Gate* on protected routes so RBAC `401/403` probes remain intact), focusing 100% on digital goods and multi-marketplace commerce.
5. **Two-Tier Trust & 0-D1-Read Anti-Spam:** `mcp_eligible` defaults to `0`, opening `mcp_eligible = 1` only for `status = 'ACTIVE'` shops with `reputation_score >= 85` + `>= 3` real (`PAID`/`COMPLETED`) orders from `>= 3` distinct buyers; trigger automatic **Soft-Quarantine** upon `>= 2` independent reports in 24h or 24h SLA breaches. Defend against spam with `caches.default` + `edge_rate_limit_service.ts` (`0` D1 reads) + verified account API keys (**Google OAuth2 enabled strictly for Buyers/Sellers, permanently banned on Admin Console**).

## Part II. Stages 0 & 0.5 -- Token-Saving Harness Optimization & TypeScript Runway

| Track | Current Repo Reality (Round-2 Verified) | Locked Upgrade Design (100% `AGENTS.md` Compliant) |
| :--- | :--- | :--- |
| **83+ Test Runner** | `npm test` chains 83 commands sequentially and dumps full PASS logs, bloating agent context tokens | Create `scripts/run-smart-tests.mjs`: `--quiet` outputs a single summary line on PASS (full stacktrace only on FAIL). `--changed` is for fast mid-task iteration only; **before committing or touching core `functions/services/`, always run the full suite (`--all --quiet`)** |
| **`_worker.js` Budget** | Live size **7.97 MiB**; `check-lean-budgets.cjs` warns at 8.0 MB, fails at 10.0 MB | Maintain hard cap `10.00 MB`, set watch alert at `8.20 MiB` (or `> +35 KB`/batch jump), enforce `0` external SDKs for MCP / x402 / R2 / External Links |
| **`check:i18n` & CDP** | `check-hardcoded-i18n.cjs` only scanned `IN_SCOPE_UI_FILES`; `SecurityLogsModule` & several Admin views leaked Vietnamese in EN mode; broken glyph boxes slipped to live | Expand `check-hardcoded-i18n.cjs` to 100% of `src/**/*.tsx` with ratchet `scripts/i18n-baseline.json` (preserving `IN_SCOPE_UI_FILES` export for 4 legacy tests); add `\uFFFD`/tofu glyph checks and adjacent duplicate `<svg>` button checks to `verify-visual-cdp.mjs` |
| **`.log` Evidence & Load Tests** | `AGENTS.md` §14.3 and `check-release-report-integrity.mjs` (`RC-4`) require in-repo `docs/live_*.log` | **Keep committing `log-sanitizer.mjs`-cleaned `docs/*.log`** (archive older logs under `docs/archive/`); strictly forbid running load tests against Preview/Prod D1 (Local Wrangler only) |
| **Stage 0.5 -- Core TS Debt** | 1,453 TS errors across 162 files | Drive TS errors to `0` specifically across `functions/routes/*` and payment/affiliate `seller_*_service.ts` modules before opening MCP & x402 |

## Part III. Stages 1 -> 6: Gold Master Technical Design

### Stage 1 -- Retire Legacy Game/Code (`410 Gone`), Wire Live `SecurityLogsModule`, Lock Sensitive `wcg_sk_*` & Operational Fixes

#### Batch 1.1. Complete Legacy Game/Giftcode Decommissioning (`410 Gone`) & Crawler Shutdown
- **Full Touchpoints (aligned with post-split layout `be0cda2b`):** `functions/_worker.ts`, `functions/routes/game_icon_routes.ts` (`handleGameIconRequest` for `/game_icons/*`), `functions/routes/customer_experience_routes.ts` (`handleCommunityAndEngagementRoutes` `L61`, called from `_worker.ts` around `L2370`: contains `/api/games/:id/comments*` at `L295, L304` and `/api/codes/today` at `L336`), `functions/routes/seo_entity_resolvers.ts`, `functions/routes/sitemap_routes.ts`, handlers under `functions/api/games/**`, `functions/api/codes/**`, `functions/api/crawler/**`, `functions/api/sync.ts`, `functions/api/sync-lite.ts`, `public/sw.js` (`L72-L92`), `src/hooks/useAppDataBootstrap.ts`, `src/services/dataService*`, Admin Sidebar (`AdminApp`), 4 test suites (`test_admin_and_user_api_rbac.ts`, `test_business_logic_wave3_gateways_ops.ts`, `test_catalog_epoch_sync.ts`, `test_sync_ratelimit_health.ts`), and `scripts/audit-hot-query-plans.mjs`.
- **Locked Design (handles direct handler imports, `public/sw.js`, & `ISSUE-424`):**
  - Introduce shared helper `isLegacyGamePortalEnabled(env)` (defaults to `false`; allows `env.ENABLE_LEGACY_GAME_PORTAL = 'true'` in legacy contract unit tests when required).
  - **Public Routes:** Return `410 Gone` in `functions/_worker.ts` / `functions/routes/*` AND guard public handlers (`/api/games`, `/api/codes/today` in `customer_experience_routes.ts#L336`, `/api/code-reports`, `/api/game-icon` in `_worker.ts#L2335`, `/game_icons/*` in `game_icon_routes.ts`, UI `/games*`, `/free-codes*`, `/submit-code*`, plus game SEO resolvers in `seo_entity_resolvers.ts`). **Scoped `/game_icons/` rule:** Before returning `410` on `/game_icons/*`, strip `/game_icons/` fallbacks specifically from digital commerce cards (`universal-digital`) and remove the `/game_icons/` Cache-First branch in `public/sw.js#L72-L92` (preventing `Response.error()` throws) without touching `News` articles or out-of-scope legacy test fixtures.
  - **Protected & Admin Routes (`ISSUE-424` -- Auth BEFORE Feature Gate):** On protected handlers (`functions/api/games/upload-icon.ts` `_worker.ts#L2341`, `games/[slug]/comments/[id].ts` `customer_experience_routes.ts#L295, L304`, `/api/admin/free-codes/*`, `/api/admin/crawler/*`), **always run Auth/RBAC (`401/403`) FIRST**, returning `410 LEGACY_GAME_PORTAL_DISABLED` only after valid authentication when `!isLegacyGamePortalEnabled(env)`; hide Game Directory, Free Codes, and Crawler items from Admin UI navigation.
  - Remove all `SELECT` queries against `games`/`codes` from `sync.ts`, `sync-lite.ts`, and `dataService` (returning `games: []`, `codes: []`); strip game URLs from `sitemap_routes.ts`; disable Crawler cron; update the 4 test suites + `audit-hot-query-plans.mjs`; keep D1 tables dormant and default new digital products to `game_slug = 'universal-digital'`.

#### Batch 1.2. AI Auto-Reply Guard, Google OAuth2 (Buyer/Seller Only) & Non-Custodial Status
- In `src/admin/modules/MessagesModule.tsx` (`L561-L567`): set `disabled={savingAiConfig || !geminiConfigured}` on the `aiCskhEnabled` checkbox.
- When `GOOGLE_CLIENT_ID` + `VITE_GOOGLE_CLIENT_ID` are configured: enable only for Buyers & Sellers in `AuthModal.tsx`; strictly preserve `BLOCKED_GOOGLE_ROLES` (`ADMIN`, `SUPER_ADMIN`, `OWNER_MASTER`) in `google_auth_service.ts#L31`.
- In `functions/api/admin/automation/status.ts` (`L319-L330`): when `Platform Wallet OFF` (Non-Custodial mode), exclude intentionally disabled platform-wallet channels from the health denominator so status does not falsely report `'degraded'`; display `DISABLED (Non-Custodial Direct Mode)`.

#### Batch 1.3. Wire Live `SecurityLogsModule.tsx` to D1 (`snake_case -> camelCase`), Lock Sensitive `wcg_sk_*`, `autoComplete` & UI Fixes
- **Match live JSON API contract in `SecurityLogsModule.tsx`:**
  - `functions/api/admin/security-logs/index.ts` (`L38`, `L119-L130`) requires `SECURITY_LOGS_FULL` and returns **snake_case** (`id, actor_name, actor_email, action, target_id, target_user, ip_address, severity, details, created_at`), whereas `src/admin/modules/SecurityLogsModule.tsx` (`L58-L162`) read **camelCase** (`createdAt, actorName, actorEmail, targetId, ipAddress`).
  - Refactor `SecurityLogsModule.tsx` to replace synchronous in-memory mocks with live async `GET /api/admin/security-logs` calls (passing `severity, search, page, limit`), **map `snake_case -> camelCase`**, localize all hardcoded UI strings across **`SecurityLogsModule.tsx` (`L53-L170+`)** into 6 locales, and log `security_logs` events on Seller payout edits, `AUTO_VAULT` code deliveries, and Soft-Quarantine triggers.
- **Lock `STORE_API_KEY` (`wcg_sk_*`) in `functions/services/store_api_service.ts#L205-218`:**
  - Block `wcg_sk_*` (`authType === 'STORE_API_KEY'`, even `scope = 'FULL'`) with `403 INTERACTIVE_SESSION_REQUIRED` when `method !== 'GET' && method !== 'HEAD'` on `/api/seller/(sepay|crypto|momo|alipay|webhooks|mcp-endpoint|rotate-key|api-keys)` (and block `GET` on `api-keys|rotate-key` matching `seller/api-keys/index.ts#L103`), while preserving masked read-only `GET` on gateway config routes so `test_admin_and_user_api_rbac.ts#L1618` stays green.
- Add proper `autoComplete` attributes on secondary `type="password"` inputs in `MembersModule.tsx`, `OrdersModule.tsx`, and `SupplierConnectorsModule.tsx`, and fix broken glyph characters.

### Stage 2 -- Bidirectional AI Access (UCP + Buyer MCP + Seller MCP + Trust Gate + Sandbox)

#### Batch 2.1. AI Discovery (`/.well-known/ucp`, `/llms.txt`, Markdown for Agents) & 0-D1-Read Anti-Spam
- Create `functions/routes/agent_protocol_routes.ts` serving `/.well-known/ucp`, `/llms.txt` (plus `/stores/:slug/llms.txt` and storefront alias `/gian-hang/:slug/llms.txt`), and `Accept: text/markdown` (supporting `/gian-hang/:slug` and `/:lang/gian-hang/:slug`), registered in `functions/_worker.ts` **before** both `resolveEdgeGeoLanguageRedirect` and `env.ASSETS.fetch(request)` (around `L3148-3149`).
- Exempt `/.well-known/*`, any path ending in `/llms.txt`, and `Accept: text/markdown` inside `resolveEdgeGeoLanguageRedirect` (`geo_language_service.ts`), and add bypasses for `/.well-known/` and `*/llms.txt` in `public/sw.js` (`L51-L59`, next to `/api/`) so the PWA Service Worker never returns cached HTML shell `caches.match('/')`.
- Serve via `caches.default` keyed with `?epoch=${await getCatalogEpoch(env.DB)}` + ETag `304`, guarded by the `agent_discovery` bucket (`60 req/min/IP`) in `edge_rate_limit_service.ts`.

#### Batch 2.2. Dual Stateless MCP Endpoints & Clean 3-Way Auth Separation (`wcg_ai_usr_*` vs `wcg_sk_*` vs Admin)
- Implement a lean JSON-RPC 2.0 router (`< 15 KB`, `0` external libraries, `0` TS errors), explicitly registering `OPTIONS`/`POST` in `functions/_worker.ts` **ahead of the `/api*` catch-all `404` (`Endpoint not found`, around `L2677-2678`)**:
  - **`POST /api/mcp/buyer` (Personal key `wcg_ai_usr_*` -- `user_ai_api_service.ts`):**
    - In `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L160-254`): explicitly declare `p.startsWith('/api/mcp/buyer')` -> `{ kind: 'SCOPED', scope: 'shopping' }` (never falling through to `L253` `{ kind: 'PUBLIC' }`), and add `/^\/api\/mcp\/seller(\/|$)/` to **`FORBIDDEN`**.
    - Tools: `search_digital_goods`, `get_product_details` (stock from `seller_codes WHERE status='IN_STOCK' AND deleted_at IS NULL`, or clear `EXTERNAL_LINK` metadata for external listings), `check_seller_trust`, `create_direct_order` (pointing directly to `gateway_payee_seller_id` with spend cap checks), `get_vault_item`.
  - **`POST /api/mcp/seller` (Store key `wcg_sk_*` -- `store_api_service.ts`):**
    - Authenticate via `store_api_service.ts`, enforce `SellerApiKeyRecord` scopes (`'FULL' | 'PRODUCTS' | 'CODES' | 'ORDERS' | 'READ_ONLY'`) per tool, and always derive `seller_id` from the D1 key record. *(Note: distinct from Admin `ALL_API_SCOPES` in `ApiKeysModule.tsx` / `mission_service.ts` which governs `mission_ai_api_keys`.)*
    - Tools: `seller_upsert_product`, `seller_sync_vault_codes` (`code_hash` deduplication + epoch bump), `seller_dynamic_pricing` (anti-loss floor guard), `seller_affiliate_auto_resell` (reusing existing migration `0092_intershop_affiliate_direct_settlement_v1.sql`).

#### Batch 2.3. Non-Custodial Trust Gate (`mcp_eligible`) & Agent Sandbox Mode
- Regular shop creation (`seller/index.ts#L554`, `seller_lifecycle_service.ts#L381`) already passes `SELLER_INITIAL_REPUTATION` (`75`); explicitly pass `reputation_score` in the 2 Official Store initializers (`d1_service.ts#L2374`, `escrow_service.ts#L84`), and execute full **3-Way D1 Sync** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) adding `mcp_eligible INTEGER NOT NULL DEFAULT 0` and `mcp_quarantined_until TEXT` to `sellers`.
- Criteria for `mcp_eligible = 1`: `sellers.status = 'ACTIVE' AND is_vacation = 0 AND deleted_at IS NULL AND reputation_score >= 85` AND `COUNT(DISTINCT buyer_member_id) >= 3` orders with `UPPER(status) IN ('PAID','COMPLETED') AND reported_at IS NULL`.
- **Soft-Quarantine:** Demote `mcp_eligible = 0` + suspend `seller_api_keys` + write `security_logs` upon `>= 2` `REPORTED` orders from `>= 2` independent buyers (`members.trust_score >= 70`) within 24h or repeated duplicate/empty code uploads.
- **Agent Sandbox (`X-Mall-Mode: sandbox`):** Uses `mock_payment` and isolated `sbx_*` prefixes without touching real `seller_orders`/`seller_codes`/`trust_score_logs`.

### Stage 3 -- Autonomous Machine-to-Machine Commerce (`X402_DIRECT` P2P, WebMCP & Passkeys)

#### Batch 3.1. Non-Custodial `X402_DIRECT` Payments in `seller_crypto_service.ts`
- Extend `CryptoGatewayProvider` in `functions/services/seller_crypto_service.ts` (`L24`) to `'NOWPAYMENTS' | 'OXAPAY' | 'BINANCE_PAY' | 'X402_DIRECT'`.
- Complete **3-Way D1 Sync** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`): add `x402_wallet_address`, `x402_network` (`BASE_USDC | ARB_USDC | BSC_USDT`) to `seller_crypto_config` (do not require `api_key_encrypted` / `ipn_secret_encrypted` for `'X402_DIRECT'`; purge prior provider secrets on switch per `ISSUE-426`), and add unique index `(pay_currency, tx_hash) WHERE tx_hash IS NOT NULL` on `seller_crypto_transactions` (separate after `ALTER TABLE` per `ISSUE-410`).
- Maintain dedicated HTTPS RPC allowlist `ALLOWED_X402_RPC_HOSTS` (separate from `ALLOWED_CRYPTO_HOSTS` at `L26-L31`), validated via `ssrf_service.ts` + `redirect: 'manual'` + `4-6s` timeout.
- Upon finality matching `to_address == seller_wallet` + `amount >= expected_usd_cents` (respecting `ISSUE-426` FX Spread cap), lock unique `tx_hash` in `db.batch()` with `json('{"bad_invariant')` guard + `|malformed JSON` catch and call `settleDirectGatewayOrders` for atomic code delivery; return `202 CONFIRMING_ONCHAIN` with `Retry-After: 3` while confirmations are pending.

#### Batch 3.2. Browser Agent Optimization (WebMCP), Passkeys & `agent_consumables` Category
- Expose WebMCP tools on Storefront, auto-suppress welcome popups for automated agents, add Passkeys (WebAuthn), add `min_seller_trust_score` to *Personal Account API* (with 3-Way D1 Sync if adding columns), open `industry_id = 'agent_consumables'`, and visually verify via **Chrome DevTools MCP**.

### Stage 4 -- Leapfrog Capabilities (4 Pillars & Seller Remote MCP v2.0.1 Gold Master)

#### Batch 4.1. Per-Shop MCP Server (`POST /api/mcp/stores/:slug`, `/stores/:slug/llms.txt` & `/gian-hang/:slug/llms.txt`)
- **Exact Touchpoints:** `functions/api/stores/[slug]/index.ts` (`L49-L70`), `functions/routes/mcp_buyer_routes.ts` (register `POST /api/mcp/stores/:slug` ahead of `/api*` `404` around `_worker.ts#L2677-2678`), `functions/routes/agent_protocol_routes.ts` (support both `/stores/:slug/llms.txt` and storefront alias `/gian-hang/:slug/llms.txt` ahead of `env.ASSETS.fetch` around `_worker.ts#L3148-3149`, matching `/gian-hang/` SEO routing in `seo_entity_resolvers.ts`), `public/sw.js` (`L51-L59`), `functions/services/user_ai_api_service.ts` (`resolveUserAiEndpointPolicy` `L160-254`), `functions/services/cache_service.ts`.
- **3-Round Critique & Hardened Solution:**
  1. *Round 1 -- Trust-gate bypass:* Open endpoint strictly when `mcp_eligible = 1 AND status = 'ACTIVE' AND COALESCE(fraud_banned,0) = 0 AND is_vacation = 0` (matching `stores/[slug]/index.ts#L82`, rejecting `TRIAL`/`DORMANT`/`EXPIRED` with `403 SHOP_MCP_NOT_ELIGIBLE`).
  2. *Round 2 -- Indirect Prompt Injection & cross-shop `product_id` swap:* Every tool in `/api/mcp/stores/:slug` hard-binds `WHERE seller_id = scopedSeller.id` in SQL (ignoring client `seller_id`) and sanitizes descriptions via bounded `cleanText` inside non-executable data delimiters.
  3. *Round 3 -- Junk `slug` D1 scanning & `PUBLIC` `L253` fallthrough:* Cache shop profiles by `(slug, catalogEpoch)` in `caches.default` (with 60s `404` negative cache = `0` D1 reads under scan traffic) and explicitly map `/api/mcp/stores/*` -> `{ kind: 'SCOPED', scope: 'shopping' }` in `resolveUserAiEndpointPolicy`.

#### Batch 4.2. Pre-Delivery Liveness Verification & ECDSA P-256 Signed Receipts
- **Exact Touchpoints:** `functions/services/seller_gateway_shared.ts` (`settleDirectGatewayOrders` `L481-L664`, including affiliate branch `L508`), `functions/services/supplier_connector_service.ts` (HMAC + `ssrf_service.ts`), `schema/d1_prod_schema.sql`.
- **3-Round Critique & Hardened Solution:**
  1. *Round 1 -- Parallel code race during Hook & false `dead` flags:* Finalize payment settlement first and **atomically reserve the code via CAS (`status = 'RESERVED'` bound to `order_id`) BEFORE calling the Liveness Hook** (`MAX_LIVENESS_PROBES = 3`, `1,500ms` timeout per probe). Only a valid HMAC-signed `{"alive": false}` marks `status = 'RECALLED', recalled_at = nowIso` and claims the next `'IN_STOCK'` code; timeouts/`5xx` deliver the reserved code tagged `UNVERIFIED_TIMEOUT`; 3 consecutive dead codes exhausting stock post-payment triggers immediate Soft-Quarantine.
  2. *Round 2 -- Plaintext code leakage in transit:* Send only `{ product_id, code_id, code_hash, timestamp }` signed with HMAC-SHA256 over HTTPS (`ssrf_service.ts`, `redirect: 'manual'`), never decrypted plaintext codes.
  3. *Round 3 -- Web Crypto stability & key isolation:* Standardize strictly on **ECDSA P-256 (SHA-256)** via Web Crypto API using dedicated `RECEIPT_SIGNING_PRIVATE_KEY` (with `kid`, isolated from `JWT_SECRET`/`MARKETPLACE_CODE_KEY`), publishing the public key at `GET /.well-known/mall-receipt-pubkey.json` (ahead of `env.ASSETS.fetch` and bypassed in `public/sw.js#L51-L59`).

#### Batch 4.3. Instant Sub-50ms Zero-Polling Reverse Auction ("Standing Sealed-Floor Auto-RFQ")
- **Exact Touchpoints:** `functions/services/digital_offer_service.ts` (`digital_catalog_items`, `digital_offer_links`, `source_inventory_key` / `is_reseller_mirror` deduplication), `functions/api/realtime-events.ts`, `seller_products` (**3-Way D1 Sync** adding `rfq_floor_price_core`, `rfq_min_qty`, `rfq_enabled`).
- **3-Round Critique & Hardened Solution:**
  1. *Round 1 -- D1 storms & Durable Objects cost (Rule 15):* Avoid 15s waiting rooms -> store **Sealed Floor Prices (`rfq_floor_price_core`, `rfq_min_qty`, `rfq_enabled`)** on `seller_products` and match in `< 50ms` in a single HTTP request.
  2. *Round 2 -- Competitor floor probing & inventory lock spam:* Clear via **Vickrey** second-price rules without leaking competitor `rfq_floor_price_core`, issue an HMAC-signed `quote_token` (120s TTL), and lock stock only when Buyer AI creates a real order with the **single winning shop**.
  3. *Round 3 -- Phantom affiliate shill bids from shared inventory:* Deduplicate via `digital_catalog_items` + `source_inventory_key` in `digital_offer_service.ts` (at most 1 best eligible representative per physical inventory pool with `mcp_eligible = 1` and `IN_STOCK >= qty`).

#### Batch 4.4. Hourly Digital Resource Leasing for AI Agents (`PREPAID_HOURLY_AGENT` on `billing_service.ts`)
- **Exact Touchpoints:** `functions/services/billing_service.ts` (`L703`, `L785`, `L1325`, `L1346`, `L2123`, `L2126`, `L2184`), `functions/api/seller/products/index.ts` (`L238`) & `[id].ts` (`L478`), `supplier_connector_service.ts`, `.github/workflows/billing-sweep-cron.yml`, & `functions/api/cron/billing-sweep.ts` (`L42-L66`).
- **3-Round Critique & Hardened Solution:**
  1. *Round 1 -- `0 || 60` trap turning 0 min into 60 min & blocking `X402_DIRECT` shops:* Fix all **4 `grace_minutes` clamps (`L703, L1346, L2123, L2184`)** in `billing_service.ts` to use `?? 60` and permit `graceMinutes = 0` when `mode === 'PREPAID_CYCLE' && intervalHours < 24` (forbid `POSTPAID_DAILY` for `< 24h` cycles); relax both **`L2126`** and **`L1325` (`runBillingSweep`)** to allow shops with active **Direct SePay OR `X402_DIRECT`**, and wire cycle `#2+` renewals for `X402_DIRECT` at **`L785`**. *(Ops note: ensure `CRON_SECRET` >= 16 chars matches between Cloudflare Pages env and GitHub Actions Secrets so `billing-sweep-cron.yml` succeeds daily.)*
  2. *Round 2 -- `delivery_mode` alignment & exact-second revocation:* Require `delivery_mode` in `('WEBHOOK', 'REMOTE_MCP')` whenever `billing_interval_hours < 24` (forbidding static `'INVENTORY'`), defining HMAC events **`agent.provision`** (passing hard Unix `expires_at` so Seller servers self-revoke at second 0) and **`agent.revoke`** in `supplier_connector_service.ts`.
  3. *Round 3 -- Micro-transfer banking friction:* Prefer `X402_DIRECT` for single-hour renewals; for SePay/MoMo/Alipay, batch minimum hours to keep order total `>= 10,000 VND` (or `min_order_usd`).

#### Batch 4.5. Secure Seller Remote MCP Bridge & Self-Hostable Starter Kit (v2.0.1 Gold Master)
- **Exact Touchpoints:** `functions/services/supplier_connector_service.ts` (`L120-L157` `encryptSupplierSecret`/`decryptSupplierSecret`, `L283` `validateOutboundHttpsUrlWithDns`, `L342` `signHmacPayload`), `functions/services/seller_gateway_shared.ts` (`settleDirectGatewayOrders`), `functions/services/billing_service.ts`, `functions/routes/seller_portal_routes.ts`, `functions/api/seller/products/index.ts` (`L238`) & `[id].ts` (`L478`), `public/_routes.json`, `public/_headers`, `scripts/verify-and-apply-d1-migrations.mjs`, `scripts/tests/test_seller_portal_standalone.ts` (`L156, L189`).
- **5 Technical Locks in v2.0.1 (`0` external libraries, `dist/_worker.js < 8.20 MiB`):**
  1. **Reuse core crypto & SSRF shields:** Use `encryptSupplierSecret` / `decryptSupplierSecret` (`env.MCP_CREDENTIAL_MASTER_KEY || env.MARKETPLACE_CODE_KEY`, single `secret_encrypted TEXT NOT NULL` column, Fail-Closed if key < 16 chars) and `validateOutboundHttpsUrlWithDns`; enforce strict port **443** only for Remote MCP (blocking `8443`), block all platform domains (`*.pages.dev`, `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, `codegame.shop`), and enforce `redirect: "manual"` rejecting all `3xx`.
  2. **Dedicated `delivery_mode = 'REMOTE_MCP'` & shop-scoped unique `sku`:** Extend `seller_product_digital_configs.delivery_mode` with `'REMOTE_MCP'`. Require non-empty `seller_products.sku` (`^[A-Za-z0-9._-]{1,64}$`) unique per `seller_id` (`WHERE seller_id = ? AND sku = ? AND deleted_at IS NULL`).
  3. **Two-phase settlement (D1 CAS first, network call second) in `settleDirectGatewayOrders`:** Never put `fetch()` (`4,500ms`) inside `db.batch()`. Phase 1 atomically transitions `'PENDING_PAYMENT'` -> `'PAID'` with `pending_manual_code = 1` in D1; Phase 2 invokes `mall_provision_item` with `X-Mall-Idempotency-Key = "${orderId}:${itemId}:provision"`. On success, encrypt/store deliverables and set `pending_manual_code = 0`; on timeout/`5xx`/`CIRCUIT_OPEN`, keep `'PAID'` (`pending_manual_code = 1`) for safe retry/fulfillment.
  4. **Preserve 17 Seller Portal tabs & `0`-Worker CDN template hosting:** Embed Remote MCP config inside the existing Integrations/Webhooks/API tab (`ALL_SELLER_TABS.length === 17`), add `"/templates/*"` to `public/_routes.json` `exclude`, AND set `Content-Disposition: attachment` for `/templates/*` in `public/_headers` so `public/templates/seller-mcp-starter.mjs` serves straight from Cloudflare CDN.
  5. **4-part HMAC signature & anti-Tool-Poisoning:** Sign `${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}` in `X-Mall-Signature: sha256=<hex>` (+-300s). Call only 5 fixed tool names, cap response stream reads at `64 KB`, enforce strict integer/string schemas (`stock` `0..100000`, `WHERE seller_id = currentSellerId`), never feed raw shop responses into LLM prompts; trip `CIRCUIT_OPEN` for 5 minutes after 5 consecutive failures and prune `seller_mcp_call_logs` older than 30 days.

- **Standard 5-Tool JSON-RPC 2.0 Contract (`POST /mcp`):**

| Tool Name (`params.name`) | Trigger | Input Arguments (`params.arguments`) | Canonical Output (`result.structuredContent`) |
| :--- | :--- | :--- | :--- |
| `mall_verify_endpoint` | Seller clicks *Verify & Activate* | `{ "challenge": "random_string_16_to_256_chars" }` | `{ "ok": true, "challenge_echo": "<HMAC of sellerId.challenge>", "storage_mode": "D1" }` |
| `mall_pull_inventory` | Scheduled sync or *Sync Stock Now* | `{ "skus": ["sf4_vip", "ai_tool_1h"] }` | `{ "items": [{ "sku": "sf4_vip", "stock": 25, "updated_at": "..." }] }` |
| `mall_check_liveness` | Pre-delivery liveness probe (Batch 4.2, no plaintext code) | `{ "sku": "sf4_vip", "code_id": "c_12", "code_sha256": "..." }` | `{ "alive": true, "checked_at": "..." }` |
| `mall_provision_item` | Phase 2 after order settles `PAID` (`pending_manual_code = 1`) | `{ "order_id": "ORD-8892", "sku": "ai_tool_1h", "quantity": 2, "expires_at": 1797167400 }` | `{ "status": "PROVISIONED", "deliverables": [{ "unit_index": 0, "code_or_token": "...", "instructions": "...", "expires_at": 1797167400 }] }` |
| `mall_revoke_item` | Hourly lease expiry (Batch 4.4) or lease refund | `{ "order_id": "ORD-8892", "sku": "ai_tool_1h", "reason": "LEASE_EXPIRED" }` | `{ "status": "REVOKED", "revoked_count": 2, "revoked_at": "..." }` *(or `"NOT_APPLICABLE"` for static codes)* |

- **D1 Migration Design for Batch 4.5 (Full 3-Way D1 Sync: `functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`, separate `CREATE UNIQUE INDEX` per `ISSUE-410`, no `UNIQUE` constraint on log `idempotency_key`):**

```sql
CREATE TABLE IF NOT EXISTS seller_mcp_endpoints (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  secret_encrypted TEXT NOT NULL,
  enabled_capabilities TEXT NOT NULL DEFAULT '["INVENTORY","LIVENESS","PROVISION","REVOKE"]',
  status TEXT NOT NULL DEFAULT 'PENDING',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  circuit_open_until TEXT,
  last_verified_at TEXT,
  last_sync_at TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_seller_mcp_endpoints_seller_unique
  ON seller_mcp_endpoints(seller_id);

CREATE TABLE IF NOT EXISTS seller_mcp_call_logs (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  order_id TEXT,
  http_status INTEGER,
  duration_ms INTEGER NOT NULL,
  outcome TEXT NOT NULL,
  error_summary TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_created
  ON seller_mcp_call_logs(seller_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_seller_mcp_call_logs_seller_idem
  ON seller_mcp_call_logs(seller_id, idempotency_key);
```

- **Complete Reference Starter Kit `public/templates/seller-mcp-starter.mjs` (`v2.0.1` -- Fail-Closed `SHOP_D1`, consistent `mode` column on `shop_products` + durable `shop_leases`, atomic rollback when `quantity >= 2`, and `import("node:" + name)` compatible across Cloudflare Workers & Node.js 18+/v24):**

```javascript
/**
 * PINE UNIVERSAL MALL -- SELLER REMOTE MCP SERVER STARTER KIT (v2.0.1)
 * 0 external packages -- Runs on Cloudflare Workers (with D1 anti-oversell) or Node.js 18+/24+ (VPS).
 *
 * OPTION A -- DEPLOY ON CLOUDFLARE WORKERS (DURABLE FREE D1 SQLITE):
 *   1. Create D1 DB: `npx wrangler d1 create my-shop-mcp-db` and apply 4 tables:
 *      CREATE TABLE IF NOT EXISTS shop_products (sku TEXT PRIMARY KEY, mode TEXT NOT NULL DEFAULT 'STATIC_CODES', max_concurrent_leases INTEGER NOT NULL DEFAULT 50, instructions TEXT);
 *      CREATE TABLE IF NOT EXISTS shop_codes (id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT NOT NULL, code TEXT NOT NULL, instructions TEXT, status TEXT NOT NULL DEFAULT 'IN_STOCK', order_id TEXT);
 *      CREATE TABLE IF NOT EXISTS shop_leases (lease_key TEXT PRIMARY KEY, order_id TEXT NOT NULL, sku TEXT NOT NULL, token TEXT NOT NULL, instructions TEXT, expires_at INTEGER);
 *      CREATE TABLE IF NOT EXISTS shop_idempotency (idem_key TEXT PRIMARY KEY, response_json TEXT NOT NULL, created_at INTEGER NOT NULL);
 *   2. Bind `SHOP_D1` in `wrangler.toml`, set secrets `MALL_SIGNING_SECRET` and `MALL_SELLER_ID`.
 *   3. Deploy: `npx wrangler deploy seller-mcp-starter.mjs`
 *
 * OPTION B -- RUN ON NODE.JS 18+/24+ VPS (SINGLE PROCESS, PERSISTS JSON STATE TO DISK):
 *   `MALL_SIGNING_SECRET="secret_from_seller_portal" MALL_SELLER_ID="seller_xxx" node seller-mcp-starter.mjs`
 */

const DEMO_INVENTORY = {
  sf4_vip: {
    type: "STATIC_CODES",
    instructions: "Redeem code under Events -> Giftcode Redemption.",
    codes: ["SF4-VIP-2026-AAAA", "SF4-VIP-2026-BBBB", "SF4-VIP-2026-CCCC"],
  },
  ai_tool_1h: {
    type: "DYNAMIC_LEASE",
    maxConcurrentLeases: 50,
    activeLeases: new Map(),
    instructions: "Attach token via header Authorization: Bearer <token> when calling the API.",
  },
};

const DEMO_IDEMPOTENCY = new Map();
const MAX_CLOCK_SKEW_SECONDS = 300;
const textEncoder = new TextEncoder();

const MCP_TOOLS = [
  {
    name: "mall_verify_endpoint",
    description: "Verify Remote MCP endpoint ownership between Universal Mall and the Seller server.",
    inputSchema: {
      type: "object",
      properties: { challenge: { type: "string", minLength: 16, maxLength: 256 } },
      required: ["challenge"],
    },
  },
  {
    name: "mall_pull_inventory",
    description: "Pull real-time available stock counts for Seller SKUs.",
    inputSchema: {
      type: "object",
      properties: { skus: { type: "array", items: { type: "string" } } },
    },
  },
  {
    name: "mall_check_liveness",
    description: "Verify a digital code is still live prior to delivery without sending plaintext over the network.",
    inputSchema: {
      type: "object",
      properties: {
        sku: { type: "string" },
        code_id: { type: "string" },
        code_sha256: { type: "string" },
      },
      required: ["sku", "code_sha256"],
    },
  },
  {
    name: "mall_provision_item",
    description: "Dispense digital codes or mint hourly lease tokens after an order is paid.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        sku: { type: "string" },
        quantity: { type: "integer", minimum: 1, maximum: 100 },
        expires_at: { type: "integer" },
      },
      required: ["order_id", "sku", "quantity"],
    },
  },
  {
    name: "mall_revoke_item",
    description: "Revoke access/lease tokens upon lease expiration or refund.",
    inputSchema: {
      type: "object",
      properties: {
        order_id: { type: "string" },
        sku: { type: "string" },
        reason: { type: "string" },
      },
      required: ["order_id", "sku"],
    },
  },
];

async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, textEncoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(message) {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(message));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualString(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isRunningOnNode() {
  return typeof process !== "undefined" && Boolean(process.versions?.node);
}

function purgeExpiredDemoLeases(entry) {
  if (!entry || entry.type !== "DYNAMIC_LEASE") return;
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [k, lease] of entry.activeLeases.entries()) {
    if (lease.expires_at && lease.expires_at <= nowSec) entry.activeLeases.delete(k);
  }
}

function getDemoStockCount(entry) {
  if (!entry) return 0;
  if (entry.type === "STATIC_CODES") return entry.codes.length;
  if (entry.type === "DYNAMIC_LEASE") {
    purgeExpiredDemoLeases(entry);
    return Math.max(0, entry.maxConcurrentLeases - entry.activeLeases.size);
  }
  return 0;
}

function jsonRpcSuccess(id, payloadObj) {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(payloadObj) }],
        structuredContent: payloadObj,
      },
    }),
    { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

function jsonRpcError(id, code, message, httpStatus = 400) {
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }),
    { status: httpStatus, headers: { "Content-Type": "application/json; charset=utf-8" } }
  );
}

async function handleMcpRequest(request, env = {}, persistNodeState = null) {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/health") {
    return Response.json({
      ok: true,
      service: "pine-mall-seller-mcp",
      version: "2.0.1",
      storage: env.SHOP_D1 ? "D1" : isRunningOnNode() ? "NODE_FILE" : "IN_MEMORY_DEMO",
    });
  }
  if (request.method !== "POST") {
    return jsonRpcError(null, -32600, "Only POST requests are accepted for MCP protocol.", 405);
  }

  const signingSecret = env.MALL_SIGNING_SECRET || "";
  if (!signingSecret || signingSecret.length < 16) {
    return jsonRpcError(null, -32000, "MALL_SIGNING_SECRET (>= 16 chars) is not configured.", 500);
  }

  const rawBody = await request.text();
  const timestampHeader = request.headers.get("X-Mall-Timestamp") || "";
  const sellerIdHeader = request.headers.get("X-Mall-Seller-Id") || "";
  const idempotencyKey = request.headers.get("X-Mall-Idempotency-Key") || "";
  const signatureHeader = request.headers.get("X-Mall-Signature") || "";

  if (!sellerIdHeader || !idempotencyKey) {
    return jsonRpcError(null, -32001, "Missing X-Mall-Seller-Id or X-Mall-Idempotency-Key.", 401);
  }
  if (env.MALL_SELLER_ID && sellerIdHeader !== env.MALL_SELLER_ID) {
    return jsonRpcError(null, -32001, "X-Mall-Seller-Id does not match shop server configuration.", 401);
  }

  const reqTimestamp = Number(timestampHeader);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(reqTimestamp) || Math.abs(nowSeconds - reqTimestamp) > MAX_CLOCK_SKEW_SECONDS) {
    return jsonRpcError(null, -32001, "X-Mall-Timestamp missing or skewed beyond +-300 seconds.", 401);
  }

  const canonicalPayload = `${timestampHeader}.${sellerIdHeader}.${idempotencyKey}.${rawBody}`;
  const expectedSig = "sha256=" + (await hmacSha256Hex(signingSecret, canonicalPayload));
  if (!timingSafeEqualString(signatureHeader, expectedSig)) {
    return jsonRpcError(null, -32002, "Invalid X-Mall-Signature.", 401);
  }

  if (env.SHOP_D1) {
    const existing = await env.SHOP_D1.prepare(
      "SELECT response_json FROM shop_idempotency WHERE idem_key = ? LIMIT 1"
    ).bind(idempotencyKey).first();
    if (existing?.response_json) {
      return new Response(existing.response_json, {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "X-Idempotent-Replay": "true" },
      });
    }
  } else if (DEMO_IDEMPOTENCY.has(idempotencyKey)) {
    return new Response(DEMO_IDEMPOTENCY.get(idempotencyKey), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", "X-Idempotent-Replay": "true" },
    });
  }

  let rpc;
  try {
    rpc = JSON.parse(rawBody);
  } catch {
    return jsonRpcError(null, -32700, "Body is not valid JSON.", 400);
  }

  const { id, method, params } = rpc || {};

  if (method === "initialize") {
    return Response.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "pine-mall-seller-mcp-starter", version: "2.0.1" },
      },
    });
  }
  if (method === "tools/list") {
    return Response.json({ jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } });
  }
  if (method !== "tools/call") {
    return jsonRpcError(id, -32601, `Unsupported method: ${method}`, 404);
  }

  const toolName = params?.name;
  const args = params?.arguments || {};
  const hasPersistentStore = Boolean(env.SHOP_D1) || isRunningOnNode();
  const allowEphemeralDemo = String(env.ALLOW_IN_MEMORY_DEMO || "").toLowerCase() === "true";
  let responsePayload;

  if (toolName === "mall_verify_endpoint") {
    const challenge = typeof args.challenge === "string" ? args.challenge : "";
    if (challenge.length < 16 || challenge.length > 256) {
      return jsonRpcError(id, -32602, "Parameter challenge must be between 16 and 256 characters.", 400);
    }
    const challengeEcho = await hmacSha256Hex(signingSecret, `${sellerIdHeader}.${challenge}`);
    responsePayload = {
      ok: true,
      challenge_echo: challengeEcho,
      server_version: "2.0.1",
      storage_mode: env.SHOP_D1 ? "D1" : isRunningOnNode() ? "NODE_FILE" : "IN_MEMORY_DEMO",
    };
  } else if (toolName === "mall_pull_inventory") {
    const nowIso = new Date().toISOString();
    if (env.SHOP_D1) {
      const filterSet = Array.isArray(args.skus) && args.skus.length > 0 ? new Set(args.skus.map(String)) : null;
      const stockMap = new Map();
      const staticRows = await env.SHOP_D1.prepare(
        "SELECT sku, COUNT(*) AS stock FROM shop_codes WHERE status = 'IN_STOCK' GROUP BY sku"
      ).all();
      for (const r of staticRows.results || []) {
        stockMap.set(String(r.sku), Number(r.stock || 0));
      }
      try {
        await env.SHOP_D1.prepare(
          "DELETE FROM shop_leases WHERE expires_at IS NOT NULL AND expires_at <= ?"
        ).bind(nowSeconds).run();
        const prodRows = await env.SHOP_D1.prepare(
          "SELECT sku, mode, max_concurrent_leases FROM shop_products"
        ).all();
        for (const p of prodRows.results || []) {
          const pSku = String(p.sku);
          if (String(p.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
            const activeRow = await env.SHOP_D1.prepare(
              "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ?"
            ).bind(pSku).first();
            const maxCap = Math.max(0, Number(p.max_concurrent_leases ?? 50));
            stockMap.set(pSku, Math.max(0, maxCap - Number(activeRow?.cnt || 0)));
          } else if (!stockMap.has(pSku)) {
            stockMap.set(pSku, 0);
          }
        }
      } catch {}
      const items = Array.from(stockMap.entries())
        .filter(([sku]) => !filterSet || filterSet.has(sku))
        .map(([sku, stock]) => ({ sku, stock, updated_at: nowIso }));
      responsePayload = { items };
    } else {
      const filterSkus = Array.isArray(args.skus) && args.skus.length > 0 ? args.skus : Object.keys(DEMO_INVENTORY);
      const items = filterSkus
        .filter((sku) => Object.prototype.hasOwnProperty.call(DEMO_INVENTORY, sku))
        .map((sku) => ({ sku, stock: getDemoStockCount(DEMO_INVENTORY[sku]), updated_at: nowIso }));
      responsePayload = { items };
    }
  } else if (toolName === "mall_check_liveness") {
    const sku = String(args.sku || "");
    const targetHash = String(args.code_sha256 || "").toLowerCase();
    let alive = false;
    if (env.SHOP_D1) {
      const candidates = await env.SHOP_D1.prepare(
        "SELECT code FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK'"
      ).bind(sku).all();
      for (const row of candidates.results || []) {
        if ((await sha256Hex(String(row.code))) === targetHash) {
          alive = true;
          break;
        }
      }
      if (!alive) {
        try {
          const prod = await env.SHOP_D1.prepare(
            "SELECT mode, max_concurrent_leases FROM shop_products WHERE sku = ? LIMIT 1"
          ).bind(sku).first();
          if (String(prod?.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
            const activeRow = await env.SHOP_D1.prepare(
              "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ? AND (expires_at IS NULL OR expires_at > ?)"
            ).bind(sku, nowSeconds).first();
            alive = Number(activeRow?.cnt || 0) < Number(prod?.max_concurrent_leases ?? 50);
          }
        } catch {}
      }
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (entry?.type === "STATIC_CODES") {
        for (const plainCode of entry.codes) {
          if ((await sha256Hex(plainCode)) === targetHash) {
            alive = true;
            break;
          }
        }
      } else if (entry?.type === "DYNAMIC_LEASE") {
        alive = getDemoStockCount(entry) > 0;
      }
    }
    responsePayload = { alive, checked_at: new Date().toISOString() };
  } else if (toolName === "mall_provision_item") {
    if (!hasPersistentStore && !allowEphemeralDemo) {
      return jsonRpcError(
        id,
        -32010,
        "PERSISTENT_STORAGE_REQUIRED: Cloudflare Workers requires binding SHOP_D1 to prevent double-selling across isolates (or set ALLOW_IN_MEMORY_DEMO=true for sandbox testing only).",
        503
      );
    }
    const orderId = String(args.order_id || "");
    const sku = String(args.sku || "");
    const quantity = Math.max(1, Math.min(100, Math.floor(Number(args.quantity || 1))));
    const expiresAt = args.expires_at ? Number(args.expires_at) : null;

    if (env.SHOP_D1) {
      let prodMeta = null;
      try {
        prodMeta = await env.SHOP_D1.prepare(
          "SELECT mode, max_concurrent_leases, instructions FROM shop_products WHERE sku = ? LIMIT 1"
        ).bind(sku).first();
      } catch {}

      if (String(prodMeta?.mode || "").toUpperCase() === "DYNAMIC_LEASE") {
        await env.SHOP_D1.prepare(
          "DELETE FROM shop_leases WHERE sku = ? AND expires_at IS NOT NULL AND expires_at <= ?"
        ).bind(sku, nowSeconds).run();
        const activeRow = await env.SHOP_D1.prepare(
          "SELECT COUNT(*) AS cnt FROM shop_leases WHERE sku = ?"
        ).bind(sku).first();
        const maxCap = Math.max(0, Number(prodMeta?.max_concurrent_leases ?? 50));
        const available = Math.max(0, maxCap - Number(activeRow?.cnt || 0));
        if (available < quantity) {
          return jsonRpcError(id, -32005, `SKU ${sku} has insufficient concurrent lease capacity on SHOP_D1.`, 409);
        }
        const deliverables = [];
        const leaseInstructions = String(prodMeta?.instructions || "");
        for (let i = 0; i < quantity; i++) {
          const randomBytes = crypto.getRandomValues(new Uint8Array(18));
          const leaseToken = "lease_" + Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("");
          const leaseKey = `${orderId}:${i}`;
          await env.SHOP_D1.prepare(
            "INSERT OR REPLACE INTO shop_leases (lease_key, order_id, sku, token, instructions, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
          ).bind(leaseKey, orderId, sku, leaseToken, leaseInstructions, expiresAt).run();
          deliverables.push({
            unit_index: i,
            code_or_token: leaseToken,
            instructions: leaseInstructions,
            expires_at: expiresAt,
          });
        }
        responsePayload = {
          status: "PROVISIONED",
          order_id: orderId,
          sku,
          deliverables,
          remaining_stock: Math.max(0, available - quantity),
        };
      } else {
        const deliverables = [];
        const claimedIds = [];
        for (let i = 0; i < quantity; i++) {
          const claimed = await env.SHOP_D1.prepare(
            "UPDATE shop_codes SET status = 'SOLD', order_id = ? WHERE id = (SELECT id FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK' ORDER BY id ASC LIMIT 1) RETURNING id, code, instructions"
          ).bind(orderId, sku).first();
          if (!claimed) {
            // Atomically roll back partially claimed codes if stock runs out mid-batch when quantity >= 2
            if (claimedIds.length > 0) {
              const placeholders = claimedIds.map(() => "?").join(",");
              await env.SHOP_D1.prepare(
                `UPDATE shop_codes SET status = 'IN_STOCK', order_id = NULL WHERE id IN (${placeholders}) AND order_id = ?`
              ).bind(...claimedIds, orderId).run();
            }
            return jsonRpcError(id, -32005, `SKU ${sku} has insufficient stock on SHOP_D1.`, 409);
          }
          claimedIds.push(claimed.id);
          deliverables.push({
            unit_index: i,
            code_or_token: String(claimed.code),
            instructions: String(claimed.instructions || prodMeta?.instructions || ""),
            expires_at: expiresAt,
          });
        }
        const leftRow = await env.SHOP_D1.prepare(
          "SELECT COUNT(*) AS stock FROM shop_codes WHERE sku = ? AND status = 'IN_STOCK'"
        ).bind(sku).first();
        responsePayload = {
          status: "PROVISIONED",
          order_id: orderId,
          sku,
          deliverables,
          remaining_stock: Number(leftRow?.stock || 0),
        };
      }
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (!entry) return jsonRpcError(id, -32004, `SKU not found: ${sku}`, 404);
      if (getDemoStockCount(entry) < quantity) {
        return jsonRpcError(id, -32005, `SKU ${sku} has insufficient stock (needed ${quantity}).`, 409);
      }
      const deliverables = [];
      if (entry.type === "STATIC_CODES") {
        for (let i = 0; i < quantity; i++) {
          const code = entry.codes.shift();
          deliverables.push({ unit_index: i, code_or_token: code, instructions: entry.instructions });
        }
      } else if (entry.type === "DYNAMIC_LEASE") {
        for (let i = 0; i < quantity; i++) {
          const randomBytes = crypto.getRandomValues(new Uint8Array(18));
          const leaseToken = "lease_" + Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("");
          entry.activeLeases.set(`${orderId}:${i}`, { order_id: orderId, token: leaseToken, expires_at: expiresAt });
          deliverables.push({ unit_index: i, code_or_token: leaseToken, instructions: entry.instructions, expires_at: expiresAt });
        }
      }
      responsePayload = {
        status: "PROVISIONED",
        order_id: orderId,
        sku,
        deliverables,
        remaining_stock: getDemoStockCount(entry),
      };
    }
  } else if (toolName === "mall_revoke_item") {
    const orderId = String(args.order_id || "");
    const sku = String(args.sku || "");
    if (env.SHOP_D1) {
      const del = await env.SHOP_D1.prepare("DELETE FROM shop_leases WHERE order_id = ? AND sku = ?").bind(orderId, sku).run();
      const revokedCount = Number(del?.meta?.changes || 0);
      responsePayload = {
        status: revokedCount > 0 ? "REVOKED" : "NOT_APPLICABLE",
        order_id: orderId,
        revoked_count: revokedCount,
        revoked_at: new Date().toISOString(),
      };
    } else {
      const entry = DEMO_INVENTORY[sku];
      if (!entry) return jsonRpcError(id, -32004, `SKU not found: ${sku}`, 404);
      if (entry.type === "STATIC_CODES") {
        responsePayload = { status: "NOT_APPLICABLE", reason: "CANNOT_REVOKE_STATIC_CODE", order_id: orderId, revoked_count: 0 };
      } else {
        let revokedCount = 0;
        const prefix = `${orderId}:`;
        for (const k of Array.from(entry.activeLeases.keys())) {
          if (k === orderId || k.startsWith(prefix)) {
            entry.activeLeases.delete(k);
            revokedCount++;
          }
        }
        responsePayload = { status: "REVOKED", order_id: orderId, revoked_count: revokedCount, revoked_at: new Date().toISOString() };
      }
    }
  } else {
    return jsonRpcError(id, -32601, `Unknown tool: ${toolName}`, 404);
  }

  const res = jsonRpcSuccess(id, responsePayload);
  const serialized = await res.clone().text();
  if (env.SHOP_D1) {
    await env.SHOP_D1.prepare(
      "INSERT OR IGNORE INTO shop_idempotency (idem_key, response_json, created_at) VALUES (?, ?, ?)"
    ).bind(idempotencyKey, serialized, nowSeconds).run();
  } else {
    if (DEMO_IDEMPOTENCY.size >= 2000) DEMO_IDEMPOTENCY.delete(DEMO_IDEMPOTENCY.keys().next().value);
    DEMO_IDEMPOTENCY.set(idempotencyKey, serialized);
    if (typeof persistNodeState === "function") await persistNodeState();
  }
  return res;
}

export default {
  async fetch(request, env) {
    return handleMcpRequest(request, env);
  },
};

if (isRunningOnNode()) {
  const loadNodeBuiltin = (name) => import("node:" + name);
  Promise.all([
    loadNodeBuiltin("url"),
    loadNodeBuiltin("http"),
    loadNodeBuiltin("fs/promises"),
  ]).then(async ([urlMod, http, fs]) => {
    if (!process.argv[1] || import.meta.url !== urlMod.pathToFileURL(process.argv[1]).href) return;
    const stateFile = process.env.SHOP_STATE_FILE || "./shop-mcp-state.json";
    try {
      const saved = JSON.parse(await fs.readFile(stateFile, "utf8"));
      for (const [sku, data] of Object.entries(saved.inventory || {})) {
        if (!DEMO_INVENTORY[sku]) continue;
        if (DEMO_INVENTORY[sku].type === "STATIC_CODES" && Array.isArray(data.codes)) DEMO_INVENTORY[sku].codes = data.codes;
        else if (DEMO_INVENTORY[sku].type === "DYNAMIC_LEASE" && Array.isArray(data.leases)) DEMO_INVENTORY[sku].activeLeases = new Map(data.leases);
      }
      for (const [k, v] of saved.idempotency || []) DEMO_IDEMPOTENCY.set(k, v);
    } catch {}

    const persistNodeState = async () => {
      const snapshot = {
        inventory: Object.fromEntries(
          Object.entries(DEMO_INVENTORY).map(([sku, item]) => [
            sku,
            item.type === "STATIC_CODES" ? { codes: item.codes } : { leases: Array.from(item.activeLeases.entries()) },
          ])
        ),
        idempotency: Array.from(DEMO_IDEMPOTENCY.entries()),
      };
      await fs.writeFile(stateFile, JSON.stringify(snapshot, null, 2), "utf8");
    };

    const port = Number(process.env.PORT || 8788);
    http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const bodyBuf = Buffer.concat(chunks);
      const fullUrl = `http://${req.headers.host || "localhost"}` + (req.url || "/mcp");
      const webReq = new Request(fullUrl, {
        method: req.method,
        headers: req.headers,
        body: req.method === "GET" || req.method === "HEAD" ? undefined : bodyBuf,
      });
      const webRes = await handleMcpRequest(webReq, process.env, persistNodeState);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      res.end(Buffer.from(await webRes.arrayBuffer()));
    }).listen(port, () => {
      console.log(`[Pine Mall Seller MCP v2.0.1] Node 18+/24+ running at http://0.0.0.0:${port}/mcp (State: ${stateFile})`);
    });
  });
}
```

- **Reference GitHub Repositories for 47-Web Architecture:**
  - Official Cloudflare Workers MCP: [cloudflare/agents](https://github.com/cloudflare/agents) and [cloudflare/mcp-server-cloudflare](https://github.com/cloudflare/mcp-server-cloudflare)
  - OAuth 2.1 & AES-256-GCM on Workers: [iceener/streamable-mcp-server-template](https://github.com/iceener/streamable-mcp-server-template) and [MCPJam/mcp-app-workers-template](https://github.com/MCPJam/mcp-app-workers-template)
  - WebMCP in React 18 Browsers: [WebMCP-org/examples](https://github.com/WebMCP-org/examples) and [weihao-m/getwebmcp](https://github.com/weihao-m/getwebmcp)
  - Agentic Commerce, x402 & Supporting API Catalogs: [punkpeye/awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers), [modelcontextprotocol/servers](https://github.com/modelcontextprotocol/servers), [stripe/ai](https://github.com/stripe/ai), and [public-apis/public-apis](https://github.com/public-apis/public-apis)

### Stage 5 -- Multi-Format Digital Asset Infrastructure, Semantic Search & Long-Term Governance

Stage 5 completes 5 long-term ecosystem pillars with `0` external npm packages (using native Cloudflare Bindings `R2Bucket`, `VectorizeIndex`, `Ai` under strict **Rule 15 Optional Binding** mode plus Web Crypto API to keep `dist/_worker.js < 8.20 MiB` and ensure all `83+` local unit test suites fall back cleanly).

#### Batch 5.1. Cloudflare R2 Digital File Storage & Distribution + 15-Min Signed URLs + Release Versioning
- **Rule 15, `ISSUE-424` & Post-Split Route Ordering:** Use optional binding `env.DIGITAL_ASSETS_BUCKET` (`R2Bucket`, `0` bytes of `@aws-sdk/client-s3`, **never** enabling R2 in `wrangler.toml` / Production without owner Billing approval); on all upload/release routes, enforce Auth/RBAC (`401/403`) **BEFORE** checking `!env.DIGITAL_ASSETS_BUCKET` (`503 R2_BUCKET_NOT_CONFIGURED`). Place `/api/seller/products/:id/releases*` **ahead of `/api/seller/products/:id`** in `functions/routes/seller_portal_routes.ts` (`L110-L143`), and place `GET /api/downloads/:grantId` **ahead of `/api*` catch-all `404`** in `functions/_worker.ts` (around `L2677-2678`).
- Execute **3-Way D1 Sync** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) creating `seller_product_releases` and `digital_file_grants` (`ISSUE-410`); add `'R2_FILE'` to `delivery_mode` in `functions/api/seller/products/index.ts#L233-240` and `functions/api/products/[id].ts#L79-85`, wiring grant issuance into `functions/services/seller_gateway_shared.ts`.
- Stream uploads via `request.body.tee()` + parallel `computeStreamSha256Hex` (`typeof crypto.DigestStream === 'function'` on Workers, auto-falling back to `import('node:' + 'crypto')` `createHash('sha256')` on Node `v24` `tsx` where `crypto.DigestStream === undefined`); store under isolated keys `sellers/${sellerId}/products/${productId}/${version}/${safeFileName}` (rejecting raw executables `.exe, .bat, .cmd, .msi, .dll, .scr, .ps1, .vbs, .jar`), saving `sha256_hex`, `file_size_bytes`, SemVer `version`, and `changelog` in `seller_product_releases`.
- When an `R2_FILE` order settles `PAID`, issue `digital_file_grants` (`max_downloads` default `5`, `updates_policy: 'PINNED_VERSION' | 'LIFETIME_UPDATES'`); serve downloads via 15-minute HMAC-SHA256 Signed URL (`/api/downloads/:grantId`) with atomic CAS `download_count < max_downloads` streaming `r2Object.body` (`Cache-Control: private, no-store`). Embed release management UI in Seller Portal product editor (keeping `17` tabs).

#### Batch 5.2. License Metadata, Immutable Order Contract Snapshot & SLA Timer on `seller_disputes`
- **Product Metadata, 3-Way D1 Sync & Preserving `warranty_hours = 0`:** Execute **3-Way D1 Sync** (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) adding `license_type` (`'PERSONAL' | 'COMMERCIAL' | 'TEAM' | 'EXTENDED_RESELL'`), `artifact_format`, `refund_policy_code` (`'REPLACE_ON_DEFECT' | 'PRO_RATA_LEASE' | 'FINAL_AFTER_REVEAL'`), `compatibility_tags_json` (**do NOT duplicate** existing `warranty_hours`, supporting `0..8760` hours), and `sellers.seller_kyc_tier`. Fix `functions/services/seller_gateway_shared.ts#L606` from `|| 48` to **`?? 24`** so `warranty_hours = 0` is never coerced into 48h.
- **Freeze order terms (`contract_snapshot_json`):** On order creation, snapshot license terms, `warranty_hours`, `refund_policy_code`, `seller_kyc_tier`, and Non-Custodial direct-trade notice into `seller_orders.contract_snapshot_json`; update `functions/api/seller-orders/[id]/dispute.ts#L80-88` to read `warranty_hours` from `contract_snapshot_json` first (fallback to legacy column), exposing terms consistently on Checkout, `/.well-known/ucp`, and Buyer MCP `get_product_details`.
- **Extend `seller_disputes` directly (NO duplicate `order_disputes` table) & Non-Custodial Rule:**
  - Use `ALTER TABLE seller_disputes` to add **`seller_sla_deadline_at` (`created_at + 24h`), `sla_breached_at`, `evidence_json`, `resolution_action`**, alongside `ip_copyright_reports` (`IP_COPYRIGHT_REPORT`).
  - **Non-Custodial invariant (zero platform wallet auto-debit):** The platform never holds order funds and never auto-debits a platform wallet; provide **2 one-tap Seller resolution actions**: *(1) Issue replacement code / fresh file immediately* and *(2) Confirm direct external refund to Buyer (storing transaction ref/evidence in `evidence_json`)*. Breaching the 24h SLA marks `SLA_BREACHED`, records `sla_breached_at`, penalizes reputation, and triggers `Soft-Quarantine` (swept periodically via cron once `CRON_SECRET` is aligned across GitHub Actions & Cloudflare Pages).

#### Batch 5.3. Hybrid Semantic Search (Workers AI `@cf/baai/bge-m3` + Vectorize `topK: 24` + D1 RRF) & Zero-Result Demand Log
- **Rule 15 & 3-Way D1 Sync:** Both `env.AI` and `env.PRODUCT_VECTOR_INDEX` are optional bindings (gracefully falling back to `LEXICAL_ONLY`); create `zero_result_search_stats` via **3-Way D1 Sync**.
- On `APPROVED` product create/update, embed sanitized text asynchronously via `ctx.waitUntil` using `@cf/baai/bge-m3` (1024-dim multilingual) into `env.PRODUCT_VECTOR_INDEX`. On delete/pause, **or when a shop is locked (`fraud_banned = 1` / `SUSPENDED`) or persistently out of stock**, call `deleteByIds([productId])`.
- Wire directly into **`GET /api/search` inside `handleCustomerExperienceRoutes` (`functions/routes/customer_experience_routes.ts#L349, L402`, called from `_worker.ts` around `L2673-2674`)** and MCP `search_digital_goods`: query Vectorize (`topK: 24`), merge with D1 lexical results via Reciprocal Rank Fusion (`k = 60`), and always hydrate authoritative pricing, stock, and shop status from D1 Read Replica (`0` AI hallucinations).
- Log PII-scrubbed zero-result search queries (stripping emails, phones, bank numbers, tokens) into `zero_result_search_stats`, surfacing **"Top Unmet Buyer Searches"** in both **Seller Portal** (17 tabs preserved) and **Admin Console**.

#### Batch 5.4. 5-Tier Agent Governance & Human-in-the-Loop Approvals (100% Aligned with `user_ai_api_service.ts`)
- **Reuse existing `user_ai_api_keys` columns & JSON fields (`schema/d1_prod_schema.sql#L2387-2410` & `functions/services/user_ai_api_service.ts#L31-60, L734, L752`):**
  - `user_ai_api_keys` **ALREADY HAS** `wallet_permissions`, `daily_spend_limit`, `daily_spent_today`, `daily_spent_date`, and inside `wallet_permissions` JSON both **`wallet_permissions.auto_approve_pay`** (`L31, L55, L734`) and **`wallet_permissions.per_order_spend_limit`** (`L36, L52, L60, L752`).
  - **NEVER** add duplicate columns (`auto_approve_limit_core`, `daily_spend_cap_core`, `per_order_auto_approve_limit`); via **3-Way D1 Sync**, add **only 1 new column `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1`** on `user_ai_api_keys` plus table `agent_action_approvals`, reusing `wallet_permissions.auto_approve_pay`, `wallet_permissions.per_order_spend_limit`, and `daily_spend_limit`.
  - **Accumulate `daily_spent_today` (scoped to `daily_spent_date`) even on direct Non-Custodial orders (`Platform Wallet OFF`)** so `daily_spend_limit` genuinely caps agent spend.
  - Orders exceeding `wallet_permissions.per_order_spend_limit` (or `!wallet_permissions.auto_approve_pay`) or first-time purchases from a new seller when `require_confirm_new_seller = 1` create a 15-minute `agent_action_approvals` record returning `AWAITING_HUMAN_APPROVAL` + `approval_url` (register `/api/user/ai-approvals/*` ahead of `/api*` `404` around `_worker.ts#L2677-2678`).
  - In **`resolveUserAiEndpointPolicy` (`functions/services/user_ai_api_service.ts#L165-180`)**: add `/^\/api\/user\/ai-approvals(\/|$)/` to **`FORBIDDEN`** so `wcg_ai_usr_*` keys can never self-approve their own pending orders.
- **On `/api/mcp/seller` (`wcg_sk_*`):** Retain hard `403 INTERACTIVE_SESSION_REQUIRED` on bank/wallet/Remote MCP secret mutations; route deep discounts **`> 30%`** or bulk edits **`> 20` products/minute** into draft approval state for interactive Seller sign-off.

#### Batch 5.5. Encrypted D1 Disaster Recovery Backups to R2 (DR Drill) & Real Marketplace / AI KPI Dashboard
- **Rule 15 & Subrequest Cap Safety:** Use optional binding `env.BACKUP_R2_BUCKET` and key **`env.BACKUP_ENCRYPTION_KEY || env.MARKETPLACE_CODE_KEY`**. Build `functions/services/d1_backup_service.ts` reading via cursor pagination **`500` rows/D1 query**, batching & encrypting **`5,000` rows/chunk `.ndjson.gz.enc`** (`CompressionStream('gzip')` + `AES-256-GCM`) to `dr-backups/YYYY-MM-DD/` with `manifest.json` (`sha256` + row counts), supporting per-table execution via **`?table=<name>`** to avoid Workers subrequest/CPU ceilings.
- Target real **`seller_disputes`** (never fictional `order_disputes`) and bound `security_logs` to a **rolling `90`-day window**; ship `scripts/verify-dr-backup-restore.mjs` to test decryption & restore onto local SQLite.
- Expose `GET /api/admin/analytics/ai-marketplace-kpis` (ahead of `/api*` `404` around `_worker.ts#L2677-2678`, requiring `DASHBOARD_STATS_FULL`, daily rollups in `Asia/Ho_Chi_Minh`) and lazy-load the KPI card in Admin Console via `React.lazy()`.

### Stage 6 -- External Marketplace Link Listings & Automatic Source Classification (`EXTERNAL_LINK` -- v1.2 Final Gold Master, Order-Independent)

Stage 6 enables shops to list external marketplace products (Shopee, Amazon, TikTok Shop, Lazada, Tiki, AliExpress, Steam, Gumroad, etc.) with automatic platform detection, source badges, public guest platform filtering (no login required), and safe outbound redirection via `GET /api/out/:productId`. Stage 6 is **100% order-independent** (zero compile errors before or after Stages 2-5).

#### 6.1. Automatic Platform Classification Matrix & 3-Column Sync (`fulfillment_mode` + `delivery_type` + `delivery_mode`)

The system synchronizes **`seller_products.fulfillment_mode = 'EXTERNAL_LINK'`**, **`seller_products.delivery_type = 'EXTERNAL'`** (matching `delivery_type TEXT NOT NULL DEFAULT 'AUTO'` at `functions/api/seller/products/index.ts#L433` and `functions/api/seller/products/[id].ts#L431`), AND **`seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`** (`src/components/seller/SellerProductEditorModal.tsx#L300-332`). When reverting a listing **from `EXTERNAL_LINK` back to on-platform fulfillment** (`AUTO_VAULT`, `WEBHOOK`, `MANUAL_SERVICE`, `SHIPPING`, etc.), `[id].ts#L431` clears **`external_url = NULL, external_platform = NULL, external_domain = NULL` and restores canonical `delivery_type` (`'AUTO'` or `'MANUAL'`)**.

Frontend (`0ms` preview) and Backend (D1 source of truth) share exact hostname suffix matching (`host === domain || host.endsWith('.' + domain)`):

| Platform Code (`external_platform`) | Display Name | Root Domains | Official Shortlinks (`OFFICIAL_MARKETPLACE_SHORTENERS`) | Moderation & Display Policy |
| :--- | :--- | :--- | :--- | :--- |
| `SHOPEE` | Shopee | `shopee.vn`, `shopee.sg`, `shopee.co.th`, `shopee.com.my`, `shopee.ph`, `shopee.tw`, `shopee.com.br`, `shopee.co.id` | `shp.ee`, `s.shopee.vn`, `vn.shp.ee` | Standard `ACTIVE` flow (`TRIAL` -> `PENDING_REVIEW`); opens new tab preserving affiliate ref |
| `AMAZON` | Amazon | `amazon.com`, `amazon.co.jp`, `amazon.co.uk`, `amazon.de`, `amazon.sg`, `amazon.ca`, `amazon.com.au` | `amzn.to`, `a.co` | Standard flow; opens new tab to Amazon |
| `TIKTOK_SHOP` | TikTok Shop | `tiktok.com`, `shop.tiktok.com` | `vt.tiktok.com`, `vm.tiktok.com` | Standard flow; opens new tab to TikTok Shop |
| `LAZADA` | Lazada | `lazada.vn`, `lazada.sg`, `lazada.co.th`, `lazada.com.my`, `lazada.com.ph`, `lazada.co.id` | `s.lazada.vn`, `lzd.co` | Standard flow; opens new tab to Lazada |
| `TIKI` | Tiki | `tiki.vn` | `ti.ki` | Standard flow; opens new tab to Tiki |
| `ALIEXPRESS` | AliExpress | `aliexpress.com`, `vi.aliexpress.com` | `s.click.aliexpress.com`, `a.aliexpress.com` | Standard flow; opens new tab to AliExpress |
| `EBAY` | eBay | `ebay.com`, `ebay.co.uk`, `ebay.de`, `ebay.com.au` | `ebay.to` | Standard flow; opens new tab to eBay |
| `ETSY` | Etsy | `etsy.com` | `etsy.me` | Standard flow; opens new tab to Etsy |
| `GUMROAD` | Gumroad | `gumroad.com` (including `*.gumroad.com`) | *(None)* | Standard flow; opens new tab to Gumroad |
| `LEMON_SQUEEZY` | Lemon Squeezy | `lemonsqueezy.com` (including `*.lemonsqueezy.com`) | *(None)* | Standard flow; opens new tab to Lemon Squeezy |
| `STEAM` | Steam | `store.steampowered.com` | `s.team` | Standard flow; opens new tab to Steam |
| `GOOGLE_PLAY` | Google Play | `play.google.com` | *(None)* | Standard flow; opens new tab to Google Play |
| `APP_STORE` | App Store | `apps.apple.com` | *(None)* | Standard flow; opens new tab to Apple App Store |
| `OTHER_EXTERNAL` | External Web | Clean HTTPS port `443` domain verified against `scam_risk_service.ts` | *(Blind shortlinks banned)* | **Mandatory `PENDING_REVIEW`** even for `ACTIVE` shops; buyer click displays 1-tap domain prompt |

**Blocked blind third-party shorteners (`BLIND_SHORTENER_HOSTS`):**
`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl` -> `400 BLIND_SHORTENER_NOT_ALLOWED`.

#### 6.2. 5 Technical Locks Matched 100% Against Real Source Lines

1. **`seller_products.status = 'APPROVED'` & All 4 Admin `bumpCatalogEpoch` Calls:**
   - Matches `schema/d1_prod_schema.sql#L1669`: public queries and `GET`/`HEAD /api/out/:productId` require **`UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL`** and **`UPPER(s.status) IN ('ACTIVE', 'TRIAL') AND COALESCE(s.fraud_banned, 0) = 0 AND COALESCE(s.is_vacation, 0) = 0 AND s.deleted_at IS NULL`**.
   - Add `await bumpCatalogEpoch(env.DB)` across all **4 Admin routes** (`functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts`) plus Seller create/edit/pause/unpause/soft-delete in `functions/api/seller/products/index.ts` & `[id].ts`.
2. **`ssrf_service.ts`, Single-Object `lookupIdentifierRisk` Guarded by `PEPPER_SALT`, & Shortlink `403` Fallback:**
   - Import **`isSafeExternalUrl`** (`L235`) and **`resolveAndValidateHostDns`** (`L279`) from **`functions/services/ssrf_service.ts`**; enforce `https:` and `port === '' || port === '443'`, disallow credentials, raw IPs/localhost, and platform domains (`*.pages.dev`, `codegame.shop`).
   - Invoke single-object `lookupIdentifierRisk` (`functions/services/scam_risk_service.ts#L1963-1982`) behind `isPepperSaltConfigured(env)` so unit tests lacking `PEPPER_SALT` do not throw `ScamRiskConfigError`:
     ```ts
     if (isPepperSaltConfigured(env)) {
       const risk = await lookupIdentifierRisk({
         db: env.DB,
         env,
         idType: 'DOMAIN',
         rawValue: candidateHost,
       });
       // Confirmed scam / high-risk domain -> return 400 SCAM_DOMAIN_BLOCKED + write security_logs
     }
     ```
   - For `OFFICIAL_MARKETPLACE_SHORTENERS`: follow up to `3` hops (`redirect: 'manual'`, `AbortSignal.timeout(2500)`, `res.body?.cancel()`). Block cross-ecosystem/SSRF/scam `Location` headers with `400 SHORTLINK_DESTINATION_MISMATCH`; soft-fallback to the official shortlink when upstream CDNs return `403`/`429`/`5xx`/timeout/challenge without foreign `Location`. Allow injectable `fetchImpl`/`dnsResolver` mocks for offline unit tests.
3. **Both SQL Queries in `d1_service.ts` (~`49 KB` Lean), `snake_case` in `dataService.ts`, & Edit Form Prefill:**
   - Add `sp.fulfillment_mode, sp.external_platform, sp.external_domain` to **both primary (`L7955-8029`) AND fallback (`L8147-8158`) queries** in `loadAllStoreProductsD1` (`functions/services/d1_service.ts`), never exposing raw `external_url` on `/api/sync-lite` (only owner `GET /api/seller/products*` and Admin return `external_url`).
   - In `src/services/dataService.ts` (`L3150-3166`): inspect both `snake_case` and `camelCase` (`String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK'`) in `.sort()` (`L3157-3162`) so external listings rank with in-stock items while keeping truthful `stock_quantity = 0`; prioritize `fulfillment_mode === 'EXTERNAL_LINK'` over `delivery_type` on UI cards.
   - In `src/components/seller/SellerProductEditorModal.tsx` (`L137-140`): restore `'EXTERNAL_LINK'` mode and saved `external_url` on edit.
4. **Lock Real Cart (`cart/items/*`), Orders (`seller-orders/*`), Resell, Deal Hunter & `OFF_PLATFORM_LURE` Tuning:**
   - Enforcing `ISSUE-424` (Auth `401/403` first), lock `EXTERNAL_LINK` at all **6 on-platform transaction gates**:
     1) `functions/api/seller-orders/multi.ts` (`L385` -> `409 EXTERNAL_LISTING_REDIRECT_ONLY` + `outbound_path`);
     2) `functions/api/seller-orders/index.ts` (`L230` -> `409`);
     3) `functions/api/cart/items/index.ts` (`POST` -> `409`), `functions/api/cart/items/[id].ts` (`PUT` -> `409`), while `functions/api/cart/sync.ts` and `loadLiveProductsMap` in `functions/api/cart/index.ts` (`L50`) **gracefully strip** `EXTERNAL_LINK` IDs without breaking remaining cart items;
     4) `functions/api/seller/products/[id]/resell.ts` (`L40` -> `400 EXTERNAL_LINK_RESELL_FORBIDDEN`, force `resell_enabled = 0`);
     5) `functions/api/seller/deal-hunter/offers.ts` (`400 EXTERNAL_LINK_DEAL_FORBIDDEN`);
     6) Buyer MCP `create_direct_order` (`409`) & force `rfq_enabled = 0` (when Stages 2/4 are active).
   - Keep `price_core > 0` required; in `functions/services/gemini_ai_service.ts` (`L1463`), exempt target marketplace mentions from `OFF_PLATFORM_LURE` on `EXTERNAL_LINK` listings while STILL hard-blocking personal phone/Zalo/Telegram/bank accounts; force `PENDING_REVIEW` for `OTHER_EXTERNAL` and `TRIAL` shops (cap `5` `EXTERNAL_LINK` items per `TRIAL` shop).
   - Extend `functions/services/search_service.ts` (`L217-253`, invoked via `GET /api/search` in `customer_experience_routes.ts#L349, L402`) to include `APPROVED` `seller_products` + `?external_platform=...`.
5. **`GET` / `HEAD /api/out/:productId`: Bot/Prefetch Filtering & `Referrer-Policy: strict-origin`:**
   - Register in `functions/_worker.ts` **ahead of `/api*` catch-all `404` (`Endpoint not found`, around `L2677-2678`)** (no `?url=`, auto-bypassed by `public/sw.js#L51-59`), cache via `caches.default` + `catalogEpoch`, enforce `outbound_redirect` bucket in `edge_rate_limit_service.ts`.
   - Increment `outbound_click_count` via `ctx.waitUntil` only on genuine user `GET` requests (ignoring `HEAD`, `Purpose/Sec-Purpose/X-Purpose: prefetch|preview`, `Moz-Prefetch`, and bot/preview UAs); return `302` with `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, `X-Robots-Tag: noindex, nofollow`.

#### 6.3. Stage 6 D1 Migration (Full 3-Way D1 Sync: `functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`)

```sql
ALTER TABLE seller_products ADD COLUMN external_url TEXT;
ALTER TABLE seller_products ADD COLUMN external_platform TEXT;
ALTER TABLE seller_products ADD COLUMN external_domain TEXT;
ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status
  ON seller_products(external_platform, status);
```

## Part IV. Copy-Paste Agent Execution Templates (`Template 0 -> Template 9B` -- Gold Master)

### Template 0 -- Close High-Traffic Branch & Clean Temp Artifacts (Run First)

```text
Inspect `git status --short`, finalize and run all verification gates for the in-progress high-traffic resilience changes (`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`: `_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`, `package.json`, `test_high_traffic_resilience.ts`), cleanly handle session docs (`GEMINI.md`, `docs/*_13_12.md`, `docs/*_14_12.md`), delete/exclude temp archive `47web_context_for_gemini.zip` (never commit `.zip` files), and commit cleanly to reach `DIRTY_FILES=0`. Once `git status` is clean, stop and deliver a 6-item report before starting `docs/MASTER_PLAN_47WEB.md` (v4.4.2 Final).
```

### Template 1 -- Stage 0: Token-Saving Harness Upgrades

```text
Verify clean `git status` (`DIRTY_FILES=0`), read `docs/MASTER_PLAN_47WEB.md` (Part II -- Stage 0), and implement harness upgrades without altering business logic:
1. Create `scripts/run-smart-tests.mjs` supporting `--quiet` (single summary line on PASS, full logs on FAIL) and `--changed` (mid-task quick check; pre-commit and core `functions/services/` changes always require `--all --quiet`). Add `"test:smart"` and `"test:quiet"` to `package.json`, preserving `npm test` and `AGENTS.md` §14.3 `docs/*.log` standards. Never target Preview/Prod D1 with load tests.
2. In `scripts/check-lean-budgets.cjs`: keep `10.00 MB` hard cap, align `dist/_worker.js` warning threshold to `8.20 MiB` (or `> +35 KB` jump) given `7.97 MiB` baseline.
3. Expand `scripts/check-hardcoded-i18n.cjs` to 100% of `src/**/*.tsx` with `scripts/i18n-baseline.json` ratchet (keeping `IN_SCOPE_UI_FILES` export intact for 4 legacy tests), and add `\uFFFD`/tofu glyph + adjacent duplicate `<svg>` button checks to `scripts/verify-visual-cdp.mjs`.
Run `npm run test:quiet` confirming full suite PASS and deliver a 6-item report.
```

### Template 2 -- Stage 0.5: Zero TypeScript Errors on Routes & Payment Services

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 0.5) and eliminate all TypeScript errors across `functions/routes/*` and `functions/services/seller_gateway_shared.ts`, `seller_sepay_service.ts`, `seller_crypto_service.ts`, `seller_alipay_service.ts`, `seller_momo_service.ts`, `seller_affiliate_service.ts` (no `@ts-ignore`/`any` masking auth or currency math). Run `npm run tsc:ratchet`, `npm run test:quiet`, and deliver a 6-item report.
```

### Template 3 -- Stage 1: Retire Game/Code (`410 Gone`), Wire `SecurityLogsModule.tsx`, Lock Sensitive `wcg_sk_*` & Ops Fixes

```text
Read `docs/MASTER_PLAN_47WEB.md` (Part III -- Stage 1, Batches 1.1, 1.2, 1.3) and implement:
1. Batch 1.1 (`410 Gone` aligned with `be0cda2b` split): add `isLegacyGamePortalEnabled(env)` (default `false`); return `410 Gone` across `functions/_worker.ts`, `functions/routes/game_icon_routes.ts` (`/game_icons/*`), `functions/routes/customer_experience_routes.ts` (`handleCommunityAndEngagementRoutes` `L61`: `/api/codes/today` `L336`), `functions/routes/seo_entity_resolvers.ts`, and public handlers (`/api/games*`, `/api/codes*`, `/api/code-reports*`, `/api/game-icon` `_worker.ts#L2335`); remove `/game_icons/` fallback from digital product cards (`universal-digital`) and strip `/game_icons/` cache branch in `public/sw.js#L72-L92` before returning `410`. On protected handlers (`games/upload-icon.ts`, `games/[slug]/comments/[id].ts` `customer_experience_routes.ts#L295,304`, `admin/free-codes/*`, `admin/crawler/*`), enforce `ISSUE-424` Auth/RBAC (`401/403`) BEFORE returning `410`; hide Game/Free Codes/Crawler in Storefront & Admin Sidebar; drop `games`/`codes` queries in `sync.ts`, `sync-lite.ts`, `dataService`; strip game URLs from `sitemap_routes.ts`; disable Crawler cron; default `game_slug = 'universal-digital'`; update the 4 test suites and `scripts/audit-hot-query-plans.mjs`.
2. Batch 1.2: lock `aiCskhEnabled` when `!geminiConfigured` in `MessagesModule.tsx`; report `DISABLED (Non-Custodial Direct Mode)` in `functions/api/admin/automation/status.ts` when `Platform Wallet OFF`; preserve `BLOCKED_GOOGLE_ROLES` for Admin Google OAuth.
3. Batch 1.3: wire `src/admin/modules/SecurityLogsModule.tsx` to live `GET /api/admin/security-logs` (`SECURITY_LOGS_FULL`), map `snake_case` (`actor_name`, `actor_email`, `target_id`, `ip_address`, `created_at`) to `camelCase`, wire `severity`/`search`/`page`/`limit`, localize all hardcoded UI strings (`L53-L170+`) across 6 locales; lock `wcg_sk_*` (`authType === 'STORE_API_KEY'`, even `scope = 'FULL'`) in `functions/services/store_api_service.ts` (`L205-218`) returning `403 INTERACTIVE_SESSION_REQUIRED` on write methods to `/api/seller/(sepay|crypto|momo|alipay|webhooks|mcp-endpoint|rotate-key|api-keys)` (plus `GET` on `api-keys|rotate-key` per `seller/api-keys/index.ts#L103`) while preserving masked read-only `GET` (`test_admin_and_user_api_rbac.ts#L1618`); log `security_logs` on payout changes & `AUTO_VAULT` deliveries; add `autoComplete` on secondary password fields and fix broken glyph characters.
Run `npm run test:quiet`, `npm run tsc:ratchet`, `npm run check:i18n`, `npm run check:locale-parity`, and Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), then submit a 6-item report.
```

### Template 4 -- Stage 2: UCP, Markdown for Agents, `/api/mcp/buyer`, `/api/mcp/seller`, Trust Gate & Sandbox

```text
Read `docs/MASTER_PLAN_47WEB.md` (Part III -- Stage 2, Batches 2.1, 2.2, 2.3) and implement with `0` external libraries and `0` TS errors on new files:
1. Create `functions/routes/agent_protocol_routes.ts` (`/.well-known/ucp`, `/llms.txt`, `Accept: text/markdown` including `/gian-hang/*`) via `caches.default` + `getCatalogEpoch(env.DB)` ahead of `resolveEdgeGeoLanguageRedirect` and `env.ASSETS.fetch` (`_worker.ts` around `L3148-3149`), add bypasses for `/.well-known/` and `*/llms.txt` in `public/sw.js#L51-L59`, and attach `agent_discovery` rate limit bucket.
2. Register 2 lean JSON-RPC 2.0 endpoints in `functions/_worker.ts` ahead of `/api*` catch-all `404` (`Endpoint not found`, around `L2677-2678`):
   - `POST /api/mcp/buyer` (`wcg_ai_usr_*`): explicitly declare scope `'shopping'` in `resolveUserAiEndpointPolicy` (never falling through to `PUBLIC` L253) and add `/^\/api\/mcp\/seller(\/|$)/` to `forbidden`.
   - `POST /api/mcp/seller` (`wcg_sk_*`): validate scopes (`FULL`/`PRODUCTS`/`CODES`/`ORDERS`/`READ_ONLY`) via `store_api_service.ts`, deriving `seller_id` strictly from D1.
3. Complete 3-Way D1 Sync (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) for `mcp_eligible` (default `0`), `mcp_quarantined_until` on `sellers`, explicitly pass `reputation_score` in Official Store creation (`d1_service.ts` L2374, `escrow_service.ts` L84), enforce `mcp_eligible = 1` eligibility, implement Soft-Quarantine logging to `security_logs`, and expose isolated `X-Mall-Mode: sandbox` (`sbx_*`).
Write tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, and deliver a 6-item report.
```

### Template 5 -- Stage 3: Non-Custodial P2P `X402_DIRECT` & WebMCP

```text
Read `docs/MASTER_PLAN_47WEB.md` (Part III -- Stage 3, Batches 3.1 & 3.2) and implement:
1. Extend `CryptoGatewayProvider` in `seller_crypto_service.ts` (L24) with `'X402_DIRECT'`; complete 3-Way D1 Sync (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) adding `x402_wallet_address`, `x402_network` (`BASE_USDC` | `ARB_USDC` | `BSC_USDT`) to `seller_crypto_config` (not requiring `api_key_encrypted`/`ipn_secret_encrypted` for `X402_DIRECT`, scrubbing legacy secrets on switch per `ISSUE-426`) and unique index `(pay_currency, tx_hash)` on `seller_crypto_transactions` (separate after `ALTER TABLE` per `ISSUE-410`).
2. Add `ALLOWED_X402_RPC_HOSTS` allowlist checked via `ssrf_service.ts` (`redirect: 'manual'`, `4-6s` timeout); return HTTP `402` pointing to `gateway_payee_seller_id` honoring `ISSUE-426` FX Spread cap; return `202 CONFIRMING_ONCHAIN` (`Retry-After: 3`) before finality; upon finality lock replay inside `db.batch()` using `json('{"bad_invariant')` + `|malformed JSON` catch and invoke `settleDirectGatewayOrders`.
3. Add Storefront `WebMCP`, auto-hide welcome modals for automated agents, add `min_seller_trust_score` for `wcg_ai_usr_*`, open `agent_consumables` category, and update all 6 locales in `src/locales/*.json`.
Write `tx_hash` anti-replay tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, verify Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 6A -- Batch 4.1: Per-Shop MCP Server (`POST /api/mcp/stores/:slug` & `/gian-hang/:slug/llms.txt`)

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 4 -- Batch 4.1) and implement per-shop MCP endpoints:
1. Expose `POST /api/mcp/stores/:slug` (ahead of `/api*` `404` around `_worker.ts#L2677-2678`), `GET /stores/:slug/llms.txt`, and storefront alias `GET /gian-hang/:slug/llms.txt` (ahead of `env.ASSETS.fetch` around `_worker.ts#L3148-3149`, bypassed in `public/sw.js#L51-L59`): serve strictly when `mcp_eligible = 1 AND status = 'ACTIVE' AND COALESCE(fraud_banned,0) = 0 AND is_vacation = 0` (matching `stores/[slug]/index.ts` L82, else `403 SHOP_MCP_NOT_ELIGIBLE`); exempt all `*/llms.txt` paths from `resolveEdgeGeoLanguageRedirect`.
2. Hard-bind `WHERE seller_id = scopedSeller.id` on every tool, sanitize text against Indirect Prompt Injection, cache profiles by `(slug, catalogEpoch)` in `caches.default` (with 60s `404` negative cache), and explicitly assign `'shopping'` scope in `resolveUserAiEndpointPolicy`.
Write cross-shop isolation tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, and deliver a 6-item report.
```

### Template 6B -- Batch 4.2: Pre-Delivery Liveness Hook (CAS Lock) & ECDSA P-256 Signed Receipts

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 4 -- Batch 4.2) and implement pre-delivery liveness + signed receipts:
1. In `settleDirectGatewayOrders` (`seller_gateway_shared.ts`), atomically reserve codes via CAS (`status = 'RESERVED'` bound to `order_id`) BEFORE invoking the HTTPS Liveness Hook (`ssrf_service.ts`, `redirect: 'manual'`, HMAC signed, sending only `code_id` + `code_hash`, max 3 probes x `1500ms`). On valid `{"alive": false}`, mark `status = 'RECALLED', recalled_at = nowIso` and claim the next code; on timeout deliver with `UNVERIFIED_TIMEOUT`; on 3 consecutive dead codes depleting stock post-payment trigger Soft-Quarantine.
2. Implement **ECDSA P-256 (SHA-256)** receipt signing via Web Crypto API (`RECEIPT_SIGNING_PRIVATE_KEY` + `kid`) and publish `GET /.well-known/mall-receipt-pubkey.json` (ahead of `env.ASSETS.fetch` and bypassed in `public/sw.js#L51-L59`).
Write tests covering all 4 scenarios on `createProdSchemaD1Harness()`, run `npm run test:quiet`, and deliver a 6-item report.
```

### Template 6C -- Batch 4.3: Instant Sub-50ms Reverse Auction (Standing Sealed-Floor Auto-RFQ)

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 4 -- Batch 4.3) and implement zero-polling Auto-RFQ over `digital_offer_service.ts`:
1. Complete 3-Way D1 Sync (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) adding `rfq_enabled INTEGER DEFAULT 0`, `rfq_floor_price_core INTEGER`, `rfq_min_qty INTEGER DEFAULT 1` to `seller_products`, plus Seller floor-price configuration tool in `POST /api/mcp/seller`.
2. Add `submit_buy_intent` tool to `POST /api/mcp/buyer`: match instantly across `digital_offer_links` / `digital_catalog_items` (deduplicating `source_inventory_key`, filtering `mcp_eligible = 1`, `sellers.status = 'ACTIVE'`, `IN_STOCK >= qty`), compute Vickrey price without exposing `rfq_floor_price_core`, return HMAC `quote_token` (120s TTL), and lock stock only on real order placement for the single winning shop.
Write tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, and deliver a 6-item report.
```

### Template 6D -- Batch 4.4: Hourly AI Resource Leasing (`PREPAID_HOURLY_AGENT`)

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 4 -- Batch 4.4) and extend `billing_service.ts` for hourly leasing (`billing_interval_hours < 24`):
1. Fix all 4 `grace_minutes` clamps in `billing_service.ts` (`L703`, `L1346`, `L2123`, `L2184`) from `|| 60` to `?? 60`, allowing `graceMinutes = 0` when `mode === 'PREPAID_CYCLE' && intervalHours < 24` (blocking `POSTPAID_DAILY` for `< 24h`); relax both `L2126` and `L1325` (`runBillingSweep`) to accept active Direct SePay OR `X402_DIRECT` shops, and wire cycle #2+ `X402_DIRECT` renewals at `L785`.
2. Enforce `delivery_mode` in `('WEBHOOK', 'REMOTE_MCP')` for `< 24h` plans (blocking `'INVENTORY'`), define `agent.provision` (with `expires_at`) and `agent.revoke` in `supplier_connector_service.ts`, and batch minimum hours (`>= 10,000 VND`) for SePay/MoMo/Alipay renewals.
Write tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, and deliver a 6-item report.
```

### Template 7A -- Batch 4.5 (Backend): Seller Remote MCP Bridge (`supplier_connector_service.ts`)

```text
Verify clean working tree (`DIRTY_FILES=0`). Read `docs/MASTER_PLAN_47WEB.md` (Stage 4 -- Batch 4.5) and implement the Backend layer with `0` external libraries and `0` new TypeScript errors:
1. Complete 3-Way D1 Sync (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) for `seller_mcp_endpoints` (single `secret_encrypted` column) and `seller_mcp_call_logs` (NO `UNIQUE` on `idempotency_key`, separate `CREATE UNIQUE INDEX` per `ISSUE-410`).
2. Add `'REMOTE_MCP'` to `delivery_mode` (`seller/products/index.ts` L238, `[id].ts` L478, alongside `'WEBHOOK'` for `< 24h` hourly leases); require non-empty `seller_products.sku` unique within `seller_id`.
3. Create `functions/services/seller_remote_mcp_service.ts` reusing `encryptSupplierSecret`/`decryptSupplierSecret` and `validateOutboundHttpsUrlWithDns`: enforce port `443` only (block `8443`), block platform domains (`*.pages.dev`, `codegame.shop`), `redirect: 'manual'`, `4500ms` timeout, `64 KB` stream cap; 4-part HMAC-SHA256 `${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}` for 5 fixed tools; 5-min `CIRCUIT_OPEN` after 5 consecutive failures.
4. Implement 2-phase fulfillment in `settleDirectGatewayOrders` (Phase 1 D1 CAS `'PAID'` + `pending_manual_code = 1`; Phase 2 `mall_provision_item`, keeping `'PAID'` on timeout for safe retry). Expose Seller config APIs in `seller_portal_routes.ts` honoring `ISSUE-424`.
Write tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, and deliver a concise 6-item report.
```

### Template 7B -- Batch 4.5 (Seller Portal UI): Starter Kit v2.0.1 (`/templates/*`) & UI Preserving 17 Tabs

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 4 -- Batch 4.5) and implement Seller Portal UI for Remote MCP:
1. Save the canonical `v2.0.1` starter kit at `public/templates/seller-mcp-starter.mjs` (`shop_products.mode`, `INSERT OR REPLACE INTO shop_leases`, atomic rollback when `quantity >= 2`, `import("node:" + name)`, verified via `node --check public/templates/seller-mcp-starter.mjs`), add `"/templates/*"` to `public/_routes.json` `exclude`, and set `Content-Disposition: attachment` for `/templates/*` in `public/_headers` (0 `_worker.ts` invocations).
2. Embed the "Remote MCP Inventory & Fulfillment Bridge" panel inside the existing Integrations/Webhooks/API tab of Seller Portal (PRESERVE `ALL_SELLER_TABS.length === 17`), translating all 6 locales in `src/locales/*.json` (`0` `check:i18n` errors, `0` new TS errors).
Run `npm run test:quiet` (`test_seller_portal_standalone.ts` PASS), `npm run check:i18n`, `npm run check:locale-parity`, check `dist/_worker.js` budget, verify Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a concise 6-item report.
```

### Template 8A -- Batch 5.1: Cloudflare R2 Digital File Delivery + 15-Min Signed URLs + Versioning (Rule 15)

```text
Ensure `DIRTY_FILES=0`. Read `docs/MASTER_PLAN_47WEB.md` (Stage 5 -- Batch 5.1) and implement digital file distribution over optional binding `env.DIGITAL_ASSETS_BUCKET` (`R2Bucket`, `0` `@aws-sdk`, `0` new TS errors, strictly observing **Rule 15** -- never enable R2 Billing in `wrangler.toml`/Production without approval):
1. Complete 3-Way D1 Sync (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) for `seller_product_releases` and `digital_file_grants` (`ISSUE-410`); add `'R2_FILE'` to `delivery_mode` at `seller/products/index.ts#L233-240` and `products/[id].ts#L79-85`.
2. Create `functions/services/r2_digital_delivery_service.ts` enforcing `ISSUE-424` (Auth/RBAC `401/403` BEFORE `503` when `DIGITAL_ASSETS_BUCKET` is unbound), place `/api/seller/products/:id/releases*` ahead of `/api/seller/products/:id` in `functions/routes/seller_portal_routes.ts` (`L110-L143`), place `GET /api/downloads/:grantId` ahead of `/api*` `404` in `functions/_worker.ts` (around `L2677-2678`), stream upload via `request.body.tee()` + `computeStreamSha256Hex` (`crypto.DigestStream` on Workers, `import('node:' + 'crypto')` fallback on Node v24 `tsx`), block dangerous executables (`.exe, .bat, .cmd, .msi, .dll, .scr, .ps1, .vbs, .jar`), wire `digital_file_grants` into `seller_gateway_shared.ts`, and serve 15-min HMAC Signed URLs incrementing `download_count` via CAS + streaming `r2Object.body` (`Cache-Control: private, no-store`).
3. Embed R2 release management UI inside Seller Portal product editor (preserve `ALL_SELLER_TABS.length === 17`) across all 6 locales.
Write tests with mock `R2Bucket` on `createProdSchemaD1Harness()`, run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, verify Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 8B -- Batch 5.2: License Metadata, Order Contract Snapshot & `seller_disputes` SLA Clock

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 5 -- Batch 5.2) and implement:
1. Complete 3-Way D1 Sync (`functions/migrations/0093+_*.sql` + `schema/d1_prod_schema.sql` + `scripts/verify-and-apply-d1-migrations.mjs`) adding `license_type`, `artifact_format`, `refund_policy_code`, `compatibility_tags_json` (do NOT duplicate `warranty_hours`), `sellers.seller_kyc_tier`, `seller_orders.contract_snapshot_json`, `ALTER TABLE seller_disputes` (do NOT create `order_disputes`) adding `seller_sla_deadline_at` (`created_at + 24h`), `sla_breached_at`, `evidence_json`, `resolution_action`, plus `ip_copyright_reports`.
2. Fix `seller_gateway_shared.ts#L606` from `|| 48` to `?? 24` preserving `warranty_hours = 0`, and update `functions/api/seller-orders/[id]/dispute.ts#L80-88` to read `warranty_hours` from `contract_snapshot_json` (legacy fallback). Respect **Non-Custodial zero platform debit**: add 2 one-tap Seller resolution actions (*Replace code/file* and *Confirm direct refund with evidence in `evidence_json`*); mark `SLA_BREACHED` after 24h, record `sla_breached_at`, penalize reputation + trigger Soft-Quarantine; update all 6 locales.
Write tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, verify Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 8C -- Batch 5.3: Hybrid Semantic Search (`@cf/baai/bge-m3` + Vectorize `topK: 24` + D1 RRF) & Zero-Result Demand UI (Rule 15)

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 5 -- Batch 5.3) and implement under **Rule 15** (both `env.AI` and `env.PRODUCT_VECTOR_INDEX` optional, never enable Billing unapproved, fallback `LEXICAL_ONLY`):
1. Complete 3-Way D1 Sync creating `zero_result_search_stats` (PII-scrubbed) and create `functions/services/hybrid_search_service.ts`: embed `APPROVED` products via `@cf/baai/bge-m3` in `ctx.waitUntil`; call `deleteByIds([productId])` on delete/pause, `fraud_banned = 1` / `SUSPENDED` shop lock, or prolonged out-of-stock.
2. Wire into `GET /api/search` inside `handleCustomerExperienceRoutes` (`functions/routes/customer_experience_routes.ts#L349, L402`), querying `PRODUCT_VECTOR_INDEX.query` with `topK: 24`, combining with D1 lexical search via Reciprocal Rank Fusion (`k = 60`), always hydrating live price/stock from D1 Read Replica.
3. Add "Top Unmet Buyer Searches" UI in both Seller Portal (keep 17 tabs) and Admin Console across all 6 locales.
Write tests for RRF and `LEXICAL_ONLY` fallback, run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, verify Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 8D -- Batch 5.4: 5-Tier Agent Governance & Human-in-the-Loop Approvals (`user_ai_api_service.ts`)

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 5 -- Batch 5.4) and implement:
1. Cross-check `schema/d1_prod_schema.sql#L2387-2410` and `functions/services/user_ai_api_service.ts` (`L31-60, L734, L752`): reuse existing `daily_spend_limit`, `daily_spent_today`, `daily_spent_date`, and JSON keys `wallet_permissions.auto_approve_pay` + `wallet_permissions.per_order_spend_limit` on `user_ai_api_keys` (NEVER add duplicate columns); complete 3-Way D1 Sync adding only `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1` and table `agent_action_approvals`, accumulating `daily_spent_today` even for Non-Custodial direct orders (`Platform Wallet OFF`).
2. Register `/api/user/ai-approvals/*` ahead of `/api*` `404` in `functions/_worker.ts` (around `L2677-2678`), return `AWAITING_HUMAN_APPROVAL` + 15-min `approval_url`, and add `/^\/api\/user\/ai-approvals(\/|$)/` to `FORBIDDEN` in `resolveUserAiEndpointPolicy` (`user_ai_api_service.ts#L165-180`) so `wcg_ai_usr_*` keys cannot self-approve.
3. On `/api/mcp/seller` (`wcg_sk_*`): preserve `403 INTERACTIVE_SESSION_REQUIRED` for payout/wallet/Remote MCP secret mutations; hold deep discounts `> 30%` or bulk edits `> 20` products/min as drafts pending Seller UI approval; update all 6 locales.
Write tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, verify Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 8E -- Batch 5.5: Encrypted D1 DR Backups to R2 & Marketplace / AI KPI Panel (Rule 15)

```text
Read `docs/MASTER_PLAN_47WEB.md` (Stage 5 -- Batch 5.5) and implement under **Rule 15** (optional `env.BACKUP_R2_BUCKET`, key `env.BACKUP_ENCRYPTION_KEY || env.MARKETPLACE_CODE_KEY`):
1. Create `functions/services/d1_backup_service.ts` reading `500` rows/cursor query, batching `5,000` rows/chunk `.ndjson.gz.enc` (`CompressionStream('gzip')` + `AES-256-GCM`) to R2 (`dr-backups/YYYY-MM-DD/`) with `manifest.json`, supporting `?table=<name>` chunking, targeting real `seller_disputes` (not `order_disputes`) and 90-day `security_logs` window; add `scripts/verify-dr-backup-restore.mjs` local SQLite restore drill.
2. Register `GET /api/admin/analytics/ai-marketplace-kpis` ahead of `/api*` `404` in `functions/_worker.ts` (`DASHBOARD_STATS_FULL`, `Asia/Ho_Chi_Minh`), lazy-load KPI card in Admin Console via `React.lazy()`, and update all 6 locales.
Write tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, check `dist/_worker.js` budget + Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 9A -- Batch 6.1: External Links (`EXTERNAL_LINK`) Backend, 3-Way D1 Sync, 6 Transaction Locks & `/api/out/:productId`

```text
Verify clean working tree (`DIRTY_FILES=0`). Read `docs/MASTER_PLAN_47WEB.md` (Part III -- Stage 6; or `docs/PLAN_CH6_EXTERNAL_LINKS.md`) and implement the Backend layer for External Marketplace Link Listings (`EXTERNAL_LINK`) with `0` external npm libraries and `0` new TypeScript errors:

1. Inspect verified touchpoints: `schema/d1_prod_schema.sql`, `scripts/verify-and-apply-d1-migrations.mjs`, `functions/services/ssrf_service.ts`, `functions/services/scam_risk_service.ts` (`L1963-1982`), `functions/services/gemini_ai_service.ts` (`L1463-1520`), `functions/services/d1_service.ts` (`loadAllStoreProductsD1` both `L7955-8029` and `L8147-8158`), `functions/services/search_service.ts` (`L217-253`), `functions/routes/customer_experience_routes.ts` (`handleCustomerExperienceRoutes` `L349, L402`), `functions/services/edge_rate_limit_service.ts`, `functions/services/cache_service.ts`, `functions/api/seller/products/index.ts` (`L433`), `functions/api/seller/products/[id].ts` (`L431`), `functions/api/products/index.ts`, `functions/api/products/[id].ts`, `functions/api/stores/[slug]/products.ts`, `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/index.ts`, `functions/api/cart/items/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/index.ts` (`L50`), `functions/api/cart/sync.ts`, `functions/api/seller/products/[id]/resell.ts`, `functions/api/seller/deal-hunter/offers.ts`, `functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts`, and `functions/_worker.ts`.

2. Execute full 3-Way D1 Sync: create `functions/migrations/0093+_external_link_products.sql` adding `external_url TEXT`, `external_platform TEXT`, `external_domain TEXT`, `outbound_click_count INTEGER NOT NULL DEFAULT 0` on `seller_products` (separate `CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status ON seller_products(external_platform, status)` after `ALTER TABLE` per `ISSUE-410`), update `schema/d1_prod_schema.sql`, AND register apply SQL + post-check in `scripts/verify-and-apply-d1-migrations.mjs`.

3. Create `functions/services/external_link_service.ts` (< 8 KB, 0 external SDKs):
   - Reuse `isSafeExternalUrl` + `resolveAndValidateHostDns` from `functions/services/ssrf_service.ts` (`https:` and `port === '' || port === '443'`, no credentials, no bare IPs/localhost, block `*.pages.dev`, `codegame.shop`).
   - Guard single-object `lookupIdentifierRisk` with `isPepperSaltConfigured(env)` (`idType: 'DOMAIN'`), returning `400 SCAM_DOMAIN_BLOCKED` + `security_logs` on scam domains without throwing `ScamRiskConfigError` when `PEPPER_SALT` is unset.
   - Hard-block blind shorteners (`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl`) with `400 BLIND_SHORTENER_NOT_ALLOWED`.
   - Exact hostname suffix matching (`host === d || host.endsWith('.' + d)`) across `SHOPEE`, `AMAZON`, `TIKTOK_SHOP`, `LAZADA`, `TIKI`, `ALIEXPRESS`, `EBAY`, `ETSY`, `GUMROAD`, `LEMON_SQUEEZY`, `STEAM`, `GOOGLE_PLAY`, `APP_STORE`, and `OTHER_EXTERNAL`.
   - Resolve `OFFICIAL_MARKETPLACE_SHORTENERS` up to 3 hops (`redirect: 'manual'`, `AbortSignal.timeout(2500)`, `res.body?.cancel()`), blocking mismatched/unsafe targets (`400 SHORTLINK_DESTINATION_MISMATCH`) with soft fallback on CDN `403`/`429`/`5xx`/timeout and injectable mocks for offline tests.

4. Update product creation/edit, moderation, and lock all 6 transaction gates (`ISSUE-424` Auth/RBAC `401/403` FIRST):
   - In `seller/products/index.ts` (`L433`) & `[id].ts` (`L431`) (and `/api/mcp/seller` if present): sync `fulfillment_mode = 'EXTERNAL_LINK'`, `delivery_type = 'EXTERNAL'`, and `delivery_mode = 'EXTERNAL_LINK'`, compute `external_platform`/`external_domain` server-side, require `price_core > 0`, force `resell_enabled = 0` (`rfq_enabled = 0` if present). On mode revert in `[id].ts#L431`, clear `external_* = NULL` and restore `delivery_type` (`'AUTO'`/`'MANUAL'`). Return full `external_*` + `outbound_click_count` on owner `GET`. Force `PENDING_REVIEW` on `OTHER_EXTERNAL` and `TRIAL` shops (cap `5` per `TRIAL` shop).
   - In `gemini_ai_service.ts` (`L1463`): exempt target marketplace mentions from `OFF_PLATFORM_LURE` while STILL blocking personal phone/Zalo/Telegram/bank details.
   - Lock `EXTERNAL_LINK` across `seller-orders/multi.ts` (`409` + `outbound_path`), `seller-orders/index.ts` (`409`), `cart/items/index.ts` (`409`), `cart/items/[id].ts` (`409`), `cart/sync.ts` + `loadLiveProductsMap` (`cart/index.ts#L50`, graceful strip), `seller/products/[id]/resell.ts` (`400`), `seller/deal-hunter/offers.ts` (`400`), and Buyer MCP `create_direct_order` (if present).
   - Expose `fulfillment_mode`, `external_platform`, `external_domain` (NEVER raw `external_url` in `/api/sync-lite`; keep `stock_quantity = 0`) in **both queries** (`L7955-8029` and fallback `L8147-8158`) of `loadAllStoreProductsD1`, plus `products/index.ts`, `products/[id].ts`, `stores/[slug]/products.ts`; extend `search_service.ts` (`GET /api/search` in `customer_experience_routes.ts#L402`) with `?external_platform=...`.
   - Call `await bumpCatalogEpoch(env.DB)` in all 4 Admin routes (`approve.ts`, `reject.ts`, `suspend.ts`, `unsuspend.ts`) and Seller pause/unpause/delete in `seller/products/[id].ts`.

5. Expose `GET` & `HEAD /api/out/:productId` in `functions/_worker.ts` **ahead of `/api*` `404` (`Endpoint not found`, around `L2677-2678`)** (no `?url=`): verify active approved product & shop, cache via `caches.default` + `catalogEpoch`, rate limit, increment `outbound_click_count` via `ctx.waitUntil` only on genuine non-bot/non-prefetch `GET`, return `302` with `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, `X-Robots-Tag: noindex, nofollow`.

6. Add full tests on `createProdSchemaD1Harness()` covering all branches, run `npm run test:quiet` to 100% pass, and submit a concise 6-item report.
```

### Template 9B -- Batch 6.2: Seller Portal UI (17 Tabs Preserved), Storefront, `dataService.ts` (`snake_case`) & 6 Locales + CDP

```text
Verify Batch 6.1 passed cleanly and `DIRTY_FILES=0`. Read `docs/MASTER_PLAN_47WEB.md` (Part III -- Stage 6; or `docs/PLAN_CH6_EXTERNAL_LINKS.md`) and implement the Frontend + Multilingual layer for External Marketplace Link Listings (`EXTERNAL_LINK`):

1. Create `src/utils/externalLinkClassifier.ts` matching `external_link_service.ts` suffix rules for `0ms` badge preview, and update `src/services/dataService.ts` (`L3150-3166`):
   - Map `fulfillment_mode` / `fulfillmentMode`, `external_platform` / `externalPlatform`, `external_domain` / `externalDomain`, and `outbound_click_count` / `outboundClickCount`.
   - In `.sort()` (`L3157-3162`), inspect both raw `snake_case` and `camelCase`: `String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK'` so external listings sort alongside in-stock items despite `stock_quantity === 0`.

2. Update `src/components/seller/SellerProductEditorModal.tsx` (`L137-140`, `L300-332`) and `src/components/seller/SellerCenterView.tsx` (PRESERVE `ALL_SELLER_TABS.length === 17` for `scripts/tests/test_seller_portal_standalone.ts`):
   - At `L137-140`: restore `'EXTERNAL_LINK'` mode and saved `external_url` on edit.
   - At `L300-332`: submit `fulfillment_mode: 'EXTERNAL_LINK'`, `delivery_type: 'EXTERNAL'`, `delivery_mode: 'EXTERNAL_LINK'`, hide `AUTO_VAULT`/`INVENTORY` controls, disable Resell, render `https://...` URL input with readonly auto-detected badge (warning on `http://`, non-443 ports, `bit.ly`/`tinyurl.com`, and `OTHER_EXTERNAL` Admin review), relabel price to "Reference Listed Price" (`> 0`).
   - Show external platform badge + `outbound_click_count` on Seller product table.

3. Update public storefront (`src/components/mall/UniversalMallView.tsx` `L652`, `src/components/seller/PublicStoreView.tsx`, `src/components/ProductDetailModal.tsx` `L471-473`) for unauthenticated guests:
   - Prioritize `fulfillment_mode === 'EXTERNAL_LINK'` ahead of `delivery_type`; display Platform Badge + domain (`-> shopee.vn`) instead of inventory counts, never showing "Out of stock" for `stock_quantity === 0`.
   - Add Source/Platform Filter Chips (`All`, `On-Platform Checkout`, plus non-zero external platforms only for compact Mobile `390x844` layout).
   - Replace Cart/Buy CTA with outbound button (`Buy on Shopee ->`, etc.) pointing to `/api/out/${product.id}` (`target="_blank" rel="noopener noreferrer nofollow sponsored"`), with 1-tap domain confirmation for `OTHER_EXTERNAL`.

4. Add all new keys across all **6 locale files** `src/locales/vi.json`, `en.json`, `zh.json`, `th.json`, `lo.json`, `ru.json` (`0` `npm run check:i18n`, `0` `npm run check:locale-parity`, `0` new TS errors).

5. Run `npm run test:quiet` (`test_seller_portal_standalone.ts` PASS), `npm run check:i18n`, `npm run check:locale-parity`, check `dist/_worker.js` (< 8.20 MiB), visually verify via Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`) with zero clipping, font corruption, or duplicate SVGs, and submit a concise 6-item report.
```
