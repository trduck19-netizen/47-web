# PROJECT_MEMORY.md — Universal Mall Platform Architecture & Knowledge Base

> **MANDATORY RULE FOR ALL AI AGENTS & DEVELOPERS**:
> Before making any edits to the codebase, you **MUST** read this file together with `CHANGELOG.md` and `KNOWN_ISSUES.md`.
> Strictly follow all Core Rules in `AGENTS.md` / `GEMINI.md`, especially **Rule 9 (Single-Screen First 100%)**, **Rule 10 (Zero Secrets & Edge Security Integrity)**, **Rule 12 (100% Bilingual VI/EN First & English-First Codebase)**, and **Rule 14 (5-Gate Anti-Error Protocol)**.

---

## 1. PROJECT OVERVIEW & OPERATIONS

- **Project Name**: Universal Multi-Industry E-Commerce Marketplace & Digital Utility Platform (Universal Mall Platform)
- **Single Source of Truth Domains (SSOT Domains)**:
  - **Admin Portal**:
    - `https://admin-universal-mall.pages.dev/admin` (Cloudflare Pages Project: `admin-universal-mall`)
  - **Client Storefront Portal**:
    - `https://universal-mall-shop.pages.dev/` (Cloudflare Pages Project: `universal-mall-shop`)
  - **Dedicated 6-Language Guide & AI Hub Portal**:
    - `https://guide-universal-mall.pages.dev/` (Cloudflare Pages Project: `guide-universal-mall`, 22 guides across 6 languages `en, vi, zh, th, lo, ru` + `/ai` Quick-Execute Hub)
  - **Dedicated Seller Portal (Lazy-Loaded Same-Domain)**:
    - `https://universal-mall-shop.pages.dev/seller` & `/en/seller` (supports deep links `#/dashboard`..`#/settings`, `301` redirects from `/ban-hang*` & `/seller-center*`, opens in a new tab from the Storefront, shares login session and Core Wallet state via `crossTabSync`).
- **Cloudflare D1 Database**:
  - Database Name: `47webdanganh`
  - UUID: `f1c32d22-9ad3-41a7-93a4-e9025240c6b2`
  - Cloudflare Pages Binding Name: `DB`
  - Schema Evolution: **91 tables at `8130471` -> 94 tables after `0055`–`0056`** (expanding to **145+ production tables** across **115 migrations `0001`–`0115`**, authoritatively captured in `schema/d1_prod_schema.sql`). Counting convention at `0056`: `94` including `sqlite_sequence`, `93` excluding internal `sqlite_%` tables (54 core tables + 15 auxiliary tables [`6` `telegram_*`, `2` `email_*`, `_cf_KV`, `sqlite_sequence`, `products`, `product_variants`, `platform_leads`, `shipping_orders`, `vouchers`] + 7 intermediate migration tables + 4 User AI API Key tables `user_ai_api_*` + 4 Cross-Shop Reseller tables `seller_affiliate_*` + 5 External Supplier & Webhook tables `external_supplier*` / `supplier_fulfillment_*` + 2 Seller SePay Gateway tables `seller_sepay_configs`, `seller_sepay_transactions` + 2 Migration `0055` tables `seller_media_assets`, `seller_vouchers` + 1 Migration `0056` table `uploaded_game_icons`).
- **RESTRICTED ZONES (STRICTLY FORBIDDEN)**:
  - **NEVER MODIFY** the legacy project directory `13 web code game`.
  - **NEVER TOUCH** the legacy directory `3 Codegame store` (`codegame.store`).
  - All development, testing, and deployment work must stay strictly inside the `47-web` (`47 web da nganh`) workspace.

---

## 2. ARCHITECTURE & ROUTING (OPTION 2 — HYBRID MALL FIRST)

1. **Default Homepage (`/`)**:
   - Directly renders the multi-industry Universal Mall storefront (`UniversalMallView` / `ShopeeTestView`).
   - Features digital-first Storefront navigation, Admin-controlled optional Protection Window callout (default OFF on Guide Portal via `guide_protection_window_enabled`), countdown Flash Sale slots, 10 SSOT digital category grid, payment country filter bar, Edge Active Security Defense (`active_defense_service.ts`), and Orange / Light / Dark theme switcher.
2. **Legacy Game & Giftcode Routes**:
   - Legacy game news, game events, crawlers, and game giftcode routes have been permanently retired (`410 Gone` + `X-Robots-Tag: noindex, nofollow`), retaining only commercial store assets (`Pine Game Store`, Lucky Wheel, and commercial giveaway framework).
3. **Admin Portal**:
   - Opens automatically on `admin-universal-mall.pages.dev` or `/admin`, protected by Admin Console v4.0 Secure.
   - Contains **38 lazy-loaded Admin Modules**: Orders, Code Vault, Members, Revenue, VietQR / SePay / Universal QR Gateways, Multi-Tier Vouchers, Shipping, API Keys, RBAC Permissions, Scam Risk, Bots, AI Control Center, Digital Features, Sponsored Slots, Deal Hunter, etc.
4. **Quality Baseline (`2026-12-18`)**:
   - TypeScript debt closed to **`0` errors** (`tsc --noEmit = 0`, `scripts/tsc-baseline.json` locked at `0`), **`138` automated regression suites**, **`0` `npm audit` vulnerabilities** (prod + dev, Vite `6.4.6`), `src/App.tsx <= 1,150` lines (ceiling `1,350`), `functions/_worker.ts <= 2,850` lines (ceiling `3,200`).

---

## 3. TECH STACK & BUILD / DEPLOY WORKFLOW

- **Frontend**: React 18.3.1, TypeScript 5.6.3, Vite 6.4.6 (`@vitejs/plugin-react` 4.7.0), Tailwind CSS 3.4.14, Lucide Icons.
- **Backend & Serverless Edge**: Cloudflare Pages Functions & Edge Worker (`dist/_worker.js`).
- **Database**: Cloudflare D1 SQL (`47webdanganh`, `115` migrations).
- **Full Production Build Pipeline**:
  - Command: `node scripts/build.cjs` (or `npm run build`)
  - Step 0: Hardcoded Vietnamese UI string scan (`check-hardcoded-i18n.cjs`)
  - Step 0.5: TypeScript check (`tsc -p tsconfig.homepage.json --noEmit`) & React Hooks AST order check (`check-react-hooks-order.mjs`)
  - Step 0.6: Pre-build Lean Guard Scanner (`check-lean-budgets.cjs --stage=pre`)
  - Step 1: Clean `dist/assets` and `dist/game_icons`, build Vite frontend into `dist/`
  - Step 2: Bundle Edge Worker from `functions/_worker.ts` into `dist/_worker.js`
  - Step 3: Copy `public/_routes.json` into `dist/_routes.json`
  - Step 4: Post-build Lean Guard Scanner (`check-lean-budgets.cjs --stage=post`, verifying JS chunks, `AdminApp <= 600 KB`, `_worker.js <= 10 MB`, `dist <= 85 MB`)
- **Deploy Pipeline**:
  - `npm run deploy:all` (Build-once verified deployment to all 3 Cloudflare Pages origins: `universal-mall-shop`, `admin-universal-mall`, and `guide-universal-mall`).
- **Lean System Framework**:
  - Operations manual: [`docs/HUONG_DAN_VAN_HANH_TINH_GON.md`](docs/HUONG_DAN_VAN_HANH_TINH_GON.md).
  - Standalone budget check: `npm run check:lean`.

---

## 4. CORE PRODUCT & ENGINEERING RULES

1. **Rule 9 (Single-Screen First 100%)**:
   - 100% of Admin tables (Orders, Code Vault, Members, Vouchers, Shipping, etc.) must fit completely within standard laptop viewports (`1366x768`, `1280x720`).
   - Zero horizontal overflow (`0px`). Every `<table>` must use `table-fixed w-full` with exact column `%` widths summing to `100%`.
2. **Strict Real Inventory Rule**:
   - Real stock = `0` -> display stock = `0` (`OUT OF STOCK`). Never inflate or fabricate virtual stock.
3. **Shopee-Style Voucher Stacking**:
   - Each order may apply at most 1 Free-Shipping voucher + 1 Order Discount voucher. Computed independently and safely, never producing negative totals.
4. **Automated Shipping**:
   - Physical orders automatically calculate carrier fees and generate shipping waybills (GHTK / GHN / Viettel Post).
5. **Rule 8 (Auto-Register New API Scopes)**:
   - Automatically map every new admin scope into `ALL_API_SCOPES` in `src/admin/modules/ApiKeysModule.tsx` and `hasScope` in `functions/services/mission_service.ts`.
6. **Rule 7 (Zero Test Artifacts)**:
   - Clean up 100% of temporary verification records inside `finally` blocks after testing.
7. **Rule 12 (100% Multilingual UI & English-First Codebase)**:
   - Every new feature, module, and UI surface (Storefront, Seller Portal, Admin Console) must support localized dictionaries from day one via `useLanguage()` (`src/locales/*.json` & `src/locales/packs/`), with URL prefixes `/en/`, `/vi/`, `/zh/`, `/th/`, `/lo/`, `/ru/`.
   - All source code, comments, scripts, and engineering docs remain strictly English-first (`npm run check:no-vietnamese`).

---

## 5. MANDATORY SECURITY ARCHITECTURE (ZERO TOLERANCE)

> **MANDATORY SECURITY WARNING**:
> Every change across backend (`functions/`), authentication, finance, rate limiting, and crawlers/proxies must strictly uphold the 9 architectural security principles below. Never reintroduce previously defeated vulnerabilities.

### Principle 1: Purpose-Separated Secrets & Zero Hardcoded Fallback
- **Strict Privilege Separation**:
  - `ADMIN_API_KEY`: Reserved exclusively for top-level Admin authentication.
  - `SYNC_SECRET`: Reserved exclusively for data sync endpoints (`/api/admin/history.ts`).
  - `CRON_SECRET`: Reserved exclusively for scheduled background jobs and cron workers.
  - `JWT_SECRET`: Reserved exclusively for HMAC-SHA256 signing of login sessions (`session_token`).
  - `PASSWORD_PEPPER`: Reserved exclusively for PBKDF2 password hashing.
- **No Shared Multi-Purpose Master Key**: Never reuse one variable (such as `ADMIN_SYNC_SECRET`) across unrelated subsystems. Compromising one secret must never compromise others.
- **No Static Fallback Strings**: Never hardcode fallback keys in code (e.g., `'wcg_master_key_configured_in_env'`).
- **Fail-Closed Handling**: When a required secret is unset or shorter than 16 characters, the API must reject requests immediately with HTTP 503 `SERVER_MISCONFIGURED` and Cloudflare Dashboard setup instructions — never silently fall back.

### Principle 2: Single-Domain Auth & Zero Frontend Bypass
- **Single-Domain Only**: Clients must communicate strictly with same-origin auth endpoints (`/api/auth/login`, `/api/auth/register`, `/api/auth/me`). Never fall back across legacy domains (`codegame.shop`, `web-code-game.pages.dev`, `admin-code-game-shop.pages.dev`). Stop and surface clear errors if same-origin auth fails.
- **Eliminate 100% of Frontend Bypass Logic**:
  - Never accept hardcoded static token prefixes (`wcg_tok_usr_admin_`, `admin290200`).
  - Never allow a `localStorage` `cachedAdmin` flag to unlock the Admin Console without live D1 server verification.
- **Server-Authoritative Session Validation**: Every session must be validated against D1 via `GET /api/auth/me`. On `401`, `403`, or `503`, the client must purge local session flags/tokens and redirect to login.

### Principle 3: Slow PBKDF2 Password Hashing (100,000 Iterations) & Server-Side Hashing Only
- **Standard Algorithm**: Hash passwords using PBKDF2-SHA256 with 100,000 iterations, a 16-byte random salt from `crypto.getRandomValues`, combined with server-side `PASSWORD_PEPPER`.
- **Server-Side Only**: Clients send plaintext passwords exclusively over HTTPS. The server generates the salt and computes the hash. Never accept client-computed `newPasswordHash` or `salt`.
- **Session Revocation on Password Change**: Immediately upon password update, execute `UPDATE members SET session_token = NULL WHERE id = ?` (and revoke active user AI keys & passkeys) to invalidate all sessions across devices.
- **No Algorithm Downgrade**: Never downgrade PBKDF2/Bcrypt hashes to single-round SHA-256.

### Principle 4: Dual-Axis Rate Limiting & Fail-Closed Protection
- **Two Parallel Protection Axes**: Every sensitive endpoint (OTP send, password reset, login, top-up) must enforce rate limits on both axes simultaneously:
  1. IP axis: `ip:ENDPOINT` (blocks single-source flood / DoS).
  2. Account / email axis: `acc:EMAIL:ENDPOINT` (blocks distributed botnet / rotating-IP brute force).
- **Fail-Closed Enforcement**: If querying the D1 rate-limit table fails, return HTTP 503 `RATE_LIMIT_ERROR`. Never swallow errors with `.catch(() => null)` into fail-open behavior.
- **Counter Reset After Lockout Expiry**: Once `nowMs >= locked_until` or the window expires, reset `attempts` to `1` so users are not permanently locked on their first post-expiry retry.

### Principle 5: State-Guard-First Concurrency Before Ledger Writes / Credits
- **Atomic State Guard**: In every financial operation (escrow release, mission reward approval, refund, voucher apply, digital code delivery), execute an atomic conditional status update first:
  ```sql
  UPDATE table_name SET status = 'NEW_STATUS' WHERE id = ? AND status = 'EXPECTED_STATUS'
  ```
- **Check Affected Rows**: Always verify `res.meta?.changes > 0` (or `db.batch()` invariant guards). If `changes === 0`, abort immediately (indicating race condition, double-click, or prior completion).
- **Compensatory Rollback**: Write to `ledger_transactions` / credit wallets only after the state guard succeeds. If a subsequent step throws, roll back the initial status in `catch` and write an audit log.

### Principle 6: Server-Side Original Data Capture for Soft Deletes
- **Authoritative D1 Query**: When an admin invokes `soft_delete`, the server must query the real record directly from D1 for all supported entity types (`game`, `code`, `giveaway`, `mission`, `news`, `pending_game`, `upcoming_game`, `utility`).
- **Reject Client-Supplied Snapshots**: Never trust or persist client-submitted `originalData`. If the record does not exist in D1, return HTTP 404 and abort to prevent forged restore-payload injection.

### Principle 7: Zero `Math.random()` in Cryptographic & Sensitive Identifiers
- **Use Web Crypto API**: All salts, session tokens, transaction IDs (`txn_`), soft-delete IDs (`del_`), dispute IDs (`disp_`), and redemption IDs (`redId`) must use `crypto.getRandomValues(new Uint8Array(n))`.
- **Ban Weak PRNG**: Never use `Math.random().toString(36)` in any security, session, or authentication path.

### Principle 8: Full SSRF Defense & Streaming Payload Caps
- **Pre-Auth Fail-Closed**: Authenticate callers before issuing any outbound proxy fetch, even when D1 is unavailable.
- **Safe IP/Host Filtering (`isSafeCrawlUrl`)**: Block internal IPs, loopback (`127.0.0.1`, `localhost`), private ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local (`169.254.0.0/16`), cloud metadata (`169.254.169.254`), and IPv6 private/loopback/NAT64/6to4/Teredo addresses (`::1`, etc.).
- **Manual Redirect Handling**: Always pass `redirect: 'manual'`. Follow at most 3 hops, resolving each `Location` header into an absolute URL and re-validating via `isSafeCrawlUrl` before the next hop.
- **1 MB Streaming Limit with `reader.cancel()`**: Read response bodies via Web Streams (`res.body.getReader()`), tracking cumulative bytes. Once exceeding 1 MB (1,048,576 bytes), call `reader.cancel()`, close the stream, and return HTTP 413 `PAYLOAD_TOO_LARGE` to prevent Worker memory exhaustion.
- **Strict Image Proxy MIME Whitelist & Security Headers**:
  - Whitelist only: `image/png`, `image/jpeg`, `image/webp`, `image/gif`, `image/svg+xml`, `image/x-icon`. Reject all other Content-Types.
  - Always attach `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.

### Principle 9: 3-Step Zero-Leak Secret Rotation & Recovery Procedure
- **Standard Sequence for Rotating `PASSWORD_PEPPER`**:
  1. *Step 1 — Configure New Secret*: Set a strong new `PASSWORD_PEPPER` (>= 32 random chars) identically on both Cloudflare Pages Projects (`universal-mall-shop` and `admin-universal-mall`).
  2. *Step 2 — Reset Password via OTP*: Admins/users reset passwords via OTP `/api/auth/reset-password`, letting the server generate a fresh Web Crypto salt and 100,000-iteration PBKDF2 hash directly under the new pepper.
  3. *Step 3 — Sign In with New Password*: Authenticate with the new password to receive a freshly signed session JWT.
- **Pepper-Binding & Mandatory Password Change Warning**:
  - *Pepper-Binding*: PBKDF2 digests are bound to the pepper active at hash time. Temporarily deploying a leaked legacy pepper and rotating afterward binds newly upgraded PBKDF2 hashes to the leaked pepper, causing 100% login failure after rotation. **Never temporarily deploy a leaked pepper before rotating.**
  - *Auto-Upgrade Caveat*: Transparently re-hashing an old password on login does NOT undo offline cracking exposure of a leaked legacy SHA-256 hash. **Admins MUST set a brand-new password** (via Admin UI or OTP reset) to eliminate offline crack risk.
- **Never Repeat Mistakes**: Never deploy leaked peppers, never commit secrets to Git history, and strictly enforce one-way legacy migration.

---

## 6. HOMEPAGE IMAGE PIPELINE & CONCURRENCY GUARD

1. **Dedicated Binary Storage (Zero D1 Settings Ballooning)**:
   - Uploaded homepage images are stored as compressed WebP binaries in `homepage_section_images` and streamed via `/api/homepage-images/:id`.
   - `system_settings` stores only internal URLs (`/api/homepage-images/:id`), never base64 payloads.
2. **Zero Migrations on Probe / Read Endpoints**:
   - Read/status endpoints (`/api/homepage-images/probe`, `/api/homepage-sections`) must **NEVER** invoke `ensureSchemaUpgrades`.
   - Schema migrations run only via dedicated migration files / CLI commands, keeping probe latency `< 50 ms` without blocking Admin UI.
3. **Atomic Top-10 Concurrency Guard**:
   - When 2 concurrent uploads arrive while a section already holds 9 images (raising the total to 11), the server queries:
     `SELECT id FROM homepage_section_images WHERE section_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 10`.
   - The earlier record (10th) stays in Top 10 and succeeds (HTTP 200).
   - The later record (11th) is immediately rolled back/deleted from D1 and returns HTTP 400 with a clear error message.
   - Always verify this guard against real C-engine SQLite (`node:sqlite`).
4. **Real Store Navigation**:
   - Clicking `/store` transitions cleanly to `subView: 'store'` (`StoreView`) and scrolls to top, rather than remaining on the homepage and merely scrolling down.

---

## 7. PER-USER AI API KEYS ARCHITECTURE (USER AI API KEYS)

1. **Zero Raw Secret Retention**:
   - Key format: `wcg_ai_usr_<32_hex_chars>`.
   - The raw key is displayed **EXACTLY ONCE** in the UI immediately after creation.
   - D1 `user_ai_api_keys` stores only the SHA-256 hash (`key_hash`), masked prefix (`key_prefix`), and last 4 characters — never raw keys, never in logs or reports.
2. **Scoped Permissions & Privilege Isolation**:
   - Permitted member scopes only: `profile`, `shopping`, `reviews` (verified buyers only), `disputes`, `seller` (if owning a shop), `rewards`, `notifications`.
   - **STRICTLY FORBIDDEN**: Admin endpoints, password change, email change, or creating/managing/revoking API keys.
   - Keys are accepted strictly via HTTP header `Authorization: Bearer <key>` (or `X-User-AI-Key`), never for interactive web login.
3. **Core Wallet Protection & Daily Spend Caps**:
   - All wallet scopes default to OFF and may only be enabled inside an authenticated web session per key (`vi_xem`, `vi_nap`, `vi_chi`, `seller_withdraw`).
   - Enforces mandatory `daily_spend_limit` with atomic verification, rejecting over-limit requests without debiting funds.
4. **Device Tracking & Security Alerts**:
   - Tracks active devices via `X-Device-Id` + `cf-connecting-ip` against `max_devices` (default `1`, configurable `1..50`).
   - Over-limit requests return HTTP 403 `DEVICE_LIMIT_EXCEEDED`, block further calls, and emit hourly alerts (up to 24h) until the user clicks "Acknowledged" on the web UI.
5. **Rate Limits & Audit Logs**:
   - Rate limit: 600 requests / minute / key.
   - 100% of calls logged to `user_ai_api_call_logs` with `>= 30`-day retention.

---

## 8. CROSS-SHOP RESELLER / AFFILIATE ARCHITECTURE (PHASE 1)

1. **Supplier-Reseller Pair Keys (`wcg_shop_<32_hex>`)**:
   - Generated automatically when a supplier approves a reseller partnership request; raw key shown **ONCE**.
   - Stored in D1 `seller_affiliate_partnerships` solely as SHA-256 hash (`api_key_hash`) and masked prefix `wcg_shop_xxxx••••xxxx`.
   - Grants read access strictly to that supplier's open reseller catalog — never to supplier orders, buyers, or wallets.
   - Revoking partnership immediately hides reseller listings while allowing in-flight orders to complete.
2. **Single-Tier Reselling Guard & Anti-Loop**:
   - Resold products (`is_affiliate === 1` or `origin_product_id != null`) are **STRICTLY FORBIDDEN** from being re-syndicated to a 3rd shop (blocks $A \to B \to C$).
   - Prevents self-reselling and cycles ($A \to B \to A$ or $A \to A$) via `supplier_seller_id !== reseller_seller_id`.
3. **Pricing Modes & MAP Floor Compliance**:
   - Reseller price: $P = \text{base\_price} + \text{markup}$ (with $\text{markup} \ge 0$).
   - `FORMULA` mode: Automatically adjusts reseller price whenever supplier `base_price` changes.
   - `LOCKED` mode: Keeps reseller price fixed; triggers an immediate alert if supplier `base_price` rises above reseller price.
   - MAP Floor: If the calculated price falls below the supplier's Minimum Advertised Price (MAP), it is automatically clamped up to MAP.
4. **3-Way Escrow Split & Rounding Reconciliation**:
   - Buyer pays: $P = \text{base\_price} + \text{markup}$
   - Platform fee: $F = (5\% \text{ digital} / 2\% \text{ physical}) \times \text{base\_price}$ (calculated on supplier base price)
   - Discount: $D = \text{discount\_pct} \times \text{base\_price}$
   - Commission: $H = \text{commission\_pct} \times \text{base\_price}$
   - Supplier receives: $\text{base\_price} - D - F - H$
   - Reseller receives: $\text{markup} + H + D$
   - Platform receives: $F$
   - Reconciliation invariant: $\text{Supplier} + \text{Reseller} + \text{Platform} == P$ (any rounding remainder absorbs into Reseller). Refunds reverse along the exact same proportions.
5. **Digital Vault Sync & Physical Dropship**:
   - Digital goods: Pulls codes atomically from supplier stock (`sourceProductId = product.origin_product_id`) and delivers immediately upon payment.
   - Physical goods: Supplier dropships directly to the buyer; 100% of shipping fee goes to the supplier.
6. **Auditability & Rate Limiting**:
   - Rate limit: 600 requests / minute / key.
   - Sync logs (`seller_affiliate_sync_logs`) and API call logs (`seller_affiliate_call_logs`) retained for `>= 30` days.

---

## 9. LOCAL TEST VAULT & AUTOMATED VERIFICATION (`.test_vault.local.json`)

1. **Rule 10 Compliant Local Vault Structure**:
   - `.test_vault.local.json`: Local-only credentials/data file, 100% blocked by `.gitignore` so it never enters Git history.
   - `.test_vault.example.json`: Safe repository schema template defining 4 test roles:
     * `buyer`: Buyer account (tests cart, Shopee vouchers, Core wallet, Personal AI API keys).
     * `supplier_seller`: Supplier shop (tests reseller opt-in, discount %, commission %, MAP, partnership approval & pair key issuance).
     * `reseller_seller`: Reseller shop (tests partnership request, open catalog browsing, product import, `FORMULA`/`LOCKED` pricing).
     * `super_admin`: Platform Admin (tests all 31 admin modules, split orders, dispute resolution).
2. **3 Sample API Key Groups for Automated Tests**:
   - `USER_AI_KEY`: Sent via `Authorization: Bearer wcg_ai_usr_...` for Personal AI API endpoints.
   - `STORE_API_KEY`: Sent via `X-Store-Key: wcg_gw_...` for shop inventory/product management APIs.
   - `RESELLER_PAIR_KEY`: Sent via `Authorization: Bearer wcg_shop_...` for cross-shop reseller APIs.
3. **Full-Stack Smoke Command**:
   - Run: `node scripts/mall-test-vault.cjs`
   - Verifies connectivity, HTTP status, Build ID, and CF-Ray across Client Portal, Admin Portal, Public Products API, and Affiliate API.

---

## 10. STANDALONE SCAM REGISTRY & LOOKUP SYSTEM (`apps/scamer/`)

- **Full Isolation Architecture**: Lives exclusively under `apps/scamer/` (never bundled into `universal-mall-shop` / `admin-universal-mall`, with a 100% isolated database).
- **Live Cloudflare Infrastructure**:
  - **Public Site**: `https://scamer.pages.dev/` (Cloudflare Pages Project: `scamer`)
  - **Admin Portal**: `https://admin-scamer.pages.dev/` (Cloudflare Pages Project: `admin-scamer`, 10 lazy-loaded modules compliant with Rule 9 & Rule 12)
  - **Cron Sync Worker**: `https://scamer-sync-worker.synqpe.workers.dev/health` (`wrangler.sync.toml`, schedule `0 */4 * * *`)
  - **Dedicated Cloudflare D1 Database**: `scamer-db` (UUID: `2342ca5b-80ba-4135-aa8e-7381def909fa`, 19 tables across 3 migrations + 329 NAPAS/VietQR aliases, binding `DB`)
- **Security Sync, PII Policy & Dynamic Source Engine (6 Adapters)**:
  - 5 purpose-separated secrets (`PEPPER_SALT`, `PASSWORD_PEPPER`, `JWT_SECRET`, `ADMIN_API_KEY`, `CRON_SECRET`) synchronized by fingerprint (`e2558c30`) across `scamer`, `admin-scamer`, and `scamer-sync-worker`.
  - Default PII policy `MASKED_LIST_EXACT_MATCH` (masked listings with exact hash lookup via `SHA-256(normalized + PEPPER_SALT)`, plus Admin `FULL_PUBLIC` toggle); `reporter_contact` always stays strictly confidential.
  - **4 Built-In Sources + Code-Free Custom Dynamic Sources** (scoped under `SOURCES_MANAGE` + `ADMIN_SYNC`):
    - `ADMIN_VN` (`BUILTIN_ADMIN_VN`): Dual-track crawling of Page 1 + backward `last_cursor` sweep across 97 historical pages + batch backfill + trusted escrow sync `/trusted` & draft guides.
    - `ADMINVIETNAM_VN` (`BUILTIN_ADMINVIETNAM`): Consumes JSON API `/api/content.php?action=bootstrap` + escrow list `/api/gdv.php?action=list` tagged `origin_type = 'EXTERNAL_SOURCE'` (isolated from internal funds).
    - `CHECKSCAM_COM_VN` (`BUILTIN_CHECKSCAM_COM_VN`): Crawls `/ho-so/SC-*`, cleanly separating `SOURCE_VERIFIED` (`APPROVED` + head/tail masked hints `scamer_masked_hints`) from `SOURCE_UNVERIFIED` (`PENDING` external moderation queue) + guide sync to `DRAFT`.
    - `CHECKSCAM_VN` (`IMPORT_ONLY`): Never bypasses Cloudflare WAF 403; supports manual ingestion via **Smart Paste Extractor**, CSV/TSV/JSON import, and **Probe** button.
    - Admin-created custom sources: Supports `WP_REST_API`, `RSS_ATOM`, `SITEMAP_HTML`, `HTML_LIST_DETAIL`, `JSON_API`, and `IMPORT_ONLY` with structure auto-detection, 3-item dry-run preview (0 DB writes), and 2-mode deletion.
