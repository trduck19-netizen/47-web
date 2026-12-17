# NEXT-PHASE MASTER ROADMAP `47-WEB` (16/12/2026)

> *Historical roadmap snapshot translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Project:** `trduck19-netizen/47-web` (*Pine Universal Mall* -- `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev/admin`)  
> **Baseline (`HEAD 4051bb87`):** Completed High-Traffic Phase 1 (`$0`), Master Plan Stages `0 -> 6`, Stage `7` Phases A & B, 6-language full i18n (`i18n-baseline = 0`), and Discord Sales Bot Dual-Mode (`Migration 0106`, `Suite #106`).  
> **Consolidated Scope:**
> - **Batch P0 (Urgent -- `Migration 0107` & `Suite #107`):** Fix Seller API key `raw_key` copy bug (Create & Rotate) + 1-click MCP config copy box (`/api/mcp/seller`) + **Default `max_devices = 1` (configurable `1..50`)** across both `user_ai_api_keys` and `seller_api_keys`.
> - **Stage 8 (`Migration 0108` & `Suite #108`):** Multi-Country QR Payment Core (`4-Engine Universal A2A QR Core` -- `v1.2 Final Gold Master`, 5 beats).
> - **Stage 9 (`CI/CD & Auto-Rollback`):** Fix 5 CI traps, eliminate duplicate deploys, add `401` verification probe & automatic 2-site Pages rollback.
> - **Stage 10 (`Long-Term Expansion`):** Mega-file split & TS debt reduction (`10A`), Auto-Shop + Telegram API Sourcing Bot (`10B`), and Rule 15 Billing-gated Cloudflare upgrades (`10C`).

---

## 0. Pre-Locked Decisions (`Auto-Grill`)

| Decision | Locked Choice | Rationale |
| :--- | :--- | :--- |
| **Execution Order** | **P0 -> Stage 8 (`5` beats) -> Stage 9 (CI/CD) -> Stage 10** | P0 resolves an active Seller UI bug blocking `wcg_sk_*` MCP setup prior to Stage 8. |
| **Migration / Suite Numbering** | **`Migration 0107` / `Suite #107`** (P0 Device Limit); **`Migration 0108` / `Suite #108`** (Stage 8 Universal QR) | Follows `Migration 0106` / `Suite #106` (`7ac4206b`) sequentially without collisions. |
| **MCP / API Device Limit** | Default **`max_devices = 1`** for all new keys (`user_ai_api_keys` & `seller_api_keys`), adjustable `1..50` + device revocation | Prevents credential sharing; preserves existing D1 keys; blocks `wcg_sk_*` self-escalation (`403 INTERACTIVE_SESSION_REQUIRED`). |
| **Universal QR Core** | **4 Engines (`LOCAL_EMVCO`, `API_DYNAMIC_QR`, `BALANCE_WEBHOOK`, `SLIP_OCR`)** in Phase 1; defer OAuth2/RSA (`AIRWALLEX`, `ABA_PAYWAY`, `SETU_UPI`) to Stage 10A | `0` new npm packages, keeps `dist/_worker.js` delta `<= 45 KB` (baseline `6.99 MiB` / `7,329,697 bytes`, warning `8.20 MiB`). |
| **Ledger & Settlement** | Preserve 4 legacy gateway tables & `INTEGER CORE (1:1 VND)` ledger; settle exclusively via `settleDirectGatewayOrders(..., 'DIRECT_UNIVERSAL_QR')` | Preserves 0s code delivery, ECDSA Liveness, R2 Grants, 2-phase Remote MCP, 3-way Affiliate, 168h physical escrow, ROAS & Bounties. |
| **Anti-Replay Namespaces** | Canonical webhook `/api/webhooks/qr/:slug/seller/:sellerId`; `'THAI_SLIP_OCR'` (global), `'PAYOS'|...` (global), `'CUSTOM:<gateway_id>'` (per-gateway) | Prevents URL collisions (`MOOTA` + `VMQ` on same shop), prevents auto-increment `VMQ` ID collisions across shops, blocks Thai slip cross-submission between EasySlip & SlipOK. |
| **Cost Control (Rule 15)** | **P0 + Stage 8 + Stage 9 + Stage 10A/10B at `$0`**; all billable upgrades isolated to **Stage 10C** | Strict compliance with Rule 15 Billing approval. |

---

## 1. Baseline Infrastructure & Invariants (`HEAD 4051bb87`)

| Metric | Live Value (`HEAD 4051bb87`) | Hard Budget / Constraint |
| :--- | :--- | :--- |
| **`dist/_worker.js`** | `7,329,697 bytes` (`6.99 MiB` raw / `1.71 MiB` gzip) | Warning `8.20 MiB` raw, hard cap `10.00 MiB` raw; Workers Free `3.00 MiB` gzip |
| **Tests / TS / i18n** | `106/106` suites PASS · `tsc-baseline = 1,224` · `i18n-baseline = 0` (`6,944` keys x 6 locales) | Keep `i18n-baseline = 0`, `tsc <= 1,224`, `ALL_SELLER_TABS.length === 17` |
| **Legacy Gateways** | `seller_sepay_configs`, `seller_momo_config`, `seller_crypto_config`, `seller_alipay_config` | 100% preserved; reuse `encryptGatewaySecret` (`MARKETPLACE_CODE_KEY`, `seller_gateway_shared.ts#L216-268`) |
| **EMVCo & QR SSOT** | `marketplace_service.ts#L2280-2376` (`crc16Ccitt`, `tlv`, `BANK_BIN_MAP`, `generateVietQrPayload`) & `ProductCheckoutModal.tsx#L43` (`qrcode`) | Export helpers from `marketplace_service.ts`; share `qrcode` across `ProductCheckoutModal` & `CartDrawerModal` |

---

## 2. Roadmap Flow

```mermaid
flowchart TB
    P0["BATCH P0 (Migration 0107 / Suite #107): raw_key Fix + 1-Tap MCP Copy + Default max_devices = 1 (1..50)"]
    P0 --> Q1["Stage 8 Beat 1/5: Migration 0108 (3-Way D1) + fx_rate_service BigInt 60s + Admin FX"]
    Q1 --> Q2["Stage 8 Beat 2/5: Export EMVCo SSOT (8 standards) + 4-Engine Universal QR Service"]
    Q2 --> Q3["Stage 8 Beat 3/5: _worker Routing + settleDirectGatewayOrders + wcg_sk_* Guard + :slug Webhook"]
    Q3 --> Q4["Stage 8 Beat 4/5: Seller UI (17 tabs) + Checkout & CartDrawer + Bot + 6 Locales + CDP"]
    Q4 --> Q5["Stage 8 Beat 5/5: Test Suite #108 + Full Gold Master Verification"]
    Q5 --> C9["Stage 9 (2 beats): Fix 5 CI/CD Traps + Pages Auto-Rollback + Single Deploy Path"]
    C9 --> C10A["Stage 10A ($0): Split Mega-Files, Cut TS Debt, Universal QR Phase 2 (Airwallex/ABA/Setu/LaoQR)"]
    C9 --> C10B["Stage 10B ($0): Auto-Shop Guard + Telegram API Sourcing Bot -> /api/mcp/seller"]
    C9 --> C10C["Stage 10C (Rule 15 Billing Gate): Workers Paid $5 + R2 + Vectorize + AI + Queues"]
```

---

## 3. Technical Specifications

### 3.1. Batch P0 -- `raw_key` Fix, 1-Tap MCP Config & Default `max_devices = 1` (`Migration 0107` / `Suite #107`)
- **Root Cause:** `functions/api/seller/api-keys/index.ts` (`L149-157`) returns `{ key: { raw_key } }` and `[id].ts` (`L142-150`) returns `{ new_key: { raw_key, name } }`, while `SellerCenterView.tsx` (`L1209`, `L1252`) read `data.raw_key` and `data.key.name`.
- **Migration `0107` (`functions/migrations/0107_api_key_device_limit_v1.sql` -- 3-Way D1 Sync):**
  ```sql
  ALTER TABLE seller_api_keys ADD COLUMN max_devices INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE IF NOT EXISTS seller_api_key_devices (
    id TEXT PRIMARY KEY,
    key_id TEXT NOT NULL,
    seller_id TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    device_id TEXT NOT NULL DEFAULT '',
    first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
    is_blocked INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_sak_dev_key ON seller_api_key_devices(key_id);
  CREATE INDEX IF NOT EXISTS idx_sak_dev_key_ip_dev ON seller_api_key_devices(key_id, ip_address, device_id);
  ```
- **Enforcement & UI:** Default `max_devices` from `3 -> 1` (clamped `1..50`) on `user_ai_api_keys` (`user/ai-keys/index.ts#L234`, `[id].ts#L176`, `user_ai_api_service.ts#L455`, `UserAiKeysManager.tsx`, 6 locales, `termsOfServiceData.ts`); add device check in `verifyStoreApiAccess()` (`store_api_service.ts#L174-215`, prioritizing `X-Device-Id` with `dev_${sha256(ua).slice(0,16)}` fallback, returning `403 DEVICE_BLOCKED` / `403 DEVICE_LIMIT_EXCEEDED` + `security_logs`); expose `PATCH /api/seller/api-keys/:id` and `GET/PUT/DELETE /api/seller/api-keys/:id/devices` (blocking `wcg_sk_*` with `403 INTERACTIVE_SESSION_REQUIRED`); add top-level `raw_key` backwards compatibility + fix `SellerCenterView.tsx` + 1-tap `/api/mcp/seller` JSON snippet including `"X-Device-Id": "my-device-1"` (keeping `ALL_SELLER_TABS.length === 17`).

### 3.2. Stage 8 -- Canonical DDL `functions/migrations/0108_universal_qr_payment_core_v1.sql` (`SQLITE_DDL_V1_2: PASS`)

```sql
-- Migration 0108: Universal 4-Engine Non-Custodial QR Payment Core (v1.2 Final)
-- Verified PASS on node:sqlite & Cloudflare D1 (ISSUE-410 compliant, ISO-8601 UTC TEXT timestamps)

CREATE TABLE IF NOT EXISTS seller_qr_gateways (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  shop_id TEXT,
  provider_code TEXT NOT NULL,
  preset_code TEXT NOT NULL DEFAULT '',
  engine_type TEXT NOT NULL CHECK (engine_type IN ('LOCAL_EMVCO', 'API_DYNAMIC_QR', 'BALANCE_WEBHOOK', 'SLIP_OCR')),
  display_label TEXT NOT NULL,
  settlement_currency TEXT NOT NULL,
  match_mode TEXT NOT NULL DEFAULT 'MEMO_AND_AMOUNT' CHECK (match_mode IN ('MEMO_AND_AMOUNT', 'EXACT_AMOUNT_ONLY', 'API_ORDER_ID', 'SLIP_OCR_VERIFY', 'MANUAL_CONFIRM')),
  public_account_json TEXT NOT NULL DEFAULT '{}',
  credentials_encrypted TEXT,
  webhook_secret_hash TEXT,
  is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  admin_locked INTEGER NOT NULL DEFAULT 0 CHECK (admin_locked IN (0, 1)),
  admin_lock_reason TEXT,
  priority_order INTEGER NOT NULL DEFAULT 100,
  last_verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((provider_code = 'CUSTOM_WEBHOOK' AND length(preset_code) > 0) OR (provider_code <> 'CUSTOM_WEBHOOK' AND preset_code = '')),
  UNIQUE(seller_id, provider_code, preset_code)
);

CREATE INDEX IF NOT EXISTS idx_seller_qr_gateways_active
  ON seller_qr_gateways(seller_id, is_enabled, admin_locked, priority_order);

CREATE TABLE IF NOT EXISTS seller_qr_payment_intents (
  id TEXT PRIMARY KEY,
  parent_order_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  order_ids_json TEXT NOT NULL,
  gateway_id TEXT NOT NULL,
  provider_code TEXT NOT NULL,
  preset_code TEXT NOT NULL DEFAULT '',
  engine_type TEXT NOT NULL,
  match_mode TEXT NOT NULL,
  amount_core INTEGER NOT NULL CHECK (amount_core > 0),
  settlement_currency TEXT NOT NULL,
  currency_exponent INTEGER NOT NULL CHECK (currency_exponent IN (0, 2)),
  fx_vnd_per_unit_snapshot REAL NOT NULL CHECK (fx_vnd_per_unit_snapshot > 0),
  fx_spread_pct_snapshot REAL NOT NULL DEFAULT 0,
  base_minor_amount INTEGER NOT NULL CHECK (base_minor_amount > 0),
  unique_suffix_minor INTEGER NOT NULL DEFAULT 0 CHECK (unique_suffix_minor >= 0),
  payable_minor_amount INTEGER NOT NULL CHECK (payable_minor_amount > 0),
  paid_minor_amount INTEGER NOT NULL DEFAULT 0,
  payment_memo_code TEXT NOT NULL UNIQUE,
  external_intent_id TEXT,
  qr_payload TEXT,
  qr_image_url TEXT,
  checkout_url TEXT,
  buyer_proof_ref TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'UNDERPAID', 'EXPIRED', 'LATE_PAID_REVIEW', 'CANCELLED', 'MANUAL_REVIEW')),
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_qr_intents_parent_payee
  ON seller_qr_payment_intents(parent_order_id, seller_id, status);
CREATE INDEX IF NOT EXISTS idx_qr_intents_memo_lookup
  ON seller_qr_payment_intents(seller_id, payment_memo_code, status);
CREATE INDEX IF NOT EXISTS idx_qr_intents_external_id
  ON seller_qr_payment_intents(seller_id, provider_code, external_intent_id);
CREATE INDEX IF NOT EXISTS idx_qr_intents_expiry
  ON seller_qr_payment_intents(status, expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_intents_pending_exact_amt
  ON seller_qr_payment_intents(seller_id, settlement_currency, payable_minor_amount)
  WHERE status = 'PENDING' AND match_mode = 'EXACT_AMOUNT_ONLY';

CREATE TABLE IF NOT EXISTS seller_qr_webhook_events (
  id TEXT PRIMARY KEY,
  provider_code TEXT NOT NULL, -- 'THAI_SLIP_OCR' (EasySlip & SlipOK), 'PAYOS'|'OPENPIX'|'HITPAY'|'CASSO', or 'CUSTOM:<gateway_id>'
  external_tx_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  intent_id TEXT,
  received_minor_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  process_result TEXT NOT NULL,
  payload_digest_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(provider_code, external_tx_id)
);

CREATE INDEX IF NOT EXISTS idx_qr_webhook_events_seller
  ON seller_qr_webhook_events(seller_id, created_at);
```

### 3.3. `BigInt` FX Formula, Outbound Allowlist & 5 Stage-8 Beats
- **`BigInt` `CORE -> minor_units` (`fx_rate_service.ts`, 60s RAM cache):**
  - `numerator = BigInt(amountCore) * (10_000n + spreadBps) * expFactor * 1_000_000n`
  - `denominator = BigInt(Math.round(vndPerUnit * 1_000_000)) * 10_000n`
  - `minor = Number((numerator + denominator - 1n) / denominator)` (`expFactor = exponent === 2 ? 100n : 1n`).
  - 21 currencies: `exponent = 0` (`VND, IDR, KRW, JPY, KHR`); `exponent = 2` (`USD, CNY, THB, BRL, SGD, MYR, PHP, TWD, HKD, EUR, GBP, CHF, PLN, TRY, INR, RUB`) guarded by `FX_SANITY_BOUNDS`.
- **`ALLOWED_UNIVERSAL_QR_HOSTS` (Phase 1, via `isSafeExternalUrl()`, `redirect: 'manual'`, 10s timeout):** `api-merchant.payos.vn`, `api.openpix.com.br`, `api.hit-pay.com` (+ `api.sandbox.hit-pay.com`), `developer.easyslip.com`, `api.slipok.com`.
- **EMVCo 8 Standards (`emvco_qr_builder.ts`):** `LOCAL_VIETQR`, `LOCAL_PROMPTPAY` (Tag 29), `LOCAL_SGQR` (PayNow), `LOCAL_KHQR` (Tag 29/30, `58=KH`, `53=116|840`), `LOCAL_PIX` (`br.gov.bcb.pix`), `LOCAL_UPI` (`upi://pay`), `LOCAL_SEPA` (12-line `EPC069-12`), `LOCAL_SWISSQR` (31-line ending `'EPD'`), memo `P47` + 8 chars.
- **9 `CUSTOM_WEBHOOK_PRESETS` + pure-TS `md5Hex()`:** `MOOTA`, `CEKMUTASI`, `PAYACTION`, `POPBILL`, `VOMSIS`, `VMQ`, `ECPAY_VA`, `TPAY`, `SBP_TOCHKA` + `'CUSTOM'`; RAM bad-sig flood shield (`> 8/60s -> 429` for 5m, `0` D1 I/O); `wcg_sk_*` blocked on `qr-gateways` (`store_api_service.ts#L250, L628`); `DIRECT_UNIVERSAL_QR` wired into `settleDirectGatewayOrders()` and `directPendingSoExpr` (`d1_service.ts#L10185`).

### 3.4. Stage 9 (CI/CD Hardening) & Stage 10 (Long-Term)
- **Stage 9 (5 fixes from `docs/danh_gia_quy_trinh_ci_cd_14_12.md`):** Confirm GitHub Secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_D1_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`); pass `VITE_TURNSTILE_SITE_KEY` & `VITE_GOOGLE_CLIENT_ID` in `.github/workflows/ci-deploy-pages.yml`; fix `scripts/verify-pages-release.mjs#L36` (`7-8` char SHA match + CDN retry + `401 auth_me_unauth` probe); add missing CI gates (`tsc:ratchet`, `check:i18n`, `check:locale-parity`, `check:guardrails`, `check:report-integrity`); save `previous_deployment_id` for dual-site Pages auto-rollback before deprecating duplicate deploys.
- **Stage 10:** `10A` (`$0`: split `d1_service.ts`/`sync.ts`/`CrawlerModule.tsx`, lower `tsc-baseline`, audit `.catch(() => null)`, Universal QR Phase 2 `AIRWALLEX`/`ABA_PAYWAY`/`SETU_UPI`/`LAOQR`); `10B` (`$0`: Auto-Shop anti-spam + Telegram Sourcing Bot -> `/api/mcp/seller`); `10C` (**Rule 15 Billing Gate**: Workers Paid `$5/mo`, R2, Vectorize, Workers AI, Queues).
