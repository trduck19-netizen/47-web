# DEPLOYMENT & LIVE ACCEPTANCE SUMMARY (AUTOMATED CLOUDFLARE CONFIGURATION)
## Migration 0044 • Turnstile Live Verified • 3-Party Dispute • Core Test Account

> *Historical release summary translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Project:** Universal Mall Multi-Industry E-Commerce Platform  
> **Timestamp:** 24/11/2026 -- 20:52 (GMT+7)  
> **Live URLs:** [universal-mall-shop.pages.dev](https://universal-mall-shop.pages.dev) • [admin-universal-mall.pages.dev](https://admin-universal-mall.pages.dev)  
> **Commit:** `68d0fe6` (`main` branch)  
> **Applied Policy:** Rule 15 -- 100% automated non-billable Cloudflare API configuration.

---

## 1. AUTOMATED CLOUDFLARE TURNSTILE PROVISIONING

```mermaid
flowchart LR
    A["POST /challenges/widgets"] -->|"Auto-create Widget"| B["Sitekey: 0x4AAAAAAGQxCSzXe_aZUPvc"]
    B -->|"PATCH /pages/projects"| C["Bind Secret & Sitekey to Pages"]
    C -->|"Vite Build & Deploy"| D["dist bundle embeds Sitekey"]
    D -->|"Live Verification"| E["Reject Fake Token (400) • Require Real Token (400)"]
```

### Completed Automated Steps:
1. **Create Turnstile Widget:**
   - Endpoint: `POST /accounts/9e6387498b4b3426ea4bd7656ff5142d/challenges/widgets`
   - Widget Name: `Universal Mall Turnstile Widget`, Mode: `managed`
   - Domains: `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, `localhost`
   - **Public Site Key:** `0x4AAAAAAGQxCSzXe_aZUPvc`
2. **Configure Cloudflare Pages Environment Variables:**
   - Endpoints: `PATCH /accounts/9e6387498b4b3426ea4bd7656ff5142d/pages/projects/universal-mall-shop` and `admin-universal-mall`
   - Bound `TURNSTILE_SECRET_KEY` (`secret_text`) and `VITE_TURNSTILE_SITE_KEY` (`plain_text`) for both `production` and `preview`.
3. **Build & Deploy:**
   - Embedded sitekey into `dist/assets/AuthModal-CinnHro6.js` and deployed both Pages projects via `wrangler pages deploy dist`.
4. **Live Endpoint Verification Evidence:**
   - `POST /api/auth/register` (spoofed token `cf_turnstile_verified`): **HTTP 400 Bad Request** (rejected after live Cloudflare `siteverify`).
   - `POST /api/auth/register` (missing token): **HTTP 400 Bad Request** (Turnstile token required).
   - `POST /api/auth/login` (spoofed token `cf_turnstile_verified`): **HTTP 400 Bad Request**.

---

## 2. 4-TRACK ACCEPTANCE MATRIX

| # | Track | Live Status | Verified Evidence |
|---|---|---|---|
| **1** | **Migration 0044** (+2 D1 columns + `seller_disputes` rebuild) | **COMPLETED** | `GET /api/admin/seller-disputes` -> **200 OK**, `seller_disputes` enforces `UNIQUE(order_id, seller_id)`, 4 indexes active |
| **2** | **Fail-Closed Turnstile & Live Widget** | **COMPLETED & LIVE** | Widget created via Cloudflare API, Secret bound, `git grep cf_turnstile_verified = 0`, spoofed tokens return HTTP 400 |
| **3** | **3-Party Dispute & Rollback** | **COMPLETED** | Removed swallowed supplier insert errors, added bidirectional order rollback, fallback `seller_orders` & `buyerMemberId` in dispute verdicts |
| **4** | **Core Test Account & Quality Gates** | **COMPLETED** | Account A (`muse-e2e-a-f9ok1r`) funded to **140 Core**; 0 TS errors; 0 hardcoded i18n; Lean Guard 4/4 PASS (Worker 6.34 MB) |

---

## 3. DEFERRED MINOR ITEMS & BACKLOG
1. **Deferred minor item (24/11 ~20:39):** Missing-sitekey ternary warnings in `AuthModal.tsx:548, 718` deferred to next i18n pass when adding `AuthModal.tsx` to `IN_SCOPE_UI_FILES`.
2. **Next backlog items:**
   - Upgrade `multi.ts` cart splitting and accounting for inter-shop Affiliate listings.
   - Verify automated post-2026-12-01 settlement release for test order 1 `sord_1795509779120_fg0d4` (110 Core).
