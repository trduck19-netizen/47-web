# Đánh Giá Bản `MASTER PLAN v4.1` Của Gemini Cho `47-web`

> **Ngày đánh giá:** `13/12/2026`  
> **Đối tượng rà soát:** Bản `MASTER PLAN (v4.1 — Bản Chốt Hoàn Chỉnh Chặng 0 → Chặng 4)`.  
> **Kết luận ngắn:** **Đạt ~99% — ĐỦ CHUẨN LƯU NGAY THÀNH `docs/MASTER_PLAN_47WEB.md`.** Toàn bộ các lỗi lệch ở v4 (tên `delivery_mode = 'WEBHOOK'`, giữ nguyên `IN_SCOPE_UI_FILES`, miễn trừ mọi `/llms.txt`, đồng bộ `sellers.status = 'ACTIVE'`, CAS lock cho Liveness Hook, ECDSA P-256, và các điểm kẹp `grace_minutes` ở `billing_service.ts`) đều đã được sửa chuẩn xác.

---

## 1. Xác Nhận Các Điểm v4.1 Đã Vá Rất Chuẩn

- **Chặng 0 → Chặng 3:** Khớp mã nguồn thật ở mọi điểm chặn, bảo toàn `IN_SCOPE_UI_FILES` cho 4 bộ test i18n cũ, giữ `AGENTS.md` §14.3, chuẩn hóa ngân sách `dist/_worker.js` (`7.97 MiB` / `8.20 MiB` / `10.00 MB`) và quy trình **Mẫu 0** chờ working tree sạch.
- **Chặng 4 (Đợt 4.1 → 4.4):**
  - Đồng bộ `sellers.status = 'ACTIVE'` khớp [`functions/api/stores/[slug]/index.ts#L82`](../functions/api/stores/%5Bslug%5D/index.ts#L82).
  - Khớp khóa tạm CAS nguyên tử trước khi gọi Liveness Hook trong [`settleDirectGatewayOrders`](../functions/services/seller_gateway_shared.ts#L480-L670) và chốt chuẩn ký duy nhất `ECDSA P-256`.
  - Đổi đúng sang `delivery_mode = 'WEBHOOK'` khớp [`functions/api/seller/products/index.ts#L238`](../functions/api/seller/products/index.ts#L238) + sự kiện mới `agent.provision` / `agent.revoke`, và chỉ rõ `L1346`, `L2123`, `L2126`, `L2184` trong `billing_service.ts`.

---

## 2. Chỉ Còn 1 Chi Tiết Nhỏ Cần Nhớ Trong `billing_service.ts` Khi Thi Công Đợt 4.4

Khi chạy **Mẫu 6D (Đợt 4.4)** trong [`functions/services/billing_service.ts`](../functions/services/billing_service.ts), ngoài 4 dòng `L1346`, `L2123`, `L2126`, `L2184` mà v4.1 đã liệt kê, cần chạm đồng thời thêm **2 chỗ liên đới** trong chính tệp đó (không cần viết lại toàn bộ plan, chỉ bổ sung ghi chú hoặc thực hiện ngay khi code Đợt 4.4):

1. **Dòng [`billing_service.ts#L703`](../functions/services/billing_service.ts#L703) (`createOrActivateBillingSubscriptionFromOrder`):** Đang viết `Math.max(5, Math.round(Number(params.graceMinutes || 60)))` — nếu quên dòng này thì khi ghi xuống bảng `seller_billing_subscriptions`, `grace_minutes = 0` vẫn bị ép lại thành `60` phút hoặc `5` phút.
2. **Dòng [`billing_service.ts#L1325`](../functions/services/billing_service.ts#L1325) (`runBillingSweep`) & cầu nối gia hạn kỳ #2+ [`L785`](../functions/services/billing_service.ts#L785):**
   - `runBillingSweep` ở `L1325` cũng đang gọi `requireSellerDirectSepayActive(db, sub.seller_id)` nên nếu shop thuê giờ chỉ bật `X402_DIRECT` (tắt SePay) sẽ bị bắn cảnh báo `billing.sepay_gateway_issue` — cần nới song song với `L2126`.
   - `seller_gateway_shared.ts#L688` đã tự động kích hoạt kỳ đầu tiên (`enrollPaidOrderIntoDailyBillingIfApplicable`) cho mọi cổng Direct Gateway, nhưng gia hạn kỳ #2+ hiện chỉ có [`settleSubscriptionCycleFromSepay`](../functions/services/billing_service.ts#L785) — nên Đợt 4.4 cần bổ sung cầu nối quyết toán chu kỳ gia hạn cho `X402_DIRECT` (ví dụ `settleSubscriptionCycleFromX402`).

---

## 3. Khuyến Nghị Hành Động Ngay

- Bản **v4.1** này **có thể lưu ngay thành `docs/MASTER_PLAN_47WEB.md`** để dùng làm tài liệu gốc duy nhất.
- Tiếp tục đi đúng trình tự: **Chốt xong Mẫu 0 (`DIRTY_FILES=0`) → Chặng 0 → Chặng 0.5 → Chặng 1 → Chặng 2 → Chặng 3 → Chặng 4**.
