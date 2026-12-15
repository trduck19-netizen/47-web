# Đánh Giá Bản `MASTER PLAN v4.2` (Hợp Nhất Chặng 0 → Đợt 4.5) Của Gemini

> **Ngày đánh giá:** `13/12/2026`  
> **Đối tượng rà soát:** Bản `MASTER PLAN (v4.2 — Bản Chốt Hoàn Chỉnh Chặng 0 → Chặng 4.5)` hợp nhất toàn bộ lộ trình Harness, Agent-First Web, Chặng 4 và Đợt 4.5 (`Seller Remote MCP` + `seller-mcp-starter.mjs` v2.0).  
> **Kết luận ngắn:** **Đạt ~98% — SẴN SÀNG LƯU THÀNH `docs/MASTER_PLAN_47WEB.md`.** Toàn bộ các chỉnh sửa lớn về bảo mật, chữ ký HMAC 4 thành phần, CAS 2 pha, `delivery_mode = 'REMOTE_MCP'`, giữ 17 tab Seller Portal và Fail-Closed trên Workers đều đã vào khuôn. Chỉ còn **3 lỗi nhỏ** nên chỉnh thêm ngay (chủ yếu bên trong nhánh `SHOP_D1` của file mẫu `seller-mcp-starter.mjs` v2.0 và tham chiếu mục trong Mẫu 7A/7B).

---

## 1. Xác Nhận Các Điểm v4.2 Đã Sửa Chuẩn 100%

- **Tái sử dụng chuẩn lõi sẵn có:** Chọn đúng [`encryptSupplierSecret` / `decryptSupplierSecret`](../functions/services/supplier_connector_service.ts#L120-L157) (`MCP_CREDENTIAL_MASTER_KEY || MARKETPLACE_CODE_KEY`, 1 cột `secret_encrypted`) và [`validateOutboundHttpsUrlWithDns`](../functions/services/supplier_connector_service.ts#L283) kèm siết riêng cổng `443`, chặn `*.pages.dev` / `codegame.shop`.
- **Khớp chặt hợp đồng DB & Seller Portal:**
  - Mở rộng `delivery_mode` trên `seller_product_digital_configs` ([`products/index.ts#L238`](../functions/api/seller/products/index.ts#L238), [`[id].ts#L478`](../functions/api/seller/products/%5Bid%5D.ts#L478)) thêm `'REMOTE_MCP'` và ép `sku` duy nhất theo `seller_id`.
  - Giao dịch 2 pha CAS D1 (`PAID` + `pending_manual_code = 1`) trước rồi mới gọi mạng `mall_provision_item`.
  - Nhúng UI vào tab sẵn có giữ nguyên `ALL_SELLER_TABS.length === 17` ([`test_seller_portal_standalone.ts#L156,L189`](../scripts/tests/test_seller_portal_standalone.ts#L156)) và thêm `"/templates/*"` vào [`public/_routes.json`](../public/_routes.json).
- **Đồng bộ HMAC & Fail-Closed ở v2.0:** Chuỗi ký `${timestamp}.${sellerId}.${idempotencyKey}.${rawBody}` và `mall_verify_endpoint` (`${sellerId}.${challenge}`) khớp 100% giữa bảng hợp đồng và code `seller-mcp-starter.mjs` v2.0.

---

## 2. 3 Điểm Nhỏ Cần Chỉnh Thêm Để Đạt 100%

1. **Hoàn thiện nhánh `env.SHOP_D1` trong `seller-mcp-starter.mjs` v2.0:**
   - **Thiếu hỗ trợ `shop_leases` khi dùng `SHOP_D1`:** Đầu file v2.0 hướng dẫn tạo bảng `shop_leases` và `mall_revoke_item` có xóa từ `shop_leases`, nhưng `mall_provision_item` nhánh `env.SHOP_D1` hiện chỉ `UPDATE shop_codes` mà chưa sinh/ghi bản ghi vào `shop_leases` cho SKU dạng thuê giờ (`DYNAMIC_LEASE`). Cần bổ sung cấu hình/nhánh ghi `shop_leases` trên D1 tương ứng.
   - **Hoàn trả khi thiếu kho giữa chừng (`quantity >= 2`):** Vòng `for (let i = 0; i < quantity; i++)` trên `env.SHOP_D1` hiện `UPDATE shop_codes` từng mã một — nếu khách mua `2` mà chỉ còn `1` mã, mã đầu tiên bị đánh dấu `'SOLD'` trước khi vòng thứ `2` trả lỗi `409`. Cần kiểm tra trước `COUNT(*) >= quantity` hoặc rollback `UPDATE shop_codes SET status = 'IN_STOCK', order_id = NULL WHERE order_id = ? AND ...` khi vòng sau thất bại.
   - **Chi tiết tải file & Node:** Thay `new Function("specifier", ...)` bằng `await import("node:" + "http")` (tránh cảnh báo CSP/static analyzer), và khi cài ở Mẫu 7B nên bổ sung rule `/templates/*` kèm `Content-Disposition: attachment` trong [`public/_headers`](../public/_headers#L57-L60) để trình duyệt tải tệp `.mjs` về máy mượt hơn.

2. **Chỉnh chữ tham chiếu mục trong Mẫu 7A / 7B & lỗi gõ lặp tiêu đề Đợt 4.5:**
   - Mẫu 7A đang ghi *"Đọc `docs/MASTER_PLAN_47WEB.md` (bản v2.0 — Phần I, II, III, IV)"* và Mẫu 7B ghi *"(bản v2.0 — Phần V)"*. Sau khi hợp nhất vào v4.2, nội dung Đợt 4.5 nằm tại **`Phần III — Chặng 4 — Đợt 4.5`** — cần sửa lại tham chiếu này trong Mẫu 7A & 7B để Anti tìm đúng vị trí.
   - Xóa dòng tiêu đề bị lặp ngay dưới `#### Đợt 4.5.` (`Mục Tiêu & 5 Chốt Tích Hợp Sát Mã Nguồn Thực Tế Của 47-Web`) và thêm thẻ ngôn ngữ (`sql`, `javascript`) cho các code block trong Đợt 4.5.

3. **Nhắc lại 2 điểm liên đới ở `billing_service.ts` khi chạy Mẫu 6D (Đợt 4.4):**
   - Bên cạnh 4 dòng `L1346`, `L2123`, `L2126`, `L2184` đã ghi trong Mẫu 6D, khi triển khai vẫn cần sửa đồng bộ [`billing_service.ts#L703`](../functions/services/billing_service.ts#L703) (`params.graceMinutes || 60` + `Math.max(5, ...)`), [`L1325`](../functions/services/billing_service.ts#L1325) (`runBillingSweep`), và bổ sung cầu nối gia hạn kỳ #2+ cho `X402_DIRECT` ([`L785`](../functions/services/billing_service.ts#L785) hiện mới có SePay).

---

## 3. Kết Luận Hành Động

- **File v4.2 này đã chuẩn để lưu thành `docs/MASTER_PLAN_47WEB.md`** (chỉ cần sửa nhanh tham chiếu `Phần III — Chặng 4 — Đợt 4.5` trong Mẫu 7A/7B và xóa dòng lặp tiêu đề là dùng ngay, còn phần `shop_leases` + rollback trên `SHOP_D1` của `seller-mcp-starter.mjs` có thể bổ sung lúc viết Mẫu 7B hoặc sửa luôn ngay lúc lưu file).
- Bước chạy thực tế vẫn bắt đầu từ **Mẫu 0** (chốt sạch working tree luồng Chịu tải cao hiện có).
