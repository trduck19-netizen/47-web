# Universal Mall — Buyer MCP 2025-03-26 Reference (16 Tools & 3 Prompts)

> Authoritative JSON-RPC 2.0 specification for **Buyer MCP** (`POST https://universal-mall-shop.pages.dev/api/mcp/buyer`) and **Per-Shop Isolated MCP** (`POST https://universal-mall-shop.pages.dev/api/mcp/stores/{slug}`).

## 1. Transport, Authentication & Headers

- **Primary Endpoint:** `POST https://universal-mall-shop.pages.dev/api/mcp/buyer`
- **Per-Shop Isolated Endpoint:** `POST https://universal-mall-shop.pages.dev/api/mcp/stores/{slug}`
  - Hard SQL isolation: locks catalog queries, bundles, and direct orders strictly to `{slug}` and ignores client-supplied `seller_slug`.
  - Requires target store to be `ACTIVE`, `mcp_eligible = 1`, not `fraud_banned`, not `is_vacation`, and not quarantined (`403 SHOP_MCP_NOT_ELIGIBLE` or `404 STORE_NOT_FOUND` otherwise).
- **Protocol Version:** `2025-03-26` (Streamable HTTP JSON-RPC 2.0; `notifications/*` without `id` returns HTTP `202 Accepted`; `DELETE` closes session with HTTP `204 No Content`).
- **Required Auth:**
  - `X-User-AI-Key: wcg_ai_usr_CHANGE_ME` (or `Authorization: Bearer wcg_ai_usr_CHANGE_ME`) with `shopping` scope (plus `reviews` scope for `rate_order`), OR an interactive Member JWT session.
- **Recommended Headers:**
  - `Content-Type: application/json`
  - `X-Device-Id: my-personal-ai-01` (tracked against key `max_devices`, default `1`, configurable `1..50`)
  - `MCP-Protocol-Version: 2025-03-26`
  - `X-Mall-Mode: sandbox` *(optional — dry-run mode returning `sbx_*` IDs with zero DB writes)*

## 2. MCP Lifecycle Methods

| JSON-RPC `method` | Purpose | HTTP Status |
| --- | --- | --- |
| `initialize` | Handshake; returns `protocolVersion: "2025-03-26"`, `capabilities`, and `serverInfo` | `200` |
| `notifications/initialized` | Client ready notification (omit `id`) | `202` |
| `ping` | Liveness check | `200` |
| `tools/list` | Lists all 16 visible Buyer tools and JSON Schemas | `200` |
| `tools/call` | Executes a tool (`params: { name, arguments }`) | `200` |
| `prompts/list` | Lists the 3 built-in Buyer prompts | `200` |
| `prompts/get` | Resolves a prompt template (`params: { name, arguments }`) | `200` |
| `DELETE` (HTTP verb) | Closes stateless/streamable session | `204` |

## 3. All 16 Live Buyer MCP Tools

> Backward-compatible hidden aliases (`search_digital_goods`, `get_product_details`, `check_seller_trust`) remain callable via `tools/call` while omitted from `tools/list`.

### 1) `search_products`
Search approved digital and physical products from active marketplace stores.
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "query": { "type": "string" },
    "category": { "type": "string" },
    "seller_slug": { "type": "string" },
    "mcp_only": { "type": "boolean" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 50 }
  }
}
```

### 2) `get_product_detail`
Retrieve full details, live stock count, warranty terms (preserving explicit `0H` / `NONE`), and seller trust info for a product.
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "required": ["product_id"],
  "properties": {
    "product_id": { "type": "string" }
  }
}
```

### 3) `get_store_info`
Retrieve store profile, reputation score, trust tier, and MCP eligibility status.
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "required": ["seller_slug"],
  "properties": {
    "seller_slug": { "type": "string" }
  }
}
```

### 4) `submit_buy_intent`
Instant (`<50ms`) Standing Sealed-Floor Auto-RFQ matching across MCP-verified stores using Vickrey second-price clearing without locking stock. Returns an `rfq_quote_token` usable in `create_direct_order`.
- **Scope:** `shopping` (read-only quote)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "catalog_item": { "type": "string" },
    "query": { "type": "string" },
    "category": { "type": "string" },
    "quantity": { "type": "integer", "minimum": 1, "maximum": 100 },
    "max_unit_core": { "type": "number", "minimum": 1000 }
  }
}
```

### 5) `create_direct_order`
Create a non-custodial `PENDING_PAYMENT` direct-to-shop order (Universal QR / VietQR / direct gateway) without platform wallet custody. Enforces `daily_spend_limit`, `per_order_spend_limit`, and Level-3/4 HITL approval gates when configured.
- **Scope:** `shopping` (mutates; supports `X-Mall-Mode: sandbox`)
- **Input Schema:**
```json
{
  "type": "object",
  "required": ["product_id"],
  "properties": {
    "product_id": { "type": "string" },
    "quantity": { "type": "integer", "minimum": 1, "maximum": 20 },
    "max_total_core": { "type": "number", "minimum": 0 },
    "rfq_quote_token": { "type": "string" },
    "buyer_note": { "type": "string" },
    "shipping_address": { "type": "string" }
  }
}
```

### 6) `get_order_status`
Check order payment and fulfillment status for the authenticated buyer. Automatically masks `delivered_code = null` on `REFUNDED`, `RESOLVED_REFUNDED`, or `REFUNDED_SUPPLIER_ERROR` orders.
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "order_id": { "type": "string" },
    "order_code": { "type": "string" }
  }
}
```

### 7) `get_vault_item`
Retrieve delivered vault item/code for a `PAID`, `DELIVERED`, or `COMPLETED` order owned by the authenticated buyer.
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "order_id": { "type": "string" },
    "order_code": { "type": "string" }
  }
}
```

### 8) `report_order`
Report an issue on a paid or delivered order (opens warranty/dispute tracking and triggers seller MCP trust gate check).
- **Scope:** `shopping` (mutates)
- **Input Schema:**
```json
{
  "type": "object",
  "required": ["order_id", "reason"],
  "properties": {
    "order_id": { "type": "string" },
    "reason": { "type": "string" },
    "note": { "type": "string" }
  }
}
```

### 9) `request_product_trial`
Request a one-tap product trial (`R2_PREVIEW` signed link or `REMOTE_MCP_TRIAL` short-lived lease token) before purchasing.
- **Scope:** `shopping` (mutates trial grant)
- **Input Schema:**
```json
{
  "type": "object",
  "required": ["product_id"],
  "properties": {
    "product_id": { "type": "string" }
  }
}
```

### 10) `list_digital_bundles`
List active multi-format digital bundle campaigns (2..10 items supporting `AUTO_VAULT`, `R2_FILE`, `REMOTE_MCP`).
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "seller_slug": { "type": "string" }
  }
}
```

### 11) `create_bundle_direct_order`
Create a non-custodial direct order for a multi-format digital bundle (2..10 selected items).
- **Scope:** `shopping` (mutates; supports `X-Mall-Mode: sandbox`)
- **Input Schema:**
```json
{
  "type": "object",
  "required": ["campaign_id", "selections"],
  "properties": {
    "campaign_id": { "type": "string" },
    "selections": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "product_id": { "type": "string" },
          "quantity": { "type": "integer", "minimum": 1 }
        }
      }
    }
  }
}
```

### 12) `list_my_orders`
List recent orders for the authenticated buyer with pagination, `has_r2_download` indicator, tracking details, and refunded code masking.
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "status": { "type": "string" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 25 },
    "offset": { "type": "integer", "minimum": 0 }
  }
}
```

### 13) `get_order_download_link`
Generate a fresh 15-minute signed Cloudflare R2 download link for an eligible paid digital order. `download_count` is atomically incremented only when `GET /api/downloads/:grantId` executes (single-CAS).
- **Scope:** `shopping` (read-only signed URL issuance)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "order_id": { "type": "string" },
    "order_code": { "type": "string" }
  }
}
```

### 14) `confirm_order_received`
Confirm receipt of a delivered order and trigger atomic 168-hour escrow or direct settlement release to the seller. Always ask the buyer for explicit confirmation before invoking.
- **Scope:** `shopping` (mutates)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "order_id": { "type": "string" },
    "order_code": { "type": "string" }
  }
}
```

### 15) `rate_order`
Submit a 1..5 star store review for a paid or delivered order. Requires `reviews` scope on Personal User AI Keys.
- **Scope:** `shopping` + `reviews` (mutates)
- **Input Schema:**
```json
{
  "type": "object",
  "required": ["order_id", "stars"],
  "properties": {
    "order_id": { "type": "string" },
    "stars": { "type": "integer", "minimum": 1, "maximum": 5 },
    "comment": { "type": "string", "maxLength": 500 }
  }
}
```

### 16) `list_available_vouchers`
List active approved public shop vouchers and platform vouchers available for checkout.
- **Scope:** `shopping` (read-only)
- **Input Schema:**
```json
{
  "type": "object",
  "properties": {
    "seller_slug": { "type": "string" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 20 }
  }
}
```

## 4. Built-In Buyer Prompts (3 Prompts)

| Prompt Name | Arguments | Guided Workflow |
| --- | --- | --- |
| `check_my_recent_orders` | None | Calls `list_my_orders(limit=10)`, summarizes statuses, tracking info, and `has_r2_download`; requires explicit buyer confirmation before `confirm_order_received`. |
| `find_verified_digital_deal` | `query` (optional) | Calls `search_products(mcp_only=true, limit=10)`, `list_available_vouchers(limit=10)`, and `list_digital_bundles` to compare price, trust tier, warranty, and vouchers. |
| `check_best_vouchers` | `seller_slug` (optional) | Calls `list_available_vouchers(limit=20)` and identifies the best stackable Shop + Platform voucher combination. |

## 5. Runnable `curl` / JSON-RPC 2.0 Examples

### Initialize & List Tools
```bash
curl -sS -X POST https://universal-mall-shop.pages.dev/api/mcp/buyer \
  -H "Content-Type: application/json" \
  -H "X-User-AI-Key: wcg_ai_usr_CHANGE_ME" \
  -H "X-Device-Id: my-personal-ai-01" \
  -H "MCP-Protocol-Version: 2025-03-26" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"my-agent","version":"1.0"}}}'
```

### Search Verified Products & Create a Sandbox Order
```bash
curl -sS -X POST https://universal-mall-shop.pages.dev/api/mcp/buyer \
  -H "Content-Type: application/json" \
  -H "X-User-AI-Key: wcg_ai_usr_CHANGE_ME" \
  -H "X-Device-Id: my-personal-ai-01" \
  -H "X-Mall-Mode: sandbox" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_direct_order","arguments":{"product_id":"sprod_example_01","quantity":1,"max_total_core":150000}}}'
```

### Query a Dedicated Per-Shop MCP Endpoint
```bash
curl -sS -X POST https://universal-mall-shop.pages.dev/api/mcp/stores/alpha-ai-store \
  -H "Content-Type: application/json" \
  -H "X-User-AI-Key: wcg_ai_usr_CHANGE_ME" \
  -H "X-Device-Id: my-personal-ai-01" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"search_products","arguments":{"limit":10}}}'
```

### Resolve Built-In Prompt
```bash
curl -sS -X POST https://universal-mall-shop.pages.dev/api/mcp/buyer \
  -H "Content-Type: application/json" \
  -H "X-User-AI-Key: wcg_ai_usr_CHANGE_ME" \
  -H "X-Device-Id: my-personal-ai-01" \
  -d '{"jsonrpc":"2.0","id":4,"method":"prompts/get","params":{"name":"find_verified_digital_deal","arguments":{"query":"license"}}}'
```

## 6. HITL Approvals & Governance Rules

- If a direct order exceeds `per_order_spend_limit`, triggers `require_confirm_new_seller`, or has `daily_spend_limit <= 0`, `create_direct_order` returns `status: "AWAITING_HUMAN_APPROVAL"` with `approval_id`, `approval_url`, and a 15-minute `expires_at`.
- The buyer must approve or reject the request interactively in the Web UI (**Account -> AI Approvals**, `/api/user/ai-approvals/*`). API keys cannot self-approve (`HTTP 403`).
- Wallet spending scopes remain **OFF by default** and require explicit interactive Web authorization.
