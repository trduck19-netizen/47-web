---
trigger: model_decision
description: Quy chuẩn bắt buộc khi viết SQL Cloudflare D1, sử dụng db.batch(), xử lý race condition / lease_owner_token, viết migration hoặc viết unit test node:sqlite trên dự án Universal Mall (47webdanganh).
---

# Quy Chuẩn Chuyên Đề 1: Schema D1 Thật, Giao Dịch Nguyên Tử `db.batch()` & Chống Đua Tranh

### 1. Nguồn Chân Lý Duy Nhất Cho Schema (`schema/d1_prod_schema.sql`)
- Tuyệt đối không tự gõ `CREATE TABLE` giả định trong test khi chưa đối chiếu [`schema/d1_prod_schema.sql`](../../schema/d1_prod_schema.sql) (nạp qua helper `scripts/lib/d1-schema-test-helper.mjs`).
- **Danh mục tên bảng/cột thật hay bị nhầm trên D1 `47webdanganh`**:
  - **Nhật ký kiểm toán**: Bảng thật trên D1 live là **`security_logs`** (KHÔNG tồn tại bảng `admin_audit_logs` trên D1 live).
  - **`sellers`**: Dùng `owner_member_id`, `name`, `slug`, `reputation_score`, `suspended_from_status` (KHÔNG có `member_id`, `shop_name`, `trust_score`, `scam_risk_level`). Mức rủi ro nằm ở bảng riêng `shop_risk_assessments.risk_tier`.
  - **`seller_products`**: Dùng `name`, `cover_url`, `status IN ('APPROVED', 'ACTIVE')`, `is_paused`; tồn kho thực tế của gói `AUTO_VAULT` đếm từ `seller_codes WHERE status = 'IN_STOCK' AND deleted_at IS NULL` (không chỉ đọc `stock_quantity`).
  - **`wallet_transactions`**: Dùng `member_id`, `member_email`, `balance_before`, `balance_after`, `description` (KHÔNG có `user_id` hay `note`).
  - **`seller_vouchers`**: Dùng `target_product_ids_json` (KHÔNG phải `applicable_product_ids_json`).
  - **`digital_bundle_campaigns`**: Dùng `discount_type`, `discount_value` (KHÔNG có `bundle_price_core`).
  - **`sponsored_campaigns`**: Dùng `zone_id`, `purchase_mode`, `daily_rate_core`, `total_paid_core`.
  - **`chat_messages`**: Dùng `sender_member_id`, `sender_display_name`.

### 2. Rào Vào/Ra Nguyên Tử Độc Lập Schema Trong `db.batch()`
- Một câu `UPDATE ... WHERE status = 'EXPECTED'` khớp `0` dòng bên trong `db.batch()` **KHÔNG tự hủy** các câu lệnh phía sau trong cùng batch!
- **Cấm** dùng `SET status = CASE ... ELSE NULL END` làm cơ chế rollback nếu cột có khả năng thiếu ràng buộc `NOT NULL`.
- **Chuẩn bắt buộc**: Đặt cặp câu lệnh rào vào & rào ra `SELECT CASE WHEN (...) THEN 1 ELSE json('{"bad_invariant') END` ngay ở đầu và cuối cùng một `db.batch()` để ép SQLite/D1 rollback nguyên tử 100% giao dịch khi bất biến bị vi phạm.

### 3. Hợp Đồng Lease, Cron Cursor & Fail-Closed
- **Thanh toán Ví Core (`pay-core.ts` & Reaper)**: Tách 3 pha (Lock + gắn `lease_owner_token` → Debit `WHERE balance >= ?` → Fulfill/Compensate), không bao giờ ghi đè trạng thái cuối `SETTLED`/`COMPENSATED`, và nhả voucher nguyên tử qua `releasePlatformVoucherAtomic()` (giảm `usage_count` trước khi `DELETE voucher_redemptions` trong cùng 1 `db.batch()`).
- **Cờ Kill-Switch & Config**: Đọc kill-switch phải truyền `bypassCache = true` (`getSettingD1(db, key, null, true)`). Phân biệt rõ 3 trạng thái: `UNINITIALIZED` (`row === null`), `CORRUPT_DATA` và `READ_ERROR` (tuyệt đối cấm `.catch(() => null)` gộp lỗi đọc DB thành cấu hình rỗng hoặc quy tắc bị xóa).
- **Migrations**: Không gọi `ensureSchemaUpgrades` trên các endpoint đọc/probe thường xuyên. Trong `verify-and-apply-d1-migrations.mjs`, cột mới phải có mặt ở cả `CREATE TABLE IF NOT EXISTS` (cho DB lạnh) lẫn nhánh `ALTER TABLE` (cho DB cũ).
