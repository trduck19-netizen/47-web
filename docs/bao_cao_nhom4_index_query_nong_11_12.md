# Báo Cáo Rà Soát Query Nóng & Bổ Sung Index Ghép Nhóm 4 — D1 `47webdanganh` (11/12/2026)

> **Commit mã & log kiểm chứng:** `e4ab278` (`a6f3b89` → `e4ab278`)  
> **Cơ sở dữ liệu:** Cloudflare D1 `47webdanganh` (`schema_migrations = 86`, `157` bảng, `292` index — tăng `+28` index từ `264`).  
> **Phạm vi triển khai:** Chỉ bổ sung index qua Migration `0086`, cập nhật snapshot `schema/d1_prod_schema.sql`, script kiểm chứng và sửa tie-breaker 1-giây ở 2 unit test; **KHÔNG** sửa logic nghiệp vụ hay câu SQL truy vấn nguồn, **KHÔNG** chạm dữ liệu `Pine Game Store` (`sel_1796908804351_w5l85`, giữ nguyên `ACTIVE`). Vì không thay đổi mã runtime Frontend/Worker, hệ thống live Pages giữ nguyên bản đã kiểm trên `3497934` (`X-Build-Id: 3497934`, `/api/health = 200`).

---

## 1. Nguyên Nhân Gốc Rễ & Phạm Vi Rà Soát

- Trong bài học thực tế tốn `730,96 USD` (`755,96 tỷ` rows read) trên tài khoản Cloudflare khi chỉ thiếu 1 composite index cho query nóng gặp crawler, các truy vấn đọc liên tục tại `/api/sync`, `/api/games`, `/api/products`, danh sách gian hàng/sản phẩm, đơn hàng, sổ ví, nhật ký bảo mật (`security_logs`) và chat bắt buộc phải có **index ghép đúng thứ tự cột lọc (`WHERE`) + cột sắp xếp (`ORDER BY`)** để SQLite tránh quét toàn bảng (`SCAN`) và tránh sắp xếp tạm trên B-tree (`USE TEMP B-TREE FOR ORDER BY`).
- Rà soát **25 query nóng thực tế** trên 13 bảng cốt lõi của D1 `47webdanganh` bằng `EXPLAIN QUERY PLAN` qua Wrangler `--remote`:
  - Dữ liệu thực tế hiện tại theo [`docs/hot_query_plans_before_11_12.log`](docs/hot_query_plans_before_11_12.log): `security_logs` (`554` dòng), `wallet_transactions` (`67` dòng), `store_products` (`20` dòng), `chat_messages` (`13` dòng), `games` (`7` dòng), `chat_conversations` (`5` dòng), `sellers` (`4` dòng), `seller_products` (`3` dòng), `seller_orders` (`2` dòng), `seller_sepay_configs` (`1` dòng), cùng 3 bảng đang tăng trưởng `inventory_codes` (`0`), `products` (`0`), `orders` (`0`).
  - **Trước Migration `0086` (`25` query):** **`12 FULL_SCAN`** (bao gồm cả 2 truy vấn bảng lớn nhất `security_logs` 554 dòng, 2 truy vấn `wallet_transactions` 67 dòng, `chat_messages` rate-limit 13 dòng, `sellers`, `seller_orders`, `seller_sepay_configs`, `orders`, `products`, `inventory_codes`), **`11 TEMP_BTREE`**, chỉ **`2 INDEX_OPTIMIZED`**.
  - **Sau Migration `0086` (`25` query):** **`0 FULL_SCAN`** (giảm 100% từ `12 → 0`), **`1 TEMP_BTREE`** (duy nhất `seller_orders_seller_or_supplier` chạy `MULTI-INDEX OR` ghép `idx_seller_orders_seller` + `idx_seller_orders_supplier_created`, không quét toàn bảng; không đổi SQL sang `UNION ALL` do quy tắc Nhóm 4 cấm sửa logic), **`24 INDEX_OPTIMIZED`** (gồm `USING COVERING INDEX` trên `games_distinct_categories` và `chat_messages_rate_limit`).

---

## 2. Danh Sách Tệp Đã Thay Đổi (`e4ab278`)

| Tệp | Vai trò |
|---|---|
| [`functions/migrations/0086_hot_query_composite_indexes.sql`](functions/migrations/0086_hot_query_composite_indexes.sql) | Bổ sung `28` `CREATE INDEX IF NOT EXISTS` và ghi nhận `0086_hot_query_composite_indexes` trong `schema_migrations` |
| [`scripts/audit-hot-query-plans.mjs`](scripts/audit-hot-query-plans.mjs) | Công cụ chạy chỉ-đọc `SELECT COUNT(*)` + `EXPLAIN QUERY PLAN` cho 25 query nóng trên D1 remote |
| [`scripts/verify-and-apply-d1-migrations.mjs`](scripts/verify-and-apply-d1-migrations.mjs) | Đăng ký áp dụng lũy đẳng và hậu kiểm `has_0086=true`, `hot_idx_0086=28/28` (kèm kiểm tra cột để an toàn cho mock DB của PR2 CI) |
| [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql) | Snapshot SSOT xuất trực tiếp từ D1 `47webdanganh` sau Migration `0086` (`157` bảng, `292` index) |
| [`scripts/tests/test_d1_billing_kill_switch.ts`](scripts/tests/test_d1_billing_kill_switch.ts) | Bổ sung `, rowid ASC` ở truy vấn assert `ORDER BY created_at ASC` (cùng 1 giây trên `node:sqlite`) |
| [`scripts/tests/test_sync_ratelimit_health.ts`](scripts/tests/test_sync_ratelimit_health.ts) | Bổ sung `, rowid ASC` ở truy vấn assert `ORDER BY created_at ASC` sau khi thêm `idx_security_logs_created_at(created_at DESC)` |
| [`docs/hot_query_plans_before_11_12.log`](docs/hot_query_plans_before_11_12.log) | Log UTF-8 `EXPLAIN QUERY PLAN` **trước** Migration `0086` (`FULL_SCAN=12, TEMP_BTREE=11, INDEX_OPTIMIZED=2`) |
| [`docs/hot_query_plans_after_11_12.log`](docs/hot_query_plans_after_11_12.log) | Log UTF-8 `EXPLAIN QUERY PLAN` **sau** Migration `0086` (`FULL_SCAN=0, TEMP_BTREE=1, INDEX_OPTIMIZED=24`) |
| [`docs/d1_migration_verify_nhom4.log`](docs/d1_migration_verify_nhom4.log) | Log áp dụng và xác minh `schema_migrations=86`, `hot_idx_0086=28/28`, `D1_MIGRATE_VERIFY_EXIT=0` |

---

## 3. Bảng Đối Chiếu Đầy Đủ 25 Query Nóng (`EXPLAIN QUERY PLAN` Trước → Sau)

| # | Query ID & Nguồn | Bảng (Số dòng) | Điều kiện lọc & Sắp xếp | Plan Trước (`0086`) | Plan Sau (`0086`) | Index đã bổ sung |
|---:|---|---|---|----|----|---|
| 1 | `sync_inventory_codes_recent` (`functions/api/sync.ts:1152`) | `inventory_codes` (`0`) | `ORDER BY created_at DESC LIMIT 5000` | `SCAN inventory_codes \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SCAN inventory_codes USING INDEX idx_inventory_codes_created_at` (`INDEX_OPTIMIZED`) | `idx_inventory_codes_created_at` |
| 2 | `sync_seller_sepay_enabled` (`functions/api/sync.ts`) | `seller_sepay_configs` (`1`) | `WHERE is_enabled = 1` | `SCAN seller_sepay_configs` (`FULL_SCAN`) | `SEARCH seller_sepay_configs USING INDEX idx_seller_sepay_enabled_seller (is_enabled=?)` (`INDEX_OPTIMIZED`) | `idx_seller_sepay_enabled_seller` |
| 3 | `games_list_default` (`functions/api/games.ts:1542`) | `games` (`7`) | `WHERE is_active = 1 AND status... ORDER BY last_code_at DESC, release_date DESC` | `SEARCH games USING INDEX idx_games_is_active (is_active=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH games USING INDEX idx_games_active_last_code_release (is_active=?)` (`INDEX_OPTIMIZED`) | `idx_games_active_last_code_release` |
| 4 | `games_list_newest` (`functions/api/games.ts:1476`) | `games` (`7`) | `WHERE is_active = 1 AND status... ORDER BY release_date DESC, last_code_at DESC` | `SEARCH games USING INDEX idx_games_is_active (is_active=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH games USING INDEX idx_games_active_release_last_code (is_active=?)` (`INDEX_OPTIMIZED`) | `idx_games_active_release_last_code` |
| 5 | `games_list_rating` (`functions/api/games.ts:1484`) | `games` (`7`) | `WHERE is_active = 1 AND status... ORDER BY rating DESC, active_codes_count DESC` | `SEARCH games USING INDEX idx_games_is_active (is_active=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH games USING INDEX idx_games_active_rating_codes (is_active=?)` (`INDEX_OPTIMIZED`) | `idx_games_active_rating_codes` |
| 6 | `games_distinct_categories` (`functions/api/games.ts:1504`) | `games` (`7`) | `SELECT DISTINCT category WHERE is_active = 1 ... ORDER BY category ASC` | `SEARCH games USING INDEX idx_games_is_active (is_active=?) \| USE TEMP B-TREE FOR DISTINCT` (`TEMP_BTREE`) | `SEARCH games USING COVERING INDEX idx_games_active_category_status (is_active=? AND category>?)` (`INDEX_OPTIMIZED`) | `idx_games_active_category_status` |
| 7 | `store_products_active_newest` (`functions/api/products/index.ts` / `search_service.ts`) | `store_products` (`20`) | `WHERE is_active = 1 ORDER BY created_at DESC LIMIT 24` | `SEARCH store_products USING INDEX idx_store_products_active (is_active=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH store_products USING INDEX idx_store_products_active_created (is_active=?)` (`INDEX_OPTIMIZED`) | `idx_store_products_active_created` |
| 8 | `store_products_active_bestseller` (`functions/services/search_service.ts`) | `store_products` (`20`) | `WHERE is_active = 1 ORDER BY sold_count DESC, created_at DESC LIMIT 24` | `SEARCH store_products USING INDEX idx_store_products_active (is_active=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH store_products USING INDEX idx_store_products_active_sold_created (is_active=?)` (`INDEX_OPTIMIZED`) | `idx_store_products_active_sold_created` |
| 9 | `products_active_industry` (`functions/api/products/index.ts`) | `products` (`0`) | `WHERE is_active = 1 AND industry_id = ? ORDER BY created_at DESC` | `SEARCH products USING INDEX idx_products_industry (industry_id=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH products USING INDEX idx_products_active_industry_created (is_active=? AND industry_id=?)` (`INDEX_OPTIMIZED`) | `idx_products_active_industry_created` |
| 10 | `products_active_category` (`functions/api/products/index.ts`) | `products` (`0`) | `WHERE is_active = 1 AND category_id = ? ORDER BY created_at DESC` | `SCAN products \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH products USING INDEX idx_products_active_category_created (is_active=? AND category_id=?)` (`INDEX_OPTIMIZED`) | `idx_products_active_category_created` |
| 11 | `sellers_admin_all_recent` (`functions/api/admin/sellers/index.ts`) | `sellers` (`4`) | `WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50` | `SCAN sellers \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH sellers USING INDEX idx_sellers_deleted_created (deleted_at=?)` (`INDEX_OPTIMIZED`) | `idx_sellers_deleted_created` |
| 12 | `sellers_admin_by_status` (`functions/api/admin/sellers/index.ts`) | `sellers` (`4`) | `WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY created_at DESC` | `SEARCH sellers USING INDEX idx_sellers_status (status=? AND deleted_at=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH sellers USING INDEX idx_sellers_status_deleted_created (status=? AND deleted_at=?)` (`INDEX_OPTIMIZED`) | `idx_sellers_status_deleted_created` |
| 13 | `seller_products_storefront_list` (`functions/api/stores/[slug]/products.ts`) | `seller_products` (`3`) | `WHERE seller_id = ? AND status = 'ACTIVE' AND deleted_at IS NULL ORDER BY created_at DESC` | `SEARCH seller_products USING INDEX idx_seller_products_status (status=? AND deleted_at=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH seller_products USING INDEX idx_seller_products_seller_status_del_created (seller_id=? AND status=? AND deleted_at=?)` (`INDEX_OPTIMIZED`) | `idx_seller_products_seller_status_del_created` |
| 14 | `seller_products_active_global` (`functions/services/search_service.ts`) | `seller_products` (`3`) | `WHERE status = 'ACTIVE' AND deleted_at IS NULL ORDER BY created_at DESC` | `SEARCH seller_products USING INDEX idx_seller_products_status (status=? AND deleted_at=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH seller_products USING INDEX idx_seller_products_status_del_created (status=? AND deleted_at=?)` (`INDEX_OPTIMIZED`) | `idx_seller_products_status_del_created` |
| 15 | `orders_member_history` (`functions/api/auth/me.ts`) | `orders` (`0`) | `WHERE member_id = ? ORDER BY created_at DESC LIMIT 20` | `SEARCH orders USING INDEX idx_orders_member_prod (member_id=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`) | `SEARCH orders USING INDEX idx_orders_member_created (member_id=?)` (`INDEX_OPTIMIZED`) | `idx_orders_member_created` |
| 16 | `orders_admin_recent` (`functions/api/admin/orders/index.ts:287`) | `orders` (`0`) | `ORDER BY created_at DESC LIMIT 50` | `SCAN orders \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SCAN orders USING INDEX idx_orders_created_at` (`INDEX_OPTIMIZED`) | `idx_orders_created_at` |
| 17 | `seller_orders_seller_or_supplier` (`functions/api/seller/orders/index.ts:52`) | `seller_orders` (`2`) | `WHERE (seller_id = ? OR supplier_seller_id = ?) ORDER BY created_at DESC` | `SCAN seller_orders \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `MULTI-INDEX OR \| INDEX 1 idx_seller_orders_seller (seller_id=?) \| INDEX 2 idx_seller_orders_supplier_created (supplier_seller_id=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`, hết `FULL_SCAN`) | `idx_seller_orders_supplier_created` |
| 18 | `seller_orders_admin_recent` (`functions/api/admin/orders/index.ts:462`) | `seller_orders` (`2`) | `WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50` | `SCAN seller_orders \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH seller_orders USING INDEX idx_seller_orders_deleted_created (deleted_at=?)` (`INDEX_OPTIMIZED`) | `idx_seller_orders_deleted_created` |
| 19 | `wallet_tx_member_recent` (`functions/api/admin/wallets/transactions.ts:175`) | `wallet_transactions` (`67`) | `WHERE member_id = ? ORDER BY created_at DESC LIMIT 20` | `SCAN wallet_transactions \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH wallet_transactions USING INDEX idx_wallet_tx_member_created (member_id=?)` (`INDEX_OPTIMIZED`) | `idx_wallet_tx_member_created` |
| 20 | `wallet_tx_admin_recent` (`functions/api/admin/wallets/transactions.ts:177`) | `wallet_transactions` (`67`) | `ORDER BY created_at DESC LIMIT 20` | `SCAN wallet_transactions \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SCAN wallet_transactions USING INDEX idx_wallet_tx_created_at` (`INDEX_OPTIMIZED`) | `idx_wallet_tx_created_at` |
| 21 | `security_logs_action_recent` (`functions/api/admin/audit-log.ts:80`) | `security_logs` (`554`) | `WHERE action = 'SELLER_AUTO_APPROVED' ORDER BY created_at DESC` | `SCAN security_logs \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH security_logs USING INDEX idx_security_logs_action_created (action=?)` (`INDEX_OPTIMIZED`) | `idx_security_logs_action_created` |
| 22 | `security_logs_all_recent` (`functions/api/admin/audit-log.ts:80`) | `security_logs` (`554`) | `ORDER BY created_at DESC LIMIT 50` | `SCAN security_logs \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SCAN security_logs USING INDEX idx_security_logs_created_at` (`INDEX_OPTIMIZED`) | `idx_security_logs_created_at` |
| 23 | `chat_messages_rate_limit` (`functions/services/messaging_service.ts:1019`) | `chat_messages` (`13`) | `WHERE sender_member_id = ? AND message_type != 'SYSTEM' AND created_at >= ?` | `SCAN chat_messages` (`FULL_SCAN`) | `SEARCH chat_messages USING COVERING INDEX idx_chat_msg_sender_created (sender_member_id=? AND created_at>?)` (`INDEX_OPTIMIZED`) | `idx_chat_msg_sender_created` |
| 24 | `chat_messages_idempotency` (`functions/services/messaging_service.ts:1003`) | `chat_messages` (`13`) | `WHERE conversation_id = ? AND client_msg_id = ? LIMIT 1` | `SEARCH chat_messages USING INDEX idx_chat_msg_idemp (conversation_id=? AND client_msg_id=?)` (`INDEX_OPTIMIZED`) | `SEARCH chat_messages USING INDEX idx_chat_msg_idemp (conversation_id=? AND client_msg_id=?)` (`INDEX_OPTIMIZED`) | *(đã có sẵn)* |
| 25 | `chat_conv_seller_channel` (`functions/services/messaging_service.ts:2009`) | `chat_conversations` (`5`) | `WHERE seller_id = ? AND channel_type = 'BUYER_SELLER' ORDER BY last_message_at DESC` | `SEARCH chat_conversations USING INDEX idx_chat_conv_channel_time (channel_type=?)` (`INDEX_OPTIMIZED`) | `SEARCH chat_conversations USING INDEX idx_chat_conv_seller_channel_time (seller_id=? AND channel_type=?)` (`INDEX_OPTIMIZED`) | `idx_chat_conv_seller_channel_time` |

> *Ghi chú 4 index bổ trợ cùng đợt trong `0086` cho các biến thể lọc phổ biến:* `idx_wallet_tx_email_created` (hỗ trợ `member_email = ?`), `idx_wallet_tx_type_status_created` (hỗ trợ lọc `type`/`status` & KPI tổng ở `wallets/transactions.ts`), `idx_security_logs_target_created` (hỗ trợ lọc `target_id` ở `audit-log.ts`), và `idx_chat_conv_buyer_channel_time` (hỗ trợ hộp thư khách mua ở `messaging_service.ts`). Tổng cộng **28/28** index được tạo và xác minh trên D1.

---

## 4. Kiểm Thử & Kết Quả Thực Tế

- **Migration & Schema D1 live ([`docs/d1_migration_verify_nhom4.log`](docs/d1_migration_verify_nhom4.log)):**
  - `schema_migrations total=86`, `has_0086=true`, `hot_idx_0086=28/28`, `D1_MIGRATE_VERIFY_EXIT=0`.
  - Xuất snapshot mới [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql): `157` bảng, `292` index (`125,837 B`).
- **Bộ kiểm thử hồi quy `npm test` (chạy trên toàn bộ `schema/d1_prod_schema.sql` cập nhật):**
  - **`69/69` bộ test PASS** (`exit code 0`, thời gian chạy `3m15s`), gồm `test:pr2-d1-ci` (`23/23`), `test:seller-auto-approve` (`7/7`), `test:d1-billing-kill-switch` (`5/5`), `test:sync-ratelimit-health` (`4/4`), `test:e2e-wrangler-messages` (`14/14`), `test:e2e-wrangler-trust`.
- **Cổng TypeScript, Bảo mật & Vệ sinh nhật ký:**
  - [`docs/tsc_ratchet_e4ab278.log`](docs/tsc_ratchet_e4ab278.log): `ok=true`, `maxTotalErrors=1563`, `currentTotalErrors=1563`, `checkedChangedTsFiles=24`, `perFileDiffZeroPassed=true`.
  - [`docs/log_hygiene_e4ab278.log`](docs/log_hygiene_e4ab278.log): `UTF8_LOG_GUARD_EXIT=0 (checked=181, failed=0)` (`hygieneChecked=16`, SHA `e4ab278`).
  - `check:rule10`: `TOTAL_VIOLATIONS=0`, `RULE10_DONE`.
- **Trạng thái Live & Dữ liệu thật:**
  - `/api/health` trên cả `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`: `200` (`ok=true, d1=true, kv=true, build_id=3497934`).
  - `Pine Game Store` (`sel_1796908804351_w5l85`): `status=ACTIVE`, không thay đổi.

---

## 5. Commit & Lệnh Khôi Phục (Rollback)

- **Commit code, migration `0086`, schema & log kiểm chứng:** `e4ab278` (`perf(d1): add 28 composite indexes for hot queries via migration 0086 (0 full scans)`)
- **Khôi phục D1 & Git nếu cần hoàn tác:**
  ```sql
  DROP INDEX IF EXISTS idx_inventory_codes_created_at;
  DROP INDEX IF EXISTS idx_seller_sepay_enabled_seller;
  DROP INDEX IF EXISTS idx_games_active_last_code_release;
  DROP INDEX IF EXISTS idx_games_active_release_last_code;
  DROP INDEX IF EXISTS idx_games_active_rating_codes;
  DROP INDEX IF EXISTS idx_games_active_category_status;
  DROP INDEX IF EXISTS idx_store_products_active_created;
  DROP INDEX IF EXISTS idx_store_products_active_sold_created;
  DROP INDEX IF EXISTS idx_products_active_industry_created;
  DROP INDEX IF EXISTS idx_products_active_category_created;
  DROP INDEX IF EXISTS idx_sellers_deleted_created;
  DROP INDEX IF EXISTS idx_sellers_status_deleted_created;
  DROP INDEX IF EXISTS idx_seller_products_seller_status_del_created;
  DROP INDEX IF EXISTS idx_seller_products_status_del_created;
  DROP INDEX IF EXISTS idx_orders_member_created;
  DROP INDEX IF EXISTS idx_orders_created_at;
  DROP INDEX IF EXISTS idx_seller_orders_supplier_created;
  DROP INDEX IF EXISTS idx_seller_orders_deleted_created;
  DROP INDEX IF EXISTS idx_wallet_tx_member_created;
  DROP INDEX IF EXISTS idx_wallet_tx_email_created;
  DROP INDEX IF EXISTS idx_wallet_tx_created_at;
  DROP INDEX IF EXISTS idx_wallet_tx_type_status_created;
  DROP INDEX IF EXISTS idx_security_logs_action_created;
  DROP INDEX IF EXISTS idx_security_logs_created_at;
  DROP INDEX IF EXISTS idx_security_logs_target_created;
  DROP INDEX IF EXISTS idx_chat_msg_sender_created;
  DROP INDEX IF EXISTS idx_chat_conv_seller_channel_time;
  DROP INDEX IF EXISTS idx_chat_conv_buyer_channel_time;
  DELETE FROM schema_migrations WHERE id = '0086_hot_query_composite_indexes';
  ```
  ```powershell
  git revert e4ab278
  ```
