# SITEWIDE SECURITY REMEDIATION (16 PART I CLUSTERS) & PRE-ACTIVATION HARDENING (18 PART II ITEMS) -- UNIVERSAL MALL (`47-web`)

> *Historical security & pre-activation plan translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Plan Date:** `16/12/2026`
- **Primary Source:** [`docs/bao_cao_kiem_toan_bao_mat_toan_san_16_12.md`](bao_cao_kiem_toan_bao_mat_toan_san_16_12.md) & [`schema/d1_prod_schema.sql`](../schema/d1_prod_schema.sql)
- **Verified Baseline (Read-Only):** `HEAD 39891b5f` (live `X-Build-Id: 7ee4fc42`), D1 `47webdanganh` **`110/110`** migrations, **`111/111`** test suites, `tscPass2 = 1,222 <= 1,224`, `dist/_worker.js = 7.20 MiB <= 8.20 MiB`, `AdminApp = 237.05 KiB < 600 KiB`, `th-CaTs5ft3.js = 648.49 KiB < 650 KiB`, `src/App.tsx = 1,495 <= 1,500` lines, `functions/_worker.ts = 3,550 <= 3,600` lines, `ALL_SELLER_TABS.length === 17`.
- **New D1 Migrations Across All 3 Waves:** **`0` Migrations** *(100% of required tables/columns already exist in `schema/d1_prod_schema.sql`).*

---

## Time Estimates & Optimization Guidance

| Wave | Estimated Duration | Recommended Model & Commands |
| :--- | :--- | :--- |
| **Wave P0 (Critical -- Sessions, Escrow/Affiliate/VietQR/Universal QR/X402, RBAC & MCP)** | **45-75 min** *(incl. 10-gate, live deploy & QA)* | `High / Pro` + `/goal` (financial `db.batch()`, Escrow, Affiliate, RBAC, 7 updated test fixtures). |
| **Wave P1 (Live Key Readiness -- 15/18 Part II Gateways/Configs)** | **50-80 min** *(incl. 6 locale packs, 10-gate & QA)* | `High / Pro` + `/goal` (run `/compact` between P0 and P1). |
| **Wave P2 (Shipping GHN/VTP, SSRF, Web Push VAPID, PA1/X402 Renew & `MEDIUM`)** | **35-55 min** *(incl. 10-gate & QA)* | `Medium / High` + `/goal`. |

---

## Pre-Locked Decisions (`Auto-Grill`, D1 -> D17)

| # | Track | Locked Technical Resolution |
| :--- | :--- | :--- |
| **D1** | `/sync-bridge.html` & `html_security_headers.ts` (`CRITICAL-01`) | Remove `WCG_CROSS_SYNC_GET`; allow `WCG_CROSS_SYNC_SET` only for UI allowlist (`pine_admin_*`, `pine_deleted_*`, `pine_crawler_*`) excluding `/token\|auth\|session\|secret\|key/i`; enforce `window.parent !== window && event.source === window.parent`; drop `.includes('localhost')` & production `localhost` CSP; enforce `COOP: same-origin`. |
| **D2** | `/api/notifications/unsubscribe` (`CRITICAL-02`) | HTML-escape `targetEmail`/`brandName`, require `unsubscribe_token` on `GET` & `POST`, and exempt route in `applyHtmlSecurityHeaders` (`html_security_headers.ts`) to preserve `CSP: default-src 'none'; style-src 'unsafe-inline'`. |
| **D3** | Google OAuth Pre-ATO (`HIGH-01`) & Initial Password (`#6`) | When `matchedByEmail && Number(member.email_verified) !== 1`: disable `password_hash` (`oauth_google_disabled_<hex>`), `salt = NULL`, `session_revoked_at = Date.now()`, revoke `user_ai_api_keys` & delete `member_passkeys`; fix `auth/me.ts:486` with `hasLocalPassword()`; return runtime `googleClientId` in `turnstile-config.ts`. |
| **D4** | `DIRECT_UNIVERSAL_QR` Channel SSOT (`CRITICAL-03`) | Create `isDirectSellerPaymentChannel(ch)` & `DIRECT_SELLER_PAYMENT_CHANNELS_SQL` in `seller_gateway_shared.ts` (all 5 direct channels) and sync all **8 files** (including `functions/api/admin/orders/index.ts:396-407` & `order_status_service.ts`). |
| **D5** | Mixed Cart & Platform Voucher (`CRITICAL-04`) | `finalizeHoldAndSettle` writes `HOLD` strictly for `CORE` sub-orders; block direct gateways when parent order carries `platform_voucher_code` / `platform_discount_core > 0`; bound `effectivePlatDiscount` to the settled `CORE` child sum. |
| **D6** | Affiliate Stock Drain Guard (`CRITICAL-05`) | Ban `is_affiliate = 1` / `origin_product_id IS NOT NULL` in `digital_bundle_service.ts` & `multi.ts`; run `reserveBatch` BEFORE `UNIVERSAL_QR` in `gateway-init.ts`; fail-closed on `isAff && !affDirect.isDirectAffiliate && reservedWholesale <= 0` while preserving `0092` Direct Affiliate mode. |
| **D7** | VietQR BIN SSOT (`CRITICAL-06`) | Consolidate 45+ NAPAS banks in `marketplace_service.ts` (`^9704\d{2}$`, exact match then longest-key substring match, throw `INVALID_VIETQR_BANK` instead of defaulting to TPBank) and delete duplicate map in `functions/api/orders/create-qr.ts:67-96`. |
| **D8** | OpenPix, `UNDERPAID`, `LATE_PAID_REVIEW` & Retry (`CRITICAL-07`, `HIGH-04`) | Accept only `COMPLETED` OpenPix events; CAS `settleUniversalQrIntentAtomic` allows `PENDING|UNDERPAID|MANUAL_REVIEW`; clamp `intent.expires_at <= min(child.expires_at)`; mark `PAID` only when `settledCount > 0`; allow retry when `process_result = 'PENDING_SETTLE'`. |
| **D9** | `X402_DIRECT` Replay & Hourly Renewals (`HIGH-02`, `#17`) | Verify `eth_getBlockByNumber` (`blockTimestamp >= orderCreatedSec - 30`), add unique per-session micro-suffix in `seller_crypto_payment_sessions`, wire `verifyX402DirectSettlement` into `settleSubscriptionCycleFromX402Direct` + `POST /api/billing/subscriptions/:id/x402-renew`. |
| **D10** | Platform Wallet SePay (`HIGH-03`) | Delete unprefixed full-table `members` scan (`L980-1057`); validate `payload.accountNumber` when configured; route legacy branch `4c` to `MANUAL_REVIEW`. |
| **D11** | Subaccount RBAC & `VIEW_ORDERS` (`CRITICAL-08`, `#2`) | Map `VIEW_ORDERS -> READ_ONLY` + check `!SUSPENDED && !fraud_banned` on Seller MCP; require `OWNER` on `mcp-endpoint`, bank/wallet, `GET /api/seller/{sepay,momo,crypto,alipay}` + `/transactions`, `seller_saas_service`; `MANAGE_STOCK` on R2/Trial/Dispute; redact `delivered_code` without `CODES`/`MANAGE_STOCK` or on `REFUNDED` + set `digital_file_grants = 'REVOKED'`; support `X-Seller-Id` + prioritize `seller_subaccounts` over `DORMANT` auto-provisioned shop with switcher in `SellerPortalTopbar` (`17` tabs preserved). |
| **D12** | Buyer MCP `create_bundle_direct_order` & HITL (`CRITICAL-09`) | Enforce `scopedSeller`, `min_seller_trust_score`, `evaluateAndSyncSellerMcpTrust`, `evaluateBuyerOrderHitlGate`, daily cap, & atomic `seller_codes` reservation; mark `agent_action_approvals = 'EXECUTED'` inside `db.batch()`; treat `daily_spend_limit <= 0` as HITL-required. |
| **D13** | Atomic Device Limit (`0107`), `dev_` Collision, `wcg_app_tok_*`, Telegram Admin & Tier-0 (`HIGH-05`) | Atomic `INSERT ... SELECT ... WHERE COUNT(is_blocked=0) < ?`; store header devices with internal `hdr:` prefix (stripped on JSON output); apply full `isSensitiveSellerPath` + `MEMBER_BANNED` check across `wcg_sk_*`/`wcg_app_tok_*`/`wcg_ai_usr_*`; revoke `user_ai_api_keys` on password change in `auth/me.ts`; mask `webhook_secret`/`notify_key` & domain-lock `set_webhook` in `telegram/admin.ts`; expand `TIER0_RESTRICTED_SCOPE_LIST` (`26 -> 28`). |
| **D14** | R2 Digital Delivery (`#3`, Rule 15 Billing Gate) | Fix 100% of `R2_FILE` code (`multi.ts`, `stores/[slug]/products.ts`, `pay-core.ts`, quota pre-check before `bucket.put`) while keeping `DIGITAL_ASSETS_BUCKET` optional (NO `[[r2_buckets]]` in `wrangler.toml` until user enables R2 Billing). |
| **D15** | Universal QR 8 EMVCo, EasySlip/SlipOK & 10 Presets (`#11-#13`) | Per-preset `allowed_currencies` (`LOCAL_KHQR: ['KHR','USD']`, `LOCAL_SWISSQR: ['CHF','EUR']`, `CASSO: ['VND']`); fix Pix/KHQR/SGQR/UPI/SwissQR formats; separate Proxy vs Bank Account + Thai bank map (`004<->KBANK`, `014<->SCB`); show bank details in `UniversalQrPaymentBox.tsx`; support live signatures (OpenPix, HitPay V2, Casso V2, CekMutasi, Moota, VMQ GET/form, ECPay, Tpay, Tochka) + sync `d1_billing_guard_service.ts:974-1004` while keeping Suite `#108` 100% green. |
| **D16** | AI Fallback Model, MCP CORS/202 & `/api/mcp/stores/{slug}` (`#15`) | Warn on OpenAI `sk-...` key in Admin AI; upgrade `DEFAULT_FALLBACK_GEMINI_MODEL` to `gemini-3.1-flash-lite`; MCP returns empty `202` for `notifications/initialized`, adds `MCP-Protocol-Version` CORS, preserves `R2_FILE`/`REMOTE_MCP` on `update_product`; fix `/api/mcp/shop/{slug}` -> `/api/mcp/stores/{slug}` across `agent_protocol_routes.ts` & 6 `storefront-*.json` packs. |
| **D17** | SSRF, OCR Cap, Shipping GHN/VTP, Web Push VAPID, PA1/X402 & `MEDIUM` (`HIGH-06`, `#7/#16/#17`) | Route crawler/icon fetches through `ssrf_service.ts` (`redirect: 'manual'`); cap OCR at `5`/order via `ip_rate_limits` + `validateImageMagicBytes` + `enforceUserApiPaymentGuard`; fix GHN dynamic ward/district lookup & VTP `/v2/order/createOrderNlp` + `Token` header (`d1_billing_guard_service.ts:1007`) + `?secret=` UI hint; wire `sendWebPushToMember()` into settlement/messages; attach decrypted auth header on PA1 test (`admin/suppliers/[id].ts:358`); close all `MEDIUM` items (URL protocol filter, resize `480|800|1200` + `nosniff`, `pending_manual_code=0`, withdraw split `IN ('PENDING','APPROVED')`, Passkey `authenticatorData`, auth on `GET /api/notifications/subscribe`, strip `ai_prompt_guidelines`, AI CSKH rate limit). |

---

## Definition of Done, Non-Goals & Ground-Truth Audit Summary

- **Definition of Done:** Close `16/16` Part I clusters (`9 CRITICAL`, `6 HIGH`, `1 MEDIUM` group) and `18/18` Part II items; add **Suites `#112` (P0), `#113` (P1), `#114` (P2)** on `createProdSchemaD1Harness()` reaching **`114/114` PASS**; maintain `10/10` clean-worktree release gates, `tscPass1 = 0`, `tscPass2 <= 1,222`, `check:rule10 = 0`, `check:i18n = 0/0`, `check:locale-parity = 0`, `th-*.js = 648.49 KiB < 650 KiB` (`+0 B` in `src/locales/*.json`), `dist/_worker.js <= 8.20 MiB` (~`7.25 MiB`), `ALL_SELLER_TABS.length === 17`, dual-site deploy, `8/8` Live Security Probes, `36/36` Policy Links, and Desktop `1366x768` + Mobile `390x844` visual QA.
- **Non-Goals:** No edits to `13 web code game`, `3 Codegame store`, or `apps/scamer/**`; no new npm packages; no `[[r2_buckets]]` without Rule 15 approval; no new keys in root `src/locales/*.json` (use `src/locales/packs/`); no destructive Git.
- **Live Reconnaissance (`Rule 19`):** Confirmed `GET /api/health` (`200 OK`, `build_id: "7ee4fc42"`), missing `COOP` & `localhost` CSP on `/sync-bridge.html`, missing runtime `siteKey` on `/api/auth/turnstile-config`, `13 CONFIRMED` + `3 PARTIAL` Part I clusters, and 6 additional code-audit findings (`customer_experience_routes.ts:77-81` + `html_security_headers.ts`, `admin/orders/index.ts:396-407`, duplicate `getBankBin` in `orders/create-qr.ts:67-96`, `seller/sepay/transactions.ts:30`, password change in `auth/me.ts:466-618`, and `d1_billing_guard_service.ts:974-1013` + `admin/seller-momo/index.ts:358`).
- **Affected Existing Tests (10 suites proactively aligned):** `test_post_2460494_auth_csp.ts`, `test_pr1_security_hardening.ts`, `test_ch3_x402_webmcp_passkeys.ts`, `test_ch4_4_hourly_agent_billing.ts`, `test_business_logic_wave1_p0.ts`, `test_admin_and_user_api_rbac.ts`, `test_p0_api_key_device_limit_and_mcp.ts`, `test_ch2_mcp_ucp_trust_gate.ts`, `test_ch4_3_auto_rfq.ts`, `test_universal_qr_payment_core_v1.ts`, `test_ai_production_wave2_rag_tools_routing.ts`.

---

## 3 Atomic Execution Waves & Rollback

1. **Wave P0 (~28 files, Suite `#112`, 10 scenarios):** Vertical Slice (`sync-bridge` + `unsubscribe` + `isDirectSellerPaymentChannel`) -> Groups A (Sessions/OAuth), B (Financial/Escrow/Affiliate/VietQR/Universal QR/X402/SePay), C (Subaccount RBAC, MCP HITL, Atomic Device Limit, Tier-0 `28` scopes) -> 10-gate + deploy.
2. **Wave P1 (~28 files + 18 locale packs, Suite `#113`, 10 scenarios):** Vertical Slice (Admin Turnstile + `DORMANT` Subaccount + 8 EMVCo) -> Auth/R2/SaaS/Email -> International Gateways & Universal QR (`#8-#13`) -> Telegram/Discord/AI/MCP (`#14-#15`) -> 10-gate + deploy.
3. **Wave P2 (~22 files, Suite `#114`, 9 scenarios):** Vertical Slice (SSRF + OCR 5-cap) -> Shipping GHN/VTP -> Web Push VAPID + PA1 + X402 Renew -> `MEDIUM` hardening cluster -> 10-gate + deploy.
4. **Rollback (`0` destructive migrations):** `git revert --no-commit <wave_sha> && git commit -m "revert: rollback security/pre-activation wave <P0|P1|P2>"` or 10-second Cloudflare Pages rollback to `7ee4fc42`.
