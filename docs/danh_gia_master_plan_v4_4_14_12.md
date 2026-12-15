# Đánh Giá Bản Kế Hoạch `MASTER PLAN v4.4 Final` (`47-web`)

- **Ngày đối chiếu:** `14/12/2026`
- **Tài liệu đối chiếu:** Bản `v4.4 Final` người dùng vừa gửi so với [`docs/MASTER_PLAN_47WEB.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/MASTER_PLAN_47WEB.md) (`v4.3 Gold Master`), [`docs/PLAN_CH6_EXTERNAL_LINKS.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/PLAN_CH6_EXTERNAL_LINKS.md) (`v1.2 Final`), [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/ke_hoach_chiu_tai_cao_47web_13_12.md), [`schema/d1_prod_schema.sql`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/schema/d1_prod_schema.sql), [`functions/api/admin/security-logs/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/security-logs/index.ts) và [`src/admin/modules/SecurityLogsModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/SecurityLogsModule.tsx).

---

## Kết Luận Nhanh: Chưa Nên Đè Thẳng Lên `docs/MASTER_PLAN_47WEB.md` (`v4.3`)

Bản `v4.4 Final` làm tốt phần hợp nhất **Chặng 6 (`EXTERNAL_LINK v1.2 Final`)** và bổ sung chi tiết **Đợt 1.3** về lệch `snake_case` ↔ `camelCase` của `SecurityLogsModule.tsx`, **nhưng lại vô tình làm tụt lùi và tái phát một số lỗi đã được vá ở bản `v4.3 Gold Master`**.

---

## 1. Các Điểm Tốt Mới Trong `v4.4 Final` (Nên Giữ Lại)

1. **Hợp nhất trọn bộ Chặng 6 (`6.1 → 6.3` + `Mẫu 9A`, `Mẫu 9B`)** vào cùng Master Plan, giữ gần như đầy đủ toàn bộ các chốt kỹ thuật của `PLAN_CH6_EXTERNAL_LINKS.md` `v1.2 Final` (`ISSUE-410`, `ISSUE-424`, guard `isPepperSaltConfigured`, 2 câu query `loadAllStoreProductsD1`, `snake_case` trong `dataService.ts`, prefills ở `SellerProductEditorModal.tsx`, khóa 6 cửa giao dịch, `/api/out/:productId` lọc bot prefetch).
2. **Làm rõ hơn Đợt 1.3 (`SecurityLogsModule.tsx`):** Chỉ rõ file API [`functions/api/admin/security-logs/index.ts`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/functions/api/admin/security-logs/index.ts#L38) (`L38`, `L119–130`) trả `snake_case`, còn [`src/admin/modules/SecurityLogsModule.tsx`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/src/admin/modules/SecurityLogsModule.tsx#L58) đọc `camelCase`.
3. **Cập nhật nhẹ Chặng 2 (`get_product_details`):** Ghi chú hỗ trợ trả metadata `EXTERNAL_LINK` để Chặng 2 và Chặng 6 khớp nhau.

---

## 2. 5 Điểm Hồi Quy / Thiếu Sót Nghiêm Trọng So Với `v4.3 Gold Master`

### Lỗi 1 (Nặng nhất — Hồi quy Schema D1 ở Đợt 5.4 & `Mẫu 8D`)
- **Trong `v4.4`:** Yêu cầu *"mở `auto_approve_limit_core`, `daily_spend_cap_core`, `require_confirm_new_seller` trên `user_ai_api_keys`"*.
- **Đối chiếu schema thật ([`schema/d1_prod_schema.sql#L2387-2410`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/schema/d1_prod_schema.sql#L2387-L2410)):** Bảng `user_ai_api_keys` **đã có sẵn** `wallet_permissions`, `daily_spend_limit`, `daily_spent_today`, `daily_spent_date`.
- **Hệ quả:** Chính lỗi tạo 2 cột trùng này đã được bắt và khóa cấm ở `v4.3` (`MASTER_PLAN_47WEB.md#L931`, `#L1101`). Ngoài ra `Mẫu 8D` ở `v4.4` còn làm rơi mất chi tiết `resolveUserAiEndpointPolicy` (`L165–180`), cộng dồn `daily_spent_today` cho đơn trực tiếp (`Platform Wallet OFF`), ngưỡng sửa hàng loạt `> 20` sp/phút và bước kiểm chứng Chrome DevTools MCP.

### Lỗi 2: Xóa Mất Toàn Bộ Code Mẫu `public/templates/seller-mcp-starter.mjs` (`v2.0.1`)
- Trong `v4.3` (`MASTER_PLAN_47WEB.md#L196–883`) đã nhúng sẵn mã nguồn hoàn chỉnh của `seller-mcp-starter.mjs` `v2.0.1` (đủ `shop_products`, `shop_leases`, rollback atomic khi `quantity >= 2`, `import("node:" + name)`).
- Bản `v4.4` cắt bỏ phần code này đi, nhưng **`Mẫu 7B`** vẫn viết *"Đặt file mẫu `v2.0.1` tại `public/templates/seller-mcp-starter.mjs`"*. Nếu đè `v4.4` lên `v4.3`, khi chạy `Mẫu 7B` sẽ không còn file mẫu gốc để đặt vào `public/templates/`.

### Lỗi 3: Làm Rơi Ràng Buộc **Rule 15 (Billing Cloudflare)**
- `v4.3` nêu rõ Rule 15 trong `Quy Tắc #3` và nhắc lại ngay trong `Mẫu 8A` (`R2_FILE`), `Mẫu 8C` (`Workers AI` + `Vectorize`), `Mẫu 8E` (`BACKUP_R2_BUCKET`).
- `v4.4` bỏ hẳn mục Rule 15 khỏi `Quy Tắc Bắt Buộc` và bỏ khỏi `Mẫu 8A, 8C, 8E` — dễ khiến AI gắn binding trả phí/cần kích hoạt Billing trên `wrangler.toml`/Production mà chưa hỏi xác nhận chủ dự án.

### Lỗi 4: Rút Gọn Quá Mức Chặng 5 (`5.1`, `5.2`, `5.3`, `5.5`) & Làm Rơi Các Cổng Kiểm Tra Trong `Mẫu`
- **Đợt 5.2 & `Mẫu 8B`:** Mất công thức bảo toàn `warranty_hours = 0` (`?? 24` thay vì `|| 48` ở `seller_gateway_shared.ts#L606`), mất tên cột `evidence_json`, `sla_breached_at`, mất quy tắc *"Non-Custodial không tự trừ ví sàn"* và 2 nút xử lý nhanh của Seller (*Đổi mã/tệp mới*, *Xác nhận đã hoàn tiền trực tiếp*).
- **Đợt 5.3 & `Mẫu 8C`:** Mất `topK: 24`, nhánh `deleteByIds` khi `fraud_banned = 1` / hết hàng dài hạn, và UI *"Top nhu cầu khách tìm chưa có hàng"* trên Seller Portal & Admin.
- **Đợt 5.5 & `Mẫu 8E`:** Mất ghi chú không gọi bảng giả `order_disputes`, cửa sổ 90 ngày `security_logs`, phân trang `500` dòng/lượt, chạy tách theo `?table=<name>` tránh trần subrequest, và khóa `BACKUP_ENCRYPTION_KEY || MARKETPLACE_CODE_KEY`.
- **Rơi lệnh kiểm chứng trong nhiều `Mẫu`:** `Mẫu 3` (sửa `SecurityLogsModule.tsx` đang có tiếng Việt cứng không chỉ ở `L59–130` mà cả `L53–170+`), `Mẫu 5`, `Mẫu 8A–8E`, `Mẫu 9B` bị thiếu `npm run check:i18n`, `npm run check:locale-parity` (`6` locales) hoặc thiếu Chrome DevTools MCP (`Mẫu 8A, 8C, 8D`).

### Lỗi 5: `Mẫu 0` Chung Chung, Chưa Neo Vào Luồng Chịu Tải Cao Đang Dang Dở
- Working tree hiện tại vẫn còn các tệp đang sửa dở của Pha 1 [`docs/ke_hoach_chiu_tai_cao_47web_13_12.md`](file:///c:/4%20Antigravity%20all/47%20web%20da%20nganh/docs/ke_hoach_chiu_tai_cao_47web_13_12.md) (`_worker.ts`, `sync-lite.ts`, `cache_service.ts`, `d1_read_replica_service.ts`...), nên `Mẫu 0` của `v4.3` neo chính xác hơn câu *"các tệp đang sửa dở (nếu có)"* của `v4.4`.

---

## 3. Khuyến Nghị Xử Lý Chuẩn Nhất

- **Giữ bản `v4.3 Gold Master` làm nền** (hoặc dùng chính `v4.3` ghép thêm Chặng 6 `v1.2 Final` + đoạn chi tiết `SecurityLogsModule` ở Đợt 1.3 từ `v4.4`) để nâng thành bản **`v4.4 Gold Master` sạch 100%**, không làm mất:
  1. Đợt `5.4` chuẩn (`KHÔNG tạo auto_approve_limit_core / daily_spend_cap_core`).
  2. Code gốc `seller-mcp-starter.mjs v2.0.1`.
  3. Quy tắc **Rule 15** trong `Quy Tắc Bắt Buộc` + `Mẫu 8A, 8C, 8E`.
  4. Toàn bộ chi tiết kỹ thuật `5.1–5.5` + đủ lệnh `check:i18n`, `check:locale-parity`, Chrome DevTools MCP ở các `Mẫu`.
