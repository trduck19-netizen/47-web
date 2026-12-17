# CODEBASE AUDIT REVIEW: STAGE 7 INDEPENDENT PLAN (`v1.0` -- `HEAD 313312db`)

> *Historical Round-1 audit translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `14/12/2026` | **Baseline Commit:** `313312db` (`main`)
- **Initial Verdict (`v1.0`):** **NOT READY FOR EXECUTION** due to 3 blocking issue classes:

## 1. Phantom Dependencies on Unbuilt Stages 2-5 (`MASTER_PLAN_47WEB.md`)
`v1.0` claimed all 5 batches could run independently immediately, yet referenced unbuilt components: `r2_digital_delivery_service.ts` / `DIGITAL_ASSETS_BUCKET` (Batch 5.1), `seller_remote_mcp_service.ts` / `seller-mcp-starter.mjs v2.0.1` (Batch 4.5), `/api/mcp/buyer` & `/api/mcp/seller` (Stages 2-4), `sellers.mcp_eligible` / `seller_kyc_tier` / `contract_snapshot_json` / `evidence_json`, `zero_result_search_stats` (Batch 5.3), `agent_action_approvals` (Batch 5.4), `npm run test:quiet` (Stage 0), and uninitialized Capacitor Android project (`capacitor.config.*` absent).

## 2. Collisions with 4 Live Subsystems
1. **Batch 7.4 vs `digital_bundle_service.ts` (`Migration 0079`, `1,085` lines):** `v1.0` created a parallel `is_bundle` / `product_bundle_items` system instead of upgrading `digital_bundle_campaigns` to support `R2_FILE`/`REMOTE_MCP`.
2. **Batch 7.5 vs `sponsored_slots_service.ts` (`Migrations 0077/0078`, `3,902` lines):** Granting 2 fixed "Sponsored" slots to `PRO` shops collided with `CATEGORY_SEARCH_TOP` and undermined `sponsored_auction_bids`. **Fix:** Issue `sponsored_ad_vouchers` instead.
3. **Batch 7.5 vs `billing_service.ts` & `seller_lifecycle_service.ts`:** `billing_service.ts` handles Buyer-to-Seller subscriptions, not platform B2B SaaS; SaaS needs a dedicated service and B2B SePay webhook (`SAAS_OPERATOR_SEPAY_*`).
4. **Batch 7.2 vs `scam_risk_service.ts` (`ScamIdType` `L14`, `normalizeScamIdentifier` `L622-656`):** `sepay/index.ts` already ran `syncSellerPaymentIdentifiersAndAssess`; passing raw `0x...` wallets or MoMo/Alipay merchant IDs to `BANK_ACCOUNT` threw `400 INVALID_FORMAT`/`MISSING_BANK`. **Fix:** Lock `fraud_banned`/`BLOCKED` on `PUT /api/seller/(momo|crypto|alipay)` and extend `ScamIdType` with `'CRYPTO_WALLET'`.

## 3. 6 Detailed Technical Bugs Found in `v1.0`
1. **Batch 7.1:** `R2Bucket` lacks native S3 Presigned URLs (`0` SDK) -> use Worker-proxied HMAC endpoint `/api/trials/preview/:grantId`; add `trial_calls_used` & update starter kit for `trial_max_calls`; call `verifyMemberAuth` explicitly for Web sessions.
2. **Batch 7.2:** Reduce SVG Trust Badge CDN cache from 75 min (`s-maxage=900, swr=3600`) to `s-maxage=60, must-revalidate` + `ETag`.
3. **Batch 7.3:** Fix path `functions/api/seller/deal-hunter/offers.ts`; build dedicated phone/bank/URL regex filter (not only `OFF_PLATFORM_LURE`); keep Bounty `'OPEN'` until actual order creation.
4. **Batch 7.4:** Separate Browser PWA Web Push (`VAPID` + `public/sw.js` `push` listener always calling `showNotification`) from native Capacitor FCM.
5. **Batch 7.5:** Use atomic CAS `UPDATE sellers SET r2_used_bytes = r2_used_bytes + ? WHERE id = ? AND r2_used_bytes + ? <= r2_quota_bytes` to eliminate TOCTOU quota races.
6. **Migrations & Locales:** Place migrations in `functions/migrations/0093+` and enforce both `npm run check:i18n` and `npm run check:locale-parity` across 6 locales.

## 4. Recommended Two-Phase Restructuring
- **Phase A (Executable Immediately):** Slimmed Batch `7.2` + pure-Web Batch `7.3`.
- **Phase B (After Stages `0 -> 5`):** Batches `7.1`, `7.4`, and `7.5`. *(Implemented in subsequent `v1.1 -> v1.3 Final` revisions.)*
