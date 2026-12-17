# STAGE 7 PLAN (v1.3 Final Gold Master -- All 3 Audit Rounds Closed on Checkout & Sponsored Layers `313312db`): Organic Growth, Trust Shield, Bounty Board, `digital_bundle_service` Expansion & `Seller Pro SaaS` for 47-Web

**MANDATORY RULES & STRICT TWO-PHASE EXECUTION ORDER FOR AGENT IMPLEMENTATION:**

1. **Canonical Repo Path:** Store this document verbatim at **`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`** (matching 100% of references across `Template 10A -> Template 10E`).
2. **Hard Two-Phase Split Grounded in Real Repo State (`HEAD 313312db`):**
   - **PHASE A -- IMMEDIATELY EXECUTABLE ON `HEAD 313312db` (`0` dependencies on Stages 0-5):**
     - **Batch 7.2 (`Template 10A`):** Direct guard `if (storeAuth.authType === 'STORE_API_KEY')` returning `403 INTERACTIVE_SESSION_REQUIRED` (safe even when Phase A runs before Stage 1.3) + `fraud_banned` / `BLOCKED` payout risk lock on `PUT /api/seller/(momo|crypto|alipay)` matching `sepay/index.ts#L211-242`, add `'CRYPTO_WALLET'` to both `ScamIdType` (`L14`) and `ALLOWED_SCAM_ID_TYPES` (`L17`), and launch Edge SVG Trust Badge `GET /stores/:slug/trust-badge.svg` (`sellers.name`, `s-maxage=60`, bypassed in `public/sw.js#L95`).
     - **Batch 7.3 (`Template 10B`):** Buyer Digital Bounty Board (`/api/bounties/*`) running purely on Web + D1 today (untouched `functions/api/seller/deal-hunter/offers.ts`), wiring `bounty_quote_token` + `bounty_id` / `bounty_proposal_id` columns on `seller_orders` directly into **`functions/api/seller-orders/multi.ts`** (the live Non-Custodial direct checkout path when `Platform Wallet OFF`, restricted to single-item `quantity === 1` carts), `seller_gateway_shared.ts`, & `functions/api/seller-orders/multi/[id]/pay-core.ts`, with explicit `resolveUserAiEndpointPolicy` declarations.
   - **PHASE B -- MUST RUN AFTER COMPLETING `docs/MASTER_PLAN_47WEB.md` (Stages 0 -> 5):**
     - **Batch 7.1 (`Template 10C` -- `Try-Before-You-Pay`):** Runs after **Batch 4.5**, **Batch 5.1**, **Batch 5.2** (register `PUT /api/seller/products/:id/trial-preview` ahead of `:id` inside `seller_portal_routes.ts`, enforce `15 MB`/preview stream counter cap only, do not reference Batch 7.5's `r2_used_bytes` prematurely).
     - **Batch 7.4 (`Template 10D` -- Multi-Format `digital_bundle_service.ts` Expansion & RFC 8291 Web Push PWA):** Runs after **Batch 4.5**, **Batch 5.1**, **Batch 5.4** (respect `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)`, open `deliveryMode` at `digital_bundle_service.ts#L234-240`, and expose `GET /api/user/push-subscriptions/vapid-public-key` + Push toggle UI).
     - **Batch 7.5 (`Template 10E` -- `Seller Pro SaaS` B2B):** Runs after **Batch 5.1** (add `target_seller_id` to `sponsored_ad_vouchers` verified inside **`previewAdVoucher` (`L1710`, `L1910`)** + CAS query **`L1988-1997`**, issue `PRO` voucher with **`discount_pct = 100`** capped by `max_discount_core` so `finalCore === 0` flows cleanly through `prepareAtomicDebitParts` (`L909`) when `Platform Wallet OFF`; wire atomic CAS `r2_used_bytes` for both Batch 5.1 main uploads and Batch 7.1 `preview_r2_key` uploads; register dedicated B2B Webhook).
3. **Absolute Preservation of `47-web` Engineering Invariants:**
   - **Exact Route Ordering in `functions/_worker.ts` & Sub-Routers:** Because `_worker.ts` dispatches manually via `seller_portal_routes.ts` and `seller_gateways_routes.ts` prior to `env.ASSETS.fetch(request)`, every new route must be registered before wildcard `:id` / `:sellerId` branches and before SPA fallback.
   - **Canonical Migration Path:** Place migrations at **`functions/migrations/0093_*.sql`** (continuing the active numbering in `functions/migrations/`), separate all `CREATE UNIQUE INDEX` after `CREATE TABLE` / `ALTER TABLE` per `ISSUE-410`, and sync `schema/d1_prod_schema.sql`.
   - **Budgets & Security:** `0` external npm dependencies (`dist/_worker.js < 8.20 MiB / 10.00 MB`); enforce `ISSUE-424` (Auth/RBAC `401/403` before `402/409/422/503`), **Rule 10** (Fail-Closed when secrets are missing), and **Rule 15** (explicit Cloudflare Billing confirmation before enabling paid cloud services).
   - **UI, 6 Locales & Tests:** Preserve `ALL_SELLER_TABS.length === 17` (`scripts/tests/test_seller_portal_standalone.ts` L156, L189); update all **6 locale files** (`vi, en, zh, th, lo, ru`); pass **both gates** `npm run check:i18n` AND **`npm run check:locale-parity`**; run the full test suite (`npm run test:quiet` or `npm test`) and verify UI via **Chrome DevTools MCP** (`1366x768` & `390x844`, `/` & `/en/`).

```mermaid
flowchart TB
    subgraph PhaA["PHASE A: Independent execution directly on HEAD 313312db (0 dependencies on Stages 0-5)"]
        D72["Batch 7.2 (Template 10A): Block wcg_sk_* + risk lock momo/crypto/alipay, ALLOWED_SCAM_ID_TYPES & Edge SVG Badge (sellers.name)"] --> D73["Batch 7.3 (Template 10B): Digital Bounty Board (wire seller-orders/multi.ts single-item cart, multi/[id]/pay-core.ts, AI policy)"]
    end
    subgraph PhaB["PHASE B: Sequential execution after completing Stages 0 -> 5"]
        D71["Batch 7.1 (Template 10C): 1-Tap Try-Before-You-Pay (seller_portal_routes before :id, 15 MB stream cap + Worker HMAC + starter v2.0.2)"] --> D74["Batch 7.4 (Template 10D): Expand digital_bundle_service (L234-240, pick >= 2) & Web Push PWA (+vapid-public-key)"]
        D74 --> D75["Batch 7.5 (Template 10E): Seller Pro SaaS B2B (previewAdVoucher L1710 discount_pct=100, CAS r2_used_bytes, B2B Webhook)"]
    end
    PhaA --> PhaB
```

## Part I. 3-Round Verification Ledger Against Real Source Code (`313312db`)

| Audit Item | Exact Reality in `47-web` (`313312db`) | Hard-Locked Design in `v1.3 Final` |
| :--- | :--- | :--- |
| **Early `wcg_sk_*` block, `sellers.name`, `ALLOWED_SCAM_ID_TYPES` & `sw.js`** (Batch 7.2) | `HEAD 313312db` has not run Stage 1.3 yet, so `wcg_sk_*` (`FULL`) can still reach `PUT /api/seller/*`; `sellers` table uses **`sellers.name`**; `scam_risk_service.ts#L17` validates `ALLOWED_SCAM_ID_TYPES`; `public/sw.js#L95` SWR-caches `.svg` | Block `if (storeAuth.authType === 'STORE_API_KEY')` (`403 INTERACTIVE_SESSION_REQUIRED`) directly in `PUT /api/seller/(momo|crypto|alipay)` & `store_api_service.ts`; query `sellers.name`; add `'CRYPTO_WALLET'` to both `ScamIdType` (`L14`) and `ALLOWED_SCAM_ID_TYPES` (`L17`); exempt `/trust-badge.svg` in `public/sw.js#L95` + CDN `s-maxage=60` |
| **Live Non-Custodial Checkout Wiring for Bounties** (Batch 7.3) | `functions/api/seller-orders/index.ts#L61-62` calls **`assertPlatformWalletEnabled`** (only runs when Core Wallet is ON); Non-Custodial direct orders flow through **`functions/api/seller-orders/multi.ts`**, and `pay-core` lives at `seller-orders/multi/[id]/pay-core.ts` | **Wire `bounty_quote_token` directly into `functions/api/seller-orders/multi.ts`** (allow only `items.length === 1 && quantity === 1`, return `409 BOUNTY_SINGLE_ITEM_ONLY` for multi-item carts; also support `index.ts` when Core Wallet is ON); wire lifecycle hooks into `settleDirectGatewayOrders`, `expireMatchedPendingOrders`, and `functions/api/seller-orders/multi/[id]/pay-core.ts` |
| **Route Ordering for `trial-preview` & Sequencing of `r2_used_bytes`** (Batch 7.1 vs 7.5) | `/api/seller/products/*` is routed inside `seller_portal_routes.ts`; `r2_used_bytes` is only added in Batch 7.5 | Register `PUT /api/seller/products/:id/trial-preview` **before** `:id` in `seller_portal_routes.ts`; Batch 7.1 enforces only the `15 MB`/preview stream counter + CAS `trial_calls_used`, while Batch 7.5 adds and wires CAS `r2_used_bytes` for both main releases and previews |
| **`digital_bundle_*` Constraints & VAPID Public Key** (Batch 7.4) | `digital_bundle_campaigns` enforces `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)` (`L253`); `digital_bundle_service.ts#L234-240` rejects `deliveryMode !== 'INVENTORY'` | Keep `FIXED_COMBO` sized **`2` to `10` items**; open `digital_bundle_service.ts#L234-240` to `'INVENTORY' | 'R2_FILE' | 'REMOTE_MCP'`; expose `GET /api/user/push-subscriptions/vapid-public-key` + Push toggle UI |
| **`previewAdVoucher` (`L1710`) & `prepareAtomicDebitParts` (`L909`)** (Batch 7.5) | Real function in `sponsored_slots_service.ts` is **`previewAdVoucher`** (`L1710`, called at `L1910`, CAS at `L1988-1997`), and `prepareAtomicDebitParts` (`L909`) debits Core Wallet whenever `finalCore > 0` | Add `target_seller_id` to `sponsored_ad_vouchers`, pass `sellerId` into **`previewAdVoucher` (`L1710`)** + CAS query **`L1988-1997`**; issue `PRO` vouchers with **`discount_pct = 100`** (capped by `max_discount_core` matching `1`/`3`-day fixed packages, `max_uses = 1`) so `finalCore === 0` works seamlessly with `Platform Wallet OFF` |

## Part II. Detailed Technical Design -- Phase A (Executable Immediately on `HEAD 313312db`)

### Batch 7.2 (Phase A -- `Template 10A`). Lock `wcg_sk_*` Payout Mutations, `momo/crypto/alipay` Risk Gate & Edge SVG Badge (`sellers.name`, `s-maxage=60`, `sw.js` Bypass)

#### 1. Close payout security & risk gaps on `momo / crypto / alipay` (Safe even before Stage 1.3)

- **Do not duplicate existing live controls:** Keep `syncSellerPaymentIdentifiersAndAssess` in `functions/api/seller/sepay/index.ts` (`L211-242`, `L326-348`) & `seller/index.ts` (`L602`), and `enforceBuyerCheckoutRiskGate` in `seller-orders/index.ts` (`L159`) & `seller-orders/multi.ts` (`L1090`).
- **2 precise upgrades:**
  1. In `PUT /api/seller/momo`, `PUT /api/seller/crypto`, and `PUT /api/seller/alipay` (and in shared `functions/services/store_api_service.ts#L205-218` to protect `sepay` on `HEAD 313312db` ahead of Stage 1.3):
     - Enforce `ISSUE-424` Auth/RBAC (`401/403`) first.
     - **Explicitly check `if (storeAuth.authType === 'STORE_API_KEY')`** on all write/rotate requests (`request.method !== 'GET' && request.method !== 'HEAD'`) -> hard reject `403 INTERACTIVE_SESSION_REQUIRED` so `wcg_sk_*` keys (even `scope = 'FULL'`) cannot alter payout destinations.
     - If `COALESCE(seller.fraud_banned, 0) = 1` or seller risk state is `BLOCKED`, immediately reject with `403 SELLER_PAYOUT_RISK_BLOCKED` and write `security_logs`. Never pass `partner_code`/`merchant_id`/`app_id` into `lookupIdentifierRisk`.
  2. In `functions/services/scam_risk_service.ts`: add `'CRYPTO_WALLET'` to **both `ScamIdType` (`L14`) AND `ALLOWED_SCAM_ID_TYPES` (`L17`)** plus a normalization branch in `normalizeScamIdentifier` (`L613-656`: accept EVM `^0x[a-fA-F0-9]{40}$` lowercased or Tron `^T[1-9A-HJ-NP-Za-km-z]{33}$`, **without requiring `bankName`**), safely guarded behind `if (isPepperSaltConfigured(env))`.

#### 2. Dynamic Trust Badge `GET /stores/:slug/trust-badge.svg`

- **Routing & Service Worker Cache Bypass:**
  - `STATIC_EXTENSION_RE` in `functions/services/geo_language_service.ts` (`L31-32`) already exempts `.svg`. Register `GET /stores/:slug/trust-badge.svg` explicitly in `functions/_worker.ts` before `env.ASSETS.fetch(request)` / SPA fallback.
  - In `public/sw.js` (`L95`): add exclusion `!url.pathname.endsWith('/trust-badge.svg')` from the `.svg` Stale-While-Revalidate cache branch so PWA users always see up-to-date shop trust status.
- **Query real columns in `schema/d1_prod_schema.sql` (`L1941-1968`):**
  - Read **`sellers.name`** (`SELECT id, name, slug, status, reputation_score, COALESCE(fraud_banned, 0) AS fraud_banned, COALESCE(is_vacation, 0) AS is_vacation, created_at FROM sellers WHERE slug = ? AND deleted_at IS NULL LIMIT 1`), combined with `UPPER(status) IN ('PAID','COMPLETED')` order counts from `seller_orders` and resolution metrics from `seller_disputes`.
- **Zero Stored XSS & `60s` CDN Freshness:**
  - Strictly XML-escape `sellers.name` (`&`, `<`, `>`, `"`, `'`, max 32 chars) and enforce `Content-Type: image/svg+xml; charset=utf-8`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin`, `Cache-Control: public, max-age=60, s-maxage=60, must-revalidate` + `ETag`. Embed HTML/Markdown copy snippets inside the existing Store Profile card (preserving `ALL_SELLER_TABS.length === 17`, all 6 locales).

### Batch 7.3 (Phase A -- `Template 10B`). Digital Bounty Board (`/api/bounties/*`, Wired Directly to `seller-orders/multi.ts` for `Platform Wallet OFF`)

#### 1. API Architecture, `resolveUserAiEndpointPolicy` & `_worker.ts` Routing

- **Explicit routing & legacy preservation:** Register `/api/bounties` and `/api/bounties/*` explicitly in `functions/_worker.ts` before `env.ASSETS.fetch(request)`. Leave `functions/api/seller/deal-hunter/offers.ts` untouched.
- **Explicit `resolveUserAiEndpointPolicy` rules (`functions/services/user_ai_api_service.ts#L160-254`):**
  - Hard-lock `FORBIDDEN` for `wcg_ai_usr_*` keys on Seller proposal endpoints (`POST /api/bounties/:id/proposals`), and declare `{ kind: 'SCOPED', scope: 'shopping' }` for Buyer operations on `/api/bounties*` so they never fall through to `PUBLIC` (`L253`). Authenticate Web sessions via `verifyMemberAuth` / `verifyStoreApiAccess` (`ISSUE-424` Auth `401/403` before `409/422`).
- **Standalone filter `functions/services/bounty_content_guard.ts`:** Independently block phone numbers (including spaced/dotted `098.xxx.xxxx`, `+84...`), bank account numbers (`8-19` digits paired with bank keywords/`stk`/`vietqr`), `0x...` wallet addresses, emails, external URLs/domains, and off-platform lure keywords (`zalo`, `telegram`, `tele`, `discord`, `facebook`, private DM prompts) -> return `422 CONTACT_LEAK_PROHIBITED`.

#### 2. Wiring `bounty_quote_token` into the Live Non-Custodial Checkout (`functions/api/seller-orders/multi.ts`)

1. **Extend `seller_orders` with 1-to-1 Bounty links:** In migration `functions/migrations/0093_buyer_bounty_board.sql`, add `ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT;` and `ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT;` (plus index `idx_seller_orders_bounty_id`).
2. **Real Non-Custodial Checkout Endpoint (`functions/api/seller-orders/multi.ts`):**
   - In the live codebase, `functions/api/seller-orders/index.ts` (`L61-62`) enforces `assertPlatformWalletEnabled` (Core Wallet mode, OFF by default), whereas **100% of Non-Custodial direct orders (`Direct SePay / MoMo / Crypto / Alipay` under `Platform Wallet OFF`) execute through `POST /api/seller-orders/multi`** (`functions/api/seller-orders/multi.ts`).
   - Therefore, **integrate `bounty_quote_token` directly into `functions/api/seller-orders/multi.ts`** (and mirror support in `seller-orders/index.ts` for Core Wallet mode):
     - When `bounty_quote_token` is supplied, require a single-item cart (`items.length === 1 && quantity === 1`) matching `product_id`, `seller_id`, and `buyer_member_id` inside the `HMAC-SHA256` token (30-minute TTL); return `409 BOUNTY_SINGLE_ITEM_ONLY` otherwise.
     - Override the item unit price with `offered_price_core` from the verified token and atomically execute CAS `UPDATE buyer_bounty_requests SET status = 'MATCHED', accepted_proposal_id = ?1, matched_order_id = ?2, updated_at = ?3 WHERE id = ?4 AND status = 'OPEN'` alongside inserting the `seller_orders` row with `bounty_id` & `bounty_proposal_id` (if CAS `changes === 0`, return `409 BOUNTY_ALREADY_MATCHED`).
3. **Bidirectional Lifecycle Synchronization:**
   - **On payment settlement:** Hook both **`settleDirectGatewayOrders`** (`functions/services/seller_gateway_shared.ts`) AND **`functions/api/seller-orders/multi/[id]/pay-core.ts`**: when an order with `bounty_id IS NOT NULL` settles to `'PAID'`/`'COMPLETED'`, transition `buyer_bounty_requests.status = 'COMPLETED'` and `buyer_bounty_proposals.status = 'ACCEPTED'`.
   - **On unpaid order expiry or cancellation:** Hook **`expireMatchedPendingOrders`** (`functions/services/seller_gateway_shared.ts`) and unpaid cancellation branches: revert `UPDATE buyer_bounty_requests SET status = 'OPEN', matched_order_id = NULL, updated_at = ? WHERE id = ? AND matched_order_id = ? AND status = 'MATCHED'` (if the bounty's `expires_at` has not passed; otherwise transition to `'EXPIRED'`).

#### 3. Migration `functions/migrations/0093_buyer_bounty_board.sql` (`ISSUE-410` Compliant)

```sql
CREATE TABLE IF NOT EXISTS buyer_bounty_requests (
  id TEXT PRIMARY KEY,
  buyer_member_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  title TEXT NOT NULL,
  requirements_clean TEXT NOT NULL,
  required_format_hint TEXT,
  budget_max_core INTEGER NOT NULL,
  source_zero_query TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN', -- 'OPEN' | 'MATCHED' | 'COMPLETED' | 'EXPIRED' | 'CANCELLED'
  accepted_proposal_id TEXT,
  matched_order_id TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_status_cat
  ON buyer_bounty_requests(status, category_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_buyer_bounty_requests_buyer
  ON buyer_bounty_requests(buyer_member_id, status);

CREATE TABLE IF NOT EXISTS buyer_bounty_proposals (
  id TEXT PRIMARY KEY,
  bounty_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  offered_price_core INTEGER NOT NULL,
  note_clean TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_buyer_bounty_proposals_seller_unique
  ON buyer_bounty_proposals(bounty_id, seller_id);

ALTER TABLE seller_orders ADD COLUMN bounty_id TEXT;
ALTER TABLE seller_orders ADD COLUMN bounty_proposal_id TEXT;

CREATE INDEX IF NOT EXISTS idx_seller_orders_bounty_id
  ON seller_orders(bounty_id);
```

## Part III. Detailed Technical Design -- Phase B (After Completing `MASTER_PLAN_47WEB.md` Stages 0 -> 5)

### Batch 7.1 (Phase B -- `Template 10C`). 1-Tap Try-Before-You-Pay Gateway (Placed Inside `seller_portal_routes.ts`, No Early `r2_used_bytes` Reference)

- **Mandatory prerequisites:** Completion of **Batch 4.5** (`REMOTE_MCP`), **Batch 5.1** (`R2_FILE` & `DIGITAL_ASSETS_BUCKET`), and **Batch 5.2** (`seller_disputes.evidence_json`).
- **Exact routing position:** Register `POST /api/trials/products/:productId` and `GET /api/trials/preview/:grantId` explicitly in `functions/_worker.ts` before `env.ASSETS.fetch(request)`, and register **`PUT /api/seller/products/:id/trial-preview` ahead of `/api/seller/products/:id`** inside `functions/routes/seller_portal_routes.ts`.
- **3 precision locks:**
  1. **Explicit dual auth (`verifyMemberAuth` + `wcg_ai_usr_*`):** Call `verifyMemberAuth` for Web/JWT sessions (and allow `wcg_ai_usr_*` with `scope = 'shopping'` in `resolveUserAiEndpointPolicy`), obeying `ISSUE-424` (Auth `401/403` first; enforce `COALESCE(trust_score, 0) >= 60` + verified account for `REMOTE_MCP_TRIAL`; enforce `UNIQUE(product_id, buyer_member_id)` + `edge_rate_limit_service.ts` + `trial_daily_shop_quota`; reject `INVENTORY` and `EXTERNAL_LINK`).
  2. **`R2_PREVIEW` upload & download decoupled from Batch 7.5 schema:**
     - **Seller preview upload (`PUT /api/seller/products/:id/trial-preview`):** Count exact streamed bytes via `TransformStream` enforcing hard **`15 MB`/file cap** + `computeStreamSha256Hex`, write to isolated prefix `sellers/${sellerId}/products/${productId}/preview/${safeName}`, and persist `preview_size_bytes` on `seller_product_digital_configs` (**without referencing `sellers.r2_used_bytes` yet**).
     - **Buyer preview download (`GET /api/trials/preview/:grantId?exp=...&sig=...`):** Verify Worker-proxied `HMAC-SHA256` signature (`10 min` TTL), execute atomic CAS `UPDATE product_trial_grants SET trial_calls_used = trial_calls_used + 1 WHERE id = ? AND trial_calls_used < trial_max_calls AND expires_at > ?`, then stream directly from `env.DIGITAL_ASSETS_BUCKET.get(preview_r2_key)` (`Cache-Control: private, no-store`).
  3. **Close `trial_max_calls` accounting in `public/templates/seller-mcp-starter.mjs` (`v2.0.1 -> v2.0.2`):** Add `remaining_calls INTEGER` to `shop_leases` (and `DEMO_INVENTORY`) plus helper `verifyAndConsumeLeaseToken(env, token)` when `mall_provision_item` receives `is_trial: true, trial_max_calls`.

### Batch 7.4 (Phase B -- `Template 10D`). Upgrade `digital_bundle_service.ts` (`CHECK >= 2`, Open `L234-240`) & Web Push PWA (`+vapid-public-key`)

- **Mandatory prerequisites:** Completion of **Batch 4.5**, **Batch 5.1**, and **Batch 5.4** (`agent_action_approvals`).
- **1. Upgrade `functions/services/digital_bundle_service.ts` matching 100% of existing schema constraints:**
  - **Respect `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)`** in `schema/d1_prod_schema.sql#L253`: `FIXED_COMBO` packs (where `required_pick_count` equals active item count) must contain **`2` to `10` products**.
  - **Expand `deliveryMode` at `functions/services/digital_bundle_service.ts` (`L234-240`):** Replace `deliveryMode !== 'INVENTORY'` guard to permit `deliveryMode IN ('INVENTORY', 'R2_FILE', 'REMOTE_MCP')` for products sharing the same `seller_id` (continue blocking `'EXTERNAL_LINK'` and `< 24h` auto-renewing leases).
  - **Two-phase fulfillment in `settleDirectGatewayOrders`** for `bundle_campaign_id` orders: Phase 1 atomically locks `INVENTORY` codes + grants `digital_file_grants` for `R2_FILE` items + marks order `PAID` inside `db.batch()`; Phase 2 invokes `mall_provision_item` using per-item idempotency key `${orderId}:bundle:${childProductId}:provision`. Expose `list_digital_bundles` & `create_bundle_direct_order` on `POST /api/mcp/buyer`.
- **2. Web Push PWA API & UI (`WEB_PWA` RFC 8291, explicitly registered in `_worker.ts`):**
  - Register all 3 `/api/user/push-subscriptions*` endpoints explicitly in `functions/_worker.ts` (`verifyMemberAuth` first per `ISSUE-424`, and add `/^\/api\/user\/push-subscriptions(\/|$)/` to `wcg_ai_usr_*` `FORBIDDEN` list):
    1. **`GET /api/user/push-subscriptions/vapid-public-key`:** Returns `{ enabled: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY), vapidPublicKey: env.VAPID_PUBLIC_KEY || null }` so Frontend retrieves `applicationServerKey` for `registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`.
    2. **`POST /api/user/push-subscriptions`:** Upsert Push subscription (`503 WEB_PUSH_NOT_CONFIGURED` if `VAPID_*` secrets are absent per **Rule 10**).
    3. **`DELETE /api/user/push-subscriptions`:** Unsubscribe Push endpoint.
  - Add a **"Browser Push Notifications (PWA)"** toggle inside Account Settings / Store Notifications (keeping `ALL_SELLER_TABS.length === 17`, all 6 locales), encrypting lightweight `< 180 bytes` payloads per **RFC 8291 (`aes128gcm` Web Crypto ECDH P-256)** and adding `push` + `notificationclick` listeners in `public/sw.js` that always call `showNotification(...)`.

### Batch 7.5 (Phase B -- `Template 10E`). `Seller Pro SaaS` B2B (`target_seller_id` Lock in `previewAdVoucher` with `discount_pct = 100`, CAS `r2_used_bytes`, & Dedicated B2B Webhook)

- **Mandatory prerequisite:** Completion of **Batch 5.1** (`R2_FILE`).
- **Exact routing position:** Register `/api/seller/saas/*` in `functions/_worker.ts` / `functions/routes/seller_portal_routes.ts` and register **`POST /api/webhooks/sepay/platform-saas`** directly in `functions/_worker.ts` (or at the top of `functions/routes/seller_gateways_routes.ts` **before** `/api/webhooks/sepay/seller/:sellerId`) ahead of `env.ASSETS.fetch(request)`.
- **3 Round-3 audit locks:**
  1. **Owner lock `target_seller_id` inside `previewAdVoucher` (`L1710`) & `discount_pct = 100` compatible with `prepareAtomicDebitParts` (`L909`) under `Platform Wallet OFF`:**
     - Add `ALTER TABLE sponsored_ad_vouchers ADD COLUMN target_seller_id TEXT DEFAULT NULL;` (plus index `idx_sponsored_ad_vouchers_target_seller`).
     - In `functions/services/sponsored_slots_service.ts`: pass `sellerId` into **`previewAdVoucher`** (`L1710`, called at `L1910`) checking `if (voucher.target_seller_id && voucher.target_seller_id !== sellerId)` -> reject `403 VOUCHER_NOT_OWNED`, and add `AND (target_seller_id IS NULL OR target_seller_id = ?)` to the usage CAS query at **`L1988-1997`**.
     - Because `prepareAtomicDebitParts` (`sponsored_slots_service.ts#L909`) skips Core Wallet debit only when `amount <= 0` (`finalCore === 0`), `PRO`-bundled ad vouchers must be issued with **`discount_pct = 100`** capped by `max_discount_core` matching the fixed `1`- or `3`-day slot package price (`max_uses = 1`). Thus `finalCore === 0` executes smoothly even with `Platform Wallet OFF` (still enforcing `min_seller_reputation_score`, `max_slots_per_advertiser = 2`, and zero AI MCP ranking interference).
  2. **Backfill & Atomic CAS `sellers.r2_used_bytes` across BOTH Main Uploads (Batch 5.1) AND Preview Uploads (Batch 7.1):**
     - In the Batch 7.5 migration, after adding `r2_quota_bytes` and `r2_used_bytes`, run a backfill `UPDATE sellers` summing existing `seller_product_releases.file_size_bytes` plus `COALESCE(seller_product_digital_configs.preview_size_bytes, 0)` (when Batch 7.1 is deployed).
     - Wire atomic CAS `UPDATE sellers SET r2_used_bytes = r2_used_bytes + ?1 WHERE id = ?2 AND r2_used_bytes + ?1 <= r2_quota_bytes` + `TransformStream` byte counter + rollback on error/draft delete into **both `r2_digital_delivery_service.ts` (Batch 5.1) and `preview_r2_key` uploads in `product_trial_service.ts` (Batch 7.1)**.
  3. **Fully decoupled from `billing_service.ts`, Dedicated B2B Webhook & Lossless Downgrade:**
     - `POST /api/webhooks/sepay/platform-saas` performs constant-time verification of `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET` (Fail-Closed per **Rule 10**), atomically transitions `seller_saas_invoices` to `'PAID'`, upgrades `r2_quota_bytes` (`10 GiB`), and issues `sponsored_ad_vouchers` (`discount_pct = 100`, bound to `target_seller_id`). After `72 hours` past `PRO` expiration, downgrade `r2_quota_bytes` to `200 MB` (blocking new over-quota uploads only while **preserving 100% of existing `digital_file_grants` download rights on past `PAID` orders**).

## Part IV. Execution Prompt Templates for Agent Handoff (`v1.3 Final` Canonical)

### Template 10A (Phase A -- Immediate) -- Batch 7.2: Block `wcg_sk_*`, Risk Lock `momo/crypto/alipay`, `ALLOWED_SCAM_ID_TYPES`, & Edge SVG Badge (`sellers.name`, `sw.js` Bypass)

```markdown
Verify clean working tree (`DIRTY_FILES=0`). Read `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Part II -- Batch 7.2, Phase A independent of Stages 0-5) and implement with `0` external dependencies and `0` new TypeScript errors:

1. Close Seller payout security & risk gates matching `functions/api/seller/sepay/index.ts` (`L211-242`):
   - In `PUT /api/seller/momo`, `PUT /api/seller/crypto`, and `PUT /api/seller/alipay` (plus shared guard in `functions/services/store_api_service.ts#L205-218` for safety before Stage 1.3), enforce `ISSUE-424` (Auth/RBAC `401/403` first), **explicitly check `if (storeAuth.authType === 'STORE_API_KEY')` returning `403 INTERACTIVE_SESSION_REQUIRED`** on all `method !== 'GET' && method !== 'HEAD'`, and reject `403 SELLER_PAYOUT_RISK_BLOCKED` + write `security_logs` when `COALESCE(seller.fraud_banned, 0) = 1` or shop risk state is `BLOCKED`.
   - Do not pass `partner_code`/`merchant_id`/`app_id` into `lookupIdentifierRisk`; in `functions/services/scam_risk_service.ts`, add `'CRYPTO_WALLET'` to **both `ScamIdType` (`L14`) AND `ALLOWED_SCAM_ID_TYPES` (`L17`)** plus a `normalizeScamIdentifier` branch (`L613-656`: normalize EVM `0x...` / Tron without requiring `bankName`, guarded by `if (isPepperSaltConfigured(env))`).
2. Create `functions/routes/trust_badge_routes.ts`, explicitly register `GET /stores/:slug/trust-badge.svg` in `functions/_worker.ts` ahead of `env.ASSETS.fetch(request)`, and add `!url.pathname.endsWith('/trust-badge.svg')` exclusion to `.svg` SWR caching in `public/sw.js` (`L95`):
   - Query real **`sellers.name`** column in `schema/d1_prod_schema.sql` (`L1941-1945`: `name`, `slug`, `status`, `reputation_score`, `fraud_banned`, `is_vacation`, `PAID`/`COMPLETED` order count from `seller_orders`, dispute resolution rate from `seller_disputes`).
   - Strictly XML-escape `sellers.name` and set `Content-Type: image/svg+xml; charset=utf-8`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin`, `Cache-Control: public, max-age=60, s-maxage=60, must-revalidate` + `ETag`. Embed HTML/Markdown copy box in the existing Store Profile card (preserve `ALL_SELLER_TABS.length === 17`, all 6 locales `vi, en, zh, th, lo, ru`).
3. Write tests verifying `wcg_sk_*` `FULL` blocked on `PUT /api/seller/(momo|crypto|alipay)`, `fraud_banned = 1` blocked, `'CRYPTO_WALLET'` validated via `ALLOWED_SCAM_ID_TYPES`, SVG `<script onload=...>` XSS blocked, and `s-maxage=60` headers on `createProdSchemaD1Harness()`. Run `npm run check:i18n`, `npm run check:locale-parity`, full test suite (`npm run test:quiet` or `npm test`), Chrome DevTools MCP verification (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 10B (Phase A -- Immediate) -- Batch 7.3: Digital Bounty Board (`/api/bounties/*`, Wired into `seller-orders/multi.ts`, `seller_gateway_shared.ts`, & AI Policy)

```markdown
Verify clean working tree (`DIRTY_FILES=0`). Read `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Part II -- Batch 7.3, Phase A pure Web independent of Stages 0-5) and implement:

1. Create migration `functions/migrations/0093_buyer_bounty_board.sql` (or next sequence in `functions/migrations/`) for `buyer_bounty_requests`, `buyer_bounty_proposals`, and `bounty_id` / `bounty_proposal_id` columns on `seller_orders` (separate `CREATE UNIQUE INDEX` per `ISSUE-410`, sync `schema/d1_prod_schema.sql`). Leave `functions/api/seller/deal-hunter/offers.ts` untouched.
2. Create `functions/services/bounty_content_guard.ts`, `functions/services/buyer_bounty_service.ts`, explicitly register `/api/bounties` & `/api/bounties/*` in `functions/_worker.ts` before `env.ASSETS.fetch(request)`, and explicitly declare `/api/bounties*` in `resolveUserAiEndpointPolicy` (`functions/services/user_ai_api_service.ts#L160-254`: `SCOPED('shopping')` for Buyer routes and `FORBIDDEN` on Seller proposal routes so nothing falls through to `PUBLIC` `L253`):
   - Enforce `ISSUE-424` (Auth `401/403` before `409/422`); `bounty_content_guard.ts` independently blocks phone numbers (including spaced/dotted), bank account numbers, wallet addresses, emails, external URLs/domains, and Zalo/Telegram/Facebook (`422 CONTACT_LEAK_PROHIBITED`); Seller proposals must reference a live `APPROVED`, `is_paused = 0`, `deleted_at IS NULL` `product_id` owned by that `seller_id` (rejecting `EXTERNAL_LINK` if present).
   - When Buyer accepts a proposal: issue `HMAC-SHA256` `bounty_quote_token` (`30 min` TTL) while **keeping `buyer_bounty_requests.status = 'OPEN'`**. Wire `bounty_quote_token` directly into **`functions/api/seller-orders/multi.ts`** (since `seller-orders/index.ts#L61` requires `assertPlatformWalletEnabled` when `Platform Wallet OFF`; enforce `items.length === 1 && quantity === 1`, returning `409 BOUNTY_SINGLE_ITEM_ONLY` on multi-item carts; mirror support in `seller-orders/index.ts` for Core Wallet mode): atomically CAS `OPEN -> MATCHED` and record `bounty_id`, `bounty_proposal_id` on `seller_orders`; wire lifecycle hooks into **`settleDirectGatewayOrders`**, **`functions/api/seller-orders/multi/[id]/pay-core.ts`** (transition to `'COMPLETED'` when `PAID`), and **`expireMatchedPendingOrders`** / cancel flows (revert `'MATCHED' -> 'OPEN'` on expiry/cancel).
3. Wire "Post Sourcing Request" CTA on the `0`-result search view of `UniversalMallView.tsx` and proposal UI within the existing 17 Seller Portal tabs (`ALL_SELLER_TABS.length === 17`, all 6 locales). Add tests verifying Bounty checkout via `seller-orders/multi.ts` under `Platform Wallet OFF`, rejecting `> 1` cart items, blocking phone/bank/URL leaks, rejecting cross-account token replay, reverting `'MATCHED' -> 'OPEN'` on `expireMatchedPendingOrders`, and transitioning to `'COMPLETED'` on `PAID` using `createProdSchemaD1Harness()`. Run `npm run check:i18n`, `npm run check:locale-parity`, full test suite (`npm run test:quiet` or `npm test`), Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```

### Template 10C (Phase B -- After Stages 0 -> 5) -- Batch 7.1: 1-Tap Try-Before-You-Pay (`seller_portal_routes.ts` Before `:id`, `15 MB` Stream Cap & `Starter v2.0.2`)

```markdown
Verify clean `git status` (`DIRTY_FILES=0`) AND that Batches 4.5 (`REMOTE_MCP`), 5.1 (`R2_FILE`), and 5.2 (`seller_disputes.evidence_json`) from `docs/MASTER_PLAN_47WEB.md` are complete. Read `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Part III -- Batch 7.1) and implement:

1. Create migration in `functions/migrations/` adding `trial_mode`, `trial_duration_seconds`, `trial_max_calls`, `trial_daily_shop_quota`, `preview_r2_key`, `preview_file_name`, `preview_size_bytes` to `seller_product_digital_configs` and table `product_trial_grants` (with `trial_calls_used INTEGER NOT NULL DEFAULT 0`, separate `CREATE UNIQUE INDEX` on `(product_id, buyer_member_id)` per `ISSUE-410`, sync `schema/d1_prod_schema.sql`).
2. Create `functions/services/product_trial_service.ts`, explicitly register `POST /api/trials/products/:productId` & `GET /api/trials/preview/:grantId` in `functions/_worker.ts`, and place **`PUT /api/seller/products/:id/trial-preview` ahead of `/api/seller/products/:id` in `functions/routes/seller_portal_routes.ts`** (plus `request_product_trial` tool on `POST /api/mcp/buyer`, declared `SCOPED('shopping')` in `resolveUserAiEndpointPolicy`):
   - Explicitly invoke `verifyMemberAuth` for Web/JWT (and support `wcg_ai_usr_*`), honoring `ISSUE-424`; enforce `COALESCE(trust_score, 0) >= 60` + verified account for `REMOTE_MCP_TRIAL`, 1-grant-per-member-per-product + `edge_rate_limit_service.ts` + `trial_daily_shop_quota`, blocking `INVENTORY`/`EXTERNAL_LINK`.
   - On Seller `preview_r2_key` upload: count exact bytes via `TransformStream` enforcing **`15 MB`/file cap** + `computeStreamSha256Hex` under isolated prefix `sellers/${sellerId}/products/${productId}/preview/${safeName}` (do not reference Batch 7.5 `sellers.r2_used_bytes`). On Buyer `GET /api/trials/preview/:grantId?exp=...&sig=...`: verify `10 min` HMAC, execute CAS `trial_calls_used < trial_max_calls`, stream from `env.DIGITAL_ASSETS_BUCKET.get(preview_r2_key)` (`Cache-Control: private, no-store`).
   - For `REMOTE_MCP_TRIAL`: invoke `mall_provision_item` (`order_id = "TRIAL-" + grantId`, `expires_at`, `{ is_trial: true, trial_max_calls }`) and bump `public/templates/seller-mcp-starter.mjs` to **`v2.0.2`** adding `remaining_calls` + `verifyAndConsumeLeaseToken` helper (verify with `node --check public/templates/seller-mcp-starter.mjs`).
3. Embed Trial settings into `SellerProductEditorModal.tsx` (`ALL_SELLER_TABS.length === 17`, all 6 locales). Add tests on `createProdSchemaD1Harness()`, run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, verify via Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and submit a 6-item report.
```

### Template 10D (Phase B -- After Stages 0 -> 5) -- Batch 7.4: Expand `digital_bundle_service.ts` (`L234-240`, `pick >= 2`) & Web Push PWA (`+vapid-public-key`)

```markdown
Verify clean `git status` (`DIRTY_FILES=0`) AND that Batches 4.5, 5.1, and 5.4 are complete. Read `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Part III -- Batch 7.4) and implement:

1. Upgrade `functions/services/digital_bundle_service.ts` and `settleDirectGatewayOrders` (`seller_gateway_shared.ts`) directly without creating duplicate bundle tables:
   - Relax `functions/services/digital_bundle_service.ts` (`L234-240`) to allow `deliveryMode IN ('INVENTORY', 'R2_FILE', 'REMOTE_MCP')` within the same `seller_id` (keep blocking `EXTERNAL_LINK` and `< 24h` lease packs), while keeping `FIXED_COMBO` sized **`2` to `10` items** matching `CHECK (required_pick_count >= 2 AND required_pick_count <= 10)` on `digital_bundle_campaigns` (`schema/d1_prod_schema.sql#L253`).
   - Two-phase fulfillment for `bundle_campaign_id` orders: Phase 1 locks `INVENTORY` codes + grants `digital_file_grants` for `R2_FILE` + marks order `PAID` in `db.batch()`; Phase 2 invokes `mall_provision_item` with idempotency key `${orderId}:bundle:${childProductId}:provision`. Expose `list_digital_bundles` & `create_bundle_direct_order` on `POST /api/mcp/buyer`.
2. Create migration in `functions/migrations/` for `user_push_subscriptions` (`platform = 'WEB_PWA'`, separate `CREATE UNIQUE INDEX` per `ISSUE-410`), create `functions/services/web_push_vapid_service.ts`, and explicitly register all 3 routes `GET /api/user/push-subscriptions/vapid-public-key`, `POST /api/user/push-subscriptions`, `DELETE /api/user/push-subscriptions` in `functions/_worker.ts` (`verifyMemberAuth` first per `ISSUE-424`, `FORBIDDEN` for `wcg_ai_usr_*`, Fail-Closed `503 WEB_PUSH_NOT_CONFIGURED` when `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` are absent per Rule 10):
   - Sign `VAPID` JWT (`ES256`) and encrypt lightweight `< 180 bytes` JSON payloads per **RFC 8291 (`aes128gcm` Web Crypto ECDH P-256 + HKDF-SHA-256)**; add `push` + `notificationclick` handlers in `public/sw.js` always invoking `self.registration.showNotification(...)` (with offline fallback).
   - Add "Browser Push Notifications (PWA)" toggle in Account / Store Settings (preserve `ALL_SELLER_TABS.length === 17`, all 6 locales).
3. Write tests covering multi-format bundle fulfillment (2-10 items, including `REMOTE_MCP` timeout recovery) and RFC 8291 Web Push + `vapid-public-key` endpoint on `createProdSchemaD1Harness()`; run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, verify via Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and submit a 6-item report.
```

### Template 10E (Phase B -- After Stages 0 -> 5) -- Batch 7.5: `Seller Pro SaaS` B2B (`previewAdVoucher` `L1710` `discount_pct = 100`, CAS `r2_used_bytes` & B2B Webhook)

```markdown
Verify clean `git status` (`DIRTY_FILES=0`) AND that Batch 5.1 (`R2_FILE`) is complete. Read `docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md` (Part III -- Batch 7.5) and implement the B2B SaaS tier preserving `0%` order commission & `Platform Wallet OFF`:

1. Create migration in `functions/migrations/` adding `saas_plan_tier` (`'FREE'`), `saas_plan_expires_at`, `r2_quota_bytes` (`209715200`), `r2_used_bytes` to `sellers` (plus backfill `UPDATE` summing existing `seller_product_releases.file_size_bytes` + `preview_size_bytes` if present), adding `ALTER TABLE sponsored_ad_vouchers ADD COLUMN target_seller_id TEXT DEFAULT NULL;`, and creating `seller_saas_invoices` (separate `CREATE UNIQUE INDEX` per `ISSUE-410`, sync `schema/d1_prod_schema.sql`).
2. Create `functions/services/seller_saas_service.ts` (decoupled from Buyer `billing_service.ts`, preserving `seller_lifecycle_service.ts`), explicitly register `/api/seller/saas/*` in `functions/_worker.ts` / `functions/routes/seller_portal_routes.ts` (`ISSUE-424`, block `wcg_sk_*` on `method !== 'GET'/'HEAD'` and block `wcg_ai_usr_*`) plus B2B Webhook **`POST /api/webhooks/sepay/platform-saas`** in `functions/_worker.ts` (or top of `functions/routes/seller_gateways_routes.ts` **before** `/api/webhooks/sepay/seller/:sellerId`; constant-time `SAAS_OPERATOR_SEPAY_WEBHOOK_SECRET` verification, Fail-Closed per Rule 10, gated by `SAAS_BILLING_ENABLED`):
   - In `functions/services/sponsored_slots_service.ts`, pass `sellerId` into **`previewAdVoucher`** (`L1710`, called at `L1910`) checking `if (voucher.target_seller_id && voucher.target_seller_id !== sellerId)` -> reject `403 VOUCHER_NOT_OWNED`, and add `(target_seller_id IS NULL OR target_seller_id = ?)` to the CAS decrement at **`L1988-1997`**. When a `PRO` invoice atomically settles to `'PAID'`, raise `r2_quota_bytes` (`10 GiB`), enable early Bounty notifications, and issue a `target_seller_id`-locked voucher with **`discount_pct = 100`** (capped by `max_discount_core` matching `1`/`3`-day fixed packages, `max_uses = 1`) so `finalCore === 0` flows smoothly through `prepareAtomicDebitParts` (`L909`) under `Platform Wallet OFF` (no separate sponsored slot box, no AI MCP ranking bias).
   - Wire atomic CAS `UPDATE sellers SET r2_used_bytes = r2_used_bytes + ?1 WHERE id = ?2 AND r2_used_bytes + ?1 <= r2_quota_bytes` + `TransformStream` byte counter + rollback on error/draft delete into **both `r2_digital_delivery_service.ts` (Batch 5.1) and `preview_r2_key` uploads (Batch 7.1 if enabled)**.
   - After `72 hours` past `PRO` expiration: revert `r2_quota_bytes` to `200 MB` (blocking new over-quota uploads only) while preserving 100% of published R2 files and existing `PAID` order `digital_file_grants`.
3. Embed R2 storage meter & SaaS plan card into an existing Seller Portal tab (`ALL_SELLER_TABS.length === 17`, all 6 locales). Write tests verifying Sponsored Slot booking via `PRO` voucher (`discount_pct = 100`, `finalCore = 0`) under `Platform Wallet OFF`, blocking cross-seller voucher reuse in `previewAdVoucher` + CAS `L1988`, concurrent `r2_used_bytes` race prevention, B2B Webhook settlement, and post-expiry file downloads on `createProdSchemaD1Harness()`. Run `npm run test:quiet`, `npm run check:i18n`, `npm run check:locale-parity`, check `dist/_worker.js` budget, verify via Chrome DevTools MCP (`1366x768` & `390x844`, `/` & `/en/`), and deliver a 6-item report.
```
