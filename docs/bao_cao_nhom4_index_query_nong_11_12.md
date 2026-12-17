# Bao Cao Ra Soat Query Nong & Bo Sung Index Ghep Nhom 4 — D1 `47webdanganh` (11/12/2026)

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

> **Commit ma & log kiem chung:** `e4ab278` (`a6f3b89` → `e4ab278`)  
> **Co so du lieu:** Cloudflare D1 `47webdanganh` (`schema_migrations = 86`, `157` bang, `292` index — tang `+28` index tu `264`).  
> **Pham vi trien khai:** Chi bo sung index qua Migration `0086`, cap nhat snapshot `schema/d1_prod_schema.sql`, script kiem chung va sua tie-breaker 1-giay o 2 unit test; **KHONG** sua logic nghiep vu hay cau SQL truy van nguon, **KHONG** cham du lieu `Pine Game Store` (`sel_1796908804351_w5l85`, giu nguyen `ACTIVE`). Vi khong thay doi ma runtime Frontend/Worker, he thong live Pages giu nguyen ban da kiem tren `3497934` (`X-Build-Id: 3497934`, `/api/health = 200`).

---

## 1. Nguyen Nhan Goc Re & Pham Vi Ra Soat

- Trong bai hoc thuc te ton `730,96 USD` (`755,96 ty` rows read) tren tai khoan Cloudflare khi chi thieu 1 composite index cho query nong gap crawler, cac truy van doc lien tuc tai `/api/sync`, `/api/games`, `/api/products`, danh sach gian hang/san pham, don hang, so vi, nhat ky bao mat (`security_logs`) va chat bat buoc phai co **index ghep dung thu tu cot loc (`WHERE`) + cot sap xep (`ORDER BY`)** de SQLite tranh quet toan bang (`SCAN`) va tranh sap xep tam tren B-tree (`USE TEMP B-TREE FOR ORDER BY`).
- Ra soat **25 query nong thuc te** tren 13 bang cot loi cua D1 `47webdanganh` bang `EXPLAIN QUERY PLAN` qua Wrangler `--remote`:
  - Du lieu thuc te hien tai theo [`docs/hot_query_plans_before_11_12.log`](docs/hot_query_plans_before_11_12.log): `security_logs` (`554` dong), `wallet_transactions` (`67` dong), `store_products` (`20` dong), `chat_messages` (`13` dong), `games` (`7` dong), `chat_conversations` (`5` dong), `sellers` (`4` dong), `seller_products` (`3` dong), `seller_orders` (`2` dong), `seller_sepay_configs` (`1` dong), cung 3 bang dang tang truong `inventory_codes` (`0`), `products` (`0`), `orders` (`0`).
  - **Truoc Migration `0086` (`25` query):** **`12 FULL_SCAN`** (bao gom ca 2 truy van bang lon nhat `security_logs` 554 dong, 2 truy van `wallet_transactions` 67 dong, `chat_messages` rate-limit 13 dong, `sellers`, `seller_orders`, `seller_sepay_configs`, `orders`, `products`, `inventory_codes`), **`11 TEMP_BTREE`**, chi **`2 INDEX_OPTIMIZED`**.
  - **Sau Migration `0086` (`25` query):** **`0 FULL_SCAN`** (giam 100% tu `12 → 0`), **`1 TEMP_BTREE`** (duy nhat `seller_orders_seller_or_supplier` chay `MULTI-INDEX OR` ghep `idx_seller_orders_seller` + `idx_seller_orders_supplier_created`, khong quet toan bang; khong doi SQL sang `UNION ALL` do quy tac Nhom 4 cam sua logic), **`24 INDEX_OPTIMIZED`** (gom `USING COVERING INDEX` tren `games_distinct_categories` va `chat_messages_rate_limit`).

---

## 2. Danh Sach Tep Da Thay Doi (`e4ab278`)

| Tep | Vai tro |
|---|---|
| [`functions/migrations/0086_hot_query_composite_indexes.sql`](functions/migrations/0086_hot_query_composite_indexes.sql) | Bo sung `28` `CREATE INDEX IF NOT EXISTS` va ghi nhan `0086_hot_query_composite_indexes` trong `schema_migrations` |
| [`scripts/audit-hot-query-plans.mjs`](scripts/audit-hot-query-plans.mjs) | Cong cu chay chi-doc `SELECT COUNT(*)` + `EXPLAIN QUERY PLAN` cho 25 query nong tren D1 remote |
| [`scripts/verify-and-apply-d1-migrations.mjs`](scripts/verify-and-apply-d1-migrations.mjs) | Dang ky ap dung luy dang va hau kiem `has_0086=true`, `hot_idx_0086=28/28` (kem kiem tra cot de an toan cho mock DB cua PR2 CI) |
| [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql) | Snapshot SSOT xuat truc tiep tu D1 `47webdanganh` sau Migration `0086` (`157` bang, `292` index) |
| [`scripts/tests/test_d1_billing_kill_switch.ts`](scripts/tests/test_d1_billing_kill_switch.ts) | Bo sung `, rowid ASC` o truy van assert `ORDER BY created_at ASC` (cung 1 giay tren `node:sqlite`) |
| [`scripts/tests/test_sync_ratelimit_health.ts`](scripts/tests/test_sync_ratelimit_health.ts) | Bo sung `, rowid ASC` o truy van assert `ORDER BY created_at ASC` sau khi them `idx_security_logs_created_at(created_at DESC)` |
| [`docs/hot_query_plans_before_11_12.log`](docs/hot_query_plans_before_11_12.log) | Log UTF-8 `EXPLAIN QUERY PLAN` **truoc** Migration `0086` (`FULL_SCAN=12, TEMP_BTREE=11, INDEX_OPTIMIZED=2`) |
| [`docs/hot_query_plans_after_11_12.log`](docs/hot_query_plans_after_11_12.log) | Log UTF-8 `EXPLAIN QUERY PLAN` **sau** Migration `0086` (`FULL_SCAN=0, TEMP_BTREE=1, INDEX_OPTIMIZED=24`) |
| [`docs/d1_migration_verify_nhom4.log`](docs/d1_migration_verify_nhom4.log) | Log ap dung va xac minh `schema_migrations=86`, `hot_idx_0086=28/28`, `D1_MIGRATE_VERIFY_EXIT=0` |

---

## 3. Bang Doi Chieu Day Du 25 Query Nong (`EXPLAIN QUERY PLAN` Truoc → Sau)

| # | Query ID & Nguon | Bang (So dong) | Dieu kien loc & Sap xep | Plan Truoc (`0086`) | Plan Sau (`0086`) | Index da bo sung |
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
| 17 | `seller_orders_seller_or_supplier` (`functions/api/seller/orders/index.ts:52`) | `seller_orders` (`2`) | `WHERE (seller_id = ? OR supplier_seller_id = ?) ORDER BY created_at DESC` | `SCAN seller_orders \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `MULTI-INDEX OR \| INDEX 1 idx_seller_orders_seller (seller_id=?) \| INDEX 2 idx_seller_orders_supplier_created (supplier_seller_id=?) \| USE TEMP B-TREE FOR ORDER BY` (`TEMP_BTREE`, het `FULL_SCAN`) | `idx_seller_orders_supplier_created` |
| 18 | `seller_orders_admin_recent` (`functions/api/admin/orders/index.ts:462`) | `seller_orders` (`2`) | `WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 50` | `SCAN seller_orders \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH seller_orders USING INDEX idx_seller_orders_deleted_created (deleted_at=?)` (`INDEX_OPTIMIZED`) | `idx_seller_orders_deleted_created` |
| 19 | `wallet_tx_member_recent` (`functions/api/admin/wallets/transactions.ts:175`) | `wallet_transactions` (`67`) | `WHERE member_id = ? ORDER BY created_at DESC LIMIT 20` | `SCAN wallet_transactions \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH wallet_transactions USING INDEX idx_wallet_tx_member_created (member_id=?)` (`INDEX_OPTIMIZED`) | `idx_wallet_tx_member_created` |
| 20 | `wallet_tx_admin_recent` (`functions/api/admin/wallets/transactions.ts:177`) | `wallet_transactions` (`67`) | `ORDER BY created_at DESC LIMIT 20` | `SCAN wallet_transactions \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SCAN wallet_transactions USING INDEX idx_wallet_tx_created_at` (`INDEX_OPTIMIZED`) | `idx_wallet_tx_created_at` |
| 21 | `security_logs_action_recent` (`functions/api/admin/audit-log.ts:80`) | `security_logs` (`554`) | `WHERE action = 'SELLER_AUTO_APPROVED' ORDER BY created_at DESC` | `SCAN security_logs \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SEARCH security_logs USING INDEX idx_security_logs_action_created (action=?)` (`INDEX_OPTIMIZED`) | `idx_security_logs_action_created` |
| 22 | `security_logs_all_recent` (`functions/api/admin/audit-log.ts:80`) | `security_logs` (`554`) | `ORDER BY created_at DESC LIMIT 50` | `SCAN security_logs \| USE TEMP B-TREE FOR ORDER BY` (`FULL_SCAN`) | `SCAN security_logs USING INDEX idx_security_logs_created_at` (`INDEX_OPTIMIZED`) | `idx_security_logs_created_at` |
| 23 | `chat_messages_rate_limit` (`functions/services/messaging_service.ts:1019`) | `chat_messages` (`13`) | `WHERE sender_member_id = ? AND message_type != 'SYSTEM' AND created_at >= ?` | `SCAN chat_messages` (`FULL_SCAN`) | `SEARCH chat_messages USING COVERING INDEX idx_chat_msg_sender_created (sender_member_id=? AND created_at>?)` (`INDEX_OPTIMIZED`) | `idx_chat_msg_sender_created` |
| 24 | `chat_messages_idempotency` (`functions/services/messaging_service.ts:1003`) | `chat_messages` (`13`) | `WHERE conversation_id = ? AND client_msg_id = ? LIMIT 1` | `SEARCH chat_messages USING INDEX idx_chat_msg_idemp (conversation_id=? AND client_msg_id=?)` (`INDEX_OPTIMIZED`) | `SEARCH chat_messages USING INDEX idx_chat_msg_idemp (conversation_id=? AND client_msg_id=?)` (`INDEX_OPTIMIZED`) | *(da co san)* |
| 25 | `chat_conv_seller_channel` (`functions/services/messaging_service.ts:2009`) | `chat_conversations` (`5`) | `WHERE seller_id = ? AND channel_type = 'BUYER_SELLER' ORDER BY last_message_at DESC` | `SEARCH chat_conversations USING INDEX idx_chat_conv_channel_time (channel_type=?)` (`INDEX_OPTIMIZED`) | `SEARCH chat_conversations USING INDEX idx_chat_conv_seller_channel_time (seller_id=? AND channel_type=?)` (`INDEX_OPTIMIZED`) | `idx_chat_conv_seller_channel_time` |

> *Ghi chu 4 index bo tro cung dot trong `0086` cho cac bien the loc pho bien:* `idx_wallet_tx_email_created` (ho tro `member_email = ?`), `idx_wallet_tx_type_status_created` (ho tro loc `type`/`status` & KPI tong o `wallets/transactions.ts`), `idx_security_logs_target_created` (ho tro loc `target_id` o `audit-log.ts`), va `idx_chat_conv_buyer_channel_time` (ho tro hop thu khach mua o `messaging_service.ts`). Tong cong **28/28** index duoc tao va xac minh tren D1.

---

## 4. Kiem Thu & Ket Qua Thuc Te

- **Migration & Schema D1 live ([`docs/d1_migration_verify_nhom4.log`](docs/d1_migration_verify_nhom4.log)):**
  - `schema_migrations total=86`, `has_0086=true`, `hot_idx_0086=28/28`, `D1_MIGRATE_VERIFY_EXIT=0`.
  - Xuat snapshot moi [`schema/d1_prod_schema.sql`](schema/d1_prod_schema.sql): `157` bang, `292` index (`125,837 B`).
- **Bo kiem thu hoi quy `npm test` (chay tren toan bo `schema/d1_prod_schema.sql` cap nhat):**
  - **`69/69` bo test PASS** (`exit code 0`, thoi gian chay `3m15s`), gom `test:pr2-d1-ci` (`23/23`), `test:seller-auto-approve` (`7/7`), `test:d1-billing-kill-switch` (`5/5`), `test:sync-ratelimit-health` (`4/4`), `test:e2e-wrangler-messages` (`14/14`), `test:e2e-wrangler-trust`.
- **Cong TypeScript, Bao mat & Ve sinh nhat ky:**
  - [`docs/tsc_ratchet_e4ab278.log`](docs/tsc_ratchet_e4ab278.log): `ok=true`, `maxTotalErrors=1563`, `currentTotalErrors=1563`, `checkedChangedTsFiles=24`, `perFileDiffZeroPassed=true`.
  - [`docs/log_hygiene_e4ab278.log`](docs/log_hygiene_e4ab278.log): `UTF8_LOG_GUARD_EXIT=0 (checked=181, failed=0)` (`hygieneChecked=16`, SHA `e4ab278`).
  - `check:rule10`: `TOTAL_VIOLATIONS=0`, `RULE10_DONE`.
- **Trang thai Live & Du lieu that:**
  - `/api/health` tren ca `universal-mall-shop.pages.dev` & `admin-universal-mall.pages.dev`: `200` (`ok=true, d1=true, kv=true, build_id=3497934`).
  - `Pine Game Store` (`sel_1796908804351_w5l85`): `status=ACTIVE`, khong thay doi.

---

## 5. Commit & Lenh Khoi Phuc (Rollback)

- **Commit code, migration `0086`, schema & log kiem chung:** `e4ab278` (`perf(d1): add 28 composite indexes for hot queries via migration 0086 (0 full scans)`)
- **Khoi phuc D1 & Git neu can hoan tac:**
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
