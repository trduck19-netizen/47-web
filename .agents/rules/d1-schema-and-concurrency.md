---
trigger: model_decision
description: Mandatory standard when writing Cloudflare D1 SQL, using db.batch(), handling race conditions / lease_owner_token, writing migrations, or writing node:sqlite unit tests on the Universal Mall (47webdanganh) project.
---

# Domain Rule 1: Production D1 Schema, Atomic `db.batch()` Transactions & Race-Condition Protection

### 1. Single Source of Truth for Schema (`schema/d1_prod_schema.sql`)
- Never hand-write speculative `CREATE TABLE` statements in tests without verifying against [`schema/d1_prod_schema.sql`](../../schema/d1_prod_schema.sql) (loaded via `scripts/lib/d1-schema-test-helper.mjs`).
- **Production D1 `47webdanganh` table/column names commonly mistaken:**
  - **Audit logs**: The real table on live D1 is **`security_logs`** (there is NO `admin_audit_logs` table on live D1).
  - **`sellers`**: Uses `owner_member_id`, `name`, `slug`, `reputation_score`, `suspended_from_status` (NOT `member_id`, `shop_name`, `trust_score`, `scam_risk_level`). Risk tier lives in a separate table: `shop_risk_assessments.risk_tier`.
  - **`seller_products`**: Uses `name`, `cover_url`, `status IN ('APPROVED', 'ACTIVE')`, `is_paused`; real stock for `AUTO_VAULT` packages is counted from `seller_codes WHERE status = 'IN_STOCK' AND deleted_at IS NULL` (do not rely solely on `stock_quantity`).
  - **`wallet_transactions`**: Uses `member_id`, `member_email`, `balance_before`, `balance_after`, `description` (NOT `user_id` or `note`).
  - **`seller_vouchers`**: Uses `target_product_ids_json` (NOT `applicable_product_ids_json`).
  - **`digital_bundle_campaigns`**: Uses `discount_type`, `discount_value` (NOT `bundle_price_core`).
  - **`sponsored_campaigns`**: Uses `zone_id`, `purchase_mode`, `daily_rate_core`, `total_paid_core`.
  - **`chat_messages`**: Uses `sender_member_id`, `sender_display_name`.

### 2. Schema-Independent Atomic Entry/Exit Guards in `db.batch()`
- An `UPDATE ... WHERE status = 'EXPECTED'` matching `0` rows inside `db.batch()` **DOES NOT abort** subsequent statements in the same batch!
- **Forbidden**: Do not rely on `SET status = CASE ... ELSE NULL END` as a rollback mechanism if the column may lack a `NOT NULL` constraint.
- **Mandatory standard**: Place entry & exit invariant guard statements `SELECT CASE WHEN (...) THEN 1 ELSE json('{"bad_invariant') END` at the start and end of the same `db.batch()` to force SQLite/D1 to atomically roll back 100% of the transaction whenever an invariant is violated.

### 3. Lease Contracts, Cron Cursors & Fail-Closed Semantics
- **Core Wallet Payments (`pay-core.ts` & Reaper)**: Split into 3 phases (Lock + attach `lease_owner_token` -> Debit `WHERE balance >= ?` -> Fulfill/Compensate), never overwrite terminal `SETTLED`/`COMPENSATED` states, and release vouchers atomically via `releasePlatformVoucherAtomic()` (decrement `usage_count` before `DELETE voucher_redemptions` inside a single `db.batch()`).
- **Kill-Switch Flags & Config**: Reading kill-switches must pass `bypassCache = true` (`getSettingD1(db, key, null, true)`). Strictly distinguish 3 states: `UNINITIALIZED` (`row === null`), `CORRUPT_DATA`, and `READ_ERROR` (never use `.catch(() => null)` to collapse DB read failures into empty config or deleted rules).
- **Migrations**: Do not invoke `ensureSchemaUpgrades` on frequent read/probe endpoints. In `verify-and-apply-d1-migrations.mjs`, every new column must appear in both `CREATE TABLE IF NOT EXISTS` (for cold DBs) and the `ALTER TABLE` branch (for existing DBs).
