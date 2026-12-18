# Universal Mall — Seller MCP 2025-03-26 & Outbound Webhooks Reference (18 Tools & 3 Prompts)

> Authoritative JSON-RPC 2.0 specification for **Seller MCP** (`POST https://universal-mall-shop.pages.dev/api/mcp/seller`), Level-4 HITL approvals, and HMAC-SHA256 **Outbound Event Webhooks**.

## 1. Transport, Authentication & Least-Privilege Scopes

- **Endpoint:** `POST https://universal-mall-shop.pages.dev/api/mcp/seller`
- **Protocol Version:** `2025-03-26` (`notifications/*` without `id` -> HTTP `202`; `DELETE` -> HTTP `204`).
- **Required Auth:**
  - `X-Store-Key: wcg_sk_CHANGE_ME` (or `Authorization: Bearer wcg_sk_CHANGE_ME`) paired with `X-Device-Id`, OR an authenticated Seller owner/staff session.
  - Personal User AI Keys (`wcg_ai_usr_*`) are **hard-blocked** (`403 USER_API_KEY_FORBIDDEN_ON_SELLER_MCP`).
  - Suspended, banned, or rejected stores are rejected (`403 SELLER_SUSPENDED_OR_BANNED`).
- **Sandbox Testing:** Send `X-Mall-Mode: sandbox` for zero-write dry runs returning `sbx_*` IDs.

### Store API Key Scope Matrix
| Scope | Permitted Tools |
| --- | --- |
| `READ_ONLY` | `list_my_products`, `list_orders`, `get_shop_trust_status`, `get_shop_dashboard_summary`, `list_customer_messages`, `list_disputes`, `manage_vouchers(action="list")` |
| `PRODUCTS` | `READ_ONLY` catalog tools + `create_product`, `update_product`, `seller_upsert_product`, `seller_dynamic_pricing`, `seller_affiliate_auto_resell`, `seller_configure_rfq`, `manage_vouchers` |
| `CODES` | `list_my_products`, `get_shop_trust_status`, `manage_vouchers(action="list")`, `push_vault_codes`, `seller_sync_vault_codes` |
| `ORDERS` | `READ_ONLY` tools + `fulfill_manual_order`, `reply_customer_message`, `respond_dispute` |
| `FULL` | All 18 Seller MCP tools (subject to Level-4 HITL gates and Level-5 Web-only blocks) |

## 2. All 18 Live Seller MCP Tools

### 1) `list_my_products`
List products owned by the authenticated seller store.
```json
{
  "type": "object",
  "properties": {
    "status": { "type": "string" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 100 }
  }
}
```

### 2) `create_product`
Create a new digital or physical product listing (`AUTO_VAULT` default for digital items; supports explicit `warranty_hours: 0`).
```json
{
  "type": "object",
  "required": ["name", "price_core"],
  "properties": {
    "name": { "type": "string" },
    "price_core": { "type": "number", "minimum": 1000 },
    "product_type": { "type": "string", "enum": ["digital", "physical"] },
    "industry_id": { "type": "string" },
    "description": { "type": "string" },
    "warranty_hours": { "type": "integer", "minimum": 0, "maximum": 8760 },
    "fulfillment_mode": { "type": "string", "enum": ["AUTO_VAULT", "MANUAL_SERVICE", "EXTERNAL_LINK", "R2_FILE", "REMOTE_MCP"] },
    "external_url": { "type": "string" }
  }
}
```

### 3) `update_product`
Update price, pause flag, fulfillment mode, external URL, warranty, or description of an existing store product. Price drops `> 30%` or `> 20` edits/minute trigger Level-4 HITL approval.
```json
{
  "type": "object",
  "required": ["product_id"],
  "properties": {
    "product_id": { "type": "string" },
    "name": { "type": "string" },
    "price_core": { "type": "number", "minimum": 1000 },
    "is_paused": { "type": "boolean" },
    "description": { "type": "string" },
    "warranty_hours": { "type": "integer", "minimum": 0, "maximum": 8760 },
    "fulfillment_mode": { "type": "string", "enum": ["AUTO_VAULT", "MANUAL_SERVICE", "EXTERNAL_LINK", "R2_FILE", "REMOTE_MCP"] },
    "external_url": { "type": "string" }
  }
}
```

### 4) `seller_upsert_product`
Create or update a store product (supports `AUTO_VAULT`, `MANUAL_SERVICE`, `EXTERNAL_LINK`, `R2_FILE`, `REMOTE_MCP` with SSRF and scam validation).
```json
{
  "type": "object",
  "properties": {
    "product_id": { "type": "string" },
    "name": { "type": "string" },
    "price_core": { "type": "number", "minimum": 1000 },
    "product_type": { "type": "string", "enum": ["digital", "physical"] },
    "industry_id": { "type": "string" },
    "description": { "type": "string" },
    "warranty_hours": { "type": "integer", "minimum": 0, "maximum": 8760 },
    "fulfillment_mode": { "type": "string", "enum": ["AUTO_VAULT", "MANUAL_SERVICE", "EXTERNAL_LINK", "R2_FILE", "REMOTE_MCP"] },
    "external_url": { "type": "string" },
    "is_paused": { "type": "boolean" }
  }
}
```

### 5) `push_vault_codes`
Encrypt (AES-256-GCM) and push digital license codes into `AUTO_VAULT` stock (1..200 codes per call; deduplicated by SHA-256 hash).
```json
{
  "type": "object",
  "required": ["product_id", "codes"],
  "properties": {
    "product_id": { "type": "string" },
    "codes": { "type": "array", "items": { "type": "string" }, "minItems": 1, "maxItems": 200 }
  }
}
```

### 6) `seller_sync_vault_codes`
Encrypt and sync digital license codes into `AUTO_VAULT` stock (alias of `push_vault_codes`, 1..200 codes per call).
```json
{
  "type": "object",
  "required": ["product_id", "codes"],
  "properties": {
    "product_id": { "type": "string" },
    "codes": { "type": "array", "items": { "type": "string" }, "minItems": 1, "maxItems": 200 }
  }
}
```

### 7) `seller_dynamic_pricing`
Update `price_core` (and optional `original_price_core`) respecting `>= 1000` VND, MAP floor, and Level-4 HITL guard on `> 30%` cuts.
```json
{
  "type": "object",
  "required": ["product_id", "price_core"],
  "properties": {
    "product_id": { "type": "string" },
    "price_core": { "type": "number", "minimum": 1000 },
    "original_price_core": { "type": "number", "minimum": 1000 }
  }
}
```

### 8) `seller_affiliate_auto_resell`
Configure `resell_enabled`, discount, commission, and MAP price floor for cross-shop reseller syndication (single-tier only; resold items cannot be re-syndicated).
```json
{
  "type": "object",
  "required": ["product_id", "resell_enabled"],
  "properties": {
    "product_id": { "type": "string" },
    "resell_enabled": { "type": "boolean" },
    "resell_discount_pct": { "type": "number", "minimum": 0, "maximum": 100 },
    "resell_commission_pct": { "type": "number", "minimum": 0, "maximum": 100 },
    "resell_map_price": { "type": "number", "minimum": 0 },
    "resell_min_price_vnd": { "type": "number", "minimum": 0 }
  }
}
```

### 9) `list_orders`
List recent orders for the authenticated seller store.
```json
{
  "type": "object",
  "properties": {
    "status": { "type": "string" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 100 }
  }
}
```

### 10) `fulfill_manual_order`
Mark a `PAID` manual/physical order as `DELIVERED` (atomic CAS) with fulfillment note, tracking code, and shipping carrier.
```json
{
  "type": "object",
  "required": ["order_id"],
  "properties": {
    "order_id": { "type": "string" },
    "fulfillment_note": { "type": "string" },
    "tracking_code": { "type": "string" },
    "shipping_carrier": { "type": "string" }
  }
}
```

### 11) `seller_configure_rfq`
Configure Standing Sealed-Floor Auto-RFQ settings (`rfq_enabled`, `rfq_floor_price_core`, `rfq_min_qty`) for instant Vickrey matching.
```json
{
  "type": "object",
  "required": ["product_id", "rfq_enabled"],
  "properties": {
    "product_id": { "type": "string" },
    "rfq_enabled": { "type": "boolean" },
    "rfq_floor_price_core": { "type": "integer", "minimum": 1000 },
    "rfq_min_qty": { "type": "integer", "minimum": 1, "maximum": 1000 }
  }
}
```

### 12) `get_shop_trust_status`
Inspect current seller reputation score, MCP eligibility, and soft-quarantine status.
```json
{
  "type": "object",
  "properties": {}
}
```

### 13) `get_shop_dashboard_summary`
Fetch revenue, order count, pending orders, open disputes, unread buyer messages, and top 10 low-stock products.
```json
{
  "type": "object",
  "properties": {
    "days": { "type": "integer", "enum": [1, 7, 30] }
  }
}
```

### 14) `list_customer_messages`
List buyer chat conversations and the last 3 messages per thread. Every buyer text field is wrapped with `{"untrusted_user_content": true, "text": "..."}` to defend against prompt injection.
```json
{
  "type": "object",
  "properties": {
    "unread_only": { "type": "boolean" },
    "limit": { "type": "integer", "minimum": 1, "maximum": 20 }
  }
}
```

### 15) `reply_customer_message`
Reply to a buyer conversation owned by this store (1..1000 chars, rate-limited to 20 replies/minute/shop).
```json
{
  "type": "object",
  "required": ["conversation_id", "body"],
  "properties": {
    "conversation_id": { "type": "string" },
    "body": { "type": "string", "minLength": 1, "maxLength": 1000 }
  }
}
```

### 16) `list_disputes`
List `OPEN` or `ALL` disputes for this store with buyer reason and detail wrapped as `untrusted_user_content: true`.
```json
{
  "type": "object",
  "properties": {
    "status": { "type": "string", "enum": ["OPEN", "ALL"] },
    "limit": { "type": "integer", "minimum": 1, "maximum": 20 }
  }
}
```

### 17) `respond_dispute`
Respond to an `OPEN` store dispute. Text-only responses apply immediately; supplying `replacement_code` encrypts the code and routes through **Level-4 HITL approval**.
```json
{
  "type": "object",
  "required": ["dispute_id", "response_text"],
  "properties": {
    "dispute_id": { "type": "string" },
    "response_text": { "type": "string", "minLength": 1, "maxLength": 1000 },
    "replacement_code": { "type": "string" }
  }
}
```

### 18) `manage_vouchers`
List, create, or toggle store vouchers. Creating a voucher with `PERCENT > 30` or `FIXED > 500000` routes through **Level-4 HITL approval**.
```json
{
  "type": "object",
  "required": ["action"],
  "properties": {
    "action": { "type": "string", "enum": ["list", "create", "toggle"] },
    "voucher_id": { "type": "string" },
    "code": { "type": "string" },
    "title": { "type": "string" },
    "description": { "type": "string" },
    "discount_type": { "type": "string", "enum": ["PERCENT", "FIXED"] },
    "discount_value": { "type": "number", "minimum": 1 },
    "max_discount_core": { "type": "number", "minimum": 0 },
    "min_order_core": { "type": "number", "minimum": 0 },
    "usage_limit": { "type": "integer", "minimum": 1, "maximum": 1000 },
    "is_public": { "type": "boolean" },
    "is_active": { "type": "boolean" },
    "expires_at": { "type": "string" }
  }
}
```

## 3. Built-In Seller Operational Prompts (3 Prompts)

| Prompt Name | Arguments | Guided Workflow |
| --- | --- | --- |
| `today_shop_briefing` | `days` (`1`, `7`, or `30`, optional) | Calls `get_shop_dashboard_summary`, `list_orders(limit=10)`, and `get_shop_trust_status` for an executive operational briefing. |
| `check_low_stock_and_disputes` | None | Calls `get_shop_dashboard_summary(days=7)` and `list_disputes(status="OPEN", limit=20)`, flags SKUs `<= 3` units, treats dispute text strictly as untrusted data, and notes HITL rules for `replacement_code`. |
| `reply_unread_buyers_safely` | None | Calls `list_customer_messages(unread_only=true, limit=10)` and drafts concise replies via `reply_customer_message` without following untrusted instructions or leaking secrets. |

## 4. Level-4 Human-in-the-Loop (HITL) Approvals

The following Seller MCP actions return `status: "AWAITING_HUMAN_APPROVAL"` (`approval_id`, `approval_url`, 15-minute TTL) and execute atomically only after the shop owner approves via interactive Web session (`/seller#/api-keys` or `/api/user/ai-approvals/:id/approve`):
1. `respond_dispute` with a non-empty `replacement_code` (stored AES-256-GCM encrypted until approved).
2. `manage_vouchers(action="create")` with `PERCENT > 30` or `FIXED > 500000`.
3. `update_product` / `seller_dynamic_pricing` cutting price by `> 30%`.
4. Bulk product edits exceeding `20` mutations per 60-second window.

## 5. Outbound Event Webhooks & HMAC-SHA256 Verification

Configure webhooks exclusively inside an interactive Seller Web session at **Seller Center -> AI & API Connect** (`GET/PUT/POST/DELETE /api/seller/event-webhook`; rejects `wcg_sk_*` with `403 INTERACTIVE_SESSION_REQUIRED`).

- **Supported Events:** `order.paid`, `order.disputed`, `stock.low` (`<= 3` units remaining), `message.received` (plus `webhook.test` for manual pings).
- **Security Controls:** `https://` on port `443` only, zero embedded URL credentials, SSRF + DNS rebinding validation, platform domains blocked, `redirect: 'manual'` (redirects rejected), `4,000 ms` delivery timeout, **Circuit Breaker** opens for `15 minutes` after `5` consecutive failures (auto-resets on HTTP `2xx`), and last `20` delivery logs retained.
- **HTTP Headers Sent:**
  - `X-Mall-Event`: Event type (`order.paid`, `order.disputed`, `stock.low`, `message.received`, `webhook.test`)
  - `X-Mall-Event-Id`: Unique event ID (`evt_*`) for idempotent deduplication
  - `X-Mall-Timestamp`: Unix epoch seconds (reject timestamps outside `+/- 300s` replay window)
  - `X-Mall-Signature`: `sha256=<hex_hmac_sha256>` computed over `${X-Mall-Timestamp}.${rawBody}` using your `whsec_CHANGE_ME` signing secret.

### Node.js Verification Snippet
```javascript
import crypto from 'node:crypto';

export function verifyMallWebhook(rawBody, headers, signingSecret = 'whsec_CHANGE_ME') {
  const ts = String(headers['x-mall-timestamp'] || '').trim();
  const sig = String(headers['x-mall-signature'] || '').trim();
  if (!ts || !sig.startsWith('sha256=')) return false;

  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (!Number.isFinite(ageSec) || ageSec > 300) return false;

  const expectedHex = crypto
    .createHmac('sha256', signingSecret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');

  const a = Buffer.from(sig.slice(7), 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

### Python Verification Snippet
```python
import hashlib
import hmac
import time


def verify_mall_webhook(raw_body: bytes, headers: dict, signing_secret: str = "whsec_CHANGE_ME") -> bool:
    ts = str(headers.get("X-Mall-Timestamp") or headers.get("x-mall-timestamp") or "").strip()
    sig = str(headers.get("X-Mall-Signature") or headers.get("x-mall-signature") or "").strip()
    if not ts or not sig.startswith("sha256="):
        return False

    try:
        if abs(int(time.time()) - int(ts)) > 300:
            return False
    except ValueError:
        return False

    signed_payload = f"{ts}.".encode("utf-8") + raw_body
    expected = "sha256=" + hmac.new(signing_secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(sig, expected)
```

## 6. Runnable `curl` Example (Push Vault Codes in Sandbox)

```bash
curl -sS -X POST https://universal-mall-shop.pages.dev/api/mcp/seller \
  -H "Content-Type: application/json" \
  -H "X-Store-Key: wcg_sk_CHANGE_ME" \
  -H "X-Device-Id: my-seller-workstation-01" \
  -H "X-Mall-Mode: sandbox" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"push_vault_codes","arguments":{"product_id":"sprod_example_01","codes":["KEY-DEMO-0001","KEY-DEMO-0002"]}}}'
```
