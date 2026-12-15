# Đánh Giá Bản `MASTER PLAN v4` (Thêm Chặng 4 Đi Tắt Đón Đầu) Của Gemini

> **Ngày đánh giá:** `13/12/2026`  
> **Đối tượng rà soát:** Bản `MASTER PLAN (v4 — Gold Master + Chặng 4 Đi Tắt Đón Đầu)` (giữ nguyên Chặng 0–3 từ v3 và bổ sung Chặng 4 gồm 4 mũi 4.1 → 4.4).  
> **Kết luận ngắn:** **Ý tưởng Chặng 4 rất sắc bén, đúng hướng thương mại cho AI Agent và tiết kiệm chi phí hạ tầng (`0` Durable Objects, tái dùng `digital_offer_service.ts` & `supplier_fulfillment_webhooks`).** Phần Chặng 0–3 đạt chuẩn thi công, còn riêng **Chặng 4 cần sửa 4 điểm lệch kỹ thuật đã soi thấy trong mã nguồn thật** (đặc biệt ở `billing_service.ts` và tên trường `delivery_mode`) trước khi chạy Mẫu 6A–6D.

---

## 1. Đánh Giá Chiến Lược Cho 4 Mũi Chặng 4

- **Rất mạnh về sản phẩm & chi phí:**
  - **Đợt 4.3 (`Standing Sealed-Floor Auto-RFQ < 50ms`):** Chọn mô hình giá sàn ngầm định sẵn + khớp lệnh Vickrey tái dùng [`digital_offer_service.ts`](../functions/services/digital_offer_service.ts) (`digital_catalog_items`, `digital_offer_links`, `source_inventory_key`, `is_reseller_mirror`) là quyết định cực thông minh — tránh được cả bão polling D1 (do [`realtime-events.ts#L32`](../functions/api/realtime-events.ts#L32) đang cache CDN `s-maxage=10`) lẫn chi phí Durable Objects theo Rule 15.
  - **Đợt 4.1 (`Per-Shop MCP`):** Khớp đúng bảng `sellers` hiện có (`pinned_notice`, `fraud_banned`, `description`, `is_vacation`, `deleted_at` tại [`functions/api/stores/[slug]/index.ts#L58-L71`](../functions/api/stores/%5Bslug%5D/index.ts#L58-L71)).
  - **Đợt 4.2 (`Liveness Hook` & Biên lai ký số):** Bảng `seller_codes` ([`schema/d1_prod_schema.sql#L1348-L1363`](../schema/d1_prod_schema.sql#L1348-L1363)) **không** bị khóa `CHECK` trên `status` và đã có sẵn cột `recalled_at`, nên trạng thái `'RECALLED'` tương thích schema thật 100%.

---

## 2. 4 Điểm Lệch Kỹ Thuật Cần Vá Ở Chặng 4 (Đã Đối Chiếu Mã Nguồn Thật)

| # | Đợt | Thực tế trong mã nguồn | Vấn đề nếu chạy theo đúng câu chữ v4 | Cách sửa gọn |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Đợt 4.4 (`delivery_mode` & `provision/revoke`)** | Quét toàn bộ `functions/` có `0` kết quả `'WEBHOOK_PROVISION'` và chưa có luồng test `"provision" + "revoke"`. Giá trị thực tế trong [`functions/api/seller/products/index.ts#L238`](../functions/api/seller/products/index.ts#L238) và [`[id].ts#L478`](../functions/api/seller/products/%5Bid%5D.ts#L478) là **`'WEBHOOK'`** (kết hợp `INVENTORY` / `MANUAL_SERVICE`), còn [`billing_service.ts`](../functions/services/billing_service.ts) hiện dùng các sự kiện `billing.*` (`billing.payment_verified`, `billing.cycle_overdue_cut_required`, `billing.service_resumed`). | Yêu cầu bắt buộc `delivery_mode = 'WEBHOOK_PROVISION'` sẽ lệch hợp đồng DB/API sản phẩm hiện có và hiểu nhầm là đã có sẵn webhook `provision`/`revoke`. | Đổi điều kiện sang `delivery_mode = 'WEBHOOK'` và định nghĩa mới 2 sự kiện webhook HMAC rõ ràng (ví dụ `agent.provision` và `agent.revoke`) trên [`supplier_connector_service.ts`](../functions/services/supplier_connector_service.ts). |
| **2** | **Đợt 4.4 (`billing_grace_minutes = 0` & khóa SePay)** | [`billing_service.ts#L2123`](../functions/services/billing_service.ts#L2123) viết `Math.max(5, Math.min(4320, Math.round(Number(rawGrace \|\| 60))))`; dòng [`L1346`](../functions/services/billing_service.ts#L1346) và [`L2184`](../functions/services/billing_service.ts#L2184) cũng dùng `\|\| 60` + `Math.max(5, ...)`. Ngoài ra [`L2125-L2129`](../functions/services/billing_service.ts#L2125-L2129) ép kiểm `requireSellerDirectSepayActive` cho mọi sản phẩm `mode !== 'ONE_TIME'`. | Truyền `billing_grace_minutes = 0` sẽ bị `0 \|\| 60` biến ngược thành **`60` phút** (hoặc kẹp **`5` phút**)! Và shop chỉ bật `X402_DIRECT` không có Direct SePay sẽ bị chặn `DIRECT_SEPAY_REQUIRED_FOR_DAILY_BILLING` ngay lúc tạo gói thuê theo giờ. | Bắt buộc sửa cả 3 điểm trong `billing_service.ts` (`L1346`, `L2123`, `L2184`): dùng `?? 60`, cho phép `graceMinutes = 0` riêng cho `PREPAID_CYCLE` theo giờ (`intervalHours < 24`), và nới `L2126` cho phép thay thế bằng cổng `X402_DIRECT` đang hoạt động. |
| **3** | **Đợt 4.1 (`sellers.status` & Geo-IP `/stores/:slug/llms.txt`)** | [`functions/api/stores/[slug]/index.ts#L82`](../functions/api/stores/%5Bslug%5D/index.ts#L82) và [`products/index.ts#L153`](../functions/api/products/index.ts#L153) dùng `sellers.status` là `'ACTIVE'` / `'TRIAL'` (`'APPROVED'` là trạng thái của `seller_products`, không phải luồng chính của `stores/[slug]`). | Nếu mở MCP cho `status IN ('ACTIVE','APPROVED')`, một shop mang status `'APPROVED'` sẽ vào được `/api/mcp/stores/:slug` trong khi `/api/stores/:slug` đang trả `403`. Đồng thời `/stores/:slug/llms.txt` nếu quên miễn trừ ở `resolveEdgeGeoLanguageRedirect` sẽ bị dính `302` theo IP. | Thống nhất lọc `sellers.status = 'ACTIVE'` (loại `'TRIAL'`, `'DORMANT'`, `'EXPIRED'`) và miễn trừ mọi đường dẫn kết thúc bằng `/llms.txt` khỏi Geo-IP redirect ở `_worker.ts` L2716. |
| **4** | **Đợt 4.2 (Tranh chấp mã lúc gọi Liveness Hook & ECDSA)** | Trong [`settleDirectGatewayOrders`](../functions/services/seller_gateway_shared.ts#L508), nhánh affiliate lấy thẳng mã `status = 'IN_STOCK'` rồi mới chạy `runOrderBatch()` (`L659`) để đổi sang `'SOLD'`. | Nếu gọi Liveness Hook (`1.5s–4.5s`) khi mã mới chỉ là `'IN_STOCK'` (chưa khóa trước), 2 đơn song song có thể bốc trùng 1 mã để probe; và Web Crypto trên Worker/Node ổn định nhất với **ECDSA P-256** (nên chốt duy nhất 1 chuẩn thay vì ghi cả `ECDSA P-256 / Ed25519`). | Chỉ probe sau khi khóa tạm mã bằng CAS nguyên tử (`'RESERVED'`/`'CHECKING'` gắn `order_id`), và chốt duy nhất chuẩn ký **`ECDSA P-256`** (SHA-256) như Mẫu 6B. |

---

## 3. Chốt Tổng Thể Lộ Trình Trước Khi Giao Việc

- **Chặng 0 → Chặng 3:** Đã đạt chuẩn (nhớ giữ lại mảng + `module.exports` của `IN_SCOPE_UI_FILES` trong `scripts/check-hardcoded-i18n.cjs` để 4 test cũ không gãy).
- **Chặng 4:** Chỉ cần cập nhật 4 chỉnh sửa trong Bảng Mục 2 vào phần Chặng 4 & Mẫu 6A–6D rồi lưu trọn bộ v4 thành `docs/MASTER_PLAN_47WEB.md`.
- **Trạng thái bắt đầu:** Chạy **Mẫu 0** trước để khóa sổ sạch working tree hiện tại (`DIRTY_FILES=0`), sau đó đi tuần tự từng chặng.
