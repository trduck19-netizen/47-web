# Đánh Giá Kế Hoạch `Đợt 4.5: Seller Remote MCP & Starter Kit` Cho `47-web`

> **Ngày đánh giá:** `13/12/2026`  
> **Đối tượng rà soát:** Tài liệu *Kế Hoạch Chi Tiết Đợt 4.5: Cầu Nối Bảo Mật Seller Remote MCP & Bộ Kit Mẫu Cho Chủ Shop (`seller-mcp-starter.mjs`)* nối tiếp `MASTER_PLAN_47WEB` v4.1.  
> **Kết luận ngắn:** **Kiến trúc tổng thể rất chặt (4 lớp phòng thủ, JSON-RPC 2.0 thuần `0` dependency, hợp đồng 5 tool rõ ràng).** Tuy nhiên cần sửa **6 điểm kỹ thuật quan trọng** trước khi giao Anti triển khai — đặc biệt là **lỗ hổng bán trùng mã khi deploy file mẫu lên Cloudflare Workers (RAM stateless)** và **tái sử dụng `encryptSupplierSecret` / `validateOutboundHttpsUrlWithDns` đã có sẵn** để không đẻ mã trùng lặp.

---

## 1. Những Điểm Thiết Kế Rất Tốt Trong Đợt 4.5

- **Không cài SDK MCP nặng (giữ `0` dependency):** Tự gói JSON-RPC 2.0 thuần Web Crypto giúp `dist/_worker.js` an toàn dưới ngưỡng cảnh báo `8.20 MiB` (trần `10.00 MB`).
- **Tư duy "Tool định danh cứng" chống Prompt Injection:** Worker gọi thẳng 5 tên hàm cố định kèm schema kiểm số nguyên `0..100000`, `64 KB` cap và `WHERE seller_id = currentSellerId`, không đưa dữ liệu thô từ shop vào prompt LLM.
- **Tách `seller_mcp_endpoints` & `seller_mcp_call_logs` chuẩn `ISSUE-410`:** Tách riêng `CREATE UNIQUE INDEX` sau `CREATE TABLE` phù hợp quy trình migration D1 của repo.
- **Tương thích đúng hướng với Chặng 4:** Đấu nối gọn vào kiểm tra mã sống (Đợt 4.2) và thuê theo giờ `expires_at` (Đợt 4.4).

---

## 2. 6 Lỗ Hổng & Điểm Cần Chỉnh Trước Khi Triển Khai

### 2.1. Lỗi nghiêm trọng trong file mẫu `seller-mcp-starter.mjs` khi chạy Cloudflare Workers (`Cách A`)
1. **Bẫy RAM không bền vững trên Workers:** File mẫu đặt `SHOP_INVENTORY` (`codes.shift()`, `activeLeases = new Map()`) và `IDEMPOTENCY_CACHE = new Map()` trong RAM toàn cục của module JS, đồng thời khuyên chủ shop chạy ngay `npx wrangler deploy`. Trên Cloudflare Workers, mỗi isolate có RAM riêng và tự reset khi nghỉ hoặc scale nhiều node -> **nguy cơ bán lặp lại cùng 1 mã tĩnh cho nhiều khách** và vô hiệu hóa chống trùng.
   - **Cách sửa:** Hoặc dùng **Cloudflare KV / D1** trong ví dụ `Cách A` (kèm hướng dẫn tạo binding), hoặc gắn cảnh báo nổi bật ngay đầu file: *kho RAM `SHOP_INVENTORY` chỉ dùng chạy thử cục bộ / 1 tiến trình VPS; khi đưa lên Workers thực tế bắt buộc nối D1/KV hoặc Database API riêng của shop*.
2. **Lỗi vòng lặp `DYNAMIC_LEASE` khi `quantity > 1`:** Nhánh `STATIC_CODES` lặp đủ `quantity` lần, còn nhánh `DYNAMIC_LEASE` trong `seller-mcp-starter.mjs` chỉ tạo **1** `leaseToken` duy nhất và `activeLeases.set(orderId, ...)` bị ghi đè nếu mua `quantity >= 2`. Cần lặp `quantity` lần và lưu theo khóa `${orderId}:${i}` (hoặc mảng token).
3. **Tính tương thích Node & chi tiết biên:**
   - `process.getBuiltinModule` chỉ có từ **Node.js `20.16.0+` / `22.3.0+`**; dùng dynamic `await import("node:http")` khi phát hiện `process.versions?.node` sẽ chạy mượt từ Node `18+`.
   - Trong `mall_verify_endpoint`, cần kiểm tra `challenge.length >= 16`; và ở `mall_revoke_item`, nếu SKU là `STATIC_CODES` không thu hồi được thì nên trả trạng thái rõ ràng (`NOT_APPLICABLE` / `CANNOT_REVOKE_STATIC`) thay vì trả `"REVOKED"`.

### 2.2. Tránh tạo khóa chủ mới `MCP_CREDENTIAL_MASTER_KEY` & mã lặp lại khi repo đã có sẵn
- [`functions/services/supplier_connector_service.ts#L120-L157`](../functions/services/supplier_connector_service.ts#L120-L157) và [`functions/services/seller_gateway_shared.ts#L4`](../functions/services/seller_gateway_shared.ts#L4) **đã có sẵn** bộ mã hóa `AES-256-GCM` dùng `env.MARKETPLACE_CODE_KEY` (`encryptSupplierSecret` / `decryptSupplierSecret`, Fail-Closed `>= 16` ký tự), và `supplier_connector_service.ts` đã có sẵn:
  - [`validateOutboundHttpsUrlWithDns`](../functions/services/supplier_connector_service.ts#L283) (chặn IPv4/IPv6 nội bộ, octal/hex, single-label, `user:pass@`, kiểm DNS Rebinding qua Cloudflare DoH)
  - [`signHmacPayload`](../functions/services/supplier_connector_service.ts#L342) (`${timestampSec}.${payload}`) và fetch `redirect: 'manual'` kèm chặn `3xx`.
- **Cách sửa:** Tái sử dụng trực tiếp các helper trong `supplier_connector_service.ts` thay vì viết mới từ đầu; chỉ bổ sung 2 rule còn thiếu cho Remote MCP:
  1. Khóa chặt port **`443`** (hiện `ALLOWED_OUTBOUND_HTTPS_PORTS` ở `supplier_connector_service.ts` cho phép cả `8443`).
  2. Chặn tuyệt đối tên miền sàn (`*.pages.dev`, `universal-mall-shop.pages.dev`, `admin-universal-mall.pages.dev`, `codegame.shop`).
  3. Lưu mật mã bằng 1 cột chuỗi đóng gói thống nhất (hoặc dùng `MCP_CREDENTIAL_MASTER_KEY || MARKETPLACE_CODE_KEY`) để không bắt buộc phải cấu hình thêm secret mới khi deploy.
  4. Đưa luôn `seller_id` và `idempotency_key` vào chuỗi ký HMAC (`${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}`) để header `X-Mall-Seller-Id` và `X-Mall-Idempotency-Key` không thể bị sửa trên đường truyền.

### 2.3. Thiếu ánh xạ `seller_products` ↔ `sku` & thiếu cờ tách biệt luồng trong `settleDirectGatewayOrders`
- Bảng [`seller_products`](../schema/d1_prod_schema.sql#L1674) có cột `sku TEXT DEFAULT NULL`, còn [`seller_product_digital_configs`](../schema/d1_prod_schema.sql#L1635) mới chỉ dùng `delivery_mode` (`'INVENTORY' | 'WEBHOOK'`).
- Kế hoạch Đợt 4.5 hiện chưa chỉ rõ:
  1. **Cách phân biệt sản phẩm dùng Remote MCP:** Cần quy định rõ dùng `delivery_mode = 'REMOTE_MCP'` trên `seller_product_digital_configs` (và bắt buộc `seller_products.sku` không rỗng, duy nhất trong phạm vi cùng `seller_id`), tránh xung đột với `AUTO_VAULT` hoặc `WEBHOOK` thường.
  2. **Thứ tự 2 pha CAS + Network trong `settleDirectGatewayOrders`:** Vì không thể gọi `fetch()` mạng (`4.500ms`) bên trong D1 `db.batch()`, bắt buộc khóa đơn bằng CAS (`'PENDING_PAYMENT' -> 'PAID'` kèm trạng thái chờ giao `pending_manual_code = 1`) **trước** khi gọi `mall_provision_item`. Nếu gọi Remote MCP lỗi hoặc `CIRCUIT_OPEN`, đơn vẫn giữ `PAID` an toàn để Seller giao bù hoặc tự retry theo `Idempotency-Key`, tuyệt đối không mất đơn của khách.

### 2.4. Bảo toàn 17 tab Seller Portal (`test_seller_portal_standalone.ts`) & phục vụ tĩnh `/templates/*`
- [`scripts/tests/test_seller_portal_standalone.ts#L156,L189`](../scripts/tests/test_seller_portal_standalone.ts#L156) đang khóa cứng `ALL_SELLER_TABS.length === 17`. Khi làm **Mẫu 7B**, nên đặt giao diện cấu hình Remote MCP lồng vào **tab Tích hợp / Webhooks / API Keys hiện có** (giữ nguyên `17` tab) hoặc cập nhật đồng bộ cả `test_seller_portal_standalone.ts` nếu tách tab mới.
- [`public/_routes.json`](../public/_routes.json) hiện chỉ miễn trừ Worker cho `/assets/*`, `/game_banners/*`, `/data/*`. Nên thêm `"/templates/*"` vào danh sách `exclude` của `public/_routes.json` để file tải `seller-mcp-starter.mjs` được Cloudflare CDN phục vụ thẳng (`0` lượt gọi `_worker.ts`).

### 2.5. Ngăn phình bảng `seller_mcp_call_logs` & chuẩn thứ tự chạy
- Không đặt `UNIQUE(idempotency_key)` trên `seller_mcp_call_logs` (vì khi retry cần ghi được các lần `TIMEOUT`/`HTTP_ERROR` trước lần `SUCCESS`), và bổ sung cơ chế dọn log cũ theo hạn (ví dụ chỉ giữ 30 ngày gần nhất).
- **Thứ tự thực thi:** Đợt 4.5 phụ thuộc cấu trúc `Liveness` (Đợt 4.2) và thuê giờ `expires_at` (Đợt 4.4), nên giữ nguyên lộ trình: **Mẫu 0 (dọn sạch working tree luồng Chịu tải cao) → Chặng 0 → 0.5 → 1 → 2 → 3 → 4.1–4.4 → Đợt 4.5 (Mẫu 7A → 7B)**.
