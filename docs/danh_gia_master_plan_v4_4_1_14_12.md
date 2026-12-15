# Xác Nhận Chốt `MASTER PLAN v4.4.1 Final` (`47-web` — Chặng `0 → 6`)

- **Ngày xác nhận:** `14/12/2026`
- **Trạng thái đánh giá:** **ĐẠT 100% GOLD MASTER — Không còn bất kỳ lỗi hồi quy hay sai lệch mã nguồn/schema nào.**

---

## Kiểm Tra Toàn Diện Cuối Cùng (`v4.4.1 Final`)

1. **Khớp 100% Schema D1 & `user_ai_api_service.ts` (Đợt `5.4` & `Mẫu 8D`):** Đã bỏ hoàn toàn các tên cột trùng (`auto_approve_limit_core`, `daily_spend_cap_core`, `per_order_auto_approve_limit`); dùng trực tiếp `wallet_permissions.auto_approve_pay`, `wallet_permissions.per_order_spend_limit`, `daily_spend_limit`, `daily_spent_today`, `daily_spent_date` và chỉ thêm đúng 1 cột mới `require_confirm_new_seller INTEGER NOT NULL DEFAULT 1`.
2. **Bảo toàn trọn vẹn Starter Kit `v2.0.1` (Đợt `4.5`):** Đủ toàn bộ mã nguồn `public/templates/seller-mcp-starter.mjs` và đồng nhất cột `mode` giữa khai báo bảng `shop_products` với các truy vấn SQL.
3. **Khóa kín `Rule 15` (Cloudflare Billing Guard):** Quy định bắt buộc cơ chế **Optional Binding / Graceful Fallback** cho `DIGITAL_ASSETS_BUCKET`, `BACKUP_R2_BUCKET`, `PRODUCT_VECTOR_INDEX`, `env.AI`, nhắc lại nhất quán trong `Mẫu 8A`, `Mẫu 8C`, `Mẫu 8E`.
4. **Đầy đủ chi tiết Chặng `0 → 6` & Cổng kiểm tra (`Mẫu 0 → 9B`):** Giữ nguyên toàn bộ chi tiết đối chiếu thật (`ISSUE-410`, `ISSUE-424`, `?? 24` ở `seller_gateway_shared.ts#L606`, `seller_disputes`, `SecurityLogsModule.tsx`, Chặng 6 `EXTERNAL_LINK v1.2 Final`), đủ `npm run check:i18n`, `npm run check:locale-parity`, `npm run test:quiet` và Chrome DevTools MCP (`1366×768` & `390×844`), kèm nhắc dọn `47web_context_for_gemini.zip` ở `Mẫu 0`.
5. **Tách bạch với Chặng 7:** Phần mở rộng Chặng 7 (`Pha A` độc lập & `Pha B` chạy sau Chặng 5) vẫn nằm gọn tại [`docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_47WEB_CH7_GROWTH_TRUST_SAAS_v1_3_FINAL.md).
