# Đánh Giá Cuối Chặng 7 (`v1.3 Final Gold Master`): Đã Vá Sạch Toàn Bộ Lỗi Chí Mạng — Sẵn Sàng Lưu (`READY TO SAVE`)

- **Ngày đối chiếu:** `14/12/2026` (trên `HEAD 313312db` của `trduck19-netizen/47-web`)
- **Phán quyết:** **ĐẠT CHUẨN GOLD MASTER (`READY TO SAVE`)** — Không còn lỗi chí mạng hay mâu thuẫn kiến trúc nào với mã nguồn thật `313312db`. Cả **Pha A (`Mẫu 10A–10B`, chạy độc lập ngay)** lẫn **Pha B (`Mẫu 10C–10E`, chạy sau Chặng 0–5)** đều khớp chính xác tên bảng, cột, hàm, đường dẫn điều tuyến và bất biến `Platform Wallet OFF`.

---

## 1. Xác Nhận 4 Điểm Vá Đã Khớp 100% Từ Vòng `v1.2 → v1.3`

1. **Đợt 7.2 (`Mẫu 10A`):** Đã thêm chặn trực tiếp `if (storeAuth.authType === 'STORE_API_KEY')` (`403 INTERACTIVE_SESSION_REQUIRED`) cho `PUT /api/seller/(momo|crypto|alipay)` & `store_api_service.ts` để an toàn ngay cả khi chạy Pha A trước Chặng 1.3; giữ chuẩn `sellers.name`, `ALLOWED_SCAM_ID_TYPES` (`L17`), và miễn trừ `/trust-badge.svg` ở `public/sw.js#L95`.
2. **Đợt 7.3 (`Mẫu 10B`):** Đã đảo chuẩn điểm nối `bounty_quote_token` sang **`functions/api/seller-orders/multi.ts`** (cổng thanh toán trực tiếp Non-Custodial thật khi `Platform Wallet OFF`, chỉ nhận giỏ `1` món `quantity === 1`) và sửa đúng đường dẫn **`functions/api/seller-orders/multi/[id]/pay-core.ts`**.
3. **Đợt 7.1 (`Mẫu 10C`):** Đã chỉ định đặt `PUT /api/seller/products/:id/trial-preview` phía trước nhánh `:id` trong `functions/routes/seller_portal_routes.ts` và tách sạch không tham chiếu sớm cột `r2_used_bytes` của Đợt 7.5.
4. **Đợt 7.5 (`Mẫu 10E`):** Đã sửa đúng tên hàm thật **`previewAdVoucher`** (`functions/services/sponsored_slots_service.ts#L1710`, gọi tại `L1910`, câu CAS `L1988–1997`) và chốt voucher gói `PRO` ở mức **`discount_pct = 100`** (`finalCore === 0` đi qua mượt [`prepareAtomicDebitParts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/sponsored_slots_service.ts#L909) khi `Platform Wallet OFF`).

---

## 2. 2 Ghi Chú Triển Khai Nhỏ Cho Anti Khi Chạy Code (Không Phải Lỗi Thiết Kế)

| Đợt | Điểm tham chiếu trong code thật | Lưu ý tinh gọn khi triển khai |
| :--- | :--- | :--- |
| **Đợt 7.3** (`Mẫu 10B`) | [`expireMatchedPendingOrders`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/seller_gateway_shared.ts#L760-L764) | Hàm `expireMatchedPendingOrders` thực chất lặp gọi **`checkAndExpireSellerOrdersD1`** (`functions/services/d1_service.ts`). Anti nên đặt hook hoàn trạng thái `MATCHED → OPEN` ngay bên trong `checkAndExpireSellerOrdersD1` để tự động bao phủ cả trường hợp đơn SePay/cron tự hết hạn mà không qua MoMo/Crypto/Alipay. |
| **Đợt 7.5** (`Mẫu 10E`) | [`functions/api/sponsored/_router.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/sponsored/_router.ts#L189) (`L189`, `L371`) | Ngoài `sponsored_slots_service.ts#L1910`, hàm `previewAdVoucher` còn được gọi tại `functions/api/sponsored/_router.ts` (`L189`, `L371`). Khi thêm `sellerId` vào `previewAdVoucher`, giữ dạng **tham số tùy chọn thứ 5 (`sellerId?: string | null`)** và truyền thêm `sellerId` tại `_router.ts` (`L189`, `L371`) để khớp TypeScript và chặn preview voucher của shop khác qua API preview. |
