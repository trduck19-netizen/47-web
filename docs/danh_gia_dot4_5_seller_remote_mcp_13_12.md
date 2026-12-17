# ARCHITECTURE REVIEW: `BATCH 4.5: SELLER REMOTE MCP & STARTER KIT` FOR `47-web`

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*
>
> **Date:** `13/12/2026` | **Target:** Detailed Plan for Batch 4.5 (*Seller Remote MCP Security Bridge & `seller-mcp-starter.mjs`*) following `MASTER_PLAN_47WEB` v4.1.
> **Summary:** Strong 4-layer zero-dependency JSON-RPC 2.0 architecture, with **6 critical technical fixes** required prior to execution (especially preventing stateless-RAM double-selling on Cloudflare Workers and reusing existing `supplier_connector_service.ts` crypto/SSRF helpers).

## 1. Confirmed Architectural Strengths
- Zero heavy MCP SDKs (`0` external npm dependencies), keeping `dist/_worker.js < 8.20 MiB`.
- Hard-coded 5-tool allowlist + strict schema bounds (`stock 0..100000`, `64 KB` response cap, `WHERE seller_id = currentSellerId`) eliminating MCP Tool Poisoning / Indirect Prompt Injection.
- `ISSUE-410`-compliant split tables `seller_mcp_endpoints` & `seller_mcp_call_logs`, aligning cleanly with Batch 4.2 (Liveness) and Batch 4.4 (Hourly Lease `expires_at`).

## 2. 6 Required Fixes Before Implementation
1. **Stateless Workers RAM Double-Sell Bug in `seller-mcp-starter.mjs`:** In-memory `SHOP_INVENTORY` and `IDEMPOTENCY_CACHE` reset across Workers isolates, risking duplicate static-code dispensing. **Fix:** Require `SHOP_D1` persistent binding on Cloudflare Workers (Fail-Closed unless `ALLOW_IN_MEMORY_DEMO=true`), fix `DYNAMIC_LEASE` loop for `quantity >= 2` (`${orderId}:${i}`), replace `process.getBuiltinModule` with dynamic `import("node:" + name)` for Node 18+, enforce `challenge.length >= 16`, and return `NOT_APPLICABLE` when revoking `STATIC_CODES`.
2. **Reuse Existing Crypto & SSRF Helpers (`supplier_connector_service.ts`):** Reuse `encryptSupplierSecret`/`decryptSupplierSecret` (`L120-L157`, `MCP_CREDENTIAL_MASTER_KEY || MARKETPLACE_CODE_KEY`), `validateOutboundHttpsUrlWithDns` (`L283`), and `signHmacPayload` (`L342`); tighten port to **`443` only** (block `8443`), block platform domains (`*.pages.dev`, `codegame.shop`), and sign 4-part HMAC `${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}`.
3. **Explicit `delivery_mode = 'REMOTE_MCP'` & Two-Phase CAS Settlement:** Add `'REMOTE_MCP'` on `seller_product_digital_configs`, require non-empty per-seller unique `seller_products.sku`, and run 2-phase fulfillment in `settleDirectGatewayOrders` (Phase 1 D1 CAS `'PAID'` + `pending_manual_code = 1`; Phase 2 `mall_provision_item` outside `db.batch()`).
4. **Preserve 17 Seller Portal Tabs & CDN Static Hosting:** Embed Remote MCP config inside existing Integrations/Webhooks/API tab (`ALL_SELLER_TABS.length === 17` in `test_seller_portal_standalone.ts#L156,L189`); exclude `"/templates/*"` in `public/_routes.json` for `0`-Worker CDN downloads.
5. **Prevent Log Table Bloat & Retry Collisions:** Do NOT place `UNIQUE(idempotency_key)` on `seller_mcp_call_logs` (retries need multiple outcome rows), and prune logs older than 30 days.
6. **Execution Sequence:** Run after Batches 4.2 & 4.4 (`Template 0 -> Stage 0 -> 0.5 -> 1 -> 2 -> 3 -> 4.1-4.4 -> Batch 4.5 Templates 7A -> 7B`).
