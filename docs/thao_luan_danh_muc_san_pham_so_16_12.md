# REVIEW & PROPOSAL: SUB-CATEGORY TAXONOMY FOR DIGITAL GOODS MARKETPLACE (`47-web`)

> *Historical architectural discussion translated to English during PLAN-01 Wave 5C. Original Vietnamese prose archived at commit `de267803`.*

- **Date:** `16/12/2026`
- **Source Baseline:** `HEAD a2301552` (`src/data/industryPresets.ts`, `src/config/homepageSections.ts`, `src/config/sellerIndustries.ts`, `functions/api/seller/products/index.ts`, `functions/services/r2_digital_delivery_service.ts`, `functions/services/seller_discord_bot_service.ts`, `wrangler.toml`)

---

## 1. Overall Assessment of the Initial 8-Category Draft
The 8 proposed categories (`software-keys`, `code-templates`, `ai-tools`, `work-templates`, `design-media`, `ebooks-courses`, `vouchers-cards`, `tickets-vip`) achieve ~**85% fit** (concise, cleanly translatable across `en, vi, zh, th, lo, ru`, demand-aligned), with **4 adjustments required** against the real `47-web` codebase:

## 2. 4 Codebase-Grounded Adjustments
1. **Preserve `47-web`'s Unique Advantage (`API, Proxy & Agent`):** Existing `agent_consumables` powers `REMOTE_MCP`, `X402_DIRECT`, `WEBHOOK`, hourly leases, Auto-RFQ, and `/api/mcp/buyer`. Keep `ai-tools` for consumer prompts/workflows and separate **`agent-resources` (`API & Agent Credits`)** for developer/agent B2B traffic.
2. **Match Delivery Promises to Live Infrastructure:**
   - `r2_digital_delivery_service.ts` (`Migration 0099`, `250 MiB/file`, 15-min HMAC signed URL) is code-complete, but `DIGITAL_ASSETS_BUCKET` is not bound in `wrangler.toml` yet (Stage 10C, Rule 15). Default categories 2-6 to allow `AUTO_VAULT` alongside `R2_FILE`.
   - `seller_discord_bot_service.ts` (`Migration 0106`) & Telegram Bot currently handle chat commerce and warranty tickets (not automated Discord Role provisioning yet). Describe `tickets-vip` accurately as **ECDSA QR Tickets / Activation Codes / One-Time Invite Links (`AUTO_VAULT` / `WEBHOOK`)**.
   - Never hard-lock 1 category to 1 fulfillment mode; suggest `defaultFulfillmentMode` while allowing sellers to pick freely across `AUTO_VAULT`, `R2_FILE`, `REMOTE_MCP`, `WEBHOOK`, `MANUAL_SERVICE`, `EXTERNAL_LINK`.
3. **Add `other-digital` (`Other Digital & Services`):** Existing `other` in `sellerIndustries.ts` is tagged `'physical'`. Adding `other-digital` (`defaultProductType: 'digital'`) cleanly hosts custom digital services (`MANUAL_SERVICE`), domains, datasets, mods/plugins, audio packs, and hourly leases without polluting core filters, acting as an incubator for future official categories (`>= 15-20` listings).
4. **Unify 3 Divergent Files into 1 SSOT + Backwards Compatibility:**
   - Merge `industryPresets.ts`, `homepageSections.ts` (which missed `cat_agent_consumables`), and `sellerIndustries.ts` into a single SSOT with `LEGACY_CATEGORY_ALIAS_MAP`.
   - **10 digital categories** form a balanced **`5 x 2`** desktop grid (`1366x768`) and tidy 2-column/horizontal scroll on mobile (`390x844`), keeping `All` (`all`) in the filter bar above.
   - Apply stricter AI scan (`ai-scan`) and default warranty tiers to higher-dispute categories (`software-keys`, `vouchers-cards`, `other-digital`).

---

## 3. Recommended 10-Category Digital SSOT (`47-web`)

| # | English Label (6 Locales) | Canonical `slug` | Suggested Default Fulfillment (Flexible) | Legacy D1 Aliases |
|---|---|---|---|---|
| 1 | `Software & Keys` | `software-keys` | `AUTO_VAULT` (0s D1 vault) · ECDSA Liveness | `accounts_keys` |
| 2 | `AI Tools & Prompts` | `ai-tools` | `AUTO_VAULT` / `R2_FILE` / `EXTERNAL_LINK` | `software_ai` |
| 3 | `API & Agent Credits` | `agent-resources` | `REMOTE_MCP` / `WEBHOOK` / `X402_DIRECT` / `AUTO_VAULT` | `agent_consumables` |
| 4 | `Code & Templates` | `code-templates` | `R2_FILE` (SHA-256 signed URL) / `AUTO_VAULT` | *(new)* |
| 5 | `Work Templates` | `work-templates` | `R2_FILE` / `AUTO_VAULT` (Notion, Sheets, Docs) | *(new)* |
| 6 | `Design & Media` | `design-media` | `R2_FILE` / `AUTO_VAULT` (Figma, Presets, Audio/Video) | *(new)* |
| 7 | `Ebooks & Courses` | `ebooks-courses` | `R2_FILE` / `AUTO_VAULT` (Course key / LMS) | `services`, `digital_service` |
| 8 | `Cards, eSIM & Vouchers` | `vouchers-cards` | `AUTO_VAULT` 0s (Gift Cards, eSIM QR, E-Vouchers) | `evouchers`, `voucher_ticket`, `gaming`, `entertainment` |
| 9 | `Tickets & VIP` | `tickets-vip` | `AUTO_VAULT` (ECDSA QR Ticket / 1-time invite) · `WEBHOOK` | *(new)* |
| 10 | `Other Digital & Services` | `other-digital` | `MANUAL_SERVICE` (SLA) / `AUTO_VAULT` / `R2_FILE` / `EXTERNAL_LINK` | `other` (digital) |
