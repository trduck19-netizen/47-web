# Universal Mall — Store API Integration Guide (Seller Channel)

Official technical documentation for Store Administrators, Partner Developers, Third-Party Platforms, and AI Agents to automate end-to-end store operations on the Universal Mall e-commerce platform.

---

## 1. Architecture Overview & Authorization Model

The Store API provides a Machine-to-Machine (M2M) interface with **FULL ACCESS** strictly scoped within the authenticated store's own perimeter (Single Store Boundary):
- **Authorized Scope**: Manage all store products, digital code vaults, order confirmations, dispute/report resolution, financial analytics, and sub-account staff permissions.
- **Strict Isolation Boundary**:
  1. **Cross-Store Blocking**: An API key issued to Store A can never read or mutate data belonging to Store B (returns `403 Forbidden`).
  2. **Platform System Protection**: Store API keys are strictly rejected on all platform administration routes (`/api/admin/*`), platform audits, and global platform configuration endpoints.
  3. **Financial & Withdrawal Protection**: Withdrawal requests (`POST /api/seller/finance/withdraw`) are **STRICTLY FORBIDDEN** via the Store API (returns `403 Forbidden`). Withdrawals must be executed directly by the store owner inside an authenticated interactive web session.
  4. **Ownership Transfer Lock**: Store API keys cannot reassign store ownership (`member_id` / `owner_member_id`).

---

## 2. Authentication Methods

The Store API supports two standard HTTP authentication headers:

### Option 1: `X-Store-Key` Header (Recommended for Webhooks & Quick Integrations)
```http
X-Store-Key: wcg_sk_YOUR_STORE_API_KEY_HERE
```

### Option 2: `Authorization: Bearer` Header (RFC 6750 Standard)
```http
Authorization: Bearer wcg_sk_YOUR_STORE_API_KEY_HERE
# Or for an authorized third-party application:
Authorization: Bearer wcg_app_tok_YOUR_APP_TOKEN_HERE
```

> **Security Note**: Raw API keys are displayed **ONLY ONCE** at creation time. The platform stores only a cryptographic **SHA-256** digest and a masked display prefix (`wcg_sk_••••••••`). If a key is compromised or lost, immediately **Rotate** or **Revoke** it from the Seller Portal.

---

## 3. Rate Limits & Audit Logging

- **Rate Limit**: Up to **600 requests / minute** per store. Exceeding this threshold returns HTTP `429 Too Many Requests`.
- **API Call Audit Log (`seller_api_call_logs`)**: Automatically records timestamp, client IP, User-Agent, endpoint path, HTTP method, response status code, and execution latency.

---

## 4. Official Endpoint Reference (24 Endpoints / 14 Resource Groups)

| # | Endpoint | Method | Required Scope | Description |
|---|---|---|---|---|
| 1 | `/api/seller` | `GET` | `READ_ONLY` / `FULL` | Retrieve store profile details and overview metrics |
| 2 | `/api/seller` | `PUT` / `PATCH` | `FULL` | Update store name, description, logo, banner, and hotline |
| 3 | `/api/seller/products` | `GET` | `READ_ONLY` / `FULL` | List store products (supports pagination) |
| 4 | `/api/seller/products` | `POST` | `PRODUCTS_ONLY` / `FULL` | Create a new product (auto-classifies category) |
| 5 | `/api/seller/products/:id` | `GET`, `PUT`, `PATCH`, `DELETE` | `PRODUCTS_ONLY` / `FULL` | View details, update metadata, toggle listing status, or delete a product |
| 6 | `/api/seller/products/:id/codes` | `GET`, `POST` | `PRODUCTS_ONLY` / `FULL` | Inspect vault inventory and bulk-upload digital codes to a product |
| 7 | `/api/seller/codes/:id` | `DELETE` | `PRODUCTS_ONLY` / `FULL` | Remove an unsold digital code from inventory |
| 8 | `/api/seller/codes/:id/reveal` | `POST` | `OWNER` | Decrypt and inspect a stored digital code in the vault |
| 9 | `/api/seller/orders` | `GET` | `ORDERS_ONLY` / `FULL` | List store sales orders |
| 10 | `/api/seller/orders/:id` | `GET`, `POST` | `ORDERS_ONLY` / `FULL` | View order details; confirm order (`CONFIRM`) or dispatch (`SHIPPING`) |
| 11 | `/api/seller/orders/:id/resolve-report` | `POST` | `ORDERS_ONLY` / `FULL` | Resolve an order defect report (replace code or issue refund) |
| 12 | `/api/seller/disputes` | `GET` | `ORDERS_ONLY` / `FULL` | List open customer disputes / complaints |
| 13 | `/api/seller/disputes/:id/respond` | `POST` | `ORDERS_ONLY` / `FULL` | Submit a seller response to a buyer dispute |
| 14 | `/api/seller/finance` | `GET` | `FULL` | Retrieve revenue report, available balance, and escrow hold summary |
| 15 | `/api/seller/finance/withdrawals` | `GET` | `FULL` | Retrieve store withdrawal request history |
| 16 | `/api/seller/finance/withdraw` | `POST` | *BLOCKED VIA API* | **Always returns HTTP 403 Forbidden** (interactive Web UI only) |
| 17 | `/api/seller/subaccounts` | `GET`, `POST` | `OWNER` | List and add store staff sub-accounts |
| 18 | `/api/seller/subaccounts/:id` | `PUT`, `DELETE` | `OWNER` | Update staff roles (`MANAGE_STOCK` / `VIEW_ORDERS`) or remove sub-account |
| 19 | `/api/seller/api-keys` | `GET`, `POST` | `OWNER` | List existing API keys and issue a new Store API key |
| 20 | `/api/seller/api-keys/:id` | `DELETE` | `OWNER` | Immediately revoke a Store API key |
| 21 | `/api/seller/api-keys/:id/rotate` | `POST` | `OWNER` | Rotate an API key (revokes old key and safely issues a replacement) |
| 22 | `/api/seller/apps` | `GET`, `POST` | `OWNER` | Manage third-party application integrations |
| 23 | `/api/seller/apps/:id/approve` | `POST` | `OWNER` | Authorize a third-party application |
| 24 | `/api/seller/apps/:id/revoke` | `DELETE` | `OWNER` | Revoke third-party application authorization |

---

## 5. Integration Code Examples

### Example 1: Fetch Store Profile & Inventory Status (cURL)
```bash
curl -X GET "https://universal-mall-shop.pages.dev/api/seller" \
  -H "X-Store-Key: wcg_sk_YOUR_STORE_API_KEY_HERE" \
  -H "Content-Type: application/json"
```

### Example 2: Create a New Product (Node.js / Fetch)
```javascript
const STORE_API_KEY = process.env.STORE_API_KEY;

async function createProduct() {
  const response = await fetch('https://universal-mall-shop.pages.dev/api/seller/products', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${STORE_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      title: 'VIP 100K Digital Gift Card',
      category_id: 'cat_the_game',
      price: 95000,
      original_price: 100000,
      description: 'Official instant-delivery digital card available 24/7.',
      product_type: 'digital',
      stock: 50
    })
  });

  const data = await response.json();
  console.log('Product creation result:', data);
}
```

### Example 3: Bulk-Upload Digital Codes into Inventory (Python)
```python
import requests

API_KEY = "wcg_sk_YOUR_STORE_API_KEY_HERE"
PRODUCT_ID = "prod_123456"

headers = {
    "X-Store-Key": API_KEY,
    "Content-Type": "application/json"
}

payload = {
    "codes": [
        "MALL-GAME-A1B2-C3D4",
        "MALL-GAME-E5F6-G7H8",
        "MALL-GAME-I9J0-K1L2"
    ]
}

res = requests.post(
    f"https://universal-mall-shop.pages.dev/api/seller/products/{PRODUCT_ID}/codes",
    json=payload,
    headers=headers
)
print("Code upload result:", res.json())
```

---

## 6. Standard Error Codes

| HTTP Code | Meaning | Description & Remediation |
|---|---|---|
| `200 OK` / `201 Created` | Success | Operation completed successfully |
| `400 Bad Request` | Invalid Payload | Missing required fields or malformed JSON body |
| `401 Unauthorized` | Authentication Failed | API key does not exist, was revoked, or is invalid |
| `403 Forbidden` | Authorization Boundary Violation | Cross-store access attempt, insufficient scope, or API withdrawal attempt |
| `404 Not Found` | Resource Not Found | Product, order, or sub-account ID does not exist in this store |
| `429 Too Many Requests` | Rate Limit Exceeded | Exceeded 600 requests / minute threshold |
| `500 Internal Error` | Cloudflare Server Error | Unexpected D1 database or Cloudflare Workers runtime error |
