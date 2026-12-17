# CONSOLIDATED PLAN (v1.1 Gold Master): 10 DIGITAL PRODUCT CATEGORIES (SSOT) & PAYMENT COUNTRY AUTO-DETECTION / FLAG DISPLAY (`47-WEB`)

> *Historical implementation plan translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date & Revision:** `16/12/2026` (**v1.1 Gold Master** -- locks all 6 hard constraints: `th-*.js` bundle ceiling, `_worker.ts` line cap, `$0` HTML Cache Poisoning prevention, D4 anti-spoofing with Crypto + `EUROZONE_ISO_SET`, zero D1 N+1 queries, & `ISSUE-421/424` RBAC)
- **Baseline:** `HEAD a2301552` (post-P0 `0107` & Stage 8.1 Universal QR `0108`; `functions/_worker.ts = 3,548` lines; `th-*.js = 648.49 KiB / 650 KiB`; `dist/_worker.js = 7.08 MiB`)
- **Planned Artifacts:** **`Migration 0109`** & test script `test:digital-categories-payment-country`
- **Cloudflare Billing Impact:** **`$0`** *(100% D1 + Inline SVG Flags + `Intl.DisplayNames` + SSR `window.__WCG_GEO__`, `0` new npm packages, Rule 15 compliant)*

---

## Time Estimate & Optimization Tips

| Execution Mode | Estimated Duration | Recommended Model & Commands |
| :--- | :---: | :--- |
| **Parallel `/swarm`** (`3` non-overlapping workers + `1` cold-reviewer + `1` shipper) | **`25-38 min`** | `High / Pro` for D1/Sync-Lite/Checkout & cold-reviewer; `Medium / High` for SVG Flags & 6 locales. |
| **Sequential (`/goal`)** | **`45-65 min`** | `High / Pro` + `/goal` through full release gates, dual-site deploy & Visual QA. |

---

## 0. Pre-Locked Decisions (`Auto-Grill`)

| # | Decision | Locked Recommended Choice | Rationale |
|---|---|---|---|
| **D1** | Digital category count & slugs | **10 canonical SSOT digital categories** (`software-keys`, `ai-tools`, `agent-resources`, `code-templates`, `work-templates`, `design-media`, `ebooks-courses`, `vouchers-cards`, `tickets-vip`, `other-digital`) + **`All` (`all`)** tab | Preserves core categories, highlights `API, Proxy & Agent` differentiation, forms an exact **`5 x 2`** desktop grid at `1366x768`. |
| **D2** | Legacy D1 backwards compatibility | **Single SSOT (`src/config/digitalCategories.ts`) + `LEGACY_CATEGORY_ALIAS_MAP`** | Automatically maps `software_ai`, `accounts_keys`, `agent_consumables`, `evouchers`, `voucher_ticket`, `services`, `digital_service`, `gaming`, `entertainment`, `other` with zero product loss. |
| **D3** | Shop payment country mode | **3 modes: `AUTO` (default) · `MANUAL` (single primary country) · `GLOBAL`** | Infers accurately from active gateways (SePay/MoMo -> `VN`, Alipay/CNY QR -> `CN`, Crypto or `>= 2` countries -> `GLOBAL`) while allowing explicit seller override. |
| **D4** | Anti-fake-flag guard (hardened v1.1) | **Verified local gateway check (`payment_country_verified`) + `EUROZONE_ISO_SET`** | `MANUAL = '<ISO>'` is `verified = true` ONLY when `payeeSellerId` has >= 1 active, unlocked local/currency gateway matching that country (Crypto-only shops verify strictly as `'GLOBAL'`); maps Eurozone ISO codes (`DE, FR, IT, ES, NL...`) to `'EU'` (`EUR`). |
| **D5** | 22-country flags & names (`th-*.js` safe) | **Inline SVG (`CountryFlagSvg.tsx < 4 KiB`) + `Intl.DisplayNames` (`0 B` JSON) + Domain Packs** | Avoids broken Windows flag emojis (`CN`); keeps `th-*.js` under `650 KiB` by routing Seller/Admin/Storefront keys to `src/locales/packs/*.json` (`src/locales/*.json` delta `< 800 B`). |
| **D6** | Free-tier Cache Poisoning protection | **`Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` on `__WCG_GEO__`-injected HTML** | Cloudflare Free ignores `Vary: CF-IPCountry`; validate `/^[A-Z]{2}$/` (excluding `'XX'`/`'T1'`), never leak `CF-IPCountry` into `/api/sync-lite` JSON. |
| **D7** | Default buyer UX | **Soft-boost by IP country (`CF-IPCountry`) + hard filter on explicit selection** | Prevents empty storefronts in low-density regions while auto-preselecting matching gateways in Checkout when chosen. |
| **D8** | Seller Portal placement | **Embed inside existing Gateways (`gateways`) & Store Studio tabs** | Strictly preserves **`ALL_SELLER_TABS.length === 17`**. |

---

## 1. Definition of Done

1. **10 Digital Categories SSOT (`src/config/digitalCategories.ts`):** Pure TS (`0` React/DOM) shared across Storefront (`UniversalMallView.tsx`, `industryPresets.ts`), Admin (`homepageSections.ts`, `HomepageSectionsModule.tsx`), Seller Editor (`sellerIndustries.ts`, `SellerProductEditorModal.tsx`), and Functions; legacy slugs mapped via `resolveCanonicalDigitalCategory()`.
2. **Payment Country & Storefront Flags:**
   - **Migration `0109`** adds `payment_country_mode TEXT NOT NULL DEFAULT 'AUTO'`, `payment_country_primary TEXT DEFAULT NULL`, `payment_country_admin_lock INTEGER NOT NULL DEFAULT 0` to `sellers` (full 3-Way D1 Sync).
   - `loadAllStoreProductsD1`, `/api/sync-lite`, and `/api/stores/:slug` expose `payment_display_country`, `payment_countries`, `payment_country_mode`, `payment_country_verified` computed from **`payeeSellerId`** (accurate for both direct and `SUPPLIER_DIRECT` / `RESELLER_DIRECT` affiliate products).
   - `ProductCard.tsx`, `ProductDetailModal.tsx`, `PublicStoreView.tsx` display crisp inline SVG flags (or Global icon) + gateway tooltip; omitted for `EXTERNAL_LINK`.
   - `UniversalMallView.tsx` offers a Payment Country bar (`Auto by IP` / `All` / `Global` / active countries) persisted to `localStorage` (`wcg_buyer_payment_country_v1`) and synced to `ProductCheckoutModal.tsx` & `CartDrawerModal.tsx`.
   - Sellers update via `PUT /api/seller/payment-country` (`OWNER` + `MEMBER_SESSION`, blocking `wcg_sk_*`/`wcg_ai_usr_*`); Admins lock spoofed flags via `POST /api/admin/sellers/:id/payment-country-lock`.
3. **Quality & Verification:** 6 locales (`check:i18n = 0`, `check:locale-parity = 0`), `check:hooks = 0`, `check:rule10 = 0`, `tsc:ratchet <= 1,224`, `ALL_SELLER_TABS.length === 17`, **Suite `#109`** (`scripts/tests/test_digital_categories_and_payment_country.ts`), `dist/_worker.js` delta `<= 15 KiB`, full `run-release-verification.mjs --clean-worktree`, dual-site deploy, and Desktop `1366x768` + Mobile `390x844` visual verification (`overflowPx <= 0`).

---

## 2. Non-Goals
- No new npm packages (`country-flag-icons`, `flag-icons`, etc.) and no external flag CDNs (`flagcdn.com`, `cdn.jsdelivr.net`).
- Never embed `CF-IPCountry` in `/api/sync-lite` JSON.
- Do not change Seller Portal tab count (`17`), break `Migration 0108`, enable paid Cloudflare bindings (Rule 15), or delete legacy category rows.

---

## 3. Ground-Truth Audit & 3 Critique Rounds (Resolved)

- **Round 1 (Architecture, D1 & Security):** Prevented `/api/sync-lite` 300s cache poisoning by isolating buyer geo to private SSR `window.__WCG_GEO__`; resolved `SUPPLIER_DIRECT` affiliate flags via `payeeSellerId`; guarded `0109` with safe column defaults, strict 22-ISO whitelist, `401/403` Auth before `admin_lock`, and `O(N_sellers)` in-memory gateway map preventing N+1 queries.
- **Round 2 (UI `1366x768` & `390x844`, Windows & Edge Cases):** Replaced Windows-broken flag emojis with `< 4 KiB` inline SVG; `grid-cols-2 sm:grid-cols-5` (`5 x 2` desktop); compact `14x10px` flag chip with `shrink-0` + `truncate`; graceful `All` + `GLOBAL` fallback for countries with zero local shops; `null` flag for `EXTERNAL_LINK` or unconfigured shops.
- **Round 3 (Vertical Slice & Rollback):** Vertical Slice 1 validates `digitalCategories.ts` + `payment_country_service.ts` + `0109` on `node:sqlite` across 4 core scenarios (`Alipay -> CN`, `SePay + Crypto -> GLOBAL`, `MANUAL: 'CN'` verified, legacy aliases). Additive-only `0109` guarantees clean rollback via `git revert <commit_sha> && git push origin main`.

---

## 4. Architecture, Inference Matrix & 6 Hard Locks

```mermaid
flowchart LR
  subgraph SSOT["1. Categories & Payment Country SSOT"]
    DC["src/config/digitalCategories.ts\n(10 categories + LEGACY_CATEGORY_ALIAS_MAP)"]
    PC["functions/services/payment_country_service.ts\n(22 countries + GLOBAL + resolveSellerPaymentCountry)"]
    SVG["src/components/common/CountryFlagSvg.tsx\n(22 SVG flags + Globe < 4 KiB)"]
  end

  subgraph Backend["2. D1 Migration 0109 & Edge API"]
    M109["0109_digital_categories_and_payment_country_v1.sql\n(sellers.payment_country_mode / primary / admin_lock)"]
    D1["d1_service.ts (loadAllStoreProductsD1)\nComputed per payeeSellerId -> sync-lite & stores/:slug"]
    SSR["_worker.ts / seo_entity_resolvers.ts\nInject window.__WCG_GEO__ (private, no-cache)"]
    API["PUT /api/seller/payment-country\nPOST /api/admin/sellers/:id/payment-country-lock"]
  end

  subgraph Frontend["3. Storefront, Seller & Admin (6 Locales)"]
    Mall["UniversalMallView.tsx\n5x2 Category Grid + Payment Country Bar"]
    Card["ProductCard.tsx & PublicStoreView.tsx\nSVG Flag Chip + Gateway Tooltip"]
    Chk["ProductCheckoutModal.tsx & CartDrawerModal.tsx\nAuto pre-select matching gateway"]
    Seller["SellerGateways / SellerProductEditorModal\n10 Categories + AUTO / Primary / GLOBAL"]
    Admin["HomepageSectionsModule & SellerModerationModule\nToggle 10 Categories + Admin Flag Lock"]
  end

  M109 --> D1
  PC --> D1 & API
  DC --> Mall & Seller & Admin
  SVG --> Mall & Card & Chk & Seller
  D1 --> Mall & Card
  SSR --> Mall & Chk
```

### Automatic Inference Matrix (`resolveSellerPaymentCountry`)

| Active Unlocked Gateways on `payeeSellerId` | `AUTO` Result | Notes |
|---|---|---|
| Only **Alipay** (`seller_alipay_config`) or `CNY` QR (`seller_qr_gateways`) | **`CN`** | Displays China SVG flag |
| Only **VietQR SePay** and/or **MoMo** or `VND` QR | **`VN`** | Displays Vietnam SVG flag |
| Only `THB` QR (PromptPay/SlipOK) | **`TH`** | Aligned with 21 currencies in `fx_rate_service.ts` |
| Single other country QR (`SGD->SG`, `MYR->MY`, `IDR->ID`, `PHP->PH`, `KHR->KH`, `RUB->RU`, `BRL->BR`, `INR->IN`, `JPY->JP`, `KRW->KR`, `TWD->TW`, `HKD->HK`, `EUR->EU`, `GBP->GB`, `CHF->CH`, `PLN->PL`, `TRY->TR`, `USD->US`, `LAK->LA`) | **Matching ISO** | Ready for full Stage 8 Universal QR |
| **Crypto** (`seller_crypto_config` / `X402_DIRECT`) OR **>= 2 distinct countries** | **`GLOBAL`** | Globe badge + tooltip listing supported flags |
| `MANUAL` (`CN`/`VN`/`TH`/...) | **Chosen ISO** | `payment_country_verified = true` ONLY with >= 1 active matching local/currency gateway |
| `MANUAL` = `GLOBAL` | **`GLOBAL`** | Verified if >= 1 direct gateway is active |
| No active direct gateway (or `EXTERNAL_LINK`) | **`null`** | No on-platform payment flag shown |

### 6 Hard Constraints (`v1.1 Gold Master`)
1. **Keep `th-*.js < 650 KiB`:** Place Seller/Admin/extended Storefront keys in `src/locales/packs/*.json`; use `Intl.DisplayNames([lang], { type: 'region' })` for 22 country names.
2. **Keep `functions/_worker.ts <= 3,600` lines:** Mount routes in `functions/routes/seller_gateways_routes.ts` (`+0` route lines in `_worker.ts`); place `__WCG_GEO__` helper in `geo_language_service.ts`.
3. **Prevent `$0` HTML Cache Poisoning:** `Cache-Control: private, no-cache` + `CDN-Cache-Control: no-store` for `__WCG_GEO__` HTML.
4. **Enforce D4 + `EUROZONE_ISO_SET`:** Map `AT, BE, CY, DE, EE, ES, FI, FR, GR, HR, IE, IT, LT, LU, LV, MT, NL, PT, SI, SK, BG` -> `'EU'` (`EUR`).
5. **Cross-Stack SSOT, Zero N+1 & Immediate Invalidation:** Pure TS `digitalCategories.ts`; single `O(N_sellers)` gateway lookup map; call `bumpCatalogEpoch` + `invalidateCatalogEdgeCache(..., { forceImmediate: true })` on every flag/gateway/lock mutation.
6. **Pre-Flight `0109` & RBAC `ISSUE-421/424`:** Enforce `OWNER` + `MEMBER_SESSION` on `PUT /api/seller/payment-country`, Auth `401/403` before `admin_lock`, and Rule 8 Admin scope registration.

---

## 5. Verification Plan
- `npm run test:digital-categories-payment-country` (**Suite `#109`**), `check:hooks`, `check:i18n`, `check:locale-parity`, `check:rule10`, `update-tsc-baseline.mjs --verify-only`, `run-release-verification.mjs --clean-worktree`, `check:lean`.
- Live D1 `0109` apply, dual-site deploy, and Desktop `1366x768` / Mobile `390x844` visual verification across `/` and `/en/`.
