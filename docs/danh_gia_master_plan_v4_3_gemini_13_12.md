# CODEBASE AUDIT REVIEW: GEMINI `MASTER PLAN v4.3` (STAGES `0 -> 5`)

> *Historical multi-round review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `13/12/2026` | **Scope:** Diff of Gemini's `v4.3` (adding Stage 5 Batches `5.1 -> 5.5` & Templates `8A -> 8E`) against locked `v4.2` (`docs/MASTER_PLAN_47WEB.md`) and live D1/codebase.

## 1. Round-1 Audit: Regressions Found in Draft `v4.3` & 5 Stage-5 Codebase Fixes
- **Regressions Caught (Never Overwrite `v4.2` Blindly):** Draft `v4.3` accidentally reverted Batch 4.4 (`L703`/`L1325`/`L785`), reverted `seller-mcp-starter.mjs` from `v2.0.1` back to `v2.0`, dropped `public/_headers` `/templates/*` rule, and omitted `authType === 'STORE_API_KEY'` in Template 4.
- **5 Stage-5 Technical Fixes Required:**
  1. **Batch 5.2 & 5.5 (`seller_disputes` vs `order_disputes`):** Never create duplicate `order_disputes` -- extend existing `seller_disputes` (`d1_prod_schema.sql#L1478-1513`) with `seller_sla_deadline_at`, `sla_breached_at`, `evidence_json`, `resolution_action`; do NOT duplicate existing `warranty_hours`; add `sellers.seller_kyc_tier`; enforce Non-Custodial SLA penalties (Soft-Quarantine, zero platform debit).
  2. **Batch 5.4 & 1.3 (`user_ai_api_keys` Reuse & `wcg_sk_*` REST Leak):** Reuse existing `daily_spend_limit`, `daily_spent_today`, `wallet_permissions.per_order_spend_limit`, `wallet_permissions.auto_approve_pay` (`d1_prod_schema.sql#L2387-2410`, `user_ai_api_service.ts`); add only `require_confirm_new_seller` + `agent_action_approvals`; forbid `wcg_ai_usr_*` on `/api/user/ai-approvals/*`; block `wcg_sk_*` (`FULL`) on sensitive payout mutations inside `store_api_service.ts#L205-218`.
  3. **Batch 5.3 (`GET /api/search` vs `_worker.ts#L1667`):** Attach `hybrid_search_service.ts` to live `GET /api/search` (`customer_experience_routes.ts#L402`), avoiding `/api/products/search` collision with `pathname.startsWith('/api/products/')` (`L1667`), and call `deleteByIds([productId])` on delete/pause/`fraud_banned`.
  4. **Batch 5.1 & 5.5 (128 MB RAM & Subrequest Caps):** Stream R2 uploads via `request.body.tee()` (never `arrayBuffer()`); use `/api/downloads/:grantId` separate from APK `/download/*`; chunk D1 DR backups per table into `.ndjson.gz.enc` (`CompressionStream('gzip')`, 90-day `security_logs` window).
  5. **Rule 15 & UI Gates:** Keep `DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `env.AI`, and `PRODUCT_VECTOR_INDEX` strictly optional pending Billing approval; preserve `ALL_SELLER_TABS.length === 17`; use `DASHBOARD_STATS_FULL` + `Asia/Ho_Chi_Minh` + `React.lazy()` for KPI cards; add Chrome DevTools MCP & `check:i18n` to Templates `8A/8C/8D`.

## 2. Round-2 Audit & Final Sign-Off (`v4.3 Gold Master` -- 100% Approved)
Caught and closed 3 final runtime details before locking `v4.3 Gold Master`:
1. **`crypto.DigestStream` is `undefined` in Node `v24.15.0`:** Implemented `computeStreamSha256Hex(hashStream)` using `DigestStream` on Workers and dynamic `import('node:' + 'crypto')` fallback under `node --import tsx`.
2. **`wcg_sk_*` Write-Only Lock (`store_api_service.ts#L205-218`):** Locked `method !== 'GET' && method !== 'HEAD'` on payout/secret routes (plus `GET` on `api-keys|rotate-key`), preserving masked read-only `GET` (`test_admin_and_user_api_rbac.ts#L1618`).
3. **`warranty_hours = 0` Preservation:** Updated `functions/api/seller-orders/[id]/dispute.ts#L80-88` + `seller_gateway_shared.ts#L606` (`?? 24` instead of `|| 48`), plus `INSERT OR REPLACE INTO shop_leases` in `v2.0.1`.
