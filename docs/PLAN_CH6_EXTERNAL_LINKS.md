# TECHNICAL PLAN STAGE 6 (v1.2 Final -- 100% Gold Master After Round 2 Review): External Marketplace Link Listings & Automatic Source Classification (`EXTERNAL_LINK`) for 47-Web

**Project:** `trduck19-netizen/47-web` (*Pine Universal Mall* -- `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev/admin`)
**Version:** `v1.2 Final` (**100% Gold Master** after 2 rounds of line-by-line verification against real function signatures and source code on `14/12/2026`)
**Execution Property:** **100% Order-Independent** -- runs cleanly on current source code (before or after Stages 2-5 with `0` compile errors), `0` external npm packages, keeps `dist/_worker.js` below `8.20 MiB`, and keeps `/api/sync-lite` payload lean at ~`49 KB`.

## Mandatory Implementation Rules on Repo `47-web`

1. **Clean Working Tree (`ISSUE-414`):** Before running Batch 6.1 or Batch 6.2, verify `git status --short` reports `DIRTY_FILES=0`.
2. **Bundle Budget & Lean Sync Payload:**
   - Keep `dist/_worker.js` under the `8.20 MiB` warning threshold (`10.00 MB` hard cap in `scripts/check-lean-budgets.cjs`), using pure Web `URL` API and native `fetch` (`0` external SDKs, total new code < `10 KB`).
   - **Preserve Lean Step 4 (`/api/sync-lite` ~`49 KB`):** **NEVER** embed raw `external_url` in public payloads of `/api/sync-lite`, `loadAllStoreProductsD1` (both primary and fallback queries), `/api/products`, or `/api/stores/:slug/products`. Public storefronts receive only `fulfillment_mode`, `external_platform`, and `external_domain`, routing buy buttons to `/api/out/${product.id}` (only owner-scoped `GET /api/seller/products*` and Admin APIs return full `external_url` for edit forms).
3. **Project Security, D1 & UI Invariants:**
   - `ISSUE-410`: Every `CREATE INDEX` statement in migrations must be separated after `ALTER TABLE`, and `schema/d1_prod_schema.sql` must be updated in lockstep.
   - `ISSUE-424`: On every protected route (`/api/seller/*`, `/api/admin/*`, `/api/cart/*`), always run Auth/RBAC (`401` / `403`) **BEFORE** feature checks or returning `409 EXTERNAL_LISTING_REDIRECT_ONLY`.
   - Preserve exact **17 Seller Portal tabs** (`ALL_SELLER_TABS.length === 17` in `scripts/tests/test_seller_portal_standalone.ts`).
4. **Multilingual (6 Locales) & Live Visual Verification:**
   - Add complete translation keys for all **6 locales in `src/locales/`** (`vi`, `en`, `zh`, `th`, `lo`, `ru`), achieving `0` errors on `npm run check:i18n`.
   - Visually verify via **Chrome DevTools MCP** at both Desktop `1366x768` & Mobile `390x844`, on `/` (VI) and `/en/` (EN) (`scripts/verify-visual-cdp.mjs`).
   - Run the full `83+` test suite via `npm run test:quiet` before finalizing each batch.

## Part I. Automatic External Marketplace Detection & Classification Matrix

The system writes both **`seller_products.fulfillment_mode = 'EXTERNAL_LINK'`** AND **`seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`** in sync (matching the dual-field contract in `src/components/seller/SellerProductEditorModal.tsx#L300-332`). When a Seller edits an existing product to switch **from `EXTERNAL_LINK` back to an on-platform fulfillment mode** (`AUTO_VAULT`, `WEBHOOK`, `MANUAL_SERVICE`, `SHIPPING`, etc.), the Backend must **clear `external_url = NULL, external_platform = NULL, external_domain = NULL`** so product cards do not retain stale external platform badges.

Both Frontend (`0ms` preview) and Backend (single source of truth when writing to D1) share exact hostname suffix matching (`host === domain || host.endsWith('.' + domain)`):

| Platform Code (`external_platform`) | Display Name | Accepted Root Domains | Official Shortlinks (`OFFICIAL_MARKETPLACE_SHORTENERS`) | Moderation & Display Policy |
| :--- | :--- | :--- | :--- | :--- |
| `SHOPEE` | Shopee | `shopee.vn`, `shopee.sg`, `shopee.co.th`, `shopee.com.my`, `shopee.ph`, `shopee.tw`, `shopee.com.br`, `shopee.co.id` | `shp.ee`, `s.shopee.vn`, `vn.shp.ee` | Standard `ACTIVE` shop flow (`TRIAL` shops go to `PENDING_REVIEW`); opens new tab preserving affiliate ref |
| `AMAZON` | Amazon | `amazon.com`, `amazon.co.jp`, `amazon.co.uk`, `amazon.de`, `amazon.sg`, `amazon.ca`, `amazon.com.au` | `amzn.to`, `a.co` | Standard flow; opens new tab to Amazon listing |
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
| `OTHER_EXTERNAL` | External Web | HTTPS port `443` domain outside blocklists & clean on `scam_risk_service.ts` | *(Blind shortlinks banned)* | **Mandatory `PENDING_REVIEW` (manual Admin approval)** even for `ACTIVE` shops; buyer click shows 1-tap domain confirmation modal |

**Hard-blocked third-party blind shorteners (`BLIND_SHORTENER_HOSTS`):**
`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl`. Matching hosts immediately return `400 BLIND_SHORTENER_NOT_ALLOWED`.

## Part II. Technical Locks Verified 100% Against Real Function Signatures & Source Lines

### 1. `seller_products.status = 'APPROVED'` & All 4 `bumpCatalogEpoch` Invalidation Points
- **Matches real schema (`schema/d1_prod_schema.sql#L1669`):** All public catalog queries and `GET`/`HEAD /api/out/:productId` consistently enforce:
  - On `seller_products sp`: **`UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused, 0) = 0 AND sp.deleted_at IS NULL`**.
  - On `sellers s`: **`UPPER(s.status) IN ('ACTIVE', 'TRIAL') AND COALESCE(s.fraud_banned, 0) = 0 AND COALESCE(s.is_vacation, 0) = 0 AND s.deleted_at IS NULL`**.
- **Complete `catalogEpoch` refresh coverage (zero stale cache lag on both Approve and Suspend):**
  - Add `await bumpCatalogEpoch(env.DB)` across all **4 Admin routes**:
    1. `functions/api/admin/seller-products/[id]/approve.ts` *(so newly approved `OTHER_EXTERNAL` or `TRIAL` listings appear immediately on storefront and open `/api/out/:id` without hitting stale `404` cache)*
    2. `functions/api/admin/seller-products/[id]/reject.ts`
    3. `functions/api/admin/sellers/[id]/suspend.ts`
    4. `functions/api/admin/sellers/[id]/unsuspend.ts`
  - Also invoke `await bumpCatalogEpoch(env.DB)` on create/edit/toggle `is_paused`/soft-delete in `functions/api/seller/products/index.ts` & `functions/api/seller/products/[id].ts`.

### 2. Real `ssrf_service.ts` Signatures, `isPepperSaltConfigured` Guard for `scam_risk_service.ts`, & Shortlink `403` Fallback
- **Core SSRF module:** Directly import **`isSafeExternalUrl`** (`L235`) and **`resolveAndValidateHostDns`** (`L279`) from **`functions/services/ssrf_service.ts`**, enforcing `url.protocol === 'https:' && (url.port === '' || url.port === '443')`, rejecting credentials (`username`/`password`), bare IPs/localhost, and all platform-owned domains (`*.pages.dev`, `codegame.shop`).
- **Single-object signature of `lookupIdentifierRisk` with `PEPPER_SALT` guard (`functions/services/scam_risk_service.ts#L1963-1982`):**
  - Real `lookupIdentifierRisk` accepts a **single params object** and calls `requirePepperSalt(params.env)` at `L1973` (throwing `ScamRiskConfigError` if `PEPPER_SALT` < 16 chars is unset, e.g., in unit tests without that env var).
  - Therefore `external_link_service.ts` **MUST** wrap the call in the standard guard:
    ```ts
    if (isPepperSaltConfigured(env)) {
      const risk = await lookupIdentifierRisk({
        db: env.DB,
        env,
        idType: 'DOMAIN',
        rawValue: candidateHost,
      });
      // If confirmed scam / high-risk domain -> return 400 SCAM_DOMAIN_BLOCKED + write security_logs
    }
    ```
  - Check both the original hostname and the resolved hostname after shortlink expansion.
- **Official shortlink resolution resilient to Anti-Bot CDNs & Offline Tests:**
  - For canonical root marketplace domains (`shopee.vn`, `amazon.com`, etc.): `0` outbound `fetch` calls.
  - For `OFFICIAL_MARKETPLACE_SHORTENERS`: follow at most `3` hops with `redirect: 'manual'`, `AbortSignal.timeout(2500)`, immediately calling `res.body?.cancel()`. If a `Location` header leaves the original marketplace ecosystem or fails SSRF/scam checks -> hard block `400 SHORTLINK_DESTINATION_MISMATCH`; if upstream CDN blocks Workers IP (`403`/`429`/`5xx`/timeout/challenge with no foreign `Location`) -> soft fallback retaining the official shortlink. Support injectable mock `fetchImpl`/`dnsResolver` for 100% deterministic offline unit tests.

### 3. Both SQL Queries in `d1_service.ts`, Preserving `snake_case` in `dataService.ts`, & Restoring Edit Form State
- **Both queries in `loadAllStoreProductsD1` (`functions/services/d1_service.ts`):**
  - Add `sp.fulfillment_mode, sp.external_platform, sp.external_domain` to **both the primary query (`L7955-8029`) AND the secondary fallback query (`L8147-8158`)** (still omitting raw `external_url` from public payload to keep `/api/sync-lite` ~`49 KB`; guard fallback for minimal legacy test schemas missing the new columns by returning `NULL`).
  - On Seller Portal: ensure both `GET /api/seller/products` (`seller/products/index.ts`) and `GET /api/seller/products/[id]` return full `fulfillment_mode`, `external_url`, `external_platform`, `external_domain`, and `outbound_click_count` to the owning seller.
- **Dual `snake_case` + `camelCase` handling in `src/services/dataService.ts` (`L3150-3166`):**
  - Because `getStoreProducts()` (`L3150-3156`) spreads `...p` preserving `snake_case` fields from `/api/sync-lite` (`stock_quantity`, `fulfillment_mode`, `external_platform`, `external_domain`), `.sort()` (`L3157-3162`) must safely read both shapes:
    `const isExtA = String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK';`
    `const aInStock = isExtA || Number(a.stock_quantity ?? (a as any).stockQuantity ?? 0) > 0;`
    (same for `b`). This keeps `stock_quantity = 0` truthful for internal inventory while ensuring external listings are **never demoted to the bottom of the catalog**.
- **Full state restoration when editing an existing listing (`src/components/seller/SellerProductEditorModal.tsx#L137-140`):**
  - When opening the edit modal for a product with `fulfillment_mode === 'EXTERNAL_LINK'` (or `delivery_mode === 'EXTERNAL_LINK'`), restore mode `'EXTERNAL_LINK'`, prefill saved `external_url`, and render the detected platform badge immediately.

### 4. Locking Real Cart (`cart/items/*`), Order (`seller-orders/*`), Resell, Deal Hunter & AI `OFF_PLATFORM_LURE` Rules
- **Lock real filenames across all 6 on-platform transaction entry points (enforcing `ISSUE-424` Auth `401/403` first):**
  1. **`functions/api/seller-orders/multi.ts` (`L385`)**: block with `409 EXTERNAL_LISTING_REDIRECT_ONLY` plus `{ external_platform, external_domain, outbound_path: '/api/out/' + productId }`.
  2. **`functions/api/seller-orders/index.ts` (`L230`)**: block with `409 EXTERNAL_LISTING_REDIRECT_ONLY`.
  3. **Cart endpoints matching real folder layout:**
     - **`functions/api/cart/items/index.ts`** (`POST` add to cart) & **`functions/api/cart/items/[id].ts`** (`PUT` change quantity): hard block `409 EXTERNAL_LISTING_REDIRECT_ONLY`.
     - **`functions/api/cart/sync.ts`** & **`loadLiveProductsMap` in `functions/api/cart/index.ts` (`L50`)**: gracefully strip any `fulfillment_mode === 'EXTERNAL_LINK'` items (if a seller switched a previously carted item to an external link) without breaking the rest of the buyer's digital cart.
  4. **`functions/api/seller/products/[id]/resell.ts` (`L40`)**: block with `400 EXTERNAL_LINK_RESELL_FORBIDDEN` (and force `resell_enabled = 0` when saving `EXTERNAL_LINK`).
  5. **`functions/api/seller/deal-hunter/offers.ts`**: block with `400 EXTERNAL_LINK_DEAL_FORBIDDEN`.
  6. **MCP / RFQ gateway (soft-compatible if present in repo):** block `create_direct_order` (`409`) and force `rfq_enabled = 0`.
- **Keep `price_core > 0`, refine `gemini_ai_service.ts` (`L1463`), & manual moderation for `OTHER_EXTERNAL` / `TRIAL`:**
  - Keep **Reference Listed Price `price_core > 0`** mandatory.
  - In `functions/services/gemini_ai_service.ts` (`L1463`): when `fulfillment_mode === 'EXTERNAL_LINK'`, exempt `OFF_PLATFORM_LURE` only for mentioning the target e-commerce marketplace name, while **STILL HARD-BLOCKING** phone numbers, Zalo, Telegram, personal Facebook profiles, or personal bank account numbers in descriptions.
  - All `OTHER_EXTERNAL` listings and all `EXTERNAL_LINK` listings from `TRIAL` shops are forced to `status = 'PENDING_REVIEW'` (hard cap of `5` `EXTERNAL_LINK` products per `TRIAL` shop).

### 5. `GET` / `HEAD /api/out/:productId`: Bot/Prefetch Filtering & `Referrer-Policy: strict-origin`
- Register `GET` and `HEAD /api/out/:productId` in `functions/_worker.ts` before the SPA/Geo-IP branch at `L2678` (never accept arbitrary `?url=` parameters).
- Resolve target via `caches.default` keyed by `catalogEpoch`; apply the `outbound_redirect` bucket in `edge_rate_limit_service.ts`.
- **Increment `outbound_click_count`** via `ctx.waitUntil` ONLY when `request.method === 'GET'`, no `Purpose: prefetch` / `Sec-Purpose: prefetch` / `X-Purpose: preview` / `Moz-Prefetch` header is present, and `User-Agent` does not match bot/preview patterns (`bot|crawler|spider|preview|facebookexternalhit|Facebot|TelegramBot|Zalo|Twitterbot|Slackbot|WhatsApp|Discordbot|curl|wget`, case-insensitive).
- Return `302 Found` to `external_url` with `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, and `X-Robots-Tag: noindex, nofollow`.

## Part III. D1 Migration & Complete File Touchpoint Inventory

### 1. New D1 Migration (`ISSUE-410` Compliant)

```sql
-- Add external marketplace link metadata directly onto seller_products
ALTER TABLE seller_products ADD COLUMN external_url TEXT;
ALTER TABLE seller_products ADD COLUMN external_platform TEXT;
ALTER TABLE seller_products ADD COLUMN external_domain TEXT;
ALTER TABLE seller_products ADD COLUMN outbound_click_count INTEGER NOT NULL DEFAULT 0;

-- Separate CREATE INDEX after ALTER TABLE per ISSUE-410
CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status
  ON seller_products(external_platform, status);
```

### 2. Exact Repository Touchpoints

- **Backend & D1:**
  - `migrations/<next>_external_link_products.sql` & `schema/d1_prod_schema.sql`
  - `functions/services/external_link_service.ts` *(new file < 8 KB)*
  - `functions/services/ssrf_service.ts` *(`isSafeExternalUrl` `L235`, `resolveAndValidateHostDns` `L279`)*
  - `functions/services/scam_risk_service.ts` *(`isPepperSaltConfigured`, `lookupIdentifierRisk({ db, env, idType: 'DOMAIN', rawValue })` `L1963-1982`)*
  - `functions/services/gemini_ai_service.ts` *(`L1463`, `L1515`)*
  - `functions/services/d1_service.ts` *(`loadAllStoreProductsD1`: both primary query `L7955-8029` AND fallback query `L8147-8158`)*
  - `functions/services/search_service.ts` *(`L217-253`: expand search across `APPROVED` `seller_products` + `?external_platform=...` filter)*
  - `functions/api/seller/products/index.ts` & `functions/api/seller/products/[id].ts` *(dual-write `fulfillment_mode` + `delivery_mode`, return full `external_*` on owner `GET`, clear `external_* = NULL` when switching back to on-platform modes, call `bumpCatalogEpoch`)*
  - `functions/api/products/index.ts` (`L161-201`), `functions/api/products/[id].ts` (`L79-85`), `functions/api/stores/[slug]/products.ts` (`L78`)
  - `functions/api/seller-orders/multi.ts` (`L385`), `functions/api/seller-orders/index.ts` (`L230`)
  - `functions/api/cart/items/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/index.ts` (`loadLiveProductsMap` `L50`), `functions/api/cart/sync.ts`
  - `functions/api/seller/products/[id]/resell.ts` (`L40`), `functions/api/seller/deal-hunter/offers.ts`
  - `functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts` *(all 4 call `bumpCatalogEpoch(env.DB)`)*
  - `functions/_worker.ts` *(register `GET` & `HEAD /api/out/:productId` before `L2678`)*
- **Frontend & Multilingual (6 Locales):**
  - `src/utils/externalLinkClassifier.ts`
  - `src/services/dataService.ts` *(`L3150-3166`: safely read both `fulfillment_mode` snake_case and `fulfillmentMode` camelCase in `.sort()`)*
  - `src/components/seller/SellerProductEditorModal.tsx` *(`L137-140` restore `'EXTERNAL_LINK'` + `external_url` on edit; `L300-332` payload submission)*
  - `src/components/seller/SellerCenterView.tsx` *(preserve `ALL_SELLER_TABS.length === 17`)*
  - `src/components/mall/UniversalMallView.tsx` (`L652`), `src/components/seller/PublicStoreView.tsx`, `src/components/ProductDetailModal.tsx` (`L471-473`)
  - `src/locales/vi.json`, `en.json`, `zh.json`, `th.json`, `lo.json`, `ru.json`

## Part IV. Execution Prompt Templates for Agent Handoff (v1.2 Final -- 100% Locked)

> **Execution Guide:** Save this plan at `docs/PLAN_CH6_EXTERNAL_LINKS.md`, then execute **Template 9A** followed by **Template 9B**.

### Template 9A -- Batch 6.1: Backend, D1 Migration, 0-SDK Classifier, 6 Transaction Locks & `/api/out/:productId`

```text
Verify `git status --short` confirms a clean working tree (`DIRTY_FILES=0`). Read `docs/PLAN_CH6_EXTERNAL_LINKS.md` (v1.2 Final) and implement the Backend layer for External Marketplace Link Listings (`EXTERNAL_LINK`) with `0` external npm packages and `0` new TypeScript errors:

1. Inspect the verified touchpoints: `schema/d1_prod_schema.sql`, `functions/services/ssrf_service.ts`, `functions/services/scam_risk_service.ts` (`L1963-1982`), `functions/services/gemini_ai_service.ts` (`L1463-1520`), `functions/services/d1_service.ts` (`loadAllStoreProductsD1` both `L7955-8029` and `L8147-8158`), `functions/services/search_service.ts` (`L217-253`), `functions/services/edge_rate_limit_service.ts`, `functions/services/cache_service.ts`, `functions/api/seller/products/index.ts`, `functions/api/seller/products/[id].ts`, `functions/api/products/index.ts`, `functions/api/products/[id].ts`, `functions/api/stores/[slug]/products.ts`, `functions/api/seller-orders/multi.ts`, `functions/api/seller-orders/index.ts`, `functions/api/cart/items/index.ts`, `functions/api/cart/items/[id].ts`, `functions/api/cart/index.ts` (`L50`), `functions/api/cart/sync.ts`, `functions/api/seller/products/[id]/resell.ts`, `functions/api/seller/deal-hunter/offers.ts`, `functions/api/admin/seller-products/[id]/approve.ts`, `reject.ts`, `functions/api/admin/sellers/[id]/suspend.ts`, `unsuspend.ts`, and `functions/_worker.ts`.

2. Create a new D1 migration adding `external_url TEXT`, `external_platform TEXT`, `external_domain TEXT`, and `outbound_click_count INTEGER NOT NULL DEFAULT 0` to `seller_products`; separate `CREATE INDEX IF NOT EXISTS idx_seller_products_ext_platform_status ON seller_products(external_platform, status)` after `ALTER TABLE` per `ISSUE-410`, and sync `schema/d1_prod_schema.sql`.

3. Create `functions/services/external_link_service.ts` (< 8 KB, 0 external SDKs):
   - Use `isSafeExternalUrl` + `resolveAndValidateHostDns` from `functions/services/ssrf_service.ts` (enforce `https:` and `port === '' || port === '443'`, disallow `username`/`password`, disallow raw IP/localhost, block platform domains `*.pages.dev`, `codegame.shop`).
   - Run anti-scam lookup via single-object `scam_risk_service.ts` signature wrapped in `PEPPER_SALT` guard: `if (isPepperSaltConfigured(env)) { const risk = await lookupIdentifierRisk({ db: env.DB, env, idType: 'DOMAIN', rawValue: host }); ... }` -- block confirmed scam domains with `400 SCAM_DOMAIN_BLOCKED` + `security_logs` (avoid throwing `ScamRiskConfigError` when tests omit `PEPPER_SALT`).
   - Hard-block blind shorteners (`bit.ly`, `bitly.com`, `tinyurl.com`, `t.co`, `cutt.ly`, `rebrand.ly`, `is.gd`, `v.gd`, `ow.ly`, `rb.gy`, `shorturl.at`, `tiny.cc`, `lnkd.in`, `goo.gl`) with `400 BLIND_SHORTENER_NOT_ALLOWED`.
   - Exact hostname suffix matching (`host === d || host.endsWith('.' + d)`, never `.includes()`) for `SHOPEE`, `AMAZON`, `TIKTOK_SHOP`, `LAZADA`, `TIKI`, `ALIEXPRESS`, `EBAY`, `ETSY`, `GUMROAD`, `LEMON_SQUEEZY`, `STEAM`, `GOOGLE_PLAY`, `APP_STORE`, and `OTHER_EXTERNAL`.
   - For `OFFICIAL_MARKETPLACE_SHORTENERS` (`shp.ee`, `s.shopee.vn`, `vn.shp.ee`, `amzn.to`, `a.co`, `vt.tiktok.com`, `vm.tiktok.com`, `s.lazada.vn`, `lzd.co`, `ti.ki`, `s.click.aliexpress.com`, `a.aliexpress.com`, `ebay.to`, `etsy.me`, `s.team`): follow up to 3 hops with `redirect: 'manual'`, `AbortSignal.timeout(2500)`, cancel `res.body?.cancel()`. Reject off-ecosystem/SSRF/scam `Location` targets with `400 SHORTLINK_DESTINATION_MISMATCH`; soft-fallback on CDN blocks (`403`/`429`/`5xx`/timeout/challenge without foreign `Location`). Support injectable mock `fetch`/`dnsResolver` for deterministic offline unit tests.

4. Update listing flow, moderation, and lock all 6 on-platform transaction entry points (`ISSUE-424` Auth/RBAC `401/403` FIRST):
   - In `seller/products/index.ts` & `[id].ts` (and `/api/mcp/seller` if present): dual-write `seller_products.fulfillment_mode = 'EXTERNAL_LINK'` AND `seller_product_digital_configs.delivery_mode = 'EXTERNAL_LINK'`, compute `external_platform`/`external_domain` server-side only, enforce `price_core > 0`, force `resell_enabled = 0` (and `rfq_enabled = 0` if column exists). Clear `external_url = NULL, external_platform = NULL, external_domain = NULL` when switching back to on-platform modes. Return full `external_*` + `outbound_click_count` on owner `GET`. Force `status = 'PENDING_REVIEW'` for all `OTHER_EXTERNAL` and `TRIAL` shop `EXTERNAL_LINK` listings (cap `5` per `TRIAL` shop).
   - In `gemini_ai_service.ts` (`L1463`): when `fulfillment_mode === 'EXTERNAL_LINK'`, exempt target marketplace mentions from `OFF_PLATFORM_LURE`, while STILL hard-blocking personal phone/Zalo/Telegram/bank details.
   - Lock `EXTERNAL_LINK` at: `seller-orders/multi.ts` (`409 EXTERNAL_LISTING_REDIRECT_ONLY` + `outbound_path`), `seller-orders/index.ts` (`409`), `cart/items/index.ts` (`POST` `409`), `cart/items/[id].ts` (`PUT` `409`), `cart/sync.ts` + `loadLiveProductsMap` in `cart/index.ts` (`L50`, softly filter out `EXTERNAL_LINK` IDs), `seller/products/[id]/resell.ts` (`400 EXTERNAL_LINK_RESELL_FORBIDDEN`), `seller/deal-hunter/offers.ts` (`400`), and Buyer MCP `create_direct_order` (if present).
   - Project `fulfillment_mode`, `external_platform`, `external_domain` (NEVER raw `external_url` in `/api/sync-lite` to preserve ~49 KB Lean payload; keep `stock_quantity = 0`) in **both queries** (`L7955-8029` and fallback `L8147-8158`) of `loadAllStoreProductsD1` (`d1_service.ts`), plus `products/index.ts`, `products/[id].ts`, `stores/[slug]/products.ts`; extend `search_service.ts` to search `APPROVED` active `seller_products` + `?external_platform=...`.
   - Call `await bumpCatalogEpoch(env.DB)` in all 4 Admin routes (`admin/seller-products/[id]/approve.ts`, `reject.ts`, `admin/sellers/[id]/suspend.ts`, `unsuspend.ts`) and on pause/unpause/delete in `seller/products/[id].ts`.

5. Expose `GET` & `HEAD /api/out/:productId` in `functions/_worker.ts` (before `L2678`, no `?url=`): redirect only when `sp.fulfillment_mode = 'EXTERNAL_LINK' AND UPPER(sp.status) = 'APPROVED' AND COALESCE(sp.is_paused,0) = 0 AND sp.deleted_at IS NULL` AND `UPPER(s.status) IN ('ACTIVE','TRIAL') AND COALESCE(s.fraud_banned,0) = 0 AND COALESCE(s.is_vacation,0) = 0 AND s.deleted_at IS NULL` (cached via `caches.default` keyed with `catalogEpoch`); apply `edge_rate_limit_service.ts`; increment `outbound_click_count` via `ctx.waitUntil` only on genuine user `GET` (exclude `HEAD`, `Purpose/Sec-Purpose: prefetch`, and bot/preview UAs); return `302` with `Cache-Control: private, no-store`, `Referrer-Policy: strict-origin`, `X-Robots-Tag: noindex, nofollow`.

6. Add comprehensive tests on `createProdSchemaD1Harness()` covering all branches (with and without `PEPPER_SALT`, blocking `shopee.vn.evil.com`/`bit.ly`/port `8443`, shortlink `403` fallback, clearing `external_* = NULL` on mode revert, locking `cart/items/*` + graceful `cart/sync.ts` filtering, bot/prefetch filtering, and immediate `/api/out/:id` invalidation via `bumpCatalogEpoch` on both `approve.ts` and `suspend.ts`). Run `npm run test:quiet` to 100% green and submit a 6-item report.
```

### Template 9B -- Batch 6.2: Seller Portal UI (Preserve 17 Tabs), Storefront UI, `dataService.ts` (`snake_case`), & 6 Locales + CDP

```text
Verify Batch 6.1 passed cleanly and `DIRTY_FILES=0`. Read `docs/PLAN_CH6_EXTERNAL_LINKS.md` (v1.2 Final) and implement the Frontend + Multilingual layer for External Marketplace Link Listings (`EXTERNAL_LINK`):

1. Create `src/utils/externalLinkClassifier.ts` sharing exact hostname suffix rules with `external_link_service.ts` for instant (`0ms`) badge preview, and update `src/services/dataService.ts` (`L3150-3166`):
   - Map `fulfillment_mode` / `fulfillmentMode`, `external_platform` / `externalPlatform`, `external_domain` / `externalDomain`, and `outbound_click_count` / `outboundClickCount`.
   - In `.sort()` (`L3157-3162`), safely inspect both raw `snake_case` from `/api/sync-lite` and `camelCase`: `String(a.fulfillment_mode || (a as any).fulfillmentMode || '').toUpperCase() === 'EXTERNAL_LINK'` so external listings always rank alongside in-stock items (never pushed to the bottom due to `stock_quantity === 0`, without fabricating fake inventory counts).

2. Update `src/components/seller/SellerProductEditorModal.tsx` (`L137-140`, `L300-332`) and `src/components/seller/SellerCenterView.tsx` (MUST preserve `ALL_SELLER_TABS.length === 17` for `scripts/tests/test_seller_portal_standalone.ts`):
   - At `L137-140` (edit modal init): restore `'EXTERNAL_LINK'` mode and prefill saved `external_url` so editing never resets back to `'AUTO_VAULT'`.
   - When `'EXTERNAL_LINK'` is selected (`L300-332`), dual-submit `fulfillment_mode: 'EXTERNAL_LINK'` and `delivery_mode: 'EXTERNAL_LINK'`, hide `AUTO_VAULT`/`INVENTORY` vault controls and disable Resell; render `https://...` URL input with readonly badge "Auto-detected: [Platform] (`domain`)" (flag `http://`, non-443 ports, and `bit.ly`/`tinyurl.com` immediately; note manual Admin review for `OTHER_EXTERNAL`); relabel price field to "Reference Listed Price" (still requiring `> 0`).
   - Display external platform badge + `outbound_click_count` on the Seller product table.

3. Update public storefront in `src/components/mall/UniversalMallView.tsx` (`L652`), `src/components/seller/PublicStoreView.tsx`, and `src/components/ProductDetailModal.tsx` (`L471-473`) for guest visitors without requiring sign-in:
   - Render prominent Platform Badge (`Shopee`, `Amazon`, `TikTok Shop`, `Lazada`, `Tiki`, `AliExpress`, `Steam`, `Gumroad`, etc., or `External Web`) with target domain (`-> shopee.vn`) instead of inventory count, never showing "Out of stock" when `stock_quantity === 0`.
   - Add quick Source/Platform Filter Chips (`All`, `On-Platform Checkout`, plus only external platforms having >= `1` visible listing -- auto-hide 0-count platforms to stay compact on Mobile `390x844`).
   - Replace Add-to-Cart / On-Platform Buy buttons on `EXTERNAL_LINK` cards with outbound CTA (`Buy on Shopee ->` / `View on Amazon ->`) pointing to `/api/out/${product.id}` with `target="_blank" rel="noopener noreferrer nofollow sponsored"` (works for unauthenticated guests). For `OTHER_EXTERNAL`, show a compact 1-tap domain confirmation prompt before opening the new tab.

4. Add all new translation keys across all **6 locale files** `src/locales/vi.json`, `en.json`, `zh.json`, `th.json`, `lo.json`, `ru.json` (`0` errors on `npm run check:i18n`, `0` new TypeScript errors).

5. Run `npm run test:quiet` (confirming `test_seller_portal_standalone.ts` PASS), `npm run check:i18n`, verify `dist/_worker.js` budget (< 8.20 MiB), and visually inspect via Chrome DevTools MCP at Desktop `1366x768` & Mobile `390x844` on `/` (VI) and `/en/` (EN) with zero clipping, font issues, or duplicate SVGs before submitting the 6-item report.
```
