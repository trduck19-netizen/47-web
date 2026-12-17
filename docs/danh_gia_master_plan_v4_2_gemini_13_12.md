# REVIEW OF GEMINI `MASTER PLAN v4.2` (STAGES `0 -> 4.5` UNIFIED)

> *Historical review translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `13/12/2026` | **Score:** `~98%` -- Ready for `docs/MASTER_PLAN_47WEB.md` with 3 minor refinements.

## 1. Confirmed v4.2 Alignments
- Reused `encryptSupplierSecret`/`decryptSupplierSecret` (`supplier_connector_service.ts#L120-157`, `MCP_CREDENTIAL_MASTER_KEY || MARKETPLACE_CODE_KEY`, single `secret_encrypted`) and `validateOutboundHttpsUrlWithDns` (`L283`) hardened to port `443` + platform-domain blocklist.
- Extended `delivery_mode` with `'REMOTE_MCP'` (`products/index.ts#L238`, `[id].ts#L478`) + shop-unique `sku`, 2-phase D1 CAS settlement, preserved `ALL_SELLER_TABS.length === 17` (`test_seller_portal_standalone.ts#L156,L189`), added `"/templates/*"` to `public/_routes.json`, and aligned 4-part HMAC across contract & starter kit `v2.0`.

## 2. 3 Minor Refinements for 100% Polish
1. **Complete `env.SHOP_D1` Branch in `seller-mcp-starter.mjs` (`v2.0 -> v2.0.1`):**
   - Implement `shop_leases` writes for `DYNAMIC_LEASE` SKUs in `mall_provision_item`.
   - Roll back partially claimed `shop_codes` rows if stock runs out mid-loop when `quantity >= 2`.
   - Replace `new Function("specifier", ...)` with `import("node:" + name)` and add `Content-Disposition: attachment` for `/templates/*` in `public/_headers#L57-60`.
2. **Fix Section References in Templates 7A/7B:** Point to `Part III -- Stage 4 -- Batch 4.5`, remove duplicated sub-heading, and add `sql`/`javascript` fence tags.
3. **Carry Forward Batch 4.4 Reminder (`billing_service.ts`):** Ensure `L703`, `L1325`, and `L785` are updated alongside `L1346, L2123, L2126, L2184`.
