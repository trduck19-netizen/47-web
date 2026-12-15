# Đánh Giá Bản `MASTER PLAN v4.4 Gold Master` (`47-web`)

- **Ngày đối chiếu:** `14/12/2026`
- **Kết luận:** **ĐẠT CHUẨN 99.5% — Sẵn sàng lưu làm `docs/MASTER_PLAN_47WEB.md`** (chỉ cần chỉnh đúng **1 chi tiết nhỏ** ở Đợt `5.4` & `Mẫu 8D` cho khớp 100% [`functions/services/user_ai_api_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/user_ai_api_service.ts#L31-L60)).

---

## 1. Tất Cả 5 Lỗi Của Bản Nháp Trước Đã Được Khắc Phục Đầy Đủ

1. **Rule 15 (Cloudflare Billing Guard):** Đã khóa chặt trong Quy tắc #3 (bắt buộc **Optional Binding / Graceful Fallback** cho `DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `PRODUCT_VECTOR_INDEX`, `AI`, cấm bật dịch vụ/binding trả phí lên Production khi chưa có xác nhận) và nhắc rõ lại trong `Mẫu 8A`, `Mẫu 8C`, `Mẫu 8E`.
2. **Đợt 4.5 Starter Kit `v2.0.1`:** Đã khôi phục nguyên vẹn toàn bộ mã nguồn `public/templates/seller-mcp-starter.mjs` (`v2.0.1`, đồng nhất tên cột `mode` giữa comment `CREATE TABLE` và các truy vấn `SELECT mode` trên `shop_products`).
3. **Chi tiết Chặng 5 (`5.1`, `5.2`, `5.3`, `5.5`):** Đã phục hồi trọn vẹn `?? 24` giữ `warranty_hours = 0` (`seller_gateway_shared.ts#L606`), `evidence_json` / `sla_breached_at`, `topK: 24`, xóa vector khi `fraud_banned = 1` / `SUSPENDED`, phân trang `500` dòng/lượt, `?table=<name>`, `seller_disputes` (cấm `order_disputes`), cửa sổ 90 ngày `security_logs` và `BACKUP_ENCRYPTION_KEY || MARKETPLACE_CODE_KEY`.
4. **Đợt 1.3 & Bộ cổng kiểm tra đa ngôn ngữ / UI:** Đã phủ đủ `SecurityLogsModule.tsx` (`L53–L170+`, `snake_case → camelCase`), bổ sung đầy đủ `npm run check:i18n`, `npm run check:locale-parity` (`6` locales) và Chrome DevTools MCP (`1366×768` & `390×844`) trong `Mẫu 3`, `Mẫu 5`, `Mẫu 7B`, `Mẫu 8A–8E`, `Mẫu 9B`.
5. **Chặng 6 (`EXTERNAL_LINK` `v1.2 Final`) & `Mẫu 0`:** Hợp nhất trọn vẹn Chặng 6 (`6.1–6.3`, `Mẫu 9A`, `9B`) và neo đúng `Mẫu 0` vào luồng chịu tải cao [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/ke_hoach_chiu_tai_cao_47web_13_12.md) đang có trong working tree.

---

## 2. Đúng 1 Điểm Nhỏ Cần Chỉnh Ở Đợt `5.4` & `Mẫu 8D`

- **Trong bản `v4.4 Gold Master` hiện tại (Đợt `5.4` & `Mẫu 8D`):** Viết *"chỉ bổ sung cấu hình còn thiếu như `per_order_auto_approve_limit` / `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1`"*.
- **Đối chiếu mã nguồn thật ([`functions/services/user_ai_api_service.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/services/user_ai_api_service.ts#L31-L60), `L734, L752`):** Bảng `user_ai_api_keys` (`wallet_permissions` JSON) **đã có sẵn** cả **`wallet_permissions.auto_approve_pay`** (`L31, L55, L734`) lẫn **`wallet_permissions.per_order_spend_limit`** (`L36, L52, L60, L752`)!
- **Chỉnh gọn 1 dòng:** Bỏ `per_order_auto_approve_limit`, giữ nguyên **chỉ thêm cột `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1`** và dùng thẳng `wallet_permissions.auto_approve_pay` + `wallet_permissions.per_order_spend_limit` sẵn có (cộng dồn `daily_spent_today` theo `daily_spent_date` cho cả đơn trực tiếp Non-Custodial).
- **Lưu ý thực thi `Mẫu 0`:** Working tree hiện có tệp tạm `47web_context_for_gemini.zip` — khi chạy `Mẫu 0`, nhớ xóa hoặc loại trừ tệp `.zip` này, không commit lên Git.
