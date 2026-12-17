# DESIGN & IMPLEMENTATION PROPOSAL: SELF-SERVE SPONSORED SLOTS & DAILY AUCTION

> *Historical feature proposal translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Status:** All 8 design decisions locked via `/grill-me` on `05/12/2026`.  
> **Core Goal:** Enable high-margin (~100%) self-serve ad revenue combining **Fixed Daily Packages** and **Daily Auctions** for both **Internal Shops** and **External Website Partners**, guarded by Scam Shield and Lean Architecture rules (Rules 6, 8, 9, 10, 12).

---

## 1. Summary of 8 Locked Design Decisions

| # | Decision Area | Locked Specification |
|---|---|---|
| **1** | **Ad Zones** | **3 zones:** (1) `FLASH_SALE_TOP` (max 4 slots), (2) `CATEGORY_SEARCH_TOP` (max 4 slots/industry), (3) `FEATURED_STORES_STRIP` (max 6 cards, registered in `HOMEPAGE_SECTIONS_REGISTRY`). No Hero Banner ads to protect LCP. |
| **2** | **Pricing & Ranking** | **Hybrid Fixed + Auction:** Fixed `1 / 3 / 7 / 30 day` packages (`0% / 5% / 12% / 25%` discounts) when slots are open **AND** Daily Core/day Auctions (highest bids win Top `N`). |
| **3** | **Funding Wallets** | Supports **Personal Core Wallet (`members.balance`)** OR **Available Seller Revenue (`sellers.available_balance_core`)** gated by Admin toggle (`allow_seller_revenue_wallet`) + **Auto-Renew** toggle. |
| **4** | **Advertisers** | Open to **Internal Shops (`INTERNAL_SHOP`)** at `/seller#/sponsored` AND **External Partners (`EXTERNAL_PARTNER`)** at `/quang-cao` (`/en/ads`) without needing a shop. |
| **5** | **Auction Clearing** | **Automated Daily Auction (`D+1` closes `23:55` VN time):** `Escrow Hold` on bid (bid step `5,000 Core`; bid increases hold only `new_bid - old_bid`) -> Top `N` win -> outbid advertisers receive **100% instant refund (`0` fee)** inside `db.batch()`. |
| **6** | **External Site Safety** | Configurable Admin mode: (1) ScamRisk + manual first-time Domain Allowlist, or (2) 100% AI + Scam Shield auto-approval. Always displays **`Sponsored • External Site ->`** badge and 1-tap off-platform 168h disclaimer modal (`https://` only, no blind shorteners, SSRF Guard). |
| **7** | **Eligibility & Anti-Monopoly** | Internal shops require `SAFE` risk & `reputation_score >= 60` (configurable, optional `TRIAL` toggle); max **`2` slots/advertiser/zone**; OOS (`stock = 0`) auto-pauses (`PAUSED_OOS`) until restocked; fraud violations forfeit immediately (`0` refund), operational cancellations refund **Pro-rata**. |
| **8** | **Growth & Attribution** | Admin **"0-Core Free Grant" (`ADMIN_FREE_GRANT`)** & **Ad Vouchers**; deduped **Impressions, Clicks (30-min anti-F5 window), Attributed Orders & ROAS**. |

---

## 2. End-to-End Business Flow

```mermaid
flowchart TD
    subgraph Actor["Advertisers (2 Groups)"]
        S["Internal Shop (/seller#/sponsored)"]
        E["External Partner (/quang-cao)"]
    end

    S -->|"Select product / shop"| Gate["Eligibility & Anti-Scam Gate"]
    E -->|"External URL + WebP + VI/EN copy"| Gate

    Gate -->|"ScamRisk + Rule Engine + Gemini AI"| Mod{"Moderation Mode (Admin Config)"}
    Mod -->|"AI_AUTO (Clean >= 90)"| Pay["Atomic Core Debit / Hold"]
    Mod -->|"HYBRID (New external domain)"| Queue["Admin Review Queue (AI hint)"]
    Mod -->|"MANUAL_ONLY"| Queue
    Queue -->|"Admin Approve"| Pay

    Pay --> Mode{"Purchase Type"}
    Mode -->|"Buy Now (Open slot today)"| Live["Go Live Immediately (ACTIVE)"]
    Mode -->|"Daily Auction Bid (Escrow Hold)"| Cron["Automated Daily Close"]

    Cron -->|"Top N Highest Bids"| Live
    Cron -->|"Outbid"| Refund100["100% Instant Core Refund (0 fee)"]

    Live --> Guard["Realtime Monitor"]
    Guard -->|"Out of stock (stock = 0)"| TempHide["Auto-hide until restocked"]
    Guard -->|"BLOCKED / Fraud Flag"| Forfeit["Immediate 0s Kill & Forfeit"]
    Guard -->|"Expired + Auto-Renew"| Pay
```

---

## 3. D1 Schema Design (`functions/migrations/0073_sponsored_slots_and_auctions_v1.sql`)

1. **`sponsored_zones_config`**: Per-zone settings (`zone_id`, `enabled`, `sale_mode` [`FIXED_ONLY|AUCTION_ONLY|HYBRID_BOTH`], `max_slots`, `max_slots_per_advertiser`, `base_daily_core`, `auction_floor_core`, `min_bid_step_core`, `package_discounts_json`, `updated_at`).
2. **`sponsored_campaigns`**: Unified campaign records (`id`, `advertiser_type` [`INTERNAL_SHOP|EXTERNAL_PARTNER`], `owner_member_id`, `seller_id`, `zone_id`, `target_industry_id`, `product_id`, `ext_title_vi/en`, `ext_desc_vi/en`, `ext_image_url`, `ext_target_url`, `ext_domain`, `purchase_mode` [`FIXED|AUCTION|ADMIN_GRANT`], `wallet_source`, `daily_rate_core`, `total_paid_core`, `moderation_status`, `ai_safety_score`, `ai_review_note`, `status` [`SCHEDULED|ACTIVE|PAUSED_OOS|COMPLETED|CANCELLED_REFUNDED|FORFEITED_VIOLATION`], `auto_renew`, `starts_at`, `ends_at`, `impressions_count`, `clicks_count`, `attributed_orders_count`, `attributed_revenue_core`).
3. **`sponsored_auction_bids`**: Daily bid ledger (`id`, `auction_date`, `zone_id`, `target_industry_id`, `campaign_id`, `owner_member_id`, `seller_id`, `wallet_source`, `bid_amount_core`, `hold_status` [`HELD|SETTLED_WIN|REFUNDED_OUTBID|CANCELLED`], `rank_final`, `created_at`, `settled_at`).
4. **`sponsored_external_domain_allowlist`**: Verified external domains (`domain` PK, `status` [`ALLOWED|BLOCKED`], `approved_by`, `note`, timestamps).
5. **`sponsored_click_dedup_logs`** (30-min anti-F5 dedup, 7-day retention) & **`sponsored_ad_vouchers`**.

---

## 4. UI Modules, Security & 3-Wave Rollout

- **Admin (`SponsoredSlotsModule.tsx`, `React.lazy`, Rule 9 `1366x768` zero overflow):** 4 sub-tabs (Overview & Config, Moderation & Live, Daily Auctions, Free Grants & Vouchers); register scope `SPONSORED_SLOTS_MANAGE` in `ALL_API_SCOPES` & `hasScope()` (Rule 8).
- **Seller Portal (`/seller#/sponsored` & `/en/seller#/sponsored`):** 3-step booking flow + ROAS tracker.
- **External Partner Portal (`/quang-cao` & `/en/ads`, `React.lazy`):** Live Card Preview, client WebP compression (`<= 150 KB`), VietQR SePay top-up.
- **Security & Lean Budgets:** Selective SQL projection merged into storefront payload (zero extra LCP waterfall); hook directly into `suspend.ts` & `scam_risk_service.ts` to auto-forfeit flagged campaigns; keep `AdminApp.js < 600 KB` & `dist/_worker.js <= 10 MB`.
- **3-Wave Delivery:** Wave 1 (Migration `0073`, atomic 2-wallet engine, auction cron, Admin UI) -> Wave 2 (Seller Portal + 3 Storefront zones + ROAS) -> Wave 3 (External Partner Portal `/quang-cao` + 168h disclaimer modal).
